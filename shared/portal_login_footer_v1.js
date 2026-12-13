/* Generated member portal entry. Rebuild from the source paths below. */
/* footer.js */
/*
Version: v1.0.13
Change: Link explicitly registered tenant terms while preserving existing main-cooperative policies.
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
    const client = window._client || window._supabase || window.__footerReadClient || (window.__footerReadClient = window.CoopRouteGuard?.createSupabaseClient
      ? window.CoopRouteGuard.createSupabaseClient(
          window.supabase,
          'https://ifdqlwxgqgsvnawmhlfc.supabase.co',
          'sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h',
          { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'coop-footer-public-read' } }
        )
      : window.supabase.createClient(
          'https://ifdqlwxgqgsvnawmhlfc.supabase.co',
          'sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h',
          { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'coop-footer-public-read' } }
        ));
    const { data, error } = await client.rpc('get_public_site_legal_status');
    if (error) throw error;
    const hasTerms = data?.terms === true;
    const hasPrivacy = data?.privacy === true;
    const termsLink = termsRow?.querySelector('a');
    if (termsLink && (hasTerms||!mainPolicy)) {
      termsLink.href = 'terms.html';
      termsLink.removeAttribute('data-bs-toggle');
      termsLink.removeAttribute('data-bs-target');
    }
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
  if (useTenantLegalDocs) {
    document.getElementById('termsModal')?.remove();
    document.getElementById('patchNoteModal')?.remove();
    window.loadFooterSiteLegalStatus();
  }
  else window.loadFooterSiteLegalStatus();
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
\x20\x20\x20\x20\x20\x20\x20\x20\x20\x20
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
              <li id="footer-terms-row"><i class="bi bi-chevron-right text-success"></i> <a href="#" data-bs-toggle="modal" data-bs-target="#termsModal">이용약관</a></li>
              <li id="footer-privacy-row"><i class="bi bi-chevron-right text-success"></i> <a href="privacy.html">개인정보 처리방침</a></li>
              <li id="footer-patch-row">
  <i class="bi bi-chevron-right text-success"></i>\x20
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
      </div>\x20
-->
     </div>
    `;

    // 2. 모달(팝업) HTML 뭉치 (이용약관)
    // 따옴표(`) 안에 기존 HTML을 그대로 넣어서 모든 페이지에 주입합니다.
    const modalsHtml = `
  <div class="modal fade" id="termsModal" tabindex="-1">
    <div class="modal-dialog modal-dialog-scrollable modal-lg"> <div class="modal-content">
        <div class="modal-header">
          <h5 class="modal-title fw-bold">서비스 이용약관</h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
        </div>
        <div class="modal-body">
<h6>제1조(목적)</h6>
<p class="text-muted small">
  이 약관은 용인모두의햇빛협동조합(이하 "협동조합")이 운영하는 홈페이지를 통하여 제공하는 온라인 서비스의 이용과 관련하여 협동조합과 이용자 사이의 권리와 의무 및 책임사항, 기타 필요한 사항을 규정함을 목적으로 합니다.
</p>

<h6>제2조(용어의 정의)</h6>
<p class="text-muted small">
  1. "홈페이지"란 협동조합이 정보 제공, 조합원 가입 신청 접수, 조합원 정보 조회 등을 위하여 운영하는 인터넷 사이트를 말합니다.<br>
  2. "이용자"란 홈페이지에 접속하여 이 약관에 따라 협동조합이 제공하는 서비스를 이용하는 자를 말합니다.<br>
  3. "조합원"이란 협동조합기본법과 협동조합 정관에서 정한 절차에 따라 조합원 자격을 취득한 자를 말합니다.<br>
  4. "조합원 가입 신청자"란 홈페이지를 통하여 조합원 가입을 신청하는 자를 말합니다.
</p>

<h6>제3조(약관의 효력 및 변경)</h6>
<p class="text-muted small">
  1. 이 약관은 홈페이지 화면에 게시하거나 기타의 방법으로 이용자에게 공지함으로써 효력이 발생합니다.<br>
  2. 협동조합은 관련 법령의 개정이나 서비스 내용의 변경 등을 위하여 필요한 경우 이 약관을 개정할 수 있습니다.<br>
  3. 협동조합이 약관을 개정하는 경우 개정 약관의 적용일자 및 개정 사유를 명시하여 현행 약관과 함께 홈페이지에 적용일자 7일 전까지 공지합니다. 다만 이용자에게 불리하게 변경되는 경우에는 상당한 기간을 두고 공지합니다.<br>
  4. 이용자는 변경된 약관에 동의하지 않을 권리가 있으며, 변경된 약관에 동의하지 않는 경우 홈페이지 서비스를 더 이상 이용하지 않을 수 있습니다.<br>
  5. 이 약관의 제정 또는 변경만으로 조합원 자격의 취득, 유지, 상실 및 출자금의 변동 등 조합원 권리·의무에 관한 사항이 변경되지는 않으며, 그러한 사항은 협동조합기본법과 협동조합 정관, 총회 및 이사회 결의에 따릅니다.
</p>

<h6>제4조(서비스의 내용)</h6>
<p class="text-muted small">
  협동조합이 홈페이지를 통하여 제공하는 서비스는 다음 각 호와 같습니다.<br>
  1. 협동조합 및 사업에 관한 정보 제공<br>
  2. 조합원 가입 신청 및 관련 문의 접수<br>
  3. 조합원 및 조합원 가입 신청자의 본인 확인 절차 제공<br>
  4. 조합원이 자신의 기본 정보, 출자 내역 등을 조회·확인할 수 있는 기능<br>
  5. 조합원 정보 수정 요청, 출자금 추가 요청, 출자금 감소(감자) 요청, 조합원 탈퇴 요청 등 온라인 신청 접수 기능<br>
  6. 공지사항 등 협동조합 운영에 관한 알림 제공<br>
  7. 기타 협동조합이 정하는 온라인 서비스
</p>

<h6>제5조(홈페이지를 통한 신청과 조합원 자격 변동 등)</h6>
<p class="text-muted small">
  1. 이 홈페이지를 통하여 이루어지는 조합원 가입 신청, 정보 수정 요청, 출자금 추가·감소(감자) 요청, 조합원 탈퇴 요청 등은 조합원 또는 신청자의 의사를 접수하기 위한 절차에 해당합니다.<br>
  2. 이 중 조합원 자격의 취득·상실, 출자좌수의 감소(감자) 등 협동조합기본법과 협동조합 정관상 총회 또는 이사회 의결을 요하는 사항은, 해당 의결기관이 별도로 심의·의결한 때에 비로소 효력이 확정됩니다.<br>
  3. 출자금 추가 납부, 연락처·주소 등 기본 정보 변경 등 협동조합 정관상 별도의 의결을 요하지 않는 사항은, 협동조합이 정한 절차에 따라 입금 확인 또는 전산 반영 시 효력이 발생합니다.<br>
  4. 협동조합은 정관과 내부 규정에 따라 각종 신청과 요청을 처리하며, 필요한 경우 승인 여부 및 처리 결과를 신청자에게 통지합니다.
</p>

<h6>제6조(이용자의 의무)</h6>
<p class="text-muted small">
  1. 이용자는 서비스를 이용함에 있어 다음 각 호의 행위를 하여서는 아니 됩니다.<br>
  &nbsp;&nbsp;가. 가입 신청 또는 정보 변경 시 허위 내용의 기재 또는 타인의 정보 도용<br>
  &nbsp;&nbsp;나. 홈페이지 운영을 고의로 방해하는 행위<br>
  &nbsp;&nbsp;다. 법령, 협동조합 정관, 이 약관 또는 공서양속에 위반되는 행위<br>
  2. 이용자는 이 약관 및 홈페이지에 게시된 이용안내, 협동조합이 공지하는 사항을 준수하여야 합니다.<br>
  3. 조합원은 홈페이지를 통하여 타인의 개인정보 또는 조합원 명부를 무단으로 열람·수집·이용하려 하여서는 아니 됩니다.
</p>

<h6>제7조(협동조합의 의무)</h6>
<p class="text-muted small">
  1. 협동조합은 관련 법령과 이 약관이 정하는 바에 따라 안정적으로 서비스를 제공하기 위하여 노력합니다.<br>
  2. 협동조합은 이용자의 개인정보를 개인정보 보호 관련 법령과 협동조합의 개인정보 처리방침이 정하는 바에 따라 안전하게 관리합니다.<br>
  3. 협동조합은 서비스의 제공과 관련하여 알고 있는 이용자의 정보를 본인의 동의 없이 목적 외로 사용하지 아니하며, 관련 법령에 따른 경우를 제외하고 제3자에게 제공하지 않습니다.
</p>

<h6>제8조(개인정보 보호)</h6>
<p class="text-muted small">
  1. 협동조합은 서비스 제공을 위하여 필요한 범위에서 최소한의 개인정보를 수집하며, 수집된 개인정보의 처리에 관하여는 별도로 게시하는 "개인정보 처리방침"을 따릅니다.<br>
  2. 개인정보 처리방침은 홈페이지 하단의 링크를 통하여 언제든지 확인할 수 있습니다.
</p>

<h6>제9조(저작권 등)</h6>
<p class="text-muted small">
  1. 홈페이지에 게시된 텍스트, 이미지, 로고, 디자인 등 모든 콘텐츠에 대한 저작권 및 기타 권리는 별도의 표시가 없는 한 협동조합에 귀속됩니다.<br>
  2. 이용자는 협동조합의 사전 동의 없이 홈페이지의 콘텐츠를 무단으로 복제, 배포, 출판, 전송, 변조 등 할 수 없습니다. 다만 비영리 목적의 인용인 경우에는 출처를 명확히 밝힌 경우에 한하여 허용될 수 있습니다.
</p>

<h6>제10조(서비스의 변경 및 중단)</h6>
<p class="text-muted small">
  1. 협동조합은 운영상, 기술상의 필요에 따라 제공 중인 서비스의 전부 또는 일부를 변경하거나 중단할 수 있습니다.<br>
  2. 협동조합은 서비스의 내용을 변경하거나 중단하는 경우 그 사유와 내용을 홈페이지에 사전에 공지하기 위하여 노력합니다. 다만 불가피한 사유로 사전 공지가 어려운 경우에는 사후에 공지할 수 있습니다.
</p>

<h6>제11조(면책)</h6>
<p class="text-muted small">
  1. 협동조합은 천재지변, 정전, 통신망 장애, 시스템 오류 등 불가항력적인 사유로 인하여 서비스를 제공할 수 없는 경우 그로 인한 책임을 지지 않습니다.<br>
  2. 협동조합은 이용자의 귀책사유로 인하여 발생한 손해에 대하여 책임을 지지 않습니다.<br>
  3. 협동조합은 이용자가 홈페이지에 게재한 정보, 자료, 사실의 신뢰도 및 정확성에 대하여 책임을 지지 않으며, 이를 근거로 한 이용자의 판단 또는 선택에 대하여 책임을 지지 않습니다.
</p>

<h6>제12조(분쟁의 해결)</h6>
<p class="text-muted small">
  1. 이 약관과 관련하여 협동조합과 이용자 사이에 분쟁이 발생한 경우 당사자는 성실한 협의를 통하여 원만히 해결하기 위하여 노력합니다.<br>
  2. 협의로 해결되지 아니하는 분쟁에 관하여는 협동조합의 주된 사무소 소재지를 관할하는 법원을 제1심 관할 법원으로 합니다.
</p>

<h6>제13조(준거법)</h6>
<p class="text-muted small">
  이 약관에 관한 해석과 적용은 대한민국 법령을 준거법으로 합니다.
</p>

<h6>부칙</h6>
<p class="text-muted small">
  1. 이 약관은 용인모두의햇빛협동조합 사무국의 검토와 승인을 거쳐 2025년 12월 8일부터 한시적으로 적용합니다.<br>
  2. 이 약관은 용인모두의햇빛협동조합 이사회 의결을 거쳐 확정되며, 이사회에서 정하는 날부터 최종 시행됩니다.
</p>

        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-primary" data-bs-dismiss="modal">확인</button>
        </div>
      </div>
    </div>
  </div>

`;

    // 3. 화면에 HTML 주입
    // (1) 푸터 넣기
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

    // (2) 모달 넣기 (body 맨 끝에 추가)
    document.body.insertAdjacentHTML('beforeend', modalsHtml);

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
      document.getElementById('termsModal')?.remove();
      document.getElementById('patchNoteModal')?.remove();
    }
});
;
/* shared/daily_patch_notes.js */
/* v1.0.0 — One dated note, optimistic edits and in-memory per-author drafts. */
(function (global) {
  'use strict';
  const sheet=global.document.createElement('style');
  sheet.textContent='#patchNoteModal{--bs-modal-width:680px}#patchNoteModal .patch-day-title{font-size:1.02rem;line-height:1.55;word-break:keep-all}#patchNoteModal .patch-day-copy{font-size:.9rem;line-height:1.85;word-break:keep-all;overflow-wrap:break-word}#patchNoteModal .list-group-item{padding:1.15rem!important}#patchNoteModal time{font-variant-numeric:tabular-nums}#patchNoteModal #patchDailyStatus{min-height:1.5rem}';
  global.document.head.append(sheet);
  const fields = ['pnVersion', 'pnTitle', 'pnContent', 'pnMajor'];
  const pick = row => row ? Object.fromEntries(['id','version','release_date','title','content','is_major'].map(k=>[k,row[k]])) : null;
  global.CoopDailyPatchNotes = {
    create(options) {
      const doc = global.document, byId = id => doc.getElementById(id);
      const drafts = new Map();
      let date = '', owner = '', client = null, subscription, pending = null, revision = 0;
      let draft = null, ready = false, loading = false, writing = false, error = '';
      const values = () => ({version:byId('pnVersion').value,title:byId('pnTitle').value,content:byId('pnContent').value,is_major:byId('pnMajor').checked});
      const set = v => {byId('pnVersion').value=v.version||'';byId('pnTitle').value=v.title||'';byId('pnContent').value=v.content||'';byId('pnMajor').checked=!!v.is_major;};
      const blank = () => ({version:'',title:'',content:'',is_major:false});
      const key = () => owner+'|'+date;
      function capture() {if(draft){draft.values=values();drafts.set(key(),draft);}}
      function render() {
        const status = byId('patchDailyStatus');
        if(status){
          status.replaceChildren();
          status.append(doc.createTextNode(error || (loading ? '해당 날짜의 글을 확인하고 있어요…' : ready ? (draft?.base ? '📝 이 날짜의 글을 수정해요.' : '🌱 이 날짜의 새 글을 작성해요.') : '')));
          if(error){const button=doc.createElement('button');button.type='button';button.className='btn btn-sm btn-outline-secondary ms-2';button.textContent='다시 불러오기';button.onclick=()=>load(date,true);status.append(button);}
        }
        const button=byId('btnSavePatchNote');
        if(button)button.disabled=!ready||loading||writing||options.saving()||!options.allowed();
        fields.forEach(id=>{if(byId(id))byId(id).disabled=loading||!options.allowed();});
        if(byId('pnDate'))byId('pnDate').disabled=writing||options.saving()||!options.allowed();
      }
      function pause() {capture();revision++;pending?.abort();pending=null;loading=false;ready=false;render();}
      function bind(next) {
        if(client===next)return;
        pause();subscription?.unsubscribe();client=next;owner='';date='';draft=null;
        subscription=client?.auth.onAuthStateChange((event,session)=>{
          if(event==='INITIAL_SESSION')return;
          const nextOwner=session?.user?.id||'';
          if((owner&&nextOwner!==owner)||event==='SIGNED_OUT'){pause();owner=nextOwner;date='';draft=null;set(blank());}
        })?.data?.subscription;
      }
      async function load(nextDate, force=false) {
        bind(options.client());
        if(writing||!client||!options.allowed()||!/^\d{4}-\d{2}-\d{2}$/.test(nextDate))return false;
        if(loading&&date===nextDate&&!force)return false;
        capture();pending?.abort();const epoch=++revision, readClient=client;
        const controller=new AbortController();pending=controller;loading=true;ready=false;error='';render();
        let timer;
        try{
          const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('timeout'));},15000);});
          const result=await Promise.race([(async()=>{
            const auth=await readClient.auth.getSession();if(auth.error||!auth.data?.session)throw Error('auth');
            if(epoch!==revision)return null;
            owner=auth.data.session.user.id;date=nextDate;byId('pnDate').value=date;
            draft=drafts.get(key())||{values:blank(),base:undefined,dirty:false};set(draft.values);
            const query=await readClient.from(options.table).select('*').eq('release_date',date).abortSignal(controller.signal).maybeSingle();
            if(query.error)throw Error('read');return query.data;
          })(),timeout]);
          if(epoch!==revision||client!==readClient||client!==options.client())return false;
          const latest=pick(result);
          if(draft.dirty&&draft.base!==undefined&&JSON.stringify(draft.base)!==JSON.stringify(latest)){
            const text=result?String(result.title)+'\n'+String(result.content).replace(/<[^>]*>/g,' '):'이 날짜의 글이 삭제됐어요.';
            const accepted=await options.confirm('저장된 글이 달라졌어요.\n\n'+text+'\n\n작성 중인 내용으로 수정할까요?');
            if(epoch!==revision)return false;
            if(!accepted){error='최신 글을 확인한 뒤 다시 저장해 주세요.';return false;}
            draft.base=latest;
          }
          if(draft.base===undefined)draft.base=latest;
          if(!draft.dirty){draft.base=pick(result);draft.values=result?pick(result):blank();set(draft.values);}
          capture();ready=true;return true;
        }catch(_){if(epoch===revision)error='해당 날짜의 글을 불러오지 못했어요.';return false;}
        finally{clearTimeout(timer);if(epoch===revision){loading=false;pending=null;render();}}
      }
      function stateChanged(){render();}
      const controller={
        open:()=>load(byId('pnDate').value),pause,stateChanged,
        get ready(){return ready&&!loading;},get busy(){return loading||writing;},
        async save(payload){
          if(!ready||loading||writing||date!==payload.release_date||client!==options.client()||!options.allowed())return{error:{code:'DAILY_NOT_READY'}};
          capture();const epoch=revision,writeClient=client,writeOwner=owner,writeDraft=draft,writeDate=date;
          writing=true;render();
          try{
            const auth=await writeClient.auth.getSession();
            if(auth.error||auth.data?.session?.user?.id!==writeOwner||epoch!==revision)return{error:{code:'DAILY_NOT_READY'}};
            const response=await writeClient.rpc('save_daily_patch_note',{p_area:options.area,p_date:writeDate,p_version:payload.version,p_title:payload.title,p_content:payload.content,p_is_major:payload.is_major,p_expected:writeDraft.base});
            if(response.error)return response;
            writeDraft.base=pick(response.data);
            if(epoch===revision&&draft===writeDraft){writeDraft.dirty=JSON.stringify(values())!==JSON.stringify({version:payload.version,title:payload.title,content:payload.content,is_major:payload.is_major});capture();}
            return response;
          }catch(_){return{error:{code:'DAILY_UNKNOWN'}};}
          finally{writing=false;render();}
        },
        message(error){
          if(error?.code==='PT409')return '저장된 글이 달라졌어요. 날짜의 글을 다시 불러와 확인해 주세요.';
          if(error?.code==='DAILY_UNKNOWN')return '저장 결과를 확인하지 못했습니다. 목록을 확인해 주세요.';
          if(error?.code==='DAILY_NOT_READY')return '해당 날짜의 글을 다시 불러온 뒤 저장해 주세요.';
          return '저장하지 못했습니다. 권한과 입력 내용을 확인해 주세요.';
        }
      };
      fields.forEach(id=>byId(id)?.addEventListener('input',()=>{if(draft){draft.dirty=true;capture();}}));
      byId('pnDate')?.addEventListener('change',()=>{void load(byId('pnDate').value);});
      return controller;
    }
  };
})(window);
;
/* home_patch_note.js */
/*
Version: v1.0.15
Change: Load the update history on demand and discard reads when the dialog closes.
*/

