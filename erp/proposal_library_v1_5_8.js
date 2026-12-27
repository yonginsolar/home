/* UI modal revision: 20261013.1 — preserve business versions, authority and drafts. */
/* Version: v1.5.8 | Reflect the reset document type in the library. */
(() => {
  'use strict';
  const TABLE = 'erp_proposals';
  const BUCKET = 'erp-proposal-library';
  const COLUMNS = 'id,name,revision,object_path,sha256,updated_at';
  const encoder = new TextEncoder();
  const hash = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((v) => v.toString(16).padStart(2, '0')).join('');
  function init(hooks) {
    const byId = (id) => document.getElementById(id);
    const select = byId('proposalSiteSelect'), name = byId('savedProposalName'), status = byId('libraryStatus');
    const save = byId('saveSiteButton'), copy = byId('copySiteButton');
    const form = byId('proposalForm');
    let current = null, rows = [], busy = false, dirty = false, pending = null, available = false;
    let committedSelection = '';
    const kind = value => ['school','general'].includes(value) ? value : 'public';
    let presetFilter = kind(hooks.getFacilityType?.());
    // localStorage holds only the server ID. Explicit apply drafts use account-scoped IndexedDB.
    const resumeKey = hooks.userId ? `yonginsolar.erp.proposal-current.v1.${hooks.coopId}.${hooks.userId}` : '';
    let resumeId = '', rememberFailed = false;
    try { resumeId = resumeKey ? localStorage.getItem(resumeKey) || '' : ''; } catch (_) { rememberFailed = true; }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resumeId)) resumeId = '';
    const hadSavedSession = Boolean(resumeId);
    let localRestorePending = Boolean(resumeKey && window.ProposalDrafts), hadLocalDraft = false;
    let localDraftPresent = false, draftHash = null, edits = 0;
    const draftKey = `${resumeKey}.draft`;
    const say = (message) => { status.textContent = message; };
    const markDirty = () => { dirty = true; edits++; say('수정한 내용은 아직 ERP에 저장되지 않았습니다.'); };
    const remember = (id) => {
      if (!resumeKey) return;
      try { if (id) localStorage.setItem(resumeKey, id); else localStorage.removeItem(resumeKey); rememberFailed = false; }
      catch (_) { rememberFailed = true; }
    };
    const rememberNotice = () => rememberFailed ? ' 이 브라우저는 마지막 작업을 기억하지 못하므로, 새로고침 후 보관함에서 직접 불러와 주세요.' : '';
    function assertRestored() {
      if (resumeId || localRestorePending) throw new Error('마지막 저장본을 아직 불러오지 못했습니다. 「목록 새로고침」으로 다시 시도하거나 다른 제안서를 불러와 주세요. 새 작업은 「새 대상지 추가」로 시작할 수 있습니다.');
    }
    const request = async (promise) => {
      let timer;
      try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('보관함 응답이 늦습니다. 연결을 확인한 뒤 다시 시도해 주세요.')), 12000); })]); }
      finally { clearTimeout(timer); }
    };
    async function clearLocalDraft() {
      if (draftHash && resumeKey && window.ProposalDrafts) {
        try { await window.ProposalDrafts.remove(draftKey, draftHash); draftHash = null; }
        catch (error) { localRestorePending = true; throw error; }
      }
      localDraftPresent = false; localRestorePending = false;
    }
    async function detach() {
      await clearLocalDraft();
      current = null; pending = null; dirty = false; resumeId = ''; remember('');
      save.disabled = false; copy.disabled = true; byId('printTopButton').disabled = false;
      name.value = ''; save.textContent = '새 이름으로 저장'; select.value = committedSelection = '';
    }
    function options() {
      const selected = select.value;
      select.replaceChildren(new Option(presetFilter === 'general' ? '제안서를 선택해 주세요' : '대상지를 선택해 주세요', ''));
      const isSchool = presetFilter === 'school';
      const presets = document.createElement('optgroup');
      presets.label = isSchool ? '학교 기본 대상지 · 새 제안서 시작' : '공공기관 기본 대상지 · 새 제안서 시작';
      window.ProposalPresets.items
        .filter((site) => site.fields.facilityType === presetFilter)
        .forEach((site) => presets.append(new Option(site.name, `preset:${site.id}`)));
      if (presets.children.length) select.append(presets);
      const saved = document.createElement('optgroup'); saved.label = 'ERP에 저장한 제안서 · 최근 200개';
      rows.forEach((row) => saved.append(new Option(row.name, `saved:${row.id}`)));
      if (current && !rows.some((row) => row.id === current.id)) saved.append(new Option(current.name, `saved:${current.id}`));
      select.append(saved); select.value = selected;
    }
    function setPresetFilter(next, { syncDocument = true, resetSelection = true } = {}) {
      presetFilter = kind(next);
      for (const name of ['public','school','general']) {
        const button = byId(`${name}ProposalKindButton`);
        button.classList.toggle('active', presetFilter === name);
        button.setAttribute('aria-pressed', String(presetFilter === name));
      }
      byId('proposalSiteSelectLabel').textContent = presetFilter === 'general' ? '저장한 제안서'
        : presetFilter === 'school' ? '학교 기본 대상지 또는 저장한 제안서' : '공공기관 기본 대상지 또는 저장한 제안서';
      byId('newSiteButton').textContent = presetFilter === 'general' ? '새 범용 제안서' : presetFilter === 'school' ? '새 학교 추가' : '새 공공시설 추가';
      if (resetSelection) select.value = committedSelection = '';
      options();
      if (syncDocument && hooks.setFacilityType?.(presetFilter)) markDirty();
    }
    function showListSummary() {
      const presets=window.ProposalPresets.items;
      say(`저장한 제안서 ${rows.length}개${presets.length?` · 공공기관 ${presets.filter(p=>p.fields.facilityType==='public').length}곳 · 학교 ${presets.filter(p=>p.fields.facilityType==='school').length}곳`:''}. 사진과 최종 수정 문구도 함께 보관합니다.`);
    }
    async function refresh() {
      const { data, error } = await request(hooks.client.from(TABLE).select('id,name').eq('coop_id', hooks.coopId).order('updated_at', { ascending: false }).limit(200));
      if (error) throw error;
      rows = data || []; available = true; options();
      showListSummary();
    }
    async function run(action) {
      if (busy) return;
      busy = true; form.inert = true; byId('previewFrame').inert = true; byId('printTopButton').disabled = true;
      try { await action(); }
      catch (error) {
        const code = String(error?.code || '');
        say(code === '23505' ? '같은 이름의 제안서가 있습니다. 다른 이름으로 저장하거나 기존 제안서를 불러와 수정해 주세요.'
          : error?.message?.match(/[가-힣]/) ? error.message : 'ERP 보관함에 연결하지 못했습니다. 내용은 현재 화면에 남아 있습니다. 연결을 확인하고 다시 시도해 주세요.');
        if (resumeId || localRestorePending) say(`${status.textContent} 마지막 저장본은 변경하지 않았습니다. 「목록 새로고침」을 눌러 다시 불러와 주세요.`);
        console.warn('[proposal-library] operation failed', code || 'REQUEST_FAILED');
      } finally {
        busy = false; form.inert = false; byId('previewFrame').inert = false;
        save.disabled = Boolean(resumeId || localRestorePending); copy.disabled = Boolean(resumeId || localRestorePending) || !current;
        byId('printTopButton').disabled = Boolean(resumeId || localRestorePending);
      }
    }
    async function mayReplace() {
      return !(dirty || hooks.isDirty()) || (await window.CoopDialog.confirm('현재 화면의 저장하지 않은 변경을 버리고 다른 제안서를 열까요? 보관하려면 취소 후 먼저 저장해 주세요.'));
    }
    async function readSnapshot(row) {
      const { data, error } = await request(hooks.client.storage.from(BUCKET).download(row.object_path));
      if (error) throw error;
      const bytes = await request(data.arrayBuffer());
      if (bytes.byteLength > 20 * 1024 * 1024 || await hash(bytes) !== row.sha256) throw new Error('저장 파일의 무결성 확인에 실패했습니다. 현재 내용을 유지합니다.');
      return JSON.parse(new TextDecoder().decode(bytes));
    }
    async function load(value) {
      if (!(await mayReplace())) return;
      if (value.startsWith('preset:')) {
        const preset = window.ProposalPresets.items.find((site) => `preset:${site.id}` === value);
        if (!preset) return;
        await hooks.newSite(preset);
        setPresetFilter(preset.fields.facilityType, { syncDocument: false, resetSelection: false });
        await detach(); name.value = preset.name; dirty = true;
        select.value = committedSelection = value;
        say('기본 대상지를 불러왔습니다. 주소·사진·설치 계획을 보완하고 이름을 정해 저장하세요.');
        return;
      }
      await loadSaved(value.slice(6));
    }
    async function loadSaved(id) {
      // Resolve current metadata, even outside the recent-200 list, before restoring.
      const { data: row, error } = await request(hooks.client.from(TABLE).select(COLUMNS).eq('coop_id', hooks.coopId).eq('id', id).single());
      if (error) throw error;
      if (!row) throw new Error('저장한 제안서를 찾을 수 없거나 열람 권한이 없습니다. 보관함에서 다른 제안서를 선택해 주세요.');
      const snapshot = await readSnapshot(row);
      await hooks.restore(snapshot);
      setPresetFilter(snapshot?.fields?.facilityType, { syncDocument: false, resetSelection: false });
      await clearLocalDraft();
      current = row; pending = null; dirty = false; name.value = row.name;
      resumeId = ''; remember(row.id); options(); select.value = committedSelection = `saved:${row.id}`;
      copy.disabled = false; save.textContent = '변경 내용 저장';
      window.ErpWorkspaceResume?.checkpoint(form);
      say(hooks.hasRestoreMismatch?.()
        ? `「${row.name}」의 입력값·사진·표시 영역을 불러왔습니다. 현재 서식과 맞지 않는 옛 수정 문구가 있어 저장·출력은 중지했습니다. 「문구 확인」을 누르면 사진과 표시 영역을 유지한 채 최신 서식으로 전환할 수 있습니다.${rememberNotice()}`
        : `「${row.name}」을 사진·표시 영역·수정 문구와 함께 불러왔습니다.${rememberNotice()}`);
    }
    const conflict = () => new Error('다른 컴퓨터에서 이 제안서를 수정했습니다. 현재 내용을 보관하려면 이름을 바꿔 「사본으로 저장」하세요. 기존 자료는 덮어쓰지 않았습니다.');
    const unconfirmed = () => new Error('저장 결과를 확인하지 못했습니다. 내용을 유지했습니다. 같은 이름으로 다시 저장하면 이전 요청부터 확인합니다.');
    function matches(row, target) {
      return row?.id === target.id && row.revision === target.revision &&
        row.sha256 === target.sha256 && row.object_path === target.object_path && row.name === target.name;
    }
    async function findCommit(target) {
      const { data, error } = await request(hooks.client.from(TABLE).select(COLUMNS)
        .eq('coop_id', hooks.coopId).eq('id', target.id).maybeSingle());
      if (error) throw unconfirmed();
      if (matches(data, target)) return data;
      if (target.expected ? data?.revision !== target.expected : data) {
        pending = null;
        throw conflict();
      }
      return null;
    }
    async function ensureObject(target, bytes) {
      if (target.uploaded) return;
      if (!target.uploadStarted) {
        target.uploadStarted = true;
        try {
          const { error } = await request(hooks.client.storage.from(BUCKET).upload(target.object_path,
            new Blob([bytes], { type: 'application/json' }), { contentType: 'application/json', upsert: false }));
          if (!error) { target.uploaded = true; return; }
        } catch (_) { /* A dropped response does not imply a missing object. */ }
      }
      try {
        await readSnapshot(target);
        target.uploaded = true;
      } catch (error) {
        if (Number(error?.statusCode || error?.status) === 404 || error?.code === 'NoSuchKey') target.uploadStarted = false;
        throw unconfirmed();
      }
    }
    async function commit(target, bytes) {
      await ensureObject(target, bytes);
      const changes = { name: target.name, revision: target.revision, object_path: target.object_path, sha256: target.sha256 };
      const write = target.expected
        ? hooks.client.from(TABLE).update(changes).eq('id', target.id).eq('coop_id', hooks.coopId).eq('revision', target.expected)
        : hooks.client.from(TABLE).insert({ id: target.id, coop_id: hooks.coopId, ...changes });
      target.sent = true;
      let result;
      try { result = await request(write.select(COLUMNS)); }
      catch (error) { result = { error }; }
      if (matches(result.data?.[0], target)) return result.data[0];
      const saved = await findCommit(target);
      if (saved) return saved;
      if (result.error?.code === '23505') throw result.error;
      throw unconfirmed();
    }
    async function persist(asCopy) {
      assertRestored();
      const title = name.value.trim();
      if (!title) { say('저장할 이름을 입력해 주세요.'); return; }
      if (!available) await refresh();
      const payload = await hooks.snapshot();
      const generation = edits;
      const previous = pending;
      const saved = previous?.sent ? await findCommit(previous) : null;
      // prepareOutput stamps the time on every click. Compare against the original
      // timestamp, but never reuse a revision if the actual draft or photo changed.
      let bytes, sha256;
      if (previous && previous.name === title && previous.asCopy === asCopy) {
        const fields = { ...payload.fields, ...previous.stamp };
        bytes = encoder.encode(JSON.stringify({ ...payload, fields }));
        sha256 = await hash(bytes);
      }
      if (!previous || previous.sha256 !== sha256) {
        if (saved) return finishSave(saved, true);
        bytes = encoder.encode(JSON.stringify(payload));
        if (bytes.byteLength > 20 * 1024 * 1024) throw new Error('사진을 포함한 저장 용량이 20MB를 넘었습니다. 사진 용량을 줄여 주세요.');
        sha256 = await hash(bytes);
        const id = !asCopy && current ? current.id : crypto.randomUUID();
        const revision = crypto.randomUUID();
        pending = { id, revision, name: title, sha256, asCopy,
          expected: !asCopy && current ? current.revision : null,
          stamp: { proposalDate: payload.fields.proposalDate, proposalVersion: payload.fields.proposalVersion },
          object_path: `${hooks.coopId}/${id}/${revision}.json` };
      }
      const target = pending;
      say('사진과 수정 문구를 비공개 보관함에 저장하고 있습니다…');
      const row = saved || await commit(target, bytes);
      await finishSave(row, generation !== edits, generation);
    }
    async function finishSave(row, changed, generation) {
      // Verify the committed file too; metadata success alone is not sufficient.
      await readSnapshot(row);
      if (!changed && generation === edits) await clearLocalDraft();
      changed = changed || generation !== edits;
      current = row; pending = null; dirty = changed; copy.disabled = false; save.textContent = '변경 내용 저장';
      remember(row.id);
      rows = [row, ...rows.filter((item) => item.id !== row.id)].slice(0, 200);
      options(); select.value = committedSelection = `saved:${row.id}`;
      if (changed) { say('이전 저장이 완료되었습니다. 이후 변경한 내용은 아직 저장되지 않았습니다.'); return; }
      window.ErpWorkspaceResume?.checkpoint(form);
      say(`「${row.name}」 저장 완료. 새로고침해도 사진과 수정 내용이 함께 열립니다.${rememberNotice()}`);
    }
    async function startNew(next) {
      if (!(await mayReplace())) return;
      await hooks.newSite({ fields:next === 'general' ? {facilityType:'general'} : window.ProposalPresets.blank(next) });
      await detach();
      setPresetFilter(next, {syncDocument:false}); dirty = true;
      say(next === 'general' ? '새 범용 제안서입니다. 제목과 필요한 항목만 입력하세요.' : next === 'school'
        ? '새 학교 제안서를 시작합니다. 학교 정보와 설치 계획을 입력해 저장해 주세요.'
        : '새 공공시설 제안서를 시작합니다. 대상지 정보를 입력해 저장해 주세요.');
    }
    setPresetFilter(presetFilter, { syncDocument: false, resetSelection: false });
    for (const next of ['public','school','general']) byId(`${next}ProposalKindButton`).addEventListener('click', () => {
      if (next === presetFilter) return;
      if (next === 'general' || presetFilter === 'general') return run(() => startNew(next));
      setPresetFilter(next);
    });
    select.addEventListener('change', () => {
      const selected = select.value;
      if(!selected||busy||selected===committedSelection) {select.value=committedSelection;return;}
      const returnFocus = document.activeElement===select;
      void run(async () => {
        try { await load(selected); }
        finally { select.value=committedSelection; }
      }).finally(()=>{if(returnFocus&&document.activeElement===document.body)select.focus({preventScroll:true});});
    });
    byId('newSiteButton').addEventListener('click', () => run(() => startNew(presetFilter)));
    save.addEventListener('click', () => run(() => persist(false)));
    copy.addEventListener('click', () => run(() => persist(true)));
    async function restoreLocalDraft() {
      const record = await window.ProposalDrafts.read(draftKey);
      if (!record) { localRestorePending = false; return; }
      localDraftPresent = true;
      const bytes = encoder.encode(record.payload || '');
      if (bytes.byteLength > 20 * 1024 * 1024 || await hash(bytes) !== record.sha256) throw new Error('이 브라우저의 임시 보관 내용을 확인하지 못했습니다. 원본은 유지했습니다.');
      const draft = JSON.parse(record.payload);
      if (draft.format !== 1) throw new Error('지원하지 않는 임시 보관 형식입니다.');
      let serverChanged = false;
      if (draft.current) {
        const check = await request(hooks.client.from(TABLE).select(COLUMNS).eq('coop_id', hooks.coopId).eq('id', draft.current.id).single());
        if (check.error || !check.data) throw new Error('임시 보관한 제안서의 ERP 열람 권한을 확인하지 못했습니다. 다시 시도해 주세요.');
        serverChanged = check.data.revision !== draft.current.revision;
      }
      await hooks.restore(draft.snapshot);
      setPresetFilter(draft.snapshot?.fields?.facilityType, { syncDocument: false, resetSelection: false });
      draftHash = record.sha256;
      current = draft.current || null; name.value = String(draft.name || '').slice(0, 100);
      pending = null; dirty = true; hadLocalDraft = true; localRestorePending = false; resumeId = '';
      remember(current?.id || ''); options(); select.value = committedSelection = current ? `saved:${current.id}` : '';
      save.textContent = current ? '변경 내용 저장' : '새 이름으로 저장';
      say('이 브라우저에서 마지막으로 반영한 입력값·사진·표시 영역을 복원했습니다. ERP 보관함 저장과는 별도입니다.' + (serverChanged ? ' 다른 컴퓨터에서 ERP 저장본이 바뀌었습니다. 현재 내용을 보관하려면 이름을 바꿔 「사본으로 저장」하세요.' : ''));
    }
    const applyLocally = (render) => run(async () => {
      assertRestored();
      if (await render() === false) return;
      const snapshot = await hooks.snapshot();
      if (!resumeKey || !window.ProposalDrafts) throw new Error('브라우저 임시 보관을 시작하지 못했습니다. ERP에 이름을 붙여 저장해 주세요.');
      const payload = JSON.stringify({format: 1, snapshot, current, name: name.value});
      const bytes = encoder.encode(payload);
      if (bytes.byteLength > 20 * 1024 * 1024) throw new Error('임시 보관 용량이 20MB를 넘었습니다. 사진 용량을 줄여 주세요.');
      const sha256 = await hash(bytes);
      if (!await window.ProposalDrafts.write(draftKey, {payload, sha256}, draftHash)) {
        throw new Error('다른 탭에서 임시 보관 내용이 바뀌었습니다. 현재 입력과 사진은 유지했습니다. ERP에 보관하려면 이름을 붙여 저장해 주세요.');
      }
      draftHash = sha256;
      const verified = await window.ProposalDrafts.read(draftKey);
      if (verified?.sha256 !== sha256 || verified?.payload !== payload) throw new Error('임시 보관 결과를 확인하지 못했습니다. 다른 탭의 작업 여부를 확인하고 다시 반영해 주세요.');
      localDraftPresent = true; dirty = true;
      say('입력값과 사진을 제안서에 반영하고 이 브라우저에 임시 보관했습니다. 새로고침 후에도 다시 열립니다. 다른 컴퓨터에서 사용할 때는 ERP에 이름을 붙여 저장해 주세요.');
    });
    const refreshAndResume = async () => {
      if (localRestorePending) await restoreLocalDraft();
      // Reopen the user's exact saved ID first; a failed list refresh cannot lose the photo.
      if (resumeId) { if (!(await mayReplace())) return; await loadSaved(resumeId); }
      const message = status.textContent;
      await refresh();
      if ((current && !dirty) || (hadLocalDraft && localDraftPresent)) { select.value = committedSelection = current ? `saved:${current.id}` : ''; say(message); }
    };
    byId('refreshSitesButton').addEventListener('click', () => run(refreshAndResume));
    name.addEventListener('input', markDirty);
    window.addEventListener('beforeunload', (event) => { if (dirty) { event.preventDefault(); event.returnValue = ''; } });
    const ready = run(refreshAndResume);
    return { markDirty, detach, ready, hadSavedSession, assertRestored, applyLocally,
      hasUnsavedDraft: () => dirty || hooks.isDirty(),
      resetLocally: (reset) => run(async () => {
        await detach();
        await reset();
        setPresetFilter(hooks.getFacilityType(), { syncDocument: false });
        if (available) showListSummary();
        else say('');
      }),
      get hadLocalDraft() { return hadLocalDraft; } };
  }
  window.ProposalLibrary = Object.freeze({ init });
})();
