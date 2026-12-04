import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { SimulationService } from '../../services/simulation.service';

@Component({
  selector: 'app-treasury',
  imports: [],
  templateUrl: './treasury.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './treasury.css',
})
export class Treasury {
  protected sim = inject(SimulationService);
}
