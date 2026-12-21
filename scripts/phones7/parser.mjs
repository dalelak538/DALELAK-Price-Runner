import * as cheerio from "cheerio";
import { normalizeDigits } from "./normalize.mjs";
const CURRENCY={EG:/جنيه\s*مصري|جنيه|EGP/i,SA:/ريال\s*سعودي|ريال|SAR/i,AE:/درهم\s*اماراتي|درهم\s*إماراتي|درهم|AED/i};
function trusted(href,base){try{const u=new URL(href,base);if(u.protocol!=="https:"||!["phones7.com","www.phones7.com"].includes(u.hostname)||u.username||u.password||u.port||u.search)return null;u.hostname="phones7.com";u.hash="";return u.toString()}catch{return null}}
function numbers(text){return (normalizeDigits(String(text||"")).replace(/[٬،]/g,",").replace(/٫/g,".").match(/\d[\d,\s]*(?:\.\d+)?/g)||[]).map(x=>Number(x.replace(/[\s,]/g,""))).filter(x=>Number.isFinite(x)&&x>0&&x<=2000000)}
function price(text){const s=String(text||"").trim(),p=numbers(s);if(!p.length||p.length>2)return null;const range=/(?:من|الى|إلى|[-–—])/u.test(s)&&p.length===2;if(p.length===2&&!range)return null;return{min:p.length===1?p[0]:Math.min(...p),max:p.length===1?p[0]:Math.max(...p),isRange:p.length===2&&p[0]!==p[1]}}
function variant($,article,country){const lines=article.find("p").toArray().map(n=>$(n).text().replace(/\s+/g," ").trim()),line=lines.find(x=>/متوسط\s+سعر\s+السوق/u.test(x))||"";if(!line)return{label:null,ramGb:null,storageGb:null,ambiguous:false};const s=line.replace(/^.*?متوسط\s+سعر\s+السوق/u,""),pair=s.match(/(\d+)\s+(.+?)\s*\/\s*(\d+)\s+(.+?)(?:\s+جيجا\s*رام|\s+ج\.?\s*ب|\s+GB\s*RAM)/iu),market=country.code==="EG"?/مصر/u:country.code==="SA"?/السعودية/u:/الامارات|الإمارات/u;let ram=null;if(pair){if(market.test(pair[2]))ram=pair[1];else if(market.test(pair[4]))ram=pair[3];else if(/باقي\s+الدول/u.test(pair[2]))ram=pair[1];else if(/باقي\s+الدول/u.test(pair[4]))ram=pair[3]}else{const m=s.match(/(\d+)\s*(?:جيجا\s*رام|ج\.?\s*ب|GB\s*RAM)/iu);if(m&&!/\d+\s*(?:او|أو)\s*\d+\s*(?:جيجا\s*رام|ج\.?\s*ب|GB\s*RAM)/iu.test(s))ram=m[1]}const ambStorage=/\d+\s*(?:او|أو)\s*\d+\s*(?:جيجا\s*(?:ذاكرة|داخلي)|ج\.?\s*ب\s*(?:ذاكرة|داخلي)|GB\s*(?:storage|ROM))/iu.test(s),storage=ambStorage?null:s.match(/(\d+)\s*(?:جيجا\s*(?:ذاكرة|داخلي)|ج\.?\s*ب\s*(?:ذاكرة|داخلي)|GB\s*(?:storage|ROM))/iu),ambRam=/\d+\s*(?:او|أو)\s*\d+\s*(?:جيجا\s*رام|ج\.?\s*ب|GB\s*RAM)/iu.test(s);return{label:line,ramGb:ram?Number(normalizeDigits(ram)):null,storageGb:storage?Number(normalizeDigits(storage[1])):null,ambiguous:ambRam||ambStorage||Boolean(pair&&!ram)}}
function card($,url,c,article){const a=article.find("h2.entry-title a").first(),sourceUrl=trusted(a.attr("href"),url);if(!sourceUrl)return null;const parts=new URL(sourceUrl).pathname.replace(/\/+$/,"").split("/").filter(Boolean);if(parts.length!==1||!/^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(parts[0]))return null;const pt=article.find("p.phshpr strong,p.phshpr55 strong").first().text().trim(),ct=article.find("span.ostcurrency").first().text().trim(),p=price(pt),currencyOk=CURRENCY[c.code].test(ct||pt),v=variant($,article,c),paragraphs=article.find("p").toArray().map(n=>$(n).text().replace(/\s+/g," ").trim()),all=[article.find("h2").text(),...paragraphs].join(" ").replace(/\s+/g," ").trim(),basis=/السعر\s+الرسمي\s+وقت\s+الاصدار|السعر\s+الرسمي\s+وقت\s+الإصدار/u.test(all)?"official_launch":/متوسط\s+سعر\s+السوق/u.test(all)?"market_average":p?.isRange?"market_range":"listed_price";return{countryCode:c.code,sourceTitle:a.text().replace(/\s+/g," ").trim(),sourceSlug:parts[0],sourceUrl,listingUrl:url,priceText:pt,currencyText:ct,currency:currencyOk&&p?c.currency:null,priceMin:currencyOk&&p?p.min:null,priceMax:currencyOk&&p?p.max:null,isRange:currencyOk&&p?p.isRange:null,isSourcePriceStale:paragraphs.some(text=>text.includes("قديم")||/(?:غير\s+محدث|غير\s+محدّث)/u.test(text))?true:null,priceBasis:basis,variantLabel:v.label,ramGb:v.ramGb,storageGb:v.storageGb,variantAmbiguous:v.ambiguous}}
export function parseBrandOptions(html, rootUrl, country) {
  const $ = cheerio.load(html);
  const select = $("select#cat.phs7-postform").first().length
    ? $("select#cat.phs7-postform").first()
    : $("select#cat").first();
  if (!select.length) throw new Error("PHONES7_BRAND_SELECTOR_NOT_FOUND_" + country.code);
  const rootSlug = country.rootSlug;
  const brands = new Map();
  select.find("option").each((_, option) => {
    const slug = String($(option).attr("value") || "").trim().replace(/^\/+|\/+$/g, "").toLowerCase();
    const label = $(option).text().replace(/\s+/g, " ").trim();
    if (!slug || slug === "-1" || slug === rootSlug) return;
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return;
    if (/(^|[-_])(ipad|tablets?)([-_]|$)/i.test(slug) || slug.includes("tablet") || slug.includes("ipad")) return;
    brands.set(slug, { countryCode: country.code, brandSlug: slug, label, url: "https://phones7.com/" + country.path + "/" + slug + "/" });
  });
  return [...brands.values()];
}