var showAlert = (typeof window !== 'undefined' && window.showAlert) || function(message) {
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

var showConfirm = (typeof window !== 'undefined' && window.showConfirm) || function(message) {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.style.position = 'fixed';
    overlay.style.inset = '0';
    overlay.style.background = 'rgba(0,0,0,0.45)';
    overlay.style.display = 'flex';
    overlay.style.alignItems = 'center';
    overlay.style.justifyContent = 'center';
    overlay.style.zIndex = '10000';

    const box = document.createElement('div');
    box.style.background = '#fff';
    box.style.borderRadius = '10px';
    box.style.maxWidth = '90%';
    box.style.minWidth = '280px';
    box.style.padding = '18px 20px';
    box.style.boxShadow = '0 10px 30px rgba(0,0,0,0.2)';

    const msg = document.createElement('div');
    msg.style.whiteSpace = 'pre-line';
    msg.style.color = '#111827';
    msg.style.fontSize = '14px';
    msg.style.lineHeight = '1.5';
    msg.textContent = String(message ?? '');

    const actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.justifyContent = 'flex-end';
    actions.style.gap = '8px';
    actions.style.marginTop = '14px';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.textContent = '취소';
    cancelBtn.style.padding = '8px 16px';
    cancelBtn.style.border = '1px solid #d1d5db';
    cancelBtn.style.borderRadius = '8px';
    cancelBtn.style.background = '#fff';
    cancelBtn.style.color = '#111827';
    cancelBtn.style.cursor = 'pointer';

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.textContent = '삭제';
    okBtn.style.padding = '8px 16px';
    okBtn.style.border = '1px solid #dc2626';
    okBtn.style.borderRadius = '8px';
    okBtn.style.background = '#dc2626';
    okBtn.style.color = '#fff';
    okBtn.style.cursor = 'pointer';

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      overlay.remove();
      resolve(!!result);
    };

    cancelBtn.addEventListener('click', () => finish(false));
    okBtn.addEventListener('click', () => finish(true));
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) finish(false);
    });

    actions.appendChild(cancelBtn);
    actions.appendChild(okBtn);
    box.appendChild(msg);
    box.appendChild(actions);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
  });
};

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

