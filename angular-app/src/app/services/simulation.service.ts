import { Injectable, WritableSignal, computed, signal } from '@angular/core';
import {
  Account,
  BankId,
  BankState,
  BusinessState,
  CapitalRegime,
  CapitalRule,
  CustomerState,
  Economy,
  EconomyEvent,
  FedState,
  Funding,
  LogEntry,
  MonthFlows,
  PolicySettings,
  PrimaryDealerState,
  Snapshot,
  TBillHolder,
  TaxParty,
  TreasuryState,
} from '../models/simulation.models';
import {
  BANK_IDS,
  DISCOUNT_SPREAD,
  INSURANCE_LIMIT,
  INTERBANK_SPREAD,
  MORTGAGE_RATE,
  TBILL_VALUE,
  BUSINESS_SPREAD,
  addFlows,
  bankAssetsOf,
  businessPaymentDue,
  collectBusinessPayment,
  lendToBusiness,
  writeOffBusinessLoan,
  bankEquityOf,
  bankOf,
  borrowAtWindow,
  capitalRatiosOf,
  collectLoanPayment,
  coverReserveShortfalls,
  coverTreasuryShortfall,
  credit,
  emptyFlows,
  foreclose,
  fromTreasury,
  lendOvernight,
  leverageRatioOf,
  loanPaymentDue,
  moveReserves,
  otherBank,
  pay,
  ratiosAfterLending,
  requirementsOf,
  riskAssetsOf,
  riskWeightedAssetsOf,
  unmetRequirement,
  repayOvernight,
  repayWindow,
  resolveFailures,
  saleableLoans,
  sellLoans,
  snapshotOf,
  stepMonth,
  Requirement,
  CapitalRatios,
} from '../simulation/engine';
import { DEFAULT_SETTINGS, EXPERIMENTS } from '../simulation/experiments';

const DEFAULT_MIN_CAPITAL_RATIO = 8;
const TAX_PAYMENT = 1000;
const GOVERNMENT_PAYMENT = 1000;
const PREPAYMENT = 1000;
/** Reserves borrowed or repaid with one click, at the window or overnight. */
const RESERVE_LOAN = 1000;
/** Loans one bank sells the other with one click. */
export const LOAN_SALE = 5000;
/** Fifty years: far enough to see every trend, short enough to stay readable. */
export const MAX_MONTHS = 600;
/** Time between months while the simulation is playing, unless another speed is chosen. */
export const PLAY_INTERVAL_MS = 400;
/** The speeds on offer, slowest first, as the time between months. */
export const PLAY_INTERVALS_MS = [2000, 1000, PLAY_INTERVAL_MS, 200, 100, 50];

// ── Opening balance sheets ───────────────────────────────────────────────────
// Every opening dollar traces back to a debt. The banks' $120,000 of assets are
// customer mortgages ($80,000), T-Bills ($10,000) and reserves ($30,000) that the
// Fed created by holding $30,000 of T-Bills. National debt: $40,000.

const openingFed = (): FedState => ({
  tBillAssets: 30,
  discountWindowLoans: 0,
  deferredAsset: 0,
  iorb: 3.9,
});

const openingBank = (
  id: BankId,
  reserveBalance: number,
  loanAssets: number,
  depositLiabilities: number,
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
  paidInCapital: reserveBalance + loanAssets + 5 * TBILL_VALUE - depositLiabilities,
  undistributedIncome: 0,
  failures: 0,
});

// Bank A holds Customer 1 ($10,000) and the business ($50,000): equity $7,000, a 10.4%
// leverage ratio. Bank B holds Customer 2 ($8,000) and the dealer ($40,000): equity
// $5,000, 9.4%. Real banks run close to these.
const openingBanks = (): BankState[] => [
  openingBank('A', 12000, 50000, 60000),
  openingBank('B', 18000, 30000, 48000),
];

const openingCustomer = (
  id: number,
  bank: BankId,
  deposits: number,
  loan: number,
): CustomerState => ({
  id,
  bank,
  deposits,
  cash: 0,
  loanLiabilities: loan,
  loanSold: 0,
  properties: 1,
  tBills: 0,
  monthsBehind: 0,
  barredMonths: 0,
});

const openingCustomers = (): CustomerState[] => [
  openingCustomer(1, 'A', 10000, 50000),
  openingCustomer(2, 'B', 8000, 30000),
];

const openingBusiness = (): BusinessState => ({
  bank: 'A',
  deposits: 50000,
  loanLiabilities: 0,
  installment: 0,
  monthsBehind: 0,
  barredMonths: 0,
});

const openingTreasury = (): TreasuryState => ({
  tBillsOutstanding: 40,
  tBillsInventory: 0,
  tga: 0,
});

// Primary dealers are not banks: their money is a deposit at a bank.
const openingPrimaryDealer = (): PrimaryDealerState => ({ bank: 'B', tBills: 0, deposits: 40000 });

export const bankName = (id: BankId): string => `Bank ${id}`;

/** A whole number of dollars from `least`, spread over the next `range` dollars. */
const randomAmount = (least: number, range: number): number =>
  Math.floor(Math.random() * range) + least;

const partyName = (party: TaxParty): string =>
  party === 'business' ? 'Business' : `Customer ${party}`;

const accountOf = (economy: Economy, party: TaxParty): Account =>
  party === 'business' ? economy.business : economy.customers.find((c) => c.id === party)!;

const customerOf = (economy: Economy, id: number): CustomerState =>
  economy.customers.find((c) => c.id === id)!;

/** The simulated date of a month: month 0 is January of year 1. */
export const simDate = (month: number): string =>
  `Y${Math.floor(month / 12) + 1} M${String((month % 12) + 1).padStart(2, '0')}`;

const dollars = (amount: number): string => `$${amount.toLocaleString('en-US')}`;

const signed = (amount: number): string => `${amount < 0 ? '−' : '+'}${dollars(Math.abs(amount))}`;

const RATIO_NAMES: Record<keyof CapitalRatios, string> = {
  leverage: 'leverage ratio',
  total: 'total capital ratio',
};

/** A ratio as the ledger writes it. A bank with nothing risk-weighted has no total ratio. */
const percent = (ratio: number): string => (Number.isFinite(ratio) ? `${ratio.toFixed(1)}%` : '∞');

/** What a payment from one bank's depositor to another's does to reserves, in words. */
const reserveNote = (from: BankId, to: BankId): string =>
  from === to
    ? `Both bank at ${bankName(from)}, so no reserves moved.`
    : `Reserves moved from ${bankName(from)} to ${bankName(to)}.`;

@Injectable({ providedIn: 'root' })
export class SimulationService {
  // ── State signals ──────────────────────────────────────────────────────────

