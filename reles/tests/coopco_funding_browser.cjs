const {chromium}=require(process.env.COOPCO_PLAYWRIGHT||'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createHash}=require('node:crypto');
require('../../erp/coopco_funding_admin.js');
require('../../coopco/external_workbook.js');
const W=globalThis.CoopcoExternalWorkbook;
const portal='https://coopco.kr',erp='https://erp.yonginsolar.kr';
const coopId='10000000-0000-4000-8000-000000000001',productId='20000000-0000-4000-8000-000000000001';
const contractId='30000000-0000-4000-8000-000000000001',memberId='40000000-0000-4000-8000-000000000001';
const postId='50000000-0000-4000-8000-000000000001', actor='synthetic-a';
let n=0;
const eq=(a,b,m)=>{assert.equal(a,b,m);n++;};
const check=(a,m)=>{assert.ok(a,m);n++;};
const read=f=>fs.readFileSync(f);
const html=f=>read(f).toString().replace(/(src="[^"]*supabase-js[^"]*")[^>]*>/,'$1>');
const sdk=String.raw`
globalThis.supabase={createClient(){
 const session={access_token:'synthetic-only',user:{id:'synthetic-a'}};
 return {auth:{getSession:async()=>({data:{session}}),getUser:async()=>({data:{user:session.user}}),
   onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},
  rpc:async(name,args)=>{
   try {const r=await fetch('/mock/'+name,{method:'POST',body:JSON.stringify(args||{})});const j=await r.json();
    return r.ok?{data:j,error:null}:{data:null,error:j};}
   catch{return {data:null,error:{message:'network failure'}};}
  }};
}};
`;
const P={id:productId,product_name:'합성 시민펀딩 1호',annual_rate_pct:5,term_years:2,repayment_method:'equal_p',payout_cycle:'monthly',is_active:true};
const F={id:contractId,product_name:P.product_name,member_name:'가상 조합원',member_no:'9001',remaining_principal:3000000,
  start_date:'2026-01-01',maturity_date:'2027-12-31',updated_at:'2026-07-01T00:00:00Z',status:'active',
  next_installment:1,prior_net_interest:10000,prior_gross_interest:12000,annual_rate_pct:5,repayment_method:'equal_p',payout_cycle:'monthly'};
const join='https://www.yonginsolar.kr/synthetic-join',apply='https://www.yonginsolar.kr/synthetic-funding';
const post={id:postId,coop_id:coopId,category:'시민펀딩 모집',title:'합성 모집 공고',summary:'운영 공고가 아닙니다.',
  cta_preset:'funding',funding_terms:P,member_join_url:join,is_approved_member:false,display_name:'합성 사회적협동조합',body_blocks:[]};
const standard={coop_id:coopId,display_name:'합성 협동조합',capital_amount:400000,cumulative_dividend_amount:17000,shares:40,
  points:45,notices:[],schedule:[],dividend_history:[],coop_legal_type:'general'};
const social={...standard,coop_id:productId,display_name:'합성 사회적협동조합',capital_amount:100000,cumulative_dividend_amount:0,
  funding_balance:900000,active_funding_count:1,funding_interest_net:16000,coop_legal_type:'social',
  funding_contracts:[{...F,remaining_principal:900000}],funding_payments:[]};

const {maturity,estimate}=globalThis.CoopFundingSchedule;
eq(maturity('2024-02-29',1),'2025-02-27');
for(const method of ['bullet','equal_p','equal_pi']) for(const cycle of ['annual','semiannual','monthly',...(method==='bullet'?['maturity']:[])]){
 const q=estimate({...P,repayment_method:method,payout_cycle:cycle},3000000);
 check(q.gross>0);eq(q.net,q.gross+q.paid-q.tax);
 eq(q.tax,Math.floor(q.gross*.275));
}
const headers=['이름','휴대폰번호','펀드명','잔여원금','연이율(%)','만기일'];
const matrix=[headers,['가상',1090000002,'합성 같은 펀드','300,000','3.50','2030-01-01'],['가상','01090000002','합성 같은 펀드','100000','4.50','2030-01-01']];
const parsed=W.parseRows(matrix,0,W.autoMap(headers,'funding'),'funding',null,'2026-12-02');
eq(parsed.groups.length,1);
eq(parsed.groups[0].values.funding_items.length,2);
eq(parsed.groups[0].values.funding_items[0].cumulative_interest_net,null);
eq(parsed.groups[0].values.funding_items[1].fiscal_year_interest_net,null);

const sha=s=>createHash('sha384').update(s).digest('base64');
for(const f of ['coopco/index.html','coopco/connect.html','coopco/external_upload.html','erp/coopco_funding_admin.html','erp/coopco_promo_admin.html','erp/index.html']){
 for(const x of read(f).toString().matchAll(/(?:src|href)="(\/[^"?]+)(?:\?[^"]*)?"\s+integrity="sha384-([^"]+)"/g))eq(sha(read('.'+x[1])),x[2],f+': '+x[1]);
}
async function test(browser,width) {
 const context=await browser.newContext({viewport:{width,height:900},permissions:['clipboard-read','clipboard-write']});
 const errors=[], requests=[], mutations=[], quotePayloads=[];
 let approved=false,mixed=false,allowed=true,sent=0;
 await context.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url()),p=u.pathname;
  requests.push(p);
  const json=(data,status=200)=>route.fulfill({status,contentType:'application/json',json:data});
  if(p.startsWith('/mock/')){
   const name=p.split('/').at(-1),a=req.postDataJSON();
   if(name==='coop_funding_list_products')return allowed?json({coop_id:coopId,can_edit:true,items:[P]}):json({code:'42501'},403);
   if(name==='coop_funding_list_contracts')return json([F]);
   if(name==='coop_funding_find_members')return json([{id:memberId,name:'가상 조합원',member_no:'9001'}]);
   if(name==='coop_funding_create_contract'){quotePayloads.push(a.p_principal_amount);return json({id:contractId});}
   if(name==='coop_funding_bulk_import'){
    eq(a.p_rows[0].contract_code,'E-01');eq(a.p_rows[0].principal_amount,'3000000');
    return json({rows:[{row:1,status:'valid'}],applied_count:a.p_preview?0:1});
   }
   if(name==='coop_funding_record_payment'||name==='coop_funding_update_status'){
    mutations.push(a);
    if(name==='coop_funding_record_payment'&&sent++===0){await new Promise(r=>setTimeout(r,220));return route.abort('failed');}
    return json({id:contractId});
   }
   if(name==='coopco_get_my_dashboard')return json(mixed?[standard,social]:[standard]);
   if(name==='coopco_get_annual_report')return json([{...standard,dividend_amount:7000},{...social,funding_interest_net:6000}]);
   if(name==='coopco_discover_my_coops')return json([{coop_id:coopId,display_name:standard.display_name,consent_status:'active'}]);
   if(name==='coopco_get_promo_preference')return json({opt_in:true,consented_at:'2026-12-01'});
   if(name==='coopco_list_promo_posts')return json({opt_in:true,items:[{...post,is_approved_member:approved,...(approved?{funding_apply_url:apply}:{})}]});
   if(name==='coopco_list_my_personal_records')return json([{id:postId,owner:actor,coop_name:'가상 수기 조합',capital_amount:10000,
    dividends:[{fiscal_year:2026,amount:2000}],created_at:'2026-02-01T00:00:00Z'}]);
   return json([]);
  }
  if(p.includes('supabase-js-'))return route.fulfill({contentType:'text/javascript',body:sdk});
  if(p==='/erp/coopco_funding_admin.html')return route.fulfill({contentType:'text/html',body:html('erp/coopco_funding_admin.html')});
  if(p==='/'&&u.origin===portal)return route.fulfill({contentType:'text/html',body:html('coopco/index.html')});
  if(/\.(js|css|png|webmanifest)$/.test(p)&&fs.existsSync('.'+p))return route.fulfill({path:'.'+p});
  return route.fulfill({status:200,body:''});
 });
 const page=await context.newPage();
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error'&&/integrity|invalid digest|content security policy/i.test(m.text()))errors.push(m.text());});
 page.on('dialog',d=>d.accept());
 const visible=s=>page.locator(s).waitFor({state:'visible'});
 const noOverflow=async()=>eq(await page.evaluate(()=>document.documentElement.scrollWidth),width,'body does not overflow');
 await page.goto(erp+'/erp/coopco_funding_admin.html');
 await visible('#fund-rows tbody');
 eq(requests.includes('/shared/vendor/xlsx-0.20.3.full.min.js'),false,'XLSX is lazy');
 await noOverflow();
 await page.locator('#fund-product').click();
 await page.locator('[name="repayment_method"]').selectOption('equal_pi');
 eq(await page.locator('[name="payout_cycle"] option[value="maturity"]').count(),0);
 await page.locator('[name="repayment_method"]').selectOption('bullet');
 eq(await page.locator('[name="payout_cycle"] option[value="maturity"]').count(),1);
 await page.locator('#fund-close').click();
 const add=page.locator('#fund-add');
 async function register(amount,paste){
   await add.locator('[name=member]').fill('가상');
   await page.locator('#fund-match').selectOption(memberId);
   const field=add.locator('[name=amount]');
   if(paste){
    await page.evaluate(t=>navigator.clipboard.writeText(t),amount);
    await field.focus();await page.keyboard.press(process.platform==='darwin'?'Meta+V':'Control+V');
   }else await field.fill(amount);
   await add.locator('[name=start]').fill('2026-01-01');
   eq(await field.inputValue(),'3,000,000');
   const q=await page.locator('#fund-estimate').innerText();
   check(q.includes('예상(27.5%)'));
   await add.getByRole('button',{name:'펀딩 약정 등록'}).click();
   await page.getByText('펀딩 약정을 등록했습니다.',{exact:true}).waitFor();
   return q;
 }
 const q1=await register('3,000,000',true),q2=await register('3000000',false);
 eq(q1,q2);eq(quotePayloads.join(','),'3000000,3000000');
 await page.getByRole('button',{name:'회차 상환 기록',exact:true}).click();
 const modal=page.locator('#fund-dialog');
 check((await modal.innerText()).includes('실제 계좌 이체 완료 후'));
 for(const [field,value] of Object.entries({principal_paid:'100000',gross_interest:'10000',national_income_tax:'2500',
   local_income_tax:'250',net_amount:'107250',tax_confirmed_note:'합성 확인'}))
   await modal.locator('[name='+field+']').fill(value);
 await page.locator('#fund-save').evaluate(b=>{b.click();b.click();});
 await page.getByText('입력값과 지급 근거를 확인해 주세요.',{exact:true}).waitFor();
 eq(mutations.length,1);
 await page.locator('#fund-save').click();
 await page.getByText('원장에 기록했습니다.',{exact:true}).waitFor();
 eq(mutations[0].p_idempotency_key,mutations[1].p_idempotency_key);
 eq(mutations[1].p_data.national_income_tax,'2500');eq(mutations[1].p_data.local_income_tax,'250');
 await page.getByRole('button',{name:'만기 연장 기록',exact:true}).click();
 eq(await modal.locator('[name=new_maturity_date]').getAttribute('min'),'2028-01-01');
 await modal.locator('[name=new_maturity_date]').fill('2029-02-01');
 await modal.locator('[name=applied_annual_rate_pct]').fill('4.3');
 await modal.locator('[name=extension_basis_note]').fill('합성 근거');
 await page.locator('#fund-save').click();
 await page.getByText('원장에 기록했습니다.',{exact:true}).waitFor();
 eq(mutations.at(-1).p_data.new_maturity_date,'2029-02-01');
 await page.getByRole('button',{name:'중도해지 정산 기록',exact:true}).click();
 eq(await modal.locator('[name=early_cancel_rate_pct]').inputValue(),'');
 check((await modal.innerText()).includes('세후 10,000원 · 세전 12,000원'));
 eq(await modal.locator('[name=prior_interest_settlement]').inputValue(),'');
 await page.locator('#fund-close').click();
 await page.locator('#fund-tab-import').click();
 await visible('#fund-import');
 const csv='계약 고유번호,조합원번호,최초 약정 원금,현재 잔여 원금,입금일,만기일,상태\nE-01,9001,"3,000,000",3000000,2026-01-01,2027-12-31,진행 중';
 await page.locator('#fund-import-form input[type=file]').setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
 await page.getByRole('button',{name:'검수',exact:true}).click();
 await page.getByText('2행 · 등록 가능',{exact:true}).waitFor();
 check(requests.includes('/shared/vendor/xlsx-0.20.3.full.min.js'));
 await page.locator('#fund-import-commit').click();
 await page.getByText('1건을 등록했습니다.',{exact:true}).waitFor();
 allowed=false;
 await page.reload();
 await page.getByText('현재 조합에서 이 작업을 할 권한이 없습니다.',{exact:true}).waitFor();
 eq(await page.locator('#fund-work').isVisible(),false);
 await page.goto(portal+'/');
 await visible('#metrics');
 const metrics=page.locator('#metrics');
 check((await metrics.innerText()).includes('총 출자금'));
 check((await metrics.innerText()).includes('누적 배당'));
 check(!(await metrics.innerText()).includes('40좌'));
 mixed=true;
 await page.reload();
 await visible('#metrics');
 check((await metrics.innerText()).includes('출자 · 펀딩'));
 check((await metrics.innerText()).includes('누적 배당 · 펀딩 이자'));
 check((await metrics.innerText()).includes('16,000원'));
 await noOverflow();
 await page.locator('#report-open').click();
 await page.getByText('선택 연도 펀딩 이자 지급분(세후)',{exact:true}).waitFor();
 await page.locator('#report button').last().click();
 await page.locator('[data-tab=promo]').click();
 await page.getByText(post.title,{exact:true}).waitFor();
 await page.getByText(post.title,{exact:true}).click();
 await page.getByRole('button',{name:'가입 및 펀딩 참여 ↗',exact:true}).click();
 const signup=page.getByRole('dialog',{name:'가입 및 시민펀딩 참여 안내'});
 eq(await signup.locator('li').count(),3);
 eq(await signup.getByRole('link').getAttribute('href'),join);
 eq(await page.locator('a[href="'+apply+'"]').count(),0);
 approved=true;
 await page.reload();
 await visible('#metrics');
 await page.locator('[data-tab=promo]').click();
 await page.getByText(post.title,{exact:true}).click();
 const link=page.locator('a[href="'+apply+'"]').first();
 await link.waitFor();
 eq(await link.isVisible(),true);
 eq(errors.join('\n'),'','no relevant browser errors');
 await context.close();
 console.log('PASS Chrome '+width+' funding ledger, retry, CSV, KPI, report and gated CTA');
}
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});
 try{for(const width of [1280,390])await test(browser,width);console.log(n+' assertions');}
 finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
