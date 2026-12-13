/* Public monitor selected only by the current tenant's server context. */
(function (global) {
  'use strict';

  const doc = global.document;
  const numberFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
  const normalHost = value => String(value || '').trim().toLowerCase().replace(/\.$/, '');
  const publicUrl = raw => {
    if(typeof raw!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[^?#\s]*)?$/i.test(raw))return '';
    try { const u=new URL(raw); return u.hostname&&!u.username&&!u.password?u.href:''; } catch (_) {return '';}
  };
  const number = value => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== ''))
    && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
  const formatted = value => number(value) === null ? '—' : numberFormat.format(Number(value));
  const energy = value => global.CoopEnergyUnitFormat?.formatParts(value);
  const energyDetail = (label, value) => {
    const parts = energy(value);
    return [label, parts?.text ?? '—', parts?.scaled ? parts.exactKwhText : null];
  };
  const kstDay = value => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(date);
  };
  const timeLabel = value => {
    const date = new Date(value);
    return !value || Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
    }).format(date);
  };
  const sum = values => values.length && values.every(value => value !== null)
    ? values.reduce((total, value) => total + value, 0) : null;
  const metric = (plant, field) => ['live', 'stale'].includes(plant.data_state)
    ? number(plant[field]) : null;
  const todayValue = (plant, today) => plant.fetched_at && kstDay(plant.fetched_at) === today
    ? metric(plant, 'today_kwh') : null;

  function monthValue(plant, now) {
    const today = kstDay(now);
    const dayCount = Number(today.slice(-2));
    const prefix = today.slice(0, 8);
    const confirmed = plant.confirmed_month === prefix + '01' ? number(plant.confirmed_month_kwh) : null;
    if (confirmed !== null) return confirmed;
    const days = new Map();
    for (const row of Array.isArray(plant.monthly_generation) ? plant.monthly_generation : []) {
      const amount = number(row?.kwh);
      if (amount !== null && typeof row?.date === 'string' && row.date.startsWith(prefix) && row.date <= today) {
        days.set(row.date, amount);
      }
    }
    // Use the latest today's value, not an older daily-history collection.
    const latestToday = todayValue(plant, today);
    if (latestToday !== null) days.set(today, latestToday);
    const values = [];
    for (let day = 1; day <= dayCount; day += 1) {
      const value = days.get(prefix + String(day).padStart(2, '0'));
      if (value === undefined || value === null) return null;
      values.push(value);
    }
    return sum(values);
  }

  function element(tag, className, text) {
    const el = doc.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function create(options) {
    const context=options?.context, settings=context?.platform_features?.monitor;
    const initialUrl=publicUrl(settings?.url);
    if(!context?.coop_id||!options.client||normalHost(options.hostname)!==normalHost(context.hostname)
       ||!initialUrl||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(settings?.slug||''))return null;
    const status = doc.getElementById('status');
    const portfolio = doc.getElementById('portfolio');
    const container = doc.getElementById('power-plants-container');
    if (!status || !container) return null;
    status.classList.add('public-monitor-connected');
    portfolio?.classList.add('public-monitor-connected');
    const dayLabel = doc.getElementById('power-stat-day-label');
    if (dayLabel) dayLabel.textContent = '오늘 발전량';
    const stamp = doc.getElementById('public-power-stats-timestamp');
    const toolbar = element('div', 'public-monitor-toolbar');
    const link = element('a', 'btn btn-sm btn-outline-primary rounded-pill', '발전 모니터 보기');
    link.href = initialUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    toolbar.append(link);
    const retry=element('button','btn btn-sm btn-outline-primary rounded-pill','발전 현황 다시 확인');
    retry.type='button';retry.hidden=true;
    retry.addEventListener('click',()=>{if(refreshFailed&&!doc.hidden)void refresh(true);});
    toolbar.append(retry);
    stamp?.after(toolbar);
    const statusMessage = element('div', 'public-monitor-message');
    statusMessage.setAttribute('role', 'status');
    toolbar.after(statusMessage);
    let inFlight = null;
    let timer = null;
    let lastLoaded = 0;
    let dayTimer = null, snapshot = null, renderedDay = '', refreshFailed = false;
    let hasData = false;
    let interval = 180000;
    let disposed = false;

    function writeStats(values) {
      ['latest-day', 'month', 'cumulative'].forEach((key, index) => {
        const value = doc.getElementById('power-stat-' + key + '-kwh');
        const unit = doc.getElementById('power-stat-' + key + '-unit');
        const parts = energy(values[index]);
        if (value) {
          value.textContent = parts?.valueText ?? '—';
          if (parts?.scaled) value.title = parts.exactKwhText;
          else value.removeAttribute('title');
        }
        if (unit) {
          unit.textContent = '(' + (parts?.unit ?? 'kWh') + ')';
          global.CoopEnergyUnitFormat?.highlightUnit?.(unit);
        }
      });
      const count = doc.getElementById('power-stat-operating-count');
      if (count) count.textContent = formatted(values[3]);
    }
    writeStats([null, null, null, null]);
    if (stamp) stamp.textContent = '발전 현황을 불러오는 중';
    container.replaceChildren(element('div', 'col-12 text-center py-4', '발전소 현황을 불러오는 중입니다.'));

    function plantPeriod(now = Date.now()) {
      const clock = (now + 9 * 3600000) % 86400000;
      const start = 6 * 3600000, end = 21.5 * 3600000;
      const night = clock < start || clock >= end;
      const next = clock < start ? start : clock < end ? end : start + 86400000;
      return {night, label:night ? '🌙 야간 휴식 중' : '운영 중', wait:next - clock};
    }
    let renderedNight;
    function sampleWindow(plant, now = Date.now(), sources = []) {
      const fetched = Date.parse(plant.fetched_at);
      if (!Number.isFinite(fetched)) return 'late';
      const minute = 60_000, day = 1440 * minute;
      const kst = now + 540 * minute;
      const end = Math.floor((kst - 360 * minute) / day) * day + (1290 - 540) * minute;
      const provider = sources?.find(s => s.provider === plant.provider);
      const attempt = Date.parse(provider?.last_attempt_at);
      const relay = provider?.sync_state === 'success' && attempt >= fetched && attempt - fetched <= 15 * minute;
      if (now >= end && fetched <= now && (fetched >= end || (relay && attempt >= end && attempt <= now))) return 'night';
      return now - fetched > 65 * minute ? 'late' : 'current';
    }

    function render(data) {
      const plants = data.plants;
      const now = Date.now();
      const today = kstDay(now);
      const months = plants.map(p => monthValue(p, now));
      const knownMonths = months.filter(value => value !== null);
      writeStats([sum(plants.map(p => todayValue(p, today))), sum(knownMonths),
        sum(plants.map(p => metric(p, 'lifetime_kwh'))), plants.length]);
      options.onGenerationMonths?.(plants, now, plant => monthValue(plant, now), data.history_closed);
      const updated = timeLabel(data.last_updated);
      if (stamp) stamp.textContent = updated ? `${updated} 기준` : '발전량 수집 대기 중';
      const halfHour = Number(data.refresh_seconds) === 1800;
      const delayed = plants.some(p => !p.fetched_at || p.data_state !== 'live'
        || !Number.isFinite(Date.parse(p.fetched_at))
        || (halfHour ? sampleWindow(p, now, data.sources) === 'late' : now - Date.parse(p.fetched_at) > 600000));
      const period = plantPeriod(now);
      renderedNight = period.night;
      statusMessage.textContent = [halfHour && plants.length ? period.label : '',
        delayed ? '일부 발전소의 최신 자료를 기다리고 있습니다.' : '',
        halfHour ? '발전 시간대(06:00~21:30) 30분마다 자동 수집하며 야간에는 수집을 중단합니다.' : '',
        knownMonths.length && knownMonths.length < plants.length ? '이번 달 누적은 자료가 확인된 발전소만 합산했습니다.' : ''].filter(Boolean).join(' ');
      const fragment = doc.createDocumentFragment();
      if (!plants.length) fragment.append(element('div', 'col-12 text-center py-4', '현재 공개된 운영 발전소가 없습니다.'));
      plants.forEach((plant, index) => {
        const cell = element('div', 'col-lg-6 col-md-6 mb-4');
        const card = element('article', 'public-monitor-plant');
        if (plant.image_url && global.CoopPlantPresentation) {
          let url;
          try { url = new URL(plant.image_url, global.location.origin); } catch (_) { /* Invalid legacy URL. */ }
          if (url && ['http:','https:'].includes(url.protocol) && !url.username && !url.password) {
            const frame = element('div','coop-plant-photo-frame mb-3');
            const image = element('img','coop-plant-photo');
            image.alt = plant.full_name || plant.short_name || '발전소 사진';
            image.loading = 'lazy'; image.decoding = 'async';
            global.CoopPlantPresentation.applyPhoto(image, plant);
            image.src = global.CoopDisplayImages?.display(url.href,'small') || url.href;
            frame.append(image);card.append(frame);
          }
        }
        const heading = element('div', 'public-monitor-plant-heading');
        const icon = element('i', 'bi bi-sun public-monitor-plant-icon');
        icon.setAttribute('aria-hidden', 'true');
        const title = element('div', 'public-monitor-plant-title');
        title.append(element('h3', '', plant.full_name || plant.short_name || '태양광 발전소'));
        const location = String(plant.location_label || '').trim();
        if (location) title.append(element('p', 'public-monitor-location', location));
        heading.append(icon, title);
        card.append(heading);
        const details = element('dl', 'public-monitor-metrics');
        [['설비 용량', `${formatted(plant.capacity_kw)} kW`], energyDetail('오늘 발전량', todayValue(plant, today)),
          ['현재 출력', `${formatted(metric(plant, 'current_kw'))} kW`], energyDetail('누적 발전량', metric(plant, 'lifetime_kwh'))]
          .forEach(([label, value, exactKwh]) => {
            const group = element('div');
            const reading = element('dd', '', value);
            if (exactKwh) {
              reading.title = exactKwh;
              global.CoopEnergyUnitFormat?.highlightUnit?.(reading);
            }
            group.append(element('dt', '', label), reading);
            details.append(group);
          });
        card.append(details);
        const fetched = timeLabel(plant.fetched_at);
        if (fetched) card.append(element('p', 'public-monitor-plant-time', `${fetched} 기준`));
        if (typeof options.onPlantDetails === 'function') {
          card.classList.add('public-plant-card');
          const name = plant.full_name || plant.short_name || '태양광 발전소';
          const button = element('button', 'public-plant-card-action');
          button.type = 'button';
          button.setAttribute('aria-haspopup', 'dialog');
          button.setAttribute('aria-label', `${name} 상세 보기`);
          if (plant.display_order != null) button.dataset.publicPlantKey = `${plant.display_order}:${name}`;
          const statusLabels = {generating:'발전 중',night:'야간',stopped:'정지',offline:'연결 끊김'};
          const operating = ['live','stale'].includes(plant.data_state) && Object.hasOwn(statusLabels,plant.operational_state)
            ? statusLabels[plant.operational_state] : '확인 중';
          const measure = (value, unit) => value == null ? '—' : `${formatted(value)} ${unit}`;
          const metrics = [
            ['운전 상태', halfHour ? period.label : operating], ['설비 용량', measure(number(plant.capacity_kw),'kW')],
            ['현재 출력', measure(metric(plant,'current_kw'),'kW')], energyDetail('오늘 발전량', todayValue(plant, today)),
            energyDetail('이번 달 누적', months[index]), energyDetail('누적 발전량', metric(plant, 'lifetime_kwh')),
            ['자료 기준', fetched ? fetched + (plant.data_state === 'stale' ? ' · 갱신 대기' : '') : '수집 대기 중']
          ];
          button.addEventListener('click', event => {
            if (!event.defaultPrevented && button.isConnected) options.onPlantDetails({
              name,location,metrics,sitePlantId:plant.site_plant_id,
              image_url:plant.image_url,image_fit:plant.image_fit,image_focus:plant.image_focus
            }, button);
          });
          card.append(button);
        }
        cell.append(card);
        fragment.append(cell);
      });
      container.replaceChildren(fragment);
      hasData = true;
      snapshot = data;
      renderedDay = today;
      scheduleDayBoundary();
    }

    // A calendar boundary is a display change, not another collection or fetch.
    function scheduleDayBoundary() {
      global.clearTimeout(dayTimer);
      if (!snapshot || disposed || doc.hidden) return;
      const day = 86400000;
      const untilMidnight = day - ((Date.now() + 9 * 3600000) % day);
      const wait = Number(snapshot.refresh_seconds) === 1800 ? Math.min(untilMidnight, plantPeriod().wait) : untilMidnight;
      dayTimer = global.setTimeout(syncDay, wait + 1);
    }
    function syncDay() {
      if (disposed || !snapshot || doc.hidden) return;
      if (renderedDay === kstDay(Date.now()) &&
          (Number(snapshot.refresh_seconds) !== 1800 || renderedNight === plantPeriod().night)) return scheduleDayBoundary();
      const buttons = [...container.querySelectorAll('.public-plant-card-action')];
      const focusIndex = buttons.indexOf(doc.activeElement);
      const message = statusMessage.textContent;
      render(snapshot);
      if (refreshFailed) {
        statusMessage.textContent = message;
        options.onGenerationMonthsIssue?.(true);
      }
      if (focusIndex >= 0) container.querySelectorAll('.public-plant-card-action')[focusIndex]?.focus({preventScroll:true});
    }

    const sections=[status,portfolio,doc.getElementById('public-generation-trend')].filter(Boolean);
    const inView=new Set();
    let started=false, suspended=false;
    const observer=typeof global.IntersectionObserver==='function' ? new global.IntersectionObserver(entries=>{
      const previouslyVisible=inView.size>0;
      for(const entry of entries){
        if(entry.isIntersecting)inView.add(entry.target);
        else inView.delete(entry.target);
      }
      if(!inView.size)global.clearTimeout(timer);
      else if(!previouslyVisible&&hasData&&!refreshFailed)resume();
    }) : null;
    for(const section of sections)observer?.observe(section);
    const sectionsVisible = () => !suspended&&!doc.hidden&&sections.some(el => (!observer||inView.has(el))&&!el.hidden
      && global.getComputedStyle(el).display !== 'none');
    function schedule() {
      global.clearTimeout(timer);
      if(disposed||!hasData||refreshFailed||!sectionsVisible())return;
      timer=global.setTimeout(resume,Math.max(1,lastLoaded+interval-Date.now()));
    }
    function resume(){
      if(!started||disposed||inFlight||!sectionsVisible())return;
      if(!hasData||refreshFailed||Date.now()-lastLoaded>=interval)void refresh(true);
      else schedule();
    }
    function refresh(force) {
      if (disposed) return Promise.resolve();
      if (snapshot && renderedDay !== kstDay(Date.now())) syncDay();
      if (inFlight) return inFlight;
      if (!force && hasData && Date.now() - lastLoaded < interval) return Promise.resolve();
      started=true;
      retry.disabled=true;
      global.clearTimeout(timer);
      inFlight = (async () => {
        const controller = new AbortController();
        const timeout = global.setTimeout(() => controller.abort(), 20000);
        try {
          const response = await options.client.rpc('get_public_power_monitor_home', { p_slug: settings.slug }).abortSignal(controller.signal);
          if (disposed) return;
          if (response.error) throw new Error('PUBLIC_MONITOR_READ_FAILED');
          const data = response.data;
          const href=publicUrl(data?.public_url);
          if (!data || data.slug !== settings.slug || data.coop_id !== context.coop_id || !href||!Array.isArray(data.plants)
            || data.plants.some(p => !p || typeof p !== 'object')) {
            // A successful empty response can mean publication was withdrawn.
            // Do not keep a formerly public snapshot after that response.
            hasData = false;
            snapshot = null;
            global.clearTimeout(dayTimer);
            lastLoaded = 0;
            link.hidden = true; link.removeAttribute('href');
            throw new Error('PUBLIC_MONITOR_RESPONSE_INVALID');
          }
          link.href=href;link.hidden=false;
          interval = Math.max(180, Math.min(3600, Number(data.refresh_seconds) || 180)) * 1000;
          render(data);
          refreshFailed = false;
          lastLoaded = Date.now();
        } catch (_) {
          if (disposed) return;
          refreshFailed = true;
          options.onGenerationMonthsIssue?.(hasData);
          statusMessage.textContent = hasData ? '갱신이 지연되어 마지막으로 확인한 자료를 보여드립니다.'
            : '발전 현황을 불러오지 못했습니다.';
          if (!hasData) {
            writeStats([null, null, null, null]);
            if (stamp) stamp.textContent = '발전 현황 확인 중';
            container.replaceChildren(element('div', 'col-12 text-center py-4', '발전소 현황을 불러오지 못했습니다.'));
          }
        } finally {
          global.clearTimeout(timeout);
        }
      })().finally(() => {
        inFlight = null;
        retry.hidden=!refreshFailed;retry.disabled=false;
        schedule();
      });
      return inFlight;
    }
    const onVisible = () => {
      if (doc.hidden) { global.clearTimeout(dayTimer);global.clearTimeout(timer);return; }
      syncDay();
      resume();
    };
    const onPageHide = () => { suspended=true;global.clearTimeout(timer);global.clearTimeout(dayTimer); };
    const onPageShow = event => { suspended=false;if(event.persisted)onVisible(); };
    const onOnline = () => { if(refreshFailed)resume(); };
    global.addEventListener('online',onOnline);
    doc.addEventListener('visibilitychange', onVisible);
    global.addEventListener('pagehide', onPageHide);
    global.addEventListener('pageshow', onPageShow);
    function destroy() {
      disposed = true;
      observer?.disconnect();
      inView.clear();
      global.removeEventListener('online',onOnline);
      snapshot = null;
      global.clearTimeout(dayTimer);
      global.clearTimeout(timer);
      doc.removeEventListener('visibilitychange', onVisible);
      global.removeEventListener('pagehide', onPageHide);
      global.removeEventListener('pageshow', onPageShow);
    }
    return Object.freeze({ refresh, destroy });
  }

  global.CoopPublicPowerMonitor = Object.freeze({ create });
})(window);
