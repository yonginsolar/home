'use strict';

// All HTTP and RPC responses are synthetic. The production pages, CSS and pinned
// scripts run unchanged except for the client/Bootstrap stand-ins.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require(process.env.ERP_PLAYWRIGHT || 'playwright');
const root = path.resolve(__dirname, '../..');
const origin = 'https://erp-boot-fixture.invalid';
const read = file => fs.readFileSync(path.join(root,file),'utf8');
const workspace = read('erp/workspace.html');
const fixtureNav = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
  + workspace.match(/<link[^>]*\/erp\/workspace_nav_v1_6_1\.css[^>]*>/)[0]
  + workspace.match(/<script[^>]*src="\/erp\/workspace_nav_v\d+_\d+_\d+\.js[^"]*"[^>]*><\/script>/)[0] + '<main>합성 업무 화면</main>';
const pages = {
  '/erp/':read('erp/index.html'),
  '/erp/inventory_fixture.html':read('erp/festival_receipts.html'),
  '/erp/nav_fixture.html':fixtureNav
};
const scriptsForFixture = html => html.replace(/<script\b[^>]*src="(?:\/erp\/assets\/vendor\/supabase-js-[^"]+|https:\/\/cdn\.jsdelivr\.net\/[^"]+)"[^>]*><\/script>/g,'')
  .replace(/<link[^>]*href="https:\/\/cdn\.jsdelivr\.net\/[^"]+"[^>]*>/g,'');

function installFixture(options) {
  const listeners = [];
  const waiting = [], onHold = new Set(options.hold || []), calls = [], writes = [];
  const runtime = {
    coop_id:'fixture-coop',coop_name:'합성 조합',runtime_profile:'legacy_full',is_active:true,
    effective_permissions:['approval.view','mypage.view','accounting.view','hr.admin','site.admin','member.admin'],
    modules:{},initial_setup:{}, ...options.runtime
  };
  let actor = options.anonymous ? null : {id:'fixture-a',email:'fixture@example.invalid',app_metadata:{provider:'email'}};
  const user = () => actor && {user:actor};
  const permissions = () => runtime.effective_permissions;
  const movement = (id, movement_type, delta) => ({
    id, item_id:'item', item_name:id, movement_type, movement_date:'2026-12-01',
    quantity_delta:delta, is_active:true, note:'가상 재고'
  });
  const data = () => ({
    'erp_service_access_state':{closed:false}, 'erp_get_bound_login_employee':{coop_id:runtime.coop_id,emp_id:'fixture-employee',role:'admin',is_active:true},
    'erp_get_landing_runtime':{runtime, favorites:null}, 'get_my_erp_runtime':runtime,
    'erp_get_my_effective_permissions':permissions(), 'sun_village_workspace_context':{current_coop_id:runtime.coop_id,workspaces:[]},
    'platform_get_context':{is_platform_admin:false}, 'erp_get_menu_order':[],
    'coop_power_plants:access':{allowed:true,coop_id:runtime.coop_id}, 'get_my_power_monitor_entry':{allowed:false},
    'is_election_admin':false, 'festival_receipts_admin:access':{allowed:true,editable:!options.readOnly,coop_name:'합성 조합'},
    'festival_receipts_admin:bootstrap':{items:[],sales:[],movements:[
      movement('기존 교환 불량','defect',-1),movement('미교환 불량','defect',-1),
      movement('기존 교환 입고','adjustment_in',1),movement('대체된 실사 조정','adjustment_in',1)
    ]},
    'festival_operations_admin:events':{events:[],sale_links:[],receipt_links:[]},
    'festival_operations_admin:dashboard':{}, 'inventory_purchase_receipts_admin:list':{items:[]},
    'festival_extra_payment_refunds_admin:list':{items:[]},
    'festival_inventory_exchange:preview':{item_name:'가상 물품',quantity:1,defect_date:'2026-12-01',basis:[],adjustments:[]}
  });
  function record(key, response) {
    calls.push(key);
    let entry;
    const result = onHold.delete(key)
      ? new Promise(resolve => { waiting.push(entry={key,resolve,aborted:false}); })
      : Promise.resolve(response);
    result.abortSignal = signal => {
      if (entry) signal.addEventListener('abort',()=>{entry.aborted=true;},{once:true});
      return result; // Deliberately keeps waiting despite abort to exercise the hard deadline.
    };
    return result;
  }
  const client = {
    auth: {
      getUser:()=>Promise.resolve({data:{user:actor}}),
      getSession:()=>record('auth.session',{data:{session:user()}}),
      onAuthStateChange:fn=>{listeners.push(fn);queueMicrotask(()=>fn('INITIAL_SESSION',user()));return {data:{subscription:{unsubscribe(){}}}};},
      signOut:()=>{actor=null;listeners.forEach(fn=>fn('SIGNED_OUT',null));return Promise.resolve({error:null});}
    },
    rpc(name,args) {
      const key = name + (args?.p_action ? ':'+args.p_action : '');
      if (/:(save|complete|confirm_cost|create_item|register_movement|delete)$/.test(key))
        writes.push(key);
      return record(key,{data:data()[key] ?? null,error:null});
    },
    from() {
      const query = new Proxy({}, {get(_obj,key) {
        if (key === 'then') return resolve=>resolve({data:[],count:0,error:null});
        return (...args)=>{
          if (['delete','insert','update','upsert'].includes(key)) writes.push(String(key));
          if (['single','maybeSingle'].includes(key)) return Promise.resolve({data:null,error:null});
          return query;
        };
      }});
      return query;
    }
  };
  window.supabase = {createClient:()=>client};
  const modal = {show(){},hide(){}};
  window.bootstrap = {Modal:class { static getOrCreateInstance(){return modal;} static getInstance(){return modal;} show(){} hide(){} }};
  window.fixture = {
    client,runtime,calls,writes,hold:key=>onHold.add(key),
    waiting:key=>waiting.filter(item=>item.key===key).length,
    aborted:key=>waiting.some(item=>item.key===key&&item.aborted),
    resolve(key,data,error=null) {
      const index = waiting.findIndex(item=>item.key===key);
      if (index<0) throw new Error('missing paused request '+key);
      waiting.splice(index,1)[0].resolve({data,error});
    },
    signOut:()=>client.auth.signOut(),
    changeActor(id) {actor = {...actor,id};listeners.forEach(fn=>fn('SIGNED_IN',user()));}
  };
}

