insert into public.coopco_promo_posts(coop_id,category,title,summary,target_url,is_published,ends_at) values
 ('10000000-0000-0000-0000-000000000001','SYNTHETIC','PUBLISHED','TEST','https://example.org/',true,null),
 ('10000000-0000-0000-0000-000000000001','SYNTHETIC','DRAFT','TEST',null,false,null),
 (null,'SYNTHETIC','EXPIRED','TEST',null,true,current_date-1);
set role authenticated;
select set_config('test.auth_user','11000000-0000-0000-0000-000000000001',false);
do $$
declare v jsonb;
begin
  if public.coopco_list_promo_posts() is distinct from '{"opt_in":false,"consented_at":null,"items":[]}'::jsonb
    then raise exception 'nonconsenting response';end if;
  if exists(select 1 from public.coopco_promo_posts) then raise exception 'direct source visibility';end if;
  v:=public.coopco_set_promo_opt_in(true);
  if v->>'consented_at' is null or jsonb_array_length(public.coopco_list_promo_posts()->'items')<>1 then
    raise exception 'consent, expiry or publication';end if;
  v:=public.coopco_set_promo_opt_in(false);
  if v->>'revoked_at' is null or jsonb_array_length(public.coopco_list_promo_posts()->'items')<>0 then
    raise exception 'revocation';end if;
  if has_function_privilege(current_user,'public.coopco_handoff_consume_internal(text,text,text,text,text,text,uuid)','execute') then
    raise exception 'privileged consume callable directly';end if;
end $$;
reset role;
do $$
declare
 v_user uuid:='11000000-0000-0000-0000-000000000001';
 v_sid uuid:='60000000-0000-0000-0000-000000000001';
 v_state text:=repeat('S',43);
 v_verifier text:=repeat('V',43);
 v_challenge text:=translate(encode(sha256(convert_to(v_verifier,'UTF8')),'base64'),'+/=','-_');
begin
  if public.coopco_handoff_issue_internal(v_user,v_sid,'https://other.test','https://coopco.kr','/coopco-connect',v_challenge,v_state,repeat('a',64)) then
    raise exception 'bad origin allowed';end if;
  if public.coopco_handoff_issue_internal(v_user,v_sid,'https://hcrec.kr','https://coopco.kr','/unsafe',v_challenge,v_state,repeat('a',64)) then
    raise exception 'bad path allowed';end if;
  if not public.coopco_handoff_issue_internal(v_user,v_sid,'https://hcrec.kr','https://coopco.kr','/coopco-connect',v_challenge,v_state,repeat('a',64)) then
    raise exception 'active source refused';end if;
  if public.coopco_handoff_consume_internal(repeat('a',64),'https://hcrec.kr','https://coopco.kr','/coopco-connect',repeat('X',43),v_state,null) is not null then
    raise exception 'invalid verifier accepted';end if;
  if public.coopco_handoff_consume_internal(repeat('a',64),'https://hcrec.kr','https://coopco.kr','/coopco-connect',v_verifier,v_state,'22000000-0000-0000-0000-000000000001') is not null then
    raise exception 'other account overwritten';end if;
  if public.coopco_handoff_consume_internal(repeat('a',64),'https://hcrec.kr','https://coopco.kr','/coopco-connect',v_verifier,v_state,null) is distinct from v_user then
    raise exception 'valid consume refused';end if;
  if public.coopco_handoff_consume_internal(repeat('a',64),'https://hcrec.kr','https://coopco.kr','/coopco-connect',v_verifier,v_state,null) is not null then
    raise exception 'replayed code';end if;
  if not public.coopco_handoff_issue_internal(v_user,v_sid,'https://hcrec.kr','https://coopco.kr','/coopco-connect',v_challenge,v_state,repeat('b',64)) then
    raise exception 'active second issue refused';end if;
  update private.coopco_handoff_codes
    set issued_at=statement_timestamp()-interval '31 seconds',expires_at=statement_timestamp()-interval '1 second'
    where code_hash=decode(repeat('b',64),'hex');
  if public.coopco_handoff_consume_internal(repeat('b',64),'https://hcrec.kr','https://coopco.kr','/coopco-connect',v_verifier,v_state,null) is not null then
    raise exception 'expired code consumed';end if;
end $$;
select 'promo and handoff policy assertions passed' as result;
