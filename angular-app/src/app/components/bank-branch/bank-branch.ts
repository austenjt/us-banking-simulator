import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { BankId } from '../../models/simulation.models';
import { LOAN_SALE, SimulationService, bankName } from '../../services/simulation.service';
import {
  AssetClass,
  CONSERVATION_BUFFER,
  LEVERAGE_FLOOR,
  RISK_WEIGHTS,
  TBILL_VALUE,
  otherBank,
  unmetRequirement,
} from '../../simulation/engine';
import { ActionButton } from '../../ui/action-button';
import { DataRow } from '../../ui/data-row';
import { formatValue } from '../../ui/format';
import { LedgerPanel } from '../../ui/ledger-panel';
import { PolicyCard } from '../../ui/policy-card';

@Component({
  selector: 'app-bank-branch',
  imports: [ActionButton, DataRow, LedgerPanel, PolicyCard],
  templateUrl: './bank-branch.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['../../ui/panel.css', './bank-branch.css'],
})
export class BankBranch {
  readonly bankId = input.required<BankId>();
  protected sim = inject(SimulationService);

  protected readonly loanSale = formatValue(LOAN_SALE, 'money');

  protected readonly bank = computed(() => this.sim.bank(this.bankId()));
  protected readonly name = computed(() => bankName(this.bankId()));
  protected readonly other = computed(() => bankName(otherBank(this.bankId())));
  protected readonly equity = computed(() => this.sim.bankEquity(this.bankId()));
  protected readonly totalAssets = computed(() => this.sim.bankTotalAssets(this.bankId()));
  protected readonly year = computed(() => this.sim.lastYear().byBank[this.bankId()]);
  protected readonly tBillValue = computed(() => this.bank().tBills * TBILL_VALUE);

  /** Whose deposits this bank holds, as a list in words. */
  protected readonly depositors = computed(() => {
    const id = this.bankId();
    const names = this.sim
      .customers()
      .filter((c) => c.bank === id)
      .map((c) => `Customer ${c.id}`);
    if (this.sim.business().bank === id) names.push('the business');
    if (this.sim.primaryDealer().bank === id) names.push('the primary dealer');
    return names.join(' and ');
  });

  protected readonly liabilitiesAndEquity = computed(() => {
    const bank = this.bank();
    return bank.depositLiabilities + bank.interbankDebt + bank.discountWindowDebt + this.equity();
  });

  protected readonly buffer = CONSERVATION_BUFFER;
  protected readonly leverageFloor = LEVERAGE_FLOOR;

  protected readonly weighted = computed(() => this.sim.capitalRegime() === 'riskWeighted');
  protected readonly ratios = computed(() => this.sim.capitalRatios(this.bankId()));
  /** The ratio the capital rule is named for. */
  protected readonly ratio = computed(() =>
    this.weighted() ? this.ratios().total : this.ratios().leverage,
  );
  protected readonly ratioText = computed(() => cut(this.ratio()));
  protected readonly leverageText = computed(() => cut(this.ratios().leverage));
  protected readonly totalText = computed(() => cut(this.ratios().total));

  /** What keeps the bank from lending, if anything. */
  protected readonly cannotLend = computed(() =>
    unmetRequirement(this.ratios(), this.sim.capitalRule()),
  );
  protected readonly cannotPayOut = computed(() =>
    unmetRequirement(this.ratios(), this.sim.capitalRule(), true),
  );

  protected readonly riskRows = computed(() => {
    const assets = this.sim.riskAssets(this.bankId());
    const weighted = (...classes: AssetClass[]) =>
      assets.filter((a) => classes.includes(a.asset)).reduce((sum, a) => sum + a.weighted, 0);
    const row = (name: string, ...classes: AssetClass[]) => ({
      label: `${name}, at ${RISK_WEIGHTS[classes[0]]}%`,
      value: weighted(...classes),
    });
    return [
      row('Reserves and T-bills', 'reserves', 'tBills'),
      row('Overnight loans', 'overnightLoans'),
      row('Mortgages', 'mortgages'),
      row('Mortgages past due', 'pastDueMortgages'),
      row('Business loans', 'businessLoans'),
      row('Business loans past due', 'pastDueBusinessLoans'),
      row('Foreclosed property', 'property'),
    ];
  });
  protected readonly riskTotal = computed(() => this.sim.riskWeightedAssets(this.bankId()));

  /** Where a ratio falls along its gauge, in percent of the gauge. */
  protected gaugePosition(ratio: number): number {
    const end = this.weighted() ? 40 : 25;
    return Math.min(Math.max(ratio / end, 0), 1) * 100;
  }
}

/** Cut, not rounded, so that a ratio just short of the minimum never reads as meeting it. */
function cut(ratio: number): string {
  if (!Number.isFinite(ratio)) return ratio > 0 ? '∞' : '−∞';
  return (Math.floor(ratio * 10 + 1e-6) / 10).toFixed(1) + '%';
}
