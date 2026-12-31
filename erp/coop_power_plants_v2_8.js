(function (global) {
  'use strict';
  function mount({client,root=document,guard=global.ErpRuntimeGuard,resume=global.ErpWorkspaceResume}) {
    const el=id=>root.getElementById(id);
    const statsHost=el('coopMonthlyStats'),statsBoot=el('plantStatsBoot'),statsBootRetry=el('plantStatsBootRetry');
    const editor=el('coopPlantFormDialog'),form=el('coopPlantForm'),fields=el('coopPlantFields'),save=el('coopPlantSave');
    const retry=el('coopPlantRetry'),notice=el('coopPlantFormState');
    const drafts=new Map(),writes=new Map();
    const keys=['name','status','capacity','progress','location','completion_date','note','image_url','image_fit','image_focus',
      'project_type','participation_method','project_owner_name','participation_capacity','participation_share_percent','generation_calc_method','display_order','monitor_url','monitor_id','monitor_public'];
    const numerics=new Set(['capacity','progress','participation_capacity','participation_share_percent','display_order']);
    const participation=new Set(['participation_method','project_owner_name','participation_capacity','participation_share_percent','generation_calc_method']);
    const opsGroups=[
      ['부지 · 임대차',[['landlord_name','임대기관/건물주명'],['landlord_contact','담당자·연락처'],['lease_start_date','임대차 시작일','date'],['lease_end_date','임대차 만료일','date'],['area','부지·설치 면적'],['lease_fee_note','연간 임대료·사용료 메모','textarea',500]]],
      ['설비 제원 · 보증',[['install_type','설치 형태',['옥상형','지붕형','주차장형','나대지형','기타']],['module_spec','모듈 제조사·모델·장수','textarea',500],['inverter_spec','인버터 제조사·모델·대수','textarea',500],['inverter_warranty_end_date','인버터 무상보증 만료일','date']]],
      ['안전관리 · 시공사 · 보험',[['safety_manager_company','전기안전관리 대행업체'],['safety_manager_contact','담당자·연락처'],['epc_om_company','시공사 / O&M 유지보수 업체'],['epc_om_contact','시공사 / O&M 연락처'],['insurance_company','보험사·상품명'],['insurance_end_date','보험 만기일','date']]],
      ['행정 · 정산 번호 및 내부 메모',[['kepco_customer_no','한전 고객번호','copy'],['license_no','발전사업허가번호','copy'],['rec_facility_code','REC 설비코드','copy'],['internal_memo','내부 운영 메모','textarea',2000]]]
    ];
    const opsKeys=opsGroups.flatMap(([,group])=>group.map(([key])=>key)),opsDrafts=new Map(),opsWrites=new Map();
    const opsForm=el('coopPlantOpsForm'),opsFields=el('coopPlantOpsFields'),opsSave=el('coopPlantOpsSave'),opsStatus=el('coopPlantOpsStatus'),opsRetry=el('coopPlantOpsRetry');
    let detailTab='public',history=null,historyAsset=null,opsIntent=0,historyIntent=0,authorizedCoop='';
    const plantUI=global.CoopPlantWorkspace, photoEl=el('coopPlantPhoto'),fileEl=el('coopPlantImage');
    const input=name=>form.elements.namedItem(name);
    const controls=plantUI.bindEditor({status:input('status'),progress:input('progress'),stageHost:el('coopPlantStageChoices'),
      fit:input('image_fit'),focus:input('image_focus'),photoHost:el('coopPlantPhotoOptions'),img:photoEl,
      notify:kind=>{if(kind==='status')syncMonitorControls(true);}});
    let actor='',scope=null,tab='plants',listRequest=null,selected=null,revision=0,ticket=0,verified=false,photoObject='',pendingToggle=null;
    const visible=()=>!root.hidden && !global.frameElement?.hidden;
    const rootStatus=message=>{el('plantStatus').textContent=message;};
    const call=(p_action,p_payload={})=>client.rpc('coop_power_plants',{p_action,p_payload});
    const recoveryBusy=new Set();
    const plantUuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
    function plantReceipt(kind,id,subject=actor,coop=authorizedCoop){
      const key=subject&&coop&&(kind==='plant_visibility'||plantUuid.test(id||''))
        ?'erp.plant.request.v1:'+JSON.stringify([subject,coop,kind,kind==='plant_visibility'?'':id]):null;
      const store=global.ERPWriteResult.store(key,e=>e.kind===kind&&plantUuid.test(e.id||'')
        &&(kind==='plant_visibility'||e.id===id));
      return {store,key,kind,coop};
    }
    const pendingPlant=(kind,id)=>plantReceipt(kind,id).store.read();
    const hasPlantReceipt=(kind,id)=>{const state=pendingPlant(kind,id);return !!(state.blocked||state.entry);};
    function verifiedPlantReply(receipt,data){
      return data?.state==='not_received'||data?.state==='processing'||data?.state==='saved'&&data.id===receipt.id
        &&(receipt.kind==='plant_visibility'?typeof data.visible==='boolean':receipt.kind==='plant_ops'
          ?Object.hasOwn(data,'ops_revision'):typeof data.revision==='string'&&typeof data.changed==='boolean');
    }
    async function sendPlant(kind,payload,current){
      const {store,coop}=plantReceipt(kind,payload.id),entry=await store.claim({kind,id:payload.id},current);
      if(!entry)return {cancelled:!current(),blocked:current()};
      if(!current()){store.clear(entry);return {cancelled:true};}
      const result=await global.ERPWriteResult.send(()=>client.rpc('erp_save_power_plant_request',{
        p_coop_id:coop,p_kind:kind,p_request_id:entry.request,p_payload:payload
      }));
      if(result.state==='rejected'||result.state==='not_sent'){
        store.clear(entry);return result.state==='rejected'?{error:result.error,rejected:true}:{notSent:true};
      }
      if(result.state==='acknowledged'&&verifiedPlantReply(entry,result.data)){
        if(result.data.state==='saved'){store.clear(entry);return {data:result.data};}
        if(result.data.state==='not_received'){store.clear(entry);return {notReceived:true};}
      }
      return {uncertain:true,entry};
    }
    async function checkPlant(kind,id,current,known){
      const {store,coop,key}=plantReceipt(kind,id),{entry:saved,blocked}=store.read();
      const entry=saved||known;
      if(!entry)return blocked?{unknown:true}:{none:true};
      if(recoveryBusy.has(key))return {busy:true};
      recoveryBusy.add(key);
      try{
        const {data,error}=await global.ERPReadDeadline.run(signal=>global.ERPReadDeadline.query(
          client.rpc('erp_get_atomic_write_outcome',{p_coop_id:coop,p_kind:kind,p_request_id:entry.request}),signal));
        if(!current())return {cancelled:true};
        if(error||!verifiedPlantReply(entry,data))throw error||Error('PLANT_RESULT_INVALID');
        if(data.state==='processing')return {processing:true};
        if(saved&&!store.clear(entry)&&store.read().entry)return {unknown:true};
        return data.state==='saved'?{data,entry}:{notReceived:true,entry};
      }catch(error){return !current()?{cancelled:true}:error?.code==='42501'?{denied:true}:{unknown:true};}
      finally{recoveryBusy.delete(key);}
    }
    let stats=null, statsIntent=0;
    const statsAssets=new Map();
    const statsContext=()=>tab==='stats'&&visible()&&verified&&actor&&scope?.coop_id===authorizedCoop
      ? {actor,coopId:authorizedCoop} : null;
    function clearStats(){
      ++statsIntent;stats?.clear();
      if(statsBoot){statsBoot.textContent='';statsBootRetry.hidden=true;}
    }
    function loadStatsAsset(tag,url,integrity){
      if(statsAssets.has(tag))return statsAssets.get(tag);
      const node=root.createElement(tag);
      node.integrity=integrity;node.crossOrigin='anonymous';
      if(tag==='script'){node.src=url;node.async=true;}
      else{node.rel='stylesheet';node.href=url;}
      const work=within(new Promise((resolve,reject)=>{
        node.onload=()=>resolve(true);node.onerror=reject;root.head.append(node);
      }),10000).then(r=>{if(!r)throw new Error('PLANT_STATS_ASSET_TIMEOUT');})
        .catch(error=>{statsAssets.delete(tag);node.remove();throw error;});
      statsAssets.set(tag,work);
      return work;
    }
    function loadStatsAssets(){
      return Promise.all([
        loadStatsAsset('link',statsHost.dataset.style,statsHost.dataset.styleIntegrity),
        loadStatsAsset('script',statsHost.dataset.script,statsHost.dataset.scriptIntegrity)
      ]);
    }
    async function openStats(){
      if(!statsHost||!statsContext())return;
      if(stats){stats.open();return;}
      const intent=++statsIntent;
      const current=()=>intent===statsIntent&&statsContext();
      statsBootRetry.hidden=true;statsBoot.textContent='월별 발전 통계를 불러오고 있습니다.';
      try{
        await loadStatsAssets();
        if(!current())return;
        stats=global.CoopPowerMonthlyStats.mount({
          root,client,host:el('plantStatsView'),getContext:statsContext,
          onDenied:()=>{invalidateScope();rootStatus('현재 조합의 발전소 관리 권한이 없습니다.');}
        });
        statsBoot.textContent='';stats.open();
      }catch{
        if(!current())return;
        if(!global.CoopPowerMonthlyStats)statsAssets.delete('script');
        statsBoot.textContent='월별 발전 통계를 불러오지 못했습니다.';statsBootRetry.hidden=false;
      }
    }
    const active=op=>!!op && editor.open && selected===op && op.token===ticket && op.owner===actor && verified && visible();
    const targetPlant=new URLSearchParams(global.location.search).get('plant');
    let targetPending=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(targetPlant||'');
    const normalized=status=>['건설중','건설 중','공사 중'].includes(String(status||'').trim())?'공사중':String(status||'').trim();
    const number=value=>value==null||value===''?null:Number(value);
    const readFields=()=>Object.fromEntries(keys.map(key=>{
      const n=input(key);
      if(n.type==='checkbox')return [key,n.checked];
      if(participation.has(key)&&input('project_type').value!=='participation')return [key,key==='generation_calc_method'?'direct_full':null];
      const raw=(n.value||'').trim();
      return [key,numerics.has(key)?number(global.ERPNumberInput.raw(raw)):raw||null];
    }));
    const draftKey=(id,subject=actor)=>subject+':'+id;
    const snapshot=obj=>JSON.stringify(keys.map(k=>obj[k]??null));
    const file=()=>fileEl.files?.[0]||null;
    const mk=(tag,txt,cls)=>{const n=root.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n;};
    function syncParticipation(){
      const on=input('project_type').value==='participation',box=el('coopParticipationFields');
      box.hidden=!on;box.disabled=!on;
      if(on&&!input('generation_calc_method').value)input('generation_calc_method').value='excluded';
    }
    function syncMonitorControls(automatic=false){
      const can=!!selected?.row&&!!scope?.dashboard_id,chosen=input('monitor_id').value;
      const b=input('monitor_public'),locked=!!chosen&&input('monitor_id').selectedOptions[0]?.disabled,available=can&&!!chosen&&!locked;
      input('monitor_id').disabled=!can;
      b.disabled=!available||normalized(input('status').value)!=='운영중';
      if(b.disabled&&!locked)b.checked=false;
      else if(automatic&&!b.disabled)b.checked=true;
    }
    function setMonitorChoices(row){
      const select=input('monitor_id');
      select.replaceChildren(new Option('연결 안 함',''));
      for(const m of scope.monitor||[])if(!m.site_id||m.site_id===row.id)select.append(new Option(m.name||'수집 발전소',m.id));
      if(row.monitor_id&&![...select.options].some(n=>n.value===row.monitor_id)){
        const inactive=new Option('연결된 수집기 · 현재 선택 불가',row.monitor_id);inactive.disabled=true;select.append(inactive);
      }
    }
    function showPhoto(){
      if(photoObject)URL.revokeObjectURL(photoObject);
      photoObject=file()?URL.createObjectURL(file()):'';
      const url=photoObject||plantUI.source(input('image_url').value);
      photoEl.hidden=!url;el('coopPlantPhotoEmpty').hidden=!!url;
      if(url)photoEl.src=url;else photoEl.removeAttribute('src');
    }
    function restoreFile(selectedFile){
      fileEl.value='';
      if(selectedFile){const dt=new DataTransfer();dt.items.add(selectedFile);fileEl.files=dt.files;}
      showPhoto();
    }
    function setFields(row){
      for(const key of keys){
        const node=form.elements.namedItem(key), value=key==='status'?normalized(row[key]):row[key];
        if(key==='status'&&value&&![...node.options].some(o=>o.value===value)){const option=root.createElement('option');option.value=option.textContent=value;node.append(option);}
        if(node.type==='checkbox')node.checked=value===true;
        else node.value=value??(key==='project_type'?'direct':'');
      }
      controls.set(row);syncParticipation();syncMonitorControls();global.ERPNumberInput.refresh(form);showPhoto();
    }
    function holdDraft(op=selected){
      if(!op?.row||!editor.open)return;
      const input=readFields();
      if(!file()&&snapshot(input)===op.baseline)drafts.delete(draftKey(op.id,op.owner));
      else {
        const previous=drafts.get(draftKey(op.id,op.owner));
        drafts.set(draftKey(op.id,op.owner),{input,file:file(),base:op.conflict&&previous?.base?previous.base:op.base,
          revision:op.conflict&&previous?previous.revision:op.row.revision,
          monitorExpected:op.conflict&&previous?previous.monitorExpected:op.monitorExpected});
      }
    }
    function close(refresh=true){
      const changed=selected?.refreshOnClose;
      holdDraft();rememberOps();history?.pause();opsIntent++;historyIntent++;
      selected=null;ticket++;if(editor.open)editor.close();restoreFile(null);el('coopPlantHistory').hidden=true;
      if(changed&&refresh)void load();
    }
    function paintSummary(row,summary=row?.summary){
      if(!row)return;
      el('coopPlantFormHeading').textContent=row.name||'발전소 상세 · 관리';
      const meter=scope?.monitor.find(m=>m.id===row.monitor_id||m.site_id===row.id),stage=global.CoopPlantPresentation.stage(row.progress);
      const kW=plantUI.metric(meter,'current_kw'),text=[
        row.capacity==null?'':plantUI.fmt(row.capacity)+' kW',
        [plantUI.statusOf(row.status),stage?.currentTitle].filter(Boolean).join(' · '),
        kW==null?'실시간 발전량 미확인':'현재 '+plantUI.fmt(kW)+' kW',
        summary?.last_inspection?'최근 점검 '+summary.last_inspection:'최근 점검 기록 없음',
        summary?.next_inspection?'다음 점검 '+summary.next_inspection:'다음 점검 미등록',
        '미조치·진행 중 '+(summary?.open_count??0)+'건',
        summary?.annual_cost==null?'올해 유지보수 비용 기록 없음':'올해 유지보수 '+plantUI.fmt(summary.annual_cost)+'원'
      ].filter(Boolean);
      el('coopPlantSummary').replaceChildren(...text.map(t=>mk('span',t)));
    }
    function acceptSummary(summary,owner){
      if(!summary||!verified||!scope||!actor)return;
      if(owner&&(owner.actor!==actor||owner.coop!==scope.coop_id))return;
      const id=owner?.plant??selected?.id;
      const item=scope.plants.find(p=>p.id===id);
      if(item){
        const before=signals(item).join('|');
        item.summary=summary;
        if(before!==signals(item).join('|'))renderPlants();
      }
      if(selected?.row&&selected.id===id){
        selected.row.summary=summary;
        paintSummary(selected.row,summary);
      }
    }
    function activateDetailTab(next,focus=false){
      if(!['public','ops','history'].includes(next)||!selected)return;
      if(next!==detailTab){
        if(detailTab==='ops'){rememberOps();opsIntent++;}
        if(detailTab==='history'){history?.pause();historyIntent++;}
        detailTab=next;
      }
      root.querySelectorAll('[data-detail-tab]').forEach(b=>{
        const on=b.dataset.detailTab===next;b.setAttribute('aria-selected',String(on));b.tabIndex=on?0:-1;
        el(b.getAttribute('aria-controls')).hidden=!on;
        if(on&&focus)b.focus({preventScroll:true});
      });
      if(next==='ops'&&selected.row)void loadOps(selected);
      if(next==='history'&&selected.row)void loadHistory(selected);
    }
    const scopeForImport=()=>{
      const accessible=verified && !!actor && !!scope?.dashboard_id && visible() && tab==='plants' && scope.import_allowed!==false;
      return {key:JSON.stringify([actor,scope?.coop_id,scope?.dashboard_id]),actor,coop:scope?.coop_id,dashboard:scope?.dashboard_id,
        accessible,visible:accessible&&scope.monitor.some(m=>m.is_active!==false&&!m.linked),ready:accessible&&!listRequest&&!editor.open};
    };
    const importView=global.PowerMonitorImport?.create({
      client,previewImport:()=>call('preview'),tenant:true,
      dialog:el('coopImportDialog'),button:el('coopMonitorImport'),getContext:scopeForImport,
      refresh:async (result,op)=>{
        const refreshed=await load(), view=scopeForImport();
        if(view.key===op.key && view.accessible){
          const done=result.created||result.linked?`새 발전소 ${result.created}곳 등록 · 기존 발전소 ${result.linked}곳 연결`:'이미 연결된 발전소는 그대로 두었습니다.';
          rootStatus(refreshed?done:done+' · 목록은 다시 확인해 주세요.');
        }
      }
    });
    function changeTab(next) {
      if(!['plants','monitor','stats'].includes(next))return;
      if(tab!==next){if(tab==='stats')clearStats();importView?.pause();close();tab=next;}
      el('coopPlantList').hidden=next!=='plants';el('coopMonitorList').hidden=next!=='monitor';
      if(statsHost)statsHost.hidden=next!=='stats';
      root.querySelectorAll('[data-plant-tab]').forEach(b=>{const on=b.dataset.plantTab===next;
        b.setAttribute('aria-pressed',String(on));b.classList.toggle('btn-success',on);b.classList.toggle('btn-outline-success',!on);});
      importView?.sync();
      if(next==='monitor'&&verified&&scope)renderMonitors();
      if(next==='stats')void openStats();
    }
    const signals=p=>{
      const s=p.summary||{},d=s.inspection_days,m=[];
      if(s.action_needed)m.push('조치 필요 '+s.action_needed+'건');
      if(s.incidents)m.push('장애 대응 중');
      if(d!=null)m.push(d<0?'점검 기한 초과':d===0?'점검 예정 D-day':'점검 예정 D-'+d);
      if(s.lease_expiring)m.push('임대차 만료 임박');
      if(s.insurance_expiring)m.push('보험 만기 임박');
      if(s.warranty_expiring)m.push('인버터 보증 만료 임박');
      return m;
    };
    const filter=plantUI.bindFilter(el('coopPlantFilters'),()=>{if(scope)renderPlants();},[['attention','조치·만료 확인 필요']]);
    function renderPlants(){
      plantUI.renderList(el('coopPlantCards'),{rows:scope.plants,meters:scope.monitor,filter:filter(),
        extraFilter:(p,k)=>k==='attention'&&signals(p).length>0,editLabel:'상세 · 관리',
        extraInfo:p=>{const labels=signals(p);if(!labels.length)return null;const out=mk('div',null,'plant-signal-row mt-1');out.append(...labels.map(s=>mk('span',s,'plant-signal')));return out;},
        onEdit:p=>{if(verified&&visible()&&!editor.open)void open(p.id);},onToggle:toggleMonitor,
        pending:()=>!!pendingToggle||hasPlantReceipt('plant_visibility')});
    }
    async function toggleMonitor({p,m,box,label}){
      if(!verified||!visible()||pendingToggle||hasPlantReceipt('plant_visibility')){box.checked=m.completed===true;return;}
      const op={actor,scope,revision};pendingToggle=op;box.disabled=true;
      const expected=m.completed===true,want=box.checked;
      try{
        const current=()=>op.actor===actor&&op.scope===scope&&op.revision===revision&&visible();
        const r=await sendPlant('plant_visibility',{id:m.id,site_id:p.id,expected,visible:want},current);
        if(!r.data)throw r.error||Error('PLANT_VISIBILITY_UNCONFIRMED');
        if(op.actor!==actor||op.scope!==scope||op.revision!==revision||!visible())return;
        m.completed=r.data.visible===true;
        if(tab==='monitor')renderMonitors();
        global.ErpWorkspaceResume?.checkpoint(box);rootStatus('');
      }catch(e){
        if(op.actor===actor&&op.scope===scope&&op.revision===revision&&visible()){
          if(dropRevokedAccess(e))return;
          rootStatus(hasPlantReceipt('plant_visibility')?'공개 설정의 저장 결과를 먼저 확인해 주세요.':
            e.code==='PT409'?'공개 설정이 바뀌었습니다. 목록을 갱신해 주세요.':'공개 설정을 저장하지 못했습니다.');
          el('plantReload').hidden=false;
        }
      }finally{
        if(pendingToggle===op)pendingToggle=null;
        if(op.scope===scope&&op.actor===actor&&op.revision===revision&&visible()){
          if(hasPlantReceipt('plant_visibility'))renderPlants();
          else if(box.isConnected){box.disabled=!m.completed&&normalized(p.status)!=='운영중';box.checked=m.completed===true;label.lastElementChild.textContent=box.checked?'공개':'숨김';}
          else renderPlants();
        }else if(op.actor===actor&&verified&&visible())void load();
      }
    }
    function renderMonitors(){
      const box=el('coopMonitorCards'),rows=scope.monitor;
      const plants=new Map(scope.plants.map(p=>[String(p.id),p]));
      box.replaceChildren();
      if(!rows.length)box.textContent='표시할 발전소가 없습니다.';
      for(const row of rows){
        const plant=row.site_id==null?null:plants.get(String(row.site_id));
        const card=root.createElement('article'),heading=root.createElement('h3'),description=root.createElement('p');
        card.className='border rounded-3 p-3';heading.className='h6';heading.textContent=row.name||'이름 없음';
        description.className='small mb-2';
        // completed is the monitor's visibility switch, not the site's construction stage.
        description.textContent=[plant?plantUI.statusLabel(plantUI.statusOf(plant.status)):null,
          row.completed===true?'모니터 공개':'모니터 숨김',
          row.capacity==null?null:`${row.capacity}kW`,row.linked?'기본정보 연결됨':'연결 전'].filter(Boolean).join(' · ');
        card.append(heading,description);
        box.append(card);
      }
    }
    function within(promise,ms=16000){
      let timer;return Promise.race([promise,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),ms);})]).finally(()=>clearTimeout(timer));
    }
    function load() {
      if(listRequest)return listRequest;
      if(!actor || !visible() || pendingToggle || editor.open || el('coopImportDialog').open)return Promise.resolve(false);
      const generation=revision,subject=actor;
      const current=()=>generation===revision && subject===actor && visible();
      el('plantReload').hidden=true;
      if(!scope)rootStatus('발전소 목록을 불러오고 있습니다.');
      const work=within(Promise.resolve().then(()=>call('list'))).then(r=>{
        if(!current())return false;
        if(r?.error?.code==='42501'||r?.status===401||r?.status===403){invalidateScope();rootStatus('현재 조합의 발전소 관리 권한이 없습니다.');return false;}
        if(!r||r.error||!Array.isArray(r.data?.plants)||!Array.isArray(r.data?.monitor))throw new Error();
        if(r.data.coop_id!==authorizedCoop){invalidateScope();rootStatus('현재 조합을 다시 확인해 주세요.');return false;}
        scope=r.data;verified=true;
        renderPlants();if(tab==='monitor')renderMonitors();
        const link=el('coopMonitorPublicLink'),publicInfo=scope.dashboard_public;
        const dashboardUrl=publicInfo?.visible===true?plantUI.source(publicInfo.url):'';
        el('coopMonitorPublic').textContent=!scope.dashboard_id?'모니터 미연결':publicInfo?.visible?'공개 중':'비공개';
        link.hidden=!dashboardUrl;if(dashboardUrl)link.href=dashboardUrl;else link.removeAttribute('href');
        el('plantAuthorized').hidden=false;
        const pending=hasPlantReceipt('plant_visibility');el('plantReload').hidden=!pending;
        rootStatus(pending?'공개 설정의 저장 결과를 먼저 확인해 주세요.':'');
        if(targetPending){
          targetPending=false;
          if(scope.plants.some(p=>p.id===targetPlant))void open(targetPlant);
        }
        if(tab==='stats')void openStats();
        return true;
      }).catch(()=>{if(current()){el('plantReload').hidden=false;rootStatus('목록을 확인하지 못했습니다.');}return false;})
        .finally(()=>{if(listRequest===work)listRequest=null;importView?.sync();});
      listRequest=work;importView?.sync();return work;
    }
    async function open(id) {
      if(!id||!verified)return;
      const op={id,owner:actor,token:++ticket,row:null};
      selected=op;fields.disabled=true;retry.hidden=true;retry.disabled=false;save.disabled=true;form.reset();showPhoto();
      setOps(null);opsFields.disabled=true;opsSave.disabled=true;opsRetry.hidden=true;opsRetry.disabled=false;opsStatus.textContent='';
      el('coopPlantHistory').hidden=true;
      el('coopPlantAdvanced').open=false;el('coopPlantLegacyMonitor').hidden=true;
      paintSummary(scope.plants.find(p=>p.id===id));activateDetailTab('public');
      notice.textContent='공개 정보를 불러오고 있습니다.';if(!editor.open)editor.showModal();
      try{
        const r=await within(Promise.resolve().then(()=>call('read',{id,public_only:true})));
        if(!active(op))return;
        if(!r||r.error||r.data?.id!==id)throw r?.error||new Error();
        op.row=r.data;setMonitorChoices(op.row);setFields(op.row);op.base=readFields();op.baseline=snapshot(op.base);
        op.monitorExpected={id:op.row.monitor_id??null,visible:op.row.monitor_public===true};
        paintSummary(op.row);el('coopPlantLegacyMonitor').hidden=!op.row.monitor_url;
        const key=draftKey(id),writing=writes.get(key),pending=hasPlantReceipt('plant_public',id)||!!writing?.unknown;
        const newest=drafts.get(key);
        if(newest){setFields(newest.input);restoreFile(newest.file);}
        op.conflict=!!newest && (newest.revision!==op.row.revision||JSON.stringify(newest.monitorExpected)!==JSON.stringify(op.monitorExpected));
        fields.disabled=false;save.disabled=op.conflict||!!writing||pending;retry.hidden=!pending||!!writing&&!writing.unknown;
        notice.textContent=pending?'이전 저장 결과를 먼저 확인해 주세요.':
          op.conflict?'다른 곳에서 기본정보가 변경됐습니다. 내 수정 내용은 남아 있습니다.'
          :writing?'기본정보를 저장하고 있습니다.':newest?'작성 중이던 내용을 불러왔습니다.':'';
        if(op.conflict&&!writing&&!pending){retry.hidden=false;retry.textContent='최신 정보에 내 수정 다시 적용';}
        else if(pending)retry.textContent='저장 결과 확인';
        else retry.textContent='다시 확인';
        if(detailTab!=='public')activateDetailTab(detailTab);
      }catch(error){if(active(op)&&!dropRevokedAccess(error)){notice.textContent=error?.code==='42501'?'이 발전소를 볼 권한이 없습니다.':'정보를 확인하지 못했습니다.';
        retry.hidden=false;retry.textContent='다시 확인';}}
    }
    async function submit(event) {
      event.preventDefault();let op=selected;
      if(!active(op)||!op.row||op.conflict||save.disabled)return;
      const key=draftKey(op.id),initial=readFields(),chosenFile=file(),request={sent:{...initial},initial,chosenFile,unknown:false};
      if(writes.has(key)||hasPlantReceipt('plant_public',op.id))return;
      writes.set(key,request);save.disabled=true;retry.hidden=true;notice.textContent='기본정보를 저장하고 있습니다.';
      const ownerScope=scope?.coop_id, sameOwner=()=>!!ownerScope&&scope?.coop_id===ownerScope&&actor===op.owner;
      const receipt=global.CoopDisplayImages.uploadReceipt(client,sameOwner);
      const cleanup=()=>receipt.rollback();
      const sameInput=()=>snapshot(readFields())===snapshot(initial)&&file()===chosenFile;
      const result=Promise.resolve().then(async()=>{
        if(!active(op))return {cancelled:true};
        if(chosenFile){
          if(!plantUI.validPhoto(chosenFile))return {uploadFailed:true};
          const path=`site-home/${ownerScope}/power-plants/${crypto.randomUUID()}.${chosenFile.name.split('.').pop().toLowerCase()}`;
          try{request.sent.image_url=await global.CoopDisplayImages.upload(client,chosenFile,path,()=>!request.preparationExpired&&active(op)&&sameInput(),undefined,receipt);}
          catch{await cleanup();return {uploadFailed:true};}
        }
        if(request.preparationExpired||!active(op)||!sameInput()){await cleanup();return {cancelled:true};}
        const payload={id:op.id,revision:op.row.revision,...request.sent};
        if(initial.monitor_id!==op.base.monitor_id||initial.monitor_public!==op.base.monitor_public)payload.monitor_expected=op.monitorExpected;
        else {delete payload.monitor_id;delete payload.monitor_public;}
        return {payload};
      }).catch(()=>({uploadFailed:true}));
      const finish=r=>{
        if(writes.get(key)!==request)return;
        const sent=request.sent;
        const ok=r?.data?.id===op.id && typeof r.data.changed==='boolean',denied=r?.rejected;
        if(ok||denied||r?.cancelled||r?.uploadFailed||r?.notSent||r?.notReceived||r?.blocked)writes.delete(key);
        else {request.unknown=true;request.entry=r?.entry||request.entry;}
        if(denied||r?.notSent||r?.notReceived||r?.blocked||r?.cancelled)void cleanup();
        if(denied&&dropRevokedAccess(r.error))return;
        // A reopened editor may have newer unsaved fields. Bind this receipt only
        // to the same record and revision; never close the second dialog.
        const reopened=!active(op)&&active(selected)&&selected.id===op.id&&selected.row
          &&(selected.row.revision===op.row.revision||ok&&selected.row.revision===r.data.revision);
        if(reopened)op=selected;
        if(!active(op)){
          const d=drafts.get(key);
          if(ok&&d&&snapshot(d.input)===snapshot(initial)&&d.file===chosenFile)drafts.delete(key);
          else if(ok&&d)drafts.set(key,{input:d.input,file:d.file,base:sent,revision:r.data.revision,
            monitorExpected:{id:sent.monitor_id,visible:sent.monitor_public}});
          if(ok&&!editor.open&&sameOwner())void load();
          if(!r?.recovering&&selected?.id===op.id&&active(selected)&&selected.row){
            holdDraft(selected);
            if(detailTab==='public')void open(op.id);
            else {retry.hidden=false;retry.textContent='다시 확인';notice.textContent='최신 기본정보를 다시 확인해 주세요.';}
          }
          return;
        }
        if(ok){
          const unchanged=sameInput(),before=op.base.image_url;
          op.conflict=false;op.row.revision=r.data.revision;op.base=sent;op.baseline=snapshot(sent);
          op.monitorExpected={id:sent.monitor_id,visible:sent.monitor_public};
          if(file()===chosenFile&&input('image_url').value===(initial.image_url||'')){
            input('image_url').value=sent.image_url||'';restoreFile(null);
          }
          op.refreshOnClose=true;
          if(unchanged){
            setFields(sent);checkpoint(form);drafts.delete(key);retry.hidden=true;
            if(detailTab==='public'&&!reopened)close();
            else {
              Object.assign(op.row,sent);paintSummary(op.row);
              save.disabled=false;notice.textContent='기본정보를 저장했습니다.';
            }
          }
          else {holdDraft(op);save.disabled=false;notice.textContent='먼저 입력한 내용은 저장됐습니다. 그 뒤에 바꾼 내용은 아직 저장되지 않았습니다.';}
          if(r.data.changed)void global.CoopDisplayImages.askRemoval(client,{
            before,after:sent.image_url,coop:ownerScope,dashboard:scope?.dashboard_id,current:sameOwner
          });
        }else if(denied){
          op.conflict=r.error.code==='PT409';
          save.disabled=op.conflict||r.error.code==='42501';
          retry.hidden=!op.conflict;retry.textContent='최신 값 다시 확인';
          notice.textContent=op.conflict?'다른 곳에서 기본정보가 변경됐습니다. 현재 입력은 그대로 있습니다.':'입력값과 현재 권한을 확인해 주세요.';
        }else if(r?.uploadFailed||r?.cancelled||r?.notSent||r?.notReceived){
          save.disabled=op.conflict;notice.textContent=r?.uploadFailed?'사진을 올리지 못했습니다. 파일을 확인해 주세요.':
            r?.notReceived?'미접수를 확인했습니다. 입력한 내용으로 다시 저장할 수 있습니다.':
              '변경을 저장하지 않았습니다. 입력한 내용을 확인해 주세요.';
        }else {notice.textContent='저장 결과를 확인하지 못했습니다. 다시 저장하기 전에 결과를 확인해 주세요.';
          retry.hidden=false;retry.textContent='저장 결과 확인';}
      };
      request.finish=finish;
      const prepared=await within(result);
      if(!prepared){request.preparationExpired=true;finish({uploadFailed:true});return;}
      if(!prepared.payload){finish(prepared);return;}
      finish(await sendPlant('plant_public',prepared.payload,()=>active(op)&&sameInput()));
    }
    function setupOps(){
      for(const [title,group] of opsGroups){
        const card=mk('section',null,'plant-ops-card'),h=mk('h3',title,'h6'),grid=mk('div',null,'plant-grid');
        card.append(h,grid);
        for(const [key,label,type,max=200] of group){
          const wrap=mk('div'),l=mk('label',label,'form-label mb-1');
          const input=Array.isArray(type)?mk('select',null,'form-select'):type==='textarea'?mk('textarea',null,'form-control'):mk('input',null,'form-control');
          if(Array.isArray(type))input.append(new Option('미입력',''),...type.map(v=>new Option(v,v)));
          else if(type!=='textarea')input.type=type==='date'?'date':'text';
          input.name=key;input.id='plantOps-'+key;l.htmlFor=input.id;
          if(input.tagName!=='SELECT')input.maxLength=max;
          if(type==='textarea')input.rows=2;
          if(type==='copy'){
            const controls=mk('div',null,'input-group'),button=mk('button','복사','btn btn-outline-secondary');
            button.type='button';button.setAttribute('aria-label',label+' 복사');button.onclick=async()=>{
              const o=selected,value=input.value;if(!active(o)||detailTab!=='ops'||!value)return;
              try{await navigator.clipboard.writeText(value);if(active(o)&&detailTab==='ops')opsStatus.textContent='복사했습니다.';}
              catch{if(active(o)&&detailTab==='ops')opsStatus.textContent='복사하지 못했습니다.';}
            };
            controls.append(input,button);wrap.append(l,controls);
          }else wrap.append(l,input);
          grid.append(wrap);
        }
        opsFields.append(card);
      }
    }
    const opsValues=()=>Object.fromEntries(opsKeys.map(k=>[k,opsForm.elements.namedItem(k).value.trim()||null]));
    const opsShape=v=>JSON.stringify(opsKeys.map(k=>v?.[k]??null));
    function setOps(values){
      for(const k of opsKeys){
        const n=opsForm.elements.namedItem(k),v=values?.[k]||'';
        if(n.tagName==='SELECT'){
          for(const opt of [...n.options])if(opt.dataset.legacy)opt.remove();
          if(v&&![...n.options].some(o=>o.value===v)){const o=new Option(v,v);o.dataset.legacy='1';n.append(o);}
        }
        n.value=v;
      }
    }
    function rememberOps(){
      const op=selected;
      if(detailTab!=='ops'||!op?.ops||!editor.open||opsFields.disabled)return;
      const value=opsValues(),key=draftKey(op.id,op.owner),prior=opsDrafts.get(key);
      if(opsShape(value)===opsShape(op.ops.base))opsDrafts.delete(key);
      else opsDrafts.set(key,{value,base:op.ops.conflict&&prior?prior.base:op.ops.base,revision:op.ops.conflict&&prior?prior.revision:op.ops.revision});
    }
    async function loadOps(op,{force=false,rebase=false}={}){
      if(!active(op)||detailTab!=='ops'||!op.row||(!force&&op.ops)||op.readingOps===opsIntent)return;
      const seq=++opsIntent,key=draftKey(op.id,op.owner),same=()=>active(op)&&detailTab==='ops'&&opsIntent===seq;
      // Only a fully loaded form may update the draft. Cleared controls aren't user edits.
      op.readingOps=seq;op.ops=null;
      opsFields.disabled=true;opsSave.disabled=true;opsRetry.hidden=true;opsRetry.disabled=false;setOps(null);
      opsStatus.textContent='운영 정보를 불러오고 있습니다.';
      try{
        const r=await within(call('read',{id:op.id}));
        if(!same())return;
        if(!r||r.error||r.data?.id!==op.id||!r.data.ops||!Object.hasOwn(r.data,'ops_revision'))throw r?.error||Error('OPS');
        const {ops,ops_revision:rv,summary}=r.data;
        const base=Object.fromEntries(opsKeys.map(k=>[k,ops[k]??null]));
        const draft=opsDrafts.get(key);
        op.ops={base,revision:rv,conflict:!!draft&&draft.revision!==rv&&!rebase};
        if(draft&&rebase){
          const merged={...base};
          for(const k of opsKeys)if(draft.value[k]!==draft.base[k])merged[k]=draft.value[k];
          setOps(merged);rememberOps();
        }else setOps(draft?.value||base);
        const write=opsWrites.get(key),pending=hasPlantReceipt('plant_ops',op.id)||!!write?.unknown;
        opsFields.disabled=false;opsSave.disabled=op.ops.conflict||!!write||pending;
        opsRetry.hidden=(!op.ops.conflict&&!pending)||!!write&&!write.unknown;
        opsRetry.textContent=pending?'저장 결과 확인':op.ops.conflict?'최신 정보에 내 수정 다시 적용':'다시 확인';
        opsStatus.textContent=pending?'이전 저장 결과를 먼저 확인해 주세요.':
          op.ops.conflict?'다른 곳에서 운영 정보가 변경됐습니다. 내 수정 내용은 남아 있습니다.'
          :write?'운영 정보를 저장하고 있습니다.':rebase?'최신 운영 정보에 내 수정 항목만 다시 넣었습니다.':draft?'작성 중이던 내용을 불러왔습니다.':'';
        acceptSummary(summary);
      }catch(e){
        if(same()&&!dropRevokedAccess(e)){opsRetry.hidden=false;opsRetry.textContent='다시 확인';opsStatus.textContent=e.code==='42501'?'운영 정보를 볼 권한이 없습니다.':'운영 정보를 불러오지 못했습니다.';}
      }finally{if(op.readingOps===seq)op.readingOps=null;}
    }
    async function submitOps(event){
      event.preventDefault();
      let op=selected;if(!active(op)||detailTab!=='ops'||!op.ops||op.ops.conflict||opsFields.disabled||opsSave.disabled)return;
      const key=draftKey(op.id,op.owner),sent=opsValues();if(opsWrites.has(key)||hasPlantReceipt('plant_ops',op.id))return;
      const write={sent,unknown:false};opsWrites.set(key,write);opsSave.disabled=true;opsRetry.hidden=true;rememberOps();
      opsStatus.textContent='운영 정보를 저장하고 있습니다.';
      function finish(r){
        if(opsWrites.get(key)!==write)return;
        const ok=r?.data?.id===op.id&&Object.hasOwn(r.data,'ops_revision'),denied=r?.rejected;
        if(denied&&dropRevokedAccess(r.error))return;
        if(!active(op)&&active(selected)&&selected.id===op.id&&selected.ops&&
           (selected.ops.revision===op.ops.revision||ok&&selected.ops.revision===r.data.ops_revision))op=selected;
        if(ok||denied||r?.notReceived||r?.notSent||r?.cancelled||r?.blocked)opsWrites.delete(key);
        else {write.unknown=true;write.entry=r?.entry||write.entry;}
        if(ok){
          const cached=opsDrafts.get(key);
          if(cached&&opsShape(cached.value)===opsShape(sent))opsDrafts.delete(key);
          else if(cached)opsDrafts.set(key,{...cached,base:sent,revision:r.data.ops_revision});
        }
        // A different tab in this same dialog still owns the submitted form.
        if(!active(op)){
          if(!r?.recovering&&selected?.id===op.id&&active(selected)){
            selected.ops=null;
            if(detailTab==='ops')void loadOps(selected,{force:true});
          }
          return;
        }
        if(ok){
          const same=opsShape(opsValues())===opsShape(sent);
          op.ops={revision:r.data.ops_revision,base:sent,conflict:false};acceptSummary(r.data.summary);
          if(same){checkpoint(opsForm);opsStatus.textContent='운영 정보를 저장했습니다.';}
          else {rememberOps();opsStatus.textContent='먼저 입력한 내용은 저장됐습니다. 이후 변경은 아직 저장되지 않았습니다.';}
          opsSave.disabled=false;opsRetry.hidden=true;
        }else{
          op.ops.conflict||=r?.error?.code==='PT409';
          const pending=hasPlantReceipt('plant_ops',op.id)||write.unknown&&opsWrites.has(key);
          opsSave.disabled=op.ops.conflict||pending||r?.error?.code==='42501';opsRetry.hidden=!op.ops.conflict&&!pending;
          opsRetry.textContent=pending?'저장 결과 확인':op.ops.conflict?'최신 정보에 내 수정 다시 적용':'다시 확인';
          opsStatus.textContent=pending?'저장 결과를 확인하지 못했습니다. 다시 저장하기 전에 결과를 확인해 주세요.':op.ops.conflict
            ?'다른 곳에서 운영 정보가 변경됐습니다. 현재 입력은 그대로 있습니다.'
            :r?.notReceived?'미접수를 확인했습니다. 입력한 내용으로 다시 저장할 수 있습니다.'
              :'저장되지 않았습니다. 입력값과 현재 권한을 확인해 주세요.';
        }
      }
      write.finish=finish;
      finish(await sendPlant('plant_ops',{id:op.id,ops_revision:op.ops.revision,ops:sent},
        ()=>active(op)&&detailTab==='ops'&&opsShape(opsValues())===opsShape(sent)));
    }
    async function confirmPlantSave(op,kind){
      const isOps=kind==='plant_ops',map=isOps?opsWrites:writes,key=draftKey(op.id,op.owner),write=map.get(key);
      const message=isOps?opsStatus:notice,button=isOps?opsRetry:retry;
      const current=()=>active(op)&&detailTab===(isOps?'ops':'public');
      if(!current()||button.disabled||write&&!write.unknown)return;
      if(isOps)rememberOps();else holdDraft(op);
      button.disabled=true;message.textContent='저장 결과를 확인하고 있습니다.';
      const result=await checkPlant(kind,op.id,current,write?.entry);
      if(!active(op))return;
      button.disabled=false;
      if(!current()||result.cancelled){
        message.textContent='저장 결과를 다시 확인해 주세요.';
        return;
      }
      if(result.processing||result.busy){message.textContent='서버에서 앞선 저장을 처리 중입니다. 잠시 후 결과를 다시 확인해 주세요.';return;}
      if(result.denied){invalidateScope();rootStatus('현재 조합의 발전소 관리 권한이 없습니다.');return;}
      if(result.unknown){message.textContent='저장 결과를 확인하지 못했습니다. 다시 확인해 주세요.';return;}
      if(isOps)rememberOps();else holdDraft(op);
      if(result.entry&&write?.entry?.request===result.entry.request){
        write.finish({...result,recovering:true});
        if(!current())return;
        if(result.notReceived&&!(isOps?opsSave:save).disabled)return;
      }
      if(isOps){
        await loadOps(op,{force:true});
        if(!current())return;
      }else{
        await open(op.id);
        if(!active(selected)||selected?.id!==op.id||detailTab!=='public')return;
      }
      if(!message.textContent||result.data&&!(/다른 곳|확인하지 못/.test(message.textContent)))
        message.textContent=result.data?'앞선 저장이 완료된 것을 확인했습니다.':result.notReceived
          ?'미접수를 확인했습니다. 입력한 내용으로 다시 저장할 수 있습니다.':message.textContent;
      else if(result.notReceived&&!(/다른 곳|확인하지 못/.test(message.textContent)))
        message.textContent='미접수를 확인했습니다. 입력한 내용으로 다시 저장할 수 있습니다.';
    }
    function checkpoint(node){resume?.checkpoint?.(node);}
    function readHistoryAsset(){
      if(historyAsset)return historyAsset;
      const moduleReady=()=>global.CoopPlantHistory?.version==='1.3.1'&&typeof global.CoopPlantHistory.create==='function';
      const deadlineReady=()=>typeof global.ERPReadDeadline?.run==='function'&&typeof global.ERPReadDeadline?.query==='function';
      const loadAsset=(src,integrity,ready)=>{
        if(ready())return Promise.resolve();
        return new Promise((resolve,reject)=>{
          const s=root.createElement('script');let done=false;
          const finish=ok=>{if(done)return;done=true;clearTimeout(timer);s.onload=s.onerror=null;
            if(ok)resolve();else{s.remove();reject(Error('PLANT_HISTORY_ASSET'));}};
          const timer=setTimeout(()=>finish(false),10000);
          s.src=src;s.integrity=integrity;s.crossOrigin='anonymous';s.onload=()=>finish(ready());s.onerror=()=>finish(false);root.head.append(s);
        });
      };
      historyAsset=Promise.allSettled([
        loadAsset('/erp/erp_read_deadline.js?v=1.0.0','sha384-z836MMrOjYxj6K1bX/Zoozz9LLGl9UHlO7EPJJGYqAheJXXkv4a/EYvhVzDDX0cj',deadlineReady),
        loadAsset('/erp/coop_plant_history_v1_4.js?v=cf-294e2d8fb556afdbb4dbf403d8e71cca','sha384-Ue7OYD87uTyiu3/cxc56WVpktsXkg6HZ6lZZZlow5IfMpLh1KdgGVAsu1MhvUEy9',moduleReady)
      ]).then(results=>{
        if(results.some(result=>result.status==='rejected'))throw Error('PLANT_HISTORY_ASSET');
        return global.CoopPlantHistory;
      }).catch(e=>{historyAsset=null;throw e;});
      return historyAsset;
    }
    async function loadHistory(op){
      if(!active(op)||detailTab!=='history')return;
      const gen=++historyIntent,host=el('coopPlantHistory'),same=()=>active(op)&&detailTab==='history'&&historyIntent===gen;
      if(!history){host.hidden=false;host.textContent='이력을 불러오고 있습니다.';}
      try{
        const api=await readHistoryAsset();if(!same())return;
        history??=api.create({host,client,checkpoint,onSummary:acceptSummary,context:()=>({
          actor,coop:scope?.coop_id,plant:selected?.row?.id,active:active(selected)&&detailTab==='history'
        })});
        history.activate();
        host.hidden=false;
      }catch{
        if(same()){host.hidden=false;const b=mk('button','다시 확인','btn btn-sm btn-outline-secondary');b.type='button';b.onclick=()=>void loadHistory(op);
          host.replaceChildren(mk('p','이력을 불러오지 못했습니다.'),b);}
      }
    }
    function pause(){
      clearStats();close(false);revision++;listRequest=null;importView?.pause();
    }
    function dropRevokedAccess(error){
      if(error?.message!=='COOP_POWER_PLANT_DENIED'&&!['PGRST301','PGRST302','PGRST303','PT401','PT403'].includes(error?.code))return false;
      invalidateScope();rootStatus('현재 조합의 발전소 관리 권한이 없습니다.');
      return true;
    }
    function invalidateScope(){
      pause();verified=false;scope=null;drafts.clear();writes.clear();opsDrafts.clear();opsWrites.clear();history?.clear();
      targetPending=false;
      el('plantAuthorized').hidden=true;el('coopPlantCards').replaceChildren();el('coopMonitorCards').replaceChildren();setOps(null);
      form.reset();fields.disabled=true;save.disabled=true;opsFields.disabled=true;opsSave.disabled=true;
      input('monitor_id').replaceChildren();input('image_url').value='';showPhoto();
      el('coopPlantSummary').replaceChildren();el('coopPlantFormHeading').textContent='발전소 상세 · 관리';
      el('coopMonitorPublicLink').removeAttribute('href');el('coopMonitorPublicLink').hidden=true;
    }
    setupOps();
    opsForm.addEventListener('input',rememberOps);opsForm.addEventListener('change',rememberOps);opsForm.addEventListener('submit',submitOps);
    opsRetry.onclick=()=>{
      if(!selected)return;rememberOps();
      if(hasPlantReceipt('plant_ops',selected.id)||opsWrites.get(draftKey(selected.id,selected.owner))?.unknown)
        return void confirmPlantSave(selected,'plant_ops');
      void loadOps(selected,{force:true,rebase:selected.ops?.conflict===true});
    };
    input('project_type').addEventListener('change',syncParticipation);
    input('monitor_id').addEventListener('change',()=>syncMonitorControls(true));
    for(const b of root.querySelectorAll('[data-detail-tab]')){
      b.addEventListener('click',()=>activateDetailTab(b.dataset.detailTab));
      b.addEventListener('keydown',e=>{
        const tabs=['public','ops','history'],i=tabs.indexOf(b.dataset.detailTab);
        const next={ArrowLeft:tabs[(i+2)%3],ArrowRight:tabs[(i+1)%3],Home:tabs[0],End:tabs[2]}[e.key];
        if(next){e.preventDefault();activateDetailTab(next,true);}
      });
    }
    el('coopPlantClose').addEventListener('click',close);
    fileEl.addEventListener('change',()=>{
      if(file()&&!plantUI.validPhoto(file())){fileEl.value='';notice.textContent='JPG·PNG·WebP·HEIC 사진을 8MB 이하로 선택해 주세요.';}
      showPhoto();
    });
    el('coopPlantPhotoRemove').onclick=()=>{input('image_url').value='';restoreFile(null);};
    editor.addEventListener('cancel',e=>{e.preventDefault();close();});
    form.addEventListener('submit',submit);
    retry.addEventListener('click',()=>{
      const op=selected;if(!op)return;
      if(hasPlantReceipt('plant_public',op.id)||writes.get(draftKey(op.id,op.owner))?.unknown)
        return void confirmPlantSave(op,'plant_public');
      const previously=drafts.get(draftKey(op.id)),input=readFields();
      if(op.conflict && previously?.base && !writes.has(draftKey(op.id)) && retry.textContent==='최신 정보에 내 수정 다시 적용'){
        const combined={...op.base};
        for(const k of keys)if(input[k]!==previously.base[k])combined[k]=input[k];
        op.conflict=false;setFields(combined);holdDraft(op);save.disabled=false;retry.hidden=true;
        notice.textContent='최신 정보에 내 수정 항목만 다시 넣었습니다. 확인하고 저장해 주세요.';return;
      }
      holdDraft();void open(op.id);
    });
    el('plantReload').addEventListener('click',async()=>{
      if(!hasPlantReceipt('plant_visibility'))return load();
      if(pendingToggle||el('plantReload').disabled)return;
      const subject=actor,tenant=authorizedCoop,seq=revision,current=()=>actor===subject&&authorizedCoop===tenant&&revision===seq&&verified&&visible();
      el('plantReload').disabled=true;rootStatus('공개 설정의 저장 결과를 확인하고 있습니다.');
      const result=await checkPlant('plant_visibility',null,current);
      el('plantReload').disabled=false;
      if(!current())return;
      if(result.denied){invalidateScope();rootStatus('현재 조합의 발전소 관리 권한이 없습니다.');return;}
      if(result.unknown||result.processing||result.busy){rootStatus(result.unknown?'저장 결과를 확인하지 못했습니다. 다시 확인해 주세요.':
        '앞선 저장을 처리 중입니다. 잠시 후 결과를 다시 확인해 주세요.');return;}
      if(await load()&&current()){
        if(result.data)rootStatus('앞선 공개 설정이 저장된 것을 확인했습니다.');
        else if(result.notReceived)rootStatus('미접수를 확인했습니다. 공개 설정을 다시 바꿀 수 있습니다.');
      }
    });
    statsBootRetry?.addEventListener('click',()=>void openStats());
    root.querySelectorAll('[data-plant-tab]').forEach(button=>button.addEventListener('click',()=>changeTab(button.dataset.plantTab)));
    global.addEventListener('pagehide',pause);
    global.addEventListener('pageshow',event=>{if(event.persisted&&tab==='stats')void load();});
    global.addEventListener('beforeunload',event=>{
      rememberOps();
      if(!drafts.size&&!writes.size&&!opsDrafts.size&&!opsWrites.size&&!history?.dirty()
        &&!(selected?.row&&(file()||snapshot(readFields())!==selected.baseline)))return;
      event.preventDefault();event.returnValue='';
    });
    root.addEventListener('visibilitychange',()=>{if(!visible())pause();else void load();});
    if(global.frameElement)new MutationObserver(()=>{if(!visible())pause();else void load();})
      .observe(global.frameElement,{attributes:true,attributeFilter:['hidden']});
    async function start(){
      const {data,error}=await client.auth.getUser();
      if(error||!data?.user?.id){rootStatus('ERP에 로그인한 뒤 다시 열어 주세요.');return false;}
      actor=data.user.id;
      const runtime=await guard.getRuntime(client);
      if(!runtime?.coop_id||runtime.is_active===false){rootStatus('현재 조합의 발전소 관리 권한이 없습니다.');return false;}
      authorizedCoop=runtime.coop_id;
      client.auth.onAuthStateChange?.((event,session)=>{if(event==='SIGNED_OUT'||(session?.user?.id&&session.user.id!==actor)){
        invalidateScope();actor='';authorizedCoop='';rootStatus('ERP에 다시 로그인해 주세요.');
      }});
      resume?.register?.({authorize:async runtime=>{
        if(runtime?.coop_id!==authorizedCoop){invalidateScope();return false;}
        const r=await call('access'),ok=!r.error&&r.data?.allowed===true&&r.data.coop_id===authorizedCoop;
        if(!ok)invalidateScope();return ok;},busy:()=>writes.size>0||opsWrites.size>0||editor.open,refresh:load});
      return load();
    }
    return {start,load,pause};
  }
  global.CoopPowerPlants={mount};
  if(global.supabase && global.ErpRuntimeGuard && document.getElementById('coopPlantCards')){
    const client=global.supabase.createClient('https://ifdqlwxgqgsvnawmhlfc.supabase.co','sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h',{
      global:{headers:{'x-erp-host':global.CoopRouteGuard?.getErpRuntimeHost(global.location)||global.location.hostname}}
    });
    void mount({client}).start().catch(()=>{document.getElementById('plantStatus').textContent='ERP 접속을 확인하지 못했습니다. ERP 홈에서 다시 열어 주세요.';});
  }
})(window);
