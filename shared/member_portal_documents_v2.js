/* v1.0.6 — Match composed and decomposed titles; only a complete read can confirm an empty list. */
(function(root){
 'use strict';
 const limit=50;
 async function readBoardCopies(client,signal){
  const controller=new AbortController();let timer,abort;
  const stop=new Promise(resolve=>{
   abort=()=>{controller.abort();resolve({error:true});};
   if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
   timer=root.setTimeout(abort,5000);
  });
  try{
   if(controller.signal.aborted)return {error:true};
   const request=client.rpc('list_member_board_document_copies');
   return await Promise.race([request.abortSignal?request.abortSignal(controller.signal):request,stop]);
  }catch(_){return {error:true};}
  finally{root.clearTimeout(timer);signal?.removeEventListener('abort',abort);}
 }
 async function read(client,c,signal,onInitial){
  const scoped=q=>q.eq('coop_id',c.coop),abort=q=>signal&&q.abortSignal?q.abortSignal(signal):q;
  const scope=await abort(client.rpc('get_visible_coop_id'));if(scope.error||String(scope.data||'')!==c.coop)throw Error('DOCUMENT_SCOPE_UNCONFIRMED');
  const boardRead=c.documents?readBoardCopies(client,signal):null;
  const replies=await Promise.all([
   c.documents?abort(scoped(client.from('minutes').select('id,title,created_at,doc_type,published_at,visibility').not('published_at','is',null)).order('created_at',{ascending:false}).limit(limit+1)):Promise.resolve({data:[]}),
   c.documents?abort(scoped(client.from('site_documents').select('id,title,event_date,version,is_current,category,access_scope,updated_at').eq('category','doc')).order('event_date',{ascending:false}).limit(limit+1)):Promise.resolve({data:[]}),
   abort(scoped(client.from('coop_notices').select('id,title,category,status,is_members_only,created_at,updated_at').eq('status','published').is('source_approval_id',null)).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(limit+1)),
   c.documents?abort(client.from('coop_admins').select('id').eq('id',c.actor).maybeSingle()):Promise.resolve({data:null})
  ]);
  for(const r of replies.slice(0,3))if(r.error||!Array.isArray(r.data))throw r.error||Error('DOCUMENT_LIST_UNAVAILABLE');
  const official=c.role==='admin'||(!replies[3].error&&replies[3].data?.id===c.actor)||(c.officials||[]).some(k=>['executive','delegate'].includes(k));
  const visible=scope=>String(scope||'MEMBERS').toUpperCase()!=='OFFICIALS'||official;
  const compose=(board)=>{
   const items=[];const add=(row,kind,routeKind,date)=>{
    const tab=routeKind==='library'?'RULES':routeKind==='notice'?'ANNOUNCEMENTS':undefined;
    const href=root.CoopRoutes.document({kind:routeKind,id:row.id,mode:'embed',tab});
    const published=routeKind==='notice'?(row.updated_at||row.created_at):row.published_at;
    if(href)items.push({title:String(row.title||'제목 없는 문서'),kind,date:String(date||''),href,published});
   };
   const memberCopies=(Array.isArray(board?.data)?board.data:[]).filter(row=>row?.board_member_copy===true
    &&['BOARD_MATERIAL','NOTICE','MINUTES'].includes(row.doc_type)&&String(row.coop_id||'')===c.coop&&row.published_at&&row.id);
   const minutes=new Map(memberCopies.map(row=>[String(row.id),row]));
   for(const row of replies[0].data||[])if(row?.id&&row.published_at&&visible(row.visibility))minutes.set(String(row.id),row);
   const datedMinutes=[...minutes.values()].sort((a,b)=>(Date.parse(b.created_at)||0)-(Date.parse(a.created_at)||0));
   for(const row of datedMinutes.slice(0,limit))add(row,row.doc_type==='NOTICE'?'공문':row.doc_type==='ASSEMBLY_MATERIAL'?'총회 자료':
    row.doc_type==='BOARD_MATERIAL'?'이사회 자료':'의사록','minute',row.created_at);
   for(const row of (replies[1].data||[]).slice(0,limit)){const fallback=/정관|규약/.test(row.title||'')?'PUBLIC':'MEMBERS';if(visible(row.access_scope||fallback))add(row,'규정','library',row.event_date||row.updated_at);}
   for(const row of (replies[2].data||[]).slice(0,limit))if(row.status==='published')add(row,'공지','notice',row.created_at);
   items.sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0)||a.title.localeCompare(b.title));
   return {items,more:datedMinutes.length>limit||replies.slice(0,3).some(r=>(r.data||[]).length>limit),boardCopiesUnavailable:!!board?.error||(c.documents&&!!board&&!Array.isArray(board.data)),roleUnavailable:!!replies[3].error};
  };
  if(boardRead)onInitial?.(compose());
  return compose(await boardRead);
 }
 function create(o){
  const doc=root.document,host=o.container,el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};host.classList.add('portal-documents-surface');
  let active=false,key='',generation=0,flight=null,rows=[],ready=false,more=false,boardPending=false,reader=null,frame=null,returnTo=null,listAfterReader=false;
  // Partial lists remain usable, but cannot establish absence or acknowledge all documents.
  let complete=false;
  const searchKey=value=>value.normalize('NFC').toLocaleLowerCase('ko-KR');
  const context=()=>o.getContext?.(),stamp=c=>c?JSON.stringify(c):'',current=(s,g)=>active&&g===generation&&s===stamp(context())&&o.isActive();
  const header=el('div',null,'portal-purpose-heading'),title=el('h3','문서함'),retry=el('button','다시 확인','btn btn-sm btn-outline-secondary');retry.type='button';header.append(title,retry);
  const controls=el('div',null,'portal-document-controls'),searchLabel=el('label','문서 제목 검색'),search=el('input');search.type='search';search.placeholder='불러온 문서에서 검색';search.dataset.erpQueryControl='';search.id='portalDocumentSearch';searchLabel.htmlFor=search.id;
  const filterLabel=el('label','문서 종류'),filter=el('select');filter.id='portalDocumentFilter';filterLabel.htmlFor=filter.id;for(const k of ['전체','공지','의사록','공문','이사회 자료','총회 자료','규정']){const n=el('option',k);n.value=k;filter.append(n);}const searchField=el('div',null,'portal-document-field'),filterField=el('div',null,'portal-document-field');searchField.append(searchLabel,search);filterField.append(filterLabel,filter);controls.append(searchField,filterField);
  const notice=el('p',null,'text-muted small'),list=el('div',null,'portal-document-list'),footer=el('button','이전 문서·개정 이력','btn btn-sm btn-outline-secondary');notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');footer.type='button';footer.onclick=()=>{if(active&&ready&&o.isActive())o.openFull?.();};host.append(header,controls,notice,list,footer);
  function paint(){
   const existing=new Map([...list.children].filter(node=>node.dataset.docHref).map(node=>[node.dataset.docHref,node]));
   const shown=new Set();let position=list.firstElementChild;
   const query=searchKey(search.value.trim());
   for(const row of rows.filter(r=>(filter.value==='전체'||r.kind===filter.value)&&(!query||searchKey(r.title).includes(query)))){
    let button=existing.get(row.href);
    if(!button){
     button=el('button',null,'portal-document-row');button.type='button';button.dataset.docHref=row.href;
     const icon=el('i',null,'bi bi-file-earmark-text');icon.setAttribute('aria-hidden','true');
     const text=el('span');text.append(el('strong'),el('small'));button.append(icon,text);
    }
    button.disabled=!ready;
    const tag=button.querySelector('strong'),meta=button.querySelector('small'),label=row.kind+' · '+(o.formatDate?.(row.date)||row.date.slice(0,10));
    if(tag.textContent!==row.title)tag.textContent=row.title;
    if(meta.textContent!==label)meta.textContent=label;
    button.onclick=()=>{if(ready&&active&&o.isActive()&&key===stamp(context()))open(row,button);};
    shown.add(button);
    if(button===position)position=position.nextElementSibling;
    else list.insertBefore(button,position);
   }
   for(const node of [...list.children])if(!shown.has(node))node.remove();
   if(!shown.size&&ready&&(boardPending||complete))list.append(el('p',boardPending?'이사회 자료를 확인하는 중입니다.':
    rows.length?'검색 조건에 맞는 문서가 없습니다.':'열람 가능한 문서가 없습니다.','text-muted mb-0'));
   footer.disabled=!ready;
  }
  function close(restore=true){if(!reader?.open)return;const owned=reader.contains(doc.activeElement),resume=listAfterReader;listAfterReader=false;reader.close();frame?.remove();frame=null;const target=returnTo;returnTo=null;if(restore&&target?.isConnected&&(owned||[doc.body,reader,null].includes(doc.activeElement)))target.focus({preventScroll:true});if(restore&&resume&&o.isActive())activate(true,'ANNOUNCEMENTS');else if(restore)acknowledgeAll();}
  function open(row,trigger){if(!reader){reader=el('dialog',null,'portal-document-reader');reader.setAttribute('aria-label','문서 본문');const head=el('div',null,'portal-dialog-heading'),heading=el('h3','문서 본문'),button=el('button','닫기','btn btn-outline-secondary');button.type='button';button.onclick=()=>close();head.append(heading,button);reader.append(head);doc.body.append(reader);reader.addEventListener('cancel',e=>{e.preventDefault();close();});reader.addEventListener('keydown',e=>{if(e.key!=='Tab')return;const first=reader.querySelector('button');if(e.shiftKey&&doc.activeElement===first){e.preventDefault();frame?.focus();}});}
   close(false);returnTo=trigger;frame=el('iframe');frame.title=row.title;frame.src=row.href;const ownFrame=frame;const owner=key;
   ownFrame.addEventListener('portal-notice-read',event=>{
    if(frame!==ownFrame||!reader.open||!active||!o.isActive()||owner!==key||owner!==stamp(context()))return;
    const result=event.detail;
    if(!result?.id||typeof result.available!=='boolean')return;
    const href=root.CoopRoutes.document({kind:'notice',id:result.id,mode:'embed',tab:'ANNOUNCEMENTS'});
    if(!href)return;
    const update=items=>result.available
     ?items.map(item=>item.href===href?{...item,title:String(result.title||'제목 없는 문서')}:item)
     :items.filter(item=>item.href!==href);
    if(flight)(flight.changes||=new Map()).set(href,update);
    rows=update(rows);paint();
   });
   frame.onload=()=>{if(frame!==ownFrame||!reader.open)return;try{ownFrame.contentWindow.addEventListener('keydown',e=>{if(frame===ownFrame&&reader.open&&e.key==='Escape'&&!e.defaultPrevented&&!ownFrame.contentDocument.querySelector('dialog[open]')){e.preventDefault();close();}});}catch(_){/* First-party reader retains its own access/error UI. */}};reader.append(frame);reader.showModal();reader.querySelector('button').focus({preventScroll:true});
  }
  let acknowledge=null;
  function acknowledgeAll(){
   if(!acknowledge)return;
   if(doc.hidden){
    doc.addEventListener('visibilitychange',acknowledgeAll,{once:true});
    return;
   }
   if(reader?.open||filter.value!=='전체'||search.value.trim())return;
   const confirm=acknowledge;acknowledge=null;confirm();
  }
  function invalidate(){doc.removeEventListener('visibilitychange',acknowledgeAll);acknowledge=null;++generation;flight?.controller.abort();flight=null;ready=false;complete=false;boardPending=false;retry.setAttribute('aria-busy','false');retry.setAttribute('aria-disabled','false');close(false);}
  async function load(){const c=context(),s=stamp(c);if(!active||!s||!o.isActive()||flight)return;acknowledge=null;if(key!==s){rows=[];key=s;search.value='';filter.value='전체';}ready=false;complete=false;paint();notice.textContent='문서 목록을 불러오고 있어요…';retry.setAttribute('aria-busy','true');retry.setAttribute('aria-disabled','true');const g=++generation,controller=new AbortController(),request={controller};flight=request;let timer;
   try{
    const initial=data=>{
     if(!current(s,g))return;
     rows=data.items;more=data.more;ready=true;boardPending=true;notice.textContent='';paint();
    };
    const data=await Promise.race([read(o.getClient(),c,controller.signal,initial),new Promise((_,reject)=>{timer=root.setTimeout(()=>{controller.abort();reject(Error('DOCUMENT_READ_TIMEOUT'));},15000);})]);
    if(!current(s,g))return;
    complete=!data.boardCopiesUnavailable&&!data.roleUnavailable;
    rows=data.items;for(const apply of request.changes?.values()||[])rows=apply(rows);more=data.more;ready=true;boardPending=false;notice.textContent=data.boardCopiesUnavailable?
     '일부 이사회 자료를 불러오지 못했어요. 다시 확인해 주세요.':data.roleUnavailable?'문서 열람 범위를 확인하지 못했어요. 다시 확인해 주세요.':more?'분류별 최근 50건입니다. 이전 문서·개정 이력에서 더 확인할 수 있어요.':'';
    paint();
    if(complete&&o.onListed){
     acknowledge=()=>{
      if(!current(s,g))return;
      const failure=()=>{if(current(s,g))notice.textContent='문서함 확인을 기록하지 못했어요. 다시 확인해 주세요.';};
      o.onListed(c,rows).then(ok=>{if(!ok)failure();},failure);
     };
     acknowledgeAll();
    }
   }
   catch(_){if(current(s,g)){rows=[];more=false;ready=false;boardPending=false;notice.textContent='문서 목록을 불러오지 못했어요. 다시 확인해 주세요.';paint();}}
   finally{root.clearTimeout(timer);if(flight===request){flight=null;retry.setAttribute('aria-busy','false');retry.setAttribute('aria-disabled','false');}}
  }
  retry.onclick=()=>load();search.oninput=filter.onchange=()=>{paint();acknowledgeAll();};
  function suspend(){active=false;invalidate();rows=[];key='';list.replaceChildren();notice.textContent='';}
  function activate(value,tab){if(!value){active=false;invalidate();rows=[];list.replaceChildren();return;}const c=stamp(context());if(!c){suspend();return;}if(!active){filter.value='전체';search.value='';}active=true;if(c!==key||!ready)void load();if(tab==='ANNOUNCEMENTS'){filter.value='공지';paint();}}
  function openNotice(id){const href=root.CoopRoutes.document({kind:'notice',id,mode:'embed',tab:'ANNOUNCEMENTS'});if(!href||!o.isActive()||!context())return false;open({title:'공지',href},retry);listAfterReader=true;return true;}
  return Object.freeze({activate,openNotice,suspend,close});
 }
 root.MemberPortalDocuments=Object.freeze({version:'1.0.6',read,create});
})(window);