const fileTypes={'.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2'};
async function contextFor(browser,width,opts={}) {
  const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
  const errors=[], remote=[];
  await context.addInitScript(installFixture,opts);
  await context.route('**/*',async route => {
    const u=new URL(route.request().url());
    if (u.origin!==origin) {remote.push(u.hostname+u.pathname);await route.fulfill({status:204,headers:{'access-control-allow-origin':'*'}});return;}
    if (pages[u.pathname]) {await route.fulfill({contentType:'text/html; charset=utf-8',body:scriptsForFixture(pages[u.pathname])});return;}
    const file=path.join(root,u.pathname);
    if (fs.existsSync(file) && fs.statSync(file).isFile()) {
      await route.fulfill({path:file,contentType:fileTypes[path.extname(file)]});return;
    }
    await route.fulfill({status:204});
  });
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  return {context,page,errors,remote};
}
const waitShown = (page,sel) => page.locator(sel).waitFor({state:'visible',timeout:12000});
const waitHidden = (page,sel) => page.locator(sel).waitFor({state:'hidden',timeout:5000});
const pending = (page,key) => page.waitForFunction(key=>fixture.waiting(key)>0,key,{timeout:4000});
const hold = (page,key) => page.evaluate(key=>fixture.hold(key),key);
const resolve = (page,key,data,error) => page.evaluate(([key,data,error])=>fixture.resolve(key,data,error),[key,data,error]);
const timeoutAborted = (page,key) => page.evaluate(key=>fixture.aborted(key),key);
const actions = page => page.locator('#movementRows .movement-exchange-action').allTextContents();
const noOverflow = page => page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
const nav = id => '#erpWorkspaceSidebar [data-menu-id="'+id+'"]';
const links = {links:[{defect_id:'기존 교환 불량',receipt_id:'기존 교환 입고',replaced_adjustment_id:'대체된 실사 조정',
  receipt_date:'2026-12-02',defect_date:'2026-12-01',cost:2900,legacy_review_available:false}]};
const failed = {code:'NETWORK_UNAVAILABLE',message:'synthetic transport failure'};

