import { Injectable, computed, signal } from '@angular/core';
import {
  BankState,
  BusinessState,
  CustomerState,
  FedState,
  LogEntry,
  PrimaryDealerState,
  TreasuryState,
} from '../models/simulation.models';

const TBILL_VALUE = 1000;
const DEFAULT_MIN_CAPITAL_RATIO = 8;

// ── Opening balance sheets ───────────────────────────────────────────────────
// Every opening dollar of reserves is matched by a Fed asset: the Fed holds
// $80,000 of T-Bills, which is also the opening national debt.

const openingFed = (): FedState => ({
  tBillAssets: 80,
  discountWindowLoans: 0,
  deferredAsset: 0,
  iorb: 3.9,
});

// Bank starts with lots of excess reserves (reflects post-QE reality).
// depositLiabilities = customers (5000 + 3000) + business (10000) + dealer (20000).
// Equity = reserveBalance - depositLiabilities = 80000 - 38000 = $42,000.
const openingBank = (): BankState => ({
  reserveBalance: 80000,
  loanAssets: 0,
  tBills: 0,
  depositLiabilities: 38000,
  discountWindowDebt: 0,
});

const openingCustomers = (): CustomerState[] => [
  { id: 1, deposits: 5000, cash: 0, loanLiabilities: 0, properties: 0, tBills: 0 },
  { id: 2, deposits: 3000, cash: 0, loanLiabilities: 0, properties: 0, tBills: 0 },
];

const openingBusiness = (): BusinessState => ({ deposits: 10000 });

const openingTreasury = (): TreasuryState => ({
  tBillsOutstanding: 80,
  tBillsInventory: 0,
  tga: 0,
});

// Primary dealers are not banks: their money is a deposit at a bank.
const openingPrimaryDealer = (): PrimaryDealerState => ({ tBills: 0, deposits: 20000 });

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

  // ── Derived / computed ─────────────────────────────────────────────────────

  /** Total reserve balances the Fed owes to the banking system (its liability). */
  readonly fedReserveBalances = computed(() => this.bank().reserveBalance);

  readonly bankEquity = computed(() => {
    const b = this.bank();
    return (
      b.reserveBalance +
      b.loanAssets +
      b.tBills * TBILL_VALUE -
      b.depositLiabilities -
      b.discountWindowDebt
    );
  });

  readonly bankTotalAssets = computed(() => {
    const b = this.bank();
    return b.reserveBalance + b.loanAssets + b.tBills * TBILL_VALUE;
  });

  /** The bank's leverage ratio: equity as a share of total assets, in percent. */
  readonly bankCapitalRatio = computed(() => {
    const assets = this.bankTotalAssets();
    if (assets === 0) return 100;
    return (this.bankEquity() / assets) * 100;
  });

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
  }

  private lockConstraint(): void {
    if (!this.constraintLocked()) this.constraintLocked.set(true);
  }

  private logTransaction(message: string): void {
    this.log.update(entries => [
      ...entries,
      { time: new Date().toLocaleTimeString(), message },
    ]);
  }

  private updateCustomer(id: number, updater: (c: CustomerState) => CustomerState): void {
    this.customers.update(cs => cs.map(c => (c.id === id ? updater(c) : c)));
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

  // ── Interest on reserves ───────────────────────────────────────────────────

  /**
   * Fed pays the bank one year of interest on its reserves, in whole dollars.
   * No Fed income is modelled, so the cost is booked as a deferred asset.
   */
  payInterestOnReserves(): void {
    this.lockConstraint();
    const rate = this.fed().iorb;
    const interest = Math.round((this.bank().reserveBalance * rate) / 100);
    if (interest <= 0) {
      this.logTransaction(`No interest on reserves to pay at ${rate.toFixed(2)}%.`);
      return;
    }
    this.bank.update(b => ({ ...b, reserveBalance: b.reserveBalance + interest }));
    this.fed.update(f => ({ ...f, deferredAsset: f.deferredAsset + interest }));
    this.logTransaction(
      `Fed paid the bank $${interest} interest on reserves (one year at ${rate.toFixed(2)}%). ` +
      `NEW reserves created; bank equity rose. The Fed booked the cost as a deferred asset.`
    );
  }

  // ── Customer operations ────────────────────────────────────────────────────

  /** The business pays wages from its deposit. Money changes hands; none is created. */
  depositPaycheck(customerId: number): void {
    this.lockConstraint();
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

  customerSellTBill(customerId: number): void {
    this.lockConstraint();
    const customer = this.customers().find(c => c.id === customerId)!;
    if (customer.tBills > 0 && this.treasury().tga >= TBILL_VALUE) {
      this.updateCustomer(customerId, c => ({
        ...c,
        tBills: c.tBills - 1,
        deposits: c.deposits + TBILL_VALUE,
      }));
      // Redemption: TGA funds flow back into banking system as reserves.
      this.moveDepositsAndReserves(TBILL_VALUE);
      this.treasury.update(t => ({
        ...t,
        tga: t.tga - TBILL_VALUE,
        tBillsOutstanding: t.tBillsOutstanding - 1,
      }));
      this.logTransaction(
        `Customer ${customerId} redeemed T-Bill $${TBILL_VALUE}. TGA funded redemption; reserves restored.`
      );
    } else if (customer.tBills === 0) {
      this.logTransaction(`Customer ${customerId} has no T-Bills to redeem.`);
    } else {
      this.logTransaction(`Customer ${customerId} redemption denied — TGA insufficient.`);
    }
  }

  // ── Bank operations ────────────────────────────────────────────────────────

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
   * Customer 1 receives the payment as a concrete example.
   */
  treasurySpend(): void {
    this.lockConstraint();
    if (this.treasury().tga < TBILL_VALUE) {
      this.logTransaction(`Treasury spending denied — TGA balance insufficient.`);
      return;
    }
    this.treasury.update(t => ({ ...t, tga: t.tga - TBILL_VALUE }));
    this.updateCustomer(1, c => ({ ...c, deposits: c.deposits + TBILL_VALUE }));
    this.moveDepositsAndReserves(TBILL_VALUE);
    this.logTransaction(
      `Treasury spent $${TBILL_VALUE} from TGA → Customer 1 received $${TBILL_VALUE} deposit. ` +
      `Reserves injected into banking system (fiscal spending = reserve injection).`
    );
  }
}
