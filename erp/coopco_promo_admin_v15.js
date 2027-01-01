(() => {
  'use strict';
  if(window.top===window.self&&window.ErpWorkspaceRoute?.route(location.href))return;
  const $=id=>document.getElementById('pa-'+id);
  const ui=window.CoopcoPromoBlocks, guard=window.ErpRuntimeGuard, gate=$('gate');
  if(!ui||!guard||!window.supabase){gate.textContent='업무 화면을 불러오지 못했습니다.';return;}
  const {node,button,number,categories,tags,blockTypes}=ui;
  const api=window.supabase.createClient('https://ifdqlwxgqgsvnawmhlfc.supabase.co',
    'sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h',{global:{headers:{'x-erp-host':location.hostname}},auth:{detectSessionInUrl:false}});
  const presets=[['none','사용 안 함'],['signup','조합원 가입하기'],['extra_capital','추가출자 신청하기'],['event','우리 조합 교육·행사 연결'],['external','외부 링크 직접 입력']];
  const fields=['coop_id','category','sub_tag','member_intro_label','member_contact_note','is_pinned','cover_image_path',
    'body_blocks','cta_preset','cta_label','cta_event_id','target_url','apply_enabled','apply_has_fee','apply_fee_amount',
    'apply_fee_guide','apply_capacity','apply_deadline','apply_extra_question','title','summary','starts_at','ends_at',
    'is_published','source_kind','source_ref_id','funding_terms'];
  let ctx, owner, epoch=0, serial=0, selected, tab='list', filter='all', draft=null, dirty=false, busy=false,
    posts=[], apps=[], preview='card', device='pc', previewMember=false, importEpoch=0, appEpoch=0;
  let slot=null,pending=null,imported=false,ready=false,appRead=null,eventRead=null;
  const scripts=new Map();
  const images=ui.imageLoader(api,'x-erp-host',()=>!!owner);
  const allowed=()=>!!owner&&ctx?.allowed===true;
  const checkpoint=root=>window.ErpWorkspaceResume?.checkpoint?.(root);
  function hasUnsavedDraft(){
    const fields=$('funding-approval-form').elements;
    return Boolean(allowed()&&(dirty||busy||pending||($('funding-approval').open
      && ['basis_note','member_join_url','funding_apply_url'].some(name=>fields[name].value.trim()))));
  }
  const kst=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format();
  function message(value='',error=false){$('status').textContent=value;$('status').dataset.error=String(error);}
  const details=error=>({
    '40001':'다른 화면에서 글을 수정했습니다. 작성 내용은 그대로 두었습니다.',
    '42501':'이 작업을 할 권한이 없습니다.',
    COOPCO_EVENT_NOT_AVAILABLE:'신청 가능한 행사를 다시 선택해 주세요.',
    FUNDING_PUBLICATION_CONFIG_REQUIRED:'승인된 모집 근거와 가입·펀딩 참여 주소를 먼저 등록해 주세요.',
    FUNDING_INVALID_TERMS:'펀딩 약정 조건을 확인해 주세요.',
    COOPCO_APPLICATIONS_EXIST:'이미 접수된 신청 또는 납부 확인이 있어 회비나 정원을 이렇게 바꿀 수 없습니다.',
    COOPCO_APPLICATION_HISTORY_EXISTS:'신청 또는 납부 이력이 있는 글은 삭제할 수 없습니다. 게시를 내려 주세요.'
  }[error?.message]||({'40001':'다른 화면에서 글을 수정했습니다. 작성 내용은 그대로 두었습니다.','42501':'이 작업을 할 권한이 없습니다.'}[error?.code])||'작업을 완료하지 못했습니다. 입력 내용을 확인하고 다시 시도해 주세요.');
  async function rpc(name,args={}) {
    const {data,error}=await api.rpc('coopco_promo_'+name,args);
    if(error)throw error;
    return data;
  }
  function script(src, integrity) {
    if(!scripts.has(src))scripts.set(src,new Promise((resolve,reject)=>{
      const s=node('script');s.src=src;s.integrity=integrity;s.crossOrigin='anonymous';
      const timeout=setTimeout(()=>s.onerror?.(),10000);
      s.onload=()=>{clearTimeout(timeout);resolve();};
      s.onerror=()=>{clearTimeout(timeout);s.onload=s.onerror=null;scripts.delete(src);s.remove();reject(new Error('asset'));};
      document.head.append(s);
    }));
    return scripts.get(src);
  }
  function reset() {
    ++epoch;++serial;++importEpoch;++appEpoch; owner=null;ctx=null;posts=[];apps=[];selected=null;
    appRead=eventRead=null;$('app-title').textContent='신청자 명부';$('export').hidden=true;$('export').disabled=false;
    photos.clear();fundVersion=null;++fundTurn;fundInfo.replaceChildren();lockFundFields(false);
    slot=null;pending=null;imported=false;ready=false;$('check').hidden=true;message();
    draft=null;dirty=false;busy=false;tab='list';filter='all';eventLoaded=false;images.reset();
    $('editor').inert=false;$('save').disabled=false;
    $('work').hidden=true;gate.hidden=false;
    if($('import-dialog').open)$('import-dialog').close();
    if($('funding-approval').open)$('funding-approval').close();
    $('funding-approval-form').reset();$('funding-approval-form').elements.coop_id.replaceChildren();$('funding-approval-form').inert=false;
    $('funding-config').hidden=true;
    for(const id of ['posts','apps','preview','fields','story','publish','cover','blocks','apply','cta','import-items','kpis','filter','funding-terms','add-block','import-kinds'])$(id).replaceChildren();
  }
  async function boot() {
    reset();const key=epoch;
    gate.textContent='업무 권한을 확인하는 중입니다.';
    try{
      const auth=await guard.getSessionState(api);
      if(key!==epoch)return;
      if(!auth.ok||!auth.user?.id){
        if(auth.reason==='auth_required')guard.redirectToLogin({redirectUrl:'index.html'});
        else gate.textContent='로그인 상태를 확인하지 못했습니다.';
        return;
      }
      const result=await rpc('admin_context');
      if(key!==epoch)return;
      if(result?.allowed!==true || window.parent.ErpWorkspaceShell?.matchesTaskScope?.(window,document,auth.user.id,result.current_coop)===false){gate.textContent='이 업무에 접근할 권한이 없습니다.';return;}
      const nextSlot=await recoverySlot(auth.user.id,result.current_coop);
      if(epoch!==key)return;
      owner=auth.user.id;ctx=result;slot=nextSlot;pending=getPending();
      $('funding-config').hidden=!(ctx.platform&&ctx.coops.some(c=>c.coop_legal_type==='social'));
      $('work').hidden=false;gate.hidden=true;switchTab('list');
      window.ErpWorkspaceResume?.register({
        hasUnsavedDraft,busy:()=>busy,ownsReadRequests:true,
        authorize:async runtime=>{
          if(epoch!==key||!allowed()||ctx.current_coop!==runtime.coop_id)return false;
          const next=await rpc('admin_context');
          if(epoch!==key||!allowed())return false;
          const access=c=>JSON.stringify([c.platform,c.coops.map(coop=>coop.id).sort()]);
          if(next?.allowed!==true||next.current_coop!==runtime.coop_id||access(ctx)!==access(next)){
            reset();gate.textContent='이 업무에 접근할 권한이 없습니다.';return false;
          }
          ctx=next;eventLoaded=false;eventRead=null;
          return true;
        },
        refresh:async()=>{if(busy||pending)return;if(tab==='list')await loadList();else if(tab==='applications')await loadApplications();}
      });
      if(pending)await checkRequest();else await loadList();
    }catch{if(key===epoch)gate.textContent='업무 권한을 확인하지 못했습니다. 전체 메뉴에서 다시 열어 주세요.';}
  }
  api.auth.onAuthStateChange((event,session)=>{
    if(event==='SIGNED_OUT'||(owner&&session?.user?.id!==owner)){reset();gate.textContent='다시 로그인해 주세요.';}
  });
  window.addEventListener('pagehide',()=>images.reset());
  window.addEventListener('beforeunload',e=>{if(hasUnsavedDraft()){e.preventDefault();e.returnValue='';}});
  let confirmationPending=false;
  async function confirmAction(text,current){
    if(confirmationPending||!current())return false;
    confirmationPending=true;
    try{return !!await window.CoopDialog.confirm(text)&&current();}
    finally{confirmationPending=false;}
  }
  async function safeDiscard(){
    const key=epoch,view=tab,previous=draft,snapshot=JSON.stringify(draft);
    const current=()=>key===epoch&&view===tab&&allowed()&&!busy&&!pending&&draft===previous&&JSON.stringify(draft)===snapshot;
    return current()&&(!dirty||await confirmAction('저장하지 않은 작성 내용을 버릴까요?',current));
  }
  function switchTab(next) {
    if(tab==='applications'&&next!=='applications'){
      ++appEpoch;appRead=null;apps=[];$('apps').replaceChildren();$('app-title').textContent='신청자 명부';
      $('export').hidden=true;$('export').disabled=false;
    }
    tab=next;message();
    $('list-view').hidden=next!=='list';$('editor').hidden=next!=='write';$('applications-view').hidden=next!=='applications';
    document.querySelectorAll('[data-pa-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.paTab===next)));
    if(next==='applications')void loadApplications();
    renderPreview();
  }
  for(const b of document.querySelectorAll('[data-pa-tab]'))b.addEventListener('click',()=>{
    if(!allowed()||busy||pending)return;
    const next=b.dataset.paTab;
    if(next==='write'&&tab!=='write'&&(!draft||!inFilter(draft)||(draft.id&&selected&&draft.id!==selected)))
      return void openEditor(selectedPost());
    switchTab(next);
  });
  for(const b of document.querySelectorAll('[data-preview],[data-device]'))b.addEventListener('click',()=>{
    if(b.dataset.preview)preview=b.dataset.preview;else device=b.dataset.device;
    renderPreview();
  });
  for(const b of document.querySelectorAll('[data-funding-preview]'))b.addEventListener('click',()=>{
    previewMember=b.dataset.fundingPreview==='member';renderPreview();
  });
  function previewPost(){
    const p=tab==='write'?draft:selectedPost();
    if(!p)return null;
    return {...p,is_approved_member:previewMember,display_name:ctx?.coops?.find(c=>c.id===p.coop_id)?.name||p.display_name};
  }
  function renderPreview(){
    const p=previewPost(),out=$('preview');out.dataset.device=device;
    $('funding-preview').hidden=p?.category!=='시민펀딩 모집';
    document.querySelectorAll('[data-funding-preview]').forEach(b=>
      b.setAttribute('aria-pressed',String((b.dataset.fundingPreview==='member')===previewMember)));
    document.querySelectorAll('[data-preview],[data-device]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.preview===preview||b.dataset.device===device)));
    if(!p){out.replaceChildren(node('p','미리 볼 글을 선택해 주세요.'));return;}
    const cta=ui.ctaText(p);
    const card=ui.display(p,{detail:preview==='detail',images:images.reuseFrom(out),open:()=>{preview='detail';renderPreview();},
      cta:cta?button(cta,()=>{}):null});
    if(preview==='detail'&&p.apply_enabled)card.append(node('p',p.apply_has_fee?'회비 '+number.format(p.apply_fee_amount||0)+'원':'무료 신청','cp-callout'));
    out.replaceChildren(card);
  }
  async function loadList(){
    const key=epoch, id=++serial;
    message('게시글을 불러오는 중입니다.');
    try{
      const list=await bounded(rpc('admin_list_posts'));
      if(!Array.isArray(list))throw new Error('LIST');
      if(key!==epoch||id!==serial)return;
      posts=list;ready=true;
      renderList();renderPreview();message();return true;
    }catch{if(key===epoch&&id===serial){
      ready=false;posts=[];$('filter').replaceChildren();$('kpis').replaceChildren();renderPreview();
      message('게시글을 불러오지 못했습니다.',true);
      $('posts').replaceChildren(button('다시 시도',()=>void loadList()));
    }}
  }
  const hasRoster=p=>!!(p?.apply_enabled||p?.applied_count||p?.has_application_records);
  function rowButtons(p){
    const hold=()=>!busy&&!pending&&allowed();
    const use=(label,fn,cls)=>button(label,()=>{if(hold())fn();},cls);
    const out=node('div',null,'pa-options');
    out.append(use('수정',()=>void openEditor(p)));
    if(hasRoster(p))out.append(use('신청자',()=>{selected=p.id;switchTab('applications');}));
    const publish=use(p.is_published?'내리기':'게시',()=>void changePost(p,false));
    if(!p.is_published&&p.category==='시민펀딩 모집'&&!ctx.coops.find(c=>c.id===p.coop_id)?.funding_publish_ready){
      publish.disabled=true;out.append(node('span','모집 근거와 가입·참여 주소 등록 필요'));
    }
    out.append(publish);
    if(!p.has_application_history&&!p.applied_count)
      out.append(use('삭제',async()=>{
        const key=epoch,view=tab,reviewed=structuredClone(p);
        const question='‘'+reviewed.title+'’ 글을 삭제할까요?'+(dirty&&draft?.id===reviewed.id?' 저장하지 않은 수정 내용도 함께 사라집니다.':'');
        if(await confirmAction(question,()=>key===epoch&&view===tab&&hold()&&posts.includes(p)))await changePost(reviewed,true);
      },'pa-danger'));
    return out;
  }
  const inFilter=p=>filter==='all'||(p.coop_id??'shared')===filter;
  const selectedPost=()=>posts.find(p=>p.id===selected&&inFilter(p));
  function renderCounts(posts){
    const sums=key=>posts.reduce((acc,p)=>acc+(Number(p[key])||0),0);
    const kpis=[['게시 중',posts.filter(p=>p.status_label==='게시 중').length+'건'],['조합원 소식',posts.filter(p=>p.category==='조합원 소식').length+'건'],
      ['누적 조회 · 클릭',number.format(sums('view_count'))+'회 · '+number.format(sums('click_count'))+'클릭',
       '클릭률 '+(sums('view_count')?(100*sums('click_count')/sums('view_count')).toFixed(1):'0.0')+'%'],
      ['간편 신청',number.format(sums('applied_count'))+'명']];
    $('kpis').replaceChildren(...kpis.map(([label,value,help])=>{
      const box=node('section');box.append(node('span',label),node('strong',value));if(help)box.append(node('span',help));return box;
    }));
  }
  function renderList(){
    const list=posts.filter(inFilter);
    if(!list.some(p=>p.id===selected))selected=list[0]?.id??null;
    renderCounts(list);
    const controls=$('filter');controls.className='pa-options';controls.replaceChildren();
    if(ctx.platform)for(const [key,name] of [['all','전체'],['shared','공동 캠페인'],...ctx.coops.map(c=>[c.id,c.name])]){
      const b=button(name,()=>{
        if(!allowed()||busy||pending||tab!=='list'||filter===key)return;
        filter=key;renderList();renderPreview();
      });
      b.setAttribute('aria-pressed',String(filter===key));controls.append(b);
    }
    $('posts').replaceChildren(...list.map(p=>{
      const a=node('article',null,'pa-row');
      const choose=button(p.title,()=>{selected=p.id;renderPreview();});
      a.append(node('p',[p.status_label,p.category,p.display_name||'공동 캠페인',p.is_pinned?'상단 고정':''].filter(Boolean).join(' · ')),
        choose,node('p','조회 '+number.format(p.view_count)+' · 클릭 '+number.format(p.click_count)),rowButtons(p));
      return a;
    }));
    if(!list.length)$('posts').append(node('p','등록된 게시글이 없습니다.'));
  }
  function empty(){
    const coop=ctx.platform&&filter!=='all'?(filter==='shared'?null:filter):
      ctx.coops.find(c=>c.id===ctx.current_coop)?.id??ctx.coops[0]?.id??null;
    return {coop_id:coop,category:coop?'조합원 소식':'공동 캠페인',title:'',summary:'',starts_at:kst(),ends_at:null,
      body_blocks:[],cta_preset:'none',is_published:false,apply_enabled:false,apply_has_fee:false,apply_capacity:0};
  }
  async function openEditor(p){
    const scope=filter;
    if(!allowed()||busy||!await safeDiscard()||scope!==filter||(p&&(!posts.includes(p)||!inFilter(p))))return;
    draft=p?structuredClone(p):empty();dirty=false;imported=false;
    selected=p?.id??null;
    paintForm();checkpoint($('editor'));preview='detail';switchTab('write');
  }
  function edit(key,value){
    if(!draft)return;draft[key]=value;dirty=true;renderPreview();
  }
  function label(title,input,wide=false) {
    const l=node('label',null,'pa-field'+(wide?' pa-wide':''));l.append(node('span',title),input);return l;
  }
  function control(title,key,options={}){
    const {choices,type='text',max,wide,required=false,inputmode,repaint,source=draft}=options;
    const input=node(choices?'select':type==='textarea'?'textarea':'input');
    input.name=key;
    if(required)input.required=true;
    if(choices)for(const [k,description] of choices){const o=node('option',description);o.value=k??'';input.append(o);}
    else if(type!=='textarea')input.type=type==='money'?'text':type;
    if(max)input.maxLength=max;
    if(inputmode)input.inputMode=inputmode;
    if(type==='money'){
      input.dataset.numberGroup='won';input.inputMode='numeric';input.setAttribute('min','1');input.setAttribute('max','2147483647');input.setAttribute('step','1');
      input.value=window.ERPNumberInput?.format(source[key])??String(source[key]??'');
    }else input.value=source[key]??'';
    if(type==='number'){input.min='0';input.step='1';input.max='2147483647';}
    input.addEventListener(choices||type==='date'?'change':'input',()=>{
      const raw=type==='money'?window.ERPNumberInput.raw(input.value):input.value;
      const value=raw===''?null:type==='number'||type==='money'?Number(raw):raw;
      if(source===draft)edit(key,value);else{source[key]=value;dirty=true;renderPreview();}
      if(repaint)repaint(value,input);
    });
    return label(title,input,wide);
  }
  function toggle(labelText,key,repaint){
    const l=node('label'),v=node('input');v.type='checkbox';v.name=key;v.checked=draft[key]===true;
    v.addEventListener('change',()=>{edit(key,v.checked);repaint?.();});l.append(v,document.createTextNode(' '+labelText));return l;
  }
  function paintForm(){
    if(!draft)return;
    const partyChoices=ctx.platform?[...ctx.coops.map(c=>[c.id,c.name]),[null,'공동 캠페인']]:ctx.coops.map(c=>[c.id,c.name]);
    const party=control('게시 주체','coop_id',{choices:partyChoices,repaint:value=>{
      draft.cover_image_path=null;
      draft.body_blocks=draft.body_blocks.filter(b=>b.type!=='image');
      draft.cta_event_id=null;draft.cta_preset='none';
      if(!value)draft.category='공동 캠페인';
      else if(draft.category==='시민펀딩 모집'&&ctx.coops.find(c=>c.id===value)?.coop_legal_type!=='social')draft.category='조합원 소식';
      paintForm();renderPreview();
    }});
    party.querySelector('select').disabled=!ctx.platform||!!draft.id||!!draft.source_kind;
    const currentCoop=ctx.coops.find(c=>c.id===draft.coop_id), funding=draft.category==='시민펀딩 모집';
    if(funding){draft.cta_preset='funding';draft.apply_enabled=false;draft.funding_terms??={repayment_method:'bullet',payout_cycle:'annual'};}
    else if(draft.cta_preset==='funding'){draft.cta_preset='none';draft.funding_terms=null;}
    $('fields').replaceChildren(party,control('구분','category',{choices:(draft.coop_id?categories.concat('상품·서비스').filter(c=>c!=='시민펀딩 모집'||currentCoop?.coop_legal_type==='social'):['공동 캠페인']).map(c=>[c,c]),
      repaint:()=>{if(draft.category!=='조합원 소식'){draft.sub_tag=null;draft.member_intro_label=null;draft.member_contact_note=null;}
        if(draft.category==='시민펀딩 모집')draft.is_published=false;paintForm();$('fields').querySelector('[name=category]')?.focus();renderPreview();}}),
      control('제목','title',{max:200,wide:true,required:true}),control('요약','summary',{type:'textarea',max:2000,wide:true,required:true}),
      control('게시 시작일','starts_at',{type:'date'}),control('게시 종료일','ends_at',{type:'date'}));
    $('publish').replaceChildren(toggle('즉시 게시 (해제 시 비공개 임시저장)','is_published'));
    if(funding&&!currentCoop?.funding_publish_ready&&!draft.is_published){
      $('publish').querySelector('input').disabled=true;
      $('publish').append(node('span','모집 근거와 가입·참여 주소 등록 필요'));
    }
    if(ctx.platform)$('publish').append(toggle('상단 고정','is_pinned'));
    paintStory();paintTerms();paintCover();paintBlocks();paintApply();paintCta();
  }
  function paintTerms(){
    const out=$('funding-terms'), t=draft.funding_terms;
    out.replaceChildren();
    if(draft.category!=='시민펀딩 모집')return;
    const bounded=(title,key,min,max,step)=>{
      const ctl=control(title,key,{type:'number',required:true,source:t}), input=ctl.querySelector('input');
      input.min=String(min);input.max=String(max);input.step=String(step);return ctl;
    };
    const method=control('상환 방식','repayment_method',{choices:Object.entries(ui.fundingMethods),source:t,repaint:()=>{
      if(t.repayment_method!=='bullet'&&t.payout_cycle==='maturity')t.payout_cycle='annual';
      paintTerms();out.querySelector('[name=repayment_method]')?.focus();renderPreview();
    }});
    out.append(bounded('연 이율 (%)','annual_rate_pct',0,20,0.01),bounded('약정 기간 (년)','term_years',1,30,1),method,
      control('지급 주기','payout_cycle',{source:t,choices:Object.entries(ui.fundingCycles).filter(([key])=>key!=='maturity'||t.repayment_method==='bullet')}),
      control('참여 한도 안내 (선택)','limit_note',{source:t,max:180,wide:true}));
  }
  function paintStory(){
    $('story').replaceChildren();
    if(draft.category!=='조합원 소식')return;
    $('story').append(control('말머리','sub_tag',{choices:[['','선택'],...tags.map(t=>[t,t])]}),
      control('전하는/소개 조합원 (선택)','member_intro_label',{max:120}),
      control('공개 문의처·위치 (선택)','member_contact_note',{max:200,wide:true}));
  }
  // Bind each local file to the draft or image block, not a position or disposable input.
  const photos=new Map();
  function updatePhotos(){
    for(const [target,job] of photos){
      if(job.draft!==draft||draft.coop_id!==job.scope||target!==draft&&!draft.body_blocks.includes(target)){
        photos.delete(target);continue;
      }
      const area=job.area;
      area.replaceChildren(node('span',job.status));
      if(!job.loading)area.append(button('사진 다시 시도',()=>void uploadPhoto(job)));
      area.append(button('선택 취소',()=>{
        if(photos.get(target)!==job)return;
        photos.delete(target);area.replaceChildren();updatePhotos();
      }));
    }
    $('save').disabled=busy||!!pending||photos.size>0;
  }
  async function uploadPhoto(job){
    const {target,scope}=job;
    let path=job.path;
    const current=()=>job.epoch===epoch&&draft===job.draft&&scope===draft.coop_id&&photos.get(target)===job;
    if(!current()||job.loading||busy||pending)return;
    const received=()=>bounded(rpc('admin_photo_received',{p_scope:scope,p_path:path,p_bytes:job.prepared.size}));
    job.loading=true;job.status=job.sent?'저장한 사진을 확인하고 있습니다.':'사진을 올리고 있습니다.';updatePhotos();
    try{
      if(job.source&&!job.file){
        job.status='공지 사진을 가져오는 중입니다.';updatePhotos();
        const {data,error}=await bounded(api.storage.from('attachments').download(job.source));
        if(!current())return;
        if(error||!data?.size||data.size>5*1024*1024)throw Error('NOTICE_PHOTO');
        job.file=window.CoopPhotoInput.file(new File([data],job.source.split('/').pop(),{type:data.type}));
        if(!job.file||!/^image\/(jpeg|webp|png)$/.test(job.file.type))throw Error('NOTICE_FILE');
      }
      if(!job.prepared){
        const [prepared]=await Promise.all([
          bounded(window.CoopPhotoInput.clean(job.file)),
          script('/shared/file_retry_v2.js?v=cf-781c0715303c851f0133b07fc4e36732','sha384-I8yME3pufZoSIJKRBi23JKfDg8wogK8OPnucD2sIyOBtIKNOZrIzXCpQDRVBrAk6'),
          script('/shared/checked_upload.js?v=20261004-1','sha384-tJ3YiLPOSOzoJuLHE/aQaoCNgseXZ1x2XPEhGXlGiLZZ6zdDRWRrM6hbsho/gUcv')
        ]);
        if(!current())return;
        const slot=target===draft?'cover':draft.body_blocks.indexOf(target);
        const receipt=await window.CoopFileRetry.begin(api,['promo',ctx.current_coop,scope,draft.id||null,
          draft.source_ref_id||null,slot,job.source||null],prepared,current);
        if(!current())return;
        job.sent=receipt.resumed;
        path=job.path=path.replace(/[^/]+(?=\.[^.]+$)/,receipt.id);
        job.prepared=prepared;
      }
      let ok=job.sent?await received():false;
      if(!current()||typeof ok!=='boolean')throw new Error('LOOKUP');
      if(!ok){
        job.status='사진을 올리고 있습니다.';updatePhotos();

        window.CoopCheckedUploads.install(api);
        job.sent=true;
        try{
          const result=await bounded(api.storage.from('attachments').upload(path,job.prepared,{cacheControl:'0',upsert:false}));
          ok=!result?.error&&result?.data?.path===path;
        }catch{ok=false;}
        if(!current())return;
        if(!ok){
          job.status='사진 전송 결과를 확인하고 있습니다.';updatePhotos();
          ok=await received();
        }
      }
      if(!current())return;
      if(ok!==true)throw new Error('PHOTO');
      photos.delete(target);
      if(target===draft){edit('cover_image_path',path);paintCover();}
      else{target.path=path;dirty=true;paintBlocks();renderPreview();}
    }catch{
      if(current())job.status='사진 업로드를 확인하지 못했습니다. 선택한 사진은 유지됩니다.';
    }finally{
      job.loading=false;if(job.epoch===epoch)updatePhotos();
    }
  }
  function imageInput(labelText,target){
    const input=node('input'),wrap=node('div'),area=node('div',null,'pa-options');
    input.type='file';input.accept='image/jpeg,image/png,image/webp';area.setAttribute('role','status');
    const active=photos.get(target);
    if(active)active.area=area;
    input.addEventListener('change',()=>{
      const file=window.CoopPhotoInput.file(input.files?.[0]);input.value='';
      if(!file||!draft||busy||pending)return;
      const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[file.type];
      if(!ext||file.size>5*1024*1024||!file.size){message('5MB 이하 JPG·PNG·WebP 이미지를 선택해 주세요.',true);return;}
      const scope=draft.coop_id,path='coopco-promo/'+(scope||'shared')+'/'+crypto.randomUUID()+'.'+ext;
      const job={target,draft,file,path,scope,area,epoch};
      photos.set(target,job);dirty=true;void uploadPhoto(job);
    });
    wrap.append(label(labelText,input),area);return wrap;
  }
  function paintCover(){
    const out=$('cover');
    out.replaceChildren(imageInput('대표 이미지 선택',draft));
    if(draft.cover_image_path)out.append(button('대표 이미지 제거',()=>{
      photos.delete(draft);edit('cover_image_path',null);paintCover();
    }));
    updatePhotos();
  }
  function paintBlocks(){
    const list=draft.body_blocks;
    $('add-block').replaceChildren(...Object.entries(blockTypes).map(([type,title])=>{
      const b=button('＋ '+title,()=>{if(!busy){list.push({type});dirty=true;paintBlocks();preview='detail';renderPreview();}});
      b.disabled=list.length>=30||(type==='image'&&list.filter(x=>x.type==='image').length>=5);return b;
    }));
    $('blocks').replaceChildren(...list.map((b,i)=>{
      const section=node('section',null,'pa-block'),bar=node('div',null,'pa-tools'),actions=node('div',null,'pa-options');
      const move=change=>{if(busy)return;[list[i],list[i+change]]=[list[i+change],list[i]];dirty=true;paintBlocks();renderPreview();};
      const up=button('↑',()=>move(-1)),down=button('↓',()=>move(1));up.disabled=i===0;down.disabled=i===list.length-1;
      up.setAttribute('aria-label','위로 이동');down.setAttribute('aria-label','아래로 이동');
      actions.append(up,down,button('삭제',()=>{if(!busy){list.splice(i,1);dirty=true;paintBlocks();renderPreview();}},'pa-danger'));
      bar.append(node('strong',blockTypes[b.type]),actions);section.append(bar);
      if(b.type==='qa')section.append(control('질문','q',{source:b,max:3000}),control('답변','a',{source:b,type:'textarea',max:6000}));
      else if(b.type==='image') section.append(imageInput(b.path?'본문 이미지 변경':'본문 이미지 선택',b),
        control('사진 설명 (선택)','caption',{source:b,max:250}));
      else if(b.type!=='divider')section.append(control(b.type==='list'?'항목별 한 줄':'내용','text',{source:b,type:b.type==='heading'?'text':'textarea',max:6000}));
      return section;
    }));
    updatePhotos();
  }
  // The common amount validator keeps rejected-paste state on the field itself.
  // Repainting this draft must not silently restore an earlier, valid fee.
  const feeFields=new WeakMap();
  function paintApply(){
    $('apply-section').hidden=draft.category==='시민펀딩 모집';
    if($('apply-section').hidden){$('apply').replaceChildren();return;}
    const wrap=$('apply');wrap.replaceChildren(toggle('이 글에서 간편 신청 받기','apply_enabled',paintApply));
    if(!draft.apply_enabled)return;
    const grid=node('div',null,'pa-fields');
    grid.append(control('정원 (0=무제한)','apply_capacity',{type:'number'}),control('신청 마감일','apply_deadline',{type:'date'}),
      control('추가 질문 (선택)','apply_extra_question',{max:160,wide:true}));
    wrap.append(grid,toggle('참가비 · 회비 있음','apply_has_fee',paintApply));
    if(draft.apply_has_fee){
      let fee=feeFields.get(draft);
      if(!fee){
        fee=node('div',null,'pa-fields');
        fee.append(control('금액 (원)','apply_fee_amount',{type:'money',required:true,max:14}),control('입금 계좌·안내','apply_fee_guide',{max:300}));
        feeFields.set(draft,fee);
      }
      wrap.append(fee);
      window.ERPNumberInput?.refresh(wrap);
    }
  }
  let eventLoaded=false;
  async function loadEvents(){
    if(eventLoaded||eventRead)return;
    const job=eventRead={},key=epoch;
    const current=()=>key===epoch&&eventRead===job&&allowed();
    try{
      const next=await bounded(rpc('admin_context',{p_include_events:true}));
      if(!current())return;
      if(!next?.allowed||ctx.current_coop!==next.current_coop||next.platform!==ctx.platform||
        !Array.isArray(next.coops)||next.coops.length!==ctx.coops.length||
        !ctx.coops.every(c=>next.coops.some(n=>n.id===c.id))){
        reset();gate.textContent='업무 권한을 다시 확인해 주세요.';return;
      }
      ctx=next;eventLoaded=true;
      if(draft?.cta_preset==='event')paintCta();
    }catch{
      if(current()&&draft?.cta_preset==='event'){
        const note=node('p','연결 가능한 교육·행사를 불러오지 못했습니다.');
        note.append(button('다시 시도',()=>{note.remove();void loadEvents();}));$('cta').append(note);
      }
    }finally{if(eventRead===job)eventRead=null;}
  }
  function paintCta(){
    const wrap=$('cta');
    if(draft.category==='시민펀딩 모집'){
      wrap.replaceChildren(node('p','승인 조합원은 펀딩 참여로, 미가입자는 조합원 가입 안내로 연결합니다.'));return;
    }
    wrap.replaceChildren(control('바로가기 종류','cta_preset',{choices:presets.filter(([k])=>draft.coop_id||['none','external'].includes(k)),
      repaint:()=>{draft.cta_label=null;draft.cta_event_id=null;draft.target_url=null;paintCta();renderPreview();}}));
    if(draft.cta_preset==='none')return;
    wrap.append(control('버튼 문구 (선택)','cta_label',{max:60}));
    if(draft.cta_preset==='external')wrap.append(control('외부 https:// 링크','target_url',{type:'url',required:true,wide:true}));
    if(draft.cta_preset==='event'){
      const entries=ctx.coops.find(c=>c.id===draft.coop_id)?.events||[];
      const choices=[['','선택'],...entries.map(e=>[e.id,e.title])];
      if(draft.cta_event_id&&!entries.some(e=>e.id===draft.cta_event_id))choices.push([draft.cta_event_id,'기존 교육·행사']);
      wrap.append(control('공개 교육·행사','cta_event_id',{choices,wide:true,required:true}));
      if(!eventLoaded)void loadEvents();
    }
  }
  function payload(p,overrides={}){
    const v={};
    for(const k of fields)if(Object.hasOwn(p,k)&&(k!=='is_pinned'||ctx.platform))v[k]=p[k];
    if(p.id){v.id=p.id;v.expected_updated_at=p.updated_at;}
    return {...v,...overrides};
  }
  const mediaKeys=p=>new Set([p?.cover_image_path,...(p?.body_blocks||[]).filter(b=>b.type==='image').map(b=>b.path)].filter(Boolean));
  async function releaseRemoved(prior,next,key){
    const keep=mediaKeys(next),removed=[...mediaKeys(prior)].filter(path=>!keep.has(path));
    const current=()=>key===epoch&&allowed()&&!document.hidden&&!window.frameElement?.hidden;
    if(!removed.length||!current())return;
    const yes=await window.CoopDialog.confirm('이전 사진 '+removed.length+'장을 저장소에서도 삭제할까요?\n다른 곳에서 사용하는 사진은 보관합니다.',{title:'이전 사진 정리',cancelText:'보관',confirmText:'삭제'});
    if(!yes||!current())return;
    let kept=0;
    for(const path of removed){
      if(!current())return;
      if(!await images.retire(path).catch(()=>false))kept++;
    }
    if(kept&&current())await window.CoopDialog.alert('다른 곳에서 사용 중이거나 삭제를 확인하지 못한 사진이 '+kept+'장 있습니다.');
  }
  // Keep only the random operation id and target scope across a refresh, never post contents.
  const bounded=async promise=>{
    let timer;
    try{return await Promise.race([promise,new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(new Error('PROMO_TIMEOUT')),10000);
    })]);}finally{clearTimeout(timer);}
  };
  async function recoverySlot(actor,coop){
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([actor,coop])));
    return 'promo:pending:'+Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  }
  function getPending(){
    try{
      const entry=JSON.parse(sessionStorage.getItem(slot));
      const valid=x=>typeof x==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(x);
      if(entry&&valid(entry.request)&&(entry.scope===null||valid(entry.scope)))
        return {request:entry.request,scope:entry.scope,...(entry.kind==='fee'&&valid(entry.post)||entry.kind==='funding'&&entry.post===null?{kind:entry.kind,post:entry.post}:{})};
    }catch{}
    return null;
  }
  function postLock(value){
    busy=value;
    $('editor').inert=value||!!pending;
    updatePhotos();
    $('check').hidden=!pending||value;
  }
  function finishRequest(){
    pending=null;
    try{sessionStorage.removeItem(slot);}catch{}
  }
  const sendPost=args=>bounded(rpc('admin_reviewed_post',args));
  function showCheck(text){
    message(text,true);
    $('check').hidden=false;
  }
  async function checkRequest(){
    if(!pending||!allowed()||busy)return;
    if(pending.kind)return operation();
    const key=epoch;
    postLock(true);
    try{await reconcile(key);}
    finally{if(epoch===key)postLock(false);}
  }
  $('check').addEventListener('click',checkRequest);
  async function reconcile(key){
    const job=pending;
    message('이전 요청의 처리 결과를 확인하고 있습니다.');
    let answer;
    try{answer=await sendPost({p_request_id:job.request,p_coop_id:job.scope,p_action:'check'});}
    catch(e){
      if(epoch===key&&pending===job){
        if(e?.code==='42501'){reset();gate.textContent='업무 권한을 다시 확인해 주세요.';return;}
        showCheck('처리 결과를 확인하지 못했습니다. 다시 전송하지 말고 결과를 확인해 주세요.');
      }
      return;
    }
    if(epoch===key&&pending===job)await settle(answer,key,job);
  }
  async function settle(answer,key,job){
    const state=answer?.state;
    if(!['saved','deleted','changed','not_received'].includes(state)
       || (['saved','deleted'].includes(state)&&!answer.id)){
      showCheck('아직 처리 결과가 확인되지 않았습니다. 잠시 후 결과를 확인해 주세요.');return;
    }
    finishRequest();
    if(state==='not_received'){
      if(!ready)await loadList();
      if(key!==epoch)return;
      message('이전 요청이 접수되지 않았습니다. 내용을 확인하고 다시 시도해 주세요.',true);
      return;
    }
    const changed=state==='changed';
    if(!changed){
      if(state==='saved')for(const path of mediaKeys(job.value)){
        window.CoopFileRetry?.finish(path.split('/').pop().split('.')[0]);
      }
      if(job.prior&&answer.id===job.prior.id){
        await releaseRemoved(job.prior,state==='deleted'?null:job.value,key);
        if(epoch!==key)return;
      }
      if(job.mode==='editor'&&draft===job.editor){
        if(ctx.platform&&state==='saved'&&!inFilter(job.value))filter=job.value.coop_id??'shared';
        selected=answer.id;dirty=false;draft=null;imported=false;switchTab('list');checkpoint($('editor'));
      }else if(draft?.id===answer.id&&(state==='deleted'||!dirty)){
        draft=null;dirty=false;imported=false;photos.clear();checkpoint($('editor'));
      }
      if(state==='saved'&&!dirty)selected=answer.id;
      checkpoint($('list-view'));
    }
    const loaded=await loadList();
    if(epoch!==key)return;
    const status=changed?'다른 화면에서 글이 변경되어 반영하지 않았습니다.':
      state==='deleted'?'삭제했습니다.':job.mode==='quick'?'임시저장으로 담았습니다.':'저장했습니다.';
    if(!loaded){
      message(status+' 게시글 목록을 다시 불러와 주세요.',true);return;
    }
    if(changed){
      const latest=posts.find(p=>inFilter(p)&&(p.id===job.value?.id||sameSource(p,job.value)));
      message(status+(draft&&dirty?' 작성 중인 내용은 남겨 두었습니다.':'')+
        (latest?' 최신 글을 확인해 주세요.':' 목록을 다시 확인해 주세요.'),true);
      if(latest){
        selected=latest.id;
        if(tab==='write')$('status').append(button('최신 글 보기',()=>{switchTab('list');preview='detail';renderPreview();}));
        else renderPreview();
      }
    }else message(status);
  }
  async function writePost(mode,value,prior=null){
    if(!allowed()||busy||pending)return;
    const key=epoch, job={request:crypto.randomUUID(),scope:value.coop_id??null,mode,
      prior,value:structuredClone(value),editor:draft};
    try{sessionStorage.setItem(slot,JSON.stringify({request:job.request,scope:job.scope}));}
    catch{message('브라우저에서 요청 번호를 보관할 수 없어 전송하지 않았습니다.',true);return;}
    pending=job;postLock(true);
    const remove=mode==='delete';
    message(remove?'삭제하는 중입니다.':'저장하는 중입니다.');
    try{
      let answer;
      try{
        answer=await sendPost({p_action:remove?'delete':mode==='quick'||mode==='editor'&&imported?'import':'save',
          p_request_id:job.request,p_coop_id:job.scope,p_post_id:value.id??null,
          p_expected_at:value.updated_at??null,p_payload:remove?{}:payload(job.value)});
      }catch(error){
        if(key!==epoch)return;
        // Only explicit server rejections are definitive. Network errors (including
        // errors returned by the SDK as objects) need the same receipt lookup as a timeout.
        if(/^(?:22...|23...|42501|40001|P0001)$/.test(error?.code||'')){
          finishRequest();message(details(error),true);return;
        }
      }
      if(key!==epoch||pending!==job)return;
      if(!answer||answer.state==='processing'||(answer.state==='saved'||answer.state==='deleted')&&!answer.id)
        await reconcile(key);
      else await settle(answer,key,job);
    }finally{if(key===epoch)postLock(false);}
  }
  function changePost(p,remove){
    return writePost(remove?'delete':'toggle',remove?p:{...p,is_published:!p.is_published},p);
  }
  $('new').addEventListener('click',()=>openEditor());
  const fundDialog=$('funding-approval'),fundForm=$('funding-approval-form'),fundInfo=$('funding-approval-status');
  let fundVersion=null,fundTurn=0;
  function fundButtons(locked){
    for(const b of fundForm.querySelectorAll('button[type=submit]'))b.disabled=locked;
  }
  function lockFundFields(locked){
    for(const field of fundForm.querySelectorAll('input,select,textarea'))field.disabled=locked;
    fundButtons(locked||!fundVersion);
  }
  async function readFundVersion(){
    const key=epoch,turn=++fundTurn,coop=fundForm.elements.coop_id.value;
    const current=()=>key===epoch&&turn===fundTurn&&fundDialog.open&&coop===fundForm.elements.coop_id.value;
    fundVersion=null;fundButtons(true);
    fundInfo.textContent='게시 설정을 확인하는 중입니다.';
    try{
      const v=await bounded(rpc('admin_funding_stamp',{p_scope:coop}));
      if(!current())return;
      if(!v?.revision)throw new Error('STAMP');
      fundVersion={coop,revision:v.revision};
      fundInfo.textContent=v.enabled?'현재 게시 승인 상태입니다.':'현재 게시 잠금 상태입니다.';
      fundButtons(false);
    }catch{
      if(current())fundInfo.replaceChildren(node('span','게시 설정을 확인하지 못했습니다. '),button('다시 시도',readFundVersion));
    }
  }
  $('funding-config').addEventListener('click',()=>{
    if(!ctx?.platform||busy||pending)return;
    fundForm.reset();
    fundForm.elements.coop_id.replaceChildren(...ctx.coops.filter(c=>c.coop_legal_type==='social').map(c=>{
      const item=node('option',c.name);item.value=c.id;return item;
    }));
    fundDialog.showModal();void readFundVersion();
  });
  fundForm.elements.coop_id.addEventListener('change',()=>{
    for(const key of ['basis_note','member_join_url','funding_apply_url'])fundForm.elements[key].value='';
    void readFundVersion();
  });
  fundForm.addEventListener('submit',e=>{
    e.preventDefault();
    const f=fundForm.elements;
    if(!ctx?.platform||busy||pending||!fundDialog.open||!e.submitter||e.submitter.disabled
      ||fundVersion?.coop!==f.coop_id.value)return;
    const enabled=e.submitter.value==='enable';
    if(enabled&&!fundForm.reportValidity())return;
    void operation('funding',fundVersion.coop,null,{revision:fundVersion.revision,enabled,
      ...(enabled?{basis_note:f.basis_note.value,member_join_url:f.member_join_url.value,funding_apply_url:f.funding_apply_url.value}:{})});
  });
  function opInfo(text,error=false){
    message(text,error);
    if(fundDialog.open)fundInfo.textContent=text;
  }
  async function operation(kind,scope,post,data){
    if(!allowed()||busy)return;
    if(kind){
      if(pending)return;
      const job={request:crypto.randomUUID(),kind,scope,post};
      try{sessionStorage.setItem(slot,JSON.stringify(job));}
      catch{opInfo('요청 번호를 보관할 수 없어 전송하지 않았습니다.',true);return;}
      pending=job;
    }
    const key=epoch,job=pending,fee=job.kind==='fee';
    const current=()=>key===epoch&&pending===job;
    const send=value=>bounded(rpc('admin_review_operation',{
      p_request_id:job.request,p_scope:job.scope,p_post_id:job.post,p_kind:job.kind,p_data:value}));
    postLock(true);fundForm.inert=true;
    if(fee){
      ++appEpoch;appRead=null;apps=[];$('export').hidden=true;
      $('apps').replaceChildren(node('p','납부 결과를 확인하는 중입니다.'));
    }
    try{
      let answer,rejected;
      if(data){
        opInfo('처리 중입니다.');
        try{answer=await send(data);}
        catch(error){
          if(/^(?:22...|23...|42501|40001|P0001)$/.test(error?.code||''))rejected=error;
        }
      }
      if(!current())return;
      const known=()=>['saved','changed','not_received'].includes(answer?.state);
      if(!known()&&!rejected){
        opInfo('기존 요청의 처리 결과를 확인하고 있습니다.');
        try{answer=await send(null);}
        catch(error){
          if(current()&&error?.code==='42501'){
            reset();gate.textContent='업무 권한을 다시 확인해 주세요.';return;
          }
        }
      }
      if(!current())return;
      if(!known()&&!rejected){
        opInfo('처리 결과를 확인하지 못했습니다. 다시 보내지 말고 결과부터 확인해 주세요.',true);
        if(fundDialog.open)fundInfo.append(button('처리 결과 확인',checkRequest));
        return;
      }
      finishRequest();
      const changed=answer?.state==='changed',saved=answer?.state==='saved';
      const status=rejected?details(rejected):changed?
        (fee?'납부 상태가 변경됐습니다. 최신 명부를 확인해 주세요.':'다른 창에서 설정이 변경되어 반영하지 않았습니다. 창을 닫고 최신 상태를 확인해 주세요.'):
        saved?(fee?'납부 처리가 반영됐습니다.':'게시 설정이 반영됐습니다.'):'요청이 접수되지 않았습니다. 다시 시도해 주세요.';
      if(!ready)await loadList();
      if(epoch!==key)return;
      if(fee){
        const post=posts.find(p=>p.id===job.post&&p.coop_id===job.scope);
        if(post){
          selected=post.id;
          if(tab!=='applications')switchTab('applications');
          else await loadApplications();
          if(epoch!==key)return;
          if(saved)checkpoint($('apps'));
        }
      }else if(saved||changed){
        fundVersion=null;fundButtons(true);
        if(saved){fundDialog.close();fundForm.reset();checkpoint(fundForm);}
        try{
          const next=await bounded(rpc('admin_context'));
          if(epoch!==key)return;
          if(!next?.platform||!next.allowed||next.current_coop!==ctx.current_coop){
            reset();gate.textContent='업무 권한을 다시 확인해 주세요.';return;
          }
          ctx=next;eventLoaded=false;eventRead=null;
          if(ready)renderList();
        }catch{
          if(epoch===key){
            for(const c of ctx.coops)if(c.id===job.scope)c.funding_publish_ready=false;
            if(ready)renderList();
            opInfo(status+' 게시 가능 상태를 다시 확인해 주세요.',true);
          }
          return;
        }
      }
      opInfo(status,!saved);
    }finally{
      if(key===epoch){postLock(false);fundForm.inert=false;if(!fee)lockFundFields(!!pending);}
    }
  }
  $('cancel').addEventListener('click',async()=>{if(!busy&&await safeDiscard()){photos.clear();draft=null;dirty=false;switchTab('list');checkpoint($('editor'));}});
  $('editor').addEventListener('submit',async e=>{
    e.preventDefault();
    if(!draft||busy||pending||!allowed()||photos.size)return;
    const fee=$('editor').elements.apply_fee_amount;
    if(fee){const raw=window.ERPNumberInput?.raw(fee.value);if(!/^\d+$/.test(raw??'')||Number(raw)<=0||Number(raw)>2147483647){
      message('회비는 1원 이상 숫자로 입력해 주세요.',true);fee.focus();return;}draft.apply_fee_amount=Number(raw);}
    if(draft.body_blocks.some(b=>b.type==='image'&&!b.path)){message('본문 이미지를 선택하거나 빈 이미지 블록을 삭제해 주세요.',true);return;}
    await writePost('editor',draft,posts.find(p=>p.id===draft.id));
  });
  const sameSource=(a,b)=>!!b?.source_kind&&a.coop_id===b.coop_id&&a.source_kind===b.source_kind&&
    String(a.source_ref_id)===String(b.source_ref_id);
  const importKinds=[['coop_notice','조합 기존 공지'],['coop_board','조합 게시판'],['external_news','단체 소식 RSS']];
  async function importList(kind){
    const key=epoch, turn=++importEpoch,out=$('import-items');
    out.replaceChildren(node('p','불러오는 중입니다.'));
    try{
      if(!ready&&!await loadList())throw new Error('LIST');
      if(key!==epoch||turn!==importEpoch||!$('import-dialog').open)return;
      const options=await bounded(rpc('admin_list_import_sources',{p_kind:kind}));
      if(key!==epoch||turn!==importEpoch||!$('import-dialog').open)return;
      // The source list may be newer than the dashboard. Refresh only on an actual mismatch.
      const stale=item=>{
        if(!Object.hasOwn(item,'linked_id'))return false;
        const p=posts.find(post=>sameSource(post,item));
        return (p?.id??null)!==item.linked_id||(p?.updated_at??null)!==item.linked_revision;
      };
      if(options.some(stale)){
        if(!await loadList()||options.some(stale))throw new Error('IMPORT_CHANGED');
        if(key!==epoch||turn!==importEpoch||!$('import-dialog').open)return;
      }
      out.replaceChildren(...options.map(item=>{
        const a=node('article',null,'pa-row'),bar=node('div',null,'pa-options');
        const cleanUrl=ui.safeHttps(item.target_url);
        const value={...empty(),coop_id:item.coop_id,category:item.coop_id?'기타':'공동 캠페인',
          source_kind:item.source_kind,source_ref_id:item.source_ref_id,title:item.title,summary:item.summary||item.title,
          body_blocks:[{type:'paragraph',text:item.body||''}],cta_preset:cleanUrl?'external':'none',
          target_url:cleanUrl?.href??null,is_published:false};
        const choices=[],pick=node('div',null,'pa-options');
        if(item.source_kind==='coop_notice'&&item.coop_id)for(const photo of item.images||[]){
          const path=String(photo.ref||'').slice('attachments/'.length);
          if(!photo.ref?.startsWith('attachments/notices/'+item.coop_id+'/')||
             !/^notices\/[a-f0-9-]{36}\/[a-f0-9-]{36}\.(jpe?g|png|webp)$/i.test(path))continue;
          const input=node('input');input.type='checkbox';
          choices.push({input,path});
          const caption=node('label');caption.append(input,document.createTextNode(' '+photo.label));pick.append(caption);
        }
        const existing=posts.find(p=>sameSource(p,value));
        const warning=node('span');warning.setAttribute('role','alert');bar.append(warning);
        let reading=false;
        const open=async refresh=>{
          if(reading)return;
          const picked=choices.filter(c=>c.input.checked);
          const kept=existing?.body_blocks?.filter(b=>b.type==='image').length||0;
          if(picked.length+kept>5||(!refresh&&existing&&existing.body_blocks.length+picked.length>30)){
            warning.textContent='본문 사진은 5장, 본문 항목은 30개까지입니다.';return;
          }
          reading=true;
          try{
            if(picked.length){
              warning.textContent='사진 확인 중…';
              const ok=await bounded(rpc('admin_check_images',{p_scope:item.coop_id,p_notice:item.source_ref_id,
                p_refs:picked.map(c=>({ref:'attachments/'+c.path}))}));
              if(ok!==true)throw Error('NOTICE_CHANGED');
              warning.textContent='';
            }
            if(key!==epoch||turn!==importEpoch||!$('import-dialog').open||!await safeDiscard()||key!==epoch||turn!==importEpoch||!$('import-dialog').open)return;
          }catch{warning.textContent='공개 공지와 첨부 사진을 다시 확인해 주세요.';return;}
          finally{reading=false;}
          if(existing&&!posts.includes(existing)){
            void importList(kind);return;
          }
          if(existing){
            draft=structuredClone(existing);selected=existing.id;
            if(refresh){
              const images=draft.body_blocks.filter(b=>b.type==='image');
              draft.title=value.title;draft.summary=value.summary;
              draft.body_blocks=value.body_blocks.concat(images);
            }
          }else{draft=value;selected=null;}
          const jobs=[];
          for(const {path:source} of picked){
            const target={type:'image',path:'',caption:''};
            const scope=draft.coop_id,ext=source.split('.').pop().toLowerCase().replace('jpeg','jpg');
            const job={target,source,draft,scope,epoch,area:node('div'),path:'coopco-promo/'+scope+'/'+crypto.randomUUID()+'.'+ext};
            draft.body_blocks.push(target);photos.set(target,job);jobs.push(job);
          }
          imported=true;dirty=true;paintForm();$('import-dialog').close();renderPreview();
          // The same prepare, checked upload and retry path as a local photo.
          for(const job of jobs)void uploadPhoto(job);
          if(existing)message(existing.is_published?'게시 중인 글입니다. 저장하면 공개 내용도 바뀝니다.':'기존 임시저장 글을 수정합니다.');
        };
        if(existing){
          bar.append(node('strong',existing.is_published?'이미 게시한 글':'기존 임시저장 글'),
            button('기존 글 수정',()=>void open(false)),button('제목·요약·본문 다시 불러오기',()=>void open(true)));
        }else{
          bar.append(button('초안으로 불러오기',()=>void open(false)));
          if(kind==='external_news')bar.append(button('임시저장으로 담기',()=>{
            if(busy||key!==epoch||turn!==importEpoch||!$('import-dialog').open)return;
            $('import-dialog').close();void writePost('quick',value);
          }));
        }
        a.append(node('h3',item.title),node('p',item.summary));
        if(choices.length)a.append(node('strong','본문에 추가할 사진'),pick);
        a.append(bar);return a;
      }));
      if(!options.length)out.append(node('p','불러올 게시물이 없습니다.'));
    }catch{if(key===epoch&&turn===importEpoch)out.replaceChildren(node('p','게시물을 불러오지 못했습니다.'),button('다시 시도',()=>void importList(kind)));}
  }
  $('import').addEventListener('click',()=>{
    $('import-kinds').replaceChildren(...importKinds.filter(([k])=>ctx.platform||k!=='external_news')
      .map(([k,name])=>button(name,()=>void importList(k))));
    $('import-dialog').showModal();void importList('coop_notice');
  });
  $('import-dialog').addEventListener('close',()=>{importEpoch++;$('import-items').replaceChildren();});
  const columns=['신청자','소속 조합','연락처','추가 응답','회비 납부 상태','신청 시각','상태'];
  const feeStatus=a=>a.fee_paid===null?'무료':a.fee_paid?'납부 확인':'납부 대기';
  const rowValues=a=>[a.applicant_name,a.applicant_coop_name,a.applicant_phone??'',a.extra_answer??'',feeStatus(a),
    a.created_at?new Date(a.created_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'',a.status==='applied'?'신청':'취소'];
  function loadApplications(){
    if(appRead&&appRead.id===selected&&appRead.epoch===epoch)return appRead.promise;
    const job=appRead={id:selected,epoch};
    return job.promise=readApplications().finally(()=>{if(appRead===job)appRead=null;});
  }
  async function readApplications(){
    const key=epoch,turn=++appEpoch,id=selected,out=$('apps');
    apps=[];$('export').hidden=true;
    const post=selectedPost();
    $('app-title').textContent=post?.title||'신청자 명부';
    if(!ready||!hasRoster(post)){
      out.replaceChildren(node('p',!ready?'게시글 목록을 먼저 확인해 주세요.':'게시글 목록에서 신청을 받는 글을 선택해 주세요.'));
      return;
    }
    out.replaceChildren(node('p','신청자 명부를 불러오는 중입니다.'));
    const current=()=>epoch===key&&tab==='applications'&&appEpoch===turn&&selected===id;
    try{
      const result=await bounded(rpc('admin_list_applications',{p_post_id:id}));if(!current())return;
      if(!Array.isArray(result))throw new Error('LIST');
      apps=result;
      // Keep the summary and deletion controls consistent with this read.
      const count=apps.filter(a=>a.status==='applied').length;
      if(post.applied_count!==count||post.has_application_records!==!!apps.length||
        (apps.length&&!post.has_application_history)){
        post.applied_count=count;post.has_application_records=!!apps.length;
        if(apps.length)post.has_application_history=true;
        renderList();
      }
      if(!apps.length){out.replaceChildren(node('p','신청자가 없습니다.'));return;}
      const table=node('table'),head=node('thead'),body=node('tbody'),th=node('tr');
      th.append(...columns.map(c=>node('th',c)));head.append(th);
      for(const a of apps){
        const r=node('tr');r.append(...rowValues(a).map(v=>node('td',v)));
        if((a.status==='applied'&&a.fee_paid!==null)||(a.status==='cancelled'&&a.fee_paid===true))r.children[4].replaceChildren(button(feeStatus(a),async e=>{
          const trigger=e.currentTarget;
          trigger.disabled=true;
          try{
            const actionable=()=>current()&&allowed()&&!busy&&!pending&&trigger.isConnected;
            if(a.fee_paid&&!await confirmAction('납부 확인을 해제할까요?',actionable))return;
            if(!actionable())return;
            const post=posts.find(p=>p.id===id);
            if(!post)return;
            await operation('fee',post.coop_id,id,{id:a.id,expected_at:a.updated_at,status:a.status,
              expected_paid:a.fee_paid,paid:!a.fee_paid});
          }
          catch(error){if(current())message(details(error),true);}
          finally{if(current()&&trigger.isConnected)trigger.disabled=false;}
        }));
        if(a.fee_history?.length){
          const history=node('details'),summary=node('summary','납부 이력'),entries=node('ul');
          for(const item of a.fee_history){
            const amount=item.fee_amount==null?'':' · '+number.format(item.fee_amount)+'원';
            const when=new Date(item.changed_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
            entries.append(node('li',when+' · '+(item.paid?'납부 확인':'확인 해제')+amount));
          }
          history.append(summary,entries);r.children[4].append(history);
        }
        body.append(r);
      }
      table.append(head,body);out.replaceChildren(table);$('export').hidden=false;
    }catch{if(current())out.replaceChildren(node('p','신청자 명부를 불러오지 못했습니다.'),button('다시 시도',()=>void loadApplications()));}
  }
  $('export').addEventListener('click',async()=>{
    if(busy||pending||tab!=='applications'||!apps.length||$('export').disabled)return;
    const key=epoch,turn=appEpoch+1,id=selected;
    $('export').disabled=true;
    try{
      await Promise.all([loadApplications(),script('/erp/export_privacy_v1.js?v=cf-346e766ef893e9b59e07ae59ceaedc7a','sha384-8ytRYUZSOpUxwbOMPVdCzWT9ewOkocvBbeboHI87NQmS3Tp9MBAo8KtruO+xmUHI'),script('/shared/vendor/xlsx-0.20.3.full.min.js?v=0.20.3','sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT')]);
      if(key!==epoch||turn!==appEpoch||tab!=='applications'||selected!==id||!apps.length)return;
      const x=window.XLSX,book=x.utils.book_new(),sheet=x.utils.aoa_to_sheet([columns,...apps.map(a=>{
        const values=rowValues(a).map(v=>window.ErpExportPrivacy.clean(v));
        // Excel dates have no time zone. Store the same Korean wall time shown in the roster.
        const instant=Date.parse(a.created_at);
        values[5]=Number.isFinite(instant)?{t:'n',v:25569+(instant+9*3600000)/86400000,z:'yyyy-mm-dd hh:mm'}:null;
        return values;
      })],{cellDates:true,dateNF:'yyyy-mm-dd hh:mm'});
      sheet['!cols']=[14,24,18,28,17,27,10].map(wch=>({wch}));
      x.utils.book_append_sheet(book,sheet,'신청자 명부');x.writeFile(book,'신청자 명부.xlsx');
    }catch{if(key===epoch&&turn===appEpoch&&tab==='applications')message('신청자 명부를 내려받지 못했습니다.',true);}
    finally{if(key===epoch)$('export').disabled=false;}
  });
  void boot();
})();