  readonly fed = signal<FedState>(openingFed());
  readonly banks = signal<BankState[]>(openingBanks());
  readonly customers = signal<CustomerState[]>(openingCustomers());
  readonly business = signal<BusinessState>(openingBusiness());
  readonly treasury = signal<TreasuryState>(openingTreasury());
  readonly primaryDealer = signal<PrimaryDealerState>(openingPrimaryDealer());
  readonly log = signal<LogEntry[]>([]);

  // Capital constraint (replaces obsolete reserve ratio).
  // Reserve requirements were eliminated March 2020. Modern lending is constrained
  // by capital requirements. By default this is a LEVERAGE ratio: equity / total
  // assets. The 8% default matches the Community Bank Leverage Ratio (from July
  // 2026). The other regime weighs assets by risk: total capital of 8%, a 2.5-point
  // buffer before payouts and a 4% leverage floor. All capital here is common equity,
  // so the lower common equity and Tier 1 minimums can never bind first.
  readonly capitalRegime = signal<CapitalRegime>('leverage');
  /** The minimum of the ratio the regime is named for, in percent. */
  readonly minCapitalRatio = signal<number>(DEFAULT_MIN_CAPITAL_RATIO);
  readonly capitalRule = computed<CapitalRule>(() => ({
    regime: this.capitalRegime(),
    minimum: this.minCapitalRatio(),
  }));
  readonly constraintLocked = signal<boolean>(false);

  // ── Time ───────────────────────────────────────────────────────────────────

  /** Months that have passed. */
  readonly month = signal<number>(0);
  readonly settings = signal<PolicySettings>({ ...DEFAULT_SETTINGS });
  /** The experiment the current run started from, if any. */
  readonly experimentId = signal<string | null>(null);
  readonly playing = signal<boolean>(false);
  /** How fast it plays. A matter of viewing, so starting over keeps it. */
  readonly playInterval = signal<number>(PLAY_INTERVAL_MS);
  private readonly pastSnapshots = signal<Snapshot[]>([]);
  private readonly pastFlows = signal<MonthFlows[]>([]);
  private timer: ReturnType<typeof setInterval> | null = null;
  private playedFrom: { snapshot: Snapshot; months: number } | null = null;

  // ── Derived / computed ─────────────────────────────────────────────────────

  bank(id: BankId): BankState {
    return this.banks().find((b) => b.id === id)!;
  }

  bankEquity(id: BankId): number {
    return bankEquityOf(this.bank(id));
  }

  bankTotalAssets(id: BankId): number {
    return bankAssetsOf(this.bank(id));
  }

  /** A bank's leverage ratio: equity as a share of total assets, in percent. */
  bankCapitalRatio(id: BankId): number {
    return leverageRatioOf(this.bank(id));
  }

  /** The leverage ratio and the total capital ratio, which weighs assets by risk. */
  capitalRatios(id: BankId): CapitalRatios {
    return capitalRatiosOf(this.economy(), id);
  }

  riskAssets(id: BankId): ReturnType<typeof riskAssetsOf> {
    return riskAssetsOf(this.economy(), id);
  }

  riskWeightedAssets(id: BankId): number {
    return riskWeightedAssetsOf(this.economy(), id);
  }

  /** The rate one bank charges the other overnight. */
  readonly overnightRate = computed(() => this.fed().iorb + INTERBANK_SPREAD);

  /** Total reserve balances the Fed owes to the banking system (its liability). */
  readonly fedReserveBalances = computed(() =>
    this.banks().reduce((sum, b) => sum + b.reserveBalance, 0),
  );

  readonly currencyInCirculation = computed(() =>
    this.customers().reduce((sum, c) => sum + c.cash, 0),
  );

  readonly fedTotalAssets = computed(() => {
    const f = this.fed();
    return f.tBillAssets * TBILL_VALUE + f.discountWindowLoans + f.deferredAsset;
  });

  /** Reserves, currency (Federal Reserve notes) and the Treasury's account. */
  readonly fedTotalLiabilities = computed(
    () => this.fedReserveBalances() + this.currencyInCirculation() + this.treasury().tga,
  );

  /** M1: demand deposits of everyone but the banks, plus currency in circulation. */
  readonly m1 = computed(
    () =>
      this.customers().reduce((sum, c) => sum + c.deposits + c.cash, 0) +
      this.business().deposits +
      this.primaryDealer().deposits,
  );

  /** Monetary base (M0): system reserves + currency in circulation. */
  readonly monetaryBase = computed(() => this.fedReserveBalances() + this.currencyInCirculation());

  /** Total face value of T-Bills sold and not yet redeemed. */
  readonly nationalDebt = computed(() => this.treasury().tBillsOutstanding * TBILL_VALUE);

  /** Everything the customers and the business owe the banks. */
  readonly totalPrivateDebt = computed(
    () =>
      this.customers().reduce((sum, c) => sum + c.loanLiabilities, 0) +
      this.business().loanLiabilities,
  );

  readonly businessRate = computed(() => this.fed().iorb + BUSINESS_SPREAD);

  /** One point for each month that has passed, ending with the balances as they are now. */
  readonly history = computed<Snapshot[]>(() => [...this.pastSnapshots(), this.currentSnapshot()]);

  /** Everything that moved during the last twelve months (or fewer, early on). */
  readonly lastYear = computed(() => this.pastFlows().slice(-12).reduce(addFlows, emptyFlows()));

  readonly monthsCovered = computed(() => Math.min(12, this.pastFlows().length));

  /**
   * What it would take to repay every loan and T-Bill with one year of interest, against the
   * money that exists. Government debt is charged the current policy rate.
   */
  readonly repaymentGap = computed(() => {
    const debt = this.totalPrivateDebt() + this.nationalDebt();
    const owedByBusiness = this.business().loanLiabilities;
    const interest = Math.round(
      ((this.totalPrivateDebt() - owedByBusiness) * MORTGAGE_RATE +
        owedByBusiness * this.businessRate() +
        this.nationalDebt() * this.fed().iorb) /
        100,
    );
    const money = this.m1();
    return { debt, interest, needed: debt + interest, money, shortfall: debt + interest - money };
  });

  // ── Infrastructure ─────────────────────────────────────────────────────────

  setMinCapitalRatio(value: number): void {
    if (!this.constraintLocked()) this.minCapitalRatio.set(value);
  }

  /** Each regime starts from its own usual minimum. */
  setCapitalRegime(regime: CapitalRegime): void {
    if (this.constraintLocked() || regime === this.capitalRegime()) return;
    this.capitalRegime.set(regime);
    this.minCapitalRatio.set(DEFAULT_MIN_CAPITAL_RATIO);
  }

  /** The policy rate can change at any point in the simulation. */
  setIorb(rate: number): void {
    this.fed.update((f) => ({ ...f, iorb: rate }));
  }

