(function (global) {
  'use strict';
  const doc=global.document;
  const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const isoDay=/^\d{4}-\d{2}-\d{2}$/;
  const kst=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'});
  const number=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:3});
  const stages={0:'후보지 선정',20:'부지 확보',40:'인허가',60:'착공·시공',80:'사용전검사·계통연계',100:'완공·상업운전'};
  const el=(tag,text,cls)=>{
    const node=doc.createElement(tag);
    if(text!=null)node.textContent=text;
    if(cls)node.className=cls;
    return node;
  };
  const https=value=>{
    if(typeof value!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[^\s?#]*)?$/i.test(value))return null;
    try { const url=new URL(value);return url.protocol==='https:'&&url.hostname&&!url.username&&!url.password?url:null; }
    catch(_){return null;}
  };
  const dateOrder=(a,b)=>
    String(a.day||'9999').localeCompare(String(b.day||'9999'))
    ||String(a.at||'24:00').localeCompare(String(b.at||'24:00'))
    ||String(a.id||'').localeCompare(String(b.id||''));
  function documentHref(id,origin) {
    if(!uuid.test(String(id||'')))return '';
    if(origin===undefined)return global.CoopRoutes.document({kind:'minute',id,mode:'direct'});
    const url=https(origin);
    return url&&url.pathname==='/'&&!url.port?global.CoopRoutes.document({kind:'minute',id,mode:'direct',origin:url.origin}):'';
  }
  function icon(kind) {
    const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg'),path=doc.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('aria-hidden','true');svg.setAttribute('viewBox','0 0 24 24');
    path.setAttribute('d',kind==='notice'?'M5 3h9l5 5v13H5z M14 3v5h5 M8 12h8 M8 16h6'
      :'M3 7h7l2 2h9v10H3z M6 5h5l2 2h5');
    path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.65');
    path.setAttribute('stroke-linejoin','round');path.setAttribute('stroke-linecap','round');svg.append(path);
    return svg;
  }
  // Meetings end on their local day. Education, events and votes can span dates.
  function currentSchedule(rows,day=kst.format(new Date())) {
    return (Array.isArray(rows)?rows:[]).filter(row=>row&&
      !(['총회','대의원총회','이사회'].includes(row.category)&&isoDay.test(row.day)&&row.day<day));
  }
  function scheduleItem(row,{origin,coopName='' }={}) {
    const item=el('li',null,'member-widget-event');
    const day=isoDay.test(String(row?.day||''))?row.day:'';
    const at=/^\d{2}:\d{2}/.test(String(row?.at||''))?row.at.slice(0,5):'';
    const tile=el('div',null,'member-widget-date');
    if(day){
      const date=el('time',day.slice(5).replace('-','.'),'member-widget-date-number');date.dateTime=day;tile.append(date);
      const days=Math.round((Date.parse(day)-Date.parse(kst.format(new Date())))/86400000);
      if(days>=0)tile.append(el('span',days===0?'오늘':'D-'+days,'member-widget-date-caption'));
    }
    const body=el('div',null,'member-widget-event-body'),meta=el('div',null,'member-widget-tags');
    if(row.category)meta.append(el('span',row.category,'member-widget-tag'));
    if(coopName)meta.append(el('span',coopName,'member-widget-tag member-widget-coop'));
    const label=[day,at,row.location].filter(Boolean).join(' · ');
    body.append(meta,el('strong',row.title||'','member-widget-event-title'));
    if(label)body.append(el('p',label,'member-widget-event-meta'));
    const actions=el('div',null,'portal-schedule-actions');
    for(const [kind,id,text] of [['notice',row.notice_id,'소집 공고'],['materials',row.material_id,'회의 자료']]){
      const href=documentHref(id,origin);if(!href)continue;
      const a=el('a',null,'portal-schedule-link');a.href=href;a.dataset.kind=kind;a.append(icon(kind),doc.createTextNode(text));
      actions.append(a);
    }
    if(actions.childElementCount)body.append(actions);
    item.append(tile,body);return item;
  }
  function renderSchedule(list,rows,options) {
    list.classList.add('member-widget-schedule');
    list.replaceChildren(...(Array.isArray(rows)?rows:[]).slice().sort(dateOrder).map(row=>scheduleItem(row,options)));
  }
  function plantPeriod(now = Date.now()) {
    const clock = (now + 9 * 3600000) % 86400000;
    const start = 6 * 3600000, end = 21.5 * 3600000;
    const night = clock < start || clock >= end;
    const next = clock < start ? start : clock < end ? end : start + 86400000;
    return {night, label:night ? '🌙 야간 휴식 중' : '운영 중', wait:next - clock};
  }
  // One display-only boundary timer for every cooperative on the page.
  let periodTimer;
  function syncPlantPeriod(){
    global.clearTimeout(periodTimer);
    if(doc.hidden)return;
    const nodes=doc.querySelectorAll('[data-member-power-period]');
    if(!nodes.length)return;
    const period=plantPeriod();
    for(const node of nodes){
      const label=period.label;
      if(node.textContent!==label)node.textContent=label;
    }
    periodTimer=global.setTimeout(syncPlantPeriod,period.wait+1);
  }
  doc.addEventListener('visibilitychange',syncPlantPeriod);
  global.addEventListener('pageshow',syncPlantPeriod);
  global.addEventListener('pagehide',()=>global.clearTimeout(periodTimer));
  function renderPlantRows(list,rows,scheduled){
    list.replaceChildren(...rows.map(p=>{
      const li=el('li'), value=el('p');
      if(p.kw!=null)value.append(number.format(p.kw)+' kW · ');
      if(p.status==='운영중'){
        const label=el('span',scheduled?plantPeriod().label:'운영 중');
        if(scheduled)label.dataset.memberPowerPeriod='row';
        value.append(label);
      }else value.append(stages[p.progress_rate]||p.status||'준비중');
      li.append(el('strong',p.name),value);return li;
    }));
    syncPlantPeriod();
  }
  // Both portals use the same short, scope-aware lazy read of the detailed
  // list. The caller provides only its own already-authorized server read.
  function createPlantCard(root,{prefix='',loadDetails,isCurrent=()=>true}={}){
    const part=(tag,text,name,cls)=>{
      const node=el(tag,text,cls);if(prefix)node.id=prefix+name;return node;
    };
    root.classList.add('member-widget-plants');
    const heading=part('h3','우리 조합 발전소 현황','Heading','member-widget-plant-heading');
    if(prefix)root.setAttribute('aria-labelledby',heading.id);
    const summary=part('p',null,'Summary','member-widget-plant-summary');
    const context=part('p',null,'Context','member-widget-event-meta');
    const trigger=part('button','개별 발전소 상세 보기','Open','member-plant-open');
    trigger.type='button';trigger.setAttribute('aria-haspopup','dialog');
    const details=part('dialog',null,'Details','member-plant-dialog');
    const header=el('div',null,'member-plant-header');
    const title=part('h3','발전소 상세','Title');
    const close=el('button','닫기','member-plant-close');
    close.type='button';header.append(title,close);
    const list=part('ul',null,'Rows','member-widget-plant-rows');
    const monitor=part('a','발전 모니터링 ↗','Monitor','portal-schedule-link');
    monitor.target='_blank';monitor.rel='noopener noreferrer';monitor.dataset.kind='materials';
    list.setAttribute('aria-live','polite');
    details.append(header,list);
    root.replaceChildren(heading,summary,context,trigger,monitor,details);root.hidden=true;
    let scope='',loaded=false,run=null,scheduled=false,detailsKey='';
    const current=()=>root.isConnected&&!root.closest('[hidden],[inert]')&&isCurrent();
    function cancelRead(){
      const previous=run;run=null;
      if(previous){previous.abort();details.removeAttribute('aria-busy');}
    }
    function dismiss(){
      cancelRead();
      if(details.open)details.close();
    }
    function suspend(){
      if(doc.hidden&&root.isConnected)cancelRead();
      else dismiss();
    }
    async function resume(explicit=false){
      // Repainting the same summary is not a request to retry a failed read.
      if(!explicit&&list.querySelector('.member-widget-retry'))return;
      if(!details.open||loaded||run||!current()||typeof loadDetails!=='function')return;
      const controller=new AbortController();run=controller;
      const {signal}=controller;
      const alive=()=>run===controller&&details.open&&current();
      const aborted=new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
      const timer=setTimeout(()=>controller.abort(new DOMException('PLANT_READ_TIMEOUT','TimeoutError')),10000);
      details.setAttribute('aria-busy','true');list.replaceChildren(el('li','발전소를 불러오는 중…'));
      try {
        const rows=await Promise.race([loadDetails(signal),aborted]);
        if(!alive()||signal.aborted)return;
        if(!Array.isArray(rows))throw Error('PLANT_READ_UNAVAILABLE');
        if(rows.length)renderPlantRows(list,rows,scheduled);else list.replaceChildren(el('li','등록된 발전소가 없습니다.'));
        loaded=true;
      }catch(_){
        if(!alive())return;
        const li=el('li','발전소를 불러오지 못했습니다. '),retry=el('button','다시 확인','member-widget-retry');
        retry.type='button';retry.onclick=()=>void resume(true);li.append(retry);list.replaceChildren(li);
      }finally{
        clearTimeout(timer);
        if(run===controller){run=null;details.removeAttribute('aria-busy');}
      }
    }
    function update(plants,key,coopName=''){
      title.textContent=coopName?coopName+' 발전소 상세':'우리 조합 발전소 상세';
      details.setAttribute('aria-label',title.textContent);
      const nextSchedule=plants?.half_hour===true;
      const changedScope=key!==scope||!plants?.count;
      const nextKey=JSON.stringify([nextSchedule,plants?.count,plants?.operating,plants?.preparing,plants?.total_kw,plants?.representative]);
      if(changedScope||detailsKey!==nextKey){
        scheduled=nextSchedule;detailsKey=nextKey;
        if(changedScope)dismiss();else cancelRead();
        loaded=false;list.replaceChildren();scope=key;
      }
      root.hidden=!plants?.count;
      if(root.hidden){
        summary.textContent='';context.textContent='';monitor.hidden=true;monitor.removeAttribute('href');return;
      }
      const total=plants.total_kw==null?'':' · 총 '+number.format(plants.total_kw)+' kW';
      const mixed=plants.operating>0&&plants.operating<plants.count;
      summary.textContent=plants.operating
        ? (scheduled?'':'운영 중 ')+plants.operating+'개소'+(mixed?'':total)
        : (plants.preparing?'준비중 '+plants.preparing+'개소':'등록 '+plants.count+'개소')+total;
      if(scheduled&&plants.operating){
        const note=el('span',plantPeriod().label);note.dataset.memberPowerPeriod='summary';
        summary.append(' · ',note);syncPlantPeriod();
      }
      context.textContent=mixed?'전체 '+plants.count+'개소'+total:plants.representative
        ? plants.representative+(plants.count>1?' 외 '+(plants.count-1)+'개소':''):'';
      if(plants.half_hour===true)context.textContent+=(context.textContent?' · ':'')+'발전 시간대(06:00~21:30) 30분마다 자동 수집하며 야간에는 수집을 중단합니다.';
      const url=https(plants.monitor_url);
      monitor.hidden=!url;
      if(url)monitor.href=url.href;else monitor.removeAttribute('href');
      void resume();
    }
    trigger.addEventListener('click',()=>{
      if(!current()||details.open)return;
      details.showModal();
      list.scrollTop=0;
      close.focus({preventScroll:true});
      void resume(true);
    });
    close.addEventListener('click',dismiss);
    details.addEventListener('cancel',event=>{event.preventDefault();dismiss();});
    details.addEventListener('close',()=>{if(!details.open)cancelRead();});
    return {root,update,suspend,resume};
  }
  global.CoopMemberPortalWidgets=Object.freeze({dateOrder,documentHref,currentSchedule,scheduleItem,renderSchedule,createPlantCard});
})(window);
