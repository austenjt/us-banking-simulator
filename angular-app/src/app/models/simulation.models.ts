export interface FedState {
  tBillAssets: number;          // Assets: T-Bills in SOMA portfolio (count)
  discountWindowLoans: number;  // Assets: outstanding loans to banks
  deferredAsset: number;        // Assets: losses to be made up before paying the Treasury again
  iorb: number;                 // Interest on Reserve Balances (policy rate %)
}

/**
 * The capital requirements the banks live under: one leverage ratio, as a community bank may
 * choose, or ratios in which assets count by how risky they are.
 */
export type CapitalRegime = 'leverage' | 'riskWeighted';

export interface CapitalRule {
  regime: CapitalRegime;
  minimum: number;             // %, of the leverage ratio or of the total capital ratio
}

/** The two commercial banks. */
export type BankId = 'A' | 'B';

export interface BankState {
  id: BankId;
  reserveBalance: number;       // Assets: account at the Fed
  loanAssets: number;           // Assets: mortgages, including any bought from the other bank
  businessLoans: number;        // Assets: loans to the business
  tBills: number;               // Assets: T-Bills held (count)
  interbankLoans: number;       // Assets: lent overnight to the other bank
  foreclosedProperty: number;   // Assets: homes taken from borrowers who defaulted
  depositLiabilities: number;   // Liabilities: owed to customers, the business and the dealer
  discountWindowDebt: number;   // Liabilities: owed to Fed (discount window)
  interbankDebt: number;        // Liabilities: borrowed overnight from the other bank
  paidInCapital: number;        // Part of equity: what the owners put in
  undistributedIncome: number;  // Part of equity: income kept, less loan losses
  failures: number;             // Times the bank has failed and been reopened
}

/** Someone with a deposit that taxes and government payments move: a customer id or the business. */
export type TaxParty = number | 'business';

/** Anyone who can hold a T-Bill; a number is a customer id. */
export type TBillHolder = number | BankId | 'dealer' | 'fed';

/** A deposit held at one of the banks. */
export interface Account {
  bank: BankId;
  deposits: number;
}

export interface CustomerState extends Account {
  id: number;
  cash: number;
  loanLiabilities: number;
  loanSold: number;             // the part of the loan that the other bank now owns
  properties: number;
  tBills: number;
  monthsBehind: number;         // consecutive months with a loan payment missed
  barredMonths: number;         // months until a new mortgage after a foreclosure
}

export interface BusinessState extends Account {
  loanLiabilities: number;      // owed to its bank
  installment: number;          // principal due each month
  monthsBehind: number;         // consecutive months with a loan payment missed
  barredMonths: number;         // months until a new loan after a default
}

export interface TreasuryState {
  tBillsOutstanding: number;   // Liabilities: T-Bills sold and not yet redeemed (count)
  tBillsInventory: number;     // T-Bills created but not yet sold, so not yet debt (count)
  tga: number;                 // Assets: Treasury General Account balance at Fed
}

export interface PrimaryDealerState extends Account {
  tBills: number;              // T-Bills in inventory (count)
}

/** Every balance sheet in the simulation. */
export interface Economy {
  fed: FedState;
  banks: BankState[];           // Bank A, then Bank B
  customers: CustomerState[];
  business: BusinessState;
  treasury: TreasuryState;
  dealer: PrimaryDealerState;
}

/** How people, the bank and the government behave as time passes. */
export interface PolicySettings {
  newBorrowing: number;    // new loans each year, as a % of private debt
  repayment: number;       // principal repaid each year, as a % of private debt
  saving: number;          // % of take-home pay that customers do not spend
  bankSpending: number;    // % of the bank's income that it spends again
  deficit: number;         // government deficit in dollars a month; negative is a surplus
  fedBuysNewDebt: boolean; // new T-bills end up at the Fed instead of with savers
  jobLoss: boolean;        // the first customer earns no wage
  homeValue: number;       // what a foreclosed home is worth, as a % of the loan on it
  depositInsurance: boolean; // the FDIC protects depositors when the bank fails
}

/** What moved during one month, or the sum over several months. */
export interface MonthFlows {
  wages: number;
  taxes: number;
  consumption: number;
  loanInterest: number;
  principalRepaid: number;
  missedPayments: number;
  newLoans: number;
  refusedLoans: number;
  bankIncome: number;       // interest the banks earned, less interest they paid
  bankSpent: number;
  byBank: Record<BankId, BankFlows>;
  fedIncome: number;        // interest the Fed received
  reserveInterest: number;  // interest the Fed paid on reserves
  remitted: number;         // Fed profit sent to the Treasury
  deferredChange: number;   // change in the Fed's deferred asset
  billInterest: number;
  governmentSpending: number;
  billsIssued: number;      // count
  billsIssuedToFed: number; // count, included in billsIssued
  billsRetired: number;     // count
  discountBorrowed: number; // new borrowing at the discount window to cover reserves
  interbankBorrowed: number; // new overnight borrowing from the other bank
  defaults: number;         // count
  loanLosses: number;       // written off on loans, after the value of the homes
  bankFailures: number;     // count
  insurancePaid: number;    // paid by the government to reopen a failed bank
  depositorLosses: number;  // deposits wiped out when the bank failed
}

/** The part of a month's flows that belongs to one bank. */
export interface BankFlows {
  income: number;
  spent: number;
  loanLosses: number;       // on mortgages, and on overnight loans to a bank that failed
}

/** Something that happened during a month and deserves its own line in the ledger. */
export type EconomyEvent = DefaultEvent | BusinessDefaultEvent | FailureEvent;

export interface DefaultEvent {
  type: 'default';
  customerId: number;
  loan: number;       // debt cancelled
  homeValue: number;  // what the owners of the loan got for it, as foreclosed property
  loss: number;       // the rest, which comes out of their equity
  losses: Record<BankId, number>; // each bank's part of that loss
}

export interface BusinessDefaultEvent {
  type: 'businessDefault';
  bank: BankId;       // the lender, which loses the whole loan
  loan: number;
}

export interface FailureEvent {
  type: 'failure';
  bank: BankId;
  interbankLosses: number; // lost by the other bank on its overnight loan
  insured: boolean;
  insurancePaid: number;
  depositorLosses: number;
  equity: number;     // of the reopened bank
}

/** What a bank had to borrow to keep its reserve account from being overdrawn. */
export interface Funding {
  bank: BankId;
  interbank: number;  // overnight, from the other bank
  discount: number;   // from the Fed's discount window
}

/** The headline totals at the end of a month. */
export interface Snapshot {
  month: number;
  money: number;
  privateDebt: number;
  governmentDebt: number;
  wages: number;
  missedPayments: number;
}

export interface LogEntry {
  time: string;
  message: string;
}
