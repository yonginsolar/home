-- Run only against a disposable PostgreSQL database with the v1 baseline + v2 migration.
begin;
set local timezone='UTC';
set local test.coop='11111111-1111-4111-8111-111111111111';
set local test.public_coop='11111111-1111-4111-8111-111111111111';
set local test.actor='11111111-1111-4111-8111-000000000001';
set local test.admin='yes';

create temp table fixture_ids(key text primary key, id uuid);
insert into fixture_ids values
 ('a','11111111-1111-4111-8111-111111111111'),('b','22222222-2222-4222-8222-222222222222'),
 ('batch','91111111-1111-4111-8111-111111111111'),('hidden','92222222-2222-4222-8222-222222222222');
insert into fixture_ids
 select key, ('11111111-1111-4111-8111-'||lpad(n::text,12,'0'))::uuid
 from (values ('actor_root',1),('actor_company',2),('actor_unrelated',3),('actor_inactive',4),('m_root',11),
  ('m_company',12),('m_nonprofit',13),('m_sole',14),('m_gov',15),('m_small',16),('m_missing',17),
  ('m_foreign_tenant',18),('m_inactive',19),('m_historic',20)) f(key,n);
create function pg_temp.id(text) returns uuid language sql stable as $$select id from fixture_ids where key=$1$$;
create function pg_temp.check_that(actual boolean, label text) returns void language plpgsql as $$
begin if actual is distinct from true then raise exception 'FAILED: %',label; end if; end $$;

insert into public.coops values (pg_temp.id('a'),'합성 A 조합',true),(pg_temp.id('b'),'합성 B 조합',true);
insert into public.coop_members (id,coop_id,member_id,name,member_type,business_number,corp_number,auth_user_id,manager_id,status)
 values
 (pg_temp.id('m_root'),pg_temp.id('a'),'N1','합성 개인','개인',null,null,pg_temp.id('actor_root'),null,'정상'),
 (pg_temp.id('m_company'),pg_temp.id('a'),'N2','합성 영리법인','단체','001-81-23456','010111-1234567',pg_temp.id('actor_company'),pg_temp.id('m_root'),'정상'),
 (pg_temp.id('m_nonprofit'),pg_temp.id('a'),'N3','합성 비영리법인','단체','001-82-23456',null,null,pg_temp.id('m_root'),'active'),
 (pg_temp.id('m_sole'),pg_temp.id('a'),'N4','합성 개인사업자','단체','001-65-23456',null,null,null,'정상'),
 (pg_temp.id('m_gov'),pg_temp.id('a'),'N5','합성 국가기관','단체','001-83-23456',null,null,null,'정상'),
 (pg_temp.id('m_small'),pg_temp.id('a'),'N6','합성 소액','개인',null,null,null,null,'정상'),
 (pg_temp.id('m_missing'),pg_temp.id('a'),'N7','합성 번호 미확인','단체',null,null,null,null,'정상'),
 (pg_temp.id('m_foreign_tenant'),pg_temp.id('b'),'N2','합성 B 영리법인','단체','002-81-23456','010111-1240000',null,pg_temp.id('m_root'),'정상'),
 (pg_temp.id('m_inactive'),pg_temp.id('a'),'N8','합성 탈퇴 단체','단체','001-81-00001',null,pg_temp.id('actor_inactive'),pg_temp.id('m_root'),'탈퇴'),
 (pg_temp.id('m_historic'),pg_temp.id('a'),'N9','합성 기존 법인','단체','001-81-99999',null,null,pg_temp.id('m_root'),'정상');

insert into public.coop_dividend_batches(id,coop_id,fiscal_year,title,period_start,period_end,capital_basis_start,capital_basis_end,usage_basis_start,usage_basis_end,status,payment_due_date,member_visible_at)
 select id,pg_temp.id('a'),2025,key,'2025-01-01','2025-12-31','2025-01-01','2025-12-31','2025-01-01','2025-12-31',
   'PARTIALLY_PAID','2026-01-10',case when key='batch' then '2026-01-01'::timestamptz end
 from fixture_ids where key in ('batch','hidden');

