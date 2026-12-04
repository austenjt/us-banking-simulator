import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { SimulationService } from '../../services/simulation.service';

@Component({
  selector: 'app-federal-reserve',
  imports: [],
  templateUrl: './federal-reserve.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './federal-reserve.css',
})
export class FederalReserve {
  protected sim = inject(SimulationService);
}
