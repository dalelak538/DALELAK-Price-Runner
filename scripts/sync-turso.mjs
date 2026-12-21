import fs from "node:fs/promises";
import path from "node:path";
import { createClient } from "@libsql/client";

const inputPath = path.resolve(process.env.PHONES7_OUTPUT_FILE || "output/phones7_market_prices.json");
const url = process.env.TURSO_DATABASE_URL;
const authToken = process.env.TURSO_AUTH_TOKEN;
if (!url || !authToken) throw new Error("TURSO_DATABASE_URL and TURSO_AUTH_TOKEN GitHub Actions secrets are required.");

const payload = JSON.parse(await fs.readFile(inputPath, "utf8"));
if (!Array.isArray(payload.records) || payload.records.length === 0) throw new Error("No collected records; refusing database sync.");
const allowed = new Map([["EG","EGP"],["SA","SAR"],["AE","AED"]]);
const client = createClient({ url, authToken });
const now = Date.now();
let matched = 0, updated = 0, skippedNoMatch = 0, skippedInvalid = 0, skippedStale = 0;
try {
  const existing = await client.execute("SELECT country_code, slug, source_slug, current_price, current_price_max FROM phones7_catalog_prices");
  const index = new Map();
  for (const row of existing.rows) {
    const key = String(row.country_code) + "|" + String(row.source_slug);
    const values = index.get(key) || [];
    values.push(row);
    index.set(key, values);
  }
  const writes = [];
  for (const item of payload.records) {
    const code = String(item.countryCode || "").toUpperCase();
    if (!allowed.has(code) || item.currency !== allowed.get(code) ||
        !Number.isFinite(item.priceMin) || !Number.isFinite(item.priceMax) ||
        item.priceMin <= 0 || item.priceMax < item.priceMin) {
      skippedInvalid++;
      continue;
    }
    if (item.isSourcePriceStale === true) {
      skippedStale++;
      continue;
    }
    const candidates = index.get(code + "|" + String(item.sourceSlug || "")) || [];
    if (candidates.length !== 1) {
      skippedNoMatch++;
      continue;
    }
    const local = candidates[0];
    matched++;
    writes.push({
      sql: `INSERT INTO phones7_catalog_prices
        (country_code, slug, source_slug, source_title, source_phone_url, source_listing_url,
         current_price, current_price_max, currency, price_basis, variant_label, ram_gb,
         storage_gb, match_confidence, fetched_at, previous_price, previous_price_max,
         previous_recorded_at, price_status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1.0, ?, NULL, NULL, NULL, ?)
        ON CONFLICT(country_code, slug) DO UPDATE SET
          source_slug=excluded.source_slug,
          source_title=excluded.source_title,
          source_phone_url=excluded.source_phone_url,
          source_listing_url=excluded.source_listing_url,
          previous_price=CASE WHEN phones7_catalog_prices.current_price IS NOT NULL AND phones7_catalog_prices.current_price IS NOT excluded.current_price THEN phones7_catalog_prices.current_price ELSE phones7_catalog_prices.previous_price END,
          previous_price_max=CASE WHEN phones7_catalog_prices.current_price_max IS NOT NULL AND phones7_catalog_prices.current_price_max IS NOT excluded.current_price_max THEN phones7_catalog_prices.current_price_max ELSE phones7_catalog_prices.previous_price_max END,
          previous_recorded_at=CASE WHEN phones7_catalog_prices.current_price IS NOT NULL AND phones7_catalog_prices.current_price IS NOT excluded.current_price THEN phones7_catalog_prices.fetched_at ELSE phones7_catalog_prices.previous_recorded_at END,
          current_price=COALESCE(excluded.current_price, phones7_catalog_prices.current_price),
          current_price_max=COALESCE(excluded.current_price_max, phones7_catalog_prices.current_price_max),
          currency=excluded.currency,
          price_basis=excluded.price_basis,
          variant_label=COALESCE(excluded.variant_label, phones7_catalog_prices.variant_label),
          ram_gb=COALESCE(excluded.ram_gb, phones7_catalog_prices.ram_gb),
          storage_gb=COALESCE(excluded.storage_gb, phones7_catalog_prices.storage_gb),
          match_confidence=MAX(phones7_catalog_prices.match_confidence, excluded.match_confidence),
          fetched_at=excluded.fetched_at,
          price_status=excluded.price_status`,
      args: [
        code, String(local.slug), String(item.sourceSlug), String(item.sourceTitle || item.sourceSlug),
        String(item.sourceUrl), String(item.listingUrl), item.priceMin, item.priceMax,
        item.currency, String(item.priceBasis || "market_range"), item.variantLabel || null,
        Number.isInteger(item.ramGb) ? item.ramGb : null,
        Number.isInteger(item.storageGb) ? item.storageGb : null,
        now, "تم التحديث من GitHub Actions؛ تاريخ السعر لدى المصدر غير متحقق",
      ],
    });
  }
  if (!writes.length) throw new Error("No source records matched existing Dalelak phone rows; database was not changed.");
  const tx = await client.transaction("write");
  try {
    for (const statement of writes) {
      await tx.execute(statement);
      updated++;
    }
    await tx.commit();
  } catch (error) {
    await tx.rollback().catch(() => undefined);
    throw error;
  }
  console.log(JSON.stringify({
    sourceRecords: payload.records.length, matched, updated, skippedNoMatch,
    skippedInvalid, skippedStale, fetchedAt: new Date(now).toISOString(),
    freshness: "unverified; source listing has no reliable observation timestamp",
  }, null, 2));
} finally {
  await client.close();
}
