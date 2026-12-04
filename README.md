# us-banking-simulator

A simulation of US Banking system.  Inspired by Lyn Alden's book Broken Money ch.15

# Info

![App Screenshot](app.png)

## Temporary site url

https://kind-beach-06ba7921e.2.azurestaticapps.net/

# Versions

## v1 - 01/30/2025

Version one has some problems:

1. Not keeping track of t-bill counts when individuals buy them
2. Still missing feature:  banks selling loan to each other for reserves
3. Needs an additional bank branch in simulation
4. Needs 3 bank customers on the simulation

## v2 - 03/20/2025

Version has the following issues I want to improve on next version:

1. Support for some Open Market Operations
2. Display "total sandbox debt" at the top.  Need to figure out how to calculate this.
3. If reserve buys then sells T-Bills, they end up with a lot more cash than when they started.

## angular-app - March 2026

The current version, in [`angular-app/`](angular-app/). Refactored in December 2026:

- Angular 22, with the simulation state held in signals
- The dashboard is a hand-written [OpenUI](https://www.openui.com/) Lang layout
  ([`dashboard.ts`](angular-app/src/app/openui/dashboard.ts)); no model or backend is involved
- Time passes a month at a time (one month, one year, or play): wages, taxes, loan payments,
  interest, government spending, T-bill sales and new loans, with no randomness
- Charts of total, private and government debt against the money supply, and of wages and missed
  payments, plus a readout of what repaying everything with a year of interest would take
- Experiments that set up a scenario and say what to watch, with sliders for new borrowing,
  repayment, saving, bank spending and the government deficit
- The Federal Reserve's rate on reserves (default 3.90%) can be changed at any time. The Fed's own
  holdings keep paying 3.90%, so a higher rate leaves it with losses, booked as a deferred asset
- The bank, the Fed and the Treasury show what they earned and spent over the last twelve months
- Borrowers default: six months behind (or a click) and the bank forecloses, cancelling the debt,
  keeping the home and taking the rest as a loss. A foreclosed borrower gets no mortgage for seven
  years
- A bank with equity of 2% of its assets or less fails and is reopened. With deposit insurance the
  government pays, sparing deposits up to $250,000; without it, depositors take the loss
- The opening balance sheets balance, and every opening dollar traces back to a debt: $80,000 of
  mortgages and $40,000 of T-bills, of which the Fed holds $30,000 against the bank's reserves
- A business pays the customers' wages and earns the money back when they shop there
- Customers pay their mortgages (fixed at 6%) each month and can prepay: principal destroys money,
  and interest stays out of circulation until the bank spends it
- Customers and the business pay taxes, and the Treasury spends on any of them
- T-bills cannot be redeemed early. As months pass they are rolled over, and only net new sales or
  retirements change hands; one can also be matured by hand on the Treasury card
- The primary dealer is a depositor at the bank, so its trades with the bank or the Fed create or
  destroy deposits
- The bank is limited by a leverage ratio (equity / total assets, minimum 8% by default) and starts
  at 10%
- A Reset button restores the opening balances
- Shared balance sheet components that show how much each value changed
- Responsive layout, from desktop to mobile

To run it (Node.js `^22.22.3`, `^24.15.0` or `>=26`):

```bash
cd angular-app
npm install
npm start
```

Then open http://localhost:4200. Run the tests with `npm test`.

## Debt and money in this model

Total debt is not forced to grow. If every dollar of income is spent again and new loans only
replace repaid ones, interest is paid for fifty years while debt stays flat (the "Perfect
recirculation" experiment). Debt has to grow to keep money constant when lenders keep what they
earn, when people save, or when interest on government debt is not returned to the economy. The
monthly rules are in [`engine.ts`](angular-app/src/app/simulation/engine.ts).

Known issues:

1. Foreclosed homes stay on the bank's books; they are never sold, rented or revalued
2. No prices, inflation or growth in output, so every amount is nominal
3. There is one bank, so payments between customers never move reserves, and there are no bank runs
4. T-bills have no term or discount: they pay interest monthly and are rolled over
5. Deposit insurance is paid by the government borrowing, and reopens the bank with 8% capital or
   so. The real FDIC fund is built from premiums on banks, with a credit line at the Treasury, and
   usually sells a failed bank to another one
