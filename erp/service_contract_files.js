/* Private service-contract PDFs. No signed addresses are written to the DOM or retained. */
window.ServiceContractFiles=(()=>{
 'use strict';
 const MAX=10*1024*1024, fn='service-contract-files';
 const el=(tag,cls='',value='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=value;return n;};
 const btn=(label,handler,style='outline-secondary')=>{
   const b=el('button','btn btn-sm btn-'+style,label);b.type='button';b.onclick=handler;return b;
 };
 let serial=0,active=null;
 function clear(){
   serial++;
   const prev=active;active=null;
   if(!prev)return;
   prev.abort.abort();prev.dialog?.remove();
   if(prev.note?.textContent==='PDF 확인 중…')prev.note.textContent='';
   if(prev.url)URL.revokeObjectURL(prev.url);
   if(prev.button?.isConnected)prev.button.disabled=false;
 }
 async function view(db,record,item,button,download,approval_id){
   clear();
   const seq=serial,job=active={button,abort:new AbortController()};
   const current=()=>serial===seq&&button.isConnected;
   button.disabled=true;
   const note=button.closest('[data-contract-file]').querySelector('[role=status]');
   job.note=note;
   note.textContent='PDF 확인 중…';
   try{
    const {data,error}=await db.functions.invoke(fn,{body:{action:'attachment_download_url',contract:record.id,
      revision:record.revision,id:item.id,approval_id},signal:job.abort.signal});
    if(!current())return;
    if(error||!data?.ok||data.sha256!==item.sha256)throw Error();
    const address=new URL(data.url);
    if(address.protocol!=='https:'||address.origin!==new URL(db.supabaseUrl).origin)throw Error();
    const res=await fetch(address,{cache:'no-store',referrerPolicy:'no-referrer',credentials:'omit',redirect:'error',signal:job.abort.signal});
    if(!res.ok||Number(res.headers.get('Content-Length'))>MAX)throw Error();
    const bytes=await res.arrayBuffer();
    if(bytes.byteLength!==item.byte_size)throw Error();
    const sum=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    if(sum!==item.sha256)throw Error();
    if(!current())return;
    job.url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
    const save=()=>{const a=el('a');a.href=job.url;a.download=item.original_name;a.click();};
    note.textContent='';
    if(download){save();setTimeout(()=>{if(active===job)clear();},1500);return;}
    const dialog=job.dialog=el('dialog','service-annex-modal');
    dialog.style.cssText='width:min(94vw,960px);max-width:94vw;border:1px solid #87938f;border-radius:12px;background:var(--bs-body-bg,Canvas);color:inherit';
    const bar=el('div','d-flex gap-2 align-items-center flex-wrap mb-2');
    bar.append(el('strong','me-auto text-break',item.title),btn('다운로드',save),btn('닫기',clear));
    const frame=el('iframe');frame.title=item.title;frame.src=job.url;frame.style.cssText='display:block;width:100%;height:72vh;border:none';
    dialog.append(bar,frame);dialog.onclose=()=>{if(active===job)clear();};
    document.body.append(dialog);dialog.showModal();
   }catch{if(current())note.textContent='PDF를 확인하지 못했습니다. 권한과 파일을 다시 확인해 주세요.';}
   finally{if(current()){button.disabled=false;if(!job.url)clear();}}
 }
 async function upload(client,r,file,title){
   if(!file||file.size<1||file.size>MAX||!/\.pdf$/i.test(file.name))throw Error('SERVICE_ANNEX_PDF');
   // Keep checked-upload multipart encoding and error mapping. The broker alone selects the actual bucket and path.
   const adapter=CoopCheckedUploads.install({storage:{from:()=>({})},functions:{invoke:(_,{body})=>{
    body.set('contract',r.id);body.set('revision',String(r.revision));body.set('title',title);
    return client.functions.invoke(fn,{body});
   }}});
   const {data,error}=await adapter.storage.from('contracts').upload(r.id+'/annex.pdf',file,{cacheControl:'0'});
   if(error)throw Error(error.code||'UPLOAD_FAILED');
   return data;
 }
 function append(root,db,record,change=null,approvalId=null,edits=null){
  const files=record?.attachments||[];
  if(!root||(!files.length&&!change))return;
  const panel=el('section','service-section my-3');
  panel.append(el('h3','h5','별첨 문서 (견적서 등 PDF)'));
  files.forEach((f,i)=>{
   const row=el('div','py-2 border-top text-break');row.dataset.contractFile=f.id;
   const bar=el('div','d-flex gap-2 flex-wrap mt-2'),note=el('small','d-block');note.setAttribute('role','status');
   row.append(el('strong','d-block',f.title),el('small','d-block',f.original_name),bar,note);
   for(const download of [false,true])bar.append(btn(download?'다운로드':'미리보기',e=>view(db,record,f,e.currentTarget,download,approvalId)));
   if(change){
    const actions=el('div','d-flex gap-2 flex-wrap mt-2');
    row.append(actions);
    const edit=focus=>{
     const input=el('input','form-control');input.value=focus?f.title:edits.get(f.id);input.maxLength=120;input.setAttribute('aria-label','별첨 제목 수정');
     input.dataset.editAnnex=f.id;
     const editor=el('div','d-flex flex-wrap gap-2 mt-2');
     editor.append(input,btn('제목 저장',()=>change('rename',{id:f.id,title:input.value.trim()}),'primary'),btn('취소',()=>{actions.hidden=false;actions.classList.add('d-flex');editor.remove();}));
     actions.classList.remove('d-flex');actions.hidden=true;row.append(editor);if(focus)input.focus();
    };
    actions.append(btn('제목 수정',()=>edit(true)));
    if(edits?.has(f.id))edit(false);
    for(const [d,label] of [[-1,'위로'],[1,'아래로']])if(files[i+d])actions.append(btn(label,()=>{
     const ids=files.map(x=>x.id);[ids[i],ids[i+d]]=[ids[i+d],ids[i]];change('reorder',{ids});
    }));
    actions.append(btn('삭제',()=>change('delete',{id:f.id}),'outline-danger'));
   }
   panel.append(row);
  });
  if(change&&files.length<5){
   const fields=el('div','service-field-grid mt-2');
   const title=el('input','form-control'),file=el('input','form-control');
   title.id='annexTitle';title.maxLength=120;file.type='file';file.id='annexFile';file.accept='.pdf,application/pdf';
   let fallback='';file.onchange=()=>{
    if(!title.value||title.value===fallback)title.value=fallback=(file.files[0]?.name||'').replace(/\.pdf$/i,'').slice(0,120);
   };
   for(const [name,input] of [['PDF 선택 · 최대 5개, 각 10MB',file],['별첨 제목',title]]){
     const label=el('label','form-label',name);label.htmlFor=input.id;label.style.minWidth='0';label.append(input);fields.append(label);
   }
   const upload=el('div');upload.dataset.annexUpload='';
   upload.append(fields,btn('별첨 추가',()=>change('add',{title:title.value.trim()},file.files[0]),'primary'));
   panel.append(upload);
  }
  root.append(panel);
 }
 window.addEventListener('pagehide',clear);
 return Object.freeze({clear,append,upload});
})();
