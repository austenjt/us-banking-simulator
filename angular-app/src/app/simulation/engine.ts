/**
 * One month of the economy, as a pure function from balance sheets to balance sheets.
 * Everything is in whole dollars and nothing is random, so a run can always be repeated.
 */
import type {
  CustomerState,
  Economy,
  MonthFlows,
  PolicySettings,
  Snapshot,
} from '../models/simulation.models';

export const TBILL_VALUE = 1000;
/** Fixed rate on mortgages, in percent a year. */
export const MORTGAGE_RATE = 6;
/**
 * What the Fed earns on its holdings, in percent a year. Most of the real Fed's securities pay a
 * fixed rate, so this does not follow the policy rate: raise the policy rate and the Fed loses money.
 */
export const FED_PORTFOLIO_YIELD = 3.9;
/** The discount window rate is this far above the rate on reserves. */
export const DISCOUNT_SPREAD = 0.1;
/** Income tax on wages, in percent. */
export const TAX_RATE = 20;
/** The business pays out this percent of its deposit as wages each month. */
export const WAGE_RATE = 10;
/** The first customer's share of the wage bill, in percent; the second gets the rest. */
const FIRST_WAGE_SHARE = 60;

/** One month of a yearly percentage rate applied to a balance. */
const monthly = (balance: number, yearlyPercent: number): number =>
  Math.round((balance * yearlyPercent) / 1200);

/** One month of a yearly share of a loan: at least $1 while both are above zero. */
const monthlyShareOfLoan = (loan: number, yearlyPercent: number): number =>
  loan > 0 && yearlyPercent > 0 ? Math.min(loan, Math.max(1, monthly(loan, yearlyPercent))) : 0;

export function loanPaymentDue(
  loan: number,
  repayment: number,
): { interest: number; principal: number; total: number } {
  const interest = monthly(loan, MORTGAGE_RATE);
  const principal = monthlyShareOfLoan(loan, repayment);
  return { interest, principal, total: interest + principal };
}

export function emptyFlows(): MonthFlows {
  return {
    wages: 0,
    taxes: 0,
    consumption: 0,
    loanInterest: 0,
    principalRepaid: 0,
    missedPayments: 0,
    newLoans: 0,
    refusedLoans: 0,
    bankIncome: 0,
    bankSpent: 0,
    fedIncome: 0,
    reserveInterest: 0,
    remitted: 0,
    deferredChange: 0,
    billInterest: 0,
    governmentSpending: 0,
    billsIssued: 0,
    billsIssuedToFed: 0,
    billsRetired: 0,
    discountBorrowed: 0,
  };
}

export function addFlows(a: MonthFlows, b: MonthFlows): MonthFlows {
  const total = { ...a };
  for (const key of Object.keys(total) as (keyof MonthFlows)[]) total[key] += b[key];
  return total;
}

/** The headline totals of an economy, with what happened in the month that led to it. */
export function snapshotOf(economy: Economy, month: number, flows: MonthFlows): Snapshot {
  const { customers, business, dealer, treasury } = economy;
  return {
    month,
    money:
      customers.reduce((sum, c) => sum + c.deposits + c.cash, 0) +
      business.deposits +
      dealer.deposits,
    privateDebt: customers.reduce((sum, c) => sum + c.loanLiabilities, 0),
    governmentDebt: treasury.tBillsOutstanding * TBILL_VALUE,
    wages: flows.wages,
    missedPayments: flows.missedPayments,
  };
}

