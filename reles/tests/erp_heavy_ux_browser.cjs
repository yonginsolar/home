'use strict';
// node --expose-internals. Chromium with a synthetic Auth/RPC and no live writes.
const a=require('node:assert/strict'), fs=require('node:fs'), cp=require('node:child_process'), crypto=require('node:crypto'), path=require('node:path');
const acorn=require('internal/deps/acorn/acorn/dist/acorn');
const {chromium}=require(process.env.ERP_PLAYWRIGHT||'playwright');
const read=f=>fs.readFileSync(f,'utf8'), origin='https://erp-heavy-fixture.invalid';
const member=read('erp/admin_member.html'),memberCore=read('erp/admin_member_core_v1530_points_payout.js');
const minutes=read('minutes/admin_minutes.html'),my=read('erp/mypage.html');
const base=f=>cp.execFileSync('git',['show','c486000:'+f],{encoding:'utf8',maxBuffer:12<<20});
const between=(s,b,e)=>{const i=s.indexOf(b),j=s.indexOf(e,i);a.ok(i>=0&&j>i,b);return s.slice(i,j);};
const parseHtml=s=>[...s.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
  .filter(m=>m[2].trim()&&!/\bsrc=|type="(?:application|importmap)/.test(m[1]));
function functions(s, html=true){
  const m=new Map();
  function walk(ast,code){
    if(!ast||typeof ast!=='object')return;
    if(ast.type==='FunctionDeclaration')m.set(ast.id.name,code.slice(ast.start,ast.end));
    for(const v of Object.values(ast))if(Array.isArray(v))v.forEach(n=>walk(n,code));else walk(v,code);
  }
  const scripts=html?parseHtml(s):[['','',''+s]];
  for(const [,attr,code] of scripts)walk(acorn.parse(code,{ecmaVersion:'latest',sourceType:attr.includes('module')?'module':'script'}),code);
  return (...keys)=>keys.map(k=>{a.ok(m.has(k),k);return m.get(k);}).join('\n');
}
const memberFn=functions(memberCore,false), minuteFn=functions(minutes), myFn=functions(my);
const script=s=>'<script>'+s+'</script>', src=p=>'<script src="'+p+'"></script>', css=p=>'<link rel="stylesheet" href="'+p+'">';
const styles=s=>[...s.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi)].map(m=>m[0]).join('');
const head='<!doctype html><html lang="ko"><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">';
const bootstrapRoot='https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/';
const vendor=Object.fromEntries(['css/bootstrap.min.css','js/bootstrap.bundle.min.js'].map(f=>['/'+f,cp.execFileSync('curl',['-fsSL','--max-time','12',bootstrapRoot+f])]));
const bootCss=css('/css/bootstrap.min.css'), bootJs=src('/js/bootstrap.bundle.min.js');
const clone=(file,selectors)=>`
  const source=new DOMParser().parseFromString(${JSON.stringify(file).replace(/</g,'\\u003c')},'text/html');
  document.body.append(...${JSON.stringify(selectors)}.map(s=>source.querySelector(s).cloneNode(true)));
`;
const localAssets=new Set(['workspace_feature_tabs_v1_2.js','workspace_shell_board_v4.js','festival_receipts_v2_9_9.js']);
let checked=0;
for(const f of cp.execFileSync('git',['ls-files','*.html'],{encoding:'utf8'}).trim().split('\n')){
  for(const [tag] of read(f).matchAll(/<(?:script|link)\b[^>]*>/gi)){
    const url=tag.match(/\b(?:src|href)="([^"]+)"/)?.[1],n=path.basename(url?.split('?')[0]||'');
    if(!localAssets.has(n))continue;
    a.equal(tag.match(/integrity="([^"]+)"/)?.[1],'sha384-'+crypto.createHash('sha384').update(fs.readFileSync('erp/'+n)).digest('base64'),f+': '+n);checked++;
  }
}
const originalMember=base('erp/admin_member.html');
a.equal(between(member,'id="sub-generation"','id="sub-external-news"'),between(originalMember,'id="sub-generation"','id="sub-external-news"'));
const originalMy=functions(base('erp/mypage.html'));
for(const key of ['renderCalendar','leaveMypageCalendar','searchSalary','updateInfo','toggleEditMode'])a.equal(myFn(key),originalMy(key),key);
const originalMinutes=functions(base('minutes/admin_minutes.html'));
for(const key of ['ensureMinutesEditor','loadMinutes','resetAssemblyMinute','refreshBoardContext'])a.equal(minuteFn(key),originalMinutes(key),key);
a.equal(minuteFn('bindMinutesListControls').replace(/^\s*retireMinutesListFirstEditors\(\);\n/m,''),originalMinutes('bindMinutesListControls'));
const oldFestival=base('erp/festival_receipts_v2_9_9.js'), newFestival=read('erp/festival_receipts_v2_9_9.js');
a.equal(between(newFestival,'const saleFields =','function saleDraftChanged'),between(oldFestival,'const saleFields =','function saleDraftChanged'));

