'use strict';
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{readFileSync}=require('node:fs'),{resolve}=require('node:path');
const {chromium}=require(process.env.COOPCO_PLAYWRIGHT||'playwright');
const html=readFileSync('erp/approval.html','utf8'),origin='https://approval-leave-fixture.invalid';
const scripts=[...html.matchAll(/<script\b[^>]*src="(?:leave_time|approval_annual_leave|approval_leave_document)\.js[^"]*"[^>]*><\/script>/g)].map(m=>m[0]);
const styles=[...html.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/g)].filter(m=>m[0].includes('#mixedDayArea .leave-date-grid'));
assert.equal(scripts.length,3);assert.equal(styles.length,1);
for(const tag of scripts.slice(1)){
 const path=tag.match(/src="([^?]+)/)[1];
 assert.ok(tag.includes('sha384-'+createHash('sha384').update(readFileSync('erp/'+path)).digest('base64')));
}
assert.ok(html.includes("append(contentBox, {...previewDoc,status:'DRAFT'})"));
const fixture='<!doctype html><html lang="ko"><head><meta name="viewport" content="width=device-width,initial-scale=1">'+
 '<style>body{margin:8px;font:16px sans-serif}.hidden{display:none!important}button{color:#263849;background:white;border:1px solid #9ca3af;border-radius:6px}.btn-primary{color:white;background:#0d6efd;border-color:#0d6efd}</style>'+
 styles[0][0]+scripts.join('')+'</head><body><div id="mixedDayArea"><input type="date" id="mixedLeaveStartDate">'+
 '<input type="date" id="mixedLeaveEndDate"><section id="approvalAnnualClock"></section></div><section id="detail"></section></body></html>';
async function test(browser,width){
 const page=await browser.newPage({viewport:{width,height:850},timezoneId:'Pacific/Honolulu',serviceWorkers:'block'});
 const faults=[];
 page.on('pageerror',e=>faults.push(e.message));
 page.on('console',m=>{if(m.type()==='error')faults.push(m.text());});
 await page.route('**/*',route=>{
  const u=new URL(route.request().url());
  if(u.origin!==origin)return route.abort();
  if(u.pathname==='/erp/approval.html')return route.fulfill({contentType:'text/html; charset=utf-8',body:fixture});
  return route.fulfill({contentType:'text/javascript; charset=utf-8',path:resolve('.'+u.pathname)});
 });
 const set=iso=>page.clock.setFixedTime(new Date(iso));
 await set('2026-12-03T14:59:59.999Z');
 await page.goto(origin+'/erp/approval.html');
 await page.evaluate(()=>{
  let ready=true,bookedSlot='';
  const holidays=new Set(['2026-12-25']),owner={coop:'fixture',emp:'fixture',self:false};
  const picker=CoopApprovalAnnualLeave.create({
   document,owner:()=>owner,changed:()=>{},loadClock:()=>{},
   prior:()=>bookedSlot?[{leave_date:'2026-12-03',slot:bookedSlot}]:[],
   snapshot:()=>ready?{workBasis:{},clockSchedule:{state:'ready',year:CoopLeaveTime.yearOf(),calendar:holidays,periods:[]}}:null,
   snapshotRead:()=>ready?'ready':'error'
  });
  window.refreshPicker=()=>picker.refreshDates();
  window.readDisabled=value=>{ready=!value;picker.refreshDates();};
  window.bookSlot=slot=>{bookedSlot=slot;picker.refreshDates();};
  window.showDetail=(status,leaveDates,slot)=>CoopApprovalLeaveDocument.append(document.getElementById('detail'),{
   id:123,status,doc_type:'휴가(연차)',leave_snapshot:{items:leaveDates.map(leave_date=>({leave_date,slot,deducted_minutes:240}))}
  });
 });
 const pick=page.locator('#mixedLeaveStartDatePick'),btn=page.locator('#mixedLeaveStartDateCalendar button[aria-current=date]');
 const cell=page.locator('#detail td[aria-current=date]'),tile=cell.locator('span.approval-leave-date');
 const css=(el,part,key)=>el.evaluate((node,args)=>getComputedStyle(node,args[0])[args[1]],[part,key]);
 const size=el=>el.evaluate(node=>[node.offsetWidth,node.offsetHeight]);
 const face=el=>el.evaluate(node=>{
  const style=getComputedStyle(node);
  return [style.backgroundColor,style.borderTopWidth,style.borderTopStyle,style.borderTopColor,style.outlineWidth,style.outlineStyle,style.outlineOffset];
 });
 const noTodayRing=async el=>assert.equal(await css(el,'::after','content'),'none');
 const ordered=async(el,day,half)=>{
  assert.equal(await el.locator('.leave-today-label').getAttribute('aria-hidden'),'true');
  assert.deepEqual(await el.evaluate(node=>{
   const cell=node.getBoundingClientRect();
   const children=[...node.children].filter(e=>getComputedStyle(e).display!=='none');
   const boxes=children.map(e=>e.getBoundingClientRect());
   return {
    labels:children.map(e=>e.textContent),
    fits:boxes.every((r,i)=>r.left>=cell.left&&r.right<=cell.right&&r.top>=cell.top&&r.bottom<=cell.bottom&&
      (!i||r.top>=boxes[i-1].bottom))
   };
  }), {labels:['오늘',String(day),...(half?[half]:[])],fits:true});
 };
 const current=async date=>{
  assert.equal(await btn.count(),1);assert.equal(await btn.getAttribute('data-leave-date'),date);
  assert.ok((await btn.getAttribute('aria-label')).includes(date+' (오늘)'));
 };
 const detail=(status,dates,slot='am')=>page.evaluate(([s,d,h])=>showDetail(s,d,h),[status,dates,slot]);
 await pick.click();await current('2026-12-03');
 await ordered(btn,3);
 const pickerSize=await size(btn),tomorrow=page.locator('#mixedLeaveStartDateCalendar [data-leave-date="2026-12-04"]');
 const defaultFace=await face(btn);
 assert.equal(defaultFace[1],'1px');
 assert.deepEqual(defaultFace,await face(tomorrow));
 await noTodayRing(btn);
 assert.equal(await btn.getAttribute('aria-pressed'),'false');
 await btn.click();assert.equal(await page.locator('#mixedLeaveStartDate').inputValue(),'2026-12-03');
 await pick.click();await current('2026-12-03');
 assert.equal(await btn.getAttribute('aria-pressed'),'true');
 await noTodayRing(btn);
 const selectedFace=await face(btn);
 assert.notEqual(selectedFace[0],defaultFace[0]);
 await tomorrow.click();await pick.click();
 assert.deepEqual(await face(tomorrow),selectedFace);
 assert.deepEqual(await face(btn),defaultFace);
 await btn.click();await pick.click();
 assert.deepEqual(await size(btn),pickerSize);
 for(const [booked,free] of [['pm','오전'],['am','오후']]){
  await page.evaluate(slot=>bookSlot(slot),booked);
  await ordered(btn,3,free);
  assert.deepEqual(await size(btn),pickerSize);
 }
 await page.evaluate(()=>bookSlot(''));
 await page.evaluate(()=>readDisabled(true));
 assert.equal(await btn.isDisabled(),true);assert.equal(await css(btn,null,'opacity'),'1');
 await noTodayRing(btn);assert.equal(await btn.getAttribute('aria-pressed'),'true');
 await ordered(btn,3);
 await page.evaluate(()=>readDisabled(false));
 await detail('진행중',['2026-12-04','2027-01-05']);
 assert.equal(await cell.getAttribute('data-date'),'2026-12-03');
 assert.match(await cell.getAttribute('aria-label'),/오늘/);
 assert.equal(await cell.evaluate(el=>el.classList.contains('leave-selected')),false);
 await ordered(tile,3);
 const tileSize=await size(tile);
 await detail('진행중',['2026-12-03','2026-12-04','2027-01-05']);
 assert.equal(await cell.evaluate(el=>el.classList.contains('leave-selected')),true);
 assert.match(await cell.getAttribute('aria-label'),/오늘.*오전/);
 const fill=await css(tile,null,'backgroundColor');
 assert.notEqual(fill,'rgba(0, 0, 0, 0)');
 await noTodayRing(tile);
 const selectedDetailFace=await face(tile);
 assert.equal(selectedDetailFace[4],'1px');
 assert.equal(selectedDetailFace[5],'solid');
 assert.deepEqual(await face(page.locator('#detail [data-date="2026-12-04"] .approval-leave-date')),selectedDetailFace);
 assert.deepEqual(await size(tile),tileSize);
 await ordered(tile,3,'오전');
 await detail('진행중',['2026-12-03'],'pm');
 await ordered(tile,3,'오후');
 assert.deepEqual(await size(tile),tileSize);
 for(const status of ['대기','가승인','실물결재대기','DRAFT']){
  await detail(status,['2026-12-03']);assert.equal(await cell.count(),1,status);
 }
 for(const status of ['완료','실물결재완료','반려','CANCELLED','UNKNOWN',null]){
  await detail(status,['2026-12-03']);assert.equal(await cell.count(),0,String(status));
  assert.equal(await page.locator('#detail .leave-today-label').count(),0,String(status));
  assert.equal(await page.locator('#detail .leave-selected').count(),1,String(status));
 }
 await detail('DRAFT',['2026-11-03']);assert.equal(await cell.count(),0);
 await detail('진행중',['2026-12-03']);
 await page.emulateMedia({media:'print'});
 assert.equal(await css(tile,'::after','content'),'none');assert.equal(await css(btn,'::after','content'),'none');
 assert.equal(await tile.locator('.leave-today-label').isVisible(),false);
 assert.equal(await btn.locator('.leave-today-label').isVisible(),false);
 assert.equal(await css(tile,null,'backgroundColor'),fill);
 assert.equal(await tile.locator('.leave-today-number').isVisible(),true);
 assert.equal(await tile.locator('small').isVisible(),true);
 const printSize=await size(tile);
 await detail('완료',['2026-12-03']);
 assert.deepEqual(await size(page.locator('#detail [data-date="2026-12-03"] .approval-leave-date')),printSize);
 await page.emulateMedia({media:'screen'});
 for(const [stamp,date,kind] of [
  ['2026-12-03T15:00:00.000Z','2026-12-04',null],
  ['2026-12-05T15:00:00.000Z','2026-12-06','sunday'],
  ['2026-12-24T15:00:00.000Z','2026-12-25','holiday']
 ]){
  await set(stamp);await page.evaluate(()=>refreshPicker());await current(date);
  assert.equal(await btn.getAttribute('data-leave-day'),kind);
  assert.equal(await btn.isDisabled(),!!kind);
  await noTodayRing(btn);
  await ordered(btn,Number(date.slice(-2)));
  await detail('진행중',[date]);assert.equal(await cell.getAttribute('data-date'),date);
 }
 assert.match(await btn.getAttribute('aria-label'),/오늘.*공휴일/);
 await page.getByRole('combobox',{name:'달 선택',exact:true}).selectOption('11');
 assert.equal(await btn.count(),0);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
 assert.deepEqual(faults,[]);await page.close();
 console.log('PASS Chrome '+width+'px: today label without ring, unchanged selection fill and base borders, print and Seoul midnight');
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{for(const width of [1280,390])await test(browser,width);}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
