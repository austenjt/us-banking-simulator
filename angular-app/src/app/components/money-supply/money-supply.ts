import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { SimulationService } from '../../services/simulation.service';
import { DataRow } from '../../ui/data-row';
import { LedgerPanel } from '../../ui/ledger-panel';

@Component({
  selector: 'app-money-supply',
  imports: [DataRow, LedgerPanel],
  templateUrl: './money-supply.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['../../ui/panel.css', './money-supply.css'],
})
export class MoneySupply {
  protected sim = inject(SimulationService);
  protected readonly lentOvernight = computed(() =>
    this.sim.banks().reduce((sum, bank) => sum + bank.interbankLoans, 0),
  );
}
