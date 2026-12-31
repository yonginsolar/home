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
  const waitMs=10000,version='1.3.1';
  const resultMissing='아직 저장 결과가 확인되지 않았습니다. 잠시 뒤 다시 확인해 주세요.';
  const resultError='저장 결과를 확인하지 못했습니다. 다시 확인해 주세요.';
  const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
  const definiteFailure=new Set(['42501','22023','23514','55P03']);
  const kstDay=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
  const kstDateTime=v=>{if(!v)return '';const d=new Date(v);return Number.isFinite(+d)?
    new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(d).replace(' ','T'):'';};
  const time=v=>v?Date.parse(v+':00+09:00'):NaN;
  const duration=(minutes)=>!Number.isFinite(minutes)||minutes<0?'':(minutes>=60?Math.floor(minutes/60)+'시간 ':'')+(minutes%60)+'분';
  const node=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n;};
  const button=(txt,fn,cls='btn btn-sm btn-outline-secondary')=>{const n=node('button',txt,cls);n.type='button';n.onclick=fn;return n;};
  function create({host,client,context,onSummary,checkpoint}){
    const drafts=new Map(),filtersByScope=new Map(),receipts=new Map(),attachments=new Set();
    let scope='',draft=null,rows=[],cursor=null,visit=0,readFlow,listJob=null,detailJob=null,authority=true,appliedFilter=null;
    let painting=false,observer=null,confirming=false;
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
    let retryAppend=false;
    const retry=button('다시 확인',()=>void load(retryAppend));retry.hidden=true;
    const detailStatus=node('p','','small mb-1');detailStatus.setAttribute('role','status');detailStatus.hidden=true;
    const detailRetry=button('작업 내용 다시 확인',()=>void openRecord(detailRetry.row,detailRetry.source));detailRetry.hidden=true;
    const receiptBar=node('div',null,'mb-3');receiptBar.hidden=true;
    const receiptStatus=node('p','','small mb-1');receiptStatus.setAttribute('role','status');
    const receiptRetry=button('저장 결과 확인',()=>{const s=receipts.get(scope);if(s)void checkResult(s);});
    receiptBar.append(receiptStatus,receiptRetry);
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
      if(opts.money){el.dataset.numberGroup='won';el.min='0';el.max='9000000000000';el.step='1';el.inputMode='numeric';}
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
    host.replaceChildren(tools,filterBar,status,retry,detailStatus,detailRetry,receiptBar,entry,list,more);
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
      paintReceipt();checkpoint?.(entry);(editFields.disabled?close:inputs.work_date).focus({preventScroll:true});
    }
    function lockEditor(d){
      const job=d.job;
      editFields.disabled=!!job;close.disabled=false;close.textContent=job?'닫기':'취소';
      save.disabled=(!!job&&job.phase!=='waiting')||!!d.conflict||!!d.denied;
      save.textContent=job&&job.phase!=='preparing'?'저장 결과 확인':'저장';
      message.textContent=job?jobNotice(job):d.notice||'';
    }
    function closeEditor(focus=true){
      const hadFocus=entry.contains(document.activeElement);
      entry.hidden=true;draft=null;entry.reset();editingFiles.replaceChildren();message.textContent='';checkpoint?.(entry);
      paintReceipt();if(focus&&hadFocus)(add.disabled?(receiptRetry.hidden?query:receiptRetry):add).focus({preventScroll:true});
    }
    async function cancel(){
      const d=draft,turn=visit;if(!d||confirming)return;
      if(d.job){closeEditor();return;}
      capture();const snapshot=JSON.stringify(d.values);
      if(dirty(d)){
        confirming=true;try{if(!await root.CoopDialog.confirm('저장하지 않은 이력을 버릴까요?'))return;}finally{confirming=false;}
      }
      if(!same(turn)||!present(d)||snapshot!==JSON.stringify(d.values)||d.job)return;
      drafts.delete(scope);closeEditor();
    }
    function safeOpen(){
      if(!same()||!authority||receipts.get(scope)?.job)return false;
      capture();
      if(draft&&dirty(draft)){message.textContent='현재 이력을 저장하거나 취소한 뒤 다른 이력을 열어 주세요.';return false;}
      return true;
    }
    function openNew(){
      if(!safeOpen())return;
      cancelDetail();
      const saved=drafts.get(scope);
      if(saved&&dirty(saved)){paintEditor(saved);return;}
      const v=normalized({work_date:kstDay(),kind:'inspection',state:'completed'});
      const d={id:crypto.randomUUID(),revision:0,values:v,original:JSON.stringify(v),files:[],originalFiles:'',key:scope};
      drafts.set(scope,d);paintEditor(d);
    }
    function cancelDetail(){
      const job=detailJob;detailJob=null;job?.control.abort();job?.source?.removeAttribute('aria-disabled');
      detailStatus.hidden=detailRetry.hidden=true;detailStatus.textContent='';detailRetry.row=null;detailRetry.source=null;
    }
    async function openRecord(row,source){
      const c=context(),turn=visit;
      if(!row||!safeOpen()||detailJob?.id===row.id)return;
      cancelDetail();
      const job=detailJob={id:row.id,source,control:new AbortController()};
      const fresh=()=>same(turn)&&authority&&detailJob===job;
      source?.setAttribute('aria-disabled','true');
      detailStatus.hidden=false;detailStatus.textContent='작업 내용을 불러오고 있습니다.';
      try{
        const res=await readRpc('get',{plant_id:c.plant,id:row.id},c,null,job.control.signal);
        if(!fresh())return;
        if(res?.record?.id!==row.id||!Array.isArray(res?.record?.files))throw Error('PLANT_WORK_DETAIL');
        if(!safeOpen()){detailStatus.hidden=true;detailStatus.textContent='';return;}
        const r=res.record, v=normalized(r), attached=r.files||[];
        const d={id:r.id,revision:r.revision,values:v,original:JSON.stringify(v),files:[...attached],originalFiles:attached.map(f=>f.path).join('|'),key:scope};
        detailStatus.hidden=true;detailStatus.textContent='';
        drafts.set(scope,d);paintEditor(d);onSummary?.(res.summary);
      }catch(error){if(fresh()){
        if(error?.code==='42501'){denyHistory();return;}
        detailStatus.textContent=error?.code==='ERP_READ_TIMEOUT'?'작업 내용 조회가 지연되었습니다.':'작업 내용을 불러오지 못했습니다.';
        detailRetry.hidden=false;detailRetry.row=row;detailRetry.source=source;
      }}finally{if(detailJob===job){detailJob=null;source?.removeAttribute('aria-disabled');}}
    }
    function rpc(action,data,c,key,signal){
      const request=client.rpc('plant_work_admin',{p_action:action,p_coop_id:c.coop,p_actor_uid:c.actor,p_data:data,p_request_key:key??null});
      return Promise.resolve(root.ERPReadDeadline.query(request,signal))
        .then(r=>{if(r.error)throw r.error;return r.data;});
    }
    const readRpc=(action,data,c,key,signal)=>root.ERPReadDeadline.run(s=>rpc(action,data,c,key,s),{timeoutMs:waitMs,signal});
    async function urlFor(path,signal){
      const result=await root.ERPReadDeadline.run(()=>client.storage.from('plant-work-private').createSignedUrl(path,60),{timeoutMs:waitMs,signal});
      if(result.error||typeof result.data?.signedUrl!=='string')throw result.error||Error('PLANT_WORK_ATTACHMENT');
      const base=new URL(client.supabaseUrl),u=new URL(result.data.signedUrl,base);
      const prefix='/storage/v1/object/sign/plant-work-private/';
      if(u.origin!==base.origin||u.protocol!=='https:'||u.username||u.password||u.hash||!u.pathname.startsWith(prefix)||
         decodeURIComponent(u.pathname.slice(prefix.length))!==path)throw Error('PLANT_WORK_ATTACHMENT_ADDRESS');
      return u.href;
    }
    function stopAttachments(){
      observer?.disconnect();observer=null;
      for(const read of attachments){read.control.abort();try{read.popup?.close();}catch(_){}}
      attachments.clear();
    }
    function showAttachments(row,wrap,turn){
      for(const f of (row.files||[])){
        if(typeof f.path!=='string'||!f.path)continue;
        const name=f.name||'첨부 열기',image=/\.(?:jpe?g|png|webp)$/i.test(f.path);
        const opener=button(name,()=>void openFile());
        const notice=node('span','','small text-secondary');notice.setAttribute('role','status');notice.hidden=true;
        const current=()=>same(turn)&&authority&&opener.isConnected;
        let pending=null;
        function feedback(text){if(current()){notice.textContent=text;notice.hidden=!text;}}
        async function openFile(){
          if(pending||!current())return;
          let popup=null;
          try{
            popup=root.open('about:blank','_blank');
            if(!popup)throw Error('PLANT_WORK_POPUP_BLOCKED');
            popup.opener=null;
          }catch(_){try{popup?.close();}catch(_){}feedback('새 탭을 열 수 없습니다. 팝업 설정을 확인해 주세요.');return;}
          const read={popup,control:new AbortController()};pending=read;attachments.add(read);
          feedback('첨부를 열고 있습니다.');opener.setAttribute('aria-busy','true');
          try{
            const href=await urlFor(f.path,read.control.signal);
            if(!read.control.signal.aborted&&current()&&!popup.closed){popup.location.replace(href);read.popup=null;}
            feedback('');
          }catch(error){if(!read.control.signal.aborted)feedback(error?.code==='ERP_READ_TIMEOUT'?'첨부 열기가 지연되었습니다. 다시 눌러 주세요.':'첨부를 열지 못했습니다. 다시 눌러 주세요.');}
          finally{
            try{read.popup?.close();}catch(_){}
            attachments.delete(read);if(pending===read){pending=null;opener.removeAttribute('aria-busy');}
          }
        }
        wrap.append(opener,notice);
        if(image&&observer){
          opener.reveal=async()=>{
            if(!current())return;
            const read={control:new AbortController()};attachments.add(read);
            try{
              const href=await urlFor(f.path,read.control.signal);
              if(!current()||read.control.signal.aborted)return;
              const img=node('img',null,'plant-work-thumb');img.alt=name;img.loading='lazy';img.src=href;
              opener.setAttribute('aria-label',name);opener.replaceChildren(img);
            }catch(_){}finally{attachments.delete(read);}
          };
          observer.observe(opener);
        }
      }
    }
    function draw(turn,batch,append){
      if(!append){
        stopAttachments();
        observer=typeof IntersectionObserver==='function'?new IntersectionObserver(items=>items.forEach(item=>{
          if(item.isIntersecting){observer?.unobserve(item.target);item.target.reveal?.();}
        })):null;
        list.replaceChildren();
      }
      list.append(...batch.map(r=>{
        const item=node('article',null,'plant-work-row');const title=node('strong',r.title),chips=node('p',null,'plant-signal-row small my-1');
        const labels=[r.work_date,kinds[r.kind],parts[r.equipment_part],outcomes[r.outcome_status],states[r.state],r.outage_minutes==null?'':'중단 '+duration(Number(r.outage_minutes))];
        for(const text of labels.filter(Boolean))chips.append(node('span',text,'badge text-bg-light'));
        const top=node('div',null,'d-flex gap-2 justify-content-between align-items-start');top.append(title,button('확인·수정',e=>void openRecord(r,e.currentTarget)));
        const attachments=node('div',null,'plant-work-files');item.append(top,chips,attachments);showAttachments(r,attachments,turn);return item;
      }));
      if(!rows.length)list.append(node('p','조건에 맞는 이력이 없습니다.','small text-muted'));
    }
    function filterState(){return filters.map(x=>x.value);}
    function stopList(){
      const job=listJob;listJob=null;job?.control.abort();list.removeAttribute('aria-busy');
    }
    function emptyList(){
      retryAppend=false;stopAttachments();rows=[];cursor=null;appliedFilter=null;list.replaceChildren();more.hidden=true;more.disabled=true;
    }
    function denyHistory(){
      authority=false;stopList();cancelDetail();emptyList();stopStatus(receipts.get(scope));
      if(draft)closeEditor(false);add.disabled=true;paintReceipt();retry.hidden=false;
      status.textContent='현재 조합의 이력을 볼 권한이 없습니다.';
    }
    async function load(append=false,force=false){
      const turn=visit,c=context();
      const filter=filterState(),key=JSON.stringify(filter);
      if(!same(turn)||(append&&(!cursor||listJob||appliedFilter!==key))||(!force&&listJob?.key===key))return;
      clearTimeout(readFlow);stopList();filtersByScope.set(scope,filter);
      if(!append){cancelDetail();emptyList();}
      const job=listJob={key,control:new AbortController()};
      const fresh=()=>same(turn)&&listJob===job&&JSON.stringify(filterState())===key;
      list.setAttribute('aria-busy','true');more.disabled=true;retry.hidden=true;status.textContent='이력을 불러오고 있습니다.';
      try{
        const res=await readRpc('list',{plant_id:c.plant,query:filter[0],kind:filter[1],equipment_part:filter[2],outcome_status:filter[3],state:filter[4],cursor:append?cursor:null},c,null,job.control.signal);
        if(!fresh())return;
        if(!Array.isArray(res?.rows))throw Error('HISTORY');
        const batch=res.rows.slice(0,20);
        const added=append?batch.filter(x=>!rows.some(y=>y.id===x.id)):batch;
        rows.push(...added);
        const last=batch.at(-1);cursor=res.rows.length>20&&last?{id:last.id,work_date:last.work_date}:null;
        const regained=!authority;authority=true;appliedFilter=key;
        draw(turn,added,append);more.hidden=!cursor;status.textContent='';onSummary?.(res.summary);
        if(regained)restoreEditor();paintReceipt();
      }catch(e){
        if(fresh()){
          if(e?.code==='42501'){denyHistory();return;}
          retryAppend=append;retry.hidden=false;more.hidden=true;
          status.textContent=e?.code==='ERP_READ_TIMEOUT'?'이력 조회가 지연되었습니다.':'이력을 불러오지 못했습니다.';
        }
      }finally{if(listJob===job){listJob=null;list.removeAttribute('aria-busy');more.disabled=!authority||!cursor;}}
    }
    function refreshFilters(){
      if(!same())return;
      const filter=filterState(),before=filtersByScope.get(scope);
      if(before&&JSON.stringify(before)===JSON.stringify(filter))return;
      filtersByScope.set(scope,filter);
      stopList();cancelDetail();emptyList();retry.hidden=true;clearTimeout(readFlow);
      status.textContent='이력을 불러오고 있습니다.';list.setAttribute('aria-busy','true');
      readFlow=setTimeout(()=>void load(),250);
    }
    for(const el of filters)el.addEventListener(el===query?'input':'change',refreshFilters);
    files.addEventListener('change',()=>{
      const d=draft;if(!d||d.job||!same())return;
      const selected=Array.from(files.files,root.CoopPhotoInput.file);
      if(selected.length+d.files.length>6||selected.some(f=>!mime[f.type]||!f.size||f.size>8388608||f.name.length>240)){
        message.textContent='사진·PDF·DOCX·XLSX를 6개까지, 파일당 8MB 이하로 선택해 주세요.';files.value='';return;
      }
      d.files.push(...selected.map(local=>({local,name:local.name})));files.value='';filesPaint(d);
    });
    entry.addEventListener('input',()=>{capture();syncOutage();});
    entry.addEventListener('change',()=>{capture();syncOutage();});
    function receiptState(c){
      if(!uuid(c.actor)||!uuid(c.coop)||!uuid(c.plant))return null;
      let state=receipts.get(scope);if(state)return state;
      state={scope,c:{actor:c.actor,coop:c.coop,plant:c.plant},store:'erp:plant-work-receipt:v1:'+scope,job:null,notice:''};
      try{
        const saved=JSON.parse(root.sessionStorage.getItem(state.store));
        if(uuid(saved?.key)&&uuid(saved.id)&&Number.isSafeInteger(saved.revision)&&saved.revision>=0)
          state.job={...saved,phase:'waiting',notice:resultMissing};
      }catch(_){}
      receipts.set(scope,state);return state;
    }
    const jobNotice=job=>job.phase==='preparing'?'첨부를 저장 준비 중입니다.':job.phase==='sending'?'이력을 저장하고 있습니다.':
      job.phase==='checking'?'기존 요청의 저장 결과를 확인하고 있습니다.':job.notice||resultMissing;
    function paintReceipt(){
      const state=receipts.get(scope),job=state?.job;
      const inline=!entry.hidden&&(job?draft?.job===job:!!state?.notice&&state.notice===draft?.notice);
      add.disabled=!same()||!authority||!!job;
      receiptBar.hidden=!same()||!authority||inline||!(job||state?.notice);
      receiptStatus.textContent=receiptBar.hidden?'':job?jobNotice(job):state?.notice||'';
      receiptRetry.hidden=!job||job.phase==='sending';receiptRetry.disabled=job?.phase==='checking';
      if(draft&&!entry.hidden&&same()&&authority)lockEditor(draft);
    }
    function stopStatus(state){
      const job=state?.job,control=job?.control;
      if(control){job.control=null;job.phase='waiting';control.abort();}
    }
    const activeState=state=>!!state&&same()&&authority&&scope===state.scope&&receipts.get(scope)===state;
    function forgetReceipt(state,job){
      stopStatus(state);
      try{if(JSON.parse(root.sessionStorage.getItem(state.store))?.key===job.key)root.sessionStorage.removeItem(state.store);}catch(_){}
      state.job=null;
    }
    function setResult(state,job,result,error=null){
      if(state.job!==job)return false;
      const saved=result?.outcome==='saved'&&result.id===job.id&&Number.isSafeInteger(result.revision)&&result.revision>job.revision;
      const conflict=result?.outcome==='conflict';
      const denied=definiteFailure.has(error?.code);
      if(!saved&&!conflict&&!denied)return false;
      const d=job.d,shown=activeState(state)&&draft===d&&!!d;
      forgetReceipt(state,job);
      if(saved){
        if(d&&drafts.get(d.key)===d)drafts.delete(d.key);
        state.notice='이력을 저장했습니다.';
        if(shown)closeEditor();
        if(receipts.get(state.scope)===state&&authority)onSummary?.(result.summary,state.c);
        if(activeState(state)){paintReceipt();void load(false,true);}
      }else{
        const message=conflict?'다른 화면에서 이력이 바뀌었습니다. 현재 내용을 확인하고 취소한 뒤 최신 이력을 다시 열어 주세요.':
          error?.code==='42501'?'현재 조합의 저장 권한을 확인해 주세요.':'이력을 저장하지 못했습니다. 입력 내용은 유지됩니다.';
        state.notice=message;
        if(d){d.job=null;d.conflict=conflict;d.denied=error?.code==='42501';d.notice=message;}
        if(activeState(state)){if(error?.code==='42501')denyHistory();else paintReceipt();}
      }
      return true;
    }
    async function checkResult(state){
      const job=state.job;
      if(!activeState(state)||job?.phase!=='waiting')return;
      const turn=visit,control=job.control=new AbortController();job.phase='checking';paintReceipt();
      const fresh=()=>same(turn)&&activeState(state)&&state.job===job&&job.control===control;
      let notice=resultError;
      try{
        const res=await readRpc('status',{},state.c,job.key,control.signal);
        if(!fresh())return;
        if(res?.outcome==='saved'&&setResult(state,job,res))return;
        if(res?.outcome==='not_found'||res?.outcome==='pending')notice=resultMissing;
      }catch(error){if(fresh()&&error?.code==='42501'){denyHistory();return;}}
      finally{
        if(job.control===control){
          job.control=null;job.phase='waiting';job.notice=notice;if(activeState(state))paintReceipt();
        }
      }
    }
    function sendRecord(state,job,payload){
      job.phase='sending';state.job=job;state.notice='';paintReceipt();
      const unknown=()=>{
        if(state.job!==job||job.phase!=='sending')return;
        job.phase='waiting';job.notice=resultMissing;
        if(activeState(state))void checkResult(state);
      };
      const timer=setTimeout(unknown,waitMs);
      void Promise.resolve().then(()=>rpc('save',payload,state.c,job.key)).then(
        res=>{if(!setResult(state,job,res))unknown();},
        error=>{if(!setResult(state,job,null,error))unknown();}
      ).finally(()=>clearTimeout(timer));
    }
    // Reuse each in-flight/successful upload while preparing the same exact File.
    // A preparation timeout never submits the work record later.
    function prepareFile(c,d,f,signal){
      if(!f.upload){
        const path=[c.coop,c.plant,d.id,c.actor,crypto.randomUUID()+'.'+mime[f.local.type]].join('/');
        f.upload=Promise.resolve().then(async()=>{
          const body=f.local.type.startsWith('image/')?await root.CoopDisplayImages.clean(f.local):f.local;
          if(signal.aborted||!present(d)||!authority)throw Error('PLANT_WORK_PREPARATION_STOPPED');
          return client.storage.from('plant-work-private').upload(path,body,{upsert:false,contentType:body.type});
        }).then(r=>{
          if(r.error){f.upload=null;throw r.error;}
          return {path,name:f.name};
        },()=>{f.upload=null;throw Error('PLANT_WORK_UPLOAD');});
      }
      return f.upload;
    }
    entry.onsubmit=async e=>{
      e.preventDefault();const d=draft,c=context(),state=receipts.get(scope);
      if(!d||!present(d)||!authority||!state||d.conflict||d.denied)return;
      if(d.job){if(d.job===state.job&&d.job.phase==='waiting')void checkResult(state);return;}
      if(state.job)return;
      capture();const v=d.values,start=time(v.outage_start),end=time(v.outage_end);
      if(v.outage_end&&(!Number.isFinite(start)||end<start)){message.textContent='발전 중단 종료는 시작 이후로 입력해 주세요.';return;}
      if(v.cost&&(!/^\d+$/.test(v.cost)||Number(v.cost)>9000000000000)){message.textContent='비용은 0원 이상의 정수로 입력해 주세요.';return;}
      if(!v.title.trim()||!v.body.trim()){message.textContent='제목과 작업 내용을 입력해 주세요.';return;}
      const job={key:crypto.randomUUID(),id:d.id,revision:d.revision,phase:'preparing',d},turn=visit;
      d.job=job;paintReceipt();
      let attached;
      try{
        attached=await root.ERPReadDeadline.run(async signal=>{
          const files=[];
          for(const f of d.files){
            if(signal.aborted||!same(turn)||!present(d))throw Error('PLANT_WORK_PREPARATION_STOPPED');
            files.push(f.local?await prepareFile(c,d,f,signal):f);
          }
          return files;
        },{timeoutMs:waitMs});
      }catch(error){
        d.job=null;
        d.notice=error?.code==='ERP_READ_TIMEOUT'?'첨부 준비가 지연되어 저장 요청을 보내지 않았습니다.':'첨부를 준비하지 못했습니다. 입력 내용은 유지됩니다.';
        if(activeState(state))paintReceipt();return;
      }
      if(!same(turn)||!present(d)||!activeState(state)){d.job=null;if(activeState(state))paintReceipt();return;}
      const payload={...v,id:d.id,plant_id:c.plant,revision:d.revision,files:attached};
      for(const k of ['outage_start','outage_end'])if(v[k])payload[k]=v[k]+':00+09:00';
      try{root.sessionStorage.setItem(state.store,JSON.stringify({key:job.key,id:job.id,revision:job.revision}));}
      catch(_){d.job=null;d.notice='결과를 다시 확인하려면 브라우저 저장소가 필요합니다. 요청은 보내지 않았습니다.';paintReceipt();return;}
      sendRecord(state,job,payload);
    };
    function restoreEditor(){
      if(!same()||!authority)return;
      const d=drafts.get(scope);
      if(d&&draft!==d&&dirty(d))paintEditor(d);
      else if(draft&&!d)closeEditor(false);
      const state=receipts.get(scope);paintReceipt();if(state?.job?.phase==='waiting')void checkResult(state);
    }
    function pause(){capture();++visit;clearTimeout(readFlow);stopList();cancelDetail();stopAttachments();stopStatus(receipts.get(scope));}
    function activate(){
      if(!gate())return;
      const key=identity();if(key!==scope){pause();scope=key;authority=true;emptyList();closeEditor(false);
        (filtersByScope.get(key)||['','','','','']).forEach((v,i)=>filters[i].value=v);}
      receiptState(context());restoreEditor();void load();
    }
    function clear(){pause();drafts.clear();filtersByScope.clear();receipts.clear();scope='';authority=false;emptyList();closeEditor(false);}
    return {activate,pause,clear,dirty:()=>{capture();return [...drafts.values()].some(dirty)||[...receipts.values()].some(r=>!!r.job);}};
  }
  root.CoopPlantHistory=Object.freeze({create,duration,version});
})(window);