const memberPage=head+bootCss+css('/erp/admin_member.css')+css('/erp/workspace_nav.css')+css('/erp/admin_member_v2.css')+styles(member)+bootJs+
 '<body class="erp-unified erp-ui-v2 erp-page-admin-member">'+script(clone(member,['#member-local-menu','#tab-applications','#tab-funds-manage','#dividendModal','#donationModal'])+`
const app=document.createElement('div');app.id='main-system';
app.append(...document.body.querySelectorAll('#member-local-menu,#tab-applications,#tab-funds-manage'));document.body.append(app);
let g_app_type_filter='extra',g_app_filter='pending';const renderAppList=()=>{};
const fetchGlobalDonations=()=>{},fetchGlobalDividends=()=>{},initializeDividendBatchTab=()=>{},initializeDividendExportTab=()=>{};
function switchTab(name) {
  document.querySelectorAll('.sidebar-menu .nav-link').forEach(n=>n.classList.toggle('active',n.id==='nav-'+name));
  document.querySelectorAll('#main-system > .tab-pane').forEach(n=>n.classList.toggle('active',n.id==='tab-'+name));
}
${memberFn('openCapitalReturnManagement','filterAppType','filterAppList')}
if(innerWidth<992){
  document.body.classList.add('erp-workspace','erp-workspace-embedded');
  document.querySelector('#member-local-menu').classList.add('fixture-local');
  const side=document.createElement('div');side.className='sidebar erp-local-navigation';const rail=document.getElementById('member-local-menu');
  rail.before(side);side.append(rail);
}
for(const id of ['nav-meeting-participation','nav-vote-hub','nav-documents-admin','nav-site','nav-notices'])document.getElementById(id).classList.add('hidden');
document.getElementById('nav-notifications').classList.remove('hidden');
switchTab('applications');
`)+'</body>';
const minutePage=head+styles(minutes)+css('/erp/erp_ui_common_v1.css')+css('/shared/governance_tabs_v1.css')+
 '<body class="erp-ui-v2" data-governance-page="minutes">'+script(clone(minutes,['#minutesContext','#meeting-package-link','#tab-btn-minutes','#tab-btn-notices','#tab-btn-materials','#tab-minutes','#tab-notices','#tab-materials'])+`
const qp=new URLSearchParams(location.search),boardRoute=qp.get('board')?{stage:'minutes'}:null;
if(boardRoute)document.body.dataset.boardStage=boardRoute.stage;
const minutesListOwner={coopId:'fixture',userId:'actor'},currentUserId='actor',isAdminUser=true;
let minutesInitRevision=1,minutesSubTabRevision=0,minuteCreatePending=false,noticeEditSaving=false;
const hasUnsavedNoticeEditDraft=()=>false, stats={list:0,materials:0,notices:0,editor:0,uploads:0,checkpoints:[]};
const minuteNoticeImporter={reset(){}},assemblyMinute={hide(){}};
const setNoop=()=>{};
const invalidateMinuteAttachmentVisit=setNoop,invalidateMinutesList=setNoop,invalidateMinuteOutput=setNoop;
const sanitizeAdminMinutesTab=name=>['minutes','notices','materials'].includes(name)?name:'minutes';
const loadMinutes=()=>{stats.list++;document.getElementById('list-area').textContent='합성 의사록';};
const loadAssemblyMaterials=()=>{stats.materials++;document.getElementById('materials-list-area').textContent='합성 총회 자료';};
const loadNotices=()=>{stats.notices++;};
const ensureMinutesEditor=async()=>{stats.editor++;await new Promise(r=>setTimeout(r,45));return true;};
const loadEditorGuide=async()=>{},normalizeMinuteContent=x=>x,showToast=()=>{};
const MinutesService={uploadMinuteFiles:async()=>({urls:['synthetic.pdf']}),createMinute:async()=>{stats.uploads++;return {};}};
const createOfficialMinuteWithDocNoRetry=MinutesService.createMinute;
window.ErpWorkspaceResume={checkpoint:node=>stats.checkpoints.push(node.id),navigate:url=>{window.destination=url;}};
${between(minutes,'        const minutesWriteSections =','        function switchTab(')}
${minuteFn('switchTab','switchMinutesSubTab','openMinutesEditorEntry')}
${between(minutes,'        window.uploadPastMinute =','        // [기능] 상태 변경')}
${between(minutes,"        window.addEventListener('beforeunload', event => {","\n        async function openNoticeEdit")}
function warn(){const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented;}
async function start(){
  const tab=sanitizeAdminMinutesTab(qp.get('tab')),entry=qp,revision=minutesInitRevision;
  if(boardRoute){switchTab(tab);return;}
  installMinutesListFirst();
  ${between(minutes,'            const editorEntry=!boardRoute','            window.ErpWorkspaceResume.register(')}
}
start();
`)+'</body>';
const mypage=head+'<meta name="erp-workspace-revision" content="fixture">'+bootCss+css('/erp/erp_ui_common_v1.css')+styles(my)+bootJs+src('/erp/workspace_resume.js')+
 '<body class="erp-ui-v2"><main id="mypagePageShell"></main>'+script(`
 const source=new DOMParser().parseFromString(${JSON.stringify(my).replace(/</g,'\\u003c')},'text/html');
 document.getElementById('mypagePageShell').append(source.querySelector('#myTab'),source.querySelector('#myTab + .tab-content'));
 const myAiTab=document.getElementById('tab-info-btn'),mypageDataAuthorized=true;
 const getMypageDataOwner=()=> 'actor:fixture',isMypageDataVisible=()=>true,isMypageProfileEditing=()=>false,mypageProfileRestoring=false;
 let mypageInfoFieldsOwner='', loads=[];
 const renderMypageProfileFields=()=>{mypageInfoFieldsOwner=getMypageDataOwner();};
 const ensureMypageSection=async key=>{loads.push(key);};
 const loadMypageSalaryTab=()=>ensureMypageSection('salary');
 ${myFn('loadMypageVisibleSections','openMypageProfileSection')}
 document.getElementById('myTab').addEventListener('shown.bs.tab',loadMypageVisibleSections);
 document.addEventListener('erp-mypage-open-settings',()=>openMypageProfileSection('settings'));
 void loadMypageVisibleSections();
 ${between(my,'const entry=new URL(location.href),profileTab','bindMypageContractHoursResume();')}
 ErpWorkspaceResume.register({refresh:async()=>{}});
`)+'</body>';
const shell=head+css('/erp/workspace_shell.css')+src('/erp/workspace_boot.js')+src('/erp/workspace_feature_tabs_v1_2.js')+src('/shared/coop_dialog.js')+
 '<body><div id="erpWorkspaceContent"><iframe id="erpWorkspaceFrame" title="가상 ERP"></iframe></div>'+
 '<p id="erpWorkspaceStatus"></p><div id="erpWorkspaceError" hidden><p></p></div><section id="erpWorkspaceMeetingWaiting" hidden><h2></h2><p></p></section><div id="erpGovernanceTabsRail" hidden></div><button id="erpWorkspaceRetry"></button>'+
 src('/erp/workspace_shell_board_v4.js')+script(`
 window.ErpWorkspace={connect:async()=>{},setDocument(){},detachDocument(){},closeDrawer(){}};
 const runtime={coop_id:'fixture',effective_permissions:['mypage.view'],is_active:true,modules:{mypage:true}};
 const client={auth:{getUser:async()=>({data:{user:{id:'actor'}}}),onAuthStateChange(){}},rpc:async()=>({data:runtime})};
 ErpWorkspaceShell.start(client);
`)+'</body>';
const festival=read('erp/festival_receipts.html')
 .replace(/<script src="[^"]*(?:supabase-js|workspace_boot\.js)[^"]*"[^>]*><\/script>/g,'')
 .replace('</head>',script(`
const calls=[],writes=[],eventRow={id:'e1',event_name:'합성 축제',event_date:'2026-12-04',is_active:true,
  guide_settings:{unit_price:1000,coupon_value:3000},no_cash_sales:false};
const item={id:'i1',item_name:'가상 물품',name:'가상 물품',is_active:true,unit:'개',stock_quantity:40};
window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'actor'}}}),onAuthStateChange(){}},rpc:async(name,request)=>{
 const act=request?.p_action||'';calls.push([name,act]);
 if(['create_item','register_movement','register_sale','movement','confirm','settle'].includes(act))writes.push([act,request?.p_data]);
 if(act==='access')return {data:{allowed:true,editable:true,coop_name:'가상 조합'}};
 if(act==='bootstrap')return {data:{items:[item],sales:[],movements:[]}};
 if(act==='context'||act==='list_events')return {data:{events:[eventRow],sale_links:[],receipt_links:[]}};
 if(act==='dashboard')return {data:{amount_basis:'stored_supply_v1',summary:{total_supply:9000,received_amount:9900},items:[]}};
 return {data:{items:[],total:0,summary:{},events:[eventRow],sale_links:[],receipt_links:[]}};
}})};
function warn(){const e=new Event('beforeunload',{cancelable:true});dispatchEvent(e);return e.defaultPrevented;}
`)+'</head>');

