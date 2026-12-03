set local lock_timeout = '5s';

-- Registration and the effective resignation date are intentionally separate.
-- Preparing the form is read-only. Registering the actual resignation removes
-- officer authority immediately; the documented end-of-office entry is later.
create table private.coop_registry_resignations (
  coop_id uuid not null,
  official_id bigint not null,
  official_identity jsonb not null,
  effective_on date not null,
  reason text not null check (length(btrim(reason)) between 1 and 300),
  revision uuid not null default gen_random_uuid(),
  signed_path text,
  signed_name text,
  signed_object_id uuid,
  signed_at timestamptz,
  signed_by uuid,
  completed_on date,
  completed_at timestamptz,
  completed_by uuid,
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid not null,
  primary key(coop_id,official_id),
  check ((signed_path is null and signed_name is null and signed_object_id is null and signed_at is null and signed_by is null)
      or (signed_path is not null and signed_name is not null and signed_object_id is not null and signed_at is not null and signed_by is not null)),
  check ((completed_on is null and completed_at is null and completed_by is null)
      or (completed_on >= effective_on and signed_at is not null and completed_at is not null and completed_by is not null))
);
alter table private.coop_registry_resignations enable row level security;
revoke all on private.coop_registry_resignations from public, anon, authenticated;

create function private.registry_resignation_identity(p_official public.coop_officials)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_array(p_official.member_id,p_official.name,p_official.role,p_official.term_start_date,
                           p_official.term_end_date,p_official.term_count,p_official.is_registered,p_official.category)
$$;
revoke all on function private.registry_resignation_identity(public.coop_officials) from public, anon, authenticated;

