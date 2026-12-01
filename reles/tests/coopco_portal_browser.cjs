const { chromium } = require(process.env.COOPCO_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');

const hub='https://coopco.kr', hs='https://hcrec.kr', yg='https://www.yonginsolar.kr';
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
    onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),
    signOut:async()=>{storage.removeItem(key);return {error:null};}
  }};
}};
`;
const file=f=>readFileSync(f);
const json=(route,value,status=200,headers={})=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(value),headers});
const code='C'.repeat(43), hash=s=>createHash('sha256').update(s).digest('base64url');
const path=url=>new URL(url).pathname;
const html=(f)=>file(f).toString().replace(/(src="[^"]*supabase-js[^"]*")[^>]*>/,'$1>');
for(const f of ['coopco/index.html','coopco/connect.html']) {
  for(const m of file(f).toString().matchAll(/(?:href|src)="(\/[^"?]+)[^"]*" integrity="sha384-([^"]+)"/g))
    assert.equal(createHash('sha384').update(file('.'+m[1])).digest('base64'),m[2],m[1]);
}
function install(context, options) {
  let issued=null, opted=false;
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
      if(name==='coopco_discover_my_coops')return json(route,[{coop_id:coopId,display_name:'화성 합성 조합',consent_status:'active'}]);
      if(name==='coopco_list_partner_coops')return json(route,[]);
      const report={coop_id:coopId,display_name:'화성 합성 조합',portal_origin:hs,member_number:'TEST-001',
        join_date:'2026-09-01',capital_amount:100000,shares:1,points:null,dividend_amount:null,
        estimated_kwh:10+Number(args.p_include_family||false)*5+Number(args.p_include_organization||false)*2,
        estimated_co2_kg:4.59,estimated_trees:0.7,attended_count:1,signed_count:0,
        notices:[{id:doc,title:'합성 회의 전자서명',pending_signature:true}],schedule:[]};
      if(name==='coopco_get_my_dashboard'||name==='coopco_get_annual_report')return json(route,[report]);
      if(name==='coopco_set_promo_opt_in')opted=args.p_opt_in;
      const pref={opt_in:opted,consented_at:opted?'2026-12-01':null};
      if(name==='coopco_list_promo_posts')return json(route,{...pref,items:opted?
        [{coop_id:coopId,title:'SYNTHETIC PROMO',summary:'합성 홍보',target_url:'https://example.org/info'}]:[]});
      if(name.startsWith('coopco_'))return json(route,pref);
      return json(route,{},404);
    }
    if(u.pathname.includes('supabase-js-'))return route.fulfill({contentType:'text/javascript',body:fixtureSdk});
    if(u.pathname==='/coopco-connect')return route.fulfill({contentType:'text/html',body:html('coopco/connect.html')});
    if(u.origin===hub&&u.pathname==='/')return route.fulfill({contentType:'text/html',body:html('coopco/index.html')});
    if(u.pathname==='/membermanage.html'||u.pathname==='/minutes/minutes_sign')
      return route.fulfill({contentType:'text/html',body:'<!doctype html><title>합성 화면</title><p id="arrival">합성 목적지</p>'});
    if(['/coopco/coopco_app.js','/coopco/coopco_handoff.js','/coopco/coopco.css'].includes(u.pathname))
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
      await install(ctx,{});
      await seed(ctx,{[hub]:[hostedKey,session(actor)]});
      const p=await ctx.newPage(), errors=[];
      p.on('pageerror',err=>errors.push(String(err)));
      p.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
      await p.goto(hub);
      await p.locator('#dashboard').waitFor();
      assert.equal(await p.locator('#metrics .metric').count(),4);
      assert.match(await p.locator('#metrics').innerText(),/0원.*0P/s);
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
      const link=await p.locator('#urgent a').getAttribute('href');
      assert.equal(new URLSearchParams(new URL(link).hash.slice(1)).get('next'),'/minutes/minutes_sign?minuteId='+doc);
      await p.locator('#urgent a').click();
      await p.locator('#arrival').waitFor();
      assert.equal(path(p.url()),'/minutes/minutes_sign');
      assert.equal(await p.evaluate(k=>JSON.parse(localStorage.getItem(k)).user.id,localKey),actor);
      await ctx.close();
      console.log(width+': dashboard, scope, single-page PDF, consent/revoke, signing handoff passed');
    }
    for(const mode of ['existing','race','reverse']){
      const ctx=await browser.newContext({serviceWorkers:'block'});let concurrent;
      await install(ctx,{duringExchange:mode==='race'?async()=>{
        await concurrent.evaluate(([k,v])=>localStorage.setItem(k,JSON.stringify(v)),[localKey,session(other)]);
      }:null});
      if(mode==='reverse')await seed(ctx,{[hs]:[localKey,session(actor)]});
      else await seed(ctx,{[hub]:[hostedKey,session(actor)],...(mode==='existing'?{[hs]:[localKey,session(other)]}:{})});
      const p=await ctx.newPage();
      if(mode==='race'){concurrent=await ctx.newPage();await concurrent.goto(hs+'/membermanage.html');}
      if(mode==='reverse'){
        await p.goto(hub+'/coopco-connect#'+new URLSearchParams({action:'start',source:hs,next:'/'}));
        await p.locator('#dashboard').waitFor();
        assert.equal(await p.evaluate(k=>JSON.parse(localStorage.getItem(k)).user.id,hostedKey),actor);
      }else{
        await p.goto(hub);
        await p.getByRole('link',{name:/포털 바로 열기/}).click();
        await p.locator('#connect-fallback').waitFor();
        assert.equal(await p.evaluate(k=>JSON.parse(localStorage.getItem(k)).user.id,localKey),other);
        assert.equal(new URL(p.url()).hash,'');
      }
      await ctx.close();console.log('handoff '+mode+' passed');
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
