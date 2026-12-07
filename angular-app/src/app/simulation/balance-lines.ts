import type { BankId, Economy } from '../models/simulation.models';
import { BANK_IDS, TBILL_VALUE, bankAssetsOf, bankEquityOf, bankOf } from './engine';

/** One line of a balance sheet as a panel shows it, named so that it can be pointed at. */
export interface BalanceLine {
  owner: string; // the panel it is on
  label: string;
  value: number;
  format: 'money' | 'count';
}

/** Every balance sheet line of the dashboard, keyed by the `line` its data row carries. */
export function balanceLines(economy: Economy): Map<string, BalanceLine> {
  const lines = new Map<string, BalanceLine>();
  const add = (
    key: string,
    owner: string,
    label: string,
    value: number,
    format: BalanceLine['format'] = 'money',
  ) => lines.set(key, { owner, label, value, format });

  const { fed, banks, customers, business, treasury, dealer } = economy;
  const total = (amounts: number[]) => amounts.reduce((sum, amount) => sum + amount, 0);

  for (const c of customers) {
    const owner = `Customer ${c.id}`;
    add(`C${c.id}.deposits`, owner, 'Deposits', c.deposits);
    add(`C${c.id}.cash`, owner, 'Cash', c.cash);
    add(`C${c.id}.tBills`, owner, 'T-bills', c.tBills * TBILL_VALUE);
    add(`C${c.id}.properties`, owner, 'Properties', c.properties, 'count');
    add(`C${c.id}.loans`, owner, 'Loans', c.loanLiabilities);
  }
  add('business.deposits', 'Business', 'Deposits', business.deposits);
  add('business.loans', 'Business', 'Loans', business.loanLiabilities);

  for (const id of BANK_IDS) {
    const bank = bankOf(economy, id);
    const owner = `Bank ${id}`;
    const other: BankId = id === 'A' ? 'B' : 'A';
    const equity = bankEquityOf(bank);
    add(`${id}.reserves`, owner, 'Reserves at Fed', bank.reserveBalance);
    add(`${id}.loans`, owner, 'Mortgages', bank.loanAssets);
    add(`${id}.businessLoans`, owner, 'Business loans', bank.businessLoans);
    add(`${id}.tBills`, owner, 'T-bills', bank.tBills * TBILL_VALUE);
    add(`${id}.interbankLoans`, owner, `Lent to Bank ${other}`, bank.interbankLoans);
    add(`${id}.property`, owner, 'Foreclosed property', bank.foreclosedProperty);
    add(`${id}.totalAssets`, owner, 'Total assets', bankAssetsOf(bank));
    add(`${id}.deposits`, owner, 'Deposits', bank.depositLiabilities);
    add(`${id}.interbankDebt`, owner, `Owed to Bank ${other}`, bank.interbankDebt);
    add(`${id}.windowDebt`, owner, 'Discount window debt', bank.discountWindowDebt);
    add(`${id}.equity`, owner, 'Equity (capital)', equity);
    add(
      `${id}.total`,
      owner,
      'Total liabilities and equity',
      bank.depositLiabilities + bank.interbankDebt + bank.discountWindowDebt + equity,
    );
    add(`${id}.retained`, owner, 'Retained earnings', bank.undistributedIncome);
  }

  add('dealer.tBills', 'Primary Dealer', 'T-bills', dealer.tBills * TBILL_VALUE);
  add('dealer.deposits', 'Primary Dealer', 'Deposits', dealer.deposits);

  const reserves = total(banks.map((b) => b.reserveBalance));
  const cash = total(customers.map((c) => c.cash));
  const fedBills = fed.tBillAssets * TBILL_VALUE;
  add('fed.tBills', 'Federal Reserve', 'T-bills', fedBills);
  add('fed.windowLoans', 'Federal Reserve', 'Discount window loans', fed.discountWindowLoans);
  add('fed.deferredAsset', 'Federal Reserve', 'Deferred asset', fed.deferredAsset);
  add(
    'fed.totalAssets',
    'Federal Reserve',
    'Total assets',
    fedBills + fed.discountWindowLoans + fed.deferredAsset,
  );
  add('fed.reserves', 'Federal Reserve', 'Reserve balances', reserves);
  add('fed.currency', 'Federal Reserve', 'Currency in circulation', cash);
  add('fed.tga', 'Federal Reserve', 'Treasury General Account', treasury.tga);
  add(
    'fed.totalLiabilities',
    'Federal Reserve',
    'Total liabilities',
    reserves + cash + treasury.tga,
  );

  const nationalDebt = treasury.tBillsOutstanding * TBILL_VALUE;
  add('treasury.tga', 'US Treasury', 'Treasury General Account', treasury.tga);
  add('treasury.issued', 'US Treasury', 'T-bills issued', nationalDebt);
  add('treasury.unsold', 'US Treasury', 'Unsold T-bills', treasury.tBillsInventory, 'count');

  const deposits = total(customers.map((c) => c.deposits)) + business.deposits + dealer.deposits;
  const privateDebt = total(customers.map((c) => c.loanLiabilities)) + business.loanLiabilities;
  const lent = total(banks.map((b) => b.interbankLoans));
  add('money.cash', 'Time and Debt', 'Cash in circulation', cash);
  add('money.deposits', 'Time and Debt', 'Bank deposits', deposits);
  add('money.m1', 'Time and Debt', 'M1', cash + deposits);
  add('money.reserves', 'Time and Debt', 'Reserves at the Fed', reserves);
  add('money.interbank', 'Time and Debt', 'Lent between banks overnight', lent);
  add('money.m0', 'Time and Debt', 'Monetary base (M0)', reserves + cash);
  add('money.nationalDebt', 'Time and Debt', 'National debt', nationalDebt);
  add('money.privateDebt', 'Time and Debt', 'Private debt', privateDebt);
  add('money.totalDebt', 'Time and Debt', 'Total debt', nationalDebt + privateDebt);

  return lines;
}
