set local lock_timeout = '5s';

-- Keep the existing stage/commit ACLs and idempotency. The staged field is an
-- instruction for this one submit, not a column on the approval document.

CREATE OR REPLACE FUNCTION public.get_meeting_call_notice_source_v2(p_package_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
    agenda_state jsonb;
    result jsonb;
begin
    agenda_state := public.get_meeting_agenda_state(p_package_id);
    select jsonb_build_object(
        'meeting', jsonb_build_object(
            'id', p.id, 'coop_id', p.coop_id, 'title', p.title, 'meeting_type', p.meeting_type,
            'meeting_date', p.meeting_date, 'start_time', p.start_time, 'location', p.location
        ),
        'board_materials_revision',case when p.meeting_type='BOARD' then (
            select md5(jsonb_build_array(p.id,p.coop_id,p.updated_at,d.id,d.version,d.updated_at,d.content_html)::text)
            from public.meeting_package_documents d
            where d.coop_id=p.coop_id and d.package_id=p.id and d.document_type='MATERIALS'
              and nullif(btrim(d.content_html),'') is not null
        ) end,
        'agendas', coalesce((
            select jsonb_agg(jsonb_build_object('agenda_kind', a.agenda_kind,
                'title', a.title, 'sort_order', a.sort_order) order by a.sort_order, a.id)
            from public.meeting_package_agendas a
            where a.package_id = p.id and a.coop_id = p.coop_id
        ), '[]'::jsonb),
        'agenda_state', jsonb_build_object(
            'fingerprint', agenda_state->>'fingerprint', 'locked', agenda_state->'locked'
        )
    ) into result
    from public.meeting_packages p
    where p.id = p_package_id and p.coop_id = public.get_my_coop_id();
    return result;
end;
$function$;

CREATE OR REPLACE FUNCTION private.erp_ordinary_submission_request(p_request uuid, p_action text, p_fingerprint text DEFAULT NULL::text, p_payload jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c uuid:=private.erp_ordinary_submission_scope(p_request);
  u uuid:=auth.uid(); e text:=public.get_my_emp_id();
  r private.erp_ordinary_submission_requests;
begin
  if p_action<>'status' then
    perform pg_advisory_xact_lock(hashtextextended('ordinary-approval|'||c::text||'|'||p_request::text,0));
  end if;
  select * into r from private.erp_ordinary_submission_requests where coop_id=c and request_id=p_request;
  if found and (r.auth_id is distinct from u or r.emp_id is distinct from e) then
    raise exception 'APPROVAL_SUBMISSION_FORBIDDEN' using errcode='42501';
  end if;
  if r.document_id is not null then
    if p_action='stage' and r.fingerprint is distinct from p_fingerprint then
      raise exception 'APPROVAL_SUBMISSION_INPUT_CHANGED' using errcode='22023';
    end if;
    return jsonb_build_object('state','saved','request_id',p_request,'id',r.document_id,'doc_no',r.document_no,'notification_id',r.notification_id);
  end if;
  if r.dismissed then return jsonb_build_object('state','dismissed','request_id',p_request);end if;
  if p_action='stage' then
    if p_fingerprint is null or p_fingerprint!~'^[0-9a-f]{64}$' or jsonb_typeof(p_payload) is distinct from 'object'
      or pg_column_size(p_payload)>2097152 or nullif(p_payload->>'drafter_id','') is null
      or nullif(p_payload->>'current_approver','') is null or nullif(p_payload->>'title','') is null
      or p_payload->'approval_line'->0->>'emp_id' is distinct from p_payload->>'current_approver'
      or coalesce(p_payload->>'status','') not in ('가승인','진행중')
      or not exists(select 1 from public.ref_employees e where e.coop_id=c and e.emp_id=p_payload->>'current_approver')
      or p_payload - array['doc_type','title','content','amount','drafter_id','drafter_name','approval_line','ref_line',
        'file_links','current_approver','status','related_doc_id','receiver','via','notice_usage','meeting_package_id',
        'meeting_agenda_fingerprint','leave_snapshot','attendance_snapshot','business_trip_snapshot','expense_snapshot',
        'salary_ledger_snapshot','service_contract_snapshot','confirm_board_materials_revision'] <> '{}'::jsonb
      or (p_payload ? 'confirm_board_materials_revision' and (coalesce(p_payload->>'confirm_board_materials_revision','') !~ '^[0-9a-f]{32}$'
        or p_payload->>'doc_type' is distinct from '공문' or p_payload->>'notice_usage' is distinct from 'INTERNAL'
        or nullif(p_payload->>'meeting_package_id','') is null or nullif(p_payload->>'meeting_agenda_fingerprint','') is null))
    then raise exception 'APPROVAL_SUBMISSION_INPUT_INVALID' using errcode='22023';end if;
    if r.request_id is not null and r.fingerprint is distinct from p_fingerprint then
      raise exception 'APPROVAL_SUBMISSION_INPUT_CHANGED' using errcode='22023';
    end if;
    if r.request_id is null then
      insert into private.erp_ordinary_submission_requests(coop_id,request_id,auth_id,emp_id,fingerprint,payload)
      values(c,p_request,u,e,p_fingerprint,p_payload);
      return jsonb_build_object('state','ready','request_id',p_request,'new_stage',true);
    end if;
    return jsonb_build_object('state','ready','request_id',p_request,'new_stage',false,
      'same_files',(r.payload->'file_links') is not distinct from (p_payload->'file_links'));
  elsif p_action='dismiss' then
    -- A durable tombstone prevents a delayed preparation from reviving it.
    insert into private.erp_ordinary_submission_requests(coop_id,request_id,auth_id,emp_id,fingerprint,dismissed)
    values(c,p_request,u,e,coalesce(r.fingerprint,''),true)
    on conflict(coop_id,request_id) do update set dismissed=true,payload=null;
    return jsonb_build_object('state','dismissed','request_id',p_request);
  elsif p_action='commit' then
    if r.payload is null then return jsonb_build_object('state','missing','request_id',p_request);end if;
    return jsonb_build_object('state','ready','request_id',p_request,'payload',r.payload);
  elsif p_action='status' then
    return jsonb_build_object('state',case when r.payload is null then 'missing' else 'ready' end,'request_id',p_request);
  end if;
  raise exception 'APPROVAL_SUBMISSION_INPUT_INVALID' using errcode='22023';
end
$function$;

CREATE OR REPLACE FUNCTION private.erp_check_ordinary_submission_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r private.erp_ordinary_submission_requests; orig jsonb; proposed jsonb:=to_jsonb(new);
  pack public.meeting_packages; doc public.meeting_package_documents;
  actual_revision text; titles text[]; saved_titles text[]; latest_agenda timestamptz;
begin
  if new.submission_request_id is null then return new;end if;
  if new.coop_id is distinct from private.erp_ordinary_submission_scope(new.submission_request_id)
  then raise exception 'APPROVAL_SUBMISSION_FORBIDDEN' using errcode='42501';end if;
  perform pg_advisory_xact_lock(hashtextextended('ordinary-approval|'||new.coop_id::text||'|'||new.submission_request_id::text,0));
  select * into r from private.erp_ordinary_submission_requests
  where coop_id=new.coop_id and request_id=new.submission_request_id and auth_id=auth.uid() and emp_id=public.get_my_emp_id();
  if not found or r.dismissed or r.payload is null or r.document_id is not null then
    raise exception 'APPROVAL_SUBMISSION_ORIGINAL_REQUIRED' using errcode='22023';
  end if;
  orig:=to_jsonb(jsonb_populate_record(null::public.ref_approval,r.payload));
  if exists(select 1 from jsonb_object_keys(r.payload) as k(key)
    where k.key<>'confirm_board_materials_revision' and proposed->k.key is distinct from orig->k.key) then
    raise exception 'APPROVAL_SUBMISSION_ORIGINAL_REQUIRED' using errcode='22023';
  end if;
  if r.payload ? 'confirm_board_materials_revision' then
    if new.doc_type is distinct from '공문' or new.notice_usage is distinct from 'INTERNAL'
       or new.meeting_package_id is null or auth.uid() is null
       or new.coop_id is distinct from public.get_my_coop_id()
       or new.coop_id is distinct from public.get_request_erp_coop_id()
       or public.erp_can_access('minutes.manage') is not true
       or public.erp_can_access('approval.submit') is not true then
      raise exception 'MEETING_ACCESS_DENIED' using errcode='42501';
    end if;
    -- Use the existing per-meeting lock. Other package writes may have taken
    -- a row lock first; NOWAIT avoids turning that contention into a deadlock.
    perform pg_advisory_xact_lock(hashtextextended(new.meeting_package_id::text,2701));
    begin
      select * into pack from public.meeting_packages
        where id=new.meeting_package_id and coop_id=new.coop_id and meeting_type='BOARD' for update nowait;
    exception when lock_not_available then
      raise exception 'MEETING_MATERIALS_CONFIRM_BUSY' using errcode='PT409';
    end;
    if not found or pack.status is distinct from 'DRAFT' or pack.published_minute_id is not null
       or pack.meeting_date is null or pack.start_time is null or nullif(btrim(pack.location),'') is null
       or exists(select 1 from public.ref_approval
         where coop_id=new.coop_id and meeting_package_id=pack.id and doc_type='공문'
           and (status is null or status not in ('반려','결재취소','취소','회수'))) then
      raise exception 'MEETING_MATERIALS_CONFIRM_CHANGED' using errcode='PT409';
    end if;
    if exists(select 1 from private.meeting_document_edit_leases
      where package_id=pack.id and coop_id=pack.coop_id and document_type='MATERIALS'
        and expires_at>clock_timestamp()) then
      raise exception 'MEETING_MATERIALS_CONFIRM_BUSY' using errcode='PT409';
    end if;
    if private.meeting_agenda_fingerprint(pack.id) is distinct from new.meeting_agenda_fingerprint then
      raise exception 'MEETING_AGENDA_CHANGED_RELOAD_NOTICE' using errcode='PT409';
    end if;
    select * into doc from public.meeting_package_documents
      where coop_id=pack.coop_id and package_id=pack.id and document_type='MATERIALS';
    actual_revision:=md5(jsonb_build_array(pack.id,pack.coop_id,pack.updated_at,doc.id,doc.version,doc.updated_at,doc.content_html)::text);
    if nullif(btrim(doc.content_html),'') is null
       or actual_revision is distinct from r.payload->>'confirm_board_materials_revision' then
      raise exception 'MEETING_MATERIALS_CONFIRM_CHANGED' using errcode='PT409';
    end if;
    select array_agg(btrim(title) order by case agenda_kind when 'REPORT' then 1 when 'DECISION' then 2
        when 'DISCUSSION' then 3 else 4 end,sort_order,id), max(updated_at)
      into titles,latest_agenda from public.meeting_package_agendas
      where coop_id=pack.coop_id and package_id=pack.id;
    select array_agg(btrim(replace(replace(replace(replace(replace(replace(
        regexp_replace(x->>1,'<[^>]*>','','g'),'&#039;',chr(39)),'&#39;',chr(39)),
        '&quot;',chr(34)),'&lt;','<'),'&gt;','>'),'&amp;','&')) order by ord)
      into saved_titles from jsonb_array_elements(private.meeting_material_agenda_parts(doc.content_html))
        with ordinality j(x,ord) where x->>0='agenda-span';
    if coalesce(cardinality(titles),0)=0 or exists(select 1 from unnest(titles) t where nullif(t,'') is null)
       or saved_titles is distinct from titles or latest_agenda>doc.updated_at then
      raise exception 'MEETING_MATERIALS_REFRESH_REQUIRED' using errcode='PT409';
    end if;
    -- This is in the same transaction as the approval INSERT and its effects.
    -- A rejected or duplicate submission cannot leave a separately confirmed package.
    update public.meeting_packages set status='READY',updated_by=auth.uid()
      where id=pack.id and coop_id=pack.coop_id and status='DRAFT';
    if not found then raise exception 'MEETING_MATERIALS_CONFIRM_CHANGED' using errcode='PT409';end if;
  end if;
  return new;
end
$function$;
