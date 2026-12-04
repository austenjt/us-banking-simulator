import { Injectable, computed, signal } from '@angular/core';
import {
  BankState,
  BusinessState,
  CustomerState,
  Economy,
  EconomyEvent,
  FedState,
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
  DISCOUNT_SPREAD,
  INSURANCE_LIMIT,
  MONTHS_TO_FORECLOSURE,
  MORTGAGE_RATE,
  TBILL_VALUE,
  addFlows,
  bankAssetsOf,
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
} from '../simulation/engine';
import { DEFAULT_SETTINGS, EXPERIMENTS } from '../simulation/experiments';

const DEFAULT_MIN_CAPITAL_RATIO = 8;
const TAX_PAYMENT = 1000;
const GOVERNMENT_PAYMENT = 1000;
const PREPAYMENT = 1000;
/** Fifty years: far enough to see every trend, short enough to stay readable. */
export const MAX_MONTHS = 600;
/** Time between months while the simulation is playing. */
export const PLAY_INTERVAL_MS = 400;

// ── Opening balance sheets ───────────────────────────────────────────────────
// Every opening dollar traces back to a debt. The bank's $120,000 of assets are
// customer mortgages ($80,000), T-Bills ($10,000) and reserves ($30,000) that the
// Fed created by holding $30,000 of T-Bills. National debt: $40,000.

const openingFed = (): FedState => ({
  tBillAssets: 30,
  discountWindowLoans: 0,
  deferredAsset: 0,
  iorb: 3.9,
});

// depositLiabilities = customers (10000 + 8000) + business (50000) + dealer (40000).
// Equity = 120000 - 108000 = $12,000, a 10% leverage ratio, close to a real bank.
const openingBank = (): BankState => ({
  reserveBalance: 30000,
  loanAssets: 80000,
  tBills: 10,
  foreclosedProperty: 0,
  depositLiabilities: 108000,
  discountWindowDebt: 0,
  paidInCapital: 12000,
  undistributedIncome: 0,
  failures: 0,
});

const openingCustomer = (id: number, deposits: number, loan: number): CustomerState => ({
  id,
  deposits,
  cash: 0,
  loanLiabilities: loan,
  properties: 1,
  tBills: 0,
  monthsBehind: 0,
  barredMonths: 0,
});

const openingCustomers = (): CustomerState[] => [
  openingCustomer(1, 10000, 50000),
  openingCustomer(2, 8000, 30000),
];

const openingBusiness = (): BusinessState => ({ deposits: 50000 });

const openingTreasury = (): TreasuryState => ({
  tBillsOutstanding: 40,
  tBillsInventory: 0,
  tga: 0,
});

// Primary dealers are not banks: their money is a deposit at a bank.
const openingPrimaryDealer = (): PrimaryDealerState => ({ tBills: 0, deposits: 40000 });

const partyName = (party: TaxParty): string =>
  party === 'business' ? 'Business' : `Customer ${party}`;

/** The simulated date of a month: month 0 is January of year 1. */
export const simDate = (month: number): string =>
  `Y${Math.floor(month / 12) + 1} M${String((month % 12) + 1).padStart(2, '0')}`;

const dollars = (amount: number): string => `$${amount.toLocaleString('en-US')}`;

const signed = (amount: number): string => `${amount < 0 ? '−' : '+'}${dollars(Math.abs(amount))}`;

@Injectable({ providedIn: 'root' })
export class SimulationService {
  // ── State signals ──────────────────────────────────────────────────────────

  readonly fed = signal<FedState>(openingFed());
  readonly bank = signal<BankState>(openingBank());
  readonly customers = signal<CustomerState[]>(openingCustomers());
  readonly business = signal<BusinessState>(openingBusiness());
  readonly treasury = signal<TreasuryState>(openingTreasury());
  readonly primaryDealer = signal<PrimaryDealerState>(openingPrimaryDealer());
  readonly log = signal<LogEntry[]>([]);

  // Capital constraint (replaces obsolete reserve ratio).
  // Reserve requirements were eliminated March 2020. Modern lending is constrained
  // by capital requirements. This one is a LEVERAGE ratio: equity / total assets,
  // with no risk weighting. The 8% default matches the Community Bank Leverage
  // Ratio (from July 2026). Basel III's risk-weighted ratios are not modelled.
  readonly minCapitalRatio = signal<number>(DEFAULT_MIN_CAPITAL_RATIO);
  readonly constraintLocked = signal<boolean>(false);

  // ── Time ───────────────────────────────────────────────────────────────────

