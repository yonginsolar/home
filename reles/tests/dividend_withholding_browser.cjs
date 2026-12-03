'use strict';
// Real Chrome and production JS, with a route-isolated synthetic API and no operating data.
const fs=require('node:fs'), crypto=require('node:crypto'), assert=require('node:assert/strict'), cp=require('node:child_process');
const acorn=require('internal/deps/acorn/acorn/dist/acorn');
const {chromium}=require(process.env.ERP_PLAYWRIGHT||'playwright');
const core='erp/admin_member_core_v1530_points_payout.js', workflow='erp/dividend_workflow.js';
const xlsx='shared/vendor/xlsx-0.20.3.full.min.js', XLSX=require('../../'+xlsx);
const html=fs.readFileSync('erp/admin_member.html','utf8'), js=fs.readFileSync(core,'utf8');
for(const f of [core,workflow]){
 const pin='sha384-'+crypto.createHash('sha384').update(fs.readFileSync(f)).digest('base64');
 const hits=html.split('\n').filter(l=>l.includes(f.split('/').pop()));
 assert.ok(hits.length && hits.every(l=>l.includes('integrity="'+pin+'"')),f);
}
const ast=acorn.parse(js,{ecmaVersion:'latest'});
const bindings=new Map();
for(const n of ast.body){
 if(n.type==='FunctionDeclaration')bindings.set(n.id.name,js.slice(n.start,n.end));
 if(n.type==='VariableDeclaration')for(const d of n.declarations)if(d.id.type==='Identifier')bindings.set(d.id.name,n.kind+' '+js.slice(d.start,d.end)+';');
}
const names=[
 'autoHyphen','renderMemberImportPreview','DIVIDEND_TAX_LABELS','DIVIDEND_FULL_PAY_CLASSES','DIVIDEND_SEPARATE_TAX_CLASSES','DIVIDEND_WITHHOLDING_EDIT_STATES',
 'DIVIDEND_WITHHOLDING_PREVIEW_COLS','DIVIDEND_TAX_OUTPUT_HEADINGS','DIVIDEND_TAX_SUMMARY_HEADINGS',
 'dividendBusinessNumberHint','updateDividendBusinessNumberHint','dividendTaxClassLabel','dividendTaxDecisionLabel',
 'dividendTaxClassCells','dividendTaxSummaryCells','renderDividendBatchItemPreview','normalizeDividendExportNumber','formatDividendExportMoney',
 'formatDividendExportDateValue','sanitizeDividendExportFilePart','makeDividendExportFileName','getDividendExportRpcErrorMessage',
 'getDividendExportStatusBadge','getDividendTaxIdentifierReviewText','downloadDividendTaxLedgerXlsx','toDividendCsvCell',
 'downloadDividendCsvFile','downloadDividendHometaxPaymentStatementCsv','downloadDividendWithholdingSummaryCsv',
 'downloadDividendBankTransferXlsx','createDividendPaymentRequestKey','applyDividendExportSheetWidths','DIVIDEND_BANK_TRANSFER_SAMPLE_BANK_NAMES'
];
const extracted=names.map(k=>{assert.ok(bindings.has(k),k);return bindings.get(k);}).join('\n');
const preview=html.slice(html.indexOf('<div class="d-flex justify-content-between align-items-center mt-3 mb-2">\n                        <h6 class="fw-bold mb-0" id="dividendBatchResultsHeading"'),
 html.indexOf('        <div class="tab-pane fade" id="sub-tab-dividend-exports">')).split('</table>')[0]+'</table></div>';
const field=id=>{const input=html.match(new RegExp('<input[^>]+id="'+id+'"[^>]+>'))?.[0],hint=html.match(new RegExp('<small[^>]+id="'+id+'-withholding"[^>]+></small>'))?.[0];
 assert.ok(input&&hint);return input.replace(' disabled','')+hint;};
