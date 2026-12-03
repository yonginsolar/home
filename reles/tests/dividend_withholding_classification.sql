\set ON_ERROR_STOP on
-- Local-only fixture: production-shaped dividend tables/RPCs, stubbed auth and capital basis.
begin;
set local test.coop = '00000000-0000-0000-0000-000000000001';
set local test.actor = '00000000-0000-0000-0000-000000000015';
set local test.admin = 'yes';
create function pg_temp.assert(p boolean, note text) returns void language plpgsql as $$
begin if p is not true then raise exception 'assertion failed: %',note; end if; end; $$;
create temp table cases(code text, member_type text, biz text, tax_class text, expected_apply boolean);
insert into cases values
 ('personal','개인',null,'individual',true), ('01','단체','123-01-00001','sole_proprietor',true),
 ('65','단체','123-65-00001','sole_proprietor',true), ('79','단체','123-79-00001','sole_proprietor',true),
 ('90','단체','123-90-00001','sole_proprietor',true), ('99','단체','123-99-00001','sole_proprietor',true),
 ('80','단체','123-80-00001','unincorporated_group',true), ('89','단체','123-89-00001','unincorporated_group',true),
 ('81','단체','123-81-00001','domestic_for_profit_corp',false), ('85','단체','123-85-00001','domestic_for_profit_corp',false),
 ('86','단체','123-86-00001','domestic_for_profit_corp',false), ('87','단체','123-87-00001','domestic_for_profit_corp',false),
 ('88','단체','123-88-00001','domestic_for_profit_corp',false), ('82','단체','123-82-00001','nonprofit_or_deemed_corp',false),
 ('83','단체','123-83-00001','government_entity',false),
 ('84','단체','123-84-00001','foreign_corp_review',null),
 ('missing','단체',null,'missing_or_invalid_biz_no',null),
 ('invalid','단체','123A8100001','missing_or_invalid_biz_no',null),
 ('00','단체','123-00-00001','missing_or_invalid_biz_no',null);
select pg_temp.assert(bool_and(c.tax_classification=t.tax_class and
   c.withholding_required is not distinct from t.expected_apply and c.review_required=(t.expected_apply is null)), 'all classification cases')
from cases t cross join lateral public.dividend_classify_withholding(t.member_type,t.biz)c;
select pg_temp.assert((select small_amount and income_tax=0 and local_tax=0 from private.dividend_withholding_amounts(7142,true,.14,.014,'FLOOR_WON')),
 'national tax under 1000, both zero');
select pg_temp.assert((select not small_amount and income_tax=1000 and local_tax=100 from private.dividend_withholding_amounts(7143,true,.14,.014,'FLOOR_WON')),
 'tax at 1000 is withheld');
select pg_temp.assert((select small_amount and income_tax=0 and local_tax=0 from private.dividend_withholding_amounts(7142.8,true,.14,.014,'ROUND_WON')),
 'rounding cannot turn calculated tax below 1000 into withholding');
select pg_temp.assert((select income_tax_amount=700 and local_income_tax_amount=70 and net_amount=4230 and tax_classification is null
  from public.coop_dividend_batch_items where id='00000000-0000-0000-0000-000000000098'), 'historical paid pre-migration values');
select pg_temp.assert((select recipient_count=1 and legacy_recipient_count=1 and income_tax_total=700 and net_total=4230
  from public.get_dividend_withholding_summary('00000000-0000-0000-0000-000000000099')), 'historical tax export');

insert into public.coop_members(id,coop_id,member_id,name,member_type,business_number,basis,bank_name,account_number,account_holder)
  select gen_random_uuid(),public.get_my_coop_id(),code,'Synthetic '||code,member_type,biz,100000,'가상은행','000001','가상예금주' from cases;
insert into public.coop_member_bank_account_history(coop_id,member_uuid,effective_at,bank_name,account_number_encrypted,account_holder)
  select coop_id,id,'2026-01-01',bank_name,account_number,account_holder from public.coop_members;
insert into public.coop_dividend_batches(id,coop_id,fiscal_year,title,period_start,period_end,capital_basis_start,
 capital_basis_end,usage_basis_start,usage_basis_end,status,capital_dividend_pool,usage_dividend_pool,capital_calculation_method)
values('00000000-0000-0000-0000-000000000050',public.get_my_coop_id(),2026,'synthetic',
 '2026-01-01','2026-12-31','2026-01-01','2026-12-31','2026-01-01','2026-12-31','DRAFT',95000,76000,'WEIGHTED_DAILY');
insert into public.coop_reward_ledger(coop_id,source_kind,member_uuid,member_name_snapshot,eligible_amount,status,occurred_at)
select coop_id,'MANUAL',id,name,4000,'APPROVED','2026-03-01' from public.coop_members;
select public.calculate_capital_dividend_batch('00000000-0000-0000-0000-000000000050');
select pg_temp.assert(count(*)=19 and bool_and(i.tax_classification=c.tax_class and i.gross_amount=5000 and
 i.income_tax_amount=0 and i.local_income_tax_amount=0 and i.withholding_small_amount=(c.expected_apply is true)), 'capital per class')
from public.coop_dividend_batch_items i join cases c on i.member_no_snapshot=c.code;
select public.set_dividend_item_withholding_override(batch_id,id,false,'합성 수동 지정')
  from public.coop_dividend_batch_items where member_no_snapshot='65';
