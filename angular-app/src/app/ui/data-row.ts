import { Component, computed, input, linkedSignal } from '@angular/core';
import { ValueFormat, formatValue } from './format';

/** One line of a balance sheet. When its value changes, it briefly shows by how much. */
@Component({
  selector: 'ui-data-row',
  template: `
    <span class="label">{{ label() }}</span>
    <span class="figures">
      @for (change of changes(); track change.id) {
        <span class="delta" [class.loss]="change.amount < 0">{{ change.text }}</span>
      }
      <span class="amount">{{ text() }}</span>
    </span>
  `,
  styles: `
    :host {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: var(--ui-space-2);
      padding: var(--ui-space-1) 0;
    }

    :host(.total) {
      border-top: 1px solid var(--ui-text);
      font-weight: 700;
    }

    .label {
      color: var(--ui-text-muted);
      font-size: var(--ui-text-sm);
    }

    :host(.total) .label {
      color: var(--ui-text);
    }

    .figures {
      display: flex;
      align-items: baseline;
      gap: var(--ui-space-2);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    .amount {
      font-weight: 600;
    }

    :host(.total) .amount {
      font-weight: 700;
    }

    .delta {
      color: var(--ui-gain);
      font-size: var(--ui-text-sm);
      animation: fade 1s ease 5s forwards;
    }

    .delta.loss {
      color: var(--ui-loss);
    }

    @keyframes fade {
      to {
        opacity: 0;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .delta {
        animation: none;
      }
    }
  `,
  host: { '[class.total]': 'total()' },
})
export class DataRow {
  readonly label = input.required<string>();
  readonly value = input.required<number>();
  readonly format = input<ValueFormat>('money');
  readonly total = input(false);

  protected readonly text = computed(() => formatValue(this.value(), this.format()));

  private readonly difference = linkedSignal<number, number>({
    source: this.value,
    computation: (value, previous) => (previous ? value - previous.source : 0),
  });

  private changeCount = 0;

  /** A new id per change, so that the fade restarts even for equal amounts. */
  protected readonly changes = computed(() => {
    const amount = this.difference();
    if (amount === 0) return [];
    const sign = amount > 0 ? '+' : '−';
    const text = sign + formatValue(Math.abs(amount), this.format());
    return [{ id: ++this.changeCount, amount, text }];
  });
}
