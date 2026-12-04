begin;

-- Compare rendered titles and locked-source text after exactly one entity decode.
create function private.board_material_title_token(p_span text)
returns text language sql immutable set search_path = '' as $fn$
  select btrim(regexp_replace(replace(replace(replace(replace(replace(replace(replace(replace(
    regexp_replace(p_span,'<[^>]*>','','g'), '&quot;',chr(34)), '&#039;',chr(39)), '&#39;',chr(39)),
    '&lt;','<'), '&gt;','>'), '&nbsp;',' '), chr(160),' '), '&amp;','&'), '[[:space:]]+',' ','g'));
$fn$;
revoke all on function private.board_material_title_token(text) from public, anon, authenticated;

create or replace function private.board_material_titles(p_html text)
returns text[] language sql immutable set search_path = '' as $fn$
  select coalesce(array_agg(title order by title collate "C"),'{}'::text[])
  from (select private.board_material_title_token(part->>1) as title
        from jsonb_array_elements(private.meeting_material_agenda_parts(p_html)) x(part)
        where part->>0='agenda-span') parts;
$fn$;

CREATE OR REPLACE FUNCTION private.guard_locked_meeting_agenda()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_package_id uuid; other_id uuid; is_locked boolean; board_locked boolean; previous jsonb; v_locked_titles text[]; v_prev_titles text[]; v_new_titles text[];
begin
 if tg_table_name='meeting_packages' then v_package_id:=old.id;
 elsif tg_op='DELETE' then v_package_id:=old.package_id;
 else v_package_id:=new.package_id; if tg_op='UPDATE' then other_id:=old.package_id;end if;end if;
 -- Stable ordering also covers attempts to move a row between two meetings.
 if other_id is not null and other_id<>v_package_id then
  perform pg_advisory_xact_lock(hashtextextended(least(v_package_id,other_id)::text,2701));
  perform pg_advisory_xact_lock(hashtextextended(greatest(v_package_id,other_id)::text,2701));
 else perform pg_advisory_xact_lock(hashtextextended(v_package_id::text,2701));end if;
 select exists(select 1 from private.meeting_agenda_locks where package_id in (v_package_id,other_id)) into is_locked;
 if not is_locked then if tg_op='DELETE' then return old;else return new;end if;end if;
 select exists(select 1 from private.meeting_agenda_locks l join public.meeting_packages p
  on p.id=l.package_id and p.coop_id=l.coop_id where l.package_id=v_package_id and p.meeting_type='BOARD'
  and p.status not in ('FINAL','CANCELLED') and p.published_minute_id is null) into board_locked;
 if tg_table_name='meeting_packages' then
  if board_locked and tg_op='UPDATE' and new.id=old.id and new.coop_id=old.coop_id
     and new.meeting_type is not distinct from old.meeting_type then return new;end if;
  if tg_op='DELETE' or new.id is distinct from old.id or new.coop_id is distinct from old.coop_id or jsonb_build_array(new.meeting_type,new.assembly_kind,new.fiscal_year,new.meeting_number,new.title,new.notice_date,new.meeting_date,new.start_time,new.end_time,new.location,new.chair_official_id,new.facilitator_name,new.eligible_count) is distinct from jsonb_build_array(old.meeting_type,old.assembly_kind,old.fiscal_year,old.meeting_number,old.title,old.notice_date,old.meeting_date,old.start_time,old.end_time,old.location,old.chair_official_id,old.facilitator_name,old.eligible_count)
  then raise exception 'MEETING_AGENDA_LOCKED' using errcode='42501';end if;
 elsif tg_table_name='meeting_package_agendas' then
  if tg_op='DELETE' then raise exception 'MEETING_AGENDA_LOCKED' using errcode='42501';end if;
  if tg_op='INSERT' then select to_jsonb(a) into previous from public.meeting_package_agendas a where a.id=new.id and a.package_id=v_package_id;
  else previous:=to_jsonb(old);end if;
  if board_locked and previous is not null
   and jsonb_build_array(new.id,new.package_id,new.coop_id,new.title)
   is not distinct from jsonb_build_array(previous->>'id',previous->>'package_id',previous->>'coop_id',previous->>'title')
  then return new;end if;
  if previous is null or jsonb_build_array(new.id,new.package_id,new.coop_id,new.agenda_kind,new.title,new.sort_order)
   is distinct from jsonb_build_array(previous->>'id',previous->>'package_id',previous->>'coop_id',previous->>'agenda_kind',previous->>'title',(previous->>'sort_order')::integer)
  then raise exception 'MEETING_AGENDA_LOCKED' using errcode='42501';end if;
 else
  if (case when tg_op='DELETE' then old.document_type else new.document_type end)='MATERIALS'
    or (tg_op='UPDATE' and old.document_type='MATERIALS') then
   if tg_op='DELETE' then raise exception 'MEETING_AGENDA_LOCKED' using errcode='42501';end if;
   if tg_op='INSERT' then select to_jsonb(d) into previous from public.meeting_package_documents d where d.package_id=v_package_id and d.coop_id=new.coop_id and d.document_type='MATERIALS';
   else previous:=to_jsonb(old);end if;
   if board_locked and new.document_type='MATERIALS'
     and exists(select 1 from private.meeting_agenda_locks l where l.package_id=v_package_id and l.coop_id=new.coop_id)
     and (previous is null or (new.package_id::text=previous->>'package_id'
       and new.coop_id::text=previous->>'coop_id' and previous->>'document_type'='MATERIALS'))
   then
    select coalesce(array_agg(title order by title collate "C"),'{}'::text[]) into v_locked_titles
      from (select private.board_material_title_token('<span>' ||
        replace(replace(replace(a.title,'&','&amp;'),'<','&lt;'),'>','&gt;') || '</span>') as title
        from public.meeting_package_agendas a where a.package_id=v_package_id and a.coop_id=new.coop_id) titles;
    v_new_titles:=private.board_material_titles(new.content_html);
    if previous is not null then
      v_prev_titles:=private.board_material_titles(previous->>'content_html');
    end if;
    if ((previous is null or starts_with(ltrim(previous->>'content_html',E' \t\r\n'),
      '<article class="board-one-paper" data-chapter-id="board-materials">'))
      and not starts_with(ltrim(new.content_html,E' \t\r\n'),'<article class="board-one-paper" data-chapter-id="board-materials">'))
      or (v_new_titles is distinct from v_locked_titles and
        (previous is null or v_new_titles is distinct from v_prev_titles)) then
     raise exception 'MEETING_AGENDA_MATERIALS_MISMATCH' using errcode='42501';
    end if;
    return new; -- The existing RLS and independent edit-lease trigger still apply.
   end if;
   if previous is null or new.document_type is distinct from previous->>'document_type' or new.package_id::text is distinct from previous->>'package_id' or new.coop_id::text is distinct from previous->>'coop_id'
    or private.meeting_material_agenda_parts(new.content_html) is distinct from private.meeting_material_agenda_parts(previous->>'content_html')
   then raise exception 'MEETING_AGENDA_LOCKED' using errcode='42501';end if;
  end if;
 end if;
 if tg_op='DELETE' then return old;else return new;end if;
