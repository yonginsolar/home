/*
Version: v1.0.14
Change: 2026-12-19 - 공개된 조합별 이용약관 페이지로 통일.
*/
// footer.js
if (typeof window !== 'undefined' && typeof window.showAlert !== 'function') {
  window.showAlert = (message) => {
    const overlay = document.createElement('div');
    overlay.style.position = 'fixed';
    overlay.style.inset = '0';
    overlay.style.background = 'rgba(0,0,0,0.45)';
    overlay.style.display = 'flex';
    overlay.style.alignItems = 'center';
    overlay.style.justifyContent = 'center';
    overlay.style.zIndex = '9999';

    const box = document.createElement('div');
    box.style.background = '#fff';
    box.style.borderRadius = '10px';
    box.style.maxWidth = '90%';
    box.style.minWidth = '260px';
    box.style.padding = '18px 20px';
    box.style.boxShadow = '0 10px 30px rgba(0,0,0,0.2)';

    const msg = document.createElement('div');
    msg.style.whiteSpace = 'pre-line';
    msg.style.color = '#111827';
    msg.style.fontSize = '14px';
    msg.style.lineHeight = '1.5';
    msg.textContent = String(message ?? '');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '확인';
    btn.style.marginTop = '14px';
    btn.style.padding = '8px 16px';
    btn.style.border = '1px solid #e5e7eb';
    btn.style.borderRadius = '8px';
    btn.style.background = '#111827';
    btn.style.color = '#fff';
    btn.style.cursor = 'pointer';

    const close = () => overlay.remove();
    btn.addEventListener('click', close);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close();
    });

    box.appendChild(msg);
    box.appendChild(btn);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
  };
}

