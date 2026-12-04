import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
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

  /** Everything paid out that taxes and the Fed did not cover. Negative is a surplus. */
  protected readonly deficit = computed(() => {
    const year = this.sim.lastYear();
    const paid = year.governmentSpending + year.billInterest + year.insurancePaid;
    return paid - year.taxes - year.remitted;
  });

  protected readonly holders: { id: TBillHolder; label: string }[] = [
    { id: 1, label: "Customer 1's" },
    { id: 2, label: "Customer 2's" },
    { id: 'A', label: "Bank A's" },
    { id: 'B', label: "Bank B's" },
    { id: 'dealer', label: "Dealer's" },
    { id: 'fed', label: "Fed's" },
  ];
}
