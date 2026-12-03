'use strict';
// Real Chrome with production markup/modules and generated PDFs. Every API response is isolated.
const fs=require('node:fs'), cp=require('node:child_process'), assert=require('node:assert/strict');
const acorn=require('internal/deps/acorn/acorn/dist/acorn');
const {chromium}=require(process.env.ERP_PLAYWRIGHT||'playwright');
const core=fs.readFileSync('erp/admin_member_core_v1530_points_payout.js','utf8');
const adminHtml=fs.readFileSync('erp/admin_member.html','utf8');
const XLSXPath='shared/vendor/xlsx-0.20.3.full.min.js';
const XLSX=require('../../'+XLSXPath);
const dir=process.env.DIVIDEND_PDF_FIXTURE_DIR;
assert.ok(dir,'DIVIDEND_PDF_FIXTURE_DIR is required');
const names=[
 'normalizeRrnDisplay','normalizeBusinessNumberDisplay','normalizeCorpNumberDisplay','maskRrnDisplay',
 'normalizeMemberImportDate','normalizeMemberImportPhone','normalizeMemberImportRow','memberImportPayload',
 'readMemberImportExcel','recheckMemberImportRows','applyMemberImportDuplicateChecks','renderMemberImportPreview',
 'DIVIDEND_TAX_LABELS','DIVIDEND_FULL_PAY_CLASSES','DIVIDEND_SEPARATE_TAX_CLASSES','DIVIDEND_WITHHOLDING_EDIT_STATES',
 'DIVIDEND_TAX_OUTPUT_HEADINGS','DIVIDEND_TAX_SUMMARY_HEADINGS','dividendBusinessNumberHint','dividendTaxClassLabel',
 'dividendTaxDecisionLabel','dividendTaxClassCells','dividendTaxSummaryCells','normalizeDividendExportNumber',
 'formatDividendExportDateValue','sanitizeDividendExportFilePart','makeDividendExportFileName',
 'getDividendTaxIdentifierReviewText','toDividendCsvCell','downloadDividendCsvFile',
 'downloadDividendHometaxPaymentStatementCsv','downloadDividendWithholdingSummaryCsv'
];
const bindings={};
for(const n of acorn.parse(core,{ecmaVersion:'latest'}).body){
 if(n.type==='FunctionDeclaration')bindings[n.id.name]=core.slice(n.start,n.end);
 if(n.type==='VariableDeclaration')for(const d of n.declarations)if(d.id.type==='Identifier')bindings[d.id.name]=n.kind+' '+core.slice(d.start,d.end)+';';
}
const extracted=names.map(n=>{assert.ok(bindings[n],n);return bindings[n];}).join('\n');
const markup=adminHtml.split('\n').find(l=>l.includes('id="dividendExportReportingSummary"'));
const css=cp.execFileSync('curl',['-fsSL','--max-time','15','https://cdn.jsdelivr.net/npm/bootstrap@5.3.2/dist/css/bootstrap.min.css']);
const bootstrap=cp.execFileSync('curl',['-fsSL','--max-time','15','https://cdn.jsdelivr.net/npm/bootstrap@5.3.2/dist/js/bootstrap.bundle.min.js']);
const assets=[
 XLSXPath,'erp/member_import_examples.js','erp/capital_excel_import.js','erp/member_bank_import.js',
 'erp/admin_member_assets_v1533_points_deduction_cancel.js','erp/admin_member_assets.js','erp/capital_member_matching.js',
 'erp/member_capital_workbook_v159.js','erp/member_capital_workbook_v158.js','shared/member_official_portal_v1.js','erp/dividend_workflow.js'
];
const js=String.raw`
let adminCertificateAuthId='actor', batchId='', delaySummary=false, summaryGate=null, delayPortal=false, portalGate=null, book=null;
const g_adminMemberRuntime={coop_id:'coop-a',coop_name:'합성',is_active:true};
const g_dividend_batch_state={selectedBatchId:''},g_dividend_export_state={selectedBatchId:''};
const g_member_import_state={revision:0,phase:'ready'};let g_member_import_rows=[],g_member_import_request_key=null;
const ops=[],writes=[];
window.CoopRules={policy:()=>({kind:'cooperative'})};
window.ErpWorkspaceResume={checkpoint:()=>{}};
const syncMemberImportUi=()=>{}, canManageHcrecReferralWorkspace=()=>false;
const getAdminMemberKstDateString=()=> '2026-12-03';
const isCurrentMemberImport=(state,rev)=>state===g_member_import_state&&rev===state.revision;
const ensureAdminMemberSpreadsheetReady=async()=>{await AdminMemberAssets.ensureSpreadsheet();return Boolean(window.XLSX);};
const escapeHtml=v=>String(v).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const myAlert=(...a)=>{throw Error(a.join(':'));};
const getDividendExportSelectedBatch=()=>({batch_id:batchId,title:'혼합 배당',fiscal_year:2025});
const canAccessAdminMemberTab=()=>true,canUseAdminMemberDividends=()=>true;
const renderDividendPaymentRunState=()=>{},renderDividendNotificationSummary=()=>{};
const renderDividendExportBatches=()=>{},renderDividendExportSelectedBatch=()=>{};
function switchTab(){} function renderDividendBatchSelectedPanel(){} function selectDividendManageBatch(){}
function renderDividendBatchItemPreview(){}
let fetchDividendBatchItemsPreview,fetchDividendGeneralAssemblyMinutes,fetchDividendManageBatches,initializeDividendBatchTab,
 selectDividendExportBatch,fetchDividendPaymentState,fetchDividendExportBatches,initializeDividendExportTab,loadDividendExportRows,createDividendBatch;
const batchCommon={payment_status:'PAID',tax_year:2026,payment_base_date:'2026-01-12',payment_month:'2026-01',usage_dividend_gross:0};
const taxes=[
 {...batchCommon,member_no:'00-1',member_name:'합성 개인',member_type:'개인',tax_classification:'individual',withholding_required:true,recipient_identifier_status:'ENCRYPTED_REFERENCE_PRESENT',
  gross_amount:10000,capital_dividend_gross:10000,income_tax_amount:1400,local_income_tax_amount:140,net_amount:8460,hometax_recipient_type:'거주자',hometax_tax_code_guide:'일반(원천징수 15.4%)'},
 ...[['합성 영리법인','81','0018123456','0101111234567',30000],['합성 비영리법인','82','0018223456','',40000],['합성 개인사업자','65','0016523456','',20000],['합성 미확인 단체','','','',1000]].map(([name,code,biz,corp,gross],i)=>({...batchCommon,
   member_no:'00-'+(i+2),member_name:name,member_type:'단체',tax_classification:i===0?'domestic_for_profit_corp':i===1?'nonprofit_or_deemed_corp':i===2?'sole_proprietor':'missing_or_invalid_biz_no',
   withholding_required:i===3?null:i===2,biz_middle_code:code,business_number:biz,corp_number:corp,
   recipient_identifier_status:biz?'BUSINESS_NUMBER_ON_FILE':'BUSINESS_NUMBER_CONFIRMATION_REQUIRED',
   hometax_recipient_type:i<2?'내국법인':i===2?'거주자':'확인 필요',hometax_tax_code_guide:i<2?'W(원천징수 제외 법인 · 0원)':i===2?'일반(원천징수 15.4%)':'확인 필요',
   gross_amount:gross,capital_dividend_gross:gross,income_tax_amount:i===2?2800:0,local_income_tax_amount:i===2?280:0,net_amount:i===2?16920:gross}))
];
const summary={payment_month:'2026-01',tax_year:2026,recipient_count:5,gross_total:101000,income_tax_total:4200,
 local_income_tax_total:420,tax_total:4620,net_total:96380,withholding_due_date:'2026-02-10',payment_statement_due_date:'2027-02-28',
 withholding_recipient_count:2,withholding_gross_total:30000,exempt_corp_recipient_count:2,exempt_corp_gross_total:70000};
const _supabase={
 auth:{onAuthStateChange(fn){window.mockAuth=fn;}},
 from(){const query={select:()=>query,in:()=>query,then:r=>Promise.resolve({data:[]}).then(r)};return query;},
 async rpc(name,args){
  ops.push([name,args]);
  if(name==='get_dividend_tax_ledger_rows')return {data:taxes};
  if(name==='get_dividend_withholding_summary'){
   if(delaySummary) await new Promise(r=>{summaryGate=r;});
   return {data:[summary]};
  }
  if(['list_dividend_payment_runs','get_dividend_notification_summary'].includes(name))return {data:[]};
  if(name==='member_workbook_admin'&&args.p_action==='preview')return {data:{outcome:'preview',expected:'synthetic-preview',...Object.fromEntries(['members','payments'].map(k=>[k,args.p_data[k].map(x=>({row_no:x.row_no,status:'ready',eligible:true}))]))}};
  if(name==='create_members_secure_batch'||args?.p_action==='apply') writes.push(args);
  throw Error('Unexpected activity: '+name);
 }
};
const scopeAdminTenant=x=>x;
let portalContext=null, portal=null;
window.fixture={
 ops:()=>ops,writes:()=>writes,
 importState:()=>({state:g_member_import_state,members:g_member_import_rows,spreadsheet:!!window.XLSX,helper:!!window.MemberImportExamples}),
 standalone:(input)=>readMemberImportExcel(input),
 valid:()=>memberImportPayload(g_member_import_rows.filter(x=>x.valid)),
 async integrated(){
  await AdminMemberAssets.ensureMemberWorkbook();
  book=MemberCapitalWorkbook.create({client:_supabase,getContext:()=>({owner:'actor-coop',coopId:'coop-a',allowed:true}),
   ensureSpreadsheet:ensureAdminMemberSpreadsheetReady,normalizeMember:normalizeMemberImportRow,memberPayload:memberImportPayload,refresh:async()=>{}});
  book.open();
 },
 workbookDirty:()=>book.hasDraft(),
 exportBatch(id){batchId=id;return selectDividendExportBatch(id);},
 holdSummary(){delaySummary=true;},
 releaseSummary(){delaySummary=false;summaryGate?.();},
 summaryReady:()=>!!summaryGate,
 signOut(){adminCertificateAuthId='';mockAuth('SIGNED_OUT',null);},
 startPortal(kind){
  if(!portal) portal=MemberOfficialPortal.attach({
   positions:document.getElementById('positions'),certificates:document.getElementById('certificates'),getContext:()=>portalContext,
   read:async(name,args)=>{ops.push([name,args]); if(delayPortal)await new Promise(r=>{portalGate=r;}); return ['company','personal'].includes(args.p_member);},
   invoke:async args=>{ops.push(['pdf',args]); return (await fetch('/'+(args.member==='personal'?'individual':'corporate')+'.pdf')).blob();},
   changed:()=>{}
  });
  portalContext={actor:'actor',member:kind,coop:'coop-a',official:kind==='personal',key:kind};
  portal.activate(portalContext,[{id:'42',role:'이사',status:'active',appointment:true}],'cert');
 },
 holdPortal(){delayPortal=true;},
 releasePortal(){delayPortal=false;portalGate?.();},
 portalReady:()=>!!portalGate
};`;
function workbookBuffer(template,mode){
 const wb=XLSX.read(fs.readFileSync('assets/templates/'+template+'.xlsx'),{type:'buffer'});
 const ws=wb.Sheets['조합원']||wb.Sheets[wb.SheetNames[0]];
 const real=['개인','가상 일반 조합원'];
 if(mode==='mixed-member')XLSX.utils.sheet_add_aoa(ws,[real],{origin:-1});
 if(mode==='mixed-integrated'||mode==='samples-integrated'){
  for(const row of [['개인','예시 개인'],['단체','예시 단체'],...(mode==='mixed-integrated'?[real]:[])])
   XLSX.utils.sheet_add_aoa(ws,[row],{origin:-1});
 }
 return Buffer.from(XLSX.write(wb,{type:'buffer',bookType:'xlsx'}));
}
function csvRows(blob){const w=XLSX.read(blob,{type:'buffer',raw:true});return XLSX.utils.sheet_to_json(w.Sheets[w.SheetNames[0]],{header:1,defval:''});}
const browserOrigin='https://dividend-v2-isolated.invalid';
const pageHtml=(older)=>'<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
 '<link rel="stylesheet" href="/bs.css"><main class="container p-3 active" id="tab-funds-manage">'+
 '<section id="sub-tab-dividend-exports" class="active">'+markup+'<div id="dividendExportLastLoaded"></div>'+
 '<button onclick="downloadDividendHometaxPaymentStatementCsv()">명세서</button><button onclick="downloadDividendWithholdingSummaryCsv()">집계</button></section>'+
 '<input id="sampleInput" type="file" onchange="fixture.standalone(this)"><div id="member-import-preview"><div id="member-import-count"></div><div id="member-import-summary"></div>'+
 '<select id="member-import-filter"><option value="all">전체</option></select><div class="table-responsive"><table><tbody id="member-import-tbody"></tbody></table></div></div>'+
 '<div id="positions"></div><div id="certificates"></div></main>'+
 ['/bs.js','/fixture.js','/erp/'+(older?'admin_member_assets.js':'admin_member_assets_v1533_points_deduction_cancel.js'),
 '/shared/member_official_portal_v1.js','/erp/dividend_workflow.js'].map(src=>'<script src="'+src+'"></script>').join('');