  /** Returns every balance sheet and setting to its opening value and clears the ledger. */
  reset(): void {
    this.fed.set(openingFed());
    this.banks.set(openingBanks());
    this.customers.set(openingCustomers());
    this.business.set(openingBusiness());
    this.treasury.set(openingTreasury());
    this.primaryDealer.set(openingPrimaryDealer());
    this.log.set([]);
    this.capitalRegime.set('leverage');
    this.minCapitalRatio.set(DEFAULT_MIN_CAPITAL_RATIO);
    this.constraintLocked.set(false);
    this.stopTimer();
    this.month.set(0);
    this.settings.set({ ...DEFAULT_SETTINGS });
    this.experimentId.set(null);
    this.pastSnapshots.set([]);
    this.pastFlows.set([]);
  }

  /** Remembers the whole simulation. The function returned puts it back as it was. */
  bookmark(): () => void {
    this.pause();
    const states = [
      this.fed,
      this.banks,
      this.customers,
      this.business,
      this.treasury,
      this.primaryDealer,
      this.log,
      this.capitalRegime,
      this.minCapitalRatio,
      this.constraintLocked,
      this.month,
      this.settings,
      this.experimentId,
      this.pastSnapshots,
      this.pastFlows,
    ] as WritableSignal<unknown>[];
    // Every change replaces a signal's value, so keeping the values keeps the state.
    const values = states.map((state) => state());
    return () => {
      this.stopTimer();
      states.forEach((state, i) => state.set(values[i]));
    };
  }

  // ── Time passing ───────────────────────────────────────────────────────────

  updateSettings(change: Partial<PolicySettings>): void {
    this.settings.update((s) => ({ ...s, ...change }));
  }

  /** Back to month 0 with the opening balances, keeping the behaviour chosen for the run. */
  restart(): void {
    const settings = this.settings();
    const experiment = this.experimentId();
    const rate = this.fed().iorb;
    const { regime, minimum } = this.capitalRule();
    this.reset();
    this.settings.set(settings);
    this.experimentId.set(experiment);
    this.setIorb(rate);
    this.capitalRegime.set(regime);
    this.minCapitalRatio.set(minimum);
  }

  startExperiment(id: string): void {
    const experiment = EXPERIMENTS.find((e) => e.id === id);
    if (!experiment) return;
    this.reset();
    this.settings.set({ ...experiment.settings });
    this.experimentId.set(id);
    if (experiment.capitalRegime) this.setCapitalRegime(experiment.capitalRegime);
    if (experiment.policyRate !== undefined) this.setIorb(experiment.policyRate);
    this.logTransaction(`Experiment “${experiment.name}” set up. ${experiment.watch}`);
  }

  /** Lets months pass and writes one summary to the ledger. */
  step(months: number): void {
    this.pause();
    const from = this.currentSnapshot();
    const passed = this.advance(months);
    if (passed.months === 0) {
      this.logTransaction(`The simulation stops after ${MAX_MONTHS / 12} years. Restart to go on.`);
      return;
    }
    this.logSummary(from, passed.months, passed.flows);
  }

  play(): void {
    if (this.playing() || this.month() >= MAX_MONTHS) return;
    this.playedFrom = { snapshot: this.currentSnapshot(), months: 0 };
    this.playing.set(true);
    this.startTimer();
  }

  /** Changes the speed, without ending a run that is playing. */
  setPlayInterval(ms: number): void {
    if (ms === this.playInterval()) return;
    this.playInterval.set(ms);
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.startTimer();
  }

  private startTimer(): void {
    this.timer = setInterval(() => {
      this.playedFrom!.months += this.advance(1).months;
      if (this.month() >= MAX_MONTHS) this.pause();
    }, this.playInterval());
  }

  pause(): void {
    const played = this.playedFrom;
    this.stopTimer();
    if (played && played.months > 0) {
      const flows = this.pastFlows().slice(-played.months).reduce(addFlows, emptyFlows());
      this.logSummary(played.snapshot, played.months, flows);
    }
  }

  private stopTimer(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.playedFrom = null;
    this.playing.set(false);
  }

  /** Every balance sheet as it is now. */
  economy(): Economy {
    return {
      fed: this.fed(),
      banks: this.banks(),
      customers: this.customers(),
      business: this.business(),
      treasury: this.treasury(),
      dealer: this.primaryDealer(),
    };
  }

  /** A copy of every balance sheet that can be changed freely and then kept or thrown away. */
  private draft(): Economy {
    return structuredClone(this.economy());
  }

  private setEconomy(economy: Economy): void {
    this.fed.set(economy.fed);
    this.banks.set(economy.banks);
    this.customers.set(economy.customers);
    this.business.set(economy.business);
    this.treasury.set(economy.treasury);
    this.primaryDealer.set(economy.dealer);
  }

  /**
   * Keeps a changed copy of the balance sheets. A bank that a payment left short of reserves
   * borrows them first. Returns a sentence about that for the ledger, or nothing.
   */
  private settle(economy: Economy): string {
    const funding = coverReserveShortfalls(economy, this.capitalRule());
    this.setEconomy(economy);
    return funding.map((f) => this.fundingNote(f)).join('');
  }

  private fundingNote({ bank, interbank, discount }: Funding): string {
    const sources = [];
    if (interbank > 0) {
      sources.push(`${dollars(interbank)} overnight from ${bankName(otherBank(bank))}`);
    }
    if (discount > 0) sources.push(`${dollars(discount)} at the Fed's discount window`);
    return ` ${bankName(bank)} was short of reserves and borrowed ${sources.join(' and ')}.`;
  }

  private currentSnapshot(): Snapshot {
    return snapshotOf(this.economy(), this.month(), this.pastFlows().at(-1) ?? emptyFlows());
  }

  /** Runs the monthly engine, up to the end of the simulation. */
  private advance(months: number): { months: number; flows: MonthFlows } {
    const count = Math.max(0, Math.min(months, MAX_MONTHS - this.month()));
    let total = emptyFlows();
    if (count === 0) return { months: 0, flows: total };
    this.lockConstraint();
    for (let i = 0; i < count; i++) {
      const before = this.currentSnapshot();
      const { economy, flows, events } = stepMonth(
        this.economy(),
        this.settings(),
        this.capitalRule(),
      );
      this.setEconomy(economy);
      this.pastSnapshots.update((all) => [...all, before]);
      this.pastFlows.update((all) => [...all, flows]);
      this.month.update((m) => m + 1);
      events.forEach((event) => this.logEvent(event));
      total = addFlows(total, flows);
    }
    return { months: count, flows: total };
  }

