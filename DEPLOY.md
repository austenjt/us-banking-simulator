# Deployment Guide

## Overview

The app is an Angular 22 SPA located in `angular-app/`. It is deployed to **Azure Static Web Apps** (free tier) using the Azure SWA CLI.

- **Live URL:** https://kind-beach-06ba7921e.2.azurestaticapps.net
- **Azure resource:** `us-banking-simulator` in resource group `us-banking-sim-rg` (West US 2)
- **Subscription:** jtahome

---

## Prerequisites

| Tool | Install |
|------|---------|
| Node.js (`^22.22.3`, `^24.15.0` or `>=26`) + npm | https://nodejs.org |
| Azure CLI | `brew install azure-cli` |
| Azure SWA CLI | `npm install -g @azure/static-web-apps-cli` |

Log in to Azure before deploying:
```bash
az login
```

---

## Build

```bash
cd angular-app
DO_NOT_TRACK=1 npm ci     # clean install from the lock file
npm test -- --watch=false
npm run build
```

Output is written to `angular-app/dist/angular-app/browser/`.

---

## Deploy

Get the deployment token from Azure:
```bash
az staticwebapp secrets list \
  --name us-banking-simulator \
  --resource-group us-banking-sim-rg \
  --query "properties.apiKey" \
  --output tsv
```

Then deploy:
```bash
cd angular-app
swa deploy dist/angular-app/browser \
  --deployment-token "<token from above>" \
  --env production
```

---

## One-liner (build + deploy)

```bash
cd angular-app && npm run build && swa deploy dist/angular-app/browser \
  --deployment-token "<token>" \
  --env production
```

---

## Re-creating the Azure resources from scratch

If the Static Web App needs to be recreated:

```bash
# Create resource group (skip if it already exists)
az group create --name us-banking-sim-rg --location westus2

# Create the Static Web App
az staticwebapp create \
  --name us-banking-simulator \
  --resource-group us-banking-sim-rg \
  --location westus2 \
  --sku Free
```

Then follow the deploy steps above.

---

## Notes

- `@openuidev/lang-core` has an install script that sends pseudonymous telemetry to OpenUI. Set `DO_NOT_TRACK=1` (or `OPENUI_TELEMETRY_DISABLED=1`) wherever dependencies are installed, including CI.
- The OpenUI packages are pinned to exact versions. `@openuidev/angular-lang` 0.4 works with `@openuidev/lang-core` 0.4, so do not upgrade `lang-core` to 1.x on its own.
- The build warns that `ci-info`, a `lang-core` dependency, is not an ES module. The build still succeeds.
- `angular-app/public/staticwebapp.config.json` configures Azure to serve `index.html` for all routes (required for SPAs).
- The deployment token is a secret — do not commit it to source control.
- To set up automatic deploys on `git push`, link the GitHub repo under **Azure Portal → Static Web App → Deployment → GitHub Actions**.
