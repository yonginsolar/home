/* Dividend UI ownership/drafts. Existing writers, RLS and payment receipts stay authoritative. */
(() => {
    'use strict';
    const draftIds = ['dividendBatchMeetingDate','dividendBatchPaymentDueDate','dividendBatchAgenda','dividendBatchMinutesDocId','dividendBatchResolutionResult'];
    const createIds = ['dividendBatchFiscalYear','dividendBatchTitle','dividendBatchPeriodStart','dividendBatchPeriodEnd','dividendBatchCapitalStart','dividendBatchCapitalEnd','dividendBatchUsageStart','dividendBatchUsageEnd','dividendBatchCapitalRate','dividendBatchIncomeTaxRate','dividendBatchLocalTaxRate','dividendBatchIsFirst'];
    const drafts = new Map(), attempts = new Map(), reads = new Map(), createBaselines = new Map(), failedSelections = new Map();
    const archiveAttempts = new Map();
    const settingsDrafts = new Map();
    let epoch = 0, displayed = null, confirmation = null, createBusy = false, paymentBusy = false, createRevision = 0;
    let paymentReady = '', exportCache = null;
    let withholdingPreview = null, withholdingOnlyReview = false, withholdingDialog = null;
    let withholdingWrite = null;
    let observedActor = String(adminCertificateAuthId || ''), observedOwner = '';
    const saveRevisions = new Map();
    const el = id => document.getElementById(id);
    const owner = () => adminCertificateAuthId && g_adminMemberRuntime?.coop_id && g_adminMemberRuntime.is_active !== false
        && canUseAdminMemberDividends()
        ? JSON.stringify([adminCertificateAuthId,g_adminMemberRuntime.coop_id,window.CoopRules.policy(g_adminMemberRuntime.coop_name).kind]) : '';
    const pane = mode => el('sub-tab-dividend-' + (mode === 'manage' ? 'batches' : 'exports'));
    const active = mode => !!owner() && !window.frameElement?.hidden && el('tab-funds-manage')?.classList.contains('active') && pane(mode)?.classList.contains('active');
    const selected = mode => String((mode === 'manage' ? g_dividend_batch_state : g_dividend_export_state).selectedBatchId || '');
    const context = (mode, batch = selected(mode)) => { const o=owner(); if(o)observedOwner=o; return {owner:o,epoch,mode,batch}; };
    const current = c => !!c?.owner && c.owner === owner() && c.epoch === epoch && active(c.mode) && (!c.batch || c.batch === selected(c.mode));
    const values = ids => Object.fromEntries(ids.map(id => [id, el(id)?.type === 'checkbox' ? el(id).checked : el(id)?.value || '']));
    const key = (o,b) => JSON.stringify([o,b]);
    const progressTitles = ['회차 생성·계산','총회 승인·확정','배당금 지출결의','회계 연동','은행 지급·결과 반영','원천세·지급명세서'];
    const stageText = {
        DRAFT:'작성 중', CALCULATED:'계산 완료', REVIEW_READY:'검토 대기',
        REVISION_REQUIRED:'수정 필요', GENERAL_MEETING_APPROVED:'총회 승인',
        FINALIZED:'확정', PAYMENT_READY:'지급 준비', PARTIALLY_PAID:'부분 지급', PAID:'지급 완료',
        CANCELED:'취소', CANCELLED:'취소'
    };
    const isFinal = value => ['FINALIZED','PAYMENT_READY','PARTIALLY_PAID','PAID'].includes(value);
    function getDividendProgress(batch, readyRun) {
        const states = progressTitles.map(() => ['wait','대기']);
        const done = (i, label = '완료') => { states[i] = ['done',label]; };
        const check = (i, label = '확인 필요') => { states[i] = ['check',label]; };
        const next = (i, message) => { states[i] = ['current','다음']; return {states,message}; };
        const state = batch?.status;
        if (!batch) return {states,message:'배당 회차를 선택하면 진행 단계를 확인할 수 있습니다.'};
        if (state === 'CANCELED' || state === 'CANCELLED') return {states,message:'취소된 회차입니다.'};
        if (state === 'DRAFT' && batch.capital_annual_rate_percent != null
            && Number(batch.capital_annual_rate_percent) === 0
            && batch.capital_recalculation_required === false
            && batch.total_gross_amount != null && Number(batch.total_gross_amount) === 0) {
            done(0,'출자금 배당 0원');
            return {states,message:'지급 대상이 없습니다. 이용실적 배당이 있으면 별도로 계산해 주세요.'};
        }
        if (state === 'DRAFT') return next(0,batch.capital_recalculation_required===true
            ? '요율이 변경됐습니다. 출자금 배당을 다시 계산해 주세요.'
            : '출자금과 이용실적 배당 내역을 계산해 주세요.');
        if (state === 'REVISION_REQUIRED') return next(0,'수정할 내용을 확인하고 다시 계산해 주세요.');
        if (['CALCULATED','REVIEW_READY'].includes(state)
            && Object.hasOwn(batch,'usage_calculation_basis')
            && batch.usage_calculation_basis == null && batch.capital_distribution_input == null)
            return next(0,'이전 계산 기준으로 산출됐습니다. 배당을 다시 계산해 주세요.');
        if (['CALCULATED','REVIEW_READY','GENERAL_MEETING_APPROVED'].includes(state) || isFinal(state)) done(0);
        if (state === 'CALCULATED' || state === 'REVIEW_READY') return next(1,'산출 내역을 확인한 뒤 총회 승인 결과를 반영해 주세요.');
        if (state === 'GENERAL_MEETING_APPROVED') return next(1,'지급예정일을 확인하고 배당 회차를 확정해 주세요.');
        if (!isFinal(state)) return {states,message:'배당 회차의 상태를 확인해 주세요.'};
        done(1);
        // These are persisted references, not UI actions. A linked voucher may still await approval.
        const approvedLink = batch.payment_approval_id;
        const journalLink = batch.accrual_journal_trans_id;
        const paid = state === 'PAID';
        const paymentHasStarted = Boolean(readyRun?.status === 'EXPORTED' || state === 'PARTIALLY_PAID' || paid);
        if (approvedLink && journalLink) done(2);
        else if (approvedLink) check(2,'결재 연결');
        else if (journalLink || paymentHasStarted) check(2);
        else return next(2,Object.hasOwn(batch,'payment_approval_id')
            ? '전자결재에서 이 회차의 배당금 지출결의를 상신해 주세요.'
            : '이 회차의 배당금 지출결의 연결 상태를 확인해 주세요.');
        if (journalLink) done(3);
        else if (paymentHasStarted) check(3);
        else return next(3,'지출결의 승인 상태를 확인한 뒤 회계 관리에서 연동해 주세요.');
        if (!paid) {
            if (readyRun?.status === 'EXPORTED') return next(4,'은행 이체를 마친 뒤 이번 지급 결과를 반영해 주세요.');
            if (state === 'PARTIALLY_PAID') return next(4,'실패·보류된 조합원을 확인한 뒤 재지급을 진행해 주세요.');
            return next(4,'지급파일을 확인한 뒤 은행 이체와 결과 반영을 진행해 주세요.');
        }
        done(4);
        // A tax ledger or downloaded file is not proof that a filing was submitted.
        return next(5,'원천세와 지급명세서 자료를 확인해 주세요.');
    }
    function renderProgress(mode,batch) {
        const panel = el(mode === 'manage' ? 'dividendManageProgress' : 'dividendExportProgress');
        if (!panel) return;
        const {states,message} = getDividendProgress(batch,
            mode === 'export' && paymentReady === selected('export') ? getDividendSelectedPaymentRun() : null);
        const list = panel.querySelector('ol');
        if (!list.childElementCount) {
            for (let i=0; i<progressTitles.length; i++) {
                const li=document.createElement('li'); li.className='dividend-progress-step';
                for (const [name,text] of [['step-number',String(i+1)],['step-name',progressTitles[i]],['step-status','']]) {
                    const span=document.createElement('span');span.className=name;span.textContent=text;li.append(span);
                }
                list.append(li);
            }
        }
        for (let i=0; i<states.length; i++) {
            const li=list.children[i], [state,label]=states[i];
            li.dataset.state=state;
            if (state==='current') li.setAttribute('aria-current','step');
            else li.removeAttribute('aria-current');
            if (li.lastElementChild.textContent!==label) li.lastElementChild.textContent=label;
        }
        const target=panel.querySelector('[role=status]');
        if (target.textContent!==message) target.textContent=message;
        const pill=el(mode==='manage'?'dividendBatchSelectedStatus':'dividendExportSelectedStatus');
        if (pill) pill.textContent=batch ? stageText[batch.status] || '상태 확인 필요' : '—';
    }
    const searchControls = {
        manage:['dividendCalculationSearch','dividendBatchItemPreviewBody','dividendCalculationSearchCount',0,7],
        export:['dividendPaymentFailureSearch','dividendPaymentRunItemBody','dividendPaymentFailureSearchCount',1,5]
    };
    const foldSearch = value => String(value||'').normalize('NFKC').toLocaleLowerCase('ko-KR').replace(/[\s\-‐‑‒–—―−]+/gu,'');
    function applyRowSearch(mode) {
        const [inputId,bodyId,countId,memberCell,colspan]=searchControls[mode];
        const input=el(inputId), body=el(bodyId);
        if (!input || !body) return;
        const identity=key(owner(),mode==='manage'?selected(mode):[selected(mode),g_dividend_export_state.selectedPaymentRunId||'']);
        if (input.dataset.dividendSearchIdentity!==identity) {
            input.dataset.dividendSearchIdentity=identity;input.value='';
        }
        const query=foldSearch(input.value);
        const rows=Array.from(body.rows).filter(row => row.cells.length===colspan);
        let matches=0;
        input.disabled=rows.length===0;
        for (const row of rows) {
            const cell=row.cells[memberCell];
            const name=cell.querySelector('.fw-bold')?.textContent || '';
            const number=cell.querySelector('small,.x-small')?.textContent || '';
            row.dataset.dividendSearchRow='';
            row.hidden=Boolean(query && !foldSearch(name).includes(query) && !foldSearch(number).includes(query));
            if (!row.hidden) matches++;
        }
        let empty=body.querySelector('[data-dividend-search-empty]');
        if (rows.length && matches===0) {
            if (!empty) {
                empty=document.createElement('tr');empty.dataset.dividendSearchEmpty='';
                const cell=document.createElement('td');cell.colSpan=colspan;
                cell.className='text-center text-muted py-4';cell.textContent='검색 조건에 맞는 조합원이 없습니다.';
                empty.append(cell);body.append(empty);
            }
        } else empty?.remove();
        const fmt=n=>n.toLocaleString('ko-KR');
        status(countId, rows.length&&query ? `${fmt(matches)}명 검색됨 · 전체 ${fmt(rows.length)}명` : '');
    }
    function renderFailureSummary() {
        const node=el('dividendPaymentFailureSummary'), body=el('dividendPaymentRunItemBody');
        if (!node || !body) return;
        const checkboxes=Array.from(body.querySelectorAll('.dividend-payment-failed-check:not(:disabled)'));
        if (paymentReady!==selected('export') || !selected('export') || !checkboxes.length) {
            node.hidden=true;node.classList.remove('d-block');node.textContent='';return;
        }
        const all=new Map((g_dividend_export_state.paymentRunItems||[]).map(row=>[String(row.run_item_id),row.transfer_amount]));
        const ids=checkboxes.filter(input=>input.checked).map(input=>input.value);
        let total=0, valid=true;
        for (const id of ids) {
            const amount=all.get(id);
            if (amount==null||!Number.isFinite(Number(amount))) {valid=false;break;}
            total+=Number(amount);
        }
        node.classList.add('d-block');node.hidden=false;
        node.textContent=`실패 표시 ${ids.length.toLocaleString('ko-KR')}명 · ${valid ? formatDividendExportMoney(total) : '금액 확인 필요'}`;
    }
    for (const mode of Object.keys(searchControls)) {
        el(searchControls[mode][0])?.addEventListener('input', () => applyRowSearch(mode));
    }
    el('dividendPaymentRunItemBody')?.addEventListener('change', event => {
        if (event.target.matches('.dividend-payment-failed-check')) renderFailureSummary();
    });
    function renderWithdrawalBadges(rows,onlyReview) {
        if (!Array.isArray(rows) || !rows.some(row=>row.withdrawn_capital_unreturned===true)) return;
        const body=el('dividendBatchItemPreviewBody');
        if (!body) return;
        const writable=DIVIDEND_WITHHOLDING_EDIT_STATES.has(getDividendManageSelectedBatch()?.status);
        const displayed=onlyReview ? rows.filter(row=>row.withholding_review_required || (writable&&!row.tax_classification)) : rows;
        const records=Array.from(body.rows).filter(row=>row.cells.length===7);
        if (records.length!==displayed.length) return;
        for (let i=0;i<displayed.length;i++) {
            const member=displayed[i], cell=records[i].cells[0];
            const name=cell.querySelector('.fw-bold')?.textContent;
            const no=cell.querySelector('small')?.textContent;
            if (member.withdrawn_capital_unreturned!==true
                || name!==String(member.member_name_snapshot||'-') || no!==String(member.member_no_snapshot||'-')) continue;
            const badge=document.createElement('span');
            badge.className='badge text-bg-warning text-wrap mt-1';badge.style.fontSize='15px';
            badge.textContent='탈퇴·미반환';
            cell.append(badge);
        }
    }
    const originalRenderPreview=renderDividendBatchItemPreview;
    renderDividendBatchItemPreview=function(rows,batchId,onlyReview=false,...args) {
        const result=originalRenderPreview.call(this,rows,batchId,onlyReview,...args);
        if (batchId) renderWithdrawalBadges(rows,onlyReview);
        const batch=getDividendManageSelectedBatch(), meta=el('dividendBatchItemPreviewMeta');
        if (meta&&rows?.length&&String(batch?.id||'')===String(batchId)&&batch.capital_recalculation_required===true)
            meta.textContent='이전 산출 · 출자금 배당 다시 계산 필요 · '+meta.textContent;
        applyRowSearch('manage');
        return result;
    };
    const originalRenderExportBatch=renderDividendExportSelectedBatch;
    renderDividendExportSelectedBatch=function(batch,...args) {
        const result=originalRenderExportBatch.call(this,batch,...args);
        renderProgress('export',batch);
        return result;
    };
    const originalRenderPaymentState=renderDividendPaymentRunState;
    renderDividendPaymentRunState=function(...args) {
        const result=originalRenderPaymentState.apply(this,args);
        applyRowSearch('export');renderFailureSummary();
        if (active('export')) renderProgress('export',getDividendExportSelectedBatch());
        return result;
    };
    renderProgress('manage',null);renderProgress('export',null);
    const ownerArchiveAttempt = o => [...archiveAttempts.values()].find(a=>a.owner===o);
    function remember() {
        if (!displayed || displayed.owner !== owner()) return;
        const d = drafts.get(key(displayed.owner,displayed.batch));
        if (d) {
            d.value = values(draftIds);
            status('dividendDraftStatus',JSON.stringify(d.value) !== JSON.stringify(d.baseline) ? '저장하지 않은 입력을 이어서 작성 중입니다.' : '');
        }
    }
    function invalidate(eraseItems = false) {
        remember(); rememberFailed(); ++epoch;
        if (confirmation) window.CoopDialog?.cancelAll?.(window);
        confirmation = null; paymentReady = ''; exportCache = null;
        reads.forEach(r => r.cancel()); reads.clear();
        renderFailureSummary();
        status('dividendExportReportingSummary','');
        status('dividendTaxDateReviewStatus','');
        for (const id of ['dividendTaxDateReviewStatus','dividendTaxReviewButton']) if (el(id)) el(id).hidden=true;
        clearDividendPaymentPreflight();
        withholdingPreview = null; withholdingOnlyReview = false;
        if (el('dividendWithholdingReview')) el('dividendWithholdingReview').hidden = true;
        if (withholdingDialog?.open) withholdingDialog.close();
        if (eraseItems === true) {
            renderProgress('manage',null);renderProgress('export',null);
            const body = el('dividendBatchItemPreviewBody');
            if (body) delete body.dataset.dividendBatch;
            renderDividendBatchItemPreview([], '');
            status('dividendWithholdingSummary','');
            status('dividendWithholdingMessage','');
        }
        status('dividendArchiveStatus','');
        for (const id of ['dividendPaymentConfirmButton','dividendPaymentCancelButton']) if (el(id)) el(id).disabled = true;
    }
    function rememberFailed() {
        const run = String(g_dividend_export_state.selectedPaymentRunId || '');
        if (!run || paymentReady !== selected('export')) return;
        failedSelections.set(key(owner(),run),Array.from(document.querySelectorAll('.dividend-payment-failed-check:checked')).map(n => n.value));
    }
    const cancelPanelReads = () => {
        cancelDividendSetupReads();
        cancelWithdrawalDeemedDividendRead();
    };
    // A same-turn leave/return still invalidates pending work, without removing input nodes.
    const originalSwitch = switchTab;
    switchTab = function(name, ...args) {
        if (canAccessAdminMemberTab(name) && (name !== 'funds-manage' || !el('tab-funds-manage')?.classList.contains('active'))) {
            if (!el('tab-' + name)?.classList.contains('active')) cancelPanelReads();
            invalidate();
        }
        return originalSwitch.call(this,name,...args);
    };
    document.addEventListener('show.bs.tab', event => {
        if (event.target?.closest('#tab-funds-manage')) {
            cancelPanelReads();
            invalidate();
        }
    });
    window.addEventListener('pagehide', () => {cancelPanelReads();invalidate();});
    window.addEventListener('beforeunload',event => {
        remember(); const o = owner(), baseline = createBaselines.get(o);
        const dirty = [...drafts.values()].some(d => d.owner === o && JSON.stringify(d.value) !== JSON.stringify(d.baseline));
        if (dirty || hasSettingsDraft(o) || withholdingWrite?.owner === o || createBusy || attempts.get(o)?.pending || (baseline && JSON.stringify(baseline) !== JSON.stringify(values(createIds)))) {
            event.preventDefault(); event.returnValue = '';
        }
    });
    _supabase.auth?.onAuthStateChange?.((event,session) => {
        if(event==='SIGNED_OUT'){observedActor='';observedOwner='';cancelPanelReads();invalidate(true);return;}
        if(event==='SIGNED_IN'){
            const actor=String(session?.user?.id||'');
            const same=!!actor&&actor===observedActor&&actor===String(adminCertificateAuthId||'')&&!!owner()&&owner()===observedOwner;
            observedActor=actor;
            if(!same){observedOwner='';cancelPanelReads();invalidate(true);}
        }
    });
    if (window.frameElement) new MutationObserver(records => {
        if (window.frameElement.hidden || records.some(r => r.oldValue === null)) {cancelPanelReads();invalidate();}
    }).observe(window.frameElement,{attributes:true,attributeFilter:['hidden'],attributeOldValue:true});
    document.addEventListener('input', event => { if (draftIds.includes(event.target.id)) remember(); });
    document.addEventListener('change', event => { if (draftIds.includes(event.target.id)) remember(); });
    function status(id, message) { if (el(id)) el(id).textContent = message; }
    function clearDividendPaymentPreflight() {
        const panel=el('dividendPaymentPreflight');
        if (panel) { panel.hidden=true; panel.textContent=''; }
    }
    function retry(id, message, action) {
        const node = el(id); if (!node) return;
        node.textContent = message + ' ';
        const button = document.createElement('button'); button.type = 'button';
        button.className = 'btn btn-sm btn-outline-primary'; button.textContent = '다시 확인';
        button.onclick = action; node.append(button);
    }
    const settingsInputs={
        title:'dividendEditTitle', period_start:'dividendEditPeriodStart', period_end:'dividendEditPeriodEnd', rate:'dividendEditRate'
    };
    const settingsRowColumns='id,status,updated_at,title,period_start,period_end,capital_annual_rate_percent,capital_recalculation_required';
    const canEditSettings = batch => !!batch?.updated_at && ['DRAFT','CALCULATED'].includes(batch.status);
    const settingsSnapshot=batch=>({title:String(batch?.title||''),period_start:String(batch?.period_start||''),period_end:String(batch?.period_end||''),rate:batch?.capital_annual_rate_percent==null?'':String(Number(batch.capital_annual_rate_percent))});
    const settingsContext= batch => key(owner(),String(batch?.id||''));
    const settingsDirty=state=>JSON.stringify(state.baseline)!==JSON.stringify(state.value);
    function hasSettingsDraft(o) {
        return !!o&&[...settingsDrafts.values()].some(s=>s.owner===o&&(s.pending||s.saving||settingsDirty(s)));
    }
    function captureSettings() {
        const result={};
        for (const [name,id] of Object.entries(settingsInputs)) result[name]=el(id).value;
        result.title=result.title.trim();
        return result;
    }
    function adoptSettingsRow(row,state) {
        const index=g_dividend_batch_state.batches.findIndex(batch=>String(batch.id)===String(row.id||row.batch_id));
        if (index>=0) g_dividend_batch_state.batches[index]={...g_dividend_batch_state.batches[index],...row};
        state.expected=row.updated_at;state.baseline=settingsSnapshot(row);state.value=state.baseline;
        state.pending=null;state.conflict=null;
        state.needsCalculation=row.capital_recalculation_required===true||row.recalculation_required===true;
    }
    function renderSettingsEdit(batch) {
        const editor=el('dividendBatchSettingsEditor');
        if (!editor) return;
        const scope=owner();
        editor.hidden=!scope||!canEditSettings(batch);
        if(editor.hidden) {editor.open=false;editor.dataset.batch='';return;}
        const id=String(batch.id), entry=settingsContext(batch);
        if (editor.dataset.batch!==entry) {editor.dataset.batch=entry;editor.open=false;}
        const saved=settingsSnapshot(batch);
        let state=settingsDrafts.get(entry);
        if(!state) {
            state={owner:scope,batch:id,expected:batch.updated_at,baseline:saved,value:saved,message:'',needsCalculation:batch.capital_recalculation_required===true};
            settingsDrafts.set(entry,state);
        } else if(!state.saving&&!state.pending) {
            if (state.expected!==batch.updated_at && settingsDirty(state)) {
                state.conflict=batch;
                state.message='다른 곳에서 회차 설정이 바뀌었습니다. 입력을 유지했으니 저장된 값을 확인해 주세요.';
            } else if(!settingsDirty(state)&&!state.conflict) {
                const wasStale=state.needsCalculation;
                state.expected=batch.updated_at;state.baseline=saved;state.value=saved;
                state.needsCalculation=batch.capital_recalculation_required===true;
                if (wasStale&&!state.needsCalculation) state.message='';
            }
        }
        const blocked=!!(state.pending||state.conflict||state.saving);
        for(const [name,inputId] of Object.entries(settingsInputs)) {
            const input=el(inputId);
            if(input.value!==state.value[name]) input.value=state.value[name];
            input.disabled=blocked;
        }
        el('dividendEditSave').disabled=blocked||!settingsDirty(state);
        const check=el('dividendEditCheck');
        check.hidden=!state.pending||state.saving;
        check.disabled=!!state.checking;
        check.textContent=state.pending?.retryReady?'같은 요청 다시 저장':'저장 결과 확인';
        el('dividendEditReload').hidden=!state.conflict;
        const recalc=el('dividendEditRecalculate');
        recalc.hidden=!state.needsCalculation;
        recalc.disabled=blocked||settingsDirty(state)||!!state.recalculating;
        status('dividendEditStatus',state.message||
            (state.needsCalculation?'이전 산출 내역이 남아 있습니다. 확정하기 전에 출자금 배당을 다시 계산해 주세요.':''));
        if(!blocked&&!settingsDirty(state))window.ErpWorkspaceResume?.checkpoint?.(editor);
    }
    function applySettingsAck(c,state,row) {
        if (!current(c)) return;
        const needsCalculation=row.capital_recalculation_required===true||row.recalculation_required===true;
        const echoed={...row,id:c.batch,capital_recalculation_required:needsCalculation};
        adoptSettingsRow(echoed,state);
        state.message=needsCalculation?'설정을 저장했습니다. 확정 전에 출자금 배당을 다시 계산해 주세요.':'저장된 회차 설정을 확인했습니다.';
        renderDividendManageBatches();
        renderDividendBatchSelectedPanel(getDividendManageSelectedBatch());
    }
    function settingsMatch(row,requested) {
        const now=settingsSnapshot(row);
        return now.title===requested.title&&now.period_start===requested.period_start
            &&now.period_end===requested.period_end&&now.rate===requested.rate;
    }
    function validSettings(value) {
        const date=raw=>/^\d{4}-\d{2}-\d{2}$/.test(raw)&&Number.isFinite(Date.parse(raw));
        const rate=value.rate===''?null:Number(value.rate);
        return value.title.length>=1&&value.title.length<=80&&date(value.period_start)&&date(value.period_end)
            &&value.period_start<=value.period_end&&(rate===null||Number.isFinite(rate)&&rate>=0&&rate<=10);
    }
    async function verifyDraftSettings() {
        const batch=getDividendManageSelectedBatch(), c=context('manage'), state=settingsDrafts.get(settingsContext(batch));
        if(!current(c)||!state?.pending||state.saving||state.checking) return;
        const attempt=state.pending;attempt.retryReady=false;state.checking=true;renderSettingsEdit(batch);
        await read('draft-settings-result',c,attempt.expected,() =>
            scopeAdminTenant(_supabase.from('coop_dividend_batches').select(settingsRowColumns)).eq('id',c.batch).maybeSingle(),
        result=>{
            if (result.error||!result.data||state.pending!==attempt) {
                state.message='저장 결과를 확인하지 못했습니다. 입력을 유지한 채 다시 확인해 주세요.';
                return;
            }
            const row=result.data;
            if(row.updated_at!==attempt.expected||attempt.response?.error?.code==='PT409'){
                if(settingsMatch(row,attempt.wanted)) applySettingsAck(c,state,row);
                else {
                    state.pending=null;state.conflict=row;
                    state.message='서버에 현재 입력과 다른 값이 있습니다. 입력을 유지했습니다. 저장된 값으로 다시 불러올 수 있습니다.';
                }
            }else if (['22023','42501'].includes(attempt.response?.error?.code)){
                state.pending=null;
                state.message='저장되지 않은 것을 확인했습니다. 입력값과 권한을 확인해 주세요.';
            }else {
                attempt.retryReady=true;
                state.message='저장되지 않은 기존 버전을 확인했습니다. 같은 요청으로 다시 저장할 수 있습니다.';
            }
        },()=>{state.message='저장 결과 조회가 늦어지고 있습니다. 입력을 유지한 채 다시 확인해 주세요.';});
        state.checking=false;
        if(current(c))renderSettingsEdit(getDividendManageSelectedBatch());
    }
    async function saveDraftSettings() {
        const batch=getDividendManageSelectedBatch(), c=context('manage'), state=settingsDrafts.get(settingsContext(batch));
        if(!current(c)||!state||!canEditSettings(batch)||state.pending||state.saving||state.conflict) return;
        const value=captureSettings();state.value=value;
        if(!validSettings(value)) {state.message='회차명, 결산 기간과 0~10% 요율을 확인해 주세요.';renderSettingsEdit(batch);return;}
        const rate=value.rate===''?null:Number(value.rate);
        const wanted={...value,rate:rate===null?state.baseline.rate:String(rate)};
        if(JSON.stringify(wanted)===JSON.stringify(state.baseline)){
            state.value=state.baseline;state.message='바뀐 설정이 없습니다.';renderSettingsEdit(batch);return;
        }
        const changesRate=wanted.rate!==state.baseline.rate;
        const form=JSON.stringify(value);
        if (!await confirmOnce(changesRate
            ? '회차 설정을 저장할까요? 요율이 바뀌어 확정 전에 출자금 배당을 다시 계산해야 합니다.'
            : '회차명과 결산 기간 변경을 저장할까요?',c,()=>JSON.stringify(captureSettings())===form&&!state.saving&&!state.pending&&!state.conflict)) return;
        const attempt={expected:state.expected,wanted,rate,response:null,retryReady:false};
        await sendDraftSettings(c,state,attempt);
    }
    async function sendDraftSettings(c,state,attempt) {
        if (!current(c)||state.saving||(state.pending&&state.pending!==attempt)) return;
        attempt.retryReady=false;
        state.saving=true;state.pending=attempt;
        state.message='회차 설정을 저장하고 있습니다.';renderSettingsEdit(getDividendManageSelectedBatch());
        let timeout;
        try{
            const generation=(attempt.generation||0)+1;
            attempt.generation=generation;attempt.response=null;
            const write=Promise.resolve(_supabase.rpc('update_dividend_draft_settings',{
                p_batch_id:c.batch,p_expected_updated_at:attempt.expected,
                p_title:attempt.wanted.title,p_period_start:attempt.wanted.period_start,p_period_end:attempt.wanted.period_end,p_capital_annual_rate_percent:attempt.rate
            })).then(reply=>{if(attempt.generation===generation)attempt.response=reply;return reply;},()=>null);
            const reply=await Promise.race([write,new Promise(resolve=>{timeout=setTimeout(()=>resolve(null),10000);})]);
            if(reply&&!reply.error&&reply.data?.batch_id===c.batch&&reply.data?.updated_at&&settingsMatch(reply.data,attempt.wanted)){
                if(current(c))applySettingsAck(c,state,reply.data);
                else {
                    // A later view will read scoped server state. Keep the acknowledged response as evidence.
                    state.message='저장 결과가 도착했습니다. 현재 회차에서 결과를 확인해 주세요.';
                }
            } else if(['42501','22023'].includes(reply?.error?.code)){
                state.pending=null;
                state.message='회차 설정을 저장할 수 없습니다. 권한과 입력값을 확인해 주세요.';
            } else {
                state.message=reply?.error?.code==='PT409'
                    ? '회차가 바뀌었습니다. 다시 저장하지 않고 저장된 값을 확인해 주세요.'
                    : '저장 응답을 확인하지 못했습니다. 다시 저장하지 않고 결과를 확인해 주세요.';
            }
        }catch(_){state.message='저장 응답을 확인하지 못했습니다. 다시 저장하지 않고 결과를 확인해 주세요.';}
        finally{clearTimeout(timeout);state.saving=false;if(current(c))renderSettingsEdit(getDividendManageSelectedBatch());}
    }
    el('dividendBatchSettingsForm')?.addEventListener('input', event=>{
        if(!Object.values(settingsInputs).includes(event.target.id))return;
        const batch=getDividendManageSelectedBatch(),state=settingsDrafts.get(settingsContext(batch));
        if(!active('manage')||!state||state.saving||state.pending||state.conflict)return;
        state.value=captureSettings();state.message='';
        el('dividendEditSave').disabled=!settingsDirty(state);
        el('dividendEditRecalculate').disabled=settingsDirty(state)||!!state.recalculating;
    });
    el('dividendBatchSettingsForm')?.addEventListener('submit', event=>{event.preventDefault();void saveDraftSettings();});
    el('dividendEditCheck')?.addEventListener('click',async()=>{
        const batch=getDividendManageSelectedBatch(),c=context('manage'),state=settingsDrafts.get(settingsContext(batch));
        const attempt=state?.pending;
        if (!current(c)||!attempt||state.checking||state.saving) return;
        if (!attempt.retryReady) { await verifyDraftSettings();return; }
        if (await confirmOnce('같은 버전과 입력으로 다시 저장할까요? 앞선 저장이 뒤늦게 완료됐다면 중복 반영하지 않습니다.',c,
            ()=>state.pending===attempt&&attempt.retryReady&&!state.checking&&!state.saving)) await sendDraftSettings(c,state,attempt);
    });
    el('dividendEditReload')?.addEventListener('click',async()=>{
        const batch=getDividendManageSelectedBatch(),c=context('manage'),state=settingsDrafts.get(settingsContext(batch));
        const row=state?.conflict;
        if(!current(c)||!row||!await confirmOnce('현재 입력을 버리고 서버에서 확인한 회차 설정으로 바꿀까요?',c,()=>state.conflict===row))return;
        adoptSettingsRow(row,state);state.message='서버에서 확인한 회차 설정을 불러왔습니다.';
        renderDividendManageBatches();renderDividendBatchSelectedPanel(getDividendManageSelectedBatch());
    });
    el('dividendEditRecalculate')?.addEventListener('click',async()=>{
        const batch=getDividendManageSelectedBatch(), c=context('manage'), state=settingsDrafts.get(settingsContext(batch));
        if(!current(c)||!canEditSettings(batch)||!state?.needsCalculation||state.pending||state.saving||state.conflict||settingsDirty(state)||state.recalculating)return;
        state.recalculating=true;renderSettingsEdit(batch);
        try{await runDividendCapitalCalculation(c.batch);}
        finally{state.recalculating=false;if(current(c))renderSettingsEdit(getDividendManageSelectedBatch());}
    });
    function read(lane, c, fingerprint, task, apply, fail) {
        if (!current(c)) return Promise.resolve(null);
        const prior = reads.get(lane), identity = JSON.stringify([c,fingerprint]);
        if (prior?.identity === identity) return prior.promise;
        prior?.cancel();
        const run = {identity,c}; reads.set(lane,run);
        const valid = () => reads.get(lane) === run && current(c);
        let timer, cancel;
        const end = new Promise(resolve => { cancel = () => resolve(null); timer = setTimeout(() => {
            if (valid()) fail(new Error('조회 응답이 늦어지고 있습니다. 기존 목록과 입력은 유지됩니다.'));
            if (reads.get(lane) === run) reads.delete(lane);
            resolve(null);
        },15000); });
        run.cancel = () => { clearTimeout(timer); cancel(); };
        const work = Promise.resolve().then(() => valid() ? task(valid) : null).then(data => {
            if (!valid()) return null;
            apply(data); return data;
        }).catch(error => { if (valid()) fail(error); return null; });
        run.promise = Promise.race([work,end]).finally(() => {
            clearTimeout(timer); if (reads.get(lane) === run) reads.delete(lane);
        });
        return run.promise;
    }
    const unwrap = result => { if (result.error) throw result.error; return result.data || []; };
    const dividendPageSize=300;
    // Data API can cap a response below the requested page size. Advance by the unique
    // server key until an empty page rather than silently accepting a shorter result.
    async function dividendKeyset(factory,column,valid) {
        let cursor=null;
        const all=[];
        while(valid()) {
            let query=factory().order(column,{ascending:true}).limit(dividendPageSize);
            if (cursor!==null) query=query.gt(column,cursor);
            const result=await query;
            if (!valid()) return null;
            if (result?.error) throw result.error;
            if (!Array.isArray(result?.data)) throw new Error('배당 자료 응답을 확인해 주세요.');
            if (!result.data.length) return all;
            for (const row of result.data) {
                const next=row[column];
                if (typeof next!=='string'||!next||(cursor!==null&&next<=cursor))
                    throw new Error('배당 조회 순서가 변경됐습니다. 다시 확인해 주세요.');
                all.push(row);cursor=next;
            }
        }
        return null;
    }
    const compareDividendMemberRows=(a,b)=> {
        if (a.member_no == null && b.member_no != null) return 1;
        if (a.member_no != null && b.member_no == null) return -1;
        return String(a.member_no??'').localeCompare(String(b.member_no??''),'ko-KR') ||
          String(a.member_name??'').localeCompare(String(b.member_name??''),'ko-KR');
    };
    function drawWithholdingPreview(repaint = true) {
        const review = el('dividendWithholdingReview'), state = withholdingPreview;
        if (!review || !state || !current(state.c)) return;
        const batch = getDividendManageSelectedBatch();
        const writable = DIVIDEND_WITHHOLDING_EDIT_STATES.has(batch?.status);
        let applied = 0, corporate = 0, reviewCount = 0, small = 0, otherFull = 0, legacy = 0, separate = 0;
        for (const row of state.rows) {
            if (!row.tax_classification && !writable) legacy += 1;
            else if (row.withholding_review_required || !row.tax_classification) {
                reviewCount += 1;
                if (DIVIDEND_SEPARATE_TAX_CLASSES.has(row.tax_classification)) separate += 1;
            } else if (row.withholding_small_amount) small += 1;
            else if (row.withholding_required) applied += 1;
            else if (DIVIDEND_FULL_PAY_CLASSES.has(row.tax_classification)) corporate += 1;
            else otherFull += 1;
        }
        const heads = [`원천징수 대상 ${applied}명`, `전액지급 법인 ${corporate}명`, `확인 필요 ${reviewCount}명`];
        if (small) heads.push(`소액부징수 ${small}명`);
        if (otherFull) heads.push(`그 밖의 전액지급 ${otherFull}명`);
        if (legacy) heads.push(`기존 기록 ${legacy}명`);
        const unreturned = state.rows.filter(row=>row.withdrawn_capital_unreturned===true).length;
        const hasUnknown = state.rows.some(row=>typeof row.withdrawn_capital_unreturned !== 'boolean');
        if (unreturned || (state.rows.length && !hasUnknown)) heads.push(`탈퇴·미반환 ${hasUnknown?'확인 ':''}${unreturned.toLocaleString('ko-KR')}명`);
        review.hidden = !state.rows.length;
        status('dividendWithholdingSummary',heads.join(' · '));
        status('dividendWithholdingMessage',separate ? '외국법인·비거주자는 별도 처리 대상입니다.'
            : reviewCount ? '확인이 필요한 항목이 있으면 배당을 확정할 수 없습니다.' : '');
        const filter = el('dividendWithholdingFilter');
        filter.hidden = reviewCount === 0;
        if (!reviewCount) withholdingOnlyReview = false;
        filter.setAttribute('aria-pressed', String(withholdingOnlyReview));
        filter.textContent = withholdingOnlyReview ? '전체 보기' : '확인 필요만 보기';
        const refresh = el('dividendWithholdingRefresh');
        refresh.hidden = !writable || !state.rows.length || (!reviewCount &&
            batch?.status !== 'GENERAL_MEETING_APPROVED');
        refresh.disabled = withholdingWrite?.batch === state.c.batch;
        if (repaint) renderDividendBatchItemPreview(state.rows,state.c.batch,withholdingOnlyReview);
    }
    el('dividendWithholdingFilter')?.addEventListener('click', () => {
        withholdingOnlyReview = !withholdingOnlyReview;
        drawWithholdingPreview();
    });
    async function writeWithholding(c, payload, onError = text => myAlert(text,'warning'), onSaved = () => {}) {
        if (!current(c) || withholdingWrite?.owner === c.owner) return;
        const token = {owner:c.owner,batch:c.batch}; withholdingWrite = token;
        drawWithholdingPreview(false);
        let saved = false;
        try {
            const {error} = await _supabase.rpc('set_dividend_item_withholding_override',{
                p_batch_id:c.batch, p_item_id:null, p_withholding_required:null, p_reason:null, ...payload
            });
            if (error) throw error;
            saved = true;
        } catch (error) {
            if (current(c)) onError(error?.message || '원천징수 정보를 저장하지 못했습니다.');
        } finally {
            if (withholdingWrite === token) withholdingWrite = null;
            if (current(c)) {
                if (saved) {
                    onSaved();
                    await fetchDividendBatchItemsPreview(c.batch);
                    if (current(c)) void fetchDividendManageBatches();
                }
                drawWithholdingPreview(false);
            }
        }
    }
    el('dividendWithholdingRefresh')?.addEventListener('click', () => {
        if (withholdingPreview) void writeWithholding(withholdingPreview.c,{});
    });
    el('dividendBatchItemPreviewBody')?.addEventListener('click', event => {
        const trigger = event.target.closest('[data-dividend-withholding-item]'), state = withholdingPreview;
        if (!trigger || !state || !current(state.c) || withholdingWrite?.owner === state.c.owner) return;
        const item = state.rows.find(row => row.id === trigger.dataset.dividendWithholdingItem);
        if (!item || item.tax_classification === 'foreign_corp_review') return;
        const dialog = document.createElement('dialog');
        withholdingDialog = dialog;
        dialog.className = 'border rounded-3 shadow p-3';
        dialog.style.cssText = 'width:min(28rem,calc(100vw - 1.5rem));max-width:100%;';
        dialog.setAttribute('aria-labelledby','dividendWithholdingDialogTitle');
        dialog.innerHTML = `<form id="dividendWithholdingForm">
          <h6 id="dividendWithholdingDialogTitle" class="fw-bold">원천징수 변경</h6>
          <p class="small text-muted mb-2" data-item-name></p>
          <label class="form-label small" for="dividendWithholdingChoice">원천징수 처리</label>
          <select id="dividendWithholdingChoice" class="form-select mb-2">
            <option value="auto">자동 판별로 복귀</option>
            <option value="apply">원천징수 적용</option><option value="exclude">전액지급(0원)</option>
            <option value="nonresident">비거주자 확인 · 별도 처리</option><option value="resident">거주자로 정정 · 다시 판별</option>
          </select>
          <label class="form-label small" for="dividendWithholdingReason">사유</label>
          <textarea id="dividendWithholdingReason" class="form-control" maxlength="300" rows="2"></textarea>
          <p class="small text-danger mt-2 mb-0" role="alert"></p>
          <div class="d-flex flex-wrap justify-content-end gap-2 mt-3">
            <button class="btn btn-outline-secondary" type="button" data-close>닫기</button><button class="btn btn-primary" type="submit">저장</button>
          </div>
        </form>`;
        const form = dialog.querySelector('form'), choice = dialog.querySelector('select'), reason = dialog.querySelector('textarea');
        const submit = dialog.querySelector('button[type="submit"]'), cancel = dialog.querySelector('[data-close]');
        const errorBox = dialog.querySelector('[role="alert"]');
        dialog.querySelector('[data-item-name]').textContent = item.member_name_snapshot + ' · ' + dividendTaxClassLabel(item);
        if (item.tax_classification === 'nonresident_review') {
            for (const option of Array.from(choice.options)) if (option.value !== 'resident') option.remove();
        } else {
            choice.querySelector('option[value="resident"]').remove();
            if (item.member_type_snapshot !== '개인') choice.querySelector('option[value="nonresident"]').remove();
            choice.value = item.withholding_override_applied ? (item.withholding_required ? 'apply' : 'exclude') : 'auto';
            reason.value = item.withholding_override_reason || '';
        }
        function syncReason() { reason.disabled = choice.value === 'auto'; }
        choice.addEventListener('change',syncReason); syncReason();
        dialog.addEventListener('close', () => { if (withholdingDialog === dialog) withholdingDialog = null; dialog.remove(); });
        dialog.addEventListener('cancel', event => { if (submit.disabled) event.preventDefault(); });
        cancel.addEventListener('click', () => dialog.close());
        form.addEventListener('submit', async event => {
            event.preventDefault();
            if (submit.disabled || !current(state.c)) return;
            const decision = choice.value, memo = reason.value.trim();
            if (decision !== 'auto' && memo.length < 2) {
                errorBox.textContent = '사유를 2~300자로 입력해 주세요.'; reason.focus(); return;
            }
            choice.disabled = reason.disabled = submit.disabled = cancel.disabled = true;
            errorBox.textContent = '';
            await writeWithholding(state.c, {
                p_item_id:item.id, p_withholding_required:decision === 'apply' ? true : decision === 'exclude' ? false : null,
                p_reason:decision === 'auto' ? null : memo,
                ...(['resident','nonresident'].includes(decision) ? {p_tax_residency:decision} : {})
            }, message => { errorBox.textContent = message; }, () => {
                window.ErpWorkspaceResume?.checkpoint?.(form);
                dialog.close();
            });
            if (dialog.open) { choice.disabled = submit.disabled = cancel.disabled = false; syncReason(); }
        });
        document.body.append(dialog); dialog.showModal();
        window.ErpWorkspaceResume?.checkpoint?.(form);
    });
    const originalPanel = renderDividendBatchSelectedPanel;
    renderDividendBatchSelectedPanel = function(batch) {
        remember();
        const o = owner(), b = String(batch?.id || ''), id = key(o,b);
        const focus = document.activeElement, range = focus && typeof focus.selectionStart === 'number' ? [focus.selectionStart,focus.selectionEnd,focus.selectionDirection] : null;
        const previous = drafts.get(id);
        // Rendering may synchronously checkpoint temporary empty field values.
        displayed = null;
        originalPanel(batch);
        renderProgress('manage',batch);
        renderSettingsEdit(batch);
        if (o && b) {
            const stored = values(draftIds);
            const draft = previous || {owner:o,batch:b,baseline:stored,value:stored};
            // Refresh untouched fields only. Edited fields retain their original checkpoint.
            if (previous) for (const field of draftIds) if (draft.value[field] === draft.baseline[field]) draft.value[field] = draft.baseline[field] = stored[field];
            drafts.set(id,draft); displayed = {owner:o,batch:b};
            for (const field of draftIds) if (el(field).value !== draft.value[field]) el(field).value = draft.value[field];
            renderDividendAccountDeadlinePreview();
        } else displayed = null;
        if (range && document.activeElement === focus && draftIds.includes(focus.id)) focus.setSelectionRange(...range);
        for (const field of draftIds) window.ErpWorkspaceResume?.checkpoint(el(field));
        status('dividendDraftStatus','');
        if (previous && JSON.stringify(previous.value) !== JSON.stringify(previous.baseline)) status('dividendDraftStatus','저장하지 않은 입력을 이어서 작성 중입니다.');
        const button = el('dividendBatchArchiveButton');
        if (button) {
            const emptyDraft = batch?.status === 'DRAFT' && !batch.item_count;
            const hwaseongCalculation = g_adminMemberRuntime?.coop_id === '4e2b5e2a-79b1-4beb-a4ec-8797ebe23028'
                && batch?.status === 'CALCULATED' && Number(batch.item_count) > 0;
            button.hidden = (!emptyDraft && !hwaseongCalculation) || Boolean(batch?.minutes_doc_id || batch?.general_meeting_date
                || batch?.general_meeting_agenda?.trim() || batch?.general_meeting_resolution_result?.trim()
                || batch?.payment_due_date || batch?.account_change_deadline || batch?.payment_accounts_locked_at);
            button.disabled = !!ownerArchiveAttempt(o);
            button.onclick = () => changeArchive(batch,true);
        }
    };
    window.discardDividendBatchDraft = async function() {
        remember(); const c = context('manage'), snapshot = JSON.stringify(values(draftIds)), batch = getDividendManageSelectedBatch();
        if (!current(c) || !await confirmOnce('이 회차의 작성 중인 입력을 버릴까요?',c,() => batch === getDividendManageSelectedBatch() && snapshot === JSON.stringify(values(draftIds)))) return;
        drafts.delete(key(c.owner,c.batch)); displayed = null; renderDividendBatchSelectedPanel(getDividendManageSelectedBatch());
    };
    const originalSelect = selectDividendManageBatch;
    selectDividendManageBatch = function(id) {
        if (!active('manage')) return;
        remember(); if (String(id) !== selected('manage')) invalidate(true);
        originalSelect(id);
    };
    fetchDividendBatchItemsPreview = function(id) {
        const c = context('manage',String(id || ''));
        if (!c.batch) { if (active('manage')) renderDividendBatchItemPreview([],''); return Promise.resolve(); }
        if (!current(c)) return Promise.resolve();
        const body = el('dividendBatchItemPreviewBody');
        if (body && body.dataset.dividendBatch !== c.batch) {
            body.dataset.dividendBatch = c.batch;
            body.innerHTML = '<tr><td colspan="7" class="py-4 text-muted">선택한 회차의 산출 내역을 확인하고 있습니다.</td></tr>';
        }
        status('dividendBatchItemPreviewMeta','조합원별 산출 내역을 확인하고 있습니다.');
        return read('items',c,'',async () => {
            const rows = [];
            for (let offset = 0; current(c); offset += 500) {
                const chunk = unwrap(await scopeAdminTenant(_supabase.from('coop_dividend_batch_items').select(DIVIDEND_WITHHOLDING_PREVIEW_COLS + ',withdrawn_capital_unreturned'))
                    .eq('batch_id',c.batch).order('member_no_snapshot',{ascending:true}).order('id',{ascending:true}).range(offset,offset+499));
                rows.push(...chunk);
                if (chunk.length < 500) return rows;
            }
            return [];
        },
            data => { withholdingPreview={c,rows:data}; drawWithholdingPreview(); },
            () => retry('dividendBatchItemPreviewMeta','산출 내역을 확인하지 못했습니다. 이전 목록은 유지됩니다.',() => fetchDividendBatchItemsPreview(c.batch)));
    };
    fetchDividendGeneralAssemblyMinutes = function() {
        const c = context('manage','');
        return read('minutes',c,'',async () => unwrap(await scopeAdminTenant(_supabase.from('minutes').select('id,title,doc_no,doc_type,status,published_at')).eq('doc_type','GENERAL_ASSEMBLY').eq('status','CLOSED').not('published_at','is',null).order('published_at',{ascending:false}).limit(100)),
            data => { g_dividend_batch_state.minutes = data; renderDividendGeneralAssemblyMinutesOptions(); },
            () => retry('dividendBatchMinutesHelp','의사록 목록을 확인하지 못했습니다. 선택과 입력은 유지됩니다.',() => fetchDividendGeneralAssemblyMinutes()));
    };
    fetchDividendManageBatches = function() {
        const c = context('manage','');
        if (!current(c)) return Promise.resolve(null);
        status('dividendManageReadStatus','배당 회차 목록을 불러오는 중…');
        return read('batches',c,'',async valid => {
            const rows = unwrap(await scopeAdminTenant(_supabase.from('coop_dividend_batches').select('id,fiscal_year,title,period_start,period_end,is_first_dividend,capital_basis_start,capital_basis_end,usage_basis_start,usage_basis_end,capital_dividend_pool,usage_dividend_pool,total_gross_amount,income_tax_rate,local_income_tax_rate,status,minutes_doc_id,general_meeting_date,general_meeting_agenda,general_meeting_resolution_result,payment_due_date,account_change_deadline,payment_accounts_locked_at,payment_approval_id,accrual_journal_trans_id,capital_calculation_method,capital_share_unit_snapshot,capital_annual_rate_percent,capital_recalculation_required,usage_calculation_basis,capital_distribution_input,created_at,updated_at')).is('draft_archived_at',null).order('fiscal_year',{ascending:false}).order('created_at',{ascending:false}).limit(100));
            if (!rows.length||!valid()) return rows;
            const items=unwrap(await _supabase.rpc('get_dividend_manage_totals',{p_batch_ids:rows.map(row=>row.id)}));
            const totals=new Map(items.map(item=>[String(item.batch_id),item]));
            if (rows.some(row=>!totals.has(String(row.id)))||totals.size!==rows.length) throw new Error('일부 배당 회차의 합계를 확인하지 못했습니다.');
            return rows.map(row=>{
                const total=totals.get(String(row.id));
                const n=Number(total.item_count);
                if (!Number.isSafeInteger(n)||n<0) throw new Error('배당 대상 인원을 확인하지 못했습니다.');
                return {...row,item_count:n,item_gross_total:total.item_gross_total,item_net_total:total.item_net_total};
            });
        }, data => {
            remember(); g_dividend_batch_state.batches = data;
            if (!data.some(r => String(r.id) === selected('manage'))) g_dividend_batch_state.selectedBatchId = data[0]?.id || '';
            renderDividendManageBatches(); renderDividendBatchSelectedPanel(getDividendManageSelectedBatch());
            status('dividendManageReadStatus',data.length ? '목록을 확인했습니다.' : '등록된 배당 회차가 없습니다.');
        }, () => retry('dividendManageReadStatus','회차 목록을 확인하지 못했습니다. 이전 목록과 입력은 유지됩니다.',() => fetchDividendManageBatches()));
    };
    const renderArchiveAttempt = (attempt, c) => {
        if (!current(c)) return;
        const target = el('dividendArchiveStatus'); if (!target) return;
        target.replaceChildren();
        if (!attempt) return;
        if (attempt.state === 'unknown') retry('dividendArchiveStatus',`${attempt.title}: 처리 결과를 아직 확인하지 못했습니다.`,() => checkArchive(attempt));
        else status('dividendArchiveStatus',`${attempt.title}: 처리 중입니다.`);
    };
    function refreshArchivedBatches() {
        const c = context('manage','');
        return read('archived-batches',c,'',async () => unwrap(await scopeAdminTenant(_supabase.from('coop_dividend_batches')
            .select('id,title,fiscal_year,updated_at,draft_archived_at').not('draft_archived_at','is',null).order('draft_archived_at',{ascending:false}).limit(100))), rows => {
            const target = el('dividendArchivedRows'); if (!target) return;
            target.replaceChildren();
            if (!rows.length) target.textContent = '삭제한 회차가 없습니다.';
            for (const row of rows) {
                const box = document.createElement('div'), text = document.createElement('span'), button = document.createElement('button');
                box.className = 'd-flex flex-wrap align-items-center gap-2 border rounded p-2';
                text.className = 'text-break me-auto'; text.textContent = `${row.fiscal_year} · ${row.title}`;
                button.type = 'button'; button.className = 'btn btn-sm btn-outline-primary'; button.textContent = '복구';
                button.disabled = !!ownerArchiveAttempt(c.owner); button.onclick = () => changeArchive(row,false);
                box.append(text,button); target.append(box);
            }
        },() => retry('dividendArchivedRows','삭제한 회차를 확인하지 못했습니다.',refreshArchivedBatches));
    }
    function archiveComplete(attempt,c) {
        if (archiveAttempts.get(attempt.key) !== attempt) return;
        archiveAttempts.delete(attempt.key);
        if (c.owner !== owner() || !active('manage')) return;
        if (current(c)) status('dividendArchiveStatus',attempt.archive ? '회차를 목록에서 삭제했습니다.' : '회차를 복구했습니다.');
        else status('dividendArchiveStatus','');
        void fetchDividendManageBatches(); if (el('dividendArchivedDetails')?.open) void refreshArchivedBatches();
    }
    function checkArchive(attempt) {
        const c = context('manage','');
        if (attempt.owner !== c.owner || archiveAttempts.get(attempt.key) !== attempt) return;
        return read('archive-result',c,attempt.key,async () => {
            const result = await scopeAdminTenant(_supabase.from('coop_dividend_batches').select('id,draft_archived_at')).eq('id',attempt.id).maybeSingle();
            if (result.error) throw result.error; return result.data;
        },row => {
            if (archiveAttempts.get(attempt.key) !== attempt) return;
            if (row?.id === attempt.id && Boolean(row.draft_archived_at) === attempt.archive) archiveComplete(attempt,c);
            else renderArchiveAttempt(attempt,c);
        },() => renderArchiveAttempt(attempt,c));
    }
    async function changeArchive(batch, archive) {
        const c = context('manage',archive ? String(batch?.id || '') : ''), id = String(batch?.id || ''), actionKey = key(c.owner,id);
        if (!id || !batch.updated_at || !current(c) || ownerArchiveAttempt(c.owner)) return;
        remember();
        const dirty = () => { const d=drafts.get(actionKey); return d && JSON.stringify(d.value)!==JSON.stringify(d.baseline); };
        if (archive && dirty()) return myAlert('이 회차에 저장하지 않은 입력이 있습니다. 계속 작성하거나 입력을 버린 뒤 삭제해 주세요.','warning');
        if (!await confirmOnce(`${batch.title} 회차를 ${archive ? '목록에서 삭제할까요? 삭제한 회차 목록에서 복구할 수 있습니다.' : '복구할까요?'}`,c,
            () => !ownerArchiveAttempt(c.owner) && (!archive || (getDividendManageSelectedBatch()?.updated_at === batch.updated_at && !dirty())))) return;
        const attempt = {key:actionKey,id,owner:c.owner,title:batch.title,archive,state:'sending'};
        archiveAttempts.set(actionKey,attempt); renderArchiveAttempt(attempt,c);
        const btn=el('dividendBatchArchiveButton'); if (archive && btn) btn.disabled=true;
        let timer; const deadline=new Promise(resolve => { timer=setTimeout(()=>resolve(null),15000); });
        const result=Promise.resolve().then(()=>_supabase.rpc('set_dividend_draft_archived',{p_batch_id:id,p_archive:archive,p_expected_updated_at:batch.updated_at})).catch(()=>null);
        const finish = value => {
            if (archiveAttempts.get(actionKey)!==attempt) return;
            if (value?.data?.id === id && value.data.archived === archive) { archiveComplete(attempt,c); return; }
            const error=value?.error;
            if (['PT409','42501','22023'].includes(error?.code)) {
                archiveAttempts.delete(actionKey);
                if (current(c)) {
                    status('dividendArchiveStatus',error.message==='DIVIDEND_DRAFT_ALREADY_USED'
                        ? '확정·통지·지급·회계 처리 또는 연결 기록이 있는 회차는 삭제할 수 없습니다.'
                        : '회차 상태나 권한이 바뀌었습니다. 목록에서 다시 확인해 주세요.');
                    void fetchDividendManageBatches(); if (el('dividendArchivedDetails')?.open) void refreshArchivedBatches();
                }
                return;
            }
            attempt.state='unknown'; renderArchiveAttempt(attempt,c);
        };
        const first=await Promise.race([result,deadline]); clearTimeout(timer); finish(first);
        if (first===null) void result.then(finish);
    }
    el('dividendArchivedDetails')?.addEventListener('toggle',event => { if (event.currentTarget.open) void refreshArchivedBatches(); });
    initializeDividendBatchTab = async function() {
        await Promise.resolve(); if (!active('manage')) return;
        if (!g_dividend_batch_state.initialized) { g_dividend_batch_state.initialized = true; resetDividendBatchCreateForm(); }
        else if (dividendBasisNeedsRead) void refreshDividendCapitalPoolPreview();
        if (!createBaselines.has(owner())) createBaselines.set(owner(),values(createIds));
        const c = context('manage','');
        const unresolved=ownerArchiveAttempt(c.owner);
        if (unresolved) renderArchiveAttempt(unresolved,c);
        // A batch or its minutes can be read without waiting for an editor's calculation settings.
        await Promise.all([
            !hasLoadedDividendCalculationSettings() && !dividendSettingsRead ? loadDividendCalculationSettings() : null,
            fetchDividendGeneralAssemblyMinutes(),fetchDividendManageBatches(),
            current(c) && el('dividendArchivedDetails')?.open ? refreshArchivedBatches() : null
        ]);
    };
    function resetPayment() {
        paymentReady = ''; g_dividend_export_state.paymentRuns = []; g_dividend_export_state.selectedPaymentRunId = '';
        g_dividend_export_state.paymentRunItems = []; g_dividend_export_state.notificationSummary = [];
        clearDividendPaymentPreflight();
        renderDividendPaymentRunState(); renderDividendNotificationSummary();
    }
    function refreshDividendTaxDateReview(c) {
        const label=el('dividendTaxDateReviewStatus');
        const button=el('dividendTaxReviewButton');
        if (button) button.hidden=true;
        if (!label) return;
        label.hidden=true; label.textContent='';
        if (!current(c)||!c.batch) return;
        void read('tax-date-review',c,'',async()=>{
            const result=await _supabase.rpc('get_dividend_tax_date_review_summary',{p_batch_id:c.batch});
            if (result?.error) throw result.error;
            if (!result?.data||!Number.isSafeInteger(result.data.scheduled_count)||result.data.scheduled_count<0||
                !Number.isSafeInteger(result.data.deemed_review_count)||result.data.deemed_review_count<0) throw new Error('회차 세무 날짜 조회 결과가 올바르지 않습니다.');
            return result.data;
        },row=>{
            const scheduled=Number(row.scheduled_count), deemedReview=Number(row.deemed_review_count);
            label.hidden=!scheduled&&!deemedReview;
            if (button) button.hidden=!deemedReview;
            label.textContent=[
                scheduled?`미지급 예정분 ${scheduled.toLocaleString('ko-KR')}명은 실제 지급 신고 집계에 포함되지 않습니다.`:'',
                deemedReview?`지급으로 보는 특례 검토 대상 ${deemedReview.toLocaleString('ko-KR')}명. 예정일 대신 신고자료에 반영할 날짜를 확인해 주세요.`:''
            ].filter(Boolean).join(' ');
        },()=>{
            label.hidden=false;
            retry('dividendTaxDateReviewStatus','미지급분 세무 검토 상태가 확인되지 않았습니다.',()=>refreshDividendTaxDateReview(c));
        });
    }
    function renderReportingSummary(rows) {
        const panel = el('dividendExportReportingSummary');
        if (!panel) return;
        panel.replaceChildren();
        if (!rows.length) { panel.textContent = '실제 지급 집계에 포함된 내역이 없습니다.'; return; }
        const format = (n,unit='원') => n == null || !Number.isFinite(Number(n)) ? '확인 필요' : Number(n).toLocaleString('ko-KR') + unit;
        for (const row of rows) {
            const group = document.createElement('div');
            const line = (tag, text) => {
                const node = document.createElement(tag);
                node.textContent = text;
                group.append(node);
            };
            const year = row.tax_year ? row.tax_year+'년' : '확인 필요';
            line('strong', row.payment_month+' 지급 · 귀속 '+year);
            line('div', '소득세 '+format(row.income_tax_total)+' · 지방소득세 '+format(row.local_income_tax_total));
            line('div', '원천징수 대상 '+format(row.withholding_recipient_count,'명')+' / '+format(row.withholding_gross_total)+' · '+(row.withholding_due_date || '기한 확인 필요'));
            line('div', '지급명세서 전체 '+format(row.recipient_count,'명')+' / '+format(row.gross_total)+' · '+(row.payment_statement_due_date || '기한 확인 필요'));
            if (Number(row.exempt_corp_recipient_count)>0)
                line('div', '이 중 원천징수 제외 내국법인 '+format(row.exempt_corp_recipient_count,'명')+' / '+format(row.exempt_corp_gross_total));
            panel.append(group);
        }
    }
    selectDividendExportBatch = function(id) {
        if (!active('export')) return Promise.resolve();
        rememberFailed();
        if (String(id) !== selected('export')) invalidate();
        g_dividend_export_state.selectedBatchId = String(id || '');
        exportCache = null; resetPayment();
        renderDividendExportBatches(); renderDividendExportSelectedBatch(getDividendExportSelectedBatch());
        status('dividendExportLastLoaded',id ? '선택한 회차의 최신 지급 내역을 확인하고 있습니다.' : '확정된 배당 회차가 없습니다. 회차를 확정하면 지급 내역을 확인할 수 있습니다.');
        status('dividendExportReportingSummary',id ? '신고 집계를 확인하고 있습니다.' : '');
        refreshDividendTaxDateReview(context('export'));
        if (id) void loadDividendExportRows(false,'summary');
        return fetchDividendPaymentState();
    };
    fetchDividendPaymentState = function() {
        rememberFailed(); const c = context('export'); paymentReady = '';
        renderFailureSummary();
        for (const id of ['dividendPaymentConfirmButton','dividendPaymentCancelButton']) if (el(id)) el(id).disabled = true;
        if (!c.batch) { resetPayment(); return Promise.resolve(); }
        return read('payment',c,'',async valid => {
            const [runs,summary] = await Promise.all([_supabase.rpc('list_dividend_payment_runs',{p_batch_id:c.batch}),_supabase.rpc('get_dividend_notification_summary',{p_batch_id:c.batch})]);
            const rows = unwrap(runs), notifications = unwrap(summary);
            if (!valid()) return null;
            const run = rows.find(r => r.status === 'EXPORTED') || rows.find(r => String(r.payment_run_id) === String(g_dividend_export_state.selectedPaymentRunId)) || rows[0];
            const items = run ? await dividendKeyset(()=>_supabase.rpc('list_dividend_payment_run_items',{p_payment_run_id:run.payment_run_id}),'run_item_id',valid) : [];
            if (!valid()) return null;
            if (run?.status==='EXPORTED'&&(items.filter(row=>row.status==='READY').length!==Number(run.item_count)
                ||items.filter(row=>row.status==='HELD').length!==Number(run.held_count)))
                throw new Error('전체 지급·보류 대상이 확인되지 않았습니다.');
            items.sort(compareDividendMemberRows);
            return {rows,notifications,run,items};
        }, data => {
            g_dividend_export_state.paymentRuns = data.rows; g_dividend_export_state.selectedPaymentRunId = data.run?.payment_run_id || '';
            g_dividend_export_state.paymentRunItems = data.items; g_dividend_export_state.notificationSummary = data.notifications;
            paymentReady = c.batch; renderDividendPaymentRunState(); renderDividendNotificationSummary();
            status('dividendExportLastLoaded','선택한 회차의 지급 내역을 확인했습니다. 파일을 내려받을 때 최신 자료를 확인합니다.');
            const failed = failedSelections.get(key(c.owner,String(data.run?.payment_run_id || ''))) || [];
            document.querySelectorAll('.dividend-payment-failed-check').forEach(n => { if (!n.disabled) n.checked = failed.includes(n.value); });
            renderFailureSummary();
        }, () => {
            status('dividendExportLastLoaded','지급 내역 조회에 실패했습니다. 이전 목록은 유지되며 재확인 전에는 처리할 수 없습니다.');
            retry('dividendPaymentRunMeta','지급 내역을 확인하지 못했습니다. 다시 확인하기 전에는 처리할 수 없습니다.',() => fetchDividendPaymentState());
        });
    };
    fetchDividendExportBatches = function() {
        const c = context('export',''); paymentReady = '';
        for (const id of ['dividendPaymentConfirmButton','dividendPaymentCancelButton']) if (el(id)) el(id).disabled = true;
        return read('export-batches',c,'',async () => {
            const rows = unwrap(await _supabase.rpc('list_dividend_export_batches',{p_limit:50}));
            const policies = rows.length ? unwrap(await scopeAdminTenant(_supabase.from('coop_dividend_batches').select('id,account_change_deadline,payment_accounts_locked_at,payment_approval_id,accrual_journal_trans_id')).in('id',rows.map(r => r.batch_id))) : [];
            return rows.map(r => ({...r,...policies.find(p => String(p.id) === String(r.batch_id))}));
        }, data => {
            g_dividend_export_state.batches = data;
            const id = data.some(r => String(r.batch_id) === selected('export')) ? selected('export') : data[0]?.batch_id || '';
            void selectDividendExportBatch(id);
        }, () => retry('dividendExportLastLoaded','확정 회차를 확인하지 못했습니다. 이전 목록은 유지됩니다.',() => fetchDividendExportBatches()));
    };
    initializeDividendExportTab = async function() {
        await Promise.resolve(); if (!active('export')) return;
        const withdrawal = !g_dividend_export_state.initialized;
        g_dividend_export_state.initialized = true;
        await Promise.all([fetchDividendExportBatches(),withdrawal ? fetchWithdrawalDeemedDividendReviews(false) : null]);
    };
    // Payment confirmation can finish between two requests, including between keyset pages.
    function assertPaymentTotals(tax,summary) {
        const months = new Map();
        const fields = ['gross_amount','income_tax_amount','local_income_tax_amount','net_amount'];
        const totals = ['gross_total','income_tax_total','local_income_tax_total','net_total'];
        for (const item of tax) {
            const key = item.payment_month;
            if (!months.has(key)) months.set(key,{count:0,sums:[0,0,0,0]});
            const month = months.get(key);
            month.count++;
            fields.forEach((name,i) => { month.sums[i] += Number(item[name]); });
        }
        if (months.size !== summary.length || summary.some(row => {
            const month = months.get(row.payment_month);
            months.delete(row.payment_month);
            return !month || month.count !== Number(row.recipient_count) ||
                totals.some((name,i) => row[name]==null || month.sums[i] !== Number(row[name]));
        })) throw new Error('배당 지급 내역과 월별 집계가 달라졌습니다.');
    }
    loadDividendExportRows = function(force = false, sources = 'all') {
        const c = context('export'); if (!c.batch || !current(c)) return Promise.resolve(null);
        const debit = el('dividendExportDebitMemo')?.value || '배당금', credit = el('dividendExportCreditMemo')?.value || '배당금';
        sources=['tax-summary','tax','summary'].includes(sources)?sources:'all';
        const needBank=sources==='all',needTax=sources!=='summary',needSummary=sources!=='tax';
        const fingerprint = JSON.stringify([c.owner,c.batch,debit,credit,sources]);
        if (!force && exportCache?.fingerprint === fingerprint) return Promise.resolve(exportCache.data);
        const batch = {...getDividendExportSelectedBatch()};
        return read(sources==='all'?'export-rows':'export-rows:'+sources,c,fingerprint,async valid => {
            const [bank,tax,summary] = await Promise.all([
                needBank ? dividendKeyset(()=>_supabase.rpc('get_dividend_bank_transfer_rows',{p_batch_id:c.batch,p_debit_memo:debit,p_credit_memo:credit}),'item_id',valid) : [],
                needTax ? dividendKeyset(()=>_supabase.rpc('get_dividend_tax_ledger_rows',{p_batch_id:c.batch}),'item_id',valid) : [],
                needSummary ? _supabase.rpc('get_dividend_withholding_summary',{p_batch_id:c.batch}) : {data:[]}]);
            if (!valid()) return null;
            const months=unwrap(summary);
            if (needTax && needSummary) assertPaymentTotals(tax,months);
            return {bankRows:bank.sort(compareDividendMemberRows),taxRows:tax.sort(compareDividendMemberRows),withholdingSummaryRows:months,batch};
        }, data => {
            exportCache = {fingerprint,data};
            if (needSummary) renderReportingSummary(data.withholdingSummaryRows);
            if (force || sources!=='summary') status('dividendExportLastLoaded','현재 회차의 파일 데이터를 준비했습니다.');
        }, () => {
            if (needSummary && sources==='summary') retry('dividendExportReportingSummary','신고 집계를 확인하지 못했습니다.',() => loadDividendExportRows(true,'summary'));
            else retry('dividendExportLastLoaded','파일 자료를 확인하지 못했습니다. 다시 확인해 주세요.',() => loadDividendExportRows(true,sources));
        });
    };
    const originalFileName = makeDividendExportFileName;
    makeDividendExportFileName = function(suffix,extension,batch) {
        if (!batch) return originalFileName(suffix,extension);
        return `배당_${sanitizeDividendExportFilePart(batch.fiscal_year || '연도')}_${sanitizeDividendExportFilePart(batch.title || '확정배당')}_${sanitizeDividendExportFilePart(suffix,'파일')}_${getAdminMemberKstDateString().replace(/-/g,'')}.${extension}`;
    };
    async function confirmOnce(message,c,unchanged = () => true) {
        if (!current(c) || confirmation || typeof window.CoopDialog?.confirm !== 'function') return false;
        const token = {}; confirmation = token;
        try { const accepted = await window.CoopDialog.confirm(message); return accepted && confirmation === token && current(c) && unchanged(); }
        finally { if (confirmation === token) confirmation = null; }
    }
    // The original UUID primary key is the durable idempotency key: never upsert or replace.
    // Retry checks that same ID first; an unknown result cannot turn into a fresh request.
    createDividendBatch = async function() {
        const c = context('manage',''); if (!current(c) || createBusy) return;
        const o = c.owner; let attempt = attempts.get(o);
        if (attempt) return checkCreate(attempt,c);
        createBusy = true;
        try {
            const form = values(createIds), revision = createRevision, number = id => Number(form[id]);
            const year = number('dividendBatchFiscalYear'), rate = number('dividendBatchCapitalRate');
            if (!Number.isInteger(year) || year < 2000 || year > 2100 || !form.dividendBatchTitle.trim()) return myAlert('회계연도와 회차명을 확인해 주세요.','warning');
            for (const prefix of ['Period','Capital','Usage']) if (!form['dividendBatch'+prefix+'Start'] || form['dividendBatch'+prefix+'End'] < form['dividendBatch'+prefix+'Start']) return myAlert('시작일과 종료일을 확인해 주세요.','warning');
            if (!form.dividendBatchCapitalRate.trim() || !Number.isFinite(rate) || rate < 0 || rate > 10 || ['dividendBatchIncomeTaxRate','dividendBatchLocalTaxRate'].some(id => !form[id].trim() || !Number.isFinite(number(id)) || number(id) < 0)) return myAlert('배당 요율과 세율을 확인해 주세요.','warning');
            const basis = await fetchDividendCapitalBasisSummary(form.dividendBatchCapitalStart,form.dividendBatchCapitalEnd);
            if (!current(c) || revision !== createRevision || JSON.stringify(form) !== JSON.stringify(values(createIds))) return;
            const pool = calculateDividendCapitalPoolFromRate(basis,rate);
            if (!await confirmOnce(`${form.dividendBatchTitle} 회차를 생성할까요?\n산출 방법: ${dividendMethodLabel(basis.method)}\n예상 출자금 배당 총액: ${formatDividendExportMoney(pool)}`,c,() => revision === createRevision && JSON.stringify(form) === JSON.stringify(values(createIds)))) return;
            const id = globalThis.crypto?.randomUUID?.(); if (!id) return myAlert('등록 준비를 완료하지 못했습니다. 안전한 연결에서 다시 시도해 주세요.','warning');
            const payload = {id,coop_id:g_adminMemberRuntime.coop_id,fiscal_year:year,title:form.dividendBatchTitle.trim(),period_start:form.dividendBatchPeriodStart,period_end:form.dividendBatchPeriodEnd,is_first_dividend:form.dividendBatchIsFirst,capital_basis_start:form.dividendBatchCapitalStart,capital_basis_end:form.dividendBatchCapitalEnd,usage_basis_start:form.dividendBatchUsageStart,usage_basis_end:form.dividendBatchUsageEnd,capital_dividend_pool:Math.trunc(pool),capital_annual_rate_percent:rate,capital_settings_revision:basis.settingsRevision,usage_dividend_pool:0,income_tax_rate:number('dividendBatchIncomeTaxRate'),local_income_tax_rate:number('dividendBatchLocalTaxRate'),status:'DRAFT'};
            attempt = {owner:o,payload,form,pending:false}; attempts.set(o,attempt);
            await sendCreate(attempt,c);
        } catch (_) { if (current(c)) myAlert('회차 생성을 준비하지 못했습니다. 입력을 유지한 채 다시 시도해 주세요.','warning'); }
        finally { createBusy = false; updateCreateUi(); }
    };
    function updateCreateUi() {
        const a = attempts.get(owner()), button = el('dividendBatchCreateButton');
        if (button) { button.disabled = createBusy || (!!a?.pending && !a?.uncertain); button.textContent = a ? '등록 결과 확인' : '배당 회차 생성'; }
        status('dividendCreateStatus',a ? (a.done ? '회차를 등록했습니다. 새 회차를 만들려면 입력 내용을 변경해 주세요.' : a.uncertain ? '등록 결과를 확인하지 못했습니다. 같은 요청의 결과만 다시 확인해 주세요.' : a.pending ? '회차를 등록하고 있습니다. 입력은 계속 보존됩니다.' : '이전 등록 결과를 먼저 확인해 주세요. 결과를 확인하기 전 새 회차는 생성하지 않습니다.') : '');
    }
    function created(a,c) {
        a.done = true; a.pending = false;
        if (!current(c) || attempts.get(a.owner) !== a) return;
        g_dividend_batch_state.selectedBatchId = a.payload.id;
        createBaselines.set(a.owner,a.form);
        for (const field of createIds) if (values([field])[field] === a.form[field]) window.ErpWorkspaceResume?.checkpoint(el(field));
        status('dividendCreateStatus','회차를 등록했습니다. 목록을 다시 확인할 수 있습니다.');
        // Keep the completed intent until its original form changes: another click only reconciles it.
        if (JSON.stringify(a.form) !== JSON.stringify(values(createIds))) attempts.delete(a.owner);
        void fetchDividendManageBatches();
    }
    async function sendCreate(a,c) {
        if (!current(c) || a.owner !== owner() || a.pending || a.done) { if (a.done) created(a,c); return; }
        a.pending = true; updateCreateUi();
        let timer; const deadline = new Promise(resolve => { timer = setTimeout(() => resolve({unknown:true}),15000); });
        const work = Promise.resolve().then(() => _supabase.from('coop_dividend_batches').insert(a.payload).select('id').single())
            .catch(() => ({unknown:true}));
        const result = await Promise.race([work,deadline]); clearTimeout(timer);
        // A live request stays locked after UI timeout. It is never resent while in flight.
        if (result.unknown) {
            a.uncertain = true;
            work.then(late => { a.pending = false; if (late.data?.id === a.payload.id) created(a,c); if (current(c)) updateCreateUi(); });
            if (current(c)) updateCreateUi(); return;
        }
        a.pending = false;
        if (result.data?.id === a.payload.id) created(a,c);
        else if (result.error?.code === '23505') await checkCreate(a,c);
        else if (result.error && !/^(?:08|53|57|XX|PGRST)/.test(result.error.code || '') && result.status >= 400 && result.status < 500) {
            attempts.delete(a.owner); if (current(c)) myAlert('회차를 등록하지 못했습니다. 권한과 입력값을 확인한 뒤 다시 시도해 주세요.','warning');
        }
        updateCreateUi();
    }
    async function checkCreate(a,c) {
        if (!current(c) || createBusy || (a.pending && !a.uncertain)) return;
        createBusy = true; updateCreateUi();
        try {
            const result = await read('create-result',c,a.payload.id,
                () => scopeAdminTenant(_supabase.from('coop_dividend_batches').select('id,coop_id,created_by')).eq('id',a.payload.id).maybeSingle(),
                () => {}, () => status('dividendCreateStatus','등록 결과 조회가 지연됩니다. 입력을 유지한 채 다시 확인해 주세요.'));
            if (!result) return;
            if (result.error) throw result.error;
            if (result.data) { if (result.data.coop_id !== a.payload.coop_id || result.data.created_by !== JSON.parse(a.owner)[0]) throw new Error('scope'); created(a,c); }
            else if (current(c) && a.pending) status('dividendCreateStatus','이전 등록을 처리 중입니다. 새로 등록하지 않고 결과만 다시 확인해 주세요.');
            else if (current(c) && await confirmOnce('이전 등록이 조회되지 않았습니다. 같은 요청으로 등록을 다시 확인할까요?',c)) await sendCreate(a,c);
        } catch (_) { if (current(c)) status('dividendCreateStatus','등록 결과를 확인하지 못했습니다. 입력을 유지한 채 다시 확인해 주세요.'); }
        finally { createBusy = false; if (current(c)) updateCreateUi(); }
    }
    document.addEventListener('input',event => {
        if (!createIds.includes(event.target.id)) return;
        ++createRevision;
        const a = attempts.get(owner()); if (a?.done && JSON.stringify(a.form) !== JSON.stringify(values(createIds))) attempts.delete(a.owner);
        updateCreateUi();
    });
    // Exposed only for existing menu lifecycle and synthetic tests; no authority is granted.
    window.DividendWorkflow = Object.freeze({invalidate,current,context,remember,confirmOnce,
        paymentCurrent:() => active('export') && paymentReady === selected('export') && !paymentBusy,
        paymentLock:value => { paymentBusy = value; },
        saveStarted:(c,id) => { if(!current(c))return null;remember();const k=key(c.owner,id),revision=(saveRevisions.get(k)||0)+1;saveRevisions.set(k,revision);return {owner:c.owner,batch:id,key:k,revision}; },
        saved:(id,snapshot,attempt) => {
            if(!attempt||attempt.batch!==id||saveRevisions.get(attempt.key)!==attempt.revision)return;
            if(displayed?.owner===attempt.owner&&displayed.batch===id&&owner()===attempt.owner)remember();
            const d=drafts.get(attempt.key);if(!d)return;
            for(const field of Object.keys(snapshot))if(draftIds.includes(field))d.baseline[field]=snapshot[field];
            if(displayed?.owner===attempt.owner&&displayed.batch===id&&current(context('manage',id)))status('dividendDraftStatus',JSON.stringify(d.value)!==JSON.stringify(d.baseline)?'저장하지 않은 입력을 이어서 작성 중입니다.':'');
        },
        hasDraft:() => { remember(); return hasSettingsDraft(owner())||[...drafts.values()].some(d => d.owner === owner() && JSON.stringify(d.value) !== JSON.stringify(d.baseline)); }});
    const fileJobs = new Map();
    for (const name of ['downloadDividendBankTransferXlsx','downloadDividendTaxLedgerXlsx','downloadDividendHometaxPaymentStatementCsv','downloadDividendWithholdingSummaryCsv']) {
        const original = window[name];
        if (typeof original !== 'function') continue;
        window[name] = function(...args) {
            const c = context('export'), jobKey = JSON.stringify([name,c.owner,c.batch]);
            if (!current(c)) return Promise.resolve();
            if (fileJobs.has(jobKey)) return fileJobs.get(jobKey);
            const promise = Promise.resolve().then(() => current(c) ? original.apply(this,args) : null).finally(() => {
                if (fileJobs.get(jobKey) === promise) fileJobs.delete(jobKey);
            });
            fileJobs.set(jobKey,promise); return promise;
        };
    }
})();