  private logSummary(from: Snapshot, months: number, flows: MonthFlows): void {
    const now = this.currentSnapshot();
    const debt = now.privateDebt + now.governmentDebt;
    const parts = [
      `${months === 1 ? '1 month' : `${months} months`} passed. ` +
        `Money ${dollars(now.money)} (${signed(now.money - from.money)}); ` +
        `total debt ${dollars(debt)} (${signed(debt - from.privateDebt - from.governmentDebt)}).`,
    ];
    if (flows.missedPayments > 0) {
      parts.push(`Borrowers missed ${dollars(flows.missedPayments)} of loan payments.`);
    }
    if (flows.refusedLoans > 0) {
      parts.push(`The banks refused ${dollars(flows.refusedLoans)} of new loans.`);
    }
    if (flows.billsIssued > 0) {
      parts.push(
        `T-Bills issued: ${flows.billsIssued}` +
          (flows.billsIssuedToFed > 0
            ? `, ${flows.billsIssuedToFed} of them ending up at the Fed.`
            : '.'),
      );
    }
    if (flows.billsRetired > 0) parts.push(`T-Bills retired: ${flows.billsRetired}.`);
    for (const bank of this.banks()) {
      if (bank.interbankDebt > 0) {
        parts.push(
          `${bankName(bank.id)} owes ${bankName(otherBank(bank.id))} ` +
            `${dollars(bank.interbankDebt)} overnight (${this.overnightRate().toFixed(2)}%).`,
        );
      }
      if (bank.discountWindowDebt > 0) {
        parts.push(
          `${bankName(bank.id)} owes the discount window ${dollars(bank.discountWindowDebt)} ` +
            `(${(this.fed().iorb + DISCOUNT_SPREAD).toFixed(2)}%).`,
        );
      }
    }
    this.logTransaction(parts.join(' '));
  }

  private lockConstraint(): void {
    if (!this.constraintLocked()) this.constraintLocked.set(true);
  }

  private logTransaction(message: string): void {
    this.log.update((entries) => [...entries, { time: simDate(this.month()), message }]);
  }

  /** The ratio a ledger entry should quote: the one the regime is named for. */
  private headlineRatio(ratios: CapitalRatios): string {
    const measure = requirementsOf(this.capitalRule())[0].measure;
    return `${RATIO_NAMES[measure]}: ${percent(ratios[measure])}`;
  }

  // ── Customer operations ────────────────────────────────────────────────────

  /** The business pays wages from its deposit. Money changes hands; none is created. */
  depositPaycheck(customerId: number, paycheck = randomAmount(1000, 2000)): void {
    this.lockConstraint();
    if (customerId === 1 && this.settings().jobLoss) {
      this.logTransaction(`Customer 1 is out of work, so there is no paycheck.`);
      return;
    }
    if (this.business().deposits < paycheck) {
      this.logTransaction(
        `Customer ${customerId} paycheck of $${paycheck} failed — the business has insufficient ` +
          `deposits. It earns them back when customers shop there.`,
      );
      return;
    }
    const economy = this.draft();
    const customer = customerOf(economy, customerId);
    pay(economy, economy.business, customer, paycheck);
    const note = reserveNote(economy.business.bank, customer.bank);
    this.logTransaction(
      `Business paid Customer ${customerId} a $${paycheck} paycheck. ` +
        `A deposit moved between accounts; no new money. ${note}${this.settle(economy)}`,
    );
  }

  shopAtBusiness(customerId: number, amount = randomAmount(500, 1000)): void {
    this.lockConstraint();
    const economy = this.draft();
    const customer = customerOf(economy, customerId);
    if (customer.deposits < amount) {
      this.logTransaction(
        `Customer ${customerId} purchase of $${amount} failed — insufficient deposits.`,
      );
      return;
    }
    pay(economy, customer, economy.business, amount);
    const note = reserveNote(customer.bank, economy.business.bank);
    this.logTransaction(
      `Customer ${customerId} spent $${amount} at the business. ` +
        `A deposit moved between accounts; no new money. ${note}${this.settle(economy)}`,
    );
  }

  withdrawCash(customerId: number, amount = randomAmount(100, 500)): void {
    this.lockConstraint();
    const economy = this.draft();
    const customer = customerOf(economy, customerId);
    if (customer.deposits < amount) {
      this.logTransaction(
        `Customer ${customerId} withdrawal of $${amount} failed — insufficient funds.`,
      );
      return;
    }
    // Reserves leave the banking system and become currency in circulation.
    credit(economy, customer, -amount);
    bankOf(economy, customer.bank).reserveBalance -= amount;
    customer.cash += amount;
    this.logTransaction(
      `Customer ${customerId} withdrew $${amount} cash. ${bankName(customer.bank)}'s reserves ` +
        `became currency in circulation.${this.settle(economy)}`,
    );
  }

  depositCash(customerId: number): void {
    this.lockConstraint();
    const amount = Math.floor(Math.random() * 500) + 100;
    const economy = this.draft();
    const customer = customerOf(economy, customerId);
    if (customer.cash < amount) {
      this.logTransaction(
        `Customer ${customerId} cash deposit of $${amount} failed — insufficient cash.`,
      );
      return;
    }
    // Currency re-enters banking system; reserves increase.
    customer.cash -= amount;
    credit(economy, customer, amount);
    bankOf(economy, customer.bank).reserveBalance += amount;
    this.logTransaction(
      `Customer ${customerId} deposited $${amount} cash. Currency converted back to reserves of ` +
        `${bankName(customer.bank)}.${this.settle(economy)}`,
    );
  }

  /**
   * KEY FIX: Loans create deposits (endogenous money creation).
   * The bank does NOT lend out existing reserves. It simultaneously creates
   * a loan asset and a new deposit liability. Reserves are untouched at
   * origination; they only move later when the borrower spends at another bank.
   * Constraint: leverage ratio (equity / total assets), NOT reserves.
   */
  requestPropertyLoan(customerId: number, loanAmount = randomAmount(2000, 8000)): void {
    this.lockConstraint();
    const refusal = this.whyNotCreditworthy(customerId);
    if (refusal) {
      this.logTransaction(`Customer ${customerId} mortgage refused — ${refusal}.`);
      return;
    }
    const economy = this.draft();
    const customer = customerOf(economy, customerId);
    const lender = bankName(customer.bank);
    const projected = ratiosAfterLending(economy, customer.bank, loanAmount);
    const short = unmetRequirement(projected, this.capitalRule());

    if (short) {
      this.logTransaction(
        `Customer ${customerId} loan of $${loanAmount} denied by ${lender} — ` +
          `${RATIO_NAMES[short.measure]} too low (projected ${percent(short.ratio)} < min ` +
          `${short.least}%). It needs more equity.`,
      );
      return;
    }
    // The bank creates both sides at once. Reserves do NOT change.
    customer.properties += 1;
    customer.loanLiabilities += loanAmount;
    bankOf(economy, customer.bank).loanAssets += loanAmount;
    credit(economy, customer, loanAmount); // ← new money: the loan IS the deposit
    this.setEconomy(economy);
    const headline = this.headlineRatio(projected);
    this.logTransaction(
      `Customer ${customerId} mortgage loan $${loanAmount} for property #${customer.properties}. ` +
        `${lender} created $${loanAmount} NEW money (deposit). Reserves unchanged. ` +
        `${headline[0].toUpperCase()}${headline.slice(1)}.`,
    );
  }