end;$function$;

alter table public.minutes
  drop constraint minutes_doc_type_check,
  add constraint minutes_doc_type_check check (doc_type in
    ('MINUTES','NOTICE','GENERAL_ASSEMBLY','PAST_MINUTES','ASSEMBLY_MATERIAL','AUDIT_REPORT','BOARD_MATERIAL')),
  drop constraint minutes_visibility_check,
  add constraint minutes_visibility_check check (visibility in ('MEMBERS','PUBLIC','OFFICIALS','EXECUTIVES')),
  add constraint minutes_board_material_shape check (
    (doc_type='BOARD_MATERIAL') = (visibility='EXECUTIVES') and
    (doc_type<>'BOARD_MATERIAL' or (status is not distinct from 'CLOSED' and not requires_sign
      and coalesce(cardinality(signer_ids),0)=0)));

alter table public.meeting_packages add column published_materials_minute_id uuid
  references public.minutes(id) on delete set null;
create unique index meeting_packages_board_material_minute_key
  on public.meeting_packages (published_materials_minute_id)
  where published_materials_minute_id is not null;

create function public.is_executive()
returns boolean language sql stable security definer set search_path = '' as $fn$
  select auth.uid() is not null and exists (
    select 1 from public.coop_officials o
    where o.coop_id=public.get_visible_coop_id() and o.category='executive'
      and o.status='active' and o.role in ('이사장','이사','감사') and (
        exists (select 1 from public.coop_members m where m.coop_id=o.coop_id and m.member_id=o.member_id
          and (m.auth_user_id=auth.uid() or (m.auth_user_id is null and m.id=auth.uid()))
          and coalesce(m.status,'') not in ('탈퇴','탈퇴완료','withdrawn','inactive','사망'))
        or public.external_director_owns_official(o.id,o.coop_id)
      )
  );