async function run(b,width){
 const p=await b.newPage({viewport:{width,height:820}}), failures=[],outside=[];
 p.setDefaultTimeout(6500);
 p.on('pageerror',e=>failures.push(e.message));p.on('console',m=>{if(m.type()==='error')failures.push(m.text());});
 await p.route('**/*',route=>{
  const u=new URL(route.request().url());
  if(u.origin!==origin){outside.push(u.origin);return route.abort();}
  const fixture={'/member':memberPage,'/minutes/admin_minutes':minutePage,'/erp/mypage':mypage,'/erp/workspace':shell,'/erp/festival_receipts':festival}[u.pathname.replace(/\.html$/,'')];
  if(fixture)return route.fulfill({body:fixture,contentType:'text/html'});
  if(vendor[u.pathname])return route.fulfill({body:vendor[u.pathname],contentType:u.pathname.endsWith('.css')?'text/css':'application/javascript'});
  const file='.'+u.pathname;
  if(fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({path:file,contentType:file.endsWith('.css')?'text/css':file.endsWith('.js')?'application/javascript':undefined});
  return route.fulfill({status:204});
 });
 const goto=target=>p.goto(origin+target),visible=(s,x=p)=>x.locator(s).waitFor({state:'visible'}),
    hidden=(s,x=p)=>x.locator(s).waitFor({state:'hidden'}),
    fit=()=>p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth);
 try{
  await goto('/member');await visible('#tab-applications');
  a.deepEqual(await p.locator('#member-local-menu .member-work-group:visible').evaluateAll(ns=>ns.map(n=>n.getAttribute('aria-label'))),['조합원 현황','입출자·배당','소통']);
  a.equal(await p.locator('.member-work-group[aria-label="연관 업무 바로가기"] > [data-related-page]').count(),3);
  await p.locator('#app-type-governance').click();await p.locator('#member-to-capital-returns').click();
  a.ok(await p.locator('#nav-capital-returns').evaluate(node=>node.classList.contains('active')));
  await p.locator('#member-to-return-applications').click();await visible('#member-to-capital-returns');
  a.ok(await p.locator('#app-type-governance').evaluate(node=>node.classList.contains('active')));
  await p.evaluate(()=>switchTab('funds-manage'));await visible('#sub-tab-donations');
  a.deepEqual(await p.locator('.member-funds-group').allTextContents(),['배당 관리','운영기금 · 포인트']);
  for(const id of ['funds-dividend-batches-tab','funds-dividend-exports-tab','funds-usage-ledger-tab']){
    const control=p.locator('#'+id);await control.click();await visible(await control.getAttribute('data-bs-target'));
    await visible('#tab-funds-manage > .tab-content > .tab-pane.show.active');
    a.equal(await p.locator('#tab-funds-manage > .tab-content > .tab-pane.active').count(),1);
  }
  a.ok(!await p.locator('#hwaseong-points-tab').isVisible());
  for(const [id,key] of [['#donationModal','don'],['#dividendModal','div']]){
    await p.evaluate(id=>bootstrap.Modal.getOrCreateInstance(document.querySelector(id)).show(),id);
    await visible(id);await p.locator(id+' [data-bs-target="#tab-'+key+'-batch"]').click();
    await visible('#tab-'+key+'-batch');await hidden('#tab-'+key+'-single');
    await p.evaluate(id=>bootstrap.Modal.getOrCreateInstance(document.querySelector(id)).hide(),id);await hidden(id);
  }
  a.ok(await fit());
  await goto('/minutes/admin_minutes');await visible('#sub-panel-manage');
  await hidden('#minutes-new-editor');a.equal(await p.evaluate(()=>stats.editor),0);
  a.ok(await p.locator('#sub-panel-manage').evaluate(n=>n.nextElementSibling.id==='sub-panel-editor'));
  await p.evaluate(()=>{document.getElementById('govNewMinute').click();document.getElementById('govPastMinute').click();});
  await visible('#past-title');await p.waitForTimeout(65);await hidden('#in-title');
  await p.locator('#govPastMinute').click();
  await p.locator('#govNewMinute').click();await visible('#in-title');
  await p.locator('#in-title').fill('가상 의사록 초안');await p.locator('#govNewMinute').click();await hidden('#in-title');
  a.ok(await p.evaluate(()=>warn()));await p.locator('#govNewMinute').click();await visible('#in-title');
  a.equal(await p.locator('#in-title').inputValue(),'가상 의사록 초안');await p.locator('#in-title').fill('');
  a.equal(await p.evaluate(()=>warn()),false);
  await p.locator('#govPastMinute').click();await visible('#past-title');await hidden('#in-title');
  await p.locator('#past-title').fill('합성 지난 의사록');await p.locator('#past-files').setInputFiles({name:'synthetic.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF synthetic')});
  await p.locator('#minutes-past-editor button[onclick="uploadPastMinute()"]').click();await p.waitForFunction(()=>stats.uploads===1&&stats.checkpoints.includes('minutes-past-editor')&&!warn());
  await p.locator('#tab-btn-materials').click();await visible('#minutes-material-list');await hidden('#material-title');
  await p.locator('#minutesOpenMaterial').click();await visible('#material-title');await p.locator('#minutesOpenMaterial').click();await hidden('#material-title');
  await p.locator('#meeting-package-link').click();a.equal(await p.evaluate(()=>destination),'./meeting_workspace.html');a.ok(await fit());
  await goto('/minutes/admin_minutes?tab=minutes&sub=editor&focus=past');await visible('#past-title');await hidden('#in-title');
  await goto('/minutes/admin_minutes?tab=materials&editorEntry=true');await visible('#material-title');
  await goto('/minutes/admin_minutes?board=1');a.equal(await p.locator('body[data-minutes-list-first]').count(),0);await hidden('#minutesContext');
  await goto('/erp/mypage?tab=ai');await visible('#tabAi');a.equal(await p.locator('#myTab button').count(),6);
  await p.waitForFunction(()=>document.activeElement.id==='tabAi');
  for(const key of ['work','salary','cert','calendar','notice','info']){
    const control=p.locator('#tab-'+key+'-btn');await control.click();await visible(await control.getAttribute('data-bs-target'));
    await visible('#mypagePageShell > .tab-content > .tab-pane.show.active');
    a.equal(await p.locator('#mypagePageShell > .tab-content > .tab-pane.active').count(),1);
  }
  a.ok(await fit());
  await goto('/erp/workspace?view='+encodeURIComponent('/erp/mypage.html#erp-feature-mypage-preferences'));
  await visible('#tabAi',p.frameLocator('#erpWorkspaceFrame:not([hidden])'));
  a.ok(!await p.locator('#erpWorkspaceError').isVisible());
  await goto('/erp/festival_receipts?event=e1');
  await visible('#selectedEventTitle');await visible('#salePanel');await hidden('#inventoryPanel');
  a.equal(await p.locator('#eventWorkspace .festival-tabs [role=tab]').count(),4);
  for(const [key,panel] of [['vouchers','#voucherPanel'],['receipts','#receiptsPanel'],['sales','#salesPanel']]){
    await p.locator('#tab-'+key).click();await visible(panel);
  }
  await p.locator('#festival-area-inventory').click();await visible('#inventoryPanel');await hidden('#salesPanel');
  a.equal(await p.evaluate(()=>warn()),false);
  await p.locator('#itemForm').locator('xpath=..').locator('summary').click();
  await p.locator('#newItemName').fill('가상 새 물품');
  await p.locator('#festival-area-sales').click();a.ok(await p.evaluate(()=>warn()));await visible('#salesPanel');
  await p.locator('#festival-area-inventory').click();a.equal(await p.locator('#newItemName').inputValue(),'가상 새 물품');
  await p.locator('#itemForm button').click();await p.waitForFunction(()=>writes.some(row=>row[0]==='create_item')&&!warn());
  await p.locator('#movementForm').locator('xpath=..').locator('summary').click();
  await p.locator('#movementType').selectOption('adjustment_in');
  await p.locator('#movementQuantity').fill('1,200');
  await p.locator('#movementForm button').click();
  await p.waitForFunction(()=>writes.some(([key,data])=>key==='register_movement'&&data.quantity===1200)&&!warn());
  await p.locator('#festival-area-sales').click();a.equal(await p.evaluate(()=>warn()),false);a.ok(await fit());
  await goto('/erp/festival_receipts?event=e1&work=inventory');await visible('#inventoryPanel');await hidden('#eventWorkspace');
  a.equal(await p.locator('#festival-area-inventory').getAttribute('aria-selected'),'true');a.ok(await fit());
  a.deepEqual(outside,[]);a.deepEqual(failures,[]);
  console.log(width+'px: member filters/groups, document list/deep links and saved/collapsed drafts, six profile tabs and legacy workspace link, festival event/inventory and saved/collapsed drafts');
 }catch(error){if(outside.length||failures.length)console.error({outside,failures});throw error;}
 finally{await p.close();}
}
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true});try{for(const width of [1280,390])await run(b,width);console.log('Changed asset SRI references:',checked);}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
