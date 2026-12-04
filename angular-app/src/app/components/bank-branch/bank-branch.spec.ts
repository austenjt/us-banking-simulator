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

    expect(amount('Total assets')).toBe('$50,000');
    expect(amount('Total')).toBe('$50,000');
  });

  it('shows how much each changed row moved', async () => {
    const { amount, delta, press } = await render();
    expect(delta('Reserves at Fed')).toBeNull();

    await press('Borrow $1,000');

    expect(amount('Reserves at Fed')).toBe('$51,000');
    expect(delta('Reserves at Fed')).toBe('+$1,000');
    expect(delta('Discount window debt')).toBe('+$1,000');
    expect(delta('Customer deposits')).toBeNull();

    await press('Repay $1,000');

    expect(delta('Reserves at Fed')).toBe('−$1,000');
  });

  it('wires each button to its operation', async () => {
    const { sim, amount, press } = await render();
    sim.createTBill();
    sim.dealerBuyTBillAtAuction();

    await press('Buy T-bill');

    expect(amount('T-bills (1)')).toBe('$1,000');

    await press('Sell T-bill');

    expect(sim.bank().tBills).toBe(0);
  });

  it('warns when the capital ratio is below the minimum', async () => {
    const { fixture, element, sim } = await render();
    const card = element.querySelector('ui-policy-card')!;
    expect(card.classList).not.toContain('warning');

    sim.setMinCapitalRatio(90);
    await fixture.whenStable();

    expect(card.classList).toContain('warning');
    expect(card.textContent).toContain('Below the 90% minimum');
  });
});
