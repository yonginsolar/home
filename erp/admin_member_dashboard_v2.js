/* Dashboard-only code; shared Auth, tenant state and RPC paths remain in core. */
(function (root) {
    'use strict';
function getDashboardChartDatasetTotal(chart, datasetIndex = 0) {
    const values = chart?.data?.datasets?.[datasetIndex]?.data;
    if (!Array.isArray(values)) return 0;
    return values.reduce(function (total, value) {
        const count = Number(value || 0);
        return total + (Number.isFinite(count) && count > 0 ? count : 0);
    }, 0);
}

function formatDashboardChartCountPercentage(label, count, total) {
    const safeLabel = String(label || '').trim() || '기타';
    const safeCount = Number.isFinite(Number(count)) ? Number(count) : 0;
    const percentage = total > 0 ? (safeCount / total) * 100 : 0;
    return `${safeLabel} ${safeCount.toLocaleString()}명 (${percentage.toFixed(1)}%)`;
}

function buildDashboardDoughnutLegendLabels(chart) {
    const defaultGenerator = Chart.overrides?.[chart.config.type]?.plugins?.legend?.labels?.generateLabels
        || Chart.defaults?.plugins?.legend?.labels?.generateLabels;
    const labels = typeof defaultGenerator === 'function' ? defaultGenerator(chart) : [];
    const total = getDashboardChartDatasetTotal(chart);
    return labels.map(function (item) {
        const count = Number(chart?.data?.datasets?.[item.datasetIndex || 0]?.data?.[item.index] || 0);
        return {
            ...item,
            text: formatDashboardChartCountPercentage(item.text, count, total)
        };
    });
}

function buildDashboardDoughnutTooltipLabel(context) {
    const total = getDashboardChartDatasetTotal(context.chart, context.datasetIndex || 0);
    return formatDashboardChartCountPercentage(context.label, context.raw, total);
}

function buildDashboardAgeChartData(ageStats) {
    const source = (ageStats && typeof ageStats === 'object') ? ageStats : {};
    const totals = {};

    Object.keys(source).forEach(function (label) {
        const count = Number(source[label] || 0);
        if (!Number.isFinite(count) || count <= 0) return;
        const normalizedLabel = label === '0대' || label === '10대' ? '10대' : label;
        totals[normalizedLabel] = (totals[normalizedLabel] || 0) + count;
    });

    const labels = Object.keys(totals).sort(function (a, b) {
        const ageA = Number.parseInt(a, 10);
        const ageB = Number.parseInt(b, 10);
        if (Number.isFinite(ageA) && Number.isFinite(ageB)) return ageA - ageB;
        if (Number.isFinite(ageA)) return -1;
        if (Number.isFinite(ageB)) return 1;
        return a.localeCompare(b, 'ko');
    });

    return {
        labels,
        data: labels.map(function (label) { return totals[label]; })
    };
}

function formatDashboardAgePercentage(count, total) {
    const safeCount = Number.isFinite(Number(count)) ? Number(count) : 0;
    const percentage = total > 0 ? (safeCount / total) * 100 : 0;
    return `${safeCount.toLocaleString()}명 (${percentage.toFixed(1)}%)`;
}

function buildDashboardAgeTooltipLabel(context) {
    return MemberDemographics.ageTooltip(context);
}

const DASHBOARD_AGE_VALUE_LABEL_PLUGIN = Object.freeze({
    id: 'dashboardAgeValueLabels',
    afterDatasetsDraw: function (chart) {
        const dataset = chart?.data?.datasets?.[0];
        const meta = chart?.getDatasetMeta?.(0);
        if (!dataset || !Array.isArray(dataset.data) || !meta || !Array.isArray(meta.data)) return;

        const total = getDashboardChartDatasetTotal(chart);
        const ctx = chart.ctx;
        if (!ctx || !chart.chartArea) return;

        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        meta.data.forEach(function (bar, index) {
            const count = Number(dataset.data[index] || 0);
            if (!Number.isFinite(count) || count <= 0) return;

            const percentage = total > 0 ? (count / total) * 100 : 0;
            const x = Number(bar.x);
            const y = Math.max(chart.chartArea.top + 11, Number(bar.y) - 19);
            if (!Number.isFinite(x) || !Number.isFinite(y)) return;

            ctx.fillStyle = '#495057';
            ctx.font = '700 12px Pretendard, sans-serif';
            ctx.fillText(`${count.toLocaleString()}명`, x, y);
            ctx.fillStyle = '#6c757d';
            ctx.font = '600 11px Pretendard, sans-serif';
            ctx.fillText(`(${percentage.toFixed(1)}%)`, x, y + 14);
        });

        ctx.restore();
    }
});

async function loadDashboard(context = {}) {
    const isCurrent = typeof context.isCurrent === 'function' ? context.isCurrent : () => false;
    const snapshot=context.snapshot;
    if (!isCurrent()) return;
    if (!snapshot || snapshot.coop_id!==g_adminMemberRuntime?.coop_id || !snapshot.counts
        || !snapshot.demographics || !snapshot.information) throw Error('MEMBER_DASHBOARD_SNAPSHOT_INVALID');
    const number = value => {
        if (value==null || !Number.isFinite(Number(value))) throw Error('DASHBOARD_NUMBER_INVALID');
        return Number(value);
    };
    const {counts,capital}=snapshot;
    setText('dashboard-total-count',number(counts.active).toLocaleString('ko-KR')+'명');
    setText('dashboard-pending-count',number(counts.pending).toLocaleString('ko-KR')+'명');
    setText('dashboard-new-signups',number(counts.new_signups).toLocaleString('ko-KR')+'명');
    document.getElementById('dashboard-pending-count')?.classList.toggle('text-danger',Number(counts.pending)>0);
    setText('dash-capital',capital ? number(capital.capital).toLocaleString('ko-KR')+'원' : '—');
    if(context.isPendingCountCurrent?.() && snapshot.pending_applications!=null)
        updateAppBadges(number(snapshot.pending_applications));
    if(context.isReturnCurrent?.() && snapshot.return_summary) updateMemberReturnSummary(snapshot.return_summary);
    await context.ensurePresentation();
    if(!isCurrent())return;
    renderMemberInformationSummary(snapshot.information);
    const reasons=snapshot.exit_reasons;
    if(Array.isArray(reasons))renderChart('exit','chart-exit','bar',{
        labels:reasons.map(item=>item.reason||'기타'),
        datasets:[{label:'건수',data:reasons.map(item=>item.count),backgroundColor:'#dc3545'}],indexAxis:'y'
    });
    if (capital && Array.isArray(capital.monthly_capital))renderChart('capital','chart-capital','line',{
        labels:capital.monthly_capital.map(row=>row.month),
        datasets:[{label:'월별 출자금 유입',data:capital.monthly_capital.map(row=>row.total),
            borderColor:'#198754',backgroundColor:'rgba(25, 135, 84, 0.1)',fill:true,tension:0.3}]
    },`📉 총 감자액(반환): ${number(capital.capital_reduction).toLocaleString('ko-KR')}원`);
    await loadMemberDemographicCharts(snapshot.demographics);
    if(!isCurrent())return;
    setAdminListStatus('admin-dashboard-read-status','ready','');
    const retry=document.getElementById('admin-dashboard-read-retry');
    if(retry)retry.hidden=true;
    void logAdminAction('view_dashboard');
}

function loadMemberDemographicCharts(snapshot) {
    return MemberDemographics.load({
        client: _supabase, cacheKey: String(g_adminMemberRuntime?.coop_id || ''), snapshot,
        refreshSnapshot:() => refreshMemberDashboardAfterSave(),
        enabled: true, regionsEnabled: !isAdminMemberSiteProfile(), renderChart,
        statisticsContext: () => ({auth:adminCertificateAuthId,coop:String(g_adminMemberRuntime?.coop_id||''),
            allowed:canAccessAdminMemberTab('members')&&canAccessAdminMemberTab('dashboard')&&isAdminMemberRuntimeModuleEnabled('member_admin')&&g_adminMemberRuntime?.is_active!==false&&!document.getElementById('main-system')?.classList.contains('hidden'),
            active:!window.frameElement?.hidden&&document.getElementById('tab-dashboard')?.classList.contains('active')}),
        otherListContext: () => ({auth:adminCertificateAuthId,coop:String(g_adminMemberRuntime?.coop_id||''),
            allowed:!isAdminMemberSiteProfile()&&canAccessAdminMemberTab('members')&&canAccessAdminMemberTab('dashboard')&&g_adminMemberRuntime?.is_active!==false,
            active:!window.frameElement?.hidden&&document.getElementById('tab-dashboard')?.classList.contains('active')}),
        openOtherMember: (id,current) => openMemberDetail(id,current),
        clearCharts() { for (const key of ['location','locationGyeonggi','age']) { g_charts[key]?.destroy(); delete g_charts[key]; } }
    });
}

function renderChart(key, canvasId, type, data, titleText = null) {
    const ctx = document.getElementById(canvasId);
    if (!ctx) return;

    // 기존 차트가 있으면 삭제 (캔버스 재사용 문제 방지)
    if (g_charts[key]) {
        g_charts[key].destroy();
    }

    const options = {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: {
                display: type !== 'bar' || data.indexAxis === 'y', // 막대그래프는 범례 숨김 (깔끔하게)
                position: 'bottom',
                labels: type === 'doughnut'
                    ? { generateLabels: buildDashboardDoughnutLegendLabels }
                    : {}
            },
            tooltip: {
                callbacks: type === 'doughnut'
                    ? { label: buildDashboardDoughnutTooltipLabel }
                    : key === 'age'
                    ? { label: buildDashboardAgeTooltipLabel }
                    : {}
            }
        }
    };

    if (key === 'age') {
        options.layout = { padding: { top: 32 } };
        options.scales = {
            y: {
                beginAtZero: true,
                grace: '18%',
                ticks: { precision: 0 }
            }
        };
    }
    if (type === 'doughnut' && (key === 'location' || key === 'locationGyeonggi')) {
        options.onClick = function (event, elements, chart) {
            if (elements.length) MemberDemographics.openRegion(key === 'location' ? 'yongin' : 'gyeonggi', chart.data.labels[elements[0].index]);
        };
        options.onHover = function (event, elements, chart) { chart.canvas.style.cursor = elements.length ? 'pointer' : 'default'; };
    }
    if (type === 'doughnut' || key === 'age') {
        options.plugins.tooltip.titleFont = { size: 14 };
        options.plugins.tooltip.bodyFont = { size: 14 };
    }

    // 제목이 있으면 추가 (예: 감자액 표시용)
    if (titleText) {
        options.plugins.title = {
            display: true,
            text: titleText,
            align: 'end',
            color: '#dc3545',
            font: { size: 12 }
        };
    }

    g_charts[key] = new Chart(ctx, {
        type: type,
        data: data,
        options: options,
        plugins: key === 'age' ? [DASHBOARD_AGE_VALUE_LABEL_PLUGIN] : []
    });
}

    root.AdminMemberDashboard = Object.freeze({ load: loadDashboard });
})(window);
