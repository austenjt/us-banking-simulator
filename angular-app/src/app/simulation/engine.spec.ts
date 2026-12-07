import {
  BankId,
  BankState,
  CapitalRule,
  Economy,
  MonthFlows,
  PolicySettings,
} from '../models/simulation.models';
import {
  addFlows,
  bankEquityOf,
  bankOf,
  capitalRatiosOf,
  coverReserveShortfalls,
  businessPaymentDue,
  collectBusinessPayment,
  coverTreasuryShortfall,
  credit,
  lendToBusiness,
  writeOffBusinessLoan,
  depositorsOf,
  emptyFlows,
  foreclose,
  fromTreasury,
  isFailing,
  lendOvernight,
  leverageRatioOf,
  loanHeldBy,
  loanPaymentDue,
  pay,
  ratiosAfterLending,
  requirementsOf,
  riskAssetsOf,
  riskWeightedAssetsOf,
  unmetRequirement,
  resolveFailure,
  resolveFailures,
  saleableLoans,
  sellLoans,
  snapshotOf,
  stepMonth,
} from './engine';
import { DEFAULT_SETTINGS, EXPERIMENTS } from './experiments';

const leverage = (minimum: number): CapitalRule => ({ regime: 'leverage', minimum });

const bank = (
  id: BankId,
  reserveBalance: number,
  loanAssets: number,
  depositLiabilities: number,
  paidInCapital: number,
): BankState => ({
  id,
  reserveBalance,
  loanAssets,
  businessLoans: 0,
  tBills: 5,
  interbankLoans: 0,
  foreclosedProperty: 0,
  depositLiabilities,
  discountWindowDebt: 0,
  interbankDebt: 0,
  paidInCapital,
  undistributedIncome: 0,
  failures: 0,
});

const customer = (id: number, at: BankId, deposits: number, loan: number) => ({
  id,
  bank: at,
  deposits,
  cash: 0,
  loanLiabilities: loan,
  loanSold: 0,
  properties: 1,
  tBills: 0,
  monthsBehind: 0,
  barredMonths: 0,
});

const opening = (): Economy => ({
  fed: { tBillAssets: 30, discountWindowLoans: 0, deferredAsset: 0, iorb: 3.9 },
  banks: [bank('A', 12000, 50000, 60000, 7000), bank('B', 18000, 30000, 48000, 5000)],
  customers: [customer(1, 'A', 10000, 50000), customer(2, 'B', 8000, 30000)],
  business: {
    bank: 'A',
    deposits: 50000,
    loanLiabilities: 0,
    installment: 0,
    monthsBehind: 0,
    barredMonths: 0,
  },
  treasury: { tBillsOutstanding: 40, tBillsInventory: 0, tga: 0 },
  dealer: { bank: 'B', tBills: 0, deposits: 40000 },
});

const settingsOf = (id: string): PolicySettings => EXPERIMENTS.find((e) => e.id === id)!.settings;

const expectBalanced = (economy: Economy, month: number) => {
  const { fed, banks, customers, business, treasury, dealer } = economy;
  const [a, b] = banks;
  const sum = (pick: (c: (typeof customers)[number]) => number) =>
    customers.reduce((total, c) => total + pick(c), 0);

  for (const each of banks) {
    const at = `Bank ${each.id}, month ${month}`;
    const equity =
      each.reserveBalance +
      each.loanAssets +
      each.businessLoans +
      each.interbankLoans +
      each.tBills * 1000 +
      each.foreclosedProperty -
      each.depositLiabilities -
      each.discountWindowDebt -
      each.interbankDebt;
    const deposits = depositorsOf(economy)
      .filter((account) => account.bank === each.id)
      .reduce((total, account) => total + account.deposits, 0);

    expect(each.depositLiabilities, `deposits, ${at}`).toBe(deposits);
    expect(each.loanAssets, `loans, ${at}`).toBe(sum((c) => loanHeldBy(c, each.id)));
    expect(each.businessLoans, `business loans, ${at}`).toBe(
      business.bank === each.id ? business.loanLiabilities : 0,
    );
    expect(equity, `equity, ${at}`).toBe(each.paidInCapital + each.undistributedIncome);
  }
  expect([a.interbankLoans, b.interbankLoans], `overnight, month ${month}`).toEqual([
    b.interbankDebt,
    a.interbankDebt,
  ]);
  expect(a.discountWindowDebt + b.discountWindowDebt, `window, month ${month}`).toBe(
    fed.discountWindowLoans,
  );
  expect(
    fed.tBillAssets * 1000 + fed.discountWindowLoans + fed.deferredAsset,
    `Fed, month ${month}`,
  ).toBe(a.reserveBalance + b.reserveBalance + sum((c) => c.cash) + treasury.tga);
  expect(treasury.tBillsOutstanding, `T-bills, month ${month}`).toBe(
    fed.tBillAssets + a.tBills + b.tBills + dealer.tBills + sum((c) => c.tBills),
  );
  for (const balance of [
    ...banks.flatMap((each) => [
      each.reserveBalance,
      each.interbankLoans,
      each.interbankDebt,
      each.discountWindowDebt,
      each.foreclosedProperty,
    ]),
    business.deposits,
    business.loanLiabilities,
    business.installment,
    dealer.deposits,
    treasury.tga,
    fed.deferredAsset,
    ...customers.flatMap((c) => [
      c.deposits,
      c.loanLiabilities,
      c.loanSold,
      c.loanLiabilities - c.loanSold,
    ]),
  ]) {
    expect(Number.isInteger(balance) && balance >= 0, `balance ${balance}, month ${month}`).toBe(
      true,
    );
  }
};

