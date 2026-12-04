import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { SimulationService } from '../../services/simulation.service';
import { ActionButton } from '../../ui/action-button';
import { DataRow } from '../../ui/data-row';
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
  protected sim = inject(SimulationService);

  /** T-bills at face value: whatever total assets holds beyond everything else. */
  protected readonly tBillValue = computed(() => {
    const bank = this.sim.bank();
    return (
      this.sim.bankTotalAssets() - bank.reserveBalance - bank.loanAssets - bank.foreclosedProperty
    );
  });

  protected readonly liabilitiesAndEquity = computed(() => {
    const bank = this.sim.bank();
    return bank.depositLiabilities + bank.discountWindowDebt + this.sim.bankEquity();
  });

  protected readonly belowMinimum = computed(
    () => this.sim.bankCapitalRatio() < this.sim.minCapitalRatio(),
  );

  /** Where a leverage ratio falls along a gauge that runs from 0% to 25%, in percent of it. */
  protected gaugePosition(ratio: number): number {
    return Math.min(Math.max(ratio / 25, 0), 1) * 100;
  }
}
