(() => {
  'use strict';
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
  let slot=null,pending=null,imported=false,ready=false;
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
      const s=node('script');s.src=src;s.integrity=integrity;s.crossOrigin='anonymous';s.onload=resolve;
      s.onerror=()=>{scripts.delete(src);s.remove();reject(new Error('asset'));};
      document.head.append(s);
    }));
    return scripts.get(src);
  }
  function reset() {
    ++epoch;++serial;++importEpoch;++appEpoch; owner=null;ctx=null;posts=[];apps=[];selected=null;
    slot=null;pending=null;imported=false;ready=false;$('check').hidden=true;message();
    draft=null;dirty=false;busy=false;tab='list';filter='all';eventLoaded=false;images.reset();
    $('editor').inert=false;$('save').disabled=false;
    $('work').hidden=true;gate.hidden=false;
    if($('import-dialog').open)$('import-dialog').close();
    if($('funding-approval').open)$('funding-approval').close();
    $('funding-approval-form').reset();$('funding-approval-form').inert=false;
    $('funding-config').hidden=true;
    for(const id of ['posts','apps','preview','fields','story','publish','cover','blocks','apply','cta','import-items','kpis'])$(id).replaceChildren();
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
      if(!result?.allowed){gate.textContent='이 업무에 접근할 권한이 없습니다.';return;}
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
          ctx=next;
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
    tab=next;message();
    $('list-view').hidden=next!=='list';$('editor').hidden=next!=='write';$('applications-view').hidden=next!=='applications';
    document.querySelectorAll('[data-pa-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.paTab===next)));
    if(next==='applications')void loadApplications();
    renderPreview();
  }
  for(const b of document.querySelectorAll('[data-pa-tab]'))b.addEventListener('click',()=>{
    if(!allowed()||busy||pending)return;
    const next=b.dataset.paTab;
    if(next==='write'&&!draft)return void openEditor(posts.find(p=>p.id===selected));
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
    const p=tab==='write'?draft:posts.find(p=>p.id===selected);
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
    const card=ui.display(p,{detail:preview==='detail',images,open:()=>{preview='detail';renderPreview();},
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
      if(!posts.some(p=>p.id===selected))selected=posts[0]?.id;
      renderList();renderPreview();message();return true;
    }catch{if(key===epoch&&id===serial){
      ready=false;posts=[];$('filter').replaceChildren();$('kpis').replaceChildren();renderPreview();
      message('게시글을 불러오지 못했습니다.',true);
      $('posts').replaceChildren(button('다시 시도',()=>void loadList()));
    }}
  }
  function rowButtons(p){
    const hold=()=>!busy&&!pending&&allowed();
    const use=(label,fn,cls)=>button(label,()=>{if(hold())fn();},cls);
    const out=node('div',null,'pa-options');
    out.append(use('수정',()=>void openEditor(p)));
    if(p.apply_enabled||p.applied_count||p.has_application_records)out.append(use('신청자',()=>{selected=p.id;switchTab('applications');}));
    const publish=use(p.is_published?'내리기':'게시',()=>void changePost(p,false));
    if(!p.is_published&&p.category==='시민펀딩 모집'&&!ctx.coops.find(c=>c.id===p.coop_id)?.funding_publish_ready){
      publish.disabled=true;out.append(node('span','모집 근거와 가입·참여 주소 등록 필요'));
    }
    out.append(publish);
    if(!p.has_application_history&&!p.applied_count)
      out.append(use('삭제',async()=>{
        const key=epoch,view=tab,reviewed=structuredClone(p);
        if(await confirmAction('‘'+reviewed.title+'’ 글을 삭제할까요?',()=>key===epoch&&view===tab&&hold()&&posts.includes(p)))await changePost(reviewed,true);
      },'pa-danger'));
    return out;
  }
  function renderList(){
    const sums=key=>posts.reduce((acc,p)=>acc+(Number(p[key])||0),0);
    const kpis=[['게시 중',posts.filter(p=>p.status_label==='게시 중').length+'건'],['조합원 소식',posts.filter(p=>p.category==='조합원 소식').length+'건'],
      ['누적 조회 · 클릭',number.format(sums('view_count'))+'회 · '+number.format(sums('click_count'))+'클릭',
       '클릭률 '+(sums('view_count')?(100*sums('click_count')/sums('view_count')).toFixed(1):'0.0')+'%'],
      ['간편 신청',number.format(sums('applied_count'))+'명']];
    $('kpis').replaceChildren(...kpis.map(([label,value,help])=>{
      const box=node('section');box.append(node('span',label),node('strong',value));if(help)box.append(node('span',help));return box;
    }));
    const controls=$('filter');controls.className='pa-options';controls.replaceChildren();
    if(ctx.platform)for(const [key,name] of [['all','전체'],['shared','공동 캠페인'],...ctx.coops.map(c=>[c.id,c.name])]){
      const b=button(name,()=>{filter=key;renderList();});
      b.setAttribute('aria-pressed',String(filter===key));controls.append(b);
    }
    const list=posts.filter(p=>filter==='all'||(p.coop_id??'shared')===filter);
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
    const coop=ctx.coops.find(c=>c.id===ctx.current_coop)?.id??ctx.coops[0]?.id??null;
    return {coop_id:coop,category:coop?'조합원 소식':'공동 캠페인',title:'',summary:'',starts_at:kst(),ends_at:null,
      body_blocks:[],cta_preset:'none',is_published:false,apply_enabled:false,apply_has_fee:false,apply_capacity:0};
  }
  async function openEditor(p){
    if(!allowed()||busy||!await safeDiscard()||(p&&!posts.includes(p)))return;
    draft=p?structuredClone(p):empty();dirty=false;imported=false;
    if(p?.id)selected=p.id;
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
      input.dataset.numberGroup='';input.inputMode='numeric';input.setAttribute('min','1');input.setAttribute('max','2147483647');input.setAttribute('step','1');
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
    $('fields').replaceChildren(party,control('구분','category',{choices:(draft.coop_id?categories.filter(c=>c!=='시민펀딩 모집'||currentCoop?.coop_legal_type==='social'):['공동 캠페인']).map(c=>[c,c]),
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
  function imageInput(labelText,onSuccess){
    const input=node('input');input.type='file';input.accept='image/jpeg,image/png,image/webp';
    input.addEventListener('change',async()=>{
      const file=input.files?.[0], key=epoch, job=draft;
      if(!file||!job||busy)return;
      const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[file.type];
      if(!ext||file.size>5*1024*1024||!file.size){message('5MB 이하 JPG·PNG·WebP 이미지를 선택해 주세요.',true);return;}
      busy=true;$('save').disabled=true;input.disabled=true;
      const scope=job.coop_id;
      try{
        await script('/shared/checked_upload.js?v=20261004-1','sha384-tJ3YiLPOSOzoJuLHE/aQaoCNgseXZ1x2XPEhGXlGiLZZ6zdDRWRrM6hbsho/gUcv');
        if(epoch!==key||draft!==job||scope!==job.coop_id)return;
        window.CoopCheckedUploads.install(api);
        const path='coopco-promo/'+(scope||'shared')+'/'+crypto.randomUUID()+'.'+ext;
        const {error}=await api.storage.from('attachments').upload(path,file,{cacheControl:'0'});
        if(error)throw error;
        if(epoch===key&&draft===job&&scope===job.coop_id){onSuccess(path);dirty=true;renderPreview();message();}
      }catch{if(epoch===key&&draft===job)message('이미지를 올리지 못했습니다. 크기와 형식을 확인해 주세요.',true);}
      finally{if(epoch===key){busy=false;$('save').disabled=false;input.disabled=false;input.value='';}}
    });
    return label(labelText,input);
  }
  function paintCover(){
    const out=$('cover');
    out.replaceChildren(imageInput('대표 이미지 선택',path=>{edit('cover_image_path',path);paintCover();}));
    if(draft.cover_image_path)out.append(button('대표 이미지 제거',()=>{edit('cover_image_path',null);paintCover();}));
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
      else if(b.type==='image') section.append(imageInput(b.path?'본문 이미지 변경':'본문 이미지 선택',path=>{b.path=path;paintBlocks();}),
        control('사진 설명 (선택)','caption',{source:b,max:250}));
      else if(b.type!=='divider')section.append(control(b.type==='list'?'항목별 한 줄':'내용','text',{source:b,type:b.type==='heading'?'text':'textarea',max:6000}));
      return section;
    }));
  }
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
      const fee=node('div',null,'pa-fields');
      fee.append(control('금액 (원)','apply_fee_amount',{type:'money',required:true,max:14}),control('입금 계좌·안내','apply_fee_guide',{max:300}));wrap.append(fee);
      window.ERPNumberInput?.refresh(wrap);
    }
  }
  let eventLoaded=false;
  async function loadEvents(){
    if(eventLoaded)return;
    const key=epoch;
    try{const next=await rpc('admin_context',{p_include_events:true});
      if(key===epoch&&next?.allowed){ctx=next;eventLoaded=true;if(draft?.cta_preset==='event')paintCta();}
    }catch{if(key===epoch)message('연결 가능한 교육·행사를 불러오지 못했습니다.',true);}
  }
  function paintCta(){
    const wrap=$('cta');
    if(draft.category==='시민펀딩 모집'){
      wrap.replaceChildren(node('p','승인 조합원은 펀딩 참여로, 미가입자는 조합원 가입 안내로 연결합니다.'));return;
    }
    wrap.replaceChildren(control('바로가기 종류','cta_preset',{choices:presets.filter(([k])=>draft.coop_id||['none','external'].includes(k)),
      repaint:()=>{draft.cta_label=null;draft.cta_event_id=null;draft.target_url=null;paintCta();}}));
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
  function releaseRemoved(prior,next){
    const keep=mediaKeys(next);
    for(const path of mediaKeys(prior))if(!keep.has(path))void images.retire(path).catch(()=>{});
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
        return {request:entry.request,scope:entry.scope};
    }catch{}
    return null;
  }
  function postLock(value){
    busy=value;
    $('editor').inert=value||!!pending;
    $('save').disabled=value||!!pending;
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
      if(job.prior)releaseRemoved(job.prior,state==='deleted'?null:job.value);
      if(job.mode==='editor'&&draft===job.editor){
        selected=answer.id;dirty=false;draft=null;imported=false;switchTab('list');checkpoint($('editor'));
      }else if(!dirty&&draft?.id===answer.id){draft=null;imported=false;}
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
      const latest=posts.find(p=>p.id===job.value?.id||sameSource(p,job.value));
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
  $('funding-config').addEventListener('click',()=>{
    if(!ctx?.platform||busy||pending)return;
    const form=$('funding-approval-form');form.reset();
    form.elements.coop_id.replaceChildren(...ctx.coops.filter(c=>c.coop_legal_type==='social').map(c=>{
      const item=node('option',c.name);item.value=c.id;return item;
    }));
    $('funding-approval-status').textContent='';$('funding-approval').showModal();
  });
  $('funding-approval-form').addEventListener('submit',async e=>{
    e.preventDefault();if(!ctx?.platform||busy||pending)return;
    const form=e.currentTarget, key=epoch, values=new FormData(form);
    const button=e.submitter, enable=button.value==='enable';
    if(enable&&!form.reportValidity())return;
    busy=true;form.inert=true;
    try{
      const {error}=await api.rpc('coop_funding_confirm_publication',{
        p_coop_id:values.get('coop_id'),p_basis_note:values.get('basis_note'),p_member_join_url:values.get('member_join_url'),
        p_funding_apply_url:values.get('funding_apply_url'),p_enabled:enable
      });
      if(error)throw error;
      const result=await rpc('admin_context');
      if(key!==epoch)return;
      ctx=result;$('funding-approval').close();form.reset();checkpoint(form);await loadList();
    }catch(e){if(key===epoch)$('funding-approval-status').textContent=details(e);}
    finally{if(key===epoch){form.inert=false;busy=false;}}
  });
  $('cancel').addEventListener('click',async()=>{if(!busy&&await safeDiscard()){draft=null;dirty=false;switchTab('list');checkpoint($('editor'));}});
  $('editor').addEventListener('submit',async e=>{
    e.preventDefault();
    if(!draft||busy||pending||!allowed())return;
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
        const existing=posts.find(p=>sameSource(p,value));
        const open=async refresh=>{
          if(!await safeDiscard()||key!==epoch||turn!==importEpoch||!$('import-dialog').open)return;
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
          }else draft=value;
          imported=true;dirty=true;paintForm();$('import-dialog').close();renderPreview();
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
        a.append(node('h3',item.title),node('p',item.summary),bar);return a;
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
  async function loadApplications(){
    const key=epoch,turn=++appEpoch,id=selected,out=$('apps');
    apps=[];$('export').hidden=true;
    $('app-title').textContent=posts.find(p=>p.id===id)?.title||'신청자 명부';
    out.replaceChildren(node('p',id?'신청자 명부를 불러오는 중입니다.':'게시글 목록에서 글을 선택해 주세요.'));
    if(!id)return;
    const current=()=>epoch===key&&tab==='applications'&&appEpoch===turn&&selected===id;
    try{
      const result=await rpc('admin_list_applications',{p_post_id:id});if(!current())return;
      apps=result;
      if(!apps.length){out.replaceChildren(node('p','신청자가 없습니다.'));return;}
      const table=node('table'),head=node('thead'),body=node('tbody'),th=node('tr');
      th.append(...columns.map(c=>node('th',c)));head.append(th);
      for(const a of apps){
        const r=node('tr');r.append(...rowValues(a).map(v=>node('td',v)));
        if((a.status==='applied'&&a.fee_paid!==null)||(a.status==='cancelled'&&a.fee_paid===true))r.children[4].replaceChildren(button(feeStatus(a),async e=>{
          const trigger=e.currentTarget;
          trigger.disabled=true;
          try{
            const actionable=()=>current()&&allowed()&&trigger.isConnected;
            if(a.fee_paid&&!await confirmAction('납부 확인을 해제할까요?',actionable))return;
            if(!actionable())return;
            await rpc('admin_set_fee_paid',{p_application_id:a.id,p_paid:!a.fee_paid});
            if(current()){checkpoint($('apps'));void loadApplications();}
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
    const key=epoch, turn=appEpoch,id=selected;
    try{
      await script('/shared/vendor/xlsx-0.20.3.full.min.js?v=0.20.3','sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT');
      if(key!==epoch||turn!==appEpoch||tab!=='applications'||selected!==id||!apps.length)return;
      const x=window.XLSX,book=x.utils.book_new(),sheet=x.utils.aoa_to_sheet([columns,...apps.map(a=>{
        const values=rowValues(a);values[5]=a.created_at?new Date(a.created_at):null;return values;
      })],{cellDates:true,dateNF:'yyyy-mm-dd hh:mm'});
      sheet['!cols']=[14,24,18,28,17,27,10].map(wch=>({wch}));
      x.utils.book_append_sheet(book,sheet,'신청자 명부');x.writeFile(book,'신청자 명부.xlsx');
    }catch{if(key===epoch)message('신청자 명부를 내려받지 못했습니다.',true);}
  });
  void boot();
})();