/** Runs the engine and returns where it ends up, with everything that moved on the way. */
const run = (
  settings: PolicySettings,
  months: number,
  start: Economy = opening(),
  check = false,
  rule = leverage(8),
) => {
  let economy = start;
  let flows: MonthFlows = emptyFlows();
  for (let month = 1; month <= months; month++) {
    const result = stepMonth(economy, settings, rule);
    economy = result.economy;
    flows = addFlows(flows, result.flows);
    if (check) expectBalanced(economy, month);
  }
  return { economy, flows, totals: snapshotOf(economy, months, flows) };
};

describe('monthly engine', () => {
  it('moves one month of wages, taxes, payments and loans', () => {
    const start = opening();

    const { economy, flows } = stepMonth(start, DEFAULT_SETTINGS, leverage(8));

    expect(start).toEqual(opening());
    expect(flows).toMatchObject({
      wages: 5000,
      taxes: 1000,
      loanInterest: 400,
      principalRepaid: 333,
      newLoans: 533,
      missedPayments: 0,
      reserveInterest: 98,
      fedIncome: 98,
      bankIncome: 530,
      bankSpent: 424,
      byBank: { A: { income: 305, spent: 244 }, B: { income: 225, spent: 180 } },
    });
    expect(economy.banks.map((b) => b.undistributedIncome)).toEqual([61, 45]);
    expect(economy.banks.map((b) => b.loanAssets)).toEqual([50125, 30075]);
    expectBalanced(economy, 1);
  });

  it('splits a payment into a month of interest and principal', () => {
    expect(loanPaymentDue(50000, 5)).toEqual({ interest: 250, principal: 208, total: 458 });
    expect(loanPaymentDue(100, 5)).toEqual({ interest: 1, principal: 1, total: 2 });
    expect(loanPaymentDue(0, 5)).toEqual({ interest: 0, principal: 0, total: 0 });
  });

  for (const experiment of EXPERIMENTS) {
    it(`balances every month of fifty years: ${experiment.name}`, () => {
      const start = opening();
      start.fed.iorb = experiment.policyRate ?? start.fed.iorb;

      run(experiment.settings, 600, start, true, {
        regime: experiment.capitalRegime ?? 'leverage',
        minimum: 8,
      });
    });
  }

  it('balances a long surplus, retiring T-bills', () => {
    const { flows, totals } = run({ ...DEFAULT_SETTINGS, deficit: -500 }, 120, opening(), true);

    expect(flows.billsRetired).toBeGreaterThan(0);
    expect(totals.governmentDebt).toBeLessThan(40000);
  });

  it('keeps debt and money flat when every dollar of income is spent again', () => {
    const { flows, totals } = run(settingsOf('recirculation'), 600);

    expect(totals).toMatchObject({ money: 108000, privateDebt: 80000, governmentDebt: 40000 });
    expect(flows.loanInterest).toBe(600 * 400);
  });

  it('adds to total debt every year in the typical economy', () => {
    let economy = opening();
    let debt = 120000;
    for (let year = 1; year <= 30; year++) {
      economy = run(DEFAULT_SETTINGS, 12, economy).economy;
      const totals = snapshotOf(economy, year * 12, emptyFlows());
      expect(totals.privateDebt + totals.governmentDebt).toBeGreaterThan(debt);
      debt = totals.privateDebt + totals.governmentDebt;
    }
  });

  it('shrinks money along with debt when everyone repays, until payments are missed', () => {
    const { flows, totals } = run(settingsOf('repay'), 120);

    expect(totals.privateDebt).toBeLessThan(20000);
    expect(totals.money).toBeLessThan(50000);
    expect(flows.missedPayments).toBeGreaterThan(0);
  });

  it('drains money when the banks keep their income, until both borrowers default', () => {
    const before = run(settingsOf('hoard'), 120);
    const after = run(settingsOf('hoard'), 180);

    expect(before.totals.privateDebt).toBe(80000);
    expect(before.totals.money).toBeLessThan(50000);
    expect(after.flows).toMatchObject({ defaults: 2, bankFailures: 0 });
    expect(after.totals.privateDebt).toBe(0);
  });

  it('holds money up against hoarding banks only by more than doubling debt', () => {
    const { flows, totals } = run({ ...settingsOf('hoard'), newBorrowing: 13 }, 120);

    expect(totals.money).toBeGreaterThanOrEqual(108000);
    expect(totals.privateDebt).toBeGreaterThan(160000);
    expect(flows.missedPayments).toBe(0);
  });

  it('replaces private debt with government debt in a credit crunch', () => {
    const { totals } = run(settingsOf('crunch'), 120);

    expect(totals.privateDebt).toBeLessThan(40000);
    expect(totals.governmentDebt).toBeGreaterThan(100000);
    expect(totals.money).toBeGreaterThan(108000);
  });

  it('books a deferred asset when the policy rate rises, and pays the Treasury when it falls', () => {
    const high = opening();
    high.fed.iorb = 5.4;
    const low = opening();
    low.fed.iorb = 1;

    const raised = run(DEFAULT_SETTINGS, 12, high);
    const lowered = run(DEFAULT_SETTINGS, 12, low);

    expect(raised.flows.remitted).toBe(0);
    expect(raised.economy.fed.deferredAsset).toBeGreaterThan(0);
    expect(lowered.flows.remitted).toBeGreaterThan(0);
    expect(lowered.economy.fed.deferredAsset).toBe(0);
  });

  it('makes up a deferred asset before sending anything to the Treasury', () => {
    const start = opening();
    start.fed.iorb = 1;
    start.fed.deferredAsset = 50;
    credit(start, start.business, 50);
    bankOf(start, 'A').reserveBalance += 50;

    const { economy, flows } = stepMonth(start, DEFAULT_SETTINGS, leverage(8));

    expect(economy.fed.deferredAsset).toBe(0);
    expect(flows.deferredChange).toBe(-50);
    expect(flows.remitted).toBe(flows.fedIncome - flows.reserveInterest - 50);
  });

  it('sells new T-bills to the dealer, or leaves them with the Fed', () => {
    const settings = { ...DEFAULT_SETTINGS, deficit: 2000 };

    const saved = stepMonth(opening(), settings, leverage(8));
    const bought = stepMonth(opening(), { ...settings, fedBuysNewDebt: true }, leverage(8));

    expect(saved.flows).toMatchObject({ billsIssued: 2, billsIssuedToFed: 0 });
    expect(saved.economy.dealer.tBills).toBe(2);
    expect(bought.flows).toMatchObject({ billsIssued: 2, billsIssuedToFed: 2 });
    expect(bought.economy.fed.tBillAssets).toBe(32);
  });

  it('refuses new loans that would breach the minimum leverage ratio', () => {
    const { flows, economy } = stepMonth(opening(), DEFAULT_SETTINGS, leverage(25));

    expect(flows.newLoans).toBe(0);
    expect(flows.refusedLoans).toBe(533);
    expect(economy.banks.map((b) => b.loanAssets)).toEqual([49792, 29875]);
  });

  it('pays nothing out while below the minimum leverage ratio', () => {
    const { flows, economy } = stepMonth(opening(), DEFAULT_SETTINGS, leverage(25));

    expect(flows.bankSpent).toBe(0);
    expect(economy.banks[0].undistributedIncome + economy.banks[1].undistributedIncome).toBe(
      flows.bankIncome,
    );
  });
});

