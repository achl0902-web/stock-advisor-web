import test from "node:test";
import assert from "node:assert/strict";
import {applyQuoteExpiry,staleQuoteNotice,statusForDisplay} from "../assets/freshness.js";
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

test("수집 뒤 유효기한이 지난 종목은 종가를 못 받은 종목과 다르게 알린다",()=>{
 const doc={required_quotes:{"KRW=X":"2026-12-18"},quote_valid_until:{"KRW=X":"2026-12-21T18:00:00-05:00"},macro:[{sym:"KRW=X",date:"2026-12-21"}]};
 const expired=applyQuoteExpiry(doc,Date.parse("2026-12-22T11:23:00+09:00")).stale_quotes;
 const missed={sym:"QLD",date:"2026-12-18",expected:"2026-12-21"};
 assert.equal(staleQuoteNotice(expired,"12/22 07:40"),"KRW=X: 12/22 07:40에 받은 가격입니다. 그 뒤 새 종가가 나와 다시 받아야 합니다.");
 assert.match(staleQuoteNotice([missed],"12/22 07:40"),/받지 못한 종목 1건: QLD 2026-12-18 \(필요 2026-12-21\)/);
 assert.match(staleQuoteNotice([...expired,missed],"12/22 07:40"),/종목 1건: QLD.*KRW=X: 12\/22/);
});
