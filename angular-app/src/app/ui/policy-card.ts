import { Component, input } from '@angular/core';

/** A headline policy figure, such as a rate or ratio, with supporting detail. */
@Component({
  selector: 'ui-policy-card',
  template: `
    <div class="summary">
      <span>{{ label() }}</span>
      <strong>{{ figure() }}</strong>
    </div>
    <ng-content />
  `,
  styles: `
    :host {
      display: block;
      margin-bottom: var(--ui-space-4);
      padding: var(--ui-space-3);
      border-radius: 8px;
      background: var(--ui-surface-sunken);
    }

    :host(.warning) {
      background: #fbeae6;
    }

    .summary {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: var(--ui-space-2);
    }

    strong {
      font-size: var(--ui-text-lg);
      font-variant-numeric: tabular-nums;
      line-height: 1.2;
    }

    :host(.warning) strong {
      color: var(--ui-loss);
    }
  `,
  host: { '[class.warning]': 'warning()' },
})
export class PolicyCard {
  readonly label = input.required<string>();
  readonly figure = input.required<string>();
  readonly warning = input(false);
}
