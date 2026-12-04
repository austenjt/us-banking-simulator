export interface FedState {
  tBillAssets: number;          // Assets: T-Bills in SOMA portfolio (count)
  discountWindowLoans: number;  // Assets: outstanding loans to banks
  deferredAsset: number;        // Assets: losses to be made up before paying the Treasury again
  iorb: number;                 // Interest on Reserve Balances (policy rate %)
}

export interface BankState {
  reserveBalance: number;       // Assets: account at the Fed
  loanAssets: number;           // Assets: loans outstanding to customers
  tBills: number;               // Assets: T-Bills held (count)
  foreclosedProperty: number;   // Assets: homes taken from borrowers who defaulted
  depositLiabilities: number;   // Liabilities: owed to customers, the business and the dealer
  discountWindowDebt: number;   // Liabilities: owed to Fed (discount window)
  paidInCapital: number;        // Part of equity: what the owners put in
  undistributedIncome: number;  // Part of equity: income kept, less loan losses
  failures: number;             // Times the bank has failed and been reopened
}

/** Someone with a deposit that taxes and government payments move: a customer id or the business. */
export type TaxParty = number | 'business';

/** Anyone who can hold a T-Bill; a number is a customer id. */
export type TBillHolder = number | 'bank' | 'dealer' | 'fed';

export interface CustomerState {
  id: number;
  deposits: number;
  cash: number;
  loanLiabilities: number;
  properties: number;
  tBills: number;
  monthsBehind: number;         // consecutive months with a loan payment missed
  barredMonths: number;         // months until a new mortgage after a foreclosure
}

export interface BusinessState {
  deposits: number;             // Assets: deposit at the bank, used to pay wages
}

export interface TreasuryState {
  tBillsOutstanding: number;   // Liabilities: T-Bills sold and not yet redeemed (count)
  tBillsInventory: number;     // T-Bills created but not yet sold, so not yet debt (count)
  tga: number;                 // Assets: Treasury General Account balance at Fed
}

export interface PrimaryDealerState {
  tBills: number;              // T-Bills in inventory (count)
  deposits: number;            // Assets: deposit at the bank
}

/** Every balance sheet in the simulation. */
export interface Economy {
  fed: FedState;
  bank: BankState;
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
  bankIncome: number;       // interest the bank earned, less interest it paid
  bankSpent: number;
  fedIncome: number;        // interest the Fed received
  reserveInterest: number;  // interest the Fed paid on reserves
  remitted: number;         // Fed profit sent to the Treasury
  deferredChange: number;   // change in the Fed's deferred asset
  billInterest: number;
  governmentSpending: number;
  billsIssued: number;      // count
  billsIssuedToFed: number; // count, included in billsIssued
  billsRetired: number;     // count
  discountBorrowed: number; // borrowed automatically to cover a reserve shortfall
  defaults: number;         // count
  loanLosses: number;       // written off by the bank, after the value of the homes
  bankFailures: number;     // count
  insurancePaid: number;    // paid by the government to reopen a failed bank
  depositorLosses: number;  // deposits wiped out when the bank failed
}

/** Something that happened during a month and deserves its own line in the ledger. */
export type EconomyEvent = DefaultEvent | FailureEvent;

export interface DefaultEvent {
  type: 'default';
  customerId: number;
  loan: number;       // debt cancelled
  homeValue: number;  // what the bank got for it, as foreclosed property
  loss: number;       // the rest, which comes out of the bank's equity
}

export interface FailureEvent {
  type: 'failure';
  insured: boolean;
  insurancePaid: number;
  depositorLosses: number;
  equity: number;     // of the reopened bank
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
