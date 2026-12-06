/* Signature preparation. Mounted only on the authorized officials tab. */
(() => {
  'use strict';
  window.OfficialSignaturePreparation = function create(_supabase, root) {
    let currentCoopId = '', currentUser = null;
    let officialSignGroups = {}, signatureTelegramStatusMap = {};
    let sealPreviewModal;
    let currentSignatureFilter = 'all', signatureListRequest = null, signatureListSequence = 0;
    let signatureRosterState='idle', telegramState='idle', telegramRead=null;
    const sealUploads = new Map();
    let sealPreview = null, expoExampleBusy = false;
    const expoExamplePending = new Map();
    const sealPreviewWaitMs = 10000;
    const MAX_SEAL_LONG_EDGE = 1600, MIN_SEAL_LONG_EDGE_WARNING = 600;
    const isVisible = () => !root.hidden && !!currentUser && !!currentCoopId && !window.frameElement?.hidden;
    const scopeByTenant = query => query.eq('coop_id', currentCoopId);
    function categoryLabel(category) {
      const safe = String(category || '').toLowerCase();
      if (safe === 'delegate') return '대의원';
      if (safe === 'election_comm') return '선거관리';
      if (safe === 'executive') return '임원';
      return safe || '-';
    }

    function escapeHtml(value) {
      return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function showAlert(message, type = 'info') {
      const el = document.getElementById('signaturePageAlert');
      if (!el) return;
      el.className = `alert alert-${type}`;
      el.textContent = String(message || '');
      el.classList.remove('d-none');
    }

    function clearAlert() {
      const el = document.getElementById('signaturePageAlert');
      if (!el) return;
      el.classList.add('d-none');
      el.textContent = '';
    }

    function safeUrl(value) {
      const raw = String(value || '').trim();
      if (!raw) return '';
      try {
        const url = new URL(raw, window.location.origin);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
        return url.href;
      } catch (_) {
        return '';
      }
    }

    function formatOfficialSignatureTelegramLinkedAt(value) {
      const raw = String(value || '').trim();
      if (!raw) return '';
      const date = new Date(raw);
      if (Number.isNaN(date.getTime())) return raw;
      return date.toLocaleString('ko-KR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
    }

    function syncReadStatus(){
      const status=root.querySelector('[data-signature-read-status]'),retry=root.querySelector('[data-signature-refresh]');
      const rosterError=['error','delayed'].includes(signatureRosterState);
      const telegramError=['error','delayed'].includes(telegramState);
      const text=signatureRosterState==='loading'?'서명 준비 목록을 불러오는 중…'
        :signatureRosterState==='delayed'?'서명 준비 목록 조회가 지연되었습니다.'
        :signatureRosterState==='error'?'서명 준비 목록을 불러오지 못했습니다.'
        :telegramState==='loading'?'Telegram 연결 상태를 확인 중입니다.'
        :telegramState==='delayed'?'Telegram 연결 상태 조회가 지연되었습니다.'
        :telegramError?'Telegram 연결 상태를 확인하지 못했습니다.':'';
      status.textContent=text;status.hidden=!text;status.classList.toggle('text-danger',rosterError||telegramError);
      retry.hidden=!(rosterError||telegramError);
    }

    function syncTelegramCells(){
      root.querySelectorAll('#officialSignBody tr[data-signature-key]').forEach(row=>{
        const group=officialSignGroups[row.dataset.signatureKey];
        if(group&&!group.is_external)row.querySelector('[data-signature-telegram]').innerHTML=buildSignatureTelegramStatusHtml(group.member_id);
      });
      updateSignatureSummary(officialSignGroups);applySignatureFilter();syncReadStatus();
    }
    async function loadSignatureTelegramStatusMap(){
      if(!isVisible()||telegramRead||signatureRosterState!=='ready')return;
      const owner=currentUser,coop=currentCoopId,seq=signatureListSequence,request=new AbortController();
      telegramRead=request;telegramState='loading';signatureTelegramStatusMap={};syncTelegramCells();
      const current=()=>telegramRead===request&&owner===currentUser&&coop===currentCoopId&&seq===signatureListSequence&&isVisible();
      try {
        const {data,error}=await window.ERPReadDeadline.run(signal=>window.ERPReadDeadline.query(
          _supabase.rpc('signature_admin_list_telegram_link_statuses'),signal),{signal:request.signal});
        if(!current())return;
        if(error||!Array.isArray(data))throw error||Error('SIGNATURE_TELEGRAM_STATUS_UNAVAILABLE');
        const nextMap={};
        data.forEach((row) => {
          const memberId = String(row?.member_id || '').trim();
          if (!memberId) return;
          nextMap[memberId] = {
            linked: true,
            linked_at: String(row?.linked_at || '').trim()
          };
        });
        signatureTelegramStatusMap=nextMap;telegramState='ready';syncTelegramCells();
      }catch(error){
        if(current()){telegramState=error?.code==='ERP_READ_TIMEOUT'?'delayed':'error';syncTelegramCells();}
      }finally{
        if(telegramRead===request)telegramRead=null;
      }
    }

    function buildSignatureTelegramStatusHtml(memberId) {
      const safeMemberId = String(memberId || '').trim();
      if (!safeMemberId) {
        return '<span class="text-muted small">대상 없음</span>';
      }
      if(telegramState!=='ready')return telegramState==='loading'||telegramState==='idle'
        ?'<span class="text-muted small">확인 중</span>':'<span class="text-muted small">확인하지 못함</span>';
      const status = signatureTelegramStatusMap[safeMemberId];
      if (!status?.linked) {
        return '<span class="badge bg-secondary">미연결</span>';
      }
      const linkedAtLabel = formatOfficialSignatureTelegramLinkedAt(status.linked_at);
      return `
        <div class="d-flex flex-column gap-1">
          <span class="badge bg-success">연결됨</span>
          ${linkedAtLabel ? `<div class="small text-muted">${escapeHtml(linkedAtLabel)}</div>` : ''}
        </div>
      `;
    }

    function updateSignatureSummary(groups) {
      const entries = Object.values(groups || {});
      const total = entries.length;
      const registered = entries.filter((group) => !!group?.seal_url).length;
      const telegramEligible = entries.filter((group) => !group?.is_external);
      const missing = telegramEligible.filter((group) => !group?.seal_url).length;
      const telegramLinked = telegramEligible.filter((group) => {
        const memberId = String(group?.member_id || '').trim();
        return !!(memberId && signatureTelegramStatusMap[memberId]?.linked);
      }).length;

      const totalEl = document.getElementById('signatureSummaryTotal');
      const registeredEl = document.getElementById('signatureSummaryRegistered');
      const missingEl = document.getElementById('signatureSummaryMissing');
      const telegramEl = document.getElementById('signatureSummary텔레그램');
      const bannerEl = document.getElementById('signatureOpsBanner');
      const ready=signatureRosterState==='ready', telegramKnown=telegramState==='ready';
      if (totalEl) totalEl.textContent = ready?String(total):'—';
      if (registeredEl) registeredEl.textContent = ready?String(registered):'—';
      if (missingEl) missingEl.textContent = ready?String(missing):'—';
      if (telegramEl) telegramEl.textContent = ready&&telegramKnown?String(telegramLinked):'—';

      if (bannerEl) {
        if(!ready){bannerEl.classList.add('d-none');bannerEl.replaceChildren();return;}
        if (window.ExpoRuntimeBridge) {
          bannerEl.className = 'alert alert-info';
          bannerEl.textContent = '🖊️ 체험용 예시 서명을 준비해 보세요. 알림은 시연 표시로 확인할 수 있어요.';
          bannerEl.classList.remove('d-none');
          return;
        }
        if(!telegramKnown&&!missing){bannerEl.classList.add('d-none');bannerEl.replaceChildren();return;}
        const telegramMissing = Math.max(0, telegramEligible.length - telegramLinked);
        const actionButtons = [];
        if (missing > 0) {
          actionButtons.push('<button type="button" class="btn btn-sm btn-outline-primary" data-signature-filter="missing">미등록자 보기</button>');
        }
        if (telegramKnown&&telegramMissing > 0) {
          actionButtons.push('<button type="button" class="btn btn-sm btn-outline-primary" data-signature-filter="telegram_missing">Telegram 미연결 보기</button>');
        }
        if (missing === 0 && telegramKnown && telegramMissing === 0) {
          bannerEl.className = 'alert alert-success';
          bannerEl.innerHTML = '서명 이미지와 Telegram 연결이 필요한 대상의 준비가 완료되었습니다. 비조합원 이사는 본인 인증 후 서명 링크로 참여합니다.';
        } else {
          bannerEl.className = 'alert alert-warning';
          bannerEl.innerHTML = `
            <div class="fw-bold mb-1">서명 운영 전 확인이 필요한 항목이 있습니다.</div>
            <div class="small mb-2">서명 이미지 미등록 ${missing}명${telegramKnown?' / Telegram 미연결 '+telegramMissing+'명':''}</div>
            <div class="d-flex gap-2 flex-wrap">${actionButtons.join('')}</div>
          `;
        }
        bannerEl.classList.remove('d-none');
      }
    }

    const setSignatureFilter = function(nextFilter) {
      currentSignatureFilter = ['all', 'missing', 'registered', 'telegram_missing'].includes(String(nextFilter || '').trim())
        ? String(nextFilter || '').trim()
        : 'all';
      const filterEl = document.getElementById('signatureFilter');
      if (filterEl) filterEl.value = currentSignatureFilter;
      applySignatureFilter();
    };

    const copySignatureLoginLink = async function() {
      try {
        const loginUrl = new URL('../minutes/sign_login.html', window.location.href).href;
        await navigator.clipboard.writeText(loginUrl);
        showAlert('서명자 로그인 링크를 복사했습니다.', 'success');
      } catch (error) {
        showAlert('서명자 로그인 링크 복사 실패: ' + (error?.message || 'Unknown error'), 'danger');
      }
    };

    function getFilteredSignatureGroupEntries(groups) {
      const filter = String(currentSignatureFilter || 'all').trim();
      const entries = Object.values(groups || {});
      if (filter === 'missing') {
        return entries.filter((group) => !group?.is_external && !group?.seal_url);
      }
      if (filter === 'registered') {
        return entries.filter((group) => !!group?.seal_url);
      }
      if (filter === 'telegram_missing') {
        if(telegramState!=='ready')return [];
        return entries.filter((group) => {
          if (group?.is_external) return false;
          const memberId = String(group?.member_id || '').trim();
          return !memberId || !signatureTelegramStatusMap[memberId]?.linked;
        });
      }
      return entries;
    }

    async function loadImageElementFromFile(file) {
      const objectUrl = URL.createObjectURL(file);
      try {
        const img = await new Promise((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve(image);
          image.onerror = () => reject(new Error('IMAGE_LOAD_FAILED'));
          image.src = objectUrl;
        });
        return img;
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    }

    async function prepareSealUploadFile(file) {
      const image = await loadImageElementFromFile(file);
      const width = Number(image.naturalWidth || image.width || 0);
      const height = Number(image.naturalHeight || image.height || 0);
      if (!width || !height) {
        throw new Error('IMAGE_DIMENSION_READ_FAILED');
      }

      const longEdge = Math.max(width, height);
      const shouldWarnSmall = longEdge < MIN_SEAL_LONG_EDGE_WARNING;
      const shouldResize = longEdge > MAX_SEAL_LONG_EDGE;

      if (!shouldResize) {
        return {
          file,
          resized: false,
          smallWarning: shouldWarnSmall
        };
      }

      const scale = MAX_SEAL_LONG_EDGE / longEdge;
      const targetWidth = Math.max(1, Math.round(width * scale));
      const targetHeight = Math.max(1, Math.round(height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;

      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('CANVAS_CONTEXT_UNAVAILABLE');
      ctx.clearRect(0, 0, targetWidth, targetHeight);
      ctx.drawImage(image, 0, 0, targetWidth, targetHeight);

      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob((value) => {
          if (value) resolve(value);
          else reject(new Error('IMAGE_RESIZE_FAILED'));
        }, 'image/png');
      });

      const converted = new File([blob], 'seal.png', { type: 'image/png' });
      return {
        file: converted,
        resized: true,
        smallWarning: false
      };
    }

    async function loadOfficialSignatures(allowHidden=false) {
      if (root.hidden || !currentUser || !currentCoopId || (!allowHidden && !isVisible())) return;
      const body = document.getElementById('officialSignBody');
      if (!body) return;
      // Filtering never destroys file input nodes. A refresh must also preserve a selected upload.
      if (hasPendingSignatureUpload()) {
        applySignatureFilter();
        if(signatureRosterState==='ready'&&(telegramState==='loading'||telegramState==='idle'))void loadSignatureTelegramStatusMap();
        return;
      }
      if (signatureListRequest) return signatureListRequest.promise;
      if (sealPreview) dismissSealPreview();
      const owner = currentUser, coopId = currentCoopId, sequence = ++signatureListSequence;
      const isCurrent = () => owner === currentUser && coopId === currentCoopId && sequence === signatureListSequence && !root.hidden && (allowHidden || isVisible());
      telegramRead?.abort();telegramRead=null;telegramState='idle';signatureTelegramStatusMap={};
      signatureRosterState='loading';officialSignGroups={};
      body.replaceChildren();body.setAttribute('aria-busy','true');updateSignatureSummary({});syncReadStatus();
      const request={controller:new AbortController()};
      signatureListRequest=request;
      request.promise = loadSignatureRows(body, isCurrent,request.controller.signal).catch(error => {
        if (isCurrent()) {
          signatureRosterState=error?.code==='ERP_READ_TIMEOUT'?'delayed':'error';
          officialSignGroups={};body.replaceChildren();updateSignatureSummary({});syncReadStatus();
        }
      }).finally(() => {
        if(signatureListRequest===request){signatureListRequest=null;body.removeAttribute('aria-busy');}
      });
      return request.promise;
    }

    function hasPendingSignatureUpload() {
      return expoExampleBusy || sealUploads.size > 0 || Array.from(document.querySelectorAll('#officialSignBody input[type="file"]')).some(input => input.files?.length > 0);
    }

    function applySignatureFilter() {
      const visible = new Set(getFilteredSignatureGroupEntries(officialSignGroups).map(group => group.key));
      document.querySelectorAll('#officialSignBody tr[data-signature-key]').forEach(row => {
        row.hidden = !visible.has(row.dataset.signatureKey);
      });
      const empty = document.getElementById('signatureFilterEmpty');
      if (empty) empty.hidden = signatureRosterState!=='ready'||visible.size > 0
        || (currentSignatureFilter==='telegram_missing'&&telegramState!=='ready');
    }

    async function loadSignatureRows(body,isCurrent,parentSignal) {
      const {filtered,memberMap}=await window.ERPReadDeadline.run(async signal=>{
        const query=scopeByTenant(_supabase.from('coop_officials')
          .select('id, member_id, name, role, category, seal_url, status')
          .or('status.eq.active,status.is.null,status.eq.""')
          .in('category',['delegate','executive','election_comm']).order('status',{ascending:true}).order('role',{ascending:true}));
        const {data,error}=await window.ERPReadDeadline.query(query,signal);
        if(error||!Array.isArray(data))throw error||Error('SIGNATURE_ROSTER_UNAVAILABLE');
        const filtered=data.filter(row=>!row.status||row.status==='active');
        const ids=[...new Set(filtered.map(row=>row.member_id).filter(id=>id&&!String(id).startsWith('external:')))];
        const memberMap=new Map();
        if(signal.aborted)return {filtered:[],memberMap};
        if(ids.length){
          const names=scopeByTenant(_supabase.from('coop_members').select('member_id, name').in('member_id',ids));
          const {data:members,error:memberError}=await window.ERPReadDeadline.query(names,signal);
          if(memberError)throw memberError;
          for(const member of (members||[]))memberMap.set(member.member_id,member.name);
        }
        return {filtered,memberMap};
      },{signal:parentSignal});
      if(!isCurrent()||hasPendingSignatureUpload())return;
      signatureRosterState='ready';
      telegramState=filtered.some(row=>row.member_id&&!String(row.member_id).startsWith('external:'))?'idle':'ready';
      if (filtered.length === 0) {
        body.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">등록된 활성 임원 정보가 없습니다.</td></tr>';
        officialSignGroups = {};
        signatureTelegramStatusMap = {};
        updateSignatureSummary({});
        syncReadStatus();
        return;
      }

      const groups = {};
      const groupKeys = [];
      filtered.forEach((row) => {
        const rawMemberId = row.member_id ? String(row.member_id) : '';
        const keyBase = rawMemberId || String(row.id);
        const key = (rawMemberId ? 'm_' : 'o_') + keyBase.replace(/[^a-zA-Z0-9-]/g, char => '_' + char.charCodeAt(0).toString(16) + '_');
        if (!groups[key]) {
          groups[key] = {
            key,
            member_id: rawMemberId,
            officialIds: [],
            roles: new Set(),
            categories: new Set(),
            seal_url: null,
            sealRows: [],
            display_name: '',
            is_external: rawMemberId.startsWith('external:')
          };
          groupKeys.push(key);
        }
        groups[key].officialIds.push(row.id);
        if (row.role) groups[key].roles.add(String(row.role));
        if (row.category) groups[key].categories.add(String(row.category));
        if (row.seal_url) {
          groups[key].seal_url = row.seal_url;
          groups[key].sealRows.push([row.id,row.seal_url]);
        }
        if (!groups[key].display_name && (memberMap.get(row.member_id) || row.name)) {
          groups[key].display_name = memberMap.get(row.member_id) || row.name;
        }
      });
      officialSignGroups = groups;
      updateSignatureSummary(groups);

      const filteredEntries = Object.values(groups);
      if (filteredEntries.length === 0) {
        const emptyMessage = currentSignatureFilter === 'missing'
          ? '서명 이미지가 아직 등록되지 않은 인원이 없습니다.'
          : currentSignatureFilter === 'registered'
            ? '서명 이미지가 등록된 인원이 없습니다.'
            : currentSignatureFilter === 'telegram_missing'
              ? 'Telegram 미연결 인원이 없습니다.'
              : '표시할 인원이 없습니다.';
        body.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-4">${emptyMessage}</td></tr>`;
        return;
      }

      body.innerHTML = filteredEntries.map((group) => {
        const name = escapeHtml(group.display_name || group.member_id || '-');
        const categories = Array.from(group.categories);
        const hasDelegate = categories.includes('delegate');
        const hasExec = categories.includes('executive');
        const hasElection = categories.includes('election_comm');
        const categoryParts = [];
        if (hasExec) categoryParts.push('임원');
        if (hasDelegate) categoryParts.push('대의원');
        if (hasElection) categoryParts.push('선거관리');
        const displayCategory = categoryParts.length ? categoryParts.join('/') : '임원';
        const roleText = escapeHtml(Array.from(group.roles).filter(Boolean).join(', ') || '-');
        const telegramStatus = group.is_external
          ? '<span class="text-muted small">서명 링크로 참여</span>'
          : buildSignatureTelegramStatusHtml(group.member_id);
        const sealPreview = group.seal_url
          ? `<button class="btn btn-sm btn-outline-secondary" type="button" data-preview-key="${group.key}">보기</button>`
          : `<span class="text-muted small">${group.is_external ? '서명할 때 작성' : '미등록'}</span>`;
        const sealStatus = group.seal_url
          ? '<span class="badge bg-success">등록됨</span>'
          : `<span class="badge bg-secondary">${group.is_external ? '선택 사항' : '없음'}</span>`;
        return `
          <tr data-signature-key="${group.key}">
            <td>
              <div class="fw-bold">${name}</div>
              <div class="text-muted small">${group.is_external ? '비조합원 이사' : escapeHtml(group.member_id || '-')}</div>
            </td>
            <td>${escapeHtml(displayCategory)}</td>
            <td>${roleText}</td>
            <td data-signature-telegram>${telegramStatus}</td>
            <td>
              <div class="d-flex flex-column gap-2">
                <div>${sealStatus}</div>
                <div>${sealPreview}</div>
              </div>
            </td>
            <td>
              ${window.ExpoRuntimeBridge ? '<span class="small text-muted">체험용 서명 예시</span>' : `<input type="file" id="seal-file-${group.key}" accept="image/*" class="form-control form-control-sm">`}
            </td>
            <td class="text-end">
              <button class="btn btn-sm btn-primary" type="button" data-upload-key="${group.key}">${window.ExpoRuntimeBridge ? (expoExamplePending.has(group.key) ? '저장 결과 확인' : '예시 서명 사용') : '업로드'}</button>
              ${group.seal_url && !window.ExpoRuntimeBridge ? `<button class="btn btn-sm btn-outline-danger" type="button" data-delete-key="${group.key}">삭제</button>` : ''}
            </td>
          </tr>
        `;
      }).join('') + '<tr id="signatureFilterEmpty" hidden><td colspan="7" class="text-center text-muted py-4">표시할 인원이 없습니다.</td></tr>';
      applySignatureFilter();

      body.querySelectorAll('button[data-upload-key]').forEach((btn) => {
        btn.addEventListener('click', () => uploadOfficialSeal(btn.getAttribute('data-upload-key')));
      });
      body.querySelectorAll('button[data-preview-key]').forEach((btn) => {
        btn.addEventListener('click', () => previewOfficialSeal(btn.getAttribute('data-preview-key')));
      });
      syncReadStatus();
      if(telegramState==='idle')void loadSignatureTelegramStatusMap();
    }

    async function deleteOfficialSeal(groupKey, button) {
      const group = officialSignGroups[groupKey], owner = currentUser, coop = currentCoopId;
      const stillCurrent = () => owner === currentUser && coop === currentCoopId && officialSignGroups[groupKey] === group && isVisible();
      const key = JSON.stringify([String(owner?.id || ''), coop, groupKey]);
      if (!group?.seal_url || !stillCurrent() || sealUploads.has(key)) return;
      const ticket = {};
      sealUploads.set(key,ticket);
      button.disabled = true;
      let refresh = false;
      try {
        if (!await window.CoopDialog.confirm(`${group.display_name || '선택한 임원'}의 등록 서명을 삭제할까요?`) || !stillCurrent()) return;
        // Unlink only the exact active records being reviewed; retain files older documents may reference.
        const ids = group.sealRows.filter(([,path]) => path === group.seal_url).map(([id]) => id);
        const {data,error} = await scopeByTenant(_supabase.from('coop_officials')
          .update({seal_url:null}).in('id',ids).eq('seal_url',group.seal_url)
          .or('status.eq.active,status.is.null,status.eq.""').select('id'));
        if (!stillCurrent()) return;
        if (error) throw error;
        refresh = true;
        if (data?.length !== ids.length) {
          showAlert('등록 상태가 바뀌어 현재 목록을 다시 불러옵니다.', 'warning');
          return;
        }
        window.ErpWorkspaceResume.checkpoint(root);
        showAlert('등록된 서명을 삭제했습니다.', 'success');
      } catch (_) {
        if (stillCurrent()) showAlert('등록된 서명을 삭제하지 못했습니다.', 'danger');
      } finally {
        if (sealUploads.get(key) === ticket) sealUploads.delete(key);
        if (button.isConnected) button.disabled = false;
        if (refresh && stillCurrent()) await loadOfficialSignatures();
      }
    }

    async function uploadOfficialSeal(groupKey) {
      if (!isVisible()) return;
      if (window.ExpoRuntimeBridge) return prepareExpoOfficialExample(groupKey);
      const group = officialSignGroups[groupKey];
      if (!group) {
        showAlert('대상 정보를 찾지 못했습니다. 새로고침 후 다시 시도해주세요.', 'warning');
        return;
      }

      const input = document.getElementById(`seal-file-${groupKey}`);
      if (!input || !input.files || input.files.length === 0) {
        showAlert('업로드할 이미지 파일을 먼저 선택해주세요.', 'warning');
        return;
      }

      const file = input.files[0];
      if (!file.type.startsWith('image/')) {
        showAlert('이미지 파일만 업로드할 수 있습니다.', 'warning');
        return;
      }
      const owner = String(currentUser?.id || ''), coop = currentCoopId;
      const key = JSON.stringify([owner, coop, groupKey]);
      if (sealUploads.has(key)) return;
      const ticket = {};
      sealUploads.set(key, ticket);
      const button = document.querySelector(`button[data-upload-key="${groupKey}"]`);
      const wasDisabled = button?.disabled;
      if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
      const sameTarget = () => owner === String(currentUser?.id || '') && coop === currentCoopId &&
        officialSignGroups[groupKey] === group && document.getElementById(`seal-file-${groupKey}`) === input;
      const visible = () => sameTarget() && isVisible();
      let refresh = false;
      try {
      clearAlert();
      let prepared;
      try {
        prepared = await prepareSealUploadFile(file);
      } catch (error) {
        if (visible()) showAlert('이미지를 준비하지 못했습니다. 파일을 확인한 뒤 다시 시도해 주세요.', 'danger');
        return;
      }
      if (!sameTarget()) return;

      const uploadFile = prepared.file;
      const ext = uploadFile.type === 'image/png'
        ? 'png'
        : (uploadFile.name.includes('.') ? uploadFile.name.split('.').pop().toLowerCase() : 'png');
      const memberSafe = String(group.member_id || groupKey).replace(/[^a-zA-Z0-9_-]/g, '_');
      const sealCoop = String(currentCoopId || '').trim();
      if (!sealCoop) { showAlert('조합 정보를 확인한 뒤 다시 시도해주세요.', 'warning'); return; }
      const fileName = `official_seals/${sealCoop}/${memberSafe}/${Date.now()}.${ext}`;

      const { error: uploadError } = await _supabase.storage
        .from('attachments')
        .upload(fileName, uploadFile, { upsert: true, contentType: uploadFile.type || 'image/png' });
      if (uploadError) {
        if (visible()) showAlert('업로드 실패: ' + uploadError.message, 'danger');
        return;
      }
      if (!sameTarget()) return;

      let updateError = null;
      if (group.member_id) {
        ({ error: updateError } = await scopeByTenant(_supabase
          .from('coop_officials')
          .update({ seal_url: fileName })
          .eq('member_id', group.member_id)));
      } else if (Array.isArray(group.officialIds) && group.officialIds.length > 0) {
        ({ error: updateError } = await scopeByTenant(_supabase
          .from('coop_officials')
          .update({ seal_url: fileName })
          .in('id', group.officialIds)));
      } else {
        updateError = { message: 'missing official ids' };
      }

      if (updateError) {
        if (visible()) showAlert('저장 실패: ' + updateError.message, 'danger');
        return;
      }
      if (!sameTarget()) return;
      group.seal_url = fileName;
      if (input.files?.[0] === file) input.value = '';
      refresh = true;
      window.ErpWorkspaceResume.checkpoint(root);

      if (!visible()) return;
      if (input.files?.length) {
        showAlert('서명 이미지가 등록되었습니다. 새로 선택한 이미지는 아직 등록하지 않았습니다.', 'info');
      } else if (prepared.smallWarning) {
        showAlert('서명 이미지가 등록되었습니다. 다만 현재 파일 해상도가 낮아 문서에서 흐릿하게 보일 수 있습니다.', 'warning');
      } else if (prepared.resized) {
        showAlert('서명 이미지가 등록되었습니다. 큰 이미지는 업로드 전에 자동으로 축소했습니다.', 'success');
      } else {
        showAlert('서명 이미지가 등록되었습니다.', 'success');
      }
      } catch (_) {
        if (visible()) showAlert('등록 결과를 확인하지 못했습니다. 현재 목록을 다시 확인해 주세요.', 'warning');
      } finally {
        if (sealUploads.get(key) === ticket) sealUploads.delete(key);
        if (button?.isConnected && sameTarget()) { button.disabled = wasDisabled; button.removeAttribute('aria-busy'); }
        if (refresh && visible()) await loadOfficialSignatures();
      }
    }

    function isCurrentSealPreview(view) {
      return sealPreview===view && sealPreviewModal?.open && view.owner===currentUser && view.coop===currentCoopId &&
        officialSignGroups[view.key]===view.group && view.group.seal_url===view.path && isVisible() && !document.hidden;
    }

    function dismissSealPreview(close=true) {
      const view=sealPreview;
      sealPreview=null;
      view?.request?.abort();
      if(view){
        const box=document.getElementById('sealPreviewBody');
        box.replaceChildren();
        box.removeAttribute('aria-busy');
        document.getElementById('sealPreviewTitle').textContent='서명 이미지 미리보기';
        document.getElementById('sealPreviewMeta').textContent='';
      }
      if(close && sealPreviewModal?.open)sealPreviewModal.close();
    }

    function previewStatus(box, text, loading=false, retry=null) {
      box.setAttribute('aria-busy',String(loading));
      const status=document.createElement('div');
      status.className='text-center d-flex flex-column align-items-center gap-2';
      const caption=document.createElement('p');
      caption.className='m-0';caption.setAttribute('role','status');caption.textContent=text;
      status.append(caption);
      if(retry){
        const button=document.createElement('button');
        button.type='button';button.className='btn btn-outline-primary btn-sm';button.textContent='다시 시도';
        button.onclick=()=>{
          if(document.activeElement===button)sealPreviewModal.querySelector('form[method="dialog"] button')?.focus({preventScroll:true});
          retry();
        };
        status.append(button);
      }
      box.replaceChildren(status);
    }

    function loadSealPreviewImage(url, alt, signal) {
      return new Promise((resolve,reject)=>{
        const image=document.createElement('img');
        image.alt=alt;image.referrerPolicy='no-referrer';
        const finish=ok=>{
          image.onload=image.onerror=null;
          signal.removeEventListener('abort',abort);
          if(ok && image.naturalWidth>0){resolve(image);return;}
          image.removeAttribute('src');
          reject(new Error('SEAL_PREVIEW_IMAGE'));
        };
        const abort=()=>finish(false);
        if(signal.aborted){abort();return;}
        image.onload=()=>finish(true);image.onerror=()=>finish(false);
        signal.addEventListener('abort',abort,{once:true});
        image.src=url;
      });
    }

    async function readSealPreview(view) {
      if(!isCurrentSealPreview(view)||view.request)return;
      const request=new AbortController(), box=document.getElementById('sealPreviewBody');
      view.request=request;
      const current=()=>isCurrentSealPreview(view)&&view.request===request;
      previewStatus(box,'서명 이미지를 불러오는 중입니다.',true);
      let readingImage=false;
      try{
        const image=await window.ERPReadDeadline.run(async signal=>{
          // The bundled SDK does not accept an abort signal for createSignedUrl.
          // After expiry or dismissal its result must never initiate an image request.
          const cacheNonce=window.crypto?.randomUUID?.() ?? (Date.now()+'-'+Math.random().toString(36).slice(2));
          const {data,error}=await _supabase.storage.from('attachments').createSignedUrl(view.path,3600,{cacheNonce});
          if(signal.aborted||!current())throw new DOMException('Preview ended','AbortError');
          const url=!error&&safeUrl(data?.signedUrl);
          if(!url)throw new Error('SEAL_PREVIEW_LINK');
          readingImage=true;
          return loadSealPreviewImage(url,view.group.display_name||'서명 이미지',signal);
        },{timeoutMs:sealPreviewWaitMs,signal:request.signal});
        if(!current())return;
        box.removeAttribute('aria-busy');box.replaceChildren(image);
      }catch(error){
        if(!current())return;
        const message=error?.code==='ERP_READ_TIMEOUT'?'서명 이미지 조회 시간이 초과되었습니다.':
          readingImage?'서명 이미지를 불러오지 못했습니다.':'서명 이미지 링크를 확인하지 못했습니다.';
        previewStatus(box,message,false,()=>void readSealPreview(view));
      }finally{
        if(view.request===request)view.request=null;
      }
    }

    function previewOfficialSeal(groupKey) {
      if(!isVisible()||document.hidden)return;
      const group=officialSignGroups[groupKey];
      if(!group?.seal_url){
        showAlert('미리보기할 서명 이미지가 없습니다.', 'warning');
        return;
      }
      if(sealPreview?.key===groupKey&&isCurrentSealPreview(sealPreview))return;
      dismissSealPreview(false);
      const view={owner:currentUser,coop:currentCoopId,key:groupKey,group,path:group.seal_url,request:null};
      sealPreview=view;
      const titleEl=document.getElementById('sealPreviewTitle'),metaEl=document.getElementById('sealPreviewMeta');
      if (window.ExpoRuntimeBridge && group.seal_url === 'expo-demo-signature-example') {
        titleEl.textContent = `${group.display_name || '임원'} · 체험용 서명`;
        metaEl.textContent = 'DEMO · 박람회 체험용 예시';
        const box = document.getElementById('sealPreviewBody');
        box.textContent = '';
        const sample = document.createElement('div');
        sample.className = 'border border-3 border-primary rounded-4 p-4 text-center text-primary';
        sample.textContent = '🖊️ DEMO · 체험용 서명';
        box.appendChild(sample);
        if (!sealPreviewModal.open) sealPreviewModal.showModal();
        return;
      }
      titleEl.textContent = `${group.display_name || group.member_id || '임원'} 서명 이미지`;
      metaEl.textContent = `${Array.from(group.roles || []).join(', ') || '-'} · ${Array.from(group.categories || []).map(categoryLabel).join('/') || '임원'}`;
      if (!sealPreviewModal.open) sealPreviewModal.showModal();
      void readSealPreview(view);
    }

    async function prepareExpoOfficialExample(groupKey) {
      if (expoExampleBusy || window.ExpoRuntimeBridge?.status().stopped) return;
      const group = officialSignGroups[groupKey];
      if (!group?.member_id || !group.officialIds?.length) return;
      const owner = currentUser, coop = currentCoopId;
      const ids = group.officialIds.map(String).sort();
      const current = () => owner === currentUser && coop === currentCoopId && officialSignGroups[groupKey] === group && !window.ExpoRuntimeBridge?.status().stopped;
      const pending = expoExamplePending.get(groupKey);
      if (!pending && !(await window.CoopDialog.confirm(`${group.display_name || '선택한 임원'}의 체험용 예시 서명을 사용할까요?`))) return;
      if (!current()) return;
      expoExampleBusy = true;
      const buttons = Array.from(document.querySelectorAll('#officialSignBody [data-upload-key]'));
      buttons.forEach(b => { b.disabled = true; });
      try {
        if (pending) {
          const {data,error} = await scopeByTenant(_supabase.from('coop_officials').select('id,member_id,seal_url,status').in('id',pending.ids));
          if (error) throw error;
          if (!current()) return;
          if (!Array.isArray(data) || data.length !== pending.ids.length || data.some(r => r.member_id !== pending.member || r.seal_url !== 'expo-demo-signature-example')) {
            showAlert('저장 결과를 아직 확인하지 못했어요. 현재 목록을 다시 확인해 주세요.', 'warning');
            return;
          }
        } else {
          expoExamplePending.set(groupKey,{ids,member:group.member_id});
          const {data,error} = await _supabase.rpc('erp_demo_prepare_official_example',{p_member_id:group.member_id,p_official_ids:group.officialIds});
          if (error) throw error;
          if (!current()) return;
          if (!data?.ok || data.simulation !== true || JSON.stringify((data.official_ids || []).map(String).sort()) !== JSON.stringify(ids)) throw new Error('DEMO_RESULT_UNCONFIRMED');
        }
        expoExamplePending.delete(groupKey);
        group.seal_url = 'expo-demo-signature-example';
        showAlert('체험용 예시 서명을 준비했어요.', 'success');
      } catch (error) {
        const rejected = ['PT409','PT403','42501','22023'].includes(String(error?.code || ''));
        if (rejected && !pending) expoExamplePending.delete(groupKey);
        if (current()) showAlert(rejected ? '대상이나 사용 권한이 바뀌었어요. 현재 목록을 다시 확인해 주세요.' : '저장 결과를 확인하지 못했어요. ‘저장 결과 확인’으로 다시 조회해 주세요.', 'warning');
      } finally {
        expoExampleBusy = false;
        if (current()) {
          buttons.forEach(b => { b.disabled = false; });
          await loadOfficialSignatures();
        }
      }
    }

    function mount() {
      root.append(document.getElementById('signaturePreparationTemplate').content.cloneNode(true));
      sealPreviewModal = document.getElementById('sealPreviewModal');
      sealPreviewModal.addEventListener('close', () => { if(!sealPreviewModal.open)dismissSealPreview(false); });
      document.addEventListener('visibilitychange', () => { if(document.hidden&&sealPreview?.request)dismissSealPreview(); });
      document.getElementById('signatureFilter').addEventListener('change', event => setSignatureFilter(event.target.value));
      root.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button || !isVisible()) return;
        if (button.hasAttribute('data-signature-copy')) copySignatureLoginLink();
        if (button.hasAttribute('data-signature-refresh')) {
          if(signatureRosterState==='ready')void loadSignatureTelegramStatusMap();
          else void loadOfficialSignatures();
        }
        if (button.dataset.signatureFilter) setSignatureFilter(button.dataset.signatureFilter);
        if (button.dataset.deleteKey) deleteOfficialSeal(button.dataset.deleteKey,button);
      });
    }
    function suspend() {
      dismissSealPreview();
      ++signatureListSequence;
      const haltedTelegram=!!telegramRead;
      signatureListRequest?.controller.abort();telegramRead?.abort();telegramRead=null;
      signatureListRequest = null;
      if(haltedTelegram){telegramState='error';syncTelegramCells();}
      document.getElementById('officialSignBody')?.removeAttribute('aria-busy');
    }
    function clear() {
      suspend();
      currentUser = null;
      currentCoopId = '';
      officialSignGroups = {};
      signatureTelegramStatusMap = {};
      signatureRosterState='idle';telegramState='idle';
      expoExamplePending.clear();
      currentSignatureFilter = 'all';
      clearAlert();
      updateSignatureSummary({});
      syncReadStatus();
      document.getElementById('officialSignBody').replaceChildren();
      document.getElementById('sealPreviewBody').replaceChildren();
      document.getElementById('signatureFilter').value = 'all';
    }
    function activate(user,coop,allowHidden) {
      if (!sealPreviewModal) mount();
      if (currentUser && (currentUser.id !== user.id || currentCoopId !== coop)) clear();
      if (!currentUser) currentUser = user;
      currentCoopId = coop;
      return loadOfficialSignatures(allowHidden);
    }
    return {activate,suspend,clear,hasPendingSignatureUpload};
  };
})();
