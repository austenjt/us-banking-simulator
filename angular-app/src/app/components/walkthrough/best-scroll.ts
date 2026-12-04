/** Where a row sits on the page, and how much it matters that it is seen. */
export interface Span {
  top: number;
  bottom: number;
  weight: number;
}

/** Room left above the highest row that is scrolled to. */
const MARGIN = 16;

/**
 * The scroll offset that puts the most weight of rows wholly inside a window of this height.
 * Of equally good offsets the highest on the page wins, so the top is kept when it will do.
 */
export function bestScroll(spans: Span[], height: number): number {
  const seen = (offset: number) =>
    spans
      .filter((span) => span.top >= offset && span.bottom <= offset + height)
      .reduce((sum, span) => sum + span.weight, 0);
  const offsets = [0, ...spans.map((span) => Math.max(0, span.top - MARGIN))];
  return offsets
    .sort((a, b) => a - b)
    .reduce((best, next) => (seen(next) > seen(best) ? next : best));
}
