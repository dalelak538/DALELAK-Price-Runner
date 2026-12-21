# DALELAK Phones7 Price Runner

Standalone, read-only Phones7 collector for Egypt (EGP), Saudi Arabia (SAR), and the UAE (AED).

## Run

Requires Node.js 22:

```sh
npm install
npm run check
npm test
npm start
```

Outputs:
- `output/phones7_market_prices.json` — brand-listing price signals.
- `output/phones7_market_catalog.json` — union of phones discovered in the country brand listings and market-price index pages.
- `output/phones7_market_offers.json` — individual variant/store offers, preserving RAM, storage, color, retailer URL, and price-history URL where exposed by Phones7.
- `output/phones7_phone_details.json` — per-phone detail-page extraction, variant inventory, offer count, and fetch status.
- `output/run-summary.json` — country-level collection, detail-page, offer, error, and warning counts.

The daily GitHub Actions workflow runs at 02:17 UTC and can also be started manually. It uploads JSON artifacts for 14 days and does not commit generated data.

## Collection coverage

- Discovers country-specific brands and walks each brand listing's pagination.
- Crawls the country market-price index and its pagination.
- Builds a per-country phone queue from both discovery paths, then fetches each phone's country-specific price page.
- Extracts all visible retailer price-history links on each detail page and keeps each retailer/variant offer separate; does not collapse colors, RAM/storage variants, or stores into a single phone price.
- Records phones with no retailer offers and detail pages that could not be fetched, rather than silently omitting them.
- The collector's inventory is the union of Phones7's public country brand listings and its market-price index. It is not a guarantee that Phones7 itself lists every handset ever published on the site; coverage is reported from the pages successfully discovered in each run.

## Price freshness and safety

- A successful HTTP fetch or an unlabelled price is not proof that the retailer price is current. All collected retailer offers remain `priceFreshnessStatus: "unverified"` unless a reliable source observation timestamp can be extracted and validated.
- Explicit stale-price warnings on Phones7 are preserved separately from crawl completeness.
- Listing-level price ranges and official launch prices are not retailer offers.
- Checks `robots.txt` (fails closed if unavailable except HTTP 404/410), uses sequential requests at a minimum 2.5-second interval, and honors bounded `Retry-After`.
- Stops on HTTP 403 or 429. No proxy, identity rotation, CAPTCHA bypass, private API, or access-control evasion.
- No Turso, Cloudflare, production database, private catalog, or secrets are included.
- `generatedAt` is collection time, not the source's original price-observation date.

Set `PHONES7_MAX_BRANDS_PER_COUNTRY` only for diagnostic runs; any cap causes the output to be marked incomplete.
