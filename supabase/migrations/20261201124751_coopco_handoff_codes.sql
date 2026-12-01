create table private.coopco_handoff_codes (
  code_hash bytea primary key check (octet_length(code_hash)=32),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_session_id uuid not null,
  source_origin text not null,
  target_origin text not null,
  callback_path text not null,
  code_challenge text not null check (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
  state_hash bytea not null check (octet_length(state_hash)=32),
  issued_at timestamptz not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  check (expires_at=issued_at+interval '30 seconds')
);
alter table private.coopco_handoff_codes enable row level security;
revoke all on private.coopco_handoff_codes from public,anon,authenticated,service_role;
create index coopco_handoff_expires_ix on private.coopco_handoff_codes(expires_at);

create function private.coopco_handoff_route(p_source text,p_target text,p_path text)
returns boolean language sql immutable set search_path='' as $$
  select coalesce(
    p_path='/coopco-connect'
    and ((p_source='https://coopco.kr' and p_target in ('https://www.yonginsolar.kr','https://hcrec.kr'))
      or (p_target='https://coopco.kr' and p_source in ('https://www.yonginsolar.kr','https://hcrec.kr'))),false
  );
$$;

-- Only a server that verified the source's actual Supabase JWT can call this.
-- The cleartext handoff code is generated and held transiently by that server.
create function public.coopco_handoff_issue_internal(
  p_user uuid,p_source_session uuid,p_source text,p_target text,p_path text,p_challenge text,p_state text,p_code_hash text
) returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_now timestamptz;
begin
  if not private.coopco_handoff_route(p_source,p_target,p_path) or
    coalesce(p_challenge,'') !~ '^[A-Za-z0-9_-]{43}$' or coalesce(p_state,'') !~ '^[A-Za-z0-9_-]{43}$'
    or coalesce(p_code_hash,'') !~ '^[a-f0-9]{64}$' or p_user is null then return false; end if;
  if not exists (select 1 from auth.sessions s where s.id=p_source_session and s.user_id=p_user
    and (s.not_after is null or s.not_after>clock_timestamp())) then return false; end if;
  if not exists (
    select 1 from public.coop_members m
    join public.coops c on c.id=m.coop_id and c.is_active
      and c.coop_code in ('yongin-modu-sunlight','coop-f93054e50c63')
    join public.coopco_partner_coops p on p.coop_id=c.id and p.is_enabled
    where p.portal_origin=(case when p_source='https://coopco.kr' then p_target else p_source end)
      and m.auth_user_id=p_user and m.status in ('정상','active')
  ) then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('coopco-handoff:'||p_user::text,0));
  v_now:=clock_timestamp();
  delete from private.coopco_handoff_codes where code_hash in (
    select c.code_hash from private.coopco_handoff_codes c where c.expires_at<v_now-interval '5 minutes'
    order by c.expires_at,c.code_hash limit 250 for update skip locked
  );
  if (select count(*) from private.coopco_handoff_codes c
    where c.user_id=p_user and c.issued_at>v_now-interval '1 minute') >= 6 then return false; end if;
  insert into private.coopco_handoff_codes(code_hash,user_id,source_session_id,source_origin,target_origin,
    callback_path,code_challenge,state_hash,issued_at,expires_at)
  values (decode(p_code_hash,'hex'),p_user,p_source_session,p_source,p_target,p_path,p_challenge,
    sha256(convert_to(p_state,'UTF8')),v_now,v_now+interval '30 seconds');
  return true;
end;
$$;

-- A concurrent caller may wait on the row; PostgreSQL rechecks this predicate
-- after the holder commits. Use clock_timestamp() for real expiration.
create function public.coopco_handoff_consume_internal(
  p_code_hash text,p_source text,p_target text,p_path text,p_verifier text,p_state text,p_existing_user uuid
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_user uuid;
  v_challenge text;
begin
  if not private.coopco_handoff_route(p_source,p_target,p_path) or
    coalesce(p_verifier,'') !~ '^[A-Za-z0-9_-]{43,128}$' or coalesce(p_state,'') !~ '^[A-Za-z0-9_-]{43}$'
    or coalesce(p_code_hash,'') !~ '^[a-f0-9]{64}$' then return null; end if;
  v_challenge:=translate(encode(sha256(convert_to(p_verifier,'UTF8')),'base64'),'+/=','-_');
  update private.coopco_handoff_codes c set used_at=clock_timestamp()
   where c.code_hash=decode(p_code_hash,'hex') and c.used_at is null and c.expires_at>clock_timestamp()
     and c.source_origin=p_source and c.target_origin=p_target and c.callback_path=p_path
     and c.code_challenge=v_challenge and c.state_hash=sha256(convert_to(p_state,'UTF8'))
     and (p_existing_user is null or c.user_id=p_existing_user)
     and exists(select 1 from auth.sessions s where s.id=c.source_session_id and s.user_id=c.user_id
       and (s.not_after is null or s.not_after>clock_timestamp()))
     and exists (
       select 1 from public.coop_members m
       join public.coops o on o.id=m.coop_id and o.is_active
         and o.coop_code in ('yongin-modu-sunlight','coop-f93054e50c63')
       join public.coopco_partner_coops p on p.coop_id=o.id and p.is_enabled
       where p.portal_origin=(case when p_source='https://coopco.kr' then p_target else p_source end)
         and m.auth_user_id=c.user_id and m.status in ('정상','active')
     )
   returning c.user_id into v_user;
  return v_user;
end;
$$;
revoke all on function private.coopco_handoff_route(text,text,text) from public,anon,authenticated,service_role;
revoke all on function public.coopco_handoff_issue_internal(uuid,uuid,text,text,text,text,text,text),
  public.coopco_handoff_consume_internal(text,text,text,text,text,text,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.coopco_handoff_issue_internal(uuid,uuid,text,text,text,text,text,text),
  public.coopco_handoff_consume_internal(text,text,text,text,text,text,uuid) to service_role;
notify pgrst,'reload schema';
