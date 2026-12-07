import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { SimulationService, bankName } from '../../services/simulation.service';
import {
  MONTHS_TO_FORECLOSURE,
  MORTGAGE_RATE,
  TBILL_VALUE,
  otherBank,
} from '../../simulation/engine';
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
  protected readonly monthsToForeclosure = MONTHS_TO_FORECLOSURE;

  protected readonly customer = computed(
    () => this.sim.customers().find((c) => c.id === this.customerId())!,
  );

  protected readonly bank = computed(() => bankName(this.customer().bank));
  protected readonly otherBankName = computed(() => bankName(otherBank(this.customer().bank)));
  protected readonly sold = computed(() => formatValue(this.customer().loanSold, 'money'));

  /** What the customer's money and T-bills come to. Homes have no price in this model. */
  protected readonly totalAssets = computed(() => {
    const { deposits, cash, tBills } = this.customer();
    return deposits + cash + tBills * TBILL_VALUE;
  });

  protected readonly homes = computed(() => {
    const count = this.customer().properties;
    if (count === 0) return '';
    return `+ ${count} ${count === 1 ? 'home' : 'homes'}`;
  });

  /** The cost of next month's loan payment, as text. */
  protected readonly payment = computed(() =>
    formatValue(this.sim.loanPayment(this.customerId()).total, 'money'),
  );
}