export function findNextPageUrl(html,currentUrl,pageNumber){const $=cheerio.load(html),currentPath=new URL(currentUrl).pathname.replace(/\/page\/\d+\/?$/,"").replace(/\/+$/,""),expected=currentPath+"/page/"+pageNumber+"/";let found=null;$("a[href]").each((_,n)=>{const href=trusted($(n).attr("href"),currentUrl);if(!href)return;const u=new URL(href);if(u.pathname===expected)found=u.toString()});return found}
export function parseBrandListing(html,pageUrl,c){const $=cheerio.load(html);if(!new URL(pageUrl).pathname.startsWith("/"+c.path+"/"))throw Error("LISTING_OUTSIDE_COUNTRY");const products=[];$("article.aps-products").each((_,n)=>{const x=card($,pageUrl,c,$(n));if(x)products.push(x)});const label=$(".phpaggey1").first().text().replace(/\s+/g," ").trim(),pm=normalizeDigits(label).match(/صفحة\s*(\d+)\s*من\s*(\d+)/u),count=normalizeDigits($(".shrright9m").first().text()).match(/(\d+)\s*(?:هاتف|موبايل|جوال)/u),links=[];$("a[href]").each((_,n)=>{const href=trusted($(n).attr("href"),pageUrl);if(!href)return;const u=new URL(href),base=new URL(pageUrl).pathname.replace(/\/page\/\d+\/?$/,"").replace(/\/+$/,"");if(u.origin==="https://phones7.com"&&u.pathname.startsWith(base+"/page/")&&!u.search)links.push(u.toString())});return{pageNumber:pm?Number(pm[1]):1,totalPages:pm?Number(pm[2]):null,declaredProductCount:count?Number(count[1]):null,products,pageLinks:links}}


const MARKET_CURRENCY = {
  EG: /جنيه\s*مصري|جنيه|EGP/i,
  SA: /ريال\s*سعودي|ريال|SAR/i,
  AE: /درهم\s*اماراتي|درهم\s*إماراتي|درهم|AED/i
};
const MARKET_PAGE_PATH = { EG: "/eg/prices/", SA: "/sa/prices/", AE: "/uae/prices/" };

