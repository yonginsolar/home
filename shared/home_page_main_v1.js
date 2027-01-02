    // [1] 통계 데이터
// [1] 통계 데이터 (수정됨: 공개 함수 RPC 호출)
// [1] 통계 데이터 (업그레이드 버전)
async function fetchStats(attempt) {
      const impactMode = String(window.__PUBLIC_IMPACT_MODE__ || (window.__PUBLIC_SITE_MEMBER_PROFILE__ === true ? 'total' : 'village'));
      if (impactMode !== 'village') {
        const { data: stats, error: statsError } = await readPublicHome(signal => _client.rpc('get_public_stats').abortSignal(signal), attempt);
        if (statsError || !stats) return false;
        const normalizedStats = normalizeVillageStats(stats);
        updateCounter('stat-total-members', normalizedStats.count);
        updateCounter('stat-total-amount', normalizedStats.amount);
        updateCounter('stat-ind-members', normalizedStats.ind_count);
        updateCounter('stat-grp-members', normalizedStats.grp_count);
        g_total_amount = normalizedStats.amount;
        setupCalculator(g_total_amount);
        updatePublicStatsTimestamp(new Date());
        if (impactMode === 'regions') {
          if (isHomePreviewMode) {
            renderImpactRegionCards((window.__PUBLIC_IMPACT_REGIONS__ || []).map((label) => ({ label, count: null })));
            return;
          }
          const { data: regionPayload, error: regionError } = await readPublicHome(signal => _client.rpc('get_public_impact_region_stats').abortSignal(signal), attempt);
          if (regionError) {
            console.warn('get_public_impact_region_stats failed:', regionError);
            return false;
          } else {
            renderImpactRegionCards(regionPayload?.regions || []);
          }
        } else {
          renderImpactRegionCards([]);
        }
        return;
      }

      const { data: timelinePayload, error: timelineError } = await readPublicHome(signal => _client.rpc('get_public_village_timeline').abortSignal(signal), attempt);
      const actualMonths = normalizeVillageTimelineMonths(timelinePayload);

      if (!timelineError && actualMonths.length > 0) {
        const latestMonth = actualMonths[actualMonths.length - 1];
        hydrateVillageDashboard(latestMonth, actualMonths);
        g_total_amount = latestMonth.amount;
        setupCalculator(g_total_amount);
        updatePublicStatsTimestamp(timelinePayload?.generated_at || new Date());
        return;
      }

      console.warn('get_public_village_timeline failed:', timelineError);
      const { data: stats, error: statsError } = await readPublicHome(signal => _client.rpc('get_public_stats').abortSignal(signal), attempt);
      if (statsError || !stats) {
        console.warn('get_public_stats fallback failed:', statsError);
        return false;
      }

      const fallbackMonths = getVillageMonthEntries();
      const latestFallback = fallbackMonths[fallbackMonths.length - 1];
      Object.assign(latestFallback, normalizeVillageStats(stats));
      latestFallback.demographics = normalizeVillageDemographics(null, latestFallback);
      hydrateVillageDashboard(stats, fallbackMonths, true);
      g_total_amount = Math.max(0, Number(stats.amount || 0));
      setupCalculator(g_total_amount);
      updatePublicStatsTimestamp(new Date());
    }

function getVillageMonthEntries() {
      const entries = [];
      const currentMonthParts = getHomeMonthKey().split('-').map(Number);
      const currentYear = currentMonthParts[0];
      const currentMonthIndex = currentMonthParts[1] - 1;

      for (let offset = 2; offset >= 0; offset -= 1) {
        const monthDate = new Date(Date.UTC(currentYear, currentMonthIndex - offset, 1));
        const year = monthDate.getUTCFullYear();
        const month = String(monthDate.getUTCMonth() + 1).padStart(2, '0');
        entries.push({
          key: `${year}-${month}`,
          label: offset === 0 ? '현재' : `${month}월`,
          fullLabel: `${year}.${month}`,
          count: 0,
          ind_count: 0,
          grp_count: 0,
          amount: 0,
          regions: { cheoin: 0, giheung: 0, suji: 0, outside: 0 },
          demographics: {
            individuals: 0,
            groups: 0,
            gender: { male: 0, female: 0, unknown: 0 },
            age: { under_40: 0, age_40_59: 0, age_60_plus: 0, unknown: 0 }
          }
        });
      }

      return entries;
    }

function normalizeVillageStats(stats) {
      return {
        count: Math.max(0, Number(stats?.count || 0)),
        ind_count: Math.max(0, Number(stats?.ind_count || 0)),
        grp_count: Math.max(0, Number(stats?.grp_count || 0)),
        amount: Math.max(0, Number(stats?.amount || 0))
      };
    }

function normalizeVillageDemographics(demographics, stats) {
      return {
        individuals: Math.max(0, Number(stats?.ind_count || 0)),
        groups: Math.max(0, Number(demographics?.groups ?? stats?.grp_count ?? 0)),
        gender: {
          male: Math.max(0, Number(demographics?.gender?.male || 0)),
          female: Math.max(0, Number(demographics?.gender?.female || 0)),
          unknown: Math.max(0, Number(demographics?.gender?.unknown || 0))
        },
        age: {
          under_40: Math.max(0, Number(demographics?.age?.under_40 || 0)),
          age_40_59: Math.max(0, Number(demographics?.age?.age_40_59 || 0)),
          age_60_plus: Math.max(0, Number(demographics?.age?.age_60_plus || 0)),
          unknown: Math.max(0, Number(demographics?.age?.unknown || 0))
        }
      };
    }

function normalizeVillageTimelineMonths(payload) {
      const currentMonthKey = getHomeMonthKey();
      const sourceMonths = Array.isArray(payload?.months) ? payload.months : [];

      return sourceMonths.map(function normalizeMonth(month) {
        const key = String(month?.key || '');
        const monthNumber = key.slice(5, 7);
        const stats = normalizeVillageStats(month);
        return {
          key: key,
          label: key === currentMonthKey ? '현재' : `${monthNumber}월`,
          fullLabel: key.replace('-', '.'),
          count: stats.count,
          ind_count: stats.ind_count,
          grp_count: stats.grp_count,
          amount: stats.amount,
          regions: {
            cheoin: Math.max(0, Number(month?.regions?.cheoin || 0)),
            giheung: Math.max(0, Number(month?.regions?.giheung || 0)),
            suji: Math.max(0, Number(month?.regions?.suji || 0)),
            outside: Math.max(0, Number(month?.regions?.outside || 0))
          },
          demographics: normalizeVillageDemographics(month?.demographics, stats)
        };
      }).filter(function keepValidMonth(month) {
        return /^\d{4}-\d{2}$/.test(month.key);
      });
    }

function getVillageRegionCounts(month) {
      return VILLAGE_REGION_CONFIG.map(function mapRegion(region) {
        return {
          key: region.key,
          label: region.label,
          color: region.color,
          count: Math.max(0, Number(month?.regions?.[region.key] || 0))
        };
      });
    }

function isVillageLowResourceDevice() {
      const isMobileViewport = window.matchMedia && window.matchMedia('(max-width: 767px)').matches;
      const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const savesData = Boolean(navigator.connection?.saveData);
      const lowCpuCount = Number(navigator.hardwareConcurrency || 0) > 0 && Number(navigator.hardwareConcurrency) <= 4;
      const lowMemory = Number(navigator.deviceMemory || 0) > 0 && Number(navigator.deviceMemory) <= 4;
      return Boolean(isMobileViewport || prefersReducedMotion || savesData || lowCpuCount || lowMemory);
    }

function syncVillageAnimationState() {
      const impact = document.getElementById('impact');
      if (!impact) return;
      impact.classList.toggle('village-animation-paused', document.hidden || !villageDashboardState.isSectionVisible);
    }

function setupVillageAnimationBudget() {
      const impact = document.getElementById('impact');
      if (!impact) return;

      impact.classList.toggle('village-low-motion', isVillageLowResourceDevice());

      if (!villageDashboardState.animationObserver && 'IntersectionObserver' in window) {
        villageDashboardState.animationObserver = new IntersectionObserver(function observeVillageImpact(entries) {
          villageDashboardState.isSectionVisible = Boolean(entries[0]?.isIntersecting);
          syncVillageAnimationState();
        }, { rootMargin: '100px 0px' });
        villageDashboardState.animationObserver.observe(impact);
      } else if (!('IntersectionObserver' in window)) {
        villageDashboardState.isSectionVisible = true;
      }

      if (!villageDashboardState.animationVisibilityBound) {
        villageDashboardState.animationVisibilityBound = true;
        document.addEventListener('visibilitychange', syncVillageAnimationState);
      }
      syncVillageAnimationState();
    }

function formatVillageWon(value) {
      const amount = Math.max(0, Math.round(Number(value || 0)));
      return `${amount.toLocaleString('ko-KR')}원`;
    }

function formatVillageCompactWon(value) {
      const amount = Math.max(0, Math.round(Number(value || 0)));
      if (amount >= 100000000) {
        const eok = amount / 100000000;
        return `${eok.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}억원`;
      }
      if (amount >= 10000) return `${Math.round(amount / 10000).toLocaleString('ko-KR')}만원`;
      return `${amount.toLocaleString('ko-KR')}원`;
    }

function buildVillageWeightedKeys(weightEntries, totalSlots, fallbackKey) {
      const safeSlots = Math.max(0, Math.floor(Number(totalSlots || 0)));
      if (safeSlots === 0) return [];

      const entries = weightEntries.map(function normalizeWeight(entry) {
        return { key: entry.key, weight: Math.max(0, Number(entry.weight || 0)), count: 0, fraction: 0 };
      }).filter(function keepWeightedEntry(entry) {
        return entry.weight > 0;
      });
      const totalWeight = entries.reduce(function sumWeight(sum, entry) {
        return sum + entry.weight;
      }, 0);
      if (totalWeight <= 0) return Array(safeSlots).fill(fallbackKey);

      let assigned = 0;
      entries.forEach(function allocateBaseCount(entry) {
        const rawCount = (entry.weight / totalWeight) * safeSlots;
        entry.count = Math.floor(rawCount);
        entry.fraction = rawCount - entry.count;
        assigned += entry.count;
      });
      entries.sort(function sortRemainder(a, b) {
        return b.fraction - a.fraction || String(a.key).localeCompare(String(b.key));
      });
      for (let index = 0; index < safeSlots - assigned; index += 1) {
        entries[index % entries.length].count += 1;
      }

      const positionedKeys = [];
      entries.forEach(function positionCategory(entry, categoryIndex) {
        for (let index = 0; index < entry.count; index += 1) {
          positionedKeys.push({
            key: entry.key,
            position: ((index + 0.5) / entry.count) + (categoryIndex * 0.0001)
          });
        }
      });
      positionedKeys.sort(function sortPosition(a, b) {
        return a.position - b.position;
      });
      return positionedKeys.map(function takeKey(entry) {
        return entry.key;
      });
    }

function buildVillageAvatarProfiles(demographics, totalSlots) {
      const typeKeys = buildVillageWeightedKeys([
        { key: 'person', weight: demographics?.individuals },
        { key: 'group', weight: demographics?.groups }
      ], totalSlots, 'person');
      const personSlots = typeKeys.filter(function countPerson(type) {
        return type === 'person';
      }).length;
      const genderKeys = buildVillageWeightedKeys([
        { key: 'male', weight: demographics?.gender?.male },
        { key: 'female', weight: demographics?.gender?.female },
        { key: 'neutral', weight: demographics?.gender?.unknown }
      ], personSlots, 'neutral');
      const ageKeys = buildVillageWeightedKeys([
        { key: 'young', weight: demographics?.age?.under_40 },
        { key: 'adult', weight: Number(demographics?.age?.age_40_59 || 0) + Number(demographics?.age?.unknown || 0) },
        { key: 'senior', weight: demographics?.age?.age_60_plus }
      ], personSlots, 'adult');
      let personIndex = 0;

      return typeKeys.map(function buildProfile(type) {
        if (type === 'group') return { type: 'group', gender: 'neutral', age: 'adult' };
        const profile = {
          type: 'person',
          gender: genderKeys[personIndex] || 'neutral',
          age: ageKeys[personIndex] || 'adult'
        };
        personIndex += 1;
        return profile;
      });
    }

function createVillageAvatarSprite(extraClass) {
      const sprite = document.createElement('span');
      sprite.className = `village-avatar-sprite${extraClass ? ` ${extraClass}` : ''}`;
      sprite.setAttribute('aria-hidden', 'true');

      const hair = document.createElement('span');
      hair.className = 'village-avatar-hair';
      const face = document.createElement('span');
      face.className = 'village-avatar-face';
      const body = document.createElement('span');
      body.className = 'village-avatar-body';
      const leftLeg = document.createElement('span');
      leftLeg.className = 'village-avatar-leg village-avatar-leg-left';
      const rightLeg = document.createElement('span');
      rightLeg.className = 'village-avatar-leg village-avatar-leg-right';

      sprite.append(hair, face, body, leftLeg, rightLeg);
      return sprite;
    }

function createVillageAvatar(region, topPercent, leftPercent, index, profile) {
      const skinColors = ['#ffd3b0', '#f3bc91', '#d9966b', '#b97853'];
      const hairColors = ['#2f2824', '#55392c', '#774d30', '#3d302b', '#9a6a39'];
      const safeProfile = profile || { type: 'person', gender: 'neutral', age: 'adult' };
      const avatar = document.createElement('span');
      avatar.className = `village-avatar is-${safeProfile.type} is-gender-${safeProfile.gender} is-age-${safeProfile.age}`;
      avatar.style.top = `${topPercent}%`;
      avatar.style.left = `${leftPercent}%`;
      avatar.style.zIndex = String(20 + Math.round(topPercent));
      avatar.style.setProperty('--avatar-color', region.color);
      avatar.style.setProperty('--avatar-skin', skinColors[index % skinColors.length]);
      avatar.style.setProperty('--avatar-hair', hairColors[(index * 2) % hairColors.length]);
      avatar.style.animationDelay = `${(index % 7) * -0.31}s`;
      avatar.setAttribute('aria-hidden', 'true');
      if (safeProfile.type === 'group') avatar.appendChild(createVillageAvatarSprite('is-companion'));
      avatar.appendChild(createVillageAvatarSprite());
      return avatar;
    }

function createVillageCoinDot(topPercent, leftPercent, index) {
      const coin = document.createElement('span');
      coin.className = 'village-coin-dot';
      coin.style.top = `${topPercent}%`;
      coin.style.left = `${leftPercent}%`;
      coin.style.zIndex = String(20 + Math.round(topPercent));
      coin.style.animationDelay = `${(index % 6) * -0.37}s`;
      coin.setAttribute('aria-hidden', 'true');
      return coin;
    }

function getVillageCoinCount(selectedAmount) {
      const amount = Math.max(0, Number(selectedAmount || 0));
      if (amount <= 0) return 0;

      const firstTierAmount = Math.min(amount, 100000000);
      const firstTierCoins = Math.ceil(firstTierAmount / 2000000);
      const growthCoins = amount > 100000000
        ? Math.ceil((amount - 100000000) / 5000000)
        : 0;
      return Math.min(300, Math.max(12, firstTierCoins + growthCoins));
    }

function getVillageLayout(month, regions, selectedAmount) {
      if (villageDashboardState.layouts[month.key]) return villageDashboardState.layouts[month.key];

      const layout = { regions: {}, vault: [] };
      const regionDotCounts = regions.map(function getRegionDotCount(region) {
        return Math.min(18, Math.max(region.count > 0 ? 3 : 0, Math.ceil(region.count / 6)));
      });
      const totalAvatarSlots = regionDotCounts.reduce(function sumSlots(sum, count) {
        return sum + count;
      }, 0);
      const profiles = buildVillageAvatarProfiles(month.demographics, totalAvatarSlots);
      let profileIndex = 0;

      regions.forEach(function createRegionLayout(region, regionIndex) {
        const dotCount = regionDotCounts[regionIndex];
        layout.regions[region.key] = [];

        for (let index = 0; index < dotCount; index += 1) {
          layout.regions[region.key].push({
            top: 10 + (Math.random() * 76),
            left: 5 + (Math.random() * 84),
            profile: profiles[profileIndex] || { type: 'person', gender: 'neutral', age: 'adult' }
          });
          profileIndex += 1;
        }
      });

      const coinCount = getVillageCoinCount(selectedAmount);
      for (let index = 0; index < coinCount; index += 1) {
        layout.vault.push({
          top: 8 + (Math.random() * 78),
          left: 4 + (Math.random() * 86)
        });
      }

      villageDashboardState.layouts[month.key] = layout;
      return layout;
    }

function createVillageCrowdContainer(zone, label) {
      const crowd = document.createElement('div');
      crowd.className = 'village-crowd';
      crowd.dataset.zone = zone;
      crowd.setAttribute('aria-label', label);
      return crowd;
    }

function createVillageMonthLayer(month) {
      const regions = getVillageRegionCounts(month);
      const selectedAmount = Math.max(0, Number(month.amount || 0));
      const layout = getVillageLayout(month, regions, selectedAmount);
      const layer = document.createElement('div');
      layer.className = 'village-month-layer';
      layer.dataset.month = month.key;
      layer.hidden = true;
      layer.setAttribute('aria-hidden', 'true');

      regions.forEach(function renderRegion(region) {
        const crowd = createVillageCrowdContainer(region.key, `${region.label} 참여 도트`);
        const fragment = document.createDocumentFragment();
        (layout.regions[region.key] || []).forEach(function renderAvatar(position, index) {
          fragment.appendChild(createVillageAvatar(region, position.top, position.left, index, position.profile));
        });
        crowd.appendChild(fragment);
        layer.appendChild(crowd);
      });

      const vaultCrowd = createVillageCrowdContainer('vault', '출자금 참여 도트');
      const vaultFragment = document.createDocumentFragment();
      layout.vault.forEach(function renderCoin(position, index) {
        vaultFragment.appendChild(createVillageCoinDot(position.top, position.left, index));
      });
      vaultCrowd.appendChild(vaultFragment);
      layer.appendChild(vaultCrowd);
      return layer;
    }

function renderVillageMonthLayers() {
      const stack = document.getElementById('village-layer-stack');
      if (!stack) return;

      const fragment = document.createDocumentFragment();
      villageDashboardState.months.forEach(function renderMonthLayer(month) {
        fragment.appendChild(createVillageMonthLayer(month));
      });
      stack.replaceChildren(fragment);
    }

function showVillageMonthLayer(selectedMonth) {
      document.querySelectorAll('.village-month-layer').forEach(function updateLayer(layer) {
        const isActive = layer.dataset.month === selectedMonth;
        layer.hidden = !isActive;
        layer.classList.toggle('is-active', isActive);
        layer.setAttribute('aria-hidden', isActive ? 'false' : 'true');
      });
    }

