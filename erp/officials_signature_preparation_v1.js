/* Signature preparation. Mounted only on the authorized officials tab. */
(() => {
  'use strict';
  window.OfficialSignaturePreparation = function create(_supabase, root) {
    let currentCoopId = '', currentUser = null;
    let officialSignGroups = {}, signatureTelegramStatusMap = {};
    let sealPreviewModal;
    let currentSignatureFilter = 'all', signatureListRequest = null, signatureListSequence = 0;
    let signatureRosterState='idle', telegramState='idle', telegramRead=null;
    const sealWork=new Map(),sentSealFiles=new Map(),sealMessages=new Map();
    let sealEpoch=0;
    const sealWriteWaitMs=10000,sealReceiptPrefix='erp:official-seal-write:v1:';
    const sealUuid=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
    const sealTypes=Object.freeze({png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',
      avif:'image/avif',heic:'image/heic',heif:'image/heif'});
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
      const owner=currentUser,coop=currentCoopId,request=new AbortController();
      telegramRead=request;telegramState='loading';signatureTelegramStatusMap={};syncTelegramCells();
      const current=()=>telegramRead===request&&owner===currentUser&&coop===currentCoopId&&isVisible();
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

    async function loadOfficialSignatures(allowHidden=false, fresh=false) {
      if (root.hidden || !currentUser || !currentCoopId || (!allowHidden && !isVisible())) return;
      const body = document.getElementById('officialSignBody');
      if (!body) return;
      if(signatureListRequest&&!fresh)return signatureListRequest.promise;
      signatureListRequest?.controller.abort();
      const owner = currentUser, coopId = currentCoopId, sequence = ++signatureListSequence;
      const isCurrent = () => owner === currentUser && coopId === currentCoopId && sequence === signatureListSequence && !root.hidden && (allowHidden || isVisible());
      signatureRosterState='loading';
      body.setAttribute('aria-busy','true');syncReadStatus();paintSealRecovery();
      const request={controller:new AbortController()};
      signatureListRequest=request;
      request.promise = loadSignatureRows(body, isCurrent,request.controller.signal).catch(error => {
        if (isCurrent()) {
          signatureRosterState=error?.code==='ERP_READ_TIMEOUT'?'delayed':'error';
          dismissSealPreview();applySignatureFilter();updateSignatureSummary({});syncReadStatus();paintSealRecovery();
        }
      }).finally(() => {
        if(signatureListRequest===request){signatureListRequest=null;body.removeAttribute('aria-busy');}
      });
      return request.promise;
    }

    function hasPendingSignatureUpload() {
      return expoExampleBusy || sealWork.size > 0 || Array.from(document.querySelectorAll('#officialSignBody input[type="file"]')).some(input => input.files?.length > 0);
    }

    function applySignatureFilter() {
      const visible = new Set(getFilteredSignatureGroupEntries(officialSignGroups).map(group => group.key));
      document.querySelectorAll('#officialSignBody tr[data-signature-key]').forEach(row => {
        row.hidden = ['error','delayed'].includes(signatureRosterState) || !visible.has(row.dataset.signatureKey);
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
      if(!isCurrent())return;
      signatureRosterState='ready';
      const needsTelegram=filtered.some(row=>row.member_id&&!String(row.member_id).startsWith('external:'));
      if(!needsTelegram){telegramRead?.abort();telegramRead=null;telegramState='ready';signatureTelegramStatusMap={};}
      else if(!Object.values(officialSignGroups).some(group=>group.member_id&&!group.is_external))telegramState='idle';
      if (filtered.length === 0) {
        dismissSealPreview();
        body.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">등록된 활성 임원 정보가 없습니다.</td></tr>';
        officialSignGroups = {};
        signatureTelegramStatusMap = {};
        updateSignatureSummary({});
        syncReadStatus();
        paintSealRecovery();
        return;
      }

      const groups = {};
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
      for (const [key,group] of Object.entries(groups)) {
        const previous=officialSignGroups[key];
        if(previous&&previous.member_id===group.member_id&&
           JSON.stringify(previous.officialIds)===JSON.stringify(group.officialIds)&&
           JSON.stringify(previous.sealRows)===JSON.stringify(group.sealRows)){
          Object.assign(previous,group);groups[key]=previous;
        }
      }
      if(sealPreview&&groups[sealPreview.key]!==sealPreview.group)dismissSealPreview();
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

      const rendered = document.createElement('tbody');
      rendered.innerHTML = filteredEntries.map((group) => {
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
      updateSignatureRows(body,rendered);
      applySignatureFilter();
      syncReadStatus();
      paintSealRecovery();
      if(telegramState==='idle')void loadSignatureTelegramStatusMap();
    }

    function updateSignatureRows(body,rendered){
      const existing=new Map(Array.from(body.children,row=>[row.dataset.signatureKey||row.id,row]));
      let cursor=body.firstElementChild;
      const focused=document.activeElement;
      for(const next of Array.from(rendered.children)){
        const key=next.dataset.signatureKey||next.id,old=existing.get(key);
        let row=next;
        if(old){
          existing.delete(key);row=old;
          if(next.dataset.signatureKey){
            // Keep the native file input and surrounding positions. The rest of
            // the row, including the preview and delete controls, follows the read.
            for(const i of [0,1,2,3,4]){
              if(old.cells[i].innerHTML!==next.cells[i].innerHTML)old.cells[i].replaceChildren(...next.cells[i].childNodes);
            }
            const actions=old.cells[6],buttons=next.cells[6];
            const upload=actions.querySelector('[data-upload-key]'),replacement=buttons.querySelector('[data-upload-key]');
            if(upload.textContent!==replacement.textContent)upload.textContent=replacement.textContent;
            const remove=actions.querySelector('[data-delete-key]'),wanted=buttons.querySelector('[data-delete-key]');
            if(!remove&&wanted)actions.append(' ',wanted);
            else if(remove&&!wanted)remove.remove();
          }
        }
        if(row!==cursor)body.insertBefore(row,cursor);
        cursor=row.nextElementSibling;
      }
      for(const row of existing.values())row.remove();
      if(focused?.isConnected&&body.contains(focused)&&focused!==document.activeElement&&!focused.closest('[hidden]')){
        focused.focus({preventScroll:true});
      }
    }

    const sealBase=()=>sealReceiptPrefix+currentUser?.id+':'+currentCoopId+':';
    const sealDir=(member,key)=>String(member||key).replace(/[^a-zA-Z0-9_-]/g,'_');
    const sealPath=(job,coop)=>['official_seals',coop,sealDir(job.member,job.key),job.id+'.'+job.ext].join('/');
    const sealId=id=>/^[1-9]\d{0,15}$/.test(String(id))&&Number.isSafeInteger(Number(id));
    const sealValue=row=>row.seal_url??null;
    const sealStatus=row=>row.status??null;
    const sealMember=row=>row.member_id??null;
    const sealLive=op=>isVisible()&&op.epoch===sealEpoch&&op.owner===currentUser?.id&&op.coop===currentCoopId;
    const boundedSeal=(op,work)=>window.ERPReadDeadline.run(work,{timeoutMs:sealWriteWaitMs,signal:op.control.signal});
    const sealUnknown=()=>new Error('SEAL_RESULT_UNKNOWN');
    const knownUploadRejection=e=>/^(?:FILE_[A-Z_]+|IMAGE_REQUIRED|UPLOAD_LIMIT|AUTH_REQUIRED|UPLOAD_BUCKET|UPLOAD_PATH)$/.test(e?.code||'');
    const sealUnlink=job=>job.phase==='delete';

    function getSealReceipt(name,key) {
      const raw=localStorage.getItem(name);
      if(raw===null)return null;
      const job=JSON.parse(raw);
      if(!job||!sealUuid.test(job.id)||job.key!==key||
         (job.member!==null&&(typeof job.member!=='string'||job.member.length>160))||
         !Array.isArray(job.before)||!job.before.length||job.before.length>100||
         job.before.some(row=>!Array.isArray(row)||!sealId(row[0])||!/^[0-9a-f]{64}$/.test(row[1]))||
         new Set(job.before.map(row=>String(row[0]))).size!==job.before.length||
         !['upload','stored','link','delete'].includes(job.phase)||
         (job.mutation!=null&&!sealUuid.test(job.mutation))||
         (job.resume!=null&&typeof job.resume!=='boolean')||
         (!sealUnlink(job)&&(!Object.hasOwn(sealTypes,job.ext)||!Number.isSafeInteger(job.bytes)||job.bytes<1||job.bytes>25*1024*1024)))
        throw sealUnknown();
      return job;
    }

    function saveSealReceipt(op,expected,job) {
      if(!sealLive(op))throw sealUnknown();
      const old=getSealReceipt(op.name,op.key);
      if((old?.id??null)!==(expected?.id??null)||(old?.phase??null)!==(expected?.phase??null)||
         (old?.mutation??null)!==(expected?.mutation??null)||!!old?.resume!==!!expected?.resume)throw sealUnknown();
      const raw=job?JSON.stringify(job):null;
      if(raw===null)localStorage.removeItem(op.name);else localStorage.setItem(op.name,raw);
      if(localStorage.getItem(op.name)!==raw)throw sealUnknown();
    }

    function paintSealRecovery() {
      const area=root.querySelector('[data-seal-write-recovery]');
      if(!area||!isVisible()||window.ExpoRuntimeBridge)return;
      const base=sealBase(), receipts=new Map();
      let unreadable=false;
      try{
        for(let i=0;i<localStorage.length;i++){
          const name=localStorage.key(i);
          if(name?.startsWith(base)){
            const key=name.slice(base.length),job=getSealReceipt(name,key);
            if(job)receipts.set(key,job);
          }
        }
      }catch(_){unreadable=true;}
      const existing=new Map(Array.from(area.querySelectorAll('[data-seal-recovery-row]'),line=>[line.dataset.sealRecoveryRow,line]));
      const unavailable=area.querySelector('[data-seal-receipt-error]');
      if(unreadable){
        if(!unavailable){
          const p=document.createElement('p');p.className='small mb-0';p.dataset.sealReceiptError='';
          p.textContent='이 브라우저에서 요청 기록을 확인하지 못했습니다.';area.prepend(p);
        }
      }else unavailable?.remove();
      for(const [key,job] of receipts){
        const name=base+key;
        let line=existing.get(key);
        if(!line){
          line=document.createElement('div');
          line.dataset.sealRecoveryRow=key;
          line.className='d-flex flex-wrap align-items-center justify-content-between gap-2 py-1';
          const caption=document.createElement('span'),action=document.createElement('button');
          caption.setAttribute('role','status');
          action.type='button';action.className='btn btn-outline-primary btn-sm';
          action.dataset.sealRecoveryKey=key;
          line.append(caption,action);area.append(line);
        }
        const [label,button]=line.children;
        const text=sealMessages.get(name)||(job.phase==='upload'?'파일 저장 결과를 확인해 주세요.':
          job.phase==='stored'?'저장된 파일을 이어서 연결할 수 있습니다.':job.resume?'이전 요청과 같은 서명 삭제를 이어서 진행할 수 있습니다.':sealUnlink(job)?'삭제 결과를 확인해 주세요.':'서명 연결 결과를 확인해 주세요.');
        const caption=(officialSignGroups[key]?.display_name||'이전 요청')+' · '+text;
        if(label.textContent!==caption)label.textContent=caption;
        button.textContent=job.phase==='stored'?'저장된 파일 연결':job.resume?'이전 삭제 이어서 진행':'결과 다시 확인';
        button.disabled=sealWork.has(name);
        button.onclick=()=>void runSealWork(key,op=>reconcileSeal(op,job.id));
        existing.delete(key);
      }
      for(const line of existing.values())line.remove();
      area.hidden=!receipts.size&&!unreadable;
      for(const b of root.querySelectorAll('[data-upload-key],[data-delete-key]')){
        const key=b.dataset.uploadKey||b.dataset.deleteKey,busy=sealWork.has(base+key);
        b.disabled=busy||receipts.has(key)||unreadable||signatureRosterState!=='ready';
        if(busy)b.setAttribute('aria-busy','true');else b.removeAttribute('aria-busy');
      }
    }

    async function runSealWork(key,work) {
      if(!isVisible()||!sealUuid.test(currentUser?.id)||!sealUuid.test(currentCoopId)||!/^[mo]_[a-zA-Z0-9_-]{1,256}$/.test(key))return;
      const name=sealBase()+key;
      if(sealWork.has(name))return;
      const op={owner:currentUser.id,coop:currentCoopId,epoch:sealEpoch,key,name,control:new AbortController(),refresh:false};
      sealWork.set(name,op);paintSealRecovery();
      const perform=async lock=>{if(lock&&sealLive(op))await work(op);};
      try{
        if(navigator.locks?.request)await navigator.locks.request(name,{ifAvailable:true},perform);
        else await perform(true);
      }catch(_){
        if(sealLive(op))showAlert('서명 처리 결과를 확인하지 못했습니다. 다시 확인해 주세요.','warning');
      }finally{
        if(sealWork.get(name)===op)sealWork.delete(name);
        if(sealLive(op)){
          paintSealRecovery();
          if(op.refresh)void loadOfficialSignatures(false,true);
        }
      }
    }

    function sealMessage(op,text){
      if(sealLive(op)){sealMessages.set(op.name,text);paintSealRecovery();}
    }

    async function readSealRows(op,{member,ids}){
      let query=_supabase.from('coop_officials').select('id,member_id,seal_url,status').eq('coop_id',op.coop);
      query=ids?query.in('id',ids):query.eq('member_id',member).limit(101);
      const {data,error}=await boundedSeal(op,signal=>window.ERPReadDeadline.query(query,signal));
      if(!sealLive(op)||error||!Array.isArray(data)||data.length>100||data.some(row=>!sealId(row.id)))throw sealUnknown();
      return data;
    }

    async function sealFingerprint(row){
      // Keep preconditions across reloads without storing legacy paths or signed URLs.
      const bytes=new TextEncoder().encode(JSON.stringify([sealValue(row),sealStatus(row)]));
      return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
    }

    function endSealReceipt(op,job){
      saveSealReceipt(op,job,null);
      sealMessages.delete(op.name);
      const sent=sentSealFiles.get(job.id);sentSealFiles.delete(job.id);
      return sent;
    }

    function completeSeal(op,job){
      const sent=endSealReceipt(op,job);
      if(sent?.input&&sent.input.files?.[0]===sent.file)sent.input.value='';
      op.refresh=true;
      window.ErpWorkspaceResume?.checkpoint?.(root);
      if(sealUnlink(job))showAlert('등록된 서명을 삭제했습니다.','success');
      else if(sent?.input?.files?.length)showAlert('서명 이미지가 등록되었습니다. 새로 선택한 이미지는 아직 등록하지 않았습니다.','info');
      else if(sent?.smallWarning)showAlert('서명 이미지가 등록되었습니다. 다만 현재 파일 해상도가 낮아 문서에서 흐릿하게 보일 수 있습니다.','warning');
      else if(sent?.resized)showAlert('서명 이미지가 등록되었습니다. 큰 이미지는 업로드 전에 자동으로 축소했습니다.','success');
      else showAlert('서명 이미지가 등록되었습니다.','success');
    }

    function sealAttempt(op,job,mode){
      const req=_supabase.rpc('erp_official_seal_attempt',{
        p_mode:mode,p_coop:op.coop,p_actor:op.owner,p_request:job.mutation||job.id,
        p_key:job.key,p_member:job.member,p_before:job.before,p_path:sealUnlink(job)?null:sealPath(job,op.coop)
      });
      return typeof req?.retry==='function'?req.retry(false):req;
    }

    function resolveSealOutcome(op,job,outcome){
      if(!sealLive(op))return true;
      if(outcome==='applied'){completeSeal(op,job);return true;}
      if(outcome==='changed'){
        endSealReceipt(op,job);op.refresh=true;
        showAlert('대상 상태가 바뀌었습니다. 최신 서명 상태를 확인해 주세요.','warning');return true;
      }
      if(outcome==='not_applied'||outcome==='resume_same'){
        if(outcome==='not_applied'&&sealUnlink(job)){
          endSealReceipt(op,job);op.refresh=true;
          showAlert('이전 삭제가 반영되지 않았습니다. 서명을 확인한 뒤 다시 삭제할 수 있습니다.','info');
        }else{
          saveSealReceipt(op,job,{...job,phase:sealUnlink(job)?'delete':'stored',mutation:null,resume:sealUnlink(job)});
          sealMessage(op,sealUnlink(job)?'이전과 같은 대상으로만 삭제를 이어갈 수 있습니다.':
            '서명 연결이 반영되지 않았습니다. 저장된 파일을 다시 올리지 않고 연결할 수 있습니다.');
        }
        return true;
      }
      return false;
    }

    async function sendSealUpdate(op,job){
      if(!sealLive(op))return;
      const unlink=sealUnlink(job),started={...job,phase:unlink?'delete':'link',mutation:crypto.randomUUID(),resume:false};
      let reply;
      try{reply=await boundedSeal(op,()=>{
        saveSealReceipt(op,unlink&&!job.resume?null:job,started);
        sealMessage(op,unlink?'서명 삭제를 처리하고 있습니다.':'저장된 파일을 연결하고 있습니다.');
        return sealAttempt(op,started,'apply');
      });}catch(_){/* outcome may have reached the server */}
      if(!sealLive(op))return;
      const current=getSealReceipt(op.name,op.key);
      if(current?.mutation!==started.mutation)throw sealUnknown();
      if(!reply?.error&&resolveSealOutcome(op,started,reply?.data?.outcome))return;
      await reconcileSeal(op,started.id);
    }

    async function reconcileSeal(op,id,{acknowledged=false}={}){
      if(!sealLive(op))return;
      let job=getSealReceipt(op.name,op.key);
      if(!job||job.id!==id)return;
      sealMessage(op,'이전 요청의 결과를 확인하고 있습니다.');
      try{
        if(job.phase==='upload'||job.phase==='stored'){
          if(!acknowledged){
            const {data,error}=await boundedSeal(op,()=>_supabase.rpc('erp_resolve_official_upload_attempt',{
              p_coop:op.coop,p_actor:op.owner,p_bucket:'attachments',p_path:sealPath(job,op.coop),
              p_bytes:job.bytes,p_mime:sealTypes[job.ext],p_revision:null
            }));
            if(!sealLive(op))return;
            if(!error&&data?.outcome==='not_applied'){
              endSealReceipt(op,job);
              showAlert('파일이 저장되지 않았습니다. 이미지를 확인한 뒤 다시 올릴 수 있습니다.','info');return;
            }
            if(error||data?.outcome!=='stored'){
              sealMessage(op,'파일 저장을 확인하지 못했습니다. 다시 올리지 않고 결과만 확인합니다.');return;
            }
          }
          if(job.phase==='upload'){
            const stored={...job,phase:'stored'};
            saveSealReceipt(op,job,stored);job=stored;
          }
          await sendSealUpdate(op,job);return;
        }
        if(sealUnlink(job)&&job.resume){await sendSealUpdate(op,job);return;}
        const {data,error}=await boundedSeal(op,()=>sealAttempt(op,job,job.mutation?'check':'legacy'));
        if(!sealLive(op))return;
        if(!error&&resolveSealOutcome(op,job,data?.outcome))return;
        sealMessage(op,'아직 반영 여부를 확인하지 못했습니다. 다시 보내지 않고 결과만 확인합니다.');
      }catch(_){
        if(sealLive(op))sealMessage(op,'결과 조회를 마치지 못했습니다. 다시 확인해 주세요.');
      }
    }

    async function beginSealWrite(op,group,file,input){
      const prior=getSealReceipt(op.name,op.key);
      if(prior){await reconcileSeal(op,prior.id);return;}
      const unlink=!file;
      const visibleIds=(unlink?group.sealRows.filter(([,path])=>path===group.seal_url).map(([id])=>id):group.officialIds).map(String);
      if(!visibleIds.length||visibleIds.some(id=>!sealId(id)))throw sealUnknown();
      const rows=await readSealRows(op,{member:group.member_id,ids:unlink||!group.member_id?visibleIds:null});
      const member=rows.length?sealMember(rows[0]):null;
      const snapshot=new Map(group.sealRows.map(([id,path])=>[String(id),path]));
      if(!visibleIds.every(id=>rows.some(r=>String(r.id)===id&&
          (sealValue(r)||null)===(snapshot.get(id)||null)&&(!sealStatus(r)||sealStatus(r)==='active')))||
         rows.some(r=>sealMember(r)!==member)||(group.member_id&&member!==group.member_id)||
         (!group.member_id&&member!==null&&member!=='')){
        showAlert('대상 상태가 바뀌었습니다. 최신 서명 상태를 확인해 주세요.','warning');op.refresh=true;return;
      }
      const before=await Promise.all(rows.map(async row=>[String(row.id),await sealFingerprint(row)]));
      if(!sealLive(op)||officialSignGroups[op.key]!==group)return;
      const job={id:crypto.randomUUID(),key:op.key,member,before,phase:unlink?'delete':'upload'};
      if(unlink){await sendSealUpdate(op,job);return;}
      let prepared;
      try{prepared=await boundedSeal(op,()=>prepareSealUploadFile(file));}catch(_){
        if(sealLive(op))showAlert('이미지를 준비하지 못했습니다. 파일을 확인한 뒤 다시 시도해 주세요.','danger');return;
      }
      if(!sealLive(op)||officialSignGroups[op.key]!==group)return;
      const uploaded=prepared.file,ext=uploaded.type==='image/png'?'png':uploaded.name.split('.').pop().toLowerCase();
      if(!Object.hasOwn(sealTypes,ext)||!uploaded.size||uploaded.size>25*1024*1024){
        showAlert('지원하는 이미지 형식과 파일 크기를 확인해 주세요.','warning');return;
      }
      job.ext=ext;job.bytes=uploaded.size;
      const path=sealPath(job,op.coop);
      let reply,dispatched=false;
      try{reply=await boundedSeal(op,()=>{
        saveSealReceipt(op,null,job);
        dispatched=true;
        sentSealFiles.set(job.id,{input,file,smallWarning:prepared.smallWarning,resized:prepared.resized});
        sealMessage(op,'서명 이미지 파일을 저장하고 있습니다.');
        return _supabase.storage.from('attachments').upload(path,uploaded,{upsert:false,contentType:sealTypes[ext]});
      });}
      catch(_){/* no second upload on an indeterminate result */}
      if(!sealLive(op))return;
      if(!dispatched)throw sealUnknown();
      if(knownUploadRejection(reply?.error)){
        endSealReceipt(op,job);showAlert('서명 파일이 저장되지 않았습니다. 파일 형식이나 권한을 확인해 주세요.','warning');return;
      }
      await reconcileSeal(op,job.id,{acknowledged:!reply?.error&&reply?.data?.path===path});
    }

    function deleteOfficialSeal(key) {
      const group=officialSignGroups[key];
      if(!group?.seal_url)return;
      return runSealWork(key,async op=>{
        const prior=getSealReceipt(op.name,key);
        if(prior){await reconcileSeal(op,prior.id);return;}
        if(await window.CoopDialog.confirm((group.display_name||'선택한 임원')+'의 등록 서명을 삭제할까요?')&&
           sealLive(op)&&officialSignGroups[key]===group)await beginSealWrite(op,group,null,null);
      });
    }

    function uploadOfficialSeal(key) {
      if(!isVisible()||signatureRosterState!=='ready')return;
      if(window.ExpoRuntimeBridge)return prepareExpoOfficialExample(key);
      const group=officialSignGroups[key],input=document.getElementById('seal-file-'+key),file=input?.files?.[0];
      if(!group||!file){showAlert('업로드할 이미지 파일을 먼저 선택해주세요.','warning');return;}
      if(!file.type.startsWith('image/')){showAlert('이미지 파일만 업로드할 수 있습니다.','warning');return;}
      return runSealWork(key,op=>beginSealWrite(op,group,file,input));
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
      window.addEventListener('storage',event=>{
        if(!isVisible()||!event.key?.startsWith(sealBase()))return;
        paintSealRecovery();
        if(event.oldValue&&event.newValue===null)void loadOfficialSignatures(false,true);
      });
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
        if (button.dataset.previewKey) previewOfficialSeal(button.dataset.previewKey);
        if (button.dataset.uploadKey) uploadOfficialSeal(button.dataset.uploadKey);
        if (button.dataset.deleteKey&&signatureRosterState==='ready') deleteOfficialSeal(button.dataset.deleteKey);
      });
    }
    function suspend() {
      ++sealEpoch;
      for(const work of sealWork.values())work.control.abort();
      sealWork.clear();
      dismissSealPreview();
      ++signatureListSequence;
      signatureListRequest?.controller.abort();telegramRead?.abort();telegramRead=null;
      signatureListRequest = null;
      if(telegramState!=='idle'){
        telegramState='idle';signatureTelegramStatusMap={};syncTelegramCells();
      }
      document.getElementById('officialSignBody')?.removeAttribute('aria-busy');
    }
    function clear() {
      suspend();
      currentUser = null;
      currentCoopId = '';
      sentSealFiles.clear();sealMessages.clear();
      const recovery=root.querySelector('[data-seal-write-recovery]');
      if(recovery){recovery.hidden=true;recovery.replaceChildren();}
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
      paintSealRecovery();
      return loadOfficialSignatures(allowHidden);
    }
    return {activate,suspend,clear,hasPendingSignatureUpload};
  };
})();
