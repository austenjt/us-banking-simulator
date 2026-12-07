import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  ElementRef,
  afterRenderEffect,
  inject,
  viewChild,
} from '@angular/core';
import { WalkthroughService } from '../../services/walkthrough.service';
import { ActionButton } from '../../ui/action-button';
import { LineMarks } from '../../ui/line-marks';
import { bestScroll } from './best-scroll';

/** The walkthrough's narration, docked at the bottom of the window while it runs. */
@Component({
  selector: 'app-walkthrough',
  imports: [ActionButton],
  templateUrl: './walkthrough.html',
  styleUrls: ['../../ui/panel.css', './walkthrough.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  host: {
    '[hidden]': '!tour.active()',
    tabindex: '-1',
    role: 'region',
    'aria-label': 'Guided walkthrough',
  },
})
export class Walkthrough {
  protected readonly tour = inject(WalkthroughService);
  private readonly marks = inject(LineMarks);
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly body = viewChild<ElementRef<HTMLElement>>('body');
  private open = false;

  constructor() {
    afterRenderEffect(() => {
      const step = this.tour.step();
      if (!step) {
        this.open = false;
        return;
      }
      const body = this.body()?.nativeElement;
      if (body) body.scrollTop = 0;
      if (!this.open) this.host.nativeElement.focus({ preventScroll: true });
      this.open = true;
      // The step about time is best seen with its charts, so start at the head of that panel.
      if (this.marks.timeShown()) this.showTimePanel();
      else this.frame(step.notes.find((note) => !note.same)?.lines[0].key);
    });
  }

  /** Marks one line and brings it into view. */
  protected show(key: string): void {
    this.marks.focused.set(key);
    const row = this.row(key);
    const view = this.document.defaultView;
    if (!row || !view) return;
    const box = row.getBoundingClientRect();
    const floor = this.host.nativeElement.getBoundingClientRect().top;
    const visible =
      box.top >= 0 && box.bottom <= floor && box.left >= 0 && box.right <= view.innerWidth;
    if (!visible) row.scrollIntoView?.({ block: 'center', inline: 'nearest' });
  }

  private showTimePanel(): void {
    const view = this.document.defaultView;
    const panel = this.document.querySelector('app-timeline');
    if (!view || !panel) return;
    const top = panel.getBoundingClientRect().top + view.scrollY;
    this.document.documentElement.scrollTop = Math.max(0, top - 12);
  }

  /** Scrolls to where most of a step's rows show above this dock, changed ones first. */
  private frame(firstChanged: string | undefined): void {
    const view = this.document.defaultView;
    if (!view) return;
    const rows = this.document.querySelectorAll<HTMLElement>('ui-data-row[data-line]');
    const spans = Array.from(rows)
      .filter((row) => this.marks.marks().has(row.dataset['line']!))
      .map((row) => {
        const box = row.getBoundingClientRect();
        const weight = this.marks.marks().get(row.dataset['line']!)!.change ? 2 : 1;
        return { top: box.top + view.scrollY, bottom: box.bottom + view.scrollY, weight };
      });
    const height = view.innerHeight - this.host.nativeElement.offsetHeight;
    this.document.documentElement.scrollTop = bestScroll(spans, height);
    if (firstChanged) this.bringSideways(firstChanged);
  }

  /** Columns can be off to one side of a narrow window. Moves across only, never up or down. */
  private bringSideways(key: string): void {
    const box = this.row(key)?.getBoundingClientRect();
    const width = this.document.defaultView!.innerWidth;
    if (!box) return;
    const past = box.right > width ? box.right - width : Math.min(box.left, 0);
    if (past !== 0) this.document.documentElement.scrollLeft += past + Math.sign(past) * 12;
  }

  private row(key: string): HTMLElement | null {
    return this.document.querySelector<HTMLElement>(`[data-line="${key}"]`);
  }
}
