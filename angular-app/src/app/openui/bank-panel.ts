import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { BankBranch } from '../components/bank-branch/bank-branch';

/**
 * OpenUI adapter for the bank panel. The renderer sets these three inputs on every
 * component it creates; the panel itself reads live state from SimulationService.
 */
@Component({
  selector: 'app-openui-bank-panel',
  imports: [BankBranch],
  template: '<app-bank-branch />',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class BankPanel {
  @Input() props: object | null = null;
  @Input() renderNode: ((value: unknown) => unknown) | null = null;
  @Input() statementId: string | undefined = undefined;
}