$fn$;
revoke all on function public.is_executive() from public, anon, authenticated;
grant execute on function public.is_executive() to anon, authenticated;

create function public.can_read_board_materials(p_coop_id uuid, p_published_at timestamptz)
returns boolean language sql stable security definer set search_path = '' as $fn$
  select coalesce(auth.uid() is not null and p_coop_id=public.get_visible_coop_id()
    and not private.erp_demo_is_actor() and (
      (p_coop_id=public.get_my_coop_id() and public.erp_can_access('minutes.manage')) or
      (p_published_at is not null and p_published_at<=now() and public.is_executive())),false);
$fn$;
revoke all on function public.can_read_board_materials(uuid,timestamptz) from public, anon, authenticated;
grant execute on function public.can_read_board_materials(uuid,timestamptz) to anon, authenticated;

alter policy minutes_secure_select on public.minutes using (
  case when doc_type='BOARD_MATERIAL' or visibility='EXECUTIVES'
    then public.can_read_board_materials(coop_id,published_at)
    else ((coop_id = get_visible_coop_id()) AND (erp_can_access('minutes.manage'::text) OR is_official() OR ((published_at IS NOT NULL) AND ((visibility = 'PUBLIC'::text) OR ((visibility = 'MEMBERS'::text) AND is_member()) OR ((visibility = 'OFFICIALS'::text) AND is_official()))))) end
);
-- The external-signer SELECT policy is permissive. It must not circumvent this perimeter.
create policy minutes_board_material_read_fence on public.minutes as restrictive for select
using (case when doc_type='BOARD_MATERIAL' or visibility='EXECUTIVES'
  then public.can_read_board_materials(coop_id,published_at) else true end);
create policy minutes_board_material_insert_fence on public.minutes as restrictive for insert
with check (doc_type<>'BOARD_MATERIAL' and visibility<>'EXECUTIVES');
create policy minutes_board_material_update_fence on public.minutes as restrictive for update
using (doc_type<>'BOARD_MATERIAL' and visibility<>'EXECUTIVES')
with check (doc_type<>'BOARD_MATERIAL' and visibility<>'EXECUTIVES');
create policy minutes_board_material_delete_fence on public.minutes as restrictive for delete
using (doc_type<>'BOARD_MATERIAL' and visibility<>'EXECUTIVES');

