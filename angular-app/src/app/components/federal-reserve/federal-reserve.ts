import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { SimulationService } from '../../services/simulation.service';
import { ActionButton } from '../../ui/action-button';
import { DataRow } from '../../ui/data-row';
import { LedgerPanel } from '../../ui/ledger-panel';
import { PolicyCard } from '../../ui/policy-card';

@Component({
  selector: 'app-federal-reserve',
  imports: [ActionButton, DataRow, LedgerPanel, PolicyCard],
  templateUrl: './federal-reserve.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['../../ui/panel.css', './federal-reserve.css'],
})
export class FederalReserve {
  protected sim = inject(SimulationService);

  onRateChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = parseFloat(input.value);
    if (value >= 0 && value <= 100) {
      this.sim.setIorb(value);
    } else {
      alert('Please enter a number between 0 and 100.');
      input.value = this.sim.fed().iorb.toFixed(2);
    }
  }
}
