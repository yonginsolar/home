alter table public.coop_officials add official_member_type text,add official_identity_code text,add official_identity_kind text;
alter table public.meeting_packages add chair_official_id bigint,add attendee_official_ids bigint[],add signer_official_ids bigint[];
create function public.void_official_record(id bigint, expected bigint, reason text)
returns jsonb language sql as $$update public.coop_officials o set status='voided' where o.id=$1 and o.record_revision=$2 returning '{"status":"voided"}'::jsonb$$;
alter table public.ref_company_info add primary key(coop_id,key);
\ir supabase/migrations/20261203043509_registry_city_report_v2.sql

do $$
declare
 c uuid:='10000000-0000-0000-0000-000000000002';
 d date:=(clock_timestamp() at time zone 'Asia/Seoul')::date;
 x jsonb; r uuid; previous uuid;
begin
 perform set_config('test.coop',c::text,true);
 perform set_config('test.host',c::text,true);
 perform set_config('test.allow','yes',true);
 insert into public.ref_company_info values(c,'ceoName','가상 전임');
 insert into public.coop_officials(id,coop_id,member_id,name,role,category,is_registered,status,term_start_date,term_end_date,term_count,record_origin)
 values(201,c,'C1','가상 전임','이사장','executive',true,'active',d-10,d+40,1,'manual'),
 (202,c,'D1','가상 감사','감사','executive',true,'active',d-10,d+40,1,'manual');
 x:=public.erp_registry_resignation('register',c,201,null,jsonb_build_object('effective_on',d+5,'reason','가상 미래 사임'));
 r:=(x->>'revision')::uuid;
 if r is null or x->>'officer_status'<>'active' or (x->>'successor_required')::boolean is distinct from true
   or private.registry_signer_unavailable(c,201,d) then raise exception 'future chair closed prematurely: %',x;end if;
 begin
  perform public.erp_registry_resignation('lock_output',c,201,r,'{"successor_id":"203"}');
  raise exception 'output had no successor';
 exception when sqlstate 'PT409' then if sqlerrm<>'REGISTRY_RESIGNATION_SUCCESSOR_REQUIRED' then raise;end if;end;
 insert into public.coop_officials(id,coop_id,member_id,name,role,category,is_registered,status,term_start_date,term_end_date,term_count,record_origin)
 values(203,c,'C2','가상 후임','이사장','executive',true,'active',d,d+60,1,'manual');
 x:=public.erp_registry_resignation('get',c,201,r,'{}');
 if x->>'officer_status' is distinct from 'resignation_pending' or x->>'successor_id' is distinct from '203'
   or x->>'authority_ended_at' is null or x->>'document_output_at' is not null or not private.registry_signer_unavailable(c,201,d)
   or (select count(*) from public.ref_company_info where coop_id=c and key in ('chairman_name','ceoName') and value='가상 후임')<>2
   then raise exception 'successor transition or preview lock: %',x;end if;
 begin
  perform public.erp_registry_resignation('cancel',c,201,r,'{}');
  raise exception 'successor cancellation bypass';
 exception when sqlstate 'PT409' then if sqlerrm<>'REGISTRY_RESIGNATION_SUCCESSOR_ACTIVE' then raise;end if;end;
 begin
  perform public.erp_registry_resignation('lock_output',c,201,r,'{"successor_id":"201"}');
  raise exception 'old identity accepted';
 exception when sqlstate 'PT409' then null;end;
 x:=public.erp_registry_resignation('lock_output',c,201,r,'{"successor_id":"203"}');
 if x->>'document_output_at' is null or x->>'revision' is distinct from r::text then raise exception 'output not locked: %',x;end if;
 begin
  perform public.erp_registry_resignation('update',c,201,r,jsonb_build_object('effective_on',d+8,'reason','수정 시도'));
  raise exception 'locked update accepted';
 exception when sqlstate 'PT409' then if sqlerrm<>'REGISTRY_RESIGNATION_LOCKED' then raise;end if;end;
 x:=public.erp_registry_resignation('register',c,202,null,jsonb_build_object('effective_on',d+6,'reason','가상 감사'));
 previous:=(x->>'revision')::uuid;
 begin
  perform public.erp_registry_resignation('update',c,202,previous,jsonb_build_object('effective_on',d+41,'reason','임기 초과'));
  raise exception 'out-of-term allowed';
 exception when invalid_parameter_value then null;end;
 x:=public.erp_registry_resignation('update',c,202,previous,jsonb_build_object('effective_on',d+7,'reason','미래일 정정'));
 r:=(x->>'revision')::uuid;
 if r is null or r=previous or x->>'officer_status' is distinct from 'active' then raise exception 'future edit: %',x;end if;
 x:=public.erp_registry_resignation('cancel',c,202,r,'{}');
 if x->>'officer_status' is distinct from 'active' or x->>'revision' is not null then raise exception 'future cancellation: %',x;end if;
 x:=public.erp_registry_resignation('register',c,202,null,jsonb_build_object('effective_on',d,'reason','효력 당일'));
 if x->>'officer_status' is distinct from 'resignation_pending' then raise exception 'same-day authority';end if;
 x:=public.erp_registry_resignation('update',c,202,(x->>'revision')::uuid,jsonb_build_object('effective_on',d+2,'reason','효력일 정정'));
 if x->>'officer_status' is distinct from 'active' or private.registry_signer_unavailable(c,202,d) then raise exception 'unlocked future correction: %',x;end if;
