import { axisTicks, spreadLabels } from './line-chart';

describe('line chart', () => {
  it('chooses round axis values that reach the largest value', () => {
    expect(axisTicks(126360)).toEqual([0, 50000, 100000, 150000]);
    expect(axisTicks(5000)).toEqual([0, 2000, 4000, 6000]);
    expect(axisTicks(0).at(-1)).toBeGreaterThan(0);
  });

  it('moves overlapping labels apart without leaving the plot', () => {
    expect(spreadLabels([50, 52, 120], 13, 180)).toEqual([50, 63, 120]);
    expect(spreadLabels([180, 180, 180], 13, 180)).toEqual([154, 167, 180]);
  });
});