select public.calculate_usage_dividend_batch('00000000-0000-0000-0000-000000000050');
select pg_temp.assert(count(*)=19 and bool_and(i.gross_amount=9000 and
 i.withholding_review_required=(c.expected_apply is null) and
 i.income_tax_amount=case when c.expected_apply is true and c.code<>'65' then 1260 else 0 end and
 i.local_income_tax_amount=case when c.expected_apply is true and c.code<>'65' then 126 else 0 end), 'combined usage: tax boundary and override')
from public.coop_dividend_batch_items i join cases c on i.member_no_snapshot=c.code;

do $$
declare b uuid := '00000000-0000-0000-0000-000000000050'; item uuid; old_coop text := current_setting('test.coop');
begin
  select id into item from public.coop_dividend_batch_items where batch_id=b and member_no_snapshot='84';
  begin perform public.set_dividend_item_withholding_override(b,item,false,'잘못된 우회');
    raise exception 'foreign override bypass'; exception when sqlstate 'PT409' then null; end;
  perform set_config('test.coop','00000000-0000-0000-0000-000000000002',true);
  begin perform public.set_dividend_item_withholding_override(b,item,false,'타 조합');
    raise exception 'cross cooperative bypass'; exception when insufficient_privilege then null; end;
  perform set_config('test.coop',old_coop,true); perform set_config('test.admin','no',true);
  begin perform public.set_dividend_item_withholding_override(b,item,false,'권한 없음');
    raise exception 'non-admin bypass'; exception when insufficient_privilege then null; end;
  perform set_config('test.admin','yes',true);
end $$;

select public.set_dividend_item_withholding_override(batch_id,id,null,'합성 비거주 확인','nonresident')
  from public.coop_dividend_batch_items where member_no_snapshot='personal';
select pg_temp.assert((select tax_classification='nonresident_review' and withholding_review_required from public.coop_dividend_batch_items where member_no_snapshot='personal'), 'nonresident forced review');
select public.set_dividend_item_withholding_override(batch_id,id,null,'합성 거주 확인','resident')
  from public.coop_dividend_batch_items where member_no_snapshot='personal';
select public.set_dividend_item_withholding_override(batch_id,id,true,'합성 근거 확인')
  from public.coop_dividend_batch_items where member_no_snapshot in ('missing','invalid','00');
update public.coop_dividend_batches set status='GENERAL_MEETING_APPROVED',minutes_doc_id=gen_random_uuid(),
 general_meeting_date='2026-04-01',approved_at=now() where id='00000000-0000-0000-0000-000000000050';
do $$
declare b uuid := '00000000-0000-0000-0000-000000000050';
begin
  begin perform public.finalize_dividend_batch(b,'2026-04-10');
    raise exception 'finalize escaped foreign guard'; exception when sqlstate 'PT409' then null; end;
  begin perform public.finalize_dividend_batch_with_payment_policy(b,'2026-04-10',null);
    raise exception 'policy finalize escaped foreign guard'; exception when sqlstate 'PT409' then null; end;
  begin perform public.prepare_dividend_payment_run(b);
    raise exception 'payment slipped through'; exception when raise_exception then
    if sqlerrm<>'DIVIDEND_PAYMENT_BATCH_NOT_FOUND_OR_NOT_READY' then raise;end if; end;
end $$;
-- Correct a synthetic mistyped business number; do not override an actual foreign corporation.
update public.coop_members set business_number='123-81-00001' where member_id='84';
select public.set_dividend_item_withholding_override('00000000-0000-0000-0000-000000000050',null,null,null);
select public.finalize_dividend_batch_with_payment_policy('00000000-0000-0000-0000-000000000050','2026-04-10',null);
select pg_temp.assert(recipient_count=19 and withholding_recipient_count=10 and excluded_recipient_count=9 and
 excluded_corporate_count=8 and excluded_corporate_gross_total=72000 and
 income_tax_total=12600 and local_income_tax_total=1260 and net_total=157140, 'classified summary and tax totals')
from public.get_dividend_withholding_summary('00000000-0000-0000-0000-000000000050');
select pg_temp.assert(count(*)=19 and sum(net_amount)=157140 and bool_and(net_amount=gross_amount-income_tax_amount-local_income_tax_amount)
 and count(*) filter (where recipient_identifier_status='BUSINESS_NUMBER_ON_FILE')=15, 'tax ledger and identifiers')
from public.get_dividend_tax_ledger_rows('00000000-0000-0000-0000-000000000050');
select pg_temp.assert(count(*)=19 and sum(transfer_amount)=157140, 'bank preview totals')
from public.get_dividend_bank_transfer_rows('00000000-0000-0000-0000-000000000050');
select (public.prepare_dividend_payment_run('00000000-0000-0000-0000-000000000050',p_request_key=>'fixture') ->> 'payment_run_id') as run \gset
select pg_temp.assert(count(*)=19 and sum(transfer_amount)=157140 and sum(gross_amount)=171000 and
 bool_and(transfer_amount=gross_amount-income_tax_amount-local_income_tax_amount),'actual bank file run totals')
from public.get_dividend_payment_run_rows(:'run'::uuid);

set local role authenticated;
do $$
begin
  begin update public.coop_dividend_batch_items set withholding_review_required=false where true;
    raise exception 'raw item update permitted'; exception when insufficient_privilege then null;end;
  begin update public.coop_dividend_batches set status='FINALIZED' where true;
    raise exception 'raw batch update permitted'; exception when insufficient_privilege then null;end;
end $$;
reset role;
rollback;
\echo PASS: classification, tax thresholds, preservation, calculation, review, permissions, and bank/tax output
