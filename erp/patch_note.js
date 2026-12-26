/* Version: v1.0.9
Change: Scope release reads to the visible menu or dialog and allow retry.
*/
/**
 * [File: patch_note.js]
 * 패치노트 UI 및 관리자 기능 (작성/삭제) 포함
 */

// 1. 모달 HTML (입력 폼 포함)
const patchNoteModalHTML = `
<div class="modal fade" id="patchNoteModal" tabindex="-1">
  <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
    <div class="modal-content">
      <div class="modal-header bg-dark text-white d-flex justify-content-between align-items-center">
        <div>
            <h5 class="modal-title m-0">🚀 업데이트 히스토리</h5>
        </div>
        <div class="d-flex gap-2">
            <button id="btnShowWrite" class="btn btn-sm btn-outline-light hidden" onclick="toggleWriteForm()">✏️ 작성·수정</button>
            <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal"></button>
        </div>
      </div>
      
      <div class="modal-body p-0">
        <div id="patchWriteForm" class="bg-light p-3 border-bottom hidden">
            <p class="small text-muted mb-2">사용자가 알아야 할 변화와 할 일을 적어 주세요. 작은 수정은 짧고 친근하게, 같은 표현은 반복하지 않아요.</p>
            <div id="patchDailyStatus" class="small text-muted mb-2" role="status"></div>
            <div class="row g-2 mb-2">
                <div class="col-4">
                    <input type="text" id="pnVersion" class="form-control form-control-sm" placeholder="v1.0.0">
                </div>
                <div class="col-5">
                    <input type="date" id="pnDate" class="form-control form-control-sm">
                </div>
                <div class="col-3 d-flex align-items-center">
                    <div class="form-check form-switch small">
                        <input class="form-check-input" type="checkbox" id="pnMajor">
                        <label class="form-check-label" for="pnMajor">중요</label>
                    </div>
                </div>
            </div>
            <input type="text" id="pnTitle" class="form-control form-control-sm mb-2" placeholder="패치 제목 (예: 급여 연동 기능 추가)">
            <textarea id="pnContent" class="form-control form-control-sm mb-2" rows="4" placeholder="상세 내용 (HTML 태그 사용 가능)&#13;&#10;- 기능 A 추가&#13;&#10;- 버그 B 수정"></textarea>
            <div class="d-grid">
                <button type="button" id="btnSavePatchNote" class="btn btn-primary btn-sm" onclick="savePatchNote()">💾 저장</button>
            </div>
        </div>

        <div id="patchList" class="list-group list-group-flush">
            </div>
      </div>
      
      <div class="modal-footer bg-light py-1">
        <small class="text-muted me-auto" style="font-size:0.75rem;">🌿 날짜별 업데이트</small>
        <button type="button" class="btn btn-secondary btn-sm" data-bs-dismiss="modal">닫기</button>
      </div>
    </div>
  </div>
</div>
`;

// HTML 주입
document.body.insertAdjacentHTML('beforeend', patchNoteModalHTML);

// 공통 알림/확인 모달 (패치노트 전용 fallback)
const patchAlertModalHTML = `
<div class="modal fade" id="patchAlertModal" tabindex="-1">
  <div class="modal-dialog modal-dialog-centered modal-sm">
    <div class="modal-content">
      <div class="modal-body text-center py-4" id="patchAlertBody" style="white-space: pre-wrap;"></div>
      <div class="modal-footer justify-content-center p-1 border-0">
        <button class="btn btn-secondary btn-sm" data-bs-dismiss="modal">확인</button>
      </div>
    </div>
  </div>
</div>
`;

