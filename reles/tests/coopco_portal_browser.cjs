const { chromium } = require(process.env.COOPCO_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');

const hub='https://coopco.kr', hs='https://hcrec.kr', yg='https://www.yonginsolar.kr';
const kstDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
const actor='synthetic-a', other='synthetic-b';
const session=id=>({access_token:'synthetic-'+id,refresh_token:'synthetic-refresh',user:{id}});
const hostedKey='coopco-member-auth-v1', localKey='sb-ifdqlwxgqgsvnawmhlfc-auth-token';
const coopId='10000000-0000-0000-0000-000000000001', doc='51000000-0000-0000-0000-000000000001';
const fixtureSdk=String.raw`
globalThis.supabase = { createClient(_url,_key,options={}) {
  const a=options.auth||{}, key=a.storageKey||'sb-ifdqlwxgqgsvnawmhlfc-auth-token';
  const storage=a.storage||localStorage;
  const get=()=>JSON.parse(storage.getItem(key)||'null');
  return { rpc: async (name,args)=>{
    const r=await fetch('/test-rpc/'+name,{method:'POST',body:JSON.stringify(args||{})});
    const value=await r.json();return r.ok?{data:value,error:null}:{error:value};
  }, auth: {
    getSession: async()=>({data:{session:get()},error:null}),
    setSession: async tokens=>{
      const id=tokens.access_token.slice(10), user={id};
      storage.setItem(key,JSON.stringify({...tokens,user}));
      return {data:{user},error:null};
    },
    onAuthStateChange:cb=>{
      const changed=()=>cb('SIGNED_IN',get());addEventListener('test-account-change',changed);
      return {data:{subscription:{unsubscribe(){removeEventListener('test-account-change',changed);}}}};
    },
    signOut:async()=>{storage.removeItem(key);return {error:null};}
  }};
}};
`;
const file=f=>readFileSync(f);
const json=(route,value,status=200,headers={})=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(value),headers});
const code='C'.repeat(43), hash=s=>createHash('sha256').update(s).digest('base64url');
const path=url=>new URL(url).pathname;
const html=(f)=>file(f).toString().replace(/(src="[^"]*supabase-js[^"]*")[^>]*>/,'$1>');
for(const f of ['coopco/index.html','coopco/connect.html','coopco/external_upload.html']) {
  for(const m of file(f).toString().matchAll(/(?:href|src)="(\/[^"?]+)[^"]*" integrity="sha384-([^"]+)"/g))
    assert.equal(createHash('sha384').update(file('.'+m[1])).digest('base64'),m[2],m[1]);
}
function install(context, options) {
  let issued=null, opted=false;
  const records=new Map();
  let docState=!options.noSignatures;
  options.setSignatureState=value=>{docState=value;};
  return context.route('**/*', async route=>{
    const req=route.request(), u=new URL(req.url());
    if(u.origin==='https://ifdqlwxgqgsvnawmhlfc.supabase.co'&&u.pathname.includes('coopco-session-handoff/')){
      const origin=(await req.allHeaders()).origin, hdr={'Access-Control-Allow-Origin':origin||hub,
        'Access-Control-Allow-Headers':'content-type, apikey, authorization','Access-Control-Allow-Methods':'POST, OPTIONS'};
      if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:hdr});
      const data=req.postDataJSON(), authorization=req.headers().authorization;
      assert.equal(u.search,'');
      if(u.pathname.endsWith('/issue')){
        assert.equal(authorization,'Bearer synthetic-'+actor);
        assert.equal(data.source_origin,origin);
        issued=data;
        return json(route,{ok:true,code},200,hdr);
      }
      assert.equal(data.target_origin,origin);
      assert.equal(data.code,code);
      assert.equal(hash(data.code_verifier),issued.code_challenge);
      assert.equal(data.state,issued.state);
      if(options.duringExchange)await options.duringExchange();
      if(authorization&&authorization!=='Bearer synthetic-'+actor)return json(route,{ok:false},403,hdr);
      if(authorization)return json(route,{ok:true,user_id:actor,retained:true},200,hdr);
      return json(route,{ok:true,user_id:actor,session:session(actor)},200,hdr);
    }
    if(![hub,hs,yg].includes(u.origin))return route.abort('blockedbyclient');
    if(u.pathname.startsWith('/test-rpc/')){
      const name=u.pathname.split('/').at(-1), args=req.postDataJSON();
      if(options.beforeRpc)await options.beforeRpc(name,args);
      if(options.failRpc?.(name,args))return json(route,{code:'SYNTHETIC_ERROR'},409);
      if(name==='coopco_discover_my_coops')return json(route,options.noConnection?[]:[{coop_id:coopId,display_name:'화성 합성 조합',consent_status:'active'}]);
      if(name==='coopco_list_partner_coops')return json(route,[]);
      if(name==='coopco_list_my_pending_signatures')return json(route,docState?[{coop_id:coopId,id:doc,
        title:'본인만 볼 합성 서명',display_name:'화성 합성 조합',portal_origin:hs}]:[]);
      if(name==='coopco_list_my_personal_records')return json(route,[...records.values()].filter(r=>r.owner===args.p_expected_user_id));
      if(name==='coopco_save_my_personal_record_v2'){
        options.onSave?.(args);
        const current=records.get(args.p_id);
        const newRow={id:args.p_id,owner:args.p_expected_user_id,coop_name:args.p_coop_name,capital_amount:args.p_capital_amount,
          joined_on:args.p_joined_on,as_of_date:current?.capital_amount===args.p_capital_amount?current.as_of_date:kstDay,
          dividends:args.p_dividends,created_at:current?.created_at||new Date().toISOString(),updated_at:new Date().toISOString()};
        records.set(args.p_id,newRow);return json(route,newRow);
      }
      if(name==='coopco_delete_my_personal_record'){records.delete(args.p_id);return json(route,true);}
      const report={coop_id:coopId,display_name:'화성 합성 조합',portal_origin:hs,member_number:'TEST-001',
        join_date:'2026-09-01',capital_amount:100000+(args.p_include_family?2500:0)+(args.p_include_organization?5000:0),shares:1,points:54321,dividend_amount:777,
        cumulative_dividend_amount:String(1977+(args.p_include_family?50:0)+(args.p_include_organization?500:0)),
        estimated_kwh:10+Number(args.p_include_family||false)*5+Number(args.p_include_organization||false)*2,
        estimated_co2_kg:4.59,estimated_trees:0.7,attended_count:1,signed_count:0,
        dividend_history:[{fiscal_year:2023,net_amount:777,capital_dividend_gross:300,usage_dividend_gross:555}],
        notices:[{id:doc,title:'가족에게 배정된 합성 서명',pending_signature:true,doc_type:'MINUTES'},
          {id:coopId,title:'일반 합성 공지',pending_signature:false,doc_type:'NOTICE'}],schedule:[]};
      if(name==='coopco_get_my_dashboard'||name==='coopco_get_annual_report')return json(route,[report]);
      if(name==='coopco_set_promo_opt_in')opted=args.p_opt_in;
      const pref={opt_in:opted,consented_at:opted?'2026-12-01':null};
      if(name==='coopco_list_promo_posts')return json(route,{...pref,items:opted?
        [{coop_id:coopId,title:'SYNTHETIC PROMO',summary:'합성 홍보',target_url:'https://example.org/info'}]:[]});
      if(name.startsWith('coopco_'))return json(route,pref);
      return json(route,{},404);
    }
    if(u.pathname.includes('supabase-js-'))return route.fulfill({contentType:'text/javascript',body:fixtureSdk});
    if(u.pathname==='/coopco-connect')return route.fulfill({contentType:'text/html',body:html(u.origin===hub?'coopco/index.html':'coopco/connect.html')});
    if(u.origin===hub&&u.pathname==='/')return route.fulfill({contentType:'text/html',body:html('coopco/index.html')});
    if(u.pathname==='/membermanage.html'||u.pathname==='/minutes/minutes_sign')
      return route.fulfill({contentType:'text/html',body:'<!doctype html><title>합성 화면</title><p id="arrival">합성 목적지</p>'});
    if(['/coopco/coopco_app.js','/coopco/coopco_handoff.js','/coopco/coopco.css','/erp/number_input.js',
      '/coopco/coopco_promo.js','/shared/coopco_promo_blocks.css','/shared/coopco_promo_blocks.js'].includes(u.pathname))
      return route.fulfill({contentType:u.pathname.endsWith('.css')?'text/css':'text/javascript',body:file('.'+u.pathname)});
    return route.fulfill({status:200,body:''});
  });
}
const seed=async(context,entries)=>context.addInitScript(({entries})=>{
  const value=entries[location.origin];
  if(!value||sessionStorage.getItem('test-seeded'))return;
  sessionStorage.setItem('test-seeded','1');
  localStorage.setItem(value[0],JSON.stringify(value[1]));
},{entries});

