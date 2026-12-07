/**
 * One month of the economy, as a pure function from balance sheets to balance sheets.
 * Everything is in whole dollars and nothing is random, so a run can always be repeated.
 */
import type {
  Account,
  BankFlows,
  BankId,
  BankState,
  BusinessDefaultEvent,
  BusinessState,
  CapitalRule,
  CustomerState,
  DefaultEvent,
  Economy,
  EconomyEvent,
  FailureEvent,
  Funding,
  MonthFlows,
  PolicySettings,
  Snapshot,
} from '../models/simulation.models';

export const TBILL_VALUE = 1000;
/** Fixed rate on mortgages, in percent a year. */
export const MORTGAGE_RATE = 6;
/** A business loan costs this far above the rate on reserves, and follows it. */
export const BUSINESS_SPREAD = 3;
/** A business loan is repaid in equal parts over this many months. */
export const BUSINESS_TERM_MONTHS = 60;
/**
 * What the Fed earns on its holdings, in percent a year. Most of the real Fed's securities pay a
 * fixed rate, so this does not follow the policy rate: raise the policy rate and the Fed loses money.
 */
export const FED_PORTFOLIO_YIELD = 3.9;
/** The discount window rate is this far above the rate on reserves. */
export const DISCOUNT_SPREAD = 0.1;
/**
 * One bank lends to the other overnight this far above the rate on reserves: more than the lender
 * earns by leaving the money at the Fed, less than the borrower pays at the discount window.
 */
export const INTERBANK_SPREAD = 0.05;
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

export const BANK_IDS: readonly BankId[] = ['A', 'B'];

export const otherBank = (id: BankId): BankId => (id === 'A' ? 'B' : 'A');

export const bankOf = (economy: Economy, id: BankId): BankState =>
  economy.banks.find((bank) => bank.id === id)!;

/** Everyone whose money is a deposit at one of the banks. */
export const depositorsOf = (economy: Economy): Account[] => [
  ...economy.customers,
  economy.business,
  economy.dealer,
];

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

export function businessPaymentDue(
  business: BusinessState,
  iorb: number,
): { interest: number; principal: number; total: number } {
  const interest = monthly(business.loanLiabilities, iorb + BUSINESS_SPREAD);
  const principal = Math.min(business.loanLiabilities, business.installment);
  return { interest, principal, total: interest + principal };
}

const emptyBankFlows = (): BankFlows => ({ income: 0, spent: 0, loanLosses: 0 });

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
    byBank: { A: emptyBankFlows(), B: emptyBankFlows() },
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
    interbankBorrowed: 0,
    defaults: 0,
    loanLosses: 0,
    bankFailures: 0,
    insurancePaid: 0,
    depositorLosses: 0,
  };
}

export function addFlows(a: MonthFlows, b: MonthFlows): MonthFlows {
  const total = emptyFlows();
  for (const key of Object.keys(total) as (keyof MonthFlows)[]) {
    if (key !== 'byBank') total[key] = a[key] + b[key];
  }
  for (const id of BANK_IDS) {
    for (const key of Object.keys(total.byBank[id]) as (keyof BankFlows)[]) {
      total.byBank[id][key] = a.byBank[id][key] + b.byBank[id][key];
    }
  }
  return total;
}

// ── One bank's balance sheet ─────────────────────────────────────────────────

/**
 * Total assets. A reserve account that is overdrawn during a month is something the bank owes,
 * not a negative asset.
 */
export function bankAssetsOf(bank: BankState): number {
  return (
    Math.max(0, bank.reserveBalance) +
    bank.loanAssets +
    bank.businessLoans +
    bank.interbankLoans +
    bank.tBills * TBILL_VALUE +
    bank.foreclosedProperty
  );
}

