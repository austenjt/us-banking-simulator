import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { SimulationService } from '../../services/simulation.service';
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
}
