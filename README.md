# DALELAK Phones7 Price Runner

Standalone read-only collector for Phones7 public handset listing prices in Egypt (EGP), Saudi Arabia (SAR), and the UAE (AED).

## Run
Requires Node.js 22:
```sh
npm install
npm test
npm start
```
Outputs: `output/phones7_market_prices.json` and `output/run-summary.json`.

The daily GitHub Actions workflow runs at 02:17 UTC and can also be started manually. It uploads JSON artifacts for 14 days and does not commit generated data.

## Collection and safety
- Discovers each market's brands from its country landing-page dropdown (`select#cat`, preferring `select#cat.phs7-postform`), then follows the brand listing pagination.
- Parses `article.aps-products`, `p.phshpr strong` / `p.phshpr55 strong`, and `span.ostcurrency`.
- Preserves single prices and ranges, rejects cross-market currencies, detects explicit stale-price labels, and does not guess ambiguous RAM/storage.
- The run summary reports crawl completeness separately from price freshness. Listing pages do not provide a reliable observation date, so `priceFreshnessStatus` is always `unverified`. `isSourcePriceStale: true` means the source explicitly labels the price old; `null` means no stale label was found, not that the price is current. Consumers must not publish these records as verified current prices without a separate dated verification step.
- Checks `robots.txt` (fails closed if unavailable except HTTP 404/410), uses sequential requests at a minimum 2.5-second interval, and honors `Retry-After` for bounded transient retries.
- Stops on HTTP 403 or 429. No proxy, identity rotation, CAPTCHA bypass, private API, or access-control evasion.
- No Turso, Cloudflare, production database, private catalog, or secrets are included.
- `generatedAt` is collection time, not the source's original price-observation date. Listing ranges are not retailer offers.

Set `PHONES7_MAX_BRANDS_PER_COUNTRY` only for diagnostic runs; any cap causes the output to be marked incomplete.
