const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const path=require('node:path');
const {chromium}=require(process.env.COOPCO_PLAYWRIGHT||'playwright');
const html=fs.readFileSync('erp/registry.html','utf8');
const main=fs.readFileSync('erp/registry_v0150.js','utf8');
const sha=bytes=>'sha384-'+crypto.createHash('sha384').update(bytes).digest('base64');
for(const tag of html.matchAll(/<(?:link|script) [^>]*integrity="[^"]*"[^>]*>/g)){
 const url=tag[0].match(/(?:href|src)="([^"]+)"/)[1],file=url.startsWith('/')?'.'+url.split('?')[0]:'erp/'+url.split('?')[0];
 assert.ok(tag[0].includes(sha(fs.readFileSync(file))),file);
}
assert.ok(main.includes(sha(fs.readFileSync('erp/registry_resignation_v2.js'))));
assert.ok(!html.includes('id="applicantType"')&&!main.includes("$('applicantType')"));
const modelPrepare=()=>{
 require('../../erp/registry_model_v062.js');require('../../erp/registry_documents_model_v064.js');require('../../erp/registry_documents_secure_v034.js');
 require('../../erp/registry_pdf_20260624_v3.js');require('../../erp/registry_documents_pdf_v041.js');
};
const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
const coop='20000000-0000-0000-0000-000000000001';
const charter='<p>제46조(임원의 정수) ① 조합의 임원으로 이사장 1명을 포함한 3명 이상 21명 이내의 이사와 1명 이상 3명 이내의 감사를 둔다.</p><p>제47조(임원의 선임)</p>';
const executive=(id,role,name='가상 임원')=>({id,coop_id:coop,member_id:'m'+id,status:'active',category:'executive',is_registered:true,role,name,
 term_start_date:'2020-01-01',term_end_date:'2099-12-31',real_end_date:null});
