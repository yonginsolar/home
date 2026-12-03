const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const path=require('node:path');
const {chromium}=require(process.env.COOPCO_PLAYWRIGHT||'playwright');
const html=fs.readFileSync('erp/registry.html','utf8');
const main=fs.readFileSync('erp/registry_v0140.js','utf8');
const sha=bytes=>'sha384-'+crypto.createHash('sha384').update(bytes).digest('base64');
for(const tag of html.matchAll(/<(?:link|script) [^>]*integrity="[^"]*"[^>]*>/g)){
 const url=tag[0].match(/(?:href|src)="([^"]+)"/)[1],file=url.startsWith('/')?'.'+url.split('?')[0]:'erp/'+url.split('?')[0];
 assert.ok(tag[0].includes(sha(fs.readFileSync(file))),file);
}
assert.ok(main.includes(sha(fs.readFileSync('erp/registry_resignation_v1.js'))));
assert.ok(!html.includes('id="applicantType"')&&!main.includes("$('applicantType')"));
const modelPrepare=()=>{
 require('../../erp/registry_model.js');require('../../erp/registry_documents_model_v063.js');
 require('../../erp/registry_pdf_20260624_v2.js');require('../../erp/registry_documents_pdf_v041.js');
};
const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
const coop='20000000-0000-0000-0000-000000000001';
async function testPdf(){
 modelPrepare();
 const lib=require('../../erp/assets/vendor/pdf-lib-1.17.1.min.js'),fontkit=require('../../erp/assets/vendor/pdf-fontkit-1.1.1.min.js');
 const src={
   coopId:coop,companyName:'가상햇빛협동조합',reporterName:'가상이사장',reporterBirth:'1984-04-02',reporterAddress:'가상시 테스트로 12',reporterPhone:'010-0000-0012',
   chairName:'가상이사장',chairIdentity:'840402-1000000',chairAddress:'가상시 테스트로 12',chairPhone:'010-0000-0012',
   companyPhone:'031-000-0000',officeAddress:'가상시 테스트로 34',companyEmail:'fixture@example.invalid',
   submissionMode:'chair',kinds:['resignation'],official_resignation:'7',printDate:day,documentBundle:{revision:1},
   resignationCase:{officialId:'7',name:'가상사임자',role:'이사',reason:'개인 사정으로 사임합니다.',effectiveOn:day,revision:'fixture-revision'}
 };
 const model={input:src,rows:[{key:'resignation',label:'임원 사임',before:'가상사임자 · 이사',after:'사임일 '+day}]};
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

async function testPage(browser,width){
 const p=await browser.newPage({viewport:{width,height:850},serviceWorkers:'block'}),errors=[],requests=[];
 const needed=/registry_(?:model|v0140|documents_model_v063|documents_ui_v053|documents_secure_v033|documents_sources|documents_pdf_v041|checklist)\.js/;
 const fixtureHtml=html.replace(/<script\b[^>]*src="[^"]+"[^>]*><\/script>/g,tag=>needed.test(tag)?tag:'');
 p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(coop=>{
  const q=(data,count)=>({then(resolve){return Promise.resolve({data,count,error:null}).then(resolve);},
   select(){return this;},eq(){return this;},limit(){return this;},order(){return this;},range(){return this;},in(){return this;},
   maybeSingle(){return this;},abortSignal(){return this;}});
  const actor='browser-fixture';
  window.rpcNames=[];
  window.supabase={createClient:()=>({auth:{onAuthStateChange(){}},from:()=>q([],0),rpc(name,args){
   rpcNames.push(name);
   if(name==='erp_registry_resignation'&&args.p_action==='list')
    return q({coop_id:coop,officials:[{id:'7',name:'가상 임원',role:'이사',stage:'eligible'}]});
   return q(null,0);
  }})};
  window.ErpRuntimeGuard={requireUser:async()=>({ok:true,authUser:{id:actor}}),enforce:async()=>({ok:true,runtime:{coop_id:coop,modules:{member_admin:true},effective_permissions:['member.admin']}})};
  window.ErpWorkspaceResume={register(){},checkpoint(){},navigate(){}};
 },coop);
 await p.route('**/*',route=>{
  const u=new URL(route.request().url());requests.push(u.pathname);
  if(u.hostname!=='registry-fixture.invalid')return route.abort();
  if(u.pathname==='/erp/registry.html')return route.fulfill({body:fixtureHtml,contentType:'text/html'});
  const local=path.join(process.cwd(),u.pathname);
  if(!local.startsWith(process.cwd()+'/')||!fs.existsSync(local))return route.fulfill({status:404});
  return route.fulfill({path:local});
 });
 await p.goto('https://registry-fixture.invalid/erp/registry.html');
 await p.locator('#registryForm').waitFor();
 assert.equal(requests.filter(r=>r.includes('registry_resignation_v1.js')).length,0);
 await p.locator('#submissionMode').selectOption('proxy');
 assert.equal(await p.locator('#proxyFields').isVisible(),true);
 assert.equal(await p.getByText('대리 제출자 구분').count(),0);
 assert.equal(await p.locator('#applicantBirth').count(),1);
 await p.locator('#submissionMode').selectOption('chair');
 assert.equal(await p.locator('#proxyFields').isVisible(),false);
 await p.locator('[name=kind][value=resignation]').check();
 await p.getByText('가상 임원 · 이사',{exact:true}).waitFor({state:'attached'});
 assert.equal(requests.filter(r=>r.includes('registry_resignation_v1.js')).length,1);
 assert.equal((await p.evaluate(()=>rpcNames)).filter(name=>name==='erp_registry_resignation').length,1);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
 assert.deepEqual(errors,[]);
 await p.close();
 console.log('PASS Chrome',width,'full city screen, individual proxy and lazy resignation list');
}

(async()=>{
 await testPdf();
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 const start=html.indexOf('<section id="registryResignation"'),end=html.indexOf('</section>',start)+10;
 for(const width of [1280,390]){
  await testPage(browser,width);
  const p=await browser.newPage({viewport:{width,height:850}}),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('https://registry-fixture.invalid/',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Registry fixture</title>'}));
  await p.goto('https://registry-fixture.invalid/');
  await p.setContent('<style>'+fs.readFileSync('erp/registry.css','utf8')+'</style><main id="registryApp"><form id="registryForm"><section>'+html.slice(start,end)+'</section></form></main>');
  await p.addScriptTag({path:'erp/registry_model.js'});
  await p.addScriptTag({path:'erp/registry_documents_model_v063.js'});
  await p.addScriptTag({path:'erp/registry_resignation_v1.js'});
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
  await p.getByText(/ERP 임원 자격을 중지/).waitFor();
  assert.equal(await p.locator('#resignationEffective').isEditable(),false);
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