const patchConfirmModalHTML = `
<div class="modal fade" id="patchConfirmModal" tabindex="-1">
  <div class="modal-dialog modal-dialog-centered modal-sm">
    <div class="modal-content">
      <div class="modal-header bg-primary text-white p-2">
        <h6 class="modal-title fw-bold mb-0">⚠️ 확인</h6>
      </div>
      <div class="modal-body text-center py-4" id="patchConfirmBody" style="white-space: pre-wrap;"></div>
      <div class="modal-footer justify-content-center p-2 border-0">
        <button class="btn btn-secondary btn-sm" data-bs-dismiss="modal">취소</button>
        <button class="btn btn-primary btn-sm" id="patchConfirmYes">확인</button>
      </div>
    </div>
  </div>
</div>
`;

document.body.insertAdjacentHTML('beforeend', patchAlertModalHTML);
document.body.insertAdjacentHTML('beforeend', patchConfirmModalHTML);

let patchAlertModal;
let patchConfirmModal;
let patchConfirmCallback = null;

let patchNoteLastFocus = null;
let patchNoteFocusBound = false;
let patchAreaActive = false, patchListRead = null, patchVersionRead = null;
let patchEntering = false, patchDismiss = false, patchReopen = false;
let patchNoteSavePromise = null;
let patchDailyEditor = null;
function getPatchDailyEditor() {
    if(!patchDailyEditor&&window.CoopDailyPatchNotes)patchDailyEditor=CoopDailyPatchNotes.create({
        area:'erp',table:'sys_patch_notes',client:()=>_supabase,
        allowed:()=>{try{return isAdminUser();}catch(_){return false;}},saving:()=>!!patchNoteSavePromise,
        confirm:message=>window.CoopDialog?.confirm(message)??Promise.resolve(false)
    });
    return patchDailyEditor;
}

function escapePatchHtml(value = '') {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function safePatchUrl(url) {
    try {
        const parsed = new URL(String(url || ''), window.location.origin);
        if (['http:', 'https:', 'mailto:', 'tel:'].includes(parsed.protocol)) return parsed.href;
    } catch (e) {}
    return null;
}

function sanitizePatchContent(raw) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(String(raw || ''), 'text/html');
    const allowedTags = new Set(['A', 'B', 'BR', 'CODE', 'DIV', 'EM', 'I', 'LI', 'OL', 'P', 'PRE', 'SMALL', 'SPAN', 'STRONG', 'U', 'UL']);

    doc.body.querySelectorAll('*').forEach((el) => {
        const tag = el.tagName.toUpperCase();
        if (!allowedTags.has(tag)) {
            el.replaceWith(doc.createTextNode(el.textContent || ''));
            return;
        }

        Array.from(el.attributes).forEach((attr) => {
            const name = attr.name.toLowerCase();
            const value = String(attr.value || '');
            if (name.startsWith('on')) {
                el.removeAttribute(attr.name);
                return;
            }
            if (tag === 'A' && name === 'href') {
                const safe = safePatchUrl(value);
                if (safe) {
                    el.setAttribute('href', safe);
                    el.setAttribute('target', '_blank');
                    el.setAttribute('rel', 'noopener noreferrer');
                } else {
                    el.removeAttribute(attr.name);
                }
                return;
            }
            if (tag === 'A' && name === 'title') return;
            el.removeAttribute(attr.name);
        });
    });

    return doc.body.innerHTML.replace(/\\n/g, '<br>').replace(/\n/g, '<br>');
}

