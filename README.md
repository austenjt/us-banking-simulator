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
- Time passes a month at a time (one month, one year, or play, with a speed slider from half a month
  to twenty months a second): wages, taxes, loan payments, interest, government spending, T-bill
  sales and new loans, with no randomness
- Charts of total, private and government debt against the money supply, and of wages and missed
  payments, plus a readout of what repaying everything with a year of interest would take
- Experiments that set up a scenario and say what to watch, with sliders for new borrowing,
  repayment, saving, bank spending and the government deficit
- The Federal Reserve's rate on reserves (default 3.90%) can be changed at any time. The Fed's own
  holdings keep paying 3.90%, so a higher rate leaves it with losses, booked as a deferred asset
- Two banks: Customer 1 and the business bank at Bank A, Customer 2 and the primary dealer at
  Bank B. Paychecks, purchases, taxes and T-bill trades move reserves between them
- A bank short of reserves borrows them overnight from the other, at 0.05 above the rate on
  reserves, or from the Fed's discount window, at 0.10 above it. The other bank only lends to a
  borrower with enough capital. Overnight loans can also be made and repaid by hand
- A bank can sell loans to the other for reserves, at face value. The borrower's bank goes on
  collecting the payments and passes on the buyer's share
- The banks, the Fed and the Treasury show what they earned and spent over the last twelve months
- Borrowers default: six months behind (or a click) and the lender forecloses, cancelling the debt,
  keeping the home and taking the rest as a loss. A foreclosed borrower gets no mortgage for seven
  years
- A bank with equity of 2% of its assets or less fails and is reopened. What it owed the other bank
  overnight is lost first, which can bring that bank down too. With deposit insurance the government
  then pays, sparing deposits up to $250,000; without it, that bank's depositors take the loss
- The opening balance sheets balance, and every opening dollar traces back to a debt: $80,000 of
  mortgages and $40,000 of T-bills, of which the Fed holds $30,000 against the banks' reserves
- A business pays the customers' wages and earns the money back when they shop there. "Deposit
  profit" has both customers buy from it. It can borrow from its bank at 3 points above the rate on
  reserves, repaid over five years, prepay, or default and leave the bank the whole loss
- Customers pay their mortgages (fixed at 6%) each month and can prepay: principal destroys money,
  and interest stays out of circulation until the bank spends it
- Customers and the business pay taxes, and the Treasury spends on any of them
- T-bills cannot be redeemed early. As months pass they are rolled over, and only net new sales or
  retirements change hands; one can also be matured by hand on the Treasury card
- The primary dealer is a depositor, not a bank, so its trades with a bank or the Fed create or
  destroy deposits
- Each bank is limited by its capital, under one of two rules chosen in the header before the first
  action. The default is a leverage ratio (equity / total assets, minimum 8%): Bank A starts at
  10.4% and Bank B at 9.4%
- The other rule weighs assets by risk, with the current US standardized weights: reserves and
  T-bills count as nothing, overnight loans to the other bank as 20%, mortgages as 50%, or 100% once
  three payments behind, business loans as 100% (150% once past due) and foreclosed homes as 100%. A bank then needs total capital of 8% of the
  weighted assets and a leverage ratio of 4%, and 2.5 points more total capital before it may pay
  income out. The "Capital weighted by risk" experiment shows how much further lending can go
- A guided walkthrough, started from the header: fourteen steps from lending and repayment through
  payments, T-bills, central bank and interbank lending and a default, to ten years passing. Each
  step shades and numbers the balance sheet lines it changed, outlines the ones worth noticing
  because they did not, and says why. The controls are locked meanwhile, and leaving puts your own
  run back. The story is in [`walkthrough-steps.ts`](angular-app/src/app/services/walkthrough-steps.ts)
- A Reset button restores the opening balances
- Shared balance sheet components that show how much each value changed. The sections on each
  card start closed, showing their totals; click a heading to see its lines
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

1. Foreclosed homes stay on a bank's books; they are never sold, rented or revalued. Late in the
   "Banks keep their income" experiment, Bank A, funding unsold homes with borrowed reserves, loses
   money until it fails again and again
2. No prices, inflation or growth in output, so every amount is nominal
3. Depositors cannot move to the other bank, so there are no bank runs
4. Overnight loans are settled once a month, and banks keep no reserve buffer. The overnight rate
   is set just above the rate on reserves. In the real federal funds market most lending is by
   non-banks that cannot earn interest on reserves, so the rate can sit slightly below it
5. Each bank has one mortgage borrower, so a single default can take its whole capital. Real banks
   are limited in what they may lend to one borrower
6. T-bills have no term or discount: they pay interest monthly and are rolled over
7. All capital is common equity, so only the total capital ratio is shown: the lower common equity
   and Tier 1 minimums could never bind first. Nothing is charged for operational or market risk.
   A March 2026 proposal would weigh mortgages by loan-to-value; the app uses the current rule
8. Deposit insurance is paid by the government borrowing, and reopens the bank with 8% capital or
   so. The real FDIC fund is built from premiums on banks, with a credit line at the Treasury, and
   usually sells a failed bank to another one
