import { Type } from '@angular/core';
import { createLibrary, defineComponent } from '@openuidev/angular-lang';
import * as z from 'zod/v4';
import { Dashboard, Stack } from './layout';
import {
  BankPanel,
  BusinessPanel,
  CustomerPanel,
  DealerPanel,
  FedPanel,
  LogPanel,
  TimePanel,
  TreasuryPanel,
  WalkthroughPanel,
} from './panels';

const panel = (name: string, description: string, component: Type<unknown>) =>
  defineComponent({ name, description, props: z.object({}), component });

const customerPanel = defineComponent({
  name: 'CustomerPanel',
  description: 'Balance sheet and actions of one bank customer.',
  props: z.object({ customerId: z.number().describe('1 or 2') }),
  component: CustomerPanel,
});
const businessPanel = panel('BusinessPanel', 'The business that employs customers.', BusinessPanel);
const bankPanel = defineComponent({
  name: 'BankPanel',
  description: 'Balance sheet and actions of one bank.',
  props: z.object({ bankId: z.enum(['A', 'B']) }),
  component: BankPanel,
});
const dealerPanel = panel('DealerPanel', 'Holdings and trades of the primary dealer.', DealerPanel);
const fedPanel = panel('FedPanel', 'Balance sheet and policy rate of the Fed.', FedPanel);
const treasuryPanel = panel('TreasuryPanel', 'The US Treasury and its operations.', TreasuryPanel);
const logPanel = panel('LogPanel', 'Ledger of every transaction.', LogPanel);
const timePanel = panel(
  'TimePanel',
  'Time controls, experiments, money and debt totals and charts.',
  TimePanel,
);

const walkthroughPanel = panel(
  'WalkthroughPanel',
  'The guided walkthrough, docked at the bottom while it runs.',
  WalkthroughPanel,
);

const entityPanels = [
  customerPanel.ref,
  businessPanel.ref,
  bankPanel.ref,
  dealerPanel.ref,
  fedPanel.ref,
  treasuryPanel.ref,
] as const;

const stack = defineComponent({
  name: 'Stack',
  description: 'Panels stacked in one column.',
  props: z.object({ panels: z.array(z.union(entityPanels)) }),
  component: Stack,
});

const dashboardComponent = defineComponent({
  name: 'Dashboard',
  description: 'A grid of panels, the time panel, the transaction ledger and the walkthrough.',
  props: z.object({
    panels: z.array(z.union([...entityPanels, stack.ref])),
    timeline: timePanel.ref,
    ledger: logPanel.ref,
    guide: walkthroughPanel.ref,
  }),
  component: Dashboard,
});

export const library = createLibrary({
  components: [
    dashboardComponent,
    stack,
    customerPanel,
    businessPanel,
    bankPanel,
    dealerPanel,
    fedPanel,
    treasuryPanel,
    logPanel,
    timePanel,
    walkthroughPanel,
  ],
  root: 'Dashboard',
});