function ensurePatchNoteFocusGuard(modalEl) {
    if (patchNoteFocusBound || !modalEl) return;
    patchNoteFocusBound = true;
    const onEscape = event => {
        if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) patchDismiss = true;
    };
    const blurDismissTarget = (event) => {
        if (patchEntering && event.type === 'click') patchDismiss = true;
        const target = event.currentTarget;
        if (target && typeof target.blur === 'function') target.blur();
    };
    modalEl.querySelectorAll('[data-bs-dismiss="modal"]').forEach((btn) => {
        btn.addEventListener('click', blurDismissTarget, true);
        btn.addEventListener('pointerdown', blurDismissTarget, true);
    });
    modalEl.addEventListener('show.bs.modal', () => {
        patchEntering = true;
        patchDismiss = false;
        document.addEventListener('keydown', onEscape);
        modalEl.removeAttribute('inert');
    });
    modalEl.addEventListener('shown.bs.modal', () => {
        patchEntering = false;
        document.removeEventListener('keydown', onEscape);
        if (patchDismiss || !patchAreaActive) bootstrap.Modal.getInstance(modalEl)?.hide();
    });
    modalEl.addEventListener('hide.bs.modal', () => {
        patchListRead?.abort();
        patchListRead = null;
        patchDailyEditor?.pause();
        const active = document.activeElement;
        if (active && modalEl.contains(active)) active.blur();
        modalEl.setAttribute('inert', '');
    });
    modalEl.addEventListener('hidden.bs.modal', () => {
        delete modalEl.dataset.patchOpen;
        if (patchNoteLastFocus && typeof patchNoteLastFocus.focus === 'function') {
            patchNoteLastFocus.focus();
        }
        patchNoteLastFocus = null;
        if (patchReopen && patchAreaActive) queueMicrotask(openPatchModal);
        patchReopen = false;
    });
}


function patchShowAlert(message) {
    if (typeof showAlert === 'function') {
        showAlert(message);
        return;
    }
    if (!patchAlertModal) patchAlertModal = new bootstrap.Modal(document.getElementById('patchAlertModal'));
    const body = document.getElementById('patchAlertBody');
    if (body) body.textContent = message || '';
    patchAlertModal.show();
}

function patchShowConfirm(message, callback) {
    if (typeof showConfirm === 'function') {
        showConfirm(message, callback);
        return;
    }
    if (!patchConfirmModal) patchConfirmModal = new bootstrap.Modal(document.getElementById('patchConfirmModal'));
    const body = document.getElementById('patchConfirmBody');
    if (body) body.textContent = message || '';
    patchConfirmCallback = typeof callback === 'function' ? callback : null;
    const btn = document.getElementById('patchConfirmYes');
    if (btn) {
        btn.onclick = () => {
            if (patchConfirmCallback) patchConfirmCallback();
            patchConfirmCallback = null;
            patchConfirmModal.hide();
        };
    }
    patchConfirmModal.show();
}

// ============================================================
// [로직] 데이터 로드 및 관리
// ============================================================

function syncErpPatchArea(visible) {
    document.getElementById('patchNoteArea')?.classList.toggle('hidden', !visible);
    if (visible === patchAreaActive) return;
    patchAreaActive = visible;
    if (visible) { void loadCurrentVersion(); return; }
    patchReopen = false;
    patchNoteLastFocus = null;
    patchVersionRead?.abort();
    patchListRead?.abort();
    patchVersionRead = patchListRead = null;
    const modal = document.getElementById('patchNoteModal');
    if (patchEntering) patchDismiss = true;
    else if (modal) window.bootstrap?.Modal.getInstance(modal)?.hide();
    document.getElementById('patchList')?.replaceChildren();
    document.getElementById('currentVersion').textContent = 'Loading...';
}

async function readErpNotes(controller, versionOnly = false) {
    const signal = controller.signal;
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
        const stopped = new Promise((_, reject) => signal.addEventListener('abort',
            () => reject(Error('ERP_PATCH_READ_STOPPED')), {once:true}));
        const query = _supabase.from('sys_patch_notes')
            .select(versionOnly ? 'version' : 'id,version,release_date,title,content,is_major')
            .order('release_date', {ascending:false}).order('id', {ascending:false})
            .abortSignal(signal);
        const { data, error } = await Promise.race([versionOnly ? query.limit(1).maybeSingle() : query, stopped]);
        if (signal.aborted || error || (!versionOnly && !Array.isArray(data))) throw Error('ERP_PATCH_READ_FAILED');
        return data;
    } finally { clearTimeout(timer); }
}

