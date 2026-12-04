import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TBillHolder } from '../../models/simulation.models';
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

  protected readonly holders: { id: TBillHolder; label: string }[] = [
    { id: 1, label: "Customer 1's" },
    { id: 2, label: "Customer 2's" },
    { id: 'bank', label: "Bank's" },
    { id: 'dealer', label: "Dealer's" },
    { id: 'fed', label: "Fed's" },
  ];
}
