import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { formatValue } from './format';

export interface ChartSeries {
  name: string;
  color: string;
  values: number[]; // one for each entry of the chart's months
}

const HEIGHT = 200;
const MARGIN = { top: 10, right: 96, bottom: 22, left: 48 };
const LABEL_GAP = 13;

const compact = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 1,
});

/** Round axis values from zero up to at least the largest value. */
export function axisTicks(max: number): number[] {
  const top = max > 0 ? max : 1000;
  const magnitude = 10 ** Math.floor(Math.log10(top / 4));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * magnitude).find((s) => s * 4 >= top)!;
  return Array.from({ length: Math.ceil(top / step) + 1 }, (_, i) => i * step);
}

/** Moves label positions apart, keeping their order, so that none overlap. */
export function spreadLabels(positions: number[], gap: number, bottom: number): number[] {
  const order = positions.map((_, i) => i).sort((a, b) => positions[a] - positions[b]);
  const placed = [...positions];
  let floor = -Infinity;
  for (const i of order) {
    placed[i] = Math.max(placed[i], floor + gap);
    floor = placed[i];
  }
  let ceiling = bottom;
  for (const i of [...order].reverse()) {
    placed[i] = Math.min(placed[i], ceiling);
    ceiling = placed[i] - gap;
  }
  return placed;
}

/** Lines over simulated months on one dollar axis, with a hover readout and a table. */
@Component({
  selector: 'ui-line-chart',
  templateUrl: './line-chart.html',
  styleUrl: './line-chart.css',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class LineChart {
  readonly heading = input.required<string>();
  readonly months = input.required<number[]>();
  readonly series = input.required<ChartSeries[]>();
  readonly dateOf = input.required<(month: number) => string>();

  protected readonly height = HEIGHT;
  protected readonly margin = MARGIN;
  protected readonly width = signal(480);
  protected readonly hovered = signal<number | null>(null); // index into months

  private readonly plot = viewChild.required<ElementRef<HTMLDivElement>>('plot');

  constructor() {
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(([entry]) => {
        if (entry.contentRect.width > 0) this.width.set(Math.floor(entry.contentRect.width));
      });
      observer.observe(this.plot().nativeElement);
      destroy.onDestroy(() => observer.disconnect());
    });
  }

  private readonly lastMonth = computed(() => Math.max(12, this.months().at(-1) ?? 0));

  private readonly ticks = computed(() =>
    axisTicks(Math.max(0, ...this.series().flatMap((s) => s.values))),
  );

  protected x(month: number): number {
    const span = this.width() - MARGIN.left - MARGIN.right;
    return MARGIN.left + (month / this.lastMonth()) * span;
  }

  protected y(value: number): number {
    const span = HEIGHT - MARGIN.top - MARGIN.bottom;
    return HEIGHT - MARGIN.bottom - (value / this.ticks().at(-1)!) * span;
  }

  protected readonly yTicks = computed(() =>
    this.ticks().map((value) => ({ value, text: compact.format(value), y: this.y(value) })),
  );

  /** One tick at the start of a year, thinned out as the years pile up. */
  protected readonly xTicks = computed(() => {
    const years = this.lastMonth() / 12;
    const every = [1, 2, 5, 10].find((n) => years / n <= 6) ?? 20;
    const ticks = [];
    for (let year = 0; year <= years; year += every) {
      ticks.push({ text: `Y${year + 1}`, x: this.x(year * 12) });
    }
    return ticks;
  });

  protected readonly lines = computed(() => {
    const months = this.months();
    if (months.length === 0) return [];
    const ends = this.series().map((s) => this.y(s.values.at(-1)!));
    const labels = spreadLabels(ends, LABEL_GAP, HEIGHT - MARGIN.bottom);
    const endX = this.x(months.at(-1)!);
    return this.series().map((s, i) => ({
      name: s.name,
      color: s.color,
      path: s.values.map((v, j) => `${j ? 'L' : 'M'}${this.x(months[j])},${this.y(v)}`).join(''),
      endX,
      endY: ends[i],
      labelY: labels[i],
    }));
  });

  protected readonly readout = computed(() => {
    const index = this.hovered();
    const months = this.months();
    if (index === null || index >= months.length) return null;
    const x = this.x(months[index]);
    return {
      x,
      flipped: x > this.width() / 2,
      date: this.dateOf()(months[index]),
      values: this.series().map((s) => ({
        name: s.name,
        color: s.color,
        text: formatValue(s.values[index], 'money'),
        y: this.y(s.values[index]),
      })),
    };
  });

  /** The start of every year and the latest month. */
  protected readonly rows = computed(() => {
    const months = this.months();
    return months
      .map((month, i) => ({ month, i }))
      .filter(({ month, i }) => month % 12 === 0 || i === months.length - 1)
      .map(({ month, i }) => ({
        date: this.dateOf()(month),
        values: this.series().map((s) => formatValue(s.values[i], 'money')),
      }));
  });

  protected readonly description = computed(() => {
    if (this.months().length === 0) return `${this.heading()}: nothing yet.`;
    const latest = this.series()
      .map((s) => `${s.name} ${formatValue(s.values.at(-1)!, 'money')}`)
      .join(', ');
    return `${this.heading()}. Latest: ${latest}. Use the arrow keys to read earlier months.`;
  });

  protected point(event: PointerEvent): void {
    const left = (event.currentTarget as Element).getBoundingClientRect().left;
    const span = this.width() - MARGIN.left - MARGIN.right;
    const month = ((event.clientX - left - MARGIN.left) / span) * this.lastMonth();
    let nearest: number | null = null;
    this.months().forEach((m, i) => {
      if (nearest === null || Math.abs(m - month) < Math.abs(this.months()[nearest] - month)) {
        nearest = i;
      }
    });
    this.hovered.set(nearest);
  }

  protected move(event: Event, by: number): void {
    const last = this.months().length - 1;
    if (last < 0) return;
    event.preventDefault();
    this.hovered.set(Math.min(last, Math.max(0, (this.hovered() ?? last) + by)));
  }
}
