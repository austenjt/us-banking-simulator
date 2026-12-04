import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { SimulationService } from '../../services/simulation.service';
import { ActionButton } from '../../ui/action-button';
import { DataRow } from '../../ui/data-row';
import { LedgerPanel } from '../../ui/ledger-panel';

@Component({
  selector: 'app-customer',
  imports: [ActionButton, DataRow, LedgerPanel],
  templateUrl: './customer.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['../../ui/panel.css', './customer.css'],
})
export class Customer {
  readonly customerId = input.required<number>();
  protected sim = inject(SimulationService);

  protected readonly customer = computed(
    () => this.sim.customers().find((c) => c.id === this.customerId())!,
  );
}
