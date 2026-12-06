(function(root){
  'use strict';
  const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const idPattern=/^[1-9]\d*$/;
  const dayPattern=/^\d{4}-\d{2}-\d{2}$/;
  const digPattern=/^[0-9a-f]{64}$/;
  const expiry=10000;
  const types=Object.freeze({'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png'});
  const bucket='official-documents',maxProofSize=10485760;
  const mimeFor=ext=>Object.keys(types).find(mime=>types[mime]===ext);
  const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
  const known=new Map([
    ['REGISTRY_RESIGNATION_CHANGED','다른 곳에서 사임 건이 바뀌었습니다. 다시 확인해 주세요.'],
    ['REGISTRY_RESIGNATION_DENIED','현재 조합의 사임 처리 권한을 확인해 주세요.'],
    ['REGISTRY_RESIGNATION_DOCUMENT','선택한 사임서를 확인하지 못했습니다.'],
    ['REGISTRY_RESIGNATION_COMPLETION_DATE','등기 완료일은 사임 효력일부터 오늘까지 입력해 주세요.']
  ]);

  async function validateFile(file){
    const ext=types[file?.type];
    const filename=file?.name?.trim().normalize('NFC');
    if(!Object.hasOwn(types,file?.type)||!file.size||file.size>maxProofSize||!filename||filename.length>255||/[\x00-\x1f\x7f]/.test(filename))return null;
    const bytes=new Uint8Array(await file.arrayBuffer());
    try{
      const valid=ext==='pdf'?new TextDecoder().decode(bytes.subarray(0,5))==='%PDF-'
        :ext==='png'?[137,80,78,71,13,10,26,10].every((byte,i)=>bytes[i]===byte)
          :bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
      if(!valid)return null;
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
      return {ext,digest,filename,size:file.size};
    }finally{bytes.fill(0);}
  }

  function validProof(p){
    return !!p&&!!mimeFor(p.ext)&&Number.isSafeInteger(p.size)&&p.size>=1&&p.size<=maxProofSize
      &&typeof p.filename==='string'&&p.filename===p.filename.trim()&&p.filename.length>=1&&p.filename.length<=255
      &&!/[\x00-\x1f\x7f]/.test(p.filename)&&['queued','sent','stored','rejected'].includes(p.state);
  }
  function rejectedBeforeStorage(error){
    return /^(?:FILE_[A-Z_]+|IMAGE_REQUIRED|UPLOAD_LIMIT|AUTH_REQUIRED|UPLOAD_BUCKET|UPLOAD_PATH)$/.test(error?.code||'');
  }

  function create({client,dialog,context,onNew,onCompleted,returnFocus}){
    const get=k=>dialog.querySelector('[data-filing-'+k+']');
    const form=get('form'), who=get('officer'), effective=get('effective'), file=get('file'), existing=get('existing'), fileLabel=get('file-label');
    const day=get('day'), status=get('status'), submit=get('submit'), retry=get('retry'), closeButton=get('close');
    const active=new Map(); let view=null;
    function same(v){const c=context();return !!v&&c.allowed&&v.key===c.key&&v.coop===c.coop&&v.actor===c.actorId;}
    function current(v){return view===v&&dialog.open&&same(v);}
    function recordKey(v){return 'erp:official-filing:v1:'+v.actor+':'+v.coop+':'+v.id;}
    function getReceipt(v){
      try{
        const entry=JSON.parse(root.localStorage.getItem(recordKey(v))||'null');
        if(!entry||!uuid.test(entry.id)||!uuid.test(entry.revision)||!dayPattern.test(entry.day)
          ||(entry.digest!==null&&!digPattern.test(entry.digest)))return null;
        // Old receipts have a digest but no dispatch state. Treat them as possibly sent.
        return {...entry,proof:entry.digest!==null&&validProof(entry.proof)?entry.proof:null};
      }catch(_){return null;}
    }
    function putReceipt(v,r){
      const key=recordKey(v);
      try{
        if(!r){root.localStorage.removeItem(key);return root.localStorage.getItem(key)===null;}
        const value=JSON.stringify(r);
        root.localStorage.setItem(key,value);return root.localStorage.getItem(key)===value;
      }catch(_){return false;}
    }
    const proofPath=(v,job)=>v.coop+'/resignations/'+v.id+'/registry-'+job.id+'.'+job.proof.ext;
    const isProofReady=v=>!!v.job?.proof&&v.verifiedProof===v.job.id;
    function updateProof(v,job,priorState,state){
      const newest=getReceipt(v);
      if(newest?.id!==job.id||newest.proof?.state!==priorState)return null;
      const next={...newest,proof:{...newest.proof,state}};
      return putReceipt(v,next)?next:null;
    }
    async function checkProof(v,job,signal){
      const path=proofPath(v,job),p=job.proof;
      const {data,error}=await root.ERPReadDeadline.run(activeSignal=>root.ERPReadDeadline.query(client.rpc('erp_resolve_official_upload_attempt',{
        p_coop:v.coop,p_actor:v.actor,p_bucket:bucket,p_path:path,p_bytes:p.size,p_mime:mimeFor(p.ext),p_revision:job.revision
      }),activeSignal),{signal,timeoutMs:expiry});
      if(error)throw error;
      return data?.outcome;
    }
    function validDay(v){return dayPattern.test(day.value)&&day.value>=v.row.effective_on&&day.value<=today();}
    function sync(v){
      if(!current(v))return;
      const usable=!!v.row?.revision&&!v.row.completed_on&&v.row.eligible===true;
      form.hidden=!usable; form.setAttribute('aria-busy',String(!!v.busy||!!v.read));
      const hasFile=!!v.row?.signed_at, verified=usable&&isProofReady(v);
      existing.hidden=!hasFile&&!verified;
      existing.textContent=hasFile?'등록된 사임서: '+v.row.signed_name:verified?'저장이 확인된 사임서: '+v.job.proof.filename:'';
      fileLabel.hidden=hasFile||verified||!!(v.job?.proof&&v.job.proof.state!=='queued');
      file.disabled=!usable||fileLabel.hidden||!!v.busy||!!v.read;
      day.disabled=!usable||!!v.busy||!!v.read||!!v.job;
      retry.hidden=!!v.read||!!v.busy||!v.check;
      retry.textContent=v.job?.digest&&!verified?'사임서 저장 결과 확인':v.job?'반영 결과 다시 확인':'다시 불러오기';
      submit.disabled=!usable||!!v.busy||!!v.read||!!(v.job&&!v.retryReady)
        ||(usable&&!validDay(v))||!!(v.job?.digest&&!verified&&!(v.job.proof?.state==='queued'&&file.files?.length));
    }
    function close(restore=true){
      const v=view;view=null;v?.read?.abort();
      if(dialog.open)dialog.close();
      file.value='';day.value='';who.textContent=effective.textContent=status.textContent=existing.textContent='';
      form.hidden=true;retry.hidden=true;
      if(restore&&same(v)){
        const target=v.trigger?.isConnected?v.trigger:returnFocus?.();target?.focus({preventScroll:true});
      }
    }
    function scopeReply(v,r){return r?.coop_id===v.coop&&String(r.official_id)===v.id;}
    const args=(v,a,rev=null,values={})=>({p_action:a,p_coop:v.coop,p_official:v.id,p_revision:rev,p_values:values});
    function finish(v,r){
      if(!scopeReply(v,r)||!r.completed_on||r.officer_status!=='inactive')return false;
      const exact=v.job&&r.city_report_confirmed===true&&r.filing_request_id===v.job.id&&r.completed_on===v.job.day;
      const job=getReceipt(v);
      if(job?.id===v.job?.id)putReceipt(v,null);
      const displayed=current(v);
      if(displayed){
        v.row=r;v.job=null;v.check=false;v.retryReady=false;v.verifiedProof=null;file.value='';
        status.textContent=exact?'시청 신고 및 등기 완료를 반영했습니다.':'이미 사임 처리가 완료된 건입니다.';
        root.ErpWorkspaceResume?.checkpoint?.(form);sync(v);
      }
      if(same(v)&&(exact||displayed))onCompleted?.();
      return true;
    }
    async function read(v){
      if(!current(v)||v.read||v.busy)return;
      const controller=new AbortController();v.read=controller;v.job=getReceipt(v);v.retryReady=false;v.verifiedProof=null;
      status.textContent=v.job?'사임 반영 결과를 확인하고 있습니다.':'기존 사임 건을 확인하고 있습니다.';
      sync(v);
      try{
        const {data:r,error}=await root.ERPReadDeadline.run(signal=>root.ERPReadDeadline.query(client.rpc('erp_registry_resignation',args(v,'get')),signal),{timeoutMs:expiry,signal:controller.signal});
        if(!current(v))return;
        if(error)throw error;
        if(!scopeReply(v,r))throw Error('SCOPE');
        if(finish(v,r))return;
        if(!r.revision||r.legacy){
          if(v.job){putReceipt(v,null);v.job=null;}
          if(!r.revision&&!r.legacy&&r.eligible===true&&v.canStart){
            close(false);if(same(v))onNew?.(v.id,v.trigger);return;
          }
          v.row=null;v.check=false;status.textContent='아직 시청 변경신고에서 등록한 사임 건이 없습니다.';return;
        }
        if(!uuid.test(r.revision)||!dayPattern.test(r.effective_on))throw Error('CASE');
        const changed=v.job&&v.job.revision!==r.revision;
        if(changed){putReceipt(v,null);v.job=null;file.value='';day.value='';}
        v.row=r;v.check=!!v.job;who.textContent=[r.name,r.role].filter(Boolean).join(' · ');
        effective.textContent='사임 효력일 '+r.effective_on;day.min=r.effective_on;day.max=today();
        if(v.job)day.value=v.job.day;
        if(r.eligible!==true){status.textContent='현재 상태에서는 사임을 종결할 수 없습니다.';return;}
        if(!v.job?.digest){
          v.retryReady=!!v.job;
          status.textContent=changed?'사임 건이 바뀌었습니다. 최신 내용을 확인해 주세요.'
            :v.job?'완료가 아직 확인되지 않았습니다. 같은 요청을 재시도할 수 있습니다.':'';
          return;
        }
        let job=v.job;
        if(r.signed_at){status.textContent='사임서가 이미 등록되어 있습니다. 사임 건의 최신 상태를 확인해 주세요.';return;}
        if(!job.proof){
          const selected=file.files?.[0];
          const meta=selected?await validateFile(selected):null;
          if(!current(v))return;
          if(!meta||meta.digest!==job.digest){
            status.textContent='이전 요청에 사용한 같은 사임서를 선택한 뒤 저장 결과를 확인해 주세요.';
            return;
          }
          job={...job,proof:{ext:meta.ext,filename:meta.filename,size:meta.size,state:'sent'}};
          if(getReceipt(v)?.id!==job.id||!putReceipt(v,job))throw Error('RECEIPT_STORAGE');
          v.job=job;
        }
        if(job.proof.state==='rejected'){
          if(getReceipt(v)?.id!==job.id||!putReceipt(v,null))throw Error('RECEIPT_STORAGE');
          v.job=null;v.check=false;file.value='';
          status.textContent='사임서가 저장되지 않았습니다. 파일을 확인한 뒤 다시 선택해 주세요.';return;
        }
        if(job.proof.state==='queued'){
          v.retryReady=true;
          status.textContent='사임서가 아직 전송되지 않았습니다. 같은 파일로 이어서 진행해 주세요.';return;
        }
        status.textContent='사임서 저장 결과를 확인하고 있습니다.';
        let outcome;
        try{outcome=await checkProof(v,job,controller.signal);}
        catch(error){
          if(current(v))status.textContent=error?.code==='ERP_READ_TIMEOUT'
            ?'사임서 저장 결과 조회 시간이 초과되었습니다. 다시 확인해 주세요.':'사임서 저장 결과를 확인하지 못했습니다. 다시 확인해 주세요.';
          return;
        }
        if(!current(v))return;
        const newest=getReceipt(v);
        if(newest?.id!==job.id){
          status.textContent='다른 탭에서 요청 상태가 바뀌었습니다. 반영 결과를 다시 확인해 주세요.';return;
        }
        if(outcome==='not_applied'){
          if(!putReceipt(v,null))throw Error('RECEIPT_STORAGE');
          v.job=null;v.check=false;v.retryReady=false;
          status.textContent='사임서가 저장되지 않았습니다. 파일을 다시 올리거나 첨부 없이 진행할 수 있습니다.';return;
        }
        if(outcome==='changed'){
          v.check=true;
          status.textContent='사임 건이 바뀌었습니다. 최신 상태를 다시 확인해 주세요.';return;
        }
        if(outcome!=='stored'){
          status.textContent='사임서 저장을 아직 확인하지 못했습니다. 파일을 다시 올리지 않고 결과만 확인합니다.';return;
        }
        v.job=newest.proof?.state==='stored'?newest:updateProof(v,job,'sent','stored');
        if(!v.job)throw Error('RECEIPT_STORAGE');
        v.verifiedProof=job.id;v.retryReady=true;
        status.textContent='이미 저장된 사임서를 확인했습니다. 다시 올리지 않고 이 파일로 완료할 수 있습니다.';
      }catch(error){
        if(current(v)){
          v.check=true;
          if(error?.message!=='RECEIPT_STORAGE')v.row=null;
          status.textContent=error?.message==='RECEIPT_STORAGE'?'결과 확인 정보를 보관하지 못했습니다. 다시 확인해 주세요.'
            :known.get(error?.message)||'사임 건을 확인하지 못했습니다. 다시 확인해 주세요.';
        }
      }finally{if(view===v&&v.read===controller){v.read=null;sync(v);}}
    }
    async function save(v){
      if(!current(v)||submit.disabled||v.busy||v.read)return;
      const reuse=isProofReady(v), chosen=reuse||v.row.signed_at?null:file.files?.[0]||null, date=day.value;
      const lock='official-filing:'+v.coop+':'+v.id;
      if(active.has(lock))return;
      const send=async granted=>{
        if(!granted){status.textContent='다른 탭에서 사임을 처리하고 있습니다.';v.check=true;return;}
        if(!current(v)||!validDay(v)||date!==day.value||(!reuse&&!v.row.signed_at&&chosen!==(file.files?.[0]||null)))return;
        const receipt=getReceipt(v);
        if(receipt&&(!v.retryReady||v.job?.id!==receipt.id)){
          v.job=receipt;v.check=true;v.retryReady=false;status.textContent='기존 완료 요청의 반영 결과를 먼저 확인해 주세요.';return;
        }
        if(reuse&&(!receipt||receipt.id!==v.verifiedProof||receipt.proof?.state!=='stored'))throw Error('CHECK_RECEIPT');
        const proof=chosen?await validateFile(chosen):null;
        if(!current(v))return;
        if(chosen&&!proof){status.textContent='10MB 이하의 PDF, JPG, PNG 사임서를 선택해 주세요.';return;}
        if(receipt&&(receipt.day!==date||(!reuse&&(receipt.digest!==(proof?.digest||null)||
          (proof&&(receipt.proof?.state!=='queued'||receipt.proof.size!==proof.size||receipt.proof.ext!==proof.ext)))))){
          status.textContent='앞선 요청과 같은 사임서와 등기 완료일을 사용해 주세요.';return;
        }
        if(!await root.CoopDialog.confirm('실제 시청 신고와 변경등기를 모두 마쳤나요?',{confirmText:'시청 신고 및 등기 완료'})||!current(v))return;
        const latest=getReceipt(v);
        if(JSON.stringify(latest)!==JSON.stringify(receipt))throw Error('CHECK_RECEIPT');
        let job=latest||{id:crypto.randomUUID(),revision:v.row.revision,day:date,digest:proof?.digest||null,
          proof:proof?{ext:proof.ext,filename:proof.filename,size:proof.size,state:'queued'}:null};
        if(!putReceipt(v,job))throw Error('RECEIPT_STORAGE');
        v.job=job;v.retryReady=false;v.check=true;
        status.textContent=proof?'사임서를 확인하고 있습니다.':'시청 신고 및 등기 완료를 반영하고 있습니다.';
        const values={expected_actor:v.actor,city_report_confirmed:true,request_id:job.id,completed_on:date};
        if(proof){
          const path=proofPath(v,job), pending=job;
          const result=await root.ERPReadDeadline.run(async()=>{
            if(!current(v))return null;
            const sent=updateProof(v,pending,'queued','sent');
            if(!sent)throw Error('RECEIPT_STORAGE');
            v.job=sent;
            const outcome=await client.storage.from(bucket).upload(path,chosen,{contentType:chosen.type,upsert:false,cacheControl:'0'});
            const stored=!outcome.error&&(outcome.data?.path===path||outcome.data?.fullPath===bucket+'/'+path);
            if(stored)updateProof(v,pending,'sent','stored');
            else if(rejectedBeforeStorage(outcome.error))updateProof(v,pending,'sent','rejected');
            return {stored,error:outcome.error};
          },{timeoutMs:expiry});
          if(!current(v))return;
          job=getReceipt(v);
          if(job?.id!==pending.id||job.proof?.state!=='stored'||!result?.stored)throw Error('PROOF_RESULT');
          v.job=job;v.verifiedProof=job.id;
        }
        if(job.proof?.state==='stored'){values.path=proofPath(v,job);values.filename=job.proof.filename;}
        if(!current(v))return;
        status.textContent='시청 신고 및 등기 완료를 반영하고 있습니다.';
        const {data,error}=await root.ERPReadDeadline.run(()=>{
          if(!current(v)||getReceipt(v)?.id!==job.id)throw Error('CHECK_RECEIPT');
          const request=client.rpc('erp_registry_resignation',args(v,'complete_filing',job.revision,values));
          return typeof request?.retry==='function'?request.retry(false):request;
        },{timeoutMs:expiry});
        if(error)throw error;
        if(!finish(v,data))throw Error('RESULT');
      };
      v.busy=true;v.check=false;active.set(lock,v);sync(v);
      try{
        if(root.navigator?.locks?.request)await root.navigator.locks.request(lock,{ifAvailable:true},send);
        else await send(true);
      }catch(error){
        if(current(v)){
          const message=known.get(error?.message);
          // Definitive application rejection can be corrected; uncertain delivery is read-first.
          const prior=getReceipt(v);
          if(prior&&prior.id===v.job?.id&&!prior.digest&&message&&typeof error?.code==='string'&&/^(?:22023|PT409|42501)$/.test(error.code)){
            putReceipt(v,null);v.job=null;
          }else v.job=prior;
          v.check=true;v.retryReady=false;
          v.verifiedProof=null;
          status.textContent=error?.message==='RECEIPT_STORAGE'?'결과 확인 정보를 보관하지 못했습니다. 다시 확인해 주세요.'
            :error?.message==='CHECK_RECEIPT'?'다른 곳에서 요청 상태가 바뀌었습니다. 반영 결과를 다시 확인해 주세요.'
            :v.job?.proof?.state==='sent'?'사임서 응답을 확인하지 못했습니다. 다시 올리지 않고 저장 여부부터 확인해 주세요.'
            :v.job?.proof?.state==='rejected'?'사임서를 저장하지 못했습니다. 결과를 확인한 뒤 파일을 다시 선택해 주세요.'
            :message||'응답을 받지 못했습니다. 다시 처리하기 전에 반영 결과를 확인해 주세요.';
        }
      }finally{
        if(active.get(lock)===v)active.delete(lock);
        if(current(v)){v.busy=false;sync(v);}
      }
    }
    closeButton.onclick=()=>close();
    dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
    dialog.addEventListener('close',()=>{if(!dialog.open&&view)close(false);});
    for(const el of [day,file])for(const event of ['input','change'])el.addEventListener(event,()=>sync(view));
    retry.onclick=()=>{if(view)void read(view);};
    form.addEventListener('submit',event=>{event.preventDefault();if(view)void save(view);});
    return {
      open(id,trigger,canStart=false){
        const c=context();if(!c.allowed||!idPattern.test(id)||!c.actorId||!c.coop)return;
        if(view?.id===id&&current(view))return;
        close(false);const v=view={...c,actor:c.actorId,id,trigger,canStart,row:null,job:null,check:false,busy:false,read:null};
        dialog.showModal();closeButton.focus({preventScroll:true});void read(v);
      },
      pause(){close(false);},
      sync(){if(view&&!same(view))close(false);}
    };
  }
  root.OfficialResignationFiling=Object.freeze({create});
})(window);
