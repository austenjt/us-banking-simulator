import { Component, input, output } from '@angular/core';

@Component({
  selector: 'ui-action-button',
  template: `
    <button
      type="button"
      class="action"
      [disabled]="disabled()"
      [attr.title]="hint() || null"
      (click)="pressed.emit()"
    >
      {{ label() }}
    </button>
  `,
  styles: `
    :host {
      display: flex;
    }

    .action {
      width: 100%;
      min-height: 34px;
      margin: 0;
      padding: var(--ui-space-1) var(--ui-space-2);
      border: 1px solid var(--entity, var(--ui-text));
      border-radius: 6px;
      background: var(--ui-surface);
      box-shadow: none;
      color: var(--entity, var(--ui-text));
      font-family: var(--ui-font);
      font-size: var(--ui-text-sm);
      font-weight: 600;
      letter-spacing: 0;
    }

    .action:hover:not(:disabled) {
      background: var(--entity, var(--ui-text));
      box-shadow: none;
      color: var(--ui-surface);
      transform: none;
    }

    .action:focus-visible {
      outline: 3px solid var(--gold-500);
      outline-offset: 2px;
    }

    .action:disabled {
      border-color: var(--ui-rule);
      background: var(--ui-surface-sunken);
      color: var(--ui-text-muted);
      cursor: not-allowed;
    }
  `,
})
export class ActionButton {
  readonly label = input.required<string>();
  readonly disabled = input(false);
  readonly hint = input('');
  readonly pressed = output<void>();
}
