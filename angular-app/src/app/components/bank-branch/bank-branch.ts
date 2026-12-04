import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { SimulationService } from '../../services/simulation.service';

@Component({
  selector: 'app-bank-branch',
  imports: [],
  templateUrl: './bank-branch.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './bank-branch.css',
})
export class BankBranch {
  protected sim = inject(SimulationService);
  protected Math = Math;
}