describe('two banks', () => {
  it('moves reserves along with a payment from one bank to the other', () => {
    const economy = opening();

    pay(economy, economy.customers[1], economy.business, 1000);

    expect(economy.banks.map((b) => b.reserveBalance)).toEqual([13000, 17000]);
    expect(economy.banks.map((b) => b.depositLiabilities)).toEqual([61000, 47000]);
    expectBalanced(economy, 0);
  });

  it('covers a short bank from the other one overnight', () => {
    const economy = opening();
    fromTreasury(economy, economy.dealer, -20000);

    const funding = coverReserveShortfalls(economy, leverage(8));

    expect(funding).toEqual([{ bank: 'B', interbank: 2000, discount: 0 }]);
    expect(economy.banks[0]).toMatchObject({ reserveBalance: 10000, interbankLoans: 2000 });
    expect(economy.banks[1]).toMatchObject({ reserveBalance: 0, interbankDebt: 2000 });
    expectBalanced(economy, 0);
  });

  it('sends a bank short of capital to the discount window instead', () => {
    const economy = opening();
    fromTreasury(economy, economy.dealer, -20000);

    const funding = coverReserveShortfalls(economy, leverage(50));

    expect(funding).toEqual([{ bank: 'B', interbank: 0, discount: 2000 }]);
    expectBalanced(economy, 0);
  });

  it('takes what the other bank cannot spare from the discount window', () => {
    const economy = opening();
    fromTreasury(economy, economy.business, -11500);
    fromTreasury(economy, economy.dealer, -20000);

    const funding = coverReserveShortfalls(economy, leverage(8));

    expect(funding).toEqual([{ bank: 'B', interbank: 500, discount: 1500 }]);
    expectBalanced(economy, 0);
  });

  it('calls in its own overnight loan before borrowing', () => {
    const economy = opening();
    lendOvernight(economy, 'A', 12000);
    fromTreasury(economy, economy.customers[0], -1000);

    const funding = coverReserveShortfalls(economy, leverage(8));

    expect(funding).toEqual([]);
    expect(economy.banks[0]).toMatchObject({ reserveBalance: 0, interbankLoans: 11000 });
    expectBalanced(economy, 0);
  });

  it('cancels loans the banks have made each other before covering a shortfall', () => {
    const economy = opening();
    lendOvernight(economy, 'A', 12000);
    lendOvernight(economy, 'B', 20000);
    fromTreasury(economy, economy.dealer, -30000);

    coverReserveShortfalls(economy, leverage(8));

    expect(economy.banks.map((b) => Math.min(b.interbankLoans, b.interbankDebt))).toEqual([0, 0]);
    expectBalanced(economy, 0);
  });

  it('repays an overnight loan once the borrower has the reserves, with interest', () => {
    const start = opening();
    lendOvernight(start, 'A', 6000);

    const { economy, flows } = stepMonth(start, settingsOf('recirculation'), leverage(8));

    expect(economy.banks.map((b) => b.interbankDebt)).toEqual([0, 0]);
    // Bank A earns $20 on the loan, 3.95% on $6,000, and Bank B pays it.
    expect(flows.byBank.A.income).toBe(250 + 20 + 16 + 20);
    expect(flows.byBank.B.income).toBe(150 + 78 + 16 - 20);
    expectBalanced(economy, 1);
  });

  it('opens an overnight market in the typical economy as Bank B runs out of reserves', () => {
    const { economy, flows } = run(DEFAULT_SETTINGS, 60);

    expect(flows.interbankBorrowed).toBeGreaterThan(0);
    expect(flows.discountBorrowed).toBe(0);
    expect(economy.banks[1].reserveBalance).toBe(0);
    expect(economy.banks[1].interbankDebt).toBeGreaterThan(0);
  });

  it('lends a bank what it needs when it would end a month short of reserves', () => {
    // Every reserve is in the TGA, so Bank B cannot settle the dealer's new T-bills.
    const start = opening();
    fromTreasury(start, start.business, -12000);
    fromTreasury(start, start.dealer, -18000);

    // The TGA's balance is spent at Bank A, and more besides, paid for with bills sold to the dealer.
    const settings = { ...DEFAULT_SETTINGS, deficit: 36000 };
    const trusted = stepMonth(start, settings, leverage(8));
    const distrusted = stepMonth(start, settings, leverage(100));

    expect(trusted.flows.interbankBorrowed).toBeGreaterThan(0);
    expect(distrusted.flows.interbankBorrowed).toBe(0);
    expect(distrusted.flows.discountBorrowed).toBeGreaterThan(0);
    expectBalanced(trusted.economy, 1);
    expectBalanced(distrusted.economy, 1);
  });

  it('sells loans for reserves without changing money, debt or either leverage ratio', () => {
    const economy = opening();
    const ratios = economy.banks.map(leverageRatioOf);

    expect(sellLoans(economy, 'A', 5000)).toBe(5000);

    expect(economy.banks[0]).toMatchObject({ loanAssets: 45000, reserveBalance: 17000 });
    expect(economy.banks[1]).toMatchObject({ loanAssets: 35000, reserveBalance: 13000 });
    expect(economy.customers[0]).toMatchObject({ loanLiabilities: 50000, loanSold: 5000 });
    expect(economy.banks.map(leverageRatioOf)).toEqual(ratios);
    expectBalanced(economy, 0);
  });

  it('sells back the loans it bought before any of its own', () => {
    const economy = opening();
    sellLoans(economy, 'A', 5000);

    sellLoans(economy, 'B', 7000);

    expect(economy.customers.map((c) => c.loanSold)).toEqual([0, 2000]);
    expectBalanced(economy, 0);
  });

  it('offers no loan whose borrower is behind', () => {
    const economy = opening();
    economy.customers[0].monthsBehind = 1;

    expect(saleableLoans(economy, 'A')).toBe(0);
    expect(sellLoans(economy, 'A', 5000)).toBe(0);
  });

  it('passes the buyer its share of every payment', () => {
    const start = opening();
    sellLoans(start, 'A', 10000);

    const { economy, flows } = stepMonth(start, DEFAULT_SETTINGS, leverage(8));

    // A fifth of Customer 1's $250 interest and $208 principal now goes to Bank B.
    expect(economy.customers[0].loanSold).toBe(10000 - 42);
    expect(flows.loanInterest).toBe(400);
    expect(flows.byBank.A.income).toBe(200 + 72 + 16);
    expect(flows.byBank.B.income).toBe(150 + 50 + 26 + 16);
    expectBalanced(economy, 1);
  });

  it('splits the loss on a sold loan between its owners', () => {
    const economy = opening();
    sellLoans(economy, 'A', 10000);

    const event = foreclose(economy, 1, 70);

    expect(event).toMatchObject({ loss: 15000, losses: { A: 12000, B: 3000 } });
    expect(economy.banks.map((b) => b.foreclosedProperty)).toEqual([28000, 7000]);
    expectBalanced(economy, 0);
  });
});

