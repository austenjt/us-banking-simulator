import { Injectable, signal } from '@angular/core';

/** How one data row is pointed out. */
export interface LineMark {
  number: number; // of the note that explains it
  change: string; // signed amount, or empty when the point is that nothing changed
  loss: boolean;
}

/**
 * Which balance sheet lines are being pointed out. While a tour is on, rows show these marks
 * instead of their own passing changes, and the dashboard's controls are locked.
 */
@Injectable({ providedIn: 'root' })
export class LineMarks {
  readonly touring = signal(false);
  /** The time panel keeps its charts out of the way unless a step is about time. */
  readonly timeShown = signal(false);
  readonly marks = signal<ReadonlyMap<string, LineMark>>(new Map());
  /** The line the reader asked to be shown. */
  readonly focused = signal('');

  clear(): void {
    this.touring.set(false);
    this.timeShown.set(false);
    this.marks.set(new Map());
    this.focused.set('');
  }
}
