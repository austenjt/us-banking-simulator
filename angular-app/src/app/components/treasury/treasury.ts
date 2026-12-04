import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { SimulationService } from '../../services/simulation.service';
import { ActionButton } from '../../ui/action-button';
import { DataRow } from '../../ui/data-row';
import { LedgerPanel } from '../../ui/ledger-panel';

@Component({
  selector: 'app-treasury',
  imports: [ActionButton, DataRow, LedgerPanel],
  templateUrl: './treasury.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['../../ui/panel.css', './treasury.css'],
})
export class Treasury {
  protected sim = inject(SimulationService);
}