  /** Months that have passed. */
  readonly month = signal<number>(0);
  readonly settings = signal<PolicySettings>({ ...DEFAULT_SETTINGS });
  /** The experiment the current run started from, if any. */
  readonly experimentId = signal<string | null>(null);
  readonly playing = signal<boolean>(false);
  private readonly pastSnapshots = signal<Snapshot[]>([]);
  private readonly pastFlows = signal<MonthFlows[]>([]);
  private timer: ReturnType<typeof setInterval> | null = null;
  private playedFrom: { snapshot: Snapshot; months: number } | null = null;

  // ── Derived / computed ─────────────────────────────────────────────────────

  /** Total reserve balances the Fed owes to the banking system (its liability). */
  readonly fedReserveBalances = computed(() => this.bank().reserveBalance);

  readonly bankEquity = computed(() => bankEquityOf(this.bank()));

  readonly bankTotalAssets = computed(() => bankAssetsOf(this.bank()));

  /** The bank's leverage ratio: equity as a share of total assets, in percent. */
  readonly bankCapitalRatio = computed(() => leverageRatioOf(this.bank()));

  readonly currencyInCirculation = computed(() =>
    this.customers().reduce((sum, c) => sum + c.cash, 0)
  );

  readonly fedTotalAssets = computed(() => {
    const f = this.fed();
    return f.tBillAssets * TBILL_VALUE + f.discountWindowLoans + f.deferredAsset;
  });

  /** Reserves, currency (Federal Reserve notes) and the Treasury's account. */
  readonly fedTotalLiabilities = computed(
    () => this.fedReserveBalances() + this.currencyInCirculation() + this.treasury().tga
  );

  /** M1: demand deposits of everyone but the bank, plus currency in circulation. */
  readonly m1 = computed(
    () =>
      this.customers().reduce((sum, c) => sum + c.deposits + c.cash, 0) +
      this.business().deposits +
      this.primaryDealer().deposits
  );

  /** Monetary base (M0): system reserves + currency in circulation. */
  readonly monetaryBase = computed(() =>
    this.fedReserveBalances() + this.currencyInCirculation()
  );

  /** Total face value of T-Bills sold and not yet redeemed. */
  readonly nationalDebt = computed(() =>
    this.treasury().tBillsOutstanding * TBILL_VALUE
  );

