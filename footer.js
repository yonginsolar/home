/*
Version: v1.0.15
Change: 2026-12-23 - 공개 사업자정보와 약관 상태를 동일 설정으로 표시.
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

window.loadFooterSiteLegalStatus = function loadFooterSiteLegalStatus(data) {
  const terms = data?.terms_published === true, privacy = data?.privacy_published === true;
  const patch = window.__PUBLIC_HOME_PATCH_NOTES_ENABLED__ === true;
  for (const [id,visible] of [['footer-terms-row',terms],['footer-privacy-row',privacy],
    ['footer-patch-row',patch],['footer-policy-links',terms||privacy||patch]]) {
    const el = document.getElementById(id);
    if (el) el.hidden = !visible;
  }
  window.__PUBLIC_LEGAL_DOCS_ENABLED__ = terms||privacy;
};

window.applyFooterCoopName = function applyFooterCoopName(value) {
  const coopName = String(value || window.__PUBLIC_SITE_COOP_NAME__ || '').trim();
  if (!coopName) return;
  const nameEl = document.getElementById('footer-coop-name');
  const copyrightEl = document.getElementById('footer-copyright-name');
  if (nameEl) {
    nameEl.textContent = coopName;
    nameEl.classList.add('footer-wrap-name');
  }
  if (copyrightEl) copyrightEl.textContent = coopName;
};

window.applyFooterSiteProfile = function applyFooterSiteProfile(settings) {
  const coopName = String(settings?.coop_name || window.__PUBLIC_SITE_COOP_NAME__ || '').trim();
  const phone = String(settings?.business_phone ?? settings?.contact_phone ?? '').trim();
  const email = String(settings?.contact_email || '').trim();
  const depositBank = String(settings?.member_capital_deposit_bank || '').trim();
  const depositAccount = String(settings?.member_capital_deposit_account || '').trim();
  const depositHolder = String(settings?.member_capital_deposit_holder || '').trim();
  const isSiteMemberProfile = String(settings?.runtime_profile || '') === 'site_member';
  window.loadFooterSiteLegalStatus(settings);
  if (coopName) window.applyFooterCoopName(coopName);
  window.CoopBusinessFooter?.render(settings);
  const emailEl = document.getElementById('footer-contact-email');
  if (emailEl) { emailEl.textContent=email; emailEl.parentElement.hidden=!email; }
  for (const [id,value] of [['opsInfoName',coopName],['opsInfoPhone',phone],['opsInfoEmail',email]]) {
    const el=document.getElementById(id);
    if(el){el.textContent=value;el.hidden=!value;}
  }
  const depositRow = document.getElementById('footer-deposit-row');
  const depositEl = document.getElementById('footer-deposit-account');
  const hasDepositAccount = isSiteMemberProfile && !!(depositBank && depositAccount);
  if (depositEl && hasDepositAccount) {
    const holderSuffix = depositHolder ? ` (예금주: ${depositHolder})` : '';
    depositEl.textContent = `출자금 입금: ${depositBank} ${depositAccount}${holderSuffix}`;
  }
  if (depositRow) depositRow.hidden = !hasDepositAccount;
  if (!hasDepositAccount && depositEl) depositEl.textContent = '';
};
window.loadStandaloneFooter = async function loadStandaloneFooter(){
  try { window.applyFooterSiteProfile(await window.CoopBusinessFooter.load()); }
  catch { window.CoopBusinessFooter?.unavailable(); }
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
            <h3 id="footer-coop-name"></h3>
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
            <h4>사업자 정보</h4>
            <div style="color:#ddd; font-size:14px; line-height:1.8;" id="footer-contact-details">
              <div data-business-footer="full" hidden></div>
              <div id="footer-contact-email-row" hidden><i class="bi bi-envelope me-2 text-success"></i> <span id="footer-contact-email"></span></div>
              <div id="footer-deposit-row" hidden><i class="bi bi-bank me-2 text-success"></i> <span id="footer-deposit-account"></span></div>
            </div>
          </div>

        </div>
      </div>
    </div>

    <div class="container d-md-flex py-4">
      <div class="me-md-auto text-center text-md-start">
        <div class="copyright">
          &copy; Copyright <strong><span id="footer-copyright-name"></span></strong>. All Rights Reserved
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
    window.__PUBLIC_LEGAL_DOCS_ENABLED__ = false;
    window.__PUBLIC_HOME_PATCH_NOTES_ENABLED__ = useMainCoopPolicy;
    if (!useMainCoopPolicy) document.getElementById('patchNoteModal')?.remove();
    if (footerElement?.hasAttribute('data-legal-on-view')) void window.loadStandaloneFooter();
});
