import { TestBed } from '@angular/core/testing';
import { App } from '../../app';
import { SimulationService } from '../../services/simulation.service';
import { TOUR } from '../../services/walkthrough-steps';
import { WalkthroughService } from '../../services/walkthrough.service';
import { balanceLines } from '../../simulation/balance-lines';
import { formatValue } from '../../ui/format';

describe('Guided walkthrough on the dashboard', () => {
  const render = async () => {
    const fixture = TestBed.createComponent(App);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const sim = TestBed.inject(SimulationService);
    const tour = TestBed.inject(WalkthroughService);
    const press = async (label: string, within = 'app-root, :scope') => {
      const hosts = [element, ...element.querySelectorAll<HTMLElement>(within)];
      const button = hosts
        .flatMap((host) => Array.from(host.querySelectorAll('button')))
        .find((b) => b.textContent!.replace(/\s+/g, ' ').trim() === label)!;
      button.click();
      await fixture.whenStable();
    };
    const row = (key: string) => element.querySelector<HTMLElement>(`[data-line="${key}"]`)!;
    const dock = () => element.querySelector<HTMLElement>('app-walkthrough')!;
    return { fixture, element, sim, tour, press, row, dock };
  };

  it('shows the same figure on every named row as the walkthrough works from', async () => {
    const { fixture, sim, row } = await render();
    const compare = () => {
      for (const [key, line] of balanceLines(sim.economy())) {
        const amount = row(key)?.querySelector('.amount')?.textContent;
        expect(amount, key).toBe(formatValue(line.value, line.format));
      }
    };

    compare();
    for (const step of TOUR) {
      if (step.fresh) sim.reset();
      step.act?.(sim);
      await fixture.whenStable();
      compare();
    }
  });

  it('names no row that the walkthrough does not know', async () => {
    const { element, sim } = await render();
    const lines = balanceLines(sim.economy());
    const keys = Array.from(
      element.querySelectorAll('[data-line]'),
      (r) => r.getAttribute('data-line')!,
    );

    expect(keys.length).toBe(lines.size);
    for (const key of keys) expect(lines.has(key), key).toBe(true);
  });

  it('stays out of sight until it is started from the header', async () => {
    const { element, press, dock } = await render();

    expect(dock().hidden).toBe(true);
    expect(element.querySelector('fieldset')!.disabled).toBe(false);

    await press('Guided walkthrough');

    expect(dock().hidden).toBe(false);
    expect(dock().textContent).toContain(`step 1 of ${TOUR.length}`);
    expect(element.querySelector('fieldset')!.disabled).toBe(true);
    expect(element.querySelector('app-timeline ui-line-chart')).toBeNull();
    expect(element.querySelector('app-timeline [data-line="money.totalDebt"]')).toBeTruthy();
    expect(element.querySelector<HTMLInputElement>('#capitalRatio')!.disabled).toBe(true);
  });

  it('highlights and numbers the rows that a step changed', async () => {
    const { press, row, dock } = await render();
    await press('Guided walkthrough');
    await press('Next');

    expect(dock().querySelector('h3')!.textContent).toBe(TOUR[1].title);
    expect(row('A.loans').classList).toContain('marked');
    expect(row('A.loans').querySelector('.badge')!.textContent!.trim()).toBe('1');
    expect(row('A.loans').querySelector('.change')!.textContent!.trim()).toBe('+$5,000');
    expect(row('A.reserves').classList).toContain('unmoved');
    expect(row('A.reserves').querySelector('.change')).toBeNull();
    expect(row('B.loans').classList).not.toContain('marked');
    expect(dock().textContent).toContain('$50,000 → $55,000');
  });

  it('points at a line when it is chosen in a note', async () => {
    const { press, row } = await render();
    await press('Guided walkthrough');
    await press('Next');

    await press('Bank A · Deposits: $60,000 → $65,000');

    expect(row('A.deposits').classList).toContain('focused');
  });

  it('shows the charts for the step about time', async () => {
    const { fixture, element, tour } = await render();
    tour.start();
    for (let i = 1; i < TOUR.length; i++) tour.next();
    await fixture.whenStable();

    expect(element.querySelector('app-timeline ui-line-chart')).toBeTruthy();
    expect(element.querySelector('app-walkthrough')!.textContent).toContain('Finish');
  });

  it('removes its marks and unlocks the dashboard on leaving', async () => {
    const { element, press, row, dock } = await render();
    await press('Guided walkthrough');
    await press('Next');

    await press('Leave walkthrough');

    expect(dock().hidden).toBe(true);
    expect(element.querySelector('fieldset')!.disabled).toBe(false);
    expect(element.querySelector('.marked, .unmoved, .badge')).toBeNull();
    expect(row('A.loans').querySelector('.amount')!.textContent).toBe('$50,000');
    // No passing "-$5,000" left over from the walkthrough's own changes.
    expect(row('A.loans').querySelector('.delta')).toBeNull();
  });
});