  /** Total customer loan liabilities. */
  readonly totalPrivateDebt = computed(() =>
    this.customers().reduce((sum, c) => sum + c.loanLiabilities, 0)
  );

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
    const interest = Math.round(
      (this.totalPrivateDebt() * MORTGAGE_RATE + this.nationalDebt() * this.fed().iorb) / 100
    );
    const money = this.m1();
    return { debt, interest, needed: debt + interest, money, shortfall: debt + interest - money };
  });

  // ── Infrastructure ─────────────────────────────────────────────────────────

  setMinCapitalRatio(value: number): void {
    if (!this.constraintLocked()) this.minCapitalRatio.set(value);
  }

  /** The policy rate can change at any point in the simulation. */
  setIorb(rate: number): void {
    this.fed.update(f => ({ ...f, iorb: rate }));
  }

  /** Returns every balance sheet and setting to its opening value and clears the ledger. */
  reset(): void {
    this.fed.set(openingFed());
    this.bank.set(openingBank());
    this.customers.set(openingCustomers());
    this.business.set(openingBusiness());
    this.treasury.set(openingTreasury());
    this.primaryDealer.set(openingPrimaryDealer());
    this.log.set([]);
    this.minCapitalRatio.set(DEFAULT_MIN_CAPITAL_RATIO);
    this.constraintLocked.set(false);
    this.stopTimer();
    this.month.set(0);
    this.settings.set({ ...DEFAULT_SETTINGS });
    this.experimentId.set(null);
    this.pastSnapshots.set([]);
    this.pastFlows.set([]);
  }

  // ── Time passing ───────────────────────────────────────────────────────────

  updateSettings(change: Partial<PolicySettings>): void {
    this.settings.update(s => ({ ...s, ...change }));
  }

  /** Back to month 0 with the opening balances, keeping the behaviour chosen for the run. */
  restart(): void {
    const settings = this.settings();
    const experiment = this.experimentId();
    const rate = this.fed().iorb;
    const minimum = this.minCapitalRatio();
    this.reset();
    this.settings.set(settings);
    this.experimentId.set(experiment);
    this.setIorb(rate);
    this.minCapitalRatio.set(minimum);
  }

  startExperiment(id: string): void {
    const experiment = EXPERIMENTS.find(e => e.id === id);
    if (!experiment) return;
    this.reset();
    this.settings.set({ ...experiment.settings });
    this.experimentId.set(id);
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
    this.timer = setInterval(() => {
      this.playedFrom!.months += this.advance(1).months;
      if (this.month() >= MAX_MONTHS) this.pause();
    }, PLAY_INTERVAL_MS);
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

  private economy(): Economy {
    return {
      fed: this.fed(),
      bank: this.bank(),
      customers: this.customers(),
      business: this.business(),
      treasury: this.treasury(),
      dealer: this.primaryDealer(),
    };
  }

  private setEconomy(economy: Economy): void {
    this.fed.set(economy.fed);
    this.bank.set(economy.bank);
    this.customers.set(economy.customers);
    this.business.set(economy.business);
    this.treasury.set(economy.treasury);
    this.primaryDealer.set(economy.dealer);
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
        this.minCapitalRatio()
      );
      this.setEconomy(economy);
      this.pastSnapshots.update(all => [...all, before]);
      this.pastFlows.update(all => [...all, flows]);
      this.month.update(m => m + 1);
      events.forEach(event => this.logEvent(event));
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
      parts.push(`Customers missed ${dollars(flows.missedPayments)} of loan payments.`);
    }
    if (flows.refusedLoans > 0) {
      parts.push(`The bank refused ${dollars(flows.refusedLoans)} of new loans.`);
    }
    if (flows.billsIssued > 0) {
      parts.push(
        `T-Bills issued: ${flows.billsIssued}` +
        (flows.billsIssuedToFed > 0 ? `, ${flows.billsIssuedToFed} of them ending up at the Fed.` : '.')
      );
    }
    if (flows.billsRetired > 0) parts.push(`T-Bills retired: ${flows.billsRetired}.`);
    if (flows.discountBorrowed > 0) {
      parts.push(
        `The bank borrowed ${dollars(flows.discountBorrowed)} at the discount window ` +
        `(${(this.fed().iorb + DISCOUNT_SPREAD).toFixed(2)}%) to cover its reserves.`
      );
    }
    this.logTransaction(parts.join(' '));
  }

  private lockConstraint(): void {
    if (!this.constraintLocked()) this.constraintLocked.set(true);
  }

  private logTransaction(message: string): void {
    this.log.update(entries => [
      ...entries,
      { time: simDate(this.month()), message },
    ]);
  }

  private updateCustomer(id: number, updater: (c: CustomerState) => CustomerState): void {
    this.customers.update(cs => cs.map(c => (c.id === id ? updater(c) : c)));
  }

  private depositsOf(party: TaxParty): number {
    return party === 'business'
      ? this.business().deposits
      : this.customers().find(c => c.id === party)!.deposits;
  }

  private changeDepositOf(party: TaxParty, amount: number): void {
    if (party === 'business') {
      this.business.update(b => ({ ...b, deposits: b.deposits + amount }));
    } else {
      this.updateCustomer(party, c => ({ ...c, deposits: c.deposits + amount }));
    }
  }

  /** Leverage ratio the bank would have after adding this much to its assets and deposits. */
  private leverageRatioAfterExpanding(amount: number): number {
    const assets = this.bankTotalAssets() + amount;
    return assets > 0 ? (this.bankEquity() / assets) * 100 : 100;
  }

  /** A deposit is created or destroyed, with reserves moving in or out along with it. */
  private moveDepositsAndReserves(amount: number): void {
    this.bank.update(b => ({
      ...b,
      depositLiabilities: b.depositLiabilities + amount,
      reserveBalance: b.reserveBalance + amount,
    }));
  }

  // ── Customer operations ────────────────────────────────────────────────────

  /** The business pays wages from its deposit. Money changes hands; none is created. */
  depositPaycheck(customerId: number): void {
    this.lockConstraint();
    if (customerId === 1 && this.settings().jobLoss) {
      this.logTransaction(`Customer 1 is out of work, so there is no paycheck.`);
      return;
    }
    const paycheck = Math.floor(Math.random() * 2000) + 1000;
    if (this.business().deposits < paycheck) {
      this.logTransaction(
        `Customer ${customerId} paycheck of $${paycheck} failed — the business has insufficient ` +
        `deposits. It earns them back when customers shop there.`
      );
      return;
    }
    this.business.update(b => ({ ...b, deposits: b.deposits - paycheck }));
    this.updateCustomer(customerId, c => ({ ...c, deposits: c.deposits + paycheck }));
    this.logTransaction(
      `Business paid Customer ${customerId} a $${paycheck} paycheck. ` +
      `A deposit moved between accounts; no new money.`
    );
  }

  shopAtBusiness(customerId: number): void {
    this.lockConstraint();
    const amount = Math.floor(Math.random() * 1000) + 500;
    const customer = this.customers().find(c => c.id === customerId)!;
    if (customer.deposits < amount) {
      this.logTransaction(
        `Customer ${customerId} purchase of $${amount} failed — insufficient deposits.`
      );
      return;
    }
    this.updateCustomer(customerId, c => ({ ...c, deposits: c.deposits - amount }));
    this.business.update(b => ({ ...b, deposits: b.deposits + amount }));
    this.logTransaction(
      `Customer ${customerId} spent $${amount} at the business. ` +
      `A deposit moved between accounts; no new money.`
    );
  }

  withdrawCash(customerId: number): void {
    this.lockConstraint();
    const amount = Math.floor(Math.random() * 500) + 100;
    const customer = this.customers().find(c => c.id === customerId)!;
    if (customer.deposits >= amount && this.bank().reserveBalance >= amount) {
      this.updateCustomer(customerId, c => ({
        ...c,
        deposits: c.deposits - amount,
        cash: c.cash + amount,
      }));
      // Reserves leave the banking system and become currency in circulation.
      this.moveDepositsAndReserves(-amount);
      this.logTransaction(
        `Customer ${customerId} withdrew $${amount} cash. Reserves converted to currency in circulation.`
      );
    } else {
      this.logTransaction(
        `Customer ${customerId} withdrawal of $${amount} failed — insufficient funds.`
      );
    }
  }

  depositCash(customerId: number): void {
    this.lockConstraint();
    const amount = Math.floor(Math.random() * 500) + 100;
    const customer = this.customers().find(c => c.id === customerId)!;
    if (customer.cash >= amount) {
      this.updateCustomer(customerId, c => ({
        ...c,
        cash: c.cash - amount,
        deposits: c.deposits + amount,
      }));
      // Currency re-enters banking system; reserves increase.
      this.moveDepositsAndReserves(amount);
      this.logTransaction(
        `Customer ${customerId} deposited $${amount} cash. Currency converted back to reserves.`
      );
    } else {
      this.logTransaction(
        `Customer ${customerId} cash deposit of $${amount} failed — insufficient cash.`
      );
    }
  }

  /**
   * KEY FIX: Loans create deposits (endogenous money creation).
   * The bank does NOT lend out existing reserves. It simultaneously creates
   * a loan asset and a new deposit liability. Reserves are untouched at
   * origination; they only move later when the borrower spends.
   * Constraint: leverage ratio (equity / total assets), NOT reserves.
   */
  requestPropertyLoan(customerId: number): void {
    this.lockConstraint();
    const refusal = this.whyNotCreditworthy(customerId);
    if (refusal) {
      this.logTransaction(`Customer ${customerId} mortgage refused — ${refusal}.`);
      return;
    }
    const loanAmount = Math.floor(Math.random() * 20000) + 5000;
    const projectedRatio = this.leverageRatioAfterExpanding(loanAmount);
    const minCap = this.minCapitalRatio();

    if (projectedRatio >= minCap) {
      let propNum = 0;
      this.customers.update(cs =>
        cs.map(c => {
          if (c.id === customerId) {
            propNum = c.properties + 1;
            return {
              ...c,
              properties: propNum,
              loanLiabilities: c.loanLiabilities + loanAmount,
              deposits: c.deposits + loanAmount, // ← new money: the loan IS the deposit
            };
          }
          return c;
        })
      );
      // Bank creates both sides simultaneously. Reserves do NOT change.
      this.bank.update(b => ({
        ...b,
        loanAssets: b.loanAssets + loanAmount,           // new asset
        depositLiabilities: b.depositLiabilities + loanAmount, // new liability = new money
      }));
      this.logTransaction(
        `Customer ${customerId} mortgage loan $${loanAmount} for property #${propNum}. ` +
        `Bank created $${loanAmount} NEW money (deposit). Reserves unchanged. ` +
        `Leverage ratio: ${projectedRatio.toFixed(1)}%.`
      );
    } else {
      this.logTransaction(
        `Customer ${customerId} loan of $${loanAmount} denied — leverage ratio too low ` +
        `(projected ${projectedRatio.toFixed(1)}% < min ${minCap}%). Bank needs more equity.`
      );
    }
  }

  private whyNotCreditworthy(customerId: number): string | null {
    const customer = this.customers().find(c => c.id === customerId)!;
    if (customer.barredMonths > 0) {
      return `a foreclosure bars a new one for ${customer.barredMonths} more months`;
    }
    if (customer.monthsBehind > 0) return 'payments on the current loan are behind';
    if (customerId === 1 && this.settings().jobLoss) return 'no wage to repay it from';
    return null;
  }

  /** The borrower stops paying for good and the bank forecloses at once. */
  defaultOnLoan(customerId: number): void {
    this.lockConstraint();
    if (this.customers().find(c => c.id === customerId)!.loanLiabilities === 0) {
      this.logTransaction(`Customer ${customerId} has no loan to default on.`);
      return;
    }
    const economy = structuredClone(this.economy());
    const { homeValue, depositInsurance, fedBuysNewDebt } = this.settings();
    const events: EconomyEvent[] = [foreclose(economy, customerId, homeValue)];
    let billsIssued = 0;
    if (isFailing(economy.bank)) {
      events.push(resolveFailure(economy, depositInsurance, this.minCapitalRatio()));
      billsIssued = coverTreasuryShortfall(economy, fedBuysNewDebt).billsIssued;
    }
    this.setEconomy(economy);
    events.forEach(event => this.logEvent(event));
    if (billsIssued > 0) {
      this.logTransaction(`The Treasury sold ${billsIssued} new T-Bills to pay for it.`);
    }
  }

  private logEvent(event: EconomyEvent): void {
    if (event.type === 'default') {
      this.logTransaction(
        `Customer ${event.customerId} defaulted. The bank cancelled the ${dollars(event.loan)} ` +
        `loan and took the home, worth ${dollars(event.homeValue)}: ${dollars(event.loss)} came out ` +
        `of its equity. No deposit changed, so debt fell and money did not.`
      );
    } else if (event.insured) {
      this.logTransaction(
        `The bank failed: its losses used up its capital. Deposit insurance paid ` +
        `${dollars(event.insurancePaid)}, from the government, to cover the hole and reopen the ` +
        `bank with ${dollars(event.equity)} of capital. ` +
        (event.depositorLosses > 0
          ? `Deposits above ${dollars(INSURANCE_LIMIT)} lost ${dollars(event.depositorLosses)}.`
          : `No depositor lost a dollar.`)
      );
    } else {
      this.logTransaction(
        `The bank failed. With no deposit insurance, depositors lost ` +
        `${dollars(event.depositorLosses)} to cover the hole and reopen the bank with ` +
        `${dollars(event.equity)} of capital. That money is gone.`
      );
    }
  }

  /** What the next monthly payment on a customer's loan will be. */
  loanPayment(customerId: number): { interest: number; principal: number; total: number } {
    const owed = this.customers().find(c => c.id === customerId)!.loanLiabilities;
    return loanPaymentDue(owed, this.settings().repayment);
  }

  /** Paying off principal early destroys the loan and the deposit together. */
  prepayLoan(customerId: number): void {
    this.lockConstraint();
    const customer = this.customers().find(c => c.id === customerId)!;
    const amount = Math.min(PREPAYMENT, customer.loanLiabilities);
    if (amount === 0) {
      this.logTransaction(`Customer ${customerId} has no loan to pay.`);
      return;
    }
    if (customer.deposits < amount) {
      this.logTransaction(
        `Customer ${customerId} prepayment of $${amount} failed — insufficient deposits.`
      );
      return;
    }
    this.updateCustomer(customerId, c => ({
      ...c,
      deposits: c.deposits - amount,
      loanLiabilities: c.loanLiabilities - amount,
      monthsBehind: c.loanLiabilities === amount ? 0 : c.monthsBehind,
    }));
    this.bank.update(b => ({
      ...b,
      loanAssets: b.loanAssets - amount,
      depositLiabilities: b.depositLiabilities - amount,
    }));
    this.logTransaction(
      `Customer ${customerId} prepaid $${amount} of principal. Debt and money were destroyed together.`
    );
  }

  /** Taxes leave a deposit, and the bank sends the reserves to the Treasury's account. */
  payTax(party: TaxParty): void {
    this.lockConstraint();
    const name = partyName(party);
    if (this.depositsOf(party) < TAX_PAYMENT) {
      this.logTransaction(`${name} tax payment failed — insufficient deposits.`);
      return;
    }
    if (this.bank().reserveBalance < TAX_PAYMENT) {
      this.logTransaction(
        `${name} tax payment failed — the bank has insufficient reserves to send to the Treasury.`
      );
      return;
    }
    this.changeDepositOf(party, -TAX_PAYMENT);
    this.moveDepositsAndReserves(-TAX_PAYMENT);
    this.treasury.update(t => ({ ...t, tga: t.tga + TAX_PAYMENT }));
    this.logTransaction(
      `${name} paid $${TAX_PAYMENT} in tax. A deposit was destroyed and reserves moved to the TGA.`
    );
  }

  customerBuyTBill(customerId: number): void {
    this.lockConstraint();
    const customer = this.customers().find(c => c.id === customerId)!;
    // Check the money first, so that a denied purchase issues nothing.
    if (customer.deposits < TBILL_VALUE) {
      this.logTransaction(`Customer ${customerId} T-Bill purchase denied — insufficient deposits.`);
      return;
    }
    if (this.bank().reserveBalance < TBILL_VALUE) {
      this.logTransaction(
        `Customer ${customerId} T-Bill purchase denied — the bank has insufficient reserves to send ` +
        `to the Treasury. It can borrow them at the discount window.`
      );
      return;
    }
    if (this.treasury().tBillsInventory === 0) {
      this.treasury.update(t => ({ ...t, tBillsInventory: t.tBillsInventory + 1 }));
      this.logTransaction(`Treasury auto-issued a T-Bill for Customer ${customerId}.`);
    }
    this.updateCustomer(customerId, c => ({
      ...c,
      deposits: c.deposits - TBILL_VALUE,
      tBills: c.tBills + 1,
    }));
    // Customer pays from bank account → reserves move from bank to TGA.
    this.moveDepositsAndReserves(-TBILL_VALUE);
    this.treasury.update(t => ({
      tBillsInventory: t.tBillsInventory - 1,
      tBillsOutstanding: t.tBillsOutstanding + 1,
      tga: t.tga + TBILL_VALUE,
    }));
    this.logTransaction(
      `Customer ${customerId} bought T-Bill via TreasuryDirect $${TBILL_VALUE}. ` +
      `Reserves moved to TGA. System reserves decreased.`
    );
  }

  // ── Bank operations ────────────────────────────────────────────────────────

  /**
   * The bank spends the interest it has earned (wages, rent, dividends), here all with the
   * business. It pays by crediting a deposit, which puts the money back into circulation.
   */
  payOutBankIncome(): void {
    this.lockConstraint();
    const income = this.bank().undistributedIncome;
    if (income <= 0) {
      this.logTransaction(`Bank has no unspent income.`);
      return;
    }
    const assets = this.bankTotalAssets();
    const ratioAfter = assets > 0 ? ((this.bankEquity() - income) / assets) * 100 : 100;
    if (ratioAfter < this.minCapitalRatio()) {
      this.logTransaction(
        `Bank kept its $${income} of income — paying it out would leave the leverage ratio at ` +
        `${ratioAfter.toFixed(1)}%, below the ${this.minCapitalRatio()}% minimum.`
      );
      return;
    }
    this.bank.update(b => ({
      ...b,
      depositLiabilities: b.depositLiabilities + income,
      undistributedIncome: 0,
    }));
    this.changeDepositOf('business', income);
    this.logTransaction(
      `Bank spent $${income} of income at the business. A new deposit put that money back into ` +
      `circulation; bank equity fell.`
    );
  }

  /**
   * KEY FIX: Discount window — Fed creates NEW reserves (not depleting a pool).
   * The Fed has no finite reserve tank. It creates reserves as an accounting entry.
   * The bank incurs a liability (must repay). The Fed records a loan asset.
   */
  bankBorrowFromFed(): void {
    this.lockConstraint();
    // No depletion check — the Fed can always create reserves.
    this.bank.update(b => ({
      ...b,
      reserveBalance: b.reserveBalance + TBILL_VALUE,
      discountWindowDebt: b.discountWindowDebt + TBILL_VALUE,
    }));
    this.fed.update(f => ({
      ...f,
      discountWindowLoans: f.discountWindowLoans + TBILL_VALUE, // new asset
      // reserveBalances (computed) automatically increases via bank.reserveBalance
    }));
    this.logTransaction(
      `Bank borrowed $${TBILL_VALUE} from Fed discount window. ` +
      `Fed created $${TBILL_VALUE} in NEW reserves as an accounting entry. Bank now has a repayment obligation.`
    );
  }

  bankRepayFed(): void {
    this.lockConstraint();
    const bank = this.bank();
    if (bank.discountWindowDebt >= TBILL_VALUE && bank.reserveBalance >= TBILL_VALUE) {
      this.bank.update(b => ({
        ...b,
        reserveBalance: b.reserveBalance - TBILL_VALUE,
        discountWindowDebt: b.discountWindowDebt - TBILL_VALUE,
      }));
      this.fed.update(f => ({
        ...f,
        discountWindowLoans: f.discountWindowLoans - TBILL_VALUE,
      }));
      this.logTransaction(
        `Bank repaid $${TBILL_VALUE} to Fed. $${TBILL_VALUE} in reserves destroyed (unwound).`
      );
    } else if (bank.discountWindowDebt < TBILL_VALUE) {
      this.logTransaction(`Bank has no discount window debt to repay.`);
    } else {
      this.logTransaction(`Bank repayment failed — insufficient reserves.`);
    }
  }

  /**
   * Bank buys T-Bills in the SECONDARY MARKET from the Primary Dealer, who banks here.
   * The bank pays by crediting the dealer's deposit: new money, no reserves involved.
   * That grows the balance sheet, so the leverage ratio applies.
   */
  bankBuyTBillFromDealer(): void {
    this.lockConstraint();
    if (this.primaryDealer().tBills === 0) {
      this.logTransaction(`Primary Dealer has no T-Bills to sell.`);
      return;
    }
    const projectedRatio = this.leverageRatioAfterExpanding(TBILL_VALUE);
    if (projectedRatio < this.minCapitalRatio()) {
      this.logTransaction(
        `Bank T-Bill purchase denied — leverage ratio too low ` +
        `(projected ${projectedRatio.toFixed(1)}% < min ${this.minCapitalRatio()}%).`
      );
      return;
    }
    this.bank.update(b => ({
      ...b,
      tBills: b.tBills + 1,
      depositLiabilities: b.depositLiabilities + TBILL_VALUE,
    }));
    this.primaryDealer.update(d => ({
      tBills: d.tBills - 1,
      deposits: d.deposits + TBILL_VALUE,
    }));
    this.logTransaction(
      `Bank bought T-Bill from Primary Dealer (secondary market) $${TBILL_VALUE} by crediting ` +
      `the dealer's deposit. NEW money created; reserves unchanged.`
    );
  }

  bankSellTBillToDealer(): void {
    this.lockConstraint();
    if (this.bank().tBills === 0) {
      this.logTransaction(`Bank has no T-Bills to sell.`);
      return;
    }
    if (this.primaryDealer().deposits < TBILL_VALUE) {
      this.logTransaction(`Primary Dealer has insufficient funds.`);
      return;
    }
    this.bank.update(b => ({
      ...b,
      tBills: b.tBills - 1,
      depositLiabilities: b.depositLiabilities - TBILL_VALUE,
    }));
    this.primaryDealer.update(d => ({
      tBills: d.tBills + 1,
      deposits: d.deposits - TBILL_VALUE,
    }));
    this.logTransaction(
      `Bank sold T-Bill to Primary Dealer (secondary market). The dealer paid from its deposit: ` +
      `money destroyed; reserves unchanged.`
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
    if (this.treasury().tBillsInventory === 0) {
      this.logTransaction(`No T-Bills available at auction. Treasury must create one first.`);
      return;
    }
    if (this.primaryDealer().deposits < TBILL_VALUE) {
      this.logTransaction(`Primary Dealer has insufficient funds for auction.`);
      return;
    }
    if (this.bank().reserveBalance < TBILL_VALUE) {
      this.logTransaction(`Auction purchase failed — the bank has insufficient reserves to settle it.`);
      return;
    }
    this.primaryDealer.update(d => ({
      tBills: d.tBills + 1,
      deposits: d.deposits - TBILL_VALUE,
    }));
    this.moveDepositsAndReserves(-TBILL_VALUE);
    this.treasury.update(t => ({
      tBillsInventory: t.tBillsInventory - 1,
      tBillsOutstanding: t.tBillsOutstanding + 1,
      tga: t.tga + TBILL_VALUE,
    }));
    this.logTransaction(
      `Primary Dealer bought T-Bill at Treasury auction $${TBILL_VALUE}. ` +
      `Reserves moved from the bank → TGA. System reserves decreased.`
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
    if (this.primaryDealer().tBills === 0) {
      this.logTransaction(`Primary Dealer has no T-Bills to sell to the Fed.`);
      return;
    }
    this.primaryDealer.update(d => ({
      tBills: d.tBills - 1,
      deposits: d.deposits + TBILL_VALUE,
    }));
    this.moveDepositsAndReserves(TBILL_VALUE);
    this.fed.update(f => ({ ...f, tBillAssets: f.tBillAssets + 1 }));
    this.logTransaction(
      `Fed bought T-Bill from Primary Dealer (OMO) $${TBILL_VALUE}. ` +
      `$${TBILL_VALUE} in NEW reserves and a new dealer deposit created. Fed balance sheet EXPANDED.`
    );
  }

  /** Fed sells T-Bills to Primary Dealer. Reserves and the dealer's deposit are destroyed. */
  fedSellTBillToDealer(): void {
    this.lockConstraint();
    if (this.fed().tBillAssets === 0) {
      this.logTransaction(`Fed has no T-Bills to sell (SOMA empty).`);
      return;
    }
    if (this.primaryDealer().deposits < TBILL_VALUE) {
      this.logTransaction(`Primary Dealer has insufficient funds to buy from Fed.`);
      return;
    }
    if (this.bank().reserveBalance < TBILL_VALUE) {
      this.logTransaction(`Fed sale failed — the bank has insufficient reserves to settle it.`);
      return;
    }
    this.fed.update(f => ({ ...f, tBillAssets: f.tBillAssets - 1 }));
    this.primaryDealer.update(d => ({
      tBills: d.tBills + 1,
      deposits: d.deposits - TBILL_VALUE,
    }));
    this.moveDepositsAndReserves(-TBILL_VALUE);
    this.logTransaction(
      `Fed sold T-Bill to Primary Dealer (OMO) $${TBILL_VALUE}. ` +
      `$${TBILL_VALUE} in reserves and dealer deposit DESTROYED. Fed balance sheet CONTRACTED.`
    );
  }

  // ── Treasury operations ────────────────────────────────────────────────────

  createTBill(): void {
    this.lockConstraint();
    this.treasury.update(t => ({ ...t, tBillsInventory: t.tBillsInventory + 1 }));
    this.logTransaction(
      `US Treasury created a new T-Bill (not yet sold, so not yet part of the national debt).`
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
    this.treasury.update(t => ({ ...t, tga: t.tga - GOVERNMENT_PAYMENT }));
    this.changeDepositOf(recipient, GOVERNMENT_PAYMENT);
    this.moveDepositsAndReserves(GOVERNMENT_PAYMENT);
    this.logTransaction(
      `Treasury spent $${GOVERNMENT_PAYMENT} from TGA → ${partyName(recipient)} received a deposit. ` +
      `Reserves injected into banking system (fiscal spending = reserve injection).`
    );
  }

  billsHeldBy(holder: TBillHolder): number {
    if (holder === 'bank') return this.bank().tBills;
    if (holder === 'dealer') return this.primaryDealer().tBills;
    if (holder === 'fed') return this.fed().tBillAssets;
    return this.customers().find(c => c.id === holder)!.tBills;
  }

  /**
   * A T-Bill reaches maturity and the Treasury repays its holder from the TGA. Holders cannot
   * redeem early. As months pass, bills are rolled over; this repays one by hand instead.
   */
  matureTBill(holder: TBillHolder): void {
    this.lockConstraint();
    const name =
      holder === 'bank' ? 'the bank' :
      holder === 'dealer' ? 'the Primary Dealer' :
      holder === 'fed' ? 'the Fed' :
      `Customer ${holder}`;
    if (this.billsHeldBy(holder) === 0) {
      this.logTransaction(`No T-Bill to mature: ${name} holds none.`);
      return;
    }
    if (this.treasury().tga < TBILL_VALUE) {
      this.logTransaction(
        `T-Bill held by ${name} not repaid — TGA insufficient. The Treasury must sell new T-Bills ` +
        `or collect taxes first.`
      );
      return;
    }

    let effect: string;
    if (holder === 'fed') {
      this.fed.update(f => ({ ...f, tBillAssets: f.tBillAssets - 1 }));
      effect = `The Fed's balance sheet shrank; the money that left the TGA is gone.`;
    } else if (holder === 'bank') {
      this.bank.update(b => ({
        ...b,
        tBills: b.tBills - 1,
        reserveBalance: b.reserveBalance + TBILL_VALUE,
      }));
      effect = `Reserves returned to the bank; no deposit changed.`;
    } else {
      if (holder === 'dealer') {
        this.primaryDealer.update(d => ({
          tBills: d.tBills - 1,
          deposits: d.deposits + TBILL_VALUE,
        }));
      } else {
        this.updateCustomer(holder, c => ({
          ...c,
          tBills: c.tBills - 1,
          deposits: c.deposits + TBILL_VALUE,
        }));
      }
      this.moveDepositsAndReserves(TBILL_VALUE);
      effect = `The holder's deposit and the bank's reserves rose.`;
    }
    this.treasury.update(t => ({
      ...t,
      tga: t.tga - TBILL_VALUE,
      tBillsOutstanding: t.tBillsOutstanding - 1,
    }));
    this.logTransaction(
      `A $${TBILL_VALUE} T-Bill held by ${name} matured and was repaid from the TGA. ${effect} ` +
      `National debt fell.`
    );
  }
}
