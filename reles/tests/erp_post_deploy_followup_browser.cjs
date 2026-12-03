'use strict';
// node --expose-internals; requests are intercepted and the data is synthetic.
const a=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto'),cp=require('node:child_process'),path=require('node:path');
const acorn=require('internal/deps/acorn/acorn/dist/acorn');
const {chromium}=require(process.env.ERP_PLAYWRIGHT||'playwright');
const read=f=>fs.readFileSync(f,'utf8'),git=(...args)=>cp.execFileSync('git',args,{encoding:'utf8',maxBuffer:12<<20});
const old=f=>git('show','c9d3a8f:'+f);
const acc=read('erp/accounting.html'),off=read('erp/officials_admin.html'),home=read('index.html');
const code=(h,...names)=>{
 const m=new Map();
 for(const [,attr,s]of h.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
  if(!s.trim()||/\bsrc=|application\/|type=["']importmap/.test(attr))continue;
  function visit(x){
   if(!x||typeof x!=='object')return;
   if(x.type==='FunctionDeclaration')m.set(x.id.name,s.slice(x.start,x.end));
   Object.values(x).forEach(value=>Array.isArray(value)?value.forEach(visit):visit(value));
  }
  visit(acorn.parse(s,{ecmaVersion:'latest',sourceType:attr.includes('module')?'module':'script'}));
 }
 return names.map(k=>{a.ok(m.has(k),k);return m.get(k);}).join('\n');
};
const sri=b=>'sha384-'+crypto.createHash('sha384').update(b).digest('base64');
const changed=git('diff','--name-only','c9d3a8f').trim().split('\n');
let checked=0;
for(const f of changed)if(f.endsWith('.html')){
 const html=read(f);code(html);
 for(const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/gi)){
  const u=tag.match(/\b(?:href|src)="([^"]+)"/)?.[1],pin=tag.match(/\bintegrity="([^"]+)"/)?.[1];
  if(!u||!pin||/^(https?:|\/\/)/.test(u))continue;
  const leaf=u.split('?')[0],local=leaf.startsWith('/')?leaf.slice(1):path.join(path.dirname(f),leaf);
  if(sri(fs.readFileSync(local))===pin)checked++;
  else a.ok(old(f).includes(tag)&&!changed.includes(local),'new SRI mismatch: '+local);
 }
}else if(f.endsWith('.js')){
 const source=read(f);
 try{acorn.parse(source,{ecmaVersion:'latest'});}
 catch(_){acorn.parse(source,{ecmaVersion:'latest',sourceType:'module'});}
}
const pin=off.match(/s\.src='committee_management_v1_1\.js[^']*';s\.integrity='([^']+)'/)[1];
a.equal(sri(fs.readFileSync('erp/committee_management_v1_1.js')),pin);
a.equal(code(acc,'accountingTaxInvoiceAllowed','captureAccountingBalanceWrite','executeClosing'),code(old('erp/accounting.html'),'accountingTaxInvoiceAllowed','captureAccountingBalanceWrite','executeClosing'));
const html=s=>'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">'+s;
const js=(...sources)=>'<script>'+sources.join('\n')+'</script>';
const src=url=>'<script src="'+url+'"></script>';
const curl=asset=>cp.execFileSync('curl',['-fsSL','--max-time','12','https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/'+asset]);
const bs={'/bs.css':curl('css/bootstrap.min.css'),'/bs.js':curl('js/bootstrap.bundle.min.js')};
const committee=source=>html('<button id="committee">위원회</button><p id="warning"></p><div id="committeeManagementArea"></div>'+js(code(source,'selectOfficialArea'),`
let officialDataAuthorized=true,committeeTabRevision=0,committeeActive=false,signatureController,signatureActive,portalResignationAdmin,officialRecordEditor,officialRegistrationChooser,officialWorkbook,committeeController,committeeLoading;
const committeeAllowed=()=>true,syncOfficialWriteControls=()=>{},paintOfficialTabs=()=>{},committeeAuthId='actor',currentCoopId='coop';
const clearAlert=()=>warning.textContent='',showAlert=m=>warning.textContent=m;window.calls=0;
const _supabase={rpc:(key,args)=>{if(key!=='committee_admin'||args.p_action!=='list')throw Error(key);calls++;return Promise.resolve({data:{rows:[{id:'x',title:'가상 위원회',state:'active',member_count:1}]}});}};
committee.onclick=()=>selectOfficialArea(true);`));
const mockAdmin=`
window.calls=[];let callback,feePaid=true, deleted=false;
window.ErpRuntimeGuard={getSessionState:async()=>({ok:true,user:{id:'actor'}})};
window.signOut=()=>callback('SIGNED_OUT',null);
const coop={id:'coop-1',name:'가상 조합',coop_legal_type:'general'};
const post={id:'post-1',coop_id:coop.id,category:'기타',title:'가상 공지',summary:'가상 본문',status_label:'임시저장',body_blocks:[],apply_enabled:true,created_at:'2026-12-01'};
window.supabase={createClient:()=>({auth:{onAuthStateChange:cb=>callback=cb},rpc:async(name,args)=>{
 calls.push(name);
 const data=({
  coop_funding_list_products:{can_edit:true,items:[]},coop_funding_list_contracts:[],
  coopco_promo_admin_context:{allowed:true,current_coop:coop.id,platform:false,coops:[coop]},
  coopco_promo_admin_list_posts:deleted?[]:[post],coopco_promo_admin_list_events:[],
  coopco_promo_admin_list_applications:[{id:'apply-1',status:'applied',applicant_name:'가상 신청인',fee_paid:feePaid}],
  coopco_promo_admin_list_import_sources:[{title:'가상 불러오기',summary:'가상 공지',body:'본문',coop_id:coop.id,source_kind:'coop_notice'}]
 })[name];
 if(name==='coopco_promo_admin_set_fee_paid')feePaid=args.p_paid;
 if(name==='coopco_promo_admin_delete_post')deleted=true;
 return {data};
}})};`;
const admin=file=>read(file).replace(/<script defer src="[^"]*(?:supabase-js|erp_runtime_guard)[^"]*"[^>]*><\/script>/g,'').replace('</head>',js(mockAdmin)+'</head>');
const role=html('<div id="roles"></div>'+src('/erp/permission_settings.js')+js(`ERPPermissionSettings.mount({rpc:async()=>({data:{revision:"role-fixture",rules:["admin","admin_home","admin_accounting","admin_all","staff"].map(role=>({scope:"role",role})),employees:[],modules:[],overrides:[],positions:[]}})},roles).read(true);`));
const proposal=html(src('/erp/assets/vendor/supabase-js-2.112.2.a57ec93710be.js')+src('/erp/proposal_tenant.js')+
 js('window.loadTenant=()=>ProposalTenant.load(supabase.createClient(location.origin,"synthetic"),"coop-1");'));
const markup=(file,id)=>{const m=file.match(new RegExp('<(input|select|textarea)\\b[^>]*\\bid="'+id+'"[^>]*>'));a.ok(m,id);
 return m[0].replace(/ on\w+="[^"]*"/g,'')+(m[1]!=='input'?file.slice(m.index+m[0].length,file.indexOf('</'+m[1]+'>',m.index))+'</'+m[1]+'>':'');};
const nav=acc.slice(acc.indexOf('<ul class="nav nav-tabs mb-4 no-print" id="accTab"'),acc.indexOf('<template id="accountingTaxInvoiceTemplate"')).replace(/ onclick="[^"]*"/g,'');
const ids=[...nav.matchAll(/data-bs-target="#(tab\w+)"/g)].map(m=>m[1]);
const fieldGroups={tabForm:['inputDesc','accountingBusinessSearch'],tabHistory:['journalHistoryKeyword'],tabPrepay:['prepayInAmount','receivableSupply'],
 tabTaxes:['vatPeriodMode'],tabStatements:['closingPretaxIncome','closingExpectedTaxPayable']};
const accounting=html('<link rel="stylesheet" href="/bs.css"><style>.tab-pane{min-height:1em}</style>'+src('/bs.js')+nav+'<div class="tab-content">'+ids.map((id,i)=>
 '<section class="tab-pane '+(i?'':'active show')+'" id="'+id+'">'+(fieldGroups[id]||[]).map(k=>markup(acc,k)).join('')+
 ({tabMoney:'<div id="accountingMoneyPanel"></div>',tabGuide:'<div id="accountingGuide"></div>'}[id]||'')+'</section>').join('')+'</div>'+
 acc.match(/<template id="accountingTaxInvoiceTemplate">[\s\S]*?<\/template>/)[0]+
 js('let accountingGuideReadMarkers=null,accountingTaxInvoiceView=null;',code(acc,'markAccountingGuideQueries','syncAccountingTaxInvoiceAccess'),`
 const escapeHtml=s=>s,mData=[],canPerform=()=>true,cancelAccountingRead=()=>{},accountingReadIdentity=()=>'coop-1';
 const accountingReadScope=()=>({identity:'coop-1'}),accountingReadScopeCurrent=()=>true;
 const _supabase={rpc:()=>({abortSignal:async()=>({data:{items:[]}})})};
 const runAccountingRead=async(_a,_b,_c,fetch,paint,_err,cb)=>{cb.start();paint(await fetch({controller:new AbortController()}));cb.finish();};
 const accountingTaxInvoiceAllowed=()=>true,mountAccountingTaxInvoice=()=>{};
 window.onload=()=>{
   document.querySelector('[data-bs-target="#tabMoney"]').addEventListener('shown.bs.tab',()=>{if(!document.querySelector('#moneyCaseSearch'))void AccountingMoney.open();});
   syncAccountingTaxInvoiceAccess();
   const guide=document.getElementById('accountingGuide');markAccountingGuideQueries(guide);
   guide.innerHTML='<input id="agPaymentMonth" type="month"><input id="agVatYear" value="2026"><select id="agVatPeriod"><option>1~3월</option><option>4~6월</option></select>';
   setTimeout(()=>document.getElementById('closingPretaxIncome').value='10,000',30);
 };`)+src('/erp/accounting_money_module.js'));
const homeFrame=html('<link rel="stylesheet" href="/bs.css"><link rel="stylesheet" href="/style.css">'+[...home.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi)].map(m=>m[0]).join('')+
 '<style>#hero{display:flex;min-height:360px}@media(max-width:991px){#navbar[aria-busy=true]{display:none}}</style>'+
 home.slice(home.indexOf('<header id="header"'),home.indexOf('<section id="sunlit-projects"')).replace('>조합원 로그인</a>','>내 정보 보기</a>')+
 src('/shared/site_inline_editor.js'));
const employee=html('<link rel="stylesheet" href="/bs.css"><div id="employee" style="width:285px"></div>'+js(
 code(read('erp/admin_employee.html'),'buildEmployeeTelegramStatusHtml'),
 "const employeeTelegramRead={owner:'me',state:'ready'},getHrSettingsOwner=()=> 'me',telegramApprovalLinkStatusMap={e:{linked:true}},formatAdminEmployeeTelegramLinkedAt=()=>'';employee.innerHTML=buildEmployeeTelegramStatusHtml('e');"));
const checkpoint=html('<form id="questionForm"><input id="questionId"><input id="typeInput"><input id="difficultyInput"><input id="statusInput"></form><p id="questionModalTitle"></p>'+
 '<form id="plantForm"><input id="plantName"></form><input id="generationKwh"><input id="note"><div id="formTitle"></div><div id="deleteModal"></div>'+
 '<input id="manageCoopActiveToggle" type="checkbox"><span id="manageActiveLabel"></span><input id="unrelated"><button id="save">모의 저장</button>'+js(
 code(read('erp/quiz_admin.html'),'openNewQuestion','saveQuestion','deleteQuestion'),code(read('erp/village_energy_monthly.html'),'closePlant','settleEntrySaved'),
 code(read('erp/platform_admin.html'),'platformEditValue','capturePlatformEdit','saveCoopActive'),`
 const $=id=>document.getElementById(id);window.checkpoints=[];
 window.ErpWorkspaceResume={checkpoint:n=>checkpoints.push(n.id)};
 let currentUser={id:'actor'},platformReadRevision=0,selectedCoop={coop_id:'coop-1'},editingPlantId='plant',plantEditorEpoch=0;
 let finish;window.releaseSave=()=>finish({data:{is_active:true}});window.savePending=()=>!!finish;
 const _supabase={rpc:()=>new Promise(ok=>{finish=ok;})},setManageStatus=()=>{},setLoadingState=()=>{},loadCoopList=async()=>{};
 $('save').onclick=saveCoopActive;
 const state={saving:false,deleteId:'quiz-1'},questionModal={show(){},hide(){}},deleteModal={hide(){}};
 const clearFormError=()=>{},renderOptionEditor=()=>{},quizContext=()=>({}),quizCurrent=()=>true,rememberQuestionDraft=()=>{};
 const collectFormPayload=()=>({p_question_id:'quiz-1'}),setQuestionSaveBusy=v=>state.saving=v,showAlert=()=>{},renderDeleteBusy=()=>{};
 let editorView,questionDraftOwner,allowSavedQuestionClose=false,deleteOwner={id:'quiz-1'},deleteIntent=0,deleteClosing=false;
 const client={rpc:async name=>{if(!['quiz_admin_save_question','quiz_admin_archive_question'].includes(name))throw Error(name);return{data:{preserved_answer_count:1}};}};
 const entryFields=['generationKwh','note'],entryDrafts=new Map();let currentId,records=[],recordsLoaded=false,currentEntryDraft={id:'',owner:'actor',key:'new',value:{}};
 const entrySnapshot=()=>Object.fromEntries(entryFields.map(id=>[id,$(id).value]));
 const retainEntryDraft=()=>{currentEntryDraft.value=entrySnapshot();};
 const sameRecordContext=()=>true,renderRows=()=>{},syncEntryControls=()=>{};
 window.quick={openNewQuestion,saveQuestion,deleteQuestion,closePlant,settle(){settleEntrySaved({draft:currentEntryDraft,context:{},snapshot:{generationKwh:'1000',note:'이전 값'},row:{}},'saved');}};
 `));
const base='https://erp-followup.invalid',mock={
 '/erp/committee':committee(off),'/erp/committee-before':committee(old('erp/officials_admin.html')),
 '/erp/roles':role,'/erp/proposal':proposal,'/erp/accounting':accounting,'/erp/checkpoint':checkpoint,'/erp/employee':employee,
 '/erp/coopco_funding_admin.html':admin('erp/coopco_funding_admin.html'),'/erp/coopco_promo_admin.html':admin('erp/coopco_promo_admin.html'),
 '/preview':homeFrame,'/preview-parent':html('<style>body{margin:0}iframe{width:100%;height:650px;border:0}</style><iframe id="preview" src="/preview?home_preview=1"></iframe>')};
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const visible=n=>n.waitFor({state:'visible',timeout:6500});
async function answer(p,text,choice){
 const d=p.locator('dialog.coop-dialog');await visible(d);a.ok((await d.innerText()).includes(text));
 await button(d,choice?'확인':'취소').click();await d.waitFor({state:'hidden'});
}
async function run(b,width){
 const c=await b.newContext({viewport:{width,height:900}}),p=await c.newPage();
 const errors=[],bad=[],external=[];
 p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 p.on('response',r=>{if(r.status()>=400)bad.push(r.status()+' '+r.url());});
 let scripts=0,failScript=false,hosts=[];
 await c.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.origin!==base){external.push(u.href);return r.abort();}
  if(mock[u.pathname])return r.fulfill({contentType:'text/html; charset=utf-8',body:mock[u.pathname]});
  if(bs[u.pathname])return r.fulfill({contentType:u.pathname.endsWith('.css')?'text/css':'application/javascript',body:bs[u.pathname]});
  if(u.pathname.startsWith('/rest/v1/')){
   const key=u.pathname.split('/').pop();
   if(key==='coop_domain_routes')a.ok(!r.request().headers().accept.includes('vnd.pgrst.object'));
   const json=({coops:{id:'coop-1',coop_name:'가상 협동조합'},ref_company_info:[],get_public_coop_branding:{coop_name:'가상 협동조합'},coop_domain_routes:hosts})[key];
   a.ok(json,key);return r.fulfill({json});
  }
  if(u.pathname.endsWith('/committee_management_v1_1.js')){scripts++;if(failScript){failScript=false;return r.fulfill({status:503,body:'isolated retry'});}}
  const file='.'+u.pathname;
  if(!fs.existsSync(file)||!fs.statSync(file).isFile())return r.fulfill({status:204});
  return r.fulfill({path:file,contentType:u.pathname.endsWith('.css')?'text/css':u.pathname.endsWith('.js')?'application/javascript':undefined});
 });
 const go=u=>p.goto(base+u);
 try{
  await go('/erp/committee-before');await button(p,'위원회').click();
  await p.waitForFunction(()=>warning.textContent.includes('다시 눌러 주세요.'));
  a.equal(await p.evaluate(()=>calls),0);
  await go('/erp/committee');const prev=scripts;await button(p,'위원회').click();
  await visible(p.getByRole('heading',{name:'가상 위원회'}));
  a.equal(scripts,prev+1);a.equal(await p.evaluate(()=>calls),1);a.equal(await p.locator('#warning').textContent(),'');
  await go('/erp/proposal');a.equal(await p.evaluate(async()=>(await loadTenant()).homepage),'');
  hosts=[{hostname:'sample.example.com'}];
  a.equal(await p.evaluate(async()=>(await loadTenant()).homepage),'https://sample.example.com/');
  await go('/erp/roles');await p.getByRole('tab',{name:'기본 권한 규칙'}).click();
  await p.locator('summary').filter({hasText:'고급 규칙 보기'}).click();
  await p.getByLabel('고급 규칙 구분').selectOption('role');
  const options=await p.getByLabel('추가 역할 선택').locator('option').evaluateAll(ns=>Object.fromEntries(ns.map(n=>[n.value,n.text])));
  a.equal(options.admin_accounting,'회계 관리자');a.equal(options.admin_home,'홈페이지 관리자');a.ok(Object.values(options).every(s=>/[가-힣]/.test(s)));
  await go('/erp/accounting');
  const tabs=p.locator('#accTab [data-bs-target]');a.equal(await tabs.count(),10);
  for(const n of await tabs.all()){await n.click();const id=await n.getAttribute('data-bs-target');await visible(p.locator(id));}
  await p.locator('#accTab [data-bs-target="#tabMoney"]').click();
  await p.locator('#moneyGuideSearch').fill('카드');await p.locator('#moneyCaseSearch').fill('가상 검색');
  a.equal(await p.locator('#moneyGuideSearch[data-erp-query-control],#moneyCaseSearch[data-erp-query-control]').count(),2);
  a.equal(await p.locator('#agPaymentMonth[data-erp-query-control],#agVatYear[data-erp-query-control],#agVatPeriod[data-erp-query-control]').count(),3);
  a.ok(await p.locator('#closingPretaxIncome').evaluate(n=>n.readOnly&&n.hasAttribute('data-erp-query-control')&&n.value==='10,000'));
  for(const id of ['inputDesc','prepayInAmount','receivableSupply'])a.equal(await p.locator('#'+id).getAttribute('data-erp-query-control'),null);
  await go('/erp/checkpoint');await p.locator('#unrelated').fill('유지');await p.locator('#manageCoopActiveToggle').check();
  await button(p,'모의 저장').click();await p.waitForFunction(()=>savePending());await p.evaluate(()=>releaseSave());
  await p.waitForFunction(()=>checkpoints.includes('manageCoopActiveToggle'));
  await p.locator('#generationKwh').fill('1000');await p.locator('#note').fill('새 입력');
  await p.evaluate(async()=>{quick.openNewQuestion();await quick.saveQuestion(new Event('submit'));await quick.deleteQuestion();quick.closePlant();quick.settle();});
  a.deepEqual(await p.evaluate(()=>checkpoints),['manageCoopActiveToggle','questionForm','questionForm','deleteModal','plantForm','generationKwh']);
  a.equal(await p.locator('#note').inputValue(),'새 입력');a.equal(await p.locator('#unrelated').inputValue(),'유지');
  await go('/erp/coopco_funding_admin.html');
  await p.locator('#fund-product').click();await p.locator('#fund-dialog [name=product_name]').fill('가상 펀딩');
  await p.locator('#fund-close').click();await answer(p,'저장하지 않은 내용을 닫을까요?',false);
  a.equal(await p.locator('#fund-dialog [name=product_name]').inputValue(),'가상 펀딩');
  await p.locator('#fund-close').click();await answer(p,'저장하지 않은 내용을 닫을까요?',true);
  await p.locator('#fund-dialog').waitFor({state:'hidden'});
  await go('/erp/coopco_promo_admin.html');
  await p.locator('#pa-new').click();await p.locator('#pa-editor [name=title]').fill('가상 초안');
  await p.locator('#pa-cancel').click();await answer(p,'저장하지 않은 작성 내용을 버릴까요?',false);
  a.equal(await p.locator('#pa-editor [name=title]').inputValue(),'가상 초안');
  await p.locator('#pa-cancel').click();await answer(p,'저장하지 않은 작성 내용을 버릴까요?',true);
  await button(p,'신청자').click();await button(p,'납부 확인').click();await answer(p,'납부 확인을 해제할까요?',false);
  a.equal(await p.evaluate(()=>calls.filter(x=>x.endsWith('set_fee_paid')).length),0);
  await button(p,'납부 확인').click();await answer(p,'납부 확인을 해제할까요?',true);
  await visible(button(p,'납부 대기'));a.equal(await p.evaluate(()=>calls.filter(x=>x.endsWith('set_fee_paid')).length),1);
  await button(p,'게시글 목록').click();await button(p,'삭제').click();await answer(p,'이 글을 삭제할까요?',false);
  await button(p,'삭제').click();await answer(p,'이 글을 삭제할까요?',true);await visible(p.getByText('등록된 게시글이 없습니다.'));
  await go('/erp/coopco_promo_admin.html');await button(p,'삭제').click();
  await visible(p.locator('dialog.coop-dialog'));await p.evaluate(()=>signOut());
  await answer(p,'이 글을 삭제할까요?',true);
  a.equal(await p.evaluate(()=>calls.filter(x=>x.endsWith('delete_post')).length),0,'stale confirmation cannot delete');
  await go('/erp/employee');
  a.ok(await p.locator('.badge').evaluate(n=>n.offsetWidth<n.parentElement.offsetWidth/2));
  await go('/preview-parent');
  const f=p.frameLocator('#preview'),actions=f.locator('#hero > .home-inline-section-actions');
  await p.evaluate(()=>document.getElementById('preview').contentWindow.postMessage({type:'coop-home-preview-settings',settings:{inline_fields:{},site_preview:{sections:[]}}},location.origin));
  await visible(actions);
  a.equal(await actions.locator('button').count(),3);
  a.ok(await actions.evaluate((bar,mobile)=>{
   const rect=bar.getBoundingClientRect(),auth=document.getElementById('homeAuthLink').getBoundingClientRect();
   return mobile?getComputedStyle(bar).position==='relative'&&rect.top>=auth.bottom&&rect.right<=innerWidth:getComputedStyle(bar).position==='absolute';
  },width===390));
  a.deepEqual(bad,[]);a.deepEqual(errors,[]);a.deepEqual(external,[]);
  await go('/erp/committee');failScript=true;
  await button(p,'위원회').click();await p.waitForFunction(()=>warning.textContent.includes('다시 눌러 주세요.'));
  await button(p,'위원회').click();await visible(p.getByRole('heading',{name:'가상 위원회'}));
  a.equal(bad.length,1);a.ok(bad[0].startsWith('503 '));
  console.log(width+'px: committee first click/retry, accounting 10 tabs (invoice synthetic only), scoped checkpoints, 4 dialogs, optional route, labels and preview; normal path 0 errors');
 }finally{await c.close();}
}
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true});try{await Promise.all([1280,390].map(w=>run(b,w)));}finally{await b.close();}console.log('Local SRI matches: '+checked);})().catch(e=>{console.error(e);process.exitCode=1;});