-- Publication-owned fields cannot be rewritten by the ordinary package editor.
create function private.guard_board_material_publication_link()
returns trigger language plpgsql set search_path = '' as $fn$
begin
  if tg_op='DELETE' then
    if old.published_materials_minute_id is not null and old.status in ('FINAL','CANCELLED') then
      raise exception 'BOARD_MATERIAL_ARCHIVED' using errcode='42501';
    end if;
    return old;
  end if;
  if tg_op='UPDATE' then
    if old.published_materials_minute_id is not null and old.status in ('FINAL','CANCELLED')
      and (new.status is distinct from old.status or new.published_materials_minute_id is distinct from old.published_materials_minute_id) then
      raise exception 'BOARD_MATERIAL_ARCHIVED' using errcode='42501';
    end if;
    if new.published_materials_minute_id is not distinct from old.published_materials_minute_id
       and (old.published_materials_minute_id is null or
        (new.id,new.coop_id,new.meeting_type) is not distinct from (old.id,old.coop_id,old.meeting_type)) then
      return new;
    end if;
  elsif new.published_materials_minute_id is null then return new;
  end if;
  if current_user not in ('postgres','supabase_admin') then
    raise exception 'BOARD_MATERIAL_PUBLICATION_ONLY' using errcode='42501';
  end if;
  if new.published_materials_minute_id is not null and (new.meeting_type<>'BOARD' or not exists (
      select 1 from public.minutes m where m.id=new.published_materials_minute_id
      and m.coop_id=new.coop_id and m.doc_type='BOARD_MATERIAL')) then
    raise exception 'BOARD_MATERIAL_PUBLICATION_SCOPE' using errcode='23514';
  end if;
  return new;
end;
$fn$;
create trigger board_material_publication_link_guard
before insert or update or delete on public.meeting_packages for each row
execute function private.guard_board_material_publication_link();

-- Internal snapshots contain no human identifiers beyond those in the saved material.
-- Paths are used only by the authenticated PDF gateway, not returned in the file list.
create table private.board_material_publication_files (
  minute_id uuid primary key references public.minutes(id) on delete cascade,
  files jsonb not null check (jsonb_typeof(files)='array')
);
alter table private.board_material_publication_files enable row level security;
revoke all on private.board_material_publication_files from public, anon, authenticated, service_role;

create function private.board_material_manager(p_coop_id uuid)
returns boolean language sql stable security definer set search_path = '' as $fn$
  select coalesce(auth.uid() is not null and p_coop_id=public.get_my_coop_id()
    and p_coop_id=public.get_visible_coop_id() and public.erp_can_access('minutes.manage')
    and not private.erp_demo_is_actor(),false);
$fn$;

-- One database snapshot for the preview fingerprint and for writing the publication.
create function private.board_material_source(p_package_id uuid)
returns jsonb language sql stable set search_path = '' as $fn$
  select jsonb_build_object('title',d.title,'content',d.content_html,'version',d.version,
    'document_id',d.id,'updated_at',d.updated_at,'files',coalesce((
      select jsonb_agg(jsonb_build_object('id',a.id,'title',a.title,'original_filename',a.original_filename,
        'size',a.file_size,'storage_path',a.storage_path,'rank',a.sort_order,'updated_at',a.updated_at)
        order by a.sort_order,a.created_at,a.id)
      from public.meeting_package_pdf_attachments a
      where a.coop_id=p.coop_id and a.storage_path ~
        ('^'||p.coop_id::text||'/'||a.package_id::text||'/[a-fA-F0-9-]{36}[.]pdf$')
        and (a.package_id=p.id or exists (
          select 1 from private.meeting_carry_pdf_refs r where r.coop_id=p.coop_id
            and r.target_package=p.id and r.attachment_id=a.id))
    ),'[]'::jsonb))
  from public.meeting_packages p join public.meeting_package_documents d
    on d.package_id=p.id and d.coop_id=p.coop_id and d.document_type='MATERIALS'
  where p.id=p_package_id and p.meeting_type='BOARD' and nullif(btrim(d.content_html),'') is not null;
$fn$;
create function private.board_material_public_file_list(p_files jsonb)
returns jsonb language sql immutable set search_path = '' as $fn$
  select coalesce(jsonb_agg(item - array['storage_path','updated_at','rank'] order by nr),'[]'::jsonb)
  from jsonb_array_elements(p_files) with ordinality f(item,nr);
$fn$;
create function private.board_material_preview_revision(p_source jsonb)
returns text language sql immutable strict set search_path = '' as $fn$
  select encode(sha256(convert_to(p_source::text,'UTF8')),'hex');
$fn$;

