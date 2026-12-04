const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require(process.env.COOPCO_PLAYWRIGHT||'playwright');
const read=name=>fs.readFileSync(name,'utf8');
const clean=name=>read(name).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
const origin='https://erp-meeting-fixture.test';
const id='11111111-1111-4111-8111-111111111111', coop='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const actor='22222222-2222-4222-8222-222222222222';
const workspace='minutes/meeting_workspace.html';
const flow='shared/meeting_flow_v12.js';
const modulePath='minutes/meeting_workspace_flow_v20.js';
const manual='minutes/meeting_workflow_manual_v12_labels.js';
const packService='minutes/MeetingPackageService.js';
const user={id:actor,email:'sample@example.invalid'};
const at=['REGULAR','EXTRAORDINARY'];
const labelByKind={BOARD:['기본정보','안건','소집 공문 결재','소집 공고','회의자료','회의 결과·의사록','서명','의사록 공개']};
for (const kind of at)labelByKind[kind]=['기본정보','안건',...(kind==='REGULAR'?['감사보고서']:[]),'소집 공문 결재','소집 공고','총회 자료집','회의 결과·의사록','서명','의사록 공개','의결 후 할 일'];
const fixtureSetup=String.raw`
window.ErpWorkspaceTask={};window.ErpWorkspaceResume={register(){},checkpoint(){},navigate(href){window.fixture.navigation.push(href);}};
window.ErpRuntimeGuard={enforce:async()=>({ok:true,runtime:window.fixture.runtime})};
window.CoopDialog={confirm:async()=>true,alert:async()=>{}};
const popup=window.open.bind(window);window.open=(...args)=>{const win=popup(...args);if(win)win.print=()=>{win.__didPrint=true};return win;};
`;
const interceptScript=String.raw`
export const supabase={
  auth:{getSession:async()=>({data:{session:{user:window.fixture.user}}}),onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}}}},
  rpc:(name,args)=>{const p=Promise.resolve().then(()=>window.fixture.rpc(name,args)); p.abortSignal=()=>p;return p}
};
`;
const minutesService=String.raw`
export const MinutesService={
  getSession:async()=>({user:window.fixture.user}),isAdmin:async()=>true,
  getOfficials:async()=>[],getCompanyInfo:async()=>({data:{}}),createSignedUrl:async()=>({error:new Error('no fixture attachments')})
};
`;
const service=String.raw`
import {createMeetingDocumentEdits} from './meeting_document_edits.js';
const f=window.fixture;
const readDocs=(options={})=>{
  const section=options.section;
  f.reads.push(section);
  const material=section==='materials'||section==='full'||section==='notice-draft';
  const scenario=section==='materials'||section==='full'||section==='scenario';
  return {data:{agendas:options.includeAgendas===false?[]:f.agendas,documents:Object.values(f.docs).filter(x=>x.document_type==='MATERIALS'?material:scenario),
    pdfAttachments:material?f.pdfs:[],notHeld:null}};
};
const edits=createMeetingDocumentEdits((name,args)=>Promise.resolve().then(()=>f.rpc(name,args)));
export const MeetingPackageService={
  getRuntime:async()=>f.runtime, listPackages:async()=>({data:[f.package]}),listMeetingHistory:async()=>({data:[]}),
  getPackage:async(_id,options)=>{const result=readDocs(options);return {data:{...result.data,package:f.package,agendaLock:{locked:f.posted}}}},
  getPackageSections:async(_id,options)=>readDocs(options),
  getAgendaState:async()=>({data:{locked:f.posted}}),
  pendingPdfCleanups:()=>[],
  createPdfAttachmentSignedUrl:async path=>({data:{signedUrl:location.origin+path}}),
  listAuditChangeRequests:async()=>({data:[]}),
  updatePackage:async(_id,payload)=>({data:Object.assign(f.package,payload)}),
  saveAgendas:async(_id,rows)=>({data:(f.agendas=rows)}),
  documentEdits:edits,
  saveDocuments:async(_id,rows,owner)=>edits.save(owner,rows),
  saveDocument:async(_id,type,payload,owner)=>{ const r=await edits.save(owner,[{document_type:type,...payload}]);return {...r,data:r.data?.[0],documents:r.data};}
};
export const MEETING_PACKAGE_FILE_BUCKET='fixture';
`;
function initFixture({kind,posted=true}) {
  const meetingType=kind==='BOARD'?'BOARD':'GENERAL_ASSEMBLY';
  const packageRow={id,coop_id:coop,meeting_type:meetingType,assembly_kind:kind==='BOARD'?null:kind,
    title:'합성 회의 '+kind,meeting_number:1,meeting_date:'2027-01-02',start_time:'10:00',end_time:'11:00',
    location:'가상 회의실',status:'DRAFT',assembly_booklet_data:{},fiscal_year:2026};
  const setup={
    id,coop,user,posted,package:packageRow,runtime:{coop_id:coop,coop_name:'가상 조합',is_active:true,
      modules:{minutes:true},base_effective_permissions:['minutes.manage'],effective_permissions:['minutes.manage']},
    agendas:[{id:'33333333-3333-4333-8333-333333333333',agenda_kind:'DECISION',title:'가상 의안',sort_order:0}],
    docs:{},navigation:[],reads:[],writes:[],lease:{},printed:[],queries:[],pdfs:[],
    publication:null,publicationWrites:0,publicationRefreshes:0,previewRevision:0
  };
  return 'window.fixture='+JSON.stringify(setup)+';\n'+String.raw`
  const f=window.fixture;
  f.flowState=()=>({id:f.id,coopId:f.coop,title:f.package.title,date:f.package.meeting_date,start:f.package.start_time,location:f.package.location,
    status:f.package.status,regular:f.package.assembly_kind==='REGULAR',agendaReady:true,materialsSaved:!!f.docs.MATERIALS,
    materialsReady:f.package.status==='READY'&&!!f.docs.MATERIALS,documentPublished:f.posted,approvalId:f.posted?42:null,approvalStatus:f.posted?'완료':null});
  f.rpc=(name,args)=>{f.queries.push(name);switch(name){
    case 'meeting_guided_state':return {data:f.flowState()};
    case 'get_assembly_agenda_context':return {data:{}};
    case 'preview_board_meeting_materials':return {data:{title:f.docs.MATERIALS.title,content:f.docs.MATERIALS.content_html,
      files:f.pdfs,revision:String(f.previewRevision)}};
    case 'publish_board_meeting_materials':{
      if(args.p_preview_revision!==String(f.previewRevision))return {error:{code:'PT409'}};
      f.publicationWrites++;
      f.publication={minute_id:'59999999-9999-4999-8999-999999999999',published_at:'2026-12-04T00:00:00Z',editable:true};
      return {data:f.publication};
    }
    case 'unpublish_board_meeting_materials':f.publication={...f.publication,published_at:null};return {data:f.publication};
    case 'board_meeting_material_publication':return {data:f.publication};
    case 'manage_meeting_document_edit':{
      const {p_action:action,p_type:type,p_lease_key:key}=args;
      if(action==='acquire')f.lease[type]=key;
      if(action==='release'&&f.lease[type]===key)delete f.lease[type];
      return {data:{owned:f.lease[type]===key,expires_at:new Date(Date.now()+90000).toISOString(),revision:f.docs[type]?.revision||0}};
    }
    case 'save_meeting_documents_checked':return {data:{verified:true,documents:args.p_rows.map(({document_type:t,payload,lease_key:key})=>{
      if(f.lease[t]!==key)throw Error('invalid fixture edit lease');
      const row=f.docs[t]={id:t,document_type:t,...payload,revision:(f.docs[t]?.revision||0)+1};
      if(t==='MATERIALS'){f.previewRevision++;if(f.publication?.published_at)f.publicationRefreshes++;}
      f.writes.push(t);return {id:row.id,document_type:t,revision:row.revision};
    })}};
    default:throw Error('Unexpected fixture RPC: '+name);
  }};
  `;
}
function inlineScript(code){return '<script>'+code.replace(/<\/script/gi,'<\\/script')+'</script>';}
function openStage(kind,stage){
  const key=kind==='BOARD'?'boardFlow':'assemblyFlow';
  return origin+'/'+workspace+'?'+key+'='+id+'&stage='+stage;
}
async function routeFixture(context,kind,stage,preloadPdfs=false){
  await context.route('**/*', route=>{
    const url=new URL(route.request().url());
    assert.equal(url.origin,origin,'fixture must not call production or third-party endpoints');
    const path=url.pathname.slice(1);
    const js=path==='shared/supabase-client.js'?interceptScript:path===packService?service:path==='minutes/MinutesService.js'?minutesService:null;
    if(js)return route.fulfill({contentType:'text/javascript',body:js});
    if(path===workspace)return route.fulfill({contentType:'text/html',body:clean(workspace).replace('</body>',
      inlineScript(initFixture({kind,posted:['materials','scenario'].includes(stage)})+fixtureSetup+(preloadPdfs?`
        window.fixture.pdfs=[{id:'a1111111-1111-4111-8111-111111111111',title:'PDF 첫째',sort_order:0,
          insert_after_chapter_id:'board-materials',storage_path:'/fixture-prior.pdf'},
          {id:'a2222222-2222-4222-8222-222222222222',title:'PDF 둘째',sort_order:1,
          insert_after_chapter_id:'board-materials',storage_path:'/fixture-prior.pdf'}];
      `:''))
      +'<script src="/'+flow+'"></script><script src="/'+manual+'"></script><script type="module" src="/'+modulePath+'"></script></body>')});
    if(path==='rail.html')return route.fulfill({contentType:'text/html; charset=utf-8',body:'<div id="erpBoardFlowRail" hidden></div><script src="/'+flow+'"></script>'});
    if(!fs.existsSync(path))return route.fulfill({status:404,body:''});
    return route.fulfill({path,contentType:url.pathname.endsWith('.js')?'text/javascript':undefined});
  });
}
const expectNoOverflow=page=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
async function exerciseBoardPublication(context,width){
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto(openStage('BOARD','materials'));
  await page.locator('#boardMaterialTools summary').click();
  await page.locator('#generateAllButton').click();
  await page.locator('#previewBoardPublication').waitFor({state:'visible'});
  assert.equal(await page.locator('#documentEditor .board-pdf-annex').count(),2);
  assert.equal(await page.locator('#documentEditor [data-show-board-pdf]').count(),2);
  const positions=()=>page.locator('#documentEditor .board-pdf-annex').evaluateAll(rows=>rows.map(row=>row.querySelector('h1').textContent));
  const first='PDF 첫째',second='PDF 둘째';
  assert.deepEqual(await positions(),[first,second]);
  await page.getByRole('button',{name:first+' 아래로',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#documentEditor .board-pdf-annex h1')?.textContent==='PDF 둘째');
  assert.deepEqual(await positions(),[second,first]);
  await page.getByRole('button',{name:first+' 위로',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#documentEditor .board-pdf-annex h1')?.textContent==='PDF 첫째');
  const agenda=await page.evaluate(()=>fixture.agendas[0].id);
  await page.getByLabel(second+' 관련 안건').selectOption(agenda);
  await page.waitForFunction(agenda=>document.querySelector('#documentEditor .board-pdf-annex')?.dataset.boardAgendaId===agenda,agenda);
  assert.deepEqual(await positions(),[second,first]);
  await page.locator('#previewBoardPublication').click();
  assert.match(await page.locator('#toast').innerText(),/먼저 저장/);
  assert.equal(await page.locator('#boardPublicationPreview').isVisible(),false);
  await page.locator('#saveCurrentDocumentButton').click();
  await page.waitForFunction(()=>fixture.docs.MATERIALS.content_html.includes('data-board-agenda-id'));
  await page.locator('#previewBoardPublication').click();
  await page.locator('#boardPublicationPreview[open]').waitFor();
  assert.equal(await page.locator('#boardPublicationPreview .board-reader-file').count(),2);
  assert.match(await page.locator('#boardPublicationPreview .board-reader-file').first().innerText(),/PDF 둘째/);
  assert.equal(await page.evaluate(()=>fixture.publicationWrites),0);
  assert.ok(await expectNoOverflow(page));
  await page.locator('#closeBoardPublicationPreview').click();
  assert.equal(await page.evaluate(()=>fixture.publicationWrites),0);
  await page.locator('#previewBoardPublication').click();
  await page.locator('#boardPublicationPreview[open]').waitFor();
  await page.evaluate(()=>fixture.previewRevision++);
  await page.locator('#confirmBoardPublication').click();
  await page.locator('#previewBoardPublication').waitFor({state:'visible'});
  assert.match(await page.locator('#toast').innerText(),/다시 미리보기/);
  await page.locator('#previewBoardPublication').click();
  await page.locator('#confirmBoardPublication').click();
  await page.locator('#withdrawBoardPublication').waitFor({state:'visible'});
  assert.match(await page.locator('#boardPublicationStatus').innerText(),/임원진 열람 가능/);
  await page.locator('#documentTitle').fill('공개 자료 수정');
  await page.locator('#saveCurrentDocumentButton').click();
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('문서함 공개본도'));
  assert.deepEqual(await page.evaluate(()=>[fixture.publicationWrites,fixture.publicationRefreshes]),[1,1]);
  await page.locator('#withdrawBoardPublication').click();
  await page.locator('#previewBoardPublication').waitFor({state:'visible'});
  assert.match(await page.locator('#boardPublicationStatus').innerText(),/미공개/);
  assert.deepEqual(errors,[]);
  await page.close();console.log('PASS Chrome',width,'PDF 표시·관련 안건·위/아래, 미리보기 취소·버전 변경·공개·갱신·내리기');
}
async function exerciseRail(context,kind){
  const page=await context.newPage();
  await page.goto(origin+'/rail.html');
  const result=await page.evaluate(({kind,id,coop})=>{
    const f=window.ErpBoardFlow, meeting=kind==='BOARD'?'BOARD':'GENERAL_ASSEMBLY';
    const route=f.parse(f.url(id,'scenario',meeting));const status={id,coopId:coop,title:'합성 회의',status:'DRAFT',date:'2027-01-02',
      start:'10:00',location:'가상 회의실',regular:kind==='REGULAR',agendaReady:true,materialsReady:false};
    f.begin(route.href,coop);f.show(route,status);
    const rail=document.querySelector('#erpBoardFlowRail');
    const tabs=[...rail.querySelectorAll('[data-board-tab]:not([hidden])')];
    const result={labels:tabs.map(x=>x.textContent.replace(/^\d+\.\s*/,'')),selected:tabs.find(x=>x.getAttribute('aria-current')==='step')?.textContent,
      stage:f.nextStage(status,meeting),noAgenda:f.canVisit('approval',{...status,agendaReady:false}),approval:f.canVisit('approval',status),
      posted:f.nextStage({...status,approvalStatus:'완료',documentPublished:true},meeting)};
    const content=rail.firstElementChild, next=f.parse(f.url(id,'approval',meeting));f.begin(next.href,coop);f.show(next,status);
    result.kept=content===rail.firstElementChild;return result;
  },{kind,id,coop});
  assert.deepEqual(result.labels,labelByKind[kind]);
  assert.match(result.selected||'',/회의자료|총회 자료집/);
  assert.equal(result.stage,'approval');assert.equal(result.noAgenda,false);assert.equal(result.approval,true);assert.equal(result.posted,'materials');assert.equal(result.kept,true);
  await page.close();
}
async function exerciseDocuments(context,kind,stage){
  const page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const draftState=()=>{const event=new Event('beforeunload',{cancelable:true});dispatchEvent(event);return event.defaultPrevented;};
  await page.goto(openStage(kind,stage));
  await page.locator('#materialsTab').waitFor({state:'visible',timeout:5000});
  const docs=page.locator('.doc-tab:visible');
  assert.equal(await docs.count(),kind==='BOARD'?3:2);
  if(stage==='scenario')assert.equal(await page.locator('.doc-tab.active').getAttribute('data-document'),'SCENARIO');
  if(stage==='scenario'){await page.close();return;}
  if(kind==='BOARD')await page.locator('#boardMaterialTools summary').click();
  await page.locator('#generateAllButton').click();
  await page.waitForFunction(()=>!!window.fixture.docs.MATERIALS);
  await page.locator('#completeMaterialsButton').click();
  await page.waitForFunction(()=>window.fixture.package.status==='READY');
  assert.equal(await page.evaluate(()=>location.search.endsWith('stage=materials')&&window.fixture.navigation.length===0),true);
  const kinds=kind==='BOARD'?['scenarioTab','secretariatScenarioTab']:['scenarioTab'];
  for(const [i,tab] of kinds.entries()){
    const type=i?'SCENARIO_SECRETARIAT':'SCENARIO';
    await page.locator('#'+tab).click();
    assert.equal(await page.locator('#completeMaterialsButton').isVisible(),false);
    if(kind==='BOARD'&&!(await page.locator('#generateAllButton').isVisible()))await page.locator('#boardMaterialTools summary').click();
    await page.locator('#generateAllButton').click();
    await page.waitForFunction(type=>!!window.fixture.docs[type],type);
    const marker='가상 시나리오 보완 '+i;
    await page.locator('#documentTitle').fill(marker);
    assert.equal(await page.evaluate(draftState),true);
    await page.locator('#saveCurrentDocumentButton').click();
    await page.waitForFunction(({type,marker})=>window.fixture.docs[type].title===marker,{type,marker});
    assert.equal(await page.evaluate(draftState),false);
    const [popup]=await Promise.all([page.waitForEvent('popup'),page.locator('#printDocumentButton').click()]);
    assert.equal(await popup.title(),marker);
    await popup.waitForFunction(()=>window.__didPrint===true);
    await popup.close();
  }
  await page.locator('#materialsTab').click();
  if(await page.locator('#editDocumentButton').isVisible())await page.locator('#editDocumentButton').click();
  await page.locator('#documentTitle').fill('가상 자료 다시 저장');
  assert.equal(await page.evaluate(draftState),true);
  await page.locator('#saveCurrentDocumentButton').click();
  await page.waitForFunction(()=>window.fixture.docs.MATERIALS.title==='가상 자료 다시 저장');
  assert.equal(await page.evaluate(draftState),false);
  assert.equal(await expectNoOverflow(page),true,JSON.stringify(await page.evaluate(()=>
    [...document.querySelectorAll('body *')].filter(n=>n.getBoundingClientRect().right>innerWidth+1&&n.getBoundingClientRect().width>0)
      .slice(0,10).map(n=>[n.id,n.className,Math.round(n.getBoundingClientRect().right)]))));
  assert.deepEqual(errors,[]);
  await page.close();
}

const approval='erp/approval.html';
const guidePage='erp/erp_guide.html';
const guideAsset='erp/erp_guide.js';
const compiler='erp/approval_meeting_notice_v1_3_0.js';
const extract=(source,name,end)=>{const start=source.indexOf(name),stop=source.indexOf(end,start);assert.ok(start>=0&&stop>start,name);return source.slice(start,stop);};
async function exerciseApproval(context,kind){
  const app=read(approval);
  const js=extract(app,'let boardApprovalReadVersion=0;','\nfunction openAppDescPreview')
    +extract(app,'function approvalMeetingSubmitMode(','\nfunction syncApprovalSubmitControls');
  const page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await context.route(origin+'/'+approval+'?*',route=>{
    const setup=String.raw`
    const _supabase={rpc:async(name,args)=>{
      if(name==='get_my_erp_runtime')return {data:f.runtime};
      if(name.startsWith('get_meeting_call_notice_source'))return {data:{meeting:f.package,agendas:f.agendas,
        content_html:f.docs.MATERIALS?.content_html||'',notice_fingerprint:'b'.repeat(64),agenda_state:{fingerprint:'a'.repeat(64)}}};
      return f.rpc(name,args);
    },from:()=>{const query={select:()=>query,eq:()=>query,limit:async()=>({data:[]})};return query;}};
    const myAuthUserId=f.user.id,approvalFormReadInvalidated=false,activeApprovalTab='draft',approvalComposerInputRevision=0,approvalDraftComposerEpoch=0;
    const getApprovalScopedCoopId=()=>f.coop,getMeetingApprovalRoute=()=>ErpBoardFlow.parse(location.href),getCurrentDraftMainType=()=>'공문';
    const canImportApprovalMeeting=()=>true,canPerform=()=>true,hasMeaningfulApprovalDraftContentForReplacement=()=>!!f.keepDraft;
    const showConfirm=async()=>false, startApprovalDraftSources=()=>{},prepareApprovalDraftEntry=()=>{},syncApprovalSubmitControls=()=>{};
    const handleCategoryChange=()=>{},markApprovalTitleInputDirty=()=>{},syncApprovalDraftStatusText=()=>{},setApprovalEditorContent=value=>f.content=value;
    let approvalMeetingNoticeLink=null;const setApprovalMeetingNoticeLink=value=>approvalMeetingNoticeLink=value;
    window.ErpWorkflowAssets={load:async()=>{}};
    `;
    return route.fulfill({contentType:'text/html;charset=UTF-8',body:'<meta charset="utf-8"><div id="boardApprovalEntry" hidden><p id="boardApprovalStatus"></p><button id="boardApprovalAction"></button></div><input id="noticeSubject"><input id="noticeReceiver"><select id="appCategory"><option>공문</option></select>'
      +'<script src="/'+flow+'"></script><script src="/'+compiler+'"></script>'+inlineScript(initFixture({kind,posted:false})+setup+js+
        "window.getApprovalResult=()=>({mode:approvalMeetingSubmitMode(),link:approvalMeetingNoticeLink,content:f.content,writes:f.writes,package:f.package.status});void refreshBoardApprovalEntry();")});
  });
  const key=kind==='BOARD'?'boardFlow':'assemblyFlow';
  await page.goto(origin+'/'+approval+'?'+key+'='+id+'&stage=approval');
  try{await page.waitForFunction(()=>window.getApprovalResult?.().mode==='ready',null,{timeout:6000});}
  catch(e){throw new Error(await page.locator('#boardApprovalStatus').textContent()+' '+errors.join('; '),{cause:e});}
  const r=await page.evaluate(()=>window.getApprovalResult());
  assert.match(r.content,/가상 의안/);assert.equal(r.package,'DRAFT');
  assert.equal(r.link.fingerprint,(kind==='BOARD'?'b':'a').repeat(64));
  assert.deepEqual(r.writes,kind==='BOARD'?[]:['MATERIALS']);
  assert.deepEqual(errors,[]);
  await page.close();
}
async function exerciseGuides(context,chapter,modal){
  const page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const responseCount=[];
  await context.route('https://ifdqlwxgqgsvnawmhlfc.supabase.co/functions/v1/erp-guide-reader',route=>{
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':origin,
      'access-control-allow-methods':'POST','access-control-allow-headers':'authorization,apikey,content-type,x-erp-host'}});
    assert.equal(route.request().method(),'POST');
    const req=route.request().postDataJSON();
    responseCount.push(req);
    assert.deepEqual(req,{kind:'chapter',key:'ch7'});
    return route.fulfill({json:chapter,headers:{'access-control-allow-origin':origin}});
  });
  await context.route(origin+'/'+guidePage,route=>{
    const boot=String.raw`
    const actor={id:'fixture-guide-user'};
    const guideClient={auth:{getSession:async()=>({data:{session:{user:actor,access_token:'mock',expires_at:Date.now()/1000+900}}}),onAuthStateChange(){}}};
    window.supabase={createClient:()=>guideClient};
    window.ErpRuntimeGuard={requireUser:async()=>({ok:true,authUser:actor}),getRuntime:async()=>({coop_id:'fixture',is_active:true})};
    `;
    return route.fulfill({contentType:'text/html;charset=UTF-8',body:clean(guidePage).replace('</head>',
      inlineScript(boot)+'<script defer src="/erp/erp_guide_index.js"></script><script defer src="/'+guideAsset+'"></script></head>')});
  });
  await page.goto(origin+'/'+guidePage);
  await page.locator('#guideSearch').waitFor({state:'visible',timeout:5000});
  assert.deepEqual(responseCount,[]);
  await page.locator('#guideSearch').fill('실무자용');
  await page.locator('#guideMatches button').first().click();
  await page.locator('#ch7-4-button[aria-expanded=true]').waitFor();
  const body=await page.locator('#guideBody').innerText();
  assert.match(body,/3\. 소집 공문 결재 → 4\. 소집 공고 → 5\. 회의자료/);
  assert.match(body,/회의자료·총회 자료집 및 진행 시나리오/);
  assert.match(body,/실무자용 시나리오/);
  assert.doesNotMatch(body,/이사회는 회의자료 먼저/);
  assert.equal(await expectNoOverflow(page),true);
  await context.route(origin+'/manual-fixture',route=>{
    const boot='const data='+JSON.stringify(modal)+';window.ErpMeetingManual.mount({button:document.querySelector("button"),runtime:{coop_id:data.general.scope,is_active:true,modules:{minutes:true},base_effective_permissions:["minutes.manage"],effective_permissions:["minutes.manage"]},client:{rpc:async(name,args)=>({data:name==="erp_get_meeting_workflow_manual"?data.general:data.assembly[args.p_step.replace("2026-12-03.1:","")]})}});';
    return route.fulfill({contentType:'text/html;charset=UTF-8',body:'<button>회의 업무 가이드 열기</button><script src="/'+manual+'"></script>'+inlineScript(boot)});
  });
  await page.goto(origin+'/manual-fixture');
  await page.getByRole('button',{name:'회의 업무 가이드 열기'}).click();
  const select=page.getByRole('combobox',{name:'총회 실무 단계'});
  await select.waitFor({state:'visible'});
  assert.deepEqual(await select.locator('option').allTextContents().then(labels=>labels.slice(4,7)),
    ['5. 소집 공문 상신','6. 소집 공고 게시','7. 총회 자료집·진행 시나리오 완성']);
  await select.selectOption('6');
  await page.getByRole('heading',{name:'7. 총회 자료집·진행 시나리오 완성'}).waitFor();
  await page.getByRole('button',{name:'이사회 준비',exact:true}).click();
  await page.getByRole('heading',{name:/회의자료·진행 시나리오 보완/}).waitFor();
  assert.match(await page.locator('dialog').innerText(),/실무자용 시나리오/);
  assert.deepEqual(errors,[]);
  await page.close();
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    for(const width of [1280,390])for(const kind of ['BOARD',...at]){
      const c=await browser.newContext({viewport:{width,height:900}});
      await routeFixture(c,kind,'materials');
      await exerciseRail(c,kind);
      await exerciseDocuments(c,kind,'materials');
      await exerciseApproval(c,kind);
      if(kind==='BOARD'&&process.env.MEETING_GUIDE_FIXTURE){
        const fixture=JSON.parse(read(process.env.MEETING_GUIDE_FIXTURE));
        const {withMeetingChapter}=await import('../../supabase/functions/erp-guide-reader/meeting_chapter.mjs');
        await exerciseGuides(c,withMeetingChapter(fixture.chapters).ch7,fixture.modal);
      }
      await c.close();
      console.log('PASS Chrome',width,kind,'rail, materials create and save, status, scenarios, print HTML');
      if(kind==='BOARD'){
        const publication=await browser.newContext({viewport:{width,height:900}});
        await routeFixture(publication,kind,'materials',true);
        await exerciseBoardPublication(publication,width);
        await publication.close();
        const legacy=await browser.newContext({viewport:{width,height:900}});
        await routeFixture(legacy,kind,'scenario');
        await exerciseDocuments(legacy,kind,'scenario');
        await legacy.close();
      }
    }
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