export function bankEquityOf(bank: BankState): number {
  return (
    bankAssetsOf(bank) +
    Math.min(0, bank.reserveBalance) -
    bank.depositLiabilities -
    bank.discountWindowDebt -
    bank.interbankDebt
  );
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

// ── Capital rules ────────────────────────────────────────────────────────────

/** What each kind of asset counts for under the US standardized approach (12 CFR 324.32), in %. */
export const RISK_WEIGHTS = {
  reserves: 0,
  tBills: 0,
  overnightLoans: 20,
  mortgages: 50,
  pastDueMortgages: 100,
  businessLoans: 100,
  pastDueBusinessLoans: 150,
  property: 100,
} as const;
export type AssetClass = keyof typeof RISK_WEIGHTS;
/** Missed monthly payments after which a mortgage is 90 days past due. */
export const PAST_DUE_MONTHS = 3;
/** Under risk weighting a bank must still keep this leverage ratio, in percent. */
export const LEVERAGE_FLOOR = 4;
/** Under risk weighting a bank pays nothing out unless this many points above the minimum. */
export const CONSERVATION_BUFFER = 2.5;

/** A bank's assets by class, with what each counts for once weighted. */
export function riskAssetsOf(
  economy: Economy,
  id: BankId,
): { asset: AssetClass; amount: number; weighted: number }[] {
  const bank = bankOf(economy, id);
  const mortgages = (pastDue: boolean) =>
    economy.customers
      .filter((c) => c.monthsBehind >= PAST_DUE_MONTHS === pastDue)
      .reduce((sum, c) => sum + loanHeldBy(c, id), 0);
  const { business } = economy;
  const businessPastDue = business.monthsBehind >= PAST_DUE_MONTHS;
  const amounts: Record<AssetClass, number> = {
    reserves: Math.max(0, bank.reserveBalance),
    tBills: bank.tBills * TBILL_VALUE,
    overnightLoans: bank.interbankLoans,
    mortgages: mortgages(false),
    pastDueMortgages: mortgages(true),
    businessLoans: businessPastDue ? 0 : bank.businessLoans,
    pastDueBusinessLoans: businessPastDue ? bank.businessLoans : 0,
    property: bank.foreclosedProperty,
  };
  return (Object.keys(amounts) as AssetClass[]).map((asset) => ({
    asset,
    amount: amounts[asset],
    weighted: Math.round((amounts[asset] * RISK_WEIGHTS[asset]) / 100),
  }));
}

export const riskWeightedAssetsOf = (economy: Economy, id: BankId): number =>
  riskAssetsOf(economy, id).reduce((sum, row) => sum + row.weighted, 0);

export interface CapitalRatios {
  leverage: number; // equity as a percent of total assets
  total: number; // equity as a percent of risk-weighted assets; infinite if none carry any risk
}

const totalRatio = (equity: number, riskWeighted: number): number => {
  if (riskWeighted > 0) return (equity / riskWeighted) * 100;
  return equity >= 0 ? Infinity : -Infinity;
};

export function capitalRatiosOf(economy: Economy, id: BankId): CapitalRatios {
  const bank = bankOf(economy, id);
  return {
    leverage: leverageRatioOf(bank),
    total: totalRatio(bankEquityOf(bank), riskWeightedAssetsOf(economy, id)),
  };
}

/** The ratios a bank would have just after making a new loan of this amount and kind. */
export function ratiosAfterLending(
  economy: Economy,
  id: BankId,
  amount: number,
  kind: 'mortgages' | 'businessLoans' = 'mortgages',
): CapitalRatios {
  const bank = bankOf(economy, id);
  const equity = bankEquityOf(bank);
  const added = (amount * RISK_WEIGHTS[kind]) / 100;
  return {
    leverage: (equity / (bankAssetsOf(bank) + amount)) * 100,
    total: totalRatio(equity, riskWeightedAssetsOf(economy, id) + added),
  };
}

export interface Requirement {
  measure: keyof CapitalRatios;
  least: number;
}

/** What a bank must meet to take on more, or, with more demanded, to pay income out. */
export function requirementsOf(rule: CapitalRule, toPayOut = false): Requirement[] {
  if (rule.regime === 'leverage') return [{ measure: 'leverage', least: rule.minimum }];
  const buffer = toPayOut ? CONSERVATION_BUFFER : 0;
  return [
    { measure: 'total', least: rule.minimum + buffer },
    { measure: 'leverage', least: LEVERAGE_FLOOR },
  ];
}

/** The first requirement these ratios miss, with the ratio that misses it. */
export function unmetRequirement(
  ratios: CapitalRatios,
  rule: CapitalRule,
  toPayOut = false,
): (Requirement & { ratio: number }) | null {
  const unmet = requirementsOf(rule, toPayOut).find((r) => ratios[r.measure] < r.least);
  return unmet ? { ...unmet, ratio: ratios[unmet.measure] } : null;
}

// ── Money and reserves moving ────────────────────────────────────────────────
// All of these change the economy they are given.

/** A deposit is created (or destroyed, if negative) at the holder's bank. */
export function credit(economy: Economy, account: Account, amount: number): void {
  account.deposits += amount;
  bankOf(economy, account.bank).depositLiabilities += amount;
}

/** Reserves pass from one bank's account at the Fed to the other's. */
export function moveReserves(economy: Economy, from: BankId, to: BankId, amount: number): void {
  bankOf(economy, from).reserveBalance -= amount;
  bankOf(economy, to).reserveBalance += amount;
}

/**
 * One depositor pays another. Between two banks, the payer's bank sends the same amount of
 * reserves to the payee's bank. No money is created or destroyed.
 */
export function pay(economy: Economy, from: Account, to: Account, amount: number): void {
  credit(economy, from, -amount);
  credit(economy, to, amount);
  moveReserves(economy, from.bank, to.bank, amount);
}

/** Positive: the Treasury pays the account. Negative: the account pays the Treasury. */
export function fromTreasury(economy: Economy, account: Account, amount: number): void {
  credit(economy, account, amount);
  bankOf(economy, account.bank).reserveBalance += amount;
  economy.treasury.tga -= amount;
}

// ── Borrowing reserves ───────────────────────────────────────────────────────

/** One bank lends reserves to the other overnight. */
export function lendOvernight(economy: Economy, lender: BankId, amount: number): void {
  const borrower = otherBank(lender);
  moveReserves(economy, lender, borrower, amount);
  bankOf(economy, lender).interbankLoans += amount;
  bankOf(economy, borrower).interbankDebt += amount;
}

export function repayOvernight(economy: Economy, borrower: BankId, amount: number): void {
  const lender = otherBank(borrower);
  moveReserves(economy, borrower, lender, amount);
  bankOf(economy, borrower).interbankDebt -= amount;
  bankOf(economy, lender).interbankLoans -= amount;
}

/** The Fed creates new reserves and lends them. */
export function borrowAtWindow(economy: Economy, id: BankId, amount: number): void {
  const bank = bankOf(economy, id);
  bank.reserveBalance += amount;
  bank.discountWindowDebt += amount;
  economy.fed.discountWindowLoans += amount;
}

export function repayWindow(economy: Economy, id: BankId, amount: number): void {
  borrowAtWindow(economy, id, -amount);
}

/** If each bank has lent to the other, the two loans cancel as far as they match. */
function netOvernight(economy: Economy): void {
  const [a, b] = economy.banks;
  const matched = Math.min(a.interbankLoans, b.interbankLoans);
  for (const bank of [a, b]) {
    bank.interbankLoans -= matched;
    bank.interbankDebt -= matched;
  }
}

/**
 * No reserve account may stay overdrawn. A short bank first stops lending to the other, then
 * borrows the other's spare reserves, if it has enough capital to be trusted with them, and takes
 * the rest from the discount window.
 */
export function coverReserveShortfalls(economy: Economy, rule: CapitalRule): Funding[] {
  const funding = BANK_IDS.map((bank) => ({ bank, interbank: 0, discount: 0 }));
  if (economy.banks.some((bank) => bank.reserveBalance < 0)) netOvernight(economy);
  // Calling in a loan can leave the other bank short, so go round twice.
  for (const id of [...BANK_IDS, ...BANK_IDS]) {
    const bank = bankOf(economy, id);
    const other = bankOf(economy, otherBank(id));
    const taken = funding.find((f) => f.bank === id)!;
    if (bank.reserveBalance >= 0) continue;

    const called = Math.min(-bank.reserveBalance, bank.interbankLoans);
    if (called > 0) repayOvernight(economy, other.id, called);

    if (!unmetRequirement(capitalRatiosOf(economy, id), rule)) {
      const amount = Math.min(-bank.reserveBalance, Math.max(0, other.reserveBalance));
      if (amount > 0) {
        lendOvernight(economy, other.id, amount);
        taken.interbank += amount;
      }
    }

    const rest = -bank.reserveBalance;
    if (rest > 0) {
      borrowAtWindow(economy, id, rest);
      taken.discount += rest;
    }
  }
  return funding.filter((f) => f.interbank > 0 || f.discount > 0);
}

/**
 * The end of a month: what was borrowed to cover reserves is paid back, and borrowed again only
 * as far as it is still needed. Returns how much more is owed to each source than before.
 */
function settleReserves(
  economy: Economy,
  rule: CapitalRule,
): { interbank: number; discount: number } {
  const before = economy.banks.map((b) => ({ ...b }));
  for (const bank of economy.banks) {
    repayOvernight(economy, bank.id, bank.interbankDebt);
    repayWindow(economy, bank.id, bank.discountWindowDebt);
  }
  coverReserveShortfalls(economy, rule);
  const grown = (key: 'interbankDebt' | 'discountWindowDebt') =>
    economy.banks.reduce((sum, bank, i) => sum + Math.max(0, bank[key] - before[i][key]), 0);
  return { interbank: grown('interbankDebt'), discount: grown('discountWindowDebt') };
}

// ── Loans ────────────────────────────────────────────────────────────────────

/** How much of a customer's loan a bank owns. */
export function loanHeldBy(customer: CustomerState, bank: BankId): number {
  return customer.bank === bank ? customer.loanLiabilities - customer.loanSold : customer.loanSold;
}

/** The part of a payment or recovery on a loan that belongs to the bank which bought into it. */
function buyersShare(customer: CustomerState, amount: number): number {
  const { loanLiabilities: loan, loanSold: sold } = customer;
  if (loan === 0) return 0;
  const share = Math.round((amount * sold) / loan);
  return Math.min(Math.max(share, amount - (loan - sold)), sold, amount);
}

/** Loans a bank could sell at face value: those whose borrowers are not behind. */
export function saleableLoans(economy: Economy, seller: BankId): number {
  return economy.customers
    .filter((c) => c.monthsBehind === 0)
    .reduce((sum, c) => sum + loanHeldBy(c, seller), 0);
}

/**
 * A bank sells loans to the other for reserves, at face value. The borrower still pays at the
 * same bank, which passes the buyer its share. Loans bought from the other bank go back first.
 * Returns the amount sold.
 */
export function sellLoans(economy: Economy, seller: BankId, wanted: number): number {
  const buyer = otherBank(seller);
  const current = economy.customers.filter((c) => c.monthsBehind === 0);
  let left = wanted;
  const boughtFirst = [
    ...current.filter((c) => c.bank === buyer),
    ...current.filter((c) => c.bank === seller),
  ];
  for (const customer of boughtFirst) {
    const amount = Math.min(left, loanHeldBy(customer, seller));
    customer.loanSold += customer.bank === buyer ? -amount : amount;
    left -= amount;
  }
  const sold = wanted - left;
  bankOf(economy, seller).loanAssets -= sold;
  bankOf(economy, buyer).loanAssets += sold;
  moveReserves(economy, buyer, seller, sold);
  return sold;
}

/**
 * A payment from the borrower's deposit. The borrower's bank collects it and passes the share it
 * has sold to the other bank, in reserves. Returns the interest each bank earned.
 */
export function collectLoanPayment(
  economy: Economy,
  customer: CustomerState,
  interest: number,
  principal: number,
): Record<BankId, number> {
  const buyer = otherBank(customer.bank);
  const interestOn = buyersShare(customer, interest);
  const principalOn = buyersShare(customer, principal);
  credit(economy, customer, -(interest + principal));
  moveReserves(economy, customer.bank, buyer, interestOn + principalOn);
  bankOf(economy, customer.bank).loanAssets -= principal - principalOn;
  bankOf(economy, buyer).loanAssets -= principalOn;
  customer.loanLiabilities -= principal;
  customer.loanSold -= principalOn;
  const earned = { A: 0, B: 0 };
  earned[customer.bank] += interest - interestOn;
  earned[buyer] += interestOn;
  return earned;
}

/**
 * The lenders take a borrower's homes and cancel the whole loan. What the homes do not cover is a
 * loss to them. No deposit changes: the money the loan created is still out there.
 * Changes the economy it is given.
 */
export function foreclose(economy: Economy, customerId: number, homeValue: number): DefaultEvent {
  const customer = economy.customers.find((c) => c.id === customerId)!;
  const loan = customer.loanLiabilities;
  const value = Math.round((loan * homeValue) / 100);
  const bought = buyersShare(customer, value);
  const losses = { A: 0, B: 0 };
  for (const id of BANK_IDS) {
    const bank = bankOf(economy, id);
    const owed = loanHeldBy(customer, id);
    const got = id === customer.bank ? value - bought : bought;
    bank.loanAssets -= owed;
    bank.foreclosedProperty += got;
    bank.undistributedIncome -= owed - got;
    losses[id] = owed - got;
  }
  customer.loanLiabilities = 0;
  customer.loanSold = 0;
  customer.properties = 0;
  customer.monthsBehind = 0;
  customer.barredMonths = BARRED_MONTHS;
  return { type: 'default', customerId, loan, homeValue: value, loss: loan - value, losses };
}

// ── Loans to the business ────────────────────────────────────────────────────

/** Like any bank loan, this one creates the deposit it lends. */
export function lendToBusiness(economy: Economy, amount: number): void {
  const { business } = economy;
  business.loanLiabilities += amount;
  business.installment += Math.ceil(amount / BUSINESS_TERM_MONTHS);
  bankOf(economy, business.bank).businessLoans += amount;
  credit(economy, business, amount);
}

/** A payment from the business's deposit. The interest is its bank's income. */
export function collectBusinessPayment(
  economy: Economy,
  interest: number,
  principal: number,
): void {
  const { business } = economy;
  credit(economy, business, -(interest + principal));
  bankOf(economy, business.bank).businessLoans -= principal;
  business.loanLiabilities -= principal;
  if (business.loanLiabilities === 0) {
    business.installment = 0;
    business.monthsBehind = 0;
  }
}

/**
 * The bank cancels the loan and takes the whole of it as a loss: this model gives the business
 * nothing to seize. The business carries on, and no deposit changes.
 */
export function writeOffBusinessLoan(economy: Economy): BusinessDefaultEvent {
  const { business } = economy;
  const loan = business.loanLiabilities;
  const bank = bankOf(economy, business.bank);
  bank.businessLoans -= loan;
  bank.undistributedIncome -= loan;
  business.loanLiabilities = 0;
  business.installment = 0;
  business.monthsBehind = 0;
  business.barredMonths = BARRED_MONTHS;
  return { type: 'businessDefault', bank: business.bank, loan };
}

// ── Failure ──────────────────────────────────────────────────────────────────

/** Splits an amount between depositors in proportion to what each has at stake. */
function takeFromDeposits(
  economy: Economy,
  stakes: { account: Account; stake: number }[],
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
  stakes.forEach((s, i) => credit(economy, s.account, -shares[i]));
  return wanted - left;
}

/**
 * A failed bank is closed and reopened at once, with the old owners wiped out. What it owes the
 * other bank overnight ranks behind its deposits, so that is lost first.
 *
 * With deposit insurance the government then pays in reserves: enough to cover the hole and to give
 * the reopened bank its capital. Only deposits above the insured limit share in the hole. Without
 * insurance, depositors lose enough of their deposits to do the same.
 * Changes the economy it is given. The caller covers any shortfall this leaves in the TGA.
 */
export function resolveFailure(
  economy: Economy,
  id: BankId,
  depositInsurance: boolean,
  rule: CapitalRule,
): FailureEvent {
  const bank = bankOf(economy, id);
  const lender = bankOf(economy, otherBank(id));
  const depositors = depositorsOf(economy).filter((account) => account.bank === id);
  const weighted = rule.regime === 'riskWeighted';
  // The reopened bank meets whichever rule applies, buffer included.
  const ratio = weighted
    ? REOPENING_RATIO.least / 100
    : Math.min(Math.max(rule.minimum, REOPENING_RATIO.least), REOPENING_RATIO.most) / 100;
  const totalCapital = weighted
    ? Math.min(rule.minimum + CONSERVATION_BUFFER, REOPENING_RATIO.most) / 100
    : 0;
  const forRisk = () => Math.ceil(totalCapital * riskWeightedAssetsOf(economy, id));
  let insurancePaid = 0;
  let depositorLosses = 0;

  const writeOffInterbank = (wanted: number): number => {
    const amount = Math.min(Math.max(0, wanted), bank.interbankDebt);
    bank.interbankDebt -= amount;
    lender.interbankLoans -= amount;
    lender.undistributedIncome -= amount;
    return amount;
  };
  let interbankLosses: number;

  if (depositInsurance) {
    interbankLosses = writeOffInterbank(-bankEquityOf(bank));
    const hole = Math.max(0, -bankEquityOf(bank));
    if (hole > 0 && bank.depositLiabilities > 0) {
      const lossShare = Math.min(1, hole / bank.depositLiabilities);
      const uninsured = depositors.map((account) => ({
        account,
        stake: Math.max(0, account.deposits - INSURANCE_LIMIT),
      }));
      const atStake = uninsured.reduce((sum, s) => sum + s.stake, 0);
      depositorLosses = takeFromDeposits(economy, uninsured, Math.floor(atStake * lossShare));
    }
    // New reserves are an asset and equity at once: solve equity = ratio × (owed + equity).
    const owed = bank.depositLiabilities + bank.discountWindowDebt + bank.interbankDebt;
    const capital = Math.max(Math.ceil((ratio * owed) / (1 - ratio)), forRisk());
    insurancePaid = capital - bankEquityOf(bank);
    bank.reserveBalance += insurancePaid;
    economy.treasury.tga -= insurancePaid;
  } else {
    const needed = Math.max(Math.ceil(ratio * bankAssetsOf(bank)), forRisk()) - bankEquityOf(bank);
    interbankLosses = writeOffInterbank(needed);
    const everyone = depositors.map((account) => ({ account, stake: account.deposits }));
    depositorLosses = takeFromDeposits(economy, everyone, needed - interbankLosses);
  }

  bank.paidInCapital = bankEquityOf(bank);
  bank.undistributedIncome = 0;
  bank.failures += 1;
  return {
    type: 'failure',
    bank: id,
    insured: depositInsurance,
    interbankLosses,
    insurancePaid,
    depositorLosses,
    equity: bank.paidInCapital,
  };
}

/**
 * Closes and reopens every bank without enough capital left. One failure can cause another, through
 * the money lent overnight; each bank is dealt with once at most.
 */
export function resolveFailures(
  economy: Economy,
  depositInsurance: boolean,
  rule: CapitalRule,
): FailureEvent[] {
  const events: FailureEvent[] = [];
  const next = () =>
    economy.banks.find((bank) => isFailing(bank) && !events.some((e) => e.bank === bank.id));
  for (let bank = next(); bank; bank = next()) {
    events.push(resolveFailure(economy, bank.id, depositInsurance, rule));
  }
  return events;
}

/**
 * Sells new T-bills until the Treasury's account is no longer overdrawn: to the primary dealer
 * while it can pay, otherwise on through it to the Fed. Changes the economy it is given.
 */
export function coverTreasuryShortfall(
  economy: Economy,
  fedBuysNewDebt: boolean,
): { billsIssued: number; billsIssuedToFed: number } {
  const { fed, treasury, dealer } = economy;
  let billsIssued = 0;
  let billsIssuedToFed = 0;
  while (treasury.tga < 0) {
    if (!fedBuysNewDebt && dealer.deposits >= TBILL_VALUE) {
      fromTreasury(economy, dealer, -TBILL_VALUE);
      dealer.tBills += 1;
    } else {
      // The dealer buys and sells straight on to the Fed, which creates the money.
      fed.tBillAssets += 1;
      billsIssuedToFed += 1;
      treasury.tga += TBILL_VALUE;
    }
    treasury.tBillsOutstanding += 1;
    billsIssued += 1;
  }
  return { billsIssued, billsIssuedToFed };
}

/** The headline totals of an economy, with what happened in the month that led to it. */
export function snapshotOf(economy: Economy, month: number, flows: MonthFlows): Snapshot {
  const { customers, treasury } = economy;
  return {
    month,
    money:
      depositorsOf(economy).reduce((sum, account) => sum + account.deposits, 0) +
      customers.reduce((sum, c) => sum + c.cash, 0),
    privateDebt:
      customers.reduce((sum, c) => sum + c.loanLiabilities, 0) + economy.business.loanLiabilities,
    governmentDebt: treasury.tBillsOutstanding * TBILL_VALUE,
    wages: flows.wages,
    missedPayments: flows.missedPayments,
  };
}

export function stepMonth(
  start: Economy,
  settings: PolicySettings,
  rule: CapitalRule,
): { economy: Economy; flows: MonthFlows; events: EconomyEvent[] } {
  const economy = structuredClone(start);
  const { fed, banks, customers, business, treasury, dealer } = economy;
  const flows = emptyFlows();
  const events: EconomyEvent[] = [];
  const outOfWork = (index: number) => index === 0 && settings.jobLoss;
  const loanInterest = { A: 0, B: 0 };

  // 1–4. Wages, taxes, loan payments and shopping, one customer at a time.
  const wageBill = Math.round((business.deposits * WAGE_RATE) / 100);
  const firstWage = Math.round((wageBill * FIRST_WAGE_SHARE) / 100);
  customers.forEach((customer, index) => {
    const wage = outOfWork(index) ? 0 : index === 0 ? firstWage : wageBill - firstWage;
    if (customer.barredMonths > 0) customer.barredMonths -= 1;
    pay(economy, business, customer, wage);
    flows.wages += wage;

    const tax = Math.round((wage * TAX_RATE) / 100);
    fromTreasury(economy, customer, -tax);
    flows.taxes += tax;

    const due = loanPaymentDue(customer.loanLiabilities, settings.repayment);
    const interest = Math.min(customer.deposits, due.interest);
    const principal = Math.min(customer.deposits - interest, due.principal);
    const earned = collectLoanPayment(economy, customer, interest, principal);
    for (const id of BANK_IDS) loanInterest[id] += earned[id];
    flows.loanInterest += interest;
    flows.principalRepaid += principal;
    flows.missedPayments += due.total - interest - principal;
    customer.monthsBehind = interest + principal < due.total ? customer.monthsBehind + 1 : 0;
    if (customer.monthsBehind >= MONTHS_TO_FORECLOSURE) {
      const event = foreclose(economy, customer.id, settings.homeValue);
      events.push(event);
      flows.defaults += 1;
      flows.loanLosses += event.loss;
      for (const id of BANK_IDS) flows.byBank[id].loanLosses += event.losses[id];
    }

    const takeHome = wage - tax - interest - principal;
    const spending = Math.min(
      customer.deposits,
      Math.max(0, Math.round((takeHome * (100 - settings.saving)) / 100)),
    );
    pay(economy, customer, business, spending);
    flows.consumption += spending;
  });

  // The business pays its own loan, if it has one.
  if (business.barredMonths > 0) business.barredMonths -= 1;
  const owed = businessPaymentDue(business, fed.iorb);
  if (owed.total > 0) {
    const interest = Math.min(business.deposits, owed.interest);
    const principal = Math.min(business.deposits - interest, owed.principal);
    collectBusinessPayment(economy, interest, principal);
    loanInterest[business.bank] += interest;
    flows.loanInterest += interest;
    flows.principalRepaid += principal;
    flows.missedPayments += owed.total - interest - principal;
    const behind = interest + principal < owed.total;
    business.monthsBehind = behind && business.loanLiabilities > 0 ? business.monthsBehind + 1 : 0;
    if (business.monthsBehind >= MONTHS_TO_FORECLOSURE) {
      const event = writeOffBusinessLoan(economy);
      events.push(event);
      flows.defaults += 1;
      flows.loanLosses += event.loan;
      flows.byBank[event.bank].loanLosses += event.loan;
    }
  }

  // 5. Interest between the banks and the Fed, and between the two banks, on the balances the
  // month opened with.
  const bankInterest = { A: 0, B: 0 };
  let discountIncome = 0;
  for (const bank of banks) {
    const opening = bankOf(start, bank.id);
    const onReserves = monthly(Math.max(0, opening.reserveBalance), fed.iorb);
    const atWindow = monthly(opening.discountWindowDebt, fed.iorb + DISCOUNT_SPREAD);
    const overnight =
      monthly(opening.interbankLoans, fed.iorb + INTERBANK_SPREAD) -
      monthly(opening.interbankDebt, fed.iorb + INTERBANK_SPREAD);
    bank.reserveBalance += onReserves - atWindow + overnight;
    bankInterest[bank.id] = onReserves - atWindow + overnight;
    flows.reserveInterest += onReserves;
    discountIncome += atWindow;
  }

  // 6. The Treasury pays interest on T-bills: the policy rate to everyone but the Fed.
  for (const bank of banks) {
    const onBills = monthly(bankOf(start, bank.id).tBills * TBILL_VALUE, fed.iorb);
    bank.reserveBalance += onBills;
    treasury.tga -= onBills;
    bankInterest[bank.id] += onBills;
    flows.billInterest += onBills;
  }
  const fedBillInterest = monthly(start.fed.tBillAssets * TBILL_VALUE, FED_PORTFOLIO_YIELD);
  treasury.tga -= fedBillInterest;
  flows.billInterest += fedBillInterest;
  for (const holder of [...customers, dealer]) {
    const onBills = monthly(holder.tBills * TBILL_VALUE, fed.iorb);
    fromTreasury(economy, holder, onBills);
    flows.billInterest += onBills;
  }

  // 7. The Fed's profit repays its deferred asset first, then goes to the Treasury.
  flows.fedIncome = fedBillInterest + discountIncome;
  const profit = flows.fedIncome - flows.reserveInterest;
  if (profit > 0) {
    const recovered = Math.min(fed.deferredAsset, profit);
    flows.remitted = profit - recovered;
    flows.deferredChange = -recovered;
    treasury.tga += flows.remitted;
  } else {
    flows.deferredChange = -profit;
  }
  fed.deferredAsset += flows.deferredChange;

  // 8. Each bank spends part of its income with the business and keeps the rest as capital.
  // Short of capital, it may pay nothing out.
  for (const bank of banks) {
    const income = loanInterest[bank.id] + bankInterest[bank.id];
    bank.undistributedIncome += income;
    flows.bankIncome += income;
    flows.byBank[bank.id].income = income;
    if (unmetRequirement(capitalRatiosOf(economy, bank.id), rule, true)) continue;
    const spent = Math.max(0, Math.round((income * settings.bankSpending) / 100));
    credit(economy, business, spent);
    moveReserves(economy, bank.id, business.bank, spent);
    bank.undistributedIncome -= spent;
    flows.bankSpent += spent;
    flows.byBank[bank.id].spent = spent;
  }

  // 9. The government spends what makes the month's gap equal to the chosen deficit.
  flows.governmentSpending = Math.max(
    0,
    flows.taxes + flows.remitted - flows.billInterest + settings.deficit,
  );
  fromTreasury(economy, business, flows.governmentSpending);

  // 10. A bank without enough capital left is closed and reopened.
  for (const event of resolveFailures(economy, settings.depositInsurance, rule)) {
    events.push(event);
    flows.bankFailures += 1;
    flows.insurancePaid += event.insurancePaid;
    flows.depositorLosses += event.depositorLosses;
    flows.loanLosses += event.interbankLosses;
    flows.byBank[otherBank(event.bank)].loanLosses += event.interbankLosses;
  }

  // 11. T-bills are rolled over by their holders. Only the net change is traded: new
  // bills cover a shortfall in the TGA, and a surplus retires bills.
  const issued = coverTreasuryShortfall(economy, settings.fedBuysNewDebt);
  flows.billsIssued = issued.billsIssued;
  flows.billsIssuedToFed = issued.billsIssuedToFed;
  while (settings.deficit < 0 && treasury.tga >= TBILL_VALUE && treasury.tBillsOutstanding > 0) {
    const bank = banks.find((b) => b.tBills > 0);
    const customer = customers.find((c) => c.tBills > 0);
    if (dealer.tBills > 0) {
      dealer.tBills -= 1;
      fromTreasury(economy, dealer, TBILL_VALUE);
    } else if (bank) {
      bank.tBills -= 1;
      bank.reserveBalance += TBILL_VALUE;
      treasury.tga -= TBILL_VALUE;
    } else if (fed.tBillAssets > 0) {
      fed.tBillAssets -= 1;
      treasury.tga -= TBILL_VALUE;
    } else if (customer) {
      customer.tBills -= 1;
      fromTreasury(economy, customer, TBILL_VALUE);
    } else {
      break;
    }
    treasury.tBillsOutstanding -= 1;
    flows.billsRetired += 1;
  }

  // 12. New borrowing, as far as each bank's capital allows. Borrowers spend it at once.
  // Nobody gets a new loan while behind on payments or out of work.
  customers.forEach((customer, index) => {
    if (customer.loanLiabilities === 0) return;
    const amount = monthlyShareOfLoan(
      start.customers[index].loanLiabilities,
      settings.newBorrowing,
    );
    if (amount === 0) return;
    const bank = bankOf(economy, customer.bank);
    const short = unmetRequirement(ratiosAfterLending(economy, bank.id, amount), rule);
    if (customer.monthsBehind > 0 || outOfWork(index) || short) {
      flows.refusedLoans += amount;
      return;
    }
    customer.loanLiabilities += amount;
    bank.loanAssets += amount;
    credit(economy, customer, amount);
    pay(economy, customer, business, amount);
    flows.newLoans += amount;
  });

  // 13. No reserve account ends the month overdrawn.
  const borrowed = settleReserves(economy, rule);
  flows.interbankBorrowed = borrowed.interbank;
  flows.discountBorrowed = borrowed.discount;

  return { economy, flows, events };
}
