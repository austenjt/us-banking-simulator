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
  year of interest credits the bank with new reserves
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

1. A customer's T-bill purchase can issue a new T-bill and then be denied for insufficient deposits
2. The Federal Reserve starts with $70,000 of reserve liabilities and no matching assets
