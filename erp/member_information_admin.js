'use strict';
let memberInformationSummaryRequest = 0;
let memberInformationListRequest = 0;
let memberInformationCursor = null;
let memberInformationRows = [];
let memberInformationOpeningDetail = false;
let memberInformationListRead = null;
let memberInformationListQuery = '';
let memberInformationListReady = false;
let memberInformationRetryReset = true;
function memberInformationListScope() {
  const runtime = typeof g_adminMemberRuntime === 'undefined' ? null : g_adminMemberRuntime;
  return JSON.stringify([typeof adminCertificateAuthId === 'undefined' ? '' : adminCertificateAuthId, runtime?.coop_id || '',
    runtime?.is_active !== false, typeof canAccessAdminMemberTab === 'function' ? canAccessAdminMemberTab('dashboard') : true]);
}
function memberInformationListControls() {
  const locked = !!memberInformationListRead || !memberInformationListReady || memberInformationOpeningDetail;
  document.querySelectorAll('[data-information-member]').forEach(button => { button.disabled = locked; });
  const more = document.getElementById('member-information-more');
  if (more) more.disabled = locked;
}
function clearMemberInformationRows() {
  memberInformationRows = []; memberInformationCursor = null; memberInformationListQuery = '';
  memberInformationRetryReset = true;
  document.getElementById('member-information-list-body')?.replaceChildren();
  const more = document.getElementById('member-information-more');
  if (more) more.hidden = true;
}
function invalidateMemberInformationList(clear = false) {
  ++memberInformationListRequest;
  memberInformationListRead?.controller.abort(); memberInformationListRead = null;
  memberInformationListReady = false; memberInformationListControls();
  if (clear === true) {
    ++memberInformationSummaryRequest;
    clearMemberInformationRows();
    const search = document.getElementById('member-information-search');
    if (search) search.value = '';
    const status = document.getElementById('member-information-list-status');
    if (status) status.textContent = '';
  }
  const retry = document.getElementById('member-information-retry');
  if (retry) { retry.hidden = false; retry.disabled = false; }
}

async function loadMemberInformationSummary() {
  const sequence = ++memberInformationSummaryRequest;
  try {
    const { data, error } = await _supabase.rpc('get_member_information_summary');
    if (error) throw error;
    if (sequence !== memberInformationSummaryRequest) return;
    renderMemberInformationSummary(data);
  } catch (_) {
    if (sequence !== memberInformationSummaryRequest) return;
    document.getElementById('dashboard-information-count').textContent = '확인 실패';
    document.getElementById('dashboard-information-breakdown').textContent = '정보 보완 현황을 불러오지 못했습니다. 다시 조회해 주세요.';
    document.getElementById('dashboard-gender-summary').textContent = '현황을 불러오지 못했습니다.';
  }
}

function renderMemberInformationSummary(data) {
    ++memberInformationSummaryRequest;
    const genderPanel = document.getElementById('dashboard-gender-panel');
    genderPanel.hidden = false;
    if (genderPanel.nextElementSibling) genderPanel.nextElementSibling.className = 'col-md-6';
    document.getElementById('dashboard-information-count').textContent = `${Number(data.needs_completion || 0).toLocaleString()}명`;
    const fields = data.field_counts || {};
    const breakdown = [['계좌정보', data.account_incomplete], ['주민등록번호', fields.rrn], ['전화번호', fields.phone], ['주소 누락', fields.address]];
    if (Number(data.address_review || 0) > 0) breakdown.push(['주소 확인 필요',data.address_review]);
    for (const [field, label] of Object.entries({ name: '이름', business_number: '사업자·고유번호', representative_name: '대표자명', contact_name: '담당자명' })) {
      if (Number(fields[field] || 0) > 0) breakdown.push([label, fields[field]]);
    }
    document.getElementById('dashboard-information-breakdown').textContent = breakdown
      .map(([label, count]) => `${label} ${Number(count || 0).toLocaleString()}명`).join(' · ');
    const total = Number(data.individual_count || 0);
    document.getElementById('dashboard-gender-summary').innerHTML = ['남성', '여성', '미확인'].map(label => {
      const count = Number(data.gender?.[label] || 0);
      const percent = total > 0 ? `${(count / total * 100).toFixed(1)}%` : '0%';
      return `<div><div class="small text-muted">${label}</div><strong class="fs-4">${count.toLocaleString()}명</strong><div class="small text-muted">${percent}</div></div>`;
    }).join('');
}

