'use strict';
// Real Chromium layout and input over production functions with a synthetic
// adapter, offline and without an operating browser profile.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.COOPCO_PLAYWRIGHT||'playwright');
const acorn=require(process.env.COOPCO_ACORN||'acorn');
const root=path.resolve(__dirname,'../..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const portal=read('membermanage.html');
const functions=new Map();
const extract=(source,type)=>acorn.parse(source,{ecmaVersion:'latest',sourceType:type}).body
 .filter(n=>n.type==='FunctionDeclaration').forEach(n=>functions.set(n.id.name,source.slice(n.start,n.end)));
for(const [,attrs,js] of portal.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
 if(!/\bsrc\s*=/.test(attrs)&&js.trim())extract(js,attrs.includes('module')?'module':'script');
}
extract(read('minutes/meeting_workspace_flow_v21_1.js'),'module');
const names=['resetPortalCoopOverview','cancelPortalCoopOverview','readPortalCoopOverview','renderPortalCoopOverview',
 'portalHistoryOwner','renderPortalPendingApplications','refreshPortalCapitalKorean','extraCapitalDepositAccountContext',
 'invalidateExtraCapitalDepositAccountRead','extraCapitalAccountStatus','extraCapitalAccountLabel',
 'renderExtraCapitalDepositAccount','loadExtraCapitalDepositAccount','renderBoardAgendaPrivacy','renderMemberAnnexChoices'];
for(const name of names)assert.ok(functions.has(name),name);
const latestBranding=functions.get('loadMembermanageBranding');
const before=require('node:child_process').execFileSync('git',['show',(process.env.PORTAL_BASELINE||'6830d8ba')+':membermanage.html'],{cwd:root,encoding:'utf8'});
for(const [,attrs,js] of before.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
 if(!/\bsrc\s*=/.test(attrs)&&js.trim()&&js.includes('async function loadMembermanageBranding'))extract(js,attrs.includes('module')?'module':'script');
}
const baselineBranding=functions.get('loadMembermanageBranding');
for(const [,attrs,js] of portal.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi))
 if(!/\bsrc\s*=/.test(attrs)&&js.trim())extract(js,attrs.includes('module')?'module':'script');