function marketPrice(text, country) {
  const normalized = normalizeDigits(String(text || "")).replace(/[٬،]/g, ",").replace(/٫/g, ".");
  const currency = MARKET_CURRENCY[country.code];
  const match = currency.exec(normalized);
  if (!match) return { price: null, previousPrice: null };
  const before = normalized.slice(0, match.index);
  const after = normalized.slice(match.index + match[0].length);
  const beforeMatches = [...before.matchAll(/(\d[\d,\s]*(?:\.\d+)?)/g)];
  const afterMatch = after.match(/^\s*(\d[\d,\s]*(?:\.\d+)?)/);
  const parse = value => {
    if (!value) return null;
    const n = Number(value.replace(/[\s,]/g, ""));
    return Number.isFinite(n) && n > 0 && n <= 2000000 ? n : null;
  };
  return {
    price: parse(beforeMatches.at(-1)?.[1] || ""),
    previousPrice: parse(afterMatch?.[1] || "")
  };
}

function marketVariant(text) {
  const s = normalizeDigits(String(text || "")).replace(/\s+/g, " ").trim();
  const pick = patterns => {
    for (const pattern of patterns) {
      const m = s.match(pattern);
      if (m) return m[1].trim();
    }
    return null;
  };
  const ram = pick([/(?:ram|الرام)\s*[:：]?\s*(\d{1,3})\s*(?:gb|جيجا|جيجابايت)?/i]);
  const storage = pick([/(?:internal memory|storage|الذاكرة الداخلية|الذاكرة)\s*[:：]?\s*(\d{1,4})\s*(?:gb|جيجا|جيجابايت)?/i]);
  const color = pick([/(?:color|اللون)\s*[:：]?\s*(.+?)(?=\s*(?:other specs|مواصفات اخرى|go\s+to|اذهب|price\s+history|كان\s+كام|\d[\d,.]*\s*(?:EGP|جنيه|ريال|درهم))|$)/i]);
  const other = pick([/(?:other specs|مواصفات اخرى)\s*[:：]?\s*([^\n|]+)/i]);
  return { ramGb: ram ? Number(ram) : null, storageGb: storage ? Number(storage) : null, color: color?.trim() || null, otherSpecs: other?.trim() || null };
}

function trustedMarketUrl(href, base) {
  try {
    const u = new URL(href, base);
    if (!["http:", "https:"].includes(u.protocol) || u.username || u.password) return null;
    return u.toString();
  } catch { return null; }
}

function productSlugFromMarketUrl(href, country) {
  try {
    const u = new URL(href);
    if (u.hostname !== "phones7.com" || u.protocol !== "https:") return null;
    const prefix = `/${country.path}/prices/`;
    if (!u.pathname.startsWith(prefix)) return null;
    const slug = u.pathname.slice(prefix.length).replace(/\/+$/, "").split("/").at(-1);
    if (!slug || !slug.includes("-price-in-")) return null;
    return slug;
  } catch { return null; }
}

export function findNextMarketPageUrl(html, currentUrl, pageNumber, country) {
  const $ = cheerio.load(html);
  const expected = MARKET_PAGE_PATH[country.code] + "page/" + pageNumber + "/";
  let found = null;
  $("a[href]").each((_, node) => {
    const href = trusted($(node).attr("href"), currentUrl);
    if (!href) return;
    const u = new URL(href);
    if (u.hostname === "phones7.com" && u.pathname === expected && !u.search) found = u.toString();
  });
  return found;
}