function updateVillageRegionLabels(regions, selectedAmount) {
      regions.forEach(function updateRegion(region) {
        const label = document.getElementById(`village-label-${region.key}`);
        if (label) label.innerHTML = `${region.label}<br><strong>${region.count.toLocaleString('ko-KR')}명</strong>`;
        const mobileLabel = document.getElementById(`village-mobile-${region.key}`);
        if (mobileLabel) mobileLabel.textContent = `${region.count.toLocaleString('ko-KR')}명`;
      });

      const vaultLabel = document.getElementById('village-label-vault');
      if (vaultLabel) vaultLabel.innerHTML = `함께 모은<br><strong>${formatVillageCompactWon(selectedAmount)}</strong>`;
      const mobileVaultLabel = document.getElementById('village-mobile-vault');
      if (mobileVaultLabel) mobileVaultLabel.textContent = formatVillageWon(selectedAmount);
      const board = document.getElementById('village-vault-board');
      if (board) board.textContent = `에너지 자립 기금 ${formatVillageWon(selectedAmount)}`;
    }

function updateVillageTimelineButtons(selectedMonth) {
      document.querySelectorAll('.timeline-tab-button').forEach(function updateButton(button) {
        const isActive = button.dataset.month === selectedMonth;
        button.classList.toggle('is-active', isActive);
        button.setAttribute('aria-selected', isActive ? 'true' : 'false');
        button.tabIndex = isActive ? 0 : -1;
      });
    }

function switchTimelineMonth(selectedMonth) {
      const month = villageDashboardState.months.find(function findMonth(item) {
        return item.key === selectedMonth;
      }) || villageDashboardState.months[villageDashboardState.months.length - 1];
      if (!month) return;
      if (villageDashboardState.selectedMonth === month.key) {
        updateVillageTimelineButtons(month.key);
        return;
      }

      villageDashboardState.selectedMonth = month.key;
      const selectedCount = Math.max(0, Number(month.count || 0));
      const selectedAmount = Math.max(0, Number(month.amount || 0));
      const regions = getVillageRegionCounts(month);

      updateVillageRegionLabels(regions, selectedAmount);
      showVillageMonthLayer(month.key);
      updateVillageTimelineButtons(month.key);

      const monthLabel = document.getElementById('village-selected-month');
      if (monthLabel) monthLabel.textContent = month.label === '현재' ? '현재 실시간 현황' : `${month.fullLabel} 월말`;
      const summary = document.getElementById('village-selected-summary');
      if (summary) summary.textContent = `조합원 ${selectedCount.toLocaleString('ko-KR')}명 · 자립 기금 ${formatVillageCompactWon(selectedAmount)}`;
    }
    window.switchTimelineMonth = switchTimelineMonth;

function renderVillageTimelineButtons() {
      const tabBar = document.getElementById('timeline-tab-bar');
      if (!tabBar) return;
      tabBar.replaceChildren();

      villageDashboardState.months.forEach(function renderMonth(month) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'timeline-tab-button';
        button.dataset.month = month.key;
        button.setAttribute('role', 'tab');
        button.setAttribute('aria-selected', 'false');
        button.textContent = month.label;
        button.addEventListener('click', function handleTimelineClick() {
          switchTimelineMonth(month.key);
        });
        tabBar.appendChild(button);
      });
    }

function hydrateVillageDashboard(stats, months, isFallback) {
      villageDashboardState.stats = normalizeVillageStats(stats);
      setupVillageAnimationBudget();
      updateCounter('stat-total-members', villageDashboardState.stats.count);
      updateCounter('stat-total-amount', villageDashboardState.stats.amount);
      updateCounter('stat-ind-members', villageDashboardState.stats.ind_count);
      updateCounter('stat-grp-members', villageDashboardState.stats.grp_count);
      const availableMonths = Array.isArray(months) && months.length > 0
        ? months
        : getVillageMonthEntries();
      villageDashboardState.months = availableMonths.slice(-3);
      villageDashboardState.layouts = {};
      renderVillageTimelineButtons();
      renderVillageMonthLayers();
      const latestMonth = villageDashboardState.months[villageDashboardState.months.length - 1];
      if (latestMonth) switchTimelineMonth(latestMonth.key);
      const notice = document.getElementById('village-demo-notice');
      if (notice) {
        notice.innerHTML = isFallback
          ? '<i class="bi bi-exclamation-circle"></i> 월별 이력을 불러오지 못해 현재 전체 현황만 표시하고 있습니다.'
          : '<i class="bi bi-clock-history"></i> 최근 3개월 실제 현황이며, 아바타 구성은 월별 전체 연령대·성별·단체 비율을 반영합니다.';
      }
    }

function formatPublicStatsTimestamp(dateLike) {
      const date = dateLike instanceof Date ? dateLike : new Date(dateLike);
      if (!date || Number.isNaN(date.getTime())) return '';
      return new Intl.DateTimeFormat('ko-KR', {
        timeZone: 'Asia/Seoul',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).format(date).replace(/\.\s?/g, '.').trim();
    }

function updatePublicStatsTimestamp(dateLike) {
      const el = document.getElementById('public-stats-timestamp');
      if (!el) return;
      const formatted = formatPublicStatsTimestamp(dateLike);
      el.textContent = formatted ? `실시간 집계 · ${formatted} 기준` : '실시간 집계';
    }

function formatPublicPowerDate(value) {
      if (!value) return '';
      const date = new Date(String(value).length <= 10 ? `${value}T00:00:00+09:00` : value);
      if (Number.isNaN(date.getTime())) return '';
      return new Intl.DateTimeFormat('ko-KR', {
        timeZone: 'Asia/Seoul',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(date).replace(/\.\s?/g, '.').replace(/\.$/, '');
    }

function renderPublicPowerStats(stats) {
      const operatingEl = document.getElementById('power-stat-operating-count');
      const stampEl = document.getElementById('public-power-stats-timestamp');
      if (!operatingEl || !stampEl) return;
      for (const [key, value] of [['latest-day', stats.latest_day_total_kwh], ['month', stats.current_month_total_kwh], ['cumulative', stats.cumulative_total_kwh]]) {
        const number = document.getElementById('power-stat-' + key + '-kwh');
        const unit = document.getElementById('power-stat-' + key + '-unit');
        const parts = window.CoopEnergyUnitFormat?.formatParts(value);
        if (number) {
          number.textContent = parts?.valueText ?? '—';
          if (parts?.scaled) number.title = parts.exactKwhText;
          else number.removeAttribute('title');
        }
        if (unit) {
          unit.textContent = '(' + (parts?.unit ?? 'kWh') + ')';
          window.CoopEnergyUnitFormat?.highlightUnit?.(unit);
        }
      }
      operatingEl.innerText = Number(stats.operating_plant_count || 0).toLocaleString('ko-KR');

	      const latestDateText = formatPublicPowerDate(stats.latest_generation_date);
              const participationCount = Number(stats.participating_project_count || 0);
	      stampEl.textContent = latestDateText
	        ? `최근 입력일 · ${latestDateText} 기준${participationCount > 0 ? ' · 참여형은 조합 참여분 반영' : ''}`
	        : '발전량 입력 대기 중';
	    }

let g_public_generation_trend = null;
function getPublicGenerationTrend() {
      return g_public_generation_trend ||= window.CoopPublicGenerationTrend?.create({
        host: document.getElementById('public-generation-trend'), client: _client,
        getContext: getPublicSiteContext, read: readPublicHome
      }) || null;
    }

let g_public_home_monitor = null;
async function getPublicHomeMonitor() {
      if (g_public_home_monitor) return g_public_home_monitor;
      const context = await getPublicSiteContext();
      if (g_public_home_monitor) return g_public_home_monitor;
      g_public_home_monitor = window.CoopPublicPowerMonitor?.create({
        context, hostname: window.location.hostname, client: _client,
        onGenerationMonths: (plants, now, current, history) => getPublicGenerationTrend()?.renderMonitor(plants, now, current, history),
        onGenerationMonthsIssue: retain => getPublicGenerationTrend()?.monitorIssue(retain),
        onPlantDetails: isHomePreviewMode ? null : (plant, trigger) => {
          const id = typeof plant.sitePlantId === 'string' ? plant.sitePlantId : '';
          const site = id && g_plants_list.find(p => p.id === id && p.status === '운영중');
          openProgressPlantDetail(site ? {...plant, location:site.location || plant.location,
            image_url:site.image_url, image_fit:site.image_fit, image_focus:site.image_focus,
            public_note:site.public_note, completion_date:site.completion_date} : plant,
            trigger, 'monitor');
        }
      }) || null;
      return g_public_home_monitor;
    }

async function fetchPowerGenerationStats(attempt) {
      const monitor = await readPublicHome(() => getPublicHomeMonitor(), attempt);
      if (monitor) { await monitor.refresh(); return; }
      const { data, error } = await readPublicHome(signal => _client.rpc('get_public_power_generation_stats').abortSignal(signal), attempt);
      if (error) {
        void getPublicGenerationTrend()?.refreshLogs();
        console.warn('fetchPowerGenerationStats failed:', error);
        return false;
      }
      renderPublicPowerStats(data || {});
      void getPublicGenerationTrend()?.refreshLogs(data?.latest_generation_date === null);
    }

/* =================================================================
   전역 변수 선언 (데이터 보관용)
   ================================================================= */

let g_plants_list = [];    // 모달 연결을 위해 발전소 전체 데이터 저장
let g_activity_list = [];  // 활동 내역 상세 모달 연결용 데이터 저장
let g_external_news = { regional: [], national: [] };
let g_external_news_has_more = { regional: false, national: false };
const externalNewsOffset = { regional: 0, national: 0 };
let g_external_news_loading = { regional: false, national: false };
let g_external_news_detail_trigger = null;
let g_activity_detail_trigger = null;
const ACTIVITY_PAGE_SIZE = 3;
const EXTERNAL_NEWS_PAGE_SIZE = 5;
let g_activity_has_more = true;
let g_activity_loading_more = false;
let g_activity_next_offset = 0;
const g_activity_detail_cache = new Map();
// These public reads belong to this document's registered tenant, not an Auth cache.
const g_activity_detail_requests = new Map();
let g_activity_detail_revision = 0;
const publicNewsAttempts = new Map();

function beginPublicNewsRead(key, parent) {
    publicNewsAttempts.get(key)?.cancel();
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const attempt = {
        signal: controller.signal, cancel,
        owns: () => publicNewsAttempts.get(key) === attempt,
        isCurrent: () => attempt.owns() && !controller.signal.aborted && (!parent || parent.isCurrent()),
        finish: () => parent?.signal.removeEventListener('abort', cancel)
    };
    publicNewsAttempts.set(key, attempt);
    parent?.signal.addEventListener('abort', cancel, {once:true});
    return attempt;
}

function publicNewsReadFailure(key) {
    const container = document.getElementById(key === 'activities' ? 'activities-container' : `${key}-news-list`);
    if (!container) return;
    if (document.getElementById(`home-news-retry-${key}`)) return;
    const row = document.createElement('div');
    row.id = `home-news-retry-${key}`;
    row.className = 'home-read-status py-3';
    row.setAttribute('role', 'status');
    row.textContent = '다음 소식을 불러오지 못했습니다.';
    container.after(row);
}

function clearPublicNewsReadFailure(key) {
    document.getElementById(`home-news-retry-${key}`)?.remove();
}

function setPublicNewsReadBusy(key, busy) {
    const container = document.getElementById(key === 'activities' ? 'activities-container' : `${key}-news-list`);
    container?.setAttribute('aria-busy', String(busy));
    container?.querySelectorAll('.activity-load-more-card,.external-news-more-btn').forEach(button => { button.disabled = busy; });

}
const ACTIVITY_CARD_IMAGE_WIDTH = 640;
const ACTIVITY_CARD_IMAGE_HEIGHT = 420;
const ACTIVITY_DETAIL_IMAGE_WIDTH = 1280;
const ACTIVITY_DRAG_THRESHOLD = 12;

/* =================================================================
   [기능 1] 공지사항 (Notices) - 검색 및 모달 구현
   ================================================================= */



// 2. 공지사항 화면 그리기 (검색 시 재사용됨)
function renderNotices(dataList) {
    const listContainer = document.getElementById('recent-notices-list');
    if(!listContainer) return;

    if(dataList.length === 0) {
        listContainer.innerHTML = '<li class="text-muted small text-center py-3">검색 결과가 없습니다.</li>';
        return;
    }

    let html = '';
        dataList.forEach(n => {
            // 카테고리별 뱃지 색상 구분
            const displayCategory = n.category === '공문' ? '공지' : (n.category || '');
            const badgeClass = displayCategory === '공지' ? 'bg-primary' : (displayCategory === '뉴스' ? 'bg-success' : 'bg-secondary');
            const dateStr = formatHomeKstDate(n.created_at).replaceAll('-', '.');
            const safeCategory = escapeHtml(displayCategory);
            const safeTitle = escapeHtml(n.title || '');
            const safeNoticeId = escapeHtml(String(n.id || ''));

            // ★ 핵심: onclick에 ID를 넘겨서 모달을 엽니다. (alert 제거됨)
            html += `
          <li class="mb-2 d-flex align-items-center border-bottom pb-2">
             <span class="badge ${badgeClass} me-2" style="flex-shrink:0;">${safeCategory}</span>
             <a href="javascript:void(0);" class="text-dark text-decoration-none text-truncate"
                 data-notice-id="${safeNoticeId}" onclick="openNoticeDetail(this.dataset.noticeId, this)" style="max-width: 60%; display:inline-block;">
                ${safeTitle}
             </a>
             <small class="text-muted ms-auto">${dateStr}</small>
          </li>
        `;
    });
    listContainer.innerHTML = html;
}

// 3. [검색 기능] 키보드 입력 시 실시간 필터링
function filterNotices() {
    const input = document.getElementById('notice-search-input');
    if(!input) return;

    const keyword = input.value.toLowerCase().trim(); // 소문자로 변환하여 비교

    // 제목(title) 또는 내용(content)에 검색어가 포함된 것만 필터링
    const filtered = g_notices_list.filter(n => {
        const titleMatch = n.title && n.title.toLowerCase().includes(keyword);
        const contentMatch = n.content && n.content.toLowerCase().includes(keyword);
        return titleMatch || contentMatch;
    });

    // 필터링된 결과로 다시 그리기 (최대 5개만 보여줄지, 전체 다 보여줄지는 선택)
    // 검색 중일 때는 사용자가 결과를 찾고 싶어 하므로 개수 제한 없이 보여주는 것이 UX상 좋습니다.
    renderNotices(filtered.length > 0 ? filtered : []);
}

/* =================================================================
   [기능 1] 공지사항 (Notices) - 메인 노출 & 검색 모달 & 상세 모달
   ================================================================= */

// 데이터 보관용 전역 변수
let g_notices_list = [];

const ACTIVITY_GALLERY_META_RE = /<!--\s*ACTIVITY_GALLERY:([\s\S]*?)\s*-->/;

function normalizeActivityGalleryUrls(urls) {
    return Array.from(new Set((Array.isArray(urls) ? urls : [])
        .map((url) => safeUrl(url))
        .filter(Boolean)));
}

function parseActivityContentWithGallery(value, fallbackUrl = '') {
    const raw = String(value || '');
    const match = raw.match(ACTIVITY_GALLERY_META_RE);
    let galleryUrls = [];
    let body = raw;
    if (match) {
        try {
            galleryUrls = normalizeActivityGalleryUrls(JSON.parse(decodeURIComponent(match[1] || '[]')));
        } catch (e) {
            galleryUrls = [];
        }
        body = raw.replace(match[0], '').trim();
    }
    if (galleryUrls.length === 0 && String(fallbackUrl || '').trim()) {
        galleryUrls = normalizeActivityGalleryUrls([fallbackUrl]);
    }
    return { body, galleryUrls };
}

function normalizeActivityContentHtml(rawValue) {
    const raw = String(parseActivityContentWithGallery(rawValue).body || '').trim();
    if (!raw) {
        return '<p class="text-muted mb-0">활동 내용이 아직 등록되지 않았습니다.</p>';
    }
    if (/<[a-z][\s\S]*>/i.test(raw)) {
        return optimizeActivityContentImages(sanitizeHtml(raw));
    }
    return escapeHtml(raw).replace(/\r?\n/g, '<br>');
}

function renderActivityArticleBody(contentEl, rawValue) {
    contentEl.innerHTML = normalizeActivityContentHtml(rawValue);
    prepareActivityArticleLinks(contentEl);
}

function buildActivitySummaryHtml(rawValue, maxLen = 110) {
    const source = document.createElement('template');
    source.innerHTML = normalizeActivityContentHtml(rawValue);
    const text = source.content.textContent;
    if (!text.trim()) return '자세한 활동 내용을 확인해보세요.';

    // Copy only passive formatting. The card itself opens the full article.
    const allowed = new Set(['P','DIV','BR','BLOCKQUOTE','UL','OL','LI','B','STRONG','EM','I','U','SPAN']);
    const summary = document.createElement('div');
    const clipped = Array.from(text.slice(0, maxLen * 2 + 1)).length > maxLen;
    let left = clipped ? maxLen - 3 : maxLen;
    function appendChildren(from, to) {
        for (const node of from.childNodes) {
            if (left <= 0) break;
            if (node.nodeType === Node.TEXT_NODE) {
                const chars = Array.from(node.data.slice(0, left * 2)).slice(0, left);
                left -= chars.length;
                to.append(chars.join('') + (clipped && !left ? '...' : ''));
                continue;
            }
            if (node.nodeType !== Node.ELEMENT_NODE || node.tagName === 'IMG') continue;
            let target = to;
            if (allowed.has(node.tagName)) {
                target = document.createElement(node.localName);
                to.append(target);
                if (node.tagName === 'SPAN') {
                    for (const key of ['color','backgroundColor']) {
                        const value = node.style[key];
                        if (/^rgba?\([0-9.,%\s]+\)$/i.test(value)) target.style[key] = value;
                    }
                }
            } else if (/^H[1-6]$/.test(node.tagName)) {
                const heading = document.createElement('p');
                target = document.createElement('strong');
                heading.append(target);
                to.append(heading);
            } else if (node.tagName === 'HR') {
                to.append(document.createElement('br'));
            } else if (node.tagName === 'TR') {
                target = document.createElement('div');
                to.append(target);
            } else if (/^(TD|TH)$/.test(node.tagName) && node.previousElementSibling) {
                to.append(' ');
            }
            appendChildren(node, target);
        }
    }
    appendChildren(source.content, summary);
    return summary.innerHTML;
}

function getActivityCoverUrl(activity) {
    return getActivityGalleryUrls(activity)[0] || '';
}

function getActivityGalleryUrls(activity) {
    const gallery = window.CoopSitePreview?.activityGallery?.(activity?.id);
    if (gallery) return gallery;
    const parsed = parseActivityContentWithGallery(activity?.content || '', activity?.file_url || '');
    return parsed.galleryUrls;
}

function buildActivityImageAttrs(url, options) {
    if (window.CoopSitePreview && /^(blob:|data:image\/)/i.test(url)) {
        return 'src="' + escapeHtml(url) + '" loading="' + options.loading + '" decoding="async"';
    }
    return buildOptimizedImageAttrs(url, {...options, activity:true});
}

// This project's Free plan does not support Storage image transformations.
// Keep the paid path opt-in; do not issue a failing request before loading the original.
const SUPABASE_IMAGE_TRANSFORM_ENABLED = false;
function getOptimizedSupabaseImageUrl(url, options = {}) {
    const originalUrl = safeUrl(url);
    if (!originalUrl) return '';
    if (!SUPABASE_IMAGE_TRANSFORM_ENABLED) return window.CoopDisplayImages?.display(originalUrl,options.width<=800?'small':'large') || originalUrl;
    try {
        const imageUrl = new URL(originalUrl);
        if (!imageUrl.pathname.includes('/storage/v1/object/public/')) {
            return originalUrl;
        }
        imageUrl.pathname = imageUrl.pathname.replace('/storage/v1/object/public/', '/storage/v1/render/image/public/');
        if (options.width) imageUrl.searchParams.set('width', String(options.width));
        if (options.height) imageUrl.searchParams.set('height', String(options.height));
        imageUrl.searchParams.set('resize', options.resize || 'cover');
        imageUrl.searchParams.set('quality', String(options.quality || 76));
        return imageUrl.href;
    } catch (e) {
        return originalUrl;
    }
}

function buildOptimizedImageAttrs(url, options = {}) {
    const originalUrl = safeUrl(url);
    if (!originalUrl) return '';
    const src = getOptimizedSupabaseImageUrl(originalUrl, options);
    const sourceAttr = options.detailCard ? 'data-plant-card-src' : 'data-original-src';
    const fallback = options.detailCard
        ? `this.onerror=null;this.removeAttribute('srcset');this.src=this.getAttribute('data-plant-card-src');`
        : `this.onerror=null;this.removeAttribute('srcset');this.src=this.dataset.originalSrc;`;
    return [
        `src="${escapeHtml(src)}"`,
        `${sourceAttr}="${escapeHtml(originalUrl)}"`,
        `loading="${options.loading || 'lazy'}"`,
        'decoding="async"',
        src === originalUrl ? '' : `onerror="${escapeHtml(fallback)}"`
    ].join(' ');
}

function optimizeActivityContentImages(html) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(String(html || ''), 'text/html');
    doc.body.querySelectorAll('img[src]').forEach((img) => {
        const originalUrl = safeUrl(img.getAttribute('src'));
        if (!originalUrl) return;
        img.setAttribute('src', getOptimizedSupabaseImageUrl(originalUrl, {
            width: ACTIVITY_DETAIL_IMAGE_WIDTH,
            quality: 82,
            resize: 'contain'
        }));
        img.setAttribute('data-original-src', originalUrl);
        img.setAttribute('loading', 'lazy');
        img.setAttribute('decoding', 'async');
        if (img.getAttribute('src') !== originalUrl) img.setAttribute('onerror', "this.onerror=null;this.src=this.dataset.originalSrc;");
    });
    return doc.body.innerHTML;
}

function isActivityScrollNearEnd(container) {
    if (!container) return false;
    const remaining = container.scrollWidth - container.clientWidth - container.scrollLeft;
    return remaining < Math.max(240, container.clientWidth * 0.55);
}

function setupActivityScrollTrack(container) {
    if (!container || container.dataset.activityScrollBound === '1') return;
    let isPointerDown = false;
    let startX = 0;
    let startScrollLeft = 0;
    let didDrag = false;
    let scrollTimer = null;

    container.addEventListener('scroll', () => {
        if (scrollTimer) window.clearTimeout(scrollTimer);
        scrollTimer = window.setTimeout(() => {
            if (isActivityScrollNearEnd(container)) {
                fetchMoreActivities();
            }
        }, 120);
    }, { passive: true });

    container.addEventListener('pointerdown', (event) => {
        if (event.pointerType === 'touch') return;
        if (event.button !== undefined && event.button !== 0) return;
        if (event.target.closest('.activity-card[data-activity-id], .activity-load-more-card, button, a')) {
            isPointerDown = false;
            didDrag = false;
            container.classList.remove('is-dragging');
            return;
        }
        isPointerDown = true;
        didDrag = false;
        startX = event.clientX;
        startScrollLeft = container.scrollLeft;
        container.classList.add('is-dragging');
        if (container.setPointerCapture) container.setPointerCapture(event.pointerId);
    });

    container.addEventListener('pointermove', (event) => {
        if (!isPointerDown) return;
        const deltaX = event.clientX - startX;
        if (Math.abs(deltaX) > ACTIVITY_DRAG_THRESHOLD) {
            didDrag = true;
            container.scrollLeft = startScrollLeft - deltaX;
            event.preventDefault();
        }
    });

    function finishPointerDrag(event) {
        if (!isPointerDown) return;
        isPointerDown = false;
        container.classList.remove('is-dragging');
        if (container.releasePointerCapture) {
            try { container.releasePointerCapture(event.pointerId); } catch (e) {}
        }
        if (didDrag) {
            container.dataset.activitySuppressClick = '1';
            window.setTimeout(() => {
                container.dataset.activitySuppressClick = '0';
            }, 120);
            if (isActivityScrollNearEnd(container)) {
                fetchMoreActivities();
            }
        }
    }

    container.addEventListener('pointerup', finishPointerDrag);
    container.addEventListener('pointercancel', finishPointerDrag);
    container.addEventListener('click', (event) => {
        if (container.dataset.activitySuppressClick === '1') {
            event.preventDefault();
            event.stopPropagation();
            container.dataset.activitySuppressClick = '0';
            return;
        }
        const loadMoreButton = event.target.closest('.activity-load-more-card');
        if (loadMoreButton && container.contains(loadMoreButton)) {
            event.preventDefault();
            fetchMoreActivities();
            return;
        }
        const card = event.target.closest('.activity-card[data-activity-id]');
        if (card && container.contains(card)) {
            event.preventDefault();
            openActivityDetail(decodeURIComponent(card.dataset.activityId || ''), card);
        }
    });
    container.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        if (event.target.closest('button, a, input, textarea, select')) return;
        const card = event.target.closest('.activity-card[data-activity-id]');
        if (card && container.contains(card)) {
            event.preventDefault();
            openActivityDetail(decodeURIComponent(card.dataset.activityId || ''), card);
        }
    });
    container.dataset.activityScrollBound = '1';
}

