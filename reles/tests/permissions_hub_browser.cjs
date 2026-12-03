'use strict';
// Real Chrome against the shipped component/markup with a fully isolated RPC fixture.
const fs=require('node:fs'),cp=require('node:child_process'),a=require('node:assert/strict'),acorn=require('internal/deps/acorn/acorn/dist/acorn');
const {chromium}=require(process.env.ERP_PLAYWRIGHT||'playwright');
const site='https://permissions-isolated.invalid';
const html=fs.readFileSync('erp/permissions.html','utf8'),employeeHtml=fs.readFileSync('erp/admin_employee.html','utf8');
const hubShell=html.match(/<main class="main-container">[\s\S]*?<\/main>/)[0];
const hubBoot=html.match(/<script>\nconst client=window\.supabase[\s\S]*?<\/script>/)[0];
const hubStyles=html.match(/<style>[\s\S]*?<\/style>/)[0];
const employeeBody=employeeHtml.slice(employeeHtml.indexOf('<section id="tabModuleAccess"'),employeeHtml.indexOf('<section id="tabSunVillageTotalManager"'));
const employeeSources=Array.from(employeeHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)).filter(x=>!x[1].includes('src=')&&!/type=["'](?:application\/(?:json|ld\+json))/.test(x[1])).map(x=>x[2]);
const names=['employeeCanOpenPermissionHub','updateEmployeePermissionEntry','updateEmployeePermissionTarget','renderEmployeeModuleAccess','resetEmployeeModuleAccessUi',
'ensureCoopPermissionLaunchers','renderEmployeeApprovedRights','escapeHtml','EMPLOYEE_MODULE_DESCRIPTIONS'];
const bindings=new Map();
for(const employeeSource of employeeSources)for(const x of acorn.parse(employeeSource,{ecmaVersion:'latest'}).body){
 if(x.type==='FunctionDeclaration')bindings.set(x.id.name,employeeSource.slice(x.start,x.end));
 if(x.type==='VariableDeclaration')for(const v of x.declarations)if(v.id.type==='Identifier')bindings.set(v.id.name,x.kind+' '+employeeSource.slice(v.start,v.end)+';');
}
const employeeFns=names.map(n=>{a.ok(bindings.has(n),n);return bindings.get(n);}).join('\n');
const bootstrap=cp.execFileSync('curl',['-fsSL','--max-time','15','https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/css/bootstrap.min.css']);
const head='<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/bootstrap.css"><link rel="stylesheet" href="/erp/permission_settings.css"><script src="/erp/permission_help.js"></script>';
const scripts=String.raw`
const config={
 revision:'r1',can_defaults:true,can_bulk:true,can_admins:true,positions:['사무국장','팀원'],
 employees:[
  {id:'E-A',name:'가상 관리자',position:'사무국장',role:'admin_all',permissions:['permission.manage','approval.view'],can_admin_target:false},
  {id:'E+B /2',name:'가상 직원',position:'팀원',role:'staff',permissions:['approval.view','site.admin'],can_admin_target:true},
  {id:'E-C',name:'가상 회계 담당자',position:'팀원',role:'admin_accounting',permissions:['accounting.view'],can_admin_target:true}],
 modules:[
  {key:'approval',label:'전자결재',enabled:true},{key:'site_admin',label:'홈페이지 관리',enabled:true},
  {key:'education',label:'교육·행사 관리',enabled:false},{key:'accounting',label:'회계 관리',enabled:true},{key:'permission',label:'권한 관리',enabled:true}],
 rules:[
  {scope:'role',role:'staff',permission:'approval.view',enabled:true},
  {scope:'role',role:'admin_accounting',permission:'accounting.view',enabled:true},
  {scope:'role',role:'admin_home',permission:'site.admin',enabled:true},
  {scope:'position',role:'팀원',permission:'site.admin',enabled:true}],
 overrides:[]
};
const flags=new URLSearchParams(location.search);
let rpcReadBlock=flags.has('delay'), rpcGetRelease, wBlock=false, wRelease=null, confirmValue=true, conflictNext='', authCb, task, checkpointCount=0, writes=[], reads=[], notices=[];
if(flags.has('delegated')){config.can_defaults=false;config.can_admins=false;for(const e of config.employees)e.can_admin_target=false;}
const runtime={coop_id:'fixture-coop',is_active:true,runtime_profile:flags.has('lite')?'workforce_lite':'legacy_full',effective_permissions:['hr.admin','permission.manage']};
const testingClient={
 auth:{onAuthStateChange(fn){authCb=fn;}},
 async rpc(name,args){
  if(name==='erp_admin_approved_permissions'){reads.push(name);return {data:args.p_emp_id==='E+B /2'&&flags.has('approved')?[{key:'approval.view'}]:[]};}
  if(name!=='erp_permission_config')throw Error('Unexpected RPC '+name);
  if(args.p_action==='get'){
   reads.push('get');
   if(rpcReadBlock)await new Promise(r=>{rpcGetRelease=r;});
   if(flags.has('denied'))return {error:{code:'42501'}};
   return {data:structuredClone(config)};
  }
  if(wBlock)await new Promise(r=>{wRelease=r;});
  writes.push(args);
  if(conflictNext==='any'||conflictNext===args.p_action){conflictNext='';config.revision='conflict-revision';return {error:{code:'PT409'}};}
  if(args.p_revision!==config.revision)throw Error('Stale RPC revision');
  if(args.p_action==='admins'){
   if(!config.can_admins)throw Error('Existing admin gate');
   for(const id of args.p_targets){const emp=config.employees.find(e=>e.id===id);if(!emp?.can_admin_target)throw Error('Invalid admin target');emp.can_admin_target=false;emp.role='admin_all';}
  }
  if(args.p_action==='bulk'){
   if(!config.can_bulk)throw Error('Existing bulk gate');
   for(const id of args.p_targets)for(const [module,enabled]of Object.entries(args.p_access)){
    if(enabled===true&&config.modules.find(m=>m.key===module)?.enabled===false)throw Error('Disabled module enabled');
    config.overrides=config.overrides.filter(o=>o.id!==id||o.module!==module);
    if(enabled!==null)config.overrides.push({id,module,enabled});
   }
  }
  if(args.p_action==='defaults'){
   if(!config.can_defaults)throw Error('Existing defaults gate');
   for(const [permission,enabled]of Object.entries(args.p_rules)){
    config.rules=config.rules.filter(r=>r.scope!==args.p_scope||r.role!==args.p_role||r.permission!==permission);
    if(enabled!==null)config.rules.push({scope:args.p_scope,role:args.p_role,permission,enabled});
   }
  }
  config.revision+='-changed';return {data:structuredClone(config)};
 }
};
window.supabase={createClient:()=>testingClient};
window.ErpRuntimeGuard={
 requireUser:async()=>flags.has('signedOut')?{ok:false}:{ok:true,user:{emp_id:'E-A'},authUser:{id:'test-actor'}},
 enforce:async(_,options)=>{if(options.moduleKey!=='permission')throw Error('Workspace module gate changed');return {ok:true,runtime};},
 workspaceIdentity:(_gate,opts)=>opts.accepts(runtime)
};
window.CoopDialog={confirm:async text=>{notices.push(text);return confirmValue;},alert:async msg=>notices.push(msg)};
window.ErpWorkspaceResume={register(opts){task=opts;},checkpoint(n){if(n.id==='permissionSettingsRoot')checkpointCount++;}};
window.fixture={
 releaseRead(){rpcReadBlock=false;rpcGetRelease?.();},hasWaitingRead:()=>!!rpcGetRelease,
 blockWrite(){wBlock=true;},hasWaitingWrite:()=>!!wRelease,releaseWrite(){wBlock=false;wRelease?.();},
 snapshot:()=>({reads,writes,notices,checkpointCount,taskBusy:task?.busy(),needsLeave:task?.hasUnsavedDraft()}),
 conflict(action='any'){conflictNext=action;},doNotConfirm(){confirmValue=false;},confirm(){confirmValue=true;},
 logout:()=>authCb('SIGNED_OUT',null),
 leave:()=>{const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented;}
};`;
const empFixture=String.raw`
let hrPermissionHubAvailable=false,hrPermissionTargetIsCurrent=true,coopProfileAuthInvalidated=false,currentEmpId='E+B /2',permissionSet=new Set(['hr.admin','permission.manage']),myInfo={role:'admin_all',coop_id:'fixture-coop'};
const employeeModuleAccessSaveInFlight=false;let employeeModuleAccessSnapshot;
const getHrSettingsOwner=()=>'actor:fixture', isHrSettingsContextCurrent=()=>true,checkpointEmployeeDetailDraft=()=>{};
const employeeApprovedRightsOperations=()=>new Map(); const revokeEmployeeApprovedRight=()=>{};
const getEmployeeModuleAccessSelectValue=x=>x===true?'enabled':x===false?'disabled':'inherit';
const _supabase={};
window.ErpRuntimeGuard={isModuleEnabled:()=>true,isModuleAssigned:()=>true};
window.employeeFixture=(profile,approved)=>{
 updateEmployeePermissionEntry({coop_id:'fixture-coop',runtime_profile:profile,effective_permissions:['permission.manage','hr.admin']});
 ensureCoopPermissionLaunchers();
 renderEmployeeModuleAccess({employee:{is_super_admin:false},can_manage_access:true,effective_permissions:['approval.view'],
  modules:[{module_key:'approval',module_name:'전자결재',organization_enabled:true},{module_key:'site_admin',module_name:'홈페이지 관리',organization_enabled:true}]});
 renderEmployeeApprovedRights({key:'fixture'},approved?[{key:'approval.view',label:'전자결재 조회'}]:[]);
};`;
function pageFor(u){
 if(u.pathname==='/erp/admin_employee.html'){
  return head+'<body><main class="container p-2"><div class="hr-toolbar"></div><section id="companyProfileDetails"></section>'+employeeBody+
   '</main><script src="/employee-fixture.js"></script>';
 }
 return head+hubStyles+'<script src="/fixture.js"></script><script src="/erp/permission_settings.js"></script><body class="erp-page-permissions">'+hubShell+hubBoot;
}
async function exercise(browser,width){
 const ctx=await browser.newContext({viewport:{width,height:860},serviceWorkers:'block'}),page=await ctx.newPage(),errors=[],outside=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await ctx.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.origin!==site){outside.push(u.origin);return r.abort();}
  if(['/erp/permissions.html','/erp/admin_employee.html'].includes(u.pathname))return r.fulfill({contentType:'text/html;charset=utf-8',body:pageFor(u)});
  if(u.pathname==='/bootstrap.css')return r.fulfill({contentType:'text/css',body:bootstrap});
  if(u.pathname==='/fixture.js')return r.fulfill({contentType:'application/javascript;charset=utf-8',body:scripts});
  if(u.pathname==='/employee-fixture.js')return r.fulfill({contentType:'application/javascript;charset=utf-8',body:employeeFns+'\n'+empFixture});
  if(/^\/erp\/permission_(?:settings\.(?:js|css)|help\.js)$/.test(u.pathname))
   return r.fulfill({contentType:u.pathname.endsWith('.js')?'application/javascript;charset=utf-8':'text/css',path:'.'+u.pathname});
  return r.fulfill({status:204});
 });
 const goto=qs=>page.goto(site+'/erp/permissions.html'+(qs?'?'+qs:''));
 const btn=(text)=>page.getByRole('button',{name:text,exact:true});
 const target=page.locator('[data-permission-employee="E+B /2"]');
 const staff=page.getByRole('tab',{name:'직원별 권한 설정'}), defaults=page.getByRole('tab',{name:'기본 권한 규칙'});
 const module=(key)=>page.locator('[data-permission-module="'+key+'"]');
 const leave=()=>page.evaluate(()=>fixture.leave());
 const snapshot=()=>page.evaluate(()=>fixture.snapshot());
 const after=text=>page.waitForFunction(v=>document.querySelector('.permission-hub-status')?.textContent.includes(v),text,{timeout:10000});
 try{
  await goto('delay&approved&emp='+encodeURIComponent('E+B /2'));
  await page.waitForFunction(()=>fixture.hasWaitingRead(),null,{timeout:10000}).catch(e=>{throw Error(JSON.stringify(errors),{cause:e});});
  a.equal(await leave(),false);a.equal(await btn('최신 권한 확인').isDisabled(),true);a.equal(await defaults.isDisabled(),true);
  await page.evaluate(()=>fixture.releaseRead());await target.waitFor();
  a.equal(await staff.getAttribute('aria-selected'),'true');a.equal(await target.getAttribute('aria-pressed'),'true');
  a.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
  a.equal(await btn('전체 관리자로 지정').isEnabled(),true);
  a.equal(await module('education').getByRole('button',{name:'사용',exact:true}).isDisabled(),true);
  const off=module('approval').getByRole('button',{name:'사용 안 함',exact:true});
  await off.click();a.equal(await off.evaluate(e=>e===document.activeElement),true);
  await module('approval').getByText('사용 중',{exact:true}).waitFor();
  a.equal(await leave(),true);a.equal((await snapshot()).needsLeave,true);a.equal((await snapshot()).reads.filter(x=>x==='erp_admin_approved_permissions').length,1);
  await page.locator('[data-permission-employee="E-C"]').click();await target.click();
  a.equal(await off.getAttribute('aria-pressed'),'true');
  await btn('기본값으로').click();a.equal(await leave(),false);
  await btn('전체 켜기').click();a.equal(await leave(),true);
  await btn('변경 취소').click();a.equal(await leave(),false);
  await defaults.click();a.equal(await page.locator('.permission-hub-group').filter({visible:true}).count(),4);
  a.equal(await page.locator('#permission-pane-defaults input[type="checkbox"]').count(),17);
  a.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
  await page.getByText('고급 규칙 보기',{exact:true}).click();
  await page.getByLabel('고급 규칙 구분').selectOption('role');
  const advanced=page.getByLabel('추가 역할 선택');
  a.ok((await advanced.locator('option').allTextContents()).includes('회계 관리자'));
  a.ok((await advanced.locator('option').allTextContents()).includes('홈페이지 관리자'));
  await page.getByLabel('고급 규칙 구분').selectOption('position');
  await page.getByLabel('직급 선택').selectOption('팀원');
  await page.locator('#permission-advanced-site-admin').uncheck();
  await staff.click();
  await btn('전체 관리자로 지정').click();
  await module('accounting').getByRole('button',{name:'사용',exact:true}).click();
  a.match(await page.locator('.permission-hub-save').innerText(),/저장 대기 중인 권한 변경 3건/);
  await page.evaluate(()=>fixture.doNotConfirm());await btn('변경 내용 확인 · 저장').click();a.equal((await snapshot()).writes.length,0);a.equal(await leave(),true);
  await page.evaluate(()=>{fixture.confirm();fixture.blockWrite();});
  await btn('변경 내용 확인 · 저장').click();await page.waitForFunction(()=>fixture.hasWaitingWrite());
  a.equal(await leave(),true);a.equal(await staff.isDisabled(),true);
  await page.evaluate(()=>fixture.releaseWrite());await after('업무 권한을 저장했습니다.');
  const wrote=(await snapshot()).writes;
  a.deepEqual(wrote.map(w=>w.p_action),['admins','defaults','bulk']);
  a.deepEqual(wrote.map(w=>w.p_revision),['r1','r1-changed','r1-changed-changed']);
  a.deepEqual(wrote[1].p_rules,{'site.admin':false});
  a.deepEqual(wrote[2].p_access,{accounting:true});
  a.equal(await leave(),false);
  await module('accounting').getByRole('button',{name:'기본 따름',exact:true}).click();
  await page.evaluate(()=>fixture.conflict());await btn('변경 내용 확인 · 저장').click();
  await after('다른 담당자가 권한을 변경했습니다.');a.equal(await leave(),true);
  a.equal(await btn('변경 내용 확인 · 저장').isDisabled(),true);
  await btn('최신 권한 확인').click();await after('작성 중인 변경은 유지했습니다.');
  await btn('변경 내용 확인 · 저장').click();await after('업무 권한을 저장했습니다.');
  a.equal((await snapshot()).writes.at(-1).p_revision,'conflict-revision');
  a.equal(await leave(),false);a.ok((await snapshot()).checkpointCount>=2);
  await defaults.click();
  await page.locator('#permission-default-accounting-view').check();
  await staff.click();
  await module('accounting').getByRole('button',{name:'사용',exact:true}).click();
  await page.evaluate(()=>fixture.conflict('bulk'));
  await btn('변경 내용 확인 · 저장').click();
  await after('1건은 저장됐습니다. 다른 담당자가 권한을 변경했습니다.');
  a.match(await page.locator('.permission-hub-save').innerText(),/저장 대기 중인 권한 변경 1건/);
  await btn('최신 권한 확인').click();await after('작성 중인 변경은 유지했습니다.');
  await btn('변경 내용 확인 · 저장').click();await after('업무 권한을 저장했습니다.');
  a.deepEqual((await snapshot()).writes.slice(-3).map(w=>w.p_action),['defaults','bulk','bulk']);
  await page.evaluate(()=>fixture.logout());a.equal(await target.count(),0);a.equal(await leave(),false);

  await goto('delegated&emp='+encodeURIComponent('E+B /2'));await target.waitFor();
  a.equal(await btn('전체 관리자로 지정').isDisabled(),true);await defaults.click();
  a.equal(await page.locator('#permission-default-approval-view').isDisabled(),true);
  await goto('lite');await page.waitForFunction(()=>fixture.snapshot().notices.length);
  a.match((await snapshot()).notices[0],/권한 관리 화면을 사용하지 않습니다/);a.deepEqual((await snapshot()).reads,[]);
  await goto('denied');await after('현재 권한 관리 화면을 사용할 수 없습니다.');a.equal(await target.count(),0);a.equal(await leave(),false);
  await goto('emp=unknown');await page.getByText('선택한 직원을 현재 재직 직원 목록에서 찾을 수 없습니다.').waitFor();
  a.equal(await page.locator('[data-permission-employee][aria-pressed="true"]').count(),0);

  await page.goto(site+'/erp/admin_employee.html');
  await page.evaluate(()=>employeeFixture('legacy_full',false));
  const jump=page.getByRole('link',{name:'권한 관리에서 변경'});
  const href=await jump.getAttribute('href');
  a.equal(new URL(href,site+'/erp/admin_employee.html').searchParams.get('emp'),'E+B /2');
  a.equal(await page.locator('#employeeModuleAccessSaveBtn').count(),0);
  a.equal(await page.locator('#employeeBulkPermissionsButton').count(),0);
  a.equal(await page.locator('#coopPermissionDefaultsButton').count(),0);
  a.equal(await page.locator('#employeeApprovedRightsSection').isHidden(),true);
  a.equal(await page.locator('#employeeModuleAccessList').innerText(),'전자결재');
  await page.evaluate(()=>employeeFixture('legacy_full',true));
  await btn('권한 회수').waitFor();
  await page.evaluate(()=>employeeFixture('workforce_lite',false));
  a.equal(await page.locator('#employeeRolePermissionsJump').isHidden(),true);
  a.equal(await page.locator('#employeeModuleAccessSaveBtn').isEnabled(),true);
  a.equal(await page.locator('#employeeBulkPermissionsButton').isVisible(),true);
  a.equal(await page.locator('#employeeApprovedRightsSection').isHidden(),true);
  await page.evaluate(()=>employeeFixture('legacy_full',false));
  a.equal(await page.locator('#employeeModuleAccessSaveBtn').count(),0);
  a.equal(await page.locator('#employeeBulkPermissionsButton').count(),0);
  a.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
  a.deepEqual(outside,[]);a.deepEqual(errors,[]);
  console.log(width+'px: query lock, deep link, role rules, grants, drafts, save/revision/conflict, HR fallback, no overflow/errors');
 }finally{await ctx.close();}
}
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});
 try{await Promise.all([1280,390].map(width=>exercise(browser,width)));}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
