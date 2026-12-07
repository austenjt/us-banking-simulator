import { TestBed } from '@angular/core/testing';
import { App } from '../app';
import { SimulationService } from '../services/simulation.service';
import { WalkthroughService } from '../services/walkthrough.service';

describe('Balance sheet sections on the cards', () => {
  const render = async () => {
    const fixture = TestBed.createComponent(App);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const section = (card: string, heading: string) => {
      const panel = Array.from(element.querySelectorAll(`${card} ui-ledger-panel`)).find((p) =>
        p.querySelector('h4')!.textContent!.includes(heading),
      )!;
      return {
        button: panel.querySelector<HTMLButtonElement>('h4 button')!,
        open: () => !panel.querySelector<HTMLElement>('.rows')!.hidden,
        total: () => panel.querySelector('h4 .amount')?.textContent ?? null,
        note: () => panel.querySelector('h4 .note')?.textContent ?? null,
        change: () => panel.querySelector('h4 .delta')?.textContent ?? null,
      };
    };
    return {
      fixture,
      element,
      section,
      sim: TestBed.inject(SimulationService),
      tour: TestBed.inject(WalkthroughService),
    };
  };

  it('starts closed on every card, showing totals', async () => {
    const { element, section } = await render();
    const cards = 'app-customer, app-business, app-bank-branch, app-primary-dealer';
    const all = element.querySelectorAll(
      `:is(${cards}, app-federal-reserve, app-treasury) ui-ledger-panel .rows`,
    );

    expect(all.length).toBeGreaterThan(0);
    expect(Array.from(all).every((rows) => (rows as HTMLElement).hidden)).toBe(true);
    expect(section('app-bank-branch', 'Assets').total()).toBe('$67,000');
    expect(section('app-customer', 'Liabilities').total()).toBe('$50,000');
    expect(section('app-customer', 'Assets').note()).toBe('+ 1 home');
  });

  it('shows the rows instead of the total once opened, and closes again', async () => {
    const { fixture, section } = await render();
    const assets = section('app-bank-branch', 'Assets');

    assets.button.click();
    await fixture.whenStable();
    expect(assets.open()).toBe(true);
    expect(assets.total()).toBeNull();
    expect(assets.button.getAttribute('aria-expanded')).toBe('true');

    assets.button.click();
    await fixture.whenStable();
    expect(assets.open()).toBe(false);
    expect(assets.total()).toBe('$67,000');
  });

  it('reports a change beside a closed total, for a while', async () => {
    const { fixture, section, sim } = await render();
    const loans = section('app-business', 'Liabilities');
    vi.useFakeTimers();

    sim.requestBusinessLoan(5000);
    TestBed.tick();
    expect(loans.total()).toBe('$5,000');
    expect(loans.change()).toBe('+$5,000');

    vi.advanceTimersByTime(6000);
    TestBed.tick();
    expect(loans.change()).toBeNull();

    // The same amount again is reported again.
    sim.requestBusinessLoan(5000);
    TestBed.tick();
    expect(loans.change()).toBe('+$5,000');
    vi.useRealTimers();
    await fixture.whenStable();
  });

  it('opens what a walkthrough points into, and closes it afterwards', async () => {
    const { fixture, section, tour } = await render();

    tour.start();
    tour.next();
    await fixture.whenStable();
    expect(section('app-bank-branch', 'Assets').open()).toBe(true);
    expect(section('app-treasury', 'Budget').open()).toBe(false);

    tour.leave();
    await fixture.whenStable();
    expect(section('app-bank-branch', 'Assets').open()).toBe(false);
    expect(section('app-bank-branch', 'Assets').change()).toBeNull();
  });
});
