import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile,writeFile,mkdir } from 'node:fs/promises';
import { resolve,extname,sep } from 'node:path';
const root=process.cwd(),out='/tmp/journey-evidence';
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json'};
const server=createServer(async(req,res)=>{try{let f=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));if(!f.startsWith(root+sep))return res.writeHead(403).end();res.writeHead(200,{'content-type':mime[extname(f)]||'application/octet-stream'}).end(await readFile(f));}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch();
const results=[];
const sizes=[[1440,900],[390,844],[1440,900],[1440,900],[320,640],[320,640],[320,640],[390,844],[390,844],[390,844],[320,640],[1440,900],[390,844],[390,844],[1440,900],[430,932],[430,932],[1440,900],[1440,900],[1440,900]];
const days=Array.from({length:450},(_,i)=>new Date(Date.UTC(2025,8,4+i)).toISOString().slice(0,10));
const holdings=(symbol,qty,currency,avg_price)=>({symbol,qty,currency,avg_price});
const accounts={main:{label:'주 계좌',holdings:[holdings('QLD',100,'USD',60)],cash_krw:10000000},bio:{label:'바이오',holdings:[holdings('BIO',100,'KRW',100000)],cash_krw:1000000},pension:{label:'퇴직연금 DC',kind:'pension',risk_asset_max_pct:70,holdings:[holdings('DC',100,'KRW',10000)],cash_krw:1000000}};
const makeSeries=(start,step)=>days.map((_,i)=>start+i*step);
const worth={t:days,v:{main:makeSeries(20000000,10000),bio:makeSeries(10000000,2000),pension:makeSeries(1000000,1000)},f:Object.fromEntries(Object.keys(accounts).map(k=>[k,days.map(()=>0)])),fx:days.map(()=>1400),events:{},trades:{}};
const strategy=JSON.parse(await readFile('test/fixtures/qld-status-20261204-published.json','utf8'));
const stamp='2026-12-07T00:00:00Z';
const alerts={items:[{id:'a1',code:'QLD',name:'QLD',market:'US',account:'주 계좌',alerts:[{id:'p1',price:80,op:'>=',msg:'매도 검토'}]}]};
const id='20261204-120000-QLD';
const files={'config/accounts.json':accounts,'config/price_alerts.json':alerts,'reports/alerts_state.json':{fired:{},quotes:{}},'reports/scorecard.json':[],'config/scorecard_notes.json':{},'config/open_orders.json':{orders:[]},'reports/events.json':{items:[]},['runs/'+id+'/brief.json']:{meta:{symbol:'QLD',name:'QLD',market:'US',currency:'USD',collected_at:stamp},quote:{price:75}},['runs/'+id+'/final_decision.json']:{decision:'hold',rationale:'합성 판단입니다.',confidence:3},['runs/'+id+'/plan.json']:{price_now:75}};
const paths=Object.keys(files); const blob=Object.fromEntries(paths.map((k,i)=>['f'+i,files[k]]));
for(let n=1;n<=20;n++){
 const key='J'+String(n).padStart(2,'0'),[width,height]=sizes[n-1]; const context=await browser.newContext({viewport:{width,height},isMobile:width<500,hasTouch:width<500,reducedMotion:'reduce'});
 let failed=n===17, recovered=false, requests=0; const errors=[],events=[],screens=[]; let clicks=0,scrolls=0,scrollPx=0,keys=0,transitions=0,autoScrollPx=0;
 const snap=()=>({asof:stamp,watch:[{code:'QLD',yf:'QLD',name:'QLD',market:'US',last:75,date:n===15||n===16&&!recovered?'2026-12-03':'2026-12-04'},{code:'BIO',yf:'BIO',name:'BIO',market:'KR',last:110000,date:'2026-12-04'},{code:'DC',yf:'DC',name:'DC',market:'KR',last:12000,date:'2026-12-04'}],macro:[{sym:'KRW=X',last:1400,date:'2026-12-04'}],errors:[],stale_quotes:n===15||n===16&&!recovered?[{sym:'QLD',date:'2026-12-03',expected:'2026-12-04'}]:[],required_quotes:{QLD:'2026-12-04'},quote_valid_until:{QLD:'2027-01-01T00:00:00Z'}});
 await context.addInitScript(()=>{if(!localStorage.getItem('sa:view'))localStorage.setItem('sa:settings',JSON.stringify({owner:'audit',repo:'fixture',token:'synthetic-not-a-real-token'}));});
 await context.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin===base)return r.continue(); if(u.hostname==='raw.githubusercontent.com')return r.fulfill({json:strategy}); if(u.hostname!=='api.github.com')return r.abort(); requests++;const p=u.pathname.replace('/repos/audit/fixture','');let obj,status=200;
 if(p==='/commits'){if(failed){status=503;obj={error:'synthetic'};}else obj=[{sha:'head',commit:{committer:{date:stamp},message:'synthetic fixture'}}];}
 else if(p==='/branches/board-data')obj={commit:{sha:recovered?'board2':'board1'}};
 else if(p.startsWith('/git/trees/board'))obj={tree:[{path:'market--snapshot.json',sha:recovered?'snap2':'snap',type:'blob'},{path:'networth--history.json',sha:'worth',type:'blob'}]};
 else if(p==='/git/trees/head')obj={tree:paths.map((path,i)=>({path,sha:'f'+i,type:'blob'}))};
 else if(p.startsWith('/contents/'))obj=files[p.slice(10)];
 else if(p.startsWith('/git/blobs/')){const s=p.split('/').at(-1);obj=s==='snap'||s==='snap2'?{...snap(),asof:recovered?'2026-12-07T00:01:00Z':stamp}:s==='worth'?worth:blob[s];}
 else if(p.endsWith('/runs'))obj={total_count:0};
 else if(p.endsWith('/dispatches')){recovered=true;return r.fulfill({status:204,headers:{'access-control-allow-origin':'*'}});}
 if(obj===undefined){status=404;obj={};} return r.fulfill({status,json:obj,headers:{'access-control-allow-origin':'*'}});
 });
 const page=await context.newPage(); page.setDefaultTimeout(3500);page.on('pageerror',e=>errors.push(String(e))); 
 const y=()=>page.evaluate(()=>scrollY);
 const click=async(s)=>{const l=page.locator(s).first();const before=await y(),url=page.url();await l.click();clicks++;events.push('click '+s);await page.waitForTimeout(180);const after=await y();autoScrollPx+=Math.abs(after-before);if(page.url()!==url)transitions++;};
 const scroll=async(s)=>{const before=await y();await page.locator(s).first().scrollIntoViewIfNeeded();await page.waitForTimeout(100);const after=await y();scrolls++;scrollPx+=Math.abs(after-before);events.push('scroll '+s);};
 const capture=async(label)=>{let file=key+'_'+label+'.png';await page.screenshot({path:out+'/'+file});screens.push(file);};
 const read=async(s)=>{await scroll(s);const t=await page.locator(s).first().innerText();events.push('read '+s+': '+t.slice(0,240));return t;};
 const asset=()=>page.locator('.account').waitFor();
 const acct=k=>click('[data-compare-key="'+k+'"]');
 const rate=()=>read('.perf');
 const start=n>=18&&n<=19?'log.html?view=family#/assets':n===1||n===2||n===5||n===6?'log.html#/today':'log.html#/assets';
 let status='complete',note=''; const t0=Date.now();
 try{
 await page.goto(base+'/'+start);if(n===17)await page.locator('#retry').waitFor();else if(n===18||n===19)await page.getByText('자산을 표시할 수 없습니다').waitFor();else if([1,2,5,6].includes(n))await page.locator('.today-wealth').waitFor();else await asset();
 await capture('start');
 switch(n){
 case 1:await click('[data-tab=assets]');await asset();await acct('pension');await click('[data-period=all]');await read('[data-total]');await rate();break;
 case 2:await read('.today-wealth');break;
 case 3:await click('[data-period=all]');await rate();await click('.range-fine summary');const d=days.at(-1);for(const sel of ['[data-date=from]','[data-date=to]']){await page.locator(sel).fill(d);await page.locator(sel).dispatchEvent('change');events.push('date fill '+sel);}await rate();await click('[data-period=all]');note='date fill is scripted, native picker clicks not counted; fixture last close not actual today';status='partial';break;
 case 4:await acct('pension');await read('[data-hold]');break;
 case 5:await read('.today-actions');await click('.today-actions a[href*="market/levels"]');await page.locator('.level').first().waitFor();await read('.level');break;
 case 6:await scroll('.today-heading');await read('#view');note='strategy text captured; date semantic assertion not performed';status='partial';break;
 case 7:await acct('bio');await rate();await acct('pension');await acct('main');await rate();break;
 case 8:await acct('bio');await rate();await acct('bio');await acct('main');await rate();await acct('pension');await acct('bio');await rate();break;
 case 9:await acct('pension');await acct('main');await acct('bio');await read('.account');note='risk limit semantic value not independently checked';status='partial';break;
 case 10:note='fixture has no gift event; no valid test';status='blocked_fixture';break;
 case 11:await rate();await click('[data-unit=USD]');await rate();await click('[data-unit=KRW]');break;
 case 12:await click('.range-fine summary');for(const [sel,d] of [['[data-date=from]',days.at(-31)],['[data-date=to]',days.at(-8)]]){await page.locator(sel).fill(d);await page.locator(sel).dispatchEvent('change');events.push('date fill '+sel);}await rate();note='native date picker gestures not measured';status='partial';break;
 case 13:await scroll('[data-hold]');await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await page.waitForTimeout(200);await capture('floating');const l=page.locator('.range-float input[data-end=from]');await l.focus();await page.keyboard.press('ArrowRight');keys++;await rate();note='keyboard rather than touch drag; floating control visible';status='partial';break;
 case 14:await click('[data-period="7"]');const old=await page.locator('.range-dates').innerText();await click('[data-tab=sise]');await page.waitForTimeout(400);await capture('market');await click('[data-tab=assets]');await asset();const next=await page.locator('.range-dates').innerText();note='period retained='+String(old===next)+'; '+old+' → '+next;break;
 case 15:await read('.range');await read('#sync');await click('[data-tab=sise]');await page.waitForTimeout(450);await read('#root');note='market data fixture minimal; warning text captured, per-symbol date not asserted';status='partial';break;
 case 16:await click('[data-tab=sise]');await page.waitForTimeout(500);await capture('market');note='collection dispatch and confirmed price recovery not exercised';status='partial';break;
 case 17:failed=false;await click('#retry');await asset();await rate();break;
 case 18:await read('#view');status='blocked_product';note='no authorized share dataset; recipient cannot read holdings';break;
 case 19:await page.goto(base+'/log.html?view=all#/log');transitions++;await page.getByText('자산을 표시할 수 없습니다').waitFor();await read('#view');note='private API requests='+requests+'; token form='+await page.locator('#setup-form').count();break;
 case 20:for(let i=0;i<60;i++){await page.keyboard.press('Tab');keys++;if(await page.evaluate(()=>document.activeElement.matches('input[data-end=from]')))break;}const prev=await page.locator('input[data-end=from]').getAttribute('aria-valuetext');await page.keyboard.press('ArrowRight');keys++;const nextDate=await page.locator('input[data-end=from]').getAttribute('aria-valuetext');note='from '+prev+' → '+nextDate; if(prev===nextDate)status='partial';break;
 }
 await capture('end');
 }catch(e){status='error_or_blocked';note=String(e).slice(0,500);try{await capture('error');}catch{}}
 results.push({id:key,width,height,status,note,clicks,scrolls,scroll_px:scrollPx,auto_scroll_px:autoScrollPx,keyboard_presses:keys,transitions,script_ms:Date.now()-t0,requests,errors,events,screens});
 await context.close(); await writeFile(out+'/journeys.json',JSON.stringify(results,null,2));
}
await browser.close();server.close();
