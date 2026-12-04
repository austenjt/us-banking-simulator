import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { SimulationService, bankName } from '../../services/simulation.service';
import { ActionButton } from '../../ui/action-button';
import { DataRow } from '../../ui/data-row';
import { LedgerPanel } from '../../ui/ledger-panel';

@Component({
  selector: 'app-business',
  imports: [ActionButton, DataRow, LedgerPanel],
  templateUrl: './business.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['../../ui/panel.css', './business.css'],
})
export class Business {
  protected sim = inject(SimulationService);
  protected readonly bank = computed(() => bankName(this.sim.business().bank));
}