function fixture(){
 let curAuth={id:'fixture-user'},curMem={id:'fixture-profile'},currentMemberCoopId='fixture-yongin';
 let portalCoopOverview=null,portalProfileLoadRevision=1,portalDirectRevision=0,portalApplicationState={valid:true};
 let extraCapitalDepositAccountState={owner:'',data:null,status:'idle'};
 let purpose='summary',calls=[],queue=[],actions=[];
 const $=id=>document.getElementById(id);
 window.MemberPortalPurposeController={getSelected:()=>purpose};
 const CoopSafeLog={warn(){}},formatMemberKstDate=v=>v||'';
 const EXTRA_CAPITAL_ACCOUNT_KEYS=['member_capital_deposit_bank','member_capital_deposit_account','member_capital_deposit_holder'];
 const currentPortalApplicationState=s=>s===portalApplicationState&&s.valid;
 const openModifyModal=(...args)=>actions.push(['edit',...args]),cancelApp=(...args)=>actions.push(['cancel',...args]);
 const query=tag=>({select(){return this},eq(){return this},in(){return this},abortSignal(signal){
  calls.push(tag);return new Promise(resolve=>queue.push({tag,resolve,signal}));
 }});
 const _supabase={rpc:(name,args)=>query(name+':'+args.p_section),from:()=>query('account')};
 const escapeHtml=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
 const BOARD_PRIVACY_REASONS=['개인정보 보호','인사·노무 관련','기타'];
 /* production functions */
 window.qa={calls,actions,read:readPortalCoopOverview,loadAccount:loadExtraCapitalDepositAccount,
  respond(tag,next){const i=queue.findIndex(w=>w.tag===tag);if(i<0)throw Error('no request '+tag);queue.splice(i,1)[0].resolve(next);},
  change(next){cancelPortalCoopOverview();invalidateExtraCapitalDepositAccountRead();purpose=next;++portalDirectRevision;},
  switchTo(next){resetPortalCoopOverview();invalidateExtraCapitalDepositAccountRead();++portalProfileLoadRevision;++portalDirectRevision;currentMemberCoopId=next;},
  pending:renderPortalPendingApplications,refresh:refreshPortalCapitalKorean,
  renderAgenda(row){$('agenda').innerHTML=renderBoardAgendaPrivacy(row);},
  annexes(rows){renderMemberAnnexChoices(rows,{members:true});}};
 document.addEventListener('input',e=>{if(e.target?.matches('#exAmount,#redAmount'))refreshPortalCapitalKorean();});
 $('portalPlantDetails').addEventListener('toggle',e=>{if(e.target.open)void readPortalCoopOverview('plants');});
}
const markup='<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+
 [...portal.slice(0,portal.indexOf('<body>')).matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map(m=>m[1]).join('\n')+
 'body{margin:8px}.hidden,[hidden]{display:none!important}.btn{display:inline-flex}</style></head><body><section id="dashboardSection">'+
 portal.slice(portal.indexOf('<section id="portalCoopOverview"'),portal.indexOf('<div class="quick-links-grid mb-4"'))+
 '<div id="portalPendingApplications" hidden><div id="portalPendingApplicationsRows"></div></div>'+
 '<div id="extraCapitalAccountCard" class="extra-capital-account-card"><span class="extra-capital-account-label">추가 출자금 입금 계좌</span>'+
 '<span id="extraCapitalAccountValue"></span><button id="copyExtraCapitalAccountBtn">복사</button></div>'+
 '<div id="tabExtra"><label>약정 금액 <input id="exAmount" data-number-group type="text"></label><output id="extraCapitalKorean"></output>'+
 '<label>감자 금액 <input id="redAmount" data-number-group type="text"></label><output id="reductionCapitalKorean"></output></div>'+
 '<div id="historyModalOverlay"><table><thead class="portal-capital-ledger-head"><tr><th>날짜</th><th>금액</th></tr></thead></table></div>'+
 '<div id="agenda"></div><div id="boardPublicationAnnexes"></div></section></body></html>';
async function simulate(browser,width){
 const page=await browser.newPage({viewport:{width,height:850},offline:true,serviceWorkers:'block'});
 const errors=[],requests=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
 await page.setContent(markup);
 await page.addScriptTag({content:read('erp/number_input_v2.js')});
 await page.addScriptTag({content:'('+fixture.toString().replace('/* production functions */',names.map(x=>functions.get(x)).join('\n'))+')()'});
 const loc=id=>page.locator('#'+id);
 for(const [tenant,operating,total] of [['fixture-yongin',0,370],['fixture-hwaseong',3,345]]){
  await page.evaluate(tenant=>{qa.change('summary');qa.switchTo(tenant);void qa.read('summary');},tenant);
  assert.equal(await loc('portalPlantCard').isVisible(),false);
  await page.evaluate(([tenant,operating,total])=>qa.respond('get_member_portal_overview:summary',{data:{coop_id:tenant,
   plants:{count:operating?operating+2:2,operating,preparing:2,total_kw:total,normal:operating,alerts:0,
    monitor_url:operating?'https://monitor.example.invalid/generation':null},
   schedule:[{category:'이사회',title:'가상 이사회',day:'2026-12-28',at:'10:00:00',location:'가상 사무실',
    notice_id:'00000000-0000-4000-8000-000000000001'}]}}),[tenant,operating,total]);
  const summary=loc('portalPlantSummary');await summary.waitFor();
  assert.match(await summary.textContent(),operating?/운영중 3개소 · 정상 가동/:/준비중 2개소 · 총 370 kW/);
  if(operating)assert.match(await loc('portalPlantContext').textContent(),/전체 5개소 · 총 345 kW/);
  assert.equal(await loc('portalPlantMonitor').isVisible(),!!operating);
  assert.match(await loc('portalScheduleRows').locator('a').first().getAttribute('href'),/minutes_view\.html\?.*minuteId=/);
  await loc('portalPlantDetails').locator('summary').click();
  await page.waitForFunction(()=>qa.calls.at(-1)==='get_member_portal_overview:plants');
  const former=await page.evaluate(()=>qa.calls.length);
  await page.evaluate(()=>{qa.change('activity');qa.respond('get_member_portal_overview:plants',{data:{coop_id:'old',plants:{rows:[{name:'OLD LEAK'}]}}});});
  await page.evaluate(()=>{qa.change('summary');void qa.read('summary');});
  await page.waitForFunction(former=>qa.calls.length>former&&qa.calls.at(-1)==='get_member_portal_overview:plants',former);
  await page.evaluate(tenant=>qa.respond('get_member_portal_overview:plants',{data:{coop_id:tenant,plants:{rows:[{name:'새 발전소',kw:70,status:'준비중',progress_rate:40}]}}}),tenant);
  await page.waitForFunction(()=>document.getElementById('portalPlantRows').textContent.includes('새 발전소'));
  assert.doesNotMatch(await loc('portalPlantRows').textContent(),/OLD LEAK/);
  await page.evaluate(()=>{qa.change('funds');void qa.loadAccount();});
  await page.waitForFunction(()=>qa.calls.at(-1)==='account');
  await page.evaluate(()=>{qa.change('activity');qa.respond('account',{data:[{key:'member_capital_deposit_holder',value:'오래된 응답'}]});});
  assert.equal(await loc('extraCapitalAccountValue').textContent(),'');
  assert.equal(await loc('extraCapitalAccountCard').getAttribute('aria-busy'),'false');
  await page.evaluate(()=>{qa.change('funds');void qa.loadAccount();});
  await page.waitForFunction(()=>document.getElementById('extraCapitalAccountCard').ariaBusy==='true');
  await page.evaluate(()=>qa.respond('account',{error:{status:503}}));
  await page.waitForFunction(()=>document.getElementById('extraCapitalAccountValue').textContent.includes('불러오지 못했습니다'));
  await page.evaluate(()=>{void qa.loadAccount(true);});
  await page.waitForFunction(()=>document.getElementById('extraCapitalAccountCard').ariaBusy==='true');
  await page.evaluate(()=>qa.respond('account',{data:[
   {key:'member_capital_deposit_bank',value:'가상은행'},{key:'member_capital_deposit_account',value:'000-00-0000'},
   {key:'member_capital_deposit_holder',value:'가상조합'}]}));
  await page.waitForFunction(()=>document.getElementById('extraCapitalAccountValue').textContent.includes('가상조합'));
  for(const value of ['1000000','1,000,000']){
   await loc('exAmount').fill(value);
   assert.equal(await loc('exAmount').inputValue(),'1,000,000');
   assert.equal(await loc('extraCapitalKorean').textContent(),'100만원');
  }
  await page.evaluate(()=>qa.pending([{id:1,type:'withdraw',status:'pending'},{id:2,type:'extra',status:'pending',amount:1500000},
   {id:3,type:'reduction',status:'approved'}]));
  assert.equal(await page.getByRole('button',{name:'탈퇴 신청 취소'}).count(),1);
  assert.equal(await page.getByRole('button',{name:'탈퇴 신청 수정'}).count(),0);
  await page.getByRole('button',{name:'추가 출자 신청 수정'}).click();
  assert.equal(await page.evaluate(()=>qa.actions.at(-1)[0]),'edit');
  await page.evaluate(()=>{
   qa.renderAgenda({is_confidential:true,public_title:'공개용 제목',confidential_reason_code:'기타',confidential_reason_detail:'공개 사유'});
   qa.annexes([{key:'priv',title:'비공개 파일',scope:'PRIVATE'},{key:'open',title:'공개 안건 파일',scope:'PUBLIC'},
    {key:'common',title:'공통 자료',scope:'COMMON',included:false}]);
  });
  assert.equal(await loc('boardPublicationAnnexes').locator('input[type=checkbox]').count(),1);
  for(const mode of ['light','dark']){
   await page.evaluate(mode=>document.documentElement.dataset.theme=mode,mode);
   const dims=await page.evaluate(()=>({
    header:getComputedStyle(document.querySelector('.portal-capital-ledger-head th')).getPropertyValue('--bs-table-bg').trim(),
    font:parseFloat(getComputedStyle(document.querySelector('.extra-capital-account-label')).fontSize),
    w:document.documentElement.scrollWidth
   }));
   assert.ok(dims.font>=15);
   if(mode==='dark')assert.equal(dims.header,'#22372c');
   assert.ok(dims.w<=width,'no horizontal overflow '+tenant+' '+mode);
  }
 }
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 // This is a controlled critical-path measurement, not an operating-page result.
 const timed=[];
 for(const code of [baselineBranding,latestBranding]){
  await page.addScriptTag({content:"window.qaStartup=(async()=>{let calls=0;"+
   "const wait=n=>new Promise(r=>setTimeout(r,n));const loadMemberCapitalRules=()=>{calls++;return wait(220)};"+
   "const readMembermanageCoopName=()=>wait(21).then(()=> 'fixture');"+code+
   "const s=performance.now(); await Promise.all([loadMembermanageBranding('fixture',()=>true),wait(30)]);"+
   "return {elapsed:Math.round(performance.now()-s),capitalReads:calls};})();"});
  timed.push(await page.evaluate(()=>window.qaStartup));
 }
 assert.equal(timed[0].capitalReads,1);assert.equal(timed[1].capitalReads,0);
 assert.ok(timed[0].elapsed-timed[1].elapsed>110,'deferred read removed from critical path');
 await page.close();
 console.log('isolated Chromium',width,'two cooperative fixtures passed; controlled startup gate ms:',timed.map(x=>x.elapsed).join(' → '));
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--disable-background-networking']});
 try{await Promise.all([simulate(browser,1440),simulate(browser,390)]);}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