end $$;
select 'PASS v2 isolated successor authority, shared names, future dates, output lock and cancel';

do $$
declare
 c uuid:='10000000-0000-0000-0000-000000000003';
 d date:=(clock_timestamp() at time zone 'Asia/Seoul')::date;
 m uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); request_id uuid:=gen_random_uuid();
 f text:=c||'/resignations/301/portal-'||request_id||'.pdf';
 x jsonb; cont bigint;
begin
 perform set_config('test.coop',c::text,true);
 perform set_config('test.host',c::text,true);
 perform set_config('test.actor',a::text,true);
 insert into public.coops values(c,true,'가상 연속성 조합');
 insert into public.coop_members(id,coop_id,member_id,auth_user_id,status,member_type,name,birth_date)
 values(m,c,'CT',a,'정상','개인','가상 연속 이사장',date '1970-01-01');
 insert into public.coop_officials(id,coop_id,member_id,name,role,category,is_registered,status,term_start_date,term_end_date,term_count,record_origin)
 values(301,c,'CT','가상 연속 이사장','이사장','executive',true,'active',d-10,d+40,1,'manual');
 x:=public.member_get_official_document_payload(c,m,301,'resign');
 insert into storage.objects(id,bucket_id,name,metadata,version,user_metadata)
 values(gen_random_uuid(),'official-documents',f,'{"size":1500,"mimetype":"application/pdf"}','1',jsonb_build_object('portal_intent',repeat('e',64)));
 perform public.member_submit_official_resignation(c,m,a,301,request_id,d+5,'연속 이사 시험','chair_only',null,x->'identity',x->>'name',repeat('e',64));
 begin
  perform public.erp_registry_resignation('register',c,301,null,jsonb_build_object('effective_on',d+5,'reason','직접 우회'));
  raise exception 'portal guard failed';
 exception when sqlstate 'PT409' then if sqlerrm<>'OFFICIAL_PORTAL_REQUEST_PENDING' then raise;end if;end;
 x:=public.erp_list_official_resignation_requests(c)->0;
 if x->>'term_end_date' is distinct from (d+40)::text then raise exception 'portal missing term: %',x;end if;
 x:=public.erp_process_official_resignation_request(c,request_id,'link',d+5,null);
 if x->>'status' is distinct from 'linked_registry' or x->>'continuation' is not null
  or (select status from public.coop_officials where id=301) is distinct from 'active'
 then raise exception 'future portal link: %',x;end if;
 x:=public.erp_registry_resignation('get',c,301,null,'{}');
 perform public.erp_registry_resignation('cancel',c,301,(x->>'revision')::uuid,'{}');
 if (select status from public.coop_official_resignation_requests where id=request_id) is distinct from 'submitted' then raise exception 'request not restored';end if;
 x:=public.erp_process_official_resignation_request(c,request_id,'link',d,null);
 cont:=(x->>'continuation')::bigint;
 if cont is null or not public.erp_registry_source_continuation_ids(c) @> jsonb_build_array(cont::text) then raise exception 'continuation source not detected';end if;
 x:=public.erp_registry_resignation('get',c,301,null,'{}');
 perform public.erp_registry_resignation('cancel',c,301,(x->>'revision')::uuid,'{}');
 if (select status from public.coop_officials where id=301) is distinct from 'active'
  or (select status from public.coop_officials where id=cont) is distinct from 'voided'
  or not exists(select from public.erp_audit_logs where coop_id=c and action='registry.resignation_cancel')
 then raise exception 'continuation cancellation or audit missing';end if;
end $$;
select 'PASS portal future link, admin bypass denial, submitted restoration, chair continuity cleanup and audit';
