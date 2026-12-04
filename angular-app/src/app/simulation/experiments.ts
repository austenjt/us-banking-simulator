import type { CapitalRegime, PolicySettings } from '../models/simulation.models';

export interface Experiment {
  id: string;
  name: string;
  watch: string; // what to look for while it runs
  settings: PolicySettings;
  policyRate?: number; // rate on reserves to start with, if not the opening one
  capitalRegime?: CapitalRegime; // if not the leverage ratio
}

/** The behaviour shared by experiments that do not say otherwise. */
const USUAL = { jobLoss: false, homeValue: 70, depositInsurance: true };

export const EXPERIMENTS: readonly Experiment[] = [
  {
    id: 'typical',
    name: 'Typical economy',
    watch:
      'Borrowing runs ahead of repayment, the government runs a deficit and the banks keep some ' +
      'income. Total debt climbs, and money climbs with it, but more slowly. The dealer pays for ' +
      'new T-bills from Bank B and the government spends at Bank A, so in its fourth year Bank B ' +
      'runs out of reserves and borrows them back overnight. Once the dealer has no money left, ' +
      'the Fed ends up holding the new bills.',
    settings: {
      ...USUAL,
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
      ...USUAL,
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
      'falls with it: wages shrink, payments are missed and after seven years a borrower loses ' +
      'their home. In the third year Bank A runs short of reserves and borrows from Bank B. Tax ' +
      'revenue shrinks until it no longer covers the interest on government debt, which then grows.',
    settings: {
      ...USUAL,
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
    name: 'Banks keep their income',
    watch:
      'The banks spend none of the interest they earn. Money drains into bank equity, wages shrink ' +
      'and after about ten years both borrowers default; the banks have kept enough to absorb it. ' +
      'Set new borrowing to 13% and go back to month 0: money holds up, but only because debt more ' +
      'than doubles in ten years. Or value foreclosed homes at 0%: Bank A fails, and Bank B loses ' +
      'what it had lent it overnight.',
    settings: {
      ...USUAL,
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
      ...USUAL,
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
      ...USUAL,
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
      ...USUAL,
      newBorrowing: 8,
      repayment: 5,
      saving: 5,
      bankSpending: 80,
      deficit: 500,
      fedBuysNewDebt: false,
    },
  },
  {
    id: 'jobloss',
    name: 'A borrower loses their job',
    watch:
      'Customer 1 earns nothing, lives on savings, then misses payments. After six months behind, ' +
      'Bank A takes the home and cancels the loan. The loss is more than its capital, so it ' +
      'fails: deposit insurance makes depositors whole and the government borrows to pay. Money ' +
      'still drops, as savers buy the new T-bills. Go back to month 0 and untick deposit ' +
      'insurance to see who pays instead, or value homes at 90% and watch Bank A survive but ' +
      'keep all its income while it rebuilds capital.',
    settings: {
      ...USUAL,
      jobLoss: true,
      homeValue: 60,
      newBorrowing: 8,
      repayment: 5,
      saving: 5,
      bankSpending: 80,
      deficit: 500,
      fedBuysNewDebt: false,
    },
  },
  {
    id: 'riskweighted',
    name: 'Capital weighted by risk',
    watch:
      'Borrowing is fast, and a mortgage now counts only half against capital. In its fourth year ' +
      'Bank A drops below an 8% leverage ratio and goes on lending, and by the twentieth Bank B ' +
      'is down to the buffer that limits payouts. Go back to month 0 and set the capital rule to ' +
      'the leverage ratio: loans are then refused from the fourth year, and after twenty years ' +
      'private debt is about a third lower.',
    capitalRegime: 'riskWeighted',
    settings: {
      ...USUAL,
      newBorrowing: 20,
      repayment: 5,
      saving: 5,
      bankSpending: 80,
      deficit: 500,
      fedBuysNewDebt: false,
    },
  },
];

export const DEFAULT_SETTINGS: PolicySettings = EXPERIMENTS[0].settings;
