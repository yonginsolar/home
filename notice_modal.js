/*
Version: v1.0.22
Change: 2026-12-21 - 공지 첨부파일 원본 이름으로 내려받기.
*/
(function () {
    if (window.NoticeModal) return;

    // Shared notice detail renderer used by both public and member pages.
    // Election notice snapshots carry fixed-layout HTML/CSS, so generic overflow
    // normalization must not rewrite that DOM or the published layout breaks.

    let cache = [];
    let companyInfoCache = null;
    let sealUrlCache = null;
    let sealExpiresAt = 0;
    let visibleNoticeCoopIdPromise = null;
    let pending = null;
    let activeDialog = null;
    let returnFocus = null;
    let selectedResult = null;
    function cancelRead() {
        const old = pending;
        pending = null;
        old?.controller.abort();
    }

    function runRead(key, render, trigger) {
        if (pending?.key === key) return pending.done;
        cancelRead();
        const controller = new AbortController();
        const task = { key, controller, signal:controller.signal, trigger:trigger || document.activeElement };
        pending = task;
        const stopped = new Promise((_,reject) => task.signal.addEventListener('abort',
            () => reject(Error('NOTICE_READ_STOPPED')), { once:true }));
        const timer = setTimeout(() => controller.abort(), 10000);
        task.done = Promise.race([Promise.resolve().then(() => {
            if (!task.signal.aborted) return render(task);
        }),stopped]).catch(() => {
            if (pending === task && !document.hidden) {
                showNoticeAlert('공지사항을 불러오지 못했습니다. 다시 눌러 주세요.');
            }
        }).finally(() => {
            clearTimeout(timer);
            if (pending === task) pending = null;
        });
        return task.done;
    }
    window.addEventListener('pagehide',cancelRead);
    window.addEventListener('hashchange',cancelRead);
    document.addEventListener('visibilitychange',() => { if (document.hidden) cancelRead(); });
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
        if (!activeDialog) { cancelRead(); return; }
        const owner = event.target?.closest?.('.modal.show, dialog[open]');
        if (owner && owner !== activeDialog.element) return;
        // During the fade focus can still be on the opener, outside Bootstrap's key listener.
        event.preventDefault();
        event.stopPropagation();
        activeDialog.close();
    }, true);
    const KST_TZ_NOTICE = 'Asia/Seoul';

    function formatNoticeKstDate(value) {
        if (!value) return '';
        const d = new Date(value);
        if (Number.isNaN(d.getTime())) return '';
        return new Intl.DateTimeFormat('sv-SE', { timeZone: KST_TZ_NOTICE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    }

    function getClient() {
        return window._client || window._supabase || null;
    }

    function isPublicNoticeContext() {
        if (window.__noticeModalScope === 'public') return true;
        const path = String(window.location?.pathname || '');
        return path === '/' || /(?:^|\/)index\.html$/i.test(path);
    }

    async function getVisibleNoticeCoopId() {
        if (isPublicNoticeContext() && typeof window.getVisibleSiteCoopId === 'function') {
            return window.getVisibleSiteCoopId();
        }
        if (!visibleNoticeCoopIdPromise) {
            visibleNoticeCoopIdPromise = (async () => {
                const client = getClient();
                if (!client) return null;
                const { data, error } = await client.rpc('get_visible_coop_id');
                if (error) {
                    console.warn('NoticeModal.getVisibleNoticeCoopId failed:', error);
                    return null;
                }
                return data || null;
            })().catch(() => null);
        }
        const current = visibleNoticeCoopIdPromise;
        const id = await current;
        if (!id && visibleNoticeCoopIdPromise === current) visibleNoticeCoopIdPromise = null;
        return id;
    }

    async function getVisibleNoticeScopeCoopId() {
        const coopId = String(await getVisibleNoticeCoopId() || '').trim();
        if (!coopId) throw Error('NOTICE_SCOPE_MISSING');
        return coopId;
    }

    function escapeHtml(value = '') {
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/\"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function safeUrl(url, allowDataImage = false) {
        if (typeof url !== 'string' || !url.trim()) return null;
        try {
            if (allowDataImage && /^data:image\//i.test(url)) return url;
            const u = new URL(url, window.location.origin);
            if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
        } catch (e) {}
        return null;
    }

    function sanitizeStyle(styleText) {
        const raw = String(styleText || '');
        if (!raw) return '';
        if (/expression\s*\(/i.test(raw)) return '';
        if (/javascript:/i.test(raw)) return '';
        return raw.replace(/url\s*\(/gi, '');
    }

    function sanitizeHtml(html) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(String(html || ''), 'text/html');
        const allowedTags = new Set([
            'A','B','BR','BLOCKQUOTE','DIV','EM','H1','H2','H3','H4','H5','H6',
            'HR','I','IMG','LI','OL','P','SPAN','STRONG','TABLE','TBODY','TD',
            'TH','THEAD','TR','U','UL'
        ]);
        const blockedTags = new Set(['SCRIPT','STYLE','IFRAME','OBJECT','EMBED','LINK','META']);
        const allowedAttrs = {
            '*': new Set(['class','style']),
            'A': new Set(['href','target','rel','title','class','style']),
            'IMG': new Set(['src','alt','title','width','height','class','style']),
            'TABLE': new Set(['class','style','border','cellpadding','cellspacing']),
            'TD': new Set(['class','style','colspan','rowspan','align']),
            'TH': new Set(['class','style','colspan','rowspan','align'])
        };

        const nodes = Array.from(doc.body.querySelectorAll('*'));
        nodes.forEach(node => {
            const tag = node.tagName;
            if (!allowedTags.has(tag)) {
                if (blockedTags.has(tag)) {
                    node.remove();
                    return;
                }
                const parent = node.parentNode;
                if (!parent) return;
                while (node.firstChild) parent.insertBefore(node.firstChild, node);
                parent.removeChild(node);
                return;
            }

            Array.from(node.attributes).forEach(attr => {
                const name = attr.name.toLowerCase();
                const value = attr.value;
                if (name.startsWith('on')) {
                    node.removeAttribute(attr.name);
                    return;
                }
                const allowSet = allowedAttrs[tag] || allowedAttrs['*'];
                if (allowSet && !allowSet.has(name) && !(allowedAttrs['*'] && allowedAttrs['*'].has(name))) {
                    node.removeAttribute(attr.name);
                    return;
                }
                if (name === 'href') {
                    const safe = safeUrl(value, false);
                    if (!safe) node.removeAttribute('href');
                    else node.setAttribute('href', safe);
                }
                if (name === 'src') {
                    const safe = safeUrl(value, tag === 'IMG');
                    if (!safe) node.removeAttribute('src');
                    else node.setAttribute('src', safe);
                }
                if (name === 'style') {
                    const safeStyle = sanitizeStyle(value);
                    if (safeStyle) node.setAttribute('style', safeStyle);
                    else node.removeAttribute('style');
                }
                if (name === 'target' && node.tagName === 'A') {
                    if (node.getAttribute('target') === '_blank') {
                        node.setAttribute('rel', 'noopener noreferrer');
                    }
                }
            });
        });
        return doc.body.innerHTML;
    }

    const hasNoticeHtml = value => /<\s*\/?\s*[a-zA-Z][^>]*>/.test(value);
    function normalizeNoticeBodyContent(rawValue) {
        const raw = String(rawValue || '');
        const trimmed = raw.trim();
        if (!trimmed) return '';
        if (hasNoticeHtml(trimmed)) return trimmed;
        return escapeHtml(trimmed).replace(/\n/g, '<br>');
    }

    function getRenderedNoticeBodyHtml(rawValue) {
        const normalized = normalizeNoticeBodyContent(rawValue);
        if (!normalized) return '';
        return sanitizeHtml(normalized);
    }

    function parseNoticeContent(content) {
        const raw = String(content || '');
        const lines = raw.split(/\r?\n/);
        const meta = { docNo: '', receiver: '', via: '', title: '', bodyLines: [] };
        lines.forEach(line => {
            const trimmed = line.trim();
            if (!meta.docNo && trimmed.startsWith('문서번호:')) {
                meta.docNo = trimmed.replace('문서번호:', '').trim();
                return;
            }
            if (!meta.receiver && trimmed.startsWith('수신:')) {
                meta.receiver = trimmed.replace('수신:', '').trim();
                return;
            }
            if (!meta.via && trimmed.startsWith('경유:')) {
                meta.via = trimmed.replace('경유:', '').trim();
                return;
            }
            if (!meta.title && trimmed.startsWith('제목:')) {
                meta.title = trimmed.replace('제목:', '').trim();
                return;
            }
            meta.bodyLines.push(line);
        });
        return meta;
    }

    function formatKoreanDate(dateStr) {
        if (!dateStr) return '';
        const d = new Date(dateStr);
        if (Number.isNaN(d.getTime())) return '';
        return new Intl.DateTimeFormat('ko-KR', {
            timeZone: KST_TZ_NOTICE,
            year: 'numeric',
            month: 'long',
            day: 'numeric'
        }).format(d);
    }

    async function loadCompanyInfo(signal) {
        if (companyInfoCache) return companyInfoCache;
        const client = getClient();
        if (!client) throw Error('NOTICE_CLIENT_MISSING');
        const coopId = await getVisibleNoticeScopeCoopId();
        const keys = ['company_name','orgName','chairman_name','ceoName','seal_url'];
        if (!isPublicNoticeContext()) keys.push('election_seal_url');
        const query = client
            .from('ref_company_info')
            .select('key,value')
            .eq('coop_id', coopId)
            .in('key', keys);
        const { data, error } = await (signal ? query.abortSignal(signal) : query);
        if (signal?.aborted || error || !Array.isArray(data)) throw Error('NOTICE_COMPANY_FAILED');
        const info = {};
        for (const row of data) {
            if (keys.includes(row?.key)) info[row.key] = String(row.value ?? '').trim();
        }
        companyInfoCache = info;
        return info;
    }

    async function loadSealUrl(companyInfo) {
        const sealPath = companyInfo.seal_url;
        if (!sealPath || /^https:\/\//i.test(sealPath)) return sealPath || '';
        if (sealUrlCache && Date.now() < sealExpiresAt) return sealUrlCache;
        const client = getClient();
        if (!client?.storage) return '';
        try {
            const issued = Date.now();
            const { data, error } = await client.storage.from('attachments').createSignedUrl(sealPath, 3600);
            if (error || !data?.signedUrl) return '';
            sealUrlCache = data.signedUrl;
            sealExpiresAt = issued + 55 * 60 * 1000;
            return sealUrlCache;
        } catch (e) {
            return '';
        }
    }

    async function loadElectionSealUrl() {
        const client = getClient();
        if (!client || !client.storage) return '';
        const coopId = await getVisibleNoticeScopeCoopId();
        const info = await loadCompanyInfo();
        const configuredPath = String(info?.election_seal_url || '').trim();
        if (configuredPath) {
            if (/^https:\/\//i.test(configuredPath)) return configuredPath;
            const { data, error } = await client.storage.from('attachments').createSignedUrl(configuredPath, 3600);
            return error ? '' : (data?.signedUrl || '');
        }
        const { data: coop } = await client.from('coops').select('coop_code').eq('id', coopId).maybeSingle();
        if (coop?.coop_code !== 'yongin-modu-sunlight') return '';
        try {
            const { data, error } = await client.storage
                .from('attachments')
                .createSignedUrl('ec_seal.png', 60 * 60);
            if (!error && data?.signedUrl) return data.signedUrl;
        } catch (e) {}
        try {
            const { data } = client.storage.from('attachments').getPublicUrl('ec_seal.png');
            if (data?.publicUrl) return data.publicUrl;
        } catch (e) {}
        return '';
    }

    function refreshElectionSealInSnapshotHtml(contentHtml, sealUrl) {
        const rawHtml = String(contentHtml || '');
        const safeSealUrl = safeUrl(String(sealUrl || '').trim(), true);
        if (!rawHtml || !safeSealUrl) return rawHtml;
        if (!/<img[^>]+class=['"][^'"]*\bseal\b/i.test(rawHtml)) return rawHtml;

        try {
            const parser = new DOMParser();
            const doc = parser.parseFromString(rawHtml, 'text/html');
            const sealImgs = doc.querySelectorAll('img.seal');
            if (!sealImgs || sealImgs.length === 0) return rawHtml;
            sealImgs.forEach((img) => {
                img.setAttribute('src', safeSealUrl);
                if (!img.getAttribute('onerror')) {
                    img.setAttribute('onerror', "this.style.display='none'");
                }
            });
            return doc.documentElement?.outerHTML || rawHtml;
        } catch (e) {
            return rawHtml;
        }
    }

    function flattenSnapshotDocumentHtml(contentHtml) {
        const rawHtml = String(contentHtml || '');
        if (!rawHtml) return '';
        if (!/<(?:html|head|body|style)\b/i.test(rawHtml)) return rawHtml;

        try {
            const parser = new DOMParser();
            const doc = parser.parseFromString(rawHtml, 'text/html');
            const styles = Array.from(doc.querySelectorAll('style')).map((node) => node.outerHTML).join('');
            const bodyHtml = doc.body ? doc.body.innerHTML : rawHtml;
            return `${styles}${bodyHtml}` || rawHtml;
        } catch (e) {
            return rawHtml;
        }
    }

    function ensureNoticeModalFocusGuard(modalEl) {
        if (!modalEl || modalEl.dataset.noticeFocusGuardBound === 'true') return;
        modalEl.dataset.noticeFocusGuardBound = 'true';

        const blurDismissTarget = (event) => {
            const target = event.currentTarget;
            if (target && typeof target.blur === 'function') target.blur();
        };

        modalEl.querySelectorAll('[data-bs-dismiss="modal"], [data-notice-modal-close]').forEach((btn) => {
            btn.addEventListener('click', blurDismissTarget, true);
            btn.addEventListener('pointerdown', blurDismissTarget, true);
        });

        // Bootstrap ignores hide() during the entrance transition. Keep the
        // dismissal for this entrance only, including a quick return to list.
        let dismissWhenShown = false;
        function requestClose() {
            cancelRead();
            if (modalEl.dataset.noticeShown) bootstrap.Modal.getInstance(modalEl)?.hide();
            else dismissWhenShown = true;
        }
        modalEl.addEventListener('click', event => {
            if (!modalEl.dataset.noticeShown && event.target.closest('[data-bs-dismiss="modal"]')) requestClose();
        }, true);
        modalEl.addEventListener('show.bs.modal', () => {
            activeDialog = { element:modalEl, close:requestClose };
            dismissWhenShown = false;
            modalEl.removeAttribute('inert');
        });
        modalEl.addEventListener('shown.bs.modal', () => {
            modalEl.dataset.noticeShown = '1';
            if (dismissWhenShown) requestClose();
            else if (modalEl.contains(selectedResult)) {
                selectedResult.focus({ preventScroll:true });
                selectedResult = null;
            }
            else if (!modalEl.contains(document.activeElement)) modalEl.focus({preventScroll:true});
        });

        modalEl.addEventListener('hide.bs.modal', () => {
            if (activeDialog?.element === modalEl) activeDialog = null;
            delete modalEl.dataset.noticeShown;
            if (!pending?.switching) cancelRead();
            const active = document.activeElement;
            if (active && modalEl.contains(active) && typeof active.blur === 'function') {
                active.blur();
            }
            modalEl.setAttribute('inert', '');
        });
        modalEl.addEventListener('hidden.bs.modal', () => {
            if (modalEl.id === 'noticeDetailModal') {
                for (const id of ['notice-read-content','notice-read-title','notice-read-cat','notice-read-date'])
                    document.getElementById(id)?.replaceChildren();
            }
            if (pending?.switching || activeDialog) return;
            selectedResult = null;
            const target = returnFocus;
            returnFocus = null;
            if (target?.isConnected && !target.closest('[inert],[hidden]') && !document.querySelector('.modal.show, dialog[open]')) {
                target.focus({preventScroll:true});
            }
        });
    }

    function bindNoticeModalFocusGuards() {
        ensureNoticeModalFocusGuard(document.getElementById('noticeSearchModal'));
        ensureNoticeModalFocusGuard(document.getElementById('noticeDetailModal'));
    }

    function ensureModals() {
        if (document.getElementById('noticeSearchModal')) {
            bindNoticeModalFocusGuards();
            return;
        }
        const html = `
<div class="modal fade" id="noticeSearchModal" tabindex="-1">
  <div class="modal-dialog modal-dialog-centered modal-lg"> <div class="modal-content">
      <div class="modal-header">
        <h5 class="modal-title fw-bold"><i class="bi bi-search me-2"></i>공지사항 검색</h5>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
      </div>
      <div class="modal-body">
        <form id="notice-search-form" role="search" class="input-group mb-3">
          <input type="search" id="modal-search-input" class="form-control" aria-label="공지사항 검색어" placeholder="제목이나 내용을 입력하세요">
          <button class="btn btn-outline-secondary" type="submit" aria-label="공지사항 검색"><i class="bi bi-search" aria-hidden="true"></i></button>
          <button id="notice-search-clear" class="btn btn-outline-secondary" type="button" hidden>검색 해제</button>
        </form>
        <div style="max-height: 400px; overflow-y: auto;">
            <ul id="modal-notice-list" class="list-group list-group-flush"></ul>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">닫기</button>
      </div>
    </div>
  </div>
</div>

<style id="notice-modal-style">
#noticeDetailModal .notice-detail-modal-dialog {
  max-width: 900px;
}
#noticeDetailModal .notice-detail-modal-body {
  overflow-x: hidden;
}
#notice-read-content.notice-read-content {
  min-height: 200px;
  line-height: 1.8;
  color: #333;
}
#notice-read-content .notice-content-body {
  width: 100%;
  max-width: 100%;
}
#notice-read-content .notice-content-body.notice-content-body--fixed {
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
}
#notice-read-content .notice-content-body:not(.notice-content-body--fixed) * {
  max-width: 100%;
  box-sizing: border-box;
}
#notice-read-content .notice-content-body:not(.notice-content-body--fixed) .doc {
  width: 100% !important;
  max-width: 100% !important;
}
#notice-read-content .notice-content-body .print-bar {
  display: none !important;
}
#notice-read-content .notice-content-body:not(.notice-content-body--fixed) .notice-name-main,
#notice-read-content .notice-content-body:not(.notice-content-body--fixed) .notice-rep,
#notice-read-content .notice-content-body:not(.notice-content-body--fixed) .sign-text,
#notice-read-content .notice-content-body:not(.notice-content-body--fixed) .sign-mark-text {
  white-space: normal !important;
  overflow-wrap: anywhere;
  word-break: break-word;
}
#notice-read-content .notice-content-body:not(.notice-content-body--fixed) .notice-table-scroll {
  width: 100%;
  max-width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
}
#notice-read-content .notice-content-body:not(.notice-content-body--fixed) .notice-table-scroll > table {
  width: max-content !important;
  min-width: 100% !important;
  max-width: none !important;
  display: table !important;
}
#notice-read-content .notice-content-body:not(.notice-content-body--fixed) table {
  width: 100% !important;
  max-width: 100% !important;
  border-collapse: collapse;
}
#notice-read-content .notice-content-body:not(.notice-content-body--fixed) th,
#notice-read-content .notice-content-body:not(.notice-content-body--fixed) td {
  white-space: normal;
  overflow-wrap: anywhere;
  word-break: break-word;
}
#notice-read-content .notice-content-body img:not(.seal),
#notice-read-content .notice-content-body video,
#notice-read-content .notice-content-body canvas,
#notice-read-content .notice-content-body svg,
#notice-read-content .notice-content-body iframe {
  max-width: 100% !important;
  height: auto !important;
}
#notice-read-content .notice-content-body img.seal {
  max-width: none !important;
  width: 92px !important;
  height: 92px !important;
}
#notice-read-content .notice-content-body:not(.notice-content-body--fixed) p,
#notice-read-content .notice-content-body:not(.notice-content-body--fixed) div,
#notice-read-content .notice-content-body:not(.notice-content-body--fixed) span,
#notice-read-content .notice-content-body:not(.notice-content-body--fixed) li {
  overflow-wrap: anywhere;
  word-break: break-word;
}
#notice-read-content .notice-content-body:not(.notice-content-body--fixed) pre,
#notice-read-content .notice-content-body:not(.notice-content-body--fixed) code {
  white-space: pre-wrap;
  word-break: break-word;
}
@media (max-width: 576px) {
  #noticeDetailModal .notice-detail-modal-dialog {
    margin: 0.5rem;
  }
  #noticeDetailModal .notice-detail-modal-body {
    padding: 1rem !important;
  }
  #notice-read-content .notice-content-body:not(.notice-content-body--fixed) .title {
    font-size: clamp(1.3rem, 6.2vw, 2rem) !important;
    letter-spacing: 0.12em !important;
  }
  #notice-read-content .notice-content-body:not(.notice-content-body--fixed) .intro {
    font-size: 0.95rem !important;
    line-height: 1.6 !important;
  }
  #noticeDetailModal .notice-read-meta {
    flex-direction: column;
    align-items: flex-start !important;
    gap: 0.4rem;
  }
  #noticeDetailModal .modal-footer {
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  #noticeDetailModal .modal-footer .btn {
    flex: 1 1 calc(50% - 0.5rem);
  }
}
</style>

<div class="modal fade" id="noticeDetailModal" tabindex="-1" >
  <div class="modal-dialog modal-dialog-centered modal-lg notice-detail-modal-dialog">
    <div class="modal-content notice-detail-modal-content">
      <div class="modal-header" style="background-color: #f8f9fa;">
        <h5 class="modal-title fw-bold" id="notice-read-title">제목</h5>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
      </div>
      <div class="modal-body p-4 notice-detail-modal-body">
        <div class="d-flex justify-content-between text-muted border-bottom pb-2 mb-4 notice-read-meta">
            <span id="notice-read-cat" class="badge bg-dark">공지</span>
            <small id="notice-read-date">202X.XX.XX</small>
        </div>
        <div id="notice-read-content" class="notice-read-content" style="min-height: 200px; line-height: 1.8; color: #333;"></div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline-dark" data-notice-modal-close="detail-to-list" onclick="openNoticeSearchModal()">목록으로</button>
        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">닫기</button>
      </div>
    </div>
  </div>
</div>
`;
        document.body.insertAdjacentHTML('beforeend', html);
        document.getElementById('notice-search-form').addEventListener('submit', function(event) {
            event.preventDefault();
            filterInModal();
        });
        document.getElementById('modal-search-input').addEventListener('input', filterInModal);
        document.getElementById('notice-search-clear').addEventListener('click', function() {
            const input = document.getElementById('modal-search-input');
            input.value = '';
            filterInModal();
            input.focus();
        });
        bindNoticeModalFocusGuards();
    }

    function getGlobalNoticeList() {
        try {
            if (typeof g_notices_list !== 'undefined' && Array.isArray(g_notices_list) && g_notices_list.length > 0) {
                return g_notices_list;
            }
        } catch (e) {}
        if (Array.isArray(window.g_notices_list) && window.g_notices_list.length > 0) {
            return window.g_notices_list;
        }
        return null;
    }

    async function fetchNotices(signal, force = false) {
        const globalList = !force ? getGlobalNoticeList() : null;
        if (globalList) {
            cache = globalList;
            return cache;
        }
        if (!force && cache.length > 0) return cache;
        const client = getClient();
        if (!client) throw Error('NOTICE_CLIENT_MISSING');
        const coopId = await getVisibleNoticeScopeCoopId();
        if (signal.aborted) return [];
        const fields = isPublicNoticeContext() ? 'id,title,content,category,created_at' : '*';
        let query = client.from('coop_notices').select(fields).eq('coop_id', coopId);
        if (isPublicNoticeContext()) {
            query = query.eq('status', 'published').eq('is_members_only', false);
        }
        const { data, error } = await query.order('created_at', { ascending: false })
            .order('id', { ascending:false }).limit(isPublicNoticeContext() ? 50 : 200).abortSignal(signal);
        if (signal.aborted) return [];
        if (error || !Array.isArray(data)) throw Error('NOTICE_LIST_FAILED');
        cache = data || [];
        return cache;
    }

    async function fetchNoticeById(id, signal) {
        const client = getClient();
        if (!client) return null;
        const coopId = await getVisibleNoticeScopeCoopId();
        let query = client.from('coop_notices').select('*').eq('id', id).eq('coop_id', coopId);
        if (isPublicNoticeContext()) {
            query = query.eq('status', 'published').eq('is_members_only', false);
        }
        if (signal.aborted) return null;
        const { data, error } = await query.abortSignal(signal).maybeSingle();
        if (error) throw Error('NOTICE_DETAIL_FAILED');
        return data || null;
    }

    async function fetchPublishedElectedNoticeSnapshot(noticeId, signal) {
        const client = getClient();
        if (!client || !noticeId) return null;
        const coopId = await getVisibleNoticeScopeCoopId();

        if (signal.aborted) return null;
        const { data, error } = await client
            .from('coop_elected_notice_snapshots')
            .select('content_html,status')
            .eq('coop_id', coopId)
            .eq('notice_id', noticeId)
            .eq('status', 'PUBLISHED')
            .abortSignal(signal)
            .maybeSingle();

        if (error) {
            const code = String(error.code || '');
            const message = String(error.message || '').toLowerCase();
            if (code === 'PGRST116' || code === '42P01' || code === 'PGRST205') return null;
            if (message.includes('coop_elected_notice_snapshots') && message.includes('does not exist')) return null;
            console.warn('fetchPublishedElectedNoticeSnapshot failed:', error);
            return null;
        }
        return data || null;
    }

    function renderModalList(items) {
        const modalList = document.getElementById('modal-notice-list');
        if (!modalList) return;

        if (!items || items.length === 0) {
            const searching = !!document.getElementById('modal-search-input')?.value.trim();
            modalList.innerHTML = `<li class="list-group-item text-center py-3 text-muted" role="status">${searching ? '검색 조건에 맞는 공지사항이 없습니다.' : '등록된 공지사항이 없습니다.'}</li>`;
            return;
        }

        let html = '';
        items.forEach(n => {
            const dateStr = formatNoticeKstDate(n.created_at);
            const safeCategory = escapeHtml(n.category || '');
            const safeTitle = escapeHtml(n.title || '');
            const safeNoticeId = escapeHtml(n.id || '');
            html += `
          <li class="list-group-item p-0">
            <button type="button" class="list-group-item-action d-flex justify-content-between align-items-center gap-2 border-0 bg-transparent text-start px-3 py-2"
              data-notice-id="${safeNoticeId}" onclick="openNoticeDetail(this.dataset.noticeId, this)">
             <span>
                <span class="badge bg-light text-dark border me-1">${safeCategory}</span>
                <span class="fw-bold text-dark">${safeTitle}</span>
             </span>
             <small class="text-muted text-nowrap">${dateStr}</small>
            </button>
          </li>
        `;
        });
        modalList.innerHTML = html;
    }

    const noticeText = new WeakMap();
    const searchText = value => String(value || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
    function searchableBody(n) {
        if (noticeText.has(n)) return noticeText.get(n);
        let text = n.content || '';
        if (n.category !== '공문' && hasNoticeHtml(text)) {
            // Inert markup: searching should not request inline images or embedded pages.
            const template = document.createElement('template');
            template.innerHTML = text;
            const fragment = template.content;
            fragment.querySelectorAll('script,style,iframe,object,embed,link,meta').forEach(el => el.remove());
            fragment.querySelectorAll('br,hr,p,div,li,blockquote,h1,h2,h3,h4,h5,h6,td,th,tr').forEach(el => {
                el.before(' ');
                el.after(' ');
            });
            text = fragment.textContent;
        }
        const result = searchText(text);
        noticeText.set(n, result);
        return result;
    }

    function filterInModal() {
        const input = document.getElementById('modal-search-input');
        if (!input) return;
        const keyword = searchText(input.value);
        const clear = document.getElementById('notice-search-clear');
        if (clear) clear.hidden = !input.value;
        const filtered = keyword ? cache.filter(n =>
            searchText(n.title).includes(keyword) || searchableBody(n).includes(keyword)
        ) : cache;
        renderModalList(filtered);
    }

    function showNoticeAlert(msg) {
        if (typeof window.showAlert === 'function') return window.showAlert(msg);
        if (typeof window.showModal === 'function') return window.showModal(msg);
    }

    function normalizeNoticeDetailContent(contentEl, options = {}) {
        if (!contentEl) return;
        const body = contentEl.querySelector('.notice-content-body');
        if (!body) return;

        const preserveFixedLayout = Boolean(options.preserveFixedLayout);
        body.classList.toggle('notice-content-body--fixed', preserveFixedLayout);
        body.querySelectorAll('.print-bar').forEach(el => { el.style.display = 'none'; });

        if (preserveFixedLayout) {
            body.querySelectorAll('img, video, canvas, svg, iframe').forEach(media => {
                if (media.classList && media.classList.contains('seal')) return;
                media.style.maxWidth = '100%';
                media.style.height = 'auto';
            });
            return;
        }

        body.querySelectorAll('.doc').forEach(el => {
            el.style.width = '100%';
            el.style.maxWidth = '100%';
        });

        body.querySelectorAll('*').forEach(el => {
            if (!(el instanceof HTMLElement)) return;
            const widthStyle = (el.style.width || '').trim().toLowerCase();
            if (widthStyle.endsWith('px')) {
                const px = parseFloat(widthStyle);
                if (Number.isFinite(px) && px >= 280) {
                    el.style.width = '100%';
                    el.style.maxWidth = '100%';
                }
            }

            const minWidthStyle = (el.style.minWidth || '').trim().toLowerCase();
            if (minWidthStyle.endsWith('px')) {
                const minPx = parseFloat(minWidthStyle);
                if (Number.isFinite(minPx) && minPx >= 280) {
                    el.style.minWidth = '0';
                }
            }

            const whiteSpaceStyle = (el.style.whiteSpace || '').trim().toLowerCase();
            if (whiteSpaceStyle === 'nowrap') {
                el.style.whiteSpace = 'normal';
                el.style.wordBreak = 'break-word';
                el.style.overflowWrap = 'anywhere';
            }
        });

        body.querySelectorAll('table').forEach(table => {
            const parent = table.parentElement;
            if (!parent) return;
            if (!parent.classList.contains('notice-table-scroll')) {
                const wrap = document.createElement('div');
                wrap.className = 'notice-table-scroll';
                parent.insertBefore(wrap, table);
                wrap.appendChild(table);
            }
            table.style.minWidth = '100%';
        });

        body.querySelectorAll('th, td').forEach(cell => {
            cell.style.whiteSpace = 'normal';
            cell.style.wordBreak = 'break-word';
            cell.style.overflowWrap = 'anywhere';
        });

        body.querySelectorAll('img, video, canvas, svg, iframe').forEach(media => {
            if (media.classList && media.classList.contains('seal')) return;
            media.style.maxWidth = '100%';
            media.style.height = 'auto';
        });
    }

    async function switchDialog(task, from, to) {
        if (task.signal.aborted || typeof bootstrap === 'undefined') return;
        const previous = document.getElementById(from);
        const next = document.getElementById(to);
        const oldModal = bootstrap.Modal.getInstance(previous);
        if (oldModal && previous.classList.contains('show')) {
            // Bootstrap restores scroll and focus on hidden, not on hide.
            // Wait out the entrance fade if the user clicked immediately.
            if (previous.classList.contains('fade') && !previous.dataset.noticeShown) {
                await new Promise(done => previous.addEventListener('shown.bs.modal',done,{ once:true,signal:task.signal }));
            }
            if (task.signal.aborted) return;
            task.switching = true;
            await new Promise(done => {
                previous.addEventListener('hidden.bs.modal', done, { once:true,signal:task.signal });
                oldModal.hide();
            });
        }
        if (task.signal.aborted) return;
        if (task.trigger?.closest && task.trigger !== document.body && !task.trigger.closest('.modal')) {
            returnFocus = task.trigger;
        }
        bootstrap.Modal.getOrCreateInstance(next).show();
    }

    function openList(trigger) {
        return runRead('list', renderList, trigger);
    }

    async function renderList(task) {
        ensureModals();
        const back = activeDialog?.element.id === 'noticeDetailModal' && selectedResult?.isConnected;
        const input = document.getElementById('modal-search-input');
        const list = document.getElementById('modal-notice-list');
        const previous = back ? selectedResult.dataset.noticeId : null;
        const top = back ? list.parentElement.scrollTop : 0;
        await fetchNotices(task.signal, isPublicNoticeContext());
        if (task.signal.aborted) return;
        if (isPublicNoticeContext()) window.renderMainNotices?.(cache.slice(0, 5));
        if (input && !back) input.value = '';
        filterInModal();
        selectedResult = back ? Array.from(list.querySelectorAll('[data-notice-id]'))
            .find(b => b.dataset.noticeId === previous) || input : null;
        list.parentElement.scrollTop = top;

        await switchDialog(task,'noticeDetailModal','noticeSearchModal');
    }

    function buildNoticeTemplateHtml(n, companyInfo, sealUrl) {
        const parsed = parseNoticeContent(n.content || '');
        const docNo = n.doc_no || parsed.docNo || '';
        const receiver = parsed.receiver || '-';
        const via = parsed.via || '-';
        const title = n.title || parsed.title || '공지';
        const body = parsed.bodyLines.join('\n').trim() || '';
        const safeBody = escapeHtml(body).replace(/\n/g, '<br>');
        const dateLabel = formatKoreanDate(n.created_at);

        const orgNameRaw = companyInfo?.company_name || companyInfo?.orgName || '협동조합';
        const chairmanRaw = companyInfo?.chairman_name || companyInfo?.ceoName || '';
        const orgName = escapeHtml(orgNameRaw);
        const chairman = chairmanRaw ? escapeHtml(chairmanRaw) : '';
        const sealSafe = sealUrl ? safeUrl(sealUrl, true) : '';
        const sealHtml = sealSafe
            ? `<img src="${sealSafe}" alt="seal" style="width:70px; height:70px; object-fit:contain; margin-left:6px; vertical-align:middle;">`
            : '';

        return `
            <div style="font-family:'Malgun Gothic',sans-serif; color:#111827;">
                ${docNo ? `<div style="text-align:right; font-size:12px; color:#64748b;">문서번호: ${escapeHtml(docNo)}</div>` : ''}
                <div style="border-top:1px solid #111; border-bottom:1px solid #111;">
                    <div style="display:flex; border-bottom:1px solid #e5e7eb; padding:6px 0;">
                        <div style="width:60px; font-weight:700;">수신</div>
                        <div style="flex:1;">${escapeHtml(receiver)}</div>
                    </div>
                    <div style="display:flex; border-bottom:1px solid #e5e7eb; padding:6px 0;">
                        <div style="width:60px; font-weight:700;">경유</div>
                        <div style="flex:1;">${escapeHtml(via)}</div>
                    </div>
                    <div style="display:flex; padding:6px 0;">
                        <div style="width:60px; font-weight:700;">제목</div>
                        <div style="flex:1;">${escapeHtml(title)}</div>
                    </div>
                </div>
                <div style="margin-top:14px; line-height:1.8;">${safeBody || '-'}</div>
                ${dateLabel ? `<div style="margin-top:18px; text-align:center; font-weight:600;">${escapeHtml(dateLabel)}</div>` : ''}
                <div style="margin-top:8px; text-align:center; font-weight:700;">
                    ${orgName} 이사장 ${chairman ? chairman : ''} ${sealHtml}
                </div>
            </div>
        `;
    }

    function openDetail(id, trigger) {
        return runRead('detail:' + id, task => renderDetail(id,task), trigger);
    }

    async function renderDetail(id,task) {
        ensureModals();
        const n = await fetchNoticeById(id,task.signal);
        if (task.signal.aborted) return;
        if (isPublicNoticeContext()) {
            const match = row => String(row.id) === String(id);
            const old = cache.find(match);
            if (old && (!n || ['title','content','category','created_at'].some(k => old[k] !== n[k]))) {
                const fromSearch = task.trigger?.closest?.('#modal-notice-list');
                cache = n ? cache.map(row => match(row) ? n : row) : cache.filter(row => !match(row));
                filterInModal();
                if (fromSearch) task.trigger = Array.from(fromSearch.querySelectorAll('[data-notice-id]'))
                    .find(b => b.dataset.noticeId === String(id)) || document.getElementById('modal-search-input');
            }
            const main = Array.from(document.querySelectorAll('#recent-notices-list [data-notice-id]'))
                .find(b => b.dataset.noticeId === String(id));
            if (main && !n) {
                main.closest('li')?.remove();
                if (!document.querySelector('#recent-notices-list [data-notice-id]')) window.renderMainNotices?.([]);
            }
            else if (main && n) {
                const title = main.querySelector('.text-truncate'), badge = main.querySelector('.badge');
                if (title) title.textContent = n.title || '';
                if (badge) {
                    badge.textContent = n.category === '공문' ? '공지' : (n.category || '');
                    badge.classList.toggle('bg-primary', badge.textContent === '공지');
                    badge.classList.toggle('bg-secondary', badge.textContent !== '공지');
                }
            }
        }
        if (!n) {
            showNoticeAlert('해당 공지사항의 데이터를 찾을 수 없습니다.');
            return;
        }

        const titleEl = document.getElementById('notice-read-title');
        const catEl = document.getElementById('notice-read-cat');
        const dateEl = document.getElementById('notice-read-date');
        // publish_checked_election_result writes member-only 선거공고. Public notices
        // always use their own published body, even when the title mentions an election.
        const election = n.category === '선거공고' || /^당선(?:인|자)\s*공고(?:문)?(?:\s|$)/.test(n.title || '');
        const snapshot = !isPublicNoticeContext() && election
            ? await fetchPublishedElectedNoticeSnapshot(n.id,task.signal) : null;
        if (task.signal.aborted) return;

        let contentHtml = '';
        const preserveFixedLayout = Boolean(snapshot?.content_html);
        if (snapshot?.content_html) {
            contentHtml = String(snapshot.content_html);
            const electionSealUrl = /<img[^>]+class=['"][^'"]*\bseal\b/i.test(contentHtml)
                ? await loadElectionSealUrl() : '';
            contentHtml = refreshElectionSealInSnapshotHtml(contentHtml, electionSealUrl);
            contentHtml = flattenSnapshotDocumentHtml(contentHtml);
        } else if (n.category === '공문') {
            const info = await loadCompanyInfo(task.signal);
            if (task.signal.aborted) return;
            const sealUrl = await loadSealUrl(info);
            contentHtml = buildNoticeTemplateHtml(n, info, sealUrl);
        } else {
            contentHtml = getRenderedNoticeBodyHtml(n.content || '');
        }

        if (task.signal.aborted) return;
        const attachUrls = (Array.isArray(n.file_urls) && n.file_urls.length > 0)
            ? n.file_urls
            : (n.file_url ? [n.file_url] : []);
        const attachNames = Array.isArray(n.file_names) ? n.file_names : [];

        const attachments = window.NoticeAttachments;
        const client = getClient();
        const rows = await Promise.all(attachUrls.map(async (url, idx) => {
            if (typeof url !== 'string' || !url) return null;
            const download = attachments.canDownload(client, url);
            const address = download ? '#' : attachments.isPrivate(url)
                ? await attachments.resolve(client, url).catch(() => '') : safeUrl(url);
            const row = document.createElement('li');
            if (!address) {
                row.textContent = '첨부파일을 열 수 없습니다. 잠시 후 다시 확인해 주세요.';
                return row;
            }
            row.className = 'mb-2';
            const link = document.createElement('a');
            link.className = 'text-decoration-none text-dark d-flex align-items-center';
            link.rel = 'noopener noreferrer';
            const icon = document.createElement('i');
            icon.className = 'bi bi-file-earmark-arrow-down fs-5 text-primary me-2';
            const label = document.createElement('span');
            label.className = 'text-decoration-underline';
            label.style.overflowWrap = 'anywhere';
            label.textContent = attachments.fileName(url, attachNames[idx]);
            if (download) attachments.bindLink(link, client, url, showNoticeAlert, label.textContent);
            else { link.href = address; link.target = '_blank'; }
            link.append(icon, label);
            row.append(link);
            return row;
        }));

        if (task.signal.aborted) return;
        if (titleEl) titleEl.innerText = n.title || '';
        if (catEl) catEl.innerText = n.category === '공문' ? '공지' : (n.category || '');
        if (dateEl) dateEl.innerText = formatNoticeKstDate(n.created_at);
        const contentEl = document.getElementById('notice-read-content');
        if (contentEl) {
            const bodyClass = preserveFixedLayout ? 'notice-content-body notice-content-body--fixed' : 'notice-content-body';
            contentEl.innerHTML = `<div class="${bodyClass}">${contentHtml}</div>`;
            if (rows.some(Boolean)) {
                const block = document.createElement('div');
                block.innerHTML = '<hr class="my-4" style="border-top: 1px dashed #bbb;">' +
                    '<h6 class="fw-bold mb-3"><i class="bi bi-paperclip"></i> 첨부파일</h6>' +
                    '<ul class="list-unstyled bg-light p-3 rounded"></ul>';
                block.lastElementChild.append(...rows.filter(Boolean));
                contentEl.firstElementChild.append(block);
            }
            normalizeNoticeDetailContent(contentEl, { preserveFixedLayout });
        }

        selectedResult = task.trigger?.closest?.('#modal-notice-list [data-notice-id],#modal-search-input') || null;
        await switchDialog(task,'noticeSearchModal','noticeDetailModal');
    }

    window.NoticeModal = {
        openList,
        openDetail,
        filterInModal,
        setCache(list) { cache = Array.isArray(list) ? list : []; }
    };

    if (typeof window.openHomeNotice === 'function') return;
    window.openNoticeSearchModal = function (trigger) { return window.NoticeModal.openList(trigger); };
    window.filterNoticesInModal = function () { return window.NoticeModal.filterInModal(); };
    window.openNoticeDetail = function (id, trigger) { return window.NoticeModal.openDetail(id, trigger); };
})();
