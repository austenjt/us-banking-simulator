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
      'app-business',
      'app-bank-branch',
      'app-primary-dealer',
      'app-federal-reserve',
      'app-treasury',
      'app-money-supply',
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
      'Bank Branch',
      'Primary Dealer',
      'Federal Reserve',
      'US Treasury',
      'Money and Debt',
      'Transaction Ledger',
    ]);
  });

  it('updates every affected panel when state changes', async () => {
    const { fixture, sim, panel } = await render();

    sim.bankBorrowFromFed();
    await fixture.whenStable();

    expect(panel('app-bank-branch').textContent).toContain('$81,000');
    expect(panel('app-federal-reserve').textContent).toContain('$81,000');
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
    await press(panel('app-customer', 1), 'Redeem T-bill');
    await press(panel('app-customer', 1), 'Shop at business');

    expect(sim.customers()[0].deposits).toBe(5000);
    expect(sim.customers()[1]).toMatchObject({ deposits: 19000, cash: 0, properties: 1 });
    expect(sim.business().deposits).toBe(9000);
    // Seven presses, plus the entry for the T-bill that the Treasury auto-issues.
    expect(sim.log().length).toBe(8);
    vi.restoreAllMocks();
  });

  it('starts over from the Reset button in the header', async () => {
    const { element, sim, press } = await render();
    sim.bankBorrowFromFed();

    await press(element.querySelector('app-header') as HTMLElement, 'Reset');

    expect(sim.bank().reserveBalance).toBe(80000);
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
    expect(sim.fed().tBillAssets).toBe(81);

    await press(dealer, 'Buy from Fed (drains reserves)');
    await press(dealer, 'Sell to bank');
    expect(sim.bank().tBills).toBe(1);

    await press(dealer, 'Buy from bank');
    expect(sim.primaryDealer().tBills).toBe(1);

    await press(treasury, 'Spend $1,000 to Customer 1');
    expect(sim.customers()[0].deposits).toBe(6000);
  });
});