const boot=`
const g_adminMemberRuntime={coop_id:'coop-a',coop_name:'합성'}, batch={id:'batch-a',batch_id:'batch-a',status:'CALCULATED',fiscal_year:2026,title:'합성',income_tax_rate:.14,local_income_tax_rate:.014};
let adminCertificateAuthId='actor-a', paid=false, saved=[], checks=[], errors=[], allow=true, race=null, hold=false;
const g_dividend_batch_state={selectedBatchId:batch.id,batches:[batch]},g_dividend_export_state={selectedBatchId:batch.id,batches:[batch]};
window.CoopRules={policy:()=>({kind:'cooperative'})};
window.ErpWorkspaceResume={checkpoint:n=>checks.push(n.id)};
const getDividendManageSelectedBatch=()=>batch,getDividendExportSelectedBatch=()=>batch;
const canUseAdminMemberDividends=()=>true, canAccessAdminMemberTab=()=>true,canManageHcrecReferralWorkspace=()=>false;
const syncMemberImportUi=()=>{};
const showLoading=()=>{}, renderDividendManageBatches=()=>{}, renderDividendAccountDeadlinePreview=()=>{};
const ensureAdminMemberSpreadsheetReady=async()=>Boolean(window.XLSX),requireDividendExportBatchId=()=>batch.id;
const getAdminMemberKstDateString=()=> '2026-04-10', formatAdminMemberKstDateTime=()=> '2026-04-10 00:00';
const formatAdminMemberKstDate=()=>'-',myAlert=(...a)=>{if(a[1]==='error') errors.push(a[0]);};
const escapeHtml=v=>String(v).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
function switchTab(){} function renderDividendBatchSelectedPanel(){} function selectDividendManageBatch(){}
let fetchDividendBatchItemsPreview,fetchDividendGeneralAssemblyMinutes,fetchDividendManageBatches,initializeDividendBatchTab,
  selectDividendExportBatch,fetchDividendPaymentState,fetchDividendExportBatches,initializeDividendExportTab,loadDividendExportRows,createDividendBatch;
const base={member_type_snapshot:'단체',payment_status:'NOT_READY',capital_dividend_gross:5000,usage_dividend_gross:4000,gross_amount:9000};
const items=[
 {...base,id:'p',member_no_snapshot:'01',member_name_snapshot:'가상 개인',member_type_snapshot:'개인',tax_classification:'individual',withholding_required:true,income_tax_amount:1260,local_income_tax_amount:126,net_amount:7614},
 {...base,id:'s',member_no_snapshot:'02',member_name_snapshot:'가상 소액',member_type_snapshot:'개인',tax_classification:'individual',withholding_small_amount:true,withholding_required:true,income_tax_amount:0,local_income_tax_amount:0,net_amount:9000},
 {...base,id:'c',member_no_snapshot:'03',member_name_snapshot:'가상 법인',tax_classification:'domestic_for_profit_corp',biz_middle_code_snapshot:'81',withholding_required:false,net_amount:9000},
 {...base,id:'f',member_no_snapshot:'04',member_name_snapshot:'가상 외국법인',tax_classification:'foreign_corp_review',biz_middle_code_snapshot:'84',withholding_review_required:true,net_amount:9000},
 {...base,id:'m',member_no_snapshot:'05',member_name_snapshot:'가상 확인',tax_classification:'missing_or_invalid_biz_no',withholding_review_required:true,net_amount:9000}
];
const g_member_import_rows=[{rowNo:1,name:'합성 단체',member_type:'단체',business_number:'123-82-00002',errors:[],valid:true}];
const g_member_import_state=null;
const tax=()=>items.filter(x=>!x.withholding_review_required).map(i=>({...i,member_no:i.member_no_snapshot,member_name:i.member_name_snapshot,tax_year:2026,
 payment_base_date:'2026-04-10',payment_month:'2026-04',payment_due_date:'2026-04-10',batch_title:'합성',
 income_tax_amount:i.income_tax_amount||0,local_income_tax_amount:i.local_income_tax_amount||0,
 transfer_amount:i.net_amount,bank_name:'신협',bank_account:'00001000000',bank_holder:i.member_name_snapshot}));
const _supabase={
 auth:{onAuthStateChange:fn=>{window.mockAuth=fn;}},
 from:(name)=>{let detail=false;const q={
  select(cols){detail=cols.startsWith('id,member_no_snapshot');return q},eq:()=>q,order:()=>q,range:()=>q,is:()=>q,limit:()=>q,in:()=>q,
  then(ok){return Promise.resolve({data:name==='coop_dividend_batches'?[batch]:detail?items.map(x=>({...x})):[]}).then(ok);}
 };return q;},
 rpc:async(name,args)=>{
  if(name==='set_dividend_item_withholding_override'){
   saved.push(args); if(hold) await new Promise(r=>{race=r});
   const i=items.find(x=>x.id===args.p_item_id);
   if(i){i.withholding_review_required=false;i.withholding_required=args.p_withholding_required;i.withholding_override_applied=true;i.withholding_override_reason=args.p_reason;}
   return {data:{ok:true}};
  }
  if(name==='get_dividend_tax_ledger_rows')return {data:tax()};
  if(name==='get_dividend_withholding_summary'){
   const t=tax(),sum=k=>t.reduce((a,x)=>a+x[k],0);
   return {data:[{recipient_count:t.length,gross_total:sum('gross_amount'),income_tax_total:sum('income_tax_amount'),
    local_income_tax_total:sum('local_income_tax_amount'),net_total:sum('net_amount'),withholding_recipient_count:1,
    excluded_recipient_count:2,small_amount_count:1}]};
  }
  if(name==='prepare_dividend_payment_run')return {data:{payment_run_id:'run-a',held_count:0}};
  if(name==='get_dividend_payment_run_rows')return {data:tax()};
  throw Error('Unexpected RPC '+name);
 }
};
const scopeAdminTenant=q=>q;
window.fixture={
 load:()=>fetchDividendBatchItemsPreview(batch.id),
 before:()=>{const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented;},
 vars:()=>({saved,checks,errors}),
 hold:()=>{hold=true;},release:()=>{hold=false;race?.();},
 leave:()=>{adminCertificateAuthId='actor-b';window.mockAuth('SIGNED_IN',{user:{id:'actor-b'}});},
 exportMode:()=>{DividendWorkflow.invalidate();document.getElementById('sub-tab-dividend-batches').classList.remove('active');document.getElementById('sub-tab-dividend-exports').classList.add('active');},
 group:()=>renderMemberImportPreview()
};`;
const bootstrap=cp.execFileSync('curl',['-fsSL','--max-time','12','https://cdn.jsdelivr.net/npm/bootstrap@5.3.2/dist/css/bootstrap.min.css']);
const pageHtml='<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><link rel=stylesheet href=/bs.css>'+
 '<main class="container-fluid p-2" id=tab-funds-manage><section id=sub-tab-dividend-batches class=active>'+field('create-group-biz-num')+field('md-biz-num')+
 '<div id=member-import-preview><div id=member-import-count></div><div id=member-import-summary></div><select id=member-import-filter><option>all</option></select><div class=table-responsive><table><tbody id=member-import-tbody></tbody></table></div></div>'+
 preview+'</section><section id=sub-tab-dividend-exports><p id=dividendExportLastLoaded></p><button onclick=downloadDividendBankTransferXlsx()>이체</button><button onclick=downloadDividendTaxLedgerXlsx()>장부</button><button onclick=downloadDividendHometaxPaymentStatementCsv()>명세서</button><button onclick=downloadDividendWithholdingSummaryCsv()>집계</button></section></main>'+
 '<script>document.getElementById("tab-funds-manage").classList.add("active");</script><script src="/fixture.js"></script><script src="/'+xlsx+'"></script><script src="/'+workflow+'"></script>';