describe('defaults and bank failure', () => {
  const jobLoss = settingsOf('jobloss');

  it('cancels the debt and keeps the home, without touching any deposit', () => {
    const economy = opening();

    const event = foreclose(economy, 2, 90);

    expect(event).toMatchObject({ loan: 30000, homeValue: 27000, loss: 3000 });
    expect(economy.customers[1]).toMatchObject({
      deposits: 8000,
      loanLiabilities: 0,
      properties: 0,
      barredMonths: 84,
    });
    expect(economy.banks[1]).toMatchObject({ loanAssets: 0, foreclosedProperty: 27000 });
    expect(bankEquityOf(economy.banks[1])).toBe(2000);
    expect(isFailing(economy.banks[1])).toBe(false);
    expectBalanced(economy, 0);
  });

  it('forecloses after six months behind, and counts down the bar on new loans', () => {
    const start = opening();
    pay(start, start.customers[0], start.business, 10000);

    const five = run(jobLoss, 5, start);
    const six = run(jobLoss, 1, five.economy);
    const seven = run(jobLoss, 1, six.economy);

    expect(five.economy.customers[0].monthsBehind).toBe(5);
    expect(five.flows.defaults).toBe(0);
    expect(six.flows.defaults).toBe(1);
    expect(six.economy.customers[0]).toMatchObject({ loanLiabilities: 0, monthsBehind: 0 });
    expect(seven.economy.customers[0].barredMonths).toBe(83);
  });

  it('starts counting again once a payment is made in full', () => {
    const start = opening();
    start.customers[0].monthsBehind = 5;

    const { economy } = stepMonth(start, DEFAULT_SETTINGS, leverage(8));

    expect(economy.customers[0].monthsBehind).toBe(0);
  });

  it('closes a bank whose losses use up its capital and reopens it with deposits intact', () => {
    let economy = opening();
    for (let month = 1; month <= 60; month++) {
      const result = stepMonth(economy, jobLoss, leverage(8));
      expectBalanced(result.economy, month);
      if (result.events.length) {
        expect(result.events.map((e) => e.type)).toEqual(['default', 'failure']);
        expect(result.events[1]).toMatchObject({ bank: 'A' });
        expect(result.flows.insurancePaid).toBeGreaterThan(0);
        expect(result.flows.depositorLosses).toBe(0);
        expect(result.flows.billsIssued).toBeGreaterThan(5);
        expect(result.economy.banks.map((b) => b.failures)).toEqual([1, 0]);
        // Reopened at 8%, then a few deposits arrive before the month is out.
        expect(leverageRatioOf(result.economy.banks[0])).toBeGreaterThan(7.9);
        return;
      }
      economy = result.economy;
    }
    throw new Error('the bank never failed');
  });

  it('takes the money from depositors when deposits are not insured', () => {
    const { flows, economy } = run({ ...jobLoss, depositInsurance: false }, 60, opening(), true);

    expect(flows).toMatchObject({ bankFailures: 1, insurancePaid: 0 });
    expect(flows.depositorLosses).toBeGreaterThan(5000);
    expect(economy.banks[0].failures).toBe(1);
  });

  it('leaves a bank that survives a big loss holding its income until it rebuilds', () => {
    const { economy, flows } = run({ ...jobLoss, homeValue: 90 }, 36, opening(), true);

    expect(flows).toMatchObject({ defaults: 1, bankFailures: 0 });
    expect(leverageRatioOf(economy.banks[0])).toBeLessThan(8);
    expect(flows.byBank.A.spent).toBeLessThan(flows.byBank.A.income);
    expect(stepMonth(economy, jobLoss, leverage(8)).flows.byBank.A.spent).toBe(0);
  });

  it('shares a loss only among deposits above the insured limit', () => {
    const economy = opening();
    // $350,000 more deposits for the business, backed by reserves the Fed created.
    credit(economy, economy.business, 350000);
    bankOf(economy, 'A').reserveBalance += 350000;
    economy.fed.tBillAssets += 350;
    economy.treasury.tBillsOutstanding += 350;
    foreclose(economy, 1, 0);

    const event = resolveFailure(economy, 'A', true, leverage(8));

    // A $43,000 hole against $410,000 of deposits, of which $150,000 is uninsured.
    expect(event.depositorLosses).toBe(15731);
    expect(economy.business.deposits).toBe(400000 - 15731);
    expect(economy.customers[0].deposits).toBe(10000);
    expect(economy.dealer.deposits).toBe(40000);
    coverTreasuryShortfall(economy, false);
    coverReserveShortfalls(economy, leverage(8));
    expectBalanced(economy, 0);
  });

  it('splits an uninsured loss in whole dollars between that bank’s depositors', () => {
    const economy = opening();
    foreclose(economy, 1, 70);

    const event = resolveFailure(economy, 'A', false, leverage(8));

    expect(event.depositorLosses).toBe(12160);
    expect(bankEquityOf(economy.banks[0])).toBe(4160);
    expect(economy.customers[0].deposits).toBe(10000 - 2026);
    expect(economy.business.deposits).toBe(50000 - 10134);
    expect([economy.customers[1].deposits, economy.dealer.deposits]).toEqual([8000, 40000]);
    expectBalanced(economy, 0);
  });

  for (const [insured, homeValue, lost] of [
    [true, 70, 8000],
    [false, 90, 3760],
  ] as const) {
    it(`makes the overnight lender lose before ${insured ? 'insurance pays' : 'depositors'}`, () => {
      const economy = opening();
      lendOvernight(economy, 'B', 10000);
      foreclose(economy, 1, homeValue);

      const event = resolveFailure(economy, 'A', insured, leverage(8));

      expect(event).toMatchObject({ interbankLosses: lost, depositorLosses: 0 });
      expect(economy.banks[1].interbankLoans).toBe(10000 - lost);
      expect(economy.banks[1].undistributedIncome).toBe(-lost);
    });
  }

  it('spreads a failure to the bank that lent overnight to the one that failed', () => {
    const economy = opening();
    lendOvernight(economy, 'B', 10000);
    foreclose(economy, 1, 70);

    const events = resolveFailures(economy, true, leverage(8));

    expect(events.map((e) => [e.bank, e.interbankLosses])).toEqual([
      ['A', 8000],
      ['B', 0],
    ]);
    expect(economy.banks.map((b) => b.failures)).toEqual([1, 1]);
    coverTreasuryShortfall(economy, false);
    coverReserveShortfalls(economy, leverage(8));
    expectBalanced(economy, 0);
  });

  it('calls a bank failed at 2% equity or less', () => {
    const bank = opening().banks[0];

    // Assets of $67,000, 2% of which is $1,340.
    bank.depositLiabilities = 65660;
    expect(isFailing(bank)).toBe(true);
    bank.depositLiabilities = 65659;
    expect(isFailing(bank)).toBe(false);
  });
});