insert into public.coop_dividend_batch_items(coop_id,batch_id,member_uuid,member_no_snapshot,member_name_snapshot,
 member_type_snapshot,biz_middle_code_snapshot,business_number_snapshot,tax_classification,withholding_required,withholding_small_amount,
 capital_dividend_gross,gross_amount,income_tax_amount,local_income_tax_amount,net_amount,payment_status,paid_at)
 select m.coop_id,pg_temp.id('batch'),m.id,m.member_id,m.name,m.member_type,code,replace(m.business_number,'-',''),kind,required,small,
 gross,gross,national,local_tax,gross-national-local_tax,pay_status,paid_at::timestamptz
 from (values
 ('m_root',null,'individual',true,false,10000,1400,140,'PAID','2025-12-31 15:01:00+00'),
 ('m_company','81','domestic_for_profit_corp',false,false,30000,0,0,'PAID','2026-01-12 08:00:00+09'),
 ('m_nonprofit','82','nonprofit_or_deemed_corp',false,false,40000,0,0,'PAID','2026-01-12 08:00:00+09'),
 ('m_sole','65','sole_proprietor',true,false,20000,2800,280,'PAID','2026-01-12 08:00:00+09'),
 ('m_gov','83','government_entity',false,false,1000,0,0,'PAID','2026-01-12 08:00:00+09'),
 ('m_small',null,'individual',true,true,1000,0,0,'PAID','2026-01-12 08:00:00+09'),
 ('m_missing',null,'unclassified_override',false,false,1000,0,0,'PAID','2026-01-12 08:00:00+09')) v(key,code,kind,required,small,gross,national,local_tax,pay_status,paid_at)
 join public.coop_members m on m.id=pg_temp.id(v.key);

insert into public.coop_dividend_batch_items(coop_id,batch_id,member_uuid,member_name_snapshot,capital_dividend_gross,gross_amount,net_amount,payment_status,paid_at)
 values (pg_temp.id('a'),pg_temp.id('hidden'),pg_temp.id('m_company'),'합성 비공개 배당',111,111,111,'PAID','2026-01-10'),
        (pg_temp.id('a'),pg_temp.id('hidden'),pg_temp.id('m_historic'),'합성 미지급',222,222,222,'READY',null);
insert into public.coop_dividends values
 (pg_temp.id('a'),'N2',2025,'2026-01-12','PAID',30000,0,30000),
 (pg_temp.id('a'),'N9',2024,'2025-06-02','PAID',12345,0,12345);
insert into public.ref_company_info values
 (pg_temp.id('a'),'seal_url','company-seals/'||pg_temp.id('a')||'/fixture.png');
insert into public.coop_officials values
 (42,pg_temp.id('a'),'N1','active','이사','2025-01-01','2027-12-31',true,null,null,'정관 제47조','합성 이사장'),
 (43,pg_temp.id('a'),'N2','active','이사','2025-01-01','2027-12-31',true,null,null,'정관 제47조','합성 이사장');

-- Fingerprint the entire old rows, not just their amounts.
create temp table ledger_before(snapshot text);
insert into ledger_before select md5(string_agg(to_jsonb(x)::text,',' order by id)) from public.coop_dividend_batch_items x;
grant select on fixture_ids to authenticated,service_role;
set local role authenticated;
select pg_temp.check_that((select count(*)=7 from public.get_dividend_tax_ledger_rows(pg_temp.id('batch'))),'admin ledger completeness');
select pg_temp.check_that((select tax_year=2026 and payment_month='2026-01' and payment_base_date='2026-01-01'
 and hometax_recipient_type='거주자' and hometax_tax_code_guide='일반(원천징수 15.4%)'
 and business_number is null and corp_number is null from public.get_dividend_tax_ledger_rows(pg_temp.id('batch')) where member_no='N1'),'KST year boundary and ordinary resident');
select pg_temp.check_that((select business_number='0018123456' and corp_number='0101111234567' and biz_middle_code='81'
 and hometax_recipient_type='내국법인' and hometax_tax_code_guide='W(원천징수 제외 법인 · 0원)'
 and recipient_identifier_status='BUSINESS_NUMBER_ON_FILE' and net_amount=30000
 from public.get_dividend_tax_ledger_rows(pg_temp.id('batch')) where member_no='N2'),'for-profit certificate ID and W');
select pg_temp.check_that((select business_number='0018223456' and corp_number is null and withholding_required=false
 and hometax_tax_code_guide like 'W(%' from public.get_dividend_tax_ledger_rows(pg_temp.id('batch')) where member_no='N3'),'nonprofit W');
select pg_temp.check_that((select recipient_identifier_status='BUSINESS_NUMBER_ON_FILE' and hometax_recipient_type='거주자'
 and hometax_tax_code_guide='일반(원천징수 15.4%)' from public.get_dividend_tax_ledger_rows(pg_temp.id('batch')) where member_no='N4'),'sole proprietor business identifier');
select pg_temp.check_that((select count(*)=3 and bool_and(hometax_tax_code_guide not like 'W(%')
 from public.get_dividend_tax_ledger_rows(pg_temp.id('batch')) where member_no in ('N5','N6','N7')),'not W on government, small amount or unknown');
