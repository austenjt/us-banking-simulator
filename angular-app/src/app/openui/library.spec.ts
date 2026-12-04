import { TestBed } from '@angular/core/testing';
import { App } from '../app';
import { SimulationService } from '../services/simulation.service';

describe('OpenUI bank panel', () => {
  const render = async () => {
    const fixture = TestBed.createComponent(App);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const panel = () => element.querySelector('openui-renderer app-bank-branch');
    return { fixture, element, panel };
  };

  it('renders through the OpenUI renderer without errors', async () => {
    const { element, panel } = await render();

    expect(panel()?.textContent).toContain('Reserves at Fed');
    expect(element.querySelector('.openui-errors')).toBeNull();
  });

  it('updates when simulation state changes', async () => {
    const { fixture, panel } = await render();
    expect(panel()?.textContent).toContain('$50000.00');

    TestBed.inject(SimulationService).bankBorrowFromFed();
    await fixture.whenStable();

    expect(panel()?.textContent).toContain('$51000.00');
  });

  it('runs an operation from a button inside the rendered panel', async () => {
    const { fixture, panel } = await render();

    panel()!.querySelector('button')!.click();
    await fixture.whenStable();

    expect(TestBed.inject(SimulationService).bank().discountWindowDebt).toBe(1000);
    expect(panel()?.textContent).toContain('$51000.00');
  });
});