create function private.registry_resignation_workflow(p_action text,p_coop uuid,p_official bigint,p_revision uuid,p_values jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  c uuid:=public.get_my_coop_id(); actor uuid:=auth.uid(); runtime jsonb;
  day date:=(clock_timestamp() at time zone 'Asia/Seoul')::date;
  o public.coop_officials; r private.coop_registry_resignations;
  effective date; completion date; why text; path text; filename text; object_id uuid;
  result jsonb; identity jsonb; eligible boolean;
begin
  if actor is null or c is null or c is distinct from p_coop or c is distinct from public.get_request_erp_coop_id()
     or private.erp_demo_is_actor() or private.service_contract_closed(c)
     or public.erp_can_access('member.admin') is distinct from true
     or private.can_manage_member_admin_for_coop(c) is distinct from true
     or not exists(select from public.coops where id=c and coalesce(is_active,true))
  then raise exception 'REGISTRY_RESIGNATION_DENIED' using errcode='42501'; end if;
  runtime:=public.get_my_erp_runtime();
  if runtime is null or runtime->>'coop_id' is distinct from c::text or runtime->'is_active'='false'::jsonb
     or runtime#>'{modules,member_admin}' is distinct from 'true'::jsonb or nullif(runtime->>'runtime_profile','') is null
     or (runtime->>'runtime_profile'='site_member' and runtime#>'{module_access,member_admin}' is distinct from 'true'::jsonb)
  then raise exception 'REGISTRY_RESIGNATION_DENIED' using errcode='42501'; end if;
  if p_action='list' then
    return jsonb_build_object('coop_id',c,'officials',coalesce((
      select jsonb_agg(jsonb_build_object('id',o1.id::text,'name',o1.name,'role',o1.role,'term_count',o1.term_count,
        'term_start_date',o1.term_start_date,'term_end_date',o1.term_end_date,'real_end_date',o1.real_end_date,
        'stage',case when r1.completed_on is not null then 'completed' when r1.signed_at is not null then 'signed'
          when r1.official_id is not null then 'registered' when o1.end_reason='resignation' then 'legacy' else 'eligible' end)
        order by (r1.completed_on is not null or o1.end_reason='resignation'),o1.name,o1.id)
      from public.coop_officials o1 left join private.coop_registry_resignations r1 on r1.coop_id=c and r1.official_id=o1.id
      where o1.coop_id=c and o1.is_registered and o1.category='executive' and o1.role in ('이사장','이사','감사')
         and (r1.official_id is not null or (o1.status='active' and day between o1.term_start_date and o1.term_end_date
           and o1.real_end_date is null) or (o1.status='inactive' and o1.end_reason='resignation' and o1.real_end_date is not null))
    ),'[]'::jsonb));
  end if;
  if p_action not in ('get','register','attach','complete') or p_official is null or p_official<=0
     or jsonb_typeof(p_values) is distinct from 'object' or pg_column_size(p_values)>8000
  then raise exception 'REGISTRY_RESIGNATION_INVALID' using errcode='22023'; end if;
  -- Same lock order as end_official_secure and the officer trigger: officer first.
  if p_action='get' then
    select * into o from public.coop_officials where coop_id=c and id=p_official;
  else
    select * into o from public.coop_officials where coop_id=c and id=p_official for update;
  end if;
  if not found or o.category is distinct from 'executive' or o.is_registered is distinct from true
     or o.role not in ('이사장','이사','감사') or nullif(btrim(o.name),'') is null
  then raise exception 'REGISTRY_RESIGNATION_OFFICIAL' using errcode='PT409'; end if;
  select * into r from private.coop_registry_resignations where coop_id=c and official_id=p_official;
  identity:=private.registry_resignation_identity(o);
  eligible:=coalesce(o.real_end_date is null and day>=o.term_start_date
    and ((r.official_id is null and o.status='active' and day<=o.term_end_date)
      or (r.official_id is not null and o.status='resignation_pending')),false);
  if p_action='get' then
    if p_revision is not null and (r.revision is distinct from p_revision or r.official_identity is distinct from identity
      or (r.completed_on is null and not eligible))
    then raise exception 'REGISTRY_RESIGNATION_CHANGED' using errcode='PT409'; end if;
  elsif p_action='complete' and r.completed_on is not null
      and r.completed_on::text=p_values->>'completed_on' then
    -- Exact completed retry: an interrupted response never makes a second entry.
    null;
  elsif p_action='attach' and r.signed_path is not null and r.signed_path=p_values->>'path'
      and r.signed_name=btrim(p_values->>'filename') then
    null;
  elsif p_action='register' and eligible and r.official_id is not null
      and r.effective_on::text=p_values->>'effective_on' and r.reason=btrim(p_values->>'reason') then
    null;
  else
    if r.revision is distinct from p_revision or r.completed_on is not null
       or not eligible or (r.official_id is not null and r.official_identity is distinct from identity)
    then raise exception 'REGISTRY_RESIGNATION_CHANGED' using errcode='PT409'; end if;
    if p_action='register' then
      why:=btrim(coalesce(p_values->>'reason',''));
      if r.official_id is not null or length(why) not between 1 and 300 or coalesce(p_values->>'effective_on','') !~ '^\d{4}-\d{2}-\d{2}$'
      then raise exception 'REGISTRY_RESIGNATION_DRAFT' using errcode='22023'; end if;
      effective:=(p_values->>'effective_on')::date;
      if o.term_end_date is null or effective<o.term_start_date or effective>o.term_end_date or effective>day
      then raise exception 'REGISTRY_RESIGNATION_DATE' using errcode='22023'; end if;
      insert into private.coop_registry_resignations(coop_id,official_id,official_identity,effective_on,reason,updated_by)
      values(c,p_official,identity,effective,why,actor)
      returning * into r;
      update public.coop_officials set status='resignation_pending' where coop_id=c and id=p_official and status='active';
      if not found then raise exception 'REGISTRY_RESIGNATION_CHANGED' using errcode='PT409'; end if;
    elsif p_action='attach' then
      path:=p_values->>'path'; filename:=btrim(coalesce(p_values->>'filename',''));
      if r.official_id is null or r.signed_at is not null or length(filename) not between 1 and 255
         or not coalesce(path ~ ('^'||c::text||'/resignations/'||p_official::text||'/registry-[0-9a-f-]{36}\.(pdf|png|jpg)$'),false)
      then raise exception 'REGISTRY_RESIGNATION_DOCUMENT' using errcode='22023'; end if;
      select s.id into object_id from storage.objects s where s.bucket_id='official-documents' and s.name=path and s.owner_id=actor::text
        and (s.metadata->>'size') ~ '^[0-9]{1,8}$' and (s.metadata->>'size')::numeric between 1 and 10485760
        and s.metadata->>'mimetype' in ('application/pdf','image/jpeg','image/png') for key share;
      if not found then raise exception 'REGISTRY_RESIGNATION_DOCUMENT' using errcode='PT409'; end if;
      update private.coop_registry_resignations set signed_path=path,signed_name=filename,signed_object_id=object_id,
        signed_at=clock_timestamp(),signed_by=actor,revision=gen_random_uuid(),updated_at=clock_timestamp(),updated_by=actor
      where coop_id=c and official_id=p_official returning * into r;
    elsif p_action='complete' then
      if r.signed_at is null or coalesce(p_values->>'completed_on','') !~ '^\d{4}-\d{2}-\d{2}$'
      then raise exception 'REGISTRY_RESIGNATION_COMPLETION' using errcode='22023'; end if;
      completion:=(p_values->>'completed_on')::date;
      if completion<r.effective_on or completion>day
      then raise exception 'REGISTRY_RESIGNATION_COMPLETION_DATE' using errcode='22023'; end if;
      perform 1 from storage.objects s where s.bucket_id='official-documents' and s.name=r.signed_path
        and s.id=r.signed_object_id for key share;
      if not found then raise exception 'REGISTRY_RESIGNATION_DOCUMENT' using errcode='PT409'; end if;
      update private.coop_registry_resignations set completed_on=completion,completed_at=clock_timestamp(),completed_by=actor,
        revision=gen_random_uuid(),updated_at=clock_timestamp(),updated_by=actor
      where coop_id=c and official_id=p_official returning * into r;
      result:=public.end_official_secure(p_official,'resignation',r.effective_on,r.reason,r.signed_path,r.signed_name);
      if result->'changed' is distinct from 'true'::jsonb then raise exception 'REGISTRY_RESIGNATION_CHANGED' using errcode='PT409'; end if;
    end if;
  end if;
  return jsonb_build_object('coop_id',c,'official_id',p_official::text,'name',o.name,'role',o.role,
    'term_count',o.term_count,'term_start_date',o.term_start_date,'term_end_date',o.term_end_date,
    'legacy',r.official_id is null and o.status='inactive' and o.end_reason='resignation',
    'real_end_date',o.real_end_date,'eligible',eligible,'revision',r.revision,'effective_on',r.effective_on,
    'reason',r.reason,'signed_at',r.signed_at,'signed_name',r.signed_name,'completed_on',r.completed_on);
end $$;
revoke all on function private.registry_resignation_workflow(text,uuid,bigint,uuid,jsonb) from public, anon, authenticated;
grant execute on function private.registry_resignation_workflow(text,uuid,bigint,uuid,jsonb) to authenticated;

create function public.erp_registry_resignation(p_action text,p_coop uuid,p_official bigint default null,
  p_revision uuid default null,p_values jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select private.registry_resignation_workflow(p_action,p_coop,p_official,p_revision,p_values)
$$;
revoke all on function public.erp_registry_resignation(text,uuid,bigint,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.erp_registry_resignation(text,uuid,bigint,uuid,jsonb) to authenticated;

-- An older staff tab cannot complete or delete a registered officer around an
-- open case. Updates that do not affect role/identity/tenure remain available.
create function private.guard_pending_registry_resignation()
returns trigger language plpgsql security definer set search_path='' as $$
declare pending private.coop_registry_resignations;
begin
  if tg_op='INSERT' then
    if new.status='resignation_pending' then raise exception 'REGISTRY_RESIGNATION_PENDING' using errcode='PT409'; end if;
    return new;
  end if;
  select * into pending from private.coop_registry_resignations where coop_id=old.coop_id and official_id=old.id and completed_on is null;
  if not found then
    if tg_op='DELETE' then return old; end if;
    if new.status='resignation_pending' then raise exception 'REGISTRY_RESIGNATION_PENDING' using errcode='PT409'; end if;
    return new;
  end if;
  if tg_op='DELETE' then raise exception 'REGISTRY_RESIGNATION_PENDING' using errcode='PT409'; end if;
  if old.status='active' and new.status='resignation_pending'
     and (to_jsonb(new)-array['status','record_revision']) is not distinct from (to_jsonb(old)-array['status','record_revision'])
  then return new; end if;
  if new.status is distinct from old.status or new.real_end_date is distinct from old.real_end_date
    or new.coop_id is distinct from old.coop_id or new.id is distinct from old.id
    or private.registry_resignation_identity(new) is distinct from pending.official_identity
  then raise exception 'REGISTRY_RESIGNATION_PENDING' using errcode='PT409'; end if;
  return new;
end $$;
revoke all on function private.guard_pending_registry_resignation() from public, anon, authenticated;
create trigger guard_pending_registry_resignation before insert or update or delete on public.coop_officials
for each row execute function private.guard_pending_registry_resignation();

-- Prevent new assignments after a verified effective date. Do not modify
-- already-open minutes or historical signatures, and do not affect delegates.
create function private.guard_new_registry_resigned_signers()
returns trigger language plpgsql security definer set search_path='' as $$
declare ids bigint[]; day date:=(clock_timestamp() at time zone 'Asia/Seoul')::date;
begin
  if new.requires_sign is not true or coalesce(cardinality(new.signer_ids),0)=0 then return new; end if;
  if tg_op='INSERT' then ids:=new.signer_ids;
  elsif old.requires_sign is not true or old.coop_id is distinct from new.coop_id
    or (new.status='OPEN' and old.status is distinct from 'OPEN')
    or (new.status='PUBLISHED' and coalesce(old.status,'') not in ('OPEN','PUBLISHED'))
  then ids:=new.signer_ids;
  else
    ids:=array(select i from unnest(new.signer_ids) i where not (i=any(coalesce(old.signer_ids,'{}'::bigint[]))));
  end if;
  if cardinality(ids)=0 then return new; end if;
  perform 1 from public.coop_officials where coop_id=new.coop_id and id=any(ids) order by id for key share;
  if exists(select from private.coop_registry_resignations
    where coop_id=new.coop_id and official_id=any(ids) and effective_on<=day)
  then raise exception 'REGISTRY_RESIGNATION_SIGNER_INELIGIBLE' using errcode='PT409'; end if;
  return new;
end $$;
revoke all on function private.guard_new_registry_resigned_signers() from public, anon, authenticated;
create trigger guard_new_registry_resigned_signers before insert or update of signer_ids,requires_sign,status,coop_id on public.minutes
for each row execute function private.guard_new_registry_resigned_signers();

create function private.guard_registry_resigned_signature_write()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.official_id is null then return new; end if;
  perform 1 from public.coop_officials where coop_id=new.coop_id and id=new.official_id for key share;
  if exists(select from private.coop_registry_resignations where coop_id=new.coop_id and official_id=new.official_id)
  then raise exception 'REGISTRY_RESIGNATION_SIGNER_INELIGIBLE' using errcode='PT409'; end if;
  return new;
end $$;
revoke all on function private.guard_registry_resigned_signature_write() from public, anon, authenticated;
create trigger guard_registry_resigned_signature_write before insert or update on public.doc_signatures
for each row execute function private.guard_registry_resigned_signature_write();

create function private.registry_resignation_file_removable(p_id uuid,p_path text)
returns boolean language sql stable security definer set search_path='' as $$
  select not exists(select from private.coop_registry_resignations
    where coop_id=public.get_my_coop_id() and signed_object_id=p_id and signed_path=p_path)
$$;
revoke all on function private.registry_resignation_file_removable(uuid,text) from public, anon, authenticated;
grant execute on function private.registry_resignation_file_removable(uuid,text) to authenticated;
create policy registry_resignation_signed_delete on storage.objects as restrictive for delete to authenticated
using (bucket_id<>'official-documents' or private.registry_resignation_file_removable(id,name));
create policy registry_resignation_signed_update on storage.objects as restrictive for update to authenticated
using (bucket_id<>'official-documents' or private.registry_resignation_file_removable(id,name))
with check (bucket_id<>'official-documents' or private.registry_resignation_file_removable(id,name));

CREATE OR REPLACE FUNCTION public.end_official_secure(p_official_id bigint, p_end_reason text, p_real_end_date date, p_end_note text, p_resignation_document_path text DEFAULT NULL::text, p_resignation_document_name text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog', 'storage'
AS $function$
declare
  v_actor uuid := auth.uid();
  v_coop_id uuid := public.get_my_coop_id();
  v_official public.coop_officials%rowtype;
  v_expected_reason text;
  v_end_note text := nullif(btrim(coalesce(p_end_note, '')), '');
  v_document_path text := nullif(btrim(coalesce(p_resignation_document_path, '')), '');
  v_document_name text := nullif(btrim(coalesce(p_resignation_document_name, '')), '');
  v_document_prefix text;
  v_document_required boolean := false;
  v_actor_emp_id text;
  v_actor_name text;
  v_registry_apply boolean:=false;
begin
  if v_actor is null then
    raise exception 'AUTH_REQUIRED';
  end if;
  if v_coop_id is null or not public.erp_can_access('member.admin') then
    raise exception 'OFFICIAL_END_FORBIDDEN';
  end if;
  if p_official_id is null then
    raise exception 'OFFICIAL_ID_REQUIRED';
  end if;
  if p_real_end_date is null then
    raise exception 'OFFICIAL_END_DATE_REQUIRED';
  end if;
  if v_end_note is null then
    raise exception 'OFFICIAL_END_NOTE_REQUIRED';
  end if;
  if char_length(v_end_note) > 2000 then
    raise exception 'OFFICIAL_END_NOTE_TOO_LONG';
  end if;
  if v_document_name is not null and char_length(v_document_name) > 255 then
    raise exception 'OFFICIAL_DOCUMENT_NAME_TOO_LONG';
  end if;

  select o.*
    into v_official
    from public.coop_officials as o
   where o.id = p_official_id
     and o.coop_id = v_coop_id
   for update;

  if not found then
    raise exception 'OFFICIAL_NOT_FOUND';
  end if;

  if v_official.status = 'voided' then
    raise exception '이미 오기로 삭제된 임원 기록입니다.' using errcode='PT409';
  end if;
  -- Only the case completion transaction can authorize a pending end.
  if v_official.status='resignation_pending' then
    select exists(select from private.coop_registry_resignations x
      where x.coop_id=v_coop_id and x.official_id=v_official.id and x.completed_on is not null
        and x.completed_by=v_actor and x.effective_on=p_real_end_date and x.reason=v_end_note
        and x.signed_path=v_document_path and x.signed_name=v_document_name
        and x.official_identity=private.registry_resignation_identity(v_official))
    into v_registry_apply;
    if not v_registry_apply then raise exception 'REGISTRY_RESIGNATION_PENDING' using errcode='PT409'; end if;
  end if;
  if coalesce(v_official.status, 'active') <> 'active' and not v_registry_apply then
    return jsonb_build_object(
      'ok', true,
      'changed', false,
      'official_id', v_official.id,
      'status', v_official.status,
      'end_reason', v_official.end_reason,
      'real_end_date', v_official.real_end_date
    );
  end if;

  v_expected_reason := case
    when v_official.category = 'executive' then 'resignation'
    else 'early_end'
  end;

  if nullif(btrim(coalesce(p_end_reason, '')), '') is distinct from v_expected_reason then
    raise exception 'OFFICIAL_END_REASON_MISMATCH';
  end if;
  if p_real_end_date < v_official.term_start_date then
    raise exception 'OFFICIAL_END_DATE_BEFORE_TERM';
  end if;
  if p_real_end_date > (now() at time zone 'Asia/Seoul')::date then
    raise exception 'OFFICIAL_END_DATE_IN_FUTURE';
  end if;

  v_document_required := (
    v_official.category = 'executive'
    and coalesce(v_official.is_registered, false) = true
  );
  v_document_prefix := v_coop_id::text || '/resignations/' || v_official.id::text || '/';

  if v_document_required and v_document_path is null then
    raise exception 'REGISTERED_OFFICIAL_RESIGNATION_DOCUMENT_REQUIRED';
  end if;

  if v_document_path is not null then
    if left(v_document_path, char_length(v_document_prefix)) <> v_document_prefix
       or position('..' in v_document_path) > 0 then
      raise exception 'OFFICIAL_DOCUMENT_PATH_INVALID';
    end if;
    if v_document_name is null then
      raise exception 'OFFICIAL_DOCUMENT_NAME_REQUIRED';
    end if;
    if not exists (
      select 1
        from storage.objects as so
       where so.bucket_id = 'official-documents'
         and so.name = v_document_path
    ) then
      raise exception 'OFFICIAL_DOCUMENT_NOT_FOUND';
    end if;
  elsif v_document_name is not null then
    raise exception 'OFFICIAL_DOCUMENT_PATH_REQUIRED';
  end if;

  update public.coop_officials
     set status = 'inactive',
         real_end_date = p_real_end_date,
         end_reason = v_expected_reason,
         end_note = v_end_note,
         resignation_document_path = v_document_path,
         resignation_document_name = v_document_name,
         ended_at = clock_timestamp(),
         ended_by = v_actor
   where id = v_official.id
     and coop_id = v_coop_id
     and (coalesce(status, 'active') = 'active' or (v_registry_apply and status='resignation_pending'));

  if not found then
    return jsonb_build_object(
      'ok', true,
      'changed', false,
      'official_id', v_official.id,
      'status', 'inactive'
    );
  end if;

  select re.emp_id, re.emp_name
    into v_actor_emp_id, v_actor_name
    from public.ref_employees as re
   where re.coop_id = v_coop_id
     and re.auth_user_id = v_actor
   order by re.emp_id asc
   limit 1;

  insert into public.erp_audit_logs (
    coop_id,
    actor_emp_id,
    actor_name,
    action,
    entity_type,
    entity_id,
    summary,
    detail
  )
  values (
    v_coop_id,
    v_actor_emp_id,
    v_actor_name,
    case when v_expected_reason = 'resignation' then 'officials.resign' else 'officials.early_end' end,
    'coop_officials',
    v_official.id::text,
    coalesce(v_official.name, v_official.member_id, '-') || ' ' || v_official.role ||
      case when v_expected_reason = 'resignation' then ' 사임' else ' 중도 종료' end,
    jsonb_build_object(
      'member_id', v_official.member_id,
      'role', v_official.role,
      'category', v_official.category,
      'is_registered', coalesce(v_official.is_registered, false),
      'real_end_date', p_real_end_date,
      'end_reason', v_expected_reason,
      'end_note', v_end_note,
      'resignation_document_name', v_document_name,
      'has_resignation_document', v_document_path is not null
    )
  );

  return jsonb_build_object(
    'ok', true,
    'changed', true,
    'official_id', v_official.id,
    'status', 'inactive',
    'end_reason', v_expected_reason,
    'real_end_date', p_real_end_date,
    'document_required', v_document_required,
    'has_document', v_document_path is not null
  );
end;
$function$;
