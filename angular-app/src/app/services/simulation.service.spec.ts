import { TestBed } from '@angular/core/testing';
import { SimulationService } from './simulation.service';

// Random amounts are floor(r * range) + minimum, so r = 0.5 gives:
const PAYCHECK = 2000;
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

    expect(sim.bank().depositLiabilities).toBe(sum((c) => c.deposits));
    expect(sim.bank().loanAssets).toBe(sum((c) => c.loanLiabilities));
    expect(sim.bank().discountWindowDebt).toBe(sim.fed().discountWindowLoans);
    expect(sim.treasury().tBillsOutstanding).toBe(
      sim.treasury().tBillsInventory +
        sim.primaryDealer().tBills +
        sim.bank().tBills +
        sim.fed().tBillAssets +
        sum((c) => c.tBills),
    );
  };

  /** Creates a T-Bill and moves it to the primary dealer. */
  const giveDealerTBill = () => {
    sim.createTBill();
    sim.dealerBuyTBillAtAuction();
  };

  describe('initial state', () => {
    it('starts with the expected balances and derived totals', () => {
      expect(sim.bankTotalAssets()).toBe(50000);
      expect(sim.bankEquity()).toBe(42000);
      expect(sim.bankCapitalRatio()).toBeCloseTo(84);
      expect(sim.fedReserveBalances()).toBe(70000);
      expect(sim.m1()).toBe(8000);
      expect(sim.monetaryBase()).toBe(70000);
      expect(sim.currencyInCirculation()).toBe(0);
      expect(sim.nationalDebt()).toBe(0);
      expect(sim.totalPrivateDebt()).toBe(0);
      expect(sim.log()).toEqual([]);
      expectConsistentBooks();
    });

    it('reports a 100% capital ratio when the bank has no assets', () => {
      sim.bank.update((b) => ({ ...b, reserveBalance: 0 }));

      expect(sim.bankCapitalRatio()).toBe(100);
    });
  });

  describe('interest on reserves', () => {
    it('starts at 3.90% and credits the bank, raising reserves and equity', () => {
      expect(sim.fed().iorb).toBe(3.9);

      sim.payInterestOnReserves();

      expect(sim.bank().reserveBalance).toBe(51950);
      expect(sim.bankEquity()).toBe(43950);
      expect(sim.fedReserveBalances()).toBe(71950);
      expect(sim.primaryDealer().reserveBalance).toBe(20000);
    });

    it('pays nothing at a zero rate', () => {
      sim.setIorb(0);

      sim.payInterestOnReserves();

      expect(sim.bank().reserveBalance).toBe(50000);
      expect(sim.log().at(-1)!.message).toMatch(/No interest/);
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
    it('deposits a paycheck as new deposits and reserves', () => {
      sim.depositPaycheck(1);

      expect(customer(1).deposits).toBe(5000 + PAYCHECK);
      expect(sim.bank().reserveBalance).toBe(50000 + PAYCHECK);
      expect(sim.bankEquity()).toBe(42000);
      expectConsistentBooks();
    });

    it('turns reserves into currency on withdrawal and back on deposit', () => {
      sim.withdrawCash(1);

      expect(customer(1)).toMatchObject({ deposits: 5000 - CASH, cash: CASH });
      expect(sim.bank().reserveBalance).toBe(50000 - CASH);
      expect(sim.m1()).toBe(8000);
      expect(sim.monetaryBase()).toBe(70000);
      expectConsistentBooks();

      sim.depositCash(1);

      expect(customer(1)).toMatchObject({ deposits: 5000, cash: 0 });
      expect(sim.bank().reserveBalance).toBe(50000);
      expectConsistentBooks();
    });

    it('denies a withdrawal larger than the deposit', () => {
      sim.customers.update((cs) => cs.map((c) => ({ ...c, deposits: CASH - 1 })));

      expectDenied(() => sim.withdrawCash(1), /withdrawal .* failed/);
    });

    it('denies a withdrawal larger than the bank reserves', () => {
      sim.bank.update((b) => ({ ...b, reserveBalance: CASH - 1 }));

      expectDenied(() => sim.withdrawCash(1), /withdrawal .* failed/);
    });

    it('denies a cash deposit larger than the cash held', () => {
      expectDenied(() => sim.depositCash(1), /cash deposit .* failed/);
    });

    it('creates a new deposit with a loan and leaves reserves unchanged', () => {
      sim.requestPropertyLoan(2);

      expect(customer(2)).toMatchObject({
        deposits: 3000 + LOAN,
        loanLiabilities: LOAN,
        properties: 1,
      });
      expect(sim.bank().loanAssets).toBe(LOAN);
      expect(sim.bank().reserveBalance).toBe(50000);
      expect(sim.bankEquity()).toBe(42000);
      expect(sim.m1()).toBe(8000 + LOAN);
      expect(sim.totalPrivateDebt()).toBe(LOAN);
      expectConsistentBooks();
    });

    it('allows a loan that lands exactly on the minimum capital ratio', () => {
      sim.setMinCapitalRatio((42000 / (50000 + LOAN)) * 100);

      sim.requestPropertyLoan(1);

      expect(sim.bank().loanAssets).toBe(LOAN);
    });

    it('denies a loan that would breach the minimum capital ratio', () => {
      sim.setMinCapitalRatio(80);

      expectDenied(() => sim.requestPropertyLoan(1), /denied .* capital ratio too low/);
    });

    it('buys a T-Bill from inventory, moving reserves to the TGA', () => {
      sim.createTBill();

      sim.customerBuyTBill(1);

      expect(customer(1)).toMatchObject({ deposits: 4000, tBills: 1 });
      expect(sim.bank().reserveBalance).toBe(49000);
      expect(sim.treasury()).toEqual({ tBillsOutstanding: 1, tBillsInventory: 0, tga: 1000 });
      expectConsistentBooks();
    });

    it('auto-issues a T-Bill when inventory is empty', () => {
      sim.customerBuyTBill(1);

      expect(customer(1).tBills).toBe(1);
      expect(sim.treasury()).toEqual({ tBillsOutstanding: 1, tBillsInventory: 0, tga: 1000 });
      expectConsistentBooks();
    });

    it('denies a T-Bill purchase without enough deposits', () => {
      // Inventory is stocked so that auto-issue does not apply.
      sim.createTBill();
      sim.customers.update((cs) => cs.map((c) => ({ ...c, deposits: 999 })));

      expectDenied(() => sim.customerBuyTBill(1), /purchase denied/);
    });

    it('redeems a T-Bill from the TGA', () => {
      sim.customerBuyTBill(1);

      sim.customerSellTBill(1);

      expect(customer(1)).toMatchObject({ deposits: 5000, tBills: 0 });
      expect(sim.bank().reserveBalance).toBe(50000);
      expect(sim.treasury()).toEqual({ tBillsOutstanding: 0, tBillsInventory: 0, tga: 0 });
      expectConsistentBooks();
    });

    it('denies redemption when the customer holds no T-Bills', () => {
      expectDenied(() => sim.customerSellTBill(1), /no T-Bills to redeem/);
    });

    it('denies redemption when the TGA is short', () => {
      sim.customerBuyTBill(1);
      sim.treasurySpend();

      expectDenied(() => sim.customerSellTBill(1), /TGA insufficient/);
    });
  });

  describe('bank operations', () => {
    it('creates reserves through the discount window and destroys them on repayment', () => {
      sim.bankBorrowFromFed();

      expect(sim.bank()).toMatchObject({ reserveBalance: 51000, discountWindowDebt: 1000 });
      expect(sim.fedReserveBalances()).toBe(71000);
      expect(sim.bankEquity()).toBe(42000);
      expectConsistentBooks();

      sim.bankRepayFed();

      expect(sim.bank()).toMatchObject({ reserveBalance: 50000, discountWindowDebt: 0 });
      expect(sim.fedReserveBalances()).toBe(70000);
      expectConsistentBooks();
    });

    it('denies repayment without debt', () => {
      expectDenied(() => sim.bankRepayFed(), /no discount window debt/);
    });

    it('denies repayment without enough reserves', () => {
      sim.bankBorrowFromFed();
      sim.bank.update((b) => ({ ...b, reserveBalance: 999 }));

      expectDenied(() => sim.bankRepayFed(), /insufficient reserves/);
    });

    it('trades a T-Bill with the dealer without changing system reserves', () => {
      giveDealerTBill();
      const systemReserves = sim.fedReserveBalances();

      sim.bankBuyTBillFromDealer();

      expect(sim.bank()).toMatchObject({ reserveBalance: 49000, tBills: 1 });
      expect(sim.primaryDealer()).toEqual({ tBills: 0, reserveBalance: 20000 });
      expect(sim.fedReserveBalances()).toBe(systemReserves);
      expect(sim.bankEquity()).toBe(42000);
      expectConsistentBooks();

      sim.bankSellTBillToDealer();

      expect(sim.bank()).toMatchObject({ reserveBalance: 50000, tBills: 0 });
      expect(sim.primaryDealer()).toEqual({ tBills: 1, reserveBalance: 19000 });
      expect(sim.fedReserveBalances()).toBe(systemReserves);
      expectConsistentBooks();
    });

    it('denies a purchase when the dealer has no T-Bills', () => {
      expectDenied(() => sim.bankBuyTBillFromDealer(), /Dealer has no T-Bills/);
    });

    it('denies a purchase without enough bank reserves', () => {
      giveDealerTBill();
      sim.bank.update((b) => ({ ...b, reserveBalance: 999 }));

      expectDenied(() => sim.bankBuyTBillFromDealer(), /Bank has insufficient reserves/);
    });

    it('denies a sale when the bank has no T-Bills', () => {
      expectDenied(() => sim.bankSellTBillToDealer(), /Bank has no T-Bills/);
    });

    it('denies a sale when the dealer cannot pay', () => {
      giveDealerTBill();
      sim.bankBuyTBillFromDealer();
      sim.primaryDealer.update((d) => ({ ...d, reserveBalance: 999 }));

      expectDenied(() => sim.bankSellTBillToDealer(), /Dealer has insufficient funds/);
    });
  });

  describe('dealer and Federal Reserve operations', () => {
    it('buys at auction, moving reserves to the TGA', () => {
      giveDealerTBill();

      expect(sim.primaryDealer()).toEqual({ tBills: 1, reserveBalance: 19000 });
      expect(sim.treasury()).toEqual({ tBillsOutstanding: 1, tBillsInventory: 0, tga: 1000 });
      expect(sim.fedReserveBalances()).toBe(69000);
      expectConsistentBooks();
    });

    it('denies an auction purchase with empty inventory', () => {
      expectDenied(() => sim.dealerBuyTBillAtAuction(), /No T-Bills available/);
    });

    it('denies an auction purchase the dealer cannot pay for', () => {
      sim.createTBill();
      sim.primaryDealer.update((d) => ({ ...d, reserveBalance: 999 }));

      expectDenied(() => sim.dealerBuyTBillAtAuction(), /insufficient funds for auction/);
    });

    it('expands reserves when the Fed buys and contracts them when it sells', () => {
      giveDealerTBill();

      sim.fedBuyTBillFromDealer();

      expect(sim.fed().tBillAssets).toBe(1);
      expect(sim.primaryDealer()).toEqual({ tBills: 0, reserveBalance: 20000 });
      expect(sim.fedReserveBalances()).toBe(70000);
      expectConsistentBooks();

      sim.fedSellTBillToDealer();

      expect(sim.fed().tBillAssets).toBe(0);
      expect(sim.primaryDealer()).toEqual({ tBills: 1, reserveBalance: 19000 });
      expect(sim.fedReserveBalances()).toBe(69000);
      expectConsistentBooks();
    });

    it('denies a Fed purchase when the dealer has no T-Bills', () => {
      expectDenied(() => sim.fedBuyTBillFromDealer(), /no T-Bills to sell to the Fed/);
    });

    it('denies a Fed sale with an empty portfolio', () => {
      expectDenied(() => sim.fedSellTBillToDealer(), /SOMA empty/);
    });

    it('denies a Fed sale the dealer cannot pay for', () => {
      giveDealerTBill();
      sim.fedBuyTBillFromDealer();
      sim.primaryDealer.update((d) => ({ ...d, reserveBalance: 999 }));

      expectDenied(() => sim.fedSellTBillToDealer(), /insufficient funds to buy from Fed/);
    });
  });

  describe('Treasury operations', () => {
    it('creates a T-Bill in inventory', () => {
      sim.createTBill();

      expect(sim.treasury()).toEqual({ tBillsOutstanding: 1, tBillsInventory: 1, tga: 0 });
      expect(sim.nationalDebt()).toBe(1000);
      expectConsistentBooks();
    });

    it('spends from the TGA into customer 1 deposits and bank reserves', () => {
      giveDealerTBill();

      sim.treasurySpend();

      expect(sim.treasury().tga).toBe(0);
      expect(customer(1).deposits).toBe(6000);
      expect(sim.bank().reserveBalance).toBe(51000);
      expectConsistentBooks();
    });

    it('denies spending when the TGA is short', () => {
      expectDenied(() => sim.treasurySpend(), /spending denied/);
    });
  });
});
