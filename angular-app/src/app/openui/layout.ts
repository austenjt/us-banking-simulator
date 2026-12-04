import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RenderNode, injectOpenUiContext } from '@openuidev/angular-lang';
import { LineMarks } from '../ui/line-marks';
import { OpenUiAdapter } from './panels';

/**
 * The time panel above a grid of panels, with the transaction ledger kept in view underneath.
 * During a walkthrough its dock takes that place and the controls above are locked.
 */
@Component({
  selector: 'app-openui-dashboard',
  imports: [RenderNode],
  template: `
    <fieldset [disabled]="marks.touring()">
      <div class="timeline" [hidden]="marks.touring() && !marks.timeShown()">
        <openui-render-node
          [value]="props?.timeline"
          [library]="context.library"
          [context]="context"
        />
      </div>
      <div class="grid">
        <openui-render-node
          [value]="props?.panels"
          [library]="context.library"
          [context]="context"
        />
      </div>
    </fieldset>
    <div class="ledger" [class.in-flow]="marks.touring()">
      <openui-render-node [value]="props?.ledger" [library]="context.library" [context]="context" />
    </div>
    <div class="guide">
      <openui-render-node [value]="props?.guide" [library]="context.library" [context]="context" />
    </div>
  `,
  styles: `
    /* Only there to lock every control at once. */
    fieldset {
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }

    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(var(--ui-column-min), 1fr));
      align-items: start;
      gap: var(--ui-space-3);
    }

    /* One row of columns; the window scrolls sideways when they do not fit. */
    @media (min-width: 700px) {
      .grid {
        position: relative;
        grid-auto-flow: column;
        grid-auto-columns: minmax(var(--ui-column-min), 1fr);
        grid-template-columns: none;
      }

      /* Keeps a margin after the last column when scrolled all the way right. */
      .grid::after {
        content: '';
        position: absolute;
        left: 100%;
        width: var(--ui-space-3);
        height: 1px;
      }
    }

    /* These stay within the window while the columns scroll sideways. */
    .timeline,
    .ledger,
    .guide {
      position: sticky;
      left: var(--ui-space-3);
      width: min(100%, 100cqw);
    }

    .timeline {
      margin-bottom: var(--ui-space-3);
    }

    .ledger {
      margin-top: var(--ui-space-3);
    }

    .guide {
      bottom: 0;
      z-index: 2;
    }

    @media (min-width: 700px) and (min-height: 600px) {
      .ledger {
        position: sticky;
        bottom: 0;
        z-index: 1;
        box-shadow: 0 -8px 16px rgb(23 37 31 / 12%);
      }

      .ledger.in-flow {
        bottom: auto;
        box-shadow: none;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class Dashboard extends OpenUiAdapter<{
  timeline: unknown;
  panels: unknown;
  ledger: unknown;
  guide: unknown;
}> {
  protected readonly context = injectOpenUiContext();
  protected readonly marks = inject(LineMarks);
}

/** Panels that share one grid column. */
@Component({
  selector: 'app-openui-stack',
  imports: [RenderNode],
  template: `
    <div class="stack">
      <openui-render-node [value]="props?.panels" [library]="context.library" [context]="context" />
    </div>
  `,
  styles: `
    .stack {
      display: flex;
      flex-direction: column;
      gap: var(--ui-space-3);
    }
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class Stack extends OpenUiAdapter<{ panels: unknown }> {
  protected readonly context = injectOpenUiContext();
}