function handleActivityCardAction(event, encodedId) {
    const container = document.getElementById('activities-container');
    if (container?.dataset.activitySuppressClick === '1') {
        event?.preventDefault?.();
        event?.stopPropagation?.();
        container.dataset.activitySuppressClick = '0';
        return false;
    }
    event?.preventDefault?.();
    event?.stopPropagation?.();
    const triggerEl = event?.currentTarget?.closest?.('.activity-card[data-activity-id]')
        || event?.target?.closest?.('.activity-card[data-activity-id]')
        || event?.currentTarget
        || null;
    openActivityDetail(decodeURIComponent(String(encodedId || '')), triggerEl);
    return false;
}
window.handleActivityCardAction = handleActivityCardAction;

function rememberActivityDetailTrigger(triggerEl) {
    if (triggerEl && typeof triggerEl.focus === 'function') {
        g_activity_detail_trigger = triggerEl;
    }
}

function restoreActivityDetailFocus() {
    const modalEl = document.getElementById('activityDetailModal');
    const activeEl = document.activeElement;
    if (modalEl?.contains(activeEl) && typeof activeEl?.blur === 'function') {
        activeEl.blur();
    }
    const targetEl = g_activity_detail_trigger?.isConnected
        ? g_activity_detail_trigger
        : document.getElementById('activities-container');
    if (targetEl && typeof targetEl.focus === 'function') {
        try {
            targetEl.focus({ preventScroll: true });
        } catch (e) {
            targetEl.focus();
        }
    }
}

function invalidateActivityDetailRequest() {
    ++g_activity_detail_revision;
}