  private whyNotCreditworthy(customerId: number): string | null {
    const customer = this.customers().find((c) => c.id === customerId)!;
    if (customer.barredMonths > 0) {
      return `a foreclosure bars a new one for ${customer.barredMonths} more months`;
    }
    if (customer.monthsBehind > 0) return 'payments on the current loan are behind';
    if (customerId === 1 && this.settings().jobLoss) return 'no wage to repay it from';
    return null;
  }

  /** The borrower stops paying for good and the lenders foreclose at once. */
  defaultOnLoan(customerId: number): void {
    this.lockConstraint();
    const economy = this.draft();
    if (customerOf(economy, customerId).loanLiabilities === 0) {
      this.logTransaction(`Customer ${customerId} has no loan to default on.`);
      return;
    }
    this.finishDefault(economy, foreclose(economy, customerId, this.settings().homeValue));
  }

  /** What follows a default: any bank it sinks is reopened, and the government pays for that. */
  private finishDefault(economy: Economy, first: EconomyEvent): void {
    const { depositInsurance, fedBuysNewDebt } = this.settings();
    const events = [first, ...resolveFailures(economy, depositInsurance, this.capitalRule())];
    const { billsIssued } = coverTreasuryShortfall(economy, fedBuysNewDebt);
    const funding = this.settle(economy);
    events.forEach((event) => this.logEvent(event));
    if (billsIssued > 0) {
      this.logTransaction(`The Treasury sold ${billsIssued} new T-Bills to pay for it.${funding}`);
    } else if (funding) {
      this.logTransaction(funding.trim());
    }
  }

  private logEvent(event: EconomyEvent): void {
    if (event.type === 'businessDefault') {
      this.logTransaction(
        `The business defaulted. ${bankName(event.bank)} cancelled the ${dollars(event.loan)} loan ` +
          `and took all of it as a loss out of its equity. No deposit changed, so debt fell and ` +
          `money did not.`,
      );
      return;
    }
    if (event.type === 'default') {
      const lender = this.customers().find((c) => c.id === event.customerId)!.bank;
      const hit = BANK_IDS.filter((id) => event.losses[id] > 0);
      const loss =
        hit.length > 1
          ? `${dollars(event.loss)} came out of the banks' equity ` +
            `(${hit.map((id) => `${bankName(id)} ${dollars(event.losses[id])}`).join(', ')})`
          : `${dollars(event.loss)} came out of ${bankName(hit[0] ?? lender)}'s equity`;
      this.logTransaction(
        `Customer ${event.customerId} defaulted. ${bankName(lender)} cancelled the ` +
          `${dollars(event.loan)} loan and took the home, worth ${dollars(event.homeValue)}: ` +
          `${loss}. No deposit changed, so debt fell and money did not.`,
      );
      return;
    }
    const name = bankName(event.bank);
    const parts = [`${name} failed: its losses used up its capital.`];
    if (event.interbankLosses > 0) {
      parts.push(
        `${bankName(otherBank(event.bank))} lost ${dollars(event.interbankLosses)} it had lent ` +
          `overnight, which ranks behind deposits.`,
      );
    }
    const capital = `reopen ${name} with ${dollars(event.equity)} of capital`;
    if (event.insured) {
      parts.push(
        `Deposit insurance paid ${dollars(event.insurancePaid)}, from the government, to cover ` +
          `the hole and ${capital}.`,
        event.depositorLosses > 0
          ? `Deposits above ${dollars(INSURANCE_LIMIT)} lost ${dollars(event.depositorLosses)}.`
          : `No depositor lost a dollar.`,
      );
    } else if (event.depositorLosses > 0) {
      parts.push(
        `With no deposit insurance, its depositors lost ${dollars(event.depositorLosses)} to ` +
          `cover the hole and ${capital}. That money is gone.`,
      );
    } else {
      parts.push(`No depositor lost a dollar: that was enough to ${capital}.`);
    }
    this.logTransaction(parts.join(' '));
  }

  /** What the next monthly payment on a customer's loan will be. */
  loanPayment(customerId: number): { interest: number; principal: number; total: number } {
    const owed = this.customers().find((c) => c.id === customerId)!.loanLiabilities;
    return loanPaymentDue(owed, this.settings().repayment);
  }

  /** Paying off principal early destroys the loan and the deposit together. */
  prepayLoan(customerId: number): void {
    this.lockConstraint();
    const economy = this.draft();
    const customer = customerOf(economy, customerId);
    const amount = Math.min(PREPAYMENT, customer.loanLiabilities);
    if (amount === 0) {
      this.logTransaction(`Customer ${customerId} has no loan to pay.`);
      return;
    }
    if (customer.deposits < amount) {
      this.logTransaction(
        `Customer ${customerId} prepayment of $${amount} failed — insufficient deposits.`,
      );
      return;
    }
    collectLoanPayment(economy, customer, 0, amount);
    if (customer.loanLiabilities === 0) customer.monthsBehind = 0;
    this.logTransaction(
      `Customer ${customerId} prepaid $${amount} of principal. Debt and money were destroyed ` +
        `together.${this.settle(economy)}`,
    );
  }

  /** Taxes leave a deposit, and the bank sends the reserves to the Treasury's account. */
  payTax(party: TaxParty): void {
    this.lockConstraint();
    const name = partyName(party);
    const economy = this.draft();
    const account = accountOf(economy, party);
    if (account.deposits < TAX_PAYMENT) {
      this.logTransaction(`${name} tax payment failed — insufficient deposits.`);
      return;
    }
    fromTreasury(economy, account, -TAX_PAYMENT);
    this.logTransaction(
      `${name} paid $${TAX_PAYMENT} in tax. A deposit was destroyed and ` +
        `${bankName(account.bank)} sent reserves to the TGA.${this.settle(economy)}`,
    );
  }