async function home(browser,width) {
  const {context,page,errors}=await contextFor(browser,width,{hold:['erp_get_landing_runtime']});
  try {
    await page.goto(origin+'/erp/');
    await pending(page,'erp_get_landing_runtime');
    await waitHidden(page,'#menuArea');
    await resolve(page,'erp_get_landing_runtime',null,failed);
    await waitShown(page,'#erpEntryRetry');
    await waitHidden(page,'#erpEntrySpinner');
    assert.match(await page.locator('#erpEntryStatus').textContent(),/업무 메뉴를 불러오지 못했습니다/);
    await hold(page,'erp_get_landing_runtime');
    await page.locator('#erpEntryRetry').click();
    await pending(page,'erp_get_landing_runtime');
    await waitShown(page,'#erpEntryRetry'); // simulated request never answers
    assert.ok(await timeoutAborted(page,'erp_get_landing_runtime'));
    const runtime=await page.evaluate(()=>fixture.runtime);
    await resolve(page,'erp_get_landing_runtime',{runtime}); // old response cannot paint
    await waitHidden(page,'#menuArea');
    await hold(page,'erp_get_landing_runtime');
    await page.locator('#erpEntryRetry').click();
    await pending(page,'erp_get_landing_runtime');
    await resolve(page,'erp_get_landing_runtime',null,{code:'PGRST202',message:'old schema'});
    await waitShown(page,'#menuArea');
    await waitShown(page,'#btnApproval');
    assert.ok(await noOverflow(page));
    const calls=await page.evaluate(()=>fixture.calls);
    assert.equal(calls.filter(x=>x==='auth.session').length,3);
    assert.equal(calls.filter(x=>x==='get_my_erp_runtime').length,1);
    assert.equal(calls.filter(x=>x==='erp_get_my_effective_permissions').length,0);
    await hold(page,'erp_get_landing_runtime');
    await page.evaluate(()=>fixture.changeActor('fixture-b'));
    await pending(page,'erp_get_landing_runtime');
    await waitHidden(page,'#menuArea');
    await page.evaluate(()=>fixture.signOut());
    await waitShown(page,'#loginForm');
    await resolve(page,'erp_get_landing_runtime',{runtime});
    await waitHidden(page,'#menuArea');
    assert.deepEqual(errors,[]);
    return 'home failure / bounded timeout / fresh retry / legacy fallback / stale actor + sign-out';
  } catch (error) {
    console.error('Home diagnostics',width,errors,await page.evaluate(()=>({
      calls:fixture.calls,status:document.querySelector('#erpEntryStatus')?.textContent
    })).catch(()=>null));
    throw error;
  } finally {await context.close();}
}

async function inactive(browser,width) {
  const {context,page,errors}=await contextFor(browser,width,{
    runtime:{is_active:false},hold:['sun_village_workspace_context']
  });
  try {
    await page.goto(origin+'/erp/');
    await pending(page,'sun_village_workspace_context');
    // The inactive decision takes precedence over an unresolved workspace read.
    await page.locator('#loginForm').waitFor({state:'visible',timeout:3000});
    await waitHidden(page,'#menuArea');
    await resolve(page,'sun_village_workspace_context',{current_coop_id:'fixture-coop',workspaces:[]});
    await waitHidden(page,'#menuArea');
    assert.deepEqual(errors,[]);
    return 'inactive coop denied before slow workspace classification';
  } finally {await context.close();}
}

async function sidebar(browser,width) {
  const {context,page,errors}=await contextFor(browser,width,{
    hold:['erp_get_menu_order','erp_service_contract:context','festival_receipts_admin:access','is_election_admin','sun_village_workspace_context','coop_power_plants:access']
  });
  try {
    await page.goto(origin+'/erp/nav_fixture.html');
    await page.evaluate(()=>{void window.ErpWorkspace.connect(fixture.client,fixture.runtime);});
    await pending(page,'erp_service_contract:context');
    if (width<992) await page.evaluate(()=>window.ErpWorkspace.showMenu());
    await waitShown(page,nav('btnApproval'));
    assert.equal(await page.locator(nav('btnAdmin')).count(),0);
    assert.equal(await page.locator(nav('btnServiceContracts')).count(),0);
    await page.locator(nav('btnApproval')).focus();
    await resolve(page,'festival_receipts_admin:access',{allowed:true});
    await resolve(page,'is_election_admin',null,failed);
    await resolve(page,'coop_power_plants:access',{allowed:true,coop_id:'fixture-coop'});
    await waitShown(page,nav('btnFestivalReceipts'));
    await waitShown(page,nav('btnPowerMonitorAdmin'));
    assert.equal(await page.locator(nav('btnVoteHub')).count(),0);
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.menuId),'btnApproval');
    assert.equal(await page.evaluate(()=>fixture.waiting('erp_service_contract:context')),1);
    assert.equal(await page.evaluate(()=>fixture.calls.includes('get_my_power_monitor_entry')),false);
    await resolve(page,'sun_village_workspace_context',{current_coop_id:'fixture-coop',workspaces:[
      {coop_id:'fixture-coop',is_current:true,is_management_coop:false}
    ]});
    await waitShown(page,nav('btnAdmin'));
    assert.match(await page.locator(nav('btnAdmin')).getAttribute('href'),/village_company_info\.html$/);
    assert.equal(await page.locator(nav('btnCoopSettings')).count(),0);
    await resolve(page,'erp_get_menu_order',['btnPowerMonitorAdmin','btnApproval','btnFestivalReceipts']);
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('#erpWorkspaceSidebar [data-menu-id]')).map(a=>a.dataset.menuId)[1]==='btnPowerMonitorAdmin');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.menuId),'btnApproval');
    assert.ok(await noOverflow(page));
    await page.evaluate(()=>fixture.changeActor('fixture-b'));
    await waitHidden(page,'#erpWorkspaceSidebar');
    await resolve(page,'erp_service_contract:context',{admin:true});
    assert.equal(await page.locator(nav('btnServiceContracts')).count(),0);
    assert.deepEqual(errors,[]);
    return 'sidebar progressive / denied hidden / one plant RPC / village routing / focus + order / stale identity';
  } finally {await context.close();}
}

