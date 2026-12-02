const assert=require('node:assert/strict');
const { readFileSync }=require('node:fs');
const { createHash }=require('node:crypto');
const { chromium }=require(process.env.COOPCO_PLAYWRIGHT||'playwright');
const XLSX=require('../../shared/vendor/xlsx-0.20.3.full.min.js');
const hub='https://coopco.kr', coop='cccccccc-0000-4000-a000-000000000001';
const actor='bbbbbbbb-0000-4000-a000-000000000001', batch='dddddddd-0000-4000-a000-000000000001';
const preview='eeeeeeee-0000-4000-a000-000000000001', pending='11111111-0000-4000-a000-000000000001';
const key='coopco-member-auth-v1',code='0123456789abcdef01234567';
const digest=(algo,b,enc='base64')=>createHash(algo).update(b).digest(enc);
const settle=async (locator,check)=>{for(let i=0;i<100;i++){
  try{const v=await locator.textContent({timeout:300});if(check(v))return v;}catch{}
  await new Promise(r=>setTimeout(r,40));
}throw new Error('expected screen state missing: '+locator.toString());};
const sdk=`
  globalThis.supabase={createClient(_u,_k,options){
   const session=()=>JSON.parse(localStorage.getItem(options.auth.storageKey)||'null');
   return {rpc:async(name,args)=>{
     const r=await fetch('/test-rpc/'+name,{method:'POST',body:JSON.stringify(args||{})});
     const j=await r.json();return r.ok?{data:j,error:null}:{error:j};},
     auth:{getSession:async()=>({data:{session:session()},error:null}),
       onAuthStateChange(cb){queueMicrotask(()=>cb('INITIAL_SESSION',session()));
          addEventListener('test-session',()=>cb('SIGNED_OUT',session()));
          return {data:{subscription:{unsubscribe(){}}}};},
       signOut:async()=>{localStorage.removeItem(options.auth.storageKey);return {error:null};}}};
  }};`;
const file=p=>readFileSync('.'+p);
let checks=0;
function SRI(){
  const verify=(path,sri)=>{assert.equal('sha384-'+digest('sha384',file(path)),sri);checks++;};
  for(const path of ['/coopco/index.html','/coopco/external_upload.html']){
    for(const [,p,h] of file(path).toString().matchAll(/(?:href|src)="(\/[^"?]+)[^"]*" integrity="([^"]+)"/g))verify(p,h);
  }
  for(const [,p,h] of file('/coopco/external_upload.js').toString().matchAll(/'(\/[^'?]+)[^']*':'(sha384-[^']+)'/g))verify(p,h);
  const app=file('/coopco/coopco_app.js').toString();
  verify('/coopco/external_member.js',app.match(/s\.integrity='(sha384-[^']+)'/)[1]);
  verify('/erp/number_input.js',app.match(/s\.src='\/erp\/number_input\.js[^']*';\s+s\.integrity='(sha384-[^']+)'/)[1]);
}
function workbook(rows,{name='fixture.xlsx',compression=true}={}){
  const b=XLSX.utils.book_new();XLSX.utils.book_append_sheet(b,XLSX.utils.aoa_to_sheet(rows),'합성');
  return {name,mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer:Buffer.from(XLSX.write(b,{bookType:'xlsx',type:'buffer',compression}))};
}
const summaryRows=[
  ['이름','휴대전화번호','출자금','최근 배당','배당 귀속연도','발전량','발전량 집계연도'],
  ['가상정상',1090000002,'1,010원','7',2025,'1.75',2026],
  ['가상삭제','+82-10-9000-0009',8129],
  ['가상자료','010-9000-0010',8880],
  ['가상이름','010-9000-0003',5555],
  ['가상번호','010-9000-0004',6666],
  ['가상공용','010-9000-0005',4444],
  ...Array.from({length:50},(_,i)=>['검색미등록'+i,'010-7777-'+String(i).padStart(4,'0'),777771+i]),
  ['누락','','99'],
];
const ledgerRows=[
  ['이름','휴대전화번호','거래일','거래 구분','거래 금액','기초 출자금','배당 귀속연도','발전량 집계연도'],
  ['가상정상','01090000002','2026-11-28','증좌',200,''],
  ['가상정상','01090000002','2026-11-28','증좌',200,''],
  ['가상정상','01090000002','2026-11-29','감좌',30,''],
];
const fundingRows=[
  ['이름','휴대폰번호','펀드명','잔여원금','연이율(%)','만기일'],
  ['가상정상',1090000002,'같은 가상 펀드','300,000','3.50','2030-01-01'],
  ['가상정상','010-9000-0002','같은 가상 펀드','100000','4.50','2030-01-01'],
];
const dataFor=(p,row,amount)=>[
  {coop_id:'live-fixture',display_name:'기존 합성 조합',capital_amount:1000+(p.p_include_family?50:0)+(p.p_include_organization?100:0),estimated_kwh:10,portal_origin:'https://hcrec.kr'},
  ...(row?[{coop_id:coop,display_name:'가상 외부 조합',as_of_date:'2026-11-30',source_type:'external_excel',capital_amount:amount,
  shares:null,dividend_amount:p.p_fiscal_year===2025?350:null,estimated_kwh:p.p_fiscal_year===2025?null:2,
  ledger_items:[{tx_date:'2026-11-29',category:'출자',amount:100}]}]:[])];
