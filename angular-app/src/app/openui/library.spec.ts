import { TestBed } from '@angular/core/testing';
import { App } from '../app';
import { SimulationService } from '../services/simulation.service';

describe('OpenUI panels', () => {
  const render = async () => {
    const fixture = TestBed.createComponent(App);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const sim = TestBed.inject(SimulationService);
    const panel = (selector: string, index = 0) =>
      element.querySelectorAll(`openui-renderer ${selector}`)[index] as HTMLElement;
    const press = async (host: HTMLElement, label: string) => {
      const button = Array.from(host.querySelectorAll('button')).find(
        (b) => b.textContent!.trim() === label,
      )!;
      button.click();
      await fixture.whenStable();
    };
    return { fixture, element, sim, panel, press };
  };

  it('renders every panel through the OpenUI renderer without errors', async () => {
    const { element, panel } = await render();

    expect(panel('app-customer', 0).querySelector('h3')!.textContent).toBe('Customer 1');
    expect(panel('app-customer', 1).querySelector('h3')!.textContent).toBe('Customer 2');
    for (const selector of [
      'app-timeline',
      'app-business',
      'app-bank-branch',
      'app-primary-dealer',
      'app-federal-reserve',
      'app-treasury',
      'app-transaction-log',
    ]) {
      expect(panel(selector), selector).toBeTruthy();
    }
    expect(element.querySelector('.openui-errors')).toBeNull();
  });

  it('lays out the whole dashboard from a single renderer', async () => {
    const { element } = await render();

    expect(element.querySelectorAll('openui-renderer').length).toBe(1);
    const headings = Array.from(element.querySelectorAll('main h3'), (h) => h.textContent);
    expect(headings).toEqual([
      'Customer 1',
      'Customer 2',
      'Business',
      'Bank A',
      'Bank B',
      'Primary Dealer',
      'Federal Reserve',
      'US Treasury',
      'Time and Debt',
      'Transaction Ledger',
    ]);
  });

  it('updates every affected panel when state changes', async () => {
    const { fixture, sim, panel } = await render();

    sim.bankBorrowFromFed('A');
    await fixture.whenStable();

    expect(panel('app-bank-branch', 0).textContent).toContain('$13,000');
    expect(panel('app-federal-reserve').textContent).toContain('$31,000');
    expect(panel('app-transaction-log').textContent).toContain('1 entry');
  });

  it('wires customer buttons to the right customer', async () => {
    const { sim, panel, press } = await render();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);

    await press(panel('app-customer', 1), 'Deposit paycheck');
    await press(panel('app-customer', 1), 'Withdraw cash');
    await press(panel('app-customer', 1), 'Deposit cash');
    await press(panel('app-customer', 1), 'Request mortgage');
    await press(panel('app-customer', 1), 'Buy T-bill');
    await press(panel('app-treasury'), "Customer 2's");
    await press(panel('app-customer', 1), 'Shop at business');
    await press(panel('app-customer', 1), 'Prepay $1,000');
    await press(panel('app-customer', 1), 'Pay $1,000 tax');
    await press(panel('app-business'), 'Pay $1,000 tax');

    // 8000 + 2000 pay + 6000 loan - 1000 shopping - 1000 prepayment - 1000 tax
    expect(sim.customers()[0].deposits).toBe(10000);
    expect(sim.customers()[1]).toMatchObject({
      deposits: 13000,
      cash: 0,
      tBills: 0,
      loanLiabilities: 35000,
    });
    // 50000 - 2000 pay + 1000 shopping - 1000 tax
    expect(sim.business().deposits).toBe(48000);
    // Ten presses, plus the entry for the T-bill that the Treasury auto-issues.
    expect(sim.log().length).toBe(11);
    vi.restoreAllMocks();
  });

  it('wires the business buttons', async () => {
    const { sim, panel, press } = await render();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const business = panel('app-business');

    await press(business, 'Deposit profit');
    await press(business, 'Request loan');

    expect(sim.business()).toMatchObject({ deposits: 58000, loanLiabilities: 6000 });
    expect(business.textContent).toContain('6.90% a year');
    expect(panel('app-bank-branch', 0).textContent).toContain('Business loans');

    await press(business, 'Prepay $1,000');
    await press(business, 'Default on loan');

    expect(sim.business().loanLiabilities).toBe(0);
    expect(business.textContent).toContain('no new loan for 84 months');
    vi.restoreAllMocks();
  });

  it('wires each bank card to its own bank', async () => {
    const { sim, panel, press } = await render();
    const [bankA, bankB] = [panel('app-bank-branch', 0), panel('app-bank-branch', 1)];

    await press(bankA, 'Sell $5,000 of loans');

    expect(sim.bank('A').loanAssets).toBe(45000);
    expect(bankB.textContent).toContain('$35,000');
    expect(panel('app-customer', 0).textContent).toContain('Bank B bought $5,000 of this loan');

    await press(
      bankB.querySelector('[aria-label="Overnight loans from Bank A"]') as HTMLElement,
      'Borrow $1,000',
    );

    expect(sim.bank('B').interbankDebt).toBe(1000);
    expect(bankA.textContent).toContain('Lent to Bank B');
  });

  it('lets time pass from the time panel and shows it everywhere', async () => {
    const { fixture, sim, panel, press } = await render();
    const time = panel('app-timeline');

    await press(time, '+1 month');
    await press(time, '+1 year');

    expect(sim.month()).toBe(13);
    expect(time.querySelector('.date')!.textContent).toContain('Y2 M02');
    expect(time.querySelectorAll('ui-line-chart path.line').length).toBe(6);
    expect(panel('app-transaction-log').textContent).toContain('12 months passed');
    expect(panel('app-customer', 0).textContent).toContain('Due next month');

    await press(time, 'Back to month 0');

    expect(sim.month()).toBe(0);
    expect(time.querySelector('ui-line-chart .empty')).toBeTruthy();

    const select = time.querySelector('select')!;
    select.value = 'repay';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    expect(sim.settings().repayment).toBe(25);
    expect(time.querySelector('.watch')!.textContent).toContain('Nobody takes a new loan');

    const slider = time.querySelector<HTMLInputElement>('input[name="deficit"]')!;
    slider.value = '1200';
    slider.dispatchEvent(new Event('input'));

    expect(sim.settings().deficit).toBe(1200);
  });

  it('sets the playback speed from its slider', async () => {
    const { fixture, sim, panel } = await render();
    const slider = panel('app-timeline').querySelector<HTMLInputElement>('input[name="speed"]')!;
    const reading = () => panel('app-timeline').querySelector('.speed output')!.textContent;

    expect(slider.value).toBe('2');
    expect(reading()).toBe('2.5 months a second');

    slider.value = '1';
    slider.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    expect(sim.playInterval()).toBe(1000);
    expect(reading()).toBe('1 month a second');
    expect(slider.getAttribute('aria-valuetext')).toBe('1 month a second');
  });

  it('forecloses from the customer card and switches behaviour from the time panel', async () => {
    const { fixture, sim, panel, press } = await render();

    await press(panel('app-customer', 1), 'Default on loan');

    expect(panel('app-customer', 1).textContent).toContain('no new mortgage for 84 months');
    expect(panel('app-bank-branch', 1).textContent).toContain('$21,000');

    const box = panel('app-timeline').querySelector<HTMLInputElement>('input[name="jobLoss"]')!;
    box.click();
    await fixture.whenStable();

    expect(sim.settings().jobLoss).toBe(true);
    expect(panel('app-customer', 0).textContent).toContain('Out of work');
  });

  it('hides the sliders and charts on request', async () => {
    const { panel, press } = await render();
    const time = panel('app-timeline');

    await press(time, 'Hide charts');

    expect(time.querySelector('ui-line-chart')).toBeNull();
    expect(time.querySelector('.story input[type="range"]')).toBeNull();
    expect(time.querySelector('input[name="speed"]')).toBeTruthy();
    expect(time.querySelector('.gap')).toBeTruthy();
    expect(time.querySelectorAll('.totals ui-ledger-panel').length).toBe(4);

    await press(time, 'Show charts');

    expect(time.querySelectorAll('ui-line-chart').length).toBe(2);
  });

  it('shows each money and debt total once, with what repaying all debt would take', async () => {
    const { element, panel } = await render();
    const labels = Array.from(element.querySelectorAll('main .label'), (l) => l.textContent);

    for (const label of ['M1', 'Total debt', 'Monetary base (M0)']) {
      expect(labels.filter((l) => l === label).length, label).toBe(1);
    }
    const gap = panel('app-timeline').querySelector('.gap')!;
    expect(gap.textContent).toContain('$6,360');
    expect(gap.textContent).toContain('$126,360');
    expect(gap.textContent).toContain('M1 is short by$18,360');
  });

  it('reads a chart with the arrow keys', async () => {
    const { fixture, sim, panel } = await render();
    sim.step(3);
    await fixture.whenStable();
    const chart = panel('app-timeline').querySelector('ui-line-chart')!;

    chart
      .querySelector('svg')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    await fixture.whenStable();

    expect(chart.querySelector('.tooltip strong')!.textContent).toBe('Y1 M03');
    expect(chart.querySelectorAll('.tooltip b').length).toBe(4);
  });

  it('starts over from the Reset button in the header', async () => {
    const { element, sim, press } = await render();
    sim.bankBorrowFromFed('A');

    await press(element.querySelector('app-header') as HTMLElement, 'Reset');

    expect(sim.bank('A').reserveBalance).toBe(12000);
    expect(sim.log()).toEqual([]);
    expect(element.querySelector<HTMLInputElement>('#capitalRatio')!.disabled).toBe(false);
  });

  it('wires Treasury and dealer buttons to their operations', async () => {
    const { sim, panel, press } = await render();
    const treasury = panel('app-treasury');
    const dealer = panel('app-primary-dealer');

    await press(treasury, 'Create T-bill');
    await press(dealer, 'Buy T-bill at auction');
    await press(dealer, 'Sell to Fed (adds reserves)');
    expect(sim.fed().tBillAssets).toBe(31);

    await press(dealer, 'Buy from Fed (drains reserves)');
    await press(dealer, 'Sell to bank');
    expect(sim.bank('B').tBills).toBe(6);

    await press(dealer, 'Buy from bank');
    expect(sim.primaryDealer().tBills).toBe(1);

    await press(treasury, 'Pay Customer 1');
    expect(sim.customers()[0].deposits).toBe(11000);

    await press(panel('app-customer', 0), 'Pay $1,000 tax');
    await press(treasury, "Fed's");
    expect(sim.fed().tBillAssets).toBe(29);
  });

  it('switches the capital rule from the header until the first action', async () => {
    const { fixture, element, sim, panel } = await render();
    const rule = element.querySelector<HTMLSelectElement>('#capitalRule')!;

    rule.value = 'riskWeighted';
    rule.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    expect(sim.capitalRegime()).toBe('riskWeighted');
    expect(element.querySelector('label[for="capitalRatio"]')!.textContent).toContain(
      'total capital ratio',
    );
    expect(panel('app-bank-branch', 1).textContent).toContain('Risk-weighted assets');

    sim.createTBill();
    await fixture.whenStable();
    expect(rule.disabled).toBe(true);
  });
});