describe('capital weighted by risk', () => {
  const weighted = (minimum = 8): CapitalRule => ({ regime: 'riskWeighted', minimum });

  it('counts reserves and T-bills as nothing and a current mortgage as half', () => {
    const economy = opening();

    expect(riskWeightedAssetsOf(economy, 'A')).toBe(25000);
    expect(riskWeightedAssetsOf(economy, 'B')).toBe(15000);
    expect(capitalRatiosOf(economy, 'A').total).toBeCloseTo(28);
    expect(capitalRatiosOf(economy, 'A').leverage).toBeCloseTo(10.45, 1);
  });

  it('counts a mortgage in full once it is three payments behind', () => {
    const economy = opening();

    economy.customers[0].monthsBehind = 2;
    expect(riskWeightedAssetsOf(economy, 'A')).toBe(25000);

    economy.customers[0].monthsBehind = 3;
    expect(riskWeightedAssetsOf(economy, 'A')).toBe(50000);
  });

  it('counts overnight loans at a fifth and foreclosed homes in full', () => {
    const economy = opening();
    lendOvernight(economy, 'B', 10000);
    foreclose(economy, 2, 90);

    const rows = Object.fromEntries(riskAssetsOf(economy, 'B').map((r) => [r.asset, r.weighted]));

    expect(rows).toEqual({
      reserves: 0,
      tBills: 0,
      overnightLoans: 2000,
      mortgages: 0,
      pastDueMortgages: 0,
      businessLoans: 0,
      pastDueBusinessLoans: 0,
      property: 27000,
    });
  });

  it('counts each bank’s part of a sold loan on that bank', () => {
    const economy = opening();

    sellLoans(economy, 'A', 10000);

    expect(riskWeightedAssetsOf(economy, 'A')).toBe(20000);
    expect(riskWeightedAssetsOf(economy, 'B')).toBe(20000);
  });

  it('allows a mortgage that the leverage ratio would refuse, down to a floor of its own', () => {
    const economy = opening();
    const more = ratiosAfterLending(economy, 'A', 30000);
    const muchMore = ratiosAfterLending(economy, 'A', 120000);

    expect(unmetRequirement(more, leverage(8))).toMatchObject({ measure: 'leverage' });
    expect(unmetRequirement(more, weighted())).toBeNull();
    expect(unmetRequirement(muchMore, weighted())).toMatchObject({ measure: 'leverage', least: 4 });
  });

  it('asks for the buffer before a payout but not before a loan', () => {
    const ratios = { leverage: 6, total: 9 };

    expect(unmetRequirement(ratios, weighted())).toBeNull();
    expect(unmetRequirement(ratios, weighted(), true)).toMatchObject({
      measure: 'total',
      least: 10.5,
      ratio: 9,
    });
    expect(requirementsOf(leverage(8), true)).toEqual(requirementsOf(leverage(8)));
  });

  it('lets a bank inside the buffer lend while it keeps its income', () => {
    // Bank A's total capital ratio opens at 28%: above a 27% minimum, short of 29.5%.
    const { flows } = stepMonth(opening(), DEFAULT_SETTINGS, weighted(27));

    expect(flows.byBank.A.spent).toBe(0);
    expect(flows.newLoans).toBeGreaterThan(0);
  });

  for (const insured of [true, false]) {
    it(`reopens a failed bank above the buffer, ${insured ? '' : 'un'}insured`, () => {
      const economy = opening();
      const a = bankOf(economy, 'A');
      foreclose(economy, 1, 100);
      // Homes worth far less than the bank counted them at.
      a.undistributedIncome -= a.foreclosedProperty - 43000;
      a.foreclosedProperty = 43000;

      resolveFailure(economy, 'A', insured, weighted(15));

      const ratios = capitalRatiosOf(economy, 'A');
      // 15% and the buffer, on homes that count in full, asks for more than 8% of all assets.
      expect(ratios.total).toBeGreaterThanOrEqual(17.5);
      expect(ratios.leverage).toBeGreaterThan(10);
      expect(unmetRequirement(ratios, weighted(15), true)).toBeNull();
      coverTreasuryShortfall(economy, false);
      expectBalanced(economy, 0);
    });
  }

  describe('the experiment', () => {
    const experiment = EXPERIMENTS.find((e) => e.id === 'riskweighted')!;

    /** The first month, if any within twenty years, after which each thing is true. */
    const turningPoints = (rule: CapitalRule) => {
      let economy = opening();
      const first: Record<string, number> = {};
      for (let month = 1; month <= 240; month++) {
        const result = stepMonth(economy, experiment.settings, rule);
        economy = result.economy;
        if (result.flows.refusedLoans > 0) first['refused'] ??= month;
        if (capitalRatiosOf(economy, 'A').leverage < 8) first['A under 8% leverage'] ??= month;
        if (capitalRatiosOf(economy, 'B').total < 10.5) first['B in the buffer'] ??= month;
      }
      return { first, debt: snapshotOf(economy, 240, emptyFlows()).privateDebt };
    };

    const yearOf = (month: number) => Math.ceil(month / 12);

    it('does what its description says', () => {
      expect(experiment.capitalRegime).toBe('riskWeighted');
      const byRisk = turningPoints(weighted());
      const byLeverage = turningPoints(leverage(8));

      expect(yearOf(byRisk.first['A under 8% leverage'])).toBe(4);
      expect(yearOf(byRisk.first['B in the buffer'])).toBe(20);
      expect(byRisk.first['refused']).toBeUndefined();
      expect(yearOf(byLeverage.first['refused'])).toBe(4);
      expect(byLeverage.debt / byRisk.debt).toBeGreaterThan(0.6);
      expect(byLeverage.debt / byRisk.debt).toBeLessThan(0.72);
    });
  });
});

