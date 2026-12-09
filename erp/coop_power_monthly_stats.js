(function(global){
  'use strict';
  const n = value => typeof value==='number' && Number.isFinite(value) ? value : null;
  const sum = values => values.reduce((total,value)=>value===null?total:(total??0)+value,null);
  const divide = (value,by) => value!==null && by>0 ? value/by : null;
  const period = (year,month) => year+'-'+String(month).padStart(2,'0');
  const missing = (month,source) => ({month,kwh:null,source,days_counted:0,denom_days:0});
  const label = (source,days) => ({
    monthly:'월 확정',daily_full:'일별 합산 보완',daily_partial:'일부 수집('+days+'일)',
    daily_progress:'진행 중('+days+'일)',future:'미래월',prep:'미준공',none:'미수집'
  })[source]||'미수집';
  const fmt = [0,1,2].map(d=>new Intl.NumberFormat('ko-KR',{minimumFractionDigits:d,maximumFractionDigits:d}));
  const show = (value,d=1) => value===null ? '—' : fmt[d].format(value);
  const coverageHeaders=['집계 범위','수집 현황'];
  const summaryHeaders=['기준월','집계 발전소 수','집계 설비용량 (kW)','전체 발전량 (kWh)','월 총 발전시간 (h)','일평균 발전시간 (h/일)','기준 일수','자료 기준',...coverageHeaders];
  const detailHeaders=['기준월','발전소명','상태','설비용량 (kW)','발전량 (kWh)','월 총 발전시간 (h)','일평균 발전시간 (h/일)','수집일수','자료 기준',...coverageHeaders];
  const addCount=(rows,key)=>rows.reduce((total,row)=>total+(row[key]||0),0);
  function coverage(row){
    if(row.source==='future')return '미래월';
    if(!row.expected)return '집계 대상 운영 발전소 없음';
    const unit=row.source==='annual'?' 발전소·월':'기';
    return row.expected+unit+' 중 '+row.collected+unit+' 집계'
      +(row.uncollected?' · 미수집 '+row.uncollected+unit:'')
      +(row.partial?' · 일부 수집 '+row.partial+unit:'');
  }
  function aggregateLabel(row){
    if(row.uncollected&&row.collected)return '일부 발전소 미수집';
    if(!row.expected&&row.source!=='future')return '집계 대상 없음';
    return label(row.source,row.observed);
  }

  function annualize(rows){
    const known=rows.filter(row=>row.kwh!==null);
    // A reported period with an unknown/invalid denominator cannot quietly count as zero hours.
    const complete=known.every(row=>row.monthH!==null&&row.kw>0&&row.days>0);
    const kwh=sum(known.map(row=>row.kwh));
    return {kw:null,kwh,monthH:complete?sum(known.map(row=>row.monthH)):null,
      dailyH:complete?divide(kwh,sum(known.map(row=>row.kw*row.days))):null,
      days:sum(known.map(row=>row.days)),source:'annual',count:new Set(known.flatMap(row=>row.ids||[])).size,
      expected:addCount(rows,'expected'),collected:addCount(rows,'collected'),
      uncollected:addCount(rows,'uncollected'),partial:addCount(rows,'partial')};
  }

  function makeModel(snapshot,includePrep){
    const plants=snapshot.plants.filter(p=>includePrep||p.is_completed);
    const records=new Map(snapshot.records.map(r=>[r.plant_id+':'+r.month,r]));
    const allCapacity=sum(plants.map(p=>n(p.capacity_kw)));
    const months=Array.from({length:12},(_,i)=>{
      const month=i+1;
      const future=period(snapshot.year,month)>snapshot.today.slice(0,7);
      const details=plants.map(p=>{
        const r=records.get(p.id+':'+month)||missing(month,future?'future':p.is_completed?'none':'prep');
        const kw=n(p.capacity_kw), kwh=n(r.kwh), days=n(r.denom_days)||0;
        const monthH=divide(kwh,kw);
        const observed=n(r.days_counted)||0, expected=Number(!future&&p.is_completed===true);
        return {id:p.id,name:p.name||p.short_name||'이름 없음',operating:p.is_completed===true,
          kw,kwh,monthH,dailyH:divide(monthH,days),days,observed,source:r.source,
          expected,collected:Number(expected&&kwh!==null),
          uncollected:Number(expected&&kwh===null),
          partial:Number(expected&&kwh!==null&&(r.source==='daily_partial'||r.source==='daily_progress'&&observed<days))};
      });
      const known=details.filter(a=>a.kwh!==null);
      const kw=includePrep?allCapacity:sum(known.map(a=>a.kw));
      const kwh=sum(known.map(a=>a.kwh));
      const days=Math.max(0,...known.map(a=>a.days));
      const observed=Math.max(0,...known.map(a=>a.observed));
      const partial=known.filter(a=>a.source==='daily_partial');
      const source=known.some(a=>a.source==='daily_progress')?'daily_progress'
        :partial.length?'daily_partial':known.some(a=>a.source==='daily_full')?'daily_full'
        :known.length?'monthly':future?'future':'none';
      const monthH=divide(kwh,kw);
      return {month,kw,kwh,monthH,dailyH:divide(monthH,days),days,
        observed:partial.length?Math.min(...partial.map(a=>a.observed)):observed,source,
        count:known.length,ids:known.map(a=>a.id),details,
        expected:addCount(details,'expected'),collected:addCount(details,'collected'),
        uncollected:addCount(details,'uncollected'),partial:addCount(details,'partial')};
    });
    return {plants,allCapacity,months,annual:annualize(months),year:snapshot.year,
      includePrep,scope:includePrep?'미준공 포함':'운영 발전소만'};
  }

  function makeWorkbook(XLSX,model){
    const summary=(row,month)=>[month,row.count||null,row.kw,row.kwh,row.monthH,row.dailyH,row.days||null,
      row.source==='annual'?'':aggregateLabel(row),model.scope,coverage(row)];
    const subtotal=(row,month,title)=>[month,title,'',row.kw,row.kwh,row.monthH,row.dailyH,null,
      row.source==='annual'?'':aggregateLabel(row),model.scope,coverage(row)];
    const summaryRows=model.months.map(row=>summary(row,period(model.year,row.month)));
    const detailRows=[];
    for(const row of model.months){
      if(row.source==='future')continue;
      const month=period(model.year,row.month);
      for(const a of row.details)detailRows.push([month,a.name,a.operating?'운영':'미준공',
        a.kw,a.kwh,a.monthH,a.dailyH,a.observed||null,label(a.source,a.observed),model.scope,
        a.partial?'일부 수집':label(a.source,a.observed)]);
      detailRows.push(subtotal(row,month,'월 소계'));
    }
    const wb=XLSX.utils.book_new();
    function sheet(name,headers,rows,widths,formats){
      // Explicit cell types prevent any string (including =, @, tabs, etc.) becoming a formula.
      const ws=XLSX.utils.aoa_to_sheet([headers,...rows].map(row=>row.map((value,column)=>value==null
        ? null:typeof value==='number'?{t:'n',v:value,z:formats[column]||'0'}:{t:'s',v:String(value)})));
      ws['!cols']=widths.map(wch=>({wch}));
      XLSX.utils.book_append_sheet(wb,ws,name);
    }
    sheet('월별_전체합계',summaryHeaders,[...summaryRows,summary(model.annual,'연간 합계')],
      [15,18,23,24,24,28,14,27,21,57],{2:'#,##0.0',3:'#,##0.0',4:'#,##0.0',5:'0.00'});
    sheet('발전소별_월별상세',detailHeaders,[...detailRows,subtotal(model.annual,'','연간 전체 합계')],
      [15,40,13,22,22,25,28,14,27,21,57],{3:'#,##0.0',4:'#,##0.0',5:'#,##0.0',6:'0.00'});
    return wb;
  }
  function filename(coopName,year){
    const name=String(coopName||'조합').replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g,'').replace(/^[\s.]+|[\s.]+$/g,'').slice(0,110);
    return (name||'조합')+'_월별_발전통계_'+year+'년.xlsx';
  }

  let xlsxRequest;
  function loadXlsx(root){
    if(!xlsxRequest){
      const node=root.createElement('script');
      node.src='/shared/vendor/xlsx-0.20.3.full.min.js';
      node.integrity='sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT';
      node.crossOrigin='anonymous';node.async=true;
      xlsxRequest=new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>fail(),10000);
        function fail(){clearTimeout(timeout);node.remove();reject(new Error('PLANT_STATS_EXCEL_LOAD_FAILED'));}
        node.onerror=fail;
        node.onload=()=>{clearTimeout(timeout);if(global.XLSX?.version==='0.20.3')resolve(global.XLSX);else fail();};
        root.head.append(node);
      }).catch(error=>{xlsxRequest=null;throw error;});
    }
    return xlsxRequest;
  }

  function mount({root,client,host,getContext,onDenied}){
    const mk=(tag,text,cls)=>{
      const node=root.createElement(tag);
      if(cls)node.className=cls;
      if(text!=null)node.textContent=String(text);
      return node;
    };
    function button(text,action,cls='btn btn-outline-secondary'){
      const b=mk('button',text,cls);b.type='button';b.onclick=action;return b;
    }
    function group(name,choices,change){
      const box=mk('div',null,'plant-stat-segment');
      box.setAttribute('role','group');box.setAttribute('aria-label',name);
      const buttons=Object.entries(choices).map(([key,caption])=>[key,button(caption,()=>change(key))]);
      box.append(...buttons.map(([,b])=>b));
      return {box,set:value=>buttons.forEach(([key,b])=>b.setAttribute('aria-pressed',String(key===value))),buttons};
    }
    function badge(source,days){
      const b=mk('span',label(source,days),'plant-stat-badge');
      b.dataset.source=source;return b;
    }
    function coverageBadge(row){
      const group=mk('div',null,'plant-stat-coverage');
      if(row.source!=='annual'){
        const stat=badge(row.uncollected?'none':row.source,row.observed);
        stat.textContent=aggregateLabel(row);
        group.append(stat);
      }
      group.append(mk('span',coverage(row)));
      return group;
    }
    function table(headers,caption,cls=''){
      const box=mk('div',null,'plant-stat-tablewrap '+cls);
      box.tabIndex=0;box.setAttribute('role','region');box.setAttribute('aria-label',caption);
      const t=mk('table',null,'plant-stat-table'),head=t.createTHead().insertRow();
      t.setAttribute('aria-label',caption);
      for(const header of headers){const cell=mk('th',header);cell.scope='col';head.append(cell);}
      box.append(t);
      const body=t.createTBody(),foot=t.createTFoot();
      return {box,body,foot};
    }
    function addRow(section,values,firstHead=true){
      const r=section.insertRow();
      for(const [i,v] of values.entries()){
        const cell=mk(i===0&&firstHead?'th':'td');
        if(i===0&&firstHead)cell.scope='row';
        if(v?.nodeType)cell.append(v);else cell.textContent=v??'—';
        r.append(cell);
      }
      return r;
    }
    const bar=mk('div',null,'plant-stat-toolbar'),left=mk('div',null,'plant-stat-actions');
    const yearSelect=mk('select',null,'form-select');
    yearSelect.setAttribute('aria-label','조회 연도');yearSelect.dataset.erpQueryControl='';
    yearSelect.onchange=()=>void read(Number(yearSelect.value));
    const scopeControl=group('집계 대상',{operating:'운영 발전소만',all:'미준공 포함'},value=>{
      includePrep=value==='all';if(snapshot){model=makeModel(snapshot,includePrep);render();}
    });
    const excel=button('📥 엑셀 다운로드 (.xlsx)',()=>void download(),'btn btn-success');
    excel.disabled=true;left.append(yearSelect,scopeControl.box);bar.append(left,excel);
    const status=mk('div',null,'plant-stat-status'),message=mk('span');
    message.setAttribute('role','status');
    const retry=button('다시 조회',()=>void read(wantedYear));retry.hidden=true;
    status.append(message,retry);
    const excelStatus=mk('div',null,'plant-stat-export-state');excelStatus.setAttribute('role','status');
    const body=mk('div',null,'plant-stat-body');
    host.append(bar,status,excelStatus,body);
    let snapshot,model,wantedYear=null,includePrep=false,selectedMonth=0;
    let owner='',mode='month',metric='both',readJob,exportJob,revision=0;
    const key=()=>{const c=getContext();return c?JSON.stringify([c.actor,c.coopId]):'';};
    const ready=()=>!!owner&&owner===key()&&!!snapshot;
    const setStatus=(text,canRetry=false)=>{
      message.textContent=text;retry.hidden=!canRetry;status.hidden=!text&&!canRetry;
    };
    function cancelRead(){if(readJob){readJob.controller.abort();readJob=null;}}
    function clear(){
      revision++;cancelRead();exportJob=null;snapshot=null;model=null;owner='';wantedYear=null;
      includePrep=false;selectedMonth=0;mode='month';metric='both';
      excel.disabled=true;excelStatus.textContent='';excelStatus.hidden=true;
      bar.hidden=true;yearSelect.replaceChildren();body.replaceChildren();
      body.removeAttribute('aria-busy');
      scopeControl.buttons.forEach(([id,b])=>{b.textContent=id==='all'?'미준공 포함':'운영 발전소만';});
      scopeControl.set('operating');setStatus('');
    }
    function scopeButtons(){
      const num=snapshot.plants.length,operating=snapshot.plants.filter(p=>p.is_completed).length;
      scopeControl.buttons[0][1].textContent='운영 발전소만 ('+operating+'기)';
      scopeControl.buttons[1][1].textContent='미준공 포함 ('+num+'기)';
      scopeControl.buttons.forEach(([,b])=>{b.disabled=!num;});
      scopeControl.set(includePrep?'all':'operating');
    }
    const isDenied=r=>[401,403].includes(r?.status)||['42501','PGRST301','PGRST302','COOP_POWER_PLANT_DENIED'].includes(r?.error?.code||r?.code);
    async function read(year){
      const ctx=getContext(),actorKey=key();
      if(!ctx||actorKey===''){clear();return;}
      if(readJob?.year===year&&owner===actorKey)return;
      if(owner!==actorKey){clear();owner=actorKey;}else cancelRead();
      const job={controller:new AbortController(),year,actorKey};
      const current=()=>readJob===job&&owner===job.actorKey&&owner===key();
      readJob=job;wantedYear=year;++revision;exportJob=null;excelStatus.textContent='';excelStatus.hidden=true;
      snapshot=null;model=null;selectedMonth=0;body.replaceChildren();
      body.setAttribute('aria-busy','true');excel.disabled=true;
      scopeControl.buttons.forEach(([,b])=>{b.disabled=true;});
      setStatus('월별 발전 통계를 불러오고 있습니다.');
      let timer;
      try{
        let rpc=client.rpc('erp_get_power_monthly_stats',{p_year:year});
        if(typeof rpc.abortSignal==='function')rpc=rpc.abortSignal(job.controller.signal);
        const response=await Promise.race([rpc,new Promise((_,reject)=>{
          timer=setTimeout(()=>{reject(new Error('PLANT_STATS_TIMEOUT'));job.controller.abort();},10000);
        })]);
        if(!current())return;
        if(isDenied(response)||(response?.data?.coop_id&&response.data.coop_id!==ctx.coopId)){
          clear();onDenied();return;
        }
        const res=response?.data;
        if(response?.error||!res||res.coop_id!==ctx.coopId
          ||!Array.isArray(res.plants)||!Array.isArray(res.records)||!Array.isArray(res.available_years)
          ||typeof res.today!=='string'||!Number.isInteger(res.year)||(year!==null&&res.year!==year))throw new Error('PLANT_STATS_RESPONSE');
        snapshot=res;model=makeModel(snapshot,includePrep);
        const years=[...new Set([...res.available_years,res.year])].filter(Number.isInteger).sort((a,b)=>b-a);
        yearSelect.replaceChildren(...years.map(y=>{const opt=mk('option',y+'년');opt.value=String(y);return opt;}));
        yearSelect.value=String(res.year);bar.hidden=false;
        scopeButtons();render();
      }catch(error){
        if(!current())return;
        if(isDenied(error)){clear();onDenied();return;}
        setStatus('월별 발전 통계를 불러오지 못했습니다.',true);
      }finally{
        clearTimeout(timer);
        if(readJob===job){readJob=null;body.removeAttribute('aria-busy');}
      }
    }
    function open(){
      if(owner&&owner!==key())clear();
      if(!snapshot&&!readJob&&!message.textContent)void read(null);
    }
    async function download(){
      if(!ready()||!model.plants.length||exportJob)return;
      const job={owner,revision,snapshot,model};exportJob=job;
      const current=()=>exportJob===job&&ready()&&owner===job.owner&&revision===job.revision&&model===job.model;
      excel.disabled=true;excelStatus.hidden=false;excelStatus.textContent='엑셀 파일을 준비하고 있습니다.';
      try{
        const lib=await loadXlsx(root);
        if(!current())return;
        lib.writeFile(makeWorkbook(lib,job.model),filename(job.snapshot.coop_name,job.model.year),{compression:true});
        excelStatus.textContent='';excelStatus.hidden=true;
      }catch{
        if(current())excelStatus.textContent='엑셀 파일을 만들지 못했습니다. 다시 눌러 주세요.';
      }finally{
        if(exportJob===job){exportJob=null;excel.disabled=!ready()||!model.plants.length;}
      }
    }

    function render(){
      if(!ready())return;
      ++revision;exportJob=null;excelStatus.textContent='';excelStatus.hidden=true;
      setStatus('');
      const noMonitor=snapshot.has_monitor!==true||!snapshot.plants.length;
      excel.disabled=noMonitor||!model.plants.length;
      scopeControl.set(includePrep?'all':'operating');
      body.replaceChildren();
      if(noMonitor){
        const p=mk('p','모니터링 연동 발전소가 등록되면 월별 발전량과 발전시간이 집계됩니다.','plant-stat-empty');
        body.append(p);return;
      }
      const {year,months,annual,plants}=model;
      if(!selectedMonth)selectedMonth=months.filter(r=>r.kwh!==null).at(-1)?.month
        ||(year===Number(snapshot.today.slice(0,4))?Number(snapshot.today.slice(5,7)):1);
      const kpis=mk('div',null,'plant-stat-kpis'),chart=mk('div',null,'plant-stat-chart');
      chart.setAttribute('aria-label','월별 일평균 발전시간 그래프');
      const overall=table(['월','집계 용량 (kW)','전체 발전량 (kWh)','월 총 발전시간 (h)','일평균 발전시간 (h/일)','자료 기준'],'월별 전체 추이');
      const main=mk('div',null,'plant-stat-block');
      const title=mk('h2',year+'년 월별 전체 발전량 · 발전시간');
      const scopeLine=mk('p','집계 범위: '+model.scope+' · 현재 등록 상태 기준','plant-stat-note');
      const max=Math.max(1,...months.map(r=>r.dailyH??0));
      const monthButtons=[];
      for(const r of months){
        const choose=()=>{selectedMonth=r.month;renderSelected();};
        const b=button('',choose,'plant-stat-bar');
        b.setAttribute('aria-label',r.month+'월 · '+(r.dailyH==null?'':show(r.dailyH,2)+'시간/일 · ')+coverage(r));
        const value=mk('span',show(r.dailyH,2),'plant-stat-bar-value'),stem=mk('span',null,'plant-stat-bar-area');
        const fill=mk('span');fill.style.setProperty('--bar',String(r.dailyH==null?0:Math.max(2,100*r.dailyH/max))+'%');
        fill.dataset.source=r.source;stem.append(fill);
        b.append(value,stem,mk('span',r.month+'월'));b.disabled=r.source==='future'||!plants.length;
        chart.append(b);
        const link=button(r.month+'월',choose,'plant-stat-month-link');link.disabled=b.disabled;
        const tr=addRow(overall.body,[link,show(r.kw),show(r.kwh),show(r.monthH),show(r.dailyH,2),coverageBadge(r)]);
        if(!b.disabled)tr.onclick=event=>{if(event.target!==link)choose();};
        monthButtons.push({r,b,link,tr});
      }
      addRow(overall.foot,['연간 합계','—',show(annual.kwh),show(annual.monthH),show(annual.dailyH,2),coverageBadge(annual)]);
      main.append(title,scopeLine,chart,overall.box);
      const detail=mk('div',null,'plant-stat-block'),head=mk('div',null,'plant-stat-detail-head');
      const heading=mk('h2');
      const modeControl=group('발전소별 보기',{month:'선택 월 상세',matrix:'연간 1~12월 표'},value=>{mode=value;renderDetail();});
      const metrics=group('연간 표 지표',{both:'발전량+시간',kwh:'발전량(kWh)',dailyH:'일평균(h/일)',monthH:'월합계(h)'},value=>{
        metric=value;renderDetail();
      });
      const detailContent=mk('div',null,'plant-stat-detail');
      head.append(heading,modeControl.box,metrics.box);detail.append(head,detailContent);
      const note=mk('p','발전시간은 발전량 ÷ 집계 용량입니다. 마감월 확정값을 우선 사용하고, 없으면 일별 자료를 합산합니다. 당월은 한국 시간으로 경과한 일수 기준입니다.','plant-stat-note');
      body.append(kpis,main,detail,note);
      function renderSelected(){
        for(const {r,b,link,tr} of monthButtons){
          const picked=r.month===selectedMonth;
          b.setAttribute('aria-pressed',String(picked));link.setAttribute('aria-pressed',String(picked));
          tr.classList.toggle('is-selected',picked);
        }
        const r=months[selectedMonth-1];
        const summary=[
          ['집계 설비용량',r.kw,'kW',coverage(r)],
          ['전체 발전량',r.kwh,'kWh',annual.kwh===null?'':'연간 '+show(annual.kwh)+' kWh'],
          ['월 총 발전시간',r.monthH,'h',annual.monthH===null?'':'연간 '+show(annual.monthH)+' h'],
          ['일평균 발전시간',r.dailyH,'h/일',annual.dailyH===null?'':'연간 '+show(annual.dailyH,2)+' h/일']
        ];
        kpis.replaceChildren(...summary.map(([name,val,unit,sub],i)=>{
          const card=mk('article',null,'plant-stat-kpi');
          const value=mk('div',null,'plant-stat-kpi-val');
          value.append(mk('strong',show(val,i===3?2:1)));
          if(val!==null)value.append(mk('span',unit));
          card.append(mk('span',name),value,mk('small',sub||aggregateLabel(r)));
          return card;
        }));
        if(mode==='month')renderDetail();
      }
      function renderDetail(){
        const r=months[selectedMonth-1];
        modeControl.set(mode);metrics.set(metric);metrics.box.hidden=mode!=='matrix';
        heading.textContent=mode==='month'?year+'년 '+selectedMonth+'월 발전소별 발전량 · 발전시간':year+'년 발전소별 월별 통계';
        if(!plants.length){
          detailContent.replaceChildren(mk('p','집계 대상 운영 발전소가 없습니다.','plant-stat-empty'));return;
        }
        if(mode==='month'){
          const detailTable=table(detailHeaders.slice(1,7).concat('자료 기준'),'선택 월 발전소별 통계','plant-stat-desktop');
          const cards=mk('div',null,'plant-stat-cards');
          const data=(a,total=false)=>[show(a.kw),show(a.kwh),show(a.monthH),show(a.dailyH,2),total?coverageBadge(a):badge(a.source,a.observed)];
          addRow(detailTable.foot,['전체 합계','',...data(r,true)]);
          const card=(title,a,total=false)=>{
            const item=mk('article',null,'plant-stat-card'+(total?' is-total':''));
            const top=mk('div',null,'plant-stat-card-head');top.append(mk('h3',title),total?coverageBadge(a):badge(a.source,a.observed));
            if(!total)top.append(mk('span',a.operating?'운영':'미준공','plant-stat-plant-state'));
            const grid=mk('dl');
            [['설비용량',a.kw,'kW'],['발전량',a.kwh,'kWh'],['월 발전시간',a.monthH,'h'],['일평균 발전시간',a.dailyH,'h/일']].forEach(([name,value,unit],i)=>{
              const cell=mk('div');cell.append(mk('dt',name),mk('dd',show(value,i===3?2:1)+(value===null?'':' '+unit)));grid.append(cell);
            });
            item.append(top,grid);return item;
          };
          cards.append(card('전체 합계',r,true));
          for(const a of r.details){
            addRow(detailTable.body,[a.name,a.operating?'운영':'미준공',...data(a)]);
            cards.append(card(a.name,a));
          }
          detailContent.replaceChildren(detailTable.box,cards);
          return;
        }
        const t=table(['발전소',...months.map(m=>m.month+'월'),'연간 합계'],'발전소별 연간 1~12월 표','plant-stat-matrix');
        const format=a=>{
          if(a.kwh===null)return a.source==='annual'?'—':label(a.source,a.observed);
          if(metric!=='both')return show(a[metric],metric==='dailyH'?2:1);
          const cell=mk('span',null,'plant-stat-matrix-cell');
          cell.append(mk('strong',show(a.kwh)+' kWh'),mk('span',a.dailyH==null?'—':show(a.dailyH,2)+' h/일'));
          return cell;
        };
        for(const [i,p] of plants.entries()){
          const rows=months.map(m=>m.details[i]);
          addRow(t.body,[p.name||p.short_name||'이름 없음',...rows.map(format),format(annualize(rows))]);
        }
        const total=a=>{const cell=mk('div',null,'plant-stat-coverage');
          cell.append(format(a),mk('span',coverage(a)));return cell;};
        addRow(t.foot,['전체 합계',...months.map(total),total(annual)]);
        detailContent.replaceChildren(t.box);
      }
      renderSelected();
      if(mode==='matrix')renderDetail();
    }
    clear();
    return {open,clear};
  }
  global.CoopPowerMonthlyStats=Object.freeze({mount,makeModel,makeWorkbook,filename});
})(globalThis);