async function run(browser,width){
 const ctx=await browser.newContext({viewport:{width,height:900},acceptDownloads:true}),page=await ctx.newPage(),errors=[], external=[], requests=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text()+' '+m.location().url);});
 await ctx.route('**/*',r=>{
  const u=new URL(r.request().url());
  // Chrome's built-in PDF viewer loads packaged resources; these do not use the network.
  if(u.href.startsWith('chrome://resources/')||u.href.startsWith('chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/'))return r.continue();
  if(u.origin!==browserOrigin){external.push(r.request().url());return r.abort();}
  requests.push(u.pathname);
  if(u.pathname==='/erp/')return r.fulfill({contentType:'text/html; charset=utf-8',body:pageHtml(u.searchParams.has('old'))});
  if(u.pathname==='/bs.css')return r.fulfill({contentType:'text/css',body:css});
  if(u.pathname==='/bs.js')return r.fulfill({contentType:'application/javascript',body:bootstrap});
  if(u.pathname==='/fixture.js')return r.fulfill({contentType:'application/javascript; charset=utf-8',body:js+extracted});
  if(assets.includes(u.pathname.slice(1)))return r.fulfill({contentType:'application/javascript; charset=utf-8',path:u.pathname.slice(1)});
  if(['/corporate.pdf','/individual.pdf'].includes(u.pathname))return r.fulfill({contentType:'application/pdf',path:dir+u.pathname});
  return r.fulfill({status:204});
 });
 try{
  await page.goto(browserOrigin+'/erp/');
  assert.equal(requests.includes('/erp/member_import_examples.js'),false);
  assert.deepEqual(await page.evaluate(()=>fixture.ops()),[]);
  await page.evaluate(()=>fixture.exportBatch('a-assessment'));
  const reporting=page.locator('#dividendExportReportingSummary');
  await reporting.getByText(/원천징수 대상 2명/).waitFor();
  assert.match(await reporting.innerText(),/2026-02-10[\s\S]*30,000원|30,000원[\s\S]*2026-02-10/);
  assert.match(await reporting.innerText(),/원천징수 제외 내국법인 전액지급 2명 \/ 70,000원 · 2027-02-28/);
  async function download(who){
   const [d]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:who,exact:true}).click()]);
   return fs.readFileSync(await d.path());
  }
  const [columns,...rows]=csvRows(await download('명세서'));
  const byName=Object.fromEntries(rows.map(r=>[r[4],Object.fromEntries(columns.map((k,i)=>[k,r[i]]))]));
  assert.equal(rows.length,5);
  assert.equal(byName['합성 영리법인']['소득자구분(거주자/내국법인)'],'내국법인');
  assert.equal(byName['합성 영리법인']['사업자(고유)번호'],'0018123456');
  assert.equal(byName['합성 영리법인']['법인등록번호'],'0101111234567');
  assert.equal(byName['합성 비영리법인']['홈택스 과세구분 참고(일반/W)'],'W(원천징수 제외 법인 · 0원)');
  assert.equal(byName['합성 개인사업자']['원천징수 여부'],'적용');
  assert.equal(byName['합성 개인사업자']['식별번호확인'],'사업자(고유)등록번호 등록');
  assert.equal(byName['합성 미확인 단체']['식별번호확인'],'사업자(고유)등록번호 확인 필요');
  assert.equal(byName['합성 개인']['법인등록번호'],'');
  const [sumH,sum]=csvRows(await download('집계'));
  assert.equal(sum[sumH.indexOf('원천징수 대상 세전배당(다음 달 10일 신고)')],'30000');
  assert.equal(sum[sumH.indexOf('원천징수 제외 내국법인 전액지급액(다음 해 2월 말 지급명세서)')],'70000');
  await page.evaluate(()=>{fixture.holdSummary();void fixture.exportBatch('delayed');});
  await page.waitForFunction(()=>fixture.summaryReady());
  await page.evaluate(()=>{fixture.signOut();fixture.releaseSummary();});
  await reporting.getByText(/조회 중|70,000/).waitFor({state:'hidden'});
  assert.equal(await reporting.innerText(),'');
  await page.evaluate(()=>fixture.startPortal('company'));
  let output=page.getByRole('button',{name:'배당금 지급확인서 출력',exact:true});
  await output.click(); const dialog=page.getByRole('dialog');
  await dialog.getByRole('link',{name:'PDF 저장'}).waitFor();
  assert.match(await dialog.locator('iframe').getAttribute('src'),/^blob:/);
  assert.ok(await dialog.evaluate(n=>n.getBoundingClientRect().right<=innerWidth));
  const [certificate]=await Promise.all([page.waitForEvent('download'),dialog.getByRole('link',{name:'PDF 저장'}).click()]);
  assert.deepEqual(fs.readFileSync(await certificate.path()),fs.readFileSync(dir+'/corporate.pdf'));
  // Switching profiles closes the old PDF, and a delayed positive response cannot leak the action.
  await page.evaluate(()=>{fixture.startPortal('unpaid');fixture.holdPortal();fixture.startPortal('personal');});
  await dialog.waitFor({state:'hidden'});
  await page.waitForFunction(()=>fixture.portalReady());
  await page.evaluate(()=>{fixture.releasePortal();fixture.startPortal('unpaid-again');});
  await output.waitFor({state:'hidden'});
  await page.evaluate(()=>fixture.startPortal('personal'));
  await output.waitFor();
  assert.match(await page.locator('#certificates').innerText(),/이사 위촉장/);
  await page.evaluate(()=>fixture.startPortal('company'));
  await output.waitFor();
  assert.doesNotMatch(await page.locator('#certificates').innerText(),/위촉장/);

  const upload=(locator,template,mode)=>page.locator(locator).setInputFiles({
   name:'fixture.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:workbookBuffer(template,mode)
  });
  for(const template of ['member_only_v2','member_only_v2_referrals']){
   await upload('#sampleInput',template,'mixed-member');
   await page.getByText('총 1건 / 등록 가능 1건',{exact:true}).waitFor({timeout:7000}).catch(async e=>{
    throw Error(template+' upload '+JSON.stringify({state:await page.evaluate(()=>fixture.importState()),requests,errors}),{cause:e});
   });
   assert.equal(await page.locator('#member-import-tbody').getByText('양식 예시 행 (자동 제외)',{exact:true}).count(),2);
   assert.match(await page.locator('#member-import-summary').innerText(),/양식 예시 행 2건은 자동으로 제외했습니다/);
   const payload=await page.evaluate(()=>fixture.valid());
   assert.equal(payload.length,1);assert.equal(payload[0].name,'가상 일반 조합원');
  }
  await upload('#sampleInput','member_only_v2','samples');
  await page.getByText('총 0건 / 등록 가능 0건',{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>fixture.valid()),[]);
  for(const [version,template] of [['v159','member_integrated_v2_referrals'],['v158','member_integrated_v2']]){
   if(version==='v158')await page.goto(browserOrigin+'/erp/?old');
   await page.evaluate(()=>fixture.integrated());
   const workbook=page.locator('#memberWorkbookModal');
   await workbook.waitFor();
   await upload('#memberWorkbookFile',template,'mixed-integrated');
   await workbook.getByText(/지금 등록 가능: 회원 1명/).waitFor({timeout:7000}).catch(async e=>{
    throw Error(version+' upload '+JSON.stringify({status:await workbook.locator('[data-status]').innerText(),ops:await page.evaluate(()=>fixture.ops()),errors}),{cause:e});
   });
   assert.equal(await workbook.getByText('양식 예시 행 (자동 제외)',{exact:true}).count(),2);
   assert.equal(await workbook.locator('[data-submit]').isEnabled(),true);
   const last=(await page.evaluate(()=>fixture.ops())).filter(q=>q[0]==='member_workbook_admin').at(-1);
   assert.deepEqual(last[1].p_data.members.map(x=>x.name),['가상 일반 조합원']);
   await upload('#memberWorkbookFile',template,'samples-integrated');
   await workbook.getByText('등록할 행이 없습니다.').waitFor();
   assert.equal(await workbook.locator('[data-submit]').isEnabled(),false);
   assert.equal(await page.evaluate(()=>fixture.workbookDirty()),false);
   assert.deepEqual(await page.evaluate(()=>fixture.writes()),[]);
   assert.ok(await workbook.evaluate(n=>n.scrollWidth===innerWidth));
  }
  await page.evaluate(async()=>{
   await AdminMemberAssets.ensureCapitalImport();await AdminMemberAssets.ensureMemberBankImport();
   const make=(name,data)=>{const w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet(data),name);return w;};
   const payments=CapitalExcelImport.normalizeWorkbook(make('출자금 납입내역',[
    ['조합원번호','이름','납입일','금액'],['2743-6756-7117','이름 변경','',''],['Q3','가상','2026-01-12','1,000']
   ]),XLSX);
   const accounts=MemberBankImport.parse(make('계좌정보',[
    ['조합원번호','이름·단체명','은행명','계좌번호'],['','예시 단체','가상','000'],['Q3','가상','가상','0012']
   ]),XLSX);
   if(payments.length!==1||payments.examples.length!==1||payments[0].input.amount!==1000||accounts.length!==1||accounts.examples.length!==1||accounts[0].bank_account!=='0012')
    throw Error('Expected exact samples and valid payment/account');
  });
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log(width+'px: mixed downloads, annual/monthly summary, profile races, PDF, and actual template upload passed');
 }finally{await ctx.close();}
}
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true});try{await Promise.all([1280,390].map(w=>run(b,w)));}finally{await b.close();}})()
.catch(e=>{console.error(e);process.exitCode=1;});
