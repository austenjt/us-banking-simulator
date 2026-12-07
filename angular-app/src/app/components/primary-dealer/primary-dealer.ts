import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { SimulationService, bankName } from '../../services/simulation.service';
import { TBILL_VALUE } from '../../simulation/engine';
import { ActionButton } from '../../ui/action-button';
import { DataRow } from '../../ui/data-row';
import { LedgerPanel } from '../../ui/ledger-panel';

@Component({
  selector: 'app-primary-dealer',
  imports: [ActionButton, DataRow, LedgerPanel],
  templateUrl: './primary-dealer.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['../../ui/panel.css', './primary-dealer.css'],
})
export class PrimaryDealer {
  protected sim = inject(SimulationService);
  protected readonly bank = computed(() => bankName(this.sim.primaryDealer().bank));
  protected readonly totalAssets = computed(() => {
    const { tBills, deposits } = this.sim.primaryDealer();
    return tBills * TBILL_VALUE + deposits;
  });
}
