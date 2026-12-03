(function(root){
  'use strict';
  const kinds={inspection:'점검',incident:'장애',repair:'수리',replacement:'부품 교체',cleaning:'청소',other:'기타'};
  const parts={inverter:'인버터',module:'모듈',combiner:'접속반·배선',meter_comm:'계량기·모니터링',structure:'구조물·지붕',other:'기타'};
  const outcomes={normal:'정상',watch:'경과 관찰',action_needed:'조치 필요',resolved:'조치 완료'};
  const states={planned:'예정',in_progress:'진행 중',completed:'완료'};
  const mime={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'docx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'xlsx'};
  const fields=['work_date','kind','equipment_part','outcome_status','state','title','body','outage_start','outage_end','vendor','cost','next_date'];
  const kstDay=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
  const kstDateTime=v=>{if(!v)return '';const d=new Date(v);return Number.isFinite(+d)?
    new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(d).replace(' ','T'):'';};
  const time=v=>v?Date.parse(v+':00+09:00'):NaN;
  const duration=(minutes)=>!Number.isFinite(minutes)||minutes<0?'':(minutes>=60?Math.floor(minutes/60)+'시간 ':'')+(minutes%60)+'분';
  const node=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n;};
  const button=(txt,fn,cls='btn btn-sm btn-outline-secondary')=>{const n=node('button',txt,cls);n.type='button';n.onclick=fn;return n;};
  function create({host,client,context,onSummary,checkpoint}){
    const drafts=new Map(),filtersByScope=new Map();
    let scope='',draft=null,rows=[],cursor=null,visit=0,readSeq=0,readFlow,recordSeq=0,readPending=false,loadError=false;
    let painting=false, observer=null,confirming=false, editorNotice='';
    const gate=()=>context()?.active===true&&!!context()?.actor&&!!context()?.coop&&!!context()?.plant;
    const identity=()=>{const c=context();return JSON.stringify([c?.actor,c?.coop,c?.plant]);};
    const same=(turn=visit)=>gate()&&turn===visit&&identity()===scope;
    const query=node('input',null,'form-control');query.type='search';query.placeholder='제목·내용·업체 검색';query.maxLength=200;query.setAttribute('aria-label','작업 이력 검색');
    const control=(name,items)=>{const select=node('select',null,'form-select');select.setAttribute('aria-label',name);
      select.append(new Option(name,''),...Object.entries(items).map(([v,l])=>new Option(l,v)));return select;};
    const kindFilter=control('모든 유형',kinds),partFilter=control('모든 설비',parts),resultFilter=control('모든 결과',outcomes);
    const statusFilter=control('모든 처리 상태',states);
    const filterBar=node('div',null,'plant-work-filters');filterBar.dataset.erpQueryRoot='';
    const filters=[query,kindFilter,partFilter,resultFilter,statusFilter];
    for(const n of filters){n.dataset.erpQueryControl='';filterBar.append(n);}
    const status=node('p','','small mt-2');status.setAttribute('role','status');
    const retry=button('다시 확인',()=>void load());retry.hidden=true;
    const tools=node('div',null,'d-flex flex-wrap gap-2 justify-content-between align-items-center mb-2');
    const add=button('이력 추가',()=>void openNew(),'btn btn-sm btn-primary');
    const more=button('이전 기록 더 보기',()=>void load(true));more.hidden=true;
    const list=node('div',null,'d-grid gap-2');
    const entry=node('form',null,'plant-work-entry d-grid gap-2 mb-3');entry.hidden=true;
    const heading=node('h3','이력 등록','h6 m-0'), message=node('p','','mb-0 small');message.setAttribute('role','status');
    const editFields=node('fieldset',null,'plant-grid'), inputs={};
    function field(key,label,opts={}){
      const el=opts.choices?node('select',null,'form-select'):opts.type==='textarea'?node('textarea',null,'form-control'):node('input',null,'form-control');
      if(opts.choices)el.append(...Object.entries(opts.choices).map(([v,l])=>new Option(l,v)));
      else if(el.tagName==='INPUT')el.type=opts.type||'text';
      el.name=key;el.required=!!opts.required;if(opts.max)el.maxLength=opts.max;
      if(opts.money){el.dataset.numberGroup='';el.min='0';el.max='9000000000000';el.step='1';el.inputMode='numeric';}
      inputs[key]=el;
      const wrap=node('label',label,'d-block');wrap.append(el);return wrap;
    }
    function chips(key,label,options){
      const wrap=node('fieldset',null,'plant-signal-row'),legend=node('legend',label,'fs-6 mb-1');wrap.append(legend);
      for(const [v,title]of Object.entries({'':'미지정',...options})){
        const n=node('input');n.type='radio';n.name=key;n.value=v;n.className='me-1';
        const chip=node('label',null,'btn btn-sm btn-outline-secondary plant-work-choice');chip.append(n,document.createTextNode(title));wrap.append(chip);
      }
      return wrap;
    }
    editFields.append(field('work_date','작업일',{type:'date',required:true}),field('kind','작업 종류',{choices:kinds,required:true}),
      chips('equipment_part','대상 설비',parts),chips('outcome_status','점검/조치 결과',outcomes),
      field('state','처리 상태',{choices:states,required:true}),field('title','제목',{required:true,max:200}),field('body','작업 내용',{type:'textarea',required:true,max:10000}));
    const outageCheck=node('input');outageCheck.type='checkbox';outageCheck.dataset.erpQueryControl='';
    const outageToggle=node('label',null,'d-flex gap-2 align-items-center');outageToggle.append(outageCheck,document.createTextNode('발전 중단 시각 입력'));
    const outage=node('div',null,'plant-grid'), total=node('output');total.setAttribute('aria-live','polite');
    outage.append(field('outage_start','발전 중단 시작 (한국 시간)',{type:'datetime-local'}),field('outage_end','발전 중단 종료 (한국 시간)',{type:'datetime-local'}),total);
    editFields.append(outageToggle,outage,field('vendor','작업업체·담당자',{max:200}),field('cost','비용(원)',{money:true}),field('next_date','다음 확인일',{type:'date'}));
    const files=node('input',null,'form-control');files.type='file';files.multiple=true;files.accept=Object.keys(mime).join(',')+',.jpg,.jpeg,.png,.webp,.pdf,.docx,.xlsx';
    const fileLabel=node('label','사진·문서 첨부','d-block');fileLabel.append(files);
    const editingFiles=node('div',null,'plant-work-files');editFields.append(fileLabel,editingFiles);
    const close=button('취소',()=>void cancel()),save=node('button','저장','btn btn-sm btn-primary');save.type='submit';
    const actions=node('div',null,'d-flex gap-2');actions.append(close,save);
    entry.append(heading,editFields,message,actions);tools.append(node('h3','점검 · 작업 · 장애 이력','h6 m-0'),add);
    host.replaceChildren(tools,filterBar,status,retry,entry,list,more);
    const formValue=k=>inputs[k]?.value??entry.elements.namedItem(k)?.value??'';
    const values=()=>Object.fromEntries(fields.map(k=>[k,k==='cost'?root.ERPNumberInput.raw(formValue(k)):formValue(k)]));
    const normalized=r=>Object.fromEntries(fields.map(k=>[k,k.startsWith('outage_')?kstDateTime(r[k]):String(r[k]??'')]));
    const present=d=>draft===d&&same()&&!entry.hidden;
    const dirty=d=>!!d&&(JSON.stringify(d.values)!==d.original||d.files.some(f=>!!f.local)||d.files.map(f=>f.path).join('|')!==d.originalFiles||!!d.job);
    function capture(){if(draft&&!entry.hidden&&!painting&&!draft.job){draft.values=values();draft.outageOpen=outageCheck.checked;}}
    function syncOutage(){
      const required=['incident','repair'].includes(inputs.kind.value);
      outageToggle.hidden=required;
      outage.hidden=!required&&!outageCheck.checked&&!inputs.outage_start.value&&!inputs.outage_end.value;
      const minutes=Math.floor((time(inputs.outage_end.value)-time(inputs.outage_start.value))/60000);
      total.textContent=duration(minutes)?'총 중단 시간: '+duration(minutes):'';
    }
    function filesPaint(d){
      editingFiles.replaceChildren(...d.files.map(f=>{
        const chip=node('span',null,'btn-group');chip.append(node('span',f.name,'btn btn-sm btn-light'),
          button('제거',()=>{if(!present(d)||d.job)return;capture();d.files=d.files.filter(x=>x!==f);filesPaint(d);}));
        return chip;
      }));
    }
    function paintEditor(d){
      draft=d;painting=true;entry.reset();entry.hidden=false;
      heading.textContent=d.revision?'이력 수정':'이력 등록';
      for(const k of fields)entry.elements.namedItem(k).value=d.values[k]??'';
      outageCheck.checked=!!d.outageOpen||!!d.values.outage_start||!!d.values.outage_end;
      root.ERPNumberInput.refresh(entry);filesPaint(d);syncOutage();painting=false;lockEditor(d);
      checkpoint?.(entry);inputs.work_date.focus();
    }
    function lockEditor(d){
      editFields.disabled=!!d.job;close.disabled=!!d.job;save.disabled=!!d.job?.running||!!d.conflict;
      save.textContent=d.job?'저장 결과 확인':'저장';message.textContent=d.notice||'';
    }
    function closeEditor(focus=true){entry.hidden=true;draft=null;entry.reset();editingFiles.replaceChildren();message.textContent='';checkpoint?.(entry);if(focus)add.focus();}
    async function cancel(){
      const d=draft,turn=visit;if(!d||d.job||confirming)return;
      capture();const snapshot=JSON.stringify(d.values);
      if(dirty(d)){
        confirming=true;try{if(!await root.CoopDialog.confirm('저장하지 않은 이력을 버릴까요?'))return;}finally{confirming=false;}
      }
      if(!same(turn)||!present(d)||snapshot!==JSON.stringify(d.values)||d.job)return;
      drafts.delete(scope);closeEditor();
    }
    async function safeOpen(){
      capture();
      if(draft&&dirty(draft)){message.textContent='현재 이력을 저장하거나 취소한 뒤 다른 이력을 열어 주세요.';return false;}
      return true;
    }
    async function openNew(){
      if(!same()||!await safeOpen()||!same())return;
      const saved=drafts.get(scope);
      if(saved&&dirty(saved)){paintEditor(saved);return;}
      const v=normalized({work_date:kstDay(),kind:'inspection',state:'completed'});
      const d={id:crypto.randomUUID(),revision:0,values:v,original:JSON.stringify(v),files:[],originalFiles:'',key:scope};
      drafts.set(scope,d);paintEditor(d);
    }
    async function openRecord(row){
      const c=context(),turn=visit;
      if(!same(turn)||!await safeOpen()||!same(turn))return;
      const seq=++recordSeq;
      try{
        const res=await rpc('get',{plant_id:c.plant,id:row.id},c);
        if(!same(turn)||seq!==recordSeq||!res?.record||res.record.id!==row.id)return;
        if(draft){capture();if(dirty(draft))return;}
        const r=res.record, v=normalized(r), attached=r.files||[];
        const d={id:r.id,revision:r.revision,values:v,original:JSON.stringify(v),files:[...attached],originalFiles:attached.map(f=>f.path).join('|'),key:scope};
        drafts.set(scope,d);paintEditor(d);onSummary?.(res.summary);
      }catch{if(same(turn)&&seq===recordSeq)status.textContent='작업 내용을 불러오지 못했습니다.';}
    }
    function rpc(action,data,c,key){
      return Promise.resolve(client.rpc('plant_work_admin',{p_action:action,p_coop_id:c.coop,p_actor_uid:c.actor,p_data:data,p_request_key:key??null}))
        .then(r=>{if(r.error)throw r.error;return r.data;});
    }
    function urlFor(path,turn){
      return Promise.resolve(client.storage.from('plant-work-private').createSignedUrl(path,60)).then(result=>{
        if(!same(turn)||result.error)return null;
        const u=new URL(result.data.signedUrl,client.supabaseUrl);
        return u.origin===new URL(client.supabaseUrl).origin&&u.protocol==='https:'&&u.pathname.startsWith('/storage/v1/object/sign/plant-work-private/')?u.href:null;
      });
    }
    function showAttachments(row,wrap,turn){
      for(const f of (row.files||[])){
        const image=/\.(?:jpg|png|webp)$/i.test(f.path||''), placeholder=button(f.name||'첨부 열기',()=>void reveal());
        let pending=false;
        async function reveal(){
          if(pending||!same(turn)||!placeholder.isConnected)return;
          pending=true;
          try{
            const href=await urlFor(f.path,turn);
            if(!href||!placeholder.isConnected||!same(turn))return;
            const a=node('a',image?null:f.name,'btn btn-sm btn-outline-secondary');a.href=href;a.target='_blank';a.rel='noopener noreferrer';
            if(image){const img=node('img',null,'plant-work-thumb');img.alt=f.name;img.loading='lazy';img.src=href;a.append(img);}
            placeholder.replaceWith(a);
          }catch{}finally{pending=false;}
        }
        wrap.append(placeholder);
        if(image&&observer){placeholder.reveal=()=>void reveal();observer.observe(placeholder);}
      }
    }
    function draw(turn){
      observer?.disconnect();
      observer=typeof IntersectionObserver==='function'?new IntersectionObserver(items=>items.forEach(item=>{
        if(item.isIntersecting){observer.unobserve(item.target);item.target.reveal?.();}
      })):null;
      list.replaceChildren(...rows.map(r=>{
        const item=node('article',null,'plant-work-row');const title=node('strong',r.title),chips=node('p',null,'plant-signal-row small my-1');
        const labels=[r.work_date,kinds[r.kind],parts[r.equipment_part],outcomes[r.outcome_status],states[r.state],r.outage_minutes==null?'':'중단 '+duration(Number(r.outage_minutes))];
        for(const text of labels.filter(Boolean))chips.append(node('span',text,'badge text-bg-light'));
        const top=node('div',null,'d-flex gap-2 justify-content-between align-items-start');top.append(title,button('확인·수정',()=>void openRecord(r)));
        const attachments=node('div',null,'plant-work-files');item.append(top,chips,attachments);showAttachments(r,attachments,turn);return item;
      }));
      if(!rows.length)list.append(node('p','조건에 맞는 이력이 없습니다.','small text-muted'));
    }
    function filterState(){return filters.map(x=>x.value);}
    async function load(append=false){
      const turn=visit,c=context();
      if(!same(turn)||(append&&!cursor))return;
      const seq=++readSeq, filter=filterState();filtersByScope.set(scope,filter);
      readPending=true;loadError=false;more.disabled=true;retry.hidden=true;status.textContent='이력을 불러오고 있습니다.';
      try{
        const res=await rpc('list',{plant_id:c.plant,query:filter[0],kind:filter[1],equipment_part:filter[2],outcome_status:filter[3],state:filter[4],cursor:append?cursor:null},c);
        if(!same(turn)||readSeq!==seq)return;
        if(!Array.isArray(res?.rows))throw Error('HISTORY');
        const batch=res.rows.slice(0,20);rows=append?[...rows,...batch.filter(x=>!rows.some(y=>y.id===x.id))]:batch;
        const last=batch.at(-1);cursor=res.rows.length>20&&last?{id:last.id,work_date:last.work_date}:null;
        draw(turn);more.hidden=!cursor;status.textContent='';onSummary?.(res.summary);
      }catch(e){
        if(same(turn)&&readSeq===seq){
          loadError=true;retry.hidden=false;
          if(e.code==='42501'){list.replaceChildren();entry.hidden=true;add.disabled=true;drafts.delete(scope);}
          status.textContent=e.code==='42501'?'현재 조합의 이력을 볼 권한이 없습니다.':'이력을 불러오지 못했습니다.';
        }
      }finally{if(readSeq===seq){readPending=false;more.disabled=false;}}
    }
    function refreshFilters(){
      ++readSeq;cursor=null;more.hidden=true;clearTimeout(readFlow);
      readFlow=setTimeout(()=>void load(),250);
    }
    for(const el of filters)el.addEventListener(el===query?'input':'change',refreshFilters);
    files.addEventListener('change',()=>{
      const d=draft;if(!d||d.job||!same())return;
      const selected=[...files.files];
      if(selected.length+d.files.length>6||selected.some(f=>!mime[f.type]||!f.size||f.size>8388608||f.name.length>240)){
        message.textContent='사진·PDF·DOCX·XLSX를 6개까지, 파일당 8MB 이하로 선택해 주세요.';files.value='';return;
      }
      d.files.push(...selected.map(local=>({local,name:local.name})));files.value='';filesPaint(d);
    });
    entry.addEventListener('input',()=>{capture();syncOutage();});
    entry.addEventListener('change',()=>{capture();syncOutage();});
    entry.onsubmit=async e=>{
      e.preventDefault();const d=draft,c=context();if(!d||!present(d)||d.job?.running||d.conflict)return;
      capture();
      if(!d.job){
        const v=d.values, start=time(v.outage_start),end=time(v.outage_end);
        if(v.outage_end&&(!Number.isFinite(start)||end<start)){message.textContent='발전 중단 종료는 시작 이후로 입력해 주세요.';return;}
        if(v.cost&&(!/^\d+$/.test(v.cost)||Number(v.cost)>9000000000000)){message.textContent='비용은 0원 이상의 정수로 입력해 주세요.';return;}
        if(!v.title.trim()||!v.body.trim()){message.textContent='제목과 작업 내용을 입력해 주세요.';return;}
        d.job={key:crypto.randomUUID(),attachments:new Map()};
      }
      const job=d.job;job.running=true;d.notice='이력을 저장하고 있습니다.';lockEditor(d);
      try{
        if(!job.payload){
          const attached=[];
          for(const f of d.files){
            if(!present(d))throw Error('STALE');
            if(!f.local){attached.push(f);continue;}
            if(!job.attachments.has(f)){
              const path=[c.coop,c.plant,d.id,c.actor,crypto.randomUUID()+'.'+mime[f.local.type]].join('/');
              const r=await client.storage.from('plant-work-private').upload(path,f.local,{upsert:false,contentType:f.local.type});
              if(r.error)throw r.error;
              job.attachments.set(f,{path,name:f.name});
            }
            attached.push(job.attachments.get(f));
          }
          job.payload={...d.values,id:d.id,plant_id:c.plant,revision:d.revision,files:attached};
          for(const k of ['outage_start','outage_end'])if(d.values[k])job.payload[k]=d.values[k]+':00+09:00';
        }
        if(!present(d))throw Error('STALE');
        const r=await rpc('save',job.payload,c,job.key);
        if(r?.outcome==='saved'){
          if(drafts.get(d.key)===d)drafts.delete(d.key);
          if(present(d)){closeEditor();onSummary?.(r.summary);await load();}
        }else if(r?.outcome==='conflict'){
          d.job=null;d.conflict=true;d.notice='다른 화면에서 이력이 바뀌었습니다. 현재 내용을 확인하고 취소한 뒤 최신 이력을 다시 열어 주세요.';
        }else throw Error('UNKNOWN_RESULT');
      }catch(e){
        if(!job.payload||['42501','22023','23514','55P03'].includes(e.code)){d.job=null;d.notice=e.code==='42501'?'현재 조합의 저장 권한을 확인해 주세요.':'이력을 저장하지 못했습니다. 입력 내용은 유지됩니다.';}
        else d.notice='저장 결과를 확인하지 못했습니다. 저장 결과 확인을 눌러 주세요.';
      }finally{job.running=false;if(present(d))lockEditor(d);}
    };
    function pause(){capture();++visit;++readSeq;++recordSeq;readPending=false;clearTimeout(readFlow);observer?.disconnect();observer=null;}
    function activate(){
      if(!gate())return;
      const key=identity();if(key!==scope){pause();scope=key;rows=[];cursor=null;list.replaceChildren();closeEditor(false);more.hidden=true;
        (filtersByScope.get(key)||['','','','','']).forEach((v,i)=>filters[i].value=v);}
      add.disabled=false;
      const d=drafts.get(scope);
      if(d&&draft!==d&&dirty(d))paintEditor(d);
      else if(draft&&!d)closeEditor(false);
      if(!readPending||loadError)void load();
    }
    function clear(){pause();drafts.clear();filtersByScope.clear();scope='';rows=[];list.replaceChildren();closeEditor(false);}
    return {activate,pause,clear,dirty:()=>{capture();return [...drafts.values()].some(dirty);}};
  }
  root.CoopPlantHistory=Object.freeze({create,duration});
})(window);
