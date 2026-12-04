// Real Chromium uses the unmodified HTML, SRI tags and JS. The parent records
// a synthetic verified identity, and all API/network responses stay in fixture.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.COOPCO_PLAYWRIGHT||'playwright');
const origin='https://synthetic-governance.invalid';
const coop='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',user={id:'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa',email:'fixture@example.invalid'};
const id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',fid='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const cfg={user,coop,role:'manager',id,fid,runtime:{coop_id:coop,is_active:true,
  effective_permissions:['minutes.manage','site.admin','signature.manage'],modules:{documents:true,minutes:true,signature:true}}};
const boot=`
 window.fixture=${JSON.stringify(cfg)};
 try{Object.assign(window.fixture,JSON.parse(sessionStorage.getItem('board_fixture')||'{}'));}catch(_){}
 window.fixtureCalls=[];
`;
const scoped=`
 <meta name="viewport" content="width=device-width, initial-scale=1">
 <style>body{margin:0}iframe{border:0;width:100%;height:580px}</style>
 <div id="erpGovernanceTabsRail"></div>
 <link rel="stylesheet" href="/shared/governance_tabs_v1.css"><script src="/shared/governance_tabs_v1.js"></script>
 <script>
 ${boot}
 const scope={session:{user:fixture.user},runtime:fixture.runtime,userId:fixture.user.id,coopId:fixture.coop,isCurrent:()=>true,goBack:()=>{}};
 window.ErpWorkspaceShell={authorizeDocumentBox:async()=>scope,authorizeSignatureBox:async()=>scope,shouldSuppressGovernanceTabs:()=>true};
 window.CoopGovernanceTabs.createBar(document.querySelector('#erpGovernanceTabsRail'),{
   page:'box',runtime:fixture.runtime,caps:window.CoopGovernanceTabs.access(fixture.runtime),client:{rpc:async()=>({data:{}})},
   go:()=>true,ruleAction:()=>true,backfillAction:()=>true
 });
 </script>
`;
const gateway=String.raw`
const f=window.fixture,call=(name)=>window.fixtureCalls.push(name),visible=()=>['manager','executive'].includes(f.role)&&!f.unpublished;
const pdf={id:f.fid,title:'합성 규정 PDF',original_filename:'합성 규정.pdf',size:12};
const row={id:f.id,coop_id:f.coop,title:'합성 이사회 자료',published_at:'2026-12-04T00:00:00Z',created_at:'2026-12-04T00:00:00Z',
  doc_type:'BOARD_MATERIAL',status:'CLOSED',visibility:'EXECUTIVES',requires_sign:false,
  file_urls:JSON.stringify(['board-pdf/'+f.fid]),content:'<article class="board-one-paper"><h1>회의 개요</h1>'+
  '<p>가상 사업 안건</p></article><section class="board-text-annex"><h1>규정 별첨 본문</h1></section>'+
  '<section class="board-pdf-annex" data-board-pdf-id="'+f.fid+'"><header class="board-annex-heading"><span>제1호 안건</span></header></section>'+
  '<iframe src="https://untrusted.invalid"></iframe><img src="https://untrusted.invalid/pixel" onerror="window.bad=true">'};
const old={id:'11111111-2222-4333-8444-555555555555',title:'기존 공개 공문',created_at:'2026-11-12',published_at:'2026-11-12',
  visibility:'PUBLIC',doc_type:'NOTICE',status:'CLOSED'};
const response=(data,error=null)=>Promise.resolve({data,error});
export const supabase={
 auth:{getSession:()=>response({session:f.role==='anon'?null:{user:f.user}}),
   onAuthStateChange(cb){window.fixtureAuth=cb;return {data:{subscription:{unsubscribe(){}}}}}},
 rpc:(name,args)=>{call(name);
   if(name==='get_visible_coop_id'||name==='get_my_coop_id')return response(f.coop);
   if(name==='can_read_board_materials')return response(['manager','executive'].includes(f.role));
   if(name==='get_board_meeting_material_files')return visible()?response([pdf]):response(null,{code:'42501'});
   if(name==='external_director_claim')return response([]);
   if(name==='get_my_erp_runtime')return response(f.runtime);
   return response([]);
 },
 from(table){
  let cols='',filters={},single=false;
  const q={select(v){cols=v;return q;},eq(k,v){filters[k]=v;return q;},is(){return q;},not(){return q;},ilike(){return q;},
    in(k,values){filters[k]=values;return q;},update(){return q;},
    order(){return q;},limit(){return q;},abortSignal(){return q;},maybeSingle(){single=true;return q;},single(){single=true;return q;},
    then(resolve,reject){
      call(table);
      let list=[];
      if(table==='minutes')list=(visible()?[row,old]:[old]).filter(m=>
        (!filters.id||filters.id===m.id)&&(!filters.status||(Array.isArray(filters.status)?filters.status.includes(m.status):m.status===filters.status))&&
        (!filters.requires_sign||m.requires_sign===filters.requires_sign));
      if(table==='coop_members')list=[{id:f.user.id,member_id:'SYNTHETIC',role:f.role==='manager'?'admin':'member',status:'active'}];
      if(table==='coop_officials'&&['delegate','executive'].includes(f.role))list=[{id:1,category:f.role,role:'이사',status:'active'}];
      return response(single?(list[0]||null):list).then(resolve,reject);
    }};
  return q;
 },
 functions:{invoke(name,{body}){call(name);if(!visible()||name!=='erp-board-material-pdf'||body.minute_id!==f.id||body.attachment_id!==f.fid)
   return response(null,{message:'forbidden'});
   return response(new Blob(['%PDF-1.4 fixture'],{type:'application/pdf'}));}}
};
`;
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json'};
function fixtureRoute(context){
 return context.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin!==origin)throw Error('Unexpected external request: '+u.origin);
   const rel=u.pathname.slice(1);
   if(rel==='fixture.html')return route.fulfill({contentType:mime['.html'],body:'<!doctype html>'+scoped+
     '<iframe id="box" src="/minutes/minutes_view.html?erpWorkspace=documents"></iframe>'+
     '<iframe id="sign" src="/minutes/minutes_sign.html?erpWorkspace=signature"></iframe>'});
   if(rel==='shared/supabase-client.js')return route.fulfill({contentType:mime['.js'],body:gateway});
   assert.ok(fs.existsSync(rel),rel);
   const ext=path.extname(rel);
   if(rel==='minutes/minutes_view.html'||rel==='minutes/minutes_sign.html'){
     const source=fs.readFileSync(rel,'utf8').replace('<head>','<head><script>'+boot+'</script>');
     return route.fulfill({contentType:mime[ext],body:source});
   }
   return route.fulfill({contentType:mime[ext],path:rel});
 });
}
const direct=origin+'/minutes/minutes_view.html?erpWorkspace=documents&minuteId='+id+'#board-material';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const width of [1280,390]){
   const c=await browser.newContext({viewport:{width,height:920},acceptDownloads:true});
   const page=await c.newPage(),errors=[];
   await fixtureRoute(c);
   page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
   await page.goto(origin+'/fixture.html');
   for(const summary of [page.locator('summary').filter({hasText:'새 문서 등록'}),page.locator('summary').filter({hasText:'관리 도구'})]){
     await summary.click();
     const geometry=await summary.evaluate(el=>{
       const list=el.nextElementSibling,box=list.getBoundingClientRect(),children=[...list.children].filter(x=>!x.hidden);
       return {width:document.documentElement.scrollWidth,along:getComputedStyle(list).flexDirection,
         count:children.length,fit:box.right<=innerWidth&&children.every(x=>{
           const r=x.getBoundingClientRect();return r.left>=box.left&&r.right<=box.right;
         })};
     });
     assert.equal(geometry.width,width);assert.equal(geometry.along,'column');
     assert.ok(geometry.count>=3&&geometry.fit,JSON.stringify(geometry));
   }
   const box=await page.locator('#box').elementHandle().then(h=>h.contentFrame()),sign=await page.locator('#sign').elementHandle().then(h=>h.contentFrame());
   assert.equal(await box.evaluate(()=>window.__ERP_DOCUMENT_BOX_BOOT__),true);
   assert.equal(await sign.evaluate(()=>window.__ERP_SIGNATURE_BOX_BOOT__),true);
   await box.getByRole('button',{name:/총회·회의자료/}).click();
   await box.getByRole('button',{name:/합성 이사회 자료/}).click();
   await box.locator('.board-reader-file').waitFor();
   assert.match(await box.locator('#detail-content').innerText(),/회의 개요[\s\S]*규정 별첨 본문[\s\S]*제1호 안건/);
   assert.equal(await box.locator('#detail-content iframe,#detail-content img').count(),0);
   assert.equal(await box.getByText('관리·편집').count(),0);
   const [download]=await Promise.all([page.waitForEvent('download'),box.getByRole('button',{name:/합성 규정 PDF.*다운로드/}).click()]);
   assert.equal(download.suggestedFilename(),'합성 규정.pdf');
   assert.doesNotMatch(await sign.locator('#list-panel').innerText(),/접근 권한을 확인하지 못|합성 이사회 자료/);
   await page.close();
   for(const role of ['executive','delegate','anon','unpublished']){
     const reader=await c.newPage();
     await reader.addInitScript(role=>sessionStorage.setItem('board_fixture',JSON.stringify({
       role:role==='unpublished'?'executive':role,unpublished:role==='unpublished'
     })),role);
     reader.on('pageerror',e=>errors.push(e.message));
     await reader.goto(direct);
     if(role==='executive'){
       await reader.locator('.board-reader-file').waitFor();
       assert.equal(await reader.locator('[data-document-type=BOARD_MATERIAL]').count(),1);
     }else{
       await reader.getByText('이 문서는 이사·감사 등 임원진만 열람할 수 있습니다.').waitFor();
       assert.equal(await reader.locator('.board-reader-file').count(),0);
     }
     assert.equal(await reader.evaluate(()=>document.documentElement.scrollWidth),width);
     await reader.close();
   }
   assert.deepEqual(errors,[]);
   await c.close();console.log('PASS',width,'boot SRI·문서함/전자서명함·드롭다운·임원 직접 링크·비공개 차단·PDF 내려받기');
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
