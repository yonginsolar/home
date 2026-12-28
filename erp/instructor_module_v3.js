/* 강사·출연자 공용 화면 · 1.0.3 */
(() => {
 'use strict';
 if(window.InstructorRegistry)return;
 const style=document.createElement('style');
 style.textContent='.ih{--ih-line:#dce4ee;--ih-text:#172b4d;--ih-main:#264d78;--ih-soft:#edf3fb;--ih-paper:#fff;color:var(--ih-text);background:var(--ih-paper);box-sizing:border-box;text-align:left;font-size:14px;line-height:1.55;word-break:keep-all;overflow-wrap:anywhere;padding:clamp(12px,2vw,24px);border:1px solid var(--ih-line);border-radius:16px;min-width:0;max-width:100%}'+
 'dialog.ih{width:min(1100px,96vw);max-height:91dvh;overscroll-behavior:contain;margin:auto;box-shadow:0 12px 54px #13243b30}dialog.ih::backdrop{background:#0f1f3599}'+
 '.ih *{box-sizing:border-box;min-width:0;max-width:100%}.ih h2,.ih h3{font-size:1.12rem;font-weight:750;color:inherit;margin:0}.ih h2{font-size:1.32rem}.ih .ih-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:9px 0}.ih .ih-fill{flex:1 1 150px}.ih .ih-list{display:grid;gap:10px}.ih .ih-box{padding:14px;border:1px solid var(--ih-line);border-radius:12px}.ih .ih-kpi,.ih .ih-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:14px 0}.ih .ih-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.ih .ih-kpi>div{padding:12px;background:var(--ih-soft);border-radius:12px}.ih .ih-kpi strong{display:block;font-size:1.25rem}.ih .ih-tabs{border-bottom:1px solid var(--ih-line);padding-bottom:10px}.ih .ih-tabs button{flex:1 1 auto}.ih .ih-item{border-bottom:1px solid var(--ih-line);padding:8px 0}.ih .ih-pill{font-size:13px;background:var(--ih-soft);padding:4px 9px;border-radius:20px}.ih .ready{background:#e8f5ee;color:#146c43}.ih .profile{background:#fff4db;color:#805300}'+
 '.ih button,.ih input:not([type=checkbox]),.ih select,.ih textarea,.ih a{font:inherit;line-height:1.4;background:var(--ih-paper);border:1px solid var(--ih-line);color:var(--ih-text);border-radius:8px;padding:8px 12px;height:auto;min-height:40px;margin:0;width:auto}.ih label{display:block;font-weight:600;color:inherit;margin:6px 0}.ih label :is(input:not([type=checkbox]),select,textarea){display:block;width:100%;margin-top:5px}.ih input[type=checkbox]{width:18px;height:18px;vertical-align:middle;accent-color:#264d78}.ih button{cursor:pointer;font-weight:600}.ih button:hover{border-color:#6688aa}.ih button.ih-primary,.ih button[aria-pressed=true]{background:var(--ih-main);color:white;border-color:var(--ih-main)}.ih button:disabled{opacity:.55;cursor:default}.ih .ih-err,.ih button.ih-danger{color:#a12825;background:#fff3f1}.ih .ih-err:not(:empty){padding:10px;position:sticky;top:0;z-index:2}.ih .ih-name{border:none;color:#285e98;padding:4px 0;font-size:16px}.ih .ih-doc{white-space:pre-wrap}.ih .ih-secret{background:var(--ih-soft);padding:12px;border-radius:8px;user-select:text}'+
 '@media(max-width:760px){.ih .ih-kpi{grid-template-columns:1fr 1fr}.ih .ih-grid{grid-template-columns:1fr}.ih button,.ih a{min-height:44px;padding:8px 9px}.ih .ih-item>.ih-fill{flex-basis:100%}.ih .ih-kpi>div{padding:9px}}'+
 '[data-bs-theme=dark] .ih,[data-theme=dark] .ih{--ih-paper:#182439;--ih-text:#edf4ff;--ih-line:#45536d;--ih-soft:#243853;--ih-main:#365e93}[data-bs-theme=dark] .ih .ih-name,[data-theme=dark] .ih .ih-name{color:#b7d7ff}';
 document.head.append(style);
 const node=(tag,cls='',...items)=>{const el=document.createElement(tag);el.className=cls;el.append(...items);return el;};
 const div=(cls,...a)=>node('div',cls,...a),row=(...a)=>div('ih-row',...a),fill=(...a)=>div('ih-fill',...a);
 const input=(name,value='',type='text')=>Object.assign(node('input'),{type,value:value??'',name,autocomplete:'off'});
 const label=(text,el)=>node('label','',text,el),check=text=>{const x=input('',1,'checkbox');return [x,node('label','',x,' '+text)];};
 const select=(items,val)=>{const s=node('select');for(const [v,t] of Object.entries(items))s.add(new Option(t,v));if(val!=null)s.value=val;return s;};
 const date=value=>value?new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date(value)):'';
 const hour=d=>d?new Intl.DateTimeFormat('ko',{hour12:false,hourCycle:'h23',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Seoul'}).format(new Date(d)):'';
 const when=p=>date(p.starts_at)+' '+hour(p.starts_at)+(p.ends_at?' ~ '+(date(p.starts_at)!==date(p.ends_at)?date(p.ends_at)+' ':'')+hour(p.ends_at):'');
 const money=n=>Number(n).toLocaleString('ko-KR')+'원';
 const states={all:'전체',ready:'지급 가능',profile:'약력만 등록',pending:'링크 대기중',retention:'파기 대상'};
 const types={handout:'교안',profile:'이력서·프로필',certificate:'자격증·경력증명',other:'기타'};
 function incomeSelect(value){
  const s=node('select');window.ServiceIncomeTax.fill(s,value??'other');return s;
 }
 let active=null,bankLoad;
 function banks(){
  if(window.ERPBankChoices||document.querySelector('script[src*="bank_choices.js"]')&&!bankLoad)return;
  if(!bankLoad)bankLoad=new Promise((resolve,reject)=>{
   const js=node('script');js.src='/shared/bank_choices.js?v=cf-067f9415b2b5d5afa381847d9e304646';js.integrity='sha384-B9g+D7DN+aZO3NF4KB5zKW1JN+HAGdq918Q1vg3cSBcX/Xfz7HXRR3kN5Uk4XZM0';js.crossOrigin='anonymous';js.onload=resolve;js.onerror=()=>{js.remove();bankLoad=null;reject(Error('BANK'));};document.head.append(js);
  });
  return bankLoad;
 }
 const messages={STALE:'정보가 변경됐습니다. 다시 열어 주세요.',stale:'정보가 변경됐습니다. 다시 열어 주세요.',bound:'결재에 연결된 증빙입니다.',seal:'조합 설정에서 직인을 확인해 주세요.',company:'조합 설정에서 대표자와 사업자번호를 확인해 주세요.',retention:'보관기한 또는 결재 진행 상태를 확인해 주세요.',cleanup_pending:'파일 정리가 남았습니다. 다시 확인해 주세요.',file:'파일 형식과 크기를 확인해 주세요.',CONTACT:'전화번호 또는 이메일을 확인해 주세요.',INVALID_PAYMENT:'지급 정보와 동의일을 확인해 주세요.',IDENTITY_MISMATCH:'기존 등록 정보와 일치하지 않습니다.',EVENT_LINK:'강사 연결을 먼저 저장해 주세요.',LECTURE_NOT_FINISHED:'종료된 강의를 선택해 주세요.',BANK:'은행 목록을 불러오지 못했습니다.'};
 function open(options){
  const {client,current,host,mode='manage',onSelect,eventId,teacher,approvalId}=options;
  if(!current())return;
  active?.();
  const panel=host||node('dialog','ih'),title=node('h2'),err=div('ih-err'),body=div('');
  err.setAttribute('role','alert');panel.classList.add('ih');
  let revision=0,selection=0,saving=false,closed=false,unsub,secretTimer,request=null,selected='all',query='',dirty=false,caps={},today='',list=null;
  const ok=(r=revision)=>!closed&&r===revision&&current()&&panel.isConnected;

  function erase(){
   clearTimeout(secretTimer);
   panel.querySelectorAll('.ih-secret').forEach(x=>x.remove());
   panel.querySelectorAll('[data-private]').forEach(x=>{x.value='';});
  }
  function close(){
   if(closed)return;
   closed=true;++revision;erase();unsub?.unsubscribe();watch?.disconnect();list=null;
   document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',close);window.removeEventListener('message',message);window.removeEventListener('storage',storage);
   if(!host){panel.close();panel.remove();}
   panel.replaceChildren();if(active===close)active=null;
   options.onClose?.();
  }
  function cancel(){if(saving)return false;if(dirty&&!confirm('작성 중인 내용을 닫을까요?'))return false;close();return true;}
  close.request=cancel;
  const hide=()=>{if(document.hidden){erase();if(!host||panel.querySelector('[data-private]')||!current())close();}};
  const message=e=>{if(e.origin===location.origin&&/logout|scope.*(change|clear)|access.*(revoked|lost)|dispose/i.test(e.data?.type||''))close();};
  const storage=e=>{if(!e.key||/auth|coop|erp.*(user|scope|logout)/i.test(e.key))close();};
  const watch=new MutationObserver(()=>{if(!ok())close();});
  if(window.frameElement)watch.observe(window.frameElement,{attributes:true,attributeFilter:['hidden','src']});
  document.addEventListener('visibilitychange',hide);window.addEventListener('pagehide',close);window.addEventListener('message',message);window.addEventListener('storage',storage);
  unsub=client.auth?.onAuthStateChange?.(e=>{if(['USER_UPDATED','SIGNED_OUT','SIGNED_IN'].includes(e))close();})?.data?.subscription;
  active=close;
  function fail(e){
   if(!ok())return;
   err.textContent=e?.code==='23505'?'이미 등록된 정보입니다. 기존 내역을 확인해 주세요.':e?.code==='42501'?'처리 권한을 확인해 주세요.':messages[e?.message]||'처리하지 못했습니다. 다시 시도해 주세요.';
   err.scrollIntoView({block:'nearest'});
  }
  function btn(text,fn,cls=''){
   const b=node('button',cls,text);b.type='button';
   b.onclick=async()=>{
    if(!ok()){close();return;}
    if(b.disabled||saving)return;
    b.disabled=true;err.textContent='';
    const r=revision;
    try{await fn(b);}catch(e){if(ok(r))fail(e);}finally{b.disabled=false;}
   };return b;
  }
  function primary(text,fn){return btn(text,fn,'ih-primary');}
  function view(text,...children){
   erase();revision++;dirty=false;title.textContent=text;err.textContent='';body.replaceChildren(...children);
   if(!host)panel.scrollTop=0;else if(panel.getBoundingClientRect().top<0)panel.scrollIntoView({block:'start'});
   return revision;
  }
  const warn=text=>{err.textContent=text;err.scrollIntoView({block:'nearest'});};
  panel.replaceChildren(row(fill(title),btn('닫기',cancel)),err,body);
  if(!host){
   (document.querySelector('.modal.show')||document.body).append(panel);
   panel.addEventListener('keydown',e=>{if(e.key==='Escape')e.stopPropagation();});
   panel.addEventListener('cancel',e=>{e.preventDefault();cancel();});panel.showModal();
  }
  async function rpc(name,args={}){
   const r=revision,{data,error}=await client.rpc(name,args);
   if(!ok(r))throw Error('closed');
   if(error)throw error;return data;
  }
  async function saveOnce(send){
   if(saving)throw Error('STALE');
   saving=true;++selection;
   const fields=panel.querySelectorAll('button:enabled,input:enabled,select:enabled,textarea:enabled');
   for(const field of fields)field.disabled=true;
   try{return await send();}
   finally{
    saving=false;
    for(const field of fields)field.disabled=false;
   }
  }
  const manage=(p_action,p_payload)=>saveOnce(()=>rpc('erp_instructor_registry_manage',{p_action,p_payload}));
  async function edge(body){
   const r=revision,{data,error}=await client.functions.invoke('instructor-register',{body,headers:{'x-erp-host':location.hostname}});
   if(!ok(r))throw Error('closed');
   if(error||!data||data.status&&data.status!=='purged')throw Error(data?.status||'EDGE');
   return data;
  }
  const back=()=>btn('목록',()=>{if(!dirty||confirm('작성 중인 내용을 닫을까요?'))roster();});
  const pill=p=>node('span','ih-pill '+p.kind,p.status==='inactive'?'사용 중지':states[p.kind]);
  const kpi=items=>div('ih-kpi',...items.map(([t,n])=>div('',t,node('strong','',String(n)))));
  function setCaps(data){caps=data.capabilities;today=data.today;}
  async function load(){
   if(list)return list;
   if(!request)request=rpc('erp_instructor_hub_list').then(d=>{setCaps(d);list=d.items;return list;}).finally(()=>{request=null;});
   return request;
  }
  async function roster(refresh=false){
   if(refresh)list=null;
   const r=view('강사·출연자 관리','불러오는 중…');
   try{
    const items=await load();if(!ok(r))return;
    const filters=row(),actions=row(),results=div(''),search=input('instructorSearch',query,'search');
    search.placeholder='이름 · 분야 · 연락처';search.setAttribute('aria-label',search.placeholder);search.className='ih-fill';
    const matches=(p,k)=>k==='all'||(k==='retention'?p.due:p.kind===k);
    const opening=new Map();
    async function choose(p,pay=false){
     const token=++selection;
     if(!opening.has(p.id))opening.set(p.id,rpc('erp_instructor_detail',{p_instructor_id:p.id}).finally(()=>opening.delete(p.id)));
     let d;
     try{d=await opening.get(p.id);}catch(e){if(ok(r)&&token===selection)throw e;return;}
     if(!ok(r)||token!==selection)return;
     const profile=d?.profile;
     if(profile?.id!==p.id||profile.status!=='active'||(pay&&(!d.capabilities?.finance||profile.payment_ready))){
      await roster(true);
      if(ok()&&revision===r+1&&list)fail(Error('STALE'));
      return;
     }
     setCaps(d);
     if(pay)edit(profile,true);
     else if(onSelect(profile,d)!==false)close();
    }
    function show(){
     ++selection;
     query=search.value.trim().toLowerCase();
     const filtered=items.filter(p=>matches(p,selected)&&([p.name,...(p.specialty_tags||[])].join(' ').toLowerCase().includes(query)||
      (/^[0-9 -]+$/.test(query)&&p.phone?.includes(query.replace(/[ -]/g,'')))));
     results.replaceChildren();for(const b of filters.children)b.setAttribute('aria-pressed',b.dataset.filter===selected);
     if(!filtered.length)results.append(div('ih-box','해당하는 강사가 없습니다.'));
     for(const p of filtered){
      const pending=p.kind==='pending';
      const line=div('ih-row ih-item',fill(row(pill(p),pending?node('strong','',p.name):btn(p.name,()=>openDetail(p.id),'ih-name')),
       pending?(p.purpose==='payment'?'지급정보 포함':'무보수')+' · '+date(p.expires_at)+' 만료':(p.specialty_tags||[]).join(' · '),
       div('',pending?'':[caps.education?'강의 '+p.lectures+'건':'','교안 '+p.handouts+'건',p.internal_fee_note,p.due?'보관기한 '+p.retention_until:''].filter(Boolean).join(' · '))));
      if(pending){
       line.append(btn('재발급',async()=>{if(confirm('기존 링크를 회수하고 재발급할까요?'))link(await manage('reissue_invite',{id:p.id}),p.name);}),
       btn('회수',async()=>{if(confirm('이 링크를 회수할까요?')){await manage('revoke_invite',{id:p.id});await roster(true);}}));
      }else if(p.status==='active'){
       if(onSelect&&(mode!=='fee'||p.payment_ready))line.append(primary('선택',async()=>{
        if(mode==='choose')return choose(p);
        if(onSelect(p,null)!==false)close();
       }));
       if(!p.payment_ready)line.append(btn('지급정보 링크 발급',()=>invite(p)));
       if(!p.payment_ready&&caps.finance)line.append(btn('지급정보 등록',()=>choose(p,true)));
      }
      if(caps.finance&&(p.cleanup_pending||p.due&&p.retention_until<=today))line.append(btn(p.cleanup_pending?'파일 정리 재시도':'민감정보 파기',async()=>{
       if(!p.cleanup_pending&&!confirm('연락처와 지급정보, 등록 증빙을 파기할까요?'))return;
       try{await saveOnce(()=>edge({id:p.id,updated_at:p.updated_at}));}catch(e){if(e.message==='cleanup_pending'){await roster(true);fail(e);return;}throw e;}
       await roster(true);
      },'ih-danger'));
      results.append(line);
     }
    }

    const metrics=[];
    for(const [key,text] of Object.entries(states)){
     const b=btn(text,()=>{selected=key;show();});b.dataset.filter=key;filters.append(b);
     if(key!=='all')metrics.push([text,items.filter(p=>matches(p,key)).length+'명']);
    }
    if(caps.finance)actions.append(btn('연간 지급 합계 엑셀(CSV)',annual));
    actions.append(btn('+ 관리자 직접 등록',()=>edit()),primary(mode==='fee'?'+ 지급정보 링크 발급':'+ 등록 링크 발급',()=>invite()));
    search.oninput=show;
    body.replaceChildren(kpi(metrics),row(search,actions),filters,results);show();
   }catch(e){if(ok(r)){body.replaceChildren(btn('다시 조회',()=>roster(true)));fail(e);}}
  }
  function link(data,name){
   list=null;
   const url=location.origin+'/instructor_register.html#token='+data.token;
   const box=input('link',url);box.readOnly=true;box.dataset.private='';
   view(name+' · 등록 링크',div('ih-box',date(data.expires_at)+' 만료',label('등록 링크',box),
    row(primary('링크 복사',async b=>{await navigator.clipboard.writeText(url);b.textContent='복사됨';}),back())));
  }
  function invite(p=null){
   const name=input('invited_name',p?.name),days=input('days',7,'number'),rate=incomeSelect(p?.default_income_rate);
   name.maxLength=100;name.readOnly=!!p;days.min=1;days.max=30;
   const [free,option]=check('무보수 특강 · 약력과 연락처만 수집');
   const rateField=label('소득구분',rate);
   free.onchange=()=>{dirty=true;rateField.hidden=free.checked;};
   const fields=div('ih-grid',label('강사명',name),label('유효기간(일)',days),rateField);
   const save=primary('링크 발급',async()=>{
    if(!name.value.trim()||!days.value||!days.reportValidity())return warn('이름과 유효기간(1~30일)을 확인해 주세요.');
    const invited_name=name.value.trim();
    link(await manage('create_invite',{event_id:eventId||null,instructor_id:p?.id,invited_name,days:Number(days.value),default_income_rate:rate.value,purpose:free.checked?'profile':'payment'}),invited_name);
   });
   view('등록 링크 발급',option,fields,row(back(),save));
   fields.oninput=()=>{dirty=true;};
  }

  function edit(p={},pay=false){
   const name=input('name',p.name),phone=input('phone',p.phone,'tel'),email=input('email',p.email,'email'),bio=node('textarea');
   phone.dataset.phone='';phone.maxLength=16;name.maxLength=100;email.maxLength=254;bio.value=p.profile_summary||'';bio.maxLength=2000;
   const tags=input('tags',(p.specialty_tags||[]).join(', ')),note=input('note',p.internal_fee_note),rate=incomeSelect(p.default_income_rate);
   const status=select({active:'사용',inactive:'사용 중지'},p.status);
   note.maxLength=300;
   const fields=div('ih-grid',label('강사명',name),label('연락처',phone),label('이메일',email),label('소득구분',rate),label('전문 분야 (쉼표로 구분)',tags),label('기준 강사료 메모 · 내부용',note));
   if(p.id)fields.append(label('상태',status));
   const [add,option]=check(p.payment_ready?'서면 동의로 지급정보 변경':'지급정보 직접 등록');
   const [agreed,agreement]=check('서면·대면 동의를 확인했습니다.');
   const bank=input('bank_name'),holder=input('account_holder'),account=input('account_number'),rrn=input('rrn','','password'),confirmed=input('consent_confirmed_on',today,'date');
   bank.dataset.informationField='bank_name';bank.maxLength=50;holder.maxLength=100;account.maxLength=30;confirmed.max=today;
   account.dataset.bankAccount='6:24';account.inputMode=rrn.inputMode='numeric';rrn.dataset.rrn='';rrn.maxLength=14;rrn.autocomplete='new-password';
   for(const el of [bank,holder,account,rrn,phone,email])el.dataset.private='';
   const payments=div('ih-box',div('ih-grid',label('은행',bank),label('예금주',holder),label('계좌번호',account),label('주민등록번호',rrn),label('동의 확인일',confirmed)),agreement);
   payments.hidden=true;
   const toggle=async()=>{
    payments.hidden=!add.checked;
    if(add.checked){try{await banks();}catch(e){add.checked=false;payments.hidden=true;fail(e);}}
    else{for(const el of [bank,holder,account,rrn])el.value='';agreed.checked=false;window.ERPBankChoices?.refresh(bank);}
   };
   add.onchange=toggle;
   const save=primary('저장',async()=>{
    const digits=x=>ERPNumberInput.raw(x.value).replaceAll('-','');
    if (!ERPNumberInput.reportContacts(phone, add.checked && caps.finance ? account : null, add.checked && caps.finance ? rrn : null)) return;
    const specialty_tags=tags.value.split(/[,，]/).map(s=>s.trim()).filter(Boolean);
    const phoneNum=digits(phone);
    if(!name.value.trim()||phoneNum&&!/^0\d{8,10}$/.test(phoneNum)||!email.checkValidity())return warn('강사명과 연락처를 확인해 주세요.');
    if(specialty_tags.length>10||specialty_tags.some(t=>Array.from(t).length>30))return warn('분야는 각 30자, 최대 10개까지 입력해 주세요.');
    const values={id:p.id,updated_at:p.updated_at,name:name.value.trim(),phone:phoneNum,email:email.value.trim(),profile_summary:bio.value.trim(),
     specialty_tags,internal_fee_note:note.value.trim(),default_income_rate:rate.value,status:status.value};
    if(caps.finance&&add.checked){
     if(!bank.value.trim()||!holder.value.trim()||!/^\d+(?:-\d+)*$/.test(account.value)||!/^\d{6,24}$/.test(account.value.replaceAll('-',''))||!/^\d{13}$/.test(digits(rrn))||
        !confirmed.value||!confirmed.reportValidity()||!agreed.checked)return warn('계좌·주민등록번호·동의 확인일과 서면 동의를 확인해 주세요.');
     Object.assign(values,{bank_name:bank.value.trim(),account_holder:holder.value.trim(),account_number:account.value.replaceAll('-',''),rrn:digits(rrn),consent_confirmed_on:confirmed.value,consent_agreed:true});
    }
    const d=await manage('upsert_admin',values);
    list=null;dirty=false;
    options.onSaved?.();
    await openDetail(d.id,'lectures',true);
   });
   const form=div('',fields,label('교육 안내용 약력',bio));
   if(caps.finance)form.append(option,payments);
   form.addEventListener('input',()=>{dirty=true;});
   view(p.id?'강사 정보 수정':'관리자 직접 등록',form,row(back(),save));phone.dispatchEvent(new Event('input',{bubbles:true}));dirty=false;
   if(pay&&caps.finance){add.checked=true;toggle();}
  }
  function annual(){
   const year=input('year',today.slice(0,4),'number');year.min=1900;year.max=9998;year.required=true;
   const kind=select({summary:'연간 합계',monthly:'월별 상세',yearly:'연간 상세'});
   const month=select(Object.fromEntries(Array.from({length:12},(_,i)=>[i+1,(i+1)+'월'])),Number(today.slice(5,7)));
   const monthBox=label('지급 월',month),text=div(''),review=div('ih-list');
   text.setAttribute('role','status');
   let sequence=0;
   const clear=()=>{
    sequence++;text.replaceChildren();review.replaceChildren();err.textContent='';
    monthBox.hidden=kind.value!=='monthly';monthBox.style.display=monthBox.hidden?'none':'';
   };
   kind.onchange=year.oninput=month.onchange=clear;
   clear();
   function showReview(items){
    if(!items.length)return;
    review.append(node('strong','','정정 확인 필요 '+items.length+'건 · CSV 제외'));
    for(const item of items){
     const a=node('a','',item.doc_no||'결재 #'+item.approval_id);
     a.href='approval.html?doc='+encodeURIComponent(item.approval_id);a.target='_blank';a.rel='noopener';
     const reason=item.claim==='none'?'지급 재확인':item.claim==='done'?'원천세 결재 완료':'원천세 결재 진행 중';
     review.append(div('ih-item',row(fill(item.paid_on+' · '+item.name),a),reason));
    }
   }
   async function download(){
    clear();
    const seq=sequence,summary=kind.value==='summary',m=kind.value==='monthly'?Number(month.value):null;
    if(!/^\d{4}$/.test(year.value)||!year.reportValidity())return warn('지급 연도를 확인해 주세요.');
    const y=year.value,period=y+(m?'-'+String(m).padStart(2,'0'):'');
    text.textContent='지급 내역 확인 중…';
    let data;
    try{data=await rpc('erp_instructor_statement',{p_year:Number(y),p_month:m,p_summary:summary});}
    catch{if(seq===sequence&&ok())text.textContent='지급 내역을 불러오지 못했습니다. 다시 시도해 주세요.';return;}
    if(seq!==sequence)return;
    if(document.hidden){text.textContent='';return;}
    const valid=x=>x&&window.ServiceIncomeTax.label(x.rate)&&[x.gross,x.national_tax,x.local_tax,x.net].every(v=>Number.isSafeInteger(v)&&v>=0)
     &&x.gross===x.net+x.national_tax+x.local_tax&&(summary?Number.isSafeInteger(x.count)&&x.count>0:
       x.paid_on?.startsWith(period+'-')&&['none','open','done'].includes(x.claim));
    if(!Array.isArray(data?.rows)||!Array.isArray(data?.review)||!data.rows.every(valid)){
     text.textContent='지급 내역을 확인하지 못했습니다. 다시 시도해 주세요.';return;
    }
    showReview(data.review);
    if(!data.rows.length){text.textContent='해당 기간에 지급이 확인된 내역이 없습니다.';return;}
    const amounts=['총지급액','소득세','지방소득세','실지급액'];
    const rows=[summary?['강사명','소득구분','건수',...amounts]:
     ['지급일','강사명','소득구분','강의일','강의·출연명',...amounts,'원천세 결재','지급결의 번호']];
    for(const x of data.rows){
     const values=[x.gross,x.national_tax,x.local_tax,x.net];
     const tax=x.national_tax+x.local_tax===0?'원천세 없음':({none:'미결재',open:'진행 중',done:'완료'})[x.claim];
     rows.push(summary?[x.name,window.ServiceIncomeTax.label(x.rate),x.count,...values]:
      [x.paid_on,x.name,window.ServiceIncomeTax.label(x.rate),x.lecture_on,x.title,...values,tax,x.doc_no||'#'+x.approval_id]);
    }
    const csv=rows.map(r=>r.map(v=>'"'+(/^\s*[=+@-]/.test(v)?"'":'')+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n');
    const a=node('a');a.href=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
    a.download=(summary?'강사별_지급합계_':'강사비_지급상세_')+period+'.csv';a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),3000);text.textContent=period+' · '+data.rows.length+'행';
   }
   const controls=row(label('자료 구분',kind),label('지급 연도',year),monthBox,primary('CSV 내려받기',download));
   controls.style.alignItems='flex-end';
   for(const field of controls.children)field.style.margin='0';
   view('강사비 지급 자료',controls,text,review,back());
  }
  async function reveal(p,container){
   erase();
   const data=await rpc('erp_instructor_reveal_sensitive',{p_instructor_id:p.id,p_reason:options.reason||(mode==='tax'?'원천세 신고':'등록 정보 확인'),p_approval_id:approvalId??null});
   if(document.hidden)return;
   const secret=div('ih-secret');
   for(const [t,x] of [['지급 계좌',[data.bank,data.account,data.holder].filter(Boolean).join(' ')],['주민등록번호',data.rrn]]){
    if(x)secret.append(row(fill(t+' · '+x),btn('복사',async b=>{await navigator.clipboard.writeText(x);b.textContent='복사됨';})));
   }
   secret.append(btn('가리기',erase));container.prepend(secret);secretTimer=setTimeout(erase,60000);
  }

  function payouts(d,box){
   const p=d.profile,groups=new Map();
   if(caps.finance&&p.payment_ready)box.append(btn('지급 계좌·주민번호 원본 확인',()=>reveal(p,box)));
   if(!d.payouts.length)box.append(div('ih-box','지급이 확인된 내역이 없습니다.'));
   for(const x of d.payouts){
    const year=String(x.paid_on).slice(0,4);
    if(!groups.has(year))groups.set(year,[]);
    groups.get(year).push(x);
   }
   for(const [year,list] of groups){
    const total=k=>money(list.reduce((a,p)=>a+Number(p[k]),0));
    box.append(node('h3','',year+'년 · '+list.length+'건'),kpi([['총지급액',total('gross')],['소득세',total('national_tax')],['지방소득세',total('local_tax')],['실지급액',total('net')]]));
    for(const x of list){
     const a=node('a','',x.doc_no||'결재 문서');a.href='approval.html?doc='+encodeURIComponent(x.approval_id);a.target='_blank';a.rel='noopener';
     box.append(div('ih-item',row(fill(node('strong','',x.title),div('',x.paid_on+' · '+window.ServiceIncomeTax.label(x.rate))),a),
      div('','총액 '+money(x.gross)+' · 소득세 '+money(x.national_tax)+' · 지방소득세 '+money(x.local_tax)+' · 실지급액 '+money(x.net)),
      Number(x.national_tax)===0&&Number(x.local_tax)===0?'원천세 없음':x.tax_confirmed?'원천세 결재 완료':'원천세 결재 미완료'));
    }
   }
  }

  function certificateSheet(s,url){
   const sheet=div('ih-paper');
   sheet.style.cssText='font:15px/1.75 "Apple SD Gothic Neo",sans-serif;color:#19293f;background:white;padding:6%;border:1px solid #b8cce2;margin:14px auto;max-width:790px;overflow-wrap:anywhere';
   const top=node('div','',s.certificate_no||'발급 전 미리보기');top.style.textAlign='right';
   const h=node('div','','출 강 확 인 서');h.style.cssText='font-size:30px;letter-spacing:.12em;font-weight:700;text-align:center;margin:34px auto';
   sheet.append(top,h,node('strong','','강사명　'+s.instructor));
   const table=node('table');table.style.cssText='border-collapse:collapse;width:100%;margin:16px 0;font-size:14px;table-layout:fixed;color:#19293f;background:white';
   for(const [idx,vals] of [['일시','과정명','장소','시간'],...s.events.map(x=>[when(x),x.title,x.location,x.ends_at?Math.round((Date.parse(x.ends_at)-Date.parse(x.starts_at))/60000)+'분':'—'])].entries()){
    const tr=(idx===0?table.createTHead():table.tBodies[0]||table.createTBody()).insertRow();tr.style.breakInside='avoid';
    for(const [j,v] of vals.entries()){
     const cell=tr.insertCell();cell.textContent=v||'—';cell.style.cssText='border:1px solid #b7c4d7;padding:7px 5px;text-align:center;word-break:normal;overflow-wrap:anywhere;width:'+['29%','34%','22%','15%'][j];
     if(!idx)cell.style.background='#edf3fb';
    }
   }
   const seal=node('img');seal.alt='조합 직인';seal.referrerPolicy='no-referrer';seal.style.cssText='width:70px;height:70px;object-fit:contain;vertical-align:middle;margin-left:8px';seal.src=url;
   const bottom=div('',div('','위와 같이 출강하였음을 확인합니다.'),node('p','',s.issued_at?date(s.issued_at):today),node('strong','',s.coop_name),div('','사업자등록번호 '+s.biz_num),div('','대표자 '+s.ceo,seal));
   bottom.style.cssText='break-inside:avoid;text-align:center;margin-top:48px';
   sheet.append(table,bottom);return sheet;
  }
  async function paper(d,box,events,id){
   const p={instructor_id:d.profile.id,event_ids:events,id};
   const {snap,url}=await edge({action:id?'reprint':'preview',payload:p});
   if(!box.isConnected)return;
   const sheet=certificateSheet(snap,url);
   await sheet.querySelector('img').decode();
   if(!box.isConnected||!ok())return;
   const controls=row(btn('목록으로',()=>openDetail(d.profile.id)));
   const print=()=>primary('인쇄 / PDF 저장',async()=>{
    const frame=node('iframe');frame.title='출강 확인서 인쇄';frame.style.cssText='position:fixed;left:-9999px;top:0;width:794px;height:1123px;border:none';
    box.append(frame);
    const doc=frame.contentDocument;doc.title='출강 확인서';doc.documentElement.lang='ko';
    doc.head.append(node('style','','@page{size:A4;margin:18mm}body{margin:0}.ih-paper{border:none!important;padding:0!important}'));
    doc.body.append(sheet.cloneNode(true));
    await doc.querySelector('img').decode();
    if(!ok()||!box.isConnected)return;
    frame.contentWindow.onafterprint=()=>frame.remove();frame.contentWindow.print();
   });
   if(id)controls.append(print());
   else controls.append(primary('발급',async b=>{
    const issued=await rpc('erp_instructor_certificate_manage',{p_action:'issue',p_payload:{...p,preview:snap}});
    if(!box.isConnected)return;
    sheet.firstElementChild.textContent=issued.certificate_no;
    sheet.querySelector('p').textContent=date(issued.issued_at);b.replaceWith(print());
   }));
   box.replaceChildren(controls,sheet);
  }
  function lectures(d,box){
   const ids=new Set(),issue=primary('출강 확인서 미리보기 · 발급',()=>paper(d,box,[...ids]));
   issue.disabled=true;
   if(!d.lectures.length)box.append(div('ih-box','연결된 교육이 없습니다.'));
   for(const l of d.lectures){
    const [x,item]=check(l.title);
    x.disabled=!l.finished;x.onchange=()=>{x.checked?ids.add(l.id):ids.delete(l.id);issue.disabled=!ids.size||ids.size>100;};
    box.append(div('ih-item',caps.certify?item:node('strong','',l.title),div('',[when(l),l.location,'출석 '+l.attended+'명','자료 '+l.handouts+'건',l.finished?'종료·출석 확인':'예정·진행 중'].filter(Boolean).join(' · '))));
   }
   if(caps.certify&&d.lectures.length)box.append(row(issue));
   if(d.certificates.length)box.append(node('h3','','출강 확인서 발급 이력'));
   for(const t of d.certificates){
    const line=row(fill(t.certificate_no+' · '+date(t.issued_at)));
    if(t.status==='voided')line.append('취소 · '+t.void_reason);
    else if(caps.certify)line.append(btn('재출력',()=>paper(d,box,null,t.id)),btn('발급 취소',async()=>{
     const reason=prompt('취소 사유를 입력해 주세요.');if(!reason?.trim())return;
     await rpc('erp_instructor_certificate_manage',{p_action:'void',p_payload:{instructor_id:d.profile.id,id:t.id,reason}});await openDetail(d.profile.id);
    },'ih-danger'));
    box.append(line);
   }
  }
  function library(d,box){
   const id=d.profile.id;
   const choices={...types};if(caps.finance)choices.consent='서면 동의서';
   const events={'':'자료실만 보관'};
   for(const l of d.lectures)events[l.id]=date(l.starts_at)+' · '+l.title;
   const eventSelect=val=>select(events,events[val]?val:'');
   const category=select(choices),event=eventSelect(eventId),file=input('file','','file'),title=input('title');
   title.maxLength=150;title.placeholder='파일명 사용';
   category.onchange=()=>{event.disabled=category.value!=='handout';if(event.disabled)event.value='';
    file.accept='.pdf,.png,.jpg,.jpeg,.webp'+(category.value==='consent'?'':',.hwp,.pptx,.docx');file.value='';};
   category.onchange();
   const fields=div('ih-grid',label('자료 구분',category),label('제목',title),label('파일 (20MB 이하)',file));
   if(d.lectures.length)fields.append(label('교육 자료 연결',event));
   const refresh=(before,after)=>{
    list=null;options.onFiles?.(!!eventId&&(before===eventId||after===eventId));
    return openDetail(id,'files');
   };
   box.append(div('ih-box',fields,primary('자료 올리기',async()=>{
    const f=file.files[0];if(!f||f.size<1||f.size>20971520||!file.accept.split(',').some(x=>f.name.toLowerCase().endsWith(x)))return warn('파일 형식과 20MB 제한을 확인해 주세요.');
    const form=new FormData();form.append('operation','upload');form.append('file',f);
    const target=event.value||null;
    form.append('payload',JSON.stringify({instructor_id:id,file_category:category.value,title:title.value.trim(),event_id:target}));
    await saveOnce(()=>edge(form));await refresh(null,target);
   })));
   if(!d.files.length)box.append('등록된 자료가 없습니다.');

   for(const f of d.files){
    const p={id:f.id,instructor_id:id,updated_at:f.updated_at};
    const action=async(p_action,args={})=>{await saveOnce(()=>rpc('erp_instructor_file_manage',{p_action,p_payload:{...p,...args}}));await refresh(f.event_id,args.event_id);};
    const line=div('ih-item',node('strong','',f.title),div('',choices[f.file_category]+' · '+date(f.created_at)+(f.event_id?' · '+(events[f.event_id]||'교육 자료'):'')));
    const buttons=row(btn('다운로드',async()=>{
     const {url}=await edge({action:'download_url',payload:p});
     const a=node('a');a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.click();
    }),btn('수정',editButton=>{
     const controls=[...buttons.childNodes];
     const name=input('title',f.title),cat=select(choices,f.file_category);
     cat.disabled=f.file_category==='consent'||!!f.event_id;
     if(!cat.disabled)cat.querySelector('[value=consent]')?.remove();
     buttons.replaceChildren(name,cat,primary('변경 저장',()=>action('rename_or_categorize',{title:name.value.trim(),file_category:cat.value})),btn('취소',()=>{buttons.replaceChildren(...controls);editButton.focus();}));
    }),btn('삭제',async()=>{
     if(!confirm('연결된 교육 자료와 강사 자료실에서 파일을 삭제할까요?'))return;
     await saveOnce(()=>edge({action:'delete',payload:p}));await refresh(f.event_id);
    },'ih-danger'));
    if(f.file_category==='handout'){
     if(f.event_id)buttons.append(btn('연결 해제',()=>action('unlink_event')));
     else if(d.lectures.length){
      const target=eventSelect(eventId);buttons.append(target,btn('교육 연결',()=>target.value?action('link_event',{event_id:target.value}):warn('교육을 선택해 주세요.')));
     }
    }
    line.append(buttons);box.append(line);
   }
  }

  async function openDetail(id,tab='lectures',saved=false){
   const r=view('강사 상세',back(),'불러오는 중…');
   try{
    const d=await rpc('erp_instructor_detail',{p_instructor_id:id});
    if(!ok(r))return;setCaps(d);
    const p=d.profile,prior=list?.find(x=>x.kind!=='pending'&&x.id===p.id);
    if(prior&&['updated_at','status','payment_ready','name'].some(k=>prior[k]!==p[k]))list=null;
    title.textContent=p.name+' · 강사 상세';
    options.onDetail?.(d);
    if(saved&&onSelect&&p.status==='active'&&(mode!=='fee'||p.payment_ready)&&onSelect(p,d)!==false)return close();
    const head=row(back(),btn('정보 수정',()=>edit(p)));
    if(p.status==='active'){
     head.append(btn(p.payment_ready?'재초대':'지급정보 링크 발급',()=>invite(p)));
     if(onSelect&&(mode!=='fee'||p.payment_ready))head.append(primary('선택',()=>{if(onSelect(p,d)!==false)close();}));
    }
    const about=div('ih-box',div('',[p.phone,p.email,...p.specialty_tags].filter(Boolean).join(' · ')),div('ih-doc',p.profile_summary||''),div('ih-doc',p.internal_fee_note||''));
    if(p.payment_ready)about.append(div('',[p.bank_name,p.account_num_display,p.rrn_display,p.consent_confirmed_on?'서면 동의 '+p.consent_confirmed_on:'전자서명'].filter(Boolean).join(' · ')));
    if(p.invites.length){
     const log=node('details','',node('summary','','초대 이력 '+p.invites.length+'건'));
     for(const v of p.invites)log.append(div('',date(v.created_at)+' · '+(v.purpose==='profile'?'무보수':'지급정보 포함')+' · '+({pending:'대기',submitted:'등록 완료',revoked:'회수',expired:'만료'}[v.status]||v.status)));
     about.append(log);
    }
    const tabs=div('ih-row ih-tabs'),area=div('');
    const labels={};if(caps.education||d.certificates.length)labels.lectures='강의 이력 · 출강 확인서';
    if(d.payouts_allowed)labels.payouts='대금 지급 이력';if(caps.files)labels.files='강사 자료실';
    function change(next){
     erase();revision++;err.textContent='';
     for(const b of tabs.children)b.setAttribute('aria-pressed',b.dataset.key===next);
     const box=div('ih-list');area.replaceChildren(box);
     ({lectures,payouts,files:library}[next])?.(d,box);
    }
    for(const [key,text] of Object.entries(labels)){
     const b=btn(text,()=>{if(key==='files'&&b.getAttribute('aria-pressed')==='true')return;change(key);});b.dataset.key=key;tabs.append(b);
    }
    const metrics=[['등록 상태',p.status==='inactive'?'사용 중지':p.payment_ready?'지급 가능':'약력만 등록']];
    if(caps.education)metrics.push(['강의',d.lectures.length+'건']);
    if(d.payouts_allowed)metrics.push(['지급',d.payouts.length+'건']);
    if(p.retention_until)metrics.push(['보관기한',p.pii_purged_at?'파기 완료':p.retention_until]);
    body.replaceChildren(head,kpi(metrics),about,tabs,area);
    change(labels[tab]?tab:Object.keys(labels)[0]);
   }catch(e){if(ok(r)){body.replaceChildren(back(),btn('다시 조회',()=>openDetail(id,tab,saved)));if(saved)warn('저장됐습니다. 상세 정보를 다시 조회해 주세요.');else fail(e);}}
  }
  if(mode==='detail'&&approvalId){
   view(teacher.name+' · 지급정보',btn('다시 확인',()=>reveal(teacher,body)));
   reveal(teacher,body).catch(fail);
  }else if(teacher&&['detail','files'].includes(mode))openDetail(teacher.id,mode==='files'?'files':'lectures');
  else if(mode==='invite')invite(teacher);
  else if(mode==='edit'){view('관리자 직접 등록','불러오는 중…');load().then(()=>edit()).catch(fail);}
  else roster();
  return close;
 }
 let picker=null;
 function mountEventPicker(o){
  picker?.();const {host,current,client,eventId,teacher}=o;
  let valid=true;const live=()=>valid&&current()&&host.isConnected;
  host.classList.add('ih');
  function act(text,fn){
   const b=node('button','',text);b.type='button';b.onclick=()=>{if(live())fn();};return b;
  }
  function start(mode,t=teacher){
   let changed=false,latest=null;
   const modified=()=>{changed=true;latest=null;};
   open({...o,host:null,mode,teacher:t,current:live,onSaved:modified,
    onDetail:d=>{if(changed&&t?.id===d.profile.id)latest=d;},
    onFiles:affectsEvent=>{modified();if(affectsEvent)o.onFiles?.();},
    onClose:()=>{if(changed&&live()&&t&&!document.hidden)mountEventPicker({...o,initial:latest});}});

  }
  const line=row(),files=div('');
  host.replaceChildren(node('h3','','강사 지정'),line,files);
  picker=()=>{valid=false;host.replaceChildren();};
  if(!teacher){
   line.append(act('등록 강사 선택',()=>start('choose')),act('등록 링크 발급',()=>start('invite')));
   return;
  }
  line.append('연결 정보 확인 중…');
  const req=o.initial?.profile?.id===teacher.id?{data:o.initial}:client.rpc('erp_instructor_detail',{p_instructor_id:teacher.id});
  o.initial=null;
  Promise.resolve(req).then(({data:d,error})=>{
   if(!live())return;if(error||!d)throw Error();
   const p=d.profile;
   line.replaceChildren(fill('연결됨: '+p.name+' · '+(p.status==='inactive'?'사용 중지':p.payment_ready?'지급 가능':'약력만 등록')),
    act('상세',()=>start('detail',p)),act('연결 해제',o.onClear));
   if(!d.capabilities.files)return;
   const saved=eventId&&d.lectures.some(l=>l.id===eventId);
   files.append(row(fill('연동된 강의 교안 · 교육 자료'),act('교안 올리기',()=>start('files',p))));
   for(const f of d.files.filter(f=>f.file_category==='handout'&&(!f.event_id||f.event_id===eventId))){
    const r=row(fill(f.title));
    if(saved)r.append(act(f.event_id?'연결 해제':'이 교육에 연결',async()=>{
     if(r.working)return;r.working=true;
     try{
      const res=await client.rpc('erp_instructor_file_manage',{p_action:f.event_id?'unlink_event':'link_event',p_payload:{id:f.id,updated_at:f.updated_at,instructor_id:p.id,event_id:eventId}});
      if(!live())return;if(res.error)throw Error();
      o.onFiles?.();mountEventPicker(o);
     }catch{if(live())r.append('처리하지 못했습니다. 다시 확인해 주세요.');}finally{r.working=false;}
    }));
    else if(!eventId&&o.stage){
     const [x,option]=check('저장 시 연결');x.checked=o.staged?.has(f.id);x.onchange=()=>o.stage(f,x.checked);r.append(option);
    }else r.append('강사 연결 저장 후 선택');
    files.append(r);
   }
  }).catch(()=>{if(live())line.replaceChildren('강사 연결 정보를 확인하지 못했습니다.',act('다시 조회',()=>mountEventPicker(o)));});
 }
 window.InstructorRegistry=Object.freeze({open,mountRoster:open,mountEventPicker,openDetail:options=>open({...options,mode:'detail'}),close:()=>active?.(),requestClose:()=>active?.request(),clearPicker:()=>picker?.()});
})();