async function testRulesAndRoster(){
 const M=globalThis.CoopRegistryModel,D=globalThis.CoopRegistryDocumentsModel,S=globalThis.CoopRegistryDocumentsSecure;
 const types={kinds:['resignation'],resolutionRequired:true,resignationTarget:{officialId:'7'}};
 assert.equal(M.needsLegacySources(types),false);
 assert.equal(M.changeScope(types).resolutionRequired,false);
 assert.ok(!D.requirements(types).some(x=>x.key==='assembly'));
 assert.ok(D.requirements({...types,kinds:['resignation','appointment']}).some(x=>x.key==='assembly'));
 assert.equal(M.needsLegacySources({...types,kinds:['resignation','appointment']}),true);
 const minimum=M.charterOfficerMinimum(charter.replace(/<[^>]+>/g,' '));
 assert.deepEqual(minimum,{directors:3,auditors:1});
 assert.equal(M.charterOfficerMinimum('임원은 10명을 둘 수 있다.'),null);
 const all=[executive(1,'이사장','가상 이사장'),executive(2,'이사','다른 이사'),executive(3,'이사','정상 이사'),executive(4,'감사','가상 감사'),executive(7,'이사','사임 예정')];
 assert.equal(M.resignationElection(all,day,'7',coop,minimum).requiresElection,false);
 assert.equal(M.resignationElection(all.filter(x=>x.id!==3),day,'7',coop,minimum).requiresElection,true);
 assert.equal(M.resignationElection(all,day,'1',coop,minimum).requiresElection,false);
 assert.equal(M.resignationElection(all,day,'4',coop,minimum).requiresElection,true);
 assert.ok(D.sameOfficerName('홍 길동','홍길동'));
 assert.equal(D.sameOfficerName('홍길동','황길동'),false);
 const members=all.map(r=>({id:'uuid'+r.id,coop_id:coop,member_id:r.member_id,name:r.name.replaceAll(' ',''),member_type:'개인',updated_at:day}));
 let sensitiveReads=0,lookupReads=0,wrong=false;
 function query(rows){
  return {eq(key,val){rows=rows.filter(r=>r[key]===val);return this;},in(key,vals){rows=rows.filter(r=>vals.includes(r[key]));return this;},
   select(){return this;},order(){return this;},range(){return this;},limit(){return this;},abortSignal(){return this;},
   then(result){return Promise.resolve({data:rows.map(r=>({...r})),count:rows.length}).then(result);}};
 }
 const client={from(name){if(name==='coop_officials')return query(all);
  lookupReads++;return query(members.map(r=>wrong&&r.member_id==='m2'?{...r,name:'실제 불일치'}:r));},
  rpc(){sensitiveReads++;return query(members.map(r=>({...r,decrypted_rrn:'8404021000000',phone:'010-0000-0000',address:'가상시'})));}};
 const scope={coop,cutoff:day,signal:new AbortController().signal,current:()=>true,verify:async()=>{},postChange:true,excludeOfficialId:'7'};
 const preview=await S.load('officers',client,{...scope,preview:true});
 assert.deepEqual(preview.map(r=>r.name),['가상 이사장','다른 이사','정상 이사','가상 감사']);
 assert.ok(preview.every(r=>!r.identity&&!r.address&&!r.phone));
 assert.equal(sensitiveReads,0);assert.equal(lookupReads,0);
 const final=await S.load('officers',client,{...scope,pin:'synthetic'});
 assert.deepEqual(final.map(r=>r.name),preview.map(r=>r.name));assert.equal(sensitiveReads,1);
 wrong=true;
 await assert.rejects(()=>S.load('officers',client,{...scope,pin:'synthetic'}),e=>e.code==='REGISTRY_OFFICER_LINK_MISMATCH');
 assert.equal(sensitiveReads,1);
 console.log('PASS scoped roster: selected officer excluded, preview names only, matching formatting accepted, wrong identity refused, charter minimum and assembly rules');
}
async function testPdf(){
 modelPrepare();
 const lib=require('../../erp/assets/vendor/pdf-lib-1.17.1.min.js'),fontkit=require('../../erp/assets/vendor/pdf-fontkit-1.1.1.min.js');
 const src={
   coopId:coop,companyName:'가상햇빛협동조합',reporterName:'가상이사장',reporterBirth:'1984-04-02',reporterAddress:'경기도 예시시 서구 참조로 12345, 102동 1401호 (가상도시햇빛타워 정문 옆 건물)',reporterPhone:'010-0000-0012',
   chairName:'가상이사장',chairIdentity:'840402-1000000',chairAddress:'가상시 테스트로 12',chairPhone:'010-0000-0012',
   companyPhone:'031-000-0000',officeAddress:'가상시 테스트로 34',companyEmail:'fixture@example.invalid',
   submissionMode:'chair',kinds:['resignation'],official_resignation:'7',printDate:day,documentBundle:{revision:1},
   resignationCase:{officialId:'7',name:'가상사임자',role:'이사',reason:'개인 사정으로 사임합니다.',effectiveOn:day,revision:'fixture-revision'}
 };
 const model={input:src,rows:[{key:'resignation',label:'임원 사임',before:'이사 가상사임자',after:'사임'}]};
 const templ=filename=>new Uint8Array(fs.readFileSync('erp/registry-assets/'+filename));
 const proof={coop,revision:1,pdfs:[],verified:true,
   resignation:{...src.resignationCase},officers:[{sequence:1,role:'이사장',name:'가상이사장',identity:'840402-1000000',address:'가상시',phone:'010-0000-0012'}]};
 const provided={lib,fontkit,original:templ('change-report-20260624.pdf'),font:new Uint8Array(fs.readFileSync('erp/assets/hr-forms/NanumGothic-Regular.ttf')),
   templates:{'officers-annex3-20200929.pdf':templ('officers-annex3-20200929.pdf')},test:true};
 const result=await globalThis.CoopRegistryPdf.create(model,provided,{coop,outputVerified:true,documents:proof});
 const pdf=await lib.PDFDocument.load(result);assert.equal(pdf.getPageCount(),6);
 for(const p of pdf.getPages().slice(-2)){assert.equal(p.getWidth(),595);assert.equal(p.getHeight(),842);}
 if(process.env.REGISTRY_TEST_PDF)fs.writeFileSync(process.env.REGISTRY_TEST_PDF,result);
 console.log('PASS official PDF front/back, change attachment, officer roster, two resignation sheets (6 pages)');
}

