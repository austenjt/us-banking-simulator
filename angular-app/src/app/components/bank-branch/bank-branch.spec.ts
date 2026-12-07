import { TestBed } from '@angular/core/testing';
import { SimulationService } from '../../services/simulation.service';
import { BankBranch } from './bank-branch';

describe('BankBranch', () => {
  const render = async () => {
    const fixture = TestBed.createComponent(BankBranch);
    fixture.componentRef.setInput('bankId', 'A');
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
    const press = async (label: string, group?: string) => {
      const host = group ? element.querySelector(`[aria-label="${group}"]`)! : element;
      Array.from(host.querySelectorAll('button'))
        .find((b) => b.textContent!.trim() === label)!
        .click();
      await fixture.whenStable();
    };

    return { fixture, element, sim, amount, delta, press };
  };

  it('shows a balance sheet whose two sides match', async () => {
    const { amount } = await render();

    expect(amount('Total assets')).toBe('$67,000');
    expect(amount('Total')).toBe('$67,000');
  });

  it('shows how much each changed row moved', async () => {
    const { amount, delta, press } = await render();
    expect(delta('Reserves at Fed')).toBeNull();

    await press('Borrow $1,000', 'Discount window');

    expect(amount('Reserves at Fed')).toBe('$13,000');
    expect(delta('Reserves at Fed')).toBe('+$1,000');
    expect(delta('Discount window debt')).toBe('+$1,000');
    expect(delta('Deposits')).toBeNull();

    await press('Repay $1,000', 'Discount window');

    expect(delta('Reserves at Fed')).toBe('−$1,000');
  });

  it('wires each button to its operation', async () => {
    const { sim, amount, press } = await render();
    sim.createTBill();
    sim.dealerBuyTBillAtAuction();

    await press('Buy T-bill');

    expect(amount('T-bills (6)')).toBe('$6,000');

    await press('Sell T-bill');

    expect(sim.bank('A').tBills).toBe(5);
  });

  it('borrows overnight from the other bank and sells it loans', async () => {
    const { amount, press } = await render();

    await press('Borrow $1,000', 'Overnight loans from Bank B');

    expect(amount('Owed to Bank B')).toBe('$1,000');
    expect(amount('Total assets')).toBe(amount('Total'));

    await press('Repay $1,000', 'Overnight loans from Bank B');
    await press('Sell $5,000 of loans');

    expect(amount('Mortgages')).toBe('$45,000');
    expect(amount('Reserves at Fed')).toBe('$17,000');
  });

  it('shows the income the bank retains and lets it spend it', async () => {
    const { fixture, sim, amount, press } = await render();
    sim.updateSettings({ bankSpending: 0 });
    sim.step(1);
    await fixture.whenStable();

    expect(amount('Earned, last 12 months')).toBe('$305');
    expect(amount('Retained earnings')).toBe('$305');

    await press('Spend income at business');

    expect(amount('Retained earnings')).toBe('$0');
  });

  it('shows foreclosed property and says when the bank has failed', async () => {
    const { fixture, element, sim, amount } = await render();

    sim.defaultOnLoan(1);
    await fixture.whenStable();

    expect(amount('Foreclosed property')).toBe('$35,000');
    expect(amount('T-bills (5)')).toBe('$5,000');
    expect(amount('Total assets')).toBe(amount('Total'));
    expect(element.querySelector('.failed')!.textContent).toContain('failed once');
  });

  it('does not round a ratio up to a minimum it falls short of', async () => {
    const { fixture, element, sim } = await render();
    // $7,000 of equity on $87,510 of assets is 7.999%.
    sim.banks.update(([a, b]) => [
      { ...a, reserveBalance: a.reserveBalance + 20510, depositLiabilities: 80510 },
      b,
    ]);
    await fixture.whenStable();

    expect(element.querySelector('ui-policy-card strong')!.textContent).toBe('7.9%');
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

  it('under the leverage rule, mentions what weighting by risk would show', async () => {
    const { element } = await render();

    expect(element.textContent).toContain('Weighted by risk, its capital ratio would be 28.0%');
    expect(element.textContent).not.toContain('Risk-weighted assets');
  });

  it('under risk weighting, shows how each kind of asset counts', async () => {
    const { fixture, element, sim, amount } = await render();

    sim.setCapitalRegime('riskWeighted');
    await fixture.whenStable();

    expect(amount('Reserves and T-bills, at 0%')).toBe('$0');
    expect(amount('Mortgages, at 50%')).toBe('$25,000');
    expect(amount('Weighted total')).toBe('$25,000');
    const card = element.querySelector('ui-policy-card')!;
    expect(card.textContent).toContain('Total capital ratio');
    expect(card.querySelector('strong')!.textContent).toBe('28.0%');
    expect(card.textContent).toContain('Leverage ratio 10.4%, floor 4%');
    expect(card.classList).not.toContain('warning');
  });

  it('says when a bank may lend but not pay out', async () => {
    const { fixture, element, sim } = await render();

    sim.setCapitalRegime('riskWeighted');
    sim.setMinCapitalRatio(27);
    await fixture.whenStable();

    const card = element.querySelector('ui-policy-card')!;
    expect(card.classList).toContain('warning');
    expect(card.textContent!.replace(/\s+/g, ' ')).toContain(
      'Inside the 2.5-point buffer above 27%: it may lend, but not pay income out',
    );
  });
});
