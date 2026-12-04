import { Component, input } from '@angular/core';

/** One side of a balance sheet: a heading over its data rows. */
@Component({
  selector: 'ui-ledger-panel',
  template: `
    <h4>{{ heading() }}</h4>
    <ng-content />
  `,
  styles: `
    :host {
      display: block;
      margin-bottom: var(--ui-space-4);
    }

    h4 {
      margin: 0 0 var(--ui-space-1);
      padding-bottom: var(--ui-space-1);
      border-bottom: 2px solid var(--entity, var(--ui-text));
      color: var(--entity, var(--ui-text));
      font-size: var(--ui-text-md);
      font-weight: 700;
    }
  `,
})
export class LedgerPanel {
  readonly heading = input.required<string>();
}
