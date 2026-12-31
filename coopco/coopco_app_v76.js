void (async () => {
  'use strict';
  const $ = id => document.getElementById(id);
  if (!['coopco.kr','127.0.0.1','localhost'].includes(location.hostname)) {
    $('status').textContent = 'coopco.kr에서 열어 주세요.';
    return;
  }
  let arrival=null;
  // A fast exchange can already have normalized the address before this deferred script runs.
  if(location.pathname==='/coopco-connect'||globalThis.CoopcoHandoff?.ready){
    const ready=globalThis.CoopcoHandoff?.ready;
    if(!ready){
      $('status').textContent='연결 로그인을 완료하지 못했습니다. 기존 로그인 상태는 유지됩니다.';
      $('connect-fallback').hidden=false;
      $('app').setAttribute('aria-busy','false');
      return;
    }
    if(!await ready)return;
    arrival=globalThis.CoopcoHandoff.takeArrival?.();
  }
  const api = globalThis.supabase.createClient(
    'https://ifdqlwxgqgsvnawmhlfc.supabase.co',
    'sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h',
    {auth:{storageKey:'coopco-member-auth-v1',flowType:'pkce',detectSessionInUrl:false},
      global:{headers:{'x-public-host':location.hostname}}}
  );
  const validPortal=s=>typeof s==='string'&&s.length<=261&&
    /^https:\/\/([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/.test(s)&&
    !['https://coopco.kr','https://www.coopco.kr','https://auth.coopco.kr'].includes(s);
  // Both snapshots carry the ERP choice. Never use a path supplied by a post as a URL.
  const signupPath=row=>row.signup_entry_path==='join'?'/join':'/signup';
  // The directory and the feed can finish in either order. Share only the
  // choice for the same coop and verified origin, never the post or an address.
  const signupChoices=new Map();
  let signupReadOrder=0;
  function syncSignupChoice(row,origin,order=0){
    if(!row.coop_id||!validPortal(origin)||!['join','signup'].includes(row.signup_entry_path))return row;
    const key=row.coop_id+'|'+origin, saved=signupChoices.get(key);
    if(!saved||order>saved.order)signupChoices.set(key,{order,path:row.signup_entry_path});
    else if(saved.path!==row.signup_entry_path)return {...row,signup_entry_path:saved.path};
    return row;
  }
  const allowedOrigins=new Set();
  let signatureRows=[],memberFilter='',partnerSector='',partnerRegion='';
  const memberOrigins=new Set(),directoryOrigins=new Set();
  function acceptPortals(origins,source=memberOrigins){
    source.clear();
    for(const s of origins)if(validPortal(s))source.add(s);
    const next=new Set([...memberOrigins,...directoryOrigins]);
    if(next.size===allowedOrigins.size&&[...next].every(s=>allowedOrigins.has(s)))return;
    allowedOrigins.clear();
    for(const s of next)allowedOrigins.add(s);
    if(signatureState==='ready'||signatureRows.length)setSignatures(signatureRows,'ready');
    promoUI?.syncOrigins();
  }
  const sectors=new Map([['energy','에너지·기후'],['care','돌봄·의료'],['education','교육·문화'],['local','주거·지역'],['general','일반·기타']]);
  const sector=c=>sectors.has(c.sector)?c.sector:'general';
  const energy=c=>c.sector==='energy';
  const interest=c=>Number(c.funding_interest_net)>0||Number(c.funding_interest_gross)>0||
    (c.funding_payments||[]).some(p=>p.payment_kind==='interest'||Number(p.gross_interest)>0);
  const funded=c=>interest(c)||Number(c.funding_balance)>0||Number(c.active_funding_count)>0||
    c.funding_contracts?.length||c.funding_payments?.length||c.funding_interest_year_incomplete;
  // A released but unpaid dividend remains visible in history, not in receipts.
  function paidDividendDay(row){
    if(!row.paid_at||(row.payment_status&&row.payment_status!=='PAID'))return '';
    const day=dateOnly(row.paid_at);
    return day&&day<=today?day:'';
  }
  const dividend=c=>!isSocial(c)&&(Number(c.dividend_amount)>0||Number(c.cumulative_dividend_amount)>0||
    c.dividend_history?.some(paidDividendDay)||c.ledger_items?.some(r=>r.category==='배당'&&r.tx_date&&r.tx_date<=today));

  function decorate(card,c){
    card.dataset.sector=sector(c);
    const color=c.accent_color;
    if(/^#[0-9a-f]{6}$/i.test(color))card.style.setProperty('--sector-accent',color);
    else if(energy(c))card.dataset.palette=c.display_order===20?'blue':c.display_order===10?'green':'default';
    return card;
  }
  function badges(c){
    const group=el('div',undefined,'coop-badges');
    group.append(el('span',sectors.get(sector(c)),'badge sector-badge'));
    if(c.region_label)group.append(el('span',c.region_label,'badge region-chip'));
    return decorate(group,c);
  }
  function chips(root,items,key,selected,onChange){
    const region=key==='region', values=new Set(items.map(c=>region?c.region_label:c.sector).filter(v=>v&&(region||sectors.has(v))));
    root.replaceChildren();root.hidden=values.size<2;
    if(root.hidden)return '';
    if(!values.has(selected))selected='';
    root.setAttribute('role','group');root.setAttribute('aria-label',region?'지역':'분야');
    for(const val of ['',...values]){
      const b=el('button',val?(region?val:sectors.get(val)):region?'전체 지역':'전체 분야','filter-chip');
      b.type='button';b.dataset[key]=val;b.setAttribute('aria-pressed',String(val===selected));
      b.onclick=()=>{
        for(const other of root.children)other.setAttribute('aria-pressed',String(b===other));
        onChange(val);
      };
      root.append(b);
    }
    return selected;
  }
  const canStartHandoff=Boolean(location.origin==='https://coopco.kr'&&globalThis.crypto?.subtle&&navigator.locks?.request);
  const signaturePath='/minutes/minutes_sign?minuteId=';
  const signatureId=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const number = new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2});
  const kstDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'});
  let today=kstDay.format(new Date()),nowYear=Number(today.slice(0,4)),reportYearEdited=false;
  function syncDay(redrawing=false){
    const day=kstDay.format(new Date());
    if(day===today)return false;
    today=day;
    if(!redrawing&&identity&&!$('dashboard').hidden)drawScheduleSummary();
    $('personal-joined').max=personalMaxDay();
    const year=Number(day.slice(0,4));
    if(year!==nowYear){
      nowYear=year;
      const field=$('report-year');
      field.max=String(year);
      if(!reportYearEdited&&!$('report').open)field.value=field.max;
      document.querySelectorAll('[data-dividend-year]').forEach(input=>input.max=personalMaxDay().slice(0,4));
      if($('report').open){
        stopReportRead();
        $('report-content').replaceChildren(el('p','회계연도를 확인하고 조회를 눌러 주세요.'));
      }
    }
    return true;
  }
  const readWaitMs=10000;
  // Local-only measurements on an explicitly requested direct visit.
  const measureBoot=location.pathname==='/'&&location.search==='?bootTiming=1';
  let bootTiming=null;
  let exitingOwner=null;
  let identity = null, sequence = 0, reportSequence = 0, partnersRead = null;
  let authSubscription = null, sessionRead=null, sessionTurn=0, identityRevision=0;
  let portalRead=null, bootRetry=null, scopeRetry=null, connectionsRead=null, connectionsBack=null;
  // Collapse quick foreground bounces only after a successful read. Explicit
  // change signals, pending signatures and manual retries bypass this window.
  const returnWindowMs=15000;
  const recent=at=>at>0&&performance.now()-at<returnWindowMs;
  let amountsCheckedAt=0;
  let pendingConnectionRead='',promoCheckedAt=0,signatureCheckedAt=0,partnersCheckedAt=0;
  let connectionRevision=0, connectionAmountsMasked=false, connectionForm=null, connectionWrite=null;
  const connectionWriteKey=owner=>'coopco-consent-write:v1:'+owner;
  let reportRead=null, reportInput='', printableReportYear=null;
  let rows = [], tab = 'schedule', selectedCoop = '', detailsCoop = '', requestedEmail = '', installPrompt = null;
  const plantWidgets=new WeakMap();
  let installWorkerQueued=false;
  let scopePreferenceKey=null;
  let displayedScope = {p_include_family:false,p_include_organization:false};
  let promo = null, promoItems = [], promoEpoch = 0, manageConnections = false;
  let promoRead=null,promoRefreshDue=false,promoListState='idle',promoListError='';
  let preferenceRead=null,preferenceState='idle',preferenceError='';
  let myPromoRequest=0,myPromoRead=null,myPromoTrigger=null,myPromoDue=false,myPromoCheckedAt=0;
  const applicationChannel=typeof BroadcastChannel==='function'?new BroadcastChannel('coopco-promo-applications-v1'):null;
  let promoUI=null,promoAssets=null,promoAssetAttempt=0;
  let promoWrite=null,promoWriteNotice='',noticePost=null;
  const promoWriteKey=owner=>'coopco-promo-write:v1:'+owner;
  const pendingPreference=()=>promoWrite?.action==='preference';
  const promoLoadedAssets=new Set();
  function loadPromoUI(){
    if(promoAssets)return promoAssets;
    const run=readWindow(), attempt=promoAssetAttempt++;
    promoAssets=run.wait(async signal=>{
      const asset=(tag,url,sri,ready=()=>true)=>new Promise((resolve,reject)=>{
        if(signal.aborted){reject(signal.reason);return;}
        if(promoLoadedAssets.has(url)){resolve();return;}
        const node=el(tag), src=attempt?url+'&retry='+attempt:url;
        node.integrity=sri;node.crossOrigin='anonymous';
        if(tag==='link'){node.rel='stylesheet';node.href=src;}else node.src=src;
        const clean=()=>{signal.removeEventListener('abort',abort);node.onload=node.onerror=null;};
        const abort=()=>{
          clean();
          // Adoption also prevents a delayed script from executing in this document.
          if(tag==='script')document.implementation.createHTMLDocument().adoptNode(node);
          else node.remove();
          reject(signal.reason);
        };
        const failed=()=>{clean();node.remove();reject(new Error('PROMO_ASSET_LOAD'));};
        node.onload=()=>{
          if(!ready()){failed();return;}
          clean();promoLoadedAssets.add(url);resolve();
        };
        node.onerror=failed;
        signal.addEventListener('abort',abort,{once:true});
        document.head.append(node);
      });
      await Promise.all([
        asset('link','/shared/coopco_promo_blocks_v2.css?v=cf-6d0a0ebad343c05feabe5e5de343f607','sha384-HaUBgbxHOpZHSJxs18eoI7O6I4be/VM3F56H14PIiLhCQjVWQujZONO6TeZeUMTG'),
        asset('script','/shared/coopco_promo_blocks_v5.js?v=cf-9163646595e37a3f07ed159036e7c792','sha384-vSCe5aRDpSCfZnHjJ35HjrbauNdTg48buDHN14R8utXSXXtY3S2XR15SVkkK28zl',
          ()=>typeof window.CoopcoPromoBlocks?.display==='function'),
        asset('script','/coopco/coopco_promo_v14.js?v=cf-7f5da6ed6e6aadc596f4b88eb323d0e4','sha384-QJ9qTAhZOlGVxdQl2o+lTCdXjJtwMHl79mUAsTH/0WML+K6hni7WYf2SSuBgyfTN',
          ()=>typeof window.CoopcoPromo?.mount==='function')
      ]);
      return window.CoopcoPromo;
    }).finally(()=>run.close()).catch(error=>{promoAssets=null;throw error;});
    return promoAssets;
  }
  let personalRows=[],personalOnly=false,personalEpoch=0,personalRequest=0,personalInFlight=0,personalLoaded=false,personalBusy=false;
  let personalRead=null,personalReadError='',personalListView=null;
  let personalEdit=null,personalDelete=null,personalOpening=null,personalOpenRetry=null,numberAttempt=0;
  let personalWrite=null;
  const personalWriteKey=owner=>'coopco-personal-write:v1:'+owner;
  let mySignatures=[],signatureRequest=0,signatureRead=null,signatureScopeChange=null,signatureState='idle';
  const externalEnabled=document.body.dataset.externalCoops==='enabled';
  let externalScript=null, externalContext=null;
  const resetExternal=()=>{
    externalContext?.stop();externalContext=null;
    for(const id of ['external-settings','external-pending']){$(id).hidden=true;$(id).replaceChildren();}
  };
  function externalModule(){
    if(!externalScript){
      externalScript=new Promise((resolve,reject)=>{
        const s=document.createElement('script');s.src='/coopco/external_member_v4.js?v=cf-af3e0963d7ff5e155fac1259563d9a13';
        s.integrity='sha384-dVPqSarePIXedREWlpujqW15VtbMgj9xOas/afWprdCg8Uvfh/WbtM0OI3DOqUDL';s.crossOrigin='anonymous';s.onload=()=>resolve(globalThis.CoopcoExternalMember);
        s.onerror=()=>{s.remove();reject(new Error('조합 자료 연결을 불러오지 못했습니다.'));};document.head.append(s);
      });
      void externalScript.catch(()=>{externalScript=null;});
    }
    return externalScript;
  }
  async function showExternal(manage,seq){
    if(!externalEnabled||!identity)return;
    const owner=identity,ok=()=>owner===identity&&(manage?!$('connections').hidden:!$('dashboard').hidden);
    try{
      const [module]=await Promise.all([externalModule(),manage ? amountTool(new AbortController().signal) : null]);
      if(seq!==sequence||!ok())return;
      externalContext?.stop();
      externalContext=module.context(api,request,ok,()=>manage?openConnections():load());
      if(manage)await externalContext.settings($('external-settings'));
      else await externalContext.pending($('external-pending'));
    }catch{if(seq===sequence&&ok()){
      const box=$(manage?'external-settings':'external-pending');box.hidden=false;box.textContent='조합 자료 연결을 불러오지 못했습니다.';
    }}
  }
  async function externalRows(year=null,signal){
    if(!externalEnabled)return [];
    return read('coopco_get_my_external_snapshots',{p_fiscal_year:year},signal);
  }
  const prefsChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('coopco-promo-v1') : null;
  const connectionChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('coopco-connections-v1') : null;
  const el = (tag,text,cls) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const n = (value,unit='') => number.format(Number.isFinite(Number(value))?Number(value):0)+unit;
  const total = (items,key) => items.reduce((sum,x)=>sum+(Number.isFinite(Number(x[key]))?Number(x[key]):0),0);
  // Sum the reported decimals before converting the result to display units.
  // A binary sum just below 9,999.95 kWh otherwise rounds down and misses MWh.
  function generationTotal(items,key){
    let units=0n,scale=0;
    for(const item of items){
      const value=Number(item[key]);
      if(!Number.isFinite(value)||value===0)continue;
      const [base,exponent='0']=String(value).split('e');
      const [whole,fraction='']=base.split('.');
      const places=fraction.length-Number(exponent);
      if(places>scale){
        units*=10n**BigInt(places-scale);
        scale=places;
      }
      units+=BigInt(whole+fraction)*10n**BigInt(scale-places);
    }
    return Number(units+'e-'+scale);
  }
  const trees = value => (Number(value)>0?'약 ':'')+n(value,'그루');
  const energyParts = value => window.CoopEnergyUnitFormat?.formatParts(value);
  const highlightEnergyUnit = node => window.CoopEnergyUnitFormat?.highlightUnit?.(node);
  const exactEnergy = parts => parts?.scaled ? parts.exactKwhText : null;
  function energyPair(label,value,fallback='0 kWh') {
    const parts=energyParts(value);
    return [label,parts?.text ?? fallback,exactEnergy(parts)];
  }
  function setExactEnergy(node,title) {
    if(!node)return;
    if(title)node.title=title;
    else node.removeAttribute('title');
  }
  function clearScopeEnergyTitles(){
    $('dashboard').querySelectorAll('[data-energy-value][title]').forEach(node=>node.removeAttribute('title'));
  }
  function restoreScopeEnergyTitles(){
    if(connectionAmountsMasked)return;
    setExactEnergy($('generation').querySelector('[data-energy-value]'),exactEnergy(energyParts(generationTotal(rows.filter(energy),'estimated_kwh'))));
    const byCoop=new Map(rows.map(row=>[String(row.coop_id),row]));
    for(const card of $('coops').children){
      const row=byCoop.get(card.dataset.coopKey);
      setExactEnergy(card.querySelector('[data-energy-value]'),exactEnergy(energyParts(row?.estimated_kwh)));
    }
  }
  const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
  function updateAmount(node,next,roll=false,exact) {
    const energy=exact!==undefined;
    if(energy)setExactEnergy(node,exact);
    const old=node.textContent;
    if(old===next)return;
    const write=()=>{node.textContent=next;if(energy)highlightEnergyUnit(node);};
    const formatted=/^([^\d-]*)(-?\d[\d,]*(?:\.\d+)?)([^\d].*|)$/;
    const before=formatted.exec(old),after=formatted.exec(next);
    if(!roll||reducedMotion.matches||!before||!after||before[1]!==after[1]||before[3]!==after[3]){
      write();return;
    }
    const [wasInt,wasFraction='']=before[2].split('.');
    const [nextInt,nextFraction='']=after[2].split('.');
    const integerDigits=value=>value.replace(/\D/g,'');
    const prior=integerDigits(wasInt),count=integerDigits(nextInt).length;
    const direction=Number(after[2].replaceAll(',',''))<Number(before[2].replaceAll(',',''))?'down':'up';
    let index=0;
    const contents=document.createDocumentFragment();
    const appendDigit=(digit,previous)=>{
      if(digit===previous){contents.append(digit);return;}
      const reel=el('span',undefined,'scope-reel');
      reel.dataset.direction=direction;
      const window=el('span',undefined,'scope-reel-window');
      window.setAttribute('aria-hidden','true');
      window.dataset.enter=digit;window.dataset.exit=previous||'';
      reel.append(el('span',digit,'scope-reel-text'),window);
      contents.append(reel);
    };
    contents.append(after[1]);
    for(const digit of nextInt) {
      if(/\d/.test(digit))appendDigit(digit,prior[prior.length-count+index++]);
      else contents.append(digit);
    }
    if(nextFraction){
      contents.append('.');
      for(let i=0;i<nextFraction.length;i++)appendDigit(nextFraction[i],wasFraction[i]);
    }
    contents.append(after[3]);
    node.replaceChildren(contents);
    if(energy)highlightEnergyUnit(node);
    const firstReel=node.querySelector('.scope-reel');
    if(firstReel)setTimeout(()=>{
      if(node.contains(firstReel))write();
    },360);
  }
  function status(message='',error=false) {
    $('status').textContent=message;
    $('status').dataset.error=String(error);
  }
  function offerBootRetry(run=null) {
    bootRetry=run;
    $('boot-retry').hidden=!run;
  }
  function clearScopeRetry() {
    scopeRetry=null;
    $('scope-error').hidden=true;
    $('scope-retry').hidden=false;
  }
  function maskConnectionAmounts(masked) {
    if(connectionAmountsMasked===masked)return;
    connectionAmountsMasked=masked;
    syncScopeVisibility();
    if(masked){clearScopeEnergyTitles();changePlantVisibility(false);}
    else if(!document.hidden&&!$('dashboard').hidden)changePlantVisibility(true);
  }
  function syncScopeVisibility(){
    const masked=connectionAmountsMasked||$('dashboard').getAttribute('aria-busy')==='true';
    for(const block of $('dashboard').querySelectorAll('[data-scope-result]')){
      block.inert=masked;
      block.style.visibility=masked?'hidden':'';
    }
    $('coop-filter').inert=masked;
  }
  function discardConnectedResults(){
    personalListView=null;
    rows=[];
    closeCoopDetails();
    stopReportRead();
    if($('report').open)$('report').close();
    for(const id of ['metrics','generation','urgent-list','coops','member-sectors','activity','coop-filter','report-content'])$(id).replaceChildren();
  }
  function refreshConnectedDashboard() {
    const closeReport=$('report').open, closeDetails=$('details').open;
    const focus=document.activeElement;
    const lostFocus=closeReport||closeDetails||focus?.closest('[data-scope-result],#coop-filter');
    // The other tab has committed a connection change. Hide before awaiting
    // anything, including an already-open summary or printable report.
    maskConnectionAmounts(true);
    discardConnectedResults();
    if(lostFocus)$('manage').focus({preventScroll:true});
    const restart=$('app').getAttribute('aria-busy')==='true'&&portalRead;
    if(document.hidden){
      pendingConnectionRead=restart?'load':pendingConnectionRead||'scope';
      sequence++;stopPortalRead();clearScopeRetry();setScopeBusy(true);
    }else if(restart)void load();
    else void refreshScope();
  }
  function readWindow() {
    const controller=new AbortController(), signal=controller.signal;
    const timer=setTimeout(()=>controller.abort(new DOMException('PORTAL_READ_TIMEOUT','TimeoutError')),readWaitMs);
    return {
      wait(task) {
        if(signal.aborted)return Promise.reject(signal.reason);
        return new Promise((resolve,reject)=>{
          const abort=()=>reject(signal.reason);
          signal.addEventListener('abort',abort,{once:true});
          const end=(settle,result)=>{signal.removeEventListener('abort',abort);settle(result);};
          Promise.resolve().then(()=>{
            if(signal.aborted)throw signal.reason;
            return task(signal);
          }).then(result=>end(resolve,result),error=>end(reject,error));
        });
      },
      close(){clearTimeout(timer);controller.abort();}
    };
  }
  function stopPortalRead() {
    portalRead?.close();
    portalRead=null;
  }
  function newPortalRead() {
    stopPortalRead();
    return portalRead=readWindow();
  }
  function closePortalRead(run) {
    run.close();
    if(portalRead===run)portalRead=null;
  }
  function stopReportRead() {
    reportSequence++;
    reportRead?.close();
    reportRead=null;
    printableReportYear=null;
    $('print').disabled=true;
  }
  function deferInstallWorker() {
    if(installWorkerQueued||location.hostname!=='coopco.kr'||!('serviceWorker' in navigator))return;
    installWorkerQueued=true;
    const schedule=()=>{
      const register=()=>void navigator.serviceWorker.register('/coopco/sw.js?v=1',{scope:'/'}).catch(()=>{});
      if(typeof window.requestIdleCallback==='function')window.requestIdleCallback(register,{timeout:1500});
      else setTimeout(register,0);
    };
    if(document.readyState==='complete')schedule();
    else window.addEventListener('load',schedule,{once:true});
  }
  function view(which) {
    stopConnectionsRead();
    // The dashboard badge can use the same in-flight consent read as the settings panel.
    resetPreferenceRead(which==='dashboard'&&tab!=='promo');
    if(!connectionWrite)setConnectionWriteLock(false);
    if(which!=='connections'){connectionsBack=null;connectionForm=null;}
    if(which!=='dashboard'){
      discardConnectedResults();
      leavePromoView();
      stopPersonalOpening();
    }
    for (const id of ['login','connections','dashboard']) $(id).hidden=which!==id;
    if(which!=='dashboard')maskConnectionAmounts(false);
    changePlantVisibility(which==='dashboard');
    $('session-tools').hidden=!identity;
    $('app').setAttribute('aria-busy','false');
    paintPromoWrite();
    if(which)deferInstallWorker();
  }
  function clearPrivate({keepPromoWrite=false}={}) {
    amountsCheckedAt=0;
    const pending=connectionWrite;
    connectionWrite=null;
    pending?.run?.close();
    setConnectionWriteLock(false);
    connectionForm=null;
    // An unavailable dashboard is not a session change. Keep this owner's
    // independent write confirmation, even if session storage was unavailable.
    if(!keepPromoWrite||!identity||(promoWrite&&promoWrite.owner!==identity)){
      const pendingPromo=promoWrite;
      promoWrite=null;promoWriteNotice='';
      pendingPromo?.run?.close();
    }
    promoUI?.clear(true);promoUI=null;
    resetExternal();
    resetPersonal();
    signatureScopeChange=null;resetSignatures();
    stopPromoRead();resetPromoList();promoRefreshDue=false;
    sequence++; promoEpoch++; rows=[]; promo=null;manageConnections=false;
    stopPartnersRead();showPartnersRead();
    memberOrigins.clear();directoryOrigins.clear();signupChoices.clear();
    pendingConnectionRead='';promoCheckedAt=signatureCheckedAt=partnersCheckedAt=0;
    allowedOrigins.clear();memberFilter=partnerSector=partnerRegion='';
    for(const id of ['member-sectors','partner-sectors','partner-regions'])$(id).replaceChildren();
    stopPortalRead();stopReportRead();offerBootRetry();clearScopeRetry();
    $('coop-filter').hidden=false;
    tab='schedule'; selectedCoop=''; displayedScope={p_include_family:false,p_include_organization:false};
    closeCoopDetails();
    if($('report').open)$('report').close();
    for (const id of ['metrics','generation','urgent-list','coops','activity','coop-filter','details-title','details-content','report-content','partners-list','connection-list','promo-preference']) $(id).replaceChildren();
    maskConnectionAmounts(false);
    $('promo-preference').hidden=true;
    $('promo-badge').hidden=true;
    for(const b of $('activity-tabs').querySelectorAll('button')) b.setAttribute('aria-pressed',String(b.dataset.tab===tab));
    $('partners').hidden=true;
    scopePreferenceKey=null;
    $('family').checked=false;
    $('organization').checked=false;
    setScopeBusy(false);
    view('');
  }
  async function request(name,args,signal) {
    const query=api.rpc(name,args);
    const {data,error}=await (signal&&typeof query.abortSignal==='function'?query.abortSignal(signal):query);
    if (error) throw error;
    return data;
  }
  async function read(name,args,signal) {
    const data=await request(name,args,signal);
    if(!Array.isArray(data))throw new Error('PORTAL_LIST_RESPONSE');
    return data;
  }
  function link(text,origin,path) {
    if (!allowedOrigins.has(origin)) return el('span',text);
    const a=el('a',text); a.href=origin+path; return a;
  }
  function docLink(coop,row,label=row.title) {
    const href=window.CoopMemberPortalWidgets?.documentHref(row.id,documentOrigin(coop));
    if(!href)return el('span',label);
    const a=el('a',label);a.href=href;return a;
  }
  function portalLink(text,origin,path) {
    const a=link(text,origin,path);
    if(a.tagName==='A'&&canStartHandoff){
      // Match the hub's outbound paths in the dedicated handoff script.
      const allowed=path==='/membermanage.html'||path==='/membermanage#extra-capital'||
        (path.startsWith(signaturePath)&&signatureId.test(path.slice(signaturePath.length)));
      a.href=allowed?origin+'/coopco-connect#'+new URLSearchParams({action:'start',source:location.origin,next:path}):
        origin+'/membermanage.html';
    }
    return a;
  }
  function signLink(coop,row) {
    const path=window.CoopRoutes.signature({id:row.id});
    return path?portalLink('서명 확인',coop.portal_origin,path):el('span','서명 확인');
  }
  let signatureFocus='';
  function setSignatures(items,state,error='') {
    const dialog=$('signature-dialog'),list=$('signature-list'),active=document.activeElement;
    if(!dialog.open||state==='idle')signatureFocus='';
    else if(list.contains(active))signatureFocus=active.closest('a')?.href||'';
    else if(active===$('signature-retry'))signatureFocus='retry';
    // Only a complete empty response means no documents. Keep usable links
    // when one item is malformed; the independent origin check still applies.
    const seen=new Set();
    mySignatures=items.filter(row=>{
      if(typeof row?.id!=='string'||!signatureId.test(row.id)||!validPortal(row.portal_origin)){
        state='error';error='서명 목록을 불러오지 못했습니다.';return false;
      }
      if(!allowedOrigins.has(row.portal_origin))return false;
      const key=row.portal_origin+'/'+row.id.toLowerCase();
      if(seen.has(key))return false;
      seen.add(key);return true;
    });
    signatureState=state;signatureRows=items;
    const button=$('my-signatures'), status=$('signature-status');
    button.hidden=!mySignatures.length&&state!=='error'&&!(state==='loading'&&!button.hidden);
    button.disabled=state==='loading';
    button.textContent=state==='error'?'서명 목록 확인 실패':state==='loading'?'서명 목록 확인 중':'서명할 문서';
    status.textContent=state==='loading'?'서명 목록을 불러오는 중입니다.':error||
      (state==='ready'&&!mySignatures.length?'서명할 문서가 없습니다.':'');
    status.hidden=!status.textContent;
    $('signature-retry').hidden=state!=='error';
    list.replaceChildren(...mySignatures.map(row=>record(row.title,row.display_name,signLink(row,row))));
    if(state!=='loading'&&signatureFocus){
      const same=signatureFocus==='retry'?list.querySelector('a'):[...list.querySelectorAll('a')].find(link=>link.href===signatureFocus);
      signatureFocus='';
      if(dialog.open&&document.activeElement===document.body){
        (same||(state==='error'?$('signature-retry'):dialog.querySelector('form button'))).focus();
      }
    }
  }
  function stopSignatureRead() {
    signatureRequest++;
    signatureRead?.close();
    signatureRead=null;
  }
  function resetSignatures() {
    stopSignatureRead();
    signatureCheckedAt=0;
    setSignatures([],'idle');
    if($('signature-dialog').open)$('signature-dialog').close();
  }
  async function loadSignatures() {
    if(!identity||signatureScopeChange)return;
    stopSignatureRead();
    const owner=identity,turn=signatureRequest,run=signatureRead=readWindow();
    const current=()=>turn===signatureRequest&&owner===identity&&!signatureScopeChange;
    setSignatures([],'loading');
    try{
      const items=await run.wait(signal=>request('coopco_list_my_pending_signatures',undefined,signal));
      if(!current())return;
      if(!Array.isArray(items))throw new Error('SIGNATURE_LIST_RESPONSE');
      signatureCheckedAt=performance.now();
      setSignatures(items,'ready');
    }catch(error){
      if(current())setSignatures([],'error',error?.name==='TimeoutError'?
        '서명 목록 조회 시간이 초과됐습니다.':'서명 목록을 불러오지 못했습니다.');
    }finally{
      run.close();
      if(signatureRead===run)signatureRead=null;
    }
  }
  function finishSignatureScopeChange(change,saved=false) {
    if(signatureScopeChange!==change)return;
    signatureScopeChange=null;
    if(change.owner!==identity)return;
    if(saved)connectionChannel?.postMessage('changed');
    void loadSignatures();
  }
  if(connectionChannel)connectionChannel.onmessage=event=>{
    if(event.data?.type==='personal-records'){
      if(identity&&scopePreferenceKey&&event.data.scope===scopePreferenceKey)invalidatePersonalRecords();
      return;
    }
    if(event.data!=='changed'||!identity)return;
    connectionRevision++;
    markConnectionsStale();
    if(signatureScopeChange)return; // The submitting view does not show dashboard data.
    resetSignatures();
    if(!document.hidden)void loadSignatures();
    if(personalOnly)return;
    if(!$('dashboard').hidden)refreshConnectedDashboard();
    else if(portalRead){
      if(document.hidden){pendingConnectionRead='load';sequence++;stopPortalRead();}
      else void load();
    }
  };
  $('my-signatures').addEventListener('click',()=>{
    if(identity&&(mySignatures.length||signatureState==='error'))$('signature-dialog').showModal();
  });
  $('signature-retry').addEventListener('click',()=>{if(signatureState==='error')void loadSignatures();});

  function personalMessage(id,msg='',error=true){
    const field=$(id);field.textContent=msg;field.hidden=!msg;field.dataset.error=String(error);
  }
  function stopPersonalRead() {
    personalRead?.close();
    personalRead=null;
    personalInFlight=0;
  }
  function renderPersonalRead() {
    const reading=Boolean(personalInFlight&&personalInFlight===personalRequest);
    const inHistory=tab==='history'&&(!selectedCoop||selectedCoop.startsWith('personal:'));
    const message=reading?'수기 출자·배당 내역을 불러오는 중입니다.':personalReadError;
    for(const [id,active] of [['personal-read',!inHistory],['history-personal-read',inHistory]]){
      $(id).hidden=!active||!message;
      const field=$(id+'-message');
      if(field.textContent!==message)field.textContent=message;
      $(id+'-retry').hidden=reading||!personalReadError;
    }
  }
  function resetPersonal(){
    const pending=personalWrite;
    personalWrite=null;
    pending?.run?.close();
    personalListView=null;
    personalEpoch++;personalRequest++;stopPersonalRead();
    stopPersonalOpening();
    personalRows=[];personalOnly=false;personalLoaded=false;personalReadError='';personalBusy=false;
    personalEdit=null;personalDelete=null;document.body.removeAttribute('data-personal-only');
    for(const id of ['personal-dialog','personal-delete-dialog'])if($(id).open)$(id).close();
    for(const id of ['personal-list','personal-summary','personal-delete-name','personal-dividend-rows'])$(id).replaceChildren();
    $('personal-summary').hidden=true;$('personal-add').disabled=false;
    $('personal-recorded-date').hidden=true;$('personal-recorded-date').textContent='';
    $('personal-form').reset();personalControls(false);
    hidePersonalWriteUI();
    for(const id of ['personal-status','personal-form-status','personal-delete-status'])personalMessage(id);
    renderPersonalRead();
  }
  function personalControls(busy,locked=busy){
    personalBusy=busy;
    for(const id of ['personal-name','personal-amount','personal-joined','personal-dividend-add','personal-add'])$(id).disabled=locked;
    $('personal-save').disabled=locked||!!personalEdit?.conflicted;
    $('personal-delete-confirm').disabled=locked||!!personalDelete?.conflicted;
    $('personal-cancel').disabled=busy;$('personal-delete-cancel').disabled=busy;
    for(const field of $('personal-dividend-rows').querySelectorAll('input,button'))field.disabled=locked;
    for(const button of $('personal-list').querySelectorAll('button[data-personal-action]'))button.disabled=locked;
  }
  const comparableName=value=>String(value||'').normalize('NFC').toLocaleLowerCase('ko').replace(/\s/g,'');
  function capitalMinor(value){
    const parts=/^(-?)(\d+)(?:\.(\d+))?$/.exec(String(value??''));
    if(!parts)return 0n;
    const fraction=(parts[3]||'').padEnd(3,'0');
    const minor=BigInt(parts[2])*100n+BigInt(fraction.slice(0,2))+(Number(fraction[2])>=5?1n:0n);
    return parts[1]?-minor:minor;
  }
  function capitalText(minor){
    const magnitude=minor<0n?-minor:minor,remainder=magnitude%100n;
    return (minor<0n?'−':'')+number.format(magnitude/100n)+(remainder?'.'+String(remainder).padStart(2,'0').replace(/0$/,''):'')+'원';
  }
  const isSocial=coop=>coop.coop_legal_type==='social';
  const known=(items,key)=>items.some(item=>item[key]!=null);
  const knownMinor=(items,key)=>items.reduce((sum,item)=>sum+capitalMinor(item[key]),0n);
  const fundingMoney=value=>capitalText(capitalMinor(value));
  const fundingMethods={bullet:'만기 일시상환',equal_pi:'원리금 균등분할상환',equal_p:'원금 균등분할상환'};
  const fundingCycles={annual:'연 1회',semiannual:'반기',monthly:'매월',maturity:'만기 일시'};
  const fundingStatus={active:'진행 중',extended:'만기 연장',repaid:'상환 완료',cancelled:'중도 해지'};
  function drawCapital(personalSum,overlap,roll){
    const card=$('capital-metric');
    if(!card)return;
    const confirmed=rows.reduce((sum,c)=>sum+capitalMinor(c.capital_amount),0n);
    const direct=capitalText(personalSum*100n);
    const funds=rows.filter(funded),funding=knownMinor(funds,'funding_balance');
    updateAmount(card.querySelector('.value'),personalLoaded
      ?capitalText(confirmed+personalSum*100n+funding)
      :personalReadError?'조회 실패':'확인 중',roll);
    const detail=card.querySelector('.metric-sub');
    const parts=[];
    if(!personalOnly)parts.push(el('span','조합 확인 '+capitalText(confirmed)));
    if(personalLoaded)parts.push(el('span','본인 입력 '+direct));
    if(!personalLoaded)parts.push(el('span',personalReadError?'본인 입력 조회 실패':'본인 입력 확인 중'));
    if(funds.length){
      if(personalLoaded)parts.unshift(el('span','출자금 '+capitalText(confirmed+personalSum*100n)));
      if(known(funds,'funding_balance'))parts.splice(1,0,el('span',
        '펀딩 (유지 '+n(total(funds,'active_funding_count'),'건')+') '+capitalText(funding),'funding-line'));
    }
    if(overlap)parts.push(el('span','같은 이름의 조합이 있어 출자금이 중복될 수 있어요.','personal-note'));
    updateSummaryLines(detail,parts,roll);
  }
  function updateSummaryLines(root,lines,roll) {
    if(lines.length===root.childElementCount&&lines.every((line,i)=>line.className===root.children[i].className)){
      lines.forEach((line,i)=>updateAmount(root.children[i],line.textContent,roll));
    }else root.replaceChildren(...lines);
  }
  function drawDividends(roll){
    const value=$('dividend-metric')?.querySelector('.value');
    if(!value)return;
    const hide=personalLoaded&&!rows.some(c=>dividend(c)||interest(c))&&!personalRows.some(c=>personalDividends(c).length);
    $('dividend-metric').hidden=hide;
    $('metrics').classList.toggle('cols-3',hide);
    if(hide){value.textContent='';value.parentElement.querySelector('.metric-sub')?.replaceChildren();return;}
    if(!personalLoaded){
      value.parentElement.querySelector('.metric-sub')?.replaceChildren();
      value.textContent=personalReadError?'조회 실패':'확인 중';
      return;
    }
    const confirmed=rows.filter(c=>!isSocial(c)).reduce((sum,coop)=>sum+(coop.source_type==='external_excel'?
      externalDividends(coop).filter(row=>!row.tx_date||row.tx_date<=today)
        .reduce((net,row)=>net+capitalMinor(row.net_amount),0n):
      capitalMinor(coop.cumulative_dividend_amount)),0n);
    const entered=personalRows.reduce((sum,coop)=>personalDividends(coop)
      .reduce((total,row)=>total+BigInt(row.amount)*100n,sum),0n);
    const funds=rows.filter(funded);
    const paidInterest=knownMinor(funds,'funding_interest_net');
    updateAmount(value,capitalText(confirmed+entered+paidInterest),roll);
    if(funds.length){
      const lines=confirmed+entered!==0n?[el('span','누적 배당 '+capitalText(confirmed+entered))]:[];
      if(funds.some(interest))lines.push(el('span','누적 펀딩 이자 '+capitalText(paidInterest),'funding-line'));
      updateSummaryLines(value.parentElement.querySelector('.metric-sub'),lines,roll);
    }
  }
  const personalKey=row=>'personal:'+row.id;
  function comparePersonal(a,b){
    const first=x=>x.joined_on||'9999-12-31';
    const created=x=>Date.parse(x.created_at)||0;
    const precise=x=>(String(x.created_at||'').match(/\.(\d+)/)?.[1]||'').padEnd(6,'0');
    return first(a).localeCompare(first(b))||(created(a)-created(b))||
      precise(a).localeCompare(precise(b))||a.id.localeCompare(b.id);
  }
  function personalViewState(list){
    return {
      active:list.contains(document.activeElement)?document.activeElement.dataset.personalAction:null,
      openDividends:new Set([...list.querySelectorAll('details[open]')].map(node=>node.dataset.personalId))
    };
  }
  document.addEventListener('focusin',()=>{
    // An intentional focus change during the read wins over the removed control.
    if(personalListView)personalListView.active=null;
  },true);
  function drawPersonal(refreshHistory=true,roll=false){
    if(syncDay()&&identity&&!$('dashboard').hidden&&tab==='schedule')showActivity();
    const list=$('personal-list'),summary=$('personal-summary');
    const officialNames=new Set(rows.filter(c=>!c.source_type||c.source_type==='external_excel').map(c=>comparableName(c.display_name)));
    const restore=personalLoaded&&personalListView;
    const {active,openDividends}=restore||personalViewState(list);
    if(restore)personalListView=null;
    summary.hidden=!personalLoaded||!personalRows.length;
    const sum=personalRows.reduce((s,row)=>s+BigInt(row.capital_amount),0n);
    drawCapital(sum,personalRows.some(row=>officialNames.has(comparableName(row.coop_name))),roll);
    drawDividends(roll);
    summary.textContent=summary.hidden?'':'본인 입력 출자금 '+number.format(sum)+'원';
    list.replaceChildren(...personalRows.slice().sort(comparePersonal).map(row=>{
      const card=el('article',undefined,'panel coop-card');
      const head=el('div',undefined,'coop-card-head');
      head.append(el('h3',row.coop_name),el('span','본인 입력','badge'));
      card.append(head,el('p','현재 출자금 '+n(row.capital_amount,'원')));
      const dividends=personalDividends(row);
      if(dividends.length){
        const history=el('details',undefined,'personal-dividend-history'),entries=el('div');
        history.dataset.personalId=row.id;history.open=openDividends.has(row.id);
        const dividendTotal=dividends.reduce((acc,item)=>acc+BigInt(item.amount),0n);
        const toggle=el('summary','총배당 '+capitalText(dividendTotal*100n));
        toggle.dataset.personalAction=row.id+':dividends';
        entries.append(...dividends.slice().sort((a,b)=>b.fiscal_year-a.fiscal_year)
          .map(item=>el('p',item.fiscal_year+'년 귀속 · '+n(item.amount,'원'))));
        history.append(toggle,entries);
        card.append(history);
      } else card.append(el('p','총배당 미입력'));
      if(officialNames.has(comparableName(row.coop_name)))card.append(el('p',
        '연결된 조합 자료에 같은 이름이 있습니다. 같은 조합이면 중복 합산되지 않도록 이 기록을 삭제해 주세요.','personal-note'));
      const actions=el('div',undefined,'actions');
      for(const [key,label,click] of [['edit','수정',()=>void openPersonal(row.id)],['delete','삭제',()=>openPersonalDelete(row)]]){
        const button=el('button',label);button.type='button';button.dataset.personalAction=row.id+':'+key;
        button.disabled=!!personalWrite;
        button.setAttribute('aria-label',row.coop_name+' '+label);button.addEventListener('click',click);actions.append(button);
      }
      card.append(actions);return card;
    }));
    if(!personalRows.length&&personalLoaded)list.append(el('p','등록한 출자 기록이 없습니다.'));
    if(active&&(!restore||document.activeElement===document.body)&&!document.querySelector('dialog[open]'))
      [...list.querySelectorAll('[data-personal-action]')].find(b=>b.dataset.personalAction===active)?.focus({preventScroll:true});
    if(refreshHistory&&tab==='history'){drawCoopFilter();showActivity();}
  }
  // A saved record may be newer than the device clock around midnight in Korea.
  // Never silently drop a dividend from the full replacement sent on edit.
  const recordDay=row=>kstDay.format(new Date(row.updated_at));
  const personalDividends=row=>row?.dividends??[];
  function completePersonalRow(row){
    if(!row||typeof row.coop_name!=='string'||!signatureId.test(row.id||'')||
        !/^\d{1,12}$/.test(String(row.capital_amount))||typeof row.updated_at!=='string'||
        !Number.isFinite(Date.parse(row.updated_at))||!Array.isArray(row.dividends))return false;
    const lastYear=Math.max(nowYear,Number(recordDay(row).slice(0,4))),years=new Set();
    for(const entry of row.dividends){
      const year=entry?.fiscal_year;
      if(!Number.isInteger(year)||year<1900||year>lastYear||years.has(year)||!/^\d{1,12}$/.test(String(entry.amount)))return false;
      years.add(year);
    }
    return true;
  }
  function personalMaxDay(){
    const saved=personalEdit?.savedDay;
    return saved&&saved>today?saved:today;
  }
  function invalidatePersonalRecords(){
    // A different tab may have committed a later edit or deletion while
    // this tab's save receipt is still travelling. Never replay that row.
    if(personalWrite)personalWrite.refreshList=true;
    // Only remember control IDs, not the invalidated amounts, names or DOM nodes.
    if(!$('dashboard').hidden&&personalLoaded)personalListView=personalViewState($('personal-list'));
    personalRequest++;stopPersonalRead();
    personalRows=[];personalLoaded=false;personalReadError='';
    personalMessage('personal-status');
    if($('dashboard').hidden)return;
    if(!document.hidden)void loadPersonal();
    drawPersonal();
  }
  async function loadPersonal(){
    if(!identity||(personalInFlight&&personalInFlight===personalRequest))return;
    // Collect overlapping notifications into one read after the receipt.
    if(personalWrite?.refreshList&&personalWrite.phase!=='unknown')return;
    const owner=identity,epoch=personalEpoch,turn=++personalRequest,run=readWindow();
    stopPersonalRead();
    personalRead=run;
    personalInFlight=turn;
    // Never show a partial sum or keep an older total after a conflict.
    personalLoaded=false;
    personalReadError='';
    renderPersonalRead();
    drawCapital(0n,false,false);
    drawDividends(false);
    try{
      const items=await run.wait(signal=>read('coopco_list_my_personal_records',{p_expected_user_id:owner},signal));
      if(owner!==identity||epoch!==personalEpoch||turn!==personalRequest)return;
      const records=items.filter(completePersonalRow);
      if(records.length!==items.length||new Set(records.map(r=>r.id)).size!==items.length)throw new Error('PERSONAL_RECORDS_INCOMPLETE');
      personalRows=records;personalLoaded=true;personalMessage('personal-status');drawPersonal();
    }catch(error){if(owner===identity&&epoch===personalEpoch&&turn===personalRequest){
      personalReadError=error?.name==='TimeoutError'?'수기 출자·배당 조회 시간이 초과됐습니다.':'수기 출자·배당 내역을 불러오지 못했습니다.';
      drawPersonal();
    }}finally{
      run.close();
      if(personalRead===run){personalRead=null;personalInFlight=0;renderPersonalRead();}
    }
  }
  function showDashboard(){
    setScopeBusy(false);draw();view('dashboard');
    maskConnectionAmounts(false);
    resumePersonalWrite();
    if(!personalLoaded&&!personalReadError)void loadPersonal();
  }
  for(const id of ['personal-read-retry','history-personal-read-retry'])$(id).addEventListener('click',()=>{
    if(personalReadError&&!$('dashboard').hidden)void loadPersonal();
  });
  function amountTool(signal){
    if(globalThis.ERPNumberInput)return globalThis.ERPNumberInput;
    return new Promise((resolve,reject)=>{
      const s=document.createElement('script');s.src='/shared/number_input.js?v=cf-b07d43895b101ccc161bbf08e11eed0d';
      s.integrity='sha384-IOl4dVvrgP/69xjNfdPvABTNyWL6I3AAUeQza5rxfGqXLLHzZkaymDxhmbo9GDpE';s.crossOrigin='anonymous';
      if(numberAttempt++)s.src+='&retry='+numberAttempt;
      const clean=()=>{signal.removeEventListener('abort',abort);s.onload=s.onerror=null;};
      const abort=()=>{
        clean();
        // A detached script can still execute; an adopted script cannot run in the original document.
        document.implementation.createHTMLDocument().adoptNode(s);
        reject(signal.reason);
      };
      s.onload=()=>{
        clean();
        if(globalThis.ERPNumberInput)resolve(globalThis.ERPNumberInput);
        else{s.remove();reject(new Error('NUMBER_INPUT_LOAD'));}
      };
      s.onerror=()=>{clean();s.remove();reject(new Error('NUMBER_INPUT_LOAD'));};
      signal.addEventListener('abort',abort,{once:true});
      document.head.append(s);
    });
  }
  function addPersonalDividend(item,focus=false){
    resumeDay();
    const row=el('div',undefined,'personal-dividend-row');
    const year=el('input');year.type='number';year.min='1900';year.max=personalMaxDay().slice(0,4);year.step='1';
    year.inputMode='numeric';year.dataset.dividendYear='';
    const amount=el('input');amount.type='text';
    amount.setAttribute('min','0');amount.setAttribute('max','999999999999');amount.setAttribute('step','1');
    amount.inputMode='numeric';amount.dataset.numberGroup='won';amount.dataset.dividendAmount='';
    const yearLabel=el('label','귀속연도'),amountLabel=el('label','받은 금액 (원)');
    yearLabel.append(year);amountLabel.append(amount);
    const remove=el('button','삭제');remove.type='button';remove.setAttribute('aria-label','배당 항목 삭제');
    remove.addEventListener('click',()=>{
      const next=row.nextElementSibling?.querySelector('input')||$('personal-dividend-add');
      row.remove();next.focus();
    });
    row.append(yearLabel,amountLabel,remove);$('personal-dividend-rows').append(row);
    globalThis.ERPNumberInput.refresh(row);
    year.value=item?.fiscal_year??'';amount.value=item?.amount??'';
    if(focus)year.focus();
  }
  function readPersonalDividends(){
    const dividends=[],years=new Set();
    for(const row of $('personal-dividend-rows').children){
      const year=row.querySelector('[data-dividend-year]').value;
      const amount=globalThis.ERPNumberInput.raw(row.querySelector('[data-dividend-amount]').value);
      if(!year&&!amount)continue;
      if(!/^\d{4}$/.test(year)||Number(year)<1900||Number(year)>Number(personalMaxDay().slice(0,4))||!/^\d{1,12}$/.test(amount))
        throw new Error('배당의 귀속연도와 받은 금액을 함께 입력해 주세요.');
      const fiscal_year=Number(year);
      if(years.has(fiscal_year))throw new Error('같은 귀속연도의 배당은 한 줄에 입력해 주세요.');
      years.add(fiscal_year);dividends.push({fiscal_year,amount:Number(amount)});
    }
    return dividends;
  }
  function showPersonalOpening(message='',retry=null){
    personalOpenRetry=retry;
    $('personal-editor-read').hidden=!message;
    $('personal-editor-message').textContent=message;
    $('personal-editor-retry').hidden=!retry;
  }
  function stopPersonalOpening(){
    const pending=personalOpening;
    personalOpening=null;
    pending?.run.close();
    showPersonalOpening();
  }
  async function openPersonal(id=null){
    if(!identity||$('dashboard').hidden||personalWrite||$('personal-dialog').open||$('personal-delete-dialog').open)return;
    if(personalOpening){
      // One shared input script, even when changing which record to edit.
      personalOpening.id=id;
      personalOpening.dismissed=false;
      showPersonalOpening('입력 화면을 불러오는 중입니다.');
      return;
    }
    if(connectionsRead)stopConnectionsRead();
    stopPersonalOpening();
    const owner=identity,epoch=personalEpoch;
    const run=readWindow(),pending=personalOpening={id,run};
    const current=()=>personalOpening===pending&&owner===identity&&epoch===personalEpoch&&!$('dashboard').hidden;
    // A newer modal owns focus, even if it closes before the script arrives.
    const yieldToDialog=e=>{
      if(current()&&e.target.closest?.('dialog[open]:not(#personal-dialog)')){
        pending.dismissed=true;
        showPersonalOpening();
      }
    };
    document.addEventListener('focusin',yieldToDialog,true);
    if(!globalThis.ERPNumberInput)showPersonalOpening('입력 화면을 불러오는 중입니다.');
    try{
      const input=await run.wait(amountTool);
      if(!current()||pending.dismissed)return;
      id=pending.id;
      const row=id===null?null:personalRows.find(r=>r.id===id);
      if(id!==null&&!row){showPersonalOpening('출자 기록을 다시 선택해 주세요.');return;}
      resumeDay();
      input.refresh($('personal-form'));
      personalEdit={owner,epoch,id:row?.id||crypto.randomUUID(),revision:row?.updated_at||null,savedDay:row?recordDay(row):null};
      $('personal-joined').max=personalMaxDay();
      personalControls(false);
      $('personal-heading').textContent=row?'출자 기록 수정':'조합 수기 입력';
      $('personal-name').value=row?.coop_name||'';$('personal-amount').value=row?.capital_amount??'';
      $('personal-joined').value=row?.joined_on||'';
      const recorded=$('personal-recorded-date');
      recorded.hidden=!row?.as_of_date;recorded.textContent=row?.as_of_date?'출자금 기준일 '+dateOnly(row.as_of_date):'';
      $('personal-dividend-rows').replaceChildren();
      for(const item of personalDividends(row))addPersonalDividend(item);
      showPersonalOpening();
      personalMessage('personal-form-status');$('personal-dialog').showModal();$('personal-name').focus();
    }catch(error){
      if(current()&&!pending.dismissed)showPersonalOpening(error?.name==='TimeoutError'?
        '입력 화면을 불러오는 시간이 초과됐습니다.':'입력 화면을 불러오지 못했습니다.',{id:pending.id});
    }finally{
      document.removeEventListener('focusin',yieldToDialog,true);
      run.close();
      if(personalOpening===pending)personalOpening=null;
    }
  }
  function openPersonalDelete(row){
    if(!identity||$('dashboard').hidden||personalWrite)return;
    stopPersonalOpening();
    personalDelete={owner:identity,epoch:personalEpoch,id:row.id,revision:row.updated_at};
    personalControls(false);
    $('personal-delete-name').textContent=row.coop_name+' 출자 기록을 삭제할까요?';
    personalMessage('personal-delete-status');$('personal-delete-dialog').showModal();
  }
  const personalCurrent=ctx=>ctx&&ctx.owner===identity&&ctx.epoch===personalEpoch;
  const personalWriteCurrent=op=>personalWrite===op&&personalCurrent(op);
  const personalWriteDialog=op=>op.ctx&&(op.action==='save'&&op.ctx===personalEdit&&$('personal-dialog').open?'personal':
    op.action==='delete'&&op.ctx===personalDelete&&$('personal-delete-dialog').open?'personal-delete':null);
  const personalResultButtons=['personal-write-retry','personal-form-write-retry','personal-delete-write-retry'];
  function hidePersonalWriteUI(){
    $('personal-write-notice').hidden=true;
    $('personal-write-message').textContent='';
    for(const id of personalResultButtons)$(id).hidden=true;
  }
  function paintPersonalWrite(op){
    if(!personalWriteCurrent(op))return;
    const waiting=op.phase!=='unknown',modal=personalWriteDialog(op);
    const text=op.phase==='saving'?(op.action==='delete'?'출자 기록을 삭제하는 중입니다.':'출자 기록을 저장하는 중입니다.'):
      op.phase==='checking'?'출자 기록 처리 결과를 확인하는 중입니다.':'아직 출자 기록 처리 결과를 확인하지 못했습니다.';
    hidePersonalWriteUI();
    personalControls(waiting,true);
    if(modal){
      personalMessage(modal==='personal'?'personal-form-status':'personal-delete-status',text,!waiting);
      $(modal==='personal'?'personal-form-write-retry':'personal-delete-write-retry').hidden=waiting;
    }else{
      $('personal-write-notice').hidden=false;
      $('personal-write-message').textContent=text;
      $('personal-write-retry').hidden=waiting;
    }
  }
  async function requestPersonalWrite(op,rpc,args={}){
    const run=op.run=readWindow();
    try{
      const result=await run.wait(signal=>request(rpc,{p_request_id:op.id,p_expected_user_id:op.owner,...args},signal));
      if(!['applied','conflict','not_applied'].includes(result?.state)||
        (result.state==='applied'&&(!signatureId.test(result.record_id||'')||!['save','delete'].includes(result.action)||
          (op.ctx&&(op.ctx.id!==result.record_id||op.action!==result.action))||
          (result.record!==null&&(!completePersonalRow(result.record)||result.record.id!==result.record_id)))))
        throw new Error('PERSONAL_WRITE_RESPONSE');
      return result;
    }finally{
      run.close();
      if(op.run===run)op.run=null;
    }
  }
  function finishPersonalWrite(op,result){
    if(!personalWriteCurrent(op))return;
    const key=personalWriteKey(op.owner),modal=personalWriteDialog(op);
    try{if(sessionStorage.getItem(key)===op.id)sessionStorage.removeItem(key);}catch(_){}
    personalWrite=null;
    hidePersonalWriteUI();
    if(modal&&result.state==='conflict')op.ctx.conflicted=true;
    personalControls(false);
    if(result.state==='applied'){
      personalRequest++;stopPersonalRead();renderPersonalRead();
      if(scopePreferenceKey)connectionChannel?.postMessage({type:'personal-records',scope:scopePreferenceKey});
      if(op.refreshList)invalidatePersonalRecords();
      else{
        personalRows=personalRows.filter(row=>row.id!==result.record_id);
        if(result.record)personalRows.push(result.record);
        drawPersonal();
      }
      if(modal){
        $(modal+'-dialog').close();
        $('personal-add').focus({preventScroll:true});
      }
      if(op.refreshList)return;
      if(!personalLoaded&&!$('dashboard').hidden&&!document.hidden)void loadPersonal();
      personalMessage('personal-status',result.action==='delete'?'출자 기록을 삭제했습니다.':'출자 기록을 저장했습니다.',false);
      return;
    }
    const target=modal==='personal'?'personal-form-status':modal?'personal-delete-status':'personal-status';
    if(result.state==='conflict'){
      personalMessage(target,'다른 화면에서 기록이 변경됐습니다. 최신 기록을 다시 선택해 주세요.');
      personalRows=[];personalLoaded=false;
      drawPersonal();
      if(!$('dashboard').hidden&&!document.hidden)void loadPersonal();
    }else{
      if(op.refreshList&&!personalLoaded&&!personalReadError&&!$('dashboard').hidden&&!document.hidden)void loadPersonal();
      personalMessage(target,'이전 요청은 반영되지 않았습니다. 내용을 확인하고 다시 시도해 주세요.',false);
    }
  }
  async function confirmPersonalWrite(op){
    if(!personalWriteCurrent(op)||op.phase!=='unknown')return;
    const focused=document.activeElement;
    op.phase='checking';paintPersonalWrite(op);
    try{
      const result=await requestPersonalWrite(op,'coopco_check_personal_write');
      finishPersonalWrite(op,result);
    }catch(_){
      if(!personalWriteCurrent(op))return;
      op.phase='unknown';paintPersonalWrite(op);
      if(op.refreshList&&!personalLoaded&&!personalReadError&&!$('dashboard').hidden&&!document.hidden)void loadPersonal();
      if(personalResultButtons.some(id=>$(id)===focused)&&document.activeElement===document.body)
        personalResultButtons.map($).find(el=>!el.hidden)?.focus({preventScroll:true});
    }
  }
  function resumePersonalWrite(){
    if(!identity||personalWrite)return;
    let id;
    try{id=sessionStorage.getItem(personalWriteKey(identity));}catch(_){}
    if(!id||!signatureId.test(id))return;
    const op=personalWrite={id,owner:identity,epoch:personalEpoch,phase:'unknown'};
    void confirmPersonalWrite(op);
  }
  async function beginPersonalWrite(action,ctx,values){
    const op=personalWrite={id:crypto.randomUUID(),owner:ctx.owner,epoch:ctx.epoch,ctx,action,phase:'saving'};
    try{sessionStorage.setItem(personalWriteKey(op.owner),op.id);}catch(_){}
    paintPersonalWrite(op);
    try{
      const result=await requestPersonalWrite(op,'coopco_apply_personal_write',{
        p_action:action,p_id:ctx.id,p_updated_at:ctx.revision,p_coop_name:null,p_capital_amount:null,p_joined_on:null,p_dividends:null,...values
      });
      finishPersonalWrite(op,result);
    }catch(_){
      if(!personalWriteCurrent(op))return;
      op.phase='unknown';void confirmPersonalWrite(op);
    }
  }
  for(const id of personalResultButtons)$(id).addEventListener('click',()=>{if(personalWrite)void confirmPersonalWrite(personalWrite);});
  $('personal-joined').max=today;
  function resumeDay(){
    if(!document.hidden&&syncDay()&&identity&&!$('dashboard').hidden){
      drawDividends(false);
      if(tab==='history'||tab==='schedule')showActivity();
    }
  }
  window.addEventListener('focus',resumeDay);
  document.addEventListener('visibilitychange',resumeDay);
  for(const event of ['focusin','input'])document.addEventListener(event,e=>{
    if(e.target.matches?.('#personal-joined,[data-dividend-year],#report-year'))resumeDay();
  },true);
  $('personal-dividend-add').addEventListener('click',()=>{if(!personalBusy&&personalCurrent(personalEdit))addPersonalDividend(null,true);});
  $('personal-add').addEventListener('click',()=>void openPersonal());
  $('personal-editor-retry').addEventListener('click',()=>{
    if(personalOpenRetry)void openPersonal(personalOpenRetry.id);
  });
  $('personal-cancel').addEventListener('click',()=>$('personal-dialog').close());
  $('personal-delete-cancel').addEventListener('click',()=>$('personal-delete-dialog').close());
  for(const id of ['personal-dialog','personal-delete-dialog'])$(id).addEventListener('cancel',e=>{if(personalBusy)e.preventDefault();});
  $('personal-dialog').addEventListener('close',()=>{
    if($('personal-dialog').open)return;
    personalEdit=null;$('personal-form').reset();$('personal-dividend-rows').replaceChildren();
    $('personal-recorded-date').hidden=true;$('personal-recorded-date').textContent='';personalMessage('personal-form-status');
    if(personalWrite)paintPersonalWrite(personalWrite);
  });
  $('personal-delete-dialog').addEventListener('close',()=>{
    if($('personal-delete-dialog').open)return;
    personalDelete=null;$('personal-delete-name').textContent='';personalMessage('personal-delete-status');
    if(personalWrite)paintPersonalWrite(personalWrite);
  });
  $('personal-form').addEventListener('submit',async e=>{
    e.preventDefault();
    const ctx=personalEdit;
    if(personalWrite||ctx?.conflicted||!personalCurrent(ctx))return;
    const name=$('personal-name').value.trim(),raw=globalThis.ERPNumberInput.raw($('personal-amount').value);
    const joined=$('personal-joined').value||null;
    if(!name||!/^\d{1,12}$/.test(raw)){
      personalMessage('personal-form-status','조합명과 현재 출자금을 확인해 주세요.');return;
    }
    let dividends;
    try{dividends=readPersonalDividends();}
    catch(err){personalMessage('personal-form-status',err.message);return;}
    await beginPersonalWrite('save',ctx,{p_coop_name:name,p_capital_amount:Number(raw),p_joined_on:joined,p_dividends:dividends});
  });
  $('personal-delete-confirm').addEventListener('click',async()=>{
    const ctx=personalDelete;
    if(personalWrite||ctx?.conflicted||!personalCurrent(ctx))return;
    await beginPersonalWrite('delete',ctx);
  });
  function dateOnly(value) {
    if(!value) return '';
    if(/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const date=new Date(value);
    return Number.isFinite(+date)?new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(date):'';
  }
  function record(label,detail,tail) {
    const item=el('div',undefined,'record'); item.append(el('strong',label),el('p',detail));
    if (tail) item.append(tail);
    return item;
  }
  function listInto(node,items,empty) {
    node.replaceChildren(...(items.length ? items : [el('p',empty)]));
  }
  function keepEqualChildren(root,items) {
    if(items.length===root.childElementCount&&items.every((node,i)=>node.isEqualNode(root.children[i])))return;
    root.replaceChildren(...items);
  }
  function syncCoopCards(root,cards,roll) {
    const previous=[...root.children];
    const suspendRemoved=()=>{
      for(const card of previous)if(!card.isConnected){
        plantWidgets.get(card.querySelector('[data-shared-plant]'))?.suspend();
      }
    };
    if(!roll){root.replaceChildren(...cards);suspendRemoved();return;}
    const byKey=new Map(previous.map(card=>[card.dataset.coopKey,card]));
    const skeleton=card=>{
      const clone=card.cloneNode(true);
      clone.querySelectorAll('[data-scope-amount]').forEach(value=>{
        value.replaceChildren();
        if(value.hasAttribute('data-energy-value'))value.removeAttribute('title');
      });
      clone.querySelectorAll('[data-shared-plant]').forEach(value=>value.replaceChildren());
      return clone;
    };
    const current=cards.map(card=>{
      const prior=byKey.get(card.dataset.coopKey);
      if(!prior||!skeleton(prior).isEqualNode(skeleton(card)))return card;
      const fresh=card.querySelectorAll('[data-scope-amount]');
      prior.querySelectorAll('[data-scope-amount]').forEach((amount,i)=>updateAmount(amount,fresh[i].textContent,true,
        amount.hasAttribute('data-energy-value')?fresh[i].getAttribute('title'):undefined));
      return prior;
    });
    if(current.length!==root.childElementCount||current.some((node,i)=>node!==root.children[i]))root.replaceChildren(...current);
    suspendRemoved();
  }
  function mini(pairs) {
    const list=el('dl',undefined,'mini');
    for (const [label,value,exact] of pairs) {
      const card=el('div'),amount=el('dd',value);
      if(exact!==undefined){amount.dataset.energyValue='';setExactEnergy(amount,exact);highlightEnergyUnit(amount);}
      card.append(el('dt',label),amount);list.append(card);
    }
    return list;
  }
  function metric(title,value,sub) {
    const card=el('div',undefined,'panel metric');
    card.append(el('h2',title),el('div',value,'value'));
    if(sub) card.append(el('p',sub,'metric-sub'));
    return card;
  }
  function financialSection(title,items) {
    const section=el('section',undefined,'financial-section');
    const list=el('div',undefined,'record-list');
    listInto(list,items,'표시할 내역이 없습니다.');
    section.append(el('h3',title),list);
    return section;
  }
  function externalDividends(coop){
    const ledger=(coop.ledger_items||[]).filter(r=>r.category==='배당');
    if(ledger.length)return ledger.map(r=>({net_amount:r.amount,tx_date:r.tx_date}));
    return coop.dividend_amount!=null?[{net_amount:coop.dividend_amount,fiscal_year:coop.dividend_year}]:[];
  }
  function pointBreakdown(coop) {
    const parts=[];
    if(Number(coop.points_settling)>0)parts.push('정산 중 '+n(coop.points_settling,'P'));
    if(Number(coop.points_review)>0)parts.push('정정 필요 '+n(coop.points_review,'P'));
    return parts.length?'미지급 중 '+parts.join(' · '):'';
  }
  function financial(coops,personal=[],showCapital=true,dividendsComplete=true) {
    const verified=coops.flatMap(coop=>(coop.source_type==='external_excel'?
      externalDividends(coop):(coop.dividend_history||[]))
      .map(row=>({...row,coop_name:coop.display_name,linked:coop.source_type!=='external_excel'})));
    const entered=personal.flatMap(coop=>personalDividends(coop).map(row=>(
      {fiscal_year:row.fiscal_year,net_amount:row.amount,coop_name:coop.coop_name,personal:true})));
    const chronology=r=>Number(r.fiscal_year||String(r.tx_date||'').slice(0,4))||0;
    const dividendItems=[...verified,...entered].sort((a,b)=>chronology(b)-chronology(a)).map(r=>{
      const label=r.coop_name+' · '+(r.tx_date||(r.fiscal_year ? r.fiscal_year+'년 귀속' : '귀속연도 미기록'))+
        (r.personal?' · 본인 입력':'');
      const paidDay=paidDividendDay(r);
      const paid=!r.linked||Boolean(paidDay);
      const state=paid?(r.linked?' · 지급 '+paidDay:''):' · '+({FAILED:'지급 실패',HELD:'지급 보류',CANCELED:'지급 취소',
        FILE_EXPORTED:'이체 파일 생성',NOT_READY:'확정'}[r.payment_status]||'지급 예정');
      const plus=paid&&Number(r.net_amount)>0;
      const item=record('배당',label+state,el('strong',(plus?'+':'')+n(r.net_amount,'원'),plus?'amount-plus':''));
      if(!r.personal){
        const parts=[['출자배당',r.capital_dividend_gross],['이용고배당',r.usage_dividend_gross]]
          .filter(([,value])=>value!=null&&value!==''&&Number.isFinite(Number(value)));
        if(parts.length)item.append(el('p',parts.map(([name,value])=>name+' '+n(value,'원')).join(' · ')+' (세전)','dividend-breakdown'));
      }
      return item;
    });
    const unpaid=coops.filter(c=>c.source_type!=='external_excel'&&Number(c.points)>0)
      .map(c=>record('미지급 '+n(c.points,'P'),[c.display_name,pointBreakdown(c)].filter(Boolean).join(' · ')));
    const payouts=coops.flatMap(c=>(c.point_payouts||[]).map(r=>({...r,coop:c.display_name})))
      .sort((a,b)=>String(b.paid_on).localeCompare(String(a.paid_on)));
    return [
      ...(showCapital?[financialSection('출자 내역',coops.flatMap(coop=>coop.source_type==='external_excel'?
        (coop.ledger_items||[]).filter(r=>['출자','증좌','감좌','환급'].includes(r.category)).map(r=>
          record(r.category+' '+n(r.amount,'원'),coop.display_name+' · '+r.tx_date)):
        (coop.capital_history||[]).map(r=>record((Number(r.amount)<0?'출자금 차감 ':'출자 ')+n(r.amount,'원'),coop.display_name+' · '+(r.deposit_date||'일자 미기록'),
          r.refund_paid!=null?el('strong','실지급 '+n(r.refund_paid,'원')):null))))]:[]),
      ...(dividendsComplete||dividendItems.length?[financialSection('배당 내역',dividendItems)]:[]),
      ...(unpaid.length?[financialSection('미지급 활동포인트',unpaid)]:[]),
      ...(payouts.length?[financialSection('활동포인트 지급 내역',payouts.map(r=>
        record('지급 '+n(r.amount,'원'),r.coop+' · '+r.paid_on+(Number(r.review_points)>0?' · 지급액 중 정정 필요 '+n(r.review_points,'원'):''))))]:[]),
      ...fundingHistory(coops)
    ];
  }
  function closeCoopDetails(){
    detailsCoop='';
    if($('details').open)$('details').close();
    $('details-title').textContent='';
    $('details-content').replaceChildren();
  }
  function drawCoopDetails(){
    if(!$('details').open)return;
    const current=rows.find(item=>String(item.coop_id)===detailsCoop);
    if(!identity||$('dashboard').hidden||!current){closeCoopDetails();return;}
    const content=$('details-content');
    $('details-title').textContent=current.display_name;
    if(content.contains(document.activeElement))$('details').querySelector('form button').focus();
    const busy=$('dashboard').getAttribute('aria-busy')==='true';
    if(busy||scopeRetry){
      const message=el('p',busy?'조회 범위를 확인하는 중입니다.':$('scope-error-message').textContent);
      message.setAttribute('role','status');
      content.replaceChildren(message);
      if(!busy){
        const retry=el('button','다시 시도');retry.type='button';
        retry.addEventListener('click',()=>{if(scopeRetry)void refreshScope(scopeRetry);});
        content.append(retry);
      }
      return;
    }
    listInto(content,financial([current]),'표시할 내역이 없습니다.');
  }
  function fundingHistory(coops){
    const funds=coops.filter(funded);
    if(!funds.length)return [];
    const contracts=funds.flatMap(coop=>(coop.funding_contracts||[]).map(f=>{
      const detail=[coop.display_name,fundingStatus[f.status],f.start_date&&'입금 '+f.start_date,
        '만기 '+f.maturity_date,'연 '+n(f.annual_rate_pct,'%'),fundingMethods[f.repayment_method],fundingCycles[f.payout_cycle]].filter(Boolean);
      const row=record(f.product_name,detail.join(' · '),el('strong','잔여 원금 '+fundingMoney(f.remaining_principal),'funding-line'));
      if(f.cumulative_interest_net!=null)row.append(el('p','누적 수령이자 '+fundingMoney(f.cumulative_interest_net)));
      if(f.fiscal_year_interest_net!=null&&f.interest_fiscal_year)row.append(el('p',f.interest_fiscal_year+'년 수령이자 '+fundingMoney(f.fiscal_year_interest_net)));
      return row;
    }));
    const kinds={interest:'이자 지급',installment:'회차 상환',principal:'원금 상환',early_cancel:'중도해지 정산'};
    const payments=funds.flatMap(coop=>(coop.funding_payments||[]).map(p=>{
      const row=record(kinds[p.payment_kind],coop.display_name+' · '+p.product_name+' · '+p.payment_date,
        el('strong','실수령 '+fundingMoney(p.net_amount),'funding-line'));
      row.append(el('p','원금 '+fundingMoney(p.principal_paid)+' · 세전 이자 '+fundingMoney(p.gross_interest)+
        ' · 국세 '+fundingMoney(p.national_income_tax)+' · 지방소득세 '+fundingMoney(p.local_income_tax)+
        (Number(p.prior_interest_deduction)>0?' · 기지급 이자 차감 '+fundingMoney(p.prior_interest_deduction):'')));
      return row;
    }));
    return [financialSection('시민펀딩 약정',contracts),...(payments.length?[financialSection('시민펀딩 지급 내역',payments)]:[])];
  }
  function noticeRecord(coop,row) {
    const item=el('div',undefined,'record notice-record');
    item.append(el('strong',row.title,'notice-title'),decorate(el('p',coop.display_name,'notice-coop coop-tag'),coop),
      docLink(coop,row,'문서 보기'));
    return item;
  }
  function documentOrigin(coop){
    if(Object.hasOwn(coop,'document_origin'))return coop.document_origin===coop.portal_origin&&allowedOrigins.has(coop.document_origin)?coop.document_origin:null;
    return allowedOrigins.has(coop.portal_origin)?coop.portal_origin:null; // old RPC payload during a rollback
  }
  // Resolve activity rows inside a single cooperative. A repeated item can
  // be displayed once, but two conflicting versions are not a valid snapshot.
  function activityRows(source,kind){
    const legacy=kind==='legacy';
    if(!Array.isArray(source))return null;
    const seen=new Map();
    for(const row of source){
      if(!row||typeof row.title!=='string'||!row.title.trim())return null;
      let key=row.id;
      if(kind==='notices'){
        if(!signatureId.test(row.id)||typeof row.doc_type!=='string')return null;
        if(row.doc_type!=='NOTICE')continue;
      }else{
        const day=legacy?row.event_date:row.day;
        if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day))||
           new Date(day).toISOString().slice(0,10)!==day||!String(row.id??'').trim())return null;
        // Old dashboards used the notice ID for every session of a course.
        key=[row.category,row.id,legacy?day:''].join(':');
      }
      if(seen.has(key)&&JSON.stringify(row)!==JSON.stringify(seen.get(key)))return null;
      seen.set(key,row);
    }
    return [...seen.values()];
  }
  function noticeItems(coop){
    if(coop.source_type==='external_excel'||!Object.hasOwn(coop,'notices'))return [];
    const notices=activityRows(coop.notices,'notices');
    return notices?notices.map(row=>noticeRecord(coop,row)):
      [el('p',coop.display_name+' 공지를 불러오지 못했습니다.')];
  }
  function scheduleRows(coop){
    if(coop.source_type==='external_excel')return [];
    const legacy=!Object.hasOwn(coop,'portal_schedule');
    if(legacy&&!Object.hasOwn(coop,'schedule'))return [];
    const source=activityRows(legacy?coop.schedule:coop.portal_schedule,legacy?'legacy':'schedule');
    if(!source)return null;
    const events=legacy?source.map(row=>({...row,day:row.event_date,notice_id:row.id})):source;
    const widgets=window.CoopMemberPortalWidgets;
    return widgets?widgets.currentSchedule(events,today):events;
  }
  function scheduleItems(coops,filter){
    const widgets=window.CoopMemberPortalWidgets,errors=[];
    const items=coops.flatMap(coop=>{
      const events=scheduleRows(coop);
      if(!events){
        if(!filter)errors.push(el('p',coop.display_name+' 일정을 불러오지 못했습니다.'));
        return [];
      }
      return (filter?events.filter(filter):events).map(row=>({coop,row}));
    });
    if(!items.length)return errors;
    if(!widgets)return [el('p','조합 일정을 불러오지 못했습니다.')];
    const list=el('ol',null,'member-widget-schedule');
    list.append(...items.sort((a,b)=>widgets.dateOrder(a.row,b.row))
      .map(({coop,row})=>widgets.scheduleItem(row,{origin:documentOrigin(coop),coopName:coop.display_name})));
    return [list,...errors];
  }
  function changePlantVisibility(visible){
    for(const node of $('coops').querySelectorAll('[data-shared-plant]')){
      const widget=plantWidgets.get(node);
      if(!visible||node.parentElement.hidden)widget?.suspend();
      else if(!node.querySelector('.member-widget-retry'))void widget?.resume();
    }
  }
  function drawPlantWidgets(){
    const widgets=window.CoopMemberPortalWidgets;
    if(!widgets)return;
    for(const node of $('coops').querySelectorAll('[data-shared-plant]')){
      const id=node.parentElement.dataset.coopKey, owner=identity;
      const coop=rows.find(x=>String(x.coop_id)===id);
      if(!coop?.plant_overview?.count||!energy(coop)||coop.source_type==='external_excel')continue;
      let widget=plantWidgets.get(node);
      if(!widget){
        const card=el('section');
        node.append(card);
        widget=widgets.createPlantCard(card,{
          isCurrent:()=>!!owner&&identity===owner&&!document.hidden&&!connectionAmountsMasked&&!$('dashboard').hidden
            &&rows.some(x=>String(x.coop_id)===id&&energy(x)&&x.source_type!=='external_excel'),
          async loadDetails(signal){
            const result=await request('coopco_get_connected_plant_details',{p_coop:id},signal);
            if(result?.coop_id!==id)throw Error('COOPCO_PLANT_SCOPE');
            return result.plants?.rows;
          }
        });
        plantWidgets.set(node,widget);
      }
      widget.update(coop.plant_overview,String(owner)+':'+id,coop.display_name);
    }
  }
  document.addEventListener('visibilitychange',()=>changePlantVisibility(
    !document.hidden&&!connectionAmountsMasked&&!$('dashboard').hidden));
  function showActivity() {
    if(syncDay())drawDividends(false);
    renderPersonalRead();
    if(tab==='promo') return renderPromo();
    const visible=rows.filter(x=>!selectedCoop||x.coop_id===selectedCoop);
    let items;
    if (tab==='schedule') {
      items=scheduleItems(visible);
    } else if (tab==='notices') {
      items=visible.flatMap(noticeItems);
    } else {
      const complete=personalLoaded||!!selectedCoop&&!selectedCoop.startsWith('personal:');
      items=financial(visible,personalRows.filter(row=>!selectedCoop||personalKey(row)===selectedCoop),
        !personalOnly&&!selectedCoop.startsWith('personal:'),complete);
      if(!complete&&!items.length)return keepEqualChildren($('activity'),[]);
    }
    keepEqualChildren($('activity'),items.length?items:[el('p','표시할 내역이 없습니다.')]);
  }
  function drawScheduleSummary(){
    const metric=$('schedule-metric');
    if(!metric)return;
    const schedules=rows.map(scheduleRows);
    metric.querySelector('.metric-sub').textContent='일정 · 할 일 '+(schedules.includes(null)
      ?'확인 필요':n(schedules.reduce((sum,events)=>sum+events.length,0),'건'));
    const urgent=scheduleItems(rows,row=>['총회','대의원총회'].includes(row.category));
    $('urgent').hidden=!urgent.length;
    keepEqualChildren($('urgent-list'),urgent);
  }
  function draw({roll=false}={}) {
    syncDay(true);
    const mixed=rows.some(funded);
    const metricSpecs=[
      ['capital-metric',mixed?'출자 · 펀딩':'총 출자금',null,true],
      ['dividend-metric',mixed?'누적 배당 · 펀딩 이자':'누적 배당',null,mixed],
      ['points-metric','활동포인트',n(total(rows,'points'),'P'),false],
      ['schedule-metric','가입 조합',n(rows.length,'곳'),true]
    ];
    for(const [id,title,value,showSub] of metricSpecs){
      let card=$(id);
      if(!card){card=metric(title,value??'',' ');card.id=id;$('metrics').append(card);}
      const heading=card.querySelector('h2'),sub=card.querySelector('.metric-sub');
      if(heading.textContent!==title)heading.textContent=title;
      sub.hidden=!showSub;
      if(!showSub)sub.replaceChildren();
      if(value!==null)updateAmount(card.querySelector('.value'),value,roll);
    }
    drawScheduleSummary();
    const solar=rows.filter(energy), sun=document.querySelector('.sun'),bar=$('general-report-banner');
    sun.hidden=!solar.length||personalOnly;
    bar.hidden=!!solar.length||personalOnly;
    (solar.length?sun:bar).append($('report-open'));
    const gen=[
      energyPair('함께 만든 햇빛 전기',generationTotal(solar,'estimated_kwh')),
      ['온실가스 감축',n(generationTotal(solar,'estimated_co2_kg'),' kg CO₂')],
      ['소나무 식재 환산',trees(generationTotal(solar,'estimated_trees'))]
    ];
    const amounts=$('generation').querySelectorAll('dd');
    if(!solar.length)$('generation').replaceChildren();
    else if(amounts.length!==gen.length)$('generation').replaceChildren(mini(gen));
    else gen.forEach(([,value,exact],i)=>updateAmount(amounts[i],value,roll,exact));
    syncCoopCards($('coops'),rows.map(coop=>{
      const card=decorate(el('article',undefined,'panel coop-card'),coop);
      card.dataset.coopKey=String(coop.coop_id);
      const actions=el('div',undefined,'actions'), detail=el('button','요약 내역');
      detail.addEventListener('click',()=>{
        const current=rows.find(item=>String(item.coop_id)===card.dataset.coopKey);
        if(!identity||$('dashboard').hidden||!current)return;
        detailsCoop=card.dataset.coopKey;
        $('details-title').textContent=current.display_name;
        $('details').showModal();
        drawCoopDetails();
        checkFinancialSnapshot();
      });
      const uploaded=coop.source_type==='external_excel';
      const open=portalLink('포털 바로 열기 ↗',coop.portal_origin,'/membermanage.html');
      open.classList.add('button-link','primary');
      actions.append(detail);
      if(!uploaded)actions.append(open);
      const head=el('div',undefined,'coop-card-head');
      head.append(el('h3',coop.display_name),el('span',uploaded?'엑셀 · '+coop.as_of_date+' 기준':'실시간 연동',uploaded?'badge':'badge live'));
      if(isSocial(coop))head.append(el('span','배당 없음','badge funding-line'));
      const meta=[coop.member_number&&'조합원번호 '+coop.member_number,coop.join_date&&'가입 '+dateOnly(coop.join_date)].filter(Boolean);
      const chips=el('div',undefined,'actions');
      if(!uploaded&&energy(coop)){
        const parts=energyParts(coop.estimated_kwh);
        const chip=el('span','햇빛 '+(parts?.text ?? '0 kWh'),'mini-chip');
        chip.dataset.scopeAmount='';chip.dataset.energyValue='';
        setExactEnergy(chip,exactEnergy(parts));highlightEnergyUnit(chip);chips.append(chip);
      }
      card.append(head,badges(coop));
      if(meta.length) card.append(el('p',meta.join(' · '),'coop-meta'));
      if(uploaded)card.append(el('p',coop.as_of_date+' 기준 해당 조합이 등록한 요약 자료이며, 이후 변동은 해당 조합 사무국에 확인해 주세요.','coop-meta'));
      const measures=[];
      if(coop.capital_amount!=null)measures.push(['출자금',fundingMoney(coop.capital_amount)]);
      if(!isSocial(coop)&&Number(coop.dividend_amount)>0)measures.push(['최근 배당',fundingMoney(coop.dividend_amount)]);
      if(funded(coop)&&coop.funding_balance!=null)measures.push(['펀딩 잔여 원금',fundingMoney(coop.funding_balance)]);
      if(interest(coop)&&coop.funding_interest_net!=null)measures.push(['누적 펀딩 이자(세후)',fundingMoney(coop.funding_interest_net)]);
      if(!uploaded)measures.push(['활동포인트',n(coop.points,'P')]);
      if(!uploaded&&Number(coop.legacy_points))measures.push(['기존 포인트',n(coop.legacy_points,'P')]);
      if(uploaded&&energy(coop))measures.push(energyPair('발전량',coop.estimated_kwh,coop.estimated_kwh==null?'미기재':'0 kWh'));
      card.append(mini(measures));
      const breakdown=!uploaded&&pointBreakdown(coop);
      if(breakdown)card.append(el('p',breakdown,'coop-meta'));
      if(funded(coop)&&coop.funding_as_of_date&&coop.funding_as_of_date!==coop.as_of_date)
        card.append(el('p','펀딩 · '+coop.funding_as_of_date+' 기준','coop-meta'));
      if(chips.childElementCount)card.append(chips);
      if(!uploaded&&energy(coop)&&coop.plant_overview?.count){
        const placeholder=el('div');placeholder.dataset.sharedPlant='';card.append(placeholder);
      }
      card.append(actions);
      card.querySelectorAll('dd').forEach(amount=>amount.dataset.scopeAmount='');
      return card;
    }),roll);
    const filterCards=val=>{
      memberFilter=val;
      for(const card of $('coops').children)card.hidden=!!val&&card.dataset.sector!==val;
    };
    filterCards(chips($('member-sectors'),rows,'sector',memberFilter,filterCards));
    drawPlantWidgets();
    const priorFilter=selectedCoop;
    drawCoopFilter(true);
    // Preserve the mounted news view unless the selected cooperative disappeared.
    if(!roll||tab!=='promo'||priorFilter!==selectedCoop)showActivity();
    drawPersonal(false,roll);
  }
  function drawCoopFilter(confirmed=false){
    if(connectionAmountsMasked&&!confirmed)return;
    const choices=[...rows.map(x=>[x.coop_id,x.display_name]),...(tab==='history'?
      personalRows.slice().sort(comparePersonal).map(row=>[personalKey(row),row.coop_name+' (본인 입력)']):[])];
    if (selectedCoop&&!choices.some(([id])=>id===selectedCoop)&&
        !(tab==='history'&&!personalLoaded&&selectedCoop.startsWith('personal:'))) selectedCoop='';
    const filter=$('coop-filter'), restore=filter.contains(document.activeElement);
    const focused=restore?document.activeElement.dataset.coop:'';
    keepEqualChildren(filter,[['','전체'],...choices].map(([value,label])=>{
      const b=el('button',label,'filter-chip'); b.type='button';b.dataset.coop=value;
      b.setAttribute('aria-pressed',String(selectedCoop===value));return b;
    }));
    if(tab!=='promo')filter.hidden=false;
    if(restore) [...filter.children].find(b=>b.dataset.coop===focused)?.focus({preventScroll:true});
    if(restore&&focused&&![...filter.children].some(b=>b.dataset.coop===focused))filter.firstElementChild?.focus({preventScroll:true});
  }
  function drawPartners(items) {
    $('partners').hidden=!items.length;
    $('partners-list').replaceChildren(...items.map(p=>{
      const card=el('article',undefined,'panel coop-card');
      decorate(card,p);card.append(badges(p),el('h3',p.display_name));
      if (p.short_summary) card.append(el('p',p.short_summary));
      if (p.min_share_note) card.append(el('p',p.min_share_note));
      if (p.join_url) {
        const origin=allowedOrigins.has(p.portal_origin)&&p.join_url===p.portal_origin+'/signup.html'?p.portal_origin:null;
        if(origin){
          const action=link('가입 안내',origin,signupPath(p));
          action.dataset.signupCoop=p.coop_id;
          card.append(action);
        }
      }
      return card;
    }));
    function filter(){
      [...$('partners-list').children].forEach((card,i)=>{
        card.hidden=!!((partnerSector&&sector(items[i])!==partnerSector)||(partnerRegion&&items[i].region_label!==partnerRegion));
      });
      showPartnersRead(items.length&&!$('partners-list').querySelector('article:not([hidden])')?'조건에 맞는 협동조합이 없습니다.':'');
    }
    partnerSector=chips($('partner-sectors'),items,'sector',partnerSector,v=>{partnerSector=v;filter();});
    partnerRegion=chips($('partner-regions'),items,'region',partnerRegion,v=>{partnerRegion=v;filter();});
    filter();
  }
  function stopPartnersRead(){
    const run=partnersRead;
    partnersRead=null;
    run?.close();
  }
  function showPartnersRead(message='',retry=false){
    $('partners-read-message').textContent=message;
    $('partners-read').hidden=!message;
    $('partners-read-retry').hidden=!retry;
  }
  async function loadPartners(){
    // The partner directory is independent of family/organization filters.
    // clearPrivate cancels this read before switching identities.
    if(!identity||partnersRead)return;
    partnersCheckedAt=0;
    const owner=identity,run=partnersRead=readWindow(), visible=!$('partners').hidden;
    const current=()=>owner===identity&&partnersRead===run;
    // Discard handlers tied to the last response. They would otherwise
    // replace a read error and its retry with an empty-filter message.
    for(const id of ['partner-sectors','partner-regions']){
      $(id).replaceChildren();
      $(id).hidden=true;
    }
    $('partners-list').replaceChildren();
    // Initial loading is independent of the dashboard; keep an already-open
    // section in place while its own retry is in flight.
    showPartnersRead(visible?'조합 목록을 불러오는 중입니다.':'');
    try{
      const order=++signupReadOrder;
      const items=await run.wait(signal=>request('coopco_list_partner_coops',undefined,signal));
      if(!current())return;
      if(!Array.isArray(items)||items.some(p=>typeof p?.display_name!=='string'))throw new Error('PORTAL_PARTNERS_RESPONSE');
      showPartnersRead();
      acceptPortals(items.map(c=>c.portal_origin),directoryOrigins);
      drawPartners(items.map(row=>syncSignupChoice(row,row.portal_origin,order)));
      partnersCheckedAt=performance.now();
      if(promoListState==='ready'){
        const synced=promoItems.map(row=>syncSignupChoice(row,row.post_coop_portal_origin));
        if(synced.some((row,i)=>row!==promoItems[i])){promoItems=synced;renderPromo();}
      }
    }catch(error){
      if(!current())return;
      $('partners').hidden=false;
      showPartnersRead(error?.name==='TimeoutError'?'조합 목록 조회 시간이 초과됐습니다.':'조합 목록을 불러오지 못했습니다.',true);
    }finally{
      run.close();
      if(partnersRead===run)partnersRead=null;
    }
  }
  $('partners-read-retry').addEventListener('click',()=>{
    if(!partnersRead&&!$('partners-read-retry').hidden)void loadPartners();
  });
  function showConnectionsRead(message='',retry=false,label='다시 조회') {
    $('connections-read').hidden=!message;
    $('connections-read-message').textContent=message;
    const button=$('connections-read-retry');
    button.textContent=label;
    button.hidden=!retry;
  }
  function markConnectionsStale() {
    if($('connections').hidden||connectionForm?.owner!==identity)return;
    connectionForm.stale=true;
    $('save-connections').disabled=true;
    if(!connectionWrite)showConnectionsRead('다른 탭에서 연결이 바뀌었습니다. 최신 상태를 다시 조회해 주세요.',true);
  }
  function connectionChanges() {
    if($('connections').hidden||connectionForm?.owner!==identity)return null;
    const before=connectionForm.baseline;
    return new Map([...$('connection-list').querySelectorAll('input[name="coop"]')]
      .filter(input=>input.checked!==(before[input.value]==='active'))
      .map(input=>[input.value,{before:before[input.value],checked:input.checked}]));
  }
  function stopConnectionsRead() {
    const run=connectionsRead;
    connectionsRead=null;
    run?.close();
    showConnectionsRead();
  }
  const validConnectionRows=items=>Array.isArray(items)&&
    !items.some(c=>typeof c?.coop_id!=='string'||typeof c.display_name!=='string');
  async function readConnections(signal){
    const items=await request('coopco_discover_my_coops',undefined,signal);
    if(!validConnectionRows(items))throw new Error('CONNECTIONS_LIST_RESPONSE');
    return items;
  }
  function setConnectionWriteLock(locked,waiting=false){
    const form=$('connections-form');
    form.setAttribute('aria-busy',String(waiting));
    form.querySelector('fieldset').disabled=locked;
    if(locked)$('save-connections').disabled=true;
    $('connection-later').disabled=locked;
    $('connections-back').disabled=waiting;
    $('personal-view').disabled=locked;
  }
  function showConnectionWrite(operation,failed=false){
    const phase=operation.phase;
    setConnectionWriteLock(true,phase!=='unknown');
    showConnectionsRead(phase==='saving'?'연결 설정을 저장하는 중입니다.':
      phase==='checking'?'연결 저장 결과를 확인하는 중입니다.':
      failed?'아직 연결 저장 결과를 확인하지 못했습니다.':'이전 연결 저장 결과를 먼저 확인해 주세요.',
      phase==='unknown','결과 다시 확인');
  }
  const connectionWriteCurrent=operation=>connectionWrite===operation&&operation.owner===identity;
  async function requestConnectionWrite(operation,rpc,args){
    const run=operation.run=readWindow();
    try{
      const result=await run.wait(signal=>request(rpc,{...args,p_expected_user:operation.owner},signal));
      if(!['applied','conflict','not_applied'].includes(result?.state)||!validConnectionRows(result.connections))
        throw new Error('CONNECTION_WRITE_RESPONSE');
      return result;
    }finally{
      run.close();
      if(operation.run===run)operation.run=null;
    }
  }
  function finishConnectionWrite(operation,result,revision){
    if(!connectionWriteCurrent(operation))return;
    const key=connectionWriteKey(operation.owner);
    try{if(sessionStorage.getItem(key)===operation.id)sessionStorage.removeItem(key);}catch(_){}
    connectionWrite=null;
    const applied=result.state==='applied';
    const fresh=revision===connectionRevision;
    finishSignatureScopeChange(operation,applied);
    if(applied||!operation.form||operation.form!==connectionForm){
      // The previous selection is obsolete. Keep it locked until the new view is ready.
      connectionsBack=null;
      setConnectionWriteLock(true,true);
      const task=load(fresh?result.connections:null),turn=sequence;
      if(!operation.form)void task.then(()=>{
        if(operation.owner===identity&&turn===sequence&&!$('status').textContent)
          status(applied?'이전 연결 변경이 반영되었습니다.':'이전 연결 변경은 반영되지 않았습니다.');
      });
      return;
    }
    setConnectionWriteLock(false);
    if(result.state==='conflict'||operation.form.stale||!fresh){
      markConnectionsStale();
    }else{
      // Only carry choices whose baseline did not change on the server.
      const changes=connectionChanges();
      connections(result.connections,changes,restoreArrivalTarget(operation.form,result.connections));
      showConnectionsRead('이전 연결 변경은 반영되지 않았습니다. 선택을 확인하고 다시 저장해 주세요.');
    }
    if(operation.back)void goBackFromConnections();
  }
  async function confirmConnectionWrite(operation){
    if(!connectionWriteCurrent(operation)||operation.phase!=='unknown')return;
    const revision=connectionRevision;
    const restoreFocus=document.activeElement===$('connections-read-retry');
    operation.phase='checking';
    showConnectionWrite(operation);
    try{
      const result=await requestConnectionWrite(operation,'coopco_check_consent_change',{p_request_id:operation.id});
      finishConnectionWrite(operation,result,revision);
    }catch(_){
      if(!connectionWriteCurrent(operation))return;
      operation.phase='unknown';
      showConnectionWrite(operation,true);
      if(restoreFocus&&document.activeElement===document.body)$('connections-read-retry').focus({preventScroll:true});
    }
  }
  function resumeConnectionWrite(){
    let id;
    try{id=sessionStorage.getItem(connectionWriteKey(identity));}catch(_){}
    if(!id||!signatureId.test(id))return false;
    const operation=connectionWrite=signatureScopeChange={id,owner:identity,form:null,phase:'unknown'};
    $('connections-back').hidden=true;
    $('personal-entry').hidden=true;
    view('connections');
    status();
    void confirmConnectionWrite(operation);
    return true;
  }
  function restoreArrivalTarget(form,items){
    // Never turn a failed single-coop opt-in into a bulk save, or retarget a replaced portal.
    if(!form?.target||form.owner!==identity||!form.origin)return null;
    const same=items.filter(row=>row.portal_origin===form.origin);
    const candidate=same[0];
    return same.length===1&&candidate.coop_id===form.target&&candidate.consent_status!=='active' ? candidate : null;
  }
  async function openConnections(retry=false) {
    if(!identity||signatureScopeChange||connectionsRead||$('app').getAttribute('aria-busy')==='true'||
      ($('dashboard').hidden&&$('connections').hidden))return;
    stopConnectionsRead();
    stopPersonalOpening();
    const owner=identity,run=connectionsRead=readWindow();
    const current=()=>owner===identity&&connectionsRead===run;
    const changes=connectionChanges(), fields=$('connections-form').querySelector('fieldset');
    if(!$('connections').hidden){$('save-connections').disabled=true;fields.disabled=true;}
    showConnectionsRead('연결 목록을 불러오는 중입니다.');
    try{
      let revision,items;
      do{
        revision=connectionRevision;
        items=await run.wait(readConnections);
        if(!current())return;
      }while(revision!==connectionRevision);
      if($('connections').hidden&&document.querySelector('dialog[open]')){stopConnectionsRead();return;}
      // Keep the existing dashboard until its replacement is confirmed.
      if(!$('dashboard').hidden)connectionsBack={owner,scope:displayedScope,tab,selectedCoop,personalOnly};
      sequence++;stopPortalRead();offerBootRetry();clearScopeRetry();
      if($('dashboard').getAttribute('aria-busy')==='true')applyScope(displayedScope);
      setScopeBusy(false);resetExternal();
      manageConnections=true;rows=[];
      connections(items,changes,retry?restoreArrivalTarget(connectionForm,items):null);status();
    }catch(error){
      if(current())showConnectionsRead(error?.name==='TimeoutError'?
        '연결 목록 조회 시간이 초과됐습니다.':'연결 목록을 불러오지 못했습니다.',true);
    }finally{
      run.close();
      if(connectionsRead===run){connectionsRead=null;fields.disabled=false;}
    }
  }
  function connections(items,changes=null,target=null) {
    $('connection-intro').textContent=target?'이 조합의 출자·배당·활동포인트와 일정을 쿱코에서 조회하려면 연결에 동의해 주세요.':'여기서 조회할 협동조합을 선택하세요.';
    $('connection-legend').textContent=target?'새로 연결할 협동조합':'가입한 협동조합';
    $('save-connections').textContent=target?'동의하고 연결':'선택 저장';
    $('connection-later').hidden=!target;
    connectionForm={owner:identity,target:target?.coop_id,origin:target?.portal_origin,stale:false,baseline:Object.fromEntries(items.map(c=>[c.coop_id,c.consent_status]))};
    $('connections-form').querySelector('fieldset').disabled=false;
    if(target)$('connection-list').replaceChildren(el('strong',target.display_name));
    else $('connection-list').replaceChildren(...items.map(c=>{
      const label=el('label'), input=el('input');
      const edit=changes?.get(c.coop_id);
      input.type='checkbox'; input.name='coop'; input.value=c.coop_id;
      // Preserve unrelated edits, never replay one for a remotely changed coop.
      input.checked=edit&&edit.before===c.consent_status?edit.checked:c.consent_status==='active';
      label.append(input,document.createTextNode(' '+c.display_name)); return label;
    }));
    $('save-connections').disabled=!items.length;
    $('connections-back').hidden=connectionsBack?.owner!==identity;
    $('personal-entry').hidden=!!target||items.some(c=>c.consent_status==='active');
    if (!items.length) $('connection-list').append(el('p','연결할 수 있는 승인 조합이 없습니다.'));
    view('connections');
    if(changes?.size)showConnectionsRead('최신 연결 상태를 불러왔습니다. 선택 내용을 확인해 주세요.');
    if(!preferenceOpen()||pendingPreference())renderPreference();
    else void refreshPromo(false);
    if(manageConnections&&!target){
      if(externalEnabled)void showExternal(true,sequence);
      else {
        $('external-settings').hidden=false;
        $('external-settings').replaceChildren(el('h2','조합이 올린 자료 조회'),el('p','조합 자료 조회 준비 중'));
      }
    }
  }
  async function goBackFromConnections(){
    if(connectionWrite){
      connectionWrite.back=true;
      void confirmConnectionWrite(connectionWrite);
      return;
    }
    const back=connectionsBack, button=$('connections-back'), save=$('save-connections');
    if(!identity||back?.owner!==identity||$('connections').hidden||
      $('app').getAttribute('aria-busy')==='true'||signatureScopeChange)return;
    // A return can interrupt a refresh that had locked the previous selection.
    const needsRefresh=!!connectionsRead||!$('connections-read-retry').hidden;
    stopConnectionsRead();
    const run=connectionsRead=readWindow(), saveWasDisabled=save.disabled, restoreFocus=document.activeElement===button;
    const current=()=>connectionsBack===back&&back.owner===identity&&connectionsRead===run&&!$('connections').hidden;
    $('app').setAttribute('aria-busy','true');
    button.disabled=save.disabled=true;
    showConnectionsRead('조회 화면을 불러오는 중입니다.');
    renderPreference();
    try{
      let data=[];
      if(!back.personalOnly){
        let revision,items;
        do {
          revision=connectionRevision;
          const [internal,external]=await run.wait(signal=>Promise.all([
            request('coopco_get_my_dashboard',back.scope,signal),externalRows(null,signal)
          ]));
          if(!current())return;
          if(!Array.isArray(internal))throw new Error('PORTAL_DASHBOARD_RESPONSE');
          data=dashboardRows(internal,external);
          items=data.length?null:await run.wait(readConnections);
          if(!current())return;
        } while(revision!==connectionRevision);
        if(items){
          connectionsBack=null;manageConnections=false;resetExternal();
          connections(items);status();return;
        }
      }
      // No settings submit: retain only the same user's view preferences.
      amountsCheckedAt=performance.now();
      rows=data;tab=back.tab;selectedCoop=back.selectedCoop;displayedScope=back.scope;
      applyScope(back.scope);
      manageConnections=false;resetExternal();
      $('connection-list').replaceChildren();
      showDashboard();status();
      $('manage').focus({preventScroll:true});
      if(externalEnabled&&!back.personalOnly)void showExternal(false,sequence);
      if(tab==='promo')void refreshPromo(true);
    }catch(error){
      if(current())showConnectionsRead(error?.name==='TimeoutError'?
        '조회 화면을 불러오는 시간이 초과됐습니다.':'조회 화면을 불러오지 못했습니다.',needsRefresh||!!connectionForm?.stale);
    }finally{
      run.close();
      if(connectionsRead===run){
        connectionsRead=null;save.disabled=saveWasDisabled||!!connectionForm?.stale;button.disabled=false;
        $('connections-form').querySelector('fieldset').disabled=false;
        $('app').setAttribute('aria-busy','false');
        renderPreference();
        if(restoreFocus&&document.activeElement===document.body)button.focus({preventScroll:true});
      }
    }
  }
  const preferenceOpen=()=>manageConnections&&!$('connections').hidden;
  function resetPreferenceRead(keepBadgeRead=false) {
    if(!keepBadgeRead&&preferenceRead&&promoRead===preferenceRead){promoEpoch++;stopPromoRead();}
    preferenceRead=null;
    preferenceState='idle';
    preferenceError='';
    const box=$('promo-preference');
    box.hidden=true;
    box.replaceChildren();
  }
  function renderPreference() {
    const badge=$('promo-badge'), box=$('promo-preference');
    const pageBusy=$('app').getAttribute('aria-busy')==='true';
    $('connections-back').disabled=pageBusy||!!signatureScopeChange;
    badge.hidden=!promo||promo.unconfirmed||pendingPreference();
    if(promo) { badge.textContent=promo.opt_in?'수신 ON':'미동의';badge.classList.toggle('on',promo.opt_in); }
    box.hidden=!preferenceOpen();
    box.replaceChildren();
    if(box.hidden)return;
    box.append(promoWriteSlot());
    paintPromoWrite();
    if(pendingPreference())return;
    if(preferenceState!=='ready'){
      const message=el('p',preferenceError||'수신 상태를 불러오는 중입니다.');
      message.setAttribute('role','status');
      box.append(message);
      if(preferenceState==='error'){
        const retry=el('button','다시 조회');retry.type='button';
        retry.addEventListener('click',()=>void refreshPromo(false));
        box.append(retry);
      }
      return;
    }
    if(promo?.opt_in) {
      const revoke=el('button','수신 동의 해제');revoke.type='button';
      revoke.disabled=pageBusy||!!promoWrite;
      revoke.dataset.promoPreferenceAction='';
      revoke.addEventListener('click',()=>void savePromo(false));
      box.append(el('p','통합 소식·모집 수신 동의 중 · '+dateOnly(promo.consented_at)),revoke);
    }
    else if(promo&&connectionForm?.target){
      const allow=el('button','광고성 정보 수신 동의 (선택)');
      allow.type='button';allow.disabled=pageBusy||!!promoWrite;allow.dataset.promoPreferenceAction='';
      allow.addEventListener('click',()=>void savePromo(true));
      box.append(el('p','통합 소식·모집에서 참여 조합의 모집·홍보 소식을 받을 수 있습니다. 연결·수신 관리에서 언제든 해제할 수 있습니다.'),allow);
    }else if(promo)box.append(el('p','통합 소식·모집 미동의'));
  }
  function myPromoButton(){
    if(myPromoTrigger)return myPromoTrigger;
    const b=el('button','내 신청');b.type='button';
    b.setAttribute('aria-haspopup','dialog');b.setAttribute('aria-controls','my-promo-applications');
    b.addEventListener('click',()=>{
      if(!identity||tab!=='promo'||$('dashboard').hidden||$('my-promo-applications').open)return;
      $('my-promo-applications').showModal();void loadMyPromo();
    });
    return myPromoTrigger=b;
  }
  function stopMyPromoRead(){
    myPromoRead?.close();
    myPromoRead=null;
  }
  function clearMyPromo(){
    myPromoRequest++;myPromoDue=false;myPromoCheckedAt=0;
    stopMyPromoRead();
    $('my-promo-status').textContent='';
    $('my-promo-list').replaceChildren();
    $('my-promo-list').removeAttribute('aria-busy');
  }
  function closeMyPromo(){
    const dialog=$('my-promo-applications');
    if(dialog.open)dialog.close();
    clearMyPromo();
    paintPromoWrite();
  }
  $('my-promo-applications').addEventListener('close',()=>{if(!$('my-promo-applications').open){clearMyPromo();paintPromoWrite();}});
  // Validate each snapshot before displaying it. The UI indexes posts by id and
  // only an explicit null fee_paid means a free application.
  function validPromoRows(items,own=false){
    if(!Array.isArray(items))return false;
    const seen=new Set();
    return items.every(row=>{
      if(!signatureId.test(row?.id||'')||seen.has(row.id)||typeof row.title!=='string'||!row.title.trim())return false;
      seen.add(row.id);
      const application=own?row:row.my_application;
      if(!own&&application==null)return true;
      return (own||application?.applied===true)&&signatureId.test(application.id||'')&&
        typeof application.created_at==='string'&&Number.isFinite(Date.parse(application.created_at))&&
        (application.fee_paid===null||typeof application.fee_paid==='boolean');
    });
  }
  async function loadMyPromo(notice=''){
    if(!identity||!$('my-promo-applications').open)return;
    myPromoDue=false;myPromoCheckedAt=0;
    stopMyPromoRead();
    const owner=identity,turn=++myPromoRequest,area=$('my-promo-list'),message=$('my-promo-status');
    const run=myPromoRead=readWindow();
    const current=()=>!!owner&&owner===identity&&myPromoRequest===turn&&$('my-promo-applications').open;
    message.textContent='신청 내역을 불러오는 중입니다.';
    area.replaceChildren();
    area.setAttribute('aria-busy','true');
    paintPromoWrite();
    try{
      const items=await run.wait(signal=>request('coopco_list_my_promo_applications',undefined,signal));
      if(!current())return;
      if(!validPromoRows(items,true))throw new Error('MY_PROMO_LIST_RESPONSE');
      listInto(area,items.map(a=>{
        const payment=a.fee_paid===true?'납부 확인':a.fee_paid===false?'납부 대기':'무료';
        const cancel=el('button','신청 취소');cancel.type='button';
        cancel.dataset.promoOwnCancel='';cancel.disabled=!!promoWrite;
        cancel.addEventListener('click',()=>{
          if(!current()||promoWrite||!window.confirm('신청을 취소할까요?'))return;
          void beginPromoWrite('cancel',{p_application_id:a.id,p_expected_created_at:a.created_at});
        });
        return record(a.title,dateOnly(a.created_at)+' · '+payment,cancel);
      }),'신청 내역이 없습니다.');
      myPromoCheckedAt=performance.now();
      message.textContent=notice;
    }catch(error){
      if(current()){
        message.textContent=error?.name==='TimeoutError'?'신청 내역 조회 시간이 초과됐습니다.':'신청 내역을 불러오지 못했습니다.';
        const retry=el('button','다시 시도');retry.type='button';retry.addEventListener('click',()=>void loadMyPromo());
        area.replaceChildren(retry);
      }
    }finally{
      run.close();
      if(myPromoRead===run){myPromoRead=null;area.removeAttribute('aria-busy');}
    }
  }
  const promoTabOpen=()=>tab==='promo'&&!$('dashboard').hidden;
  function stopPromoRead(){
    promoRead?.close();
    promoRead=null;
  }
  function resetPromoList(){
    promoItems=[];
    promoListState='idle';
    promoListError='';
  }
  function leavePromoView(){
    if(promoRead&&promoListState==='loading'){promoEpoch++;stopPromoRead();}
    resetPromoList();
    promoUI?.clear();
    closeMyPromo();
  }
  function promoListNotice(){
    if(promoListState==='ready')return [];
    const message=el('p',promoListError||'통합 소식·모집을 불러오는 중입니다.');
    message.setAttribute('role','status');
    if(promoListState!=='error')return [message];
    const retry=el('button','다시 시도');
    retry.type='button';retry.addEventListener('click',()=>void refreshPromo(true));
    return [message,retry];
  }
  function renderPromo() {
    const area=$('activity');
    if(!promoTabOpen())return;
    const restoreFocus=myPromoTrigger&&document.activeElement===myPromoTrigger;
    const render=(...children)=>{
      area.replaceChildren(promoWriteSlot(),...children);
      if(restoreFocus)myPromoTrigger.focus({preventScroll:true});
      paintPromoWrite();
    };
    $('coop-filter').hidden=!promo?.opt_in||!!promo?.unconfirmed;
    if(pendingPreference()){promoUI?.clear();render(myPromoButton());return;}
    if(!promo||promo.unconfirmed){
      // Keep an open draft across a failed recheck. Its actions stay locked until a fresh snapshot.
      if(!promo)promoUI?.clear();
      render(myPromoButton(),...promoListNotice());return;
    }
    if(!promo.opt_in) {
      promoUI?.clear();
      const card=el('div',undefined,'promo-gate');
      const allow=el('button','광고성 정보 수신에 동의하고 소식 보기','primary');
      allow.type='button';allow.disabled=!!promoWrite;allow.dataset.promoPreferenceAction='';
      allow.addEventListener('click',()=>void savePromo(true));
      card.append(el('h3','참여 협동조합의 모집·홍보 소식을 보시겠어요?'),
        el('p','조합원 모집, 교육·행사, 상품·서비스, 추가출자 안내, 공동 캠페인 등 협동조합 소식을 볼 수 있습니다. 통합 소식·모집 또는 연결·수신 관리에서 언제든 해제할 수 있습니다.'),allow);
      render(myPromoButton(),...promoListNotice(),card);
      return;
    }
    const box=el('div',undefined,'promo-status'), revoke=el('button','수신 동의 해제');
    revoke.type='button';revoke.disabled=!!promoWrite;revoke.dataset.promoPreferenceAction='';
    revoke.addEventListener('click',()=>void savePromo(false));
    const actions=el('div',undefined,'actions');actions.append(myPromoButton(),revoke);
    box.append(el('p','수신 동의 중 · 동의일 '+dateOnly(promo.consented_at)),actions);
    const list=el('div',undefined,'cp-promo-list');
    render(box,list);
    if(promoListState!=='ready'){
      if(promoListState==='loading')list.setAttribute('aria-busy','true');
      list.replaceChildren(...promoListNotice());
      return;
    }
    const items=promoItems.filter(r=>!selectedCoop||r.coop_id===selectedCoop||!r.coop_id);
    const owner=identity,active=()=>owner===identity&&promoTabOpen()&&!!promo?.opt_in;
    const draw=module=>{
      if(!active()||promoListState!=='ready'||!list.isConnected)return;
      list.removeAttribute('aria-busy');
      if(!promoUI)promoUI=module.mount({api,rpc:request,active,canAct:()=>active()&&promoListState==='ready',
        canWrite:()=>!promoWrite,onWrite:beginPromoWrite,paintFeedback:fillPromoWriteFeedback,
        refreshPosts:async source=>{
          // Opening My applications supersedes this detail, even if it was closed before the reply.
          const scope=selectedCoop,ownTurn=myPromoRequest;
          return await refreshPromo(true,source)&&scope===selectedCoop&&ownTurn===myPromoRequest&&
            !document.querySelector('dialog[open]');
        },onSurfaceChange:paintPromoWrite,portalLink,signupPath,owner,origins:allowedOrigins,chips,badges});
      promoUI.render(list,items);
    };
    if(promoUI)draw(window.CoopcoPromo);
    else{
      const loading=el('p','통합 소식·모집을 불러오는 중입니다.');
      loading.setAttribute('role','status');
      list.setAttribute('aria-busy','true');
      list.append(loading);
      void loadPromoUI().then(draw).catch(error=>{if(active()&&list.isConnected){
        const message=el('p',error?.name==='TimeoutError'?'통합 소식·모집 화면 로딩 시간이 초과됐습니다.':'통합 소식·모집을 불러오지 못했습니다.');
        message.setAttribute('role','status');
        const retry=el('button','다시 시도');retry.type='button';retry.addEventListener('click',renderPromo);
        list.removeAttribute('aria-busy');
        list.replaceChildren(message,retry);
      }});
    }
  }
  async function refreshPromo(withPosts,opening=null) {
    if(!identity||pendingPreference()) return;
    promoRefreshDue=false;
    withPosts=withPosts||promoTabOpen();
    const forPreference=!withPosts&&preferenceOpen();
    // A badge read still in flight has exactly the same scope as the settings read.
    if(!withPosts && promoRead?.preferenceOwner===identity){
      if(forPreference){
        preferenceRead=promoRead;preferenceState='loading';preferenceError='';
        renderPreference();
      }
      return;
    }
    const current=++promoEpoch, owner=identity, order=++signupReadOrder;
    stopPromoRead();
    const run=promoRead=readWindow();
    if(!withPosts)run.preferenceOwner=owner;
    const applies=()=>current===promoEpoch&&owner===identity&&
      (!forPreference||(preferenceRead===run&&preferenceOpen())||(promoRead===run&&!$('dashboard').hidden));
    if(forPreference){
      preferenceRead=run;preferenceState='loading';preferenceError='';
      renderPreference();
    }
    if(withPosts){
      promoListState='loading';
      promoListError='';
      promoUI?.hideRecheckError();
      if(!opening)renderPromo();
      else paintPromoWrite();
    }
    try {
      const value=await run.wait(signal=>request(withPosts?'coopco_list_promo_posts':'coopco_get_promo_preference',undefined,signal));
      if(!applies())return;
      if(typeof value?.opt_in!=='boolean'||(withPosts&&value.opt_in&&!validPromoRows(value.items)))
        throw new Error('PROMO_LIST_RESPONSE');
      promoUI?.hideRecheckError();
      // Posts belong only to the open list; keep no second reference after leaving it.
      promoCheckedAt=performance.now();
      promo={opt_in:value.opt_in,consented_at:value.consented_at};
      if(preferenceRead===run&&preferenceOpen())preferenceState='ready';
      if(withPosts){
        const posts=value.opt_in?value.items.map(row=>syncSignupChoice(row,row.post_coop_portal_origin,order)):[];
        for(const a of $('partners-list').querySelectorAll('a[data-signup-coop]')){
          const choice=signupChoices.get(a.dataset.signupCoop+'|'+a.origin);
          if(choice?.order===order&&a.pathname!=='/'+choice.path)a.href=a.origin+'/'+choice.path;
        }
        const unchanged=opening?.isConnected&&value.opt_in&&JSON.stringify(promoItems)===JSON.stringify(posts);
        if(unchanged){promoListState='ready';paintPromoWrite();return true;}
        promoItems=posts;
        promoListState='ready';
      }else if(!value.opt_in)resetPromoList();
      renderPreference();renderPromo();
      return applies();
    } catch(error) {
      if(applies()&&preferenceRead===run&&preferenceOpen()){
        preferenceState='error';
        preferenceError=error?.name==='TimeoutError'?
          '수신 상태 조회 시간이 초과됐습니다.':'수신 상태를 불러오지 못했습니다.';
        renderPreference();
      }
      if(applies()&&withPosts){
        promoItems=[];
        promoListState='error';
        if(promo)promo.unconfirmed=true;
        renderPreference();
        promoListError=error?.name==='TimeoutError'?'통합 소식·모집 조회 시간이 초과됐습니다.':'통합 소식·모집을 불러오지 못했습니다.';
        renderPromo();
        if(promoTabOpen())promoUI?.showRecheckError(()=>void refreshPromo(true));
      }
    } finally {
      run.close();
      if(promoRead===run)promoRead=null;
      if(preferenceRead===run)preferenceRead=null;
    }
  }
  const promoWriteActions=['preference','apply','cancel'];
  const promoWriteCurrent=op=>promoWrite===op&&op.owner===identity;
  function promoWriteSlot(){
    const slot=el('div',undefined,'bar');
    slot.dataset.promoInlineWrite='';slot.hidden=true;
    return slot;
  }
  function fillPromoWriteFeedback(box,visible=true,detailPost=null) {
    if(!box)return;
    const op=promoWrite,kind=op?.action==='preference'?'수신 설정':'신청';
    // A result belongs to the initiating post. Unknown writes still need a recovery action.
    const otherPost=detailPost && detailPost!==(op?op.post:noticePost);
    const message=visible&&identity?(otherPost
      ? (!op?'':op.phase==='unknown'?'이전 요청의 처리 결과를 아직 확인하지 못했습니다.':'이전 요청을 처리하고 있습니다.')
      : op?
      (op.phase==='applying'?(op.action==='preference'?'수신 설정을 저장하는 중입니다.':op.action==='cancel'?'신청을 취소하는 중입니다.':'신청을 접수하는 중입니다.'):
        op.phase==='checking'?kind+' 처리 결과를 확인하는 중입니다.':kind+' 처리 결과를 아직 확인하지 못했습니다.')
      :promoWriteNotice):'';
    box.hidden=!message;
    if(!message)return;
    let text=box.firstElementChild, retry=text?.nextElementSibling;
    if(!text){
      text=el('p');text.setAttribute('role','status');text.tabIndex=-1;
      retry=el('button','결과 다시 확인');retry.type='button';retry.hidden=true;
      retry.addEventListener('click',()=>{if(promoWrite)void confirmPromoWrite(promoWrite);});
      box.append(text,retry);
    }
    if(text.textContent!==message)text.textContent=message;
    if(op?.phase!=='unknown'&&document.activeElement===retry)text.focus({preventScroll:true});
    retry.hidden=op?.phase!=='unknown';
  }
  function paintPromoWrite(){
    const own=$('my-promo-applications').open, detail=promoUI?.paintWrite();
    const inline=(preferenceOpen()?$('promo-preference'):promoTabOpen()?$('activity'):null)?.querySelector('[data-promo-inline-write]');
    fillPromoWriteFeedback($('my-promo-write-notice'),own);
    fillPromoWriteFeedback(inline,!own&&!detail);
    fillPromoWriteFeedback($('promo-write-notice'),!own&&!detail&&!inline&&!!(promoWrite||promoWriteNotice));
    for(const b of $('my-promo-list').querySelectorAll('[data-promo-own-cancel]'))b.disabled=!!promoWrite;
    for(const b of document.querySelectorAll('[data-promo-preference-action]'))
      b.disabled=!!promoWrite||(b.closest('#promo-preference')?
        $('app').getAttribute('aria-busy')==='true':promoListState!=='ready');
  }
  async function requestPromoWrite(op,rpc,args={}){
    const run=op.run=readWindow();
    try{
      const result=await run.wait(signal=>request(rpc,{p_request_id:op.id,p_expected_user_id:op.owner,...args},signal));
      if(!['applied','rejected','not_applied'].includes(result?.state)||
        (result.state==='not_applied'?result.action!==null:result.action!==op.action)||
        (result.state==='rejected'&&!['full','changed','not_allowed'].includes(result.reason)))
        throw new Error('PROMO_WRITE_RESPONSE');
      return result;
    }finally{
      run.close();
      if(op.run===run)op.run=null;
    }
  }
  function refreshAfterPromoWrite(action){
    // Read current state, not a historical copy from the receipt.
    // A cancellation in My applications is independent of promo consent.
    // Refresh only views that can display the result; coalesce hidden changes.
    const own=action!=='preference'&&$('my-promo-applications').open;
    const list=action==='preference'||(promoTabOpen()&&promo?.opt_in!==false);
    if(document.hidden){
      if(own){clearMyPromo();myPromoDue=true;}
      if(list){
        promoEpoch++;stopPromoRead();promoRefreshDue=true;
        if(promoTabOpen()){promoListState='loading';paintPromoWrite();}
      }
    }else{
      if(own)void loadMyPromo();
      if(list)void refreshPromo(promoTabOpen());
    }
    paintPromoWrite();
  }
  function finishPromoWrite(op,result){
    if(!promoWriteCurrent(op))return;
    try{
      const key=promoWriteKey(op.owner);
      if(JSON.parse(sessionStorage.getItem(key)||'null')?.id===op.id)sessionStorage.removeItem(key);
    }catch{}
    promoWrite=null;noticePost=op.post||null;
    if(result.state==='applied'){
      promoWriteNotice=op.action==='preference'?'수신 설정을 저장했습니다.':op.action==='cancel'?'신청을 취소했습니다.':'신청했습니다.';
      if(op.action==='preference')prefsChannel?.postMessage('refresh');
      else applicationChannel?.postMessage('changed');
    }else if(result.reason==='changed')promoWriteNotice=op.action==='apply'?
      '모집 내용이 바뀌었습니다. 최신 내용을 확인한 후 다시 신청해 주세요.':'신청 정보가 바뀌었습니다. 최신 신청을 확인해 주세요.';
    else if(result.reason==='full')promoWriteNotice='모집 정원이 찼습니다.';
    else if(result.reason==='not_allowed')promoWriteNotice='지금은 이 요청을 처리할 수 없습니다. 현재 상태를 확인해 주세요.';
    else promoWriteNotice='이전 요청은 반영되지 않았습니다. 현재 상태를 확인하고 다시 시도해 주세요.';
    refreshAfterPromoWrite(op.action);
  }
  async function confirmPromoWrite(op){
    if(!promoWriteCurrent(op)||op.phase!=='unknown')return;
    op.phase='checking';paintPromoWrite();
    try{
      finishPromoWrite(op,await requestPromoWrite(op,'coopco_check_promo_write'));
    }catch(_){
      if(!promoWriteCurrent(op))return;
      op.phase='unknown';paintPromoWrite();
    }
  }
  function resumePromoWrite(){
    if(!identity||promoWrite)return;
    let saved;
    try{saved=JSON.parse(sessionStorage.getItem(promoWriteKey(identity))||'null');}catch{}
    if(!signatureId.test(saved?.id||'')||!promoWriteActions.includes(saved.action))return;
    const op=promoWrite={id:saved.id,owner:identity,action:saved.action,phase:'unknown',run:null};
    void confirmPromoWrite(op);
  }
  async function beginPromoWrite(action,args,post=null) {
    if(!identity||promoWrite||!promoWriteActions.includes(action))return;
    noticePost=post;
    if(action==='apply'&&!args.p_expected_created_at){
      promoWriteNotice='모집 내용이 바뀌었습니다. 최신 내용을 확인한 후 다시 신청해 주세요.';
      refreshAfterPromoWrite(action);return;
    }
    if(action==='cancel'&&!args.p_expected_created_at){
      promoWriteNotice='신청 정보가 바뀌었습니다. 최신 신청을 확인해 주세요.';
      refreshAfterPromoWrite(action);
      return;
    }
    const op=promoWrite={id:crypto.randomUUID(),owner:identity,action,post,phase:'applying',run:null};
    promoWriteNotice='';
    try{sessionStorage.setItem(promoWriteKey(op.owner),JSON.stringify({id:op.id,action}));}catch{}
    if(action==='preference'){
      promoEpoch++;stopPromoRead();resetPromoList();
      // Unknown is not opted-out. Hide both the badge and protected posts.
      promo=null;renderPreference();renderPromo();
    }
    paintPromoWrite();
    try {
      finishPromoWrite(op,await requestPromoWrite(op,'coopco_apply_promo_write',{p_action:action,...args}));
    } catch(_) {
      if(!promoWriteCurrent(op))return;
      op.phase='unknown';
      void confirmPromoWrite(op);
    }
  }
  function savePromo(on) {
    if(manageConnections&&$('app').getAttribute('aria-busy')==='true')return;
    return beginPromoWrite('preference',{p_opt_in:on});
  }
  function reloadConsent() {
    if(!identity||pendingPreference()) return;
    // Invalidate on the signal, even in a hidden tab. Only a visible consumer needs a read.
    promoEpoch++;stopPromoRead();
    promo=null;resetPromoList();
    if(preferenceOpen()){preferenceState='loading';preferenceError='';}
    renderPreference();renderPromo();
    promoRefreshDue=!personalOnly&&!$('dashboard').hidden;
    if(!document.hidden&&(preferenceOpen()||promoRefreshDue))void refreshPromo(promoTabOpen());
  }
  if(prefsChannel) prefsChannel.onmessage=reloadConsent;
  if(applicationChannel)applicationChannel.onmessage=e=>{
    if(e.data!=='changed'||!identity||promoWrite||!promoTabOpen())return;
    // Another tab may have undone the local action. The new list is authoritative.
    promoWriteNotice='';noticePost=null;
    refreshAfterPromoWrite('application');
  };
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){
      // A pending-list read started before leaving cannot confirm work done in another tab.
      // Keep the loading state so the next visible visit requests a single fresh snapshot.
      if(signatureRead)stopSignatureRead();
      if(myPromoRead&&$('my-promo-applications').open){clearMyPromo();myPromoDue=true;}
      // A detail snapshot started before leaving may predate an approval or closure.
      if(promoRead&&promoTabOpen()&&document.querySelector('dialog.cp-promo-dialog[open]')){
        promoEpoch++;stopPromoRead();promoRefreshDue=true;
      }
      return;
    }
    if(document.visibilityState!=='visible'||!identity)return;
    const resume=pendingConnectionRead;
    pendingConnectionRead='';
    if(resume==='load')void load();
    else if(resume==='scope'&&!$('dashboard').hidden)void refreshScope();
    else if($('details').open||tab==='history')checkFinancialSnapshot();
    if(!$('dashboard').hidden&&!personalLoaded&&!personalReadError&&!personalInFlight)void loadPersonal();
    // Staff can change a payment without a local broadcast. Only recheck an open list.
    // An in-flight cancellation refreshes its own snapshot when its receipt arrives.
    if($('my-promo-applications').open&&!myPromoRead&&(myPromoDue||!recent(myPromoCheckedAt))&&
        (!promoWrite||promoWrite.action==='preference'||promoWrite.phase==='unknown'))void loadMyPromo();
    const checkPromo=promoRefreshDue||!promo||!prefsChannel||!recent(promoCheckedAt)||
      promoListState==='error'||preferenceState==='error'||
      document.querySelector('dialog.cp-promo-dialog[open]');
    if(!promoRead&&checkPromo&&(promoTabOpen()||preferenceOpen()||
        (promoRefreshDue&&!personalOnly&&!$('dashboard').hidden)))void refreshPromo(promoTabOpen());
    if(!signatureRead&&(signatureState!=='ready'||mySignatures.length||!recent(signatureCheckedAt)))void loadSignatures();
  });
  function scopeArgs() {
    return {p_include_family:$('family').checked,p_include_organization:$('organization').checked};
  }
  function applyScope(scope) {
    $('family').checked=scope.p_include_family;
    $('organization').checked=scope.p_include_organization;
  }
  // Keep only display choices. Membership and amounts always come from the signed-in request.
  async function scopeKeyFor(owner) {
    try {
      const bytes=new TextEncoder().encode('coopco-scope:v1:'+owner);
      const hash=await crypto.subtle.digest('SHA-256',bytes);
      return 'coopco-scope:v1:'+Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
    } catch { return null; }
  }
  function savedScope(key) {
    let flags;
    try { if(key)flags=localStorage.getItem(key); } catch { /* Storage is optional. */ }
    if(!/^[01]{2}$/.test(flags))flags='00';
    return {p_include_family:flags[0]==='1',p_include_organization:flags[1]==='1'};
  }
  function rememberScope(scope) {
    if(!scopePreferenceKey)return;
    const familyChanged=scope.p_include_family!==displayedScope.p_include_family;
    const organizationChanged=scope.p_include_organization!==displayedScope.p_include_organization;
    if(!familyChanged&&!organizationChanged)return;
    // A different tab may have changed the other checkbox since this dashboard opened.
    const saved=savedScope(scopePreferenceKey);
    const family=familyChanged?scope.p_include_family:saved.p_include_family;
    const organization=organizationChanged?scope.p_include_organization:saved.p_include_organization;
    try {
      if(family||organization)localStorage.setItem(scopePreferenceKey,(family?'1':'0')+(organization?'1':'0'));
      else localStorage.removeItem(scopePreferenceKey);
    } catch { /* The current dashboard still works without storage. */ }
  }
  function setScopeBusy(busy) {
    if(busy)clearScopeEnergyTitles();
    $('dashboard').setAttribute('aria-busy',String(busy));
    syncScopeVisibility();
    $('report-open').disabled=busy;
    drawCoopDetails();
  }
  function finishBootTiming(timing) {
    if(!timing)return;
    const end=performance.now();
    const marks=$('app').dataset;
    Object.assign(marks,{
      bootPageMs:Math.round(timing.start),
      bootSessionMs:Math.round(timing.end-timing.start),
      bootDataMs:Math.round(end-timing.end),
      bootTotalMs:Math.round(end)
    });
    const navigation=performance.getEntriesByType('navigation')[0];
    if(navigation){
      marks.bootHtmlFirstByteMs=Math.round(navigation.responseStart);
      marks.bootHtmlMs=Math.round(navigation.responseEnd);
    }
    for(const [name,selector] of [
      ['Css','link[data-coopco-portal-style]'],
      ['Sdk','script[src^="/erp/assets/vendor/supabase-js-"]'],
      ['App','script[data-coopco-portal-app]']
    ]){
      const element=document.querySelector(selector);
      const entry=element&&performance.getEntriesByName(element.src||element.href,'resource').at(-1);
      if(!entry)continue;
      marks['boot'+name+'Ms']=Math.round(entry.duration);
      marks['boot'+name+'EndMs']=Math.round(entry.responseEnd);
      marks['boot'+name+'Transfer']=entry.transferSize;
    }
  }
  // A dashboard row is already aggregated by cooperative, including family and
  // organization balances. Check the snapshot before replacing the last scope.
  function dashboardRows(internal,external){
    const snapshot=[...internal,...external],seen=new Set();
    const amount=v=>(typeof v==='number'||(typeof v==='string'&&/^-?\d+(?:\.\d+)?$/.test(v)))&&Number.isFinite(Number(v));
    for(const coop of snapshot){
      if(!signatureId.test(coop?.coop_id||'')||seen.has(coop.coop_id)||
          typeof coop.display_name!=='string'||!coop.display_name.trim())throw Error('COOPCO_DASHBOARD_ROW');
      seen.add(coop.coop_id);
      // Null balances mean there are no credits. Identical dated payouts may
      // belong to distinct family members, so never deduplicate these entries.
      // Reject malformed detail collections before committing a new scope.
      // Otherwise a later filter can fail mid-render and leave another coop's
      // amounts under the newly selected name. Never merge equal money rows.
      for(const key of ['capital_history','dividend_history','ledger_items','funding_payments','funding_contracts']){
        const entries=coop[key];
        if(entries!=null&&(!Array.isArray(entries)||entries.some(row=>!row||typeof row!=='object'||Array.isArray(row))))
          throw Error('COOPCO_DASHBOARD_HISTORY');
      }
      const payments=coop.point_payouts;
      const validPart=v=>v===undefined||(amount(v)&&Number.isSafeInteger(Number(v))&&Number(v)>=0);
      if(!validPart(coop.points_review)||!validPart(coop.points_settling)||
          ((coop.points_review||coop.points_settling)&&
            Number(coop.points_review||0)+Number(coop.points_settling||0)>Number(coop.points||0)))
        throw Error('COOPCO_DASHBOARD_POINTS');
      if((coop.points!=null&&!amount(coop.points))||(coop.legacy_points!=null&&!amount(coop.legacy_points))||
          (payments!==undefined&&!(coop.source_type==='external_excel'&&payments===null)&&
            (!Array.isArray(payments)||payments.some(row=>
             !amount(row?.amount)||!validPart(row.review_points)||Number(row.review_points||0)>Number(row.amount)||!/^\d{4}-\d{2}-\d{2}$/.test(row.paid_on)||dateOnly(row.paid_on+'T00:00:00+09:00')!==row.paid_on))))
        throw Error('COOPCO_DASHBOARD_POINTS');
    }
    return snapshot;
  }
  function checkFinancialSnapshot(){
    if(!identity||document.hidden||$('dashboard').hidden||personalOnly||connectionAmountsMasked||
       scopeRetry||portalRead||connectionsRead||recent(amountsCheckedAt)||
       $('dashboard').getAttribute('aria-busy')==='true'||
       !rows.some(c=>c.source_type!=='external_excel'))return;
    void refreshScope(displayedScope,true);
  }
  async function refreshScope(scope=scopeArgs(),recheck=false) {
    if(!identity||$('dashboard').hidden||personalOnly) return;
    pendingConnectionRead='';
    const seq=++sequence, owner=identity, run=newPortalRead();
    clearScopeRetry();
    if(connectionAmountsMasked){
      $('scope-error-message').textContent='조합 연결 변경을 확인하고 있습니다.';
      $('scope-retry').hidden=true;
      $('scope-error').hidden=false;
    }
    applyScope(scope);
    setScopeBusy(true);
    try {
      const [data,external]=await run.wait(signal=>Promise.all([read('coopco_get_my_dashboard',scope,signal),externalRows(null,signal)]));
      if(seq!==sequence||owner!==identity) return;
      rows=dashboardRows(data,external);
      amountsCheckedAt=performance.now();
      rememberScope(scope);
      displayedScope=scope;
      if(!rows.length) {
        if(externalEnabled&&!$('external-pending').hidden){
          setScopeBusy(false);draw();clearScopeRetry();maskConnectionAmounts(false);return;
        }
        // A successful empty response may mean access was withdrawn. Do not
        // retain the previous results while the connections view is loading.
        discardConnectedResults();
        const items=await run.wait(signal=>read('coopco_discover_my_coops',undefined,signal));
        if(seq!==sequence||owner!==identity) return;
        setScopeBusy(false);
        connections(items);
        return;
      }
      setScopeBusy(false);
      draw({roll:!connectionAmountsMasked});
      clearScopeRetry();
      maskConnectionAmounts(false);
    } catch(error) {
      if(seq!==sequence||owner!==identity) return;
      applyScope(displayedScope);
      scopeRetry=scope;
      if(recheck)maskConnectionAmounts(true);
      $('scope-error-message').textContent=recheck?'최신 내역을 불러오지 못했습니다.':error?.name==='TimeoutError'?'조회 범위를 불러오는 시간이 초과됐습니다.':'조회 범위를 변경하지 못했습니다.';
      $('scope-retry').hidden=false;
      $('scope-error').hidden=false;
      setScopeBusy(false);
      restoreScopeEnergyTitles();
      if(!rows.length&&$('external-pending').hidden)$('report-open').disabled=true;
    } finally { closePortalRead(run); }
  }
  async function load(supplied=null) {
    pendingConnectionRead='';
    const seq=++sequence, owner=identity, run=newPortalRead();
    if(owner&&!scopePreferenceKey){
      const key=await scopeKeyFor(owner);
      if(seq!==sequence||owner!==identity){closePortalRead(run);return;}
      scopePreferenceKey=key;
      applyScope(savedScope(key));
    }
    const bootScope=supplied===null&&!externalEnabled?scopeArgs():null;
    const timing=bootScope?bootTiming:null;
    bootTiming=null;
    personalOnly=false;document.body.removeAttribute('data-personal-only');
    resetExternal();
    manageConnections=false;
    clearScopeRetry();
    offerBootRetry();
    $('app').setAttribute('aria-busy','true');
    status('불러오는 중입니다.');
    try {
      // An immediate consent/skip after portal arrival changes connections, not the directory.
      if(!recent(partnersCheckedAt))void loadPartners();
      let items=supplied, dashboard=null;
      if(bootScope){
        const result=await run.wait(signal=>request('coopco_get_portal_bootstrap',bootScope,signal));
        if(seq!==sequence||owner!==identity)return;
        if(!Array.isArray(result?.connections)||!Array.isArray(result?.dashboard))
          throw new Error('PORTAL_BOOTSTRAP_RESPONSE');
        ({connections:items,dashboard}=result);
        if(Array.isArray(result.portal_origins))acceptPortals(result.portal_origins);
      }else if(items===null)items=await run.wait(signal=>read('coopco_discover_my_coops',undefined,signal));
      if (seq!==sequence||owner!==identity) return;
      if(!bootScope)acceptPortals(items.map(c=>c.portal_origin));
      // Consume only a confirmed handoff. The authenticated discovery result, not a URL,
      // identifies the eligible membership; no new read or consent on arrival.
      if(arrival){
        const entry=arrival;arrival=null;
        const targets=items.filter(c=>c.portal_origin===entry.source);
        if(entry.owner===owner&&targets.length===1&&targets[0].consent_status!=='active'){
          manageConnections=true;rows=[];
          connections(items,null,targets[0]);status();finishBootTiming(timing);
          return;
        }
      }
      if (!externalEnabled&&!items.some(x=>x.consent_status==='active')) {
        rows=[]; connections(items); status(); finishBootTiming(timing); return;
      }
      const scope=bootScope??scopeArgs();
      if(!personalLoaded)void loadPersonal();
      const [data,external]=dashboard===null
        ?await run.wait(signal=>Promise.all([read('coopco_get_my_dashboard',scope,signal),externalRows(null,signal)]))
        :[dashboard,[]];
      if (seq!==sequence||owner!==identity) return;
      rows=dashboardRows(data,external);
      amountsCheckedAt=performance.now();
      displayedScope=scope;
      if (!rows.length) {
        if(externalEnabled){
          const waiting=await run.wait(signal=>read('coopco_list_pending_external_confirmations',undefined,signal));
          if(seq!==sequence)return;
          if(waiting.length){
            showDashboard();status();void showExternal(false,seq);return;
          }
        }
        const refreshed=dashboard===null?await run.wait(signal=>read('coopco_discover_my_coops',undefined,signal)):items;
        if(seq===sequence&&owner===identity){ connections(refreshed); status(); finishBootTiming(timing); }
        return;
      }
      showDashboard(); status(); finishBootTiming(timing);
      if(externalEnabled)void showExternal(false,seq);
      void refreshPromo(tab==='promo');
    } catch(error) {
      if (seq===sequence&&owner===identity) {
        clearPrivate({keepPromoWrite:true});
        status(error?.name==='TimeoutError'?'통합 조회를 불러오는 시간이 초과됐습니다.':'통합 조회를 불러오지 못했습니다.',true);
        offerBootRetry(()=>{
          if(owner!==identity)return;
          if(promoWrite?.phase==='unknown')void confirmPromoWrite(promoWrite);
          else if(!promoWrite)resumePromoWrite();
          void load();void loadSignatures();
        });
      }
    } finally { closePortalRead(run); }
  }
  function acceptSession(session,defer=false) {
    const id=session?.user?.id||null;
    if (id && (id===identity||id===exitingOwner)) return;
    exitingOwner=null;
    $('logout').disabled=false;
    $('manage').hidden=false;
    if(arrival?.owner!==id)arrival=null;
    const revision=++identityRevision;
    // Clear the outgoing account within the event. Only reads wait for the SDK callback to finish.
    identity=null;clearPrivate();
    reportInput='';reportYearEdited=false;
    $('report-year').value=String(nowYear);
    $('email-form').reset();clearLoginCode();lockLogin();
    if(!id){view('login');status();return;}
    const enter=()=>{
      if(revision!==identityRevision)return;
      identity=id;
      checkOwner?.();
      if(revision!==identityRevision)return;
      $('session-tools').hidden=false;
      // Attach dashboard-only styles once, in parallel with the first private read.
      const styles=$('dashboard-styles');
      if(styles)styles.replaceWith(styles.content);
      resumePromoWrite();if(!resumeConnectionWrite()){void load();void loadSignatures();}resumePersonalWrite();
    };
    if(defer)setTimeout(enter,0);else enter();
  }
  async function start() {
    const turn=++sessionTurn;
    sessionRead?.close();
    const run=sessionRead=readWindow();
    authSubscription?.unsubscribe();
    authSubscription=null;
    offerBootRetry();
    $('app').setAttribute('aria-busy','true');
    status('연결 상태를 확인하고 있습니다.');
    const code=location.pathname==='/auth_callback'?new URL(location.href).searchParams.get('code'):null;
    if(location.pathname==='/auth_callback') history.replaceState(null,'','/');
    try {
      if (code) {
        const {data:existing,error:sessionError}=await run.wait(()=>api.auth.getSession());
        if(turn!==sessionTurn)return;
        if(sessionError)throw sessionError;
        if (!existing.session) {
          const {error}=await run.wait(()=>api.auth.exchangeCodeForSession(code));
          if(turn!==sessionTurn)return;
          if(error) { view('login'); status('메일의 인증을 완료할 수 없습니다. 인증메일을 다시 받아 주세요.',true); return; }
        }
      }
      const timingStart=measureBoot&&turn===1?performance.now():null;
      const {data,error}=await run.wait(()=>api.auth.getSession());
      if(turn!==sessionTurn)return;
      if(error)throw error;
      if(timingStart!==null&&data.session?.user?.id)bootTiming={start:timingStart,end:performance.now()};
      acceptSession(data.session);
      if(turn!==sessionTurn)return;
    } catch(error) {
      if(turn!==sessionTurn)return;
      view('login');
      status(error?.name==='TimeoutError'?'로그인 상태 확인 시간이 초과됐습니다.':'로그인 상태를 불러오지 못했습니다.',true);
      offerBootRetry(start);
    } finally {
      run.close();
      if(sessionRead===run)sessionRead=null;
      // Even a rejected email link can be retried in a new tab. Keep the original
      // form in sync without letting the SDK's initial empty echo erase its error.
      if(turn===sessionTurn)authSubscription=api.auth.onAuthStateChange((event,session)=>{
        if(turn!==sessionTurn||event==='INITIAL_SESSION'&&!session&&!identity&&!exitingOwner)return;
        if(window.CoopSessionOwner?.current(event,session,'coopco-member-auth-v1')===false)return;
        acceptSession(event==='SIGNED_OUT'?null:session,true);
      }).data.subscription;
    }
  }
  $('boot-retry').addEventListener('click',()=>{
    const retry=bootRetry;
    if(!retry)return;
    offerBootRetry();
    void retry();
  });
  const sendCodeButton=$('email-form').querySelector('button[type=submit]');
  const checkCodeButton=$('code-form').querySelector('button[type=submit]');
  function clearLoginCode(){
    requestedEmail='';
    $('code-form').reset();$('code-form').hidden=true;
  }
  function lockLogin(pending=false,checking=false){
    sendCodeButton.disabled=checkCodeButton.disabled=pending;
    $('email').readOnly=$('otp-code').readOnly=checking;
  }
  function emailEdited(){
    if(requestedEmail&&requestedEmail!==$('email').value.trim()){
      clearLoginCode();status();
    }
  }
  $('email').addEventListener('input',emailEdited);
  $('email').addEventListener('change',emailEdited);
  $('email-form').addEventListener('submit',async e=>{
    e.preventDefault();
    if(sendCodeButton.disabled||$('login').hidden)return;
    const sentAt=identityRevision,email=$('email').value.trim();
    if(!email)return;
    const retry=requestedEmail===email&&!$('code-form').hidden;
    clearLoginCode();status();
    requestedEmail=email;
    lockLogin(true);
    const current=()=>sentAt===identityRevision&&requestedEmail===email&&$('email').value.trim()===email;
    try {
      const {error}=await api.auth.signInWithOtp({email,options:{shouldCreateUser:false,emailRedirectTo:location.origin+'/auth_callback'}});
      if(!current())return;
      if (error && error.code!=='otp_disabled' && error.code!=='user_not_found' && error.code!=='signup_disabled') throw error;
      $('code-form').hidden=false;
      status('가입한 이메일이면 인증메일이 도착합니다. 메일의 인증코드 또는 로그인 링크를 확인해 주세요.');
    } catch {
      if(current()){
        if(retry)$('code-form').hidden=false;
        status('인증메일을 보내지 못했습니다. 잠시 뒤 다시 시도해 주세요.',true);
      }
    } finally { if(sentAt===identityRevision)lockLogin(); }
  });
  $('code-form').addEventListener('submit',async e=>{
    e.preventDefault();
    if(checkCodeButton.disabled||$('login').hidden||$('code-form').hidden)return;
    emailEdited();
    if(!requestedEmail)return;
    const verifiedAt=identityRevision;
    lockLogin(true,true);
    try {
      const {data,error}=await api.auth.verifyOtp({email:requestedEmail,token:$('otp-code').value.trim(),type:'email'});
      if(verifiedAt!==identityRevision)return;
      if(error||!data?.session?.user?.id) throw error;
      acceptSession(data.session);
    } catch { if(verifiedAt===identityRevision)status('인증코드가 틀렸거나 만료되었습니다.',true); }
    finally { if(verifiedAt===identityRevision)lockLogin(); }
  });
  $('connections-form').addEventListener('submit',async e=>{
    e.preventDefault();
    if(!identity||connectionForm?.owner!==identity||connectionForm.stale||signatureScopeChange||connectionsRead||$('save-connections').disabled||$('connections').hidden||
      $('app').getAttribute('aria-busy')==='true')return;
    const form=connectionForm,revision=connectionRevision;
    const ids=form.target?Object.keys(form.baseline).filter(id=>id===form.target||form.baseline[id]==='active')
      :new FormData(e.currentTarget).getAll('coop');
    const operation=connectionWrite=signatureScopeChange={id:crypto.randomUUID(),owner:identity,form,phase:'saving'};
    try{sessionStorage.setItem(connectionWriteKey(operation.owner),operation.id);}catch(_){}
    resetSignatures();
    showConnectionWrite(operation);
    try {
      const result=await requestConnectionWrite(operation,'coopco_apply_consent_change',{
        p_request_id:operation.id,p_coop_ids:ids,p_expected_consents:form.baseline
      });
      finishConnectionWrite(operation,result,revision);
    } catch(_) {
      if(!connectionWriteCurrent(operation))return;
      operation.phase='unknown';
      void confirmConnectionWrite(operation);
    }
  });
  $('logout').addEventListener('click',async()=>{
    if($('logout').disabled||(!identity&&!exitingOwner))return;
    // End this tab's reads now; the SDK may still be waiting for the server.
    // Keep the departing owner for cross-tab invalidation and an explicit retry.
    const leaving=++identityRevision;
    exitingOwner=identity||exitingOwner;
    identity=null;
    clearPrivate();
    $('manage').hidden=true;
    $('logout').disabled=true;
    $('session-tools').hidden=false;
    try {
      const {error}=await api.auth.signOut({scope:'local'});
      if(error) throw error;
      if(leaving===identityRevision)acceptSession(null);
    } catch {
      if(leaving!==identityRevision)return;
      $('logout').disabled=false;
      status('로그아웃을 완료하지 못했습니다. 다시 시도해 주세요.',true);
    }
  });
  $('connection-later').addEventListener('click',()=>{
    if(!identity||identity!==connectionForm?.owner||!connectionForm.target||signatureScopeChange||connectionsRead||$('app').getAttribute('aria-busy')==='true')return;
    view(null);void load();
  });
  $('manage').addEventListener('click',()=>void openConnections());
  $('connections-back').addEventListener('click',()=>void goBackFromConnections());
  $('connections-read-retry').addEventListener('click',()=>{
    if($('connections-read-retry').hidden)return;
    if(connectionWrite)void confirmConnectionWrite(connectionWrite);
    else void openConnections(true);
  });
  $('details').addEventListener('close',()=>{if(!$('details').open)closeCoopDetails();});
  $('personal-view').addEventListener('click',()=>{
    if(!identity||$('connections').hidden||connectionWrite||$('app').getAttribute('aria-busy')==='true')return;
    sequence++;stopPortalRead();offerBootRetry();clearScopeRetry();
    resetExternal();personalOnly=true;document.body.setAttribute('data-personal-only','');
    rows=[];selectActivityTab('history');showDashboard();status();
  });
  for(const id of ['family','organization']) $(id).addEventListener('change',()=>void refreshScope());
  $('scope-retry').addEventListener('click',()=>{
    if(!scopeRetry)return;
    const focus=document.activeElement===$('scope-retry')?
      $(scopeRetry.p_include_family!==displayedScope.p_include_family?'family':'organization'):null;
    void refreshScope(scopeRetry);
    focus?.focus({preventScroll:true});
  });
  $('coop-filter').addEventListener('click',e=>{
    const button=e.target.closest('button[data-coop]');
    if(!button)return;
    selectedCoop=button.dataset.coop;
    for(const b of $('coop-filter').children)b.setAttribute('aria-pressed',String(b===button));
    showActivity();
  });
  function selectActivityTab(name){
    if(name==='promo'&&promoTabOpen()){
      if(promoRead&&promoListState==='loading')return;
      // Only a second tap on the already displayed list. Re-entry, stale data,
      // broadcasts, detail checks and explicit retries still consult the server.
      if(promoListState==='ready'&&promo&&!promoWrite&&!promoRefreshDue&&recent(promoCheckedAt)
        &&(!promo.opt_in||promoUI&&$('activity').querySelector('.cp-promo-list')))return;
    }
    const leaving=name!=='promo'&&tab==='promo';
    tab=name;
    if(leaving){promoWriteNotice='';leavePromoView();}
    $('coop-filter').hidden=tab==='promo'&&!promo?.opt_in;
    for(const b of $('activity-tabs').querySelectorAll('button')) b.setAttribute('aria-pressed',String(b.dataset.tab===tab));
    drawCoopFilter();
    if(tab==='promo'&&!pendingPreference()){renderPersonalRead();void refreshPromo(true);}
    else showActivity();
    if(tab==='history')checkFinancialSnapshot();
    paintPromoWrite();
  }
  $('activity-tabs').addEventListener('click',e=>{
    const button=e.target.closest('button[data-tab]');
    if(button&&!$('dashboard').hidden)selectActivityTab(button.dataset.tab);
  });
  function selectedReportYear() {
    const year=$('report-year').valueAsNumber;
    return Number.isInteger(year)&&year>=1900&&year<=nowYear?year:null;
  }
  function reportYearChanged() {
    reportYearEdited=true;
    if(!$('report').open||reportInput===$('report-year').value)return;
    reportInput=$('report-year').value;
    stopReportRead();
    $('report-content').replaceChildren(el('p','회계연도를 확인하고 조회를 눌러 주세요.'));
  }
  async function report() {
    resumeDay();
    if(!identity||$('dashboard').hidden||!$('report').open)return;
    if(reportRead&&reportInput===$('report-year').value)return;
    reportInput=$('report-year').value;
    stopReportRead();
    const seq=reportSequence, owner=identity, year=selectedReportYear();
    if(year===null){
      $('report-content').replaceChildren(el('p','회계연도를 확인하고 조회를 눌러 주세요.'));
      return;
    }
    const scope=scopeArgs(), run=reportRead=readWindow();
    const current=()=>seq===reportSequence&&owner===identity&&$('report').open&&year===selectedReportYear();
    $('report-content').replaceChildren(el('p','리포트를 불러오는 중입니다.'));
    try {
      const [internal,external]=await run.wait(signal=>Promise.all([
        read('coopco_get_annual_report',{p_fiscal_year:year,...scope},signal),externalRows(year,signal)
      ]));
      const items=dashboardRows(internal,external);
      if(!current())return;
      // A foreground response can cross midnight without a focus or visibility event.
      resumeDay();
      if(!current())return;
      const card=el('article',undefined,'report-card'), header=el('header',undefined,'report-hero');
      header.append(el('p','coopco.kr · '+year+' 연간 협동조합 리포트'),el('h3',year+'년 내 협동조합 활동'),
        el('p',items.map(x=>x.display_name).join(' · ')));
      const body=el('div',undefined,'report-sheet-body');
      // A principal-only final payment leaves no live contract or interest.
      // An imported loan now closed can have no payments in this year and an
      // explicitly unknown historical balance. Do not total only its peers.
      const funds=items.filter(c=>funded(c)||Number(c.funding_payment_count)>0||
        (c.funding_payment_count===0&&c.funding_balance===null));
      // The ERP aggregate coalesces a date range before tracking began to zero.
      // Imported year snapshots may have their own readings for those years.
      const solar=items.filter(c=>energy(c)&&c.estimated_kwh!=null&&
        (!c.generation_since_date||dateOnly(c.generation_since_date)<=year+'-12-31'));
      const since=solar.map(c=>dateOnly(c.generation_since_date)).filter(Boolean).sort()[0];
      const balanceKnown=funds.every(c=>c.funding_balance!=null);
      const measures=mini([
        [year===nowYear?'현재 출자금':'연말 출자금',n(total(items,'capital_amount'),'원')],
        ...(items.some(c=>!isSocial(c)&&Number(c.dividend_amount)>0)?[['선택 연도 배당 지급분',capitalText(knownMinor(items.filter(c=>!isSocial(c)),'dividend_amount'))]]:[]),
        ...(funds.length?[[year===nowYear?'현재 펀딩 잔여 원금':'연말 펀딩 잔여 원금',
          balanceKnown?capitalText(knownMinor(funds,'funding_balance')):'확인 필요']]:[]),
        ...(funds.some(interest)&&known(funds,'funding_interest_net')?[['선택 연도 펀딩 이자 지급분(세후)',capitalText(knownMinor(funds,'funding_interest_net'))]]:[]),
        ...[['펀딩 이자 세전','funding_interest_gross'],['펀딩 이자 국세','funding_national_tax'],['펀딩 이자 지방소득세','funding_local_tax']]
          .filter(([,key])=>funds.some(interest)&&known(funds,key)).map(([label,key])=>[label,capitalText(knownMinor(funds,key))]),
        ...(solar.length?[energyPair('함께 만든 햇빛 전기',generationTotal(solar,'estimated_kwh')),
          ['온실가스 감축',n(generationTotal(solar,'estimated_co2_kg'),' kg CO₂')+' · '+trees(generationTotal(solar,'estimated_trees'))]]:[])
      ]);
      measures.classList.add('report-measures');
      if(funds.some(c=>c.funding_interest_year_incomplete))body.append(el('p','이관한 누적 이자 중 지급연도가 확인되지 않은 금액은 이 리포트에 포함되지 않습니다.'));
      body.append(measures,el('h3','협동조합 참여 발자취'),
        mini([['총회·교육 참석',n(total(items,'attended_count'),'건')],['서명 완료',n(total(items,'signed_count'),'건')]]),
        ...(since?[el('p',since+' 이후 일별 누적 기준','generation-since')]:[]));
      card.append(header,body);
      listInto($('report-content'),items.length?[card]:[],'표시할 리포트가 없습니다.');
      printableReportYear=items.length?year:null;
      $('print').disabled=!items.length;
    } catch(error) {
      if(current())$('report-content').replaceChildren(el('p',error?.name==='TimeoutError'?
        '리포트 조회 시간이 초과됐습니다. 조회를 눌러 다시 시도해 주세요.':'리포트를 불러오지 못했습니다. 조회를 눌러 다시 시도해 주세요.'));
    } finally {
      run.close();
      if(reportRead===run)reportRead=null;
    }
  }
  $('report-year').max=String(nowYear);
  $('report-year').value=String(nowYear);
  for(const event of ['input','change'])$('report-year').addEventListener(event,reportYearChanged);
  $('report-open').addEventListener('click',()=>{
    if($('report').open)return;
    resumeDay();
    // A close event may still be queued when a new visit starts.
    if(reportRead)stopReportRead();
    // A new Korean year can start while the previous report is still open.
    if(!reportYearEdited)$('report-year').value=String(nowYear);
    $('report').showModal();void report();
  });
  $('report-form').addEventListener('submit',e=>{e.preventDefault();void report();});
  $('report').addEventListener('close',()=>{
    if($('report').open)return;
    stopReportRead();
    $('report-content').replaceChildren();
  });
  $('print').addEventListener('click',()=>{
    resumeDay();
    if(!identity||$('dashboard').hidden||!$('report').open||$('print').disabled||
      printableReportYear===null||printableReportYear!==selectedReportYear())return;
    window.print();
  });
  window.addEventListener('pageshow',e=>{if(e.persisted){ clearPrivate();identity=null;void start(); }});
  window.addEventListener('pagehide',()=>{
    sessionTurn++;identityRevision++;identity=null;exitingOwner=null;sessionRead?.close();sessionRead=null;
    authSubscription?.unsubscribe();authSubscription=null;
    clearPrivate();
  });
  // iPad desktop mode presents a Macintosh user agent with multi-touch.
  const appleInstallHelp=(/iPad|iPhone|iPod/i.test(navigator.userAgent)||
    (/Macintosh/i.test(navigator.userAgent)&&navigator.maxTouchPoints>1))&&
    !navigator.standalone&&!window.matchMedia('(display-mode: standalone)').matches;
  window.addEventListener('beforeinstallprompt',e=>{
    e.preventDefault();installPrompt=e;$('install-box').hidden=false;
  });
  window.addEventListener('appinstalled',()=>{
    installPrompt=null;$('install-box').hidden=true;
    if($('install-help').open)$('install-help').close();
  });
  $('install').addEventListener('click',async()=>{
    if(!installPrompt){
      if(appleInstallHelp&&!$('install-help').open)$('install-help').showModal();
      return;
    }
    const prompt=installPrompt;
    installPrompt=null;$('install').disabled=true;$('install-box').hidden=true;
    try{await prompt.prompt();}
    catch{/* A consumed prompt cannot be reused. The next browser offer restores the action. */}
    finally{$('install').disabled=false;}
  });
  if(appleInstallHelp)$('install-box').hidden=false;
  $('handoff-login-hint').hidden=!canStartHandoff;
  const checkOwner=window.CoopSessionOwner?.watch(()=>identity||exitingOwner,replaced=>{
    acceptSession(null);
    if(replaced)void start();
  },'coopco-member-auth-v1');
  void start();
})();
