/* Shared controls for the two ERP plant workspaces. */
(function(root){
  'use strict';
  const model=root.CoopPlantPresentation;
  const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  const btn=(text,action,cls='btn btn-sm btn-outline-secondary')=>{const n=node('button',text,cls);n.type='button';n.onclick=action;return n;};
  const readNumber=n=>n!=null&&n!==''&&Number.isFinite(Number(n))?Number(n):null;
  const fmt=n=>readNumber(n)===null?'—':Number(n).toLocaleString('ko-KR',{maximumFractionDigits:3});
  const statusLabel=s=>s==='운영중'?'운영 중':s==='준비중'?'준비 중':s==='공사중'?'공사 중':s||'미확인';
  const statusOf=s=>['건설중','건설 중','공사 중'].includes(s)?'공사중':s;
  const metric=(m,k)=>m?.fetched_at&&m.data_state!=='pending'&&m.data_state!=='error'&&readNumber(m[k])!==null?Number(m[k]):null;
  const provider=p=>({nrems:'NREMS',pveyes:'PVEYES'})[p]||p||'수집사 미확인';
  const dayFormatter=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'});
  const dateDay=value=>{const d=new Date(value);return value&&Number.isFinite(d.getTime())?dayFormatter.format(d):'';};
  function mobileProduction(m){
    const today=dateDay(new Date());
    const day=dateDay(m.fetched_at)===today?metric(m,'today_kwh'):null;
    const confirmed=m.confirmed_month===today.slice(0,7)+'-01'?readNumber(m.confirmed_month_kwh):null;
    return [['오늘',day],['이달',confirmed],['누적',metric(m,'lifetime_kwh')]]
      .map(([label,value])=>label+' '+(value===null?'—':fmt(value)+' kWh')).join(' · ');
  }
  function refreshMetrics(host, meters){
    const byId=new Map(meters.map(m=>[String(m.id),m]));
    for(const cell of host.querySelectorAll('[data-plant-meter]')){
      const m=byId.get(cell.dataset.plantMeter);
      if(!m)continue;
      cell.firstElementChild.textContent=`${fmt(metric(m,'current_kw'))} kW`;
      cell.querySelector('[data-plant-meter-today]').textContent=`${provider(m.provider)} · 오늘 ${fmt(metric(m,'today_kwh'))} kWh`;
      cell.querySelector('[data-plant-meter-mobile]').textContent=mobileProduction(m);
    }
  }
  function source(url){
    try{const u=new URL(url||'',location.origin);return url&&!u.username&&!u.password&&['https:','http:'].includes(u.protocol)?u.href:'';}catch{return '';}
  }
  function bindEditor({status,progress,stageHost,fit,focus,photoHost,img,notify=()=>{}}){
    const stages=model.stages.map((s,i)=>{
      const b=btn('',()=>{
        status.value=s.status;progress.value=s.value;
        render();notify('status');
      });
      b.append(node('small',`${i+1}단계 · ${s.value}%`),node('strong',s.title));
      b.classList.add('plant-stage-choice');return b;
    });
    const stageGrid=node('div',null,'plant-stage-grid');stageGrid.append(...stages);
    const preview=node('p','', 'plant-stage-preview');preview.setAttribute('aria-live','polite');
    stageHost.replaceChildren(stageGrid,preview);
    const modes=node('div',null,'plant-photo-modes');
    const modeButtons=['cover','contain'].map((v,i)=>btn(['꽉 채우기 (초점 조정)','전체 보기 (잘림 없음)'][i],()=>{
      fit.value=v;render();notify('photo');
    }));
    modes.append(...modeButtons);
    const focusGrid=node('div',null,'plant-focus-grid');
    const focuses=model.focus.map((v,i)=>btn(['좌상','위쪽','우상','왼쪽','가운데','오른쪽','좌하','아래쪽','우하'][i],()=>{
      focus.value=v;render();notify('photo');
    }));
    focusGrid.append(...focuses);photoHost.replaceChildren(modes,focusGrid);
    const paint=(button,selected)=>{button.classList.toggle('active',selected);button.setAttribute('aria-pressed',String(selected));};
    function render(){
      const s=model.stage(progress.value);
      stages.forEach((b,i)=>paint(b,s?.position===i+1));
      preview.textContent=status.value==='운영중'?'홈페이지 표시: 완공·운영 발전소 목록에 표시':s
        ? `홈페이지 표시: ${s.position}/${s.total}단계 · ${s.currentTitle} (다음 단계: ${s.nextTitle}) · ${progress.value}%`
        : '홈페이지 표시: 건립 단계 미입력';
      model.applyPhoto(img,{image_fit:fit.value,image_focus:focus.value});
      modeButtons.forEach((b,i)=>paint(b,(fit.value||'cover')===['cover','contain'][i]));
      focusGrid.hidden=fit.value==='contain';
      focuses.forEach((b,i)=>paint(b,(focus.value||'center center')===model.focus[i]));
    }
    status.addEventListener('change',()=>{
      const r=model.rate(progress.value);
      if(status.value==='운영중')progress.value=100;
      else if(status.value==='준비중'&&r!==null&&r>=60)progress.value=40;
      else if(status.value==='공사중'&&(r===null||r<60||r===100))progress.value=60;
      render();notify('status');
    });
    progress.addEventListener('input',()=>{
      const s=model.stage(progress.value), before=status.value;
      if(s&&(s.current.value===100||status.value!=='중단'))status.value=s.current.status;
      render();notify(before!==status.value?'status':'progress');
    });
    function read(){return model.photo({image_fit:fit.value,image_focus:focus.value});}
    function set(p){const setting=model.photo(p);fit.value=setting.fit;focus.value=setting.focus;render();}
    render();
    return {render,read,set};
  }
  function renderList(host,{rows,meters,filter='all',onEdit,onToggle,pending=()=>false,extraFilter=()=>false,extraInfo=()=>null,editLabel='관리 · 수정'}){
    if(!host)return;
    const bySite=new Map(meters.filter(m=>m.site_id&&m.is_active!==false).map(m=>[String(m.site_id),m]));
    const columns=['사진','발전소 · 위치','상태 · 건립 단계','실시간 수집','모니터 공개','관리'];
    const table=node('table',null,'plant-unified-table');table.setAttribute('aria-label','발전소 목록');
    const head=node('thead'), headRow=node('tr');columns.forEach(c=>{const h=node('th',c);h.scope='col';headRow.append(h);});
    head.append(headRow);const tbody=node('tbody');table.append(head,tbody);
    rows.filter(p=>{
      const state=statusOf(p.status);
      return filter==='all'||filter==='operating'&&state==='운영중'||filter==='construction'&&['준비중','공사중'].includes(state)
       ||filter==='unlinked'&&!bySite.has(String(p.id))||extraFilter(p,filter);
    }).forEach(p=>{
      const m=bySite.get(String(p.id)),s=model.stage(p.progress);
      const tr=node('tr');tr.dataset.plantRow=p.id;
      const cell=(i,...content)=>{const td=node('td');td.dataset.label=columns[i];td.append(...content);tr.append(td);return td;};
      const frame=node('div',null,'coop-plant-photo-frame plant-list-thumb'),src=source(p.image_url);
      if(src){const img=node('img');img.alt=p.name||'발전소 사진';img.loading='lazy';img.decoding='async';
       model.applyPhoto(img,p);img.src=root.CoopDisplayImages?.display(src,'small')||src;frame.append(img);}
      else frame.append(node('span','사진 없음','plant-photo-empty'));
      cell(0,frame);const plantName=cell(1,node('strong',p.name||'이름 없음'),node('small',`${p.location||'위치 미입력'} · ${fmt(p.capacity)} kW`));
      const info=extraInfo(p);if(info)plantName.append(info);
      const bar=node('progress');bar.max=6;bar.value=s?.position||0;bar.hidden=!s;bar.setAttribute('aria-label','홈페이지 건립 단계');
      cell(2,node('span',statusLabel(statusOf(p.status)),'plant-status-chip'),node('small',s?`${s.position}/6단계 · ${s.currentTitle} · ${p.progress}%`:'진행률 미입력'),bar);
      const readings=cell(3,m?node('div',`${fmt(metric(m,'current_kw'))} kW`,'fw-semibold'):node('small','모니터 미연결'),
        m?node('small',`${provider(m.provider)} · 오늘 ${fmt(metric(m,'today_kwh'))} kWh`):node('span'));
      if(m){
        readings.dataset.plantMeter=m.id;
        readings.lastElementChild.dataset.plantMeterToday='';
        const mobile=node('small',mobileProduction(m),'erp-mobile-only');
        mobile.dataset.plantMeterMobile='';readings.append(mobile);
      }
      if(m&&onToggle){
        const label=node('label',null,'plant-row-switch'),box=node('input');box.type='checkbox';box.role='switch';
        box.setAttribute('aria-label',`${p.name} 모니터 공개`);box.setAttribute('data-erp-query-control','');
        box.checked=m.completed===true;box.disabled=pending(m)||(!box.checked&&statusOf(p.status)!=='운영중');
        box.onchange=()=>void onToggle({p,m,box,label});
        label.append(box,node('span',box.checked?'공개':'숨김'));cell(4,label);
      }else cell(4,node('small',m?(m.completed===true?'공개':'숨김'):'연결 후 사용'));
      cell(5,btn(editLabel,e=>onEdit(p,m,e.currentTarget),'btn btn-sm btn-outline-primary'));
      tbody.append(tr);
    });
    if(tbody.children.length)host.replaceChildren(table);
    else host.replaceChildren(node('p','표시할 발전소가 없습니다.','plant-empty'));
  }
  function bindFilter(host,onChange,extra=[]){
    let current='all';
    const filters=[['all','전체'],['operating','운영 중'],['construction','준비·공사 중'],['unlinked','모니터 미연결'],...extra];
    const buttons=filters.map(([value,label])=>{
      const b=btn(label,()=>{current=value;paint();onChange(value);},'btn btn-sm btn-outline-secondary');
      b.setAttribute('data-erp-query-control','');return b;
    });
    function paint(){buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(filters[i][0]===current)));}
    host.replaceChildren(...buttons);paint();return ()=>current;
  }
  function validPhoto(file){
    file=root.CoopPhotoInput.file(file);
    return file&&file.size>0&&file.size<=8*1024*1024
      &&/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)
      &&(!file.type||/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type));
  }
  root.CoopPlantWorkspace=Object.freeze({bindEditor,renderList,refreshMetrics,bindFilter,validPhoto,source,metric,fmt,statusOf,statusLabel});
})(window);