async function showMemberInformationList() {
  const panel = document.getElementById('member-information-list-panel');
  panel.hidden = false;
  await loadMemberInformationList(true);
  if (!panel.hidden && document.getElementById('tab-dashboard')?.classList.contains('active')) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function loadMemberInformationList(reset = true) {
  if (typeof canAccessAdminMemberTab === 'function' && (!canAccessAdminMemberTab('dashboard') || !canAccessAdminMemberTab('members'))) {
    invalidateMemberInformationList(true); return;
  }
  const visible = () => !window.frameElement?.hidden && !document.getElementById('member-information-list-panel')?.hidden
    && document.getElementById('tab-dashboard')?.classList.contains('active');
  if (!visible()) return;
  const field = document.getElementById('member-information-filter').value || null;
  const search = document.getElementById('member-information-search').value.trim() || null;
  const query = JSON.stringify([field, search]), scope = memberInformationListScope();
  if (query !== memberInformationListQuery) { clearMemberInformationRows(); reset = true; }
  if (!reset && !memberInformationCursor) return;
  if (memberInformationListRead?.query === query && memberInformationListRead.reset === reset && memberInformationListRead.scope === scope) return memberInformationListRead.promise;
  memberInformationListRead?.controller.abort();
  const sequence = ++memberInformationListRequest;
  const read = { sequence, query, scope, reset, controller: new AbortController(), promise: null };
  memberInformationListRead = read; memberInformationListReady = false; memberInformationRetryReset = reset;
  const more = document.getElementById('member-information-more');
  const retry = document.getElementById('member-information-retry');
  if (retry) { retry.hidden = true; retry.disabled = true; }
  memberInformationListControls();
  document.getElementById('member-information-list-status').textContent = '명단을 확인하고 있습니다…';
  const current = () => sequence === memberInformationListRequest && scope === memberInformationListScope()
    && (typeof canAccessAdminMemberTab !== 'function' || canAccessAdminMemberTab('dashboard'))
    && visible()
    && query === JSON.stringify([document.getElementById('member-information-filter').value || null, document.getElementById('member-information-search').value.trim() || null]);
  read.promise = (async () => {
  let timer;
  try {
    let operation = _supabase.rpc('get_members_needing_information', {
      p_field: field, p_search: search, p_after_id: reset ? null : memberInformationCursor, p_limit: 30
    });
    if (typeof operation.abortSignal === 'function') operation = operation.abortSignal(read.controller.signal);
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => { read.controller.abort(); reject(new Error('INFORMATION_LIST_TIMEOUT')); }, 12000); });
    const { data, error, status } = await Promise.race([operation, timeout]);
    if (error) {
      const moved = !reset && error.message === 'INVALID_INFORMATION_CURSOR';
      throw Object.assign(new Error(moved ? 'INFORMATION_LIST_CHANGED' : 'INFORMATION_LIST_FAILED'), { code: error.code, status: error.status || status });
    }
    if (!Array.isArray(data?.items) || typeof data.has_more !== 'boolean'
        || (data.has_more && (!data.after_id || data.items.at(-1)?.id !== data.after_id))) throw new Error('INFORMATION_LIST_INVALID');
    if (!current()) return;
    const nextRows = reset ? [] : memberInformationRows.slice();
    const seen = new Set(nextRows.map(row => row.id));
    for (const row of data.items) {
      if (!row?.id || seen.has(row.id)) throw new Error('INFORMATION_LIST_CHANGED');
      nextRows.push(row); seen.add(row.id);
    }
    memberInformationRows = nextRows; memberInformationListQuery = query; memberInformationListReady = true;
    memberInformationCursor = data.after_id || null;
    more.hidden = !data.has_more;
    document.getElementById('member-information-list-status').textContent = memberInformationRows.length
      ? `${memberInformationRows.length.toLocaleString()}명 표시${data.has_more ? ' · 아래에서 더 불러올 수 있습니다.' : ''}`
      : '선택한 조건에서 보완할 정보가 있는 조합원이 없습니다.';
    const body = document.getElementById('member-information-list-body');
    body.innerHTML = memberInformationRows.map(row => `<tr>
      <td><strong>${escapeHtml(row.name || '이름 미입력')}</strong><div class="small text-muted">${escapeHtml(row.member_id || '')}</div></td>
      <td>${escapeHtml(row.member_type || '개인')}</td>
      <td>${row.missing_fields?.length ? `<div>누락: ${escapeHtml(MemberInformation.fieldNames(row.missing_fields).join(', '))}</div>` : ''}${row.review_fields?.includes('address') ? '<div class="text-warning-emphasis">주소 확인 필요 · 구를 분류할 수 없는 주소입니다.</div>' : ''}</td>
      <td><button type="button" class="btn btn-sm btn-outline-primary" data-information-member="${escapeHtml(row.id)}">정보 보완</button></td>
      </tr>`).join('');
    body.querySelectorAll('[data-information-member]').forEach(button => button.addEventListener('click', async () => {
      if (button.disabled || memberInformationOpeningDetail || !memberInformationListReady || !current()) return;
      memberInformationOpeningDetail = true;
      body.querySelectorAll('[data-information-member]').forEach(item => { item.disabled = true; });
      try {
        await openMemberDetail(button.dataset.informationMember, current);
        if (current() && memberInformationListReady && g_current_member_row?.id === button.dataset.informationMember) toggleEditMode(true);
      }
      finally {
        memberInformationOpeningDetail = false;
        memberInformationListControls();
      }
    }));
  } catch (error) {
    if (!current()) return;
    const denied = error.code === '42501' || [401,403].includes(Number(error.status));
    const changed = error.message === 'INFORMATION_LIST_CHANGED';
    if (denied || changed) {
      clearMemberInformationRows();
      if (denied) document.getElementById('member-information-search').value = '';
    }
    document.getElementById('member-information-list-status').textContent = denied
      ? '현재 권한으로 명단을 조회할 수 없습니다.' : changed
      ? '조회 중 명단이 변경되었습니다. 다시 확인을 눌러 처음부터 조회해 주세요.' : memberInformationRows.length
      ? '명단을 새로 불러오지 못했습니다. 이전 명단을 표시하고 있습니다. 다시 확인해 주세요.'
      : '명단을 불러오지 못했습니다. 다시 확인해 주세요.';
    if (retry) { retry.hidden = false; retry.disabled = false; }
  } finally {
    clearTimeout(timer);
    if (memberInformationListRead === read) {
      memberInformationListRead = null;
      if (!current() && retry) { retry.hidden = false; retry.disabled = false; }
      memberInformationListControls();
    }
  }
  })();
  return read.promise;
}
function retryMemberInformationList() { return loadMemberInformationList(memberInformationRetryReset); }
window.addEventListener('pagehide', invalidateMemberInformationList);
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('member-information-list-panel')?.querySelector('[data-collapse-information]')?.addEventListener('click', () => {
    invalidateMemberInformationList();
    document.getElementById('member-information-list-panel').hidden = true;
  });
  document.getElementById('member-information-search')?.addEventListener('input', () => {
    invalidateMemberInformationList(); memberInformationRetryReset = true;
    document.getElementById('member-information-list-status').textContent = '검색 조건이 바뀌었습니다. 검색해서 명단을 확인해 주세요.';
  });
});
