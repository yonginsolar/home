
    // =================================================================
    // [4] 협력단체 (Partners) - 뱃지 시스템 연동 버전
    // =================================================================

    let g_partners_list = []; // 파트너 데이터 기억용
    let partnerBadges = { rows:null, pending:null, detail:null };

    let g_total_amount = 0;
    const VILLAGE_REGION_CONFIG = Object.freeze([
      { key: 'cheoin', label: '처인구', color: '#65a36f' },
      { key: 'giheung', label: '기흥구', color: '#e5a13b' },
      { key: 'suji', label: '수지구', color: '#4e87b7' },
      { key: 'outside', label: '용인 외', color: '#d87961' }
    ]);
    const villageDashboardState = {
      stats: { count: 0, ind_count: 0, grp_count: 0, amount: 0 },
      months: [],
      selectedMonth: '',
      layouts: {},
      animationObserver: null,
      animationVisibilityBound: false,
      isSectionVisible: false
    };
    const KST_TZ_HOME = 'Asia/Seoul';
    const formatHomeKstDate = (value) => {
      if (!value) return '';
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) return '';
      return new Intl.DateTimeFormat('sv-SE', { timeZone: KST_TZ_HOME, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    };

    function getHomeMonthKey() {
      const now = new Date();
      const yyyy = new Intl.DateTimeFormat('en-CA', { timeZone: KST_TZ_HOME, year: 'numeric' }).format(now);
      const mm = new Intl.DateTimeFormat('en-CA', { timeZone: KST_TZ_HOME, month: '2-digit' }).format(now);
      return `${yyyy}-${mm}`;
    }
    /* =================================================================
       1. 디자인/애니메이션 초기화 (AOS, Counter, Scroll)
       ================================================================= */
    function initHomeAos() {
        const style = document.getElementById('homeAosStyle'), root=document.documentElement;
        if (!window.AOS || style?.media!=='all' || root.hasAttribute('data-home-aos-ready')
            || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        try {
            window.AOS.init({ duration:1000, easing:'ease-in-out', once:true });
            window.AOS.refreshHard();
            root.setAttribute('data-home-aos-ready','');
        } catch (_) {} // Base visibility remains if either optional asset fails.
    }
    document.addEventListener('DOMContentLoaded',initHomeAos,{once:true});
    document.getElementById('homeAosStyle')?.addEventListener('load',()=>queueMicrotask(initHomeAos),{once:true});

    // 헤더 스크롤 효과
    const selectHeader = document.querySelector('#header');
    if (selectHeader) {
      const headerScrolled = () => {
        if (window.scrollY > 100) selectHeader.classList.add('header-scrolled');
        else selectHeader.classList.remove('header-scrolled');
      }
      window.addEventListener('load', headerScrolled);
      onscroll = document, headerScrolled;
    }

  function getHomeMenuLinks() {
    return Array.from(document.querySelectorAll('#navbar a[href]')).filter(link => link.getClientRects().length > 0);
  }

  function syncHomeMenuBounds() {
    const navbar = document.getElementById('navbar');
    if (!navbar?.classList.contains('active')) return;
    const header = document.getElementById('header');
    const top = Math.max(0, Math.ceil(header?.getBoundingClientRect().bottom || 72)) + 8;
    const height = window.visualViewport?.height || window.innerHeight;
    navbar.style.setProperty('--home-menu-top', top + 'px');
    navbar.style.setProperty('--home-menu-height', Math.max(44, Math.floor(height - top - 16)) + 'px');
    const list = navbar.querySelector('ul');
    const focused = document.activeElement;
    if (!list || !list.contains(focused) || !focused.getClientRects().length ||
        !/^(auto|scroll)$/.test(getComputedStyle(list).overflowY)) return;
    // Keep the active link inside the resized menu, without moving the page or focus.
    const bounds = list.getBoundingClientRect(), item = focused.getBoundingClientRect();
    const visibleTop = Math.max(0, bounds.top), visibleBottom = Math.min(height, bounds.bottom);
    if (item.bottom > visibleBottom) list.scrollTop += item.bottom - visibleBottom;
    else if (item.top < visibleTop) list.scrollTop -= visibleTop - item.top;
  }

  function setHomeMenuOpen(open, restoreFocus = false) {
    const navbar = document.getElementById('navbar');
    const button = document.querySelector('.mobile-nav-toggle');
    if (!navbar || !button) return;
    navbar.classList.toggle('active', open);
    if (open) syncHomeMenuBounds();
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', open ? '메뉴 닫기' : '메뉴 열기');
    const icon = button.querySelector('i');
    icon?.classList.toggle('bi-list', !open);
    icon?.classList.toggle('bi-x', open);
    if (open) getHomeMenuLinks()[0]?.focus({ preventScroll:true });
    else if (restoreFocus && button.getClientRects().length) button.focus({ preventScroll:true });
  }

  function toggleMobileMenu() {
    if (document.documentElement.dataset.homeNavState !== 'ready') return;
    setHomeMenuOpen(!document.getElementById('navbar')?.classList.contains('active'));
  }

  window.addEventListener('resize', syncHomeMenuBounds);
  window.visualViewport?.addEventListener('resize', syncHomeMenuBounds);
  if (window.ResizeObserver && document.getElementById('header')) {
    new ResizeObserver(syncHomeMenuBounds).observe(document.getElementById('header'));
  }

  document.getElementById('navbar')?.addEventListener('click', function(e) {
    if (e.target.closest('a[href]')) setHomeMenuOpen(false, true);
  });
  document.addEventListener('keydown', function(e) {
    if (!document.getElementById('navbar')?.classList.contains('active')) return;
    if (e.key === 'Escape' || (e.key === 'Tab' && e.shiftKey && e.target === getHomeMenuLinks()[0])) {
      e.preventDefault();
      setHomeMenuOpen(false, true);
    }
  });
  document.addEventListener('focusin', function(e) {
    const navbar = document.getElementById('navbar');
    const button = document.querySelector('.mobile-nav-toggle');
    if (navbar?.classList.contains('active') && !navbar.contains(e.target) && !button?.contains(e.target)) {
      setHomeMenuOpen(false);
    }
  });
  document.addEventListener('click', function(e) {
    const navbar = document.querySelector('#navbar');
    const button = document.querySelector('.mobile-nav-toggle');
    if (navbar?.classList.contains('active') && !button?.contains(e.target) && !navbar.contains(e.target)) {
      setHomeMenuOpen(false);
    }
  });

    // 수익률 계산기
// [수정] 수익률 계산 (만원 단위 기준)
    function calculateYield() {
      const slider = document.getElementById('investmentRange');
      if(!slider) return;

      const rangeValue = Number(slider.value); // 슬라이더 값 (단위: 만원)

      // 화면 표시: "10만원", "1,500만원" 등
      document.getElementById('displayAmount').innerText = rangeValue.toLocaleString() + "만원";

      // 실제 계산 (원 단위로 변환)
      const principal = rangeValue * 10000;
      const annualYield = principal * 0.05; // 연 5% 나중에 수정할 부분 (principal * 0.05) * 0.846; (100% - 15.4% = 84.6%)
      const monthlyYield = annualYield / 12;

      // 결과 표시
      document.getElementById('displayYield').innerText = Math.floor(annualYield).toLocaleString() + "원";
      document.getElementById('displayMonthly').innerText = Math.floor(monthlyYield).toLocaleString();
    }

    // 진행률 바 애니메이션
    const observer = new IntersectionObserver((entries, observer) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          const progressBar = entry.target;
          const targetWidth = progressBar.getAttribute('aria-valuenow') + '%';
          progressBar.style.width = targetWidth;
          observer.unobserve(progressBar);
        }
      });
    }, { threshold: 0.1 });
    document.querySelectorAll('.progress-bar').forEach(bar => observer.observe(bar));


    /* =================================================================
       2. 슈퍼베이스 데이터 연동 (DB -> 홈페이지)
       ================================================================= */

    window.__noticeModalScope = 'public';

    let g_publicSectionsForLayout = null;
    window.__PUBLIC_SITE_COOP_NAME__ = window.CoopTenantHead?.coopName || '협동조합';
    const introName = document.getElementById('about-default-name');
    if (introName) introName.textContent = window.__PUBLIC_SITE_COOP_NAME__;


    function normalizePublicCoopName(value) {
        return String(value || '').trim();
    }



    function applyPublicBranding(coopName) {
        const safeName = normalizePublicCoopName(coopName) || '협동조합';
        const showYonginCert = !!document.documentElement.dataset.coopHomeMain;
        window.__PUBLIC_SITE_COOP_NAME__ = safeName;
        document.title = showYonginCert
            ? safeName + ' | 시민이 만드는 태양광 협동조합'
            : safeName;
        const brandEl = document.getElementById('siteBrandName');
        if (brandEl) brandEl.textContent = safeName;
        const opsOrgEl = document.getElementById('opsContactOrgName');
        if (opsOrgEl) opsOrgEl.textContent = safeName;
        const intro = document.getElementById('about-default-name');
        if (intro) intro.textContent = safeName;
        document.querySelectorAll('[data-yongin-cert]').forEach((el) => {
            el.hidden = !showYonginCert;
        });
        if (!showYonginCert) {
            const description = `${safeName}의 조합 소개, 활동 소식과 조합원 참여 정보를 확인하세요.`;
            const canonical = document.querySelector('link[rel="canonical"]');
            if (canonical) canonical.href = `${window.location.origin}/`;
            document.querySelectorAll('meta[name="description"], meta[property="og:description"], meta[name="twitter:description"]').forEach((el) => el.setAttribute('content', description));
            document.querySelectorAll('meta[property="og:title"], meta[name="twitter:title"]').forEach((el) => el.setAttribute('content', safeName));
        }
    }



    async function hydratePublicBranding() {
        const context = await getPublicSiteContext();
        const coopName = normalizePublicCoopName(context?.coop_name);
        if (coopName) applyPublicBranding(coopName);
        // Start only after a valid home read so manual recovery also checks the signup documents.
        if (window.parent === window && context?.coop_id) {
            window.CoopHomeSignupAvailability?.mount(window._client, { getContext: () => context });
        }
    }

    function setHighlightedHeading(element, title, highlight) {
        if (!element || !title) return;
        const safeTitle = String(title);
        const safeHighlight = String(highlight || '').trim();
        const appendText = (value) => {
            String(value || '').split(/\r?\n/).forEach((part, index) => {
                if (index > 0) element.appendChild(document.createElement('br'));
                if (part) element.appendChild(document.createTextNode(part));
            });
        };
        element.replaceChildren();
        const matchIndex = safeHighlight ? safeTitle.indexOf(safeHighlight) : -1;
        if (matchIndex < 0) {
            appendText(safeTitle);
            return;
        }
        appendText(safeTitle.slice(0, matchIndex));
        const emphasis = document.createElement('span');
        emphasis.textContent = safeHighlight;
        element.appendChild(emphasis);
        appendText(safeTitle.slice(matchIndex + safeHighlight.length));
    }

    window.CoopHomeWaveImages=(()=>{
        const preview=new URLSearchParams(location.search).get('home_preview')==='1';
        const aboutOriginal='https://ifdqlwxgqgsvnawmhlfc.supabase.co/storage/v1/object/public/assets/img/about.jpg';
        const aboutDisplay='/assets/image-display/9ab212d2e86bc30e15173bdb-1600.webp';
        const knownHero='https://ifdqlwxgqgsvnawmhlfc.supabase.co/storage/v1/object/public/assets/site-home/a4e65bb0-aa8e-4cef-a895-cd7865a67fef/1792024748607_4kobgo91.avif';
        const sizes='(min-width:1200px) 550px, (min-width:992px) 470px, (min-width:768px) 695px, calc(100vw - 32px)';
        function heroUrl(source) {
            if (preview||source!==knownHero)return source;
            const pixels=innerWidth*Math.min(devicePixelRatio||1,2);
            const width=pixels<=480?480:pixels<=800?800:1280;
            return '/assets/home-wave1/hero-'+width+'.webp';
        }
        function aboutUrl(img,source,display) {
            const responsive=!preview&&(source===aboutOriginal||display===aboutDisplay);
            if(responsive){
                img.sizes=sizes;
                img.srcset=[480,768,1200].map(width=>'/assets/home-wave1/about-'+width+'.webp '+width+'w').join(', ');
                img.width=1600;img.height=1199;
                return '/assets/home-wave1/about-768.webp';
            }
            img.removeAttribute('srcset');img.removeAttribute('sizes');
            img.removeAttribute('width');img.removeAttribute('height');
            return display;
        }
        return Object.freeze({heroUrl,aboutUrl});
    })();

    // Lazy image discovery starts after section layout, not at the browser's large lazy-load margin.
    const homePhotoJobs = new WeakMap();
    function cancelHomePhoto(img) {
        homePhotoJobs.get(img)?.disconnect();
        homePhotoJobs.delete(img);
    }
    function whenHomePhotoNear(img, render, immediate=false) {
        cancelHomePhoto(img);
        if (immediate || isHomePreviewMode || !window.IntersectionObserver) { render(); return; }
        const observer = new IntersectionObserver(entries => {
            if (homePhotoJobs.get(img) !== observer || !entries.some(entry=>entry.isIntersecting)) return;
            cancelHomePhoto(img);
            render();
        }, {rootMargin:'260px 0px'});
        homePhotoJobs.set(img,observer);
        observer.observe(img);
    }
