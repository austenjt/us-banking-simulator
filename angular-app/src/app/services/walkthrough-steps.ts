import type { SimulationService } from './simulation.service';

/**
 * What a few balance sheet lines have to say. Unless `same` is set, every line named changes in
 * the step; with `same`, none does and that is the point. The tests hold each step to this.
 */
export interface TourNote {
  lines: string[];
  why: string;
  same?: boolean;
}

export interface TourStep {
  title: string;
  text: string; // what happens
  act?: (sim: SimulationService) => void;
  notes: TourNote[];
  fresh?: boolean; // starts again from the opening balances
  showsTime?: boolean; // shows the charts of the time panel
  summary?: boolean; // too much moves to explain, so only the headline lines are noted
}

/** A short story told on the real balance sheets, using the same operations as the buttons. */
export const TOUR: readonly TourStep[] = [
  {
    title: 'Money and debt, side by side',
    text:
      'This walkthrough tells a short story on the balance sheets, starting from the opening ' +
      'balances. After each step the lines that moved are shaded and numbered, and the matching ' +
      'note says why. A dashed outline marks a line to notice because it did not move. Your own ' +
      'run is set aside and comes back when you leave.',
    notes: [
      { lines: ['money.m1'], same: true, why: 'M1 is money people can spend: deposits and cash.' },
      {
        lines: ['money.totalDebt'],
        same: true,
        why:
          'Total debt is what customers and the business owe on loans, plus what the government ' +
          'owes on T-bills.',
      },
    ],
  },
  {
    title: 'A bank lends, and new money appears',
    text: 'Customer 1 takes a $5,000 mortgage from Bank A.',
    act: (sim) => sim.requestPropertyLoan(1, 5000),
    notes: [
      { lines: ['A.loans'], why: 'The mortgage is a new asset of Bank A: a promise to repay.' },
      {
        lines: ['A.deposits', 'C1.deposits'],
        why:
          'Bank A pays out the loan by adding to Customer 1’s deposit. No other account went ' +
          'down, so this money did not exist before.',
      },
      { lines: ['C1.loans', 'C1.properties'], why: 'The customer owes the loan and gets a home.' },
      {
        lines: ['A.totalAssets', 'A.total'],
        why: 'Both sides of the bank’s balance sheet grew by the same amount.',
      },
      { lines: ['money.deposits', 'money.m1'], why: 'More deposits means more money.' },
      { lines: ['money.privateDebt', 'money.totalDebt'], why: 'And just as much more debt.' },
      {
        lines: ['A.reserves', 'A.equity'],
        same: true,
        why:
          'No reserves were lent out and the bank is no richer yet. What limits lending is ' +
          'capital: the same equity now backs more assets, so the leverage ratio fell.',
      },
    ],
  },
  {
    title: 'Repaying destroys money',
    text: 'Customer 1 pays back $1,000 of the loan early.',
    act: (sim) => sim.prepayLoan(1),
    notes: [
      {
        lines: ['C1.deposits', 'A.deposits'],
        why: 'The payment leaves the deposit, and the bank owes that much less. Nobody receives it.',
      },
      { lines: ['C1.loans', 'A.loans'], why: 'The loan shrinks by the same amount.' },
      { lines: ['A.totalAssets', 'A.total'], why: 'The bank’s balance sheet shrinks.' },
      {
        lines: ['money.deposits', 'money.m1', 'money.privateDebt', 'money.totalDebt'],
        why: 'Money and debt fell together. If every loan were repaid, most of the money would go.',
      },
      {
        lines: ['A.reserves', 'A.equity'],
        same: true,
        why:
          'Repaid principal is not income. Interest is: it adds to the bank’s equity, and is ' +
          'money again only when the bank spends it.',
      },
    ],
  },
  {
    title: 'Spending only moves money',
    text: 'Customer 1 spends $1,000 at the business. Both bank at Bank A.',
    act: (sim) => sim.shopAtBusiness(1, 1000),
    notes: [
      { lines: ['C1.deposits', 'business.deposits'], why: 'One deposit falls and another rises.' },
      {
        lines: ['A.deposits', 'A.reserves'],
        same: true,
        why: 'Bank A owes the same total, to someone else. Nothing has to leave the bank.',
      },
      {
        lines: ['money.m1', 'money.totalDebt'],
        same: true,
        why: 'Spending neither creates nor destroys money or debt.',
      },
    ],
  },
  {
    title: 'Paying across banks moves reserves',
    text: 'The business pays Customer 2 a $2,000 paycheck. Customer 2 banks at Bank B.',
    act: (sim) => sim.depositPaycheck(2, 2000),
    notes: [
      { lines: ['business.deposits', 'C2.deposits'], why: 'The money changes hands.' },
      { lines: ['A.deposits', 'B.deposits'], why: 'So does the bank that owes it.' },
      {
        lines: ['A.reserves', 'B.reserves'],
        why:
          'Banks settle with each other in reserves, their accounts at the Fed. Bank A sends ' +
          'Bank B as much as the deposit that left.',
      },
      {
        lines: ['A.totalAssets', 'A.total', 'B.totalAssets', 'B.total'],
        why: 'One balance sheet shrinks and the other grows.',
      },
      {
        lines: ['fed.reserves', 'money.m1'],
        same: true,
        why: 'Total reserves and the money supply are unchanged. They only moved.',
      },
    ],
  },
  {
    title: 'Cash leaves the banks',
    text: 'Customer 1 withdraws $500 in cash.',
    act: (sim) => sim.withdrawCash(1, 500),
    notes: [
      { lines: ['C1.deposits', 'C1.cash'], why: 'A claim on the bank becomes banknotes.' },
      {
        lines: ['A.deposits', 'A.reserves', 'A.totalAssets', 'A.total'],
        why: 'Bank A gets the notes from the Fed and pays for them with reserves.',
      },
      {
        lines: ['fed.reserves', 'fed.currency'],
        why: 'On the Fed’s books one liability turns into another: reserves become currency.',
      },
      {
        lines: ['money.cash', 'money.deposits', 'money.reserves'],
        why: 'Cash rose, while deposits and reserves fell.',
      },
      {
        lines: ['money.m1', 'money.m0', 'fed.totalLiabilities'],
        same: true,
        why: 'Money (M1) and the monetary base only changed form.',
      },
    ],
  },
  {
    title: 'The government borrows',
    text: 'The Treasury creates a $1,000 T-bill, and the primary dealer buys it at auction.',
    act: (sim) => {
      sim.createTBill();
      sim.dealerBuyTBillAtAuction();
    },
    notes: [
      {
        lines: ['dealer.deposits', 'dealer.tBills'],
        why: 'The dealer swaps part of its deposit for a T-bill, which is a loan to the government.',
      },
      {
        lines: ['treasury.issued', 'money.nationalDebt', 'money.totalDebt'],
        why: 'A bill becomes debt when it is sold, not when it is created.',
      },
      {
        lines: ['B.deposits', 'B.reserves', 'B.totalAssets', 'B.total'],
        why: 'The dealer banks at Bank B, which sends reserves to the government’s account.',
      },
      {
        lines: ['treasury.tga', 'fed.tga'],
        why: 'The Treasury General Account is the Treasury’s asset and the Fed’s liability.',
      },
      {
        lines: ['fed.reserves', 'money.reserves', 'money.m0'],
        why: 'Those reserves have left the banking system.',
      },
      {
        lines: ['money.deposits', 'money.m1'],
        why: 'While it waits in the government’s account, the money is not counted as money.',
      },
      {
        lines: ['fed.totalLiabilities'],
        same: true,
        why: 'The Fed owes the same total, now partly to the Treasury.',
      },
    ],
  },
  {
    title: 'The government spends',
    text: 'The Treasury pays Customer 2 $1,000.',
    act: (sim) => sim.treasurySpend(2),
    notes: [
      { lines: ['treasury.tga', 'fed.tga'], why: 'The money leaves the government’s account.' },
      {
        lines: ['B.reserves', 'fed.reserves', 'money.reserves', 'money.m0'],
        why: 'It returns to the banking system as reserves of the recipient’s bank.',
      },
      {
        lines: ['C2.deposits', 'B.deposits', 'B.totalAssets', 'B.total'],
        why: 'Bank B credits the same amount to Customer 2.',
      },
      {
        lines: ['money.deposits', 'money.m1'],
        why: 'Money is back to what it was before the auction.',
      },
      {
        lines: ['money.nationalDebt'],
        same: true,
        why: 'The debt stays. Borrowing from savers and spending leaves the same money, more debt.',
      },
    ],
  },
  {
    title: 'The Fed buys the T-bill',
    text: 'The Fed buys that bill from the primary dealer: an open market operation.',
    act: (sim) => sim.fedBuyTBillFromDealer(),
    notes: [
      { lines: ['fed.tBills', 'fed.totalAssets'], why: 'The Fed now holds the bill.' },
      {
        lines: ['fed.reserves', 'B.reserves', 'fed.totalLiabilities', 'money.reserves', 'money.m0'],
        why: 'It pays with reserves that it creates on the spot.',
      },
      {
        lines: ['dealer.tBills', 'dealer.deposits', 'B.deposits', 'B.totalAssets', 'B.total'],
        why: 'The dealer is not a bank, so its bank takes the reserves and credits its deposit.',
      },
      {
        lines: ['money.deposits', 'money.m1'],
        why:
          'This is new money. Over the last three steps the government borrowed and spent, and ' +
          'the Fed replaced the saver as lender.',
      },
      {
        lines: ['treasury.issued', 'money.nationalDebt'],
        same: true,
        why: 'The Treasury owes just as much, now to the Fed.',
      },
    ],
  },
  {
    title: 'Banks lend each other reserves',
    text: 'Bank A borrows $1,000 of reserves overnight from Bank B.',
    act: (sim) => sim.bankBorrowOvernight('A'),
    notes: [
      {
        lines: ['A.reserves', 'B.reserves'],
        why: 'Reserves move from the lender to the borrower.',
      },
      {
        lines: ['B.interbankLoans', 'A.interbankDebt', 'money.interbank'],
        why: 'Bank B now has a claim on Bank A, which Bank A must repay with interest.',
      },
      { lines: ['A.totalAssets', 'A.total'], why: 'The borrower’s balance sheet grows.' },
      {
        lines: ['B.totalAssets', 'fed.reserves', 'money.m1'],
        same: true,
        why: 'The lender swapped one asset for another. No reserves or money were created.',
      },
    ],
  },
  {
    title: 'The Fed lends to a bank',
    text: 'Bank B borrows $1,000 at the Fed’s discount window.',
    act: (sim) => sim.bankBorrowFromFed('B'),
    notes: [
      { lines: ['fed.windowLoans', 'B.windowDebt'], why: 'The Fed lends, and the bank owes it.' },
      {
        lines: ['B.reserves', 'fed.reserves', 'money.reserves', 'money.m0'],
        why: 'These reserves are new. The Fed creates them by lending.',
      },
      {
        lines: ['fed.totalAssets', 'fed.totalLiabilities', 'B.totalAssets', 'B.total'],
        why: 'Both balance sheets grow.',
      },
      {
        lines: ['money.m1', 'money.totalDebt'],
        same: true,
        why: 'No one outside the banks got money. The debt totals here leave out what banks owe.',
      },
    ],
  },
  {
    title: 'A business borrows too',
    text: 'Bank A lends the business $5,000.',
    act: (sim) => sim.requestBusinessLoan(5000),
    notes: [
      { lines: ['A.businessLoans'], why: 'A new asset of Bank A, like a mortgage.' },
      {
        lines: ['A.deposits', 'business.deposits'],
        why: 'Bank A pays it out by adding to the business’s deposit. This is new money.',
      },
      { lines: ['business.loans'], why: 'The business owes it, with interest, over five years.' },
      { lines: ['A.totalAssets', 'A.total'], why: 'Both sides of Bank A’s balance sheet grew.' },
      { lines: ['money.deposits', 'money.m1'], why: 'More money.' },
      { lines: ['money.privateDebt', 'money.totalDebt'], why: 'And just as much more debt.' },
      {
        lines: ['A.reserves', 'A.equity'],
        same: true,
        why:
          'No reserves were lent. When capital is weighted by risk, a business loan counts in ' +
          'full, twice as much as a mortgage.',
      },
    ],
  },
  {
    title: 'A borrower defaults',
    text:
      'Customer 2 stops paying for good. Bank B takes the home, which in this step is worth 90% ' +
      'of the loan.',
    act: (sim) => {
      sim.updateSettings({ homeValue: 90 });
      sim.defaultOnLoan(2);
    },
    notes: [
      { lines: ['C2.loans', 'B.loans'], why: 'The loan is cancelled.' },
      {
        lines: ['C2.properties', 'B.property'],
        why: 'The home passes to the bank, which counts it at what it is worth.',
      },
      {
        lines: ['B.equity', 'B.retained'],
        why: 'The shortfall is the bank’s loss. It comes out of capital, not out of any deposit.',
      },
      { lines: ['B.totalAssets', 'B.total'], why: 'Bank B’s balance sheet is smaller.' },
      { lines: ['money.privateDebt', 'money.totalDebt'], why: 'Debt fell by the whole loan.' },
      {
        lines: ['C2.deposits', 'B.deposits', 'money.m1'],
        same: true,
        why:
          'The money once lent is still in people’s accounts. Bank B is now below the minimum ' +
          'leverage ratio, so it cannot lend until it rebuilds capital.',
      },
    ],
  },
  {
    title: 'Ten years go by',
    text:
      'Starting again from the opening balances, ten years pass in the typical economy: new ' +
      'borrowing runs ahead of repayment, the government runs a deficit and the banks keep some ' +
      'of their income. The charts in the Time and Debt panel show the path.',
    fresh: true,
    showsTime: true,
    summary: true,
    act: (sim) => sim.step(120),
    notes: [
      { lines: ['money.privateDebt'], why: 'Customers borrowed more than they paid back.' },
      { lines: ['money.nationalDebt'], why: 'Each month’s deficit added to the T-bills.' },
      {
        lines: ['money.totalDebt', 'money.m1'],
        why:
          'Total debt rose by more than money did. Under these settings debt keeps pulling ahead. ' +
          'That is a tendency, not a law: leave the walkthrough and try the other experiments.',
      },
    ],
  },
];