const origin='https://dividend-isolated.invalid';
async function run(browser,width){
 const ctx=await browser.newContext({viewport:{width,height:900},acceptDownloads:true});
 const page=await ctx.newPage(), errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.origin!==origin){external.push(u.origin);return r.abort();}
  if(u.pathname==='/')return r.fulfill({contentType:'text/html; charset=utf-8',body:pageHtml});
  if(u.pathname==='/fixture.js')return r.fulfill({contentType:'application/javascript; charset=utf-8',body:boot+extracted});
  if(u.pathname==='/bs.css')return r.fulfill({contentType:'text/css',body:bootstrap});
  if([workflow,xlsx].includes(u.pathname.slice(1)))return r.fulfill({contentType:'application/javascript; charset=utf-8',path:u.pathname.slice(1)});
  return r.fulfill({status:204});
 });
 try{
  await page.goto(origin);await page.evaluate(()=>fixture.load());
  assert.match(await page.locator('#dividendWithholdingSummary').innerText(),/원천징수 대상 1명 · 전액지급 법인 1명 · 확인 필요 2명 · 소액부징수 1명/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
  await page.locator('#create-group-biz-num').fill('1238100001');
  await page.locator('#md-biz-num').fill('1238400001');
  assert.match(await page.locator('#create-group-biz-num-withholding').textContent(),/영리법인.+전액지급/);
  assert.match(await page.locator('#md-biz-num-withholding').textContent(),/외국법인.+별도 확인/);
  await page.evaluate(()=>fixture.group()); assert.match(await page.locator('#member-import-tbody').innerText(),/중간번호 82/);
  await page.getByRole('button',{name:'확인 필요만 보기'}).click();
  assert.equal(await page.locator('#dividendBatchItemPreviewBody tr').count(),2);
  const f=page.locator('#dividendBatchItemPreviewBody tr').filter({hasText:'가상 외국법인'});
  assert.equal(await f.getByRole('button').count(),0);
  await page.locator('[data-dividend-withholding-item="m"]').click();
  const dialog=page.getByRole('dialog');
  assert.ok(await dialog.evaluate(n=>n.getBoundingClientRect().left>=0&&n.getBoundingClientRect().right<=innerWidth));
  await dialog.getByLabel('원천징수 처리').selectOption('exclude');
  await dialog.getByRole('button',{name:'저장'}).click();
  assert.match(await dialog.getByRole('alert').textContent(),/사유/);
  await dialog.getByLabel('사유').fill('합성 조정');await dialog.getByRole('button',{name:'저장'}).click();
  await dialog.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.getElementById('dividendWithholdingSummary').textContent.includes('확인 필요 1명'));
  assert.ok((await page.evaluate(()=>fixture.vars())).checks.includes('dividendWithholdingForm'));
  assert.equal(await page.evaluate(()=>fixture.before()),false);
  await page.getByRole('button',{name:'전체 보기',exact:true}).click();
  await page.locator('[data-dividend-withholding-item="p"]').click();
  await dialog.getByLabel('원천징수 처리').selectOption('exclude');await dialog.getByLabel('사유').fill('합성 계정 전환');
  await page.evaluate(()=>fixture.hold());await dialog.getByRole('button',{name:'저장'}).click();
  await page.waitForFunction(()=>fixture.vars().saved.length===2);
  await page.evaluate(()=>fixture.leave());await dialog.waitFor({state:'hidden'});
  assert.doesNotMatch(await page.locator('#dividendBatchItemPreviewBody').innerText(),/가상 개인/);
  await page.evaluate(()=>fixture.release());
  await page.waitForFunction(()=>!fixture.before());await page.evaluate(()=>fixture.exportMode());
  const read=async n=>{
   const [d]=await Promise.all([page.waitForEvent('download',{timeout:7000}),page.getByRole('button',{name:n,exact:true}).click()]);
   return XLSX.read(fs.readFileSync(await d.path()),{type:'buffer',raw:n==='명세서'||n==='집계'});
  };
  const transfer=await read('이체'),ledger=await read('장부'),csv=await read('명세서'),summary=await read('집계');
  const rows=(wb,n=wb.SheetNames[0])=>XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1});
  assert.equal(rows(transfer,'대량이체')[0].length,6);
  assert.equal(rows(transfer,'대량이체').slice(1).reduce((s,r)=>s+r[2],0),34614);
  assert.ok(rows(transfer,'지급확정정보').some(r=>r.includes('사업자번호 중간코드')));
  assert.equal(rows(ledger).slice(1).reduce((s,r)=>s+r[9],0),34614);
  assert.ok(rows(ledger).some(r=>r.includes('소액부징수')));assert.ok(rows(ledger).some(r=>r.includes('합성 조정')));
  assert.equal(rows(csv).slice(1).reduce((s,r)=>s+Number(r[9]),0),34614);
  assert.ok(rows(csv).some(r=>r.includes('전액지급')));
  assert.ok(rows(summary)[0].includes('원천징수 제외 전액지급액'));
  assert.deepEqual((await page.evaluate(()=>fixture.vars())).errors,[]);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log(width+'px: preview, edit, scope change, non-dirty filter, and XLSX/CSV totals passed');
 }finally{await ctx.close();}
}
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true});try{await Promise.all([1280,390].map(w=>run(b,w)));}finally{await b.close();}})()
.catch(e=>{console.error(e);process.exitCode=1;});
