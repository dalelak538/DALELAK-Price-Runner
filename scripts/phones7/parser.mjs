import * as cheerio from "cheerio";
import { normalizeDigits } from "./normalize.mjs";
const CURRENCY={EG:/جنيه\s*مصري|جنيه|EGP/i,SA:/ريال\s*سعودي|ريال|SAR/i,AE:/درهم\s*اماراتي|درهم\s*إماراتي|درهم|AED/i};
function trusted(href,base){try{const u=new URL(href,base);if(u.protocol!=="https:"||!["phones7.com","www.phones7.com"].includes(u.hostname)||u.username||u.password||u.port||u.search)return null;u.hostname="phones7.com";u.hash="";return u.toString()}catch{return null}}
function numbers(text){return (normalizeDigits(String(text||"")).replace(/[٬،]/g,",").match(/\d[\d,.\s]*/g)||[]).map(x=>Number(x.replace(/[^\d]/g,""))).filter(x=>Number.isFinite(x)&&x>0&&x<=2000000)}
function price(text){const s=String(text||"").trim(),p=numbers(s);if(!p.length||p.length>2)return null;const range=/(?:من|الى|إلى|[-–—])/u.test(s)&&p.length===2;if(p.length===2&&!range)return null;return{min:p.length===1?p[0]:Math.min(...p),max:p.length===1?p[0]:Math.max(...p),isRange:p.length===2&&p[0]!==p[1]}}
function variant(article,country){const lines=article.find("p").toArray().map(n=>cheerio.load(n).text().replace(/\s+/g," ").trim()),line=lines.find(x=>/متوسط\s+سعر\s+السوق/u.test(x))||"";if(!line)return{label:null,ramGb:null,storageGb:null,ambiguous:false};const s=line.replace(/^.*?متوسط\s+سعر\s+السوق/u,""),pair=s.match(/(\d+)\s+(.+?)\s*\/\s*(\d+)\s+(.+?)(?:\s+جيجا\s*رام|\s+ج\.?\s*ب|\s+GB\s*RAM)/iu),market=country.code==="EG"?/مصر/u:country.code==="SA"?/السعودية/u:/الامارات|الإمارات/u;let ram=null;if(pair){if(market.test(pair[2]))ram=pair[1];else if(market.test(pair[4]))ram=pair[3];else if(/باقي\s+الدول/u.test(pair[2]))ram=pair[1];else if(/باقي\s+الدول/u.test(pair[4]))ram=pair[3]}else{const m=s.match(/(\d+)\s*(?:جيجا\s*رام|ج\.?\s*ب|GB\s*RAM)/iu);if(m&&!/\d+\s*(?:او|أو)\s*\d+\s*(?:جيجا\s*رام|ج\.?\s*ب|GB\s*RAM)/iu.test(s))ram=m[1]}const ambStorage=/\d+\s*(?:او|أو)\s*\d+\s*(?:جيجا\s*(?:ذاكرة|داخلي)|ج\.?\s*ب\s*(?:ذاكرة|داخلي)|GB\s*(?:storage|ROM))/iu.test(s),storage=ambStorage?null:s.match(/(\d+)\s*(?:جيجا\s*(?:ذاكرة|داخلي)|ج\.?\s*ب\s*(?:ذاكرة|داخلي)|GB\s*(?:storage|ROM))/iu),ambRam=/\d+\s*(?:او|أو)\s*\d+\s*(?:جيجا\s*رام|ج\.?\s*ب|GB\s*RAM)/iu.test(s);return{label:line,ramGb:ram?Number(normalizeDigits(ram)):null,storageGb:storage?Number(normalizeDigits(storage[1])):null,ambiguous:ambRam||ambStorage||Boolean(pair&&!ram)}}
function card($,url,c,article){const a=article.find("h2.entry-title a").first(),sourceUrl=trusted(a.attr("href"),url);if(!sourceUrl)return null;const parts=new URL(sourceUrl).pathname.replace(/\/+$/,"").split("/").filter(Boolean);if(parts.length!==1||!/^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(parts[0]))return null;const pt=article.find("p.phshpr strong,p.phshpr55 strong").first().text().trim(),ct=article.find("span.ostcurrency").first().text().trim(),p=price(pt),currencyOk=CURRENCY[c.code].test(ct||pt),v=variant(article,c),all=article.text().replace(/\s+/g," ").trim(),stale=/(?:السعر\s+قديم|قديم\s+غير\s+محدث|قديم\s+غير\s+محدّث|غير\s+محدث|غير\s+مُحدث|غير\s+محدّث)/u.test(all),basis=/السعر\s+الرسمي\s+وقت\s+الاصدار|السعر\s+الرسمي\s+وقت\s+الإصدار/u.test(all)?"official_launch":/متوسط\s+سعر\s+السوق/u.test(all)?"market_average":p?.isRange?"market_range":"listed_price";return{countryCode:c.code,sourceTitle:a.text().replace(/\s+/g," ").trim(),sourceSlug:parts[0],sourceUrl,listingUrl:url,priceText:pt,currencyText:ct,currency:currencyOk&&p?c.currency:null,priceMin:currencyOk&&p?p.min:null,priceMax:currencyOk&&p?p.max:null,isRange:currencyOk&&p?p.isRange:null,isSourcePriceStale:stale,priceBasis:basis,variantLabel:v.label,ramGb:v.ramGb,storageGb:v.storageGb,variantAmbiguous:v.ambiguous}}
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

export function parseBrandListing(html,pageUrl,c){const $=cheerio.load(html);if(!new URL(pageUrl).pathname.startsWith("/"+c.path+"/"))throw Error("LISTING_OUTSIDE_COUNTRY");const products=[];$("article.aps-products").each((_,n)=>{const x=card($,pageUrl,c,$(n));if(x)products.push(x)});const label=$(".phpaggey1").first().text().replace(/\s+/g," ").trim(),pm=normalizeDigits(label).match(/صفحة\s*(\d+)\s*من\s*(\d+)/u),count=normalizeDigits($(".shrright9m").first().text()).match(/(\d+)\s*(?:هاتف|موبايل|جوال)/u),links=[];$("a[href]").each((_,n)=>{const href=trusted($(n).attr("href"),pageUrl);if(!href)return;const u=new URL(href),base=new URL(pageUrl).pathname.replace(/\/+$/,"");if(u.origin==="https://phones7.com"&&u.pathname.startsWith(base+"/page/")&&!u.search)links.push(u.toString())});return{pageNumber:pm?Number(pm[1]):1,totalPages:pm?Number(pm[2]):null,declaredProductCount:count?Number(count[1]):null,products,pageLinks:links}}