  customerBuyTBill(customerId: number): void {
    this.lockConstraint();
    const economy = this.draft();
    const customer = customerOf(economy, customerId);
    // Check the money first, so that a denied purchase issues nothing.
    if (customer.deposits < TBILL_VALUE) {
      this.logTransaction(`Customer ${customerId} T-Bill purchase denied — insufficient deposits.`);
      return;
    }
    const { treasury } = economy;
    if (treasury.tBillsInventory === 0) {
      treasury.tBillsInventory += 1;
      this.logTransaction(`Treasury auto-issued a T-Bill for Customer ${customerId}.`);
    }
    // Customer pays from bank account → reserves move from the bank to the TGA.
    fromTreasury(economy, customer, -TBILL_VALUE);
    customer.tBills += 1;
    treasury.tBillsInventory -= 1;
    treasury.tBillsOutstanding += 1;
    this.logTransaction(
      `Customer ${customerId} bought T-Bill via TreasuryDirect $${TBILL_VALUE}. Reserves moved ` +
        `from ${bankName(customer.bank)} to the TGA. System reserves decreased.` +
        this.settle(economy),
    );
  }

  // ── Business operations ────────────────────────────────────────────────────

  /**
   * The business takes its profit from what the two customers buy, half from each where they can.
   * Money changes hands; none is created.
   */
  depositProfit(amount = randomAmount(1000, 2000)): void {
    this.lockConstraint();
    const economy = this.draft();
    const { business, customers } = economy;
    if (customers.reduce((sum, c) => sum + c.deposits, 0) < amount) {
      this.logTransaction(
        `Business profit of $${amount} failed — the customers cannot afford to spend that much.`,
      );
      return;
    }
    const [first, second] = customers;
    const half = Math.ceil(amount / 2);
    const fromSecond = Math.min(second.deposits, amount - Math.min(first.deposits, half));
    pay(economy, first, business, amount - fromSecond);
    pay(economy, second, business, fromSecond);
    this.logTransaction(
      `Business deposited $${amount} of profit, paid by its customers for what they bought. ` +
        `Deposits moved between accounts; no new money.${this.settle(economy)}`,
    );
  }

  /** A loan to the business creates a deposit, as a mortgage does. */
  requestBusinessLoan(amount = randomAmount(2000, 8000)): void {
    this.lockConstraint();
    const { bank, barredMonths, monthsBehind } = this.business();
    const lender = bankName(bank);
    const refusal =
      barredMonths > 0
        ? `a default bars a new one for ${barredMonths} more months`
        : monthsBehind > 0
          ? 'payments on the current loan are behind'
          : null;
    if (refusal) {
      this.logTransaction(`Business loan refused — ${refusal}.`);
      return;
    }
    const economy = this.draft();
    const projected = ratiosAfterLending(economy, bank, amount, 'businessLoans');
    const short = unmetRequirement(projected, this.capitalRule());
    if (short) {
      this.logTransaction(
        `Business loan of $${amount} denied by ${lender} — ${RATIO_NAMES[short.measure]} too low ` +
          `(projected ${percent(short.ratio)} < min ${short.least}%). It needs more equity.`,
      );
      return;
    }
    lendToBusiness(economy, amount);
    this.setEconomy(economy);
    const headline = this.headlineRatio(projected);
    this.logTransaction(
      `Business loan $${amount} at ${this.businessRate().toFixed(2)}%. ${lender} created $${amount} ` +
        `NEW money (deposit). Reserves unchanged. ${headline[0].toUpperCase()}${headline.slice(1)}.`,
    );
  }

  /** What the next monthly payment on the business's loan will be. */
  businessPayment(): { interest: number; principal: number; total: number } {
    return businessPaymentDue(this.business(), this.fed().iorb);
  }

  prepayBusinessLoan(): void {
    this.lockConstraint();
    const economy = this.draft();
    const { business } = economy;
    const amount = Math.min(PREPAYMENT, business.loanLiabilities);
    if (amount === 0) {
      this.logTransaction(`The business has no loan to pay.`);
      return;
    }
    if (business.deposits < amount) {
      this.logTransaction(`Business prepayment of $${amount} failed — insufficient deposits.`);
      return;
    }
    collectBusinessPayment(economy, 0, amount);
    this.logTransaction(
      `Business prepaid $${amount} of principal. Debt and money were destroyed together.` +
        this.settle(economy),
    );
  }

  defaultOnBusinessLoan(): void {
    this.lockConstraint();
    const economy = this.draft();
    if (economy.business.loanLiabilities === 0) {
      this.logTransaction(`The business has no loan to default on.`);
      return;
    }
    this.finishDefault(economy, writeOffBusinessLoan(economy));
  }

  // ── Bank operations ────────────────────────────────────────────────────────

  /**
   * A bank spends the interest it has earned (wages, rent, dividends), here all with the
   * business. The business's bank credits its deposit, which puts the money back into circulation.
   */
  payOutBankIncome(id: BankId): void {
    this.lockConstraint();
    const name = bankName(id);
    const economy = this.draft();
    const bank = bankOf(economy, id);
    const income = bank.undistributedIncome;
    if (income <= 0) {
      this.logTransaction(`${name} has no unspent income.`);
      return;
    }
    const { business } = economy;
    credit(economy, business, income);
    moveReserves(economy, id, business.bank, income);
    bank.undistributedIncome = 0;
    const funding = coverReserveShortfalls(economy, this.capitalRule());
    const short = unmetRequirement(capitalRatiosOf(economy, id), this.capitalRule(), true);
    if (short) {
      this.logTransaction(
        `${name} kept its $${income} of income — paying it out would leave its ` +
          `${RATIO_NAMES[short.measure]} at ${percent(short.ratio)}, below the ${short.least}% ` +
          `minimum${short.measure === 'total' ? ', buffer included' : ''}.`,
      );
      return;
    }
    this.setEconomy(economy);
    this.logTransaction(
      `${name} spent $${income} of income at the business. A new deposit put that money back into ` +
        `circulation; the bank's equity fell. ${reserveNote(id, business.bank)}` +
        funding.map((f) => this.fundingNote(f)).join(''),
    );
  }

  /**
   * KEY FIX: Discount window — Fed creates NEW reserves (not depleting a pool).
   * The Fed has no finite reserve tank. It creates reserves as an accounting entry.
   * The bank incurs a liability (must repay). The Fed records a loan asset.
   */
  bankBorrowFromFed(id: BankId): void {
    this.lockConstraint();
    // No depletion check — the Fed can always create reserves.
    const economy = this.draft();
    borrowAtWindow(economy, id, RESERVE_LOAN);
    this.setEconomy(economy);
    this.logTransaction(
      `${bankName(id)} borrowed $${RESERVE_LOAN} from the Fed discount window. The Fed created ` +
        `$${RESERVE_LOAN} in NEW reserves as an accounting entry. The bank now has to repay it.`,
    );
  }

