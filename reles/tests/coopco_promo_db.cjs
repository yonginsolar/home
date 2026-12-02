const assert=require('node:assert/strict');
const {execFile,execFileSync}=require('node:child_process');
const {promisify}=require('node:util');
const call=promisify(execFile);
const {PROMO_PSQL='psql',PROMO_PORT='55592',PROMO_DB='promo_test'}=process.env;
const base=['-XqAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p',PROMO_PORT,'-d',PROMO_DB];
const A='a0000000-0000-0000-0000-000000000000',B='b0000000-0000-0000-0000-000000000000',C='c0000000-0000-0000-0000-000000000000';
const U='10000000-0000-0000-0000-000000000001',V='10000000-0000-0000-0000-000000000002',P='10000000-0000-0000-0000-000000000004';
const literal=x=>"'"+String(x).replaceAll("'","''")+"'";
const set=(who,coop=A,role='')=>`set test.actor='${who}';set test.coop='${coop}';set test.role='${role}';`;
const sql=(query)=>execFileSync(PROMO_PSQL,[...base,'-c',query],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const as=(who,coop,role,query)=>sql(set(who,coop,role)+'set role authenticated;'+query);
const rejected=(f,msg)=>assert.throws(f,e=>e.status===1&&(msg==='permission denied'?
  /permission denied|insufficient_privilege/.test(e.stderr):String(e.stderr).includes(msg)));
const image='coopco-promo/'+A+'/cd000000-0000-0000-0000-000000000000.png';
const payload={coop_id:A,category:'조합원 소식',sub_tag:'인터뷰',title:'가상 글',summary:'가상 요약',is_published:true,
  apply_enabled:true,apply_has_fee:true,apply_fee_amount:10000,apply_capacity:1,apply_extra_question:'질문',
  body_blocks:[{type:'qa',q:'질문',a:'**강조**'}],cta_preset:'extra_capital'};
const save=(who,coop,role,p)=>JSON.parse(as(who,coop,role,`select coopco_promo_admin_save_post(${literal(JSON.stringify(p))});`));
(async()=>{
  assert.equal(JSON.parse(as(U,A,'site.admin','select coopco_promo_admin_context();')).allowed,true);
  assert.equal(JSON.parse(as(V,B,'member.admin','select coopco_promo_admin_context();')).allowed,true);
  assert.equal(JSON.parse(as(V,C,'member.admin','select coopco_promo_admin_context();')).allowed,false);
  assert.equal(JSON.parse(as(U,A,'','select coopco_promo_admin_context();')).allowed,false);
  assert.equal(JSON.parse(as(P,A,'platform','select coopco_promo_admin_context();')).coops.length,2);
  rejected(()=>save(U,A,'site.admin',{...payload,coop_id:B}),'permission denied');
  rejected(()=>save(U,A,'site.admin',{...payload,coop_id:null}),'permission denied');
  rejected(()=>save(U,A,'site.admin',{...payload,is_pinned:true}),'permission denied');
  rejected(()=>save(U,A,'site.admin',{...payload,body_blocks:[{type:'paragraph',text:'<img onerror=example>'}]}),'COOPCO_INVALID_BLOCKS');
  rejected(()=>save(U,A,'site.admin',{...payload,cover_image_path:'https://example.org/photo.png'}),'COOPCO_INVALID_IMAGE');
  for(const target_url of ['http://example.org','javascript:0','https://a.example@b.example'])
    rejected(()=>save(U,A,'site.admin',{...payload,cta_preset:'external',target_url}),'COOPCO_INVALID_URL');
  sql(`insert into storage.objects values ('attachments','${image}','{"size":20,"mimetype":"image/png"}','{}'),
          ('attachments','legacy/image.png','{}','{}');`);
  const draft=save(U,A,'site.admin',{...payload,title:'임시저장',is_published:false,cover_image_path:image});
  assert.equal(as(U,A,'site.admin',`select coopco_promo_image_access('${image}');`),'t');
  assert.equal(as(V,B,'member.admin',`select coopco_promo_image_access('${image}');`),'f');
  assert.equal(as(U,A,'site.admin',`select count(*) from storage.objects where name='${image}';`),'0','signed-path reads are blocked even to managers');
  assert.equal(as(U,A,'site.admin',`select count(*) from storage.objects where name='legacy/image.png';`),'1');
  const post=save(U,A,'site.admin',{...payload,cover_image_path:image}),id=post.id;
  assert.equal(JSON.parse(as(U,A,'','select coopco_list_promo_posts();')).items.length,0);
  rejected(()=>as(V,B,'',`select coopco_submit_promo_application('${id}',true,null);`),'permission denied');
  rejected(()=>as(V,B,'',`select coopco_record_promo_metric('${id}','view');`),'permission denied');
  rejected(()=>as(V,B,'member.admin',`select coopco_promo_admin_list_applications('${id}');`),'permission denied');
  rejected(()=>as(V,B,'member.admin',`select coopco_promo_admin_delete_post('${id}');`),'permission denied');
  rejected(()=>as(U,A,'site.admin',`select coopco_promo_admin_list_import_sources('external_news');`),'permission denied');
  const n=as(U,A,'site.admin','select coopco_promo_admin_enqueue_from_notice(1);');
  assert.equal(as(U,A,'site.admin','select coopco_promo_admin_enqueue_from_notice(1);'),n);
  assert.equal(sql(`select is_published from coopco_promo_posts where id='${n}';`),'f');
  rejected(()=>as(U,A,'site.admin','select coopco_promo_admin_enqueue_from_notice(2);'),'permission denied');
  sql(set(U)+`insert into coop_boards(id,coop_id,author_id,category,title,content,promo_share_consent) values
    (1,'${A}','${U}','free','동의 글','본문',true),(2,'${A}','${U}','executive','비공개','본문',false),
    (3,'${A}','${U}','free','미동의','본문',false);`);
  assert.deepEqual(JSON.parse(as(U,A,'site.admin',`select coopco_promo_admin_list_import_sources('coop_board');`)).map(x=>x.title),['동의 글']);
  rejected(()=>as(V,A,'site.admin','select coopco_promo_board_set_consent(3,true);'),'permission denied');
  rejected(()=>as(U,A,'','select coopco_promo_board_set_consent(2,true);'),'permission denied');
  const board=save(U,A,'site.admin',{...payload,title:'동의 복사',source_kind:'coop_board',source_ref_id:'1'});
  assert.equal(as(U,A,'','select coopco_promo_board_set_consent(1,false);'),'f');
  assert.equal(sql(`select private.coopco_promo_is_live(p) from coopco_promo_posts p where id='${board.id}';`),'f');
  as(U,A,'','select coopco_set_promo_opt_in(true);');as(V,B,'','select coopco_set_promo_opt_in(true);');
  const forA=JSON.parse(as(U,A,'','select coopco_list_promo_posts();')).items.find(p=>p.id===id);
  const forB=JSON.parse(as(V,B,'','select coopco_list_promo_posts();')).items.find(p=>p.id===id);
  assert.equal(forA.is_member_of_post_coop,true);
  assert.equal(forB.is_member_of_post_coop,false);
  assert.equal(forB.my_applicant_preview.phone_masked,'***-****-0002');
  assert.equal(as(V,B,'',`select coopco_promo_image_access('${image}');`),'t');
  rejected(()=>as(V,B,'',`select coopco_submit_promo_application('${id}',false,null);`),'permission denied');
  const results=await Promise.allSettled([[U,A],[V,B]].map(([who,coop])=>call(PROMO_PSQL,[...base,'-c',
    set(who,coop)+`set role authenticated;select coopco_submit_promo_application('${id}',true,'합성');`])));
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
  assert.match(results.find(x=>x.status==='rejected').reason.stderr,/COOPCO_PROMO_FULL/);
  const row=JSON.parse(sql(`select to_jsonb(a) from coopco_promo_applications a where post_id='${id}';`));
  assert.equal(row.applicant_phone,row.user_id===U?'010-0000-0001':'010-0000-0002');
  assert.equal(as(U,A,'site.admin',`select coopco_promo_admin_set_fee_paid('${row.id}',true);`),'t');
  assert.equal(as(row.user_id,row.user_id===U?A:B,'',`select coopco_cancel_promo_application('${id}');`),'t');
  assert.equal(sql(`select status||':'||(applicant_phone is null)::text from coopco_promo_applications where id='${row.id}';`),'cancelled:true');
  const second=row.user_id===U?V:U;
  assert.equal(JSON.parse(as(second,second===U?A:B,'',`select coopco_submit_promo_application('${id}',true,null);`)).applied,true);
  assert.equal(as(U,A,'',`select coopco_record_promo_metric('${id}','view');`),'t');
  assert.equal(as(U,A,'',`select coopco_record_promo_metric('${id}','click');`),'t');
  assert.equal(sql(`select view_count||','||click_count from coopco_promo_posts where id='${id}';`),'1,1');
  const changed=save(P,B,'platform',{id,expected_updated_at:post.updated_at,is_pinned:true,is_published:false});
  assert.equal(changed.is_pinned,true);
  assert.equal(as(V,B,'',`select coopco_promo_image_access('${image}');`),'f');
  assert.equal(sql(`select action from erp_audit_logs where entity_id='${id}';`),'UNPUBLISH');
  const shared=save(P,A,'platform',{...payload,coop_id:null,title:'공동 가상 캠페인',cta_preset:'none',is_pinned:true});
  assert.equal(shared.category,'공동 캠페인');
  assert.equal(as(P,A,'platform',`select coopco_promo_admin_delete_post('${shared.id}');`),'t');
  assert.equal(sql(`select action from erp_audit_logs where entity_id='${shared.id}';`),'DELETE');
  assert.equal(draft.cover_image_path,image);
  console.log('PASS: tenant / platform audit / opt-in / private media / import / board consent / capacity concurrency / fee / cancellation / metrics');
})().catch(e=>{console.error(e);process.exitCode=1;});
