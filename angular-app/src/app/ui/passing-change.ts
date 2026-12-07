import { Signal, computed, effect, inject, linkedSignal, signal } from '@angular/core';
import { ValueFormat, formatValue } from './format';
import { LineMarks } from './line-marks';

export interface PassingChange {
  id: number;
  amount: number;
  text: string;
}

/** Long enough for the fade that starts after five seconds. */
const SHOWN_FOR_MS = 6000;

/**
 * The latest change in a figure, to be shown beside it for a moment: at most one entry. It is
 * dropped afterwards, so that a section opened later does not show an old change as news. Must be
 * called while a component is being created.
 */
export function passingChange(
  value: Signal<number>,
  format: () => ValueFormat,
): Signal<PassingChange[]> {
  const marks = inject(LineMarks);
  // A new object per change, so that two equal amounts in a row count as two.
  const difference = linkedSignal<number, { amount: number }>({
    source: value,
    computation: (now, previous) => ({ amount: previous ? now - previous.source : 0 }),
  });

  let count = 0;
  const latest = computed<PassingChange[]>(() => {
    const { amount } = difference();
    if (amount === 0) return [];
    const sign = amount > 0 ? '+' : '−';
    const text = sign + formatValue(Math.abs(amount), format());
    return [{ id: ++count, amount, text }];
  });

  const expired = signal(0);
  effect((onCleanup) => {
    // A walkthrough marks its own changes. Not reading the figure meanwhile also means that its
    // passing changes are not reported once it is over.
    if (marks.touring()) return;
    const [change] = latest();
    if (!change) return;
    const timer = setTimeout(() => expired.set(change.id), SHOWN_FOR_MS);
    onCleanup(() => clearTimeout(timer));
  });

  return computed(() => latest().filter((change) => change.id !== expired()));
}