describe('loans to the business', () => {
  const borrowed = (amount = 12000) => {
    const economy = opening();
    lendToBusiness(economy, amount);
    return economy;
  };

  it('creates a deposit with the loan, without moving reserves', () => {
    const economy = borrowed();

    expect(economy.business).toMatchObject({ deposits: 62000, loanLiabilities: 12000 });
    expect(economy.banks[0]).toMatchObject({ businessLoans: 12000, reserveBalance: 12000 });
    expectBalanced(economy, 0);
  });

  it('charges the policy rate and three points, and repays over five years', () => {
    const { business } = borrowed();

    // 6.9% of $12,000 for a month, and a sixtieth of the principal.
    expect(businessPaymentDue(business, 3.9)).toEqual({ interest: 69, principal: 200, total: 269 });
  });

  it('collects the payment as months pass, as income of the lending bank', () => {
    const { economy, flows } = stepMonth(borrowed(), settingsOf('recirculation'), leverage(8));

    expect(economy.business.loanLiabilities).toBe(11800);
    expect(flows.loanInterest).toBe(400 + 69);
    expectBalanced(economy, 1);
  });

  it('is gone after five years', () => {
    const { economy } = run(settingsOf('recirculation'), 60, borrowed(), true);

    expect(economy.business).toMatchObject({ loanLiabilities: 0, installment: 0 });
  });

  it('is written off after six months without a payment, touching no deposit', () => {
    let economy = borrowed();
    const events = [];
    for (let month = 1; month <= 6; month++) {
      // Whatever the business has leaves again, so it has nothing to pay with.
      fromTreasury(economy, economy.business, -economy.business.deposits);
      const result = stepMonth(economy, settingsOf('recirculation'), leverage(8));
      economy = result.economy;
      events.push(...result.events);
    }

    expect(events[0]).toMatchObject({ type: 'businessDefault', bank: 'A' });
    expect(economy.business).toMatchObject({ loanLiabilities: 0, monthsBehind: 0 });
    expect(economy.business.barredMonths).toBe(84);
  });

  it('takes the whole loss from the lender’s equity', () => {
    const economy = borrowed(5000);

    const event = writeOffBusinessLoan(economy);

    expect(event).toEqual({ type: 'businessDefault', bank: 'A', loan: 5000 });
    expect(bankEquityOf(economy.banks[0])).toBe(2000);
    expect(economy.business.deposits).toBe(55000);
    expectBalanced(economy, 0);
  });

  it('counts in full against capital, and by half again once past due', () => {
    const economy = borrowed(10000);
    expect(riskWeightedAssetsOf(economy, 'A')).toBe(25000 + 10000);

    economy.business.monthsBehind = 3;

    expect(riskWeightedAssetsOf(economy, 'A')).toBe(25000 + 15000);
  });

  it('stops owing interest once repaid early', () => {
    const economy = borrowed(3000);

    collectBusinessPayment(economy, 0, 3000);

    expect(economy.business).toMatchObject({ loanLiabilities: 0, installment: 0 });
    expectBalanced(economy, 0);
  });
});