const fixtureOrigin='https://registry-fixture.invalid';
function officialFixture(){
 const source=fs.readFileSync('erp/officials_admin.html','utf8');
 const slice=(from,to)=>{const i=source.indexOf(from),j=source.indexOf(to,i+from.length);assert.ok(i>=0&&j>i,from);return source.slice(i,j);};
 const mark=slice('  <div id="officialEndModal"','  <div id="electionImportModal"');
 const rows=[
  {...executive(7,'이사','가상 임원'),term_count:1,record_name_overridden:true},
  {...executive(8,'이사','가상 임원'),term_count:2,record_name_overridden:true},
  {...executive(9,'이사','가상 비등기'),is_registered:false,term_count:1},
  {...executive(10,'대의원','가상 대의원'),category:'delegate',is_registered:false,term_count:1},
  {...executive(11,'이사','가상 사임 대기'),status:'resignation_pending',term_count:1}
 ];
 const controls=[
  slice('    function officialWriteAllowed()','    let portalResignationAdmin'),
  slice('    function roleLabel(role)','    function getEnabledOfficialRoles'),
  slice('    function getLocalDateInputValue','    function updateSelectedMemberBox'),
  slice('    function officialIdentityKindLabel','    async function loadOfficials')
 ].join('\n');
 const fixture=String.raw`
 let officialDataAuthorized=true,officialWriteAuthorized=true,committeeActive=false,officialWriteRevision=0,committeeTabRevision=0;
 let committeeAuthId='fixture-actor',currentCoopId='fixture-coop',pendingEndOfficial=null,officialEndReturnFocus=null,officialEndPreviousBodyOverflow='';
 const getFilteredOfficialRows=()=>officialRowsCache;
 const getOfficialMemberGroups=rows=>rows.map(row=>({memberId:row.member_id,displayName:row.name,rows:[row]}));
 const categoryLabel=category=>category==='executive'?'임원':'대의원',escapeHtml=value=>String(value);
 const showAlert=message=>{window.lastError=message;};
 window.officialFixture={
  invalidate(){officialWriteRevision++;},
  setPermission(value){officialWriteAuthorized=value;renderOfficialList();},
  setStatus(id,status){const row=officialRowsCache.find(r=>r.id===id);row.status=status;}
 };
 `;
 return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
  +'<style>.d-none{display:none!important}.overlay-backdrop{position:fixed;inset:0;background:white}.overlay-panel{padding:10px}button{min-height:30px}</style>'
  +'<script src="/shared/coop_dialog.js"></script><script src="/erp/workspace_resume.js"></script></head><body>'
  +'<table><tbody id="officialListBody"></tbody></table>'+mark
  +'<script>const officialRowsCache='+JSON.stringify(rows)+';'+fixture+controls+'\nrenderOfficialList();</script></body></html>';
}

async function handoffFromOfficials(p,mode){
 const workspace=mode==='workspace';
 await p.goto(fixtureOrigin+'/erp/'+(workspace?'workspace.html':'officials_admin.html'));
 const source=workspace?p.frameLocator('#handoffFrame'):p;
 const sourceFrame=workspace?await p.locator('#handoffFrame').elementHandle().then(frame=>frame.contentFrame()):p;
 const registered=source.locator('[data-end-id="7"]');
 const popup=()=>p.locator('dialog.coop-dialog[open]');
 assert.equal(await source.locator('[data-end-id="11"]').count(),0);
 await source.locator('[data-end-id="9"]').click();
 assert.match(await source.locator('#officialEndContext').innerText(),/가상 비등기/);
 assert.equal(await source.locator('#officialResignationDocumentLabel').innerText(),'사임서 (선택)');
 await source.locator('#officialEndModal').getByRole('button',{name:'취소',exact:true}).click();
 await source.locator('[data-end-id="10"]').click();
 assert.equal(await source.locator('#officialEndTitle').innerText(),'직책 중도 종료');
 await source.locator('#officialEndModal').getByRole('button',{name:'취소',exact:true}).click();

 await registered.click();
 assert.match(await popup().innerText(),/가상 임원 이사의 사임 신고서를 작성할까요/);
 assert.equal(await source.locator('#officialEndModal').isVisible(),false);
 await popup().getByRole('button',{name:'취소',exact:true}).click();
 assert.equal(await registered.evaluate(n=>n===n.ownerDocument.activeElement),true);
 assert.match(sourceFrame.url(),/officials_admin/);

 await registered.click();
 await sourceFrame.evaluate(()=>officialFixture.invalidate());
 await popup().getByRole('button',{name:'확인',exact:true}).click();
 assert.match(sourceFrame.url(),/officials_admin/);
 await registered.click();
 await sourceFrame.evaluate(()=>officialFixture.setStatus(7,'resignation_pending'));
 await popup().getByRole('button',{name:'확인',exact:true}).click();
 assert.match(sourceFrame.url(),/officials_admin/);
 await sourceFrame.evaluate(()=>{officialFixture.setStatus(7,'active');officialFixture.setPermission(false);});
 assert.equal(await source.locator('[data-end-id]').count(),0);
 await sourceFrame.evaluate(()=>officialFixture.setPermission(true));

 // Same name and role, different term; only the clicked record ID may cross pages.
 await registered.click();
 await popup().getByRole('button',{name:'확인',exact:true}).click();
 await sourceFrame.waitForURL(new RegExp('/erp/registry\\.html\\?kind=resignation&official=7$'));
 if(workspace)assert.deepEqual(await p.evaluate(()=>window.handoffNavigations),['/erp/registry.html?kind=resignation&official=7']);
 return source;
}

