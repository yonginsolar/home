(function(root){
 'use strict';
 const version='1.1.0';
 const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e;};
 const button=(text,click,cls='btn btn-sm btn-outline-primary')=>{const e=node('button',text,cls);e.type='button';e.onclick=click;return e;};
 const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
 const scope=s=>s==='chair_only'?'이사장직만 사임(이사 유지)':s==='chair_and_director'?'이사장 · 이사직 모두 사임':'';
 const err=s=>s?.includes('OFFICIAL_PORTAL_CHANGED')?'다른 곳에서 직책 또는 접수 상태가 바뀌었습니다. 목록을 다시 확인해 주세요.':
  s?.includes('OFFICIAL_PORTAL_DOCUMENT')?'접수한 사임서가 확인되지 않습니다.':
  s?.includes('OFFICIAL_PORTAL_INVALID')?'선택한 문서와 입력값을 확인해 주세요.':'처리 결과를 확인하지 못했습니다.';
 function attach({getContext,rpc,file,updated}){
  let dialog=null,generation=0,busy=false,restore=null,listRead=null,pdfRead=null,preview=null;
  const read=(work,control)=>root.ERPReadDeadline.run(work,{timeoutMs:10000,signal:control.signal});
  function clearPreview(){
   if(!preview)return;
   const previous=preview;preview=null;
   previous.frame.remove();URL.revokeObjectURL(previous.url);
   previous.entry.view.textContent='접수 사임서 보기';
  }
  function showPdfStatus(entry,text){
   entry.status.hidden=!text;entry.status.textContent=text;
  }
  function cancelPdf(){
   const active=pdfRead;pdfRead=null;
   if(!active)return;
   active.control.abort();active.entry.view.disabled=false;showPdfStatus(active.entry,'');
  }
  function close(){
   generation++;
   const active=listRead;listRead=null;active?.abort();
   cancelPdf();clearPreview();
   if(dialog){dialog.close();dialog.remove();dialog=null;}
   if(restore?.isConnected&&getContext()?.allowed)restore.focus({preventScroll:true});
   restore=null;busy=false;
  }
  function open(title,returnFocus){
   close();const c=getContext();if(!c?.allowed)return null;
   const revision=generation;restore=returnFocus?.isConnected?returnFocus:document.activeElement;
   const current=()=>revision===generation&&dialog?.open&&getContext()?.key===c.key&&getContext()?.allowed;
   dialog=node('dialog',null,'border bg-white text-dark rounded-4 shadow');
   dialog.style.width='min(740px, calc(100% - 24px))';dialog.style.maxHeight='calc(100dvh - 24px)';
   const head=node('div',null,'d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2');
   const heading=node('h2',title,'h5 mb-0');heading.id='erpPortalResignDialogTitle';dialog.setAttribute('aria-labelledby',heading.id);
   const dismiss=button('닫기',()=>{if(!busy)close();},'btn btn-sm btn-outline-secondary');
   head.append(heading,dismiss);
   const status=node('p',null,'small text-secondary mb-2');status.setAttribute('role','status');
   const panel=node('div');
   dialog.append(head,status,panel);document.body.append(dialog);dialog.showModal();
   dialog.oncancel=e=>{e.preventDefault();if(!busy)close();};
   return {c,current,field:panel,message:status,dismiss};
  }
  async function showPdf(op,entry){
   if(busy||!op.current()||pdfRead?.entry===entry)return;
   cancelPdf();clearPreview();
   const job={entry,control:new AbortController()};pdfRead=job;
   const current=()=>op.current()&&pdfRead===job;
   entry.view.disabled=true;showPdfStatus(entry,'접수 사임서를 불러오고 있습니다.');
   try{
    const blob=await read(signal=>file(entry.row.document,signal),job.control);
    if(!current())return;
    if(!blob?.size||blob.type!=='application/pdf')throw Error('FILE');
    const frame=node('iframe',null,'d-block w-100 border mt-2 rounded');frame.title='접수 사임서';frame.style.height='min(60dvh, 560px)';
    const url=URL.createObjectURL(blob);
    preview={url,frame,entry};frame.src=url;entry.card.append(frame);
    showPdfStatus(entry,'');entry.view.textContent='접수 사임서 다시 보기';
   }catch(error){
    if(!current())return;
    showPdfStatus(entry,error?.code==='ERP_READ_TIMEOUT'?'접수 사임서 조회가 지연되었습니다.':'접수 사임서를 불러오지 못했습니다.');
    entry.view.textContent='PDF 다시 시도';
   }finally{
    if(current()){pdfRead=null;entry.view.disabled=false;}
   }
  }
  async function queue(requestId,returnFocus){
   const op=open('사임 접수',returnFocus);if(!op)return;
   const {c,field,message,dismiss}=op;
   const retry=button('다시 조회',()=>void load());retry.hidden=true;
   const cards=node('div');field.append(retry,cards);
   async function load(){
    if(!op.current()||listRead)return;
    const control=new AbortController();listRead=control;
    const current=()=>op.current()&&listRead===control;
    if(document.activeElement===retry)dismiss.focus({preventScroll:true});
    retry.hidden=true;cards.replaceChildren();cards.setAttribute('aria-busy','true');
    message.textContent='접수 목록을 확인하고 있습니다.';
    try{
     const rows=await read(signal=>rpc('erp_list_official_resignation_requests',{p_coop:c.coop},signal),control);
     if(!current())return;
     if(!Array.isArray(rows))throw Error('RESIGN_QUEUE_UNAVAILABLE');
     if(!rows.length){message.textContent='수리 대기 중인 사임서가 없습니다.';return;}
     message.textContent='';
     for(const row of rows){
      const card=node('article',null,'p-3 mb-2 rounded-3 border');
      card.append(node('h3',row.name+' · '+row.role,'h6 fw-bold mb-1'),node('p','희망일 '+row.requested_on,'small text-secondary mb-2'));
      if(row.scope)card.append(node('p',scope(row.scope),'small fw-bold mb-2'));
      const controls=node('div',null,'d-flex flex-wrap gap-2');
      const pdfStatus=node('p',null,'small text-secondary mt-2 mb-0');pdfStatus.setAttribute('role','status');pdfStatus.hidden=true;
      const view=button('접수 사임서 보기',()=>void showPdf(op,entry));
      const entry={row,card,status:pdfStatus,view};
      const approve=button(row.registered?'사임 등기 절차로 연결':'수리',()=>editRequest(row,false));
      controls.append(view,approve,button('반려',()=>editRequest(row,true),'btn btn-sm btn-outline-secondary'));
      card.append(controls,pdfStatus);cards.append(card);
      if(row.id===requestId){card.scrollIntoView({block:'nearest'});approve.focus({preventScroll:true});}
     }
    }catch(error){
     if(!current())return;
     cards.replaceChildren();
     message.textContent=error?.code==='ERP_READ_TIMEOUT'?'접수 목록 조회가 지연되었습니다.':'접수 목록을 불러오지 못했습니다.';
     retry.hidden=false;
    }finally{if(current()){listRead=null;cards.removeAttribute('aria-busy');}}
    }
   await load();
  }
  function editRequest(row,reject){
   const action=reject?'reject':row.registered?'link':'apply';
   const caption=reject?'반려':row.registered?'사임 등기 절차로 연결':'수리';
   const op=open(caption);if(!op)return;
   const {c,current,field,message}=op;
   field.append(node('p',row.name+' · '+row.role+(row.scope?' · '+scope(row.scope):''),'fw-bold'));
   if(!reject){
    if(row.scope!=='chair_only'&&Number(row.boundary?.min_count)>0&&Number(row.boundary?.active_count)<=Number(row.boundary?.min_count))
     field.append(node('p',`현재 재임 ${row.boundary.active_count}명(최소 ${row.boundary.min_count}명)입니다.`,'alert alert-warning py-2'));
    if(row.election_open)field.append(node('p','진행 중인 선거가 있습니다. 후임 위촉 일정과 퇴임일을 확인해 주세요.','alert alert-warning py-2'));
    if(row.registered&&row.scope==='chair_only')field.append(node('p','이사장 자격만 중지하며 이사 자격은 유지합니다.','small text-secondary'));
   }
   const date=node('input',null,'form-control'),reason=node('textarea',null,'form-control');
   const fieldLabel=node('label',reject?'반려 사유':'사임 효력일','d-block fw-bold');
   if(!reject){date.type='date';date.min=row.term_start_date||'';date.max=row.term_end_date||today();date.value=row.requested_on>=date.min&&row.requested_on<=date.max?row.requested_on:'';date.required=true;fieldLabel.append(date);}
   else{reason.rows=3;reason.required=true;reason.maxLength=300;fieldLabel.append(reason);}
   field.append(fieldLabel);
   const controls=node('div',null,'d-flex flex-wrap justify-content-end gap-2 mt-3');
   const commit=button(caption,async()=>{
    if(busy||!current()||!(reject?reason:date).reportValidity()||(reject&&!reason.value.trim()))return;
    const effective=reject?null:date.value,rejection=reject?reason.value.trim():null;
    busy=true;commit.disabled=true;date.disabled=true;reason.disabled=true;message.textContent='처리하고 있습니다.';
    try{
     const result=await rpc('erp_process_official_resignation_request',{p_coop:c.coop,p_request_id:row.id,
      p_action:action,p_effective:effective,p_rejection:rejection});
     if(!current())return;
     if(result?.status!==({reject:'rejected',link:'linked_registry',apply:'applied'}[action]))throw Error('UNKNOWN');
     message.textContent=reject?'반려했습니다.':row.registered?'기존 사임 등기 절차에 연결했습니다.':'사임서를 수리했습니다.';
     field.replaceChildren(button('접수 목록으로',queue));
     if(row.registered&&!reject){
      const link=node('a','등기·변경신고 열기','btn btn-sm btn-primary ms-2');link.href='/erp/registry.html?kind=resignation&official='+encodeURIComponent(row.official);field.append(link);
     }
     void updated?.();
    }catch(e){if(current())message.textContent=err(e.message);}
    finally{if(current()){busy=false;commit.disabled=false;date.disabled=false;reason.disabled=false;}}
   },'btn btn-sm btn-primary');
   controls.append(button('접수 목록으로',()=>{if(!busy)void queue();}),commit);
   field.append(controls);
  }
  async function acting(){
   const op=open('이사회 직무대행 순서');if(!op)return;
   const {c,current,field,message}=op;message.textContent='이사회 의사록과 재임 이사를 확인하고 있습니다.';
   try{
    const data=await rpc('erp_get_official_acting_chair_options',{p_coop:c.coop});if(!current())return;
    if(!data?.minutes?.length||!data?.directors?.length){message.textContent='연결할 확정 이사회 의사록 또는 재임 이사가 없습니다.';return;}
    message.textContent='';
    const documents=node('select',null,'form-select mb-3');
    const documentLabel=node('label','직무대행 순서를 의결한 이사회 의사록','d-block fw-bold');
    documents.append(new Option('의사록 선택',''));
    for(const m of data.minutes)documents.append(new Option(m.title+' · '+m.meeting_date,m.id));
    documents.value=data.directors.find(d=>d.decision)?.decision||'';documentLabel.append(documents);field.append(documentLabel);
    const entries=[];
    for(const dir of data.directors){
     const line=node('label',dir.name,'d-flex justify-content-between align-items-center gap-2 mb-2');
     const set=node('select',null,'form-select w-auto');set.setAttribute('aria-label',dir.name+' 우선순위');
     set.append(new Option('지정 없음',''));
     for(let i=1;i<=Math.min(25,data.directors.length);i++)set.append(new Option(String(i)+'순위',String(i)));
     set.value=String(dir.priority??'');line.append(set);field.append(line);entries.push({dir,set});
    }
    const save=button('지정 순서 저장',async()=>{
     const ranks=entries.filter(x=>x.set.value).map(x=>({official:x.dir.id,priority:Number(x.set.value)}));
     if(!current()||busy)return;
     if(!documents.value||!ranks.length){message.textContent='의사록과 의결된 우선순위를 선택해 주세요.';return;}
     busy=true;save.disabled=true;
     try{
      await rpc('erp_set_official_acting_chair_order',{p_coop:c.coop,p_minutes:documents.value,p_ranks:ranks});
      if(current())message.textContent='이사회 지정 순서를 저장했습니다.';
     }catch(e){if(current())message.textContent=err(e.message);}
     finally{if(current()){busy=false;save.disabled=false;}}
    },'btn btn-sm btn-primary');
    field.append(save);
   }catch(e){if(current())message.textContent=err(e.message);}
  }
  return Object.freeze({queue,acting,close,busy:()=>busy});
 }
 root.OfficialResignAdmin=Object.freeze({attach,version});
})(window);
