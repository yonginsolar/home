/* UI modal revision: 20261013.1 — preserve business versions, authority and drafts. */
/* v1.3.2 — Keep sales results scoped to the selected period. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const money = value => `${Number(value || 0).toLocaleString('ko-KR')}원`;
  const count = value => Number(value || 0).toLocaleString('ko-KR');
  const node = (tag,text,cls) => {const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
  window.FestivalWorkspaceTools = { init({rpc,getEvent,getItems,editable,isBusy,onChanged,onStockChanged,readable,status,today,beginRead=()=>()=>true,getOwner=()=> 'workspace'}) {
    let busy=false,inventoryOffset=0,inventoryRevision=0,settingsEvent=null;
    let inventoryDraftEventId=null, inventoryRead=null, inventoryRetryOffset=0;
    const inventoryDrafts=new Map();
    const draftFields=['eventUseItem','eventUseDate','eventUseType','eventUseQuantity','eventUseNote'];
    function rememberInventoryDraft() {
      if(!inventoryDraftEventId)return;
      inventoryDrafts.set(inventoryDraftEventId,{
        values:Object.fromEntries(draftFields.map(id=>[id,$(id).value]))
      });
    }
    const dialog=$('eventSettingsDialog');
    const settingsDrafts=new Map(),settingsFields=['editEventName','editEventDate','eventNoCash','guideActivity','guidePrice','guideCoupon','guideCouponValue','guideShowDate','guideTime','guideCapacity'];
    let settingsRow=null,settingsOwner='';
    const settingsValues=()=>Object.fromEntries(settingsFields.map(id=>[id,$(id).type==='checkbox'?$(id).checked:$(id).value]));
    const settingsFingerprint=v=>JSON.stringify(settingsFields.map(id=>['guidePrice','guideCouponValue','guideCapacity'].includes(id)?String(v[id]).replace(/,/g,''):v[id]));
    const settingsCurrent=row=>row&&row===settingsRow&&row.owner===getOwner();
    function rememberSettings(){
      const row=settingsRow;if(!settingsCurrent(row))return;
      row.values=settingsValues();const dirty=settingsFingerprint(row.values)!==settingsFingerprint(row.baseline);
      if(dirty)settingsDrafts.set(row.key,row);else settingsDrafts.delete(row.key);
      if($('eventSettingsDraftStatus'))$('eventSettingsDraftStatus').textContent=dirty?'작성 중 · 미저장':'';
      if($('discardEventSettings'))$('discardEventSettings').disabled=busy||!editable||!dirty;
      if(!dirty)window.ErpWorkspaceResume?.checkpoint?.($('eventSettingsForm'));
    }
    function openSettings(){
      rememberSettings();const owner=getOwner();if(!owner)return;
      if(settingsOwner!==owner){settingsDrafts.clear();settingsOwner=owner;}
      settingsEvent=getEvent();const g=settingsEvent.guide_settings||{};
      const key=JSON.stringify([owner,settingsEvent.id]),draft=settingsDrafts.get(key);
      settingsRow=draft||{owner,key,event:settingsEvent,values:{editEventName:settingsEvent.event_name,editEventDate:settingsEvent.event_date,eventNoCash:settingsEvent.no_cash_sales===true,guideActivity:g.activity_name||'태양광 선풍기 만들기 체험',guidePrice:String(g.unit_price??2000),guideCoupon:g.coupon_enabled===true,guideCouponValue:String(g.coupon_value??3000),guideShowDate:g.show_date===true,guideTime:g.time_text||'',guideCapacity:g.capacity==null?'':String(g.capacity)}};
      for(const id of settingsFields)if($(id).type==='checkbox')$(id).checked=settingsRow.values[id];else $(id).value=settingsRow.values[id]??'';
      settingsRow.baseline ||= settingsValues();settingsEvent=settingsRow.event;
      $('eventSettingsStatus').textContent='';syncSettings();rememberSettings();
    }
    $('eventSettingsForm').addEventListener('input',rememberSettings);
    $('eventSettingsForm').addEventListener('change',rememberSettings);
    $('discardEventSettings')?.addEventListener('click',async()=>{
      const row=settingsRow,values=settingsFingerprint(settingsValues());if(!settingsCurrent(row)||busy||!editable||!dialog.open)return;
      if(!await window.CoopDialog.confirm('이 초안을 버릴까요?'))return;
      if(!settingsCurrent(row)||busy||!dialog.open||getEvent()?.id!==row.event.id||values!==settingsFingerprint(settingsValues()))return;
      const focus=document.activeElement;settingsDrafts.delete(row.key);settingsRow=null;openSettings();if([document.body,dialog,$('discardEventSettings')].includes(focus))$('editEventName').focus({preventScroll:true});
    });
    window.addEventListener('beforeunload',event=>{rememberSettings();if(settingsDrafts.size){event.preventDefault();event.returnValue='';}});
    const showError=(id,error)=>{$(id).textContent=readable(error);$(id).classList.add('error');};
    async function run(fn,id='eventSettingsStatus') {
      if(busy||isBusy())return;
      busy=true;
      dialog.querySelectorAll('button,input').forEach(e=>{e.disabled=true;});
      try{await fn();}catch(e){showError(id,e);}finally{busy=false;dialog.querySelectorAll('button').forEach(e=>{e.disabled=!editable;});syncSettings();}
    }
    function syncSettings() {
      $('eventSettingsForm').querySelectorAll('input').forEach(e=>{e.disabled=busy||!editable;});
      const noCash=$('eventNoCash').checked;
      $('guidePrice').disabled=busy||!editable||noCash;
      $('guideCoupon').disabled=busy||!editable||noCash;
      $('guideCouponValue').disabled=busy||!editable||noCash||!$('guideCoupon').checked;
      $('guideCouponValue').required=$('guideCoupon').checked&&!noCash;
      if($('discardEventSettings'))$('discardEventSettings').disabled=busy||!editable||!settingsRow||!settingsDrafts.has(settingsRow.key);
    }
    $('eventNoCash').addEventListener('change',syncSettings);
    $('guideCoupon').addEventListener('change',syncSettings);
    $('editEvent').addEventListener('click',()=>{
      if(!editable||busy||isBusy()||dialog.open||!getEvent())return;
      openSettings();if(!settingsCurrent(settingsRow))return;dialog.showModal();document.body.classList.add('event-dialog-open');$('editEventName').focus();
    });
    $('closeEventSettings').addEventListener('click',()=>{if(!busy)dialog.close();});
    dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
    dialog.addEventListener('close',()=>{rememberSettings();document.body.classList.remove('event-dialog-open');});
    $('eventSettingsForm').addEventListener('submit',e=>{
      e.preventDefault();if(!editable||!settingsEvent||!e.currentTarget.reportValidity())return;
      const noCash=$('eventNoCash').checked;
      const data={event_id:settingsEvent.id,version:settingsEvent.version,event_name:$('editEventName').value.trim(),event_date:$('editEventDate').value,no_cash_sales:noCash,
        guide_settings:{activity_name:$('guideActivity').value.trim(),unit_price:noCash?0:Number(ERPNumberInput.raw($('guidePrice').value)),coupon_enabled:!noCash&&$('guideCoupon').checked,
          coupon_value:Number(ERPNumberInput.raw($('guideCouponValue').value||3000)),show_date:$('guideShowDate').checked,time_text:$('guideTime').value.trim(),capacity:$('guideCapacity').value?Number(ERPNumberInput.raw($('guideCapacity').value)):null}};
      if(data.guide_settings.coupon_enabled&&data.guide_settings.coupon_value>data.guide_settings.unit_price){$('eventSettingsStatus').textContent='쿠폰 금액은 체험비보다 클 수 없습니다.';return;}
      rememberSettings();const row=settingsRow,submitted=settingsValues();
      run(async()=>{await rpc('update_event',data);row.baseline=submitted;if(!settingsCurrent(row))return;rememberSettings();if(!settingsDrafts.has(row.key))dialog.close();await onChanged(row.event.id);if(!settingsCurrent(row))return;const latest=getEvent();if(latest?.id===row.event.id)settingsEvent=row.event=latest;status('축제명과 체험·인쇄 안내를 저장했습니다.');});
    });
    function dates() {
      const current=today(),year=current.slice(0,4),month=current.slice(0,7);
      const mode=$('dashboardPeriod').value;
      if(mode==='year')return {from:`${year}-01-01`,to:current};
      if(mode==='month')return {from:`${month}-01`,to:current};
      if(mode==='custom')return {from:$('dashboardFrom').value||null,to:$('dashboardTo').value||null};
      return {};
    }
    const dashboardCards=$('dashboardCards'),dashboardRows=$('dashboardRows'),dashboardStatus=$('dashboardStatus');
    const dashboardValues=[['전체 매출','부가세 제외'],['재료비 매출','부가세 제외'],
      ['체험비·추가 입금','부가세 제외'],['실제 수납액','부가세 포함']].map(([label,basis])=>{
        const card=node('article',undefined,'summary-card'),amount=node('strong','—');
        card.append(node('h3',label),amount,node('p',basis,'small muted'));
        dashboardCards.append(card);return amount;
      });
    const dashboardKey=({from,to}=dates())=>JSON.stringify([$('dashboardPeriod').value,from??null,to??null]);
    let dashboardRead=null,dashboardResult=null,selectedDashboardKey=dashboardKey();
    function setDashboardStatus(text,error=false) {
      dashboardStatus.textContent=text;dashboardStatus.classList.toggle('error',error);
    }
    function cancelDashboardRead() {
      dashboardRead?.controller.abort();dashboardRead=null;dashboardCards.removeAttribute('aria-busy');
    }
    function clearDashboardResults() {
      dashboardResult=null;
      dashboardValues.forEach(amount=>{amount.textContent='—';});
      $('dashboardVat').textContent='';dashboardRows.replaceChildren();
    }
    function dashboardFilterChanged() {
      document.querySelectorAll('.dashboard-date').forEach(e=>{e.hidden=$('dashboardPeriod').value!=='custom';});
      const key=dashboardKey();
      if(key===selectedDashboardKey)return;
      selectedDashboardKey=key;cancelDashboardRead();clearDashboardResults();
      setDashboardStatus('선택한 기간을 아직 조회하지 않았습니다.');
    }
    $('dashboardFilter').addEventListener('change',dashboardFilterChanged);
    $('dashboardFilter').addEventListener('submit',e=>{e.preventDefault();void reloadDashboard();});
    async function reloadDashboard({strict=false}={}) {
      const data=dates(),key=dashboardKey(data),owner=getOwner(),isCurrent=beginRead('revenueDashboard');
      cancelDashboardRead();selectedDashboardKey=key;
      if(!owner||dashboardResult?.key!==key||dashboardResult?.owner!==owner)clearDashboardResults();
      if(!owner)return;
      if(data.from&&data.to&&data.from>data.to){clearDashboardResults();setDashboardStatus('시작일이 종료일보다 늦습니다.',true);return;}
      const request={controller:new AbortController()};dashboardRead=request;
      const current=()=>dashboardRead===request&&owner===getOwner()&&key===dashboardKey()&&isCurrent();
      dashboardCards.setAttribute('aria-busy','true');
      setDashboardStatus('매출을 집계하고 있습니다.');
      try {
        const result=await window.ERPReadDeadline.run(signal=>rpc('dashboard',data,{signal}),{timeoutMs:8000,signal:request.controller.signal});
        if(!current())return;
        if(result?.amount_basis!=='stored_supply_v1')throw new Error('매출 집계 기준을 확인하지 못했습니다. 잠시 후 다시 조회해 주세요.');
        const s=result.summary||{};
        const experience=s.experience_supply==null&&s.extra_supply==null?null:Number(s.experience_supply||0)+Number(s.extra_supply||0);
        [s.total_supply,s.material_supply,experience,s.received_amount].forEach((value,index)=>{
          dashboardValues[index].textContent=value==null?'—':money(value);
        });
        $('dashboardVat').textContent=s.vat_amount==null?'':`집계된 매출의 부가세: ${money(s.vat_amount)}`;
        dashboardRows.replaceChildren();
        (result.items||[]).forEach(item=>{const row=node('tr');[item.event_name,money(item.material_supply),money(Number(item.experience_supply)+Number(item.extra_supply)),money(item.refund_supply),money(item.total_supply),`유료 ${count(item.sold_quantity)} · 무료 ${count(item.free_quantity)}`].forEach(text=>row.append(node('td',text)));dashboardRows.append(row);});
        if(!(result.items||[]).length){const row=node('tr'),cell=node('td','이 기간에 기록된 매출이나 무료 체험이 없습니다.');cell.colSpan=6;row.append(cell);dashboardRows.append(row);}
        dashboardResult={key,owner};
        setDashboardStatus(Number(s.refund_amount)?`반환한 ${money(s.refund_amount)} 중 공급가액 ${money(s.refund_supply)}을 매출 합계에서 뺐습니다.`:'');
      }catch(error){
        if(!current())return;
        clearDashboardResults();
        setDashboardStatus(error?.code==='ERP_READ_TIMEOUT'?'매출 조회가 지연되었습니다. 다시 조회해 주세요.':'매출을 불러오지 못했습니다. 다시 조회해 주세요.',true);
        if(strict)throw error;
      }finally{
        if(dashboardRead===request){
          if(!current()&&owner===getOwner()){
            clearDashboardResults();setDashboardStatus('매출 조회가 중단됐습니다. 다시 조회해 주세요.');
          }
          dashboardRead=null;dashboardCards.removeAttribute('aria-busy');
        }
      }
    }
    function refreshItems() {
      const old=$('eventUseItem').value;$('eventUseItem').replaceChildren();
      getItems().filter(i=>i.is_active).forEach(i=>{const option=node('option',`${i.item_name} · 재고 ${count(i.stock_quantity)}${i.unit}`);option.value=i.id;$('eventUseItem').append(option);});
      if([...$('eventUseItem').options].some(o=>o.value===old))$('eventUseItem').value=old;
    }
    function clearInventoryResults() {
      $('eventInventorySummary').textContent='';
      $('eventInventoryRows').replaceChildren();
      $('eventInventoryPrevious').hidden=true;
      $('eventInventoryNext').hidden=true;
      $('eventInventoryRetry').hidden=true;
      $('eventInventoryRows').removeAttribute('aria-busy');
    }
    async function reloadInventory(reset=false,{strict=false,offset=inventoryOffset}={}) {
      const event=getEvent(),owner=getOwner(),revision=++inventoryRevision,isCurrent=beginRead('eventInventory');
      const nextId=event?.id||null;
      if(nextId!==inventoryDraftEventId) {
        rememberInventoryDraft();
        inventoryDraftEventId=nextId;
        inventoryOffset=0;
        offset=0;
        clearInventoryResults();
        const draft=inventoryDrafts.get(nextId);
        draftFields.forEach(id=>{$(id).value=draft?.values[id]??(id==='eventUseDate'?today():id==='eventUseType'?'event_use':'');});
      }
      if(reset)offset=0;
      inventoryRead?.abort();
      inventoryRead=null;
      $('eventInventory').hidden=!event;
      if(!event||!owner)return;
      refreshItems();
      $('eventUseDate').value=$('eventUseDate').value||today();$('eventUseDate').max=today();
      $('eventUseForm').hidden=!editable||!event.is_active;
      if(event.no_cash_sales)$('eventInventory').open=true;
      const controller=new AbortController();
      inventoryRead=controller;
      const current=()=>revision===inventoryRevision&&getEvent()?.id===event.id&&owner===getOwner()&&isCurrent();
      const rows=$('eventInventoryRows'), summary=$('eventInventorySummary'), retry=$('eventInventoryRetry');
      rows.setAttribute('aria-busy','true');
      retry.disabled=true;
      $('eventInventoryPrevious').disabled=true;
      $('eventInventoryNext').disabled=true;
      summary.textContent='이 축제의 재고 사용 내역을 불러오는 중입니다.';
      try {
        const result=await window.ERPReadDeadline.run(signal=>rpc('inventory',{event_id:event.id,offset},{signal}),{timeoutMs:8000,signal:controller.signal});
        if(!current())return;
        if(!Array.isArray(result?.items))throw new Error('FESTIVAL_INVENTORY_UNAVAILABLE');
        inventoryOffset=offset;
        const s=result.summary||{};
        summary.textContent=`유료 체험 ${count(s.sold_quantity)}개 · 무료 체험·행사 사용 ${count(s.free_quantity)}개 · 불량·폐기 ${count(s.defect_quantity)}개`;
        rows.replaceChildren();
        retry.hidden=true;
        const labels={sale:'유료 체험',event_use:'무료 체험·행사 사용',defect:'불량·폐기',purchase:'입고',adjustment_in:'실사 증가',adjustment_out:'실사 감소'};
        (result.items||[]).forEach(m=>{const row=node('tr');[m.movement_date,m.item_name,labels[m.movement_type]||'재고 조정',`${count(Math.abs(m.quantity_delta))}${m.unit}`,m.note||''].forEach(text=>row.append(node('td',text)));$('eventInventoryRows').append(row);});
        if(!(result.items||[]).length){const row=node('tr'),cell=node('td','이 축제의 재고 사용 기록이 없습니다.');cell.colSpan=5;row.append(cell);$('eventInventoryRows').append(row);}
        $('eventInventoryPrevious').hidden=inventoryOffset===0;$('eventInventoryNext').hidden=inventoryOffset+100>=Number(result.total||0);
      }catch(error){
        if(!current())return;
        inventoryRetryOffset=offset;
        summary.textContent=error?.code==='ERP_READ_TIMEOUT'
          ? '재고 사용 내역 조회가 지연되었습니다.' : '이 축제의 재고 사용 내역을 불러오지 못했습니다.';
        retry.hidden=false;
        if(strict)throw error;
      }finally{
        if(inventoryRead===controller){
          inventoryRead=null;
          rows.removeAttribute('aria-busy');
          retry.disabled=false;
          $('eventInventoryPrevious').disabled=false;
          $('eventInventoryNext').disabled=false;
        }
      }
    }
    $('eventInventoryPrevious').addEventListener('click',()=>void reloadInventory(false,{offset:Math.max(0,inventoryOffset-100)}));
    $('eventInventoryNext').addEventListener('click',()=>void reloadInventory(false,{offset:inventoryOffset+100}));
    $('eventInventoryRetry').addEventListener('click',()=>void reloadInventory(false,{offset:inventoryRetryOffset}));
    $('eventUseForm').addEventListener('submit',async e=>{
      e.preventDefault();const event=getEvent();if(!editable||!event||busy||isBusy()||!e.currentTarget.reportValidity())return;
      const data={event_id:event.id,item_id:$('eventUseItem').value,movement_date:$('eventUseDate').value,movement_type:$('eventUseType').value,quantity:Number(ERPNumberInput.raw($('eventUseQuantity').value)),note:$('eventUseNote').value.trim()};
      const owner=getOwner(),form=e.currentTarget;
      if(!(await window.CoopDialog.confirm(`${event.event_name}\n${data.quantity}개를 사용한 기록을 저장할까요? 재고가 줄어들고 매출 전표는 만들지 않습니다.`)))return;
      if(!owner||getOwner()!==owner||getEvent()?.id!==event.id||busy||isBusy())return;
      run(async()=>{
        const controls=Array.from(form.elements).filter(el=>!el.disabled);
        controls.forEach(el=>el.disabled=true);
        try {
          const result=await rpc('movement',data);
          if(getOwner()!==owner||getEvent()?.id!==event.id)return;
          $('eventUseQuantity').value='';$('eventUseNote').value='';
          await onStockChanged();
          status(result.replayed?'이전 사용 기록을 확인했습니다. 재고를 추가로 차감하지 않았습니다.':'이 축제의 사용 수량과 재고를 저장했습니다. 매출을 추가로 만들지 않았습니다.');
        }finally{if(getOwner()===owner)controls.forEach(el=>el.disabled=false);}
      },'operationStatus');
    });
    return {isBusy:()=>busy,hasUnsavedSettings:()=>{rememberSettings();return settingsDrafts.size>0;},reloadDashboard,reloadInventory,refreshItems,selectEvent:()=>reloadInventory(true),close:()=>{
      cancelDashboardRead();clearDashboardResults();setDashboardStatus('');
      inventoryRead?.abort();inventoryRead=null;++inventoryRevision;
      inventoryDrafts.clear();inventoryDraftEventId=null;clearInventoryResults();
      settingsDrafts.clear();settingsRow=null;settingsOwner='';if(dialog.open&&!busy)dialog.close();
    }};
  }};
})();
