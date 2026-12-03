-- Approved one-time cleanup: two October election QA profiles, their two restricted
-- membership-term rows, and their two empty automatic account histories. No Auth deletes.
set local lock_timeout='3s';
set local statement_timeout='15s';
set local timezone='UTC';
do $cleanup$
declare
 c constant uuid:='a4e65bb0-aa8e-4cef-a895-cd7865a67fef';
 a constant uuid:='e4a11490-7c88-43ff-9c6b-b010a98f65dc';
 b constant uuid:='07e99e55-bc64-432c-828d-66817d80c0d6';
 member_ids constant uuid[]:=array[a,b];
 member_nos constant text[]:=array['QA-ELECT-20261019-B','QA-ELECT-20261019-C'];
 bank_ids constant uuid[]:=array['b6e116dd-b5e2-4752-8c92-4aa4dd2dcb07'::uuid,'a83724ff-b7a2-447c-8011-2f01e463ab6e'::uuid];
 term_ids constant bigint[]:=array[378,379];
 auth_ids uuid[];
 n bigint;
 f record;
 pred text;
 occupied boolean;
begin
 -- Lock the source rows (FK inserts cannot race the cleanup) and the handful of
 -- legacy textual lookup tables whose references aren't covered by foreign keys.
 perform 1 from public.coops where id=c and is_active and coop_name='용인모두의햇빛협동조합' for share;
 if not found then raise exception 'ELECTION_QA_COOP_CHANGED';end if;
 perform 1 from public.coop_members where id=any(member_ids) order by id for update;
 lock table public.candidates,public.coop_officials,public.election_voters,public.ref_employees,public.ref_members,
   public.site_partners,private.member_extra_capital_payment_links in share mode;
 select count(*),array_agg(m.auth_user_id order by m.id) into n,auth_ids from public.coop_members m
 where m.coop_id=c and m.status is null and m.manager_id is null and m.member_type='개인'
   and (m.created_at at time zone 'Asia/Seoul')::date='2026-10-19'::date
   and (m.id,m.member_id,m.name) in ((a,member_nos[1],'시험용후보가'),(b,member_nos[2],'시험용후보나'))
   and exists(select from auth.users u where u.id=m.auth_user_id and lower(u.email) ~ '(qa[-_.+@]|[-_.+]qa|test[-_.+@]|[-_.+]test|elect.qa|example\.)');
 if n<>2 then raise exception 'ELECTION_QA_PROFILE_CHANGED';end if;
 if exists(select from public.coop_members m where m.auth_user_id=any(auth_ids) and not (m.id=any(member_ids)))
   or exists(select from public.ref_members t where t.member_id::text=any(member_nos||array[a::text,b::text]))
   or exists(select from public.coop_officials t where t.member_id::text=any(member_nos||array[a::text,b::text]))
   or exists(select from public.ref_employees t where t.member_id::text=any(member_nos||array[a::text,b::text]) or t.auth_user_id=any(auth_ids))
   or exists(select from public.candidates t where t.representative_member_id=any(member_nos||array[a::text,b::text]))
   or exists(select from public.election_voters t where t.member_no=any(member_nos))
   or exists(select from private.member_extra_capital_payment_links t where t.member_uid=any(member_ids))
   or exists(select from public.site_partners t where t.coop_id=c and btrim(t.member_id)=any(member_nos))
 then raise exception 'ELECTION_QA_HAS_LINKED_ACTIVITY';end if;

 perform 1 from public.coop_membership_terms where id=any(term_ids) order by id for update;
 perform 1 from public.coop_member_bank_account_history where id=any(bank_ids) order by id for update;
 if (select count(*) from public.coop_membership_terms where member_profile_id=any(member_ids))<>2
    or (select count(*) from public.coop_membership_terms t where t.coop_id=c
          and (t.id,t.member_profile_id,md5(to_jsonb(t)::text)) in
             ((378,a,'5e9b3bd4553c06a59a724bc77acec9a8'),(379,b,'390067be5a4c956421ef29faa38ca228')))<>2
 then raise exception 'ELECTION_QA_TERM_HISTORY_CHANGED';end if;
 if (select count(*) from public.coop_member_bank_account_history where member_uuid=any(member_ids))<>2
    or (select count(*) from public.coop_member_bank_account_history t where t.coop_id=c
          and (t.id,t.member_uuid,md5(to_jsonb(t)::text)) in
             ((bank_ids[1],a,'d7f894a8a8c2d47fad870b9176ad3b52'),(bank_ids[2],b,'b7665a67b0b08876681364dff0c8a540'))
          and nullif(btrim(coalesce(t.bank_name,'')||coalesce(t.account_number_encrypted,'')||coalesce(t.account_holder,'')),'') is null)<>2
 then raise exception 'ELECTION_QA_BANK_HISTORY_CHANGED';end if;

 -- No cascades, SET NULL actions, or other links outside the explicitly approved rows.
 for f in
  select f0.*, f0.conrelid::regclass as source, f0.confrelid::regclass as target
  from pg_constraint f0 where f0.contype='f' and f0.confrelid in
    ('public.coop_members'::regclass,'public.coop_membership_terms'::regclass,'public.coop_member_bank_account_history'::regclass)
  order by f0.confrelid,f0.conrelid,f0.conname
 loop
  if f.target='public.coop_members'::regclass and f.source in ('public.coop_membership_terms'::regclass,'public.coop_member_bank_account_history'::regclass) then continue;end if;
  select string_agg(format('q.%I = z.%I',a0.attname,b0.attname),' and ' order by k.n) into pred
   from unnest(f.conkey,f.confkey) with ordinality k(att,ratt,n)
   join pg_attribute a0 on a0.attrelid=f.conrelid and a0.attnum=k.att
   join pg_attribute b0 on b0.attrelid=f.confrelid and b0.attnum=k.ratt;
  if pred is null then raise exception 'ELECTION_QA_LINK_CHECK_UNAVAILABLE';end if;
  if f.target='public.coop_membership_terms'::regclass then
   execute format('select exists(select from %s q join %s z on %s where z.id=any($1))',f.source,f.target,pred) into occupied using term_ids;
  else
   execute format('select exists(select from %s q join %s z on %s where z.id=any($1))',f.source,f.target,pred) into occupied
    using case when f.target='public.coop_members'::regclass then member_ids else bank_ids end;
  end if;
  if occupied then raise exception 'ELECTION_QA_HAS_LINKED_ACTIVITY: %',f.conname;end if;
 end loop;

 delete from public.coop_membership_terms where coop_id=c and member_profile_id=any(member_ids) and id=any(term_ids);
 get diagnostics n=row_count;if n<>2 then raise exception 'ELECTION_QA_TERM_DELETE_COUNT';end if;
 delete from public.coop_member_bank_account_history where coop_id=c and member_uuid=any(member_ids) and id=any(bank_ids);
 get diagnostics n=row_count;if n<>2 then raise exception 'ELECTION_QA_BANK_DELETE_COUNT';end if;
 delete from public.coop_members m where m.coop_id=c and m.status is null
   and (m.id,m.member_id,m.name) in ((a,member_nos[1],'시험용후보가'),(b,member_nos[2],'시험용후보나'));
 get diagnostics n=row_count;if n<>2 then raise exception 'ELECTION_QA_MEMBER_DELETE_COUNT';end if;
 if (select count(*) from auth.users u where u.id=any(auth_ids))<>2
   or exists(select from public.coop_members where id=any(member_ids))
 then raise exception 'ELECTION_QA_FINAL_VERIFY_FAILED';end if;
end $cleanup$;
