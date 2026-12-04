import { Economy, MonthFlows, PolicySettings } from '../models/simulation.models';
import {
  addFlows,
  bankEquityOf,
  coverTreasuryShortfall,
  emptyFlows,
  foreclose,
  isFailing,
  leverageRatioOf,
  loanPaymentDue,
  resolveFailure,
  snapshotOf,
  stepMonth,
} from './engine';
import { DEFAULT_SETTINGS, EXPERIMENTS } from './experiments';

const customer = (id: number, deposits: number, loan: number) => ({
  id,
  deposits,
  cash: 0,
  loanLiabilities: loan,
  properties: 1,
  tBills: 0,
  monthsBehind: 0,
  barredMonths: 0,
});

const opening = (): Economy => ({
  fed: { tBillAssets: 30, discountWindowLoans: 0, deferredAsset: 0, iorb: 3.9 },
  bank: {
    reserveBalance: 30000,
    loanAssets: 80000,
    tBills: 10,
    foreclosedProperty: 0,
    depositLiabilities: 108000,
    discountWindowDebt: 0,
    paidInCapital: 12000,
    undistributedIncome: 0,
    failures: 0,
  },
  customers: [customer(1, 10000, 50000), customer(2, 8000, 30000)],
  business: { deposits: 50000 },
  treasury: { tBillsOutstanding: 40, tBillsInventory: 0, tga: 0 },
  dealer: { tBills: 0, deposits: 40000 },
});

const settingsOf = (id: string): PolicySettings => EXPERIMENTS.find((e) => e.id === id)!.settings;

