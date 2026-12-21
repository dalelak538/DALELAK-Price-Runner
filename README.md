# DALELAK Phones7 Price Runner

Production price collector for Egypt (EG), Saudi Arabia (SA), and the UAE (AE). GitHub Actions is the sole scheduled collector and Turso writer. Cloudflare is not part of this price-collection path.

## Daily production workflow

- Runs every day at 02:17 UTC (04:17 Egypt time during UTC+2).
- Can also be started manually from the Actions tab.
- Collects public Phones7 country brand listings and pagination.
- Runs parser checks and tests before collection.
- Matches collected source slugs only against existing, unique `phones7_catalog_prices.source_slug` rows for the same country.
- Writes accepted prices directly to the production Turso table using `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` repository Actions secrets.
- Keeps previous prices/history fields when a source record has no valid price; explicitly stale source prices are not imported.
- Saves collection output and a run artifact for audit.

## Required GitHub Actions secrets

Configure these repository secrets in **Settings → Secrets and variables → Actions**:

- `TURSO_DATABASE_URL`: production `dalelak-db` libSQL URL.
- `TURSO_AUTH_TOKEN`: token with write access to that database.

The workflow fails closed if either secret is missing or if no existing local phone row can be matched. It never creates schema, deletes rows, or clears prices.

## Important matching and freshness limits

This runner currently performs exact source-slug matching against existing production mappings. New/unmatched source phones are reported as skipped; they are not guessed into a Dalelak phone. A price listing has no reliable observation timestamp, so successful collection time is not represented as proof that the underlying price is fresh. Explicitly stale source labels are excluded. A valid newly collected price updates the current price and records the prior value when it changes.

## Local use

Requires Node.js 22.

```sh
npm install
npm run check
npm test
npm start
npm run sync:db
```

Database sync requires the two environment variables above. Never commit credentials.
