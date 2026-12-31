/* 시청 변경신고 0.16.7: 임원 이력 연결 및 출력 전 변경 확인. */
(function(){
 'use strict';
 const M=window.CoopRegistryModel,$=id=>document.getElementById(id),form=$('registryForm');
 window.ERPCorporateNumber?.bind($('outputCorporateNumber'));
 const common=[['applicant','성명',''],['applicantBirth','생년월일',''],['applicantAddress','주소',''],['applicantPhone','전화번호',''],['companyName','조합명','company_name'],['companyPhone','조합 연락처','company_contact_phone'],['officeAddress','주사무소','company_address'],['chairName','이사장 성명','chairman_name'],['chairPhone','이사장 전화번호',''],['companyEmail','이사장 전자우편주소',''],['chairAddress','이사장 주소','']];
 let preparingModel=null,corporateLoaded=null,reportedMembers=null,numeric=null,registryDocuments=null,priorBasis=null,resignation=null,resignationLoad=null;
 let resignationAssetAttempt=0;
 let client,owner='',coop='',authorized=false,visit=0,edited=0,busy=false,task=0,preview=null,basis=null,baseline=null,chair=null,pinFinish=null,outputController=null,outputCleanup=null,pinCloses=0,pinEnterHeld=false,pinComposing=false,pinCommitting=false,currentUnit=null,applicantChoice=null,applicantChoiceVersion=0;
 const route=new URLSearchParams(location.search),officialFromRoute=route.get('official')||'';let usedOfficialRoute=false,applicantsLoaded=false,annualLoaded=false;
 const annualSelected=()=>!!form.querySelector('[name=kind]:checked:is([value=capital],[value=members])');
 const flights=new Map(),fieldEdits=new Map(),outputs=new Set(),autoValues=new Map(),manualMemberDrafts=new Map();let profile={},officials=[],documents=[],histories=[],officerChanges={},sourceState={},employees=[],selectedApplicant=null,activityState='unloaded',activityAsOf='',sourcesLoaded=false,manualMemberYear='',activityBasis=null;
 const text=(id,value)=>{$(id).textContent=String(value||'');};
 const visible=()=>!window.frameElement?.hidden;
 const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
 function cancelResignationLoad(){
  const job=resignationLoad;resignationLoad=null;job?.abort();
 }
 function syncResignationVisibility(){
  const section=$('registryResignation'),open=!!form.querySelector('[name=kind][value=resignation]:checked');
  section.hidden=!open;
  if(resignation){resignation.show(open);return;}
  if(!open||!authorized||!visible()){cancelResignationLoad();return;}
  if(resignationLoad||!$('resignationRetry').hidden)return;
  const s=document.createElement('script');s.src='registry_resignation_v2.js?v=20261206-read-recovery-1';s.integrity='sha384-72uPrboR6bYl56f/sVJNzIPREWn2y7NmDQ+h2joC1HL1duF8p8XdIQdyxSFUH6z4';s.crossOrigin='anonymous';
  // Removing a script element does not always cancel the browser's pending fetch.
  // A retry needs its own URL; the same SRI digest still applies.
  if(resignationAssetAttempt++)s.src += '&retry='+resignationAssetAttempt;
  const job=resignationLoad=new AbortController(),retry=$('resignationRetry');
  const current=()=>resignationLoad===job&&!section.hidden&&authorized&&visible();
  text('resignationStatus','사임 입력 화면을 불러오고 있습니다.');
  void window.ERPReadDeadline.run(signal=>new Promise((resolve,reject)=>{
   const finish=error=>{
    signal.removeEventListener('abort',abort);s.onload=s.onerror=null;
    if(error){s.remove();reject(error);}else resolve();
   };
   const abort=()=>finish(Error('LOAD_CANCELLED'));
   signal.addEventListener('abort',abort,{once:true});
   s.onload=()=>finish();s.onerror=()=>finish(Error('LOAD_FAILED'));
   document.head.append(s);
  }),{signal:job.signal}).then(()=>{
   if(!current())return;
   resignation=window.CoopRegistryResignation.attach({client:()=>client,
    context:()=>({owner,coop,authorized,visible:visible()}),requested:()=>usedOfficialRoute||!/^\d+$/.test(officialFromRoute)?'':officialFromRoute,entryUsed:()=>{usedOfficialRoute=true;},onElectionChange:light,onChange:()=>{
     const r=resignation?.snapshot();
     const target=resignation?.target();
     if(r&&target?.status!=='active'&&String(chair?.officialId||'')===r.officialId){
      chair=null;
      for(const key of ['chairName','chairPhone','chairAddress','companyEmail'])put(key,'');
      void basics();
     }
     edited++;cancelSensitive();syncSources(true);
    }});
   syncResignationVisibility();
  }).catch(error=>{
   if(!current())return;
   text('resignationStatus',error.code==='ERP_READ_TIMEOUT'?'사임 입력 화면을 불러오는 시간이 초과되었습니다.':'사임 입력 화면을 불러오지 못했습니다.');
   retry.textContent='다시 열기';retry.disabled=false;retry.hidden=false;
   retry.onclick=()=>{retry.hidden=true;syncResignationVisibility();};
  }).finally(()=>{if(resignationLoad===job)resignationLoad=null;});
 }
 function field(id,label,type='text'){const n=document.createElement('label');n.textContent=label;const input=document.createElement(type==='textarea'?'textarea':'input');input.id=id;if(id==='applicantPhone')input.dataset.phone='';if(type!=='textarea')input.type=type;input.autocomplete='off';if(type==='text')input.maxLength=4000;n.append(input);return n;}
 for(const [key,label]of Object.entries(M.kinds)){const n=document.createElement('label'),i=document.createElement('input');i.type='checkbox';i.value=key;i.name='kind';n.append(i,document.createTextNode(label));$('changeKinds').append(n);}
 for(const [id,label]of common){if(id.startsWith('applicant'))$('applicantFields').append(field(id,label));else{const box=document.createElement('div'),name=document.createElement('span'),value=document.createElement('output');box.className='registry-value';name.textContent=label;value.id=id;box.append(name,value);$('commonFields').append(box);}}
 for(const id of ['officeAddress','chairAddress'])$(id).parentElement.classList.add('wide');
 for(const [key,label]of M.fieldRows.filter(x=>!['capital','members'].includes(x[0]))){const box=document.createElement('div');box.className='change-row';box.dataset.change=key;const h=document.createElement('h3');h.textContent=label;const grid=document.createElement('div');grid.className='grid';grid.append(field(key+'Before','변경 전 · '+label,'textarea'),field(key+'After','변경 후 · '+label,'textarea'));box.append(h,grid);$('changeFields').append(box);$(key+'Before').readOnly=true;$(key+'Before').placeholder='ERP 이전 정보 확인 필요';$(key+'After').readOnly=true;}
 function selectField(id,label,parent){const box=document.createElement('label'),n=document.createElement('select');box.textContent=label;n.id=id;box.append(n);parent.append(box);return n;}
 for(const kind of ['appointment','renewal','retirement'])selectField('official_'+kind,M.kinds[kind]+' · ERP 처리 이력',$('officialSources'));
 for(const [id,label]of [['history_name','조합명 변경 이력'],['history_office','주소 변경 이력'],['history_chair','이사장 변경 이력'],['history_chairAddress','이사장 주소 변경 이력'],['beforeDocument','변경 전 정관'],['afterDocument','변경 후 정관']])selectField(id,label,$('sourceFields'));
 for(const [prefix,label]of [['before','변경 전'],['increase','당기 증가'],['decrease','당기 감소'],['after','기말']]){const row=document.createElement('div');row.className='capital-row';const name=document.createElement('strong');name.textContent=label;row.append(name);for(const [suffix,caption]of [['Members','조합원 수'],['Shares','출자좌수'],['Capital','출자금(원)']]){const n=field(prefix+suffix,label+' '+caption);n.lastChild.inputMode='numeric';if(suffix==='Capital')n.lastChild.setAttribute('data-number-group','');n.lastChild.placeholder='확인 필요';row.append(n);}$('capitalFields').append(row);}
 function corporateForOutput(){const value=$('outputCorporateNumber').value.trim();return /^\d{6}-?\d{7}$/.test(value)?value.replace('-',''):value;}
 function corporatePresentation(){const value=$('outputCorporateNumber').value.trim(),valid=/^\d{6}-?\d{7}$/.test(value);$('outputCorporateNumber').setAttribute('aria-invalid',String(!!value&&!valid));text('outputCorporateStatus',!value||valid?'':/^\d{3}-?\d{2}-?\d{5}$/.test(value)?'사업자등록번호가 아니라 13자리 법인등록번호를 입력해 주세요.':'법인등록번호 13자리를 입력해 주세요.');}
 function reporterFields(){return {reporterName:chair?.name||'',reporterBirth:chair?.birth_date||'',reporterAddress:chair?.address||'',reporterPhone:chair?.phone||'',reporterMemberId:chair?.member_id||'',reporterBirthFromSecure:!!chair&&!chair.birth_date};}
 function raw(includeDocuments=true){const r={};for(const n of form.querySelectorAll('input[id]:not([data-resignation-control]),select[id]:not([data-resignation-control]),textarea[id]:not([data-resignation-control])'))r[n.id]=n.type==='checkbox'?n.checked:n.value;r.kinds=[...form.querySelectorAll('[name=kind]:checked')].map(n=>n.value);for(const[id]of common)if(!id.startsWith('applicant'))r[id]=$(id).value;Object.assign(r,reporterFields());r.coopId=coop;r.corporateNumber=corporateForOutput();delete r.outputCorporateNumber;r.applicantType='person';if(r.kinds.includes('resignation')){r.official_resignation=$('official_resignation').value;r.resignationCase=resignation?.snapshot()||null;r.resignationTarget=resignation?.target()||null;r.resignationLegacy=!!resignation?.legacy();}r.officerChanges=officerChanges;r.sourceState=sourceState;r.chairMemberId=chair?.member_id||'';r.applicantBirthFromSecure=!!selectedApplicant&&selectedApplicant.member_id===chair?.member_id&&!!chair&&r.applicantType==='person'&&!r.applicantBirth&&r.applicant===chair.name&&r.applicantAddress===chair.address&&r.applicantPhone===ERPNumberInput.phone(chair.phone);r.applicantMemberId=selectedApplicant?.member_id||'';r.applicantIsChair=!!chair&&!!selectedApplicant&&selectedApplicant.member_id===chair.member_id&&r.applicant===chair.name&&r.applicantAddress===chair.address&&r.applicantPhone===(chair.phone||'');r.manualMembersYear=manualMemberYear;r.activityMemberValues=activityBasis;r.activityState=activityState;r.membershipSource=$('manualMembers').checked?'manual':'erp';r.asOf=basis?.cutoff||activityAsOf;r.capitalSourceYear=basis?basis.reportYear:'';r.priorReportState=priorBasis?.snapshot().ready?'ready':'unconfirmed';r.unitSource=currentUnit&&currentUnit.owner===owner&&currentUnit.coop===coop&&Number(String(r.unit).replace(/,/g,''))===currentUnit.value?'erp_current':'entered';Object.assign(r,reportedMembers?.snapshot()||{reportedBaseline:null,reportedBaselineState:'unloaded',reportedBaselineDirty:false});r.registryValues=numeric?.snapshot()||{ready:false,pending:false,dirty:false,values:{}};if(numeric)Object.assign(r,r.registryValues.values);if(includeDocuments&&registryDocuments)r.documentBundle=registryDocuments.snapshot();return r;}
 const signatureOf=value=>{const {coopId,capitalSourceYear,unitSource,sourceState,applicantBirthFromSecure,activityState,asOf,membershipSource,manualMembersYear,activityMemberValues,reportedBaseline,reportedBaselineState,reportedBaselineDirty,reportedMembersInput,registryValues,priorReportState,...inputs}=value;if(inputs.documentBundle)inputs.documentBundle={revision:inputs.documentBundle.revision,businessYear:inputs.documentBundle.businessYear};if((value.kinds||[]).some(k=>k==='capital'||k==='members'))inputs.reportedMembersInput=reportedMembersInput;for(const id of window.RegistryValueOverrides?.ids||[])if(Object.hasOwn(inputs,id))try{inputs[id]=M.number(inputs[id]);}catch{}return JSON.stringify(inputs);};
 const signature=()=>signatureOf(raw());
 const draftSignature=value=>{const{corporateNumber,resignationCase,resignationTarget,resignationLegacy,official_resignation,...draft}=value;if(draft.documentBundle)draft.documentBundle={...draft.documentBundle,revision:draft.documentBundle.draftKey};return signatureOf(draft);};
 const hasDraft=()=>!!baseline&&draftSignature(raw())!==draftSignature(baseline)||!!reportedMembers?.snapshot().reportedBaselineDirty||!!numeric?.snapshot().dirty||!!resignation?.dirty();
 function restoreBaseline(){if(!baseline)return;for(const n of form.querySelectorAll('input[id],select[id],textarea[id]')){if(n.matches("[data-resignation-control]"))continue;if(n.type==='checkbox')n.checked=!!baseline[n.id];else n.value=baseline[n.id]??'';}for(const n of form.querySelectorAll('[name=kind]'))n.checked=baseline.kinds.includes(n.value);}
 function clearOutputs(){window.CoopRegistryPreviewSheets?.clear($('registryPreviewSheets'));for(const out of [...outputs])out.clear(true);}
 function cancelSensitive(keepOutput=false){for(const key of ['previewBirth','previewBirthStatus','previewMaterials','secureStatus']){const op=flights.get(key);if(op){op.controller.abort();flights.delete(key);}}if(preparingModel?.input)preparingModel.input.corporateNumber='';outputController?.abort();outputCleanup?.();outputController=null;outputCleanup=null;if(pinFinish)pinFinish(null);$('securePin').value='';if(!keepOutput)clearOutputs();}
 function invalidatePreview(){clearOutputs();$('closePreview').hidden=true;if(preview){URL.revokeObjectURL(preview.url);preview.bytes?.fill(0);}preview=null;$('pdfPreview').removeAttribute('src');$('pdfPreview').hidden=true;$('download').disabled=true;$('print').disabled=true;$('printHint').hidden=true;}
 function syncPeriod(){try{const p=M.period($('reportYear').value);$('fiscalEnd').value=p.end;$('beforeDate').value=p.before;$('beforeLabel').value='직전 신고';$('targetPeriod').value=p.start+' ~ '+p.end;}catch(_){for(const id of ['fiscalEnd','beforeDate','targetPeriod'])$(id).value='';}}
 function light(){syncResignationVisibility();text('reporterName',chair?.name||'ERP 정보 확인 필요');$('proxyFields').hidden=$('submissionMode').value!=='proxy';const r=raw(),k=new Set(r.kinds),flags=M.changeScope(r),annual=k.has('capital')||k.has('members');const needsHistory=M.needsLegacySources(r),resolution=M.cityResolution(r);$('loadSources').hidden=$('sourceStatus').hidden=!needsHistory;$('resolutionRequired').parentElement.hidden=resolution.mode!=='manual';const election=k.has('resignation')?resignation?.election():null;const seats=election?' 남는 이사 '+election.directors+'명·감사 '+election.auditors+'명(정관 최저 '+election.minimum.directors+'명·'+election.minimum.auditors+'명).':'';text('resolutionStatus',[resolution.text,election?.requiresElection?'사임 후 정관의 최저 인원에 미달해 보궐선거가 필요합니다.':'',seats,k.has('resignation')&&resignation?.electionChecked()&&!election?'정관 최저 인원을 확인해 주세요.':''].filter(Boolean).join(' '));text('reportedMembershipNote','');$('reportedMembershipNote').hidden=true;text('reportedComparisonStatus','');$('reportedComparisonStatus').hidden=true;$('capitalSection').hidden=$('annualPeriodBox').hidden=!annual;
  text('registryBasicsSummary',[$('companyName').value,chair?.name,chair?.phone].filter(Boolean).join(' · '));
  for(const b of form.querySelectorAll('[data-submission-mode]'))b.setAttribute('aria-pressed',String(b.dataset.submissionMode===r.submissionMode));
  const blockers=[...(!k.size?['변경 유형 선택']:[]),...(resignation?.blocked()?[resignation.blocked()]:[]),...(authorized&&k.size&&!chair?['현재 이사장 연결']:[])];
  if(k.size&&chair&&baseline){try{const ready=M.model({...r,...(r.reporterBirthFromSecure?{reporterBirth:'1900-01-01',reporterBirthFromSecure:false}:{}),...(r.applicantBirthFromSecure?{applicantBirth:'1900-01-01',applicantBirthFromSecure:false}:{})});blockers.push(...ready.missing.filter(m=>!blockers.includes(m)),...ready.warnings,...(registryDocuments?.snapshot().missing||[]));}catch(error){blockers.push(error.message||'입력 항목');}}
  const readiness=$('registryReadiness');readiness.dataset.tone=blockers.length?'warn':'info';text('registryReadiness',blockers.length?'출력 전 확인 필요: '+[...new Set(blockers)].join(' · '):'✓ 출력 준비 완료');
  const ext=$('registryExternalFiles'),files=k.size?['법인 등기사항증명서 · 행정정보 공동이용에 동의하지 않은 경우',...(window.CoopRegistryDocumentsModel?.requirements(r).filter(x=>x.mode==='external').map(x=>x.label)||[])]:[];
  ext.hidden=!files.length;ext.querySelector('span').textContent=files.join(' / ');$('manualMembersOption').hidden=activityState!=='review_required'&&!r.manualMembers&&!manualMemberDrafts.has($('reportYear').value);$('afterMembers').readOnly=numeric?false:!!r.manualMembers;const active={name:k.has('name'),purpose:k.has('purpose'),chair:k.has('chair'),articles:k.has('articles')||flags.unitReduced||flags.businessAccountingChanged,office:k.has('office'),officers:['appointment','renewal','retirement','resignation'].some(x=>k.has(x)),chairAddress:k.has('chairAddress')};
  $('changeSection').hidden=!Object.values(active).some(Boolean);for(const n of $('changeFields').children)n.hidden=!active[n.dataset.change];for(const key of ['name','office','chair','chairAddress'])$('history_'+key).parentElement.hidden=!active[key];for(const id of ['beforeDocument','afterDocument'])$(id).parentElement.hidden=!(active.name||active.purpose||active.articles);$('businessAccountingChanged').parentElement.hidden=!(k.has('purpose')||k.has('articles'));$('unitReduced').parentElement.hidden=!k.has('capital');$('officeDecision').parentElement.hidden=!k.has('office');
  const provisional=M.date(r.fiscalEnd)&&r.fiscalEnd>today();$('fiscalEnd').parentElement.firstChild.nodeValue=provisional?'대상연도 말 · 미확정':'기말 기준일';const strong=$('capitalFields').lastElementChild?.querySelector('strong');if(strong)strong.textContent=provisional?'현재 집계 · 기말 미확정':'기말';for(const [id,label]of [['afterMembers','조합원 수'],['afterShares','출자좌수'],['afterCapital','출자금(원)']])$(id).parentElement.firstChild.nodeValue=(provisional?'현재 집계 ':'기말 ')+label;$('manualMembersOption').lastChild.nodeValue='확인한 조합원 수 직접 입력'+(r.manualMembers&&manualMemberYear?' · '+manualMemberYear+'년 신고 기준':'');
  text('deadlineStatus',annual&&M.date(r.fiscalEnd)?'대상연도: '+r.fiscalEnd.slice(0,4)+'년 · '+(provisional?'연말 미확정 · ':'기말 기준일: ')+r.fiscalEnd+' · 신고 기한: '+M.deadline(r.fiscalEnd):'');text('reportedYearLabel',(Number(r.reportYear)-2)+'년 기말 신고 인원');for(const [i,section]of [...form.querySelectorAll(':scope > section')].filter(n=>!n.hidden).entries()){const h=section.querySelector('h2');if(h)h.textContent=(i+1)+'. '+h.textContent.replace(/^\d+\.\s*/,'');}text('rosterHint',M.date(r.fiscalEnd)?'시청 제출용 명부 · '+r.fiscalEnd.slice(0,4)+'년 말'+(provisional?' (아직 확정 전)':''):'');if(registryDocuments){$('attachmentList').hidden=true;registryDocuments.sync();}else try{const m=M.model(r);$('attachmentList').replaceChildren(...m.attachments.map(a=>{const p=document.createElement('p');p.textContent=a.group+' · '+a.text;return p;}));}catch(_){} }

 function leave(){form.querySelector('[data-resolution]')?.remove();cancelResignationLoad();resignation?.leave();priorBasis?.leave();cancelApplicantChoice();registryDocuments?.leave();reportedMembers?.leave();numeric?.leave();corporateLoaded=null;$('outputCorporateNumber').value='';corporatePresentation();visit++;task++;busy=false;for(const op of flights.values())op.controller.abort();flights.clear();cancelSensitive();invalidatePreview();$('preview').disabled=false;}
 function deactivate(message,clear=false){leave();authorized=false;basis=null;form.hidden=true;$('retryAccess').hidden=false;text('pageStatus',message);if(clear){resignation?.leave(true);priorBasis?.leave(true);registryDocuments?.clear();reportedMembers?.leave(true);numeric?.leave(true);form.reset();baseline=null;fieldEdits.clear();edited=0;owner='';coop='';chair=null;currentUnit=null;autoValues.clear();manualMemberDrafts.clear();profile={};officials=[];documents=[];histories=[];sourceState={};employees=[];applicantsLoaded=false;annualLoaded=false;selectedApplicant=null;manualMemberYear='';activityBasis=null;activityState='unloaded';activityAsOf='';sourcesLoaded=false;$('applicantEmployee').replaceChildren(new Option('선택하지 않음 · 직접 입력',''));for(const[id]of common)if(!id.startsWith('applicant'))$(id).value='';}}
 async function access(){const v=visit;const gate=await window.ErpRuntimeGuard.requireUser(client,{redirectUrl:'index.html',alertFn:m=>{if(v===visit)text('pageStatus',m);}});if(v!==visit)throw Error('화면이 바뀌었습니다. 현재 화면에서 다시 확인해 주세요.');if(!gate.ok){deactivate('로그인을 확인해 주세요.');throw Error('로그인을 확인해 주세요.');}const result=await window.ErpRuntimeGuard.enforce(client,{moduleKey:'member_admin',moduleLabel:'등기 업무',redirectUrl:'index.html',alertFn:m=>{if(v===visit)text('pageStatus',m);}});if(v!==visit)throw Error('화면이 바뀌었습니다. 현재 화면에서 다시 확인해 주세요.');if(!result.ok||!M.access(result.runtime)){deactivate('조합원 관리 권한과 조합 연결을 확인해 주세요.');throw Error('조합원 관리 권한과 조합 연결을 확인해 주세요.');}const auth=gate.authUser?.id;if(!auth)throw Error('로그인 주체를 확인하지 못했습니다.');if(owner&&(owner!==auth||coop!==result.runtime.coop_id)){deactivate('로그인 주체 또는 조합이 변경되었습니다.',true);throw Error('화면을 다시 열어 주세요.');}owner=auth;coop=result.runtime.coop_id;authorized=true;form.hidden=false;$('retryAccess').hidden=true;text('pageStatus','');registryDocuments?.sync();return result.runtime;}
 function read(kind,work){if(flights.has(kind))return flights.get(kind).promise;const op={owner,coop,visit,controller:new AbortController()};const current=()=>flights.get(kind)===op&&authorized&&op.owner===owner&&op.coop===coop&&op.visit===visit&&!op.controller.signal.aborted&&visible();op.promise=(async()=>{let timer;try{return await Promise.race([work(op,current),new Promise((_,reject)=>{timer=setTimeout(()=>{op.controller.abort();reject(Error('조회가 지연되고 있습니다. 같은 버튼으로 다시 확인해 주세요.'));},15000);})]);}finally{clearTimeout(timer);if(flights.get(kind)===op)flights.delete(kind);}})();flights.set(kind,op);return op.promise;}
 async function lookupChair(signal,expectedCoop){
  const result=await client.from('coop_officials').select('id,coop_id,member_id,name,role,status,term_start_date,term_end_date,real_end_date').eq('coop_id',expectedCoop).eq('role','이사장').in('status',['active','resignation_pending']).abortSignal(signal);
  if(result.error||!Array.isArray(result.data)||result.data.some(r=>r.coop_id!==expectedCoop))throw Error('ERP 이사장 연결을 확인하지 못했습니다.');
  const day=today(),active=result.data.filter(r=>r.status==='active'&&(!r.term_start_date||r.term_start_date<=day)&&(!r.real_end_date||r.real_end_date>=day)&&(!r.term_end_date||r.term_end_date>=day));
  if(!active.length&&result.data.some(r=>r.status==='resignation_pending'))throw Error('후임 이사장을 임원 관리에 먼저 선임·등록한 뒤 시청 변경신고서와 변경 후 임원명부를 작성·출력할 수 있습니다.');
  if(active.length!==1||!active[0].member_id)throw Error('현재 이사장 한 명의 회원 연결을 ERP 임원 관리에서 확인해 주세요.');
  const m=await client.from('coop_members').select('id,coop_id,member_id,name,address,phone,email,birth_date,member_type,corp_number').eq('coop_id',expectedCoop).eq('member_id',active[0].member_id).limit(2).abortSignal(signal);
  if(m.error||!Array.isArray(m.data)||m.data.length!==1||m.data[0].coop_id!==expectedCoop||m.data[0].member_id!==active[0].member_id||!m.data[0].address||!m.data[0].name)throw Error('ERP 이사장 회원정보·주소 연결을 확인해 주세요.');
  if(active[0].name&&active[0].name.trim()!==m.data[0].name.trim())throw Error('이사장 임원정보와 회원정보가 다릅니다. ERP에서 확인해 주세요.');return {...m.data[0],officialId:active[0].id};
 }
 function put(id,value,automatic=true){const n=$(id),v=String(value??'');if(!n)return;if(!n.readOnly&&fieldEdits.has(id)&&n.value!==baseline?.[id])return;const clean=n.value===baseline?.[id]||!n.value;n.value=v;if(automatic&&baseline&&clean)baseline[id]=v;}
 function applicantPresentation(){$('applicantBirth').placeholder=selectedApplicant?.member_id===chair?.member_id&&chair&&!$('applicantBirth').value?'출력 전 보안 확인 후 채움':'YYYY-MM-DD';}
 function cancelApplicantChoice(){applicantChoiceVersion++;applicantChoice=null;for(const[key,op]of flights)if(key.startsWith('applicant:')){op.controller.abort();flights.delete(key);}}
 function applicantValues(){return JSON.stringify(common.filter(([id])=>id.startsWith('applicant')).map(([id])=>$(id).value));}
 function isChairApplicant(value){return !!chair?.member_id&&value?.member_id===chair.member_id&&(!value.coop_id||value.coop_id===coop);}
 function cleanChairApplicant(saved){if(!isChairApplicant(saved.selected)&&!employees.some(e=>e.emp_id===saved.employee&&isChairApplicant(e)))return saved;const clean={...saved,selected:null,employee:''},selected=saved.selected;if(isChairApplicant(selected))for(const[id,key]of [['applicant','emp_name'],['applicantBirth','birth_date'],['applicantAddress','address'],['applicantPhone','phone']])if(saved[id]===(key==='phone'?ERPNumberInput.phone(selected[key]):String(selected[key]||'')))clean[id]='';return clean;}
 function pruneChairApplicants(){const saved={...Object.fromEntries(common.filter(([id])=>id.startsWith('applicant')).map(([id])=>[id,$(id).value])),selected:selectedApplicant,employee:$('applicantEmployee').value},clean=cleanChairApplicant(saved);if(clean!==saved){cancelApplicantChoice();for(const[id]of common.filter(([id])=>id.startsWith('applicant')))if(clean[id]!==saved[id]){$(id).value=clean[id]||'';if(baseline?.[id]===saved[id])baseline[id]=clean[id]||'';}selectedApplicant=null;cancelSensitive();invalidatePreview();}employees=employees.filter(e=>!isChairApplicant(e));const selected=clean.employee||'';$('applicantEmployee').replaceChildren(new Option('선택하지 않음 · 직접 입력',''),...employees.map(e=>new Option([e.emp_name,e.department,e.position].filter(Boolean).join(' · '),e.emp_id)));if(employees.some(e=>e.emp_id===selected))$('applicantEmployee').value=selected;applicantPresentation();}
 async function listApplicants(){if(busy||!authorized||$('submissionMode').value!=='proxy')return;$('loadApplicant').hidden=true;const v=visit;text('applicantStatus','ERP 직원 목록을 확인하고 있습니다.');try{await read('applicants',async(op,current)=>{await access();if(!current())return;const r=await client.rpc('erp_list_approval_employees').select('emp_id,emp_name,position,department').abortSignal(op.controller.signal);if(!current())return;if(r.error||!Array.isArray(r.data)||r.data.some(e=>!e.emp_id||!e.emp_name)||new Set(r.data.map(e=>e.emp_id)).size!==r.data.length)throw Error('직원 목록을 확인하지 못했습니다. 직접 입력하거나 같은 버튼으로 다시 확인해 주세요.');const found=await lookupChair(op.controller.signal,op.coop);if(!current())return;if(!chair||chair.member_id!==found.member_id||chair.id!==found.id)throw Error('현재 이사장 정보를 다시 불러와 주세요.');let links=[];for(let start=0;start<r.data.length;start+=100){const ids=r.data.slice(start,start+100).map(e=>e.emp_id),linked=await client.from('ref_employees').select('emp_id,coop_id,member_id').eq('coop_id',op.coop).in('emp_id',ids).limit(ids.length+1).abortSignal(op.controller.signal);if(!current())return;if(linked.error||!Array.isArray(linked.data)||linked.data.length!==ids.length||new Set(linked.data.map(e=>e.emp_id)).size!==ids.length||linked.data.some(e=>e.coop_id!==op.coop||!ids.includes(e.emp_id)||e.member_id!==null&&typeof e.member_id!=='string'))throw Error('직원의 회원 연결을 확인하지 못했습니다. 직접 입력하거나 같은 버튼으로 다시 확인해 주세요.');links.push(...linked.data);}if(chair?.member_id!==found.member_id||chair.id!==found.id)throw Error('현재 이사장 정보를 다시 불러와 주세요.');employees=r.data.map(e=>({...e,coop_id:op.coop,member_id:links.find(link=>link.emp_id===e.emp_id).member_id}));pruneChairApplicants();applicantsLoaded=true;text('applicantStatus',employees.length?'대리 제출할 직원을 선택하거나 직접 입력해 주세요.':'선택 가능한 직원이 없습니다. 대리 제출자 정보를 직접 입력해 주세요.');});}catch(e){if(visit===v&&authorized&&visible()&&$('submissionMode').value==='proxy')$('loadApplicant').hidden=false;if(authorized&&visit===v&&visible())text('applicantStatus',e.message);}}
 function chooseApplicant(){const id=$('applicantEmployee').value,e=employees.find(x=>x.emp_id===id),v=visit,initial=applicantValues();
  if(applicantChoice?.pending&&applicantChoice.id===id&&applicantChoice.visit===v&&applicantChoice.initial===initial)return applicantChoice.promise;
  cancelApplicantChoice();if(!id){selectedApplicant=null;applicantPresentation();return;}if(!e||busy||!authorized)return;
  const choice={id,visit:v,initial,version:applicantChoiceVersion,pending:true,previousApplicant:selectedApplicant};applicantChoice=choice;selectedApplicant=null;cancelSensitive();invalidatePreview();const currentInput=()=>applicantChoice===choice&&choice.version===applicantChoiceVersion&&authorized&&visit===v&&visible()&&$('applicantEmployee').value===id&&applicantValues()===initial&&employees.find(x=>x.emp_id===id)?.emp_name===e.emp_name;
  choice.promise=(async()=>{if(common.some(([key])=>key.startsWith('applicant')&&$(key).value)&&!await window.CoopDialog.confirm('작성한 대리 제출자 정보를 선택한 직원 정보로 바꿀까요?')){if(currentInput()){$('applicantEmployee').value=choice.previousApplicant?.emp_id||'';selectedApplicant=choice.previousApplicant;applicantPresentation();light();}return;}if(!currentInput())return;text('applicantStatus','선택한 직원 정보를 확인하고 있습니다.');try{await read('applicant:'+id,async(op,current)=>{await access();if(!current()||!currentInput())return;const r=await client.from('ref_employees').select('emp_id,emp_name,coop_id,address,phone,birth_date,member_id').eq('coop_id',op.coop).eq('emp_id',id).limit(2).abortSignal(op.controller.signal);if(!current()||!currentInput())return;let found=null;if(!r.error&&Array.isArray(r.data)&&r.data.length===1&&r.data[0].emp_id===id&&r.data[0].coop_id===op.coop&&r.data[0].emp_name===e.emp_name)found=r.data[0];if(isChairApplicant(found)){employees=employees.map(row=>row.emp_id===id?{...row,coop_id:op.coop,member_id:found.member_id}:row);pruneChairApplicants();text('applicantStatus','이사장은 직접 제출을 선택해 주세요.');return;}const vals={applicant:e.emp_name,applicantBirth:found?.birth_date,applicantAddress:found?.address,applicantPhone:found?.phone};for(const [key,value]of Object.entries(vals))$(key).value=value||'';selectedApplicant=found;applicantPresentation();text('applicantStatus',found?'선택한 직원의 등록정보를 불러왔습니다. 비어 있는 항목은 직접 입력해 주세요.':'직원 이름만 불러왔습니다. 현재 권한으로 확인되지 않은 연락처·주소·생년월일은 직접 입력해 주세요.');cancelSensitive();invalidatePreview();light();});}catch(error){if(currentInput())text('applicantStatus',error.message);}})().finally(()=>{choice.pending=false;if(applicantChoice===choice)applicantChoice=null;});return choice.promise;
 }

 async function corporate(){
  if(busy||!authorized)return;const v=visit,n=$('outputCorporateNumber'),initial=n.value,epoch=fieldEdits.get(n.id);
  try{await read('corporate',async(op,current)=>{await access();if(!current())return;
   const r=await client.rpc('member_city_corporate_identity').abortSignal(op.controller.signal);if(!current())return;
   if(r.error||r.data?.coop_id!==op.coop||typeof r.data.corporate_registration_number!=='string'||r.data.corporate_registration_number&&!/^[0-9]{13}$/.test(r.data.corporate_registration_number))throw Error('법인등록번호를 불러오지 못했습니다. ERP 정보 불러오기로 다시 확인해 주세요.');
   const number=r.data.corporate_registration_number,value=number?number.slice(0,6)+'-'+number.slice(6):'';
   if(n.value!==initial||fieldEdits.get(n.id)!==epoch||document.activeElement===n)return;
   if(initial&&!(corporateLoaded?.owner===owner&&corporateLoaded.coop===coop&&corporateLoaded.value===initial&&corporateLoaded.epoch===epoch))return;
   n.value=value;corporateLoaded={owner,coop,value,epoch};if(baseline)baseline.corporateNumber=number;corporatePresentation();invalidatePreview();light();
  });}catch(e){if(authorized&&visit===v&&visible())text('outputCorporateStatus',e.message);}
 }
 async function basics(){if(busy||!authorized)return;const v=visit;text('basicStatus','ERP 등록정보를 확인하고 있습니다.');try{await read('basics',async(op,current)=>{await access();if(!current())return;const keys=['company_name','orgName','company_address','address','chairman_name','ceoName','company_contact_phone','company_contact','company_contact_email','company_email','email'];const r=await client.from('ref_company_info').select('coop_id,key,value').eq('coop_id',op.coop).in('key',keys).abortSignal(op.controller.signal);if(!current())return;if(r.error||!Array.isArray(r.data)||r.data.some(x=>x.coop_id!==op.coop))throw Error('ERP 기본정보를 확인하지 못했습니다. 입력은 유지됩니다.');const map=Object.fromEntries(r.data.map(x=>[x.key,String(x.value??'')]));profile=map;for(const [id,value]of Object.entries({companyName:map.company_name||map.orgName,companyPhone:map.company_contact_phone||map.company_contact,officeAddress:map.company_address||map.address})){$(id).value=value||'';if(baseline)baseline[id]=value||'';}const found=await lookupChair(op.controller.signal,op.coop);if(!current())return;chair=found;pruneChairApplicants();const values={companyName:map.company_name||map.orgName,companyPhone:map.company_contact_phone||(/^[+0-9() -]+$/.test(map.company_contact||'')?map.company_contact:''),officeAddress:map.company_address||map.address,chairName:found.name,chairAddress:found.address,chairPhone:found.phone,companyEmail:found.email};for(const[id,value]of Object.entries(values)){$(id).value=value||'';if(baseline)baseline[id]=value||'';}if(baseline){baseline.chairMemberId=found.member_id;baseline.corporateNumber='';Object.assign(baseline,reporterFields());}applicantPresentation();syncSources(true);invalidatePreview();light();void corporate();text('basicStatus',found.phone?'이사장 본인의 ERP 연락처와 등록정보를 불러왔습니다.':'이사장 전화번호가 ERP에 없습니다. 다른 사람의 번호로 대신하지 않습니다.');});}catch(e){if(authorized&&visit===v&&visible()){chair=null;for(const key of ['chairName','chairPhone','chairAddress','companyEmail'])put(key,'');text('basicStatus',e.message);light();}}}
 function plainDocument(content){const n=document.createElement('textarea');n.innerHTML=String(content||'').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,'').replace(/<\/(?:p|div|h[1-6]|li)>|<br\s*\/?\s*>/gi,'\n').replace(/<[^>]*>/g,'');return n.value.trim();}
 function options(id,rows,label,suggest){const n=$(id),old=n.value;n.replaceChildren(new Option('ERP 이력 선택',''));for(const r of rows)n.append(new Option(label(r),String(r.id)));if(rows.some(r=>String(r.id)===old))n.value=old;else if(!old&&suggest)n.value=String(suggest.id);if(baseline&&baseline[id]===old)baseline[id]=n.value;}
 function syncSources(automatic=false){officerChanges={};for(const kind of ['appointment','renewal','retirement']){officerChanges[kind]=M.officialChange(kind,$('official_'+kind).value,officials);$('official_'+kind).parentElement.hidden=!form.querySelector('[name=kind][value='+kind+']').checked;}officerChanges.resignation=resignation?.describe()||{error:'사임할 등기 임원을 선택해 주세요.'};
  const chosen=['appointment','renewal','retirement','resignation'].filter(k=>form.querySelector('[name=kind][value='+k+']').checked);put('officersBefore',chosen.map(k=>M.kinds[k]+': '+(officerChanges[k].before||'ERP 이력 확인 필요')).join('\n'),automatic);put('officersAfter',chosen.map(k=>M.kinds[k]+': '+(officerChanges[k].after||'ERP 이력 확인 필요')).join('\n'),automatic);if(automatic&&baseline)baseline.officerChanges=officerChanges;
  for(const [key,value,field,subject]of [['name',$('companyName').value,'name',null],['office',$('officeAddress').value,'office',null],['chair',$('chairName').value,'chair',null],['chairAddress',$('chairAddress').value,'chairAddress',chair?.id]]){const history=histories.find(r=>String(r.id)===$('history_'+key).value&&r.field===field&&(!subject||r.subject_id===subject));const target=resignation?.target(),linkedSuccessor=key==='chair'&&target?.role==='이사장'&&target.successorId&&String(chair?.officialId)===target.successorId;const valid=linkedSuccessor||history&&history.after_value===value;sourceState[key]=valid?'ready':'review';put(key+'Before',linkedSuccessor?target.name:valid?history.before_value:'',automatic);put(key+'After',value,automatic);}
  const prior=documents.find(r=>String(r.id)===$('beforeDocument').value),next=documents.find(r=>String(r.id)===$('afterDocument').value);const origin=M.originalCharter(coop,documents);const pair=prior&&next&&prior.id!==next.id&&prior.document_group_id&&prior.document_group_id===next.document_group_id&&M.date(prior.event_date)&&M.date(next.event_date)&&prior.event_date<next.event_date;const before=pair||origin&&prior&&!next?plainDocument(prior.content):'',after=plainDocument(next?.content);put('articlesBefore',before,automatic);put('articlesAfter',after,automatic);put('purposeBefore',M.purposeFromText(before),automatic);put('purposeAfter',M.purposeFromText(after),automatic);sourceState.articles=before&&after?'ready':'review';sourceState.purpose=M.purposeFromText(before)&&M.purposeFromText(after)?'ready':'review';invalidatePreview();light();}
 async function sources(initial=false){if(busy||!authorized)return;const v=visit;text('sourceStatus','ERP 처리 이력과 정관을 확인하고 있습니다.');try{await read('sources',async(op,current)=>{await access();if(!current())return;const shared=initial===true?await registryDocuments?.initialSources():null;if(!current())return;async function pages(table,columns,filter){if(Array.isArray(shared?.[table]))return shared[table];const rows=[];let total;for(let start=0;start<100000;start+=500){let q=client.from(table).select(columns,{count:'exact'}).eq('coop_id',op.coop);if(filter)q=filter(q);const r=await q.order('id').range(start,start+499).abortSignal(op.controller.signal);if(!current())return null;if(r.error||!Array.isArray(r.data)||!Number.isSafeInteger(r.count)||r.data.some(x=>x.coop_id!==op.coop))throw Error('ERP 이력을 확인하지 못했습니다.');if(total===undefined)total=r.count;if(total!==r.count)throw Error('조회 중 이력이 바뀌었습니다.');rows.push(...r.data);if(rows.length===total)return rows;if(rows.length>total||r.data.length<500)break;}throw Error('ERP 이력 전체를 확인하지 못했습니다.');}
   const replies=await Promise.allSettled([(async()=>{const [rows,links]=await Promise.all([pages('coop_officials','id,coop_id,member_id,name,category,role,is_registered,status,term_start_date,term_end_date,real_end_date,term_count,end_reason,record_revision'),M.officerLinks(client,op.coop,op.controller.signal)]);if(!current())return null;return M.linkOfficers(rows,links,op.coop);})(),pages('site_documents','id,coop_id,title,content,event_date,version,is_current,is_active,document_group_id,updated_at',q=>q.eq('category','doc').eq('is_active',true)),(async()=>{const rows=[];let cursor=null;for(let page=0;page<200;page++){const r=await client.rpc('member_city_profile_history',{p_before:cursor}).abortSignal(op.controller.signal);if(!current())return null;if(r.error||!Array.isArray(r.data?.rows))throw Error('기본정보 이전값 저장·조회 기능의 운영 적용 전입니다.');if(r.data.rows.some(x=>!Number.isSafeInteger(x.id)||x.id<=0||!['name','office','chair','chairAddress'].includes(x.field)||typeof x.before_value!=='string'||typeof x.after_value!=='string'||!Number.isFinite(Date.parse(x.changed_at))||x.field==='chairAddress'&&!x.subject_id)||new Set([...rows,...r.data.rows].map(x=>x.id)).size!==rows.length+r.data.rows.length)throw Error('이전값 이력 응답이 불완전합니다.');rows.push(...r.data.rows);if(!r.data.has_more)return rows;if(!Number.isSafeInteger(r.data.next_cursor)||cursor!==null&&r.data.next_cursor>=cursor)throw Error('이전값 이력 응답을 확인해 주세요.');cursor=r.data.next_cursor;}throw Error('이전값 이력이 많아 확인하지 못했습니다.');})()]);if(!current())return;
   const messages=[];if(replies[0].status==='fulfilled'&&replies[0].value)officials=replies[0].value.filter(M.registeredOfficer);else{officials=[];messages.push('임원 처리 이력 조회 실패');}if(replies[1].status==='fulfilled'&&replies[1].value)documents=replies[1].value.filter(r=>/정관/.test(r.title||''));else{documents=[];messages.push('정관 이력 조회 실패');}if(replies[2].status==='fulfilled'&&replies[2].value)histories=replies[2].value;else{histories=[];messages.push('기본정보 이전값 이력 미확인 · 운영 적용 필요');}
   for(const kind of ['appointment','renewal','retirement'])options('official_'+kind,M.officialOptions(kind,officials),r=>M.officialSummary(r)+(r.real_end_date?' · 실제종료 '+r.real_end_date:''));for(const key of ['name','office','chair','chairAddress']){const rows=histories.filter(r=>r.field===key&&(key!=='chairAddress'||r.subject_id===chair?.id)).sort((a,b)=>Number(b.id)-Number(a.id));const currentValue=$({name:'companyName',office:'officeAddress',chair:'chairName',chairAddress:'chairAddress'}[key]).value;options('history_'+key,rows,r=>r.changed_at+' · '+r.before_value+' → '+r.after_value,rows[0]?.after_value===currentValue?rows[0]:null);}
   const origin=M.originalCharter(op.coop,documents),currentDocs=documents.filter(r=>r.is_current===true);if(origin&&!$('afterDocument').value)options('beforeDocument',documents,r=>r.title+' · 원시정관',documents[0]);options('afterDocument',documents,r=>r.title+' · '+(r.version||r.event_date||'버전 미등록'),!origin&&currentDocs.length===1?currentDocs[0]:null);const after=documents.find(r=>String(r.id)===$('afterDocument').value),prior=documents.filter(r=>r.id!==after?.id&&r.document_group_id&&r.document_group_id===after?.document_group_id&&r.event_date&&after?.event_date&&r.event_date<after.event_date).sort((a,b)=>b.event_date.localeCompare(a.event_date));options('beforeDocument',documents,r=>r.title+' · '+(r.version||r.event_date||'버전 미등록'),prior.length===1||prior.length>1&&prior[0].event_date!==prior[1].event_date?prior[0]:null);syncSources(true);sourcesLoaded=messages.length===0;text('sourceStatus',messages.length?messages.join('\n'):'ERP 임원 처리 이력·기본정보·정관을 불러왔습니다.'+(origin?' 현재 정관은 원시정관입니다.':''));});}catch(e){if(authorized&&visit===v&&visible())text('sourceStatus',e.message);}}
 async function capital(){if(busy||!authorized)return;const v=visit;let p;try{p=M.period($('reportYear').value);if(p.before>today())throw Error('기초 기준일도 아직 지나지 않았습니다. 확정 자료로 집계하지 않습니다.');}catch(e){text('capitalStatus',e.message);return;}const future=p.end>today(),cutoff=future?today():p.end,selectedBeforeDate=$('beforeDate').value;basis=null;const initial=Object.fromEntries(['unit',...['before','increase','decrease','after'].flatMap(p=>[p+'Capital',p+'Shares'])].map(id=>[id,{value:$(id).value,epoch:fieldEdits.get(id)}]));text('capitalStatus','대상연도 출자 기준과 원장을 확인하고 있습니다.');try{await read('capital',async(op,current)=>{await access();if(!current())return;const rules=await client.rpc('get_member_capital_rules').abortSignal(op.controller.signal);if(!current())return;const unit=Number(rules.data?.unit);if(rules.error||!Number.isSafeInteger(unit)||unit<=0)throw Error('ERP의 1좌 금액을 확인하지 못했습니다.');currentUnit={owner:op.owner,coop:op.coop,value:unit};const rows=[];let expected;for(let start=0;start<100000;start+=500){const r=await client.from('ref_members').select('id,coop_id,deposit_date,amount',{count:'exact'}).eq('coop_id',op.coop).lte('deposit_date',cutoff).order('id').range(start,start+499).abortSignal(op.controller.signal);if(!current()||$('reportYear').value!==String(p.reportYear))return;if(r.error||!Array.isArray(r.data))throw Error('출자 원장을 확인하지 못했습니다. 입력은 유지됩니다.');if(start===0){if(!Number.isSafeInteger(r.count)||r.count<0)throw Error('원장 전체 건수를 확인하지 못했습니다.');expected=r.count;}else if(r.count!==expected)throw Error('조회 중 원장이 바뀌었습니다. 다시 확인해 주세요.');rows.push(...r.data);if(rows.length===expected)break;if(r.data.length<500||rows.length>expected)throw Error('원장 전체 자료를 확인하지 못했습니다.');}if(rows.length!==expected)throw Error('자료가 많아 전체 집계가 끝나지 않았습니다.');const missing=await client.from('ref_members').select('id',{count:'exact',head:true}).eq('coop_id',op.coop).is('deposit_date',null).abortSignal(op.controller.signal);if(!current())return;if(missing.error||!Number.isSafeInteger(missing.count)||missing.count!==0)throw Error('납입일을 확인할 수 없는 원장이 있어 기말을 확정할 수 없습니다.');if(!current()||$('beforeDate').value!==selectedBeforeDate)return;const values=M.reportedCapitalAt(rows,p,unit,op.coop,selectedBeforeDate);for(const prefix of ['before','increase','decrease','after'])delete values[prefix+'Shares'];basis={owner:op.owner,coop:op.coop,reportYear:p.reportYear,future,cutoff,unit,values,fields:initial};applyCapitalBasis();if(future){text('capitalStatus',cutoff+' 현재 출자금 '+M.display(values.afterCapital)+'원 · '+p.end+' 기말 미확정');return;}text('capitalStatus',p.end+' 출자금 '+M.display(values.afterCapital)+'원'+(M.date(selectedBeforeDate)?' · '+selectedBeforeDate+' 이후 납입·반환 내역 조회 완료':' · 변경 전 신고 출자금을 확인해 주세요.')+'\nERP 현재 1좌 금액: '+M.display(unit)+'원');});}catch(e){if(authorized&&visit===v&&visible())text('capitalStatus',e.message);}}
 async function activity(){
  if(busy||!authorized)return;const v=visit;let p;try{p=M.period($('reportYear').value);if(p.before>today())throw Error('기초 기준일이 아직 지나지 않았습니다.');}catch(e){text('activityStatus',e.message);return;}
  const initial=Object.fromEntries(['beforeMembers','afterMembers','increaseMembers','decreaseMembers'].map(id=>[id,{value:$(id).value,epoch:fieldEdits.get(id)}]));activityState='checking';light();invalidatePreview();text('activityStatus','연중 가입·탈퇴 이력을 확인하고 있습니다.');
  try{await read('activity',async(op,current)=>{
   await access();if(!current())return;
   const get=async()=>{if(!current())return null;const r=await client.rpc('member_city_membership_year_activity',{p_year:p.targetYear}).abortSignal(op.controller.signal);if(!current()||$('reportYear').value!==String(p.reportYear))return null;if(r.error)throw Error('연중 가입·탈퇴 인원을 확인하지 못했습니다. 입력은 유지됩니다.');return M.activityCounts(r.data,p.targetYear,today());};
   const first=await get();if(!current()||!first)return;const confirmed=await get();if(!current()||!confirmed)return;if(JSON.stringify(first)!==JSON.stringify(confirmed))throw Error('조회 중 가입·탈퇴 이력이 바뀌었습니다. 다시 확인해 주세요.');
   activityState=confirmed.status;activityAsOf=confirmed.as_of;activityBasis={year:p.reportYear,status:confirmed.status,beforeMembers:confirmed.before_members,increaseMembers:confirmed.increase_members,decreaseMembers:confirmed.decrease_members,afterMembers:confirmed.after_members};numeric?.updateAuto({beforeMembers:confirmed.before_members,afterMembers:confirmed.after_members,increaseMembers:confirmed.increase_members,decreaseMembers:confirmed.decrease_members});let changed=false;for(const [id,value]of [['beforeMembers',confirmed.before_members],['afterMembers',confirmed.after_members],['increaseMembers',confirmed.increase_members],['decreaseMembers',confirmed.decrease_members]]){const n=$(id),old=initial[id];if(numeric||$('manualMembers').checked||n.value!==old.value||fieldEdits.get(id)!==old.epoch||document.activeElement===n)continue;if(value===null){if(autoValues.has(id)&&n.value===autoValues.get(id)){n.value='';if(baseline)baseline[id]='';autoValues.delete(id);changed=true;}}else if(baseline?.[id]===old.value||!old.value){n.value=String(value);autoValues.set(id,n.value);if(baseline)baseline[id]=n.value;changed=true;}}
   if(changed){cancelSensitive();invalidatePreview();}light();
   text('membershipStatus',confirmed.before_members===null?'기초·기말 인원을 확정하려면 가입 이력을 확인해 주세요.':p.before+' 기준 '+confirmed.before_members+'명 · '+confirmed.as_of+' 기준 '+confirmed.after_members+'명'+(confirmed.provisional?' · 연말 미확정':''));
   text('activityStatus',confirmed.status==='confirmed'?'가입 '+confirmed.increase_members+'건 · 탈퇴 '+confirmed.decrease_members+'건 (재가입 포함 누적 변동)'+(confirmed.provisional?' · 작성일 현재, 기말 미확정':''):'가입·탈퇴 이력 확인 필요 '+confirmed.review_members+'명. 확인된 가입 '+confirmed.confirmed_join_events+'건 · 탈퇴 '+confirmed.confirmed_exit_events+'건. 확인 전에는 전체 인원을 확정하지 않습니다.');
  });}catch(e){if(authorized&&visit===v&&visible()){activityState='failed';text('activityStatus',e.message);}}
 }
 async function annual(){await Promise.all([activity(),reportedMembers?.refresh(),numeric?.refresh(),priorBasis?.refresh().then(()=>capital())]);}
 function toggleManualMembers(){if(numeric)return;const year=$('reportYear').value,ids=['beforeMembers','increaseMembers','decreaseMembers','afterMembers'];if($('manualMembers').checked){const saved=manualMemberDrafts.get(year);if(saved)for(const id of ids)$(id).value=saved[id];}else{manualMemberDrafts.set(manualMemberYear||year,Object.fromEntries(ids.map(id=>[id,$(id).value])));for(const id of ids){const value=activityBasis?.status==='confirmed'&&String(activityBasis.year)===year?activityBasis[id]:null;$(id).value=value===null?'':String(value);autoValues.set(id,$(id).value);if(baseline)baseline[id]=$(id).value;}}}
 function deriveMemberAfter(){if(numeric)return;if(!$('manualMembers').checked)return;let b,i,d;try{[b,i,d]=['beforeMembers','increaseMembers','decreaseMembers'].map(id=>M.number($(id).value));}catch(_){return;}const a=b===null||i===null||d===null?null:b+i-d;$('afterMembers').value=a!==null&&Number.isSafeInteger(a)&&a>=0?String(a):'';}
 function clearYearAuto(){if(numeric)return;for(const [id,value]of [...autoValues]){if(!/^(before|increase|decrease|after)(Capital|Shares|Members)$/.test(id))continue;const node=$(id);if(node.value===value){node.value='';if(baseline?.[id]===value)baseline[id]='';}autoValues.delete(id);}}
 function inputChanged(event){if(event.target.matches('[data-resignation-control]'))return;if(event.target.id==='submissionMode'||/^applicant(?:Birth|Address|Phone)?$/.test(event.target.id))cancelApplicantChoice();if(event.target.id==='reportYear'){priorBasis?.leave();numeric?.leave();numeric?.activate();if(event.type==='change')void numeric?.refresh();}else if(numeric?.ids.includes(event.target.id))numeric.capture(event.target.id);if(event.target.id==='reportYear'){reportedMembers?.leave();reportedMembers?.activate();if(event.type==='change')void reportedMembers?.refresh();}if(event.target.id==='outputCorporateNumber')corporatePresentation();edited++;const id=event.target.id;fieldEdits.set(id,(fieldEdits.get(id)||0)+1);autoValues.delete(id);cancelSensitive();invalidatePreview();if(id==='reportYear'){activityState='unloaded';activityAsOf='';activityBasis=null;clearYearAuto();visit++;for(const op of flights.values())op.controller.abort();flights.clear();basis=null;syncPeriod();text('capitalStatus',$('fiscalEnd').value>today()?'아직 종료되지 않은 대상연도입니다. 작성일 현재 집계와 미확정 기말을 구분합니다.':'대상연도 원장 조회 전입니다.');if(event.type==='change'&&authorized&&!busy)void annual();}if(id==='beforeDate'){const op=flights.get('capital');if(op){op.controller.abort();flights.delete('capital');}basis=null;numeric?.updateAuto({increaseCapital:null,decreaseCapital:null});if(event.type==='change'&&authorized&&!busy)void capital();}if(id==='submissionMode'&&event.type==='change'&&$('submissionMode').value==='proxy'&&!applicantsLoaded)void listApplicants();if(event.type==='change'&&event.target.name==='kind'&&annualSelected()&&!annualLoaded){annualLoaded=true;void annual();}if(id==='applicantEmployee'&&event.type==='change')void chooseApplicant();if(id==='applicantBirth')applicantPresentation();if(id==='manualMembers'&&event.type==='input')toggleManualMembers();if(id==='manualMembers'||/^(before|increase|decrease|after)Members$/.test(id)){if(id!=='manualMembers')$('manualMembers').checked=true;if($('manualMembers').checked){manualMemberYear=$('reportYear').value;for(const key of ['beforeMembers','increaseMembers','decreaseMembers','afterMembers'])autoValues.delete(key);}deriveMemberAfter();}if(event.type==='change'&&(event.target.name==='kind'||/^(official_|history_|beforeDocument|afterDocument)/.test(id))){syncSources(false);if(event.target.name==='kind'&&!sourcesLoaded&&!$('changeSection').hidden&&authorized&&!busy&&M.needsLegacySources(raw(false)))void sources();}if(id==='unit'||/^(before|increase|decrease|after)Capital$/.test(id))deriveShares();light();}


 async function previewBirth(current,controller){
  if(chair?.birth_date)return chair.birth_date;
  const status=await read('previewBirthStatus',async(op,isCurrent)=>{const r=await client.rpc('member_export_secure_pin_status').abortSignal(op.controller.signal);return isCurrent()?r:null;});if(!current())return null;
  if(status?.error||status?.data!==true)throw Error('생년월일 확인을 위한 보안명부 PIN 설정을 확인해 주세요.');
  let pin=await askPin(current),records=null;if(pin===null||!current()){pin='';return null;}
  try{return await read('previewBirth',async(op,isCurrent)=>{
   await access();if(!current()||!isCurrent())return null;const found=await lookupChair(op.controller.signal,coop);if(!current()||!isCurrent())return null;
   if(!chair||found.id!==chair.id||found.member_id!==chair.member_id||found.name!==chair.name||found.address!==chair.address||found.phone!==chair.phone||found.birth_date!==chair.birth_date)throw Error('ERP 이사장 정보가 바뀌었습니다. 기본정보를 다시 불러와 주세요.');
   const r=await client.rpc('get_full_members_secure',{p_pin:pin}).select('member_id,decrypted_rrn').eq('member_id',found.member_id).limit(2).abortSignal(op.controller.signal);pin='';records=r.data;
   try{if(!current()||!isCurrent()||controller.signal.aborted)return null;if(r.error||!Array.isArray(records)||records.length!==1||records[0].member_id!==found.member_id||found.member_type==='단체')throw Error('이사장 생년월일을 확인하지 못했습니다.');const birth=M.birthFromRrn(records[0].decrypted_rrn);if(!birth)throw Error('이사장 생년월일을 확인하지 못했습니다.');await access();return current()&&isCurrent()?birth:null;}finally{if(Array.isArray(records))for(const row of records)row.decrypted_rrn='';records=null;}
  });}finally{pin='';if(Array.isArray(records))for(const row of records)row.decrypted_rrn='';records=null;$('securePin').value='';}
 }
 async function prepare(){
  if ($('submissionMode').value==='proxy' && !ERPNumberInput.reportContacts('applicantPhone')) return;
  if(busy||!authorized)return;invalidatePreview();preview={url:'',bytes:null,signature:signature(),owner,coop};await output('preview');
 }
 async function saveBytes(bytes,filename){
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  try{const a=document.createElement('a');a.href=url;a.download=filename;a.click();await new Promise(done=>setTimeout(done,0));}
  finally{URL.revokeObjectURL(url);}
 }
 function printBytes(bytes,current,signal,waitForDialog=false){
  const frame=$('pdfPreview'),url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  return new Promise((resolve,reject)=>{
   let timer,finished=false,printing=false,printWindow;
   const clear=()=>{clearTimeout(timer);frame.removeEventListener('load',loaded);printWindow?.removeEventListener('afterprint',closed);signal.removeEventListener('abort',aborted);frame.hidden=true;frame.removeAttribute('src');URL.revokeObjectURL(url);outputs.delete(out);};
   const settle=error=>{if(finished)return;finished=true;if(error)reject(error);else resolve();};
   const closed=()=>{clear();settle();};
   const aborted=()=>{if(!printing){clear();settle();}};
   const loaded=async()=>{try{if(!current()){aborted();return;}await access();if(!current()){aborted();return;}
    printWindow=frame.contentWindow;if(!printWindow?.print)throw Error('인쇄 창을 열 수 없습니다.');
    printing=true;printWindow.addEventListener('afterprint',closed,{once:true});printWindow.focus();printWindow.print();
    if(!waitForDialog)settle();
   }catch(e){clear();settle(e);}};
   const out={clear(){clear();settle();},isVisible:()=>printing};outputs.add(out);
   frame.addEventListener('load',loaded,{once:true});signal.addEventListener('abort',aborted,{once:true});
   timer=setTimeout(()=>{clear();settle(printing&&!waitForDialog?null:Error(waitForDialog
    ?'인쇄 창의 결과를 확인하지 못했습니다. 사임 기록은 잠기지 않았습니다.'
    :'인쇄 창을 열 수 없습니다.'));},60000);frame.src=url;frame.hidden=false;
  });
 }
 function previewProgress(n,total){
  $('closePreview').hidden=false;
  text('reviewStatus',n<total?n+' / '+total+'쪽':'');
 }
 async function openOfficerRoster(kind='preview'){
  if(busy||!authorized||!visible())return;
  const target=raw().resignationTarget,day=$('printDate').value;
  if(!target?.officialId||!M.date(day)){text('reviewStatus','사임할 임원과 작성일을 확인해 주세요.');return;}
  if(resignation?.blocked()){text('reviewStatus',resignation.blocked());return;}
  invalidatePreview();busy=true;$('preview').disabled=true;
  const stamp=signature(),v=visit,id=++task,controller=new AbortController();outputController=controller;
  const current=()=>authorized&&task===id&&visit===v&&signature()===stamp&&!controller.signal.aborted&&visible();
  let rows=[],pin='',bytes=null;
  const clean=()=>{for(const row of rows)for(const key of Object.keys(row))row[key]='';rows=[];pin='';bytes?.fill(0);bytes=null;};
  outputCleanup=clean;
  try{
   await access();if(!current())return;
   const verified=await resignation?.verify(raw().resignationCase,controller.signal);if(!current())return;
   if(verified?.successor_required||target.role==='이사장'&&String((await lookupChair(controller.signal,coop)).officialId)===target.officialId)throw Error('후임 이사장을 임원 관리에 활성 등록한 뒤 임원명부를 작성·출력할 수 있습니다.');
   const status=await read('secureStatus',async(op,isCurrent)=>{const r=await client.rpc('member_export_secure_pin_status').abortSignal(op.controller.signal);return isCurrent()?r:null;});
   if(!current())return;if(status?.error||status?.data!==true)throw Error('보안명부 PIN 설정을 기존 명부 화면에서 확인해 주세요.');
   pin=await askPin(current);if(pin===null||!current())return;
   text('reviewStatus','제출용 임원명부를 준비하고 있습니다.');
   if(kind==='preview')void window.CoopRegistryPreviewSheets.prepare().catch(()=>{});
   const local=registryDocuments?.rosterFile();
   if(local){bytes=new Uint8Array(await local.arrayBuffer());if(new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')throw Error('임원명부 PDF 원본을 확인해 주세요.');}
   else{
    rows=await window.CoopRegistryDocumentsSecure.load('officers',client,{coop,cutoff:day,pin,postChange:true,excludeOfficialId:target.officialId,signal:controller.signal,current,verify:access});pin='';
    if(!current())return;
    bytes=await window.CoopRegistryPdf.createOfficers(rows,undefined,{coop,signal:controller.signal,current});
   }
   await access();if(!current())return;
   if(kind==='download'){await saveBytes(bytes,'변경_후_임원명부.pdf');if(current())text('reviewStatus','임원명부 PDF를 준비했습니다.');return;}
   await window.CoopRegistryPreviewSheets.render($('registryPreviewSheets'),bytes,{signal:controller.signal,current,
    onPage:(n,total)=>{previewProgress(n,total);if(n===1)$('registryPreviewSheets').scrollIntoView({block:'nearest'});}
   });
  }catch(e){if(current()){$('closePreview').hidden=true;text('reviewStatus',/PIN|보안|임원명부|명부/.test(e.message||'')?e.message:'임원명부를 준비하지 못했습니다.');}}
  finally{clean();controller.abort();if(outputController===controller){outputController=null;outputCleanup=null;}if(task===id){busy=false;$('preview').disabled=false;}}
 }
 function askPin(current){if(!current())return Promise.resolve(null);return new Promise(resolve=>{const dialog=$('secureOutputDialog');pinComposing=false;pinCommitting=false;text('securePinStatus','');$('securePinStatus').hidden=true;$('securePin').removeAttribute('aria-invalid');pinFinish=value=>{if(!pinFinish)return;pinFinish=null;$('securePin').value='';if(dialog.open){pinCloses++;dialog.close();}resolve(value);};try{dialog.showModal();$('securePin').focus({preventScroll:true});}catch(_){pinFinish(null);}});}
 $('secureOutputForm').addEventListener('submit',e=>{e.preventDefault();if(!pinFinish||pinComposing||pinCommitting||!$('secureOutputDialog').open)return;const pin=$('securePin').value;if(!pin.trim()){text('securePinStatus','핀번호를 입력해 주세요.');$('securePinStatus').hidden=false;$('securePin').setAttribute('aria-invalid','true');return;}pinFinish(pin);});
 $('securePin').addEventListener('compositionstart',()=>{pinComposing=true;});$('securePin').addEventListener('compositionend',()=>{pinComposing=false;});
 $('securePin').addEventListener('keydown',e=>{if(e.key!=='Enter')return;if(e.isComposing||e.keyCode===229||pinComposing){pinCommitting=true;return;}if(e.ctrlKey||e.altKey||e.metaKey)return;e.preventDefault();if(e.repeat||pinEnterHeld||!pinFinish||!$('secureOutputDialog').open)return;pinEnterHeld=true;pinCommitting=false;$('secureOutputForm').requestSubmit($('confirmSecureOutput'));});
 document.addEventListener('keydown',e=>{if(e.key==='Enter'&&pinEnterHeld){if(e.repeat){e.preventDefault();e.stopPropagation();}else pinEnterHeld=false;}},true);document.addEventListener('keyup',e=>{if(e.key==='Enter'){pinEnterHeld=false;pinCommitting=false;}});$('secureOutputForm').addEventListener('keydown',e=>{if(e.key==='Enter'&&e.repeat)e.preventDefault();});$('cancelSecureOutput').onclick=()=>pinFinish?.(null);$('secureOutputDialog').addEventListener('cancel',e=>{e.preventDefault();pinFinish?.(null);});$('secureOutputDialog').addEventListener('close',()=>{if(pinCloses){pinCloses--;return;}pinFinish?.(null);});
 $('secureOutputDialog').addEventListener('keydown',e=>{const dialog=$('secureOutputDialog');if(!dialog.open||!pinFinish||e.defaultPrevented||e.isComposing||e.keyCode===229||e.ctrlKey||e.altKey||e.metaKey||!dialog.contains(document.activeElement))return;if(e.key==='Escape'){e.preventDefault();pinFinish(null);return;}if(e.key!=='Tab')return;const nodes=[...dialog.querySelectorAll('input,button')].filter(n=>!n.disabled&&n.getClientRects().length);const target=e.shiftKey&&document.activeElement===nodes[0]?nodes.at(-1):!e.shiftKey&&document.activeElement===nodes.at(-1)?nodes[0]:null;if(target){e.preventDefault();target.focus();}});
 async function output(kind){
  if ($('submissionMode').value==='proxy' && !ERPNumberInput.reportContacts('applicantPhone')) return;
  const previewRequest=kind==='preview';
  if(busy||!preview||!authorized)return;busy=true;$('preview').disabled=true;if(previewRequest)clearOutputs();$('printHint').hidden=true;text('reviewStatus','출력용 정보를 확인하고 있습니다.');const id=++task,p=preview,v=visit,controller=new AbortController();outputController=controller;let pin='',documentsPin='',documentPreparation=null,records=null,m=null,bundle=null,derivedBirth=false,bytes=null,url='',timer;
  const current=()=>authorized&&task===id&&visit===v&&preview===p&&p.owner===owner&&p.coop===coop&&p.signature===signature()&&!controller.signal.aborted&&visible();
  const clean=()=>{pin='';documentsPin='';documentPreparation?.clean();documentPreparation=null;bundle?.seal?.fill(0);if(bundle?.roster?.rows){for(const row of bundle.roster.rows)for(const key of Object.keys(row))row[key]='';bundle.roster.rows.length=0;}bundle=null;if(Array.isArray(records))for(const r of records)if(r&&typeof r==='object')r.decrypted_rrn='';records=null;if(m?.input){m.input.corporateNumber='';m.input.chairIdentity='';if(derivedBirth)m.input.applicantBirth='';m.input.reporterBirth='';}bytes?.fill(0);bytes=null;if(url)URL.revokeObjectURL(url);url='';};
  outputCleanup=clean;
  async function execute(){
   try{
    await access();if(!current())return;const found=await lookupChair(controller.signal,coop);if(!current())return;
    if(!chair||found.id!==chair.id||found.member_id!==chair.member_id||found.name!==$('chairName').value||found.address!==$('chairAddress').value||found.phone!==$('chairPhone').value||found.email!==chair.email||found.birth_date!==chair.birth_date||found.member_type!==chair.member_type||found.corp_number!==chair.corp_number)throw Error('ERP 이사장 정보가 바뀌었습니다. 기본정보를 다시 불러와 주세요.');
    text('reviewStatus','핀번호와 조회 권한을 확인하고 있습니다.');const r=await client.rpc('get_full_members_secure',{p_pin:pin}).select('member_id,decrypted_rrn').eq('member_id',found.member_id).limit(2).abortSignal(controller.signal);documentsPin=pin;pin='';records=r.data;if(!current())return;
    if(r.error||!Array.isArray(records)||records.length!==1||records[0].member_id!==found.member_id)throw Error('기존 보안명부 경로에서 이사장 식별정보를 확인하지 못했습니다.');
    if(found.member_type==='단체'||!/^\d{6}-?\d{7}$/.test(String(records[0].decrypted_rrn||'')))throw Error('이사장 식별정보의 유형·등록 상태를 ERP에서 확인해 주세요.');
    const outputRaw=raw();if(outputRaw.reporterBirthFromSecure){outputRaw.reporterBirth=M.birthFromRrn(records[0].decrypted_rrn);outputRaw.reporterBirthFromSecure=false;}if(outputRaw.applicantBirthFromSecure){outputRaw.applicantBirth=M.birthFromRrn(records[0].decrypted_rrn);outputRaw.applicantBirthFromSecure=false;derivedBirth=true;}m=M.model({...outputRaw,chairIdentity:records[0].decrypted_rrn});records[0].decrypted_rrn='';records=null;
    const attachmentMissing=registryDocuments?.snapshot().missing||[];let previewOnly=previewRequest&&!!(m.missing.length||m.warnings.length||attachmentMissing.length);if(!previewRequest&&(m.missing.length||m.warnings.length))throw Error('확인 필요: '+[...m.missing,...m.warnings].join(', '));if(!current())return;text('reviewStatus','이사장 정보를 확인했습니다. 보안 서류를 만들고 있습니다.');
    if(previewRequest)void window.CoopRegistryPreviewSheets.prepare().catch(()=>{});
    if(registryDocuments){
     const options={final:!previewOnly,current,signal:controller.signal,chairBirth:M.birthFromRrn(m.input.chairIdentity),
      secure:(kind,_officials,documentCurrent,namesOnly)=>window.CoopRegistryDocumentsSecure.load(kind,client,
       {coop,cutoff:kind==='members'?m.input.fiscalEnd:m.input.printDate,pin:documentsPin,postChange:kind==='officers',
        excludeOfficialId:kind==='officers'?m.input.resignationTarget?.officialId:'',preview:namesOnly===true,
        signal:controller.signal,current:()=>current()&&documentCurrent(),verify:access})};
     try{documentPreparation=await registryDocuments.prepare(m.input,options);}
     catch(error){
      if(!previewRequest||previewOnly||!m.input.resignationTarget||error?.code!=='REGISTRY_OFFICER_LINK_MISMATCH'||!current())throw error;
      previewOnly=true;attachmentMissing.push(error.message);
      documentPreparation=await registryDocuments.prepare(m.input,{...options,final:false});
     }
    }
    documentsPin='';if(!current())return;
    if(m.annual)bundle=await window.CoopRegistryBundle.load(client,{coop,cutoff:m.input.fiscalEnd,unit:m.unit,signal:controller.signal,current,verify:access,...(previewOnly?{preview:true}:{}),membershipProof:documentPreparation?.bundle?.members?.membershipProof});if(!current())return;
    await M.verifyOfficerChanges(client,m.input,officials,controller.signal);if(!current())return;
    const resignationState=await resignation?.verify(m.input.resignationCase,controller.signal);if(!current())return;
    bytes=await window.CoopRegistryPdf.create(m,undefined,{signal:controller.signal,current,...(previewOnly?{preview:true,previewVerified:true}:{outputVerified:true}),coop,seal:bundle?.seal,roster:bundle?.roster,documents:documentPreparation?.bundle});if(!current())return;await access();if(!current())return;
    if(previewRequest){
     const shown=await window.CoopRegistryPreviewSheets.render($('registryPreviewSheets'),bytes,{signal:controller.signal,current,onPage:previewProgress});
     if(!current()||!shown)return;
     $('download').disabled=previewOnly;$('print').disabled=previewOnly;$('closePreview').hidden=false;
     text('reviewStatus',previewOnly?'출력 전 확인: '+[...m.missing,...m.warnings,...attachmentMissing].join(', '):'');
     return;
    }
    const pendingCase=m.input.resignationCase&&!resignationState?.document_output_at&&!resignationState?.completed_on
      ?m.input.resignationCase:null;
    // The PDF preparation limit must not turn a user's print dialog into a failed write.
    clearTimeout(timer);
    if(kind==='download'){await saveBytes(bytes,'시청_변경신고_작성자료.pdf');if(current()&&!pendingCase)text('reviewStatus','출력용 PDF를 준비했습니다.');}
    else await printBytes(bytes,current,controller.signal,!!pendingCase);
    if(!current()||!pendingCase)return;
    clean();
    // afterprint also fires when the OS dialog is cancelled. Only record the
    // same revision after the operator confirms that a file or print exists.
    const cancelPrompt=()=>window.CoopDialog.cancelAll();
    controller.signal.addEventListener('abort',cancelPrompt,{once:true});
    let completed;
    try{
     completed=await window.CoopDialog.confirm(kind==='download'
      ?'PDF 저장을 완료했나요? 완료로 기록하면 이 사임의 효력일·사유 수정과 등록 취소가 잠깁니다.'
      :'실제로 인쇄했나요? 완료로 기록하면 이 사임의 효력일·사유 수정과 등록 취소가 잠깁니다.',
      {confirmText:'출력 완료 기록',cancelText:'출력하지 않음'});
    }finally{controller.signal.removeEventListener('abort',cancelPrompt);}
    if(!current())return;
    if(!completed){text('reviewStatus','출력 완료를 기록하지 않았습니다.');return;}
    await access();if(!current())return;
    try{
     await window.ERPReadDeadline.run(signal=>resignation.lockOutput(pendingCase,String(found.officialId),signal),
      {signal:controller.signal});
    }catch(error){
     const fresh=await window.ERPReadDeadline.run(signal=>resignation.verify(pendingCase,signal),
      {signal:controller.signal}).catch(()=>null);
     if(!current())return;
     if(!fresh?.document_output_at&&!fresh?.completed_on){
      text('reviewStatus','출력 기록을 확인하지 못했습니다. 사임 진행을 다시 조회해 주세요. 내용이 바뀌었으면 앞서 받은 문서 대신 다시 출력해 주세요.');
      return;
     }
     resignation.refresh();
    }
    if(current())text('reviewStatus','출력 완료를 기록했습니다.');
   }finally{clean();}
  }
  try{
   await access();if(!current())return;
   if(!previewRequest){if(M.model(raw()).annual&&$('fiscalEnd').value>today())throw Error('선택한 연도가 끝난 뒤 출력할 수 있습니다.');const reportedState=raw();if(M.model(reportedState).annual&&(!reportedState.registryValues.ready||reportedState.registryValues.pending))throw Error('확인 필요: 수정값 조회와 저장 결과를 먼저 확인해 주세요.');
   if(M.model(raw()).annual&&!/^\d{13}$/.test(corporateForOutput()))throw Error('출력용 법인등록번호 13자리를 확인해 주세요.');
   const attachmentState=registryDocuments?.snapshot();if(attachmentState?.missing.length)throw Error('확인 필요: '+attachmentState.missing.join(', '));}
   const ready=raw();
   if(!ready.kinds.length)throw Error('확인 필요: 변경 유형을 선택해 주세요.');
   if(resignation?.blocked())throw Error(resignation.blocked());
   if(!chair)throw Error('현재 이사장을 ERP 임원 관리에서 확인해 주세요.');
   const verified=await resignation?.verify(ready.resignationCase,controller.signal);if(!current())return;
   if(verified?.successor_required)throw Error('후임 이사장을 임원 관리에 활성 등록한 뒤 작성·출력할 수 있습니다.');
   const status=await read('secureStatus',async(op,isCurrent)=>{const r=await client.rpc('member_export_secure_pin_status').abortSignal(op.controller.signal);return isCurrent()?r:null;});if(!current()||!status)return;
   if(status.error||status.data!==true)throw Error('보안명부 PIN 설정을 기존 명부 화면에서 확인해 주세요.');
   pin=await askPin(current);if(pin===null){if(current())text('reviewStatus','인쇄용 서류 확인을 취소했습니다.');return;}if(!current())return;
   await Promise.race([execute(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('출력 준비 시간이 초과되었습니다. 다시 눌러 주세요.'));},60000);})]);
  }catch(e){if(authorized&&task===id&&visit===v&&visible())text('reviewStatus',/PIN|법인등록번호|사업자등록번호|법인정보|이사장|보안명부|PDF 창|출력 준비 시간|임원명부|시청용|직인|확인 필요|입력 칸|선택.*문서|의사록|소집공고|전자서명|PDF 원본|외부 이미지/.test(e.message||'')?e.message:'출력 준비를 완료하지 못했습니다. 입력은 유지됩니다.');}
  finally{clearTimeout(timer);controller.abort();clean();if(outputController===controller){outputController=null;outputCleanup=null;$('securePin').value='';}if(task===id){busy=false;$('preview').disabled=false;if(preview===p&&$('registryPreviewSheets').hidden&&!outputs.size){preview=null;$('download').disabled=true;$('print').disabled=true;$('closePreview').hidden=true;}}}
 }
 function showResolutionHint(options){
 if(!new URLSearchParams(location.search).has('sourceMeetingId'))return;
 if(window.CoopResolutionHint)return void window.CoopResolutionHint(options);
 const el=document.createElement('script');
 el.src='/erp/meeting_followup_hint.js?v=cf-031132a931e35e52e0d175580d388e46';el.integrity='sha384-fEX3wruJ5tucgBWC6S+9c6aJHLrUA9zZ6NI49YhwWI4HsnZbWA/pMdtZX5K7+qXs';el.crossOrigin='anonymous';
 el.onload=()=>void window.CoopResolutionHint(options);
 el.onerror=()=>{if(!options.valid())return;const b=document.createElement('button');b.type='button';b.textContent='의결 내역 다시 확인';b.dataset.resolution='';b.onclick=()=>{b.remove();showResolutionHint(options);};options.root.prepend(b);};
 document.head.append(el);
}
 async function boot(){client=window.supabase.createClient('https://ifdqlwxgqgsvnawmhlfc.supabase.co','sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h',{global:{headers:{'x-erp-host':window.CoopRouteGuard?.getErpRuntimeHost(window.location)||window.location.hostname}}});$('printDate').value=today();$('reportYear').value=today().slice(0,4);syncPeriod();const requestedKind=route.get('kind')==='charter'?'articles':route.get('kind');if(Object.hasOwn(M.kinds,requestedKind))form.querySelector('[name=kind][value='+requestedKind+']').checked=true;baseline=raw();light();try{await access();const restoredYear=numeric?.restoreYear();if(restoredYear){$('reportYear').value=String(restoredYear);syncPeriod();}numeric?.activate();
 const scope=visit;
 showResolutionHint({client,root:form,valid:()=>scope===visit&&authorized,prefill:kind=>{
 if(edited||hasDraft()||form.querySelector('[name=kind]:checked'))return;
 const field=form.querySelector('[name=kind][value='+kind+']');
 if(field){field.checked=true;field.dispatchEvent(new Event('change',{bubbles:true}));}
 }});
 await basics();if(authorized&&annualSelected()&&!annualLoaded){annualLoaded=true;await annual();}if(authorized&&M.needsLegacySources(raw(false)))await sources(true);}catch(e){deactivate(e.message);}client.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||session?.user?.id&&session.user.id!==owner)deactivate('로그인을 다시 확인해 주세요.',true);});window.ErpWorkspaceResume.register({modules:['member_admin'],authorize:r=>M.access(r)&&r.coop_id===coop,busy:()=>busy||!!reportedMembers?.busy()||!!numeric?.busy()||!!resignation?.busy(),refresh:async()=>{await access();syncResignationVisibility();resignation?.refresh();await Promise.all([basics(),...(annualSelected()?[annual()]:[]),...($('submissionMode').value==='proxy'&&!applicantsLoaded?[listApplicants()]:[])]);}});}
 numeric=window.RegistryValueOverrides?.attach({preserveAfter:true,fields:Object.fromEntries(window.RegistryValueOverrides.ids.map(id=>[id,$(id)])),save:$('saveRegistryValues'),check:$('checkRegistryValues'),reset:$('resetRegistryValues'),status:$('registryValuesStatus'),context:()=>({owner,coop,authorized,visible:visible(),year:Number($('reportYear').value)}),rpc:args=>client.rpc('member_city_report_overrides',args),onChange:({values,cleanFields})=>{if(baseline){for(const id of cleanFields)baseline[id]=values[id];if(!numeric?.snapshot().dirty&&!numeric?.snapshot().pending)baseline.manualMembers=$('manualMembers').checked;}if([...form.querySelectorAll('[name=kind]:checked')].some(n=>n.value==='capital'||n.value==='members')){cancelSensitive();invalidatePreview();}light();}});
 if(!numeric){text('registryValuesStatus','수정값 도구를 불러오지 못했습니다. 다시 열어 주세요.');for(const id of ['saveRegistryValues','checkRegistryValues','resetRegistryValues'])$(id).disabled=true;}
 reportedMembers=window.RegistryReportedMembers?.attach({field:$('reportedMembersInput'),save:$('saveReportedMembers'),check:$('checkReportedMembers'),status:$('reportedMembersStatus'),context:()=>({owner,coop,authorized,visible:visible(),year:Number($('reportYear').value)-2}),rpc:args=>client.rpc('member_city_reported_members',args),onChange:({automatic})=>{applyPriorValues();if(automatic&&baseline)baseline.reportedMembersInput=$('reportedMembersInput').value;if([...form.querySelectorAll('[name=kind]:checked')].some(n=>n.value==='capital'||n.value==='members')){cancelSensitive();invalidatePreview();}light();}});
 function applyPriorValues(){const b=reportedMembers?.snapshot().reportedBaseline,p=priorBasis?.snapshot();numeric?.setExternal({...((b&&{beforeMembers:b.members})||{}),...(p?.values||{})});}
 priorBasis=window.RegistryPriorReport?.attach({client:()=>client,verify:access,context:()=>({owner,coop,authorized,visible:visible(),year:Number($('reportYear').value)}),status:$('priorBasisStatus'),onChange:p=>{for(const [id,value]of [['beforeDate',p.date],['beforeLabel',p.label]]){$(id).value=value;if(baseline)baseline[id]=value;}applyPriorValues();}});
 if(!priorBasis)text('priorBasisStatus','직전 신고값 도구를 불러오지 못했습니다. 화면을 다시 열어 주세요.');
 if(!reportedMembers){text('reportedMembersStatus','신고 인원 도구를 불러오지 못했습니다. 기존 입력은 유지됩니다.');$('saveReportedMembers').disabled=true;$('checkReportedMembers').disabled=true;}
 if($('registryDocuments')){
  if(!window.CoopRegistryDocumentsUi||!window.CoopRegistryDocumentsModel||!window.CoopRegistryDocumentsSecure){text('pageStatus','첨부서류 도구를 불러오지 못했습니다. 화면을 다시 열어 주세요.');return;}
  registryDocuments=window.CoopRegistryDocumentsUi.attach({element:$('registryDocuments'),client:()=>client,input:()=>raw(false),context:()=>({owner,coop,authorized,visible:visible()}),verify:access,openOfficerRoster,onChange:()=>{edited++;cancelSensitive();invalidatePreview();light();},invalidate:()=>{cancelSensitive();invalidatePreview();}});
 }
 $('registryBasicsToggle').onclick=()=>{const n=$('registryBasicsDetail'),b=$('registryBasicsToggle');n.hidden=!n.hidden;b.setAttribute('aria-expanded',String(!n.hidden));b.textContent=n.hidden?'상세 보기 ▾':'접기 ▴';};
 for(const b of form.querySelectorAll('[data-submission-mode]'))b.onclick=()=>{const mode=$('submissionMode');if(mode.value===b.dataset.submissionMode)return;mode.value=b.dataset.submissionMode;mode.dispatchEvent(new Event('change',{bubbles:true}));};

 form.addEventListener('input',inputChanged);form.addEventListener('change',inputChanged);form.addEventListener('submit',e=>e.preventDefault());$('loadBasics').onclick=()=>{resignation?.refresh();void basics();};$('loadSources').onclick=sources;$('loadCapital').onclick=annual;$('preview').onclick=prepare;$('download').onclick=()=>output('download');$('print').onclick=()=>output('print');$('closePreview').onclick=()=>{cancelSensitive();task++;busy=false;$('preview').disabled=false;invalidatePreview();text('reviewStatus','');};
 function applyCapitalBasis(){const b=basis;if(!b||!authorized||b.owner!==owner||b.coop!==coop||String(b.reportYear)!==$('reportYear').value)return;if(numeric){numeric.updateAuto({unit:b.unit,...b.values});if(baseline)baseline.capitalSourceYear=b.reportYear;return;}const values={unit:b.unit,...b.values};let changed=false;for(const [id,value]of Object.entries(values)){const old=b.fields[id];if(value!==null&&$(id).value===old.value&&fieldEdits.get(id)===old.epoch&&(baseline?.[id]===old.value||!old.value)&&document.activeElement!==$(id)){$(id).value=String(value);autoValues.set(id,String(value));if(baseline)baseline[id]=String(value);changed=true;}}if(baseline)baseline.capitalSourceYear=b.reportYear;deriveShares(true);if(changed){cancelSensitive();invalidatePreview();light();}}
 function deriveShares(updateBaseline=false){if(numeric)return;if(!basis||!authorized||!visible()||basis.owner!==owner||basis.coop!==coop||String(basis.reportYear)!==$('reportYear').value)return;let unit;try{unit=M.number($('unit').value);}catch(_){return;}if(!unit)return;for(const p of ['before','increase','decrease','after']){const n=$(p+'Shares'),capital=$(p+'Capital');if((fieldEdits.has(n.id)&&n.value!==baseline?.[n.id])||document.activeElement===n)continue;let amount;try{amount=M.number(capital.value);}catch(_){continue;}const value=amount!==null&&amount%unit===0?String(amount/unit):'';n.value=value;autoValues.set(n.id,value);if(updateBaseline&&baseline?.unit===$('unit').value&&baseline?.[capital.id]===capital.value)baseline[n.id]=value;}}

 $('resignationCopies').onclick=async()=>{
  const input=raw(),snapshot=input.resignationCase;
  if(busy||!authorized||!snapshot||!resignation?.blocked())return;
  const stamp=signature(),v=visit,id=++task,controller=new AbortController();
  busy=true;$('resignationCopies').disabled=true;outputController=controller;
  const current=()=>authorized&&visible()&&task===id&&visit===v&&signature()===stamp&&!controller.signal.aborted;
  let bytes;
  try{await access();if(!current())return;const data=await resignation.verify(snapshot,controller.signal);if(!current()||!data?.successor_required)return;
   bytes=await window.CoopRegistryPdf.createResignationCopies(input,{current,signal:controller.signal});
   await access();if(current())await saveBytes(bytes,'사임서_시청제출용_등기제출용.pdf');}
  catch(error){if(current())text('resignationStatus',error.message||'사임서를 준비하지 못했습니다.');}
  finally{bytes?.fill(0);controller.abort();if(outputController===controller)outputController=null;if(task===id){busy=false;$('resignationCopies').disabled=false;}}
 };
 $('loadApplicant').onclick=listApplicants;$('applicantEmployee').addEventListener('keydown',e=>{if(e.key==='Enter'&&e.repeat)e.preventDefault();});
 $('discard').onclick=async()=>{if(busy||reportedMembers?.busy()||resignation?.busy())return;const sig=signature(),v=visit;if(!await window.CoopDialog.confirm('이 초안을 버릴까요?'))return;if(sig!==signature()||v!==visit||busy)return;cancelApplicantChoice();numeric?.clearDraft();restoreBaseline();resignation?.reset();reportedMembers?.resetDraft();numeric?.activate();registryDocuments?.clear();selectedApplicant=null;manualMemberYear='';activityBasis=null;activityState='unloaded';activityAsOf='';basis=null;edited=0;cancelSensitive();invalidatePreview();applicantPresentation();syncSources(true);light();if(baseline&&registryDocuments)baseline.documentBundle=registryDocuments.snapshot();window.ErpWorkspaceResume.checkpoint(form);};
 $('registryBack').onclick=()=>window.ErpWorkspaceResume.navigate('registry_hub.html');
 $('retryAccess').onclick=async()=>{try{await access();}catch(e){deactivate(e.message);}};$('rosterLink').onclick=e=>{e.preventDefault();window.ErpWorkspaceResume.navigate($('rosterLink').href);};
 if(window.frameElement)new MutationObserver(records=>{if(!visible()||records.some(r=>r.oldValue===null))leave();}).observe(window.frameElement,{attributes:true,attributeFilter:['hidden'],attributeOldValue:true});window.addEventListener('pagehide',leave);window.addEventListener('beforeunload',e=>{if(hasDraft()||reportedMembers?.busy()||resignation?.busy()){e.preventDefault();e.returnValue='';}});document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelSensitive([...outputs].some(out=>out.isVisible()));});boot().catch(()=>deactivate('화면 준비를 확인하지 못했습니다. 새로고침해 주세요.'));
})();