async function inventory(browser,width) {
  const key='festival_inventory_exchange:status', summary='#movementHistory > summary';
  const {context,page,errors}=await contextFor(browser,width,{hold:[key]});
  try {
    await page.goto(origin+'/erp/inventory_fixture.html?work=inventory',{waitUntil:'domcontentloaded'});
    await waitShown(page,summary);
    await page.locator(summary).click();
    await pending(page,key);
    assert.deepEqual(await actions(page),[]);
    await resolve(page,key,null,failed);
    await page.waitForFunction(()=>document.querySelector('#exchangeHistoryStatus').textContent.includes('불러오지 못했습니다'));
    assert.deepEqual(await actions(page),[]);
    await page.locator(summary).click();
    await hold(page,key);
    await page.locator(summary).click();
    await pending(page,key);
    assert.deepEqual(await actions(page),[]);
    await page.waitForFunction(()=>document.querySelector('#exchangeHistoryStatus').textContent.includes('불러오지 못했습니다'),null,{timeout:12000});
    assert.ok(await timeoutAborted(page,key));
    await resolve(page,key,links);
    assert.deepEqual(await actions(page),[]);
    await page.locator(summary).click();
    await hold(page,key);
    await page.locator(summary).click();
    await pending(page,key);
    assert.deepEqual(await actions(page),[]);
    await resolve(page,key,links);
    await waitShown(page,'.movement-exchange-action');
    assert.deepEqual(await actions(page),['교환 완료 등록']);
    const completed=page.locator('#movementRows tr',{hasText:'기존 교환 불량'});
    assert.match(await completed.textContent(),/교환 완료/);
    assert.equal(await completed.locator('button').count(),0);
    assert.equal(await page.locator('#movementRows tr',{hasText:'대체된 실사 조정'}).count(),0);
    await page.locator('.movement-exchange-action').click();
    await waitShown(page,'#exchangeEditor');
    await page.waitForFunction(()=>!document.querySelector('#exchangeSubmit').disabled);
    await page.locator('#exchangeCancel').click();
    await page.locator(summary).click();
    await hold(page,key);
    await page.locator(summary).click();
    await pending(page,key);
    assert.deepEqual(await actions(page),[]);
    await resolve(page,key,{links:null});
    await page.waitForFunction(()=>document.querySelector('#exchangeHistoryStatus').textContent.includes('불러오지 못했습니다'));
    assert.deepEqual(await actions(page),[]);
    await page.locator(summary).click();
    await hold(page,key);
    await page.locator(summary).click();
    await pending(page,key);
    await page.locator(summary).click();
    await page.waitForFunction(()=>fixture.aborted('festival_inventory_exchange:status'));
    await resolve(page,key,links);
    assert.deepEqual(await actions(page),[]);
    assert.deepEqual(await page.evaluate(()=>fixture.writes),[]);
    assert.ok(await noOverflow(page));
    assert.deepEqual(errors,[]);
    return 'inventory waiting / failure + timeout / retry / completed / preview only / malformed + late response / zero writes';
  } catch (error) {
    console.error('Inventory diagnostics',width,errors,await page.evaluate(()=>({
      calls:fixture.calls,status:document.querySelector('#accessStatus')?.textContent
    })).catch(()=>null));
    throw error;
  } finally {await context.close();}
}

(async()=>{
  const executablePath=process.env.ERP_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const browser=await chromium.launch({headless:true,...(fs.existsSync(executablePath)?{executablePath}:{})});
  try {
    const results=await Promise.allSettled([1280,390].flatMap(width=>[home,inactive,sidebar,inventory].map(async test=>width+'px: '+await test(browser,width))));
    for (const result of results) {
      if(result.status==='fulfilled') console.log('PASS',result.value);
      else { console.error(result.reason);process.exitCode=1; }
    }
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