window.loadFooterSiteLegalStatus = async function loadFooterSiteLegalStatus() {
  const policyLinks = document.getElementById('footer-policy-links');
  const termsRow = document.getElementById('footer-terms-row');
  const privacyRow = document.getElementById('footer-privacy-row');
  const patchRow = document.getElementById('footer-patch-row');
  const mainPolicy=['yonginsolar.kr','www.yonginsolar.kr','localhost','127.0.0.1'].includes(window.location.hostname)||window.location.protocol==='file:';
  try {
    const client = window._client || window._supabase;
    let data;
    if (client) {
      const result = await client.rpc('get_public_site_legal_status');
      if (result.error) throw result.error;
      data = result.data;
    } else {
      // The public introduction has no login client. Only read the two publication flags.
      const response = await fetch('https://ifdqlwxgqgsvnawmhlfc.supabase.co/rest/v1/rpc/get_public_site_legal_status', {
        method: 'POST', credentials: 'omit', cache: 'no-store', body: '{}',
        headers: { 'Content-Type': 'application/json', apikey: 'sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h',
          'x-public-host': window.CoopRouteGuard?.getPublicRuntimeHost?.(location) || location.hostname },
        signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) throw Error('PUBLIC_POLICY_STATUS');
      data = await response.json();
    }
    const hasTerms = data?.terms === true;
    const hasPrivacy = data?.privacy === true;
    if (termsRow) termsRow.hidden = !mainPolicy&&!hasTerms;
    if (privacyRow) privacyRow.hidden = !mainPolicy&&!hasPrivacy;
    if (patchRow) patchRow.hidden = !mainPolicy;
    if (policyLinks) policyLinks.hidden = !(mainPolicy||hasTerms||hasPrivacy);
    window.__PUBLIC_LEGAL_DOCS_ENABLED__ = mainPolicy||hasTerms||hasPrivacy;
  } catch (error) {
    console.warn('[footer] tenant legal status lookup failed:', error);
    if (termsRow) termsRow.hidden = !mainPolicy;
    if (privacyRow) privacyRow.hidden = !mainPolicy;
    if (patchRow) patchRow.hidden = !mainPolicy;
    if (policyLinks) policyLinks.hidden = !mainPolicy;
    window.__PUBLIC_LEGAL_DOCS_ENABLED__ = mainPolicy;
  }
};

window.applyFooterCoopName = function applyFooterCoopName(value) {
  const coopName = String(value || window.__PUBLIC_SITE_COOP_NAME__ || '').trim();
  if (!coopName) return;
  const nameEl = document.getElementById('footer-coop-name');
  const copyrightEl = document.getElementById('footer-copyright-name');
  if (nameEl) {
    nameEl.textContent = coopName;
    nameEl.classList.toggle('footer-wrap-name', coopName !== '용인모두의햇빛협동조합');
  }
  if (copyrightEl) copyrightEl.textContent = coopName;
};

window.applyFooterSiteProfile = function applyFooterSiteProfile(settings) {
  const coopName = String(settings?.coop_name || window.__PUBLIC_SITE_COOP_NAME__ || '').trim();
  const contactName = String(settings?.contact_name || '').trim();
  const contactRole = String(settings?.contact_role || '').trim();
  const phone = String(settings?.contact_phone || '').trim();
  const email = String(settings?.contact_email || '').trim();
  const address = String(settings?.contact_address || '').trim();
  const depositBank = String(settings?.member_capital_deposit_bank || '').trim();
  const depositAccount = String(settings?.member_capital_deposit_account || '').trim();
  const depositHolder = String(settings?.member_capital_deposit_holder || '').trim();
  const isSiteMemberProfile = String(settings?.runtime_profile || '') === 'site_member';
  const isOtherCoop = !!coopName && coopName !== '용인모두의햇빛협동조합';
  const useTenantLegalDocs = isSiteMemberProfile || isOtherCoop;
  const policyLinks = document.getElementById('footer-policy-links');
  window.__PUBLIC_LEGAL_DOCS_ENABLED__ = !useTenantLegalDocs;
  window.__PUBLIC_HOME_PATCH_NOTES_ENABLED__ = !useTenantLegalDocs;
  if (policyLinks) policyLinks.hidden = useTenantLegalDocs;
  if (useTenantLegalDocs) document.getElementById('patchNoteModal')?.remove();
  window.loadFooterSiteLegalStatus();
  if (coopName) window.applyFooterCoopName(coopName);

  const phoneSuffix = [contactRole, contactName].filter(Boolean).join(' ');
  const phoneEl = document.getElementById('footer-contact-phone');
  const emailEl = document.getElementById('footer-contact-email');
  const addressEl = document.getElementById('footer-contact-address');
  const depositRow = document.getElementById('footer-deposit-row');
  const depositEl = document.getElementById('footer-deposit-account');
  if (phoneEl && phone) phoneEl.textContent = phoneSuffix ? `${phone} (${phoneSuffix})` : phone;
  if (emailEl && email) emailEl.textContent = email;
  if (addressEl && address) addressEl.textContent = address;

  const hasDepositAccount = isSiteMemberProfile && !!(depositBank && depositAccount);
  if (depositEl && hasDepositAccount) {
    const holderSuffix = depositHolder ? ` (예금주: ${depositHolder})` : '';
    depositEl.textContent = `출자금 입금: ${depositBank} ${depositAccount}${holderSuffix}`;
  }
  if (depositRow) depositRow.hidden = !hasDepositAccount;

  if (isSiteMemberProfile || isOtherCoop) {
    const phoneRow = document.getElementById('footer-contact-phone-row');
    const emailRow = document.getElementById('footer-contact-email-row');
    const addressRow = document.getElementById('footer-contact-address-row');
    const pending = document.getElementById('footer-contact-pending');
    if (phoneRow) phoneRow.hidden = !phone;
    if (emailRow) emailRow.hidden = !email;
    if (addressRow) addressRow.hidden = !address;
    if (pending) pending.hidden = !!(phone || email || address);
  }
};

document.addEventListener("DOMContentLoaded", function() {
    
    // 1. 푸터 HTML
    const footerHtml = `
    <style>
      #footer .footer-top .footer-contact h3.footer-wrap-name {
        max-width: 100%;
        white-space: normal;
        word-break: keep-all;
        overflow-wrap: break-word;
        line-height: 1.4;
      }
    </style>
    <div class="footer-top">
      <div class="container">
        <div class="row">
          
          <div class="col-lg-3 col-md-6 footer-contact">
            <h3 id="footer-coop-name">용인모두의햇빛협동조합</h3>
            <p>
              햇빛은 누구에게나 공평합니다.<br>
              시민의 힘으로 만드는<br>
              깨끗한 에너지 세상.
            </p>
          </div>

          <div class="col-lg-2 col-md-6 footer-links">
        <h4>바로가기</h4>
            <ul>
              <li><i class="bi bi-chevron-right text-success"></i> <a href="index.html#hero">홈</a></li>
              <li><i class="bi bi-chevron-right text-success"></i> <a href="index.html#about">조합 소개</a></li>
              <li><i class="bi bi-chevron-right text-success"></i> <a href="index.html#progress">건립 현황</a></li>
              <li><i class="bi bi-chevron-right text-success"></i> <a href="index.html#contact">문의하기</a></li>
            </ul>
          </div>

          <div class="col-lg-3 col-md-6 footer-links" id="footer-policy-links" hidden>
            <h4>정보 및 정책</h4>
            <ul>
              <li id="footer-terms-row"><i class="bi bi-chevron-right text-success"></i> <a href="/terms.html">이용약관</a></li>
              <li id="footer-privacy-row"><i class="bi bi-chevron-right text-success"></i> <a href="privacy.html">개인정보 처리방침</a></li>
              <li id="footer-patch-row">
  <i class="bi bi-chevron-right text-success"></i> 
  <a href="javascript:void(0)" onclick="openPatchModal()">패치노트</a>
</li>
            </ul>
          </div>

<div class="col-lg-4 col-md-6 footer-newsletter">
            <h4>Contact Us</h4>
            <p class="mb-3">궁금한 점이 있으신가요? 언제든 연락주세요.</p>
            <div style="color:#ddd; font-size:14px; line-height:1.8;" id="footer-contact-details">
              <div id="footer-contact-address-row"><i class="bi bi-geo-alt me-2 text-success"></i> <span id="footer-contact-address">경기 용인시 처인구 남사읍 상동로 28</span></div>
              <div id="footer-contact-email-row"><i class="bi bi-envelope me-2 text-success"></i> <span id="footer-contact-email">yonginsolar@gmail.com</span></div>
              <div id="footer-contact-phone-row"><i class="bi bi-phone me-2 text-success"></i> <span id="footer-contact-phone">010-2513-5736 (사무국)</span></div>
              <div id="footer-deposit-row" hidden><i class="bi bi-bank me-2 text-success"></i> <span id="footer-deposit-account"></span></div>
              <div id="footer-contact-pending" hidden>공식 연락처를 준비하고 있습니다.</div>
            </div>
          </div>

        </div>
      </div>
    </div>

    <div class="container d-md-flex py-4">
      <div class="me-md-auto text-center text-md-start">
        <div class="copyright">
          &copy; Copyright <strong><span id="footer-copyright-name">용인모두의햇빛협동조합</span></strong>. All Rights Reserved
        </div>
        <div class="credits">
          Designed by <a href="https://bootstrapmade.com/">BootstrapMade</a>
        </div>
      </div>
 <!--
      <div class="social-links text-center text-md-right pt-3 pt-md-0">
        <a href="#" class="facebook"><i class="bi bi-facebook"></i></a>
        <a href="#" class="instagram"><i class="bi bi-instagram"></i></a>
        <a href="#" class="youtube"><i class="bi bi-youtube"></i></a>
      </div> 
-->
     </div>
    `;

    const footerElement = document.getElementById("footer");
    if (footerElement) {
        footerElement.innerHTML = footerHtml;
        // Public page settings may arrive later. Never leave the main
        // cooperative's hidden fallback contacts in another tenant's DOM.
        const tenantName=String(window.__PUBLIC_SITE_COOP_NAME__||'').trim();
        if(tenantName&&tenantName!=='용인모두의햇빛협동조합'){
          for(const kind of ['address','email','phone']){
            const node=document.getElementById('footer-contact-'+kind);if(node)node.textContent='';
            const row=document.getElementById('footer-contact-'+kind+'-row');if(row)row.hidden=true;
          }
        }
        document.getElementById('footer-contact-details')?.setAttribute('data-nosnippet','');
        window.applyFooterCoopName(window.__PUBLIC_SITE_COOP_NAME__);
        window.syncPublicSectionLinks?.();
    }

    // 공유 푸터를 쓰더라도 다른 조합 주소에는 본 조합의 정책 문서를 노출하지 않는다.
    const footerHost = String(window.location.hostname || '').toLowerCase();
    const useMainCoopPolicy = window.location.protocol === 'file:'
      || footerHost === 'localhost'
      || footerHost === '127.0.0.1'
      || footerHost === 'yonginsolar.kr'
      || footerHost === 'www.yonginsolar.kr';
    window.__PUBLIC_LEGAL_DOCS_ENABLED__ = useMainCoopPolicy;
    window.__PUBLIC_HOME_PATCH_NOTES_ENABLED__ = useMainCoopPolicy;
    const policyLinks = document.getElementById('footer-policy-links');
    if (policyLinks) policyLinks.hidden = !useMainCoopPolicy;
    if (!useMainCoopPolicy) {
      ['footer-contact-address-row', 'footer-contact-email-row', 'footer-contact-phone-row'].forEach((id) => {
        const row = document.getElementById(id);
        if (row) row.hidden = true;
      });
      const pending = document.getElementById('footer-contact-pending');
      if (pending) pending.hidden = false;
      // Standalone pages have no profile callback; request status only when the footer is near.
      if (footerElement?.hasAttribute('data-legal-on-view')) {
        if ('IntersectionObserver' in window) {
          const observer = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return;
            observer.disconnect();
            window.loadFooterSiteLegalStatus();
          }, { rootMargin: '180px' });
          observer.observe(footerElement);
        } else window.loadFooterSiteLegalStatus();
      }
      document.getElementById('patchNoteModal')?.remove();
    }
});
