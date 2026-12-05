'use strict';
// Isolated Chromium only: the existing HTML and assets, with an in-memory SDK.
// No live API, filesystem writes, credentials, or business actions.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {chromium}=require(process.env.ERP_PLAYWRIGHT||'playwright');
const root=path.resolve(__dirname,'../..');
const origin='https://erp-load-recovery.invalid';
const bootstrap=process.env.ERP_BOOTSTRAP_FIXTURE_DIR||'/Users/minho/Library/Mobile Documents/com~apple~CloudDocs/New project/tmp';
const bootstrapFiles={
 '/npm/bootstrap@5.3.0/dist/css/bootstrap.min.css':['bootstrap-5.3.0.min.css','text/css'],
 '/npm/bootstrap@5.3.0/dist/js/bootstrap.bundle.min.js':['bootstrap-5.3.0.bundle.min.js','text/javascript']
};
const staticMime={'.js':'text/javascript','.css':'text/css','.html':'text/html; charset=utf-8','.svg':'image/svg+xml','.json':'application/json','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
const events=[{id:'event-a',event_name:'합성 축제 A',event_date:'2026-11-25',is_active:true},{id:'event-b',event_name:'합성 축제 B',event_date:'2026-11-26',is_active:true}];
const withheld={code:'SYNTHETIC_READ_ERROR',message:'격리 조회 실패'};
const before=process.argv.includes('--before');
const base='6fba6742c0f5414296636d5c1248ee0e9ada1110';
const targets=new Set(['erp/workspace.html','erp/approval.html','erp/accounting.html','erp/admin_employee.html','erp/festival_receipts.html','erp/festival_workspace_tools.js','erp/festival_receipts_v2_9_9.js']);
function bytes(file){
 if(before&&targets.has(file))return require('node:child_process').execFileSync('git',['show',base+':'+file],{cwd:root,maxBuffer:12<<20});
 return fs.readFileSync(path.join(root,file));
}
function install(opts){
 const coop='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 let actor={id:'synthetic-actor',email:'fixture@example.invalid',app_metadata:{provider:'email'}};
 const employee={id:'synthetic-employee',emp_id:'001',auth_user_id:actor.id,coop_id:coop,emp_name:'합성 직원',department:'시험팀',
   position:'직원',role:'admin',is_active:true,hire_date:'2025-01-01',display_emp_no:'001'};
 const permissions=opts.permissions||['approval.view','approval.process','approval.submit','accounting.view','accounting.edit','hr.admin','hr.view'];
 const runtime={coop_id:coop,coop_name:'합성 조합',coop_code:'fixture',is_active:true,runtime_profile:'legacy_full',modules:{},initial_setup:{},base_effective_permissions:permissions,effective_permissions:permissions};
 const calls=[],requests=[],writes=[],listeners=[],held=[],holds=new Set(opts.hold||[]);
 const response=(key,data)=>{
   calls.push(key);
   let pending;
   const p=holds.delete(key)?new Promise(resolve=>held.push(pending={key,resolve,aborted:false})):Promise.resolve({data,error:null});
   p.abortSignal=signal=>{if(pending)signal.addEventListener('abort',()=>{pending.aborted=true;},{once:true});return p;};
   return p;
 };
 const summary={active_tab:'draft',todo_count:0,pending_count:0,history_count:0,delegated_approver_emp_ids:[]};
 const model={
   erp_get_bound_login_employee:employee,erp_get_my_effective_permissions:permissions,get_my_erp_runtime:runtime,
   erp_service_access_state:{closed:false},sun_village_workspace_context:{workspaces:[]},
   erp_get_approval_bootstrap_summary:summary,erp_get_approval_delegation_context:{incoming:[],outgoing:null},
   erp_approval_workflow_context:{mode:'standard',ready:true},erp_hr_list_employees:[employee],
   erp_leave_snapshot_base:{balance_units:10,day_minutes:480},
   erp_hr_payroll_list:[],erp_contract_payroll_basis:{basis_key:'fixture-basis',segments:[]},
   get_accounting_dashboard_summary:{revenue:300,expense:100,other_revenue:1000,assets:4000,bank_balance:5000,cache_rows:[]},
   accounting_history_page:{groups:[],next:null,has_more:false},
   'festival_receipts_admin:access':{allowed:true,editable:true,coop_name:'합성 조합'},
   'festival_receipts_admin:bootstrap':{items:[{id:'item',item_name:'가상 물품',is_active:true,unit:'개'}],movements:[]},
   'festival_operations_admin:events':{events:opts.events||[],sale_links:[],receipt_links:[]},
   'festival_operations_admin:dashboard':{amount_basis:'stored_supply_v1'},
   'festival_operations_admin:inventory':{items:[],total:0,summary:{free_quantity:0}},
   'festival_event_records:sales':{items:[],total:0},'festival_event_records:income':{items:[],total:0},
   'festival_event_records:vouchers':{items:[],total:0},'festival_event_records:receipts':{items:[],total:0},
 };
 function recordTable(table,single,filters){
    if(table==='ref_approval'){
       if(single&&Number.isSafeInteger(filters.id))return response('approval:detail:'+filters.id,null);
       if(filters.or?.includes('%무급%'))return response('approval:unpaid',[]);
       if(filters.columns!=='*')return response('approval:leave',[]);
       if(filters.status==='실물결재대기'||Array.isArray(filters.current_approver))return response('approval:todo',[]);
       if(Array.isArray(filters.status)&&filters.drafter_id)return response('approval:pending',[]);
       return response('approval:archive',[]);
    }
    if(table==='ac_journal'&&filters['Trans_ID']==='APR-%')return response('queue:open',[{Date:'2026-12-03',Trans_ID:'APR-42',Debit:1000,Credit:0,Description:'가상 결의',Project:'본사'}]);
    if(table==='ac_journal'&&filters['Trans_ID']==='APR-RCLS-%')return response('queue:closed',[]);
    if(table==='ref_company_info')return response('ref_company_info',single?null:[]);
    if(table==='ref_employees')return response('ref_employees',single?employee:[employee]);
    if(table==='coops')return response('coops',single?{id:coop,coop_code:'fixture',coop_name:'합성 조합'}:[]);
    return response(table,single?null:[]);
 }
 const client={
   auth:{
     getSession:()=>response('auth.session',{session:actor?{user:actor}:null}),
     getUser:()=>response('auth.user',{user:actor}),
     onAuthStateChange(fn){listeners.push(fn);return {data:{subscription:{unsubscribe(){}}}};},
     signOut(){actor=null;listeners.forEach(fn=>fn('SIGNED_OUT',null));return Promise.resolve({error:null});}
   },
   rpc(name,args){
     const key=name+(args?.p_action?':'+args.p_action:'');
     requests.push({key,args});
     if((/(?:^|:|_)(?:save|complete|register|update|insert|delete|publish|submit|movement|send)(?:$|:|_)/.test(key)
       && !/list|preview|summary|_permissions|^erp_get_|^accounting_history_page$/.test(key))
       ||(name==='festival_income_admin'&&args?.p_action!=='journals')
       ||(name==='erp_service_contract'&&!['get','context'].includes(args?.p_action))){writes.push(key);throw Error('Business RPC '+key+' is disabled in the fixture');}
     if(name==='erp_hr_list_employees'&&args?.p_choices_only===true)return response('roster:choices',[employee]);
     return response(key,model[key]??[]);
   },
   from(table){
     let filters={},single=false,signal=null,request;
     const query=new Proxy({}, {get(_object,method){
       if(method==='then')return (ok,fail)=>{
          request??=recordTable(table,single,filters);
          if(signal)request.abortSignal(signal);
          return request.then(ok,fail);
       };
       return (...args)=>{
         if(['update','delete','insert','upsert'].includes(method)){writes.push(method+':'+table);throw Error('Business writes are disabled');}
         if(['single','maybeSingle'].includes(method))single=true;
         if(['eq','in','like','ilike','or'].includes(method))filters[args[0]]=args[1];
         if(method==='select')filters.columns=args[0]||'*';
         if(method==='or')filters.or=args[0];
         if(method==='abortSignal')signal=args[0];
         return query;
       };
     }});
     return query;
   },
   storage:{from(){return {getPublicUrl:()=>({data:{publicUrl:''}})};}},
   functions:{invoke(name){writes.push(name);throw Error('Edge invocation is disabled in the fixture');}}
 };
 window.supabase={createClient:()=>client};
 window.fixture={calls,requests,writes,coop,rights:permissions,employee,runtime,client,hold:key=>holds.add(key),
   waiting:key=>held.some(item=>item.key===key&&!item.settled),aborted:key=>held.some(item=>item.key===key&&item.aborted),
   release(key,data,error=null){
     const request=held.find(item=>item.key===key&&!item.settled);
     if(!request)throw new Error('No pending '+key);
     request.settled=true;request.resolve({data,error});
   },
   scope(){actor={...actor,id:'different-fixture-actor'};listeners.forEach(fn=>fn('SIGNED_IN',{user:actor}));}
 };
}
async function setup(browser,width,opts={}){
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
 await context.addInitScript(install,opts);
 const faults=[],unexpected=[];
 await context.route('**/*',async route=>{
   const url=new URL(route.request().url());
   const [fixture,mime]=bootstrapFiles[url.pathname]||[];
   if(url.hostname==='cdn.jsdelivr.net'&&fixture){
     const b=fs.readFileSync(path.join(bootstrap,fixture));
     if(fixture.endsWith('.js'))assert.equal(crypto.createHash('sha384').update(b).digest('base64'),'geWF76RCwLtnZ8qwWowPQNguL3RmwHVBC9FhGdlKrxdiJJigb/j/68SIy3Te4Bkz');
     return route.fulfill({contentType:mime,body:b,headers:{'access-control-allow-origin':'*'}});
   }
   if(url.origin!==origin){
     const staticTiptap=url.hostname==='esm.sh'&&url.pathname.startsWith('/@tiptap/');
     if(!staticTiptap&&!['cdn.jsdelivr.net','fonts.googleapis.com','fonts.gstatic.com','cdnjs.cloudflare.com'].includes(url.hostname))unexpected.push(url.hostname+url.pathname);
     return route.fulfill({status:200,contentType:url.pathname.endsWith('.css')?'text/css':'application/javascript',body:'',headers:{'access-control-allow-origin':'*'}});
   }
   // Keep the page's relative asset base, with an unregistered leaf so the
   // real workspace boot script does not redirect the standalone fixture.
   const f=url.pathname.slice(1).replace(/^(erp\/(?:approval|accounting|workspace|admin_employee))$/,'$1.html').replace(/_fixture\.html$/,'.html');
   if(opts.workspace&&f==='shared/supabase-client.js')return route.fulfill({contentType:'text/javascript',body:'export const supabase = window.fixture.client;'});
   if(url.pathname==='/coop-branding.json')return route.fulfill({json:{coop_name:'합성 조합'}});
   if(f==='erp/village_company_info.html'||f==='erp/index.html')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>격리 목적지</title><p id="safeDestination">격리 목적지</p>'});
   if(!fs.existsSync(path.join(root,f))||!fs.statSync(path.join(root,f)).isFile())return route.fulfill({status:204});
   const raw=bytes(f);
   const html=f.endsWith('.html')&&targets.has(f);
   const body=html?raw.toString().replace(/<script\b[^>]*src="[^"]*supabase-js[^"]*"[^>]*><\/script>/g,''):raw;
   return route.fulfill({contentType:staticMime[path.extname(f)]||'application/octet-stream',body});
 });
 const page=await context.newPage();
 page.on('pageerror',error=>faults.push(error.message));
 page.on('console',entry=>{if(entry.type()==='error')faults.push(entry.text());});
 async function end(){
   assert.deepEqual(await page.evaluate(()=>fixture.writes),[],'fixture performed no business actions');
   assert.deepEqual(unexpected,[],'no application calls escaped to live API');
   assert.deepEqual(faults,[],'no uncaught/console errors');
 }
 return {page,context,faults,unexpected,end};
}
const wait=(p,k)=>p.waitForFunction(key=>fixture.waiting(key),k,{timeout:4500});
const hold=(p,k)=>p.evaluate(key=>fixture.hold(key),k);
const release=(p,k,data,error=null)=>p.evaluate(([key,result,err])=>fixture.release(key,result,err),[k,data,error]);
const count=(p,k)=>p.evaluate(key=>fixture.calls.filter(k=>k===key).length,k);
const shown=(p,selector)=>p.locator(selector).waitFor({state:'visible',timeout:5000});
const absent=(p,selector)=>p.locator(selector).waitFor({state:'hidden',timeout:5000});
const status=(p,id,text)=>p.waitForFunction(([s,part])=>document.querySelector(s)?.textContent.includes(part),[id,text],{timeout:5000});

async function approval(b,w){
 const summary='erp_get_approval_bootstrap_summary',f=await setup(b,w,{hold:[summary,'approval:pending']});
 const {page:p}=f;
 try{
   await p.goto(origin+'/erp/approval_fixture.html',{waitUntil:'domcontentloaded',timeout:10000});
   await wait(p,summary);
   assert.equal(await count(p,'approval:archive'),0);
   if(before){
     assert.equal(await p.locator('#approvalTabNav').isVisible(),false);
     await release(p,summary,{todo_count:0});
   }
   await shown(p,'#approvalTabNav');
   assert.equal(await count(p,'approval:pending'),0);
   await p.locator('#tab3').click();
   await wait(p,'approval:pending');
   if(before){await p.waitForFunction(()=>fixture.calls.includes('approval:archive'));return;}
   assert.equal(await count(p,'approval:archive'),0);
   await release(p,summary,{todo_count:2,delegated_approver_emp_ids:[]});
   await release(p,'approval:pending',null,withheld);
   await status(p,'#pendingList','다시 눌러');
   assert.equal(await p.locator('#tab3').evaluate(x=>x.classList.contains('active')),true);
   await hold(p,'approval:pending');
   await p.locator('#tab3').click();
   await wait(p,'approval:pending');
   await release(p,'approval:pending',[]);
   await p.waitForFunction(()=>!document.getElementById('pendingList').textContent.includes('불러오는 중'));
   assert.equal(await count(p,'approval:pending'),2);
   assert.equal(await count(p,'approval:archive'),0);
   await p.locator('#tab4').click();
   await p.waitForFunction(()=>fixture.calls.includes('approval:archive'));
   assert.equal(await count(p,'approval:pending'),2);
   await f.end();
 }catch(error){console.error('approval fixture',w,f.faults,await p.evaluate(()=>fixture.calls).catch(()=>[]));throw error;}
 finally{await f.context.close();}
}
async function accounting(b,w){
 const f=await setup(b,w,{hold:['auth.session','get_accounting_dashboard_summary','queue:open','queue:closed']});
 const {page:p}=f;
 try{
   await p.clock.install();
   await p.goto(origin+'/erp/accounting_fixture.html',{waitUntil:'domcontentloaded',timeout:10000});
   await wait(p,'auth.session');
   const ledger=p.locator('[data-bs-target="#tabHistory"]');
   await ledger.click();
   await p.waitForFunction(()=>document.querySelector('#tabHistory')?.classList.contains('active'));
   assert.equal(await count(p,'accounting_history_page'),0);
   await release(p,'auth.session',{session:{user:{id:'synthetic-actor'}}});
   await wait(p,'get_accounting_dashboard_summary');
   if(before)assert.equal(await count(p,'accounting_history_page'),0);
   else {
     await status(p,'#journalHistoryStatus','전표가 없습니다');
     assert.equal(await count(p,'accounting_history_page'),1);
   }
   await p.locator('[data-bs-target="#tabSync"]').click();
   await wait(p,'queue:open');
   if(before){
     assert.equal(await count(p,'queue:closed'),0);
     await release(p,'queue:open',[]);
     await wait(p,'queue:closed');
     return;
   }
   await wait(p,'queue:closed');
   await release(p,'queue:closed',[]);
   await release(p,'queue:open',null,withheld);
   await status(p,'#approvalQueueStatus','다시 확인');
   await p.locator('#approvalQueueRetry').click();
   await status(p,'#approvalUnclassifiedList','가상 결의');
   await p.clock.fastForward(10500);
   await shown(p,'#accountingDashboardRetry');
   assert.equal(await p.evaluate(()=>fixture.aborted('get_accounting_dashboard_summary')),true);
   assert.equal(await p.locator('#valRev').textContent(),'—');
   await p.locator('#accountingDashboardRetry').click();
   await status(p,'#valRev','300');
   await release(p,'get_accounting_dashboard_summary',{revenue:999999});
   assert.equal(await p.locator('#valRev').textContent(),'300');
   await f.end();
 }catch(error){console.error('accounting fixture',w,f.faults,await p.evaluate(()=>fixture.calls).catch(()=>[]));throw error;}
 finally{await f.context.close();}
}
async function employee(b,w){
 const village='sun_village_workspace_context';
 const f=await setup(b,w,{hold:[village,'erp_hr_list_employees']});
 const {page:p}=f;
 try{
   await p.clock.install();
   await p.goto(origin+'/erp/admin_employee_fixture.html',{waitUntil:'domcontentloaded',timeout:10000});
   await wait(p,village);
   assert.equal(await count(p,'erp_hr_list_employees'),0);
   if(before){
     await p.clock.fastForward(8200);
     assert.equal(await p.locator('#hrLoadingScreen').isVisible(),true);
     assert.equal(await p.locator('#hrAccessRetry').count(),0);
     assert.equal(await count(p,'erp_hr_list_employees'),0);
     return;
   }
   await p.waitForFunction(()=>fixture.calls.includes('get_my_erp_runtime'));
   await p.clock.fastForward(8200);
   await shown(p,'#hrAccessRetry');
   await absent(p,'#hrPageShell');
   assert.equal(await p.evaluate(()=>fixture.aborted('sun_village_workspace_context')),true);
   await release(p,village,{workspaces:[]});
   await absent(p,'#hrPageShell');
   assert.equal(await count(p,'erp_hr_list_employees'),0);
   await p.locator('#hrAccessRetry').click();
   await wait(p,village);
   await release(p,village,{workspaces:[]});
   await wait(p,'erp_hr_list_employees');
   await shown(p,'#hrPageShell');
   await p.clock.fastForward(10500);
   await status(p,'#empListBody','다시 불러오기');
   await p.locator('#empListBody button').click();
   await shown(p,'#empListBody[data-roster-ready] .employee-roster-name');
   await release(p,'erp_hr_list_employees',[]);
   assert.equal(await p.locator('#empListBody .employee-roster-name').count(),1);
   await p.locator('#empListBody .employee-roster-name').click();
   await shown(p,'#detailModal.show');
   await hold(p,'erp_hr_payroll_list');
   await hold(p,'approval:unpaid');
   await p.locator('#detailModal [href="#tabSalary"]').click();
   await wait(p,'erp_hr_payroll_list');
   await wait(p,'approval:unpaid');
   assert.equal(await count(p,'erp_contract_payroll_basis'),0);
   await release(p,'erp_hr_payroll_list',[]);
   await release(p,'approval:unpaid',[]);
   await shown(p,'#employeeSalaryFields');
   assert.ok((await p.locator('#salaryStatusBadge').textContent()).includes('미저장'));
   assert.equal(await count(p,'erp_contract_payroll_basis'),1);
   await f.end();
 }catch(error){console.error('employee fixture',w,f.faults,await p.evaluate(()=>fixture.calls).catch(()=>[]));throw error;}
 finally{await f.context.close();}
}
async function village(b,w){
 if(before)return;
 const key='sun_village_workspace_context';
 const f=await setup(b,w,{hold:[key],permissions:['approval.view']});
 const {page:p}=f;
 try{
   await p.goto(origin+'/erp/admin_employee_fixture.html',{waitUntil:'domcontentloaded',timeout:10000});
   await wait(p,key);
   await p.waitForFunction(()=>fixture.calls.includes('get_my_erp_runtime'));
   await release(p,key,{workspaces:[{is_current:true,is_management_coop:false}]});
   await shown(p,'#safeDestination');
   assert.match(p.url(),/village_company_info\.html$/);
   await absent(p,'#hrPageShell');
   await f.end();
 }finally{await f.context.close();}
}
async function festival(b,w){
 const f=await setup(b,w,{events,hold:['festival_operations_admin:inventory']});
 const {page:p}=f,key='festival_operations_admin:inventory';
 const inventory=(item,free)=>({items:[{movement_date:'2026-12-01',item_name:item,movement_type:'event_use',quantity_delta:-free,unit:'개'}],total:115,summary:{free_quantity:free}});
 const ready=()=>p.waitForFunction(()=>!document.getElementById('saleEvent').disabled);
 try{
   if(!before)await p.clock.install();
   await p.goto(origin+'/erp/festival_receipts_fixture.html?work=inventory',{waitUntil:'domcontentloaded',timeout:10000});
   const select=p.locator('#saleEvent');
   await select.locator('option[value=event-a]').waitFor({state:'attached'});
   await ready();
   await select.selectOption('event-a');
   await wait(p,key);
   await release(p,key,inventory('A의 합성 재고',2));
   await ready();
   await p.locator('#eventInventory > summary').click();
   await status(p,'#eventInventoryRows','A의 합성 재고');
   await p.locator('#eventUseQuantity').fill('23');await p.locator('#eventUseNote').fill('A의 미저장 입력');
   await hold(p,key);
   await select.selectOption('event-b');
   await wait(p,key);
   if(before){
     assert.match(await p.locator('#eventInventoryRows').textContent(),/A의 합성 재고/);
     await release(p,key,null,withheld);
     await ready();
     assert.match(await p.locator('#eventInventoryRows').textContent(),/A의 합성 재고/);
     return;
   }
   assert.equal(await p.locator('#eventInventoryRows tr').count(),0);
   assert.equal(await p.locator('#eventInventoryNext').isVisible(),false);
   await release(p,key,null,withheld);
   await ready();
   await shown(p,'#eventInventoryRetry');
   assert.equal(await p.locator('#eventInventoryRows tr').count(),0);
   await p.locator('#eventUseQuantity').fill('45');await p.locator('#eventUseNote').fill('B의 미저장 입력');
   await hold(p,key);
   await p.locator('#eventInventoryRetry').click();
   await wait(p,key);
   await p.clock.fastForward(8200);
   await status(p,'#eventInventorySummary','지연');
   await release(p,key,inventory('시간 초과 뒤 합성 재고',8));
   assert.equal(await p.locator('#eventInventoryRows tr').count(),0);
   await hold(p,key);
   await p.locator('#eventInventoryRetry').click();
   await wait(p,key);await release(p,key,inventory('B의 합성 재고',3));
   await status(p,'#eventInventoryRows','B의 합성 재고');
   assert.equal(await p.locator('#eventUseQuantity').inputValue(),'45');
   // A reload delayed after the user has selected B again cannot repopulate its rows.
   await hold(p,key);await select.selectOption('event-a');await wait(p,key);
   assert.equal(await p.locator('#eventUseQuantity').inputValue(),'23');
   assert.equal(await p.locator('#eventUseNote').inputValue(),'A의 미저장 입력');
   await release(p,key,inventory('새 A 합성 재고',2));await ready();
   await hold(p,key);await select.selectOption('event-b');await wait(p,key);
   assert.equal(await p.locator('#eventUseNote').inputValue(),'B의 미저장 입력');
   await p.evaluate(()=>fixture.scope());
   await release(p,key,inventory('만료된 합성 재고',9));
   await absent(p,'#adminPanel');
   assert.equal(await p.locator('#eventInventoryRows tr').count(),0);
   await f.end();
 }catch(error){console.error('festival fixture',w,f.faults,await p.evaluate(()=>fixture.calls).catch(()=>[]));throw error;}
 finally{await f.context.close();}
}
if(require.main===module)(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 try{
   const tasks=(process.env.ERP_LOAD_CASE||(before?'approval,accounting,employee,festival':'approval,accounting,employee,village,festival')).split(',');
   const cases={approval,accounting,employee,village,festival};
   for(const width of [1280,390]){
     const outcomes=await Promise.allSettled(tasks.map(async name=>{await cases[name](b,width);return name;}));
     outcomes.forEach(r=>{if(r.status==='fulfilled')console.log((before?'BASELINE':'PASS')+' '+width+' '+r.value);else{console.error(r.reason);process.exitCode=1;}});
   }
 }finally{await b.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={chromium,setup,origin,events,withheld,wait,hold,release,count,shown,absent,status};