  bankRepayFed(id: BankId): void {
    this.lockConstraint();
    const name = bankName(id);
    const bank = this.bank(id);
    const amount = Math.min(RESERVE_LOAN, bank.discountWindowDebt);
    if (amount === 0) {
      this.logTransaction(`${name} has no discount window debt to repay.`);
      return;
    }
    if (bank.reserveBalance < amount) {
      this.logTransaction(`${name} repayment failed — insufficient reserves.`);
      return;
    }
    const economy = this.draft();
    repayWindow(economy, id, amount);
    this.setEconomy(economy);
    this.logTransaction(`${name} repaid $${amount} to the Fed. Those reserves no longer exist.`);
  }

  /** A bank borrows reserves overnight from the other. They change hands; none are created. */
  bankBorrowOvernight(id: BankId): void {
    this.lockConstraint();
    const name = bankName(id);
    const lender = bankName(otherBank(id));
    if (this.bank(otherBank(id)).reserveBalance < RESERVE_LOAN) {
      this.logTransaction(`${name} cannot borrow overnight — ${lender} has no reserves to spare.`);
      return;
    }
    const economy = this.draft();
    lendOvernight(economy, otherBank(id), RESERVE_LOAN);
    const short = unmetRequirement(capitalRatiosOf(economy, id), this.capitalRule());
    if (short) {
      this.logTransaction(
        `${lender} refused to lend to ${name} overnight — it would leave the borrower's ` +
          `${RATIO_NAMES[short.measure]} at ${percent(short.ratio)}, below the ${short.least}% ` +
          `minimum. The discount window is still open.`,
      );
      return;
    }
    this.setEconomy(economy);
    this.logTransaction(
      `${name} borrowed $${RESERVE_LOAN} overnight from ${lender} at ` +
        `${this.overnightRate().toFixed(2)}%. Reserves moved between the banks; none were created.`,
    );
  }

  bankRepayOvernight(id: BankId): void {
    this.lockConstraint();
    const name = bankName(id);
    const bank = this.bank(id);
    const amount = Math.min(RESERVE_LOAN, bank.interbankDebt);
    if (amount === 0) {
      this.logTransaction(`${name} has no overnight debt to repay.`);
      return;
    }
    if (bank.reserveBalance < amount) {
      this.logTransaction(`${name} repayment failed — insufficient reserves.`);
      return;
    }
    const economy = this.draft();
    repayOvernight(economy, id, amount);
    this.setEconomy(economy);
    this.logTransaction(`${name} repaid $${amount} to ${bankName(otherBank(id))}.`);
  }

  /** A bank sells some of its loans to the other for reserves. */
  bankSellLoans(id: BankId): void {
    this.lockConstraint();
    const name = bankName(id);
    const buyer = bankName(otherBank(id));
    const economy = this.draft();
    const amount = Math.min(LOAN_SALE, saleableLoans(economy, id));
    if (amount === 0) {
      this.logTransaction(`${name} has no loan to sell whose borrower is up to date.`);
      return;
    }
    if (bankOf(economy, otherBank(id)).reserveBalance < amount) {
      this.logTransaction(`${buyer} cannot buy $${amount} of loans — insufficient reserves.`);
      return;
    }
    sellLoans(economy, id, amount);
    this.setEconomy(economy);
    this.logTransaction(
      `${name} sold $${amount} of loans to ${buyer} for reserves, at face value. No money or debt ` +
        `changed, and neither leverage ratio did: one asset replaced another. ${buyer} now gets ` +
        `that share of the payments.`,
    );
  }

  /**
   * A bank buys a T-Bill in the SECONDARY MARKET from the Primary Dealer. The dealer's deposit
   * rises and nobody else's falls: new money. Its own bank pays by crediting that deposit; the
   * other bank sends reserves to the dealer's bank. A purchase that grows the buyer's balance
   * sheet is subject to the leverage ratio.
   */
  bankBuyTBillFromDealer(id: BankId): void {
    this.lockConstraint();
    const name = bankName(id);
    const economy = this.draft();
    const { dealer } = economy;
    const bank = bankOf(economy, id);
    if (dealer.tBills === 0) {
      this.logTransaction(`Primary Dealer has no T-Bills to sell.`);
      return;
    }
    if (id !== dealer.bank && bank.reserveBalance < TBILL_VALUE) {
      this.logTransaction(`${name} T-Bill purchase denied — insufficient reserves to pay for it.`);
      return;
    }
    const before = capitalRatiosOf(economy, id);
    bank.tBills += 1;
    dealer.tBills -= 1;
    credit(economy, dealer, TBILL_VALUE);
    moveReserves(economy, id, dealer.bank, TBILL_VALUE);
    const after = capitalRatiosOf(economy, id);
    // Only a ratio that is short and that the purchase makes worse stands in the way.
    const short = requirementsOf(this.capitalRule()).find(
      ({ measure, least }: Requirement) =>
        after[measure] < least && after[measure] < before[measure],
    );
    if (short) {
      this.logTransaction(
        `${name} T-Bill purchase denied — ${RATIO_NAMES[short.measure]} too low ` +
          `(projected ${percent(after[short.measure])} < min ${short.least}%).`,
      );
      return;
    }
    this.setEconomy(economy);
    this.logTransaction(
      `${name} bought a T-Bill from the Primary Dealer (secondary market) for $${TBILL_VALUE}. ` +
        `NEW money created in the dealer's deposit. ` +
        (id === dealer.bank
          ? `Reserves unchanged.`
          : `Reserves moved from ${name} to ${bankName(dealer.bank)}.`),
    );
  }

  bankSellTBillToDealer(id: BankId): void {
    this.lockConstraint();
    const name = bankName(id);
    const economy = this.draft();
    const { dealer } = economy;
    const bank = bankOf(economy, id);
    if (bank.tBills === 0) {
      this.logTransaction(`${name} has no T-Bills to sell.`);
      return;
    }
    if (dealer.deposits < TBILL_VALUE) {
      this.logTransaction(`Primary Dealer has insufficient funds.`);
      return;
    }
    bank.tBills -= 1;
    dealer.tBills += 1;
    credit(economy, dealer, -TBILL_VALUE);
    moveReserves(economy, dealer.bank, id, TBILL_VALUE);
    const note =
      id === dealer.bank
        ? `reserves unchanged.`
        : `reserves moved from ${bankName(dealer.bank)} to ${name}.`;
    this.logTransaction(
      `${name} sold a T-Bill to the Primary Dealer (secondary market). The dealer paid from its ` +
        `deposit: money destroyed; ${note}${this.settle(economy)}`,
    );
  }

  // ── Primary Dealer operations ──────────────────────────────────────────────

