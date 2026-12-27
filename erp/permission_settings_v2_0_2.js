/* ERP permission hub. The existing scoped RPC owns every write and permission decision. */
(function(root){
 'use strict';
 const controllers=new Set();
 const groups=[
  ['결재·개인 업무',[['approval.view','전자결재 조회'],['approval.submit','전자결재 기안'],['approval.process','전자결재 승인'],['approval.physical','실물결재 처리'],['mypage.view','마이페이지']]],
  ['회계·조합원·직원',[['accounting.view','회계 조회'],['accounting.edit','회계 등록·수정'],['member.admin','조합원 관리'],['hr.admin','직원·급여 관리']]],
  ['회의·문서·선거',[['minutes.manage','회의 관리'],['documents.manage','문서함 관리'],['signature.manage','전자서명 관리'],['vote.manage','선거·투표 관리']]],
  ['홈페이지·교육·감사',[['site.admin','홈페이지·발전소 관리'],['education.manage','교육·행사 관리'],['audit.view','감사 로그 조회'],['permission.manage','업무 권한 관리']]]
 ];
 const catalog=groups.flatMap(group=>group[1]), labels=Object.fromEntries(catalog);
 const coreRoles=['admin_all','admin','staff'], recoveryRoles=new Set(['admin_all','admin']);
 const roleNames=new Map(Object.entries({admin:'관리자',admin_all:'전체 관리자',admin_accounting:'회계 관리자',admin_home:'홈페이지 관리자',manager:'관리 담당자',staff:'일반 직원',chairman:'이사장'}));
 const roleLabel=v=>roleNames.get(v)||v||'직원';
 const permissionModule=k=>({member:'member_admin',site:'site_admin'}[k.split('.')[0]]||k.split('.')[0]);
 const legacyGrants=new Set(['education.manage','minutes.manage','documents.manage','signature.manage','vote.manage']);
 const describe=(v,isDefault=false)=>v===true?'사용':v===false?'사용 안 함':isDefault?'미설정':'기본 따름';
 const pair=(scope,role)=>JSON.stringify([scope,role]);
 const has=(patch,k)=>patch?.has(k)===true;
 const uniq=items=>[...new Set(items.filter(Boolean))];
 function node(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;}
 function button(text,action,focusKey,style='btn btn-outline-primary btn-sm'){
  const b=node('button',style,text);b.type='button';b.onclick=action;
  if(focusKey)b.dataset.permissionFocus=focusKey;
  return b;
 }
 function queryControl(n){n.dataset.erpQueryControl='';n.dataset.permissionNav='';return n;}
 function editControl(n,type,key=''){n.dataset.permissionEdit=type;n.dataset.permissionKey=key;return n;}
 function select(values,label,focusKey){
  const s=queryControl(node('select','form-select form-select-sm'));s.setAttribute('aria-label',label);s.dataset.permissionFocus=focusKey;
  for(const [value,text]of values){const o=node('option','',text);o.value=value;s.append(o);}
  return s;
 }
 function mount(client,container,options={}){
  if(container.permissionController)return container.permissionController;
  container.classList.add('permission-settings','permission-hub');
  let data=null, epoch=0, reading=false, writing=false, confirming=false, known=false, revisionConflict=false;
  const ownerNow=()=>options.owner?String(options.owner()||''):'standalone';
  let owner=ownerNow(), readAbort=null, grantRead=null;
  let mode='staff', selectedRole='staff', selectedEmployee='', firstPick=true, advancedOpen=false, advancedScope='position', advancedTarget='';
  const employeeChanges=new Map(), ruleChanges=new Map(), adminChanges=new Set(), grants=new Map();
  const requested=String(options.employeeId??new URLSearchParams(root.location.search).get('emp')??'').trim();
  const selected=()=>data?.employees.find(e=>e.id===selectedEmployee);
  const count=()=>adminChanges.size+[...ruleChanges.values(),...employeeChanges.values()].reduce((n,p)=>n+p.size,0);
  const dirty=()=>count()>0;
  const blocked=()=>reading||writing||confirming;
  const current=(ticket,actor=owner)=>ticket===epoch&&!!actor&&actor===owner&&ownerNow()===actor;
  const permitted=type=>known&&!revisionConflict&&!!data&&data[type]===true;
  const ruleOriginal=(scope,role,key)=>data?.rules.find(r=>r.scope===scope&&r.role===role&&r.permission===key)?.enabled??null;
  const ruleValue=(scope,role,key,withDraft)=>withDraft&&has(ruleChanges.get(pair(scope,role)),key)?ruleChanges.get(pair(scope,role)).get(key):ruleOriginal(scope,role,key);
  const employeeOriginal=(id,key)=>data?.overrides.find(r=>r.id===id&&r.module===key)?.enabled??null;
  const employeeValue=(id,key,withDraft)=>withDraft&&has(employeeChanges.get(id),key)?employeeChanges.get(id).get(key):employeeOriginal(id,key);
  const effective=(e,m)=>m.enabled!==false&&e.permissions?.some(k=>permissionModule(k)===m.key)===true;
  function setPatch(map,id,key,value,original){
   if(value===original){const p=map.get(id);p?.delete(key);if(!p?.size)map.delete(id);return;}
   if(!map.has(id))map.set(id,new Map());
   map.get(id).set(key,value);
  }
  const top=node('div','permission-hub-top'),status=node('p','permission-hub-status text-secondary mb-0'),tabs=node('div','permission-hub-tabs');
  const reload=button('최신 권한 확인',()=>void read(true),'reload');
  status.setAttribute('role','status');status.setAttribute('aria-live','polite');top.append(status,reload);
  tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','권한 관리 구분');
  const staffPane=node('section','permission-hub-pane permission-hub-staff'),defaultsPane=node('section','permission-hub-pane');
  const panels={staff:staffPane,defaults:defaultsPane}, tabButtons={};
  for(const [key,title]of [['staff','직원별 권한 설정'],['defaults','기본 권한 규칙']]){
   const b=queryControl(button(title,()=>setMode(key),'tab-'+key,'permission-hub-tab'));
   b.id='permission-tab-'+key;b.setAttribute('role','tab');b.setAttribute('aria-controls','permission-pane-'+key);
   panels[key].id='permission-pane-'+key;panels[key].setAttribute('role','tabpanel');panels[key].setAttribute('aria-labelledby',b.id);
   tabButtons[key]=b;tabs.append(b);
  }
  tabs.addEventListener('keydown',e=>{
   if(blocked()||!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return;
   e.preventDefault();setMode(e.key==='Home'?'staff':e.key==='End'?'defaults':mode==='staff'?'defaults':'staff');
   tabButtons[mode].focus({preventScroll:true});
  });
  const peopleWrap=node('div','permission-hub-people'),peopleHeading=node('div','permission-hub-list-heading'),peopleCount=node('span','text-secondary');
  peopleHeading.append(node('h2','h6 mb-0','우리 조합 재직 직원'),peopleCount);
  const people=node('div','permission-hub-roster');peopleWrap.append(peopleHeading,people);
  const employeePanel=node('div','permission-hub-detail');staffPane.append(peopleWrap,employeePanel);
  const rolePills=node('div','permission-hub-role-tabs'),defaultGrid=node('div','permission-hub-grid');
  const defaultNote=node('p','small text-secondary','기본 권한 변경은 조합 전체 관리자만 할 수 있습니다.');
  rolePills.setAttribute('role','group');rolePills.setAttribute('aria-label','기본 역할');
  const advanced=node('details','permission-hub-advanced'),advancedSummary=queryControl(node('summary','','고급 규칙 보기'));
  const advancedContents=node('div','permission-hub-advanced-content');
  advanced.append(advancedSummary,advancedContents);
  advancedSummary.onclick=e=>{if(blocked())e.preventDefault();};
  advanced.addEventListener('toggle',()=>{advancedOpen=advanced.open;if(advancedOpen&&mode==='defaults')paint();});
  defaultsPane.append(node('p','permission-hub-rule-intro text-secondary','역할과 직급의 기본 권한입니다. 직원별 설정과 결재로 받은 권한은 별도로 적용됩니다.'),rolePills,defaultNote,defaultGrid,advanced);
  const bar=node('div','permission-hub-save'),summary=node('span'),barButtons=node('div','permission-hub-save-actions');
  const undo=button('변경 취소',cancel,'cancel','btn btn-light btn-sm'),save=button('변경 내용 확인 · 저장',()=>void commit(),'save','btn btn-primary btn-sm');
  summary.setAttribute('role','status');barButtons.append(undo,save);bar.append(summary,barButtons);
  container.append(top,tabs,staffPane,defaultsPane,bar);
  function setMode(key){
   if(blocked()||mode===key)return;
   if(key!=='staff')stopGrantRead();
   mode=key;paint();
  }
  function lock(){
   const lockAll=blocked();
   tabs.setAttribute('aria-busy',String(reading));
   for(const n of container.querySelectorAll('[data-permission-nav]')){
    if(n.tagName==='SUMMARY')n.setAttribute('aria-disabled',String(lockAll));
    else n.disabled=lockAll;
   }
   for(const n of container.querySelectorAll('[data-permission-edit]')){
    const type=n.dataset.permissionEdit, employee=selected();
    n.disabled=lockAll||!permitted(type)||n.dataset.permissionLocked==='true'||(type==='can_admins'&&employee?.can_admin_target!==true);
   }
   reload.disabled=lockAll;
   undo.disabled=lockAll||!dirty();
   save.disabled=lockAll||!dirty()||!known||revisionConflict;
   bar.hidden=!dirty();
   summary.textContent=dirty()?'저장 대기 중인 권한 변경 '+count()+'건':'';
  }
  function checkpoint(){if(!dirty())root.ErpWorkspaceResume?.checkpoint(container);}
  function isDefaultYes(e,key,withDraft){
   const r=withDraft&&adminChanges.has(e.id)?'admin_all':e.role;
   return (recoveryRoles.has(r)?coreRoles.slice(0,2):[r]).some(k=>ruleValue('role',k,key,withDraft)===true)
    ||ruleValue('position',e.position,key,withDraft)===true||(recoveryRoles.has(r)&&legacyGrants.has(key));
  }
  function draftModuleState(e,m){
   if(m.enabled===false)return false;
   const keys=catalog.filter(([k])=>permissionModule(k)===m.key).map(([k])=>k);
   const before=employeeValue(e.id,m.key,false), after=employeeValue(e.id,m.key,true);
   const old=keys.map(k=>before===true||(before!==false&&isDefaultYes(e,k,false)));
   const next=keys.map(k=>after===true||(after!==false&&isDefaultYes(e,k,true)));
   const saved=effective(e,m);
   if(old.every((v,i)=>v===next[i]))return saved;
   if(next.some(Boolean)||(!old.some(Boolean)&&saved))return true;
   if(!saved)return false;
   const checked=grants.get(e.id);
   if(checked?.keys)return checked.keys.some(k=>permissionModule(k)===m.key);
   return null;
  }
  function stopGrantRead(){grantRead?.abort.abort();grantRead=null;}
  function readGrantsFor(e){
   if(grants.has(e.id)||grantRead?.id===e.id||!known)return;
   stopGrantRead();
   const abort=new AbortController(), ticket=epoch, job={id:e.id,abort};grantRead=job;
   const timer=setTimeout(()=>abort.abort(),12000);
   void rpc('erp_admin_approved_permissions',{p_emp_id:e.id},abort.signal).then(list=>{
    if(!current(ticket)||grantRead!==job)return;
    grants.set(e.id,Array.isArray(list)?{keys:list.map(x=>x.key).filter(k=>typeof k==='string')}:{failed:true});
   },()=>{if(current(ticket)&&grantRead===job)grants.set(e.id,{failed:true});}).finally(()=>{
    clearTimeout(timer);
    if(grantRead===job){grantRead=null;if(current(ticket)&&mode==='staff'&&selectedEmployee===e.id)paint();}
   });
  }
  function badge(text,tone=''){return node('span','permission-hub-badge'+(tone?' '+tone:''),text);}
  function drawPeople(){
   const scroll=people.scrollTop;people.replaceChildren();peopleCount.textContent=data.employees.length+'명';
   for(const e of data.employees){
    const b=queryControl(button('',()=>{if(blocked()||e.id===selectedEmployee)return;stopGrantRead();selectedEmployee=e.id;paint();},'emp:'+e.id,'permission-hub-person'));
    b.dataset.permissionEmployee=e.id;b.setAttribute('aria-pressed',String(selectedEmployee===e.id));
    const heading=node('span','permission-hub-person-head'), identity=node('span','permission-hub-identity');
    identity.append(node('strong','',e.name),node('span','text-secondary',e.position||''),badge(roleLabel(e.role),recoveryRoles.has(e.role)?'is-on':''));
    if(adminChanges.has(e.id)||employeeChanges.has(e.id))identity.append(badge('수정 중','is-dirty'));
    heading.append(identity);b.append(heading);
    const tags=node('span','permission-hub-tags'),usable=data.modules.filter(m=>effective(e,m));
    for(const m of usable.slice(0,4))tags.append(node('span','permission-hub-tag',m.label));
    if(usable.length>4)tags.append(node('span','permission-hub-tag','+'+(usable.length-4)));
    if(tags.childNodes.length)b.append(tags);people.append(b);
   }
   people.scrollTop=scroll;
  }
  function drawEmployee(){
   employeePanel.replaceChildren();
   const e=selected();
   if(!e){employeePanel.append(node('p','text-secondary mb-0',requested?'선택한 직원을 현재 재직 직원 목록에서 찾을 수 없습니다.':'권한을 설정할 직원을 선택해 주세요.'));return;}
   const header=node('div','permission-hub-detail-head'), info=node('div');
   info.append(node('h2','h5 mb-1',e.name+(e.position?' · '+e.position:'')),node('p','small text-secondary mb-0','기본 역할: '+roleLabel(e.role)));
   const actions=node('div','permission-hub-inline-actions');
   for(const [v,label]of [[true,'전체 켜기'],[null,'기본값으로']]){
    actions.append(editControl(button(label,()=>{if(blocked()||!permitted('can_bulk'))return;
     for(const m of data.modules){if(v===true&&m.enabled===false)continue;setPatch(employeeChanges,e.id,m.key,v,employeeOriginal(e.id,m.key));}paint();checkpoint();
    },'quick:'+label),'can_bulk'));
   }
   header.append(info,actions);employeePanel.append(header);
   const admin=node('div','permission-hub-admin'),adminState=node('div','permission-hub-identity');
   adminState.append(node('strong','','전체 관리자 지정'),badge(recoveryRoles.has(e.role)?'지정됨':adminChanges.has(e.id)?'지정 대기':'미지정',recoveryRoles.has(e.role)?'is-on':adminChanges.has(e.id)?'is-dirty':''));
   admin.append(adminState);
   if(!recoveryRoles.has(e.role)){
    const promote=editControl(button(adminChanges.has(e.id)?'전체 관리자 지정 취소':'전체 관리자로 지정',()=>{
     if(blocked()||!permitted('can_admins')||e.can_admin_target!==true)return;
     adminChanges.has(e.id)?adminChanges.delete(e.id):adminChanges.add(e.id);paint();checkpoint();
    },'admin:'+e.id),'can_admins');promote.setAttribute('aria-pressed',String(adminChanges.has(e.id)));admin.append(promote);
   }else{adminState.append(node('span','small text-secondary','전체 관리자의 복구 권한은 유지됩니다.'));}
   employeePanel.append(admin);
   if(data.can_bulk!==true)employeePanel.append(node('p','small text-secondary','직원별 업무 권한 변경은 권한 관리자에게 요청해 주세요.'));
   const grid=node('div','permission-hub-grid');let unknown=false;
   for(const m of data.modules){
    const val=employeeValue(e.id,m.key,true), changed=val!==employeeOriginal(e.id,m.key);
    const result=draftModuleState(e,m);
    const card=node('article','permission-hub-module');card.dataset.permissionModule=m.key;
    if(changed)card.classList.add('is-changed');
    const own=node('div','permission-hub-module-head'), title=node('div','permission-hub-identity');
    title.append(node('h3','h6 mb-0',m.label));
    const help=root.ERPPermissionHelp?.button(m.label,root.ERPPermissionHelp?.moduleText(m.key));
    if(help){help.dataset.permissionFocus='help:'+m.key;title.append(help);}
    own.append(title,badge(result===true?'사용 중':result===false?'미사용':grants.get(e.id)?.failed?'변경 결과 확인 필요':'변경 결과 확인 중',result===true?'is-on':''));
    if(result==null)unknown=true;
    card.append(own,node('p','permission-hub-module-desc',root.ERPPermissionHelp?.moduleSummary?.(m.key)||''));
    const segments=node('div','permission-hub-segments');segments.setAttribute('role','group');segments.setAttribute('aria-label',m.label+' 직원 권한');
    for(const [v,key]of [[null,'inherit'],[true,'yes'],[false,'no']]){
     const b=editControl(button(describe(v),()=>{
      if(blocked()||!permitted('can_bulk')||(v===true&&m.enabled===false))return;
      setPatch(employeeChanges,e.id,m.key,v,employeeOriginal(e.id,m.key));paint();checkpoint();
     },'module:'+m.key+':'+key,'permission-hub-segment'),'can_bulk',m.key);
     b.dataset.permissionValue=key;b.setAttribute('aria-pressed',String(val===v));if(v===true&&m.enabled===false)b.dataset.permissionLocked='true';segments.append(b);
    }
    card.append(segments);
    if(m.enabled===false)card.append(node('p','permission-hub-module-desc','조합 사용 중지'));
    grid.append(card);
   }
   employeePanel.append(grid);
   if(unknown)readGrantsFor(e);
  }
  function drawRules(host,scope,role,focusPrefix){
   host.replaceChildren();
   for(const [heading,items]of groups){
    const card=node('section','permission-hub-group');card.append(node('h3','h6',heading));
    for(const [key,label]of items){
     const row=node('div','permission-hub-rule'),title=node('div','permission-hub-identity'),controls=node('div','permission-hub-rule-actions');
     const id='permission-'+focusPrefix+'-'+key.replaceAll('.','-'),v=ruleValue(scope,role,key,true);
     const titleLabel=node('label','',label);titleLabel.htmlFor=id;
     title.append(titleLabel);const help=root.ERPPermissionHelp?.button(label,root.ERPPermissionHelp?.permissionText(key));if(help)title.append(help);
     const disabledModule=data.modules.find(m=>m.key===permissionModule(key))?.enabled===false;
     const checked=editControl(node('input','form-check-input'),'can_defaults',key);checked.type='checkbox';checked.id=id;checked.checked=v===true;checked.dataset.permissionFocus=id;
     if(disabledModule&&v!==true)checked.dataset.permissionLocked='true';
     const toggle=val=>{
      if(blocked()||!permitted('can_defaults')||(val===true&&disabledModule))return;
      setPatch(ruleChanges,pair(scope,role),key,val,ruleOriginal(scope,role,key));paint();checkpoint();
     };
     checked.onchange=()=>toggle(checked.checked);
     const switchLabel=node('label','form-check form-switch permission-hub-rule-toggle');
     switchLabel.append(checked,node('span','',describe(v,true)));controls.append(switchLabel);
     if(v!==null)controls.append(editControl(button('미설정으로',()=>toggle(null),id+'-clear','btn btn-outline-secondary btn-sm'),'can_defaults',key));
     if(disabledModule)title.append(badge('조합 사용 중지'));
     row.append(title,controls);card.append(row);
    }
    host.append(card);
   }
  }
  function drawDefaults(){
   rolePills.replaceChildren();
   defaultNote.hidden=data.can_defaults===true;
   for(const role of coreRoles){
    const b=queryControl(button(roleLabel(role),()=>{if(!blocked()){selectedRole=role;paint();}},'role:'+role,'permission-hub-role'));
    b.setAttribute('aria-pressed',String(selectedRole===role));rolePills.append(b);
   }
   drawRules(defaultGrid,'role',selectedRole,'default');
   advancedContents.replaceChildren();
   if(!advancedOpen)return;
   const toolbar=node('div','permission-hub-inline-actions'),scope=select([['position','직급별 예외 규칙'],['role','추가 역할']],'고급 규칙 구분','advanced-scope');
   scope.value=advancedScope;scope.onchange=()=>{advancedScope=scope.value;advancedTarget='';paint();};toolbar.append(scope);
   const keys=uniq([...(advancedScope==='position'?data.positions: ['manager','chairman']),
    ...data.employees.map(e=>advancedScope==='role'?e.role:e.position),...data.rules.filter(r=>r.scope===advancedScope).map(r=>r.role)])
    .filter(k=>advancedScope!=='role'||!coreRoles.includes(k)).sort((a,b)=>a.localeCompare(b,'ko'));
   if(!keys.includes(advancedTarget))advancedTarget=keys[0]||'';
   if(advancedTarget){
    const which=select(keys.map(k=>[k,advancedScope==='role'?roleLabel(k):k]),advancedScope==='role'?'추가 역할 선택':'직급 선택','advanced-target');
    which.value=advancedTarget;which.onchange=()=>{advancedTarget=which.value;paint();};toolbar.append(which);
   }
   advancedContents.append(toolbar);
   if(!advancedTarget){advancedContents.append(node('p','text-secondary mb-0','등록된 직급이 없습니다.'));return;}
   const grid=node('div','permission-hub-grid');advancedContents.append(grid);drawRules(grid,advancedScope,advancedTarget,'advanced');
  }
  function paint(){
   const previous=document.activeElement?.dataset.permissionFocus;
   for(const [k,pane]of Object.entries(panels)){
    const on=k===mode;pane.hidden=!on||!data;
    tabButtons[k].setAttribute('aria-selected',String(on));tabButtons[k].tabIndex=on?0:-1;
   }
   if(data){
    if(mode==='staff'){drawPeople();drawEmployee();}
    else drawDefaults();
   }else{
    people.replaceChildren();employeePanel.replaceChildren();rolePills.replaceChildren();defaultGrid.replaceChildren();advancedContents.replaceChildren();
   }
   lock();
   if(previous){
    const next=[...container.querySelectorAll('[data-permission-focus]')].find(n=>n.dataset.permissionFocus===previous&&n.getClientRects().length&&!n.disabled);
    if(next&&next!==document.activeElement)next.focus({preventScroll:true});
   }
  }
  async function rpc(name,args,signal){
   let q=client.rpc(name,args);if(signal&&typeof q.abortSignal==='function')q=q.abortSignal(signal);
   const r=await q;if(r.error)throw r.error;return r.data;
  }
  function checkedConfig(value){
   if(!value||typeof value.revision!=='string'||!value.revision||!['rules','employees','modules','overrides'].every(k=>Array.isArray(value[k])))throw Error('PERMISSION_CONFIG_INVALID');
   return {...value,positions:Array.isArray(value.positions)?value.positions:[]};
  }
  function rebase(){
   for(const [id,patch]of employeeChanges){if(!data.employees.some(e=>e.id===id))continue;for(const [key,v]of patch)if(v===employeeOriginal(id,key))patch.delete(key);if(!patch.size)employeeChanges.delete(id);}
   for(const [g,patch]of ruleChanges){const [scope,role]=JSON.parse(g);for(const [key,v]of patch)if(v===ruleOriginal(scope,role,key))patch.delete(key);if(!patch.size)ruleChanges.delete(g);}
   for(const id of adminChanges){const e=data.employees.find(x=>x.id===id);if(e&&recoveryRoles.has(e.role))adminChanges.delete(id);}
  }
  async function read(merge=false){
   if(blocked()||!ownerNow())return;
   if(ownerNow()!==owner){invalidate();owner=ownerNow();}
   const ticket=++epoch;const ctl=new AbortController();readAbort=ctl;stopGrantRead();grants.clear();
   reading=true;lock();status.textContent='현재 권한을 확인하고 있습니다.';
   const timer=setTimeout(()=>ctl.abort(),15000);
   try{
    const next=checkedConfig(await rpc('erp_permission_config',{p_action:'get'},ctl.signal));
    if(!current(ticket))return;
    data=next;known=true;revisionConflict=false;
    if(merge)rebase();
    if(firstPick){selectedEmployee=requested?data.employees.find(e=>e.id===requested)?.id||'':data.employees[0]?.id||'';firstPick=false;}
    else if(selectedEmployee&&!selected())selectedEmployee='';
    status.textContent=dirty()?'작성 중인 변경은 유지했습니다.':'최신 권한을 불러왔습니다.';
   }catch(error){if(current(ticket)){
    if(error?.code==='42501'){invalidate();status.textContent='현재 권한 관리 화면을 사용할 수 없습니다.';}
    else{known=false;status.textContent='권한을 확인하지 못했습니다. 최신 권한 확인을 눌러 다시 시도해 주세요.';}
   }}
   finally{clearTimeout(timer);if(current(ticket)){readAbort=null;reading=false;paint();checkpoint();}}
  }
  function cancel(){
   if(blocked()||!dirty())return;
   employeeChanges.clear();ruleChanges.clear();adminChanges.clear();
   status.textContent=revisionConflict?'변경을 취소했습니다. 최신 권한을 다시 확인해 주세요.':'변경을 취소했습니다.';
   paint();checkpoint();
  }
  function plan(missing){
   const jobs=[];
   const targets=[...adminChanges].filter(id=>!missing.has(id)).sort();
   if(targets.length&&(!permitted('can_admins')||targets.some(id=>!data.employees.find(e=>e.id===id&&e.can_admin_target===true))))throw Error('TARGET_CHANGED');
   for(let i=0;i<targets.length;i+=100){
    const ids=targets.slice(i,i+100);
    jobs.push({op:{p_action:'admins',p_targets:ids},amount:ids.length,deleteApplied:()=>ids.forEach(id=>adminChanges.delete(id)),
     lines:ids.map(id=>data.employees.find(e=>e.id===id).name+': 전체 관리자로 지정')});
   }
   for(const [g,patch]of ruleChanges){
    const [scope,role]=JSON.parse(g);
    if(!permitted('can_defaults')||[...patch].some(([key,v])=>v===true&&data.modules.find(m=>m.key===permissionModule(key))?.enabled===false))throw Error('TARGET_CHANGED');
    jobs.push({op:{p_action:'defaults',p_scope:scope,p_role:role,p_rules:Object.fromEntries(patch)},amount:patch.size,deleteApplied:()=>ruleChanges.delete(g),
     lines:[(scope==='role'?roleLabel(role):role)+' 기본 권한',...[...patch].map(([k,v])=>(labels[k]||k)+': '+describe(ruleOriginal(scope,role,k),true)+' → '+describe(v,true))]});
   }
   const employeeId=String(options.actorEmployeeId||'');
   const changedEmployees=[...employeeChanges].sort(([a],[b])=>Number(a===employeeId)-Number(b===employeeId));
   for(const [id,patch]of changedEmployees){
    if(missing.has(id))continue;
    const employee=data.employees.find(e=>e.id===id);
    if(!permitted('can_bulk')||!employee||[...patch].some(([k,v])=>!data.modules.some(m=>m.key===k&&(v!==true||m.enabled!==false))))throw Error('TARGET_CHANGED');
    jobs.push({op:{p_action:'bulk',p_targets:[id],p_access:Object.fromEntries(patch)},amount:patch.size,deleteApplied:()=>employeeChanges.delete(id),
     lines:[employee.name+' 직원별 권한',...[...patch].map(([k,v])=>(data.modules.find(m=>m.key===k)?.label||k)+': '+describe(employeeOriginal(id,k))+' → '+describe(v))]});
   }
   return jobs;
  }
  async function commit(){
   if(blocked()||!known||revisionConflict||!dirty())return;
   const ticket=epoch;let jobs;
   // A refreshed roster can drop an employee while other staff edits remain valid.
   // Exclude only missing targets and only after the user accepts the updated summary.
   const roster=new Set(data.employees.map(e=>e.id));
   const missing=new Set([...employeeChanges.keys(),...adminChanges].filter(id=>!roster.has(id)));
   try{jobs=plan(missing);}catch(_){status.textContent='변경 권한 또는 대상이 달라졌습니다. 최신 권한을 확인한 뒤 다시 검토해 주세요.';return;}
   let accept=false;confirming=true;lock();
   const question=!missing.size?'아래 권한 변경을 저장할까요?'
     :jobs.length?'재직 목록에서 빠진 직원 '+missing.size+'명의 변경은 제외하고 아래 권한 변경만 저장할까요?'
     :'재직 목록에서 빠진 직원 '+missing.size+'명의 변경만 남았습니다. 이 변경을 취소할까요?';
   try{accept=await root.CoopDialog.confirm(question+'\n\n'+jobs.map(job=>job.lines.join('\n')).join('\n\n'));}
   catch(_){if(current(ticket))status.textContent='변경 내용을 확인하지 못했습니다.';}
   finally{if(current(ticket)){confirming=false;lock();}}
   if(!accept||!current(ticket))return;
   for(const id of missing){employeeChanges.delete(id);adminChanges.delete(id);}
   if(!jobs.length){status.textContent='변경을 취소했습니다.';paint();checkpoint();return;}
   writing=true;lock();stopGrantRead();grants.clear();
   status.textContent='변경한 권한을 저장하고 있습니다.';
   let applied=0;
   try{
    for(const job of jobs){
     if(!current(ticket))return;
     const next=checkedConfig(await rpc('erp_permission_config',{...job.op,p_revision:data.revision}));
     if(!current(ticket))return;
     data=next;job.deleteApplied();applied+=job.amount;
    }
    status.textContent='업무 권한을 저장했습니다.';
   }catch(e){
    if(current(ticket)){
     // A full screen denial (unlike a single operation denial) invalidates
     // the same roster and rule snapshot as a denied config read.
     if(e?.code==='42501'&&e.message==='PERMISSION_SETTINGS_DENIED'){
      invalidate();
      status.textContent=(applied?applied+'건은 저장됐습니다. ':'')+'현재 권한 관리 화면을 사용할 수 없습니다.';
      return;
     }
     known=false;revisionConflict=e?.code==='PT409';
     const prefix=applied?applied+'건은 저장됐습니다. ':'';
     status.textContent=prefix+(revisionConflict?'다른 담당자가 권한을 변경했습니다. 남은 입력은 유지됩니다. 최신 권한을 확인한 뒤 다시 검토해 주세요.':
      '저장 결과를 확인하지 못했습니다. 남은 입력은 유지됩니다. 최신 권한 확인으로 상태를 확인해 주세요.');
    }
   }finally{if(current(ticket)){writing=false;paint();checkpoint();}}
  }
  function invalidate(){
   ++epoch;readAbort?.abort();readAbort=null;stopGrantRead();grants.clear();known=false;data=null;reading=false;writing=false;confirming=false;revisionConflict=false;
   employeeChanges.clear();ruleChanges.clear();adminChanges.clear();firstPick=true;selectedEmployee='';advancedOpen=false;advanced.open=false;
   status.textContent='현재 계정의 권한을 다시 확인해 주세요.';paint();
  }
  const controller={read,dirty,writing:()=>reading||writing,busy:()=>reading||writing||dirty(),needsLeaveProtection:()=>writing||dirty(),invalidate};
  container.permissionController=controller;controllers.add(controller);paint();
  return controller;
 }
 root.addEventListener('beforeunload',e=>{if([...controllers].some(c=>c.needsLeaveProtection())){e.preventDefault();e.returnValue='';}});
 root.ERPPermissionSettings=Object.freeze({mount,busy:()=>[...controllers].some(c=>c.busy()),invalidate:()=>controllers.forEach(c=>c.invalidate()),catalog,permissionModule,version:'2.0.2'});
})(window);
