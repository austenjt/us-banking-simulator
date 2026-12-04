/**
 * One month of the economy, as a pure function from balance sheets to balance sheets.
 * Everything is in whole dollars and nothing is random, so a run can always be repeated.
 */
import type {
  BankState,
  CustomerState,
  DefaultEvent,
  Economy,
  EconomyEvent,
  FailureEvent,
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
/** Months of missed payments before the bank forecloses: 180 days. */
export const MONTHS_TO_FORECLOSURE = 6;
/** Months before a foreclosed borrower can get a new mortgage: seven years. */
export const BARRED_MONTHS = 84;
/** At this ratio of equity to assets a bank is critically undercapitalized, and is closed. */
export const FAILURE_RATIO = 2;
/** Deposit insurance covers this much for each depositor. */
export const INSURANCE_LIMIT = 250000;
/** A reopened bank gets at least, and at most, this much equity as a percent of its assets. */
const REOPENING_RATIO = { least: 8, most: 25 };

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
    defaults: 0,
    loanLosses: 0,
    bankFailures: 0,
    insurancePaid: 0,
    depositorLosses: 0,
  };
}

export function addFlows(a: MonthFlows, b: MonthFlows): MonthFlows {
  const total = { ...a };
  for (const key of Object.keys(total) as (keyof MonthFlows)[]) total[key] += b[key];
  return total;
}

export function bankAssetsOf(bank: BankState): number {
  return (
    bank.reserveBalance + bank.loanAssets + bank.tBills * TBILL_VALUE + bank.foreclosedProperty
  );
}

export function bankEquityOf(bank: BankState): number {
  return bankAssetsOf(bank) - bank.depositLiabilities - bank.discountWindowDebt;
}

/** Equity as a share of total assets, in percent. */
export function leverageRatioOf(bank: BankState): number {
  const assets = bankAssetsOf(bank);
  return assets > 0 ? (bankEquityOf(bank) / assets) * 100 : 100;
}

export function isFailing(bank: BankState): boolean {
  const assets = bankAssetsOf(bank);
  const equity = bankEquityOf(bank);
  return (assets > 0 || equity < 0) && equity * 100 <= assets * FAILURE_RATIO;
}

/**
 * The bank takes a borrower's homes and cancels the whole loan. What the homes do not cover is a
 * loss to the bank. No deposit changes: the money the loan created is still out there.
 * Changes the economy it is given.
 */
export function foreclose(economy: Economy, customerId: number, homeValue: number): DefaultEvent {
  const { bank } = economy;
  const customer = economy.customers.find((c) => c.id === customerId)!;
  const loan = customer.loanLiabilities;
  const value = Math.round((loan * homeValue) / 100);
  bank.loanAssets -= loan;
  bank.foreclosedProperty += value;
  bank.undistributedIncome -= loan - value;
  customer.loanLiabilities = 0;
  customer.properties = 0;
  customer.monthsBehind = 0;
  customer.barredMonths = BARRED_MONTHS;
  return { type: 'default', customerId, loan, homeValue: value, loss: loan - value };
}

/** Splits an amount between depositors in proportion to what each has at stake. */
function takeFromDeposits(
  bank: BankState,
  stakes: { account: { deposits: number }; stake: number }[],
  amount: number,
): number {
  const total = stakes.reduce((sum, s) => sum + s.stake, 0);
  if (total === 0) return 0;
  const wanted = Math.min(amount, total);
  const shares = stakes.map((s) => Math.floor((wanted * s.stake) / total));
  let left = wanted - shares.reduce((sum, share) => sum + share, 0);
  // Whole dollars: what rounding leaves over comes from the largest stakes first.
  for (const i of stakes.map((_, i) => i).sort((a, b) => stakes[b].stake - stakes[a].stake)) {
    if (left > 0 && shares[i] < stakes[i].stake) {
      shares[i] += 1;
      left -= 1;
    }
  }
  stakes.forEach((s, i) => {
    s.account.deposits -= shares[i];
    bank.depositLiabilities -= shares[i];
  });
  return wanted - left;
}

/**
 * A failed bank is closed and reopened at once, with the old owners wiped out.
 *
 * With deposit insurance the government pays in reserves: enough to cover the hole and to give the
 * reopened bank its capital. Only deposits above the insured limit share in the hole. Without
 * insurance, depositors lose enough of their deposits to do the same.
 * Changes the economy it is given. The caller covers any shortfall this leaves in the TGA.
 */
export function resolveFailure(
  economy: Economy,
  depositInsurance: boolean,
  minLeverageRatio: number,
): FailureEvent {
  const { bank, customers, business, dealer, treasury } = economy;
  const depositors = [...customers, business, dealer];
  const ratio =
    Math.min(Math.max(minLeverageRatio, REOPENING_RATIO.least), REOPENING_RATIO.most) / 100;
  let insurancePaid = 0;
  let depositorLosses = 0;

  if (depositInsurance) {
    const hole = Math.max(0, -bankEquityOf(bank));
    if (hole > 0) {
      const lossShare = Math.min(1, hole / bank.depositLiabilities);
      const uninsured = depositors.map((account) => ({
        account,
        stake: Math.max(0, account.deposits - INSURANCE_LIMIT),
      }));
      const atStake = uninsured.reduce((sum, s) => sum + s.stake, 0);
      depositorLosses = takeFromDeposits(bank, uninsured, Math.floor(atStake * lossShare));
    }
    // New reserves are an asset and equity at once: solve equity = ratio × (owed + equity).
    const owed = bank.depositLiabilities + bank.discountWindowDebt;
    insurancePaid = Math.ceil((ratio * owed) / (1 - ratio)) - bankEquityOf(bank);
    bank.reserveBalance += insurancePaid;
    treasury.tga -= insurancePaid;
  } else {
    const needed = Math.ceil(ratio * bankAssetsOf(bank)) - bankEquityOf(bank);
    const everyone = depositors.map((account) => ({ account, stake: account.deposits }));
    depositorLosses = takeFromDeposits(bank, everyone, needed);
  }

  bank.paidInCapital = bankEquityOf(bank);
  bank.undistributedIncome = 0;
  bank.failures += 1;
  return {
    type: 'failure',
    insured: depositInsurance,
    insurancePaid,
    depositorLosses,
    equity: bank.paidInCapital,
  };
}