async function loadCurrentVersion() {
    if (!patchAreaActive || patchVersionRead) return;
    const controller = patchVersionRead = new AbortController();
    const data = await readErpNotes(controller, true).catch(() => undefined);
    if (patchVersionRead !== controller) return;
    patchVersionRead = null;
    document.getElementById('currentVersion').textContent = data === undefined ? '조회 실패' : data?.version || '—';
}

async function openPatchModal() {
    const modalEl = document.getElementById('patchNoteModal');
    if (!patchAreaActive || !modalEl || !window.bootstrap?.Modal) return;
    if (modalEl.dataset.patchOpen) {
        if (modalEl.hasAttribute('inert')) patchReopen = true;
        return;
    }
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    ensurePatchNoteFocusGuard(modalEl);
    patchNoteLastFocus = document.activeElement;
    checkAdminPermission();
    document.getElementById('patchWriteForm').classList.add('hidden');
    const date = document.getElementById('pnDate');
    if (!date.value) date.value = new Intl.DateTimeFormat('sv-SE', { timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());
    modalEl.dataset.patchOpen = '1';
    modal.show();
    await loadPatchList();
}

async function loadPatchList() {
    const modal = document.getElementById('patchNoteModal');
    if (!patchAreaActive) return;
    if (!modal?.dataset.patchOpen || modal.hasAttribute('inert')) return loadCurrentVersion();
    const listEl = document.getElementById('patchList');
    patchListRead?.abort();
    const controller = patchListRead = new AbortController();
    if (listEl.contains(document.activeElement)) modal.querySelector('.btn-close')?.focus({preventScroll:true});
    listEl.innerHTML = '<div class="p-4 text-center" role="status"><div class="spinner-border text-primary"></div></div>';
    let data;
    try {
        data = await readErpNotes(controller);
        if (patchListRead !== controller) return;
    } catch (_) {
        if (patchListRead !== controller) return;
        listEl.innerHTML = '<div class="p-4 text-center text-danger" role="status">업데이트 내역을 불러오지 못했습니다. <button class="btn btn-sm btn-outline-secondary" type="button">다시 확인</button></div>';
        listEl.querySelector('button').onclick = () => void loadPatchList();
        return;
    } finally {
        if (patchListRead === controller) patchListRead = null;
    }
    patchVersionRead?.abort();
    patchVersionRead = null;
    document.getElementById('currentVersion').textContent = data[0]?.version || '—';
    if (!data.length) {
        listEl.innerHTML = '<div class="p-4 text-center text-muted">업데이트 내역이 없습니다.</div>';
        return;
    }
    // 관리자 여부 재확인 (삭제 버튼 표시용)
    const isAdmin = isAdminUser();

    listEl.innerHTML = data.map(note => {
        const contentHtml = sanitizePatchContent(note.content || '');
        const safeVersion = escapePatchHtml(note.version || '');
        const safeReleaseDate = escapePatchHtml(note.release_date || '');
        const safeTitle = escapePatchHtml(note.title || '');
        const safeNoteId = Number.isFinite(Number(note.id)) ? Number(note.id) : null;
        
        // 뱃지 스타일
        const badge = note.is_major 
            ? '<span class="badge bg-success-subtle text-success-emphasis ms-2">중요 안내</span>'
            : '';
        
        // 삭제 버튼 (관리자만 보임)
        const delBtn = (isAdmin && safeNoteId !== null)
            ? `<button class="btn btn-outline-danger btn-sm py-0 ms-auto" style="font-size:0.7rem;" onclick="deletePatchNote(${safeNoteId})">삭제</button>`
            : '';

        return `
            <div class="list-group-item p-3">
                <div class="d-flex w-100 align-items-center mb-2">
                    <time class="small text-muted" datetime="${safeReleaseDate}">${safeReleaseDate}</time>
                    ${badge}<small class="text-muted ms-2">v${safeVersion.replace(/^v/i,'')}</small>
                    ${delBtn}
                </div>
                <h6 class="fw-bold mb-2 patch-day-title">${safeTitle}</h6>
                <div class="mb-1 small patch-day-copy">${contentHtml}</div>
            </div>
        `;
    }).join("");
}

// 4. 새 패치노트 저장 (관리자용)
function savePatchNote() {
    if (patchNoteSavePromise) return patchNoteSavePromise;

    const version = document.getElementById("pnVersion").value;
    const date = document.getElementById("pnDate").value;
    const title = document.getElementById("pnTitle").value;
    const content = document.getElementById("pnContent").value;
    const isMajor = document.getElementById("pnMajor").checked;

    if(!version || !title || !content) {
        patchShowAlert("내용을 모두 입력해주세요.");
        return Promise.resolve();
    }

    const saveButton = document.getElementById('btnSavePatchNote');
    const originalLabel = saveButton?.textContent || '💾 저장 및 배포';

    patchNoteSavePromise = (async () => {
        if (saveButton) {
            saveButton.disabled = true;
            saveButton.setAttribute('aria-busy', 'true');
            saveButton.textContent = '저장 중…';
        }

        const editor=getPatchDailyEditor();
        if(!editor){patchShowAlert('작성 도구를 불러오지 못했습니다. 화면을 다시 열어 주세요.');return;}
        const { error } = await editor.save({
            version: version,
            release_date: date,
            title: title,
            content: content,
            is_major: isMajor
        });

        if(error) {
            patchShowAlert(editor.message(error));
        } else {
            patchShowAlert("저장했습니다.");
            // 폼 초기화 및 리스트 갱신
            if(document.getElementById('pnVersion').value===version&&document.getElementById('pnDate').value===date&&
               document.getElementById('pnTitle').value===title&&document.getElementById('pnContent').value===content&&document.getElementById('pnMajor').checked===isMajor){
              document.getElementById("pnVersion").value = "";
              document.getElementById("pnTitle").value = "";
              document.getElementById("pnContent").value = "";
              document.getElementById("patchWriteForm").classList.add("hidden");
            }
            await loadPatchList();
        }
    })().finally(() => {
        if (saveButton) {
            saveButton.disabled = false;
            saveButton.removeAttribute('aria-busy');
            saveButton.textContent = originalLabel;
        }
        patchNoteSavePromise = null;
        patchDailyEditor?.stateChanged();
    });

    return patchNoteSavePromise;
}

// 5. 패치노트 삭제 (관리자용)
async function deletePatchNote(id) {
    return patchShowConfirm("이 패치 내역을 삭제하시겠습니까?", async () => {
            const { error } = await _supabase.from('sys_patch_notes').delete().eq('id', id);
            if(error) {
                patchShowAlert("삭제 실패: " + error.message);
            }
            else await loadPatchList();
        });
}

// [Helper] 관리자 권한 체크 및 UI 제어
function checkAdminPermission() {
    const btn = document.getElementById("btnShowWrite");
    if(isAdminUser()) {
        btn.classList.remove("hidden");
    } else {
        btn.classList.add("hidden");
    }
}

function isAdminUser() {
    const userStr = localStorage.getItem('erp_user');
    if(!userStr) return false;
    let user;
    try { user = JSON.parse(userStr); } catch (_) { return false; }
    if (!user) return false;
    // 권한 체크 로직 (국장, 관리자, 이사 등)
    return ((user.role === 'admin' || user.role === 'admin_all') || user.position === '국장' || user.position === '이사' || user.position === '이사장');
}

async function toggleWriteForm() {
    const form = document.getElementById("patchWriteForm");
    if(!form.classList.contains('hidden')){form.classList.add('hidden');return;}
    if(!isAdminUser())return;
    const editor=getPatchDailyEditor();
    if(!editor){patchShowAlert('작성 도구를 불러오지 못했습니다. 화면을 다시 열어 주세요.');return;}
    form.classList.remove('hidden');await editor.open();
}

// In a fast managed frame the menu may already have been revealed.
if (document.body.classList.contains('erp-menu-screen')) syncErpPatchArea(true);
