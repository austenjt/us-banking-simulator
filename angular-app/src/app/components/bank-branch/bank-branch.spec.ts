import { TestBed } from '@angular/core/testing';
import { SimulationService } from '../../services/simulation.service';
import { BankBranch } from './bank-branch';

describe('BankBranch', () => {
  const render = async () => {
    const fixture = TestBed.createComponent(BankBranch);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const sim = TestBed.inject(SimulationService);

    const row = (label: string) =>
      Array.from(element.querySelectorAll('ui-data-row')).find(
        (r) => r.querySelector('.label')!.textContent === label,
      )!;
    const amount = (label: string) => row(label).querySelector('.amount')!.textContent;
    const delta = (label: string) => row(label).querySelector('.delta')?.textContent ?? null;
    const press = async (label: string) => {
      Array.from(element.querySelectorAll('button'))
        .find((b) => b.textContent!.trim() === label)!
        .click();
      await fixture.whenStable();
    };

    return { fixture, element, sim, amount, delta, press };
  };

  it('shows a balance sheet whose two sides match', async () => {
    const { amount } = await render();

    expect(amount('Total assets')).toBe('$120,000');
    expect(amount('Total')).toBe('$120,000');
  });

  it('shows how much each changed row moved', async () => {
    const { amount, delta, press } = await render();
    expect(delta('Reserves at Fed')).toBeNull();

    await press('Borrow $1,000');

    expect(amount('Reserves at Fed')).toBe('$31,000');
    expect(delta('Reserves at Fed')).toBe('+$1,000');
    expect(delta('Discount window debt')).toBe('+$1,000');
    expect(delta('Deposits')).toBeNull();

    await press('Repay $1,000');

    expect(delta('Reserves at Fed')).toBe('−$1,000');
  });

  it('wires each button to its operation', async () => {
    const { sim, amount, press } = await render();
    sim.createTBill();
    sim.dealerBuyTBillAtAuction();

    await press('Buy T-bill');

    expect(amount('T-bills (11)')).toBe('$11,000');

    await press('Sell T-bill');

    expect(sim.bank().tBills).toBe(10);
  });

  it('shows the income the bank retains and lets it spend it', async () => {
    const { fixture, sim, amount, press } = await render();
    sim.updateSettings({ bankSpending: 0 });
    sim.step(1);
    await fixture.whenStable();

    expect(amount('Earned, last 12 months')).toBe('$531');
    expect(amount('Retained earnings')).toBe('$531');

    await press('Spend income at business');

    expect(amount('Retained earnings')).toBe('$0');
  });

  it('shows foreclosed property and says when the bank has failed', async () => {
    const { fixture, element, sim, amount } = await render();

    sim.defaultOnLoan(1);
    await fixture.whenStable();

    expect(amount('Foreclosed property')).toBe('$35,000');
    expect(amount('T-bills (10)')).toBe('$10,000');
    expect(amount('Total assets')).toBe(amount('Total'));
    expect(element.querySelector('.failed')!.textContent).toContain('failed once');
  });

  it('warns when the leverage ratio is below the minimum', async () => {
    const { fixture, element, sim } = await render();
    const card = element.querySelector('ui-policy-card')!;
    expect(card.classList).not.toContain('warning');

    sim.setMinCapitalRatio(90);
    await fixture.whenStable();

    expect(card.classList).toContain('warning');
    expect(card.textContent).toContain('Below the 90% minimum');
  });
});
