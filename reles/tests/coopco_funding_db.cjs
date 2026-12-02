const assert=require('node:assert/strict');
const {execFile,execFileSync}=require('node:child_process');
const {promisify}=require('node:util');
const {randomUUID}=require('node:crypto');
const call=promisify(execFile);
const base=['-XqAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p',process.env.FUNDING_PG_PORT||'55578','-d',process.env.FUNDING_PG_DB||'funding_full'];
const A='a0000000-0000-0000-0000-000000000000',B='b0000000-0000-0000-0000-000000000000';
const U='10000000-0000-0000-0000-000000000001',V='10000000-0000-0000-0000-000000000002',W='10000000-0000-0000-0000-000000000003';
const literal=x=>"'"+String(x).replaceAll("'","''")+"'";
const j=x=>literal(JSON.stringify(x))+'::jsonb';
const sql=(q)=>execFileSync('psql',[...base,'-c',q],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const prefix=(actor,coop,role)=>"set test.actor="+literal(actor)+";set test.coop="+literal(coop)+";set test.role="+literal(role)+";";
const source=(q,actor=U,coop=A,role='accounting.edit')=>prefix(actor,coop,role)+'set role authenticated;'+q;
const as=(q,actor,coop,role)=>sql(source(q,actor,coop,role));
const decode=(q,...args)=>JSON.parse(as('select '+q+';',...args));
const failed=(cb,pattern)=>assert.throws(cb,e=>e.status===1&&pattern.test(e.stderr.replaceAll('insufficient_privilege','permission denied')));
const market={coop_id:A,category:'시민펀딩 모집',title:'합성 시민펀딩',summary:'실제 모집 아님',
  is_published:false,body_blocks:[],cta_preset:'funding',funding_terms:{annual_rate_pct:5,term_years:2,repayment_method:'bullet',payout_cycle:'annual'}};
const fakeJoin='https://www.yonginsolar.kr/funding-test-join',fakeApply='https://www.yonginsolar.kr/funding-test-apply';
const save=(post)=>decode('coopco_promo_admin_save_post('+j(post)+')',U,A,'site.admin');
const update=(p,value)=>save({id:p.id,expected_updated_at:p.updated_at,...value});
const promo=(actor,coop)=>decode('coopco_list_promo_posts()',actor,coop,'');
const tenantVal=id=>literal(id)+'::uuid';
const fundProduct=p=>decode('coop_funding_save_product('+j(p)+')');
const ledger=()=>decode('coop_funding_list_contracts()');
const record=(id,key,data)=>'select coop_funding_record_payment('+tenantVal(id)+','+tenantVal(key)+','+j(data)+');';
(async()=>{
  assert.equal(sql('select enabled or phone_otp_enabled from private.coopco_external_launch'),'f');
  assert.equal(sql("select count(*) from coops where coop_legal_type<>'general'"),'0');
  assert.equal(sql("select count(*) from pg_class where relname in ('coop_funding_products','coop_funding_contracts','coop_funding_payments','coop_funding_contract_events','coop_funding_publish_configs','coopco_external_funding_items') and relrowsecurity"),'6');
  assert.equal(sql("select has_table_privilege('authenticated','public.coop_funding_contracts','select')"),'f');
  assert.equal(decode('coop_funding_context()').allowed,false);
  sql(prefix(U,A,'platform')+"update coops set coop_legal_type='social' where id="+tenantVal(A));
  assert.equal(decode('coop_funding_context()').allowed,true);
  assert.equal(decode('coop_funding_context()',V,B).allowed,false);
  assert.equal(decode('coop_funding_context()',U,A,'site.admin').allowed,false);
  failed(()=>as('select * from coop_funding_payments;'),/permission denied/);
  const terms={product_name:'합성 분할',annual_rate_pct:'5.00',term_years:2,repayment_method:'equal_p',payout_cycle:'monthly'};
  failed(()=>fundProduct({...terms,payout_cycle:'maturity'}),/check constraint/);
  const p=fundProduct(terms), m=decode("coop_funding_find_members('가상 A')")[0];
  assert.equal(decode("coop_funding_find_members('가상 C')").length,0);
  const create=(member,key=randomUUID())=>decode('coop_funding_create_contract('+tenantVal(p.id)+','+tenantVal(member)+',3000000,\'2026-01-31\','+tenantVal(key)+')');
  failed(()=>create(sql('select id from coop_members where auth_user_id='+tenantVal(V))),/permission denied/);
  failed(()=>create(sql('select id from coop_members where auth_user_id='+tenantVal(W))),/permission denied/);
  const request=randomUUID(),a=create(m.id,request);
  assert.equal(create(m.id,request).id,a.id);
  assert.equal(a.maturity_date,'2028-01-30');
  const f=ledger()[0];
  const data={payment_kind:'installment',payment_date:'2026-06-01',installment_no:1,principal_paid:'200000',gross_interest:'12500',
    national_income_tax:'3125',local_income_tax:'312',net_amount:'209063',agreement_confirmed:true,
    tax_confirmed_note:'합성 약정 및 세액 확인',expected_updated_at:f.updated_at};
  failed(()=>as(record(f.id,randomUUID(),{...data,local_income_tax:null})),/FUNDING_INVALID_AMOUNT/);
  failed(()=>as(record(f.id,randomUUID(),{...data,agreement_confirmed:false})),/FUNDING_PAYMENT_CONFIRMATION_REQUIRED/);
  failed(()=>as(record(f.id,randomUUID(),{...data,net_amount:'1'})),/check constraint/);
  const key=randomUUID();
  const parallel=await Promise.all([1,2].map(()=>call('psql',[...base,'-c',source(record(f.id,key,data))])));
  assert.equal(JSON.parse(parallel[0].stdout.trim()).id,JSON.parse(parallel[1].stdout.trim()).id);
  assert.equal(ledger()[0].remaining_principal,2800000);
  assert.equal(sql('select count(*) from coop_funding_payments'),'1');
  failed(()=>as(record(f.id,randomUUID(),{...data,expected_updated_at:ledger()[0].updated_at})),/FUNDING_INVALID_INSTALLMENT/);
  const ext=(range,turn=randomUUID())=>'coop_funding_update_status('+tenantVal(f.id)+','+tenantVal(turn)+','+j(range)+')';
  const confirmation={new_maturity_date:'2030-01-30',applied_annual_rate_pct:'4.25',extension_basis_note:'합성 연장 약정',
    expected_updated_at:ledger()[0].updated_at};
  failed(()=>decode(ext({...confirmation,new_maturity_date:'2028-01-30'})),/FUNDING_INVALID_EXTENSION/);
  const extensionKey=randomUUID();
  assert.equal(decode(ext(confirmation,extensionKey)).id,decode(ext(confirmation,extensionKey)).id);
  assert.equal(sql("select previous_maturity_date||':'||previous_rate_pct||':'||applied_rate_pct from coop_funding_contract_events"),'2028-01-30:5.00:4.25');
  const end={...data,expected_updated_at:ledger()[0].updated_at,payment_kind:'early_cancel',installment_no:null,
    payment_date:'2026-07-01',principal_paid:'2800000',gross_interest:'0',national_income_tax:'0',local_income_tax:'0',
    net_amount:'2791000',early_cancel_rate_pct:'0',basis_note:'합성 해지 확인',prior_interest_deduction:'9000'};
  failed(()=>as(record(f.id,randomUUID(),end)),/FUNDING_PRIOR_INTEREST_REQUIRED/);
  as(record(f.id,randomUUID(),{...end,prior_interest_settlement:'deduct_excess_from_principal'}));
  assert.equal(ledger()[0].status,'cancelled');assert.equal(ledger()[0].remaining_principal,0);
  const row={contract_code:'TEST-A',member_no:m.member_no,principal_amount:'3000000',remaining_principal:'3000000',
    start_date:'2026-01-01',maturity_date:'2027-12-31',status:'active'};
  const bulk=(rows,history=[],pNote=null,preview=true)=>decode('coop_funding_bulk_import('+
    tenantVal(p.id)+','+j(rows)+','+j(history)+','+(pNote?literal(pNote):'null')+','+String(preview)+')');
  assert.equal(bulk([{...row,contract_code:''}]).rows[0].status,'invalid');
  assert.equal(bulk([{...row,remaining_principal:'2600000'}]).rows[0].reason,'FUNDING_IMPORT_OPENING_REQUIRED');
  assert.equal(bulk([row,row]).rows.every(r=>r.status==='invalid'),true);
  assert.equal(bulk([row,{...row,contract_code:'TEST-B'}]).rows.every(r=>r.status==='valid'),true);
  assert.equal(ledger().length,1);
  assert.equal(bulk([row,{...row,contract_code:'TEST-B'}],[],null,false).applied_count,2);
  assert.equal(bulk([row,{...row,contract_code:'TEST-B'}],[],null,false).rows.every(r=>r.status==='exists'),true);
  const moving={...row,contract_code:'TEST-C',remaining_principal:'2500000'};
  const history={contract_code:'TEST-C',payment_kind:'installment',installment_no:'1',payment_date:'2026-01-31',
    principal_paid:'500000',gross_interest:'1000',national_income_tax:'250',local_income_tax:'25',net_amount:'500725'};
  assert.equal(bulk([moving],[history],'합성 지급대장',false).applied_count,1);
  assert.equal(ledger().find(x=>x.contract_code==='TEST-C').next_installment,2);
  assert.equal(decode('coopco_get_my_dashboard(false,false)')[0].funding_balance,8500000);
  assert.equal(decode('coopco_get_my_dashboard(false,false)')[0].funding_interest_net,9788);
  assert.equal(decode('coopco_get_my_dashboard(false,false)',V,B)[0].funding_balance,undefined);
  assert.equal(decode('coopco_get_annual_report(2025,false,false)')[0].funding_interest_net,0);
  assert.equal(decode('coopco_get_annual_report(2026,false,false)')[0].funding_national_tax,3375);

  const draft=save(market);
  failed(()=>update(draft,{is_published:true}),/FUNDING_PUBLICATION_CONFIG_REQUIRED/);
  failed(()=>save({...market,funding_terms:{annual_rate_pct:5,term_years:2,repayment_method:'equal_p',payout_cycle:'maturity'}}),/FUNDING_INVALID_TERMS/);
  const ordinary=save({...market,category:'교육·행사·견학',cta_preset:'none',funding_terms:null,is_published:true});
  assert.equal(ordinary.is_published,true);
  const cfg=(apply=fakeApply,enabled=true)=>'to_jsonb(coop_funding_confirm_publication('+tenantVal(A)+','+literal('합성 승인 근거')+','+
    literal(fakeJoin)+','+literal(apply)+','+String(enabled)+'))';
  failed(()=>decode(cfg(),U,A,'site.admin'),/permission denied/);
  failed(()=>decode(cfg('https://x.example.kr/apply'),U,A,'platform'),/FUNDING_PUBLICATION_CONFIG_REQUIRED/);
  failed(()=>decode(cfg('https://hcrec.kr/membermanage#extra-capital'),U,A,'platform'),/FUNDING_PUBLICATION_CONFIG_REQUIRED/);
  assert.equal(decode(cfg(),U,A,'platform'),true);
  const posted=update(draft,{is_published:true});
  for(const [user,tenant,approved] of [[U,A,true],[V,B,false],[W,A,false]]){
    as('select coopco_set_promo_opt_in(true);',user,tenant,'');
    const item=promo(user,tenant).items.find(x=>x.id===posted.id);
    assert.equal(item.is_approved_member,approved);
    assert.equal(Object.hasOwn(item,'funding_apply_url'),approved);
    if(approved) assert.equal(item.funding_apply_url,fakeApply);
    assert.equal(item.member_join_url,fakeJoin);
    assert.equal(item.apply_enabled,false);
  }
  decode(cfg(fakeApply,false),U,A,'platform');
  assert.equal(promo(U,A).items.some(x=>x.id===posted.id),false);
  assert.equal(promo(U,A).items.some(x=>x.id===ordinary.id),true);
  assert.equal(sql('select enabled or phone_otp_enabled from private.coopco_external_launch'),'f');
  console.log('PASS funding ledger, bulk history, concurrent retry, actual tax split, year boundary and publication isolation');
})().catch(e=>{console.error(e.stderr||e);process.exitCode=1;});
