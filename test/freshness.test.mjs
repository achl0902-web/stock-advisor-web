import test from "node:test";
import assert from "node:assert/strict";
import {applyQuoteExpiry,statusForDisplay} from "../assets/freshness.js";
const until="2026-12-07T22:00:00Z";
test("Friday US close stays valid over weekend and expires exactly at next due session",()=>{
 const doc={required_quotes:{QLD:"2026-12-04"},quote_valid_until:{QLD:until},watch:[{yf:"QLD",date:"2026-12-04",last:76.45}]};
 assert.equal(applyQuoteExpiry(doc,Date.parse("2026-12-06T12:00:00Z")).stale_quotes.length,0);
 assert.equal(applyQuoteExpiry(doc,Date.parse(until)).stale_quotes[0].sym,"QLD");
 assert.equal(applyQuoteExpiry({...doc,quote_valid_until:{}},Date.parse("2026-12-05")).stale_quotes.length,1);
 assert.equal(doc.stale_quotes,undefined);
});
test("strategy expiry is checked at read time and unknown data is not current",()=>{
 const status={date:"2026-12-04",regime:"out",stale:false,fresh:{valid_until:until,data_last:"2026-12-04"}};
 assert.equal(statusForDisplay(status,Date.parse("2026-12-05")).stale,false);
 assert.equal(statusForDisplay(status,Date.parse(until)).stale,true);
 assert.equal(statusForDisplay({...status,fresh:{}},Date.parse("2026-12-05")).stale,true);
 assert.equal(statusForDisplay(null).unavailable,true);
});
