const { chromium }=require(process.env.PLAYWRIGHT_PACKAGE||'playwright');
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..');
const type={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'application/javascript','.jpg':'image/jpeg','.png':'image/png','.woff2':'font/woff2'};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 let f=path.resolve(root,'.'+url.pathname);
 if(!path.extname(f)&&fs.existsSync(f+'.html'))f+='.html';
 if(f.startsWith(root+'/')&&fs.existsSync(f)&&fs.statSync(f).isDirectory())f=path.join(f,'index.html');
 if(!f.startsWith(root+'/')||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);res.end();return;}
 res.setHeader('content-type',type[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res);
});
const tiny=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ioAAAAASUVORK5CYII=','base64');
const UID='41111111-a489-4399-b111-3f741529eabe';
const C=[{id:'a104cd79-0834-4ae7-8f30-7bd65446fdce',name:'가상해빛협동조합',number:'1034567000011',chair:'가상한이사장',address:'경기도 용인시 가상로 1'},
 {id:'b104cd79-0834-4ae7-8f30-7bd65446fdce',name:'가상바람협동조합',number:'2034567000011',chair:'가상두이사장',address:'경기도 화성시 가상로 2'}];
const wait=(page,condition,arg)=>page.waitForFunction(condition,arg);
const rootStatus=(co)=>({coop_id:co.id,coop_name:co.name,employee_role:'admin',is_active:true,runtime_profile:'standard',effective_permissions:['member.admin'],base_effective_permissions:['member.admin'],modules:{member_admin:true},initial_setup:{}});
function fixtures(co){
 const baseRow={coop_id:co.id,category:'executive',role:'이사',is_registered:true,status:'active',term_count:1,term_start_date:'2025-01-01',term_end_date:'2028-01-01'};
 return [{...baseRow,id:'one',name:co===C[0]?'한가람':'이가람'},{...baseRow,id:'two',name:'정나라'},{...baseRow,id:'three',name:'홍다솜',term_start_date:'2026-12-03'}];
}
async function prepare(chrome,dimensions,co,base){
 const cx=await chrome.newContext({viewport:dimensions,permissions:['clipboard-read','clipboard-write'],timezoneId:'Asia/Seoul',reducedMotion:'reduce'});
 const page=await cx.newPage(),media=[],images=[],errors=[],bad=[];let failNextMedia=0,delayOfficials=0;
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error'||m.type()==='warning')errors.push(m.text());});
 page.on('request',r=>{if(r.url().includes('/erp/assets/registry-guide/'))images.push(new URL(r.url()).pathname);});
 page.on('response',r=>{if(r.status()>=400)bad.push([r.status(),new URL(r.url()).pathname]);});
 const user={id:UID,email:'synthetic@example.invalid',app_metadata:{},user_metadata:{}},enc=s=>Buffer.from(JSON.stringify(s)).toString('base64url');
 const jwt=enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:UID,exp:Math.floor(Date.now()/1000)+7200,aud:'authenticated'})+'.synthetic';
 await page.addInitScript(s=>{
  if(location.protocol==='http:')localStorage.setItem('sb-ifdqlwxgqgsvnawmhlfc-auth-token',JSON.stringify(s));
 },{access_token:jwt,refresh_token:'synthetic',user,expires_at:Math.floor(Date.now()/1000)+7200,token_type:'bearer'});
 await page.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.origin===base)return route.continue();
  if(u.protocol==='blob:'||u.protocol==='data:')return route.continue();
  const headers={'access-control-allow-origin':base,'access-control-allow-headers':'*','access-control-allow-methods':'GET, POST, HEAD, OPTIONS','access-control-expose-headers':'content-range','content-type':'application/json'};
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
  if(u.hostname!=='ifdqlwxgqgsvnawmhlfc.supabase.co'){
   if(req.resourceType()==='font'||req.resourceType()==='stylesheet')return route.fulfill({status:200,body:''});
   return route.fulfill({status:200,headers,body:'{}'});
  }
  const part=u.pathname.split('/').at(-1);
  let data={},status=200;
  if(part==='erp-registry-guide-media'){
   const p=req.postDataJSON();assert.equal(p.coop,co.id);assert.match(req.headers().authorization,/^Bearer /);media.push(p.files);
   if(failNextMedia){const status=failNextMedia;failNextMedia=0;await route.fulfill({status,headers,body:'{}'});return;}
   data={files:Object.fromEntries(p.files.map(key=>{
    const file=path.basename(key),dir=process.env.RGV_PRIVATE_MEDIA_DIR,masked=process.env.RGV_MASKED_MEDIA_DIR;
    const dirFile=masked&&['s14.png','pdf1.png','pdf4.png'].includes(file)?masked:dir;
    return [key,(dirFile?fs.readFileSync(path.join(dirFile,file)):tiny).toString('base64')];
   }))};
  }else if(part==='get_my_erp_runtime')data=rootStatus(co);
  else if(part==='erp_get_bound_login_employee')data={id:'fixture-employee',emp_id:'employee-1',coop_id:co.id,employment_status:'active'};
  else if(part==='member_city_corporate_identity')data={coop_id:co.id,corporate_registration_number:co.number};
  else if(part==='get_member_capital_rules')data={unit:50000};
  else if(part==='ref_company_info')data=[['company_name',co.name],['company_address',co.address],['chairman_name',co.chair]].map(([key,value])=>({key,value,coop_id:co.id}));
  else if(part==='ref_members'){
   data=req.method()==='HEAD'?[]:[{id:'one',coop_id:co.id,amount:1000000,deposit_date:'2025-01-01'},{id:'two',coop_id:co.id,amount:50000,deposit_date:'2025-03-01'}];
  }else if(part==='coop_officials'){if(delayOfficials)await new Promise(r=>setTimeout(r,delayOfficials));data=fixtures(co);}
  else if(part==='site_documents')data=[{id:'doc',coop_id:co.id,title:'정관',content:'제2조(목적) 가상 발전사업을 운영한다.\n제3조(분류) 시험',is_current:true,is_active:true}];
  else if(u.pathname==='/auth/v1/user')data=user;
  else if(u.pathname.includes('/rest/v1/'))data=[];
  if(Array.isArray(data))headers['content-range']=data.length?'0-'+(data.length-1)+'/'+data.length:'*/0';
  if(req.method()==='HEAD')return route.fulfill({status,headers});
  await route.fulfill({status,headers,body:JSON.stringify(data)});
 });
 return {page,cx,media,images,errors,bad,setFailure(status){failNextMedia=status;},pauseOfficials(v){delayOfficials=v;}};
}

