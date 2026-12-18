/* v1.1.0 — Two setting categories; move original controls without replacing drafts. */
(function (root) {
  'use strict';
  let lastBusiness = '#setBusinessCommon';
  const get = id => document.getElementById(id);
  function current() { return get('settingTab')?.querySelector('.nav-link.active')?.getAttribute('href') || '#setCompany'; }
  function paint() {
    const selected = current(), basic = selected === '#setCompany';
    if (!basic) lastBusiness = selected;
    const nav = get('settingTab'); if (!nav) return;
    nav.hidden = basic;
    for (const button of get('coopSettingCategories').querySelectorAll('button')) {
      const active = (button.dataset.category === 'basic') === basic;
      button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active));
    }
    const annual = ['#setTax', '#setAdvanced'].includes(selected);
    if (get('settingTargetYearRow')) get('settingTargetYearRow').hidden = !annual;
    if (get('companySettingsFooter')) get('companySettingsFooter').hidden = annual;
  }
  function select(category) {
    const nav = get('settingTab'); if (!nav) return;
    let link = nav.querySelector('a[href="' + (category === 'basic' ? '#setCompany' : lastBusiness) + '"]');
    if (!link || (category !== 'basic' && (link.parentElement.hidden || link.parentElement.classList.contains('d-none')))) link = nav.querySelector('a[href="#setBusinessCommon"]');
    root.bootstrap.Tab.getOrCreateInstance(link).show(); paint();
  }
  let contact = null;
  function mountMail(context) {
    const target = get('coopBusinessSettingsFields');
    if (!context || !target || !context.owner()) return;
    if (contact?.owner === context.owner()) return;
    contact?.clear();
    const owner = context.owner(), coop = context.coop();
    const box = document.createElement('div');
    box.id = 'memberRequestMailCard'; box.className = 'col-12';
    box.innerHTML = `<section class="coop-setting-panel" aria-labelledby="memberMailTitle">
      <h3 class="coop-setting-heading" id="memberMailTitle">조합원 업무 알림</h3>
      <div class="coop-setting-body">
        <label class="form-label small mb-1" for="memberMailAddress">수신 이메일</label>
        <div class="row g-2 align-items-center">
          <div class="col-12 col-sm"><input id="memberMailAddress" type="email" inputmode="email" autocomplete="off" maxlength="254" spellcheck="false" autocapitalize="none" class="form-control" aria-describedby="memberMailHelp memberMailStatus" disabled></div>
          <div class="col-12 col-sm-auto"><button type="button" id="memberMailSave" class="btn btn-primary w-100" disabled>이메일 저장</button></div>
        </div>
        <div id="memberMailStatus" role="status" class="small mt-1"></div>
        <div id="memberMailHelp" class="form-text">가입·추가출자·감자·탈퇴 신청 알림을 받습니다. 주소를 지우고 저장하면 이메일 알림만 꺼집니다.</div>
        <div class="form-text">텔레그램은 직원 관리 → 직원 선택 → 알림 담당에서 ‘조합원 업무 알림’을 지정하세요.</div>
      </div>
    </section>`;
    target.prepend(box);
    const input=get('memberMailAddress'), save=get('memberMailSave'), status=get('memberMailStatus');
    let baseline='', revision=null, loaded=false, pending=false, retry=false, conflict=false;
    const same=()=>contact?.owner===owner && context.owner()===owner && context.coop()===coop && box.isConnected;
    const dirty=()=>loaded && input.value.trim()!==baseline;
    function state(msg, error=false) {
      status.classList.toggle('text-danger',error);
      status.textContent=msg;
    }
    function paintControls() {
      input.disabled=!loaded||pending;
      save.disabled=pending||(!retry&&!dirty());
      save.textContent=retry?'다시 불러오기':'이메일 저장';
    }
    function checkpoint() {
      root.ERPEmployeeSettingsView?.checkpointSection('#memberRequestMailCard');
      root.ErpWorkspaceResume?.checkpoint(box);
    }
    function clear() {
      input.value=''; baseline=''; revision=null; loaded=false;
      checkpoint(); box.remove(); contact=null;
    }
    async function act(write=false,manual=false) {
      if (!same()||pending||!context.active()||(!write&&!manual&&(loaded||retry))) return;
      const draft=input.value, address=draft.trim();
      if (write) {
        if (!dirty()||conflict||retry) return;
        if (address && (!input.validity.valid || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address))) {
          state('이메일 주소를 확인해 주세요.',true); input.focus(); return;
        }
      }
      const keepDraft=conflict&&dirty();
      pending=true; paintControls();state(write?'저장 중입니다.':'불러오는 중입니다.');
      try {
        const {data,error}=await context.rpc(write?'erp_member_request_mail_set':'erp_member_request_mail_get',
          write?{p_coop:coop,p_email:address,p_revision:revision}:{p_coop:coop});
        if (!same()) return;
        if (error) throw error;
        if (data?.coop_id!==coop || typeof data.email!=='string' ||
            !(data.revision===null || typeof data.revision==='string') || (write && data.email!==address)) throw Error('RESPONSE');
        baseline=data.email;revision=data.revision;loaded=true;retry=conflict=false;
        input.value=baseline;checkpoint();
        if (keepDraft && draft.trim()!==baseline) {
          input.value=draft;state('현재 저장값: '+(baseline||'수신 꺼짐')+' · 작성 중인 주소를 확인하고 저장해 주세요.',true);
        } else state(write?(baseline?'이메일을 저장했습니다.':'이메일 알림을 껐습니다.'):'');
      } catch (e) {
        if (!same()) return;
        if (e?.code==='42501'||e?.status===401||e?.status===403) {
          input.value='';baseline='';loaded=false;revision=null;checkpoint();retry=true;
          state('조합 설정 권한을 확인해 주세요.',true);
        } else if (e?.code==='40001') {
          conflict=retry=true;state('다른 창에서 주소가 변경됐습니다. 최신값을 불러와 확인해 주세요.',true);
        } else if (!write) {
          retry=true;state('이메일 설정을 불러오지 못했습니다.',true);
        } else state(e?.code==='22023'?'이메일 주소를 확인해 주세요.':'저장 결과를 확인하지 못했습니다. 같은 주소로 다시 저장해 주세요.',true);
      } finally {
        pending=false;
        if (same()) paintControls();
      }
    }
    contact={owner,clear,load:()=>act(),dirty,busy:()=>pending,focus:()=>{select('business');root.bootstrap.Tab.getOrCreateInstance(get('settingTab').querySelector('a[href="#setBusinessCommon"]')).show();input.focus();}};
    input.addEventListener('input',()=>{if(!retry)state('');paintControls();});
    save.addEventListener('click',()=>act(!retry,true));
    input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(!save.disabled)save.click();}});
    checkpoint();
  }
  function sync() {
    const nav = get('settingTab'), company = get('setCompany'); if (!nav || !company) return;
    if (!get('coopSettingCategories')) {
      const bar = document.createElement('div'); bar.id = 'coopSettingCategories';
      bar.className = 'coop-setting-categories mb-3'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', '조합 설정 분류');
      for (const [category, title] of [['basic', '조합 기본정보'], ['business', '업무 운영 설정']]) {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'btn btn-outline-primary';
        button.textContent = title; button.dataset.category = category; button.dataset.workspaceSubmenu = '';
        button.onclick = () => select(category); bar.append(button);
      }
      nav.before(bar);
      // Category first, business tabs second, and year controls only within that context.
      if (get('settingTargetYearRow')) nav.after(get('settingTargetYearRow'));
      nav.addEventListener('shown.bs.tab', paint);
    }
    if (!get('setBusinessCommon')) {
      const item = document.createElement('li'); item.className = 'nav-item';
      const link = document.createElement('a'); link.className = 'nav-link'; link.href = '#setBusinessCommon';
      link.dataset.bsToggle = 'tab'; link.textContent = '업무 공통'; item.append(link); nav.prepend(item);
      const pane = document.createElement('div'); pane.id = 'setBusinessCommon'; pane.className = 'tab-pane fade';
      const row = document.createElement('div'); row.className = 'row g-2'; row.id = 'coopBusinessSettingsFields'; pane.append(row);
      company.parentElement.append(pane);
    }
    // Original nodes, IDs, listeners and File objects survive every category change.
    const target = get('coopBusinessSettingsFields');
    const lunch = get('companyLunchHeading')?.closest('section')?.parentElement;
    const permission = get('coopPermissionDefaultsButton')?.closest('section');
    if (permission && permission.parentElement.id !== 'coopPermissionDefaultsWrap') {
      const wrap = document.createElement('div'); wrap.className = 'col-12'; wrap.id = 'coopPermissionDefaultsWrap';
      permission.before(wrap); wrap.append(permission);
    }
    for (const card of [lunch, get('hrStructureSettingsCard'), get('coopPermissionDefaultsWrap'), get('approvalLineSettingsCard'), get('telegramApprovalSettingsCard')]) {
      if (card && card.parentElement !== target) target.append(card);
    }
    nav.querySelector('a[href="#setCompany"]').parentElement.hidden = true;
    nav.querySelector('a[href="#setAdvanced"]').textContent = '조합별 업무 기준';
    paint();
  }
  root.ERPCoopSettingsGroups = Object.freeze({sync, select, mountMail, loadMail:()=>contact?.load(), mailDirty:()=>contact?.dirty(), mailBusy:()=>contact?.busy(), clearMail:()=>contact?.clear(), focusMail:()=>contact?.focus()});
})(window);
