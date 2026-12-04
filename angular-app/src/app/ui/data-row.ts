import { Component, computed, inject, input, linkedSignal } from '@angular/core';
import { ValueFormat, formatValue } from './format';
import { LineMarks } from './line-marks';

/**
 * One line of a balance sheet. When its value changes, it briefly shows by how much. During a
 * tour it instead keeps the mark the tour gave it.
 */
@Component({
  selector: 'ui-data-row',
  template: `
    @if (mark(); as marked) {
      <span class="badge">{{ marked.number }}</span>
    }
    <span class="label">{{ label() }}</span>
    <span class="figures">
      @if (marks.touring()) {
        @if (mark()?.change) {
          <span class="change" [class.loss]="mark()!.loss">{{ mark()!.change }}</span>
        }
      } @else {
        @for (change of changes(); track change.id) {
          <span class="delta" [class.loss]="change.amount < 0">{{ change.text }}</span>
        }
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

    :host(.marked),
    :host(.unmoved) {
      margin: 0 -4px;
      padding-inline: 4px;
      border-radius: 4px;
      scroll-margin: 80px;
    }

    :host(.marked) {
      background: #fcf0c8;
    }

    /* The point of this mark is that the figure stayed put. */
    :host(.unmoved) {
      outline: 1px dashed var(--accent-dealer);
      outline-offset: -1px;
    }

    :host(.focused) {
      outline: 3px solid var(--accent-dealer);
      outline-offset: -1px;
    }

    .badge {
      display: inline-block;
      flex: none;
      min-width: 1.4em;
      margin-right: -4px;
      border-radius: 0.7em;
      background: var(--accent-dealer);
      color: #fff;
      font-size: 0.857em;
      font-weight: 700;
      text-align: center;
    }

    :host(.total) {
      border-top: 1px solid var(--ui-text);
      font-weight: 700;
    }

    .label {
      margin-right: auto;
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

    .delta,
    .change {
      color: var(--ui-gain);
      font-size: var(--ui-text-sm);
    }

    .change {
      font-weight: 700;
    }

    .delta {
      animation: fade 1s ease 5s forwards;
    }

    .delta.loss,
    .change.loss {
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
  host: {
    '[class.total]': 'total()',
    '[class.marked]': '!!mark()?.change',
    '[class.unmoved]': "mark()?.change === ''",
    '[class.focused]': "line() !== '' && marks.focused() === line()",
    '[attr.data-line]': 'line() || null',
  },
})
export class DataRow {
  readonly label = input.required<string>();
  readonly value = input.required<number>();
  readonly format = input<ValueFormat>('money');
  readonly total = input(false);
  /** Names the line, so that a tour can point at it. */
  readonly line = input('');

  protected readonly marks = inject(LineMarks);
  protected readonly mark = computed(() => this.marks.marks().get(this.line()));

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