async function testPage(browser,width,chairFlow=false,handoff=''){
 const p=await browser.newPage({viewport:{width,height:850},serviceWorkers:'block'}),errors=[],requests=[];
 p.setDefaultTimeout(10000);
 const needed=/registry_(?:model_v062|v0150|pdf_20260624_v3|preview_sheets_v1|roster_math|documents_model_v064|documents_ui_v054|documents_secure_v034|documents_sources|documents_pdf_v041|checklist)\.js|number_input.js/;
 const fixtureHtml=html.replace(/<script\b[^>]*src="[^"]+"[^>]*><\/script>/g,tag=>needed.test(tag)?tag:'');
 p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(({coop,charter,day,officers,chairFlow,handoff})=>{
  const q=(data,count)=>({then(resolve){return Promise.resolve({data,count:Array.isArray(data)?data.length:count,error:null}).then(resolve);},
   select(){return this;},eq(key,val){if(Array.isArray(data))data=data.filter(r=>r[key]===val);return this;},limit(){return this;},order(){return this;},range(){return this;},in(key,vals){if(Array.isArray(data))data=data.filter(r=>vals.includes(r[key]));return this;},
   maybeSingle(){return this;},ilike(){return this;},abortSignal(){return this;}});
  const actor='browser-fixture';
  window.rpcNames=[];window.actions=[];window.printInvoked=false;window.syntheticPrint=false;const createBlobURL=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>window.syntheticPrint&&blob.type==='application/pdf'?createBlobURL(new Blob(['<!doctype html><script>window.print=()=>{parent.printInvoked=true;window.dispatchEvent(new Event("afterprint"));};<\/script>'],{type:'text/html'})):createBlobURL(blob);if(location.pathname==='/erp/registry.html')window.CoopDialog={confirm:async()=>true};let registration=null,lockDenied=true;window.allowOutput=()=>{lockDenied=false;};let successorActive=false;window.activateSuccessor=()=>{successorActive=true;officers.find(x=>x.id===1).status='active';officers.find(x=>x.id===7).status='resignation_pending';};
  const allMembers=officers.map(row=>({coop_id:coop,id:'member-'+row.id,member_id:row.member_id,name:row.name,member_type:'개인',
    updated_at:'fixture',decrypted_rrn:'700101-1000001',phone:'010-0000-0000',address:'가상시 햇빛로 1'}));
  window.supabase={createClient:()=>({auth:{onAuthStateChange(){}},from(name){
   if(name==='site_documents')return q([{id:'charter',coop_id:coop,category:'doc',is_active:true,is_current:true,title:'정관',content:charter}],1);
   if(name==='coop_officials')return q(officers,officers.length);
   if(name==='coop_members')return q(allMembers,allMembers.length);
   if(name==='ref_company_info')return q([{coop_id:coop,key:'company_name',value:'가상 협동조합'},{coop_id:coop,key:'company_address',value:'가상시 햇빛로 1'}]);
   return q([],0);
  },rpc(name,args){
   rpcNames.push(name);
   if(name==='erp_registry_source_continuation_ids')return q([]);
   if(name==='erp_list_approval_employees')return q([]);
   if(name==='member_export_secure_pin_status')return q(true);
   if(name==='get_full_members_secure'&&args.p_pin==='fixture-only')return q(allMembers.map(x=>({...x})),allMembers.length);
   if(name==='erp_registry_resignation'&&args.p_action==='list'){
    const official={id:'7',name:chairFlow?'가상 전임':'가상 임원',role:chairFlow?'이사장':'이사',stage:'eligible'};
    return q({coop_id:coop,officials:handoff?[{...official,id:'8'},official]:[official]});
   }
   if(name==='erp_registry_resignation'){
    const act=args.p_action;actions.push(act);
    if(act==='register')registration={revision:'fixture-director-revision',...args.p_values,officer_status:'resignation_pending'};
    if(act==='lock_output'){
     if(lockDenied||chairFlow&&args.p_values.successor_id!=='1')return {then(resolve){return Promise.resolve({error:{message:'REGISTRY_RESIGNATION_CHANGED'}}).then(resolve);},abortSignal(){return this;}};
     registration={...registration,document_output_at:day};
    }
    return q({coop_id:coop,official_id:'7',eligible:true,name:chairFlow?'가상 전임':'가상 임원',role:chairFlow?'이사장':'이사',term_start_date:day,term_end_date:'2099-12-31',...registration,...(chairFlow?{officer_status:successorActive?'resignation_pending':'active',successor_required:!successorActive,successor_id:successorActive?'1':null,cancel_blocked:successorActive}:{})});
   }
   return q(null,0);
  }})};
  window.ErpRuntimeGuard={requireUser:async()=>({ok:true,authUser:{id:actor}}),enforce:async()=>({ok:true,runtime:{coop_id:coop,modules:{member_admin:true},effective_permissions:['member.admin']}})};
  window.ErpWorkspaceResume={register(){},checkpoint(){},navigate(){}};
 },{coop,charter,day,chairFlow,handoff,officers:[{...executive(1,'이사장',chairFlow?'가상 후임':'가상 임원'),status:chairFlow?'inactive':'active'},executive(2,'이사'),executive(4,'감사'),executive(7,chairFlow?'이사장':'이사',chairFlow?'가상 전임':'가상 임원'),
  ...(width===1280?[executive(3,'이사')]:[])]});
 await p.route('**/*',route=>{
  const u=new URL(route.request().url());requests.push(u.pathname);
  if(u.hostname!=='registry-fixture.invalid')return route.abort();
  if(u.pathname==='/erp/registry.html')return route.fulfill({body:fixtureHtml,contentType:'text/html'});
  if(handoff&&u.pathname==='/erp/officials_admin.html')return route.fulfill({body:officialFixture(),contentType:'text/html;charset=utf-8'});
  if(handoff&&u.pathname==='/erp/workspace.html')return route.fulfill({contentType:'text/html;charset=utf-8',body:
   '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script src="/shared/coop_dialog.js"></script><script src="/erp/workspace_boot.js"></script><iframe id="handoffFrame" style="width:100%;height:760px" src="/erp/officials_admin.html"></iframe><script>window.handoffNavigations=[];window.ErpWorkspaceShell={navigate(value){const route=window.ErpWorkspaceRoute.route(value);if(!route)return false;window.handoffNavigations.push(route);document.getElementById("handoffFrame").src=route;return true;}};</script>'});
  const local=path.join(process.cwd(),u.pathname);
  if(!local.startsWith(process.cwd()+'/')||!fs.existsSync(local))return route.fulfill({status:404});
  return route.fulfill({path:local,...(u.pathname.endsWith('.mjs')?{contentType:'text/javascript'}:{})});
 });
 if(handoff){
  const missing=handoff==='missing';
  const target=missing?p:await handoffFromOfficials(p,handoff).catch(error=>{
   throw new Error(handoff+': '+errors.join('; '),{cause:error});
  });
  if(missing)await p.goto(fixtureOrigin+'/erp/registry.html?kind=resignation&official=999');
  if(missing){
   await target.getByText('선택한 임원을 현재 조합의 사임 대상 목록에서 찾지 못했습니다.',{exact:true}).waitFor();
   assert.equal(await target.locator('#official_resignation').inputValue(),'');
  }else{
   await target.locator('#resignationDraft').waitFor();
   assert.equal(await target.locator('#official_resignation').inputValue(),'7');
   assert.equal(await target.locator('#official_resignation option:checked').innerText(),'가상 임원 · 이사');
  }
  assert.deepEqual(await target.locator('[name=kind]:checked').evaluateAll(nodes=>nodes.map(n=>n.value)),['resignation']);
  assert.equal(await target.locator('#resignationSave').isEnabled(),false);
  assert.deepEqual(await target.locator('body').evaluate(()=>window.actions),missing?[]:['get']);
  assert.equal(requests.some(url=>url.startsWith('/storage/')),false);
  assert.deepEqual(errors,[]);
  console.log('PASS Chrome',width,handoff,'confirmation/cancel, exact target, no resignation recorded');
  await p.close();return;
 }
 await p.goto('https://registry-fixture.invalid/erp/registry.html'+(chairFlow?'?kind=resignation&official=7':''));
 await p.locator('#registryForm').waitFor();
 if(chairFlow){
  await p.locator('#resignationSuccessor').waitFor();
  assert.match(await p.locator('#resignationSuccessor').textContent(),/후임 이사장/);
  assert.equal(await p.locator('#official_resignation').inputValue(),'7');
  await p.locator('#resignationEffective').fill(day);await p.locator('#resignationReason').fill('가상 후임 처리');
  await p.locator('#resignationSave').click();await p.locator('#resignationCopies').waitFor();
  await p.locator('#preview').click();assert.equal(await p.locator('#secureOutputDialog').isVisible(),false);
  await p.evaluate(()=>activateSuccessor());await p.locator('#loadBasics').click();
  await p.waitForFunction(()=>document.getElementById('reporterName').textContent==='가상 후임');
  await p.waitForFunction(()=>document.getElementById('resignationSuccessor').hidden);
  await p.locator('[name=kind][value=chair]').check();
  await p.waitForFunction(()=>document.getElementById('chairBefore').value==='가상 전임'&&document.getElementById('chairAfter').value==='가상 후임');
  await p.locator('[name=kind][value=chair]').uncheck();
  await p.locator('#preview').click();await p.getByLabel('보안명부 PIN').fill('fixture-only');await p.getByRole('button',{name:'준비',exact:true}).click();
  await p.locator('#registryPreviewSheets canvas').nth(5).waitFor({timeout:20000});
  assert.equal(await p.locator('#download').isEnabled(),true);
  await p.evaluate(()=>allowOutput());const downloaded=p.waitForEvent('download',{timeout:25000});
  await p.locator('#download').click();await p.getByLabel('보안명부 PIN').fill('fixture-only');await p.getByRole('button',{name:'준비',exact:true}).click();
  assert.equal((await downloaded).suggestedFilename(),'시청_변경신고_작성자료.pdf');
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
  assert.deepEqual(errors,[]);await p.close();console.log('PASS Chrome',width,'deep link, successor gate, new declarant, full locked PDF');return;
 }
 assert.equal(requests.filter(r=>r.includes('registry_resignation_v2.js')).length,0);
 assert.equal(await p.locator('[name=kind]:checked').count(),0);
 assert.equal(await p.locator('#annualPeriodBox').isVisible(),false);
 assert.equal(await p.locator('#registryBasicsDetail').isVisible(),false);
 await p.locator('#registryBasicsToggle').click();
 assert.equal(await p.locator('#registryBasicsDetail').isVisible(),true);
 await p.locator('#registryBasicsToggle').click();
 await p.locator('#modeProxy').click();
 assert.equal(await p.locator('#proxyFields').isVisible(),true);
 await p.waitForFunction(()=>rpcNames.includes('erp_list_approval_employees'));
 assert.equal(await p.getByText('대리 제출자 구분').count(),0);
 assert.equal(await p.locator('#applicantBirth').count(),1);
 await p.locator('#modeChair').click();
 assert.equal(await p.locator('#proxyFields').isVisible(),false);
 await p.locator('[name=kind][value=resignation]').check();
 await p.getByText('가상 임원 · 이사',{exact:true}).waitFor({state:'attached'});
 assert.equal(await p.locator('#loadSources').isVisible(),false);
 assert.equal(await p.locator('#resolutionRequired').isVisible(),false);
 await p.locator('#official_resignation').selectOption('7');
 await p.getByText(width===1280?/남는 이사 3명·감사 1명/:/보궐선거가 필요합니다/).waitFor();
 if(width===1280)assert.doesNotMatch(await p.locator('#resolutionStatus').textContent(),/보궐선거가 필요/);
 assert.equal((await p.evaluate(()=>rpcNames)).includes('get_full_members_secure'),false);
 await p.getByRole('button',{name:'임원명부 미리보기'}).click();
 await p.getByRole('dialog',{name:'출력용 개인정보 확인'}).waitFor();
 assert.equal((await p.evaluate(()=>rpcNames)).includes('get_full_members_secure'),false);
 await p.getByLabel('보안명부 PIN').fill('fixture-only');
 await p.getByRole('button',{name:'준비',exact:true}).click();
 await p.locator('#registryPreviewSheets canvas').first().waitFor({state:'visible',timeout:15000});
 assert.equal((await p.evaluate(()=>rpcNames)).filter(x=>x==='get_full_members_secure').length,1);
 assert.equal(await p.locator('#pdfPreview').getAttribute('src'),null);
 await p.getByRole('button',{name:'미리보기 닫기',exact:true}).click();
 assert.equal(await p.locator('#pdfPreview').getAttribute('src'),null);
 const requestActions=await p.evaluate(()=>rpcNames.filter(name=>name==='erp_registry_resignation'));
 assert.equal(requestActions.length,2);
 await p.locator('[name=kind][value=appointment]').check();
 assert.equal(await p.locator('#loadSources').isVisible(),true);
 assert.match(await p.locator('#resolutionStatus').textContent(),/총회 의결이 필요/);
 assert.equal(requests.filter(r=>r.includes('registry_resignation_v2.js')).length,1);
 assert.equal((await p.evaluate(()=>rpcNames)).filter(name=>name==='erp_registry_resignation').length,2);
 await p.locator('[name=kind][value=appointment]').uncheck();
 await p.locator('#resignationEffective').fill(day);
 await p.locator('#resignationReason').fill('합성 사임 사유');
 await p.locator('#resignationSave').click();
 await p.locator('#resignationCancel').waitFor();
 await p.locator('#preview').click();await p.getByLabel('보안명부 PIN').fill('fixture-only');await p.getByRole('button',{name:'준비',exact:true}).click();
 await p.locator('#registryPreviewSheets canvas').nth(5).waitFor({timeout:20000});
 assert.equal((await p.evaluate(()=>actions.filter(x=>x==='lock_output'))).length,0);
 assert.equal(await p.locator('#download').isEnabled(),true);
 await p.locator('#download').click();await p.getByLabel('보안명부 PIN').fill('fixture-only');await p.getByRole('button',{name:'준비',exact:true}).click();
 await p.waitForFunction(()=>actions.includes('lock_output'));
 await p.waitForFunction(()=>!document.getElementById('preview').disabled);
 assert.equal(await p.locator('#resignationCancel').isVisible(),true);
 await p.evaluate(()=>allowOutput());
 const download=p.waitForEvent('download',{timeout:25000});
 await p.locator('#download').click();await p.getByLabel('보안명부 PIN').fill('fixture-only');await p.getByRole('button',{name:'준비',exact:true}).click();
 const file=await download;assert.equal(file.suggestedFilename(),'시청_변경신고_작성자료.pdf');
 const reader=fs.readFileSync(await file.path());assert.equal(reader.subarray(0,5).toString(),'%PDF-');
 assert.equal(await p.locator('#resignationCancel').isVisible(),false);
 assert.equal(await p.locator('#resignationEffective').isEditable(),false);
 if(width===1280){
  await p.evaluate(()=>{window.syntheticPrint=true;});
  await p.locator('#print').click();await p.getByLabel('보안명부 PIN').fill('fixture-only');await p.getByRole('button',{name:'준비',exact:true}).click();
  await p.waitForFunction(()=>window.printInvoked);
  assert.equal(await p.locator('#pdfPreview').getAttribute('src'),null);
 }
 await p.locator('[name=kind][value=capital]').check();
 assert.equal(await p.locator('#annualPeriodBox').isVisible(),true);
 await p.locator('#unit').fill('12345');assert.equal(await p.locator('#unit').inputValue(),'12,345');
 const unformatted=await p.locator('#unit').evaluate(e=>window.ERPNumberInput.raw(e.value));
 await p.locator('#unit').fill('12,345');assert.equal(await p.locator('#unit').evaluate(e=>window.ERPNumberInput.raw(e.value)),unformatted);
 await p.locator('[name=kind][value=capital]').uncheck();assert.equal(await p.locator('#annualPeriodBox').isVisible(),false);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
 assert.deepEqual(errors,[]);
 await p.close();
 console.log('PASS Chrome',width,'full city screen, individual proxy and lazy resignation list');
}

