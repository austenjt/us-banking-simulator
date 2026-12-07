import { TestBed } from '@angular/core/testing';
import { BankId } from '../models/simulation.models';
import { loanHeldBy } from '../simulation/engine';
import { DEFAULT_SETTINGS, EXPERIMENTS } from '../simulation/experiments';
import { MAX_MONTHS, PLAY_INTERVAL_MS, SimulationService, simDate } from './simulation.service';

// Random amounts are floor(r * range) + minimum, so r = 0.5 gives:
const PAYCHECK = 2000;
const PURCHASE = 1000;
const CASH = 350;
const LOAN = 6000;

describe('SimulationService', () => {
  let sim: SimulationService;

  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    sim = TestBed.inject(SimulationService);
  });

  afterEach(() => vi.restoreAllMocks());

  const customer = (id: number) => sim.customers().find((c) => c.id === id)!;
  const bank = (id: BankId) => sim.bank(id);
  const reserves = () => sim.banks().map((b) => b.reserveBalance);
  const lastLog = () => sim.log().at(-1)!.message;

  /** All balance sheet state, without the log, to assert that nothing moved. */
  const balances = () =>
    structuredClone({
      fed: sim.fed(),
      banks: sim.banks(),
      customers: sim.customers(),
      business: sim.business(),
      treasury: sim.treasury(),
      dealer: sim.primaryDealer(),
    });

  const expectDenied = (operation: () => void, message: RegExp) => {
    const before = balances();
    operation();
    expect(balances()).toEqual(before);
    expect(lastLog()).toMatch(message);
  };

  /** Identities that must hold after any sequence of operations. */
  const expectConsistentBooks = () => {
    const customers = sim.customers();
    const [a, b] = sim.banks();
    const sum = (pick: (c: (typeof customers)[number]) => number) =>
      customers.reduce((total, c) => total + pick(c), 0);
    const accounts = [...customers, sim.business(), sim.primaryDealer()];

    for (const each of sim.banks()) {
      expect(each.depositLiabilities).toBe(
        accounts.filter((x) => x.bank === each.id).reduce((total, x) => total + x.deposits, 0),
      );
      expect(each.loanAssets).toBe(sum((c) => loanHeldBy(c, each.id)));
      expect(each.businessLoans).toBe(
        sim.business().bank === each.id ? sim.business().loanLiabilities : 0,
      );
      // Bank equity is what the owners put in plus income kept, less losses.
      expect(sim.bankEquity(each.id)).toBe(each.paidInCapital + each.undistributedIncome);
    }
    expect([a.interbankLoans, b.interbankLoans]).toEqual([b.interbankDebt, a.interbankDebt]);
    expect(a.discountWindowDebt + b.discountWindowDebt).toBe(sim.fed().discountWindowLoans);
    expect(sim.treasury().tBillsOutstanding).toBe(
      sim.primaryDealer().tBills +
        a.tBills +
        b.tBills +
        sim.fed().tBillAssets +
        sum((c) => c.tBills),
    );
    expect(sim.fedTotalAssets()).toBe(sim.fedTotalLiabilities());

    const balances: Record<string, number> = {
      business: sim.business().deposits,
      dealer: sim.primaryDealer().deposits,
      tga: sim.treasury().tga,
      inventory: sim.treasury().tBillsInventory,
    };
    for (const x of sim.banks()) {
      balances[`reserves ${x.id}`] = x.reserveBalance;
      balances[`loans ${x.id}`] = x.loanAssets;
      balances[`foreclosed ${x.id}`] = x.foreclosedProperty;
    }
    for (const c of customers) {
      balances[`deposits ${c.id}`] = c.deposits;
      balances[`cash ${c.id}`] = c.cash;
      balances[`sold ${c.id}`] = c.loanSold;
    }
    for (const [name, balance] of Object.entries(balances)) {
      expect(balance, `${name} after: ${sim.log().at(-1)?.message}`).toBeGreaterThanOrEqual(0);
    }
  };

  /** Creates a T-Bill and moves it to the primary dealer. */
  const giveDealerTBill = () => {
    sim.createTBill();
    sim.dealerBuyTBillAtAuction();
  };

  const setBankReserves = (id: BankId, reserveBalance: number) =>
    sim.banks.update((all) => all.map((b) => (b.id === id ? { ...b, reserveBalance } : b)));

  const setDealerDeposits = (deposits: number) =>
    sim.primaryDealer.update((d) => ({ ...d, deposits }));

  /** Sends all of Bank A's reserves to the TGA as taxes from the business. */
  const drainBankA = () => {
    for (let i = 0; i < 12; i++) sim.payTax('business');
  };

  describe('initial state', () => {
    it('starts with the expected balances and derived totals', () => {
      expect([sim.bankTotalAssets('A'), sim.bankTotalAssets('B')]).toEqual([67000, 53000]);
      expect([sim.bankEquity('A'), sim.bankEquity('B')]).toEqual([7000, 5000]);
      expect(sim.bankCapitalRatio('A')).toBeCloseTo(10.45);
      expect(sim.bankCapitalRatio('B')).toBeCloseTo(9.43);
      expect(sim.fedReserveBalances()).toBe(30000);
      expect(sim.fedTotalAssets()).toBe(30000);
      expect(sim.m1()).toBe(108000);
      expect(sim.monetaryBase()).toBe(30000);
      expect(sim.currencyInCirculation()).toBe(0);
      expect(sim.nationalDebt()).toBe(40000);
      expect(sim.totalPrivateDebt()).toBe(80000);
      // Every dollar of deposits and bank equity traces back to a debt.
      expect(sim.m1() + sim.bankEquity('A') + sim.bankEquity('B')).toBe(
        sim.nationalDebt() + sim.totalPrivateDebt(),
      );
      expect(sim.log()).toEqual([]);
      expectConsistentBooks();
    });

    it('reports a 100% leverage ratio when the bank has no assets', () => {
      sim.banks.update((all) =>
        all.map((b) => ({ ...b, reserveBalance: 0, loanAssets: 0, tBills: 0 })),
      );

      expect(sim.bankCapitalRatio('A')).toBe(100);
    });

    it('is restored by a reset', () => {
      const opening = balances();
      sim.setMinCapitalRatio(12);
      sim.setIorb(1);
      sim.requestPropertyLoan(1);
      sim.withdrawCash(1);
      sim.updateSettings({ deficit: 2000 });
      sim.step(3);

      sim.reset();

      expect(balances()).toEqual(opening);
      expect(sim.minCapitalRatio()).toBe(8);
      expect(sim.constraintLocked()).toBe(false);
      expect(sim.month()).toBe(0);
      expect(sim.history().length).toBe(1);
      expect(sim.settings()).toEqual(DEFAULT_SETTINGS);
      expect(sim.log()).toEqual([]);
    });
  });

  describe('time passing', () => {
    it('advances the date, records history and sums up the last twelve months', () => {
      sim.step(14);

      expect(sim.month()).toBe(14);
      expect(sim.history().map((s) => s.month)).toEqual([...Array(15).keys()]);
      expect(sim.history()[0]).toMatchObject({ money: 108000, privateDebt: 80000 });
      expect(sim.history().at(-1)!.money).toBe(sim.m1());
      expect(sim.monthsCovered()).toBe(12);
      const yearOfWages = sim
        .history()
        .slice(-12)
        .reduce((total, s) => total + s.wages, 0);
      expect(sim.lastYear().wages).toBe(yearOfWages);
      expect(sim.constraintLocked()).toBe(true);
      expectConsistentBooks();
    });

    it('writes one dated summary to the ledger for each step', () => {
      sim.step(12);

      expect(sim.log().length).toBe(1);
      expect(sim.log()[0].time).toBe('Y2 M01');
      expect(lastLog()).toMatch(/^12 months passed\. Money \$[\d,]+ \(\+\$[\d,]+\); total debt/);
    });

    it('names months from January of year 1', () => {
      expect([0, 11, 12, 25].map(simDate)).toEqual(['Y1 M01', 'Y1 M12', 'Y2 M01', 'Y3 M02']);
    });

    it('stops after fifty years', () => {
      sim.step(MAX_MONTHS + 100);
      expect(sim.month()).toBe(MAX_MONTHS);

      expectDenied(() => sim.step(1), /stops after 50 years/);
    });

    it('plays a month at a time until paused', () => {
      vi.useFakeTimers();
      sim.play();
      vi.advanceTimersByTime(PLAY_INTERVAL_MS * 3);

      expect(sim.month()).toBe(3);
      expect(sim.log()).toEqual([]);

      sim.pause();
      vi.advanceTimersByTime(PLAY_INTERVAL_MS * 3);

      expect(sim.playing()).toBe(false);
      expect(sim.month()).toBe(3);
      expect(lastLog()).toMatch(/^3 months passed/);
      vi.useRealTimers();
    });

    it('changes speed while playing, without ending the run', () => {
      vi.useFakeTimers();
      sim.play();
      vi.advanceTimersByTime(PLAY_INTERVAL_MS);
      const entries = sim.log().length;

      sim.setPlayInterval(100);
      vi.advanceTimersByTime(300);

      expect(sim.month()).toBe(4);
      expect(sim.playing()).toBe(true);
      expect(sim.log().length).toBe(entries);

      sim.pause();
      vi.advanceTimersByTime(1000);
      expect(sim.month()).toBe(4);
      vi.useRealTimers();
    });

    it('keeps the chosen speed for the next run, and over a reset', () => {
      vi.useFakeTimers();
      sim.setPlayInterval(1000);
      expect(sim.playing()).toBe(false);

      sim.reset();
      sim.play();
      vi.advanceTimersByTime(999);
      expect(sim.month()).toBe(0);
      vi.advanceTimersByTime(1);
      expect(sim.month()).toBe(1);

      sim.pause();
      vi.useRealTimers();
    });

    it('stops playing on a reset', () => {
      vi.useFakeTimers();
      sim.play();
      vi.advanceTimersByTime(PLAY_INTERVAL_MS);

      sim.reset();
      vi.advanceTimersByTime(PLAY_INTERVAL_MS * 3);

      expect(sim.month()).toBe(0);
      expect(sim.playing()).toBe(false);
      expect(sim.log()).toEqual([]);
      vi.useRealTimers();
    });

    it('sets up an experiment from the opening balances', () => {
      sim.requestPropertyLoan(1);

      sim.startExperiment('ratehike');

      expect(sim.totalPrivateDebt()).toBe(80000);
      expect(sim.fed().iorb).toBe(5.4);
      expect(sim.settings()).toEqual(EXPERIMENTS.find((e) => e.id === 'ratehike')!.settings);
      expect(lastLog()).toMatch(/The Fed raises rates/);
    });

    it('goes back to month 0 without losing the chosen behaviour', () => {
      sim.startExperiment('hoard');
      sim.setMinCapitalRatio(9);
      sim.updateSettings({ newBorrowing: 13 });
      sim.setIorb(2);
      sim.step(24);

      sim.restart();

      expect(sim.month()).toBe(0);
      expect(sim.m1()).toBe(108000);
      expect(sim.settings().newBorrowing).toBe(13);
      expect(sim.experimentId()).toBe('hoard');
      expect(sim.fed().iorb).toBe(2);
      expect(sim.minCapitalRatio()).toBe(9);
    });

    it('compares the cost of repaying everything with the money there is', () => {
      expect(sim.repaymentGap()).toEqual({
        debt: 120000,
        interest: 6360,
        needed: 126360,
        money: 108000,
        shortfall: 18360,
      });
    });
  });

  describe('capital constraint', () => {
    it('can be changed before the first operation and is locked afterwards', () => {
      sim.setMinCapitalRatio(12);
      expect(sim.minCapitalRatio()).toBe(12);

      sim.createTBill();
      sim.setMinCapitalRatio(20);

      expect(sim.constraintLocked()).toBe(true);
      expect(sim.minCapitalRatio()).toBe(12);
    });

    it('is locked even by a denied operation', () => {
      sim.bankRepayFed('A');

      expect(sim.constraintLocked()).toBe(true);
    });
  });

  describe('customer operations', () => {
    it('pays a paycheck out of the business deposit without creating money', () => {
      sim.depositPaycheck(1);

      expect(customer(1).deposits).toBe(10000 + PAYCHECK);
      expect(sim.business().deposits).toBe(50000 - PAYCHECK);
      expect(reserves()).toEqual([12000, 18000]);
      expect(lastLog()).toMatch(/Both bank at Bank A, so no reserves moved/);
      expect(sim.m1()).toBe(108000);
      expect(sim.monetaryBase()).toBe(30000);
      expectConsistentBooks();
    });

    it('moves reserves with a paycheck to a customer of the other bank', () => {
      sim.depositPaycheck(2);

      expect(customer(2).deposits).toBe(8000 + PAYCHECK);
      expect(reserves()).toEqual([12000 - PAYCHECK, 18000 + PAYCHECK]);
      expect(lastLog()).toMatch(/Reserves moved from Bank A to Bank B/);
      expect(sim.m1()).toBe(108000);
      expectConsistentBooks();
    });

    it('denies a paycheck the business cannot afford', () => {
      sim.business.update((b) => ({ ...b, deposits: PAYCHECK - 1 }));

      expectDenied(() => sim.depositPaycheck(1), /paycheck .* failed/);
    });

    it('returns money to the business when a customer shops there', () => {
      sim.shopAtBusiness(1);

      expect(customer(1).deposits).toBe(10000 - PURCHASE);
      expect(sim.business().deposits).toBe(50000 + PURCHASE);
      expect(sim.m1()).toBe(108000);
      expectConsistentBooks();
    });

    it('denies a purchase the customer cannot afford', () => {
      sim.customers.update((cs) => cs.map((c) => ({ ...c, deposits: PURCHASE - 1 })));

      expectDenied(() => sim.shopAtBusiness(1), /purchase .* failed/);
    });

    it('turns reserves into currency on withdrawal and back on deposit', () => {
      sim.withdrawCash(1);

      expect(customer(1)).toMatchObject({ deposits: 10000 - CASH, cash: CASH });
      expect(bank('A').reserveBalance).toBe(12000 - CASH);
      expect(sim.m1()).toBe(108000);
      expect(sim.monetaryBase()).toBe(30000);
      expect(sim.fedTotalLiabilities()).toBe(30000);
      expectConsistentBooks();

      sim.depositCash(1);

      expect(customer(1)).toMatchObject({ deposits: 10000, cash: 0 });
      expect(bank('A').reserveBalance).toBe(12000);
      expectConsistentBooks();
    });

    it('denies a withdrawal larger than the deposit', () => {
      sim.customers.update((cs) => cs.map((c) => ({ ...c, deposits: CASH - 1 })));

      expectDenied(() => sim.withdrawCash(1), /withdrawal .* failed/);
    });

    it('borrows from the other bank to hand out cash it has no reserves for', () => {
      drainBankA();

      sim.withdrawCash(1);

      expect(bank('A')).toMatchObject({ reserveBalance: 0, interbankDebt: CASH });
      expect(bank('B').interbankLoans).toBe(CASH);
      expect(lastLog()).toMatch(
        /Bank A was short of reserves and borrowed \$350 overnight from Bank B/,
      );
      expectConsistentBooks();
    });

    it('denies a cash deposit larger than the cash held', () => {
      expectDenied(() => sim.depositCash(1), /cash deposit .* failed/);
    });

    it('creates a new deposit with a loan and leaves reserves unchanged', () => {
      sim.requestPropertyLoan(2);

      expect(customer(2)).toMatchObject({
        deposits: 8000 + LOAN,
        loanLiabilities: 30000 + LOAN,
        properties: 2,
      });
      expect(bank('B').loanAssets).toBe(30000 + LOAN);
      expect(reserves()).toEqual([12000, 18000]);
      expect(sim.bankEquity('B')).toBe(5000);
      expect(sim.m1()).toBe(108000 + LOAN);
      expect(sim.totalPrivateDebt()).toBe(80000 + LOAN);
      expectConsistentBooks();
    });

    it('allows a loan that lands exactly on the minimum leverage ratio', () => {
      sim.setMinCapitalRatio((7000 / (67000 + LOAN)) * 100);

      sim.requestPropertyLoan(1);

      expect(bank('A').loanAssets).toBe(50000 + LOAN);
    });

    it('denies a loan that would breach the minimum leverage ratio', () => {
      sim.setMinCapitalRatio(10);

      expectDenied(() => sim.requestPropertyLoan(1), /denied by Bank A .* leverage ratio too low/);
    });

    it('buys a T-Bill from inventory, moving reserves to the TGA', () => {
      sim.createTBill();

      sim.customerBuyTBill(1);

      expect(customer(1)).toMatchObject({ deposits: 9000, tBills: 1 });
      expect(reserves()).toEqual([11000, 18000]);
      expect(sim.treasury()).toEqual({ tBillsOutstanding: 41, tBillsInventory: 0, tga: 1000 });
      expectConsistentBooks();
    });

    it('auto-issues a T-Bill when inventory is empty', () => {
      sim.customerBuyTBill(1);

      expect(customer(1).tBills).toBe(1);
      expect(sim.treasury()).toEqual({ tBillsOutstanding: 41, tBillsInventory: 0, tga: 1000 });
      expectConsistentBooks();
    });

    it('denies a T-Bill purchase without enough deposits and issues nothing', () => {
      sim.customers.update((cs) => cs.map((c) => ({ ...c, deposits: 999 })));

      expectDenied(() => sim.customerBuyTBill(1), /insufficient deposits/);
      expect(sim.log().length).toBe(1);
    });

    it('borrows overnight to settle a T-Bill purchase', () => {
      drainBankA();

      sim.customerBuyTBill(1);

      expect(customer(1).tBills).toBe(1);
      expect(bank('A')).toMatchObject({ reserveBalance: 0, interbankDebt: 1000 });
      expectConsistentBooks();
    });
  });

  describe('loans', () => {
    /** One month in which the bank earns interest and spends none of it. */
    const earnAMonthOfIncome = () => {
      sim.updateSettings({ bankSpending: 0 });
      sim.step(1);
    };

    it('quotes the next monthly payment from the repayment setting', () => {
      expect(sim.loanPayment(1)).toEqual({ interest: 250, principal: 208, total: 458 });

      sim.updateSettings({ repayment: 0 });

      expect(sim.loanPayment(1)).toEqual({ interest: 250, principal: 0, total: 250 });
    });

    it('destroys debt and money together when principal is prepaid', () => {
      sim.prepayLoan(1);

      expect(customer(1)).toMatchObject({ deposits: 9000, loanLiabilities: 49000 });
      expect(bank('A').loanAssets).toBe(49000);
      expect(sim.bankEquity('A')).toBe(7000);
      expect(sim.m1()).toBe(107000);
      expect(reserves()).toEqual([12000, 18000]);
      expectConsistentBooks();
    });

    it('prepays the last of a loan without overshooting', () => {
      sim.customers.update((cs) =>
        cs.map((c) => (c.id === 1 ? { ...c, loanLiabilities: 400 } : c)),
      );

      sim.prepayLoan(1);

      expect(customer(1)).toMatchObject({ deposits: 9600, loanLiabilities: 0 });
      expectDenied(() => sim.prepayLoan(1), /no loan to pay/);
    });

    it('denies a prepayment the customer cannot afford', () => {
      sim.customers.update((cs) => cs.map((c) => ({ ...c, deposits: 999 })));

      expectDenied(() => sim.prepayLoan(1), /prepayment .* failed/);
    });

    it('returns retained income to circulation when a bank spends it', () => {
      earnAMonthOfIncome();
      expect(bank('B').undistributedIncome).toBe(225);
      const business = sim.business().deposits;
      const money = sim.m1();
      const [a, b] = reserves();

      sim.payOutBankIncome('B');

      expect(sim.business().deposits).toBe(business + 225);
      expect(bank('B').undistributedIncome).toBe(0);
      expect(sim.m1()).toBe(money + 225);
      // The business banks at A, so Bank B pays in reserves.
      expect(reserves()).toEqual([a + 225, b - 225]);
      expectConsistentBooks();
    });

    it('keeps the income when paying it out would breach the minimum', () => {
      sim.setMinCapitalRatio(10.5);
      earnAMonthOfIncome();

      expectDenied(() => sim.payOutBankIncome('A'), /Bank A kept its \$305/);
    });

    it('has nothing to spend before any interest is earned', () => {
      expectDenied(() => sim.payOutBankIncome('A'), /no unspent income/);
    });
  });

  describe('defaults', () => {
    it('cancels debt without destroying money when the bank can absorb the loss', () => {
      sim.updateSettings({ homeValue: 90 });

      sim.defaultOnLoan(2);

      expect(customer(2)).toMatchObject({ deposits: 8000, loanLiabilities: 0, properties: 0 });
      expect(sim.totalPrivateDebt()).toBe(50000);
      expect(sim.m1()).toBe(108000);
      expect(sim.bankEquity('B')).toBe(2000);
      expect(bank('B')).toMatchObject({ foreclosedProperty: 27000, failures: 0 });
      expect(lastLog()).toMatch(/Customer 2 defaulted.*\$3,000 came out of Bank B's equity/);
      expectConsistentBooks();
    });

    it('closes the bank when the loss is too big, and the government pays to reopen it', () => {
      sim.defaultOnLoan(1);

      expect(bank('A')).toMatchObject({ failures: 1, undistributedIncome: 0 });
      expect(bank('B').failures).toBe(0);
      expect(sim.bankCapitalRatio('A')).toBeGreaterThanOrEqual(8);
      expect(customer(1).deposits).toBe(10000);
      // Fourteen new T-bills cover the $13,218 that deposit insurance paid.
      expect(sim.nationalDebt()).toBe(54000);
      expect(sim.treasury().tga).toBe(782);
      expect(sim.primaryDealer().deposits).toBe(26000);
      expect(
        sim
          .log()
          .map((e) => e.message)
          .join(),
      ).toMatch(/Bank A failed.*No depositor lost a dollar/);
      expectConsistentBooks();
    });

    it('takes the loss from that bank’s depositors when deposits are not insured', () => {
      sim.updateSettings({ depositInsurance: false });

      sim.defaultOnLoan(1);

      expect(sim.m1()).toBe(108000 - 12160);
      expect(customer(2).deposits).toBe(8000);
      expect(sim.nationalDebt()).toBe(40000);
      expect(lastLog()).toMatch(/depositors lost \$12,160/);
      expectConsistentBooks();
    });

    it('takes a failed bank’s overnight debt from the bank that lent it', () => {
      for (let i = 0; i < 10; i++) sim.bankBorrowOvernight('A');

      sim.defaultOnLoan(1);

      expect(sim.banks().map((b) => b.failures)).toEqual([1, 1]);
      expect(
        sim
          .log()
          .map((e) => e.message)
          .join(),
      ).toMatch(/Bank B lost \$8,000 it had lent/);
      expectConsistentBooks();
    });

    it('has nothing to default on without a loan', () => {
      sim.defaultOnLoan(2);

      expectDenied(() => sim.defaultOnLoan(2), /no loan to default on/);
    });

    it('refuses a new mortgage after a foreclosure', () => {
      sim.defaultOnLoan(2);

      expectDenied(() => sim.requestPropertyLoan(2), /bars a new one for 84 more months/);
    });

    it('refuses a mortgage to a borrower who is behind or out of work', () => {
      sim.updateSettings({ jobLoss: true });
      expectDenied(() => sim.requestPropertyLoan(1), /no wage/);

      sim.customers.update((cs) => cs.map((c) => ({ ...c, monthsBehind: 2 })));
      expectDenied(() => sim.requestPropertyLoan(2), /behind/);
    });

    it('pays no wage to a borrower who is out of work', () => {
      sim.updateSettings({ jobLoss: true });

      expectDenied(() => sim.depositPaycheck(1), /out of work/);
    });

    it('gives each default and failure its own dated ledger entry as months pass', () => {
      sim.startExperiment('jobloss');

      sim.step(36);

      const entries = sim.log().filter((e) => /defaulted|Bank A failed/.test(e.message));
      expect(entries.map((e) => e.time)).toEqual(['Y3 M05', 'Y3 M05']);
      expect(sim.lastYear().insurancePaid).toBeGreaterThan(0);
      expect(sim.lastYear().loanLosses).toBeGreaterThan(0);
      expectConsistentBooks();
    });
  });

  describe('the business', () => {
    it('deposits profit that its customers pay, creating no money', () => {
      sim.depositProfit(1500);

      expect(sim.business().deposits).toBe(51500);
      expect(sim.customers().map((c) => c.deposits)).toEqual([9250, 7250]);
      expect(sim.m1()).toBe(108000);
      // Customer 2 banks at Bank B, so reserves follow that half.
      expect(reserves()).toEqual([12750, 17250]);
      expectConsistentBooks();
    });

    it('takes more from one customer when the other runs short', () => {
      sim.customers.update(([a, b]) => [a, { ...b, deposits: 100 }]);
      sim.banks.update(([a, b]) => [a, { ...b, depositLiabilities: b.depositLiabilities - 7900 }]);

      sim.depositProfit(1500);

      expect(sim.customers().map((c) => c.deposits)).toEqual([8600, 0]);
    });

    it('refuses a profit the customers cannot pay for', () => {
      expectDenied(() => sim.depositProfit(18001), /cannot afford/);
    });

    it('borrows new money, which counts as private debt', () => {
      sim.requestBusinessLoan();

      expect(sim.business()).toMatchObject({ deposits: 56000, loanLiabilities: LOAN });
      expect(bank('A').businessLoans).toBe(LOAN);
      expect(sim.m1()).toBe(108000 + LOAN);
      expect(sim.totalPrivateDebt()).toBe(80000 + LOAN);
      expect(sim.businessPayment()).toEqual({ interest: 35, principal: 100, total: 135 });
      expectConsistentBooks();
    });

    it('is refused a loan its bank has no capital for', () => {
      expectDenied(() => sim.requestBusinessLoan(30000), /denied by Bank A.*leverage ratio/);
    });

    it('prepays, destroying debt and money together', () => {
      sim.requestBusinessLoan();

      sim.prepayBusinessLoan();

      expect(sim.business().loanLiabilities).toBe(LOAN - 1000);
      expect(sim.m1()).toBe(108000 + LOAN - 1000);
      expectConsistentBooks();
    });

    it('defaults, leaving the loss with the bank and every deposit as it was', () => {
      sim.requestBusinessLoan(5000);

      sim.defaultOnBusinessLoan();

      expect(sim.business()).toMatchObject({ deposits: 55000, loanLiabilities: 0 });
      expect(sim.bankEquity('A')).toBe(2000);
      expect(lastLog()).toMatch(/The business defaulted/);
      expectDenied(() => sim.requestBusinessLoan(1000), /default bars/);
      expectConsistentBooks();
    });

    it('has nothing to prepay or default on without a loan', () => {
      expectDenied(() => sim.prepayBusinessLoan(), /no loan to pay/);
      expectDenied(() => sim.defaultOnBusinessLoan(), /no loan to default on/);
    });
  });

  describe('taxes', () => {
    it('destroys the deposit and moves reserves to the TGA', () => {
      sim.payTax(1);
      sim.payTax('business');

      expect(customer(1).deposits).toBe(9000);
      expect(sim.business().deposits).toBe(49000);
      expect(sim.treasury().tga).toBe(2000);
      expect(reserves()).toEqual([10000, 18000]);
      expect(sim.m1()).toBe(106000);
      expectConsistentBooks();
    });

    it('denies a payment without enough deposits', () => {
      sim.business.update((b) => ({ ...b, deposits: 999 }));

      expectDenied(() => sim.payTax('business'), /insufficient deposits/);
    });

    it('borrows overnight to send a tax payment the bank has no reserves for', () => {
      drainBankA();

      sim.payTax(1);

      expect(customer(1).deposits).toBe(9000);
      expect(bank('A').interbankDebt).toBe(1000);
      expectConsistentBooks();
    });
  });

  describe('T-Bill maturity', () => {
    it('repays a customer into a deposit', () => {
      sim.customerBuyTBill(1);

      sim.matureTBill(1);

      expect(customer(1)).toMatchObject({ deposits: 10000, tBills: 0 });
      expect(reserves()).toEqual([12000, 18000]);
      expect(sim.treasury()).toEqual({ tBillsOutstanding: 40, tBillsInventory: 0, tga: 0 });
      expectConsistentBooks();
    });

    it('repays the dealer into its deposit', () => {
      giveDealerTBill();

      sim.matureTBill('dealer');

      expect(sim.primaryDealer()).toEqual({ bank: 'B', tBills: 0, deposits: 40000 });
      expect(sim.m1()).toBe(108000);
      expectConsistentBooks();
    });

    it('repays the bank in reserves without touching deposits', () => {
      sim.payTax(1);
      const money = sim.m1();

      sim.matureTBill('A');

      expect(bank('A')).toMatchObject({ tBills: 4, reserveBalance: 12000 });
      expect(sim.m1()).toBe(money);
      expect(sim.nationalDebt()).toBe(39000);
      expectConsistentBooks();
    });

    it('shrinks money and debt when taxes repay a bill the Fed holds', () => {
      sim.payTax(1);

      sim.matureTBill('fed');

      expect(sim.fed().tBillAssets).toBe(29);
      expect(sim.fedReserveBalances()).toBe(29000);
      expect(sim.m1()).toBe(107000);
      expect(sim.nationalDebt()).toBe(39000);
      expectConsistentBooks();
    });

    it('denies maturity for a holder without a bill', () => {
      expectDenied(() => sim.matureTBill(1), /Customer 1 holds none/);
    });

    it('denies repayment when the TGA is short', () => {
      expectDenied(() => sim.matureTBill('fed'), /TGA insufficient/);
    });
  });

  describe('bank operations', () => {
    it('creates reserves through the discount window and destroys them on repayment', () => {
      sim.bankBorrowFromFed('A');

      expect(bank('A')).toMatchObject({ reserveBalance: 13000, discountWindowDebt: 1000 });
      expect(sim.fedReserveBalances()).toBe(31000);
      expect(sim.bankEquity('A')).toBe(7000);
      expectConsistentBooks();

      sim.bankRepayFed('A');

      expect(bank('A')).toMatchObject({ reserveBalance: 12000, discountWindowDebt: 0 });
      expect(sim.fedReserveBalances()).toBe(30000);
      expectConsistentBooks();
    });

    it('denies repayment without debt', () => {
      expectDenied(() => sim.bankRepayFed('A'), /no discount window debt/);
    });

    it('denies repayment without enough reserves', () => {
      sim.bankBorrowFromFed('A');
      setBankReserves('A', 999);

      expectDenied(() => sim.bankRepayFed('A'), /insufficient reserves/);
    });

    it('borrows reserves overnight from the other bank and repays them', () => {
      sim.bankBorrowOvernight('B');

      expect(reserves()).toEqual([11000, 19000]);
      expect(bank('B').interbankDebt).toBe(1000);
      expect(bank('A').interbankLoans).toBe(1000);
      expect(sim.fedReserveBalances()).toBe(30000);
      expectConsistentBooks();

      sim.bankRepayOvernight('B');

      expect(reserves()).toEqual([12000, 18000]);
      expectConsistentBooks();
    });

    it('denies an overnight loan the lender has no reserves for', () => {
      drainBankA();

      expectDenied(() => sim.bankBorrowOvernight('B'), /no reserves to spare/);
    });

    it('denies an overnight loan to a bank short of capital', () => {
      sim.setMinCapitalRatio(9.3);

      expectDenied(() => sim.bankBorrowOvernight('B'), /Bank A refused to lend/);
    });

    it('has no overnight debt to repay at the start', () => {
      expectDenied(() => sim.bankRepayOvernight('A'), /no overnight debt/);
    });

    it('sells loans to the other bank for reserves', () => {
      sim.bankSellLoans('A');

      expect(bank('A')).toMatchObject({ loanAssets: 45000, reserveBalance: 17000 });
      expect(bank('B')).toMatchObject({ loanAssets: 35000, reserveBalance: 13000 });
      expect(customer(1)).toMatchObject({ loanLiabilities: 50000, loanSold: 5000 });
      expect(sim.m1()).toBe(108000);
      expectConsistentBooks();

      sim.prepayLoan(1);

      // A tenth of the payment goes on to the buyer.
      expect(customer(1).loanSold).toBe(4900);
      expect(reserves()).toEqual([16900, 13100]);
      expectConsistentBooks();
    });

    it('denies a loan sale the buyer cannot pay for', () => {
      setBankReserves('B', 999);

      expectDenied(() => sim.bankSellLoans('A'), /Bank B cannot buy/);
    });

    it('denies the sale of a loan that is behind', () => {
      sim.customers.update((cs) => cs.map((c) => ({ ...c, monthsBehind: 1 })));

      expectDenied(() => sim.bankSellLoans('A'), /no loan to sell/);
    });

    it('creates money when it buys a T-Bill from its own dealer and destroys it on the sale', () => {
      giveDealerTBill();
      const money = sim.m1();

      sim.bankBuyTBillFromDealer('B');

      expect(bank('B')).toMatchObject({ reserveBalance: 17000, tBills: 6 });
      expect(sim.primaryDealer()).toMatchObject({ tBills: 0, deposits: 40000 });
      expect(sim.m1()).toBe(money + 1000);
      expect(sim.bankEquity('B')).toBe(5000);
      expectConsistentBooks();

      sim.bankSellTBillToDealer('B');

      expect(bank('B')).toMatchObject({ reserveBalance: 17000, tBills: 5 });
      expect(sim.primaryDealer()).toMatchObject({ tBills: 1, deposits: 39000 });
      expect(sim.m1()).toBe(money);
      expectConsistentBooks();
    });

    it('pays reserves for a T-Bill bought from the other bank’s dealer, and creates money too', () => {
      giveDealerTBill();
      const money = sim.m1();

      sim.bankBuyTBillFromDealer('A');

      expect(reserves()).toEqual([11000, 18000]);
      expect(sim.m1()).toBe(money + 1000);
      expectConsistentBooks();

      sim.bankSellTBillToDealer('A');

      expect(reserves()).toEqual([12000, 17000]);
      expect(sim.m1()).toBe(money);
      expectConsistentBooks();
    });

    it('denies a purchase when the dealer has no T-Bills', () => {
      expectDenied(() => sim.bankBuyTBillFromDealer('B'), /Dealer has no T-Bills/);
    });

    it('denies a purchase that would breach the minimum leverage ratio', () => {
      // The auction leaves Bank B at 9.62%; buying the bill back would make it 9.43%.
      sim.setMinCapitalRatio(9.5);
      giveDealerTBill();

      expectDenied(() => sim.bankBuyTBillFromDealer('B'), /leverage ratio too low/);
    });

    it('denies a purchase from the other bank’s dealer without reserves', () => {
      giveDealerTBill();
      setBankReserves('A', 999);

      expectDenied(() => sim.bankBuyTBillFromDealer('A'), /insufficient reserves/);
    });

    it('denies a sale when the bank has no T-Bills', () => {
      sim.banks.update((all) => all.map((b) => ({ ...b, tBills: 0 })));

      expectDenied(() => sim.bankSellTBillToDealer('A'), /Bank A has no T-Bills/);
    });

    it('denies a sale when the dealer cannot pay', () => {
      setDealerDeposits(999);

      expectDenied(() => sim.bankSellTBillToDealer('A'), /Dealer has insufficient funds/);
    });
  });

  describe('dealer and Federal Reserve operations', () => {
    it('buys at auction, moving reserves to the TGA', () => {
      giveDealerTBill();

      expect(sim.primaryDealer()).toMatchObject({ tBills: 1, deposits: 39000 });
      expect(sim.treasury()).toEqual({ tBillsOutstanding: 41, tBillsInventory: 0, tga: 1000 });
      expect(reserves()).toEqual([12000, 17000]);
      expectConsistentBooks();
    });

    it('denies an auction purchase with empty inventory', () => {
      expectDenied(() => sim.dealerBuyTBillAtAuction(), /No T-Bills available/);
    });

    it('denies an auction purchase the dealer cannot pay for', () => {
      sim.createTBill();
      setDealerDeposits(999);

      expectDenied(() => sim.dealerBuyTBillAtAuction(), /insufficient funds for auction/);
    });

    it('has the dealer’s bank call in its overnight loan to settle an auction', () => {
      for (let i = 0; i < 18; i++) sim.bankBorrowOvernight('A');
      sim.createTBill();

      sim.dealerBuyTBillAtAuction();

      expect(bank('B')).toMatchObject({ reserveBalance: 0, interbankLoans: 17000 });
      expectConsistentBooks();
    });

    it('creates reserves and money when the Fed buys, and destroys both when it sells', () => {
      giveDealerTBill();

      sim.fedBuyTBillFromDealer();

      expect(sim.fed().tBillAssets).toBe(31);
      expect(sim.primaryDealer()).toMatchObject({ tBills: 0, deposits: 40000 });
      expect(sim.fedReserveBalances()).toBe(30000);
      expect(sim.m1()).toBe(108000);
      expectConsistentBooks();

      sim.fedSellTBillToDealer();

      expect(sim.fed().tBillAssets).toBe(30);
      expect(sim.primaryDealer()).toMatchObject({ tBills: 1, deposits: 39000 });
      expect(sim.fedReserveBalances()).toBe(29000);
      expect(sim.m1()).toBe(107000);
      expectConsistentBooks();
    });

    it('denies a Fed purchase when the dealer has no T-Bills', () => {
      expectDenied(() => sim.fedBuyTBillFromDealer(), /no T-Bills to sell to the Fed/);
    });

    it('denies a Fed sale with an empty portfolio', () => {
      sim.fed.update((f) => ({ ...f, tBillAssets: 0 }));

      expectDenied(() => sim.fedSellTBillToDealer(), /SOMA empty/);
    });

    it('denies a Fed sale the dealer cannot pay for', () => {
      setDealerDeposits(999);

      expectDenied(() => sim.fedSellTBillToDealer(), /insufficient funds to buy from Fed/);
    });

    it('borrows at the window when neither bank can cover a Fed sale', () => {
      drainBankA();
      // Customer 2 pays from Bank B, then the business borrows the rest of its reserves.
      for (let i = 0; i < 18; i++) sim.payTax(i < 8 ? 2 : 'business');
      sim.fedSellTBillToDealer();

      expect(sim.banks().reduce((total, b) => total + b.discountWindowDebt, 0)).toBeGreaterThan(0);
      expectConsistentBooks();
    });
  });

  describe('Treasury operations', () => {
    it('creates a T-Bill in inventory, which is not yet debt', () => {
      sim.createTBill();

      expect(sim.treasury()).toEqual({ tBillsOutstanding: 40, tBillsInventory: 1, tga: 0 });
      expect(sim.nationalDebt()).toBe(40000);
      expectConsistentBooks();
    });

    it('spends from the TGA into the chosen deposit and bank reserves', () => {
      giveDealerTBill();
      sim.payTax(1);

      sim.treasurySpend(2);
      sim.treasurySpend('business');

      expect(sim.treasury().tga).toBe(0);
      expect(customer(2).deposits).toBe(9000);
      expect(sim.business().deposits).toBe(51000);
      expect(reserves()).toEqual([12000, 18000]);
      expectConsistentBooks();
    });

    it('denies spending when the TGA is short', () => {
      expectDenied(() => sim.treasurySpend(1), /spending denied/);
    });
  });

  describe('capital weighted by risk', () => {
    const weighted = (minimum?: number) => {
      sim.setCapitalRegime('riskWeighted');
      if (minimum !== undefined) sim.setMinCapitalRatio(minimum);
    };

    it('starts each rule from a minimum of 8% and locks the choice with the first action', () => {
      sim.setMinCapitalRatio(12);
      weighted();
      expect(sim.capitalRule()).toEqual({ regime: 'riskWeighted', minimum: 8 });

      sim.createTBill();
      sim.setCapitalRegime('leverage');
      expect(sim.capitalRegime()).toBe('riskWeighted');

      sim.reset();
      expect(sim.capitalRule()).toEqual({ regime: 'leverage', minimum: 8 });
    });

    it('keeps the rule when the run restarts', () => {
      weighted(12);
      sim.step(1);

      sim.restart();

      expect(sim.capitalRule()).toEqual({ regime: 'riskWeighted', minimum: 12 });
      expect(sim.constraintLocked()).toBe(false);
    });

    it('comes with its experiment and goes with the next one', () => {
      sim.startExperiment('riskweighted');
      expect(sim.capitalRegime()).toBe('riskWeighted');

      sim.startExperiment('typical');
      expect(sim.capitalRegime()).toBe('leverage');
    });

    it('lends what the leverage ratio would refuse', () => {
      expectDenied(() => sim.requestPropertyLoan(1, 30000), /denied.*leverage ratio too low/);

      sim.reset();
      weighted();
      sim.requestPropertyLoan(1, 30000);

      expect(bank('A').loanAssets).toBe(80000);
      expect(lastLog()).toContain('Total capital ratio: 17.5%.');
    });

    it('still holds a leverage floor of 4%', () => {
      weighted();

      expectDenied(
        () => sim.requestPropertyLoan(1, 120000),
        /leverage ratio too low \(projected 3.7% < min 4%\)/,
      );
    });

    it('refuses a mortgage that would take the total capital ratio below the minimum', () => {
      weighted(27);

      expectDenied(
        () => sim.requestPropertyLoan(1, 6000),
        /total capital ratio too low \(projected 25.0% < min 27%\)/,
      );
    });

    it('refuses a payout inside the buffer', () => {
      weighted(27);
      sim.step(1);

      expectDenied(() => sim.payOutBankIncome('A'), /total capital ratio at .*buffer included/);
    });

    it('lets a bank short of total capital buy T-bills, which weigh nothing', () => {
      weighted(50);
      sim.createTBill();
      sim.dealerBuyTBillAtAuction();

      sim.bankBuyTBillFromDealer('A');

      expect(bank('A').tBills).toBe(6);
    });

    it('refuses overnight money to a borrower short of total capital', () => {
      weighted(50);

      expectDenied(() => sim.bankBorrowOvernight('A'), /refused to lend.*total capital ratio/);
    });
  });

  it.each(['leverage', 'riskWeighted'] as const)(
    'keeps every balance sheet consistent through a long random run: %s rule',
    (regime) => {
      sim.setCapitalRegime(regime);
      let seed = 1;
      const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
      vi.mocked(Math.random).mockImplementation(random);

      const operations: (() => void)[] = [
        () => sim.depositPaycheck(1),
        () => sim.depositPaycheck(2),
        () => sim.shopAtBusiness(1),
        () => sim.shopAtBusiness(2),
        () => sim.withdrawCash(1),
        () => sim.depositCash(1),
        () => sim.requestPropertyLoan(1),
        () => sim.customerBuyTBill(1),
        () => sim.customerBuyTBill(2),
        () => sim.matureTBill(1),
        () => sim.matureTBill(2),
        () => sim.matureTBill('A'),
        () => sim.matureTBill('B'),
        () => sim.matureTBill('dealer'),
        () => sim.matureTBill('fed'),
        () => sim.prepayLoan(1),
        () => sim.prepayLoan(2),
        () => random() < 0.05 && sim.defaultOnLoan(1),
        () => random() < 0.05 && sim.defaultOnLoan(2),
        () => sim.payOutBankIncome('A'),
        () => sim.payOutBankIncome('B'),
        () => sim.payTax(1),
        () => sim.payTax('business'),
        () => sim.requestPropertyLoan(2),
        () => sim.depositProfit(),
        () => sim.requestBusinessLoan(),
        () => sim.prepayBusinessLoan(),
        () => random() < 0.05 && sim.defaultOnBusinessLoan(),
        ...(['A', 'B'] as const).flatMap((id) => [
          () => sim.bankBorrowFromFed(id),
          () => sim.bankRepayFed(id),
          () => sim.bankBorrowOvernight(id),
          () => sim.bankRepayOvernight(id),
          () => sim.bankSellLoans(id),
          () => sim.bankBuyTBillFromDealer(id),
          () => sim.bankSellTBillToDealer(id),
        ]),
        () => sim.createTBill(),
        () => sim.dealerBuyTBillAtAuction(),
        () => sim.fedBuyTBillFromDealer(),
        () => sim.fedSellTBillToDealer(),
        () => sim.treasurySpend(1),
        () => sim.treasurySpend('business'),
        () => sim.setIorb(Math.floor(random() * 9)),
        () => sim.updateSettings({ deficit: -1000 }),
        ...EXPERIMENTS.map((e) => () => sim.updateSettings(e.settings)),
        () => sim.step(1),
        () => sim.step(1),
        () => sim.step(1),
      ];

      for (let step = 0; step < 3000; step++) {
        operations[Math.floor(random() * operations.length)]();
        expectConsistentBooks();
      }
      expect(sim.capitalRegime()).toBe(regime);
    },
  );
});
