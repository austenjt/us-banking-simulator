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
- The Federal Reserve's rate on reserves (default 3.90%) can be changed at any time, and paying a
  year of interest credits the bank with new reserves, which the Fed books as a deferred asset
- The opening balance sheets balance, and every opening dollar traces back to a debt: $80,000 of
  mortgages and $40,000 of T-bills, of which the Fed holds $30,000 against the bank's reserves
- A business pays the customers' wages and earns the money back when they shop there
- Customers repay their mortgages (fixed at 6%): principal destroys money, and interest stays out of
  circulation until the bank spends it
- Customers and the business pay taxes, and the Treasury spends on any of them
- T-bills cannot be redeemed early; they are repaid from the Treasury's account when they mature,
  which is triggered by hand on the Treasury card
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

Known issues:

1. There is no passage of time: interest on reserves and on loans is charged a year at a time, as
   often as a button is pressed, and T-bills mature only by hand
2. T-bills pay no interest, and the Fed earns nothing on its assets
3. Loans cannot default
