import test from "node:test";
import assert from "node:assert/strict";
import { parseBrandOptions, parseBrandListing, findNextPageUrl, parseMarketPriceIndex, findNextMarketPageUrl, parsePhoneMarketDetail } from "../scripts/phones7/parser.mjs";
const AE={code:"AE",path:"uae",currency:"AED",rootSlug:"phones-prices-in-uae"};
const SA={code:"SA",path:"sa",currency:"SAR",rootSlug:"phones-prices-in-saudi-arabia"};
const card=(title,slug,price,currency,variant)=>'<article class="aps-products"><h2 class="entry-title"><a href="https://phones7.com/'+slug+'/">'+title+'</a></h2><p class="phshpr55"><strong>'+price+'</strong><span class="ostcurrency">'+currency+'</span></p><p>'+variant+'</p></article>';
test("discovers brands from the country dropdown and excludes root/tablet options",()=>{
 const html='<select id="cat" class="phs7-postform"><option value="-1">Choose</option><option value="phones-prices-in-uae">All phones</option><option value="samsung">Samsung</option><option value="xiaomi">Xiaomi</option><option value="tablets">Tablets</option></select>';
 assert.deepEqual(parseBrandOptions(html,"https://phones7.com/uae/phones-prices-in-uae/",AE).map(x=>x.brandSlug),["samsung","xiaomi"]);
});
test("fails closed when the expected dropdown is absent",()=>assert.throws(()=>parseBrandOptions("<main>none</main>","https://phones7.com/uae/phones-prices-in-uae/",AE),/SELECTOR_NOT_FOUND/));
test("parses a market price range and concrete variant",()=>{
 const x=parseBrandListing(card("Galaxy A57","galaxy-a57","من 1395 إلى 2399","درهم اماراتي","متوسط سعر السوق 8 جيجا رام - 256 جيجا ذاكرة داخلية"),"https://phones7.com/uae/samsung/",AE).products[0];
 assert.equal(x.priceMin,1395);assert.equal(x.priceMax,2399);assert.equal(x.currency,"AED");assert.equal(x.ramGb,8);assert.equal(x.storageGb,256);
});
test("selects Saudi regional RAM and rejects other currency",()=>{
 const x=parseBrandListing(card("A27","a27","16900","جنيه مصري","متوسط سعر السوق 6 السعودية / 8 باقي الدول جيجا رام - 128 جيجا ذاكرة داخلية"),"https://phones7.com/sa/samsung/",SA).products[0];
 assert.equal(x.ramGb,6);assert.equal(x.priceMin,null);assert.equal(x.currency,null);
});
test("does not guess ambiguous RAM/storage",()=>{
 const x=parseBrandListing(card("A57","a57","1395","درهم اماراتي","متوسط سعر السوق 8 أو 12 جيجا رام - 128 أو 256 جيجا ذاكرة داخلية"),"https://phones7.com/uae/samsung/",AE).products[0];
 assert.equal(x.ramGb,null);assert.equal(x.storageGb,null);assert.equal(x.variantAmbiguous,true);
});
test("marks explicit stale labels and leaves unlabeled prices unverified",()=>{
 const stale=parseBrandListing(card("M14","m14","339","درهم اماراتي","السعر قديم غير محدث 4 جيجا رام - 64 جيجا ذاكرة داخلية"),"https://phones7.com/uae/samsung/",AE).products[0];
 assert.equal(stale.isSourcePriceStale,true);
 const fresh=parseBrandListing(card("A57","a57","1399","درهم اماراتي","متوسط سعر السوق 8 جيجا رام - 256 جيجا ذاكرة داخلية"),"https://phones7.com/uae/samsung/",AE).products[0];
 assert.equal(fresh.isSourcePriceStale,null);
 assert.equal(parseBrandListing('<article class="aps-products"><h2 class="entry-title"><a href="https://evil.test/p">Phone</a></h2></article>',"https://phones7.com/uae/samsung/",AE).products.length,0);
});

test("finds subsequent pages relative to the brand root, not the current page",()=>{
 const page2="https://phones7.com/eg/samsung-mobiles-prices-in-egypt/page/2/";
 const html='<a href="/eg/samsung-mobiles-prices-in-egypt/page/3/">الجوالات التالية</a><a href="/eg/samsung-mobiles-prices-in-egypt/page/1/">الجوالات السابقة</a>';
 assert.equal(findNextPageUrl(html,page2,3),"https://phones7.com/eg/samsung-mobiles-prices-in-egypt/page/3/");
 assert.equal(findNextPageUrl(html,page2,4),null);
});

test("preserves decimal prices instead of concatenating digits",()=>{
 const x=parseBrandListing(card("Phone","phone","1,299.99","درهم اماراتي","متوسط سعر السوق 8 جيجا رام - 256 جيجا ذاكرة داخلية"),"https://phones7.com/uae/samsung/",AE).products[0];
 assert.equal(x.priceMin,1299.99);assert.equal(x.priceMax,1299.99);
});


test("parses every market-index phone and keeps store offers and pagination",()=>{
 const html='<main><section class="phone"><h2 class="entry-title"><a href="https://phones7.com/eg/prices/honor-50-lite-price-in-egypt/">Honor 50 Lite</a></h2><div class="version"><p>Ram: 8 GB</p><p>Internal Memory: 128 GB</p><p>Color: Blue</p><div class="offer"><p>7199 EGP 7200-0%</p><a href="https://dream2000.com/honor">Go to Dream2000</a><a href="https://phones7.com/eg/pricehistory/honor-50-lite-price-in-dream2000-egypt-en/">price history</a></div></div></section><a href="/eg/prices/page/2/">Show more</a></main>';
 const x=parseMarketPriceIndex(html,"https://phones7.com/eg/prices/",{code:"EG",path:"eg",currency:"EGP",priceSuffix:"-price-in-egypt"}); 
 assert.equal(x.phones.length,1);assert.equal(x.phones[0].sourceSlug,"honor-50-lite");assert.equal(x.offers.length,1);assert.equal(x.offers[0].price,7199);assert.equal(x.offers[0].ramGb,8);assert.equal(x.offers[0].storageGb,128);assert.equal(x.offers[0].color,"Blue");
 assert.equal(findNextMarketPageUrl(html,"https://phones7.com/eg/prices/",2,{code:"EG"}),"https://phones7.com/eg/prices/page/2/");
});

test("parses per-phone detail page offers without collapsing variants",()=>{
 const html='<main><h1>Honor 50 Lite</h1><section class="variant"><h2>Honor 50 Lite 8/128</h2><p>Ram: 8 GB</p><p>Internal Memory: 128 GB</p><p>Color: Blue</p><div class="offer"><p>7199 EGP 7200-0%</p><a href="https://dream2000.com/honor">Go to Dream2000</a><a href="https://phones7.com/eg/pricehistory/honor-50-lite-price-in-dream2000-egypt-en/">price history</a></div></section></main>';
 const x=parsePhoneMarketDetail(html,"https://phones7.com/eg/prices/honor-50-lite-price-in-egypt/",{code:"EG",path:"eg",currency:"EGP",priceSuffix:"-price-in-egypt"});
 assert.equal(x.offers.length,1);assert.equal(x.offers[0].price,7199);assert.equal(x.offers[0].ramGb,8);assert.equal(x.offers[0].storageGb,128);assert.equal(x.offers[0].color,"Blue");
});