export function stepMonth(
  start: Economy,
  settings: PolicySettings,
  minLeverageRatio: number,
): { economy: Economy; flows: MonthFlows } {
  const economy = structuredClone(start);
  const { fed, bank, customers, business, treasury, dealer } = economy;
  const flows = emptyFlows();

  type Account = { deposits: number };

  /** A deposit is created (or destroyed, if negative) and nothing else moves. */
  const credit = (account: Account, amount: number) => {
    account.deposits += amount;
    bank.depositLiabilities += amount;
  };
  const transfer = (from: Account, to: Account, amount: number) => {
    from.deposits -= amount;
    to.deposits += amount;
  };
  /** Positive: the Treasury pays the account. Negative: the account pays the Treasury. */
  const fromTreasury = (account: Account, amount: number) => {
    credit(account, amount);
    bank.reserveBalance += amount;
    treasury.tga -= amount;
  };

  // 1–4. Wages, taxes, loan payments and shopping, one customer at a time.
  const inArrears = new Set<number>();
  const wageBill = Math.round((business.deposits * WAGE_RATE) / 100);
  const firstWage = Math.round((wageBill * FIRST_WAGE_SHARE) / 100);
  customers.forEach((customer: CustomerState, index) => {
    const wage = index === 0 ? firstWage : wageBill - firstWage;
    transfer(business, customer, wage);
    flows.wages += wage;

    const tax = Math.round((wage * TAX_RATE) / 100);
    fromTreasury(customer, -tax);
    flows.taxes += tax;

    const due = loanPaymentDue(customer.loanLiabilities, settings.repayment);
    const interest = Math.min(customer.deposits, due.interest);
    const principal = Math.min(customer.deposits - interest, due.principal);
    credit(customer, -(interest + principal));
    customer.loanLiabilities -= principal;
    bank.loanAssets -= principal;
    flows.loanInterest += interest;
    flows.principalRepaid += principal;
    flows.missedPayments += due.total - interest - principal;
    if (interest + principal < due.total) inArrears.add(customer.id);

    const takeHome = wage - tax - interest - principal;
    const spending = Math.min(
      customer.deposits,
      Math.max(0, Math.round((takeHome * (100 - settings.saving)) / 100)),
    );
    transfer(customer, business, spending);
    flows.consumption += spending;
  });

  // 5. Interest between the bank and the Fed, on the balances the month opened with.
  const reserveInterest = monthly(Math.max(0, start.bank.reserveBalance), fed.iorb);
  const discountInterest = monthly(start.bank.discountWindowDebt, fed.iorb + DISCOUNT_SPREAD);
  bank.reserveBalance += reserveInterest - discountInterest;

  // 6. The Treasury pays interest on T-bills: the policy rate to everyone but the Fed.
  const bankBillInterest = monthly(start.bank.tBills * TBILL_VALUE, fed.iorb);
  bank.reserveBalance += bankBillInterest;
  const fedBillInterest = monthly(start.fed.tBillAssets * TBILL_VALUE, FED_PORTFOLIO_YIELD);
  treasury.tga -= bankBillInterest + fedBillInterest;
  flows.billInterest += bankBillInterest + fedBillInterest;
  for (const holder of [...customers, dealer]) {
    const interest = monthly(holder.tBills * TBILL_VALUE, fed.iorb);
    fromTreasury(holder, interest);
    flows.billInterest += interest;
  }

  // 7. The Fed's profit repays its deferred asset first, then goes to the Treasury.
  flows.reserveInterest = reserveInterest;
  flows.fedIncome = fedBillInterest + discountInterest;
  const profit = flows.fedIncome - reserveInterest;
  if (profit > 0) {
    const recovered = Math.min(fed.deferredAsset, profit);
    flows.remitted = profit - recovered;
    flows.deferredChange = -recovered;
    treasury.tga += flows.remitted;
  } else {
    flows.deferredChange = -profit;
  }
  fed.deferredAsset += flows.deferredChange;

  // 8. The bank spends part of its income with the business and keeps the rest as capital.
  flows.bankIncome = flows.loanInterest + reserveInterest + bankBillInterest - discountInterest;
  flows.bankSpent = Math.max(0, Math.round((flows.bankIncome * settings.bankSpending) / 100));
  credit(business, flows.bankSpent);
  bank.undistributedIncome += flows.bankIncome - flows.bankSpent;

  // 9. The government spends what makes the month's gap equal to the chosen deficit.
  flows.governmentSpending = Math.max(
    0,
    flows.taxes + flows.remitted - flows.billInterest + settings.deficit,
  );
  fromTreasury(business, flows.governmentSpending);

  // 10. T-bills are rolled over by their holders. Only the net change is traded: new
  // bills cover a shortfall in the TGA, and a surplus retires bills.
  while (treasury.tga < 0) {
    if (!settings.fedBuysNewDebt && dealer.deposits >= TBILL_VALUE) {
      fromTreasury(dealer, -TBILL_VALUE);
      dealer.tBills += 1;
    } else {
      // The dealer buys and sells straight on to the Fed, which creates the money.
      treasury.tga += TBILL_VALUE;
      fed.tBillAssets += 1;
      flows.billsIssuedToFed += 1;
    }
    treasury.tBillsOutstanding += 1;
    flows.billsIssued += 1;
  }
  while (settings.deficit < 0 && treasury.tga >= TBILL_VALUE && treasury.tBillsOutstanding > 0) {
    const customer = customers.find((c) => c.tBills > 0);
    if (dealer.tBills > 0) {
      dealer.tBills -= 1;
      fromTreasury(dealer, TBILL_VALUE);
    } else if (bank.tBills > 0) {
      bank.tBills -= 1;
      bank.reserveBalance += TBILL_VALUE;
      treasury.tga -= TBILL_VALUE;
    } else if (fed.tBillAssets > 0) {
      fed.tBillAssets -= 1;
      treasury.tga -= TBILL_VALUE;
    } else if (customer) {
      customer.tBills -= 1;
      fromTreasury(customer, TBILL_VALUE);
    } else {
      break;
    }
    treasury.tBillsOutstanding -= 1;
    flows.billsRetired += 1;
  }

  // 11. New borrowing, as far as the leverage limit allows. Borrowers spend it at once.
  // Nobody who missed a payment this month gets a new loan.
  customers.forEach((customer, index) => {
    const amount = monthlyShareOfLoan(
      start.customers[index].loanLiabilities,
      settings.newBorrowing,
    );
    if (amount === 0) return;
    const assets = bank.reserveBalance + bank.loanAssets + bank.tBills * TBILL_VALUE;
    const equity = assets - bank.depositLiabilities - bank.discountWindowDebt;
    if (inArrears.has(customer.id) || (equity / (assets + amount)) * 100 < minLeverageRatio) {
      flows.refusedLoans += amount;
      return;
    }
    customer.loanLiabilities += amount;
    bank.loanAssets += amount;
    credit(business, amount);
    flows.newLoans += amount;
  });

  // 12. A reserve account cannot end the month overdrawn.
  if (bank.reserveBalance < 0) {
    flows.discountBorrowed = Math.ceil(-bank.reserveBalance / TBILL_VALUE) * TBILL_VALUE;
    bank.reserveBalance += flows.discountBorrowed;
    bank.discountWindowDebt += flows.discountBorrowed;
    fed.discountWindowLoans += flows.discountBorrowed;
  }

  return { economy, flows };
}
