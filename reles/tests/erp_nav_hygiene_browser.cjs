'use strict';
// node --expose-internals; real Chromium, synthetic identities and all writes intercepted.
const a=require('node:assert/strict'),fs=require('node:fs'),cp=require('node:child_process'),path=require('node:path'),crypto=require('node:crypto');
const acorn=require('internal/deps/acorn/acorn/dist/acorn');
const {chromium}=require(process.env.ERP_PLAYWRIGHT||'playwright');
const read=f=>fs.readFileSync(f,'utf8'),base='https://erp-navigation-fixture.invalid';
const home=read('erp/index.html'),portal=read('membermanage.html'),officials=read('erp/officials_admin.html');
const pins=['workspace_boot.js','workspace_nav.css','workspace_nav_v1_6_1.css','workspace_nav_v1_9_1.js','coopco_funding_admin.js','coopco_promo_admin.js','workspace_resume.js'];
const pinByFile=Object.fromEntries(pins.map(n=>[n,'sha384-'+crypto.createHash('sha384').update(fs.readFileSync('erp/'+n)).digest('base64')]));
let integrity=0;
for(const f of cp.execFileSync('git',['ls-files','*.html'],{encoding:'utf8'}).trim().split('\n')){
  for(const [tag] of read(f).matchAll(/<(?:script|link)\b[^>]*>/gi)){
    const url=tag.match(/\b(?:src|href)="([^"]+)"/)?.[1],n=path.basename(url?.split('?')[0]||'');
    if(!pins.includes(n))continue;
    a.equal(tag.match(/integrity="([^"]+)"/)?.[1],pinByFile[n],f+': '+n); integrity++;
  }
}
a.ok(!/\bwindow\.confirm\s*\(/.test(portal));
const inline=s=>[...s.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(m=>!m[1].includes('src=')&&!m[1].includes('type='));
function expressions(file){
  const m=new Map();
  function visit(ast,source){
    if(!ast||typeof ast!=='object')return;
    if(ast.type==='FunctionDeclaration')m.set(ast.id.name,source.slice(ast.start,ast.end));
    for(const value of Object.values(ast))if(Array.isArray(value))value.forEach(x=>visit(x,source));else visit(value,source);
  }
  for(const [,attr,s] of inline(file))if(s.trim())visit(acorn.parse(s,{ecmaVersion:'latest'}),s);
  return (...keys)=>keys.map(k=>{a.ok(m.has(k),k);return m.get(k);}).join('\n');
}
const homeCode=expressions(home),officialCode=expressions(officials),portalCode=expressions(portal);
const snippet=(s,b,e)=>{const i=s.indexOf(b),j=s.indexOf(e,i);a.ok(i>=0&&j>i,b);return s.slice(i,j);};
const html=(body,head='')=>'<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+head+'</head>'+body+'</html>';
const src=u=>'<script src="'+u+'"></script>',css=u=>'<link rel="stylesheet" href="'+u+'">',js=s=>'<script>'+s+'</script>';
const actor='a80e6057-0af0-4dc8-843b-b15e5bf725c0',coop='66e0b9f4-b05e-433f-a84d-c085da65bb1c';
const rights=['approval.view','mypage.view','accounting.view','accounting.edit','hr.admin','member.admin','minutes.manage','signature.manage','site.admin','documents.manage','audit.view','permission.manage'];
const runtime={coop_id:coop,coop_name:'가상 조합',runtime_profile:'legacy_full',is_active:true,effective_permissions:rights,modules:{}};
const mock=`
const actor=${JSON.stringify(actor)},coop=${JSON.stringify(coop)},baseline=${JSON.stringify(runtime)};
let runtime=structuredClone(baseline), mode='empty', writes=[], draftReceipt=null, stored=true, warnings=[];
const product={id:'p1',is_active:true,product_name:'합성 회차',term_years:2,repayment_method:'bullet',annual_rate_pct:'3.5',payout_cycle:'annual'};
const post={id:'post-1',coop_id:coop,category:'기타',title:'합성 글',summary:'본문',status_label:'임시저장',body_blocks:[],created_at:'2026-12-01'};
const auth={getUser:async()=>({data:{user:{id:actor}}}),onAuthStateChange:()=>{}};
const asRead=(value,delay=0)=>{const p=delay?new Promise(resolve=>setTimeout(()=>resolve({data:value}),delay)):Promise.resolve({data:value});p.abortSignal=()=>p;return p;};
const table={select(){return this;},eq(){return this;},or(){return this;},in(){return this;},overlaps(){return this;}};
const client={auth,from(tableName){return {...table,abortSignal:()=>asRead(mode==='official'?({
  coop_members:[{member_id:'fixture-member'}],coop_officials:[{id:7}],minutes:[{id:'notice1'}],doc_signatures:[]
})[tableName]||[]:[]) };},rpc(name,args={}){
  if(name==='meeting_member_portal'){
    if(args.p_action==='sign_list')return asRead(['member','delayed'].includes(mode)?[{id:'notice1',requires_sign:true,status:'OPEN',member_signed:false}]:[],mode==='delayed'?280:0);
    if(args.p_action==='sign_prepare')return asRead({revision:'rev-1'});
  }
  if(name==='coop_funding_create_contract'||name==='coop_funding_save_product'||name==='coopco_promo_admin_save_post'||name==='coopco_promo_admin_delete_post'){
    writes.push(name);
    if(name==='coopco_promo_admin_delete_post')stored=false;
    if(name==='coopco_promo_admin_save_post'){draftReceipt={...post,...args.p_payload};stored=true;return asRead(draftReceipt);}
    return asRead(true);
  }
  return asRead(({get_my_erp_runtime:runtime,erp_get_menu_order:[],erp_service_contract:{admin:true},is_election_admin:true,
    festival_receipts_admin:{allowed:true},platform_get_context:{is_platform_admin:true},coop_power_plants:{allowed:true,coop_id:coop},
    coop_funding_context:{allowed:true,coop_id:coop,can_edit:true},coop_funding_list_products:{coop_id:coop,can_edit:true,items:[product]},
    coop_funding_find_members:[{id:'m1',name:'가상 조합원',member_no:'001'}],coop_funding_list_contracts:[],
    coopco_promo_admin_context:{allowed:true,current_coop:coop,platform:false,coops:[{id:coop,name:'가상 조합',coop_legal_type:'general'}]},
    coopco_promo_admin_list_posts:stored?[draftReceipt||post]:[],coopco_promo_admin_list_events:[],coopco_promo_admin_list_applications:[]
  })[name]??null);
}};
window.supabase={createClient:()=>client};
window.ErpRuntimeGuard={getSessionState:async()=>({ok:true,user:{id:actor}}),requireUser:async()=>({ok:true,user:{id:actor,role:'admin'}}),
  enforce:async()=>({ok:true,runtime}),workspaceIdentity:()=>null};
`;
const orderIds=home.match(/const ERP_MENU_BUTTON_ORDER_IDS = \[[\s\S]*?\];/)[0];
const landing=html('<body class="erp-menu-screen erp-page-home erp-ui-v2" data-erp-mobile-task="menu"><div id="menuArea">'+
  snippet(home,'<div class="erp-home-all-heading">','<button class="btn btn-link text-secondary')+
  '</div>'+js(mock)+js(`
let myInfo,currentAuthUser,permissionSet,coopRuntime,retiredGraceAccess=false,menuOrderCache=[],menuOrderCanCustomize,
  landingFeatureSearch,landingFeatureSearchActor,cancelLandingOrderPaint;
const landingFavorites={key:null,ids:new Set(),confirmed:new Set(),saves:new Map(),pending:new Map(),tiles:new Map(),divider:null};
const _supabase=client,canCustomizeMenuOrder=()=>true;
${orderIds}
${home.match(/const ERP_ENTRY_READ_TIMEOUT_MS = \d+;/)[0]}
${snippet(home,'const landingMenuHeadings =','function toggleLandingFavorite(')}
${homeCode('getMenuButtonsContainer','initLandingFavorites','moveLandingMenuNodes','isLandingMenuInUse','updateLandingStar',
  'getDefaultMenuOrder','getMenuButtonLabel','getMenuOrderStorageKey','normalizeMenuOrder','isSameMenuOrder','readLegacyMenuOrder',
  'readMenuOrder','applyMenuOrder','revealLandingMenuButton','getVisibleMenuButtonIds','updateMenuOrderButtonVisibility',
  'isModuleEnabled','applyHrMenuLabel','canOpenRegistryHub','hasLandingSignatureWork','readErpEntry','erpEntryRpc',
  'applyMenuPermissions','updateLandingFeatureSearch')}
function setup(kind){
  runtime=structuredClone(baseline);
  if(kind==='staff'||kind==='limited'){
    runtime.effective_permissions=['approval.view','mypage.view'];
    runtime.modules=kind==='limited'?{minutes:false,documents:false,signature:false,site_admin:false,member_admin:false,accounting:false,education:false,vote:false,hr:false}:runtime.modules;
  }
  if(kind==='lite'){runtime.runtime_profile='workforce_lite';}
  currentAuthUser={id:actor};landingFeatureSearchActor=actor;myInfo={coop_id:coop,role:kind==='full'?'admin':'staff'};
  coopRuntime=runtime;permissionSet=new Set(runtime.effective_permissions);
  document.querySelectorAll('#menuButtons .btn-menu').forEach(b=>b.classList.toggle('hidden',!['btnApproval','btnMypage'].includes(b.id)));
  landingFavorites.key='fixture';landingFavorites.ids.clear();
  applyMenuPermissions(myInfo,kind==='full'?{is_platform_admin:true}:null,runtime);
  updateLandingFeatureSearch();
}
window.testOrder=()=>{menuOrderCache=['btnMypage','btnApproval',...getDefaultMenuOrder()];applyMenuOrder();};
window.undoOrder=()=>{menuOrderCache=[];applyMenuOrder();};
function toggleLandingFavorite(id){landingFavorites.ids.add(id);applyMenuOrder();}
setup(new URLSearchParams(location.search).get('role')||'full');
`)+'</body>',css('/bootstrap.css')+css('/erp/workspace_search.css')+css('/erp/erp_theme.css')+
  src('/erp/workspace_boot.js')+src('/erp/workspace_nav_v1_9_1.js')+src('/erp/workspace_search_v1_2.js')+
  [...home.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi)].map(m=>m[0]).join(''));
const admin=f=>read(f).replace(/<script defer src="[^"]*(?:supabase-js|erp_runtime_guard)[^"]*"[^>]*><\/script>/g,'')
  .replace('</head>',js(mock)+'</head>');
const governance=read('erp/governance.html').replace(/<script src="[^"]*(?:supabase-js|erp_runtime_guard)[^"]*"[^>]*><\/script>/g,'')
  .replace(/https:\/\/cdn\.jsdelivr\.net\/npm\/bootstrap@5\.3\.0\/dist\/css\/bootstrap\.min\.css/,'/bootstrap.css')
  .replace(/<script src="\/minutes\/meeting_workflow_manual[^"]*"[^>]*><\/script>/,js('window.ErpMeetingManual={mount({button}){button.hidden=false;}};'))
  .replace('</head>',js(mock)+'</head>');
const officialDeepLink=html('<body>'+['official','committee','signature'].map((key,i)=>'<button id="'+['officialRecordsTab','committeeRecordsTab','signaturePreparationTab'][i]+'">'+key+'</button><section id="'+['officialRecordsArea','committeeManagementArea','signaturePreparationArea'][i]+'" hidden></section>').join('')+
  js(mock)+js(`
const requestedSignature=new URLSearchParams(location.search).get('tab')==='signature';
let officialDataAuthorized=false,committeeTabRevision=0,committeeActive,signatureActive,signatureController,portalResignationAdmin,officialRecordEditor,officialRegistrationChooser,officialWorkbook,committeeController;
const allowedSignature=new URLSearchParams(location.search).get('deny')!=='1';
const ensureAccess=async()=>allowedSignature,canUseStandaloneSignatureAdmin=()=>allowedSignature,committeeAllowed=()=>false,
  syncOfficialWriteControls=()=>{},clearAlert=()=>{},showAlert=text=>{throw new Error(text);},mountOfficialRegistration=()=>{},
  loadSignaturePreparation=async()=>{},_supabase=client,committeeAuthId=actor,currentCoopId=coop;
window.CoopCheckedUploads={install:x=>x};
window.OfficialSignaturePreparation=(_client,root)=>({activate(identity,scope){root.textContent=identity.id===actor&&scope===coop?'준비됨':'격리 실패';},hasPendingSignatureUpload:()=>false});
${officialCode('init','paintOfficialTabs','syncOfficialTabs','selectSignaturePreparation')}
init();`)+'</body>',src('/erp/workspace_resume.js'));
const shell=html('<body class="erp-workspace-host"><div id="erpWorkspaceContent"><iframe id="erpWorkspaceFrame" title="가상 업무"></iframe></div>'+
  '<div id="erpWorkspaceStatus"></div><div id="erpWorkspaceError" hidden><p></p></div><section id="erpWorkspaceMeetingWaiting" hidden><h2></h2><p></p></section><div id="erpGovernanceTabsRail" hidden></div><button id="erpWorkspaceRetry"></button>'+
  js(mock)+src('/erp/workspace_shell_board_v4.js')+js(`window.CoopDialog={...CoopDialog,confirm:async text=>{warnings.push(text);return false;}};ErpWorkspaceShell.start(client);`)+'</body>',
  css('/erp/workspace_nav_v1_6_1.css')+css('/erp/workspace_shell.css')+src('/erp/workspace_boot.js')+src('/erp/workspace_nav_v1_9_1.js')+src('/shared/coop_dialog.js'));
const portalFixture=html('<body><div id="buttons"></div>'+js(mock)+src('/shared/coop_dialog.js')+js(`
const btnGroup=buttons,category='free',writerId=actor,curAuth={id:actor},curMem={id:'self'},currentMemberCoopId=coop,request={id:'fixture'};let valid=true;
const canOfferBoardPromoConsent=async()=>true,showModal=text=>window.fallback=text;
window.PortalBoardDetail={current:()=>valid};
const _supabase={rpc:(name,args)=>{writes.push([name,args]);return asRead(args.p_allow);}};
${portalCode('confirmPortalAction')}
${snippet(portal,"if(category==='free'&&writerId===curAuth?.id){",'if (focusedClose)')}
`)+'</body>');
const bootstrap=cp.execFileSync('curl',['-fsSL','--max-time','12','https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/css/bootstrap.min.css']);
const seen=(p,s)=>p.locator(s).waitFor({state:'visible',timeout:5000});
const noOverflow=page=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth);
async function run(browser,width){
  const p=await browser.newPage({viewport:{width,height:850}}), errors=[], foreign=[];
  p.setDefaultTimeout(7000);
  p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await p.route('**/*',async r=>{
    const u=new URL(r.request().url());
    if(u.origin!==base){foreign.push(u.origin);return r.abort();}
    if(u.pathname==='/bootstrap.css')return r.fulfill({body:bootstrap,contentType:'text/css'});
    const key=u.pathname.replace(/\.html$/,'');
    const pages={'/erp/landing':landing,'/erp/governance':governance,'/erp/workspace':shell,'/erp/officials_admin':officialDeepLink,
      '/erp/coopco_promo_admin':admin('erp/coopco_promo_admin.html'),'/erp/coopco_funding_admin':admin('erp/coopco_funding_admin.html'),'/portal':portalFixture};
    if(pages[key])return r.fulfill({body:pages[key],contentType:'text/html'});
    const file='.'+u.pathname;
    if(fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({path:file,contentType:file.endsWith('.css')?'text/css':file.endsWith('.js')?'application/javascript':undefined});
    return r.fulfill({status:204});
  });
  const go=url=>p.goto(base+url), menus=()=>p.locator('#menuButtons .btn-menu:visible').evaluateAll(nodes=>nodes.map(n=>n.id));
  const task=()=>p.frameLocator('#erpWorkspaceFrame:not([hidden])');
  const currentPath=()=>p.locator('#erpWorkspaceFrame:not([hidden])').getAttribute('src');
  try{
    await go('/erp/landing');
    await p.waitForFunction(()=>!document.getElementById('btnGovernanceHub').classList.contains('hidden'));
    const headings=()=>p.locator('.erp-home-menu-group:visible').allTextContents();
    if(width===1280)a.deepEqual(await headings(),['내 업무','조합원 · 참여','회계 · 행정 · 총회','홈페이지 · 발전소 · 사업','설정 · 시스템']);
    a.ok(!(await menus()).includes('btnDocuments'));a.ok(!(await menus()).includes('btnSignature'));
    if(width===390){await seen(p,'#btnMobileSignature');a.ok(!(await menus()).includes('btnGovernanceHub'));}
    else await seen(p,'#btnGovernanceHub');
    a.ok(await noOverflow(p));
    await seen(p,'#erpLandingFeatureSearch');await p.locator('#erpLandingFeatureSearch').click();
    const search=p.getByRole('combobox');await search.fill('전자결재');
    a.ok((await p.getByRole('option').allTextContents()).some(t=>t.includes('전자결재')));
    await search.press('Escape');
    await p.evaluate(()=>testOrder());a.deepEqual((await menus()).slice(0,2),['btnMypage','btnApproval']);a.deepEqual(await headings(),[]);
    await p.evaluate(()=>undoOrder());await seen(p,'.erp-home-menu-group:visible >> nth=0');
    if(width===1280){
      await p.evaluate(()=>{mode='member';setup('full');});await seen(p,'#btnSignature');await seen(p,'#btnDocuments');
      await p.evaluate(()=>{mode='official';setup('full');});await seen(p,'#btnSignature');
      await go('/erp/landing?role=staff');await seen(p,'#btnDocuments');await seen(p,'#btnSignature');
    }
    await go('/erp/landing?role=lite');
    a.ok(!(await menus()).includes('btnPerm'));
    await p.evaluate(()=>{mode='delayed';setup('full');setTimeout(()=>setup('limited'),30);});
    await p.waitForTimeout(360);
    a.ok(!(await menus()).includes('btnSignature'));a.ok(!(await headings()).includes('조합원 · 참여'));
    await go('/erp/workspace?view=/erp/governance.html');
    await seen(task(),'.governance-card-group:not([hidden]) #cardSignatureAdmin');
    a.deepEqual(await task().locator('.governance-card-group h2').allTextContents(),['회의 운영','열람 · 서명 · 규정']);
    a.equal(await task().locator('.governance-card-group .menu-card').count(),8);
    a.ok(await task().locator('body').evaluate(()=>document.documentElement.scrollWidth===document.documentElement.clientWidth));
    if(width===390)await p.evaluate(()=>ErpWorkspace.showMenu());
    await seen(p,'.erp-workspace-menu-group:visible >> nth=0');
    if(width===390){
      a.equal(await p.locator('.erp-workspace-menu [data-mobile=false]:visible').count(),0);
      a.equal(await p.locator('.erp-workspace-menu-group:visible:not(:has(> [data-mobile=true]))').count(),0);
    }
    await p.evaluate(()=>ErpWorkspace.closeDrawer());
    await task().locator('#cardSignatureAdmin').click();
    await p.waitForFunction(()=>document.querySelector('iframe:not([hidden])').src.includes('tab=signature'));
    await seen(task(),'#signaturePreparationTab[aria-pressed=true]');
    a.equal(await task().locator('#signaturePreparationArea').textContent(),'준비됨');
    a.ok(!(await p.locator('#erpWorkspaceError').isVisible()));
    await go('/erp/workspace?view=/erp/coopco_funding_admin.html');await seen(task(),'#fund-add');
    await task().locator('#fund-add [name=member]').fill('가상');
    await seen(task(),'#fund-match');a.equal(await p.evaluate(()=>document.querySelector('iframe').contentWindow.ErpWorkspaceTask.hasUnsavedDraft()),false);
    await task().locator('#fund-match').selectOption('m1');
    await task().locator('#fund-add [name=amount]').fill('12,000');
    await task().locator('#fund-add [name=start]').fill('2026-12-01');
    a.ok(await p.evaluate(()=>document.querySelector('iframe').contentWindow.ErpWorkspaceTask.hasUnsavedDraft()));
    await p.evaluate(()=>{ErpWorkspaceShell.navigate('/erp/');});
    await p.waitForFunction(()=>warnings.length===1);a.ok((await currentPath()).includes('coopco_funding_admin'));
    await task().locator('#fund-add').getByRole('button',{name:'펀딩 약정 등록'}).click();
    await seen(task(),'#fund-status:text-is("펀딩 약정을 등록했습니다.")');
    a.equal(await p.evaluate(()=>document.querySelector('iframe').contentWindow.ErpWorkspaceTask.hasUnsavedDraft()),false);
    await p.evaluate(()=>{ErpWorkspaceShell.navigate('/erp/coopco_promo_admin.html');});
    await seen(task(),'#pa-new');
    await task().locator('[data-preview=detail]').click();
    a.equal(await p.evaluate(()=>document.querySelector('iframe:not([hidden])').contentWindow.ErpWorkspaceTask.hasUnsavedDraft()),false);
    await task().locator('#pa-new').click();await seen(task(),'#pa-editor');
    await task().locator('[name=title]').fill('합성 수정');
    await task().locator('[name=summary]').fill('가상 자료로만 확인합니다.');
    a.ok(await p.evaluate(()=>document.querySelector('iframe:not([hidden])').contentWindow.ErpWorkspaceTask.hasUnsavedDraft()));
    await task().locator('#pa-save').click();
    await seen(task(),'#pa-new');
    a.equal(await p.evaluate(()=>document.querySelector('iframe:not([hidden])').contentWindow.ErpWorkspaceTask.hasUnsavedDraft()),false);
    await p.evaluate(()=>{ErpWorkspaceShell.navigate('/erp/coopco_funding_admin.html');});await seen(task(),'#fund-add');
    a.equal(await p.evaluate(()=>warnings.length),1);
    a.ok(await noOverflow(p));a.ok(!(await p.locator('#erpWorkspaceError').isVisible()));
    await go('/portal');await p.getByRole('button',{name:'통합 소식 소개 동의',exact:true}).click();
    await seen(p,'dialog[open]');await p.evaluate(()=>{valid=false;});
    await p.getByRole('button',{name:'확인',exact:true}).click();
    a.equal(await p.evaluate(()=>writes.length),0);
    await p.evaluate(()=>{valid=true;});await p.getByRole('button',{name:'통합 소식 소개 동의',exact:true}).click();
    await p.getByRole('button',{name:'확인',exact:true}).click();
    await seen(p,'button:text-is("통합 소식 소개 동의 철회")');a.equal(await p.evaluate(()=>writes.length),1);
    a.deepEqual(foreign,[]);a.deepEqual(errors,[]);
    console.log(width+'px: groups, scoped signature shortcut, search/order, hub deep link, real shell dirty/save/return, portal stale confirmation; no page errors or external traffic');
  } catch(error) {
    if(errors.length||foreign.length)console.error({errors,foreign});
    throw error;
  } finally {await p.close();}
}
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});try{for(const w of [1280,390])await run(browser,w);console.log('Verified asset integrity references:',integrity);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