const expectBalanced = (economy: Economy, month: number) => {
  const { fed, bank, customers, business, treasury, dealer } = economy;
  const sum = (pick: (c: (typeof customers)[number]) => number) =>
    customers.reduce((total, c) => total + pick(c), 0);
  const equity =
    bank.reserveBalance +
    bank.loanAssets +
    bank.tBills * 1000 +
    bank.foreclosedProperty -
    bank.depositLiabilities -
    bank.discountWindowDebt;

  expect(bank.depositLiabilities, `deposits, month ${month}`).toBe(
    sum((c) => c.deposits) + business.deposits + dealer.deposits,
  );
  expect(bank.loanAssets, `loans, month ${month}`).toBe(sum((c) => c.loanLiabilities));
  expect(equity, `equity, month ${month}`).toBe(bank.paidInCapital + bank.undistributedIncome);
  expect(
    fed.tBillAssets * 1000 + fed.discountWindowLoans + fed.deferredAsset,
    `Fed, month ${month}`,
  ).toBe(bank.reserveBalance + sum((c) => c.cash) + treasury.tga);
  expect(treasury.tBillsOutstanding, `T-bills, month ${month}`).toBe(
    fed.tBillAssets + bank.tBills + dealer.tBills + sum((c) => c.tBills),
  );
  for (const balance of [
    bank.reserveBalance,
    business.deposits,
    dealer.deposits,
    treasury.tga,
    fed.deferredAsset,
    bank.foreclosedProperty,
    ...customers.flatMap((c) => [c.deposits, c.loanLiabilities]),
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
) => {
  let economy = start;
  let flows: MonthFlows = emptyFlows();
  for (let month = 1; month <= months; month++) {
    const result = stepMonth(economy, settings, 8);
    economy = result.economy;
    flows = addFlows(flows, result.flows);
    if (check) expectBalanced(economy, month);
  }
  return { economy, flows, totals: snapshotOf(economy, months, flows) };
};

describe('monthly engine', () => {
  it('moves one month of wages, taxes, payments and loans', () => {
    const start = opening();

    const { economy, flows } = stepMonth(start, DEFAULT_SETTINGS, 8);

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
      bankIncome: 531,
      bankSpent: 425,
    });
    expect(economy.bank.undistributedIncome).toBe(106);
    expect(economy.bank.loanAssets).toBe(80200);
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

      run(experiment.settings, 600, start, true);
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

  it('drains money when the bank keeps its income, until both borrowers default', () => {
    const before = run(settingsOf('hoard'), 120);
    const after = run(settingsOf('hoard'), 180);

    expect(before.totals.privateDebt).toBe(80000);
    expect(before.totals.money).toBeLessThan(50000);
    expect(after.flows).toMatchObject({ defaults: 2, bankFailures: 0 });
    expect(after.totals.privateDebt).toBe(0);
  });

  it('holds money up against a hoarding bank only by more than doubling debt', () => {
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
    start.bank.reserveBalance += 50;
    start.bank.depositLiabilities += 50;
    start.business.deposits += 50;

    const { economy, flows } = stepMonth(start, DEFAULT_SETTINGS, 8);

    expect(economy.fed.deferredAsset).toBe(0);
    expect(flows.deferredChange).toBe(-50);
    expect(flows.remitted).toBe(flows.fedIncome - flows.reserveInterest - 50);
  });

  it('sells new T-bills to the dealer, or leaves them with the Fed', () => {
    const settings = { ...DEFAULT_SETTINGS, deficit: 2000 };

    const saved = stepMonth(opening(), settings, 8);
    const bought = stepMonth(opening(), { ...settings, fedBuysNewDebt: true }, 8);

    expect(saved.flows).toMatchObject({ billsIssued: 2, billsIssuedToFed: 0 });
    expect(saved.economy.dealer.tBills).toBe(2);
    expect(bought.flows).toMatchObject({ billsIssued: 2, billsIssuedToFed: 2 });
    expect(bought.economy.fed.tBillAssets).toBe(32);
  });

  it('refuses new loans that would breach the minimum leverage ratio', () => {
    const { flows, economy } = stepMonth(opening(), DEFAULT_SETTINGS, 25);

    expect(flows.newLoans).toBe(0);
    expect(flows.refusedLoans).toBe(533);
    expect(economy.bank.loanAssets).toBe(79667);
  });

  it('pays nothing out while below the minimum leverage ratio', () => {
    const { flows, economy } = stepMonth(opening(), DEFAULT_SETTINGS, 25);

    expect(flows.bankSpent).toBe(0);
    expect(economy.bank.undistributedIncome).toBe(flows.bankIncome);
  });

  it('lends the bank what it needs when it would end a month short of reserves', () => {
    const start = opening();
    // Almost all of the reserves are in the TGA, and the month's taxes take the rest.
    start.treasury.tga = 29900;
    start.bank.reserveBalance = 100;
    start.bank.depositLiabilities -= 29900;
    start.dealer.deposits -= 29900;

    const { economy, flows } = stepMonth(start, { ...DEFAULT_SETTINGS, deficit: -1000 }, 0);

    expect(economy.bank.reserveBalance).toBeGreaterThanOrEqual(0);
    expect(economy.bank.discountWindowDebt).toBe(flows.discountBorrowed);
    expectBalanced(economy, 1);
  });
});

describe('defaults and bank failure', () => {
  const jobLoss = settingsOf('jobloss');

  it('cancels the debt and keeps the home, without touching any deposit', () => {
    const economy = opening();

    const event = foreclose(economy, 2, 70);

    expect(event).toMatchObject({ loan: 30000, homeValue: 21000, loss: 9000 });
    expect(economy.customers[1]).toMatchObject({
      deposits: 8000,
      loanLiabilities: 0,
      properties: 0,
      barredMonths: 84,
    });
    expect(economy.bank).toMatchObject({ loanAssets: 50000, foreclosedProperty: 21000 });
    expect(bankEquityOf(economy.bank)).toBe(3000);
    expect(isFailing(economy.bank)).toBe(false);
    expectBalanced(economy, 0);
  });

  it('forecloses after six months behind, and counts down the bar on new loans', () => {
    const start = opening();
    start.customers[0].deposits = 0;
    start.bank.depositLiabilities -= 10000;
    start.dealer.deposits += 10000;
    start.bank.depositLiabilities += 10000;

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

    const { economy } = stepMonth(start, DEFAULT_SETTINGS, 8);

    expect(economy.customers[0].monthsBehind).toBe(0);
  });

  it('closes a bank whose losses use up its capital and reopens it with deposits intact', () => {
    let economy = opening();
    for (let month = 1; month <= 60; month++) {
      const result = stepMonth(economy, jobLoss, 8);
      expectBalanced(result.economy, month);
      if (result.events.length) {
        expect(result.events.map((e) => e.type)).toEqual(['default', 'failure']);
        expect(result.flows.insurancePaid).toBeGreaterThan(0);
        expect(result.flows.depositorLosses).toBe(0);
        expect(result.flows.billsIssued).toBeGreaterThan(5);
        expect(result.economy.bank.failures).toBe(1);
        expect(leverageRatioOf(result.economy.bank)).toBeGreaterThanOrEqual(8);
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
    expect(economy.bank.failures).toBe(1);
  });

  it('leaves a bank that survives a big loss unable to lend until it rebuilds', () => {
    const { flows } = run({ ...jobLoss, homeValue: 80 }, 36, opening(), true);

    expect(flows).toMatchObject({ defaults: 1, bankFailures: 0 });
    expect(flows.refusedLoans).toBeGreaterThan(flows.newLoans / 2);
  });

  it('shares a loss only among deposits above the insured limit', () => {
    const economy = opening();
    // $350,000 more deposits for the business, backed by reserves the Fed created.
    economy.business.deposits += 350000;
    economy.bank.depositLiabilities += 350000;
    economy.bank.reserveBalance += 350000;
    economy.fed.tBillAssets += 350;
    economy.treasury.tBillsOutstanding += 350;
    foreclose(economy, 1, 0);

    const event = resolveFailure(economy, true, 8);

    // A $38,000 hole against $458,000 of deposits, of which $150,000 is uninsured.
    expect(event.depositorLosses).toBe(12445);
    expect(economy.business.deposits).toBe(400000 - 12445);
    expect(economy.customers[0].deposits).toBe(10000);
    expect(economy.dealer.deposits).toBe(40000);
    coverTreasuryShortfall(economy, false);
    expectBalanced(economy, 0);
  });

  it('splits an uninsured loss in whole dollars, in proportion to deposits', () => {
    const economy = opening();
    foreclose(economy, 1, 70);

    const event = resolveFailure(economy, false, 8);

    expect(event.depositorLosses).toBe(11400);
    expect(bankEquityOf(economy.bank)).toBe(8400);
    expect(economy.business.deposits).toBeGreaterThanOrEqual(50000 - 5278);
    expect(economy.business.deposits).toBeLessThanOrEqual(50000 - 5277);
    expectBalanced(economy, 0);
  });

  it('calls a bank failed at 2% equity or less', () => {
    const bank = opening().bank;

    bank.depositLiabilities = 117600;
    expect(isFailing(bank)).toBe(true);
    bank.depositLiabilities = 117599;
    expect(isFailing(bank)).toBe(false);
  });
});
