import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { SimulationService } from '../../services/simulation.service';

@Component({
  selector: 'app-primary-dealer',
  imports: [],
  templateUrl: './primary-dealer.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './primary-dealer.css',
})
export class PrimaryDealer {
  protected sim = inject(SimulationService);
}