export function parseMarketPriceIndex(html, pageUrl, country) {
  const $ = cheerio.load(html);
  const expectedPrefix = MARKET_PAGE_PATH[country.code];
  if (!new URL(pageUrl).pathname.startsWith(expectedPrefix)) throw Error("MARKET_INDEX_OUTSIDE_COUNTRY");
  const headings = $("h2.entry-title, h2").toArray();
  const phones = [];
  const seen = new Set();
  for (const heading of headings) {
    const h = $(heading);
    const anchor = h.find("a[href]").first();
    const href = trusted(anchor.attr("href"), pageUrl);
    const slug = href ? productSlugFromMarketUrl(href, country) : null;
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);

    let block = h.parent();
    for (let depth = 0; depth < 8; depth++) {
      const parent = block.parent();
      if (!parent.length || parent.find("h2.entry-title, h2").length > 1) break;
      block = parent;
    }
    const blockText = block.text().replace(/\s+/g, " ").trim();
    const historyLinks = block.find('a[href*="/pricehistory/"]').toArray();
    const offers = [];
    const usedHistory = new Set();
    for (const historyNode of historyLinks) {
      const historyUrl = trustedMarketUrl($(historyNode).attr("href"), pageUrl);
      if (!historyUrl || usedHistory.has(historyUrl)) continue;
      usedHistory.add(historyUrl);
      let offerNode = $(historyNode).parent();
      let offerText = offerNode.text().replace(/\s+/g, " ").trim();
      for (let depth = 0; depth < 7 && offerNode.length && offerNode[0] !== block[0]; depth++) {
        if (MARKET_CURRENCY[country.code].test(offerText) && /(?:ram|الرام)\s*[:：]?\s*\d/i.test(offerText) && /(?:internal memory|storage|الذاكرة الداخلية|الذاكرة)\s*[:：]?\s*\d/i.test(offerText)) break;
        offerNode = offerNode.parent();
        offerText = offerNode.text().replace(/\s+/g, " ").trim();
      }
      const parsedPrice = marketPrice(offerText, country);
      if (!parsedPrice.price) continue;
      const variant = marketVariant(offerText);
      const storeAnchor = offerNode.find("a[href]").toArray().map(n => $(n)).find(a => {
        const u = trustedMarketUrl(a.attr("href"), pageUrl);
        return u && u !== historyUrl && !productSlugFromMarketUrl(u, country) && !u.includes("/pricehistory/");
      });
      const storeUrl = storeAnchor ? trustedMarketUrl(storeAnchor.attr("href"), pageUrl) : null;
      const storeName = storeAnchor ? storeAnchor.text().replace(/\s+/g, " ").trim().replace(/^(?:اذهب\s+لمتجر|go\s+to)\s*/i, "") : null;
      const variantKey = [variant.ramGb || "", variant.storageGb || "", variant.color || ""].join("|");
      offers.push({
        countryCode: country.code, sourceSlug: slug.replace(country.priceSuffix, ""), sourceTitle: anchor.text().replace(/\s+/g, " ").trim(),
        sourceUrl: href, marketIndexUrl: pageUrl, variantKey, ...variant,
        storeName: storeName || null, storeUrl, priceHistoryUrl: historyUrl,
        price: parsedPrice.price, previousPrice: parsedPrice.previousPrice, currency: country.currency,
        offerText, priceFreshnessStatus: "unverified"
      });
    }
    const specsUrl = block.find('a[href]').toArray().map(n => $(n)).map(a => trusted(a.attr("href"), pageUrl)).find(u => u && /\/(?:[^/]+)\/$/.test(new URL(u).pathname) && !u.includes("/pricehistory/") && !productSlugFromMarketUrl(u, country)) || null;
    phones.push({
      countryCode: country.code, sourceSlug: slug.replace(country.priceSuffix, ""), marketSlug: slug, sourceTitle: anchor.text().replace(/\s+/g, " ").trim(),
      sourceUrl: href, marketIndexUrl: pageUrl, hasStoreOffers: offers.length > 0,
      offerCount: offers.length, catalogStatus: offers.length ? "offers_listed" : /لا يوجد اسعار|no prices|لا توجد اسعار/i.test(blockText) ? "no_store_offers" : "no_offer_links_found",
      specsUrl, offers
    });
  }
  const paginationLinks = [];
  $("a[href]").each((_, node) => {
    const href = trusted($(node).attr("href"), pageUrl);
    if (!href) return;
    const u = new URL(href);
    if (u.hostname === "phones7.com" && u.pathname.startsWith(expectedPrefix + "page/")) paginationLinks.push(u.pathname);
  });
  const pageNums = paginationLinks.map(p => Number(p.match(/\/page\/(\d+)\//)?.[1])).filter(Number.isFinite);
  return { phones, offers: phones.flatMap(p => p.offers), pageNumber: Number(new URL(pageUrl).pathname.match(/\/page\/(\d+)\//)?.[1] || 1), maxLinkedPage: pageNums.length ? Math.max(...pageNums) : null };
}


export function parsePhoneMarketDetail(html, detailUrl, country) {
  const $ = cheerio.load(html);
  const path = new URL(detailUrl).pathname;
  if (!path.startsWith(MARKET_PAGE_PATH[country.code])) throw Error("PHONE_DETAIL_OUTSIDE_COUNTRY");
  const title = $("h1").first().text().replace(/\s+/g, " ").trim() || $("title").first().text().trim();
  const bodyText = $("body").text().replace(/\s+/g, " ").trim();
  if (!title || (!MARKET_CURRENCY[country.code].test(bodyText) && !/no prices|لا يوجد اسعار|لا توجد اسعار/i.test(bodyText))) throw Error("PHONE_DETAIL_CONTENT_NOT_RECOGNIZED");
  const historyLinks = $('a[href*="/pricehistory/"]').toArray();
  const offers = [];
  const seen = new Set();
  for (const historyNode of historyLinks) {
    const historyUrl = trustedMarketUrl($(historyNode).attr("href"), detailUrl);
    if (!historyUrl || seen.has(historyUrl)) continue;
    seen.add(historyUrl);
    let priceNode = $(historyNode).parent();
    let priceText = priceNode.text().replace(/\s+/g, " ").trim();
    for (let depth = 0; depth < 8 && priceNode.length; depth++) {
      if (MARKET_CURRENCY[country.code].test(priceText)) break;
      priceNode = priceNode.parent();
      priceText = priceNode.text().replace(/\s+/g, " ").trim();
    }
    const parsedPrice = marketPrice(priceText, country);
    if (!parsedPrice.price) continue;

    let variantNode = priceNode;
    let variantText = variantNode.text().replace(/\s+/g, " ").trim();
    for (let depth = 0; depth < 8 && variantNode.length; depth++) {
      const hasRam = /(?:ram|الرام)\s*[:：]?\s*\d/i.test(variantText);
      const hasStorage = /(?:internal memory|storage|الذاكرة الداخلية|الذاكرة)\s*[:：]?\s*\d/i.test(variantText);
      if (hasRam && hasStorage) break;
      variantNode = variantNode.parent();
      variantText = variantNode.text().replace(/\s+/g, " ").trim();
    }
    const variant = marketVariant(variantText);
    const storeAnchor = priceNode.find("a[href]").toArray().map(n => $(n)).find(a => {
      const u = trustedMarketUrl(a.attr("href"), detailUrl);
      return u && u !== historyUrl && !u.includes("/pricehistory/") && !productSlugFromMarketUrl(u, country);
    });
    const storeUrl = storeAnchor ? trustedMarketUrl(storeAnchor.attr("href"), detailUrl) : null;
    const storeName = storeAnchor ? storeAnchor.text().replace(/\s+/g, " ").trim().replace(/^(?:اذهب\s+لمتجر|go\s+to)\s*/i, "") : null;
    const variantKey = [variant.ramGb || "", variant.storageGb || "", variant.color || ""].join("|");
    offers.push({
      countryCode: country.code, sourceSlug: path.split("/").filter(Boolean).at(-1),
      sourceTitle: title, sourceUrl: detailUrl, variantKey, ...variant,
      storeName: storeName || null, storeUrl, priceHistoryUrl: historyUrl,
      price: parsedPrice.price, previousPrice: parsedPrice.previousPrice,
      currency: country.currency, offerText: priceText, priceFreshnessStatus: "unverified"
    });
  }
  const versions = [];
  $("h2").each((_, node) => {
    const text = $(node).parent().text().replace(/\s+/g, " ").trim();
    if (/(?:ram|الرام)\s*[:：]?\s*\d/i.test(text) && /(?:internal memory|storage|الذاكرة الداخلية|الذاكرة)\s*[:：]?\s*\d/i.test(text)) {
      const v = marketVariant(text);
      versions.push({ ...v, label: text.slice(0, 500) });
    }
  });
  for (const offer of offers) {
    if (offer.ramGb || offer.storageGb || offer.color) versions.push({ ramGb: offer.ramGb, storageGb: offer.storageGb, color: offer.color, otherSpecs: offer.otherSpecs, label: offer.variantKey });
  }
  const uniqueVersions = [...new Map(versions.map(v => [[v.ramGb,v.storageGb,v.color].join("|"),v])).values()];
  return {
    title, detailUrl, countryCode: country.code,
    priceUpdateWarning: /prices? (?:are )?not updated|الاسعار? غير محدث|الأسعار? غير محدث|السعر قديم/i.test(bodyText),
    noStoreOffersMessage: /no prices? from stores|لا يوجد اسعار من المتاجر|لا توجد اسعار من المتاجر/i.test(bodyText),
    variants: uniqueVersions, offers
  };
}