select pg_temp.check_that((select recipient_identifier_status='BUSINESS_NUMBER_CONFIRMATION_REQUIRED' from public.get_dividend_tax_ledger_rows(pg_temp.id('batch')) where member_no='N7'),'group missing business number is not a resident-registry prompt');
select pg_temp.check_that((select withholding_recipient_count=2 and withholding_gross_total=30000 and exempt_corp_recipient_count=2
 and exempt_corp_gross_total=70000 and small_amount_count=1 and gross_total=103000 and income_tax_total=4200 and local_income_tax_total=420
 and excluded_corporate_count=3 and withholding_due_date='2026-02-10' and payment_statement_due_date='2027-02-28'
 from public.get_dividend_withholding_summary(pg_temp.id('batch'))),'monthly and annual totals and cutoffs');
select pg_temp.check_that(public.member_official_dividend_available(pg_temp.id('a'),pg_temp.id('m_company')),'representative eligible');
select pg_temp.check_that(public.member_official_dividend_available(pg_temp.id('a'),pg_temp.id('m_nonprofit')),'representative of active nonprofit eligible');
select pg_temp.check_that(not public.member_official_dividend_available(pg_temp.id('b'),pg_temp.id('m_foreign_tenant')),'cross-tenant manager ID blocked');
select pg_temp.check_that(not public.member_official_dividend_available(pg_temp.id('a'),pg_temp.id('m_inactive')),'inactive group blocked');
select pg_temp.check_that((select p->>'member_type'='단체' and p->>'business_number'='0018123456' and p->>'corp_number'='0101111234567'
 and jsonb_array_length(p->'rows')=1 and (p#>>'{rows,0,domestic_corp_excluded}')='true'
 and (p#>>'{rows,0,income_tax}')='0' and (p#>>'{rows,0,local_tax}')='0'
 from (select public.member_get_dividend_payment_certificate(pg_temp.id('a'),pg_temp.id('m_company')) p) q),'portal ignores unpublished duplicate and returns exact paid result');
select pg_temp.check_that((select p->>'member_type'='개인' and not (p?'business_number') and (p#>>'{rows,0,tax}')='1540'
 from (select public.member_get_dividend_payment_certificate(pg_temp.id('a'),pg_temp.id('m_root')) p) q),'existing personal certificate intact');
select pg_temp.check_that((select (p#>>'{rows,0,domestic_corp_excluded}')='false' and p#>'{rows,0,income_tax}'='null' and p#>>'{rows,0,gross}'='12345' and jsonb_array_length(p->'rows')=1
 from (select public.member_get_dividend_payment_certificate(pg_temp.id('a'),pg_temp.id('m_historic')) p) q),'legacy paid without fictitious W or invented split');
select pg_temp.check_that(public.member_get_official_document_payload(pg_temp.id('a'),pg_temp.id('m_root'),42,'appointment')->>'role'='이사','personal appointment preserved');
select pg_temp.check_that(public.member_get_official_document_payload(pg_temp.id('a'),pg_temp.id('m_root'),42,'resign')->>'role'='이사','personal resignation preserved');
select pg_temp.check_that(not has_function_privilege('authenticated','public.member_official_private_asset(uuid,uuid,uuid,bigint,text)','execute'),'seal not directly callable by client');
select pg_temp.check_that(not has_function_privilege('authenticated','private.member_dividend_certificate_target(uuid,uuid,uuid)','execute'),'private target remains private');

set local test.actor='11111111-1111-4111-8111-000000000002';
select pg_temp.check_that(public.member_official_dividend_available(pg_temp.id('a'),pg_temp.id('m_company')),'direct group login eligible');
select pg_temp.check_that(public.member_get_dividend_payment_certificate(pg_temp.id('a'),pg_temp.id('m_company'))->>'member_type'='단체','direct group certificate');
do $$ declare k text; begin
 foreach k in array array['appointment','resign'] loop
  begin perform public.member_get_official_document_payload(pg_temp.id('a'),pg_temp.id('m_company'),43,k);
    raise exception 'corporate personal document permitted'; exception when insufficient_privilege then null; end;
 end loop;
end $$;
set local test.actor='11111111-1111-4111-8111-000000000003';
set local test.admin='no';
select pg_temp.check_that(not public.member_official_dividend_available(pg_temp.id('a'),pg_temp.id('m_company')),'unrelated member denied');
do $$ begin
 begin perform public.member_get_dividend_payment_certificate(pg_temp.id('a'),pg_temp.id('m_company')); raise exception 'unrelated payload permitted';
 exception when insufficient_privilege then null;end;
 begin perform public.member_get_dividend_payment_certificate(pg_temp.id('b'),pg_temp.id('m_foreign_tenant')); raise exception 'foreign payload permitted';
 exception when insufficient_privilege then null;end;
 begin perform public.get_dividend_tax_ledger_rows(pg_temp.id('batch')); raise exception 'nonadmin tax export permitted';
 exception when raise_exception then if SQLERRM<>'DIVIDEND_ADMIN_REQUIRED' then raise; end if; end;
end $$;

set local role service_role;
select pg_temp.check_that(public.member_official_private_asset(pg_temp.id('a'),pg_temp.id('m_company'),pg_temp.id('actor_root'),null,'dividend_seal')
 like 'company-seals/%','service validates manager and paid before serving the seal');
do $$ begin
 begin perform public.member_official_private_asset(pg_temp.id('a'),pg_temp.id('m_company'),pg_temp.id('actor_unrelated'),null,'dividend_seal');
 raise exception 'seal given to unrelated member'; exception when insufficient_privilege then null; end;
 begin perform public.member_official_private_asset(pg_temp.id('a'),pg_temp.id('m_company'),pg_temp.id('actor_company'),43,'seal');
 raise exception 'group appointment seal given'; exception when insufficient_privilege then null; end;
end $$;

set local role authenticated;
set local test.actor='11111111-1111-4111-8111-000000000001';
set local test.admin='yes';
create temp table import_check(data jsonb);
insert into import_check select public.create_members_secure_batch('v2-workbook-fixture',
 '[{"row_no":2,"member_id":"Q1","name":"예시 개인"},{"row_no":3,"member_id":"8960-0924-3251","name":"이름 변경"},
   {"row_no":4,"member_id":"Q3","name":"양식 테스트 정상 조합원","member_type":"개인"},
   {"row_no":5,"member_id":"Q4","name":"예시 단체연구소","member_type":"단체"}]');
select pg_temp.check_that((select data->>'success_count'='2' and data->>'failure_count'='2'
 and data#>>'{items,0,message}'='MEMBER_WORKBOOK_TEMPLATE_EXAMPLE'
 and data#>>'{items,1,hint}'='양식 예시 행 (자동 제외)' from import_check),'direct standalone row reject without losing good rows');

do $$
declare a uuid:=pg_temp.id('a');s jsonb:='[{"row_no":3,"name":"예시 단체","member_id":"QX"}]';k uuid:=gen_random_uuid(); act text;
begin
 foreach act in array array['preview','apply'] loop
  begin perform public.member_workbook_admin(act,a,jsonb_build_object('members',s,'payments','[]'::jsonb,'mode','groups','protocol','existing-capital-1'),k);
   raise exception 'example workbook accepted'; exception when invalid_parameter_value then if SQLERRM<>'MEMBER_WORKBOOK_TEMPLATE_EXAMPLE' then raise;end if;end;
  begin perform public.capital_import_admin(act,a,s,k);
   raise exception 'example capital accepted'; exception when invalid_parameter_value then if SQLERRM<>'MEMBER_WORKBOOK_TEMPLATE_EXAMPLE' then raise;end if;end;
  begin perform public.capital_member_matching_admin(act,a,'capital',jsonb_build_object('source',s,'choices','{}'::jsonb),k);
   raise exception 'example capital via matching accepted'; exception when invalid_parameter_value then if SQLERRM<>'MEMBER_WORKBOOK_TEMPLATE_EXAMPLE' then raise;end if;end;
  begin perform public.member_bank_fill_admin(act,a,pg_temp.id('actor_root'),s,k);
   raise exception 'example account fill accepted'; exception when invalid_parameter_value then if SQLERRM<>'MEMBER_WORKBOOK_TEMPLATE_EXAMPLE' then raise;end if;end;
  begin perform public.member_bank_import_admin(act,a,pg_temp.id('actor_root'),s,k);
   raise exception 'example account import accepted'; exception when invalid_parameter_value then if SQLERRM<>'MEMBER_WORKBOOK_TEMPLATE_EXAMPLE' then raise;end if;end;
 end loop;
end $$;
reset role;
select pg_temp.check_that((select snapshot=(select md5(string_agg(to_jsonb(x)::text,',' order by id)) from public.coop_dividend_batch_items x) from ledger_before),'old financial records unchanged');
select pg_temp.check_that((select count(*)=2 from public.coop_members where member_id in ('Q1','Q3','Q4','QX','8960-0924-3251')),'only genuine imports exist');
select pg_temp.check_that(md5(pg_get_functiondef('private.member_official_self(uuid,uuid,uuid)'::regprocedure))='85ed342fba166e845bc4575697e719b0','personal guard code unchanged');
rollback;
