import fs from "node:fs/promises";
import path from "node:path";
import * as cheerio from "cheerio";
import { ORIGIN, COUNTRIES } from "./phones7/config.mjs";
import { createClient } from "./phones7/network.mjs";
import { parseBrandOptions, parseBrandListing, findNextPageUrl, parseMarketPriceIndex, findNextMarketPageUrl, parsePhoneMarketDetail } from "./phones7/parser.mjs";

const outputDir = path.resolve(process.env.OUTPUT_DIR || "output");
const delayMs = Math.max(2500, Number.parseInt(process.env.PHONES7_DELAY_MS || "2500", 10) || 2500);
const maxBrands = Math.max(0, Number.parseInt(process.env.PHONES7_MAX_BRANDS_PER_COUNTRY || "0", 10) || 0);
const startedAt = new Date().toISOString();
const errors = [], warnings = [], results = [], marketPhones = [], marketOffers = [], phoneDetails = [], detailOffers = [];
let client;
const get = url => client.get(url);
function isHardStop(error) { return /403|429|ROBOTS_DISALLOW/.test(String(error)); }
const nextPageUrl = findNextPageUrl;
try {
  client = await createClient(delayMs);
  for (const country of COUNTRIES) {
    const marketRoot = ORIGIN + "/" + country.path + "/prices/";
    console.log("[runner] Crawling complete market price index " + country.code + " from " + marketRoot);
    let marketUrl = marketRoot, marketPage = 1, marketComplete = true;
    const marketVisited = new Set();
    while (marketUrl && marketPage <= 100) {
      if (marketVisited.has(marketUrl)) { marketComplete = false; warnings.push({ countryCode: country.code, phase: "market_index", error: "MARKET_PAGINATION_CYCLE" }); break; }
      marketVisited.add(marketUrl);
      try {
        const html = await get(marketUrl);
        const parsed = parseMarketPriceIndex(html, marketUrl, country);
        if (!parsed.phones.length) { marketComplete = false; warnings.push({ countryCode: country.code, phase: "market_index", url: marketUrl, error: "NO_MARKET_INDEX_PHONES" }); break; }
        marketPhones.push(...parsed.phones); marketOffers.push(...parsed.offers);
        console.log(JSON.stringify({ phase: "market_index", country: country.code, page: marketPage, phones: parsed.phones.length, offers: parsed.offers.length, maxLinkedPage: parsed.maxLinkedPage }));
        marketUrl = findNextMarketPageUrl(html, marketUrl, marketPage + 1, country); marketPage++;
      } catch (error) {
        marketComplete = false; errors.push({ countryCode: country.code, phase: "market_index", url: marketUrl, error: String(error) });
        if (isHardStop(error)) throw error; break;
      }
    }
    if (marketPage > 100) { marketComplete = false; warnings.push({ countryCode: country.code, phase: "market_index", error: "MARKET_PAGE_LIMIT_REACHED" }); }
    if (!marketComplete) warnings.push({ countryCode: country.code, phase: "market_index", error: "MARKET_INDEX_INCOMPLETE" });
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
  const targetMap = new Map();
  for (const item of results) {
    const country = COUNTRIES.find(c => c.code === item.countryCode);
    if (!country) continue;
    const key = item.countryCode + "|" + item.sourceSlug;
    if (!targetMap.has(key)) {
      const indexed = marketPhones.find(p => p.countryCode === item.countryCode && p.sourceSlug === item.sourceSlug);
      const detailUrl = indexed ? indexed.sourceUrl : ORIGIN + "/" + country.path + "/prices/" + item.sourceSlug + country.priceSuffix + "/";
      targetMap.set(key, { country, sourceSlug: item.sourceSlug, detailUrl });
    }
  }
  for (const phone of marketPhones) {
    const country = COUNTRIES.find(c => c.code === phone.countryCode);
    const key = phone.countryCode + "|" + phone.sourceSlug;
    if (country && !targetMap.has(key)) targetMap.set(key, { country, sourceSlug: phone.sourceSlug, detailUrl: phone.sourceUrl });
  }
  console.log("[runner] Crawling individual phone price pages: " + targetMap.size);
  let detailNumber = 0;
  for (const target of targetMap.values()) {
    try {
      const html = await get(target.detailUrl);
      const parsed = parsePhoneMarketDetail(html, target.detailUrl, target.country);
      phoneDetails.push({ ...parsed, sourceSlug: target.sourceSlug, detailStatus: "fetched" });
      detailOffers.push(...parsed.offers.map(offer => ({ ...offer, sourceSlug: target.sourceSlug })));
    } catch (error) {
      phoneDetails.push({ countryCode: target.country.code, sourceSlug: target.sourceSlug, detailUrl: target.detailUrl, detailStatus: "failed", error: String(error), variants: [], offers: [] });
      warnings.push({ countryCode: target.country.code, phase: "phone_detail", sourceSlug: target.sourceSlug, error: String(error) });
      if (isHardStop(error)) throw error;
    }
    detailNumber++;
    if (detailNumber % 25 === 0) console.log(JSON.stringify({ phase: "phone_detail", processed: detailNumber, total: targetMap.size, offers: detailOffers.length }));
  }
} catch (error) {
  errors.push({ phase: "fatal", error: String(error) });
  console.error("[runner] stopped:", String(error));
}

const deduped = new Map();
for (const item of results) {
  const key = item.countryCode + "|" + item.sourceSlug;
  const previous = deduped.get(key);
  if (!previous || (previous.isSourcePriceStale === true && item.isSourcePriceStale !== true)) deduped.set(key, item);
}
const records = [...deduped.values()].sort((a, b) => a.countryCode.localeCompare(b.countryCode) || a.sourceSlug.localeCompare(b.sourceSlug));
const detailMap = new Map(phoneDetails.map(p => [p.countryCode + "|" + p.sourceSlug, p]));
const phoneMap = new Map();
for (const phone of marketPhones) phoneMap.set(phone.countryCode + "|" + phone.sourceSlug, phone);
for (const record of records) {
  const country = COUNTRIES.find(c => c.code === record.countryCode);
  const key = record.countryCode + "|" + record.sourceSlug;
  const detail = detailMap.get(key);
  const prior = phoneMap.get(key) || {};
  const detailUrl = ORIGIN + "/" + country.path + "/prices/" + record.sourceSlug + country.priceSuffix + "/";
  phoneMap.set(key, { ...prior, countryCode: record.countryCode, sourceSlug: record.sourceSlug, sourceTitle: prior.sourceTitle || record.sourceTitle, sourceUrl: prior.sourceUrl || detailUrl, brandSlug: record.brandSlug, sourceListingUrl: record.listingUrl, hasStoreOffers: Boolean(detail && detail.offers && detail.offers.length), offerCount: detail ? detail.offers.length : (prior.offerCount || 0), detailStatus: detail ? detail.detailStatus : "not_attempted", catalogStatus: detail && detail.offers.length ? "offers_found" : detail && detail.noStoreOffersMessage ? "no_store_offers" : detail && detail.detailStatus === "fetched" ? "no_offer_found" : "detail_unavailable" });
}
const allMarketPhones = [...phoneMap.values()].sort((a,b) => a.countryCode.localeCompare(b.countryCode) || a.sourceSlug.localeCompare(b.sourceSlug));
const offerMap = new Map();
const detailPhoneKeys = new Set(detailOffers.map(o => o.countryCode + "|" + o.sourceSlug));
for (const offer of detailOffers) {
  const key = [offer.countryCode, offer.sourceSlug, offer.variantKey, offer.storeUrl || offer.storeName || "", offer.priceHistoryUrl].join("|");
  if (!offerMap.has(key)) offerMap.set(key, offer);
}
for (const offer of marketOffers) {
  if (detailPhoneKeys.has(offer.countryCode + "|" + offer.sourceSlug)) continue;
  const key = [offer.countryCode, offer.sourceSlug, offer.variantKey, offer.storeUrl || offer.storeName || "", offer.priceHistoryUrl].join("|");
  if (!offerMap.has(key)) offerMap.set(key, offer);
}
const allMarketOffers = [...offerMap.values()].sort((a,b) => a.countryCode.localeCompare(b.countryCode) || a.sourceSlug.localeCompare(b.sourceSlug) || a.variantKey.localeCompare(b.variantKey));
const countryStatus = Object.fromEntries(COUNTRIES.map(country => {
  const countryRecords = records.filter(record => record.countryCode === country.code);
  const validPriceRecords = countryRecords.filter(record => record.currency === country.currency && Number.isFinite(record.priceMin) && Number.isFinite(record.priceMax));
  const staleLabelRecords = validPriceRecords.filter(record => record.isSourcePriceStale === true).length;
  const unverifiedPriceRecords = validPriceRecords.filter(record => record.isSourcePriceStale === null).length;
  if (!countryRecords.length) errors.push({ phase: "validation", countryCode: country.code, error: "NO_COUNTRY_RECORDS" });
  else if (!validPriceRecords.length) errors.push({ phase: "validation", countryCode: country.code, error: "NO_VALID_MARKET_PRICES" });
  return [country.code, {
    records: countryRecords.length,
    validPriceRecords: validPriceRecords.length,
    staleLabelRecords,
    unverifiedPriceRecords,
    priceFreshnessStatus: "unverified",
    sourceStaleLabelStatus: staleLabelRecords ? "stale_labels_detected" : "no_stale_label_detected",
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
  phoneDetails: {
    attempted: phoneDetails.length,
    fetched: phoneDetails.filter(p => p.detailStatus === "fetched").length,
    failed: phoneDetails.filter(p => p.detailStatus !== "fetched").length,
    variants: phoneDetails.reduce((n,p) => n + (p.variants ? p.variants.length : 0), 0),
    offersFromDetailPages: detailOffers.length
  },
  marketIndex: {
    phones: allMarketPhones.length,
    offers: allMarketOffers.length,
    phonesWithoutStoreOffers: allMarketPhones.filter(p => !p.hasStoreOffers).length,
    byCountry: Object.fromEntries(COUNTRIES.map(c => [c.code, {
      phones: allMarketPhones.filter(p => p.countryCode === c.code).length,
      offers: allMarketOffers.filter(o => o.countryCode === c.code).length,
      phonesWithoutStoreOffers: allMarketPhones.filter(p => p.countryCode === c.code && !p.hasStoreOffers).length
    }]))
  },
  staleLabelRecords: records.filter(r => r.isSourcePriceStale === true).length,
  unverifiedPriceRecords: records.filter(r => r.currency && Number.isFinite(r.priceMin) && Number.isFinite(r.priceMax) && r.isSourcePriceStale === null).length,
  priceFreshnessStatus: "unverified",
  rangeRecords: records.filter(r => r.isRange).length,
  ambiguousVariants: records.filter(r => r.variantAmbiguous).length,
  errors, warnings,
  complete: errors.length === 0 && warnings.length === 0
};
await fs.mkdir(outputDir, { recursive: true });
await fs.writeFile(path.join(outputDir, "phones7_market_prices.json"), JSON.stringify({ generatedAt: startedAt, source: ORIGIN, records }, null, 2) + "\n");
await fs.writeFile(path.join(outputDir, "phones7_market_catalog.json"), JSON.stringify({ generatedAt: startedAt, source: ORIGIN, phones: allMarketPhones }, null, 2) + "\n");
await fs.writeFile(path.join(outputDir, "phones7_market_offers.json"), JSON.stringify({ generatedAt: startedAt, source: ORIGIN, offers: allMarketOffers }, null, 2) + "\n");
await fs.writeFile(path.join(outputDir, "phones7_phone_details.json"), JSON.stringify({ generatedAt: startedAt, source: ORIGIN, phones: phoneDetails }, null, 2) + "\n");
await fs.writeFile(path.join(outputDir, "run-summary.json"), JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
if (!records.length || errors.length || warnings.length) process.exitCode = 1;