async function workflow(f,co,width){
 const {page:top,media,images}=f;
 await top.locator('iframe[src*="registry_guide"]').waitFor({state:'visible'});
 const page=await top.locator('iframe[src*="registry_guide"]').elementHandle().then(h=>h.contentFrame());
 await page.locator('#rgContent').waitFor({state:'visible'});
 await wait(page,()=>document.querySelector('#rgCauseOutput').textContent.includes('1,050,000원'));
 assert.equal(await page.locator('#rgStepRail button').count(),8);
 assert.equal(await page.locator('#rgStepCount').innerText(),'1 / 8 단계');
 assert.equal(media.length,0);
 assert.equal(await page.locator('[data-rg6-copy=name]').innerText(),co.name);
 assert.equal(await page.locator('[data-rg6-copy=number]').innerText(),co.number.slice(0,6)+'-'+co.number.slice(6));
 assert.ok(images.every(x=>!x.includes('resign-20261204')));
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth),false);
 await page.evaluate(()=>{window.sameNav=document.querySelector('#rgStepRail');window.sameNext=document.querySelector('#rgNext');});
 const to=n=>page.locator('[data-stage="'+n+'"]').click();
 await page.locator('#rgPayBefore').focus();
 await page.evaluate(()=>navigator.clipboard.writeText('1,000,000'));
 await top.keyboard.press(process.platform==='darwin'?'Meta+V':'Control+V');
 await to(3);
 await wait(page,()=>document.querySelector('[data-rg6-amount=registration]')?.textContent==='112,500원');
 await page.locator('#rgPayBefore').fill('1000000');
 assert.equal(await page.locator('#rgPayBefore').inputValue(),'1,000,000');
 assert.equal(await page.locator('[data-rg6-amount=registration]').innerText(),'112,500원');

 f.pauseOfficials(280);
 await page.locator('[data-topic=officers]').click();
 assert.equal(await page.locator('#rgCauseCopy').isDisabled(),true);
 await wait(page,()=>document.querySelectorAll('.rg6-chips input').length===3);
 f.pauseOfficials(0);
 assert.equal(await page.locator('.rg6-chips input:checked').count(),0);
 await page.locator('#rgDate-officers').fill('2026-12-03');
 await page.locator('.rg6-chips input').nth(0).check();
 assert.match(await page.locator('#rgCauseOutput').innerText(),/가람이 사임/);
 await page.locator('.rg6-chips input').nth(1).check();
 assert.match(await page.locator('#rgCauseOutput').innerText(),/정나라가 사임/);
 await page.locator('#rgCauseCopy').click();
 assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/정나라가 사임/);
 await page.getByLabel('후임 임원 취임도 같이 등기').check();
 assert.equal(await page.locator('#rgCauseCopy').isDisabled(),true);
 await page.locator('#rgSuccessor').selectOption('three');
 assert.match(await page.locator('#rgCauseOutput').innerText(),/같은 날 이사 홍다솜이 취임/);
 await page.getByLabel('후임 임원 취임도 같이 등기').uncheck();
 await page.locator('#rgPayTreatment').selectOption('standard');
 await to(3);
 assert.equal(await page.locator('[data-rg6-copy=tax]').innerText(),'40200');
 await to(4);
 const first=page.locator('[data-shot=f06]');
 assert.equal(await first.locator('.rg6-callout').count(),1);
 const shot=page.locator('[data-shot=s08]');await shot.scrollIntoViewIfNeeded();
 await wait(page,()=>document.querySelector('[data-shot=s08] img')?.getAttribute('src')?.startsWith('blob:'));
 assert.equal(await shot.locator('.rg6-callout').first().evaluate(n=>n.style.top),'53.8%');
 assert.equal(await shot.locator('.rg6-callout').first().evaluate(n=>n.style.height),'4.5%');
 const zoomBtn=shot.locator('button.rg6-zoom');
 await zoomBtn.click();
 const fit=await page.evaluate(()=>{
  const normal=document.querySelector('[data-shot=s08] .rg6-stage-image'),big=document.querySelector('dialog[open] .rg6-stage-image');
  return [normal,big].map(p=>{const q=p.getBoundingClientRect(),b=p.querySelector('.rg6-callout').getBoundingClientRect();return [(b.x-q.x)/q.width,(b.y-q.y)/q.height,b.width/q.width,b.height/q.height];});
 });
 for(let i=0;i<4;i++)assert.ok(Math.abs(fit[0][i]-fit[1][i])<0.005);
 await top.keyboard.press('Escape');
 await wait(page,()=>!document.querySelector('dialog.rg6-lightbox[open]')&&document.activeElement.closest('[data-shot=s08]'));
 await to(5);
 assert.equal(await page.locator('[data-shot=s21_empty]').count(),1);
 await page.locator('#rgChecklistProxy').selectOption('chair');
 assert.equal(await page.locator('[data-shot=s15], [data-shot=s24]').count(),0);
 await to(6);
 assert.match(await page.locator('#rgStageBody').innerText(),/신고에 마우스를 올린 뒤 등록분 옆 \+/);
 await to(7);assert.match(await page.locator('#rgStageBody').innerText(),/5~10분/);
 await to(8);
 const check=page.locator('.registry-checklist input').first();await check.check();
 assert.deepEqual(await page.locator('.rg6-shot').evaluateAll(a=>a.map(x=>x.dataset.shot)),['pdf1','s22','pdf4']);
 await to(7);await to(8);assert.equal(await check.isChecked(),true);
 assert.equal(await page.locator('#rgNext').isDisabled(),true);
 for(const type of ['chair','office','purpose','name','batch']){
  await page.locator('[data-topic="'+type+'"]').click();assert.equal(await page.locator('#rgStepRail button').count(),8);
  await to(2);assert.equal(await page.locator('#rgStepCount').innerText(),'2 / 8 단계');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth),false);
 }
 assert.equal(await page.evaluate(()=>window.sameNav===document.querySelector('#rgStepRail')&&window.sameNext===document.querySelector('#rgNext')),true);
 assert.equal(f.errors.length,0,f.errors.join('\n'));
 assert.equal(f.bad.length,0,JSON.stringify(f.bad));
 console.log('PASS '+co.name+' '+width+' px: v6, clipboard, live values, amounts, 8 stages, images, lightbox/refocus, checklist, no overflow');
}
async function recovery(f,width){
 const top=f.page;
 await top.locator('iframe[src*="registry_guide"]').waitFor({state:'visible'});
 const page=await top.locator('iframe[src*="registry_guide"]').elementHandle().then(h=>h.contentFrame());
 await page.locator('#rgContent').waitFor({state:'visible'});
 await page.evaluate(()=>{window.recoveryNav=document.querySelector('#rgStepRail');window.recoveryNext=document.querySelector('#rgNext');});
 await page.locator('[data-topic=officers]').click();
 await wait(page,()=>document.querySelectorAll('.rg6-chips input').length===3);
 f.setFailure(503);
 await page.locator('[data-stage="2"]').click();
 const failed=page.locator('.rg6-shot-fail:visible').first();
 await failed.waitFor({state:'visible'});
 const shot=await failed.locator('..').getAttribute('data-shot');
 const figure=page.locator('[data-shot="'+shot+'"]');
 await failed.getByRole('button',{name:'다시 시도'}).click();
 await figure.locator('img[src^="blob:"]').waitFor({state:'visible'});
 assert.equal(await page.evaluate(()=>window.recoveryNav===document.querySelector('#rgStepRail')&&window.recoveryNext===document.querySelector('#rgNext')),true);
 f.setFailure(403);
 await page.locator('[data-stage="5"]').click();
 await page.evaluate(()=>document.querySelector('[data-shot="s15"]')?.scrollIntoView());
 await page.locator('#rgContent').waitFor({state:'hidden'});
 assert.equal(await page.locator('#rgStageBody img[src^="blob:"]').count(),0);
 assert.equal(await page.locator('#rgCauseOutput').textContent(),'');
 assert.ok(f.bad.some(([n])=>n===503)&&f.bad.some(([n])=>n===403));
 console.log('PASS '+width+' px: protected media failure/retry, stable nav, permission loss clears visible assets and draft');
}

(async()=>{
 await new Promise(res=>server.listen(0,'127.0.0.1',res));
 const base='http://127.0.0.1:'+server.address().port;
 const br=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const width of [1280,390])for(const co of C){
   const f=await prepare(br,{width,height:900},co,base);
   try { await f.page.goto(base+'/erp/registry_guide.html');await workflow(f,co,width); }
   catch(e){console.error('fixture state',f.page.url(),await f.page.locator('#erpWorkspaceError p').textContent().catch(()=>''),'errors',f.errors,'requests',f.bad);throw e;}
   finally{await f.cx.close();}
  }
  for(const width of [1280,390]){
   const f=await prepare(br,{width,height:900},C[0],base);
   try {await f.page.goto(base+'/erp/workspace?view=%2Ferp%2Fregistry_guide.html');await recovery(f,width);}
   finally {await f.cx.close();}
  }
 } finally{await br.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