(async()=>{
  const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
  try{
    for(const width of [1280,390]){
      const ctx=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block'});
      let release,arrived,gate,received,fail=false;
      const pauseFamily=()=>{gate=new Promise(r=>release=r);received=new Promise(r=>arrived=r);};
      await install(ctx,{beforeRpc:async(name,args)=>{
        if(name==='coopco_get_my_dashboard'&&args.p_include_family&&!args.p_include_organization&&gate){arrived();await gate;}
      },failRpc:(name,args)=>fail&&name==='coopco_get_my_dashboard'&&args.p_include_organization});
      await seed(ctx,{[hub]:[hostedKey,session(actor)]});
      const p=await ctx.newPage(),errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      await p.goto(hub);
      const cap=()=>p.locator('#capital-metric .value');
      const exact=amount=>p.waitForFunction(v=>document.querySelector('#capital-metric .value')?.textContent===v,amount);
      await exact('100,000원');
      await p.locator('#dividend-metric').getByText('1,977원',{exact:true}).waitFor();
      assert.equal(await p.locator('.scope-reel').count(),0);
      const snap=()=>p.evaluate(()=>({
        y:scrollY,top:document.querySelector('#metrics').getBoundingClientRect().top,
        generationTop:document.querySelector('#generation').getBoundingClientRect().top,
        visible:[...document.querySelectorAll('[data-scope-result]')].every(n=>getComputedStyle(n).visibility==='visible'),
        h:document.querySelector('#capital-metric .value').getBoundingClientRect().height,
        status:document.querySelector('#status').textContent
      }));
      await p.evaluate(()=>{
        window.originalNodes=['#capital-metric .value','#dividend-metric .value','#generation dd','#coops article'].map(s=>document.querySelector(s));
        window.reels=[];window.rollPaints=[];const watch=document.querySelector('#capital-metric .value');
        new MutationObserver(()=>{
          const reel=watch.querySelector('.scope-reel'),windowBox=reel?.querySelector('.scope-reel-window');
          if(!windowBox)return;
          window.reels.push(reel.dataset.direction);
          const value=document.createRange();value.selectNodeContents(watch);
          window.rollPaints.push({amount:value.toString(),count:watch.querySelectorAll('.scope-reel').length,
            animation:getComputedStyle(windowBox,'::before').animationName,clip:getComputedStyle(windowBox).overflow});
        })
          .observe(watch,{childList:true,subtree:true});
      });
      const before=await snap();
      pauseFamily();await p.locator('#family').check();await received;
      assert.equal(await p.locator('#dashboard').getAttribute('aria-busy'),'true');
      assert.equal(await cap().textContent(),'100,000원');
      assert.deepEqual(await snap(),before);
      release();gate=null;
      await exact('102,500원');
      await p.waitForFunction(()=>window.reels.includes('up'));
      assert.deepEqual(await p.evaluate(()=>window.rollPaints[0]),
        {amount:'102,500원',count:2,animation:'scope-roll-in',clip:'clip'});
      assert.deepEqual(await snap(),before);
      assert.equal(await p.evaluate(()=>window.originalNodes.every(n=>n.isConnected)),true);
      assert.equal(await p.locator('#family').evaluate(n=>n===document.activeElement),true);
      await p.locator('#family').uncheck();
      await exact('100,000원');
      await p.waitForFunction(()=>window.reels.includes('down'));
      await p.waitForFunction(()=>!document.querySelector('.scope-reel'));
      assert.deepEqual(await snap(),before);
      pauseFamily();await p.locator('#family').check();await received;
      await p.locator('#organization').check();await exact('107,500원');
      release();gate=null;
      await p.locator('#organization').uncheck();await exact('102,500원');
      await p.locator('#family').uncheck();await exact('100,000원');
      await p.emulateMedia({reducedMotion:'reduce'});
      await p.locator('#organization').check();await exact('105,000원');
      assert.equal(await p.locator('.scope-reel').count(),0);
      await p.locator('#organization').uncheck();await exact('100,000원');
      fail=true;
      await p.locator('#organization').check();await p.locator('#scope-error').waitFor();
      assert.equal(await cap().textContent(),'100,000원');
      assert.equal(await p.locator('#organization').isChecked(),false);
      assert.equal(await p.locator('#dashboard').getAttribute('aria-busy'),'false');
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
      assert.deepEqual(errors,[]);
      await ctx.close();console.log(width+': dashboard scopes held visible, stable DOM/positions, digit direction, rapid toggle, reduced motion and failure passed');
    }
    for(const width of [1280,390]){
      const ctx=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block'});
      const saved=[],opts={onSave:row=>saved.push(row)};
      await install(ctx,opts);
      await seed(ctx,{[hub]:[hostedKey,session(actor)]});
      const p=await ctx.newPage(), errors=[];
      p.on('pageerror',err=>errors.push(String(err)));
      p.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
      await p.goto(hub);
      await p.locator('#dashboard').waitFor();
      assert.equal(await p.locator('#metrics .metric').count(),4);
      const dividend=p.locator('#dividend-metric');
      await dividend.getByText('1,977원',{exact:true}).waitFor();
      assert.equal(await dividend.locator('h2').innerText(),'누적 배당');
      assert.match(await p.locator('#metrics').innerText(),/54,321P/);
      await p.locator('#my-signatures').waitFor();
      assert.equal(await p.locator('#urgent').isVisible(),false);
      assert.doesNotMatch(await p.locator('#dashboard').innerText(),/서명 대기|본인만 볼 합성 서명/);
      await p.getByRole('button',{name:'필수 공지',exact:true}).click();
      assert.match(await p.locator('#activity').innerText(),/일반 합성 공지/);
      assert.doesNotMatch(await p.locator('#activity').innerText(),/가족에게 배정/);
      await p.locator('#personal-add').click();
      await p.locator('#personal-dialog').waitFor();
      await p.getByText('받은 배당 (선택)',{exact:true}).waitFor();
      assert.equal(await p.locator('#personal-heading').innerText(),'조합 수기 입력');
      assert.equal(await p.locator('#personal-as-of').count(),0);
      await p.locator('#personal-name').fill('화성 합성 조합');
      await p.locator('#personal-amount').fill('12,345');
      await p.locator('#personal-dividend-add').click();
      let dividendRows=p.locator('.personal-dividend-row');
      await dividendRows.nth(0).getByLabel('귀속연도').fill('2025');
      await p.locator('#personal-save').click();
      await p.getByText('배당의 귀속연도와 받은 금액을 함께 입력해 주세요.').waitFor();
      assert.equal(saved.length,0);
      await dividendRows.nth(0).getByLabel('받은 금액 (원)').fill('2,500');
      await p.locator('#personal-dividend-add').click();
      await dividendRows.nth(1).getByLabel('귀속연도').fill('2025');
      await dividendRows.nth(1).getByLabel('받은 금액 (원)').fill('1800');
      await p.locator('#personal-save').click();
      await p.getByText('같은 귀속연도의 배당은 한 줄에 입력해 주세요.').waitFor();
      assert.equal(saved.length,0);
      await dividendRows.nth(1).getByLabel('귀속연도').fill('2024');
      await p.locator('#personal-save').click();
      await p.getByText('본인 입력 출자금 12,345원').waitFor();
      await dividend.getByText('6,277원',{exact:true}).waitFor();
      const accordion=p.locator('#personal-list .personal-dividend-history');
      assert.equal(await accordion.locator('summary').innerText(),'총배당 4,300원');
      assert.equal(await accordion.getByText('2025년 귀속 · 2,500원').isVisible(),false);
      await accordion.locator('summary').click();
      await p.getByText('2025년 귀속 · 2,500원').waitFor();
      await p.getByText('2024년 귀속 · 1,800원').waitFor();
      await accordion.locator('summary').click();
      await p.locator('#activity-tabs [data-tab=history]').click();
      const activity=p.locator('#activity');
      assert.match(await activity.innerText(),/2025년 귀속 · 본인 입력[^]*\+2,500원/);
      assert.match(await activity.innerText(),/2023년 귀속[^]*\+777원/);
      assert.match(await activity.innerText(),/출자배당 300원 · 이용고배당 555원 \(세전\)/);
      assert.doesNotMatch(await activity.innerText(),/54,321/);
      assert.doesNotMatch(await p.locator('#personal-list').innerText(),/출자배당|이용고배당/);
      await p.locator('#coop-filter').getByRole('button',{name:'화성 합성 조합 (본인 입력)',exact:true}).click();
      assert.doesNotMatch(await activity.innerText(),/\+777원/);
      await p.locator('#coop-filter').getByRole('button',{name:'전체'}).click();
      await p.getByText(/같은 이름이 있습니다/).waitFor();
      const capital=p.locator('#capital-metric');
      assert.equal(await capital.locator('.value').innerText(),'112,345원');
      assert.match(await capital.innerText(),/조합 확인 100,000원[\s\S]*본인 입력 12,345원[\s\S]*중복될 수/);
      await p.locator('#family').check();
      await p.waitForFunction(()=>document.querySelector('#capital-metric .value').textContent==='114,845원');
      await p.locator('#organization').check();
      await p.waitForFunction(()=>document.querySelector('#capital-metric .value').textContent==='119,845원');
      assert.equal(await dividend.locator('.value').textContent(),'6,827원');
      await p.waitForFunction(()=>!document.querySelector('#dividend-metric .scope-reel'));
      assert.equal(await dividend.locator('.value').innerText(),'6,827원');
      await p.locator('#family').uncheck();
      await p.locator('#organization').uncheck();
      await p.waitForFunction(()=>document.querySelector('#capital-metric .value').textContent==='112,345원');
      await p.locator('#report-open').click();
      await p.locator('#report-content .report-card').waitFor();
      assert.match(await p.locator('#report-content').innerText(),/100,000원/);
      assert.doesNotMatch(await p.locator('#report-content').innerText(),/112,345원|12,345원|2,500원|본인 입력/);
      await p.locator('#report button').getByText('닫기').click();
      await p.getByRole('button',{name:'화성 합성 조합 수정'}).click();
      await p.getByText('출자금 기준일 '+kstDay).waitFor();
      await p.locator('#personal-amount').fill('12345');
      assert.equal(await p.locator('#personal-amount').inputValue(),'12,345');
      await dividendRows.nth(0).getByLabel('받은 금액 (원)').fill('3500');
      assert.equal(await dividendRows.nth(0).getByLabel('받은 금액 (원)').inputValue(),'3,500');
      await dividendRows.nth(1).getByRole('button',{name:'배당 항목 삭제'}).click();
      await p.locator('#personal-save').click();
      await p.locator('#personal-dialog').waitFor({state:'hidden'});
      await dividend.getByText('5,477원',{exact:true}).waitFor();
      assert.equal(saved.length,2);
      assert.deepEqual(saved.map(v=>v.p_capital_amount),[12345,12345]);
      assert.equal(saved[0].p_id,saved[1].p_id);
      assert.equal(Object.hasOwn(saved[0],'p_as_of_date'),false);
      assert.deepEqual(saved[0].p_dividends,[{fiscal_year:2025,amount:2500},{fiscal_year:2024,amount:1800}]);
      assert.deepEqual(saved[1].p_dividends,[{fiscal_year:2025,amount:3500}]);
      await p.reload();
      await p.getByText('본인 입력 출자금 12,345원').waitFor();
      await p.locator('#personal-list .personal-dividend-history summary').click();
      await p.getByText('2025년 귀속 · 3,500원').waitFor();
      assert.equal(await p.getByText('2024년 귀속 · 1,800원').count(),0);
      await p.getByRole('button',{name:'화성 합성 조합 삭제'}).click();
      await p.locator('#personal-delete-cancel').click();
      await p.getByText('본인 입력 출자금 12,345원').waitFor();
      await p.getByRole('button',{name:'화성 합성 조합 삭제'}).click();
      await p.locator('#personal-delete-confirm').click();
      await dividend.getByText('1,977원',{exact:true}).waitFor();
      await p.getByText('출자 기록을 삭제했습니다.').waitFor();
      assert.equal(await p.locator('#personal-summary').isVisible(),false);
      assert.equal(await capital.locator('.value').innerText(),'100,000원');
      assert.doesNotMatch(await capital.innerText(),/중복될 수/);
      await p.locator('#family').check();
      await p.waitForFunction(()=>document.querySelector('#generation').textContent.includes('15 kWh'));
      await p.locator('#organization').check();
      await p.waitForFunction(()=>document.querySelector('#generation').textContent.includes('17 kWh'));
      await p.locator('#report-open').click();
      await p.locator('#report-content .report-card').waitFor();
      assert.match(await p.locator('#report-content').innerText(),/17 kWh/);
      assert.equal(await p.locator('#report-content .report-card').count(),1);
      await p.emulateMedia({media:'print'});
      const pdf=await p.pdf({format:'A4'});
      assert.match(pdf.toString('latin1'),/\/Count 1\b/);
      await p.emulateMedia({media:'screen'});
      await p.locator('#report button').getByText('닫기').click();
      await p.getByRole('button',{name:/통합 소식·모집/}).click();
      await p.getByRole('button',{name:/광고성 정보 수신에 동의/}).waitFor();
      assert.equal(await p.getByText('SYNTHETIC PROMO').count(),0);
      await p.getByRole('button',{name:/광고성 정보 수신에 동의/}).click();
      await p.getByText('SYNTHETIC PROMO').waitFor();
      await p.locator('#activity').getByRole('button',{name:'수신 동의 해제'}).click();
      await p.getByRole('button',{name:/광고성 정보 수신에 동의/}).waitFor();
      assert.equal(await p.getByText('SYNTHETIC PROMO').count(),0);
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
      assert.deepEqual(errors,[]);
      await p.locator('#my-signatures').click();
      await p.getByText('본인만 볼 합성 서명').waitFor();
      const link=await p.locator('#signature-list a').getAttribute('href');
      assert.equal(new URLSearchParams(new URL(link).hash.slice(1)).get('next'),'/minutes/minutes_sign?minuteId='+doc);
      await p.locator('#signature-list a').click();
      await p.locator('#arrival').waitFor();
      assert.equal(path(p.url()),'/minutes/minutes_sign');
      assert.equal(await p.evaluate(k=>JSON.parse(localStorage.getItem(k)).user.id,localKey),actor);
      await ctx.close();
      console.log(width+': dashboard, scope, single-page PDF, consent/revoke, signing handoff passed');
    }
    for(const width of [1280,390]){
      const ctx=await browser.newContext({viewport:{width,height:780},serviceWorkers:'block'});
      const opts={noSignatures:true,noConnection:true};
      await install(ctx,opts);
      await seed(ctx,{[hub]:[hostedKey,session(actor)]});
      const p=await ctx.newPage();await p.goto(hub);
      await p.locator('#personal-view').waitFor();
      assert.equal(await p.locator('#my-signatures').isVisible(),false);
      await p.locator('#personal-view').click();
      await p.locator('#personal-add').click();
      await p.locator('#personal-name').fill('연결되지 않은 가상 조합');
      await p.locator('#personal-amount').fill('0');
      await p.locator('#personal-save').click();
      await p.getByText('본인 입력 출자금 0원').waitFor();
      assert.equal(await p.locator('#capital-metric .value').innerText(),'0원');
      assert.equal(await p.locator('#metrics .metric:visible').count(),2);
      await p.locator('#dividend-metric').getByText('0원',{exact:true}).waitFor();
      async function add(name,joined,dividend){
        await p.locator('#personal-add').click();
        await p.locator('#personal-name').fill(name);await p.locator('#personal-amount').fill('0');
        if(joined)await p.locator('#personal-joined').fill(joined);
        if(dividend){
          await p.locator('#personal-dividend-add').click();
          await p.getByLabel('귀속연도').fill('2025');await p.getByLabel('받은 금액 (원)').fill('2500');
        }
        await p.locator('#personal-save').click();
        await p.locator('#personal-list').getByRole('heading',{name,exact:true}).waitFor();
      }
      await add('가입일 최근 조합','2024-03-01',false);
      await add('두 번째 날짜 없는 조합',null,false);
      await add('가입일 오래된 조합','2017-03-01',true);
      await p.locator('#dividend-metric').getByText('2,500원',{exact:true}).waitFor();
      const ordered=['가입일 오래된 조합','가입일 최근 조합','연결되지 않은 가상 조합','두 번째 날짜 없는 조합'];
      assert.deepEqual(await p.locator('#personal-list h3').allTextContents(),ordered);
      await p.getByRole('button',{name:'두 번째 날짜 없는 조합 수정'}).click();
      await p.locator('#personal-amount').fill('100');
      await p.locator('#personal-save').click();
      await p.locator('#personal-dialog').waitFor({state:'hidden'});
      assert.deepEqual(await p.locator('#personal-list h3').allTextContents(),ordered);
      await p.reload();
      await p.locator('#personal-view').click();
      await p.locator('#personal-list h3').last().waitFor();
      assert.deepEqual(await p.locator('#personal-list h3').allTextContents(),ordered);
      assert.match(await p.locator('#activity').innerText(),/가입일 오래된 조합 · 2025년 귀속 · 본인 입력/);
      await p.evaluate(([k,v])=>{localStorage.setItem(k,JSON.stringify(v));dispatchEvent(new Event('test-account-change'));},[hostedKey,session(other)]);
      await p.locator('#personal-view').waitFor();
      await p.locator('#personal-view').click();
      await p.getByText('등록한 출자 기록이 없습니다.').waitFor();
      assert.equal(await p.getByText('연결되지 않은 가상 조합').count(),0);
      await p.locator('#dividend-metric').getByText('0원',{exact:true}).waitFor();
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
      await ctx.close();
      console.log(width+': personal-only mode, join-date and entry-order sorting, dividends and account switching passed');
    }
    for(const mode of ['existing','race','reverse-1280','reverse-390','reverse-conflict']){
      const inbound=mode.startsWith('reverse');
      const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:mode==='reverse-390'?390:1280,height:850}});let concurrent,p;
      let releasePartners;const partnerHold=new Promise(resolve=>{releasePartners=resolve;});
      await install(ctx,{duringExchange:mode==='race'?async()=>{
        await concurrent.evaluate(([k,v])=>localStorage.setItem(k,JSON.stringify(v)),[localKey,session(other)]);
      }:inbound?async()=>{
        await p.locator('header .head-title').waitFor();
        assert.equal(await p.locator('header .head-title').textContent(),'협동조합 통합 조회');
        assert.equal(await p.locator('#login').isVisible(),false);
        assert.equal(await p.locator('#dashboard').isVisible(),false);
        assert.equal(await p.locator('#connect-fallback').isVisible(),false);
      }:null,beforeRpc:inbound?async name=>{if(name==='coopco_list_partner_coops')await partnerHold;}:null});
      if(inbound)await seed(ctx,{[hs]:[localKey,session(actor)],...(mode==='reverse-conflict'?{[hub]:[hostedKey,session(other)]}:{})});
      else await seed(ctx,{[hub]:[hostedKey,session(actor)],...(mode==='existing'?{[hs]:[localKey,session(other)]}:{})});
      p=await ctx.newPage();
      if(mode==='race'){concurrent=await ctx.newPage();await concurrent.goto(hs+'/membermanage.html');}
      if(inbound){
        const documents=[];p.on('request',req=>{if(req.resourceType()==='document')documents.push(new URL(req.url()).pathname);});
        await p.goto(hub+'/coopco-connect#'+new URLSearchParams({action:'start',source:hs,next:'/'}));
        if(mode==='reverse-conflict'){
          await p.locator('#connect-fallback').waitFor();
          assert.equal(await p.locator('#login').isVisible(),false);
          assert.equal(await p.locator('#dashboard').isVisible(),false);
          assert.equal(await p.evaluate(k=>JSON.parse(localStorage.getItem(k)).user.id,hostedKey),other);
        }else{
          await p.locator('#dashboard').waitFor();
          releasePartners();
          assert.equal(p.url(),hub+'/');
          assert.equal(await p.evaluate(k=>JSON.parse(localStorage.getItem(k)).user.id,hostedKey),actor);
        }
        assert.deepEqual(documents,['/coopco-connect','/coopco-connect','/coopco-connect']);
      }else{
        await p.goto(hub);
        await p.getByRole('link',{name:/포털 바로 열기/}).click();
        await p.locator('#connect-fallback').waitFor();
        assert.equal(await p.evaluate(k=>JSON.parse(localStorage.getItem(k)).user.id,localKey),other);
        assert.equal(new URL(p.url()).hash,'');
      }
      releasePartners();
      await ctx.close();console.log('handoff '+mode+' passed');
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