const KST_TZ_PATCH = 'Asia/Seoul';
const formatPatchKstDate = (value = new Date()) => {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('sv-SE', { timeZone: KST_TZ_PATCH, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
};
if (typeof window !== 'undefined') {
  window.showAlert = showAlert;
  window.showConfirm = showConfirm;
}

let patchNoteLastFocus = null;
let patchNoteFocusGuardBound = false;
let patchListController = null;
const publicNoteReader = document.currentScript?.hasAttribute('data-public-note-list');
let patchNoteSavePromise = null;
let patchNoteDeletePromise = null;
let patchNoteListRevision = 0;
let patchNotePermissionRevision = 0;
let patchNotePermission = { state: 'unknown', allowed: false, client: null };
let patchNotePermissionRequest = null;
let patchNoteAuthClient = null;
let patchNoteAuthSubscription = null;
let patchNoteActor = null;
let patchDailyEditor = null;
function getPatchDailyEditor() {
  if(!patchDailyEditor && window.CoopDailyPatchNotes) patchDailyEditor=CoopDailyPatchNotes.create({
    area:'homepage',table:'sys_home_patch_note',client:patchNoteClient,allowed:isAdminUser,
    saving:()=>!!patchNoteSavePromise,confirm:message=>window.CoopDialog?.confirm(message)??Promise.resolve(false)
  });
  return patchDailyEditor;
}

function patchNoteClient() {
  return typeof _client === 'undefined' ? null : _client;
}

function updatePatchNoteControls() {
  const allowed = isAdminUser();
  document.getElementById('btnShowWrite')?.classList.toggle('hidden', !allowed);
  document.querySelectorAll('[data-home-patch-delete]').forEach(btn => {
    btn.classList.toggle('hidden', !allowed);
    btn.disabled = !allowed || !!patchNoteDeletePromise;
  });
  document.querySelectorAll('#patchWriteForm input, #patchWriteForm textarea').forEach(el => {
    el.disabled = !allowed;
  });
  const save = document.getElementById('btnSavePatchNote');
  if (save) save.disabled = !allowed || !!patchNoteSavePromise;
  const status = document.getElementById('patchPermissionStatus');
  if (status) status.classList.toggle('hidden', patchNotePermission.state !== 'error');
  patchDailyEditor?.stateChanged();
}

function invalidatePatchNotePermission() {
  patchDailyEditor?.pause();
  patchNotePermissionRevision++;
  patchNotePermissionRequest?.controller.abort();
  patchNotePermissionRequest = null;
  patchNotePermission = { state: 'unknown', allowed: false, client: null };
  updatePatchNoteControls();
}

function bindPatchNoteAuth(client) {
  if (patchNoteAuthClient === client) return;
  patchNoteAuthSubscription?.unsubscribe();
  invalidatePatchNotePermission();
  patchNoteAuthClient = client;
  patchNoteActor = null;
  patchNoteAuthSubscription = client?.auth.onAuthStateChange((event, session) => {
    // Do not call Supabase inside its Auth callback. Invalidate synchronously only.
    const actor = session?.user?.id || null;
    if (event !== 'INITIAL_SESSION' && (actor !== patchNoteActor ||
        ['SIGNED_OUT', 'TOKEN_REFRESHED', 'USER_UPDATED'].includes(event))) {
      invalidatePatchNotePermission();
    }
    patchNoteActor = actor;
  })?.data?.subscription;
}

// A failed or stale read never grants access. Writes still pass the unchanged RLS.
function checkAdminPermission() {
  const client = patchNoteClient();
  bindPatchNoteAuth(client);
  if (window.__PUBLIC_HOME_PATCH_NOTES_ENABLED__ === false || !client) {
    invalidatePatchNotePermission();
    return Promise.resolve(false);
  }
  if (patchNotePermissionRequest) return patchNotePermissionRequest.promise;
  const revision = ++patchNotePermissionRevision;
  const controller = new AbortController();
  patchNotePermission = { state: 'loading', allowed: false, client };
  updatePatchNoteControls();
  const request = { controller, promise: null };
  let timer;
  request.promise = (async () => {
    try {
      const result = await Promise.race([
        (async () => {
          const { data, error } = await client.auth.getSession();
          if (error) throw error;
          if (!data?.session) return false;
          if (revision !== patchNotePermissionRevision) return false;
          patchNoteActor = data.session.user.id;
          const response = await client.rpc('home_patch_note_can_manage').abortSignal(controller.signal);
          if (response.error) throw response.error;
          return response.data === true;
        })(),
        new Promise((_, reject) => {
          timer = setTimeout(() => { controller.abort(); reject(new Error('permission-timeout')); }, 15000);
        })
      ]);
      if (revision !== patchNotePermissionRevision || client !== patchNoteClient()) return false;
      patchNotePermission = { state: 'ready', allowed: result, client };
      return result;
    } catch (_) {
      if (revision === patchNotePermissionRevision && client === patchNoteClient()) {
        patchNotePermission = { state: 'error', allowed: false, client };
      }
      return false;
    } finally {
      clearTimeout(timer);
      if (patchNotePermissionRequest === request) patchNotePermissionRequest = null;
      updatePatchNoteControls();
    }
  })();
  patchNotePermissionRequest = request;
  return request.promise;
}

function isAdminUser() {
  return window.__PUBLIC_HOME_PATCH_NOTES_ENABLED__ !== false &&
    patchNotePermission.state === 'ready' && patchNotePermission.allowed === true &&
    patchNotePermission.client === patchNoteClient();
}

function ensurePatchNoteFocusGuard(modalEl) {
  if (!modalEl || patchNoteFocusGuardBound) return;
  patchNoteFocusGuardBound = true;
  let opening = false;
  let dismiss = false;
  const onEscape = event => {
    if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) dismiss = true;
  };

  const blurDismissTarget = (event) => {
    if (opening && event.type === 'click') dismiss = true;
    const target = event.currentTarget;
    if (target && typeof target.blur === 'function') {
      target.blur();
    }
  };

  modalEl.querySelectorAll('[data-bs-dismiss="modal"]').forEach((btn) => {
    btn.addEventListener('click', blurDismissTarget, true);
    btn.addEventListener('pointerdown', blurDismissTarget, true);
  });

  modalEl.addEventListener('show.bs.modal', () => {
    opening = true;
    dismiss = false;
    document.addEventListener('keydown', onEscape);
    modalEl.removeAttribute('inert');
  });

  modalEl.addEventListener('shown.bs.modal', () => {
    opening = false;
    document.removeEventListener('keydown', onEscape);
    if (dismiss) return bootstrap.Modal.getInstance(modalEl)?.hide();
    const focusTarget =
      modalEl.querySelector('.btn-close') ||
      modalEl.querySelector('#btnShowWrite') ||
      modalEl.querySelector('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    if (focusTarget && typeof focusTarget.focus === 'function') {
      focusTarget.focus();
    }
  });

  modalEl.addEventListener('hide.bs.modal', () => {
    ++patchNoteListRevision;
    patchListController?.abort();
    patchListController = null;
    cancelPatchArchiveRead();
    invalidatePatchNotePermission();
    const active = document.activeElement;
    if (active && modalEl.contains(active) && typeof active.blur === 'function') {
      active.blur();
    }
    modalEl.setAttribute('inert', '');
  });

  modalEl.addEventListener('hidden.bs.modal', () => {
    delete modalEl.dataset.patchOpen;
    const prev = patchNoteLastFocus;
    patchNoteLastFocus = null;
    if (prev && typeof prev.focus === 'function' && document.contains(prev)) {
      prev.focus();
    }
    if (modalEl.dataset.patchReopen) {
      delete modalEl.dataset.patchReopen;
      queueMicrotask(openPatchModal);
    }
  });
}
/**
 * [File: patch_note.js]
 * 패치노트 UI 및 관리자 기능 (작성/삭제) 포함
 * 연결 테이블: sys_home_patch_note
 */


// 0. CSS 스타일 주입 (.hidden 클래스 처리)
// 부트스트랩 5에는 hidden 클래스가 없으므로 강제로 스타일을 넣어줍니다.
const style = document.createElement('style');
style.innerHTML = `
  .hidden { display: none !important; }
  .modal-dialog-scrollable .modal-body { overflow-y: auto; }
  #patchNoteModal[data-patch-view="archive"] #btnShowWrite { display:none !important; }
  #patchArchivePanel { word-break:keep-all; overflow-wrap:break-word; }
  #patchArchivePanel .patch-archive-copy { white-space:pre-wrap; font-size:.9rem; line-height:1.85; }
  #patchArchiveHeading:focus { outline:2px solid var(--bs-primary,#0d6efd); outline-offset:3px; }
`;
document.head.appendChild(style);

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
\x20\x20\x20\x20\x20\x20
      <div class="modal-body p-0">
        <div id="patchCurrentPanel">
        <div id="patchPermissionStatus" class="p-3 small hidden" role="status">
          작성 권한을 확인하지 못했습니다.
          <button type="button" class="btn btn-sm btn-outline-secondary" onclick="retryPatchNotePermission()">다시 확인</button>
        </div>
        <div id="patchWriteForm" class="bg-light p-3 border-bottom hidden">
            <p class="small text-muted mb-2">방문자·조합원에게 필요한 변화와 할 일을 적어 주세요. 작은 수정은 짧고 친근하게, 같은 표현은 반복하지 않아요.</p>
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
            <input type="text" id="pnTitle" class="form-control form-control-sm mb-2" placeholder="예: 홈페이지에서 햇빛 퀴즈를 바로 시작할 수 있어요">
            <textarea id="pnContent" class="form-control form-control-sm mb-2" rows="4" placeholder="누가 이용할 수 있는지, 전에는 무엇이 불편했는지, 이제 어떻게 이용하는지 적어 주세요."></textarea>
            <div class="d-grid">
                <button type="button" id="btnSavePatchNote" class="btn btn-primary btn-sm" onclick="savePatchNote()">💾 저장</button>
            </div>
        </div>

        <div id="patchList" class="list-group list-group-flush">
            </div>
        </div>
        <section id="patchArchivePanel" class="hidden" aria-labelledby="patchArchiveHeading">
          <div class="p-3 border-bottom">
            <h6 id="patchArchiveHeading" class="fw-bold mb-2" tabindex="-1">📚 초기 패치노트 원문</h6>
            <p class="small text-muted mb-0">2025.12.02 ~ 2026.02.11에 작성된 기록이에요. 현재 이용 방법은 최근 업데이트를 확인해 주세요.</p>
          </div>
          <div id="patchArchiveStatus" class="p-3 small hidden" role="status" aria-live="polite"></div>
          <div id="patchArchiveList" class="list-group list-group-flush"></div>
        </section>
      </div>
\x20\x20\x20\x20\x20\x20
      <div class="modal-footer bg-light py-1">
        <button type="button" id="btnPatchArchive" class="btn btn-outline-secondary btn-sm me-auto hidden" aria-controls="patchArchivePanel" aria-expanded="false">📚 지난 패치노트 보기</button>
        <button type="button" class="btn btn-secondary btn-sm" data-bs-dismiss="modal">닫기</button>
      </div>
    </div>
  </div>
</div>
`;

// HTML 주입 (body 맨 끝에 추가)
document.body.insertAdjacentHTML('beforeend', patchNoteModalHTML);

// Reviewed public homepage copy only; never expose the complete internal backup.
const PATCH_ARCHIVE_URL = '/assets/patch-notes/homepage-initial-20260211.json';
let patchArchiveVisible = false;
let patchArchiveCache = null;
let patchArchiveRead = null;
let patchArchiveRevision = 0;
let patchCurrentScroll = 0;
let patchArchiveScroll = 0;

function patchArchiveAvailable() {
  return window.__PUBLIC_HOME_PATCH_NOTES_ENABLED__ !== false &&
    ['www.yonginsolar.kr','yonginsolar.kr'].includes(window.location.hostname);
}

function cancelPatchArchiveRead() {
  patchArchiveRevision++;
  patchArchiveRead?.controller.abort();
  patchArchiveRead = null;
}

function renderPatchArchive(notes) {
  const list = document.getElementById('patchArchiveList');
  const fragment = document.createDocumentFragment();
  notes.forEach(note => {
    const card = document.createElement('article');
    card.className = 'list-group-item p-3';
    const meta = document.createElement('div');
    meta.className = 'small text-muted mb-2';
    const date = document.createElement('time');
    date.dateTime = note.release_date;
    date.textContent = note.release_date;
    const version = document.createElement('span');
    version.className = 'ms-2';
    version.textContent = 'v'+note.version;
    meta.append(date,version);
    const title = document.createElement('h6');
    title.className = 'patch-day-title fw-bold mb-2';
    title.textContent = note.title;
    const copy = document.createElement('div');
    copy.className = 'patch-archive-copy';
    copy.textContent = note.content;
    card.append(meta,title,copy);
    fragment.append(card);
  });
  list.replaceChildren(fragment);
}

function loadPatchArchive() {
  const modal = document.getElementById('patchNoteModal');
  if (!patchArchiveAvailable() || !patchArchiveVisible || !modal.classList.contains('show')) return Promise.resolve(false);
  if (patchArchiveRead) return patchArchiveRead.promise;
  const status = document.getElementById('patchArchiveStatus');
  if (patchArchiveCache) {renderPatchArchive(patchArchiveCache);status.classList.add('hidden');return Promise.resolve(true);}
  const epoch = ++patchArchiveRevision;
  const request = {controller:new AbortController(),promise:null};
  patchArchiveRead = request;
  status.classList.remove('hidden');
  status.textContent = '예전 소식을 꺼내고 있어요…';
  document.getElementById('patchArchiveList').replaceChildren();
  let timer;
  const current = () => epoch === patchArchiveRevision && patchArchiveVisible && patchArchiveAvailable() && modal.classList.contains('show');
  request.promise = (async () => {
    try {
      const timeout = new Promise((_,reject) => {timer=setTimeout(()=>{request.controller.abort();reject(new Error('archive-timeout'));},15000);});
      const data = await Promise.race([(async()=>{
        const response = await fetch(PATCH_ARCHIVE_URL,{credentials:'omit',signal:request.controller.signal});
        if(!response.ok)throw new Error('archive-read');
        return response.json();
      })(),timeout]);
      if(!current())return false;
      const keys=['version','release_date','title','content'];
      if(data?.formatVersion!==1 || data.area!=='homepage' || data.through!=='2026-02-11' || !Array.isArray(data.notes) || data.notes.length!==21 || data.notes.some(n=>
        !n || Object.keys(n).length!==4 || !keys.every(k=>typeof n[k]==='string') ||
        !/^\d{4}-\d{2}-\d{2}$/.test(n.release_date) || n.release_date<'2025-12-02' || n.release_date>'2026-02-11' ||
        !/^\d+(?:\.\d+){1,3}$/.test(n.version) || !n.title || n.title.length>500 || !n.content || n.content.length>20000
      ))throw new Error('archive-format');
      patchArchiveCache=data.notes.slice().sort((a,b)=>b.release_date.localeCompare(a.release_date)||b.version.localeCompare(a.version,undefined,{numeric:true}));
      renderPatchArchive(patchArchiveCache);
      status.classList.add('hidden');
      return true;
    } catch (_) {
      if(current()){
        status.replaceChildren(document.createTextNode('지난 패치노트를 불러오지 못했어요. '));
        const retry=document.createElement('button');retry.type='button';retry.className='btn btn-sm btn-outline-secondary';retry.textContent='다시 불러오기';retry.onclick=()=>{void loadPatchArchive();};status.append(retry);
      }
      return false;
    } finally {
      clearTimeout(timer);
      if(patchArchiveRead===request)patchArchiveRead=null;
    }
  })();
  return request.promise;
}

function setPatchArchiveView(show) {
  const modal=document.getElementById('patchNoteModal'),button=document.getElementById('btnPatchArchive');
  show=!!show&&patchArchiveAvailable();
  button.classList.toggle('hidden',!patchArchiveAvailable());
  if(show!==patchArchiveVisible){
    const body=modal.querySelector('.modal-body');
    if(show)patchCurrentScroll=body.scrollTop;else patchArchiveScroll=body.scrollTop;
    patchArchiveVisible=show;
    modal.dataset.patchView=show?'archive':'current';
    document.getElementById('patchCurrentPanel').classList.toggle('hidden',show);
    document.getElementById('patchArchivePanel').classList.toggle('hidden',!show);
    button.textContent=show?'← 최근 업데이트 보기':'📚 지난 패치노트 보기';
    button.setAttribute('aria-expanded',String(show));
    body.scrollTop=show?patchArchiveScroll:patchCurrentScroll;
    if(!show)cancelPatchArchiveRead();
    (show?document.getElementById('patchArchiveHeading'):button).focus({preventScroll:true});
  }
  return show?loadPatchArchive():Promise.resolve(false);
}
document.getElementById('btnPatchArchive').addEventListener('click',()=>{void setPatchArchiveView(!patchArchiveVisible);});

// ============================================================
// [로직] 데이터 로드 및 관리 (DB 테이블: sys_home_patch_note)
// ============================================================

// 1. 최신 버전 조회 (index.html 하단 표시용 - 필요 시 사용)
async function loadCurrentVersion() {
    const verEl = document.getElementById('currentVersion');
    if (!verEl) return;
    if (window.__PUBLIC_HOME_PATCH_NOTES_ENABLED__ === false) return;
    if (typeof _client === 'undefined') return;

    // 테이블명 변경: sys_home_patch_note
    const { data, error } = await _client
        .from('sys_home_patch_note')
        .select('version')
        .order('release_date', { ascending: false }) // 날짜 최신순
        .order('id', { ascending: false })           // 같은 날짜면 ID 역순
        .limit(1)
        .maybeSingle();

    if (data) {
        if (verEl.isConnected) verEl.innerText = data.version;
    }
}

// 2. 패치노트 모달 열기
function openPatchModal() {
    if (window.__PUBLIC_HOME_PATCH_NOTES_ENABLED__ === false) return Promise.resolve();
    // 모달 요소 찾기
    const modalEl = document.getElementById('patchNoteModal');
    if (!modalEl) {
        console.error("패치노트 모달 HTML이 없습니다.");
        return Promise.resolve();
    }
    if (!window.bootstrap?.Modal) return Promise.resolve();
    if (modalEl.dataset.patchOpen) {
        // Bootstrap hides the panel before it finishes removing the backdrop.
        if (modalEl.hasAttribute('inert')) modalEl.dataset.patchReopen = '1';
        return Promise.resolve();
    }
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    modalEl.dataset.patchOpen = '1';
    return (async () => {
        patchNoteLastFocus = document.activeElement;
        ensurePatchNoteFocusGuard(modalEl);
        setPatchArchiveView(false);

        // 관리자 체크 (작성 버튼 표시 여부)
        void checkAdminPermission();

        // 작성 폼 초기화 (숨김 처리 및 오늘 날짜 세팅)
        const formEl = document.getElementById("patchWriteForm");
        if(formEl) formEl.classList.add("hidden");

        const dateEl = document.getElementById("pnDate");
        if(dateEl && !dateEl.value) dateEl.value = formatPatchKstDate();

        // The modal owns this read. Closing it never schedules a later open.
        modal.show();
        await loadPatchList();
        updatePatchNoteControls();
    })();
}

// The public introduction has no login SDK. Only its read is anonymous:
// never create an Auth client or expose editing controls for this fallback.
function readPatchRows(client, signal) {
    const fields = 'id,version,release_date,title,content,is_major';
    if (client) return client.from('sys_home_patch_note').select(fields)
        .order('release_date', { ascending:false }).order('id', { ascending:false }).abortSignal(signal);
    if (!publicNoteReader) throw Error('PATCH_CLIENT_UNAVAILABLE');
    const url = new URL('https://ifdqlwxgqgsvnawmhlfc.supabase.co/rest/v1/sys_home_patch_note');
    url.searchParams.set('select', fields);
    url.searchParams.set('order','release_date.desc,id.desc');
    return fetch(url, {
        headers: { apikey:'sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h', 'x-public-host':location.hostname },
        signal, credentials:'omit', redirect:'error', cache:'no-store'
    }).then(async response => {
        if (!response.ok) throw Error('PATCH_READ_FAILED');
        return {data:await response.json()};
    });
}

// 3. 리스트 불러오기
async function loadPatchList() {
    if (window.__PUBLIC_HOME_PATCH_NOTES_ENABLED__ === false) return;
    const listEl = document.getElementById("patchList");
    if (!listEl) return;
    const modal = document.getElementById('patchNoteModal');
    if (!modal?.dataset.patchOpen || modal.hasAttribute('inert')) return;
    const revision = ++patchNoteListRevision;
    const client = patchNoteClient();
    patchListController?.abort();
    const controller = new AbortController();
    patchListController = controller;
    const current = () => revision === patchNoteListRevision && client === patchNoteClient()
        && window.__PUBLIC_HOME_PATCH_NOTES_ENABLED__ !== false;
    if (listEl.contains(document.activeElement)) modal.querySelector('.btn-close')?.focus({preventScroll:true});
    listEl.innerHTML = '<div class="p-4 text-center" role="status"><div class="spinner-border text-primary"></div></div>';
    const timer = setTimeout(() => controller.abort(), 10000);
    let data;
    try {
        const stopped = new Promise((_,reject) => controller.signal.addEventListener('abort',
            () => reject(Error('PATCH_READ_CANCELLED')), {once:true}));
        const result = await Promise.race([readPatchRows(client, controller.signal), stopped]);
        if (!current()) return;
        if (result.error || !Array.isArray(result.data)) throw Error('PATCH_READ_FAILED');
        data = result.data;
    } catch (_) {
        if (!current()) return;
        const row = document.createElement('div');
        row.className = 'p-4 text-center text-danger';
        row.setAttribute('role','status');
        row.textContent = '데이터를 불러오지 못했습니다. ';
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'btn btn-sm btn-outline-secondary';
        retry.textContent = '다시 확인';
        retry.addEventListener('click', () => { if (current()) void loadPatchList(); }, { once:true });
        row.append(retry);
        listEl.replaceChildren(row);
        return;
    } finally {
        clearTimeout(timer);
        if (patchListController === controller) patchListController = null;
    }

    if (!data || data.length === 0) {
        listEl.innerHTML = '<div class="p-4 text-center text-muted">등록된 업데이트 내역이 없습니다.</div>';
        return;
    }

    // 관리자 여부 (삭제 버튼 표시용)

    listEl.innerHTML = data.map(note => {
        const contentHtml = sanitizePatchContent(note.content || '');
        const safeVersion = escapePatchHtml(note.version || '');
        const safeReleaseDate = escapePatchHtml(note.release_date || '');
        const safeTitle = escapePatchHtml(note.title || '');
        const safeNoteId = Number.isFinite(Number(note.id)) ? Number(note.id) : null;

        // 메이저 업데이트 뱃지
        const badge = note.is_major
            ? '<span class="badge bg-success-subtle text-success-emphasis ms-2">중요 안내</span>'
            : '';

        // 삭제 버튼 (관리자만)
        const delBtn = (safeNoteId !== null)
            ? `<button data-home-patch-delete class="btn btn-outline-danger btn-sm py-0 ms-auto hidden" style="font-size:0.7rem;" onclick="deletePatchNote(${safeNoteId})">삭제</button>`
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
    updatePatchNoteControls();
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
        showAlert("내용을 모두 입력해주세요.");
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

        if (!await checkAdminPermission()) return;
        const revision = patchNotePermissionRevision;
        const client = patchNoteClient();
        const editor=getPatchDailyEditor();
        if(!editor){showAlert('작성 도구를 불러오지 못했습니다. 화면을 다시 열어 주세요.');return;}
        const { error } = await editor.save({
            version: version,
            release_date: date,
            title: title,
            content: content,
            is_major: isMajor
        });
        if (revision !== patchNotePermissionRevision || client !== patchNoteClient()) return;

        if(error) {
            showAlert(editor.message(error));
        } else {
            showAlert("저장했습니다.");
            // Keep any additional editing performed while the save was pending.
            if (document.getElementById('pnVersion').value === version &&
                document.getElementById('pnDate').value === date &&
                document.getElementById('pnTitle').value === title &&
                document.getElementById('pnContent').value === content &&
                document.getElementById('pnMajor').checked === isMajor) {
              document.getElementById("pnVersion").value = "";
              document.getElementById("pnTitle").value = "";
              document.getElementById("pnContent").value = "";
              document.getElementById("patchWriteForm").classList.add("hidden");
            }

            // 리스트 새로고침
            await loadPatchList();
            loadCurrentVersion();
        }
    })().catch(() => {
        showAlert('저장 결과를 확인하지 못했습니다. 목록을 확인해 주세요.');
    }).finally(() => {
        if (saveButton) {
            saveButton.disabled = false;
            saveButton.removeAttribute('aria-busy');
            saveButton.textContent = originalLabel;
        }
        patchNoteSavePromise = null;
        updatePatchNoteControls();
    });

    return patchNoteSavePromise;
}

// 5. 패치노트 삭제 (관리자용)
function deletePatchNote(id) {
    if (patchNoteDeletePromise) return patchNoteDeletePromise;
    patchNoteDeletePromise = (async () => {
    if (!Number.isSafeInteger(id) || !await checkAdminPermission()) return;
    const revision = patchNotePermissionRevision;
    const ok = await showConfirm("이 패치 내역을 삭제하시겠습니까? (복구 불가)");
    if(!ok || revision !== patchNotePermissionRevision || !await checkAdminPermission()) return;
    const client = patchNoteClient();
    const writeRevision = patchNotePermissionRevision;
    const { error } = await client
        .from('sys_home_patch_note')
        .delete()
        .eq('id', id);
    if (writeRevision !== patchNotePermissionRevision || client !== patchNoteClient()) return;

    if(error) {
        showAlert("삭제 실패: " + error.message);
    } else {
        await loadPatchList(); // 리스트 갱신
    }
    })().catch(() => {
        showAlert('삭제 결과를 확인하지 못했습니다. 목록을 확인해 주세요.');
    }).finally(() => {
        patchNoteDeletePromise = null;
        updatePatchNoteControls();
    });
    updatePatchNoteControls();
    return patchNoteDeletePromise;
}

async function retryPatchNotePermission() {
    await checkAdminPermission();
}

async function toggleWriteForm() {
    const form = document.getElementById("patchWriteForm");
    if (!form) return;
    if (!form.classList.contains('hidden')) { form.classList.add('hidden'); return; }
    if (await checkAdminPermission()) {
      const editor=getPatchDailyEditor();
      if(!editor){showAlert('작성 도구를 불러오지 못했습니다. 화면을 다시 열어 주세요.');return;}
      form.classList.remove('hidden');await editor.open();
    }
}

// 페이지 로드 시 최신 버전 체크 (선택 사항)
document.addEventListener("DOMContentLoaded", function() {
    if (document.getElementById('currentVersion')) setTimeout(loadCurrentVersion, 500);
});
;
/* shared/modal_layering_helper.js */
/*
Version: v1.0.0
Change: 2026-03-26 - Normalize Bootstrap/custom modal stacking across shared pages.
*/
(function initModalLayeringHelper() {
    const BOOTSTRAP_BASE_Z_INDEX = 1050;
    const CUSTOM_BASE_Z_INDEX = 4000;
    const Z_INDEX_STEP = 20;
    let layerSequence = 0;
    let bootstrapBound = false;
    let observerBound = false;
    let syncQueued = false;

    function isElementVisible(el) {
        if (!(el instanceof HTMLElement)) return false;
        if (el.hidden) return false;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        return true;
    } // End of isElementVisible

    function isCustomOverlay(el) {
        if (!(el instanceof HTMLElement)) return false;
        if (!el.matches('.modal-overlay, .modal-backdrop')) return false;
        if (el.classList.contains('modal')) return false;
        if (el.classList.contains('fade') && el.children.length === 0) return false;
        return el.children.length > 0;
    } // End of isCustomOverlay

    function ensureLayerOrder(el) {
        if (!(el instanceof HTMLElement)) return;
        const currentOrder = Number(el.dataset.modalLayerOrder || 0);
        if (Number.isFinite(currentOrder) && currentOrder > 0) {
            if (currentOrder > layerSequence) layerSequence = currentOrder;
            return;
        }
        el.dataset.modalLayerOrder = String(++layerSequence);
    } // End of ensureLayerOrder

    function clearLayerOrder(el) {
        if (!(el instanceof HTMLElement)) return;
        el.removeAttribute('data-modal-layer-order');
    } // End of clearLayerOrder

    function getBootstrapBackdrops() {
        return Array.from(document.querySelectorAll('.modal-backdrop')).filter((el) => !isCustomOverlay(el));
    } // End of getBootstrapBackdrops

    function syncBootstrapModalLayers() {
        const openModals = Array.from(document.querySelectorAll('.modal.show')).filter((el) => el instanceof HTMLElement);
        openModals.forEach(ensureLayerOrder);
        openModals.sort((a, b) => Number(a.dataset.modalLayerOrder || 0) - Number(b.dataset.modalLayerOrder || 0));

        openModals.forEach((modalEl, index) => {
            modalEl.style.zIndex = String(BOOTSTRAP_BASE_Z_INDEX + 5 + (index * Z_INDEX_STEP));
            modalEl.removeAttribute('aria-hidden');
        });

        const backdrops = getBootstrapBackdrops();
        backdrops.forEach((backdropEl, index) => {
            backdropEl.style.zIndex = String(BOOTSTRAP_BASE_Z_INDEX + (index * Z_INDEX_STEP));
        });

        if (openModals.length > 0) document.body.classList.add('modal-open');
    } // End of syncBootstrapModalLayers

    function syncCustomOverlayLayers() {
        const overlays = Array.from(document.querySelectorAll('.modal-overlay, .modal-backdrop')).filter(isCustomOverlay);
        const visibleOverlays = overlays.filter(isElementVisible);

        visibleOverlays.forEach(ensureLayerOrder);
        visibleOverlays.sort((a, b) => Number(a.dataset.modalLayerOrder || 0) - Number(b.dataset.modalLayerOrder || 0));

        overlays.forEach((overlayEl) => {
            if (!visibleOverlays.includes(overlayEl)) {
                overlayEl.style.zIndex = '';
                overlayEl.style.pointerEvents = '';
                clearLayerOrder(overlayEl);
            }
        });

        visibleOverlays.forEach((overlayEl, index) => {
            const isTop = index === visibleOverlays.length - 1;
            overlayEl.style.zIndex = String(CUSTOM_BASE_Z_INDEX + (index * Z_INDEX_STEP));
            overlayEl.style.pointerEvents = isTop ? 'auto' : 'none';
        });
    } // End of syncCustomOverlayLayers

    function syncModalLayersNow() {
        syncQueued = false;
        syncBootstrapModalLayers();
        syncCustomOverlayLayers();
    } // End of syncModalLayersNow

    function scheduleModalLayerSync() {
        if (syncQueued) return;
        syncQueued = true;
        window.requestAnimationFrame(syncModalLayersNow);
    } // End of scheduleModalLayerSync

    function bindBootstrapModalLayering() {
        if (bootstrapBound || !document.body) return;
        bootstrapBound = true;

        document.addEventListener('show.bs.modal', (event) => {
            const modalEl = event.target;
            if (!(modalEl instanceof HTMLElement) || !modalEl.classList.contains('modal')) return;
            ensureLayerOrder(modalEl);
            scheduleModalLayerSync();
        }, true);

        document.addEventListener('shown.bs.modal', scheduleModalLayerSync, true);
        document.addEventListener('hide.bs.modal', scheduleModalLayerSync, true);
        document.addEventListener('hidden.bs.modal', (event) => {
            const modalEl = event.target;
            if (modalEl instanceof HTMLElement && modalEl.classList.contains('modal')) {
                modalEl.style.zIndex = '';
                clearLayerOrder(modalEl);
            }
            scheduleModalLayerSync();
        }, true);
    } // End of bindBootstrapModalLayering

    function bindCustomOverlayObserver() {
        if (observerBound || !document.body) return;
        observerBound = true;

        const observer = new MutationObserver(() => {
            scheduleModalLayerSync();
        });
        observer.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['class', 'style', 'hidden', 'aria-hidden']
        });
    } // End of bindCustomOverlayObserver

    function bindModalLayering() {
        if (!document.body) return;
        bindBootstrapModalLayering();
        bindCustomOverlayObserver();
        scheduleModalLayerSync();
    } // End of bindModalLayering

    window.modalLayeringHelper = {
        bind: bindModalLayering,
        sync: scheduleModalLayerSync
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bindModalLayering, { once: true });
    } else {
        bindModalLayering();
    }
})(); // End of initModalLayeringHelper
