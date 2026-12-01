const { execFile,execFileSync }=require('node:child_process');
const { promisify }=require('node:util');
const assert=require('node:assert/strict');
const psql=promisify(execFile);
const port=process.env.COOPCO_PHASE3_TEST_PORT||'55494';
if(!/^\d{4,5}$/.test(port))throw new Error('local isolated PostgreSQL port required');
const args=['-XAtq','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p',port,'-d','phase3race'];
const admin='00000000-0000-4000-a000-000000000001',member='00000000-0000-4000-a000-000000000002';
const session='aaaaaaaa-0000-4000-a000-000000000001',coop='cccccccc-0000-4000-a000-000000000001';
const sync=q=>execFileSync('psql',[...args,'-c',q],{encoding:'utf8'}).trim();
const rpc=(action,arg)=>"public.coopco_external_upload_internal('"+admin+"','"+session+"','"+coop+"','"+action+"',"+arg+",repeat('01',32))";
const expression="extensions.hmac(extensions.digest('01090000002','sha256'),decode(repeat('01',32),'hex'),'sha256')";
async function main(){
  assert.equal(sync("select current_database() || ':' || inet_server_addr()"),'phase3race:127.0.0.1/32');
  sync(`update private.coopco_external_launch set enabled=true,phone_otp_enabled=true;
    insert into public.coopco_external_coops(id,coop_code,coop_name,is_active) values('${coop}','race-fixture','경합 합성 조합',true);
    insert into public.coopco_external_coop_admins(external_coop_id,user_id) values('${coop}','${admin}');
    insert into private.coopco_verified_phones(user_id,phone_key,phone_last4) values('${member}',${expression},'0002');
    insert into public.coopco_external_member_consents(user_id,external_coop_id,status,identity_version)
      select user_id,'${coop}','active',identity_version from private.coopco_verified_phones where user_id='${member}';`);
  const query="select "+rpc('preview',`jsonb_build_object('rows',jsonb_build_array(jsonb_build_object('row_index',2,
      'phone_key',encode(${expression},'hex'),'name_key',encode(private.coopco_p3_name_key('정상 일치',decode(repeat('01',32),'hex')),'hex'))))`);
  const choices=[JSON.parse(sync(query)),JSON.parse(sync(query))];
  for(const p of choices){assert.equal(p.base_batch_id,null);assert.equal(p.rows[0].status,'exact');}
  const results=await Promise.all(choices.map(async(p,i)=>{
    const plan={preview_id:p.preview_id,base_batch_id:p.base_batch_id,upload_mode:'summary',ledger_scope:null,
      as_of_date:'2026-11-30',unmatched_discarded_count:0,missing_existing_policy:'keep',
      exact_items:[{token:p.rows[0].opaque_match_token,row_index:2,capital_amount:i+1}],partial_requests:[]};
    const q='select '+rpc('commit',"'"+JSON.stringify(plan)+"'::jsonb");
    return JSON.parse((await psql('psql',[...args,'-c',q],{encoding:'utf8'})).stdout.trim());
  }));
  assert.equal(results.filter(r=>r.ok).length,1);
  assert.equal(results.filter(r=>r.code==='COOPCO_SNAPSHOT_CHANGED').length,1);
  assert.equal(sync("select count(*) from public.coopco_external_upload_batches where status='active'"),'1');
  assert.equal(sync("select count(*) from public.coopco_external_member_snapshots"),'1');
  console.log('2 concurrent PostgreSQL sessions: 1 active batch, 1 snapshot, 1 stale commit rejected');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
