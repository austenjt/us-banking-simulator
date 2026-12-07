import { TestBed } from '@angular/core/testing';
import { balanceLines } from '../simulation/balance-lines';
import { LineMarks } from '../ui/line-marks';
import { SimulationService } from './simulation.service';
import { TOUR } from './walkthrough-steps';
import { WalkthroughService } from './walkthrough.service';

describe('WalkthroughService', () => {
  const setup = () => ({
    sim: TestBed.inject(SimulationService),
    tour: TestBed.inject(WalkthroughService),
    marks: TestBed.inject(LineMarks),
  });

  /** Plays the story as the service does and reports each step's balances before and after. */
  const play = (sim: SimulationService) =>
    TOUR.map((step) => {
      if (step.fresh) sim.reset();
      const before = balanceLines(sim.economy());
      step.act?.(sim);
      const after = balanceLines(sim.economy());
      const changed = [...after.keys()].filter(
        (key) => after.get(key)!.value !== before.get(key)!.value,
      );
      return { step, before, after, changed };
    });

  it('notes every line that changes, and only calls unchanged what did not move', () => {
    const { sim } = setup();

    for (const { step, after, changed } of play(sim)) {
      const noted = step.notes.flatMap((note) => note.lines);
      expect(new Set(noted).size, `${step.title}: a line noted twice`).toBe(noted.length);
      for (const key of noted) expect(after.has(key), `${step.title}: ${key}`).toBe(true);

      for (const note of step.notes) {
        for (const key of note.lines) {
          expect(changed.includes(key), `${step.title}: ${key}`).toBe(!note.same);
        }
      }
      if (!step.summary) {
        const missed = changed.filter((key) => !noted.includes(key));
        expect(missed, `${step.title}: changes without a note`).toEqual([]);
      }
    }
  });

  it('tells a story whose claims hold', () => {
    const { sim } = setup();
    const results = new Map(play(sim).map((r) => [r.step.title, r]));
    const difference = (title: string, key: string) => {
      const { before, after } = results.get(title)!;
      return after.get(key)!.value - before.get(key)!.value;
    };

    expect(difference('A bank lends, and new money appears', 'money.m1')).toBe(5000);
    expect(difference('A bank lends, and new money appears', 'money.totalDebt')).toBe(5000);
    expect(difference('Repaying destroys money', 'money.m1')).toBe(-1000);
    expect(difference('Paying across banks moves reserves', 'A.reserves')).toBe(-2000);
    expect(difference('The government borrows', 'money.m1')).toBe(-1000);
    expect(difference('The government spends', 'money.m1')).toBe(1000);
    expect(difference('The Fed buys the T-bill', 'money.m1')).toBe(1000);
    expect(difference('A business borrows too', 'money.m1')).toBe(5000);
    expect(difference('A business borrows too', 'money.totalDebt')).toBe(5000);
    expect(difference('A borrower defaults', 'money.totalDebt')).toBe(-30000);
    expect(difference('A borrower defaults', 'B.equity')).toBe(-3000);

    const debt = difference('Ten years go by', 'money.totalDebt');
    expect(debt).toBeGreaterThan(difference('Ten years go by', 'money.m1'));
    expect(difference('Ten years go by', 'money.privateDebt')).toBeGreaterThan(0);
    expect(difference('Ten years go by', 'money.nationalDebt')).toBeGreaterThan(0);
  });

  it('lowers the lender’s ratio with a loan, and stops it lending after the default', () => {
    const { sim } = setup();
    const ratios: Record<string, [number, number]> = {};
    for (const step of TOUR.filter((s) => !s.fresh)) {
      const before = sim.bankCapitalRatio(step.title === 'A borrower defaults' ? 'B' : 'A');
      step.act?.(sim);
      const after = sim.bankCapitalRatio(step.title === 'A borrower defaults' ? 'B' : 'A');
      ratios[step.title] = [before, after];
    }

    const [beforeLoan, afterLoan] = ratios['A bank lends, and new money appears'];
    expect(afterLoan).toBeLessThan(beforeLoan);
    expect(ratios['A borrower defaults'][1]).toBeLessThan(sim.minCapitalRatio());
    expect(sim.bank('B').failures).toBe(0);
  });

  it('marks the changed lines of the step on screen', () => {
    const { tour, marks } = setup();

    tour.start();
    expect(marks.touring()).toBe(true);
    expect(marks.marks().get('money.m1')).toEqual({ number: 1, change: '', loss: false });

    tour.next();
    expect(tour.step()!.index).toBe(1);
    expect(marks.marks().get('A.loans')).toEqual({ number: 1, change: '+$5,000', loss: false });
    expect(marks.marks().get('A.reserves')!.change).toBe('');
    expect(tour.step()!.notes[0].lines[0]).toEqual({
      key: 'A.loans',
      name: 'Bank A · Mortgages',
      before: '$50,000',
      after: '$55,000',
      change: '+$5,000',
    });
  });

  it('gives the same step the same figures however it is reached', () => {
    const { tour } = setup();
    tour.start();
    const forward = TOUR.map(() => {
      const step = structuredClone(tour.step()!);
      if (step.index + 1 < step.count) tour.next();
      return step;
    });

    for (let index = TOUR.length - 2; index >= 0; index--) {
      tour.back();
      expect(tour.step()).toEqual(forward[index]);
    }
    tour.back();
    expect(tour.step()!.index).toBe(0);
  });

  it('puts the simulation back as it was on leaving', () => {
    const { sim, tour, marks } = setup();
    sim.setMinCapitalRatio(5);
    sim.updateSettings({ deficit: 900 });
    sim.step(14);
    const state = () => ({
      economy: structuredClone(sim.economy()),
      month: sim.month(),
      history: sim.history(),
      lastYear: sim.lastYear(),
      settings: sim.settings(),
      minimum: sim.minCapitalRatio(),
      locked: sim.constraintLocked(),
      log: sim.log(),
    });
    const before = state();

    tour.start();
    expect(sim.month()).toBe(0);
    tour.next();
    tour.next();
    tour.leave();

    expect(state()).toEqual(before);
    expect(tour.active()).toBe(false);
    expect(marks.touring()).toBe(false);
    expect(marks.marks().size).toBe(0);
  });

  it('leaves after the last step', () => {
    const { sim, tour } = setup();
    tour.start();
    for (let i = 0; i < TOUR.length; i++) tour.next();

    expect(tour.active()).toBe(false);
    expect(sim.month()).toBe(0);
    expect(sim.log()).toEqual([]);
  });

  it('stops a playing simulation and does not restart it', () => {
    vi.useFakeTimers();
    const { sim, tour } = setup();
    sim.play();

    tour.start();
    tour.leave();
    vi.advanceTimersByTime(5000);

    expect(sim.playing()).toBe(false);
    expect(sim.month()).toBe(0);
    vi.useRealTimers();
  });
});
