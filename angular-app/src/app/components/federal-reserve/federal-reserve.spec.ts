import { TestBed } from '@angular/core/testing';
import { SimulationService } from '../../services/simulation.service';
import { FederalReserve } from './federal-reserve';

describe('FederalReserve', () => {
  it('trades T-bills with the primary dealer', async () => {
    const fixture = TestBed.createComponent(FederalReserve);
    fixture.autoDetectChanges();
    const sim = TestBed.inject(SimulationService);
    sim.createTBill();
    sim.dealerBuyTBillAtAuction();

    const press = async (label: string) => {
      Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'))
        .find((b) => b.textContent!.trim() === label)!
        .click();
      await fixture.whenStable();
    };

    await press('Buy T-bill from dealer');

    expect(sim.fed().tBillAssets).toBe(31);
    expect(sim.primaryDealer().tBills).toBe(0);

    await press('Sell T-bill to dealer');

    expect(sim.fed().tBillAssets).toBe(30);
    expect(sim.primaryDealer().tBills).toBe(1);
  });

  it('changes the rate on reserves at any time and pays the bank at that rate', async () => {
    const fixture = TestBed.createComponent(FederalReserve);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const sim = TestBed.inject(SimulationService);
    sim.createTBill();

    const input = element.querySelector('input')!;
    input.value = '5';
    input.dispatchEvent(new Event('change'));
    Array.from(element.querySelectorAll('button'))
      .find((b) => b.textContent!.trim() === 'Pay interest on reserves')!
      .click();
    await fixture.whenStable();

    expect(sim.fed().iorb).toBe(5);
    expect(sim.bank().reserveBalance).toBe(31500);
    expect(element.querySelector('ui-policy-card strong')!.textContent).toBe('5.00%');
  });
});
