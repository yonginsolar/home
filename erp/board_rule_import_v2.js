// Loaded only when a document manager opens the board rule picker.
(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const pick = el('rule-package'), agenda = el('rule-agenda'), annex = el('rule-annex');
  const pane = el('rule-choices'), status = el('rule-status'), retry = el('rule-retry');
  const target = el('rule-target'), modal = el('docModal'), feedback = el('rule-feedback');
  const completed=el('rule-done');
  let offset = 0, request, owner = '', source;
  const resetLinks = () => {
    source = null;
    agenda.replaceChildren(new Option('안건 선택', ''));
    annex.replaceChildren(new Option('별첨 선택', ''));
    el('rule-links').hidden = true;
    el('rule-open').disabled = annex.disabled = true;
  };
  function close(message = '') {
    request?.abort();
    owner = ''; source = request = null;
    completed.checked=false; el('rule-open').hidden=false;
    el('rule-start').setAttribute('aria-expanded','false');
    pane.hidden = retry.hidden = true;
    pick.replaceChildren();
    resetLinks();
    status.textContent = message;
  }
  async function load(id, page = 0) {
    if (!owner || docModalOwner() !== owner || !canImportBoardRules()) return close();
    request?.abort();
    const done=completed.checked;
    const controller = request = new AbortController();
    const current = () => request === controller && !controller.signal.aborted && owner === docModalOwner() && canImportBoardRules();
    resetLinks();
    el('rule-open').hidden=done;
    retry.hidden = true;
    if (!id) {
      pick.replaceChildren(new Option('조회 중…', ''));
      pick.disabled = true;
      el('rule-prev').hidden=el('rule-next').hidden=true;
      el('rule-prev').disabled = el('rule-next').disabled = true;
    }
    status.textContent = id ? '가결 안건과 규정 별첨을 확인하고 있습니다.' : '의사록이 등록된 이사회를 찾고 있습니다.';
    try {
      const {data,error} = await runAdminMemberRead(() => _supabase.rpc('erp_board_rule_candidates',
        {p_package:id || null,p_offset:page,p_done:done}),controller.signal);
      if (!current()) return;
      if (error || !data) throw error || Error();
      if (!id) {
        offset = page;
        pick.replaceChildren(new Option('이사회 선택', ''));
        for (const row of data.meetings.slice(0,20)) pick.add(new Option([row.meeting_date,row.title].filter(Boolean).join(' · '),row.id));
        pick.disabled = !data.meetings.length;
        el('rule-prev').hidden = !page;
        el('rule-next').hidden = data.meetings.length <= 20;
        el('rule-prev').disabled = el('rule-next').disabled = false;
        status.textContent = data.meetings.length ? '' : done?'처리 완료된 규정이 없습니다.':'불러올 가결 규정이 없습니다.';
        return;
      }
      const seen = new Set();
      for (const row of data.links) {
        if (seen.has(row.agenda)) continue;
        seen.add(row.agenda);
        agenda.add(new Option('제'+row.number+'호 · '+row.subject,row.agenda));
      }
      source = {id,...data,done};
      el('rule-links').hidden = !seen.size;
      status.textContent = seen.size ? '' : '이사회에서 가결된 안건에 불러올 수 있는 규정 별첨이 없습니다.';
    } catch (error) {
      if (!current()) return;
      if (error?.code === '42501') return close('회의·규정 관리 권한을 확인해 주세요.');
      status.textContent = '자료를 불러오지 못했습니다.';
      retry.hidden = false;
      retry.onclick = () => load(id,page);
    } finally {
      if (request === controller) request = null;
    }
  }
  function toggle() {
    if (!pane.hidden) return close();
    owner = docModalOwner();
    el('rule-start').setAttribute('aria-expanded','true');
    pane.hidden = false;
    void load('');
  }
  completed.onchange=()=>load('');
  pick.onchange = () => {
    if (pick.value) return void load(pick.value);
    request?.abort();request=null;resetLinks();retry.hidden = true;status.textContent = '';
  };
  el('rule-prev').onclick = () => load('',Math.max(0,offset-20));
  el('rule-next').onclick = () => load('',offset+20);
  agenda.onchange = () => {
    annex.replaceChildren(new Option(source?.done?'처리 내용':'별첨 선택',''));
    const links=source?.links?.filter(row=>row.agenda===agenda.value)||[];
    const blocked=!source?.done&&links.some(row=>row.assembly_pending);
    status.textContent=blocked?'정관·규약 안건은 총회 의결 후 확정됩니다':'';
    annex.disabled = !agenda.value || (blocked&&links.every(row=>row.assembly_pending));
    el('rule-open').disabled = true;
    for (const row of source?.links || []) {
      if (row.agenda !== agenda.value) continue;
      const item = new Option((row.common ? '[공통] ' : '')+row.title+(row.done_as==='terms'?' · 홈페이지 관리':row.published?' · 규정 등록 완료':''),row.key);
      item.disabled = (row.published || row.assembly_pending) && !source.done;
      annex.add(item);
    }
    if(source?.done&&annex.options.length>1)annex.selectedIndex=1;
  };
  annex.onchange = () => { el('rule-open').disabled = !!source?.done || !annex.value; };
  // Convert the approved, cleaned markup to the plain-text regulation editor; never mount the HTML.
  function plain(html) {
    const tmp = document.createElement('template');
    tmp.innerHTML = html;
    const read = node => {
      if (node.nodeType === 3) return node.data;
      if (node.nodeName === 'BR') return '\n';
      const value = Array.from(node.childNodes,read).join('');
      if (/^(TH|TD)$/.test(node.nodeName)) return value.trim()+'\t';
      if (/^(P|H[1-6]|LI|DIV|TR|SECTION|BLOCKQUOTE)$/.test(node.nodeName)) return value.trim()+'\n';
      return value;
    };
    return read(tmp.content).replace(/\r/g,'').replace(/\n{3,}/g,'\n\n').trim();
  }
  el('rule-open').onclick = () => {
    if (source?.done || !owner || owner !== docModalOwner() || !canImportBoardRules() || docModalRead || docModalSave || docModalView || source?.id !== pick.value) return;
    const row = source.links.find(r => r.agenda === agenda.value && r.key === annex.value && !r.published && !r.assembly_pending);
    if (!row || !source.bodies[row.key]) return;
    const value = plain(source.bodies[row.key]);
    if (!value) { status.textContent='별첨에 불러올 본문이 없습니다.'; return; }
    docModalView = {owner,mode:'import',row,pkg:pick.value};
    el('doc-id').value = el('doc-revision-source-id').value = '';
    el('doc-modal-title').textContent = '이사회 가결 규정 검토';
    el('rule-origin').textContent = [pick.selectedOptions[0].text,agenda.selectedOptions[0].text,annex.selectedOptions[0].text].join(' / ');
    el('rule-review').hidden = false;
    el('doc-current').closest('.form-check').hidden = true;
    target.value = '';
    populateDocModalFields({title:row.title,content:value,access_scope:'MEMBERS'});
    el('doc-date').value = '';
    setDocModalReadonly(false);
    setDocRevisionHint('');
    feedback.textContent = '';
    syncDocModalSaveButton();
    showDocModal();
  };
  target.onchange = () => setDocRevisionHint(target.value ? 'revision' : '');
  function clearModal() {
    el('rule-review').hidden = true;
    el('doc-current').closest('.form-check').hidden = false;
    el('rule-origin').textContent = feedback.textContent = '';
    target.disabled = false;
    setDocModalReadonly(false);
    for (const field of modal.querySelectorAll('input,textarea')) field.value = '';
  }
  function purge() {
    close();
    target.replaceChildren();
    if (docModalView?.mode !== 'import') return;
    docModalView = null;
    clearModal();
    bootstrap.Modal.getInstance(modal)?.hide();
  }
  const errors = {
    BOARD_QUEUE_RULE_BLOCKED:'정관·규약 안건은 총회 의결 후 확정됩니다',
    RULE_SOURCE_CHANGED:'안건이나 별첨이 변경됐습니다. 최신 회의자료를 다시 불러와 주세요.',
    RULE_TARGET_CHANGED:'개정 대상이 바뀌었습니다. 규정 목록을 다시 확인해 주세요.',
    RULE_ALREADY_PUBLISHED:'이미 등록한 별첨입니다. 규정 목록을 확인해 주세요.',
    RULE_REVISION_REQUIRED:'같은 이름의 현재판이 있습니다. 개정할 규정을 선택해 주세요.',
    RULE_INPUT:'제목, 시행일, 전문과 공개 범위를 확인해 주세요.'
  };
  async function publish(view) {
    const {row,pkg} = view;
    if (!canImportBoardRules()) return purge();
    const doc = {source:target.value,updated:target.selectedOptions[0]?.dataset.updated || null,
      title:el('doc-title').value.trim(),content:el('doc-content').value.trim(),
      date:el('doc-date').value,scope:el('doc-access-scope').value,version:el('doc-version').value,
      summary:el('doc-revision-summary').value};
    if (!view.pending && !(doc.title && doc.date && doc.content && doc.scope)) {
      feedback.textContent = errors.RULE_INPUT; return;
    }
    const checkOnly = !!view.pending;
    view.pending ||= crypto.randomUUID();
    docModalSave = view;
    const current = () => docModalView === view && view.owner === JSON.stringify([adminCertificateAuthId,g_adminMemberRuntime?.coop_id]);
    function lock(frozen) {
      for (const field of modal.querySelectorAll('input,textarea,select')) field.disabled = frozen;
      syncDocModalSaveButton();
    }
    lock(true);
    feedback.textContent = '';
    let done = false;
    try {
      if (!checkOnly) {
        try {
          const {data,error} = await runAdminMemberRead(() => _supabase.rpc('erp_publish_board_rule',
            {p_package:pkg,p_agenda:row.agenda,p_key:row.key,p_revision:row.revision,p_request:view.pending,p_doc:doc}));
          if (!current()) return;
          if (error?.code === '42501') return purge();
          if (errors[error?.message]) {
            view.pending = '';
            feedback.textContent = errors[error.message];
            return;
          }
          done = !!data?.document;
        } catch (_) { /* A lost acknowledgement is not a rejection. */ }
      }
      if (!done && current()) {
        feedback.textContent = '공개 결과 확인 중…';
        const {data,error} = await runAdminMemberRead(() => _supabase.rpc('erp_board_rule_review',
          {p_package:pkg,p_request:view.pending}));
        if (!current()) return;
        if (error?.code === '42501') return purge();
        if (error || !data || !Object.hasOwn(data,'document')) throw Error();
        done = !!data.document;
        if (!done) {
          view.pending = '';
          feedback.textContent = '공개된 문서를 찾지 못했습니다. 내용을 확인한 뒤 다시 시도해 주세요.';
        }
      }
    } catch (_) {
      if (current()) feedback.textContent = '공개 여부를 확인하지 못했습니다. 결과를 다시 확인해 주세요.';
    } finally {
      if (docModalSave === view) docModalSave = null;
      if (current()) {
        lock(!!view.pending);
        if (done) {
          signalRuleUpdate();
          bootstrap.Modal.getInstance(modal)?.hide();
          close('규정을 공개했습니다.');
          resumeAdminRulesRead();
        }
      }
    }
  }
  window.BoardRuleImport = {toggle,publish,clearModal,purge,close};
})();
