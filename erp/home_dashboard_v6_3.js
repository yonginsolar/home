/* ERP home v6 — render only the confirmed, scoped server projection. */
((host) => {
  'use strict';
  const el = (tag, cls, value) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (value != null) node.textContent = value;
    return node;
  };
  const format = new Intl.NumberFormat('ko-KR', {maximumFractionDigits: 1});
  const capacityFormat = new Intl.NumberFormat('ko-KR', {maximumFractionDigits: 3});
  const num = (value, unit) => Number.isFinite(value) ? format.format(value) + unit : '';
  const signed = (value, unit) => Number.isFinite(value) ? (value > 0 ? '+' : '') + num(value, unit) : '';
  const first = (...parts) => parts.filter(Boolean).join(' · ');
  const month = (date) => Number(date.slice(5, 7)) + '월';
  const md = (date) => Number(date.slice(5, 7)) + '/' + Number(date.slice(8, 10));
  const iso = (date) => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date);
  const uuid = (id) => typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
  const taxNames = {withholding:'원천세',local_withholding:'지방소득세',vat:'부가가치세',vat_notice:'부가가치세 예정고지'};
  const approved = '/erp/approval?tab=todo';
  const approvalDraft = '/erp/approval?tab=draft';
  const members = '/erp/admin_member?scope=member_admin';
  const memberDone='✓ 가입·업무 신청 대기 0';
  const meeting = '/erp/governance';
  const meetingHref = row => (uuid(row?.id) &&
    window.CoopRoutes?.meeting({id:row.id,type:row.meeting_type==='GENERAL_ASSEMBLY'?'assembly':'board',stage:'resume'})) || meeting;
  const plantBase = '/erp/coop_power_plants';
  const plantHref = (row, canEdit) => canEdit && uuid(row?.site_id) ? plantBase + '?plant=' + row.site_id : '';
  const taxes = '/erp/accounting?work=taxes';
  const calendar = '/erp/mypage#erp-feature-mypage-calendar';
  const sign = window.CoopRoutes?.minutesAdmin({tab:'minutes'}) || '/minutes/admin_minutes?tab=minutes';
  const hrefFor = (row) => {
    if (row.kind === 'meeting') return meetingHref(row);
    if (row.kind === 'calendar') return calendar;
    if (row.kind === 'tax') return taxes;
    if (row.kind === 'education') return '/erp/participation?view=education' + (uuid(row.id) ? '&event=' + row.id : '');
    return '';
  };
  const days = (target, today) => Math.round((Date.parse(target) - Date.parse(today)) / 86400000);
  const dateBadge = (target, today) => {
    const diff = days(target,today);
    return diff > 0 ? 'D-' + diff : diff === 0 ? '오늘' : '';
  };
  function link(label, path, cls) {
    const out = el(path ? 'a' : 'span', cls, label);
    if (path) out.href = path;
    return out;
  }
  function badge(label, tone) {
    const out=el('span','hd-tag',label);
    out.dataset.tone=tone||'neutral';
    return out;
  }
  function card(title, key, calendarUrl) {
    const root = el('article', 'hd-card');
    root.dataset.card = key;
    const head = el('div', 'hd-card-head');
    head.append(el('h3','',title));
    if (calendarUrl) head.append(link('달력',calendarUrl,'hd-secondary'));
    const body = el('div','hd-body');
    const footer=el('div','hd-foot');
    root.append(head,body,footer);
    return {root,head,body,foot(items) {
      for (const text of items.filter(Boolean)) {
        if (text instanceof HTMLElement) { footer.append(text); continue; }
        const item=el('span','',text);
        if(text.startsWith('✓ ')){
          item.className='hd-done';
          if(text===memberDone)item.classList.add('hd-member-done');
          const check=el('span','hd-done-mark','✓');
          check.setAttribute('aria-hidden','true');
          item.replaceChildren(check,document.createTextNode(text.slice(1)));
        }
        footer.append(item);
      }
    }};
  }
  function kpi(title, value, sub, tag, href, kind, tone) {
    const root = link(null,href,'hd-card hd-kpi');
    root.dataset.card=kind;
    const head = el('div','hd-card-head');
    head.append(el('strong','',title));
    if (tag) head.append(badge(tag,tone));
    const body=el('div','hd-body');
    body.append(el('span','hd-kpi-value',value));
    root.append(head,body,el('div','hd-foot',sub));
    return root;
  }
  function detail(body, label, value, tone) {
    if (!value) return;
    const row=el('div','hd-row');
    const amount=el('strong','hd-value',value);
    if(tone) amount.dataset.tone=tone;
    row.append(el('span','hd-muted',label),amount);
    body.append(row);
  }
  const formLabels = Object.freeze({expense:'지출결의서',leave:'휴가 신청',proposal:'일반품의서',notice:'공문'});
  const formIcons = Object.freeze({expense:'💳',leave:'🗓️',proposal:'📝',notice:'📄'});
  function mount(root, {retry, tasks, runtime}) {
    const state=el('div','hd-status'), layout=el('div','hd-layout'), retryButton=el('button','hd-secondary','다시 확인');
    const stateLabel=el('span','', '대시보드를 불러오는 중…');
    stateLabel.setAttribute('role','status');
    retryButton.type='button';retryButton.hidden=true;retryButton.onclick=retry;
    state.append(stateLabel,retryButton);
    root.replaceChildren(state,layout);root.hidden=false;
    let ready=false, retryOwnsFocus=false;
    const taskFocus=()=>root.querySelector('[data-card="tasks"] h3');
    function showState(mode,kind) {
      if(mode==='changed'&&ready){
        // Keep unrelated cards and their layout usable while the scoped snapshot is in flight.
        root.setAttribute('aria-busy','true');
        const targets={
          member:'.hd-member-task,.hd-member-done,[data-card="members-kpi"],[data-card="members"]',
          approval:'[data-task="approval"],[data-card="approval-kpi"],[data-card="quick-approval"]',
          signature:'[data-task="unsigned"],[data-task="minute-review"],[data-card="meeting-kpi"]',
          insurance:'[data-task="insurance"]',tax:'[data-task="tax"]',
          festival:'[data-task="receipts"],[data-task="inventory"],[data-task="material"]'
        };
        const pending=targets[kind]+',[data-card="tasks"] .hd-empty,[data-card="tasks"] .hd-foot';
        for(const node of layout.querySelectorAll(pending)){
          node.style.visibility='hidden';
          node.inert=true;
        }
        return;
      }
      if(mode==='loading')retryOwnsFocus=document.activeElement===retryButton;
      if (mode !== 'loading') {
        // On an access or read error don't show old counts as confirmed.
        layout.replaceChildren();ready=false;
      }
      state.hidden=ready;retryButton.hidden=mode!=='error'&&!retryOwnsFocus;
      retryButton.setAttribute('aria-disabled',String(mode!=='error'));
      retryButton.onclick=mode==='error'?retry:null;
      root.setAttribute('aria-busy',String(mode==='loading'));
      stateLabel.textContent=mode==='error'?'대시보드를 불러오지 못했습니다. 다시 확인해 주세요.':'대시보드를 불러오는 중…';
    }
    function set(data) {
      const today=data.today;
      if (!iso(today)||!Array.isArray(data.schedule)) throw Error('DASHBOARD_SNAPSHOT_UNAVAILABLE');
      const {members:m,approval:a,accounting:acc,meetings}=data;
      const plants=(runtime?.()?.sector||'energy')==='energy'?data.plants:null;
      const tasksByKey=new Map(data.items.map(item=>[item.key,item.count]));
      const tax=acc?.next_tax;
      const nextTax=tax&&iso(tax.date)&&Object.hasOwn(taxNames,tax.kind) ? '다음 '+md(tax.date)+' '+taxNames[tax.kind] : '';
      const completed=Array.isArray(acc?.tax_completed) ? acc.tax_completed.filter(k=>Object.hasOwn(taxNames,k)).map(k=>taxNames[k]) : [];
      const taxBadge=acc?.tax_total>0 ? acc.tax_done===acc.tax_total?month(today)+' 세무 완료':month(today)+' 세무 확인 '+num(acc.tax_total-acc.tax_done,'건') : '';
      const now=meetings?.next&&iso(meetings.next.date)?meetings.next:null;
      const ownTodo=a?.can_inbox===true?tasksByKey.get('approval'):null;
      const kpis=el('div','hd-grid hd-kpis');
      if(m)kpis.append(kpi('활동 조합원',num(m.active,'명'),first(
        Number.isFinite(m.capital)?'납입 '+num(m.capital,'원'):'출자금 장부 내역 없음',
        m.withdrawals_open>0&&'탈퇴 정산 '+num(m.withdrawals_open,'건')),m.joined>0?'이달 '+signed(m.joined,'명'):'',members,'members-kpi','good'));
      if(a)kpis.append(kpi('진행 중 전자결재',Number.isFinite(ownTodo)?'내 결재 대기 '+num(ownTodo,'건'):'내 상신 진행 '+num(a.pending,'건'),
        first(Number.isFinite(a.physical)&&'실물 결재 대기 '+num(a.physical,'건'),Number.isFinite(a.completed)&&'누적 완료 '+num(a.completed,'건')),
        Number.isFinite(ownTodo)&&a.pending>0?'내 상신 진행 '+num(a.pending,'건'):'',a.can_inbox===true?approved:approvalDraft,'approval-kpi','active'));
      if(acc) {
        const cash=Number.isFinite(acc.month_cash_entries);
        const summary=cash ? acc.month_cash_entries===0 ? '이달 입출금 0건'
          : first(Number.isFinite(acc.month_inflow)&&'이달 입금 '+num(acc.month_inflow,'원'),
            Number.isFinite(acc.month_outflow)&&'지출 '+num(acc.month_outflow,'원'))
          : Number.isFinite(acc.year_entries)&&'올해 '+num(acc.year_entries,'건');
        kpis.append(kpi('회계 · 세무',cash?month(today)+' 입출금 '+num(acc.month_cash_entries,'건')
          : num(acc.month_entries,'건')+' ('+month(today)+' 분개)',first(summary,nextTax),
          taxBadge,'/erp/accounting','accounting-kpi',acc.tax_done===acc.tax_total?'good':'due'));
      }
      if(meetings)kpis.append(kpi('다가오는 회의',now?.title||'예정된 회의 없음',
        first(now?.date,Number.isFinite(meetings.unsigned)&&'의사록 미서명 '+num(meetings.unsigned,'건')),
        now?dateBadge(now.date,today):'',meetingHref(now),'meeting-kpi','due'));
      kpis.dataset.columns=kpis.childElementCount;

      const main=el('div','hd-grid hd-main');
      const todo=card('지금 처리·확인할 항목','tasks');
      todo.root.querySelector('h3').tabIndex=-1;
      const pending=[];
      for (const item of data.items) if (item.count>0&&(item.key!=='approval'||a?.can_inbox===true)) {
        const action=tasks[item.key];
        if (action) pending.push({label:action.label, count:item.count, href:action.href, run:action.run, key:item.key});
      }
      if(now)pending.push({label:first('예정 회의 확인',now.title),note:now.date,href:meetingHref(now),key:'meeting'});
      for(const item of Array.isArray(data.minute_reviews)?data.minute_reviews:[]){
        if(!meetings||!uuid(item?.id)||!['MINUTES','GENERAL_ASSEMBLY'].includes(item.type))continue;
        const url=new URL(sign,location.origin);
        if(uuid(item.package)){
          url.searchParams.set(item.type==='MINUTES'?'boardFlow':'assemblyFlow',item.package);
          url.searchParams.set('scope','minutes');
          url.searchParams.set('stage','signature');
        } else url.searchParams.set('reviewDue',item.id);
        pending.push({label:first('서명 개시',item.title),note:'열람 7일 경과',href:url.pathname+url.search,key:'minute-review'});
      }
      for(const p of Array.isArray(plants?.list)?plants.list:[])if(p.health==='alert') {
        pending.push({label:first('발전소 점검 필요',p.name),note:p.reason==='communication'?'통신 끊김':'점검 필요',
          href:plantHref(p,plants.can_edit),key:'plant-alert'});
      }
      if(meetings?.unsigned>0)pending.push({label:'의사록 미서명',count:meetings.unsigned,href:sign,key:'unsigned'});
      if(data.setup?.pending_count>0)pending.push({label:'조합 설정 미등록 확인',count:data.setup.pending_count,run:tasks.setup.run,key:'setup'});
      for (const item of pending) {
        const interactive=!!(item.run||item.href);
        const node=item.run?el('button','hd-row hd-action'):link(null,item.href,interactive?'hd-row hd-action':'hd-row');
        if(item.run){node.type='button';node.onclick=()=>item.run(node);}
        node.dataset.task=item.key;
        if(['signup','extra_capital','member'].includes(item.key))node.classList.add('hd-member-task');
        const actions=el('span','hd-task-actions');
        const actionLabel=el('span','hd-task-cta','확인');
        // The row is the only link/button; its visual affordance adds no tab stop.
        actionLabel.setAttribute('aria-hidden','true');
        actions.append(badge(item.note||num(item.count,item.key.startsWith('contract_')?'명':'건'),
          item.key==='plant-alert'?'alert':['meeting','setup','minute-review'].includes(item.key)?'due':'active'));
        if(interactive)actions.append(actionLabel);
        node.append(el('span','',item.label),actions);
        todo.body.append(node);
      }
      if (!pending.length) todo.body.append(el('p','hd-empty','현재 처리 대기 중인 항목이 없습니다.'));
      const contracts=['contract_target','contract_missing','contract_terms','contract_signatures'];
      todo.foot([
        completed.length&&'✓ '+month(today)+' '+completed.join('·')+' 완료',
        tasksByKey.get('signup')===0&&(tasksByKey.get('extra_capital')??0)===0&&tasksByKey.get('member')===0&&memberDone,
        meetings?.unsigned===0&&'✓ 의사록 미서명 0',
        contracts.every(k=>tasksByKey.get(k)===0)&&'✓ 계약 대기 0',
        tasksByKey.get('insurance')===0&&'✓ 입사·퇴사 서류 대기 0',
        tasksByKey.get('receipts')===0&&'✓ 현금영수증 대기 0'
      ]);

      const timeline=card('다가오는 일정','schedule',data.calendar===true?calendar:'');
      const types={meeting:'회의',calendar:'전사 일정',education:'교육·행사',tax:'세무'};
      for (const row of data.schedule) {
        if (!iso(row?.date)||!Object.hasOwn(types,row.kind)) continue;
        const title=row.kind==='tax'&&Object.hasOwn(taxNames,row.tax)?taxNames[row.tax]:row.title;
        if (typeof title!=='string'||!title) continue;
        const node=link(null,hrefFor(row),'hd-row hd-action');node.dataset.eventKind=row.kind;
        const copy=el('span','hd-event');
        copy.append(el('strong','',title),el('span','hd-muted',first(md(row.date),types[row.kind])));
        const deadline=dateBadge(row.date,today);
        node.append(copy,badge(row.ended===true?'종료':deadline||'진행 중',
          row.ended===true?'neutral':deadline==='오늘'?'today':deadline?'due':'active'));
        timeline.body.append(node);
      }
      if (!timeline.body.childElementCount) timeline.body.append(el('p','hd-empty','표시할 일정이 없습니다.'));
      main.append(todo.root,timeline.root);

      const bottom=el('div','hd-grid hd-bottom');
      if(m) {
        const cardM=card('조합원 · 출자금','members');
        detail(cardM.body,'정상 조합원',num(m.active,'명'));
        detail(cardM.body,'탈퇴 조합원',num(m.withdrawn,'명'));
        detail(cardM.body,'납입 출자금',num(m.capital,'원')||'납입 내역 없음',Number.isFinite(m.capital)?'capital':'');
        if(Number.isSafeInteger(m.capital_unposted_count)&&m.capital_unposted_count>0)
          cardM.body.lastElementChild.append(badge('미전표 '+num(m.capital_unposted_count,'건'),'due'));
        detail(cardM.body,'이달 신규 가입',num(m.joined,'명'));
        detail(cardM.body,'이달 출자금 변동',signed(m.capital_delta,'원'),m.capital_delta>0?'increase':m.capital_delta<0?'decrease':'');
        cardM.foot([
          Number.isFinite(m.staff)&&'재직 직원 '+num(m.staff,'명'),
          Number.isSafeInteger(m.meeting_pending)&&m.meeting_pending>0&&link(
            '감자·탈퇴 총회 의결 대기 '+num(m.meeting_pending,'건'),
            members+'&tab=applications&sub=capital-returns','hd-foot-link hd-meeting-pending')
        ]);
        bottom.append(cardM.root);
      }
      if(plants&&Array.isArray(plants.list)) {
        const cardP=card('발전소 현황','plants');
        const allGood=plants.operating>0&&plants.normal===plants.operating;
        if(plants.alerts>0)cardP.head.append(badge('● '+num(plants.alerts,'개소')+' 점검 필요','alert'));
        else if(allGood)cardP.head.append(badge('● 이상 없음','good'));
        if(allGood)cardP.body.append(el('p','hd-plant-summary','운영 발전소 '+num(plants.operating,'개소')+' 모두 정상'));
        else if(!plants.operating&&plants.preparing>0)cardP.body.append(el('p','hd-muted','준비중 '+num(plants.preparing,'개소')));
        for(const p of plants.list) {
          const href=plantHref(p,plants.can_edit);
          const line=href?link(null,href,'hd-row hd-action'):el('div','hd-row');
          if(p.health==='alert')line.dataset.plantAlert='';
          const name=el('span','hd-event');
          name.append(el('strong','',p.name),el('span','hd-muted',first(num(p.kw,' kW'),p.status)));
          line.append(name);
          if(p.health==='alert')line.append(badge(p.reason==='communication'?'통신 끊김':p.reason==='late'?'수집 지연':'점검 필요','alert'));
          else if(p.health==='night')line.append(badge('야간 대기','neutral'));
          else if(p.health==='ok')line.append(badge('정상','good'));
          cardP.body.append(line);
        }
        if(plants.count>plants.list.length) cardP.body.append(el('p','hd-muted','외 '+num(plants.count-plants.list.length,'곳')));
        const totalCapacity=Number.isFinite(plants.total_capacity_kw)?capacityFormat.format(plants.total_capacity_kw):'—';
        cardP.foot([
          Number.isFinite(plants.count)&&el('strong','hd-plant-total','총 '+num(plants.count,'개소')+' · '+totalCapacity+' kW'),
          plants.can_edit&&link('발전소 관리',plantBase,'hd-foot-link')
        ]);
        bottom.append(cardP.root);
      }
      if(a) {
        const quick=card('빠른 결재','quick-approval');
        const grid=el('div','hd-forms');
        for(const key of Array.isArray(data.forms)?data.forms:[]) {
          if(!Object.hasOwn(formLabels,key))continue;
          const tabs=host.ErpWorkspaceFeatureTabs;
          const tab=tabs?.fromKey('approval-form-'+key);
          if(!tab||!tabs.usable(tab,runtime()))continue;
          const route=tabs.href(tab.route,tab.key);
          const tile=link(null,host.ErpWorkspaceRoute?.address(route)||route,'hd-secondary hd-form-tile');
          const icon=el('span','hd-form-icon',formIcons[key]);icon.setAttribute('aria-hidden','true');
          tile.append(icon,el('span','',formLabels[key]));
          grid.append(tile);
        }
        if(grid.childElementCount)quick.body.append(grid);
        else quick.body.append(link('전자결재 열기',a.can_inbox===true?approved:approvalDraft,'hd-secondary'));
        quick.foot([Number.isFinite(a.pending)&&'내 상신 진행 '+num(a.pending,'건'),Number.isFinite(a.physical)&&'실물 결재 대기 '+num(a.physical,'건')]);
        bottom.append(quick.root);
      }
      bottom.dataset.columns=bottom.childElementCount;
      const focusRetry=document.activeElement===retryButton;
      layout.replaceChildren(...[kpis,main,bottom].filter(row=>row.childElementCount));ready=true;
      root.setAttribute('aria-busy','false');state.hidden=true;
      if(focusRetry)taskFocus()?.focus({preventScroll:true});
    }
    showState('loading');
    return {set,showState,clear:()=>{root.hidden=true;root.replaceChildren();}};
  }
  host.ErpHomeDashboard = Object.freeze({mount});
})(window);