function bindActivityDetailModalFocusGuard(modalEl) {
    if (!modalEl || modalEl.dataset.activityFocusGuardBound === '1') return;
    modalEl.addEventListener('hide.bs.modal', () => {
        invalidateActivityDetailRequest();
        restoreActivityDetailFocus();
    });
    modalEl.addEventListener('hidden.bs.modal', restoreActivityDetailFocus);
    window.addEventListener('hashchange', invalidateActivityDetailRequest);
    window.addEventListener('pagehide', invalidateActivityDetailRequest);
    document.addEventListener('visibilitychange', () => { if (document.hidden) invalidateActivityDetailRequest(); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape') invalidateActivityDetailRequest(); });
    document.getElementById('home-news-tabs')?.addEventListener('click', invalidateActivityDetailRequest);
    modalEl.dataset.activityFocusGuardBound = '1';
}

function buildActivityCardSlideHtml(item, index = 0) {
    const encodedId = encodeURIComponent(String(item.id || ''));
    const coverUrl = getActivityCoverUrl(item);
    const dateText = escapeHtml(formatKoreanDate(item.event_date || item.updated_at) || '-');
    const titleText = escapeHtml(item.title || '활동 내역');
    const summaryHtml = buildActivitySummaryHtml(item.content);
    const mediaHtml = coverUrl
        ? `<img ${buildActivityImageAttrs(coverUrl, {
            width: ACTIVITY_CARD_IMAGE_WIDTH,
            height: ACTIVITY_CARD_IMAGE_HEIGHT,
            quality: 74,
            resize: 'cover',
            loading: index < 2 ? 'eager' : 'lazy'
        })} alt="${titleText}">`
        : `
          <div class="activity-card-placeholder">
            <i class="bi bi-camera2"></i>
            <div class="small fw-bold">대표 사진 준비 중</div>
          </div>
        `;

    return `
      <div class="activity-card-slide">
        <article class="activity-card"
            role="button"
            tabindex="0"
            data-activity-id="${escapeHtml(encodedId)}"
            onclick="return handleActivityCardAction(event, '${escapeHtml(encodedId)}')"
            onkeydown="if(event.key==='Enter'||event.key===' '){return handleActivityCardAction(event, '${escapeHtml(encodedId)}')}"
            aria-label="${titleText} 자세히 보기">
          <div class="activity-card-media">${mediaHtml}</div>
          <div class="activity-card-body">
            <div class="activity-card-date"><i class="bi bi-calendar-event"></i>${dateText}</div>
            <h3 class="activity-card-title">${CoopTextStyles.html(item.title || '활동 내역',item.text_styles?.activityTitle)}</h3>
            <div class="activity-card-summary">${summaryHtml}</div>
            <button type="button" class="activity-card-link" onclick="return handleActivityCardAction(event, '${escapeHtml(encodedId)}')">자세히 보기 <i class="bi bi-arrow-right"></i></button>
          </div>
        </article>
      </div>
    `;
}

function buildActivityLoadMoreSlideHtml() {
    return `
      <div class="activity-card-slide" data-activity-load-more="1">
        <button type="button" class="activity-load-more-card">
          <i class="bi bi-arrow-right-circle"></i>
          <span class="fw-bold">다음 활동 보기</span>
        </button>
      </div>
    `;
}

function removeActivityLoadMoreCard(container) {
    const loadMore = container?.querySelector('[data-activity-load-more="1"]');
    if (loadMore) loadMore.remove();
}

function syncActivityLoadMoreCard(container) {
    if (!container) return;
    removeActivityLoadMoreCard(container);
    if (g_activity_has_more) {
        container.insertAdjacentHTML('beforeend', buildActivityLoadMoreSlideHtml());
    }
}

function renderActivityCards(items, options = {}) {
    if (window.CoopSiteInline?.isEditing('activities')) return;
    const container = document.getElementById('activities-container');
    if (!container) return;
    items = window.CoopSitePreview?.activityRows(items) || items;
    setupActivityScrollTrack(container);
    const previousScrollLeft = options.preserveScroll ? container.scrollLeft : 0;

    if (!Array.isArray(items) || items.length === 0) {
        container.innerHTML = `
          <div class="activity-card-slide">
            <div class="activity-empty-state">
              <i class="bi bi-journal-check d-block fs-2 mb-2 text-success"></i>
              <div class="fw-bold mb-1">아직 등록된 활동 내역이 없습니다.</div>
              <div class="small">이사회, 교육, 협의, 현장 방문 같은 운영 소식을 이곳에 차곡차곡 남길 수 있습니다.</div>
            </div>
          </div>
        `;
        window.CoopSitePreview?.finishActivities(container);
        return;
    }

    container.innerHTML = items.map((item, index) => buildActivityCardSlideHtml(item, index)).join('');
    syncActivityLoadMoreCard(container);
    if (options.preserveScroll) {
        container.scrollLeft = previousScrollLeft;
    }
    window.CoopSitePreview?.finishActivities(container);
    window.CoopTextStyles?.adapt(container);
}

function appendActivityCards(items, startIndex = 0) {
    const container = document.getElementById('activities-container');
    if (window.CoopSitePreview?.get('activity')) {
        renderActivityCards(g_activity_list, {preserveScroll:true});
        return;
    }
    if (!container || !Array.isArray(items) || items.length === 0) {
        if (container) syncActivityLoadMoreCard(container);
        return;
    }
    setupActivityScrollTrack(container);
    const previousScrollLeft = container.scrollLeft;
    removeActivityLoadMoreCard(container);
    container.insertAdjacentHTML('beforeend', items.map((item, index) => buildActivityCardSlideHtml(item, startIndex + index)).join(''));
    syncActivityLoadMoreCard(container);
    container.scrollLeft = previousScrollLeft;
    window.CoopTextStyles?.adapt(container);
}

async function fetchActivityPage(offset = 0, attempt) {
    const { data, error } = await readPublicHome(signal => readPublicHomeScoped(_client.from('site_documents')
        .select('id, title, text_styles, content, event_date, file_url, is_current, access_scope, updated_at')
        .eq('category', 'activity')
        .eq('is_current', true)
        .eq('access_scope', 'PUBLIC')
        .order('event_date', { ascending: false })
        .order('updated_at', { ascending: false })
        .order('id', { ascending: false })
        .range(offset, offset + ACTIVITY_PAGE_SIZE), signal), attempt);

    const rows = Array.isArray(data) ? data : [];
    return {
        data: rows.slice(0, ACTIVITY_PAGE_SIZE),
        hasMore: rows.length > ACTIVITY_PAGE_SIZE,
        error
    };
}

let activityPublicationRevision = 0;
async function refreshPublishedActivities() {
    if (!window.CoopSitePreview || !publicNewsAttempts.has('activities')) return;
    ++activityPublicationRevision;
    document.getElementById('activity-preview-retry')?.remove();
    invalidateActivityDetailRequest();
    g_activity_detail_cache.clear();
    g_activity_detail_requests.clear();
    g_activity_list = [];
    g_activity_next_offset = 0;
    g_activity_has_more = false;
    const container = document.getElementById('activities-container');
    container?.replaceChildren();
    if (g_activity_loading_more && activityFirstPagePending) return;
    if (await fetchActivities() !== false || !container || activityFirstPagePending) return;
    const retry = document.createElement('button');
    retry.id = 'activity-preview-retry';
    retry.type = 'button';
    retry.className = 'btn btn-outline-secondary';
    retry.textContent = '우리 소식 다시 불러오기';
    retry.onclick = refreshPublishedActivities;
    container.after(retry);
}

let activityFirstPagePending = false;
async function fetchActivities(parent) {
    const attempt = beginPublicNewsRead('activities', parent);
    activityFirstPagePending = true;
    g_activity_loading_more = true;
    setPublicNewsReadBusy('activities', true);
    try {
        let page, revision;
        do {
            revision = activityPublicationRevision;
            page = await fetchActivityPage(0, attempt);
        } while (attempt.isCurrent() && revision !== activityPublicationRevision);
        const { data, hasMore, error } = page;
        if (!attempt.isCurrent()) return false;
        if (error) throw Error('PUBLIC_READ_FAILED');
        g_activity_list = data;
        g_activity_next_offset = data.length;
        g_activity_detail_cache.clear();
        g_activity_has_more = hasMore;
        clearPublicNewsReadFailure('activities');
        renderActivityCards(g_activity_list);
    } catch (_) {
        return false;
    } finally {
        if (attempt.owns()) {
            activityFirstPagePending = false;
            g_activity_loading_more = false;
            setPublicNewsReadBusy('activities', false);
        }
        attempt.finish();
    }
}

async function fetchMoreActivities() {
    if (g_activity_loading_more || !g_activity_has_more) return;
    const attempt = beginPublicNewsRead('activities');
    g_activity_loading_more = true;
    setPublicNewsReadBusy('activities', true);
    try {
    const { data, hasMore, error } = await fetchActivityPage(g_activity_next_offset, attempt);
    if (!attempt.isCurrent()) return false;
    if (error) throw Error('PUBLIC_READ_FAILED');
    clearPublicNewsReadFailure('activities');
    g_activity_next_offset += data.length;
    g_activity_has_more = hasMore;
    if (data.length === 0) {
        syncActivityLoadMoreCard(document.getElementById('activities-container'));
        return;
    }

    const existingIds = new Set(g_activity_list.map((item) => String(item?.id || '')));
    const nextItems = data.filter((item) => !existingIds.has(String(item?.id || '')));
    if (nextItems.length === 0) {
        syncActivityLoadMoreCard(document.getElementById('activities-container'));
        return;
    }
    const startIndex = g_activity_list.length;
    g_activity_list = g_activity_list.concat(nextItems);
    appendActivityCards(nextItems, startIndex);
    } catch (_) {
        if (attempt.isCurrent()) publicNewsReadFailure('activities');
        return false;
    } finally {
        if (attempt.owns()) {
            g_activity_loading_more = false;
            setPublicNewsReadBusy('activities', false);
        }
        attempt.finish();
    }
}

async function resolveActivityDetailItem(id) {
    const safeId = String(id || '').trim();
    if (!safeId) return null;
    const preview = window.CoopSitePreview?.activityDetail?.(safeId);
    if (preview) return preview;
    const cached = g_activity_list.find((row) => String(row?.id || '') === safeId) || g_activity_detail_cache.get(safeId);
    if (cached) return cached;
    const pending = g_activity_detail_requests.get(safeId);
    if (pending) return pending.promise;
    const request = { promise: null };
    g_activity_detail_requests.set(safeId, request);
    request.promise = (async () => {
        try {
            const { data, error } = await readPublicHome(signal => readPublicHomeScoped(_client.from('site_documents')
                .select('id, title, text_styles, content, event_date, file_url, is_current, access_scope, updated_at')
                .eq('id', safeId)
                .eq('category', 'activity')
                .eq('is_current', true)
                .eq('access_scope', 'PUBLIC')
                .limit(1), signal));
            if (error) {
                console.warn('resolveActivityDetailItem failed:', error);
                return null;
            }
            const row = Array.isArray(data) ? data[0] : null;
            if (g_activity_detail_requests.get(safeId) !== request) return null;
            if (row) g_activity_detail_cache.set(safeId, row);
            return row || null;
        } finally {
            if (g_activity_detail_requests.get(safeId) === request) g_activity_detail_requests.delete(safeId);
        }
    })();
    return request.promise;
}

function getExternalNewsScopeLabel(scope) {
    return scope === 'national' ? '전국' : '광역';
}

function normalizeExternalNewsText(value, fallback = '', options = {}) {
    let current = String(value || '').trim();
    const preserveLineBreaks = options.preserveLineBreaks === true;
    const decoder = document.createElement('textarea');
    for (let i = 0; i < 3; i += 1) {
        decoder.innerHTML = current;
        const next = decoder.value;
        if (next === current) break;
        current = next;
    }
    current = current
        .replace(/\r\n?/g, '\n')
        .replace(/<\s*br\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|section|article|li|h[1-6])>/gi, '\n')
        .replace(/<li(?:\s[^>]*)?>/gi, '- ')
        .replace(/<[^>]+>/g, ' ');
    current = current
        .replace(/\u00a0/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;nbsp;/gi, ' ')
        .replace(/&nb\.{3}/gi, '...');
    if (preserveLineBreaks) {
        current = current
            .split('\n')
            .map((line) => line.replace(/[ \t\f\v]+/g, ' ').trim())
            .filter(Boolean)
            .join('\n')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
    } else {
        current = current.replace(/\s+/g, ' ').trim();
    }
    return current || fallback;
}

function getExternalNewsPlaceholderHtml() {
    return '<i class="bi bi-newspaper fs-2" aria-hidden="true"></i><span class="visually-hidden">이미지 없음</span>';
}

function handleExternalNewsImageLoad(imgEl) {
    const thumbEl = imgEl?.closest?.('.external-news-thumb');
    if (thumbEl) thumbEl.classList.add('image-loaded');
}
window.handleExternalNewsImageLoad = handleExternalNewsImageLoad;

function handleExternalNewsImageError(imgEl) {
    const thumbEl = imgEl?.closest?.('.external-news-thumb');
    if (thumbEl) {
        thumbEl.classList.remove('has-image', 'image-loaded');
        thumbEl.innerHTML = getExternalNewsPlaceholderHtml();
        return;
    }
    if (imgEl) {
        imgEl.removeAttribute('src');
        imgEl.alt = '';
        imgEl.style.display = 'none';
    }
}
window.handleExternalNewsImageError = handleExternalNewsImageError;

function rememberExternalNewsDetailTrigger(triggerEl) {
    if (triggerEl && typeof triggerEl.focus === 'function') {
        g_external_news_detail_trigger = triggerEl;
    }
}

function restoreExternalNewsDetailFocus() {
    const modalEl = document.getElementById('externalNewsDetailModal');
    const activeEl = document.activeElement;
    if (modalEl?.contains(activeEl) && typeof activeEl?.blur === 'function') {
        activeEl.blur();
    }
    const targetEl = g_external_news_detail_trigger?.isConnected
        ? g_external_news_detail_trigger
        : document.getElementById('activities');
    if (targetEl && typeof targetEl.focus === 'function') {
        try {
            targetEl.focus({ preventScroll: true });
        } catch (e) {
            targetEl.focus();
        }
    }
}

function bindExternalNewsDetailModalFocusGuard(modalEl) {
    if (!modalEl || modalEl.dataset.externalNewsFocusGuardBound === '1') return;
    modalEl.addEventListener('hide.bs.modal', restoreExternalNewsDetailFocus);
    modalEl.addEventListener('hidden.bs.modal', restoreExternalNewsDetailFocus);
    modalEl.dataset.externalNewsFocusGuardBound = '1';
}

function renderExternalNews(scope, items = [], append = false) {
    const safeScope = scope === 'national' ? 'national' : 'regional';
    const listEl = document.getElementById(`${safeScope}-news-list`);
    if (!listEl) return;

    if (!append && (!Array.isArray(items) || items.length === 0)) {
        listEl.innerHTML = `
          <div class="external-news-empty">
            <i class="bi bi-rss d-block fs-2 mb-2 text-success"></i>
            <div class="fw-bold mb-1">${getExternalNewsScopeLabel(safeScope)} 소식을 준비하고 있습니다.</div>
            <div class="small">관리자 화면에서 RSS 동기화를 실행하면 최신 글이 이곳에 표시됩니다.</div>
          </div>
        `;
        return;
    }

    const listHtml = items.map((item, index) => {
        const encodedId = encodeURIComponent(String(item.id || ''));
        const title = escapeHtml(normalizeExternalNewsText(item.title, '소식'));
        const dateText = escapeHtml(formatKoreanDate(item.published_at || item.updated_at) || '');
        const summary = escapeHtml(normalizeExternalNewsText(item.summary, '원문에서 자세한 내용을 확인해보세요.'));
        const imageUrl = safeUrl(item.image_url || '');
        const imageHtml = imageUrl
            ? `${getExternalNewsPlaceholderHtml()}<img src="${escapeHtml(imageUrl)}" alt="${title}" loading="${index < 2 ? 'eager' : 'lazy'}" decoding="async" onload="handleExternalNewsImageLoad(this)" onerror="handleExternalNewsImageError(this)">`
            : getExternalNewsPlaceholderHtml();
        return `
          <button type="button" class="external-news-item" onclick="return handleExternalNewsCardAction(event, '${safeScope}', '${escapeHtml(encodedId)}')">
            <div class="external-news-thumb${imageUrl ? ' has-image' : ''}">${imageHtml}</div>
            <div class="external-news-body">
              <div class="external-news-meta">
                <span class="external-news-scope">${getExternalNewsScopeLabel(safeScope)} 소식</span>
                ${dateText ? `<span>${dateText}</span>` : ''}
              </div>
              <h3 class="external-news-title">${title}</h3>
              <p class="external-news-summary">${summary}</p>
            </div>
          </button>
        `;
    }).join('');
    const moreHtml = g_external_news_has_more[safeScope]
        ? `<div class="external-news-more-wrap"><button type="button" class="external-news-more-btn" onclick="fetchMoreExternalNews('${safeScope}')">다음 소식 보기 <i class="bi bi-arrow-right"></i></button></div>`
        : '';
    if (append) {
        const more = listEl.querySelector('.external-news-more-wrap');
        if (more) more.insertAdjacentHTML('beforebegin', listHtml);
        else listEl.insertAdjacentHTML('beforeend', listHtml + moreHtml);
        if (!moreHtml) more?.remove();
    } else {
        listEl.innerHTML = listHtml + moreHtml;
    }
}

async function fetchExternalNews(scope, options = {}, parent) {
    const safeScope = scope === 'national' ? 'national' : 'regional';
    if (g_external_news_loading[safeScope]) return false;
    const append = options.append === true;
    const offset = Number.isFinite(Number(options.offset)) ? Math.max(0, Number(options.offset)) : 0;
    g_external_news_loading[safeScope] = true;
    const attempt = beginPublicNewsRead(safeScope, parent);
    setPublicNewsReadBusy(safeScope, true);
    try {
    const { data, error } = await readPublicHome(signal => readPublicHomeScoped(_client.from('site_external_news')
        .select('id, scope, title, summary, image_url, external_link, source_name, published_at, updated_at')
        .eq('scope', safeScope)
        .eq('is_visible', true)
        .is('removed_at', null)
        .order('published_at', { ascending: false, nullsFirst: false })
        .order('updated_at', { ascending: false })
        .order('id', { ascending: false })
        .range(offset, offset + EXTERNAL_NEWS_PAGE_SIZE), signal), attempt);
    if (!attempt.isCurrent()) return false;
    if (error) throw Error('PUBLIC_READ_FAILED');
    clearPublicNewsReadFailure(safeScope);
    const rows = Array.isArray(data) ? data : [];
    const nextRows = rows.slice(0, EXTERNAL_NEWS_PAGE_SIZE);
    // A newly inserted article can move a previous row onto this page.
    // Advance by consumed rows, independently of how many we append.
    externalNewsOffset[safeScope] = offset + nextRows.length;
    g_external_news_has_more[safeScope] = rows.length > EXTERNAL_NEWS_PAGE_SIZE;
    if (append) {
        const existingIds = new Set(g_external_news[safeScope].map((item) => String(item?.id || '')));
        const fresh = nextRows.filter(item => !existingIds.has(String(item?.id || '')));
        g_external_news[safeScope].push(...fresh);
        renderExternalNews(safeScope, fresh, true);
    } else {
        g_external_news[safeScope] = nextRows;
        renderExternalNews(safeScope, nextRows);
    }
    } catch (_) {
        if (append && attempt.isCurrent()) publicNewsReadFailure(safeScope);
        return false;
    } finally {
        if (attempt.owns()) {
            g_external_news_loading[safeScope] = false;
            setPublicNewsReadBusy(safeScope, false);
        }
        attempt.finish();
    }
}

async function fetchMoreExternalNews(scope) {
    const safeScope = scope === 'national' ? 'national' : 'regional';
    if (!g_external_news_has_more[safeScope] || g_external_news_loading[safeScope]) return;
    await fetchExternalNews(safeScope, {
        append: true,
        offset: externalNewsOffset[safeScope]
    });
}
window.fetchMoreExternalNews = fetchMoreExternalNews;

async function fetchAllExternalNews() {
    if (window.__PUBLIC_SHOW_EXTERNAL_NEWS__ === false) return;
    await Promise.all([
        fetchExternalNews('regional'),
        fetchExternalNews('national')
    ]);
}



async function resolveExternalNewsItem(scope, id) {
    const safeScope = scope === 'national' ? 'national' : 'regional';
    const safeId = String(id || '').trim();
    if (!safeId) return null;
    const cached = g_external_news[safeScope].find((row) => String(row?.id || '') === safeId);
    if (cached) return cached;

    const { data, error } = await (await scopePublicTenant(_client.from('site_external_news')
        .select('id, scope, title, summary, image_url, external_link, source_name, published_at, updated_at')
        .eq('id', safeId)
        .eq('scope', safeScope)
        .eq('is_visible', true)
        .is('removed_at', null)
        .limit(1)));
    if (error) {
        console.warn('resolveExternalNewsItem failed:', error);
        return null;
    }
    const row = Array.isArray(data) ? data[0] : null;
    if (row) g_external_news[safeScope].push(row);
    return row || null;
}

async function openExternalNewsDetail(scope, id, triggerEl = null) {
    const safeScope = scope === 'national' ? 'national' : 'regional';
    rememberExternalNewsDetailTrigger(triggerEl);
    const item = await resolveExternalNewsItem(safeScope, id);
    if (!item) {
        homeShowAlert('소식을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
        return;
    }

    const titleEl = document.getElementById('externalNewsDetailTitle');
    const metaEl = document.getElementById('externalNewsDetailMeta');
    const imageEl = document.getElementById('externalNewsDetailImage');
    const summaryEl = document.getElementById('externalNewsDetailSummary');
    const linkEl = document.getElementById('externalNewsDetailLink');
    const modalEl = document.getElementById('externalNewsDetailModal');
    const title = normalizeExternalNewsText(item.title, '소식');
    const summary = normalizeExternalNewsText(item.summary, '원문에서 자세한 내용을 확인해보세요.', { preserveLineBreaks: true });
    const dateText = formatKoreanDate(item.published_at || item.updated_at);
    const imageUrl = safeUrl(item.image_url || '');
    const externalLink = safeUrl(item.external_link || '');

    if (titleEl) titleEl.textContent = title;
    if (metaEl) metaEl.textContent = [getExternalNewsScopeLabel(safeScope) + ' 소식', dateText].filter(Boolean).join(' · ');
    if (summaryEl) summaryEl.textContent = summary;
    if (imageEl) {
        if (imageUrl) {
            imageEl.onload = () => {
                imageEl.style.display = '';
            };
            imageEl.onerror = () => {
                handleExternalNewsImageError(imageEl);
            };
            imageEl.style.display = 'none';
            imageEl.alt = title;
            imageEl.src = imageUrl;
        } else {
            imageEl.removeAttribute('src');
            imageEl.alt = '';
            imageEl.style.display = 'none';
            imageEl.onload = null;
            imageEl.onerror = null;
        }
    }
    if (linkEl) {
        if (externalLink) {
            linkEl.href = externalLink;
            linkEl.classList.remove('disabled');
            linkEl.setAttribute('aria-disabled', 'false');
        } else {
            linkEl.removeAttribute('href');
            linkEl.classList.add('disabled');
            linkEl.setAttribute('aria-disabled', 'true');
        }
    }
    if (!modalEl) return;
    bindExternalNewsDetailModalFocusGuard(modalEl);
    if (window.bootstrap?.Modal) {
        window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
}

function handleExternalNewsCardAction(event, scope, encodedId) {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    const triggerEl = event?.currentTarget || event?.target?.closest?.('.external-news-item') || null;
    openExternalNewsDetail(scope, decodeURIComponent(String(encodedId || '')), triggerEl);
    return false;
}
window.handleExternalNewsCardAction = handleExternalNewsCardAction;

function prepareActivityArticleLinks(contentEl) {
    contentEl.querySelectorAll('a[href]').forEach(link => {
        try {
            const url = new URL(link.getAttribute('href'), window.location.href);
            if (!['http:', 'https:'].includes(url.protocol) || url.origin === window.location.origin) return;
            link.target = '_blank';
            const rel = new Set(link.rel.split(/\s+/).filter(value => value && value.toLowerCase() !== 'opener'));
            rel.add('noopener'); rel.add('noreferrer');
            link.rel = Array.from(rel).join(' ');
        } catch (_) {}
    });
}

async function openActivityDetail(id, triggerEl = null) {
    window.CoopHomeEnhancements?.closeZoom(false);
    const previewPhotoCurrent = window.CoopSitePreview?.capturePhotoOpen?.();
    const revision = ++g_activity_detail_revision;
    const hash = window.location.hash;
    const isCurrent = () => revision === g_activity_detail_revision && hash === window.location.hash && (!previewPhotoCurrent || previewPhotoCurrent());
    const modalEl = document.getElementById('activityDetailModal');
    bindActivityDetailModalFocusGuard(modalEl);
    rememberActivityDetailTrigger(triggerEl);
    let item = null;
    try {
        item = await resolveActivityDetailItem(id);
    } catch (error) {
        if (isCurrent()) console.warn('openActivityDetail failed:', error);
    }
    if (!isCurrent()) return;
    if (!item) {
        console.warn('Activity detail item not found:', id);
        homeShowAlert('활동 내역을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
        return;
    }

    const titleEl = document.getElementById('activityDetailTitle');
    const dateEl = document.getElementById('activityDetailDate');
    const contentEl = document.getElementById('activityDetailContent');
    const coverWrapEl = document.getElementById('activityDetailCoverWrap');

    if (titleEl) titleEl.textContent = item.title || '활동 내역';
    CoopTextStyles.paint(titleEl,item.title || '활동 내역',item.text_styles?.activityTitle);
    if (dateEl) dateEl.textContent = formatKoreanDate(item.event_date || item.updated_at) || '';
    if (contentEl) renderActivityArticleBody(contentEl, item.content);

    const galleryUrls = getActivityGalleryUrls(item);
    if (coverWrapEl) {
        const previousCarousel = coverWrapEl.querySelector('#activityDetailCarousel');
        if (previousCarousel) window.bootstrap?.Carousel?.getInstance?.(previousCarousel)?.dispose();
        if (galleryUrls.length === 0) {
            coverWrapEl.innerHTML = '<img id="activityDetailCover" class="activity-detail-cover" alt="">';
            coverWrapEl.style.display = 'none';
        } else if (galleryUrls.length === 1) {
            coverWrapEl.innerHTML = `<img id="activityDetailCover" class="activity-detail-cover" ${buildActivityImageAttrs(galleryUrls[0], {
                width: ACTIVITY_DETAIL_IMAGE_WIDTH,
                quality: 82,
                resize: 'contain',
                loading: 'eager'
            })} alt="${escapeHtml(item.title || '활동 대표 사진')}">`;
            coverWrapEl.style.display = '';
        } else {
            const slides = galleryUrls.map((url, index) => `
              <div class="carousel-item ${index === 0 ? 'active' : ''}">
                <img ${buildActivityImageAttrs(url, {
                    width: ACTIVITY_DETAIL_IMAGE_WIDTH,
                    quality: 82,
                    resize: 'contain',
                    loading: index === 0 ? 'eager' : 'lazy'
                })} alt="${escapeHtml(`${item.title || '활동 사진'} ${index + 1}`)}">
                <span class="carousel-caption-count">${index + 1} / ${galleryUrls.length}</span>
              </div>
            `).join('');
            coverWrapEl.innerHTML = `
              <div id="activityDetailCarousel" class="carousel slide activity-detail-carousel" data-bs-interval="false">
                <div class="carousel-inner">${slides}</div>
                <button class="carousel-control-prev" type="button" data-bs-target="#activityDetailCarousel" data-bs-slide="prev">
                  <span class="carousel-control-prev-icon" aria-hidden="true"></span>
                  <span class="visually-hidden">이전</span>
                </button>
                <button class="carousel-control-next" type="button" data-bs-target="#activityDetailCarousel" data-bs-slide="next">
                  <span class="carousel-control-next-icon" aria-hidden="true"></span>
                  <span class="visually-hidden">다음</span>
                </button>
              </div>`;
            coverWrapEl.style.display = '';
        }
    }

    window.CoopHomeEnhancements?.bindActivity(modalEl,galleryUrls,url=>window.CoopSitePreview && /^(blob:|data:image\/)/i.test(url)
        ? url : window.CoopDisplayImages?.display(safeUrl(url)) || safeUrl(url));
    if (!modalEl) {
        homeShowAlert('활동 내역 화면을 준비하지 못했습니다. 새로고침 후 다시 시도해 주세요.');
        return;
    }

    bindActivityDetailModalFocusGuard(modalEl);
    window.CoopTextStyles?.adapt(modalEl);
    if (window.bootstrap?.Modal) {
        window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
        return;
    }

    modalEl.classList.add('show');
    modalEl.style.display = 'block';
    modalEl.removeAttribute('aria-hidden');
    modalEl.setAttribute('aria-modal', 'true');
    document.body.classList.add('modal-open');
    if (!document.getElementById('activityDetailFallbackBackdrop')) {
        const backdrop = document.createElement('div');
        backdrop.id = 'activityDetailFallbackBackdrop';
        backdrop.className = 'modal-backdrop fade show';
        document.body.appendChild(backdrop);
        backdrop.addEventListener('click', closeActivityDetailFallback);
    }
}
window.openActivityDetail = openActivityDetail;

function closeActivityDetailFallback() {
    window.CoopHomeEnhancements?.closeZoom(false);
    invalidateActivityDetailRequest();
    const modalEl = document.getElementById('activityDetailModal');
    restoreActivityDetailFocus();
    if (modalEl) {
        modalEl.classList.remove('show');
        modalEl.style.display = 'none';
        modalEl.setAttribute('aria-hidden', 'true');
        modalEl.removeAttribute('aria-modal');
    }
    document.getElementById('activityDetailFallbackBackdrop')?.remove();
    document.body.classList.remove('modal-open');
}
window.closeActivityDetailFallback = closeActivityDetailFallback;

function refreshHwaseongBylawsCard() {
    const node=document.querySelector('#documents [data-public-bylaws]');
    if(!node||publicHiddenSectionIds.has('documents'))return;
    void getPublicSiteContext().then(context=>window.CoopPublicBylaws?.setAvailable(
        node,!publicHiddenSectionIds.has('documents')&&context?.platform_features?.has_public_bylaws===true));
}

// 1. 공지사항 데이터 가져오기 (최초 1회 실행)
async function fetchNotices(attempt) {
    refreshHwaseongBylawsCard(attempt);
    // Only the five public headings are needed before opening the notice dialog.
    const { data: notices, error } = await readPublicHome(signal => readPublicHomeScoped(_client.from('coop_notices')
        .select('id,title,category,created_at')
        .eq('status', 'published')
        .eq('is_members_only', false)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(5), signal), attempt);

    const mainList = document.getElementById('recent-notices-list');

    if (error) return false;
    if (!notices || notices.length === 0) {
        if(mainList) mainList.innerHTML = '<li class="text-muted small text-center">등록된 글이 없습니다.</li>';
        return;
    }

    // [메인 화면]에는 최신 5개만 그리기
    renderMainNotices(notices.slice(0, 5));
}

// 2. 메인 화면 리스트 렌더링 (심플 버전)
function renderMainNotices(items) {
    const listEl = document.getElementById('recent-notices-list');
    if(!listEl) return;
    if (!items.length) {
        listEl.innerHTML = '<li class="text-muted small text-center">등록된 글이 없습니다.</li>';
        return;
    }

    let html = '';
    items.forEach(n => {
        const displayCategory = n.category === '공문' ? '공지' : (n.category || '');
        const badgeClass = displayCategory === '공지' ? 'bg-primary' : 'bg-secondary';
        const dateStr = formatHomeKstDate(n.created_at).replaceAll('-', '.');
        const safeCategory = escapeHtml(displayCategory);
        const safeTitle = escapeHtml(n.title || '');
        const safeNoticeId = escapeHtml(String(n.id || ''));

        // 클릭하면 바로 '상세 읽기 모달' 오픈
        html += `
          <li class="mb-2 border-bottom pb-2">
            <button type="button" class="d-flex w-100 align-items-center bg-transparent text-start border-0 p-0"
                    data-notice-id="${safeNoticeId}" onclick="openNoticeDetail(this.dataset.noticeId, this)">
             <span class="badge ${badgeClass} me-2" style="flex-shrink:0; font-size:0.75rem;">${safeCategory}</span>
             <span class="text-dark text-truncate" style="flex-grow:1; max-width: 180px;">${safeTitle}</span>
             <small class="text-muted ms-2 text-nowrap" style="font-size:0.8rem;">${dateStr}</small>
            </button>
          </li>
        `;
    });
    listEl.innerHTML = html;
}

// 3. [더 보기 버튼] 클릭 시 -> 검색 모달 열기
// Notice detail/search is owned by notice_modal.js so index/membermanage stay aligned.
// If this shared flow changes, verify both pages rather than reintroducing local copies.
let homeNoticeAssets = null, homeNoticeVisit = 0;
function loadHomeNoticeAssets() {
    if (window.NoticeModal && window.NoticeAttachments) return Promise.resolve();
    if (!homeNoticeAssets) {
        const load = (path, hash, ready) => {
            if (ready()) return Promise.resolve();
            return new Promise((resolve, reject) => {
                const tag = document.createElement('script');
                const finish = ok => {
                    clearTimeout(timer);tag.onload=tag.onerror=null;
                    if (ok) resolve(); else { tag.remove(); reject(Error('HOME_NOTICE_ASSET')); }
                };
                const timer = setTimeout(() => finish(false), 12000);
                tag.src=path;tag.integrity=hash;tag.crossOrigin='anonymous';
                tag.onload=()=>finish(ready());tag.onerror=()=>finish(false);document.head.append(tag);
            });
        };
        homeNoticeAssets = Promise.allSettled([
            load('/shared/private_files_v1_1.js?v=cf-8330c9579b85b0c4f23427dcb316fff6', 'sha384-LK+72iGuqatMxjodUTxa5Apm5Tj2HqH6jgVCbNfiUqJZ7F1VM3rgnuKExRlcsvkf', () => !!window.CoopPrivateFiles),
            load('/shared/notice_attachments_v3.js?v=cf-bf225afb6f597564459d0498d11f4e0f',
                'sha384-gVtGPXvpq8yNUeODHsetg3sxHLHgF7UukicSPL0iEUKOq+EFFpeGuB1/nTE9876W', () => !!window.NoticeAttachments),
            load('/notice_modal_v3_live.js?v=cf-7f7404f4b53f4337d8d677bd1c02b48e',
                'sha384-SINiUfL0jaonJhH97Mw/SKtANFvOwrQ/KRc/LhIaUH5Ep/pHS8HHn16wQgPKDx8u', () => !!window.NoticeModal)
        ]).then(results => {
            if (results.some(result => result.status === 'rejected')) throw Error('HOME_NOTICE_ASSET');
        }).finally(() => { homeNoticeAssets = null; });
    }
    return homeNoticeAssets;
}
async function openHomeNotice(action, id, trigger) {
    const visit = ++homeNoticeVisit;
    try { await Promise.all([homeVisualReady, loadHomeNoticeAssets()]); }
    catch (_) {
        if (visit === homeNoticeVisit && !document.hidden) homeShowAlert('공지사항을 불러오지 못했습니다. 다시 눌러 주세요.');
        return;
    }
    if (visit === homeNoticeVisit && !document.hidden) return action === 'openList'
        ? window.NoticeModal.openList(trigger) : window.NoticeModal.openDetail(id, trigger);
}
// These events can precede the very first download of notice_modal.js.
function cancelHomeNoticeOpen() { ++homeNoticeVisit; }
window.addEventListener('pagehide', cancelHomeNoticeOpen);
window.addEventListener('hashchange', cancelHomeNoticeOpen);
document.addEventListener('visibilitychange', () => { if (document.hidden) cancelHomeNoticeOpen(); });
document.addEventListener('keydown', event => { if (event.key === 'Escape') cancelHomeNoticeOpen(); });
document.getElementById('home-news-tabs')?.addEventListener('click', cancelHomeNoticeOpen);
function openNoticeSearchModal(trigger) {
    return openHomeNotice('openList', null, trigger);
}

function filterNoticesInModal() {
    return window.NoticeModal?.filterInModal();
}

function openNoticeDetail(id, trigger) {
    return openHomeNotice('openDetail', id, trigger);
}


	/* =================================================================
	   [기능 2] 발전소 (Power Plants) - 완전 동적화 & 단일 모달
	   ================================================================= */

    function normalizePublicPlantProjectType(value) {
        return String(value || '').trim() === 'participation' ? 'participation' : 'direct';
    }

    function getPublicPlantTypeLabel(value) {
        return normalizePublicPlantProjectType(value) === 'participation' ? '참여 발전형' : '직접 발전형';
    }

    function getPublicPlantTypeBadgeHtml(plant) {
        const type = normalizePublicPlantProjectType(plant?.project_type);
        const className = type === 'participation' ? 'bg-info text-dark' : 'bg-success';
        return `<span class="badge ${className}">${escapeHtml(getPublicPlantTypeLabel(type))}</span>`;
    }

    function formatPublicPlantNumber(value, suffix) {
        const num = Number(value);
        if (!Number.isFinite(num)) return '-';
        return `${num.toLocaleString('ko-KR', {
            minimumFractionDigits: num % 1 === 0 ? 0 : 2,
            maximumFractionDigits: 2
        })}${suffix || ''}`;
    }

    function getPublicParticipationSummary(plant) {
        if (normalizePublicPlantProjectType(plant?.project_type) !== 'participation') return '';
        const parts = [];
        if (plant?.participation_capacity !== null && plant?.participation_capacity !== undefined && plant?.participation_capacity !== '') {
            parts.push(formatPublicPlantNumber(plant.participation_capacity, 'kW'));
        }
        if (plant?.participation_share_percent !== null && plant?.participation_share_percent !== undefined && plant?.participation_share_percent !== '') {
            parts.push(`지분 ${formatPublicPlantNumber(plant.participation_share_percent, '%')}`);
        }
        return parts.join(' · ');
    }

    function getPublicPlantCapacityText(plant) {
        const type = normalizePublicPlantProjectType(plant?.project_type);
        const participationSummary = getPublicParticipationSummary(plant);
        if (type === 'participation' && participationSummary) return participationSummary;
        return `${formatPublicPlantNumber(plant?.capacity, 'kW')}`;
    }

	// 1. 발전소 데이터 로드 및 분배
	async function fetchPlants(attempt) {
    // Monitor owns only the operating cards and live generation. Public
    // construction records use their own read and do not wait for live data.
    const monitorChoice = readPublicHome(() => getPublicHomeMonitor(), attempt).then(monitor => {
        if (monitor) void Promise.resolve().then(() => monitor.refresh()).catch(() => {});
        return { known: true, monitor };
    }, () => ({ known: false, monitor: null }));
    let data = null;
    try {
        const response = await executePublicReadWithRetry(async function () {
            return await readPublicHome(signal => readPublicHomeScoped(
                _client.from('site_power_plants').select('id,name,location,capacity,status,monitor_url,display_order,progress_rate,completion_date,image_url,image_fit,image_focus,project_type,participation_method,project_owner_name,participation_capacity,participation_share_percent,generation_calc_method,public_note').order('display_order'), signal
            ), attempt);
        }, 'site_power_plants');
        data = response?.data || null;
    } catch (error) {
        return false;
    }

    if(!Array.isArray(data) || (attempt && !attempt.isCurrent())) return false;

    // 전역 변수에 저장 (모달에서 쓰기 위함)
    g_plants_list = data;
    renderProgressSection(data);

    const {known, monitor} = await monitorChoice;
    // Never replace cards a monitor owns, including while it is fetching.
    if (!known || monitor || (attempt && !attempt.isCurrent())) return;

    // 1) [Portfolio 섹션] - '운영중'인 발전소만 카드 형태로 표시
    // HTML ID가 'power-plants-container' 인지 'portfolio-container' 인지 확인 필요.
    // 사용자가 주신 HTML에는 id="power-plants-container"가 내부에 있습니다.
    const pfContainer = document.getElementById('power-plants-container');

    if(pfContainer) {
        const operatingPlants = data.filter(p => p.status === '운영중');

        if(operatingPlants.length === 0) {
            pfContainer.innerHTML = '<div class="col-12 text-center py-5">현재 운영 중인 발전소가 없습니다.</div>';
        } else {
            let pfHtml = '';
            operatingPlants.forEach(p => {
                 // 이미지가 없으면 플레이스홀더 사용
	                 const imgUrl = safeUrl(p.image_url);
	                 const safePlantName = escapeHtml(p.name || '');
	                 const safeCapacity = escapeHtml(getPublicPlantCapacityText(p));
	                 const safeLocation = escapeHtml(p.location || '용인시');
	                 const safePlantId = encodeURIComponent(String(p.id || ''));
                         const typeBadge = getPublicPlantTypeBadgeHtml(p);

	                 pfHtml += `
	                  <div class="col-lg-4 col-md-6 portfolio-item mb-4" data-aos="fade-up">
                    <div class="portfolio-wrap shadow-sm rounded overflow-hidden public-plant-card">
                      <div class="coop-plant-photo-frame">
                        ${imgUrl ? `<img ${buildOptimizedImageAttrs(imgUrl,{width:640,detailCard:true})} class="coop-plant-photo" ${window.CoopPlantPresentation?.photoAttrs(p)||''} alt="${safePlantName}">`
                            : '<div class="activity-card-placeholder"><i class="bi bi-camera2" aria-hidden="true"></i></div>'}
	                      </div>
	                      <div class="portfolio-info p-3 bg-white">
	                        <div class="mb-2">${typeBadge}</div>
	                        <h4 class="fw-bold text-dark">${safePlantName}</h4>
	                        <p class="text-muted small mb-2">${safeCapacity} | ${safeLocation}</p>

                        <div class="mt-3">
                            <span class="badge bg-success">정상 가동 중</span>
                        </div>
                      </div>
                      <button type="button" class="public-plant-card-action" aria-haspopup="dialog" aria-label="${safePlantName} 상세 보기" data-home-photo-preview-plant onclick="openPlantDetail(decodeURIComponent('${safePlantId}'),this)"></button>
                    </div>
                  </div>`;
            });
            pfContainer.innerHTML = pfHtml;
        }
    }

}

// 2. [상세 모달] 발전소 상세 정보 팝업
function openPlantDetail(id, trigger = document.activeElement) {
    const p = g_plants_list.find(item => item.id === id);
    const section = document.getElementById('portfolio');
    const modal = document.getElementById('plantDetailModal');
    const Modal = window.bootstrap?.Modal;
    if (!p || !Modal || !modal || modal.dataset.plantDetailOpen || !section?.contains(trigger) || !trigger.getClientRects().length || section.hidden
        || publicHiddenSectionIds.has('portfolio') || document.querySelector('.modal.show,dialog[open]')) return;

    // 1) 기본 정보 채우기
    document.getElementById('plant-modal-title').innerText = p.name;

    const imgEl = document.getElementById('plant-modal-img');
    window.CoopPlantPresentation?.applyPhoto(imgEl,p);
    const photo = safeUrl(p.image_url);
    imgEl.dataset.originalSrc = photo || '';
    imgEl.parentElement.hidden = !photo;
    if (photo) imgEl.src = window.CoopDisplayImages?.display(photo) || photo;
    else imgEl.removeAttribute('src');
    window.CoopHomeEnhancements?.bindPlant(p,url=>window.CoopDisplayImages?.display(url) || url);

    // 2) 리스트 구성 (동적으로 생성)
	    const listContainer = document.getElementById('plant-modal-info-list');
	    const safeLocation = escapeHtml(p.location || '-');
	    const safeStatus = escapeHtml(p.status || '-');
	    const safeCapacity = escapeHtml(String(p.capacity ?? '-'));
	    const safeCompletion = escapeHtml(String(p.completion_date || '미정'));
            const projectType = normalizePublicPlantProjectType(p.project_type);
            const safeTypeLabel = escapeHtml(getPublicPlantTypeLabel(projectType));
            const safeParticipationSummary = escapeHtml(getPublicParticipationSummary(p));
            const safeOwnerName = escapeHtml(p.project_owner_name || '');
            const safePublicNote = escapeHtml(p.public_note || '');
	    let listHtml = `
	        <li class="list-group-item d-flex justify-content-between">
	          <span>사업 유형</span> <strong>${safeTypeLabel}</strong>
	        </li>
	        <li class="list-group-item d-flex justify-content-between">
	          <span>${projectType === 'participation' ? '전체 사업 용량' : '설비 용량'}</span> <strong>${safeCapacity} kW</strong>
	        </li>
	        <li class="list-group-item d-flex justify-content-between">
	          <span>위치</span> <span>${safeLocation}</span>
        </li>
        <li class="list-group-item d-flex justify-content-between">
	          <span>진행 상태</span> <strong class="text-primary">${safeStatus}</strong>
	        </li>
	    `;
            if(projectType === 'participation') {
                if(safeOwnerName) {
                    listHtml += `
	        <li class="list-group-item d-flex justify-content-between">
	          <span>사업 주체</span> <span>${safeOwnerName}</span>
	        </li>`;
                }
                if(safeParticipationSummary) {
                    listHtml += `
	        <li class="list-group-item d-flex justify-content-between">
	          <span>조합 참여분</span> <strong>${safeParticipationSummary}</strong>
	        </li>`;
                }
                if(safePublicNote) {
                    listHtml += `
	        <li class="list-group-item">
	          <span class="d-block text-muted small mb-1">공개 설명</span>
	          <span>${safePublicNote}</span>
	        </li>`;
                }
            }

    // 완공일이 있으면 추가
    if(p.completion_date) {
        listHtml += `
        <li class="list-group-item d-flex justify-content-between">
          <span>${p.status === '운영중' ? '준공일' : '준공일(예정)'}</span> <strong>${safeCompletion}</strong>
        </li>`;
    }
    listContainer.innerHTML = listHtml;
    setPublicPlantMapLink('plant-modal-map', isHomePreviewMode ? '' : p.location);

    // 3) 상태 메시지 박스 및 버튼 처리
    const statusBox = document.getElementById('plant-modal-status-box');
    const linkBtn = document.getElementById('plant-modal-link');

	    if(p.status === '운영중') {
	        statusBox.className = "alert alert-success text-center";
	        statusBox.innerHTML = projectType === 'participation'
                ? '<i class="bi bi-check-circle-fill"></i> 참여 발전 프로젝트가 운영 단계입니다. 발전량은 조합 참여분 기준으로 반영됩니다.'
                : '<i class="bi bi-check-circle-fill"></i> 현재 정상적으로 전력을 생산하고 있습니다.';

        // 모니터링 링크가 있으면 버튼 활성화
        if(p.monitor_url) {
            linkBtn.href = safeUrl(p.monitor_url) || '#';
            linkBtn.style.display = 'inline-block';
            linkBtn.innerText = '실시간 발전량 모니터링';
        } else {
            linkBtn.style.display = 'none';
        }
    } else {
        // 공사 중 등 다른 상태
        statusBox.className = "alert alert-warning text-center";
        const rate = publicPlantProgressRate(p.progress_rate);
        statusBox.innerHTML = rate === null ? '<i class="bi bi-tools"></i> 공사 진행 중' : `<i class="bi bi-tools"></i> 현재 진행률 <strong>${rate}%</strong> 입니다.`;

        linkBtn.style.display = 'none'; // 공사 중엔 모니터링 없음
    }

    // 모달 띄우기
    if (!isHomePreviewMode) modal.classList.remove('fade');
    const instance = Modal.getOrCreateInstance(modal);
    modal.dataset.plantDetailOpen = 'true';
    modal.addEventListener('hidden.bs.modal', () => {
        delete modal.dataset.plantDetailOpen;
        const active = document.activeElement;
        if ((active === document.body || modal.contains(active)) && trigger.getClientRects().length
            && !document.querySelector('.modal.show,dialog[open]')) trigger.focus({preventScroll:true});
    }, {once:true});
    instance.show(trigger);
}

    function scrollProgressPlants(direction) {
        const viewport = document.getElementById('progress-scroll-viewport');
        if (!viewport) return;

        const firstCard = viewport.querySelector('.progress-plant-card');
        const cardRect = firstCard ? firstCard.getBoundingClientRect() : null;
        const baseDistance = cardRect ? cardRect.width + 24 : viewport.clientWidth * 0.85;
        const scrollDirection = Number(direction || 1) < 0 ? -1 : 1;

        viewport.scrollBy({
            left: Math.round(baseDistance * scrollDirection),
            behavior: 'smooth'
        });
    }

    let g_progress_reveal_observer = null;
    let g_progress_reveal_fallback_cleanup = null;

    function clearProgressRevealObserver() {
        if (g_progress_reveal_observer) {
            g_progress_reveal_observer.disconnect();
            g_progress_reveal_observer = null;
        }
        if (g_progress_reveal_fallback_cleanup) {
            const cleanup = g_progress_reveal_fallback_cleanup;
            g_progress_reveal_fallback_cleanup = null;
            cleanup();
        }
    }

    function playProgressReveal(section) {
        const title = section?.querySelector('.section-title');
        const cards = Array.from(section?.querySelectorAll('.progress-plant-card') || []);
        const targets = [title, ...cards].filter(Boolean);

        targets.forEach((target, index) => {
            const delayMs = Math.min(index * 90, 270);
            target.style.setProperty('--progress-reveal-delay', `${delayMs}ms`);
            target.classList.add('progress-reveal-active');

            let cleaned = false;
            let cleanupTimer = null;
            const cleanup = function cleanupProgressReveal() {
                if (cleaned) return;
                cleaned = true;
                target.removeEventListener('animationend', cleanup);
                if (cleanupTimer !== null) window.clearTimeout(cleanupTimer);
                target.classList.remove('progress-reveal-active');
                target.style.removeProperty('--progress-reveal-delay');
            };
            target.addEventListener('animationend', cleanup, { once: true });
            cleanupTimer = window.setTimeout(cleanup, 1500);
        });
    }

    function setupProgressReveal(section) {
        clearProgressRevealObserver();
        if (!section?.querySelector('.progress-plant-card')) return;

        const reduceMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
        if (reduceMotion) return;

        if ('IntersectionObserver' in window) {
            g_progress_reveal_observer = new IntersectionObserver(function revealProgressWhenVisible(entries) {
                const entry = entries[0];
                if (!entry?.isIntersecting) return;
                clearProgressRevealObserver();
                playProgressReveal(section);
            }, {
                threshold: 0.12,
                rootMargin: '0px 0px -8% 0px'
            });
            g_progress_reveal_observer.observe(section);
            return;
        }

        let frameId = null;
        const checkVisibility = function checkProgressRevealVisibility() {
            frameId = null;
            const rect = section.getBoundingClientRect();
            const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
            if (rect.bottom < 0 || rect.top > viewportHeight * 0.92) return;
            clearProgressRevealObserver();
            playProgressReveal(section);
        };
        const queueVisibilityCheck = function queueProgressRevealVisibilityCheck() {
            if (frameId !== null) return;
            frameId = window.requestAnimationFrame(checkVisibility);
        };
        g_progress_reveal_fallback_cleanup = function cleanupProgressRevealFallback() {
            window.removeEventListener('scroll', queueVisibilityCheck);
            window.removeEventListener('resize', queueVisibilityCheck);
            if (frameId !== null) window.cancelAnimationFrame(frameId);
            frameId = null;
        };
        window.addEventListener('scroll', queueVisibilityCheck, { passive: true });
        window.addEventListener('resize', queueVisibilityCheck);
        queueVisibilityCheck();
    }

    function publicPlantProgressRate(value) {
        if (value == null || !['number','string'].includes(typeof value) || String(value).trim() === '') return null;
        const rate = Number(value);
        return Number.isFinite(rate) && rate >= 0 && rate <= 100 ? rate : null;
    }

    function getPublicPlantProgressStage(progressRate) {
        return window.CoopPlantPresentation?.stage(progressRate) || null;
    }

    function getProgressPlantCapacity(plant) {
        const capacity = Number(plant.capacity);
        return Number.isFinite(capacity) && capacity > 0 ? formatPublicPlantNumber(capacity, ' kW') : '미정';
    }

    function isPublicPlantConstructionComplete(plant) {
        return Number(plant.progress_rate) === 100
            || ['운영중','완공','준공','완공·상업운전'].includes(String(plant.status || '').trim());
    }

    function setPublicPlantMapLink(id, location) {
        const link = document.getElementById(id);
        const place = String(location || '').replace(/\s+/g,' ').trim();
        // Do not invent a pin from a city name, an unpublished address, or a future site.
        const specific = place.length <= 160 && !/(미정|미공개|비공개|후보지)/.test(place)
            && /(?:대로|로|길)\s+\d{1,6}(?:-\d{1,6})?(?:\s|,|$)|(?:동|리|가)\s+(?:산\s*)?\d{1,6}(?:-\d{1,6})?(?:번지|\s|,|$)/.test(place);
        link.hidden = !specific;
        if (!specific) { link.removeAttribute('href'); return; }
        const map = new URL('https://www.google.com/maps/search/');
        map.searchParams.set('api','1');
        map.searchParams.set('query',place);
        link.href = map.href;
    }

    function openProgressPlantDetail(plant, trigger, source = 'construction') {
        const construction = source === 'construction';
        const stage = getPublicPlantProgressStage(plant.progress_rate);
        const showStages = construction && !!stage && !isPublicPlantConstructionComplete(plant);
        const sectionId = construction ? 'progress' : 'portfolio';
        const section = document.getElementById(sectionId);
        const modal = document.getElementById('progressPlantDetailModal');
        const Modal = window.bootstrap?.Modal;
        if (isHomePreviewMode || !Modal || !modal || !section || !section.contains(trigger) || !trigger.getClientRects().length
            || section.hidden || publicHiddenSectionIds.has(sectionId) || document.querySelector('.modal.show, dialog[open]')) return;

        const name = String(plant.name || '발전소');
        const hwaseong = g_public_site_context?.platform_features?.compact_public_plant_layout===true;
        const status = document.getElementById('progress-plant-modal-state');
        const actualConstruction = construction && ['공사중','건설중'].includes(String(plant.status ?? '').replace(/\s+/g,''));
        if (hwaseong) {
            modal.dataset.plantDesign = 'hcrec';
            modal.dataset.plantConstruction = String(actualConstruction);
            modal.setAttribute('aria-labelledby','progress-plant-modal-name');
            status.textContent = actualConstruction ? '공사 중' : construction ? '' : '운영 중';
        } else {
            delete modal.dataset.plantDesign;
            delete modal.dataset.plantConstruction;
            modal.setAttribute('aria-labelledby','progress-plant-modal-title');
            status.textContent = '';
        }
        status.hidden = !status.textContent;
        const type = normalizePublicPlantProjectType(plant.project_type);
        const text = value => String(value ?? '').trim();
        const stages = document.getElementById('progress-plant-modal-stages');
        const steps = stages.querySelector('ol');
        stages.hidden = !showStages;
        steps.replaceChildren();
        if (showStages) for (const [index, step] of window.CoopPlantPresentation.stages.entries()) {
            const li = document.createElement('li');
            const current = index + 1 === stage.position;
            if (current) li.setAttribute('aria-current','step');
            li.textContent = `${step.title}${current ? ' · 현재' : ''}`;
            steps.append(li);
        }
        const rows = construction ? [
            ['진행 상태', text(plant.status)],
            ...(showStages ? [['현재 단계', stage.currentTitle], ['다음 단계', stage.nextTitle]] : []),
            [type === 'participation' ? '전체 사업 예정 용량' : '예정 용량', getProgressPlantCapacity(plant)],
            ['위치', text(plant.location) || '미정'], ['준공 예정일', text(plant.completion_date) || '미정'],
            ['사업 유형', getPublicPlantTypeLabel(type)]
        ] : [['위치', text(plant.location) || '—'], ['준공일', text(plant.completion_date)],
              ['공개 설명', text(plant.public_note)], ...plant.metrics];
        if (construction && type === 'participation') rows.push(
            ['사업 주체', text(plant.project_owner_name)], ['조합 참여분', getPublicParticipationSummary(plant)], ['공개 설명', text(plant.public_note)]
        );
        document.getElementById('progress-plant-modal-name').textContent = name;
        document.getElementById('progress-plant-modal-group-title').textContent = construction ? '사업 정보' : '설비·발전 실적';
        setPublicPlantMapLink('progress-plant-modal-map', plant.location);
        const details = document.getElementById('progress-plant-modal-details');
        details.replaceChildren();
        for (const [label, value, exactKwh] of rows) {
            if (!value) continue;
            const row = document.createElement('div');
            const term = document.createElement('dt');
            const description = document.createElement('dd');
            term.textContent = label;
            description.textContent = value;
            if (exactKwh) {
                description.title = exactKwh;
                window.CoopEnergyUnitFormat?.highlightUnit?.(description);
            }
            if (hwaseong && ['위치','공개 설명','자료 기준'].includes(label)) row.dataset.plantWide = '';
            row.append(term, description);
            details.append(row);
        }

        const photo = document.getElementById('progress-plant-modal-photo');
        if (hwaseong) modal.querySelector('.plant-detail-identity').after(photo);
        photo.hidden = true;
        photo.replaceChildren();
        const placeholder = () => {
            if (!hwaseong || !actualConstruction || !modal.classList.contains('show')) return;
            const box = document.createElement('div');
            box.className = 'progress-plant-placeholder';
            const icon = document.createElement('i');
            icon.className = 'bi bi-cone-striped'; icon.setAttribute('aria-hidden','true');
            const label = document.createElement('span'); label.textContent = '공사 중';
            box.append(icon,label); photo.replaceChildren(box); photo.hidden = false;
        };
        const instance = Modal.getOrCreateInstance(modal);
        instance.show(trigger);
        if (!modal.classList.contains('show')) return;
        modal.querySelector('.modal-body').scrollTop = 0;
        const first = modal.querySelector('.modal-header button');
        const last = modal.querySelector('.modal-footer button');
        if (hwaseong) first.focus({preventScroll:true});
        const cycleTab = event => {
            if (event.defaultPrevented || event.isComposing || event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
            const active = document.activeElement;
            const target = event.shiftKey && active === first ? last : !event.shiftKey && active === last ? first : null;
            if (!target) return;
            event.preventDefault();
            target.focus({preventScroll:true});
        };
        modal.addEventListener('keydown', cycleTab);
        modal.addEventListener('hidden.bs.modal', () => {
            modal.removeEventListener('keydown', cycleTab);
            photo.hidden = true;
            photo.replaceChildren();
            const active = document.activeElement;
            const currentTrigger = trigger.isConnected ? trigger : trigger.dataset.publicPlantKey
                && Array.from(section.querySelectorAll('[data-public-plant-key]')).find(button => button.dataset.publicPlantKey === trigger.dataset.publicPlantKey);
            if ((active === document.body || modal.contains(active)) && currentTrigger?.getClientRects().length
                && !document.querySelector('.modal.show, dialog[open]')) currentTrigger.focus({preventScroll:true});
        }, {once:true});

        // The detail photo is independent of the card image and only shows on successful load.
        const rawImage = text(plant.image_url);
        const imageUrl = rawImage && safeUrl(rawImage);
        if (!imageUrl) { placeholder(); return; }
        const url = new URL(imageUrl);
        if (url.username || url.password || url.hostname === 'via.placeholder.com') { placeholder(); return; }
        const image = document.createElement('img');
        image.alt = `${name} 사진`;
        image.dataset.originalSrc = imageUrl;
        window.CoopPlantPresentation?.applyPhoto(image,plant);
        image.decoding = 'async';
        image.addEventListener('load', () => { if (photo.contains(image)) photo.hidden = false; }, {once:true});
        image.addEventListener('error', () => { if (photo.contains(image)) { photo.replaceChildren(); placeholder(); } }, {once:true});
        photo.append(image);
        image.src = window.CoopDisplayImages?.display(imageUrl) || imageUrl;
    }

    function renderProgressSection(allPlants) {
        const sourcePlants = Array.isArray(allPlants) ? allPlants : [];
        const hwaseong = g_public_site_context?.platform_features?.compact_public_plant_layout===true;
        const inProgressPlants = sourcePlants.filter(p => hwaseong
            ? ['공사중','건설중'].includes(String(p.status ?? '').replace(/\s+/g,''))
            : p.status !== '운영중');
        const section = document.getElementById('progress');
        const container = document.getElementById('progress-container');

        if (!section || !container) return;

        section.toggleAttribute('data-hcrec-public-progress',hwaseong);
        section.dataset.progressContent = inProgressPlants.length ? 'present' : 'empty';
        if (inProgressPlants.length === 0) {
            clearProgressRevealObserver();
            container.replaceChildren();
            section.style.display = 'none';
            syncPublicSectionLinks();
            return;
        }

        section.style.display = publicHiddenSectionIds.has('progress') ? 'none' : 'block';
        syncPublicSectionLinks();

        let cardHtml = '';
        inProgressPlants.forEach(p => {
            const stage = getPublicPlantProgressStage(p.progress_rate);
            const showStages = !!stage && !isPublicPlantConstructionComplete(p);
            const realImage = p.image_url ? safeUrl(p.image_url) : '';
            const img = realImage || (hwaseong ? '' : 'https://via.placeholder.com/800x400?text=No+Image');
            const safeName = escapeHtml(p.name || '발전소');
	            const safeStatus = escapeHtml(p.status || '');
	            const safeLocation = escapeHtml(p.location || '미정');
	            const safeCapacity = escapeHtml(String(p.capacity ?? '-'));
	            const safeCompletion = escapeHtml(String(p.completion_date || '미정'));
                    const projectType = normalizePublicPlantProjectType(p.project_type);
                    const typeBadge = getPublicPlantTypeBadgeHtml(p);
                    const participationSummary = escapeHtml(getPublicParticipationSummary(p));
                    const safeOwnerName = escapeHtml(p.project_owner_name || '');
                    const safePublicNote = escapeHtml(p.public_note || '');

            cardHtml += `
            <article class="progress-plant-card">
                <div class="count-box progress-plant-card-inner public-plant-card">

                  <div class="row align-items-center">
                      <div class="col-md-5 mb-3 mb-md-0">
                          <div class="progress-plant-image coop-plant-photo-frame">
                              ${img ? `<img ${buildOptimizedImageAttrs(img,{width:640,detailCard:true})} class="coop-plant-photo" ${window.CoopPlantPresentation?.photoAttrs(p)||''} alt="${safeName}">`
                                : '<div class="progress-plant-placeholder"><i class="bi bi-cone-striped" aria-hidden="true"></i><span>공사 중</span></div>'}
                          </div>
                      </div>
                      <div class="col-md-7">
	                          <div class="d-flex align-items-center mb-2 progress-plant-title-row">
	                              <span class="badge bg-warning text-dark me-2">${safeStatus}</span>
	                                      <span class="me-2">${typeBadge}</span>
	                              <h3>${safeName}</h3>
	                          </div>

	                          <ul class="list-unstyled text-muted small mb-3">
	                              <li><i class="bi bi-geo-alt me-1"></i> 위치: ${safeLocation}</li>
	                              <li><i class="bi bi-lightning-charge me-1"></i> ${projectType === 'participation' ? '전체 사업 용량' : '용량(예정)'}: ${safeCapacity}kW</li>
                                      ${projectType === 'participation' && safeOwnerName ? `<li><i class="bi bi-building me-1"></i> 사업 주체: ${safeOwnerName}</li>` : ''}
                                      ${projectType === 'participation' && participationSummary ? `<li><i class="bi bi-people me-1"></i> 조합 참여분: ${participationSummary}</li>` : ''}
	                              <li><i class="bi bi-calendar-check me-1"></i> 준공(예정): ${safeCompletion}</li>
	                          </ul>

                                  ${projectType === 'participation' && safePublicNote ? `<p class="small text-muted mb-3">${safePublicNote}</p>` : ''}

                                  ${showStages ? `<div class="progress-stage-summary" aria-label="발전소 건립 단계">
                                      <div class="progress-stage-card is-current">
                                          <span class="progress-stage-label">현재 상황</span>
                                          <strong class="progress-stage-title">${stage.currentTitle}</strong>
                                      </div>
                                      <i class="bi bi-chevron-right progress-stage-arrow" aria-hidden="true"></i>
                                      <div class="progress-stage-card is-next">
                                          <span class="progress-stage-label">다음 단계</span>
                                          <strong class="progress-stage-title">${stage.nextTitle}</strong>
                                      </div>
                                  </div>

                          <div class="progress progress-plant-bar">
                            <div class="progress-bar progress-bar-striped progress-bar-animated bg-success" role="progressbar"
                                 style="width: ${stage.barWidth}%;"
                                 aria-valuenow="${stage.position}" aria-valuemin="1" aria-valuemax="${stage.total}">
                                 ${stage.position} / ${stage.total}단계
                            </div>
                          </div>` : ''}
                      </div>
                  </div>
                  <button type="button" class="public-plant-card-action" data-progress-plant-detail aria-haspopup="dialog" aria-label="${safeName} 상세 보기"></button>
                </div>
            </article>`;
        });
        const controlClass = inProgressPlants.length > 1 ? '' : ' is-single';
        container.innerHTML = `
            <div class="progress-scroll-toolbar${controlClass}">
                <div class="progress-scroll-hint">
                    <i class="bi bi-arrow-left-right"></i>
                    <span>가로로 넘기며 발전소별 진행 상황을 볼 수 있습니다.</span>
                </div>
                <div class="progress-scroll-controls" aria-label="발전소 건립 현황 이동">
                    <button type="button" class="progress-scroll-button" onclick="scrollProgressPlants(-1)" aria-label="이전 발전소 건립 현황 보기">
                        <i class="bi bi-chevron-left"></i>
                    </button>
                    <button type="button" class="progress-scroll-button" onclick="scrollProgressPlants(1)" aria-label="다음 발전소 건립 현황 보기">
                        <i class="bi bi-chevron-right"></i>
                    </button>
                </div>
            </div>
            <div class="progress-scroll-viewport" id="progress-scroll-viewport">
                ${cardHtml}
            </div>`;
        container.querySelectorAll('.progress-plant-card').forEach((card, index) => {
            for (const button of card.querySelectorAll('[data-progress-plant-detail]')) {
                button.addEventListener('click', event => {
                    if (!event.defaultPrevented) openProgressPlantDetail(inProgressPlants[index], button);
                });
            }
        });
        setupProgressReveal(section);
        if (window.location.hash === '#progress' && !section.hasAttribute('data-sunlit-public-progress')) {
            window.requestAnimationFrame(function revealLinkedProgressSection() {
                section.scrollIntoView({ block: 'start' });
            });
        }
        if (window.AOS && typeof AOS.refresh === 'function') {
            setTimeout(function refreshProgressAos() { window.AOS?.refresh?.(); }, 100);
        }
    }

    // [3] 연혁
// [3] 연혁 (수정됨: 심부름꾼 함수 호출 방식)
// [3] 연혁 (더 보기 기능 적용)
    async function fetchHistory(attempt) {
      const container = document.getElementById('history-container');
      if(!container) return;

      // 기존 탭과의 배포 호환성을 위해 v2가 없을 때 기존 독립 연혁으로 안전하게 대체한다.
      let { data: docs, error } = await readPublicHome(signal => _client.rpc('get_public_history_v2').abortSignal(signal), attempt);
      if (error) {
        const fallback = await readPublicHome(signal => _client.rpc('get_public_history').abortSignal(signal), attempt);
        docs = fallback.data;
        error = fallback.error;
      }

      if (error) return false;
      if (!docs || docs.length === 0) {
        container.innerHTML = '<div class="col-12 text-center text-muted py-3">등록된 연혁이 없습니다.</div>';
        return;
      }

      // 공개 RPC의 정렬에만 의존하지 않고 화면에서도 날짜 내림차순을 보장한다.
      // 최신 3건과 나머지를 같은 정렬 결과에서 잘라 더 보기 뒤에도 날짜순이 이어지게 한다.
      const orderedDocs = [...docs].sort((a, b) => {
        const dateOrder = String(b.event_date || '').localeCompare(String(a.event_date || ''));
        if (dateOrder !== 0) return dateOrder;
        const updatedOrder = String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
        if (updatedOrder !== 0) return updatedOrder;
        return String(a.id || '').localeCompare(String(b.id || ''));
      });

      const initialDocs = orderedDocs.slice(0, 3);
      const hiddenDocs = orderedDocs.slice(3);
      let historyHtml = initialDocs.map(createHistoryItemHtml).join('');

      if (hiddenDocs.length > 0) {
        // Keep the expanded columns in the same Bootstrap grid/gutter geometry.
        historyHtml += `<div id="history-hidden-area" class="col-12 px-0" style="display:none;"><div class="row mx-0">${hiddenDocs.map(createHistoryItemHtml).join('')}</div></div>`;
        historyHtml += `
          <div class="col-12 text-center mt-4" id="history-more-wrap">
            <button type="button" id="history-more-btn" class="btn btn-outline-success px-4" aria-expanded="false" aria-controls="history-hidden-area" onclick="toggleHistoryMore()">
              연혁 더 보기 <i class="bi bi-chevron-down ms-1"></i>
            </button>
          </div>`;
      }

      container.innerHTML = historyHtml;
    }

    // [보조 함수] 연혁 아이템 HTML 생성기 (코드 중복 방지)
// [보조 함수] 연혁 아이템 HTML 생성기 (스마트 포맷팅 적용)
    function createHistoryItemHtml(doc) {
        const isLinkedActivity = doc.category === 'activity' && doc.is_history_milestone === true;
        const formattedContent = isLinkedActivity ? '' : formatTextToHtml(doc.content);
        const safeDate = escapeHtml(String(doc.event_date || '').replaceAll('-','.'));
        const safeTitle = escapeHtml((isLinkedActivity ? (doc.history_title || doc.title) : doc.title) || '');
        const encodedActivityId = encodeURIComponent(String(doc.id || ''));
        const linkedActivityButton = isLinkedActivity
          ? `<button type="button" class="history-related-news-link" onclick="openActivityDetail(decodeURIComponent('${escapeHtml(encodedActivityId)}'), this)"><i class="bi bi-journal-richtext"></i><span>관련 우리 소식 보기</span></button>`
          : '';

        return `
          <div class="col-lg-8 offset-lg-2" data-aos="fade-up">
            <div class="timeline-item">
              <div class="timeline-date">${safeDate}</div>
              <div class="timeline-content">
                <h4>${safeTitle}</h4>
                ${formattedContent ? `<div class="text-muted history-description">${formattedContent}</div>` : ''}
                ${linkedActivityButton}
              </div>
            </div>
          </div>
        `;
    }

    // [신규 함수] 텍스트 -> HTML 변환기
    // 1. 엔터는 <br>로 바꿈
    // 2. '-'나 '•'로 시작하면 목록(li)으로 바꿈
    function formatTextToHtml(text) {
        if (!text) return '';

        const lines = text.split('\n'); // 줄 단위로 쪼개기
        let html = '';
        let inList = false; // 현재 목록을 만들고 있는지 체크

        lines.forEach(line => {
            line = line.trim();
            const safeLine = escapeHtml(line);

            // '-' 또는 '•'로 시작하면 목록으로 간주
            if (line.startsWith('-') || line.startsWith('•')) {
                if (!inList) {
                    html += '<ul class="mb-0 ps-3">'; // 리스트 시작
                    inList = true;
                }
                // 앞의 특수문자 빼고 내용만 넣기
                html += `<li>${escapeHtml(line.substring(1).trim())}</li>`;
            } else {
                // 목록이 끝났으면 닫아줌
                if (inList) {
                    html += '</ul>';
                    inList = false;
                }

                // 빈 줄이 아니면 출력 (엔터 처리)
                if (line !== '') {
                   html += `${safeLine}<br>`;
                }
            }
        });

        if (inList) html += '</ul>'; // 마지막에 리스트가 열려있으면 닫음
        return html;
    }

    function toggleHistoryMore() {
        const hiddenArea = document.getElementById('history-hidden-area');
        const button = document.getElementById('history-more-btn');
        const buttonWrap = document.getElementById('history-more-wrap');
        if (!hiddenArea || !button) return;

        hiddenArea.style.display = 'block';
        hiddenArea.classList.add('animate__animated', 'animate__fadeIn');
        button.setAttribute('aria-expanded', 'true');
        if (buttonWrap) buttonWrap.style.display = 'none';
        if (window.AOS && typeof window.AOS.refresh === 'function') {
            window.AOS.refresh();
        }
    }

// [보조 함수] 숫자 애니메이션 및 쉼표 찍기
// [헬퍼 함수] 숫자 업데이트 + 콤마 설정
    function updateCounter(id, target) {
      const el = document.getElementById(id);
      if(el) {
        // 1. 일단 콤마 찍어서 화면에 보여줌 (애니메이션 로딩 전 깜빡임 방지)
        el.innerText = Number(target).toLocaleString();

        // 2. 애니메이션 라이브러리용 설정
        el.setAttribute('data-purecounter-start', 0);
        el.setAttribute('data-purecounter-end', target);
        el.setAttribute('data-purecounter-duration', 1);
        el.setAttribute('data-purecounter-separator', 'true'); // ★ 콤마 켜기
      }
    }
    // [추가할 함수] 계산기 초기 설정 (최소 10만원 ~ 최대 30%)
// [수정] 계산기 초기 설정 (최소 10만원 ~ 최대 30%)
// [수정] 계산기 초기 설정 (자동 확장 + 억 단위 표시)
    function setupCalculator(totalAmount) {
        const slider = document.getElementById('investmentRange');
        const maxLabel = document.getElementById('displayMaxLimit');

        if(!slider) return;

        // 1. 최대 한도 계산 (총액의 30%, 데이터 없으면 기본 5,000만원)
        // 국장님 말씀대로 총액이 커지면 이 금액도 무제한으로 커집니다.
        const maxLimitWon = totalAmount > 0 ? (totalAmount * 0.3) : 50000000;

        // 2. 만원 단위로 변환 (슬라이더 내부용)
        const maxLimitMan = Math.floor(maxLimitWon / 10000);

        // 3. 슬라이더 설정
        slider.min = 10;        // 최소 10만원
        slider.max = maxLimitMan;
        slider.step = 1;        // 1만원 단위
        slider.value = 10;      // 시작값 10만원

        // 4. 화면 오른쪽 끝 숫자 표시 (억 단위 처리)
        if(maxLabel) {
            // 1억 미만이면 '5,000만원'
            // 1억 이상이면 '3억 5,000만원' 처럼 보이게 처리
            if (maxLimitWon >= 100000000) {
                const eok = Math.floor(maxLimitWon / 100000000);
                const man = Math.floor((maxLimitWon % 100000000) / 10000);
                maxLabel.innerText = `${eok}억 ${man > 0 ? man.toLocaleString() : ''}만원`; // 예: 30억 5,000만원
            } else {
                maxLabel.innerText = Number(maxLimitMan).toLocaleString() + "만원";
            }
        }

        // 5. UI 업데이트 실행
        calculateYield();
    }
    // DOMContentLoaded 안에 추가: await fetchAbout();

    // [신규] About 섹션 데이터 로드
// [수정] About 섹션 데이터 로드 (전체 HTML 허용 모드)
// [수정] About 섹션 데이터 로드 (샘플 강제 삭제 버전)
// [수정] About 데이터 로드 (점 삭제 + 아이콘 강제 삭제 버전)
    async function fetchAbout(attempt) {
        const { data, error } = await readPublicHome(signal => readPublicHomeScoped(_client.from('site_about').select('*').limit(1), signal), attempt);
        if (error) return false;
        const preview = window.CoopSitePreview?.get('about');
        const row = preview || (Array.isArray(data) ? data[0] : data);
        if (!row) {
            if (g_public_site_context?.coop_name && !document.documentElement.dataset.coopHomeMain) {
                // Unconfigured cooperatives must not borrow the main cooperative's introduction or photograph.
                ['about-title', 'about-subtitle', 'about-content', 'about-list'].forEach((id) => document.getElementById(id)?.replaceChildren());
                const image = hidePublicAboutPhoto();
                const helper=window.CoopHcrecAbout, columns=document.getElementById('about-content-columns');
                if(image&&columns&&helper?.matches(g_public_site_context))helper.decorate(columns,columns.querySelector('[data-about-text]'),columns.querySelector('[data-about-photo]'),image,{},'');
                window.CoopAboutDesign?.paint(columns,document.getElementById('about-content'),document.getElementById('about-list'),'',false);
            }
            return;
        }
        renderPublicAbout(row,{draft:!!preview});
    }

    function hidePublicAboutPhoto() {
        const image=document.getElementById('about-img-src');
        if(!image)return null;
        cancelHomePhoto(image);
        for(const attr of ['srcset','sizes','src','data-original-src','width','height'])image.removeAttribute(attr);
        image.hidden=true;
        image.style.display='none';
        return image;
    }

    function renderPublicAbout(defaultData, {draft=false} = {}) {
        if (window.CoopSiteInline?.isEditing('about')) return;

        // 1. 이미지
        const imgEl = document.getElementById('about-img-src');
        const source = g_homePreviewAboutPhotoRemoved ? '' : (defaultData.image_url||'');
        const helper=window.CoopHcrecAbout;
        const columns=document.getElementById('about-content-columns');
        const supportsSavedStyle=helper?.supportsPresentation(g_public_site_context)&&Object.keys(helper.sanitize(defaultData.presentation)).length>0;
        if(imgEl) cancelHomePhoto(imgEl);
        if(imgEl&&columns&&(helper?.matches(g_public_site_context)||supportsSavedStyle)){
            const original=helper.imageUrl(source,draft);
            const display=original?(helper.imageUrl(window.CoopDisplayImages?.display(original),draft)||original):'';
            // Keep the existing decorator's photo, alt and ordering contract without starting the transfer.
            const pending=!!display&&!draft&&!isHomePreviewMode&&!imgEl.hasAttribute('src');
            const shown=pending
                ? 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="1600" height="1199"/%3E'
                : window.CoopHomeWaveImages.aboutUrl(imgEl,original,display);
            if(original)imgEl.dataset.originalSrc=original;else delete imgEl.dataset.originalSrc;
            helper.decorate(columns,columns.querySelector('[data-about-text]'),columns.querySelector('[data-about-photo]'),imgEl,defaultData.presentation,shown);
            imgEl.style.display=shown?'block':'none';
            if(pending) whenHomePhotoNear(imgEl,()=>{
                imgEl.src=window.CoopHomeWaveImages.aboutUrl(imgEl,original,display);
            });
        } else if(imgEl) {
            const display=source?(window.CoopDisplayImages?.display(source)||source):'';
            if (!display) hidePublicAboutPhoto();
            else {
                imgEl.hidden=false;
                imgEl.style.display='block';
                imgEl.dataset.originalSrc=source;
                if(!draft && !isHomePreviewMode && !imgEl.hasAttribute('src')){
                    imgEl.width=1600;
                    imgEl.height=1199;
                }
                whenHomePhotoNear(imgEl,()=>{
                    imgEl.src=window.CoopHomeWaveImages.aboutUrl(imgEl,source,display);
                },draft||imgEl.hasAttribute('src'));
            }
        }

        // 2. 텍스트
        const setAboutPlainText = (element, rawValue) => {
            if (!element) return;
            const raw = String(rawValue || '');
            let value = raw;
            if (/<\/?(?:p|br|strong|b|em|i|u|h[1-6]|ul|ol|li|blockquote|a)\b/i.test(raw)) {
                const doc = new DOMParser().parseFromString(`<div>${sanitizeHtml(raw)}</div>`, 'text/html');
                const root = doc.body.firstElementChild;
                if (!root) {
                    element.replaceChildren();
                    return;
                }
                root.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
                value = String(root.textContent || '');
            }
            value = value.replace(/\u00a0/g, ' ').trim();
            element.replaceChildren();
            value.split(/\r?\n/).forEach((part, index) => {
                if (index > 0) element.appendChild(document.createElement('br'));
                if (part) element.appendChild(document.createTextNode(part));
            });
        };

        const titleEl = document.getElementById('about-title');
        setAboutPlainText(titleEl, defaultData.title || '');
        if(defaultData.text_styles?.aboutTitle?.length)CoopTextStyles.paint(titleEl,defaultData.title||'',defaultData.text_styles.aboutTitle);

        const subEl = document.getElementById('about-subtitle');
        setAboutPlainText(subEl, defaultData.subtitle || '');
        if(defaultData.text_styles?.aboutSubtitle?.length)CoopTextStyles.paint(subEl,defaultData.subtitle||'',defaultData.text_styles.aboutSubtitle);

        const contentEl = document.getElementById('about-content');
        const aboutBody=window.CoopAboutDesign?.unpack(defaultData.content) || {content:defaultData.content||'',design:''};
        if(contentEl) contentEl.innerHTML = sanitizeHtml(aboutBody.content);

        // 3. 리스트 (검은 점 제거 & 순수 텍스트 모드)
        const listEl = document.getElementById('about-list');
        if (window.CoopAboutDesign?.renderList) {
            window.CoopAboutDesign.renderList(listEl, defaultData.list_items, defaultData.text_styles?.aboutList, sanitizeHtml);
        } else if(listEl) {
            // ★ 핵심 1: 'list-unstyled' 클래스 추가 (검은 점 제거)
            listEl.className = "list-unstyled mb-3";

            if (!defaultData.list_items) {
                listEl.innerHTML = '';
                listEl.style.display = 'none';
            } else {
                listEl.style.display = 'block';

                if (defaultData.list_items.includes('<li')) {
                    // HTML 직접 입력 시
                    listEl.innerHTML = sanitizeHtml(defaultData.list_items);
                } else {
                    // 줄바꿈 입력 시 -> ★ 핵심 2: 아이콘(<i>) 없이 깔끔하게 글자만 넣음
                    let html = '';
                    const items = defaultData.list_items.split('\n');
                    let itemOffset=0;
                    items.forEach(item => {
                        if(item.trim()) {
                            // <li> 안에 그냥 텍스트만 넣음 (점도 없고 아이콘도 없음)
                            const source=CoopTextStyles.normalize(defaultData.list_items,defaultData.text_styles?.aboutList);let offset=0;const runs=[];
                            for(const run of source){const lo=Math.max(itemOffset,offset),hi=Math.min(itemOffset+item.length,offset+run.text.length);if(hi>lo)runs.push({...run,text:run.text.slice(lo-offset,hi-offset)});offset+=run.text.length;}
                            html += `<li class="mb-2">${source.length?CoopTextStyles.html(item.trim(),CoopTextStyles.trim(item,runs)):sanitizeHtml(item.trim())}</li>`;
                        }
                        itemOffset+=item.length+1;
                    });
                    listEl.innerHTML = html;
                }
            }
        }
        window.CoopAboutDesign?.paint(columns,contentEl,listEl,aboutBody.design,
            !!(imgEl&&!imgEl.hidden&&imgEl.style.display!=='none'&&(homePhotoJobs.has(imgEl)||imgEl.getAttribute('src'))),defaultData.presentation?.photo);
        [titleEl,subEl,contentEl,listEl].forEach(node=>window.CoopTextStyles?.adapt(node));
    }
// =================================================================
    // [기능] 협력단체 (Partners) 로드 & 모달 제어
    // =================================================================


    function useHwaseongPartnerPriority() {
       return !isHomePreviewMode && ['hcrec.kr','www.hcrec.kr'].includes(location.hostname)
           && document.documentElement.dataset.homeNavState === 'ready';
    }

    function loadPartnerBadges(owner) {
       if (owner.rows) return Promise.resolve(owner.rows);
       if (owner.pending) return owner.pending;
       owner.pending = readPublicHome(signal => readPublicHomeScoped(_client.from('site_badges')
           .select('code,name,color,icon'), signal)).then(({data,error}) => {
           if (error || owner !== partnerBadges
               || window.__PUBLIC_SHOW_PARTNER_BADGES__ === false) return null;
           if (!Array.isArray(data)) return null;
           owner.rows = data;
           return owner.rows;
       }).catch(() => null).finally(() => { owner.pending = null; });
       return owner.pending;
    }

    async function fetchPartners(attempt) {
       const container = document.getElementById('partners-container');
       if(!container) return;

       // A missing or slow badge definition must not block the directory.
       const { data: partners, error } = await readPublicHome(async signal => {
           const coopId = await getVisibleSiteCoopId();
           if (!coopId || signal.aborted) throw Error('PUBLIC_COOP_CONTEXT_UNAVAILABLE');
           return _client.rpc('get_public_site_partners_v1', {p_coop_id:coopId}).abortSignal(signal);
       }, attempt);

       if (error || !Array.isArray(partners)) return false;
       if (!partners.length) {
           g_partners_list = [];
           container.innerHTML = '<div class="col-12 text-center py-5 text-muted">등록된 협력 단체가 없습니다.</div>';
           return;
       }

       g_partners_list = partners;
       let html = '';

       partners.forEach(p => {
           const safeName = escapeHtml(p.name || '');
           const safeLogo = p.logo_url ? safeUrl(p.logo_url) : null;
           const safePartnerId = escapeJsString(p.id || '');
           // 리스트 화면: 로고 있으면 이미지, 없으면 텍스트
           const content = safeLogo
               ? `<span class="partner-logo-renderer" data-logo-url="${escapeHtml(safeLogo)}">
                    <img crossorigin="anonymous" src="${escapeHtml(window.CoopDisplayImages?.display(safeLogo,'small')||safeLogo)}" class="partner-logo-original img-fluid" alt="${safeName}" loading="lazy" decoding="async">
                    <img class="partner-logo-cleaned img-fluid" alt="" aria-hidden="true">
                  </span>`
               : `<span class="partner-text">${safeName}</span>`;

           // ★ 카드 디자인 적용 (col-6 col-md-4 col-lg-3 + partner-card 클래스)
           html += `
            <div class="col-6 col-md-4 col-lg-3">
                <div class="partner-card" onclick="openPartnerDetail('${safePartnerId}')">
                    ${content}
                </div>
            </div>
           `;
       });

       container.innerHTML = html;
       window.PartnerLogoTheme?.enhanceAll(container);
    }

    // [상세 모달 열기]
    function openPartnerDetail(id) {
        const p = g_partners_list.find(item => item.id == id);
        if(!p) return;

        const imgEl = document.getElementById('pt-modal-logo');
        const logoRendererEl = document.getElementById('pt-modal-logo-renderer');
        const textLogoEl = document.getElementById('pt-modal-text-logo');
        const nameEl = document.getElementById('pt-modal-name');

        // ★ 핵심 로직: 로고가 있으면 -> 이미지만 크게, 텍스트 로고 숨김
        //              로고가 없으면 -> 텍스트 로고 크게 보여줌
        const modalLogo = p.logo_url ? safeUrl(p.logo_url) : null;
        if(modalLogo) {
            imgEl.src = window.CoopDisplayImages?.display(modalLogo)||modalLogo;
            imgEl.alt = p.name || '단체 로고';
            logoRendererEl.style.display = 'flex';
            window.PartnerLogoTheme?.enhance(logoRendererEl, modalLogo);
            textLogoEl.style.display = 'none';
        } else {
            logoRendererEl.style.display = 'none';
            textLogoEl.innerText = p.name || '';
            textLogoEl.style.display = 'block';
        }

        // 하단 단체명 (보조 텍스트)
        nameEl.innerText = p.name || '';

        // 설명
        document.getElementById('pt-modal-desc').innerText = p.description || '함께하는 든든한 파트너입니다.';

        // 뱃지 렌더링
        const badgeContainer = document.getElementById('pt-modal-badges');
        badgeContainer.innerHTML = '';
        badgeContainer.hidden = window.__PUBLIC_SHOW_PARTNER_BADGES__ === false;

        const modal = document.getElementById('partnerDetailModal');
        if (!window.bootstrap?.Modal) return;
        partnerBadges.detail = null;
        if (!badgeContainer.hidden && Array.isArray(p.badges) && p.badges.length > 0) {
            const owner = partnerBadges;
            const detail = {};
            owner.detail = detail;
            modal.addEventListener('hide.bs.modal', () => {
                if (owner.detail === detail) owner.detail = null;
            }, {once:true});
            void loadPartnerBadges(owner).then(definitions => {
                if (!definitions || owner !== partnerBadges || owner.detail !== detail
                    || window.__PUBLIC_SHOW_PARTNER_BADGES__ === false) return;
                for (const code of p.badges) {
                    const def = definitions.find(item => item.code === code);
                    if (!def) continue;
                    const badge = document.createElement('span');
                    badge.className = 'badge rounded-pill border px-3 py-2 d-flex align-items-center gap-1';
                    const color = typeof def.color === 'string' && /^[a-z-]+$/.test(def.color) ? def.color : 'secondary';
                    badge.style.setProperty('background-color',`var(--bs-${color}-bg-subtle)`);
                    badge.style.setProperty('color',`var(--bs-${color}-text-emphasis)`);
                    badge.style.setProperty('border-color',`var(--bs-${color}-border-subtle)`,'important');
                    const icon = document.createElement('span');
                    icon.style.fontSize = '1.1em'; icon.textContent = def.icon || '';
                    badge.append(icon,document.createTextNode(def.name || ''));
                    badgeContainer.append(badge);
                }
            });
        }

        // 링크 버튼
        const linkBtn = document.getElementById('pt-modal-link');
        const safeLink = p.link_url ? safeUrl(p.link_url) : null;
        if(safeLink) {
            linkBtn.href = safeLink;
            linkBtn.style.display = 'inline-block';
        } else {
            linkBtn.style.display = 'none';
        }

        bootstrap.Modal.getOrCreateInstance(modal).show();
    }
    // =================================================================
    // [기능] FAQ 데이터 로드 (카드형 아코디언)
    // =================================================================
    async function fetchFaqs(attempt) {
       const container = document.getElementById('faq-list-container');
       if(!container) return;

       function bindPublicFaqQueue() {
        let pending = null;
        const transitioning = () => !!container.querySelector('.answer-block.collapsing');
        const buttonFor = target => target?.closest?.('button.question-block[data-bs-toggle="collapse"]');
        // Bootstrap delegates at document capture; intercept only this list before it does.
        window.addEventListener('click', event => {
            const button = buttonFor(event.target);
            if (!button || !container.contains(button) || !window.bootstrap?.Collapse || !transitioning()) return;
            pending = button;
            event.preventDefault();
            event.stopPropagation();
        }, true);
        const finish = () => queueMicrotask(() => {
            if (transitioning() || !pending) return;
            const next = pending;
            pending = null;
            if (next.isConnected && container.contains(next) && !next.disabled) next.click();
        });
        for (const event of ['shown.bs.collapse', 'hidden.bs.collapse']) container.addEventListener(event, finish);
        container.addEventListener('show.bs.collapse', event => {
            if (event.target.parentElement?.parentElement === container && transitioning()) event.preventDefault();
        });
       }

       // 1. DB에서 공개된(is_visible=true) FAQ만 가져오기
       const { data: faqs, error } = await readPublicHome(signal => readPublicHomeScoped(_client
           .from('site_faqs')
           .select('*')
           .eq('is_visible', true)
           .order('display_order', { ascending: true }), signal), attempt);

       if (error) return false;
       // Prepare the accordion as a group before input; lazy construction during
       // another answer's animation can reset that answer's aria-expanded.
       const collapse = window.bootstrap?.Collapse;
       if (!container.dataset.faqStateBound) {
           container.dataset.faqStateBound = 'true';
           bindPublicFaqQueue();
       }
       container.querySelectorAll('.answer-block').forEach(answer => {
           const dispose = () => {
               answer.removeEventListener('shown.bs.collapse', dispose);
               answer.removeEventListener('hidden.bs.collapse', dispose);
               collapse?.getInstance(answer)?.dispose();
           };
           if (answer.classList.contains('collapsing')) {
               answer.addEventListener('shown.bs.collapse', dispose, { once:true });
               answer.addEventListener('hidden.bs.collapse', dispose, { once:true });
           } else dispose();
       });
       if (!faqs || faqs.length === 0) {
           container.innerHTML = '<div class="text-center text-muted py-5">등록된 질문이 없습니다.</div>';
           return;
       }

       let html = '';

       // 2. 카드 HTML 생성 (Bootstrap Collapse 활용)
       faqs.forEach((f, index) => {
            // 줄바꿈 처리 (\n -> <br>) + 이스케이프
            const safeCategory = escapeHtml(f.category || '');
            const safeQuestion = escapeHtml(f.question || '');
            const answerHtml = escapeHtml(f.answer || '').replace(/\n/g, '<br>');
            const safeFaqId = String(f.id || `faq_${index}`).replace(/[^a-zA-Z0-9_-]/g, '_');

            html += `
             <li data-aos="fade-up" data-aos-delay="${index * 100}">
                 <button type="button" id="faq-question-${safeFaqId}" class="question-block" data-bs-toggle="collapse" data-bs-target="#faq-content-${safeFaqId}" aria-controls="faq-content-${safeFaqId}" aria-expanded="false">
                     <span class="d-flex align-items-center">
                         <span class="q-icon" aria-hidden="true">Q.</span>
                        <span>[${safeCategory}] ${safeQuestion}</span>
                     </span>
                     <i class="bi bi-chevron-down toggle-icon" aria-hidden="true"></i>
                 </button>

                <div id="faq-content-${safeFaqId}" class="collapse answer-block" data-bs-parent="#faq-list-container">
                    <p class="mb-0 mt-2">
                        ${answerHtml}
                     </p>
                 </div>
             </li>
            `;
        });

       container.innerHTML = html;
       container.querySelectorAll('.answer-block').forEach(answer => collapse?.getOrCreateInstance(answer, { toggle:false }));
    }

    function getPublicSessionSocialIds(user) {
        const result = { kakao: '', naver: '' };
        const identities = Array.isArray(user?.identities) ? user.identities : [];
        identities.forEach((identity) => {
            const provider = String(identity?.provider || '').trim().toLowerCase();
            const providerId = String(
                identity?.provider_id ||
                identity?.identity_data?.provider_id ||
                identity?.identity_data?.sub ||
                ''
            ).trim();
            if (!providerId) return;
            if (provider === 'kakao' && !result.kakao) result.kakao = providerId;
            if ((provider === 'custom:naver' || provider === 'naver') && !result.naver) result.naver = providerId;
        });
        return result;
    }
    function getHomeMembermanageUrl() {
        if (window.CoopRouteGuard && typeof window.CoopRouteGuard.buildSiblingPageUrl === 'function') {
            return window.CoopRouteGuard.buildSiblingPageUrl('membermanage.html');
        }
        return new URL('membermanage.html', window.location.href).href;
    }

    function setHomeAuthUiState(isLoggedIn, membershipState = 'none') {
        g_hcrecBannerMemberAction = isLoggedIn && membershipState === 'active' ? 'active' : 'original';
        syncHcrecBannerMemberAction();
        const authLink = document.getElementById('homeAuthLink');
        const signupLink = document.getElementById('homeSignupLink');
        const memberUrl = getHomeMembermanageUrl();
        const hasProfile = isLoggedIn && ['active', 'pending', 'former'].includes(membershipState);

        if (authLink) {
            // If the fallback has focus, let the user follow it instead of removing it.
            authLink.toggleAttribute('data-portal-redundant',hasProfile);
            authLink.textContent = isLoggedIn && !hasProfile ? '계정 연결' : '조합원 로그인';
            authLink.href = memberUrl;
        }

        if (signupLink) {
            const label = membershipState === 'pending' ? '가입 신청 확인' : membershipState === 'former' ? '내 신청 보기' : '내 정보 보기';
            signupLink.textContent = hasProfile ? label : '조합원 가입';
            signupLink.href = hasProfile ? memberUrl : resolveSignupEntryHref('/signup');
            signupLink.setAttribute('aria-label', signupLink.textContent);
        }
        document.documentElement.dataset.homeAuthState = 'ready';
        const status = document.getElementById('homeAuthStatus');
        if (status) status.hidden = true;
    }

    let homeAuthUiRevision = 0;
    let homeAuthOwner = '';
    let homeAuthMembership = null;
    let homeAuthRequest = null;
    let homeAuthTimer = null;
    function setHomeAuthPending(failed = false) {
        g_hcrecBannerMemberAction = 'checking';
        syncHcrecBannerMemberAction();
        document.documentElement.dataset.homeAuthState = failed ? 'failed' : 'loading';
        const authLink = document.getElementById('homeAuthLink');
        if (authLink) {
            authLink.removeAttribute('data-portal-redundant');
            authLink.textContent = '조합원 로그인';
        }
        const status = document.getElementById('homeAuthStatus');
        if (status) {
            status.hidden = false;
            status.textContent = failed ? '로그인 상태 확인 지연' : '확인 중…';
            status.setAttribute('aria-label', failed ? '로그인 상태 확인 지연' : '로그인 상태 확인 중');
        }
    }
    async function refreshHomeAuthUi() {
        if (homeAuthRequest?.revision === homeAuthUiRevision) return homeAuthRequest.promise;
        g_hcrecBannerMemberAction = 'checking';
        syncHcrecBannerMemberAction();
        const revision = ++homeAuthUiRevision;
        const request = {revision,promise:null};
        homeAuthRequest = request;
        request.promise = (async () => {
            const controller = new AbortController();
            let timer;
            const timeout = new Promise((_, reject) => {
                timer = setTimeout(() => { controller.abort(); reject(Error('READ_TIMEOUT')); },15000);
            });
            try {
                const response = await Promise.race([_client.auth.getSession(),timeout]);
                if (revision !== homeAuthUiRevision) return;
                if (response.error) throw response.error;
                const session = response.data?.session;
                if (!session) {
                    homeAuthOwner = ''; homeAuthMembership = null;
                    setHomeAuthUiState(false); return;
                }
                const owner = String(session.user?.id || '');
                if (!owner) throw Error('AUTH_UNAVAILABLE');
                if (homeAuthOwner !== owner) { homeAuthOwner = owner; homeAuthMembership = null; }
                // A repeat Auth event must not turn a known member into a signup visitor.
                if (homeAuthMembership === null) setHomeAuthPending();
                const query = _client.rpc('get_my_public_membership_state');
                const { data, error } = await Promise.race([query.abortSignal ? query.abortSignal(controller.signal) : query,timeout]);
                if (error) throw error;
                if (!['none','active','pending','former'].includes(data)) throw Error('MEMBERSHIP_UNAVAILABLE');
                if (revision !== homeAuthUiRevision || owner !== homeAuthOwner) return;
                homeAuthMembership = data;
                setHomeAuthUiState(true, data);
            } catch (error) {
                if (revision !== homeAuthUiRevision) return;
                console.warn('refreshHomeAuthUi failed:', String(error?.code || 'READ_FAILED'));
                // Only the same owner's already-confirmed presentation may remain.
                if (homeAuthMembership === null) setHomeAuthPending(true);
                else setHomeAuthUiState(true, homeAuthMembership);
            } finally {
                clearTimeout(timer);
                if (homeAuthRequest === request) homeAuthRequest = null;
            }
        })();
        return request.promise;
    }

    function bindHomeAuthState() {
        if (bindHomeAuthState.bound) return;
        bindHomeAuthState.bound = true;
        if (!_client?.auth || typeof _client.auth.onAuthStateChange !== 'function') return;
        _client.auth.onAuthStateChange((_event, session) => {
            if (!session) {
                ++homeAuthUiRevision; homeAuthOwner = ''; homeAuthMembership = null;
                clearTimeout(homeAuthTimer); homeAuthTimer = null;
                setHomeAuthUiState(false); return;
            }
            const owner = String(session.user?.id || '');
            // Duplicate initial notifications and token rotation do not change a known membership.
            // Keep actual sign-in, return, account changes and first-read failure recovery live.
            if (owner && owner === homeAuthOwner && homeAuthMembership !== null
                && (_event === 'INITIAL_SESSION' || _event === 'TOKEN_REFRESHED')) return;
            if (owner !== homeAuthOwner) {
                ++homeAuthUiRevision; homeAuthOwner = owner; homeAuthMembership = null;
                setHomeAuthPending();
            }
            // Defer RPCs until outside Supabase Auth's callback lock.
            if (homeAuthTimer === null) homeAuthTimer = setTimeout(() => {
                homeAuthTimer = null; void refreshHomeAuthUi();
            }, 0);
        });
    }

   // [이스터 에그] 콘솔 환영 메시지
function printConsoleSignature() {
    const titleStyle = "color: #2e7d32; font-size: 30px; font-weight: bold; font-family: 'GmarketSans', sans-serif; text-shadow: 2px 2px 0px #ebf5eb;";
    const subStyle = "color: #555; font-size: 14px; padding: 5px 0;";
    const badgeStyle = "background: #2e7d32; color: #fff; padding: 4px 8px; border-radius: 4px; font-weight: bold; margin-right: 5px;";
    const geminiStyle = "background: linear-gradient(90deg, #4285F4, #9B72CB, #D96570); color: #fff; padding: 4px 8px; border-radius: 4px; font-weight: bold;";

}

// Bootstrap ignores hide() from show until shown. Scope a quick dismissal to
// that entrance, including Escape before Bootstrap moves focus off the opener.
(() => {
    let entering = null;
    const own = new Set(['partnerDetailModal','activityDetailModal','externalNewsDetailModal',
        'plantDetailModal','opsContactModal','patchNoteModal']);
    document.addEventListener('show.bs.modal', event => {
        const modal = event.target;
        if (!own.has(modal.id) || event.defaultPrevented) return;
        cancelHomeNoticeOpen();
        invalidateActivityDetailRequest();
        if (modal.id !== 'patchNoteModal' && modal.classList.contains('fade')) entering = { modal, close:false };
    });
    document.addEventListener('click', event => {
        const modal = entering?.modal;
        if (modal?.contains(event.target) && event.target.closest('[data-bs-dismiss="modal"]')) entering.close = true;
    }, true);
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && entering && !event.defaultPrevented && !document.querySelector('dialog[open]')) entering.close = true;
    });
    document.addEventListener('shown.bs.modal', event => {
        if (entering?.modal !== event.target) return;
        const {modal, close} = entering;
        entering = null;
        if (close) window.bootstrap?.Modal.getInstance(modal)?.hide();
    });
    document.addEventListener('hide.bs.modal', event => {
        if (entering?.modal === event.target) entering = null;
        if (own.has(event.target.id) && event.target.contains(document.activeElement)) document.activeElement?.blur();
    });
})();

function openOpsContactModal() {
    const modalEl = document.getElementById('opsContactModal');
    if (!modalEl || !window.bootstrap?.Modal) return;
    window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
}
