import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { SimulationService, bankName } from '../../services/simulation.service';
import { MONTHS_TO_FORECLOSURE } from '../../simulation/engine';
import { ActionButton } from '../../ui/action-button';
import { DataRow } from '../../ui/data-row';
import { formatValue } from '../../ui/format';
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
  protected readonly monthsToDefault = MONTHS_TO_FORECLOSURE;

  /** The cost of next month's loan payment, as text. */
  protected readonly payment = computed(() =>
    formatValue(this.sim.businessPayment().total, 'money'),
  );
}
