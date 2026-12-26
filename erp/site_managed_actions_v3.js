/* Shared confirmation for homepage records with independent page permissions. */
(function(root){
'use strict';
const labels={faq:'자주 묻는 질문',notice:'공지사항',partner:'파트너',plant:'발전소',
 'power-generation':'발전량 기록','power-generation-integration':'발전량 연동 설정',badge:'배지'};
const fields={
 title:'제목',content:'내용',status:'상태',file_names:'첨부',is_members_only:'조합원 전용',doc_no:'문서 번호',is_popup:'팝업',
 name:'이름',category:'분류',question:'질문',answer:'답변',is_visible:'공개',display_order:'순서',description:'설명',
 logo_url:'로고',link_url:'링크',pending_changes:'접수된 수정 요청',integration_name:'연동 이름',provider_key:'업체',
 plant_name:'발전소',generation_date:'발전일',generated_kwh:'발전량(kWh)',source_type:'기록 구분',note:'비고',is_enabled:'연동 사용',
 code:'코드',is_active:'사용',badge_group:'배지 그룹',location:'위치',capacity:'용량(kW)',image_url:'사진',built_date:'준공일'
};
const memory=new Map();
function noticeText(value){
 const source=String(value);
 if(!/<[a-z][^>]*>/i.test(source))return source;
 const template=document.createElement('template');
 template.innerHTML=source;
 const fragment=template.content;
 fragment.querySelectorAll('script,style,template,noscript').forEach(node=>node.remove());
 fragment.querySelectorAll('br,p,div,li,h1,h2,h3,h4,blockquote,tr').forEach(node=>node.after('\n'));
 fragment.querySelectorAll('td,th').forEach(node=>node.after(' '));
 fragment.querySelectorAll('img').forEach(node=>node.replaceWith(node.alt||'[이미지]'));
 return fragment.textContent.replace(/\u00a0/g,' ').replace(/\n{3,}/g,'\n\n').trim();
}
function describe(card,record){
 const element=(tag,label,style='')=>{
  const node=document.createElement(tag);node.textContent=label;node.style.cssText=style;card.append(node);return node;
 };
 for(const [key,label] of Object.entries(fields)){
  const v=record[key];if(v==null||v===''||(Array.isArray(v)&&!v.length))continue;
  if(key==='pending_changes'){
   element('h3',label,'font-size:17px;margin:14px 0 4px');describe(card,v);continue;
  }
  element('b',label,'display:block;margin:10px 0 2px');
  if((key==='logo_url'||key==='image_url')&&/^https:\/\//i.test(v)){
   const img=element('img','','max-width:100%;max-height:120px');img.alt=label;img.referrerPolicy='no-referrer';img.src=v;
  }else{
   const value=key==='content'&&card.dataset.managedDelete==='notice'?noticeText(v):typeof v==='boolean'?(v?'예':'아니요'):Array.isArray(v)?v.join(', '):String(v);
   const status={pending:'대기',active:'공개',published:'게시 중',draft:'미게시',archived:'보관'};
   element('div',key==='status'&&Object.hasOwn(status,value)?status[value]:value,'white-space:pre-wrap;max-height:160px;overflow:auto;overflow-wrap:anywhere');
  }
 }
}
function confirmRecord(kind,record,changed,current){
 const d=document.createElement('dialog');
 d.className='shadow';d.dataset.managedDelete=kind;
 d.style.cssText='width:min(94vw,500px);box-sizing:border-box;max-height:86dvh;overflow:auto;border:1px solid #94a3b8;border-radius:15px;padding:18px;background:var(--bs-body-bg,#fff);color:var(--bs-body-color,#172f43);font-size:15px';
 const title=document.createElement('h2');title.style.cssText='font-weight:700;font-size:19px';
 title.textContent=changed?'내용이 바뀌어 삭제하지 않았습니다':labels[kind]+' 삭제';
 d.setAttribute('aria-label',title.textContent);d.append(title);
 const hint=document.createElement('p');hint.textContent=changed?'최신 내용':'아래 내용을 삭제할까요? 삭제하면 복구할 수 없습니다.';d.append(hint);
 describe(d,record);
 const bar=document.createElement('div');
 bar.style.cssText='display:flex;justify-content:flex-end;gap:8px;position:sticky;bottom:0;padding-top:14px;background:inherit';d.append(bar);
 return new Promise(resolve=>{
  const cancelWatch=setInterval(()=>{if(!d.isConnected||!current())finish(false);},120);
  function finish(ok){clearInterval(cancelWatch);if(d.open)d.close();d.remove();resolve(ok);}
  function button(label,ok){
   const b=document.createElement('button');b.type='button';b.textContent=label;
   b.className='btn btn-'+(ok?'danger':'outline-secondary');b.style.cssText='font-size:15px;min-height:44px;min-width:90px';
   b.onclick=()=>finish(ok&&current());bar.append(b);return b;
  }
  const cancel=button(changed?'닫기':'취소',false);if(!changed)button('삭제',true);
  d.oncancel=e=>{e.preventDefault();finish(false);};
  try{document.body.append(d);d.showModal();cancel.focus({preventScroll:true});}catch(_){finish(false);}
 });
}
async function rpc(client,method,args){
 const c=new AbortController();let timer;
 try{
  const {data,error}=await Promise.race([client.rpc(method,args).abortSignal(c.signal),new Promise((_,reject)=>{
    timer=setTimeout(()=>{reject(Error('TIMEOUT'));c.abort();},10000);
  })]);
  if(error||!data?.status)throw error||Error('NO_REPLY');
  return data;
 }finally{clearTimeout(timer);}
}
async function remove({client,owner,kind,id,current,alert,refresh,confirmed}){
 if(!owner||!id||!current()||!Object.hasOwn(labels,kind))return;
 const bytes=await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([owner,kind,id])));
 const key='siteAction:'+Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
 let job=memory.get(key);
 try{job||=JSON.parse(root.sessionStorage.getItem(key));}catch(_){}
 if(!current())return;
 const read=()=>rpc(client,'homepage_action_review',{p_kind:kind,p_id:id});
 const send=check=>rpc(client,'homepage_action_apply',{p_kind:kind,p_command:'delete',p_id:id,p_payload:{},
    p_request_id:job.request,p_revision:job.revision,p_check_only:check});
 const clear=()=>{memory.delete(key);try{root.sessionStorage.removeItem(key);}catch(_){}};
 const reload=()=>Promise.resolve().then(()=>current()&&refresh()).catch(()=>false);
 let result,photo;
 try{
  if(!job){
   const row=await read();if(!current())return;
   if(row.status==='missing'){void reload();alert('이미 삭제된 항목입니다.');return;}
   if(row.status!=='current'||!row.revision||row.item?.id!==id)throw Error('INVALID_ROW');
   if(!await confirmRecord(kind,row.item,false,current)||!current())return;
   if(kind==='partner'||kind==='plant')photo=kind==='partner'?row.item.logo_url:row.item.image_url;
   job={request:root.crypto.randomUUID(),revision:row.revision};
   memory.set(key,job);try{root.sessionStorage.setItem(key,JSON.stringify(job));}catch(_){}
   try{result=await send(false);}
   catch(e){
    if(e?.code==='23503'||/^(?:BADGE_|PC_BADGE_|PAID_BADGE_)/.test(e?.message||'')){
     clear();
     if(current())alert(e.code==='23503'?(kind==='badge'?'수여 이력이 연결된 배지는 삭제할 수 없습니다.':'연결된 기록이 있어 삭제할 수 없습니다.'):
       e.message==='BADGE_SERIES_STAGE_FIXED'?'단계형 배지는 묶음의 수정 화면에서 관리해 주세요.':'이 배지는 개별 삭제할 수 없습니다.','warning');
     return;
    }
   }
  }
  if(!current())return;
  const final=r=>['deleted','missing','changed','not_received'].includes(r?.status);
  if(!final(result))result=await send(true);
  if(!final(result))throw Error('UNKNOWN_RESULT');
  clear();job=null;
  if(!current())return;
  if(result.status==='not_received'){alert('삭제 요청이 접수되지 않았습니다. 다시 삭제하려면 최신 내용을 확인해 주세요.','warning');return;}
  if(result.status==='deleted'){
   confirmed();
   if(photo&&current()&&typeof g_adminMemberRuntime!=='undefined')await root.CoopDisplayImages?.askRemoval(client,{
    before:photo,coop:g_adminMemberRuntime?.coop_id,current
   });
  }
  void reload();
  if(result.status==='changed'){
   const latest=await read();if(!current())return;
   if(latest.status==='current'&&latest.item?.id===id)await confirmRecord(kind,latest.item,true,current);
   else alert('이미 삭제된 항목입니다.');
  }else alert(result.status==='missing'?'이미 삭제된 항목입니다.':'삭제했습니다.');
 }catch(_){
  if(current())alert(job?'삭제 결과를 확인하지 못했습니다. 삭제를 다시 누르면 기존 요청 결과부터 확인합니다.':'최신 내용을 확인하지 못했습니다. 다시 시도해 주세요.','warning');
 }
}
root.HomepageManagedActions=Object.freeze({version:'1.0.2',remove});
})(window);
