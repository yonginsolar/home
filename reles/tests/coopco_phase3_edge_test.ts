import {makePhoneHandler} from '../../supabase/functions/coopco-phone-verify/handler.ts';
import {makeUploadHandler} from '../../supabase/functions/coopco-external-upload/handler.ts';
import {digest,hex,hmacKey,sign,unhex,utf8} from '../../supabase/functions/_shared/coopco_phase3_edge.ts';
import type { Actor,Body } from '../../supabase/functions/_shared/coopco_phase3_edge.ts';

function equal(a:unknown,b:unknown){if(JSON.stringify(a)!==JSON.stringify(b))throw new Error('unexpected test result');}
const actorId='00000000-0000-4000-a000-000000000002',sessionId='aaaaaaaa-0000-4000-a000-000000000002';
const coop='cccccccc-0000-4000-a000-000000000002',testPhone='01090000123';
const matchKey='01'.repeat(32),otpKey='02'.repeat(32),otp='735821';
const flags:Record<string,string>={COOPCO_EXTERNAL_UPLOAD_ENABLED:'true',COOPCO_PHONE_OTP_ENABLED:'true',
  COOPCO_MATCH_HMAC_PEPPER:matchKey,COOPCO_PHONE_OTP_HMAC_KEY:otpKey,COOPCO_PHONE_OTP_SENDER:'0200000000'};
const req=(action:string,data:Body,origin='https://coopco.kr',method='POST')=>new Request('https://example.invalid/functions/v1/tool/'+action,{
  method,headers:{origin,'content-type':'application/json'},...((method==='POST')?{body:JSON.stringify(data)}:{})
});

Deno.test('SMS disabled, mock delivery, HMAC reservation, rate and failure',async()=>{
  let sent=0,calls=0,debug:Body={},rate=false,ack=true;
  const actor:Actor={userId:actorId,sessionId,rpc:(_name,args)=>{
    calls++;
    const a=args.p_action, data=args.p_data as Body;
    if(a==='reserve'){debug=data;return Promise.resolve({error:null,data:rate?{ok:false,code:'OTP_RATE_LIMIT'}:{ok:true}});}
    if(a==='delivered')return Promise.resolve({error:null,data:{ok:ack}});
    if(a==='confirm'){equal(data.code_hash,debug.code_hash);return Promise.resolve({error:null,data:{ok:true}});}
    throw new Error('unexpected database action');
  }};
  const mockSend=(to:string,_from:string,code:string)=>{
    equal(to,testPhone);equal(code,otp);sent++;return Promise.resolve(true);
  };
  const handler=makePhoneHandler(k=>flags[k],()=>Promise.resolve(actor),mockSend,()=>otp);
  const disabled=makePhoneHandler(k=>k==='COOPCO_PHONE_OTP_ENABLED'?undefined:flags[k],()=>Promise.resolve(actor),mockSend,()=>otp);
  equal((await disabled(req('request',{phone:testPhone}))).status,503);
  equal([sent,calls],[0,0]);
  equal((await handler(req('request',{phone:testPhone},'https://different.example'))).status,403);
  equal((await handler(req('request',{phone:testPhone},'https://coopco.kr','OPTIONS'))).status,204);
  equal((await handler(req('request',{phone:testPhone,another:'unused'}))).status,400);
  const issue=await handler(req('request',{phone:'+82-10-9000-0123'}));
  equal(issue.status,200);
  equal(issue.headers.get('cache-control'),'no-store');
  const session=await issue.json(), id=session.challenge_id;
  equal([sent,calls],[1,2]);
  equal(Object.keys(debug).sort(),['code_hash','id','phone_key','phone_last4','phone_sha256']);
  equal(debug.code_hash,await sign(await hmacKey(unhex(otpKey)),utf8('otp-v1:'+actorId+':'+id+':'+otp)));
  equal(debug.phone_key,await sign(await hmacKey(unhex(matchKey)),await digest(utf8(testPhone))));
  equal(String(debug.code_hash).length,64);
  equal((await handler(req('confirm',{challenge_id:id,code:otp}))).status,200);
  rate=true;equal((await handler(req('request',{phone:testPhone}))).status,429);equal(sent,1);
  rate=false;ack=false;equal((await handler(req('request',{phone:testPhone}))).status,503);equal(sent,2);
});

Deno.test('preview transmits only digests; ACL errors and commit replay response',async()=>{
  const captured:Body[]=[];
  let denied=false;
  const actor:Actor={userId:actorId,sessionId,rpc:(_name,args)=>{
    captured.push(args);
    return Promise.resolve(denied?{error:{code:'42501',message:'COOPCO_EXTERNAL_ADMIN_REQUIRED'},data:null}:
      {error:null,data:args.p_action==='preview'?{ok:true,rows:[{row_index:2,status:'unmatched'}]}:{ok:false,code:'COOPCO_SNAPSHOT_CHANGED'}});
  }};
  const handle=makeUploadHandler(k=>flags[k],()=>Promise.resolve(actor));
  const raw={row_index:2,phone_sha256:hex(await digest(utf8(testPhone))),name_sha256:hex(await digest(utf8('가상')))};
  const data={external_coop_id:coop,rows:[raw]};
  equal((await handle(req('preview',{...data,rows:[{...raw,phone:testPhone}]}))).status,400);
  equal(captured.length,0);
  const lookup=await handle(req('preview',data));
  equal(lookup.status,200);
  equal(await lookup.json(),{ok:true,rows:[{row_index:2,status:'unmatched'}]});
  equal(captured[0].p_data,{rows:[{row_index:2,phone_key:await sign(await hmacKey(unhex(matchKey)),unhex(raw.phone_sha256)),
    name_key:await sign(await hmacKey(unhex(matchKey)),unhex(raw.name_sha256))}]});
  equal((await handle(req('preview',{...data,upload_mode:'funding'}))).status,200);
  equal(captured[1].p_data,{...(captured[0].p_data as Body),upload_mode:'funding'});
  equal((await handle(req('preview',{...data,upload_mode:'invalid'}))).status,400);
  const plan={external_coop_id:coop,preview_id:crypto.randomUUID(),base_batch_id:null};
  equal((await handle(req('commit',plan))).status,409);
  denied=true;
  for(const [name,body] of [['preview',data],['commit',plan],['rollback',{external_coop_id:coop,batch_id:crypto.randomUUID()}]] as const)
    equal((await handle(req(name,body))).status,403);
});
