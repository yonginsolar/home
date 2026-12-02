// Load real deployed HTML/scripts with their SRI. A separate browser context
// intercepts every Supabase request while exercising the signed-in UI, so no
// actual account, personal record or signature is created or changed.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {chromium}=require(process.env.COOPCO_PLAYWRIGHT||'playwright');
const hub='https://coopco.kr', api='https://ifdqlwxgqgsvnawmhlfc.supabase.co';
const userId='11000000-0000-4000-a000-000000000001', coopId='22000000-0000-4000-a000-000000000002';
const kstDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
const documentId='33000000-0000-4000-a000-000000000003', owner={id:userId,email:'synthetic@example.invalid'};
const sri=b=>createHash('sha384').update(b).digest('base64');
const bytes=file=>readFileSync(file);
async function checkAssets(){
  for(const [url,file] of [['/','coopco/index.html'],['/external-upload','coopco/external_upload.html']]){
    const r=await fetch(hub+url);
    assert.equal(r.status,200);
    assert.match(r.headers.get('cache-control'),/no-store/);
    const html=await r.text();
    assert.equal(sri(html),sri(bytes(file)),url);
    assert.doesNotMatch(html,/<body[^>]+data-external-coops="enabled"|외부 조합/);
    for(const [,path,expected] of html.matchAll(/(?:href|src)="([^"]+)" integrity="sha384-([^"]+)"/g)){
      const asset=await fetch(new URL(path,hub));
      assert.equal(asset.status,200,path);
      assert.equal(sri(Buffer.from(await asset.arrayBuffer())),expected,path);
    }
  }
}
async function synthetic(context,withSignature){
  const items=new Map();let revision=0;
  await context.addInitScript(({owner})=>{
    if(location.origin!=='https://coopco.kr')return;
    const expires_at=Math.floor(Date.now()/1000)+3600;
    const jwt=[{alg:'HS256',typ:'JWT'},{sub:owner.id,exp:expires_at,role:'authenticated'}]
      .map(x=>btoa(JSON.stringify(x)).replace(/=/g,'')).join('.')+'.synthetic';
    localStorage.setItem('coopco-member-auth-v1',JSON.stringify({
      user:owner,expires_at,expires_in:3600,token_type:'bearer',access_token:jwt,refresh_token:'synthetic',
    }));
  },{owner});
  await context.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url());
    if(u.origin===hub)return route.continue();
    if(u.origin!==api)return route.abort('blockedbyclient');
    const headers={'access-control-allow-origin':hub,
      'access-control-allow-headers':req.headers()['access-control-request-headers']||'authorization,apikey,content-type,x-client-info,x-public-host',
      'access-control-allow-methods':'GET, POST, OPTIONS','content-type':'application/json','cache-control':'no-store'};
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
    const send=value=>route.fulfill({status:200,headers,body:JSON.stringify(value)});
    if(u.pathname==='/auth/v1/user')return send(owner);
    assert.match(u.pathname,/^\/rest\/v1\/rpc\//);
    const f=u.pathname.split('/').at(-1),a=req.postDataJSON()||{};
    const coop={coop_id:coopId,display_name:'합성 조합',portal_origin:'https://hcrec.kr',capital_amount:100000,shares:1,points:54321,
      dividend_history:[{fiscal_year:2024,net_amount:1500,capital_dividend_gross:800,usage_dividend_gross:900}],
      schedule:[],notices:[]};
    if(f==='coopco_discover_my_coops')return send([{...coop,consent_status:'active'}]);
    if(f==='coopco_list_partner_coops')return send([]);
    if(f==='coopco_get_my_dashboard'||f==='coopco_get_annual_report')return send([coop]);
    if(f==='coopco_get_promo_opt_in')return send({opt_in:false});
    if(f==='coopco_list_my_pending_signatures')return send(withSignature?[{id:documentId,title:'합성 서명 문서',...coop}]:[]);
    if(f==='coopco_list_my_personal_records'){
      assert.equal(a.p_expected_user_id,userId);return send([...items.values()]);
    }
    if(f==='coopco_save_my_personal_record_v2'){
      assert.equal(a.p_expected_user_id,userId);
      assert.equal(a.p_updated_at,items.get(a.p_id)?.updated_at||null);
      assert.equal(Object.hasOwn(a,'p_as_of_date'),false);
      const current=items.get(a.p_id);
      const row={id:a.p_id,coop_name:a.p_coop_name,capital_amount:a.p_capital_amount,joined_on:a.p_joined_on,
        as_of_date:current?.capital_amount===a.p_capital_amount?current.as_of_date:kstDay,
        dividends:a.p_dividends,created_at:current?.created_at||new Date().toISOString(),
        updated_at:new Date(1800000000000+revision++).toISOString()};
      items.set(row.id,row);return send(row);
    }
    if(f==='coopco_delete_my_personal_record'){
      assert.equal(a.p_expected_user_id,userId);
      assert.equal(a.p_updated_at,items.get(a.p_id)?.updated_at);
      items.delete(a.p_id);return send(true);
    }
    if(f.startsWith('coopco_get_')&&f.includes('promo'))return send({opt_in:false});
    throw new Error('Unexpected or disallowed endpoint '+f);
  });
}
async function test(browser,width){
  const anon=await browser.newContext({viewport:{width,height:880},serviceWorkers:'block'});
  try{
    const p=await anon.newPage(),errors=[];
    p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    await p.goto(hub);await p.locator('#login').waitFor();
    assert.equal(await p.locator('#dashboard').isVisible(),false);
    assert.equal(await p.locator('#my-signatures').isVisible(),false);
    assert.deepEqual(errors,[]);
  }finally{await anon.close();}
  const ctx=await browser.newContext({viewport:{width,height:880},serviceWorkers:'block'});
  try{
    await synthetic(ctx,width===1280);
    const p=await ctx.newPage(),errors=[];
    p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    await p.goto(hub);await p.locator('#dashboard').waitFor();
    await p.getByText('등록한 출자 기록이 없습니다.').waitFor();
    if(width===1280){
      await p.locator('#my-signatures').click();
      await p.getByText('합성 서명 문서').waitFor();
      await p.locator('#signature-dialog button').click();
    }else assert.equal(await p.locator('#my-signatures').isVisible(),false);
    assert.doesNotMatch(await p.locator('#dashboard').innerText(),/서명 대기|합성 서명 문서/);
    await p.locator('#personal-add').click();
    assert.equal(await p.locator('#personal-as-of').count(),0);
    await p.locator('#personal-name').fill('합성 조합');
    await p.locator('#personal-amount').fill('12,345');
    await p.locator('#personal-dividend-add').click();
    await p.getByLabel('귀속연도').fill('2025');
    await p.getByLabel('받은 금액 (원)').fill('2,500');
    await p.locator('#personal-save').click();
    const amount=p.locator('#capital-metric .value');
    await p.waitForFunction(()=>document.querySelector('#capital-metric .value').textContent==='112,345원');
    const accordion=p.locator('#personal-list .personal-dividend-history');
    assert.equal(await accordion.locator('summary').innerText(),'총배당 2,500원');
    assert.equal(await accordion.getByText('2025년 귀속 · 2,500원').isVisible(),false);
    await accordion.locator('summary').click();
    await p.getByText('2025년 귀속 · 2,500원').waitFor();
    await p.locator('#activity-tabs [data-tab=history]').click();
    assert.match(await p.locator('#activity').innerText(),/2025년 귀속 · 본인 입력/);
    assert.match(await p.locator('#activity').innerText(),/출자배당 800원 · 이용고배당 900원 \(세전\)/);
    assert.doesNotMatch(await p.locator('#activity').innerText(),/54,321/);
    assert.match(await p.locator('#capital-metric').innerText(),/중복될 수/);
    await p.getByRole('button',{name:'합성 조합 수정'}).click();
    await p.getByText('출자금 기준일 '+kstDay).waitFor();
    await p.locator('#personal-amount').fill('20000');
    await p.locator('#personal-save').click();
    await p.waitForFunction(()=>document.querySelector('#capital-metric .value').textContent==='120,000원');
    await p.getByRole('button',{name:'합성 조합 삭제'}).click();
    await p.locator('#personal-delete-confirm').click();
    await p.getByText('출자 기록을 삭제했습니다.').waitFor();
    assert.equal(await amount.innerText(),'100,000원');
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
    assert.deepEqual(errors,[]);
  }finally{await ctx.close();}
  console.log(width+': live assets, anonymous gate, synthetic add/edit/delete, totals and signature display passed');
}
(async()=>{
  await checkAssets();
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{for(const w of [1280,390])await test(browser,w);}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
