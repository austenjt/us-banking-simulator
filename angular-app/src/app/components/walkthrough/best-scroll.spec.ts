import { bestScroll } from './best-scroll';

describe('bestScroll', () => {
  const row = (top: number, weight = 1) => ({ top, bottom: top + 20, weight });

  it('stays at the top when everything fits there', () => {
    expect(bestScroll([row(100), row(300)], 500)).toBe(0);
  });

  it('moves down to where most rows are', () => {
    expect(bestScroll([row(100), row(900), row(950), row(1000)], 500)).toBe(884);
  });

  it('prefers the rows that carry more weight', () => {
    expect(bestScroll([row(100), row(120), row(900, 3)], 500)).toBe(884);
  });

  it('keeps the higher of two equally good places', () => {
    expect(bestScroll([row(100), row(900)], 500)).toBe(0);
  });

  it('has nowhere to go without rows', () => {
    expect(bestScroll([], 500)).toBe(0);
  });
});
