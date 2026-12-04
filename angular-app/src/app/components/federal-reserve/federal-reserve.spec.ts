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

    expect(sim.fed().tBillAssets).toBe(1);
    expect(sim.primaryDealer().tBills).toBe(0);

    await press('Sell T-bill to dealer');

    expect(sim.fed().tBillAssets).toBe(0);
    expect(sim.primaryDealer().tBills).toBe(1);
  });
});