create function public.board_meeting_material_publication(p_package_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $fn$
  select jsonb_build_object('minute_id',m.id,'published_at',m.published_at,'title',m.title,
    'editable',p.status in ('DRAFT','READY'))
  from public.meeting_packages p left join public.minutes m
    on m.id=p.published_materials_minute_id and m.coop_id=p.coop_id and m.doc_type='BOARD_MATERIAL'
  where p.id=p_package_id and p.meeting_type='BOARD' and private.board_material_manager(p.coop_id);
$fn$;

create function public.preview_board_meeting_materials(p_package_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare src jsonb;
begin
  if not exists (select 1 from public.meeting_packages p where p.id=p_package_id and p.meeting_type='BOARD'
      and p.status in ('DRAFT','READY') and private.board_material_manager(p.coop_id)) then
    raise exception 'BOARD_MATERIAL_NOT_EDITABLE' using errcode='42501';
  end if;
  src:=private.board_material_source(p_package_id);
  if src is null then raise exception 'BOARD_MATERIAL_MISSING' using errcode='22023'; end if;
  return jsonb_build_object('title',src->>'title','content',src->>'content','files',
    private.board_material_public_file_list(src->'files'),'revision',private.board_material_preview_revision(src));
end;
$fn$;

create function private.write_board_material_snapshot(p public.meeting_packages, p_source jsonb, p_publish boolean)
returns jsonb language plpgsql set search_path = '' as $fn$
declare m public.minutes%rowtype; refs text;
begin
  if p_source is null then raise exception 'BOARD_MATERIAL_MISSING' using errcode='22023'; end if;
  select coalesce(jsonb_agg('board-pdf/'||(item->>'id') order by nr),'[]'::jsonb)::text into refs
    from jsonb_array_elements(p_source->'files') with ordinality f(item,nr);
  if p.published_materials_minute_id is null then
    if not p_publish then return null; end if;
    insert into public.minutes (coop_id,title,content,doc_type,visibility,status,requires_sign,
      signer_ids,author_id,published_at,published_by,file_urls)
    values (p.coop_id,p_source->>'title',p_source->>'content','BOARD_MATERIAL','EXECUTIVES','CLOSED',false,
      '{}',auth.uid(),now(),auth.uid(),refs) returning * into m;
    update public.meeting_packages set published_materials_minute_id=m.id where id=p.id and coop_id=p.coop_id;
  else
    update public.minutes set title=p_source->>'title',content=p_source->>'content',file_urls=refs,
      published_at=case when p_publish then coalesce(published_at,now()) else published_at end,
      published_by=case when p_publish and published_at is null then auth.uid() else published_by end
    where id=p.published_materials_minute_id and coop_id=p.coop_id and doc_type='BOARD_MATERIAL'
      and (p_publish or published_at is not null)
    returning * into m;
    if not found then return null; end if; -- An unpublish must never be reversed by auto-sync.
  end if;
  insert into private.board_material_publication_files(minute_id,files) values(m.id,p_source->'files')
    on conflict(minute_id) do update set files=excluded.files;
  return jsonb_build_object('minute_id',m.id,'published_at',m.published_at,'title',m.title,
    'updated',p.published_materials_minute_id is not null,'editable',true);
end;
$fn$;

create function public.preview_board_meeting_material_pdf_path(p_package_id uuid,p_attachment_id uuid,p_preview_revision text)
returns text language plpgsql stable security definer set search_path = '' as $fn$
declare src jsonb;
begin
  if not exists (select 1 from public.meeting_packages p where p.id=p_package_id and p.meeting_type='BOARD'
      and p.status in ('DRAFT','READY') and private.board_material_manager(p.coop_id)) then
    raise exception 'BOARD_MATERIAL_NOT_EDITABLE' using errcode='42501';
  end if;
  src:=private.board_material_source(p_package_id);
  if src is null or private.board_material_preview_revision(src) is distinct from p_preview_revision then
    raise exception 'BOARD_MATERIAL_PREVIEW_CHANGED' using errcode='PT409';
  end if;
  return (select item->>'storage_path' from jsonb_array_elements(src->'files') as f(item)
    where item->>'id'=p_attachment_id::text);
end;
$fn$;

create function private.lock_board_material_publication(p_package_id uuid)
returns public.meeting_packages language plpgsql set search_path = '' as $fn$
declare p public.meeting_packages%rowtype;
begin
  -- Check tenant before contending on its lock. Match the agenda/document lock.
  if not exists (select 1 from public.meeting_packages x where x.id=p_package_id and
    x.meeting_type='BOARD' and private.board_material_manager(x.coop_id)) then
    raise exception 'BOARD_MATERIAL_NOT_EDITABLE' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_package_id::text,2701));
  -- Existing package updates can already own the row before their BEFORE trigger.
  -- NOWAIT breaks that inversion without weakening existing package locks.
  select * into p from public.meeting_packages where id=p_package_id for update nowait;
  if not found or p.meeting_type<>'BOARD' or p.status not in ('DRAFT','READY')
    or not private.board_material_manager(p.coop_id) then
    raise exception 'BOARD_MATERIAL_NOT_EDITABLE' using errcode='42501';
  end if;
  return p;
