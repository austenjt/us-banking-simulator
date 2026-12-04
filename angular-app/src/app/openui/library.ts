import { Type } from '@angular/core';
import { createLibrary, defineComponent } from '@openuidev/angular-lang';
import * as z from 'zod/v4';
import {
  BankPanel,
  CustomerPanel,
  DealerPanel,
  FedPanel,
  LogPanel,
  MoneySupplyPanel,
  TreasuryPanel,
} from './panels';

const panel = (name: string, description: string, component: Type<unknown>) =>
  defineComponent({ name, description, props: z.object({}), component });

export const library = createLibrary({
  components: [
    defineComponent({
      name: 'CustomerPanel',
      description: 'Balance sheet and actions of one bank customer.',
      props: z.object({ customerId: z.number().describe('1 or 2') }),
      component: CustomerPanel,
    }),
    panel('BankPanel', 'Balance sheet, capital ratio and actions of the bank.', BankPanel),
    panel('DealerPanel', 'Holdings and trades of the primary dealer.', DealerPanel),
    panel('FedPanel', 'Balance sheet and policy rate of the Federal Reserve.', FedPanel),
    panel('TreasuryPanel', 'Balance sheet and operations of the US Treasury.', TreasuryPanel),
    panel('MoneySupplyPanel', 'Money supply, reserve and debt totals.', MoneySupplyPanel),
    panel('LogPanel', 'Ledger of every transaction.', LogPanel),
  ],
  root: 'BankPanel',
});

/** Hand-written OpenUI Lang: no model or backend is involved. */
export const layouts = {
  customer1: 'root = CustomerPanel(1)',
  customer2: 'root = CustomerPanel(2)',
  bank: 'root = BankPanel()',
  dealer: 'root = DealerPanel()',
  fed: 'root = FedPanel()',
  treasury: 'root = TreasuryPanel()',
  moneySupply: 'root = MoneySupplyPanel()',
  log: 'root = LogPanel()',
};
