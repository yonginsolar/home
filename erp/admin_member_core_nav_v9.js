/* UI modal revision: 20261013.1 — preserve business versions, authority and drafts. */
// ★ Supabase 설정 (브라우저용 publishable key + RPC/RLS 권한 검사)
const SUPABASE_URL = 'https://ifdqlwxgqgsvnawmhlfc.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h';
const _supabase = supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    global: {
        fetch: window.ErpRuntimeGuard.workspaceFetch,
        headers: {
            'x-erp-host': window.CoopRouteGuard?.getErpRuntimeHost(window.location) || String(window.location.hostname || '').trim().toLowerCase()
        }
    }
});
const _supabaseEdge = supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    global: {
        headers: {
            'x-erp-host': window.CoopRouteGuard?.getErpRuntimeHost(window.location) || String(window.location.hostname || '').trim().toLowerCase()
        }
    },
    auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: 'erp-admin-member-edge-functions'
    }
});
let permissionSet = new Set();
let pendingAdminOtpEmail = '';
let g_adminMemberRuntime = null;
let memberOrgProfileRevision = null;
let memberOrgSettingsOwner = '', memberOrgSettingsBaseline = null, memberOrgSettingsSaving = false;
function memberOrgSettingsSnapshot() {
    return JSON.stringify([...document.querySelectorAll('#memberCertificateSettingsModal input,#memberCertificateSettingsModal select')].map(n=>[n.id,n.type==='file'?[...n.files].map(f=>[f.name,f.size,f.lastModified]):n.value]));
}
function canOpenFullCoopSettings() {
    return !isAdminMemberSiteProfile() && g_adminMemberRuntime?.is_active !== false
      && ((g_adminMemberRuntime?.effective_permissions?.includes('hr.admin') && g_adminMemberRuntime?.modules?.hr !== false)
        || g_adminMemberRuntime?.initial_setup?.active === true);
}
function ensureMemberOrgProfileFields() {
    if (!document.getElementById('member-org-corporate-number')) {
        const business=document.getElementById('member-org-business-number')?.parentElement;
        if (business) {const box=document.createElement('div');box.className='col-12';box.innerHTML='<label class="form-label small fw-bold" for="member-org-corporate-number">법인등록번호</label><input id="member-org-corporate-number" class="form-control" type="text" inputmode="numeric" maxlength="14" autocomplete="off" pattern="[0-9]{6}-?[0-9]{7}" placeholder="000000-0000000">';business.after(box);}
    }
    window.ERPCorporateNumber?.bind(document.getElementById('member-org-corporate-number'));
    window.ERPCoopProfileHistory?.begin(document.getElementById('member-org-address')?.closest('.row'),adminCertificateAuthId&&g_adminMemberRuntime?.coop_id?adminCertificateAuthId+'|'+g_adminMemberRuntime.coop_id:'');
    if (document.getElementById('member-org-contact-name')) return;
    const row = document.getElementById('member-org-address')?.closest('.row');
    if (!row) return;
    const fields = document.createElement('div'); fields.className = 'col-12';
    fields.innerHTML = '<div class="row g-3"><div class="col-md-6"><label class="form-label" for="member-org-contact-name">공식 담당자</label><input id="member-org-contact-name" class="form-control" maxlength="100"></div><div class="col-md-6"><label class="form-label" for="member-org-est-date">설립일</label><input id="member-org-est-date" type="date" class="form-control"></div></div>';
    row.append(fields);
}
const MEMBER_CERTIFICATE_SEAL_PREFIX = 'company-seals';
const MEMBER_ORG_LOGO_PREFIX = 'coop-branding';
let memberCertificateSealStoragePath = '';
let memberCertificateSealPreviewObjectUrl = '';
let memberOrgLogoUrl = '';
let memberOrgOriginalLogoUrl = '';
let memberOrgLogoRevision = 0;
let memberOrgFaviconField = null;
let memberOrgMediaLoading = false;
let memberOrgLogoPreviewObjectUrl = '';
const ADMIN_MEMBER_PAGE_SCOPE = (() => {
  try {
    const params = new URLSearchParams(window.location.search || '');
    const scope = String(params.get('scope') || '').trim();
    return scope === 'member_admin' || scope === 'site_admin' || scope === 'documents_admin' ? scope : '';
  } catch (_) {
    return '';
  }
})();
const ADMIN_MEMBER_TABS = Object.freeze({
    member_admin: ['members', 'referrals', 'badges', 'funds-manage', 'applications', 'deposit', 'notifications'],
    site_admin: ['notices', 'site'],
    documents_admin: ['site']
});
const KST_TZ_ADMIN_MEMBER = 'Asia/Seoul';
const formatAdminMemberKstDate = (value, fallback = '-') => {
    if (!value) return fallback;
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return fallback;
    return new Intl.DateTimeFormat('sv-SE', { timeZone: KST_TZ_ADMIN_MEMBER, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
};
const formatAdminMemberKstDateTime = (value, fallback = '-') => {
    if (!value) return fallback;
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return fallback;
    return new Intl.DateTimeFormat('sv-SE', { timeZone: KST_TZ_ADMIN_MEMBER, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
};
const formatAdminMemberKstDateTimeSeconds = (value, fallback = '-') => {
    if (!value) return fallback;
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return fallback;
    return new Intl.DateTimeFormat('sv-SE', { timeZone: KST_TZ_ADMIN_MEMBER, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(d);
};
const getAdminMemberKstDateString = () => formatAdminMemberKstDate(new Date(), '');

async function getAdminMemberCoopId() {
    if (g_adminMemberRuntime?.coop_id) return g_adminMemberRuntime.coop_id;
    try {
        const { data, error } = await _supabase.rpc('get_my_coop_id');
        if (error) throw error;
        return data || null;
    } catch (e) {
        CoopSafeLog.warn("getAdminMemberCoopId failed:", e);
        return null;
    }
}

function scopeAdminTenant(query) {
    const coopId = g_adminMemberRuntime?.coop_id || null;
    const safeCoopId = String(coopId || '').trim();
    return query.eq('coop_id', safeCoopId || '00000000-0000-0000-0000-000000000000');
}

function isAdminMemberSessionNearExpiry(session, thresholdMs = 2 * 60 * 1000) {
    const expiresAtSec = Number(session?.expires_at || 0);
    if (!Number.isFinite(expiresAtSec) || expiresAtSec <= 0) return true;
    return (expiresAtSec * 1000) <= (Date.now() + thresholdMs);
} // End of isAdminMemberSessionNearExpiry

async function getAdminMemberFunctionAccessToken(forceRefresh = false) {
    const { data: sessionData } = await _supabase.auth.getSession().catch(() => ({ data: null }));
    let session = sessionData?.session || null;
    let accessToken = session?.access_token || '';
    const needsRefresh = !!forceRefresh || !accessToken || isAdminMemberSessionNearExpiry(session);

    if (needsRefresh) {
        const { data: refreshedData, error: refreshError } = await _supabase.auth.refreshSession().catch(() => ({ data: null, error: null }));
        if (refreshError || !refreshedData?.session?.access_token) return '';
        session = refreshedData.session;
        accessToken = session.access_token || '';
    }

    return accessToken || '';
} // End of getAdminMemberFunctionAccessToken

function normalizeAdminMemberEdgeInvokeError(error) {
    if (!error) return 'unknown error';
    const status = Number(error?.context?.status || error?.status || error?.response?.status || 0);
    const message = String(error?.message || error?.name || error?.error || '').trim();
    let detailText = '';
    const context = error?.context;
    if (context && typeof context.text === 'function') {
        detailText = '[response body omitted]';
    } else if (context && typeof context === 'object') {
        try {
            detailText = JSON.stringify(context);
        } catch (_) { /* noop */ }
    }
    return [
        status ? `status=${status}` : '',
        message || '',
        detailText || ''
    ].filter(Boolean).join(' | ') || 'unknown error';
} // End of normalizeAdminMemberEdgeInvokeError

async function getAdminMemberEdgeErrorMessage(error) {
    if (!error) return '알 수 없는 오류';
    const normalized = normalizeAdminMemberEdgeInvokeError(error);
    const context = error?.context;
    let detail = '';
    if (context && typeof context.clone === 'function') {
        try {
            const responseText = await context.clone().text();
            if (responseText) {
                try {
                    const parsed = JSON.parse(responseText);
                    detail = String(parsed?.detail || parsed?.error || parsed?.message || '').trim();
                } catch (_) {
                    detail = String(responseText || '').trim();
                }
            }
        } catch (_) { /* noop */ }
    }
    if (/AUTH_SESSION_MISSING|AUTH_REFRESH_FAILED/.test(normalized)) {
        return '로그인 세션을 확인하지 못했습니다. 다시 로그인한 뒤 실행해주세요.';
    }
    return [detail, normalized].filter(Boolean).join(' | ') || '알 수 없는 오류';
} // End of getAdminMemberEdgeErrorMessage

async function invokeAdminMemberEdgeFunction(functionName, body, options = {}) {
    const safeFunctionName = String(functionName || '').trim();
    if (!safeFunctionName) {
        return { data: null, error: new Error('FUNCTION_NAME_REQUIRED') };
    }

    const ensureSession = async (forceRefresh = false) => {
        const token = await getAdminMemberFunctionAccessToken(forceRefresh);
        if (!token) return { ok: false, error: new Error(forceRefresh ? 'AUTH_REFRESH_FAILED' : 'AUTH_SESSION_MISSING') };
        return { ok: true, token };
    };

    const firstSession = await ensureSession(false);
    if (!firstSession.ok) {
        return { data: null, error: firstSession.error };
    }

    const buildInvokeOptions = (token) => ({
        body,
        headers: {
            Authorization: `Bearer ${token}`
        }
    });

    let { data, error } = await _supabaseEdge.functions.invoke(
        safeFunctionName,
        buildInvokeOptions(firstSession.token)
    );
    if (!error) return { data, error: null };

    const normalizedText = normalizeAdminMemberEdgeInvokeError(error);
    const shouldRetryAuth = options?.retryAuth !== false
        && (/status=401/.test(normalizedText) || /auth|jwt|unauthorized/i.test(normalizedText));
    if (!shouldRetryAuth) return { data, error };

    const refreshedSession = await ensureSession(true);
    if (!refreshedSession.ok) {
        return { data: null, error: refreshedSession.error };
    }

    const retryResult = await _supabaseEdge.functions.invoke(
        safeFunctionName,
        buildInvokeOptions(refreshedSession.token)
    );
    return { data: retryResult.data, error: retryResult.error || null };
} // End of invokeAdminMemberEdgeFunction

async function withAdminTenantPayload(payload) {
    const coopId = await getAdminMemberCoopId();
    if (!coopId || Object.prototype.hasOwnProperty.call(payload, 'coop_id')) return payload;
    return { ...payload, coop_id: coopId };
}

function revokeMemberCertificateSealPreview() {
    if (!memberCertificateSealPreviewObjectUrl) return;
    try { URL.revokeObjectURL(memberCertificateSealPreviewObjectUrl); } catch (_) {}
    memberCertificateSealPreviewObjectUrl = '';
} // End of revokeMemberCertificateSealPreview

function renderMemberCertificateSealPreview(url, statusText) {
    const wrap = document.getElementById('member-certificate-seal-preview-wrap');
    const image = document.getElementById('member-certificate-seal-preview');
    const status = document.getElementById('member-certificate-seal-status');
    const empty = document.getElementById('member-certificate-seal-empty');
    const safeUrl = String(url || '').trim();
    if (!wrap || !image || !status || !empty) return;
    if (safeUrl) {
        image.src = safeUrl;
        status.textContent = statusText || '현재 등록된 조합 직인';
        wrap.classList.remove('hidden');
        empty.classList.add('hidden');
    } else {
        image.removeAttribute('src');
        status.textContent = '';
        wrap.classList.add('hidden');
        empty.classList.remove('hidden');
    }
} // End of renderMemberCertificateSealPreview

function getMemberCertificateSealFile() {
    return document.getElementById('member-certificate-seal-file')?.files?.[0] || null;
} // End of getMemberCertificateSealFile

function validateMemberCertificateSealFile(file) {
    if (!file) return;
    const allowedTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
    if (!allowedTypes.has(String(file.type || '').toLowerCase())) {
        throw new Error('직인은 PNG, JPG 또는 WebP 이미지로 올려주세요.');
    }
    if (Number(file.size || 0) > 5 * 1024 * 1024) {
        throw new Error('직인 이미지는 5MB 이하로 올려주세요.');
    }
} // End of validateMemberCertificateSealFile

async function convertMemberCertificateSealToPng(file) {
    if (!file || String(file.type || '').toLowerCase() === 'image/png') return file;
    const objectUrl = URL.createObjectURL(file);
    try {
        const image = await new Promise((resolve, reject) => {
            const element = new Image();
            element.onload = () => resolve(element);
            element.onerror = () => reject(new Error('직인 이미지를 읽을 수 없습니다.'));
            element.src = objectUrl;
        });
        const maxSide = 1600;
        const ratio = Math.min(1, maxSide / Math.max(image.naturalWidth || 1, image.naturalHeight || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round((image.naturalWidth || 1) * ratio));
        canvas.height = Math.max(1, Math.round((image.naturalHeight || 1) * ratio));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('직인 이미지 변환을 준비할 수 없습니다.');
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise((resolve, reject) => {
            canvas.toBlob((value) => value ? resolve(value) : reject(new Error('직인 이미지를 변환하지 못했습니다.')), 'image/png');
        });
        return new File([blob], 'company_seal.png', { type: 'image/png' });
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
} // End of convertMemberCertificateSealToPng

function previewMemberCertificateSeal() {
    const fileInput = document.getElementById('member-certificate-seal-file');
    const file = getMemberCertificateSealFile();
    if (!file) {
        renderMemberCertificateSealPreview('', '');
        return;
    }
    try {
        validateMemberCertificateSealFile(file);
        revokeMemberCertificateSealPreview();
        memberCertificateSealPreviewObjectUrl = URL.createObjectURL(file);
        renderMemberCertificateSealPreview(memberCertificateSealPreviewObjectUrl, `선택한 파일: ${file.name}`);
    } catch (error) {
        if (fileInput) fileInput.value = '';
        renderMemberCertificateSealPreview('', '');
        myAlert(error?.message || error, 'warning');
    }
} // End of previewMemberCertificateSeal

function revokeMemberOrgLogoPreview() {
    if (!memberOrgLogoPreviewObjectUrl) return;
    try { URL.revokeObjectURL(memberOrgLogoPreviewObjectUrl); } catch (_) {}
    memberOrgLogoPreviewObjectUrl = '';
} // End of revokeMemberOrgLogoPreview

function renderMemberOrgLogoPreview(url, statusText) {
    const wrap = document.getElementById('member-org-logo-preview-wrap');
    const image = document.getElementById('member-org-logo-preview');
    const status = document.getElementById('member-org-logo-status');
    const empty = document.getElementById('member-org-logo-empty');
    const safeUrl = String(url || '').trim();
    if (!wrap || !image || !status || !empty) return;
    if (safeUrl) {
        image.src = safeUrl;
        status.textContent = statusText || '현재 등록된 가로형 로고';
        wrap.classList.remove('hidden');
        empty.classList.add('hidden');
    } else {
        image.removeAttribute('src');
        status.textContent = '';
        wrap.classList.add('hidden');
        empty.classList.remove('hidden');
    }
} // End of renderMemberOrgLogoPreview

function validateMemberOrgLogoFile(file) {
    if (!file) return;
    const allowedTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
    if (!allowedTypes.has(String(file.type || '').toLowerCase())) {
        throw new Error('가로형 로고는 PNG, JPG 또는 WebP 이미지로 올려주세요.');
    }
    if (Number(file.size || 0) > 5 * 1024 * 1024) {
        throw new Error('가로형 로고 이미지는 5MB 이하로 올려주세요.');
    }
} // End of validateMemberOrgLogoFile

function previewMemberOrgLogo() {
    const input = document.getElementById('member-org-logo-file');
    const file = input?.files?.[0] || null;
    if (!file) return;
    try {
        validateMemberOrgLogoFile(file);
        revokeMemberOrgLogoPreview();
        memberOrgLogoPreviewObjectUrl = URL.createObjectURL(file);
        renderMemberOrgLogoPreview(memberOrgLogoPreviewObjectUrl, `선택한 파일: ${file.name}`);
    } catch (error) {
        if (input) input.value = '';
        renderMemberOrgLogoPreview(memberOrgLogoUrl, memberOrgLogoUrl ? '현재 등록된 가로형 로고' : '');
        myAlert(error?.message || error, 'warning');
    }
} // End of previewMemberOrgLogo

function clearMemberOrgLogo() {
    const input = document.getElementById('member-org-logo-file');
    if (input) input.value = '';
    revokeMemberOrgLogoPreview();
    memberOrgLogoUrl = '';
    renderMemberOrgLogoPreview('', '');
} // End of clearMemberOrgLogo

async function openMemberCertificateSettingsModal(focus) {
    if (!isAdminMemberSiteProfile()) {
        if (!canOpenFullCoopSettings()) return;
        ErpWorkspaceResume.navigate(g_adminMemberRuntime?.initial_setup?.active && !g_adminMemberRuntime?.effective_permissions?.includes('hr.admin')
          ? 'initial_setup.html' : 'admin_employee.html?section=settings');
        return;
    }
    if(memberOrgMediaLoading)return;
    const mediaRuntime=g_adminMemberRuntime,mediaAuth=adminCertificateAuthId;
    const show=modal=>{
        if(focus&&(mediaRuntime!==g_adminMemberRuntime||mediaAuth!==adminCertificateAuthId||window.frameElement?.hidden))return;
        const target=focus==='deposit'?'member-org-deposit-bank':focus==='seal'?'member-certificate-seal-file':'';
        if(target)modal.addEventListener('shown.bs.modal',()=>{
            if(window.frameElement?.hidden||mediaRuntime!==g_adminMemberRuntime||mediaAuth!==adminCertificateAuthId)return;
            const field=document.getElementById(target);field?.scrollIntoView?.({block:'nearest'});
        },{once:true});
        bootstrap.Modal.getOrCreateInstance(modal).show();
    };
    memberOrgMediaLoading=true;
    try { await Promise.all([window.AdminMemberAssets.ensureBranding(),window.AdminMemberAssets.ensureFeature('corporate')]); }
    catch (_) { if(mediaRuntime===g_adminMemberRuntime&&mediaAuth===adminCertificateAuthId&&!window.frameElement?.hidden)myAlert('설정 도구를 불러오지 못했어요. 입력은 유지됩니다. 다시 열어 주세요.','warning');return; }
    finally {memberOrgMediaLoading=false;}
    if(mediaRuntime!==g_adminMemberRuntime||mediaAuth!==adminCertificateAuthId||window.frameElement?.hidden)return;
    ensureMemberOrgProfileFields();
    const chairmanInput = document.getElementById('member-certificate-chairman-name');
    const shareUnitInput = document.getElementById('member-certificate-share-unit');
    const sealFileInput = document.getElementById('member-certificate-seal-file');
    const logoFileInput = document.getElementById('member-org-logo-file');
    if (!chairmanInput || !shareUnitInput || !sealFileInput || !logoFileInput) return;
    memberOrgFaviconField ||= CoopFaviconField.mount(logoFileInput.parentElement.parentElement, 'member-org-favicon');

    showLoading(true);
    try {
        const auth=await _supabase.auth.getUser();if(auth.error||!auth.data?.user?.id)throw Error('로그인 상태를 다시 확인해 주세요.');
        const owner=auth.data.user.id+'|'+await getAdminMemberCoopId();
        if(owner===memberOrgSettingsOwner&&memberOrgSettingsBaseline!==null&&memberOrgSettingsSnapshot()!==memberOrgSettingsBaseline){
            const check=await _supabase.rpc('get_my_site_member_org_settings');if(check.error)throw check.error;
            show(document.getElementById('memberCertificateSettingsModal'));return;
        }
        memberOrgSettingsOwner=owner;memberOrgSettingsBaseline=null;
        window.ERPCoopProfileHistory?.begin(document.getElementById('member-org-address')?.closest('.row'),owner);
        revokeMemberCertificateSealPreview();
        revokeMemberOrgLogoPreview();
        sealFileInput.value = '';
        logoFileInput.value = '';
        memberOrgFaviconField.reset();
        memberCertificateSealStoragePath = '';
        memberOrgLogoUrl = '';
        memberOrgOriginalLogoUrl = '';
        const { data, error } = await _supabase.rpc('get_my_site_member_org_settings');
        if (error) throw error;
        const config = data && typeof data === 'object' ? data : {};
        const profile = await _supabase.rpc('erp_coop_profile');
        if (profile.error) throw profile.error;
        memberOrgProfileRevision = profile.data.revision;
        if(owner===memberOrgSettingsOwner&&owner.startsWith(adminCertificateAuthId+'|')&&!window.frameElement?.hidden)window.ERPCoopProfileHistory?.render(document.getElementById('member-org-address')?.closest('.row'),profile.data.history,owner);
        Object.assign(config,profile.data.data);
        chairmanInput.value = String(config.chairman_name || config.ceoName || '');
        await refreshMemberCapitalDisplays();
        document.getElementById('member-org-address').value = String(config.company_address || '');
        document.getElementById('member-org-contact').value = String(config.company_contact_phone || '');
        document.getElementById('member-org-email').value = String(config.company_contact_email || '');
        document.getElementById('member-org-contact-name').value = String(config.company_contact_name || '');
        document.getElementById('member-org-est-date').value = String(config.estDate || '');
        document.getElementById('member-org-business-number').value = String(config.bizNum || '');
        document.getElementById('member-org-corporate-number').value = window.ERPCorporateNumber?.format(config.corporate_registration_number || '') ?? String(config.corporate_registration_number || '');
        document.getElementById('member-org-deposit-bank').value = String(config.member_capital_deposit_bank || '');
        document.getElementById('member-org-deposit-account').value = String(config.member_capital_deposit_account || '');
        document.getElementById('member-org-deposit-holder').value = String(config.member_capital_deposit_holder || '');
        memberCertificateSealStoragePath = String(config.seal_url || '').trim();
        memberOrgLogoUrl = String(config.logo_horizontal_url || '').trim();
        memberOrgOriginalLogoUrl = memberOrgLogoUrl;
        const branding = await _supabase.rpc('erp_coop_branding', {p_action:'get',p_data:{}});
        if (branding.error) throw branding.error;
        memberOrgLogoRevision = Number(branding.data?.revision || 0);
        memberOrgFaviconField.sync(branding.data || {});

        let previewUrl = '';
        if (memberCertificateSealStoragePath) {
            if (/^https?:\/\//i.test(memberCertificateSealStoragePath)) {
                previewUrl = memberCertificateSealStoragePath;
            } else {
                const { data: signedData, error: signedError } = await _supabase.storage
                    .from('attachments')
                    .createSignedUrl(memberCertificateSealStoragePath, 900);
                if (signedError) throw signedError;
                previewUrl = String(signedData?.signedUrl || '').trim();
            }
        }
        renderMemberCertificateSealPreview(previewUrl, '현재 등록된 조합 직인');
        if (memberOrgLogoUrl && !/^https?:\/\//i.test(memberOrgLogoUrl)) {
            const { data: publicData } = _supabase.storage.from('assets').getPublicUrl(memberOrgLogoUrl);
            memberOrgLogoUrl = String(publicData?.publicUrl || memberOrgLogoUrl).trim();
        }
        renderMemberOrgLogoPreview(memberOrgLogoUrl, '현재 등록된 가로형 로고');
        const modalEl = document.getElementById('memberCertificateSettingsModal');
        memberOrgSettingsBaseline=memberOrgSettingsSnapshot();
        if(!modalEl.dataset.orgSavingGuard){modalEl.dataset.orgSavingGuard='1';modalEl.addEventListener('hide.bs.modal',event=>{if(memberOrgSettingsSaving)event.preventDefault();});}
        applyAdminMemberModalLayer(modalEl);
        show(modalEl);
    } catch (error) {
        myAlert('조합 기본 설정을 불러오지 못했습니다: ' + (error?.message || error), 'error');
    } finally {
        showLoading(false);
    }
} // End of openMemberCertificateSettingsModal

async function saveMemberCertificateSettings() {
    if (!isAdminMemberSiteProfile() || memberOrgSettingsSaving) return;
    let coopId,auth;
    try{coopId=String(await getAdminMemberCoopId()||'').trim();auth=await _supabase.auth.getUser();}
    catch(_){return myAlert('계정 정보를 확인하지 못했습니다. 입력 내용은 유지됩니다. 다시 시도해 주세요.','warning');}
    if(auth.error||auth.data?.user?.id+'|'+coopId!==memberOrgSettingsOwner)return myAlert('현재 계정의 조합 설정을 다시 확인해 주세요. 입력 내용은 유지됩니다.','warning');
    if(memberOrgSettingsSaving)return;
    const chairmanName = String(document.getElementById('member-certificate-chairman-name')?.value || '').trim();
    const shareUnitRaw = String(ERPNumberInput.raw(document.getElementById('member-certificate-share-unit')?.value) || '').trim();
    const shareUnitAmount = shareUnitRaw ? Math.trunc(Number(shareUnitRaw)) : null;
    const sealFileInput = document.getElementById('member-certificate-seal-file');
    const sealFile = getMemberCertificateSealFile();
    const logoFileInput = document.getElementById('member-org-logo-file');
    const logoFile = logoFileInput?.files?.[0] || null;
    const faviconFile = memberOrgFaviconField?.file();
    if (!coopId) return myAlert('조합 정보를 확인할 수 없습니다. 다시 로그인해 주세요.', 'error');
    if (shareUnitAmount !== null && (!Number.isInteger(shareUnitAmount) || shareUnitAmount <= 0)) return myAlert('출자 1좌 금액을 정확히 입력해 주세요.', 'warning');
    try {
        validateMemberCertificateSealFile(sealFile);
        validateMemberOrgLogoFile(logoFile);
        if (faviconFile) CoopLogoUpload.validate(faviconFile);
    } catch (error) {
        return myAlert(error?.message || error, 'warning');
    }

    const saveButton = document.getElementById('member-certificate-settings-save');
    const orgControls=[...document.querySelectorAll('#memberCertificateSettingsModal input,#memberCertificateSettingsModal select,#memberCertificateSettingsModal button')].map(element=>({element,disabled:element.disabled}));
    const corporateNumber=String(document.getElementById('member-org-corporate-number')?.value||'').trim();
    if(corporateNumber&&!/^[0-9]{6}-?[0-9]{7}$/.test(corporateNumber))return myAlert('사업자등록번호와 구분해 법인등록번호 13자리를 입력해 주세요.','warning');
    memberOrgSettingsSaving=true;orgControls.forEach(({element})=>element.disabled=true);
    if (saveButton) saveButton.disabled = true;
    showLoading(true);
    let newlyUploadedLogoUrl = '';
    let orgSettingsSaved = false;
    let profileSettingsSaved = false;
    const previousLogoUrl = memberOrgOriginalLogoUrl;
    try {
        const profileHistoryOwner=memberOrgSettingsOwner;
        const readProfile = id => String(document.getElementById(id)?.value || '').trim();
        const profileSaved = await _supabase.rpc('erp_coop_profile',{p_action:'save',p_expected_revision:memberOrgProfileRevision,p_data:{
          chairman_name:chairmanName,company_address:readProfile('member-org-address'),company_contact_name:readProfile('member-org-contact-name'),
          company_contact_phone:readProfile('member-org-contact'),company_contact_email:readProfile('member-org-email'),
          bizNum:readProfile('member-org-business-number'),estDate:readProfile('member-org-est-date'),corporate_registration_number:readProfile('member-org-corporate-number').replace('-','')
        }});
        if (profileSaved.error) throw profileSaved.error;
        memberOrgProfileRevision = profileSaved.data.revision;
        profileSettingsSaved = true;
        if(profileHistoryOwner===memberOrgSettingsOwner&&profileHistoryOwner.startsWith(adminCertificateAuthId+'|')&&!window.frameElement?.hidden)window.ERPCoopProfileHistory?.render(document.getElementById('member-org-address')?.closest('.row'),profileSaved.data.history,profileHistoryOwner);
        let sealPath = memberCertificateSealStoragePath;
        if (sealFile) {
            const uploadFile = await convertMemberCertificateSealToPng(sealFile);
            sealPath = await CoopCompanySealUpload.upload(_supabase, coopId, uploadFile, sealFile);
        }

        let logoUrl = memberOrgLogoUrl;
        if (logoFile || faviconFile) {
            const branding = await CoopLogoUpload.saveSelection(_supabase, coopId, logoFile, faviconFile, memberOrgLogoRevision);
            newlyUploadedLogoUrl = branding.display_url;
            memberOrgLogoRevision = branding.revision;
            logoUrl = newlyUploadedLogoUrl;
            memberOrgFaviconField.sync(branding);
        }

        const read = (id) => String(document.getElementById(id)?.value || '').trim();
        const { error: saveError } = await _supabase.rpc('upsert_site_member_org_settings', {
            p_chairman_name: chairmanName,
            p_share_unit_amount: shareUnitAmount,
            p_seal_url: sealPath,
            p_company_address: read('member-org-address'),
            p_company_contact: read('member-org-contact'),
            p_company_email: read('member-org-email'),
            p_business_number: read('member-org-business-number'),
            p_logo_horizontal_url: logoUrl,
            p_deposit_bank: read('member-org-deposit-bank'),
            p_deposit_account: read('member-org-deposit-account'),
            p_deposit_holder: read('member-org-deposit-holder')
        });
        if (saveError) throw saveError;
        orgSettingsSaved = true;

        memberCertificateSealStoragePath = sealPath;
        memberOrgLogoUrl = logoUrl;
        memberOrgOriginalLogoUrl = logoUrl;
        if (sealFileInput) sealFileInput.value = '';
        if (logoFileInput) logoFileInput.value = '';
        memberOrgFaviconField?.clearSaved(faviconFile);
        revokeMemberCertificateSealPreview();
        revokeMemberOrgLogoPreview();
        // Previous originals and logo versions are preserved. Never delete on
        // an ambiguous settings reply or replace another cooperative's asset.
        const modalEl = document.getElementById('memberCertificateSettingsModal');
        const modal = bootstrap.Modal.getInstance(modalEl);
        memberOrgSettingsBaseline=memberOrgSettingsSnapshot();memberOrgSettingsSaving=false;
        window.ErpWorkspaceResume?.checkpoint(modalEl);
        if (modal) modal.hide();
        myAlert('조합 공식 정보, 출자증서와 입금 안내 설정을 저장했습니다.', 'success');
    } catch (error) {
        // A lost RPC reply is not proof of rollback. Keep newly uploaded files
        // rather than deleting a seal/logo that the server may have accepted.
        myAlert(orgSettingsSaved ? '설정은 저장되었습니다. 화면을 다시 열어 확인해 주세요.' : (profileSettingsSaved ? '기본정보는 저장되었지만 이미지·입금 안내 저장을 완료하지 못했습니다. 입력 내용은 유지됩니다. ' : '조합 기본 설정 저장 실패: ') + (error?.hint || error?.message || error), orgSettingsSaved || profileSettingsSaved ? 'warning' : 'error');
    } finally {
        memberOrgSettingsSaving=false;orgControls.forEach(({element,disabled})=>{if(element.isConnected)element.disabled=disabled;});
        showLoading(false);
        if (saveButton) saveButton.disabled = false;
    }
} // End of saveMemberCertificateSettings

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
function escapeJsString(value) {
    return String(value ?? '')
        .replace(/\\/g, '\\\\')
        .replace(/'/g, '\\u0027')
        .replace(/"/g, '\\u0022')
        .replace(/&/g, '\\u0026')
        .replace(/</g, '\\u003C')
        .replace(/>/g, '\\u003E')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029')
        .replace(/\r/g, '\\r')
        .replace(/\n/g, '\\n');
}
function encodeInlineArgument(value) {
    return encodeURIComponent(String(value ?? '')).replace(/'/g, '%27');
}
function decodeHtmlEntities(value) {
    const textarea = document.createElement('textarea');
    textarea.innerHTML = String(value ?? '');
    return textarea.value;
}
function toPlainSummaryPreview(value, maxLen = 140) {
    const raw = String(value ?? '');
    if (!raw.trim()) return '-';
    const decoded = decodeHtmlEntities(raw);
    const stripped = decoded
        .replace(/<[^>]*>/g, ' ')
        .replace(/\r?\n/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!stripped) return '-';
    if (stripped.length <= maxLen) return stripped;
    return `${stripped.slice(0, Math.max(0, maxLen - 3))}...`;
}
function sanitizeOrKeyword(value) {
    return String(value ?? '')
        .replace(/[,%()]/g, ' ')
        .replace(/["'`]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function moveFocusOutsideModal(modalEl) {
    if (!modalEl) return;
    const activeEl = document.activeElement;
    if (!activeEl) return;
    if (activeEl !== modalEl && !modalEl.contains(activeEl)) return;

    if (typeof activeEl.blur === 'function') activeEl.blur();
    const fallback = document.getElementById('search-keyword') || document.getElementById('main-system') || document.body;
    if (!fallback || typeof fallback.focus !== 'function') return;

    const needsTabindex = !fallback.hasAttribute('tabindex');
    if (needsTabindex) fallback.setAttribute('tabindex', '-1');
    fallback.focus({ preventScroll: true });
    if (needsTabindex) {
        setTimeout(() => {
            if (fallback.getAttribute('tabindex') === '-1') fallback.removeAttribute('tabindex');
        }, 0);
    }
}

function closeMemberDetailModal() {
    if (memberDetailSaving) return;
    const modalEl = document.getElementById('memberDetailModal');
    if (!modalEl) return;
    moveFocusOutsideModal(modalEl);
    const inst = bootstrap.Modal.getInstance(modalEl) || bootstrap.Modal.getOrCreateInstance(modalEl);
    setTimeout(() => {
        moveFocusOutsideModal(modalEl);
        inst.hide();
    }, 0);
}
window.closeMemberDetailModal = closeMemberDetailModal;

function bindMemberDetailModalFocusGuard() {
    const modalEl = document.getElementById('memberDetailModal');
    if (!modalEl || modalEl.dataset.focusGuardBound === '1') return;
    modalEl.addEventListener('hide.bs.modal', () => {
        moveFocusOutsideModal(modalEl);
        requestAnimationFrame(() => moveFocusOutsideModal(modalEl));
    });
    modalEl.addEventListener('pointerdown', (e) => {
        const trigger = e.target?.closest?.('.btn-close,[data-bs-dismiss="modal"]');
        if (trigger) moveFocusOutsideModal(modalEl);
    }, true);
    modalEl.dataset.focusGuardBound = '1';
}
bindMemberDetailModalFocusGuard();

function bindCustomAlertModalFocusGuard() {
    const modalEl = document.getElementById('customAlertModal');
    if (!modalEl || modalEl.dataset.focusGuardBound === '1') return;
    modalEl.addEventListener('hide.bs.modal', () => {
        moveFocusOutsideModal(modalEl);
        requestAnimationFrame(() => moveFocusOutsideModal(modalEl));
    });
    modalEl.addEventListener('pointerdown', (e) => {
        const trigger = e.target?.closest?.('.btn-close,[data-bs-dismiss="modal"]');
        if (trigger) moveFocusOutsideModal(modalEl);
    }, true);
    modalEl.dataset.focusGuardBound = '1';
}
bindCustomAlertModalFocusGuard();

function bindCustomConfirmModalFocusGuard() {
    const modalEl = document.getElementById('customConfirmModal');
    if (!modalEl || modalEl.dataset.focusGuardBound === '1') return;
    modalEl.addEventListener('hide.bs.modal', () => {
        moveFocusOutsideModal(modalEl);
        requestAnimationFrame(() => moveFocusOutsideModal(modalEl));
    });
    modalEl.addEventListener('pointerdown', () => {
        moveFocusOutsideModal(modalEl);
    }, true);
    modalEl.dataset.focusGuardBound = '1';
}
bindCustomConfirmModalFocusGuard();

function bindIssueDocModalFocusGuard() {
    const modalEl = document.getElementById('issueDocModal');
    if (!modalEl || modalEl.dataset.focusGuardBound === '1') return;
    modalEl.addEventListener('hide.bs.modal', () => {
        moveFocusOutsideModal(modalEl);
        requestAnimationFrame(() => moveFocusOutsideModal(modalEl));
    });
    modalEl.addEventListener('pointerdown', (e) => {
        const trigger = e.target?.closest?.('.btn-close,[data-bs-dismiss="modal"]');
        if (trigger) moveFocusOutsideModal(modalEl);
    }, true);
    modalEl.dataset.focusGuardBound = '1';
}
bindIssueDocModalFocusGuard();

const ADMIN_MEMBER_MODAL_Z_INDEX = {
    memberRegionOtherModal: 1055,
    excelModal: 1055,
    capitalImportModal: 1055,
    memberWorkbookModal: 1055,
    memberExcelEntryModal: 1055,
    memberCreateModal: 1055,
    memberCertificateSettingsModal: 1055,
    memberCapitalSettingsModal: 1065,
    applicationMemberModal: 1055,
    applicationRejectionModal: 1055,
    memberDetailModal: 1055,
    memberHistoryModal: 1065,
    issueDocModal: 1065,
    fundEditorModal: 1065,
    relationSelectModal: 1065,
    groupSearchModal: 1065,
    childRegisterModal: 1065,
    capitalNotificationConfirmModal: 1085,
    customConfirmModal: 1085,
    customAlertModal: 1095
};
const ADMIN_MEMBER_MODAL_Z_INDEX_STEP = 20;
let adminMemberModalOpenSequence = 0;
let adminMemberModalCloseInProgress = false;

function isAdminMemberManagedModal(modalEl) {
    return !!(
        modalEl instanceof HTMLElement &&
        ADMIN_MEMBER_MODAL_Z_INDEX[modalEl.id]
    );
} // End of isAdminMemberManagedModal

function markAdminMemberModalOpened(modalEl) {
    if (!isAdminMemberManagedModal(modalEl)) return;
    adminMemberModalOpenSequence += 1;
    modalEl.dataset.adminMemberModalOpenOrder = String(adminMemberModalOpenSequence);
    modalEl.dataset.adminMemberModalOpening = '1';
} // End of markAdminMemberModalOpened

function clearAdminMemberModalState(modalEl) {
    if (!isAdminMemberManagedModal(modalEl)) return;
    modalEl.removeAttribute('data-admin-member-modal-open-order');
    modalEl.removeAttribute('data-admin-member-modal-opening');
    modalEl.removeAttribute('data-admin-member-modal-close-after-shown');
    modalEl.removeAttribute('inert');
} // End of clearAdminMemberModalState

function getOpenAdminMemberModals() {
    return Array.from(document.querySelectorAll('.modal'))
        .filter(function (modalEl) {
            return isAdminMemberManagedModal(modalEl) && (
                modalEl.classList.contains('show') ||
                modalEl.dataset.adminMemberModalOpening === '1'
            );
        })
        .sort(function (a, b) {
            const orderA = Number(a.dataset.adminMemberModalOpenOrder || 0);
            const orderB = Number(b.dataset.adminMemberModalOpenOrder || 0);
            if (orderA !== orderB) return orderA - orderB;
            return ADMIN_MEMBER_MODAL_Z_INDEX[a.id] - ADMIN_MEMBER_MODAL_Z_INDEX[b.id];
        });
} // End of getOpenAdminMemberModals

function getAdminMemberModalZIndex(modalEl, index) {
    const configuredZIndex = Number(ADMIN_MEMBER_MODAL_Z_INDEX[modalEl.id] || 1055);
    const orderedZIndex = 1055 + (index * ADMIN_MEMBER_MODAL_Z_INDEX_STEP);
    return Math.max(configuredZIndex, orderedZIndex);
} // End of getAdminMemberModalZIndex

function focusTopAdminMemberModal() {
    if (document.querySelector('.contribution-cert-preview[open]')) return;
    const openModals = getOpenAdminMemberModals();
    const topModal = openModals[openModals.length - 1];
    if (!topModal || !topModal.classList.contains('show') || topModal.contains(document.activeElement)) return;
    topModal.focus({ preventScroll: true });
} // End of focusTopAdminMemberModal

function applyAdminMemberModalLayer(modalEl) {
    if (!modalEl) return;
    const zIndex = ADMIN_MEMBER_MODAL_Z_INDEX[modalEl.id];
    if (!zIndex) return;

    modalEl.style.zIndex = String(zIndex);
    syncAdminMemberModalLayers();
}

function syncAdminMemberModalLayers() {
    const openModals = getOpenAdminMemberModals();

    openModals.forEach(function (modalEl, index) {
        const isTopModal = index === openModals.length - 1;
        modalEl.style.zIndex = String(getAdminMemberModalZIndex(modalEl, index));
        if (isTopModal) modalEl.removeAttribute('inert');
        else modalEl.setAttribute('inert', '');
    });

    const backdrops = Array.from(document.querySelectorAll('.modal-backdrop'));
    const managedBackdrops = backdrops.slice(Math.max(0, backdrops.length - openModals.length));
    managedBackdrops.forEach(function (backdrop, index) {
        const modalEl = openModals[index];
        if (!modalEl) return;
        const zIndex = getAdminMemberModalZIndex(modalEl, index);
        backdrop.style.zIndex = String(zIndex - 5);
        backdrop.dataset.modalFor = modalEl.id;
    });
} // End of syncAdminMemberModalLayers

function stopAdminMemberModalEscape(event) {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
} // End of stopAdminMemberModalEscape

function handleAdminMemberModalEscape(event) {
    if (event.key !== 'Escape' || event.isComposing) return;
    if (document.querySelector('.contribution-cert-preview[open]')) return;

    const openModals = getOpenAdminMemberModals();
    if (adminMemberModalCloseInProgress && openModals.length > 0) {
        stopAdminMemberModalEscape(event);
        return;
    }
    if (openModals.length <= 1) return;

    stopAdminMemberModalEscape(event);
    const topModal = openModals[openModals.length - 1];
    const modalInstance = bootstrap.Modal.getInstance(topModal) || bootstrap.Modal.getOrCreateInstance(topModal);
    const keyboardEnabled = topModal.getAttribute('data-bs-keyboard') !== 'false' && modalInstance?._config?.keyboard !== false;
    if (!keyboardEnabled) return;

    adminMemberModalCloseInProgress = true;
    if (topModal.dataset.adminMemberModalOpening === '1') {
        topModal.dataset.adminMemberModalCloseAfterShown = '1';
        return;
    }
    modalInstance.hide();
} // End of handleAdminMemberModalEscape

function bindAdminMemberModalLayering() {
    if (window.__adminMemberModalLayeringBound) return;

    document.addEventListener('show.bs.modal', function (event) {
        markAdminMemberModalOpened(event.target);
        applyAdminMemberModalLayer(event.target);
    }, true);

    document.addEventListener('shown.bs.modal', function (event) {
        const shouldCloseAfterShown = event.target?.dataset?.adminMemberModalCloseAfterShown === '1';
        if (isAdminMemberManagedModal(event.target)) {
            event.target.removeAttribute('data-admin-member-modal-opening');
            event.target.removeAttribute('data-admin-member-modal-close-after-shown');
        }
        applyAdminMemberModalLayer(event.target);
        syncAdminMemberModalLayers();
        if (document.querySelectorAll('.modal.show').length > 0) {
            document.body.classList.add('modal-open');
        }
        if (shouldCloseAfterShown) {
            setTimeout(function () {
                const modalInstance = bootstrap.Modal.getInstance(event.target) || bootstrap.Modal.getOrCreateInstance(event.target);
                modalInstance.hide();
            }, 0);
            return;
        }
        requestAnimationFrame(focusTopAdminMemberModal);
    }, true);

    document.addEventListener('hide.bs.modal', function (event) {
        if (isAdminMemberManagedModal(event.target) && getOpenAdminMemberModals().length > 1) {
            adminMemberModalCloseInProgress = true;
        }
        moveFocusOutsideModal(event.target);
        requestAnimationFrame(function () {
            moveFocusOutsideModal(event.target);
        });
    }, true);

    document.addEventListener('hidden.bs.modal', function (event) {
        clearAdminMemberModalState(event.target);
        adminMemberModalCloseInProgress = false;
        const openModals = Array.from(document.querySelectorAll('.modal.show'));
        if (openModals.length > 0) {
            document.body.classList.add('modal-open');
            syncAdminMemberModalLayers();
            requestAnimationFrame(focusTopAdminMemberModal);
        }
    }, true);

    document.addEventListener('hidePrevented.bs.modal', function () {
        adminMemberModalCloseInProgress = false;
        syncAdminMemberModalLayers();
        requestAnimationFrame(focusTopAdminMemberModal);
    }, true);

    document.addEventListener('keydown', handleAdminMemberModalEscape, true);

    window.__adminMemberModalLayeringBound = true;
} // End of bindAdminMemberModalLayering
bindAdminMemberModalLayering();

let g_certGeneratorEnsurePromise = null;
let g_badgesEnsurePromise = null;
const BADGES_ASSET_VERSION = '20260331_01';

function isBadgesReady() {
    if (!window.Badges && typeof Badges !== 'undefined') {
        window.Badges = Badges;
    }
    return !!(
        window.Badges &&
        typeof window.Badges.getAll === 'function' &&
        typeof window.Badges.renderPill === 'function'
    );
}

function appendScriptAndWait(src, options) {
    return new Promise((resolve, reject) => {
        const forceReload = !!(options && options.forceReload);
        const abs = new URL(src, window.location.href).href;
        const existing = Array.from(document.scripts).find(s => s.src === abs);
        if (existing) {
            if (existing.dataset.loaded === '1') return resolve();
            if (forceReload) {
                existing.remove();
            } else {
                existing.addEventListener('load', () => resolve(), { once: true });
                existing.addEventListener('error', () => reject(new Error('script load failed: ' + src)), { once: true });
                return;
            }
        }
        const s = document.createElement('script');
        s.src = src;
        s.async = true;
        s.onload = () => {
            s.dataset.loaded = '1';
            resolve();
        };
        s.onerror = () => {
            s.dataset.failed = '1';
            reject(new Error('script load failed: ' + src));
        };
        document.head.appendChild(s);
    });
}

async function ensureAdminMemberSpreadsheetReady() {
    try {
        await window.AdminMemberAssets.ensureSpreadsheet();
        return true;
    } catch (_) {
        myAlert('엑셀 도구를 불러오지 못했습니다. 입력한 내용은 유지됩니다. 잠시 후 다시 시도해 주세요.', 'error');
        return false;
    }
}

async function ensureCertGeneratorReady() {
    await window.AdminMemberAssets?.ensureCertificatePreview?.();
    if (typeof window.jspdf?.jsPDF !== 'function') await window.AdminMemberAssets.ensurePdf();
    if (typeof generateContributionCert === 'function' && typeof generateDonationReceipt === 'function') return;
    if (!g_certGeneratorEnsurePromise) {
        g_certGeneratorEnsurePromise = (async () => {
            const routeOrigins = window.CoopRouteGuard ? CoopRouteGuard.buildSiteOrigins(window.location) : null;
            const publicOrigin = String(routeOrigins?.publicOrigin || '').trim().replace(/\/+$/, '');
            const remoteFallback = /^https?:\/\//i.test(publicOrigin)
                ? `${publicOrigin}/cert_generator.js?v=20261101-unified-1`
                : 'https://www.yonginsolar.kr/cert_generator.js?v=20261101-unified-1';
            const candidates = [
                '/cert_generator.js?v=20261101-unified-1',
                '../cert_generator.js?v=20261101-unified-1',
                remoteFallback
            ];
            for (const src of candidates) {
                try {
                    await appendScriptAndWait(src, { forceReload: true });
                } catch (_) {}
                if (typeof generateContributionCert === 'function' && typeof generateDonationReceipt === 'function') return;
            }
            throw new Error('cert_generator.js 최신본이 로드되지 않았습니다. 배포/캐시/경로를 확인해주세요.');
        })().catch((error) => {
            g_certGeneratorEnsurePromise = null;
            throw error;
        });
    }
    return g_certGeneratorEnsurePromise;
}

async function ensureBadgesReady() {
    if (isBadgesReady()) return;
    if (!g_badgesEnsurePromise) {
        g_badgesEnsurePromise = (async () => {
            const routeOrigins = window.CoopRouteGuard ? CoopRouteGuard.buildSiteOrigins(window.location) : null;
            const publicOrigin = String(routeOrigins?.publicOrigin || '').trim().replace(/\/+$/, '');
            const remoteFallback = /^https?:\/\//i.test(publicOrigin)
                ? `${publicOrigin}/badges.js?v=${BADGES_ASSET_VERSION}`
                : `https://www.yonginsolar.kr/badges.js?v=${BADGES_ASSET_VERSION}`;
            const candidates = [
                `/badges.js?v=${BADGES_ASSET_VERSION}`,
                `../badges.js?v=${BADGES_ASSET_VERSION}`,
                remoteFallback
            ];
            for (const src of candidates) {
                try {
                    await appendScriptAndWait(src);
                } catch (_) {}
                if (isBadgesReady()) return;
            }
            throw new Error('badges.js 최신본이 로드되지 않았습니다. 배포/캐시/경로를 확인해주세요.');
        })().catch((error) => {
            g_badgesEnsurePromise = null;
            throw error;
        });
    }
    return g_badgesEnsurePromise;
}

// 전역 변수
let g_members = [];
let g_member_import_rows = [];
let g_member_import_request_key = null;
let g_member_import_state = null;
let g_member_page = 0;
let g_member_page_size = 25;
let g_member_total_count = 0;
let g_member_fetch_revision = 0;
let memberRosterRead = null;
let memberRosterResume = null;

// The shell can reveal a parked frame without doing another full task refresh.
// Remember only an interrupted read, never its rows or the search text.
function parkMemberRosterRead() {
    const read = memberRosterRead;
    if (!read || read.pane !== 'tab-members' || !read.pending) return;
    invalidateMemberRosterRead(true);
    memberRosterResume = {actor:read.actor, coop:read.coop, revision:g_member_fetch_revision};
}
function resumeMemberRosterRead() {
    if (!memberRosterResume || document.hidden || window.frameElement?.hidden) return;
    const next = memberRosterResume;
    memberRosterResume = null;
    if (next.actor === adminCertificateAuthId && next.coop === g_adminMemberRuntime?.coop_id
        && next.revision === g_member_fetch_revision && g_adminMemberRuntime?.is_active !== false
        && canAccessAdminMemberTab('members') && document.getElementById('tab-members')?.classList.contains('active')
        && !document.getElementById('main-system')?.classList.contains('hidden')) void fetchMembers();
    else if (!memberRosterRead) setMemberRosterReadBusy(false);
}

function setMemberRosterReadBusy(busy, message = '', retryable = false) {
    document.getElementById('memberListBody')?.setAttribute('aria-busy', String(busy));
    const status = document.getElementById('member-list-read-status');
    if (status) status.hidden = !busy && !message;
    const text = document.getElementById('member-list-read-message');
    if (text) text.textContent = message || '조합원 명부를 불러오는 중입니다.';
    const retry = document.getElementById('member-list-read-retry');
    if (retry) {
        retry.hidden = !retryable;
        retry.disabled = false;
        retry.setAttribute('aria-disabled', String(busy));
    }
}

function invalidateMemberRosterRead(preserveStatus = false) {
    if (memberRosterResume && !preserveStatus) setMemberRosterReadBusy(false);
    memberRosterResume = null;
    const read = memberRosterRead;
    if (!read) return;
    memberRosterRead = null;
    ++g_member_fetch_revision;
    clearTimeout(read.timer);
    read.cancelWait?.();
    read.controller.abort();
    if (preserveStatus !== true) setMemberRosterReadBusy(false);
}

function isCurrentMemberRosterRead(read) {
    return memberRosterRead === read && read.revision === g_member_fetch_revision
        && read.actor === String(adminCertificateAuthId || '')
        && read.coop === String(g_adminMemberRuntime?.coop_id || '')
        && read.pane === document.querySelector('.main-content > .tab-pane.active')?.id
        && !window.frameElement?.hidden && canAccessAdminMemberTab('members');
}

function retryMemberRosterRead() {
    const read = memberRosterRead;
    if (!read || read.pending || !read.failed || !read.retryable || !isCurrentMemberRosterRead(read)) return Promise.resolve(false);
    return fetchMembers({ retry: true });
}
function clearMemberRosterRows() {
    document.getElementById('memberListBody')?.replaceChildren();
    document.getElementById('memberListPagination')?.style.setProperty('display','none','important');
    const meta = document.getElementById('memberListMeta');
    if (meta) meta.textContent = '';
}
const ADMIN_MEMBER_SELECT_COLUMNS = [
    'id',
    'member_id',
    'name',
    'preferred_name',
    'preferred_name_position',
    'member_type',
    'phone',
    'email',
    'status',
    'join_date',
    'birth_date',
    'created_at',
    'updated_at',
    'address',
    'rrn_display',
    'corp_number',
    'business_number',
    'representative_name',
    'contact_name',
    'contact_position',
    'bank_name',
    'account_holder',
    'account_num_display',
    'admin_memo',
    'kakao_id',
    'naver_id',
    'join_category',
    'manager_id'
].join(',');

function createAdminBatchRequestKey(prefix) {
const safePrefix = String(prefix || 'batch').replace(/[^a-z0-9_-]/gi, '').slice(0, 40) || 'batch';
const randomPart = window.crypto && typeof window.crypto.randomUUID === 'function'
  ? window.crypto.randomUUID()
  : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
return `${safePrefix}:${randomPart}`;
}
// 전역 변수
let g_plants = []; // [추가] 발전소 목록 기억용
let g_powerGenerationLogs = [];
let g_powerGenerationIntegrations = [];
let g_powerGenerationProviderCatalog = [];

const POWER_GENERATION_PROVIDER_FALLBACK_CATALOG = [
{
key: 'solaredge',
label: 'SolarEdge',
support_status: 'active',
summary: 'Monitoring API 기반 실동기화 지원',
docs_url: 'https://knowledge-center.solaredge.com/sites/kc/files/se_monitoring_api.pdf'
},
{
key: 'sma',
label: 'SMA',
support_status: 'active',
summary: 'Monitoring API 기반 월별 일발전량 동기화 지원',
docs_url: 'https://developer.sma.de/'
},
{
key: 'fronius',
label: 'Fronius',
support_status: 'active',
summary: '공식 Solar API(JSON) 기준 오늘 발전량 동기화 지원',
docs_url: 'https://www.fronius.com/en/solar-energy/installers-partners/products/all-products/system-monitoring/open-interfaces/fronius-solar-api-json-'
},
{
key: 'enphase',
label: 'Enphase',
support_status: 'active',
summary: 'System API 기반 일별 발전량 동기화 지원',
docs_url: 'https://developer-v4.enphase.com/'
},
{
key: 'huawei_fusionsolar',
label: 'Huawei FusionSolar',
support_status: 'active',
summary: 'Northbound API 기반 일별 발전량 동기화 지원',
docs_url: 'https://support.huawei.com/enterprise/en/doc/EDOC1100440661/356f0ec1/fusionsolar-northbound-api-integration'
}
];

let g_badges = []; // DB에서 불러온 뱃지 목록을 기억해둠
const ADMIN_AUTO_MANAGED_BADGE_CODES = new Set(['educator', 'edu_steady', 'edu_master']);
const isCapitalConditionBadge = b => b?.progress_track === 'paid_capital_condition';
const isAddedSeriesBadge = b => b?.progress_track === 'series_capital' || b?.progress_track === 'series_anniversary';
function isAdminAutoManagedBadge(code) {
    return ADMIN_AUTO_MANAGED_BADGE_CODES.has(code) || String(code).startsWith('CAPITAL_CONDITION_')
        && g_badges.some(b => b.code === code && isCapitalConditionBadge(b))
        || String(code).startsWith('BUILDER_') && g_badges.some(b => b.code === code && b.progress_track === 'builder_condition')
        || g_badges.some(b => b.code === code && (b.series_managed === true || isAddedSeriesBadge(b)));
}
let g_siteActivities = [];
let g_externalNewsAdmin = [];
let isSavingActivity = false;
let activityGalleryItems = [];
let activityGalleryObjectUrls = [];
let activityParticipationEvents = [];
let g_fund_page = 0; // [추가] 무한 스크롤 페이지 번호
const PAGE_SIZE = 20; // [추가] 한 번에 불러올 개수

const MEMBER_EXPORT_SHARE_UNIT_KEY = 'member_export_share_unit_amount';
const MEMBER_EXPORT_SECURE_PIN_MIN_LENGTH = 4;
let g_memberExportSecurePinConfigured = false;
let g_memberExportOrgName = '';

// [신규] 차트 인스턴스 관리용 (중복 생성 방지)
let g_charts = {
    capital: null,
    location: null,
    age: null,
    exit: null
};



// ★ [공통] 파일 업로드 함수 (한글 깨짐 방지 & 난수 이름 생성)
async function uploadFileToStorage(file, folderName) {
if (!file) return null;

// 1. 파일명 난수화 (예: '로고.png' -> 'partners/173901_x9z1a.png')
const fileExt = file.name.split('.').pop();
const randomName = Math.random().toString(36).substring(2, 10);
const safeFileName = `${folderName}/${Date.now()}_${randomName}.${fileExt}`;

// Keep the original; the public display copy is uploaded with the same authority.
if (window.CoopDisplayImages) return window.CoopDisplayImages.upload(_supabase,file,safeFileName);
// 2. 스토리지 업로드
const { error: uploadError } = await _supabase.storage.from('assets').upload(safeFileName, file);
if (uploadError) throw uploadError; // 에러 발생 시 호출한 곳으로 던짐

// 3. 공개 URL 반환
const { data } = _supabase.storage.from('assets').getPublicUrl(safeFileName);
return data.publicUrl;
}

// ★ [공통] 기존 파일 삭제 함수
async function deleteOldFile(fullUrl) {
if (!fullUrl) return;
try {
const path = fullUrl.split('/assets/')[1];
// Original image files are retained; replacing a display copy is not erasure.
if (path?.endsWith('.screen.webp')) await _supabase.storage.from('assets').remove([path]);
} catch (e) { CoopSafeLog.error("파일 삭제 오류:", e); }
}


// [신규] 관리자 활동 로그 기록
async function logAdminAction(event, detail = {}) {
    // The narrow site profile already has its own server activity paths.
    if (isAdminMemberSiteProfile()) return false;
    const actor = String(adminCertificateAuthId || '');
    const coop = String(g_adminMemberRuntime?.coop_id || '');
    if (!actor || !coop || g_adminMemberRuntime?.is_active === false || !canAccessAdminMemberTab('members')) return false;
    try {
        const { error } = await _supabase.rpc('erp_record_member_admin_activity', {
            p_coop_id: coop, p_actor_uid: actor, p_event: event,
            p_format: detail.format ?? null, p_count: detail.count ?? null, p_cutoff: detail.cutoff ?? null
        });
        if (error) throw error;
        return true;
    } catch (error) {
        CoopSafeLog.error('활동 기록을 남기지 못했습니다.', { code: error?.code || 'MEMBER_ACTIVITY_FAILED' });
        return false;
    }
}


// [권한 체크] RPC 함수로 보안 검증 (무한 루프 방지됨)
// [수정] 관리자 권한 체크 함수 (에러 방지 적용)
// [수정] 관리자 권한 체크 (방어 로직 강화 버전)
function revealMemberAdmin(user) {
    document.getElementById('login-gate')?.classList.add('hidden');
    const boot = document.getElementById('admin-boot-gate');
    boot?.classList.add('hidden');
    boot?.setAttribute('aria-hidden','true');
    boot?.setAttribute('aria-busy','false');
    document.getElementById('main-system')?.classList.remove('hidden');
    const profile = document.getElementById('adminProfile');
    if (profile && user.email) profile.innerText = user.email;
}

function setAdminMemberBootMessage(message, isError) {
const bootGate = document.getElementById('admin-boot-gate');
const bootCard = document.getElementById('adminBootCard');
const messageEl = document.getElementById('adminBootMessage');
if (bootGate) {
bootGate.classList.remove('hidden');
bootGate.removeAttribute('aria-hidden');
bootGate.setAttribute('aria-busy', isError ? 'false' : 'true');
}
if (bootCard) bootCard.classList.toggle('is-error', !!isError);
if (messageEl) messageEl.textContent = String(message || '관리 화면을 준비하고 있습니다.');
} // End of setAdminMemberBootMessage

// [로그인] 매직링크 전송
async function sendLoginLink() {
const email = document.getElementById('adminEmail').value;
const otpArea = document.getElementById('adminOtpArea');
    if(!email) return myAlert('이메일을 입력하세요.', 'warning');
const btn = document.getElementById('btnLogin');
btn.innerText = "전송중..."; btn.disabled = true;

const { error } = await _supabase.auth.signInWithOtp({
email,
options: {
...window.CoopAuthEmail.withOtpOptions({ shouldCreateUser: true })
}
});

    if(error) {
    myAlert(error.message, 'error'); btn.innerText = "인증코드 받기"; btn.disabled = false;
    } else {
pendingAdminOtpEmail = String(email || '').trim().toLowerCase();
if (otpArea) otpArea.classList.remove('hidden');
document.getElementById('loginMsg').innerText = "메일로 받은 인증코드를 아래에 입력해 주세요.";
document.getElementById('loginMsg').style.display = 'block';
btn.innerText = "인증코드 다시 받기";
btn.disabled = false;
}
}

async function verifyAdminOtp() {
const email = String(pendingAdminOtpEmail || document.getElementById('adminEmail')?.value || '').trim().toLowerCase();
const token = String(document.getElementById('adminOtpInput')?.value || '').trim();
const btn = document.getElementById('btnVerifyAdminOtp');
if (!email) return myAlert('먼저 이메일로 인증코드를 받아주세요.', 'warning');
if (!token) return myAlert('메일로 받은 인증코드를 입력하세요.', 'warning');

btn.disabled = true;
btn.innerText = '확인중...';
try {
const { data, error } = await _supabase.auth.verifyOtp({
email,
token,
type: 'email'
});
if (error) {
    myAlert(error.message, 'error');
    return;
}
const user = data?.user || (await _supabase.auth.getUser()).data?.user || null;
if (!user) {
    myAlert('인증은 완료되었지만 세션을 확인하지 못했습니다. 다시 시도해 주세요.', 'error');
    return;
}
await initializeAdminMember();
} catch (error) {
myAlert('인증 실패: ' + (error?.message || error), 'error');
} finally {
btn.disabled = false;
btn.innerText = '코드 확인';
}
}

// ================================================================
// [기능 1] 조합원 관리 (RPC 사용)
// ================================================================


// 회원 수정 모달 열기
function openMemberEdit(id) {
const m = g_members.find(x => x.id === id);
if(!m) return;
document.getElementById('edit-id').value = m.id;
document.getElementById('edit-name').value = m.name;
document.getElementById('edit-phone').value = m.phone;
document.getElementById('edit-status').value = m.status;
document.getElementById('edit-note').value = m.note || '';
new bootstrap.Modal(document.getElementById('memberEditModal')).show();
}

// 회원 정보 저장 (RPC 호출)
async function saveMember() {
const updates = {
p_id: document.getElementById('edit-id').value,
p_name: document.getElementById('edit-name').value,
p_phone: document.getElementById('edit-phone').value,
p_status: document.getElementById('edit-status').value,
p_note: document.getElementById('edit-note').value
};

showLoading(true);
const { error } = await _supabase.rpc('update_member_secure', updates);
showLoading(false);

    if(error) myAlert('저장 실패: ' + error.message, 'error');
    else {
    myAlert('저장되었습니다.');
bootstrap.Modal.getInstance(document.getElementById('memberEditModal')).hide();
fetchMembers();
}
}

// 엑셀 다운로드 (보안/일반)
function getSelectedExcelOption() {
    return document.querySelector('input[name="excelOption"]:checked')?.value || 'public';
} // End of getSelectedExcelOption

function setMemberExportPinStatus(ready) {
    g_memberExportSecurePinConfigured = ready === true;
    document.getElementById('memberExportPinSetup')?.classList.toggle('d-none', ready !== false);
    document.getElementById('memberExportPinReset')?.classList.toggle('d-none', ready !== true);
    const save = document.getElementById('memberExportPinSave');
    if (save) save.disabled = ready !== false;
    const badge = document.getElementById('memberExportPinStatus');
    if (!badge) return;
    if (ready === null) {
        badge.className = 'badge bg-secondary';
        badge.textContent = '확인 중';
        return;
    }
    if (ready) {
        badge.className = 'badge bg-success';
        badge.textContent = 'PIN 설정됨';
        return;
    }
    badge.className = 'badge bg-secondary';
    badge.textContent = '미설정';
} // End of setMemberExportPinStatus

function syncExcelOptionState() {
    const selected = getSelectedExcelOption();
    const isSecret = selected === 'secret';
    const isCityReport = selected === 'city-report';
    const isSms = selected === 'sms';
    const pwdArea = document.getElementById('pwdArea');
    const cutoffField = document.getElementById('memberExportCutoffDateField');
    const reportYearField = document.getElementById('memberExportReportYearField');
    if (pwdArea) pwdArea.style.display = isSecret ? 'block' : 'none';
    if (cutoffField) cutoffField.classList.toggle('d-none', isCityReport);
    if (reportYearField) reportYearField.classList.toggle('d-none', !isCityReport);
    document.getElementById('memberExportCapitalField')?.classList.toggle('d-none', isSms);
    document.getElementById('memberExportPinPanel')?.classList.toggle('d-none', isSms);
} // End of syncExcelOptionState

function togglePwd(show) {
    const selected = getSelectedExcelOption();
    if (selected === 'secret') {
        syncExcelOptionState();
        return;
    }
    const pwdArea = document.getElementById('pwdArea');
    if (pwdArea) pwdArea.style.display = show ? 'block' : 'none';
} // End of togglePwd

function getTodayIsoDate() {
    return getAdminMemberKstDateString();
} // End of getTodayIsoDate

function getCurrentYearText() {
    return getAdminMemberKstDateString().slice(0, 4);
} // End of getCurrentYearText

function normalizeMemberExportReportYear(value) {
    const raw = String(value || '').trim();
    if (!/^\d{4}$/.test(raw)) return '';
    return raw;
} // End of normalizeMemberExportReportYear

function buildMemberExportCityReportCutoffDate(yearText) {
    const safeYear = normalizeMemberExportReportYear(yearText);
    if (!safeYear) return '';
    return `${safeYear}-12-31`;
} // End of buildMemberExportCityReportCutoffDate

function getMemberExportCutoffDate() {
    if (getSelectedExcelOption() === 'city-report') {
        const reportYearInput = document.getElementById('memberExportReportYear');
        return buildMemberExportCityReportCutoffDate(reportYearInput?.value);
    }
    const input = document.getElementById('memberExportCutoffDate');
    return String(input?.value || '').trim();
} // End of getMemberExportCutoffDate

function formatMemberExportCutoffDate(dateText) {
    const safe = String(dateText || '').trim();
    if (!safe) return '-';
    return safe.replace(/-/g, '.');
} // End of formatMemberExportCutoffDate

function normalizeMemberExportShareUnitAmount(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric <= 0) return null;
    return Math.round(numeric);
} // End of normalizeMemberExportShareUnitAmount

function formatMemberExportRatio(ratio) {
    const numeric = Number(ratio);
    if (!Number.isFinite(numeric)) return 0;
    return Number(numeric.toFixed(2));
} // End of formatMemberExportRatio

function formatMemberExportShareCount(capitalAmount, shareUnitAmount) {
    const capital = Number(capitalAmount || 0);
    const unit = normalizeMemberExportShareUnitAmount(shareUnitAmount);
    if (!unit) return '';
    return Number((capital / unit).toFixed(3));
} // End of formatMemberExportShareCount

function formatMemberExportBirthDateText(value) {
    const raw = String(value || '').trim();
    if (!raw) return '-';
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw.replace(/-/g, '.') + '.';
    if (/^\d{4}\.\d{2}\.\d{2}\.?$/.test(raw)) return raw.endsWith('.') ? raw : `${raw}.`;
    return '-';
} // End of formatMemberExportBirthDateText

function formatMemberExportBirthDateFromRrnDisplay(rrnDisplay) {
    const raw = String(rrnDisplay || '').trim();
    const match = raw.match(/^(\d{2})(\d{2})(\d{2})-(\d)/);
    if (!match) return '-';
    const [, yy, mm, dd, centuryCode] = match;
    const centuryMap = {
        '1': '19',
        '2': '19',
        '5': '19',
        '6': '19',
        '3': '20',
        '4': '20',
        '7': '20',
        '8': '20',
        '9': '18',
        '0': '18'
    };
    const century = centuryMap[centuryCode];
    if (!century) return '-';
    return `${century}${yy}.${mm}.${dd}.`;
} // End of formatMemberExportBirthDateFromRrnDisplay

function formatMemberExportAmountDisplay(value) {
    const normalized = String(value ?? '').replace(/,/g, '').trim();
    const amount = Number(normalized || 0);
    if (!Number.isFinite(amount)) return '0';
    return amount.toLocaleString('ko-KR');
} // End of formatMemberExportAmountDisplay

function formatMemberExportIdentityValue(record) {
    const memberType = String(record?.member_type || '').trim();
    if (memberType === '단체') {
        return String(record?.corp_number || record?.business_number || '-').trim() || '-';
    }
    const birthDateText = formatMemberExportBirthDateText(record?.birth_date);
    if (birthDateText !== '-') return birthDateText;
    return formatMemberExportBirthDateFromRrnDisplay(record?.rrn_display);
} // End of formatMemberExportIdentityValue

function buildMemberExportWorksheet(exportType, rows, options = {}) {
    const safeRows = Array.isArray(rows) ? rows : [];
    const coopName = String(options.coopName || '').trim() || '협동조합';
    const cutoffLabel = formatMemberExportCutoffDate(options.cutoffDate);
    if (exportType !== 'city-report') {
        const ws = XLSX.utils.json_to_sheet(safeRows, { origin: 'A4' });
        const headers = Object.keys(safeRows[0] || {});
        const lastColumn = headers.length ? headers.length - 1 : (exportType === 'secret' ? 15 : 11);
        XLSX.utils.sheet_add_aoa(ws, [[`${coopName} 조합원 명부`], [`기준일: ${cutoffLabel}`]], { origin: 'A1' });
        ws['!merges'] = [0, 1].map(r => ({ s: { r, c: 0 }, e: { r, c: lastColumn } }));
        ws['!rows'] = [{ hpt: 28 }, { hpt: 22 }, { hpt: 8 }];
        const wscols = headers.map(header => ({ wch: header === '순번' ? 8 : 16 }));
        ws['!cols'] = wscols;
        const ratioColumn = headers.indexOf('비율(%)');
        if (ratioColumn >= 0) safeRows.forEach((_, index) => {
            const cell = ws[XLSX.utils.encode_cell({ r: index + 4, c: ratioColumn })];
            if (cell?.t === 'n') cell.z = '0.00';
        });
        return ws;
    }

    const shareUnitAmount = normalizeMemberExportShareUnitAmount(options.shareUnitAmount) || 0;
    const aoa = [
        [`${coopName} 조합원 명부`],
        [`기준일: ${cutoffLabel}`],
        [`* 1좌당 금액: ${shareUnitAmount.toLocaleString()}원`, '', '', '', '', '(단위: 좌, 원, %)'],
        ['연번', '성명(법인명)', '생년월일(법인등록번호)', '출자좌수', '출자금액', '비율']
    ];

    safeRows.forEach((row) => {
        aoa.push([
            row['연번'] || '',
            row['성명(법인명)'] || '',
            row['생년월일(법인등록번호)'] || '',
            row['출자좌수'] || '',
            formatMemberExportAmountDisplay(row['출자금액']),
            row['비율'] || 0
        ]);
    });
    if (Number(options.missingJoinDateCount) > 0) {
        aoa.push([], [`* 가입일 미기록 ${Number(options.missingJoinDateCount)}명이 포함되어 있습니다.`],
            ['기준일 이전 가입 여부를 확인한 후 사용해 주세요.']);
    }

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    safeRows.forEach((_, index) => {
        const cell = ws[XLSX.utils.encode_cell({ r: index + 4, c: 5 })];
        if (cell?.t === 'n') cell.z = '0.00';
    });
    ws['!cols'] = [
        { wch: 8 },
        { wch: 18 },
        { wch: 20 },
        { wch: 12 },
        { wch: 14 },
        { wch: 10 }
    ];
    ws['!merges'] = [0, 1].map(r => ({ s: { r, c: 0 }, e: { r, c: 5 } }));
    ws['!rows'] = [{ hpt: 28 }, { hpt: 22 }, { hpt: 22 }];
    return ws;
} // End of buildMemberExportWorksheet

let memberExportPreparation = null;
function isCurrentMemberExportPreparation(run) {
    return memberExportPreparation === run && !run.cancelled
        && g_adminMemberRuntime === run.runtime && adminCertificateAuthId === run.authId
        && !window.frameElement?.hidden && document.getElementById('excelModal')?.classList.contains('show');
}
function cancelMemberExportPreparation() {
    const run = memberExportPreparation;
    if (run) { run.cancelled = true; run.controller.abort(); }
    memberExportPreparation = null;
    const modal = document.getElementById('excelModal');
    if (modal) { modal.dataset.memberExportPreparation = 'idle'; modal.setAttribute('aria-busy','false'); }
    const button = document.getElementById('member-export-download');
    if (button) button.disabled = true;
}
async function loadMemberExportModalSettings() {
    const modal = document.getElementById('excelModal');
    if (!modal?.classList.contains('show') || window.frameElement?.hidden) return;
    if (memberExportPreparation && isCurrentMemberExportPreparation(memberExportPreparation)
        && memberExportPreparation.phase === 'loading') return memberExportPreparation.promise;
    cancelMemberExportPreparation();
    const run = {runtime:g_adminMemberRuntime,authId:adminCertificateAuthId,controller:new AbortController(),phase:'loading',cancelled:false};
    memberExportPreparation = run;
    modal.dataset.memberExportPreparation = 'loading'; modal.setAttribute('aria-busy','true');
    const message = document.getElementById('member-export-preparation-status');
    const retry = document.getElementById('member-export-preparation-retry');
    const button = document.getElementById('member-export-download');
    if (message) message.textContent = '조합명과 출자 기준·보안 설정을 확인하고 있습니다.';
    if (retry) retry.hidden = true;
    if (button) button.disabled = true;
    setMemberExportPinStatus(null);
    const cutoff = document.getElementById('memberExportCutoffDate'), year = document.getElementById('memberExportReportYear');
    if (cutoff && !cutoff.value) cutoff.value = getTodayIsoDate();
    if (year && !year.value) year.value = getCurrentYearText();
    let timer, onAbort;
    const signal = run.controller.signal;
    const cancellable = request => request.abortSignal ? request.abortSignal(signal) : request;
    run.promise = (async () => {
        try {
            const [company, pin, rules] = await Promise.race([
                Promise.all([
                    Promise.resolve().then(() => cancellable(scopeAdminTenant(_supabase.from('ref_company_info')
                        .select('key, value').in('key',[MEMBER_EXPORT_SHARE_UNIT_KEY,'company_name','orgName'])))),
                    Promise.resolve().then(() => cancellable(_supabase.rpc('member_export_secure_pin_status'))),
                    Promise.resolve().then(() => window.CoopMemberCapital.load(_supabase,true))
                ]),
                new Promise((_,reject) => {
                    onAbort = () => reject(new Error('MEMBER_EXPORT_CANCELLED'));
                    signal.addEventListener('abort',onAbort,{once:true});
                    timer = setTimeout(() => { reject(new Error('MEMBER_EXPORT_PREPARATION_TIMEOUT')); run.controller.abort(); },15000);
                })
            ]);
            if (!isCurrentMemberExportPreparation(run)) return;
            if (company.error) throw company.error;
            if (pin.error) throw pin.error;
            const map = new Map((company.data || []).map(row => [String(row.key || '').trim(),row.value]));
            const name = String(map.get('company_name') || map.get('orgName') || '').trim();
            if (!name || !Number.isSafeInteger(rules?.unit) || rules.unit <= 0) throw new Error('MEMBER_EXPORT_SETTINGS_INCOMPLETE');
            g_memberExportOrgName = name;
            const share = document.getElementById('memberExportShareUnitAmount');
            if (share) share.value = String(rules.unit);
            setMemberExportPinStatus(!!pin.data);
            syncExcelOptionState();
            run.phase = 'ready'; modal.dataset.memberExportPreparation = 'ready';
            if (message) message.textContent = '준비되었습니다. 기준일과 다운로드 종류를 확인해 주세요.';
            if (button) button.disabled = false;
        } catch (_) {
            if (!isCurrentMemberExportPreparation(run)) return;
            run.phase = 'failed'; modal.dataset.memberExportPreparation = 'failed';
            if (message) message.textContent = '다운로드 준비를 마치지 못했습니다. 입력은 그대로 두고 다시 확인해 주세요.';
            if (retry) retry.hidden = false;
            if (button) button.disabled = true;
            const pinStatus = document.getElementById('memberExportPinStatus');
            if (pinStatus) pinStatus.textContent = '다시 확인 필요';
        } finally {
            clearTimeout(timer);
            signal.removeEventListener('abort',onAbort);
            if (isCurrentMemberExportPreparation(run)) modal.setAttribute('aria-busy','false');
        }
    })();
    return run.promise;
} // End of loadMemberExportModalSettings

async function saveMemberExportSecurePin() {
    const input = document.getElementById('memberExportSecurePin');
    const pin = String(input?.value || '').trim();
    if (pin.length < MEMBER_EXPORT_SECURE_PIN_MIN_LENGTH) {
        myAlert(`PIN은 ${MEMBER_EXPORT_SECURE_PIN_MIN_LENGTH}자리 이상 입력해주세요.`, 'warning');
        return false;
    }
    showLoading(true);
    try {
        const { error } = await _supabase.rpc('member_export_set_secure_pin', { p_pin: pin });
        if (error) throw error;
        setMemberExportPinStatus(true);
        window.MemberExportPinUI?.clear();
        if (input) input.value = '';
        myAlert('보안 엑셀 PIN이 저장되었습니다.');
        return true;
    } catch (error) {
        myAlert('보안 엑셀 PIN 저장 실패: ' + error.message, 'error');
        return false;
    } finally {
        showLoading(false);
    }
} // End of saveMemberExportSecurePin

async function openExcelModal() {
    const modal = document.getElementById('excelModal');
    if (!modal || window.frameElement?.hidden) return;
    if (!modal.dataset.preparationBound) {
        modal.addEventListener('hide.bs.modal',cancelMemberExportPreparation);
        modal.addEventListener('shown.bs.modal',() => {
            if (!memberExportPreparation || !isCurrentMemberExportPreparation(memberExportPreparation)) void loadMemberExportModalSettings();
        });
        window.addEventListener('pagehide',cancelMemberExportPreparation);
        if (window.frameElement) new MutationObserver(records => {
            if (window.frameElement.hidden || records.some(record => record.oldValue === null)) cancelMemberExportPreparation();
        }).observe(window.frameElement,{attributes:true,attributeFilter:['hidden'],attributeOldValue:true});
        modal.dataset.preparationBound = '1';
    }
    if (!modal.classList.contains('show')) bootstrap.Modal.getOrCreateInstance(modal).show();
    return loadMemberExportModalSettings();
} // End of openExcelModal

async function readMemberExportPages(makeRequest, key, signal, runtime) {
    const rows = [], seen = new Set();
    let total = null, offset = 0;
    for (;;) {
        if (signal?.aborted || g_adminMemberRuntime !== runtime) throw new Error('MEMBER_EXPORT_CANCELLED');
        let request = makeRequest(offset === 0).range(offset, offset + 499);
        if (signal && request.abortSignal) request = request.abortSignal(signal);
        const { data, error, count } = await request;
        if (signal?.aborted || g_adminMemberRuntime !== runtime) throw new Error('MEMBER_EXPORT_CANCELLED');
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error('MEMBER_EXPORT_READ_INCOMPLETE');
        if (offset === 0 && Number.isInteger(count) && count >= 0) total = count;
        for (const row of data) {
            const identity = String(row[key] ?? '');
            if (identity && seen.has(identity)) throw new Error('MEMBER_EXPORT_LIST_CHANGED');
            if (identity) seen.add(identity);
            rows.push(row);
        }
        if (total !== null && rows.length > total) throw new Error('MEMBER_EXPORT_LIST_CHANGED');
        if (!data.length || (total !== null && rows.length === total)) break;
        offset += data.length;
    }
    if (total !== null && rows.length !== total) throw new Error('MEMBER_EXPORT_READ_INCOMPLETE');
    return rows;
}

async function fetchMemberCapitalSnapshotByDate(cutoffDate, signal) {
    const safeCutoffDate = String(cutoffDate || '').trim();
    const snapshotMap = {};
    if (!safeCutoffDate) return snapshotMap;
    const runtime = g_adminMemberRuntime, siteProfile = isAdminMemberSiteProfile();
    const coopId = String(runtime?.coop_id || '').trim() || '00000000-0000-0000-0000-000000000000';
    const data = await readMemberExportPages(first => siteProfile
        ? _supabase.rpc('member_export_capital_snapshot_secure', { p_cutoff_date: safeCutoffDate }, first ? { count: 'exact' } : {})
            .order('member_id', { ascending: true })
        : (
            _supabase
                .from('ref_members')
                .select('id, member_id, amount', first ? { count: 'exact' } : {})
                .eq('coop_id', coopId)
                .lte('deposit_date', safeCutoffDate)
                .order('id', { ascending: true })
        ), siteProfile ? 'member_id' : 'id', signal, runtime);
    (data || []).forEach((row) => {
        const memberId = String(row.member_id || '').trim();
        if (!memberId) return;
        const amount = Number(row.total_capital ?? row.amount ?? 0);
        snapshotMap[memberId] = siteProfile
            ? amount
            : (snapshotMap[memberId] || 0) + amount;
    });
    return snapshotMap;
} // End of fetchMemberCapitalSnapshotByDate

async function fetchAllMembersForExport(signal) {
    const runtime = g_adminMemberRuntime;
    const coopId = String(runtime?.coop_id || '').trim() || '00000000-0000-0000-0000-000000000000';
    const members = await readMemberExportPages(first => (
        _supabase
            .from('coop_members')
            .select([
                'id',
                'member_id',
                'name',
                'member_type',
                'phone',
                'email',
                'status',
                'join_date',
                'birth_date',
                'address',
                'rrn_display',
                'corp_number',
                'business_number',
                'bank_name',
                'account_holder',
                'account_num_display'
            ].join(','), first ? { count: 'exact' } : {})
            .eq('coop_id', coopId)
            .or('status.is.null,status.not.in.(승인대기,탈퇴,탈퇴완료,withdrawn,withdrawal_completed)')
            .order('name', { ascending: true })
            .order('id', { ascending: true })
    ), 'id', signal, runtime);

    const list = Array.isArray(members) ? members : [];
    return list.map((row) => ({
        ...row,
        account_number: row.account_num_display || null
    }));
} // End of fetchAllMembersForExport

async function fetchCityReportMembersForExport(cutoffDate, signal) {
    const runtime = g_adminMemberRuntime;
    const coopId = String(runtime?.coop_id || '').trim();
    if (!/^\d{4}-12-31$/.test(cutoffDate) || !coopId) throw new Error('CITY_ROSTER_INVALID_YEAR');
    const members = await readMemberExportPages(first => _supabase.from('coop_members')
        .select('id,coop_id,member_id,name,member_type,status,join_date,birth_date,rrn_display,corp_number,business_number,updated_at', first ? { count: 'exact' } : {})
        .eq('coop_id', coopId).order('name', { ascending: true }).order('id', { ascending: true }), 'id', signal, runtime);
    const readMembership = () => readMemberExportPages(first => _supabase.rpc(
        'member_export_city_membership_at_year_end', { p_year: Number(cutoffDate.slice(0, 4)) }, first ? { count: 'exact' } : {})
        .order('member_uid', { ascending: true }), 'member_uid', signal, runtime);
    const membership = await readMembership();
    // 페이지 사이의 이력 변경도 감지한다. 두 번의 읽기가 하나의 DB 스냅샷을 뜻하지는 않는다.
    const confirmed = await readMembership();
    const signature = rows => JSON.stringify(rows.map(row => [row.member_uid, row.is_member_on_cutoff,
        row.joined_on, row.ended_on, row.review_codes, row.member_updated_at]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
    if (signature(membership) !== signature(confirmed)) throw new Error('MEMBER_EXPORT_LIST_CHANGED');
    validateCityReportMembership(members, confirmed, cutoffDate, coopId);
    return { members, membership: confirmed };
}

function validateCityReportMembership(records, membership, cutoffDate, coopId) {
    if (!/^\d{4}-12-31$/.test(cutoffDate) || !Array.isArray(membership) || records.length !== membership.length) {
        throw new Error('MEMBER_EXPORT_READ_INCOMPLETE');
    }
    const byId = new Map(membership.map(row => [String(row?.member_uid || ''), row]));
    if (byId.size !== membership.length || byId.has('')) throw new Error('MEMBER_EXPORT_LIST_CHANGED');
    const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
        && Number.isFinite(Date.parse(value + 'T00:00:00Z'))
        && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
    const ids = new Set(), review = [];
    for (const record of records) {
        const id = String(record?.id || '');
        const proof = byId.get(id);
        if (!id || ids.has(id) || !proof || (coopId && record.coop_id !== coopId)
            || !Array.isArray(proof.review_codes) || proof.review_codes.some(code => typeof code !== 'string')
            || ![true, false, null].includes(proof.is_member_on_cutoff)
            || !record.updated_at || !proof.member_updated_at
            || !Number.isFinite(Date.parse(record.updated_at))
            || Date.parse(record.updated_at) !== Date.parse(proof.member_updated_at)) throw new Error('MEMBER_EXPORT_LIST_CHANGED');
        ids.add(id);
        if (isTestMemberExport(record)) continue;
        // 시청용 서버가 명시한 미가입 승인대기만 제외한다. 과거 가입일만 있는 불명확 이력은 유지한다.
        if (String(record.status || '').trim().toLowerCase() === '승인대기'
            && (record.join_date === null || (validDate(record.join_date) && record.join_date > cutoffDate))
            && proof.is_member_on_cutoff === false && proof.joined_on === null
            && proof.ended_on === null && proof.review_codes.length === 0) continue;
        if (proof.is_member_on_cutoff === null || proof.review_codes.length) {
            review.push({ record, codes: proof.review_codes.length ? proof.review_codes : ['MEMBERSHIP_PERIOD_UNCONFIRMED'] });
        } else if (!validDate(proof.joined_on)
            || (proof.ended_on !== null && (!validDate(proof.ended_on) || proof.ended_on < proof.joined_on))
            || proof.is_member_on_cutoff !== (proof.joined_on <= cutoffDate && (!proof.ended_on || proof.ended_on > cutoffDate))) {
            throw new Error('MEMBER_EXPORT_READ_INCOMPLETE');
        }
    }
    if (review.length) {
        const error = new Error('CITY_ROSTER_REVIEW_REQUIRED');
        error.cityReview = review;
        throw error;
    }
    return byId;
}

function filterCityReportMembersByMembership(records, cutoffDate, membership) {
    const byId = validateCityReportMembership(records, membership, cutoffDate);
    return records.filter(record => !isTestMemberExport(record) && byId.get(String(record.id)).is_member_on_cutoff === true);
}

function showCityReportMembershipReview(items) {
    const modal = document.getElementById('excelModal');
    const body = modal?.querySelector('.modal-body');
    if (!body) return;
    let notice = document.getElementById('memberExportCityReview');
    if (!notice) {
        notice = document.createElement('div'); notice.id = 'memberExportCityReview';
        notice.className = 'alert alert-warning mt-3'; notice.setAttribute('role', 'status');
        body.appendChild(notice);
        const clear = () => { notice.replaceChildren(); notice.hidden = true; };
        modal.addEventListener('hide.bs.modal', clear);
        modal.addEventListener('input', clear);
        modal.addEventListener('change', clear);
    }
    notice.replaceChildren(); notice.hidden = !items.length;
    if (!items.length) return;
    const title = document.createElement('p');
    title.textContent = `연말 회원 여부 확인 필요 ${items.length}명 — 확인 전에는 확정 명부를 내려받지 않습니다.`;
    notice.appendChild(title);
    const labels = {
        JOIN_DATE_MISSING: '가입일 미기록', JOIN_TERM_CONFLICT: '가입일과 가입 이력 불일치',
        TERM_SEQUENCE_CONFLICT: '재가입 구간·순서 확인 필요', END_EFFECTIVE_UNCONFIRMED: '탈퇴 효력일 근거 확인 필요',
        END_TERM_CONFLICT: '탈퇴 기록과 가입 이력 불일치', REJOIN_PERIOD_UNCONFIRMED: '재가입 기간 확인 필요',
        END_BEFORE_JOIN: '가입·탈퇴 날짜 확인 필요', END_EFFECTIVE_MISSING: '탈퇴 효력일 미확인',
        CURRENT_TERM_CONFLICT: '현재 상태와 가입 이력 불일치', MEMBERSHIP_PERIOD_UNCONFIRMED: '가입 기간 확인 필요'
    };
    const list = document.createElement('ul');
    for (const item of items) {
        const li = document.createElement('li');
        li.textContent = `${item.record.name || '-'} (${item.record.member_id || '-'}) · `
            + [...new Set(item.codes.map(code => labels[code] || '가입·탈퇴 이력 확인 필요'))].join(', ');
        list.appendChild(li);
    }
    notice.appendChild(list);
}

function normalizeMemberExportDateValue(value) {
    const safeValue = String(value || '').trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(safeValue) ? safeValue : '';
} // End of normalizeMemberExportDateValue

function filterMemberExportRecordsByCutoffDate(records, cutoffDate, confirmedTestNumbers) {
    const safeRecords = (Array.isArray(records) ? records : []).filter(record => !isWithdrawnMemberExport(record)
        && !isTestMemberExport(record, confirmedTestNumbers) && String(record?.status || '').trim() !== '승인대기');
    const safeCutoffDate = normalizeMemberExportDateValue(cutoffDate);
    if (!safeCutoffDate) return safeRecords.slice();
    return safeRecords.filter((record) => {
        const joinDate = normalizeMemberExportDateValue(record?.join_date);
        return !joinDate || joinDate <= safeCutoffDate;
    });
} // End of filterMemberExportRecordsByCutoffDate

function isTestMemberExport(record, confirmedTestNumbers) {
    // Confirmed election rehearsal identities only; never infer from names, blanks or capital.
    const identities = [
        ['07e99e55-bc64-432c-828d-66817d80c0d6', 'QA-ELECT-20261019-C'],
        ['e4a11490-7c88-43ff-9c6b-b010a98f65dc', 'QA-ELECT-20261019-B']
    ];
    const id = String(record?.id || '').trim().toLowerCase();
    if (id) return identities.some(([testId]) => id === testId);
    // Use current numbers from the already-authorized UUID roster, including an empty set.
    if (confirmedTestNumbers && typeof confirmedTestNumbers.has === 'function') return confirmedTestNumbers.has(String(record?.member_id || '').trim());
    // The existing PIN-protected export returns member numbers, not UUIDs.
    const coopId = String(record?.coop_id || (typeof g_adminMemberRuntime === 'object' ? g_adminMemberRuntime?.coop_id : '') || '').trim();
    return coopId === 'a4e65bb0-aa8e-4cef-a895-cd7865a67fef'
        && identities.some(([, number]) => String(record?.member_id || '').trim() === number);
}

function isWithdrawnMemberExport(record) {
    return ['탈퇴','탈퇴완료','withdrawn','withdrawal_completed'].includes(String(record?.status || '').trim().toLowerCase());
}

function buildMemberExportRows(records, options = {}) {
    const safeRecords = Array.isArray(records) ? records : [];
    const cutoffDate = String(options.cutoffDate || '').trim();
    const shareUnitAmount = normalizeMemberExportShareUnitAmount(options.shareUnitAmount);
    const snapshotMap = options.snapshotMap || {};
    const exportType = String(options.exportType || 'public');
    const eligibleRecords = exportType === 'city-report'
        ? filterCityReportMembersByMembership(safeRecords, cutoffDate, options.cityMembership)
        : filterMemberExportRecordsByCutoffDate(safeRecords, cutoffDate, options.confirmedTestNumbers);

    const normalizedRecords = eligibleRecords.map((record) => {
        const memberId = String(record.member_id || '').trim();
        const capitalAmount = Number(normalizeMemberExportDateValue(cutoffDate)
            ? (snapshotMap[memberId] ?? 0) : (record.total_capital ?? 0));
        return {
            ...record,
            member_id: memberId,
            capitalAmount
        };
    });

    const totalCapital = normalizedRecords.reduce((sum, record) => sum + Number(record.capitalAmount || 0), 0);
    const overLimitMembers = [];

    // Allocate hundredths of a percent by largest remainder, not independent rounding.
    // Decimal integer weights avoid floating-point drift; equal remainders use stable IDs.
    const decimalWeights = normalizedRecords.map(record => {
        const amount = record.capitalAmount;
        if (!Number.isFinite(amount)) throw new Error('출자금액을 확인한 뒤 다시 다운로드해 주세요.');
        const [coefficient, exponent = '0'] = String(amount).toLowerCase().split('e');
        const fractionLength = (coefficient.split('.')[1] || '').length;
        return { units: BigInt(coefficient.replace('.', '')), scale: fractionLength - Number(exponent) };
    });
    const commonScale = decimalWeights.reduce((scale, weight) => Math.max(scale, weight.scale), 0);
    const weights = decimalWeights.map(weight => weight.units * (10n ** BigInt(commonScale - weight.scale)));
    const exactTotal = weights.reduce((sum, amount) => sum + amount, 0n);
    const ratioUnits = normalizedRecords.map(() => 0);
    if (exactTotal > 0n) {
        const remainders = weights.map((amount, index) => {
            const numerator = amount * 10000n;
            const remainder = ((numerator % exactTotal) + exactTotal) % exactTotal;
            ratioUnits[index] = Number((numerator - remainder) / exactTotal);
            if (!Number.isSafeInteger(ratioUnits[index])) throw new Error('출자금액을 확인한 뒤 다시 다운로드해 주세요.');
            const record = normalizedRecords[index];
            return { index, remainder, key: String(record.id || record.member_id || '') };
        });
        const remaining = 10000 - ratioUnits.reduce((sum, units) => sum + units, 0);
        remainders.sort((a, b) => a.remainder !== b.remainder
            ? (a.remainder > b.remainder ? -1 : 1)
            : (a.key < b.key ? -1 : a.key > b.key ? 1 : a.index - b.index));
        for (let index = 0; index < remaining; index++) ratioUnits[remainders[index].index]++;
    }

    const rows = normalizedRecords.map((record, index) => {
        const ratio = totalCapital > 0 ? (Number(record.capitalAmount || 0) / totalCapital) * 100 : 0;
        const normalizedRatio = ratioUnits[index] / 100;
        const overLimit = formatMemberExportRatio(ratio) > 30;
        if (overLimit) {
            overLimitMembers.push({ name: record.name || '-', ratio: normalizedRatio });
        }

        const commonFields = {
            "순번": index + 1,
            "조합원번호": record.member_id || '-',
            "이름": record.name || '-',
            "유형": record.member_type || '-',
            "상태": record.status || '-',
            "가입일": record.join_date || '',
            "출자좌수": formatMemberExportShareCount(record.capitalAmount, shareUnitAmount),
            "출자금액": formatMemberExportAmountDisplay(record.capitalAmount),
            "비율(%)": normalizedRatio,
            "30% 초과 여부": overLimit ? '주의' : ''
        };

        if (exportType === 'secret') {
            return {
                ...commonFields,
                "연락처": record.phone || '-',
                "주소": record.address || '-',
                "주민/사업자번호(전체)": record.decrypted_rrn || '-',
                "은행명": record.bank_name || '-',
                "예금주": record.account_holder || '-',
                "계좌번호(전체)": record.decrypted_account || '-'
            };
        }

        if (exportType === 'city-report') {
            return {
                "연번": 0,
                "성명(법인명)": record.name || '-',
                "생년월일(법인등록번호)": formatMemberExportIdentityValue(record),
                "출자좌수": formatMemberExportShareCount(record.capitalAmount, shareUnitAmount),
                "출자금액": formatMemberExportAmountDisplay(record.capitalAmount),
                "비율": normalizedRatio,
                "30% 초과 여부": overLimit ? '주의' : ''
            };
        }

        return {
            ...commonFields,
            "연락처": record.phone || '-',
            "주소": record.address || '-'
        };
    });

    if (exportType === 'city-report') {
        rows.forEach((row, index) => {
            row['연번'] = index + 1;
        });
    }

    const missingJoinDateCount = normalizedRecords.filter(record => !normalizeMemberExportDateValue(record.join_date)).length;
    return { rows, overLimitMembers, totalCapital, missingJoinDateCount };
} // End of buildMemberExportRows

function resetMemberCreateForm() {
const defaults = {
    'create-member-type': '개인',
    'create-personal-name': '',
    'create-personal-email': '',
    'create-personal-phone': '',
    'create-personal-rrn': '',
    'create-personal-address': '',
    'create-group-name': '',
    'create-group-email': '',
    'create-group-phone': '',
    'create-group-representative-name': '',
    'create-group-contact-name': '',
    'create-group-contact-position': '',
    'create-group-biz-num': '',
    'create-group-corp-num': '',
    'create-group-address': '',
    'create-status': '정상',
    'create-capital-date': '',
    'create-capital-amount': '',
    'create-join-category': '일반',
    'create-admin-memo': ''
};
Object.entries(defaults).forEach(([id, value]) => {
    const el = document.getElementById(id);
    if (el) el.value = value;
});
updateDividendBusinessNumberHint(document.getElementById('create-group-biz-num'));
const sameContact = document.getElementById('create-group-contact-same');
if (sameContact) sameContact.checked = false;
syncCreateGroupContactFromRepresentative();
syncCreateMemberTypeFields();
}

function openCreateMemberModal() {
const owner = memberDetailOwner();
if (!owner || memberCreateSaving) return;
if (memberCreateState?.owner !== owner) {
    resetMemberCreateForm();
    memberCreateState = {owner, baseline:memberCreateSnapshot()};
}
document.querySelectorAll('#memberCreateModal input,#memberCreateModal select,#memberCreateModal textarea,#memberCreateModal button')
    .forEach(node => { node.disabled = false; });
syncCreateGroupContactFromRepresentative();
syncCreateMemberTypeFields();
syncMemberCreateDraftButton();
document.getElementById('create-capital-date').max = todayYmdKst();
memberRegistrationFeedback(!!(memberCreateState.pending || memberRegistrationStore(memberCreateState).read().entry));
bootstrap.Modal.getOrCreateInstance(document.getElementById('memberCreateModal')).show();
}

function getCreateMemberType() {
const type = String(document.getElementById('create-member-type')?.value || '개인').trim();
return type === '단체' ? '단체' : '개인';
}

function syncCreateMemberTypeFields() {
const isGroup = getCreateMemberType() === '단체';
const personalBox = document.getElementById('create-personal-fields');
const groupBox = document.getElementById('create-group-fields');
if (personalBox) personalBox.classList.toggle('d-none', isGroup);
if (groupBox) groupBox.classList.toggle('d-none', !isGroup);
}

function syncCreateGroupContactFromRepresentative() {
const sameCheckbox = document.getElementById('create-group-contact-same');
const representativeInput = document.getElementById('create-group-representative-name');
const contactInput = document.getElementById('create-group-contact-name');
if (!sameCheckbox || !representativeInput || !contactInput) return;

const isSame = sameCheckbox.checked;
contactInput.readOnly = isSame;
contactInput.classList.toggle('bg-light', isSame);
if (isSame) contactInput.value = representativeInput.value;
} // End of syncCreateGroupContactFromRepresentative

function normalizeRrnDisplay(value) {
const digits = String(value || '').replace(/[^0-9]/g, '');
if (!digits) return '';
if (digits.length !== 13) return '';
return `${digits.slice(0, 6)}-${digits.slice(6)}`;
}

function normalizeBusinessNumberDisplay(value) {
const digits = String(value || '').replace(/[^0-9]/g, '');
if (!digits) return '';
if (digits.length !== 10) return '';
return `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`;
}

function normalizeCorpNumberDisplay(value) {
const digits = String(value || '').replace(/[^0-9]/g, '');
if (!digits) return '';
if (digits.length !== 13) return '';
return `${digits.slice(0, 6)}-${digits.slice(6)}`;
}

function maskRrnDisplay(rrnDisplay) {
const normalized = normalizeRrnDisplay(rrnDisplay);
if (!normalized) return '-';
return `${normalized.slice(0, 8)}******`;
}

function openMemberImportModal() {
const owner = memberDetailOwner();
if (!owner) return;
if (!g_member_import_state || g_member_import_state.owner !== owner) {
    resetMemberImportDraft();
    g_member_import_state = {owner, revision:0, file:null, phase:'ready', message:'', attempt:null, confirmation:null};
}
const modal = document.getElementById('memberImportModal');
if (!modal) return;
if (modal.dataset.importGuardBound !== '1') {
    modal.dataset.importGuardBound = '1';
    modal.addEventListener('hide.bs.modal', event => {
        if (g_member_import_state?.phase === 'saving') event.preventDefault();
        else pauseMemberImportRead();
    });
}
syncMemberImportUi();
for (const el of modal.querySelectorAll('[data-member-import-referrals]')) el.hidden = !canManageHcrecReferralWorkspace();
bootstrap.Modal.getOrCreateInstance(modal).show();
if (g_member_import_state.phase === 'file_pending') {
    void readMemberImportExcel(document.getElementById('member-import-file'));
}
}

function resetMemberImportDraft() {
if (g_member_import_state) g_member_import_state.revision++;
g_member_import_state = null;
g_member_import_rows = [];
g_member_import_request_key = null;
const input = document.getElementById('member-import-file');
if (input) { input.value = ''; input.disabled = true; }
const filter = document.getElementById('member-import-filter');
if (filter) filter.value = 'all';
for (const id of ['member-import-tbody','member-import-count','member-import-summary','member-import-status']) {
    const el = document.getElementById(id);
    if (el) el.textContent = '';
}
const preview = document.getElementById('member-import-preview');
if (preview) preview.style.display = 'none';
syncMemberImportUi();
}

function isCurrentMemberImport(state, revision = state?.revision, visible = false) {
return !!state && g_member_import_state === state && state.revision === revision
    && state.owner === memberDetailOwner()
    && (!visible || (document.getElementById('memberImportModal')?.classList.contains('show')
        && (!window.frameElement || !window.frameElement.hidden)));
}

function hasMemberImportDraft() {
const state = g_member_import_state;
return !!state && isCurrentMemberImport(state) && !!(state.file || g_member_import_rows.length || state.attempt);
}

function pauseMemberImportRead() {
const state = g_member_import_state;
if (!state || state.phase === 'saving') return;
state.revision++;
state.confirmation = null;
if (['reading','checking','preparing'].includes(state.phase)) {
    state.phase = g_member_import_rows.length ? 'check_failed' : 'file_pending';
    state.message = g_member_import_rows.length ? '검사를 다시 진행해 주세요.' : '파일을 다시 읽을 준비가 됐습니다.';
} else if (state.phase === 'confirming') state.phase = state.attempt ? 'unknown' : 'ready';
syncMemberImportUi();
}

function syncMemberImportUi() {
const state = g_member_import_state;
const busy = !!state && ['reading','checking','preparing','confirming','saving'].includes(state.phase);
const locked = !state || ['preparing','confirming','saving','unknown'].includes(state.phase);
const file = document.getElementById('member-import-file');
if (file) file.disabled = locked;
const button = document.getElementById('member-import-submit');
if (button) {
    button.textContent = state?.phase === 'unknown' ? '결과 다시 확인'
        : g_member_import_rows.some(row => row.server_error) ? '실패 행 다시 등록' : '업로드 적용';
    button.disabled = !state || busy || state.phase === 'check_failed' || !g_member_import_rows.some(row => row.valid);
}
const retry = document.getElementById('member-import-recheck');
if (retry) {
    retry.hidden = !state || !['check_failed','file_pending'].includes(state.phase);
    retry.disabled = busy;
}
const status = document.getElementById('member-import-status');
if (status) status.textContent = state?.message || (state?.file ? '작성 중' : '');
document.querySelectorAll('#memberImportModal [data-bs-dismiss="modal"]').forEach(node => {
    node.disabled = state?.phase === 'saving';
});
}

function memberRegistrationStore(state) {
    return window.ERPWriteResult.store('erp.member-create.v4:' + state.owner,
        entry => Object.keys(entry).every(key => key === 'request'));
}

function memberRegistrationFeedback(checking, message = '') {
    const button = document.getElementById('member-create-submit');
    const line = document.getElementById('member-create-feedback');
    button.textContent = checking ? '등록 결과 확인' : '등록';
    line.textContent = message || (checking ? '이전 등록 요청의 결과를 먼저 확인하세요.' : '');
    line.classList.toggle('d-none', !line.textContent);
}

async function registerOrCheckMember(state, store, existing, values) {
    const current = () => state === memberCreateState && state.owner === memberDetailOwner();
    const modal = document.getElementById('memberCreateModal');
    const controls = Array.from(modal.querySelectorAll('input,select,textarea,button'), node => [node,node.disabled]);
    const coop = g_adminMemberRuntime.coop_id;
    let entry = existing;
    let finished;
    memberCreateSaving = true;
    controls.forEach(([node]) => { node.disabled = true; });
    memberRegistrationFeedback(!!entry, entry ? '등록 결과 확인 중…' : '등록 중…');
    try {
        let data;
        if (!entry) {
            const submitted = memberCreateSnapshot();
            entry = await store.claim({},current);
            if (!entry || !current()) {
                if (entry) store.clear(entry);
                if (current()) memberRegistrationFeedback(!!store.read().entry,'다른 등록 요청 또는 브라우저 저장 설정을 확인하세요.');
                return;
            }
            state.pending = {request:entry.request,submitted};
            const outcome = await window.ERPWriteResult.send(() => _supabase.rpc('admin_register_member_secure_v4',
                {p_coop:coop,p_request:entry.request,...values}));
            if (!current()) return;
            if (outcome.state === 'not_sent' || outcome.state === 'rejected') {
                store.clear(entry);
                state.pending = null;
                const hint = outcome.error?.hint;
                memberRegistrationFeedback(false, outcome.error?.code === '42501' ? '조합원 관리 권한을 확인하세요.'
                    : outcome.error?.code === '23505' ? '이미 등록된 조합원인지 확인하세요.'
                    : hint && /[가-힣]/.test(hint) ? hint : '등록하지 못했습니다. 입력 내용을 확인하세요.');
                return;
            }
            if (outcome.state === 'acknowledged') data = outcome.data;
        }
        if (!data?.state) {
            memberRegistrationFeedback(true,'기존 요청의 등록 결과를 확인하고 있습니다.');
            const checked = await window.ERPReadDeadline.run(signal => _supabase.rpc('admin_register_member_secure_v4',
                {p_coop:coop,p_request:entry.request}).retry(false).abortSignal(signal));
            if (!current()) return;
            if (checked.error) throw checked.error;
            data = checked.data;
        }
        if (data?.state === 'not_received') {
            store.clear(entry);
            state.pending = null;
            memberRegistrationFeedback(false,'이전 요청이 접수되지 않았습니다. 입력 내용을 확인하고 등록하세요.');
            return;
        }
        if (data?.state !== 'saved' || !data.member_uid) {
            memberRegistrationFeedback(true,'처리 중이거나 결과를 확인하지 못했습니다. 잠시 후 등록 결과를 확인하세요.');
            return;
        }
        store.clear(entry);
        const own = state.pending?.request === entry.request;
        const unchanged = own && state.pending.submitted === memberCreateSnapshot();
        state.pending = null;
        const message = data.capital_id ? '조합원과 첫 출자금이 등록되었습니다.' : '조합원이 등록되었습니다.';
        if (unchanged) {
            resetMemberCreateForm();
            state.baseline = memberCreateSnapshot();
            memberCreateFields().forEach(node => window.ErpWorkspaceResume?.checkpoint(node));
            memberRegistrationFeedback(false);
            finished = () => {
                if (!current() || window.frameElement?.hidden) return;
                const registration = {owner:state.owner,alerts:data.alerts};
                if (data.requires_activation && data.member_text_id) {
                    promptMemberActivationAfterCapitalSave(data.member_text_id,data.member_uid,data,registration);
                } else if (data.capital_id && ['capital_membership_complete','capital_reflection'].includes(data.notification_event_type)
                        && canSendCurrentCapitalNotification(data.notification_event_type,registration)) {
                    openCapitalNotificationPrompt(data,continueAfterCapitalNotification,registration);
                } else myAlert(message);
            };
        } else {
            memberRegistrationFeedback(false,'이전 요청 확인: ' + message + ' 현재 입력은 유지했습니다.');
        }
        void fetchMembers();
    } catch (_) {
        if (current()) memberRegistrationFeedback(!!entry,'등록 결과를 확인하지 못했습니다. 잠시 후 다시 확인하세요.');
    } finally {
        const active = current();
        controls.forEach(([node,disabled]) => { if (node.isConnected) node.disabled = active ? disabled : true; });
        memberCreateSaving = false;
        syncMemberCreateDraftButton();
        if (active && finished) {
            const instance = bootstrap.Modal.getInstance(modal);
            if (instance && modal.classList.contains('show')) {
                modal.addEventListener('hidden.bs.modal',finished,{once:true});
                instance.hide();
            } else finished();
        }
    }
}

async function saveNewMember() {
const state = memberCreateState;
if (memberCreateSaving || !state || state.owner !== memberDetailOwner()) return;
const store = memberRegistrationStore(state);
const receipt = store.read();
if (receipt.blocked) return memberRegistrationFeedback(false,'브라우저에서 등록 결과를 보관할 수 없습니다. 저장 설정을 확인하세요.');
const pending = state.pending ? {request:state.pending.request} : receipt.entry;
if (pending) return registerOrCheckMember(state,store,pending);
const memberType = getCreateMemberType();
const isGroup = memberType === '단체';
const name = isGroup
    ? (document.getElementById('create-group-name')?.value || '').trim()
    : (document.getElementById('create-personal-name')?.value || '').trim();
const email = isGroup
    ? (document.getElementById('create-group-email')?.value || '').trim()
    : (document.getElementById('create-personal-email')?.value || '').trim();
const phone = isGroup
    ? (document.getElementById('create-group-phone')?.value || '').trim()
    : (document.getElementById('create-personal-phone')?.value || '').trim();
const address = isGroup
    ? (document.getElementById('create-group-address')?.value || '').trim()
    : (document.getElementById('create-personal-address')?.value || '').trim();
const rrn = normalizeRrnDisplay(document.getElementById('create-personal-rrn')?.value || '');
const businessNumber = normalizeBusinessNumberDisplay(document.getElementById('create-group-biz-num')?.value || '');
const corpNumber = normalizeCorpNumberDisplay(document.getElementById('create-group-corp-num')?.value || '');
const representativeName = isGroup
    ? (document.getElementById('create-group-representative-name')?.value || '').trim()
    : '';
const contactName = isGroup
    ? (document.getElementById('create-group-contact-name')?.value || '').trim()
    : '';
const contactPosition = isGroup
    ? (document.getElementById('create-group-contact-position')?.value || '').trim()
    : '';

const payload = {
    p_name: name,
    p_email: email,
    p_phone: phone || null,
    p_birth_date: null,
    p_member_type: memberType,
    p_status: document.getElementById('create-status')?.value || '정상',
    p_address: address || null,
    p_join_category: (document.getElementById('create-join-category')?.value || '').trim() || '일반',
    p_admin_memo: (document.getElementById('create-admin-memo')?.value || '').trim() || null,
    p_rrn: isGroup ? null : rrn,
    p_business_number: isGroup ? businessNumber || null : null,
    p_corp_number: isGroup ? corpNumber || null : null,
    p_representative_name: isGroup ? representativeName : null,
    p_contact_name: isGroup ? contactName : null,
    p_contact_position: isGroup ? contactPosition : null
};

if (!payload.p_name) return myAlert(isGroup ? '단체명을 입력하세요.' : '이름을 입력하세요.', 'warning');
if (!payload.p_email) return myAlert('이메일을 입력하세요.', 'warning');
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.p_email)) {
    return myAlert('올바른 이메일 형식을 입력하세요.', 'warning');
}
if (!isGroup && /[0-9]/.test(payload.p_name)) {
    return myAlert('개인 이름에는 숫자를 포함할 수 없습니다.', 'warning');
}
if (!isGroup && !payload.p_rrn) {
    return myAlert('개인 등록에는 주민등록번호가 필요합니다.', 'warning');
}
if (isGroup && !payload.p_business_number) {
    return myAlert('단체 등록에는 사업자번호가 필요합니다.', 'warning');
}
if (isGroup && !payload.p_representative_name) {
    return myAlert('단체 대표자명을 입력하세요.', 'warning');
}
if (isGroup && !payload.p_contact_name) {
    return myAlert('단체 담당자명을 입력하세요.', 'warning');
}
if (isGroup && !payload.p_contact_position) {
    return myAlert('담당자 직함 또는 역할을 입력하세요.', 'warning');
}
if (isGroup && document.getElementById('create-group-corp-num')?.value && !payload.p_corp_number) {
    return myAlert('법인번호는 숫자 13자리로 입력해주세요.', 'warning');
}

const dateField = document.getElementById('create-capital-date');
const date = dateField.value;
const amountField = document.getElementById('create-capital-amount');
if (!amountField.validity.valid) return myAlert('출자금액의 숫자와 쉼표 위치를 확인하세요.', 'warning');
const input = amountField.value.trim();
if (dateField.validity.badInput || !!date !== !!input) return myAlert('출자금은 입금일과 금액을 함께 입력하세요.', 'warning');
if (date && (date > todayYmdKst() || !dateField.validity.valid)) return myAlert('입금일은 오늘까지의 날짜로 입력하세요.', 'warning');
const raw = ERPNumberInput.raw(input);
const amount = input ? Number(raw) : null;
if (input && (!/^\d+$/.test(raw) || !Number.isSafeInteger(amount) || amount <= 0)) {
    return myAlert('출자금액은 1원 이상의 정수로 입력하세요.', 'warning');
}
return registerOrCheckMember(state,store,null,{p_member:payload,p_date:date || null,p_amount:amount});
}

function downloadAdminMemberTemplate(memberOnly, current) {
    if (!current() || !capitalImportContext().allowed || window.frameElement?.hidden) return;
    const suffix = canManageHcrecReferralWorkspace() ? '_referrals' : '';
    const name = memberOnly ? 'member_only' : 'member_integrated';
    const a = document.createElement('a');
    a.href = new URL('../assets/templates/' + name + '_v2' + suffix + '.xlsx', document.baseURI).href;
    a.download = memberOnly ? '조합원_등록_양식.xlsx' : '회원_출자금_계좌정보_통합양식.xlsx';
    a.click();
}

function downloadMemberImportTemplate() {
    const state = g_member_import_state;
    downloadAdminMemberTemplate(true, () => isCurrentMemberImport(state, state?.revision, true));
}

function normalizeMemberImportDate(value) {
if (value === null || value === undefined || value === '') return null;

if (typeof value === 'number' && window.XLSX?.SSF?.parse_date_code) {
  const parsed = XLSX.SSF.parse_date_code(value);
  if (parsed && parsed.y && parsed.m && parsed.d) {
    return normalizeMemberImportDate(`${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`);
  }
}

if (value instanceof Date && !isNaN(value.getTime())) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
}

const raw = String(value).trim();
if (!raw) return null;
const normalized = raw.replace(/\./g, '-').replace(/\//g, '-');
const match = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
if (match) {
  const [, year, month, day] = match.map(Number);
  const parsed = new Date(0);
  parsed.setUTCFullYear(year, month - 1, day); parsed.setUTCHours(0,0,0,0);
  if (year >= 1 && parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day) {
    return `${String(year).padStart(4,'0')}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
  }
}
return null;
}

function normalizeMemberImportPhone(value) {
const digits = String(value ?? '').replace(/\D/g, '');
if (!digits) return '';
const fixed = digits.length === 10 && !digits.startsWith('0') ? `0${digits}` : digits;
if (fixed.length === 11) return `${fixed.slice(0,3)}-${fixed.slice(3,7)}-${fixed.slice(7)}`;
if (fixed.length === 10) return `${fixed.slice(0,3)}-${fixed.slice(3,6)}-${fixed.slice(6)}`;
return fixed;
}

function normalizeMemberImportRow(row, index) {
const pick = (...keys) => {
  for (const key of keys) {
    if (row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== '') {
      return row[key];
    }
  }
  return '';
};

const joinDateRaw = pick('가입일', 'join_date');
const capitalRaw = pick('납입출자금', '출자금', '출자금액', 'capital_amount');
const capitalDateRaw = pick('출자금 납입일', '납입일', '출자금납입일', 'capital_date');
const capitalText = String(capitalRaw).trim();
const capitalAmount = capitalText === '' ? null : /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(capitalText) ? Number(capitalText.replace(/,/g,'')) : NaN;
const memberType = String(pick('유형', 'member_type')).trim();
const status = String(pick('상태', 'status')).trim();
const isGroup = memberType === '단체';
const rrnRaw = pick('주민등록번호', '주민번호', 'rrn');
const businessRaw = pick('사업자번호', '사업자등록번호', '고유번호', '사업자·고유번호', 'business_number');
const corpRaw = pick('법인번호', '법인등록번호', 'corp_number');
const phoneRaw = String(pick('연락처', '전화번호', 'phone')).trim();
const referrerRaw = pick('추천인 조합원번호');
const referrerNumber = typeof referrerRaw === 'string' ? referrerRaw.trim() : '';
const name = isGroup
  ? String(pick('단체명', '법인명', '상호', '이름', 'name')).trim()
  : String(pick('이름', '성명', 'name', '단체명')).trim();
const rrn = normalizeRrnDisplay(rrnRaw);
const businessNumber = normalizeBusinessNumberDisplay(businessRaw);
const corpNumber = normalizeCorpNumberDisplay(corpRaw);
const identifierDisplay = isGroup
  ? (businessNumber || corpNumber || '-')
  : maskRrnDisplay(rrn);
const normalized = {
  rowNo: Number.isInteger(row.__rowNum__) ? row.__rowNum__ + 1 : index + 2,
  source_row: { ...row },
  name,
  email: String(pick('이메일', 'email')).trim(),
  phone: normalizeMemberImportPhone(phoneRaw),
  birth_date: null,
  member_type: memberType,
  status,
  address: String(pick('주소', 'address')).trim(),
  member_id: String(pick('조합원번호', 'member_id')).trim(),
  join_category: String(pick('가입구분', 'join_category')).trim(),
  join_date: normalizeMemberImportDate(joinDateRaw),
  capital_amount: capitalAmount,
  capital_date: normalizeMemberImportDate(capitalDateRaw),
  admin_memo: String(pick('관리메모', '비고', 'admin_memo')).trim(),
  rrn,
  business_number: businessNumber,
  corp_number: corpNumber,
  representative_name: isGroup ? String(pick('대표자명', '대표자', 'representative_name')).trim() : '',
  contact_name: isGroup ? String(pick('담당자명', '담당자', 'contact_name')).trim() : '',
  contact_position: isGroup ? String(pick('담당자 직함', '담당자 직함/역할', '담당자 역할', 'contact_position')).trim() : '',
  ...(referrerNumber ? {referrer_number:referrerNumber} : {}),
  identifier_display: identifierDisplay
};

const errors = [];
if (String(referrerRaw).trim()) {
  if (!canManageHcrecReferralWorkspace()) errors.push('추천인 입력을 사용할 수 없습니다.');
  else if (typeof referrerRaw !== 'string' || referrerNumber.length > 100 || /[\x00-\x1f\x7f]/.test(referrerNumber))
    errors.push('추천인 조합원번호를 텍스트로, 한 명만 입력하세요.');
}
if (!normalized.name) errors.push(isGroup ? '단체명 누락' : '이름 누락');
if (normalized.email && (normalized.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized.email))) errors.push('이메일 형식 오류');
if (!normalized.member_type) errors.push('유형 누락');
else if (!['개인', '단체'].includes(normalized.member_type)) errors.push('유형 오류');
if (normalized.status && !['정상', '승인대기', '탈퇴', '제명'].includes(normalized.status)) errors.push('상태 오류');
if (String(joinDateRaw).trim() && !normalized.join_date) errors.push('가입일 형식 오류');
if (capitalAmount !== null && (!Number.isSafeInteger(capitalAmount) || capitalAmount < 0)) errors.push('출자금 형식 오류');
if (String(capitalDateRaw).trim() && (!normalized.capital_date || normalized.capital_date < '1900-01-01' || normalized.capital_date > getAdminMemberKstDateString())) errors.push('출자금 납입일 형식 오류');
if (Number.isSafeInteger(capitalAmount) && capitalAmount > 0 && !String(capitalDateRaw).trim()) errors.push('출자금 납입일 누락');
if (String(capitalDateRaw).trim() && !(Number.isSafeInteger(capitalAmount) && capitalAmount > 0)) errors.push('납입일에 맞는 출자금 확인 필요');
if (normalized.name.length > 100 || /[\x00-\x1f\x7f]/.test(normalized.name)) errors.push('이름·단체명 형식 오류');
if (!isGroup && /[0-9]/.test(normalized.name)) errors.push('이름 형식 오류');
if (String(rrnRaw).trim() && (isGroup || !/^[0-9 -]+$/.test(String(rrnRaw)) || !normalized.rrn)) errors.push('주민번호 형식 오류');
if (String(businessRaw).trim() && (!isGroup || !/^[0-9 -]+$/.test(String(businessRaw)) || !normalized.business_number)) errors.push('사업자번호 형식 오류');
if (String(corpRaw).trim() && (!isGroup || !/^[0-9 -]+$/.test(String(corpRaw)) || !normalized.corp_number)) errors.push('법인번호 형식 오류');
if (phoneRaw && (!/^[0-9 ()+.-]+$/.test(phoneRaw) || !/^0[0-9]{8,10}$/.test(normalized.phone.replace(/\D/g,'')))) errors.push('연락처 형식 오류');
for (const field of ['representative_name','contact_name','contact_position']) {
  if (normalized[field].length > 100 || /[\x00-\x1f\x7f]/.test(normalized[field])) errors.push('담당 정보 형식 오류');
}

normalized.errors = errors;
normalized.valid = errors.length === 0;
return normalized;
}

async function applyMemberImportDuplicateChecks(rows, current = () => true) {
if (!current()) return false;
rows.forEach((row) => {
  row.errors = Array.isArray(row.errors) ? row.errors.filter((msg) => !/^(중복|추천인 확인:)/.test(String(msg))) : [];
  row.valid = row.errors.length === 0;
});

const baseValidRows = rows.filter((row) => row.valid);
const emailCounts = new Map();
const memberIdCounts = new Map();
const rrnCounts = new Map();
const businessCounts = new Map();
const corpCounts = new Map();
const duplicateMessage = (row, key, label) => {
  const normalize = value => key === 'email' ? String(value || '').trim().toLowerCase()
    : ['rrn','business_number','corp_number'].includes(key) ? String(value || '').replace(/[ -]/g,'') : String(value || '').trim();
  const value = normalize(row[key]);
  const rowNumbers = baseValidRows.filter(other => value && normalize(other[key]) === value).map(other => other.rowNo);
  return `중복 ${label}(파일): ${rowNumbers.join('·')}행`;
};

baseValidRows.forEach((row) => {
  const emailKey = String(row.email || '').trim().toLowerCase();
  const memberIdKey = String(row.member_id || '').trim();
  const rrnKey = String(row.rrn || '').trim();
  const businessKey = String(row.business_number || '').trim();
  const corpKey = String(row.corp_number || '').trim();
  if (emailKey) emailCounts.set(emailKey, (emailCounts.get(emailKey) || 0) + 1);
  if (memberIdKey) memberIdCounts.set(memberIdKey, (memberIdCounts.get(memberIdKey) || 0) + 1);
  if (rrnKey) rrnCounts.set(rrnKey, (rrnCounts.get(rrnKey) || 0) + 1);
  if (businessKey) businessCounts.set(businessKey, (businessCounts.get(businessKey) || 0) + 1);
  if (corpKey) corpCounts.set(corpKey, (corpCounts.get(corpKey) || 0) + 1);
});

baseValidRows.forEach((row) => {
  const emailKey = String(row.email || '').trim().toLowerCase();
  const memberIdKey = String(row.member_id || '').trim();
  const rrnKey = String(row.rrn || '').trim();
  const businessKey = String(row.business_number || '').trim();
  const corpKey = String(row.corp_number || '').trim();
  if (emailKey && (emailCounts.get(emailKey) || 0) > 1) row.errors.push(duplicateMessage(row,'email','이메일'));
  if (memberIdKey && (memberIdCounts.get(memberIdKey) || 0) > 1) row.errors.push(duplicateMessage(row,'member_id','조합원번호'));
  if (rrnKey && (rrnCounts.get(rrnKey) || 0) > 1) row.errors.push(duplicateMessage(row,'rrn','주민번호'));
  if (businessKey && (businessCounts.get(businessKey) || 0) > 1) row.errors.push(duplicateMessage(row,'business_number','사업자번호'));
  if (corpKey && (corpCounts.get(corpKey) || 0) > 1) row.errors.push(duplicateMessage(row,'corp_number','법인번호'));
  row.valid = row.errors.length === 0;
});

const emails = [...new Set(baseValidRows.map((row) => String(row.email || '').trim()).filter(Boolean))];
const memberIds = [...new Set(baseValidRows.map((row) => String(row.member_id || '').trim()).filter(Boolean))];
const businessNumbers = [...new Set(baseValidRows.map((row) => String(row.business_number || '').trim()).filter(Boolean))];
const corpNumbers = [...new Set(baseValidRows.map((row) => String(row.corp_number || '').trim()).filter(Boolean))];

if (emails.length > 0) {
  const { data, error } = await scopeAdminTenant(
    _supabase.from('coop_members').select('email').in('email', emails)
  );
  if (!current()) return false;
  if (error) throw error;
  const existingEmails = new Set((data || []).map((item) => String(item.email || '').trim().toLowerCase()).filter(Boolean));
  rows.forEach((row) => {
    const emailKey = String(row.email || '').trim().toLowerCase();
    if (emailKey && existingEmails.has(emailKey)) row.errors.push('중복 이메일(DB)');
    row.valid = row.errors.length === 0;
  });
}

if (memberIds.length > 0) {
  const { data, error } = await scopeAdminTenant(
    _supabase.from('coop_members').select('member_id').in('member_id', memberIds)
  );
  if (!current()) return false;
  if (error) throw error;
  const existingMemberIds = new Set((data || []).map((item) => String(item.member_id || '').trim()).filter(Boolean));
  rows.forEach((row) => {
    const memberIdKey = String(row.member_id || '').trim();
    if (memberIdKey && existingMemberIds.has(memberIdKey)) row.errors.push('중복 조합원번호(DB)');
    row.valid = row.errors.length === 0;
  });
}

if (businessNumbers.length > 0) {
  const { data, error } = await scopeAdminTenant(
    _supabase.from('coop_members').select('business_number').in('business_number', businessNumbers)
  );
  if (!current()) return false;
  if (error) throw error;
  const existingBusinessNumbers = new Set((data || []).map((item) => String(item.business_number || '').trim()).filter(Boolean));
  rows.forEach((row) => {
    const businessKey = String(row.business_number || '').trim();
    if (businessKey && existingBusinessNumbers.has(businessKey)) row.errors.push('중복 사업자번호(DB)');
    row.valid = row.errors.length === 0;
  });
}

if (corpNumbers.length > 0) {
  const { data, error } = await scopeAdminTenant(
    _supabase.from('coop_members').select('corp_number').in('corp_number', corpNumbers)
  );
  if (!current()) return false;
  if (error) throw error;
  const existingCorpNumbers = new Set((data || []).map((item) => String(item.corp_number || '').trim()).filter(Boolean));
  rows.forEach((row) => {
    const corpKey = String(row.corp_number || '').trim();
    if (corpKey && existingCorpNumbers.has(corpKey)) row.errors.push('중복 법인번호(DB)');
    row.valid = row.errors.length === 0;
  });
}
const withReferral = rows.filter(row => row.valid && row.referrer_number);
if (withReferral.length && withReferral.length <= 500) {
  const members = memberImportPayload(withReferral).map(({capital_amount, capital_date, ...row}) => row);
  const {data,error} = await _supabase.rpc('member_workbook_admin', {
    p_action:'preview',p_coop_id:g_adminMemberRuntime.coop_id,p_data:{members,payments:[]},p_request_key:null
  });
  if (!current()) return false;
  if (error || !Array.isArray(data?.members) || data.members.length !== withReferral.length) throw Error('MEMBER_REFERRALS_UNCONFIRMED');
  const review = new Map(data.members.map(r => [r.row_no,r]));
  for (const row of withReferral) {
    const result = review.get(row.rowNo);
    if (!result) throw Error('MEMBER_REFERRALS_UNCONFIRMED');
    if (result.status !== 'ready') {
      row.errors.push('추천인 확인: ' + (result.reason || '추천인 조합원번호를 확인하세요.'));
      row.valid = false;
    }
  }
}
return current();
}

function renderMemberImportPreview() {
const preview = document.getElementById('member-import-preview');
const tbody = document.getElementById('member-import-tbody');
const count = document.getElementById('member-import-count');
const summary = document.getElementById('member-import-summary');
const filter = document.getElementById('member-import-filter');
if (!tbody || !preview || !count || !summary || !filter) return;
const showReferral = canManageHcrecReferralWorkspace();
const referralHead = document.getElementById('member-import-referral-head');
if (referralHead) referralHead.hidden = !showReferral;
const showGroupTax = g_member_import_rows.some(row => row.member_type === '단체');
const withholdingHead = document.getElementById('member-import-withholding-head');
if (withholdingHead) withholdingHead.hidden = !showGroupTax;
const examples = g_member_import_state?.examples || [];

const filteredRows = g_member_import_rows.filter((row) => {
  if (filter.value === 'valid') return row.valid;
  if (filter.value === 'invalid') return !row.valid || !!row.server_error;
  return true;
});

const getMemberImportErrorBadgeClass = (message) => {
  const text = String(message || '');
  if (text.includes('누락')) return 'bg-warning text-dark';
  if (text.includes('(파일)')) return 'bg-info text-dark';
  if (text.includes('(DB)')) return 'bg-secondary';
  if (text.includes('형식 오류')) return 'bg-danger';
  if (text.includes('유형 오류') || text.includes('상태 오류')) return 'bg-danger';
  return 'bg-danger';
};

tbody.innerHTML = '';
if (filter.value === 'all') window.MemberImportExamples?.append(tbody,examples,10+Number(showReferral)+Number(showGroupTax));
filteredRows.slice(0, 10).forEach((row) => {
  const errorBadges = [...row.errors, ...(row.server_error ? [row.server_error] : [])].map((message) => `<span class="badge ${getMemberImportErrorBadgeClass(message)} me-1 mb-1">${escapeHtml(message)}</span>`).join('');
  const tr = document.createElement('tr');
  tr.innerHTML = `
    <td>${row.rowNo}</td>
    <td>${escapeHtml(row.name || '-')}</td>
    <td>${escapeHtml(row.email || '-')}</td>
    <td>${escapeHtml(row.member_type || '-')}</td>
    <td>${escapeHtml(row.identifier_display || '-')}</td>
    ${showGroupTax ? '<td class="small text-muted">' + (row.member_type === '단체' ? escapeHtml(dividendBusinessNumberHint(row.business_number)) : '—') + '</td>' : ''}
    <td>${row.member_type === '단체' ? `${escapeHtml(row.representative_name || '-')}<br><span class="small text-muted">${escapeHtml(row.contact_name || '-')} · ${escapeHtml(row.contact_position || '-')}</span>` : '-'}</td>
    <td>${escapeHtml(row.status || '-')}</td>
    <td>${escapeHtml(row.join_date || '-')}</td>
    <td>${Number.isSafeInteger(row.capital_amount) ? row.capital_amount.toLocaleString('ko-KR')+'원' : row.capital_amount === null || row.capital_amount === undefined ? '-' : '확인 필요'}<br><span class="small text-muted">${escapeHtml(row.capital_date || '-')}</span></td>
    ${showReferral ? '<td>' + escapeHtml(row.referrer_number || '-') + '</td>' : ''}
    <td>${row.valid && !row.server_error ? '<span class="badge bg-success">정상</span>' : errorBadges}</td>
  `;
  tbody.appendChild(tr);
});

const validCount = g_member_import_rows.filter((row) => row.valid).length;
const invalidCount = g_member_import_rows.filter((row) => !row.valid || row.server_error).length;
const requiredMissingCount = g_member_import_rows.filter((row) => row.errors.some((msg) => String(msg).includes('누락'))).length;
const formatErrorCount = g_member_import_rows.filter((row) => row.errors.some((msg) => String(msg).includes('형식 오류') || String(msg).includes('유형 오류') || String(msg).includes('상태 오류'))).length;
const fileDupCount = g_member_import_rows.filter((row) => row.errors.some((msg) => String(msg).includes('(파일)'))).length;
const dbDupCount = g_member_import_rows.filter((row) => row.errors.some((msg) => String(msg).includes('(DB)'))).length;
count.textContent = `총 ${g_member_import_rows.length}건 / 등록 가능 ${validCount}건`;
summary.textContent = `검사 요약: 필수 누락 ${requiredMissingCount}건 / 형식 오류 ${formatErrorCount}건 / 파일 중복 ${fileDupCount}건 / 기존 조합원 ${dbDupCount}건 / 오류·중복 ${invalidCount}건` +
    (examples.length ? ' · ' + window.MemberImportExamples.summary(examples.length) : '');
preview.style.display = 'block';
syncMemberImportUi();
}

async function downloadMemberImportFailedRows() {
const state = g_member_import_state;
if (!isCurrentMemberImport(state, state?.revision, true)) return;
const revision = state.revision;
    if (!(await ensureAdminMemberSpreadsheetReady())) return;
if (!isCurrentMemberImport(state, revision, true)) return;
const failedRows = g_member_import_rows.filter((row) => !row.valid || !!row.server_error);
if (failedRows.length === 0) {
  return myAlert('내려받을 실패 행이 없습니다.', 'warning');
}

const rows = failedRows.map((row) => ({
  유형: row.source_row?.['유형'] ?? row.member_type ?? '',
  이름: row.source_row?.['이름'] ?? row.name ?? '',
  단체명: row.source_row?.['단체명'] ?? '',
  주민등록번호: row.source_row?.['주민등록번호'] ?? row.rrn ?? '',
  이메일: row.source_row?.['이메일'] ?? row.email ?? '',
  연락처: row.source_row?.['연락처'] ?? row.phone ?? '',
  사업자번호: row.source_row?.['사업자번호'] ?? row.business_number ?? '',
  법인번호: row.source_row?.['법인번호'] ?? row.corp_number ?? '',
  상태: row.source_row?.['상태'] ?? row.status ?? '',
  주소: row.source_row?.['주소'] ?? row.address ?? '',
  조합원번호: row.source_row?.['조합원번호'] ?? row.member_id ?? '',
  가입구분: row.source_row?.['가입구분'] ?? row.join_category ?? '',
  가입일: row.source_row?.['가입일'] ?? row.join_date ?? '',
  관리메모: row.source_row?.['관리메모'] ?? row.admin_memo ?? '',
  대표자명: row.source_row?.['대표자명'] ?? row.representative_name ?? '',
  담당자명: row.source_row?.['담당자명'] ?? row.contact_name ?? '',
  '담당자 직함': row.source_row?.['담당자 직함'] ?? row.contact_position ?? '',
  납입출자금: row.source_row?.['납입출자금'] ?? row.source_row?.['출자금'] ?? row.source_row?.['출자금액'] ?? row.source_row?.capital_amount ?? row.capital_amount ?? '',
  '출자금 납입일': row.source_row?.['출자금 납입일'] ?? row.source_row?.['납입일'] ?? row.source_row?.['출자금납입일'] ?? row.source_row?.capital_date ?? row.capital_date ?? '',
  ...(canManageHcrecReferralWorkspace() ? {'추천인 조합원번호':row.source_row?.['추천인 조합원번호'] ?? ''} : {}),
  오류사유: [...row.errors, ...(row.server_error ? [row.server_error] : [])].join(', ')
}));

const ws = XLSX.utils.json_to_sheet(rows);
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, '실패행');
XLSX.writeFile(wb, '조합원_등록_실패행.xlsx');
}

async function readMemberImportExcel(input) {
const state = g_member_import_state;
const file = input?.files?.[0];
if (!file || !isCurrentMemberImport(state, state?.revision, true)
    || ['preparing','confirming','saving','unknown'].includes(state.phase)) return;
const revision = ++state.revision;
state.file = file;
state.phase = 'reading';
state.examples = [];
state.message = '파일을 읽고 있습니다.';
state.attempt = null;
g_member_import_rows = [];
g_member_import_request_key = null;
document.getElementById('member-import-preview').style.display = 'none';
syncMemberImportUi();
const current = () => isCurrentMemberImport(state, revision, true) && state.file === file
    && input.isConnected && input.files?.[0] === file;
const failed = message => {
    if (!current()) return;
    state.phase = g_member_import_rows.length ? 'check_failed' : 'file_pending';
    state.message = message;
    syncMemberImportUi();
};
try {
const [spreadsheetReady] = await Promise.all([
    ensureAdminMemberSpreadsheetReady(), window.AdminMemberAssets.ensureMemberImportExamples()
]);
if (!spreadsheetReady) return failed('파일 도구를 불러오지 못했습니다. 다시 시도해 주세요.');
if (!current()) return;
const reader = new FileReader();
reader.onload = async function(e) {
  if (!current()) return;
  try {
  const data = new Uint8Array(e.target.result);
  const workbook = XLSX.read(data, { type: 'array' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const json = XLSX.utils.sheet_to_json(sheet, { defval: '' });

  if (!json.length) {
    return failed('데이터가 없는 엑셀입니다. 다른 파일을 선택해 주세요.');
  }
  if (!current()) return;
  const range = XLSX.utils.decode_range(sheet['!ref']);
  const referralColumns = [];
  for (let c = range.s.c; c <= range.e.c; c++) {
    if (sheet[XLSX.utils.encode_cell({r:range.s.r,c})]?.v === '추천인 조합원번호') referralColumns.push(c);
  }
  if (referralColumns.length > 1) return failed('추천인 조합원번호 열은 한 개만 사용하세요.');
  const split = window.MemberImportExamples.split(json);
  state.examples = split.samples;
  g_member_import_rows = split.real.map((row, index) => {
    const normalized = normalizeMemberImportRow(row, index);
    if (referralColumns.length && sheet[XLSX.utils.encode_cell({r:normalized.rowNo-1,c:referralColumns[0]})]?.f) {
      normalized.errors.push('추천인 조합원번호는 수식 대신 값을 입력하세요.');
      normalized.valid = false;
    }
    return normalized;
  })
    .filter(row => Object.values(row.source_row).some(value => String(value ?? '').trim() !== ''));
  if (!g_member_import_rows.length) {
    if (!state.examples.length) return failed('데이터가 없는 엑셀입니다. 다른 파일을 선택해 주세요.');
    state.phase = 'ready';
    state.message = '등록할 자료가 없습니다.';
    state.file = null; input.value = '';
    window.ErpWorkspaceResume?.checkpoint(input);
    renderMemberImportPreview();return;
  }
  await recheckMemberImportRows(state, revision);
  } catch (_) {
    failed('엑셀 파일을 읽지 못했습니다. 파일을 확인한 뒤 다시 시도해 주세요.');
  }
};
reader.onerror = () => failed('파일을 읽지 못했습니다. 다시 시도해 주세요.');
reader.onabort = () => failed('파일 읽기가 중단됐습니다. 다시 시도해 주세요.');
reader.readAsArrayBuffer(file);
} catch (_) { failed('파일을 읽지 못했습니다. 다시 시도해 주세요.'); }
}

async function recheckMemberImportRows(state, revision, preparing = false) {
const current = () => isCurrentMemberImport(state, revision, true);
if (!current()) return false;
const rows = g_member_import_rows.map(row => ({...row, errors:[...row.errors]}));
state.phase = preparing ? 'preparing' : 'checking';
state.message = '등록 내용을 확인하고 있습니다.';
syncMemberImportUi();
try {
    const checked = await applyMemberImportDuplicateChecks(rows, current);
    if (!current() || checked === false) return false;
    g_member_import_rows = rows;
    state.phase = 'ready';
    state.message = '작성 중';
    renderMemberImportPreview();
    return true;
} catch (_) {
    if (!current()) return false;
    state.phase = 'check_failed';
    state.message = '중복 검사를 완료하지 못했습니다. 다시 검사해 주세요.';
    renderMemberImportPreview();
    return false;
}
}

async function retryMemberImportCheck() {
const state = g_member_import_state;
if (!isCurrentMemberImport(state, state?.revision, true)
    || !['check_failed','file_pending'].includes(state.phase)) return;
if (!g_member_import_rows.length) return readMemberImportExcel(document.getElementById('member-import-file'));
return recheckMemberImportRows(state, ++state.revision);
}

function memberImportPayload(rows) {
return rows.map(row => ({
    row_no:row.rowNo, name:row.name, email:row.email, phone:row.phone || null,
    birth_date:row.birth_date || null, member_type:row.member_type, status:row.status || null,
    address:row.address || null, member_id:row.member_id || null, join_category:row.join_category || null,
    admin_memo:row.admin_memo || null, rrn:row.member_type === '개인' ? row.rrn || null : null,
    business_number:row.member_type === '단체' ? row.business_number || null : null,
    corp_number:row.member_type === '단체' ? row.corp_number || null : null,
    representative_name:row.member_type === '단체' ? row.representative_name || null : null,
    contact_name:row.member_type === '단체' ? row.contact_name || null : null,
    contact_position:row.member_type === '단체' ? row.contact_position || null : null,
    join_date:row.join_date || null,
    ...(row.referrer_number ? {referrer_number:row.referrer_number} : {}),
    ...(row.capital_amount === null || row.capital_amount === undefined ? {} : {capital_amount:row.capital_amount}),
    ...(row.capital_date ? {capital_date:row.capital_date} : {})
}));
}

async function submitMemberImportBatch() {
const state = g_member_import_state;
if (!isCurrentMemberImport(state, state?.revision, true)
    || !['ready','unknown'].includes(state.phase)) return;
const revision = state.revision;
if (!g_member_import_rows.length) return myAlert('업로드된 데이터가 없습니다.', 'warning');
if (!state.attempt && !(await recheckMemberImportRows(state, revision, true))) return;
if (!isCurrentMemberImport(state, revision, true)) return;
const validRows = g_member_import_rows.filter((row) => row.valid);
if (!validRows.length) return myAlert('등록 가능한 행이 없습니다.', 'warning');
if (validRows.length > 500) return myAlert('한 번에 등록할 수 있는 최대 건수는 500건입니다.', 'warning');
const attempt = state.attempt || {key:createAdminBatchRequestKey('member-import'), payload:memberImportPayload(validRows)};
const token = {accepted:false};
state.confirmation = token;
state.phase = 'confirming';
syncMemberImportUi();
myConfirm(state.attempt ? '이전 등록 요청의 결과를 다시 확인할까요?' : `${validRows.length}건을 등록할까요?`, async () => {
  token.accepted = true;
  if (!isCurrentMemberImport(state, revision, true) || state.confirmation !== token || state.phase !== 'confirming') return;
  state.phase = 'saving';
  syncMemberImportUi();
  let sent = false;
  try {
    const identity = await _supabase.auth.getUser();
    if (identity.error || identity.data?.user?.id !== adminCertificateAuthId) throw new Error('IMPORT_AUTH_CHECK_FAILED');
    const gate = await window.ErpRuntimeGuard.enforce(_supabase, {moduleKey:'member_admin',moduleLabel:'조합원 관리',redirectUrl:'index.html'});
    if (!gate.ok || String(gate.runtime?.coop_id || '') !== String(g_adminMemberRuntime?.coop_id || '')
        || !isCurrentMemberImport(state, revision, true) || state.confirmation !== token) throw new Error('IMPORT_ACCESS_CHECK_FAILED');
    state.attempt = attempt;
    g_member_import_request_key = attempt.key;
    sent = true;
    const {data:result, error} = await _supabase.rpc('create_members_secure_batch', {
        p_request_key:attempt.key, p_rows:attempt.payload
    });
    if (!isCurrentMemberImport(state, revision)) return;
    if (error?.code === '42501' || error?.code === '22023') {
        const rejected = new Error('IMPORT_REQUEST_REJECTED');
        rejected.importRejected = true;
        throw rejected;
    }
    const expected = new Set(attempt.payload.map(row => row.row_no));
    const items = Array.isArray(result?.items) ? result.items : [];
    if (error || items.length !== expected.size || new Set(items.map(item => item?.row_no)).size !== expected.size
        || items.some(item => !expected.has(item?.row_no) || typeof item.ok !== 'boolean')
        || Number(result?.success_count) !== items.filter(item => item.ok).length
        || Number(result?.failure_count) !== items.filter(item => !item.ok).length
        || (result.request_key && result.request_key !== attempt.key)) throw new Error('IMPORT_RESULT_UNCONFIRMED');
    const successful = new Set(items.filter(item => item.ok).map(item => item.row_no));
    const failed = new Map(items.filter(item => !item.ok).map(item => [item.row_no, item.hint || item.message || '등록에 실패했습니다. 다시 시도해 주세요.']));
    g_member_import_rows = g_member_import_rows.filter(row => !successful.has(row.rowNo));
    g_member_import_rows.forEach(row => { if (failed.has(row.rowNo)) row.server_error = String(failed.get(row.rowNo)); });
    state.attempt = null;
    g_member_import_request_key = null;
    state.phase = 'ready';
    state.message = `등록 완료 ${successful.size}건 · 남은 ${g_member_import_rows.length}건`;
    renderMemberImportPreview();
    if (!g_member_import_rows.length) {
        state.file = null;
        const input = document.getElementById('member-import-file');
        input.value = '';
        window.ErpWorkspaceResume?.checkpoint(input);
    }
    if (isCurrentMemberImport(state, revision, true)) myAlert(`등록 완료: ${successful.size}건\n실패·검토 필요: ${g_member_import_rows.length}건`);
    if (successful.size) {
        // A list refresh failure must not turn a confirmed registration into an unknown write.
        void Promise.resolve().then(() => fetchMembers()).catch(() => {
            if (isCurrentMemberImport(state, revision)) {
                state.message += ' · 목록은 새로고침해 주세요.';
                syncMemberImportUi();
            }
        });
    }
  } catch (error) {
    if (!isCurrentMemberImport(state, revision)) return;
    if (error.importRejected) { state.attempt = null; g_member_import_request_key = null; }
    state.phase = error.importRejected ? 'ready' : sent || state.attempt ? 'unknown' : 'ready';
    state.message = error.importRejected ? '등록 권한과 입력값을 다시 확인해 주세요.' : state.phase === 'unknown'
        ? '등록 결과를 확인하지 못했습니다. 결과를 다시 확인해 주세요.'
        : '로그인과 등록 권한을 확인하지 못했습니다. 다시 시도해 주세요.';
    if (isCurrentMemberImport(state, revision, true)) myAlert(state.message, 'warning');
  } finally {
    if (g_member_import_state === state) {
        state.confirmation = null;
        syncMemberImportUi();
    }
  }
});
document.getElementById('customConfirmModal')?.addEventListener('hidden.bs.modal', () => {
    queueMicrotask(() => {
        if (!token.accepted && g_member_import_state === state && state.confirmation === token) {
            state.confirmation = null;
            state.phase = state.attempt ? 'unknown' : 'ready';
            syncMemberImportUi();
        }
    });
}, {once:true});
}

// [수정] 엑셀 다운로드 (보안 모드 RPC 연동 및 로그 기록)
let memberExcelExportAttempt = null;
function isCurrentMemberExcelExport(attempt) {
    return memberExcelExportAttempt === attempt && !attempt.cancelled
      && g_adminMemberRuntime === attempt.runtime && g_adminMemberRuntime?.coop_id === attempt.coopId
      && adminCertificateAuthId === attempt.authId && getSelectedExcelOption() === attempt.type
      && getMemberExportCutoffDate() === attempt.cutoffDate
      && (attempt.type !== 'secret' || document.getElementById('decryptKey')?.value === attempt.pin)
      && document.getElementById('excelModal')?.classList.contains('show') && !window.frameElement?.hidden;
}
function finishMemberExcelExport(attempt) {
    attempt.releaseLoading();
    if (memberExcelExportAttempt === attempt) memberExcelExportAttempt = null;
    attempt.cancelled = true;
    attempt.controllers.forEach(controller => controller.abort());
    attempt.pin = '';
}
function cancelMemberExcelExport() {
    if (memberExcelExportAttempt) finishMemberExcelExport(memberExcelExportAttempt);
}
function beginMemberExcelExport() {
    const modal=document.getElementById('excelModal');
    if (!modal?.classList.contains('show') || window.frameElement?.hidden) return null;
    if (modal.dataset.memberExportPreparation && (modal.dataset.memberExportPreparation !== 'ready'
        || !isCurrentMemberExportPreparation(memberExportPreparation))) return null;
    if(!modal.dataset.excelReadBound){
        modal.addEventListener('hide.bs.modal',cancelMemberExcelExport);
        const changed=event=>{
            if(event.target.matches('input[name="excelOption"],#memberExportCutoffDate,#memberExportReportYear,#decryptKey')) cancelMemberExcelExport();
        };
        modal.addEventListener('input',changed);
        modal.addEventListener('change',changed);
        window.addEventListener('pagehide',cancelMemberExcelExport);
        if(window.frameElement) new MutationObserver(cancelMemberExcelExport).observe(window.frameElement,{attributes:true,attributeFilter:['hidden']});
        modal.dataset.excelReadBound='1';
    }
    if(memberExcelExportAttempt && isCurrentMemberExcelExport(memberExcelExportAttempt)) return null;
    cancelMemberExcelExport();
    const type=getSelectedExcelOption();
    const attempt={runtime:g_adminMemberRuntime,coopId:g_adminMemberRuntime?.coop_id,authId:adminCertificateAuthId,
      type,cutoffDate:getMemberExportCutoffDate(),pin:type==='secret' ? document.getElementById('decryptKey')?.value || '' : '',
      cancelled:false,controllers:new Set(),loading:true};
    attempt.releaseLoading=()=>{
        if(!attempt.loading)return;
        attempt.loading=false;
        if(memberExcelExportAttempt===attempt)showLoading(false);
    };
    memberExcelExportAttempt=attempt;showLoading(true);
    return attempt;
}
async function readMemberExcelExport(attempt,read) {
    if(!isCurrentMemberExcelExport(attempt))throw new Error('MEMBER_EXPORT_CANCELLED');
    const controller=new AbortController();attempt.controllers.add(controller);
    let timer,onAbort;
    try {
        const result=await Promise.race([
            Promise.resolve().then(()=>{
                if(!isCurrentMemberExcelExport(attempt))throw new Error('MEMBER_EXPORT_CANCELLED');
                return read(controller.signal);
            }),
            new Promise((_,reject)=>{
                onAbort=()=>reject(new Error('MEMBER_EXPORT_CANCELLED'));
                controller.signal.addEventListener('abort',onAbort,{once:true});
                timer=setTimeout(()=>{reject(new Error('MEMBER_EXPORT_READ_TIMEOUT'));controller.abort();},15000);
            })
        ]);
        if(!isCurrentMemberExcelExport(attempt))throw new Error('MEMBER_EXPORT_CANCELLED');
        return result;
    } finally {
        clearTimeout(timer);controller.signal.removeEventListener('abort',onAbort);attempt.controllers.delete(controller);
    }
}
async function verifyMemberExcelExportAccess(attempt) {
    const identity=await readMemberExcelExport(attempt,()=>_supabase.auth.getUser());
    if(identity.error||!attempt.authId||identity.data?.user?.id!==attempt.authId)throw new Error('MEMBER_EXPORT_ACCESS_DENIED');
    const gate=await readMemberExcelExport(attempt,()=>window.ErpRuntimeGuard.enforce(_supabase,{moduleKey:'member_admin',moduleLabel:'조합원 관리',redirectUrl:'index.html'}));
    if(!gate.ok||!attempt.coopId||gate.runtime?.coop_id!==attempt.coopId)throw new Error('MEMBER_EXPORT_ACCESS_DENIED');
}
async function downloadMemberSmsExcel(attempt) {
    const current=()=>isCurrentMemberExcelExport(attempt),cutoffDate=attempt.cutoffDate;
    if (!normalizeMemberExportDateValue(cutoffDate)) return myAlert('기준일을 선택해 주세요.','warning');
    try {
        await Promise.all([verifyMemberExcelExportAccess(attempt),window.AdminMemberAssets.ensureFeature('sms')]);
        if(!current())return;
        const records=[];let cursor=null;
        for(;;){
            let query=scopeAdminTenant(_supabase.from('coop_members').select('id,name,phone')
              .or('status.is.null,status.not.in.(승인대기,탈퇴,탈퇴완료,withdrawn,withdrawal_completed)')
              .or('join_date.is.null,join_date.lte.'+cutoffDate).order('id',{ascending:true}).limit(500));
            if(cursor)query=query.gt('id',cursor);
            const {data,error}=await readMemberExcelExport(attempt,signal=>query.abortSignal(signal));
            if(!current())return;
            if(error||!Array.isArray(data))throw error||new Error('SMS_EXPORT_READ_FAILED');
            records.push(...data);
            if(data.length<500)break;
            const next=data[data.length-1]?.id;
            if(!next||next===cursor)throw new Error('SMS_EXPORT_PAGE_INVALID');
            cursor=next;
        }
        const rows=window.CoopMemberSmsExport.build(records.filter(record=>!isWithdrawnMemberExport(record) && !isTestMemberExport(record)));
        if(!current())return;
        if(!rows.length)return myAlert('문자 발송용으로 내려받을 휴대전화 번호가 없습니다.','warning');
        await verifyMemberExcelExportAccess(attempt);
        const wb=XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb,window.CoopMemberSmsExport.worksheet(XLSX,rows),'문자 발송용');
        XLSX.writeFile(wb,`조합원명부_문자발송용_${cutoffDate}.xlsx`);
        logAdminAction('export_roster', { format: 'sms', count: rows.length, cutoff: cutoffDate });
        bootstrap.Modal.getInstance(document.getElementById('excelModal'))?.hide();
    } catch (_) {
        if(current())myAlert('문자 발송용 명부를 불러오지 못했습니다. 다시 시도해 주세요.','error');
    }
}

async function downloadExcel() {
    const attempt=beginMemberExcelExport();
    if(!attempt)return;
    try {
    if (!(await readMemberExcelExport(attempt,()=>ensureAdminMemberSpreadsheetReady()))) return;
    const type = attempt.type;
    if(type==='sms')return await downloadMemberSmsExcel(attempt);
    const cutoffDate = attempt.cutoffDate;
    await verifyMemberExcelExportAccess(attempt);
    let shareUnitAmount;
    try { shareUnitAmount = (await readMemberExcelExport(attempt,()=>window.CoopMemberCapital.load(_supabase,true))).unit; }
    catch (_) { if(isCurrentMemberExcelExport(attempt))myAlert('출자 기준을 불러오지 못했습니다. 다시 시도해주세요.', 'error');return; }
    const coopName = String(g_memberExportOrgName || '').trim();
    let dataToExport = [];
    let fileName = "조합원명부_일반.xlsx";
    let exportSourceRecords = [];
    let cityMembership;

    if (!cutoffDate) {
        return myAlert(type === 'city-report' ? '시청 신고용 연도를 입력해주세요.' : '기준일을 선택해주세요.', 'warning');
    }

    if (!shareUnitAmount) {
        return myAlert('출자 1좌 금액을 입력해주세요.', 'warning');
    }


    let snapshotMap = {};
    try {
        snapshotMap = await readMemberExcelExport(attempt,signal=>fetchMemberCapitalSnapshotByDate(cutoffDate, signal));
    } catch (snapshotError) {
        if(!isCurrentMemberExcelExport(attempt))return;
        attempt.releaseLoading();
        CoopSafeLog.error("[erp/admin_member] operation failed", snapshotError);
        return myAlert('기준일 출자 내역을 끝까지 확인하지 못했습니다. 다시 시도해 주세요.', 'error');
    }

    try {
        if (type === 'city-report') {
            showCityReportMembershipReview([]);
            const city = await readMemberExcelExport(attempt,signal=>fetchCityReportMembersForExport(cutoffDate, signal));
            exportSourceRecords = city.members;
            cityMembership = city.membership;
        } else {
            exportSourceRecords = await readMemberExcelExport(attempt,signal=>fetchAllMembersForExport(signal));
        }
    } catch (memberError) {
        if(!isCurrentMemberExcelExport(attempt))return;
        attempt.releaseLoading();
        if (type === 'city-report') {
            if (memberError.cityReview) {
                showCityReportMembershipReview(memberError.cityReview);
                return;
            }
            const reason = memberError.code === '22023' && memberError.message === 'CITY_ROSTER_YEAR_NOT_ENDED'
                ? '선택한 연도가 끝난 뒤 확정 명부를 내려받을 수 있습니다.'
                : '연말 회원 여부를 끝까지 확인하지 못했습니다. 입력은 그대로 두고 다시 시도해 주세요.';
            return myAlert(reason, 'warning');
        }
        CoopSafeLog.error("[erp/admin_member] operation failed", memberError);
        return myAlert('조합원 명부를 끝까지 확인하지 못했습니다. 다시 시도해 주세요.', 'error');
    }

    // 1. 보안용 엑셀 다운로드
    if(type === 'secret') {
        const inputPin = attempt.pin;

        if (!g_memberExportSecurePinConfigured) {
            attempt.releaseLoading();
            return myAlert('보안 엑셀 PIN이 아직 설정되지 않았습니다. 먼저 PIN을 저장해주세요.', 'warning');
        }

        if (!inputPin) {
            attempt.releaseLoading();
            return myAlert('보안 엑셀 PIN을 입력해주세요.', 'warning');
        }

        const { data, error } = await readMemberExcelExport(attempt,signal=>{
            const request=_supabase.rpc('get_full_members_secure', { p_pin: inputPin });
            return request.abortSignal ? request.abortSignal(signal) : request;
        });

        if(error) {
            attempt.releaseLoading();
            CoopSafeLog.error("[erp/admin_member] operation failed", error);
            return myAlert('보안 데이터 로드 실패: ' + error.message, 'error');
        }

        await verifyMemberExcelExportAccess(attempt);
        const exportResult = buildMemberExportRows(data || [], {
            cutoffDate,
            shareUnitAmount,
            snapshotMap,
            exportType: 'secret',
            confirmedTestNumbers: new Set(exportSourceRecords.filter(record => isTestMemberExport(record))
                .map(record => String(record.member_id || '').trim()))
        });
        dataToExport = exportResult.rows;

        fileName = `조합원명부_보안_${cutoffDate}.xlsx`;

        // 로그 기록
        logAdminAction('export_roster', { format: 'secure', count: dataToExport.length, cutoff: cutoffDate });
        if (exportResult.overLimitMembers.length > 0) {
            CoopSafeLog.warn("30% 초과 조합원", exportResult.overLimitMembers);
        }

        dataToExport = exportResult.rows;
        if (exportResult.overLimitMembers.length > 0 || exportResult.missingJoinDateCount > 0) {
            attempt.releaseLoading();
            const ws = buildMemberExportWorksheet(type, dataToExport, { cutoffDate, shareUnitAmount, coopName, missingJoinDateCount: exportResult.missingJoinDateCount });
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, "명부");
            XLSX.writeFile(wb, fileName);
            document.getElementById('decryptKey').value = '';
            bootstrap.Modal.getInstance(document.getElementById('excelModal')).hide();
            const warningText = exportResult.overLimitMembers.length
                ? `기준일 ${cutoffDate} 기준 30% 초과 조합원이 있습니다: ` + exportResult.overLimitMembers.map((item) => `${item.name}(${item.ratio}%)`).join(', ') : '';
            const dateText = exportResult.missingJoinDateCount > 0
                ? `가입일이 없는 조합원 ${exportResult.missingJoinDateCount}명도 포함했습니다. 기준일 이전 가입 여부를 확인해 주세요.` : '';
            return myAlert(['다운로드되었습니다.', warningText, dateText].filter(Boolean).join('\n'), 'warning');
        }
    } else {
        // 2. 일반용/시청 신고용 엑셀 다운로드 (가입일 기준일 이하 조합원 기준)
        await verifyMemberExcelExportAccess(attempt);
        const exportResult = buildMemberExportRows(exportSourceRecords, {
            cutoffDate,
            shareUnitAmount,
            snapshotMap,
            exportType: type,
            ...(type === 'city-report' ? { cityMembership } : {})
        });
        dataToExport = exportResult.rows;
        fileName = type === 'city-report'
            ? `조합원명부_시청신고용_${cutoffDate}.xlsx`
            : `조합원명부_일반_${cutoffDate}.xlsx`;
        logAdminAction('export_roster', { format: type === 'city-report' ? 'city-report' : 'general', count: dataToExport.length, cutoff: cutoffDate });

        if (exportResult.overLimitMembers.length > 0 || exportResult.missingJoinDateCount > 0) {
            attempt.releaseLoading();
            const ws = buildMemberExportWorksheet(type, dataToExport, { cutoffDate, shareUnitAmount, coopName, missingJoinDateCount: exportResult.missingJoinDateCount });
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, "명부");
            XLSX.writeFile(wb, fileName);
            document.getElementById('decryptKey').value = '';
            bootstrap.Modal.getInstance(document.getElementById('excelModal')).hide();
            const warningText = exportResult.overLimitMembers.length
                ? `기준일 ${cutoffDate} 기준 30% 초과 조합원이 있습니다: ` + exportResult.overLimitMembers.map((item) => `${item.name}(${item.ratio}%)`).join(', ') : '';
            const dateText = exportResult.missingJoinDateCount > 0
                ? `가입일이 없는 조합원 ${exportResult.missingJoinDateCount}명도 포함했습니다. 기준일 이전 가입 여부를 확인해 주세요.` : '';
            return myAlert(['다운로드되었습니다.', warningText, dateText].filter(Boolean).join('\n'), 'warning');
        }
    }

    // 3. 엑셀 파일 생성 및 다운로드 (SheetJS)
    attempt.releaseLoading();
    const ws = buildMemberExportWorksheet(type, dataToExport, { cutoffDate, shareUnitAmount, coopName });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "명부");
    XLSX.writeFile(wb, fileName);

    // 모달 닫기 및 초기화
    document.getElementById('decryptKey').value = '';
    bootstrap.Modal.getInstance(document.getElementById('excelModal')).hide();
    } catch (_) {
        if(isCurrentMemberExcelExport(attempt))myAlert('엑셀 명부를 불러오지 못했습니다. 다시 시도해 주세요.','error');
    } finally {finishMemberExcelExport(attempt);}
}


// ================================================================
// [기능 2] 입금 매칭 (자바스크립트 엑셀 처리)
// ================================================================
async function readExcel(input) {
    const selectedFile = input.files?.[0];
    if (!selectedFile || !(await ensureAdminMemberSpreadsheetReady())) return;
    if (input.files?.[0] !== selectedFile || !input.isConnected) return;
const file = input.files[0];
if(!file) return;

const reader = new FileReader();
reader.onload = async function(e) {
const data = new Uint8Array(e.target.result);
const workbook = XLSX.read(data, {type: 'array'});
const sheet = workbook.Sheets[workbook.SheetNames[0]];
const json = XLSX.utils.sheet_to_json(sheet);

const tbody = document.getElementById('depositResultBody');
tbody.innerHTML = '';

if(json.length === 0) { tbody.innerHTML='<tr><td colspan="3">데이터가 없습니다.</td></tr>'; return; }

const depositRows = json.map(function normalizeDepositMatchRow(row) {
const rawName = row['입금자'] || row['성명'] || row['보낸분'] || row['내용'];
const rawAmount = row['입금액'] || row['금액'] || row['거래금액'];
return {
name: String(rawName || '').trim(),
amount: Number(String(rawAmount ?? '').replace(/,/g, '').trim())
};
}).filter(function keepDepositMatchRow(row) {
return row.name && Number.isFinite(row.amount);
});

const uniqueNames = [...new Set(depositRows.map(function takeDepositName(row) {
return row.name;
}))];
const membersByName = new Map();

if (uniqueNames.length > 0) {
const { data: matchedMembers, error } = await scopeAdminTenant(_supabase
.from('coop_members')
.select('id,member_id,name'))
.in('name', uniqueNames);

if (error) {
CoopSafeLog.error("입금 매칭 조합원 조회 실패:", error);
tbody.innerHTML = '<tr><td colspan="3" class="text-center text-danger py-4">조합원 정보를 불러오지 못했습니다.</td></tr>';
return;
}

(matchedMembers || []).forEach(function groupMatchedMember(member) {
const key = String(member.name || '').trim();
if (!membersByName.has(key)) membersByName.set(key, []);
membersByName.get(key).push(member);
});
}

depositRows.forEach(function renderDepositMatchRow(row) {
const matches = membersByName.get(row.name) || [];
const tr = document.createElement('tr');
const tdName = document.createElement('td');
const tdAmt = document.createElement('td');
const tdMatch = document.createElement('td');

tdName.textContent = row.name;
tdAmt.textContent = `${row.amount.toLocaleString()}원`;

if(matches.length === 1) {
const match = matches[0];
const span = document.createElement('span');
span.className = 'text-success fw-bold';
span.textContent = `${match.name} (${match.member_id})`;
tdMatch.appendChild(span);
} else if (matches.length > 1) {
const span = document.createElement('span');
span.className = 'text-warning fw-bold';
span.textContent = `동명이인 ${matches.length}명 (조합원번호 확인 필요)`;
tdMatch.appendChild(span);
} else {
const span = document.createElement('span');
span.className = 'text-danger';
span.textContent = '매칭 실패 (정보 없음)';
tdMatch.appendChild(span);
}

tr.appendChild(tdName);
tr.appendChild(tdAmt);
tr.appendChild(tdMatch);
tbody.appendChild(tr);
});
};
reader.readAsArrayBuffer(file);
}


// ================================================================
// [기능 3] 공지사항 관리
// ================================================================
// 직접 작성한 공지만 불러옵니다. 전자결재에서 승인된 공문은 공문 관리에서 다룹니다.
// List reads own their tenant, visible pane and cancellation independently of editor drafts.
const adminSiteListReads = new Map();
let adminSiteReadAccess = null, adminSiteReadAccessRequest = null;

function adminSiteReadAccessOwner() {
    const coop = g_adminMemberRuntime?.coop_id;
    return adminCertificateAuthId && coop && g_adminMemberRuntime.is_active !== false
        && ADMIN_MEMBER_PAGE_SCOPE !== 'documents_admin' && canAccessAdminMemberTab('site')
        && !window.frameElement?.hidden ? JSON.stringify([adminCertificateAuthId, coop]) : '';
}

function hasAdminSiteReadAccess(key) {
    return adminSiteReadAccess?.owner === adminSiteReadAccessOwner() && adminSiteReadAccess[key] === true;
}

function syncAdminSiteReadAccessUi() {
    const notices = hasAdminSiteReadAccess('notices'), notes = hasAdminSiteReadAccess('generation_notes');
    document.getElementById('nav-notices')?.classList.toggle('hidden', !notices);
    if (ADMIN_MEMBER_PAGE_SCOPE !== 'documents_admin') {
        document.getElementById('siteOpsCategory')?.classList.toggle('hidden', !notices);
    }
    const retry = document.getElementById('retrySiteNoticeAccess');
    if (retry) retry.hidden = !adminSiteReadAccessOwner() || adminSiteReadAccess?.failed !== true;
    for (const selector of ['[data-notice-admin]', '[data-power-generation-admin]']) {
        const allowed = selector === '[data-notice-admin]' ? notices : notes;
        document.querySelectorAll(selector).forEach(el => { el.hidden = !allowed; });
    }
    for (const [id, allowed] of [['noticeModal', notices], ['powerGenerationModal', notes]]) {
        document.querySelectorAll('#' + id + ' .modal-content > .modal-body, #' + id + ' .modal-content > .modal-footer')
            .forEach(el => el.toggleAttribute('inert', !allowed));
    }
    if (!notices) {
        cancelAdminSiteListReads(read => read.paneId === 'tab-notices');
        const list = document.getElementById('noticeListBody');
        list?.replaceChildren();
        list?.setAttribute('aria-busy', 'false');
        if (document.getElementById('tab-notices')?.classList.contains('active')) {
            setAdminListStatus('notice-list-status', adminSiteReadAccess ? 'error' : 'loading',
                adminSiteReadAccess?.failed ? '공지 열람 권한을 확인하지 못했습니다.'
                    : adminSiteReadAccess ? '미게시 공지를 열람할 권한이 없습니다.' : '공지 열람 권한을 확인하는 중입니다…');
        }
    }
    if (!notes) {
        cancelAdminSiteListReads(read => ['generation-notes', 'generation-detail'].includes(read.key));
        document.querySelectorAll('[data-generation-note]').forEach(el => { el.textContent = ''; });
        setAdminListStatus('power-generation-note-status', 'ready');
        syncPowerGenerationRetry();
    }
    const empty = document.querySelector('#powerGenerationListBody [data-generation-empty]');
    if (empty) empty.colSpan = notes ? 6 : 4;
}

function clearAdminSiteReadAccess() {
    clearPowerPanel();
    adminSiteReadAccessRequest?.controller.abort();
    adminSiteReadAccessRequest = adminSiteReadAccess = null;
    ++memberNoticeIntent;
    syncAdminSiteReadAccessUi();
}

function verifyAdminSiteReadAccess() {
    const owner = adminSiteReadAccessOwner();
    if (!owner) return Promise.resolve(false);
    if (adminSiteReadAccessRequest?.owner === owner) return adminSiteReadAccessRequest.promise;
    if (adminSiteReadAccess?.owner === owner && !adminSiteReadAccess.failed) return Promise.resolve(true);
    const request = {owner, controller:new AbortController()};
    const coop = g_adminMemberRuntime.coop_id;
    const current = () => adminSiteReadAccessRequest === request && adminSiteReadAccessOwner() === owner;
    adminSiteReadAccessRequest?.controller.abort();
    adminSiteReadAccessRequest = request;
    request.promise = (async () => {
        try {
            const {data,error} = await runAdminMemberRead(
                () => _supabase.rpc('erp_get_site_admin_read_access', {p_coop_id:coop}), request.controller.signal, 6000);
            if (!current()) return false;
            if (error || typeof data?.notices !== 'boolean' || typeof data?.generation_notes !== 'boolean') {
                throw error || new Error('SITE_READ_ACCESS_INVALID');
            }
            adminSiteReadAccess = {owner, notices:data.notices, generation_notes:data.generation_notes};
            syncAdminSiteReadAccessUi();
            if (data.generation_notes && !adminSiteListReads.has('generation-list')) void fetchAdminPowerGenerationNotes();
            return true;
        } catch (_) {
            if (!current()) return false;
            adminSiteReadAccess = {owner, failed:true};
            syncAdminSiteReadAccessUi();
            return false;
        } finally {
            if (adminSiteReadAccessRequest === request) adminSiteReadAccessRequest = null;
        }
    })();
    return request.promise;
}

async function retryAdminSiteReadAccess() {
    const retry = document.getElementById('retrySiteNoticeAccess');
    if (!retry || retry.disabled) return;
    retry.disabled = true;
    try {
        if (await verifyAdminSiteReadAccess() && adminSiteListOwner('tab-notices')) await fetchNotices();
    } finally { retry.disabled = false; }
}

function adminSiteListOwner(paneId) {
    if (!adminCertificateAuthId || !g_adminMemberRuntime?.coop_id || g_adminMemberRuntime.is_active === false
        || window.frameElement?.hidden || document.getElementById('main-system')?.classList.contains('hidden')) return '';
    const notice = paneId === 'tab-notices';
    const mainId = notice ? paneId : 'tab-site';
    const scope = notice ? 'notices' : 'site';
    if (!canAccessAdminMemberTab(scope) || !document.getElementById(mainId)?.classList.contains('active')
        || !document.getElementById(paneId)?.classList.contains('active')) return '';
    return JSON.stringify([adminCertificateAuthId,g_adminMemberRuntime.coop_id,paneId]);
}
function cancelAdminSiteListReads(predicate = () => true) {
    for (const [key,read] of adminSiteListReads) if (predicate(read)) {
        adminSiteListReads.delete(key);
        read.controller.abort();
    }
}
function beginAdminSiteListRead(key, paneId) {
    const owner = adminSiteListOwner(paneId);
    if (!owner) return null;
    cancelAdminSiteListReads(read => read.key === key);
    const read = {key,paneId,owner,runtime:g_adminMemberRuntime,controller:new AbortController()};
    adminSiteListReads.set(key,read);
    return read;
}
function isAdminSiteListReadCurrent(read) {
    return adminSiteListReads.get(read.key) === read && read.runtime === g_adminMemberRuntime
        && read.owner === adminSiteListOwner(read.paneId);
}
function finishAdminSiteListRead(read) {
    if (adminSiteListReads.get(read.key) === read) adminSiteListReads.delete(read.key);
}
function runAdminMemberRead(makeQuery, signal, timeoutMs = 10000) {
    return window.ERPReadDeadline.run(inner => window.ERPReadDeadline.query(makeQuery(), inner), {signal,timeoutMs});
}
function setAdminListStatus(id, phase, message = '') {
    const status = document.getElementById(id);
    if (!status) return;
    status.dataset.readState = phase;
    status.textContent = message;
    status.classList.toggle('text-danger',phase === 'error');
    status.classList.toggle('text-muted',phase !== 'error');
}

async function fetchNotices() {
    const tbody = document.getElementById('noticeListBody'), read = beginAdminSiteListRead('notices','tab-notices');
    if (!tbody || !read) return false;
    tbody.replaceChildren();
    tbody.setAttribute('aria-busy','true');
    setAdminListStatus('notice-list-status','loading','공지사항을 불러오는 중입니다…');
    try {
    const { data, error } = await runAdminMemberRead(() => scopeAdminTenant(
        _supabase
            .from('coop_notices')
            .select('id,title,category,status,is_members_only,created_at')
            .is('source_approval_id', null)
    ).order('created_at', { ascending: false }), read.controller.signal);

    if (!isAdminSiteListReadCurrent(read)) return false;
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error('NOTICE_LIST_INVALID');
    setAdminListStatus('notice-list-status','ready');

    if(data.length===0) {
        tbody.innerHTML='<tr><td colspan="6" class="text-center py-3">글이 없습니다.</td></tr>';
        return true;
    }

    tbody.innerHTML = data.map(n => {
        // 날짜 포맷팅 (YYYY-MM-DD)
        const dateStr = formatAdminMemberKstDate(n.created_at);
        const noticeId = String(n.id ?? '');

        const visibilityBadge = n.is_members_only
            ? '<span class="badge bg-success">조합원</span>'
            : '<span class="badge bg-secondary">전체</span>';

        return `
            <tr>
                <td>${escapeHtml(dateStr)}</td>
                <td>${escapeHtml(n.category || '')}</td>
                <td class="text-start fw-bold">${escapeHtml(n.title || '')}</td>
                <td>${visibilityBadge}</td>
                <td>${escapeHtml(n.status || '')}</td>
                <td>
                    <button class="btn btn-sm btn-light border" type="button" data-open-notice="${escapeHtml(noticeId)}">수정</button>
                    <button class="btn btn-sm btn-outline-danger ms-1" type="button" data-delete-notice="${escapeHtml(noticeId)}">삭제</button>
                </td>
            </tr>`;
    }).join('');
    tbody.querySelectorAll('[data-open-notice]').forEach((button) => {
        button.addEventListener('click', () => openNoticeModal(button.dataset.openNotice));
    });
    tbody.querySelectorAll('[data-delete-notice]').forEach((button) => {
        button.addEventListener('click', () => askDeleteNotice(button.dataset.deleteNotice));
    });
    return true;
    } catch (error) {
        if (!isAdminSiteListReadCurrent(read)) return false;
        CoopSafeLog.error('공지사항 목록 로딩 실패:', error);
        setAdminListStatus('notice-list-status','error',error?.code === 'ERP_READ_TIMEOUT'
            ? '공지 조회가 지연되고 있습니다. 공지사항 탭을 다시 눌러 주세요.'
            : '공지사항을 불러오지 못했습니다. 공지사항 탭을 다시 눌러 주세요.');
        return false;
    } finally {
        if (isAdminSiteListReadCurrent(read)) tbody.setAttribute('aria-busy','false');
        finishAdminSiteListRead(read);
    }
}

    // [신규] 공지사항 삭제 요청 함수
function askDeleteNotice(id) { return requestManagedDelete('notice',id); }

// Only these site-editor dialogs use this guard; other ERP forms are unchanged.
function bindSiteMutationModal(modal) {
    if (modal.dataset.siteMutationBound === '1') return;
    modal.addEventListener('show.bs.modal', () => { modal.dataset.siteShown = '0'; });
    modal.addEventListener('shown.bs.modal', () => { modal.dataset.siteShown = '1'; });
    modal.addEventListener('hidden.bs.modal', () => { modal.dataset.siteShown = '0'; });
    modal.addEventListener('hide.bs.modal', event => {
        if (modal.dataset.siteBusy === '1') event.preventDefault();
    });
    modal.dataset.siteMutationBound = '1';
}

function lockSiteMutationModal(id, buttonId, label) {
    const modal = document.getElementById(id);
    bindSiteMutationModal(modal);
    const button = document.getElementById(buttonId);
    const controls = Array.from(modal.querySelectorAll('input,textarea,select,button')).map(el => [el,el.disabled]);
    const oldLabel = button.textContent;
    modal.dataset.siteBusy = '1';
    controls.forEach(([el]) => { el.disabled = true; });
    button.textContent = label;
    button.setAttribute('aria-busy', 'true');
    return () => {
        modal.dataset.siteBusy = '0';
        controls.forEach(([el,disabled]) => { el.disabled = disabled; });
        button.textContent = oldLabel;
        button.removeAttribute('aria-busy');
    };
}

function closeSiteMutationModal(id) {
    const modal = document.getElementById(id);
    modal.dataset.siteBusy = '0';
    if (!modal.classList.contains('show')) return Promise.resolve();
    return new Promise(resolve => {
        modal.addEventListener('hidden.bs.modal', resolve, {once:true});
        const hide = () => bootstrap.Modal.getOrCreateInstance(modal).hide();
        if (modal.dataset.siteShown === '0') modal.addEventListener('shown.bs.modal', hide, {once:true});
        else hide();
    });
}

let g_current_notice_id = null;
// 공지 모달 열기 (내용 불러오기 추가)

function safeParseArray(raw) {
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        return [];
    }
}

function deriveNoticeFileName(url) {
    if (!url) return '-';
    let fileName = String(url).split('/').pop() || '';
    try { fileName = decodeURIComponent(fileName); } catch (e) {}
    return fileName.replace(/_/g, ' ');
}

function normalizeAdminHttpUrl(value) {
    try {
        const parsed = new URL(String(value || '').trim(), window.location.origin);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.href;
    } catch (_) {}
    return '';
}

async function uploadNoticeFileToStorage(file) {
    const coopId = await getAdminMemberCoopId();
    if (!coopId) throw new Error('NOTICE_COOP_REQUIRED');
    const ext = String(file?.name || '').split('.').pop().toLowerCase();
    if (!/^[a-z0-9]{1,10}$/.test(ext)) throw new Error('FILE_FORMAT');
    const path = `notices/${coopId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await _supabase.storage.from('attachments').upload(path, file);
    if (error) throw error;
    return `attachments/${path}`;
}

async function deleteNoticeFile(url) {
    const ref = window.NoticeAttachments?.parse(url);
    if (!ref) {
        let parsed;
        try { parsed = new URL(url); } catch (_) { return; }
        const prefix = '/storage/v1/object/public/assets/notices/';
        if (parsed.origin !== new URL(SUPABASE_URL).origin || !parsed.pathname.startsWith(prefix)) return;
        const path = decodeURIComponent(parsed.pathname.slice('/storage/v1/object/public/assets/'.length));
        const { error } = await _supabase.storage.from('assets').remove([path]);
        if (error) throw error;
        return;
    }
    const { error } = await _supabase.storage.from(ref.bucket).remove([ref.path]);
    if (error) throw error;
}

async function ensureNoticeAttachmentPrivacy(url, name) {
    // Old published files stay unchanged unless their notice is saved as member-only.
    let parsed;
    try { parsed = new URL(url); } catch (_) { return url; }
    const prefix = '/storage/v1/object/public/assets/notices/';
    if (parsed.origin !== new URL(SUPABASE_URL).origin || !parsed.pathname.startsWith(prefix)) return url;
    const path = decodeURIComponent(parsed.pathname.slice('/storage/v1/object/public/assets/'.length));
    const { data, error } = await _supabase.storage.from('assets').download(path);
    if (error || !data) throw error || new Error('NOTICE_ATTACHMENT_UNAVAILABLE');
    const ext = path.split('.').pop();
    const uploadName = String(name || '').split('.').pop().toLowerCase() === ext.toLowerCase() ? name : `첨부파일.${ext}`;
    return uploadNoticeFileToStorage(new File([data], uploadName, { type: data.type }));
}

function renderNoticeFilePreview(urls, names) {
    const preview = document.getElementById('notice-file-preview');
    const list = document.getElementById('notice-file-list');
    if (!preview || !list) return;

    list.innerHTML = '';
    if (!Array.isArray(urls) || urls.length === 0) {
        preview.style.setProperty('display', 'none', 'important');
        return;
    }

    urls.forEach((url, idx) => {
        const privateRef = window.NoticeAttachments?.isPrivate(url);
        const safeUrl = privateRef ? '#' : normalizeAdminHttpUrl(url);
        if (!safeUrl) return;
        const rawName = (Array.isArray(names) && names[idx]) ? names[idx] : deriveNoticeFileName(url);
        const item = document.createElement('li');
        const link = document.createElement('a');
        item.className = 'mb-1';
        link.className = 'text-decoration-none';
        link.href = safeUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = String(rawName || '-');
        if (privateRef) window.NoticeAttachments.bindLink(link, _supabase, url, message => myAlert(message, 'warning'));
        item.appendChild(link);
        list.appendChild(item);
    });
    preview.style.setProperty('display', 'block', 'important');
}

function setNoticeFileState(urls, names) {
    const safeUrls = Array.isArray(urls) ? urls.filter(Boolean) : [];
    const safeNames = Array.isArray(names) ? names : [];
    document.getElementById('notice-file-urls').value = JSON.stringify(safeUrls);
    document.getElementById('notice-file-names').value = JSON.stringify(safeNames);
    document.getElementById('notice-file-url').value = safeUrls[0] || '';
    renderNoticeFilePreview(safeUrls, safeNames);
}

// [보조] 공지사항 파일 전체 삭제 (화면 처리)
function clearNoticeFile() {
    document.getElementById('notice-file').value = '';
    document.getElementById('notice-file-removed').value = '1';
    setNoticeFileState([], []);
}

let g_noticeEditorBridge = null;

function noticeContentToEditorHtml(rawContent) {
    const raw = String(rawContent || '').replace(/\r\n/g, '\n').trim();
    if (!raw) return '<p></p>';
    if (/<\/?[a-z][^>]*>/i.test(raw)) return sanitizeAboutHtml(raw);
    return `<p>${escapeHtml(raw).replace(/\n/g, '<br>')}</p>`;
}

async function ensureNoticeRichEditor() {
    if (!window.ApprovalRichEditor) throw new Error('편집기를 불러오지 못했습니다. 페이지를 새로고침해 주세요.');
    await window.ApprovalRichEditor.loadTiptapModules();
    if (!g_noticeEditorBridge) {
        g_noticeEditorBridge = window.ApprovalRichEditor.createTiptapBridge({
            source: '#notice-content',
            editor: '#notice-content-editor',
            toolbar: '#notice-content-toolbar',
            placeholder: '공지 내용을 입력해 주세요.',
            buildHtmlFromSource: noticeContentToEditorHtml,
            normalizeHtml: sanitizeAboutHtml,
            askText: async (label, options) => (await window.CoopDialog.prompt(label, options?.value || '')),
            showMessage: (message) => myAlert(message, 'warning')
        });
    }
    g_noticeEditorBridge.ensure();
    return g_noticeEditorBridge;
}

let g_noticeOpening = false;
function syncNoticeCoopcoOption(){
    const modal=document.getElementById('noticeModal'),ctx=contentEditors.get(modal);
    const row=document.getElementById('notice-coopco-option'),check=document.getElementById('notice-coopco-send');
    const status=document.getElementById('notice-coopco-status');
    if(!row||!check||!status)return;
    const state=contentEditorCurrent(ctx)?ctx.promo:null;
    const eligible=document.getElementById('notice-public').checked&&document.getElementById('notice-status').value==='published';
    row.hidden=!state?.allowed||state.separate;
    check.disabled=row.hidden||!eligible||g_noticeSaving;
    check.checked=!!(state?.selected&&!row.hidden&&eligible);
    status.hidden=!eligible||!state||(state.allowed&&!state.separate);
    status.replaceChildren();
    if(status.hidden)return;
    if(state.loading){status.textContent='쿱코 게시 설정 확인 중…';return;}
    if(state.separate){status.textContent='쿱코에서 별도로 편집한 글은 통합 소식·모집 관리에서 수정하세요.';return;}
    if(state.error){
        const retry=document.createElement('button');
        retry.type='button';retry.className='btn btn-outline-secondary btn-sm ms-2';
        retry.textContent='다시 확인';retry.disabled=g_noticeSaving;
        retry.onclick=()=>{if(contentEditorCurrent(ctx)&&!g_noticeSaving)checkNoticeCoopcoOption(modal);};
        status.append('쿱코 게시 설정을 확인하지 못했습니다.',retry);
    }else status.hidden=true;
}
function checkNoticeCoopcoOption(modal){
    const ctx=contentEditors.get(modal);
    if(!ctx||ctx.promo?.loading)return;
    const state=ctx.promo={loading:true};
    const check=document.getElementById('notice-coopco-send');
    check.onchange=()=>{if(!check.disabled&&ctx.promo===state)state.selected=check.checked;};
    document.getElementById('notice-public').onchange=syncNoticeCoopcoOption;
    document.getElementById('notice-status').onchange=syncNoticeCoopcoOption;
    syncNoticeCoopcoOption();
    modal.addEventListener('shown.bs.modal',syncNoticeCoopcoOption,{once:true});
    const controller=new AbortController();
    const cancel=()=>{controller.abort();if(ctx.promo===state)ctx.promo=null;};
    modal.addEventListener('hidden.bs.modal',cancel,{once:true});
    void powerWithin(()=>_supabase.rpc('homepage_notice_link_state',{p_notice_id:ctx.id||null}).abortSignal(controller.signal))
     .then(({data,error})=>{
        if(error||typeof data?.can_enqueue!=='boolean')throw Error('NOTICE_LINK_UNAVAILABLE');
        if(ctx.promo!==state||contentEditors.get(modal)!==ctx||ctx.runtime!==g_adminMemberRuntime)return;
        state.allowed=data.can_enqueue===true&&data.current_coop===ctx.runtime.coop_id;
        state.separate=state.allowed&&data.separate===true;
        state.selected=state.allowed&&!state.separate&&data.linked===true;
        state.revision=data.revision??null;
     }).catch(()=>{state.error=true;controller.abort();}).finally(()=>{
        state.loading=false;
        if(ctx.promo===state&&contentEditorCurrent(ctx)&&!g_noticeSaving)syncNoticeCoopcoOption();
     });
}

let g_noticeSaving = false;
// Shared by manual generation, notices and ordinary badges only. Keep pending
// payloads on the runtime object lifetime, never in browser storage.
const contentEditors=new WeakMap(),pendingContentWrites=new WeakMap();
function contentOwner(kind){
 if(kind==='badge')return badgeWorkbenchOwner();
 if(kind==='power-generation')return hasAdminSiteReadAccess('generation_notes')?adminSiteListOwner('sub-generation'):'';
 return hasAdminSiteReadAccess('notices')?adminSiteListOwner('tab-notices'):'';
}
function beginContentEditor(modal,kind,id,base){
 const ctx={kind,id:String(id||''),owner:contentOwner(kind),runtime:g_adminMemberRuntime,base,modal};
 contentEditors.set(modal,ctx);
}
function contentEditorCurrent(ctx){
 return !!ctx?.owner&&contentEditors.get(ctx.modal)===ctx&&ctx.owner===contentOwner(ctx.kind)
    &&ctx.runtime===g_adminMemberRuntime&&ctx.modal.classList.contains('show')&&!window.frameElement?.hidden;
}
function contentBase(row,fields){
 return row?Object.fromEntries(fields.split(' ').map(k=>[k,row[k]??null])):null;
}
async function submitContent(ctx,payload){
 if(!contentEditorCurrent(ctx)||ctx.id!==String(payload.p_id||''))throw Error('EDITOR_CHANGED');
 if(ctx.finished){myAlert('이미 저장된 항목입니다. 목록에서 해당 항목을 열어 수정해 주세요.','warning');return null;}
 const kind=ctx.kind,key=JSON.stringify([ctx.owner,kind]);
 let pending=pendingContentWrites.get(ctx.runtime);
 if(!pending){pending=new Map();pendingContentWrites.set(ctx.runtime,pending);}
 let job=pending.get(key);
 const previous=job&&(job.ctx!==ctx||job.serial!==JSON.stringify(payload));
 const call=async check=>{
   const ctrl=new AbortController();let timer;
   try{
     const {data,error}=await Promise.race([
       _supabase.rpc('homepage_content_apply',{p_kind:kind,p_payload:job.payload,p_request_id:job.token,p_check_only:check}).abortSignal(ctrl.signal),
       new Promise((_,reject)=>{timer=setTimeout(()=>{reject(Error('TIMEOUT'));ctrl.abort();},10000);})
     ]);
     if(error)throw error;
     if(!['saved','missing','changed','not_received'].includes(data?.status)
        ||(data.status==='saved'&&(!data.id||(job.ctx.id&&job.ctx.id!==String(data.id)))))throw Error('NO_RECEIPT');
     return data;
   }finally{clearTimeout(timer);}
 };
 let reply;
 if(!job){
   job={ctx,payload,serial:JSON.stringify(payload),token:crypto.randomUUID()};
   pending.set(key,job);
   try{reply=await call(false);}
   catch(error){
     if(['P0001','P0002','22023','23505','23503','23514','42501','PT409'].includes(error?.code)){
       if(!contentEditorCurrent(ctx)&&pending.get(key)===job)pending.delete(key);
       reply={status:kind==='notice'&&error.message==='NOTICE_LINK_CHANGED'?'promo_changed':
         error.code==='P0002'?'missing':error.code==='23505'?'duplicate':'rejected'};
     }
   }
 }
 if(!contentEditorCurrent(ctx))return null;
 if(!reply){
   try{reply=await call(true);}
   catch(_){
     if(contentEditorCurrent(ctx))myAlert('저장 결과를 확인하지 못했습니다. 저장을 다시 누르면 이전 요청 결과부터 확인합니다.','warning');
     return null;
   }
 }
 if(!contentEditorCurrent(ctx)||pending.get(key)!==job)return null;
 pending.delete(key);
 if(previous){
    if(reply.status==='saved'&&job.ctx===ctx)ctx.finished=true;
    myAlert(reply.status==='saved'?'이전 요청은 저장됐습니다. 현재 입력은 저장하지 않았습니다. 목록에서 저장된 항목을 확인해 주세요.':'이전 요청은 반영되지 않았습니다. 현재 입력을 확인한 뒤 다시 저장해 주세요.','warning');
    return null;
 }
 if(reply.status==='saved')return reply;
 if(reply.status==='promo_changed'){
   myAlert('다른 곳에서 쿱코 글을 변경했습니다. 공지는 저장하지 않았습니다. 최신 게시 상태를 확인한 뒤 다시 저장해 주세요.','warning');
   checkNoticeCoopcoOption(ctx.modal);
   return null;
 }
 const changed={
   notice:'다른 곳에서 공지나 첨부를 변경했습니다. 입력 내용은 남겨 두었습니다. 최신 공지를 확인해 주세요.',
   badge:'다른 곳에서 뱃지를 변경했습니다. 입력 내용은 남겨 두었습니다. 최신 뱃지를 확인해 주세요.',
   'power-generation':ctx.id?'발전량 기록이 변경됐습니다. 최신 기록을 확인해 주세요.':'이 날짜의 발전량이 이미 있습니다. 기존 기록에서 수정해 주세요.'
 };
 const message=reply.status==='missing'?'이미 삭제됐거나 수정할 수 없는 항목입니다. 입력 내용은 남겨 두었습니다.':
   reply.status==='not_received'?'저장 요청이 접수되지 않았습니다. 입력을 확인한 뒤 다시 저장해 주세요.':
   reply.status==='duplicate'?(kind==='badge'?'이미 사용 중인 고유 코드입니다.':kind==='notice'?'공지 문서 번호를 확인해 주세요.':'해당 발전소와 날짜의 기록이 이미 있습니다.'):
   reply.status==='changed'?changed[kind]:'저장하지 못했습니다. 입력 내용과 권한을 확인해 주세요.';
 myAlert(message,'warning');
 if(['changed','missing','duplicate'].includes(reply.status)){
   const reload=kind==='badge'?fetchBadges:kind==='notice'?fetchNotices:fetchPowerGenerationLogs;
   if(kind==='badge'&&typeof Badges!=='undefined')Badges._allBadgesCache=null;
   void Promise.resolve().then(()=>contentEditorCurrent(ctx)&&reload()).catch(()=>{});
 }
 return null;
}

let g_noticeUploadedFiles = new Map();

function labelNoticeRichEditor() {
    const editor = g_noticeEditorBridge?.getEditor();
    if (editor?.setOptions) {
        // Persist accessibility in editor props; setEditable rebuilds the view.
        const props = editor.options.editorProps || {};
        editor.setOptions({editorProps: {...props, attributes: {...props.attributes,
            role:'textbox', 'aria-multiline':'true', 'aria-labelledby':'notice-content-label'}}});
    }
    const root = document.querySelector('#notice-content-editor .ProseMirror');
    root?.setAttribute('role', 'textbox');
    root?.setAttribute('aria-multiline', 'true');
    root?.setAttribute('aria-labelledby', 'notice-content-label');
}

async function openNoticeModal(id) {
    const modal = document.getElementById('noticeModal');
    if (g_noticeOpening || g_noticeSaving || modal.classList.contains('show')) return;
    const runtime=g_adminMemberRuntime,actor=adminCertificateAuthId,entry=memberNoticeIntent;
    const current=()=>runtime===g_adminMemberRuntime&&actor&&actor===adminCertificateAuthId&&entry===memberNoticeIntent
        &&canAccessAdminMemberTab('notices')&&!window.frameElement?.hidden&&document.getElementById('tab-notices').classList.contains('active');
    if(!current())return;
    bindSiteMutationModal(modal);
    g_noticeOpening = true;
    try {
        // Do not change the target or fields until the requested detail is available.
        let data = null;
        if (id) {
            const result = await scopeAdminTenant(_supabase.from('coop_notices')
                .select('*')).eq('id', id).single();
            if (result.error || !result.data) throw result.error || new Error('NOTICE_NOT_FOUND');
            data = result.data;
            if (data.source_approval_id) throw new Error('APPROVAL_NOTICE_NOT_EDITABLE');
        }
        await window.AdminMemberAssets.ensureNoticeTools();
        if(!current())return;
        await ensureNoticeRichEditor();
        if(!current())return;
        document.getElementById('notice-title').value = data?.title || '';
        document.getElementById('notice-content').value = data?.content || '';
        const category = document.getElementById('notice-category');
        category.querySelectorAll('[data-notice-legacy-category]').forEach(option => option.remove());
        const categoryValue = data?.category || '공지';
        if (!Array.from(category.options).some(option => option.value === categoryValue)) {
            const option = document.createElement('option');
            option.value = categoryValue;
            option.textContent = categoryValue;
            option.dataset.noticeLegacyCategory = '1';
            category.appendChild(option);
        }
        category.value = categoryValue;
        document.getElementById('notice-status').value = data?.status || 'published';
        document.getElementById('notice-public').checked = data ? !data.is_members_only : false;
        document.getElementById('notice-doc-no').value = data?.doc_no || '';
        document.getElementById('notice-file').value = '';
        document.getElementById('notice-file-removed').value = '0';
        const urls = Array.isArray(data?.file_urls) && data.file_urls.length
            ? data.file_urls : (data?.file_url ? [data.file_url] : []);
        document.getElementById('notice-file-original').value = JSON.stringify(urls);
        setNoticeFileState(urls, Array.isArray(data?.file_names) ? data.file_names : []);
        if (!g_noticeEditorBridge.syncFromSource()) throw new Error('NOTICE_EDITOR_NOT_READY');
        labelNoticeRichEditor();
        g_current_notice_id = id || null;
        document.getElementById('notice-id').value = id || '';
        beginContentEditor(modal,'notice',id,contentBase(data,'title content category doc_no file_url file_urls file_names status is_members_only'));
        g_noticeUploadedFiles = new Map();
        bootstrap.Modal.getOrCreateInstance(modal).show();
        checkNoticeCoopcoOption(modal);
    } catch (error) {
        CoopSafeLog.error('Notice detail unavailable:', error);
        if(current())myAlert('공지를 불러오지 못했습니다. 기존 작성 내용은 저장하거나 덮어쓰지 않았습니다. 잠시 후 다시 열어주세요.', 'error');
    } finally {
        g_noticeOpening = false;
    }
}

// A single authorized RPC stores body, files and visibility in one transaction.
// The private request receipt makes an identical lost-response retry safe.
async function saveNotice() {
    if (g_noticeSaving || g_noticeOpening || !adminSiteListOwner('tab-notices')) return;
    const title = document.getElementById('notice-title').value;
    if (!title.trim()) return myAlert('제목을 입력해주세요.', 'warning');
    const ctx=contentEditors.get(document.getElementById('noticeModal'));
    if(!contentEditorCurrent(ctx))return;
    g_noticeSaving = true;
    const unlock = lockSiteMutationModal('noticeModal', 'btn-save-notice', '저장 중…');
    const editor = g_noticeEditorBridge?.getEditor();
    const wasEditable = editor?.isEditable;
    editor?.setEditable(false);
    showLoading(true);
    let confirmed = false;
    let phase = 'prepare';
    try {
        await ensureNoticeRichEditor();
        if (!g_noticeEditorBridge.syncToSource()) throw new Error('NOTICE_EDITOR_NOT_READY');
        const fileInput = document.getElementById('notice-file');
        const files = Array.from(fileInput.files || []);
        const originalUrls = safeParseArray(document.getElementById('notice-file-original').value);
        const finalUrls = safeParseArray(document.getElementById('notice-file-urls').value);
        const finalNames = safeParseArray(document.getElementById('notice-file-names').value);
        const removeFlag = document.getElementById('notice-file-removed').value === '1';
        const updates = {
            p_id: document.getElementById('notice-id').value || null,
            p_title: title,
            p_content: sanitizeAboutHtml(document.getElementById('notice-content').value),
            p_category: document.getElementById('notice-category').value,
            p_status: document.getElementById('notice-status').value,
            // Popups are not used. Keep the existing RPC argument for compatibility.
            p_is_popup: false,
            p_file_url: null,
            p_doc_no: document.getElementById('notice-doc-no').value || null,
            p_file_urls: null,
            p_file_names: null,
            p_is_members_only: !document.getElementById('notice-public').checked
        };
        const promo=ctx.promo;
        if(promo?.allowed&&!promo.separate){
            updates.p_coopco=!!(promo.selected&&!updates.p_is_members_only&&updates.p_status==='published');
            updates.p_coopco_revision=promo.revision??null;
        }
        phase = 'upload';
        updates.p_base=ctx.base;
        const migratedUrls = originalUrls.filter(url => g_noticeUploadedFiles.has(url));
        for (const file of files) {
            let url = g_noticeUploadedFiles.get(file);
            if (!url) {
                url = await uploadNoticeFileToStorage(file);
                if (!url) throw new Error('NOTICE_FILE_UPLOAD_FAILED');
                g_noticeUploadedFiles.set(file, url);
            }
            if (!finalUrls.includes(url)) {
                finalUrls.push(url);
                finalNames.push(file.name || deriveNoticeFileName(url));
            }
            // Preserve successful uploads for a retry without uploading them twice.
            setNoticeFileState(finalUrls, finalNames);
        }
        if (updates.p_is_members_only) {
            for (let idx = 0; idx < finalUrls.length; idx += 1) {
                const previousUrl = finalUrls[idx];
                let privateUrl = g_noticeUploadedFiles.get(previousUrl);
                if (!privateUrl) {
                    privateUrl = await ensureNoticeAttachmentPrivacy(previousUrl, finalNames[idx]);
                    if (privateUrl !== previousUrl) g_noticeUploadedFiles.set(previousUrl, privateUrl);
                }
                if (privateUrl !== previousUrl) migratedUrls.push(previousUrl);
                finalUrls[idx] = privateUrl;
            }
        }
        finalUrls.forEach((url,idx) => {
            if (!finalNames[idx]) finalNames[idx] = deriveNoticeFileName(url);
        });
        setNoticeFileState(finalUrls, finalNames);
        fileInput.value = '';
        updates.p_file_url = finalUrls[0] || null;
        updates.p_file_urls = finalUrls.length ? finalUrls : null;
        updates.p_file_names = finalUrls.length ? finalNames : null;
        phase = 'rpc';
        const data=await submitContent(ctx,updates);
        if(!data||!contentEditorCurrent(ctx))return;
        const keptVisibility=data.posting!==updates.p_status||data.members_only!==updates.p_is_members_only;
        confirmed = true;
        document.getElementById('notice-id').value = data.id;
        document.getElementById('notice-doc-no').value = data.doc_no || '';
        g_current_notice_id = data.id;
        window.ErpWorkspaceResume?.checkpoint?.(ctx.modal);
        document.getElementById('notice-file-original').value = JSON.stringify(finalUrls);
        document.getElementById('notice-file-removed').value = '0';
        await closeSiteMutationModal('noticeModal');
        // Old attachments must survive a failed notice write. Clean only after commit.
        let cleanupFailed = false;
        if (removeFlag || migratedUrls.length) {
            for (const url of originalUrls.filter(url => !finalUrls.includes(url) && (removeFlag || migratedUrls.includes(url)))) {
                try { await deleteNoticeFile(url); }
                catch (error) { cleanupFailed = true; CoopSafeLog.error('Notice saved; attachment cleanup failed:', error); }
            }
        }
        let refreshFailed = false;
        try { refreshFailed = await fetchNotices() === false; }
        catch (error) { refreshFailed = true; CoopSafeLog.error('Notice saved; list refresh failed:', error); }
        if(keptVisibility)myAlert('공지를 저장했습니다. 최신 상태를 유지했습니다: '+(data.posting==='published'?'게시':'미게시')+' · '+(data.members_only?'조합원 전용':'전체 공개')+'.');
        else if(updates.p_coopco===true&&data.coopco_published!==true)myAlert('공지는 저장했습니다. 쿱코 게시 상태는 통합 소식·모집 관리에서 확인해 주세요.','warning');
        else if (refreshFailed || cleanupFailed) {
            myAlert('공지는 저장되었습니다. ' + (refreshFailed ? '목록은 잠시 후 다시 열어 확인해주세요. ' : '') +
                (cleanupFailed ? '이전 첨부파일 정리가 완료되지 않았습니다. ' : '') + '다시 저장할 필요는 없습니다.', 'warning');
        } else myAlert(updates.p_coopco===true&&data.coopco_published===true?'공지를 저장하고 쿱코에도 게시했습니다.':'저장되었습니다.');
    } catch (error) {
        CoopSafeLog.error('Notice save result unavailable:', error);
        if (confirmed) {
            myAlert('공지는 저장되었습니다. 목록을 다시 열어 확인해주세요. 다시 저장할 필요는 없습니다.', 'warning');
        } else if (phase === 'rpc') {
            if(contentEditorCurrent(ctx))myAlert('공지 저장을 확인하지 못했습니다. 입력 내용과 첨부파일은 남겨 두었습니다.', 'warning');
        } else myAlert('저장을 준비하지 못했습니다. 입력 내용과 기존 첨부파일은 유지됩니다. 잠시 후 다시 시도해주세요.', 'error');
    } finally {
        showLoading(false);
        if (editor && wasEditable !== undefined) editor.setEditable(wasEditable);
        labelNoticeRichEditor();
        unlock();
        g_noticeSaving = false;
        if(contentEditorCurrent(ctx))syncNoticeCoopcoOption();
    }
}

// ================================================================
// [기능 4] 홈페이지 컨텐츠 (발전소, 연혁)
// ================================================================

// --- 발전소 ---
function normalizePlantProjectType(value) {
return String(value || '').trim() === 'participation' ? 'participation' : 'direct';
}

function getPlantProjectTypeLabel(value) {
return normalizePlantProjectType(value) === 'participation' ? '참여 발전형' : '직접 발전형';
}

function getPlantProjectTypeBadgeHtml(plant) {
const type = normalizePlantProjectType(plant?.project_type);
const className = type === 'participation'
? 'bg-info-subtle text-info border border-info-subtle'
: 'bg-success-subtle text-success border border-success-subtle';
return `<span class="badge ${className}">${escapeHtml(getPlantProjectTypeLabel(type))}</span>`;
}

function formatPlantNumber(value, suffix) {
const num = Number(value);
if (!Number.isFinite(num)) return '-';
return `${num.toLocaleString('ko-KR', {
minimumFractionDigits: num % 1 === 0 ? 0 : 2,
maximumFractionDigits: 2
})}${suffix || ''}`;
}

function formatPlantGenerationCalcMethodLabel(method) {
const normalized = String(method || '').trim();
if (normalized === 'share_percent') return '지분율 반영';
if (normalized === 'capacity_ratio') return '참여용량 반영';
if (normalized === 'direct_input') return '직접 입력값';
if (normalized === 'excluded') return '통계 제외';
if (normalized === 'direct_full') return '전체 반영';
return '미설정';
}

function getPlantParticipationSummary(plant) {
if (normalizePlantProjectType(plant?.project_type) !== 'participation') return '';
const parts = [];
if (plant?.participation_capacity !== null && plant?.participation_capacity !== undefined && plant?.participation_capacity !== '') {
parts.push(`참여용량 ${formatPlantNumber(plant.participation_capacity, 'kW')}`);
}
if (plant?.participation_share_percent !== null && plant?.participation_share_percent !== undefined && plant?.participation_share_percent !== '') {
parts.push(`지분율 ${formatPlantNumber(plant.participation_share_percent, '%')}`);
}
parts.push(formatPlantGenerationCalcMethodLabel(plant?.generation_calc_method));
return parts.join(' · ');
}

function getPowerGenerationPlantOptionLabel(plant) {
const typeLabel = getPlantProjectTypeLabel(plant?.project_type);
const calcLabel = formatPlantGenerationCalcMethodLabel(plant?.generation_calc_method || 'direct_full');
return `${plant?.name || '-'} (${typeLabel} · ${calcLabel})`;
}

function readNullableNumberInput(id) {
const el = document.getElementById(id);
if (!el) return null;
const raw = String(el.value || '').trim();
if (raw === '') return null;
const num = Number(raw);
return Number.isFinite(num) ? num : null;
}

function setPlantInputValue(id, value) {
const el = document.getElementById(id);
if (el) el.value = value ?? '';
}

function togglePlantProjectTypeFields() {
const type = normalizePlantProjectType(document.getElementById('plant-project-type')?.value);
const fields = document.getElementById('plant-participation-fields');
const capacityLabel = document.getElementById('plant-capacity-label');
if (fields) fields.style.display = type === 'participation' ? 'block' : 'none';
if (capacityLabel) capacityLabel.innerText = type === 'participation' ? '전체 사업 용량 (kW)' : '설비용량 (kW)';
}

// [수정] 발전소 목록 불러오기 (삭제 버튼 추가 + 전역변수 저장)
async function fetchPlants() {
const { data, error } = await scopeAdminTenant(_supabase.from('site_power_plants').select('*')).order('display_order');
const tbody = document.getElementById('plantListBody');
tbody.innerHTML = '';

if(error || !data) {
if (error) CoopSafeLog.error("[fetchPlants] failed:", error);
g_plants = []; // 데이터 없으면 빈 배열
return;
}

g_plants = data; // ★ 핵심: 목록을 전역 변수에 저장 (나중에 순서 계산할 때 씀)

if(data.length === 0) {
tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">등록된 발전소가 없습니다.</td></tr>';
return;
}

data.forEach(p => {
const monitorUrl = normalizeAdminHttpUrl(p.monitor_url);
const monitorHtml = monitorUrl
? `<a href="${escapeHtml(monitorUrl)}" target="_blank" rel="noopener noreferrer" class="text-truncate" style="max-width:140px; display:inline-block;">${escapeHtml(monitorUrl)}</a>`
: '-';
const participationSummary = getPlantParticipationSummary(p);
tbody.innerHTML += `<tr>
                   <td>${escapeHtml(String(p.display_order ?? ''))}</td>
                   <td>${getPlantProjectTypeBadgeHtml(p)}</td>
                   <td>
                       <div class="fw-semibold">${escapeHtml(p.name || '-')}</div>
                       ${participationSummary ? `<div class="small text-muted">${escapeHtml(participationSummary)}</div>` : ''}
                   </td>
                   <td>${escapeHtml(formatPlantNumber(p.capacity, 'kW'))}</td>
                   <td>${escapeHtml(p.status || '-')}</td>
                   <td>${monitorHtml}</td>
                   <td>
                       <button class="btn btn-sm btn-light" onclick="openPlantModal('${escapeJsString(p.id)}')">수정</button>
                       <button class="btn btn-sm btn-outline-danger ms-1" onclick="askDeletePlant('${escapeJsString(p.id)}')">삭제</button>
                   </td>
               </tr>`;
});
}
// [수정] 발전소 모달 열기 (순서 자동 계산)
// [수정 2] 발전소 모달 열기 (순서 자동 계산 + 빈칸 0 처리)

// [수정] 발전소 저장 (빈칸 -> 0 자동 변환 안전장치 추가)


// --- 연혁 ---
// 독립 연혁과 우리 소식에서 재사용하는 주요 연혁을 함께 불러온다.
async function fetchHistory() {
const read = beginAdminSiteListRead('history','sub-history');
const tbody = document.getElementById('historyListBody');
if (!tbody || !read) return false;
tbody.replaceChildren();
tbody.setAttribute('aria-busy','true');
setAdminListStatus('history-list-status','loading','연혁을 불러오는 중입니다…');
try {
const { data, error } = await runAdminMemberRead(() => scopeAdminTenant(_supabase.from('site_documents').select('*'))
  .in('category', ['history', 'activity'])
  .order('event_date', {ascending:false})
  .order('updated_at', {ascending:false}),read.controller.signal);
if (!isAdminSiteListReadCurrent(read)) return false;
if (error || !Array.isArray(data)) throw error || new Error('HISTORY_READ_INVALID');
setAdminListStatus('history-list-status','ready');
const historyRows = data.filter((row) => row.category === 'history' || row.is_history_milestone === true);
if (historyRows.length === 0) {
tbody.innerHTML = '<tr><td colspan="4" class="text-center py-4 text-muted">등록된 연혁이 없습니다.</td></tr>';
return true;
}
historyRows.forEach(h => {
const historyId = escapeJsString(String(h.id || ''));
const isLinkedActivity = h.category === 'activity' && h.is_history_milestone === true;
const displayTitle = isLinkedActivity ? (h.history_title || h.title || '') : (h.title || '');
const rawContent = isLinkedActivity
? '우리 소식의 상세 내용과 사진을 재사용합니다.'
: String(h.content || '');
const contentTitle = escapeHtml(rawContent.replace(/\s+/g, ' ').trim());
const linkedBadge = isLinkedActivity ? '<span class="badge bg-warning text-dark ms-2">우리 소식 연동</span>' : '';
const actions = isLinkedActivity
? `<button class="btn btn-sm btn-outline-success" onclick="openActivityModal('${historyId}')">우리 소식 수정</button>`
: `<button class="btn btn-sm btn-light" onclick="openSiteHistoryModal('${historyId}')">수정</button>
   <button class="btn btn-sm btn-outline-danger" onclick="askDeleteHistory('${historyId}')">삭제</button>`;
tbody.innerHTML += `<tr class="${isLinkedActivity ? 'site-history-linked-row' : ''}">
                   <td class="site-history-date">${escapeHtml(h.event_date || '')}</td>
                   <td><div class="site-history-title">${escapeHtml(displayTitle)}${linkedBadge}</div></td>
                   <td><div class="site-history-content-preview" title="${contentTitle}">${escapeHtml(rawContent)}</div></td>
                   <td><div class="site-history-actions">${actions}</div></td>
               </tr>`;
});
return true;
} catch (error) {
if (!isAdminSiteListReadCurrent(read)) return false;
CoopSafeLog.error("[fetchHistory] failed:", error);
setAdminListStatus('history-list-status','error',error?.code === 'ERP_READ_TIMEOUT'
    ? '연혁 조회가 지연되고 있습니다. 연혁 탭을 다시 눌러 주세요.'
    : '연혁을 불러오지 못했습니다. 연혁 탭을 다시 눌러 주세요.');
return false;
} finally {
if (isAdminSiteListReadCurrent(read)) tbody.setAttribute('aria-busy','false');
finishAdminSiteListRead(read);
}
}
let globalHistoryData = {
    ledger: [],
    donations: [],
    points: [],
    dividends: []
};
let activeMemberHistoryType = '';

function ensureMemberHistoryModal() {
    let modalEl = document.getElementById('memberHistoryModal');
    if (modalEl) return modalEl;

    document.body.insertAdjacentHTML('beforeend', `
        <div class="modal fade" id="memberHistoryModal" tabindex="-1" aria-hidden="true" aria-labelledby="historyModalTitle">
            <div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
                <div class="modal-content">
                    <div class="modal-header">
                        <div>
                            <h5 class="modal-title fw-bold mb-1" id="historyModalTitle">상세 내역</h5>
                            <div class="small text-muted" id="historyModalSummary">-</div>
                        </div>
                        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="닫기"></button>
                    </div>
                    <div class="modal-body">
                        <div class="member-history-filter d-none" id="memberHistoryFilter">
                            <div class="member-history-filter-actions mb-2">
                                <button class="btn btn-sm btn-outline-secondary" type="button" onclick="setMemberHistoryQuickRange('all')">전체 기간</button>
                                <button class="btn btn-sm btn-outline-secondary" type="button" onclick="setMemberHistoryQuickRange('current-year')">올해</button>
                                <button class="btn btn-sm btn-outline-secondary" type="button" onclick="setMemberHistoryQuickRange('previous-year')">지난해</button>
                            </div>
                            <div class="row g-2 align-items-end">
                                <div class="col-sm-4">
                                    <label class="form-label" for="memberHistoryDateFrom">시작일</label>
                                    <input class="form-control form-control-sm" type="date" id="memberHistoryDateFrom">
                                </div>
                                <div class="col-sm-4">
                                    <label class="form-label" for="memberHistoryDateTo">종료일</label>
                                    <input class="form-control form-control-sm" type="date" id="memberHistoryDateTo">
                                </div>
                                <div class="col-sm-4 d-flex gap-2">
                                    <button class="btn btn-sm btn-primary flex-grow-1" type="button" onclick="applyMemberHistoryFilter()">조회</button>
                                    <button class="btn btn-sm btn-outline-secondary" type="button" onclick="setMemberHistoryQuickRange('all')">초기화</button>
                                </div>
                            </div>
                        </div>
                        <div id="historyModalList"></div>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-dark" data-bs-dismiss="modal">닫기</button>
                    </div>
                </div>
            </div>
        </div>
    `);

    modalEl = document.getElementById('memberHistoryModal');
    applyAdminMemberModalLayer(modalEl);
    return modalEl;
} // End of ensureMemberHistoryModal

function getMemberHistoryDate(type, row) {
    if (type === 'ledger') return String(row?.deposit_date || '').slice(0, 10);
    if (type === 'donation') return String(row?.donation_date || '').slice(0, 10);
    return '';
} // End of getMemberHistoryDate

function getFilteredMemberHistoryRows(type) {
    const source = type === 'ledger'
        ? globalHistoryData.ledger
        : (type === 'donation' ? globalHistoryData.donations : []);
    const from = String(document.getElementById('memberHistoryDateFrom')?.value || '');
    const to = String(document.getElementById('memberHistoryDateTo')?.value || '');
    return (Array.isArray(source) ? source : []).filter((row) => {
        const date = getMemberHistoryDate(type, row);
        if (!date) return !from && !to;
        if (from && date < from) return false;
        if (to && date > to) return false;
        return true;
    });
} // End of getFilteredMemberHistoryRows

function getFundPaymentMethodLabel(value) {
    const safeValue = String(value || '').trim().toLowerCase();
    if (safeValue === 'transfer') return '계좌이체';
    if (safeValue === 'cash') return '현금';
    if (safeValue === 'card') return '카드';
    if (safeValue === 'etc') return '기타';
    return safeValue || '-';
} // End of getFundPaymentMethodLabel

function getCapitalNotificationStatusMeta(item) {
    if (item?.capital_notification_read_failed) return { label: '알림 상태 조회 실패', className: 'text-bg-warning', canSend: false };
    const status = String(item?.capital_notification_status || '').trim();
    const errorCode = String(item?.capital_notification_error_code || '').trim();
    if (!status) return null;
    if (status === 'accepted') return { label: '카톡 발송', className: 'text-bg-success', canSend: false };
    if (status === 'processing') return { label: '카톡 발송 중', className: 'text-bg-info', canSend: false };
    if (status === 'unknown') return { label: '카톡 확인 필요', className: 'text-bg-warning', canSend: false };
    if (status === 'queued') return { label: '카톡 발송 대기', className: 'text-bg-info', canSend: false };
    if (status === 'failed') return { label: '카톡 발송 실패', className: 'text-bg-danger', canSend: true };
    if (status === 'skipped' && errorCode === 'MEMBER_PHONE_UNAVAILABLE') {
        return { label: '전화번호 확인', className: 'text-bg-warning', canSend: true };
    }
    if (status === 'deferred' || status === 'skipped') return { label: '카톡 미발송', className: 'text-bg-secondary', canSend: true };
    return { label: '카톡 미발송', className: 'text-bg-secondary', canSend: true };
} // End of getCapitalNotificationStatusMeta

function renderCapitalNotificationHistoryControl(item) {
    if (isAdminMemberSiteProfile()) return '';
    const statusMeta = getCapitalNotificationStatusMeta(item);
    if (!statusMeta) return '';
    const capitalId = Number(item?.id || 0);
    const badgeHtml = `<span class="badge ${statusMeta.className}">${escapeHtml(statusMeta.label)}</span>`;
    if (statusMeta.canSend && !canSendCurrentCapitalNotification(item.capital_notification_event_type))
        return item.capital_notification_status === 'deferred' ? '' : badgeHtml;
    if (!statusMeta.canSend || !Number.isInteger(capitalId) || capitalId <= 0) return badgeHtml;
    const buttonLabel = String(item?.capital_notification_status || '') === 'deferred' ? '알림톡 보내기' : '다시 보내기';
    return `${badgeHtml}<button class="btn btn-sm btn-outline-primary" type="button" onclick="openCapitalNotificationFromHistory(${capitalId})">${buttonLabel}</button>`;
} // End of renderCapitalNotificationHistoryControl

function renderMemberHistoryContent(type) {
    const titleEl = document.getElementById('historyModalTitle');
    const summaryEl = document.getElementById('historyModalSummary');
    const listEl = document.getElementById('historyModalList');
    if (!titleEl || !summaryEl || !listEl) return;

    let title = '';
    let total = 0;
    let html = '<div class="member-history-table-wrap"><table class="table table-sm table-striped small member-history-table"><thead>';

    if(type === 'ledger') {
        title = '출자금 납입 내역';
        html += '<tr class="table-success"><th>날짜</th><th class="text-end">금액</th><th>입금자</th><th>비고</th><th class="text-end">관리</th></tr></thead><tbody>';
        const data = getFilteredMemberHistoryRows(type);
        total = calculateMemberFundTotal(data);

        if(data.length === 0) html += '<tr><td colspan="5" class="member-history-empty text-center py-3 text-muted">해당 기간의 출자금 내역이 없습니다.</td></tr>';
        else {
            data.forEach(item => {
                const amount = Number(item.amount || 0);
                const amountClass = amount < 0 ? 'text-danger' : 'text-success';
                const rowData = encodeInlineArgument(JSON.stringify(item));
                const notificationControl = renderCapitalNotificationHistoryControl(item);
                html += `<tr>
                    <td data-label="날짜">${escapeHtml(formatAdminMemberKstDate(item.deposit_date))}</td>
                    <td data-label="금액" class="text-end fw-bold ${amountClass}">${amount.toLocaleString('ko-KR')}원</td>
                    <td data-label="입금자">${escapeHtml(item.depositor || '-')}</td>
                    <td data-label="비고" class="member-history-note" title="${escapeHtml(item.note || '')}">${escapeHtml(item.note || '-')}</td>
                    <td data-label="관리" class="text-end"><div class="member-history-manage-actions"><button class="btn btn-sm btn-light border" type="button" onclick="openFundEditorFromHistory('capital','${rowData}')">수정</button>${notificationControl}</div></td>
                </tr>`;
            });
        }
        const from = String(document.getElementById('memberHistoryDateFrom')?.value || '');
        const to = String(document.getElementById('memberHistoryDateTo')?.value || '');
        summaryEl.innerText = from || to
            ? `${from || '최초'} ~ ${to || '현재'} · ${data.length.toLocaleString('ko-KR')}건 · 기간 내 변동 ${total.toLocaleString('ko-KR')}원`
            : `현재 출자금 ${total.toLocaleString('ko-KR')}원 · 총 ${data.length.toLocaleString('ko-KR')}건`;
        const notificationRead = globalHistoryData.capitalNotificationRead;
        if ((notificationRead?.failed || notificationRead?.sendPermissionFailed) && isCurrentMemberDetailRead(notificationRead.read)) {
            const message = notificationRead.failed ? '알림 상태를 불러오지 못했습니다.' : '알림 발송 권한을 확인하지 못했습니다.';
            html = `<div class="alert alert-warning d-flex flex-wrap align-items-center gap-2" role="status">${message} <button type="button" class="btn btn-sm btn-outline-dark" onclick="retryMemberCapitalNotificationStatus(this)">다시 확인</button></div>` + html;
        }

    } else if(type === 'donation') {
        title = '기부금 납부 내역';
        html += '<tr class="table-primary"><th>날짜</th><th class="text-end">금액</th><th>입금 방식</th><th>전표 상태</th><th>메모</th><th class="text-end">관리</th></tr></thead><tbody>';
        const data = getFilteredMemberHistoryRows(type);
        total = calculateMemberFundTotal(data);

        if(data.length === 0) html += '<tr><td colspan="6" class="member-history-empty text-center py-3 text-muted">해당 기간의 기부금 내역이 없습니다.</td></tr>';
        else {
            data.forEach(item => {
                const rowData = encodeInlineArgument(JSON.stringify(item));
                const noteParts = getDonationNoteParts(item.note);
                html += `<tr>
                    <td data-label="날짜">${escapeHtml(formatAdminMemberKstDate(item.donation_date))}</td>
                    <td data-label="금액" class="text-end fw-bold text-primary">${Number(item.amount || 0).toLocaleString('ko-KR')}원</td>
                    <td data-label="입금 방식">${escapeHtml(getFundPaymentMethodLabel(item.payment_method || item.type))}</td>
                    <td data-label="전표 상태">${renderDonationJournalStatus(noteParts.completed)}</td>
                    <td data-label="메모" class="member-history-note" title="${escapeHtml(noteParts.memo)}">${escapeHtml(noteParts.memo || '-')}</td>
                    <td data-label="관리" class="text-end"><button class="btn btn-sm btn-light border" type="button" onclick="openFundEditorFromHistory('donation','${rowData}')">수정</button></td>
                </tr>`;
            });
        }
        const from = String(document.getElementById('memberHistoryDateFrom')?.value || '');
        const to = String(document.getElementById('memberHistoryDateTo')?.value || '');
        summaryEl.innerText = from || to
            ? `${from || '최초'} ~ ${to || '현재'} · ${data.length.toLocaleString('ko-KR')}건 · 기간 기부금 ${total.toLocaleString('ko-KR')}원`
            : `누적 기부금 ${total.toLocaleString('ko-KR')}원 · 총 ${data.length.toLocaleString('ko-KR')}건`;

    } else if(type === 'point') {
        title = '이용실적 보상 적립/차감 내역';
        html += '<tr class="table-warning"><th>날짜</th><th>내용</th><th class="text-end">변동</th></tr></thead><tbody>';
        const data = globalHistoryData.points || [];
        total = data.reduce((a,c)=>a+Number(c.change_amount),0);

        if(data.length === 0) html += '<tr><td colspan="3" class="member-history-empty text-center py-3">내역 없음</td></tr>';
        else {
            data.forEach(item => {
                const isPlus = item.change_amount > 0;
                const style = isPlus ? 'text-primary' : 'text-danger';
                const sign = isPlus ? '+' : '';
                html += `<tr>
                    <td data-label="날짜">${formatAdminMemberKstDate(item.created_at)}</td>
                    <td data-label="내용">${escapeHtml(item.reason || item.transaction_type || '-')}</td>
                    <td data-label="변동" class="text-end fw-bold ${style}">${sign}${Number(item.change_amount).toLocaleString()}</td>
                </tr>`;
            });
        }
        summaryEl.innerText = `현재 잔액: ${Number(total).toLocaleString()}원`;

    } else if(type === 'dividend') {
        title = '확정 배당금 내역';
        html += '<tr class="table-primary"><th>연도</th><th>회차</th><th>지급기준일</th><th>상태</th><th class="text-end">세전</th><th class="text-end">세후</th></tr></thead><tbody>';
        const data = globalHistoryData.dividends || [];
        total = data.reduce((a,c)=>a+Number(c.net_amount || c.total_amount || 0),0);

        if(data.length === 0) html += '<tr><td colspan="6" class="member-history-empty text-center py-3">내역 없음</td></tr>';
        else {
            data.forEach(item => {
                html += `<tr>
                    <td data-label="연도">${item.fiscal_year}년</td>
                    <td data-label="회차" class="text-start">${escapeHtml(item.title || '-')}</td>
                    <td data-label="지급기준일">${formatAdminMemberKstDate(item.paid_at || item.payment_due_date || item.payment_base_date)}</td>
                    <td data-label="상태">${getDividendExportStatusBadge(item.payment_status || item.status || '-')}</td>
                    <td data-label="세전" class="text-end fw-bold">${Number(item.total_amount || item.gross_amount || 0).toLocaleString()}원</td>
                    <td data-label="세후" class="text-end fw-bold text-primary">${Number(item.net_amount || 0).toLocaleString()}원</td>
                </tr>`;
            });
        }
        summaryEl.innerText = `세후 합계: ${Number(total).toLocaleString()}원`;
    }

    html += '</tbody></table></div>';

    titleEl.innerText = title;
    listEl.innerHTML = html;
} // End of renderMemberHistoryContent

function applyMemberHistoryFilter() {
    if (!['ledger', 'donation'].includes(activeMemberHistoryType)) return;
    const from = String(document.getElementById('memberHistoryDateFrom')?.value || '');
    const to = String(document.getElementById('memberHistoryDateTo')?.value || '');
    if (from && to && from > to) {
        myAlert('조회 시작일은 종료일보다 늦을 수 없습니다.', 'warning');
        return;
    }
    renderMemberHistoryContent(activeMemberHistoryType);
} // End of applyMemberHistoryFilter

function setMemberHistoryQuickRange(rangeKey) {
    const fromEl = document.getElementById('memberHistoryDateFrom');
    const toEl = document.getElementById('memberHistoryDateTo');
    if (!fromEl || !toEl) return;

    if (rangeKey === 'all') {
        fromEl.value = '';
        toEl.value = '';
    } else {
        const today = todayYmdKst();
        const currentYear = Number(today.slice(0, 4));
        const selectedYear = rangeKey === 'previous-year' ? currentYear - 1 : currentYear;
        fromEl.value = `${selectedYear}-01-01`;
        toEl.value = rangeKey === 'previous-year' ? `${selectedYear}-12-31` : today;
    }
    applyMemberHistoryFilter();
} // End of setMemberHistoryQuickRange

function openFundEditorFromHistory(type, rowDataStr) {
    const historyModalEl = document.getElementById('memberHistoryModal');
    const openEditor = function () {
        openFundEditor(type, rowDataStr);
    };
    if (!historyModalEl || !historyModalEl.classList.contains('show')) {
        openEditor();
        return;
    }

    historyModalEl.addEventListener('hidden.bs.modal', openEditor, { once: true });
    bootstrap.Modal.getOrCreateInstance(historyModalEl).hide();
} // End of openFundEditorFromHistory

function openHistoryModal(type) {
    const statusKey = { point: 'points', dividend: 'dividends' }[type] || String(type || '');
    const status = g_member_fund_status[statusKey];
    if (status && status !== 'ready') {
        myAlert(status === 'loading' ? '내역을 불러오는 중입니다.' : '내역을 불러오지 못했습니다. 다시 조회해 주세요.', 'warning');
        return;
    }
    const modalEl = ensureMemberHistoryModal();
    const filterEl = document.getElementById('memberHistoryFilter');
    const fromEl = document.getElementById('memberHistoryDateFrom');
    const toEl = document.getElementById('memberHistoryDateTo');
    if (!modalEl || !filterEl || !fromEl || !toEl) {
        CoopSafeLog.error("[openHistoryModal] history modal elements missing");
        myAlert('상세 내역 모달을 열 수 없습니다. 화면을 새로고침한 뒤 다시 시도해주세요.', 'error');
        return;
    }

    activeMemberHistoryType = String(type || '');
    const fundHistory = ['ledger', 'donation'].includes(activeMemberHistoryType);
    filterEl.classList.toggle('d-none', !fundHistory);
    fromEl.value = '';
    toEl.value = '';
    renderMemberHistoryContent(activeMemberHistoryType);

    // 조합원 상세 모달 위에서 다시 열릴 수 있으므로 별도 Bootstrap 모달로 띄운다.
    applyAdminMemberModalLayer(modalEl);
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
}


let currentHistoryEditId = null;
let isSavingSiteHistory = false;

/* SITE_LAZY: normalizeHistoryContentForCompare */

/* SITE_LAZY: isHistoryRowMatched */

/* SITE_LAZY: updateSiteHistoryContentCounter */

// [수정] 사이트 연혁 모달 열기 (이름 변경: openSiteHistoryModal)
/* SITE_LAZY: openSiteHistoryModal */

// [수정] 사이트 연혁 저장 (이름 변경: saveSiteHistory)
/* SITE_LAZY: saveSiteHistory */


// 유틸리티
function showLoading(show) { document.getElementById('loadingOverlay').style.display = show ? 'flex' : 'none'; }
function logout() { window.ContributionCertPreview?.clear(); _supabase.auth.signOut().then(() => location.href='index.html'); }
// [수정] 탭 전환 함수 (대시보드 로직 추가)

// ================================================================
// [기능 5] 섹션(메뉴) 관리 (ON/OFF)
// ================================================================

const REQUIRED_SITE_SECTIONS = Object.freeze([
Object.freeze({
id: 'activities',
name: '활동 내역',
display_order: 7,
is_visible: true
}),
Object.freeze({
id: 'ops-system',
name: '협동조합 운영 시스템',
display_order: 7,
is_visible: true
}),
Object.freeze({
id: 'game-hall',
name: '햇빛 게임 명예의 전당',
display_order: 10,
is_visible: true
})
]);

const SITE_MEMBER_REQUIRED_SITE_SECTIONS = Object.freeze([
Object.freeze({
id: 'impact',
name: '조합원·출자금 현황',
display_order: 3,
is_visible: true
})
]);

const SITE_MEMBER_REMOVED_SECTION_IDS = Object.freeze([
'calculator',
'ops-system',
'game-hall'
]);

function isSiteMemberRemovedSection(sectionId) {
return isAdminMemberSiteProfile()
&& SITE_MEMBER_REMOVED_SECTION_IDS.includes(String(sectionId || '').trim());
}

function getRequiredSiteSectionsForCurrentProfile() {
const requiredSections = isAdminMemberSiteProfile()
? [...REQUIRED_SITE_SECTIONS, ...SITE_MEMBER_REQUIRED_SITE_SECTIONS]
: [...REQUIRED_SITE_SECTIONS];
return requiredSections.filter((section) => !isSiteMemberRemovedSection(section?.id));
}

const SECTION_VISUAL_ORDER = Object.freeze({
hero: 1,
about: 2,
impact: 3,
progress: 3,
status: 4,
portfolio: 5,
calculator: 6,
activities: 7,
 'ops-system': 7,
documents: 8,
partners: 9,
'game-hall': 10,
faq: 11,
contact: 12
});

let g_siteSections = [];
let g_sectionDrafts = [];
let g_siteInitialSectionsRequested = false;
let g_sectionLoadPromise = null;
let g_sectionSaving = false;
let g_sectionReadRevision = 0;

/* SITE_LAZY: openSectionSettings */

/* SITE_LAZY: loadInitialSiteSections */

/* SITE_LAZY: getSectionDisplayOrder */

/* SITE_LAZY: createSectionSnapshot */

/* SITE_LAZY: createSectionExpectedSnapshot */

/* SITE_LAZY: hasPendingSectionChanges */

/* SITE_LAZY: updateSectionSaveButton */

/* SITE_LAZY: getSortedSectionDrafts */

/* SITE_LAZY: renderSectionRows */

/* SITE_LAZY: renderSectionSeedHint */

/* SITE_LAZY: renderSectionSeedButton */

// 1. 섹션 목록 불러오기
/* SITE_LAZY: fetchSections */

/* SITE_LAZY: loadSectionRows */

/* SITE_LAZY: applySectionRows */

/* SITE_LAZY: reloadSectionSettings */

/* SITE_LAZY: showSectionSaveError */

/* SITE_LAZY: seedRequiredSections */

/* SITE_LAZY: moveSectionOrder */

/* SITE_LAZY: toggleSection */

/* SITE_LAZY: saveSectionChanges */
// 연혁 삭제 함수

// [수정 1] 삭제 요청 (모달 띄우기)
// 연혁 삭제 요청
/* SITE_LAZY: askDeleteHistory */

// [수정 2] 실제 삭제 실행 (모달에서 '삭제하기' 클릭 시)
/* SITE_LAZY: confirmDeleteHistory */
// ================================================================
// [기능 6] About(소개) 관리
// ================================================================
/* SITE_LAZY: getSiteSectionEditorTarget */

/* SITE_LAZY: openSiteSectionEditor */

const g_siteEditorDrafts = new Map();
const g_siteEditorFieldLocks = new Map();

/* SITE_LAZY: siteEditorFormSnapshot */

/* SITE_LAZY: getSiteEditorDraft */

/* ADMIN_SITE_BOOT_START */
let g_siteCodeRequest = null;
function setAdminMemberSiteLoading(phase) {
    const pane = document.getElementById('tab-site');
    if (!pane || ADMIN_MEMBER_PAGE_SCOPE === 'documents_admin') return;
    pane.inert = phase !== 'ready';
    pane.setAttribute('aria-busy', String(phase === 'loading'));
    let panel = document.getElementById('admin-site-code-status');
    if (!panel) {
        panel = document.createElement('div');
        panel.id = 'admin-site-code-status';
        panel.className = 'alert alert-light border';
        const message = document.createElement('span');
        message.setAttribute('role', 'status');
        panel.append(message);
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'btn btn-sm btn-outline-primary ms-3';
        retry.textContent = '다시 불러오기';
        retry.onclick = () => { void openAdminMemberSiteEditor(); };
        panel.append(retry);
        pane.before(panel); // Retry stays outside the inert editor; original input nodes are untouched.
    }
    panel.hidden = phase === 'ready' || phase === 'idle' || pane.style.display === 'none';
    panel.firstElementChild.textContent = phase === 'error'
        ? '편집 도구를 불러오지 못했습니다. 다시 시도해 주세요.'
        : '편집 도구를 불러오는 중입니다…';
    panel.querySelector('button').hidden = phase !== 'error';
}
setAdminMemberSiteLoading('idle');

function canInitializeAdminMemberSite(runtime, authId) {
    return !!runtime && !!authId && g_adminMemberRuntime === runtime
        && adminCertificateAuthId === authId
        && canAccessAdminMemberTab('site')
        && !document.getElementById('main-system')?.classList.contains('hidden');
}
function ensureAdminMemberSiteReady() {
    const runtime = g_adminMemberRuntime, authId = adminCertificateAuthId;
    if (!canInitializeAdminMemberSite(runtime, authId) || ADMIN_MEMBER_PAGE_SCOPE === 'documents_admin') return Promise.resolve(false);
    if (window.AdminMemberSite?.isInitialized()) return Promise.resolve(true);
    if (g_siteCodeRequest) return g_siteCodeRequest;
    setAdminMemberSiteLoading('loading');
    g_siteCodeRequest = (async () => {
        try {
            const site = await AdminMemberAssets.ensureSite();
            // A delayed code download must not start tenant reads after the session or scope changed.
            if (!canInitializeAdminMemberSite(runtime, authId)) {
                setAdminMemberSiteLoading('idle');
                return false;
            }
            site.initialize();
            window.ErpSiteAdminGroups?.mount();
            setAdminMemberSiteLoading('ready');
            return true;
        } catch (_) {
            setAdminMemberSiteLoading('error');
            return false;
        } finally {
            g_siteCodeRequest = null;
        }
    })();
    return g_siteCodeRequest;
}
async function openAdminMemberSiteEditor() {
    const wasReady = window.AdminMemberSite?.isInitialized();
    if (!(await ensureAdminMemberSiteReady())) return false;
    if (document.getElementById('tab-site')?.style.display === 'none') return true;
    const currentPane = wasReady && (adminSiteListOwner('sub-legal') ? openAdminMemberLegalPane() : refreshVisibleAdminMemberSiteList());
    if (!currentPane) await loadInitialSiteSections();
    return true;
}
/* ADMIN_SITE_BOOT_END */

function refreshVisibleAdminMemberSiteList() {
    if (adminSiteListOwner('sub-activities')) return window.fetchActivities?.();
    if (adminSiteListOwner('sub-history')) return fetchHistory();
    if (adminSiteListOwner('sub-generation')) return fetchPowerGenerationLogs();
    if (adminSiteListOwner('sub-faqs')) return window.fetchFaqs?.();
    if (adminSiteListOwner('sub-partners')) return window.refreshSitePartnerPane?.();
    return null;
}

let adminSiteLegalLoad = null;
function syncAdminMemberLegalAssetsStatus() {
    const status = document.getElementById('site-legal-assets-status');
    const owner = adminSiteListOwner('sub-legal');
    if (adminSiteLegalLoad && owner !== adminSiteLegalLoad.owner) adminSiteLegalLoad = null;
    if (status) status.hidden = !owner || !['loading','error'].includes(status.dataset.readState);
}
async function openAdminMemberLegalPane(kind = '') {
    const owner = adminSiteListOwner('sub-legal');
    if (!owner) return false;
    const read = {owner,runtime:g_adminMemberRuntime};
    adminSiteLegalLoad = read;
    const current = () => adminSiteLegalLoad === read && read.runtime === g_adminMemberRuntime
        && owner === adminSiteListOwner('sub-legal');
    if (!window.CoopSiteLegalEditor || !window.CoopSiteLegalSamples) {
        setAdminListStatus('site-legal-assets-status','loading','가입 안내·약관 도구를 준비하고 있습니다…');
    }
    syncAdminMemberLegalAssetsStatus();
    try {
        const editor = await window.AdminMemberAssets.ensureSiteLegal();
        if (!current()) return false;
        editor.mount();
        if (['signup_purpose','signup_privacy','terms','privacy'].includes(kind)) editor.select(kind);
        setAdminListStatus('site-legal-assets-status','ready');
        syncAdminMemberLegalAssetsStatus();
        return await window.fetchSiteLegalDocuments();
    } catch (error) {
        if (!current()) return false;
        CoopSafeLog.error('가입 안내·약관 도구 준비 실패:',error);
        setAdminListStatus('site-legal-assets-status','error','가입 안내·약관 도구를 불러오지 못했습니다. 이 탭을 다시 눌러 주세요.');
        syncAdminMemberLegalAssetsStatus();
        return false;
    } finally {
        if (adminSiteLegalLoad === read) adminSiteLegalLoad = null;
    }
}

let sitePlantAccess = null;
function clearAdminMemberPlantPane() {
    document.getElementById('site-plant-legacy-editor').hidden=true;
    document.getElementById('site-plant-management-handoff').hidden=true;
    document.getElementById('site-plant-access-state').hidden=true;
    document.getElementById('openSitePlantManagement').onclick=null;
}
async function openAdminMemberPlantPane() {
    const runtime=g_adminMemberRuntime, authId=adminCertificateAuthId;
    if (!canInitializeAdminMemberSite(runtime,authId)) return;
    if (sitePlantAccess?.runtime!==runtime || sitePlantAccess.authId!==authId) sitePlantAccess=null;
    const owner=()=>canInitializeAdminMemberSite(runtime,authId) && !window.frameElement?.hidden;
    const handoff=document.getElementById('site-plant-management-handoff'), legacy=document.getElementById('site-plant-legacy-editor');
    const status=document.getElementById('site-plant-access-state'), message=document.getElementById('site-plant-access-message');
    const retry=document.getElementById('retrySitePlantAccess'), link=document.getElementById('openSitePlantManagement');
    if (!sitePlantAccess) {
        clearAdminMemberPlantPane();status.hidden=false;retry.hidden=true;message.textContent='발전소 관리 권한을 확인하고 있습니다.';
        const attempt={runtime,authId};
        sitePlantAccess=attempt;
        const deadline=new AbortController();
        let timer;
        const read=name=>{
            let query=name==='coop_power_plants'?_supabase.rpc(name,{p_action:'access'}):_supabase.rpc(name);
            if(query.abortSignal)query=query.abortSignal(deadline.signal);
            return Promise.resolve(query).catch(()=>({error:true}));
        };
        attempt.promise=Promise.race([Promise.all([
            read('platform_get_context'),
            runtime.runtime_profile==='legacy_full'&&runtime.effective_permissions?.includes('site.admin')
                ? read('coop_power_plants') : Promise.resolve({data:{allowed:false}})
        ]),new Promise(resolve=>{timer=setTimeout(()=>{deadline.abort();resolve([{error:true},{error:true}]);},10000);})])
            .then(([platform,staff])=>!platform.error&&platform.data?.is_platform_admin===true?'power_monitor_admin.html'
                :!staff.error&&staff.data?.allowed===true?'coop_power_plants.html'
                :platform.error||staff.error?null:'').finally(()=>clearTimeout(timer));
    }
    const attempt=sitePlantAccess;
    const route=await attempt.promise;
    if (!owner() || sitePlantAccess!==attempt) {
        if(sitePlantAccess===attempt&&!canInitializeAdminMemberSite(runtime,authId))clearAdminMemberPlantPane();
        return;
    }
    if (route===null) {
        sitePlantAccess=null;retry.hidden=false;message.textContent='발전소 관리 권한을 확인하지 못했습니다.';return;
    }
    status.hidden=true;
    if (route) {
        legacy.hidden=true;handoff.hidden=false;
        link.onclick=()=>{if(owner()&&sitePlantAccess===attempt)ErpWorkspaceResume.navigate(route);};
    } else {
        handoff.hidden=true;legacy.hidden=false;
        await fetchPlants();
    }
}

async function fetchSiteCertificationsForTab() {
    const runtime=g_adminMemberRuntime, authId=adminCertificateAuthId;
    const retry=document.getElementById('retrySiteCertifications');
    if(!canInitializeAdminMemberSite(runtime,authId))return;
    retry.hidden=true;
    const loaded=await fetchSiteCertifications();
    if(canInitializeAdminMemberSite(runtime,authId))retry.hidden=loaded===true;
}

let g_homeSettingsSaving = false;
let g_homeSettingsRecord = {};
let g_homePreviewModal = null;
let g_homePreviewTimer = 0;
let g_homePreviewSourceWindow = null;
let g_homePreviewChannel = null;
let g_homePreviewStorageKey = '';
let g_homePreviewRevision = 0;
let g_homePreviewImpactSource = 'sections';
const g_homePreviewFiles = new WeakMap();
let g_homeVisualStarted = false;
const HOME_CTA_PRESETS = new Set(['/signup.html', '#about', '#activities', '#contact', '']);

/* SITE_LAZY: setHomeImagePreview */

/* SITE_LAZY: previewHomeImage */

/* SITE_LAZY: clearHomeImage */

/* SITE_LAZY: updateHomeOverlayLabel */

/* SITE_LAZY: setHomeCtaValue */

/* SITE_LAZY: toggleHomeCtaCustom */

/* SITE_LAZY: readHomeCtaValue */

/* SITE_LAZY: normalizeHomeImpactRegions */

/* SITE_LAZY: renderHomeImpactRegions */

/* SITE_LAZY: addHomeImpactRegion */

/* SITE_LAZY: readHomeImpactRegions */

/* SITE_LAZY: updateHomeImpactModeUi */

/* SITE_LAZY: setHomeSettingsMode */

/* SITE_LAZY: handleHomeSettingsModeKey */

/* SITE_LAZY: initializeHomeFontOptions */

/* SITE_LAZY: updateHomeFontSelection */

/* SITE_LAZY: selectHomeFontPair */

/* SITE_LAZY: recommendHomeFonts */

/* SITE_LAZY: selectHomeTemplate */

/* SITE_LAZY: setHomeSettingsForm */

/* SITE_LAZY: fetchHomeSettings */

/* SITE_LAZY: validateHomeCtaUrl */

/* SITE_LAZY: collectHomeSettingsPayload */

/* SITE_LAZY: saveHomeSettings */

/* SITE_LAZY: readHomePreviewFile */

/* SITE_LAZY: collectSitePreviewDraft */

/* SITE_LAZY: collectHomePreviewSettings */

/* SITE_LAZY: getHomePreviewUrl */

/* SITE_LAZY: sendHomePreviewSettings */

/* Preview listener is installed by AdminMemberSite.initialize(). */

/* SITE_LAZY: queueHomePreviewUpdate */

/* SITE_LAZY: bindHomePreviewInputs */

/* SITE_LAZY: setHomePreviewDevice */

/* SITE_LAZY: openHomePreview */

let g_aboutSettingsSaving = false;
let g_aboutOriginalImageUrl = '';
let g_aboutPreviewObjectUrl = '';

function sanitizeAboutHtml(rawHtml) {
const allowedTags = new Set(['P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'SPAN', 'H2', 'H3', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'A']);
const doc = new DOMParser().parseFromString(`<div>${String(rawHtml || '')}</div>`, 'text/html');
const root = doc.body.firstElementChild;
if (!root) return '';
Array.from(root.querySelectorAll('*')).forEach((node) => {
if (!allowedTags.has(node.tagName)) {
if (['SCRIPT','STYLE','IFRAME','OBJECT','EMBED','SVG','MATH'].includes(node.tagName)) { node.remove(); return; }
node.replaceWith(...Array.from(node.childNodes));
return;
}
Array.from(node.attributes).forEach((attr) => {
const name = attr.name.toLowerCase();
if (node.tagName === 'SPAN' && name === 'style') {
const safe = [];
for (const property of ['color','background-color']) {
const value = node.style.getPropertyValue(property).trim();
if (/^(#[a-f0-9]{3,8}|rgba?\([0-9.,%\s]+\))$/i.test(value)) safe.push(`${property}:${value}`);
}
if (safe.length) node.setAttribute('style', safe.join(';')); else node.removeAttribute('style');
return;
}
if (node.tagName === 'A' && name === 'href') {
const href = String(attr.value || '').trim();
if (!/^(https?:\/\/|mailto:|tel:|#|\/)/i.test(href)) node.removeAttribute(attr.name);
return;
}
node.removeAttribute(attr.name);
});
if (node.tagName === 'A' && node.hasAttribute('href')) {
node.setAttribute('rel', 'noopener noreferrer');
}
});
return root.innerHTML.trim();
}

/* SITE_LAZY: aboutHtmlToEditableText */

/* SITE_LAZY: parseAboutListItems */

/* SITE_LAZY: revokeAboutPreviewObjectUrl */

/* SITE_LAZY: setAboutImageStatus */

/* SITE_LAZY: previewAboutImageFile */

/* SITE_LAZY: clearAboutImage */

/* SITE_LAZY: isManagedAboutImageUrl */

/* SITE_LAZY: deleteManagedAboutImage */

/* SITE_LAZY: fetchAboutSettings */




// [보조 함수] 전체 미리보기 업데이트 (탭 누를 때 실행됨)
// [수정] 전체 미리보기 (입력 안 한 건 안 보이게 처리)
// [수정] 전체 미리보기 (점 제거 반영)
let totalPreviewUpdateTimer = null;

/* SITE_LAZY: queueTotalPreviewUpdate */

/* SITE_LAZY: updateTotalPreview */

// [수정] 소개글 저장하기 (모달 적용)
/* SITE_LAZY: saveAboutSettings */

let g_siteCertifications = [];
let g_siteCertificationsLoaded = false;
let g_siteCertificationSaving = false;

/* SITE_LAZY: formatCertificationDate */

/* SITE_LAZY: resetSiteCertificationForm */

/* SITE_LAZY: clearSiteCertificationImage */

/* SITE_LAZY: editSiteCertification */

/* SITE_LAZY: renderSiteCertifications */

/* SITE_LAZY: fetchSiteCertifications */

/* SITE_LAZY: isManagedCertificationImageUrl */

/* SITE_LAZY: deleteManagedCertificationImage */

/* SITE_LAZY: saveSiteCertification */

/* SITE_LAZY: askDeleteSiteCertification */
// [보조 함수] 상태에 따라 슬라이더 숨기기/보이기
function toggleProgressSlider() {
const status = document.getElementById('plant-status').value;
const area = document.getElementById('plant-progress-area');

if (status === '운영중') {
area.style.display = 'none'; // 운영중이면 100%니까 숨김
} else {
area.style.display = 'block'; // 공사/준비중이면 보임
}
}

// [수정] 발전소 모달 열기 (진행률 불러오기 추가)


// [수정] 발전소 저장 (진행률 포함 전송)

// [추가] 발전소 삭제 요청
function askDeletePlant(id) { return requestManagedDelete('plant',id); }


// [수정] 통합 삭제 실행 함수 (중복 선언 해결 & 뱃지 삭제 추가)
// [수정] 통합 삭제 실행 함수 (중복 선언 해결 & 뱃지 삭제 추가)

const ADMIN_PLANT_PROGRESS_STAGES = Object.freeze([
Object.freeze({ value: 0, title: '후보지 선정' }),
Object.freeze({ value: 20, title: '부지 확보' }),
Object.freeze({ value: 40, title: '인허가' }),
Object.freeze({ value: 60, title: '착공·시공' }),
Object.freeze({ value: 80, title: '사용전검사·계통연계' }),
Object.freeze({ value: 100, title: '완공·상업운전' })
]);

function normalizeAdminPlantProgress(val) {
const numericValue = Number(val);
const safeValue = Math.max(0, Math.min(100, Number.isFinite(numericValue) ? numericValue : 0));
const stageValue = safeValue === 30 ? 0 : safeValue;
let normalizedValue = 0;
ADMIN_PLANT_PROGRESS_STAGES.forEach(stage => {
if (stageValue >= stage.value) normalizedValue = stage.value;
});
return normalizedValue;
}

function updateProgressLabel(val) {
const normalizedValue = normalizeAdminPlantProgress(val);
const stageIndex = ADMIN_PLANT_PROGRESS_STAGES.findIndex(stage => stage.value === normalizedValue);
const currentStage = ADMIN_PLANT_PROGRESS_STAGES[stageIndex];
const nextStage = ADMIN_PLANT_PROGRESS_STAGES[stageIndex + 1];
document.getElementById('plant-progress-label').innerText = `현재: ${currentStage.title} · 다음: ${nextStage ? nextStage.title : '운영 발전소로 전환'}`;
}



// [신규] 스토리지에서 실제 파일 삭제하는 함수


// [신규] 사진 삭제 버튼 클릭 시 (화면에서만 먼저 지움)
function clearPlantImage() {
document.getElementById('plant-file').value = ''; // 파일 선택 취소
document.getElementById('plant-img-url').value = ''; // 저장될 URL 비움

// 프리뷰 감추기
document.getElementById('plant-img-preview').style.display = 'none';
document.getElementById('plant-img-preview').src = '';
document.getElementById('plant-img-placeholder').style.display = 'block';
}

// [기존 수정] 이미지 미리보기
function previewImage(input) {
const file = input.files[0];
const preview = document.getElementById('plant-img-preview');
const placeholder = document.getElementById('plant-img-placeholder');

if(file) {
const reader = new FileReader();
reader.onload = function(e) {
preview.src = e.target.result;
preview.style.display = 'block';
placeholder.style.display = 'none';
}
reader.readAsDataURL(file);
}
}

// [기존 수정] 발전소 모달 열기 (기존 이미지 URL 기억하기)
let g_plantModalOpening = false;
async function openPlantModal(id) {
const modal = document.getElementById('plantModal');
if (g_plantModalOpening || g_plantSaving || modal.classList.contains('show')) return;
g_plantModalOpening = true;
try {

if(id) {
// 수정 모드
const { data, error } = await scopeAdminTenant(_supabase.from('site_power_plants').select('*')).eq('id', id).single();
if (error || !data) throw error || new Error('PLANT_NOT_FOUND');
	if(data) {
	document.getElementById('plant-project-type').value = normalizePlantProjectType(data.project_type);
	document.getElementById('plant-name').value = data.name;
	document.getElementById('plant-capacity').value = data.capacity;
	document.getElementById('plant-order').value = data.display_order;
	document.getElementById('plant-location').value = data.location || '';
	document.getElementById('plant-date').value = data.completion_date || '';
	document.getElementById('plant-status').value = data.status;
	document.getElementById('plant-url').value = data.monitor_url || '';
	document.getElementById('plant-participation-method').value = data.participation_method || 'equity';
	document.getElementById('plant-generation-calc-method').value = data.generation_calc_method && data.generation_calc_method !== 'direct_full' ? data.generation_calc_method : 'excluded';
	setPlantInputValue('plant-owner-name', data.project_owner_name);
	setPlantInputValue('plant-participation-capacity', data.participation_capacity);
	setPlantInputValue('plant-participation-share', data.participation_share_percent);
	setPlantInputValue('plant-public-note', data.public_note);

	const rate = normalizeAdminPlantProgress(data.progress_rate);
	document.getElementById('plant-progress').value = rate;
updateProgressLabel(rate);

// ★ 이미지 처리 (원본 기억 + 현재 상태 설정)
const imgUrl = data.image_url || '';
document.getElementById('plant-img-original').value = imgUrl; // [중요] 원본 기억 (나중에 삭제할 때 씀)
document.getElementById('plant-img-url').value = imgUrl;      // 현재 상태

const preview = document.getElementById('plant-img-preview');
const placeholder = document.getElementById('plant-img-placeholder');
if(imgUrl) {
preview.src = imgUrl;
preview.style.display = 'block';
placeholder.style.display = 'none';
} else {
preview.style.display = 'none';
placeholder.style.display = 'block';
}
}
	} else {
	// 신규 모드
	const maxOrder = g_plants.length > 0 ? Math.max(...g_plants.map(p => p.display_order)) : 0;
	['plant-name','plant-capacity','plant-url','plant-location','plant-date','plant-img-url','plant-img-original','plant-owner-name','plant-participation-capacity','plant-participation-share','plant-public-note'].forEach(id => document.getElementById(id).value = '');

	document.getElementById('plant-project-type').value = 'direct';
	document.getElementById('plant-participation-method').value = 'equity';
	document.getElementById('plant-generation-calc-method').value = 'excluded';
	document.getElementById('plant-order').value = maxOrder + 1;
	document.getElementById('plant-status').value = '준비중';
	document.getElementById('plant-progress').value = 0;
updateProgressLabel(0);

document.getElementById('plant-img-preview').style.display = 'none';
	document.getElementById('plant-img-placeholder').style.display = 'block';
	}
	toggleProgressSlider();
	togglePlantProjectTypeFields();
document.getElementById('plant-id').value = id || '';
document.getElementById('plant-file').value = '';
bootstrap.Modal.getOrCreateInstance(modal).show();
} catch (error) {
CoopSafeLog.error('Plant detail load failed:', error);
myAlert('발전소 정보를 불러오지 못했습니다. 잠시 후 해당 발전소의 수정을 다시 눌러주세요.', 'error');
} finally {
g_plantModalOpening = false;
}
}

// Keep the record's current photo until its replacement has been saved.
let g_plantSaving = false;
async function savePlant() {
if (g_plantSaving) return;
const name = String(document.getElementById('plant-name').value || '').trim();
if (!name) { myAlert("발전소명을 입력해주세요.", 'warning'); return; }

const capVal = document.getElementById('plant-capacity').value;
const orderVal = document.getElementById('plant-order').value;
const capacity = (capVal === '' || isNaN(capVal)) ? 0 : Number(capVal);
const order = (orderVal === '' || isNaN(orderVal)) ? 0 : Number(orderVal);
const status = document.getElementById('plant-status').value;
const progress = (status === '운영중') ? 100 : Number(document.getElementById('plant-progress').value);
const projectType = normalizePlantProjectType(document.getElementById('plant-project-type').value);
const participationMethod = document.getElementById('plant-participation-method').value || 'equity';
const participationCapacity = readNullableNumberInput('plant-participation-capacity');
const participationShare = readNullableNumberInput('plant-participation-share');
const generationCalcMethod = projectType === 'direct'
? 'direct_full'
: (document.getElementById('plant-generation-calc-method').value || 'excluded');

if (!Number.isFinite(capacity) || capacity < 0) {
myAlert('설비용량은 0 이상으로 입력해주세요.', 'warning');
return;
}
if (projectType === 'participation') {
const hasParticipationCapacity = Number.isFinite(participationCapacity) && participationCapacity > 0;
const hasParticipationShare = Number.isFinite(participationShare) && participationShare > 0;
if (!hasParticipationCapacity && !hasParticipationShare) {
myAlert('참여 발전형은 조합 참여 용량 또는 조합 지분율 중 하나를 입력해야 합니다.', 'warning');
return;
}
if (participationCapacity !== null && (!Number.isFinite(participationCapacity) || participationCapacity < 0)) {
myAlert('조합 참여 용량은 0 이상으로 입력해주세요.', 'warning');
return;
}
if (participationShare !== null && (!Number.isFinite(participationShare) || participationShare <= 0 || participationShare > 100)) {
myAlert('조합 지분율은 0보다 크고 100 이하로 입력해주세요.', 'warning');
return;
}
if (generationCalcMethod === 'capacity_ratio' && (!hasParticipationCapacity || capacity <= 0)) {
myAlert('참여용량 반영 기준을 쓰려면 전체 사업 용량과 조합 참여 용량을 모두 입력해야 합니다.', 'warning');
return;
}
if (generationCalcMethod === 'share_percent' && !hasParticipationShare) {
myAlert('지분율 반영 기준을 쓰려면 조합 지분율을 입력해야 합니다.', 'warning');
return;
}
}

const fileInput = document.getElementById('plant-file');
const originalUrl = document.getElementById('plant-img-original').value;
const newFile = fileInput.files[0] || null;
// Snapshot the whole form before the first asynchronous operation.
const updates = {
p_id: document.getElementById('plant-id').value || null,
	p_name: name,
	p_capacity: capacity,
	p_status: status,
	p_display_order: order,
p_progress: progress,
p_location: document.getElementById('plant-location').value,
p_area: null,
p_completion_date: document.getElementById('plant-date').value || null,
p_image_url: document.getElementById('plant-img-url').value,
p_monitor_url: document.getElementById('plant-url').value || null,
p_project_type: projectType,
p_participation_method: projectType === 'participation' ? participationMethod : null,
p_project_owner_name: projectType === 'participation' ? document.getElementById('plant-owner-name').value : null,
p_participation_capacity: projectType === 'participation' ? participationCapacity : null,
p_participation_share_percent: projectType === 'participation' ? participationShare : null,
p_generation_calc_method: generationCalcMethod,
p_public_note: projectType === 'participation' ? document.getElementById('plant-public-note').value : null
};

g_plantSaving = true;
showLoading(true);
try {
if (newFile) updates.p_image_url = await uploadFileToStorage(newFile, 'plants');
const { error } = await _supabase.rpc('upsert_plant_project_secure', updates);
if (error) throw error;
// A lost response may still mean the server committed. On failure keep both
// files; only a confirmed save permits cleanup of the previous photo.
if (originalUrl && originalUrl !== updates.p_image_url) await deleteOldFile(originalUrl);
bootstrap.Modal.getInstance(document.getElementById('plantModal'))?.hide();
await fetchPlants();
} catch (error) {
myAlert('저장 실패: ' + (error?.hint || error?.message || error), 'error');
} finally {
showLoading(false);
g_plantSaving = false;
}
}

function formatPowerGenerationKwh(value) {
const num = Number(value || 0);
if (!Number.isFinite(num)) return '0';
return num.toLocaleString('ko-KR', {
minimumFractionDigits: num % 1 === 0 ? 0 : 2,
maximumFractionDigits: 2
});
}

function formatPowerGenerationDate(value) {
if (!value) return '-';
const date = new Date(String(value).length <= 10 ? `${value}T00:00:00+09:00` : value);
if (Number.isNaN(date.getTime())) return String(value);
return new Intl.DateTimeFormat('ko-KR', {
timeZone: 'Asia/Seoul',
year: 'numeric',
month: '2-digit',
day: '2-digit'
}).format(date).replace(/\.\s?/g, '.').replace(/\.$/, '');
}

function formatPowerGenerationDateTime(value) {
if (!value) return '-';
const date = new Date(value);
if (Number.isNaN(date.getTime())) return String(value);
return new Intl.DateTimeFormat('ko-KR', {
timeZone: 'Asia/Seoul',
year: 'numeric',
month: '2-digit',
day: '2-digit',
hour: '2-digit',
minute: '2-digit',
hour12: false
}).format(date).replace(/\.\s?/g, '.').replace(/\.$/, '');
}

function getCurrentKstMonthString() {
const now = new Date();
const kst = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Seoul' }));
const year = kst.getFullYear();
const month = String(kst.getMonth() + 1).padStart(2, '0');
return `${year}-${month}`;
}

function ensurePowerGenerationFiltersReady() {
const monthInput = document.getElementById('power-generation-month');
if (monthInput && !monthInput.value) monthInput.value = getCurrentKstMonthString();
}

function updatePowerGenerationPlantOptions({filterOnly = false} = {}) {
const options = (Array.isArray(g_plants) ? g_plants : [])
.slice()
.sort((a, b) => Number(a.display_order || 0) - Number(b.display_order || 0) || String(a.name || '').localeCompare(String(b.name || '')));

const filterEl = document.getElementById('power-generation-plant-filter');
const modalEl = document.getElementById('power-generation-plant');
if (filterOnly && filterEl) {
const current = filterEl.value;
const retainedLabel = filterEl.selectedOptions[0]?.textContent;
filterEl.innerHTML = '<option value="">전체 발전소</option>' + options.map((plant) => `<option value="${escapeHtml(String(plant.id || ''))}">${escapeHtml(getPowerGenerationPlantOptionLabel(plant))}</option>`).join('');
if (current) {
    if (!options.some((plant) => String(plant.id) === current)) filterEl.add(new Option(retainedLabel || '선택한 발전소',current));
    filterEl.value = current;
}
}
if (!filterOnly && modalEl) {
const current = modalEl.value;
modalEl.innerHTML = options.map((plant) => `<option value="${escapeHtml(String(plant.id || ''))}">${escapeHtml(getPowerGenerationPlantOptionLabel(plant))}</option>`).join('');
if (current && options.some((plant) => String(plant.id) === current)) modalEl.value = current;
}
}

function getPowerGenerationProviderCatalogSafe() {
return Array.isArray(g_powerGenerationProviderCatalog) && g_powerGenerationProviderCatalog.length > 0
? g_powerGenerationProviderCatalog
: POWER_GENERATION_PROVIDER_FALLBACK_CATALOG;
}

function getPowerGenerationProviderMeta(providerKey) {
const normalized = String(providerKey || '').trim().toLowerCase();
return getPowerGenerationProviderCatalogSafe().find((item) => String(item.key || '').trim().toLowerCase() === normalized) || POWER_GENERATION_PROVIDER_FALLBACK_CATALOG[0];
}

async function fetchPowerGenerationProviderCatalog() {
try {
const { data, error } = await _supabase.rpc('get_power_generation_provider_catalog');
if (error) throw error;
if (Array.isArray(data) && data.length > 0) {
g_powerGenerationProviderCatalog = data;
return g_powerGenerationProviderCatalog;
}
if (Array.isArray(data?.providers)) {
g_powerGenerationProviderCatalog = data.providers;
return g_powerGenerationProviderCatalog;
}
} catch (error) {
CoopSafeLog.warn("[fetchPowerGenerationProviderCatalog] fallback:", error?.message || error);
}
g_powerGenerationProviderCatalog = POWER_GENERATION_PROVIDER_FALLBACK_CATALOG;
return g_powerGenerationProviderCatalog;
}

function updatePowerGenerationIntegrationPlantOptions() {
const el = document.getElementById('power-generation-integration-plant');
if (!el) return;
const options = (Array.isArray(g_plants) ? g_plants : [])
.slice()
.sort((a, b) => Number(a.display_order || 0) - Number(b.display_order || 0) || String(a.name || '').localeCompare(String(b.name || '')));
const current = String(el.value || '');
el.innerHTML = options.map((plant) => `<option value="${escapeHtml(String(plant.id || ''))}">${escapeHtml(plant.name || '-')}</option>`).join('');
if (current && options.some((plant) => String(plant.id) === current)) el.value = current;
else if (options[0]?.id) el.value = String(options[0].id);
}

function renderPowerGenerationProviderCards() {
const container = document.getElementById('power-generation-provider-grid');
if (!container) return;
const selectedProviderKey = String(document.getElementById('power-generation-provider-key')?.value || 'solaredge').trim().toLowerCase();
container.innerHTML = getPowerGenerationProviderCatalogSafe().map((provider) => {
const key = String(provider.key || '');
const isActive = String(provider.support_status || '') === 'active';
const isSelected = key.toLowerCase() === selectedProviderKey;
return `
<div class="power-generation-provider-card ${isSelected ? 'active' : ''} ${isActive ? '' : 'power-generation-provider-status-planned'}" onclick="selectPowerGenerationProvider('${escapeJsString(key)}')">
  <div class="d-flex justify-content-between align-items-start gap-2">
    <div class="provider-title">${escapeHtml(provider.label || key)}</div>
    <span class="badge ${isActive ? 'bg-success-subtle text-success border border-success-subtle' : 'bg-secondary-subtle text-secondary border border-secondary-subtle'}">${isActive ? '지원중' : '준비중'}</span>
  </div>
  <div class="provider-summary">${escapeHtml(provider.summary || '')}</div>
  <div class="mt-2">
    <a class="provider-link" href="${escapeHtml(provider.docs_url || '#')}" target="_blank" rel="noopener" onclick="event.stopPropagation()">공식 문서 보기</a>
  </div>
</div>`;
}).join('');
}

function renderPowerGenerationIntegrationRows() {
const container = document.getElementById('power-generation-integrations-list');
if (!container) return;
if (!Array.isArray(g_powerGenerationIntegrations) || g_powerGenerationIntegrations.length === 0) {
container.innerHTML = '<div class="text-muted small border rounded-3 bg-light px-3 py-4">저장된 고급 연동이 없습니다. 지원 공급사를 선택해 연동을 추가해보세요.</div>';
return;
}

container.innerHTML = g_powerGenerationIntegrations.map((row) => {
const provider = getPowerGenerationProviderMeta(row.provider_key);
const status = String(row.last_sync_status || 'idle');
const statusBadge = status === 'success'
? '<span class="badge bg-success-subtle text-success border border-success-subtle">최근 동기화 성공</span>'
: status === 'error'
  ? '<span class="badge bg-danger-subtle text-danger border border-danger-subtle">최근 동기화 실패</span>'
  : '<span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle">아직 동기화 전</span>';
const enabledBadge = row.is_enabled
? '<span class="badge bg-primary-subtle text-primary border border-primary-subtle">사용중</span>'
: '<span class="badge bg-light text-dark border">중지됨</span>';
const lastSyncText = row.last_synced_at ? formatPowerGenerationDateTime(row.last_synced_at) : '아직 기록 없음';
const messageText = String(row.last_sync_message || '').trim();
return `
<div class="power-generation-integration-item">
  <div class="d-flex justify-content-between align-items-start gap-3">
    <div>
      <div class="title">${escapeHtml(row.integration_name || '-')}</div>
      <div class="meta mt-1">${escapeHtml(row.plant_name || '-')} · ${escapeHtml(provider.label || row.provider_key || '-')}</div>
      <div class="meta mt-1">최근 동기화: ${escapeHtml(lastSyncText)}</div>
      ${messageText ? `<div class="meta mt-1">${escapeHtml(messageText)}</div>` : ''}
    </div>
    <div class="d-flex flex-column align-items-end gap-2">
      <div class="d-flex flex-wrap justify-content-end gap-2">${enabledBadge}${statusBadge}</div>
      <div class="actions">
        <button class="btn btn-sm btn-outline-secondary" onclick="editPowerGenerationIntegration('${escapeJsString(String(row.id || ''))}')">수정</button>
        <button class="btn btn-sm btn-outline-primary" onclick="syncPowerGenerationIntegration('${escapeJsString(String(row.id || ''))}')">지금 동기화</button>
        <button class="btn btn-sm btn-outline-danger" onclick="askDeletePowerGenerationIntegration('${escapeJsString(String(row.id || ''))}')">삭제</button>
      </div>
    </div>
  </div>
</div>`;
}).join('');
}

function getPowerGenerationProviderSectionIds() {
return ['solaredge', 'sma', 'fronius', 'enphase', 'huawei_fusionsolar'];
}

function setPowerGenerationInputValue(id, value) {
const el = document.getElementById(id);
if (el) el.value = value == null ? '' : String(value);
}

function getPowerGenerationInputValue(id) {
return String(document.getElementById(id)?.value || '').trim();
}

function getPowerGenerationWindowDays(id, fallbackValue) {
const raw = Number(document.getElementById(id)?.value || fallbackValue || 35);
const safe = Number.isFinite(raw) ? Math.trunc(raw) : Number(fallbackValue || 35);
return Math.max(1, Math.min(365, safe || 35));
}

function clearPowerGenerationCredentialInputs() {
[
'power-generation-solaredge-api-key',
'power-generation-sma-access-token',
'power-generation-enphase-api-key',
'power-generation-enphase-access-token',
'power-generation-huawei-system-code'
].forEach((id) => setPowerGenerationInputValue(id, ''));
}

function buildPowerGenerationIntegrationFormPayload(providerKey, integrationId) {
const isNew = !String(integrationId || '').trim();
switch (providerKey) {
case 'solaredge': {
const siteId = getPowerGenerationInputValue('power-generation-solaredge-site-id');
const apiKey = getPowerGenerationInputValue('power-generation-solaredge-api-key');
if (!siteId) throw new Error('SolarEdge Site ID를 입력해주세요.');
if (isNew && !apiKey) throw new Error('처음 저장할 때는 SolarEdge API Key가 필요합니다.');
return {
configJson: {
site_id: siteId,
window_days: getPowerGenerationWindowDays('power-generation-solaredge-window-days', 35)
},
credentialsJson: apiKey ? {
api_key: apiKey,
base_url: 'https://monitoringapi.solaredge.com'
} : null
};
}
case 'sma': {
const remotePlantId = getPowerGenerationInputValue('power-generation-sma-plant-id');
const accessToken = getPowerGenerationInputValue('power-generation-sma-access-token');
const baseUrl = getPowerGenerationInputValue('power-generation-sma-base-url') || 'https://monitoring.smaapis.de';
if (!remotePlantId) throw new Error('SMA Plant ID를 입력해주세요.');
if (isNew && !accessToken) throw new Error('처음 저장할 때는 SMA Access Token이 필요합니다.');
return {
configJson: {
remote_plant_id: remotePlantId,
base_url: baseUrl,
window_days: getPowerGenerationWindowDays('power-generation-sma-window-days', 35)
},
credentialsJson: accessToken ? {
access_token: accessToken
} : null
};
}
case 'fronius': {
const baseUrl = getPowerGenerationInputValue('power-generation-fronius-base-url');
if (!baseUrl) throw new Error('Fronius Base URL을 입력해주세요.');
return {
configJson: {
base_url: baseUrl
},
credentialsJson: null
};
}
case 'enphase': {
const systemId = getPowerGenerationInputValue('power-generation-enphase-system-id');
const apiKey = getPowerGenerationInputValue('power-generation-enphase-api-key');
const accessToken = getPowerGenerationInputValue('power-generation-enphase-access-token');
const baseUrl = getPowerGenerationInputValue('power-generation-enphase-base-url') || 'https://api.enphaseenergy.com';
if (!systemId) throw new Error('Enphase System ID를 입력해주세요.');
if (isNew && (!apiKey || !accessToken)) throw new Error('처음 저장할 때는 Enphase API Key와 Access Token이 모두 필요합니다.');
return {
configJson: {
system_id: systemId,
base_url: baseUrl,
window_days: getPowerGenerationWindowDays('power-generation-enphase-window-days', 35)
},
credentialsJson: (apiKey || accessToken) ? {
api_key: apiKey,
access_token: accessToken
} : null
};
}
case 'huawei_fusionsolar': {
const baseUrl = getPowerGenerationInputValue('power-generation-huawei-base-url');
const stationCode = getPowerGenerationInputValue('power-generation-huawei-station-code');
const userName = getPowerGenerationInputValue('power-generation-huawei-user-name');
const systemCode = getPowerGenerationInputValue('power-generation-huawei-system-code');
if (!baseUrl) throw new Error('FusionSolar Base URL을 입력해주세요.');
if (!stationCode) throw new Error('Station Code를 입력해주세요.');
if (!userName) throw new Error('API 계정 ID를 입력해주세요.');
if (isNew && !systemCode) throw new Error('처음 저장할 때는 System Code가 필요합니다.');
return {
configJson: {
base_url: baseUrl,
station_code: stationCode,
user_name_hint: userName,
window_days: getPowerGenerationWindowDays('power-generation-huawei-window-days', 35)
},
credentialsJson: (userName || systemCode) ? {
user_name: userName,
system_code: systemCode
} : null
};
}
default:
throw new Error('지원하지 않는 공급사입니다.');
}
}

function syncPowerGenerationProviderUI() {
const providerKey = String(document.getElementById('power-generation-provider-key')?.value || 'solaredge').trim().toLowerCase();
const provider = getPowerGenerationProviderMeta(providerKey);
const providerNameEl = document.getElementById('power-generation-provider-name');
const providerHintEl = document.getElementById('power-generation-provider-hint');
const plannedBox = document.getElementById('power-generation-provider-settings-planned');
const saveBtn = document.getElementById('power-generation-integration-save-btn');

if (providerNameEl) providerNameEl.innerText = provider.label || providerKey;
if (providerHintEl) providerHintEl.innerText = provider.summary || '';
getPowerGenerationProviderSectionIds().forEach((key) => {
const section = document.getElementById(`power-generation-provider-settings-${key}`);
if (section) section.classList.toggle('d-none', key !== providerKey);
});
const isActive = String(provider.support_status || '') === 'active';
plannedBox?.classList.toggle('d-none', isActive);
if (isActive) saveBtn?.removeAttribute('disabled');
else saveBtn?.setAttribute('disabled', 'disabled');

renderPowerGenerationProviderCards();
}

function selectPowerGenerationProvider(providerKey) {
if(powerPanel?.disabled||powerPanel?.job)return;
document.getElementById('power-generation-provider-key').value = providerKey || 'solaredge';
clearPowerGenerationCredentialInputs();
syncPowerGenerationProviderUI();
}

function resetPowerGenerationIntegrationForm() {
if(powerPanel)powerPanel.version=null;
document.getElementById('power-generation-integration-id').value = '';
document.getElementById('power-generation-provider-key').value = 'solaredge';
document.getElementById('power-generation-integration-name').value = '';
document.getElementById('power-generation-integration-enabled').checked = true;
setPowerGenerationInputValue('power-generation-solaredge-site-id', '');
setPowerGenerationInputValue('power-generation-solaredge-api-key', '');
setPowerGenerationInputValue('power-generation-solaredge-window-days', '35');
setPowerGenerationInputValue('power-generation-sma-plant-id', '');
setPowerGenerationInputValue('power-generation-sma-base-url', 'https://monitoring.smaapis.de');
setPowerGenerationInputValue('power-generation-sma-access-token', '');
setPowerGenerationInputValue('power-generation-sma-window-days', '35');
setPowerGenerationInputValue('power-generation-fronius-base-url', '');
setPowerGenerationInputValue('power-generation-enphase-system-id', '');
setPowerGenerationInputValue('power-generation-enphase-base-url', 'https://api.enphaseenergy.com');
setPowerGenerationInputValue('power-generation-enphase-api-key', '');
setPowerGenerationInputValue('power-generation-enphase-access-token', '');
setPowerGenerationInputValue('power-generation-enphase-window-days', '35');
setPowerGenerationInputValue('power-generation-huawei-base-url', '');
setPowerGenerationInputValue('power-generation-huawei-station-code', '');
setPowerGenerationInputValue('power-generation-huawei-window-days', '35');
setPowerGenerationInputValue('power-generation-huawei-user-name', '');
setPowerGenerationInputValue('power-generation-huawei-system-code', '');
updatePowerGenerationIntegrationPlantOptions();
syncPowerGenerationProviderUI();
}

function populatePowerGenerationIntegrationForm(row) {
if (!row) return;
if(powerPanel)powerPanel.version=row.updated_at;
document.getElementById('power-generation-integration-id').value = String(row.id || '');
document.getElementById('power-generation-provider-key').value = String(row.provider_key || 'solaredge');
document.getElementById('power-generation-integration-name').value = row.integration_name || '';
document.getElementById('power-generation-integration-enabled').checked = row.is_enabled !== false;
updatePowerGenerationIntegrationPlantOptions();
document.getElementById('power-generation-integration-plant').value = String(row.plant_id || '');
const config = row.config_json && typeof row.config_json === 'object' ? row.config_json : {};
setPowerGenerationInputValue('power-generation-solaredge-site-id', config.site_id || '');
setPowerGenerationInputValue('power-generation-solaredge-window-days', Number(config.window_days || 35));
setPowerGenerationInputValue('power-generation-solaredge-api-key', '');
setPowerGenerationInputValue('power-generation-sma-plant-id', config.remote_plant_id || '');
setPowerGenerationInputValue('power-generation-sma-base-url', config.base_url || 'https://monitoring.smaapis.de');
setPowerGenerationInputValue('power-generation-sma-access-token', '');
setPowerGenerationInputValue('power-generation-sma-window-days', Number(config.window_days || 35));
setPowerGenerationInputValue('power-generation-fronius-base-url', config.base_url || '');
setPowerGenerationInputValue('power-generation-enphase-system-id', config.system_id || '');
setPowerGenerationInputValue('power-generation-enphase-base-url', config.base_url || 'https://api.enphaseenergy.com');
setPowerGenerationInputValue('power-generation-enphase-api-key', '');
setPowerGenerationInputValue('power-generation-enphase-access-token', '');
setPowerGenerationInputValue('power-generation-enphase-window-days', Number(config.window_days || 35));
setPowerGenerationInputValue('power-generation-huawei-base-url', config.base_url || '');
setPowerGenerationInputValue('power-generation-huawei-station-code', config.station_code || '');
setPowerGenerationInputValue('power-generation-huawei-window-days', Number(config.window_days || 35));
setPowerGenerationInputValue('power-generation-huawei-user-name', config.user_name_hint || '');
setPowerGenerationInputValue('power-generation-huawei-system-code', '');
syncPowerGenerationProviderUI();
}

function editPowerGenerationIntegration(id) {
const target = (Array.isArray(g_powerGenerationIntegrations) ? g_powerGenerationIntegrations : []).find((item) => String(item.id || '') === String(id || ''));
if (!target) {
myAlert('연동 설정을 찾지 못했습니다.', 'warning');
return;
}
populatePowerGenerationIntegrationForm(target);
}

// Storage carries only the opaque receipt number and operation, never form data.
let powerPanel=null;
function powerCurrent(ctx) {
 return !!ctx && ctx===powerPanel && ctx.runtime===g_adminMemberRuntime && ctx.owner===contentOwner('power-generation')
   && ctx.modal.classList.contains('show');
}
function powerStatus(ctx,message,action='') {
 if(!powerCurrent(ctx)) return;
 const status=document.getElementById('power-integration-result');
 if(status.contains(document.activeElement)||document.activeElement===document.body)ctx.modal.focus({preventScroll:true});
 status.textContent=message;
 status.hidden=!message;
 if(action){
   const button=document.createElement('button');
   button.type='button'; button.className='btn btn-sm btn-outline-primary ms-2';
   button.textContent=action==='check'?'결과 확인':'다시 조회';
   button.onclick=()=>action==='check'?runPowerAction('check'):fetchPowerGenerationIntegrations(true);
   status.append(button);
 }
}
function powerLock(ctx,active){
 const grid=ctx.modal.querySelector('#power-generation-provider-grid');
 if(grid)grid.inert=active;
 if(active && !ctx.disabled){
   ctx.disabled=Array.from(ctx.modal.querySelectorAll('.power-generation-integration-form-card :is(input,select,button,textarea),#power-generation-integrations-list button,[onclick*="resetPowerGenerationIntegrationForm"]')).filter(el=>!el.disabled);
   if(ctx.disabled.includes(document.activeElement))ctx.modal.focus({preventScroll:true});
   ctx.disabled.forEach(el=>el.disabled=true);
 }else if(!active && ctx.disabled){
   ctx.disabled.forEach(el=>el.disabled=false);
   ctx.disabled=null;
 }
}
async function powerWithin(task){
 let timer;
 try{return await Promise.race([Promise.resolve().then(task),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('TIMEOUT')),10000);})]);}
 finally{clearTimeout(timer);}
}
async function powerKey(owner){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(owner));
 return 'erp:power-result:'+Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
function powerRemember(ctx,job){
 ctx.job=job;
 try{
   if(job)sessionStorage.setItem(ctx.key,JSON.stringify({token:job.token,command:job.command}));
   else sessionStorage.removeItem(ctx.key);
 }catch{}
}
async function fetchPowerGenerationIntegrations(silent,success='') {
 const ctx=powerPanel;
 if(!powerCurrent(ctx)||ctx.reading||ctx.busy)return;
 ctx.reading=true;
 powerLock(ctx,true);
 const list=document.getElementById('power-generation-integrations-list');
 list.textContent='연동 목록을 불러오는 중입니다…';
 if(!success)powerStatus(ctx,'');
 try{
   const [reply]=await powerWithin(()=>Promise.all([
     _supabase.rpc('get_power_generation_integrations'),
     ctx.init?Promise.resolve():fetchPowerGenerationProviderCatalog(),
     g_plants?.length?Promise.resolve():fetchPlants()
   ]));
   if(!powerCurrent(ctx))return;
   if(reply.error||!Array.isArray(reply.data))throw Error('INVALID_LIST');
   g_powerGenerationIntegrations=reply.data;
   if(!ctx.init){
     updatePowerGenerationIntegrationPlantOptions();
     renderPowerGenerationProviderCards();
     resetPowerGenerationIntegrationForm();
     ctx.init=true;
   }
   renderPowerGenerationIntegrationRows();
   powerStatus(ctx,success);
 }catch{
   if(powerCurrent(ctx)){
     g_powerGenerationIntegrations=[];
     list.textContent='';
     powerStatus(ctx,(success?success+' ':'')+'연동 목록을 불러오지 못했습니다.','list');
   }
 }finally{
   ctx.reading=false;
   if(powerCurrent(ctx)){
     powerLock(ctx,false);
     if(ctx.job){powerLock(ctx,true);powerStatus(ctx,'이전 요청의 결과를 확인해 주세요.','check');}
     else if(!ctx.init)powerLock(ctx,true);
     else syncPowerGenerationProviderUI();
   }
 }
}
async function runPowerAction(command,id=null,input=null) {
 const ctx=powerPanel;
 if(!powerCurrent(ctx)||ctx.busy||ctx.reading||!ctx.key)return;
 if(command==='check'&&!ctx.job)return;
 const previous=!!ctx.job;
 const job=ctx.job||{command,id,token:crypto.randomUUID()};
 ctx.busy=true;
 powerLock(ctx,true);
 powerRemember(ctx,job);
 powerStatus(ctx,previous?'이전 요청 결과를 확인하고 있습니다…':command==='sync'?'발전량을 수집하고 있습니다…':'고급 연동을 저장하고 있습니다…');
 const rpc=check=>_supabase.rpc('homepage_power_request',{p_request_id:job.token,p_command:job.command,
   p_id:job.id||null,p_check_only:check,p_input:check?null:input});
 let refresh='';
 try{
   let reply;
   if(!previous){
     try{
       const {data,error}=await powerWithin(()=>command==='save'?rpc(false):
         _supabase.functions.invoke('erp-power-generation-sync',{body:{integrationId:id,requestId:job.token}}));
       if(!error)reply=data;
       if(command==='save'&&['P0001','23505','22023','42501'].includes(error?.code))reply={status:'rejected'};
     }catch{}
   }
   if(!powerCurrent(ctx))return;
   const done=job.command==='save'?'saved':'synced';
   const matches=r=>r?.status===done&&!!r.id&&(!job.id||r.id===job.id);
   if(!matches(reply)&&!['rejected','changed','failed','expired','busy'].includes(reply?.status)){
     powerStatus(ctx,'요청 결과를 확인하고 있습니다…');
     const result=await powerWithin(()=>rpc(true));
     if(result.error)throw Error('UNKNOWN');
     reply=result.data;
   }
   if(!powerCurrent(ctx))return;
   if(matches(reply)){
     powerRemember(ctx,null);
     if(job.command==='save'){
       if(!previous||Object.hasOwn(job,'id')){
         resetPowerGenerationIntegrationForm();
         window.ErpWorkspaceResume?.checkpoint?.(ctx.modal.querySelector('.power-generation-integration-form-card'));
       }
       refresh='고급 연동 설정이 저장되었습니다.';
     }else{
       refresh='발전량 동기화가 완료되었습니다. ('+Number(reply.count??reply.synced_count).toLocaleString('ko-KR')+'건 수집)';
       void fetchPowerGenerationLogs().catch(()=>{});
     }
     powerStatus(ctx,refresh);
   }else{
     const info={
       changed:'연동 설정이 변경되었습니다. 최신 설정을 다시 선택해 주세요.',
       failed:'동기화에 실패했습니다. 연동 설정을 확인한 뒤 다시 시도해 주세요.',
       expired:'기존 동기화가 만료되어 반영되지 않았습니다. 다시 시도해 주세요.',
       busy:'다른 동기화가 진행 중입니다. 잠시 후 목록을 확인해 주세요.',
       rejected:'저장하지 못했습니다. 입력 내용과 권한을 확인해 주세요.',
       not_received:'이전 요청이 접수되지 않았습니다. 내용을 확인한 뒤 다시 시도해 주세요.'
     };
     if(reply?.status==='processing')return powerStatus(ctx,'아직 동기화 중입니다.','check');
     if(!Object.hasOwn(info,reply?.status))throw Error('UNKNOWN');
     powerRemember(ctx,null);
     powerStatus(ctx,info[reply.status]);
     if(['changed','failed'].includes(reply.status))refresh=info[reply.status];
   }
 }catch{
   if(powerCurrent(ctx))powerStatus(ctx,'처리 결과를 확인하지 못했습니다. 다시 보내지 않고 결과만 확인합니다.','check');
 }finally{
   ctx.busy=false;
   if(powerCurrent(ctx)&&!ctx.job){
     powerLock(ctx,false);
     if(refresh)await fetchPowerGenerationIntegrations(true,refresh);
   }
 }
}

async function savePowerGenerationIntegration() {
if(!powerCurrent(powerPanel)||powerPanel.busy||powerPanel.reading)return;
if(powerPanel.job)return runPowerAction('check');
const providerKey = String(document.getElementById('power-generation-provider-key').value || '').trim().toLowerCase();
const provider = getPowerGenerationProviderMeta(providerKey);
if (String(provider.support_status || '') !== 'active') {
return myAlert('현재 이 공급사는 아직 지원 준비중입니다.', 'warning');
}

const integrationId = String(document.getElementById('power-generation-integration-id').value || '').trim();
const plantId = String(document.getElementById('power-generation-integration-plant').value || '').trim();
const integrationName = String(document.getElementById('power-generation-integration-name').value || '').trim();
const isEnabled = document.getElementById('power-generation-integration-enabled').checked;

if (!plantId) return myAlert('발전소를 선택해주세요.', 'warning');
if (!integrationName) return myAlert('연동 이름을 입력해주세요.', 'warning');

let formPayload;
try {
formPayload = buildPowerGenerationIntegrationFormPayload(providerKey, integrationId);
} catch (error) {
return myAlert((error && error.message) || '입력값을 다시 확인해주세요.', 'warning');
}

const payload = {
p_id: integrationId || null,
p_plant_id: plantId,
p_provider_key: providerKey,
p_integration_name: integrationName,
p_is_enabled: isEnabled,
p_config_json: formPayload.configJson,
p_credentials_json: formPayload.credentialsJson
};

payload.version=powerPanel.version||null;
return runPowerAction('save',integrationId||null,payload);
}
function syncPowerGenerationIntegration(id){
 if(id)return runPowerAction('sync',String(id));
}
function askDeletePowerGenerationIntegration(id) { return requestManagedDelete('power-generation-integration',id); }

function syncPowerGenerationRetry() {
    const retry = document.getElementById('retrySiteGeneration');
    if (retry) retry.hidden = !['power-generation-summary-note','power-generation-list-status','power-generation-plant-status','power-generation-note-status']
        .some(id => document.getElementById(id)?.dataset.readState === 'error');
}

async function readPowerGenerationPart(key, id, makeQuery, apply, {pending,failed}) {
    const read = beginAdminSiteListRead(key,'sub-generation');
    if (!read) return false;
    setAdminListStatus(id,'loading',pending);
    syncPowerGenerationRetry();
    try {
        const {data,error} = await runAdminMemberRead(makeQuery,read.controller.signal);
        if (!isAdminSiteListReadCurrent(read)) return false;
        if (error) throw error;
        setAdminListStatus(id,'ready');
        apply(data);
        return true;
    } catch (error) {
        if (!isAdminSiteListReadCurrent(read)) return false;
        CoopSafeLog.error('[erp/admin_member] '+key+' unavailable',error);
        setAdminListStatus(id,'error',error?.code === 'ERP_READ_TIMEOUT' ? '조회가 지연되고 있습니다. 다시 확인해 주세요.' : failed);
        return false;
    } finally {
        if (isAdminSiteListReadCurrent(read)) syncPowerGenerationRetry();
        finishAdminSiteListRead(read);
    }
}

function fetchPowerGenerationStats() {
for (const id of ['power-generation-latest-day','power-generation-month-total','power-generation-cumulative','power-generation-operating-count',
  'power-generation-latest-date','power-generation-last-updated']) setText(id,'—');
return readPowerGenerationPart('generation-stats','power-generation-summary-note',
    () => _supabase.rpc('get_my_power_generation_stats'), stats => {
if (!stats || typeof stats !== 'object' || Array.isArray(stats)) throw new Error('GENERATION_STATS_INVALID');
document.getElementById('power-generation-latest-day').innerText = formatPowerGenerationKwh(stats.latest_day_total_kwh || 0);
document.getElementById('power-generation-month-total').innerText = formatPowerGenerationKwh(stats.current_month_total_kwh || 0);
document.getElementById('power-generation-cumulative').innerText = formatPowerGenerationKwh(stats.cumulative_total_kwh || 0);
document.getElementById('power-generation-operating-count').innerText = Number(stats.operating_plant_count || 0).toLocaleString('ko-KR');
document.getElementById('power-generation-latest-date').innerText = stats.latest_generation_date
? `최근 입력일 ${formatPowerGenerationDate(stats.latest_generation_date)}`
: '최근 입력일이 없습니다.';
document.getElementById('power-generation-last-updated').innerText = stats.latest_logged_at
? `최근 반영 ${formatPowerGenerationDateTime(stats.latest_logged_at)}`
: '아직 반영된 발전량 기록이 없습니다.';
const participationCount = Number(stats.participating_project_count || 0);
document.getElementById('power-generation-summary-note').innerText = stats.latest_generation_date
? `홈페이지 발전 현황은 ${formatPowerGenerationDate(stats.latest_generation_date)} 입력값까지 집계합니다.${participationCount > 0 ? ' 참여 발전형은 설정된 반영 기준으로 계산됩니다.' : ''}`
: '발전량을 입력하면 홈페이지 발전 현황이 이 데이터를 기준으로 집계됩니다.';
}, {pending:'발전량 집계를 불러오는 중입니다…',failed:'발전량 집계를 불러오지 못했습니다.'});
}

function powerGenerationPlantNames() {
    return new Map((Array.isArray(g_plants) ? g_plants : []).map(p => [String(p.id),p.name]));
}
function fetchPowerGenerationOptions() {
return readPowerGenerationPart('generation-plants','power-generation-plant-status',
    () => scopeAdminTenant(_supabase.from('site_power_plants').select('*')).order('display_order'), data => {
    if (!Array.isArray(data)) throw new Error('GENERATION_PLANTS_INVALID');
    g_plants = data;
    updatePowerGenerationPlantOptions({filterOnly:true});
    const names = powerGenerationPlantNames();
    document.querySelectorAll('#powerGenerationListBody [data-generation-plant]').forEach(cell => {
        cell.textContent = names.get(cell.dataset.generationPlant) || '—';
    });
}, {pending:'발전소 목록을 불러오는 중입니다…',failed:'발전소 목록을 불러오지 못했습니다.'});
}

function renderPowerGenerationRows(rows) {
const tbody = document.getElementById('powerGenerationListBody');
if (!tbody) return;
const plantMap = powerGenerationPlantNames();
const canReadNotes = hasAdminSiteReadAccess('generation_notes');
const adminHidden = canReadNotes ? '' : ' hidden';
tbody.innerHTML = '';

if (!Array.isArray(rows) || rows.length === 0) {
tbody.innerHTML = `<tr><td data-generation-empty colspan="${canReadNotes ? 6 : 4}" class="text-center text-muted py-4">입력된 발전량 기록이 없습니다.</td></tr>`;
return;
}

rows.forEach((row) => {
const plantId = String(row.plant_id || '');
const plantName = plantMap.get(plantId) || '—';
const sourceLabel = String(row.source_type || '').toLowerCase() === 'api'
? '<span class="badge bg-info-subtle text-info border border-info-subtle">API</span>'
: '<span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle">수동</span>';
tbody.innerHTML += `
<tr>
<td class="text-center">${formatPowerGenerationDate(row.generation_date)}</td>
<td data-generation-plant="${escapeHtml(plantId)}">${escapeHtml(plantName)}</td>
<td class="text-end fw-bold">${formatPowerGenerationKwh(row.generated_kwh)} kWh</td>
<td class="text-center">${sourceLabel}</td>
<td data-power-generation-admin data-generation-note="${escapeHtml(String(row.id || ''))}"${adminHidden}></td>
<td class="text-center" data-power-generation-admin${adminHidden}>
<button class="btn btn-sm btn-light" onclick="openPowerGenerationModal('${escapeJsString(String(row.id || ''))}')">수정</button>
<button class="btn btn-sm btn-outline-danger ms-1" onclick="askDeletePowerGenerationLog('${escapeJsString(String(row.id || ''))}')">삭제</button>
</td>
</tr>`;
});
}

const powerGenerationListFields = 'id,plant_id,generation_date,generated_kwh,source_type';
function requestPowerGenerationNotes(coopId, ids) {
    return _supabase.rpc('homepage_meter_notes', {p_coop_id:coopId,p_log_ids:ids});
}

function fetchAdminPowerGenerationNotes() {
    if (!hasAdminSiteReadAccess('generation_notes') || !adminSiteListOwner('sub-generation') || !g_powerGenerationLogs.length) return;
    const rows = g_powerGenerationLogs, coopId = g_adminMemberRuntime.coop_id;
    const ids = rows.map(row => row.id);
    return readPowerGenerationPart('generation-notes', 'power-generation-note-status',
        () => requestPowerGenerationNotes(coopId, ids), data => {
            if (g_powerGenerationLogs !== rows || !hasAdminSiteReadAccess('generation_notes')) return;
            if (!Array.isArray(data)) throw new Error('GENERATION_NOTES_INVALID');
            const notes = new Map(data.map(row => [row.id, row]));
            document.querySelectorAll('#powerGenerationListBody [data-generation-note]').forEach(el => {
                const item=notes.get(el.dataset.generationNote);
                el.textContent = item ? item.note || '-' : '';
                if(item?.auto_kwh!=null){
                    const compare=document.createElement('div');
                    compare.className='text-muted mt-1';
                    compare.textContent='자동 수집 '+formatPowerGenerationKwh(item.auto_kwh)+' kWh';
                    el.append(compare);
                }
            });
        }, {pending:'관리자 비고를 불러오는 중입니다…',failed:'비고를 불러오지 못했습니다. 다시 확인해 주세요.'});
}

async function fetchPowerGenerationLogs({filtersOnly = false} = {}) {
if (!adminSiteListOwner('sub-generation')) return false;
const tbody = document.getElementById('powerGenerationListBody');
if (!tbody) return false;
ensurePowerGenerationFiltersReady();
const monthValue = String(document.getElementById('power-generation-month')?.value || '').trim();
const plantId = String(document.getElementById('power-generation-plant-filter')?.value || '').trim();
cancelAdminSiteListReads(read => read.key === 'generation-notes');
setAdminListStatus('power-generation-note-status','ready');
tbody.replaceChildren();
tbody.setAttribute('aria-busy','true');
g_powerGenerationLogs = [];
const rows = readPowerGenerationPart('generation-list','power-generation-list-status',() => {
let query = scopeAdminTenant(_supabase.from('site_power_generation_logs').select(powerGenerationListFields))
    .order('generation_date', { ascending: false }).order('updated_at', { ascending: false }).limit(120);
if (monthValue) {
const [year, month] = monthValue.split('-').map((v) => Number(v));
if (Number.isFinite(year) && Number.isFinite(month)) {
const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
const monthEndDate = new Date(Date.UTC(year, month, 0));
const monthEnd = `${year}-${String(month).padStart(2, '0')}-${String(monthEndDate.getUTCDate()).padStart(2, '0')}`;
query = query.gte('generation_date', monthStart).lte('generation_date', monthEnd);
}
}
if (plantId) query = query.eq('plant_id', plantId);
return query;
}, data => {
if (!Array.isArray(data)) throw new Error('GENERATION_LOGS_INVALID');
g_powerGenerationLogs = data;
renderPowerGenerationRows(g_powerGenerationLogs);
void fetchAdminPowerGenerationNotes();
}, {pending:'발전량 기록을 불러오는 중입니다…',failed:'발전량 기록을 불러오지 못했습니다.'});
// A filter change must not restart the two independent reads, or delay the table.
if (!filtersOnly) { void fetchPowerGenerationOptions(); void fetchPowerGenerationStats(); }
try {
    return await rows;
} finally {
    if (!adminSiteListReads.has('generation-list')) tbody.setAttribute('aria-busy','false');
}
}

async function openPowerGenerationModal(id) {
    const modal = document.getElementById('powerGenerationModal');
    if (!hasAdminSiteReadAccess('generation_notes') || modal?.classList.contains('show')) return;
    const read = beginAdminSiteListRead('generation-detail', 'sub-generation');
    if (!read || !modal) return;
    const current = () => isAdminSiteListReadCurrent(read) && hasAdminSiteReadAccess('generation_notes');
    const signal = read.controller.signal;
    try {
        const [detail,plantsReady]=await Promise.all([
            id?runAdminMemberRead(()=>_supabase.rpc('homepage_action_review',{p_kind:'power-generation',p_id:String(id)}),signal):null,
            Array.isArray(g_plants)&&g_plants.length?true:fetchPowerGenerationOptions()
        ]);
        if(!current())return;
        const row=detail?.data?.item;
        if(id&&(detail?.error||detail?.data?.status!=='current'||!detail?.data?.revision||
           row?.id!==String(id)||!Object.hasOwn(row,'note')))throw Error('GENERATION_DETAIL_UNAVAILABLE');
        if (!plantsReady) return myAlert('발전소 목록을 불러오지 못했습니다. 다시 확인해 주세요.', 'error');
        if (!g_plants.length) return myAlert('먼저 발전소를 등록해주세요.', 'warning');
        updatePowerGenerationPlantOptions();
        document.getElementById('power-generation-id').value = id || '';
        document.getElementById('power-generation-plant').value = String(row?.plant_id || g_plants[0]?.id || '');
        document.getElementById('power-generation-date').value = row?.generation_date || getAdminMemberKstDateString();
        document.getElementById('power-generation-kwh').value = row?.generated_kwh ?? '';
        document.getElementById('power-generation-note').value = row?.note ?? '';
        bindSiteMutationModal(modal);
        beginContentEditor(modal,'power-generation',id,detail?.data?.revision||null);
        bootstrap.Modal.getOrCreateInstance(modal).show();
    } catch (_) {
        if (current()) myAlert('발전량 기록과 비고를 불러오지 못했습니다. 다시 확인해 주세요.', 'error');
    } finally { finishAdminSiteListRead(read); }
}

let savingGeneration=false;
async function savePowerGenerationLog() {
 const modal=document.getElementById('powerGenerationModal'),ctx=contentEditors.get(modal);
 if(savingGeneration||!contentEditorCurrent(ctx))return;
 const input=document.getElementById('power-generation-kwh'),raw=input.value.trim();
 const plant=document.getElementById('power-generation-plant').value.trim(),day=document.getElementById('power-generation-date').value;
 if(!plant)return myAlert('발전소를 선택해주세요.','warning');
 if(!day)return myAlert('발전일을 선택해주세요.','warning');
 if(!raw||!Number.isFinite(Number(raw))||Number(raw)<0){
   input.focus();return myAlert('발전량을 입력해 주세요. 발전량이 없으면 0을 입력하세요.','warning');
 }
 savingGeneration=true;
 const unlock=lockSiteMutationModal('powerGenerationModal','btn-save-generation','저장 중…');
 let confirmed=false;
 try{
   const result=await submitContent(ctx,{p_id:document.getElementById('power-generation-id').value||null,
     p_revision:ctx.base,p_plant_id:plant,p_generation_date:day,p_generated_kwh:Number(raw),
     p_note:document.getElementById('power-generation-note').value});
   if(!result||!contentEditorCurrent(ctx))return;
   confirmed=true;
   window.ErpWorkspaceResume?.checkpoint?.(modal);
   await closeSiteMutationModal('powerGenerationModal');
   if(ctx.owner===contentOwner(ctx.kind)){
     myAlert('발전량 기록이 저장되었습니다.');
     await fetchPowerGenerationLogs();
   }
 }catch(_){
   if(ctx.owner===contentOwner(ctx.kind))myAlert(confirmed?'저장됐습니다. 목록을 다시 확인해 주세요.':'저장할 수 없습니다. 현재 입력과 권한을 확인해 주세요.','warning');
 }finally{unlock();savingGeneration=false;}
}

function askDeletePowerGenerationLog(id) { return requestManagedDelete('power-generation',id); }

function clearPowerPanel(){
 const ctx=powerPanel;
 powerPanel=null;
 g_powerGenerationIntegrations=[];
 if(ctx){
   powerLock(ctx,false);
   clearPowerGenerationCredentialInputs();
   document.getElementById('power-generation-integrations-list').replaceChildren();
   document.getElementById('power-integration-result').replaceChildren();
   resetPowerGenerationIntegrationForm();
 }
}
async function openPowerGenerationAdvancedModal() {
 const owner=contentOwner('power-generation'),modal=document.getElementById('powerGenerationAdvancedModal');
 if(!owner||modal.classList.contains('show'))return;
 if(powerPanel&&(powerPanel.owner!==owner||powerPanel.runtime!==g_adminMemberRuntime))clearPowerPanel();
 const old=powerPanel;
 const ctx=powerPanel={owner,runtime:g_adminMemberRuntime,modal,job:old?.job,init:old?.init,version:old?.version};
 if(old)powerLock(old,false);
 modal.addEventListener('hidden.bs.modal',()=>{
   if(ctx===powerPanel){
     powerLock(ctx,false);
     clearPowerGenerationCredentialInputs();
   }
 },{once:true});
 bootstrap.Modal.getOrCreateInstance(modal).show();
 powerLock(ctx,true);
 const key=powerKey(owner);
 if(!modal.classList.contains('show'))await new Promise(resolve=>modal.addEventListener('shown.bs.modal',resolve,{once:true}));
 ctx.key=await key;
 if(!powerCurrent(ctx))return;
 try{
   const saved=JSON.parse(sessionStorage.getItem(ctx.key)||'null');
   if(!ctx.job&&['save','sync'].includes(saved?.command)&&/^[0-9a-f-]{36}$/i.test(saved.token))
     ctx.job={token:saved.token,command:saved.command};
 }catch{}
 await fetchPowerGenerationIntegrations(true);
 if(powerCurrent(ctx)&&ctx.job)await runPowerAction('check');
}
// ================================================================
// [기능 8] 문서 관리 (정관/규약)
// ================================================================

function getDocVisibilityMetaByTitle(title) {
const text = String(title || '').trim();
if (text.includes('정관') || text.includes('규약')) {
return {
scope: 'PUBLIC',
label: '전체 공개',
badgeClass: 'bg-success-subtle text-success border border-success-subtle'
};
}
if (text.includes('규정')) {
return {
scope: 'MEMBERS',
label: '조합원 공개',
badgeClass: 'bg-primary-subtle text-primary border border-primary-subtle'
};
}
return {
scope: 'MEMBERS',
label: '조합원 공개',
badgeClass: 'bg-primary-subtle text-primary border border-primary-subtle'
};
}

function getDocVisibilityMeta(scope, title) {
const normalizedScope = String(scope || '').toUpperCase();
if (normalizedScope === 'PUBLIC') {
return {
scope: 'PUBLIC',
label: '전체 공개',
badgeClass: 'bg-success-subtle text-success border border-success-subtle'
};
}
if (normalizedScope === 'OFFICIALS') {
return {
scope: 'OFFICIALS',
label: '대의원·임원 공개',
badgeClass: 'bg-warning-subtle text-warning border border-warning-subtle'
};
}
if (normalizedScope === 'MEMBERS') {
return {
scope: 'MEMBERS',
label: '조합원 공개',
badgeClass: 'bg-primary-subtle text-primary border border-primary-subtle'
};
}
return getDocVisibilityMetaByTitle(title);
}

function getDocRevisionGroupKey(doc) {
const groupId = String(doc?.document_group_id || '').trim();
if (groupId) return `group:${groupId}`;
return `title:${String(doc?.title || '').trim().toLowerCase()}`;
}

function getDocSortTimestamp(doc) {
return String(doc?.event_date || doc?.updated_at || '');
}

function sortDocsByRevisionDesc(a, b) {
const currentDelta = Number(b?.is_current === true) - Number(a?.is_current === true);
if (currentDelta) return currentDelta;
const dateCompare = String(b?.event_date || '').localeCompare(String(a?.event_date || ''));
if (dateCompare) return dateCompare;
return String(b?.updated_at || '').localeCompare(String(a?.updated_at || ''));
}

function buildDocFileButton(doc) {
const fileUrl = normalizeAdminHttpUrl(doc?.file_url);
return fileUrl
? `<a href="${escapeHtml(fileUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-xs btn-outline-success"><i class="bi bi-file-pdf"></i> 보기</a>`
: '<span class="text-muted text-xs">없음</span>';
}

function normalizeRevisionSummaryPreview(value, maxLen = 260) {
const raw = String(value ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
if (!raw) return '';
if (!Number.isFinite(maxLen) || maxLen <= 0 || raw.length <= maxLen) return raw;
return `${raw.slice(0, Math.max(0, maxLen - 3)).trimEnd()}...`;
}

function renderRevisionSummaryPreview(value, maxLen = 260) {
const normalized = normalizeRevisionSummaryPreview(value, maxLen);
if (!normalized) return '';
return `<div class="doc-revision-summary-preview fw-semibold">${escapeHtml(normalized)}</div>`;
}

function buildDocSummaryCell(doc, contentMaxLen = 90) {
const revisionSummaryHtml = renderRevisionSummaryPreview(doc?.revision_summary || '', 260);
const contentSummary = toPlainSummaryPreview(doc?.content || '', contentMaxLen);
const parts = [];
if (revisionSummaryHtml) {
parts.push(revisionSummaryHtml);
}
if (contentSummary !== '-') {
parts.push(`<div class="doc-content-summary-preview">${escapeHtml(contentSummary)}</div>`);
}
return parts.length ? parts.join('') : '<span class="text-muted">-</span>';
}

function buildDocDateVersionCell(doc) {
const versionText = escapeHtml(doc?.version || '-');
const dateText = escapeHtml(doc?.event_date || '-');
const currentBadge = doc?.is_current === true
? '<span class="badge bg-success-subtle text-success border border-success-subtle mt-1">현재 적용</span>'
: '<span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle mt-1">구판</span>';
return `<div class="fw-bold">${versionText}</div><small class="text-muted d-block">${dateText}</small>${currentBadge}`;
}

function buildDocActionButtons(doc, historyCount = 0) {
const id = escapeJsString(String(doc?.id || ''));
const historyButton = historyCount > 0
? `<button class="btn btn-sm btn-outline-secondary ms-1" type="button" data-bs-toggle="collapse" data-bs-target="#docHistory_${id.replace(/[^a-zA-Z0-9_-]/g, '')}"><i class="bi bi-clock-history"></i> 개정 이력 ${historyCount}건</button>`
: '';
return `
<button class="btn btn-sm btn-outline-primary" onclick="openDocRevisionModal('${id}')">개정판 등록</button>
<button class="btn btn-sm btn-light ms-1" onclick="openDocModal('${id}')">수정</button>
${historyButton}
<button class="btn btn-sm btn-outline-danger ms-1" onclick="askDeleteDoc('${id}')">삭제</button>`;
}

function buildDocHistoryRows(historyDocs) {
return historyDocs.map((doc) => {
const id = escapeJsString(String(doc?.id || ''));
const visibilityMeta = getDocVisibilityMeta(doc?.access_scope, doc?.title);
const visibilityBadge = `<span class="badge ${visibilityMeta.badgeClass}">${visibilityMeta.label}</span>`;
return `<tr>
<td class="text-start">${buildDocDateVersionCell(doc)}</td>
<td class="text-start">${escapeHtml(doc?.title || '-')}</td>
<td>${visibilityBadge}</td>
<td class="text-start small">${buildDocSummaryCell(doc, 70)}</td>
<td>${buildDocFileButton(doc)}</td>
<td>
  <button class="btn btn-sm btn-light" onclick="openDocHistoryViewModal('${id}')">보기</button>
  <button class="btn btn-sm btn-outline-danger ms-1" onclick="askDeleteDoc('${id}')">삭제</button>
</td>
</tr>`;
}).join('');
}

let adminRulesRead=null, adminRulesResume=null;
function adminRulesOwner(){
    return JSON.stringify([adminCertificateAuthId,g_adminMemberRuntime?.coop_id]);
}
function adminRulesVisible(){
    return !!adminCertificateAuthId&&!!g_adminMemberRuntime?.coop_id&&g_adminMemberRuntime.is_active!==false
        &&canAccessAdminMemberTab('site')&&document.getElementById('tab-site')?.classList.contains('active')
        &&document.getElementById('sub-docs')?.classList.contains('active')&&!window.frameElement?.hidden;
}
function setAdminRulesStatus(message='',retry=false){
    const notice=document.getElementById('adminRulesReadNotice'),status=document.getElementById('adminRulesReadStatus');
    status.textContent=message;notice.hidden=!message;status.classList.toggle('text-danger',retry);
    document.getElementById('adminRulesReadRetry').hidden=!retry;
}
function cancelAdminRulesRead(){
    const request=adminRulesRead;adminRulesRead=null;request?.abort();
    document.getElementById('docListBody')?.removeAttribute('aria-busy');
}

async function fetchDocs({replace=false}={}){
    if(!adminRulesVisible()||(adminRulesRead&&!replace))return;
    cancelAdminRulesRead();
    const owner=adminRulesOwner(),request=new AbortController(),tbody=document.getElementById('docListBody');
    adminRulesRead=request;tbody.replaceChildren();tbody.setAttribute('aria-busy','true');
    const current=()=>adminRulesRead===request&&owner===adminRulesOwner()&&adminRulesVisible();
    setAdminRulesStatus('규정·정관 목록을 불러오는 중…');
    try{
        const [{data,error}]=await window.ERPReadDeadline.run(signal=>Promise.all([
            window.ERPReadDeadline.initialRead(()=>scopeAdminTenant(_supabase.from('site_documents').select('*')).eq('category','doc')
                .order('event_date',{ascending:false}).order('updated_at',{ascending:false}),signal,current),
            window.AdminMemberAssets.ensureFeature('documents')
        ]),{signal:request.signal});
        if(!current())return;
        if(error||!Array.isArray(data))throw error||Error('RULES_LIST_UNAVAILABLE');
        renderAdminRuleList(tbody,data);setAdminRulesStatus();
    }catch(error){
        if(current())setAdminRulesStatus(error?.code==='ERP_READ_TIMEOUT'?'규정·정관 목록 조회가 지연되었습니다.':'규정·정관 목록을 불러오지 못했습니다.',true);
    }finally{
        if(adminRulesRead===request){adminRulesRead=null;tbody.removeAttribute('aria-busy');}
    }
}
function resumeAdminRulesRead(){
    if(!window.frameElement?.hidden){void fetchDocs();return;}
    cancelAdminRulesRead();
    adminRulesResume=adminRulesOwner();
    document.getElementById('docListBody').replaceChildren();
    setAdminRulesStatus('규정·정관 목록을 불러오는 중…');
}
document.getElementById('adminRulesReadRetry')?.addEventListener('click',()=>void fetchDocs());

function canImportBoardRules(){
    return ADMIN_MEMBER_PAGE_SCOPE==='documents_admin' && permissionSet?.has('minutes.manage')
        && permissionSet.has('documents.manage') && isAdminMemberRuntimeModuleEnabled('minutes');
}
document.getElementById('rule-start')?.addEventListener('click',async function(){
    const owner=docModalOwner();
    if(!owner||!canImportBoardRules()||this.disabled)return;
    if(window.BoardRuleImport)return window.BoardRuleImport.toggle();
    this.disabled=true;
    const status=document.getElementById('rule-status');
    status.textContent='규정 불러오기 준비 중…';
    const script=document.createElement('script');
    script.src=this.dataset.src;script.integrity=this.dataset.integrity;script.crossOrigin='anonymous';
    try{
        await window.ERPReadDeadline.run(()=>new Promise((resolve,reject)=>{
            script.onload=resolve;script.onerror=reject;document.head.appendChild(script);
        }),{timeoutMs:10000});
        if(owner===docModalOwner()&&canImportBoardRules())window.BoardRuleImport.toggle();
    }catch{
        script.remove();
        if(owner===docModalOwner())status.textContent='불러오기를 준비하지 못했습니다. 다시 눌러 주세요.';
    }finally{this.disabled=false;}
});

function renderAdminRuleList(tbody,data){
    const allowed=canImportBoardRules();
    document.getElementById('rule-picker').hidden=!allowed;
    if(allowed&&docModalView?.mode!=='import'){
        const targets=document.getElementById('rule-target');
        targets.replaceChildren(new Option('새 규정 제정',''));
        for(const d of data||[]){
            if(!d.is_current)continue;
            const option=new Option('개정 · '+[d.title,d.version,d.event_date].filter(Boolean).join(' / '),d.id);
            option.dataset.updated=d.updated_at||'';
            targets.add(option);
        }
    }

if(!data || data.length === 0) {
tbody.innerHTML = '<tr><td colspan="6" class="py-4 text-muted">등록된 문서가 없습니다.</td></tr>';
return;
}

const groupsByKey = new Map();
data.forEach((doc) => {
const key = getDocRevisionGroupKey(doc);
if (!groupsByKey.has(key)) groupsByKey.set(key, []);
groupsByKey.get(key).push(doc);
});

const groups = Array.from(groupsByKey.values()).map((docs) => {
const sortedDocs = docs.slice().sort(sortDocsByRevisionDesc);
const currentDoc = sortedDocs.find((doc) => doc?.is_current === true) || sortedDocs[0];
return {
currentDoc,
historyDocs: sortedDocs.filter((doc) => String(doc?.id || '') !== String(currentDoc?.id || '')),
sortKey: getDocSortTimestamp(currentDoc)
};
}).sort((a, b) => String(b.sortKey || '').localeCompare(String(a.sortKey || '')));

const rows = [];
groups.forEach((group) => {
const doc = group.currentDoc;
const id = escapeJsString(String(doc?.id || ''));
const collapseId = `docHistory_${id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
const visibilityMeta = getDocVisibilityMeta(doc?.access_scope, doc?.title);
const visibilityBadge = `<span class="badge ${visibilityMeta.badgeClass}">${visibilityMeta.label}</span>`;
rows.push(`<tr>
<td class="text-start">${buildDocDateVersionCell(doc)}</td>
<td class="text-start">
  <div class="fw-bold">${escapeHtml(doc?.title || '-')}</div>
  ${group.historyDocs.length > 0 ? `<div class="text-muted x-small mt-1">구판 ${group.historyDocs.length}건 보관 중</div>` : ''}
</td>
<td>${visibilityBadge}</td>
<td class="text-start small" style="max-width:260px;">${buildDocSummaryCell(doc)}</td>
<td>${buildDocFileButton(doc)}</td>
<td>${buildDocActionButtons(doc, group.historyDocs.length)}</td>
</tr>`);
if (group.historyDocs.length > 0) {
rows.push(`<tr class="bg-light">
<td colspan="6" class="p-0">
<div class="collapse p-3" id="${collapseId}">
  <div class="text-start fw-bold small mb-2"><i class="bi bi-clock-history me-1"></i>개정 이력</div>
  <div class="table-responsive">
    <table class="table table-sm table-bordered bg-white mb-0 align-middle">
      <thead class="table-light text-center">
        <tr>
          <th style="width:150px;">날짜/버전</th>
          <th>제목</th>
          <th style="width:130px;">공개대상</th>
          <th>개정 내용</th>
          <th style="width:90px;">파일</th>
          <th style="width:130px;">관리</th>
        </tr>
      </thead>
      <tbody>${buildDocHistoryRows(group.historyDocs)}</tbody>
    </table>
  </div>
</div>
</td>
</tr>`);
}
});

tbody.innerHTML = rows.join('');
}

function setDocRevisionHint(mode) {
const hintEl = document.getElementById('doc-revision-hint');
if (!hintEl) return;
hintEl.className = 'alert alert-primary small hidden';
hintEl.textContent = '기존 문서를 바꾸지 않고 새 개정판을 등록합니다. 저장하면 이전 버전은 그대로 남습니다.';
if (mode === 'revision') {
hintEl.className = 'alert alert-primary small';
} else if (mode === 'history') {
hintEl.className = 'alert alert-light border small';
hintEl.textContent = '구판은 개정 이력으로 보관되는 문서입니다. 내용 수정은 현재판에서 새 개정판을 등록해 반영하세요.';
}
}

function setDocModalReadonly(isReadonly) {
['doc-title', 'doc-version', 'doc-access-scope', 'doc-date', 'doc-revision-summary', 'doc-content', 'doc-current'].forEach((fieldId) => {
const field = document.getElementById(fieldId);
if (field) field.disabled = !!isReadonly;
});
const saveBtn = document.getElementById('btn-save-doc');
if (saveBtn) saveBtn.classList.toggle('hidden', !!isReadonly);
}

function populateDocModalFields(data = {}) {
document.getElementById('doc-title').value = data.title || '';
document.getElementById('doc-version').value = data.version || '';
document.getElementById('doc-date').value = data.event_date || getAdminMemberKstDateString();
document.getElementById('doc-revision-summary').value = data.revision_summary || '';
document.getElementById('doc-content').value = data.content || '';
document.getElementById('doc-current').checked = data.is_current !== false;
document.getElementById('doc-access-scope').value = getDocVisibilityMeta(data.access_scope, data.title).scope;
}

function showDocModal() {
bootstrap.Modal.getOrCreateInstance(document.getElementById('docModal')).show();
}

let docModalRead = null, docModalView = null, docModalSave = null;
function docModalOwner() {
    const coop = g_adminMemberRuntime?.coop_id, actor = adminCertificateAuthId;
    return coop && actor && g_adminMemberRuntime?.is_active !== false && !window.frameElement?.hidden
        && canAccessAdminMemberTab('site') && document.getElementById('tab-site')?.classList.contains('active')
        && document.getElementById('sub-docs')?.classList.contains('active')
        ? JSON.stringify([actor, coop]) : '';
}
function syncDocModalSaveButton() {
    const button = document.getElementById('btn-save-doc');
    if (!button) return;
    button.disabled = !docModalView || docModalView.mode === 'history' || !!docModalRead || !!docModalSave;
    button.textContent = docModalView?.mode === 'import'
        ? (docModalSave ? '확인 중…' : docModalView.pending ? '공개 결과 확인' : '공개하기')
        : docModalSave ? '저장 중…' : '저장하기';
}
function invalidateDocModalRead() {
    const read = docModalRead;
    docModalRead = null;
    read?.controller.abort();
    if (read) syncDocModalSaveButton();
}
document.getElementById('docModal')?.addEventListener('hide.bs.modal', ev => {
    if(docModalView?.mode==='import'){
        if(docModalSave){ev.preventDefault();return;}
        window.BoardRuleImport?.clearModal();
    }
    docModalView = null;
    invalidateDocModalRead();
    syncDocModalSaveButton();
});
document.getElementById('docModal')?.addEventListener('input', invalidateDocModalRead);
document.getElementById('docModal')?.addEventListener('change', invalidateDocModalRead);
document.getElementById('site-docs-tab-link')?.addEventListener('hide.bs.tab', invalidateDocModalRead);
window.addEventListener('pagehide', invalidateDocModalRead);
if (window.frameElement) new MutationObserver(invalidateDocModalRead)
    .observe(window.frameElement, { attributes:true, attributeFilter:['hidden'] });

async function loadDocModal(mode, id = '') {
    const owner = docModalOwner();
    if (!owner || docModalSave || (mode !== 'edit' && !id)) return;
    invalidateDocModalRead();
    const read = { owner, controller:new AbortController() };
    docModalRead = read;
    syncDocModalSaveButton();
    const current = () => docModalRead === read && !read.controller.signal.aborted && owner === docModalOwner();
    let timer;
    try {
        let fields = { title:'정관', event_date:getAdminMemberKstDateString(), is_current:true, access_scope:'PUBLIC' };
        if (id) {
            let query = scopeAdminTenant(_supabase.from('site_documents').select('*')).eq('id', id).single();
            if (typeof query.abortSignal === 'function') query = query.abortSignal(read.controller.signal);
            const { data, error } = await Promise.race([query, new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('조회 시간이 길어지고 있습니다. 다시 열어 주세요.')), 15000);
            })]);
            if (!current()) return;
            if (error) throw error;
            if (!data || String(data.id) !== String(id)) throw new Error('선택한 문서를 확인하지 못했습니다.');
            fields = mode === 'revision' ? {
                title:data.title, content:data.content, event_date:getAdminMemberKstDateString(),
                is_current:true, access_scope:getDocVisibilityMeta(data.access_scope, data.title).scope
            } : data;
        }
        if (!current()) return;
        docModalView = { owner, mode, id:mode === 'revision' ? '' : id, source:mode === 'revision' ? id : '',
            fileUrl:mode === 'edit' && id ? fields.file_url ?? null : null };
        document.getElementById('doc-id').value = docModalView.id;
        document.getElementById('doc-revision-source-id').value = docModalView.source;
        populateDocModalFields(fields);
        setDocModalReadonly(mode === 'history');
        setDocRevisionHint(mode);
        const titleEl = document.getElementById('doc-modal-title');
        if (titleEl) titleEl.textContent = mode === 'revision' ? '규정 개정판 등록'
            : mode === 'history' ? '규정 구판 보기' : '규정/문서 등록';
        showDocModal();
    } catch (error) {
        if (current()) myAlert('문서를 불러오지 못했습니다: ' + (error?.message || '다시 열어 주세요.'), 'error');
    } finally {
        clearTimeout(timer);
        if (docModalRead === read) {
            docModalRead = null;
            read.controller.abort();
            syncDocModalSaveButton();
        }
    }
}
function openDocModal(id) { return loadDocModal('edit', id); }
function openDocRevisionModal(id) { return loadDocModal('revision', id); }
function openDocHistoryViewModal(id) { return loadDocModal('history', id); }

// 문서의 본문과 처음 창을 연 대상이 맞을 때만 저장한다.
async function saveDoc() {
    const view = docModalView;
    if (!view || view.mode === 'history' || view.owner !== docModalOwner() || docModalRead || docModalSave
        || !document.getElementById('docModal')?.classList.contains('show')) return;
    if(view.mode==='import')return window.BoardRuleImport.publish(view);
    const title = document.getElementById('doc-title').value;
    if (!title) return myAlert('제목을 입력하세요.', 'warning');
    docModalSave = view;
    syncDocModalSaveButton();
    showLoading(true);
    const updates = {
        p_id: view.id || null,
        p_category: 'doc',
        p_title: title,
        p_date: document.getElementById('doc-date').value,
        p_content: document.getElementById('doc-content').value,
        p_version: document.getElementById('doc-version').value,
        p_file_url: view.fileUrl,
        p_is_current: document.getElementById('doc-current').checked,
        p_access_scope: document.getElementById('doc-access-scope').value,
        p_revision_summary: document.getElementById('doc-revision-summary').value || null,
        p_revision_source_id: view.source || null
    };
    const current = () => docModalView === view && docModalOwner() === view.owner;
    try {
        const { error } = await _supabase.rpc('upsert_document_secure', updates);
        if (!current()) return;
        if (error) myAlert('저장 실패: ' + error.message, 'error');
        else {
            bootstrap.Modal.getInstance(document.getElementById('docModal'))?.hide();
            void fetchDocs({replace:true});
        }
    } catch (_) {
        if (current()) myAlert('저장 결과를 확인하지 못했습니다. 목록을 확인해 주세요.', 'error');
    } finally {
        showLoading(false);
        if (docModalSave === view) docModalSave = null;
        syncDocModalSaveButton();
    }
}

// 삭제 (기존 삭제 함수 재활용)
function askDeleteDoc(id) {
deleteType = 'history'; // 문서는 기술적으로 history와 같은 테이블(site_documents)을 씀
document.getElementById('delete-target-id').value = id;
document.getElementById('btn-real-delete').onclick = confirmDelete;
new bootstrap.Modal(document.getElementById('deleteConfirmModal')).show();
}

const ACTIVITY_GALLERY_META_RE = /<!--\s*ACTIVITY_GALLERY:([\s\S]*?)\s*-->/;

/* SITE_LAZY: normalizeActivityGalleryUrls */

/* SITE_LAZY: parseActivityContentWithGallery */

/* SITE_LAZY: buildActivityContentWithGallery */

/* SITE_LAZY: normalizeActivityContentForEditor */

/* SITE_LAZY: releaseActivityCoverPreviewObjectUrl */

/* SITE_LAZY: getActivityGalleryUrlsFromState */

/* SITE_LAZY: syncActivityCoverHiddenFields */

/* SITE_LAZY: renderActivityCoverPreview */

/* SITE_LAZY: setActivityGalleryItemsFromUrls */

/* SITE_LAZY: setActivityCoverState */

/* SITE_LAZY: addActivityGalleryFiles */

/* SITE_LAZY: previewActivityCover */

/* SITE_LAZY: handleActivityGalleryDrag */

/* SITE_LAZY: handleActivityGalleryDrop */

/* SITE_LAZY: setActivityGalleryCover */

/* SITE_LAZY: removeActivityGalleryImage */

/* SITE_LAZY: clearActivityCover */

/* SITE_LAZY: getActivitySourceEventId */

/* SITE_LAZY: setActivitySourceEventId */

/* SITE_LAZY: formatActivitySourceEventDate */

/* SITE_LAZY: activitySourceTypeLabel */

/* SITE_LAZY: loadActivityParticipationEvents */

/* SITE_LAZY: getActivityParticipationPhotoPreview */

/* SITE_LAZY: buildActivitySourceSummary */

/* SITE_LAZY: applyActivitySourceEvent */

/* SITE_LAZY: loadSelectedActivitySourceEvent */

/* SITE_LAZY: activityPublishedPhotoExtension */

/* SITE_LAZY: publishActivityParticipationPhoto */

/* SITE_LAZY: deleteActivityPhotoIfUnreferenced */

/* SITE_LAZY: fetchActivities */

let g_activityEditorBridge = null;
let g_activityModalOpening = false;
let g_activityOriginalBody = '';
let g_activityEditorLoadedHtml = '';
let g_activityDateUserEdited = false;
let g_activityDraftBaseline = '';
let g_activityDiscardPending = false;
let g_activityAllowClose = false;

/* SITE_LAZY: getActivityDraftSnapshot */

/* SITE_LAZY: hasUnsavedActivityChanges */

/* SITE_LAZY: bindActivityDraftGuard */

/* SITE_LAZY: closeActivityAfterSave */

/* SITE_LAZY: ensureActivityRichEditor */

/* SITE_LAZY: updateActivitySaveLabel */

/* SITE_LAZY: openActivityModal */

/* SITE_LAZY: syncActivityHistoryMilestoneUi */

/* SITE_LAZY: saveActivity */

/* SITE_LAZY: askDeleteActivity */

/* SITE_LAZY: getExternalNewsAdminScopeLabel */

/* SITE_LAZY: normalizeExternalNewsAdminUrl */

/* SITE_LAZY: renderExternalNewsSyncStatus */

/* SITE_LAZY: fetchExternalNewsAdmin */

/* SITE_LAZY: syncExternalNewsAdmin */

/* SITE_LAZY: hasPartnerPendingChanges */

/* SITE_LAZY: resolvePartnerPendingPreview */

let g_partnerBadgeSyncTimer = null;
let g_partnerBadgePreviewRequestSeq = 0;

/* SITE_LAZY: renderPartnerSyncedBadgePreview */

/* SITE_LAZY: fetchPartnerMemberBadgeCodes */

/* SITE_LAZY: refreshPartnerBadgeSyncPreview */

/* SITE_LAZY: bindPartnerBadgeSyncInput */

const PARTNER_REQUEST_LOG_LIMIT = 100;

/* SITE_LAZY: parsePartnerRequestSnapshot */

/* SITE_LAZY: getPartnerRequestKindLabel */

/* SITE_LAZY: getPartnerRequestStageLabel */

/* SITE_LAZY: getPartnerRequestOutcomeBadge */

/* SITE_LAZY: renderPartnerRequestLogs */

/* SITE_LAZY: fetchPartnerRequestLogs */

// [수정] 파트너 목록 불러오기 (badges.js 활용)
/* SITE_LAZY: fetchPartners */
// [수정] 파트너 모달 열기 (수정 요청 데이터 우선 로드)
let g_partnerModalOpening = false;
/* SITE_LAZY: openPartnerModal */
// 4. 파트너 저장
// [3] 저장 함수 (ID 처리 + 공통 파일 함수 사용)
let g_partnerSaving = false;
/* SITE_LAZY: savePartner */

// 5. 파트너 삭제
/* SITE_LAZY: askDeletePartner */
// [보조] 이미지 프리뷰 공통 처리 함수 (코드 중복 줄이기)
/* SITE_LAZY: handleImagePreview */
// [보조] 파일 선택 시 프리뷰 (HTML onchange에 연결됨)
/* SITE_LAZY: previewPartnerImage */

// [보조] 이미지 삭제 버튼
/* SITE_LAZY: clearPartnerImage */
// 1. 뱃지 목록 불러오기
// [수정] 뱃지 목록 조회 (badges.js 활용)
let badgeListFetch = 0;
async function fetchBadges() {
    if (isBadgeManagementMobile()) return false;
    const owner = badgeWorkbenchOwner();
    if (!owner) return false;
    const fetchRun = ++badgeListFetch;
    const tbody = document.getElementById('badgeListBody');
    if (!tbody) return false;
    const status = document.getElementById('badge-list-status');
    if (status) status.textContent = '뱃지를 불러오는 중입니다…';
    try {
    await ensureBadgesReady();
    const [{data, error}, collections] = await Promise.all([
        scopeAdminTenant(_supabase.from('site_badges').select('*').eq('is_active', true)).order('display_order', {ascending:true}),
        _supabase.rpc('badge_series_manage',{p_action:'list'})
    ]);
    if (owner !== badgeWorkbenchOwner() || fetchRun !== badgeListFetch) return false;
    if (error) throw error;
    const seriesDenied=collections.error?.code==='42501';
    const seriesReady=!collections.error&&Array.isArray(collections.data?.groups);
    for (const id of ['badge-series-create','badge-series-import']) {
        const launcher=document.getElementById(id); if(launcher)launcher.hidden=seriesDenied;
    }
    if (status) status.textContent = seriesReady||seriesDenied?'':'단계형 배지 목록은 배지 관리 탭을 다시 눌러 확인해 주세요.';
    g_badges = data || [];
    const groups=seriesReady?collections.data.groups:[];
    const grouped=new Set(groups.flatMap(g=>g.badges.map(String)));
    tbody.innerHTML = groups.map(g=>{
        const id=escapeJsString(String(g.id));
        const state=g.state==='archived'?'운영 종료':g.state==='draft'?'초안':'운영 중';
        return '<tr><td>—</td><td>🏅</td><td class="text-start"><strong>'+escapeHtml(g.title)+
         '</strong><div class="small text-muted">'+escapeHtml(String(g.count))+'단계</div></td><td>단계형</td><td>'+state+
         '</td><td><button type="button" class="btn btn-sm btn-light" onclick="void openBadgeSeriesEditor(this,\''+id+
         '\')">'+(g.state==='archived'?'보기':'수정')+'</button></td></tr>';
    }).join('');
    g_badges.filter(b=>!grouped.has(String(b.id))&&(seriesReady||(!b.series_managed&&!isAddedSeriesBadge(b)))).forEach(b => {
        const badgeIdArg = escapeJsString(String(b.id || ''));
        const badgeColor = ['primary','secondary','success','danger','warning','info','light','dark'].includes(String(b.color || '').toLowerCase())
            ? String(b.color).toLowerCase() : 'secondary';
        const colorBadge = '<span class="badge bg-' + badgeColor + ' text-white">' + escapeHtml(b.color || badgeColor) + '</span>';
        tbody.innerHTML += '<tr><td>' + escapeHtml(b.display_order ?? '') + '</td><td class="fs-4">' + escapeHtml(b.icon || '') +
            '</td><td class="text-start"><div class="fw-bold">' + escapeHtml(b.name || '') + '</div><div class="small text-muted">' +
            escapeHtml(b.description || '-') + '</div>' + (isCapitalConditionBadge(b) ? '<div class="small text-muted">납입 출자금 ' + escapeHtml(Number(b.progress_target).toLocaleString('ko-KR')) + '원 이상</div>' : '') + '</td><td class="small font-monospace">' + escapeHtml(b.code || '') +
            '</td><td>' + colorBadge + '</td><td>' + (isAddedSeriesBadge(b) ? '단계형 배지' : b.progress_track === 'builder_condition' ? '조건형 · 활성화 완료' :
            '<button class="btn btn-sm btn-light" onclick="openBadgeModal(\'' + badgeIdArg +
            '\')">수정</button><button class="btn btn-sm btn-outline-danger ms-1" onclick="askDeleteBadge(\'' + badgeIdArg + '\')">삭제</button>') + '</td></tr>';
    });
    return true;
    } catch (error) {
        CoopSafeLog.error('Badge list unavailable:', error);
        if (status && owner === badgeWorkbenchOwner() && fetchRun === badgeListFetch) status.textContent = '최신 뱃지 목록을 불러오지 못했습니다. 잠시 후 뱃지 관리 탭을 다시 눌러주세요.';
        return false;
    }
}

let g_badgeSaving = false;
let badgeWorkbenchController = null, badgeWorkbenchLaunch = 0;
let badgeRuleController = null, badgeRuleLaunch = 0;
let badgeSeriesController = null, badgeSeriesLaunch = 0;
let badgeSuggestionController = null, badgeSuggestionLaunch = 0;
let badgeEditForConversion = null;
function isBadgeManagementMobile() {
    const n=window.navigator;
    return n?.userAgentData?.mobile === true || /Android|iPhone|iPad|iPod|Mobile/i.test(n?.userAgent||'')
        || (n?.platform === 'MacIntel' && n?.maxTouchPoints>1)
        || window.matchMedia?.('(hover: none) and (pointer: coarse)')?.matches === true;
}
const badgeWorkbenchOwner = () => canAccessAdminMemberTab('badges') && document.getElementById('tab-badges')?.classList.contains('active')
    ? badgeConditionOwner() : '';
const badgeSuggestionsOpen=()=>document.getElementById('badge-suggestions')?.open;
async function openBadgeSuggestions(trigger){
    const owner=badgeWorkbenchOwner(),dialog=document.getElementById('badge-suggestions');
    const blocked=()=>dialog?.open||document.getElementById('badge-series-editor')?.open||
        document.getElementById('badge-rule-editor')?.open||document.getElementById('badge-workbench')?.open||
        document.getElementById('badgeModal')?.classList.contains('show');
    if(!owner||!dialog||isBadgeManagementMobile()||blocked())return;
    const seq=++badgeSuggestionLaunch,status=document.getElementById('badge-workbench-launch-status');
    status.textContent='제안 창을 여는 중…';
    try{
        const mod=await window.AdminMemberAssets.ensureBadgeSuggestions();
        if(seq!==badgeSuggestionLaunch||owner!==badgeWorkbenchOwner())return;
        status.textContent='';
        if(blocked())return;
        badgeSuggestionController||=mod.mount({dialog,owner:badgeWorkbenchOwner,api:(args,signal)=>{
            const request=_supabase.rpc('badge_suggestions',args);
            return signal?request.abortSignal(signal):request;
        }});
        badgeSuggestionController.open(trigger);
    }catch{if(seq===badgeSuggestionLaunch&&owner===badgeWorkbenchOwner())status.textContent='제안 창을 열지 못했어요. 다시 눌러 주세요.';}
}
async function openBadgeSeriesEditor(trigger, groupId=null, importMode=false) {
    const owner=badgeWorkbenchOwner(),dialog=document.getElementById('badge-series-editor');
    const unavailable=()=>isBadgeManagementMobile()||badgeSuggestionsOpen()||document.getElementById('badge-rule-editor')?.open||document.getElementById('badge-workbench')?.open||document.getElementById('badgeModal')?.classList.contains('show');
    if(!owner||!dialog||dialog.open||unavailable())return;
    const run=++badgeSeriesLaunch,status=document.getElementById('badge-workbench-launch-status');
    status.textContent='단계형 배지를 여는 중입니다…';
    try{
        const mod=await window.AdminMemberAssets.ensureBadgeSeriesEditor();
        if(run!==badgeSeriesLaunch||owner!==badgeWorkbenchOwner()||unavailable())return;
        badgeSeriesController ||= mod.mount({dialog,owner:badgeWorkbenchOwner,api:args=>_supabase.rpc('badge_series_manage',args),
            apiTemplates:args=>_supabase.rpc('badge_series_templates',args),
            onAdded:async id=>{if(id===badgeWorkbenchOwner()){if(typeof Badges!=='undefined')Badges._allBadgesCache=null;await fetchBadges();}}});
        status.textContent='';badgeSeriesController.open(trigger,groupId,importMode);
    }catch{if(run===badgeSeriesLaunch&&owner===badgeWorkbenchOwner())status.textContent='단계형 배지를 열지 못했어요. 다시 눌러 주세요.';}
}
async function openBadgeRuleEditor(trigger) {
    const owner=badgeWorkbenchOwner(),dialog=document.getElementById('badge-rule-editor');
    if(!owner||!dialog||dialog.open||badgeSuggestionsOpen()||document.getElementById('badge-series-editor')?.open||document.getElementById('badge-workbench')?.open||document.getElementById('badgeModal')?.classList.contains('show'))return;
    const seq=++badgeRuleLaunch,status=document.getElementById('badge-workbench-launch-status');
    status.textContent='뱃지 편집기를 여는 중입니다…';
    try {
        const mod=await window.AdminMemberAssets.ensureBadgeRuleEditor();
        if(seq!==badgeRuleLaunch||owner!==badgeWorkbenchOwner()||badgeSuggestionsOpen()||document.getElementById('badge-series-editor')?.open||document.getElementById('badge-workbench')?.open)return;
        badgeRuleController ||= mod.mount({dialog,owner:badgeWorkbenchOwner,api:args=>_supabase.rpc('badge_rule_editor',args),checkIdeas:true,
            onActivated:async id=>{if(id===badgeWorkbenchOwner()){if(typeof Badges!=='undefined')Badges._allBadgesCache=null;await fetchBadges();}}});
        status.textContent='';badgeRuleController.open(trigger);
    }catch(_){if(seq===badgeRuleLaunch&&owner===badgeWorkbenchOwner())status.textContent='편집기를 열지 못했어요. 같은 버튼을 다시 눌러 주세요.';}
}
async function openBadgeWorkbench(view, trigger) {
    const owner = badgeWorkbenchOwner(), dialog = document.getElementById('badge-workbench');
    if (!owner || !dialog || dialog.open || badgeSuggestionsOpen() || document.getElementById('badge-series-editor')?.open || document.getElementById('badge-rule-editor')?.open || document.getElementById('badgeModal')?.classList.contains('show')) return;
    const seq = ++badgeWorkbenchLaunch, status = document.getElementById('badge-workbench-launch-status');
    try {
        status.textContent = '뱃지 도구를 여는 중입니다…';
        const mod = await window.AdminMemberAssets.ensureBadgeWorkbench();
        if (seq !== badgeWorkbenchLaunch || owner !== badgeWorkbenchOwner() || badgeSuggestionsOpen() || document.getElementById('badge-series-editor')?.open || document.getElementById('badge-rule-editor')?.open) return;
        badgeWorkbenchController ||= mod.mount({dialog, owner:badgeWorkbenchOwner,
            api: args => _supabase.rpc('badge_workbench_v2',args),
            onActivated: async completedOwner => {
                if (typeof Badges !== 'undefined') Badges._allBadgesCache = null;
                if (completedOwner === badgeWorkbenchOwner()) await fetchBadges();
            }});
        status.textContent = '';
        badgeWorkbenchController.open(view, trigger);
    } catch {
        if (seq === badgeWorkbenchLaunch && owner === badgeWorkbenchOwner())
            status.textContent = '뱃지 도구를 열지 못했습니다. 같은 버튼을 다시 눌러 주세요.';
    }
}
function leaveBadgeWorkbench() {
    ++badgeListFetch;
    ++badgeWorkbenchLaunch;
    ++badgeRuleLaunch;
    ++badgeSeriesLaunch;
    ++badgeSuggestionLaunch;
    badgeEditForConversion=null;
    const status = document.getElementById('badge-workbench-launch-status');
    if (status) status.textContent = '';
    badgeWorkbenchController?.invalidate();
    badgeRuleController?.invalidate();
    badgeSeriesController?.invalidate();
    badgeSuggestionController?.invalidate();
}
let badgeConditionPreview = null, badgeConditionRevision = 0, badgeConditionPreviewRequest = 0;
const pendingCapitalBadgeSaves = new Map();
const badgeControl = id => document.getElementById(id);
function canStartBadgeConversion(b) {
    return !!b&&!b.series_managed&&b.progress_track==null&&b.progress_tier==null&&b.progress_target==null
        &&!String(b.progress_unit||'').trim()&&!b.source_event_id;
}
function badgeEditSnapshot() {
    return JSON.stringify(['bg-id','bg-code','bg-icon','bg-name','bg-desc','bg-color','bg-order','bg-distribution'].map(id=>badgeControl(id)?.value));
}
function convertBadgeFromEdit(button) {
    const edit=badgeEditForConversion, modal=badgeControl('badgeModal');
    if(!edit||edit.owner!==badgeWorkbenchOwner()||!modal.classList.contains('show')||g_badgeSaving||button.hidden||button.disabled)return;
    if(edit.original!==badgeEditSnapshot()){
        badgeControl('bg-convert-status').textContent='수정한 내용을 먼저 저장한 뒤 전환해 주세요.';
        return;
    }
    button.disabled=true;
    const begin=()=>{
        if(edit!==badgeEditForConversion||edit.owner!==badgeWorkbenchOwner()||!modal.classList.contains('show')||g_badgeSaving){
            if(edit===badgeEditForConversion)button.disabled=false;
            return;
        }
        if(edit.original!==badgeEditSnapshot()){
            badgeControl('bg-convert-status').textContent='수정한 내용을 먼저 저장한 뒤 전환해 주세요.';
            button.disabled=false;
            return;
        }
        void closeSiteMutationModal('badgeModal').then(()=>{
            if(edit===badgeEditForConversion&&edit.owner===badgeWorkbenchOwner()&&!modal.classList.contains('show'))
                void openBadgeSeriesEditor(edit.trigger,'convert:'+edit.id);
        });
    };
    if(modal.dataset.siteShown==='0')modal.addEventListener('shown.bs.modal',begin,{once:true});
    else begin();
}
function badgeConditionOwner() {
    return adminCertificateAuthId && g_adminMemberRuntime?.coop_id && g_adminMemberRuntime.is_active !== false && !window.frameElement?.hidden
        ? JSON.stringify([String(adminCertificateAuthId),String(g_adminMemberRuntime.coop_id)]) : '';
}
function paidCapitalBadgeAmount(input) {
    const text = String(input || '').trim();
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text)) return null;
    const amount = Number(text.replaceAll(',',''));
    return Number.isSafeInteger(amount) && amount > 0 && amount <= 1000000000000 ? amount : null;
}
function resetPaidCapitalBadgePreview() {
    badgeConditionPreview = null;
    ++badgeConditionPreviewRequest;
    badgeControl('bg-capital-status').textContent = '';
    badgeControl('bg-capital-preview').disabled = false;
}
function showPaidCapitalBadgeMode(badge) {
    const active = badgeControl('bg-distribution').value === 'paid_capital_condition';
    badgeControl('bg-capital-condition').hidden = !active;
    badgeControl('bg-capital-min').readOnly = !!badge;
    badgeControl('bg-capital-preview').hidden = !!badge;
    resetPaidCapitalBadgePreview();
}
async function previewPaidCapitalBadge() {
    const owner = badgeConditionOwner(), modal = badgeControl('badgeModal'), revision = badgeConditionRevision;
    const amount = paidCapitalBadgeAmount(badgeControl('bg-capital-min').value);
    if (!owner || !modal.classList.contains('show') || badgeControl('bg-id').value || badgeControl('bg-distribution').value !== 'paid_capital_condition' || g_badgeSaving) return;
    const target = badgeControl('bg-capital-status'), button = badgeControl('bg-capital-preview');
    if (!amount) { target.textContent='1원 이상인 정수 금액을 입력해 주세요.'; return; }
    if (button.disabled) return;
    const request = ++badgeConditionPreviewRequest;
    badgeConditionPreview = null;
    const current = () => request === badgeConditionPreviewRequest && revision === badgeConditionRevision && owner === badgeConditionOwner()
        && modal.classList.contains('show') && badgeControl('bg-distribution').value === 'paid_capital_condition' && paidCapitalBadgeAmount(badgeControl('bg-capital-min').value) === amount;
    button.disabled = true; target.textContent = '대상 인원을 확인하고 있습니다…';
    let timer;
    try {
        const result = await Promise.race([_supabase.rpc('preview_paid_capital_badge',{p_min_won:amount}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),12000);})]);
        if (result.error || !Number.isInteger(result.data) || result.data<0) throw Error('preview unavailable');
        if (!current()) return;
        badgeConditionPreview={owner,revision,amount,count:result.data};
        target.textContent=`지금 조건을 충족한 조합원 ${result.data.toLocaleString('ko-KR')}명`;
    } catch { if (current()) { badgeConditionPreview=null; target.textContent='대상 인원을 확인하지 못했습니다. 다시 눌러 주세요.'; } }
    finally { clearTimeout(timer); if(request===badgeConditionPreviewRequest && revision===badgeConditionRevision)button.disabled=false; }
}
async function openBadgeModal(id) {
    if(isBadgeManagementMobile()||document.getElementById('badge-rule-editor')?.open||document.getElementById('badge-series-editor')?.open)return;
    const modal = document.getElementById('badgeModal');
    if (g_badgeSaving || modal.classList.contains('show')) return;
    bindSiteMutationModal(modal);
    const b = id ? g_badges.find(item => String(item.id) === String(id)) : null;
    if (b?.progress_track === 'builder_condition' || b?.series_managed === true || isAddedSeriesBadge(b)) return;
    if (id && !b) return myAlert('뱃지 정보를 찾지 못했습니다. 목록을 다시 불러온 뒤 선택해주세요.', 'warning');
    const trigger=document.activeElement;
    beginContentEditor(modal,'badge',id,contentBase(b,'name code icon description color display_order'));
    document.getElementById('bg-id').value = id || '';
    document.getElementById('bg-code').value = b?.code || '';
    document.getElementById('bg-icon').value = b?.icon || '🏅';
    document.getElementById('bg-name').value = b?.name || '';
    document.getElementById('bg-desc').value = b?.description || '';
    document.getElementById('bg-color').value = b?.color || 'primary';
    document.getElementById('bg-order').value = b?.display_order ?? g_badges.length + 1;
    const distribution = badgeControl('bg-distribution'), minimum = badgeControl('bg-capital-min');
    if (distribution && minimum) {
        ++badgeConditionRevision;
        if (!modal.dataset.capitalBadgeBound) {
            modal.addEventListener('hidden.bs.modal',()=>{++badgeConditionRevision;resetPaidCapitalBadgePreview();});
            modal.dataset.capitalBadgeBound='1';
            distribution.addEventListener('change',()=>showPaidCapitalBadgeMode(null));
            minimum.addEventListener('input',resetPaidCapitalBadgePreview);
            minimum.addEventListener('blur',()=>{const value=paidCapitalBadgeAmount(minimum.value);if(value)minimum.value=value.toLocaleString('ko-KR');});
            badgeControl('bg-capital-preview').addEventListener('click',previewPaidCapitalBadge);
        }
        distribution.value = isCapitalConditionBadge(b) ? 'paid_capital_condition' : 'manual';
        distribution.disabled = !!b;
        badgeControl('bg-code').readOnly = isCapitalConditionBadge(b) || /^CATALOG_[0-9a-f]{32}$/.test(String(b?.code || ''));
        minimum.value = isCapitalConditionBadge(b) ? Number(b.progress_target).toLocaleString('ko-KR') : '';
        showPaidCapitalBadgeMode(b);
    }
    badgeEditForConversion=canStartBadgeConversion(b)?{id:String(id),owner:badgeWorkbenchOwner(),trigger,original:badgeEditSnapshot()}:null;
    if(badgeControl('bg-convert')){
        badgeControl('bg-convert').hidden=!badgeEditForConversion;
        badgeControl('bg-convert').disabled=false;
        badgeControl('bg-convert-status').textContent='';
    }
    bootstrap.Modal.getOrCreateInstance(modal).show();
}

async function saveBadge() {
    if (g_badgeSaving) return;
    const updates = {
        p_id: document.getElementById('bg-id').value || null,
        p_code: document.getElementById('bg-code').value,
        p_icon: document.getElementById('bg-icon').value,
        p_name: document.getElementById('bg-name').value,
        p_desc: document.getElementById('bg-desc').value,
        p_color: document.getElementById('bg-color').value,
        p_order: Number(document.getElementById('bg-order').value)
    };
    if (!updates.p_name.trim() || !updates.p_code.trim() || !Number.isFinite(updates.p_order))
        return myAlert('뱃지 이름과 코드, 순서를 확인해주세요.', 'warning');
    const conditional = !updates.p_id && badgeControl('bg-distribution')?.value === 'paid_capital_condition';
    const owner = badgeConditionOwner(), revision = badgeConditionRevision;
    const ctx=contentEditors.get(document.getElementById('badgeModal'));
    if(!conditional&&!contentEditorCurrent(ctx))return;
    const visible = () => owner && owner===badgeConditionOwner() && revision===badgeConditionRevision && badgeControl('badgeModal').classList.contains('show');
    let intentKey, conditionPayload;
    if (conditional) {
        const min = paidCapitalBadgeAmount(badgeControl('bg-capital-min').value);
        if (!min || badgeConditionPreview?.revision!==revision || badgeConditionPreview.amount!==min || badgeConditionPreview.owner!==owner || !visible())
            return myAlert('납입 출자금 기준과 대상 인원을 먼저 확인해 주세요.','warning');
        if (!/^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/.test(updates.p_code.trim()) || updates.p_name.trim().length>100 || updates.p_icon.length>40 || updates.p_desc.length>500 || !Number.isInteger(updates.p_order) || updates.p_order<0 || updates.p_order>999999)
            return myAlert('이름, 고유 코드, 순서와 입력 길이를 확인해 주세요.','warning');
        const {p_id,...args} = updates;
        conditionPayload={...args,p_code:args.p_code.trim(),p_name:args.p_name.trim(),p_min_won:min};
        intentKey=JSON.stringify([owner,conditionPayload]);
        const request=pendingCapitalBadgeSaves.get(intentKey) || globalThis.crypto?.randomUUID?.();
        if (!request) return myAlert('안전한 연결에서 다시 시도해 주세요.','warning');
        pendingCapitalBadgeSaves.set(intentKey,request);
        conditionPayload.p_request_id=request;
    }
    g_badgeSaving = true;
    const unlock = lockSiteMutationModal('badgeModal', 'btn-save-badge', '저장 중…');
    showLoading(true);
    let confirmed = false;
    let timer;
    try {
        const response = conditional ? await Promise.race([_supabase.rpc('create_paid_capital_badge',conditionPayload),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),18000);})])
            : {data:await submitContent(ctx,{...updates,p_base:ctx.base})};
        if(!conditional&&(!response.data?.id||!contentEditorCurrent(ctx)))return;
        const {data,error}=response;
        if (error) throw error;
        if (conditional && (!data?.badge_id || !Number.isInteger(data.granted_count))) throw Error('receipt unavailable');
        confirmed = true;
        Badges._allBadgesCache = null;
        if (conditional && !visible()) return;
        if (conditional) pendingCapitalBadgeSaves.delete(intentKey);
        window.ErpWorkspaceResume?.checkpoint?.(document.getElementById('badgeModal'));
        await closeSiteMutationModal('badgeModal');
        try {
            if (await fetchBadges() === false) throw new Error('BADGE_LIST_REFRESH_FAILED');
        } catch (error) {
            CoopSafeLog.error('Badge saved; refresh failed:', error);
            myAlert('뱃지는 저장되었습니다. 목록을 다시 열어 확인해주세요. 다시 저장할 필요는 없습니다.', 'warning');
        }
        if (conditional && owner===badgeConditionOwner()) myAlert(`조건 뱃지를 저장했습니다. ${data.granted_count.toLocaleString('ko-KR')}명에게 지급했습니다.`);
    } catch (error) {
        CoopSafeLog.error('Badge save result unavailable:', error);
        if (conditional) {
            if (visible()) badgeControl('bg-capital-status').textContent = error?.code === '23505' ? '이미 사용 중인 고유 코드입니다. 다른 코드를 입력해 주세요.'
                : error?.code==='42501' ? '조건 뱃지를 관리할 권한을 확인해 주세요.'
                : '저장 결과를 확인하지 못했습니다. 같은 입력으로 다시 누르면 중복 등록 없이 이어서 확인합니다.';
            return;
        }
        myAlert(confirmed ? '뱃지는 저장되었습니다. 목록을 다시 열어 확인해주세요.' :
            '저장 결과를 확인하지 못했습니다. 입력 내용은 유지됩니다. 중복 등록을 피하려면 목록에서 저장 여부를 먼저 확인해주세요.', 'warning');
    } finally {
        clearTimeout(timer);
        showLoading(false);
        unlock();
        g_badgeSaving = false;
    }
}

// 4. 뱃지 삭제
function askDeleteBadge(id) { return requestManagedDelete('badge',id); }
// ================================================================
// [기능 10] FAQ 관리
// ================================================================

// 1. FAQ 목록 불러오기
/* SITE_LAZY: fetchFaqs */

/* SITE_LAZY: closeFaqAfterSave */

// 2. 모달 열기 (등록/수정)
let g_faqModalOpening = false;
let g_faqSaving = false;
let g_faqSaveConfirmed = false;
/* SITE_LAZY: openFaqModal */

// 3. 저장 함수
/* SITE_LAZY: saveFaq */

// 4. 삭제 요청
/* SITE_LAZY: askDeleteFaq */


// ================================================================
// [수정] 통합 삭제 함수에 FAQ 추가 (기존 confirmDelete 교체)
// ================================================================
function managedDeleteOwner(type){
 if(type==='notice')return hasAdminSiteReadAccess('notices')?adminSiteListOwner('tab-notices'):'';
 if(type==='badge')return badgeWorkbenchOwner()||'';
 if(type==='power-generation'&&!hasAdminSiteReadAccess('generation_notes'))return '';
 const pane=({plant:'sub-plants','power-generation':'sub-generation','power-generation-integration':'sub-generation',partner:'sub-partners',faq:'sub-faqs'})[type];
 return pane?adminSiteListOwner(pane):'';
}
async function requestManagedDelete(type,id){
 const owner=managedDeleteOwner(type),runtime=g_adminMemberRuntime;
 if(!owner||!id||g_siteDeleting)return;
 const current=()=>!cancelled&&managedDeleteOwner(type)===owner&&g_adminMemberRuntime===runtime;
 const routes={
   plant:fetchPlants,'power-generation':fetchPowerGenerationLogs,
   'power-generation-integration':()=>fetchPowerGenerationIntegrations(true),
   partner:()=>fetchPartners(),badge:fetchBadges,faq:()=>fetchFaqs(),notice:fetchNotices
 };
 let cancelled=false;
 const leave=()=>{if(!managedDeleteOwner(type))cancelled=true;};
 const cancel=()=>{cancelled=true;};
 const watch=new MutationObserver(leave);
 const pane=document.querySelector(type==='badge'?'#tab-badges':type==='notice'?'#tab-notices':'#tab-site');
 if(pane)watch.observe(pane,{attributes:true,attributeFilter:['class','hidden']});
 document.addEventListener('hide.bs.tab',cancel,true);window.addEventListener('pagehide',cancel);
 g_siteDeleting=true;
 try{
   await window.AdminMemberAssets.ensureManagedActions();
   if(!current())return;
   const faq=type==='faq'?window.AdminMemberSite?.captureFaqDelete?.(id):null;
   await window.HomepageManagedActions.remove({client:_supabase,kind:type,id:String(id),owner,current,alert:myAlert,
    refresh:routes[type],confirmed:()=>{
       if(type==='badge'&&typeof Badges!=='undefined')Badges._allBadgesCache=null;
       if(type==='faq')window.AdminMemberSite?.completeFaqDelete?.(faq);
    }});
 }catch(_){if(current())myAlert('삭제 화면을 불러오지 못했습니다. 다시 시도해 주세요.','warning');}
 finally{
   watch.disconnect();document.removeEventListener('hide.bs.tab',cancel,true);
   window.removeEventListener('pagehide',cancel);g_siteDeleting=false;
 }
}
let g_siteDeleting = false;
async function runSiteDelete(type, id) {
    if (g_siteDeleting) return;
    if(type!=='history')return requestManagedDelete(type,id);
    // Only the separate document administrator uses this legacy route.
    const route=['delete_document_secure',fetchHistory];
    if (!route || !id) return myAlert('삭제할 항목을 다시 선택해주세요.', 'warning');
    const faqContext = type === 'faq' ? window.AdminMemberSite?.captureFaqDelete?.(id) : null;
    g_siteDeleting = true;
    const unlock = lockSiteMutationModal('deleteConfirmModal', 'btn-real-delete', '삭제 중…');
    showLoading(true);
    let confirmed = false;
    try {
        const {error} = await _supabase.rpc(route[0], {p_id:id});
        if (error) throw error;
        confirmed = true;
        if (type === 'faq') window.AdminMemberSite?.completeFaqDelete?.(faqContext);
        if (type === 'badge') Badges._allBadgesCache = null;
        await closeSiteMutationModal('deleteConfirmModal');
        try {
            if (await route[1]() === false) throw new Error('SITE_DELETE_REFRESH_FAILED');
        } catch (error) {
            CoopSafeLog.error('Site item deleted; list refresh failed:', error);
            myAlert('삭제는 완료되었습니다. 목록을 다시 열어 확인해주세요. 다시 삭제할 필요는 없습니다.', 'warning');
        }
    } catch (error) {
        CoopSafeLog.error('Site delete result unavailable:', error);
        if (!confirmed&&type==='badge'&&error?.code==='23503') {
            myAlert('수여 이력이 연결된 뱃지는 삭제할 수 없어요.', 'warning');
        } else if (!confirmed&&type==='badge'&&error?.message==='BADGE_SERIES_STAGE_FIXED') {
            myAlert('단계형 뱃지는 묶음의 수정 화면에서 관리해 주세요.', 'warning');
        } else myAlert(confirmed ? '삭제는 완료되었습니다. 목록을 다시 열어 확인해주세요.' :
            '삭제 결과를 확인하지 못했습니다. 목록에서 삭제 여부를 먼저 확인해주세요.', 'warning');
    } finally {
        showLoading(false);
        unlock();
        g_siteDeleting = false;
    }
}

async function confirmDelete() {
    // Capture both before any await; changing another dialog cannot switch the refresh target.
    const type = deleteType;
    const id = document.getElementById('delete-target-id').value;
    await runSiteDelete(type, id);
}

// ================================================================
// [기능 0] 대시보드 로드 및 유틸
// ================================================================


// Reuse the roster's existing permission check and scoped search; no new role is granted.
function goToRegularMembers() {
  if (!canAccessAdminMemberTab('members')) { switchTab('members'); return; }
  const status = document.getElementById('filter-status');
  const type = document.getElementById('filter-type');
  const keyword = document.getElementById('search-keyword');
  if (status) status.value = '정상';
  if (type) type.value = 'all';
  if (keyword) keyword.value = '';
  switchTab('members', {manualMemberList: true});
  resetMemberPageAndFetch();
}

// 승인 대기 카드 클릭 시 조합원 탭으로 이동
function goToPendingMembers() {
  if (!canAccessAdminMemberTab('members')) { switchTab('members'); return; }
  const statusEl = document.getElementById('filter-status');
  if (statusEl) statusEl.value = '승인대기';
  const type = document.getElementById('filter-type');
  const keyword = document.getElementById('search-keyword');
  if (type) type.value = 'all';
  if (keyword) keyword.value = '';
  switchTab('members', {manualMemberList: true});
  resetMemberPageAndFetch();
}

function openCapitalReturnManagement() {
  switchTab('applications',{initialType:'governance',initialStatus:'pending',applicationView:'returns'});
}

function isAdminMemberRuntimeModuleEnabled(moduleKey) {
const modules = g_adminMemberRuntime && typeof g_adminMemberRuntime.modules === 'object'
? g_adminMemberRuntime.modules
: null;
if (!modules || !(moduleKey in modules)) return true;
return modules[moduleKey] !== false;
}

function isAdminMemberSiteProfile() {
return String(g_adminMemberRuntime?.runtime_profile || '') === 'site_member';
}

function usesAdminMemberFullPayoutWorkflow() {
return !isAdminMemberSiteProfile()
    && isAdminMemberRuntimeModuleEnabled('approval')
    && isAdminMemberRuntimeModuleEnabled('accounting');
}

function hasAdminMemberScopePermission(scopeKey) {
const safeScope = String(scopeKey || '').trim();
let cachedRole = '';
try {
    const userStored = localStorage.getItem('erp_user');
    if (userStored) cachedRole = String(JSON.parse(userStored)?.role || '').toLowerCase();
} catch (_) { cachedRole = ''; }
const cachedRoleIsAdmin = cachedRole === 'admin' || cachedRole === 'admin_all';
if (
    String(g_adminMemberRuntime?.runtime_profile || '') === 'site_member'
    && ['member_admin', 'site_admin'].includes(safeScope)
    && g_adminMemberRuntime?.module_access?.[safeScope] === true
) return cachedRoleIsAdmin;
if (!permissionSet || permissionSet.size === 0) return cachedRoleIsAdmin;
if (safeScope === 'member_admin') return permissionSet.has('member.admin');
if (safeScope === 'site_admin') return permissionSet.has('site.admin') || permissionSet.has('member.admin');
if (safeScope === 'documents_admin') return permissionSet.has('documents.manage') || permissionSet.has('site.admin') || permissionSet.has('member.admin');
return cachedRoleIsAdmin;
}

function hasAdminMemberBadgePermission() {
return isAdminMemberRuntimeModuleEnabled('site_admin')
    && (!isAdminMemberSiteProfile() || g_adminMemberRuntime?.module_access?.site_admin === true)
    && (permissionSet?.size ? permissionSet.has('site.admin') : hasAdminMemberScopePermission('site_admin'));
}

function canManageAdminMemberIndividualBadges() {
return !isAdminMemberSiteProfile()
    || (hasAdminMemberBadgePermission() && hasAdminMemberScopePermission('member_admin'));
}

let hcrecReferralView = null, hcrecReferralLoading = null, pendingPointsView = '';
const referralWorkspaceRoot=document.getElementById('hcrec-referral-workspace-root');
const referralWorkspaceHome=document.getElementById('tab-referrals');
function canManageHcrecReferralWorkspace() {
    return !!adminCertificateAuthId && !!g_adminMemberRuntime?.coop_id
        && g_adminMemberRuntime.is_active === true
        && canAccessAdminMemberTab('members');
}
const referralWorkspaceScope = () => canManageHcrecReferralWorkspace()
    ? JSON.stringify([adminCertificateAuthId, g_adminMemberRuntime.coop_id]) : '';
const hcrecReferralWorkspaceOwner = () => {
    if(!canManageHcrecReferralWorkspace()||window.frameElement?.hidden||!referralWorkspaceRoot?.isConnected)return '';
    if(referralWorkspaceRoot.classList.contains('is-embedded-in-points')){
        return hwaseongPointsOwner() ? referralWorkspaceScope() : '';
    }
    return referralWorkspaceHome?.classList.contains('active') ? referralWorkspaceScope() : '';
};
function pauseHcrecReferralWorkspace() {
    hcrecReferralLoading = null;
    hcrecReferralView?.leave(referralWorkspaceScope());
}
function restoreReferralWorkspaceHome() {
    if(!referralWorkspaceRoot||!referralWorkspaceHome||referralWorkspaceRoot.parentElement===referralWorkspaceHome)return;
    pauseHcrecReferralWorkspace();
    referralWorkspaceRoot.classList.remove('is-embedded-in-points');
    referralWorkspaceHome.append(referralWorkspaceRoot);
}
const pointsReferralHost=Object.freeze({
    canUse:()=>canManageHcrecReferralWorkspace()&&canEnterPointsManagementMenu(),
    mount(box){
        if(!hwaseongPointsOwner()||!pointsReferralHost.canUse()||!referralWorkspaceRoot)return;
        box.append(referralWorkspaceRoot);
        referralWorkspaceRoot.classList.add('is-embedded-in-points');
        void openHcrecReferralWorkspace();
    },
    unmount:restoreReferralWorkspaceHome
});
async function openHcrecReferralWorkspace() {
    const owner = hcrecReferralWorkspaceOwner();
    if (!owner || hcrecReferralLoading) return;
    if (hcrecReferralView) return hcrecReferralView.enter();
    const request = {owner}, status = document.getElementById('hcrec-referral-workspace-status');
    const retry = document.getElementById('hcrec-referral-workspace-load-retry');
    const current = () => hcrecReferralLoading === request && hcrecReferralWorkspaceOwner() === owner;
    hcrecReferralLoading = request;
    retry.hidden = true;
    status.textContent = '추천인 관리 화면을 준비하고 있어요.';
    try {
        const feature = await window.AdminMemberAssets.ensureHcrecReferralWorkspace();
        if (!current()) return;
        hcrecReferralView = feature.mount({client:_supabase, owner:hcrecReferralWorkspaceOwner,
            openMember: openMemberDetail,
            canUseJoint:() => g_adminMemberRuntime?.platform_features?.referral_mode==='joint',
            legacyOwner:() => g_adminMemberRuntime?.platform_features?.legacy_referral_admin===true ? adminCertificateAuthId : ''});
        hcrecReferralView.enter();
    } catch (_) {
        if (current()) {
            status.textContent = '추천인 관리 화면을 불러오지 못했어요.';
            retry.hidden = false;
        }
    } finally {
        if (hcrecReferralLoading === request) hcrecReferralLoading = null;
    }
}
function canAccessAdminMemberTab(tabName) {
const safeTab = String(tabName || '').trim();
if (!safeTab) return true;
if (safeTab === 'referrals') return canManageHcrecReferralWorkspace();
if (safeTab === 'badges' && (isBadgeManagementMobile() || !hasAdminMemberBadgePermission())) return false;
const knownTabs = new Set(['dashboard', ...ADMIN_MEMBER_TABS.member_admin, ...ADMIN_MEMBER_TABS.site_admin]);
if (!knownTabs.has(safeTab)) return false;
if (isAdminMemberSiteProfile() && safeTab === 'funds-manage') return false;
if (ADMIN_MEMBER_PAGE_SCOPE === 'site_admin' && safeTab === 'dashboard') return false;
if (ADMIN_MEMBER_PAGE_SCOPE === 'documents_admin' && safeTab !== 'site') return false;
if (ADMIN_MEMBER_PAGE_SCOPE === 'member_admin' && ADMIN_MEMBER_TABS.site_admin.includes(safeTab)) return false;
if (ADMIN_MEMBER_PAGE_SCOPE === 'site_admin' && ADMIN_MEMBER_TABS.member_admin.includes(safeTab)) return false;
if (safeTab === 'dashboard') return ADMIN_MEMBER_PAGE_SCOPE !== 'site_admin' && ADMIN_MEMBER_PAGE_SCOPE !== 'documents_admin';
if (ADMIN_MEMBER_TABS.member_admin.includes(safeTab)) return isAdminMemberRuntimeModuleEnabled('member_admin') && hasAdminMemberScopePermission('member_admin');
if (ADMIN_MEMBER_PAGE_SCOPE === 'documents_admin' && ADMIN_MEMBER_TABS.documents_admin.includes(safeTab)) return isAdminMemberRuntimeModuleEnabled('documents') && hasAdminMemberScopePermission('documents_admin');
if (safeTab === 'notices') return hasAdminSiteReadAccess('notices');
if (ADMIN_MEMBER_TABS.site_admin.includes(safeTab)) return isAdminMemberRuntimeModuleEnabled('site_admin') && hasAdminMemberScopePermission('site_admin');
return true;
}

function canRegisterAdminMemberDonation() {
    return !!adminCertificateAuthId && !!g_adminMemberRuntime?.coop_id && g_adminMemberRuntime.is_active !== false
        && permissionSet?.has('member.admin') === true && !isAdminMemberSiteProfile()
        && canAccessAdminMemberTab('members') && canAccessAdminMemberTab('funds-manage');
}

function selectAdminMemberSiteSubTab(subTabId) {
const safeSubTabId = String(subTabId || '').trim();
if (!safeSubTabId) return;
document.querySelectorAll('#tab-site .tab-content > .tab-pane').forEach((pane) => {
const isTarget = pane.id === safeSubTabId;
pane.classList.toggle('show', isTarget);
pane.classList.toggle('active', isTarget);
});
document.querySelectorAll('#tab-site .nav-link[data-bs-toggle="tab"]').forEach((link) => {
const href = String(link.getAttribute('href') || '').replace(/^#/, '');
link.classList.toggle('active', href === safeSubTabId);
});
}

function applyAdminMemberSiteScopeUi() {
const documentsScope = ADMIN_MEMBER_PAGE_SCOPE === 'documents_admin';
const documentsAdminEnabled = isAdminMemberRuntimeModuleEnabled('documents') && hasAdminMemberScopePermission('documents_admin');
const titleEl = document.getElementById('site-content-title');
if (titleEl) titleEl.textContent = documentsScope ? '📚 규정·정관 관리' : '홈페이지 관리';

const tabsEl = document.getElementById('site-content-tabs');
if (tabsEl) tabsEl.classList.toggle('hidden', documentsScope);

const movedNoteEl = document.getElementById('site-documents-moved-note');
if (movedNoteEl) movedNoteEl.classList.toggle('hidden', documentsScope || !documentsAdminEnabled);

const docsNavItem = document.getElementById('site-docs-nav-item');
if (docsNavItem) docsNavItem.classList.toggle('hidden', !documentsScope);

if (documentsScope) {
selectAdminMemberSiteSubTab('sub-docs');
} else {
const activePane = document.querySelector('#tab-site .tab-content > .tab-pane.show.active');
if (activePane?.id === 'sub-docs') selectAdminMemberSiteSubTab('sub-sections');
}
if(sitePlantAccess&&(sitePlantAccess.runtime!==g_adminMemberRuntime||sitePlantAccess.authId!==adminCertificateAuthId)){
    sitePlantAccess=null;clearAdminMemberPlantPane();
}
}

let hwaseongPointsView=null,hwaseongPointsRequest=null;
function activityPointsAdminProgram(){
    if(!adminCertificateAuthId||g_adminMemberRuntime?.is_active!==true||!canAccessAdminMemberTab('funds-manage')
      ||isAdminMemberSiteProfile())return '';
    const program=g_adminMemberRuntime.platform_features?.legacy_points_program;
    return program==='hcrec'||program==='yongin'?program:'';
}
function canUseHwaseongActivityPoints(){ return !!activityPointsAdminProgram(); }
const pointsMenuNarrowViewport=window.matchMedia('screen and (max-width: 991.98px)');
function canEnterPointsManagementMenu(){
    if(!canUseHwaseongActivityPoints())return false;
    if(document.body?.dataset.erpMobileTask==='member'&&pointsMenuNarrowViewport.matches)return false;
    const funds=document.getElementById('nav-funds-manage');
    const pointsTab=document.getElementById('hwaseong-points-tab-item');
    return !!funds && !!pointsTab && !pointsTab.hidden && !funds.hidden
        && !funds.classList.contains('hidden') && getComputedStyle(funds).display!=='none';
}
function syncReferralMenuAvailability(){
    const canManage=canManageHcrecReferralWorkspace(), canEnter=canEnterPointsManagementMenu();
    document.getElementById('nav-referrals')?.classList.toggle('hidden',!canManage||canEnter);
    const label=document.getElementById('member-points-referral-label');
    if(label)label.hidden=!(canManage&&canEnter);
    return canManage&&canEnter;
}
pointsMenuNarrowViewport.addEventListener('change',()=>{
    const wasEmbedded=referralWorkspaceRoot?.classList.contains('is-embedded-in-points');
    const wasStandalone=referralWorkspaceHome?.classList.contains('active');
    const canEmbed=syncReferralMenuAvailability();
    if(!canEmbed){
        const hadReferralIntent=wasEmbedded||pendingPointsView==='referrals';
        pendingPointsView='';
        restoreReferralWorkspaceHome();
        if(hadReferralIntent&&!window.frameElement?.hidden&&canManageHcrecReferralWorkspace())switchTab('referrals');
    }else if(wasStandalone&&!window.frameElement?.hidden){
        switchTab('referrals');
    }
});
function hwaseongPointsIdentity(){
    return canUseHwaseongActivityPoints() ? JSON.stringify([adminCertificateAuthId,g_adminMemberRuntime.coop_id]) : '';
}
function hwaseongPointsOwner(){
    return !window.frameElement?.hidden
      && document.getElementById('tab-funds-manage')?.classList.contains('active')
      && document.getElementById('sub-tab-hwaseong-points')?.classList.contains('active')
      ? hwaseongPointsIdentity() : '';
}
function leaveHwaseongActivityPoints(){
    window.HwaseongActivityPoints?.clearPendingForOtherOwners?.(hwaseongPointsIdentity(),'admin');
    hwaseongPointsRequest=null;hwaseongPointsView?.leave();hwaseongPointsView=null;
    restoreReferralWorkspaceHome();
    document.getElementById('hwaseong-points-admin-panel')?.replaceChildren();
}
const pointsPayoutIntentKey='erp_points_payout_approval_intent_v1';
function openPointsPayoutDraft(batchId){
    const owner=hwaseongPointsOwner();
    if(!owner||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(batchId))return;
    try{sessionStorage.setItem(pointsPayoutIntentKey,JSON.stringify({owner,batchId,expires:Date.now()+300000}));}
    catch(_){myAlert('전자결재의 지출결의에서 포인트 정산을 선택해 주세요.','warning');return;}
    const href=new URL('/erp/approval.html?tab=draft',location.origin).href;
    if(window.frameElement&&window.parent.ErpWorkspaceShell?.navigate(href))return;
    location.assign(href);
}
async function openHwaseongActivityPoints(options={}){
    const owner=hwaseongPointsOwner(), program=activityPointsAdminProgram(), panel=document.getElementById('hwaseong-points-admin-panel');
    if(!owner||!program||!panel)return;
    if(options.initialView==='referrals')pendingPointsView='referrals';
    if(hwaseongPointsRequest)return;
    if(!hwaseongPointsView){
        const request={owner};hwaseongPointsRequest=request;
        restoreReferralWorkspaceHome();
        panel.textContent='포인트 화면을 준비하고 있어요.';
        try{
            const feature=await window.AdminMemberAssets.ensureHwaseongActivityPoints();
            if(hwaseongPointsRequest!==request||hwaseongPointsOwner()!==owner)return;
            hwaseongPointsView=feature.mount({mode:'admin',program,client:_supabase,panel,owner:hwaseongPointsOwner,scopeOwner:hwaseongPointsIdentity,referralHost:pointsReferralHost,
              approvalHost:{openPayoutDraft:openPointsPayoutDraft,spreadsheet:async()=>{await window.AdminMemberAssets.ensureSpreadsheet();return window.XLSX;}},
              confirm:message=>window.CoopDialog?.confirm(message)??Promise.resolve(window.confirm(message))});
        }catch(_){
            if(hwaseongPointsRequest===request&&hwaseongPointsOwner()===owner){
                const retry=document.createElement('button');retry.type='button';retry.className='btn btn-outline-secondary btn-sm';
                retry.textContent='다시 불러오기';retry.addEventListener('click',openHwaseongActivityPoints);
                restoreReferralWorkspaceHome();
                panel.replaceChildren('포인트 화면을 불러오지 못했어요. ',retry);
            }
        }finally{if(hwaseongPointsRequest===request)hwaseongPointsRequest=null;}
    }
    if(hwaseongPointsOwner()===owner&&hwaseongPointsView){
        const initialView=pendingPointsView;pendingPointsView='';
        await hwaseongPointsView.enter({initialView});
    }
}
document.getElementById('hwaseong-points-tab')?.addEventListener('hidden.bs.tab',leaveHwaseongActivityPoints);
window.addEventListener('pagehide',leaveHwaseongActivityPoints);
if(window.frameElement)new MutationObserver(()=>{
    if(window.frameElement.hidden){
        if(referralWorkspaceRoot?.classList.contains('is-embedded-in-points'))pendingPointsView='referrals';
        leaveHwaseongActivityPoints();
    }
    else if(hwaseongPointsOwner())void openHwaseongActivityPoints();
}).observe(window.frameElement,{attributes:true,attributeFilter:['hidden']});

function canUseAdminMemberDividends() {
const r=g_adminMemberRuntime;
return !!r?.coop_id && r.is_active!==false && canAccessAdminMemberTab('funds-manage') && !isAdminMemberSiteProfile() && window.CoopRules?.policy(r.coop_name).dividends===true;
}

const memberRelatedWork=document.getElementById('member-related-work');
const relatedWorkspaceFrame=window.frameElement;
const relatedShellBody=relatedWorkspaceFrame?.ownerDocument.body;
function syncMemberRelatedWork(){
    const runtime=g_adminMemberRuntime;
    const eligible=!!adminCertificateAuthId&&!!runtime?.coop_id&&runtime.is_active!==false
        &&!relatedWorkspaceFrame?.hidden&&ADMIN_MEMBER_PAGE_SCOPE==='member_admin'&&!isAdminMemberSiteProfile()&&canAccessAdminMemberTab('members');
    const perms=new Set(runtime?.effective_permissions||[]);
    const base=new Set(runtime?.initial_setup?.active&&Array.isArray(runtime.base_effective_permissions)?runtime.base_effective_permissions:perms);
    const any=(...keys)=>keys.some(key=>perms.has(key)&&base.has(key));
    const links=[
        ['nav-meeting-participation',eligible&&isAdminMemberRuntimeModuleEnabled('minutes')&&any('member.admin','site.admin','minutes.manage')],
        ['nav-vote-hub',eligible&&isAdminMemberRuntimeModuleEnabled('vote')
            &&(relatedShellBody||document.body).classList.contains('erp-workspace-election')],
        ['nav-documents-admin',eligible&&isAdminMemberRuntimeModuleEnabled('documents')&&any('member.admin','site.admin','documents.manage')]
    ];
    for(const [id,allowed] of links)document.getElementById(id)?.classList.toggle('hidden',!allowed);
    if(memberRelatedWork&&!links.some(([,allowed])=>allowed))memberRelatedWork.open=false;
}
if(memberRelatedWork){
    const relatedNavObserver=new MutationObserver(syncMemberRelatedWork);
    relatedNavObserver.observe(relatedShellBody||document.body,{attributes:true,attributeFilter:['class']});
    if(relatedWorkspaceFrame)relatedNavObserver.observe(relatedWorkspaceFrame,{attributes:true,attributeFilter:['hidden']});
    window.addEventListener('pagehide',()=>relatedNavObserver.disconnect(),{once:true});
    document.addEventListener('click',event=>{
        if(memberRelatedWork.open&&!memberRelatedWork.contains(event.target))memberRelatedWork.open=false;
    });
    memberRelatedWork.addEventListener('keydown',event=>{
        if(event.key==='Escape'&&memberRelatedWork.open){
            event.preventDefault();memberRelatedWork.open=false;memberRelatedWork.querySelector('summary')?.focus();
        }
    });
    memberRelatedWork.addEventListener('click',event=>{
        const link=event.target.closest?.('a[data-related-page]:not(.hidden)');
        if(!link||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey
            ||typeof window.ErpWorkspaceResume?.navigate!=='function')return;
        event.preventDefault();
        window.ErpWorkspaceResume.navigate(link.getAttribute('href'));
    });
}

function applyAdminMemberRuntimeUi(runtime) {
if (g_adminMemberRuntime !== runtime) cancelMemberExportPreparation();
const oldInformationScope = g_adminMemberRuntime?.coop_id;
g_adminMemberRuntime = runtime && typeof runtime === 'object' ? runtime : null;
if (oldInformationScope !== g_adminMemberRuntime?.coop_id) {
    clearAdminSiteReadAccess();
    cancelAdminSiteListReads();
    g_plants = [];
    g_powerGenerationLogs = [];
    document.getElementById('powerGenerationListBody')?.replaceChildren();
}
const donationRegisterAction = document.getElementById('donation-register-action');
if (donationRegisterAction) donationRegisterAction.hidden = !canRegisterAdminMemberDonation();
if (oldInformationScope !== g_adminMemberRuntime?.coop_id || !canManageHcrecReferralWorkspace()) {
    pendingPointsView='';
    pauseHcrecReferralWorkspace();
    leaveHwaseongActivityPoints();
    clearMemberReferralDetail();
}
if (oldInformationScope !== g_adminMemberRuntime?.coop_id || !badgeWorkbenchOwner()) leaveBadgeWorkbench();
if (oldInformationScope !== g_adminMemberRuntime?.coop_id || !canAccessAdminMemberTab('members')) invalidateMemberRosterRead();
if (oldInformationScope !== g_adminMemberRuntime?.coop_id) {
    invalidateMemberInformationList(true);
    cancelDividendSetupReads();
    cancelWithdrawalDeemedDividendRead();
    window.DividendWorkflow?.invalidate(true);
}
if (oldInformationScope !== g_adminMemberRuntime?.coop_id || !canAccessAdminMemberTab('members')) window.MemberDemographics?.pauseOtherList(true);
const isSiteMemberProfile = isAdminMemberSiteProfile();
const pointsTab=document.getElementById('hwaseong-points-tab-item');
if(pointsTab){
    pointsTab.hidden=!canUseHwaseongActivityPoints();
    if(pointsTab.hidden||oldInformationScope!==g_adminMemberRuntime?.coop_id){
        leaveHwaseongActivityPoints();
        if(document.getElementById('sub-tab-hwaseong-points')?.classList.contains('active')){
            const donation=document.querySelector('[data-bs-target="#sub-tab-donations"]');
            if(donation)bootstrap.Tab.getOrCreateInstance(donation).show();
        }
    }
}
const memberAdminEnabled = isAdminMemberRuntimeModuleEnabled('member_admin') && hasAdminMemberScopePermission('member_admin') && ADMIN_MEMBER_PAGE_SCOPE !== 'site_admin' && ADMIN_MEMBER_PAGE_SCOPE !== 'documents_admin';
const dividendEnabled = canUseAdminMemberDividends();
const documentsAdminEnabled = isAdminMemberRuntimeModuleEnabled('documents') && hasAdminMemberScopePermission('documents_admin');
const siteAdminEnabled = isAdminMemberRuntimeModuleEnabled('site_admin') && hasAdminMemberScopePermission('site_admin') && ADMIN_MEMBER_PAGE_SCOPE !== 'member_admin' && ADMIN_MEMBER_PAGE_SCOPE !== 'documents_admin';
const dashboardEnabled = ADMIN_MEMBER_PAGE_SCOPE !== 'site_admin' && ADMIN_MEMBER_PAGE_SCOPE !== 'documents_admin';
[
['nav-dashboard', dashboardEnabled],
['memberAdminCategory', memberAdminEnabled],
['nav-members', memberAdminEnabled],
['nav-badges', memberAdminEnabled && !isBadgeManagementMobile() && hasAdminMemberBadgePermission()],
['capital-import-button', memberAdminEnabled],
['member-workbook-button', memberAdminEnabled],
['member-excel-upload-button', memberAdminEnabled],
['nav-funds-manage', memberAdminEnabled && !isSiteMemberProfile],
['nav-applications', memberAdminEnabled],
['nav-capital-returns', memberAdminEnabled],
['nav-deposit', memberAdminEnabled],
['nav-notifications', memberAdminEnabled],
['siteOpsCategory', (siteAdminEnabled && hasAdminSiteReadAccess('notices')) || (documentsAdminEnabled && ADMIN_MEMBER_PAGE_SCOPE === 'documents_admin')],
['nav-notices', siteAdminEnabled && hasAdminSiteReadAccess('notices')],
['siteAdminCategory', siteAdminEnabled],
['nav-site', siteAdminEnabled]
].forEach(([id, enabled]) => {
const el = document.getElementById(id);
if (!el) return;
el.classList.toggle('hidden', !enabled);
});
syncMemberRelatedWork();
syncReferralMenuAvailability();
capitalImportController?.syncContext();
window.memberWorkbookController?.syncContext();
memberExcelEntryController?.syncContext();
memberBankImportController?.syncContext();
[
['site-external-news-nav-item', !isSiteMemberProfile],
['site-legal-nav-item', siteAdminEnabled],
['partnerInnerTabs', !isSiteMemberProfile],
['sub-external-news', !isSiteMemberProfile],
['tab-badges', memberAdminEnabled && !isBadgeManagementMobile() && hasAdminMemberBadgePermission()],
['sub-legal', siteAdminEnabled],
['partner-request-log-pane', !isSiteMemberProfile]
].forEach(([id, enabled]) => {
const el = document.getElementById(id);
if (el) el.classList.toggle('hidden', !enabled);
});

const fundsNav = document.getElementById('nav-funds-manage');
const fundsLabel = dividendEnabled ? '자금·배당 관리' : '운영자금 관리';
if (fundsNav) {
  fundsNav.innerHTML = '<i class="bi bi-piggy-bank-fill"></i> '+fundsLabel;
}
const fundsTitle = document.getElementById('funds-manage-title');
if (fundsTitle) fundsTitle.textContent = fundsLabel;
document.getElementById('member-funds-work-tabs')?.setAttribute('aria-label',fundsLabel);
const dividendGroup=document.getElementById('member-funds-dividend-group');
if(dividendGroup)dividendGroup.hidden=!dividendEnabled;
['funds-usage-ledger-tab', 'funds-dividend-batches-tab', 'funds-dividend-exports-tab'].forEach((id) => {
  const el = document.getElementById(id);
  const item = el?.closest('.nav-item');
  if (item) item.classList.toggle('hidden', !dividendEnabled);
});
['sub-tab-dividends', 'sub-tab-dividend-batches', 'sub-tab-dividend-exports'].forEach((id) => {
  const el = document.getElementById(id);
  if (el) { el.classList.toggle('hidden', !dividendEnabled); if(!dividendEnabled)el.classList.remove('active','show'); }
});
if(!dividendEnabled){
  cancelDividendSetupReads();
  cancelWithdrawalDeemedDividendRead();
  window.DividendWorkflow?.invalidate(true);
  document.querySelectorAll('#tab-funds-manage [data-bs-target^="#sub-tab-dividend"]').forEach(n=>{n.classList.remove('active');n.setAttribute('aria-selected','false');});
  const fallback=document.querySelector('[data-bs-target="#sub-tab-donations"]');
  if(!document.querySelector('#tab-funds-manage .tab-pane.active')){fallback?.classList.add('active');fallback?.setAttribute('aria-selected','true');document.getElementById('sub-tab-donations')?.classList.add('active','show');}
}

const detailFundsTab = document.getElementById('member-detail-funds-tab');
if (detailFundsTab) detailFundsTab.textContent = !dividendEnabled ? '💰 출자금' : '💰 출자/배당/자금';
const detailBankHeading = document.getElementById('member-detail-bank-heading');
if (detailBankHeading) detailBankHeading.textContent = '🏦 조합원 계좌 정보';
const faqFinanceCategory = document.getElementById('faq-finance-category');
if (faqFinanceCategory) faqFinanceCategory.textContent = !dividendEnabled ? '출자/자금' : '출자/배당';
[
  'member-detail-donation-card',
  'member-detail-point-card',
  'member-detail-dividend-card',
  'member-detail-donation-certificate-button',
  'member-detail-family-tab-item',
  'member-detail-participation-tab-item',
  'md-tab-family',
  'md-tab-participation',
  'member-detail-account-manager-panel',
  'member-detail-sns-status-column'
].forEach((id) => {
  const el = document.getElementById(id);
  if (el) el.classList.toggle('hidden', isSiteMemberProfile || id==='member-detail-dividend-card' && !dividendEnabled);
});
const detailBadgesGroup = document.getElementById('member-detail-badges-group');
if (detailBadgesGroup) detailBadgesGroup.classList.toggle('hidden', !canManageAdminMemberIndividualBadges());
const preferredNameInput = document.getElementById('md-preferred-name');
if (preferredNameInput) preferredNameInput.placeholder = '';
const preferredNamePosition = document.getElementById('md-preferred-name-position');
if (preferredNamePosition) {
  const beforeOption = preferredNamePosition.querySelector('option[value="before"]');
  const afterOption = preferredNamePosition.querySelector('option[value="after"]');
  if (beforeOption) beforeOption.textContent = '이름 앞';
  if (afterOption) afterOption.textContent = '이름 뒤';
}
const capitalCertificateButton = document.getElementById('member-detail-capital-certificate-button');
if (capitalCertificateButton) capitalCertificateButton.textContent = isSiteMemberProfile ? '🖨️ 출자증서' : '🖨️ 출자증명서';

const capitalChartColumn = document.getElementById('dashboard-capital-chart-column');
if (capitalChartColumn) {
  capitalChartColumn.classList.toggle('col-lg-6', !isSiteMemberProfile);
  capitalChartColumn.classList.toggle('col-12', isSiteMemberProfile);
}
['dashboard-yongin-composition-column', 'dashboard-gyeonggi-composition-column'].forEach((id) => {
  const el = document.getElementById(id);
  if (el) el.classList.toggle('hidden', isSiteMemberProfile);
});
const demographicAgeHelp = document.getElementById('member-demographic-age-status');
if (demographicAgeHelp) demographicAgeHelp.classList.remove('hidden');
if (isSiteMemberProfile) {
const activeSitePane = document.querySelector('#tab-site .tab-content > .tab-pane.show.active');
if (activeSitePane && activeSitePane.id === 'sub-external-news') {
selectAdminMemberSiteSubTab('sub-sections');
}
}
applyAdminMemberSiteScopeUi();
}

function getInitialAdminMemberTab() {
  try {
    const params = new URLSearchParams(window.location.search || '');
    const requested = String(params.get('tab') || '').trim();
    if (requested && canAccessAdminMemberTab(requested)) return requested;
  } catch (_) {}
  if (ADMIN_MEMBER_PAGE_SCOPE === 'member_admin') {
    if (matchMedia('(max-width: 991.98px)').matches && canAccessAdminMemberTab('members')) return 'members';
    return 'dashboard';
  }
  if (ADMIN_MEMBER_PAGE_SCOPE === 'site_admin') return 'site';
  if (ADMIN_MEMBER_PAGE_SCOPE === 'documents_admin') return 'site';
  return 'dashboard';
}

async function openAdminMemberActivityDeepLink() {
try {
const params = new URLSearchParams(window.location.search || '');
if (params.get('sub') !== 'activities' || getInitialAdminMemberTab() !== 'site' || ADMIN_MEMBER_PAGE_SCOPE==='documents_admin') return;
const runtime=g_adminMemberRuntime;
if (!(await ensureAdminMemberSiteReady()) || runtime!==g_adminMemberRuntime || !canAccessAdminMemberTab('site')) return;
selectAdminMemberSiteSubTab('sub-activities');
CoopHomeVisualEditor.select('activities', false);
window.ErpSiteAdminGroups?.mount()?.sync();
const activityId=params.get('activityId')?.trim(),meetingId=params.get('fromMeeting')?.trim();
const sourceEventId = String(params.get('activity_event') || '').trim();
if(!activityId&&!meetingId&&!sourceEventId)return await fetchActivities();
await window.AdminMemberSite.openLinkedActivity({activityId,meetingId,sourceEventId});
} catch (error) {
CoopSafeLog.error("[openAdminMemberActivityDeepLink] failed:", error);
myAlert('우리 소식 작성 화면을 열지 못했습니다: ' + (error?.message || error), 'error');
}
} // End of openAdminMemberActivityDeepLink

async function openAdminMemberSiteSubDeepLink() {
try {
const params = new URLSearchParams(window.location.search || '');
if (getInitialAdminMemberTab() !== 'site' || ADMIN_MEMBER_PAGE_SCOPE === 'documents_admin') return;
const requestedSub = String(params.get('sub') || '').trim().replace(/^sub-/,'');
if (requestedSub === 'legal' && hasAdminMemberScopePermission('site_admin') && isAdminMemberRuntimeModuleEnabled('site_admin')) {
if (!(await ensureAdminMemberSiteReady())) return;
selectAdminMemberSiteSubTab('sub-legal');
CoopHomeVisualEditor.select('legal', false);
await openAdminMemberLegalPane(params.get('document'));
}
if (requestedSub === 'plants') {
if (!(await ensureAdminMemberSiteReady())) return;
selectAdminMemberSiteSubTab('sub-plants');
CoopHomeVisualEditor.select('progress', false);
window.ErpSiteAdminGroups?.mount()?.sync();
await openAdminMemberPlantPane();
}
if (['sections','home-settings','about','certifications','generation','external-news','docs','history','partners','faqs'].includes(requestedSub)) {
if (!(await ensureAdminMemberSiteReady())) return;
window.ErpSiteAdminGroups?.mount()?.select(requestedSub);
}
} catch (error) {
CoopSafeLog.error("[openAdminMemberSiteSubDeepLink] failed:", error);
}
} // End of openAdminMemberSiteSubDeepLink


// 숫자 애니메이션 효과 함수
function animateNumber(id, target, isMoney = false) {
const el = document.getElementById(id);
if(!el) return;

const start = 0;
const duration = 1000; // 1초 동안 실행
const startTime = performance.now();

function update(currentTime) {
const elapsed = currentTime - startTime;
const progress = Math.min(elapsed / duration, 1);
const value = Math.floor(progress * (target - start) + start);

el.innerText = isMoney
? value.toLocaleString() + '원'
: value.toLocaleString() + (id.includes('capital') ? '' : (id.includes('consult')?'건':'명'));

if (progress < 1) requestAnimationFrame(update);
else el.innerText = isMoney
? target.toLocaleString() + '원'
: target.toLocaleString() + (id.includes('capital') ? '' : (id.includes('consult')?'건':'명'));
}
requestAnimationFrame(update);
}


// ================================================================
// [기능 1] 조합원 목록 조회 (검색/필터/정렬 완비)
// ================================================================



// 테이블 렌더링 함수
// [수정 1] 탭 전환 함수 (딜레이 없이 즉시 전환)
// [수정] 탭 전환 함수 (모든 탭 ID 매칭 보장)
// 기존 switchTab 함수를 찾아서 이 부분만 바꾸거나 함수 전체를 교체하세요.

// [수정] 탭 전환 함수 (전체 코드)
let memberNoticeIntent=0;
async function memberFeatureForPane(feature,tab,run) {
    const owner=memberDetailOwner(),pane=document.getElementById('tab-'+tab);
    const current=()=>owner&&memberDetailOwner()===owner&&pane?.classList.contains('active')
        &&canAccessAdminMemberTab(tab)&&!window.frameElement?.hidden;
    if(!current())return;
    try {
        await window.AdminMemberAssets.ensureFeature(feature);
        if(current())return await run();
    } catch (_) {
        if(current())myAlert('화면 도구를 불러오지 못했습니다. 다시 열어 주세요.','warning');
    }
}

async function openMemberNotificationSurface(settings=false) {
    return memberFeatureForPane('notifications','notifications',()=>{
        const tool=window.MemberNotificationAdmin;
        tool.configure(_supabase,g_adminMemberRuntime,adminCertificateAuthId);
        return settings?tool.select('settings'):tool.open();
    });
}

async function openMemberCapitalSettingsLazy() {
    const owner=memberDetailOwner();
    try {
        await window.AdminMemberAssets.ensureFeature('capital');
        if(!owner||memberDetailOwner()!==owner||window.frameElement?.hidden)return;
        const ctx=()=>({coop_id:g_adminMemberRuntime?.coop_id,actor:adminCertificateAuthId});
        window.MemberAdmissionPolicy?.bind({client:_supabase,context:ctx,current:()=>owner===memberDetailOwner()});
        return window.openMemberCapitalSettings();
    } catch (_) { if(owner===memberDetailOwner())myAlert('출자 기준을 불러오지 못했습니다. 다시 열어 주세요.','warning'); }
}

async function startMemberExportPinLazy() {
    const owner=memberDetailOwner(),button=document.activeElement;
    try {
        await window.AdminMemberAssets.ensureFeature('pin');
        if(!owner||memberDetailOwner()!==owner||window.frameElement?.hidden||(!button?.isConnected))return;
        window.MemberExportPinUI.init({client:_supabase,alert:myAlert});return window.MemberExportPinUI.start();
    } catch (_) { if(owner===memberDetailOwner())myAlert('PIN 설정을 불러오지 못했습니다. 다시 눌러 주세요.','warning'); }
}

let legacyReferralBound=false,legacyReferralAssetRead=null;
async function prepareLegacyMemberReferral() {
    if(legacyReferralBound||g_adminMemberRuntime?.platform_features?.legacy_referral_admin!==true)return;
    await window.AdminMemberAssets.ensureFeature('referral');
    if(legacyReferralBound)return;
    window.CoopHcrecReferralAdmin.bind({client:_supabase,
        context:()=>({legacyEnabled:g_adminMemberRuntime?.platform_features?.legacy_referral_admin===true,
            owner:adminCertificateAuthId?JSON.stringify([adminCertificateAuthId,g_adminMemberRuntime?.coop_id]):'',
            allowed:g_adminMemberRuntime?.is_active===true&&!isAdminMemberSiteProfile()&&canAccessAdminMemberTab('members')
              &&document.getElementById('tab-members')?.classList.contains('active')}),
        canOpenLedger:()=>canUseAdminMemberDividends(),
        openLedger(){switchTab('funds-manage',{initialFundsTab:'funds-usage-ledger-tab'});}
    });
    legacyReferralBound=true;
}
function refreshLegacyMemberReferral(roster){
    const status=document.getElementById('memberReferralLoadError');
    const button=status?.querySelector('button');
    const current=()=>isCurrentMemberRosterRead(roster)&&g_adminMemberRuntime?.platform_features?.legacy_referral_admin===true;
    if(status){status.hidden=true;if(button){button.onclick=null;button.disabled=false;}}
    if(!current()||legacyReferralBound)return;
    if(!legacyReferralAssetRead)legacyReferralAssetRead=Promise.resolve().then(prepareLegacyMemberReferral)
        .finally(()=>{legacyReferralAssetRead=null;});
    void legacyReferralAssetRead.catch(()=>{
        if(!current()||!status||!button)return;
        status.hidden=false;button.onclick=()=>{if(current())refreshLegacyMemberReferral(roster);};
    });
}

function switchTab(tabName, options = {}) {
    if (!canAccessAdminMemberTab(tabName)) {
        const message = tabName === 'notices' ? '미게시 공지를 열람할 권한이 없습니다.' : ADMIN_MEMBER_PAGE_SCOPE === 'documents_admin'
            ? '문서관리 모듈 사용이 중지되었습니다.'
            : (ADMIN_MEMBER_TABS.member_admin.includes(tabName)
                ? '조합원 관리 모듈 사용이 중지되었습니다.'
                : '홈페이지 관리 모듈 사용이 중지되었습니다.');
        myAlert(message, 'warning');
        return;
    }
    if(tabName==='referrals'&&pointsReferralHost.canUse()){
        pendingPointsView='referrals';
        switchTab('funds-manage',{...options,initialFundsTab:'hwaseong-points-tab'});
        return;
    }
    if(tabName==='referrals')restoreReferralWorkspaceHome();

    const resetRoster=tabName==='members'&&options.resetRosterFilters&&memberRosterFilterLabels().length>0;
    if ((tabName === 'members' || tabName === 'referrals') && document.getElementById('tab-' + tabName)?.classList.contains('active')) {
        if(resetRoster)resetMemberRosterFilters();
        return;
    }
    if (tabName!=='notices') ++memberNoticeIntent;
    cancelAdminSiteListReads(read => read.paneId === 'tab-notices' ? tabName !== 'notices' : tabName !== 'site');
    if (tabName!=='site') window.AdminMemberSite?.cancelPendingPhoto?.();
    if (tabName!=='site') adminSiteLegalLoad = null;
    if (tabName !== 'referrals') pauseHcrecReferralWorkspace();
    if (tabName !== 'funds-manage') {pendingPointsView='';leaveHwaseongActivityPoints();}
    if (tabName !== 'members') memberBankImportController?.pause();
    if (tabName !== 'badges') leaveBadgeWorkbench();

    if (!document.getElementById('tab-' + tabName)?.classList.contains('active')) {
        if (memberDetailEditState) ++memberDetailEditState.actionRevision;
        cancelMemberConsultRead();
        cancelMemberFamilyRead();
        cancelMemberExportPreparation();
        invalidateAdminCertificatePreparation();
        window.ContributionCertPreview?.clear();
    }
    if (!document.getElementById('tab-' + tabName)?.classList.contains('active')) invalidateMemberRosterRead();
    invalidateDonationListRead();
    invalidateUsageLedgerRead();
    if (tabName !== 'dashboard') invalidateMemberInformationList();
    if (tabName !== 'dashboard') window.MemberDemographics?.pauseOtherList(true);
    if (!document.getElementById('tab-' + tabName)?.classList.contains('active')) {
        invalidateMemberReturnSummaryRead();
        invalidateAdminDashboardRead();
    }
    if (tabName !== 'applications' && !document.getElementById('tab-' + tabName)?.classList.contains('active')) invalidateApplicationListRead();
    memberFundListResume = null;
    // 1. 모든 탭 숨김 처리
    const panes = document.querySelectorAll('.main-content > .tab-pane');
    panes.forEach(el => {
        el.classList.remove('show', 'active');
        el.style.display = 'none';
    });

    // 2. 선택한 탭 보임 처리
    const target = document.getElementById('tab-' + tabName);
    if (target) {
        target.style.display = 'block';
        target.classList.add('show', 'active');
    }
    if (tabName !== 'site') {
        const siteStatus = document.getElementById('admin-site-code-status');
        if (siteStatus) siteStatus.hidden = true;
    }

    // 3. 사이드바 네비게이션 활성화 표시
    document.querySelectorAll('.sidebar-menu .nav-link').forEach(el => el.classList.remove('active'));

    const navBtn = (ADMIN_MEMBER_PAGE_SCOPE === 'documents_admin' && tabName === 'site')
        ? document.getElementById('nav-documents-admin')
        : document.getElementById('nav-' + tabName);
    if (navBtn) navBtn.classList.add('active');

    // 4. 탭별 데이터 로드 로직 (분기 처리)
    if (tabName === 'dashboard') {
        loadDashboard();
        if (!document.getElementById('member-information-list-panel')?.hidden) void loadMemberInformationList(true);
    }
    else if (tabName === 'members') {
        if (resetRoster) resetMemberRosterFilters();
        else if (!options.preserveMemberList) {
            if (!options.manualMemberList && ADMIN_MEMBER_PAGE_SCOPE === 'member_admin' && matchMedia('(max-width: 991.98px)').matches) void fetchMembers();
            else renderEmptyState();
        }
    }
    else if (tabName === 'referrals') {
        void openHcrecReferralWorkspace();
    }
    else if (tabName === 'notifications') {
        const settings=new URLSearchParams(location.search).get('sub')==='settings';
        void openMemberNotificationSurface(settings);
    }
    else if (tabName === 'notices') {
        fetchNotices();
    }
    else if (tabName === 'badges') {
        void fetchBadges();
    }
    else if (tabName === 'site') {
        applyAdminMemberSiteScopeUi();
        if (ADMIN_MEMBER_PAGE_SCOPE === 'documents_admin') {
            resumeAdminRulesRead();
        } else {
            void openAdminMemberSiteEditor();
        }
    }
    else if (tabName === 'funds-manage') {
        // 자금 관리 탭: 날짜 기본값 세팅
        const startEl = document.getElementById('don-date-start');
        const endEl = document.getElementById('don-date-end');

        if (startEl && !startEl.value) {
            const today = new Date();
            const yyyy = today.getFullYear();
            const mm = String(today.getMonth() + 1).padStart(2, '0');
            const dd = String(today.getDate()).padStart(2, '0');

            startEl.value = `${yyyy}-01-01`; // 1월 1일
            endEl.value = `${yyyy}-${mm}-${dd}`; // 오늘

        }
        openMemberFundsTab(options.initialFundsTab);
    }
    // ★ [신규 추가됨] 업무 신청 관리 탭 연결
    else if (tabName === 'applications') {
        const returnView=options.applicationView==='returns';
        applyApplicationFilters({
            type:options.initialType??(g_app_view==='returns'&&!returnView?'extra':g_app_type_filter),
            status:options.initialStatus??g_app_filter,
            view:returnView?'returns':'applications'
        });
        void requestApplicationListRefresh(memberFundRefreshSequence);
    }
}
    // 'deposit'(입금매칭), 'site'(홈페이지관리) 등은 별도 초기 로드 함수 없이 UI만 전환됨

// [보조] 최근 N개월 라벨 생성 (YYYY-MM)

// [보조] 월별 출자금 유입 합계 (입금 건만)

// [보조] 업무 신청(대기) 건수 즉시 조회

function toSafeReturnSummaryNumber(value) {
    const number = Number(value || 0);
    return Number.isFinite(number) && number > 0 ? Math.trunc(number) : 0;
}

function clearMemberPendingSummary() {
    setText('dash-app-pending','—');
    document.getElementById('sidebar-app-badge')?.classList.add('hidden');
}
function clearMemberReturnSummary() {
    setText('dash-return-summary','—');
    for (const id of ['dash-return-breakdown','dash-return-stages','sidebar-return-amount']) setText(id,'');
    document.getElementById('sidebar-return-badge')?.classList.add('hidden');
}
function updateMemberReturnSummary(summary) {
    if ([summary?.person_count,summary?.expected_amount].some(n=>n==null||n===''||!Number.isFinite(Number(n)))) {
        markMemberReturnSummaryUnavailable();
        return;
    }
    const source = summary && typeof summary === 'object' ? summary : {};
    const personCount = toSafeReturnSummaryNumber(source.person_count);
    const expectedAmount = toSafeReturnSummaryNumber(source.expected_amount);
    const reductionPeople = toSafeReturnSummaryNumber(source.reduction_person_count);
    const reductionAmount = toSafeReturnSummaryNumber(source.reduction_expected_amount);
    const withdrawalPeople = toSafeReturnSummaryNumber(source.withdrawal_person_count);
    const withdrawalAmount = toSafeReturnSummaryNumber(source.withdrawal_expected_amount);
    const newRequests = toSafeReturnSummaryNumber(source.new_request_count);
    const meetingPending = toSafeReturnSummaryNumber(source.meeting_pending_count);
    const paymentPending = toSafeReturnSummaryNumber(source.payment_pending_count);

    setText('dash-return-summary', `${personCount.toLocaleString('ko-KR')}명 · ${expectedAmount.toLocaleString('ko-KR')}원`);
    setText(
        'dash-return-breakdown',
        `감자 ${reductionPeople.toLocaleString('ko-KR')}명 · ${reductionAmount.toLocaleString('ko-KR')}원 / 탈퇴 ${withdrawalPeople.toLocaleString('ko-KR')}명 · ${withdrawalAmount.toLocaleString('ko-KR')}원`
    );
    setText(
        'dash-return-stages',
        `신규 확인 ${newRequests.toLocaleString('ko-KR')}건 · 총회 대기 ${meetingPending.toLocaleString('ko-KR')}건 · 지급 대기 ${paymentPending.toLocaleString('ko-KR')}건`
    );

    const sidebarBadge = document.getElementById('sidebar-return-badge');
    if (sidebarBadge) {
        sidebarBadge.textContent = `${personCount.toLocaleString('ko-KR')}명`;
        sidebarBadge.classList.toggle('hidden', personCount <= 0);
    }
    setText(
        'sidebar-return-amount',
        personCount > 0 ? `예상 ${expectedAmount.toLocaleString('ko-KR')}원` : '처리 중 반환 없음'
    );
}

function markMemberReturnSummaryUnavailable() {
    setText('dash-return-summary', '확인 필요');
    setText('dash-return-breakdown', '감자·탈퇴 반환 현황을 불러오지 못했습니다.');
    setText('dash-return-stages', '감자·탈퇴 관리에서 다시 확인해주세요.');
    setText('sidebar-return-amount', '현황 확인 필요');
    const sidebarBadge = document.getElementById('sidebar-return-badge');
    if (sidebarBadge) sidebarBadge.classList.add('hidden');
}

function fetchMemberReturnSummary() {
    const owner = memberDetailOwner();
    if (!owner || !canAccessAdminMemberTab('applications')
        || document.getElementById('main-system')?.classList.contains('hidden')) return Promise.resolve(null);
    if (window.frameElement?.hidden) {
        memberReturnSummaryResume = {owner,revision:memberReturnSummaryRevision};
        return Promise.resolve(null);
    }
    if (memberReturnSummaryRequest?.pending && isCurrentMemberReturnSummaryRead(memberReturnSummaryRequest)) return memberReturnSummaryRequest.promise;
    const request = {owner,revision:++memberReturnSummaryRevision,controller:new AbortController(),pending:true,promise:null};
    memberReturnSummaryRequest = request;
    clearMemberReturnSummary();
    request.promise = (async () => {
        try {
            const { data, error } = await runAdminMemberRead(() => _supabase.rpc('admin_get_member_return_summary'),request.controller.signal);
            if (!isCurrentMemberReturnSummaryRead(request)) return null;
            if (error) throw error;
            if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('INVALID_MEMBER_RETURN_SUMMARY');
            updateMemberReturnSummary(data);
            return data;
        } catch (error) {
            if (!isCurrentMemberReturnSummaryRead(request)) return null;
            CoopSafeLog.error("감자·탈퇴 반환 현황 조회 실패:", error);
            markMemberReturnSummaryUnavailable();
            return null;
        } finally {
            request.pending = false;
        }
    })();
    return request.promise;
}















// [수정] 대시보드 데이터 로드 (통계 차트 연동)
/* ADMIN_DASHBOARD_LAZY_START */
async function loadDashboard() {
    const owner = memberDetailOwner();
    if (!owner || !canAccessAdminMemberTab('dashboard') || !isAdminMemberRuntimeModuleEnabled('member_admin')
        || document.getElementById('main-system')?.classList.contains('hidden')) return;
    if (window.frameElement?.hidden) {
        adminDashboardResume = {owner,revision:adminDashboardRevision};
        return;
    }
    if (adminDashboardRequest?.pending && isCurrentAdminDashboardRead(adminDashboardRequest)) return adminDashboardRequest.promise;
    invalidateMemberReturnSummaryRead();
    clearMemberReturnSummary();
    clearMemberPendingSummary();
    setText('dashboard-information-breakdown','');
    setText('dashboard-gender-summary','—');
    const request = {owner,runtime:g_adminMemberRuntime,identity:adminCertificateAuthId,revision:++adminDashboardRevision,
        applicationRevision:applicationListRevision,returnRevision:memberReturnSummaryRevision,controller:new AbortController(),pending:true,promise:null};
    adminDashboardRequest = request;
    setAdminListStatus('admin-dashboard-read-status','loading','조합원 현황을 불러오는 중입니다…');
    document.getElementById('admin-dashboard-read-retry')?.setAttribute('hidden','');
    for(const id of ['dashboard-total-count','dashboard-pending-count','dashboard-new-signups','dash-capital','dash-app-pending','dashboard-information-count'])setText(id,'—');
    for(const key of ['capital','exit','location','locationGyeonggi','age']){
        g_charts[key]?.destroy();
        delete g_charts[key];
    }
    request.promise = (async () => { try {
        const presentation=window.AdminMemberAssets.ensureDashboardPresentation();
        presentation.catch(()=>{}); // Numeric cards are independent of the chart download.
        const [dashboard,{data,error}]=await Promise.all([
            window.AdminMemberAssets.ensureDashboard(),
            runAdminMemberRead(()=>_supabase.rpc('erp_get_member_dashboard_snapshot'),request.controller.signal)
        ]);
        if (!isCurrentAdminDashboardRead(request)) return;
        if(error)throw error;
        return await dashboard.load({
            snapshot:data,ensurePresentation:()=>presentation,
            isCurrent: () => isCurrentAdminDashboardRead(request),
            isPendingCountCurrent: () => isCurrentAdminDashboardRead(request) && request.applicationRevision === applicationListRevision,
            isReturnCurrent:()=>isCurrentAdminDashboardRead(request)&&request.returnRevision===memberReturnSummaryRevision
        });
    } catch (_) {
        if (!isCurrentAdminDashboardRead(request)) return;
        setAdminListStatus('admin-dashboard-read-status','error','대시보드를 불러오지 못했습니다.');
        document.getElementById('admin-dashboard-read-retry')?.removeAttribute('hidden');
    } finally { request.pending = false; } })();
    return request.promise;
}
/* ADMIN_DASHBOARD_LAZY_END */

function refreshMemberDashboardAfterSave() {
    // A successful write invalidates pre-write reads, but hidden statistics wait
    // for their normal tab entry. Reuse the guarded lazy loader, not its private functions.
    invalidateAdminDashboardRead();
    if (window.MemberDemographics?.deferDashboardRefresh?.(refreshMemberDashboardAfterSave)) return Promise.resolve();
    if (document.getElementById('tab-dashboard')?.classList.contains('active')) return loadDashboard();
    return Promise.resolve();
}

// [보조] 차트 렌더링 헬퍼 함수


// [보조] 텍스트 세팅 헬퍼
function setText(id, val) { const el = document.getElementById(id); if(el) el.innerText = val; }


function renderMemberPagination() {
    const wrap = document.getElementById('memberListPagination');
    const meta = document.getElementById('memberListMeta');
    const current = document.getElementById('memberPageCurrent');
    const prev = document.getElementById('memberPagePrev');
    const next = document.getElementById('memberPageNext');
    if (!wrap || !meta || !current || !prev || !next) return;

    if (!(g_member_total_count > 0)) {
        wrap.style.setProperty('display', 'none', 'important');
        return;
    }

    const totalPages = Math.max(1, Math.ceil(g_member_total_count / g_member_page_size));
    const start = (g_member_page * g_member_page_size) + 1;
    const end = Math.min(g_member_total_count, start + g_members.length - 1);
    wrap.style.removeProperty('display');
    meta.textContent = `전체 ${g_member_total_count.toLocaleString()}명 중 ${start.toLocaleString()}-${end.toLocaleString()}명`;
    current.textContent = `${g_member_page + 1} / ${totalPages}`;
    prev.disabled = g_member_page <= 0;
    next.disabled = g_member_page >= totalPages - 1;
} // End of renderMemberPagination

function resetMemberPageAndFetch() {
    g_member_page = 0;
    fetchMembers();
} // End of resetMemberPageAndFetch

function memberRosterFilterLabels() {
    const status=document.getElementById('filter-status'), type=document.getElementById('filter-type');
    return [
        status?.value && status.value!=='all' ? status.selectedOptions[0]?.textContent.trim() : '',
        type?.value && type.value!=='all' ? type.selectedOptions[0]?.textContent.trim() : '',
        document.getElementById('search-keyword')?.value.trim() ? '검색어' : ''
    ].filter(Boolean);
}
function syncMemberRosterFilterSummary() {
    const box=document.getElementById('member-roster-filter-summary'), label=document.getElementById('member-roster-filter-label');
    if(!box||!label)return;
    const labels=memberRosterFilterLabels();
    box.hidden=!labels.length;
    label.textContent=labels.length ? '현재 필터: '+labels.join(' · ') : '';
}
function resetMemberRosterFilters() {
    if(!canAccessAdminMemberTab('members')||!document.getElementById('tab-members')?.classList.contains('active'))return;
    for(const [id,value] of [['filter-status','all'],['filter-type','all'],['search-keyword','']]){
        const node=document.getElementById(id);
        if(node)node.value=value;
    }
    resetMemberPageAndFetch();
}
document.getElementById('search-keyword')?.addEventListener('input',syncMemberRosterFilterSummary);

function changeMemberPage(direction) {
    const totalPages = Math.max(1, Math.ceil(g_member_total_count / g_member_page_size));
    const nextPage = Math.min(Math.max(g_member_page + Number(direction || 0), 0), totalPages - 1);
    if (nextPage === g_member_page) return;
    g_member_page = nextPage;
    fetchMembers();
} // End of changeMemberPage

function changeMemberPageSize(value) {
    const nextSize = [25, 50, 100].includes(Number(value)) ? Number(value) : 25;
    g_member_page_size = nextSize;
    g_member_page = 0;
    fetchMembers();
} // End of changeMemberPageSize

// [수정] 조합원 검색/목록 로드: 서버 페이지네이션 + 전체 결과 기준 정렬
// The optional import tool owns only its File/preview state; no member editor is reset.
let capitalImportController = null;
let capitalImportOpening = false;
window.memberWorkbookController = null;
let memberWorkbookOpening = false;
let memberExcelEntryController = null, memberExcelEntryOpening = false;
let memberBankImportController = null, memberBankImportOpening = false;
function memberExcelDraftKinds() {
    if (!capitalImportContext().allowed) return [];
    capitalImportController?.syncContext();
    window.memberWorkbookController?.syncContext();
    const kinds=[];
    memberBankImportController?.syncContext();
    if(memberBankImportController?.hasDraft())kinds.push('bank');
    if (hasMemberImportDraft()) kinds.push('members');
    if (document.getElementById('capitalImportFile')?.files?.length) kinds.push('capital');
    if (window.memberWorkbookController?.hasDraft()) kinds.push('workbook');
    return kinds;
}
async function openMemberExcelUpload() {
    const before=capitalImportContext();if(!before.allowed||memberExcelEntryOpening)return;
    memberExcelEntryOpening=true;
    try {
        const feature=await window.AdminMemberAssets.ensureMemberExcelEntry();
        if(!capitalImportContext().allowed||before.owner!==capitalImportContext().owner||window.frameElement?.hidden)return;
        if(!memberExcelEntryController)memberExcelEntryController=feature.create({
            getContext:capitalImportContext,ensureSpreadsheet:()=>window.AdminMemberAssets.ensureSpreadsheet(),getDrafts:memberExcelDraftKinds,
            openReview:async(kind,transfer,current)=>{
                const ids={members:'member-import-file',capital:'capitalImportFile',workbook:'memberWorkbookFile',bank:'memberBankImportFile'};
                const existing=document.getElementById(ids[kind]);
                if(!current()||!capitalImportContext().allowed||(transfer&&existing?.files?.length&&existing.disabled))return false;
                document.getElementById('member-excel-upload-button')?.focus({preventScroll:true});
                if(kind==='members')openMemberImportModal();
                else if(kind==='capital')await openCapitalImportModal();
                else if(kind==='workbook'){if(!await openMemberWorkbookModal({replacementFile:transfer?.files?.[0],isCurrent:current}))return false;}
                else if(kind==='bank'){if(!await openMemberBankImportModal({replacementFile:transfer?.files?.[0],isCurrent:current}))return false;}
                else return false;
                const input=document.getElementById(ids[kind]);
                const modal=input?.closest('.modal');
                if(modal&&!modal.classList.contains('show'))await new Promise(resolve=>{
                    const done=()=>{clearTimeout(timer);modal.removeEventListener('shown.bs.modal',done);resolve();};
                    const timer=setTimeout(done,3000);modal.addEventListener('shown.bs.modal',done,{once:true});
                });
                if(!current()||!capitalImportContext().allowed||!input?.closest('.modal.show'))return false;
                if(transfer){if(input.disabled)return false;input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));}
                return true;
            },
            downloadTemplate:current=>downloadAdminMemberTemplate(false,current)
        });
        memberExcelEntryController.open();
    } catch (_) {
        if(before.owner===capitalImportContext().owner&&capitalImportContext().allowed&&!window.frameElement?.hidden)
            myAlert('엑셀 업로드 도구를 불러오지 못했어요. 다시 열어 주세요.','error');
    } finally {memberExcelEntryOpening=false;}
}
async function openMemberBankImportModal({replacementFile=null,isCurrent=()=>true}={}) {
    const before=capitalImportContext();if(!before.allowed||memberBankImportOpening||!isCurrent())return false;
    memberBankImportOpening=true;
    try {
        const feature=await window.AdminMemberAssets.ensureMemberBankImport();
        if(!isCurrent()||!capitalImportContext().allowed||before.owner!==capitalImportContext().owner||window.frameElement?.hidden)return false;
        if(!memberBankImportController)memberBankImportController=feature.create({client:_supabase,getContext:()=>({...capitalImportContext(),actorId:String(adminCertificateAuthId||'')}),ensureSpreadsheet:()=>window.AdminMemberAssets.ensureSpreadsheet(),refresh:async()=>{const ok=await fetchMembers();await refreshMemberDashboardAfterSave();return ok===true;}});
        return memberBankImportController.open({replacementFile});
    }catch(_){if(isCurrent()&&before.owner===capitalImportContext().owner&&capitalImportContext().allowed&&!window.frameElement?.hidden)myAlert('계좌정보 엑셀 도구를 불러오지 못했어요. 파일을 유지한 채 다시 열어 주세요.','error');return false;}
    finally{memberBankImportOpening=false;}
}
async function openMemberWorkbookModal({replacementFile=null,isCurrent=()=>true}={}) {
    const before = capitalImportContext();
    if (!before.allowed || memberWorkbookOpening || !isCurrent()) return false;
    memberWorkbookOpening = true;
    try {
        const feature = await window.AdminMemberAssets.ensureMemberWorkbook();
        if (!capitalImportContext().allowed || before.owner !== capitalImportContext().owner || window.frameElement?.hidden || !isCurrent()) return false;
        if (!window.memberWorkbookController) window.memberWorkbookController = feature.create({
            client: _supabase, getContext: ()=>({...capitalImportContext(),actorId:String(adminCertificateAuthId||'')}),
            ensureBankImport:()=>window.AdminMemberAssets.ensureMemberBankImport(),
            normalizeMember: normalizeMemberImportRow, memberPayload: memberImportPayload,
            canUseReferrals: canManageHcrecReferralWorkspace,
            downloadTemplate: current=>downloadAdminMemberTemplate(false,current),
            ensureSpreadsheet: () => window.AdminMemberAssets.ensureSpreadsheet(),
            refresh: async () => { const updated = await fetchMembers(); await refreshMemberDashboardAfterSave(); return updated === true; }
        });
        return window.memberWorkbookController.open({replacementFile});
    } catch (_) {
        if (before.owner === capitalImportContext().owner && capitalImportContext().allowed && !window.frameElement?.hidden)
            myAlert('회원·출자금 엑셀 도구를 불러오지 못했습니다. 다시 열어 주세요.', 'error');
    } finally { memberWorkbookOpening = false; }
}
function capitalImportContext() {
    const actor = String(adminCertificateAuthId || '');
    const coopId = String(g_adminMemberRuntime?.coop_id || '');
    return {owner: actor && coopId ? JSON.stringify([actor,coopId]) : '', coopId,
        allowed: !!actor && !!coopId && g_adminMemberRuntime?.is_active !== false && canAccessAdminMemberTab('members')};
}
async function openCapitalImportModal() {
    const before = capitalImportContext();
    if (!before.allowed || capitalImportOpening) return;
    capitalImportOpening = true;
    try {
        const feature = await window.AdminMemberAssets.ensureCapitalImport();
        const current = capitalImportContext();
        if (!current.allowed || current.owner !== before.owner || window.frameElement?.hidden) return;
        if (!capitalImportController) capitalImportController = feature.create({
            client: _supabase, getContext: capitalImportContext,
            ensureSpreadsheet: () => window.AdminMemberAssets.ensureSpreadsheet(),
            refresh: async () => {
                const updated = await fetchMembers();
                await refreshMemberDashboardAfterSave();
                return updated === true;
            }
        });
        capitalImportController.open();
    } catch (_) {
        if (capitalImportContext().owner === before.owner && capitalImportContext().allowed && !window.frameElement?.hidden)
            myAlert('출자금 엑셀 도구를 불러오지 못했습니다. 다시 열어 주세요.', 'error');
    } finally { capitalImportOpening = false; }
}

async function fetchMembers(options = {}) {
    const actor = String(adminCertificateAuthId || '');
    const coop = String(g_adminMemberRuntime?.coop_id || '');
    const pane = document.querySelector('.main-content > .tab-pane.active')?.id;
    if (!actor || !coop || !pane || !canAccessAdminMemberTab('members')) return false;
    if (window.frameElement?.hidden) {
        if (pane === 'tab-members') memberRosterResume = { actor,coop,revision:g_member_fetch_revision };
        return false;
    }
    syncMemberRosterFilterSummary();
    // ✅ DOM 요소 단축 선택자
    const $ = (id) => document.getElementById(id);

    // 1. 검색 조건 수집
    const keyword =
        ($('search-keyword')?.value || $('memberSearchKeyword')?.value || '').trim();

    // 필터 값 수집 (없으면 기본값 처리)
    const statusEl = $('filter-status') || $('searchStatus');
    const typeEl = $('filter-type') || $('searchType');
    const sortEl = $('sort-order');

    const status = statusEl ? statusEl.value : 'all';
    const type = typeEl ? typeEl.value : 'all';
    const sort = sortEl ? sortEl.value : 'name'; // 정렬 기준 (기본 이름순)
    const page = g_member_page;
    const pageSize = g_member_page_size;
    const params = {
            p_keyword: keyword || null,
            p_status: status === 'all' ? null : status,
            p_member_type: type === 'all' ? null : type,
            p_sort: sort,
            p_page: page,
            p_page_size: pageSize
    };
    const queryKey = JSON.stringify(params);
    if (memberRosterRead?.pending && isCurrentMemberRosterRead(memberRosterRead) && memberRosterRead.queryKey === queryKey) return memberRosterRead.promise;
    invalidateMemberRosterRead(options.retry === true);
    const read = { actor, coop, pane, queryKey, revision: ++g_member_fetch_revision, controller: new AbortController(), pending: true, failed: false, retryable: false, message: '', timer: null, cancelWait: null, promise: null };
    memberRosterRead = read;
    clearMemberRosterRows();
    setMemberRosterReadBusy(true, '', options.retry === true);
    read.promise = (async () => {
    try {
        const deadline = new Promise((_, reject) => {
            read.cancelWait = () => reject(Object.assign(new Error('ROSTER_READ_CANCELLED'), { code: 'ROSTER_READ_CANCELLED' }));
            read.timer = setTimeout(() => {
                reject(Object.assign(new Error('ROSTER_READ_TIMEOUT'), { code: 'ROSTER_READ_TIMEOUT' }));
                read.controller.abort();
            }, 15000);
        });
        const request=window.ERPReadDeadline.initialRead(()=>_supabase.rpc('get_admin_member_page_v3',params),
            read.controller.signal,()=>isCurrentMemberRosterRead(read));
        const [{data,error,status}]=await Promise.race([
            Promise.all([request,window.AdminMemberAssets.ensureFeature('roster')]),deadline
        ]);
        if (!isCurrentMemberRosterRead(read)) return false;
        if (error) throw Object.assign(new Error(error.message || 'ROSTER_READ_FAILED'), { code: error.code, status: status || error.status });

        const list = data?.rows;
        const count = Number(data?.total_count);
        if (!Array.isArray(list) || data?.total_count == null || !Number.isFinite(count) || count < 0) {
            throw new Error('ROSTER_READ_INVALID');
        }
        g_member_total_count = count;
        if (g_member_page > 0 && list.length === 0 && g_member_total_count > 0) {
            g_member_page = Math.max(0, Math.ceil(g_member_total_count / g_member_page_size) - 1);
            return fetchMembers();
        }
        g_members = list.map(m => normalizeAdminMemberRow(m, m.total_capital || 0));
        refreshLegacyMemberReferral(read);

        // 3. 화면 렌더링
        if (!g_members.length) {
             void window.MemberAdmissionAdmin?.list({client:_supabase,rows:g_members,context:()=>({coop_id:read.coop,actor:read.actor}),current:()=>isCurrentMemberRosterRead(read),refresh:()=>fetchMembers()});
             if (!keyword && status === 'all' && type === 'all') {
                 renderNoMembersState();
             } else if (typeof renderMemberTable === 'function') {
                 renderMemberTable([]);
             }
             renderMemberPagination();
             return true;
        }

        renderMemberTable(g_members);
        renderMemberPagination();
        void window.MemberAdmissionAdmin?.list({client:_supabase,rows:g_members,context:()=>({coop_id:read.coop,actor:read.actor}),current:()=>isCurrentMemberRosterRead(read),refresh:()=>fetchMembers()});
        return true;
    } catch (err) {
        if (!isCurrentMemberRosterRead(read)) return false;
        const denied = [401, 403].includes(Number(err?.status)) || ['42501', 'PGRST301', 'PGRST302'].includes(String(err?.code || ''));
        const limited = Number(err?.status) === 429 || String(err?.code || '') === '429';
        read.failed = true;
        read.retryable = !denied && !limited;
        read.message = denied ? '현재 권한으로 명부를 조회할 수 없습니다. 로그인 상태와 권한을 확인해 주세요.'
            : limited ? '조회 요청이 많습니다. 잠시 후 다시 검색해 주세요.'
            : err?.code === 'ROSTER_READ_TIMEOUT' ? '명부 조회가 지연되고 있습니다. 다시 확인해 주세요.'
            : '명부를 불러오지 못했습니다. 다시 확인해 주세요.';
        CoopSafeLog.error('[erp/admin_member] roster read failed', { code: err?.code || 'ROSTER_READ_FAILED', status: Number(err?.status) || null });
        return false;
    } finally {
        clearTimeout(read.timer);
        read.cancelWait = null;
        read.pending = false;
        if (isCurrentMemberRosterRead(read)) {
            const retry = document.getElementById('member-list-read-retry');
            const focusSearch = !read.failed && document.activeElement === retry;
            setMemberRosterReadBusy(false, read.message, read.retryable);
            if (focusSearch) document.getElementById('member-search-button')?.focus({ preventScroll: true });
        }
    }
    })();
    return read.promise;
}


// [수정] 테이블 렌더링 (member_type 값 그대로 표시)
// [수정] 테이블 렌더링 (한글 상태값 완벽 대응)
// [수정] 테이블 렌더링 (주소 컬럼 제거 & 관리 버튼 추가 & 정렬 수정)
// [수정] 테이블 렌더링 (행 클릭 시 상세 이동 + 수정 버튼 제거)
function renderMemberTable(list) {
  const tbody = document.getElementById('memberListBody');
  if (!tbody) return;

  tbody.innerHTML = '';

  if (!Array.isArray(list) || list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted py-5">검색 결과가 없습니다.</td></tr>`;
    return;
  }

  const startIndex = g_member_page * g_member_page_size;
  const rowsHtml = list.map((m, idx) => {
    const type = m.member_type || m.type || '-';
    const name = m.name || '-';
    const memberId = m.member_id || '';
    const phone = m.phone || '-';
    const isGroup = String(type).includes('단체');
    const preferredName = String(m.preferred_name || '').trim();
    const preferredPositionLabel = m.preferred_name_position === 'after' ? '이름 뒤' : '이름 앞';
    const preferredNameHtml = !isGroup && preferredName
      ? `<div class="small text-muted mt-1"><span class="badge text-bg-light border me-1">별칭</span>${escapeHtml(preferredName)} · ${preferredPositionLabel}</div>`
      : '';
    const representativeName = m.representative_name || '미입력';
    const contactLabel = [m.contact_name, m.contact_position].filter(Boolean).join(' · ') || '미입력';
    const managerLabel = m.manager_name
      ? [m.manager_name, m.manager_member_id ? `(${m.manager_member_id})` : ''].filter(Boolean).join(' ')
      : '미연결';
    const groupContactHtml = isGroup
      ? `<div class="small text-start lh-sm">
           <div><span class="text-muted">대표</span> ${escapeHtml(representativeName)}</div>
           <div class="mt-1"><span class="text-muted">담당</span> ${escapeHtml(contactLabel)}</div>
           <div class="mt-1"><span class="text-muted">관리</span> ${escapeHtml(managerLabel)}</div>
         </div>`
      : '<span class="text-muted">-</span>';

    // 날짜 포맷팅
    const joinRaw = m.join_date || '';
    const joinDate = joinRaw ? formatAdminMemberKstDate(joinRaw) : '-';

    const status = m.status || '-';
    const totalCapital = Number(m.total_capital || 0).toLocaleString() + '원';

    // 상태 뱃지 스타일
    const statusBadgeClass =
      status === '승인대기' ? 'bg-warning text-dark' :
      status === '정상' ? 'bg-success' :
      (status === '탈퇴' || status === '제명') ? 'bg-secondary' :
      'bg-light text-dark border';
    const welcomeNotificationHtml = status === '승인대기'
      ? renderPendingWelcomeNotificationStatus(m)
      : '';

    // 클릭 시 넘길 키값 (UUID 우선)
    const keyForDetail = m.member_uid || m.uid || m.id || memberId;
    const safeKey = encodeInlineArgument(keyForDetail || '');

    return `
      <tr onclick="openMemberDetail(decodeURIComponent('${safeKey}'))" style="cursor: pointer;">
        <td>${startIndex + idx + 1}</td>
        <td>${escapeHtml(type)}</td>
        <td class="text-start">
          <div class="fw-bold">${escapeHtml(name)}</div>
          ${preferredNameHtml}
          <div class="small text-muted">${memberId ? '(' + escapeHtml(memberId) + ')' : ''}</div>
        </td>
        <td>${escapeHtml(phone)}</td>
        <td>${groupContactHtml}</td>
        <td>
          <div class="small">${escapeHtml(joinDate)}</div>
          <span class="badge ${statusBadgeClass}">${escapeHtml(status)}</span>
          ${welcomeNotificationHtml}
          ${status === '승인대기' ? `<div data-admission-member="${escapeHtml(m.id || m.member_uid || '')}" hidden></div>` : ''}
        </td>
        <td class="fw-bold">${totalCapital}</td>
        <td>
           <button class="btn btn-sm btn-outline-primary">상세</button>
        </td>
      </tr>
    `;
  }).join('');
  tbody.innerHTML = rowsHtml;
  if (!isAdminMemberSiteProfile()) void window.ChildDirectAdmin?.loadList(_supabase, tbody);
}

function renderPendingWelcomeNotificationStatus(member) {
  if (isAdminMemberSiteProfile()) return '';
  const isManagedFamilyProfile = Boolean(String(member?.manager_id || '').trim());
  if (isManagedFamilyProfile) {
    return window.ChildDirectAdmin?.placeholder(member) || '';
  }
  const rawStatus = String(member?.welcome_notification_status || '').trim().toLowerCase();
  const isSent = member?.is_welcome_sent === true || rawStatus === 'accepted';
  const views = {
    accepted: { label: '가입 알림톡 발송 접수', className: 'bg-success' },
    processing: { label: '가입 알림톡 처리중', className: 'bg-primary' },
    unknown: { label: '가입 알림톡 결과 확인 필요', className: 'bg-warning text-dark' },
    failed: { label: '가입 알림톡 발송 실패', className: 'bg-danger' },
    skipped: { label: '가입 알림톡 미발송', className: 'bg-secondary' },
    deferred: { label: '가입 알림톡 발송 보류', className: 'bg-secondary' },
    not_sent: { label: '가입 알림톡 미발송', className: 'bg-light text-dark border' }
  };
  const view = isSent ? views.accepted : (views[rawStatus] || views.not_sent);
  const updatedAt = String(member?.welcome_notification_updated_at || '').trim();
  const updatedLabel = updatedAt ? formatAdminMemberKstDateTime(updatedAt) : '';
  return `
    <div class="mt-1">
      <span class="badge ${view.className}">${view.label}</span>
      ${updatedLabel ? `<div class="small text-muted mt-1">${escapeHtml(updatedLabel)}</div>` : ''}
    </div>
  `;
} // End of renderPendingWelcomeNotificationStatus

function renderNoMembersState() {
  const tbody = document.getElementById('memberListBody');
  if (!tbody) return;

  g_members = [];
  g_member_total_count = 0;
  tbody.innerHTML = `
    <tr>
      <td colspan="8" class="text-center text-muted py-5">
        <div class="mb-2">등록된 조합원이 없습니다.</div>
        <div class="d-flex gap-2 justify-content-center">
          <button class="btn btn-sm btn-primary" onclick="openCreateMemberModal()">첫 조합원 등록</button>
          <button class="btn btn-sm btn-outline-primary" onclick="openMemberExcelUpload()">엑셀 업로드</button>
        </div>
      </td>
    </tr>
  `;
  renderMemberPagination();
}



// [신규] 조합원 명부 초기 상태 (검색 유도 화면)
function renderEmptyState() {
  const tbody = document.getElementById('memberListBody');
  if (!tbody) return;
  syncMemberRosterFilterSummary();

  g_members = [];
  g_member_total_count = 0;
  g_member_page = 0;
  tbody.innerHTML = `
    <tr>
      <td colspan="8" class="text-center text-muted py-5">
        🔎 검색 조건을 입력하고 <b>검색</b>을 눌러주세요.
      </td>
    </tr>
  `;
  renderMemberPagination();
}


// ================================================================
// [기능 2] 조합원 상세 관리 (슈퍼 모달)
// ================================================================

let g_current_member_id = null; // 현재 보고 있는 조합원 UUID
let g_current_member_row = null; // 현재 상세 모달의 조합원 원본 데이터
// Personal edit buffers live only in this authorized page, never browser storage.
const memberDetailDrafts = new Map();
let memberDetailEditState = null;
let memberDetailDraftOwner = '';
let memberDetailSaving = false;
const memberConsultDrafts = new Map();
const memberConsultPending = new Set();
let memberConsultState = null;
let memberConsultRead = null, memberConsultReadView = null;
let memberCreateState = null;
let memberCreateSaving = false;
const memberChildDrafts = new Map();
let memberChildState = null;
let memberChildSaving = false;
let memberFamilyRetry = null;
let memberFamilyRead = null;
let memberDisconnectConfirmation = null, memberDisconnectEpoch = 0;
const memberDisconnectPending = new Map();
let memberAddressSearch = null;
let memberGroupSearchState = null;
let memberGroupConfirmation = null;
let memberGroupConnectPending = null;
function invalidateMemberAddressSearch() { memberAddressSearch = null; }
function invalidateMemberRelationSearches() {
    if (memberDetailEditState) ++memberDetailEditState.actionRevision;
    invalidateMemberAddressSearch();
    memberGroupSearchState = null;
    memberGroupConfirmation = null;
    const list = document.getElementById('group-search-result');
    if (list) list.textContent = '단체명을 입력하고 검색해 주세요.';
}
function createMemberGroupSearchState() {
    const owner = memberDetailOwner(), member = String(g_current_member_id || '');
    if (!owner || !member || member !== String(document.getElementById('md-uid')?.value || '')
        || window.frameElement?.hidden || !document.getElementById('memberDetailModal')?.classList.contains('show')) return null;
    return {owner,member,revision:g_member_detail_revision,read:null,result:null};
}
function isCurrentMemberGroupSearch(state = memberGroupSearchState) {
    return !!state && state === memberGroupSearchState && state.owner === memberDetailOwner()
        && state.member === String(g_current_member_id || '') && state.member === String(document.getElementById('md-uid')?.value || '')
        && state.revision === g_member_detail_revision && !window.frameElement?.hidden
        && document.getElementById('memberDetailModal')?.classList.contains('show')
        && document.getElementById('groupSearchModal')?.classList.contains('show');
}
for (const id of ['md-addr','md-addr-detail']) document.getElementById(id)?.addEventListener('input',invalidateMemberAddressSearch);
document.getElementById('group-search-input')?.addEventListener('input',() => {
    if (memberGroupSearchState) { memberGroupSearchState.read = null; memberGroupSearchState.result = null; }
    memberGroupConfirmation = null;
    const list = document.getElementById('group-search-result');
    if (list) list.textContent = '검색 버튼을 눌러주세요.';
});
document.getElementById('groupSearchModal')?.addEventListener('hide.bs.modal',invalidateMemberRelationSearches);
const memberFundDrafts = new Map();
let memberFundState = null;
let donationGrantState = null;
let donationBatchState = null;
let donationListRevision = 0;
let donationListRequest = null;
let usageLedgerRevision = 0;
let usageLedgerRequest = null;
let usageLedgerPage = null;
let memberFundListResume = null;
let memberFundRefreshSequence = 0;
let applicationListRevision = 0;
let applicationListRequest = null;
let applicationListResume = null;
let memberReturnSummaryRevision = 0;
let memberReturnSummaryRequest = null;
let memberReturnSummaryResume = null;
let adminDashboardRevision = 0;
let adminDashboardRequest = null;
let adminDashboardResume = null;

function invalidateAdminDashboardRead() {
    adminDashboardRevision++;
    adminDashboardRequest?.controller.abort();
    adminDashboardRequest = null;
    adminDashboardResume = null;
}
function isCurrentAdminDashboardRead(request) {
    const owner = memberDetailOwner();
    return !!request && adminDashboardRequest === request && request.revision === adminDashboardRevision
        && request.runtime === g_adminMemberRuntime && request.identity === adminCertificateAuthId
        && !!owner && request.owner === owner && canAccessAdminMemberTab('dashboard')
        && isAdminMemberRuntimeModuleEnabled('member_admin') && !window.frameElement?.hidden
        && document.getElementById('tab-dashboard')?.classList.contains('active')
        && !document.getElementById('main-system')?.classList.contains('hidden');
}
window.addEventListener('pagehide', invalidateAdminDashboardRead);

function invalidateMemberReturnSummaryRead() {
    memberReturnSummaryRevision++;
    memberReturnSummaryRequest?.controller.abort();
    memberReturnSummaryRequest = null;
    memberReturnSummaryResume = null;
}
function isCurrentMemberReturnSummaryRead(request) {
    const owner = memberDetailOwner();
    return !!request && memberReturnSummaryRequest === request && request.revision === memberReturnSummaryRevision
        && !!owner && request.owner === owner && canAccessAdminMemberTab('applications')
        && !window.frameElement?.hidden && !document.getElementById('main-system')?.classList.contains('hidden');
}
window.addEventListener('pagehide', invalidateMemberReturnSummaryRead);

function invalidateDonationListRead(event) {
    const dateEvent = ['don-date-start','don-date-end'].includes(event?.target?.id);
    if (dateEvent && donationListRequest?.pending && isCurrentDonationListRead(donationListRequest)) return;
    const pending = donationListRequest?.pending;
    donationListRevision++;
    donationListRequest = null;
    if (dateEvent && pending) {
        const body = document.getElementById('donationGlobalBody');
        if (body) body.innerHTML = '<tr><td colspan="6" class="py-5 text-muted">조회 조건을 확인하고 조회를 눌러 주세요.</td></tr>';
        const total = document.getElementById('don-total-sum');
        if (total) total.innerText = '—';
    }
}
function isCurrentDonationListRead(request) {
    const owner = memberDetailOwner();
    const pane = document.getElementById('tab-funds-manage');
    return !!request && donationListRequest === request && request.revision === donationListRevision
        && request.owner === owner && !!owner && !isAdminMemberSiteProfile()
        && canAccessAdminMemberTab('funds-manage') && !window.frameElement?.hidden
        && (pane?.classList.contains('active') || pane?.style.display === 'block')
        && document.getElementById('sub-tab-donations')?.classList.contains('active')
        && document.getElementById('don-date-start')?.value === request.startDate
        && document.getElementById('don-date-end')?.value === request.endDate;
}
function invalidateUsageLedgerRead(event) {
    // A commit/blur or whitespace-only edit is not a new effective search.
    // Non-field invalidations (menu, frame, auth/authority) always continue below.
    if (event?.target?.id === 'div-search-keyword' && usageLedgerRequest?.pending
        && event.target.value.trim() === usageLedgerRequest.keyword
        && isCurrentUsageLedgerRead(usageLedgerRequest)) return;
    usageLedgerRevision++;
    const pending = usageLedgerRequest?.pending;
    usageLedgerRequest?.controller?.abort();
    usageLedgerRequest = null;
    if (pending && event?.target?.id === 'div-search-keyword') {
        const status = document.getElementById('usage-ledger-status');
        if (status) status.textContent = '검색을 눌러 새 조건을 조회해 주세요.';
        if (!usageLedgerPage) document.getElementById('dividendGlobalBody').innerHTML = '<tr><td colspan="5" class="py-5 text-muted">검색 조건을 확인하고 검색을 눌러 주세요.</td></tr>';
    }
    syncUsageLedgerUi();
}
function syncUsageLedgerUi() {
    const more = document.getElementById('usage-ledger-more');
    if (!more) return;
    const owner = JSON.stringify([String(adminCertificateAuthId || ''),String(g_adminMemberRuntime?.coop_id || '')]);
    more.hidden = !usageLedgerPage?.hasMore;
    more.disabled = !!usageLedgerRequest?.pending || !usageLedgerPage
        || usageLedgerPage.owner !== owner
        || usageLedgerPage.keyword !== document.getElementById('div-search-keyword')?.value.trim()
        || !canAccessAdminMemberTab('funds-manage') || isAdminMemberSiteProfile() || !!window.frameElement?.hidden;
    more.textContent = usageLedgerRequest?.pending && usageLedgerRequest.append ? '불러오는 중' : '더 보기';
}
function renderUsageLedgerRows(rows) {
    const tbody = document.getElementById('dividendGlobalBody');
    if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="5" class="text-muted py-5">검색 결과가 없습니다.</td></tr>';
        return;
    }
    tbody.innerHTML = rows.map(p => {
        const amt = Number(p.change_amount || 0);
        let typeBadge = `<span class="badge bg-light text-dark border">${escapeHtml(p.transaction_type || '')}</span>`;
        let colorClass = 'text-dark', sign = '';
        if (p.transaction_type === 'earn') {
            typeBadge = '<span class="badge bg-primary bg-opacity-10 text-primary">지급(Earn)</span>';
            colorClass = 'text-primary fw-bold'; sign = '+';
        } else if (p.transaction_type === 'use') {
            typeBadge = '<span class="badge bg-danger bg-opacity-10 text-danger">차감(Use)</span>';
            colorClass = 'text-danger fw-bold'; if (amt > 0) sign = '-';
        } else if (p.transaction_type === 'withdraw') typeBadge = '<span class="badge bg-secondary">출금</span>';
        else if (p.transaction_type === 'refund') typeBadge = '<span class="badge bg-success">환불</span>';
        return `<tr>
            <td class="small text-secondary">${escapeHtml(formatAdminMemberKstDateTime(p.created_at, '-'))}</td>
            <td class="fw-bold text-start ps-4">${escapeHtml(p.member_name || '미확인')} <span class="small text-muted ms-1">(${escapeHtml(p.member_id || '-')})</span></td>
            <td>${typeBadge}</td><td class="text-end pe-4 ${colorClass}">${sign}${Math.abs(amt).toLocaleString()}</td>
            <td class="text-start small text-truncate" style="max-width:250px;" title="${escapeHtml(p.reason || '')}">${escapeHtml(p.reason || '-')}</td>
        </tr>`;
    }).join('');
}
function isCurrentUsageLedgerRead(request) {
    const owner = memberDetailOwner();
    const pane = document.getElementById('tab-funds-manage');
    return !!request && usageLedgerRequest === request && request.revision === usageLedgerRevision
        && request.owner === owner && !!owner && !isAdminMemberSiteProfile()
        && canAccessAdminMemberTab('funds-manage') && !window.frameElement?.hidden
        && (pane?.classList.contains('active') || pane?.style.display === 'block')
        && document.getElementById('sub-tab-dividends')?.classList.contains('active')
        && document.getElementById('div-search-keyword')?.value.trim() === request.keyword;
}
function invalidateApplicationListRead() {
    applicationListRevision++;
    applicationListRequest?.controller.abort();
    applicationListRequest = null;
    applicationListResume = null;
}
function isCurrentApplicationListRead(request) {
    const owner = memberDetailOwner();
    const pane = document.getElementById('tab-applications');
    return !!request && applicationListRequest === request && request.revision === applicationListRevision
        && !!owner && request.owner === owner && canAccessAdminMemberTab('applications')
        && !window.frameElement?.hidden && (pane?.classList.contains('active') || pane?.style.display === 'block');
}
function requestApplicationListRefresh(sequence) {
    const owner = memberDetailOwner();
    const pane = document.getElementById('tab-applications');
    if (!owner || !canAccessAdminMemberTab('applications')
        || !(pane?.classList.contains('active') || pane?.style.display === 'block')) return Promise.resolve();
    if (window.frameElement?.hidden) {
        applicationListResume = {owner,sequence};
        return Promise.resolve();
    }
    return fetchApplications();
}
function refreshApplicationsAfterConfirmedChange(owner) {
    if (!owner || owner !== memberDetailOwner() || !canAccessAdminMemberTab('applications')
        || document.getElementById('main-system')?.classList.contains('hidden')) return Promise.resolve();
    invalidateApplicationListRead();
    invalidateMemberReturnSummaryRead();
    invalidateAdminDashboardRead();
    const pane = document.getElementById('tab-applications');
    if (pane?.classList.contains('active') || pane?.style.display === 'block') {
        return requestApplicationListRefresh(memberFundRefreshSequence);
    }
    return fetchMemberReturnSummary();
}
window.addEventListener('pagehide', invalidateApplicationListRead);
let memberFundsDefaultOwner='';
function openMemberFundsTab(requested) {
    const bar=document.getElementById('member-funds-work-tabs'), owner=memberDetailOwner();
    if(!bar||!owner)return;
    const buttons=[...bar.querySelectorAll('button[data-bs-toggle="tab"]')].filter(node=>!node.disabled&&!node.closest('[hidden],.hidden,.d-none'));
    const first=buttons.find(node=>node.id===(canUseAdminMemberDividends()?'funds-dividend-batches-tab':'funds-donations-tab'));
    const chosen=buttons.find(node=>node.id===requested)
        || (memberFundsDefaultOwner===owner?buttons.find(node=>node.classList.contains('active')):null)||first;
    memberFundsDefaultOwner=owner;
    if(chosen&&!chosen.classList.contains('active'))bootstrap.Tab.getOrCreateInstance(chosen).show();
    else void requestMemberFundListRefresh(memberFundRefreshSequence);
}
document.getElementById('member-funds-work-tabs')?.addEventListener('shown.bs.tab',event=>{
    if(event.target?.classList.contains('active'))void requestMemberFundListRefresh(memberFundRefreshSequence);
});
function refreshVisibleMemberFundList() {
    const pane = document.getElementById('tab-funds-manage');
    if (!memberDetailOwner() || isAdminMemberSiteProfile() || !canAccessAdminMemberTab('funds-manage')
        || window.frameElement?.hidden || !(pane?.classList.contains('active') || pane?.style.display === 'block')) return Promise.resolve();
    if (hwaseongPointsOwner()) return openHwaseongActivityPoints();
    if (document.getElementById('sub-tab-donations')?.classList.contains('active')) return fetchGlobalDonations();
    if (document.getElementById('sub-tab-dividends')?.classList.contains('active')) return fetchGlobalDividends();
    if (document.getElementById('sub-tab-dividend-batches')?.classList.contains('active')) return initializeDividendBatchTab();
    if (document.getElementById('sub-tab-dividend-exports')?.classList.contains('active')) return initializeDividendExportTab();
    return Promise.resolve();
}
function requestMemberFundListRefresh(sequence) {
    const owner = memberDetailOwner();
    const pane = document.getElementById('tab-funds-manage');
    if (!owner || isAdminMemberSiteProfile() || !canAccessAdminMemberTab('funds-manage')
        || !(pane?.classList.contains('active') || pane?.style.display === 'block')) return Promise.resolve();
    if (window.frameElement?.hidden) {
        memberFundListResume = {owner,sequence};
        return Promise.resolve();
    }
    return refreshVisibleMemberFundList();
}
for (const id of ['don-date-start','don-date-end']) {
    document.getElementById(id)?.addEventListener('input', invalidateDonationListRead);
    document.getElementById(id)?.addEventListener('change', invalidateDonationListRead);
}
document.getElementById('tab-funds-manage')?.addEventListener('hidden.bs.tab', event => {
    if (event.target?.getAttribute('data-bs-target') === '#sub-tab-donations') invalidateDonationListRead();
    if (event.target?.getAttribute('data-bs-target') === '#sub-tab-dividends') invalidateUsageLedgerRead();
});
document.getElementById('div-search-keyword')?.addEventListener('input', invalidateUsageLedgerRead);
document.getElementById('div-search-keyword')?.addEventListener('change', invalidateUsageLedgerRead);

function isCurrentDonationBatch(state=donationBatchState, revision=state?.revision, visible=false) {
    return !!state && state===donationBatchState && state.revision===revision && state.owner===memberDetailOwner()
        && canRegisterAdminMemberDonation()
        && (!visible || (!window.frameElement?.hidden && document.getElementById('donationModal')?.classList.contains('show')
            && document.getElementById('tab-don-batch')?.classList.contains('active')));
}
function donationBatchBusy() {
    return !!donationBatchState && ['preparing','saving'].includes(donationBatchState.phase);
}
function hasDonationBatchDraft() {
    const state=donationBatchState;
    return isCurrentDonationBatch(state) && state.phase!=='complete' && !!(state.file || state.rows.length || state.attempt);
}
function pauseDonationBatchRead() {
    const state=donationBatchState;
    if(!state || donationBatchBusy())return;
    state.revision++;
    state.confirmation=null;
    try{state.reader?.abort();}catch(_){}
    state.reader=null;
    if(state.phase==='reading')state.phase='file_pending';
    else if(state.phase==='confirming')state.phase=state.attempt?'unknown':'ready';
    syncDonationBatchUi();
}
function syncDonationBatchUi() {
    const state=donationBatchState, current=isCurrentDonationBatch(state);
    const busy=current && ['confirming','preparing','saving'].includes(state.phase);
    const file=document.getElementById('don-excel-file');
    if(file)file.disabled=!current || busy || state.phase==='unknown' || !!donationGrantState?.busy;
    const submit=document.getElementById('don-excel-submit');
    if(submit){
        submit.textContent=state?.phase==='unknown'?'결과 다시 확인':state?.phase==='complete'?'등록 완료':'일괄 등록하기';
        submit.disabled=!current || !!donationGrantState?.busy || !['ready','unknown'].includes(state.phase) || !state.rows.length;
    }
    const retry=document.getElementById('don-excel-retry');
    if(retry){retry.hidden=!current || !['file_pending','read_failed'].includes(state.phase);retry.disabled=busy || !!donationGrantState?.busy;}
    const status=document.getElementById('don-excel-status');
    if(status)status.textContent=!current?'':state.phase==='saving'?'등록 중':state.phase==='preparing'?'권한 확인 중'
        :state.phase==='confirming'?'등록 확인 중':state.phase==='reading'?'파일을 읽고 있습니다.'
        :state.phase==='unknown'?'등록 결과를 확인하지 못했습니다. 결과를 다시 확인해 주세요.'
        :state.message || (state.file?'작성 중':'');
    document.querySelectorAll('#donationTab button,#donationModal [data-bs-dismiss="modal"]').forEach(node=>{
        node.disabled=!!donationGrantState?.busy || donationBatchBusy();
    });
}
function restoreDonationBatchFile(state) {
    const input=document.getElementById('don-excel-file');
    if(input && state?.file && input.files?.[0]!==state.file){
        try{const files=new DataTransfer();files.items.add(state.file);input.files=files.files;}catch(_){}
    }
}
function resetDonationBatchDraft() {
    const state=donationBatchState;
    donationBatchState=null;
    try{state?.reader?.abort();}catch(_){}
    if(typeof g_donation_excel_data!=='undefined')g_donation_excel_data=[];
    if(typeof g_donation_batch_request_key!=='undefined')g_donation_batch_request_key=null;
    const file=document.getElementById('don-excel-file');if(file)file.value='';
    const preview=document.getElementById('don-excel-preview');if(preview)preview.style.display='none';
    const rows=document.getElementById('don-excel-tbody');if(rows)rows.textContent='';
    const count=document.getElementById('don-excel-count');if(count)count.textContent='';
    syncDonationBatchUi();
}

function donationGrantFields() {
    return ['dn-member-id','dn-member-name','dn-date','dn-amount','dn-method','dn-note'].map(id=>document.getElementById(id)).filter(Boolean);
}
function donationGrantSnapshot() {
    return JSON.stringify(donationGrantFields().filter(node=>node.id!=='dn-member-name').map(node=>[node.id,node.id==='dn-amount'?String(node.value).replace(/,/g,''):node.value]));
}
function isCurrentDonationGrant(state=donationGrantState) {
    return !!state && state===donationGrantState && state.owner===memberDetailOwner()
        && canRegisterAdminMemberDonation();
}
function hasDonationGrantDraft() {
    return isCurrentDonationGrant() && !donationGrantState.completed
        && (donationGrantState.busy || donationGrantState.uncertain || donationGrantSnapshot()!==donationGrantState.baseline);
}
function syncDonationGrantState() {
    const state=donationGrantState,current=isCurrentDonationGrant(state);
    const status=document.getElementById('donation-grant-status');
    if(status){status.hidden=!current || !hasDonationGrantDraft();status.textContent=state?.busy?'등록 중':state?.uncertain?'결과 확인 필요':'작성 중';}
    document.querySelectorAll('#tab-don-single input,#tab-don-single select,#tab-don-single button').forEach(node=>{
        node.disabled=!current || state.busy || state.uncertain || state.completed || donationBatchBusy();
    });
    syncDonationBatchUi();
}
function clearDonationGrantDraft(clearBatch=true) {
    donationGrantState=null;
    for(const node of donationGrantFields())node.value=node.id==='dn-method'?'transfer':'';
    if(clearBatch)resetDonationBatchDraft();
    document.querySelectorAll('#tab-don-single input,#tab-don-single select,#tab-don-single button').forEach(node=>{node.disabled=true;});
    const status=document.getElementById('donation-grant-status');if(status)status.hidden=true;
}
document.getElementById('tab-don-single')?.addEventListener('input',syncDonationGrantState);
document.getElementById('tab-don-single')?.addEventListener('change',syncDonationGrantState);
document.getElementById('donationModal')?.addEventListener('hide.bs.modal',event=>{
    if((donationGrantState?.busy && !donationGrantState.completed) || donationBatchBusy()){event.preventDefault();return;}
    if(donationGrantState)donationGrantState.confirmation=null;
    pauseDonationBatchRead();
});
document.getElementById('donationTab')?.addEventListener('shown.bs.tab',()=>{
    if(donationGrantState)donationGrantState.confirmation=null;
    pauseDonationBatchRead();
    if(donationBatchState?.phase==='file_pending')void retryDonationBatchRead();
});

function memberFundFields() {
    return ['fund-date','fund-amount','fund-note','fund-depositor','fund-method','rejoin-fund-reason'].map(id => document.getElementById(id)).filter(Boolean);
}
function memberFundSnapshot() {
    return memberFundFields().map(node => [node.id,node.value]);
}
function memberFundSource(type, row) {
    if (!row) return null;
    const value = {amount:Number(row.amount),date:String(row.deposit_date || row.donation_date || '').slice(0,10),note:row.note ?? null};
    if (type === 'capital') Object.assign(value,{depositor:row.depositor ?? null,status:row.status ?? null});
    else value.method = Object.prototype.hasOwnProperty.call(row,'type') ? row.type : row.payment_method ?? null;
    return value;
}
function setMemberFundMethod(value) {
    const select = document.getElementById('fund-method'), method = String(value ?? '');
    select.querySelectorAll('[data-fund-legacy-method]').forEach(node=>node.remove());
    if (!Array.from(select.options).some(node=>node.value===method)) {
        const option=document.createElement('option');option.value=method;option.textContent=method ? `기존 값: ${method}` : '미설정';
        option.dataset.fundLegacyMethod='';select.append(option);
    }
    select.value=method;
}
function memberFundRequest(state, action, values) {
    const args={p_member_uuid:state.member,p_kind:state.type,p_action:action,p_row_id:state.id===null?null:Number(state.id),p_values:values,p_expected:state.source};
    const signature=JSON.stringify(args);
    if (!state.request || state.request.signature!==signature) state.request={signature,key:crypto.randomUUID()};
    return {...args,p_request_key:state.request.key};
}
function resolveMemberFundConflict(state, current) {
    if (!isCurrentMemberFund(state) || !current || typeof current!=='object') return;
    const before=memberFundSnapshot(), old=new Map(state.baseline), mine=new Map(before);
    const parts=getDonationNoteParts(current.note);
    const fresh=new Map([['fund-date',String(current.date || '')],['fund-amount',String(current.amount ?? '')],
        ['fund-note',state.type==='capital'?String(current.note || ''):parts.memo],
        ['fund-depositor',state.type==='capital'?String(current.depositor || ''):mine.get('fund-depositor')],
        ['fund-method',state.type==='donation'?String(current.method ?? ''):mine.get('fund-method')]]);
    const equal=(id,a,b)=>id==='fund-amount'?String(a??'').replace(/,/g,'')===String(b??'').replace(/,/g,''):a===b;
    const names={'fund-date':'날짜','fund-amount':'금액','fund-note':'메모','fund-depositor':'입금자명','fund-method':'입금 방식'};
    const both=Array.from(fresh).filter(([id,value])=>!equal(id,mine.get(id),old.get(id))&&!equal(id,value,old.get(id))&&!equal(id,mine.get(id),value)).map(([id])=>names[id]);
    const message='저장된 내역이 변경되었습니다.\n작성한 항목은 유지하고, 수정하지 않은 항목은 최신 값으로 맞출까요?'
        +(both.length?'\n\n함께 수정된 항목은 작성 중인 값을 사용합니다: '+both.join(', '):'');
    myConfirm(message,()=>{
        if (!isCurrentMemberFund(state) || state.busy || state.uncertain || window.frameElement?.hidden
            || !document.getElementById('fundEditorModal')?.classList.contains('show')) return;
        if (JSON.stringify(memberFundSnapshot())!==JSON.stringify(before)) return myAlert('작성 내용이 바뀌었습니다. 다시 확인해 주세요.','warning');
        if (state.type==='donation') {
            setMemberFundMethod(equal('fund-method',mine.get('fund-method'),old.get('fund-method'))?current.method:mine.get('fund-method'));
            g_fundDonationJournalCompleted=parts.completed;g_fundDonationOriginalNote=String(current.note || '');g_fundDonationInitialMemo=parts.memo;
            state.journalCompleted=parts.completed;state.journalOriginal=g_fundDonationOriginalNote;state.journalMemo=parts.memo;
            document.getElementById('fund-journal-status').innerHTML=renderDonationJournalStatus(parts.completed);
        }
        for (const [id,value] of fresh) if (id!=='fund-method' && equal(id,mine.get(id),old.get(id))) document.getElementById(id).value=value;
        state.baseline=Array.from(fresh);state.source=current;state.request=null;
        captureMemberFundDraft();syncMemberFundDraftStatus();
    });
}
function acceptMemberFundJoinDate(state, nextJoinDate) {
    if(!isCurrentMemberFund(state))return;
    applyConfirmedAdminMemberJoinDate(state.member,state.memberTextId,nextJoinDate);
    if(Array.isArray(g_members))renderMemberTable(g_members);
}
function applyConfirmedAdminMemberJoinDate(memberUid, memberTextId, nextJoinDate) {
    const date=String(nextJoinDate || '').slice(0,10);
    if(String(g_current_member_id||'')!==String(memberUid)||!g_current_member_row
        ||String(g_current_member_row.member_id||'')!==String(memberTextId)
        ||!/^\d{4}-\d{2}-\d{2}$/.test(date))return;
    g_current_member_row.join_date=date;
    const cached=findCachedAdminMember(memberUid)||findCachedAdminMember(memberTextId);
    if (cached) cached.join_date=date;
    const edit=memberDetailEditState, input=document.getElementById('md-join-date');
    if (input && isCurrentMemberDetailEditor(edit)) {
        if (input.value===(new Map(edit.baseline).get('md-join-date') || '')) input.value=date;
        edit.baseline=edit.baseline.map(([id,value])=>[id,id==='md-join-date'?date:value]);
        if(input.value===date)window.ErpWorkspaceResume?.checkpoint(input);
        retainMemberDetailEdit();
    }else if(input)input.value=date;
}
function isCurrentMemberFund(state = memberFundState) {
    return !!state && state === memberFundState && state.owner === memberDetailOwner()
        && state.member === String(g_current_member_id || '');
}
function newCapitalRequestStore(state) {
    if (!state || state.type!=='capital' || state.id!==null || !state.owner || !state.member) return null;
    // Only the opaque request token is persisted, never the amount, depositor, date or memo.
    return window.ERPWriteResult.store('coop.member.capital.result.v1:'+JSON.stringify([state.owner,state.member]),
        entry=>Object.keys(entry).every(key=>key==='request'));
}
function activeNewCapitalEditor(state) {
    return isCurrentMemberFund(state)&&!window.frameElement?.hidden
        && document.getElementById('fundEditorModal')?.classList.contains('show');
}
async function readPendingNewCapital(state, store, entry) {
    const [,coop]=JSON.parse(state.owner);
    const response=await window.ERPReadDeadline.run(signal=>{
        if(!activeNewCapitalEditor(state)||!store.matches(entry))throw Error('FUND_SCOPE_CHANGED');
        return _supabase.rpc('erp_member_capital_result',{p_coop:coop,p_member:state.member,p_request:entry.request})
            .retry(false).abortSignal(signal);
    });
    if(response.error)throw response.error;
    return response.data;
}
function captureMemberFundDraft() {
    const state = memberFundState;
    if (!isCurrentMemberFund(state) || state.busy || state.completed) return;
    const values = memberFundSnapshot();
    const normalize = rows => JSON.stringify(rows.map(([key,value]) => [key,key==='fund-amount' ? value.replace(/,/g,'') : value]));
    if (state.uncertain || normalize(values) !== normalize(state.baseline)) memberFundDrafts.set(state.key, {...state,values});
    else memberFundDrafts.delete(state.key);
    syncMemberFundDraftStatus();
}
function syncMemberFundDraftStatus() {
    const label = document.getElementById('fund-draft-status'),state=memberFundState;
    if (!label) return;
    const recovery=newCapitalRequestStore(state)?.read();
    label.hidden = !state || !(state.busy || recovery?.entry || recovery?.blocked || state.uncertain || memberFundDrafts.has(state.key));
    label.textContent = state?.busy ? (state.checking?'입금 결과 확인 중':'저장 중')
        : (recovery?.entry||recovery?.blocked||state?.uncertain) ? '결과 확인 필요' : '작성 중';
    const button=document.getElementById('fund-save-button');
    if (button) {
        button.textContent=recovery?.entry?'입금 결과 확인':'저장하기';
        button.disabled=!state||state.busy||recovery?.blocked||(!recovery?.entry&&state.uncertain)||!isCurrentMemberFund(state);
    }
    const remove=document.getElementById('btn-fund-delete');
    if (remove) remove.disabled = !state || !state.id || state.busy || state.uncertain || !isCurrentMemberFund(state);
    syncRejoinCapitalEditorUi(state);
    syncExistingMemberFundUi(state);
}
window.addEventListener('storage',event=>{
    if(event.key?.startsWith('coop.member.capital.result.v1:')&&isCurrentMemberFund())syncMemberFundDraftStatus();
    if(event.key?.startsWith('coop.erp.result.rejoin-capital.v1:')){
        if(isCurrentMemberFund())syncMemberFundDraftStatus();
        void updateRejoinCapitalRecoveryHint();
    }
    if(event.key?.startsWith('coop.erp.result.existing-member-fund.v1:')){
        if(isCurrentMemberFund())syncMemberFundDraftStatus();
        void updateExistingFundRecoveryHint();
    }
});
function clearMemberFundDrafts() {
    memberFundState?.rejoinRead?.abort();
    ++rejoinRecoveryRead;
    ++existingFundHintRevision;
    const recovery=document.getElementById('rejoin-fund-recovery');if(recovery)recovery.hidden=true;
    for(const type of ['capital','donation']){const b=document.getElementById(type+'-fund-recovery');if(b)b.hidden=true;}
    memberFundDrafts.clear(); memberFundState=null;
    document.querySelectorAll('#fundEditorModal input,#fundEditorModal select,#fundEditorModal button').forEach(node=>{node.disabled=true;});
}
document.getElementById('fundEditorModal')?.addEventListener('input',captureMemberFundDraft);
document.getElementById('fundEditorModal')?.addEventListener('change',captureMemberFundDraft);
document.getElementById('fundEditorModal')?.addEventListener('hide.bs.modal',event=>{
    if (memberFundState?.busy && !memberFundState.completed && !memberFundState.existingWrite) {event.preventDefault();return;}
    memberFundState?.rejoinRead?.abort();
    captureMemberFundDraft();
});

const rejoinReceiptPrefix='coop.erp.result.rejoin-capital.v1:';
let rejoinRecoveryRead=0, rejoinRecoveryBusy=false;
function rejoinCapitalController(owner,member) {
    return window.CoopWriteReceipt.create('rejoin-capital',[...JSON.parse(owner),member],{
        validMeta:meta=>Object.keys(meta).length===1&&Number.isSafeInteger(meta.capital)&&meta.capital>0,
        verify:(value,key)=>['correct','cancel'].includes(value.operation)&&Number(value.capital_id)===key.capital&&value.member_uid===member
    });
}
function anyMemberFundReceipt(prefix){
    try {for(let i=0;i<localStorage.length;i++)if(localStorage.key(i)?.startsWith(prefix))return true;}
    catch (_) { /* The editor will check storage availability before a write. */ }
    return false;
}
async function updateRejoinCapitalRecoveryHint() {
    const button=document.getElementById('rejoin-fund-recovery');if(!button)return;
    const version=++rejoinRecoveryRead;
    const owner=memberDetailOwner(),member=String(g_current_member_id||'');
    if(!owner||!member||!anyMemberFundReceipt(rejoinReceiptPrefix)){button.hidden=true;return;}
    try {
        await window.AdminMemberAssets.ensureWriteReceipt();
        const controller=await rejoinCapitalController(owner,member);
        if(version===rejoinRecoveryRead)button.hidden=memberDetailOwner()!==owner||String(g_current_member_id||'')!==member||!controller.read().entry;
    }catch(_){if(version===rejoinRecoveryRead)button.hidden=true;}
}
function syncRejoinCapitalEditorUi(state) {
    const alert=document.getElementById('rejoin-fund-note'),remove=document.getElementById('btn-fund-delete');
    const retry=document.getElementById('rejoin-fund-reload'),cancel=document.getElementById('rejoin-fund-cancel');
    const reason=document.getElementById('rejoin-fund-reason-wrap'),save=document.getElementById('fund-save-button');
    if(!alert||!remove||!retry||!cancel||!reason||!save)return;
    const capital=state?.type==='capital'&&!!state.id;
    const entry=state?.rejoinReceipt?.read(),recovering=!!entry?.entry&&entry.entry.capital===Number(state.id);
    const control=state?.rejoinControl,linked=control?.kind==='linked',ordinary=control?.kind==='ordinary'&&!recovering;
    const editing=linked&&!control.posted&&['active','pending'].includes(control.term)&&!recovering&&!entry?.entry&&!entry?.blocked;
    remove.hidden=capital&&!ordinary;retry.hidden=!capital||control?.kind!=='failed';
    reason.hidden=!capital||!editing;cancel.hidden=!capital||!editing;
    retry.disabled=!!state?.busy;cancel.disabled=!!state?.busy||!!state?.completed;
    if(capital&&!ordinary){
        save.textContent=recovering?'입금 결과 확인':'정정 저장';
        save.disabled=!!state.busy||!!state.completed||(!recovering&&!editing);
    }
    const msg=!capital||ordinary?'':state.rejoinMessage || (recovering?'이전 입금 정정·취소 결과를 먼저 확인해 주세요.'
        : entry?.entry?'다른 입금의 처리 결과를 조합원 상세에서 먼저 확인해 주세요.'
        : !control?'입금 내역을 확인하고 있습니다.'
        : control.kind==='failed'?'입금 내역을 확인하지 못했습니다.'
        : control.kind==='missing'?'이 입금 내역이 변경되었거나 없어졌습니다. 최신 목록을 확인해 주세요.'
        : control.kind==='review'?'가입 기간과 연결된 입금 근거를 확인해야 합니다.'
        : control.posted?'전표에 반영된 입금은 회계에서 먼저 정정해 주세요.'
        : control.term==='archived'?'종료된 가입 기간의 첫 입금은 변경할 수 없습니다.'
        : entry?.blocked?'이 브라우저에서 처리 결과를 보관할 수 없습니다.'
        : '재가입 첫 입금');
    alert.textContent=msg;alert.hidden=!msg;
}
async function readRejoinCapitalControl(state=memberFundState) {
    if(!activeNewCapitalEditor(state)||state.type!=='capital'||!state.id||state.busy)return;
    state.rejoinRead?.abort();
    const active=new AbortController();state.rejoinRead=active;state.rejoinControl=null;state.rejoinMessage='';syncMemberFundDraftStatus();
    const live=()=>activeNewCapitalEditor(state)&&state.rejoinRead===active&&!active.signal.aborted;
    try{
        await window.ERPReadDeadline.run(()=>window.AdminMemberAssets.ensureWriteReceipt(),{signal:active.signal});
        if(!live())return;
        state.rejoinReceipt=await rejoinCapitalController(state.owner,state.member);
        if(!live())return;
        const recover=state.rejoinReceipt.read().entry;
        if(recover?.capital===Number(state.id)){state.rejoinControl={kind:'linked'};return;}
        const r=await window.ERPReadDeadline.run(signal=>window.ERPReadDeadline.query(
            _supabase.rpc('erp_get_rejoin_capital_control',{p_member:state.member,p_capital:Number(state.id)}).retry(false),signal),{signal:active.signal});
        if(!live())return;
        if(r.error||!['ordinary','linked','review','missing'].includes(r.data?.kind))throw Error('REJOIN_LEDGER_CONTEXT');
        state.rejoinControl=r.data;
    }catch(_){if(live())state.rejoinControl={kind:'failed'};}
    finally{if(live()){state.rejoinRead=null;syncMemberFundDraftStatus();}}
}
function rejoinCapitalRpc(action,owner,member,entry,proof={}){
    const [,coop]=JSON.parse(owner);
    return _supabase.rpc('erp_rejoin_capital_request',{p_action:action,p_coop:coop,p_member:member,p_capital:entry.capital,p_request:entry.request,...proof});
}
function rejoinCapitalMessage(outcome){
    if(outcome.state==='not_received')return '이전 요청은 접수되지 않았습니다. 내용을 확인하고 다시 처리할 수 있습니다.';
    if(outcome.state==='processing')return '이전 요청을 처리 중입니다. 잠시 뒤 결과를 다시 확인해 주세요.';
    if(outcome.error?.message==='REJOIN_CAPITAL_ALREADY_USED')return '이 입금 이후 발급·거래·알림 기록이 있어 바로 취소할 수 없습니다. 연결된 업무를 먼저 확인해 주세요.';
    if(outcome.error?.message==='REJOIN_CAPITAL_POSTED_OR_LINKED')return '전표나 다른 업무에 연결된 입금입니다. 기존 연결을 먼저 정정해 주세요.';
    if(outcome.error?.message==='REJOIN_CAPITAL_INVALID')return '금액과 입금일을 확인해 주세요. 입금일은 이전 가입 종료일 이후부터 오늘까지 가능합니다.';
    if(outcome.error?.message==='REJOIN_CAPITAL_NOTIFICATION_PENDING')return '연결된 알림을 처리 중입니다. 완료 후 다시 확인해 주세요.';
    if(outcome.state==='rejected'||outcome.state==='not_sent')return '정정·취소하지 않았습니다. 입금 상태와 사유를 확인해 주세요.';
    if(outcome.state==='none'||outcome.state==='cancelled')return '다른 화면에서 결과를 확인했다면 최신 입금 내역을 확인해 주세요.';
    return '결과를 확인하지 못했습니다. 같은 작업을 다시 보내지 않고 입금 결과를 확인해 주세요.';
}
async function refreshRejoinCapitalMember(owner,member,memberTextId) {
    const revision=g_member_detail_revision;
    const live=()=>memberDetailOwner()===owner&&String(g_current_member_id||'')===member&&g_member_detail_revision===revision
        && !window.frameElement?.hidden;
    if(!live())return;
    void loadMemberFunds(member,memberTextId,true);void loadDashboard();
    try {
        const [,coop]=JSON.parse(owner);
        const r=await window.ERPReadDeadline.run(signal=>window.ERPReadDeadline.query(_supabase.from('coop_members')
            .select('id,coop_id,member_id,status,join_date').eq('id',member).eq('coop_id',coop).maybeSingle(),signal));
        if(!live()||r.error||r.data?.member_id!==memberTextId||r.data.coop_id!==coop)return;
        const status=String(r.data.status||''), statusEl=document.getElementById('md-status'), editor=memberDetailEditState;
        g_current_member_row.status=status;
        const cached=findCachedAdminMember(member);if(cached)cached.status=status;
        if(statusEl&&isCurrentMemberDetailEditor(editor)){
            if(statusEl.value===(new Map(editor.baseline).get('md-status')||''))statusEl.value=status;
            editor.baseline=editor.baseline.map(([id,value])=>[id,id==='md-status'?status:value]);
            if(statusEl.value===status)window.ErpWorkspaceResume?.checkpoint(statusEl);
            retainMemberDetailEdit();
        }else if(statusEl)statusEl.value=status;
        applyConfirmedAdminMemberJoinDate(member,memberTextId,r.data.join_date);
        if(Array.isArray(g_members))renderMemberTable(g_members);
    }catch(_){/* Ledger and dashboard refresh do not depend on detail repaint. */}
}
async function checkRejoinCapitalFromSummary(){
    if(rejoinRecoveryBusy)return;
    const button=document.getElementById('rejoin-fund-recovery'), owner=memberDetailOwner(),member=String(g_current_member_id||'');
    const textId=String(g_current_member_row?.member_id||''),revision=g_member_detail_revision;
    const live=()=>!!owner&&memberDetailOwner()===owner&&String(g_current_member_id||'')===member&&g_member_detail_revision===revision
        &&!window.frameElement?.hidden&&document.getElementById('memberDetailModal')?.classList.contains('show');
    if(!button||!live())return;
    rejoinRecoveryBusy=true;button.disabled=true;
    try{
        await window.AdminMemberAssets.ensureWriteReceipt();
        const receipt=await rejoinCapitalController(owner,member);
        if(!live())return;
        const outcome=await receipt.check(live,key=>rejoinCapitalRpc('result',owner,member,key));
        if(!live())return;
        if(outcome.state==='saved'&&(receipt.release(outcome.entry)||!receipt.read().entry)){
            myAlert(outcome.data.operation==='cancel'?'재가입 첫 입금을 취소했습니다.':'재가입 첫 입금을 정정했습니다.');
            void refreshRejoinCapitalMember(owner,member,textId);
        }else myAlert(rejoinCapitalMessage(outcome),'warning');
    }catch(_){if(live())myAlert('입금 결과를 확인하지 못했습니다. 다시 확인해 주세요.','warning');}
    finally{rejoinRecoveryBusy=false;button.disabled=false;void updateRejoinCapitalRecoveryHint();}
}
async function processRejoinCapital(state, action, values){
    const live=()=>activeNewCapitalEditor(state);
    if(!live()||state.busy||state.completed||!state.rejoinReceipt)return;
    const receipt=state.rejoinReceipt, pending=receipt.read(),id=Number(state.id);
    if(pending.blocked||(pending.entry&&pending.entry.capital!==id))return;
    if(!pending.entry&&(!action||state.rejoinControl?.kind!=='linked'||state.rejoinControl.posted
        ||!['active','pending'].includes(state.rejoinControl.term)))return;
    captureMemberFundDraft();
    state.busy=true;state.checking=!!pending.entry;state.rejoinMessage='';syncMemberFundDraftStatus();
    const inputs=memberFundFields().map(node=>[node,node.disabled]);
    inputs.forEach(([node])=>{node.disabled=true;});
    let needControl=false;
    try{
        const outcome=pending.entry?await receipt.check(live,key=>rejoinCapitalRpc('result',state.owner,state.member,key))
            :await receipt.start({capital:id},live,key=>rejoinCapitalRpc(action,state.owner,state.member,key,
                {p_expected:state.source,p_values:values}));
        if(!live())return;
        if(outcome.state==='saved'&&(receipt.release(outcome.entry)||!receipt.read().entry)){
            state.completed=true;memberFundDrafts.delete(state.key);
            memberFundFields().forEach(node=>window.ErpWorkspaceResume?.checkpoint(node));
            void refreshRejoinCapitalMember(state.owner,state.member,state.memberTextId);
            runAfterFundEditorClosed(()=>{if(isCurrentMemberFund(state)&&!window.frameElement?.hidden)
                myAlert(outcome.data.operation==='cancel'?'재가입 첫 입금을 취소했습니다.':'재가입 첫 입금을 정정했습니다.');});
        }else if(outcome.state==='conflict'){
            needControl=true;
            // Release busy before the existing conflict dialog reads the editor.
            state.busy=false;
            resolveMemberFundConflict(state,outcome.data.current);
        }else{
            state.rejoinMessage=rejoinCapitalMessage(outcome);
            needControl=outcome.state==='not_received'||outcome.state==='rejected';
        }
    }catch(_){if(live())state.rejoinMessage='입금 결과를 확인하지 못했습니다. 다시 확인해 주세요.';}
    finally{
        state.busy=false;state.checking=false;
        if(isCurrentMemberFund(state)){
            inputs.forEach(([node,disabled])=>{node.disabled=disabled;});
            captureMemberFundDraft();syncMemberFundDraftStatus();
            if(needControl&&live()){const msg=state.rejoinMessage;void readRejoinCapitalControl(state).then(()=>{
                if(live()&&msg){state.rejoinMessage=msg;syncMemberFundDraftStatus();}
            });}
        }
        void updateRejoinCapitalRecoveryHint();
    }
}
function cancelRejoinCapital(){
    const state=memberFundState;
    if(!activeNewCapitalEditor(state)||state.busy||state.completed||state.rejoinControl?.kind!=='linked'||state.rejoinReceipt?.read().entry)return;
    const reason=document.getElementById('rejoin-fund-reason').value.trim();
    if(!reason){document.getElementById('rejoin-fund-reason').focus();return myAlert('취소 사유를 입력해 주세요.','warning');}
    const snapshot=JSON.stringify(memberFundSnapshot()),active=state.rejoinControl.term==='active';
    myConfirm(active?'재가입 첫 입금을 취소하고 조합원을 입금 대기 상태로 되돌릴까요?':'재가입 첫 입금을 취소할까요?',()=>{
        if(!activeNewCapitalEditor(state)||state.busy||JSON.stringify(memberFundSnapshot())!==snapshot)return;
        return processRejoinCapital(state,'cancel',{reason});
    });
}

const existingFundPrefix='coop.erp.result.existing-member-fund.v1:';
let existingFundHintRevision=0,existingFundSummaryBusy=false;
const ordinaryExistingFund=state=>!!state?.id&&(state.type==='donation'||state.rejoinControl?.kind==='ordinary');
const sameExistingFund=(entry,state)=>entry?.kind===state?.type&&entry?.row===Number(state?.id);
function existingFundController(owner,member){
    return window.CoopWriteReceipt.create('existing-member-fund',[...JSON.parse(owner),member],{
        validMeta:f=>Object.keys(f).length===3&&['capital','donation'].includes(f.kind)&&Number.isSafeInteger(f.row)&&f.row>0
            &&['save','delete'].includes(f.operation),
        verify:(value,key)=>value.member_uid===member&&value.kind===key.kind&&Number(value.row_id)===key.row&&value.operation===key.operation
    });
}
function existingFundRpc(mode,owner,member,entry,proof={}){
    return _supabase.rpc('erp_existing_member_fund_request',{p_mode:mode,p_coop:JSON.parse(owner)[1],p_member:member,
        p_kind:entry.kind,p_row:entry.row,p_operation:entry.operation,p_request:entry.request,...proof});
}
function syncExistingMemberFundUi(state){
    const note=document.getElementById('existing-fund-feedback');if(!note)return;
    const receipt=state?.existingReceipt?.read(),entry=receipt?.entry,pending=sameExistingFund(entry,state);
    if(!state?.id||(!ordinaryExistingFund(state)&&!pending)){note.hidden=true;return;}
    const save=document.getElementById('fund-save-button'),drop=document.getElementById('btn-fund-delete');
    const other=!!entry&&!pending,loading=!state.existingReceipt&&!state.existingLoadFailed;
    if(state.existingReceipt||loading||state.existingLoadFailed){
        save.textContent=pending?'수정·삭제 결과 확인':state.existingLoadFailed?'다시 불러오기':'저장하기';
        save.disabled=state.busy||state.completed||other||loading||!!receipt?.blocked;
        if(drop)drop.disabled=state.busy||state.completed||!!entry||loading||!!receipt?.blocked||state.existingLoadFailed;
    }
    const message=state.existingMessage || (pending?'같은 요청을 다시 보내기 전에 처리 결과를 확인해 주세요.':
        other?'다른 내역의 처리 결과를 조합원 상세에서 먼저 확인해 주세요.':
        receipt?.blocked?'브라우저 저장 설정을 확인해 주세요.':
        state.existingLoadFailed?'처리 도구를 불러오지 못했습니다.':'');
    note.textContent=message;note.hidden=!message;
}
async function prepareExistingMemberFund(state){
    if(!state?.id||!activeNewCapitalEditor(state)||state.existingPreparing)return;
    state.existingPreparing=true;state.existingLoadFailed=false;
    syncMemberFundDraftStatus();
    try{
        await window.ERPReadDeadline.run(()=>window.AdminMemberAssets.ensureWriteReceipt());
        const result=await existingFundController(state.owner,state.member);
        if(activeNewCapitalEditor(state))state.existingReceipt=result;
    }catch(_){if(activeNewCapitalEditor(state))state.existingLoadFailed=true;}
    finally{state.existingPreparing=false;if(activeNewCapitalEditor(state))syncMemberFundDraftStatus();}
}
async function updateExistingFundRecoveryHint(){
    const buttons=['capital','donation'].map(kind=>[kind,document.getElementById(kind+'-fund-recovery')]);
    if(!buttons.some(([,b])=>b))return;
    const seq=++existingFundHintRevision,owner=memberDetailOwner(),member=String(g_current_member_id||'');
    buttons.forEach(([,b])=>{if(b)b.hidden=true;});
    if(!owner||!member||!anyMemberFundReceipt(existingFundPrefix))return;
    try{
        await window.AdminMemberAssets.ensureWriteReceipt();
        const controller=await existingFundController(owner,member);
        if(seq!==existingFundHintRevision||owner!==memberDetailOwner()||member!==String(g_current_member_id||''))return;
        const entry=controller.read().entry;
        buttons.forEach(([type,b])=>{if(b)b.hidden=entry?.kind!==type;});
    }catch(_){/* Only render buttons after verifying the local intent scope. */}
}
function existingFundMessage(outcome){
    if(outcome.state==='processing')return '이전 요청을 처리 중입니다. 잠시 뒤 결과를 확인해 주세요.';
    if(outcome.state==='not_received')return '이전 요청은 접수되지 않았습니다. 내용을 확인한 뒤 다시 처리할 수 있습니다.';
    if(outcome.error?.message==='MEMBER_FUND_NOT_FOUND')return '이 내역이 이미 변경되었거나 없어졌습니다. 최신 목록을 확인해 주세요.';
    if(outcome.error?.message==='REJOIN_CAPITAL_USE_CORRECTION_OR_CANCEL')return '재가입 첫 입금은 정정·취소에서 처리해 주세요.';
    if(outcome.state==='rejected'||outcome.state==='not_sent')return '처리하지 않았습니다. 내역과 권한을 확인해 주세요.';
    if(outcome.state==='none'||outcome.state==='cancelled')return '확인할 요청이 없습니다. 최신 목록을 확인해 주세요.';
    return '결과를 확인하지 못했습니다. 다시 저장하거나 삭제하지 말고 결과를 확인해 주세요.';
}
function finishExistingMemberFund(state,outcome){
    if(outcome.data.operation==='save')return completeMemberFundSave(state,outcome.data,false);
    state.completed=true;memberFundDrafts.delete(state.key);
    memberFundFields().forEach(node=>window.ErpWorkspaceResume?.checkpoint(node));
    void loadMemberFunds(state.member,state.memberTextId,true);void loadDashboard();
    runAfterFundEditorClosed(()=>{if(isCurrentMemberFund(state)&&!window.frameElement?.hidden)myAlert('삭제했습니다.');});
}
async function processExistingMemberFund(state,operation,values){
    const live=()=>activeNewCapitalEditor(state);
    if(!live()||state.busy||state.completed||!state.existingReceipt)return;
    const receipt=state.existingReceipt,{entry,blocked}=receipt.read();
    if(blocked||(entry&&!sameExistingFund(entry,state))||(!entry&&(!ordinaryExistingFund(state)||!operation)))return;
    captureMemberFundDraft();
    state.busy=true;state.checking=!!entry;state.existingWrite=true;state.existingMessage='';
    syncMemberFundDraftStatus();
    const inputs=memberFundFields().map(node=>[node,node.disabled]);inputs.forEach(([node])=>{node.disabled=true;});
    try{
        const outcome=entry?await receipt.check(live,key=>existingFundRpc('result',state.owner,state.member,key))
            :await receipt.start({row:Number(state.id),kind:state.type,operation},live,key=>existingFundRpc(
                'write',state.owner,state.member,key,{p_values:values,p_expected:state.source}));
        if(!live())return;
        if(outcome.state==='saved'&&(receipt.release(outcome.entry)||!receipt.read().entry))finishExistingMemberFund(state,outcome);
        else if(outcome.state==='conflict'){state.busy=false;resolveMemberFundConflict(state,outcome.data.current);}
        else{
            state.existingMessage=existingFundMessage(outcome);
            if(outcome.error?.message==='REJOIN_CAPITAL_USE_CORRECTION_OR_CANCEL')
                queueMicrotask(()=>void readRejoinCapitalControl(state));
        }
    }catch(_){if(live())state.existingMessage='결과를 확인하지 못했습니다. 다시 확인해 주세요.';}
    finally{
        state.busy=false;state.checking=false;state.existingWrite=false;
        if(isCurrentMemberFund(state)){
            inputs.forEach(([node,disabled])=>{if(node.isConnected)node.disabled=disabled;});
            captureMemberFundDraft();syncMemberFundDraftStatus();
        }
        void updateExistingFundRecoveryHint();
    }
}
async function checkExistingFundFromSummary(type){
    const owner=memberDetailOwner(),member=String(g_current_member_id||''),rev=g_member_detail_revision;
    const memberText=String(g_current_member_row?.member_id||'');
    const button=document.getElementById(type+'-fund-recovery');
    const live=()=>!!owner&&owner===memberDetailOwner()&&member===String(g_current_member_id||'')&&rev===g_member_detail_revision
        && !window.frameElement?.hidden&&document.getElementById('memberDetailModal')?.classList.contains('show');
    if(!live()||!button||button.hidden||existingFundSummaryBusy)return;
    existingFundSummaryBusy=true;button.disabled=true;
    try{
        await window.AdminMemberAssets.ensureWriteReceipt();
        const receipt=await existingFundController(owner,member);
        if(!live()||receipt.read().entry?.kind!==type)return;
        const outcome=await receipt.check(live,key=>existingFundRpc('result',owner,member,key));
        if(!live())return;
        if(outcome.state==='saved'&&(receipt.release(outcome.entry)||!receipt.read().entry)){
            memberFundDrafts.delete(JSON.stringify([owner,member,type,outcome.entry.row]));
            myAlert(outcome.data.operation==='delete'?'삭제했습니다.':'저장했습니다.');
            void refreshRejoinCapitalMember(owner,member,memberText);
        }else myAlert(existingFundMessage(outcome),'warning');
    }catch(_){if(live())myAlert('결과를 확인하지 못했습니다. 다시 확인해 주세요.','warning');}
    finally{existingFundSummaryBusy=false;button.disabled=false;void updateExistingFundRecoveryHint();}
}
function clearMemberDetailEdits() {
    cancelMemberConsultRead(true);
    capitalImportController?.syncContext();
    window.memberWorkbookController?.syncContext();
    memberExcelEntryController?.syncContext();
    memberBankImportController?.pause();
    invalidateMemberRelationSearches();
    invalidateDonationListRead();
    invalidateUsageLedgerRead();
    invalidateApplicationListRead();
    invalidateMemberReturnSummaryRead();
    invalidateAdminDashboardRead();
    memberFundListResume = null;
    usageLedgerPage = null;
    syncUsageLedgerUi();
    clearMemberFundDrafts();
    clearDonationGrantDraft();
    if (typeof resetMemberImportDraft === 'function') resetMemberImportDraft();
    memberDetailDrafts.clear();
    memberDetailEditState = null;
    memberDetailDraftOwner = '';
    memberDetailFields().forEach(node => { node.disabled = true; });
    const basicActions = document.getElementById('btn-save-group');
    if (basicActions) basicActions.style.display = 'none';
    memberConsultDrafts.clear();
    memberConsultState = null;
    memberChildDrafts.clear();
    memberChildState = null;
    clearMemberFamilyRetry();
    memberChildFields().forEach(node => { node.value = ''; node.disabled = true; });
    const childParent = document.getElementById('child-parent-name');
    if (childParent) childParent.value = '';
    const consultation = document.getElementById('md-consult-input');
    if (consultation) consultation.value = '';
    memberCreateState = null;
    resetMemberCreateForm();
    document.querySelectorAll('#memberCreateModal input,#memberCreateModal select,#memberCreateModal textarea,#memberCreateModal button')
        .forEach(node => { node.disabled = true; });
    syncMemberCreateDraftButton();
}

function memberCreateFields() {
    return Array.from(document.querySelectorAll('#memberCreateModal input,#memberCreateModal select,#memberCreateModal textarea'));
}

function memberChildFields() {
    return ['child-name','child-rrn','child-phone','child-address'].map(id => document.getElementById(id)).filter(Boolean);
}
function memberChildSnapshot() {
    return memberChildFields().map(node => [node.id,node.value]);
}
function isCurrentMemberChild(state = memberChildState, visible = false) {
    const owner = memberDetailOwner();
    return !!owner && !!state && memberChildState === state && state.owner === owner
        && state.parent === String(g_current_member_id || '')
        && state.parent === String(document.getElementById('md-uid')?.value || '')
        && (!visible || (!window.frameElement?.hidden && document.getElementById('childRegisterModal')?.classList.contains('show')));
}
function retainMemberChildDraft() {
    const state = memberChildState;
    if (!isCurrentMemberChild(state) || memberChildSaving) return;
    const current = memberChildSnapshot();
    if (JSON.stringify(current) !== JSON.stringify(state.baseline)) memberChildDrafts.set(state.key,{current,baseline:state.baseline});
    else memberChildDrafts.delete(state.key);
}
function clearMemberFamilyRetry() {
    cancelMemberFamilyRead(true);
}
function hasPendingMemberFamilyDisconnect(view = memberFamilyRetry) {
    return !!view && [...memberDisconnectPending.values()].some(op => op.owner === view.owner
        && view.rows?.some(row => String(row.managedId) === op.managed && String(row.managerId) === op.manager));
}
function refreshMemberFamilyAfterDisconnect(intent, settledView) {
    const view = memberFamilyRetry;
    if (!intent.dispatched || !view || view === settledView || view.owner !== intent.owner
        || !['ready','loading'].includes(view.status) || view.owner !== memberDetailOwner()
        || !isCurrentMemberDetailRead(view.read)
        || ![intent.managed,intent.manager].includes(view.read.memberId)
        || view.read.memberId !== String(document.getElementById('md-uid')?.value || '')
        || window.frameElement?.hidden || !document.getElementById('memberDetailModal')?.classList.contains('show')) return;
    // Read the current detail with fresh authority; never copy an old operation's result into it.
    return loadMemberFamily(view.read.memberId,{refresh:true,verifyPermission:true});
}
function syncMemberAccountManagerFromFamily(view, member, manager) {
    if (!isCurrentMemberFamilyView(view) || String(member?.id || '') !== view.read.memberId) return;
    const managerId = String(member.manager_id || '');
    if (managerId && String(manager?.id || '') !== managerId) return;
    for (const cached of new Set([findCachedAdminMember(view.read.memberId),g_current_member_row])) {
        if (!cached || String(cached.id || '') !== view.read.memberId
            || (cached.coop_id && String(cached.coop_id) !== String(g_adminMemberRuntime?.coop_id || ''))) continue;
        cached.manager_id = managerId || null;
        cached.manager_name = manager?.name || null;
        cached.manager_member_id = manager?.member_id || null;
    }
    if (String(g_current_member_row?.member_type || '').includes('단체')) {
        const label = document.getElementById('md-account-manager');
        if (label) label.textContent = managerId
            ? `${manager.name || '이름 없음'}${manager.member_id ? ` (${manager.member_id})` : ''}` : '미연결';
    }
}
function syncMemberFamilyReadUi() {
    const pane = document.getElementById('md-tab-family');
    if (pane && !document.getElementById('member-family-status')) {
        // A retained older HTML tab may receive the new core on its first fetch.
        const bar = document.createElement('div'), status = document.createElement('span'), retry = document.createElement('button');
        bar.className = 'd-flex flex-wrap align-items-center gap-2 mb-2';
        status.id = 'member-family-status';status.className = 'small text-muted';
        status.setAttribute('role','status');status.setAttribute('aria-live','polite');
        retry.id = 'member-family-retry';retry.type = 'button';retry.className = 'btn btn-sm btn-outline-primary';
        retry.textContent = '목록 다시 불러오기';retry.onclick = retryMemberFamily;
        bar.append(status,retry);pane.querySelector('table')?.before(bar);
    }
    const view = memberFamilyRetry, status = document.getElementById('member-family-status'), retry = document.getElementById('member-family-retry');
    const disconnectBusy = hasPendingMemberFamilyDisconnect(view);
    if (status) status.textContent = view?.message || (disconnectBusy ? '연결 해제를 처리하는 중입니다.' : '');
    if (retry) {retry.hidden = !view;retry.disabled = false;retry.setAttribute('aria-disabled',String(view?.pending === true));}
    const tbody = document.getElementById('md-family-list');
    if (tbody) {
        tbody.inert = !!view && view.status !== 'ready';
        tbody.setAttribute('aria-busy',String(view?.pending === true));
        tbody.querySelectorAll('button').forEach(button => {
            const busy = disconnectBusy && button.dataset.familyAction === 'disconnect';
            button.disabled = (!!view && view.status !== 'ready') || busy;
            if (button.dataset.familyAction === 'disconnect') button.setAttribute('aria-busy',String(busy));
        });
    }
}
function cancelMemberFamilyRead(reset = false) {
    invalidateMemberDisconnectConfirmation();
    const request = memberFamilyRead;memberFamilyRead = null;request?.cancel();
    if (reset) {
        memberFamilyRetry = null;
        document.getElementById('md-family-list')?.replaceChildren();
    } else if (memberFamilyRetry?.pending) {
        memberFamilyRetry.pending = false;memberFamilyRetry.status = 'interrupted';
        memberFamilyRetry.message = '조회가 중단되었습니다. 목록을 다시 불러와 주세요.';
    }
    syncMemberFamilyReadUi();
}
function showMemberFamilyReadFailure(read, owner, message = '가족·단체 목록을 불러오지 못했습니다. 목록을 다시 불러와 주세요.') {
    if (!isCurrentMemberDetailRead(read) || !owner || owner !== memberDetailOwner()) return {ok:false,stale:true};
    memberFamilyRetry = {read,owner,message,pending:false,status:'failed'};
    syncMemberFamilyReadUi();
    return {ok:false};
}
function restoreMemberFamilyRetry() {
    const view = memberFamilyRetry;
    if (!view || view.owner !== memberDetailOwner() || !isCurrentMemberDetailRead(view.read)
        || view.read.memberId !== String(document.getElementById('md-uid')?.value || '')
        || !document.getElementById('memberDetailModal')?.classList.contains('show')) return;
    // Workspace refresh already checked current authority. Do not auto-retry a failed read.
    syncMemberFamilyReadUi();
}
async function retryMemberFamily() {
    const view = memberFamilyRetry;
    if (!view || view.owner !== memberDetailOwner() || !isCurrentMemberDetailRead(view.read)
        || view.read.memberId !== String(document.getElementById('md-uid')?.value || '')
        || window.frameElement?.hidden || !document.getElementById('memberDetailModal')?.classList.contains('show')) return;
    return loadMemberFamily(view.read.memberId,{verifyPermission:true});
}
function isCurrentMemberFamilyView(view = memberFamilyRetry) {
    return !!view && memberFamilyRetry === view && view.status === 'ready' && !view.pending
        && view.owner === memberDetailOwner() && isCurrentMemberDetailRead(view.read)
        && view.read.memberId === String(document.getElementById('md-uid')?.value || '')
        && !window.frameElement?.hidden && document.getElementById('memberDetailModal')?.classList.contains('show');
}
function invalidateMemberDisconnectConfirmation() {
    const intent = memberDisconnectConfirmation;
    memberDisconnectConfirmation = null;++memberDisconnectEpoch;
    if (!intent || intent.started) return;
    intent.cancelled = true;
    const modal = document.getElementById('customConfirmModal');
    const close = () => {
        if (document.getElementById('btnConfirmYes') === intent.button && modal?.classList.contains('show'))
            bootstrap.Modal.getInstance(modal)?.hide();
    };
    if (modal?.dataset.adminMemberModalOpening === '1') modal.addEventListener('shown.bs.modal',close,{once:true});
    else close();
}
document.getElementById('md-family-list')?.addEventListener('click',event => {
    const button = event.target.closest?.('[data-family-action]'), view = memberFamilyRetry;
    if (!button || button.disabled || !isCurrentMemberFamilyView(view)) return;
    const row = view.rows?.[Number(button.dataset.familyIndex)];
    if (!row) return;
    if (button.dataset.familyAction === 'detail') void openMemberDetail(row.member.id);
    else if (button.dataset.familyAction === 'disconnect') confirmDisconnectManagedMember(row.managedId,row.member.name,row.member.member_type,row.managerId);
});
window.addEventListener('beforeunload',event => {
    if (memberDisconnectPending.size) {event.preventDefault();event.returnValue = '';}
});
document.getElementById('childRegisterModal')?.addEventListener('input', () => {
    if (memberChildState) ++memberChildState.revision;
    retainMemberChildDraft();
});
document.getElementById('childRegisterModal')?.addEventListener('change', () => {
    if (memberChildState) ++memberChildState.revision;
    retainMemberChildDraft();
});
document.getElementById('childRegisterModal')?.addEventListener('hide.bs.modal', event => {
    if (memberChildSaving) { event.preventDefault(); return; }
    retainMemberChildDraft();
    if (memberChildState) ++memberChildState.revision;
});

function memberCreateSnapshot() {
    return JSON.stringify(memberCreateFields().map(node => [node.id,node.type === 'checkbox' ? node.checked : node.value]));
}

function hasMemberCreateDraft() {
    const owner = memberDetailOwner();
    return !!owner && memberCreateState?.owner === owner && memberCreateSnapshot() !== memberCreateState.baseline;
}

function syncMemberCreateDraftButton() {
    const button = document.getElementById('member-create-discard');
    if (button) button.disabled = memberCreateSaving || !memberCreateState
        || memberCreateSnapshot() === memberCreateState.baseline;
}

function discardMemberCreateDraft() {
    const state = memberCreateState;
    if (memberCreateSaving || !state || state.owner !== memberDetailOwner()) return;
    const submitted = memberCreateSnapshot();
    const editor = document.getElementById('memberCreateModal');
    const origin = document.activeElement;
    document.getElementById('customConfirmModal')?.addEventListener('hidden.bs.modal', () => {
        requestAnimationFrame(() => {
            if (memberCreateSaving || memberCreateState !== state || state.owner !== memberDetailOwner()
                || window.frameElement?.hidden || document.getElementById('main-system')?.classList.contains('hidden')
                || !editor?.classList.contains('show') || editor.hasAttribute('inert')
                || getOpenAdminMemberModals().at(-1) !== editor) return;
            const visible = node => node?.isConnected && !node.disabled && node.getClientRects().length;
            const target = editor.contains(origin) && visible(origin) ? origin
                : Array.from(editor.querySelectorAll('input:not([type="hidden"]),select,textarea,button')).find(visible);
            (target || editor).focus({preventScroll:true});
        });
    }, {once:true});
    myConfirm('이 초안을 버릴까요?', () => {
        if (memberCreateSaving || memberCreateState !== state || state.owner !== memberDetailOwner()) return;
        if (memberCreateSnapshot() !== submitted) return myAlert('입력 내용이 바뀌었습니다. 다시 확인해 주세요.', 'warning');
        resetMemberCreateForm();
        state.baseline = memberCreateSnapshot();
        memberCreateFields().forEach(node => window.ErpWorkspaceResume?.checkpoint(node));
        syncMemberCreateDraftButton();
    });
}

function bindMemberCreateModalKeyboard() {
    const editor = document.getElementById('memberCreateModal');
    if (!editor || editor.dataset.keyboardBound === '1') return;
    editor.dataset.keyboardBound = '1';
    editor.addEventListener('keydown', event => {
        if (event.key !== 'Tab' || !editor.classList.contains('show') || editor.hasAttribute('inert')
            || getOpenAdminMemberModals().at(-1) !== editor) return;
        const controls = Array.from(editor.querySelectorAll('button,input:not([type="hidden"]),select,textarea,a[href],[tabindex]'))
            .filter(node => !node.disabled && node.tabIndex >= 0 && node.getClientRects().length);
        const first = controls[0], last = controls.at(-1), active = document.activeElement;
        if (!first || (event.shiftKey ? active === first || active === editor : active === last || active === editor)) {
            event.preventDefault();
            (event.shiftKey ? last : first)?.focus({preventScroll:true});
        }
    });
}
bindMemberCreateModalKeyboard();

function bindMemberDetailModalKeyboard() {
    const editor = document.getElementById('memberDetailModal');
    if (!editor || editor.dataset.detailKeyboardBound === '1') return;
    editor.dataset.detailKeyboardBound = '1';
    for (const root of [editor,document.getElementById('customConfirmModal')].filter(Boolean)) root.addEventListener('keydown',event => {
        if (root !== editor && (!memberDisconnectConfirmation
            || memberDisconnectConfirmation.button !== document.getElementById('btnConfirmYes'))) return;
        if (event.key !== 'Tab' || event.isComposing || event.altKey || event.ctrlKey || event.metaKey
            || !root.classList.contains('show') || root.hasAttribute('inert') || window.frameElement?.hidden
            || getOpenAdminMemberModals().at(-1) !== root || window.CoopDialog?.hasPending?.()
            || [...document.querySelectorAll('dialog[open]')].some(dialog => !dialog.contains(editor))) return;
        const controls = [...root.querySelectorAll('button,a[href],input:not([type="hidden"]),select,textarea,[tabindex],[contenteditable="true"]')]
            .filter(node => !node.matches(':disabled') && node.tabIndex >= 0 && !node.closest('[inert],[hidden]')
                && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden');
        const first = controls[0], last = controls.at(-1), active = document.activeElement;
        if (!first || (event.shiftKey ? active === first || active === root : active === last || active === root)) {
            event.preventDefault();
            (event.shiftKey ? last : first)?.focus();
            if (!first) root.focus({preventScroll:true});
        }
    },true);
}
bindMemberDetailModalKeyboard();

function retainMemberConsultEdit() {
    const state = memberConsultState;
    if (!state || state.owner !== memberDetailOwner() || state.member !== String(g_current_member_id || '')) return;
    const value = document.getElementById('md-consult-input')?.value || '';
    if (value) memberConsultDrafts.set(state.key, value);
    else memberConsultDrafts.delete(state.key);
}

function initializeMemberConsultEdit(owner, member) {
    const key = JSON.stringify([owner,String(member)]);
    memberConsultState = {key,owner,member:String(member)};
    document.getElementById('md-consult-input').value = memberConsultDrafts.get(key) || '';
    const button = document.getElementById('member-consult-submit');
    if (button) button.disabled = memberConsultPending.has(key);
}

function syncMemberConsultReadUi() {
    const view = memberConsultReadView;
    const status = document.getElementById('md-consult-status');
    const retry = document.getElementById('md-consult-retry');
    if (status) status.textContent = view?.message || '';
    if (retry) {
        retry.hidden = !view || view.status === 'unavailable';
        retry.setAttribute('aria-disabled', String(view?.status === 'loading'));
    }
    document.getElementById('md-consult-list')?.setAttribute('aria-busy', String(view?.status === 'loading'));
}

function cancelMemberConsultRead(reset = false) {
    const request = memberConsultRead;
    memberConsultRead = null;
    request?.cancel();
    if (reset) {
        memberConsultReadView = null;
        document.getElementById('md-consult-list')?.replaceChildren();
    } else if (memberConsultReadView?.status === 'loading') {
        memberConsultReadView.status = 'interrupted';
        memberConsultReadView.message = '조회가 중단되었습니다. 다시 확인해 주세요.';
    }
    syncMemberConsultReadUi();
}

function retryMemberConsultRead() {
    const view = memberConsultReadView;
    if (!view || view.owner !== memberDetailOwner() || view.member !== String(g_current_member_id || '')
        || !document.getElementById('memberDetailModal')?.classList.contains('show') || window.frameElement?.hidden) return;
    return loadConsultLogs(view.member);
}

document.getElementById('md-consult-input')?.addEventListener('input', retainMemberConsultEdit);
document.getElementById('memberCreateModal')?.addEventListener('input', syncMemberCreateDraftButton);
document.getElementById('memberCreateModal')?.addEventListener('change', syncMemberCreateDraftButton);
document.getElementById('memberCreateModal')?.addEventListener('hide.bs.modal', event => {
    if (memberCreateSaving) event.preventDefault();
});

function memberDetailOwner() {
    const auth = String(adminCertificateAuthId || '');
    const coop = String(g_adminMemberRuntime?.coop_id || '');
    const allowed = auth && coop && g_adminMemberRuntime?.is_active !== false
        && canAccessAdminMemberTab('members');
    const owner = allowed ? JSON.stringify([auth, coop]) : '';
    if (owner !== memberDetailDraftOwner) {
        clearMemberDetailEdits();
        memberDetailDraftOwner = owner;
    }
    return owner;
}

function memberDetailFields() {
    return Array.from(document.querySelectorAll('#md-tab-basic input,#md-tab-basic select,#md-tab-basic textarea'))
        .filter(node => node.type !== 'file' && (node.id || node.type === 'checkbox')
            && !node.closest('#md-notification-status,#md-child-direct,#md-guardian'));
}

function memberDetailSnapshot() {
    return memberDetailFields().map(node => [node.id || 'badge:' + node.value,
        node.type === 'checkbox' ? node.checked : node.value]);
}

function applyMemberDetailSnapshot(values) {
    const snapshot = new Map(values);
    for (const node of memberDetailFields()) {
        const key = node.id || 'badge:' + node.value;
        if (!snapshot.has(key)) continue;
        if (node.type === 'checkbox') node.checked = snapshot.get(key) === true;
        else node.value = snapshot.get(key);
    }
}

function isCurrentMemberDetailEditor(state = memberDetailEditState) {
    const owner = memberDetailOwner();
    return !!state && memberDetailEditState === state && !!owner
        && state.owner === owner && state.member === String(g_current_member_id || '');
}

function retainMemberDetailEdit() {
    const state = memberDetailEditState;
    if (!isCurrentMemberDetailEditor(state) || memberDetailSaving) return;
    const current = memberDetailSnapshot();
    if (state.editing && JSON.stringify(current) !== JSON.stringify(state.baseline)) {
        memberDetailDrafts.set(state.key, {current, baseline:state.baseline, server:state.server,
            badgeExpected:state.badgeExpected, badgeTouched:state.badgeTouched});
    } else memberDetailDrafts.delete(state.key);
    syncMemberBasicActions();
}

function memberBasicHasChanges(state = memberDetailEditState) {
    return isCurrentMemberDetailEditor(state) && state.editing
        && JSON.stringify(memberDetailSnapshot()) !== JSON.stringify(state.baseline);
}

function syncMemberBasicActions() {
    const state = memberDetailEditState;
    const current = isCurrentMemberDetailEditor(state);
    const basic = document.getElementById('md-tab-basic')?.classList.contains('active');
    const bar = document.getElementById('btn-save-group');
    if (bar) bar.style.display = current && state.editing && basic ? 'flex' : 'none';
    const dirty = current && memberBasicHasChanges(state);
    for (const id of ['member-basic-save','member-basic-discard']) {
        const button = document.getElementById(id);
        if (button) button.disabled = !dirty || memberDetailSaving;
    }
    const status = document.getElementById('member-basic-draft-status');
    const message = memberDetailSaving ? '저장 중…' : dirty ? '저장하지 않은 변경사항' : '변경사항 없음';
    if (status && status.textContent !== message) status.textContent = message;
}

function memberBasicAction() {
    const state = memberDetailEditState;
    if (memberDetailSaving || state?.confirming || !memberBasicHasChanges(state)
        || window.frameElement?.hidden || !document.getElementById('memberDetailModal')?.classList.contains('show')) return null;
    return {state, revision:++state.actionRevision, detail:g_member_detail_revision,
        snapshot:JSON.stringify(memberDetailSnapshot())};
}

function isCurrentMemberBasicAction(action) {
    return !!action && !memberDetailSaving && isCurrentMemberDetailEditor(action.state) && action.state.editing
        && action.revision === action.state.actionRevision && action.detail === g_member_detail_revision
        && action.snapshot === JSON.stringify(memberDetailSnapshot()) && !window.frameElement?.hidden
        && document.getElementById('memberDetailModal')?.classList.contains('show');
}

function confirmMemberBasicAction(message, action, callback) {
    if (typeof window.CoopDialog?.confirm !== 'function') {
        myAlert('확인창을 준비하지 못했습니다. 작성한 내용은 유지됩니다. 다시 시도해 주세요.', 'warning');
        return;
    }
    action.state.confirming = action;
    void window.CoopDialog.confirm(message).then(accepted => {
        if (accepted && isCurrentMemberBasicAction(action)) return callback();
    }).catch(error => {
        if (isCurrentMemberDetailEditor(action.state)) myAlert('저장을 준비하지 못했습니다. 작성한 내용을 확인하고 다시 시도해 주세요.', 'warning');
        CoopSafeLog.error('[erp/admin_member] basic confirmation failed', error);
    }).finally(() => {
        if (action.state.confirming === action) action.state.confirming = null;
    });
}

function discardMemberBasicDraft() {
    const action = memberBasicAction();
    if (!action) return;
    confirmMemberBasicAction('이 조합원의 정보 수정 초안을 버릴까요?', action, () => {
        if (!isCurrentMemberBasicAction(action)) return;
        cancelMemberBasicEdit();
    });
}

for (const event of ['input','change']) document.getElementById('md-tab-basic')?.addEventListener(event, event => {
    if (!memberDetailFields().includes(event.target)) return;
    if (memberDetailEditState && event.target.closest('#member-badge-checkboxes')
        && !isAdminAutoManagedBadge(event.target.value)) memberDetailEditState.badgeTouched = true;
    if (memberDetailEditState) ++memberDetailEditState.actionRevision;
    retainMemberDetailEdit();
});
document.getElementById('memberDetailTab')?.addEventListener('shown.bs.tab', () => {
    if (memberDetailEditState) ++memberDetailEditState.actionRevision;
    syncMemberBasicActions();
});

function initializeMemberDetailEdit(owner, member) {
    if (!owner || owner !== memberDetailOwner()) return;
    const key = JSON.stringify([owner, String(member)]);
    const state = {key, owner, member:String(member), baseline:memberDetailSnapshot(), server:{...g_current_member_row}, editing:true, actionRevision:0,
        badgeExpected:memberManualBadgeSelection(), badgeTouched:false};
    memberDetailEditState = state;
    const draft = memberDetailDrafts.get(key);
    if (draft) {
        state.baseline = draft.baseline || state.baseline;
        state.server = draft.server || state.server;
        state.badgeExpected = draft.badgeExpected || state.badgeExpected;
        state.badgeTouched = draft.badgeTouched === true;
        applyMemberDetailSnapshot(draft.current);
    }
    toggleEditMode(true);
}

function cancelMemberBasicEdit() {
    const state = memberDetailEditState;
    if (memberDetailSaving || !isCurrentMemberDetailEditor(state)) return;
    applyMemberDetailSnapshot(state.baseline);
    state.badgeTouched = false;
    MemberInformation.renderBankAccountStatus(document.getElementById('md-bank-entered'),
        {account_num_display:new Map(state.baseline).get('md-bank-account') || ''});
    memberDetailDrafts.delete(state.key);
    ++state.actionRevision;
    toggleEditMode(true);
    memberDetailFields().forEach(node => window.ErpWorkspaceResume?.checkpoint(node));
}

function memberBasicPatch(state, updates) {
    const old = new Map(state.baseline), now = new Map(memberDetailSnapshot());
    const changes = {}, expected = {member_type:state.server.member_type || '개인'};
    const fields = {name:['md-name','p_name'],phone:['md-phone','p_phone'],email:['md-email','p_email'],
        bank_name:['md-bank-name','p_bank_name'],account_holder:['md-bank-owner','p_bank_owner'],status:['md-status','p_status'],
        member_type:['md-type','p_member_type'],admin_memo:['md-memo','p_admin_memo'],corp_number:['md-corp-num','p_corp_number'],
        business_number:['md-biz-num','p_business_number'],representative_name:['md-representative-name','p_representative_name'],
        contact_name:['md-contact-name','p_contact_name'],contact_position:['md-contact-position','p_contact_position'],
        preferred_name:['md-preferred-name','p_preferred_name'],preferred_name_position:['md-preferred-name-position','p_preferred_name_position']};
    for (const [key,[id,param]] of Object.entries(fields)) {
        if (now.get(id) !== old.get(id)) { changes[key]=updates[param];expected[key]=state.server[key] ?? null; }
    }
    if (['md-addr','md-addr-detail'].some(id=>now.get(id)!==old.get(id))) {
        changes.address=updates.p_address;expected.address=state.server.address ?? null;
    }
    for (const key of ['join_date','join_category']) if (Object.hasOwn(updates.p_join_details,key)) {
        changes[key]=updates.p_join_details[key];expected[key]=state.server[key] ?? null;
    }
    for (const [key,param] of [['bank_account','p_bank_account'],['rrn','p_rrn']]) if (updates[param]?.trim() && !updates[param].includes('*')) {
        changes[key]=updates[param];expected.updated_at=state.server.updated_at ?? null;
    }
    if (Object.hasOwn(changes,'member_type')) for (const key of ['representative_name','contact_name','contact_position','preferred_name','preferred_name_position']) expected[key]=state.server[key] ?? null;
    return {p_id:updates.p_id,p_changes:changes,p_expected:expected};
}

function memberManualBadgeSelection() {
    return Array.from(document.querySelectorAll('#member-badge-checkboxes input[type="checkbox"]:checked'))
        .filter(node => !isAdminAutoManagedBadge(node.value))
        .map(node => String(g_badges.find(b => b.code === node.value)?.id || '')).filter(Boolean).sort();
}

function memberManualBadgePatch(state) {
    const container = document.getElementById('member-badge-checkboxes');
    if (!state.badgeTouched) return null;
    const selected = memberManualBadgeSelection();
    if (JSON.stringify(selected) !== JSON.stringify(state.badgeExpected)
        && (!canManageAdminMemberIndividualBadges() || isAdminMemberSiteProfile()
            || container?.dataset.readReady !== '1' || !container.querySelector('input[type="checkbox"]'))) {
        throw new Error('배지 목록을 확인하지 못했습니다. 작성한 내용은 유지됩니다. 창을 닫았다 다시 열어 배지를 확인해 주세요.');
    }
    return JSON.stringify(selected) === JSON.stringify(state.badgeExpected) ? null
        : {p_member_uid:state.member, p_badge_ids:selected, p_expected_badge_ids:state.badgeExpected};
}

function memberBasicServerSnapshot(submitted, member) {
    const fields = {'md-name':'name','md-phone':'phone','md-email':'email','md-email-original':'email','md-status':'status',
        'md-type':'member_type','md-addr':'address','md-memo':'admin_memo','md-bank-name':'bank_name','md-bank-owner':'account_holder',
        'md-bank-account':'account_num_display','md-corp-num':'corp_number','md-biz-num':'business_number','md-representative-name':'representative_name',
        'md-contact-name':'contact_name','md-contact-position':'contact_position','md-preferred-name':'preferred_name',
        'md-preferred-name-position':'preferred_name_position','md-join-date':'join_date','md-join-category':'join_category'};
    return submitted.map(([key,value])=>[key,key==='md-rrn'||key==='md-addr-detail'?'':fields[key]
        ? String(member[fields[key]] ?? (key==='md-preferred-name-position'?'before':'')) : value]);
}

function showMemberBasicResult(message, state, action, conflict = null) {
    if (!isCurrentMemberDetailEditor(state) || action.detail!==g_member_detail_revision || action.revision!==state.actionRevision
        || window.frameElement?.hidden || !document.getElementById('memberDetailModal')?.classList.contains('show')) return;
    const status=document.getElementById('member-basic-draft-status');
    if (status) status.textContent=message.split('\n')[0];
    const active=document.activeElement;
    // A newer input owns its caret. Keep the result inline instead of opening a dialog over it.
    if (active?.matches('input,textarea,select,[contenteditable="true"]')) return;
    if (!conflict) { void window.CoopDialog?.alert(message,{title:'저장 결과'});return; }
    if (typeof window.CoopDialog?.confirm !== 'function') return;
    const review={...action,snapshot:JSON.stringify(memberDetailSnapshot())};state.confirming=review;
    void window.CoopDialog?.confirm(message+'\n\n최신 저장값을 기준으로 검토를 이어갈까요? 작성한 내용은 유지되며, 다시 저장을 눌러야 반영됩니다.',{title:'변경 내용 확인',confirmText:'검토 이어가기'})
        .then(accepted=>{
            if (!accepted || !isCurrentMemberBasicAction(review)) return;
            if (conflict.badges) {
                const ids = new Set(conflict.manual_badge_ids.map(String));
                const nodes = new Map(Array.from(document.querySelectorAll('#member-badge-checkboxes input')).map(n=>[n.id||'badge:'+n.value,n]));
                state.baseline = state.baseline.map(([key,value])=>{
                    const node=nodes.get(key), badge=node && g_badges.find(b=>b.code===node.value);
                    return [key,badge&&!isAdminAutoManagedBadge(badge.code)?ids.has(String(badge.id)):value];
                });
                state.badgeExpected = Array.from(ids).sort();
                ++state.actionRevision;retainMemberDetailEdit();return;
            }
            const old=new Map(state.baseline), current=memberDetailSnapshot();
            const baseline=memberBasicServerSnapshot(state.baseline,conflict.member);
            const sent=new Map(current), fresh=new Map(baseline);
            // Only untouched fields adopt the newest values; every actual draft stays as written.
            applyMemberDetailSnapshot(current.map(([key,value])=>[key,value===old.get(key)?fresh.get(key):sent.get(key)]));
            state.baseline=baseline;state.server={...conflict.member};
            Object.assign(g_current_member_row||{},conflict.member,{account_number:conflict.member.account_num_display||null});
            ++state.actionRevision;retainMemberDetailEdit();
        }).catch(error=>CoopSafeLog.error('[erp/admin_member] conflict review failed',error))
        .finally(()=>{if(state.confirming===review)state.confirming=null;});
}

function acceptMemberBasicSave(state, submitted, updates, includeBadges = false, savedJoinDetails = null) {
    if (!isCurrentMemberDetailEditor(state)) return;
    if (savedJoinDetails?.member) {
        const old=new Map(state.baseline), sent=new Map(submitted), fresh=memberBasicServerSnapshot(submitted,savedJoinDetails.member);
        const badgeKeys=new Set(Array.from(document.querySelectorAll('#member-badge-checkboxes input')).map(n=>n.id||'badge:'+n.value));
        state.baseline=fresh.map(([key,value])=>[key,!includeBadges&&badgeKeys.has(key)?old.get(key):value]);
        const accepted=new Map(fresh);
        applyMemberDetailSnapshot(memberDetailSnapshot().map(([key,value])=>[key,value===sent.get(key)?accepted.get(key):value]));
        state.server={...savedJoinDetails.member};
        Object.assign(g_current_member_row||{},savedJoinDetails.member,{account_number:savedJoinDetails.member.account_num_display||null});
        MemberInformation.renderBankAccountStatus(document.getElementById('md-bank-entered'),savedJoinDetails.member);
        return;
    }
    const old = new Map(state.baseline);
    const savedEmail = updates.p_email || old.get('md-email-original') || '';
    const joinValue = (key, input) => savedJoinDetails && Object.prototype.hasOwnProperty.call(savedJoinDetails, key)
        ? String(savedJoinDetails[key] || '') : String(updates.p_join_details?.[key] || old.get(input) || '');
    const savedJoinDate = joinValue('join_date', 'md-join-date');
    const savedJoinCategory = joinValue('join_category', 'md-join-category');
    const account = String(updates.p_bank_account || '').replace(/[\s-]/g, '');
    const mask = updates.p_bank_account
        ? (/^[0-9]{8,30}$/.test(account) ? '****' + account.slice(-4) : '****')
        : (old.get('md-bank-account') || '');
    const badgeIds = new Set(Array.from(document.querySelectorAll('#member-badge-checkboxes input')).map(n => n.id || 'badge:' + n.value));
    state.baseline = submitted.map(([key,value]) => [key,
        key === 'md-bank-account' ? mask : key === 'md-rrn' ? ''
        : (key === 'md-email' || key === 'md-email-original') ? savedEmail
        : key === 'md-join-date' ? savedJoinDate : key === 'md-join-category' ? savedJoinCategory
        : (!includeBadges && badgeIds.has(key) ? old.get(key) : value)]);
    const sent = new Map(submitted);
    const current = memberDetailSnapshot().map(([key,value]) => [key, value !== sent.get(key) ? value :
        key === 'md-bank-account' ? mask : key === 'md-rrn' ? ''
        : (key === 'md-email' || key === 'md-email-original') ? savedEmail
        : key === 'md-join-date' ? savedJoinDate : key === 'md-join-category' ? savedJoinCategory : value]);
    applyMemberDetailSnapshot(current);
    MemberInformation.renderBankAccountStatus(document.getElementById('md-bank-entered'), {account_num_display:mask});
    // Keep the authorized local row consistent until its usual list refresh completes.
    const fields = {name:'p_name',phone:'p_phone',email:'p_email',address:'p_address',bank_name:'p_bank_name',
        account_holder:'p_bank_owner',status:'p_status',member_type:'p_member_type',admin_memo:'p_admin_memo',
        corp_number:'p_corp_number',business_number:'p_business_number',representative_name:'p_representative_name',
        contact_name:'p_contact_name',contact_position:'p_contact_position',preferred_name:'p_preferred_name',preferred_name_position:'p_preferred_name_position'};
    if (g_current_member_row) {
        for (const [key,param] of Object.entries(fields)) g_current_member_row[key] = key === 'email' ? (savedEmail || null) : updates[param];
        g_current_member_row.account_number = mask || null;
        g_current_member_row.account_num_display = mask || null;
        g_current_member_row.join_date = savedJoinDate || null;
        g_current_member_row.join_category = savedJoinCategory || null;
    }
}

window.addEventListener('beforeunload', event => {
    retainMemberDetailEdit();
    retainMemberConsultEdit();
    retainMemberChildDraft();
    captureMemberFundDraft();
    if (memberDetailOwner() && (memberFundDrafts.size || memberFundState?.busy || memberFundState?.uncertain || memberDetailSaving || memberDetailDrafts.size || memberConsultDrafts.size
        || memberConsultPending.size || memberCreateSaving || hasMemberCreateDraft() || memberChildSaving || memberChildDrafts.size
        || hasDonationGrantDraft() || hasDonationBatchDraft() || (typeof hasMemberImportDraft === 'function' && hasMemberImportDraft()))) {
        event.preventDefault();
        event.returnValue = '';
    }
});
let g_member_detail_revision = 0;
let g_member_detail_loading = false;
const g_member_detail_requests = {};
const g_member_fund_status = {};

function beginMemberDetailRead(section, memberId = g_current_member_id) {
    const target = String(memberId || '');
    if (target !== String(g_current_member_id || '')) {
        return { section, request: null, revision: g_member_detail_revision, memberId: target };
    }
    const request = (g_member_detail_requests[section] || 0) + 1;
    g_member_detail_requests[section] = request;
    return { section, request, revision: g_member_detail_revision, memberId: target };
}

function isCurrentMemberDetailRead(read) {
    return read.request !== null && read.revision === g_member_detail_revision
        && read.request === g_member_detail_requests[read.section]
        && read.memberId === String(g_current_member_id || '');
}

function setMemberDetailReadBusy(busy) {
    const modal = document.getElementById('memberDetailModal');
    if (!modal) return;
    modal.setAttribute('aria-busy', String(busy));
    modal.querySelectorAll('.modal-body,.modal-footer').forEach(el => { el.inert = busy; });
}

let memberReferralDetailView=null,memberReferralDetailLoad=null,memberReferralUpdated=false;
function memberReferralDetailScope(){
    const modal=document.getElementById('memberDetailModal');
    if(!canManageHcrecReferralWorkspace()||document.hidden||window.frameElement?.hidden||
       !modal?.classList.contains('show')||!document.getElementById('md-tab-basic')?.classList.contains('active')||
       modal.getAttribute('aria-busy')==='true')return null;
    return {owner:referralWorkspaceScope(),member:String(g_current_member_id||'')};
}
function clearMemberReferralDetail(){
    memberReferralDetailLoad=null;
    memberReferralDetailView?.clear();
    const panel=document.getElementById('member-referral-detail');
    if(panel)panel.hidden=true;
}
async function openMemberReferralDetail(){
    const current=memberReferralDetailScope(),panel=document.getElementById('member-referral-detail');
    if(!current?.member||!panel||memberReferralDetailLoad)return;
    if(memberReferralDetailView){memberReferralDetailView.enter();return;}
    const attempt=memberReferralDetailLoad={...current},revision=g_member_detail_revision;
    const owns=()=>{const now=memberReferralDetailScope();return memberReferralDetailLoad===attempt&&g_member_detail_revision===revision&&
        now?.owner===attempt.owner&&now.member===attempt.member;};
    panel.hidden=false;panel.querySelector('[data-rd="reload"]').hidden=true;
    panel.querySelector('[data-rd="status"]').textContent='추천인 정보를 불러오고 있어요.';
    try{
        const view=await window.AdminMemberAssets.ensureMemberReferralDetail();
        if(!owns())return;
        memberReferralDetailView=view.mount({client:_supabase,section:panel,scope:memberReferralDetailScope,
          onChanged:owner=>{if(owner===hcrecReferralWorkspaceOwner()){memberReferralUpdated=true;
            if(!document.getElementById('memberDetailModal')?.classList.contains('show'))refreshMemberReferralWorkspace();}}});
        memberReferralDetailView.enter();
    }catch(_){if(owns()){
        panel.querySelector('[data-rd="status"]').textContent='추천인 정보를 불러오지 못했어요.';
        panel.querySelector('[data-rd="reload"]').hidden=false;
    }}finally{if(memberReferralDetailLoad===attempt)memberReferralDetailLoad=null;}
}
function refreshMemberReferralWorkspace(){
    if(!memberReferralUpdated)return;
    memberReferralUpdated=false;
    if(hcrecReferralWorkspaceOwner())hcrecReferralView?.refresh();
}
document.getElementById('memberDetailModal')?.addEventListener('hidden.bs.modal',refreshMemberReferralWorkspace);
document.getElementById('memberDetailModal')?.addEventListener('shown.bs.modal',()=>void openMemberReferralDetail());
document.querySelector('#memberDetailTab [data-bs-target="#md-tab-basic"]')?.addEventListener('shown.bs.tab',()=>void openMemberReferralDetail());
document.querySelector('#memberDetailTab [data-bs-target="#md-tab-basic"]')?.addEventListener('hide.bs.tab',clearMemberReferralDetail);
document.getElementById('memberDetailModal')?.addEventListener('hide.bs.modal', event => {
    if (memberDetailSaving || memberFundState?.busy || memberChildSaving) { event.preventDefault(); return; }
    clearMemberReferralDetail();
    invalidateMemberRelationSearches();
    retainMemberChildDraft();
    if (memberChildState) ++memberChildState.revision;
    captureMemberFundDraft();
    retainMemberDetailEdit();
    retainMemberConsultEdit();
    cancelMemberConsultRead();
    cancelMemberFamilyRead();
    window.MemberNotificationAdmin?.clearDetail();
    window.ContributionCertPreview?.clear();
    ++g_member_detail_revision;
    setMemberDetailReadBusy(false);
    if (g_member_detail_loading) {
        g_member_detail_loading = false;
        if (typeof showLoading === 'function') showLoading(false);
    }
});

function normalizeAdminMemberRow(row, totalCapital) {
    if (!row) return null;

    return {
        ...row,
        total_capital: Number(totalCapital || row.total_capital || 0),
        account_number: MemberInformation.bankAccountDisplay(row) || null,
        birth_date: row.birth_date || null
    };
}

function getAdminMemberDisplayName(member) {
    const name = String(member?.name || '').trim();
    const preferredName = String(member?.preferred_name || '').trim();
    if (!preferredName || String(member?.member_type || '').includes('단체')) return name;
    return member?.preferred_name_position === 'after'
        ? `${name} ${preferredName}`.trim()
        : `${preferredName} ${name}`.trim();
}

function findCachedAdminMember(id) {
    const safeId = String(id || '').trim();
    if (!safeId || !Array.isArray(g_members)) return null;

    return g_members.find(x => String(x.id || x.member_uid || x.uid || '') === safeId)
        || g_members.find(x => String(x.member_id || '') === safeId)
        || null;
}

function upsertCachedAdminMember(row) {
    if (!row) return null;
    if (!Array.isArray(g_members)) g_members = [];

    const rowUid = String(row.id || row.member_uid || row.uid || '');
    const rowMemberId = String(row.member_id || '');
    const existingIndex = g_members.findIndex(x => {
        const xUid = String(x.id || x.member_uid || x.uid || '');
        const xMemberId = String(x.member_id || '');
        return (rowUid && xUid === rowUid) || (rowMemberId && xMemberId === rowMemberId);
    });

    if (existingIndex >= 0) {
        g_members[existingIndex] = { ...g_members[existingIndex], ...row };
        return g_members[existingIndex];
    }

    g_members.push(row);
    return row;
}

function syncMemberDetailTypeLayout() {
    const typeStr = document.getElementById('md-type')?.value || '개인';
    const isGroup = String(typeStr).includes('단체');
    const areaInd = document.getElementById('area-individual');
    const areaGrp = document.getElementById('area-group');
    const isEdit = isCurrentMemberDetailEditor() && memberDetailEditState.editing && !memberDetailSaving;

    if (areaInd) areaInd.style.display = isGroup ? 'none' : 'block';
    if (areaGrp) areaGrp.style.display = isGroup ? 'block' : 'none';

    const nameLabel = document.getElementById('md-name-label');
    const phoneLabel = document.getElementById('md-phone-label');
    const emailLabel = document.getElementById('md-email-label');
    if (nameLabel) nameLabel.textContent = isGroup ? '단체명' : '이름(입금·세무 기준)';
    if (phoneLabel) phoneLabel.textContent = isGroup ? '담당자 연락처' : '연락처';
    if (emailLabel) emailLabel.textContent = isGroup ? '담당자 이메일' : '이메일';

    const preferredNameGroup = document.getElementById('md-preferred-name-group');
    const preferredPositionGroup = document.getElementById('md-preferred-position-group');
    if (preferredNameGroup) preferredNameGroup.style.display = isGroup ? 'none' : '';
    if (preferredPositionGroup) preferredPositionGroup.style.display = isGroup ? 'none' : '';

    ['md-corp-num', 'md-biz-num'].forEach(id => {
        const input = document.getElementById(id);
        if (!input) return;
        input.disabled = !(isGroup && isEdit);
        input.classList.toggle('bg-light', !isGroup || !isEdit);
    });
}

async function resolveMemberAccountManagerLabel(member) {
    if (!member?.manager_id) return '미연결';

    if (member.manager_name || member.manager_member_id) {
        const name = member.manager_name || '이름 없음';
        const memberId = member.manager_member_id ? ` (${member.manager_member_id})` : '';
        return `${name}${memberId}`;
    }

    try {
        const { data, error } = await scopeAdminTenant(_supabase
            .from('coop_members')
            .select('id, name, member_id'))
            .eq('id', member.manager_id)
            .maybeSingle();
        if (error) throw error;
        if (!data) return '연결 계정 확인 불가';
        return `${data.name || '이름 없음'}${data.member_id ? ` (${data.member_id})` : ''}`;
    } catch (error) {
        CoopSafeLog.error("단체 계정 관리자 조회 실패:", error);
        return '연결 계정 확인 실패';
    }
}

function fetchAdminMemberCapitalRows(memberTextId) {
    const safeMemberTextId = String(memberTextId || '').trim();
    if (!safeMemberTextId || ['ID없음', '-'].includes(safeMemberTextId)) {
        return Promise.resolve({ data: [], error: null });
    }

    if (isAdminMemberSiteProfile()) {
        return _supabase.rpc('admin_list_member_capital_secure', {
            p_member_text_id: safeMemberTextId
        });
    }

    return _supabase
        .from('ref_members')
        .select('*')
        .eq('member_id', safeMemberTextId)
        .order('deposit_date', { ascending: false });
} // End of fetchAdminMemberCapitalRows

async function fetchAdminMemberDetailRow(id) {
    const safeId = String(id || '').trim();
    if (!safeId) return null;

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(safeId);
    let q = scopeAdminTenant(_supabase
        .from('coop_members')
        .select(ADMIN_MEMBER_SELECT_COLUMNS));

    q = isUuid ? q.eq('id', safeId) : q.eq('member_id', safeId);

    const { data, error } = await q.maybeSingle();
    if (error) {
        CoopSafeLog.error("조합원 상세 직접 조회 실패:", error);
        throw error;
    }
    if (!data) return null;

    let totalCapital = Number(data.total_capital || 0);
    const memberUid = data.id || data.member_uid || data.uid || null;
    if (isAdminMemberSiteProfile() && data.member_id) {
        const { data: capitalRows, error: capitalError } = await fetchAdminMemberCapitalRows(data.member_id);
        if (!capitalError) {
            totalCapital = calculateMemberFundTotal(capitalRows);
        } else {
            CoopSafeLog.error("조합원 상세 출자금 보안 조회 실패:", capitalError);
        }
    } else if (memberUid) {
        const { data: asset, error: assetError } = await _supabase
            .from('view_my_assets')
            .select('total_capital')
            .eq('member_uid', memberUid)
            .maybeSingle();

        if (!assetError && asset) {
            totalCapital = Number(asset.total_capital || 0);
        } else if (assetError) {
            CoopSafeLog.error("조합원 상세 출자금 직접 조회 실패:", assetError);
        }
    }

    return normalizeAdminMemberRow(data, totalCapital);
}

let adminMemberParticipationLoadedFor = null;
let adminMemberParticipationData = { events:[] };
let adminMemberParticipationActiveTab = 'EDUCATION';
let adminMemberQuizLoadedFor = null;
let adminMemberQuizData = { attempts:[] };

function adminMemberParticipationTypeLabel(type) {
    if (type === 'BOARD') return '이사회';
    if (type === 'DELEGATE_ASSEMBLY') return '대의원 총회';
    return '교육';
} // End of adminMemberParticipationTypeLabel

function adminMemberParticipationStatusLabel(status, eventType, isTarget) {
    if (status === 'ATTENDED' && eventType !== 'EDUCATION' && isTarget === false) return '배석';
    if (status === 'ATTENDED') return '참석';
    if (status === 'ABSENT') return '불참';
    if (status === 'EXCUSED') return '사유 불참';
    return '확인 전';
} // End of adminMemberParticipationStatusLabel

function adminMemberParticipationStatusClass(status, eventType, isTarget) {
    if (status === 'ATTENDED' && eventType !== 'EDUCATION' && isTarget === false) return 'admin-participation-status-observer';
    if (status === 'ATTENDED') return 'admin-participation-status-attended';
    if (status === 'ABSENT') return 'admin-participation-status-absent';
    if (status === 'EXCUSED') return 'admin-participation-status-excused';
    return 'admin-participation-status-pending';
} // End of adminMemberParticipationStatusClass

function syncAdminMemberParticipationTabs() {
    const tabMap = {
        EDUCATION: document.getElementById('md-participation-tab-education'),
        MEETING: document.getElementById('md-participation-tab-meeting'),
        QUIZ: document.getElementById('md-participation-tab-quiz')
    };
    Object.entries(tabMap).forEach(function([tabName, tabElement]) {
        const isActive = adminMemberParticipationActiveTab === tabName;
        tabElement?.classList.toggle('active', isActive);
        tabElement?.setAttribute('aria-selected', isActive ? 'true' : 'false');
        tabElement?.setAttribute('tabindex', isActive ? '0' : '-1');
    });
    document.getElementById('md-participation-list')?.setAttribute(
        'aria-labelledby',
        `md-participation-tab-${adminMemberParticipationActiveTab.toLowerCase()}`
    );
} // End of syncAdminMemberParticipationTabs

function switchAdminMemberParticipationTab(tab) {
    adminMemberParticipationActiveTab = ['EDUCATION', 'MEETING', 'QUIZ'].includes(tab) ? tab : 'EDUCATION';
    syncAdminMemberParticipationTabs();
    if (adminMemberParticipationActiveTab === 'QUIZ') {
        void loadAdminMemberQuizHistory();
        return;
    }
    renderAdminMemberParticipationHistory(adminMemberParticipationData);
} // End of switchAdminMemberParticipationTab

function reloadAdminMemberParticipationActiveTab() {
    if (adminMemberParticipationActiveTab === 'QUIZ') {
        void loadAdminMemberQuizHistory(true);
        return;
    }
    void loadAdminMemberParticipationHistory(true);
} // End of reloadAdminMemberParticipationActiveTab

function handleAdminMemberParticipationTabKeydown(event) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const tabs = [
        document.getElementById('md-participation-tab-education'),
        document.getElementById('md-participation-tab-meeting'),
        document.getElementById('md-participation-tab-quiz')
    ].filter(Boolean);
    if (!tabs.length) return;
    const currentIndex = Math.max(0, tabs.indexOf(event.currentTarget));
    const targetIndex = event.key === 'Home'
        ? 0
        : event.key === 'End'
            ? tabs.length - 1
            : (currentIndex + (event.key === 'ArrowLeft' ? -1 : 1) + tabs.length) % tabs.length;
    const targetTab = ({
        'md-participation-tab-education':'EDUCATION',
        'md-participation-tab-meeting':'MEETING',
        'md-participation-tab-quiz':'QUIZ'
    })[tabs[targetIndex]?.id] || 'EDUCATION';
    switchAdminMemberParticipationTab(targetTab);
    tabs[targetIndex]?.focus();
} // End of handleAdminMemberParticipationTabKeydown

function renderAdminMemberParticipationHistory(data) {
    const list = document.getElementById('md-participation-list');
    const summary = document.getElementById('md-participation-summary');
    const events = Array.isArray(data?.events) ? data.events : [];
    const educationEvents = events.filter(function(event) { return event.event_type === 'EDUCATION'; });
    const meetingEvents = events.filter(function(event) { return event.event_type !== 'EDUCATION'; });
    const educationAttendedCount = educationEvents.filter(function(event) { return String(event.attendance_status) === 'ATTENDED'; }).length;
    const meetingAttendedCount = meetingEvents.filter(function(event) {
        return String(event.attendance_status) === 'ATTENDED' && event.is_target !== false;
    }).length;
    const meetingObserverCount = meetingEvents.filter(function(event) {
        return String(event.attendance_status) === 'ATTENDED' && event.is_target === false;
    }).length;
    const educationCount = document.getElementById('md-participation-education-count');
    const meetingCount = document.getElementById('md-participation-meeting-count');
    if (educationCount) educationCount.textContent = `참석 ${educationAttendedCount.toLocaleString('ko-KR')}회`;
    if (meetingCount) meetingCount.textContent = `참석 ${meetingAttendedCount.toLocaleString('ko-KR')}회 · 배석 ${meetingObserverCount.toLocaleString('ko-KR')}회`;
    if (adminMemberParticipationActiveTab === 'QUIZ') {
        renderAdminMemberQuizHistory(adminMemberQuizData);
        return;
    }
    const visibleEvents = adminMemberParticipationActiveTab === 'EDUCATION' ? educationEvents : meetingEvents;
    if (summary) {
        summary.textContent = adminMemberParticipationActiveTab === 'EDUCATION'
            ? `교육 참석 ${educationAttendedCount.toLocaleString('ko-KR')}회 · 등록 ${educationEvents.length.toLocaleString('ko-KR')}건`
            : `회의 참석 ${meetingAttendedCount.toLocaleString('ko-KR')}회 · 배석 ${meetingObserverCount.toLocaleString('ko-KR')}회 · 등록 ${meetingEvents.length.toLocaleString('ko-KR')}건`;
    }
    if (!list) return;
    if (visibleEvents.length === 0) {
        list.innerHTML = `<div class="text-center text-muted py-5">등록된 ${adminMemberParticipationActiveTab === 'EDUCATION' ? '교육' : '회의'} 참여 이력이 없습니다.</div>`;
        return;
    }
    list.innerHTML = visibleEvents.map(function(event) {
        const status = String(event.attendance_status || 'PENDING');
        const timeText = event.ends_at
            ? `${formatAdminMemberKstDateTime(event.starts_at)} ~ ${formatAdminMemberKstDateTime(event.ends_at)}`
            : formatAdminMemberKstDateTime(event.starts_at);
        const signatureHtml = event.signature_required_snapshot
            ? (event.signature_signed_at
                ? `<span class="badge bg-success-subtle text-success-emphasis border">서명 완료 · ${escapeHtml(formatAdminMemberKstDateTime(event.signature_signed_at))}</span>`
                : '<span class="badge bg-warning-subtle text-warning-emphasis border">미서명</span>')
            : '';
        const educationHtml = event.event_type === 'EDUCATION'
            ? `<div class="small text-secondary mt-2">${event.instructor ? `<strong>강사</strong> ${escapeHtml(event.instructor)}<br>` : ''}${event.education_content ? `<strong>교육 내용</strong> ${escapeHtml(event.education_content)}` : ''}</div>`
            : '';
        const actualAttendeeHtml = event.actual_attendee_name
            ? `<div class="small text-secondary mt-2"><strong>단체 실제 참석자</strong> ${escapeHtml(event.actual_attendee_name)}</div>`
            : '';
        return `
            <article class="admin-participation-history-item">
                <div class="d-flex justify-content-between align-items-start gap-2">
                    <div><div class="small text-muted mb-1">${escapeHtml(adminMemberParticipationTypeLabel(event.event_type))}</div><div class="fw-bold">${escapeHtml(event.title || '-')}</div></div>
                    <span class="admin-participation-status ${adminMemberParticipationStatusClass(status, event.event_type, event.is_target)}">${adminMemberParticipationStatusLabel(status, event.event_type, event.is_target)}</span>
                </div>
                <div class="admin-participation-history-meta"><span>🗓️ ${escapeHtml(timeText)}</span><span>📍 ${escapeHtml(event.location || '-')}</span>${event.role_snapshot ? `<span>직책 ${escapeHtml(event.role_snapshot)}</span>` : ''}</div>
                ${educationHtml}${actualAttendeeHtml}${signatureHtml ? `<div class="mt-2">${signatureHtml}</div>` : ''}
            </article>`;
    }).join('');
} // End of renderAdminMemberParticipationHistory

async function loadAdminMemberParticipationHistory(forceReload = false) {
    const memberUuid = g_current_member_id;
    const list = document.getElementById('md-participation-list');
    const summary = document.getElementById('md-participation-summary');
    if (!memberUuid || !list || !summary) return;
    if (!forceReload && String(adminMemberParticipationLoadedFor) === String(memberUuid)) return;
    const read = beginMemberDetailRead('participation', memberUuid);
    summary.textContent = '불러오는 중...';
    list.innerHTML = '<div class="text-center text-muted py-5"><span class="spinner-border spinner-border-sm me-2"></span>불러오는 중...</div>';
    try {
        const { data, error } = await _supabase.rpc('participation_admin_get_member_history', { p_member_uuid:memberUuid });
        if (error) throw error;
        if (!isCurrentMemberDetailRead(read)) return;
        adminMemberParticipationLoadedFor = memberUuid;
        adminMemberParticipationData = data || { events:[] };
        renderAdminMemberParticipationHistory(adminMemberParticipationData);
    } catch (error) {
        if (!isCurrentMemberDetailRead(read)) return;
        CoopSafeLog.error("loadAdminMemberParticipationHistory failed:", error);
        summary.textContent = '조회 실패';
        list.innerHTML = `<div class="text-center text-danger py-5">${escapeHtml(error?.message || '교육·회의 참여 이력을 불러오지 못했습니다.')}</div>`;
    }
} // End of loadAdminMemberParticipationHistory

function formatAdminMemberQuizPercent(value) {
    return `${Number(value || 0).toLocaleString('ko-KR', { maximumFractionDigits:1 })}%`;
} // End of formatAdminMemberQuizPercent

function renderAdminMemberQuizHistory(data) {
    const list = document.getElementById('md-participation-list');
    const summary = document.getElementById('md-participation-summary');
    const count = document.getElementById('md-participation-quiz-count');
    if (!list || !summary) return;

    const attempts = Array.isArray(data?.attempts) ? data.attempts : [];
    const completedAttempts = Number(data?.completed_attempts || 0);
    const answerCount = Number(data?.answer_count || 0);
    const correctRate = formatAdminMemberQuizPercent(data?.correct_rate);
    const perfectAttempts = Number(data?.perfect_attempts || 0);
    const inProgressAttempts = Number(data?.in_progress_attempts || 0);
    if (count) count.textContent = `완료 ${completedAttempts.toLocaleString('ko-KR')}회 · 정답률 ${correctRate}`;
    summary.textContent = `퀴즈 완료 ${completedAttempts.toLocaleString('ko-KR')}회 · 누적 답변 ${answerCount.toLocaleString('ko-KR')}회 · 정답률 ${correctRate}`;

    const latestCompleted = data?.latest_completed_at
        ? formatAdminMemberKstDateTime(data.latest_completed_at)
        : '아직 없음';
    const summaryHtml = `
        <div class="admin-member-quiz-summary" aria-label="선택한 조합원의 퀴즈 참여 요약">
            <div class="admin-member-quiz-stat"><span>완료</span><strong>${completedAttempts.toLocaleString('ko-KR')}회</strong></div>
            <div class="admin-member-quiz-stat"><span>누적 답변</span><strong>${answerCount.toLocaleString('ko-KR')}회</strong></div>
            <div class="admin-member-quiz-stat"><span>정답률</span><strong>${escapeHtml(correctRate)}</strong></div>
            <div class="admin-member-quiz-stat"><span>만점</span><strong>${perfectAttempts.toLocaleString('ko-KR')}회</strong></div>
            <div class="admin-member-quiz-stat"><span>진행 중</span><strong>${inProgressAttempts.toLocaleString('ko-KR')}회</strong></div>
            <div class="admin-member-quiz-stat"><span>최근 완료</span><strong>${escapeHtml(latestCompleted)}</strong></div>
        </div>`;

    if (attempts.length === 0) {
        list.innerHTML = `${summaryHtml}<div class="text-center text-muted py-5">완료한 퀴즈 기록이 없습니다.</div>`;
        return;
    }

    const attemptHtml = attempts.map(function(attempt) {
        const totalQuestions = Number(attempt.total_questions || 0);
        const correctCount = Number(attempt.correct_count || 0);
        const reviewCount = Number(attempt.review_count || 0);
        const hallOfFame = attempt.hall_of_fame_consent === true
            ? '<span class="badge bg-warning-subtle text-warning-emphasis border">🏆 명예의 전당 공개 동의</span>'
            : attempt.is_perfect
                ? '<span class="badge bg-light text-secondary border">명예의 전당 미동의</span>'
                : '';
        const challenge = attempt.challenge_selected === true
            ? '<span class="badge bg-info-subtle text-info-emphasis border">✨ 도전문제 포함</span>'
            : '';
        return `
            <article class="admin-participation-history-item">
                <div class="d-flex justify-content-between align-items-start gap-2">
                    <div><div class="small text-muted mb-1">${escapeHtml(formatAdminMemberKstDateTime(attempt.completed_at))}</div><div class="fw-bold">${correctCount.toLocaleString('ko-KR')} / ${totalQuestions.toLocaleString('ko-KR')} 정답</div></div>
                    <span class="admin-participation-status ${attempt.is_perfect ? 'admin-participation-status-attended' : 'admin-participation-status-pending'}">${attempt.is_perfect ? '만점' : escapeHtml(formatAdminMemberQuizPercent(attempt.correct_rate))}</span>
                </div>
                <div class="admin-member-quiz-attempt-meta"><span>답변 ${Number(attempt.answer_count || 0).toLocaleString('ko-KR')}개</span><span>복습 문제 ${reviewCount.toLocaleString('ko-KR')}개</span>${attempt.challenge_count ? `<span>도전문제 ${Number(attempt.challenge_count).toLocaleString('ko-KR')}개</span>` : ''}</div>
                ${hallOfFame || challenge ? `<div class="d-flex flex-wrap gap-2 mt-2">${hallOfFame}${challenge}</div>` : ''}
            </article>`;
    }).join('');
    list.innerHTML = `${summaryHtml}<div class="small text-muted mt-3">최근 완료 기록 ${attempts.length.toLocaleString('ko-KR')}건${data?.history_limit ? ` · 최대 ${Number(data.history_limit).toLocaleString('ko-KR')}건 표시` : ''}</div>${attemptHtml}`;
} // End of renderAdminMemberQuizHistory

async function loadAdminMemberQuizHistory(forceReload = false) {
    const memberUuid = g_current_member_id;
    const list = document.getElementById('md-participation-list');
    const summary = document.getElementById('md-participation-summary');
    if (!memberUuid || !list || !summary) return;
    const read = beginMemberDetailRead('participation', memberUuid);
    if (!forceReload && String(adminMemberQuizLoadedFor) === String(memberUuid)) {
        renderAdminMemberQuizHistory(adminMemberQuizData);
        return;
    }
    summary.textContent = '퀴즈 참여 기록을 불러오는 중...';
    list.innerHTML = '<div class="text-center text-muted py-5"><span class="spinner-border spinner-border-sm me-2"></span>퀴즈 참여 기록을 불러오는 중...</div>';
    try {
        const { data, error } = await _supabase.rpc('quiz_admin_get_member_detail', { p_member_id:memberUuid });
        if (error) throw error;
        if (!isCurrentMemberDetailRead(read)) return;
        adminMemberQuizLoadedFor = memberUuid;
        adminMemberQuizData = data || { attempts:[] };
        renderAdminMemberQuizHistory(adminMemberQuizData);
    } catch (error) {
        if (!isCurrentMemberDetailRead(read)) return;
        CoopSafeLog.error("loadAdminMemberQuizHistory failed:", error);
        summary.textContent = '퀴즈 참여 기록 조회 실패';
        list.innerHTML = `<div class="text-center text-danger py-5">${escapeHtml(error?.message || '퀴즈 참여 기록을 불러오지 못했습니다.')}</div>`;
    }
} // End of loadAdminMemberQuizHistory

async function openMemberDetail(id, entryIsCurrent = null) {
    const entryCurrent=()=>typeof entryIsCurrent!=='function'||entryIsCurrent();
    if(!entryCurrent())return;
    if (memberDetailSaving || memberFundState?.busy || memberChildSaving) return;
    const editorOwner = memberDetailOwner();
    if (!editorOwner) return;
    clearMemberReferralDetail();
    invalidateMemberRelationSearches();
    captureMemberFundDraft();
    const fundModal=document.getElementById('fundEditorModal');
    if (fundModal?.classList.contains('show')) bootstrap.Modal.getInstance(fundModal)?.hide();
    retainMemberDetailEdit();
    retainMemberConsultEdit();
    cancelMemberConsultRead(true);
    cancelMemberFamilyRead(true);
    retainMemberChildDraft();
    if (memberChildState) ++memberChildState.revision;
    window.ContributionCertPreview?.clear();
    const requestRevision = ++g_member_detail_revision;
    setMemberDetailReadBusy(true);
    try {
    // 1. 데이터 매칭
    let m = findCachedAdminMember(id);

    if (!m) {
        try {
            g_member_detail_loading = true;
            if (typeof showLoading === 'function') showLoading(true);
            m = await fetchAdminMemberDetailRow(id);
            if (requestRevision !== g_member_detail_revision || editorOwner !== memberDetailOwner() || !entryCurrent()) return;
            if (m) m = upsertCachedAdminMember(m);
        } catch (err) {
            if (requestRevision !== g_member_detail_revision || !entryCurrent()) return;
            const message = err?.message || err;
            return myAlert("데이터를 불러오지 못했습니다: " + message, 'error');
        } finally {
            if (requestRevision === g_member_detail_revision && typeof showLoading === 'function') showLoading(false);
        }
    }

    if (editorOwner !== memberDetailOwner() || !entryCurrent()) return;
    if (!m) return myAlert("데이터를 찾을 수 없습니다.", 'error');
    if (m.coop_id && String(m.coop_id) !== String(g_adminMemberRuntime?.coop_id)) return;

    const memberUid = m.id || m.member_uid || m.uid || null;
    if (!memberUid) return myAlert("조합원 UUID를 찾을 수 없습니다.", 'error');

    const typeStr = m.member_type || m.type || '개인';
    const isGroup = String(typeStr).includes('단체');
    let accountManagerLabel = '-';
    let myBadgeCodes = [], badgeReadReady = false;
    if (isGroup) {
        accountManagerLabel = await resolveMemberAccountManagerLabel(m);
        if (requestRevision !== g_member_detail_revision || !entryCurrent()) return;
    }
    if (canManageAdminMemberIndividualBadges()) {
        await ensureBadgesReady();
        if (requestRevision !== g_member_detail_revision || !entryCurrent()) return;
        if (!g_badges || g_badges.length === 0) {
            const badges = await Badges.getAll(_supabase);
            if (requestRevision !== g_member_detail_revision || !entryCurrent()) return;
            g_badges = badges;
        }
        const { data: myRows, error: badgeError } = await _supabase
            .from('coop_member_badges').select('badge_id').eq('member_uid', memberUid);
        if (requestRevision !== g_member_detail_revision || !entryCurrent()) return;
        if (myRows && !badgeError) {
            badgeReadReady = myRows.every(row => g_badges.some(b => b.id == row.badge_id));
            myBadgeCodes = myRows.map(row => g_badges.find(b => b.id == row.badge_id)?.code)
                .filter(code => code != null);
        }
    }

    if (editorOwner !== memberDetailOwner() || !entryCurrent()) return;
    g_current_member_id = memberUid;
    g_current_member_row = m;
    adminMemberParticipationLoadedFor = null;
    adminMemberParticipationData = { events:[] };
    adminMemberParticipationActiveTab = 'EDUCATION';
    adminMemberQuizLoadedFor = null;
    adminMemberQuizData = { attempts:[] };
    syncAdminMemberParticipationTabs();
    const participationSummaryEl = document.getElementById('md-participation-summary');
    const participationListEl = document.getElementById('md-participation-list');
    const participationEducationCountEl = document.getElementById('md-participation-education-count');
    const participationMeetingCountEl = document.getElementById('md-participation-meeting-count');
    const participationQuizCountEl = document.getElementById('md-participation-quiz-count');
    if (participationSummaryEl) participationSummaryEl.textContent = '탭을 선택하면 불러옵니다.';
    if (participationListEl) participationListEl.innerHTML = '<div class="text-center text-muted py-5">교육·회의·퀴즈 참여 이력을 불러오려면 이 탭을 선택하세요.</div>';
    if (participationEducationCountEl) participationEducationCountEl.textContent = '참석 -회';
    if (participationMeetingCountEl) participationMeetingCountEl.textContent = '참석 -회 · 배석 -회';
    if (participationQuizCountEl) participationQuizCountEl.textContent = '완료 -회 · 정답률 -%';

    // 2. UI 초기화 & 데이터 바인딩
    document.getElementById('md-uid').value = memberUid;
    document.getElementById('md-title').innerText = `${getAdminMemberDisplayName(m) || m.name} 님 상세`;
    document.getElementById('md-id-text').innerText = m.member_id || 'ID없음';

    document.getElementById('md-type-badge').innerText = typeStr;

    // 폼 값 채우기
    document.getElementById('md-name').value = m.name || '';
    document.getElementById('md-preferred-name').value = m.preferred_name || '';
    document.getElementById('md-preferred-name-position').value = m.preferred_name_position === 'after' ? 'after' : 'before';
    document.getElementById('md-phone').value = m.phone || '';
    document.getElementById('md-email').value = m.email || '';
    document.getElementById('md-email-original').value = m.email || '';
    document.getElementById('md-status').value = m.status || '';
    document.getElementById('md-join-date').value = String(m.join_date || '').slice(0, 10);
    document.getElementById('md-join-category').value = m.join_category || '';
    const currentTarget = () => requestRevision === g_member_detail_revision ? g_current_member_id : null;
    void window.AdminMemberAssets.ensureFeature('guardian').then(()=>{
        if(currentTarget()!==memberUid||editorOwner!==memberDetailOwner()||window.frameElement?.hidden)return;
        void window.GuardianAdmin?.load(_supabase,memberUid,currentTarget);
        void window.ChildDirectAdmin?.load(_supabase,{...m,id:memberUid},currentTarget);
    }).catch(()=>{
        if(currentTarget()===memberUid&&editorOwner===memberDetailOwner()&&!window.frameElement?.hidden)
            myAlert('보호자 정보를 불러오지 못했습니다. 상세 화면을 다시 열어 주세요.','warning');
    });
    document.getElementById('md-type').value = typeStr;
    document.getElementById('md-addr').value = m.address || '';
    document.getElementById('md-addr-detail').value = '';
    document.getElementById('md-memo').value = m.admin_memo || '';
    document.getElementById('md-bank-name').value = m.bank_name || '';
    window.CoopBankChoices?.refresh(document.getElementById('md-bank-name'));
    document.getElementById('md-bank-owner').value = m.account_holder || '';
    document.getElementById('md-bank-account').value = MemberInformation.bankAccountDisplay(m);
    MemberInformation.renderBankAccountStatus(document.getElementById('md-bank-entered'), m);

    // 3. 개인/단체 구분 표시 및 단체 대표·담당자 정보
    syncMemberDetailTypeLayout();

    if (isGroup) {
        document.getElementById('md-representative-name').value = m.representative_name || '';
        document.getElementById('md-contact-name').value = m.contact_name || '';
        document.getElementById('md-contact-position').value = m.contact_position || '';
        document.getElementById('md-account-manager').textContent = accountManagerLabel;
        document.getElementById('md-corp-num').value = m.corp_number || '';
        document.getElementById('md-biz-num').value = m.business_number || '';
        document.getElementById('md-rrn-view').innerText = '-';
        document.getElementById('md-rrn').value = '';
    } else {
        document.getElementById('md-representative-name').value = '';
        document.getElementById('md-contact-name').value = '';
        document.getElementById('md-contact-position').value = '';
        document.getElementById('md-account-manager').textContent = '-';
        document.getElementById('md-corp-num').value = '';
        document.getElementById('md-biz-num').value = '';

        const rrn = m.rrn_display || '';
        let displayInfo = '정보 없음';

        if (rrn) {
            const cleanRrn = rrn.replace(/[^0-9]/g, '');
            if (cleanRrn.length >= 7) {
                const yPre = cleanRrn.substr(6, 1);
                const year = (yPre === '1' || yPre === '2') ? '19' : '20';
                const gender = (yPre === '1' || yPre === '3') ? '남성' : '여성';
                displayInfo = `${year}${cleanRrn.substr(0, 2)}년 ${cleanRrn.substr(2, 2)}월 ${cleanRrn.substr(4, 2)}일 (${gender})`;
            }
        }
        document.getElementById('md-rrn-view').innerText = displayInfo;
        document.getElementById('md-rrn').value = '';
    }
    updateDividendBusinessNumberHint(document.getElementById('md-biz-num'));

    // 4. SNS 연동 상태 표시 (기존 로직 유지)
    let snsHtml = '';
    if (m.kakao_id) snsHtml += '<span class="badge bg-warning text-dark me-1"><i class="bi bi-chat-fill"></i> Kakao</span>';
    if (m.naver_id) snsHtml += '<span class="badge bg-success"><span class="naver-mark naver-mark-inverse me-1" aria-hidden="true">N</span> Naver</span>';
    document.getElementById('md-sns-status').innerHTML = snsHtml || '<span class="text-muted small">SNS 미연동</span>';

    if (!isAdminMemberSiteProfile()) {
        Badges.renderCheckboxes('member-badge-checkboxes', g_badges, myBadgeCodes);
        markAutoManagedBadgeControls();
    } else {
        const badgeContainer = document.getElementById('member-badge-checkboxes');
        if (badgeContainer) badgeContainer.innerHTML = '';
    }
    const badgeEditor = document.getElementById('member-badge-checkboxes');
    if (badgeEditor) badgeEditor.dataset.readReady = badgeReadReady && canManageAdminMemberIndividualBadges() && !isAdminMemberSiteProfile() ? '1' : '0';
    if (badgeEditor && !badgeReadReady && canManageAdminMemberIndividualBadges() && !isAdminMemberSiteProfile()) {
        const notice=document.createElement('p');notice.className='small text-warning mb-0';notice.setAttribute('role','status');
        notice.textContent='배지를 불러오지 못해 배지 수정을 잠갔습니다. 창을 닫았다 다시 열어 확인해 주세요.';
        badgeEditor.append(notice);
    }

    // 5. 모달 설정 및 하위 데이터 로드 (기존 유지)
    toggleEditMode(false);
    initializeMemberDetailEdit(editorOwner, memberUid);
    initializeMemberConsultEdit(editorOwner, memberUid);
    loadMemberFunds(memberUid, m.member_id, true);
    loadConsultLogs(memberUid);
    if(window.MemberNotificationAdmin)void window.MemberNotificationAdmin.detail(memberUid);
    else if(canAccessAdminMemberTab('notifications'))void window.AdminMemberAssets.ensureFeature('notifications').then(()=>{
        if(currentTarget()!==memberUid||editorOwner!==memberDetailOwner()||window.frameElement?.hidden)return;
        const tool=window.MemberNotificationAdmin;tool.configure(_supabase,g_adminMemberRuntime,adminCertificateAuthId);
        return tool.detail(memberUid);
    }).catch(()=>{});
    if (!isAdminMemberSiteProfile()) loadMemberFamily(memberUid);

    const basicTabBtn = document.querySelector('#memberDetailTab [data-bs-target="#md-tab-basic"]');
    if (basicTabBtn && bootstrap.Tab) {
        bootstrap.Tab.getOrCreateInstance(basicTabBtn).show();
    }

    const detailModalEl = document.getElementById('memberDetailModal');
    if (detailModalEl) {
        const detailModal = bootstrap.Modal.getOrCreateInstance(detailModalEl);
        applyAdminMemberModalLayer(detailModalEl);
        if (!detailModalEl.classList.contains('show')) {
            detailModal.show();
        }
    }
    } catch (error) {
        if (requestRevision === g_member_detail_revision && entryCurrent()) {
            CoopSafeLog.error('[openMemberDetail] load failed', error);
            myAlert('조합원 정보를 불러오지 못했습니다. 다시 열어주세요.', 'error');
        }
    } finally {
        if (requestRevision === g_member_detail_revision) {
            setMemberDetailReadBusy(false);
            void openMemberReferralDetail();
            if (g_member_detail_loading) {
                g_member_detail_loading = false;
                if (typeof showLoading === 'function') showLoading(false);
            }
        }
    }
}

function todayYmdKst() {
    const now = new Date();
    const kst = new Date(now.getTime() + (9 * 60 * 60 * 1000));
    return kst.toISOString().slice(0, 10);
}

function monthStartYmdKst() {
    const today = todayYmdKst();
    return today.slice(0, 8) + '01';
}

function syncIssueDocAmountMode() {
    const typeEl = document.getElementById('issue-doc-type');
    const modeEl = document.getElementById('issue-amount-mode');
    const amountEl = document.getElementById('issue-manual-amount');
    const dateEl = document.getElementById('issue-cutoff-date');
    const rangeGroupEl = document.getElementById('issue-range-group');
    const rangeFromEl = document.getElementById('issue-range-from');
    const rangeToEl = document.getElementById('issue-range-to');
    if (!modeEl || !amountEl || !dateEl || !typeEl) return;

    const isDonation = typeEl.value === 'donation';
    const submitEl = document.getElementById('issue-doc-submit');
    if (submitEl) submitEl.textContent = isDonation ? '발급' : '미리보기';
    const manual = modeEl.value === 'manual';
    amountEl.disabled = !manual;
    dateEl.disabled = manual || isDonation;

    const showRange = isDonation && !manual;
    if (rangeGroupEl) rangeGroupEl.classList.toggle('d-none', !showRange);
    if (rangeFromEl) rangeFromEl.disabled = !showRange;
    if (rangeToEl) rangeToEl.disabled = !showRange;
    if (showRange && dateEl && rangeToEl) {
        dateEl.value = rangeToEl.value || todayYmdKst();
    }
}

function openIssueDocModal(docType) {
    if (!g_current_member_row || !g_current_member_id) {
        return myAlert('먼저 조합원 상세를 열어주세요.', 'warning');
    }

    const typeEl = document.getElementById('issue-doc-type');
    const titleEl = document.getElementById('issueDocTitle');
    const memberEl = document.getElementById('issue-doc-member');
    const modeEl = document.getElementById('issue-amount-mode');
    const dateEl = document.getElementById('issue-cutoff-date');
    const amountEl = document.getElementById('issue-manual-amount');
    const rangeFromEl = document.getElementById('issue-range-from');
    const rangeToEl = document.getElementById('issue-range-to');

    if (!typeEl || !titleEl || !memberEl || !modeEl || !dateEl || !amountEl || !rangeFromEl || !rangeToEl) return;

    const name = g_current_member_row.name || '-';
    const memberId = g_current_member_row.member_id || 'ID없음';
    typeEl.value = docType;
    titleEl.textContent = docType === 'donation'
        ? '기부금 수령 확인서 발급 기준 설정'
        : (isAdminMemberSiteProfile() ? '출자증서 발급 기준 설정' : '출자증명서 발급 기준 설정');
    memberEl.textContent = `${name} (${memberId})`;
    modeEl.value = 'cutoff';
    dateEl.value = todayYmdKst();
    rangeFromEl.value = monthStartYmdKst();
    rangeToEl.value = todayYmdKst();
    amountEl.value = '';
    syncIssueDocAmountMode();

    new bootstrap.Modal(document.getElementById('issueDocModal')).show();
}

async function openAdminMemberConfirmation() {
    const target=g_current_member_id,memberId=g_current_member_row?.member_id,revision=g_member_detail_revision;
    const coopId=String(g_adminMemberRuntime?.coop_id || ''),authId=adminCertificateAuthId;
    const current=()=>g_current_member_id===target && g_current_member_row?.member_id===memberId
        && g_member_detail_revision===revision && adminCertificateAuthId===authId
        && g_adminMemberRuntime?.coop_id===coopId && (!window.frameElement || !window.frameElement.hidden);
    if(!target || !memberId || !current())return;
    try { await window.AdminMemberAssets?.ensureCertificatePreview?.(); }
    catch (_) { if(current())myAlert('확인서 준비 기능을 불러오지 못했어요. 입력은 유지됩니다. 다시 시도해 주세요.','warning');return; }
    if(!current())return;
    if(!window.MemberConfirmation)return myAlert('확인서 준비 기능을 불러오지 못했습니다. 다시 시도해 주세요.','error');
    await window.MemberConfirmation.open({client:_supabase,memberId,coopId,isCurrent:current,prepare:ensureCertGeneratorReady,notify:m=>myAlert(m,'warning'),authorize:async()=>{
        const access=await _supabase.rpc('get_my_erp_runtime');
        const runtime=access.data;
        if(access.error || !current() || runtime?.coop_id!==coopId || runtime.is_active===false
            || !window.ErpRuntimeGuard.isModuleEnabled(runtime,'member_admin')
            || !window.ErpRuntimeGuard.isModuleAssigned(runtime,'member_admin')
            || !(runtime.effective_permissions?.includes('member.admin') || (runtime.runtime_profile==='site_member' && runtime.module_access?.member_admin===true)))
            throw new Error('MEMBERSHIP_ACCESS_DENIED');
    }});
}

async function calcIssueAmountByCriteria(docType, mode, cutoffDate, manualAmount, memberRow, periodFrom, periodTo) {
    if (mode === 'manual') {
        const amount = Number(manualAmount || 0);
        if (!Number.isFinite(amount) || amount <= 0) {
            throw new Error('직접 지정 금액을 1원 이상 입력해주세요.');
        }
        return amount;
    }

    if (!cutoffDate) throw new Error('기준일을 선택해주세요.');
    const memberId = memberRow.member_id || '';
    const memberUid = memberRow.id || memberRow.member_uid || memberRow.uid || g_current_member_id;

    if (docType === 'donation') {
        if (!periodFrom || !periodTo) throw new Error('기부금 조회 기간(시작일/종료일)을 입력해주세요.');
        if (periodFrom > periodTo) throw new Error('조회 시작일은 종료일보다 늦을 수 없습니다.');
        let q = _supabase.from('coop_donations').select('amount');
        if (memberId && memberId !== 'ID없음' && memberId !== '-') q = q.eq('member_id', memberId);
        else q = q.eq('member_uid', memberUid);
        q = q.gte('donation_date', periodFrom).lte('donation_date', periodTo);

        const { data, error } = await q;
        if (error) throw error;
        return (data || []).reduce((acc, row) => acc + Number(row.amount || 0), 0);
    }

    if (!memberId || memberId === 'ID없음' || memberId === '-') {
        throw new Error('출자증명서 발급에는 조합원 번호(member_id)가 필요합니다.');
    }

    const capitalRequest = isAdminMemberSiteProfile()
        ? _supabase.rpc('admin_list_member_capital_secure', { p_member_text_id: memberId })
        : _supabase
            .from('ref_members')
            .select('amount, deposit_date')
            .eq('member_id', memberId)
            .lte('deposit_date', cutoffDate);
    const { data, error } = await capitalRequest;
    if (error) throw error;
    return (data || [])
        .filter((row) => !isAdminMemberSiteProfile() || !row.deposit_date || row.deposit_date <= cutoffDate)
        .reduce((acc, row) => acc + Number(row.amount || 0), 0);
}

async function fetchDonationRowsForReceipt(memberRow, periodFrom, periodTo) {
    const memberId = memberRow.member_id || '';
    const memberUid = memberRow.id || memberRow.member_uid || memberRow.uid || g_current_member_id;
    let q = _supabase
        .from('coop_donations')
        .select('donation_date, amount')
        .order('donation_date', { ascending: true });
    if (memberId && memberId !== 'ID없음' && memberId !== '-') q = q.eq('member_id', memberId);
    else q = q.eq('member_uid', memberUid);
    q = q.gte('donation_date', periodFrom).lte('donation_date', periodTo);
    const { data, error } = await q;
    if (error) throw error;
    return data || [];
}

async function fetchChairmanName() {
    const { data, error } = await scopeAdminTenant(_supabase
        .from('ref_company_info')
        .select('value')
        .eq('key', 'chairman_name')
        .single());
    if (error || !data?.value) return '이사장';
    return data.value;
}

function buildDonationReceiptNumber(memberRow) {
    const now = new Date();
    const y = String(now.getFullYear()).slice(-2);
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const keyRaw = (memberRow.member_id || memberRow.id || '').toString().replace(/[^0-9]/g, '');
    const key = (keyRaw.slice(-4) || '0000').padStart(4, '0');
    return `DON-${y}${m}${d}-${key}`;
}

let adminIssueDocBusy = false;
let adminIssueDocRun = null;
let adminCertificateAuthId = '';
let adminCertificatePreparationEpoch = 0;

function invalidateAdminCertificatePreparation() {
    adminCertificatePreparationEpoch++;
    const run = adminIssueDocRun;
    if (!run) return;
    run.cancelPreparation?.();
    run.preview?.close();
    if (adminIssueDocRun === run) {
        adminIssueDocRun = null;
        adminIssueDocBusy = false;
        const submit = document.getElementById('issue-doc-submit');
        if (submit) submit.disabled = false;
    }
}

function bindAdminCertificateContext(authId) {
    adminCertificateAuthId = String(authId || '');
    _supabase.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT' || (session?.user?.id && session.user.id !== adminCertificateAuthId)) {
            cancelMemberExportPreparation();
            invalidateAdminCertificatePreparation();
            invalidateMemberRosterRead();
            adminCertificateAuthId = '';
            clearAdminSiteReadAccess();
            cancelAdminSiteListReads();
            g_plants = [];
            g_powerGenerationLogs = [];
            invalidateApplicationListRead();
            invalidateMemberReturnSummaryRead();
            invalidateAdminDashboardRead();
            clearMemberRosterRows();
            for (const id of ['noticeListBody','appListBody','powerGenerationListBody','historyListBody','partnerActiveBody','partnerPendingBody','faqListBody']) {
                document.getElementById(id)?.replaceChildren();
            }
            adminRulesResume=null;cancelAdminRulesRead();window.BoardRuleImport?.purge();
            document.getElementById('docListBody')?.replaceChildren();
            pendingPointsView='';
            try{sessionStorage.removeItem(pointsPayoutIntentKey);}catch(_){}
            pauseHcrecReferralWorkspace();
            leaveHwaseongActivityPoints();
            clearMemberReferralDetail();
            leaveBadgeWorkbench();
            badgeWorkbenchController?.forget();
            badgeRuleController?.forget();
            window.MemberDemographics?.pauseOtherList(true);
            invalidateMemberInformationList(true);
            clearMemberDetailEdits();
            window.ContributionCertPreview?.clear();
            window.MemberNotificationAdmin?.clear();
            window.MemberAdmissionAdmin?.clear();
        }
    });
    // A parked workspace retains editor input, not an open personal certificate.
    function parkLists() {
        const dashboard = adminDashboardRequest?.pending && adminDashboardRequest.owner;
        const summary = memberReturnSummaryRequest?.pending && memberReturnSummaryRequest.owner;
        const frozen = applicationListRequest;
        const application = frozen && (frozen.pending || frozen.phase === 'loading' || frozen.exitState === 'loading') && frozen.owner;
        const funds = donationListRequest?.pending ? donationListRequest.owner
            : usageLedgerRequest?.pending && usageLedgerRequest.owner;
        if (adminRulesRead) adminRulesResume = adminRulesOwner();
        window.BoardRuleImport?.close();
        cancelAdminRulesRead();
        invalidateDonationListRead();
        invalidateMemberInformationList();
        invalidateUsageLedgerRead();
        invalidateApplicationListRead();
        invalidateMemberReturnSummaryRead();
        invalidateAdminDashboardRead();
        if (dashboard) adminDashboardResume = {owner:dashboard,revision:adminDashboardRevision};
        if (summary && !application) memberReturnSummaryResume = {owner:summary,revision:memberReturnSummaryRevision};
        if (application) applicationListResume = {owner:application,sequence:memberFundRefreshSequence};
        else if (frozen && frozen.owner === memberDetailOwner() && document.getElementById('tab-applications')?.classList.contains('active')) {
            // Filters still need the completed model on a warm return. Do not reuse its
            // aborted controller or make callbacks for the old revision current again.
            const interrupted = frozen.historyState === 'loading';
            applicationListRequest = {...frozen,revision:applicationListRevision,controller:new AbortController(),
                historyState:interrupted?'idle':frozen.historyState,promise:null};
        }
        memberFundListResume = funds ? {owner:funds,sequence:memberFundRefreshSequence} : null;
    }
    const frame = window.frameElement;
    if (frame) {
        const observer = new MutationObserver(records => {
            // A hide/return in one turn must still cancel the original preparation.
            if (frame.hidden || records.some(record => record.oldValue === null)) {
                clearAdminSiteReadAccess();
                window.AdminMemberSite?.cancelPendingPhoto?.();
                adminSiteLegalLoad = null;
                cancelAdminSiteListReads();
                invalidateAdminCertificatePreparation();
                cancelMemberConsultRead();
                cancelMemberFamilyRead();
                clearMemberReferralDetail();
                if (memberDetailEditState) ++memberDetailEditState.actionRevision;
                parkMemberRosterRead();
                parkLists();
                window.ContributionCertPreview?.clear();
                if (typeof pauseMemberImportRead === 'function') pauseMemberImportRead();
            }
            window.MemberDemographics?.pauseOtherList(true);
            if (!frame.hidden) {
                resumeMemberRosterRead();
                void verifyAdminSiteReadAccess().then(ok=>{
                    if (ok && hasAdminSiteReadAccess('notices') && adminSiteListOwner('tab-notices')
                        && !adminSiteListReads.has('notices')) return fetchNotices();
                });
                const rules=adminRulesResume;adminRulesResume=null;
                if(rules&&rules===adminRulesOwner())void fetchDocs();
                void openMemberReferralDetail();
                const dashboard = adminDashboardResume;
                adminDashboardResume = null;
                if (dashboard && dashboard.revision === adminDashboardRevision && dashboard.owner === memberDetailOwner()) {
                    void loadDashboard();
                }
                const summary = memberReturnSummaryResume;
                memberReturnSummaryResume = null;
                if (summary && summary.revision === memberReturnSummaryRevision && summary.owner === memberDetailOwner()) {
                    void fetchMemberReturnSummary();
                }
                const queued = memberFundListResume;
                memberFundListResume = null;
                if (queued && queued.sequence === memberFundRefreshSequence && queued.owner === memberDetailOwner()) {
                    void refreshVisibleMemberFundList().catch(error => CoopSafeLog.error('[erp/admin_member] fund list resume failed', error));
                }
                const application = applicationListResume;
                applicationListResume = null;
                if (application && application.sequence === memberFundRefreshSequence && application.owner === memberDetailOwner()) {
                    void requestApplicationListRefresh(application.sequence).catch(error => CoopSafeLog.error('[erp/admin_member] application list resume failed', error));
                } else if (applicationListRequest && g_app_filter === 'all' && isCurrentApplicationListRead(applicationListRequest)) {
                    void readApplicationListHistory(applicationListRequest);
                }
            }
        });
        observer.observe(frame, { attributes: true, attributeFilter: ['hidden'], attributeOldValue: true });
        window.addEventListener('pagehide', () => {invalidateMemberRosterRead();observer.disconnect();memberFundListResume=null;memberFundRefreshSequence++;}, { once: true });
    }
    window.addEventListener('pagehide', () => { adminRulesResume=null;cancelAdminRulesRead();clearAdminSiteReadAccess();cancelAdminSiteListReads();window.AdminMemberSite?.cancelPendingPhoto?.();cancelMemberFamilyRead(); cancelMemberConsultRead(); invalidateAdminCertificatePreparation(); invalidateMemberRosterRead(); });
    window.addEventListener('pageshow', event => {
        if (!event.persisted) return;
        void verifyAdminSiteReadAccess().then(ok => {
            if (ok && adminSiteListOwner('tab-notices')) return fetchNotices();
        });
    });
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) { invalidateAdminCertificatePreparation(); parkMemberRosterRead(); clearMemberReferralDetail(); }
        else { resumeMemberRosterRead(); void openMemberReferralDetail(); }
    });
}

async function hideIssueDocForPreview(run, isCurrent) {
    const modalEl = document.getElementById('issueDocModal');
    if (!modalEl?.classList.contains('show')) return;
    const modal = bootstrap.Modal.getInstance(modalEl);
    if (!modal) return;
    await new Promise(resolve => {
        const finish = () => {
            modalEl.removeEventListener('hidden.bs.modal', finish);
            modalEl.removeEventListener('shown.bs.modal', hide);
            if (run.cancelPreparation === finish) run.cancelPreparation = null;
            resolve();
        };
        const hide = () => {
            if (!isCurrent() || adminIssueDocRun !== run) return finish();
            moveFocusOutsideModal(modalEl);
            modal.hide();
        };
        run.cancelPreparation = finish;
        modalEl.addEventListener('hidden.bs.modal', finish, { once: true });
        if (modalEl.dataset.adminMemberModalOpening === '1') modalEl.addEventListener('shown.bs.modal', hide, { once: true });
        else hide();
    });
}

async function submitIssueDoc({checkOnly=false}={}) {
    const typeEl = document.getElementById('issue-doc-type');
    const modeEl = document.getElementById('issue-amount-mode');
    const dateEl = document.getElementById('issue-cutoff-date');
    const amountEl = document.getElementById('issue-manual-amount');
    const rangeFromEl = document.getElementById('issue-range-from');
    const rangeToEl = document.getElementById('issue-range-to');

    if (!typeEl || !modeEl || !dateEl || !amountEl || !rangeFromEl || !rangeToEl) return;
    if (!g_current_member_row || !g_current_member_id) {
        return myAlert('조합원 정보가 없습니다. 다시 열어주세요.', 'warning');
    }

    const docType = typeEl.value;
    const mode = modeEl.value;
    const cutoffDate = dateEl.value;
    const manualAmount = ERPNumberInput.raw(amountEl.value);
    const periodFrom = rangeFromEl.value;
    const periodTo = rangeToEl.value;
    const memberData = { ...g_current_member_row, id: g_current_member_id };
    const coopId = String(g_adminMemberRuntime?.coop_id || '').trim();
    const authId = adminCertificateAuthId;
    const revision = g_member_detail_revision;
    const preparationEpoch = adminCertificatePreparationEpoch;
    const current = () => adminCertificatePreparationEpoch === preparationEpoch
        && String(g_current_member_id) === String(memberData.id)
        && g_current_member_row?.member_id === memberData.member_id
        && g_member_detail_revision === revision
        && String(g_adminMemberRuntime?.coop_id || '').trim() === coopId
        && adminCertificateAuthId === authId
        && (!window.frameElement || !window.frameElement.hidden);
    let preview, recovering=checkOnly;
    const again=()=>submitIssueDoc({checkOnly:true});
    const issueAgain=()=>submitIssueDoc();
    const authorize = async () => {
        const [identity, access] = await Promise.all([
            _supabase.auth.getUser(), _supabase.rpc('get_my_erp_runtime')
        ]);
        if (identity.error || access.error) throw new Error('로그인과 발급 권한을 확인하지 못했습니다. 다시 시도해 주세요.');
        const runtime = access.data;
        const allowed = runtime?.coop_id === coopId && runtime.is_active !== false
            && window.ErpRuntimeGuard.isModuleEnabled(runtime, 'member_admin')
            && window.ErpRuntimeGuard.isModuleAssigned(runtime, 'member_admin')
            && (runtime.effective_permissions?.includes('member.admin')
                || (runtime.runtime_profile === 'site_member' && runtime.module_access?.member_admin === true));
        if (!authId || identity.data?.user?.id !== authId || !current() || !allowed) {
            if (preview?.isCurrent()) window.ContributionCertPreview?.clear();
            throw Object.assign(new Error('로그인 계정, 조합 또는 발급 권한이 변경되었습니다. 다시 열어주세요.'), {code:'CERTIFICATE_CONTEXT_CHANGED'});
        }
    };
    if (adminIssueDocBusy && adminIssueDocRun?.preview && !adminIssueDocRun.preview.isCurrent()) {
        const previous=adminIssueDocRun;previous.preview?.close();
        if(adminIssueDocRun===previous){adminIssueDocRun=null;adminIssueDocBusy=false;}
    }
    if (adminIssueDocBusy) return;
    const run={preview:null};
    adminIssueDocRun=run;
    adminIssueDocBusy = true;
    const submitEl = document.getElementById('issue-doc-submit');
    const settingsModal = document.getElementById('issueDocModal');
    const settingsWasOpen = settingsModal?.classList.contains('show');
    if (submitEl) submitEl.disabled = true;

    try {
        await Promise.all([window.AdminMemberAssets?.ensureCertificatePreview?.(),
            docType==='donation'?null:window.AdminMemberAssets?.ensureWriteReceipt?.()]);
        if (!current() || adminIssueDocRun!==run) return;
        if (docType === 'donation' && settingsWasOpen && !settingsModal.classList.contains('show')) return;
        if (!window.ContributionCertPreview) throw new Error('증명서 미리보기를 준비하지 못했습니다. 새로고침 후 다시 시도해 주세요.');
        await hideIssueDocForPreview(run, current);
        if (!current() || adminIssueDocRun!==run) return;
        preview = window.ContributionCertPreview.start({
            isCurrent: current, authorize,
            ...(docType==='donation'?{title:'기부금 수령 확인서',returnFocus:document.getElementById('member-detail-donation-certificate-button')}:{}),
            onClose:()=>{
                if(adminIssueDocRun===run){
                    adminIssueDocRun=null;adminIssueDocBusy=false;
                    if(submitEl)submitEl.disabled=false;
                }
            }
        });
        run.preview=preview;
        await preview.read(authorize);
        if (!preview.isCurrent()) return;
        const live=()=>preview.isCurrent()&&adminIssueDocRun===run;
        let receipt, outcome;
        if(docType!=='donation'){
            receipt=await preview.read(()=>window.CoopWriteReceipt.certificate(_supabase,{actor:authId,coop:coopId,member:memberData.id}));
            if(!live())return;
            const pending=receipt.read();
            recovering=checkOnly||!!pending.entry;
            if(pending.blocked)return preview.fail('이 브라우저에서 발급 결과를 확인할 수 없습니다. 저장 설정을 확인해 주세요.',{retry:again});
            if(recovering){
                preview.fail('기존 증명서 발급 결과를 확인하고 있습니다.');
                outcome=await receipt.check(live);
                if(outcome.state!=='saved')return window.CoopWriteReceipt.showCertificateResult(preview,outcome,again,issueAgain);
            }
        }
        if (docType === 'donation') await preview.read(ensureCertGeneratorReady);
        if (!preview.isCurrent()) return;
        if (docType === 'donation' && typeof window.jspdf?.jsPDF !== 'function') {
            throw new Error('PDF 라이브러리(jsPDF) 로드에 실패했습니다. 네트워크/차단 설정을 확인해주세요.');
        }
        const calculateAmount = () => calcIssueAmountByCriteria(
            docType,
            mode,
            cutoffDate,
            manualAmount,
            memberData,
            periodFrom,
            periodTo
        );
        const amount = outcome ? Number(outcome.data.amount) : await preview.read(calculateAmount);
        if (!preview.isCurrent()) return;
        if (!amount || amount <= 0) {
            throw new Error(docType === 'donation'
                ? '기준 조건에 해당하는 기부금이 없어 발급할 수 없습니다.'
                : '기준 조건에 해당하는 출자금이 없어 발급할 수 없습니다.');
        }

        const chairmanName = await preview.read(fetchChairmanName);
        if (isAdminMemberSiteProfile() && (!chairmanName || chairmanName === '이사장')) {
            throw new Error('출자증서 발급 전에 출자증서 설정에서 이사장 성명을 등록해주세요.');
        }

        if (docType === 'donation') {
            if (typeof generateDonationReceipt !== 'function') {
                throw new Error('cert_generator.js 최신본이 로드되지 않았습니다. 배포/캐시를 확인해주세요.');
            }
            const receiptNo = buildDonationReceiptNumber(memberData);
            const detailRows = mode === 'cutoff'
                ? await preview.read(()=>fetchDonationRowsForReceipt(memberData, periodFrom, periodTo))
                : [];
            await preview.read(authorize);
            const result = await preview.read(()=>generateDonationReceipt(
                memberData,
                amount,
                {
                    mode,
                    cutoff_date: cutoffDate || null,
                    period_from: periodFrom || null,
                    period_to: periodTo || null,
                    details: detailRows,
                    coopId: coopId || null
                },
                receiptNo,
                chairmanName,
                _supabase,
                {output:'preview'}
            ));
            if(!preview.isCurrent())return;
            await preview.read(authorize);
            await preview.present({...result,multiple:true});
            return;
        } else {
            if (!memberData.member_id || memberData.member_id === 'ID없음' || memberData.member_id === '-') {
                throw new Error('출자증명서 발급에는 조합원 번호(member_id)가 필요합니다.');
            }
            if (String(memberData.member_type || '').includes('단체')) getContributionCertificateOrganizationIdentity(memberData);
            if (typeof generateContributionCert !== 'function' || typeof prepareContributionCertCompanyProfile !== 'function') {
                throw new Error('cert_generator.js 최신본이 로드되지 않았습니다. 배포/캐시를 확인해주세요.');
            }

            const companyProfile = await preview.read(()=>prepareContributionCertCompanyProfile(_supabase, {
                coopId,
                fallbackChairmanName: chairmanName
            }));
            if (!preview.isCurrent()) return;
            await preview.read(authorize);
            if (!preview.isCurrent()) return;

            if(!outcome){
                outcome=await receipt.issue(live,amount,mode==='cutoff'?cutoffDate:null);
                if(outcome.state!=='saved')return window.CoopWriteReceipt.showCertificateResult(preview,outcome,again,issueAgain);
                recovering=true;
            }
            const cert=outcome.data, issueDate=cert.display_date, confirmedAmount=Number(cert.amount);
            await preview.read(authorize);
            if (!live()) return;
            const certificateMember = {...memberData,join_date:cert.member_join_date};
            const element = buildContributionCertificatePreview(certificateMember, confirmedAmount, cert.cert_number, companyProfile, issueDate);
            await preview.presentHtml({element,createPdf:async()=>{
                if (!preview.isCurrent()) throw new Error('CERTIFICATE_CONTEXT_CHANGED');
                await ensureCertGeneratorReady();
                if (!preview.isCurrent()) throw new Error('CERTIFICATE_CONTEXT_CHANGED');
                return generateContributionCert(certificateMember, confirmedAmount, cert.cert_number, chairmanName, _supabase, {
                    output:'preview',issueDate,coopId,requireSeal:true,companyProfile
                });
            }});
            if(live())receipt.release(outcome.entry);
            return;
        }

    } catch (e) {
        if(e?.code==='CERTIFICATE_PREPARATION_CANCELED') return;
        showLoading(false);
        CoopSafeLog.error("[erp/admin_member] operation failed", e);
        if (preview) {
            if (preview.isCurrent()) {
                if(e?.code==='CERTIFICATE_PREPARATION_TIMEOUT')preview.fail('증명서 준비가 지연되고 있습니다. 다시 확인해 주세요.',{retry:recovering?again:issueAgain});
                else if(recovering)preview.fail('이전에 발급한 증명서를 열지 못했습니다. 발급 결과를 다시 확인해 주세요.',{retry:again});
                else preview.fail('증명서 준비 실패: ' + (e?.message || '다시 시도해 주세요.'));
            }
            else if (e?.code === 'CERTIFICATE_CONTEXT_CHANGED') myAlert(e.message, 'warning');
            return;
        }
        const issueModalEl = document.getElementById('issueDocModal');
        moveFocusOutsideModal(issueModalEl);
        const issueModal = bootstrap.Modal.getInstance(issueModalEl);
        if (issueModal) issueModal.hide();
        myAlert('문서 발급 실패: ' + (e?.message || e), 'error');
    } finally {
        if(adminIssueDocRun===run){
            adminIssueDocRun=null;adminIssueDocBusy=false;
            if (submitEl) submitEl.disabled = false;
        }
    }
}


function markAutoManagedBadgeControls() {
    const badgeChecks = document.querySelectorAll('#member-badge-checkboxes input[type="checkbox"]');
    badgeChecks.forEach(chk => {
        const isAutoManaged = isAdminAutoManagedBadge(chk.value);
        chk.dataset.autoManaged = isAutoManaged ? 'true' : 'false';
        if (!isAutoManaged) return;

        chk.disabled = true;
        const label = chk.closest('.form-check')?.querySelector('label');
        if (label && !label.querySelector('[data-auto-managed-badge-label]')) {
            const autoLabel = document.createElement('span');
            autoLabel.className = 'badge rounded-pill text-bg-info ms-1 fw-normal';
            autoLabel.dataset.autoManagedBadgeLabel = 'true';
            autoLabel.textContent = '자동';
            label.appendChild(autoLabel);
        }
    });
} // End of markAutoManagedBadgeControls

function toggleEditMode(isEdit) {
    isEdit = !!isEdit && isCurrentMemberDetailEditor() && !memberDetailSaving;
    if (!isEdit) invalidateMemberAddressSearch();
    if (isCurrentMemberDetailEditor()) memberDetailEditState.editing = !!isEdit;
    // 1. 일반 입력창 제어 (기존 로직)
    const inputs = memberDetailFields().filter(node => node.type !== 'checkbox');
    inputs.forEach(el => {
        if(el.id === 'md-addr') el.disabled = true;

        // [수정] 단체 번호 인풋들은 별도 로직으로 처리하기 위해 스킵 (아래 4번에서 처리)
        else if(el.id === 'md-corp-num' || el.id === 'md-biz-num') {
            // pass
        }
        else {
            el.disabled = !isEdit;
            el.classList.toggle('bg-light', !isEdit);
        }
    });

    // 2. ★ [추가됨] 뱃지 체크박스 제어
    // 수정 모드일 때만 체크박스 클릭 가능하게 설정
    const badgeChecks = document.querySelectorAll('#member-badge-checkboxes input[type="checkbox"]');
    badgeChecks.forEach(chk => {
        const isAutoManaged = chk.dataset.autoManaged === 'true' || isAdminAutoManagedBadge(chk.value);
        chk.disabled = !isEdit || isAutoManaged || !canManageAdminMemberIndividualBadges()
            || document.getElementById('member-badge-checkboxes')?.dataset.readReady !== '1';
    });

    // 3. 버튼 및 UI 제어 (기존 로직 유지)
    const btnSearch = document.getElementById('btn-addr-search');
    const addrDetail = document.getElementById('md-addr-detail');

    if(isEdit) {
        document.getElementById('rrn-edit-area').style.display = 'block';
        document.getElementById('rrn-view-area').style.display = 'block';
        btnSearch.style.display = 'inline-block';
        addrDetail.style.display = 'block';
    } else {
        document.getElementById('rrn-edit-area').style.display = 'none';
        document.getElementById('rrn-view-area').style.display = 'block';
        btnSearch.style.display = 'none';
        addrDetail.style.display = 'none';
    }

    // 4. [수정] 단체용 인풋 박스 제어 (Edit 모드일 때 + 단체 영역이 보일 때만)
    const corpInput = document.getElementById('md-corp-num');
    const bizInput = document.getElementById('md-biz-num');

    const isGroupVisible = document.getElementById('area-group').style.display !== 'none';

    if (isGroupVisible) {
        corpInput.disabled = !isEdit;
        bizInput.disabled = !isEdit;

        // 배경색 처리
        corpInput.classList.toggle('bg-light', !isEdit);
        bizInput.classList.toggle('bg-light', !isEdit);
    }

    syncMemberDetailTypeLayout();
    syncMemberBasicActions();
}

// [교체] 주소 검색 (검색 결과 -> 기본창, 포커스 -> 상세창)
async function searchAddress() {
const editor = memberDetailEditState;
if (!isCurrentMemberDetailEditor(editor) || !editor.editing || memberDetailSaving
    || window.frameElement?.hidden || !document.getElementById('memberDetailModal')?.classList.contains('show')) return;
const main = document.getElementById('md-addr'), detail = document.getElementById('md-addr-detail');
const request = {editor,revision:g_member_detail_revision,main:main.value,detail:detail.value};
memberAddressSearch = request;
try {
await window.AdminMemberAssets?.ensureAddress?.();
if(memberAddressSearch!==request||!isCurrentMemberDetailEditor(editor)||!editor.editing||memberDetailSaving
 ||request.revision!==g_member_detail_revision||window.frameElement?.hidden
 ||!document.getElementById('memberDetailModal')?.classList.contains('show')
 ||main.value!==request.main||detail.value!==request.detail||detail.disabled)return;
new daum.Postcode({
oncomplete: function(data) {
if (memberAddressSearch !== request || !isCurrentMemberDetailEditor(editor) || !editor.editing || memberDetailSaving
    || request.revision !== g_member_detail_revision || window.frameElement?.hidden
    || !document.getElementById('memberDetailModal')?.classList.contains('show')
    || main.value !== request.main || detail.value !== request.detail || detail.disabled) return;
invalidateMemberAddressSearch();
const fullAddr = `(${data.zonecode}) ${data.roadAddress || data.jibunAddress}`;
main.value = fullAddr;
detail.value = '';
main.dispatchEvent(new Event('input',{bubbles:true}));
detail.dispatchEvent(new Event('input',{bubbles:true}));
detail.focus();
},
onclose: function() {
if (memberAddressSearch === request) invalidateMemberAddressSearch();
}
}).open();
} catch (_) {
if (memberAddressSearch === request) {
invalidateMemberAddressSearch();
myAlert('주소 검색을 열지 못했습니다. 잠시 후 다시 시도해 주세요.','warning');
}
}
}

async function saveMemberBasic() {
    const editState = memberDetailEditState;
    const action = memberBasicAction();
    if (!action) return;
    const previousStatus = new Map(editState.baseline).get('md-status') || '';
    const nextStatus = document.getElementById('md-status').value || '';
    const statusText = value => ({'':'미설정','승인대기':'승인 대기','정상':'정조합원','탈퇴':'탈퇴','제명':'제명'}[value] || value);
    const message = previousStatus !== nextStatus
        ? `조합원 상태를 ‘${statusText(previousStatus)}’에서 ‘${statusText(nextStatus)}’(으)로 변경하고 저장할까요?`
        : '수정한 정보를 저장할까요?';
    confirmMemberBasicAction(message, action, async () => {
        if (!isCurrentMemberBasicAction(action)) return;
        memberDetailSaving = true;
        syncMemberBasicActions();
        let lockedControls = [], basicSaved = false, completed = false, requestStarted = false, resultMessage = '', conflict = null;
        // 1. 주소 및 기본값 처리
        const memberUid = document.getElementById('md-uid').value;
        const basicAddr = document.getElementById('md-addr').value;
        const detailAddr = document.getElementById('md-addr-detail').value;
        const finalAddr = detailAddr ? `${basicAddr} ${detailAddr}` : basicAddr;

        let bankAcc = document.getElementById('md-bank-account').value;
        if (bankAcc && (!bankAcc.trim() || bankAcc.includes('*'))) bankAcc = null;

        showLoading(true);

        try {
            // [수정] 단체 정보도 함께 수집
            const corpNum = document.getElementById('md-corp-num').value || null;
            const bizNum = document.getElementById('md-biz-num').value || null;
            const emailInput = (document.getElementById('md-email').value || '').trim();
            const nextEmail = emailInput || null;
            const memberType = document.getElementById('md-type').value;
            const isGroup = String(memberType).includes('단체');
            const memberName = (document.getElementById('md-name').value || '').trim();
            if (!memberName || Array.from(memberName).length > 100 || /[\u0000-\u001f\u007f]/.test(memberName)) {
                throw new Error('이름·단체명을 제어 문자 없이 100자 이내로 입력해주세요.');
            }
            const joinBaseline = new Map(editState.baseline);
            const joinDetails = {};
            const joinDate = document.getElementById('md-join-date').value;
            const joinCategory = document.getElementById('md-join-category').value.trim();
            if (joinDate && joinDate !== joinBaseline.get('md-join-date')) {
                joinDetails.join_date = joinDate;
                joinDetails.expected_join_date = joinBaseline.get('md-join-date') || null;
            }
            if (joinCategory && joinCategory !== (joinBaseline.get('md-join-category') || '').trim()) {
                if (Array.from(joinCategory).length > 100 || /[\u0000-\u001f\u007f]/.test(joinCategory)) throw new Error('가입구분을 제어 문자 없이 100자 이내로 입력해주세요.');
                joinDetails.join_category = joinCategory;
                joinDetails.expected_join_category = joinBaseline.get('md-join-category') || null;
            }
            const representativeName = isGroup
                ? (document.getElementById('md-representative-name').value || '').trim()
                : '';
            const contactName = isGroup
                ? (document.getElementById('md-contact-name').value || '').trim()
                : '';
            const contactPosition = isGroup
                ? (document.getElementById('md-contact-position').value || '').trim()
                : '';
            const preferredName = isGroup
                ? null
                : (document.getElementById('md-preferred-name').value || '').trim() || null;
            const preferredNamePosition = isGroup
                ? 'before'
                : (document.getElementById('md-preferred-name-position').value || 'before');

            if (nextEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
                throw new Error('이메일 형식이 올바르지 않습니다.');
            }
            for (const [label, value] of [['대표자명', representativeName], ['담당자명', contactName], ['담당자 직함 또는 역할', contactPosition]]) {
                if (value && (value.length > 100 || /[\u0000-\u001f\u007f]/.test(value))) {
                    throw new Error(`${label}은 제어 문자 없이 100자 이내로 입력해주세요.`);
                }
            }

            // 2. 기본 정보와 단체 담당자 정보를 하나의 보안 RPC로 업데이트
            const updates = {
                p_id: memberUid,
                p_name: memberName,
                p_phone: (document.getElementById('md-phone').value || '').trim() || null,
                p_email: nextEmail,
                p_address: finalAddr,
                p_bank_name: document.getElementById('md-bank-name').value,
                p_bank_owner: document.getElementById('md-bank-owner').value,
                p_bank_account: bankAcc,
                p_status: document.getElementById('md-status').value || null,
                p_member_type: memberType,
                p_admin_memo: document.getElementById('md-memo').value,
                p_rrn: (document.getElementById('md-rrn').value || '').trim() || null,
                p_corp_number: corpNum,
                p_business_number: bizNum,
                p_representative_name: isGroup ? representativeName : null,
                p_contact_name: isGroup ? contactName : null,
                p_contact_position: isGroup ? contactPosition : null,
                p_preferred_name: preferredName,
                p_preferred_name_position: preferredNamePosition,
                p_join_details: joinDetails
            };
            const submitted = memberDetailSnapshot();
            const badgePatch = memberManualBadgePatch(editState);
            lockedControls = Array.from(document.querySelectorAll('#memberDetailModal input,#memberDetailModal select,#memberDetailModal textarea,#memberDetailModal button'))
                .map(node => [node,node.disabled]);
            lockedControls.forEach(([node]) => { node.disabled = true; });

            const patch = memberBasicPatch(editState, updates);
            requestStarted = true;
            const { data: savedJoinDetails, error: basicError } = await _supabase.rpc('update_member_details_secure_v5', patch);
            if (basicError) {
                if(basicError.message==='REJOIN_PROFILE_NEEDS_NEW_DEPOSIT')
                    throw Object.assign(new Error('재가입 첫 입금을 등록한 뒤 정상 전환해 주세요.'),{code:basicError.code});
                if(basicError.message==='REJOIN_PROFILE_DATE_FOLLOWS_DEPOSIT')
                    throw Object.assign(new Error('현재 가입일은 재가입 첫 입금 내역에서 정정해 주세요.'),{code:basicError.code});
                throw basicError;
            }
            if (!isCurrentMemberDetailEditor(editState)) return;
            if (savedJoinDetails?.outcome === 'conflict') {
                conflict = savedJoinDetails;
                const labels={name:'이름·단체명',phone:'전화번호',email:'이메일',address:'주소',status:'상태',member_type:'회원 유형',
                    bank_name:'은행',account_holder:'예금주',bank_account:'계좌 정보',rrn:'주민등록번호',admin_memo:'메모',
                    corp_number:'법인등록번호',business_number:'사업자등록번호',representative_name:'대표자',contact_name:'담당자',contact_position:'직함',
                    preferred_name:'별칭',preferred_name_position:'별칭 위치',join_date:'가입일',join_category:'가입구분'};
                const display=(key,value)=>key==='status'?statusText(value):String(value||'미설정');
                resultMessage='다른 작업에서 먼저 변경한 항목이 있어 저장하지 않았습니다. 초안은 그대로 유지됩니다.\n'
                    + [...new Set(conflict.fields)].map(key=>['rrn','bank_account'].includes(key)?'• '+labels[key]+': 최신 정보를 다시 확인해 주세요.'
                        :'• '+(labels[key]||key)+'\n  현재 저장: '+display(key,conflict.member[key])+'\n  작성한 값: '+display(key,Object.hasOwn(patch.p_changes,key)?patch.p_changes[key]:editState.server[key])).join('\n');
                return;
            }
            if (savedJoinDetails?.outcome !== 'saved' || !savedJoinDetails.member) throw new Error('저장 결과를 확인하지 못했습니다. 작성한 내용은 유지됩니다. 최신 목록에서 반영 여부를 확인해 주세요.');
            basicSaved = true;
            acceptMemberBasicSave(editState, submitted, updates, false, savedJoinDetails);
            void refreshMemberDashboardAfterSave();

            if (badgePatch) {
                const { data: badgeResult, error: badgeError } = await _supabase.rpc('sync_member_badges_v2', badgePatch);
                if (!isCurrentMemberDetailEditor(editState)) return;
                if (badgeError) throw badgeError;
                if (badgeResult?.outcome === 'conflict') {
                    conflict = {...badgeResult,badges:true};
                    const names = ids => ids.map(id=>g_badges.find(b=>String(b.id)===String(id))?.name || '목록에서 변경된 배지').join(', ') || '없음';
                    resultMessage = '기본 정보는 저장됐습니다. 다른 작업에서 배지를 먼저 변경해 배지는 저장하지 않았습니다. 선택한 초안은 유지됩니다.\n현재 저장: '
                        +names(badgeResult.manual_badge_ids)+'\n작성한 선택: '+names(badgePatch.p_badge_ids);
                    return;
                }
                if (badgeResult?.outcome !== 'saved') throw new Error('배지 저장 결과를 확인하지 못했습니다. 선택을 유지한 채 다시 저장하여 결과를 확인해 주세요.');
                editState.badgeExpected = badgePatch.p_badge_ids;
            }
            if (!isCurrentMemberDetailEditor(editState)) return;
            acceptMemberBasicSave(editState, submitted, updates, true, savedJoinDetails);
            completed = true;
            memberDetailDrafts.delete(editState.key);

            showLoading(false);
            resultMessage = '저장되었습니다.';
            void loadMemberInformationSummary();
            if (!document.getElementById('member-information-list-panel').hidden) void loadMemberInformationList(true);

            if (document.getElementById('tab-members')?.classList.contains('active')) {
                invalidateMemberRosterRead();
                void fetchMembers();
            }

        } catch (err) {
            showLoading(false);
            if (!isCurrentMemberDetailEditor(editState)) return;
            CoopSafeLog.error("[erp/admin_member] operation failed", err);
            resultMessage = (basicSaved ? '기본 정보는 저장됐지만 나머지 처리를 완료하지 못했습니다. '
                : !requestStarted ? '입력 내용을 확인해 주세요. ' : err.code ? '저장하지 못했습니다. ' : '저장 결과를 확인하지 못했습니다. ') + err.message;
        } finally {
            const current = isCurrentMemberDetailEditor(editState);
            lockedControls.forEach(([node,disabled]) => { if (node.isConnected) node.disabled = current ? disabled : true; });
            memberDetailSaving = false;
            if (current) {
                if (completed) {
                    toggleEditMode(true);
                    const saved = new Map(editState.baseline);
                    memberDetailFields().forEach(node => {
                        const key = node.id || 'badge:' + node.value;
                        if ((node.type === 'checkbox' ? node.checked : node.value) === saved.get(key)) window.ErpWorkspaceResume?.checkpoint(node);
                    });
                }
                retainMemberDetailEdit();
            }
            showLoading(false);
            if (resultMessage) showMemberBasicResult(resultMessage, editState, action, conflict);
        }
    });
}


// [수정] 상담 이력 로드 (최신이 위로 오도록 정렬 보강)
async function loadConsultLogs(uuid, refresh = false) { // uuid는 유지(호출부 호환), 내부는 textId 사용
  const listEl = document.getElementById('md-consult-list');
  if (!listEl) return;
  const member = String(uuid || g_current_member_id || ''), owner = memberDetailOwner();
  if (!owner || member !== String(g_current_member_id || '') || window.frameElement?.hidden) return;
  const textId = document.getElementById('md-id-text').innerText;
  if (!refresh && memberConsultRead?.owner === owner && memberConsultRead.member === member
      && memberConsultRead.textId === textId && isCurrentMemberDetailRead(memberConsultRead.read)) return memberConsultRead.promise;
  cancelMemberConsultRead();
  const read = beginMemberDetailRead('consult', uuid || g_current_member_id);
  if (!isCurrentMemberDetailRead(read)) return;
  if (memberConsultReadView?.owner !== owner || memberConsultReadView.member !== member
      || memberConsultReadView.textId !== textId) listEl.replaceChildren();
  const view = {owner,member,textId,status:'loading',message:'상담 이력을 불러오는 중입니다.'};
  memberConsultReadView = view;

  if (!textId || textId === '-' || textId === 'ID없음') {
    view.status = 'unavailable';view.message = '';
    listEl.innerHTML = '<div class="text-center text-muted py-3 small">조합원 번호가 없어 조회할 수 없습니다.</div>';
    syncMemberConsultReadUi();
    return;
  }
  const controller = new AbortController();
  let timer, cancel;
  const stopped = new Promise(resolve => {
    cancel = () => { clearTimeout(timer);resolve({cancelled:true});controller.abort(); };
    timer = setTimeout(() => { resolve({error:{code:'CONSULT_READ_TIMEOUT'}});controller.abort(); },15000);
  });
  const request = {owner,member,textId,read,cancel,promise:null};
  memberConsultRead = request;
  const current = () => memberConsultRead === request && memberConsultReadView === view
      && isCurrentMemberDetailRead(read) && owner === memberDetailOwner() && !window.frameElement?.hidden;
  syncMemberConsultReadUi();
  request.promise = (async () => {
  try {
  const result = await Promise.race([stopped,Promise.resolve().then(() => {
    if (!current()) return {cancelled:true};
    const query = _supabase.rpc('get_member_consultations', {p_member_id:textId});
    return typeof query.abortSignal === 'function' ? query.abortSignal(controller.signal) : query;
  }).catch(error => ({error}))]);
  if (result.cancelled || !current()) return;
  const {data,error} = result;
  if (error) {
    view.status = 'failed';
    const code = String(error.code || ''), status = Number(error.status || result.status);
    view.message = code === 'CONSULT_READ_TIMEOUT' ? '조회가 오래 걸리고 있습니다. 다시 확인해 주세요.'
      : status === 429 || code === '429' ? '조회 요청이 많습니다. 잠시 후 다시 확인해 주세요.'
      : [401,403].includes(status) || ['42501','PGRST301'].includes(code) ? '상담 이력 조회 권한을 확인하지 못했습니다. 로그인·권한을 확인한 뒤 다시 확인해 주세요.'
      : '상담 이력을 불러오지 못했습니다. 다시 확인해 주세요.';
    return;
  }
  view.status = 'ready';view.message = '';
  listEl.innerHTML = '';

  if (!data || data.length === 0) {
    listEl.innerHTML = '<div class="text-center text-muted py-3 small">상담 이력이 없습니다.</div>';
    return;
  }

  // ★ 핵심: 최근 이력이 위로 오도록(created_at 기준 내림차순)
  const sorted = [...data].sort((a, b) => {
    const at = a.created_at ? new Date(a.created_at).getTime() : 0;
    const bt = b.created_at ? new Date(b.created_at).getTime() : 0;
    return bt - at;
  });

  sorted.forEach(log => {
    const dateStr = formatAdminMemberKstDateTime(log.created_at, '-');

    listEl.innerHTML += `
      <div class="list-group-item bg-light border-0 mb-1 rounded">
        <div class="d-flex justify-content-between">
          <small class="fw-bold text-dark">${escapeHtml(log.author_email || '관리자')}</small>
          <small class="text-muted" style="font-size:0.8em">${escapeHtml(dateStr)}</small>
        </div>
        <div class="mt-1 text-secondary" style="font-size:0.9rem; white-space: pre-wrap;">${escapeHtml(log.content || '')}</div>
      </div>
    `;
  });
  } catch (_) {
    if (current()) {
      view.status = 'failed';
      view.message = '상담 이력을 불러오지 못했습니다. 다시 확인해 주세요.';
    }
  } finally {
    clearTimeout(timer);
    if (memberConsultRead === request) {
      memberConsultRead = null;
      syncMemberConsultReadUi();
    }
  }
  })();
  return request.promise;
}


// [수정] 상담 등록 (UUID 대신 텍스트 ID 사용)
async function addConsultLog() {
const state = memberConsultState;
if (!state || state.owner !== memberDetailOwner() || state.member !== String(g_current_member_id || '')
    || memberConsultPending.has(state.key) || window.frameElement?.hidden) return;
const inputEl = document.getElementById('md-consult-input');
const content = inputEl.value;

if(!content.trim()) return myAlert('내용을 입력하세요.', 'warning');

const userEmail = document.getElementById('adminProfile') ? document.getElementById('adminProfile').innerText : 'admin';
const textId = document.getElementById('md-id-text').innerText; // 화면에 있는 텍스트 ID

if(!textId || textId === '-') return myAlert('조합원 번호가 없는 사용자입니다.', 'warning');

retainMemberConsultEdit();
memberConsultPending.add(state.key);
const button = document.getElementById('member-consult-submit');
if (button) button.disabled = true;
showLoading(true);
try {
const { error } = await _supabase.rpc('add_consultation', {
p_member_id: textId,
p_author_email: userEmail,
p_content: content
});
if (error) throw error;
if (state.owner !== memberDetailOwner()) return;
if (memberConsultState?.key === state.key) {
    if (inputEl.value === content) {
        inputEl.value = '';
        window.ErpWorkspaceResume?.checkpoint(inputEl);
    }
    retainMemberConsultEdit();
    if (!window.frameElement?.hidden) void loadConsultLogs(state.member, true);
} else if (memberConsultDrafts.get(state.key) === content) {
    memberConsultDrafts.delete(state.key);
}
} catch (error) {
    if (state.owner === memberDetailOwner() && memberConsultState?.key === state.key) {
        CoopSafeLog.error('[erp/admin_member] operation failed', error);
        myAlert('등록 실패: ' + error.message, 'error');
    }
} finally {
    memberConsultPending.delete(state.key);
    if (memberConsultState?.key === state.key && state.owner === memberDetailOwner() && button) button.disabled = false;
    showLoading(false);
}
}


// 5. 자금 로드 (출자금, 기부금 등) - Phase 2에서는 '조회' 위주


function formatManagedFamilyBirthDisplay(member) {
    if (String(member?.member_type || '').trim() === '단체') return '-';

    const birthDateText = formatMemberExportBirthDateText(member?.birth_date);
    if (birthDateText !== '-') return birthDateText;

    return formatMemberExportBirthDateFromRrnDisplay(member?.rrn_display);
} // End of formatManagedFamilyBirthDisplay

function getManagedFamilyStatusClass(status) {
    const value = String(status || '');
    if (value === '승인대기') return 'bg-danger';
    if (value === '탈퇴') return 'bg-secondary';
    return 'bg-success';
} // End of getManagedFamilyStatusClass

function getManagedFamilyRelationBadge(relationKind, member) {
    if (relationKind === 'parent') {
        return '<span class="badge bg-primary">보호자/관리자</span>';
    }
    if (member?.member_type === '단체') {
        return '<span class="badge bg-info">🏢 단체</span>';
    }
    if (member?.join_category === '가족') {
        return '<span class="badge bg-warning text-dark">👶 자녀</span>';
    }
    return '<span class="badge bg-secondary">기타</span>';
} // End of getManagedFamilyRelationBadge

// [수정] 가족/단체 목록 로드 (내가 관리자인 계정 + 나를 관리하는 계정 조회)
async function loadMemberFamily(parentId, options = {}) {
    const tbody = document.getElementById('md-family-list');
    if (!tbody) return {ok:false,stale:true};
    const owner = memberDetailOwner();
    const member = String(parentId || '');
    if (!owner || !member || member !== String(g_current_member_id || '') || window.frameElement?.hidden
        || isAdminMemberSiteProfile()) return {ok:false,stale:true};
    if (!options.refresh && memberFamilyRead?.owner === owner && memberFamilyRead.member === member
        && isCurrentMemberDetailRead(memberFamilyRead.read)) return memberFamilyRead.promise;
    cancelMemberFamilyRead();
    const read = beginMemberDetailRead('family', parentId);
    if (!isCurrentMemberDetailRead(read)) return {ok:false,stale:true};
    if (memberFamilyRetry?.owner !== owner || memberFamilyRetry.read.memberId !== member) tbody.replaceChildren();
    const view = {read,owner,status:'loading',pending:true,message:options.verifyPermission
        ? '권한과 가족·단체 목록을 확인하는 중입니다.' : '가족·단체 목록을 불러오는 중입니다.'};
    memberFamilyRetry = view;
    const controller = new AbortController();let timer,cancel;
    const stopped = new Promise(resolve => {
        cancel = () => {clearTimeout(timer);resolve({cancelled:true});controller.abort();};
        timer = setTimeout(() => {resolve({error:{code:'MEMBER_FAMILY_READ_TIMEOUT'}});controller.abort();},15000);
    });
    const request = {owner,member,read,cancel,promise:null};memberFamilyRead = request;
    const current = () => memberFamilyRead === request && memberFamilyRetry === view
        && owner === memberDetailOwner() && isCurrentMemberDetailRead(read) && !window.frameElement?.hidden;
    syncMemberFamilyReadUi();
    const readQuery = async query => {
        const result = await (typeof query.abortSignal === 'function' ? query.abortSignal(controller.signal) : query);
        if (result?.error) throw {...result.error,status:result.status || result.error.status};
        return result;
    };
    const work = Promise.resolve().then(async () => {
    if (!current()) return {cancelled:true};
    if (options.verifyPermission) {
        // Use the same server-owned runtime/module checks without enforce's late redirects/cache effects.
        const {data:runtime} = await readQuery(_supabase.rpc('get_my_erp_runtime'));
        if (!current()) return {cancelled:true};
        if (!runtime || runtime.is_active === false || String(runtime.coop_id || '') !== String(g_adminMemberRuntime?.coop_id || '')
            || !window.ErpRuntimeGuard.isModuleEnabled(runtime,'member_admin')
            || !window.ErpRuntimeGuard.isModuleAssigned(runtime,'member_admin')) throw {code:'FAMILY_READ_PERMISSION'};
        view.message = '가족·단체 목록을 불러오는 중입니다.';syncMemberFamilyReadUi();
    }

    // 2. DB 조회
    // 뷰에는 manager_id가 없을 수 있으므로 원본 테이블을 조회합니다.
    const familySelect = 'id, name, birth_date, rrn_display, status, member_type, join_category, join_date, manager_id';
    const { data: currentMember } = await readQuery(scopeAdminTenant(_supabase
        .from('coop_members')
        .select('id, manager_id')
        .eq('id', parentId))
        .maybeSingle());
    if (!current()) return {cancelled:true};
    if (!currentMember) throw {code:'FAMILY_CURRENT_NOT_FOUND'};

    const { data: childList } = await readQuery(scopeAdminTenant(_supabase
        .from('coop_members')
        .select(familySelect))
        .eq('manager_id', parentId)
        .order('join_date', { ascending: false }));
    if (!current()) return {cancelled:true};

    let parentMember = null;
    if (currentMember?.manager_id) {
        const { data: parentData } = await readQuery(scopeAdminTenant(_supabase
            .from('coop_members')
            .select(familySelect + ', member_id')
            .eq('id', currentMember.manager_id))
            .maybeSingle());
        if (!current()) return {cancelled:true};
        if (!parentData) throw {code:'FAMILY_MANAGER_NOT_FOUND'};
        parentMember = parentData;
    }

    const familyRows = [];
    if (parentMember) {
        familyRows.push({
            relationKind: 'parent',
            member: parentMember,
            managedId: parentId,
            managerId: parentMember.id
        });
    }

    (childList || []).forEach((member) => {
        familyRows.push({
            relationKind: 'child',
            member,
            managedId: member.id,
            managerId: parentId
        });
    });

    // 3. 데이터 없음 처리
    if (familyRows.length === 0) {
        return {html:'<tr role="row"><td role="cell" colspan="5" class="text-center text-muted small py-3">연결된 가족이나 단체가 없습니다.</td></tr>',rows:[],member:currentMember,manager:parentMember};
    }

    // 4. 목록 렌더링
    let html = '';

    familyRows.forEach(({ relationKind, member: m }, index) => {
        const typeBadge = getManagedFamilyRelationBadge(relationKind, m);
        const birthDisplay = formatManagedFamilyBirthDisplay(m);
        const statusClass = getManagedFamilyStatusClass(m.status);
        const safeNameText = escapeHtml(m.name || '-');
        const safeBirthDisplay = escapeHtml(birthDisplay);
        const safeStatus = escapeHtml(m.status || '-');

        html += `
            <tr role="row">
                <td role="cell"><span class="member-family-label" aria-hidden="true">관계</span><span class="member-family-value">${typeBadge}</span></td>
                <td role="cell" class="fw-bold"><span class="member-family-label" aria-hidden="true">이름</span><span class="member-family-value">${safeNameText}</span></td>
                <td role="cell" class="small"><span class="member-family-label" aria-hidden="true">생년월일</span><span class="member-family-value">${safeBirthDisplay}</span></td>
                <td role="cell"><span class="member-family-label" aria-hidden="true">상태</span><span class="member-family-value"><span class="badge ${statusClass}">${safeStatus}</span></span></td>
                <td role="cell"><span class="member-family-label" aria-hidden="true">관리</span><div class="member-family-actions">
                    <button type="button" class="btn btn-xs btn-outline-dark border" data-family-action="detail" data-family-index="${index}">
                        상세보기
                    </button>
                    <button type="button" class="btn btn-xs btn-outline-danger border" data-family-action="disconnect" data-family-index="${index}">
                        연결 해제
                    </button>
                </div></td>
            </tr>
        `;
    });
    return {html,rows:familyRows,member:currentMember,manager:parentMember};
    }).catch(error => ({error}));
    request.promise = (async () => {
        try {
            const result = await Promise.race([work,stopped]);
            if (!current() || result.cancelled) return {ok:false,stale:true};
            if (result.error) {
                const code = String(result.error.code || ''), status = Number(result.error.status || 0);
                const message = code === 'MEMBER_FAMILY_READ_TIMEOUT' ? '조회가 오래 걸리고 있습니다. 목록을 다시 불러와 주세요.'
                    : status === 429 || code === '429' ? '조회 요청이 많습니다. 잠시 후 목록을 다시 불러와 주세요.'
                    : [401,403].includes(status) || ['42501','PGRST301','FAMILY_READ_PERMISSION'].includes(code)
                        ? '가족·단체 목록의 조회 권한을 확인하지 못했습니다. 로그인·권한을 확인한 뒤 다시 불러와 주세요.'
                    : code === 'FAMILY_CURRENT_NOT_FOUND' ? '선택한 조합원 정보를 확인하지 못했습니다. 목록을 다시 불러와 주세요.'
                    : code === 'FAMILY_MANAGER_NOT_FOUND' ? '연결된 보호자·관리자 정보를 확인하지 못했습니다. 목록을 다시 불러와 주세요.'
                    : '가족·단체 목록을 불러오지 못했습니다. 목록을 다시 불러와 주세요.';
                CoopSafeLog.warn?.('[loadMemberFamily] read unavailable', {status:status || 0,timeout:code === 'MEMBER_FAMILY_READ_TIMEOUT'});
                return showMemberFamilyReadFailure(read,owner,message);
            }
            view.pending = false;view.status = 'ready';view.message = '';view.rows = result.rows;tbody.innerHTML = result.html;
            syncMemberAccountManagerFromFamily(view,result.member,result.manager);
            return {ok:true,read};
        } finally {
            clearTimeout(timer);
            if (memberFamilyRead === request) {memberFamilyRead = null;syncMemberFamilyReadUi();}
        }
    })();
    return request.promise;
}

function getManagedLinkErrorMessage(error) {
    const message = String(error?.message || error || '');
    if (message.includes('GROUP_ALREADY_MANAGED')) {
        return '이미 다른 관리자에게 연결된 단체입니다. 먼저 기존 연결을 해제한 뒤 다시 연결해 주세요.';
    }
    if (message.includes('MANAGED_MEMBER_LINK_MISMATCH')) {
        return '현재 상세 조합원에게 연결된 계정이 아닙니다. 목록을 새로고침한 뒤 다시 확인해 주세요.';
    }
    if (message.includes('MANAGED_MEMBER_NOT_FOUND')) {
        return '연결된 계정을 찾을 수 없습니다.';
    }
    if (message.includes('GROUP_NOT_FOUND')) {
        return '단체 계정을 찾을 수 없습니다.';
    }
    if (message.includes('MANAGER_NOT_FOUND')) {
        return '관리자 계정을 찾을 수 없습니다.';
    }
    if (message.includes('COOP_CONTEXT_REQUIRED')) {
        return '조합 정보를 확인할 수 없습니다. 다시 로그인해 주세요.';
    }
    return message || '처리 중 오류가 발생했습니다.';
}

function confirmDisconnectManagedMember(managedId, managedName, memberType, managerId) {
    const view = memberFamilyRetry;
    if (!isCurrentMemberFamilyView(view) || memberDisconnectConfirmation || hasPendingMemberFamilyDisconnect(view)) return;
    const row = view.rows?.find(item => String(item.managedId) === String(managedId)
        && String(item.managerId) === String(managerId || view.read.memberId));
    if (!row) return;
    const intent = {view,owner:view.owner,member:view.read.memberId,epoch:memberDisconnectEpoch,
        managed:String(row.managedId),manager:String(row.managerId),started:false,accepted:false,cancelled:false};
    const current = () => !intent.cancelled && intent.epoch === memberDisconnectEpoch
        && intent.owner === memberDetailOwner() && isCurrentMemberDetailRead(view.read)
        && intent.member === String(document.getElementById('md-uid')?.value || '')
        && !window.frameElement?.hidden && document.getElementById('memberDetailModal')?.classList.contains('show');
    const message = text => {if (current() && memberFamilyRetry === view) {view.message = text;syncMemberFamilyReadUi();}};
    memberDisconnectConfirmation = intent;
    const typeLabel = String(row.member.member_type || '').includes('단체') ? '단체' : '개인/가족';
    const msg = `'${row.member.name || '선택한 계정'}' ${typeLabel} 연결을 해제하시겠습니까?\n계정은 삭제되지 않고, 현재 조합원과의 관리 연결만 해제됩니다.`;
    myConfirm(msg,async () => {
        if (intent.started || !current() || !isCurrentMemberFamilyView(view)) return;
        intent.started = true;
        const key = JSON.stringify([intent.owner,intent.managed,intent.manager]);
        if (memberDisconnectPending.has(key)) return;
        memberDisconnectPending.set(key,intent);
        let writeTimer, settledView = view;
        const boundedRead = async makeQuery => {
            const controller = new AbortController();let timer;
            try {
                const query = makeQuery();
                return await Promise.race([
                    Promise.resolve(typeof query.abortSignal === 'function' ? query.abortSignal(controller.signal) : query),
                    new Promise((_,reject) => {timer = setTimeout(() => {controller.abort();reject(new Error('DISCONNECT_READ_TIMEOUT'));},15000);})
                ]);
            } finally {clearTimeout(timer);}
        };
        try {
            message('연결 해제 권한을 확인하는 중입니다.');
            const gate = await boundedRead(() => _supabase.rpc('get_my_erp_runtime'));
            if (!current()) return;
            const runtime = gate?.data;
            if (gate?.error || !runtime || runtime.is_active === false
                || String(runtime.coop_id || '') !== String(g_adminMemberRuntime?.coop_id || '')
                || !window.ErpRuntimeGuard.isModuleEnabled(runtime,'member_admin')
                || !window.ErpRuntimeGuard.isModuleAssigned(runtime,'member_admin')) {
                message('연결 해제 권한을 확인하지 못했습니다. 로그인·권한을 확인하고 목록을 다시 불러와 주세요.');return;
            }
            message('연결 해제를 처리하는 중입니다. 같은 요청을 다시 보내지 않습니다.');
            writeTimer = setTimeout(() => message('아직 처리 결과를 확인하지 못했습니다. 목록 다시 불러오기로 현재 연결을 확인해 주세요.'),15000);
            intent.dispatched = true;
            let writeError;
            try {
                const result = await _supabase.rpc('disconnect_managed_member',{managed_uuid:intent.managed,manager_uuid:intent.manager});
                writeError = result?.error;
            } catch (error) {writeError = error;}
            clearTimeout(writeTimer);
            if (!current()) return;
            let verified;
            try {
                verified = await boundedRead(() => scopeAdminTenant(_supabase.from('coop_members')
                    .select('id, manager_id, rep_uuid').eq('id',intent.managed)).maybeSingle());
            } catch (_) { /* An accepted write may still have succeeded. Never resend it here. */ }
            if (!current()) return;
            const member = verified?.data;
            if (verified?.error || !member) {
                message('처리 결과를 확인하지 못했습니다. 목록을 다시 불러와 현재 연결을 확인해 주세요.');return;
            }
            if (String(member.manager_id || member.rep_uuid || '') === intent.manager) {
                const denied = ['42501','PGRST301'].includes(String(writeError?.code || '')) || [401,403].includes(Number(writeError?.status));
                message(denied ? '연결 해제 권한을 확인하지 못했습니다. 로그인·권한을 확인한 뒤 다시 시도해 주세요.'
                    : '연결이 아직 유지되어 있습니다. 목록을 다시 불러온 뒤 확인해 주세요.');return;
            }
            const cached = findCachedAdminMember(intent.managed);
            if (cached) {cached.manager_id = member.manager_id;cached.rep_uuid = member.rep_uuid;}
            const refresh = loadMemberFamily(intent.member,{refresh:true});
            settledView = memberFamilyRetry;
            const result = await refresh;
            if (result.ok && isCurrentMemberDetailRead(result.read) && memberFamilyRetry?.read === result.read
                && intent.owner === memberDetailOwner() && !window.frameElement?.hidden
                && document.getElementById('memberDetailModal')?.classList.contains('show')) {
                memberFamilyRetry.message = '선택한 관리 연결이 해제된 것을 확인했습니다.';syncMemberFamilyReadUi();
            }
        } catch (_) {
            message(intent.dispatched ? '처리 결과를 확인하지 못했습니다. 목록을 다시 불러와 현재 연결을 확인해 주세요.'
                : '권한 확인이 지연되거나 연결되지 않았습니다. 해제 요청은 보내지 않았습니다. 목록을 다시 불러온 뒤 시도해 주세요.');
        } finally {
            clearTimeout(writeTimer);
            if (memberDisconnectPending.get(key) === intent) memberDisconnectPending.delete(key);
            if (memberDisconnectConfirmation === intent) memberDisconnectConfirmation = null;
            syncMemberFamilyReadUi();
            await refreshMemberFamilyAfterDisconnect(intent,settledView);
        }
    });
    const modal = document.getElementById('customConfirmModal'), button = document.getElementById('btnConfirmYes');
    intent.button = button;
    // Only this confirmation owns the latch; shared confirmation behavior in other menus is unchanged.
    if (button) {
        const accept = button.onclick;
        button.onclick = event => {
            if (intent.accepted || !current() || !isCurrentMemberFamilyView(view)) {event?.preventDefault();return;}
            intent.accepted = true;
            accept?.call(button,event);
            if (modal?.dataset.adminMemberModalOpening === '1') modal.addEventListener('shown.bs.modal',() => {
                if (document.getElementById('btnConfirmYes') === button && modal.classList.contains('show')) bootstrap.Modal.getInstance(modal)?.hide();
            },{once:true});
        };
    }
    modal?.addEventListener('hidden.bs.modal',() => {
        if (!intent.accepted && !intent.started) {
            intent.cancelled = true;
            if (memberDisconnectConfirmation === intent) memberDisconnectConfirmation = null;
        }
    },{once:true});
}

// ================================================================
// [기능] 자금 관리 (출자/기부 CRUD)
// ================================================================

// [수정] 에디터 모달 열기 (삭제 버튼 제어 로직 추가)
let g_fundDonationJournalCompleted = false;
let g_fundDonationOriginalNote = '', g_fundDonationInitialMemo = '';
function getDonationNoteParts(note) {
    const rawNote = String(note || '');
    return { completed: rawNote.includes('[전표완료]'), memo: rawNote.replace(/\[전표완료\]/g, '').trim() };
}

function renderDonationJournalStatus(completed) {
    return completed
        ? '<span class="badge bg-success bg-opacity-10 text-success border">전표 완료</span>'
        : '<span class="badge bg-light text-muted border">미처리</span>';
}

function openFundEditor(type, rowDataStr) {
    const owner=memberDetailOwner(), member=String(g_current_member_id || '');
    if (!owner || !member || window.frameElement?.hidden || (memberFundState?.busy&&!memberFundState.existingWrite) || !['capital','donation'].includes(type)
        || (type==='donation' && isAdminMemberSiteProfile())) return;
    captureMemberFundDraft();
    memberFundState?.rejoinRead?.abort();
    let record=null;
    try {record=rowDataStr ? JSON.parse(decodeURIComponent(rowDataStr)) : null;}
    catch (_) {return myAlert('내역을 불러오지 못했습니다. 다시 열어주세요.','error');}
    const key=JSON.stringify([owner,member,type,record?.id || 'new']);
    const held=memberFundDrafts.get(key);
    memberFundState=null;
    const modalEl = document.getElementById('fundEditorModal');
    modalEl.querySelectorAll('input,select,button').forEach(node=>{node.disabled=false;});
    const titleEl = document.getElementById('fund-modal-title');
    const delBtn = document.getElementById('btn-fund-delete'); // 삭제 버튼

    // 필드 초기화
    document.getElementById('fund-edit-type').value = type;
    document.getElementById('fund-edit-id').value = '';
    const memberJoinDate = String(g_current_member_row?.join_date || '').slice(0, 10);
    document.getElementById('fund-date').value = type === 'capital'
        && !rowDataStr
        && isAdminMemberSiteProfile()
        && /^\d{4}-\d{2}-\d{2}$/.test(memberJoinDate)
        ? memberJoinDate
        : getAdminMemberKstDateString();
    document.getElementById('fund-amount').value = '';
    document.getElementById('fund-note').value = '';
    const rejoinReason=document.getElementById('rejoin-fund-reason');if(rejoinReason)rejoinReason.value='';
    g_fundDonationJournalCompleted = false;
    g_fundDonationOriginalNote = ''; g_fundDonationInitialMemo = '';
    const journalWrap = document.getElementById('fund-journal-status-wrap');
    journalWrap.hidden = type === 'capital';
    document.getElementById('fund-journal-status').innerHTML = renderDonationJournalStatus(false);
    document.getElementById('fund-depositor').value = '';

    // UI 분기 (출자금 vs 기부금)
    if (type === 'capital') {
        titleEl.innerText = '💰 출자금 입금 내역';
        titleEl.className = 'modal-title fw-bold text-success';
        document.getElementById('fund-method-group').style.display = 'none';
        document.getElementById('fund-depositor-group').style.display = 'block';

        if (!rowDataStr) document.getElementById('fund-depositor').value = document.getElementById('md-name').value;
    } else {
        titleEl.innerText = '🎁 자산수증이익 내역';
        titleEl.className = 'modal-title fw-bold text-primary';
        document.getElementById('fund-method-group').style.display = 'block';
        document.getElementById('fund-depositor-group').style.display = 'none';
        setMemberFundMethod('transfer');
    }

    // ★ [핵심] 수정 모드 vs 신규 모드
    if (rowDataStr) {
        // 수정 모드: 데이터 채우기 & 삭제 버튼 보이기
        try {
            const data = JSON.parse(decodeURIComponent(rowDataStr));
            document.getElementById('fund-edit-id').value = data.id;
            document.getElementById('fund-date').value = data.deposit_date || data.donation_date;
            document.getElementById('fund-amount').value = data.amount;
            document.getElementById('fund-note').value = data.note || '';

            if (type !== 'capital') {
                const noteParts = getDonationNoteParts(data.note);
                g_fundDonationJournalCompleted = noteParts.completed;
                g_fundDonationOriginalNote = String(data.note || '');
                g_fundDonationInitialMemo = noteParts.memo;
                document.getElementById('fund-note').value = noteParts.memo;
                document.getElementById('fund-journal-status').innerHTML = renderDonationJournalStatus(noteParts.completed);
            }

            if(type === 'capital') document.getElementById('fund-depositor').value = data.depositor || '';
            else setMemberFundMethod(Object.prototype.hasOwnProperty.call(data,'type') ? data.type : data.payment_method ?? null);

            // 삭제 버튼 노출
            delBtn.style.display = 'block';
        } catch (e) { CoopSafeLog.error("[erp/admin_member] operation failed", e); }
    } else {
        // 신규 모드: 삭제 버튼 숨김
        delBtn.style.display = 'none';
    }

    const state={key,owner,member,type,id:record?.id || null,source:memberFundSource(type,record),request:null,memberTextId:document.getElementById('md-id-text').innerText,
        baseline:memberFundSnapshot(),busy:false,uncertain:false,completed:false,
        firstDeposit:['','승인대기'].includes(String(g_current_member_row?.status??'').trim()),
        journalCompleted:g_fundDonationJournalCompleted,journalOriginal:g_fundDonationOriginalNote,journalMemo:g_fundDonationInitialMemo};
    memberFundState=held ? {...held,busy:false,completed:false,rejoinControl:null,rejoinRead:null,rejoinReceipt:null,rejoinMessage:'',
        existingReceipt:null,existingPreparing:false,existingWrite:false,existingLoadFailed:false,existingMessage:''} : state;
    if (held) {
        if (type==='donation') setMemberFundMethod(new Map(held.values).get('fund-method'));
        for (const [id,value] of held.values) {const node=document.getElementById(id);if(node)node.value=value;}
        g_fundDonationJournalCompleted=held.journalCompleted;
        g_fundDonationOriginalNote=held.journalOriginal;g_fundDonationInitialMemo=held.journalMemo;
        document.getElementById('fund-journal-status').innerHTML=renderDonationJournalStatus(held.journalCompleted);
    }
    syncMemberFundDraftStatus();
    modalEl.style.zIndex = 2000;
    if(state.id){
        const visiting=memberFundState;
        const prepare=()=>{
            void prepareExistingMemberFund(visiting);
            if(type==='capital')void readRejoinCapitalControl(visiting);
        };
        if(modalEl.classList.contains('show'))prepare();
        else modalEl.addEventListener('shown.bs.modal',prepare,{once:true});
    }
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
}

function setMemberFundReadState(type, state, label = '') {
    const prefix = { ledger: 'capital', donation: 'donation', points: 'point', dividends: 'dividend' }[type];
    if (!prefix) return;
    g_member_fund_status[type] = state;
    const total = document.getElementById(`md-${prefix}-total`);
    const meta = document.getElementById(`md-${prefix}-meta`);
    if (state !== 'ready' && total) total.innerText = '—';
    if (!meta) return;
    const actions = meta.closest('.fund-summary-card')?.querySelector('.fund-summary-actions');
    actions?.querySelector('[data-member-fund-retry]')?.remove();
    meta.replaceChildren(document.createTextNode(label || (state === 'ready' ? '' : state === 'loading' ? '불러오는 중…' : '조회 실패')));
    if (state === 'error' && actions) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-sm btn-outline-secondary ms-2';
        button.textContent = '다시 조회';
        button.dataset.memberFundRetry = type;
        button.onclick = retryMemberFunds;
        actions.append(button);
    }
}

function retryMemberFunds() {
    const member = g_current_member_row;
    if (!member || String(member.id || member.member_uid || member.uid || '') !== String(g_current_member_id || '')) return;
    return loadMemberFunds(g_current_member_id, member.member_id, true);
}

function resetMemberFundsSummaryCards() {
    globalHistoryData = {
        ledger: [],
        donations: [],
        points: [],
        dividends: []
    };

    ['ledger', 'donation', 'points', 'dividends'].forEach(type => setMemberFundReadState(type, 'loading'));
} // End of resetMemberFundsSummaryCards

function isFinalizedDividendBatchStatus(status) {
    return ['FINALIZED', 'PAYMENT_READY', 'PARTIALLY_PAID', 'PAID'].includes(String(status || ''));
} // End of isFinalizedDividendBatchStatus

async function loadMemberRewardAndDividendSummary(uuid, textId) {
    const read = beginMemberDetailRead('rewards', uuid);
    if (!isCurrentMemberDetailRead(read)) return;
    try {
    const pointTotalEl = document.getElementById('md-point-total');
    const pointMetaEl = document.getElementById('md-point-meta');
    const dividendTotalEl = document.getElementById('md-dividend-total');
    const dividendMetaEl = document.getElementById('md-dividend-meta');

    if (pointMetaEl) pointMetaEl.innerText = '조회 중...';
    if (dividendMetaEl) dividendMetaEl.innerText = '조회 중...';

    if (textId && textId !== 'ID없음' && textId !== '-') {
        const { data: points, error: pointError } = await runAdminMemberRead(() =>
            _supabase.rpc('erp_get_member_usage_points', { p_member_text_id: textId })
        ).catch(error => ({ data: null, error }));
        if (!isCurrentMemberDetailRead(read)) return;

        if (pointError || !Array.isArray(points)) {
            CoopSafeLog.warn("조합원 이용실적 보상 원장 로드 실패:", { code: pointError?.code || 'USAGE_POINTS_READ_FAILED' });
            globalHistoryData.points = [];
            setMemberFundReadState('points', 'error', '이용실적 조회 실패');
        } else {
            setMemberFundReadState('points', 'ready');
            const pointRows=points;
            globalHistoryData.points=pointRows.slice(0,500);
            const pointTotal = globalHistoryData.points.reduce((sum, row) => sum + normalizeDividendExportNumber(row.change_amount), 0);
            if (pointTotalEl) pointTotalEl.innerText = `${Math.trunc(pointTotal).toLocaleString('ko-KR')} 원`;
            if (pointMetaEl) pointMetaEl.innerText = pointRows.length>500
                ? '500건 초과 · 최근 500건 합계'
                : `${globalHistoryData.points.length.toLocaleString('ko-KR')}건 기준`;
        }
    } else if (pointMetaEl) {
        setMemberFundReadState('points', 'ready');
        if (pointTotalEl) pointTotalEl.innerText = '0 원';
        pointMetaEl.innerText = '조합원 번호 없음';
    }

    if (uuid) {
        const { data: dividendItems, error: dividendError } = await scopeAdminTenant(_supabase
            .from('coop_dividend_batch_items')
            .select('id,batch_id,capital_dividend_gross,usage_dividend_gross,gross_amount,income_tax_amount,local_income_tax_amount,net_amount,payment_status,payment_due_date,paid_at,created_at'))
            .eq('member_uuid', uuid)
            .order('created_at', { ascending: false })
            .limit(200);
        if (!isCurrentMemberDetailRead(read)) return;

        if (dividendError) {
            CoopSafeLog.warn("조합원 확정 배당 내역 로드 실패:", dividendError);
            globalHistoryData.dividends = [];
            setMemberFundReadState('dividends', 'error', '배당금 조회 실패');
            return;
        }

        const items = Array.isArray(dividendItems) ? dividendItems : [];
        const batchIds = [...new Set(items.map((item) => item.batch_id).filter(Boolean))];
        const batchMap = new Map();

        if (batchIds.length > 0) {
            const { data: batches, error: batchError } = await scopeAdminTenant(_supabase
                .from('coop_dividend_batches')
                .select('id,fiscal_year,title,status,payment_due_date,period_start,period_end'))
                .in('id', batchIds);
            if (!isCurrentMemberDetailRead(read)) return;

            if (batchError) {
                CoopSafeLog.warn("조합원 배당 회차 메타 로드 실패:", batchError);
                globalHistoryData.dividends = [];
                setMemberFundReadState('dividends', 'error', '배당금 조회 실패');
                return;
            } else {
                (batches || []).forEach((batch) => batchMap.set(String(batch.id), batch));
            }
        }

        globalHistoryData.dividends = items
            .map((item) => {
                const batch = batchMap.get(String(item.batch_id)) || {};
                return {
                    ...item,
                    fiscal_year: batch.fiscal_year || '-',
                    title: batch.title || '-',
                    status: batch.status || item.payment_status,
                    payment_due_date: item.payment_due_date || batch.payment_due_date,
                    payment_base_date: item.paid_at || item.payment_due_date || batch.payment_due_date,
                    total_amount: item.gross_amount
                };
            })
            .filter((item) => isFinalizedDividendBatchStatus(item.status));

        const unpaidRows = globalHistoryData.dividends.filter((item) => {
            return normalizeDividendExportNumber(item.net_amount) > 0
                && !['PAID', 'CANCELED'].includes(String(item.payment_status || ''));
        });
        const unpaidTotal = unpaidRows.reduce((sum, item) => sum + normalizeDividendExportNumber(item.net_amount), 0);

        setMemberFundReadState('dividends', 'ready');
        if (dividendTotalEl) dividendTotalEl.innerText = `${Math.trunc(unpaidTotal).toLocaleString('ko-KR')} 원`;
        if (dividendMetaEl) {
            dividendMetaEl.innerText = globalHistoryData.dividends.length > 0
                ? `확정 ${globalHistoryData.dividends.length.toLocaleString('ko-KR')}건 · 미지급 ${unpaidRows.length.toLocaleString('ko-KR')}건`
                : '확정 배당 내역 없음';
        }
    } else if (dividendMetaEl) {
        setMemberFundReadState('dividends', 'error', '조합원 정보 확인 필요');
    }
    } catch (error) {
        if (!isCurrentMemberDetailRead(read)) return;
        CoopSafeLog.error('[loadMemberRewardAndDividendSummary] load failed', error);
        ['points', 'dividends'].forEach(type => {
            if (g_member_fund_status[type] === 'loading') {
                globalHistoryData[type] = [];
                setMemberFundReadState(type, 'error');
            }
        });
    }
} // End of loadMemberRewardAndDividendSummary

function calculateMemberFundTotal(rows) {
    return (Array.isArray(rows) ? rows : []).reduce((total, row) => {
        const amount = Number(row?.amount || 0);
        return Number.isFinite(amount) ? total + amount : total;
    }, 0);
} // End of calculateMemberFundTotal

function updateMemberFundSummary(type, rows) {
    const safeRows = Array.isArray(rows) ? rows : [];
    const capital = type === 'capital';
    setMemberFundReadState(capital ? 'ledger' : 'donation', 'ready');
    const totalEl = document.getElementById(capital ? 'md-capital-total' : 'md-donation-total');
    const metaEl = document.getElementById(capital ? 'md-capital-meta' : 'md-donation-meta');
    const dateKey = capital ? 'deposit_date' : 'donation_date';
    const total = calculateMemberFundTotal(safeRows);
    const latestDate = safeRows.reduce((latest, row) => {
        const date = String(row?.[dateKey] || '').slice(0, 10);
        return date > latest ? date : latest;
    }, '');

    if (totalEl) totalEl.innerText = `${total.toLocaleString('ko-KR')} 원`;
    if (metaEl) {
        metaEl.innerText = safeRows.length > 0
            ? `총 ${safeRows.length.toLocaleString('ko-KR')}건${latestDate ? ` · 최근 ${latestDate}` : ''}`
            : '등록된 내역 없음';
    }
} // End of updateMemberFundSummary

// 조합원 자금 요약과 상세 모달이 같은 조회 결과를 재사용한다.
async function readCapitalNotificationSendPermission() {
    const controller = new AbortController();
    let timer;
    try {
        let request = _supabase.rpc('erp_member_capital_alert_options');
        if (typeof request.abortSignal === 'function') request = request.abortSignal(controller.signal);
        return await Promise.race([request, new Promise((_, reject) => {
            timer = setTimeout(() => { controller.abort(); reject(new Error('CAPITAL_SEND_PERMISSION_TIMEOUT')); }, 15000);
        })]);
    } catch (error) { return { data: false, error }; }
    finally { clearTimeout(timer); }
}

function canSendCurrentCapitalNotification(eventType, registration) {
    const kind = eventType === 'capital_membership_complete' ? eventType : 'capital_reflection';
    if (registration) return !isAdminMemberSiteProfile() && !window.frameElement?.hidden
        && !!registration.owner && registration.owner === memberDetailOwner() && registration.alerts?.[kind] === true;
    const state = globalHistoryData.capitalNotificationRead;
    return !isAdminMemberSiteProfile() && !!state && !state.busy && state.alerts?.[kind] === true
        && !state.sendPermissionFailed && isCurrentMemberDetailRead(state.read)
        && state.actor === String(adminCertificateAuthId || '')
        && state.coop === String(g_adminMemberRuntime?.coop_id || '')
        && !window.frameElement?.hidden && canAccessAdminMemberTab('members');
}

async function retryMemberCapitalNotificationStatus(button) {
    const state = globalHistoryData.capitalNotificationRead;
    if (!(state?.failed || state?.sendPermissionFailed) || state.busy || !isCurrentMemberDetailRead(state.read)
        || state.actor !== String(adminCertificateAuthId || '')
        || state.coop !== String(g_adminMemberRuntime?.coop_id || '')
        || window.frameElement?.hidden || !canAccessAdminMemberTab('members')) return;
    state.busy = true;
    if (button) button.disabled = true;
    const read = beginMemberDetailRead('capitalNotifications', state.uuid);
    const controller = new AbortController();
    let timer, result, sendPermission;
    try {
        let request = _supabase.rpc('admin_list_member_capital_notification_status', { p_member_text_id: state.textId });
        if (typeof request.abortSignal === 'function') request = request.abortSignal(controller.signal);
        [result, sendPermission] = await Promise.race([Promise.all([request, readCapitalNotificationSendPermission()]), new Promise((_, reject) => {
            timer = setTimeout(() => { controller.abort(); reject(new Error('CAPITAL_STATUS_READ_TIMEOUT')); }, 15000);
        })]);
    } catch (error) { result = { error }; }
    finally { clearTimeout(timer); state.busy = false; }
    if (globalHistoryData.capitalNotificationRead !== state || !isCurrentMemberDetailRead(state.read)
        || !isCurrentMemberDetailRead(read) || window.frameElement?.hidden
        || state.actor !== String(adminCertificateAuthId || '') || state.coop !== String(g_adminMemberRuntime?.coop_id || '')
        || !canAccessAdminMemberTab('members')) return;
    const failed = !!result?.error;
    if (failed) CoopSafeLog.error('출자금 알림 상태 로드 실패:', { code: result.error?.code || 'CAPITAL_STATUS_READ_FAILED' });
    const statuses = new Map((Array.isArray(result?.data) ? result.data : []).map(row => [String(row.capital_id), row]));
    globalHistoryData.ledger = globalHistoryData.ledger.map(row => {
        const clean = { ...row };
        Object.keys(clean).filter(key => key.startsWith('capital_notification_')).forEach(key => { delete clean[key]; });
        if (failed) return { ...clean, capital_notification_read_failed: true };
        const status = statuses.get(String(row.id));
        if (!status) return clean;
        return { ...clean, capital_notification_event_type: status.notification_event_type,
            capital_notification_status: status.delivery_status, capital_notification_error_code: status.error_code,
            capital_notification_requested_at: status.requested_at, capital_notification_accepted_at: status.accepted_at,
            capital_notification_attempt_count: status.attempt_count };
    });
    globalHistoryData.capitalNotificationRead = { ...state, failed, alerts: sendPermission?.error ? null : sendPermission?.data, sendPermissionFailed: !!sendPermission?.error };
    if (activeMemberHistoryType === 'ledger' && document.getElementById('memberHistoryModal')?.classList.contains('show')) renderMemberHistoryContent('ledger');
}

async function loadMemberFunds(uuid, textId, reset=false) {
    void updateRejoinCapitalRecoveryHint();
    void updateExistingFundRecoveryHint();
    const read = beginMemberDetailRead('funds', uuid);
    const actor = String(adminCertificateAuthId || ''), coop = String(g_adminMemberRuntime?.coop_id || '');
    if (!isCurrentMemberDetailRead(read)) return;
    if (reset) resetMemberFundsSummaryCards();
    else {
        ['ledger', 'donation', 'points', 'dividends'].forEach(type => setMemberFundReadState(type, 'loading'));
    }
    g_member_detail_requests.rewards = (g_member_detail_requests.rewards || 0) + 1;

    const safeTextId = String(textId || '').trim();
    const hasTextId = !!safeTextId && !['ID없음', '-'].includes(safeTextId);
    const safeUuid = String(uuid || '').trim();

    const readFailure = error => ({ data: null, error });
    const capitalPromise = Promise.resolve().then(() => fetchAdminMemberCapitalRows(safeTextId)).catch(readFailure);

    const capitalNotificationPromise = hasTextId && !isAdminMemberSiteProfile()
        ? Promise.resolve().then(() => _supabase.rpc('admin_list_member_capital_notification_status', {
            p_member_text_id: safeTextId
        })).catch(readFailure)
        : Promise.resolve({ data: [], error: null });

    let donationQuery = null;
    if (!isAdminMemberSiteProfile() && hasTextId) {
        donationQuery = scopeAdminTenant(_supabase
            .from('coop_donations')
            .select('*'))
            .eq('member_id', safeTextId)
            .order('donation_date', { ascending: false })
            .order('created_at', { ascending: false, nullsFirst: false })
            .order('id', { ascending: false });
    } else if (!isAdminMemberSiteProfile() && safeUuid) {
        donationQuery = scopeAdminTenant(_supabase
            .from('coop_donations')
            .select('*'))
            .eq('member_uid', safeUuid)
            .order('donation_date', { ascending: false })
            .order('created_at', { ascending: false, nullsFirst: false })
            .order('id', { ascending: false });
    }
    const donationPromise = Promise.resolve(donationQuery || { data: [], error: null }).catch(readFailure);

    const [capitalResult, donationResult, capitalNotificationResult, sendPermission] = await Promise.all([
        capitalPromise,
        donationPromise,
        capitalNotificationPromise,
        hasTextId && !isAdminMemberSiteProfile() ? readCapitalNotificationSendPermission() : Promise.resolve({data:false,error:null})
    ]);
    if (!isCurrentMemberDetailRead(read) || actor !== String(adminCertificateAuthId || '') || coop !== String(g_adminMemberRuntime?.coop_id || '')) return;
    if (capitalResult.error) CoopSafeLog.error("출자금 로드 실패:", capitalResult.error);
    if (donationResult.error) CoopSafeLog.error("기부금 로드 실패:", donationResult.error);
    if (capitalNotificationResult.error) CoopSafeLog.error("출자금 알림 상태 로드 실패:", capitalNotificationResult.error);
    globalHistoryData.capitalNotificationRead = {
        read, uuid, textId: safeTextId, failed: !!capitalNotificationResult.error,
        alerts: sendPermission.error ? null : sendPermission.data, sendPermissionFailed: !!sendPermission.error,
        actor: String(adminCertificateAuthId || ''), coop: String(g_adminMemberRuntime?.coop_id || '')
    };

    const capitalNotificationMap = new Map();
    (Array.isArray(capitalNotificationResult.data) ? capitalNotificationResult.data : []).forEach(function (row) {
        capitalNotificationMap.set(String(row?.capital_id || ''), row);
    });
    globalHistoryData.ledger = (Array.isArray(capitalResult.data) ? capitalResult.data : []).map(function (row) {
        if (capitalNotificationResult.error) return { ...row, capital_notification_read_failed: true };
        const notification = capitalNotificationMap.get(String(row?.id || ''));
        if (!notification) return row;
        return {
            ...row,
            capital_notification_event_type: notification.notification_event_type,
            capital_notification_status: notification.delivery_status,
            capital_notification_error_code: notification.error_code,
            capital_notification_requested_at: notification.requested_at,
            capital_notification_accepted_at: notification.accepted_at,
            capital_notification_attempt_count: notification.attempt_count
        };
    });
    globalHistoryData.donations = Array.isArray(donationResult.data) ? donationResult.data : [];
    if (capitalResult.error) {
        globalHistoryData.ledger = [];
        setMemberFundReadState('ledger', 'error', '출자금 조회 실패');
    } else updateMemberFundSummary('capital', globalHistoryData.ledger);
    if (donationResult.error) {
        globalHistoryData.donations = [];
        setMemberFundReadState('donation', 'error', '자산수증이익 조회 실패');
    } else if (!isAdminMemberSiteProfile()) updateMemberFundSummary('donation', globalHistoryData.donations);

    if (activeMemberHistoryType === 'ledger' && document.getElementById('memberHistoryModal')?.classList.contains('show')) renderMemberHistoryContent('ledger');

    if (!isAdminMemberSiteProfile()) await loadMemberRewardAndDividendSummary(uuid, textId);
} // End of loadMemberFunds

// [최종] 자금 내역 삭제 함수
async function deleteFundData() {
    const state=memberFundState;
    if(!activeNewCapitalEditor(state)||state.busy||state.uncertain||!ordinaryExistingFund(state)
        ||!state.existingReceipt||state.existingReceipt.read().entry||state.existingReceipt.read().blocked)return;
    const before=JSON.stringify(memberFundSnapshot());
    myConfirm('이 내역을 삭제할까요?',async()=>{
        if(!activeNewCapitalEditor(state)||state.busy||state.existingReceipt.read().entry)return;
        if(before!==JSON.stringify(memberFundSnapshot()))return myAlert('작성 내용이 바뀌었습니다. 다시 확인해 주세요.','warning');
        return processExistingMemberFund(state,'delete',{});
    });
}

let capitalNotificationPromptState = {
    context: null,
    onComplete: null,
    sending: false
};

function normalizeCapitalNotificationPromptContext(value) {
    const source = value && typeof value === 'object' ? value : {};
    const capitalId = Number(source.capital_id || source.capitalId || 0);
    const reflectionAmount = Number(source.reflection_amount || source.reflectionAmount || 0);
    const balanceAfter = Number(source.balance_after || source.balanceAfter || 0);
    const eventType = String(source.event_type || source.notification_event_type || source.eventType || '').trim();
    return {
        capitalId: Number.isInteger(capitalId) && capitalId > 0 ? capitalId : 0,
        memberName: String(source.member_name || source.memberName || '조합원').trim() || '조합원',
        memberTextId: String(source.member_text_id || source.memberTextId || '').trim(),
        reflectionDate: String(source.reflection_date || source.reflectionDate || '').slice(0, 10),
        reflectionAmount: Number.isFinite(reflectionAmount) ? reflectionAmount : 0,
        balanceAfter: Number.isFinite(balanceAfter) ? balanceAfter : 0,
        eventType: eventType === 'capital_membership_complete'
            ? 'capital_membership_complete'
            : 'capital_reflection',
        notificationKind: eventType === 'capital_membership_complete'
            ? 'membership_complete'
            : 'capital_reflection'
    };
} // End of normalizeCapitalNotificationPromptContext

function getCapitalNotificationDisplayCopy(context) {
    const membershipComplete = context?.notificationKind === 'membership_complete';
    return membershipComplete
        ? {
            title: '조합원 가입 완료 알림톡',
            subtitle: '첫 출자금 납입과 조합원 가입이 완료되었습니다.',
            description: '위 내용으로 조합원 가입 완료 안내를 보낼까요? 나중에 출자금 내역에서 다시 발송할 수 있습니다.',
            label: '조합원 가입 완료 알림톡'
        }
        : {
            title: '출자금 반영 알림톡',
            subtitle: '출자금 원장 저장은 완료되었습니다.',
            description: '위 내용으로 조합원에게 공식 반영 안내를 보낼까요? 나중에 출자금 내역에서 다시 발송할 수 있습니다.',
            label: '출자금 반영 알림톡'
        };
} // End of getCapitalNotificationDisplayCopy

function setCapitalNotificationFeedback(message, type) {
    const feedbackEl = document.getElementById('capitalNotificationFeedback');
    if (!feedbackEl) return;
    const safeMessage = String(message || '').trim();
    feedbackEl.className = `capital-notification-feedback alert mt-3 mb-0 alert-${type === 'danger' ? 'danger' : 'warning'}`;
    feedbackEl.textContent = safeMessage;
    feedbackEl.classList.toggle('d-none', !safeMessage);
} // End of setCapitalNotificationFeedback

function setCapitalNotificationSending(sending) {
    capitalNotificationPromptState.sending = sending === true;
    const laterButton = document.getElementById('capitalNotificationLaterButton');
    const sendButton = document.getElementById('capitalNotificationSendButton');
    const sendLabel = sendButton?.querySelector('.capital-notification-send-label');
    const spinner = document.getElementById('capitalNotificationSpinner');
    if (laterButton) laterButton.disabled = capitalNotificationPromptState.sending;
    if (sendButton) sendButton.disabled = capitalNotificationPromptState.sending;
    if (sendLabel) sendLabel.classList.toggle('d-none', capitalNotificationPromptState.sending);
    if (spinner) spinner.classList.toggle('d-none', !capitalNotificationPromptState.sending);
} // End of setCapitalNotificationSending

function completeCapitalNotificationPrompt(result) {
    if (capitalNotificationPromptState.sending) return;
    const modalEl = document.getElementById('capitalNotificationConfirmModal');
    const onComplete = capitalNotificationPromptState.onComplete;
    const notificationKind = capitalNotificationPromptState.context?.notificationKind || 'capital_reflection';
    capitalNotificationPromptState.onComplete = null;

    const finish = function () {
        capitalNotificationPromptState.context = null;
        if (typeof onComplete !== 'function') return;
        try {
            Promise.resolve(onComplete({
                ...(result || { outcome: 'deferred' }),
                notificationKind
            })).catch(function (error) {
                CoopSafeLog.error("[capital notification] completion failed:", error);
                myAlert('후속 화면 처리 중 오류가 발생했습니다: ' + (error?.message || error), 'error');
            });
        } catch (error) {
            CoopSafeLog.error("[capital notification] completion failed:", error);
            myAlert('후속 화면 처리 중 오류가 발생했습니다: ' + (error?.message || error), 'error');
        }
    };

    const modalInstance = modalEl ? bootstrap.Modal.getInstance(modalEl) : null;
    if (modalEl && modalInstance && modalEl.classList.contains('show')) {
        modalEl.addEventListener('hidden.bs.modal', finish, { once: true });
        moveFocusOutsideModal(modalEl);
        modalInstance.hide();
        return;
    }
    finish();
} // End of completeCapitalNotificationPrompt

function deferCapitalNotificationPrompt() {
    completeCapitalNotificationPrompt({ outcome: 'deferred' });
} // End of deferCapitalNotificationPrompt

function openCapitalNotificationPrompt(context, onComplete, registration = null) {
    const normalized = normalizeCapitalNotificationPromptContext(context);
    if (!normalized.capitalId) {
        if (typeof onComplete === 'function') onComplete({ outcome: 'unavailable' });
        return;
    }
    normalized.registration = registration;
    if (!canSendCurrentCapitalNotification(normalized.eventType,registration)) {
        if (typeof onComplete === 'function') onComplete({ outcome: 'deferred', notificationKind: normalized.notificationKind });
        return;
    }

    capitalNotificationPromptState.context = normalized;
    capitalNotificationPromptState.onComplete = typeof onComplete === 'function' ? onComplete : null;
    setCapitalNotificationSending(false);
    setCapitalNotificationFeedback('', 'warning');

    const memberEl = document.getElementById('capitalNotificationMember');
    const dateEl = document.getElementById('capitalNotificationDate');
    const amountEl = document.getElementById('capitalNotificationAmount');
    const balanceEl = document.getElementById('capitalNotificationBalance');
    const titleEl = document.getElementById('capitalNotificationConfirmTitle');
    const subtitleEl = document.getElementById('capitalNotificationSubtitle');
    const descriptionEl = document.getElementById('capitalNotificationDescription');
    const displayCopy = getCapitalNotificationDisplayCopy(normalized);
    if (titleEl) titleEl.textContent = displayCopy.title;
    if (subtitleEl) subtitleEl.textContent = displayCopy.subtitle;
    if (descriptionEl) descriptionEl.textContent = displayCopy.description;
    if (memberEl) {
        memberEl.textContent = normalized.memberTextId
            ? `${normalized.memberName} (${normalized.memberTextId})`
            : normalized.memberName;
    }
    if (dateEl) dateEl.textContent = normalized.reflectionDate || '-';
    if (amountEl) amountEl.textContent = `${normalized.reflectionAmount.toLocaleString('ko-KR')}원`;
    if (balanceEl) balanceEl.textContent = `${normalized.balanceAfter.toLocaleString('ko-KR')}원`;

    const laterButton = document.getElementById('capitalNotificationLaterButton');
    const sendButton = document.getElementById('capitalNotificationSendButton');
    if (laterButton) laterButton.onclick = deferCapitalNotificationPrompt;
    if (sendButton) sendButton.onclick = sendCapitalReflectionNotification;

    const modalEl = document.getElementById('capitalNotificationConfirmModal');
    applyAdminMemberModalLayer(modalEl);
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
} // End of openCapitalNotificationPrompt

function getCapitalNotificationOutcomeMessage(result) {
    const outcome = String(result?.outcome || '').trim();
    const label = result?.notificationKind === 'membership_complete'
        ? '조합원 가입 완료 알림톡'
        : '출자금 반영 알림톡';
    if (outcome === 'accepted') {
        return { message: `${label} 발송이 접수되었습니다.`, type: 'success' };
    }
    if (outcome === 'processing') {
        return { message: '이미 발송 처리 중인 알림입니다. 출자금 내역에서 상태를 확인할 수 있습니다.', type: 'warning' };
    }
    if (outcome === 'unknown') {
        return { message: '발송 결과를 확정할 수 없어 중복 발송을 막았습니다. 솔라피 발송 내역을 확인해주세요.', type: 'warning' };
    }
    if (outcome === 'unavailable') {
        return { message: '출자금은 저장되었지만 알림 발송 정보를 준비하지 못했습니다.', type: 'warning' };
    }
    return {
        message: result?.notificationKind === 'membership_complete'
            ? (canSendCurrentCapitalNotification('capital_membership_complete') ? '조합원 가입이 완료되었으며 가입 완료 알림톡은 나중에 출자금 내역에서 발송할 수 있습니다.' : '조합원 상태가 정상으로 변경되었습니다.')
            : (canSendCurrentCapitalNotification() ? '출자금은 저장되었으며 알림톡은 나중에 출자금 내역에서 발송할 수 있습니다.' : '출자금은 저장되었습니다.'),
        type: 'success'
    };
} // End of getCapitalNotificationOutcomeMessage

async function sendApprovedExtraCapitalNotification(capitalId) {
    const numericCapitalId = Number(capitalId || 0);
    if (!Number.isInteger(numericCapitalId) || numericCapitalId <= 0) {
        return {
            outcome: 'unavailable',
            message: '승인과 장부 기록은 완료되었지만 알림톡 발송 대상 원장을 확인하지 못했습니다.',
            type: 'warning'
        };
    }

    try {
        const { data, error } = await invokeAdminMemberEdgeFunction('send-capital-reflection-kakao', {
            capitalId: numericCapitalId
        });
        if (error) {
            const detail = await getAdminMemberEdgeErrorMessage(error);
            return {
                outcome: 'failed',
                message: `승인과 장부 기록은 완료되었지만 알림톡 발송 요청에 실패했습니다. 출자금 내역에서 다시 보낼 수 있습니다.\n${detail}`,
                type: 'warning'
            };
        }

        if (data?.accepted === true) {
            return {
                outcome: 'accepted',
                message: '출자금 반영 알림톡 발송이 접수되었습니다.',
                type: 'success'
            };
        }

        const skipped = String(data?.skipped || '').trim();
        const deliveryStatus = String(data?.delivery_status || '').trim();
        if (skipped === 'already_attempted' && deliveryStatus === 'accepted') {
            return {
                outcome: 'accepted',
                message: '출자금 반영 알림톡은 이미 발송 접수되었습니다.',
                type: 'success'
            };
        }
        if (skipped === 'already_attempted' && deliveryStatus === 'processing') {
            return {
                outcome: 'processing',
                message: '출자금 반영 알림톡이 이미 발송 처리 중입니다.',
                type: 'warning'
            };
        }
        if (skipped === 'already_attempted' && deliveryStatus === 'unknown') {
            return {
                outcome: 'unknown',
                message: '알림톡 발송 결과를 확정할 수 없어 중복 발송을 막았습니다. 솔라피 발송 내역을 확인해주세요.',
                type: 'warning'
            };
        }
        if (skipped === 'template_not_sendable') {
            return {
                outcome: 'deferred',
                message: '승인과 장부 기록은 완료되었지만 템플릿이 아직 발송 가능한 상태가 아닙니다. 출자금 내역에서 다시 보낼 수 있습니다.',
                type: 'warning'
            };
        }
        if (skipped === 'member_phone_unavailable') {
            return {
                outcome: 'deferred',
                message: '승인과 장부 기록은 완료되었지만 조합원 전화번호가 없거나 형식이 올바르지 않아 알림톡을 보내지 못했습니다.',
                type: 'warning'
            };
        }
        if (skipped === 'kakao_member_alerts_disabled') {
            return {
                outcome: 'deferred',
                message: '승인과 장부 기록은 완료되었지만 이 조합의 조합원 알림톡 기능이 꺼져 있습니다.',
                type: 'warning'
            };
        }
        if (skipped === 'kakao_capital_reflection_not_configured') {
            return {
                outcome: 'deferred',
                message: '승인과 장부 기록은 완료되었지만 출자금 반영 알림톡 설정이 완료되지 않았습니다.',
                type: 'warning'
            };
        }
        if (skipped === 'kakao_first_capital_not_configured') {
            return {
                outcome: 'deferred',
                message: '승인과 장부 기록은 완료되었지만 조합원 가입 완료 알림톡 설정이 완료되지 않았습니다.',
                type: 'warning'
            };
        }
        return {
            outcome: 'deferred',
            message: '승인과 장부 기록은 완료되었지만 알림톡 발송이 완료되지 않았습니다. 출자금 내역에서 다시 보낼 수 있습니다.',
            type: 'warning'
        };
    } catch (error) {
        CoopSafeLog.error("[sendApprovedExtraCapitalNotification] failed:", error);
        return {
            outcome: 'failed',
            message: '승인과 장부 기록은 완료되었지만 알림톡 발송 요청 중 오류가 발생했습니다. 출자금 내역에서 다시 보낼 수 있습니다.',
            type: 'warning'
        };
    }
} // End of sendApprovedExtraCapitalNotification

async function sendCapitalReflectionNotification() {
    if (capitalNotificationPromptState.sending) return;
    const prompt = capitalNotificationPromptState.context;
    if (!canSendCurrentCapitalNotification(prompt?.eventType,prompt?.registration)) {
        setCapitalNotificationFeedback('현재 권한으로는 알림을 보낼 수 없습니다.', 'warning');
        return;
    }
    const context = capitalNotificationPromptState.context;
    if (!context?.capitalId) {
        setCapitalNotificationFeedback('발송할 출자금 내역을 확인할 수 없습니다.', 'danger');
        return;
    }

    setCapitalNotificationFeedback('', 'warning');
    setCapitalNotificationSending(true);
    try {
        const { data, error } = await invokeAdminMemberEdgeFunction('send-capital-reflection-kakao', {
            capitalId: context.capitalId
        });
        if (error) throw error;

        if (data?.accepted === true) {
            setCapitalNotificationSending(false);
            completeCapitalNotificationPrompt({ outcome: 'accepted' });
            return;
        }

        const skipped = String(data?.skipped || '').trim();
        const deliveryStatus = String(data?.delivery_status || '').trim();
        if (skipped === 'already_attempted' && ['accepted', 'processing', 'unknown'].includes(deliveryStatus)) {
            setCapitalNotificationSending(false);
            completeCapitalNotificationPrompt({ outcome: deliveryStatus });
            return;
        }
        if (skipped === 'template_not_sendable') {
            setCapitalNotificationFeedback('템플릿이 아직 발송 가능한 상태가 아닙니다. 검수 승인 후 이 내역에서 다시 보내주세요.', 'warning');
            return;
        }
        if (skipped === 'member_phone_unavailable') {
            setCapitalNotificationFeedback('조합원 전화번호가 없거나 형식이 올바르지 않습니다. 기본 정보를 수정한 뒤 다시 보내주세요.', 'warning');
            return;
        }
        if (skipped === 'kakao_member_alerts_disabled') {
            setCapitalNotificationFeedback('이 조합의 조합원 알림톡 기능이 꺼져 있습니다.', 'warning');
            return;
        }
        if (skipped === 'kakao_capital_reflection_not_configured') {
            setCapitalNotificationFeedback('출자금 반영 알림톡 설정이 완료되지 않았습니다.', 'warning');
            return;
        }
        if (skipped === 'kakao_first_capital_not_configured') {
            setCapitalNotificationFeedback('조합원 가입 완료 알림톡 설정이 완료되지 않았습니다.', 'warning');
            return;
        }
        setCapitalNotificationFeedback('발송이 완료되지 않았습니다. 잠시 후 다시 시도해주세요.', 'warning');
    } catch (error) {
        CoopSafeLog.error("[sendCapitalReflectionNotification] failed:", error);
        setCapitalNotificationFeedback('알림톡 발송 요청에 실패했습니다: ' + (error?.message || error), 'danger');
    } finally {
        setCapitalNotificationSending(false);
    }
} // End of sendCapitalReflectionNotification

function openCapitalNotificationFromHistory(capitalId) {
    const numericCapitalId = Number(capitalId || 0);
    const item = (Array.isArray(globalHistoryData.ledger) ? globalHistoryData.ledger : []).find(function (row) {
        return Number(row?.id || 0) === numericCapitalId;
    });
    if (!item) {
        myAlert('출자금 내역을 다시 불러온 뒤 시도해주세요.', 'warning');
        return;
    }

    if (!canSendCurrentCapitalNotification(item.capital_notification_event_type)) return;
    const context = {
        capital_id: numericCapitalId,
        member_name: String(document.getElementById('md-name')?.value || '조합원').trim() || '조합원',
        member_text_id: String(document.getElementById('md-id-text')?.innerText || '').trim(),
        reflection_date: item.deposit_date,
        reflection_amount: item.amount,
        balance_after: calculateMemberFundTotal(globalHistoryData.ledger),
        event_type: item.capital_notification_event_type
    };
    openCapitalNotificationPrompt(context, async function (result) {
        const memberUid = String(document.getElementById('md-uid')?.value || '').trim();
        const memberTextId = String(document.getElementById('md-id-text')?.innerText || '').trim();
        await loadMemberFunds(memberUid, memberTextId, true);
        if (activeMemberHistoryType === 'ledger') renderMemberHistoryContent('ledger');
        if (String(result?.outcome || '') !== 'deferred') {
            const outcomeMessage = getCapitalNotificationOutcomeMessage(result);
            myAlert(outcomeMessage.message, outcomeMessage.type);
        }
    });
} // End of openCapitalNotificationFromHistory

function continueAfterCapitalNotification(result) {
    const outcomeMessage = getCapitalNotificationOutcomeMessage(result);
    myAlert(outcomeMessage.message, outcomeMessage.type);
} // End of continueAfterCapitalNotification

function applyActivatedMemberStatusToAdminUi(memberTextId,memberUid,nextJoinDate) {
    const statusEl = document.getElementById('md-status');
    if (statusEl) statusEl.value = '정상';

    if (g_current_member_row) g_current_member_row.status = '정상';
    if (Array.isArray(g_members)) {
        g_members.forEach((member) => {
            if (String(member?.member_id || '') === String(memberTextId || '')) {
                member.status = '정상';
            }
        });
    }
    applyConfirmedAdminMemberJoinDate(memberUid,memberTextId,nextJoinDate);
    if(Array.isArray(g_members))renderMemberTable(g_members);
} // End of applyActivatedMemberStatusToAdminUi

function promptMemberActivationAfterCapitalSave(memberTextId, memberUid, capitalContext, registration = null) {
    const canNotify = () => canSendCurrentCapitalNotification('capital_membership_complete',registration);
    const owner=memberDetailOwner();
    const current=()=>owner&&owner===memberDetailOwner()&&(registration ? registration.owner===owner : String(g_current_member_id||'')===String(memberUid))
        && !window.frameElement?.hidden;
    const safeMemberTextId = String(memberTextId || '').trim();
    if (!safeMemberTextId || safeMemberTextId === 'ID없음' || safeMemberTextId === '-') return;

    const capitalId = Number(capitalContext?.capital_id || 0);
    if (!Number.isInteger(capitalId) || capitalId <= 0) {
        myAlert('출자금은 저장되었지만 정상 전환에 필요한 원장 번호를 확인하지 못했습니다.', 'warning');
        return;
    }

    const memberName = String((registration ? capitalContext.member_name : document.getElementById('md-name')?.value) || '해당 조합원').trim() || '해당 조합원';
    const head=capitalContext?.existing_first?'기존 첫 출자금을 확인했습니다. 입금은 다시 등록하지 않았습니다.'
        : `${memberName} 조합원의 첫 출자금이 저장되었습니다.`;
    const message=head+'\n조합원 상태를 정상(정조합원)으로 변경할까요?'
        +(canNotify()?'\n\n정상 전환 후 가입 완료 알림톡 발송 여부를 선택할 수 있습니다.':'');

    myConfirm(message, async () => {
        if(!current())return;
        showLoading(true);
        let data,error;
        try {
            ({data,error}=await window.ERPReadDeadline.run(signal=>_supabase.rpc('admin_activate_member_after_first_capital_secure',
                {p_member_text_id:safeMemberTextId,p_capital_id:capitalId}).retry(false).abortSignal(signal)));
        } catch (e) {error=e;}
        finally {showLoading(false);}
        if(!current())return;

        if (error) {
            myAlert(error.code==='MEMBER_FIRST_CAPITAL_NOT_VERIFIED'||error.message==='MEMBER_FIRST_CAPITAL_NOT_VERIFIED'
                ?'이번 가입의 첫 입금을 확인할 수 없습니다. 입금 내역을 확인해 주세요.'
                :'정상 전환 결과를 확인하지 못했습니다. 조합원 상세를 다시 열어 상태를 확인해 주세요.','warning');
            return;
        }

        if (data?.success === true && data?.current_status === '정상') {
            if (registration) {
                void fetchMembers();
                if (canNotify() && data.notification_available === true && Number(data.capital_id) === capitalId) {
                    openCapitalNotificationPrompt(data,continueAfterCapitalNotification,registration);
                } else myAlert('조합원 상태가 정상(정조합원)으로 변경되었습니다.');
                return;
            }
            applyActivatedMemberStatusToAdminUi(safeMemberTextId,memberUid,data.member_join_date);
            showLoading(true);
            try {
                await loadMemberFunds(memberUid, safeMemberTextId, true);
                if (activeMemberHistoryType === 'ledger') renderMemberHistoryContent('ledger');
            } finally {
                showLoading(false);
            }
            if(!current())return;
            loadDashboard();

            if (canNotify() && data?.notification_available === true && Number(data?.capital_id || 0) > 0) {
                openCapitalNotificationPrompt(data, async function (result) {
                    showLoading(true);
                    try {
                        await loadMemberFunds(memberUid, safeMemberTextId, true);
                        if (activeMemberHistoryType === 'ledger') renderMemberHistoryContent('ledger');
                    } finally {
                        showLoading(false);
                    }
                    continueAfterCapitalNotification(result);
                });
                return;
            }

            myAlert(
                !canNotify()
                    ? '조합원 상태가 정상(정조합원)으로 변경되었습니다.'
                    : (data.message || '조합원 상태가 정상(정조합원)으로 변경되었습니다. 가입 완료 알림은 출자금 내역에서 확인해주세요.'),
                isAdminMemberSiteProfile() ? 'success' : 'warning'
            );
            return;
        }

        myAlert(data?.message || '상태 변경 조건에 해당하지 않아 조합원 상태는 유지했습니다.', 'warning');
    });
} // End of promptMemberActivationAfterCapitalSave

function runAfterFundEditorClosed(callback) {
    const modalEl = document.getElementById('fundEditorModal');
    const modalInstance = modalEl ? bootstrap.Modal.getInstance(modalEl) : null;
    if (modalEl && modalInstance && modalEl.classList.contains('show')) {
        modalEl.addEventListener('hidden.bs.modal', callback, { once: true });
        modalInstance.hide();
        return;
    }
    callback();
} // End of runAfterFundEditorClosed

function completeMemberFundSave(state,data,isNewCapital) {
    if(!isCurrentMemberFund(state))return;
    const {type,member:memberUid,memberTextId}=state;
    state.completed=true;state.uncertain=false;memberFundDrafts.delete(state.key);
    memberFundFields().forEach(node=>window.ErpWorkspaceResume?.checkpoint(node));
    if(type==='capital'&&data?.member_join_date)acceptMemberFundJoinDate(state,data.member_join_date);
    const requiresActivation=isNewCapital&&data?.requires_activation===true;
    const hasCapitalNotificationPrompt=canSendCurrentCapitalNotification(data?.notification_event_type)&&isNewCapital&&!requiresActivation
        && Boolean(data?.capital_id)&&['capital_membership_complete','capital_reflection'].includes(data?.notification_event_type);
    if(!hasCapitalNotificationPrompt)void loadMemberFunds(memberUid,memberTextId,true);
    void loadDashboard();
    runAfterFundEditorClosed(()=>{
        if(!isCurrentMemberFund(state)||window.frameElement?.hidden)return;
        if(hasCapitalNotificationPrompt) {
            openCapitalNotificationPrompt(data,async result=>{
                if(!isCurrentMemberFund(state))return;
                showLoading(true);
                try {
                    await loadMemberFunds(memberUid,memberTextId,true);
                    if(activeMemberHistoryType==='ledger')renderMemberHistoryContent('ledger');
                } finally {showLoading(false);}
                if(isCurrentMemberFund(state))continueAfterCapitalNotification(result);
            });
        } else if(requiresActivation) {
            promptMemberActivationAfterCapitalSave(memberTextId,memberUid,data);
        } else {
            myAlert(data?.existing_first?'기존 첫 출자금을 확인했습니다. 입금은 다시 등록하지 않았습니다.':'성공적으로 저장되었습니다.');
        }
    });
}

async function saveOrCheckNewCapital(state,store,entry,values) {
    const current=()=>activeNewCapitalEditor(state);
    if(!current()||state.busy)return;
    captureMemberFundDraft();
    state.busy=true;state.checking=!!entry;syncMemberFundDraftStatus();
    const locked=Array.from(document.querySelectorAll('#fundEditorModal input,#fundEditorModal select,#fundEditorModal button'))
        .map(node=>[node,node.disabled]);
    locked.forEach(([node])=>{node.disabled=true;});
    try {
        let data;
        if(entry) {
            data=await readPendingNewCapital(state,store,entry);
        } else {
            entry=await store.claim({},current);
            if(!entry)return;
            if(!current()){store.clear(entry);return;}
            const outcome=await window.ERPWriteResult.send(()=>_supabase.rpc('admin_apply_member_fund_secure',{
                p_member_uuid:state.member,p_kind:'capital',p_action:'save',p_row_id:null,p_values:values,p_expected:null,p_request_key:entry.request
            }));
            if(outcome.state==='rejected'||outcome.state==='not_sent'){
                store.clear(entry);
                if(current())myAlert(outcome.error?.message==='FIRST_CAPITAL_DATE_INVALID'
                    ?'이전 가입 기간 종료일 이후의 실제 입금일을 확인해 주세요.'
                    : '입금을 저장하지 못했습니다. 입력값과 권한을 확인해 주세요.','warning');
                return;
            }
            data=outcome.data;
        }
        if(!current())return;
        if(data?.outcome==='saved'&&Number.isSafeInteger(Number(data.capital_id))&&Number(data.capital_id)>0) {
            if(store.clear(entry)||!store.read().entry)completeMemberFundSave(state,data,true);
        } else if(data?.outcome==='not_received'&&state.checking) {
            if(store.clear(entry)||!store.read().entry) {
                state.uncertain=false;
                myAlert('이전 요청은 접수되지 않았습니다. 입금 내용을 확인하고 다시 저장할 수 있습니다.','warning');
            }
        } else if(data?.outcome==='changed'&&state.checking) {
            // This is a known commit, not permission to repeat it. Return to the refreshed ledger.
            if(store.clear(entry)&&current()){
                state.uncertain=false;
                void loadMemberFunds(state.member,state.memberTextId,true);
                runAfterFundEditorClosed(()=>{if(isCurrentMemberFund(state))
                    myAlert('이전 입금이 반영된 뒤 원장 내역이 변경되었습니다. 최신 출자금 내역을 확인해 주세요.','warning');});
            }
        } else {
            myAlert(data?.outcome==='processing'?'이전 입금 요청을 처리 중입니다. 잠시 뒤 입금 결과를 다시 확인해 주세요.'
                :'입금 결과를 확인하지 못했습니다. 다시 저장하지 않고 입금 결과를 확인할 수 있습니다.','warning');
        }
    } catch (_) {
        if(current())myAlert('입금 결과를 확인하지 못했습니다. 입금 결과를 다시 확인해 주세요.','warning');
    } finally {
        state.busy=false;state.checking=false;
        if(isCurrentMemberFund(state)){
            locked.forEach(([node,disabled])=>{if(node.isConnected)node.disabled=disabled;});
            captureMemberFundDraft();syncMemberFundDraftStatus();
        }
    }
}

// [수정] 저장 실행 (Foreign Key 에러 방지 적용)
async function saveFundData() {
    const state=memberFundState;
    if (!isCurrentMemberFund(state) || state.busy || state.uncertain || window.frameElement?.hidden
        || !document.getElementById('fundEditorModal')?.classList.contains('show')) return;
    const store=newCapitalRequestStore(state),receipt=store?.read();
    if(sameExistingFund(state.existingReceipt?.read().entry,state))return processExistingMemberFund(state,null,null);
    if(ordinaryExistingFund(state)&&!state.existingReceipt)return prepareExistingMemberFund(state);
    if(state.type==='capital'&&state.id){
        const pending=state.rejoinReceipt?.read().entry;
        if(pending?.capital===Number(state.id))return processRejoinCapital(state,null,null);
        if(state.rejoinControl?.kind!=='ordinary'&&state.rejoinControl?.kind!=='linked')return;
        if(state.rejoinControl.kind==='linked'){
            const reason=document.getElementById('rejoin-fund-reason').value.trim();
            const amount=Number(ERPNumberInput.raw(document.getElementById('fund-amount').value));
            const date=document.getElementById('fund-date').value;
            if(!Number.isSafeInteger(amount)||amount<=0||!date)return myAlert('입금일과 금액을 확인해 주세요.','warning');
            if(!reason){document.getElementById('rejoin-fund-reason').focus();return myAlert('정정 사유를 입력해 주세요.','warning');}
            return processRejoinCapital(state,'correct',{amount,date,reason,note:document.getElementById('fund-note').value,
                depositor:document.getElementById('fund-depositor').value});
        }
    }
    if(receipt?.blocked)return;
    if(receipt?.entry)return saveOrCheckNewCapital(state,store,receipt.entry);
    // 1. 폼 데이터 수집
    const type = document.getElementById('fund-edit-type').value;

    // ID가 빈 문자열이면 null로 보내야 DB에서 INSERT로 인식함
    let idVal = document.getElementById('fund-edit-id').value;
    if (!idVal || idVal.trim() === '') idVal = null;

    const amount = Number(ERPNumberInput.raw(document.getElementById('fund-amount').value));
    const date = document.getElementById('fund-date').value;
    const memo = document.getElementById('fund-note').value;
    // Preserve the existing accounting marker; editing a memo never removes posting state.
    const note = type !== 'capital' && memo === g_fundDonationInitialMemo
        ? g_fundDonationOriginalNote
        : type !== 'capital' && g_fundDonationJournalCompleted && !memo.includes('[전표완료]')
            ? (memo ? `${memo} [전표완료]` : '[전표완료]')
            : memo;
    const isNewCapital = type === 'capital' && idVal === null;

    // 유효성 검사
    if (!Number.isSafeInteger(amount) || amount <= 0) return myAlert('정확한 금액을 입력해주세요.', 'warning');
    if (!date) return myAlert('날짜를 선택해주세요.', 'warning');

    // 현재 상세 모달에 띄워진 조합원 정보 가져오기
    const memberUid = document.getElementById('md-uid').value;           // UUID
    const memberTextId = document.getElementById('md-id-text').innerText; // 텍스트 ID (예: 2024-001)
    if (memberUid!==state.member || memberTextId!==state.memberTextId || type!==state.type || String(idVal || '')!==String(state.id || '')) return;
    if(isNewCapital&&store)return saveOrCheckNewCapital(state,store,null,{amount,date,note,
        depositor:document.getElementById('fund-depositor').value,first_deposit:state.firstDeposit});
    if(state.id){
        const values={amount,date,note};
        if(type==='capital')values.depositor=document.getElementById('fund-depositor').value;
        else {
            const method=document.getElementById('fund-method').value;
            values.method=method===''&&state.source?.method==null?null:method;
        }
        return processExistingMemberFund(state,'save',values);
    }
    captureMemberFundDraft();
    state.busy=true;syncMemberFundDraftStatus();
    const locked=Array.from(document.querySelectorAll('#fundEditorModal input,#fundEditorModal select,#fundEditorModal button')).map(node=>[node,node.disabled]);
    locked.forEach(([node])=>{node.disabled=true;});
    try {

    showLoading(true);

    const values={amount,date,note};
    if(type==='capital') values.depositor=document.getElementById('fund-depositor').value;
    else {
        const method=document.getElementById('fund-method').value;
        values.method=method==='' && state.source?.method==null ? null : method;
    }

    // 3. RPC 호출
    const { data, error } = await _supabase.rpc('admin_apply_member_fund_secure',memberFundRequest(state,'save',values));
    if (!isCurrentMemberFund(state)) return;

    showLoading(false);

    if (error) {
        if(error.message==='REJOIN_CAPITAL_USE_CORRECTION_OR_CANCEL'){
            queueMicrotask(()=>void readRejoinCapitalControl(state));
            myAlert('재가입 첫 입금은 정정·취소에서 처리해 주세요.','warning');return;
        }
        if (!error.code || /fetch|network|timeout/i.test(String(error.code))) state.uncertain=true;
        myAlert(error.message==='REJOIN_CAPITAL_DATE_OUTSIDE_ADMISSION'
            ?'재가입 입금일은 이전 가입 기간 종료일보다 앞서거나 오늘보다 늦을 수 없습니다.'
            :'저장 실패: ' + error.message, 'error');
    } else {
        if(data?.outcome==='conflict'){resolveMemberFundConflict(state,data.current);return;}
        if(data?.outcome!=='saved')throw Error('FUND_RESULT_UNCONFIRMED');
        completeMemberFundSave(state,data,false);
    }
    } catch (error) {
        if (isCurrentMemberFund(state)) {
            if (!state.completed) state.uncertain=true;
            myAlert(state.completed ? '저장했습니다. 목록을 다시 불러와 주세요.' : '저장 결과를 확인하지 못했습니다. 내역을 확인해 주세요.','warning');
        }
    } finally {
        state.busy=false;
        locked.forEach(([node,disabled])=>{if(node.isConnected)node.disabled=isCurrentMemberFund(state)?disabled:true;});
        if (isCurrentMemberFund(state)) {captureMemberFundDraft();syncMemberFundDraftStatus();}
        showLoading(false);
    }
} // End of saveFundData


// 1. [유틸] 알럿 -> 모달 대체
function myAlert(msg, type='success') {
const iconEl = document.getElementById('alertIcon');
const textEl = document.getElementById('alertText');
if (iconEl) {
iconEl.textContent = '';
const icon = document.createElement('i');
if (type === 'warning') {
icon.className = 'bi bi-exclamation-triangle-fill text-warning';
} else if (type === 'error') {
icon.className = 'bi bi-exclamation-triangle-fill text-danger';
} else {
icon.className = 'bi bi-check-circle-fill text-success';
}
icon.style.fontSize = '2rem';
iconEl.appendChild(icon);
}
if (textEl) textEl.textContent = msg || '';
bootstrap.Modal.getOrCreateInstance(document.getElementById('customAlertModal')).show();
}

function myConfirm(msg, callback) {
document.getElementById('confirmText').textContent = msg || '';
const btn = document.getElementById('btnConfirmYes');
const modalEl = document.getElementById('customConfirmModal');

// 이벤트 리스너 중복 방지를 위한 노드 복제 교체
const newBtn = btn.cloneNode(true);
btn.parentNode.replaceChild(newBtn, btn);

newBtn.onclick = () => {
const inst = bootstrap.Modal.getInstance(modalEl) || bootstrap.Modal.getOrCreateInstance(modalEl);
const runCallback = () => {
try {
Promise.resolve(callback()).catch((err) => {
CoopSafeLog.error("confirm callback failed:", err);
myAlert('처리 중 오류가 발생했습니다: ' + (err?.message || err), 'error');
});
} catch (err) {
CoopSafeLog.error("confirm callback failed:", err);
myAlert('처리 중 오류가 발생했습니다: ' + (err?.message || err), 'error');
}
};
modalEl.addEventListener('hidden.bs.modal', runCallback, { once: true });
moveFocusOutsideModal(modalEl);
requestAnimationFrame(() => moveFocusOutsideModal(modalEl));
inst.hide();
};
bootstrap.Modal.getOrCreateInstance(modalEl).show();
}

// 2. [유틸] 자동 하이픈 (HTML oninput="autoHyphen(this)" 연결 필요)

function autoHyphen(target) {
    // 숫자만 남기고 제거
    let val = target.value.replace(/[^0-9]/g, '');

    if(target.id === 'md-phone' || target.id === 'create-personal-phone' || target.id === 'create-group-phone') { // 전화번호
        if(val.length < 4) target.value = val;
        else if(val.length < 7) target.value = val.substr(0, 3) + '-' + val.substr(3);
        else if(val.length < 11) target.value = val.substr(0, 3) + '-' + val.substr(3, 3) + '-' + val.substr(6);
        else target.value = val.substr(0, 3) + '-' + val.substr(3, 4) + '-' + val.substr(7);

    } else if(target.id === 'md-rrn' || target.id === 'create-personal-rrn') { // 주민번호 (6-7)
        if(val.length < 7) target.value = val;
        else target.value = val.substr(0, 6) + '-' + val.substr(6, 7);

    } else if(target.id === 'md-corp-num' || target.id === 'create-group-corp-num') { // [추가] 법인번호 (6-7)
        // 예: 110111-1234567
        if(val.length < 7) target.value = val;
        else target.value = val.substr(0, 6) + '-' + val.substr(6);

    } else if(target.id === 'md-biz-num' || target.id === 'create-group-biz-num') { // [추가] 사업자번호 (3-2-5)
        // 예: 123-45-67890
        if(val.length < 4) target.value = val;
        else if(val.length < 6) target.value = val.substr(0, 3) + '-' + val.substr(3);
        else target.value = val.substr(0, 3) + '-' + val.substr(3, 2) + '-' + val.substr(5);
        updateDividendBusinessNumberHint(target);
    }
}



// 1. 단체 검색 모달 열기
function openGroupSearch() {
if (memberGroupConnectPending) return;
const state = createMemberGroupSearchState();
if (!state) return;
memberGroupSearchState = state;
memberGroupConfirmation = null;
document.getElementById('group-search-input').value = '';
document.getElementById('group-search-result').innerHTML = '';
const modalEl = document.getElementById('groupSearchModal');
if (modalEl) {
modalEl.addEventListener('shown.bs.modal', () => {
document.getElementById('group-search-input')?.focus();
}, { once: true });
bootstrap.Modal.getOrCreateInstance(modalEl).show();
}
}

// 2. 검색 실행
async function searchGroups() {
if (memberGroupConnectPending) return;
const keyword = document.getElementById('group-search-input').value.trim();
if (!isCurrentMemberGroupSearch()) {
    memberGroupSearchState = createMemberGroupSearchState();
    if (!isCurrentMemberGroupSearch()) return;
}
const state = memberGroupSearchState;
const list = document.getElementById('group-search-result');
if (!keyword) { state.read = null; state.result = null; list.textContent = '단체명을 입력하고 검색해 주세요.'; return; }
if (state.read?.keyword === keyword) return state.read.promise;
memberGroupConfirmation = null;
state.result = null;
const request = {keyword,promise:null};
state.read = request;
const current = () => isCurrentMemberGroupSearch(state) && state.read === request
    && document.getElementById('group-search-input').value.trim() === keyword;
list.innerHTML = '<div class="p-3 text-center text-muted">검색 중...</div>';
request.promise = (async () => {
try {
const { data, error } = await _supabase.rpc('search_groups', { keyword });
if (!current()) return;
if (error) throw error;
state.result = request;
list.innerHTML = '';

if(!data || data.length===0) { list.innerHTML = '<div class="p-3 text-center text-muted">결과 없음</div>'; return; }

    data.forEach(g => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'list-group-item list-group-item-action';
    if (g.rep_name) {
    btn.classList.add('list-group-item-warning');
    btn.title = '이미 관리자에게 연결된 단체입니다.';
    btn.addEventListener('click', () => {
    myAlert('이미 관리자에게 연결된 단체입니다. 먼저 기존 연결을 해제한 뒤 다시 연결해 주세요.', 'warning');
    });
    } else {
    btn.addEventListener('click', () => {
        if (isCurrentMemberGroupSearch(state) && state.result === request
            && document.getElementById('group-search-input').value.trim() === keyword)
            tryConnectGroup(g.id, g.name || '', g.rep_name || '',request);
    });
    }

    const row = document.createElement('div');
    row.className = 'd-flex justify-content-between align-items-center';

    const nameEl = document.createElement('span');
    nameEl.className = 'fw-bold';
    nameEl.innerText = g.name || '';

    const statusWrap = document.createElement('small');
    const statusBadge = document.createElement('span');
    statusBadge.className = g.rep_name ? 'badge bg-warning text-dark' : 'badge bg-success';
    statusBadge.innerText = g.rep_name ? `현재 관리자: ${g.rep_name}` : '관리자 없음';
    statusWrap.appendChild(statusBadge);

    row.appendChild(nameEl);
    row.appendChild(statusWrap);
    btn.appendChild(row);
    list.appendChild(btn);
    });
} catch (error) {
    if (!current()) return;
    CoopSafeLog.error('search_groups failed:',error);
    list.textContent = '단체를 불러오지 못했습니다. 검색 버튼을 눌러 다시 시도해 주세요.';
} finally {
    if (state.read === request) state.read = null;
}
})();
return request.promise;
}

// 3. 연결 시도
function tryConnectGroup(groupId, groupName, currentManager, result = memberGroupSearchState?.result) {
const state = memberGroupSearchState;
if (memberGroupConnectPending || !isCurrentMemberGroupSearch(state) || !result || state.result !== result
    || document.getElementById('group-search-input').value.trim() !== result.keyword) return;
const myName = document.getElementById('md-name').value;
let msg = `'${groupName}'의 관리자로 등록하시겠습니까?`;

if(currentManager) {
myAlert(`현재 '${currentManager}'님이 관리자로 연결되어 있습니다. 먼저 기존 연결을 해제한 뒤 '${myName}'님에게 다시 연결해 주세요.`, 'warning');
return;
}

const confirmation = {state,result,group:groupId,member:state.member,busy:false,button:null};
memberGroupConfirmation = confirmation;
const current = () => memberGroupConfirmation === confirmation && isCurrentMemberGroupSearch(state)
    && state.result === result && document.getElementById('group-search-input').value.trim() === result.keyword
    && document.getElementById('btnConfirmYes') === confirmation.button;
myConfirm(msg, async () => {
    if (confirmation.busy || memberGroupConnectPending || !current()) return;
    confirmation.busy = true;
    memberGroupConnectPending = confirmation;
    let locked = [],loading = false;
    try {
        const gate = await window.ErpRuntimeGuard.enforce(_supabase,{moduleKey:'member_admin',moduleLabel:'조합원 관리',redirectUrl:'index.html'});
        if (!current()) return;
        if (!gate.ok || String(gate.runtime?.coop_id || '') !== String(g_adminMemberRuntime?.coop_id || ''))
            return myAlert('현재 변경 권한을 확인하지 못했습니다. 다시 확인해 주세요.','warning');
        locked = Array.from(document.querySelectorAll('#groupSearchModal button,#groupSearchModal input')).map(node=>[node,node.disabled]);
        locked.forEach(([node])=>{node.disabled=true;});
        showLoading(true); loading = true;
        const { error } = await _supabase.rpc('connect_group_manager',{group_uuid:confirmation.group,manager_uuid:confirmation.member});
        if (!current()) return;
        if (error) throw error;
        const modal = document.getElementById('groupSearchModal');
        const finish = async () => {
            if (state.owner !== memberDetailOwner() || state.member !== String(g_current_member_id || '')
                || state.revision !== g_member_detail_revision || window.frameElement?.hidden
                || !document.getElementById('memberDetailModal')?.classList.contains('show')) return;
            const read = await loadMemberFamily(confirmation.member,{refresh:true});
            if (state.owner !== memberDetailOwner() || state.member !== String(g_current_member_id || '')
                || state.revision !== g_member_detail_revision || window.frameElement?.hidden) return;
            myAlert(read?.ok === false ? '연결했습니다. 목록은 다시 불러와 주세요.' : '연결되었습니다.');
        };
        if (modal?.classList.contains('show')) {
            modal.addEventListener('hidden.bs.modal',()=>{finish().catch(error=>CoopSafeLog.error('group family refresh failed:',error));},{once:true});
            moveFocusOutsideModal(modal);
            bootstrap.Modal.getOrCreateInstance(modal).hide();
        } else await finish();
    } catch (error) {
        if (current()) {
            if (['GROUP_LINK_CONFLICT','GROUP_ALREADY_MANAGED'].includes(String(error?.message || ''))) {
                state.result = null;
                memberGroupConfirmation = null;
                document.getElementById('group-search-result').textContent = '단체 연결이 변경되었습니다. 검색 버튼을 눌러 다시 확인해 주세요.';
                myAlert('단체 연결이 변경되어 반영하지 못했습니다. 다시 검색해 주세요.','warning');
            } else myAlert('연결 실패: ' + getManagedLinkErrorMessage(error),'error');
        }
    } finally {
        if (memberGroupConnectPending === confirmation) memberGroupConnectPending = null;
        confirmation.busy = false;
        if (state.owner === memberDetailOwner()) locked.forEach(([node,disabled])=>{if(node.isConnected)node.disabled=disabled;});
        if (loading) showLoading(false);
    }
});
confirmation.button = document.getElementById('btnConfirmYes');
}
// [신규] 관계 선택 모달 열기
function openRelationSelectModal() {
// 상세 모달 위에 띄워야 하므로 z-index 관리 필요할 수 있음 (Bootstrap이 자동 처리하기도 함)
bootstrap.Modal.getOrCreateInstance(document.getElementById('relationSelectModal')).show();
}

// [신규] 선택 후 다음 단계 이동
function confirmRelationType() {
const type = document.querySelector('input[name="relationType"]:checked').value;

// 현재 모달 닫기
const modalEl = document.getElementById('relationSelectModal');
const modalInstance = bootstrap.Modal.getInstance(modalEl);
if (modalEl && modalEl.contains(document.activeElement)) {
document.activeElement.blur();
}

const openNextStep = () => {
if (type === 'child') {
openChildForm();
} else {
openGroupSearch();
}
};

if (modalEl) {
modalEl.addEventListener('hidden.bs.modal', openNextStep, { once: true });
}
if (modalInstance) {
modalInstance.hide();
} else {
openNextStep();
}
}
// [신규] 자녀 등록 폼 열기
function openChildForm() {
    const owner = memberDetailOwner(), parentId = String(document.getElementById('md-uid').value || '');
    if (!owner || memberChildSaving || parentId !== String(g_current_member_id || '')) return;
    const parent = findCachedAdminMember(parentId) || g_current_member_row;
    if (!parent || String(parent.id) !== parentId || (parent.coop_id && String(parent.coop_id) !== String(g_adminMemberRuntime?.coop_id || ''))) return;
    retainMemberChildDraft();
    const key = JSON.stringify([owner,parentId]), draft = memberChildDrafts.get(key);
    const baseline = draft?.baseline || [['child-name',''],['child-rrn',''],['child-phone',parent.phone || ''],['child-address',parent.address || '']];
    memberChildState = {owner,parent:parentId,key,baseline,revision:0};
    const values = new Map(draft?.current || baseline);
    memberChildFields().forEach(node => { node.value = values.get(node.id) || ''; node.disabled = false; });
    document.getElementById('child-parent-name').value = `${parent.name} (${parent.member_id || '-'})`;
    document.querySelectorAll('#childRegisterModal button').forEach(node => { node.disabled = false; });
    bootstrap.Modal.getOrCreateInstance(document.getElementById('childRegisterModal')).show();
}

// [신규] 자녀 저장 실행
async function saveChildMember() {
    const state = memberChildState;
    if (memberChildSaving || !isCurrentMemberChild(state,true)) return;
    const parentId = state.parent;
    const name = document.getElementById('child-name').value.trim();
    const rrn = document.getElementById('child-rrn').value.replace(/[^0-9]/g, ''); // 숫자만 추출
    const phone = document.getElementById('child-phone').value;
    const address = document.getElementById('child-address').value;

    // 유효성 검사
    if(!name) return myAlert("자녀 이름을 입력해주세요.", 'warning');
    if(rrn.length !== 13) return myAlert("주민번호 13자리를 정확히 입력해주세요.", 'warning');

    const submitted = JSON.stringify(memberChildSnapshot()), revision = ++state.revision;
    myConfirm(`${name} 자녀를 등록하시겠습니까?`, async () => {
        const current = () => isCurrentMemberChild(state,true) && state.revision === revision
            && JSON.stringify(memberChildSnapshot()) === submitted;
        if (memberChildSaving || !current()) return;
        memberChildSaving = true;
        const controls = Array.from(document.querySelectorAll('#childRegisterModal input,#childRegisterModal button'));
        const disabled = controls.map(node => node.disabled);
        controls.forEach(node => { node.disabled = true; });
        showLoading(true);
        try {
        const gate = await window.ErpRuntimeGuard.enforce(_supabase,{moduleKey:'member_admin',moduleLabel:'조합원 관리',redirectUrl:'index.html'});
        if (!current()) return;
        if (!gate.ok || String(gate.runtime?.coop_id || '') !== String(g_adminMemberRuntime?.coop_id || '')) throw new Error('현재 권한을 확인하지 못했습니다. 다시 확인해 주세요.');
        const params = {
            p_manager_id: parentId, // 부모 ID 연결
            p_name: name,
            p_rrn: rrn,
            p_phone: phone,
            p_address: address,
            p_memo: '자녀 계정 (부모에 의해 생성됨)'
        };

        const { error } = await _supabase.rpc('create_child_member', params);
        if (error) throw error;
        if (!current()) return;
        memberChildDrafts.delete(state.key);
        const baseline = new Map(state.baseline);
        memberChildFields().forEach(node => { node.value = baseline.get(node.id) || ''; window.ErpWorkspaceResume?.checkpoint(node); });
        memberChildSaving = false;
        bootstrap.Modal.getInstance(document.getElementById('childRegisterModal'))?.hide();
        let familyResult;
        try { familyResult = await loadMemberFamily(parentId,{refresh:true}); }
        catch (error) {
            CoopSafeLog.error('[erp/admin_member] child family list refresh failed',error);
            if (isCurrentMemberChild(state)) myAlert('등록했습니다. 가족 목록은 다시 확인해 주세요.','warning');
            return;
        }
        if (isCurrentMemberChild(state) && !familyResult?.stale) {
            myAlert(familyResult?.ok === false ? '등록했습니다. 가족 목록은 다시 확인해 주세요.' : '자녀 계정이 등록되었습니다.',familyResult?.ok === false ? 'warning' : undefined);
        }
        } catch (error) {
            if (isCurrentMemberChild(state)) myAlert('자녀 등록을 완료하지 못했습니다. ' + (error?.message || '다시 확인해 주세요.'),'error');
        } finally {
            memberChildSaving = false;
            if (isCurrentMemberChild(state)) {
                controls.forEach((node,index) => { node.disabled = disabled[index]; });
                retainMemberChildDraft();
                showLoading(false);
            }
        }
    });
}

// ================================================================
// [초기화] DOM과 필수 스크립트가 준비되면 시작한다. 이미지 등의 load는 기다리지 않는다.
// ================================================================
async function openAdminMemberAdmissionPolicyDeepLink(entry) {
    const actor = adminCertificateAuthId, coop = g_adminMemberRuntime?.coop_id;
    const current = () => !!actor && !!coop && adminCertificateAuthId === actor
        && g_adminMemberRuntime?.coop_id === coop && g_adminMemberRuntime?.is_active !== false
        && ADMIN_MEMBER_PAGE_SCOPE === 'member_admin' && hasAdminMemberScopePermission('member_admin')
        && isAdminMemberRuntimeModuleEnabled('member_admin') && !window.frameElement?.hidden;
    if (entry.get('sub') !== 'payment-policy' || !current()) return;
    try { await window.AdminMemberAssets.ensureFeature('admission'); }
    catch (_) { if(current())myAlert('납입기한 설정을 불러오지 못했습니다. 다시 열어 주세요.','warning'); return; }
    if(!current())return;
    const policy = window.MemberAdmissionPolicy;
    if (!policy) return;
    policy.bind({client:_supabase,context:()=>({coop_id:coop,actor}),current});
    return policy.open();
}

async function initializeAdminMember() {

    const workEntry = new URLSearchParams(window.location.search);
    const basicSettingsEntry = workEntry.get('entry') === 'coop-basic';
    setAdminMemberBootMessage('로그인 상태와 권한을 확인하고 있습니다.', false);
    // Watch the employee lookup too, not just the runtime read it precedes.
    // This is an auth event fence; it does not issue a second session request.
    let observedActor,actorChanged=false;
    const watch=_supabase.auth.onAuthStateChange((event,session)=>{
        if(!['INITIAL_SESSION','SIGNED_IN','SIGNED_OUT','TOKEN_REFRESHED'].includes(event))return;
        const next=session?.user?.id||'';
        if(observedActor!==undefined&&observedActor!==next)actorChanged=true;
        observedActor=next;
    }).data?.subscription;
    const memberUserGate = await window.ErpRuntimeGuard.requireUser(_supabase, {
        workspaceBoot: !basicSettingsEntry,
        alertFn: function(msg) { setAdminMemberBootMessage(msg, true); },
        redirectUrl: 'index.html'
    }).catch(error=>{watch?.unsubscribe();throw error;});
    if (!memberUserGate.ok) {watch?.unsubscribe();return;}
    const cachedRole = String(memberUserGate.user?.role || '').toLowerCase();
    const cachedRoleIsAdmin = cachedRole === 'admin' || cachedRole === 'admin_all';
    const user = memberUserGate.authUser || null;
    const runtimeModuleKeys = ADMIN_MEMBER_PAGE_SCOPE === 'member_admin'
        ? ['member_admin']
        : (ADMIN_MEMBER_PAGE_SCOPE === 'site_admin'
            ? ['site_admin']
            : (ADMIN_MEMBER_PAGE_SCOPE === 'documents_admin' ? ['documents'] : ['site_admin', 'member_admin']));
    const scopedRights = ADMIN_MEMBER_PAGE_SCOPE === 'member_admin' ? ['member.admin']
        : ADMIN_MEMBER_PAGE_SCOPE === 'documents_admin' ? ['documents.manage','member.admin','site.admin']
        : ['member.admin','site.admin'];
    const runtimeAccess = {
        moduleKey: runtimeModuleKeys.length === 1 ? runtimeModuleKeys[0] : '',
        moduleKeysAny: runtimeModuleKeys.length > 1 ? runtimeModuleKeys : [],
        workspaceStartup:window.ErpRuntimeGuard.workspaceIdentity(memberUserGate,{
            // Basic settings has its own narrow server authorization and does not borrow.
            accepts:runtime=>!basicSettingsEntry && scopedRights.some(key=>runtime.effective_permissions.includes(key))
        }),
        moduleLabel: ADMIN_MEMBER_PAGE_SCOPE === 'member_admin'
            ? '조합원 관리'
            : (ADMIN_MEMBER_PAGE_SCOPE === 'site_admin'
                ? '홈페이지 관리'
                : (ADMIN_MEMBER_PAGE_SCOPE === 'documents_admin' ? '문서관리' : '조합원/홈페이지 관리')),
        alertFn: function(msg) { setAdminMemberBootMessage(msg, true); },
        redirectUrl: 'index.html'
    };
    const runtimeRead=window.ErpRuntimeGuard.beginRuntimeRead(_supabase,runtimeAccess);
    const memberRuntimeGate = await window.ErpRuntimeGuard.enforce(_supabase,{...runtimeAccess,runtimeRead})
        .finally(()=>watch?.unsubscribe());
    if (!memberRuntimeGate.ok || !runtimeRead.current()) return;
    const accessRuntime = memberRuntimeGate.runtime;
    if (!user?.id
        || actorChanged || (observedActor!==undefined&&observedActor!==user.id)
        || !accessRuntime?.coop_id || memberUserGate.user?.coop_id !== accessRuntime.coop_id
        || !Array.isArray(accessRuntime.effective_permissions)) {
        setAdminMemberBootMessage('현재 계정의 조합과 권한을 확인할 수 없습니다.', true);
        return;
    }
    // A direct settings address is still subject to the original narrow editor's
    // assigned-module and administrator checks, then to its existing server RPCs.
    const canOpenBasicSettingsEntry = runtime => {
        if (!cachedRoleIsAdmin || !runtime?.coop_id || runtime.is_active === false || runtime.runtime_profile !== 'site_member'
            || !['member_admin', 'site_admin'].includes(ADMIN_MEMBER_PAGE_SCOPE)
            || runtime.modules?.[ADMIN_MEMBER_PAGE_SCOPE] === false || runtime.module_access?.[ADMIN_MEMBER_PAGE_SCOPE] !== true) return false;
        const rights = Array.isArray(runtime.base_effective_permissions) ? runtime.base_effective_permissions : runtime.effective_permissions;
        return Array.isArray(rights) && (rights.includes('member.admin') || ADMIN_MEMBER_PAGE_SCOPE === 'site_admin' && rights.includes('site.admin'));
    };
    if (basicSettingsEntry && !canOpenBasicSettingsEntry(memberRuntimeGate.runtime)) {
        setAdminMemberBootMessage('조합 기본 설정을 열 권한이 없습니다.', true);
        return;
    }
    const hasAssignedSiteMemberAccess = accessRuntime.runtime_profile === 'site_member' && cachedRoleIsAdmin
        && ['member_admin','site_admin'].includes(ADMIN_MEMBER_PAGE_SCOPE)
        && accessRuntime.module_access?.[ADMIN_MEMBER_PAGE_SCOPE] === true;
    permissionSet = new Set(accessRuntime.effective_permissions);
    if (!scopedRights.some(key=>permissionSet.has(key)) && !(hasAssignedSiteMemberAccess && basicSettingsEntry)) {
        setAdminMemberBootMessage('현재 권한으로 이 화면을 열 수 없습니다.', true);
        return;
    }
    bindAdminCertificateContext(user?.id);
    revealMemberAdmin(user);
    if (basicSettingsEntry) {
        g_adminMemberRuntime = memberRuntimeGate.runtime;
        const coopId = g_adminMemberRuntime.coop_id;
        document.body.classList.remove('erp-pc-workspace');
        document.body.classList.add('erp-hybrid-workspace');
        document.body.classList.add('member-basic-settings-only');
        // Make immediate reopening possible on the standalone settings page.
        document.getElementById('memberCertificateSettingsModal').classList.remove('fade');
        document.getElementById('memberBasicSettingsEntry').classList.remove('hidden');
        window.ErpWorkspaceResume.register({
            modules:runtimeModuleKeys,
            authorize:runtime=>runtime.coop_id===coopId&&canOpenBasicSettingsEntry(runtime),
            busy:()=>memberOrgMediaLoading||memberOrgSettingsSaving,
            refresh:async()=>{} // Reopening never replaces a draft or reads an unrelated tab.
        });
        await openMemberCertificateSettingsModal(workEntry.get('focus'));
        return;
    }
    applyAdminMemberRuntimeUi(memberRuntimeGate.runtime);
    const siteAccess = verifyAdminSiteReadAccess();
    // Only the explicit notices entry depends on this check. Normal website tabs can open now.
    if (workEntry.get('tab') === 'notices') await siteAccess;
    if(ADMIN_MEMBER_PAGE_SCOPE==='documents_admin'){
        const runtime=memberRuntimeGate.runtime, actor=user?.id;
        const active=()=>actor&&actor===adminCertificateAuthId&&g_adminMemberRuntime?.coop_id===runtime.coop_id
            &&canAccessAdminMemberTab('site')&&!window.frameElement?.hidden;
        void window.__GOVERNANCE_RULES_ASSETS__?.then(()=>{
            if(active())window.CoopGovernanceTabs?.mount({page:'rules',runtime,client:_supabase,active});
        });
    }
    window.MemberNotificationAdmin?.configure(_supabase,memberRuntimeGate.runtime,user?.id);

    // 2. 사이드바 메뉴 활성화 (현재 URL 기반)
    const currentPath = window.location.pathname.split('/').pop(); // 예: admin_member.html

    // href가 현재 파일명과 일치하는 링크 찾기
    const activeLink = document.querySelector(`.sidebar-menu .nav-link[href="${currentPath}"]`);

    if (activeLink) {
        activeLink.classList.add('active');
        // closest 사용 시 null 에러 방지를 위한 안전장치 추가
        const parentItem = activeLink.closest('.nav-item');
        if(parentItem) parentItem.classList.add('active');
    }

    // 3. 초기 탭 로드
    const initialTab = getInitialAdminMemberTab();
    switchTab(initialTab, {
        manualMemberList: initialTab === 'members' && workEntry.get('sub') === 'signup-pending',
        ...(initialTab==='applications'&&workEntry.get('sub')==='pending-all'?{initialType:'all',initialStatus:'pending'}:{})
    });
    // This settings read does not depend on the roster or other deep-link loaders.
    void openAdminMemberAdmissionPolicyDeepLink(new URLSearchParams(window.location.search));
    await openAdminMemberActivityDeepLink();
    void openAdminMemberSiteSubDeepLink();
    if (ADMIN_MEMBER_PAGE_SCOPE === 'member_admin' && canAccessAdminMemberTab('members') && hasAdminMemberScopePermission('member_admin') && isAdminMemberRuntimeModuleEnabled('member_admin') && workEntry.get('sub') === 'signup-pending') {
        goToPendingMembers();
    }
    if (ADMIN_MEMBER_PAGE_SCOPE === 'member_admin' && hasAdminMemberScopePermission('member_admin') && isAdminMemberRuntimeModuleEnabled('member_admin') && workEntry.get('sub') === 'capital') {
        await openMemberCapitalSettingsLazy();
    }
    if (workEntry.get('sub')==='certificate-settings' && isAdminMemberSiteProfile() &&
        ((ADMIN_MEMBER_PAGE_SCOPE==='member_admin'&&hasAdminMemberScopePermission('member_admin')&&isAdminMemberRuntimeModuleEnabled('member_admin'))||
         (ADMIN_MEMBER_PAGE_SCOPE==='site_admin'&&hasAdminMemberScopePermission('site_admin')&&isAdminMemberRuntimeModuleEnabled('site_admin')))) {
        await openMemberCertificateSettingsModal(workEntry.get('focus'));
    }

    if (ADMIN_MEMBER_PAGE_SCOPE === 'member_admin') {
        const memberRouteTab = value => {
            try {
                const target=new URL(value,location.href),here=new URL(location.href);
                if(target.origin!==here.origin || target.hash || here.hash
                    || target.pathname.replace(/\.html$/,'')!=='/erp/admin_member'
                    || here.pathname.replace(/\.html$/,'')!=='/erp/admin_member'
                    || target.searchParams.get('scope')!=='member_admin' || here.searchParams.get('scope')!=='member_admin'
                    || [...target.searchParams.keys(),...here.searchParams.keys()].some(k=>!['scope','tab'].includes(k))
                    || target.searchParams.getAll('scope').length!==1 || target.searchParams.getAll('tab').length>1
                    || document.querySelector('.modal.show,dialog[open]') || memberOrgMediaLoading) return null;
                const tab=target.searchParams.get('tab')||'dashboard';
                return ['dashboard',...ADMIN_MEMBER_TABS.member_admin].includes(tab) && canAccessAdminMemberTab(tab) ? tab : null;
            } catch (_) { return null; }
        };
        window.ErpWorkspaceTask = {ready:true,
        canNavigateMemberRoute:value=>memberRouteTab(value)!==null,
        navigateMemberRoute:function(value){
            const tab=memberRouteTab(value);if(!tab)return false;
            const target=new URL(value,location.href);target.pathname=target.pathname.replace(/\.html$/,'');
            history.replaceState(history.state,'',target.href);
            const previous=document.querySelector('.main-content > .tab-pane.active')?.id;
            switchTab(tab,{preserveMemberList:true});
            if (tab==='members' && previous!=='tab-members'
                && (g_member_fetch_revision>0 || matchMedia('(max-width: 991.98px)').matches)) void fetchMembers();
            return true;
        },
        authorizeAccess:function({runtime,actorId}) {
            const guard=window.ErpRuntimeGuard;
            return !!actorId && actorId===adminCertificateAuthId && runtime?.coop_id===g_adminMemberRuntime?.coop_id
                && runtime.is_active!==false && Array.isArray(runtime.effective_permissions)
                && guard.isModuleEnabled(runtime,'member_admin') && guard.isModuleAssigned(runtime,'member_admin')
                && runtime.effective_permissions.includes('member.admin');
        }, refresh:async function(options = {}) {
            invalidateMemberRelationSearches();
            const sequence = ++memberFundRefreshSequence;
            memberFundListResume = null;
            applicationListResume = null;
            if (!options.actorId) {
                // Old shells do not pass the freshly verified Auth identity.
                // Keep their full guard rather than trusting an identity-less runtime.
                const session=await window.ErpRuntimeGuard.getSessionState(_supabase);
                if (!session.ok || session.user?.id!==adminCertificateAuthId) throw new Error('ERP_TASK_ACCESS_DENIED');
                const gate=await window.ErpRuntimeGuard.enforce(_supabase,{moduleKey:'member_admin',moduleLabel:'조합원 관리',redirectUrl:'index.html'});
                if(sequence!==memberFundRefreshSequence)return;
                if(!gate.ok)throw new Error('ERP_TASK_ACCESS_DENIED');
                options={...options,runtime:gate.runtime,actorId:session.user.id};
            }
            if (this.authorizeAccess(options)!==true) {
                invalidateMemberRosterRead();
                invalidateApplicationListRead();
                invalidateMemberReturnSummaryRead();
                invalidateAdminDashboardRead();
                throw new Error('ERP_TASK_ACCESS_DENIED');
            }
            restoreMemberFamilyRetry();
            permissionSet=new Set(options.runtime.effective_permissions);
            window.MemberNotificationAdmin?.configure(_supabase,options.runtime,adminCertificateAuthId);
            if (options.routeChanged) return;
            const pane = document.querySelector('.main-content > .tab-pane.active')?.id;
            // Do not repopulate an open member editor or overwrite unfinished input.
            if (options.dirty || document.querySelector('.modal.show,dialog[open]')) {
                await Promise.all([requestMemberFundListRefresh(sequence), requestApplicationListRefresh(sequence),
                    pane === 'tab-dashboard' ? loadDashboard() : null]); return;
            }
            if (pane === 'tab-dashboard') await loadDashboard();
            else if (pane === 'tab-notifications') await window.MemberNotificationAdmin?.refresh();
            else if (pane === 'tab-referrals') await openHcrecReferralWorkspace();
            else if (pane === 'tab-members' && g_member_fetch_revision > 0) await fetchMembers();
            else if (pane === 'tab-applications') await requestApplicationListRefresh(sequence);
            else if (pane === 'tab-funds-manage') await requestMemberFundListRefresh(sequence);
        }};
        window.ErpWorkspaceResume?.notifyReady?.();
    } else if (ADMIN_MEMBER_PAGE_SCOPE === 'site_admin') {
        const guard = window.ErpRuntimeGuard;
        window.ErpWorkspaceTask = {
            ready:true,
            authorizeAccess({runtime,actorId}) {
                return !!actorId && actorId === adminCertificateAuthId && !!runtime?.coop_id && runtime.coop_id === g_adminMemberRuntime?.coop_id
                    && runtime.is_active !== false && guard.isModuleEnabled(runtime,'site_admin') && guard.isModuleAssigned(runtime,'site_admin')
                    && Array.isArray(runtime.effective_permissions) && runtime.effective_permissions.some(key=>key==='site.admin'||key==='member.admin')
                    && canAccessAdminMemberTab('site');
            },
            async refresh(context = {}) {
                if (!this.authorizeAccess(context)) {
                    clearAdminSiteReadAccess();
                    throw new Error('ERP_TASK_ACCESS_DENIED');
                }
                if (document.getElementById('tab-notices')?.classList.contains('active')) {
                    if (await verifyAdminSiteReadAccess() && hasAdminSiteReadAccess('notices')
                        && adminSiteListOwner('tab-notices') && !adminSiteListReads.has('notices')) return fetchNotices();
                    return;
                }
                void verifyAdminSiteReadAccess();
                if (context.dirty || document.querySelector('.modal.show,dialog[open]')) return;
                if (adminSiteListOwner('sub-legal')) return openAdminMemberLegalPane();
                // Do not reload settings, stored editor drafts or their selected files.
                return refreshVisibleAdminMemberSiteList();
            }
        };
        window.ErpWorkspaceResume?.notifyReady?.();
    } else {
        window.ErpWorkspaceResume.register({modules:runtimeModuleKeys,refresh:async()=>{
            const pane=document.querySelector('.main-content > .tab-pane.active')?.id;
            if(pane==='tab-notices' && await verifyAdminSiteReadAccess())await fetchNotices();
            else if(ADMIN_MEMBER_PAGE_SCOPE==='documents_admin'&&pane==='tab-site')resumeAdminRulesRead();
            // Website settings and their live preview are editors, not refreshable lists.
        }});
    }

}

// DOMContentLoaded 뒤의 native load/재진입 호출이 권한·목록 조회를 반복하지 않게 한다.
let adminMemberBootPromise = null;
function startAdminMemberOnce() {
    if (!adminMemberBootPromise) {
        adminMemberBootPromise = Promise.resolve().then(initializeAdminMember);
        adminMemberBootPromise.catch(error => {
            CoopSafeLog.error('관리 화면 초기화 실패:', error);
            // 이미 열린 편집 화면의 입력을 초기화 안내로 덮거나 새로고침하도록 유도하지 않는다.
            if (document.getElementById('admin-boot-gate')?.classList.contains('hidden')) return;
            window.AdminMemberAssets?.showBootFailure();
            setAdminMemberBootMessage('화면 준비를 마치지 못했습니다. 다시 불러오기를 눌러 주세요.', true);
        });
    }
    return adminMemberBootPromise;
}
window.onload = startAdminMemberOnce;
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startAdminMemberOnce, { once: true });
} else {
    startAdminMemberOnce();
}

    // ================================================================
// [기능 11] 관리자 로그 뷰어 (신규 추가)
// ================================================================

// 전역 변수: 로그 페이지 관리용
let g_log_page = 0;
const LOG_PAGE_SIZE = 20;

// 1. 로그 뷰어 모달 열기
function openAdminLogModal() {
    if (isAdminMemberSiteProfile()) {
        location.href = 'audit_logs.html';
        return;
    }

    // 초기화: 첫 페이지, 필터 초기화, 검색어 초기화
    g_log_page = 0;
    document.getElementById('log-filter-type').value = 'all';
    document.getElementById('log-search-keyword').value = '';

    // 데이터 로드
    fetchAdminLogs();

    // 모달 표시
    new bootstrap.Modal(document.getElementById('adminLogModal')).show();
}

// 2. 로그 데이터 조회 (Supabase)
async function fetchAdminLogs() {
    const tbody = document.getElementById('logListBody');
    const typeFilter = document.getElementById('log-filter-type').value;
    const keyword = document.getElementById('log-search-keyword').value.trim();

    // 로딩 표시
    tbody.innerHTML = '<tr><td colspan="6" class="py-5"><div class="spinner-border text-primary"></div></td></tr>';

    try {
        // 쿼리 작성 (최신순 정렬)
        let query = _supabase
            .from('admin_logs')
            .select('*', { count: 'exact' })
            .order('created_at', { ascending: false });

        // 필터 적용: 유형
        if (typeFilter !== 'all') {
            query = query.eq('action_type', typeFilter);
        }

        // 필터 적용: 검색어 (대상, 내용, 이메일 통합 검색)
        if (keyword) {
            // ilike를 사용하여 대소문자 구분 없이 검색
            // target, details, admin_email 칼럼 중 하나라도 포함되면 검색
            const safeKeyword = sanitizeOrKeyword(keyword);
            if (safeKeyword) {
                query = query.or(`target.ilike.%${safeKeyword}%,details.ilike.%${safeKeyword}%,admin_email.ilike.%${safeKeyword}%`);
            }
        }

        // 페이징 적용 (range: 0부터 시작)
        const from = g_log_page * LOG_PAGE_SIZE;
        const to = from + LOG_PAGE_SIZE - 1;
        query = query.range(from, to);

        // 실행
        const { data, count, error } = await query;

        if (error) throw error;

        // UI 업데이트
        document.getElementById('log-total-count').innerText = `총 ${count ? count.toLocaleString() : 0}건`;
        document.getElementById('log-page-num').innerText = `Page ${g_log_page + 1}`;

        // 테이블 렌더링
        renderLogTable(data);

    } catch (err) {
        CoopSafeLog.error("로그 로드 실패:", err);
        tbody.innerHTML = `<tr><td colspan="6" class="py-5 text-danger">데이터를 불러오지 못했습니다.<br><small>${escapeHtml(err.message)}</small></td></tr>`;
    }
}

// 3. 로그 테이블 렌더링 (HTML 생성)
function renderLogTable(list) {
    const tbody = document.getElementById('logListBody');
    tbody.innerHTML = '';

    if (!list || list.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="py-5 text-muted">기록된 활동 로그가 없습니다.</td></tr>';
        return;
    }

    list.forEach(log => {
        // 날짜 포맷팅 (KST, YYYY-MM-DD HH:MM:SS)
        const dateStr = formatAdminMemberKstDateTimeSeconds(log.created_at, '-');

        // 유형별 뱃지 스타일
        let typeBadge = `<span class="badge bg-secondary">${escapeHtml(log.action_type || '')}</span>`;
        if (log.action_type === 'DOWNLOAD') typeBadge = `<span class="badge bg-danger">📥 다운로드</span>`;
        else if (log.action_type === 'EDIT') typeBadge = `<span class="badge bg-primary">✏️ 수정</span>`;
        else if (log.action_type === 'VIEW') typeBadge = `<span class="badge bg-light text-dark border">👁️ 조회</span>`;
        else if (log.action_type === 'LOGIN') typeBadge = `<span class="badge bg-success">🔑 로그인</span>`;

        // 이메일 마스킹 (선택 사항이지만 관리자끼리니 일단 다 보여줌)
        const email = log.admin_email || 'unknown';

        tbody.innerHTML += `
            <tr>
                <td class="text-muted small">${escapeHtml(dateStr)}</td>
                <td class="fw-bold text-dark">${escapeHtml(email)}</td>
                <td>${typeBadge}</td>
                <td class="text-start">${escapeHtml(log.target || '-')}</td>
                <td class="text-start text-truncate" style="max-width: 300px;" title="${escapeHtml(log.details || '')}">
                    ${escapeHtml(log.details || '-')}
                </td>
                <td class="text-muted small">${escapeHtml(log.ip_address || '-')}</td>
            </tr>
        `;
    });
}

// 4. 페이지 변경 함수
function changeLogPage(direction) {
    const next = g_log_page + direction;
    if (next < 0) return; // 0페이지 미만 방지

    // 다음 페이지가 있는지 확인하는 로직은 count를 이용해 정교하게 짤 수도 있지만,
    // 간단하게는 '현재 리스트가 꽉 찼으면 다음이 있다'고 가정하거나,
    // fetchAdminLogs 안에서 count를 전역으로 저장해서 비교할 수 있습니다.
    // 여기서는 일단 요청을 보내고 데이터가 없으면 빈 화면이 나오는 기본 방식으로 처리 후,
    // 개선한다면 'count'를 확인하여 버튼을 비활성화하는 로직을 추가할 수 있습니다.

    // 단순화: 일단 이동하고 조회
    g_log_page = next;
    fetchAdminLogs();
}
// [수정] 자산수증이익(기부금) 전체 조회 (Member ID 기준 매핑으로 변경)
function fetchGlobalDonations() {
    const owner = memberDetailOwner();
    const pane = document.getElementById('tab-funds-manage');
    if (!owner || isAdminMemberSiteProfile() || !canAccessAdminMemberTab('funds-manage') || window.frameElement?.hidden
        || !(pane?.classList.contains('active') || pane?.style.display === 'block')) return Promise.resolve();
    const startDate = document.getElementById('don-date-start').value;
    const endDate = document.getElementById('don-date-end').value;
    const tbody = document.getElementById('donationGlobalBody');
    if (donationListRequest?.pending && isCurrentDonationListRead(donationListRequest)) return donationListRequest.promise;
    const request = {owner,startDate,endDate,revision:++donationListRevision,pending:true,promise:null};
    donationListRequest = request;

    tbody.innerHTML = '<tr><td colspan="6" class="py-5"><div class="spinner-border text-primary"></div></td></tr>';
    document.getElementById('don-total-sum').innerText = '—';
    request.promise = (async () => {
    try {

    // 1. 기부금 내역 조회
    const { data: donations, error } = await scopeAdminTenant(_supabase
        .from('coop_donations')
        .select('*'))
        .gte('donation_date', startDate)
        .lte('donation_date', endDate)
        .order('donation_date', { ascending: false })
        .order('created_at', { ascending: false, nullsFirst: false })
        .order('id', { ascending: false });
    if (!isCurrentDonationListRead(request)) return;

    if (error) {
        CoopSafeLog.error("[erp/admin_member] operation failed", error);
        tbody.innerHTML = `<tr><td colspan="6" class="text-danger py-4">데이터 로드 실패: ${escapeHtml(error.message)}</td></tr>`;
        return;
    }

    if (!donations || donations.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="text-muted py-5">해당 기간의 자산수증(기부) 내역이 없습니다.</td></tr>';
        document.getElementById('don-total-sum').innerText = '0';
        return;
    }

    // 2. ★ [핵심 수정] UUID가 아닌 member_id(조합원번호)로 회원 정보 조회
    // 기부금 데이터에서 member_id만 추출 (중복 제거)
    const memberIds = [...new Set(donations.map(d => d.member_id).filter(Boolean))];
    let memberMap = {}; // { "2024-001": "홍길동" }

    if (memberIds.length > 0) {
        const { data: members, error: memberError } = await scopeAdminTenant(_supabase
            .from('coop_members')
            .select('member_id, name')) // 이름과 ID만 필요
            .in('member_id', memberIds);
        if (!isCurrentDonationListRead(request)) return;

        if (!memberError && members) {
            members.forEach(m => {
                memberMap[m.member_id] = m.name;
            });
        }
    }

    // 3. 데이터 병합 및 렌더링
    let totalSum = 0;
    tbody.innerHTML = '';

    donations.forEach(d => {
        totalSum += Number(d.amount);

        // 결제수단 뱃지
        let methodBadge = '<span class="badge bg-light text-dark border">기타</span>';
        if(d.type === 'transfer') methodBadge = '<span class="badge bg-info bg-opacity-10 text-dark">계좌</span>';
        else if(d.type === 'card') methodBadge = '<span class="badge bg-warning bg-opacity-10 text-dark">카드</span>';
        else if(d.type === 'cash') methodBadge = '<span class="badge bg-success bg-opacity-10 text-dark">현금</span>';

        // ★ 수정됨: member_id로 맵에서 이름 찾기
        // 맵에 없으면(탈퇴/삭제 등) 그냥 '미확인' 대신 빈 문자열 처리하거나 원본 표시
        const name = memberMap[d.member_id] || '미확인';
        const noteParts = getDonationNoteParts(d.note);

        tbody.innerHTML += `
            <tr>
                <td>${escapeHtml(d.donation_date || '')}</td>
                <td class="text-start ps-4">
                    <span class="fw-bold">${escapeHtml(name)}</span>
                    <small class="text-muted">(${escapeHtml(d.member_id || '')})</small>
                </td>
                <td class="fw-bold text-end pe-4">${Number(d.amount).toLocaleString()}</td>
                <td>${methodBadge}</td>
                <td>${renderDonationJournalStatus(noteParts.completed)}</td>
                <td class="text-start text-muted small">${escapeHtml(noteParts.memo || '-')}</td>
            </tr>
        `;
    });

    // 총액 업데이트
    document.getElementById('don-total-sum').innerText = totalSum.toLocaleString();
    } catch (error) {
        if (!isCurrentDonationListRead(request)) return;
        CoopSafeLog.error('[erp/admin_member] donation list failed', error);
        tbody.innerHTML = '<tr><td colspan="6" class="text-danger py-4">목록을 불러오지 못했습니다. 다시 조회해 주세요.</td></tr>';
        document.getElementById('don-total-sum').innerText = '—';
    } finally {
        request.pending = false;
    }
    })();
    return request.promise;
}

// [수정] 이용고배당(포인트) 전체 조회 (Member ID 기준 매핑으로 변경)
function fetchGlobalDividends(append = false) {
    const owner = memberDetailOwner();
    const pane = document.getElementById('tab-funds-manage');
    if (!owner || isAdminMemberSiteProfile() || !canAccessAdminMemberTab('funds-manage') || window.frameElement?.hidden
        || !(pane?.classList.contains('active') || pane?.style.display === 'block')) return Promise.resolve();
    const keyword = document.getElementById('div-search-keyword').value.trim();
    const tbody = document.getElementById('dividendGlobalBody'), status = document.getElementById('usage-ledger-status');
    append = append === true;
    if (append && (!usageLedgerPage?.hasMore || usageLedgerPage.owner !== owner || usageLedgerPage.keyword !== keyword)) return Promise.resolve();
    if (usageLedgerRequest?.pending && usageLedgerRequest.append === append && isCurrentUsageLedgerRead(usageLedgerRequest)) return usageLedgerRequest.promise;
    usageLedgerRequest?.controller?.abort();
    const page = append ? usageLedgerPage : null;
    const request = {owner,keyword,append,page,revision:++usageLedgerRevision,pending:true,promise:null,controller:new AbortController()};
    usageLedgerRequest = request;
    if (!append) {
        usageLedgerPage = null;
        tbody.innerHTML = '<tr><td colspan="5" class="py-5"><div class="spinner-border text-info"></div></td></tr>';
    }
    if (status) status.textContent = append ? '추가 내역을 불러오고 있습니다.' : '조회 중';
    syncUsageLedgerUi();
    const timer = setTimeout(() => request.controller.abort(), 15000);
    request.promise = (async () => {
        try {
            const { data, error } = await _supabase.rpc('admin_usage_ledger_page', {
                p_keyword:keyword,p_before_created_at:page?.cursor?.created_at ?? null,p_before_id:page?.cursor?.id ?? null
            }).abortSignal(request.controller.signal);
            if (!isCurrentUsageLedgerRead(request)) return;
            if (error) throw error;
            if (!data || !Array.isArray(data.rows) || data.rows.length > 100 || typeof data.has_more !== 'boolean'
                || data.rows.some(row => !row || typeof row.id !== 'string' || !/^\d+$/.test(row.id))
                || (data.has_more && (!data.rows.length || !data.next_cursor || !/^\d+$/.test(data.next_cursor.id)
                    || data.next_cursor.id !== data.rows.at(-1).id))) throw new Error('INVALID_USAGE_LEDGER_PAGE');
            if (append && usageLedgerPage !== page) return;
            const rows = append ? [...page.rows,...data.rows] : data.rows;
            if (new Set(rows.map(row => row.id)).size !== rows.length) throw new Error('DUPLICATE_USAGE_LEDGER_PAGE');
            usageLedgerPage = {owner,keyword,rows,hasMore:data.has_more,cursor:data.next_cursor};
            renderUsageLedgerRows(rows);
            if (status) status.textContent = `${rows.length.toLocaleString()}건 표시`;
        } catch (error) {
            if (!isCurrentUsageLedgerRead(request)) return;
            CoopSafeLog.error('[erp/admin_member] usage ledger failed', error);
            if (!append) tbody.innerHTML = '<tr><td colspan="5" class="text-danger py-4">원장을 불러오지 못했습니다. 다시 조회해 주세요.</td></tr>';
            if (status) status.textContent = append ? '추가 내역을 불러오지 못했습니다. 더 보기를 눌러 다시 조회해 주세요.' : '조회 실패';
        } finally {
            clearTimeout(timer);
            request.pending = false;
            if (usageLedgerRequest === request) syncUsageLedgerUi();
        }
    })();
    return request.promise;
}

const DIVIDEND_CAPITAL_STATUSES = Object.freeze(['완료', '전표완료']);

function dividendReadScope(pane) {
    const actor = adminCertificateAuthId, coop = g_adminMemberRuntime?.coop_id;
    if (!actor || !coop || g_adminMemberRuntime.is_active === false || window.frameElement?.hidden
        || document.getElementById('main-system')?.classList.contains('hidden')) return '';
    if (pane === 'tab-applications') {
        if (!canAccessAdminMemberTab('applications')) return '';
    } else if (!canUseAdminMemberDividends() || !document.getElementById('tab-funds-manage')?.classList.contains('active')) {
        return '';
    }
    return document.getElementById(pane)?.classList.contains('active') ? JSON.stringify([actor, coop, pane]) : '';
}

function showDividendReadRetry(node, message, retry) {
    if (!node) return;
    const button = document.createElement('button');
    button.className = 'btn btn-sm btn-outline-primary ms-2'; button.type = 'button'; button.textContent = '다시 확인';
    button.addEventListener('click', retry);
    node.replaceChildren(document.createTextNode(message), button);
}

const g_dividend_batch_state = {
    initialized: false,
    batches: [],
    selectedBatchId: '',
    minutes: []
};

function getDividendManageSelectedBatch() {
    const selectedId = g_dividend_batch_state.selectedBatchId;
    return g_dividend_batch_state.batches.find((batch) => String(batch.id) === String(selectedId)) || null;
} // End of getDividendManageSelectedBatch

let g_dividend_calculation_settings = null;
let dividendSettingsRead = null, dividendBasisRead = null, dividendBasisNeedsRead = false;
let dividendSettingsOwner = '';
let g_dividend_settings_saving = false;
let g_dividend_settings_baseline = null;

function cancelDividendSetupReads() {
    dividendSettingsRead?.controller.abort();
    if (dividendBasisRead) {
        dividendBasisNeedsRead = true;
        dividendBasisRead.controller.abort();
    }
    dividendSettingsRead = dividendBasisRead = null;
}

function hasLoadedDividendCalculationSettings() {
    return !!g_dividend_calculation_settings && !!dividendSettingsOwner
        && dividendSettingsOwner === dividendReadScope('sub-tab-dividend-batches');
}

function dividendMethodLabel(method) {
    return ({ MONTH_END_SHARES: '월말 출자잔액의 월 좌수 합계', MONTH_END_BALANCE: '월말 출자잔액 합계', DAILY_BALANCE: '입금일별 보유일수' })[method] || '산출 방법 미등록';
}

async function loadDividendCalculationSettings(preserveDraft = false) {
    const pane = 'sub-tab-dividend-batches', owner = dividendReadScope(pane);
    if (!owner) return;
    dividendSettingsRead?.controller.abort();
    const read = dividendSettingsRead = {owner,controller:new AbortController()};
    const current = () => dividendSettingsRead === read && owner === dividendReadScope(pane);
    const methodEl = document.getElementById('dividendCalculationMethod');
    const ruleEl = document.getElementById('dividendCalculationRule');
    const status = document.getElementById('dividendCalculationSettingStatus');
    if (dividendSettingsOwner !== owner) {
        if (dividendSettingsOwner) {
            if (methodEl) methodEl.value = '';
            if (ruleEl) ruleEl.value = '';
        }
        g_dividend_calculation_settings = g_dividend_settings_baseline = null;
        dividendSettingsOwner = owner;
    }
    const before = JSON.stringify([methodEl?.value, ruleEl?.value]);
    if (g_dividend_settings_baseline === null) g_dividend_settings_baseline = before;
    if (status) status.textContent = '산출 방법을 불러오는 중입니다.';
    try {
        const { data,error } = await runAdminMemberRead(() => _supabase.rpc('dividend_calculation_settings'),read.controller.signal);
        if (!current()) return;
        if (error || !data || typeof data.configured !== 'boolean') throw error || new Error('DIVIDEND_SETTINGS_READ_INVALID');
        g_dividend_calculation_settings = data;
        if (!preserveDraft && before === g_dividend_settings_baseline
            && before === JSON.stringify([methodEl?.value, ruleEl?.value])) {
            if (methodEl) methodEl.value = data.method || '';
            if (ruleEl) ruleEl.value = data.rule_basis || '';
            g_dividend_settings_baseline = JSON.stringify([methodEl?.value, ruleEl?.value]);
        }
        if (status) status.textContent = data.configured
            ? `${dividendMethodLabel(data.method)} · 출자 1좌 ${formatDividendExportMoney(data.unit)}`
            : '이 조합의 규약에 맞는 산출 방법을 선택하고 저장해 주세요.';
        const help = document.getElementById('dividendCapitalMethodHelp');
        if (help) help.innerText = data.method === 'MONTH_END_SHARES'
            ? '매월 말 출자잔액을 1좌 금액으로 나누고 소수점 이하를 버린 월 좌수를 합산합니다.'
            : data.method === 'MONTH_END_BALANCE' ? '매월 말 출자잔액을 합산하여 계산합니다.'
            : data.method === 'DAILY_BALANCE' ? '입금일별 보유일수를 연도별 실제 일수로 나누어 계산합니다.' : '산출 방법을 먼저 등록해 주세요.';
    } catch (error) {
        if (current()) showDividendReadRetry(status,error?.code==='ERP_READ_TIMEOUT'
            ? '산출 방법 조회 응답이 지연되고 있습니다.' : '산출 방법을 불러오지 못했습니다.',
            () => void loadDividendCalculationSettings(preserveDraft));
    } finally {
        if (dividendSettingsRead === read) dividendSettingsRead = null;
    }
}

async function saveDividendCalculationSettings() {
    if (g_dividend_settings_saving) return;
    if (!hasLoadedDividendCalculationSettings()) { await loadDividendCalculationSettings(); return; }
    const method = getDividendBatchFormValue('dividendCalculationMethod');
    const rule = getDividendBatchFormValue('dividendCalculationRule');
    if (!method || !rule) return myAlert('산출 방법과 규약 근거를 입력해 주세요.', 'warning');
    g_dividend_settings_saving = true;
    try {
        const { data, error } = await _supabase.rpc('dividend_calculation_settings', {
            p_method: method, p_rule_basis: rule, p_expected_revision: g_dividend_calculation_settings.revision
        });
        if (error) throw error;
        g_dividend_calculation_settings = data;
        g_dividend_settings_baseline = JSON.stringify([method, rule]);
        document.getElementById('dividendCalculationSettingStatus').innerText = `${dividendMethodLabel(data.method)} 저장됨 · 출자 1좌 ${formatDividendExportMoney(data.unit)}`;
        await refreshDividendCapitalPoolPreview();
    } catch (error) {
        if (error.code === 'PT409') await loadDividendCalculationSettings(true);
        myAlert('산출 방법 저장 실패: ' + error.message, 'error');
    }
    finally { g_dividend_settings_saving = false; }
}

function getDividendBatchFormValue(id) {
    return String(document.getElementById(id)?.value || '').trim();
} // End of getDividendBatchFormValue

function normalizeDividendBatchRate(id) {
    const value = Number(getDividendBatchFormValue(id).replace(/,/g, ''));
    return Number.isFinite(value) && value >= 0 ? value : null;
} // End of normalizeDividendBatchRate

function calculateDividendCapitalPoolFromRate(capitalAnnualRateBasisTotal, capitalRatePercent) {
    const basisTotal = normalizeDividendExportNumber(capitalAnnualRateBasisTotal);
    const rate = normalizeDividendExportNumber(capitalRatePercent);
    if (basisTotal <= 0 || rate <= 0) return 0;
    // The server provides the annual-rate basis for the cooperative's saved method.
    return Math.trunc(basisTotal * (rate / 100));
} // End of calculateDividendCapitalPoolFromRate

async function fetchDividendCapitalBasisSummary(capitalStart, capitalEnd, {coop = '',signal} = {}) {
    const safeCapitalStart = String(capitalStart || '').trim();
    const safeCapitalEnd = String(capitalEnd || '').trim();
    if (!safeCapitalStart || !safeCapitalEnd) {
        return { paidTotal: 0, weightedTotal: 0, averageTotal: 0, annualRateBasisTotal: 0, memberCount: 0 };
    }

    const coopId = coop || await getAdminMemberCoopId();
    if (!coopId) throw new Error('현재 조합을 확인할 수 없습니다.');

    const query = () => _supabase.rpc('dividend_capital_basis_summary', {
        p_coop_id: coopId,
        p_basis_start: safeCapitalStart,
        p_basis_end: safeCapitalEnd
    });
    const { data,error } = await (signal ? runAdminMemberRead(query,signal) : query());

    if (error) throw error;

    if (!data || !data.method) throw new Error('배당 산출 기준을 확인하지 못했습니다.');
    return data;
} // End of fetchDividendCapitalBasisSummary

async function refreshDividendCapitalPoolPreview() {
    const pane = 'sub-tab-dividend-batches', owner = dividendReadScope(pane);
    const previewEl = document.getElementById('dividendBatchCapitalPoolPreview');
    const basisEl = document.getElementById('dividendBatchCapitalBasisPreview');
    if (!owner || !previewEl || !basisEl) return;

    dividendBasisRead?.controller.abort();
    dividendBasisRead = null; dividendBasisNeedsRead = false;
    const capitalStart = getDividendBatchFormValue('dividendBatchCapitalStart');
    const capitalEnd = getDividendBatchFormValue('dividendBatchCapitalEnd');
    const rate = normalizeDividendBatchRate('dividendBatchCapitalRate');

    if (!capitalStart || !capitalEnd) {
        previewEl.innerText = '0원';
        basisEl.innerText = '출자금 기준 기간을 입력하세요.';
        return;
    }

    if (rate === null || rate > 10) {
        previewEl.innerText = '0원';
        basisEl.innerText = '요율은 0% 이상 10% 이하로 입력하세요.';
        return;
    }

    const read = dividendBasisRead = {owner,controller:new AbortController()};
    const current = () => dividendBasisRead === read && owner === dividendReadScope(pane);
    previewEl.textContent = '—';
    basisEl.textContent = '기준 출자금 계산 중...';
    try {
        const capitalBasis = await fetchDividendCapitalBasisSummary(capitalStart,capitalEnd,
            {coop:g_adminMemberRuntime.coop_id,signal:read.controller.signal});
        if (!current()) return;
        const capitalPool = calculateDividendCapitalPoolFromRate(capitalBasis.annualRateBasisTotal, rate);
        previewEl.innerText = formatDividendExportMoney(capitalPool);
        basisEl.innerText = `${dividendMethodLabel(capitalBasis.method)} · 연 요율 적용 기준액 ${formatDividendExportMoney(capitalBasis.annualRateBasisTotal)} × 연 ${rate}% · 대상 ${Number(capitalBasis.memberCount).toLocaleString('ko-KR')}명`;
    } catch (error) {
        if (current()) showDividendReadRetry(basisEl,error?.code==='ERP_READ_TIMEOUT'
            ? '기준 출자금 조회 응답이 지연되고 있습니다.' : '기준 출자금을 불러오지 못했습니다.',
            () => void refreshDividendCapitalPoolPreview());
    } finally {
        if (dividendBasisRead === read) dividendBasisRead = null;
    }
} // End of refreshDividendCapitalPoolPreview

function resetDividendBatchCreateForm() {
    const year = new Date().getFullYear();
    const start = `${year}-01-01`;
    const end = `${year}-12-31`;
    const defaults = {
        dividendBatchFiscalYear: year,
        dividendBatchTitle: `${year}년 정기 배당`,
        dividendBatchPeriodStart: start,
        dividendBatchPeriodEnd: end,
        dividendBatchCapitalStart: start,
        dividendBatchCapitalEnd: end,
        dividendBatchUsageStart: start,
        dividendBatchUsageEnd: end,
        dividendBatchCapitalRate: 0,
        dividendBatchIncomeTaxRate: 0.14,
        dividendBatchLocalTaxRate: 0.014
    };

    Object.entries(defaults).forEach(([id, value]) => {
        const el = document.getElementById(id);
        if (el) el.value = value;
    });

    const firstDividendEl = document.getElementById('dividendBatchIsFirst');
    if (firstDividendEl) firstDividendEl.checked = false;
    refreshDividendCapitalPoolPreview();
} // End of resetDividendBatchCreateForm

function renderDividendBatchSelectedPanel(batch) {
    document.getElementById('dividendBatchSelectedTitle').innerText = batch?.title || '선택된 회차 없음';
    document.getElementById('dividendBatchSelectedMeta').innerText = batch
        ? `${batch.fiscal_year}년 · ${formatDividendExportDateValue(batch.period_start)} ~ ${formatDividendExportDateValue(batch.period_end)} · ${batch.capital_calculation_method ? dividendMethodLabel(batch.capital_calculation_method) + (batch.capital_share_unit_snapshot ? ' (1좌 ' + formatDividendExportMoney(batch.capital_share_unit_snapshot) + ')' : '') : '기존 회차 산출 기준'}`
        : '회차를 선택하면 총회 승인과 확정을 진행할 수 있습니다.';
    document.getElementById('dividendBatchSelectedStatus').innerText = batch?.status || '-';

    const meetingDateEl = document.getElementById('dividendBatchMeetingDate');
    const paymentDueDateEl = document.getElementById('dividendBatchPaymentDueDate');
    const agendaEl = document.getElementById('dividendBatchAgenda');
    const minutesEl = document.getElementById('dividendBatchMinutesDocId');
    const resolutionEl = document.getElementById('dividendBatchResolutionResult');

    if (meetingDateEl) meetingDateEl.value = batch?.general_meeting_date ? formatDividendExportDateValue(batch.general_meeting_date, '') : '';
    if (paymentDueDateEl) paymentDueDateEl.value = batch?.payment_due_date ? formatDividendExportDateValue(batch.payment_due_date, '') : '';
    if (agendaEl) agendaEl.value = batch?.general_meeting_agenda || '';
    if (minutesEl) {
        if (!batch) minutesEl.value = '';
        renderDividendGeneralAssemblyMinutesOptions();
        minutesEl.value = batch?.minutes_doc_id || '';
    }
    if (resolutionEl) resolutionEl.value = batch?.general_meeting_resolution_result || 'APPROVED';

    renderDividendAccountDeadlinePreview(batch?.account_change_deadline || '');
    fetchDividendBatchItemsPreview(batch?.id || '');
} // End of renderDividendBatchSelectedPanel

function getDividendDefaultAccountDeadlineDate(paymentDueDate) {
    const raw = String(paymentDueDate || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return '';
    const date = new Date(`${raw}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return '';
    date.setUTCDate(date.getUTCDate() - 1);
    return date.toISOString().slice(0, 10);
} // End of getDividendDefaultAccountDeadlineDate

function renderDividendAccountDeadlinePreview(savedDeadline = '') {
    const previewEl = document.getElementById('dividendBatchAccountDeadlinePreview');
    if (!previewEl) return;
    if (savedDeadline) {
        previewEl.innerText = `계좌 등록·변경 마감: ${formatAdminMemberKstDateTime(savedDeadline)}`;
        return;
    }
    const dueDate = getDividendBatchFormValue('dividendBatchPaymentDueDate');
    const deadlineDate = getDividendDefaultAccountDeadlineDate(dueDate);
    previewEl.innerText = deadlineDate
        ? `계좌 등록·변경 마감: ${deadlineDate} 23:59`
        : '계좌 등록·변경 마감: 지급예정일 전날 23:59';
} // End of renderDividendAccountDeadlinePreview

function renderDividendManageBatches() {
    const tbody = document.getElementById('dividendBatchManageBody');
    if (!tbody) return;

    const batches = g_dividend_batch_state.batches;
    if (!batches.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="py-5 text-muted">배당 회차가 없습니다.</td></tr>';
        renderDividendBatchSelectedPanel(null);
        renderDividendBatchItemPreview([], '');
        return;
    }

    tbody.innerHTML = batches.map((batch) => {
        const selectedClass = String(batch.id) === String(g_dividend_batch_state.selectedBatchId) ? 'table-primary' : '';
        const canCalculate = ['DRAFT', 'CALCULATED', 'REVIEW_READY', 'REVISION_REQUIRED'].includes(batch.status);
        const itemCount = Number(batch.item_count || 0);
        const grossTotal = normalizeDividendExportNumber(batch.item_gross_total || batch.total_gross_amount);
        const netTotal = normalizeDividendExportNumber(batch.item_net_total);

        return `
            <tr class="${selectedClass}">
                <td>${escapeHtml(batch.fiscal_year || '-')}</td>
                <td class="text-start">
                    <div class="fw-bold">${escapeHtml(batch.title || '-')}</div>
                    <small class="text-muted">${escapeHtml(formatDividendExportDateValue(batch.period_start))} ~ ${escapeHtml(formatDividendExportDateValue(batch.period_end))}</small>
                </td>
                <td>${getDividendExportStatusBadge(batch.status)}</td>
                <td class="text-end">${escapeHtml(formatDividendExportMoney(grossTotal))}</td>
                <td class="text-end fw-bold">${escapeHtml(formatDividendExportMoney(netTotal))}</td>
                <td>${itemCount.toLocaleString('ko-KR')}건</td>
                <td>
                    <div class="d-flex flex-wrap gap-1 justify-content-center">
                        <button class="btn btn-xs btn-outline-primary" type="button" onclick="selectDividendManageBatch('${escapeJsString(batch.id)}')">선택</button>
                        <button class="btn btn-xs btn-outline-success" type="button" ${canCalculate ? '' : 'disabled'} onclick="runDividendCapitalCalculation('${escapeJsString(batch.id)}')">출자계산</button>
                        <button class="btn btn-xs btn-outline-info" type="button" ${canCalculate ? '' : 'disabled'} onclick="runDividendUsageCalculation('${escapeJsString(batch.id)}')">이용고</button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
} // End of renderDividendManageBatches

const DIVIDEND_TAX_LABELS = Object.freeze({
    individual: '개인', sole_proprietor: '개인사업자', unincorporated_group: '비법인단체',
    domestic_for_profit_corp: '영리법인', nonprofit_or_deemed_corp: '비영리·법인으로 보는 단체',
    government_entity: '국가·지자체', foreign_corp_review: '외국법인',
    missing_or_invalid_biz_no: '사업자번호 미확인', nonresident_review: '비거주자'
});
const DIVIDEND_FULL_PAY_CLASSES = new Set(['domestic_for_profit_corp','nonprofit_or_deemed_corp','government_entity']);
const DIVIDEND_SEPARATE_TAX_CLASSES = new Set(['foreign_corp_review','nonresident_review']);
const DIVIDEND_WITHHOLDING_EDIT_STATES = new Set(['DRAFT','CALCULATED','REVIEW_READY','REVISION_REQUIRED','GENERAL_MEETING_APPROVED']);
const DIVIDEND_WITHHOLDING_PREVIEW_COLS = 'id,member_no_snapshot,member_name_snapshot,capital_dividend_gross,usage_dividend_gross,gross_amount,income_tax_amount,local_income_tax_amount,net_amount,payment_status,member_type_snapshot,biz_middle_code_snapshot,tax_classification,withholding_required,withholding_review_required,withholding_override_applied,withholding_override_reason,withholding_small_amount';

function dividendBusinessNumberHint(value) {
    const raw = String(value ?? '').trim();
    if (!/^(?:[0-9]{10}|[0-9]{3}-[0-9]{2}-[0-9]{5})$/.test(raw)) return '사업자번호 미확인 · 확인 필요';
    const code = raw.replace(/-/g,'').slice(3,5), num = Number(code);
    const type = code === '84' ? 'foreign_corp_review' : code === '82' ? 'nonprofit_or_deemed_corp'
        : code === '83' ? 'government_entity' : ['81','85','86','87','88'].includes(code) ? 'domestic_for_profit_corp'
        : ['80','89'].includes(code) ? 'unincorporated_group'
        : ((num >= 1 && num <= 79) || num >= 90) ? 'sole_proprietor' : '';
    if (!type) return '사업자번호 미확인 · 확인 필요';
    const treatment = type === 'foreign_corp_review' ? '배당 시 별도 확인 필요'
        : DIVIDEND_FULL_PAY_CLASSES.has(type) ? '배당 원천징수 제외 · 전액지급' : '배당 15.4% 원천징수 대상';
    return `중간번호 ${code} → ${DIVIDEND_TAX_LABELS[type]} (${treatment})`;
}
function updateDividendBusinessNumberHint(input) {
    if (!input) return;
    const hint = document.getElementById(input.id + '-withholding');
    if (hint) hint.textContent = input.value ? dividendBusinessNumberHint(input.value) : '';
}
function dividendTaxClassLabel(row) {
    const label = DIVIDEND_TAX_LABELS[row.tax_classification];
    const code = /^[0-9]{2}$/.test(row.biz_middle_code_snapshot ?? '') ? row.biz_middle_code_snapshot : '';
    return label ? label + (code === '00' || !code ? '' : `(${code})`) : '기존 기록';
}
function dividendTaxDecisionLabel(row, rate) {
    if (!row.tax_classification) return '기존 기록';
    if (row.withholding_review_required || DIVIDEND_SEPARATE_TAX_CLASSES.has(row.tax_classification)) return '확인 필요';
    if (row.withholding_small_amount) return '소액부징수';
    if (row.withholding_required === false) return '전액지급';
    return rate ? `원천징수 적용 (${rate})` : '원천징수 적용';
}
function dividendTaxClassCells(row) {
    return [dividendTaxClassLabel(row), row.biz_middle_code_snapshot || row.biz_middle_code || '', dividendTaxDecisionLabel(row),
        row.withholding_override_reason || ''];
}
function dividendTaxSummaryCells(row) {
    const keys = ['withholding_recipient_count','withholding_gross_total','excluded_recipient_count','excluded_gross_total',
        'small_amount_count','small_amount_gross_total','legacy_recipient_count','excluded_corporate_count','excluded_corporate_gross_total',
        'exempt_corp_recipient_count','exempt_corp_gross_total'];
    return keys.map(key => row[key] == null ? '' : Math.trunc(normalizeDividendExportNumber(row[key])));
}
const DIVIDEND_TAX_OUTPUT_HEADINGS = ['과세구분(판별근거)','사업자번호 중간코드','원천징수 적용여부','수동지정 사유'];
const DIVIDEND_TAX_SUMMARY_HEADINGS = ['원천징수 대상 인원(다음 달 10일 신고)','원천징수 대상 세전배당(다음 달 10일 신고)','원천징수 제외 인원','원천징수 제외 전액지급액',
    '소액부징수 인원','소액부징수 전액지급액','기존 판별기록 없음','법인 등 전액지급 인원','법인 등 전액지급액',
    '원천징수 제외 내국법인 인원(다음 해 2월 말 지급명세서)','원천징수 제외 내국법인 전액지급액(다음 해 2월 말 지급명세서)'];
function renderDividendBatchItemPreview(items, batchId, onlyReview = false, {truncated=false} = {}) {
    const tbody = document.getElementById('dividendBatchItemPreviewBody');
    const metaEl = document.getElementById('dividendBatchItemPreviewMeta');
    if (!tbody) return;

    const rows = Array.isArray(items) ? items : [];
    if (!batchId) {
        tbody.innerHTML = '<tr><td colspan="7" class="py-5 text-muted">산출 내역이 없습니다.</td></tr>';
        if (metaEl) metaEl.innerText = '회차를 선택한 뒤 출자/이용 계산을 실행하세요.';
        return;
    }

    if (rows.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="py-5 text-muted">아직 계산된 조합원별 배당 내역이 없습니다.</td></tr>';
        if (metaEl) metaEl.innerText = '출자계산 또는 이용고 계산을 실행하면 표시됩니다.';
        return;
    }

    const batch = getDividendManageSelectedBatch();
    const writable = DIVIDEND_WITHHOLDING_EDIT_STATES.has(batch?.status);
    const totalRate = (Number(batch?.income_tax_rate) + Number(batch?.local_income_tax_rate)) * 100;
    const rateLabel = Number.isFinite(totalRate) ? totalRate.toLocaleString('ko-KR', {maximumFractionDigits: 3}) + '%' : '';
    let grossTotal = 0;
    let netTotal = 0;
    let taxTotal = 0;
    const filtered = onlyReview ? rows.filter(item => item.withholding_review_required || (writable && !item.tax_classification)) : rows;
    for (const item of rows) {
        grossTotal += normalizeDividendExportNumber(item.gross_amount);
        if (!item.withholding_review_required && !(writable && !item.tax_classification)) {
            netTotal += normalizeDividendExportNumber(item.net_amount);
            taxTotal += normalizeDividendExportNumber(item.income_tax_amount) + normalizeDividendExportNumber(item.local_income_tax_amount);
        }
    }
    tbody.innerHTML = filtered.map((item) => {
        const incomeTax = normalizeDividendExportNumber(item.income_tax_amount);
        const localTax = normalizeDividendExportNumber(item.local_income_tax_amount);
        const rowTax = incomeTax + localTax;
        const gross = normalizeDividendExportNumber(item.gross_amount);
        const net = normalizeDividendExportNumber(item.net_amount);
        const pending = item.withholding_review_required || (writable && !item.tax_classification);
        const separate = DIVIDEND_SEPARATE_TAX_CLASSES.has(item.tax_classification);
        const edit = writable && item.payment_status === 'NOT_READY' && item.tax_classification &&
            item.tax_classification !== 'foreign_corp_review';
        const label = pending && !item.tax_classification ? '다시 판별 필요' : dividendTaxDecisionLabel(item, rateLabel);

        return `
            <tr>
                <td class="text-start">
                    <div class="fw-bold">${escapeHtml(item.member_name_snapshot || '-')}</div>
                    <small class="text-muted">${escapeHtml(item.member_no_snapshot || '-')}</small>
                    <div class="d-flex flex-wrap align-items-center gap-1 mt-1">
                        <span class="badge ${pending ? 'text-bg-warning' : 'text-bg-light border'} text-wrap">${escapeHtml(dividendTaxClassLabel(item) + ' · ' + label)}</span>
                        ${item.withholding_override_applied ? '<span class="badge text-bg-light border" title="' + escapeHtml(item.withholding_override_reason || '') + '">수동 지정</span>' : ''}
                    </div>
                    ${edit ? '<button type="button" class="btn btn-sm btn-outline-dark mt-1" data-dividend-withholding-item="' + escapeHtml(item.id) + '">' + (separate ? '거주 여부 정정' : '원천징수 변경') + '</button>' : ''}
                </td>
                <td class="text-end">${escapeHtml(formatDividendExportMoney(item.capital_dividend_gross))}</td>
                <td class="text-end">${escapeHtml(formatDividendExportMoney(item.usage_dividend_gross))}</td>
                <td class="text-end fw-bold">${escapeHtml(formatDividendExportMoney(gross))}</td>
                <td class="text-end text-danger">${pending ? '미확정' : escapeHtml(formatDividendExportMoney(rowTax))}</td>
                <td class="text-end fw-bold text-primary">${pending ? '미확정' : escapeHtml(formatDividendExportMoney(net))}</td>
                <td>${getDividendExportStatusBadge(item.payment_status || 'NOT_READY')}</td>
            </tr>
        `;
    }).join('') || '<tr><td colspan="7" class="py-4 text-muted">확인이 필요한 항목이 없습니다.</td></tr>';

    if (metaEl) {
        const pending = rows.some(item => item.withholding_review_required || (writable && !item.tax_classification));
        const count=truncated?'500명 초과 · 처음 500명 표시':`전체 ${rows.length.toLocaleString('ko-KR')}명`;
        metaEl.innerText = count + ` · ${truncated?'표시분 ':''}세전 ${formatDividendExportMoney(grossTotal)}` +
            (pending ? ' · 세액·실지급액 미확정' : ` · 세금 ${formatDividendExportMoney(taxTotal)} · 세후 ${formatDividendExportMoney(netTotal)}`);
    }
} // End of renderDividendBatchItemPreview

let fallbackDividendPreviewRevision=0;
async function fetchDividendBatchItemsPreview(batchId) {
    const safeBatchId = String(batchId || '').trim();
    const revision=++fallbackDividendPreviewRevision;
    const owner=dividendReadScope('sub-tab-dividend-batches');
    const current=()=>revision===fallbackDividendPreviewRevision&&owner===dividendReadScope('sub-tab-dividend-batches')
        &&String(g_dividend_batch_state.selectedBatchId||'')===safeBatchId;
    const tbody = document.getElementById('dividendBatchItemPreviewBody');
    const metaEl = document.getElementById('dividendBatchItemPreviewMeta');
    if (!tbody||!owner) return;
    if (!safeBatchId) {
        renderDividendBatchItemPreview([], '');
        return;
    }

    tbody.innerHTML = '<tr><td colspan="7" class="py-5"><div class="spinner-border text-primary"></div></td></tr>';
    if (metaEl) metaEl.innerText = '조합원별 산출 내역을 불러오는 중...';

    const { data, error } = await scopeAdminTenant(_supabase
        .from('coop_dividend_batch_items')
        .select(DIVIDEND_WITHHOLDING_PREVIEW_COLS))
        .eq('batch_id', safeBatchId)
        .order('member_no_snapshot', { ascending: true })
        .order('id',{ascending:true})
        .limit(501);

    if(!current())return;
    if (error) {
        tbody.innerHTML = `<tr><td colspan="7" class="py-5 text-danger">${escapeHtml(error.message)}</td></tr>`;
        if (metaEl) metaEl.innerText = '산출 내역 조회 실패';
        return;
    }

    const rows=Array.isArray(data)?data:[];
    renderDividendBatchItemPreview(rows.slice(0,500),safeBatchId,false,{truncated:rows.length>500});
} // End of fetchDividendBatchItemsPreview

function buildDividendMinutesOptionLabel(row) {
    const docNo = String(row?.doc_no || '').trim();
    const title = String(row?.title || '').trim() || '총회 의사록';
    const publishedAt = formatAdminMemberKstDate(row?.published_at, '-');
    return `${docNo ? `${docNo} · ` : ''}${title} · 공개 ${publishedAt}`;
} // End of buildDividendMinutesOptionLabel

function renderDividendGeneralAssemblyMinutesOptions() {
    const selectEl = document.getElementById('dividendBatchMinutesDocId');
    const helpEl = document.getElementById('dividendBatchMinutesHelp');
    if (!selectEl) return;

    const currentValue = selectEl.value || getDividendManageSelectedBatch()?.minutes_doc_id || '';
    const minutes = g_dividend_batch_state.minutes || [];
    const options = ['<option value="">총회 의사록을 선택하세요.</option>'];

    minutes.forEach((row) => {
        const id = String(row.id || '').trim();
        if (!id) return;
        options.push(`<option value="${escapeHtml(id)}">${escapeHtml(buildDividendMinutesOptionLabel(row))}</option>`);
    });

    if (currentValue && !minutes.some((row) => String(row.id) === String(currentValue))) {
        options.push(`<option value="${escapeHtml(currentValue)}">현재 연결된 의사록 (${escapeHtml(currentValue)})</option>`);
    }

    selectEl.innerHTML = options.join('');
    selectEl.value = currentValue;
    if (helpEl) helpEl.innerText = minutes.length
        ? `${minutes.length.toLocaleString('ko-KR')}건의 공개 완료 총회 의사록을 불러왔습니다.`
        : '문서함에 공개 완료된 총회 의사록이 없으면 먼저 의사록을 마감/공개해야 합니다.';
} // End of renderDividendGeneralAssemblyMinutesOptions

async function fetchDividendGeneralAssemblyMinutes(showToast = false) {
    const selectEl = document.getElementById('dividendBatchMinutesDocId');
    const helpEl = document.getElementById('dividendBatchMinutesHelp');
    if (selectEl) selectEl.innerHTML = '<option value="">총회 의사록을 불러오는 중...</option>';
    if (helpEl) helpEl.innerText = '문서함의 공개 완료 총회 의사록을 조회하고 있습니다.';

    const { data, error } = await scopeAdminTenant(_supabase
        .from('minutes')
        .select('id,title,doc_no,doc_type,status,published_at'))
        .eq('doc_type', 'GENERAL_ASSEMBLY')
        .eq('status', 'CLOSED')
        .not('published_at', 'is', null)
        .order('published_at', { ascending: false })
        .limit(100);

    if (error) {
        g_dividend_batch_state.minutes = [];
        if (selectEl) selectEl.innerHTML = '<option value="">총회 의사록을 불러오지 못했습니다.</option>';
        if (helpEl) helpEl.innerText = error.message || '총회 의사록 조회 실패';
        if (showToast) myAlert('총회 의사록 조회 실패: ' + error.message, 'error');
        return;
    }

    g_dividend_batch_state.minutes = Array.isArray(data) ? data : [];
    renderDividendGeneralAssemblyMinutesOptions();
    if (showToast) myAlert('총회 의사록 목록을 새로 불러왔습니다.');
} // End of fetchDividendGeneralAssemblyMinutes

async function initializeDividendBatchTab() {
    const ready=await memberFeatureForPane('dividend','funds-manage',()=>true);
    if(!ready||!document.getElementById('funds-dividend-batches-tab')?.classList.contains('active'))return;
    if (!g_dividend_batch_state.initialized) {
        g_dividend_batch_state.initialized = true;
        resetDividendBatchCreateForm();
    }
    if (!g_dividend_calculation_settings) await loadDividendCalculationSettings();
    await fetchDividendGeneralAssemblyMinutes(false);
    await fetchDividendManageBatches(false);
} // End of initializeDividendBatchTab

async function fetchDividendManageBatches(showToast = false) {
    const tbody = document.getElementById('dividendBatchManageBody');
    if (!tbody) return;

    tbody.innerHTML = '<tr><td colspan="7" class="py-5"><div class="spinner-border text-primary"></div></td></tr>';

    const { data: batches, error } = await scopeAdminTenant(_supabase
        .from('coop_dividend_batches')
        .select('id,fiscal_year,title,period_start,period_end,is_first_dividend,capital_basis_start,capital_basis_end,usage_basis_start,usage_basis_end,capital_dividend_pool,usage_dividend_pool,total_gross_amount,income_tax_rate,local_income_tax_rate,status,minutes_doc_id,general_meeting_date,general_meeting_agenda,general_meeting_resolution_result,payment_due_date,account_change_deadline,payment_accounts_locked_at,capital_calculation_method,capital_share_unit_snapshot,created_at,updated_at'))
        .order('fiscal_year', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(100);

    if (error) {
        tbody.innerHTML = `<tr><td colspan="7" class="py-5 text-danger">${escapeHtml(error.message)}</td></tr>`;
        return;
    }

    const rows = Array.isArray(batches) ? batches : [];
    const ids = rows.map((batch) => batch.id).filter(Boolean);
    let itemRows = [];

    if (ids.length > 0) {
        const { data: items, error: itemError } = await scopeAdminTenant(_supabase
            .from('coop_dividend_batch_items')
            .select('batch_id,gross_amount,net_amount,payment_status'))
            .in('batch_id', ids);

        if (itemError) {
            CoopSafeLog.warn("배당 회차 항목 집계 실패:", itemError);
        } else {
            itemRows = Array.isArray(items) ? items : [];
        }
    }

    const summaryByBatch = new Map();
    itemRows.forEach((item) => {
        const key = String(item.batch_id || '');
        if (!summaryByBatch.has(key)) {
            summaryByBatch.set(key, { item_count: 0, item_gross_total: 0, item_net_total: 0 });
        }
        const summary = summaryByBatch.get(key);
        summary.item_count += 1;
        summary.item_gross_total += normalizeDividendExportNumber(item.gross_amount);
        summary.item_net_total += normalizeDividendExportNumber(item.net_amount);
    });

    g_dividend_batch_state.batches = rows.map((batch) => ({
        ...batch,
        ...(summaryByBatch.get(String(batch.id)) || { item_count: 0, item_gross_total: 0, item_net_total: 0 })
    }));

    const selectedStillExists = g_dividend_batch_state.batches.some((batch) => String(batch.id) === String(g_dividend_batch_state.selectedBatchId));
    if (!selectedStillExists) {
        g_dividend_batch_state.selectedBatchId = g_dividend_batch_state.batches[0]?.id || '';
    }

    renderDividendManageBatches();
    renderDividendBatchSelectedPanel(getDividendManageSelectedBatch());
    if (showToast) myAlert('배당 회차 목록을 새로고침했습니다.');
} // End of fetchDividendManageBatches

function selectDividendManageBatch(batchId) {
    g_dividend_batch_state.selectedBatchId = String(batchId || '');
    renderDividendManageBatches();
    renderDividendBatchSelectedPanel(getDividendManageSelectedBatch());
} // End of selectDividendManageBatch

async function createDividendBatch() {
    const fiscalYear = Number(getDividendBatchFormValue('dividendBatchFiscalYear'));
    const title = getDividendBatchFormValue('dividendBatchTitle');
    const periodStart = getDividendBatchFormValue('dividendBatchPeriodStart');
    const periodEnd = getDividendBatchFormValue('dividendBatchPeriodEnd');
    const capitalStart = getDividendBatchFormValue('dividendBatchCapitalStart');
    const capitalEnd = getDividendBatchFormValue('dividendBatchCapitalEnd');
    const usageStart = getDividendBatchFormValue('dividendBatchUsageStart');
    const usageEnd = getDividendBatchFormValue('dividendBatchUsageEnd');
    const capitalRate = normalizeDividendBatchRate('dividendBatchCapitalRate');
    const incomeTaxRate = Number(getDividendBatchFormValue('dividendBatchIncomeTaxRate'));
    const localIncomeTaxRate = Number(getDividendBatchFormValue('dividendBatchLocalTaxRate'));

    if (!Number.isInteger(fiscalYear) || fiscalYear < 2000 || fiscalYear > 2100) return myAlert('회계연도를 확인해주세요.', 'warning');
    if (!title) return myAlert('회차명을 입력해주세요.', 'warning');
    if (!periodStart || !periodEnd || periodEnd < periodStart) return myAlert('결산 기간을 확인해주세요.', 'warning');
    if (!capitalStart || !capitalEnd || capitalEnd < capitalStart) return myAlert('출자금 기준 기간을 확인해주세요.', 'warning');
    if (!usageStart || !usageEnd || usageEnd < usageStart) return myAlert('이용실적 기준 기간을 확인해주세요.', 'warning');
    if (capitalRate === null || capitalRate > 10) return myAlert('출자금 배당 요율은 0% 이상 10% 이하로 입력해주세요.', 'warning');
    if (!Number.isFinite(incomeTaxRate) || incomeTaxRate < 0 || !Number.isFinite(localIncomeTaxRate) || localIncomeTaxRate < 0) return myAlert('세율을 확인해주세요.', 'warning');

    let capitalBasis = { paidTotal: 0, weightedTotal: 0, averageTotal: 0, annualRateBasisTotal: 0, memberCount: 0 };
    try {
        capitalBasis = await fetchDividendCapitalBasisSummary(capitalStart, capitalEnd);
    } catch (error) {
        return myAlert('출자금 기준 금액 조회 실패: ' + error.message, 'error');
    }
    const capitalPool = calculateDividendCapitalPoolFromRate(capitalBasis.annualRateBasisTotal, capitalRate);

    const coopId = await getAdminMemberCoopId();
    const payload = {
        fiscal_year: fiscalYear,
        title,
        period_start: periodStart,
        period_end: periodEnd,
        is_first_dividend: !!document.getElementById('dividendBatchIsFirst')?.checked,
        capital_basis_start: capitalStart,
        capital_basis_end: capitalEnd,
        usage_basis_start: usageStart,
        usage_basis_end: usageEnd,
        capital_dividend_pool: Math.trunc(capitalPool),
        capital_annual_rate_percent: capitalRate,
        capital_settings_revision: capitalBasis.settingsRevision,
        usage_dividend_pool: 0,
        income_tax_rate: incomeTaxRate,
        local_income_tax_rate: localIncomeTaxRate,
        status: 'DRAFT'
    };
    if (coopId) payload.coop_id = coopId;

    myConfirm(`${title} 회차를 생성하시겠습니까?\n\n산출 방법: ${dividendMethodLabel(capitalBasis.method)}\n출자금 배당 요율: 연 ${capitalRate}%\n연 요율 적용 기준액: ${formatDividendExportMoney(capitalBasis.annualRateBasisTotal)}\n예상 출자금 배당 총액: ${formatDividendExportMoney(capitalPool)}\n이용고 배당은 수동 지급 원장을 불러와 계산합니다.`, async () => {
        showLoading(true);
        const { data, error } = await _supabase
            .from('coop_dividend_batches')
            .insert(payload)
            .select('id')
            .single();
        showLoading(false);

        if (error) return myAlert('배당 회차 생성 실패: ' + error.message, 'error');

        g_dividend_batch_state.selectedBatchId = data?.id || '';
        myAlert('배당 회차가 생성되었습니다.');
        fetchDividendManageBatches(false);
    });
} // End of createDividendBatch

function requireDividendManageBatchId() {
    const batchId = String(g_dividend_batch_state.selectedBatchId || '').trim();
    if (!batchId) {
        myAlert('배당 회차를 먼저 선택해주세요.', 'warning');
        return '';
    }
    return batchId;
} // End of requireDividendManageBatchId

async function runDividendCapitalCalculation(batchId) {
    const targetId = String(batchId || requireDividendManageBatchId()).trim();
    if (!targetId) return;

    myConfirm('선택한 회차의 출자금 기준 배당을 계산하시겠습니까?', async () => {
        showLoading(true);
        const { error } = await _supabase.rpc('calculate_capital_dividend_batch', {
            p_batch_id: targetId,
            p_confirm_replace: true,
            p_capital_statuses: ['완료', '전표완료']
        });
        showLoading(false);

        if (error) return myAlert('출자금 배당 계산 실패: ' + error.message, 'error');
        myAlert('출자금 배당 계산이 완료되었습니다.');
        await fetchDividendManageBatches(false);
    });
} // End of runDividendCapitalCalculation

async function importLegacyUsageLedgerForDividendBatch(batch) {
    const sinceDate = batch?.usage_basis_start ? `${formatDividendExportDateValue(batch.usage_basis_start, '')}T00:00:00+09:00` : null;
    const { data, error } = await _supabase.rpc('import_legacy_coop_points_to_reward_ledger', {
        p_since: sinceDate
    });
    if (error) throw error;
    return data || {};
} // End of importLegacyUsageLedgerForDividendBatch

async function runDividendUsageCalculation(batchId) {
    const targetId = String(batchId || requireDividendManageBatchId()).trim();
    if (!targetId) return;
    const batch = g_dividend_batch_state.batches.find((row) => String(row.id) === targetId) || null;

    myConfirm('선택한 회차의 이용고 배당을 계산하시겠습니까?\n\n기존 수동 지급/차감 내역을 이용실적 보상 원장으로 먼저 불러온 뒤 계산합니다.', async () => {
        showLoading(true);
        let importResult = {};
        let calcError = null;
        try {
            importResult = await importLegacyUsageLedgerForDividendBatch(batch);
            const { error } = await _supabase.rpc('calculate_usage_dividend_batch', {
                p_batch_id: targetId,
                p_confirm_replace: true
            });
            calcError = error;
        } catch (error) {
            calcError = error;
        }
        showLoading(false);

        if (calcError) return myAlert('이용고 배당 계산 실패: ' + calcError.message, 'error');
        const insertedCount = Number(importResult?.inserted_count || 0);
        myAlert(`이용고 배당 계산이 완료되었습니다. 원장 신규 반영 ${insertedCount.toLocaleString('ko-KR')}건`);
        await fetchDividendManageBatches(false);
    });
} // End of runDividendUsageCalculation

async function approveSelectedDividendBatch() {
    const workflow = window.DividendWorkflow;
    const context = workflow?.context('manage');
    if (!workflow?.current(context)) return;
    const batchId = requireDividendManageBatchId();
    if (!batchId) return;

    const minutesDocId = getDividendBatchFormValue('dividendBatchMinutesDocId');
    const meetingDate = getDividendBatchFormValue('dividendBatchMeetingDate');
    const agenda = getDividendBatchFormValue('dividendBatchAgenda');
    const resolutionResult = getDividendBatchFormValue('dividendBatchResolutionResult') || 'APPROVED';

    if (!minutesDocId) return myAlert('총회 의사록을 선택해주세요.', 'warning');
    if (!meetingDate) return myAlert('총회일을 입력해주세요.', 'warning');
    if (!agenda) return myAlert('안건명을 입력해주세요.', 'warning');

    const submitted = {dividendBatchMinutesDocId:minutesDocId,dividendBatchMeetingDate:meetingDate,dividendBatchAgenda:agenda,dividendBatchResolutionResult:resolutionResult};
    if (!await workflow.confirmOnce('선택한 배당 회차에 총회 승인 근거를 반영할까요?',context,() => Object.entries(submitted).every(([id,value]) => getDividendBatchFormValue(id) === value))) return;
    {
        const saveAttempt=workflow.saveStarted(context,batchId);
        if(!saveAttempt)return;
        showLoading(true);
        const { error } = await _supabase.rpc('approve_dividend_batch_by_general_meeting', {
            p_batch_id: batchId,
            p_minutes_doc_id: minutesDocId,
            p_general_meeting_date: meetingDate,
            p_general_meeting_agenda: agenda,
            p_resolution_result: resolutionResult
        });
        showLoading(false);

        if (!error) workflow.saved(batchId,submitted,saveAttempt);
        if (!workflow.current(context)) return;
        if (error) return myAlert('총회 승인 반영 실패: ' + error.message, 'error');
        myAlert('총회 승인 근거가 반영되었습니다.');
        fetchDividendManageBatches(false);
    }
} // End of approveSelectedDividendBatch

async function finalizeSelectedDividendBatch() {
    const workflow = window.DividendWorkflow;
    const context = workflow?.context('manage');
    if (!workflow?.current(context)) return;
    const batchId = requireDividendManageBatchId();
    if (!batchId) return;

    const paymentDueDate = getDividendBatchFormValue('dividendBatchPaymentDueDate');
    if (!paymentDueDate) return myAlert('지급예정일을 입력해주세요.', 'warning');

    if (!await workflow.confirmOnce('선택한 배당 회차를 조합원 공개 상태로 확정할까요?',context,() => getDividendBatchFormValue('dividendBatchPaymentDueDate') === paymentDueDate)) return;
    {
        const saveAttempt=workflow.saveStarted(context,batchId);
        if(!saveAttempt)return;
        showLoading(true);
        const { data, error } = await _supabase.rpc('finalize_dividend_batch_with_payment_policy', {
            p_batch_id: batchId,
            p_payment_due_date: paymentDueDate,
            p_account_change_deadline: null
        });
        if (error) {
            showLoading(false);
            if (workflow.current(context)) myAlert('배당 확정 실패: ' + error.message, 'error');
            return;
        }
        const heldCount = Number(data?.held_item_count || 0);
        workflow.saved(batchId,{dividendBatchPaymentDueDate:paymentDueDate},saveAttempt);
        const deadline = data?.account_change_deadline ? formatAdminMemberKstDateTime(data.account_change_deadline) : '지급예정일 전날 23:59';
        const notificationResult = await dispatchDividendKakaoNotifications(batchId, 'dividend_finalized', false);
        showLoading(false);
        if (!workflow.current(context)) return;
        await fetchDividendManageBatches(false);
        const notificationText = formatDividendNotificationDispatchResult(notificationResult);
        const alertType = getDividendNotificationDispatchAlertType(notificationResult);
        myAlert(`배당 회차가 확정되었습니다.\n계좌 등록·변경 마감: ${deadline}${heldCount > 0 ? `\n계좌 미등록 지급보류: ${heldCount.toLocaleString('ko-KR')}명` : ''}\n${notificationText}`, alertType);
    }
} // End of finalizeSelectedDividendBatch

const DIVIDEND_BANK_TRANSFER_SAMPLE_BANK_NAMES = Object.freeze([
    '* 입금 은행명 입니다. ',
    'BNK투자증권',
    'BOA은행',
    'DB금융투자',
    'HSBC은행',
    'IBK기업은행',
    'IBK투자증권',
    'KB국민은행',
    'KB증권',
    'KDB산업은행',
    'K뱅크',
    'NH농협은행',
    'NH투자증권',
    'SC제일은행',
    'SK증권',
    '경남은행',
    '광주은행',
    '교보증권',
    '기타외국은행',
    '농협회원조합',
    '다올투자증권',
    'iM뱅크 (구)대구',
    '대신증권',
    '도이치은행',
    '메리츠증권',
    '미래에셋대우',
    '미즈호은행',
    '부국증권',
    '부산은행',
    '비엔피파리바은행',
    '산림조합중앙회',
    '산업은행',
    '삼성증권',
    '새마을금고',
    '수출입은행',
    '수협은행',
    '신영증권',
    '신한은행',
    '신한투자증권',
    '신협',
    '에이비엔암로은행',
    '엠유에프지은행',
    '우리은행',
    '우리종합금융',
    '우체국',
    '유안타증권',
    '유진투자증권',
    '엘에스증권',
    '저축은행',
    '전북은행',
    '제이피모간체이스은행',
    '제주은행',
    '중국건설은행',
    '중국공상은행',
    '중국은행',
    '카카오뱅크',
    '카카오페이증권',
    '케이프투자증권',
    '키움증권',
    '토스뱅크',
    '토스증권',
    '하나은행',
    '하나증권',
    '하이투자증권',
    '씨티은행',
    '한국은행',
    '한국투자증권',
    '한국포스증권',
    '한화투자증권',
    '현대차증권'
]);

const g_dividend_export_state = {
    initialized: false,
    batches: [],
    selectedBatchId: '',
    bankRows: null,
    taxRows: null,
    withholdingSummaryRows: null,
    paymentRuns: [],
    selectedPaymentRunId: '',
    paymentRunItems: [],
    notificationSummary: [],
    notificationDispatching: false,
    withdrawalDeemedDividendRows: []
};

function getWithdrawalDeemedDividendRow(withdrawalId) {
    return g_dividend_export_state.withdrawalDeemedDividendRows.find((row) => String(row.withdrawal_id) === String(withdrawalId)) || null;
}

function getWithdrawalDeemedDividendStatusBadge(row) {
    if (row?.tax_status === 'review_pending') return '<span class="badge bg-warning text-dark">세무 검토 대기</span>';
    if (row?.workflow_status === 'refunded') return '<span class="badge bg-success">지급 완료</span>';
    if (row?.tax_status === 'confirmed') return '<span class="badge bg-primary bg-opacity-10 text-primary">세무 검토 완료</span>';
    return '<span class="badge bg-light text-dark border">상태 확인</span>';
}

function renderWithdrawalDeemedDividendReviews() {
    const body = document.getElementById('withdrawalDeemedDividendBody');
    if (!body) return;
    const rows = Array.isArray(g_dividend_export_state.withdrawalDeemedDividendRows)
        ? g_dividend_export_state.withdrawalDeemedDividendRows
        : [];
    if (!rows.length) {
        body.innerHTML = '<tr><td colspan="8" class="text-center text-muted py-4">의제배당 검토 대상인 탈퇴 지분환급이 없습니다.</td></tr>';
        return;
    }
    body.innerHTML = rows.map((row) => {
        const taxTotal = Number(row.income_tax_amount || 0) + Number(row.local_tax_amount || 0);
        const action = row.tax_status === 'review_pending'
            ? `<button class="btn btn-xs btn-primary" type="button" onclick="openWithdrawalDeemedDividendTaxModal('${escapeJsString(row.withdrawal_id)}')">원천세 검토</button>`
            : '<span class="text-muted">확정됨</span>';
        return `
            <tr>
                <td>${escapeHtml(formatDividendExportDateValue(row.decision_meeting_date))}</td>
                <td><div class="fw-bold">${escapeHtml(row.member_name || '-')}</div><div class="x-small text-muted">${escapeHtml(row.member_no || '-')} · ${escapeHtml(row.member_type || '-')}</div></td>
                <td class="text-end">${escapeHtml(formatDividendExportMoney(row.gross_return_amount))}</td>
                <td class="text-end fw-bold text-primary">${escapeHtml(formatDividendExportMoney(row.deemed_dividend_gross_amount))}</td>
                <td class="text-end">${escapeHtml(formatDividendExportMoney(taxTotal))}</td>
                <td class="text-end fw-bold">${escapeHtml(formatDividendExportMoney(row.net_payment_amount))}</td>
                <td>${getWithdrawalDeemedDividendStatusBadge(row)}</td>
                <td>${action}</td>
            </tr>`;
    }).join('');
}

let withdrawalDeemedRead = null;

function cancelWithdrawalDeemedDividendRead() {
    withdrawalDeemedRead?.controller.abort();
    withdrawalDeemedRead = null;
    g_dividend_export_state.initialized = false;
    g_dividend_export_state.withdrawalDeemedDividendRows = [];
    const body = document.getElementById('withdrawalDeemedDividendBody');
    body?.replaceChildren();
    body?.removeAttribute('aria-busy');
}

async function fetchWithdrawalDeemedDividendReviews(showToast = false) {
    const exportPane = 'sub-tab-dividend-exports';
    const pane = dividendReadScope(exportPane) ? exportPane : 'tab-applications';
    const owner = dividendReadScope(pane);
    if (!owner) return [];
    // The application shortcut uses the same server read, but does not paint the hidden export table.
    const body = pane === exportPane ? document.getElementById('withdrawalDeemedDividendBody') : null;
    withdrawalDeemedRead?.controller.abort();
    const read = withdrawalDeemedRead = {owner, controller:new AbortController()};
    const current = () => withdrawalDeemedRead === read && owner === dividendReadScope(pane);
    g_dividend_export_state.withdrawalDeemedDividendRows = [];
    let feedback = null;
    if (body) {
        body.setAttribute('aria-busy','true');
        const row = document.createElement('tr');
        feedback = document.createElement('td'); feedback.colSpan = 8;
        feedback.className = 'text-center text-muted py-4';
        feedback.setAttribute('role','status');
        feedback.textContent = '탈퇴 지분환급 의제배당을 불러오는 중…';
        row.append(feedback); body.replaceChildren(row);
    }
    try {
        const {data,error} = await runAdminMemberRead(() => _supabase.rpc('admin_list_withdrawal_deemed_dividend_reviews'), read.controller.signal);
        if (!current()) return [];
        if (error || !Array.isArray(data)) throw error || new Error('DIVIDEND_WITHDRAWAL_READ_INVALID');
        g_dividend_export_state.withdrawalDeemedDividendRows = data;
        if (body) renderWithdrawalDeemedDividendReviews();
        if (showToast) myAlert('탈퇴 지분환급 의제배당 목록을 새로 불러왔습니다.');
        return data;
    } catch (error) {
        if (current() && feedback) {
            feedback.classList.replace('text-muted','text-danger');
            showDividendReadRetry(feedback,error?.code==='ERP_READ_TIMEOUT'
                ? '의제배당 조회 응답이 지연되고 있습니다.' : '의제배당 목록을 불러오지 못했습니다.',
                () => void fetchWithdrawalDeemedDividendReviews());
        }
        return [];
    } finally {
        if (withdrawalDeemedRead === read) {
            withdrawalDeemedRead = null; body?.removeAttribute('aria-busy');
        }
    }
}

function syncWithdrawalDeemedDividendTaxNet() {
    const withdrawalId = document.getElementById('withdrawalDeemedDividendTaxId')?.value || '';
    const row = getWithdrawalDeemedDividendRow(withdrawalId);
    const grossReturn = Math.max(0, Math.trunc(Number(row?.gross_return_amount || 0)));
    const deemedGross = Math.max(0, Math.trunc(Number(row?.deemed_dividend_gross_amount || 0)));
    const incomeTax = Math.max(0, Math.trunc(Number(ERPNumberInput.raw(document.getElementById('withdrawalDeemedDividendIncomeTax')?.value || 0))));
    const localTax = Math.max(0, Math.trunc(Number(ERPNumberInput.raw(document.getElementById('withdrawalDeemedDividendLocalTax')?.value || 0))));
    const taxTotal = incomeTax + localTax;
    const net = Math.max(0, grossReturn - taxTotal);
    const netEl = document.getElementById('withdrawalDeemedDividendNet');
    const feedback = document.getElementById('withdrawalDeemedDividendTaxFeedback');
    if (netEl) netEl.textContent = `${net.toLocaleString('ko-KR')}원`;
    if (feedback) {
        const invalid = taxTotal > deemedGross;
        feedback.textContent = invalid ? '원천세 합계는 의제배당 검토액을 넘을 수 없습니다.' : '';
        feedback.classList.toggle('d-none', !invalid);
    }
    return { incomeTax, localTax, taxTotal, net, valid: taxTotal <= deemedGross };
}

function openWithdrawalDeemedDividendTaxModal(withdrawalId) {
    const row = getWithdrawalDeemedDividendRow(withdrawalId);
    if (!row || row.tax_status !== 'review_pending') {
        myAlert('세무 검토 대상을 다시 불러온 뒤 시도해주세요.', 'warning');
        return;
    }
    const gross = Math.max(0, Math.trunc(Number(row.deemed_dividend_gross_amount || 0)));
    const isIndividual = String(row.member_type || '').trim() === '개인';
    const suggestedIncomeTax = isIndividual ? Math.floor(gross * 0.14) : 0;
    const suggestedLocalTax = isIndividual ? Math.floor(suggestedIncomeTax * 0.1) : 0;
    document.getElementById('withdrawalDeemedDividendTaxId').value = row.withdrawal_id;
    document.getElementById('withdrawalDeemedDividendTaxMember').textContent = `${row.member_name || '-'} · ${row.member_no || '-'}`;
    document.getElementById('withdrawalDeemedDividendGross').value = `${gross.toLocaleString('ko-KR')}원`;
    document.getElementById('withdrawalDeemedDividendMemberType').value = row.member_type || '-';
    document.getElementById('withdrawalDeemedDividendIncomeTax').value = String(suggestedIncomeTax);
    document.getElementById('withdrawalDeemedDividendLocalTax').value = String(suggestedLocalTax);
    document.getElementById('withdrawalDeemedDividendTaxNote').value = isIndividual
        ? '개인 조합원 · 의제배당 검토액에 일반 배당 원천징수율 참고'
        : '';
    const help = document.getElementById('withdrawalDeemedDividendTaxHelp');
    if (help) help.textContent = isIndividual
        ? '개인 조합원 참고값으로 소득세 14%와 그 소득세의 10%를 넣었습니다. 실제 적용 여부와 세율을 검토한 뒤 확정하세요.'
        : '단체 조합원은 수령인 유형에 따라 원천징수 여부가 달라질 수 있어 세액을 자동 제안하지 않습니다. 세무 검토 후 직접 입력하세요.';
    document.getElementById('withdrawalDeemedDividendTaxFeedback').classList.add('d-none');
    syncWithdrawalDeemedDividendTaxNet();
    const modalEl = document.getElementById('withdrawalDeemedDividendTaxModal');
    applyAdminMemberModalLayer(modalEl);
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
}

async function openWithdrawalDeemedDividendTaxFromApplication(withdrawalId) {
    const owner = dividendReadScope('tab-applications');
    if (!owner) return;
    showLoading(true);
    try {
        const rows = await fetchWithdrawalDeemedDividendReviews(false);
        if (owner !== dividendReadScope('tab-applications')) return;
        const row = Array.isArray(rows)
            ? rows.find((item) => String(item?.withdrawal_id) === String(withdrawalId))
            : null;
        if (!row) {
            myAlert('의제배당 세무 검토 대상을 찾지 못했습니다. 목록을 새로고침한 뒤 다시 시도해주세요.', 'warning');
            return;
        }
        openWithdrawalDeemedDividendTaxModal(withdrawalId);
    } catch (error) {
        myAlert('의제배당 세무 검토 정보를 불러오지 못했습니다: ' + (error?.message || error), 'error');
    } finally {
        showLoading(false);
    }
}

async function submitWithdrawalDeemedDividendTaxReview() {
    const refreshOwner = memberDetailOwner();
    const withdrawalId = Number(document.getElementById('withdrawalDeemedDividendTaxId')?.value || 0);
    const note = String(document.getElementById('withdrawalDeemedDividendTaxNote')?.value || '').trim();
    const amounts = syncWithdrawalDeemedDividendTaxNet();
    const feedback = document.getElementById('withdrawalDeemedDividendTaxFeedback');
    const submit = document.getElementById('withdrawalDeemedDividendTaxSubmit');
    if (!withdrawalId) return myAlert('세무 검토 대상을 다시 선택해주세요.', 'warning');
    if (!amounts.valid) return myAlert('원천세 합계를 다시 확인해주세요.', 'warning');
    if (!note) return myAlert('적용 세율이나 비원천징수 판단의 검토 근거를 입력해주세요.', 'warning');
    submit.disabled = true;
    showLoading(true);
    try {
        const { data, error } = await _supabase.rpc('admin_confirm_withdrawal_deemed_dividend_tax', {
            p_withdrawal_id: withdrawalId,
            p_income_tax_amount: amounts.incomeTax,
            p_local_tax_amount: amounts.localTax,
            p_tax_note: note
        });
        if (error) throw error;
        bootstrap.Modal.getOrCreateInstance(document.getElementById('withdrawalDeemedDividendTaxModal')).hide();
        await Promise.all([fetchWithdrawalDeemedDividendReviews(false), refreshApplicationsAfterConfirmedChange(refreshOwner)]);
        await loadDashboard();
        myAlert(data?.message || '의제배당 세무 검토를 확정했습니다.', 'success');
    } catch (error) {
        const rawMessage = String(error?.hint || error?.message || error || '처리하지 못했습니다.');
        feedback.textContent = rawMessage.includes('PAYOUT_APPROVAL_AND_ACCOUNTING_SYNC_REQUIRED')
            ? '출자금 반환 지출결의를 완료하고 회계관리의 전자결재 연동까지 마친 뒤 지급 완료를 처리해주세요.'
            : rawMessage;
        feedback.classList.remove('d-none');
    } finally {
        showLoading(false);
        submit.disabled = false;
    }
}

async function downloadWithdrawalDeemedDividendTaxLedgerXlsx() {
    if (!(await ensureAdminMemberSpreadsheetReady())) return;
    const rows = await fetchWithdrawalDeemedDividendReviews(false);
    if (!rows.length) return myAlert('내려받을 탈퇴 지분환급 의제배당 내역이 없습니다.', 'warning');
    const sheetRows = [
        ['총회 의결일', '조합원번호', '조합원명', '조합원구분', '총 반환액', '출자원금 반환분', '의제배당 검토액', '소득세', '지방소득세', '실지급액', '세무검토상태', '세무검토근거', '지급일'],
        ...rows.map((row) => [
            formatDividendExportDateValue(row.decision_meeting_date, ''),
            row.member_no || '',
            row.member_name || '',
            row.member_type || '',
            Math.trunc(Number(row.gross_return_amount || 0)),
            Math.trunc(Number(row.capital_refund_amount || 0)),
            Math.trunc(Number(row.deemed_dividend_gross_amount || 0)),
            Math.trunc(Number(row.income_tax_amount || 0)),
            Math.trunc(Number(row.local_tax_amount || 0)),
            Math.trunc(Number(row.net_payment_amount || 0)),
            row.tax_status || '',
            row.tax_note || '',
            formatDividendExportDateValue(row.payment_date, '')
        ])
    ];
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet(sheetRows);
    applyDividendExportSheetWidths(sheet, [14, 14, 14, 12, 14, 16, 18, 12, 14, 14, 16, 42, 14]);
    XLSX.utils.book_append_sheet(workbook, sheet, '탈퇴의제배당');
    const today = getAdminMemberKstDateString().replace(/-/g, '');
    XLSX.writeFile(workbook, `탈퇴지분환급_의제배당_세무검토_${today}.xlsx`);
    myAlert(`탈퇴 지분환급 의제배당 세무 검토 장부 ${rows.length.toLocaleString('ko-KR')}건을 만들었습니다.`);
}

function normalizeDividendExportNumber(value) {
    const n = Number(value ?? 0);
    return Number.isFinite(n) ? n : 0;
} // End of normalizeDividendExportNumber

function formatDividendExportMoney(value) {
    return `${Math.trunc(normalizeDividendExportNumber(value)).toLocaleString('ko-KR')}원`;
} // End of formatDividendExportMoney

function formatDividendExportDateValue(value, fallback = '-') {
    const raw = String(value ?? '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    return formatAdminMemberKstDate(value, fallback);
} // End of formatDividendExportDateValue

function sanitizeDividendExportFilePart(value, fallback = '배당') {
    const normalized = String(value ?? '')
        .replace(/[\\/:*?"<>|]/g, ' ')
        .replace(/\s+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 36);
    return normalized || fallback;
} // End of sanitizeDividendExportFilePart

function getDividendExportSelectedBatch() {
    const selectedId = g_dividend_export_state.selectedBatchId;
    return g_dividend_export_state.batches.find((batch) => String(batch.batch_id) === String(selectedId)) || null;
} // End of getDividendExportSelectedBatch

function getDividendSelectedPaymentRun() {
    const selectedId = String(g_dividend_export_state.selectedPaymentRunId || '');
    return g_dividend_export_state.paymentRuns.find((run) => String(run.payment_run_id) === selectedId) || null;
} // End of getDividendSelectedPaymentRun

function makeDividendExportFileName(suffix, extension) {
    const batch = getDividendExportSelectedBatch();
    const fiscalYear = sanitizeDividendExportFilePart(batch?.fiscal_year || '연도');
    const title = sanitizeDividendExportFilePart(batch?.title || '확정배당');
    const today = getAdminMemberKstDateString().replace(/-/g, '');
    const cleanSuffix = sanitizeDividendExportFilePart(suffix, '파일');
    return `배당_${fiscalYear}_${title}_${cleanSuffix}_${today}.${extension}`;
} // End of makeDividendExportFileName

function getDividendExportRpcErrorMessage(error) {
    const message = String(error?.message || error?.hint || error || '알 수 없는 오류');
    if (/Could not find the function|schema cache|42883|not exist/i.test(message)) {
        return '배당 지급 7단계 DB 스크립트 적용 후 사용할 수 있습니다.';
    }
    if (message.includes('ACCOUNT_CHANGE_DEADLINE_NOT_REACHED')) return '계좌 등록·변경 마감 전에는 지급파일을 확정할 수 없습니다.';
    if (message.includes('ACTIVE_DIVIDEND_PAYMENT_RUN_EXISTS')) return '이미 확정된 지급파일이 있습니다. 기존 지급파일을 완료하거나 취소한 뒤 다시 시도하세요.';
    if (message.includes('ACCOUNT_CHANGE_DEADLINE_NOT_SET')) return '배당 확정 단계에서 계좌 등록·변경 마감일을 먼저 설정해야 합니다.';
    if (message.includes('PAYOUT_APPROVAL_AND_ACCOUNTING_SYNC_REQUIRED')) return '배당금 지출결의를 완료하고 회계관리의 전자결재 연동까지 마친 뒤 지급파일을 만들 수 있습니다.';
    if (message.includes('PAYMENT_RUN_NOT_CONFIRMABLE')) return '현재 지급파일은 결과를 반영할 수 있는 상태가 아닙니다.';
    if (message.includes('DIVIDEND_ACTUAL_PAYMENT_DATE_REQUIRED')) return '화면을 새로고침한 뒤 실제 은행 지급일을 입력해 주세요.';
    if (message.includes('DIVIDEND_ACTUAL_PAYMENT_DATE_OUTSIDE_RUN')) return '실제 지급일은 이 파일의 생성일 이후부터 오늘까지 입력할 수 있습니다.';
    if (message.includes('BANK_ACCOUNT_NOT_REGISTERED_FOR_REPAYMENT')) return '재지급에 사용할 계좌가 아직 등록되지 않았습니다.';
    if (message.includes('BANK_ACCOUNT_INCOMPLETE_FOR_REPAYMENT')) return '재지급 계좌의 은행명·계좌번호·예금주를 다시 확인해 주세요.';
    return message;
} // End of getDividendExportRpcErrorMessage

function getDividendExportStatusBadge(status) {
    const safeStatus = escapeHtml(status || '-');
    if (status === 'DRAFT') return '<span class="badge bg-light text-dark border">작성중</span>';
    if (status === 'CALCULATED') return '<span class="badge bg-secondary bg-opacity-10 text-secondary">계산완료</span>';
    if (status === 'REVIEW_READY') return '<span class="badge bg-warning bg-opacity-10 text-dark">검토대기</span>';
    if (status === 'GENERAL_MEETING_APPROVED') return '<span class="badge bg-success bg-opacity-10 text-success">총회승인</span>';
    if (status === 'FINALIZED') return '<span class="badge bg-primary bg-opacity-10 text-primary">확정</span>';
    if (status === 'PAYMENT_READY') return '<span class="badge bg-info bg-opacity-10 text-info">지급준비</span>';
    if (status === 'PARTIALLY_PAID') return '<span class="badge bg-warning bg-opacity-10 text-dark">부분지급</span>';
    if (status === 'PAID') return '<span class="badge bg-success">지급완료</span>';
    if (status === 'REVISION_REQUIRED') return '<span class="badge bg-danger bg-opacity-10 text-danger">수정필요</span>';
    if (status === 'CANCELED') return '<span class="badge bg-dark">취소</span>';
    if (status === 'READY') return '<span class="badge bg-info bg-opacity-10 text-info">지급대기</span>';
    if (status === 'FILE_EXPORTED') return '<span class="badge bg-primary bg-opacity-10 text-primary">파일생성</span>';
    if (status === 'FAILED') return '<span class="badge bg-danger bg-opacity-10 text-danger">지급실패</span>';
    if (status === 'HELD') return '<span class="badge bg-secondary">보류</span>';
    if (status === 'NOT_READY') return '<span class="badge bg-light text-dark border">미준비</span>';
    return `<span class="badge bg-light text-dark border">${safeStatus}</span>`;
} // End of getDividendExportStatusBadge

function renderDividendExportSelectedBatch(batch) {
    renderDividendPaymentResult();
    document.getElementById('dividendExportSelectedTitle').innerText = batch?.title || '선택된 회차 없음';
    document.getElementById('dividendExportSelectedMeta').innerText = batch
        ? `${batch.fiscal_year}년 · ${formatDividendExportDateValue(batch.period_start)} ~ ${formatDividendExportDateValue(batch.period_end)} · 지급예정 ${formatDividendExportDateValue(batch.payment_due_date)} · 계좌마감 ${batch.account_change_deadline ? formatAdminMemberKstDateTime(batch.account_change_deadline) : '미설정'}`
        : '확정 배당 회차를 선택해주세요.';
    document.getElementById('dividendExportSelectedStatus').innerText = batch?.status || '-';
    document.getElementById('dividendExportPayableCount').innerText = `${Number(batch?.payable_count || 0).toLocaleString('ko-KR')}건`;
    document.getElementById('dividendExportMissingBankCount').innerText = `${Number(batch?.missing_bank_count || 0).toLocaleString('ko-KR')}건`;
    document.getElementById('dividendExportMissingIdentifierCount').innerText = `${Number(batch?.missing_identifier_count || 0).toLocaleString('ko-KR')}건`;
} // End of renderDividendExportSelectedBatch

function renderDividendActualPaymentField(run) {
    const field = document.getElementById('dividendActualPaymentField');
    const input = document.getElementById('dividendActualPaymentDate');
    if (!field || !input) return;
    const visible = run?.status === 'EXPORTED' && Number(run.item_count) > 0;
    const key = visible ? String(run.payment_run_id) : '';
    if (input.dataset.run !== key) input.value = '';
    input.dataset.run = key;
    field.hidden = !visible;
    input.disabled = !visible || hasPendingDividendPaymentResult();
    input.min = visible ? formatAdminMemberKstDate(run.exported_at,'') : '';
    input.max = visible ? getAdminMemberKstDateString() : '';
}

function renderDividendPaymentRunState() {
    const run = getDividendSelectedPaymentRun();
    renderDividendActualPaymentField(run);
    const statusEl = document.getElementById('dividendPaymentRunStatus');
    const metaEl = document.getElementById('dividendPaymentRunMeta');
    const bodyEl = document.getElementById('dividendPaymentRunItemBody');
    const confirmButton = document.getElementById('dividendPaymentConfirmButton');
    const cancelButton = document.getElementById('dividendPaymentCancelButton');
    if (!statusEl || !metaEl || !bodyEl) return;

    if (!run) {
        statusEl.className = 'badge bg-light text-dark border';
        statusEl.innerText = '지급파일 없음';
        metaEl.innerText = '지급파일을 확정하면 계좌가 잠기고 처리 결과를 기록할 수 있습니다.';
        bodyEl.innerHTML = '<tr><td colspan="5" class="text-center text-muted py-3">지급파일을 먼저 확정해주세요.</td></tr>';
        if (confirmButton) confirmButton.disabled = true;
        if (cancelButton) cancelButton.disabled = true;
        renderDividendPaymentResult();
        return;
    }

    statusEl.innerHTML = getDividendExportStatusBadge(run.status);
    statusEl.className = '';
    metaEl.innerText = `파일 생성 ${formatAdminMemberKstDateTime(run.exported_at)} · 이체대상 ${Number(run.item_count || 0).toLocaleString('ko-KR')}명 · 보류 ${Number(run.held_count || 0).toLocaleString('ko-KR')}명 · ${formatDividendExportMoney(run.total_net_amount)}`;

    const items = Array.isArray(g_dividend_export_state.paymentRunItems) ? g_dividend_export_state.paymentRunItems : [];
    const resultPending=hasPendingDividendPaymentResult();
    bodyEl.innerHTML = items.length ? items.map((item) => {
        const canMarkFailed = run.status === 'EXPORTED' && item.status === 'READY' && !resultPending;
        return `
            <tr>
                <td class="text-center">
                    <input class="form-check-input dividend-payment-failed-check" type="checkbox" value="${escapeHtml(item.run_item_id || '')}" ${canMarkFailed ? '' : 'disabled'} aria-label="은행 이체 실패 표시">
                </td>
                <td>
                    <div class="fw-bold">${escapeHtml(item.member_name || '-')}</div>
                    <div class="x-small text-muted">${escapeHtml(item.member_no || '-')}</div>
                </td>
                <td>${escapeHtml(item.payment_account_display || '미등록')}</td>
                <td class="text-end fw-bold">${escapeHtml(formatDividendExportMoney(item.transfer_amount))}</td>
                <td>${getDividendExportStatusBadge(item.status)}</td>
            </tr>
        `;
    }).join('') : '<tr><td colspan="5" class="text-center text-muted py-3">지급 항목이 없습니다.</td></tr>';

    if (confirmButton) confirmButton.disabled = run.status !== 'EXPORTED' || Number(run.item_count || 0) <= 0;
    if (cancelButton) cancelButton.disabled = run.status !== 'EXPORTED';
    renderDividendPaymentResult();
} // End of renderDividendPaymentRunState

function renderDividendNotificationSummary() {
    const summaryEl = document.getElementById('dividendNotificationSummary');
    if (!summaryEl) return;
    const rows = Array.isArray(g_dividend_export_state.notificationSummary) ? g_dividend_export_state.notificationSummary : [];
    if (!rows.length) {
        summaryEl.innerText = '발송 대기 또는 처리된 배당 알림이 없습니다.';
        return;
    }
    summaryEl.innerHTML = rows.map((row) => {
        const label = row.event_type === 'dividend_paid' ? '지급완료' : '확정';
        return `<div><strong>${label}</strong> · 대기 ${Number(row.queued_count || 0).toLocaleString('ko-KR')} · 처리중 ${Number(row.processing_count || 0).toLocaleString('ko-KR')} · 접수 ${Number(row.accepted_count || 0).toLocaleString('ko-KR')} · 실패 ${Number(row.failed_count || 0).toLocaleString('ko-KR')} · 결과확인 ${Number(row.unknown_count || 0).toLocaleString('ko-KR')} · 미발송 ${Number(row.skipped_count || 0).toLocaleString('ko-KR')}</div>`;
    }).join('');
} // End of renderDividendNotificationSummary

async function fetchDividendPaymentState() {
    const batchId = String(g_dividend_export_state.selectedBatchId || '');
    if (!batchId) {
        g_dividend_export_state.paymentRuns = [];
        g_dividend_export_state.selectedPaymentRunId = '';
        g_dividend_export_state.paymentRunItems = [];
        g_dividend_export_state.notificationSummary = [];
        renderDividendPaymentRunState();
        renderDividendNotificationSummary();
        return;
    }

    const [runResult, notificationResult] = await Promise.all([
        _supabase.rpc('list_dividend_payment_runs', { p_batch_id: batchId }),
        _supabase.rpc('get_dividend_notification_summary', { p_batch_id: batchId })
    ]);

    if (runResult.error) {
        document.getElementById('dividendPaymentRunMeta').innerText = getDividendExportRpcErrorMessage(runResult.error);
        g_dividend_export_state.paymentRuns = [];
        g_dividend_export_state.paymentRunItems = [];
    } else {
        g_dividend_export_state.paymentRuns = Array.isArray(runResult.data) ? runResult.data : [];
        const selectedExists = g_dividend_export_state.paymentRuns.some((run) => String(run.payment_run_id) === String(g_dividend_export_state.selectedPaymentRunId));
        if (!selectedExists) {
            const activeRun = g_dividend_export_state.paymentRuns.find((run) => run.status === 'EXPORTED');
            g_dividend_export_state.selectedPaymentRunId = activeRun?.payment_run_id || g_dividend_export_state.paymentRuns[0]?.payment_run_id || '';
        }

        if (g_dividend_export_state.selectedPaymentRunId) {
            const itemResult = await _supabase.rpc('list_dividend_payment_run_items', {
                p_payment_run_id: g_dividend_export_state.selectedPaymentRunId
            });
            g_dividend_export_state.paymentRunItems = itemResult.error || !Array.isArray(itemResult.data) ? [] : itemResult.data;
        } else {
            g_dividend_export_state.paymentRunItems = [];
        }
    }

    g_dividend_export_state.notificationSummary = notificationResult.error || !Array.isArray(notificationResult.data)
        ? []
        : notificationResult.data;
    renderDividendPaymentRunState();
    renderDividendNotificationSummary();
} // End of fetchDividendPaymentState

function renderDividendExportBatches() {
    const tbody = document.getElementById('dividendExportBatchBody');
    const batches = g_dividend_export_state.batches;

    if (!batches.length) {
        tbody.innerHTML = '<tr><td colspan="6" class="py-5 text-muted">확정된 배당 회차가 없습니다.</td></tr>';
        renderDividendExportSelectedBatch(null);
        return;
    }

    tbody.innerHTML = batches.map((batch) => {
        const selectedClass = String(batch.batch_id) === String(g_dividend_export_state.selectedBatchId) ? 'table-primary' : '';
        const missingBank = Number(batch.missing_bank_count || 0);
        const bankBadge = missingBank > 0
            ? `<span class="badge bg-danger">${missingBank.toLocaleString('ko-KR')}건 누락</span>`
            : '<span class="badge bg-success bg-opacity-10 text-success">확인</span>';

        return `
            <tr class="${selectedClass}">
                <td>${escapeHtml(batch.fiscal_year || '-')}</td>
                <td class="text-start">
                    <div class="fw-bold">${escapeHtml(batch.title || '-')}</div>
                    <small class="text-muted">${escapeHtml(formatDividendExportDateValue(batch.period_start))} ~ ${escapeHtml(formatDividendExportDateValue(batch.period_end))}</small>
                </td>
                <td>${getDividendExportStatusBadge(batch.status)}</td>
                <td class="text-end fw-bold">${escapeHtml(formatDividendExportMoney(batch.net_total))}</td>
                <td>${bankBadge}</td>
                <td>
                    <button class="btn btn-xs btn-outline-primary" type="button" onclick="selectDividendExportBatch('${escapeJsString(batch.batch_id)}')">
                        선택
                    </button>
                </td>
            </tr>
        `;
    }).join('');
} // End of renderDividendExportBatches

async function initializeDividendExportTab() {
    const ready=await memberFeatureForPane('dividend','funds-manage',()=>true);
    if(!ready||!document.getElementById('funds-dividend-exports-tab')?.classList.contains('active'))return;
    if (g_dividend_export_state.initialized) return;
    g_dividend_export_state.initialized = true;
    await Promise.all([
        fetchDividendExportBatches(false),
        fetchWithdrawalDeemedDividendReviews(false)
    ]);
} // End of initializeDividendExportTab

async function fetchDividendExportBatches(showToast = false) {
    const tbody = document.getElementById('dividendExportBatchBody');
    if (!tbody) return;

    tbody.innerHTML = '<tr><td colspan="6" class="py-5"><div class="spinner-border text-primary"></div></td></tr>';

    const { data, error } = await _supabase.rpc('list_dividend_export_batches', { p_limit: 50 });

    if (error) {
        const message = getDividendExportRpcErrorMessage(error);
        tbody.innerHTML = `<tr><td colspan="6" class="py-5 text-danger">${escapeHtml(message)}</td></tr>`;
        document.getElementById('dividendExportLastLoaded').innerText = message;
        return;
    }

    const rows = Array.isArray(data) ? data : [];
    const batchIds = rows.map((row) => row.batch_id).filter(Boolean);
    let policyMap = new Map();
    if (batchIds.length > 0) {
        const { data: policyRows, error: policyError } = await scopeAdminTenant(_supabase
            .from('coop_dividend_batches')
            .select('id,account_change_deadline,payment_accounts_locked_at'))
            .in('id', batchIds);
        if (!policyError) {
            policyMap = new Map((policyRows || []).map((row) => [String(row.id), row]));
        }
    }
    g_dividend_export_state.batches = rows.map((row) => ({
        ...row,
        ...(policyMap.get(String(row.batch_id)) || {})
    }));

    const selectedStillExists = g_dividend_export_state.batches.some((batch) => String(batch.batch_id) === String(g_dividend_export_state.selectedBatchId));
    if (!selectedStillExists) {
        g_dividend_export_state.selectedBatchId = g_dividend_export_state.batches[0]?.batch_id || '';
    }

    g_dividend_export_state.bankRows = null;
    g_dividend_export_state.taxRows = null;
    g_dividend_export_state.withholdingSummaryRows = null;

    renderDividendExportBatches();
    renderDividendExportSelectedBatch(getDividendExportSelectedBatch());
    document.getElementById('dividendExportLastLoaded').innerText = g_dividend_export_state.selectedBatchId
        ? '회차를 선택했습니다. 다운로드 버튼을 누르면 최신 행을 조회합니다.'
        : '파일 데이터가 아직 준비되지 않았습니다.';

    await fetchDividendPaymentState();
    if (showToast) myAlert('확정 배당 회차를 새로고침했습니다.');
} // End of fetchDividendExportBatches

async function selectDividendExportBatch(batchId) {
    g_dividend_export_state.selectedBatchId = String(batchId || '');
    g_dividend_export_state.bankRows = null;
    g_dividend_export_state.taxRows = null;
    g_dividend_export_state.withholdingSummaryRows = null;
    renderDividendExportBatches();
    renderDividendExportSelectedBatch(getDividendExportSelectedBatch());
    document.getElementById('dividendExportLastLoaded').innerText = '선택한 회차의 파일 데이터가 아직 준비되지 않았습니다.';
    await fetchDividendPaymentState();
} // End of selectDividendExportBatch

function requireDividendExportBatchId() {
    const batchId = String(g_dividend_export_state.selectedBatchId || '').trim();
    if (!batchId) {
        myAlert('확정 배당 회차를 먼저 선택해주세요.', 'warning');
        return '';
    }
    return batchId;
} // End of requireDividendExportBatchId

async function loadDividendExportRows(forceRefresh = false, sources = 'all') {
    const batchId = requireDividendExportBatchId();
    if (!batchId) return null;

    sources=['tax-summary','tax','summary'].includes(sources)?sources:'all';
    const needBank=sources==='all',needTax=sources!=='summary',needSummary=sources!=='tax';
    if (sources==='all' && !forceRefresh
        && Array.isArray(g_dividend_export_state.bankRows)
        && Array.isArray(g_dividend_export_state.taxRows)
        && Array.isArray(g_dividend_export_state.withholdingSummaryRows)) {
        return {
            bankRows: g_dividend_export_state.bankRows,
            taxRows: g_dividend_export_state.taxRows,
            withholdingSummaryRows: g_dividend_export_state.withholdingSummaryRows
        };
    }

    const debitMemo = document.getElementById('dividendExportDebitMemo')?.value || '배당금';
    const creditMemo = document.getElementById('dividendExportCreditMemo')?.value || '배당금';

    showLoading(true);
    try {
        const [bankResult, taxResult, summaryResult] = await Promise.all([
            needBank ? _supabase.rpc('get_dividend_bank_transfer_rows', {
                p_batch_id: batchId,
                p_debit_memo: debitMemo,
                p_credit_memo: creditMemo
            }) : {data:[]},
            needTax ? _supabase.rpc('get_dividend_tax_ledger_rows', { p_batch_id: batchId }) : {data:[]},
            needSummary ? _supabase.rpc('get_dividend_withholding_summary', { p_batch_id: batchId }) : {data:[]}
        ]);

        const error = bankResult.error || taxResult.error || summaryResult.error;
        if (error) throw error;

        if(needBank)g_dividend_export_state.bankRows = Array.isArray(bankResult.data) ? bankResult.data : [];
        if(needTax)g_dividend_export_state.taxRows = Array.isArray(taxResult.data) ? taxResult.data : [];
        if(needSummary)g_dividend_export_state.withholdingSummaryRows = Array.isArray(summaryResult.data) ? summaryResult.data : [];
        document.getElementById('dividendExportLastLoaded').innerText = `${formatAdminMemberKstDateTime(new Date())} 기준 파일 데이터 준비 완료`;

        return {
            bankRows: g_dividend_export_state.bankRows,
            taxRows: g_dividend_export_state.taxRows,
            withholdingSummaryRows: g_dividend_export_state.withholdingSummaryRows
        };
    } catch (e) {
        const message = getDividendExportRpcErrorMessage(e);
        document.getElementById('dividendExportLastLoaded').innerText = message;
        myAlert('파일 데이터 조회 실패: ' + message, 'error');
        return null;
    } finally {
        showLoading(false);
    }
} // End of loadDividendExportRows

function applyDividendExportSheetWidths(sheet, widths) {
    sheet['!cols'] = widths.map((wch) => ({ wch }));
} // End of applyDividendExportSheetWidths

function createDividendPaymentRequestKey(batchId) {
    const randomPart = globalThis.crypto?.randomUUID
        ? globalThis.crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    return `dividend-payment:${batchId}:${randomPart}`;
} // End of createDividendPaymentRequestKey

const dividendBankFileRequests = new Map();
let dividendBankFileBusy = false;
const paymentRecordUuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const paymentRecordDate=/^\d{4}-\d{2}-\d{2}$/;
const dividendTerminalStates=new Set(['CONFIRMED_PAID','PARTIALLY_FAILED']);
const paymentConfirmationReads=new Map();
let dividendConfirmationWriting=false;
function dividendPaymentRecordStore(context=window.DividendWorkflow?.context('export')) {
    const actor=String(adminCertificateAuthId||''),coop=String(g_adminMemberRuntime?.coop_id||'');
    const key=actor&&coop&&context?.owner&&paymentRecordUuid.test(context.batch)
        ?'coop.dividend.payment.result.v1:'+encodeURIComponent(JSON.stringify([actor,coop,context.batch])):'';
    if(!key)return null;
    return window.ERPWriteResult.store(key,entry=>paymentRecordUuid.test(entry.run)&&(entry.kind==='cancel'||(entry.kind==='confirm'
        &&Number.isSafeInteger(entry.count)&&entry.count>0&&Number.isSafeInteger(entry.failed)&&entry.failed>=0&&entry.failed<=entry.count
        &&Number.isSafeInteger(entry.held)&&entry.held>=0&&/^[a-f0-9]{64}$/.test(entry.proof)
        &&(entry.failed===entry.count?entry.date==='':paymentRecordDate.test(entry.date)))));
}
function hasPendingDividendPaymentResult(context) {
    const state=dividendPaymentRecordStore(context)?.read();
    return !!(state?.entry||state?.blocked);
}
function renderDividendPaymentResult(message='') {
    const panel=document.getElementById('dividendPaymentResult');
    if(!panel)return;
    const ctx=window.DividendWorkflow?.context('export');
    const visible=window.DividendWorkflow?.current(ctx);
    const {entry,blocked}=dividendPaymentRecordStore(ctx)?.read()||{};
    panel.hidden=!visible||(!entry&&!blocked&&!message);
    panel.querySelector('p').textContent=message||(blocked?'이전 지급 요청을 읽지 못했습니다. 기존 지급 현황을 확인해 주세요.':
        entry?'지급 결과를 다시 반영하지 않고 기존 기록만 확인합니다.':'');
    panel.querySelector('button').hidden=!entry;
    panel.querySelector('button').disabled=!visible||dividendConfirmationWriting||!!paymentConfirmationReads.get(entry?.request)?.current();
    if(!visible)return;
    const file=document.getElementById('dividendPaymentFileButton');
    if (entry||blocked) {
        for(const id of ['dividendPaymentConfirmButton','dividendPaymentCancelButton','dividendActualPaymentDate']){
            const control=document.getElementById(id);if(control)control.disabled=true;
        }
        document.querySelectorAll('.dividend-payment-failed-check').forEach(input=>{input.disabled=true;});
        if(file){file.disabled=true;file.dataset.waitingPaymentResult='1';}
    } else if(file?.dataset.waitingPaymentResult) {
        delete file.dataset.waitingPaymentResult;
        file.disabled=dividendBankFileBusy;
    }
}
function hashDividendPaymentItems(items) {
    return window.ERPWriteResult.hash(items.map(row=>[row.id,row.status,row.date]).sort((a,b)=>a[0].localeCompare(b[0])));
}
async function readDividendPaymentRecord(context,entry,signal,current) {
    const query=request=>window.ERPReadDeadline.query(request,signal);
    const result=await query(_supabase.rpc('list_dividend_payment_runs',{p_batch_id:context.batch})
        .select('payment_run_id,status,item_count,held_count,paid_count,failed_count,confirmed_at').eq('payment_run_id',entry.run).maybeSingle());
    if(result.error)throw result.error;
    const run=result.data;
    if(!run||String(run.payment_run_id)!==entry.run)return 'pending';
    if(['CANCELLED','CANCELED'].includes(run.status))return 'cancelled';
    if(!dividendTerminalStates.has(run.status)||!run.confirmed_at)return 'pending';
    if(entry.kind==='cancel')return 'different';
    const paid=Number(run.paid_count),failed=Number(run.failed_count),held=Number(run.held_count);
    if([paid,failed,held].some(n=>!Number.isSafeInteger(n)||n<0)||paid+failed!==Number(run.item_count))return 'pending';
    const rows=[];
    let cursor='';
    while(!signal.aborted&&current()){
        let request=_supabase.rpc('list_dividend_payment_run_items',{p_payment_run_id:entry.run})
            .select('run_item_id,status,paid_at').order('run_item_id',{ascending:true}).limit(250);
        if(cursor)request=request.gt('run_item_id',cursor);
        const page=await query(request);
        if(page.error||!Array.isArray(page.data))throw page.error||Error('DIVIDEND_PAYMENT_RESULT');
        if(!page.data.length)break;
        for(const row of page.data){
            if(!paymentRecordUuid.test(row.run_item_id)||row.run_item_id<=cursor)return 'pending';
            cursor=row.run_item_id;
            const date=row.paid_at?formatAdminMemberKstDate(row.paid_at,''):'';
            if(!['PAID','FAILED','HELD'].includes(row.status)||(row.status==='PAID'?!paymentRecordDate.test(date):!!row.paid_at))return 'pending';
            rows.push({id:cursor,status:row.status,date});
        }
        if(rows.length>paid+failed+held)return 'pending';
    }
    if(signal.aborted||!current()||rows.length!==paid+failed+held
        ||rows.filter(row=>row.status==='PAID').length!==paid||rows.filter(row=>row.status==='FAILED').length!==failed)return 'pending';
    return entry.count===paid+failed&&entry.held===held&&entry.failed===failed&&await hashDividendPaymentItems(rows)===entry.proof
        ?'confirmed':'different';
}
async function checkDividendPaymentResult() {
    const workflow=window.DividendWorkflow,context=workflow?.context('export');
    const current=()=>workflow?.current(context);
    if(!current()||dividendConfirmationWriting)return;
    const store=dividendPaymentRecordStore(context),entry=store?.read().entry;
    if(!entry||paymentConfirmationReads.get(entry.request)?.current())return;
    const task={current};
    paymentConfirmationReads.set(entry.request,task);
    renderDividendPaymentResult('지급 결과를 확인하는 중…');
    let message='';
    try {
        const result=await window.ERPReadDeadline.run(signal=>readDividendPaymentRecord(context,entry,signal,current));
        if(!current()||paymentConfirmationReads.get(entry.request)!==task||!store.matches(entry))return;
        if(result!=='pending'&&store.clear(entry)){
            message=result==='confirmed'?'은행 지급 결과가 저장된 것을 확인했습니다.':
                result==='cancelled'?'지급파일이 이미 취소된 것을 확인했습니다.':'이미 다른 지급 결과가 저장돼 있습니다. 최신 지급 내역을 확인해 주세요.';
            void fetchDividendPaymentState();
        }else message='아직 지급 결과를 확인하지 못했습니다. 다시 반영하지 않고 결과만 확인합니다.';
    }catch(error){
        message=error?.code==='ERP_READ_TIMEOUT'?'지급 결과 조회가 지연되었습니다. 다시 확인해 주세요.':'지급 결과를 조회하지 못했습니다. 다시 확인해 주세요.';
    }finally{
        if(paymentConfirmationReads.get(entry.request)===task){
            paymentConfirmationReads.delete(entry.request);
            if(current())renderDividendPaymentResult(message);
        }
    }
}

async function readDividendPayoutWithinDeadline(query) {
    const controller = new AbortController();
    let timer;
    try {
        return await Promise.race([
            Promise.resolve(query.abortSignal(controller.signal)),
            new Promise((_, reject) => { timer = setTimeout(() => {
                reject(new Error('지급 관련 조회가 지연되었습니다. 다시 확인해 주세요.'));
                controller.abort();
            }, 10000); })
        ]);
    } finally { clearTimeout(timer); }
}

async function readDividendBankPreflight(batchId, current) {
    const rows = [];
    for (let offset = 0; current(); offset += 500) {
        const {data,error} = await readDividendPayoutWithinDeadline(_supabase
            .rpc('preview_dividend_payment_run_banks', {p_batch_id: batchId}).order('item_id').range(offset,offset+499));
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error('지급 후보 계좌를 확인하지 못했습니다.');
        rows.push(...data);
        if (data.length < 500) return rows;
    }
    return null;
}

async function readDividendLockedTransferRows(runId, current) {
    const rows = [];
    const ids = new Set();
    for (let offset = 0; current(); offset += 500) {
        const {data,error} = await readDividendPayoutWithinDeadline(_supabase
            .rpc('get_dividend_payment_run_rows',{p_payment_run_id:runId})
            .order('member_no',{nullsFirst:false}).order('member_name').order('run_item_id').range(offset,offset+499));
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error('확정된 이체 항목을 조회하지 못했습니다.');
        for (const row of data) {
            if (!row.run_item_id || ids.has(row.run_item_id)) throw new Error('이체 기록을 다시 조회해 주세요.');
            ids.add(row.run_item_id); rows.push(row);
        }
        if (data.length < 500) return rows;
    }
    return null;
}

function writeDividendBankPreflight(rows, batch) {
    const check = {
        unmapped: rows.filter(row => row.account_present === true && !normalizeCoopBankTransferName(row.bank_name)),
        missing: rows.filter(row => row.account_present !== true),
        retry: rows.filter(row => ['HELD', 'FAILED'].includes(row.payment_status)),
        withdrawn: rows.filter(row=>row.withdrawn_capital_unreturned===true),
        corporateMissing: rows.filter(row=>row.corporate_registration_missing===true)
    };
    const panel = document.getElementById('dividendPaymentPreflight');
    if (panel) {
        const labels = [`이체 후보 ${rows.length}명`, `계좌 미등록·미완성 ${check.missing.length}명`, `재지급 대상 ${check.retry.length}명`];
        if (rows.some(row=>row.withdrawn_capital_unreturned!=null)) labels.push(`탈퇴·미반환 ${check.withdrawn.length}명`);
        if (rows.some(row=>row.corporate_registration_missing!=null)) labels.push(`법인등록번호 미등록 ${check.corporateMissing.length}곳`);
        if (batch?.payment_approval_id && batch?.accrual_journal_trans_id) labels.push('지출결의·회계 연동 확인');
        if (check.unmapped.length) labels.push(`은행명 확인 필요 ${check.unmapped.length}명`);
        panel.textContent = labels.join(' · ');
        panel.hidden = false;
    }
    return check;
}

async function downloadDividendBankTransferXlsx() {
    const workflow = window.DividendWorkflow, context = workflow?.context('export');
    if (!workflow?.current(context) || dividendBankFileBusy) return;
    if(hasPendingDividendPaymentResult(context))return checkDividendPaymentResult();
    dividendBankFileBusy = true;
    const button = document.getElementById('dividendPaymentFileButton');
    if (button) button.disabled = true;
    let loading = false;
    try {
    if (!(await ensureAdminMemberSpreadsheetReady())) return;
    if (!workflow.current(context)) return;
    const batchId = requireDividendExportBatchId();
    if (!batchId) return;
    const fileBatch = {...getDividendExportSelectedBatch()};
    const ownerKey = JSON.stringify([context.owner, batchId]);
    const debitMemo = document.getElementById('dividendExportDebitMemo')?.value || '배당금';
    const creditMemo = document.getElementById('dividendExportCreditMemo')?.value || '배당금';
    let request = dividendBankFileRequests.get(ownerKey);
    let run = null;
    const runsResult = await readDividendPayoutWithinDeadline(_supabase.rpc('list_dividend_payment_runs', {p_batch_id:batchId}));
    if (runsResult.error) throw runsResult.error;
    if (!workflow.current(context)) return;
    run = Array.isArray(runsResult.data) ? runsResult.data.find(row=>row.status==='EXPORTED') : null;
    const existing = !!run;
    if (!run && !request) {
        const preview = await readDividendBankPreflight(batchId, () => workflow.current(context));
        if (!workflow.current(context) || !preview) return;
        const check = writeDividendBankPreflight(preview, fileBatch);
        if (check.unmapped.length) {
            const labels = [...new Set(check.unmapped.map(row => String(row.bank_name || '').trim() || '미등록'))];
            const text = `표준명에 없는 은행이 ${check.unmapped.length}명입니다.\n${labels.slice(0, 5).join(', ')}${labels.length > 5 ? ' 외' : ''}\n은행명을 확인한 뒤 파일 생성을 계속하시겠습니까?`;
            if (!await workflow.confirmOnce(text, context)) return;
        }
        request = {key: createDividendPaymentRequestKey(batchId), debitMemo, creditMemo,
            unresolvedBanks: new Set(check.unmapped.map(row => String(row.bank_name || '').trim()))};
        dividendBankFileRequests.set(ownerKey, request);
    }
    if (!workflow.current(context)||hasPendingDividendPaymentResult(context)) return;
    loading = true; showLoading(true);
        if (!run) {
            const result = await readDividendPayoutWithinDeadline(_supabase.rpc('prepare_dividend_payment_run', {
                p_batch_id: batchId,
                p_adapter_key: 'bank_bulk_transfer_sample_xlsx',
                p_debit_memo: request.debitMemo,
                p_credit_memo: request.creditMemo,
                p_request_key: request.key
            }));
            if (result.error) {
                if (/^(?:22|23|P0|PT4|42501)/.test(String(result.error.code || ''))) dividendBankFileRequests.delete(ownerKey);
                throw result.error;
            }
            run = result.data;
        }

        const runId = String(run?.payment_run_id || '');
        if (!runId) throw new Error('지급파일 생성 이력이 반환되지 않았습니다.');
        const rows = await readDividendLockedTransferRows(runId,()=>workflow.current(context));
        if (!workflow.current(context) || !rows) return;
        const countSnapshot=run.ready_count ?? run.item_count;
        if (countSnapshot!=null && rows.length!==Number(countSnapshot)) throw new Error('확정된 이체 인원과 파일 자료가 일치하지 않습니다. 지급 결과를 다시 조회해 주세요.');
        g_dividend_export_state.selectedPaymentRunId = runId;
        if (!rows.length) {
            dividendBankFileRequests.delete(ownerKey);
            await fetchDividendPaymentState();
            myAlert(`은행 이체 대상이 없습니다. 계좌 미등록 등으로 ${Number(run?.held_count || 0).toLocaleString('ko-KR')}명이 지급보류되었습니다.`, 'warning');
            return;
        }

        const unmapped = rows.filter(row => !normalizeCoopBankTransferName(row.bank_name));
        if (unmapped.some(row => !request?.unresolvedBanks.has(String(row.bank_name || '').trim()))) {
            showLoading(false); loading = false;
            const labels = [...new Set(unmapped.map(row=>String(row.bank_name||'').trim()||'미등록'))];
            if (!await workflow.confirmOnce(`표준명에 없는 은행이 ${unmapped.length}명입니다.\n${labels.slice(0,5).join(', ')}${labels.length>5?' 외':''}\n은행명을 확인한 뒤 내려받을까요?`, context)) return;
        }

        const transferSheetRows = [
            ['입금은행', '입금계좌', '이체금액(원)', '입금계좌 예금주', '내통장표시내용', '받는분통장표시내용'],
            ...rows.map((row) => [
                normalizeCoopBankTransferName(row.bank_name) || String(row.bank_name || '').trim(),
                String(row.bank_account || '').replace(/\s+/g, ''),
                Math.trunc(normalizeDividendExportNumber(row.transfer_amount)),
                String(row.bank_holder || row.member_name || '').trim(),
                String(row.debit_memo || '배당금').trim(),
                String(row.credit_memo || '배당금').trim()
            ])
        ];
        const auditSheetRows = [
            ['지급 run ID', runId],
            ['계좌 마감', formatAdminMemberKstDateTime(run?.account_change_deadline)],
            ['이체 대상', rows.length],
            ['지급 보류', Number(run?.held_count || 0)],
            ['생성 시각', formatAdminMemberKstDateTime(new Date())],
            [],
            ['조합원번호', '세전배당', '소득세', '지방소득세', '이체액', ...DIVIDEND_TAX_OUTPUT_HEADINGS.slice(0,3)],
            ...rows.map(row => [row.member_no || '', row.gross_amount == null ? '' : Number(row.gross_amount),
                row.income_tax_amount == null ? '' : Number(row.income_tax_amount),
                row.local_income_tax_amount == null ? '' : Number(row.local_income_tax_amount),
                Number(row.transfer_amount), ...dividendTaxClassCells(row).slice(0,3)])
        ];
        const bankNameSheetRows = DIVIDEND_BANK_TRANSFER_SAMPLE_BANK_NAMES.map((bankName) => [bankName]);
        const workbook = XLSX.utils.book_new();
        const transferSheet = XLSX.utils.aoa_to_sheet(transferSheetRows);
        const auditSheet = XLSX.utils.aoa_to_sheet(auditSheetRows);
        const bankNameSheet = XLSX.utils.aoa_to_sheet(bankNameSheetRows);

        applyDividendExportSheetWidths(transferSheet, [16, 22, 14, 18, 18, 22]);
        applyDividendExportSheetWidths(auditSheet, [20, 30, 14, 14, 14, 28, 20, 20]);
        applyDividendExportSheetWidths(bankNameSheet, [24]);
        XLSX.utils.book_append_sheet(workbook, transferSheet, '대량이체');
        XLSX.utils.book_append_sheet(workbook, auditSheet, '지급확정정보');
        XLSX.utils.book_append_sheet(workbook, bankNameSheet, '은행명');
        if (!workflow.current(context)||hasPendingDividendPaymentResult(context)) return;
        XLSX.writeFile(workbook, makeDividendExportFileName('은행대량이체', 'xlsx',fileBatch));
        dividendBankFileRequests.delete(ownerKey);

        document.getElementById('dividendExportLastLoaded').innerText = `${formatAdminMemberKstDateTime(new Date())} ${existing ? '확정된 은행 XLSX 다시 내려받기' : '지급계좌 잠금 및 은행 XLSX 생성 완료'}`;
        await fetchDividendExportBatches(false);
        if (workflow.current(context)) myAlert(`${existing ? '기존 확정 지급파일을 다시 내려받았습니다.' : '은행 지급파일을 확정했습니다.'}\n이체 대상 ${rows.length.toLocaleString('ko-KR')}명 · 보류 ${Number(run?.held_count || 0).toLocaleString('ko-KR')}명\n은행 이체가 끝난 뒤 지급 결과를 반영하세요.`);
    } catch (error) {
        if (workflow.current(context)) myAlert('지급파일 생성 실패: ' + getDividendExportRpcErrorMessage(error), 'error');
    } finally {
        if (loading) showLoading(false);
        dividendBankFileBusy = false;
        if (button?.isConnected) button.disabled = hasPendingDividendPaymentResult();
    }
} // End of downloadDividendBankTransferXlsx

async function cancelSelectedDividendPaymentRun() {
    const workflow = window.DividendWorkflow, context = workflow?.context('export');
    if (!workflow?.current(context))return;
    if(hasPendingDividendPaymentResult(context))return checkDividendPaymentResult();
    if (!workflow.paymentCurrent()||dividendConfirmationWriting||dividendBankFileBusy)return;
    const run = getDividendSelectedPaymentRun();
    if (!run || run.status !== 'EXPORTED') return myAlert('취소할 지급파일이 없습니다.', 'warning');

    if (!await workflow.confirmOnce('이 지급파일을 취소할까요?\n이미 은행에서 이체했다면 취소하지 말고 지급 결과를 반영해 주세요.',context,() => workflow.paymentCurrent() && getDividendSelectedPaymentRun() === run)) return;
    const outcome=await writeDividendPaymentResult(context,{kind:'cancel',run:String(run.payment_run_id)},
        ()=>getDividendSelectedPaymentRun()===run,
        ()=>_supabase.rpc('cancel_dividend_payment_run', {
            p_payment_run_id: run.payment_run_id,
            p_reason: '관리자 지급파일 재생성'
        }),data=>data.status==='CANCELED');
    if(outcome&&workflow.current(context)) {
        g_dividend_export_state.selectedPaymentRunId = '';
        void fetchDividendExportBatches(false);
        myAlert('지급파일을 취소했습니다. 계좌 마감 기준으로 다시 생성할 수 있습니다.');
    }
} // End of cancelSelectedDividendPaymentRun

async function writeDividendPaymentResult(context,facts,selectionCurrent,build,accepted) {
    const workflow=window.DividendWorkflow,store=dividendPaymentRecordStore(context);
    const visible=()=>workflow.current(context);
    const current=()=>visible()&&selectionCurrent();
    if(!store||!current()||!workflow.paymentCurrent()||dividendConfirmationWriting||dividendBankFileBusy)return null;
    dividendConfirmationWriting=true;workflow.paymentLock(true);
    let message='';
    try {
        const entry=await store.claim(facts,current);
        if(!entry){
            message='앞선 지급 결과를 확인하거나 현재 지급 상태를 다시 조회해 주세요.';
            return null;
        }
        if(!current()){store.clear(entry);return null;}
        renderDividendPaymentResult(facts.kind==='cancel'?'지급파일 취소를 처리하는 중…':'은행 지급 결과를 저장하는 중…');
        const outcome=await window.ERPWriteResult.send(build);
        if(outcome.state==='rejected'||outcome.state==='not_sent'){
            if(store.clear(entry)&&visible()){
                void fetchDividendPaymentState();
                message=outcome.error?getDividendExportRpcErrorMessage(outcome.error):'현재 화면에서 지급 처리를 시작하지 못했습니다.';
            }
            return null;
        }
        const data=outcome.data;
        if(outcome.state==='acknowledged'&&data?.ok===true&&data.payment_run_id===entry.run&&data.idempotent===false&&accepted(data)
            &&visible()&&store.clear(entry))return data;
        message='저장 응답을 확인하지 못했습니다. 다시 처리하지 말고 지급 결과를 확인해 주세요.';
        return null;
    } finally {
        dividendConfirmationWriting=false;workflow.paymentLock(false);
        if(visible())renderDividendPaymentResult(message);
        else renderDividendPaymentResult();
    }
}

async function confirmSelectedDividendPaymentRun() {
    const workflow = window.DividendWorkflow, context = workflow?.context('export');
    if (!workflow?.current(context))return;
    if(hasPendingDividendPaymentResult(context))return checkDividendPaymentResult();
    if (!workflow.paymentCurrent()||dividendConfirmationWriting||dividendBankFileBusy)return;
    const run = getDividendSelectedPaymentRun();
    if (!run || run.status !== 'EXPORTED') return myAlert('결과를 반영할 지급파일이 없습니다.', 'warning');
    const failedIds = Array.from(document.querySelectorAll('.dividend-payment-failed-check:checked'))
        .map((input) => String(input.value || '').trim())
        .filter(Boolean);
    const items = g_dividend_export_state.paymentRunItems || [];
    const eligible = items.filter(item => item.status === 'READY');
    const held = items.filter(item => item.status === 'HELD');
    const failureSet = new Set(failedIds);
    if (!eligible.length || eligible.length !== Number(run.item_count) || held.length!==Number(run.held_count)
        ||items.length!==eligible.length+held.length||items.some(item=>!paymentRecordUuid.test(item.run_item_id))
        ||new Set(items.map(item=>item.run_item_id)).size!==items.length ||
        failedIds.some(id => !eligible.some(item => String(item.run_item_id) === id))) {
        myAlert('이체 대상 목록이 지급파일과 일치하지 않습니다. 지급 현황을 다시 확인해 주세요.', 'warning');
        return;
    }
    const failedAmount = eligible.reduce((sum,item) => sum + (failureSet.has(String(item.run_item_id)) ? Number(item.transfer_amount) : 0), 0);
    const paidAmount = eligible.reduce((sum,item) => sum + (!failureSet.has(String(item.run_item_id)) ? Number(item.transfer_amount) : 0), 0);
    if (!Number.isSafeInteger(paidAmount) || !Number.isSafeInteger(failedAmount) || paidAmount < 0 || failedAmount < 0) {
        myAlert('지급 금액을 확인하지 못했습니다. 지급 현황을 다시 확인해 주세요.', 'warning'); return;
    }
    const successCount = eligible.length - failureSet.size;
    const paymentInput=document.getElementById('dividendActualPaymentDate');
    const paymentDate=successCount ? paymentInput?.value || '' : '';
    if (successCount && (!paymentInput || paymentInput.dataset.run!==String(run.payment_run_id)
        || !/^\d{4}-\d{2}-\d{2}$/.test(paymentDate) || !paymentInput.checkValidity()
        || paymentDate>getAdminMemberKstDateString()
        || paymentDate<formatAdminMemberKstDate(run.exported_at,''))) {
        paymentInput?.focus();
        return myAlert('은행 거래내역의 실제 지급일을 입력해 주세요. 지급파일 생성일 이후부터 오늘까지 선택할 수 있습니다.','warning');
    }
    const confirmText = `은행에서 실제 처리한 결과를 반영하시겠습니까?\n지급완료 ${successCount.toLocaleString('ko-KR')}명 · 실지급 합계 ${formatDividendExportMoney(paidAmount)}\n실패 ${failureSet.size.toLocaleString('ko-KR')}명 · 합계 ${formatDividendExportMoney(failedAmount)}\n${successCount ? '실제 지급일: ' + paymentDate + ' · 지급완료 금액만큼 미지급금·보통예금 분개를 기록합니다.' : '지급완료 금액이 없어 이체 분개를 만들지 않습니다.'}`;

    const failedSnapshot = () => JSON.stringify(Array.from(document.querySelectorAll('.dividend-payment-failed-check:checked')).map(input => String(input.value || '').trim()).filter(Boolean));
    const selectionCurrent=()=>getDividendSelectedPaymentRun()===run&&items===g_dividend_export_state.paymentRunItems
        &&failedSnapshot()===JSON.stringify(failedIds)&&(!successCount||paymentInput?.value===paymentDate);
    if (!await workflow.confirmOnce(confirmText,context,() => workflow.paymentCurrent()&&selectionCurrent()))return;
    let proof;
    try{
        proof=await hashDividendPaymentItems(items.map(item=>{
            const id=String(item.run_item_id),status=item.status==='HELD'?'HELD':failureSet.has(id)?'FAILED':'PAID';
            return {id,status,date:status==='PAID'?paymentDate:''};
        }));
    }catch(_){return myAlert('지급 결과 확인 정보를 만들지 못했습니다.','error');}
    const data=await writeDividendPaymentResult(context,{kind:'confirm',run:String(run.payment_run_id),date:paymentDate,
        count:eligible.length,failed:failureSet.size,held:held.length,proof},selectionCurrent,
        ()=>_supabase.rpc('confirm_dividend_payment_run', {
            p_payment_run_id: run.payment_run_id,
            p_paid_at: paymentDate ? paymentDate + 'T00:00:00+09:00' : null,
            p_failed_run_item_ids: failedIds,
            p_failure_reason: failedIds.length > 0 ? '은행 이체 결과에서 실패 확인' : null
        }),saved=>dividendTerminalStates.has(saved.status)&&Number(saved.paid_count)===successCount
            &&Number(saved.failed_count)===failureSet.size&&Number(saved.held_count)===held.length);
    if(!data||!workflow.current(context))return;
    // Only the positively acknowledged, newly committed result may use the
    // existing notification path. Recovery itself is always read-only.
    const refresh=fetchDividendExportBatches(false);
    const notificationResult=await dispatchDividendKakaoNotifications(context.batch,'dividend_paid',false);
    await refresh;
    if (!workflow.current(context)) return;
    const notificationText=formatDividendNotificationDispatchResult(notificationResult);
    myAlert(`지급 결과를 반영했습니다.\n지급완료 ${Number(data.paid_count).toLocaleString('ko-KR')}명 · 실패 ${Number(data.failed_count).toLocaleString('ko-KR')}명 · 보류 ${Number(data.held_count).toLocaleString('ko-KR')}명\n${notificationText}`,getDividendNotificationDispatchAlertType(notificationResult));
} // End of confirmSelectedDividendPaymentRun

const DIVIDEND_NOTIFICATION_CLAIM_LIMIT = 50;

function setDividendNotificationDispatchUi(isDispatching, message) {
    document.querySelectorAll('[data-dividend-notification-dispatch]').forEach(function (button) {
        button.disabled = Boolean(isDispatching);
    });
    const summaryEl = document.getElementById('dividendNotificationProgress');
    if (summaryEl) summaryEl.textContent = isDispatching ? message : '';
    const overlay = document.getElementById('loadingOverlay');
    let overlayLabel = document.getElementById('dividendNotificationOverlayProgress');
    if (overlay && isDispatching && !overlayLabel && overlay.style.display !== 'none') {
        overlayLabel = document.createElement('span');
        overlayLabel.id = 'dividendNotificationOverlayProgress';
        overlayLabel.className = 'ms-3 p-2 rounded bg-white text-dark border';
        overlayLabel.setAttribute('aria-live','polite');
        overlay.append(overlayLabel);
    }
    if (overlayLabel && isDispatching) overlayLabel.textContent = message;
    if (overlayLabel && !isDispatching) overlayLabel.remove();
} // End of setDividendNotificationDispatchUi

window.addEventListener('beforeunload',event=>{
    if (!g_dividend_export_state.notificationDispatching) return;
    event.preventDefault();
    event.returnValue = '';
});

function getDividendNotificationEventLabel(eventType) {
    return eventType === 'dividend_paid' ? '지급완료' : '확정';
} // End of getDividendNotificationEventLabel

function getDividendNotificationSkipReasonText(reason) {
    const safeReason = String(reason || '').trim();
    if (safeReason === 'dividend_kakao_disabled') return '조합의 배당 알림톡 설정이 비활성 상태입니다.';
    if (safeReason === 'dividend_kakao_not_configured') return '알림톡 템플릿 또는 발신번호 설정이 필요합니다.';
    if (safeReason === 'template_not_sendable') return '알림톡 템플릿 검수가 완료되지 않아 대기열에 보관했습니다.';
    return safeReason ? `발송 준비가 완료되지 않았습니다. (${safeReason})` : '';
} // End of getDividendNotificationSkipReasonText

function formatDividendNotificationDispatchResult(result) {
    if (!result) return '알림톡 처리 결과를 확인하지 못했습니다.';
    if (result.busy) return '다른 배당 알림을 처리 중이어서 이번 자동 처리는 시작하지 않았습니다.';
    if (!result.ok) return `알림톡 자동 처리 실패: ${result.errorMessage || '알 수 없는 오류'}`;
    if (result.skipReason) return getDividendNotificationSkipReasonText(result.skipReason);
    if (Number(result.claimed || 0) <= 0) return '발송 대기 중인 알림톡이 없습니다.';
    return `알림톡 자동 처리: ${Number(result.batchCount || 0).toLocaleString('ko-KR')}회 · 접수 ${Number(result.accepted || 0).toLocaleString('ko-KR')}건 · 실패 ${Number(result.failed || 0).toLocaleString('ko-KR')}건 · 결과확인 ${Number(result.unknown || 0).toLocaleString('ko-KR')}건 · 미발송 ${Number(result.skipped || 0).toLocaleString('ko-KR')}건`;
} // End of formatDividendNotificationDispatchResult

function getDividendNotificationDispatchAlertType(result) {
    if (!result || result.busy || !result.ok || result.skipReason) return 'warning';
    if (Number(result.failed || 0) > 0 || Number(result.unknown || 0) > 0 || Number(result.skipped || 0) > 0) return 'warning';
    return 'success';
} // End of getDividendNotificationDispatchAlertType

async function dispatchDividendKakaoNotifications(batchId, eventType, showToast = true) {
    const safeBatchId = String(batchId || '').trim();
    const safeEventType = String(eventType || '').trim();
    if (!safeBatchId || !['dividend_finalized', 'dividend_paid'].includes(safeEventType)) {
        return { ok: false, errorMessage: '배당 회차 또는 알림 종류가 올바르지 않습니다.' };
    }
    if (g_dividend_export_state.notificationDispatching) {
        if (showToast) myAlert('배당 알림을 처리 중입니다. 잠시만 기다려주세요.', 'warning');
        return { ok: false, busy: true, errorMessage: '배당 알림 처리 중' };
    }

    const eventLabel = getDividendNotificationEventLabel(safeEventType);
    const outcome = {
        ok: false,
        busy: false,
        batchCount: 0,
        claimed: 0,
        accepted: 0,
        failed: 0,
        unknown: 0,
        skipped: 0,
        skipReason: '',
        errorMessage: ''
    };
    g_dividend_export_state.notificationDispatching = true;
    let estimatedTotal = null;
    const progressText = () => {
        const count = outcome.claimed.toLocaleString('ko-KR');
        const total = estimatedTotal == null ? '전체 확인 중' : Math.max(estimatedTotal,outcome.claimed).toLocaleString('ko-KR') + '건';
        return `${eventLabel} 알림 처리 ${count}건 / ${total} · 끝날 때까지 이 화면을 닫지 마세요.`;
    };
    setDividendNotificationDispatchUi(true, progressText());
    try {
        try {
            const summary = await readDividendPayoutWithinDeadline(_supabase.rpc('get_dividend_notification_summary',{p_batch_id:safeBatchId}));
            const row = !summary.error && Array.isArray(summary.data) ? summary.data.find(value=>value.event_type===safeEventType) : null;
            if (Number.isSafeInteger(Number(row?.queued_count)) && row?.queued_count != null && Number(row.queued_count) >= 0)
                estimatedTotal = Number(row.queued_count);
        } catch (_) { /* sending uses its existing server authorization even if the read fails */ }
        let hasMore = true;
        while (hasMore) {
            setDividendNotificationDispatchUi(true, progressText());
            const { data, error } = await invokeAdminMemberEdgeFunction('send-dividend-kakao', {
                batchId: safeBatchId,
                eventType: safeEventType,
                limit: DIVIDEND_NOTIFICATION_CLAIM_LIMIT
            });
            if (error) throw new Error(await getAdminMemberEdgeErrorMessage(error));
            if (data?.ok === false) throw new Error(String(data?.detail || data?.error || '배당 알림 처리 실패'));

            const claimed = Math.max(0, normalizeDividendExportNumber(data?.claimed));
            const skipReason = typeof data?.skipped === 'string' ? String(data.skipped) : '';
            outcome.claimed += claimed;
            outcome.accepted += Math.max(0, normalizeDividendExportNumber(data?.accepted));
            outcome.failed += Math.max(0, normalizeDividendExportNumber(data?.failed));
            outcome.unknown += Math.max(0, normalizeDividendExportNumber(data?.unknown));
            outcome.skipped += typeof data?.skipped === 'number' ? Math.max(0, normalizeDividendExportNumber(data.skipped)) : 0;
            if (claimed > 0) outcome.batchCount += 1;

            if (data?.hasMore === true && estimatedTotal != null && outcome.claimed >= estimatedTotal) estimatedTotal = null;
            setDividendNotificationDispatchUi(true, progressText());

            if (skipReason) {
                outcome.skipReason = skipReason;
                break;
            }
            if (claimed <= 0) break;
            hasMore = data?.hasMore === true;
        }
        outcome.ok = true;
    } catch (error) {
        CoopSafeLog.warn("[dividend-kakao] dispatch failed:", error);
        outcome.errorMessage = String(error?.message || error || '알 수 없는 오류');
    } finally {
        g_dividend_export_state.notificationDispatching = false;
        setDividendNotificationDispatchUi(false, `${eventLabel} 알림 자동 처리가 끝났습니다.`);
        if (String(g_dividend_export_state.selectedBatchId) === safeBatchId) {
            try {
                await fetchDividendPaymentState();
            } catch (refreshError) {
                CoopSafeLog.warn("[dividend-kakao] summary refresh failed:", refreshError);
            }
        }
    }

    if (showToast) {
        myAlert(formatDividendNotificationDispatchResult(outcome), getDividendNotificationDispatchAlertType(outcome));
    }
    return outcome;
} // End of dispatchDividendKakaoNotifications

async function dispatchSelectedDividendNotifications(eventType) {
    const batchId = requireDividendExportBatchId();
    if (!batchId) return;
    await dispatchDividendKakaoNotifications(batchId, eventType, true);
} // End of dispatchSelectedDividendNotifications

function getDividendTaxIdentifierReviewText(row) {
    if (row?.recipient_identifier_status === 'BUSINESS_NUMBER_ON_FILE') return '사업자(고유)등록번호 등록';
    if (row?.member_type === '단체' || row?.member_type_snapshot === '단체' || row?.recipient_identifier_status === 'BUSINESS_NUMBER_CONFIRMATION_REQUIRED') return '사업자(고유)등록번호 확인 필요';
    if (row?.recipient_identifier_status === 'ENCRYPTED_REFERENCE_PRESENT') return '암호화참조 있음 - 원문 확인 필요';
    return '주민/사업자번호 원문 확인 필요';
} // End of getDividendTaxIdentifierReviewText

async function downloadDividendTaxLedgerXlsx() {
    const workflow = window.DividendWorkflow, context = workflow?.context('export');
    if (!workflow?.current(context)) return;
    if (!(await ensureAdminMemberSpreadsheetReady())) return;
    if (!workflow.current(context)) return;
    const loaded = await loadDividendExportRows(true,'tax-summary');
    if (!loaded) return;

    const taxRows = loaded.taxRows || [];
    const summaryRows = loaded.withholdingSummaryRows || [];

    if (!taxRows.length) {
        myAlert('세무 장부로 내보낼 배당 산출 행이 없습니다.', 'warning');
        return;
    }

    const ledgerSheetRows = [
        ['귀속연도', '실제 지급일', '지급예정일', '조합원번호', '성명', '식별번호 확인', '세전배당', '소득세', '지방소득세', '세후지급액', '출자금배당', '이용실적배당', '지급상태', '회차', ...DIVIDEND_TAX_OUTPUT_HEADINGS],
        ...taxRows.map((row) => [
            row.tax_year || '',
            formatDividendExportDateValue(row.payment_base_date, ''),
            formatDividendExportDateValue(row.payment_due_date, ''),
            row.member_no || '',
            row.member_name || '',
            getDividendTaxIdentifierReviewText(row),
            Math.trunc(normalizeDividendExportNumber(row.gross_amount)),
            Math.trunc(normalizeDividendExportNumber(row.income_tax_amount)),
            Math.trunc(normalizeDividendExportNumber(row.local_income_tax_amount)),
            Math.trunc(normalizeDividendExportNumber(row.net_amount)),
            Math.trunc(normalizeDividendExportNumber(row.capital_dividend_gross)),
            Math.trunc(normalizeDividendExportNumber(row.usage_dividend_gross)),
            row.payment_status || '',
            row.batch_title || '',
            ...dividendTaxClassCells(row)
        ])
    ];

    const summarySheetRows = [
        ['지급월', '귀속연도', '대상자수', '세전배당합계', '소득세합계', '지방소득세합계', '원천세합계', '세후지급합계', '원천세 납부기한 검토', '지급명세서 제출기한 검토', ...DIVIDEND_TAX_SUMMARY_HEADINGS],
        ...summaryRows.map((row) => [
            row.payment_month || '',
            row.tax_year || '',
            row.recipient_count || 0,
            Math.trunc(normalizeDividendExportNumber(row.gross_total)),
            Math.trunc(normalizeDividendExportNumber(row.income_tax_total)),
            Math.trunc(normalizeDividendExportNumber(row.local_income_tax_total)),
            Math.trunc(normalizeDividendExportNumber(row.tax_total)),
            Math.trunc(normalizeDividendExportNumber(row.net_total)),
            formatDividendExportDateValue(row.withholding_due_date, ''),
            formatDividendExportDateValue(row.payment_statement_due_date, ''),
            ...dividendTaxSummaryCells(row)
        ])
    ];

    const checkSheetRows = [
        ['확인항목', '내용'],
        ['파일 성격', '내부 검토 및 세무대리인 전달용 장부입니다.'],
        ['홈택스 전산매체', '고정폭 업로드 파일이 아니므로 홈택스 직접 제출 전 최신 제출요령으로 변환해야 합니다.'],
        ['식별번호', '주민등록번호/사업자등록번호 원문은 이 파일에 자동 노출하지 않습니다. 세무 처리 권한이 있는 경로에서 별도 확인해야 합니다.'],
        ['간이지급명세서', '순수 배당소득 기본 경로가 아니며, 향후 미션 보상이 사업/기타/근로소득으로 분류될 때 별도 report_kind로 사용합니다.']
    ];

    const workbook = XLSX.utils.book_new();
    const ledgerSheet = XLSX.utils.aoa_to_sheet(ledgerSheetRows);
    const summarySheet = XLSX.utils.aoa_to_sheet(summarySheetRows);
    const checkSheet = XLSX.utils.aoa_to_sheet(checkSheetRows);

    applyDividendExportSheetWidths(ledgerSheet, [12, 12, 12, 16, 14, 30, 14, 12, 14, 14, 14, 14, 12, 24, 28, 20, 20, 36]);
    applyDividendExportSheetWidths(summarySheet, [12, 12, 10, 16, 14, 16, 14, 16, 18, 22, ...DIVIDEND_TAX_SUMMARY_HEADINGS.map(() => 20)]);
    applyDividendExportSheetWidths(checkSheet, [18, 92]);

    XLSX.utils.book_append_sheet(workbook, ledgerSheet, '세무검토장부');
    XLSX.utils.book_append_sheet(workbook, summarySheet, '원천세집계');
    XLSX.utils.book_append_sheet(workbook, checkSheet, '제출전확인');
    if (workflow.current(context)) XLSX.writeFile(workbook, makeDividendExportFileName('세무검토장부', 'xlsx',loaded.batch));
} // End of downloadDividendTaxLedgerXlsx

function toDividendCsvCell(value) {
    const input = String(value ?? '');
    const raw = typeof value === 'string' && /^(?:\s*[=+\-@]|[\t\r\n])/.test(input) ? "'" + input : input;
    if (!/[",\r\n]/.test(raw)) return raw;
    return `"${raw.replace(/"/g, '""')}"`;
} // End of toDividendCsvCell

function downloadDividendCsvFile(fileName, rows) {
    const csv = rows.map((row) => row.map(toDividendCsvCell).join(',')).join('\r\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
} // End of downloadDividendCsvFile

async function downloadDividendHometaxPaymentStatementCsv() {
    const loaded = await loadDividendExportRows(true,'tax');
    if (!loaded) return;

    const taxRows = loaded.taxRows || [];
    if (!taxRows.length) {
        myAlert('지급명세서 CSV로 내보낼 배당 산출 행이 없습니다.', 'warning');
        return;
    }

    const csvRows = [
        ['귀속연도', '실제 지급일', '소득구분', '조합원번호', '성명', '식별번호확인', '세전배당', '소득세', '지방소득세', '세후지급액', '출자금배당', '이용실적배당', '비고', ...DIVIDEND_TAX_OUTPUT_HEADINGS.slice(0,3),
            '소득자구분(거주자/내국법인)', '사업자(고유)번호', '법인등록번호', '홈택스 과세구분 참고(일반/W)', '원천징수 여부'],
        ...taxRows.map((row) => [
            row.tax_year || '',
            formatDividendExportDateValue(row.payment_base_date, ''),
            '배당소득',
            row.member_no || '',
            row.member_name || '',
            getDividendTaxIdentifierReviewText(row),
            Math.trunc(normalizeDividendExportNumber(row.gross_amount)),
            Math.trunc(normalizeDividendExportNumber(row.income_tax_amount)),
            Math.trunc(normalizeDividendExportNumber(row.local_income_tax_amount)),
            Math.trunc(normalizeDividendExportNumber(row.net_amount)),
            Math.trunc(normalizeDividendExportNumber(row.capital_dividend_gross)),
            Math.trunc(normalizeDividendExportNumber(row.usage_dividend_gross)),
            '홈택스 이자ㆍ배당소득 지급명세서 입력 보조용',
            ...dividendTaxClassCells(row).slice(0,3),
            row.hometax_recipient_type || '',
            row.business_number || '',
            row.corp_number || '',
            row.hometax_tax_code_guide || '',
            row.withholding_required == null ? '확인 필요' : row.withholding_small_amount ? '소액부징수' : row.withholding_required ? '적용' : '제외'
        ])
    ];

    downloadDividendCsvFile(makeDividendExportFileName('홈택스_이자배당_지급명세서_검토용', 'csv',loaded.batch), csvRows);
} // End of downloadDividendHometaxPaymentStatementCsv

async function downloadDividendWithholdingSummaryCsv() {
    const loaded = await loadDividendExportRows(true,'summary');
    if (!loaded) return;

    const summaryRows = loaded.withholdingSummaryRows || [];
    if (!summaryRows.length) {
        myAlert('원천세 집계 CSV로 내보낼 자료가 없습니다.', 'warning');
        return;
    }

    const csvRows = [
        ['지급월', '귀속연도', '대상자수', '세전배당합계', '소득세합계', '지방소득세합계', '원천세합계', '세후지급합계', '원천세 납부기한 검토', '지급명세서 제출기한 검토', '비고', ...DIVIDEND_TAX_SUMMARY_HEADINGS],
        ...summaryRows.map((row) => [
            row.payment_month || '',
            row.tax_year || '',
            row.recipient_count || 0,
            Math.trunc(normalizeDividendExportNumber(row.gross_total)),
            Math.trunc(normalizeDividendExportNumber(row.income_tax_total)),
            Math.trunc(normalizeDividendExportNumber(row.local_income_tax_total)),
            Math.trunc(normalizeDividendExportNumber(row.tax_total)),
            Math.trunc(normalizeDividendExportNumber(row.net_total)),
            formatDividendExportDateValue(row.withholding_due_date, ''),
            formatDividendExportDateValue(row.payment_statement_due_date, ''),
            '원천세: 지급월 다음 달 10일 · 지급명세서(내국법인 포함): 지급연도 다음 해 2월 말',
            ...dividendTaxSummaryCells(row)
        ])
    ];

    downloadDividendCsvFile(makeDividendExportFileName('홈택스_원천세_집계_검토용', 'csv',loaded.batch), csvRows);
} // End of downloadDividendWithholdingSummaryCsv

async function downloadDividendTaxDateReviewCsv() {
    const workflow=window.DividendWorkflow, context=workflow?.context('export');
    const button=document.getElementById('dividendTaxReviewButton');
    if (!workflow?.current(context) || !context.batch || !button || button.disabled) return;
    const batch={...getDividendExportSelectedBatch()};
    button.disabled=true;
    try {
        const rows=[];
        let previous='';
        while (workflow.current(context)) {
            let query=_supabase.rpc('get_dividend_tax_date_review_rows',{p_batch_id:context.batch}).order('item_id').limit(300);
            if (previous) query=query.gt('item_id',previous);
            const {data,error}=await readDividendPayoutWithinDeadline(query);
            if (!workflow.current(context)) return;
            if (error || !Array.isArray(data)) throw error || new Error('검토 자료가 올바르지 않습니다.');
            if (!data.length) break;
            for (const row of data) {
                if (!row.item_id || (previous && previous>=row.item_id)) throw new Error('같은 검토 행이 다시 조회되었습니다.');
                previous=row.item_id;
                rows.push(row);
            }
        }
        if (!workflow.current(context)) return;
        if (!rows.length) return myAlert('이 회차에 지급간주 검토 대상이 없습니다.','warning');
        downloadDividendCsvFile(makeDividendExportFileName('지급간주_검토용','csv',batch),[
            ['조합원번호','성명','이체상태','지급예정일','실제 지급일','지급간주 검토일','세전배당','소득세','지방소득세'],
            ...rows.map(row=>[row.member_no||'',row.member_name||'',
                ({PAID:'지급 완료',FAILED:'지급 실패',HELD:'보류',READY:'지급 대기',FILE_EXPORTED:'이체 파일 생성',NOT_READY:'미지급'})[row.payment_status]||'미지급',
                row.scheduled_payment_date||'',row.actual_payment_date||'',row.deemed_review_date||'',
                Number(row.gross_amount),Number(row.income_tax_amount),Number(row.local_income_tax_amount)])
        ]);
    } catch(error) {
        if (workflow.current(context)) myAlert('지급간주 검토 자료를 내려받지 못했습니다. '+getDividendExportRpcErrorMessage(error),'warning');
    } finally {
        button.disabled=false;
    }
}

let g_donation_excel_data = [];
let g_donation_batch_request_key = null;

function getDonationMethodLabel(method) {
    if (method === 'transfer') return '계좌이체';
    if (method === 'cash') return '현금';
    if (method === 'card') return '카드';
    if (method === 'etc') return '기타';
    return '계좌이체';
}

function normalizeDonationMethod(value) {
    const raw = String(value ?? '').trim().toLowerCase();
    if (!raw) return 'transfer';
    if (['transfer', '계좌이체', '계좌', '이체', 'bank'].includes(raw)) return 'transfer';
    if (['cash', '현금'].includes(raw)) return 'cash';
    if (['card', '카드'].includes(raw)) return 'card';
    if (['etc', '기타'].includes(raw)) return 'etc';
    return 'transfer';
}

function normalizeDonationBatchRow(row) {
    const pick = (...keys) => {
        for (const key of keys) {
            if (!Object.prototype.hasOwnProperty.call(row, key)) continue;
            const value = row[key];
            if (value === null || value === undefined) continue;
            if (typeof value === 'string' && value.trim() === '') continue;
            return value;
        }
        return '';
    };

    const memberId = String(pick('조합원ID', 'ID', '아이디', 'member_id', 'memberId') || '').trim();
    const amountRaw = pick('금액', 'amount', 'Amount');
    const amountText = String(amountRaw ?? '').trim();
    const amount = Number(amountText.replace(/,/g, ''));
    const amountError = !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.0+)?$/.test(amountText) || !Number.isFinite(amount) || amount <= 0
        ? '금액은 1원 이상의 정수로 입력해 주세요.'
        : !Number.isSafeInteger(amount) ? '금액이 입력 가능한 범위를 넘었습니다.' : '';
    const donationDate = normalizeMemberImportDate(pick('날짜', '기부일', '입금일', 'donation_date', 'date')) || '';
    const method = normalizeDonationMethod(pick('수단', '입금방식', '방식', 'method', 'type'));
    const note = String(pick('비고', '메모', '사유', 'note', 'remark') || '').trim();

    return { memberId, amount, amountText, amountError, donationDate, method, note };
}

function openDonationModal() {
    if (!canRegisterAdminMemberDonation() || window.frameElement?.hidden) return;
    const owner=memberDetailOwner();
    if(!owner)return;
    if(donationGrantState?.busy || donationGrantState?.completed)return;
    if(!donationGrantState){
        document.getElementById('dn-date').value=getAdminMemberKstDateString();
        donationGrantState={owner,baseline:donationGrantSnapshot(),busy:false,uncertain:false,completed:false,attempt:null,confirmation:null};
    }
    if(!donationBatchState)donationBatchState={owner,revision:0,phase:'ready',file:null,rows:[],key:null,attempt:null,confirmation:null,reader:null,result:null,message:''};
    if(['reading','confirming'].includes(donationBatchState.phase))pauseDonationBatchRead();
    syncDonationGrantState();
    bootstrap.Modal.getOrCreateInstance(document.getElementById('donationModal')).show();
    if(donationBatchState.phase==='file_pending')void retryDonationBatchRead();
}

async function submitDonationGrant() {
    const state=donationGrantState,modal=document.getElementById('donationModal');
    if(!isCurrentDonationGrant(state) || state.busy || state.uncertain || state.completed || donationBatchBusy() || window.frameElement?.hidden
        || !modal?.classList.contains('show') || !document.getElementById('tab-don-single')?.classList.contains('active'))return;
    const memberId = document.getElementById('dn-member-id').value.trim();
    const memberName = document.getElementById('dn-member-name').value.trim();
    const amount = Number(ERPNumberInput.raw(document.getElementById('dn-amount').value));
    const donationDate = document.getElementById('dn-date').value;
    const method = normalizeDonationMethod(document.getElementById('dn-method').value);
    const note = document.getElementById('dn-note').value.trim();

    if (!memberId) return myAlert('대상 조합원을 선택해주세요.', 'warning');
    if (!Number.isSafeInteger(amount) || amount <= 0) return myAlert('정확한 금액을 입력해주세요.', 'warning');
    if (!donationDate) return myAlert('기부일을 선택해주세요.', 'warning');

    const snapshot=donationGrantSnapshot(),confirmation={};state.confirmation=confirmation;
    const args={p_member_text_id:memberId,p_values:{amount, date:donationDate,method,note}};
    const memberLabel = memberName ? `[${memberId}] ${memberName}` : `[${memberId}]`;
    myConfirm(`${memberLabel} 조합원에게\n자산수증이익 ${amount.toLocaleString()}원을 등록하시겠습니까?`, async () => {
        if(!isCurrentDonationGrant(state) || state.confirmation!==confirmation || state.busy || state.uncertain || state.completed || donationBatchBusy()
            || window.frameElement?.hidden || !modal.classList.contains('show') || !document.getElementById('tab-don-single').classList.contains('active'))return;
        if(snapshot!==donationGrantSnapshot())return myAlert('작성 내용이 바뀌었습니다. 다시 확인해 주세요.','warning');
        const signature=JSON.stringify(args);
        if(state.attempt?.signature!==signature)state.attempt={signature,key:crypto.randomUUID()};
        const locked=Array.from(modal.querySelectorAll('input,select,button')).map(node=>[node,node.disabled]);
        state.busy=true;syncDonationGrantState();
        locked.forEach(([node])=>{node.disabled=true;});showLoading(true);
        try{
            const {data,error}=await _supabase.rpc('admin_create_member_donation_secure',{...args,p_request_key:state.attempt.key});
            if(!isCurrentDonationGrant(state))return;
            if(error){
                state.uncertain=!/^(?:22[A-Z0-9]{3}|23[A-Z0-9]{3}|42[A-Z0-9]{3}|P000[0-9]|PT4[0-9]{2}|PGRST202)$/.test(String(error.code||''));
                myAlert(state.uncertain?'등록 결과를 확인하지 못했습니다. 목록에서 등록 여부를 확인해 주세요.':'등록하지 못했습니다. '+error.message,'warning');return;
            }
            if(data?.outcome!=='saved')throw Error('DONATION_RESULT_UNCONFIRMED');
            state.completed=true;
            donationGrantFields().forEach(node=>window.ErpWorkspaceResume?.checkpoint(node));
            modal.addEventListener('hidden.bs.modal',()=>{
                if(!isCurrentDonationGrant(state))return;
                clearDonationGrantDraft(false);
                donationGrantFields().forEach(node=>window.ErpWorkspaceResume?.checkpoint(node));
                if(!window.frameElement?.hidden)myAlert('등록했습니다.');
            },{once:true});
            bootstrap.Modal.getOrCreateInstance(modal).hide();
            void Promise.resolve(fetchGlobalDonations()).catch(()=>{
                if(!donationGrantState && state.owner===memberDetailOwner() && !window.frameElement?.hidden)myAlert('등록했습니다. 목록을 다시 불러와 주세요.','warning');
            });
        }catch(_){
            if(isCurrentDonationGrant(state)){
                if(state.completed)myAlert('등록했습니다. 목록을 다시 불러와 주세요.','warning');
                else{state.uncertain=true;myAlert('등록 결과를 확인하지 못했습니다. 목록에서 등록 여부를 확인해 주세요.','warning');}
            }
        }finally{
            state.busy=false;
            const allowed=state.owner===memberDetailOwner() && canRegisterAdminMemberDonation();
            locked.forEach(([node,disabled])=>{if(node.isConnected)node.disabled=allowed?disabled:true;});
            if(isCurrentDonationGrant(state))syncDonationGrantState();syncDonationBatchUi();showLoading(false);
        }
    });
} // End of submitDonationGrant

async function downloadDonationTemplate() {
    if (!(await ensureAdminMemberSpreadsheetReady())) return;
    const wsData = [
        ['조합원ID', '금액', '날짜', '수단', '비고'],
        ['2024-001', '100000', '2026-03-23', '계좌이체', '운영기금 후원'],
        ['2024-002', '50000', '2026-03-23', '현금', '행사 모금']
    ];
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '자산수증이익일괄등록');
    XLSX.writeFile(wb, '자산수증이익_일괄등록_양식.xlsx');
}

async function readDonationExcel(input) {
    const state=donationBatchState,file=input?.files?.[0];
    if(!file || !isCurrentDonationBatch(state,state?.revision,true))return;
    if(['confirming','preparing','saving','unknown'].includes(state.phase) || donationGrantState?.busy){restoreDonationBatchFile(state);return;}
    const revision=++state.revision;
    try{state.reader?.abort();}catch(_){}
    state.reader=null;state.confirmation=null;state.file=file;state.rows=[];state.key=null;state.attempt=null;state.result=null;state.phase='reading';state.message='';
    g_donation_excel_data=[];g_donation_batch_request_key=null;
    document.getElementById('don-excel-preview').style.display='none';
    syncDonationBatchUi();
    const current=()=>{
        if(!isCurrentDonationBatch(state,revision) || state.file!==file || !input.isConnected || input.files?.[0]!==file)return false;
        if(isCurrentDonationBatch(state,revision,true))return true;
        state.phase='file_pending';state.reader=null;state.message='파일을 다시 읽어 주세요.';syncDonationBatchUi();return false;
    };
    const failed=message=>{if(!current())return;state.phase='read_failed';state.reader=null;state.message=message;syncDonationBatchUi();};
    try{
    if(!(await ensureAdminMemberSpreadsheetReady()))return failed('파일 도구를 불러오지 못했습니다. 다시 시도해 주세요.');
    if(!current())return;
    const reader=state.reader=new FileReader();
    reader.onload=function(e){
        if(!current())return;
        try{
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: 'array' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const json = XLSX.utils.sheet_to_json(sheet, { defval: '' });

        if (json.length === 0) {
            return failed('데이터가 없는 엑셀입니다. 다른 파일을 선택해 주세요.');
        }
        if(!current())return;
        state.rows=json;state.key=createAdminBatchRequestKey('donation-import');state.phase='ready';state.reader=null;state.message='작성 중';
        g_donation_excel_data=state.rows;g_donation_batch_request_key=state.key;
        renderDonationBatchPreview();
        }catch(_){failed('엑셀 파일을 읽지 못했습니다. 다시 시도해 주세요.');}
    };
    reader.onerror=()=>failed('파일을 읽지 못했습니다. 다시 시도해 주세요.');
    reader.readAsArrayBuffer(file);
    }catch(_){failed('파일을 읽지 못했습니다. 다시 시도해 주세요.');}
}

async function retryDonationBatchRead() {
    const state=donationBatchState,input=document.getElementById('don-excel-file');
    if(!isCurrentDonationBatch(state,state?.revision,true) || !['file_pending','read_failed'].includes(state.phase) || !state.file)return;
    restoreDonationBatchFile(state);
    if(input?.files?.[0]===state.file)await readDonationExcel(input);
}

function renderDonationBatchPreview() {
    const state=donationBatchState;
    if(!isCurrentDonationBatch(state))return;
    const tbody=document.getElementById('don-excel-tbody');tbody.textContent='';
    state.rows.slice(0,5).forEach(row=>{
            const parsed = normalizeDonationBatchRow(row);
            const tr = document.createElement('tr');

            const tdId = document.createElement('td');
            const tdDate = document.createElement('td');
            const tdAmt = document.createElement('td');
            const tdMethod = document.createElement('td');
            const tdNote = document.createElement('td');

            tdId.textContent = parsed.memberId || '-';
            tdDate.textContent = parsed.donationDate || '-';
            tdAmt.textContent = parsed.amountError ? `${parsed.amountText || '빈칸'} (잘못된 금액)` : parsed.amount.toLocaleString();
            if (parsed.amountError) {tdAmt.classList.add('text-danger');tdAmt.title=parsed.amountError;}
            tdMethod.textContent = getDonationMethodLabel(parsed.method);
            tdNote.textContent = parsed.note || '-';

            tr.appendChild(tdId);
            tr.appendChild(tdDate);
            tr.appendChild(tdAmt);
            tr.appendChild(tdMethod);
            tr.appendChild(tdNote);
            tbody.appendChild(tr);
        });

    const invalidAmounts = state.rows.flatMap((row,index) => normalizeDonationBatchRow(row).amountError ? [index+2] : []);
    document.getElementById('don-excel-count').textContent=`총 ${state.rows.length}건` + (invalidAmounts.length
        ? ` · 잘못된 금액 ${invalidAmounts.length}건: 엑셀 ${invalidAmounts.slice(0,10).join(', ')}행${invalidAmounts.length>10?' 외':''}` : '');
    document.getElementById('don-excel-preview').style.display=state.rows.length?'block':'none';
    syncDonationBatchUi();
}

async function submitDonationBatch() {
    const state=donationBatchState;
    if(!isCurrentDonationBatch(state,state?.revision,true) || !['ready','unknown'].includes(state.phase) || donationGrantState?.busy)return;
    const revision=state.revision;
    if(!state.rows.length)return myAlert('데이터가 없습니다.','warning');
    let attempt=state.attempt;
    if(!attempt){
        let invalidCount = 0;
        const payload = [];
        state.rows.forEach((row, index) => {
            const parsed = normalizeDonationBatchRow(row);
            if (!parsed.memberId || !parsed.donationDate || parsed.amountError) {
                invalidCount++;
                return;
            }
            payload.push({
                row_no: index + 2,
                member_id: parsed.memberId,
                amount: parsed.amount,
                donation_date: parsed.donationDate,
                method: parsed.method,
                note: parsed.note
            });
        });

        if(!payload.length)return myAlert('등록 가능한 행이 없습니다.','warning');
        if(payload.length>500)return myAlert('한 번에 등록할 수 있는 최대 건수는 500건입니다.','warning');
        attempt={key:state.key || createAdminBatchRequestKey('donation-import'),payload,invalidCount};
    }
    const snapshot=JSON.stringify(state.rows),token={accepted:false};
    state.confirmation=token;state.phase='confirming';syncDonationBatchUi();
    myConfirm(state.attempt?'이전 등록 요청의 결과를 다시 확인할까요?':`${attempt.payload.length}건을 등록할까요?${attempt.invalidCount?` 확인이 필요한 ${attempt.invalidCount}건은 제외됩니다.`:''}`,async()=>{
        token.accepted=true;
        if(!isCurrentDonationBatch(state,revision,true) || state.confirmation!==token || state.phase!=='confirming' || donationGrantState?.busy){
            if(isCurrentDonationBatch(state,revision) && state.confirmation===token && state.phase==='confirming'){
                state.confirmation=null;state.phase=state.attempt?'unknown':'ready';syncDonationBatchUi();
            }
            return;
        }
        if(snapshot!==JSON.stringify(state.rows)){
            state.confirmation=null;state.phase=state.attempt?'unknown':'ready';syncDonationBatchUi();
            return myAlert('검토 내용이 바뀌었습니다. 다시 확인해 주세요.','warning');
        }
        state.phase='preparing';syncDonationGrantState();
        let sent=false;
        try{
            const identity=await _supabase.auth.getUser();
            if(identity.error || identity.data?.user?.id!==adminCertificateAuthId)throw Error('DONATION_AUTH_UNCONFIRMED');
            const gate=await window.ErpRuntimeGuard.enforce(_supabase,{moduleKey:'member_admin',moduleLabel:'조합원 관리',redirectUrl:'index.html'});
            if(!gate.ok || String(gate.runtime?.coop_id || '')!==String(g_adminMemberRuntime?.coop_id || '')
                || gate.runtime?.runtime_profile==='site_member' || !isCurrentDonationBatch(state,revision,true)
                || state.confirmation!==token || snapshot!==JSON.stringify(state.rows))throw Error('DONATION_ACCESS_UNCONFIRMED');
            state.attempt=attempt;state.key=attempt.key;g_donation_batch_request_key=attempt.key;
            state.phase='saving';syncDonationGrantState();sent=true;
            const {data:result,error}=await _supabase.rpc('create_donations_secure_batch',{p_request_key:attempt.key,p_rows:attempt.payload});
            if(!isCurrentDonationBatch(state,revision))return;
            const expected=new Set(attempt.payload.map(row=>row.row_no)),items=Array.isArray(result?.items)?result.items:[];
            if(error || result?.request_key!==attempt.key || result?.operation_type!=='DONATION_CREATE'
                || items.length!==expected.size || new Set(items.map(item=>item?.row_no)).size!==expected.size
                || items.some(item=>!expected.has(item?.row_no) || typeof item.ok!=='boolean')
                || result.success_count!==items.filter(item=>item.ok).length || result.failure_count!==items.filter(item=>!item.ok).length)throw Error('DONATION_RESULT_UNCONFIRMED');
            state.result={success:result.success_count,failed:result.failure_count+attempt.invalidCount};
            state.phase='complete';state.message=`등록 완료: ${state.result.success}건 · 실패·검토 필요: ${state.result.failed}건`;
            window.ErpWorkspaceResume?.checkpoint(document.getElementById('don-excel-file'));
            syncDonationGrantState();
            if(isCurrentDonationBatch(state,revision,true))myAlert(state.message);
            if(state.result.success)void Promise.resolve().then(()=>fetchGlobalDonations()).catch(()=>{
                if(!isCurrentDonationBatch(state,revision) || state.phase!=='complete')return;
                state.message='등록했습니다. 목록을 다시 불러와 주세요.';syncDonationBatchUi();
            });
        }catch(_){
            if(!isCurrentDonationBatch(state,revision))return;
            state.phase=state.result?'complete':sent || state.attempt?'unknown':'ready';
            state.message=state.phase==='complete'?'등록했습니다. 목록을 다시 불러와 주세요.':state.phase==='unknown'?'등록 결과를 확인하지 못했습니다. 결과를 다시 확인해 주세요.'
                :'로그인과 등록 권한을 확인하지 못했습니다. 다시 시도해 주세요.';
            if(isCurrentDonationBatch(state,revision,true))myAlert(state.message,'warning');
        }finally{
            if(isCurrentDonationBatch(state,revision)){state.confirmation=null;syncDonationGrantState();}
        }
    });
    document.getElementById('customConfirmModal')?.addEventListener('hidden.bs.modal',()=>{
        queueMicrotask(()=>{
            if(!token.accepted && donationBatchState===state && state.confirmation===token){
                state.confirmation=null;state.phase=state.attempt?'unknown':'ready';syncDonationBatchUi();
            }
        });
    },{once:true});
}

let g_dividend_current_balance = null;
let g_dividend_balance_read_revision = 0;

function resetDividendCurrentBalance() {
    g_dividend_balance_read_revision++;
    g_dividend_current_balance = null;
    const box = document.getElementById('dv-current-balance-box');
    const valueEl = document.getElementById('dv-current-balance');
    const metaEl = document.getElementById('dv-current-balance-meta');

    if (!box || !valueEl || !metaEl) return;

    box.style.display = 'none';
    valueEl.className = 'fw-bold text-primary';
    valueEl.innerText = '0원';
    metaEl.innerText = '';
}

async function refreshDividendCurrentBalance(memberId) {
    const box = document.getElementById('dv-current-balance-box');
    const valueEl = document.getElementById('dv-current-balance');
    const metaEl = document.getElementById('dv-current-balance-meta');

    if (!box || !valueEl || !metaEl) return;

    const owner = memberDetailOwner();
    if (!memberId || !owner) {
        resetDividendCurrentBalance();
        return;
    }

    const revision = ++g_dividend_balance_read_revision;
    g_dividend_current_balance = null;
    box.style.display = 'block';
    valueEl.className = 'fw-bold text-secondary';
    valueEl.innerText = '조회 중...';
    metaEl.innerText = '이용고배당 내역을 불러오는 중입니다.';

    const { data, error } = await runAdminMemberRead(() => _supabase.rpc('erp_get_member_usage_points', {
        p_member_text_id: memberId,
        p_summary_only: true
    })).catch(error => ({ data: null, error }));

    if (revision !== g_dividend_balance_read_revision || owner !== memberDetailOwner() || window.frameElement?.hidden
        || document.getElementById('dv-member-id')?.value !== memberId) return;

    if (error || !Number.isSafeInteger(data?.balance) || !Number.isSafeInteger(data?.count) || data.count < 0) {
        valueEl.className = 'fw-bold text-danger';
        valueEl.innerText = '조회 실패';
        metaEl.innerText = '잔액을 불러오지 못했습니다.';
        return;
    }

    const { balance, count } = data;
    g_dividend_current_balance = balance;

    valueEl.className = `fw-bold ${balance >= 0 ? 'text-primary' : 'text-danger'}`;
    valueEl.innerText = `${balance.toLocaleString()}원`;
    metaEl.innerText = count > 0 ? `총 ${count}건 기준 현재 잔액` : '아직 지급/차감 내역이 없습니다.';
}

document.getElementById('dividendModal')?.addEventListener('hide.bs.modal', resetDividendCurrentBalance);

// 기존 openDividendModal 함수 교체
function openDividendModal() {
    // 필드 초기화
    document.getElementById('dv-member-id').value = '';
    document.getElementById('dv-member-name').value = '';
    document.getElementById('dv-amount').value = '';
    document.getElementById('dv-reason').value = '';
    resetDividendCurrentBalance();

    // 엑셀 탭 초기화
    document.getElementById('div-excel-file').value = '';
    document.getElementById('div-excel-preview').style.display = 'none';
    g_dividend_batch_request_key = null;

    // 첫 번째 탭 선택
    const firstTab = new bootstrap.Tab(document.querySelector('#dividendTab button[data-bs-target="#tab-div-single"]'));
    firstTab.show();

    bootstrap.Modal.getOrCreateInstance(document.getElementById('dividendModal')).show();
}

// 4. 이용고배당 지급 실행 (RPC)
async function submitDividendGrant() {
    const textId = document.getElementById('dv-member-id').value.trim();
    const amount = Number(ERPNumberInput.raw(document.getElementById('dv-amount').value));
    const reason = document.getElementById('dv-reason').value.trim();

    if(!textId || !Number.isFinite(amount) || amount === 0 || !reason) {
        return myAlert("모든 항목을 올바르게 입력해주세요. 금액은 0이 될 수 없습니다.", "warning");
    }

    const currentBalance = Number.isFinite(g_dividend_current_balance) ? g_dividend_current_balance : null;
    const afterBalance = currentBalance === null ? null : currentBalance + amount;
    const balanceSummary = afterBalance === null
        ? ''
        : `\n현재 잔액 ${currentBalance.toLocaleString()}원 → 적용 후 ${afterBalance.toLocaleString()}원`;

    // 용어 통일: 포인트 -> 이용고배당
    myConfirm(`[${textId}] 조합원에게\n이용고배당 ${amount.toLocaleString()}원을 적용하시겠습니까?${balanceSummary}`, async () => {
        showLoading(true);

        const { error } = await _supabase.rpc('grant_dividend_manual', {
            p_member_text_id: textId,
            p_amount: Math.trunc(amount),
            p_reason: reason,
            p_admin_email: document.getElementById('adminProfile').innerText
        });

        showLoading(false);

        if(error) {
            myAlert("처리 실패: " + error.message, "error");
        } else {
            myAlert("이용고배당 적용이 완료되었습니다.");
            bootstrap.Modal.getOrCreateInstance(document.getElementById('dividendModal')).hide();
            fetchGlobalDividends(); // 목록 새로고침
        }
    });
}
    let g_excel_data = []; // 업로드한 데이터 임시 저장
    let g_dividend_batch_request_key = null;

// 엑셀 양식 다운로드
async function downloadDividendTemplate() {
    if (!(await ensureAdminMemberSpreadsheetReady())) return;
    const ws_data = [
        ["조합원ID", "금액", "사유"], // 헤더
        ["2024-001", "1000", "2025년 배당금"], // 예시
        ["2024-002", "500", "행사 참여"]
    ];
    const ws = XLSX.utils.aoa_to_sheet(ws_data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "배당일괄지급");
    XLSX.writeFile(wb, "이용고배당_일괄지급_양식.xlsx");
}

// 엑셀 파일 읽기
async function readDividendExcel(input) {
    const selectedFile = input.files?.[0];
    if (!selectedFile || !(await ensureAdminMemberSpreadsheetReady())) return;
    if (input.files?.[0] !== selectedFile || !input.isConnected) return;
    const file = input.files[0];
    if(!file) return;

    const reader = new FileReader();
    reader.onload = function(e) {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, {type: 'array'});
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const json = XLSX.utils.sheet_to_json(sheet); // 첫 줄 헤더 자동 인식

        if(json.length === 0) {
            myAlert('데이터가 없는 엑셀입니다.', 'warning');
            return;
        }

        g_excel_data = json; // 전역 변수에 저장
        g_dividend_batch_request_key = createAdminBatchRequestKey('usage-reward-import');

        // 미리보기 렌더링 (최대 5개)
        const tbody = document.getElementById('div-excel-tbody');
        tbody.innerHTML = '';

        // 헤더 매핑 유연하게 (조합원ID, ID, 아이디 / 금액, point, amount / 사유, reason)
        const previewList = json.slice(0, 5);
        previewList.forEach(row => {
            const id = row['조합원ID'] || row['ID'] || row['아이디'] || '-';
            const amt = row['금액'] || row['amount'] || 0;
            const reason = row['사유'] || row['비고'] || '-';
            const tr = document.createElement('tr');
            const tdId = document.createElement('td');
            const tdName = document.createElement('td');
            const tdAmt = document.createElement('td');
            const tdReason = document.createElement('td');
            tdId.textContent = String(id);
            tdName.textContent = '-';
            tdAmt.textContent = Number(amt).toLocaleString();
            tdReason.textContent = String(reason);
            tr.appendChild(tdId);
            tr.appendChild(tdName);
            tr.appendChild(tdAmt);
            tr.appendChild(tdReason);
            tbody.appendChild(tr);
        });

        document.getElementById('div-excel-count').innerText = `총 ${json.length}건 대기 중`;
        document.getElementById('div-excel-preview').style.display = 'block';
    };
    reader.readAsArrayBuffer(file);
}

// 엑셀 데이터 일괄 적용
async function submitDividendBatch() {
    if(g_excel_data.length === 0) return myAlert("데이터가 없습니다.", 'warning');

    myConfirm(`총 ${g_excel_data.length}건의 배당을 지급하시겠습니까?\n시간이 조금 걸릴 수 있습니다.`, async () => {
        showLoading(true);

        let invalidCount = 0;
        const adminEmail = document.getElementById('adminProfile').innerText;
        const payload = [];
        g_excel_data.forEach((row, index) => {
            const id = row['조합원ID'] || row['ID'] || row['아이디'];
            const amt = row['금액'] || row['amount'];
            const reason = row['사유'] || row['비고'] || '일괄지급';
            const amount = Number(String(amt ?? '').replace(/,/g, '').trim());

            if (id && Number.isFinite(amount) && amount !== 0) {
                payload.push({
                    row_no: index + 2,
                    member_id: String(id).trim(),
                    amount: Math.trunc(amount),
                    reason: String(reason)
                });
            } else {
                invalidCount++;
            }
        });

        if (payload.length === 0) {
            showLoading(false);
            return myAlert('지급 가능한 행이 없습니다.', 'warning');
        }
        if (payload.length > 500) {
            showLoading(false);
            return myAlert('한 번에 지급할 수 있는 최대 건수는 500건입니다.', 'warning');
        }

        const requestKey = g_dividend_batch_request_key || createAdminBatchRequestKey('usage-reward-import');
        g_dividend_batch_request_key = requestKey;
        const { data: result, error } = await _supabase.rpc('grant_usage_rewards_secure_batch', {
            p_request_key: requestKey,
            p_rows: payload,
            p_admin_email: adminEmail
        });

        showLoading(false);
        if (error) {
            CoopSafeLog.error("이용고배당 일괄 지급 실패:", error);
            myAlert(`일괄 지급 요청에 실패했습니다.<br>${escapeHtml(error.message || error)}`, 'error');
            return;
        }

        const successCnt = Number(result?.success_count || 0);
        const failCnt = invalidCount + Number(result?.failure_count || 0);
        myAlert(`완료되었습니다.<br>성공: ${successCnt}건, 실패: ${failCnt}건`);

        g_dividend_batch_request_key = null;
        bootstrap.Modal.getOrCreateInstance(document.getElementById('dividendModal')).hide();
        fetchGlobalDividends();
    });
}
let g_search_target = ''; // 검색 요청한 출처 (dividend 등)
let g_member_search_open_sequence = 0;
let g_member_search_request_sequence = 0;
let g_member_search_pending_keyword = '';

// 검색 모달 열기
function openMemberSearch(target) {
    g_search_target = target;
    const modalEl = document.getElementById('memberSearchModal');
    const modalInstance = bootstrap.Modal.getOrCreateInstance(modalEl);
    const openSequence = ++g_member_search_open_sequence;
    const seedKeyword = getMemberSearchSeed(target);
    document.getElementById('ms-keyword').value = seedKeyword;
    document.getElementById('ms-result-list').innerHTML = '<div class="text-center py-4 text-muted x-small">이름을 입력하세요.</div>';
    g_member_search_request_sequence += 1;
    g_member_search_pending_keyword = '';

    const focusAndSearch = () => {
        if (openSequence !== g_member_search_open_sequence || !modalEl.classList.contains('show')) return;
        const keywordEl = document.getElementById('ms-keyword');
        keywordEl.focus();
        if (seedKeyword) {
            keywordEl.select();
            searchMemberForModal();
        }
    };

    if (modalEl.classList.contains('show')) {
        requestAnimationFrame(focusAndSearch);
        return;
    }

    modalEl.addEventListener('shown.bs.modal', focusAndSearch, { once: true });
    modalInstance.show();
} // End of openMemberSearch

function getMemberSearchSeed(target) {
    if (target === 'donation') {
        return String(document.getElementById('dn-member-name')?.value || document.getElementById('dn-member-id')?.value || '').trim();
    }
    if (target === 'dividend') {
        return String(document.getElementById('dv-member-name')?.value || document.getElementById('dv-member-id')?.value || '').trim();
    }
    return '';
} // End of getMemberSearchSeed

function clearDonationMemberSelection() {
    const idEl = document.getElementById('dn-member-id');
    if (!idEl) return;
    idEl.value = '';
    syncDonationGrantState();
} // End of clearDonationMemberSelection

// 조합원 검색 실행 (메모리상 데이터 g_members 활용)
function searchMemberForModal() {
    const keyword = document.getElementById('ms-keyword').value.trim();
    const listEl = document.getElementById('ms-result-list');
    const modalEl = document.getElementById('memberSearchModal');

    if(!keyword) return;
    if (g_member_search_pending_keyword === keyword) return;

    const requestSequence = ++g_member_search_request_sequence;
    g_member_search_pending_keyword = keyword;

    // g_members가 비어있다면 한번 로드 시도 (또는 DB 직접 조회)
    // 여기서는 안전하게 RPC 대신 DB 직접 조회 (이름만)
    // 100명 이하라면 g_members 써도 되지만, 안전하게 DB 검색

    listEl.innerHTML = '<div class="text-center py-3"><div class="spinner-border spinner-border-sm"></div></div>';

    scopeAdminTenant(_supabase
        .from('coop_members')
        .select('id, name, member_id, phone, status'))
        .ilike('name', `%${keyword}%`)
        .limit(10)
        .then(({ data, error }) => {
            if (
                requestSequence !== g_member_search_request_sequence ||
                !modalEl.classList.contains('show') ||
                document.getElementById('ms-keyword').value.trim() !== keyword
            ) return;
            g_member_search_pending_keyword = '';

            if(error || !data || data.length === 0) {
                listEl.innerHTML = '<div class="text-center py-3 text-muted x-small">검색 결과가 없습니다.</div>';
                return;
            }

            listEl.innerHTML = '';
            data.forEach(m => {
                const phoneEnd = m.phone ? m.phone.slice(-4) : '????';
                const safeMemberIdArg = escapeJsString(m.member_id || '');
                const safeMemberNameArg = escapeJsString(m.name || '');
                const safeMemberNameText = escapeHtml(m.name || '');
                const safeStatusText = escapeHtml(m.status || '');
                const safeMemberIdText = escapeHtml(m.member_id || '');
                listEl.innerHTML += `
                    <button class="list-group-item list-group-item-action py-2" onclick="selectMemberForModal('${safeMemberIdArg}', '${safeMemberNameArg}')">
                        <div class="d-flex justify-content-between align-items-center">
                            <span class="fw-bold small">${safeMemberNameText}</span>
                            <span class="badge bg-light text-dark border">${safeStatusText}</span>
                        </div>
                        <div class="d-flex justify-content-between x-small text-muted mt-1">
                            <span>ID: ${safeMemberIdText}</span>
                            <span>☎ ${phoneEnd}</span>
                        </div>
                    </button>
                `;
            });
        });
}

// 조합원 선택 시 처리
function selectMemberForModal(id, name) {
    const searchTarget = g_search_target;
    if(g_search_target === 'dividend') {
        document.getElementById('dv-member-id').value = id;
        document.getElementById('dv-member-name').value = name;
        refreshDividendCurrentBalance(id);
    } else if (g_search_target === 'donation') {
        if(!isCurrentDonationGrant() || donationGrantState.busy || donationGrantState.uncertain || donationGrantState.completed
            || window.frameElement?.hidden || !document.getElementById('donationModal')?.classList.contains('show'))return;
        document.getElementById('dn-member-id').value = id;
        document.getElementById('dn-member-name').value = name;
        syncDonationGrantState();
    }
    // 다른 곳에서 쓸 경우 else if 추가

    g_member_search_request_sequence += 1;
    g_member_search_pending_keyword = '';
    const modalEl = document.getElementById('memberSearchModal');
    const returnFocusEl = searchTarget === 'donation'
        ? document.getElementById('dn-member-name')
        : document.getElementById('dv-member-name');
    modalEl.addEventListener('hidden.bs.modal', () => {
        if (returnFocusEl && returnFocusEl.closest('.modal')?.classList.contains('show')) {
            returnFocusEl.focus({ preventScroll: true });
        }
    }, { once: true });
    bootstrap.Modal.getOrCreateInstance(modalEl).hide();
}

    // ================================================================
// [신규 기능] 업무 신청 관리 (Applications)
// ================================================================

let g_apps = []; // 데이터 저장용
let g_withdrawal_workflows = new Map();
let g_withdrawal_general_assembly_minutes = [];
let g_app_filter = 'pending'; // 현재 탭 상태
let g_app_type_filter = 'extra'; // 추가출자 / 감자·탈퇴 / 전체
let g_app_view = 'applications';
let g_application_member_request_sequence = 0;
let g_application_rejection_context = null;
let g_application_rejection_in_flight = false;
let applicationApprovalBusy = null, applicationApprovalFeedback = null;

function applicationApprovalRecovery(owner) {
    return window.ERPRecoverableWrite.create({
        key:'erp-application-approval-v1:'+owner,
        valid:entry=>/^[1-9][0-9]*$/.test(entry.application || '') &&
            ['approve','reject','reject_reason','withdraw_effect','withdraw_decision'].includes(entry.decision),
        verify:(entry,data)=>data?.verified===true && String(data.application_id)===entry.application && data.decision===entry.decision
            && data.request_id===entry.request
    });
}

function renderApplicationApprovalResult(owner=proxyWithdrawalOwner()) {
    const panel=document.getElementById('applicationApprovalResult');
    if (!panel) return;
    const receipt=owner ? applicationApprovalRecovery(owner).read() : null;
    const busy=!!owner && applicationApprovalBusy?.owner===owner;
    const message=!!owner && applicationApprovalFeedback?.owner===owner ? applicationApprovalFeedback.message : '';
    const pending=!!receipt?.entry;
    panel.hidden=!(busy || pending || receipt?.blocked || message);
    document.getElementById('applicationApprovalStatus').textContent=busy?'신청 처리 결과를 확인하고 있습니다…'
        :message || (pending?'이전 신청의 처리 결과를 먼저 확인해 주세요.':receipt?.blocked?'처리 결과를 안전하게 확인할 수 없습니다.':'');
    document.getElementById('applicationApprovalCheck').hidden=!(pending && !busy);
    document.querySelectorAll('#appListBody [data-app-decision]').forEach(button=>{button.disabled=busy||pending||!!receipt?.blocked;});
}

async function runApplicationApproval(owner, facts, payload={}) {
    if (!owner || owner!==proxyWithdrawalOwner() || applicationApprovalBusy?.owner===owner) return;
    const call={owner};
    applicationApprovalBusy=call;
    applicationApprovalFeedback=null;
    const current=()=>owner===proxyWithdrawalOwner();
    const recovery=applicationApprovalRecovery(owner);
    const rpc=(operation,entry)=>_supabase.rpc('erp_member_application_write',{
        p_operation:operation,p_coop:JSON.parse(owner)[1],p_application:entry.application,
        p_decision:entry.decision,p_request:entry.request,p_payload:operation==='commit'?payload:{}
    });
    const confirm=()=>recovery.confirm(current,entry=>rpc('result',entry));
    renderApplicationApprovalResult(owner);
    try {
        let result;
        if (!facts || recovery.read().entry) result=await confirm();
        else {
            result=await recovery.start(facts,current,entry=>rpc('commit',entry));
            if (['processing','unknown','blocked'].includes(result.state) && current() && recovery.read().entry) {
                const error=result.error;
                result=await confirm();
                if (error && result.state==='not_received') result.error=error;
            }
        }
        if (!current()) return;
        const data=result.data;
        let message;
        if (result.state==='saved') {
            message=String(data.message || '처리되었습니다.');
            applicationApprovalFeedback={owner,message};
            void refreshApplicationsAfterConfirmedChange(owner);
            void loadDashboard();
            if (!isAdminMemberSiteProfile() && data.decision==='approve' && data.application_type==='extra' && data.ref_member_id) {
                Promise.resolve(sendApprovedExtraCapitalNotification(data.ref_member_id)).then(notice=>{
                    if (current() && notice?.message && applicationApprovalFeedback?.owner===owner
                        && applicationApprovalFeedback.message===message) {
                        applicationApprovalFeedback={owner,message:`${message} ${notice.message}`};
                        renderApplicationApprovalResult(owner);
                    }
                }).catch(()=>{});
            }
        } else if (result.state==='not_received') {
            const stale=String(result.error?.message||'').includes('MEMBER_APPLICATION_CONFIRMATION_STALE');
            const pendingStatus=result.entry?.decision==='withdraw_decision'?'refund_calculation_pending':'pending';
            message=stale?'신청 내용이 바뀌었습니다. 최신 금액을 다시 확인해 주세요.'
                :data.application_status && data.application_status!==pendingStatus
                ? '이 신청은 이미 처리되었습니다. 새 목록을 확인해 주세요.'
                : result.error ? (result.error.hint || result.error.message || '처리를 완료하지 못했습니다.')
                : '처리 요청이 접수되지 않았습니다. 신청 내용을 확인한 뒤 다시 처리해 주세요.';
            if (stale || data.application_status!==pendingStatus) void refreshApplicationsAfterConfirmedChange(owner);
        } else if (result.state==='processing') message='서버에서 처리 중입니다. 요청을 다시 보내지 말고 처리 결과를 확인해 주세요.';
        else if (result.state==='none' || result.state==='not_sent') message='요청을 보내지 않았습니다. 신청 내용을 다시 확인해 주세요.';
        else message='처리 결과를 확인하지 못했습니다. 요청을 다시 보내지 말고 처리 결과를 확인해 주세요.';
        applicationApprovalFeedback={owner,message};
        return {...result,message};
    } finally {
        if (applicationApprovalBusy===call) applicationApprovalBusy=null;
        if (current()) renderApplicationApprovalResult(owner);
    }
}

document.getElementById('applicationApprovalCheck')?.addEventListener('click',()=>void runApplicationApproval(proxyWithdrawalOwner()));
window.addEventListener('storage',event=>{
    const owner=proxyWithdrawalOwner();
    if (owner && (!event.key || event.key==='erp-application-approval-v1:'+owner)) renderApplicationApprovalResult(owner);
});

async function listProxyMemberExitWorkflows(signal) {
    const request = name => window.ERPReadDeadline.query(_supabase.rpc(name),signal);
    const result = await request('admin_list_proxy_member_exit_workflows');
    if (result.error?.code === 'PGRST202' && !signal?.aborted) return request('admin_list_member_exit_workflows');
    return result;
}

const activeWithdrawalStages = new Set(['refund_calculation_pending','deemed_dividend_review_pending','refund_payment_pending']);

async function readPendingApplicationPages(signal) {
    const rows = [], pageSize = 250;
    let cursor = null;
    for (;;) {
        signal.throwIfAborted();
        let read = scopeAdminTenant(_supabase.from('coop_applications').select('*')).eq('status','pending')
            .order('id',{ascending:false}).limit(pageSize);
        if (cursor !== null) read = read.lt('id',cursor);
        const {data,error} = await window.ERPReadDeadline.query(read,signal);
        if (error || !Array.isArray(data)) throw error || new Error('INVALID_APPLICATION_LIST');
        rows.push(...data);
        if (data.length < pageSize) return rows;
        const next = data[data.length-1].id;
        if (next == null || next === cursor) throw new Error('INVALID_APPLICATION_CURSOR');
        cursor = next;
    }
}

async function readApplicationWithdrawals(signal) {
    const {data,error} = await listProxyMemberExitWorkflows(signal);
    if (error || !Array.isArray(data)) throw error || new Error('INVALID_WITHDRAWAL_LIST');
    const ids = data.filter(row => row.application_id != null && activeWithdrawalStages.has(row.workflow_status))
        .map(row => row.application_id);
    const rows = [];
    for (let i=0; i<ids.length; i+=200) {
        signal.throwIfAborted();
        const response = await window.ERPReadDeadline.query(scopeAdminTenant(_supabase.from('coop_applications').select('*'))
            .eq('type','withdraw').eq('status','approved').in('id',ids.slice(i,i+200)),signal);
        if (response.error || !Array.isArray(response.data)) throw response.error || new Error('INVALID_WITHDRAWAL_LIST');
        rows.push(...response.data);
    }
    return {rows,workflows:new Map(data.map(row=>[String(row.application_id),row]))};
}

function rebuildApplicationList(request) {
    const merged = new Map();
    // The current pending source wins over the independently retrieved history.
    for (const group of [request.history,request.exits,request.rows]) {
        for (const row of group || []) merged.set(String(row.id),row);
    }
    g_apps = [...merged.values()].sort((a,b)=>(Date.parse(b.created_at)||0)-(Date.parse(a.created_at)||0) || Number(b.id)-Number(a.id));
    g_withdrawal_workflows = request.workflows || new Map();
    renderAppList();
    updateAppBadges(request.rows.length);
}

function readApplicationListHistory(request) {
    if (!isCurrentApplicationListRead(request) || request.historyState !== 'idle') return Promise.resolve();
    request.historyState = 'loading';
    if (request.phase==='ready') renderAppList();
    return window.ERPReadDeadline.run(async signal => {
        const {data,error} = await window.ERPReadDeadline.query(scopeAdminTenant(_supabase.from('coop_applications').select('*'))
            .neq('status','pending').order('created_at',{ascending:false}).order('id',{ascending:false}).limit(100),signal);
        if (error || !Array.isArray(data)) throw error || new Error('INVALID_APPLICATION_HISTORY');
        return data;
    },{signal:request.controller.signal}).then(rows=>{
        if (!isCurrentApplicationListRead(request)) return;
        request.history = rows;
        request.historyState = 'ready';
        if (request.phase==='ready') rebuildApplicationList(request);
    },()=>{
        if (!isCurrentApplicationListRead(request)) return;
        request.historyState = 'error';
        if (request.phase==='ready') renderAppList();
    });
}

function fetchApplications({retry=false}={}) {
    const owner = memberDetailOwner();
    const pane = document.getElementById('tab-applications');
    const tbody = document.getElementById('appListBody');
    if (!tbody || !owner || !canAccessAdminMemberTab('applications') || window.frameElement?.hidden
        || !(pane?.classList.contains('active') || pane?.style.display === 'block')) return Promise.resolve();
    if (!retry && applicationListRequest?.pending && isCurrentApplicationListRead(applicationListRequest)) return applicationListRequest.promise;
    applicationListRequest?.controller.abort();
    const request = {owner,revision:++applicationListRevision,controller:new AbortController(),phase:'loading',
        rows:[],historyState:'idle',exitState:'loading',pending:true,promise:null};
    applicationListRequest = request;
    clearMemberPendingSummary();
    g_apps = [];
    g_withdrawal_workflows = new Map();
    renderApplicationApprovalResult(owner);
    renderAppList();
    updateAppTypeCounts(false);
    void Promise.resolve(fetchMemberReturnSummary()).catch(error => {
        if (isCurrentApplicationListRead(request)) CoopSafeLog.error('[erp/admin_member] application summary failed', error);
    });
    const options = {signal:request.controller.signal};
    const pending = window.ERPReadDeadline.run(readPendingApplicationPages,options).then(rows=>{
        if (!isCurrentApplicationListRead(request)) return;
        request.rows = rows;
        request.phase = 'ready';
        rebuildApplicationList(request);
    },error=>{
        if (!isCurrentApplicationListRead(request)) return;
        request.phase = error?.code === 'ERP_READ_TIMEOUT' ? 'timeout' : 'error';
        renderAppList();
    });
    const exits = window.ERPReadDeadline.run(readApplicationWithdrawals,options).then(result=>{
        if (!isCurrentApplicationListRead(request)) return;
        request.exits = result.rows;
        request.workflows = result.workflows;
        request.exitState = 'ready';
    },()=>{
        if (isCurrentApplicationListRead(request)) request.exitState = 'error';
    }).then(()=>{
        if (isCurrentApplicationListRead(request) && request.phase==='ready') rebuildApplicationList(request);
    });
    request.promise = Promise.all([pending,exits,g_app_filter==='all'?readApplicationListHistory(request):null])
        .finally(()=>{request.pending=false;});
    return request.promise;
}

function isApplicationWorkPending(app) {
    if (!app || typeof app !== 'object') return false;
    if (app.status === 'pending') return true;
    if (app.type !== 'withdraw') return false;
    const workflow = g_withdrawal_workflows.get(String(app.id || '')) || null;
    return activeWithdrawalStages.has(workflow?.workflow_status);
}

// 2. 화면 렌더링 (필터 적용)
function renderAppList() {
    renderWithdrawalPaymentResult();
    const tbody = document.getElementById('appListBody');
    if (!tbody) return;
    const read = applicationListRequest;
    if (!isCurrentApplicationListRead(read)) return;
    const supplement = document.getElementById('applicationSupplementStatus');
    const waitingExit = g_app_type_filter !== 'extra' && read.exitState === 'loading';
    const failedExit = g_app_type_filter !== 'extra' && read.exitState === 'error';
    const waitingHistory = g_app_filter === 'all' && ['idle','loading'].includes(read.historyState);
    const failedHistory = g_app_filter === 'all' && read.historyState === 'error';
    if (supplement) {
        const parts = [waitingExit?'탈퇴 후속 처리를 조회하는 중입니다…':failedExit?'탈퇴 후속 처리를 불러오지 못했습니다.':'',
            waitingHistory?'최근 처리 이력을 조회하는 중입니다…':failedHistory?'최근 처리 이력을 불러오지 못했습니다.':''].filter(Boolean);
        supplement.hidden = read.phase!=='ready' || !parts.length;
        supplement.querySelector('[role="status"]').textContent = parts.join(' ');
        supplement.querySelector('button').hidden = !(failedExit || failedHistory);
    }
    if (read.phase !== 'ready') {
        const loading = read.phase === 'loading';
        // The local filters may change while loading or failed, but never redraw the prior rows.
        if (tbody.dataset.applicationPhase !== read.phase) {
            const message = loading ? '신청 내역을 불러오는 중입니다…' : read.phase === 'timeout'
                ? '신청 내역 조회가 지연되고 있습니다.' : '신청 내역을 불러오지 못했습니다.';
            tbody.innerHTML = `<tr><td colspan="7" class="py-4 ${loading?'text-muted':'text-danger'}"><span role="status">${message}</span>${loading?'':' <button type="button" class="btn btn-sm btn-outline-primary ms-2" onclick="void fetchApplications({retry:true})">다시 조회</button>'}</td></tr>`;
        }
        tbody.dataset.applicationPhase = read.phase;
        tbody.setAttribute('aria-busy',String(loading));
        return;
    }
    tbody.dataset.applicationPhase = 'ready';
    tbody.setAttribute('aria-busy','false');
    tbody.replaceChildren();

    // 탭 필터링
    const list = g_apps.filter(item => {
        const matchesType = g_app_type_filter === 'extra'
            ? item.type === 'extra'
            : g_app_type_filter === 'governance'
            ? ['reduction', 'withdraw', 'rejoin'].includes(item.type)
            : true;
        const matchesStatus = g_app_filter === 'pending' ? isApplicationWorkPending(item) : true;
        return matchesType && matchesStatus;
    });

    if (list.length === 0) {
        if (!(waitingExit || failedExit || waitingHistory || failedHistory))
            tbody.innerHTML = '<tr><td colspan="7" class="text-muted py-5">해당하는 신청 내역이 없습니다.</td></tr>';
        return;
    }

    const typeMap = { 'extra': '추가출자', 'reduction': '감자', 'withdraw': '탈퇴', 'rejoin': '재가입', 'connect': '계정연결' };

    tbody.innerHTML = list.map(app => {
        const withdrawal = g_withdrawal_workflows.get(String(app.id || '')) || null;
        const receivedOn = formatAdminMemberKstDate(app.created_at);
        const requestedOn = app.type === 'withdraw' ? withdrawal?.withdrawal_requested_on : null;
        const dateCell = requestedOn && requestedOn !== receivedOn
            ? `<span class="text-nowrap">요청일 ${escapeHtml(requestedOn)}</span><small class="d-block text-muted text-nowrap">접수일 ${escapeHtml(receivedOn)}</small>`
            : escapeHtml(receivedOn);
        const withdrawalAmount = Number(withdrawal?.estimated_refund_amount ?? withdrawal?.decision_amount ?? withdrawal?.capital_balance_at_exit ?? 0);
        const amountStr = app.type === 'withdraw'
            ? withdrawal ? `${Math.max(Number.isFinite(withdrawalAmount) ? withdrawalAmount : 0, 0).toLocaleString('ko-KR')}원` : '—'
            : app.amount
            ? Number(app.amount).toLocaleString('ko-KR') + '원'
            : '-';
        const safeName = escapeHtml(app.name || '');
        const safeMemberId = escapeHtml(app.member_id || '');
        const safeReason = app.reason ? escapeHtml(app.reason) : '-';
        const safeRejectionReason = app.rejection_reason ? escapeHtml(app.rejection_reason) : '';
        const safeAppIdArg = escapeJsString(String(app.id || ''));
        const applicantCell = app.type === 'extra'
            ? `
                <button type="button"
                        class="btn btn-link text-dark text-decoration-none text-start p-0"
                        onclick="openApplicationMemberModal('${safeAppIdArg}')"
                        aria-haspopup="dialog"
                        aria-label="${safeName} 신청자 기본 정보 확인">
                    <span class="d-block fw-bold">${safeName}</span>
                    <span class="d-block small text-muted">${safeMemberId}</span>
                    <span class="d-inline-flex align-items-center gap-1 small text-primary mt-1">
                        <i class="bi bi-person-vcard" aria-hidden="true"></i> 정보 확인
                    </span>
                </button>
            `
            : `
                <div class="fw-bold">${safeName}</div>
                <small class="text-muted">${safeMemberId}</small>
            `;

        // 상태 뱃지
        let statusBadge = `<span class="badge bg-secondary">${escapeHtml(app.status || '')}</span>`;
        let actionBtns = '-';

        if (app.type === 'withdraw' && app.status === 'pending') {
            const accountReady = Boolean(withdrawal?.refund_account_ready);
            const accountLabel=withdrawal?(accountReady?'등록됨':'미등록'):(read.exitState==='loading'?'조회 중':'확인 필요');
            statusBadge = `<span class="badge bg-warning text-dark">탈퇴 신청 대기</span><span class="d-block small mt-1 ${accountReady ? 'text-success' : 'text-muted'}">환급계좌 ${accountLabel}</span>`;
            actionBtns = `
                <button class="btn btn-sm btn-warning fw-bold py-0" ${accountReady ? `onclick="openWithdrawalWorkflowModal('effect', ${app.id})"` : 'disabled'}>
                    <i class="bi bi-box-arrow-right"></i> 탈퇴 효력 처리
                </button>
                <button class="btn btn-sm btn-outline-danger py-0 ms-1" onclick="openApplicationRejectionModal(${app.id}, 'withdraw')">승인하지 않음</button>
            `;
        } else if (app.type === 'withdraw' && app.status === 'approved' && withdrawal) {
            const stage = String(withdrawal.workflow_status || '');
            const decisionMinutesLabel = [withdrawal.decision_minutes_doc_no, withdrawal.decision_minutes_title]
                .map((value) => String(value || '').trim())
                .filter(Boolean)
                .join(' · ');
            const stageLabel = stage === 'refund_calculation_pending'
                ? '탈퇴 완료 · 총회 의결 대기'
                : stage === 'deemed_dividend_review_pending'
                ? '총회 의결 완료 · 의제배당 세무 검토 대기'
                : stage === 'refund_payment_pending'
                ? '총회 의결 완료 · 지급 대기'
                : stage === 'refunded'
                ? (withdrawal.settlement_without_payment ? '반환 없음 · 지분 정산 완료' : '반환 지급 완료')
                : '처리 상태 확인 필요';
            statusBadge = `<span class="badge ${stage === 'refunded' ? 'bg-success' : 'bg-info text-dark'}">${escapeHtml(stageLabel)}</span><span class="d-block small text-muted mt-1">탈퇴 효력일 ${escapeHtml(formatAdminMemberKstDate(withdrawal.effective_date))}</span>${decisionMinutesLabel ? `<span class="d-block small text-primary mt-1"><i class="bi bi-journal-check"></i> ${escapeHtml(decisionMinutesLabel)}</span>` : ''}`;
            if (stage === 'refund_calculation_pending') {
                actionBtns = `<button class="btn btn-sm btn-info fw-bold py-0" onclick="openWithdrawalWorkflowModal('decision', ${app.id})"><i class="bi bi-people"></i> 총회 의결 기록</button>`;
            } else if (stage === 'deemed_dividend_review_pending') {
                actionBtns = usesAdminMemberFullPayoutWorkflow()
                    ? `<button class="btn btn-sm btn-outline-primary fw-bold py-0" onclick="document.getElementById('funds-dividend-exports-tab')?.click()"><i class="bi bi-receipt"></i> 배당 세무 검토로 이동</button>`
                    : `<button class="btn btn-sm btn-outline-primary fw-bold py-0" onclick="openWithdrawalDeemedDividendTaxFromApplication('${escapeJsString(withdrawal.withdrawal_id)}')"><i class="bi bi-receipt"></i> 원천세 검토</button>`;
            } else if (stage === 'refund_payment_pending') {
                const paymentLabel = usesAdminMemberFullPayoutWorkflow() ? '환급 지급 완료' : '수동 송금 확인';
                actionBtns = `<button class="btn btn-sm btn-danger fw-bold py-0" onclick="openWithdrawalWorkflowModal('payment', ${app.id})"><i class="bi bi-bank"></i> ${paymentLabel}</button>`;
            } else if (stage === 'refunded' && !withdrawal.settlement_without_payment
                && usesAdminMemberFullPayoutWorkflow() && permissionSet.has('accounting.edit')) {
                actionBtns = `<button class="btn btn-sm btn-outline-primary fw-bold py-0" onclick="openWithdrawalWorkflowModal('payment_correction', ${app.id})">지급일 정정</button>`;
            }
        } else if (app.status === 'pending') {
            statusBadge = `<span class="badge bg-warning text-dark">대기중</span>`;
            const safeAppType = escapeJsString(app.type || '');
            const approveButtonClass = app.type === 'extra' ? 'btn-primary' : app.type === 'reduction' ? 'btn-warning' : 'btn-primary';
            const approveButtonLabel = app.type === 'extra'
                ? '<i class="bi bi-cash-coin"></i> 입금 확인·승인'
                : app.type === 'reduction'
                ? '<i class="bi bi-calendar-check"></i> 총회 승인 후 처리'
                : app.type === 'rejoin'
                ? '<i class="bi bi-arrow-repeat"></i> 재가입 승인'
                : '<i class="bi bi-check-lg"></i> 승인/확인';
            actionBtns = app.type === 'connect' ? `
                <button class="btn btn-sm ${approveButtonClass} fw-bold py-0" data-app-decision onclick="processApp(${app.id}, 'approve', '${safeAppType}', ${app.amount})">${approveButtonLabel}</button>
                <button class="btn btn-sm btn-outline-danger py-0 ms-1" data-app-decision onclick="processApp(${app.id}, 'reject')">거절</button>
            ` : `
                <button class="btn btn-sm ${approveButtonClass} fw-bold py-0" data-app-decision onclick="processApp(${app.id}, 'approve', '${safeAppType}', ${app.amount})">${approveButtonLabel}</button>
                <button class="btn btn-sm btn-outline-danger py-0 ms-1" onclick="openApplicationRejectionModal(${app.id}, '${safeAppType}')">승인하지 않음</button>
            `;
        } else if (app.status === 'approved') {
            statusBadge = `<span class="badge bg-success">처리완료</span>`;
        } else if (app.status === 'rejected') {
            statusBadge = app.type === 'connect'
                ? `<span class="badge bg-danger">거절됨</span>`
                : `<span class="badge bg-danger">신청 미승인</span><span class="d-block small text-danger mt-1">미승인 사유: ${safeRejectionReason || '기존 처리 건으로 사유 기록 없음'}</span>`;
        } else if (app.status === 'cancelled') {
            statusBadge = `<span class="badge bg-secondary">신청취소</span>`;
        }
        if (app.type === 'withdraw' && app.status === 'pending'
            && withdrawal?.proxy_date_editable === true && Number.isInteger(withdrawal.proxy_revision)) {
            const key = escapeHtml(String(app.id));
            actionBtns += `<div class="mt-1 d-flex flex-wrap gap-1"><button type="button" class="btn btn-sm btn-outline-secondary py-0 text-nowrap" data-proxy-withdrawal-date="${key}" aria-haspopup="dialog">요청일 수정</button>
                <button type="button" class="btn btn-sm btn-outline-danger py-0" data-proxy-withdrawal-delete="${key}" aria-haspopup="dialog">삭제</button></div>`;
        }

        return `
            <tr>
                <td>${dateCell}</td>
                <td><span class="badge bg-light text-dark border">${typeMap[app.type] || app.type}</span></td>
                <td class="text-start ps-4">
                    ${applicantCell}
                </td>
                <td class="text-end fw-bold pe-3">${amountStr}</td>
                <td class="text-start text-truncate" style="max-width: 200px;">${safeReason}</td>
                <td>${statusBadge}</td>
                <td>${actionBtns}</td>
            </tr>
        `;
    }).join('');
    renderApplicationApprovalResult(read.owner);
}

const proxyWithdrawalEditModal = document.getElementById('proxyWithdrawalEditModal');
let proxyWithdrawalEdit = null;

function proxyWithdrawalOwner() {
    const pane = document.getElementById('tab-applications');
    return !window.frameElement?.hidden && canAccessAdminMemberTab('applications')
        && (pane?.classList.contains('active') || pane?.style.display === 'block') ? memberDetailOwner() : null;
}

function openProxyWithdrawalEdit(button) {
    const deleting = button.hasAttribute('data-proxy-withdrawal-delete');
    const id = deleting ? button.dataset.proxyWithdrawalDelete : button.dataset.proxyWithdrawalDate;
    const app = g_apps.find(row => String(row.id) === id && row.type === 'withdraw');
    const workflow = g_withdrawal_workflows.get(id);
    const owner = proxyWithdrawalOwner();
    const receivedOn = formatAdminMemberKstDate(app?.created_at, '');
    const coop = g_adminMemberRuntime?.coop_id;
    if (!owner || !coop || !app || !receivedOn || proxyWithdrawalEdit
        || app.status !== 'pending' || workflow?.proxy_date_editable !== true || !Number.isInteger(workflow.proxy_revision)) return;
    const form = document.getElementById('proxyWithdrawalEditForm');
    form.reset();
    document.getElementById('proxyWithdrawalEditTitle').textContent = deleting ? '대리 접수 삭제' : '탈퇴 요청일 수정';
    document.getElementById('proxyWithdrawalDateSection').hidden = deleting;
    document.getElementById('proxyWithdrawalDeleteHelp').hidden = !deleting;
    document.getElementById('proxyWithdrawalReasonLabel').textContent = deleting ? '삭제 사유' : '수정 사유';
    const submit = document.getElementById('proxyWithdrawalEditSubmit');
    submit.textContent = deleting ? '삭제' : '저장';
    submit.classList.toggle('btn-danger', deleting);
    submit.classList.toggle('btn-primary', !deleting);
    document.getElementById('proxyWithdrawalEditMember').textContent = app.name || '';
    document.getElementById('proxyWithdrawalReceipt').textContent = `접수일 ${receivedOn}`;
    const input = document.getElementById('proxyWithdrawalDate');
    input.required = !deleting;
    input.value = workflow.withdrawal_requested_on || receivedOn;
    input.max = receivedOn;
    document.getElementById('proxyWithdrawalEditFeedback').textContent = '';
    proxyWithdrawalEdit = { id, owner, coop, revision: workflow.proxy_revision, button, deleting, busy: false };
    applyAdminMemberModalLayer(proxyWithdrawalEditModal);
    bootstrap.Modal.getOrCreateInstance(proxyWithdrawalEditModal).show();
}

document.getElementById('appListBody')?.addEventListener('click', event => {
    const button = event.target.closest('button[data-proxy-withdrawal-date],button[data-proxy-withdrawal-delete]');
    if (button) openProxyWithdrawalEdit(button);
});
proxyWithdrawalEditModal?.addEventListener('shown.bs.modal', () => {
    document.getElementById(proxyWithdrawalEdit?.deleting ? 'proxyWithdrawalCorrectionReason' : 'proxyWithdrawalDate').focus();
});
proxyWithdrawalEditModal?.addEventListener('hide.bs.modal', event => {
    if (proxyWithdrawalEdit?.busy && proxyWithdrawalEdit.owner === proxyWithdrawalOwner()) event.preventDefault();
});
proxyWithdrawalEditModal?.addEventListener('hidden.bs.modal', () => {
    const edit = proxyWithdrawalEdit;
    proxyWithdrawalEdit = null;
    if (!edit || edit.owner !== proxyWithdrawalOwner()) return;
    const key = edit.deleting ? 'data-proxy-withdrawal-delete' : 'data-proxy-withdrawal-date';
    const target = [...document.querySelectorAll(`#appListBody button[${key}]`)]
        .find(button => button.getAttribute(key) === edit.id);
    (target || (edit.button.isConnected ? edit.button : document.querySelector('#app-type-tabs button.active')))?.focus({ preventScroll: true });
});

document.getElementById('proxyWithdrawalEditForm')?.addEventListener('submit', async event => {
    event.preventDefault();
    const edit = proxyWithdrawalEdit;
    const current = () => edit && edit === proxyWithdrawalEdit && edit.owner === proxyWithdrawalOwner()
        && proxyWithdrawalEditModal.classList.contains('show');
    if (!current() || edit.busy || !event.currentTarget.reportValidity()) return;
    const requestedOn = document.getElementById('proxyWithdrawalDate').value;
    const reason = document.getElementById('proxyWithdrawalCorrectionReason').value.trim();
    const feedback = document.getElementById('proxyWithdrawalEditFeedback');
    if (!reason) {
        feedback.textContent = edit.deleting ? '삭제 사유를 입력해 주세요.' : '수정 사유를 입력해 주세요.';
        return;
    }
    const controls = [...proxyWithdrawalEditModal.querySelectorAll('input,textarea,button')];
    controls.forEach(control => { control.disabled = true; });
    feedback.textContent = '';
    edit.busy = true;
    try {
        const { data, error } = await _supabase.rpc(edit.deleting ? 'admin_cancel_proxy_withdrawal' : 'admin_correct_proxy_withdrawal_date', {
            p_application_id: edit.id, p_expected_coop: edit.coop,
            p_expected_revision: edit.revision, p_reason: reason, ...(edit.deleting ? {} : { p_requested_on: requestedOn })
        });
        if (error) throw error;
        if (!Number.isInteger(data?.revision) || (edit.deleting ? data.status !== 'cancelled' : data.requested_on !== requestedOn)) throw new Error('UNCONFIRMED');
        if (!current()) return;
        const workflow = g_withdrawal_workflows.get(edit.id);
        if (workflow) {
            workflow.proxy_revision = data.revision;
            if (edit.deleting) workflow.proxy_date_editable = false;
            else workflow.withdrawal_requested_on = requestedOn;
        }
        if (edit.deleting) {
            const app = g_apps.find(row => String(row.id) === edit.id);
            if (app) app.status = 'cancelled';
        }
        invalidateApplicationListRead();
        renderAppList();
        edit.busy = false;
        bootstrap.Modal.getInstance(proxyWithdrawalEditModal).hide();
    } catch (error) {
        if (!current()) return;
        const messages = {
            PROXY_WITHDRAWAL_CHANGED: '다른 창에서 변경됐습니다. 닫고 목록을 다시 확인해 주세요.',
            PROXY_WITHDRAWAL_LOCKED: edit.deleting ? '이미 처리되었거나 대리접수가 확인되지 않아 삭제할 수 없습니다.' : '이미 처리되었거나 대리접수가 확인되지 않아 수정할 수 없습니다.',
            PROXY_WITHDRAWAL_DELETE_REASON_REQUIRED: '삭제 사유를 입력해 주세요.',
            PROXY_WITHDRAWAL_CORRECTION_REASON_REQUIRED: '수정 사유를 입력해 주세요.',
            PROXY_WITHDRAWAL_DATE_INVALID: '요청일은 접수일 또는 그 이전이어야 합니다.',
            PROXY_WITHDRAWAL_NOT_FOUND: '탈퇴 신청을 찾을 수 없습니다. 목록을 다시 확인해 주세요.'
        };
        feedback.textContent = messages[error?.message] || (error?.code === '42501'
            ? '현재 권한으로는 처리할 수 없습니다.' : error?.code === '55000'
                ? (edit.deleting ? '마감된 기간의 신청은 삭제할 수 없습니다.' : '마감된 기간의 신청은 수정할 수 없습니다.')
                : '처리 결과를 확인하지 못했습니다. 같은 내용으로 다시 시도해 주세요.');
    } finally {
        edit.busy = false;
        if (edit === proxyWithdrawalEdit) controls.forEach(control => { control.disabled = false; });
    }
});

function renderApplicationMemberModal(app, member, loadErrorMessage = '') {
    const bodyEl = document.getElementById('application-member-modal-body');
    if (!bodyEl) return;

    const applicationName = String(app?.name || '').trim();
    const applicationMemberId = String(app?.member_id || '').trim();
    const currentName = String(member?.name || '').trim();
    const currentMemberId = String(member?.member_id || '').trim();
    const amountValue = Number(app?.amount || 0);
    const amountText = Number.isFinite(amountValue) && amountValue > 0
        ? `${amountValue.toLocaleString()}원`
        : '-';
    const applicationDate = formatAdminMemberKstDate(app?.created_at);
    const identityMismatch = !!member && (
        (applicationName && currentName && applicationName !== currentName) ||
        (applicationMemberId && currentMemberId && applicationMemberId !== currentMemberId)
    );

    const noticeHtml = loadErrorMessage
        ? `<div class="alert alert-danger small mb-3"><i class="bi bi-exclamation-triangle me-1"></i>${escapeHtml(loadErrorMessage)}</div>`
        : !member
        ? '<div class="alert alert-warning small mb-3"><i class="bi bi-exclamation-triangle me-1"></i>현재 조합원 명부에서 연결된 정보를 찾지 못했습니다. 신청서의 이름과 조합원 번호를 먼저 확인해주세요.</div>'
        : identityMismatch
        ? '<div class="alert alert-warning small mb-3"><i class="bi bi-exclamation-triangle me-1"></i>신청 당시 정보와 현재 조합원 명부의 이름 또는 조합원 번호가 다릅니다.</div>'
        : '';

    const memberFieldsHtml = member
        ? `
            <div class="row g-3">
                <div class="col-12 col-sm-6">
                    <div class="small text-muted mb-1">이름</div>
                    <div class="fw-bold text-break">${escapeHtml(currentName || '-')}</div>
                </div>
                <div class="col-12 col-sm-6">
                    <div class="small text-muted mb-1">조합원 번호</div>
                    <div class="fw-bold text-break">${escapeHtml(currentMemberId || '-')}</div>
                </div>
                <div class="col-12 col-sm-6">
                    <div class="small text-muted mb-1">전화번호</div>
                    <div class="fw-semibold text-break">${escapeHtml(member.phone || '-')}</div>
                </div>
                <div class="col-12 col-sm-6">
                    <div class="small text-muted mb-1">이메일</div>
                    <div class="fw-semibold text-break">${escapeHtml(member.email || '-')}</div>
                </div>
                <div class="col-12">
                    <div class="small text-muted mb-1">주소</div>
                    <div class="fw-semibold text-break" style="white-space: pre-line;">${escapeHtml(member.address || '-')}</div>
                </div>
                <div class="col-6">
                    <div class="small text-muted mb-1">조합원 유형</div>
                    <div>${escapeHtml(member.member_type || '-')}</div>
                </div>
                <div class="col-6">
                    <div class="small text-muted mb-1">현재 상태</div>
                    <div>${escapeHtml(member.status || '-')}</div>
                </div>
            </div>
        `
        : `
            <div class="row g-3">
                <div class="col-12 col-sm-6">
                    <div class="small text-muted mb-1">신청자 이름</div>
                    <div class="fw-bold text-break">${escapeHtml(applicationName || '-')}</div>
                </div>
                <div class="col-12 col-sm-6">
                    <div class="small text-muted mb-1">신청서 조합원 번호</div>
                    <div class="fw-bold text-break">${escapeHtml(applicationMemberId || '-')}</div>
                </div>
            </div>
        `;

    bodyEl.innerHTML = `
        <div class="alert alert-light border d-flex flex-wrap gap-2 justify-content-between align-items-center mb-3">
            <span><span class="badge bg-primary me-1">추가출자</span>${escapeHtml(amountText)}</span>
            <span class="small text-muted">신청일 ${escapeHtml(applicationDate || '-')}</span>
        </div>
        ${noticeHtml}
        <div class="border rounded-3 p-3">
            ${memberFieldsHtml}
        </div>
    `;
} // End of renderApplicationMemberModal

async function openApplicationMemberModal(appId) {
    const safeAppId = String(appId || '').trim();
    const app = g_apps.find(function (item) {
        return String(item?.id || '') === safeAppId;
    });
    if (!app || app.type !== 'extra') {
        myAlert('추가출자 신청 정보를 찾지 못했습니다. 목록을 새로고침한 뒤 다시 시도해주세요.', 'warning');
        return;
    }

    const modalEl = document.getElementById('applicationMemberModal');
    const bodyEl = document.getElementById('application-member-modal-body');
    if (!modalEl || !bodyEl) return;

    const requestSequence = ++g_application_member_request_sequence;
    bodyEl.innerHTML = `
        <div class="text-center text-muted py-5">
            <div class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></div>
            조합원 정보를 불러오는 중입니다.
        </div>
    `;

    if (modalEl.dataset.applicationMemberResetBound !== '1') {
        modalEl.addEventListener('hidden.bs.modal', function () {
            g_application_member_request_sequence += 1;
        });
        modalEl.dataset.applicationMemberResetBound = '1';
    }

    applyAdminMemberModalLayer(modalEl);
    bootstrap.Modal.getOrCreateInstance(modalEl).show();

    const memberUid = String(app.member_uid || '').trim();
    const memberId = String(app.member_id || '').trim();
    if (!memberUid && !memberId) {
        if (requestSequence === g_application_member_request_sequence) {
            renderApplicationMemberModal(app, null);
        }
        return;
    }

    try {
        let query = scopeAdminTenant(_supabase
            .from('coop_members')
            .select('id,member_id,name,member_type,phone,email,status,address'));
        query = memberUid ? query.eq('id', memberUid) : query.eq('member_id', memberId);

        const { data, error } = await query.maybeSingle();
        if (error) throw error;
        if (requestSequence !== g_application_member_request_sequence || !modalEl.classList.contains('show')) return;
        renderApplicationMemberModal(app, data || null);
    } catch (error) {
        CoopSafeLog.error("추가출자 신청자 기본 정보 조회 실패:", error);
        if (requestSequence !== g_application_member_request_sequence || !modalEl.classList.contains('show')) return;
        renderApplicationMemberModal(app, null, '조합원 기본 정보를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.');
    }
} // End of openApplicationMemberModal

// 3. 상태 탭 전환 (대기중 / 전체)
function filterAppList(mode) {
    applyApplicationFilters({status:mode});
    if (g_app_filter==='all') void readApplicationListHistory(applicationListRequest);
    renderAppList();
} // End of filterAppList

function filterAppType(mode) {
    applyApplicationFilters({type:mode});
    renderAppList();
} // End of filterAppType

// Apply the entry view and both filters before the one list request/rerender.
function applyApplicationFilters({type=g_app_type_filter,status=g_app_filter,view=g_app_view}={}) {
    g_app_type_filter=['extra','governance','all'].includes(type)?type:'extra';
    g_app_filter=status==='all'?'all':'pending';
    g_app_view=view==='returns'&&g_app_type_filter==='governance'?'returns':'applications';
    const tabs = document.querySelectorAll('#app-status-tabs .nav-link');
    tabs.forEach(t => t.classList.remove('active', 'fw-bold'));
    tabs[g_app_filter==='pending'?0:1]?.classList.add('active','fw-bold');
    document.querySelectorAll('#app-type-tabs .nav-link').forEach(tab => {
        tab.classList.remove('active', 'fw-bold');
        tab.classList.add('text-secondary');
    });
    const activeTab = document.getElementById(`app-type-${g_app_type_filter}`);
    if (activeTab) {
        activeTab.classList.add('active', 'fw-bold');
        activeTab.classList.remove('text-secondary');
    }

    const governanceNotice = document.getElementById('app-governance-notice');
    if (governanceNotice) governanceNotice.classList.toggle('d-none', g_app_type_filter !== 'governance');
    if(document.getElementById('tab-applications')?.classList.contains('active')){
        document.getElementById('nav-applications')?.classList.toggle('active',g_app_view==='applications');
        document.getElementById('nav-capital-returns')?.classList.toggle('active',g_app_view==='returns');
    }
}

function buildWithdrawalMinutesOptionLabel(row) {
    const docNo = String(row?.doc_no || '').trim();
    const title = String(row?.title || '').trim() || '총회 의사록';
    const publishedAt = formatAdminMemberKstDate(row?.published_at, '-');
    return `${docNo ? `${docNo} · ` : ''}${title} · 공개 ${publishedAt}`;
}

function syncWithdrawalDecisionReferenceMode() {
    const minutesEnabled = isAdminMemberRuntimeModuleEnabled('minutes');
    const selectEl = document.getElementById('withdrawalDecisionMinutesId');
    const minutesGroup = document.getElementById('withdrawalDecisionMinutesGroup');
    const referenceGroup = document.getElementById('withdrawalDecisionReferenceGroup');
    const hasSelectedMinutes = minutesEnabled && Boolean(String(selectEl?.value || '').trim());
    if (minutesGroup) minutesGroup.classList.toggle('d-none', !minutesEnabled);
    if (referenceGroup) referenceGroup.classList.toggle('d-none', hasSelectedMinutes);
}

function getWithdrawalDecisionBaselineAmount() {
    const amountEl = document.getElementById('withdrawalDecisionAmount');
    const value = Number(amountEl?.dataset?.baseline || 0);
    return Number.isFinite(value) ? Math.max(Math.trunc(value), 0) : 0;
}

function updateWithdrawalDecisionAmountState() {
    const amountEl = document.getElementById('withdrawalDecisionAmount');
    const adjustmentEl = document.getElementById('withdrawalDecisionAdjustment');
    const requiredEl = document.getElementById('withdrawalDecisionCalculationRequired');
    const taxNoticeEl = document.getElementById('withdrawalDecisionTaxNotice');
    if (!amountEl || !adjustmentEl) return;

    const baseline = getWithdrawalDecisionBaselineAmount();
    const amount = Number(ERPNumberInput.raw(amountEl.value));
    const validAmount = amountEl.value !== '' && Number.isFinite(amount) && Number.isInteger(amount) && amount >= 0;
    const difference = validAmount ? amount - baseline : 0;
    const differs = validAmount && difference !== 0;

    adjustmentEl.classList.remove('text-success', 'text-danger', 'text-primary');
    if (!validAmount) {
        adjustmentEl.textContent = '0원 이상의 정수 금액을 입력해주세요.';
        adjustmentEl.classList.add('text-danger');
    } else if (amount === 0) {
        adjustmentEl.textContent = `반환 없음 · 탈퇴 시점 출자금 ${baseline.toLocaleString('ko-KR')}원은 지분 정산으로 소멸합니다.`;
        adjustmentEl.classList.add('text-danger');
    } else if (difference === 0) {
        adjustmentEl.textContent = '탈퇴 시점 출자금과 같은 금액입니다.';
        adjustmentEl.classList.add('text-success');
    } else if (difference > 0) {
        adjustmentEl.textContent = `탈퇴 시점 출자금보다 ${difference.toLocaleString('ko-KR')}원 많습니다.`;
        adjustmentEl.classList.add('text-primary');
    } else {
        adjustmentEl.textContent = `탈퇴 시점 출자금보다 ${Math.abs(difference).toLocaleString('ko-KR')}원 적습니다.`;
        adjustmentEl.classList.add('text-danger');
    }
    if (requiredEl) requiredEl.classList.toggle('d-none', !differs);
    if (taxNoticeEl) taxNoticeEl.classList.toggle('d-none', !(validAmount && difference > 0));
}

function applyWithdrawalDecisionPreset(mode) {
    const amountEl = document.getElementById('withdrawalDecisionAmount');
    if (!amountEl) return;
    amountEl.value = mode === 'none' ? '0' : String(getWithdrawalDecisionBaselineAmount());
    updateWithdrawalDecisionAmountState();
    amountEl.focus({ preventScroll: true });
}

const coopBankTransferKey = value => String(value ?? '').normalize('NFKC').replace(/[\s\u00a0\u3000]+/gu, '').toLowerCase();
const COOP_BANK_TRANSFER_NAMES = new Map(DIVIDEND_BANK_TRANSFER_SAMPLE_BANK_NAMES
    .map(value => value.trim()).filter(value => value && !value.startsWith('*'))
    .map(value => [coopBankTransferKey(value), value]));
for (const [name, labels] of [
    ['KB국민은행', ['국민','국민은행','kb국민']],
    ['IBK기업은행', ['기업','기업은행','ibk기업']],
    ['NH농협은행', ['농협','농협은행','nh농협','지역농협','단위농협','농협회원조합','지역농축협','농축협']],
    ['신한은행', ['신한']], ['우리은행', ['우리']], ['하나은행', ['하나','keb하나은행','keb하나']],
    ['SC제일은행', ['sc제일','제일은행','sc']],
    ['새마을금고', ['새마을','새마을금고중앙회']], ['수협은행', ['수협','수협중앙회']],
    ['K뱅크', ['케이뱅크','k뱅크']], ['카카오뱅크', ['카카오']], ['토스뱅크', ['토스']],
    ['iM뱅크 (구)대구', ['대구','대구은행','im뱅크']],
    ['신협', ['신용협동조합','신협중앙회']], ['우체국', ['우체국예금']],
    ['부산은행', ['부산']], ['경남은행', ['경남']], ['광주은행', ['광주']],
    ['전북은행', ['전북']], ['제주은행', ['제주']], ['산업은행', ['산업']],
    ['키움증권', ['키움']]
]) {
    for (const label of labels) COOP_BANK_TRANSFER_NAMES.set(coopBankTransferKey(label), name);
}

// Export label only. Never change the member's recorded bank or infer from the account number.
function normalizeCoopBankTransferName(bankName, {dividend = true} = {}) {
    const key = coopBankTransferKey(bankName);
    if (!dividend && ['농협','지역농협','단위농협','농협회원조합','지역농축협','농축협'].includes(key))
        return DIVIDEND_BANK_TRANSFER_SAMPLE_BANK_NAMES.find(label=>coopBankTransferKey(label)===key) || '';
    return COOP_BANK_TRANSFER_NAMES.get(key) || '';
}

async function downloadWithdrawalBankTransferXlsx() {
    const owner=proxyWithdrawalOwner();
    if(!owner)return;
    if(hasPendingWithdrawalPayment(owner))return checkWithdrawalPaymentResult();
    if (!(await ensureAdminMemberSpreadsheetReady())) return;
    const fullWorkflow = usesAdminMemberFullPayoutWorkflow();
    const readinessText = fullWorkflow
        ? '총회 반환액 확정, 출자금 반환 지출결의 승인과 회계 연동까지 마친 미지급 건'
        : '총회 반환액 확정과 필요한 원천세 검토를 마친 미지급 건';
    myConfirm(
        `${readinessText}을 신협 대량이체 파일로 내려받습니다. 의제배당 초과분이 있는 건은 세무 검토가 끝난 뒤 원천세를 뺀 실지급액만 포함됩니다.\n\n은행에 올리기 전에 대상자·계좌·금액을 다시 확인하시겠습니까?`,
        async function () {
            if(owner!==proxyWithdrawalOwner()||hasPendingWithdrawalPayment(owner))return;
            showLoading(true);
            try {
                const {data,error}=await window.ERPReadDeadline.run(signal=>window.ERPReadDeadline.query(
                    _supabase.rpc('admin_get_withdrawal_refund_bank_export_rows'),signal));
                if (error) throw error;
                if(owner!==proxyWithdrawalOwner()||hasPendingWithdrawalPayment(owner))return;

                const sourceRows = Array.isArray(data) ? data : [];
                const heldRows = [];
                const readyRows = [];
                sourceRows.forEach((row) => {
                    const normalizedBankName = normalizeCoopBankTransferName(row?.bank_name, {dividend:false});
                    const amount = Math.trunc(Number(row?.transfer_amount || 0));
                    if (!row?.export_ready || !normalizedBankName || amount <= 0) {
                        heldRows.push({
                            ...row,
                            hold_reason: row?.hold_reason || (!normalizedBankName ? '신협 양식 은행명 확인 필요' : '반환액 확인 필요')
                        });
                        return;
                    }
                    readyRows.push({ ...row, normalized_bank_name: normalizedBankName, transfer_amount: amount });
                });

                if (!readyRows.length) {
                    const heldMessage = heldRows.length
                        ? `\n계좌 또는 은행명 확인이 필요한 보류 ${heldRows.length.toLocaleString('ko-KR')}건이 있습니다.`
                        : '';
                    const emptyGuide = fullWorkflow
                        ? '출자금 반환 지출결의 완료와 회계관리의 전자결재 연동 여부를 확인해주세요.'
                        : '총회 반환액 확정, 원천세 검토와 환급계좌 등록 여부를 확인해주세요.';
                    myAlert(`현재 내려받을 반환 지급 대상이 없습니다. ${emptyGuide}${heldMessage}`, 'warning');
                    return;
                }

                const transferSheetRows = [
                    ['입금은행', '입금계좌', '이체금액(원)', '입금계좌 예금주', '내통장표시내용', '받는분통장표시내용'],
                    ...readyRows.map((row) => [
                        row.normalized_bank_name,
                        String(row.bank_account || '').replace(/\s+/g, ''),
                        row.transfer_amount,
                        String(row.bank_holder || row.member_name || '').trim(),
                        String(row.debit_memo || `${row.member_name || ''}환급`).trim(),
                        String(row.credit_memo || '탈퇴지분정산').trim()
                    ])
                ];
                const bankNameSheetRows = DIVIDEND_BANK_TRANSFER_SAMPLE_BANK_NAMES.map((bankName) => [bankName]);
                const workbook = XLSX.utils.book_new();
                const transferSheet = XLSX.utils.aoa_to_sheet(transferSheetRows);
                const bankNameSheet = XLSX.utils.aoa_to_sheet(bankNameSheetRows);
                applyDividendExportSheetWidths(transferSheet, [16, 22, 14, 18, 18, 22]);
                applyDividendExportSheetWidths(bankNameSheet, [24]);
                XLSX.utils.book_append_sheet(workbook, transferSheet, '대량이체');
                XLSX.utils.book_append_sheet(workbook, bankNameSheet, '은행명');

                const today = getAdminMemberKstDateString().replace(/-/g, '');
                XLSX.writeFile(workbook, `탈퇴지분정산_신협대량이체_${today}.xlsx`);

                const totalAmount = readyRows.reduce((sum, row) => sum + row.transfer_amount, 0);
                const withheldTaxTotal = readyRows.reduce((sum, row) => sum + Number(row.income_tax_amount || 0) + Number(row.local_tax_amount || 0), 0);
                myAlert(
                    `신협 대량이체 파일을 만들었습니다.\n이체 대상 ${readyRows.length.toLocaleString('ko-KR')}건 · 실지급 ${totalAmount.toLocaleString('ko-KR')}원${withheldTaxTotal > 0 ? `\n의제배당 원천세 별도 관리 ${withheldTaxTotal.toLocaleString('ko-KR')}원` : ''}${heldRows.length ? `\n계좌 또는 은행명 확인으로 제외 ${heldRows.length.toLocaleString('ko-KR')}건` : ''}\n\n실제 이체가 끝난 뒤 각 건의 반환 지급 완료를 처리해주세요.`,
                    heldRows.length ? 'warning' : 'success'
                );
            } catch (error) {
                const message = String(error?.hint || error?.message || error || '알 수 없는 오류');
                myAlert('신협 대량이체 파일 생성 실패: ' + message, 'error');
            } finally {
                showLoading(false);
            }
        }
    );
}

function renderWithdrawalGeneralAssemblyMinutesOptions() {
    const selectEl = document.getElementById('withdrawalDecisionMinutesId');
    const helpEl = document.getElementById('withdrawalDecisionMinutesHelp');
    if (!selectEl) return;

    const currentValue = String(selectEl.value || '').trim();
    const options = ['<option value="">직접 입력</option>'];
    g_withdrawal_general_assembly_minutes.forEach((row) => {
        const id = String(row?.id || '').trim();
        if (!id) return;
        options.push(`<option value="${escapeHtml(id)}">${escapeHtml(buildWithdrawalMinutesOptionLabel(row))}</option>`);
    });
    selectEl.innerHTML = options.join('');
    if (currentValue && g_withdrawal_general_assembly_minutes.some((row) => String(row?.id || '') === currentValue)) {
        selectEl.value = currentValue;
    }
    if (helpEl) {
        helpEl.textContent = g_withdrawal_general_assembly_minutes.length
            ? `${g_withdrawal_general_assembly_minutes.length.toLocaleString('ko-KR')}건의 마감된 총회 의사록을 불러왔습니다.`
            : '연결할 총회 의사록이 없으면 의결 근거를 직접 입력해주세요.';
    }
    syncWithdrawalDecisionReferenceMode();
}

async function fetchWithdrawalGeneralAssemblyMinutes(showToast = false) {
    if (!isAdminMemberRuntimeModuleEnabled('minutes')) {
        g_withdrawal_general_assembly_minutes = [];
        syncWithdrawalDecisionReferenceMode();
        return [];
    }

    const selectEl = document.getElementById('withdrawalDecisionMinutesId');
    const helpEl = document.getElementById('withdrawalDecisionMinutesHelp');
    if (selectEl) selectEl.innerHTML = '<option value="">총회 의사록을 불러오는 중...</option>';
    if (helpEl) helpEl.textContent = '문서함의 마감된 총회 의사록을 조회하고 있습니다.';

    const { data, error } = await scopeAdminTenant(_supabase
        .from('minutes')
        .select('id,title,doc_no,doc_type,status,published_at,created_at'))
        .eq('doc_type', 'GENERAL_ASSEMBLY')
        .eq('status', 'CLOSED')
        .order('published_at', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false })
        .limit(100);

    if (error) {
        g_withdrawal_general_assembly_minutes = [];
        if (selectEl) selectEl.innerHTML = '<option value="">직접 입력</option>';
        if (helpEl) helpEl.textContent = error.message || '총회 의사록 조회 실패';
        syncWithdrawalDecisionReferenceMode();
        if (showToast) myAlert('총회 의사록 조회 실패: ' + error.message, 'error');
        return [];
    }

    g_withdrawal_general_assembly_minutes = Array.isArray(data) ? data : [];
    renderWithdrawalGeneralAssemblyMinutesOptions();
    if (showToast) myAlert('총회 의사록 목록을 새로 불러왔습니다.');
    return g_withdrawal_general_assembly_minutes;
}

const withdrawalWorkflowModalElement=document.getElementById('withdrawalWorkflowModal');
let withdrawalPaymentVisit=0;
let withdrawalPaymentWriting=null,withdrawalPaymentRead=null;
function withdrawalPaymentStore(owner) {
    if(!owner)return null;
    return window.ERPWriteResult.store('coop.withdrawal.payment.result.v1:'+encodeURIComponent(owner),entry=>
        /^[1-9]\d{0,18}$/.test(entry.withdrawal)&&/^[1-9]\d{0,18}$/.test(entry.application)&&paymentRecordDate.test(entry.date));
}
function hasPendingWithdrawalPayment(owner=proxyWithdrawalOwner()) {
    const state=withdrawalPaymentStore(owner)?.read();
    return !!(state?.entry||state?.blocked);
}
let withdrawalConfirmationBasis=null;
function renderWithdrawalPaymentResult(message='',modalMessage='') {
    const panel=document.getElementById('withdrawalPaymentResult'),owner=proxyWithdrawalOwner();
    const {entry,blocked}=withdrawalPaymentStore(owner)?.read()||{};
    const writing=withdrawalPaymentWriting?.owner===owner;
    const checking=withdrawalPaymentRead?.current();
    const caption=blocked?'이전 지급 요청을 읽지 못했습니다. 환급 내역을 확인해 주세요.':
        entry?'환급 지급을 다시 기록하지 않고 기존 결과만 확인합니다.':'';
    if(panel){
        panel.hidden=!owner||(!entry&&!blocked&&!message);
        panel.querySelector('p').textContent=message||caption;
        panel.querySelector('button').hidden=!entry;
        panel.querySelector('button').disabled=writing||checking;
    }
    if(!owner||!withdrawalWorkflowModalElement?.classList.contains('show')
        ||document.getElementById('withdrawalWorkflowAction')?.value!=='payment')return;
    const button=document.getElementById('withdrawalWorkflowSubmit'),date=document.getElementById('withdrawalPaymentDate');
    const feedback=document.getElementById('withdrawalWorkflowFeedback');
    const basis=withdrawalConfirmationBasis;
    const needsBasis=usesAdminMemberFullPayoutWorkflow()&&!entry&&basis?.data?.ready!==true;
    date.disabled=!!(writing||entry||blocked||needsBasis);
    button.disabled=!!(writing||checking||blocked||(!entry&&basis?.loading));
    button.textContent=writing?'지급 기록 저장 중…':checking?'지급 결과 확인 중…':entry?'지급 결과 확인'
        :basis?.loading?'승인전표 확인 중…':needsBasis?'승인전표 다시 확인':button.dataset.submitText;
    feedback.textContent=modalMessage||message||caption||basis?.message||'';
    feedback.classList.toggle('d-none',!feedback.textContent);
}
function currentWithdrawalPaymentView(fromModal) {
    const owner=proxyWithdrawalOwner(),visit=withdrawalPaymentVisit,revision=applicationListRevision;
    return {owner,current:()=>!!owner&&owner===proxyWithdrawalOwner()&&revision===applicationListRevision
        &&(!fromModal||(visit===withdrawalPaymentVisit&&withdrawalWorkflowModalElement?.classList.contains('show')
            &&document.getElementById('withdrawalWorkflowAction')?.value==='payment'))};
}
async function readWithdrawalPaymentRecord(entry,signal) {
    const {data,error}=await listProxyMemberExitWorkflows(signal);
    if(error||!Array.isArray(data))throw error||Error('WITHDRAWAL_PAYMENT_RESULT');
    const row=data.find(row=>String(row.application_id)===entry.application&&String(row.withdrawal_id)===entry.withdrawal);
    if(row?.workflow_status!=='refunded')return 'pending';
    return row.settlement_without_payment!==true&&row.payment_date===entry.date?'confirmed':'different';
}
async function checkWithdrawalPaymentResult(fromModal=false) {
    const view=currentWithdrawalPaymentView(fromModal),{owner,current}=view;
    const store=withdrawalPaymentStore(owner),entry=store?.read().entry;
    if(!entry||!current()||withdrawalPaymentWriting||withdrawalPaymentRead?.current())return;
    const task={current,controller:new AbortController(),fromModal};
    withdrawalPaymentRead=task;
    renderWithdrawalPaymentResult('환급 지급 결과를 확인하는 중…');
    let message='',complete=false;
    try{
        const result=await window.ERPReadDeadline.run(signal=>readWithdrawalPaymentRecord(entry,signal),{signal:task.controller.signal});
        if(withdrawalPaymentRead!==task||!current()||!store.matches(entry))return;
        if(result!=='pending'&&store.clear(entry)){
            complete=true;
            message=result==='confirmed'?'환급 지급 기록이 저장된 것을 확인했습니다.':'이미 다른 정산 결과가 기록돼 있습니다. 최신 반환 내역을 확인해 주세요.';
        }else message='아직 환급 지급 결과를 확인하지 못했습니다. 다시 기록하지 않고 결과만 확인합니다.';
    }catch(error){
        message=error?.code==='ERP_READ_TIMEOUT'?'환급 지급 결과 조회가 지연되었습니다. 다시 확인해 주세요.':'환급 지급 결과를 불러오지 못했습니다. 다시 확인해 주세요.';
    }finally{
        if(withdrawalPaymentRead===task){
            withdrawalPaymentRead=null;
            if(current()){
                renderWithdrawalPaymentResult(message);
                if(complete){
                    if(fromModal)bootstrap.Modal.getOrCreateInstance(withdrawalWorkflowModalElement).hide();
                    void refreshApplicationsAfterConfirmedChange(owner);
                    myAlert(message,'success');
                }
            }
        }
    }
}
async function submitWithdrawalPaymentRecord(application,withdrawal) {
    const {owner,current}=currentWithdrawalPaymentView(true);
    const store=withdrawalPaymentStore(owner);
    if(!store||!current()||withdrawalPaymentWriting)return;
    if(hasPendingWithdrawalPayment(owner))return checkWithdrawalPaymentResult(true);
    if(usesAdminMemberFullPayoutWorkflow()&&withdrawalConfirmationBasis?.data?.ready!==true) {
        return loadWithdrawalConfirmationBasis();
    }
    const dateInput=document.getElementById('withdrawalPaymentDate'),date=dateInput.value;
    if(!paymentRecordDate.test(date)||!dateInput.checkValidity()||date>formatAdminMemberKstDate(new Date(),''))
        return myAlert('실제 지급일을 확인해주세요.','warning');
    withdrawalPaymentWriting={owner};
    let message='',complete=null;
    try{
        const entry=await store.claim({application,withdrawal,date},()=>current()&&dateInput.value===date);
        if(!entry){
            message='앞선 지급 결과 또는 현재 지급 내역을 먼저 확인해 주세요.';
            return;
        }
        if(!current()||dateInput.value!==date){store.clear(entry);return;}
        renderWithdrawalPaymentResult('환급 지급 기록을 저장하는 중…');
        const outcome=await window.ERPWriteResult.send(()=>_supabase.rpc('admin_complete_withdrawal_refund',
            {p_withdrawal_id:withdrawal,p_payment_date:date}));
        if(outcome.state==='rejected'||outcome.state==='not_sent'){
            if(store.clear(entry))message=outcome.error?.hint||outcome.error?.message||'환급 지급 기록을 시작하지 못했습니다.';
            return;
        }
        const data=outcome.data;
        if(outcome.state==='acknowledged'&&data?.success===true&&data.replayed===false&&String(data.withdrawal_id)===withdrawal
            &&current()&&store.clear(entry)){complete=data;return;}
        message='저장 응답을 확인하지 못했습니다. 다시 기록하지 말고 기존 지급 결과를 확인해 주세요.';
    }finally{
        withdrawalPaymentWriting=null;
        if(current()){
            renderWithdrawalPaymentResult(message);
            if(complete){
                bootstrap.Modal.getOrCreateInstance(withdrawalWorkflowModalElement).hide();
                void refreshApplicationsAfterConfirmedChange(owner);
                void loadDashboard();
                myAlert(complete.message||'처리되었습니다.','success');
            }
        }else renderWithdrawalPaymentResult();
    }
}
function withdrawalCorrectionStore(owner,withdrawal) {
    return window.ERPWriteResult.store('coop.withdrawal.correction.result.v1:'+encodeURIComponent(owner)+':'+withdrawal,
        entry=>entry.withdrawal===withdrawal);
}
async function loadWithdrawalConfirmationBasis(resultOnly=false,confirmedMessage='') {
    const owner=proxyWithdrawalOwner(),visit=withdrawalPaymentVisit,modal=withdrawalWorkflowModalElement;
    const action=document.getElementById('withdrawalWorkflowAction').value;
    const withdrawal=document.getElementById('withdrawalWorkflowId').value;
    if(!owner||!withdrawal||!modal?.classList.contains('show')||!['payment','payment_correction'].includes(action)
        ||withdrawalConfirmationBasis?.loading)return;
    const correction=action==='payment_correction';
    const store=correction?withdrawalCorrectionStore(owner,withdrawal):null;
    const task={owner,visit,withdrawal,data:null,loading:true,controller:new AbortController(),message:''};
    withdrawalConfirmationBasis=task;
    const current=()=>owner===proxyWithdrawalOwner()&&visit===withdrawalPaymentVisit&&modal.classList.contains('show')
        &&withdrawalConfirmationBasis===task;
    const feedback=document.getElementById('withdrawalWorkflowFeedback');
    const button=document.getElementById('withdrawalWorkflowSubmit');
    const date=document.getElementById('withdrawalPaymentDate');
    const reason=document.getElementById('withdrawalCorrectionReason');
    if(!correction)renderWithdrawalPaymentResult();
    else {
        feedback.textContent='연결된 지급 전표를 확인하는 중…';feedback.classList.remove('d-none');
        button.disabled=true;date.disabled=true;reason.disabled=true;
    }
    const query=async function(name,args){
        return window.ERPReadDeadline.run(async signal=>{
            const {data,error}=await _supabase.rpc(name,args).abortSignal(signal);
            if(error)throw error;
            return data;
        },{signal:task.controller.signal});
    };
    const params={p_coop:g_adminMemberRuntime?.coop_id,p_withdrawal:Number(withdrawal)};
    let pending=null,blocked=false;
    try {
        if(!correction) {
            task.data={ready:(await query('erp_withdrawal_payment_readiness',{p_withdrawal:Number(withdrawal)}))===true};
            if(task.data?.ready!==true)task.message='연결된 승인전표가 없습니다. 회계에서 반환 승인전표를 반영한 뒤 다시 확인해 주세요.';
        } else {
            ({entry:pending,blocked}=store.read());
            if(pending&&resultOnly) {
                const status=await query('erp_withdrawal_payment_correction',
                    {...params,p_action:'result',p_request:pending.request_id});
                if(!current()||!store.matches(pending))return;
                if(status?.state==='saved'||status?.state==='not_received'){
                    if(!store.clear(pending))return;
                    if(status.state==='saved'){
                        bootstrap.Modal.getOrCreateInstance(modal).hide();
                        void refreshApplicationsAfterConfirmedChange(owner);void loadDashboard();
                        myAlert('지급일 정정과 연결 전표 반영을 확인했습니다.','success');
                        return;
                    }
                    pending=null;
                    task.message='접수되지 않은 것을 확인했습니다. 현재 지급 전표를 다시 확인해 주세요.';
                } else task.message='아직 정정 결과를 확인하지 못했습니다. 다시 저장하지 않고 결과만 확인합니다.';
            }
            if(pending||blocked) {
                task.message=task.message||(blocked?'이전 정정 요청을 읽지 못했습니다. 지급 내역을 확인해 주세요.'
                    :'앞선 정정 요청을 다시 저장하지 않고 결과만 확인합니다.');
            } else {
                task.data=await query('erp_withdrawal_payment_correction',{...params,p_action:'preview'});
                if(!current())return;
                date.min=task.data?.min_date||'';
                date.max=formatAdminMemberKstDate(new Date(),'');
                if(!date.value)date.value=task.data?.payment_date||'';
                if(task.data?.state==='ready')document.getElementById('withdrawalPaymentNotice').textContent=
                    `기존 지급일 ${task.data.payment_date} · 지급액 ${Number(task.data.amount).toLocaleString('ko-KR')}원. 날짜 정정은 원전표를 보존하고 취소·재기록 전표로 처리합니다.`;
                task.message=confirmedMessage||task.message;
            }
        }
    }catch(error){
        task.message=error?.hint||'전표를 확인하지 못했습니다. 다시 확인해 주세요.';
    }finally{
        if(current()){
            task.loading=false;
            if(!correction)renderWithdrawalPaymentResult();
            else {
                date.disabled=reason.disabled=!!(pending||blocked||task.data?.state!=='ready');
                button.disabled=!!blocked;
                button.textContent=pending?'정정 결과 확인':task.data?.state==='ready'?'지급일 정정':'전표 다시 확인';
                feedback.textContent=task.message;feedback.classList.toggle('d-none',!task.message);
            }
        }
    }
}
async function submitWithdrawalDateCorrection() {
    const basis=withdrawalConfirmationBasis,modal=withdrawalWorkflowModalElement;
    const owner=proxyWithdrawalOwner(),visit=withdrawalPaymentVisit;
    const withdrawal=document.getElementById('withdrawalWorkflowId').value;
    const current=()=>!!owner&&owner===proxyWithdrawalOwner()&&visit===withdrawalPaymentVisit
        &&basis===withdrawalConfirmationBasis&&modal?.classList.contains('show');
    if(!owner||!withdrawal||!current()||basis?.loading)return;
    const store=withdrawalCorrectionStore(owner,withdrawal);
    if(store.read().entry)return loadWithdrawalConfirmationBasis(true);
    if(basis?.data?.state!=='ready')return loadWithdrawalConfirmationBasis();
    const date=document.getElementById('withdrawalPaymentDate'),reason=document.getElementById('withdrawalCorrectionReason');
    const value=date.value,note=reason.value.trim();
    if(!paymentRecordDate.test(value)||!date.checkValidity()||value===basis.data.payment_date||!note)
        return myAlert('변경할 실제 지급일과 정정 사유를 확인해 주세요.','warning');
    myConfirm(`실제 지급일을 ${basis.data.payment_date}에서 ${value}로 정정하시겠습니까? 기존 전표는 보존됩니다.`,async()=>{
        if(!current()||basis.loading||date.value!==value||reason.value.trim()!==note)return;
        const button=document.getElementById('withdrawalWorkflowSubmit');
        basis.loading=true;date.disabled=reason.disabled=button.disabled=true;
        let message='';
        try {
            const entry=await store.claim({withdrawal},current);
            if(!entry)return;
            if(!current()){store.clear(entry);return;}
            const outcome=await window.ERPWriteResult.send(()=>_supabase.rpc('erp_withdrawal_payment_correction',{
                p_action:'commit',p_coop:g_adminMemberRuntime?.coop_id,p_withdrawal:Number(withdrawal),p_request:entry.request_id,
                p_expected:basis.data.version,p_date:value,p_reason:note
            }));
            if(outcome.state==='acknowledged'&&outcome.data?.state==='saved'&&outcome.data.request_id===entry.request_id&&store.clear(entry)){
                if(current()){
                    bootstrap.Modal.getOrCreateInstance(modal).hide();
                    void refreshApplicationsAfterConfirmedChange(owner);void loadDashboard();
                    myAlert('지급일을 정정했습니다.','success');
                }
                return;
            }
            if(outcome.state==='rejected'||outcome.state==='not_sent'){
                if(store.clear(entry))message=outcome.error?.hint||'정정하지 못했습니다. 전표를 다시 확인해 주세요.';
            }
        }finally{
            basis.loading=false;
            if(current())void loadWithdrawalConfirmationBasis(false,message);
        }
    });
}
withdrawalWorkflowModalElement?.addEventListener('shown.bs.modal',()=>{
    const action=document.getElementById('withdrawalWorkflowAction').value;
    renderWithdrawalPaymentResult();
    if(action==='payment_correction'||(action==='payment'&&usesAdminMemberFullPayoutWorkflow()&&!hasPendingWithdrawalPayment(proxyWithdrawalOwner())))
        void loadWithdrawalConfirmationBasis();
});
withdrawalWorkflowModalElement?.addEventListener('hide.bs.modal',()=>{
    ++withdrawalPaymentVisit;
    if(withdrawalPaymentRead?.fromModal)withdrawalPaymentRead.controller.abort();
    withdrawalConfirmationBasis?.controller.abort();
    withdrawalConfirmationBasis=null;
});
window.addEventListener('storage',event=>{
    if(event.key===null||event.key.startsWith('coop.dividend.payment.result.v1:'))renderDividendPaymentResult();
    if(event.key===null||event.key.startsWith('coop.withdrawal.payment.result.v1:'))renderWithdrawalPaymentResult();
});

function openWithdrawalWorkflowModal(action, applicationId) {
    const app = g_apps.find((item) => Number(item?.id) === Number(applicationId));
    const workflow = g_withdrawal_workflows.get(String(applicationId || '')) || null;
    if (!app || app.type !== 'withdraw') {
        myAlert('탈퇴 신청 정보를 찾지 못했습니다. 목록을 새로고침한 뒤 다시 시도해주세요.', 'error');
        return;
    }

    if (action === 'effect' && !workflow?.refund_account_ready) {
        myAlert('환급 계좌가 등록되지 않았습니다. 조합원 정보에서 은행·계좌번호·예금주를 먼저 입력해주세요.', 'warning');
        return;
    }

    const fullWorkflow = usesAdminMemberFullPayoutWorkflow();
    const config = {
        effect: { title: '탈퇴 효력 처리', submit: '탈퇴 효력 확정' },
        decision: { title: '총회 의결 및 반환액 확정', submit: '반환액 확정' },
        payment_correction: {title:'출자금 반환 지급일 정정',submit:'지급일 정정'},
        payment: fullWorkflow
            ? { title: '환급 지급 완료', submit: '지급 및 회계 처리 완료' }
            : { title: '수동 송금 확인', submit: '송금 완료 기록' }
    }[action];
    if (!config) return;
    if(action==='payment'){
        const owner=proxyWithdrawalOwner(),previous=withdrawalPaymentStore(owner)?.read().entry;
        if(!owner)return;
        if(previous&&previous.withdrawal!==String(workflow?.withdrawal_id||''))return checkWithdrawalPaymentResult();
    }
    ++withdrawalPaymentVisit;

    document.getElementById('withdrawalWorkflowAction').value = action;
    document.getElementById('withdrawalWorkflowApplicationId').value = app.id;
    document.getElementById('withdrawalWorkflowId').value = workflow?.withdrawal_id || '';
    document.getElementById('withdrawalWorkflowModalLabel').textContent = config.title;
    document.getElementById('withdrawalWorkflowMember').textContent = `${app.name || '-'} · ${app.member_id || '-'}`;
    const submit=document.getElementById('withdrawalWorkflowSubmit');
    const owner=proxyWithdrawalOwner();
    submit.textContent=action!=='payment'&&owner&&applicationApprovalRecovery(owner).read().entry?'처리 결과 확인':config.submit;
    submit.dataset.submitText=config.submit;submit.disabled=false;
    document.getElementById('withdrawalWorkflowFeedback').classList.add('d-none');
    document.getElementById('withdrawalEffectFields').classList.toggle('d-none', action !== 'effect');
    document.getElementById('withdrawalDecisionFields').classList.toggle('d-none', action !== 'decision');
    document.getElementById('withdrawalPaymentFields').classList.toggle('d-none', !['payment','payment_correction'].includes(action));
    document.getElementById('withdrawalCorrectionFields').classList.toggle('d-none',action!=='payment_correction');
    document.getElementById('withdrawalCorrectionReason').value='';
    if(action==='payment_correction')document.getElementById('withdrawalPaymentDate').value='';
    document.getElementById('withdrawalPaymentDate').max='';
    const paymentNotice = document.getElementById('withdrawalPaymentNotice');
    if (paymentNotice) {
        paymentNotice.textContent = fullWorkflow
            ? '실제 송금이 끝난 뒤에만 완료 처리해주세요. 의제배당 초과분이 있으면 원천세를 뺀 실지급액 기준으로 미지급금 지급 전표가 기록됩니다.'
            : '은행 이체를 실제로 마친 뒤 기록해주세요. 조합원 출자 내역과 감사 로그에는 남지만, 사용하지 않는 회계 전표는 만들지 않습니다.';
    }

    const today = formatAdminMemberKstDate(new Date(), '');
    if (action === 'effect') document.getElementById('withdrawalEffectiveDate').value = today;
    if (action === 'decision') {
        document.getElementById('withdrawalMeetingDate').value = '';
        document.getElementById('withdrawalMeetingDate').min = workflow?.claim_available_on || '';
        const baseline = Math.max(Math.trunc(Number(workflow?.capital_balance_at_exit || 0)), 0);
        const decisionAmountEl = document.getElementById('withdrawalDecisionAmount');
        decisionAmountEl.dataset.baseline = String(baseline);
        decisionAmountEl.value = String(baseline);
        document.getElementById('withdrawalCapitalBaseline').value = `${baseline.toLocaleString('ko-KR')}원`;
        document.getElementById('withdrawalDecisionCalculationNote').value = '';
        const taxNotice = document.getElementById('withdrawalDecisionTaxNotice');
        if (taxNotice) {
            taxNotice.innerHTML = fullWorkflow
                ? '납입출자금을 넘는 금액은 세무상 의제배당 검토 대상입니다. 총회 의결을 저장한 뒤 <b>배당 관리 → 지급·세무 자료 → 탈퇴 지분환급 의제배당</b>에서 원천세를 확인해야 은행 지급 대상으로 전환됩니다.'
                : '납입출자금을 넘는 금액은 세무상 의제배당 검토 대상입니다. 총회 의결을 저장한 뒤 <b>업무 신청 관리 → 감자·탈퇴 관리</b>에서 원천세를 확인해야 은행 지급 대상으로 전환됩니다.';
        }
        updateWithdrawalDecisionAmountState();
        document.getElementById('withdrawalDecisionReference').value = '';
        const minutesSelect = document.getElementById('withdrawalDecisionMinutesId');
        if (minutesSelect) minutesSelect.value = '';
        syncWithdrawalDecisionReferenceMode();
        if (isAdminMemberRuntimeModuleEnabled('minutes')) fetchWithdrawalGeneralAssemblyMinutes(false);
    }
    if (action === 'payment') {
        const previous=withdrawalPaymentStore(proxyWithdrawalOwner())?.read().entry;
        document.getElementById('withdrawalPaymentDate').value = previous?.date||today;
        document.getElementById('withdrawalPaymentDate').min = workflow?.decision_meeting_date || '';
    }

    const modalEl = document.getElementById('withdrawalWorkflowModal');
    applyAdminMemberModalLayer(modalEl);
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
}

async function submitWithdrawalWorkflow() {
    const owner = proxyWithdrawalOwner();
    const action = document.getElementById('withdrawalWorkflowAction').value;
    const applicationId = document.getElementById('withdrawalWorkflowApplicationId').value;
    const withdrawalId = document.getElementById('withdrawalWorkflowId').value;
    const feedback = document.getElementById('withdrawalWorkflowFeedback');
    const submitButton = document.getElementById('withdrawalWorkflowSubmit');
    if(action==='payment_correction')return submitWithdrawalDateCorrection();
    if(action==='payment')return submitWithdrawalPaymentRecord(document.getElementById('withdrawalWorkflowApplicationId').value,
        document.getElementById('withdrawalWorkflowId').value);
    if(!owner || submitButton.disabled || !['effect','decision'].includes(action))return;
    const modal = document.getElementById('withdrawalWorkflowModal');
    const visit = withdrawalPaymentVisit;
    const current=()=>owner===proxyWithdrawalOwner() && visit===withdrawalPaymentVisit && modal.classList.contains('show');
    const facts={application: action==='effect'?applicationId:withdrawalId,decision:'withdraw_'+action};
    const pending=applicationApprovalRecovery(owner).read().entry;
    let payload = {};

    if (!pending && action === 'effect') {
        const date = document.getElementById('withdrawalEffectiveDate').value;
        if (!date) return myAlert('탈퇴 효력일을 입력해주세요.', 'warning');
        payload = {date};
    } else if (!pending && action === 'decision') {
        const date = document.getElementById('withdrawalMeetingDate').value;
        const amountRaw = ERPNumberInput.raw(document.getElementById('withdrawalDecisionAmount').value);
        const amount = Number(amountRaw);
        const baseline = getWithdrawalDecisionBaselineAmount();
        const calculationNote = document.getElementById('withdrawalDecisionCalculationNote').value.trim();
        const minutesDocId = isAdminMemberRuntimeModuleEnabled('minutes')
            ? String(document.getElementById('withdrawalDecisionMinutesId')?.value || '').trim()
            : '';
        const reference = document.getElementById('withdrawalDecisionReference').value.trim();
        if (!date) return myAlert('총회 의결일을 입력해주세요.', 'warning');
        if (amountRaw === '' || !Number.isFinite(amount) || !Number.isInteger(amount) || amount < 0) {
            return myAlert('총회가 확정한 반환액을 0원 이상의 정수로 입력해주세요.', 'warning');
        }
        if (amount !== baseline && !calculationNote) {
            return myAlert('탈퇴 시점 출자금과 다른 금액을 확정한 결산·지분 산정 근거를 입력해주세요.', 'warning');
        }
        if (!minutesDocId && !reference) return myAlert('총회 의사록을 선택하거나 의결 근거를 입력해주세요.', 'warning');
        payload={date,amount,reference:reference||null,minutes:minutesDocId||null,note:calculationNote||null};
    }

    submitButton.disabled = true;
    feedback.classList.add('d-none');
    try {
        const result=await runApplicationApproval(owner,pending?undefined:facts,payload);
        if(!current()||!result)return;
        if(result.state==='saved' && result.entry?.application===facts.application && result.entry?.decision===facts.decision){
            bootstrap.Modal.getOrCreateInstance(modal).hide();
            myAlert(result.message,'success');
        } else {
            feedback.textContent=result.message;
            feedback.classList.remove('d-none');
        }
    } finally {
        if(current()){
            submitButton.disabled=false;
            submitButton.textContent=applicationApprovalRecovery(owner).read().entry?'처리 결과 확인'
                :action==='effect'?'탈퇴 효력 확정':'반환액 확정';
        }
    }
}

// 5. 승인/반려 실행 (핵심)
async function processApp(appId, action, type, amount) {
    const owner=proxyWithdrawalOwner();
    if (!owner || applicationApprovalBusy?.owner===owner) return;
    if (applicationApprovalRecovery(owner).read().entry) return runApplicationApproval(owner);
    const app=g_apps.find(row=>String(row.id)===String(appId) && row.status==='pending');
    if (!app) return;
    type=app.type;
    amount=app.amount;
    let msg = "";
    if (action === 'reject') {
        msg = "이 신청을 반려하시겠습니까?";
    } else {
        // 승인 시 안내 메시지
        if (type === 'extra') msg = `[추가 출자] ${Number(amount).toLocaleString()}원 입금을 확인하셨습니까?\n승인 시 출자금 원장에 '입금' 기록됩니다.`;
        else if (type === 'reduction') msg = `[감자] 총회 승인과 ${Number(amount).toLocaleString()}원 반환금 지급을 모두 완료하셨습니까?\n처리 시 출자금 원장에 '차감(-)' 기록됩니다.`;
        else if (type === 'withdraw') return myAlert('탈퇴는 탈퇴 효력 처리 → 총회 의결 → 환급 지급 순서로 처리해주세요.', 'warning');
        else if (type === 'rejoin') msg = `[재가입] ${Number(amount).toLocaleString()}원 새 출자 약정으로 승인하시겠습니까?\n승인 후 실제 출자금 납입을 확인하면 정조합원으로 전환됩니다.`;
        else msg = "이 신청을 승인 처리하시겠습니까?";
    }

    const seen={expected_amount:String(app.amount??''),expected_type:app.type,expected_updated_at:app.updated_at??null};
    const application=String(app.id);
    myConfirm(msg, function () {
        if(owner!==proxyWithdrawalOwner())return;
        // Reloading the list creates new objects. Compare the same facts the
        // locked writer checks, not the old object's identity.
        const latest=g_apps.find(row=>String(row.id)===application&&row.status==='pending');
        if(!latest||latest.type!==seen.expected_type||String(latest.amount??'')!==seen.expected_amount
            ||(latest.updated_at??null)!==seen.expected_updated_at) {
            myAlert('신청 내용이 바뀌었습니다. 최신 내용을 다시 확인해 주세요.','warning');
            return;
        }
        void runApplicationApproval(owner,{application,decision:action},seen);
    });
} // End of processApp

function setApplicationRejectionFeedback(message) {
    const feedbackEl = document.getElementById('applicationRejectionFeedback');
    if (!feedbackEl) return;
    const safeMessage = String(message || '').trim();
    feedbackEl.textContent = safeMessage;
    feedbackEl.classList.toggle('d-none', !safeMessage);
} // End of setApplicationRejectionFeedback

function setApplicationRejectionBusy(isBusy) {
    g_application_rejection_in_flight = Boolean(isBusy);
    const submitButton = document.getElementById('applicationRejectionSubmitButton');
    const cancelButton = document.getElementById('applicationRejectionCancelButton');
    if (submitButton) {
        submitButton.disabled = g_application_rejection_in_flight;
        const owner=proxyWithdrawalOwner();
        submitButton.textContent = g_application_rejection_in_flight ? '처리 중...'
            : owner&&applicationApprovalRecovery(owner).read().entry ? '처리 결과 확인' : '미승인 처리';
    }
    if (cancelButton) cancelButton.disabled = g_application_rejection_in_flight;
} // End of setApplicationRejectionBusy

function syncApplicationRejectionReasonUI() {
    const selected = document.querySelector('input[name="applicationRejectionReason"]:checked');
    const customWrap = document.getElementById('applicationRejectionCustomWrap');
    const customText = document.getElementById('applicationRejectionCustomText');
    const isCustom = selected?.value === 'custom';
    if (customWrap) customWrap.classList.toggle('d-none', !isCustom);
    if (customText) {
        customText.disabled = !isCustom;
        if (!isCustom) customText.value = '';
        if (isCustom) requestAnimationFrame(function () { customText.focus(); });
    }
    setApplicationRejectionFeedback('');
} // End of syncApplicationRejectionReasonUI

function openApplicationRejectionModal(appId, appType) {
    const safeAppId = Number(appId || 0);
    const safeAppType = String(appType || '').trim();
    if (!Number.isInteger(safeAppId) || safeAppId <= 0) {
        myAlert('신청 정보를 확인할 수 없습니다.', 'error');
        return;
    }
    if (!['extra', 'reduction', 'withdraw', 'rejoin'].includes(safeAppType)) {
        myAlert('이 신청은 미승인 사유 처리 대상이 아닙니다.', 'error');
        return;
    }

    g_application_rejection_context = { appId: safeAppId, appType: safeAppType };
    document.querySelectorAll('input[name="applicationRejectionReason"]').forEach(function (input) {
        input.checked = false;
    });
    const customText = document.getElementById('applicationRejectionCustomText');
    if (customText) customText.value = '';
    syncApplicationRejectionReasonUI();
    setApplicationRejectionBusy(false);

    const modalEl = document.getElementById('applicationRejectionModal');
    if (!modalEl) return;
    modalEl.addEventListener('shown.bs.modal', function () {
        document.getElementById('application-rejection-duplicate')?.focus();
    }, { once: true });
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
} // End of openApplicationRejectionModal

function getApplicationRejectionErrorMessage(error) {
    const raw = String(error?.message || error || '').trim();
    if (raw.includes('APPLICATION_REJECTION_REASON_REQUIRED')) return '미승인 사유를 선택해 주세요.';
    if (raw.includes('APPLICATION_REJECTION_CUSTOM_REASON_REQUIRED')) return '직접 입력할 미승인 사유를 작성해 주세요.';
    if (raw.includes('APPLICATION_REJECTION_REASON_TOO_LONG')) return '미승인 사유는 500자 이하로 입력해 주세요.';
    if (raw.includes('APPLICATION_REJECTION_REASON_INVALID')) return '미승인 사유 선택값을 확인해 주세요.';
    if (raw.includes('APPLICATION_REJECTION_ADMIN_REQUIRED')) return '조합 관리자만 신청을 미승인 처리할 수 있습니다.';
    if (raw.includes('APPLICATION_NOT_PENDING')) return '이미 처리되었거나 미승인 처리할 수 없는 신청입니다.';
    if (raw.includes('APPLICATION_NOT_FOUND_OR_FORBIDDEN')) return '신청을 찾을 수 없거나 처리 권한이 없습니다.';
    return raw || '미승인 처리 중 오류가 발생했습니다.';
} // End of getApplicationRejectionErrorMessage

function closeApplicationRejectionModalThen(callback) {
    const modalEl = document.getElementById('applicationRejectionModal');
    if (!modalEl) {
        callback();
        return;
    }
    modalEl.addEventListener('hidden.bs.modal', callback, { once: true });
    moveFocusOutsideModal(modalEl);
    const modalInstance = bootstrap.Modal.getInstance(modalEl) || bootstrap.Modal.getOrCreateInstance(modalEl);
    modalInstance.hide();
} // End of closeApplicationRejectionModalThen

async function submitApplicationRejection() {
    const owner = proxyWithdrawalOwner();
    if (!owner || g_application_rejection_in_flight) return;
    const context = g_application_rejection_context;
    if(!context)return;
    const pending=applicationApprovalRecovery(owner).read().entry;
    const current=()=>owner===proxyWithdrawalOwner()&&context===g_application_rejection_context
        &&document.getElementById('applicationRejectionModal').classList.contains('show');
    const selected = document.querySelector('input[name="applicationRejectionReason"]:checked');
    const reasonCode = String(selected?.value || '').trim();
    const customReason = String(document.getElementById('applicationRejectionCustomText')?.value || '').trim();

    if (!pending && !reasonCode) {
        setApplicationRejectionFeedback('미승인 사유를 선택해 주세요.');
        return;
    }
    if (!pending && reasonCode === 'custom' && !customReason) {
        setApplicationRejectionFeedback('직접 입력할 미승인 사유를 작성해 주세요.');
        document.getElementById('applicationRejectionCustomText')?.focus();
        return;
    }
    if (!pending && customReason.length > 500) {
        setApplicationRejectionFeedback('미승인 사유는 500자 이하로 입력해 주세요.');
        return;
    }

    setApplicationRejectionFeedback('');
    setApplicationRejectionBusy(true);

    try {
        const facts={application:String(context.appId),decision:'reject_reason'};
        const result=await runApplicationApproval(owner,pending?undefined:facts,
            {reason_code:reasonCode,reason_detail:reasonCode==='custom'?customReason:null});
        if(!current()||!result)return;
        if(result.state==='saved' && result.entry?.application===facts.application && result.entry?.decision===facts.decision){
            g_application_rejection_context = null;
            closeApplicationRejectionModalThen(()=>{if(owner===proxyWithdrawalOwner())myAlert(result.message,'success');});
        }else setApplicationRejectionFeedback(result.error?getApplicationRejectionErrorMessage(result.error):result.message);
    } finally {
        if(context===g_application_rejection_context || !g_application_rejection_context)setApplicationRejectionBusy(false);
    }
} // End of submitApplicationRejection

// 6. 뱃지 업데이트 (대시보드/사이드바/유형 탭)
function updateAppBadges(pendingCountOverride = null) {
    const pendingCount = (typeof pendingCountOverride === 'number')
        ? pendingCountOverride
        : g_apps.filter(a => a.status === 'pending').length;

    // 대시보드 카드
    const dashEl = document.getElementById('dash-app-pending');
    if(dashEl) dashEl.innerText = pendingCount + '건';

    // 사이드바 뱃지
    const sideEl = document.getElementById('sidebar-app-badge');
    if(sideEl) {
        sideEl.innerText = pendingCount;
        if(pendingCount > 0) sideEl.classList.remove('hidden');
        else sideEl.classList.add('hidden');
    }

    updateAppTypeCounts(applicationListRequest?.phase === 'ready' && isCurrentApplicationListRead(applicationListRequest));
} // End of updateAppBadges

function updateAppTypeCounts(ready) {
    const setTypeCount = (id, count, complete=true) => {
        const el = document.getElementById(id);
        if (el) el.innerText = ready && complete ? count : '—';
    };
    const complete = applicationListRequest?.exitState==='ready';
    setTypeCount('app-type-extra-count', g_apps.filter(a => a.type === 'extra' && isApplicationWorkPending(a)).length);
    setTypeCount('app-type-governance-count', g_apps.filter(a => ['reduction', 'withdraw', 'rejoin'].includes(a.type) && isApplicationWorkPending(a)).length,complete);
    setTypeCount('app-type-all-count', g_apps.filter(isApplicationWorkPending).length,complete);
}

// ================================================================
// [신규 기능] 대리 접수 (Proxy)
// ================================================================

let g_proxy_capital_rules = null;
let g_proxy_capital_revision = 0;
let g_proxy_capital_error = false;
let g_proxy_submit_busy = false;
let g_proxy_search_revision = 0;
let g_proxy_search_pending = false;
let g_proxy_selected_member = null;
let g_proxy_withdrawal_receipt = null;

function resetProxyMemberSearch() {
    ++g_proxy_search_revision;
    g_proxy_search_pending = false;
    g_proxy_selected_member = null;
    ['proxy-member-name', 'proxy-member-uid', 'proxy-member-id'].forEach(id => { document.getElementById(id).value = ''; });
    document.getElementById('proxy-search-results')?.replaceChildren();
    const status = document.getElementById('proxy-search-status');
    if (status) status.textContent = '';
    syncProxyApplicationFields();
}

document.getElementById('proxyModal')?.addEventListener('hide.bs.modal', () => {
    resetProxyMemberSearch();
    g_proxy_withdrawal_receipt = null;
    ++g_proxy_capital_revision;
});

function selectProxyMember(member, keyword, revision) {
    if (g_proxy_submit_busy || g_proxy_search_pending || revision !== g_proxy_search_revision
        || document.getElementById('proxy-keyword').value.trim() !== keyword) return;
    g_proxy_selected_member = { ...member, keyword };
    document.getElementById('proxy-member-name').value = `${member.name || '이름 미입력'}${member.member_id ? ` (${member.member_id})` : ''}`;
    document.getElementById('proxy-member-uid').value = member.id;
    document.getElementById('proxy-member-id').value = member.member_id || '';
    document.getElementById('proxy-search-status').textContent = '신청자를 선택했습니다.';
    document.querySelectorAll('#proxy-search-results button').forEach(button => {
        button.classList.toggle('active', button.dataset.memberId === String(member.id));
        button.setAttribute('aria-pressed', String(button.dataset.memberId === String(member.id)));
    });
    syncProxyApplicationFields();
}

function hasSelectedProxyMember() {
    return !g_proxy_search_pending && !!g_proxy_selected_member
        && g_proxy_selected_member.keyword === document.getElementById('proxy-keyword').value.trim()
        && String(g_proxy_selected_member.id) === document.getElementById('proxy-member-uid').value;
}

async function loadProxyCapitalRules() {
    const requestRevision = ++g_proxy_capital_revision;
    g_proxy_capital_error = false;
    try {
        const rules = await window.CoopMemberCapital.load(_supabase, true);
        if (requestRevision !== g_proxy_capital_revision) return null;
        g_proxy_capital_rules = rules;
        syncProxyApplicationFields();
        return rules;
    } catch (error) {
        if (requestRevision !== g_proxy_capital_revision) return null;
        g_proxy_capital_rules = null;
        g_proxy_capital_error = true;
        syncProxyApplicationFields();
        throw error;
    }
}

async function openProxyModal() {
    if (g_proxy_submit_busy) return;
    g_proxy_capital_rules = null;
    g_proxy_capital_error = false;
    document.getElementById('proxy-keyword').value = '';
    document.getElementById('proxy-member-name').value = '';
    document.getElementById('proxy-member-uid').value = '';
    document.getElementById('proxy-member-id').value = '';
    document.getElementById('proxy-type').value = 'extra';
    document.getElementById('proxy-amount').value = '';
    document.getElementById('proxy-reason').value = '';
    resetProxyMemberSearch();
    new bootstrap.Modal(document.getElementById('proxyModal')).show();
    try { await loadProxyCapitalRules(); }
    catch (_) {
        const hint = document.getElementById('proxy-capital-guidance');
        if (hint) hint.textContent = '출자 기준을 불러오지 못했습니다. 창을 닫고 다시 열어주세요.';
    }
}

function syncProxyApplicationFields() {
    const typeEl = document.getElementById('proxy-type');
    const amountEl = document.getElementById('proxy-amount');
    const amountFieldEl = document.getElementById('proxy-amount-field');
    const withdrawNoteEl = document.getElementById('proxy-withdraw-note');
    if (!typeEl || !amountEl || !amountFieldEl || !withdrawNoteEl) return;

    const isWithdrawal = typeEl.value === 'withdraw';
    amountFieldEl.classList.toggle('d-none', isWithdrawal);
    withdrawNoteEl.classList.toggle('d-none', !isWithdrawal);
    amountEl.disabled = isWithdrawal || !g_proxy_capital_rules || g_proxy_submit_busy;
    if (isWithdrawal) amountEl.value = '';
    const submitButton = document.getElementById('proxy-submit');
    if (submitButton) submitButton.disabled = g_proxy_submit_busy || !hasSelectedProxyMember() || (!isWithdrawal && !g_proxy_capital_rules);
    ['proxy-keyword', 'proxy-search', 'proxy-type', 'proxy-reason'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.disabled = g_proxy_submit_busy;
    });
    document.querySelectorAll('#proxy-search-results button').forEach(button => { button.disabled = g_proxy_submit_busy; });
    const guidance = document.getElementById('proxy-capital-guidance');
    if (g_proxy_capital_rules) {
        window.CoopMemberCapital.applyInput(amountEl, g_proxy_capital_rules, false);
        if (guidance) guidance.textContent = `${g_proxy_capital_rules.unit.toLocaleString()}원 단위로 입력해주세요.`
            + (typeEl.value === 'reduction' ? ` 감자 후 출자금은 최소 ${g_proxy_capital_rules.minimum.toLocaleString()}원 이상이어야 합니다.` : '');
    } else if (guidance) {
        guidance.textContent = g_proxy_capital_error
            ? '출자 기준을 불러오지 못했습니다. 창을 닫고 다시 열어주세요.'
            : '출자 기준을 불러오는 중입니다.';
    }
} // End of syncProxyApplicationFields

// 멤버 검색
async function searchProxyMember() {
    if (g_proxy_submit_busy) return;
    const key = document.getElementById('proxy-keyword').value.trim();
    resetProxyMemberSearch();
    if(key.length < 2) return myAlert("검색어를 2글자 이상 입력하세요.", 'warning');
    const safeKey = sanitizeOrKeyword(key);
    if (!safeKey) return myAlert("검색어를 다시 입력하세요.", 'warning');

    const revision = g_proxy_search_revision;
    g_proxy_search_pending = true;
    const status = document.getElementById('proxy-search-status');
    const results = document.getElementById('proxy-search-results');
    status.textContent = '검색 중…';
    try {
    const { data, error } = await scopeAdminTenant(_supabase
        .from('coop_members')
        .select('id, name, member_id'))
        .or(`name.eq.${safeKey},member_id.eq.${safeKey},phone.eq.${safeKey}`)
        .order('name', { ascending: true })
        .order('member_id', { ascending: true })
        .limit(21);
    if (revision !== g_proxy_search_revision || document.getElementById('proxy-keyword').value.trim() !== key) return;
    if (error) throw error;
    const members = Array.isArray(data) ? data.filter(member => member.id) : [];
    status.textContent = members.length > 20 ? '결과가 많습니다. 조합원 번호나 전화번호로 다시 검색해 주세요.'
        : members.length ? '신청할 사람을 선택해 주세요.' : '검색 결과가 없습니다. 이름 또는 번호를 확인해 주세요.';
    members.slice(0, 20).forEach(member => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'list-group-item list-group-item-action';
        button.dataset.memberId = String(member.id);
        button.textContent = `${member.name || '이름 미입력'} · ${member.member_id || '조합원 번호 미등록'}`;
        button.setAttribute('aria-pressed', 'false');
        button.onclick = () => selectProxyMember(member, key, revision);
        results.append(button);
    });
    } catch (_) {
        if (revision !== g_proxy_search_revision || document.getElementById('proxy-keyword').value.trim() !== key) return;
        status.textContent = '검색하지 못했습니다. 다시 검색해 주세요.';
    } finally {
        if (revision === g_proxy_search_revision) {
            g_proxy_search_pending = false;
            syncProxyApplicationFields();
        }
    }
}

// 대리 등록 실행
async function submitProxyData() {
    const refreshOwner = memberDetailOwner();
    if (g_proxy_submit_busy) return;
    const uid = document.getElementById('proxy-member-uid').value;
    const mid = document.getElementById('proxy-member-id').value; // 텍스트 ID
    const nameStr = document.getElementById('proxy-member-name').value.split(' (')[0]; // 이름만 추출
    const type = document.getElementById('proxy-type').value;
    const rawAmount = ERPNumberInput.raw(document.getElementById('proxy-amount').value);
    const amount = type === 'withdraw' ? 0 : Number(rawAmount || 0);
    const reason = document.getElementById('proxy-reason').value;

    if (!uid || !hasSelectedProxyMember()) return myAlert("검색 결과에서 신청자를 선택해주세요.", 'warning');
    if (type !== 'withdraw' && amount <= 0) return myAlert("금액을 입력해주세요.", 'warning');
    if (type === 'withdraw' ? !reason.trim() : !reason) return myAlert("비고란에 접수 사유(전화 등)를 입력해주세요.", 'warning');
    const coop = g_adminMemberRuntime?.coop_id;
    if (type === 'withdraw' && (!proxyWithdrawalOwner() || !coop)) return;

    g_proxy_submit_busy = true;
    syncProxyApplicationFields();
    showLoading(true);
    let rules = null;
    try {
      if (type !== 'withdraw') {
        rules = await loadProxyCapitalRules();
        if (!rules) return;
        if (!window.CoopMemberCapital.valid(amount, rules, false)) {
          return myAlert(`금액은 ${rules.unit.toLocaleString()}원 이상, ${rules.unit.toLocaleString()}원 단위의 정수로 입력해주세요.`, 'warning');
        }
      }
      let error;
      if (type === 'withdraw') {
        const scope = JSON.stringify([refreshOwner, coop, uid, reason.trim()]);
        if (g_proxy_withdrawal_receipt?.scope !== scope) {
          g_proxy_withdrawal_receipt = { scope, key: crypto.randomUUID() };
        }
        const result = await _supabase.rpc('register_member_proxy_withdrawal', {
          p_member_profile_id: uid, p_reason: reason.trim(), p_receipt_key: g_proxy_withdrawal_receipt.key, p_expected_coop: coop
        });
        if (refreshOwner !== proxyWithdrawalOwner() || !document.getElementById('proxyModal')?.classList.contains('show')) return;
        error = result.error;
        if (!error && !/^\d+$/.test(result.data?.application_id || '')) throw new Error('PROXY_WITHDRAWAL_UNCONFIRMED');
      } else {
        // 기존 서버 권한·현재 조합·좌단위·감자 잔액 검사를 그대로 사용한다.
        ({ error } = await _supabase.from('coop_applications').insert(await withAdminTenantPayload({
          member_uid: uid, member_id: mid, name: nameStr, type, amount, reason: '[대리접수] ' + reason, status: 'pending'
        })));
      }

      if (error) {
        if (error.message === 'PROXY_WITHDRAWAL_ALREADY_PENDING') {
          myAlert('이미 대기 중인 탈퇴 신청이 있습니다. 업무 신청 목록을 확인해 주세요.', 'warning');
        } else if (error.code==='23505' && [error.message,error.details].some(value=>String(value||'').includes('coop_applications_one_pending_capital_kind'))) {
          myAlert('이미 같은 유형의 신청이 접수되어 있습니다. 업무 신청 목록을 확인해 주세요.', 'warning');
          void refreshApplicationsAfterConfirmedChange(refreshOwner);
        } else if (error.message === 'PROXY_WITHDRAWAL_MEMBER_REQUIRED') {
          myAlert('다른 정상 조합원의 탈퇴만 대리 접수할 수 있습니다.', 'warning');
        } else if (error.message === 'PROXY_WITHDRAWAL_REASON_REQUIRED') {
          myAlert('접수 사유를 1~1,000자로 입력해 주세요.', 'warning');
        } else if (error.code === 'PGRST202' && type === 'withdraw') {
          myAlert('대리접수 기능을 아직 사용할 수 없습니다. 입력을 보관하고 잠시 뒤 다시 시도해 주세요.', 'warning');
        } else if (window.CoopMemberCapital.errorMessage(error)) {
          myAlert(window.CoopMemberCapital.errorMessage(error), 'warning');
        } else if (error.message === 'CAPITAL_AMOUNT_INVALID' && rules) {
          myAlert(`금액은 ${rules.unit.toLocaleString()}원 단위로 입력해주세요. 출자 기준이 변경되었다면 창을 다시 열어 확인해주세요.`, 'warning');
        } else if (error.message === 'CAPITAL_MINIMUM_BALANCE_REQUIRED' && rules) {
          myAlert(`감자 후 출자금은 최소 ${rules.minimum.toLocaleString()}원 이상 남아 있어야 합니다. 전액 반환을 원하시면 탈퇴 신청을 선택해주세요.`, 'warning');
        } else if (error.code === '42501') {
          myAlert('이 조합의 신청을 접수할 권한이 없습니다.', 'error');
        } else {
          myAlert('접수하지 못했습니다. 입력 내용을 확인하고 다시 시도해주세요.', 'error');
        }
      } else {
        myAlert("접수되었습니다.\n목록에서 확인 후 승인 처리해주세요.");
        bootstrap.Modal.getInstance(document.getElementById('proxyModal')).hide();
        void refreshApplicationsAfterConfirmedChange(refreshOwner);
      }
    } catch (_) {
      if (type === 'withdraw' && (refreshOwner !== proxyWithdrawalOwner()
          || !document.getElementById('proxyModal')?.classList.contains('show'))) return;
      myAlert(rules || type === 'withdraw'
        ? '접수 결과를 확인하지 못했습니다. 업무 신청 목록을 확인하거나 이 창에서 같은 내용으로 다시 시도해 주세요.'
        : '출자 기준을 불러오지 못했습니다. 창을 다시 열어 확인해주세요.', 'error');
    } finally {
      g_proxy_submit_busy = false;
      showLoading(false);
      syncProxyApplicationFields();
    }
}



async function loadOfficialSignatures() {
    const body = document.getElementById('officialSignBody');
    if (!body) return;
    body.innerHTML = '<tr><td colspan="6" class="text-center text-muted">로딩 중...</td></tr>';

    const { data: officials, error } = await scopeAdminTenant(_supabase
        .from('coop_officials')
        .select('id, member_id, role, category, seal_url, status'));

    if (error || !Array.isArray(officials)) {
        body.innerHTML = '<tr><td colspan="6" class="text-center text-muted">임원 정보를 불러오지 못했습니다.</td></tr>';
        myAlert('임원 목록 로드 실패: ' + (error?.message || 'Unknown error'), 'error');
        return;
    }

    // Default to active officials to avoid duplicate rows for expired terms.
    const filtered = officials.filter(o => !('status' in o) || !o.status || o.status === 'active');

    const memberIds = [...new Set(filtered.map(o => o.member_id).filter(Boolean))];
    let nameMap = {};
    if (memberIds.length > 0) {
        const { data: members } = await scopeAdminTenant(_supabase
            .from('coop_members')
            .select('member_id, name')
            .in('member_id', memberIds));
        if (Array.isArray(members)) {
            members.forEach(m => { nameMap[m.member_id] = m.name; });
        }
    }

    // Group by member_id so one signature can be reused across multiple rows (roles/terms).
    const groups = {};
    const groupKeys = [];
    filtered.forEach(o => {
        const rawMemberId = o.member_id ? String(o.member_id) : '';
        const keyBase = rawMemberId || String(o.id);
        const key = (rawMemberId ? 'm_' : 'o_') + keyBase.replace(/[^a-zA-Z0-9_-]/g, '_');

        if (!groups[key]) {
            groups[key] = {
                key,
                member_id: rawMemberId,
                officialIds: [],
                roles: new Set(),
                categories: new Set(),
                seal_url: null
            };
            groupKeys.push(key);
        }
        groups[key].officialIds.push(o.id);
        if (o.role) groups[key].roles.add(String(o.role));
        if (o.category) groups[key].categories.add(String(o.category));
        if (o.seal_url) groups[key].seal_url = o.seal_url;
    });

    // Expose to upload handler
    window.__officialSignGroups = groups;

    const rows = groupKeys.map(k => {
        const g = groups[k];
        const name = escapeHtml(nameMap[g.member_id] || g.member_id || '-');

        const categories = Array.from(g.categories);
        const hasDelegate = categories.some(c => String(c).toLowerCase() === 'delegate');
        const hasExec = categories.some(c => String(c).toLowerCase() === 'executive');
        const hasElection = categories.some(c => String(c).toLowerCase() === 'election_comm');
        const categoryParts = [];
        if (hasExec) categoryParts.push('임원');
        if (hasDelegate) categoryParts.push('대의원');
        if (hasElection) categoryParts.push('선거관리');
        const categoryLabel = categoryParts.length ? categoryParts.join('/') : '임원';

        const role = escapeHtml(Array.from(g.roles).filter(Boolean).join(', '));
        const sealStatus = g.seal_url ? '<span class="badge bg-success">등록됨</span>' : '<span class="badge bg-secondary">없음</span>';
        return `
            <tr>
                <td>${name}</td>
                <td>${categoryLabel}</td>
                <td>${role || '-'}</td>
                <td>${sealStatus}</td>
                <td>
                    <input type="file" id="seal-file-${g.key}" accept="image/*" class="form-control form-control-sm">
                </td>
                <td>
                    <button class="btn btn-sm btn-primary" onclick="uploadOfficialSeal('${g.key}')">업로드</button>
                </td>
            </tr>
        `;
    });

    body.innerHTML = rows.length ? rows.join('') : '<tr><td colspan="6" class="text-center text-muted">등록된 임원이 없습니다.</td></tr>';
}

async function uploadOfficialSeal(groupKey) {
    const group = (window.__officialSignGroups && window.__officialSignGroups[groupKey]) ? window.__officialSignGroups[groupKey] : null;
    if (!group) {
        myAlert('대상 정보를 찾을 수 없습니다. 새로고침 후 다시 시도해주세요.', 'warning');
        return;
    }

    const input = document.getElementById(`seal-file-${groupKey}`);
    if (!input || !input.files || input.files.length === 0) {
        myAlert('업로드할 이미지 파일을 선택해주세요.', 'warning');
        return;
    }
    const file = input.files[0];
    if (!file.type.startsWith('image/')) {
        myAlert('이미지 파일만 업로드할 수 있습니다.', 'warning');
        return;
    }

	    const ext = file.name.includes('.') ? file.name.split('.').pop().toLowerCase() : 'png';
	    const memberSafe = String(group.member_id || groupKey).replace(/[^a-zA-Z0-9_-]/g, '_');
        const sealCoop = String(await getAdminMemberCoopId() || '').trim();
        if (!sealCoop) { myAlert('조합 정보를 확인한 뒤 다시 시도해주세요.', 'warning'); return; }
	    const fileName = `official_seals/${sealCoop}/${memberSafe}/${Date.now()}.${ext}`;

    const { error: uploadError } = await _supabase
        .storage
        .from('attachments')
        .upload(fileName, file, { upsert: true, contentType: file.type });

    if (uploadError) {
        myAlert('업로드 실패: ' + uploadError.message, 'error');
        return;
    }

    let updateError = null;
    if (group.member_id) {
        ({ error: updateError } = await scopeAdminTenant(_supabase
            .from('coop_officials')
            .update({ seal_url: fileName })
            .eq('member_id', group.member_id)));
    } else if (Array.isArray(group.officialIds) && group.officialIds.length > 0) {
        ({ error: updateError } = await scopeAdminTenant(_supabase
            .from('coop_officials')
            .update({ seal_url: fileName })
            .in('id', group.officialIds)));
    } else {
        updateError = { message: 'missing official ids' };
    }

    if (updateError) {
        myAlert('저장 실패: ' + updateError.message, 'error');
        return;
    }

    myAlert('서명 이미지가 등록되었습니다.');
    loadOfficialSignatures();
}
