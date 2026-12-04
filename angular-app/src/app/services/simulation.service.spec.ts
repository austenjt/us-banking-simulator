import { TestBed } from '@angular/core/testing';
import { DEFAULT_SETTINGS, EXPERIMENTS } from '../simulation/experiments';
import { MAX_MONTHS, PLAY_INTERVAL_MS, SimulationService, simDate } from './simulation.service';

// Random amounts are floor(r * range) + minimum, so r = 0.5 gives:
const PAYCHECK = 2000;
const PURCHASE = 1000;
const CASH = 350;
const LOAN = 15000;

describe('SimulationService', () => {
  let sim: SimulationService;

  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    sim = TestBed.inject(SimulationService);
  });

  afterEach(() => vi.restoreAllMocks());

  const customer = (id: number) => sim.customers().find((c) => c.id === id)!;
  const lastLog = () => sim.log().at(-1)!.message;

  /** All balance sheet state, without the log, to assert that nothing moved. */
  const balances = () =>
    structuredClone({
      fed: sim.fed(),
      bank: sim.bank(),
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
    const sum = (pick: (c: (typeof customers)[number]) => number) =>
      customers.reduce((total, c) => total + pick(c), 0);

    expect(sim.bank().depositLiabilities).toBe(
      sum((c) => c.deposits) + sim.business().deposits + sim.primaryDealer().deposits,
    );
    expect(sim.bank().loanAssets).toBe(sum((c) => c.loanLiabilities));
    expect(sim.bank().discountWindowDebt).toBe(sim.fed().discountWindowLoans);
    expect(sim.treasury().tBillsOutstanding).toBe(
      sim.primaryDealer().tBills + sim.bank().tBills + sim.fed().tBillAssets + sum((c) => c.tBills),
    );
    expect(sim.fedTotalAssets()).toBe(sim.fedTotalLiabilities());
    // Bank equity is what the owners put in plus income kept, less losses.
    expect(sim.bankEquity()).toBe(sim.bank().paidInCapital + sim.bank().undistributedIncome);

    for (const balance of [
      sim.bank().reserveBalance,
      sim.business().deposits,
      sim.primaryDealer().deposits,
      sim.treasury().tga,
      sim.treasury().tBillsInventory,
      sim.bank().loanAssets,
      sim.bank().foreclosedProperty,
      ...customers.flatMap((c) => [c.deposits, c.cash]),
    ]) {
      expect(balance).toBeGreaterThanOrEqual(0);
    }
  };

  /** Creates a T-Bill and moves it to the primary dealer. */
  const giveDealerTBill = () => {
    sim.createTBill();
    sim.dealerBuyTBillAtAuction();
  };

  const setBankReserves = (reserveBalance: number) =>
    sim.bank.update((b) => ({ ...b, reserveBalance }));

  const setDealerDeposits = (deposits: number) =>
    sim.primaryDealer.update((d) => ({ ...d, deposits }));

  describe('initial state', () => {
    it('starts with the expected balances and derived totals', () => {
      expect(sim.bankTotalAssets()).toBe(120000);
      expect(sim.bankEquity()).toBe(12000);
      expect(sim.bankCapitalRatio()).toBeCloseTo(10);
      expect(sim.fedReserveBalances()).toBe(30000);
      expect(sim.fedTotalAssets()).toBe(30000);
      expect(sim.m1()).toBe(108000);
      expect(sim.monetaryBase()).toBe(30000);
      expect(sim.currencyInCirculation()).toBe(0);
      expect(sim.nationalDebt()).toBe(40000);
      expect(sim.totalPrivateDebt()).toBe(80000);
      // Every dollar of deposits and bank equity traces back to a debt.
      expect(sim.m1() + sim.bankEquity()).toBe(sim.nationalDebt() + sim.totalPrivateDebt());
      expect(sim.log()).toEqual([]);
      expectConsistentBooks();
    });

    it('reports a 100% leverage ratio when the bank has no assets', () => {
      sim.bank.update((b) => ({ ...b, reserveBalance: 0, loanAssets: 0, tBills: 0 }));

      expect(sim.bankCapitalRatio()).toBe(100);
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
      const yearOfWages = sim.history().slice(-12).reduce((total, s) => total + s.wages, 0);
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
      sim.bankRepayFed();

      expect(sim.constraintLocked()).toBe(true);
    });
  });

  describe('customer operations', () => {
    it('pays a paycheck out of the business deposit without creating money', () => {
      sim.depositPaycheck(1);

      expect(customer(1).deposits).toBe(10000 + PAYCHECK);
      expect(sim.business().deposits).toBe(50000 - PAYCHECK);
      expect(sim.bank().reserveBalance).toBe(30000);
      expect(sim.m1()).toBe(108000);
      expect(sim.monetaryBase()).toBe(30000);
      expectConsistentBooks();
    });

    it('denies a paycheck the business cannot afford', () => {
      sim.business.set({ deposits: PAYCHECK - 1 });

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
      expect(sim.bank().reserveBalance).toBe(30000 - CASH);
      expect(sim.m1()).toBe(108000);
      expect(sim.monetaryBase()).toBe(30000);
      expect(sim.fedTotalLiabilities()).toBe(30000);
      expectConsistentBooks();

      sim.depositCash(1);

      expect(customer(1)).toMatchObject({ deposits: 10000, cash: 0 });
      expect(sim.bank().reserveBalance).toBe(30000);
      expectConsistentBooks();
    });

    it('denies a withdrawal larger than the deposit', () => {
      sim.customers.update((cs) => cs.map((c) => ({ ...c, deposits: CASH - 1 })));

      expectDenied(() => sim.withdrawCash(1), /withdrawal .* failed/);
    });

    it('denies a withdrawal larger than the bank reserves', () => {
      setBankReserves(CASH - 1);

      expectDenied(() => sim.withdrawCash(1), /withdrawal .* failed/);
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
      expect(sim.bank().loanAssets).toBe(80000 + LOAN);
      expect(sim.bank().reserveBalance).toBe(30000);
      expect(sim.bankEquity()).toBe(12000);
      expect(sim.m1()).toBe(108000 + LOAN);
      expect(sim.totalPrivateDebt()).toBe(80000 + LOAN);
      expectConsistentBooks();
    });

    it('allows a loan that lands exactly on the minimum leverage ratio', () => {
      sim.setMinCapitalRatio((12000 / (120000 + LOAN)) * 100);

      sim.requestPropertyLoan(1);

      expect(sim.bank().loanAssets).toBe(80000 + LOAN);
    });

    it('denies a loan that would breach the minimum leverage ratio', () => {
      sim.setMinCapitalRatio(9);

      expectDenied(() => sim.requestPropertyLoan(1), /denied .* leverage ratio too low/);
    });

    it('buys a T-Bill from inventory, moving reserves to the TGA', () => {
      sim.createTBill();

      sim.customerBuyTBill(1);

      expect(customer(1)).toMatchObject({ deposits: 9000, tBills: 1 });
      expect(sim.bank().reserveBalance).toBe(29000);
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

    it('denies a T-Bill purchase the bank has no reserves to settle', () => {
      setBankReserves(999);

      expectDenied(() => sim.customerBuyTBill(1), /insufficient reserves/);
      expect(sim.log().length).toBe(1);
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
      expect(sim.bank().loanAssets).toBe(79000);
      expect(sim.bankEquity()).toBe(12000);
      expect(sim.m1()).toBe(107000);
      expect(sim.bank().reserveBalance).toBe(30000);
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

    it('returns retained income to circulation when the bank spends it', () => {
      earnAMonthOfIncome();
      expect(sim.bank().undistributedIncome).toBe(531);
      const business = sim.business().deposits;
      const money = sim.m1();

      sim.payOutBankIncome();

      expect(sim.business().deposits).toBe(business + 531);
      expect(sim.bank().undistributedIncome).toBe(0);
      expect(sim.m1()).toBe(money + 531);
      expectConsistentBooks();
    });

    it('keeps the income when paying it out would breach the minimum', () => {
      sim.setMinCapitalRatio(11);
      earnAMonthOfIncome();

      expectDenied(() => sim.payOutBankIncome(), /kept its \$531/);
    });

    it('has nothing to spend before any interest is earned', () => {
      expectDenied(() => sim.payOutBankIncome(), /no unspent income/);
    });
  });

  describe('defaults', () => {
    it('cancels debt without destroying money when the bank can absorb the loss', () => {
      sim.defaultOnLoan(2);

      expect(customer(2)).toMatchObject({ deposits: 8000, loanLiabilities: 0, properties: 0 });
      expect(sim.totalPrivateDebt()).toBe(50000);
      expect(sim.m1()).toBe(108000);
      expect(sim.bankEquity()).toBe(3000);
      expect(sim.bank()).toMatchObject({ foreclosedProperty: 21000, failures: 0 });
      expect(lastLog()).toMatch(/Customer 2 defaulted.*\$9,000 came out/);
      expectConsistentBooks();
    });

    it('closes the bank when the loss is too big, and the government pays to reopen it', () => {
      sim.defaultOnLoan(1);

      expect(sim.bank()).toMatchObject({ failures: 1, undistributedIncome: 0 });
      expect(sim.bankEquity()).toBeGreaterThanOrEqual(9000);
      expect(customer(1).deposits).toBe(10000);
      // Thirteen new T-bills cover the $12,392 that deposit insurance paid.
      expect(sim.nationalDebt()).toBe(53000);
      expect(sim.treasury().tga).toBe(608);
      expect(sim.primaryDealer().deposits).toBe(27000);
      expect(sim.log().map((e) => e.message).join()).toMatch(/failed.*No depositor lost a dollar/);
      expectConsistentBooks();
    });

    it('takes the loss from deposits when they are not insured', () => {
      sim.updateSettings({ depositInsurance: false });

      sim.defaultOnLoan(1);

      expect(sim.m1()).toBe(108000 - 11400);
      expect(sim.nationalDebt()).toBe(40000);
      expect(lastLog()).toMatch(/depositors lost \$11,400/);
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

      const entries = sim.log().filter((e) => /defaulted|bank failed/.test(e.message));
      expect(entries.map((e) => e.time)).toEqual(['Y3 M05', 'Y3 M05']);
      expect(sim.lastYear().insurancePaid).toBeGreaterThan(0);
      expect(sim.lastYear().loanLosses).toBeGreaterThan(0);
      expectConsistentBooks();
    });
  });

  describe('taxes', () => {
    it('destroys the deposit and moves reserves to the TGA', () => {
      sim.payTax(1);
      sim.payTax('business');

      expect(customer(1).deposits).toBe(9000);
      expect(sim.business().deposits).toBe(49000);
      expect(sim.treasury().tga).toBe(2000);
      expect(sim.bank().reserveBalance).toBe(28000);
      expect(sim.m1()).toBe(106000);
      expectConsistentBooks();
    });

    it('denies a payment without enough deposits', () => {
      sim.business.set({ deposits: 999 });

      expectDenied(() => sim.payTax('business'), /insufficient deposits/);
    });

    it('denies a payment the bank has no reserves to settle', () => {
      setBankReserves(999);

      expectDenied(() => sim.payTax(1), /insufficient reserves/);
    });
  });

  describe('T-Bill maturity', () => {
    it('repays a customer into a deposit', () => {
      sim.customerBuyTBill(1);

      sim.matureTBill(1);

      expect(customer(1)).toMatchObject({ deposits: 10000, tBills: 0 });
      expect(sim.bank().reserveBalance).toBe(30000);
      expect(sim.treasury()).toEqual({ tBillsOutstanding: 40, tBillsInventory: 0, tga: 0 });
      expectConsistentBooks();
    });

    it('repays the dealer into its deposit', () => {
      giveDealerTBill();

      sim.matureTBill('dealer');

      expect(sim.primaryDealer()).toEqual({ tBills: 0, deposits: 40000 });
      expect(sim.m1()).toBe(108000);
      expectConsistentBooks();
    });

    it('repays the bank in reserves without touching deposits', () => {
      sim.payTax(1);
      const money = sim.m1();

      sim.matureTBill('bank');

      expect(sim.bank()).toMatchObject({ tBills: 9, reserveBalance: 30000 });
      expect(sim.m1()).toBe(money);
      expect(sim.nationalDebt()).toBe(39000);
      expectConsistentBooks();
    });

    it('shrinks money and debt when taxes repay a bill the Fed holds', () => {
      sim.payTax(1);

      sim.matureTBill('fed');

      expect(sim.fed().tBillAssets).toBe(29);
      expect(sim.bank().reserveBalance).toBe(29000);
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
      sim.bankBorrowFromFed();

      expect(sim.bank()).toMatchObject({ reserveBalance: 31000, discountWindowDebt: 1000 });
      expect(sim.fedReserveBalances()).toBe(31000);
      expect(sim.bankEquity()).toBe(12000);
      expectConsistentBooks();

      sim.bankRepayFed();

      expect(sim.bank()).toMatchObject({ reserveBalance: 30000, discountWindowDebt: 0 });
      expect(sim.fedReserveBalances()).toBe(30000);
      expectConsistentBooks();
    });

    it('denies repayment without debt', () => {
      expectDenied(() => sim.bankRepayFed(), /no discount window debt/);
    });

    it('denies repayment without enough reserves', () => {
      sim.bankBorrowFromFed();
      setBankReserves(999);

      expectDenied(() => sim.bankRepayFed(), /insufficient reserves/);
    });

    it('creates money when it buys a T-Bill from the dealer and destroys it on the sale', () => {
      giveDealerTBill();
      const money = sim.m1();
      const reserves = sim.fedReserveBalances();

      sim.bankBuyTBillFromDealer();

      expect(sim.bank()).toMatchObject({ reserveBalance: reserves, tBills: 11 });
      expect(sim.primaryDealer()).toEqual({ tBills: 0, deposits: 40000 });
      expect(sim.m1()).toBe(money + 1000);
      expect(sim.bankEquity()).toBe(12000);
      expectConsistentBooks();

      sim.bankSellTBillToDealer();

      expect(sim.bank()).toMatchObject({ reserveBalance: reserves, tBills: 10 });
      expect(sim.primaryDealer()).toEqual({ tBills: 1, deposits: 39000 });
      expect(sim.m1()).toBe(money);
      expectConsistentBooks();
    });

    it('denies a purchase when the dealer has no T-Bills', () => {
      expectDenied(() => sim.bankBuyTBillFromDealer(), /Dealer has no T-Bills/);
    });

    it('denies a purchase that would breach the minimum leverage ratio', () => {
      // The auction leaves the bank at 10.08%; buying the bill back would make it 10%.
      sim.setMinCapitalRatio(10.05);
      giveDealerTBill();

      expectDenied(() => sim.bankBuyTBillFromDealer(), /leverage ratio too low/);
    });

    it('denies a sale when the bank has no T-Bills', () => {
      sim.bank.update((b) => ({ ...b, tBills: 0 }));

      expectDenied(() => sim.bankSellTBillToDealer(), /Bank has no T-Bills/);
    });

    it('denies a sale when the dealer cannot pay', () => {
      giveDealerTBill();
      sim.bankBuyTBillFromDealer();
      setDealerDeposits(999);

      expectDenied(() => sim.bankSellTBillToDealer(), /Dealer has insufficient funds/);
    });
  });

  describe('dealer and Federal Reserve operations', () => {
    it('buys at auction, moving reserves to the TGA', () => {
      giveDealerTBill();

      expect(sim.primaryDealer()).toEqual({ tBills: 1, deposits: 39000 });
      expect(sim.treasury()).toEqual({ tBillsOutstanding: 41, tBillsInventory: 0, tga: 1000 });
      expect(sim.fedReserveBalances()).toBe(29000);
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

    it('denies an auction purchase the bank has no reserves to settle', () => {
      sim.createTBill();
      setBankReserves(999);

      expectDenied(() => sim.dealerBuyTBillAtAuction(), /insufficient reserves/);
    });

    it('creates reserves and money when the Fed buys, and destroys both when it sells', () => {
      giveDealerTBill();

      sim.fedBuyTBillFromDealer();

      expect(sim.fed().tBillAssets).toBe(31);
      expect(sim.primaryDealer()).toEqual({ tBills: 0, deposits: 40000 });
      expect(sim.fedReserveBalances()).toBe(30000);
      expect(sim.m1()).toBe(108000);
      expectConsistentBooks();

      sim.fedSellTBillToDealer();

      expect(sim.fed().tBillAssets).toBe(30);
      expect(sim.primaryDealer()).toEqual({ tBills: 1, deposits: 39000 });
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

    it('denies a Fed sale the bank has no reserves to settle', () => {
      setBankReserves(999);

      expectDenied(() => sim.fedSellTBillToDealer(), /insufficient reserves/);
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
      expect(sim.bank().reserveBalance).toBe(30000);
      expectConsistentBooks();
    });

    it('denies spending when the TGA is short', () => {
      expectDenied(() => sim.treasurySpend(1), /spending denied/);
    });
  });

  it('keeps every balance sheet consistent through a long random run', () => {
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
      () => sim.matureTBill('bank'),
      () => sim.matureTBill('dealer'),
      () => sim.matureTBill('fed'),
      () => sim.prepayLoan(1),
      () => sim.prepayLoan(2),
      () => random() < 0.05 && sim.defaultOnLoan(1),
      () => random() < 0.05 && sim.defaultOnLoan(2),
      () => sim.payOutBankIncome(),
      () => sim.payTax(1),
      () => sim.payTax('business'),
      () => sim.requestPropertyLoan(2),
      () => sim.bankBorrowFromFed(),
      () => sim.bankRepayFed(),
      () => sim.bankBuyTBillFromDealer(),
      () => sim.bankSellTBillToDealer(),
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
  });
});