function switchHomeNewsTab(scope) {
    const safeScope = ['local', 'regional', 'national'].includes(String(scope || '')) ? String(scope) : 'local';
    ['local', 'regional', 'national'].forEach((key) => {
        const tabEl = document.getElementById(`home-news-tab-${key}`);
        const panelEl = document.getElementById(`home-news-panel-${key}`);
        const isActive = key === safeScope;
        if (tabEl) {
            tabEl.classList.toggle('active', isActive);
            tabEl.setAttribute('aria-selected', isActive ? 'true' : 'false');
        }
        if (panelEl) panelEl.hidden = !isActive;
    });
    if (safeScope !== 'local') void publicHomeLoader?.load(`external-${safeScope}`, true);
}
window.switchHomeNewsTab = switchHomeNewsTab;
    function resolveSignupEntryHref(value, settings = g_public_home_settings) {
        const raw = String(value || '').trim();
        if (!raw || /[?#]/.test(raw)) return value;
        try {
            const target = new URL(raw, location.origin);
            if (target.origin === location.origin && !target.username && !target.password &&
                /^\/(?:signup|join)(?:\.html)?\/?$/.test(target.pathname)) {
                return settings?.signup_entry_path === 'join' ? '/join' : '/signup';
            }
        } catch { /* Keep unrelated custom links as entered. */ }
        return value;
    }
    function routeHomeSignup(settings) {
        const route = value => resolveSignupEntryHref(value, settings);
        for (const link of document.querySelectorAll('#homeSignupLink, [data-home-signup-entry]')) {
            const current = link.getAttribute('href');
            if (current !== route(current)) link.setAttribute('href', route(current));
        }
        const result = { ...settings, hero_cta_url:route(settings.hero_cta_url),
            impact_cta_url:route(settings.impact_cta_url), hero_banner_link:route(settings.hero_banner_link) };
        if (Array.isArray(settings.hero_slides)) result.hero_slides = settings.hero_slides.map(row =>
            row && typeof row === 'object' ? {...row,button_url:route(row.button_url),link_url:route(row.link_url)} : row);
        return result;
    }
    function applyPublicHomeSettings(settings, { reorder = true } = {}) {
        if (!settings || typeof settings !== 'object') return;
        settings = routeHomeSignup(settings);
        g_public_home_settings = settings;
        document.documentElement.setAttribute('data-home-signup-ready','');
        const hero = document.getElementById('hero');
        const heroTitle = document.getElementById('public-hero-title');
        const heroSubtitle = document.getElementById('public-hero-subtitle');
        const heroCta = document.getElementById('public-hero-cta');
        const heroContent = hero?.querySelector(':scope > .container');
        if (heroContent) heroContent.hidden = settings.hero_content_visible === false;
        const isOtherCoop = !!settings.coop_name && !document.documentElement.dataset.coopHomeMain;
        const usesBannerSlides = settings.hero_slides_enabled === true && Array.isArray(settings.hero_slides) && settings.hero_slides.some(s => s?.image_url);
        const hasDesktopBanner = !!String(settings.hero_image_url || '').trim();
        hero?.toggleAttribute('data-home-hero-fallback', !usesBannerSlides && !hasDesktopBanner);
        hero?.toggleAttribute('data-home-hero-mobile-only', !!String(settings.hero_mobile_image_url || '').trim()
            && settings.home_display_options?.hero?.mobile_image_source !== 'desktop');
        if (!usesBannerSlides) {
        if (settings.hero_title) setHighlightedHeading(heroTitle, settings.hero_title, settings.hero_highlight);
        else if (isOtherCoop) setHighlightedHeading(heroTitle, settings.coop_name, '');
        if (heroSubtitle) {
            heroSubtitle.textContent = String(settings.hero_subtitle ?? '');
            heroSubtitle.hidden = !heroSubtitle.textContent.trim();
        }
        if (hero && settings.hero_image_url) {
            const display=window.CoopDisplayImages?.display(settings.hero_image_url)||String(settings.hero_image_url);
            hero.style.setProperty('--hero-background-image', `url(${JSON.stringify(window.CoopHomeWaveImages.heroUrl(display))})`);
        } else if (hero) {
            hero.style.removeProperty('--hero-background-image');
        }
        if (hero) {
            hero.style.setProperty('--hero-background-position', String(settings.hero_image_position || 'center'));
            hero.style.setProperty('--hero-overlay-opacity', String(Math.max(0, Math.min(80, Number(settings.hero_overlay_percent ?? 50))) / 100));
            hero.style.setProperty('--hero-text-align', String(settings.hero_text_align || 'center'));
        }
        if (heroCta) {
            const heroLabel = String(settings.hero_cta_label || '').trim();
            const heroUrl = String(settings.hero_cta_url || '').trim();
            if (heroLabel) heroCta.textContent = heroLabel;
            if (heroUrl) heroCta.href = heroUrl;
            heroCta.hidden = !(heroLabel && heroUrl);
        }
        if(settings.text_styles?.heroTitle?.length)CoopTextStyles.paint(heroTitle,String(settings.hero_title||''),settings.text_styles.heroTitle);
        CoopTextStyles.paint(heroSubtitle,String(settings.hero_subtitle??''),settings.text_styles?.heroSubtitle);
        if(settings.hero_cta_label)CoopTextStyles.paint(heroCta,String(settings.hero_cta_label),settings.text_styles?.heroButton);
        }
        if(window.CoopHeroBanner)window.CoopHeroBanner.apply(settings);
        else window.__COOP_HERO_PENDING__=settings;
        syncHcrecBannerMemberAction();
        // The carousel owns the currently selected photo and its presentation.
        // Repainting photo 0 here would mix its caption into another photo.
        if (!(settings.hero_slides_enabled === true && settings.hero_slides?.length)) window.CoopHomeDisplay?.apply(settings);

        const isSiteMemberProfile = String(settings.runtime_profile || '') === 'site_member';
        const homeTemplate = ['community', 'simple', 'brand', 'editorial', 'campaign', 'sunlit'].includes(String(settings.home_template || ''))
            ? String(settings.home_template)
            : (isSiteMemberProfile ? 'simple' : 'community');
        document.body.classList.remove('home-template-community', 'home-template-simple', 'home-template-brand', 'home-template-editorial', 'home-template-campaign', 'home-template-sunlit');
        document.body.classList.add(`home-template-${homeTemplate}`);
        if (window.CoopHomeEnhancements) window.CoopHomeEnhancements.apply(settings);
        else window.__COOP_HOME_ENHANCEMENTS_PENDING__ = settings.home_display_options?.enhancements || {};
        window.__PUBLIC_HOME_TEMPLATE__ = homeTemplate;
        window.__PUBLIC_SITE_MEMBER_PROFILE__ = isSiteMemberProfile;
        document.body.classList.toggle('home-layout-designed', CoopHomeDesign.normalizeLayout(settings.home_layout_mode) === 'designed');
        CoopHomeDesign.applyFonts(document.body, settings.home_title_font, settings.home_body_font, settings.home_external_fonts || {});
        syncSunlitProjectLinks();
        if (reorder && Array.isArray(g_publicSectionsForLayout)) applyPublicSectionOrder(g_publicSectionsForLayout);

        const impact = document.getElementById('impact');
        const impactKicker = document.querySelector('#public-impact-kicker span');
        const impactTitle = document.getElementById('public-impact-title');
        const impactDescription = document.getElementById('public-impact-description');
        const impactImage = document.getElementById('public-impact-image');
        const impactCta = document.getElementById('public-impact-cta');
        const impactMode = ['total', 'regions', 'village'].includes(String(settings.impact_display_mode || ''))
            ? String(settings.impact_display_mode)
            : 'total';
        window.__PUBLIC_IMPACT_MODE__ = impactMode;
        window.__PUBLIC_IMPACT_REGIONS__ = Array.isArray(settings.impact_regions) ? settings.impact_regions : [];
        if (impactKicker && settings.impact_kicker) impactKicker.textContent = settings.impact_kicker;
        if (impactTitle && settings.impact_title) impactTitle.textContent = settings.impact_title;
        if (impactDescription && Object.hasOwn(settings,'impact_description')) {
            impactDescription.textContent = String(settings.impact_description ?? '');
            impactDescription.hidden = !impactDescription.textContent.trim();
        }
        if (impact) {
            if (impactImage) cancelHomePhoto(impactImage);
            const useSimpleImpact = impactMode !== 'village';
            const useBrandImpact = useSimpleImpact && homeTemplate === 'brand';
            impact.hidden = settings.impact_visible === false;
            if (settings.impact_visible !== false) impact.style.removeProperty('display');
            impact.classList.toggle('site-member-impact-simple', useSimpleImpact);
            impact.classList.toggle('brand-impact', useBrandImpact);
            impact.classList.toggle('impact-regions-mode', impactMode === 'regions');
            impact.style.setProperty('--impact-image-position', String(settings.impact_image_position || 'center'));
            if (useSimpleImpact || useBrandImpact) {
                impact.classList.remove('tenant-impact-image');
                if (settings.impact_image_url) {
                    impact.style.setProperty('--impact-background-image', `url(${JSON.stringify(window.CoopDisplayImages?.display(settings.impact_image_url)||String(settings.impact_image_url))})`);
                } else {
                    impact.style.removeProperty('--impact-background-image');
                }
            } else {
                impact.style.removeProperty('--impact-background-image');
                impact.classList.toggle('tenant-impact-image',Boolean(settings.impact_image_url));
                if (impactImage) {
                    const src = settings.impact_image_url
                        ? window.CoopDisplayImages?.display(settings.impact_image_url)||settings.impact_image_url
                        : impactImage.dataset.defaultSrc;
                    whenHomePhotoNear(impactImage,()=>{ impactImage.src = src; });
                }
            }
        }
        renderImpactRegionCards(
            impactMode === 'regions'
                ? window.__PUBLIC_IMPACT_REGIONS__.map((label) => ({ label, count: null }))
                : []
        );
        if (impactCta) {
            const impactLabel = String(settings.impact_cta_label || '').trim();
            const impactUrl = String(settings.impact_cta_url || '').trim();
            const label = impactCta.querySelector('span');
            if (label && impactLabel) label.textContent = impactLabel;
            if (impactUrl) impactCta.href = impactUrl;
            impactCta.hidden = !(impactLabel && impactUrl);
        }
        for(const [node,key,value] of [[impactKicker,'impactKicker',settings.impact_kicker],[impactTitle,'impactTitle',settings.impact_title],[impactDescription,'impactDescription',settings.impact_description],[impactCta?.querySelector('span'),'impactButton',settings.impact_cta_label]])if(value!=null)CoopTextStyles.paint(node,String(value),settings.text_styles?.[key]);

        if (isSiteMemberProfile) {
            ['calculator', 'ops-system', 'game-hall'].forEach((sectionId) => {
                const section = document.getElementById(sectionId);
                if (section) section.style.display = 'none';
                document.querySelectorAll(`#navbar a[href="#${sectionId}"]`).forEach((link) => {
                    const item = link.closest('li');
                    if (item) item.style.display = 'none';
                });
            });
        }
        const contactName = String(settings.contact_name || '').trim();
        const contactRole = String(settings.contact_role || '').trim();
        const contactPhone = String(settings.contact_phone || '').trim();
        const contactEmail = String(settings.contact_email || '').trim();
        const contactAddress = String(settings.contact_address || '').trim();
        const emailWrap = document.getElementById('public-contact-email-wrap');
        const phoneWrap = document.getElementById('public-contact-phone-wrap');
        const addressWrap = document.getElementById('public-contact-address-wrap');
        const pending = document.getElementById('public-contact-pending');
        if (contactEmail) document.getElementById('public-contact-email').textContent = contactEmail;
        if (contactPhone) {
            const suffix = [contactRole, contactName].filter(Boolean).join(' ');
            document.getElementById('public-contact-phone').textContent = suffix ? `${contactPhone} (${suffix})` : contactPhone;
        }
        if (contactAddress) document.getElementById('public-contact-address').textContent = contactAddress;
        for(const [id,key,value] of [['public-contact-email','contactEmail',contactEmail],['public-contact-address','contactAddress',contactAddress]])if(value)CoopTextStyles.paint(document.getElementById(id),value,settings.text_styles?.[key]);
        if(contactPhone){const n=document.getElementById('public-contact-phone'),suffix=[contactRole,contactName].filter(Boolean).join(' ');CoopTextStyles.paint(n,contactPhone,settings.text_styles?.contactPhone);if(suffix)n.append(document.createTextNode(` (${suffix})`));}
        {
            if (emailWrap) emailWrap.hidden = !contactEmail;
            if (phoneWrap) phoneWrap.hidden = !contactPhone;
            if (addressWrap) addressWrap.hidden = !contactAddress;
            if (pending) pending.hidden = !!(contactEmail || contactPhone || contactAddress);
            const opsPhone = document.getElementById('opsContactPhone');
            const opsEmail = document.getElementById('opsContactEmail');
            const opsPending = document.getElementById('opsContactPending');
            if (opsPhone) {
                opsPhone.hidden = !contactPhone;
                opsPhone.textContent = [contactRole, contactName, contactPhone].filter(Boolean).join(' ');
            }
            if (opsEmail) {
                opsEmail.hidden = !contactEmail;
                opsEmail.textContent = contactEmail ? `이메일 ${contactEmail}` : '';
            }
            if (opsPending) opsPending.hidden = !!(contactPhone || contactEmail);
        }

        window.__PUBLIC_SHOW_EXTERNAL_NEWS__ = settings.show_external_news !== false;
        window.__PUBLIC_SHOW_PARTNER_BADGES__ = settings.show_partner_badges !== false;
        if (!window.__PUBLIC_SHOW_EXTERNAL_NEWS__) {
            const tabs = document.getElementById('home-news-tabs');
            if (tabs) tabs.hidden = true;
            ['regional', 'national'].forEach((scope) => {
                const tab = document.getElementById(`home-news-tab-${scope}`);
                const panel = document.getElementById(`home-news-panel-${scope}`);
                if (tab) tab.hidden = true;
                if (panel) panel.hidden = true;
            });
            switchHomeNewsTab('local');
        }
        // Footer elements are mounted by their existing DOMContentLoaded listener.
        homeFooterReady.then(() => {
            if (g_public_home_settings === settings) window.applyFooterSiteProfile?.(settings);
        });
    }

    let g_homePreviewDraftApplied = false;
    let g_homePreviewLayoutDraft = null;
    // Deferred banner, text and layout helpers run in parser order. Do not let
    // optional chart, newsletter or dialog code hold the menu. The editor needs all hooks.
    const homeVisualReady = new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, {once:true}));
    const homeFooterReady = new Promise(resolve => window.addEventListener('DOMContentLoaded',resolve,{once:true}));
    const menuDesignReady = window !== window.top || new URLSearchParams(location.search).get('home_preview') === '1'
        ? homeVisualReady : new Promise(resolve => {
            if (window.CoopHeroBanner && window.CoopTextStyles && window.CoopHomeDisplay) return resolve();
            document.addEventListener('home-design-ready', () => {
                if (window.CoopHeroBanner && window.CoopTextStyles && window.CoopHomeDisplay) resolve();
            }, {once:true});
            homeVisualReady.then(resolve);
        });

    async function hydratePublicHomeSettings() {
        try {
            const { data, error } = await takeFirstHomeRead(requestHomeSettings);
            if (error) throw error;
            // The atomic home snapshot checks the host and ID before use. A legal name
            // can change in ERP while the older title is still in the public page head.
            const scopeReady = directHomeEntry || (!!data?.business_coop_id &&
                window.CoopBusinessFooter?.matches(data, (await getPublicSiteContext()) || {}));
            if (scopeReady && !isHomePreviewMode) window.CoopHeroBanner?.prepareFirst?.(routeHomeSignup(data));
            await menuDesignReady;
            if (isHomePreviewMode && g_homePreviewDraftApplied) return true;
            if (!scopeReady) {
                throw new Error('PUBLIC_SITE_SETTINGS_SCOPE_MISMATCH');
            }
            applyPublicHomeSettings({ ...(data || {}), ...(g_homePreviewLayoutDraft || {}) });
            return Boolean(data);
        } catch (error) {
            console.warn('hydratePublicHomeSettings failed:', error);
            return false;
        }
    }

    function renderImpactRegionCards(regions) {
        const grid = document.getElementById('public-impact-region-grid');
        if (!grid) return;
        const items = Array.isArray(regions) ? regions : [];
        grid.replaceChildren();
        items.forEach((item) => {
            const label = String(item?.label ?? item ?? '').trim();
            if (!label) return;
            const card = document.createElement('div');
            card.className = 'impact-region-card';
            const name = document.createElement('span');
            name.textContent = label;
            const value = document.createElement('strong');
            const rawCount = item?.count;
            const count = Number(rawCount);
            const hasCount = rawCount !== null && rawCount !== undefined && rawCount !== '' && Number.isFinite(count);
            value.textContent = hasCount ? `${Math.max(0, count).toLocaleString('ko-KR')}명` : '저장 후 집계';
            card.append(name, value);
            if (!hasCount) {
                const note = document.createElement('small');
                note.textContent = '미리보기에서는 배치만 확인할 수 있습니다.';
                card.appendChild(note);
            }
            grid.appendChild(card);
        });
        grid.hidden = grid.childElementCount === 0;
    }

    function normalizePreviewHostname(value) {
        return String(value || '').toLowerCase().replace(/^(www|erp)\./, '');
    }

    function isTrustedHomePreviewOrigin(origin) {
        try {
            const incoming = new URL(origin);
            if (incoming.protocol !== window.location.protocol) return false;
            if (incoming.port !== window.location.port) return false;
            return normalizePreviewHostname(incoming.hostname) === normalizePreviewHostname(window.location.hostname);
        } catch (_) {
            return false;
        }
    }

    const isHomePreviewMode = new URLSearchParams(window.location.search).get('home_preview') === '1';
    let g_homePreviewAboutPhotoRemoved = false;
    if (isHomePreviewMode) {
        document.documentElement.dataset.homePreview = 'true';
        let homePreviewHomeSignature = '', homePreviewInlineSignature = '';
        let homePreviewPendingDraft = null;
        let homePreviewRevision = -1, homePreviewAboutRevision = -1;
        let homePreviewAboutDraft = null, homePreviewAboutIsolated = false;
        const homePreviewToolsReady = () => typeof window.CoopTextStyles?.paint === 'function' && typeof window.CoopHomeDisplay?.apply === 'function'
            && (window.parent === window || (typeof window.CoopSitePreview?.apply === 'function'
                && typeof window.CoopSiteInline?.defer === 'function'
                && typeof window.CoopSiteInline?.refresh === 'function'));
        window.resetHomePreviewField = (field) => {
            homePreviewInlineSignature = '';
            if (String(field).startsWith('about')) window.CoopSitePreview?.invalidate('about');
            else if (String(field).startsWith('activity')) window.CoopSitePreview?.invalidate('activity');
            else homePreviewHomeSignature = '';
        };
        const setHomePreviewAboutDraft = (about, revision, isolated) => {
            if (!about || typeof about !== 'object' || Array.isArray(about) || revision < homePreviewAboutRevision
                || (revision === homePreviewAboutRevision && homePreviewAboutIsolated && !isolated)) return false;
            homePreviewAboutRevision = revision;
            homePreviewAboutIsolated = isolated;
            homePreviewAboutDraft = about;
            g_homePreviewAboutPhotoRemoved = false;
            return true;
        };
        const refreshHomePreviewAbout = () => {
            if (homePreviewAboutDraft && homePreviewToolsReady()) window.CoopSitePreview?.applyAbout?.(homePreviewAboutDraft);
        };
        const applyHomePreviewDraft = window.applyHomePreviewDraft = (settings) => {
            if (!settings || typeof settings !== 'object') return;
            const revision = Number.isSafeInteger(settings.preview_revision) ? settings.preview_revision : -1;
            if (revision < homePreviewRevision) return;
            homePreviewRevision = revision;
            // "interactive" does not mean deferred tools have executed yet.
            // Keep only the latest snapshot until the required tools are actually ready.
            if (!homePreviewToolsReady()) {
                homePreviewPendingDraft = settings;
                return;
            }
            homePreviewPendingDraft = null;
            if (window.CoopSiteInline?.defer(settings)) return;
            g_homePreviewDraftApplied = true;
            const { site_preview, inline_fields, preview_revision, ...home } = settings;
            const homeSignature = JSON.stringify(home), inlineSignature = JSON.stringify([inline_fields, site_preview?.sections]);
            if (homeSignature !== homePreviewHomeSignature) {
                applyPublicHomeSettings(settings, { reorder: !Array.isArray(site_preview?.sections) });
                homePreviewHomeSignature = homeSignature;
            }
            setHomePreviewAboutDraft(site_preview?.about,revision,false);
            const preview = {...site_preview};
            // A legacy plain-text article is HTML-escaped in the draft payload.
            // Use the original text when available; the detail renderer escapes it once.
            const activityText = inline_fields?.activityContent?.value;
            if (preview.activity && typeof activityText === 'string' && !/<[a-z][\s\S]*>/i.test(activityText)) {
                preview.activity = {...preview.activity, content:activityText};
            }
            // The whole-page payload can finish before or after the separate introduction.
            if (homePreviewAboutDraft) preview.about=homePreviewAboutDraft;
            else delete preview.about;
            const previewUpdated = window.CoopSitePreview?.apply(preview);
            if (previewUpdated || inlineSignature !== homePreviewInlineSignature) {
                window.CoopSiteInline?.refresh(settings.inline_fields, settings.site_preview?.sections, Boolean(previewUpdated));
                homePreviewInlineSignature = inlineSignature;
            }
        };
        const receiveHomePreviewMessage = (message) => {
            if (message?.type === 'coop-home-preview-settings') {
                applyHomePreviewDraft(message.settings);
            } else if (message?.type === 'coop-home-preview-about' && Number.isSafeInteger(message.revision)
                && setHomePreviewAboutDraft(message.about,message.revision,true)) {
                refreshHomePreviewAbout();
            } else if (message?.type === 'coop-home-preview-about-photo-clear' && Number.isSafeInteger(message.revision)
                && message.revision >= homePreviewAboutRevision) {
                homePreviewAboutRevision = message.revision;
                homePreviewAboutIsolated = false;
                g_homePreviewAboutPhotoRemoved = true;
                if(homePreviewAboutDraft)homePreviewAboutDraft={...homePreviewAboutDraft,image_url:''};
                window.CoopSitePreview?.invalidate('about');
                hidePublicAboutPhoto();
                refreshHomePreviewAbout();
            }
        };
        const resumeHomePreviewDraft = () => {
            if (!homePreviewToolsReady()) return;
            const pending = homePreviewPendingDraft;
            homePreviewPendingDraft = null;
            if (pending) applyHomePreviewDraft(pending);
            refreshHomePreviewAbout();
        };
        document.addEventListener('DOMContentLoaded', resumeHomePreviewDraft, { once: true });
        document.addEventListener('load', (event) => {
            const script = event.target;
            if (script?.tagName === 'SCRIPT' && /\/shared\/(site_text_styles|home_display_options|site_inline(?:_editor|_home_sections_v2)|home_preview_editor(?:_blocks_v[23])?)\.js(?:\?|$)/.test(script.src)) {
                resumeHomePreviewDraft();
            }
        }, true);
        const initialPreviewLayout = new URLSearchParams(window.location.search).get('home_preview_layout');
        if (initialPreviewLayout) {
            try {
                const padded = initialPreviewLayout.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (initialPreviewLayout.length % 4)) % 4);
                const binary = atob(padded);
                const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
                g_homePreviewLayoutDraft = JSON.parse(new TextDecoder().decode(bytes));
            } catch (error) {
                console.warn('[home preview] layout payload failed:', error);
            }
        }
        const initialPreviewToken = new URLSearchParams(window.location.search).get('home_preview_token');
        if (initialPreviewToken) {
            const storageKey = `coop-home-preview-draft:${initialPreviewToken}`;
            try {
                const storedDraft = sessionStorage.getItem(storageKey);
                if (storedDraft) applyHomePreviewDraft(JSON.parse(storedDraft));
                sessionStorage.removeItem(storageKey);
            } catch (error) {
                console.warn('[home preview] session draft failed:', error);
            }
        }
        const initialPreviewPayload = new URLSearchParams(window.location.search).get('home_preview_payload');
        if (initialPreviewPayload) {
            try {
                const padded = initialPreviewPayload.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (initialPreviewPayload.length % 4)) % 4);
                const binary = atob(padded);
                const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
                applyHomePreviewDraft(JSON.parse(new TextDecoder().decode(bytes)));
            } catch (error) {
                console.warn('[home preview] initial payload failed:', error);
            }
        }
        window.addEventListener('message', (event) => {
            if (event.source !== window.parent || !isTrustedHomePreviewOrigin(event.origin)) return;
            receiveHomePreviewMessage(event.data);
        });
        const previewChannelId = new URLSearchParams(window.location.search).get('home_preview_channel');
        if (previewChannelId && typeof BroadcastChannel === 'function') {
            const previewChannel = new BroadcastChannel(`coop-home-preview-${previewChannelId}`);
            previewChannel.addEventListener('message', (event) => {
                receiveHomePreviewMessage(event.data);
            });
            previewChannel.postMessage({ type: 'coop-home-preview-ready',aboutPreview:true });
        }
        if (window.parent !== window) {
            window.parent.postMessage({ type: 'coop-home-preview-ready',aboutPreview:true }, window.location.origin);
        }
        document.addEventListener('click', (event) => {
            const link = event.target.closest('a[href]');
            if (!link) return;
            event.preventDefault();
        }, true);
    }

    function formatPublicCertificationDate(value) {
        const safe = String(value || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(safe)) return '';
        const [year, month, day] = safe.split('-');
        return `${year}.${month}.${day}`;
    }

    function renderPublicCertifications(rows) {
        const items = Array.isArray(rows) ? rows : [];
        const hero = document.getElementById('public-hero-certifications');
        const list = document.getElementById('public-site-certifications');
        if (hero) {
            hero.replaceChildren();
            items.filter((item) => item?.is_featured === true).slice(0, 2).forEach((item) => {
                const badge = document.createElement('div');
                badge.className = 'hero-cert-badge';
                const icon = document.createElement('i');
                icon.className = 'bi bi-award-fill';
                icon.setAttribute('aria-hidden', 'true');
                const name = document.createElement('span');
                name.textContent = [item.issuer, item.name].filter(Boolean).join(' 지정 ') || item.name;
                badge.append(icon, name);
                if (item.certificate_no) {
                    const number = document.createElement('strong');
                    number.textContent = item.certificate_no;
                    badge.appendChild(number);
                }
                hero.appendChild(badge);
            });
            hero.hidden = hero.childElementCount === 0;
        }
        if (list) {
            list.replaceChildren();
            items.forEach((item) => {
                const hasLink = /^https:\/\//i.test(String(item?.public_url || ''));
                const card = document.createElement(hasLink ? 'a' : 'div');
                card.className = 'site-certification-card';
                if (hasLink) {
                    card.href = item.public_url;
                    card.target = '_blank';
                    card.rel = 'noopener noreferrer';
                }
                if (item.image_url) {
                    const img = document.createElement('img');
                    img.src = window.CoopDisplayImages?.display(item.image_url,'small')||item.image_url;
                    img.alt = `${item.name || '공식 인증'} 이미지`;
                    img.loading = 'lazy';
                    card.appendChild(img);
                } else {
                    const icon = document.createElement('span');
                    icon.className = 'cert-icon';
                    icon.innerHTML = '<i class="bi bi-patch-check-fill" aria-hidden="true"></i>';
                    card.appendChild(icon);
                }
                const copy = document.createElement('span');
                const title = document.createElement('strong');
                title.textContent = item.name || '';
                const details = document.createElement('small');
                const validUntil = formatPublicCertificationDate(item.valid_until);
                details.textContent = [item.issuer, item.certificate_no, validUntil ? `유효기간 ${validUntil}` : ''].filter(Boolean).join(' · ');
                copy.append(title, details);
                card.appendChild(copy);
                list.appendChild(card);
            });
            list.hidden = list.childElementCount === 0;
        }
    }

    async function fetchPublicCertifications(attempt) {
        try {
            const { data, error } = await readPublicHome(signal => _client.rpc('get_public_site_certifications').abortSignal(signal), attempt);
            if (error) throw error;
            renderPublicCertifications(window.CoopSitePreview?.get('certifications') || data || []);
        } catch (error) {
            console.warn('fetchPublicCertifications failed:', error);
            return false;
        }
    }



    // Public reads only: bound a stalled request and reject late/cancelled results
    // before callers update their existing DOM or memory snapshots.
    async function readPublicHome(makeQuery, attempt) {
        const controller = new AbortController();
        const cancel = () => controller.abort();
        const current = () => !controller.signal.aborted && (!attempt || attempt.isCurrent());
        let timer;
        const cancelled = new Promise((_, reject) => {
            controller.signal.addEventListener('abort', () => reject(Error('PUBLIC_READ_CANCELLED')), {once:true});
        });
        attempt?.signal.addEventListener('abort', cancel, {once:true});
        timer = setTimeout(cancel, 15000);
        try {
            if (!current()) throw Error('PUBLIC_READ_CANCELLED');
            const response = await Promise.race([Promise.resolve().then(() => makeQuery(controller.signal)), cancelled]);
            if (!current()) throw Error('PUBLIC_READ_CANCELLED');
            return response;
        } finally {
            clearTimeout(timer);
            attempt?.signal.removeEventListener('abort', cancel);
        }
    }

    function readPublicHomeScoped(query, signal) {
        return scopePublicTenant(query.abortSignal(signal));
    }



    const HOME_SECTION_DEFAULT_ORDER = CoopHomeDesign.sectionOrder;

    // The public Worker already resolves the canonical homepage profile.
    // Other tenants retain their template-managed block above the main content.
    const HOME_PROJECTS_ID = 'sunlit-projects';
    const hasManagedHomeProjects = document.querySelector('meta[name="coop-tenant-profile"]')?.content === 'hwaseong';
    function getHomeProjectsSection(sections = g_publicSectionsForLayout) {
        return hasManagedHomeProjects && Array.isArray(sections)
            ? sections.find(section => section?.id === HOME_PROJECTS_ID) : null;
    }

    function getHomeSectionOrderValue(sectionLike) {
        const id = String(sectionLike?.id || '').trim();
        const dbOrder = Number(sectionLike?.display_order);
        if (Number.isFinite(dbOrder) && dbOrder > 0) return dbOrder;
        if (Object.prototype.hasOwnProperty.call(HOME_SECTION_DEFAULT_ORDER, id)) {
            return HOME_SECTION_DEFAULT_ORDER[id];
        }
        return 9999;
    }

    function applyPublicSectionOrder(sections = []) {
        g_publicSectionsForLayout = sections;
        const orderMap = new Map();
        Object.entries(HOME_SECTION_DEFAULT_ORDER).forEach(([id, order]) => orderMap.set(id, order));
        sections.forEach((sec) => {
            const id = String(sec?.id || '').trim();
            if (!id) return;
            orderMap.set(id, getHomeSectionOrderValue(sec));
        });
        if (CoopHomeDesign.normalizeLayout(g_public_home_settings?.home_layout_mode) === 'designed') {
            (CoopHomeDesign.orders[g_public_home_settings?.home_template] || []).forEach((id, index) => orderMap.set(id, index + 1));
        }

        const mainEl = document.getElementById('main');
        const placeChanged = (parent, ordered, filtered = false) => {
            ordered.forEach((el, index) => {
                const current = filtered ? Array.from(parent.children).filter(n => n.id) : Array.from(parent.children);
                if (current[index] !== el) parent.insertBefore(el, current[index] || null);
            });
        };
        if (mainEl) {
            const projects = hasManagedHomeProjects ? document.getElementById(HOME_PROJECTS_ID) : null;
            const projectSettings = getHomeProjectsSection(sections);
            const children = Array.from(mainEl.children).filter((el) => el.id && el !== projects);
            const initialImpact = children.findIndex(el => el.id === 'impact');
            if (projects && projectSettings && initialImpact >= 0) children.splice(initialImpact + 1, 0, projects);
            const decorated = children.map((el, index) => ({
                el,
                index,
                order: orderMap.has(el.id) ? orderMap.get(el.id) : 9999
            }));
            const ordered = decorated.sort((a, b) => (a.order - b.order) || CoopHomeDesign.sectionTie(a.el.id,b.el.id) || (a.index - b.index)).map(({ el }) => el);
            // Preserve the current live placement until the site_sections row is registered.
            const impactIndex = projects && !projectSettings ? ordered.findIndex((el) => el.id === 'impact') : -1;
            if (impactIndex >= 0) ordered.splice(impactIndex + 1, 0, projects);
            placeChanged(mainEl, ordered, true);
        }

        const navList = document.querySelector('#navbar ul');
        if (navList) {
            const navItems = Array.from(navList.children).map((li, index) => {
                const link = li.querySelector('a[href^="#"]');
                const targetId = String(link?.getAttribute('href') || '').replace(/^#/, '');
                const fallbackOrder = targetId ? (HOME_SECTION_DEFAULT_ORDER[targetId] ?? 9999) : 9999;
                return {
                    li,
                    index,
                    order: targetId ? (orderMap.has(targetId) ? orderMap.get(targetId) : fallbackOrder) : 9999,
                    targetId
                };
            });
            placeChanged(navList, navItems.sort((a, b) => (a.order - b.order) || (a.index - b.index)).map(({ li }) => li));
        }
    }

    // [보안] 간단 HTML 이스케이프 & URL 검증
    function escapeHtml(value = '') {
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/\"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function escapeJsString(value = '') {
        return String(value)
            .replace(/\\/g, '\\\\')
            .replace(/'/g, '\\u0027')
            .replace(/"/g, '\\u0022')
            .replace(/&/g, '\\u0026')
            .replace(/\u2028/g, '\\u2028')
            .replace(/\u2029/g, '\\u2029')
            .replace(/\r/g, '\\r')
            .replace(/\n/g, '\\n')
            .replace(/</g, '\\u003C')
            .replace(/>/g, '\\u003E');
    }

    function safeUrl(url) {
        if (typeof url !== 'string' || !url.trim()) return null;
        try {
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
        const isSafeUrl = (value, allowDataImage = false) => {
            const raw = String(value || '').trim();
            if (!raw) return null;
            if (/^(mailto:|tel:)/i.test(raw)) return raw;
            if (allowDataImage && /^data:image\//i.test(raw)) return raw;
            try {
                const u = new URL(raw, window.location.origin);
                if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
            } catch (e) {}
            return null;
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

            const attrs = Array.from(node.attributes);
            attrs.forEach(attr => {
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
                    const safe = isSafeUrl(value, false);
                    if (!safe) node.removeAttribute('href');
                    else node.setAttribute('href', safe);
                }
                if (name === 'src') {
                    const safe = isSafeUrl(value, tag === 'IMG');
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
            timeZone: KST_TZ_HOME,
            year: 'numeric',
            month: 'long',
            day: 'numeric'
        }).format(d);
    }

    function buildNoticeTemplateHtml(n) {
        const parsed = parseNoticeContent(n.content || '');
        const docNo = n.doc_no || parsed.docNo || '';
        const receiver = parsed.receiver || '-';
        const via = parsed.via || '-';
        const title = n.title || parsed.title || '공지';
        const body = parsed.bodyLines.join('\n').trim() || '';
        const safeBody = escapeHtml(body).replace(/\n/g, '<br>');
        const dateLabel = formatKoreanDate(n.created_at);

        const html = `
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
                <div style="margin-top:8px; text-align:center; font-weight:700;">${escapeHtml(window.__PUBLIC_SITE_COOP_NAME__ || '협동조합')} 이사장</div>
            </div>
        `;
        return sanitizeHtml(html);
    }

    const homeShowAlert = window.showAlert || function(message) {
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
    window.showAlert = homeShowAlert;

    const homeShowConfirm = window.showConfirm || function(message) {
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
            okBtn.textContent = '이동';
            okBtn.style.padding = '8px 16px';
            okBtn.style.border = '1px solid #111827';
            okBtn.style.borderRadius = '8px';
            okBtn.style.background = '#111827';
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
    window.showConfirm = homeShowConfirm;

    let publicHomeBootRequest = null;
    let publicHomeLoader = null;
    let publicHomeToolRequest = null;
    let stopPlantShortcutFollow = null;

    function followPublicPlantShortcut(section) {
        stopPlantShortcutFollow?.();
        const root = document.documentElement;
        // While we own this jump, layout shifts must not also move the browser's scroll anchor.
        root.setAttribute('data-plant-shortcut-follow','');
        const events = new AbortController();
        const isCurrent = () => window.location.hash === '#progress'
            && section.hasAttribute('data-sunlit-public-progress') && section.getClientRects().length;
        const align = () => {
            const offset = Math.max(parseFloat(getComputedStyle(section).scrollMarginTop) || 0,
                Math.ceil(document.getElementById('header')?.getBoundingClientRect().bottom || 0) + 8);
            const delta = section.getBoundingClientRect().top - offset;
            if (Math.abs(delta) > 2) window.scrollTo({top:window.scrollY + delta,behavior:'instant'});
            return window.scrollY;
        };
        let expectedY = align(), frame = 0;
        const stop = () => {
            observer?.disconnect();
            window.cancelAnimationFrame(frame);
            window.clearTimeout(deadline);
            events.abort();
            if (stopPlantShortcutFollow === stop) {
                root.removeAttribute('data-plant-shortcut-follow');
                stopPlantShortcutFollow = null;
            }
        };
        const moved = () => !isCurrent() || Math.abs(window.scrollY - expectedY) > 2;
        const queueAlign = () => {
            if (frame) return;
            frame = window.requestAnimationFrame(() => {
                frame = 0;
                if (moved()) { stop(); return; }
                expectedY = align();
            });
        };
        const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(queueAlign) : null;
        const deadline = window.setTimeout(stop,15000);
        stopPlantShortcutFollow = stop;
        const watched = [document.getElementById('header'),document.getElementById('hero'),
            document.getElementById('sunlit-projects'),section.parentElement,section];
        for (let node = section.previousElementSibling; node; node = node.previousElementSibling) watched.push(node);
        for (const node of watched) if (node) observer?.observe(node);
        const options = {capture:true,passive:true,signal:events.signal};
        for (const event of ['pointerdown','touchstart','wheel','keydown','popstate','hashchange','pagehide']) {
            window.addEventListener(event,stop,options);
        }
        window.addEventListener('scroll',() => { if (moved()) stop(); },options);
        window.addEventListener('resize',queueAlign,options);
    }

    function handlePublicPlantShortcut(event) {
        if (isHomePreviewMode || event.defaultPrevented || event.button !== 0
            || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const link = event.target.closest?.('#sunlit-projects a.sunlit-plant[href="#progress"]:not([hidden])');
        const section = document.getElementById('progress');
        if (!link || !section?.hasAttribute('data-sunlit-public-progress') || !section.getClientRects().length) return;
        event.preventDefault();
        if (window.location.hash !== '#progress') window.history.pushState(window.history.state,'','#progress');
        section.querySelector('#progress-heading')?.focus({preventScroll:true});
        followPublicPlantShortcut(section);
        // If the progressive tool is still starting, it reads the same hash on start.
        publicHomeLoader?.area('progress');
    }
    document.addEventListener('click',handlePublicPlantShortcut);

    async function ensurePublicHomeLoader() {
        if (window.CoopHomeProgressive) return;
        if (!publicHomeToolRequest) publicHomeToolRequest = new Promise((resolve,reject) => {
            const script = document.createElement('script');
            script.src = '/shared/home_progressive.js?v=cf-3691930e2157438ee0eeea32d100a39c';
            script.integrity = 'sha384-Jj76baKPkjB4Pg8UqiC1fCsrh8DQXscnThdiuo+RZdB+lm/N3LFtiRA57eFwnc4Z';
            script.crossOrigin = 'anonymous';
            const timer = setTimeout(() => { script.remove(); reject(Error('TOOL_UNAVAILABLE')); },15000);
            script.onload = () => { clearTimeout(timer); window.CoopHomeProgressive ? resolve() : reject(Error('TOOL_UNAVAILABLE')); };
            script.onerror = () => { clearTimeout(timer); script.remove(); reject(Error('TOOL_UNAVAILABLE')); };
            document.head.append(script);
        }).finally(() => { publicHomeToolRequest = null; });
        return publicHomeToolRequest;
    }
    function preparePublicSectionLoads() {
        publicHomeLoader?.dispose();
        partnerBadges = { rows:null, pending:null, detail:null };
        const jobs = [
            {key:'about',targets:['about'],run:fetchAbout},
            {key:'stats',targets:['impact','calculator'],run:fetchStats},
            {key:'plants',targets:['progress','portfolio'],boundaryTargets:publicHiddenSectionIds.has('progress')?[]:['progress'],run:fetchPlants,timeoutMs:0},
            {key:'power',targets:['status'],run:fetchPowerGenerationStats,timeoutMs:0},
            {key:'certifications',targets:['hero','about'],run:fetchPublicCertifications},
            {key:'activities',targets:['activities'],statusTargets:['home-news-panel-local'],run:fetchActivities},
            {key:'history',targets:['history'],run:fetchHistory},
            {key:'partners',targets:['partners'],run:fetchPartners},
            {key:'notices',targets:['documents'],run:fetchNotices},
            {key:'faq',targets:['faq'],run:fetchFaqs},
            {key:'external-regional',targets:[],onDemand:true,statusTargets:['home-news-panel-regional'],run:attempt=>fetchExternalNews('regional',{},attempt)},
            {key:'external-national',targets:[],onDemand:true,statusTargets:['home-news-panel-national'],run:attempt=>fetchExternalNews('national',{},attempt)}
        ];
        publicHomeLoader = window.CoopHomeProgressive.create({
            jobs, eager:isHomePreviewMode,
            enabled:job => job.key.startsWith('external-')
                ? window.__PUBLIC_SHOW_EXTERNAL_NEWS__ !== false && !publicHiddenSectionIds.has('activities')
                : job.targets.some(id => (!publicHiddenSectionIds.has(id) && !document.getElementById(id)?.hidden)
                    || (isHomePreviewMode && window.CoopSitePreview?.get('openSection') === id)),
            onSettled:()=>{ if (isHomePreviewMode) window.CoopSitePreview?.restoreOpenSection?.(); window.AOS?.refresh(); }
        });
        publicHomeLoader.start();
        if (isHomePreviewMode) {
            const openSection=window.CoopSitePreview?.get('openSection');
            if (openSection) publicHomeLoader.area(openSection);
        }
        // Keep any direct section link first. Reserve only one existing slot for this public list.
        const partnersSection = document.getElementById('partners');
        if (useHwaseongPartnerPriority() && partnersSection && !partnersSection.hidden
            && !publicHiddenSectionIds.has('partners') && getComputedStyle(partnersSection).display !== 'none') {
            void publicHomeLoader.load('partners',true);
        }
        const selected = document.querySelector('.home-news-tab[aria-selected="true"]')?.id;
        if (selected === 'home-news-tab-regional' || selected === 'home-news-tab-national') void publicHomeLoader.load(`external-${selected.split('-').pop()}`,true);
    }
    async function startPublicHomeContent() {
        try {
            await ensurePublicHomeLoader();
            preparePublicSectionLoads();
            const row = document.getElementById('homeContentRetryStatus');
            if (row?.contains(document.activeElement)) {
                const main = document.getElementById('main');
                if (main) {
                    const hadTabIndex = main.hasAttribute('tabindex');
                    if (!hadTabIndex) { main.tabIndex = -1; main.addEventListener('blur', () => main.removeAttribute('tabindex'), {once:true}); }
                    main.focus({preventScroll:true});
                }
            }
            row?.remove();
            return true;
        } catch (_) {
            // A lower-page reading tool must not hide a ready, correctly scoped menu.
            if (!document.getElementById('homeContentRetryStatus')) {
                const row = document.createElement('div');
                row.id = 'homeContentRetryStatus'; row.className = 'home-read-status container py-3'; row.setAttribute('role','status');
                row.textContent = '본문을 불러오지 못했습니다. ';
                const retry = document.createElement('button');
                retry.type = 'button';
                retry.className = 'btn btn-sm btn-outline-secondary';
                retry.textContent = '다시 확인';
                retry.addEventListener('click', async () => {
                    if (publicHomeBootRequest || retry.getAttribute('aria-busy') === 'true') return;
                    retry.setAttribute('aria-busy','true');
                    retry.setAttribute('aria-disabled','true');
                    retry.textContent = '확인 중…';
                    try { await bootPublicHome(); }
                    finally {
                        retry.removeAttribute('aria-busy');
                        retry.removeAttribute('aria-disabled');
                        retry.textContent = '다시 확인';
                    }
                });
                row.append(retry);
                document.getElementById('main')?.prepend(row);
            }
            return false;
        }
    }
    document.getElementById('homeNavRetry')?.addEventListener('click', () => {
        if (publicHomeBootRequest || document.documentElement.dataset.homeNavState !== 'failed') return;
        homeSnapshotRequest = null;
        void bootPublicHome();
    });
    async function bootPublicHome() {
        if (publicHomeBootRequest) return publicHomeBootRequest;
        if (document.documentElement.dataset.homeNavState === 'ready') {
            publicHomeBootRequest = startPublicHomeContent().finally(() => { publicHomeBootRequest = null; });
            return publicHomeBootRequest;
        }
        document.documentElement.dataset.homeNavState = 'loading';
        document.getElementById('navbar')?.setAttribute('aria-busy','true');
        const toggle = document.querySelector('.mobile-nav-toggle');
        if (toggle) toggle.disabled = true;
        const retry = document.getElementById('homeNavRetry');
        if (retry) retry.hidden = true;
        publicHomeBootRequest = (async () => {
            const [,homeSettingsReady,homeSectionsReady] = await Promise.all([
                hydratePublicBranding(), hydratePublicHomeSettings(), manageSections()
            ]);
            // Both settings and order must be settled before the menu is revealed.
            if (homeSettingsReady && homeSectionsReady) applyPublicSectionOrder(g_publicSectionsForLayout || []);
            finishPublicTenantBoot(homeSettingsReady,homeSectionsReady);
            if (homeSettingsReady && homeSectionsReady) {
                await homeVisualReady;
                await startPublicHomeContent();
            }
            window.AOS?.refresh();
        })().catch(() => {
            finishPublicTenantBoot(false,false);
        }).finally(() => { publicHomeBootRequest = null; });
        return publicHomeBootRequest;
    }
    document.addEventListener('DOMContentLoaded', () => {
        // Auth does not wait for branding, public settings, photographs or lists.
        bindHomeAuthState();
        void refreshHomeAuthUi();
        if (isHomePreviewMode) void bootPublicHome();
        printConsoleSignature();
    }, {once:true});
    if(window===window.top&&!isHomePreviewMode) {
        window.addEventListener('pageshow',event=>{
            if(!event.persisted||g_public_site_context?.platform_features?.hero_join_to_capital!==true)return;
            ++homeAuthUiRevision;
            void refreshHomeAuthUi();
        });
    }

    // ★ [핵심 추가] 사진까지 다 뜨고 나서 "최종 재측량"
    // (이걸 넣어야 인터넷 느린 곳에서도 정확하게 작동합니다)
    window.addEventListener('load', () => {
        window.AOS?.refresh?.();
    });

    // [신규 기능] DB 설정에 따라 섹션과 메뉴를 끄고 켜는 함수
    const publicHiddenSectionIds = new Set();

    function syncSunlitProjectLinks() {
        const projects = document.getElementById('sunlit-projects');
        if (!projects) return;
        const templateActive = document.body.classList.contains('home-template-sunlit');
        const managed = getHomeProjectsSection();
        const ready = document.documentElement.dataset.homeNavState === 'ready'
            && !document.documentElement.hasAttribute('data-public-tenant-pending');
        const active = ready && (managed ? managed.is_visible === true : templateActive)
            && !publicHiddenSectionIds.has(HOME_PROJECTS_ID);
        projects.toggleAttribute('data-managed-home-section', !!managed);
        const progress = document.getElementById('progress');
        const publicProgress = ready && templateActive && !!progress && !progress.hidden && !publicHiddenSectionIds.has('progress');
        const revealProgress = publicProgress && !progress.hasAttribute('data-sunlit-public-progress');
        progress?.toggleAttribute('data-sunlit-public-progress', publicProgress);
        if (revealProgress && window.location.hash === '#progress') {
            // Direct links may have arrived before the public configuration was ready.
            window.requestAnimationFrame(() => {
                if (window.location.hash === '#progress' && progress.hasAttribute('data-sunlit-public-progress') && progress.getClientRects().length) {
                    progress.scrollIntoView({ block: 'start' });
                }
            });
        }
        let count = 0;
        for (const link of projects.querySelectorAll('[data-sunlit-targets]')) {
            const target = active && link.dataset.sunlitTargets.split(' ').find(id => {
                const section = document.getElementById(id);
                return section && !section.hidden && !publicHiddenSectionIds.has(id)
                    && window.getComputedStyle(section).display !== 'none';
            });
            link.hidden = !target;
            if (target) {
                link.setAttribute('href', '#' + target);
                count++;
            }
        }
        projects.querySelector('.sunlit-grid').dataset.count = String(count);
        projects.hidden = count === 0;
    }

    // Navigation follows the actual section, including empty-data sections.
    // AOS opacity does not change link availability.
    function syncPublicSectionLinks() {
        // Resolve the display of public progress before measuring its link.
        syncSunlitProjectLinks();
        document.querySelectorAll('#navbar a[href^="#"], #footer a[href*="#"]').forEach(link => {
            const id = String(link.getAttribute('href') || '').split('#')[1];
            if (!Object.prototype.hasOwnProperty.call(HOME_SECTION_DEFAULT_ORDER, id)) return;
            const section = document.getElementById(id);
            const item = link.closest('li');
            if (!item) return;
            const hidden = !section || publicHiddenSectionIds.has(id)
                || section.hidden || window.getComputedStyle(section).display === 'none';
            item.hidden = hidden;
            item.style.display = hidden ? 'none' : '';
        });
    }
    window.syncPublicSectionLinks = syncPublicSectionLinks;

    function finishPublicTenantBoot(settingsReady, sectionsReady) {
        const ready = settingsReady && sectionsReady;
        document.documentElement.dataset.homeNavState = ready ? 'ready' : 'failed';
        document.getElementById('navbar')?.setAttribute('aria-busy','false');
        const toggle = document.querySelector('.mobile-nav-toggle');
        if (toggle) toggle.disabled = !ready;
        const retry = document.getElementById('homeNavRetry');
        if (retry) retry.hidden = Boolean(ready);
        if (!document.documentElement.hasAttribute('data-public-tenant-pending')) {
            if (ready) syncPublicSectionLinks();
            else syncSunlitProjectLinks();
            if (ready && isHomePreviewMode) window.CoopSitePreview?.restoreOpenSection?.();
            return;
        }
        // A failed read must not expose another cooperative's default sections.
        if (!settingsReady || !sectionsReady) {
            // The pending root rule keeps every section hidden, without overwriting
            // its configured visibility before an explicit retry.
            return;
        }
        document.documentElement.removeAttribute('data-public-tenant-pending');
        syncPublicSectionLinks();
        if (isHomePreviewMode) window.CoopSitePreview?.restoreOpenSection?.();
    }

    async function manageSections() {
        let sections = null;
        try {
            const response = await takeFirstHomeRead(requestHomeSections);
            if (response?.error) throw response.error;
            sections = response?.data || null;
        } catch (error) {
            return false;
        }

        await menuDesignReady;

        if (!sections || (document.documentElement.hasAttribute('data-public-tenant-pending') && !sections.length)) return false;

        sections = window.CoopSitePreview?.get('sections') || sections;
        applyPublicSectionOrder(sections);
        publicHiddenSectionIds.clear();

        sections.forEach(sec => {
            // DB에서 is_visible이 false(거짓)인 경우
            if (sec.is_visible === false) {
                publicHiddenSectionIds.add(String(sec.id));

                // 1. 본문 섹션 숨기기
                const sectionEl = document.getElementById(sec.id);
                if (sectionEl) {
                    sectionEl.style.display = 'none'; // 아예 안 보이게 처리
                }

            }
        });
        syncPublicSectionLinks();
        window.CoopSitePreview?.refresh();
        return true;
    }

    if (!isHomePreviewMode) void bootPublicHome();
