'use strict';
// Run with the existing local Unix-socket-only archive verification harness.
// Tests use production migration source and synthetic users; never connect remotely.
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),child=require('node:child_process');
const harness=process.argv[2];
if(!harness)throw Error('Supply the repository-local archive-logs.cjs test harness path');
const {startIsolated,BIN}=require(path.resolve(harness));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'erp-board-member-check-'));
let db,checks=0;
const repo=path.resolve(__dirname,'../..');
const read=name=>fs.readFileSync(path.resolve(repo,name),'utf8');
const a=n=>"'aa000000-0000-4000-8000-"+String(n).padStart(12,'0')+"'";
const q=x=>"'"+String(x).replaceAll("'","''")+"'";
const v=(n=1,coop=100,admin=false,official=false,external='')=>
  "select set_config('qa.uid',"+(n?a(n):"''")+",false),set_config('qa.coop',"+a(coop)+",false),set_config('qa.admin',"+
  q(admin?'1':'0')+",false),set_config('qa.official',"+q(official?'1':'0')+",false),set_config('qa.external_id',"+q(external)+",false);";
try{
  db=startIsolated(tmp);
  const sql=(input,allowFailure=false)=>{
    const r=child.spawnSync(path.join(BIN.pg,'psql'),['-X','-qAt','-P','null=null','-v','ON_ERROR_STOP=1','-f','-'],{input,env:db.env,encoding:'utf8',maxBuffer:4e6});
    if(r.status!==0&&!allowFailure)throw Error(r.stderr);
    return r;
  };
  const model=(s,n,coop=100,admin=false,official=false,external='')=>sql(v(n,coop,admin,official,external)+"set role "+(n?'authenticated':'anon')+";"+s).stdout.trim().split('\n').at(-1);
  const check=(cond,msg)=>{assert.ok(cond,msg);checks++;};
  sql(read('reles/tests/member_board_privacy_fixture.sql'));
  sql(read('supabase/migrations/20261204025307_governance_board_material_publication.sql'));
  const release=fs.readdirSync(path.join(repo,'supabase/migrations')).filter(name=>/^\d{14}_member_portal_and_board_privacy\.sql$/.test(name));
  assert.equal(release.length,1,'apply the exact atomic release script');
  sql(read('supabase/migrations/'+release[0]));
  const pkg=a(201),assembly=a(202),priv=a(300),ordinary=a(301),pdfPrivate=a(401),pdfPublic=a(402),pdfCommon=a(403),notice=a(601),minute=a(602),ga=a(603);
  const toPath=x=>[a(100),pkg,x].map(t=>t.slice(1,-1)).join('/')+'.pdf';
  const marker=(id,agenda)=>'<section class="board-pdf-annex" data-board-pdf-id="'+id.slice(1,-1)+'"'+(agenda?' data-board-agenda-id="'+agenda.slice(1,-1)+'"':'')+'><header class="board-annex-heading"><h1>가상 PDF</h1></header></section>';
  const textAnnex=(id,agenda,title,body)=>'<section class="board-text-annex" data-board-annex-id="'+id+'" data-board-agenda-id="'+agenda.slice(1,-1)+'"><header class="board-annex-heading"><h1>'+title+'</h1></header><div class="board-annex-body"><p>'+body+'</p></div></section>';
  const html='<article class="board-one-paper"><p>RAW_SECRET_BODY</p></article>'+marker(pdfPrivate,priv)+marker(pdfPublic,ordinary)
    +textAnnex('private',priv,'private-text-title','PRIVATE_TEXT_BODY')+textAnnex('public',ordinary,'공개 규정','공개 규정 본문');
  sql(v(1,100,true)+
    "insert into coops(id,is_active) values ("+a(100)+",true),("+a(101)+",true),("+a(102)+",false);"+
    "insert into coop_members(id,coop_id,auth_user_id,status,member_id) values "+
      [[2,100,'정상'],[3,100,'active'],[4,100,'정상'],[5,100,'탈퇴'],[6,100,'승인대기'],[7,101,'정상'],[8,100,'정상']].map(([n,c,s])=>"("+[a(700+n),a(c),a(n),q(s),q('QA-'+n)].join(',')+")").join(',')+";"+
    "insert into coop_officials(id,coop_id,member_id,category,role,status) values (3,"+a(100)+",'QA-3','executive','이사','active'),(4,"+a(100)+",'QA-4','delegate','대의원','active'),(9,"+a(100)+",null,'executive','이사','active'),(8,"+a(100)+",'QA-8','executive','감사','active');"+
    "insert into meeting_packages(id,coop_id,meeting_type,title,meeting_date,start_time,location,status) values ("+pkg+","+a(100)+",'BOARD','가상 이사회',current_date+15,'10:00','가상 장소','READY'),("+assembly+","+a(100)+",'GENERAL_ASSEMBLY','가상 총회',current_date+16,'11:00','총회 장소','READY');"+
    "insert into meeting_package_agendas(id,package_id,coop_id,agenda_kind,title,summary,is_confidential,public_title,confidential_reason_code,decision_result,discussion_notes,sort_order) values "+
      "("+priv+","+pkg+","+a(100)+",'DECISION','PRIVATE_ORIGINAL_TITLE','PRIVATE_SUMMARY',true,E' \\t','개인정보 보호','PRIVATE_RESULT','PRIVATE_DISCUSSION',0),"+
      "("+ordinary+","+pkg+","+a(100)+",'REPORT','공개 안건','공개 요약',false,null,null,'공개 결과','공개 토론',1);"+
    "insert into meeting_package_documents(package_id,coop_id,document_type,title,content_html) values ("+pkg+","+a(100)+",'MATERIALS','가상 이사회 회의자료',"+q(html)+");"+
    "insert into meeting_package_pdf_attachments(id,package_id,coop_id,title,storage_path,original_filename,file_size,sort_order) values "+
      [[pdfPrivate,'PRIVATE_PDF_NAME',0],[pdfPublic,'공개 PDF',1],[pdfCommon,'공통 PDF',2]].map(([id,t,s])=>"("+[id,pkg,a(100),q(t),q(toPath(id)),q(t+'.pdf'),5000,s].join(',')+")").join(',')+";"+
    "insert into ref_approval(id,coop_id,doc_type,doc_no,status,meeting_package_id) values (651,"+a(100)+",'공문','QA-BOARD-NOTICE','완료',"+pkg+");"+
    "insert into minutes(id,coop_id,title,content,doc_type,visibility,status,requires_sign,signer_ids,doc_no,published_at,file_urls) values "+
      "("+notice+","+a(100)+",'가상 소집 공고','PRIVATE_NOTICE_BODY','NOTICE','MEMBERS','CLOSED',false,'{}','QA-BOARD-NOTICE',now(),null),"+
      "("+minute+","+a(100)+",'가상 의사록',"+q("PRIVATE_SIGNED_ORIGINAL<ul><li data-board-result-agenda-id=\""+ordinary.slice(1,-1)+"\">공개 안건 — <span data-board-result-value=\"true\">가결</span></li><li data-board-result-agenda-id=\""+priv.slice(1,-1)+"\">PRIVATE_RESULT — <span data-board-result-value=\"true\">보류</span></li></ul>")+",'MINUTES','MEMBERS','CLOSED',true,'{3,4}','QA-MINUTES',now(),'[\"attachments/minutes/private.pdf\"]'),"+
      "("+ga+","+a(100)+",'가상 총회','ASSEMBLY_ORIGINAL','GENERAL_ASSEMBLY','MEMBERS','CLOSED',true,'{4}','QA-ASSEMBLY',now(),null);"+
    "update meeting_packages set published_minute_id="+minute+" where id="+pkg+";"+
    "insert into coop_notices(id,coop_id,doc_no,source_approval_id,content,status) values (651,"+a(100)+",'QA-BOARD-NOTICE',651,'PRIVATE_NOTICE_ALIAS','published');"+
    "insert into storage.objects(id,bucket_id,name) values ("+a(800)+",'attachments','minutes/private.pdf'),("+a(801)+",'attachments','minutes/open.pdf');"+
    "insert into site_power_plants(id,coop_id,name,status,capacity,participation_capacity,project_type,progress_rate) values ("+a(901)+","+a(100)+",'가상 참여','준비중',6145,70,'participation',40),("+a(902)+","+a(100)+",'가상 직접','준비중',300,null,'direct',20),("+a(903)+","+a(101)+",'다른 조합','운영중',150,null,'direct',100);"
  );
  const json=(expr,...ctx)=>JSON.parse(model("select "+expr+";",...ctx));
  const projections=id=>'public.list_member_board_document_copies('+id+')';
  const get=(id,attachment)=>'public.get_board_meeting_material_files('+id+(attachment?','+attachment:'')+')';
  const excel=(n,expected)=>
    check(model("select count(*) from minutes where id in ("+minute+","+notice+");",n,100,false,true)===String(expected),'direct original ACL actor '+n);
  for(const n of [2,4,5,6,7,0])excel(n,0);
  for(const n of [3,8])excel(n,2);
  check(model("select count(*) from minutes where id in ("+minute+","+notice+");",9,100,false,false,'9')==='2','external director sees originals without member profile');
  check(model("select count(*) from storage.objects where name='minutes/private.pdf';",2)==='0','direct private PDF denied despite positive policy');
  check(model("select count(*) from storage.objects where name='minutes/open.pdf';",2)==='1','public attachment policy unchanged');
  check(model('select count(*) from coop_notices where id=651;',4)==='0','secondary notice alias protected');
  check(model("select content from minutes where id="+ga+";",4,100,false,true)==='ASSEMBLY_ORIGINAL','assembly unchanged');
  check(!JSON.stringify(json(projections(notice),2)).includes('PRIVATE_'),'board notice response contains no raw data');
  const detail=json(projections(minute),4);
  check(/비공개 안건/.test(detail[0]?.content)&&detail[0]?.content.includes('결과: 가결')
    &&!detail[0]?.content.includes('보류')&&!JSON.stringify(detail).includes('PRIVATE_'),'member/delegate safe title and canonical actual outcome');
  check(json(projections(minute),5).length===0&&json(projections(minute),6).length===0&&json(projections(minute),7,101).length===0,'withdrawn/pending/other coop no public copies');
  check(json('public.get_board_original_confidential_agendas('+minute+')',3)[0].title==='PRIVATE_ORIGINAL_TITLE','executive badge data');
  check(json('public.get_board_original_confidential_agendas('+minute+')',2).length===0,'ordinary no original metadata');
  const preview=(choices='{}')=>'public.preview_board_meeting_member_materials('+pkg+','+q(choices)+')';
  const publish=(revision,choices='{}')=>'public.publish_board_meeting_member_materials('+pkg+','+q(revision)+','+q(choices)+')';
  const baselinePreview=json(preview(),1,100,true);
  check(baselinePreview.files.length===1&&baselinePreview.files[0].id===pdfPublic.slice(1,-1),'linked confidential withheld; public linked PDF auto-included; common excluded by default');
  check(baselinePreview.content.includes('공개 규정 본문')&&!baselinePreview.content.includes('PRIVATE_'),'attached text projection respects linked agenda');
  const choices='{pdf:'+pdfCommon.slice(1,-1)+'}';
  const candidate=json(preview(choices),1,100,true);
  check(candidate.files.length===2&&!candidate.files.some(f=>f.storage_path),'common selected and no storage path in safe list');
  check(json(preview('{pdf:'+pdfPrivate.slice(1,-1)+'}'),1,100,true).files.length===1,'private linked file cannot be selected as common');
  const mid=q(json(publish(candidate.revision,choices),1,100,true).minute_id);
  const duplicate=sql(v(1,100,true)+"set role authenticated;select "+publish(candidate.revision,choices)+";",true);
  check(duplicate.status!==0&&duplicate.stderr.includes('BOARD_MATERIAL_PREVIEW_CHANGED'),'older or repeated approval cannot overwrite active publication');
  for(const [n,c,manager,official,allow] of [[1,100,true,false,3],[3,100,false,true,3],[2,100,false,false,2],[4,100,false,true,2]])
    check(json(get(mid),n,c,manager,official).length===allow,'scope file counts '+n);
  check(json(get(mid,pdfPrivate),2)===null,'ordinary direct attachment resolution excludes private PDF');
  sql("insert into coop_modules(coop_id,module_key,is_enabled) values ("+a(100)+",'documents',false);");
  check(json(projections(mid),2).length===0,'disabled document module cannot be bypassed with direct RPC');
  sql("update coop_modules set is_enabled=true where coop_id="+a(100)+" and module_key='documents';");
  check(!JSON.stringify(json(projections(mid),2)).includes('PRIVATE_'),'material API contains only safe data');
  check(json('public.get_member_portal_overview('+q('summary')+')',2).plants.total_kw===370,'participating capacity basis');
  check(json('public.get_member_portal_overview('+q('summary')+')',2).schedule.some(row=>row.material_id===mid.slice(1,-1)),'member-scoped schedule links published material');
  check(json('public.get_member_portal_overview('+q('summary')+')',5)===null,'withdrawn cannot read overview');
  const currentOverview=json('public.get_member_portal_overview('+q('summary')+')',2);
  check(currentOverview.share_unit===5000,'reviewed unit reaches first summary without a separate capital rules request');
  sql(v(1,100,true)+"update meeting_package_pdf_attachments set title='바뀐 별첨' where id="+pdfCommon+";");
  check(json(projections(mid),2).length===0,'changed source cannot leave reviewed member snapshot visible');
  check(json(get(mid),3,100,false,true).length===3,'executive publication auto-refresh remains');
  const stale=sql(v(1,100,true)+"set role authenticated;select "+publish(candidate.revision,choices)+";",true);
  check(stale.status!==0&&stale.stderr.includes('BOARD_MATERIAL_PREVIEW_CHANGED'),'stale preview fails without republishing');
  const hash=model("select md5(content) from minutes where id="+minute+";",3,100,false,true);
  sql(v(1,100,true)+"update meeting_package_agendas set summary='LATEST_WORKING_DRAFT' where id="+ordinary+";");
  check(!JSON.stringify(json(projections(minute),2)).includes('LATEST_WORKING_DRAFT'),'published minute uses the frozen public basis');
  check(model("select md5(content) from minutes where id="+minute+";",3,100,false,true)===hash,'signed original bytes unchanged');
  const object='minutes/'+a(100).slice(1,-1)+'/'+a(812).slice(1,-1)+'-0.pdf';
  const separate='minutes/'+a(100).slice(1,-1)+'/'+a(813).slice(1,-1)+'-0.pdf';
  sql("insert into storage.objects(id,bucket_id,name) values ("+a(813)+",'attachments',"+q(separate)+");");
  const cannotReuse=sql(v(1,100,true)+"set role authenticated; select public.prepare_board_original_attachment("+pkg+",true,"+q(separate)+");",true);
  check(cannotReuse.status!==0&&cannotReuse.stderr.includes('BOARD_ORIGINAL_ATTACHMENT_ALREADY_PRESENT'),'reservation cannot hide an existing independently uploaded object');
  check(model('select count(*) from storage.objects where name='+q(separate)+';',2)==='1','independent existing object remains readable');
  check(model('select public.prepare_board_original_attachment('+pkg+',true,'+q(object)+');',1,100,true)==='t','reserve an original before storage write');
  sql("insert into storage.objects(id,bucket_id,name) values ("+a(812)+",'attachments',"+q(object)+");");
  check(model('select count(*) from storage.objects where name='+q(object)+';',2)==='0','staging without linked minute does not expose PDF');
  sql(v(1,100,true)+"update meeting_package_agendas set is_confidential=false where id="+priv+";");
  check(!JSON.stringify(json(projections(minute),2)).includes('PRIVATE_'),'clearing a draft checkbox cannot disclose a previously protected signed agenda');
  sql(v(1,100,true)+"update meeting_packages set member_schedule_visible=false where id="+pkg+";");
  check(!json('public.get_member_portal_overview('+q('summary')+')',2).schedule.some(row=>row.category==='이사회'),'schedule toggle does not hide unrelated events');
  const noAssemblyPrivacy=sql(v(1,100,true)+"insert into meeting_package_agendas(package_id,coop_id,agenda_kind,title,is_confidential,confidential_reason_code) values ("+
    assembly+","+a(100)+",'REPORT','총회 가상 안건',true,'개인정보 보호');",true);
  check(noAssemblyPrivacy.status!==0&&noAssemblyPrivacy.stderr.includes('BOARD_AGENDA_PRIVACY_ONLY'),'assembly policy unchanged at the database boundary');
  sql("insert into coop_applications(id,coop_id,member_uid,member_id,type,status,amount) values "+
    "(900,"+a(100)+","+a(702)+",'QA-2','extra','pending',90000),"+
    "(901,"+a(100)+","+a(702)+",'QA-2','withdraw','pending',90000),"+
    "(902,"+a(100)+","+a(702)+",'QA-2','extra',null,90000);");
  check(json("public.modify_application(900,"+a(702)+",150000,'가상 수정')",2).success===true,'pending own application can be edited');
  for(const [id,msg] of [[901,'탈퇴 신청은 수정할 수 없습니다'],[902,'이미 처리된 신청서']]){
   const result=sql(v(2)+"set role authenticated;select public.modify_application("+id+","+a(702)+",150000,'가상 수정');",true);
   check(result.status!==0&&result.stderr.includes(msg),'noneditable application rejects before any update');
  }
  check(json('public.unpublish_board_meeting_materials('+pkg+')',1,100,true).published_at===null,'existing unpublish still closes both member and executive copies');
  const plan=sql(v(2)+"set role authenticated;explain (analyze,buffers) select * from minutes where coop_id="+a(100)+";").stdout;
  check(/InitPlan/.test(plan)&&/Buffers:/.test(plan),'RLS statement InitPlans observed');
  console.log(plan.split('\n').filter(x=>/InitPlan|Execution Time|Planning Time|Buffers:/.test(x)).join('\n'));
  const summaryPlan=sql(v(2)+"set role authenticated;explain (analyze,buffers) select public.get_member_portal_overview('summary');").stdout;
  check(/Buffers:/.test(summaryPlan)&&/Execution Time:/.test(summaryPlan),'overview query plan measured');
  console.log('overview',summaryPlan.split('\n').filter(x=>/Execution Time|Planning Time/.test(x)).join(' '));
  console.log('isolated PostgreSQL assertions:',checks);
}finally{
  db?.stop();
  fs.rmSync(tmp,{force:true,recursive:true});
}
