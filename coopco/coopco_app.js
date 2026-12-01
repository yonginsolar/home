(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  if (!['coopco.kr','127.0.0.1','localhost'].includes(location.hostname)) {
    $('status').textContent = 'coopco.kr에서 열어 주세요.';
    return;
  }
  const api = globalThis.supabase.createClient(
    'https://ifdqlwxgqgsvnawmhlfc.supabase.co',
    'sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h',
    {auth:{storageKey:'coopco-member-auth-v1',flowType:'pkce',detectSessionInUrl:false},
      global:{headers:{'x-public-host':location.hostname}}}
  );
  const allowedOrigins = new Set(['https://www.yonginsolar.kr','https://hcrec.kr']);
  const number = new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2});
  const nowYear = Number(new Intl.DateTimeFormat('en',{timeZone:'Asia/Seoul',year:'numeric'}).format());
  let identity = null, sequence = 0, reportSequence = 0;
  let authSubscription = null;
  let rows = [], tab = 'schedule', requestedEmail = '', installPrompt = null;
  const el = (tag,text,cls) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const n = (value,unit='') => value == null ? '집계 전' : number.format(value)+unit;
  const total = (items,key) => {
    const values = items.map(x=>x[key]);
    return values.length && values.every(x=>typeof x==='number'&&Number.isFinite(x))
      ? values.reduce((a,b)=>a+b,0) : null;
  };
  function status(message='',error=false) {
    $('status').textContent=message;
    $('status').dataset.error=String(error);
  }
  function view(which) {
    for (const id of ['login','connections','dashboard']) $(id).hidden=which!==id;
    $('session-tools').hidden=!identity;
    $('app').setAttribute('aria-busy','false');
  }
  function clearPrivate() {
    sequence++; reportSequence++; rows=[];
    for (const id of ['details','report']) if ($(id).open) $(id).close();
    for (const id of ['metrics','urgent-list','coops','activity','details-title','details-content','report-content','partners-list','connection-list']) $(id).replaceChildren();
    $('partners').hidden=true;
    $('family').checked=false;
    $('organization').checked=false;
    setScopeBusy(false);
    $('scope-error').hidden=true;
    view('');
  }
  async function read(name,args) {
    const {data,error}=await api.rpc(name,args);
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  }
  function link(text,origin,path) {
    if (!allowedOrigins.has(origin)) return el('span',text);
    const a=el('a',text); a.href=origin+path; return a;
  }
  function docLink(coop,row,label=row.title) {
    return link(label,coop.portal_origin,'/minutes/minutes_view?minuteId='+encodeURIComponent(row.id));
  }
  function record(label,detail,tail) {
    const item=el('div',undefined,'record'); item.append(el('strong',label),el('p',detail));
    if (tail) item.append(tail);
    return item;
  }
  function listInto(node,items,empty) {
    node.replaceChildren(...(items.length ? items : [el('p',empty)]));
  }
  function mini(pairs) {
    const list=el('dl',undefined,'mini');
    for (const [label,value] of pairs) {
      const card=el('div'); card.append(el('dt',label),el('dd',value)); list.append(card);
    }
    return list;
  }
  function metric(title,value) {
    const card=el('div',undefined,'panel metric');
    card.append(el('h2',title),el('div',value,'value'));
    return card;
  }
  function financialSection(title,items) {
    const section=el('section',undefined,'financial-section');
    const list=el('div',undefined,'record-list');
    listInto(list,items,'표시할 내역이 없습니다.');
    section.append(el('h3',title),list);
    return section;
  }
  function financial(coops) {
    return [
      financialSection('출자 내역',coops.flatMap(coop=>(coop.capital_history||[]).map(r=>
        record('출자 '+n(r.amount,'원'),coop.display_name+' · '+(r.deposit_date||'일자 미기록'))))),
      financialSection('배당 내역',coops.flatMap(coop=>(coop.dividend_history||[]).map(r=>
        record('배당 '+n(r.net_amount,'원'),coop.display_name+' · '+(r.fiscal_year ? r.fiscal_year+'년 귀속' : '귀속연도 미기록')))))
    ];
  }
  function noticeRecord(coop,row) {
    const item=el('div',undefined,'record notice-record');
    item.append(el('strong',row.title,'notice-title'),el('p',coop.display_name,'notice-coop'),
      el('p',row.pending_signature?'서명 대기':'공지','notice-state'),docLink(coop,row,'문서 보기'));
    return item;
  }
  function showActivity() {
    if($('dashboard').hasAttribute('data-scope-updating')) return;
    const selected=$('coop-filter').value;
    const visible=rows.filter(x=>!selected||x.coop_id===selected);
    let items;
    if (tab==='schedule') {
      items=visible.flatMap(coop=>(coop.schedule||[]).map(row=>({coop,row})))
        .sort((a,b)=>a.row.event_date.localeCompare(b.row.event_date))
        .map(({coop,row})=>record(row.title,coop.display_name+' · '+row.category+' · '+row.event_date,docLink(coop,row,'공고 보기')));
    } else if (tab==='notices') {
      items=visible.flatMap(coop=>(coop.notices||[]).map(row=>noticeRecord(coop,row)));
    } else items=financial(visible);
    listInto($('activity'),items,'표시할 내역이 없습니다.');
  }
  function draw() {
    const count=new Set(rows.flatMap(coop=>[...(coop.schedule||[]),...(coop.notices||[]).filter(x=>x.pending_signature)]
      .map(row=>coop.coop_id+':'+row.id))).size;
    const shares=total(rows,'shares');
    $('metrics').replaceChildren(metric('총 출자금',n(total(rows,'capital_amount'),'원')+(shares==null?'':' · '+n(shares,'좌'))),
      metric('최근 배당',n(total(rows,'dividend_amount'),'원')),
      metric('활동포인트',n(total(rows,'points'),'P')),metric('일정·할 일',n(count,'건')));
    $('generation').textContent=n(total(rows,'estimated_kwh'),' kWh');
    const urgent=rows.flatMap(coop=>[
      ...(coop.notices||[]).filter(x=>x.pending_signature).map(row=>record(row.title,coop.display_name+' · 서명 대기',
        link('조합에서 서명 확인',coop.portal_origin,'/membermanage.html'))),
      ...(coop.schedule||[]).filter(x=>x.category==='총회').map(row=>record(row.title,row.event_date,docLink(coop,row,'소집 공고 보기')))
    ]);
    $('urgent').hidden=!urgent.length;
    $('urgent-list').replaceChildren(...urgent);
    $('coops').replaceChildren(...rows.map(coop=>{
      const card=el('article',undefined,'panel coop-card');
      const actions=el('div',undefined,'actions'), detail=el('button','요약 내역');
      detail.addEventListener('click',()=>{
        $('details-title').textContent=coop.display_name;
        listInto($('details-content'),financial([coop]),'표시할 내역이 없습니다.');
        $('details').showModal();
      });
      actions.append(detail,link('포털 열기',coop.portal_origin,'/membermanage.html'));
      card.append(el('p','실시간 연동','badge'),el('h3',coop.display_name),mini([
        ['출자금',n(coop.capital_amount,'원')+(coop.shares==null?'':' · '+n(coop.shares,'좌'))],
        ['최근 배당',n(coop.dividend_amount,'원')],['활동포인트',n(coop.points,'P')]
      ]),actions);
      return card;
    }));
    const filter=$('coop-filter'), selected=filter.value;
    filter.replaceChildren(new Option('전체',''),...rows.map(coop=>new Option(coop.display_name,coop.coop_id)));
    if (rows.some(x=>x.coop_id===selected)) filter.value=selected;
    showActivity();
  }
  function drawPartners(items) {
    $('partners').hidden=!items.length;
    $('partners-list').replaceChildren(...items.map(p=>{
      const card=el('article',undefined,'panel coop-card');
      card.append(el('p',p.region_label||'참여 협동조합','badge'),el('h3',p.display_name));
      if (p.short_summary) card.append(el('p',p.short_summary));
      if (p.min_share_note) card.append(el('p',p.min_share_note));
      if (p.join_url) {
        const origin=[...allowedOrigins].find(x=>p.join_url===x+'/signup.html');
        if(origin) card.append(link('가입 안내',origin,'/signup.html'));
      }
      return card;
    }));
  }
  function connections(items) {
    $('connection-list').replaceChildren(...items.map(c=>{
      const label=el('label'), input=el('input');
      input.type='checkbox'; input.name='coop'; input.value=c.coop_id; input.checked=c.consent_status==='active';
      label.append(input,document.createTextNode(' '+c.display_name)); return label;
    }));
    $('save-connections').disabled=!items.length;
    if (!items.length) $('connection-list').append(el('p','연결할 수 있는 승인 조합이 없습니다.'));
    view('connections');
  }
  function scopeArgs() {
    return {p_include_family:$('family').checked,p_include_organization:$('organization').checked};
  }
  function setScopeBusy(busy) {
    $('dashboard').toggleAttribute('data-scope-updating',busy);
    $('dashboard').setAttribute('aria-busy',String(busy));
    $('report-open').disabled=busy;
  }
  async function refreshScope() {
    if(!identity||$('dashboard').hidden) return;
    const seq=++sequence;
    $('scope-error').hidden=true;
    setScopeBusy(true);
    try {
      const data=await read('coopco_get_my_dashboard',scopeArgs());
      if(seq!==sequence) return;
      rows=data;
      if(!rows.length) {
        const items=await read('coopco_discover_my_coops');
        if(seq!==sequence) return;
        setScopeBusy(false);
        connections(items);
        return;
      }
      setScopeBusy(false);
      draw();
    } catch {
      if(seq!==sequence) return;
      $('scope-error').textContent='조회 범위를 변경하지 못했습니다. 다시 선택해 주세요.';
      $('scope-error').hidden=false;
      $('dashboard').setAttribute('aria-busy','false');
    }
  }
  async function load(manage=false, supplied=null) {
    const seq=++sequence;
    $('scope-error').hidden=true;
    $('app').setAttribute('aria-busy','true');
    status('불러오는 중입니다.');
    try {
      const [items, partners]=await Promise.all([supplied??read('coopco_discover_my_coops'),read('coopco_list_partner_coops')]);
      if (seq!==sequence) return;
      drawPartners(partners);
      if (manage||!items.some(x=>x.consent_status==='active')) {
        rows=[]; connections(items); status(); return;
      }
      const data=await read('coopco_get_my_dashboard',scopeArgs());
      if (seq!==sequence) return;
      rows=data;
      if (!rows.length) {
        const refreshed=await read('coopco_discover_my_coops');
        if(seq===sequence){ connections(refreshed); status(); }
        return;
      }
      setScopeBusy(false); draw(); view('dashboard'); status();
    } catch {
      if (seq===sequence) {
        clearPrivate(); status('통합 조회를 불러오지 못했습니다. 연결·수신 관리에서 다시 시도해 주세요.',true);
      }
    }
  }
  function acceptSession(session) {
    const id=session?.user?.id||null;
    if (id===identity && id) return;
    clearPrivate(); identity=id; requestedEmail='';
    $('email-form').reset(); $('code-form').reset(); $('code-form').hidden=true;
    if (id) void load();
    else { view('login'); status(); }
  }
  async function start() {
    const code=location.pathname==='/auth_callback'?new URL(location.href).searchParams.get('code'):null;
    if(location.pathname==='/auth_callback') history.replaceState(null,'','/');
    if (code) {
      const {data:existing}=await api.auth.getSession();
      if (!existing.session) {
        const {error}=await api.auth.exchangeCodeForSession(code);
        if(error) { view('login'); status('메일의 인증을 완료할 수 없습니다. 인증메일을 다시 받아 주세요.',true); return; }
      }
    }
    const {data,error}=await api.auth.getSession();
    if(error) throw error;
    acceptSession(data.session);
    authSubscription?.unsubscribe();
    authSubscription=api.auth.onAuthStateChange((event,session)=>{
      if (event!=='TOKEN_REFRESHED' || session?.user?.id!==identity) setTimeout(()=>acceptSession(session),0);
    }).data.subscription;
  }
  $('email-form').addEventListener('submit',async e=>{
    e.preventDefault(); requestedEmail=$('email').value.trim(); const button=e.submitter;
    button.disabled=true;
    try {
      const {error}=await api.auth.signInWithOtp({email:requestedEmail,options:{shouldCreateUser:false,emailRedirectTo:location.origin+'/auth_callback'}});
      if (error && error.code!=='otp_disabled' && error.code!=='user_not_found' && error.code!=='signup_disabled') throw error;
      $('code-form').hidden=false;
      status('가입한 이메일이면 인증메일이 도착합니다. 메일의 인증코드 또는 로그인 링크를 확인해 주세요.');
    } catch { status('인증메일을 보내지 못했습니다. 잠시 뒤 다시 시도해 주세요.',true); }
    finally { button.disabled=false; }
  });
  $('code-form').addEventListener('submit',async e=>{
    e.preventDefault(); if (!requestedEmail) return; const button=e.submitter; button.disabled=true;
    try {
      const {data,error}=await api.auth.verifyOtp({email:requestedEmail,token:$('otp-code').value.trim(),type:'email'});
      if(error) throw error;
      acceptSession(data.session);
    } catch { status('인증코드가 틀렸거나 만료되었습니다.',true); }
    finally { button.disabled=false; }
  });
  $('connections-form').addEventListener('submit',async e=>{
    e.preventDefault(); const button=e.submitter, seq=sequence; button.disabled=true;
    try {
      const ids=new FormData(e.currentTarget).getAll('coop');
      const changed=await read('coopco_save_coop_consents',{p_coop_ids:ids});
      if(seq===sequence) await load(false,changed);
    } catch { if(seq===sequence) status('연결 설정을 저장하지 못했습니다. 다시 시도해 주세요.',true); }
    finally { if($('connection-list').querySelector('input')) button.disabled=false; }
  });
  $('logout').addEventListener('click',async()=>{
    clearPrivate();
    try {
      const {error}=await api.auth.signOut({scope:'local'});
      if(error) throw error;
      acceptSession(null);
    } catch { status('로그아웃을 완료하지 못했습니다. 다시 시도해 주세요.',true); }
  });
  $('manage').addEventListener('click',()=>{if(identity) void load(true);});
  for(const id of ['family','organization']) $(id).addEventListener('change',()=>void refreshScope());
  $('coop-filter').addEventListener('change',showActivity);
  $('activity-tabs').addEventListener('click',e=>{
    const button=e.target.closest('button[data-tab]');
    if (!button) return;
    tab=button.dataset.tab;
    for(const b of $('activity-tabs').querySelectorAll('button')) b.setAttribute('aria-pressed',String(b===button));
    showActivity();
  });
  async function report() {
    const seq=++reportSequence, owner=identity;
    $('print').disabled=true;
    $('report-content').replaceChildren(el('p','리포트를 불러오는 중입니다.'));
    try {
      const year=Number($('report-year').value);
      const items=await read('coopco_get_annual_report',{p_fiscal_year:year,...scopeArgs()});
      if(seq!==reportSequence||owner!==identity||!$('report').open) return;
      listInto($('report-content'),items.map(x=>{
        const card=el('section',undefined,'panel');
        card.append(el('h3',year+'년 · '+x.display_name),mini([
          [year===nowYear?'현재 출자금':'연말 출자금',n(x.capital_amount,'원')],['배당',n(x.dividend_amount??0,'원')],['참석',n(x.attended_count,'건')],
          ['서명',n(x.signed_count,'건')],['추정 발전량',n(x.estimated_kwh??0,' kWh')],['추정 감축량',n(x.estimated_co2_kg,' kg')]
        ])); return card;
      }),'표시할 리포트가 없습니다.');
      $('print').disabled=!items.length;
    } catch { if(seq===reportSequence&&owner===identity) $('report-content').replaceChildren(el('p','리포트를 불러오지 못했습니다.')); }
  }
  $('report-year').max=String(nowYear);
  $('report-year').value=String(nowYear);
  $('report-open').addEventListener('click',()=>{ $('report').showModal();void report(); });
  $('report-form').addEventListener('submit',e=>{e.preventDefault();void report();});
  $('report').addEventListener('close',()=>{reportSequence++;$('report-content').replaceChildren();});
  $('print').addEventListener('click',()=>{if($('report').open&&!$('print').disabled) window.print();});
  window.addEventListener('pageshow',e=>{if(e.persisted){ clearPrivate();identity=null;void start().catch(failed); }});
  window.addEventListener('pagehide',clearPrivate);
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install-box').hidden=false;});
  $('install').addEventListener('click',async()=>{
    if(installPrompt){ const prompt=installPrompt;installPrompt=null;await prompt.prompt();$('install-box').hidden=true; }
    else $('install-help').showModal();
  });
  if(/iPad|iPhone|iPod/.test(navigator.userAgent)&&!navigator.standalone) $('install-box').hidden=false;
  if('serviceWorker' in navigator && location.hostname==='coopco.kr') void navigator.serviceWorker.register('/coopco/sw.js?v=1',{scope:'/'}).catch(()=>{});
  function failed(){view('login');status('로그인 상태를 불러오지 못했습니다. 새로고침해 주세요.',true);}
  void start().catch(failed);
})();
