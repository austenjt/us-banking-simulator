import type { PolicySettings } from '../models/simulation.models';

export interface Experiment {
  id: string;
  name: string;
  watch: string; // what to look for while it runs
  settings: PolicySettings;
  policyRate?: number; // rate on reserves to start with, if not the opening one
}

export const EXPERIMENTS: readonly Experiment[] = [
  {
    id: 'typical',
    name: 'Typical economy',
    watch:
      'Borrowing runs ahead of repayment, the government runs a deficit and the bank keeps some ' +
      'income. Total debt climbs, and money climbs with it, but more slowly. Once the dealer has ' +
      'no money left for new T-bills, the Fed ends up holding them.',
    settings: {
      newBorrowing: 8,
      repayment: 5,
      saving: 5,
      bankSpending: 80,
      deficit: 500,
      fedBuysNewDebt: false,
    },
  },
  {
    id: 'recirculation',
    name: 'Perfect recirculation',
    watch:
      'Every dollar of income is spent again and new loans only replace repaid ones. Interest is ' +
      'paid month after month while debt stays flat: interest alone does not force debt to grow.',
    settings: {
      newBorrowing: 5,
      repayment: 5,
      saving: 0,
      bankSpending: 100,
      deficit: 0,
      fedBuysNewDebt: false,
    },
  },
  {
    id: 'repay',
    name: 'Everyone repays',
    watch:
      'Nobody takes a new loan and mortgages are paid down fast. Private debt falls, but money ' +
      'falls with it: wages shrink and payments are missed. Tax revenue shrinks until it no longer ' +
      'covers the interest on government debt, which then grows.',
    settings: {
      newBorrowing: 0,
      repayment: 25,
      saving: 0,
      bankSpending: 100,
      deficit: 0,
      fedBuysNewDebt: false,
    },
  },
  {
    id: 'hoard',
    name: 'Bank keeps its income',
    watch:
      'The bank spends none of the interest it earns. Money drains into bank equity, wages shrink ' +
      'and after about ten years payments are missed. Then set new borrowing to 13% and go back ' +
      'to month 0: money holds up, but only because debt more than doubles in ten years.',
    settings: {
      newBorrowing: 5,
      repayment: 5,
      saving: 0,
      bankSpending: 0,
      deficit: 0,
      fedBuysNewDebt: false,
    },
  },
  {
    id: 'balanced',
    name: 'Balanced budget',
    watch:
      'The government spends no more than it takes in, so its debt stops growing. All new money ' +
      'now has to come from private borrowing.',
    settings: {
      newBorrowing: 8,
      repayment: 5,
      saving: 5,
      bankSpending: 80,
      deficit: 0,
      fedBuysNewDebt: false,
    },
  },
  {
    id: 'crunch',
    name: 'Credit crunch, government steps in',
    watch:
      'Private borrowing stops. The Treasury runs a larger deficit and the Fed ends up holding the ' +
      'new bills: government debt replaces private debt and keeps money from collapsing.',
    settings: {
      newBorrowing: 0,
      repayment: 10,
      saving: 5,
      bankSpending: 80,
      deficit: 900,
      fedBuysNewDebt: true,
    },
  },
  {
    id: 'ratehike',
    name: 'The Fed raises rates',
    watch:
      'The Fed now pays more on reserves than its fixed-rate holdings earn. It sends nothing to ' +
      'the Treasury and books its losses as a deferred asset, while the government pays more ' +
      'interest on its other bills.',
    policyRate: 5.4,
    settings: {
      newBorrowing: 8,
      repayment: 5,
      saving: 5,
      bankSpending: 80,
      deficit: 500,
      fedBuysNewDebt: false,
    },
  },
];

export const DEFAULT_SETTINGS: PolicySettings = EXPERIMENTS[0].settings;
