import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { MORTGAGE_RATE, SimulationService } from '../../services/simulation.service';
import { ActionButton } from '../../ui/action-button';
import { DataRow } from '../../ui/data-row';
import { formatValue } from '../../ui/format';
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

  protected readonly rate = MORTGAGE_RATE;

  protected readonly customer = computed(
    () => this.sim.customers().find((c) => c.id === this.customerId())!,
  );

  /** The cost of the next loan payment, as text. */
  protected readonly payment = computed(() =>
    formatValue(this.sim.loanPayment(this.customerId()).total, 'money'),
  );
}