  /**
   * Primary Dealer buys T-Bills at Treasury AUCTION.
   * PDs are expected to bid at auctions. The dealer pays from its bank deposit, and
   * the bank settles by moving reserves to the Treasury General Account (TGA).
   */
  dealerBuyTBillAtAuction(): void {
    this.lockConstraint();
    const economy = this.draft();
    const { dealer, treasury } = economy;
    if (treasury.tBillsInventory === 0) {
      this.logTransaction(`No T-Bills available at auction. Treasury must create one first.`);
      return;
    }
    if (dealer.deposits < TBILL_VALUE) {
      this.logTransaction(`Primary Dealer has insufficient funds for auction.`);
      return;
    }
    fromTreasury(economy, dealer, -TBILL_VALUE);
    dealer.tBills += 1;
    treasury.tBillsInventory -= 1;
    treasury.tBillsOutstanding += 1;
    this.logTransaction(
      `Primary Dealer bought T-Bill at Treasury auction $${TBILL_VALUE}. Reserves moved from ` +
        `${bankName(dealer.bank)} → TGA. System reserves decreased.${this.settle(economy)}`,
    );
  }

  // ── Federal Reserve operations ─────────────────────────────────────────────

  /**
   * KEY FIX: Fed buys T-Bills from Primary Dealer in the SECONDARY MARKET (OMO).
   * PROHIBITED to buy directly from Treasury. New reserves are created from nothing.
   * The dealer is not a bank, so the reserves go to its bank, which credits its deposit.
   */
  fedBuyTBillFromDealer(): void {
    this.lockConstraint();
    const economy = this.draft();
    const { dealer, fed } = economy;
    if (dealer.tBills === 0) {
      this.logTransaction(`Primary Dealer has no T-Bills to sell to the Fed.`);
      return;
    }
    dealer.tBills -= 1;
    credit(economy, dealer, TBILL_VALUE);
    bankOf(economy, dealer.bank).reserveBalance += TBILL_VALUE;
    fed.tBillAssets += 1;
    this.setEconomy(economy);
    this.logTransaction(
      `Fed bought T-Bill from Primary Dealer (OMO) $${TBILL_VALUE}. $${TBILL_VALUE} in NEW ` +
        `reserves at ${bankName(dealer.bank)} and a new dealer deposit. Fed balance sheet EXPANDED.`,
    );
  }

  /** Fed sells T-Bills to Primary Dealer. Reserves and the dealer's deposit are destroyed. */
  fedSellTBillToDealer(): void {
    this.lockConstraint();
    const economy = this.draft();
    const { dealer, fed } = economy;
    if (fed.tBillAssets === 0) {
      this.logTransaction(`Fed has no T-Bills to sell (SOMA empty).`);
      return;
    }
    if (dealer.deposits < TBILL_VALUE) {
      this.logTransaction(`Primary Dealer has insufficient funds to buy from Fed.`);
      return;
    }
    fed.tBillAssets -= 1;
    dealer.tBills += 1;
    credit(economy, dealer, -TBILL_VALUE);
    bankOf(economy, dealer.bank).reserveBalance -= TBILL_VALUE;
    this.logTransaction(
      `Fed sold T-Bill to Primary Dealer (OMO) $${TBILL_VALUE}. $${TBILL_VALUE} in reserves and ` +
        `dealer deposit DESTROYED. Fed balance sheet CONTRACTED.${this.settle(economy)}`,
    );
  }

  // ── Treasury operations ────────────────────────────────────────────────────

  createTBill(): void {
    this.lockConstraint();
    this.treasury.update((t) => ({ ...t, tBillsInventory: t.tBillsInventory + 1 }));
    this.logTransaction(
      `US Treasury created a new T-Bill (not yet sold, so not yet part of the national debt).`,
    );
  }

  /**
   * Treasury spends from TGA (e.g., government wages, contracts, benefits).
   * This is the fiscal channel: TGA decreases, bank reserves increase.
   */
  treasurySpend(recipient: TaxParty): void {
    this.lockConstraint();
    if (this.treasury().tga < GOVERNMENT_PAYMENT) {
      this.logTransaction(`Treasury spending denied — TGA balance insufficient.`);
      return;
    }
    const economy = this.draft();
    const account = accountOf(economy, recipient);
    fromTreasury(economy, account, GOVERNMENT_PAYMENT);
    this.setEconomy(economy);
    this.logTransaction(
      `Treasury spent $${GOVERNMENT_PAYMENT} from TGA → ${partyName(recipient)} received a ` +
        `deposit. Reserves injected into ${bankName(account.bank)} (fiscal spending = reserve ` +
        `injection).`,
    );
  }

  billsHeldBy(holder: TBillHolder): number {
    if (holder === 'A' || holder === 'B') return this.bank(holder).tBills;
    if (holder === 'dealer') return this.primaryDealer().tBills;
    if (holder === 'fed') return this.fed().tBillAssets;
    return this.customers().find((c) => c.id === holder)!.tBills;
  }

  /**
   * A T-Bill reaches maturity and the Treasury repays its holder from the TGA. Holders cannot
   * redeem early. As months pass, bills are rolled over; this repays one by hand instead.
   */
  matureTBill(holder: TBillHolder): void {
    this.lockConstraint();
    const name =
      holder === 'A' || holder === 'B'
        ? bankName(holder)
        : holder === 'dealer'
          ? 'the Primary Dealer'
          : holder === 'fed'
            ? 'the Fed'
            : `Customer ${holder}`;
    if (this.billsHeldBy(holder) === 0) {
      this.logTransaction(`No T-Bill to mature: ${name} holds none.`);
      return;
    }
    if (this.treasury().tga < TBILL_VALUE) {
      this.logTransaction(
        `T-Bill held by ${name} not repaid — TGA insufficient. The Treasury must sell new T-Bills ` +
          `or collect taxes first.`,
      );
      return;
    }

    const economy = this.draft();
    const { fed, treasury, dealer } = economy;
    let effect: string;
    if (holder === 'fed') {
      fed.tBillAssets -= 1;
      treasury.tga -= TBILL_VALUE;
      effect = `The Fed's balance sheet shrank; the money that left the TGA is gone.`;
    } else if (holder === 'A' || holder === 'B') {
      const bank = bankOf(economy, holder);
      bank.tBills -= 1;
      bank.reserveBalance += TBILL_VALUE;
      treasury.tga -= TBILL_VALUE;
      effect = `Reserves returned to the bank; no deposit changed.`;
    } else {
      const account = holder === 'dealer' ? dealer : customerOf(economy, holder);
      account.tBills -= 1;
      fromTreasury(economy, account, TBILL_VALUE);
      effect = `The holder's deposit and its bank's reserves rose.`;
    }
    treasury.tBillsOutstanding -= 1;
    this.setEconomy(economy);
    this.logTransaction(
      `A $${TBILL_VALUE} T-Bill held by ${name} matured and was repaid from the TGA. ${effect} ` +
        `National debt fell.`,
    );
  }
}