async function mount(context,{admin=false,enable=true,signed=true}={}){
  const captures=[],assets=[],consoleErrors=[];
  let verified=false,confirmed=false,rejected=false,commits=0,rolled=false;
  if(signed)await context.addInitScript(({key,actor})=>localStorage.setItem(key,JSON.stringify({access_token:'synthetic',user:{id:actor}})),{key,actor});
  await context.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url());
    const send=(body,status=200,headers={})=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body),headers});
    if(u.origin!==hub){
      if(!u.pathname.includes('/coopco-external-upload/'))return route.abort('blockedbyclient');
      const h={'access-control-allow-origin':hub,'access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'POST, OPTIONS'};
      if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:h});
      const act=u.pathname.split('/').at(-1),p=req.postDataJSON();captures.push([act,p]);
      assert.equal(p.external_coop_id,coop);
      if(act==='history')return send({ok:true,batches:commits&&!rolled?[{id:batch,status:'active',as_of_date:'2026-11-30',matched_count:2,
        partial_requested_count:2,uploaded_by:actor,created_at:'2026-11-30T05:00:00Z',can_rollback:true}]:[]},200,h);
      if(act==='preview'){
        assert.ok(p.rows.every(r=>Object.keys(r).sort().join()==='name_sha256,phone_sha256,row_index'));
        return send({ok:true,preview_id:preview,base_batch_id:null,missing_existing_count:0,
          rows:p.rows.map(r=>({row_index:r.row_index,status:({2:'exact',3:'exact',4:'exact',5:'partial_name_only',6:'partial_phone_only',
            7:'shared_phone_conflict'})[r.row_index]||'unmatched',...(r.row_index<=6?{opaque_match_token:String(r.row_index).repeat(64)}:{})}))},200,h);
      }
      if(act==='commit'){
        commits++;
        return send({ok:true,batch_id:batch,confirmation_codes:p.partial_requests.map(r=>({row_index:r.row_index,code}))},200,h);
      }
      if(act==='rollback'){rolled=true;return send({ok:true,batch_id:batch},200,h);}
      throw new Error('unexpected endpoint');
    }
    if(u.pathname.startsWith('/test-rpc/')){
      const name=u.pathname.split('/').at(-1),p=req.postDataJSON();captures.push([name,p]);
      if(name==='coopco_list_admin_external_coops')return send(admin?[{id:coop,name:'가상 외부 조합',coop_legal_type:'social'}]:[]);
      if(name==='coopco_get_my_dashboard'||name==='coopco_get_annual_report')return send(dataFor(p,false,0));
      if(name==='coopco_get_my_external_snapshots')return send(dataFor(p,true,confirmed?4321:3333).slice(1));
      if(name==='coopco_discover_my_coops')return send([{coop_id:'live-fixture',display_name:'기존 합성 조합',consent_status:'active'}]);
      if(name==='coopco_get_phone_verification_status')return send({phone_otp_enabled:true,external_enabled:true,verified:true,phone_last4:'0002'});
      if(name==='coopco_discover_external_coops')return send([{id:coop,name:'가상 외부 조합',consent_active:true}]);
      if(name==='coopco_list_pending_external_confirmations')return send(confirmed||rejected?[]:[{
        id:pending,coop_name:'확인용 가상 조합',code_verified:verified,locked:false,
        ...(verified?{as_of_date:'2026-11-30',amounts:{capital_amount:4321,latest_dividend_amount:93,estimated_kwh:94}}:{})}]);
      if(name==='coopco_verify_external_confirmation_code'){verified=p.p_code===code;return send({ok:verified});}
      if(name==='coopco_respond_external_confirmation'){
        if(p.p_accept&&!verified)return send({code:'COOPCO_CONFIRMATION_CODE_REQUIRED'},403);
        confirmed=p.p_accept;rejected=!p.p_accept;return send({ok:true});
      }
      if(name.includes('promo'))return send({opt_in:false});
      return send([]);
    }
    assets.push(u.pathname);
    if(u.pathname.includes('supabase-js-'))return route.fulfill({contentType:'text/javascript',body:sdk});
    if(['/', '/external-upload'].includes(u.pathname)){
      const path=u.pathname==='/'?'/coopco/index.html':'/coopco/external_upload.html';
      let body=file(path).toString().replace(/(src="[^"]*supabase-js[^"]*")[^>]*>/,'$1>');
      if(enable&&u.pathname==='/')body=body.replace('<body>','<body data-external-coops="enabled">');
      return route.fulfill({contentType:'text/html',body});
    }
    if(u.pathname==='/coopco/sw.js')return route.fulfill({contentType:'text/javascript',body:file(u.pathname),headers:{'service-worker-allowed':'/'}});
    try{return await route.fulfill({contentType:u.pathname.endsWith('.css')?'text/css':'text/javascript',body:file(u.pathname)});}
    catch{return route.fulfill({status:404});}
  });
  const page=await context.newPage();
  page.on('pageerror',e=>consoleErrors.push(e.message));page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text());});
  return {page,captures,assets,consoleErrors};
}
const noOverflow=async p=>assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
async function upload(browser,width){
  const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
  try{
    const f=await mount(context,{admin:true});const {page:p}=f;
    await p.goto(hub+'/external-upload');await p.locator('#ext-admin').waitFor();
    assert.ok(!f.assets.some(x=>x.includes('xlsx-')));
    await noOverflow(p);
    for(const mode of ['summary','ledger','funding']){
      const download=p.waitForEvent('download');await p.locator('#ext-template-'+mode).click();
      assert.match((await download).suggestedFilename(),/\.xlsx$/);
    }
    await p.locator('#ext-file').setInputFiles(workbook(summaryRows));await p.locator('#ext-mapping').waitFor();
    await p.locator('#ext-preview').click();
    await settle(p.locator('#ext-counts'),t=>t.includes('미매칭·빈 값 51건'));
    assert.ok(!(await p.locator('#ext-results').innerText()).includes('검색미등록'));
    assert.ok((await p.locator('#ext-counts').innerText()).includes('공용 번호 복수 후보 1건'));
    const matched=p.locator('#ext-results .ext-review-row');
    await matched.nth(0).getByRole('button',{name:'수정',exact:true}).click();
    const amount=p.locator('#ext-edit [data-field=capital_amount]');
    await amount.fill('1,234');await p.getByRole('button',{name:'수정 저장'}).click();
    await settle(matched.nth(0),t=>t.includes('1,234원'));
    await matched.nth(0).getByRole('button',{name:'수정',exact:true}).click();
    await amount.fill('1234');await p.getByRole('button',{name:'수정 저장'}).click();
    await settle(matched.nth(0),t=>t.includes('1,234원'));
    await matched.nth(1).getByRole('button',{name:'삭제',exact:true}).click();
    await matched.nth(2).locator('input').check();await matched.nth(3).locator('input').check();
    await p.locator('#ext-commit').click();await p.locator('#ext-confirm').getByRole('button',{name:'확인',exact:true}).click();
    await p.locator('#ext-codes').waitFor();await noOverflow(p);
    const payload=f.captures.find(r=>r[0]==='commit')[1], lookup=f.captures.find(r=>r[0]==='preview')[1];
    assert.equal(lookup.rows[0].phone_sha256,digest('sha256','01090000002','hex'));
    assert.equal(lookup.rows[1].phone_sha256,digest('sha256','01090000009','hex'));
    assert.equal(lookup.rows.length,56);
    assert.equal(payload.exact_items.length,2);assert.equal(payload.exact_items[0].capital_amount,'1234');
    assert.equal(payload.partial_requests.length,2);
    assert.ok(!/8129|검색미등록|0107777|777771|가상삭제/.test(JSON.stringify(payload)));
    await p.getByRole('button',{name:'직전 스냅샷으로 되돌리기'}).click();
    await p.locator('#ext-confirm').getByRole('button',{name:'확인',exact:true}).click();
    await settle(p.locator('#ext-status'),t=>t.includes('되돌렸습니다.'));
    await p.locator('#ext-mode').selectOption('ledger');await p.locator('#ext-scope').selectOption('partial');
    await p.locator('#ext-file').setInputFiles(workbook(ledgerRows));await p.locator('#ext-mapping').waitFor();await p.locator('#ext-preview').click();
    await settle(p.locator('#ext-results'),t=>t.includes('중복 입금 의심')&&t.includes('기초 출자금'));
    assert.ok(await p.locator('#ext-commit').isDisabled());
    await p.locator('#ext-results').getByRole('button',{name:'수정',exact:true}).click();
    await p.locator('#ext-edit [data-field=opening_capital_amount]').fill('1,000');
    await p.locator('.tx-row').nth(2).locator('[data-field=amount]').fill('-30');
    await p.locator('.tx-row').nth(1).getByRole('button',{name:'이 거래 삭제'}).click();
    await p.getByRole('button',{name:'수정 저장'}).click();
    await settle(p.locator('#ext-results'),t=>t.includes('1,170원'));
    await p.locator('#ext-results input').check();
    await p.locator('#ext-commit').click();await p.locator('#ext-confirm').getByRole('button',{name:'확인',exact:true}).click();
    await settle(p.locator('#ext-status'),t=>t.includes('확정건을 반영했습니다.'));
    const ledger=f.captures.filter(r=>r[0]==='commit').at(-1)[1];
    assert.equal(ledger.exact_items[0].opening_capital_amount,'1000');assert.equal(ledger.exact_items[0].ledger_items.length,2);
    await p.locator('#ext-mode').selectOption('funding');
    await p.locator('#ext-file').setInputFiles(workbook(fundingRows));
    await p.locator('#ext-mapping').waitFor();await p.locator('#ext-preview').click();
    await settle(p.locator('#ext-results'),t=>t.includes('300,000원')&&t.includes('100,000원'));
    await p.locator('#ext-results input').check();
    await p.locator('#ext-commit').click();await p.locator('#ext-confirm').getByRole('button',{name:'확인',exact:true}).click();
    await settle(p.locator('#ext-status'),t=>t.includes('확정건을 반영했습니다.'));
    const fd=f.captures.filter(r=>r[0]==='commit').at(-1)[1],fp=f.captures.filter(r=>r[0]==='preview').at(-1)[1];
    assert.equal(fp.upload_mode,'funding');
    assert.equal(fp.rows.length,1);
    assert.equal(fd.upload_mode,'funding');
    assert.equal(fd.exact_items[0].funding_items.length,2);
    assert.equal(fd.exact_items[0].funding_items[0].cumulative_interest_net,null);
    assert.equal(fd.exact_items[0].funding_items[1].fiscal_year_interest_net,null);
    assert.ok(!('capital_amount' in fd.exact_items[0]));
    // Mock an OLE/encrypted workbook (password protected Excel uses an OLE container instead of ZIP).
    await p.locator('#ext-file').setInputFiles({name:'encrypted.xlsx',mimeType:'application/octet-stream',
      buffer:Buffer.concat([Buffer.from('d0cf11e0a1b11ae1','hex'),Buffer.alloc(128)])});
    await settle(p.locator('#ext-status'),t=>t.includes('암호화'));
    await p.locator('#ext-mode').selectOption('summary');
    await p.locator('#ext-file').setInputFiles(workbook([summaryRows[0],summaryRows[1],summaryRows[1]]));
    await p.locator('#ext-mapping').waitFor();await p.locator('#ext-preview').click();
    await settle(p.locator('#ext-status'),t=>t.includes('중복 행'));
    assert.equal(f.consoleErrors.length,0,f.consoleErrors.join('\n'));
  } finally {await context.close();}
}
async function member(browser,width,enable,signed=true){
  const context=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block'});
  try{
    const f=await mount(context,{enable,signed});const {page:p}=f;
    await p.goto(hub+'/');
    await p.locator(signed?'#metrics h2':'#login h1').first().waitFor();
    await noOverflow(p);
    assert.ok(!f.assets.some(x=>x.includes('external_upload.js')||x.includes('xlsx-')));
    if(!enable){
      assert.ok(!f.assets.includes('/coopco/external_member.js'));
      assert.ok(!f.captures.some(x=>x[0].includes('external')));
      if(signed){await p.locator('#manage').click();await settle(p.locator('#external-settings'),t=>t.includes('준비 중'));}
    }else{
      const box=p.locator('#external-pending');
      await settle(box,t=>t.includes('확인용 가상 조합'));await box.waitFor();
      assert.equal(await box.getByRole('button',{name:'본인 자료 맞음'}).count(),0);
      assert.ok(!/4,321|배당|발전량|93원|94 kWh/.test(await box.innerText()));
      await box.locator('input').fill('ffffffffffffffffffffffff');await box.getByRole('button',{name:'코드 확인'}).click();
      await settle(box,t=>t.includes('코드가 일치하지 않거나'));
      await box.locator('input').fill(code);await box.getByRole('button',{name:'코드 확인'}).click();
      await box.getByRole('button',{name:'본인 자료 맞음'}).waitFor();
      await settle(box,t=>t.includes('4,321원'));
      await box.getByRole('button',{name:'본인 자료 맞음'}).click();
      await settle(p.locator('#metrics'),t=>t.includes('5,321원'));
      await p.locator('#family').check();await settle(p.locator('#metrics'),t=>t.includes('5,371원'));
      await p.locator('#organization').check();await settle(p.locator('#metrics'),t=>t.includes('5,471원'));
      await p.locator('#report-open').click();await p.locator('#report-year').fill('2025');await p.locator('#report-form button').click();
      await settle(p.locator('#report-content'),t=>t.includes('350원'));
      await p.locator('#report-year').fill('2026');await p.locator('#report-form button').click();
      await settle(p.locator('#report-content'),t=>t.includes('2026년')&&!t.includes('350원'));
      await p.locator('#report form[method=dialog] button').click();
      await settle(p.locator('#coops'),t=>t.includes('엑셀 · 2026-11-30 기준')&&t.includes('미기재'));
      await noOverflow(p);
      await p.locator('#manage').click();
      await settle(p.locator('#external-settings'),t=>t.includes('인증된 휴대전화')&&t.includes('조회할 조합 저장'));
      await p.evaluate(k=>{localStorage.removeItem(k);dispatchEvent(new Event('test-session'));},key);
      await p.locator('#login').waitFor();
      assert.equal(await p.locator('#external-settings').innerText(),'');
    }
    assert.equal(f.consoleErrors.length,0,f.consoleErrors.join('\n'));
  }finally{await context.close();}
}
(async()=>{
  SRI();const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    for(const w of [1280,390]){
      await upload(browser,w);await member(browser,w,true);await member(browser,w,false);await member(browser,w,false,false);
      const c=await browser.newContext({viewport:{width:w,height:700}});
      const f=await mount(c,{signed:true});await f.page.goto(hub+'/external-upload');
      await settle(f.page.locator('#ext-status'),t=>t.includes('관리할 수 있는 조합이 없습니다.'));
      assert.ok(!(await f.page.locator('#ext-admin').isVisible()));assert.ok(!f.assets.some(x=>x.includes('xlsx-')));
      await c.close();
      console.log(w+': upload modes, edit/remove, member code gate, reports, scopes, isolated admin and dark launch passed');
    }
    console.log(checks+' static and lazy SRI checks passed');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
