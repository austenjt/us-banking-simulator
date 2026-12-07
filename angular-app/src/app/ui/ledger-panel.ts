import { Component, computed, contentChildren, inject, input, signal } from '@angular/core';
import { DataRow } from './data-row';
import { ValueFormat, formatValue } from './format';
import { LineMarks } from './line-marks';
import { passingChange } from './passing-change';

let panels = 0;

/**
 * One side of a balance sheet: a heading over its data rows. Given a total, the section starts
 * closed and its heading shows that figure; opening it shows the rows instead. A walkthrough
 * opens whatever it points into.
 */
@Component({
  selector: 'ui-ledger-panel',
  template: `
    <h4>
      @if (collapsible()) {
        <button
          type="button"
          [attr.aria-expanded]="open()"
          [attr.aria-controls]="rowsId"
          (click)="toggle()"
        >
          <span class="title">
            <span class="chevron" aria-hidden="true"></span>
            {{ heading() }}
          </span>
          @if (!open()) {
            <span class="figures">
              @if (note()) {
                <span class="note">{{ note() }}</span>
              }
              @if (!marks.touring()) {
                @for (change of changes(); track change.id) {
                  <span class="delta" [class.loss]="change.amount < 0">{{ change.text }}</span>
                }
              }
              <span class="amount">{{ text() }}</span>
            </span>
          }
        </button>
      } @else {
        {{ heading() }}
      }
    </h4>
    <div class="rows" [id]="rowsId" [hidden]="!open()">
      <ng-content />
    </div>
  `,
  styles: `
    :host {
      display: block;
      margin-bottom: var(--ui-space-4);
    }

    :host(.closed) {
      margin-bottom: var(--ui-space-2);
    }

    h4 {
      margin: 0 0 var(--ui-space-1);
      padding-bottom: var(--ui-space-1);
      border-bottom: 2px solid var(--entity, var(--ui-text));
      color: var(--entity, var(--ui-text));
      font-size: var(--ui-text-md);
      font-weight: 700;
    }

    button {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0 var(--ui-space-2);
      width: 100%;
      padding: var(--ui-space-1) 0 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }

    button:disabled {
      cursor: default;
    }

    button:focus-visible {
      outline: 2px solid var(--entity, var(--ui-text));
      outline-offset: 2px;
    }

    /* Long headings wrap beside their chevron, not below it. */
    .title {
      padding-left: 1em;
      text-indent: -1em;
    }

    .chevron {
      display: inline-block;
      width: 0.45em;
      height: 0.45em;
      margin-right: 0.55em;
      border: solid currentColor;
      border-width: 2px 2px 0 0;
      vertical-align: 0.1em;
      text-indent: 0;
      transform: rotate(45deg);
    }

    button[aria-expanded='true'] .chevron {
      transform: rotate(135deg);
    }

    .figures {
      display: flex;
      align-items: baseline;
      gap: var(--ui-space-2);
      margin-left: auto;
      color: var(--ui-text);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    .note,
    .delta {
      font-size: var(--ui-text-sm);
      font-weight: 400;
    }

    .note {
      color: var(--ui-text-muted);
    }

    .delta {
      color: var(--ui-gain);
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
  host: {
    '[class.closed]': '!open()',
  },
})
export class LedgerPanel {
  readonly heading = input.required<string>();
  /** What the section adds up to. Without it the section is always open. */
  readonly total = input<number | null>(null);
  readonly format = input<ValueFormat>('money');
  /** A few words on what the total is, where the heading does not say. */
  readonly note = input('');

  protected readonly marks = inject(LineMarks);
  protected readonly rowsId = `ledger-rows-${++panels}`;
  private readonly rows = contentChildren(DataRow, { descendants: true });
  private readonly chosen = signal(false);

  protected readonly collapsible = computed(() => this.total() !== null);
  protected readonly open = computed(
    () =>
      !this.collapsible() ||
      this.chosen() ||
      this.rows().some((row) => this.marks.marks().has(row.line())),
  );

  protected readonly text = computed(() => formatValue(this.total() ?? 0, this.format()));
  protected readonly changes = passingChange(
    computed(() => this.total() ?? 0),
    () => this.format(),
  );

  protected toggle(): void {
    this.chosen.set(!this.open());
  }
}
