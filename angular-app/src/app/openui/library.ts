import { createLibrary, defineComponent } from '@openuidev/angular-lang';
import * as z from 'zod/v4';
import { BankPanel } from './bank-panel';

const bankPanel = defineComponent({
  name: 'BankPanel',
  description: 'Balance sheet, capital ratio and actions of the commercial bank.',
  props: z.object({}),
  component: BankPanel,
});

export const library = createLibrary({
  components: [bankPanel],
  root: 'BankPanel',
});

/** Hand-written OpenUI Lang: no model or backend is involved. */
export const bankLayout = 'root = BankPanel()';
