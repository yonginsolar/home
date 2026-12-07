(function (root) {
 'use strict';
 const version='1.0.0';
 const iso=value=>typeof value==='string'&&/^20\d\d-\d\d-\d\d$/.test(value);
 const sorted=values=>[...new Set((values||[]).filter(iso))].sort();
 const ymd=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
 const fmt=value=>new Intl.NumberFormat('ko-KR',{maximumFractionDigits:3}).format(value);
 const dom=(tag,value,cls)=>{
   const el=document.createElement(tag);
   if(value!=null)el.textContent=value;
   if(cls)el.className=cls;
   return el;
 };
 const button=(label,handler,cls='btn-outline-secondary')=>{
   const b=dom('button',label,'btn '+cls);
   b.type='button'; b.onclick=handler; return b;
 };
 const input=(type,label,value='')=>{
   const e=dom('input',null,type==='checkbox'?'form-check-input':'form-control');
   e.type=type;e.value=value;e.setAttribute('aria-label',label);return e;
 };
 const opt=(value,label)=>new Option(label,value);
 const compact=d=>d.slice(5).replace('-','/');
 const focusTo=(scope,selector)=>scope.querySelector(selector)?.focus({preventScroll:true});
 function normalize(p) {
   if(!p||typeof p!=='object')return null;
   return {key:String(p.key||''),title:String(p.title||'').slice(0,120),dates:sorted(p.dates),revision:Number(p.revision)||0,
     rows:(Array.isArray(p.rows)?p.rows:[]).filter(r=>r.emp_id).map(r=>({emp_id:String(r.emp_id),name:String(r.name||''),dates:sorted(r.dates),days:r.days})),
     related_doc_id:Number(p.related_doc_id)||null};
 }
 function message(error) {
   const code=String(error?.message||'');
   if(code.includes('EVENT_LEAVE_RECOVERY_TOO_LARGE')){
     try{const d=JSON.parse(error.details);return d.name+' · 이미 사용됨 (잔여 '+fmt(d.minutes/d.basis)+'일 — 회수 불가)';}catch(_){}
     return '이미 사용된 휴가가 있어 회수할 수 없습니다. 변경 내역을 다시 확인해 주세요.';
   }
   if(code.includes('EVENT_LEAVE_CHANGED')||code.includes('EVENT_LEAVE_REQUEST_CHANGED'))return '다른 창에서 행사 상태가 바뀌었습니다. 최신 이력을 확인해 주세요.';
   if(code.includes('EVENT_LEAVE_CHANNEL_CHANGED'))return '부여한 경로에서 변경해 주세요.';
   if(code.includes('EVENT_LEAVE_LEGACY_OVERLAP'))return '같은 근무일에 기존 추가 휴가가 있습니다'+(error.details?' · '+error.details:'')+'.';
   if(code.includes('EVENT_LEAVE_DATES_INVALID'))return '행사 기간에 포함된 실제 근무일을 선택해 주세요.';
   if(code.includes('EVENT_LEAVE_STAFF_INVALID'))return '근무일 기준 재직 직원을 다시 확인해 주세요.';
   if(code.includes('EVENT_LEAVE_TITLE_REQUIRED'))return '행사명을 입력해 주세요.';
   if(code.includes('EVENT_LEAVE_FORBIDDEN')||error?.code==='42501')return '행사 추가 휴가를 처리할 권한을 확인하지 못했습니다.';
   return '행사 추가 휴가를 확인하지 못했습니다. 다시 시도해 주세요.';
 }
 function snapshotNode(s) {
   if(!s||!Array.isArray(s.rows))return null;
   const box=dom('section',null,'event-leave-summary'),caption=dom('h5','행사 추가 휴가 · '+(s.title||''));
   const table=dom('table',null,'table event-leave-summary-table');
   const head=table.createTHead().insertRow();
   for(const title of ['직원','근무일','기존 부여','변경 후','반영 차액']){const th=dom('th',title);th.scope='col';head.append(th);}
   const old=new Map((s.old_rows||[]).map(r=>[r.emp_id,r])), next=new Map(s.rows.map(r=>[r.emp_id,r]));
   const changes=new Map((s.deltas||[]).map(r=>[r.emp_id,r]));
   const body=table.createTBody();
   for(const id of new Set([...old.keys(),...next.keys()])){
     const a=old.get(id),b=next.get(id),c=changes.get(id),r=body.insertRow();
     const diff=c?c.delta/c.day_minutes:Number(b?.days||0)-Number(a?.days||0);
     for(const value of [b?.name||a?.name,sorted(b?.dates||a?.dates).map(compact).join(', '),
       fmt(a?.days||0)+'일',fmt(b?.days||0)+'일',(diff>0?'+':'')+fmt(diff)+'일'])r.append(dom('td',value));
   }
   const wrap=dom('div',null,'event-leave-scroll');wrap.append(table);box.append(caption,wrap);
   return box;
 }
 function mount({host,sb,mode,getOwner,onDraft=()=>{},onRelated=()=>{},navigate,loadInitial=null}) {
   let owner='',epoch=0,formSeq=0,historySeq=0,ctl=null,hctl=null, busy=false,writeUnknown=null;
   let form=null,chosen=null,selected=new Map(), baseline=[], report=null, history=[], offset=0;
   let editorDirty=false,active=false,lookUp=null,draftLoaded=false;
   host.classList.add('event-leave');
   const heading=dom('h4',mode==='hr'?'행사 추가 휴가 직접 등록':'행사 참여 직원 추가 휴가');
   const status=dom('p',null,'event-leave-status');status.setAttribute('role','status');
   const retry=button('다시 시도',()=>lookUp?.());retry.hidden=true;
   const strip=dom('div',null,'event-leave-toolbar'),choice=dom('select',null,'form-select');
   const title=input('text','직접 입력 행사명');title.maxLength=120;title.placeholder='행사명';
   const date=input('date','추가할 근무일');date.max=ymd();
   const add=button('근무일 추가',()=>{if(!iso(date.value)||date.value>ymd()||!chosen)return;
     const already=chosen.dates.includes(date.value);
     chosen.dates=sorted([...chosen.dates,date.value]);date.value='';
     if(!already){changed();render();}});
   choice.setAttribute('aria-label','미처리 행사 선택');choice.dataset.erpQueryControl='';
   title.oninput=()=>{if(chosen){chosen.title=title.value;changed();}};
   date.dataset.erpQueryControl='';
   const dateList=dom('div',null,'event-leave-dates'),tableBox=dom('div',null,'event-leave-scroll');
   const editor=dom('section',null,'event-leave-editor');
   const editorHeading=dom('p',null,'fw-bold');
   const actions=dom('div',null,'event-leave-toolbar');
   const close=button('휴가 대상 없음(종결)',()=>void write('close'));
   const save=button('선택 직원 추가 휴가 바로 부여',()=>void write('save'),'btn-primary');
   const abandon=button('편집 닫기',async()=>{if(await allowReplace()){choose(null);choice.value='';}});
   const check=button('저장 결과 확인',()=>void checkWrite());check.hidden=true;
   const lower=dom('section',null,'event-leave-history'),year=dom('select',null,'form-select');
   const search=input('search','행사명·직원명 검색');search.placeholder='행사명·직원명 검색';
   for(let y=Number(ymd().slice(0,4));y>=2000;y--)year.add(opt(y,y+'년'));
   year.setAttribute('aria-label','이력 연도');year.dataset.erpQueryControl='';search.dataset.erpQueryControl='';
   let searchTimer;
   const filters=dom('div',null,'event-leave-toolbar');
   const resultBox=dom('div'),next=button('다음',()=>{offset+=25;void readHistory();}),prev=button('이전',()=>{offset=Math.max(0,offset-25);void readHistory();});
   const hStatus=dom('p');hStatus.setAttribute('role','status');
   const hRetry=button('이력 다시 조회',()=>void readHistory()); hRetry.hidden=true;
   const pager=dom('div',null,'event-leave-toolbar');
   const notice=(text,fn=null)=>{status.textContent=text;lookUp=fn;retry.hidden=!fn;};
   const current=(rev=epoch)=>active&&rev===epoch&&owner&&owner===getOwner()&&!root.frameElement?.hidden;
   function storedKey(){return 'erp-event-leave-receipt|'+owner;}
   function persist(v){writeUnknown=v;if(!owner)return;try{if(v)sessionStorage.setItem(storedKey(),v);else sessionStorage.removeItem(storedKey());}catch(_){}}
   async function rpc(action,data={},req=null,signal=null){
     const response=await root.ERPReadDeadline.run(s=>root.ERPReadDeadline.query(
       sb.rpc('erp_event_leave',{p_mode:mode,p_action:action,p_input:data,p_request:req}),s),{signal});
     if(response.error)throw response.error;
     return response.data;
   }
   function changed() {report=null;editorDirty=true;onDraft(payload());}
   function payload() {
     return chosen&&normalize({...chosen,rows:[...selected.values()].filter(r=>r.checked).map(r=>({emp_id:r.emp_id,name:r.name,dates:r.dates,days:String(r.days??'')}))});
   }
   function setLocked() {
     strip.querySelectorAll('input,button,select').forEach(n=>n.disabled=busy||!!writeUnknown||!form);
     tableBox.querySelectorAll('input,button').forEach(n=>n.disabled=busy||!!writeUnknown||n.dataset.future==='true'||(n.type==='number'&&!selected.get(n.dataset.emp)?.checked));
     dateList.querySelectorAll('button').forEach(n=>n.disabled=busy||!!writeUnknown);
     actions.querySelectorAll('button').forEach(n=>n.disabled=busy||!!writeUnknown);
     check.hidden=!writeUnknown;check.disabled=busy;
   }
   function editchange() {changed();renderChanges();}
   function renderChanges() {
     for(const cell of tableBox.querySelectorAll('[data-emp-summary]')){
       const row=selected.get(cell.dataset.empSummary);
       const prior=baseline.find(q=>q.emp_id===row.emp_id);
       const delta=Number(row.checked?row.days:0)-Number(prior?.days||0);
       cell.textContent=prior?(fmt(prior.days)+'일 → '+fmt(row.checked?Number(row.days)||0:0)+'일 · '+(delta>0?'+':'')+fmt(delta)+'일')
         : row.checked?(fmt(Number(row.days)||0)+'일'):'미선택';
       const blocked=report?.deltas?.find(d=>d.emp_id===row.emp_id&&d.delta<0&&-d.delta>d.available);
       if(blocked)cell.textContent='이미 사용됨 (잔여 '+fmt(blocked.available/blocked.day_minutes)+'일 — 회수 불가)';
     }
   }
   function render() {
     editor.hidden=!chosen;
     editorHeading.textContent=chosen?.related_doc_id?'수정결재 · '+chosen.title:chosen?.origin==='hr'?'부여 내역 수정 · '+chosen.title:'';
     title.hidden=!chosen||!!chosen.key;
     if(!title.hidden)title.value=chosen.title||'';
     dateList.replaceChildren();tableBox.replaceChildren();
     if(!chosen){setLocked();return;}
     for(const d of chosen.dates) {
       const b=button(d+' ×',()=>{chosen.dates=chosen.dates.filter(v=>v!==d);
         selected.forEach(r=>{if(r.dates.includes(d)){r.dates=r.dates.filter(v=>v!==d);r.days=r.dates.length;if(!r.dates.length)r.checked=false;}});
         changed();render();focusTo(dateList,'button');});
       b.setAttribute('aria-label',d+' 빼기');dateList.append(b);
     }
     const table=dom('table',null,'table event-leave-staff');
     const cg=dom('colgroup');for(const name of ['check','name','dates','days','state']){const c=dom('col');c.className='event-leave-col-'+name;cg.append(c);}
     table.append(cg);
     const head=table.createTHead().insertRow();
     for(const label of ['참여','직원','근무일 선택','추가 휴가(일)',baseline.length?'변경 내역':'상태']){const th=dom('th',label);th.scope='col';head.append(th);}
     const body=table.createTBody();
     for(const r of selected.values()) {
       const tr=body.insertRow();
       const flag=input('checkbox',r.name+' 참여');flag.checked=r.checked;
       const days=input('number',r.name+' 추가 휴가(일)',String(r.days||''));days.min='0.001';days.max='366';days.step='0.001';
       days.disabled=!r.checked;days.dataset.emp=r.emp_id;
       const choices=dom('div',null,'event-leave-chips');
       const chips=new Map();
       function rowState(){
         flag.checked=r.checked;days.value=String(r.days||'');days.disabled=busy||!!writeUnknown||!r.checked;
         for(const [d,b] of chips){b.setAttribute('aria-pressed',String(r.dates.includes(d)));b.firstChild.textContent=r.dates.includes(d)?'✓':' ';}
         editchange();
       }
       flag.onchange=()=>{r.checked=flag.checked;r.dates=r.checked?chosen.dates.filter(d=>d<=ymd()):[];
         r.checked=r.dates.length>0;r.days=r.dates.length;rowState();};
       days.oninput=()=>{r.days=days.value;editchange();};
       for(const d of chosen.dates){
         const item=button(null,()=>{
           if(d>ymd())return;
           r.dates=sorted(r.dates.includes(d)?r.dates.filter(v=>v!==d):[...r.dates,d]);
           r.checked=r.dates.length>0;r.days=r.dates.length;rowState();
         },'btn-outline-primary');
         item.append(dom('span',r.dates.includes(d)?'✓':' '),document.createTextNode(compact(d)));
         item.classList.add('event-leave-chip');item.setAttribute('aria-label',r.name+' '+d);
         item.dataset.future=String(d>ymd());item.setAttribute('aria-pressed',String(r.dates.includes(d)));
         chips.set(d,item);choices.append(item);
       }
       const cell=dom('span');cell.dataset.empSummary=r.emp_id;
       for(const node of [flag,dom('span',r.name),choices,days,cell])tr.insertCell().append(node);
     }
     tableBox.append(table);
     close.hidden=mode!=='hr'||!!chosen.origin;
     save.hidden=mode!=='hr';
     save.textContent=chosen.origin==='hr'?'변경 저장':'선택 직원 추가 휴가 바로 부여';
     abandon.hidden=mode!=='hr';
     setLocked();renderChanges();
   }
   function choose(row, oldRows=[], restoring=false) {
     chosen=row?{...row,dates:sorted(row.dates)}:null; baseline=oldRows;
     selected=new Map((form?.employees||[]).map(r=>[r.emp_id,{...r,dates:[],days:0,checked:false}]));
     for(const r of (row?.rows||oldRows)){
       selected.set(r.emp_id,{...selected.get(r.emp_id),...r,dates:sorted(r.dates),checked:true});
     }
     if(chosen?.related_doc_id)onRelated(chosen.related_doc_id,chosen.title);
     editorDirty=!!restoring;report=null;render();
     if(!restoring)onDraft(payload());
   }
   async function allowReplace(){
     if(busy||writeUnknown)return false;
     return !editorDirty||!!await root.CoopDialog.confirm('입력한 행사 휴가 변경을 버릴까요?',{title:'행사 변경 확인'});
   }
   async function readForm(restore=null) {
     const rev=epoch,seq=++formSeq;ctl?.abort();const signal=(ctl=new AbortController()).signal;
     notice('행사와 직원 목록을 불러오는 중입니다.');
     try{
       const data=await rpc('form',{},null,signal);
       if(!current(rev)||seq!==formSeq)return;
       form=data;choice.replaceChildren(opt('','미처리 행사 선택'),...(data.events||[]).map(e=>opt(e.key,e.title+' · '+e.dates[0])),opt('+','+ 새 행사 직접 입력'));
       if(restore){choose(restore,restore.old_rows||[],true);choice.value=restore.key||'+';}
       notice('');setLocked();
     }catch(error){if(current(rev)&&seq===formSeq&&!signal.aborted)notice(message(error),()=>void readForm(restore));}
   }
   function renderHistory() {
     resultBox.replaceChildren();hRetry.hidden=true;hStatus.textContent='';
     prev.hidden=offset===0;next.hidden=history.length<=25;
     if(!history.length){resultBox.append(dom('p','부여 이력이 없습니다.'));return;}
     const wrap=dom('div',null,'event-leave-scroll'),table=dom('table',null,'table event-leave-history-table');
     const head=table.createTHead().insertRow();
     for(const l of ['행사명','근무일','현재 부여 현황','반영 경로','상태','관리']){const th=dom('th',l);th.scope='col';head.append(th);}
     const body=table.createTBody();
     for(const b of history.slice(0,25)){
       const row=body.insertRow(), entries=(b.entries||[]).map(e=>e.name+' '+fmt(e.days)+'일');
       for(const v of [b.title,sorted(b.dates).map(compact).join(', '),entries.join(' · ')||'—',
         b.origin==='approval'?'전자결재':b.origin==='hr'?'직원 관리':'—',
         ({pending_approval:'결재 진행 중',granted:'부여 완료',no_leave:'휴가 대상 없음'})[b.state]||b.state])row.insertCell().textContent=v;
       const acts=row.insertCell();acts.className='event-leave-row-actions';
       if(b.state==='granted'&&b.origin==='approval'){
         acts.append(button('수정결재',async()=>{
           const rev=epoch;if(!await allowReplace()||!current(rev))return;
           if(mode==='hr'){navigate?.('/erp/approval.html?event_leave='+encodeURIComponent(b.key));return;}
           choose({...b,rows:b.entries},b.entries);editor.scrollIntoView({block:'nearest'});
         }));
       } else if(b.state==='granted'&&mode==='hr'){
         acts.append(button('수정',async()=>{
           const rev=epoch;if(!await allowReplace()||!current(rev))return;
           choose({...b,rows:b.entries},b.entries);editor.scrollIntoView({block:'nearest'});focusTo(editor,'input[type="date"]');
         }),button('취소',()=>void write('cancel',b)));
       } else if(b.state==='no_leave'&&mode==='hr')acts.append(button('종결 취소(원복)',()=>void write('reopen',b)));
     }
     wrap.append(table);resultBox.append(wrap);
   }
   async function readHistory() {
     const rev=epoch,seq=++historySeq;hctl?.abort();const signal=(hctl=new AbortController()).signal;
     resultBox.replaceChildren();hStatus.textContent='부여 이력을 불러오는 중입니다.';hRetry.hidden=true;prev.hidden=true;next.hidden=true;
     try {const records=await rpc('history',{year:year.value,search:search.value,offset},null,signal);
       if(!current(rev)||seq!==historySeq)return;
       history=records;renderHistory();
     }catch(error){if(current(rev)&&seq===historySeq&&!signal.aborted){hStatus.textContent=message(error);hRetry.hidden=false;}}
   }
   function validate(p,allowEmpty=false){
     if(!p||!p.dates.length||(!p.key&&!p.title.trim()))throw Error(!p?.title?'EVENT_LEAVE_TITLE_REQUIRED':'EVENT_LEAVE_DATES_INVALID');
     if(!allowEmpty&&!p.rows.length&&!baseline.length)throw Error('추가 휴가를 부여할 직원을 선택해 주세요.');
     for(const r of p.rows) if(!r.dates.length||!/^\d{1,3}(\.\d{1,3})?$/.test(r.days)||!(Number(r.days)>0&&Number(r.days)<=366))
       throw Error('직원별 근무일과 추가 휴가 일수를 확인해 주세요.');
     return p;
   }
   async function preview() {
     if(!chosen&& !editorDirty)return null;
     const p=validate(payload()),stamp=JSON.stringify(p),rev=epoch;
     let result;
     try{result=await rpc('preview',p);}catch(error){throw Error(message(error));}
     if(!current(rev)||JSON.stringify(payload())!==stamp)throw Error('작성 내용이 바뀌었습니다. 다시 확인해 주세요.');
     report=result;
     renderChanges();
     if(report.blocked)throw Error('이미 사용됨: 회수 가능한 잔여 일수를 확인해 주세요.');
     return report;
   }
   async function finishWrite(result,announce) {
     if(result.state!=='saved')return;
     persist(null);editorDirty=false;choose(null);
     root.ErpWorkspaceResume?.checkpoint?.(host);
     await Promise.all([readForm(),readHistory()]);
     if(current()&&!lookUp)notice(announce||'행사 추가 휴가 변경을 반영했습니다.');
   }
   async function checkWrite() {
     if(!writeUnknown||busy)return;
     const rev=epoch,key=writeUnknown;busy=true;setLocked();
     try{const r=await rpc('status',{},key);
       if(!current(rev))return;
       if(r.state==='saved')await finishWrite(r);
       else if(r.state==='processing')notice('처리 중입니다. 잠시 뒤 저장 결과를 다시 확인해 주세요.');
       else {persist(null);notice('반영된 요청이 없습니다. 최신 행사 상태를 다시 확인해 주세요.',()=>void Promise.all([readForm(),readHistory()]));}
     }catch(error){if(current(rev))notice('저장 결과를 확인하지 못했습니다. 다시 저장하지 말고 결과를 다시 확인해 주세요.');}
     finally{busy=false;if(current(rev))setLocked();}
   }
   async function write(action,record=null) {
     if(mode!=='hr'||busy||writeUnknown||!current())return;
     const rev=epoch;
     busy=true;setLocked();
     let p,key='',sent=false;
     try{
       p=record?{...record,rows:[]}:validate(payload(),action==='close');
       if(action==='close')p={...p,rows:[]};
       const acknowledge={close:'이 행사를 휴가 대상 없음으로 종결할까요?',cancel:'이 행사에서 부여한 추가 휴가를 회수할까요?',reopen:'이 행사를 미처리로 되돌릴까요?'}[action];
       if(acknowledge&&!await root.CoopDialog.confirm(acknowledge,{title:'행사 추가 휴가'}))return;
       if(!current(rev))return;
       if(action==='save'||action==='cancel'){
         const checkResult=await rpc('preview',p);
         if(!current(rev))return;
         if(checkResult.blocked){report=checkResult;renderChanges();const b=report.deltas.find(d=>d.delta<0&&-d.delta>d.available);
           notice(b.emp_name+' · 이미 사용됨 (잔여 '+fmt(b.available/b.day_minutes)+'일 — 회수 불가)');return;}
       }
       key=crypto.randomUUID();persist(key);sent=true;
       notice('변경을 반영하는 중입니다.');
       const result=await rpc(action,p,key);
       if(!current(rev))return;
       await finishWrite(result);
     } catch(error) {
       if(!current(rev))return;
       const known=typeof error?.code==='string'&&/^(PT\d{3}|22\d{3}|42501|23514)$/.test(error.code);
       if(sent&&!known){notice('응답을 받지 못했습니다. 다시 저장하지 말고 저장 결과를 확인해 주세요.');return;}
       if(sent)persist(null);
       const specific=!error?.code&&!sent&&!String(error?.message).startsWith('EVENT_LEAVE_')?error.message:'';
       notice(specific||message(error),error?.message?.includes('EVENT_LEAVE_CHANGED')?()=>void Promise.all([readForm(),readHistory()]):null);
     }finally{busy=false;if(current(rev))setLocked();}
   }
   choice.onchange=async()=>{
     const value=choice.value,rev=epoch,before=chosen?.key||(chosen?'+':'');
     if(!await allowReplace()||!current(rev)){choice.value=before;return;}
     const selectedEvent=form?.events?.find(e=>e.key===value);
     choose(selectedEvent|| (value==='+'?{key:'',title:'',dates:[],revision:0}:null));if(value==='+')title.focus();
   };
   year.onchange=()=>{offset=0;void readHistory();};
   search.oninput=()=>{offset=0;++historySeq;hctl?.abort();resultBox.replaceChildren();hStatus.textContent='부여 이력을 불러오는 중입니다.';clearTimeout(searchTimer);searchTimer=setTimeout(()=>void readHistory(),250);};
   strip.append(choice,title,date,add);actions.append(close,save,abandon,check);
   editor.append(editorHeading,dateList,tableBox);filters.append(year,search);
   pager.append(prev,next);lower.append(dom('h4','행사별 추가 휴가 부여 이력'),filters,hStatus,hRetry,resultBox,pager);
   host.replaceChildren(heading,status,retry,strip,editor,actions,lower);render();prev.hidden=next.hidden=true;
   async function show(restore=null) {
     const nextOwner=getOwner();if(!nextOwner)return;
     if(owner===nextOwner&&chosen&&!restore)restore={...chosen,rows:payload().rows,old_rows:baseline};
     if(owner&&owner!==nextOwner){chosen=null;form=null;baseline=[];selected.clear();}
     owner=nextOwner;
     if(active&&draftLoaded&&!restore)return;
     active=true;const rev=++epoch;
     try{writeUnknown=mode==='hr'?sessionStorage.getItem(storedKey()):null;}catch(_){}
     draftLoaded=true;
     await readForm(restore);if(!current(rev))return;
     if(restore?.related_doc_id&&!(restore.old_rows||[]).length){
       try{const [item]=await rpc('get',{key:restore.key});if(current(rev)&&item?.related_doc_id===restore.related_doc_id&&chosen?.key===restore.key){baseline=item.entries||[];renderChanges();}}
       catch(_){/* Server preview verifies the current version again. */}
     }
     void readHistory();
     if(loadInitial&&!restore) {
       const key=loadInitial;loadInitial=null;
       try{
         const [item]=await rpc('get',{key});
         if(!current(rev)||chosen)return;
         if(item?.state!=='granted'||item.origin!=='approval'||!item.related_doc_id)throw Error('EVENT_LEAVE_CHANGED');
         choose({...item,rows:item.entries},item.entries);
       }catch(error){if(current(rev))notice(message(error),()=>{loadInitial=key;draftLoaded=false;void show();});}
     }
     if(writeUnknown&&current(rev)){notice('이전 요청의 저장 결과를 먼저 확인해 주세요.');setLocked();}
   }
   function hide(clear=false) {
     active=false;++epoch;ctl?.abort();hctl?.abort();clearTimeout(searchTimer);draftLoaded=false;
     if(clear){owner='';form=null;chosen=null;editorDirty=false;baseline=[];selected.clear();writeUnknown=null;host.replaceChildren();}
   }
   return Object.freeze({show,hide,payload,preview,isDirty:()=>editorDirty});
 }
 root.ERPEventLeave=Object.freeze({version,mount,normalize,snapshotNode,message});
})(window);
