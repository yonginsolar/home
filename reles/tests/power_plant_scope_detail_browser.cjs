'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto'),cp=require('node:child_process'),path=require('node:path');
const {chromium}=require(process.env.ERP_PLAYWRIGHT||'playwright');
const base='https://plant-scope-test.invalid',vendor='https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/';
const assets=Object.fromEntries(['css/bootstrap.min.css','js/bootstrap.bundle.min.js'].map(f=>[vendor+f,cp.execFileSync('curl',['-fsSL','--max-time','15',vendor+f])]));
const get=file=>fs.readFileSync(file,'utf8');
const digest=f=>'sha384-'+crypto.createHash('sha384').update(fs.readFileSync(f)).digest('base64');
const filenames=cp.execFileSync('git',['diff','--name-only','2f71698'],{encoding:'utf8'}).trim().split('\n');
let pins=0;
for(const file of filenames.filter(f=>f.endsWith('.html'))){
 const h=get(file);
 for(const [tag] of h.matchAll(/<(?:script|link)\b[^>]*>/g)){
  const u=tag.match(/\b(?:src|href)="([^"]+)"/)?.[1],s=tag.match(/\bintegrity="([^"]+)"/)?.[1];
  if(!u||!s||/^https?:|^\/\//.test(u))continue;
  const p=u.split('?')[0],filePath=p.startsWith('/')?p.slice(1):path.join(path.dirname(file),p);
  if(digest(filePath)!==s)assert.ok(!filenames.includes(filePath)&&cp.execFileSync('git',['show','2f71698:'+file],{encoding:'utf8',maxBuffer:8<<20}).includes(tag),file+' '+u);
  else pins++;
 }
}
assert.equal(get('erp/coop_power_plants.js').match(/s\.src='\/erp\/coop_plant_history\.js[^']*';s\.integrity='([^']*)'/)[1],digest('erp/coop_plant_history.js'));
const landing=get('erp/index.html'), nav=get('erp/workspace_nav_v1_9_1.js'), platform=get('erp/platform_admin.html');
assert.doesNotMatch(landing,/location\.href\s*=\s*'power_monitor_admin\.html'/);
assert.doesNotMatch(nav,/'btnPowerMonitorAdmin'[^\n]*'power_monitor_admin\.html'/);
assert.match(landing,/location\.href = 'coop_power_plants\.html'/);
assert.match(nav,/if \(coopPlant\?\.allowed === true\)[\s\S]+?'coop_power_plants\.html'/);
assert.match(platform,/href="\/erp\/power_monitor_admin\.html\?from=platform"/);
assert.doesNotMatch(get('index.html'),/plant\.area|p\.area|site\.area|coop_power_plant_ops/);
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR70AAAAASUVORK5CYII=','base64');
async function run(browser,width){
 const page=await browser.newPage({viewport:{width,height:900}}),errors=[],bad=[],external=[],loaded=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 page.on('response',r=>{if(r.status()>=400)bad.push(r.status()+' '+r.url());else loaded.push(new URL(r.url()).pathname);});
 await page.route('**/*',r=>{
  const url=r.request().url(),u=new URL(url);
  if(assets[url])return r.fulfill({body:assets[url],contentType:u.pathname.endsWith('.css')?'text/css':'application/javascript',headers:{'Access-Control-Allow-Origin':'*'}});
  if(u.origin!==base){external.push(url);return r.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*'}});}
  if(u.pathname==='/test')return r.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0"><iframe id="t" style="width:100%;height:100vh;border:0" src="/erp/coop_power_plants.html"></iframe></body>'});
  if(u.pathname==='/fixture.png'||u.pathname.startsWith('/storage/v1/object/sign/plant-work-private/'))
    return r.fulfill({contentType:'image/png',body:png});
  const file='.'+u.pathname;
  if(!fs.existsSync(file)||!fs.statSync(file).isFile())return r.fulfill({status:204});
  return r.fulfill({path:file,contentType:u.pathname.endsWith('.js')?'application/javascript':u.pathname.endsWith('.css')?'text/css':u.pathname.endsWith('.html')?'text/html; charset=utf-8':undefined});
 });
 await page.addInitScript(({base})=>{
  if(location.origin!==base||window.parent===window)return;
  const coop='11111111-1111-4111-8111-111111111111',a='aa000000-0000-4000-8000-000000000001',b='aa000000-0000-4000-8000-000000000002';
  const actor='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', meter='da000000-0000-4000-8000-000000000001';
  const rows=[{id:a,name:'가상 발전소 A',status:'운영중',capacity:1200,progress:100,image_fit:'contain',image_focus:'right top',image_url:base+'/fixture.png',project_type:'direct',display_order:0,
   summary:{action_needed:1,incidents:1,open_count:1,inspection_days:6,next_inspection:'2026-12-10',lease_expiring:true,annual_cost:10000},
   revision:'r1',monitor_id:meter,monitor_public:true,monitor_active:true},
   {id:b,name:'가상 발전소 B',status:'준비중',capacity:0,progress:40,project_type:'direct',display_order:1,revision:'r2',summary:{}}];
  const meters=[{id:meter,site_id:a,linked:true,name:'가상 수집기',completed:true,is_active:true,current_kw:12,fetched_at:new Date().toISOString(),data_state:'live'}];
  let ops={area:'100㎡',landlord_name:'가상 임대기관'}, opsRevision='ops1', history=[],callback=null;
  window.trace=[];window.fakeSignOut=()=>callback('SIGNED_OUT',null);
  const ret=data=>({data,error:null});
  const api={supabaseUrl:base,
   auth:{getUser:async()=>ret({user:{id:actor}}),onAuthStateChange:f=>{callback=f;},getSession:async()=>ret({session:null})},
   rpc:async (name,args={})=>{
    trace.push([name,args]);if(name==='coop_power_plants'){
      const {p_action:k,p_payload:payload={}}=args;
      if(k==='access')return ret({allowed:true,coop_id:coop});
      if(k==='list')return ret({coop_id:coop,plants:rows,monitor:meters,dashboard_id:'dash',dashboard_public:{visible:false,url:null}});
      if(k==='read'){
        const row=rows.find(r=>r.id===payload.id);
        if(payload.public_only)return ret({...row});
        return ret({...row,ops:payload.id===a?ops:{},ops_revision:payload.id===a?opsRevision:null});
      }
      if(k==='save_ops'){ops={...payload.ops};opsRevision+='x';return ret({id:a,changed:true,ops_revision:opsRevision,summary:rows[0].summary});}
      if(k==='save'){Object.assign(rows[0],payload,{revision:'r1a'});return ret({id:a,changed:true,revision:'r1a'});}
      if(k==='visibility'){meters[0].completed=payload.visible;return ret({visible:payload.visible});}
    }
    if(name==='plant_work_admin'){
      const {p_action:k,p_data:p}=args;
      if(k==='list')return ret({rows:history.filter(r=>(!p.query||r.title.includes(p.query))&&(!p.kind||r.kind===p.kind)),summary:rows[0].summary});
      if(k==='get')return ret({record:history.find(r=>r.id===p.id),summary:rows[0].summary});
      if(k==='save'){
        history=[{...p,revision:p.revision+1,outage_minutes:200},...history.filter(x=>x.id!==p.id)];
        return ret({outcome:'saved',id:p.id,revision:p.revision+1,summary:rows[0].summary});
      }
    }
    return ret([]);
   },
   storage:{from:bucket=>({
     async upload(filePath,file,options){trace.push(['upload',{bucket,filePath,mime:file.type,options}]);return ret({path:filePath});},
     async createSignedUrl(filePath,seconds){trace.push(['sign',{bucket,filePath,seconds}]);return ret({signedUrl:base+'/storage/v1/object/sign/plant-work-private/'+filePath});}
   })}
  };
  const expose=(k,v)=>Object.defineProperty(window,k,{configurable:true,get:()=>v,set:()=>{}});
  expose('supabase',{createClient:()=>api});
  expose('ErpRuntimeGuard',{getRuntime:async()=>({coop_id:coop,runtime_profile:'site_member',is_active:true,effective_permissions:['site.admin']})});
  expose('ErpWorkspaceResume',{register:()=>{},checkpoint:n=>trace.push(['checkpoint',n.id||n.tagName])});
 },{base});
 const f=page.frameLocator('#t'), btn=(name)=>f.getByRole('button',{name,exact:true}),tab=(name)=>f.getByRole('tab',{name,exact:true});
 try{
  await page.goto(base+'/test');
  const frame=page.frames().find(x=>x.url().includes('coop_power_plants'));
  const entries=()=>frame.evaluate(()=>trace);
  const dirty=()=>frame.evaluate(()=>!dispatchEvent(new Event('beforeunload',{cancelable:true})));
  await f.locator('[data-plant-row]').first().waitFor();
  assert.equal(await f.locator('[data-plant-row]').count(),2);
  assert.equal(await f.locator('#scopeSelect').count(),0);
  await btn('조치·만료 확인 필요').click();
  assert.equal(await f.locator('[data-plant-row]').count(),1);assert(await f.getByText('조치 필요 1건',{exact:true}).isVisible());
  await btn('⚡ 모니터링 · 공개 설정').click();
  assert(await f.getByText('홈페이지 공개 모니터',{exact:true}).isVisible());
  await btn('☀️ 발전소 목록').click();
  assert.equal(await dirty(),false);assert.equal(loaded.includes('/erp/coop_plant_history.js'),false);
  await btn('상세 · 관리').click();
  await f.locator('#plantName').waitFor();
  await f.locator('#plantProject').selectOption('participation');
  assert.equal(await f.locator('#coopParticipationFields :is(input,select)').count(),5);
  await f.locator('#plantProject').selectOption('direct');
  await f.locator('#coopParticipationFields').waitFor({state:'hidden'});
  const headline=f.locator('#coopPlantFormHeading'), title=await headline.innerText();
  const r=await headline.boundingBox();
  assert.equal((await entries()).filter(([n,p])=>n==='coop_power_plants'&&p.p_action==='read'&&!p.p_payload.public_only).length,0);
  await tab('운영 · 설비 제원').click();
  const memo=f.getByLabel('내부 운영 메모');await memo.fill('가상 내부 메모');
  await f.getByLabel('한전 고객번호',{exact:true}).fill('가상-001');
  assert.equal(await dirty(),true);
  await f.locator('#coopPlantOpsSave').click();
  await f.getByText('운영 정보를 저장했습니다.',{exact:true}).waitFor();
  assert.equal(await dirty(),false);assert.equal(await headline.innerText(),title);
  assert.deepEqual(await headline.boundingBox(),r);
  assert.equal(loaded.includes('/erp/coop_plant_history.js'),false);
  await tab('점검 · 작업 · 장애 이력').click();
  await btn('이력 추가').click();
  assert.equal(await f.locator('dialog[open]').count(),1);
  const entry=f.locator('.plant-work-entry');
  await entry.getByLabel('작업 종류').selectOption('incident');
  await entry.getByRole('radio',{name:'인버터',exact:true}).check();
  await entry.getByRole('radio',{name:'조치 필요',exact:true}).check();
  await entry.getByLabel('발전 중단 시작 (한국 시간)').fill('2026-12-03T09:00');
  await entry.getByLabel('발전 중단 종료 (한국 시간)').fill('2026-12-03T12:20');
  assert.match(await entry.locator('output').innerText(),/3시간 20분/);
  await entry.getByLabel('제목',{exact:true}).fill('가상 장애');
  await entry.getByLabel('작업 내용',{exact:true}).fill('가상 점검 내용');
  const cost=entry.getByLabel('비용(원)',{exact:true});
  await cost.fill('1000');assert.equal(await cost.inputValue(),'1,000');
  await entry.getByRole('button',{name:'취소',exact:true}).click();
  const confirm=f.locator('dialog.coop-dialog[open]');
  await confirm.getByRole('button',{name:'취소',exact:true}).click();
  assert.equal(await entry.getByLabel('제목',{exact:true}).inputValue(),'가상 장애');
  await entry.getByRole('button',{name:'취소',exact:true}).click();
  await confirm.getByRole('button',{name:'확인',exact:true}).click();
  await entry.waitFor({state:'hidden'});assert.equal(await dirty(),false);
  await btn('이력 추가').click();
  await entry.getByLabel('작업 종류').selectOption('incident');await entry.getByLabel('제목',{exact:true}).fill('가상 장애 저장');
  await entry.getByLabel('작업 내용',{exact:true}).fill('가상 작업');await cost.fill('1,000');
  assert.equal(await cost.inputValue(),'1,000');
  await entry.getByLabel('사진·문서 첨부').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:png});
  await entry.getByRole('button',{name:'저장',exact:true}).click();await entry.waitFor({state:'hidden'});
  const events=await entries(), request=events.find(([n,p])=>n==='plant_work_admin'&&p.p_action==='save')[1];
  assert.equal(request.p_data.cost,'1000');assert.match(request.p_data.files[0].path,/\/[0-9a-f-]+\.png$/);
  assert.equal(events.find(([n])=>n==='upload')[1].bucket,'plant-work-private');
  await f.locator('.plant-work-thumb').waitFor();
  assert.equal(await dirty(),false);
  await f.getByRole('searchbox',{name:'작업 이력 검색'}).fill('가상 장애');
  await f.getByLabel('모든 유형',{exact:true}).selectOption('incident');
  assert.equal(await dirty(),false);
  await btn('확인·수정').click();
  await entry.getByLabel('제목',{exact:true}).fill('가상 장애 수정');
  await entry.getByRole('button',{name:'저장',exact:true}).click();await entry.waitFor({state:'hidden'});
  await f.getByText('가상 장애 수정',{exact:true}).waitFor();
  await tab('홈페이지 · 공개 정보').click();
  assert.deepEqual(await headline.boundingBox(),r);
  await f.locator('#coopPlantSave').click();
  await f.locator('#coopPlantFormDialog').waitFor({state:'hidden'});
  assert.equal(await dirty(),false);
  const widths=await frame.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);
  assert.equal(widths[0],widths[1]);assert.deepEqual(errors,[]);assert.deepEqual(bad,[]);assert.ok(!external.some(u=>u.includes('supabase.co')));
  console.log(width+': 3 detail tabs, deferred private reads, no second editor dialog, attachments, KR outage calculation, cost, filtering and workspace draft checks passed');
 }finally{await page.close();}
}
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true});try{await Promise.all([1280,390].map(w=>run(b,w)));}finally{await b.close();}console.log('Local script/style integrity matches:',pins);})().catch(e=>{console.error(e);process.exitCode=1;});
