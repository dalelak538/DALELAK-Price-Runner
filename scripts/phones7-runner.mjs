import fs from "node:fs/promises";
import path from "node:path";
import * as cheerio from "cheerio";
import {ORIGIN,COUNTRIES} from "./phones7/config.mjs";
import {createClient} from "./phones7/network.mjs";
import {parseBrandCategories,parseBrandListing} from "./phones7/parser.mjs";
const out=path.resolve(process.env.OUTPUT_DIR||"output"),delay=Math.max(2500,Number.parseInt(process.env.PHONES7_DELAY_MS||"2500",10)||2500),cap=Math.max(0,Number.parseInt(process.env.PHONES7_MAX_BRANDS_PER_COUNTRY||"0",10)||0),started=new Date().toISOString(),errors=[],warnings=[],all=[];
let client;
const get=url=>client.get(url);
function nextLink(html,current,page){const $=cheerio.load(html),base=new URL(current).pathname.replace(/\/+$/,""),target=base+"/page/"+page+"/";let found=null;$("a[href]").each((_,n)=>{try{const u=new URL($(n).attr("href"),current);if(u.protocol==="https:"&&u.hostname==="phones7.com"&&u.pathname===target&&!u.search)found=u.toString()}catch{}});return found}
function hard(e){return/403|429|ROBOTS_DISALLOW/.test(String(e))}
try{
 client=await createClient(delay);
 const xml=await get(ORIGIN+"/sitemap_index.xml"),$=cheerio.load(xml,{xmlMode:true}),maps=[];
 $("sitemap loc").each((_,n)=>{try{const u=new URL($(n).text().trim());if(u.protocol==="https:"&&u.hostname==="phones7.com"&&/^\/(?:eg|sa|uae)prices-sitemap\d*\.xml$/i.test(u.pathname))maps.push(u.toString())}catch{}});
 for(const c of COUNTRIES){
  const countryMaps=maps.filter(x=>new URL(x).pathname.toLowerCase().startsWith("/"+c.path+"prices-sitemap"));
  if(!countryMaps.length){errors.push({countryCode:c.code,phase:"sitemap",error:"COUNTRY_SITEMAP_MISSING"});continue}
  const categories=new Map();
  for(const map of countryMaps)for(const item of parseBrandCategories(await get(map),map,c))categories.set(item.url,item);
  let brands=[...categories.values()];
  if(cap&&brands.length>cap){warnings.push({countryCode:c.code,error:"BRAND_CAP_APPLIED",discovered:brands.length,cap});brands=brands.slice(0,cap)}
  if(!brands.length)errors.push({countryCode:c.code,phase:"brand-discovery",error:"NO_BRANDS"});
  for(const brand of brands){
   let url=brand.url,pages=0,complete=true,declared=null,total=null;const visited=new Set();
   while(url){if(visited.has(url)){complete=false;warnings.push({countryCode:c.code,brand:brand.category,error:"PAGINATION_CYCLE"});break}visited.add(url);
    try{const html=await get(url),parsed=parseBrandListing(html,url,c);pages++;declared=parsed.declaredProductCount??declared;total=parsed.totalPages??total;for(const p of parsed.products)all.push({...p,generatedAt:started});const next=nextLink(html,url,parsed.pageNumber+1);url=next;if(!next&&parsed.totalPages&&parsed.pageNumber<parsed.totalPages){complete=false;warnings.push({countryCode:c.code,brand:brand.category,error:"NEXT_PAGE_LINK_MISSING",page:parsed.pageNumber,totalPages:parsed.totalPages})}}
    catch(e){complete=false;errors.push({countryCode:c.code,brand:brand.category,url,error:String(e)});if(hard(e))throw e;break}
   }
   if(!complete)warnings.push({countryCode:c.code,brand:brand.category,error:"BRAND_INCOMPLETE"});
   console.log(JSON.stringify({country:c.code,brand:brand.category,pages,declared,total,complete}));
  }
 }
}catch(e){errors.push({phase:"fatal",error:String(e)});console.error("[runner] stopped:",String(e))}
const dedup=new Map();for(const p of all){const k=p.countryCode+"|"+p.sourceSlug,old=dedup.get(k);if(!old||(old.isSourcePriceStale&&!p.isSourcePriceStale))dedup.set(k,p)}
const records=[...dedup.values()].sort((a,b)=>a.countryCode.localeCompare(b.countryCode)||a.sourceSlug.localeCompare(b.sourceSlug)),summary={startedAt,finishedAt:new Date().toISOString(),source:ORIGIN,countries:COUNTRIES.map(c=>c.code),records:records.length,byCountry:Object.fromEntries(COUNTRIES.map(c=>[c.code,records.filter(x=>x.countryCode===c.code).length])),staleRecords:records.filter(x=>x.isSourcePriceStale).length,rangeRecords:records.filter(x=>x.isRange).length,ambiguousVariants:records.filter(x=>x.variantAmbiguous).length,errors,warnings,complete:errors.length===0&&warnings.length===0};
await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,"phones7_market_prices.json"),JSON.stringify({generatedAt:started,source:ORIGIN,records},null,2)+"\n");await fs.writeFile(path.join(out,"run-summary.json"),JSON.stringify(summary,null,2)+"\n");console.log(JSON.stringify(summary,null,2));if(!records.length||errors.length)process.exitCode=1;