/**
 * Sells new T-bills until the Treasury's account is no longer overdrawn: to the primary dealer
 * while it can pay, otherwise on through it to the Fed. Changes the economy it is given.
 */
export function coverTreasuryShortfall(
  economy: Economy,
  fedBuysNewDebt: boolean,
): { billsIssued: number; billsIssuedToFed: number } {
  const { fed, bank, treasury, dealer } = economy;
  let billsIssued = 0;
  let billsIssuedToFed = 0;
  while (treasury.tga < 0) {
    if (!fedBuysNewDebt && dealer.deposits >= TBILL_VALUE) {
      dealer.deposits -= TBILL_VALUE;
      bank.depositLiabilities -= TBILL_VALUE;
      bank.reserveBalance -= TBILL_VALUE;
      dealer.tBills += 1;
    } else {
      // The dealer buys and sells straight on to the Fed, which creates the money.
      fed.tBillAssets += 1;
      billsIssuedToFed += 1;
    }
    treasury.tga += TBILL_VALUE;
    treasury.tBillsOutstanding += 1;
    billsIssued += 1;
  }
  return { billsIssued, billsIssuedToFed };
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
): { economy: Economy; flows: MonthFlows; events: EconomyEvent[] } {
  const economy = structuredClone(start);
  const { fed, bank, customers, business, treasury, dealer } = economy;
  const flows = emptyFlows();
  const events: EconomyEvent[] = [];
  const outOfWork = (index: number) => index === 0 && settings.jobLoss;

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
  const wageBill = Math.round((business.deposits * WAGE_RATE) / 100);
  const firstWage = Math.round((wageBill * FIRST_WAGE_SHARE) / 100);
  customers.forEach((customer: CustomerState, index) => {
    const wage = outOfWork(index) ? 0 : index === 0 ? firstWage : wageBill - firstWage;
    if (customer.barredMonths > 0) customer.barredMonths -= 1;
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
    customer.monthsBehind = interest + principal < due.total ? customer.monthsBehind + 1 : 0;
    if (customer.monthsBehind >= MONTHS_TO_FORECLOSURE) {
      const event = foreclose(economy, customer.id, settings.homeValue);
      events.push(event);
      flows.defaults += 1;
      flows.loanLosses += event.loss;
    }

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
  // Below the minimum leverage ratio it may pay nothing out.
  flows.bankIncome = flows.loanInterest + reserveInterest + bankBillInterest - discountInterest;
  bank.undistributedIncome += flows.bankIncome;
  if (leverageRatioOf(bank) >= minLeverageRatio) {
    flows.bankSpent = Math.max(0, Math.round((flows.bankIncome * settings.bankSpending) / 100));
    credit(business, flows.bankSpent);
    bank.undistributedIncome -= flows.bankSpent;
  }

  // 9. The government spends what makes the month's gap equal to the chosen deficit.
  flows.governmentSpending = Math.max(
    0,
    flows.taxes + flows.remitted - flows.billInterest + settings.deficit,
  );
  fromTreasury(business, flows.governmentSpending);

  // 10. A bank without enough capital left is closed and reopened.
  if (isFailing(bank)) {
    const event = resolveFailure(economy, settings.depositInsurance, minLeverageRatio);
    events.push(event);
    flows.bankFailures += 1;
    flows.insurancePaid += event.insurancePaid;
    flows.depositorLosses += event.depositorLosses;
  }

  // 11. T-bills are rolled over by their holders. Only the net change is traded: new
  // bills cover a shortfall in the TGA, and a surplus retires bills.
  const issued = coverTreasuryShortfall(economy, settings.fedBuysNewDebt);
  flows.billsIssued = issued.billsIssued;
  flows.billsIssuedToFed = issued.billsIssuedToFed;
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

  // 12. New borrowing, as far as the leverage limit allows. Borrowers spend it at once.
  // Nobody gets a new loan while behind on payments or out of work.
  customers.forEach((customer, index) => {
    if (customer.loanLiabilities === 0) return;
    const amount = monthlyShareOfLoan(
      start.customers[index].loanLiabilities,
      settings.newBorrowing,
    );
    if (amount === 0) return;
    const ratioAfter = (bankEquityOf(bank) / (bankAssetsOf(bank) + amount)) * 100;
    if (customer.monthsBehind > 0 || outOfWork(index) || ratioAfter < minLeverageRatio) {
      flows.refusedLoans += amount;
      return;
    }
    customer.loanLiabilities += amount;
    bank.loanAssets += amount;
    credit(business, amount);
    flows.newLoans += amount;
  });

  // 13. A reserve account cannot end the month overdrawn.
  if (bank.reserveBalance < 0) {
    flows.discountBorrowed = Math.ceil(-bank.reserveBalance / TBILL_VALUE) * TBILL_VALUE;
    bank.reserveBalance += flows.discountBorrowed;
    bank.discountWindowDebt += flows.discountBorrowed;
    fed.discountWindowLoans += flows.discountBorrowed;
  }

  return { economy, flows, events };
}