(async()=>{
 await testPdf();
 await testRulesAndRoster();
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 const start=html.indexOf('<section id="registryResignation"'),end=html.indexOf('</section>',start)+10;
 for(const width of [1280,390]){
  for(const handoff of ['direct','workspace','missing'])await testPage(browser,width,false,handoff);
  await testPage(browser,width);
  await testPage(browser,width,true);
  const p=await browser.newPage({viewport:{width,height:850}}),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('https://registry-fixture.invalid/',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Registry fixture</title>'}));
  await p.goto('https://registry-fixture.invalid/');
  await p.setContent('<style>'+fs.readFileSync('erp/registry.css','utf8')+'</style><main id="registryApp"><form id="registryForm"><section>'+html.slice(start,end)+'</section></form></main>');
  await p.addScriptTag({path:'erp/registry_model_v062.js'});
  await p.addScriptTag({path:'erp/registry_documents_model_v064.js'});
  await p.addScriptTag({path:'erp/registry_resignation_v2.js'});
  await p.evaluate(({day,coop})=>{
   let owner='actor-1',contextCoop=coop,rev=0,registered=null,confirm=true;
   const initial={eligible:true,official_id:'7',name:'가상 임원',role:'이사',term_start_date:day,term_end_date:'2099-12-31',term_count:1};
   const calls=[];
   const client={
    rpc(name,args){
     const reply=async()=>{
      if(name!=='erp_registry_resignation')throw Error(name);
      calls.push(args.p_action);
      if(args.p_coop!==coop)return {data:{coop_id:args.p_coop,officials:[]}};
      if(args.p_action==='list')return {data:{coop_id:coop,officials:[{id:'7',name:initial.name,role:initial.role,stage:registered?'registered':'eligible'}]}};
      if(args.p_action==='register')registered={revision:'r'+(++rev),...args.p_values};
      if(args.p_action==='attach')Object.assign(registered,{revision:'r'+(++rev),signed_at:day,signed_name:args.p_values.filename});
      if(args.p_action==='complete')Object.assign(registered,{revision:'r'+(++rev),...args.p_values});
      return {data:{coop_id:coop,...initial,...registered}};
     };
     return {then(resolve,reject){return reply().then(resolve,reject);},abortSignal(){return this;}};
    },
    storage:{from(){return {upload:async()=>({data:{}})}}}
   };
   window.CoopDialog={confirm:async()=>confirm};
   window.panel=window.CoopRegistryResignation.attach({client:()=>client,context:()=>({coop:contextCoop,owner,authorized:true,visible:true}),onChange:()=>{}});
   window.cases={calls,confirmation(value){confirm=value;},changeCoop(){contextCoop='20000000-0000-0000-0000-000000000002';owner='actor-2';window.panel.show(true);}};
   window.panel.show(true);
  },{day,coop});
  await p.getByText('가상 임원 · 이사',{exact:true}).waitFor({state:'attached'});
  await p.locator('#official_resignation').selectOption('7');
  assert.deepEqual(await p.evaluate(()=>cases.calls),['list','get']);
  await p.locator('#resignationEffective').fill(day);
  await p.locator('#resignationReason').fill('가상의 개인 사정');
  await p.evaluate(()=>cases.confirmation(false));
  await p.getByRole('button',{name:'사임 등록',exact:true}).click();
  assert.equal(await p.evaluate(()=>cases.calls.includes('register')),false);
  assert.equal(await p.locator('#resignationCompletion').isVisible(),false);
  await p.evaluate(()=>cases.confirmation(true));
  await p.getByRole('button',{name:'사임 등록',exact:true}).click();
  await p.getByText('사임을 등록했습니다.',{exact:true}).waitFor({timeout:6000});
  assert.equal(await p.locator('#resignationEffective').isEditable(),true);
  assert.equal(await p.locator('#resignationCompletion').isVisible(),false);
  const registered=await p.evaluate(()=>{
   const s=panel.snapshot(),M=window.CoopRegistryDocumentsModel;
   const report={kinds:['resignation'],official_resignation:'7',resignationCase:s};
   const result=M.chosen(report,{},[]);
   return {s,result,officers:M.officersAt([
     {coop_id:'test',id:1,name:'가상 이사장',role:'이사장',category:'executive',is_registered:true,status:'active',term_start_date:'2020-01-01',term_end_date:'2099-01-01'},
     {coop_id:'test',id:7,name:'사임 임원',role:'이사',category:'executive',is_registered:true,status:'resignation_pending',term_start_date:'2020-01-01',term_end_date:'2099-01-01'}
   ],s.effectiveOn,'test',true).map(o=>o.id)};
  });
  assert.equal(registered.s.effectiveOn,day);
  assert.equal(registered.result.rows.find(r=>r.key==='resignation').state,'generated');
  assert.deepEqual(registered.officers,[1]);
  await p.locator('#resignationFile').setInputFiles({name:'synthetic-signed.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 synthetic')});
  await p.getByRole('button',{name:'사임서 등록',exact:true}).click();
  await p.getByText('서명·날인한 사임서를 등록했습니다.').waitFor({timeout:3000});
  await p.locator('#resignationCompleted').fill(day);
  await p.getByRole('button',{name:'등기 완료 및 사임 반영',exact:true}).click();
  await p.getByText('등기 완료를 기록하고 임원 사임을 반영했습니다.').waitFor();
  assert.deepEqual(await p.evaluate(()=>cases.calls),['list','get','register','attach','complete']);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
  await p.evaluate(()=>cases.changeCoop());
  await p.getByText('선택할 등기 임원이 없습니다.').waitFor();
  assert.equal(await p.locator('#resignationEvidence').textContent(),'');
  assert.equal(await p.evaluate(()=>panel.snapshot()),null);
  assert.deepEqual(errors,[]);
  await p.close();
  console.log('PASS Chrome',width,'registered immediately, two-copy readiness, signed attachment, completion and account guard');
 }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
