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
  depositLiabilities: number;   // Liabilities: owed to customers, the business and the dealer
  discountWindowDebt: number;   // Liabilities: owed to Fed (discount window)
}

export interface CustomerState {
  id: number;
  deposits: number;
  cash: number;
  loanLiabilities: number;
  properties: number;
  tBills: number;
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

export interface LogEntry {
  time: string;
  message: string;
}
