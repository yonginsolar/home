(function(root){
 'use strict';
 const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
 const button=(text,handler,cls='btn btn-sm btn-outline-primary')=>{const n=node('button',text,cls);n.type='button';n.onclick=handler;return n;};
 const day=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
 const iso=s=>/^\d{4}-\d{2}-\d{2}$/.test(s||'')?s:'';
 const label=r=>({선관위원장:'선거관리위원장',선관위원:'선거관리위원'}[r]||r);
 const scopeLabel=s=>s==='chair_only'?'이사장직만 사임 (이사 유지)':s==='chair_and_director'?'이사장 · 이사직 모두 사임':'';
 function remaining(end,now=day()){
  if(!iso(end))return '';
  const delta=Math.round((Date.parse(end)-Date.parse(now))/86400000);
  if(delta<0)return '임기 만료';if(delta===0)return '오늘 만료';if(delta<30)return delta+'일 남음';
  const a=new Date(now),b=new Date(end);let months=(b.getUTCFullYear()-a.getUTCFullYear())*12+b.getUTCMonth()-a.getUTCMonth();
  if(b.getUTCDate()<a.getUTCDate())months--;if(months<=0)return delta+'일 남음';
  const y=Math.floor(months/12),m=months%12;
  return [y&&y+'년',m&&m+'개월'].filter(Boolean).join(' ')+' 남음 (D-'+delta+')';
 }
 function attach(options){
  const {positions,certificates,getContext,read,invoke,file,changed}=options;
  let context=null,seq=0,list=[],draft=null,form=null,busy=false,available=null,dialog=null,url='',docSeq=0,tab='';
  let dividendRead=null,dividendFailed=false,formSeq=0,refreshNotice='';
  const current=(t=seq)=>!!context&&t===seq&&getContext()?.key===context.key;
  const parameters=()=>({p_coop:context.coop,p_member:context.member});
  const contextBody=()=>({coop:context.coop,member:context.member});
  function clearDoc(){
   docSeq++;if(url)URL.revokeObjectURL(url);url='';
   if(dialog){if(dialog.open)dialog.close();dialog.remove();dialog=null;}
  }
  function clear(){
   seq++;clearDoc();if(draft?.canvas)draft.canvas.getContext('2d').clearRect(0,0,draft.canvas.width,draft.canvas.height);
   context=null;list=[];draft=null;form=null;busy=false;available=null;tab='';
   dividendRead=null;dividendFailed=false;formSeq++;refreshNotice='';
   positions.replaceChildren();certificates.replaceChildren();
  }
  function displayMessage(where,text){
   const n=node('p',text,'small mt-2 mb-1 text-secondary');n.setAttribute('role','status');where.append(n);return n;
  }
  function openDocument(title,load){
   if(!current())return;
   clearDoc();const version=docSeq,token=seq,opener=document.activeElement;
   dialog=node('dialog',null,'border rounded-4 bg-white text-dark shadow');
   dialog.style.width='min(740px, calc(100% - 24px))';dialog.style.maxHeight='calc(100dvh - 24px)';
   const heading=node('h3',title,'h5 mb-0');heading.id='portalOfficialDocTitle';dialog.setAttribute('aria-labelledby',heading.id);
   const close=()=>{clearDoc();if(opener?.isConnected)opener.focus({preventScroll:true});};
   const top=node('div',null,'d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2');
   const controls=node('div',null,'d-flex flex-wrap gap-2'),download=node('a','PDF 저장','btn btn-sm btn-outline-primary');
   download.hidden=true;controls.append(download,button('닫기',close,'btn btn-sm btn-outline-secondary'));top.append(heading,controls);
   const status=displayMessage(dialog,'문서를 불러오고 있습니다.');dialog.prepend(top);document.body.append(dialog);dialog.showModal();
   dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
   const active=()=>current(token)&&version===docSeq&&!!dialog;
   Promise.resolve().then(()=>active()?load(active):null).then(blob=>{
    if(!current(token)||version!==docSeq||!dialog)return;
    if(!(blob instanceof Blob)||blob.type!=='application/pdf'||blob.size<6)throw Error('문서를 확인하지 못했습니다.');
    url=URL.createObjectURL(blob);download.href=url;download.download=title+'.pdf';download.hidden=false;
    status.remove();const frame=node('iframe',null,'d-block w-100 border rounded-2');frame.title=title;
    frame.style.height='min(65dvh, 690px)';frame.src=url;dialog.append(frame);
   }).catch(e=>{if(current(token)&&version===docSeq&&status.isConnected)status.textContent=e.message||'문서를 불러오지 못했습니다.';});
  }
  function appointment(r){
   const body={...contextBody(),official:r.id,kind:'appointment'};
   openDocument(label(r.role)+' 위촉장',()=>invoke(body));
  }
  async function refreshAfter(success){
   const token=seq;
   clearDoc();formSeq++;
   if(draft?.canvas)draft.canvas.width=draft.canvas.height=0;
   draft=null;form=null;refreshNotice=success;
   positions.replaceChildren();displayMessage(positions,success+' 내 직책을 확인하고 있습니다.');
   try{
    const data=await read('member_list_my_official_positions',parameters());
    if(!current(token))return;
    if(!Array.isArray(data))throw Error('OFFICIAL_LIST');
    refreshNotice='';list=data;changed(data);
   }catch(_){if(!current(token))return;}
   if(tab==='official')paintPositions();
  }
  function paintPositions(){
   if(!current())return;
   if(refreshNotice){
    positions.replaceChildren();
    displayMessage(positions,refreshNotice+' 내 직책을 불러오지 못했습니다.');
    positions.append(button('다시 확인',async()=>{
     if(busy||!current()||tab!=='official'||!refreshNotice)return;
     const token=seq;busy=true;
     try{await refreshAfter(refreshNotice);}finally{if(current(token))busy=false;}
    }));
    return;
   }
   if(form){positions.replaceChildren(form);return;}
   positions.replaceChildren(node('h6','내 직책','fw-bold mb-3'));
   if(!list.length)return;
   for(const r of list){
    const card=node('article',null,'border rounded-3 bg-white p-3 mb-2 text-dark');
    const top=node('div',null,'d-flex flex-wrap align-items-center gap-2 mb-2');
    top.append(node('strong',label(r.role)));
    if(r.status!=='resignation_pending')top.append(node('span',r.registered?'등기':'비등기','badge text-bg-light'));
    card.append(top);
    if(r.status==='resignation_pending'){
     card.append(node('p','사임 등기 진행 중','small mb-1 fw-bold'),node('p',r.effective_on?'사임 효력일 '+r.effective_on:'','small mb-0'));
    }else{
     card.append(node('p','임기 '+(r.term_start||'')+' ~ '+(r.term_end||''),'small text-secondary mb-1'));
     const remain=remaining(r.term_end);if(remain)card.append(node('p',remain,'small fw-bold mb-2'));
     const actions=node('div',null,'d-flex justify-content-between flex-wrap gap-2 pt-2 border-top');
     if(r.appointment)actions.append(button('위촉장 보기',()=>appointment(r)));
     if(r.request){
      const req=r.request;card.append(node('p','사임 접수 대기 · 희망일 '+req.date+(req.scope?' · '+scopeLabel(req.scope):''),'small mb-2 fw-bold'));
      actions.append(button('접수 사임서',()=>{
       const params={...parameters(),p_id:req.id};
       openDocument('접수 사임서',async active=>{
        const path=await read('member_official_resignation_document',params);
        if(active())return file(path);
       });
      }),button('접수 철회',async e=>{
       if(busy||!current())return;
       const token=seq;
       if(!await root.CoopDialog.confirm('접수한 사임 신청을 철회할까요?',{confirmText:'접수 철회'})||!current(token))return;
       e.target.disabled=true;busy=true;
       try{await read('member_withdraw_official_resignation',{...parameters(),p_request_id:req.id});if(current(token))await refreshAfter('접수를 철회했습니다.');}
       catch(_){if(current(token))displayMessage(card,'철회 결과를 확인하지 못했습니다. 내 직책에서 현재 상태를 확인해 주세요.');}
       finally{if(current(token)){busy=false;e.target.disabled=false;}}
      },'btn btn-sm btn-outline-danger'));
     }else actions.append(button('사임 신청',e=>start(r,e.target),'btn btn-sm btn-outline-danger ms-auto'));
     card.append(actions);
    }
    positions.append(card);
   }
  }
  async function checkDividend(){
   if(!current()||tab!=='cert'||available!==null||dividendRead)return;
   const token=seq,job={};dividendRead=job;dividendFailed=false;
   paintCertificates();
   try{
    const result=await read('member_official_dividend_available',parameters());
    if(typeof result!=='boolean')throw Error('INVALID_DIVIDEND_RESULT');
    if(current(token))available=result;
   }catch(_){if(current(token))dividendFailed=true;}
   finally{
    if(dividendRead===job){
     dividendRead=null;
     if(current(token)&&tab==='cert')paintCertificates();
    }
   }
  }
  function paintCertificates(){
   if(!current())return;
   certificates.replaceChildren();
   const entries=list.filter(r=>r.status==='active'&&r.appointment);
   if(dividendRead)displayMessage(certificates,'배당금 지급 내역을 확인하고 있습니다.');
   else if(dividendFailed){
    const note=displayMessage(certificates,'배당금 지급 내역을 확인하지 못했습니다. ');
    note.append(button('다시 확인',checkDividend,'btn btn-sm btn-outline-secondary'));
   }
   if(available===true)entries.unshift({dividend:true});
   for(const r of entries){
    const card=node('article',null,'border rounded-3 p-3 mb-2 text-start');
    const title=r.dividend?'배당금 지급 확인서':label(r.role)+' 위촉장';
    card.append(node('h6',title,'fw-bold mb-2'),button(r.dividend?'배당금 지급확인서 출력':'발급',()=>{
     if(r.dividend){const params={...contextBody(),kind:'dividend'};openDocument(title,()=>invoke(params));}
     else appointment(r);
    }));
    certificates.append(card);
   }
  }
  function build(r,p){
   const f=node('form',null,'d-grid gap-2'),isChair=r.role==='이사장';
   const head=node('div',null,'d-flex flex-wrap justify-content-between gap-2 align-items-center');
   head.append(node('h6',label(r.role)+' 사임 신청','fw-bold mb-0'),button('← 내 직책',()=>{
    if(busy)return;clearDoc();draft=null;form=null;paintPositions();
   },'btn btn-sm btn-outline-secondary'));f.append(head);
   f.append(node('div','임기 '+r.term_start+' ~ '+r.term_end,'small text-secondary'));
   let warning;
   if(isChair){
    const group=node('fieldset',null,'border rounded-3 p-2'),legend=node('legend','사임 범위','float-none w-auto fs-6 fw-bold px-1');
    group.append(legend);
    for(const s of ['chair_only','chair_and_director']){
     const choice=node('label',null,'d-flex gap-2 align-items-center py-1');
     const radio=node('input');radio.type='radio';radio.name='chairScope';radio.value=s;radio.required=true;
     choice.append(radio,document.createTextNode(scopeLabel(s)));group.append(choice);
    }
    f.append(group,node('p',p.acting_chair?'이사장 직무대행: '+p.acting_chair+' 이사':'직무대행 확인 필요','alert alert-info py-2 small mb-0'));
   }
   const b=p.boundary||{},warn=()=>{
    if(!warning)return;
    const scope=f.querySelector('[name=chairScope]:checked')?.value;
    warning.hidden=!(Number(b.min_count)>0&&Number(b.active_count)<=Number(b.min_count)&&(!isChair||scope==='chair_and_director'));
   };
   if((r.registered||['선관위원장','선관위원','선거관리위원장','선거관리위원'].includes(r.role))&&Number(b.min_count)>0){
    warning=node('p',`현재 재임 ${b.active_count}명(최소 ${b.min_count}명) — `+
     (r.registered?'정관 제47조 ④항에 따라 후임 선임 시까지 임원의 권리·의무가 유지됩니다.':'사임 접수 후 후임 위촉 일정에 맞춰 퇴임일을 조율합니다.'),'alert alert-warning py-2 small mb-0');
    f.append(warning);warn();
   }
   if(isChair||r.registered)f.append(node('p',isChair?
    '후임 이사장 선출·변경등기(인감 날인 사임서·인감증명서 별도 제출)와 관할 지자체 대표자 변경신고가 함께 필요합니다.':
    '변경등기를 위해 인감 날인 사임서와 인감증명서 제출이 별도로 필요합니다.','alert alert-warning py-2 small mb-0'));
   const date=node('input',null,'form-control'),dateLabel=node('label','사임 희망일','fw-bold small');
   date.type='date';date.required=true;date.min=iso(r.term_start);date.max=iso(r.term_end);
   date.value=day()>=date.min&&day()<=date.max?day():'';
   dateLabel.append(date);
   const reason=node('select',null,'form-select'), reasonLabel=node('label','사임 사유','fw-bold small');
   for(const item of ['일신상의 사유','거주지·직장 이전','건강상의 사유','직접 입력'])reason.append(new Option(item,item));
   reasonLabel.append(reason);
   const other=node('textarea',null,'form-control'),otherLabel=node('label','사유 직접 입력','fw-bold small');
   other.maxLength=300;other.rows=2;otherLabel.append(other);otherLabel.hidden=true;
   f.append(dateLabel,reasonLabel,otherLabel);
   const sign=node('fieldset',null,'border rounded-3 bg-white text-dark p-2');
   const signLegend=node('legend','본인 전자서명','float-none w-auto fs-6 fw-bold px-1');sign.append(signLegend);
   const bar=node('div',null,'d-flex gap-2 flex-wrap mb-2');sign.append(bar);
   const canvas=node('canvas',null,'border rounded d-block w-100 bg-white');canvas.width=480;canvas.height=135;
   canvas.style.touchAction='none';canvas.style.height='115px';canvas.setAttribute('aria-label','직접 서명 입력');
   const ctx=canvas.getContext('2d');ctx.lineWidth=3;ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle='#0f172a';
   let pointer=null,hasInk=false,mode='draw',request=null;
   const status=node('p',null,'small text-secondary mb-1');status.setAttribute('role','status');
   const clearInk=button('지우기',()=>{if(busy||request)return;ctx.clearRect(0,0,canvas.width,canvas.height);hasInk=false;});
   const draw=button('직접 서명',()=>setMode('draw'));
   const saved=button('등록 서명',()=>setMode('registered'));
   const savedText=node('p','등록 서명은 미리보기에서 확인할 수 있습니다.','small mb-0');savedText.hidden=true;
   bar.append(draw);if(p.signature_available)bar.append(saved);sign.append(canvas,clearInk,savedText);f.append(sign,status);
   function setMode(value){
    if(busy||request)return;
    mode=value;canvas.classList.toggle('d-block',value==='draw');canvas.hidden=value!=='draw';clearInk.hidden=value!=='draw';
    savedText.hidden=value!=='registered';draw.setAttribute('aria-pressed',String(value==='draw'));saved.setAttribute('aria-pressed',String(value==='registered'));
   }
   setMode('draw');
   function sample(e){const rect=canvas.getBoundingClientRect();return [(e.clientX-rect.left)*canvas.width/rect.width,(e.clientY-rect.top)*canvas.height/rect.height];}
   canvas.onpointerdown=e=>{if(busy||request)return;pointer=e.pointerId;canvas.setPointerCapture(e.pointerId);ctx.beginPath();ctx.moveTo(...sample(e));};
   canvas.onpointermove=e=>{if(pointer!==e.pointerId||busy||request)return;ctx.lineTo(...sample(e));ctx.stroke();hasInk=true;};
   for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,()=>{pointer=null;});
   f.onchange=()=>{otherLabel.hidden=reason.value!=='직접 입력';other.required=!otherLabel.hidden;warn();};
   function values(kind){
    if(!f.reportValidity())return null;
    const why=(reason.value==='직접 입력'?other.value:reason.value).trim();
    if(!why){status.textContent='사임 사유를 입력해 주세요.';return null;}
    if(kind==='submit'&&mode==='draw'&&!hasInk){status.textContent='서명을 입력해 주세요.';return null;}
    return {...contextBody(),official:r.id,kind,date:date.value,reason:why,
     scope:isChair?f.querySelector('[name=chairScope]:checked').value:null,registered:mode==='registered',
     signature:mode==='draw'&&hasInk?canvas.toDataURL('image/png'):null};
   }
   const actions=node('div',null,'d-flex flex-wrap justify-content-end gap-2');
   const preview=button('미리보기',()=>{const data=values('resign');if(data)openDocument(label(r.role)+' 사임서',()=>invoke(data));});
   actions.append(preview);
   // A retry confirms the exact original request, including the signature.
   function lockRequest(locked){
    for(const input of f.querySelectorAll('input,select,textarea'))input.disabled=locked;
    sign.disabled=preview.disabled=locked;
    canvas.setAttribute('aria-disabled',String(locked));
    if(locked)pointer=null;
   }
   const submit=node('button','사임서 접수','btn btn-sm btn-danger');submit.type='submit';actions.append(submit);f.append(actions);
   f.onsubmit=async e=>{
    e.preventDefault();if(busy||!current()||tab!=='official')return;
    const token=seq;
    if(!request){
     const data=values('submit');if(!data)return;
     if(!await root.CoopDialog.confirm('서명한 사임서를 접수할까요?',{confirmText:'사임서 접수'})||!current(token)||tab!=='official')return;
     if(busy)return;
     const again=values('submit');if(!again||JSON.stringify(data)!==JSON.stringify(again))return;
     request={...data,id:crypto.randomUUID()};
    }
    busy=true;submit.disabled=true;lockRequest(true);
    status.textContent='사임서를 접수하고 있습니다.';
    try{
     const result=await invoke(request);if(!current(token))return;
     if(result?.id!==request.id)throw Error('접수 결과를 확인하지 못했습니다.');
     await refreshAfter('사임서를 접수했습니다.');
    }catch(err){if(current(token)){
     status.textContent=err.message||'접수 결과를 확인하지 못했습니다.';
     if(err.definite){request=null;lockRequest(false);submit.textContent='사임서 접수';}
     else submit.textContent='접수 결과 확인';
    }}finally{if(current(token)){busy=false;submit.disabled=false;}}
   };
   draft={canvas};return f;
  }
  async function start(r,btn){
   if(!current()||busy||tab!=='official')return;
   const token=seq,choice=++formSeq;btn.disabled=true;
   const active=()=>current(token)&&tab==='official'&&choice===formSeq&&btn.isConnected&&!busy;
   try{
    const p=await read('member_get_official_document_payload',{...parameters(),p_official:r.id,p_kind:'resign'});
    if(!active())return;
    if(p?.office!==r.id)throw Error('OFFICIAL_CHANGED');
    form=build(r,p);paintPositions();form.querySelector('button')?.focus();
   }catch(_){if(active())displayMessage(positions,'직책 상태를 다시 확인해 주세요.');}
   finally{btn.disabled=false;}
  }
  function activate(ctx,rows,type){
   if(context?.key!==ctx.key){clear();context=ctx;}
   if(type!==tab){formSeq++;clearDoc();}
   tab=type;list=ctx.official===false?[]:Array.isArray(rows)?rows:list;
   if(type==='official'&&ctx.official!==false)paintPositions();
   if(type==='cert'){
    if(available===null&&!dividendRead&&!dividendFailed)void checkDividend();
    else paintCertificates();
   }
  }
  function leave(){tab='';formSeq++;clearDoc();}
  return Object.freeze({activate,clear,leave,busy:()=>busy});
 }
 root.MemberOfficialPortal=Object.freeze({attach,remaining});
})(window);
