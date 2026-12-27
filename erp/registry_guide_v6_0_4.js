/* 변경등기 v6: 한 번 설정하고 현재 단계만 연다. */
(function (root) {
 'use strict';
 const TYPES=['capital','officers','chair','office','purpose','name'];
 const GROUPS=['인터넷등기소 (전자표준양식)','위택스 (등록면허세 · 납부확인서)','등기소 방문 마무리'];
 const STAGES=['진입·법인조회·등기사유','등기할 사항 입력','등록면허세 입력','신청수수료 납부','신청인·첨부서면·출력','위택스 신고·납부','납부확인서 발급','최종 지참 서류'];
 const TITLE=['인터넷등기소 진입 · 법인 조회 · 등기의 사유','등기할 사항 입력','등록면허세 납입금액 입력','등기신청수수료 전자납부 → 영수필확인서 출력 → 등록','신청인 · 대리인 · 첨부서면 · 알림 · 출력','위택스 등록면허세(등록분) 신고 · 납부','지방세 납부확인서 (등기소 제출용 바코드) 발급','등기소 방문 제출 최종 체크리스트'];
 const KIND=[['resignation','사임'],['appointment','취임'],['renewal','중임'],['retirement','퇴임(임기만료)']];
 const PROXY=[['employee','조합 직원 대리 제출 (신청인 + 대리인 일반인)'],['chair','이사장 직접 제출 (신청인만 입력)']];
 const ENTRY={capital:'출자에관한사항 입력',officers:'임원사항 입력',chair:'이사장 입력',office:'주사무소 입력',purpose:'목적 입력',name:'명칭 입력',batch:'선택 항목 입력'};
 const ENTRY_SHOTS={
  capital:['click-06-capital-items.jpg','click-07-capital-change-empty.jpg'],
  officers:['extra-13-officer-add.jpg','extra-16-representative-address.jpg'],
  chair:['extra-13-officer-add.jpg','extra-16-representative-address.jpg'],
  office:['final-01-name-address.jpg','final-02-address-search.jpg'],
  purpose:['final-03-purpose-add.jpg','final-04-purpose-change.jpg'],
  name:['final-01-name-address.jpg'],
 };
 const won=n=>n==null?'':n.toLocaleString('ko-KR')+'원';
 const dateText=s=>s.split('-').map(Number).reduce((out,x,i)=>out+(i?' ':'')+x+['년','월','일'][i],'');
 const particle=name=>{const c=name.trim().charCodeAt(name.trim().length-1);return c>=0xac00&&c<=0xd7a3&&(c-0xac00)%28!==0?'이':'가';};
 const qualified=(o)=>root.CoopRegistryModel.registeredOfficer(o)&&typeof o.name==='string'&&!!o.name.trim();
 const resignable=o=>qualified(o)&&['active','resignation_pending'].includes(o.status);
 const date=s=>root.CoopRegistryModel.date(s);
 const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
 const dueIn=year=>/^\d{4}$/.test(year)?Number(year)+1:0;
 function successors(rows,st){
  if(!date(st.date))return [];
  const departing=new Set(rows.filter(o=>st.selected.has(String(o.id))&&o.member_id).map(o=>o.member_id));
  return rows.filter(o=>qualified(o)&&!o.isContinuingDirector&&!departing.has(o.member_id)&&!st.selected.has(o.previousExternalId)&&!st.selected.has(String(o.id))&&o.term_start_date===st.date);
 }
 const causeFor=(type,state,value)=>{
  if(type==='capital')return root.CoopRegistryCapitalGuide.cause(value?.capital);
  if(type==='officers'&&state.kind==='resignation'){
   const chosen=(value?.officials||[]).filter(r=>resignable(r)&&state.selected.has(String(r.id)));
   if(!chosen.length||chosen.length!==state.selected.size)return {text:'',need:'위에서 사임 임원을 선택하면 복사할 [등기의 사유] 문장이 자동으로 만들어집니다.'};
   if(!date(state.date))return {text:'',need:'사임서의 효력일을 입력하세요.'};
   const names=chosen.map(r=>r.role+' '+r.name).join(', '),head=dateText(state.date)+' '+names+particle(chosen.at(-1).name);
   if(!state.follow)return {text:head+' 사임하였으므로 다음 사항의 등기를 구함',need:''};
   const next=successors(value.officials||[],state).find(r=>String(r.id)===state.successor);
   if(!next)return {text:'',need:'같은 날 취임한 후임 임원 이력을 선택하세요.'};
   return {text:head+' 사임하고, 같은 날 '+next.role+' '+next.name+particle(next.name)+' 취임하였으므로 다음 사항의 등기를 구함',need:''};
  }
  if(type==='officers'||type==='chair'){
   const history=root.CoopRegistryGuideInputs.officialFields(state.kind,state.history,value?.officials||[],root.CoopRegistryModel);
   if(!history)return {text:'',need:'ERP 처리 이력을 선택하세요.'};
   if(!date(state.date))return {text:'',need:'등기할 변경의 실제 효력일을 입력하세요.'};
   return {text:dateText(state.date)+' '+history.role+' '+history.name+particle(history.name)+' '+history.kind+'하였으므로 다음 사항의 등기를 구함',need:''};
  }
  if(!date(state.date))return {text:'',need:'등기할 변경의 실제 효력일을 입력하세요.'};
  return {text:dateText(state.date)+' '+{office:'주사무소를 이전',name:'명칭을 변경',purpose:'목적을 변경'}[type]+'하였으므로 다음 사항의 등기를 구함',need:''};
 };

 function mount({client,authorize,context,types,origin,publicKey,host,onAccessLost}){
  const doc=document,$=id=>doc.getElementById(id),guide=$('registryGuide'),body=$('rgStageBody'),grid=$('rgSetupGrid');
  const {shots,route,path}=root.CoopRegistryGuideCatalog;
  const subject=context().key;
  const typed=new Map(TYPES.map(type=>[type,{year:String(Number(today().slice(0,4))-1),before:'',treatment:'',date:'',kind:type==='chair'?'appointment':'resignation',history:'',selected:new Set(),follow:false,successor:''}]));
  const values=new Map(),positions=new Map(),pending=new Map(),copyPending=new Set();
  const navButtons=[],topicButtons=[];
  const requested=new URLSearchParams(root.location?.search||'').get('topic');
  let topic=['name','purpose'].includes(requested)?requested:'capital',step=0,mode='employee',selected=['capital','officers'],profile=null,corpNumber='',resumeEpoch=0,loadEpoch=0,shotEpoch=0;
  let loadError='',loading=false,loadingController=null,galleryController=null,observer=null,queued=new Set(),requesting=false,shotNodes=new Map(),urls=new Map(),zoom=null,zoomSource=null;
  const visible=()=>!doc.hidden&&(!root.frameElement||!root.frameElement.hidden);
  const live=()=>visible()&&context().authorized&&context().key===subject;
  const list=()=>topic==='batch'?selected:[topic];
  const state=()=>typed.get(topic);
  const resignation=()=>topic==='officers'&&state().kind==='resignation';
  const proxy=()=>mode==='employee';
  const input=()=>root.CoopRegistryGuideInputs;
  const legal=()=>root.CoopRules.policy(context().formalName).kind;
  const k=()=>topic==='batch'?'batch:'+selected.join(','):topic;
  const el=(tag,text='',className='')=>{
   const n=doc.createElement(tag);if(text)n.textContent=text;if(className)n.className=className;return n;
  };
  const button=(text,handle,className='')=>{const b=el('button',text,className);b.type='button';b.addEventListener('click',handle);return b;};
  const select=(id,choices,value,change)=>{
   const n=el('select');n.id=id;for(const[v,l]of choices)n.add(new Option(l,v));n.value=value;
   n.addEventListener('change',()=>{if(live())change(n.value);});return n;
  };
  const field=(name,id,n)=>{
   const l=el('label','', 'rg6-field');l.htmlFor=id;l.append(el('span',name),n);return l;
  };
  const typing=(id,type,val,change)=>{
   const n=el('input');n.type=type;n.id=id;n.value=val;n.autocomplete='off';
   n.addEventListener('input',()=>{if(live())change(n);});return n;
  };
  const block=(label)=>{const n=el('div','','rg6-field');n.append(el('span',label,'rg6-label'));return n;};
  const checkbox=(label,checked,change)=>{
   const l=el('label','','rg6-check'),n=el('input');n.type='checkbox';n.checked=checked;l.append(n,doc.createTextNode(label));
   n.addEventListener('change',()=>{if(live())change(n.checked);});return l;
  };
  const valueBox=(label,v,key)=>{const n=block(label),out=el('output',v);out.dataset.rg6Setup=key;n.append(out);return n;};
  function computedCause(){
   if(topic!=='batch')return causeFor(topic,state(),values.get(topic));
   if(selected.length<2)return {text:'',need:'함께 변경할 항목을 2개 이상 선택하세요.'};
   const lines=selected.map(t=>[t,causeFor(t,typed.get(t),values.get(t))]);
   const missing=lines.find(([,r])=>!r.text);
   return missing?{text:'',need:types[missing[0]].label+' · '+missing[1].need}:{text:lines.map(([,r])=>r.text).join('\n'),need:''};
  }
  function amounts(){
   const st=state(),day=today(),validYear=topic!=='capital'||dueIn(st.year)===Number(day.slice(0,4));
   const topicArg=topic==='batch'?'officers':topic;
   return input().payment({topic:topicArg,date:validYear?day:'',entity:legal()==='ordinary'?'ordinary':'other',
    scope:topic==='office'||topic==='batch'||(resignation()&&st.follow)?'other':'single',
    treatment:st?.treatment,before:st?.before,capital:values.get(topic)?.capital,authorized:live()});
  }
  const regularFees=()=>amounts().fee===5000;
  const regularResign=()=>resignation()&&amounts().registration===40200;
  function copy(value,b){
   if(!live()||!value||b.disabled||copyPending.has(b))return;
   const ticket=resumeEpoch,old=b.textContent;copyPending.add(b);b.disabled=true;
   void (async()=>{
    try{await navigator.clipboard.writeText(value);if(live()&&ticket===resumeEpoch&&b.isConnected){b.textContent='복사됨 ✓';$('rgCopyStatus').textContent='복사했습니다.';}}
    catch {if(live()&&ticket===resumeEpoch)$('rgCopyStatus').textContent='복사하지 못했습니다. 표시된 값을 선택해 복사해 주세요.';}
    finally {copyPending.delete(b);if(live()&&ticket===resumeEpoch&&b.isConnected){b.disabled=false;if(b.id==='rgCauseCopy')renderCause();}setTimeout(()=>{if(b.isConnected&&b.textContent==='복사됨 ✓')b.textContent=old;},1200);}
   })();
  }
  function renderCause(){
   const c=computedCause(),out=$('rgCauseOutput');
   out.textContent=live()?c.text||c.need:'';
   $('rgCauseCopy').disabled=!live()||!c.text||copyPending.has($('rgCauseCopy'));
   for(const n of guide.querySelectorAll('[data-rg6-value=cause]'))n.textContent=live()?c.text:'';
   for(const n of guide.querySelectorAll('[data-rg6-value=capital]'))n.textContent=live()?capitalText():'';
  }
  function capitalText(){
   const c=values.get('capital')?.capital;
   return c&&c.provisional===false&&c.shares!==null?'출자총좌수 '+c.shares.toLocaleString('ko-KR')+'좌\n납입출자금 총액 '+won(c.total):'';
  }
  function realOfficers(t){return (values.get(t)?.officials||[]).filter(resignable);}
  function renderOfficerFields(t,container){
   const st=typed.get(t),officers=values.get(t)?.officials||[];
   if(t==='officers'&&st.kind==='resignation'){
    const chips=el('div','','rg6-chips');
    realOfficers(t).forEach(o=>{
     chips.append(checkbox(o.role+' '+o.name,st.selected.has(String(o.id)),checked=>{
      if(checked)st.selected.add(String(o.id));else st.selected.delete(String(o.id));
      refreshFollowing(t);updateDynamic();if(step===7)renderStep();
     }));
    });
    if(!chips.children.length)chips.append(el('span',loading?'등기 임원 확인 중':'선택할 등기 임원을 확인해 주세요.'));
    container.append(chips);
   } else {
    const kind=st.kind;
    const choices=root.CoopRegistryModel.officialOptions(kind,officers).filter(qualified).map(o=>[String(o.id),o.role+' '+o.name+' · '+o.term_start_date]);
    const n=select(t==='officers'?'rgInputOfficer':'rgInputChair',[['','ERP 처리 이력 선택'],...choices],st.history,v=>{st.history=v;updateDynamic();if(step===7)renderStep();});
    container.append(n);n.disabled=loading||!choices.length;
   }
  }
  function refreshFollowing(t){
   const container=$('rgFollowOfficer');
   if(!container||t!=='officers')return;
   const st=typed.get(t);container.hidden=!st.follow;
   if(!st.follow){container.replaceChildren();return;}
   const entries=successors(values.get(t)?.officials||[],st);
   if(!loading&&values.has(t)&&!entries.some(o=>String(o.id)===st.successor))st.successor='';
   const n=select('rgSuccessor',[['','같은 날 취임한 후임 임원 선택'],...entries.map(o=>[String(o.id),o.role+' '+o.name])],st.successor,v=>{st.successor=v;updateDynamic();if(step===7)renderStep();});
   container.replaceChildren(n);n.disabled=!entries.length;
  }
  function detailsFor(t,[left,middle,right]){
   const st=typed.get(t), v=values.get(t);
   if(t==='capital'){
    const year=typing('rgInputYear','number',st.year,n=>{st.year=n.value;void refresh(true);});
    year.min='1901';year.max='9998';
    left.append(field('출자금 기준연도',year.id,year));
    const prior=typing('rgPayBefore','text',st.before,n=>{st.before=n.validity.valid?root.ERPNumberInput.raw(n.value):'';renderAmounts();});
    prior.inputMode='numeric';prior.setAttribute('data-number-group','won');
    // The shared formatter reports a rejected paste without emitting an input event.
    prior.addEventListener('invalid',()=>{if(live()&&prior.isConnected){st.before='';renderAmounts();}});
    middle.append(field('직전 등기부의 납입출자금 총액(원)',prior.id,prior));
   } else if (t==='officers'||t==='chair'){
    const inputKind=select(t==='chair'?'rgInputChairKind':'rgInputKind',KIND,st.kind,v=>{st.kind=v;st.history='';renderSetup();renderStep();(t==='chair'?$('rgInputChairKind'):$('rgInputKind'))?.focus({preventScroll:true});});
    left.append(field('변경 구분',inputKind.id,inputKind));
    const people=block(t==='officers'&&st.kind==='resignation'?'사임 임원 선택 (복수 선택 가능 · 직접 체크)':'ERP 처리 이력');
    people.dataset.rgOfficials=t;renderOfficerFields(t,people);middle.append(people);
   } else {
    const vtext=t==='office'?(profile?.address||''):t==='purpose'?(v?.purpose||''):(profile?.name||'');
    left.append(valueBox(t==='office'?'현재 ERP 주사무소':t==='purpose'?'현재 정관의 목적':'ERP 현재 조합명',vtext,t));
   }
   if(t!=='capital'){
    const n=typing('rgDate-'+t,'date',st.date,i=>{st.date=i.value;refreshFollowing(t);updateDynamic();if(step===7)renderStep();});
    (['officers','chair'].includes(t)?right:middle).append(field(t==='officers'&&st.kind==='resignation'?'사임일 (사임서 효력일)':'변경 효력일',n.id,n));
   }
   if(t==='officers'&&st.kind==='resignation'){
    const follow=block('후임 임원');
    follow.append(checkbox('후임 임원 취임도 같이 등기',st.follow,checked=>{st.follow=checked;if(!checked)st.successor='';refreshFollowing(t);renderCause();renderStep();}));
    const host=el('div');host.id='rgFollowOfficer';follow.append(host);right.append(follow);
   }
  }
  function renderSetup(){
   grid.replaceChildren();
   const cols=Array.from({length:3},()=>el('div','','rg6-setup-col'));
   grid.append(...cols);
   if(topic==='batch'){
    for(const t of selected){
     const group=block(types[t].label),cells=Array.from({length:3},()=>el('div','','rg6-setup-col'));
     detailsFor(t,cells);group.append(...cells.filter(n=>n.children.length));cols[selected.indexOf(t)%3].append(group);
    }
   }else detailsFor(topic,cols);
   const submit=select('rgChecklistProxy',PROXY,mode,v=>{mode=v;renderStep();});
   cols[2].append(field('등기소 제출 방식',submit.id,submit));
   if(topic!=='batch'&&topic!=='office'){
    const st=state();
    const treatment=select('rgPayTreatment',[['','미확인'],['standard','일반세율 · 중과·감면 없음'],...(topic==='capital'?[['triple','3배 중과']]:[]),['other','감면·특례']],st.treatment,v=>{st.treatment=v;renderStep();});
    cols[topic==='capital'?1:2].append(field('세율 적용',treatment.id,treatment));
   }
   refreshFollowing('officers');
   root.ERPNumberInput?.refresh(grid);
   $('rgDeadline').textContent=topic==='batch'?'항목별 법정 기한 확인':topic==='capital'?'법정 기한: 회계연도 종료 후 3개월 이내':'법정 기한: 변경일로부터 3주(21일) 이내';
   for(const b of topicButtons)b.setAttribute('aria-pressed',String(b.dataset.topic===topic));
   $('rgBatchChoices').hidden=topic!=='batch';
   renderCause();
  }
  function updateResolvedSetup(){
   if(grid.contains(doc.activeElement)){
    const a=doc.activeElement;
    const id=a.id, range=('selectionStart' in a&&a.selectionStart!==null)?[a.selectionStart,a.selectionEnd]:null;
    // Do not replace edited/focused controls on a slow reply. Update only the
    // read-only and choice regions, while the rest of the setup stays in place.
    if(id?.startsWith('rgDate-')||id==='rgInputYear'||id==='rgPayBefore'){
     if(!loading&&topic==='capital')$('rgPayTreatment').value=state().treatment;
     for(const group of grid.querySelectorAll('[data-rg-officials]')){
      group.replaceChildren(group.firstElementChild);renderOfficerFields(group.dataset.rgOfficials,group);
     }
     refreshFollowing('officers');renderCause();return;
    }
    renderSetup();
    const n=id&&$(id);if(n&&!n.disabled){n.focus({preventScroll:true});if(range)n.setSelectionRange(...range);}return;
   }
   renderSetup();
  }
  function renderAmounts(){
   if(![2,3,5,6,7].includes(step))return;
   const v=amounts();
   for(const n of body.querySelectorAll('[data-rg6-amount]')) n.textContent=won(v[n.dataset.rg6Amount]);
   const needs=body.querySelector('[data-rg6-needs]');
   if(needs)needs.textContent=topic==='batch'?'일괄 신청의 세금·수수료는 이번 신청의 납부서에서 확인하세요.':v.needs[0]||'';
   const formula=body.querySelector('[data-rg6-formula]');
   if(formula)formula.textContent=v.formula.join(' · ');
  }
  function yearIssue(){
   if(!typed.has('capital')||!list().includes('capital'))return '';
   const year=typed.get('capital').year;
   if(!dueIn(year)||Number(year)<1901||Number(year)>9998)return '기준연도를 확인해 주세요.';
   return Number(year)>Number(today().slice(0,4))?'아직 시작되지 않은 연도의 출자금을 확정하지 않습니다.':'';
  }
  function updateStatus(){
   const issue=yearIssue();
   $('rgInputStatus').textContent=issue||(loading?'현재 조합의 ERP 값을 확인하고 있습니다.':loadError);
   $('rgInputLoad').hidden=!!issue||!loadError||loading;
  }
  async function refresh(editingYear=false){
   if(!live())return;
   loadEpoch++;
   const epoch=loadEpoch;
   loadingController?.abort();
   if((editingYear||topic==='capital')&&yearIssue()){
    loadingController=null;loading=false;loadError='';values.delete('capital');
    updateStatus();updateDynamic();if(step===7)renderStep();return;
   }
   const controller=new AbortController();loadingController=controller;
   const signal=controller.signal,key=k();
   const current=()=>live()&&loadEpoch===epoch&&k()===key&&!signal.aborted;
   values.clear();profile=null;corpNumber='';loading=true;loadError='';updateStatus();updateResolvedSetup();updateDynamic();
   const check=authorize();
   const valid=()=>{if(!current())throw Error('조회가 취소되었습니다.');};
   const keys=list().length?list():['name'];
   const shared={};
   const run=keys.map(async t=>{
    const st=typed.get(t);
    const work=await input().load(client,{shared,coop:context().coop,topic:t,year:Number(st.year),signal,current,verify:()=>check,model:root.CoopRegistryModel,
     onProfile:p=>{if(current()){profile=p;updateDynamic();}}});
    valid();
    if(t==='capital'&&st.treatment==='')st.treatment=input().taxAssessment({address:work.address,entity:legal(),topic:t}).treatment;
    if(work.officials){
     const active=new Set(work.officials.filter(resignable).map(o=>String(o.id)));
     for(const id of st.selected)if(!active.has(id))st.selected.delete(id);
     if(st.history&&root.CoopRegistryModel.officialChange(st.kind,st.history,work.officials).error)st.history='';
    }
    values.set(t,work);
   });
   // A stage change does not reload the ledger or rebuild the nav; while the
   // first setup values are loading these two independent reads share the gate.
   const identity=(async()=>{
    await check;valid();
    const r=await client.rpc('member_city_corporate_identity').abortSignal(signal);valid();
    if(r.error||!r.data||r.data.coop_id!==context().coop)throw Error('법인등록번호를 확인하지 못했습니다.');
    const number=String(r.data.corporate_registration_number||'').trim();
    corpNumber=/^\d{13}$/.test(number)?number.slice(0,6)+'-'+number.slice(6):'';
   })();
   let timer;
   try{
    const readings=await Promise.race([Promise.allSettled([...run,identity]),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('ERP 값 확인이 지연되고 있습니다. 다시 확인해 주세요.')),15000);})]);
    if(!current())return;
    loadError=readings.find(result=>result.status==='rejected')?.reason?.message||'';
   }catch(e){if(current()){loadError=e.message||'ERP 값을 확인하지 못했습니다.';controller.abort();}}
   finally{
    clearTimeout(timer);
    if(loadEpoch===epoch&&live()&&k()===key){loading=false;updateStatus();updateResolvedSetup();if(step===7)renderStep();else updateDynamic();}
   }
  }
  function changeTopic(t){
   if(!live()||topic===t)return;
   positions.set(k(),step);topic=t;step=positions.get(k())||0;
   renderSetup();renderStep();void refresh();
  }
  function changeStage(next){
   if(!live()||next===step||next<0||next>7)return;
   step=next;renderStep();
   const heading=$('rgFlowTitle');
   if(heading.getBoundingClientRect().top<65||heading.getBoundingClientRect().top>innerHeight*0.68){
    heading.scrollIntoView({block:'start',behavior:root.matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});
   }
  }
  function caption(n,title,key){n.dataset.rg6Caption=key;n.textContent=title;}
  function copyCards(rows){
   const host=el('div','','rg6-copy-grid');
   for(const[label,value,key]of rows){
    const card=el('div','','rg6-copy'),info=el('div'),out=el('output'),b=button('복사',()=>copy(out.dataset.copyValue||out.textContent,b));
    b.setAttribute('aria-label',label+' 복사');info.append(el('b',label),out);card.append(info,b);host.append(card);
    if(key)out.dataset.rg6Copy=key;
    out.textContent=value||'';b.disabled=!value;
   }
   body.append(host);
   return host;
  }
  function texts(lines){const n=el('ol','','rg6-guide');for(const s of lines)n.append(el('li',s));body.append(n);return n;}
  function note(text){body.append(el('p',text,'rg6-note'));}
  function special(id){
   if(id==='init06'){
    if(topic==='capital')return 'click-04-capital.jpg';
    if(topic==='batch')return 'extra-04-batch-type.jpg';
    if(topic==='office')return 'officeTypes';
    if(topic==='name'||topic==='purpose')return 'extra-03-special-types.jpg';
   }
   return id;
  }
  function metaFor(id,forType=topic){
   const meta=id==='extra-03-special-types.jpg'?{...shots.init06,title:'1-6. '+types[forType].category+' 선택',boxes:[]}:id==='officeTypes'?{...shots.init05,title:'1-6. 주사무소이전(관할내·관할외) 유형 선택',boxes:[]}:shots[id];
   if(!meta)return null;
   if(meta.boxes.length)return meta;
   const boxes=root.CoopRegistryGuideClicks.selected(meta.file,forType).map(([label,x,y,w,h])=>({
    l:x/meta.width*100,t:y/meta.height*100,w:w/meta.width*100,h:h/meta.height*100,label,
    ...(id==='click-07-capital-change-empty.jpg'&&label.startsWith('내용')?{slot:'capital'}:{}),
   })).filter(b=>b.l+b.w<100.1&&b.t+b.h<100.1);
   return {...meta,title:meta.title||({
    'click-04-capital.jpg':'1-6. 출자/자산사항의 변경',
    'click-06-capital-items.jpg':'기타사항 · 출자에관한사항의 변경',
    'click-07-capital-change-empty.jpg':'변경 후 출자총좌수 · 납입출자금 총액 입력',
    'extra-04-batch-type.jpg':'여러 등기사항의 일괄 변경',
    'extra-01-basic-type.jpg':'전자표준양식 · 선택한 등기유형 확인',
    'extra-07-item-selection.jpg':'일괄 변경할 등기할 사항 선택',
    'extra-13-officer-add.jpg':'임원 입력 · 원인과 원인일자',
    'extra-16-representative-address.jpg':'대표권 있음 선택 시 대표자 주소',
    'final-01-name-address.jpg':'명칭 · 주사무소 변경 입력',
    'final-02-address-search.jpg':'종전·새 주소 확인 후 주소 검색',
    'final-03-purpose-add.jpg':'목적 추가',
    'final-04-purpose-change.jpg':'등록된 목적 변경',
    'final-05-tax.jpg':'등록면허세 입력',
    'extra-21-fee-electronic.jpg':'전자납부정보 등록',
    'final-07-attachments.jpg':'신청인 · 첨부서면 · 알림',
    'final-08-attachment-picker.jpg':'첨부서면 찾기',
    'extra-26-notification.jpg':'알림 대상자 확인',
    'extra-28-attachments-bottom.jpg':'납부확인서 · 위임장 확인',
   })[id]||'입력 화면',boxes};
  }
  function makePicture(meta,src){
   const map=el('span','','rg6-stage-image');
   map.style.aspectRatio=meta.width+' / '+meta.height;
   const img=el('img');img.loading='lazy';img.decoding='async';img.alt=meta.title;img.width=meta.width;img.height=meta.height;
   if(src)img.src=src;
   map.append(img);
   meta.boxes.forEach((b,i)=>{
    const n=el('span','','rg6-callout'+(b.green?' green':'')+(b.pos?' '+b.pos:'')+(b.slot?' rg6-fill':''));
    n.setAttribute('aria-hidden','true');n.style.left=b.l+'%';n.style.top=b.t+'%';n.style.width=b.w+'%';n.style.height=b.h+'%';
    n.append(el('span',String(i+1),'rg6-pin'));
    if(b.slot){const output=el('span',b.slot==='cause'?computedCause().text:capitalText(),'rg6-image-value');output.dataset.rg6Value=b.slot;n.append(output);}
    map.append(n);
   });
   return {map,img};
  }
  const publicPath='/erp/assets/registry-guide/';
  function gallery(ids,{single=false,type=topic}={}){
   const gal=el('div','','rg6-gal');
   if(single)gal.dataset.single='';
   for(const id of ids){
    const meta=metaFor(id,type);if(!meta)continue;
    const figure=el('figure','','rg6-shot');figure.dataset.shot=id;
    const figcap=el('figcaption',meta.title);
    if(id==='init07')caption(figcap,meta.title,'corporation');
    const key=path+meta.file;
    const src=meta.private?urls.get(key):publicPath+meta.file;
    const {map,img}=makePicture(meta,src);
    const enlarge=button('',()=>openZoom(enlarge,meta,img),'rg6-zoom');
    enlarge.setAttribute('aria-label',meta.title+' 확대');
    enlarge.append(map);if(meta.private&&!src)enlarge.disabled=true;
    figure.append(figcap,enlarge);
    if(meta.boxes.length){const ol=el('ul');for(const b of meta.boxes)ol.append(el('li',b.label.replace(/^[①②③④⑤]\s*/,'')));figure.append(ol);}
    if(meta.note)figure.append(el('p',meta.note));
    if(meta.private&&!src){
     const fail=el('div','','rg6-shot-fail');fail.hidden=true;
     fail.append(el('span','캡처를 불러오지 못했습니다.'),button('다시 시도',()=>{fail.hidden=true;enqueue(key);}));
     figure.append(fail);
     if(!shotNodes.has(key))shotNodes.set(key,[]);
     shotNodes.get(key).push({img,figure,enlarge,fail});
     if(observer){figure.dataset.privateKey=key;observer.observe(figure);}else enqueue(key);
    }
    gal.append(figure);
   }
   if(gal.children.length)body.append(gal);
  }
  function stopGallery(){
   shotEpoch++;observer?.disconnect();observer=null;galleryController?.abort();galleryController=null;
   queued=new Set();requesting=false;shotNodes.clear();
   for(const url of urls.values())URL.revokeObjectURL(url);urls.clear();
  }
  function enqueue(key){
   if(!live()||urls.has(key)||!shotNodes.has(key))return;
   queued.add(key);if(!requesting)queueMicrotask(pumpImages);
  }
  async function pumpImages(){
   if(!live()||requesting||!queued.size)return;
   const files=[...queued].slice(0,12);for(const k of files)queued.delete(k);
   const t=shotEpoch,controller=new AbortController();galleryController=controller;requesting=true;
   const current=()=>t===shotEpoch&&live()&&!controller.signal.aborted;
   try {
    const session=await client.auth.getSession();
    if(!current())return;
    const key=session.data?.session;
    if(session.error||!key?.access_token||key.user?.id!==subject.split('|')[0])throw Error('AUTH');
    const response=await fetch(origin+'/functions/v1/erp-registry-guide-media',{
     method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
     headers:{authorization:'Bearer '+key.access_token,apikey:publicKey,'content-type':'application/json','x-erp-host':host},
     body:JSON.stringify({coop:context().coop,files}),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(14000)]),
    });
    if(!current())return;
    if([401,403].includes(response.status)){onAccessLost();return;}
    if(!response.ok)throw Error('IMAGE');
    const result=await response.json();if(!current())return;
    for(const file of files){
     const base64=result.files?.[file],targets=shotNodes.get(file)||[];
     if(typeof base64!=='string'||!base64.startsWith('iVBORw0KGgo')||base64.length>3500000){targets.forEach(n=>n.fail.hidden=false);continue;}
     const bytes=Uint8Array.from(atob(base64),ch=>ch.charCodeAt(0));
     const url=URL.createObjectURL(new Blob([bytes],{type:'image/png'}));urls.set(file,url);
     for(const {img,enlarge,fail}of targets){img.addEventListener('error',()=>{enlarge.disabled=true;fail.hidden=false;urls.delete(file);URL.revokeObjectURL(url);},{once:true});img.src=url;enlarge.disabled=false;fail.hidden=true;}
    }
   }catch{if(current())for(const f of files)for(const node of shotNodes.get(f)||[])node.fail.hidden=false;}
   finally{if(t===shotEpoch){requesting=false;if(queued.size)queueMicrotask(pumpImages);}}
  }
  function openZoom(from,meta,img){
   if(!live()||!img.getAttribute('src'))return;
   if(!zoom){
    zoom=el('dialog','','rg6-lightbox');zoom.setAttribute('aria-labelledby','rgZoomTitle');
    const heading=el('header'),title=el('h2');title.id='rgZoomTitle';
    const close=button('닫기 ✕',()=>zoom.close());heading.append(title,close);
    zoom.append(heading,el('div','','rg6-zoom-area'));guide.append(zoom);
    zoom.addEventListener('click',e=>{if(e.target===zoom)zoom.close();});
    zoom.addEventListener('close',()=>{if(zoom.open)return;const source=zoomSource;zoomSource=null;zoom.querySelector('.rg6-zoom-area').replaceChildren();if(live()&&source?.isConnected)source.focus({preventScroll:true});});
   }
   zoomSource=from;
   zoom.querySelector('h2').textContent=meta.title;
   const clone=makePicture(meta,img.src),area=zoom.querySelector('.rg6-zoom-area');
   clone.img.loading='eager';area.replaceChildren(clone.map);
   const fit=()=>{if(!zoom.open||zoomSource!==from)return;const maxH=Math.max(100,innerHeight-zoom.querySelector('header').offsetHeight-45);clone.map.style.setProperty('--rg6-zoom-width',Math.min(meta.width,1080,maxH*meta.width/meta.height)+'px');};
   zoom.showModal();fit();root.addEventListener('resize',fit,{signal:galleryController?.signal||undefined});
   zoom.addEventListener('close',()=>root.removeEventListener('resize',fit),{once:true});
   zoom.querySelector('button').focus({preventScroll:true});
  }
  function cardValues(){
   const st=state(),v=amounts(),officers=resignation()?realOfficers('officers').filter(o=>st.selected.has(String(o.id))):[];
   const cap=values.get('capital')?.capital;
   const dynamic={name:profile?.name||'',number:corpNumber,court:input().court(profile?.address)||'조합 소재지 관할 등기소',chair:profile?.chair||'',
    chosen:officers.map(o=>o.role+' '+o.name).join(', '),effective:date(st?.date)?st.date.replaceAll('-',''):'',
    tax:v.registration===null?'':String(v.registration),capital:capitalText(),
    'capital-date':cap?.cutoff||'','capital-total':won(cap?.total),'capital-unit':won(cap?.unit),purpose:values.get('purpose')?.purpose||''};
   for(const t of ['officers','chair']){
    const choice=typed.get(t),row=choice&&root.CoopRegistryModel.officialChange(choice.kind,choice.history,values.get(t)?.officials||[]);
    dynamic[t+'-before']=row?.error?'':row?.before||'';dynamic[t+'-after']=row?.error?'':row?.after||'';
   }
   return dynamic;
  }
  function updateDynamic(){
   renderCause();renderAmounts();
   const vals=cardValues();
   for(const out of body.querySelectorAll('[data-rg6-copy]')){
    const value=vals[out.dataset.rg6Copy]||'';
    out.textContent=value;out.closest('.rg6-copy').querySelector('button').disabled=!value;
   }
   for(const n of body.querySelectorAll('[data-rg6-text]'))n.textContent=vals[n.dataset.rg6Text]||'';
   for(const n of grid.querySelectorAll('[data-rg6-setup]'))n.textContent=({office:profile?.address,purpose:vals.purpose,name:vals.name})[n.dataset.rg6Setup]||'';
  }
  const checklistHost=el('section');const checklist=root.CoopRegistryChecklist.attach({element:checklistHost,context});
  const example=root.CoopRegistrySubmissionExample.attach({context});
  function stageOne(){
   const category=topic==='batch'?'여러 등기사항의 일괄 변경':types[topic].category;
   if(resignation())note('법인 등기를 신청하면 처리 중에는 법인인감증명서 발급이 안 되므로, 필요한 법인인감증명서가 있다면 반드시 먼저 발급받은 뒤에 등기를 신청하세요.');
   if(topic==='office'){note('종전·새 주소의 관할을 확인하고 인터넷등기소에서 주사무소이전의 관할 내·외 유형을 고릅니다. 주사무소 이전은 21일 이내에 종전 소재지 또는 새 소재지에서 등기합니다.');}
   const list=texts([
    '인터넷등기소 로그인 → 법인등기 신청 → 신규작성. 작성하던 신청서는 목록의 수정으로 이어 씁니다.',
    '전자표준양식 → 동의합니다 → 등기유형 더보기.',
    '특수법인 왼쪽 + → '+(topic==='office'?'주사무소이전(관할내·관할외)':'변경등기 왼쪽 + → '+category)+' → 선택.',
    '대상법인 조회에서 조회방식(상호/명칭 또는 등록번호)과 관할 등기소 선택 → 조회 → 해당 행 선택완료.',
    '등기의 사유에 상단에서 복사한 문장을 붙여넣고 저장 후 다음을 누릅니다.',
    '신청권한 확인에서 대표권 있는 이사장의 성명과 주민등록번호를 직접 입력 → 확인.',
   ]);
   const target=el('strong');target.dataset.rg6Text='chair';list.lastChild.append(doc.createTextNode(' · '),target);
   if(topic==='name'||(topic==='batch'&&selected.includes('name')))note('명칭 변경은 등기부의 변경 전 명칭으로 조회합니다.');
   const common=route[0].map(special);
   gallery(common.slice(0,6).filter(id=>topic!=='office'||id!=='init05'));
   gallery(common.slice(6,7));
   copyCards([['조합명','','name'],['법인등록번호','','number'],['관할 등기소','','court']]);
   gallery(common.slice(7));
   if(topic==='batch')gallery(['extra-01-basic-type.jpg']);
  }
  function stageTwo(){
   if(resignation()){
    copyCards([['사임 임원','','chosen'],['등기원인일자 (숫자 8자리 YYYYMMDD)','','effective']]);
    texts(['임원/출자항목 → 선택항목 적용 → 사임 임원 체크 → 변경.',
     '등기원인에서 사임 선택 → 등기원인일자(YYYYMMDD) 입력 → 등록완료.',
     '임원(지배인)정보 확인 팝업에서 사임 임원의 주민등록번호 뒤 7자리 입력 → 확인 → 등록.',
     '기존 행의 취소선과 아래에 추가된 파란 사임 행 확인 → 저장 후 다음.']);
    gallery(route[1]);return;
   }
   if(topic==='batch'){texts(['함께 변경할 항목을 체크한 뒤 선택항목 적용을 누릅니다.']);gallery(['extra-07-item-selection.jpg']);}
   for(const t of list()){
    if(topic==='batch')body.append(el('h3',types[t].label));
    texts([types[t].entry]);
    if(t==='capital'){
     const group=copyCards([['연말 ERP 원장 기준','','capital-date'],['변경 후 납입출자금 총액','','capital-total'],['계산에 사용한 ERP 현재 1좌 금액','','capital-unit'],['등기할 내용','','capital']]);
     [...group.querySelectorAll('button')].slice(0,3).forEach(b=>b.hidden=true);
    }
    if(t==='officers'||t==='chair'){
     copyCards([['변경 전','',t+'-before'],['변경 후','',t+'-after']]);
     texts(['대표권이 있을 때만 대표권 있음을 체크합니다. 주소는 대표자 본인의 주소를 입력합니다.']);
    }
    if(t==='purpose')copyCards([['현재 정관의 목적 · 대조용','','purpose']]);
    gallery(ENTRY_SHOTS[t],{type:t,single:t==='capital'});
   }
  }
  function stageThree(){
   if(regularResign()){
    copyCards([['납입금액 (등록면허세)','40200','tax']]);
    texts(['과세표준액은 기본값 0을 그대로 둡니다.','납입금액에 40200 입력 → 지방교육세(8,040원) 자동 입력 → 저장 후 다음.']);
    gallery(route[2],{single:true});return;
   }
   const vals=amounts(),host=el('section','','rg-note');
   for(const [label,key]of [['과세표준액 · 증가액','base'],['등록면허세','registration'],['지방교육세','education'],['신청수수료','fee']]){
    const line=el('div',label+' '),out=el('output',won(vals[key]));out.dataset.rg6Amount=key;line.append(out);host.append(line);
   }
   const n=el('p');n.dataset.rg6Needs='';host.append(n);
   const formula=el('p');formula.dataset.rg6Formula='';host.append(formula);
   body.append(host);
   texts(['발급된 등록면허세 납부서의 납입지역과 납세번호를 옮깁니다.','종이 납부서는 스캔첨부, 전자납부한 건은 전자납부 조회로 연결합니다.']);
   gallery(['final-05-tax.jpg'],{single:true});
  }
  function stageFour(){
   texts(['전자납부시스템 바로가기만 누릅니다.',
    (regularFees()?'등기소·5,000원·조합명·법인등록번호 자동 입력 확인. ':'신청서의 등기소와 납부 금액 확인. ')+'등기소 안내 문구 왼쪽 확인 체크박스 → 저장 후 결제.',
    '결제 직후 납부완료현황에서 결제 건 체크 → 영수필확인서 출력(법원제출용).',
    '신청서로 돌아와 전자납부조회 → 결제 건 선택 → 등록완료 → 예 → 저장 후 다음.']);
   gallery(regularFees()?route[3]:['f06','extra-21-fee-electronic.jpg']);
  }
  function stageFive(){
   const docs=resignation()?'사임서와 사임 임원 인감증명서':'변경을 증명하는 해당 유형의 서류';
   texts(['신청인/대리인 입력에서 신청인 → 대표권자조회 → 이사장 선택 → 등록완료.',
    ...(proxy()?['신청인/대리인 입력을 한 번 더 눌러 일반인을 선택합니다. 대리인 성명·직책·주민등록번호·주소·전화번호·이메일을 직접 입력 → 등록완료.']:[]),
    '첨부서면에 '+docs+' 및 등록면허세영수필확인서'+(proxy()?'와 위임장':'')+'를 선택합니다. 목록 확인 → 저장 → 등록.',
    '알림서비스 빈 화면에서 + 대상자 정보 입력 → 받을 사람과 휴대전화번호 확인 → 저장 → 신청서작성완료.',
    '신청서 작성내역을 확인한 뒤, 온라인 제출은 누르지 않고 전자표준양식 출력'+(proxy()?'과 위임장작성 및 출력':'')+'으로 인쇄해 등기소에 방문 접수합니다.']);
   if(resignation()){
    note('신청서 장 사이에는 법인인감도장으로 간인합니다. 신청서·위임장은 법인인감도장, 사임서는 사임 임원 개인인감도장을 사용합니다. 법인인감증명서는 별도 지참하지 않고 사임 임원 개인인감증명서를 준비합니다.');
    gallery(route[4].filter(id=>proxy()||!['s15','s24'].includes(id)));
   }else{
    gallery(['e24',...(proxy()?['s15']:[]),'final-07-attachments.jpg','final-08-attachment-picker.jpg','extra-28-attachments-bottom.jpg','s21_empty','s20','s21']);
    const prep=el('details');prep.append(el('summary','유형별 첨부서면'));const safe=el('div');safe.innerHTML=root.CoopRegistryGuideFlow.documents(list());prep.append(safe);body.append(prep);
   }
  }
  function stageSix(){
   const example=regularResign()||(!resignation()&&topic!=='batch'&&topic!=='office'&&topic!=='capital'&&amounts().registration===40200);
   texts(['위택스에서 법인 인증서로 로그인합니다.',
    '신고에 마우스를 올린 뒤 등록분 옆 + → 등록분 신고.',
    '신고인의 휴대전화번호를 먼저 입력한 뒤 신고인과 동일 (주소 제외)을 체크 → 다음.',
    example?'과세물건 구분: 법인 → 영리법인 → 기타 → 다음.':'신청 유형에 맞는 법인 구분과 등록원인을 선택합니다.',
    example?'주소입력 → 중과제외사유 해당없음 → 다음.':'주소입력 후 자동 표시된 관할자치단체와 중과제외사유를 확인합니다.',
    example?'산출세액 48,240원(40,200원 + 8,040원) 확인 → 별도 조정사항이 없으면 구비서류 없이 다음.':'등록면허세와 지방교육세를 실제 납부서와 대조하고 해당 구비서류를 확인합니다.',
    '신고서 제출 → 등록분 신고내역에서 대상 건 체크 → 선택납부.']);
   gallery(example?route[5]:['s25','s26','s27','s30','s32','s33','s34']);
  }
  function stageSeven(){
   texts(['발급 → 문서발급 안내 및 발급.',
    '지방세 납부확인서 (등기소 제출용)의 신청하기.',
    '신청인의 휴대전화번호를 먼저 입력한 뒤 신청인과 동일 (주소제외)을 체크.',
    '발급대상 조회 → 이번 신청의 등록면허세(등록) 납부 건'+(regularResign()?' 48,240원':'')+' 체크 → 확인.',
    '출력형태 인쇄 · 뒷자리 미포함 → 제출.',
    '발급 목록에서 출력합니다. 납부 직후 안 되면 5~10분 정도 쉬었다가 다시 출력하세요.']);
   gallery(regularResign()?route[6]:route[6].filter(id=>id!=='s38'));
  }
  function stageEight(){
   const prepared=el('div');
   let documents;
   if(resignation()){
    note('신청서 사이 간인 · 신청서와 위임장의 법인인감도장 · 사임 임원의 개인인감도장과 개인인감증명서를 확인합니다.');
    note('법인 등기를 접수하면 처리 중에는 법인인감증명서 발급이 안 되므로, 다른 업무에 필요한 법인인감증명서가 있다면 등기 접수 전에 먼저 발급받으세요. (사임 등기 접수 자체에는 법인인감증명서가 필요 없습니다.)');
    const calc=amounts(),count=realOfficers('officers').filter(o=>state().selected.has(String(o.id))).length;
    documents=[
     ['fee','1. 등기신청수수료 전자납부 영수필확인서 (법원제출용'+(calc.fee?', '+won(calc.fee):'')+') 1부'],
     ['app','2. 전자표준양식 특수법인 변경등기 신청서 1부 (법인인감도장 날인·간인)'],
     ['resign','3. 사임서 + 사임 임원 개인인감증명서 (3개월 이내'+(count?' · 각각 '+count+'부':' · 사임 임원 수만큼')+')'],
     ['tax','4. 취득세(등록면허세) 납부확인서 ('+(calc.registration!==null&&calc.education!==null?won(calc.registration+calc.education)+' · ':'')+'등기소 제출용 바코드) 1부'],
     ['identity',proxy()?'5. 위임장 1부(법인인감도장 날인) + 대리인 신분증·도장':'5. 이사장 신분증·법인인감도장'],
    ].map(([key,label])=>({key,label}));
   }else{
    const markup=root.CoopRegistryGuideFlow.documents(list());
    documents=root.CoopRegistryChecklist.guideRows(markup,mode);
    prepared.innerHTML=root.CoopRegistrySubmissionExample.example();
   }
   body.append(checklistHost);
   const basis=list().map(t=>{
    const s=typed.get(t),departing=t==='officers'&&s.kind==='resignation';
    const ids=departing?[...s.selected].sort():s.history?[s.history]:[];
    if(departing&&s.follow)ids.push(s.successor);
    const rows=values.get(t)?.officials||[];
    if(s.kind==='renewal'&&s.history){
     const row=rows.find(o=>String(o.id)===s.history);
     const prior=row&&root.CoopRegistryModel.previousOfficial(row,rows);
     if(prior)ids.push(String(prior.id));
    }
    return [t,s.kind,s.year,s.date,departing&&s.follow,ids.map(id=>[id,rows.find(o=>String(o.id)===id)?.record_revision])];
   });
   checklist.sync(documents,JSON.stringify([k(),mode,basis]));
   if(resignation()){
    body.append(el('h3','출력물 예시'));
    gallery(route[7].filter(id=>proxy()||id!=='s24'));
   }else body.append(prepared);
  }
  function renderStep(){
   stopGallery();if(zoom?.open)zoom.close();
   body.replaceChildren();
   const group=step<5?0:step<7?1:2;
   $('rgStageGroup').textContent=GROUPS[group].split(' (')[0]+' · '+(step+1)+'단계';
   $('rgStageGroup').dataset.group=group===1?'wetax':group===2?'visit':'iros';
   const title=resignation()?'임원 사임 입력':ENTRY[topic];
   $('rgFlowTitle').textContent=step===1?title:TITLE[step];
   navButtons[1].querySelector('.rg6-nav-label').textContent=title;
   navButtons[3].querySelector('.rg6-nav-label').textContent=regularFees()?'수수료 5,000원 납부':STAGES[3];
   navButtons.forEach((b,i)=>i===step?b.setAttribute('aria-current','step'):b.removeAttribute('aria-current'));
   $('rgPrevious').disabled=step===0;$('rgNext').disabled=step===7;$('rgStepCount').textContent=(step+1)+' / 8 단계';
   if(!live())return;
   if(root.IntersectionObserver)observer=new IntersectionObserver(entries=>{
    for(const row of entries)if(row.isIntersecting){observer?.unobserve(row.target);enqueue(row.target.dataset.privateKey);}
   },{rootMargin:'180px'});
   [stageOne,stageTwo,stageThree,stageFour,stageFive,stageSix,stageSeven,stageEight][step]();
   updateDynamic();
  }
  function leave(){
   resumeEpoch++;loadEpoch++;loadingController?.abort();loadingController=null;stopGallery();example.leave();
   if(zoom?.open)zoom.close();values.clear();profile=null;corpNumber='';loading=false;loadError='';body.replaceChildren();
   if(!context().authorized||context().key!==subject){typed.clear();positions.clear();checklist.clear();grid.replaceChildren();}
   else for(const n of grid.querySelectorAll('output,[data-rg-officials],#rgFollowOfficer'))n.replaceChildren();
   $('rgCauseOutput').textContent='';$('rgCauseCopy').disabled=true;updateStatus();
  }
  function resume(){
   if(!live())return;
   if(!body.children.length){renderSetup();renderStep();}
   if(!loading&&!profile)void refresh();
  }
  for(const t of [...TYPES,'batch']){
   const b=button(t==='batch'?'여러 항목 함께 변경':types[t].label,()=>changeTopic(t));b.dataset.topic=t;
   topicButtons.push(b);$('rgTopics').append(b);
  }
  for(const t of TYPES.filter(t=>t!=='office')){
   $('rgBatchChoices').append(checkbox(types[t].label,selected.includes(t),flag=>{
    positions.set(k(),step);selected=TYPES.filter(v=>v===t?flag:selected.includes(v));
    step=positions.get(k())||0;renderSetup();renderStep();void refresh();
   }));
  }
  GROUPS.forEach((text,g)=>{
   $('rgStepRail').append(el('p',text,'rg6-group'));
   for(const i of g===0?[0,1,2,3,4]:g===1?[5,6]:[7]){
    const b=button('',()=>changeStage(i));b.dataset.group=g===1?'wetax':g===2?'visit':'iros';b.dataset.stage=String(i+1);
    b.append(el('span',String(i+1),'rg6-num'),el('span',STAGES[i],'rg6-nav-label'));
    $('rgStepRail').append(b);navButtons.push(b);
   }
  });
  $('rgPrevious').onclick=()=>changeStage(step-1);$('rgNext').onclick=()=>changeStage(step+1);
  $('rgCauseCopy').onclick=()=>copy(computedCause().text,$('rgCauseCopy'));
  $('rgInputLoad').onclick=()=>{if(!loading)void refresh();};
  root.addEventListener('pagehide',leave);root.addEventListener('pageshow',resume);
  doc.addEventListener('visibilitychange',()=>doc.hidden?leave():resume());
  try {if(root.frameElement)new MutationObserver(records=>{if(root.frameElement.hidden||records.some(r=>r.oldValue===null))leave();if(!root.frameElement.hidden)resume();}).observe(root.frameElement,{attributes:true,attributeFilter:['hidden'],attributeOldValue:true});}catch{}
  renderSetup();renderStep();queueMicrotask(resume);
  return {leave,resume,topic:()=>topic};
 }

 root.CoopRegistryGuideV6=Object.freeze({mount,causeFor,particle,version:'6.0.4'});
})(typeof window==='undefined'?globalThis:window);
