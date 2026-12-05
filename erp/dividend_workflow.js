/* Dividend UI ownership/drafts. Existing writers, RLS and payment receipts stay authoritative. */
(() => {
    'use strict';
    const draftIds = ['dividendBatchMeetingDate','dividendBatchPaymentDueDate','dividendBatchAgenda','dividendBatchMinutesDocId','dividendBatchResolutionResult'];
    const createIds = ['dividendBatchFiscalYear','dividendBatchTitle','dividendBatchPeriodStart','dividendBatchPeriodEnd','dividendBatchCapitalStart','dividendBatchCapitalEnd','dividendBatchUsageStart','dividendBatchUsageEnd','dividendBatchCapitalRate','dividendBatchIncomeTaxRate','dividendBatchLocalTaxRate','dividendBatchIsFirst'];
    const drafts = new Map(), attempts = new Map(), reads = new Map(), createBaselines = new Map(), failedSelections = new Map();
    const archiveAttempts = new Map();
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
        status('dividendExportReportingSummary','');
        withholdingPreview = null; withholdingOnlyReview = false;
        if (el('dividendWithholdingReview')) el('dividendWithholdingReview').hidden = true;
        if (withholdingDialog?.open) withholdingDialog.close();
        if (eraseItems === true) {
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
        if (dirty || withholdingWrite?.owner === o || createBusy || attempts.get(o)?.pending || (baseline && JSON.stringify(baseline) !== JSON.stringify(values(createIds)))) {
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
    function retry(id, message, action) {
        const node = el(id); if (!node) return;
        node.textContent = message + ' ';
        const button = document.createElement('button'); button.type = 'button';
        button.className = 'btn btn-sm btn-outline-primary'; button.textContent = '다시 확인';
        button.onclick = action; node.append(button);
    }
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
        const work = Promise.resolve().then(() => valid() ? task() : null).then(data => {
            if (!valid()) return null;
            apply(data); return data;
        }).catch(error => { if (valid()) fail(error); return null; });
        run.promise = Promise.race([work,end]).finally(() => {
            clearTimeout(timer); if (reads.get(lane) === run) reads.delete(lane);
        });
        return run.promise;
    }
    const unwrap = result => { if (result.error) throw result.error; return result.data || []; };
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
        originalPanel(batch);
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
                const chunk = unwrap(await scopeAdminTenant(_supabase.from('coop_dividend_batch_items').select(DIVIDEND_WITHHOLDING_PREVIEW_COLS))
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
        return read('batches',c,'',async () => {
            const rows = unwrap(await scopeAdminTenant(_supabase.from('coop_dividend_batches').select('id,fiscal_year,title,period_start,period_end,is_first_dividend,capital_basis_start,capital_basis_end,usage_basis_start,usage_basis_end,capital_dividend_pool,usage_dividend_pool,total_gross_amount,income_tax_rate,local_income_tax_rate,status,minutes_doc_id,general_meeting_date,general_meeting_agenda,general_meeting_resolution_result,payment_due_date,account_change_deadline,payment_accounts_locked_at,capital_calculation_method,capital_share_unit_snapshot,created_at,updated_at')).is('draft_archived_at',null).order('fiscal_year',{ascending:false}).order('created_at',{ascending:false}).limit(100));
            if (!rows.length) return rows;
            const items = unwrap(await scopeAdminTenant(_supabase.from('coop_dividend_batch_items').select('batch_id,gross_amount,net_amount')).in('batch_id',rows.map(r => r.id)));
            return rows.map(row => { const own = items.filter(i => String(i.batch_id) === String(row.id)); return {...row,item_count:own.length,item_gross_total:own.reduce((s,i) => s + normalizeDividendExportNumber(i.gross_amount),0),item_net_total:own.reduce((s,i) => s + normalizeDividendExportNumber(i.net_amount),0)}; });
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
        renderDividendPaymentRunState(); renderDividendNotificationSummary();
    }
    function renderReportingSummary(rows) {
        const panel = el('dividendExportReportingSummary');
        if (!panel) return;
        panel.replaceChildren();
        if (!rows.length) { panel.textContent = '이 회차에 신고 검토 대상이 없습니다.'; return; }
        const format = n => n == null || !Number.isFinite(Number(n)) ? '확인 필요' : Number(n).toLocaleString('ko-KR');
        const definitions = [
            ['원천세 신고 · 다음 달 10일','withholding_due_date','withholding_recipient_count','withholding_gross_total','원천징수 대상'],
            ['지급명세서 · 다음 해 2월 말','payment_statement_due_date','exempt_corp_recipient_count','exempt_corp_gross_total','원천징수 제외 내국법인 전액지급']
        ];
        for (const [title, due, count, total, label] of definitions) {
            const group = document.createElement('div'), heading = document.createElement('strong');
            heading.textContent = title; group.append(heading);
            for (const row of rows) {
                if (row[count] == null || row[total] == null) {
                    const line = document.createElement('div'); line.textContent = '집계 확인 필요'; group.append(line); break;
                }
                const line = document.createElement('div');
                const period = due === 'withholding_due_date' ? row.payment_month : row.payment_month + ' 지급분';
                line.textContent = [period, label + ' ' + format(row[count]) + '명 / ' + format(row[total]) + '원', row[due] || ''].filter(Boolean).join(' · ');
                group.append(line);
            }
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
        if (id) void loadDividendExportRows(false,'summary');
        return fetchDividendPaymentState();
    };
    fetchDividendPaymentState = function() {
        rememberFailed(); const c = context('export'); paymentReady = '';
        for (const id of ['dividendPaymentConfirmButton','dividendPaymentCancelButton']) if (el(id)) el(id).disabled = true;
        if (!c.batch) { resetPayment(); return Promise.resolve(); }
        return read('payment',c,'',async () => {
            const [runs,summary] = await Promise.all([_supabase.rpc('list_dividend_payment_runs',{p_batch_id:c.batch}),_supabase.rpc('get_dividend_notification_summary',{p_batch_id:c.batch})]);
            const rows = unwrap(runs), notifications = unwrap(summary);
            if (!current(c)) return {rows:[],notifications:[],run:null,items:[]};
            const run = rows.find(r => String(r.payment_run_id) === String(g_dividend_export_state.selectedPaymentRunId)) || rows.find(r => r.status === 'EXPORTED') || rows[0];
            const items = run ? unwrap(await _supabase.rpc('list_dividend_payment_run_items',{p_payment_run_id:run.payment_run_id})) : [];
            return {rows,notifications,run,items};
        }, data => {
            g_dividend_export_state.paymentRuns = data.rows; g_dividend_export_state.selectedPaymentRunId = data.run?.payment_run_id || '';
            g_dividend_export_state.paymentRunItems = data.items; g_dividend_export_state.notificationSummary = data.notifications;
            paymentReady = c.batch; renderDividendPaymentRunState(); renderDividendNotificationSummary();
            status('dividendExportLastLoaded','선택한 회차의 지급 내역을 확인했습니다. 파일을 내려받을 때 최신 자료를 확인합니다.');
            const failed = failedSelections.get(key(c.owner,String(data.run?.payment_run_id || ''))) || [];
            document.querySelectorAll('.dividend-payment-failed-check').forEach(n => { if (!n.disabled) n.checked = failed.includes(n.value); });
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
            const policies = rows.length ? unwrap(await scopeAdminTenant(_supabase.from('coop_dividend_batches').select('id,account_change_deadline,payment_accounts_locked_at')).in('id',rows.map(r => r.batch_id))) : [];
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
    loadDividendExportRows = function(force = false, sources = 'all') {
        const c = context('export'); if (!c.batch || !current(c)) return Promise.resolve(null);
        const debit = el('dividendExportDebitMemo')?.value || '배당금', credit = el('dividendExportCreditMemo')?.value || '배당금';
        sources=['tax-summary','tax','summary'].includes(sources)?sources:'all';
        const needBank=sources==='all',needTax=sources!=='summary',needSummary=sources!=='tax';
        const fingerprint = JSON.stringify([c.owner,c.batch,debit,credit,sources]);
        if (!force && exportCache?.fingerprint === fingerprint) return Promise.resolve(exportCache.data);
        const batch = {...getDividendExportSelectedBatch()};
        return read(sources==='all'?'export-rows':'export-rows:'+sources,c,fingerprint,async () => {
            const [bank,tax,summary] = await Promise.all([
                needBank ? _supabase.rpc('get_dividend_bank_transfer_rows',{p_batch_id:c.batch,p_debit_memo:debit,p_credit_memo:credit}) : {data:[]},
                needTax ? _supabase.rpc('get_dividend_tax_ledger_rows',{p_batch_id:c.batch}) : {data:[]},
                needSummary ? _supabase.rpc('get_dividend_withholding_summary',{p_batch_id:c.batch}) : {data:[]}]);
            return {bankRows:unwrap(bank),taxRows:unwrap(tax),withholdingSummaryRows:unwrap(summary),batch};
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
            const pool = calculateDividendCapitalPoolFromRate(basis.annualRateBasisTotal,rate);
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
        hasDraft:() => { remember(); return [...drafts.values()].some(d => d.owner === owner() && JSON.stringify(d.value) !== JSON.stringify(d.baseline)); }});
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