end;
$fn$;

create function public.publish_board_meeting_materials(p_package_id uuid, p_preview_revision text)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare p public.meeting_packages; src jsonb;
begin
  p:=private.lock_board_material_publication(p_package_id);
  src:=private.board_material_source(p_package_id);
  if src is null or p_preview_revision is null or
      private.board_material_preview_revision(src) is distinct from p_preview_revision then
    raise exception 'BOARD_MATERIAL_PREVIEW_CHANGED' using errcode='PT409';
  end if;
  return private.write_board_material_snapshot(p,src,true);
end;
$fn$;

create function public.unpublish_board_meeting_materials(p_package_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare p public.meeting_packages; m public.minutes;
begin
  p:=private.lock_board_material_publication(p_package_id);
  update public.minutes set published_at=null where id=p.published_materials_minute_id and coop_id=p.coop_id
    and doc_type='BOARD_MATERIAL' returning * into m;
  return jsonb_build_object('minute_id',m.id,'published_at',null,'title',m.title,'editable',true);
end;
$fn$;

create function private.sync_board_material_publication()
returns trigger language plpgsql security definer set search_path = '' as $fn$
declare pid uuid; ids uuid[]; p public.meeting_packages; src jsonb;
begin
  if tg_table_name='meeting_package_documents' then
    if tg_op='INSERT' then if new.document_type<>'MATERIALS' then return null; end if;
    elsif tg_op='DELETE' then if old.document_type<>'MATERIALS' then return null; end if;
    elsif old.document_type<>'MATERIALS' and new.document_type<>'MATERIALS' then return null;
    end if;
  end if;
  if tg_op='INSERT' then ids:=array[new.package_id];
  elsif tg_op='DELETE' then ids:=array[old.package_id];
  else ids:=array[new.package_id,old.package_id]; end if;
  for pid in select distinct id from unnest(ids) as x(id) order by id loop
    perform pg_advisory_xact_lock(hashtextextended(pid::text,2701));
    select * into p from public.meeting_packages where id=pid and meeting_type='BOARD'
      and status in ('DRAFT','READY') and published_materials_minute_id is not null;
    if not found or not exists(select 1 from public.minutes m where m.id=p.published_materials_minute_id
       and m.coop_id=p.coop_id and m.doc_type='BOARD_MATERIAL' and m.published_at is not null) then continue; end if;
    src:=private.board_material_source(pid);
    if src is null then
      update public.minutes set published_at=null where id=p.published_materials_minute_id and coop_id=p.coop_id
        and doc_type='BOARD_MATERIAL';
    else perform private.write_board_material_snapshot(p,src,false);
    end if;
  end loop;
  return null;
end;
$fn$;
create trigger sync_board_material_document after insert or update or delete on public.meeting_package_documents
for each row execute function private.sync_board_material_publication();
create trigger sync_board_material_pdf after insert or update or delete on public.meeting_package_pdf_attachments
for each row execute function private.sync_board_material_publication();

create function private.close_detached_board_material()
returns trigger language plpgsql security definer set search_path = '' as $fn$
begin
  update public.minutes set published_at=null where id=old.published_materials_minute_id
    and coop_id=old.coop_id and doc_type='BOARD_MATERIAL' and published_at is not null;
  return null;
end;
$fn$;
create trigger close_detached_board_material after delete on public.meeting_packages for each row
when (old.published_materials_minute_id is not null) execute function private.close_detached_board_material();

create function public.get_board_meeting_material_files(p_minute_id uuid, p_attachment_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare files jsonb;
begin
  select f.files into files from public.minutes m
  join public.meeting_packages p on p.published_materials_minute_id=m.id and p.coop_id=m.coop_id
  join private.board_material_publication_files f on f.minute_id=m.id
  where m.id=p_minute_id and m.doc_type='BOARD_MATERIAL' and m.visibility='EXECUTIVES'
    -- The document-box PDF gateway does not serve withdrawn copies, even to managers.
    and m.published_at is not null and m.published_at<=now()
    and m.coop_id=coalesce(public.get_request_public_coop_id(),public.get_request_erp_coop_id())
    and public.can_read_board_materials(m.coop_id,m.published_at);
  if not found then raise exception 'BOARD_MATERIAL_NOT_VISIBLE' using errcode='42501'; end if;
  if p_attachment_id is null then return private.board_material_public_file_list(files); end if;
  -- Metadata is not authorization to use Storage directly. Only a linked row can be resolved.
  return (select item - array['updated_at','rank'] from jsonb_array_elements(files) as f(item)
    where item->>'id'=p_attachment_id::text);
end;
$fn$;

revoke all on function private.board_material_manager(uuid), private.board_material_source(uuid),
  private.board_material_public_file_list(jsonb),private.board_material_preview_revision(jsonb),
  private.write_board_material_snapshot(public.meeting_packages,jsonb,boolean),
  private.lock_board_material_publication(uuid),private.guard_board_material_publication_link(),
  private.sync_board_material_publication(),private.close_detached_board_material() from public, anon, authenticated;
revoke all on function public.board_meeting_material_publication(uuid),public.preview_board_meeting_materials(uuid),
  public.preview_board_meeting_material_pdf_path(uuid,uuid,text),
  public.publish_board_meeting_materials(uuid,text),public.unpublish_board_meeting_materials(uuid),
  public.get_board_meeting_material_files(uuid,uuid) from public, anon, authenticated;
grant execute on function public.board_meeting_material_publication(uuid),public.preview_board_meeting_materials(uuid),
  public.preview_board_meeting_material_pdf_path(uuid,uuid,text),
  public.publish_board_meeting_materials(uuid,text),public.unpublish_board_meeting_materials(uuid),
  public.get_board_meeting_material_files(uuid,uuid) to authenticated;

-- This legacy SECURITY DEFINER attendance route does not use the minutes SELECT policy.
CREATE OR REPLACE FUNCTION public.participation_member_document_preview(p_member_uuid uuid, p_event_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_coop_id uuid := public.get_my_coop_id();
  v_member_uuid uuid;
  v_actor_profile_uuid uuid := public.get_my_member_profile_id();
  v_actor_is_admin boolean := false;
  v_actor_is_official boolean := false;
  v_event record;
  v_doc record;
  v_signature_signed_at timestamptz;
  v_can_view boolean := false;
  v_can_open_signature boolean := false;
begin
  if auth.uid() is null or v_coop_id is null then
    raise exception 'PARTICIPATION_AUTH_REQUIRED' using errcode = '42501';
  end if;

  v_member_uuid := public.dividend_resolve_visible_member_uuid(p_member_uuid, v_coop_id);
  if v_member_uuid is null then
    raise exception 'PARTICIPATION_PROFILE_NOT_VISIBLE' using errcode = '42501';
  end if;

  select
    e.source_minute_id,
    e.event_type,
    a.official_id_snapshot,
    a.signature_required_snapshot
    into v_event
    from public.coop_participation_attendees a
    join public.coop_participation_events e
      on e.coop_id = a.coop_id
     and e.id = a.event_id
   where a.coop_id = v_coop_id
     and a.member_id = v_member_uuid
     and e.id = p_event_id
     and e.event_type in ('BOARD', 'DELEGATE_ASSEMBLY')
   limit 1;

  if not found then
    raise exception 'PARTICIPATION_EVENT_NOT_VISIBLE' using errcode = '42501';
  end if;

  if v_event.source_minute_id is null then
    return jsonb_build_object('available', false);
  end if;

  select
    m.id,
    m.title,
    m.content,
    m.created_at,
    m.status,
    m.doc_type,
    m.visibility,
    m.requires_sign,
    m.published_at,
    m.signer_ids
    into v_doc
    from public.minutes m
   where m.coop_id = v_coop_id
     and m.id = v_event.source_minute_id
   limit 1;

  if not found or v_doc.doc_type = 'BOARD_MATERIAL' or v_doc.visibility = 'EXECUTIVES' then
    return jsonb_build_object('available', false);
  end if;

  select exists (
    select 1
      from public.coop_admins ca
     where ca.coop_id = v_coop_id
       and ca.id = auth.uid()
  ) or exists (
    select 1
      from public.coop_members cm
     where cm.coop_id = v_coop_id
       and cm.id = v_actor_profile_uuid
       and cm.role = 'admin'
  )
    into v_actor_is_admin;

  select exists (
    select 1
      from public.coop_members cm
      join public.coop_officials co
        on co.coop_id = cm.coop_id
       and co.member_id = cm.member_id
       and co.status = 'active'
     where cm.coop_id = v_coop_id
       and cm.id = v_actor_profile_uuid
  )
    into v_actor_is_official;

  v_can_view := v_actor_is_admin
    or v_actor_is_official
    or (
      v_doc.published_at is not null
      and (
        v_doc.visibility = 'PUBLIC'
        or (v_doc.visibility = 'MEMBERS' and v_actor_profile_uuid is not null)
      )
    );

  if not v_can_view then
    return jsonb_build_object('available', false);
  end if;

  select min(ds.signed_at)
    into v_signature_signed_at
    from public.doc_signatures ds
   where ds.coop_id = v_coop_id
     and ds.minute_id = v_doc.id
     and (
       ds.official_id = v_event.official_id_snapshot
       or ds.member_uuid = v_member_uuid
     );

  if v_member_uuid = v_actor_profile_uuid
     and v_event.signature_required_snapshot
     and v_doc.requires_sign
     and v_doc.status = 'OPEN'
     and v_signature_signed_at is null then
    select exists (
      select 1
        from public.coop_members cm
        join public.coop_officials co
          on co.coop_id = cm.coop_id
         and co.member_id = cm.member_id
         and co.status = 'active'
       where cm.coop_id = v_coop_id
         and cm.id = v_actor_profile_uuid
         and (
           (coalesce(cardinality(v_doc.signer_ids), 0) > 0 and co.id = any(v_doc.signer_ids))
           or (
             coalesce(cardinality(v_doc.signer_ids), 0) = 0
             and (
               (v_doc.doc_type = 'MINUTES' and lower(co.category) = 'executive')
               or (v_doc.doc_type = 'GENERAL_ASSEMBLY' and lower(co.category) = 'delegate')
               or v_doc.doc_type not in ('MINUTES', 'GENERAL_ASSEMBLY')
             )
           )
         )
    ) into v_can_open_signature;
  end if;

  return jsonb_build_object(
    'available', true,
    'document_id', v_doc.id,
    'title', v_doc.title,
    'content', coalesce(v_doc.content, ''),
    'created_at', v_doc.created_at,
    'status', v_doc.status,
    'doc_type', v_doc.doc_type,
    'visibility', v_doc.visibility,
    'requires_sign', v_doc.requires_sign,
    'published_at', v_doc.published_at,
    'signature_signed_at', v_signature_signed_at,
    'can_open_signature', v_can_open_signature
  );
end;
$function$;

notify pgrst,'reload schema';
commit;
