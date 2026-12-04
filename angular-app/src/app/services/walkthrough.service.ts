import { Injectable, computed, inject, signal } from '@angular/core';
import { balanceLines } from '../simulation/balance-lines';
import { LineMark, LineMarks } from '../ui/line-marks';
import { formatValue } from '../ui/format';
import { SimulationService } from './simulation.service';
import { TOUR } from './walkthrough-steps';

export interface LineView {
  key: string;
  name: string; // panel and line
  before: string;
  after: string;
  change: string; // signed amount, or empty if it did not change
}

export interface NoteView {
  number: number;
  why: string;
  same: boolean;
  lines: LineView[];
}

export interface StepView {
  index: number;
  count: number;
  title: string;
  text: string;
  notes: NoteView[];
}

/** Runs the guided walkthrough and works out what each of its steps changed. */
@Injectable({ providedIn: 'root' })
export class WalkthroughService {
  private readonly sim = inject(SimulationService);
  private readonly marks = inject(LineMarks);
  private readonly shown = signal<StepView | null>(null);
  private restore: (() => void) | null = null;

  /** The step on screen, or null when no walkthrough is running. */
  readonly step = this.shown.asReadonly();
  readonly active = computed(() => this.shown() !== null);

  start(): void {
    if (this.restore) return;
    this.restore = this.sim.bookmark();
    this.show(0);
  }

  next(): void {
    const step = this.shown();
    if (!step) return;
    if (step.index + 1 < step.count) this.show(step.index + 1);
    else this.leave();
  }

  back(): void {
    const step = this.shown();
    if (step && step.index > 0) this.show(step.index - 1);
  }

  /** Ends the walkthrough and brings back the simulation as it was before it. */
  leave(): void {
    if (!this.restore) return;
    this.restore();
    this.restore = null;
    this.shown.set(null);
    this.marks.clear();
  }

  /** Replays the story up to a step, so that going back and forth always gives the same figures. */
  private show(index: number): void {
    const step = TOUR[index];
    let from = index;
    while (from > 0 && !TOUR[from].fresh) from--;
    this.sim.reset();
    for (let i = from; i < index; i++) TOUR[i].act?.(this.sim);
    const before = balanceLines(this.sim.economy());
    step.act?.(this.sim);
    const after = balanceLines(this.sim.economy());

    const marks = new Map<string, LineMark>();
    const notes = step.notes.map((note, i): NoteView => {
      const number = i + 1;
      const lines = note.lines.map((key): LineView => {
        const line = after.get(key)!;
        const difference = line.value - before.get(key)!.value;
        const sign = difference > 0 ? '+' : '−';
        const change =
          difference === 0 ? '' : sign + formatValue(Math.abs(difference), line.format);
        marks.set(key, { number, change, loss: difference < 0 });
        return {
          key,
          name: `${line.owner} · ${line.label}`,
          before: formatValue(before.get(key)!.value, line.format),
          after: formatValue(line.value, line.format),
          change,
        };
      });
      return { number, why: note.why, same: note.same ?? false, lines };
    });

    this.marks.touring.set(true);
    this.marks.timeShown.set(step.showsTime ?? false);
    this.marks.marks.set(marks);
    this.marks.focused.set('');
    this.shown.set({ index, count: TOUR.length, title: step.title, text: step.text, notes });
  }
}
