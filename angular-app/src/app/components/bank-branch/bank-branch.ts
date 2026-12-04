import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { BankId } from '../../models/simulation.models';
import { LOAN_SALE, SimulationService, bankName } from '../../services/simulation.service';
import { TBILL_VALUE, otherBank } from '../../simulation/engine';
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
  protected readonly ratio = computed(() => this.sim.bankCapitalRatio(this.bankId()));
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

  /** Cut, not rounded, so that a ratio just short of the minimum never reads as meeting it. */
  protected readonly ratioText = computed(
    () => (Math.floor(this.ratio() * 10 + 1e-6) / 10).toFixed(1) + '%',
  );

  protected readonly belowMinimum = computed(() => this.ratio() < this.sim.minCapitalRatio());

  /** Where a leverage ratio falls along a gauge that runs from 0% to 25%, in percent of it. */
  protected gaugePosition(ratio: number): number {
    return Math.min(Math.max(ratio / 25, 0), 1) * 100;
  }
}
