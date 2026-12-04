const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

export type ValueFormat = 'money' | 'count';

export function formatValue(value: number, format: ValueFormat): string {
  return format === 'money' ? dollars.format(value) : value.toLocaleString('en-US');
}
