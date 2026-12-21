import fs from "node:fs/promises";
import path from "node:path";
import * as cheerio from "cheerio";
import { ORIGIN, COUNTRIES } from "./phones7/config.mjs";
import { createClient } from "./phones7/network.mjs";
import { parseBrandOptions, parseBrandListing, findNextPageUrl } from "./phones7/parser.mjs";

const outputDir = path.resolve(process.env.OUTPUT_DIR || "output");
const delayMs = Math.max(2500, Number.parseInt(process.env.PHONES7_DELAY_MS || "2500", 10) || 2500);
const maxBrands = Math.max(0, Number.parseInt(process.env.PHONES7_MAX_BRANDS_PER_COUNTRY || "0", 10) || 0);
const startedAt = new Date().toISOString();
const errors = [], warnings = [], results = [];
let client;
const get = url => client.get(url);
function isHardStop(error) { return /403|429|ROBOTS_DISALLOW/.test(String(error)); }
const nextPageUrl = findNextPageUrl;
try {
  client = await createClient(delayMs);
  for (const country of COUNTRIES) {
    console.log("[runner] Discovering " + country.code + " brands from " + country.rootPath);
    const rootUrl = ORIGIN + country.rootPath;
    const rootHtml = await get(rootUrl);
    let brands = parseBrandOptions(rootHtml, rootUrl, country);
    if (maxBrands && brands.length > maxBrands) {
      warnings.push({ countryCode: country.code, error: "BRAND_CAP_APPLIED", discovered: brands.length, cap: maxBrands });
      brands = brands.slice(0, maxBrands);
    }
    if (!brands.length) throw new Error("NO_BRANDS_DISCOVERED_" + country.code);

    for (const brand of brands) {
      let url = brand.url, pages = 0, complete = true, declaredCount = null, totalPages = null;
      const visited = new Set();
      while (url) {
        if (visited.has(url)) {
          complete = false;
          warnings.push({ countryCode: country.code, brand: brand.brandSlug, error: "PAGINATION_CYCLE" });
          break;
        }
        visited.add(url);
        try {
          const html = await get(url);
          const parsed = parseBrandListing(html, url, country);
          pages++;
          declaredCount = parsed.declaredProductCount ?? declaredCount;
          totalPages = parsed.totalPages ?? totalPages;
          for (const product of parsed.products) results.push({ ...product, brandSlug: brand.brandSlug, generatedAt: startedAt });
          url = nextPageUrl(html, url, parsed.pageNumber + 1);
          if (!url && parsed.totalPages && parsed.pageNumber < parsed.totalPages) {
            complete = false;
            warnings.push({ countryCode: country.code, brand: brand.brandSlug, error: "NEXT_PAGE_LINK_MISSING", page: parsed.pageNumber, totalPages: parsed.totalPages });
          }
        } catch (error) {
          complete = false;
          errors.push({ countryCode: country.code, brand: brand.brandSlug, url, error: String(error) });
          if (isHardStop(error)) throw error;
          break;
        }
      }
      if (!complete) warnings.push({ countryCode: country.code, brand: brand.brandSlug, error: "BRAND_INCOMPLETE" });
      console.log(JSON.stringify({ country: country.code, brand: brand.brandSlug, pages, declaredCount, totalPages, complete }));
    }
  }
} catch (error) {
  errors.push({ phase: "fatal", error: String(error) });
  console.error("[runner] stopped:", String(error));
}

const deduped = new Map();
for (const item of results) {
  const key = item.countryCode + "|" + item.sourceSlug;
  const previous = deduped.get(key);
  if (!previous || (previous.isSourcePriceStale && !item.isSourcePriceStale)) deduped.set(key, item);
}
const records = [...deduped.values()].sort((a, b) => a.countryCode.localeCompare(b.countryCode) || a.sourceSlug.localeCompare(b.sourceSlug));
const countryStatus = Object.fromEntries(COUNTRIES.map(country => {
  const countryRecords = records.filter(record => record.countryCode === country.code);
  const validPriceRecords = countryRecords.filter(record => record.currency === country.currency && Number.isFinite(record.priceMin) && Number.isFinite(record.priceMax));
  const freshPriceRecords = validPriceRecords.filter(record => !record.isSourcePriceStale).length;
  const staleRecords = countryRecords.filter(record => record.isSourcePriceStale).length;
  const freshnessRatePct = validPriceRecords.length ? Number((freshPriceRecords / validPriceRecords.length * 100).toFixed(1)) : 0;
  if (!countryRecords.length) errors.push({ phase: "validation", countryCode: country.code, error: "NO_COUNTRY_RECORDS" });
  else if (!validPriceRecords.length) errors.push({ phase: "validation", countryCode: country.code, error: "NO_VALID_MARKET_PRICES" });
  return [country.code, {
    records: countryRecords.length,
    validPriceRecords: validPriceRecords.length,
    freshPriceRecords,
    staleRecords,
    freshnessRatePct,
    freshnessStatus: staleRecords ? (freshPriceRecords ? "degraded" : "blocked") : "fresh",
    complete: countryRecords.length > 0 && validPriceRecords.length > 0 &&
      !errors.some(error => error.countryCode === country.code) &&
      !warnings.some(warning => warning.countryCode === country.code)
  }];
}));
const summary = {
  startedAt, finishedAt: new Date().toISOString(), source: ORIGIN, countries: COUNTRIES.map(c => c.code),
  records: records.length,
  byCountry: Object.fromEntries(COUNTRIES.map(c => [c.code, records.filter(r => r.countryCode === c.code).length])),
  countryStatus,
  freshPriceRecords: records.filter(r => r.currency && Number.isFinite(r.priceMin) && Number.isFinite(r.priceMax) && !r.isSourcePriceStale).length,
  staleRecords: records.filter(r => r.isSourcePriceStale).length,
  freshnessRatePct: records.filter(r => r.currency && Number.isFinite(r.priceMin) && Number.isFinite(r.priceMax)).length
    ? Number((records.filter(r => r.currency && Number.isFinite(r.priceMin) && Number.isFinite(r.priceMax) && !r.isSourcePriceStale).length / records.filter(r => r.currency && Number.isFinite(r.priceMin) && Number.isFinite(r.priceMax)).length * 100).toFixed(1))
    : 0,
  freshnessStatus: records.some(r => r.isSourcePriceStale) ? "degraded" : "fresh",
  rangeRecords: records.filter(r => r.isRange).length,
  ambiguousVariants: records.filter(r => r.variantAmbiguous).length,
  errors, warnings,
  complete: errors.length === 0 && warnings.length === 0
};
await fs.mkdir(outputDir, { recursive: true });
await fs.writeFile(path.join(outputDir, "phones7_market_prices.json"), JSON.stringify({ generatedAt: startedAt, source: ORIGIN, records }, null, 2) + "\n");
await fs.writeFile(path.join(outputDir, "run-summary.json"), JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
if (!records.length || errors.length || warnings.length) process.exitCode = 1;
