/* 신고·결산 매뉴얼 1.4.19. 지급월별 급여·강사비와 완료 결재를 구분한다. */
(function (host) {
    'use strict';
    const completed = ['완료', '실물결재완료'];
    const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    const money = value => Number(value).toLocaleString('ko-KR') + '원';
    function period(month) {
        if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(String(month))) throw new Error('MONTH_REQUIRED');
        const [y, m] = month.split('-').map(Number);
        const next = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}`;
        return {start: month + '-01', end: next + '-01', next};
    }
    function previousMonth(now = new Date()) {
        const kst = new Date(now.getTime() + 9 * 3600000);
        const d = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth() - 1, 1));
        return d.toISOString().slice(0, 7);
    }
    function amount(value, optional = false) {
        if (optional && (value === undefined || value === null || value === '')) return 0;
        if (!['string', 'number'].includes(typeof value) || String(value).trim() === '' || !/^-?\d+$/.test(String(value))) throw new Error('AMOUNT_INVALID');
        const n = Number(value);
        if (!Number.isSafeInteger(n)) throw new Error('AMOUNT_INVALID');
        return n;
    }
    function sum(a, b) { const n = a + b; if (!Number.isSafeInteger(n)) throw new Error('AMOUNT_INVALID'); return n; }
    function buildWithholdingFields(model) {
        if (!model || !model.sources.length || model.warnings.length || !model.employeeCount || model.totals.gross<=0) return null;
        const origins=[...new Set(model.sources.map(s=>s.salaryMonth))];
        if(origins.length!==1) return null;
        return [
            ['② 귀속연월',origins[0],'승인 급여대장의 귀속월'],['③ 지급연월',model.month,'대조한 실제 지급 전표월'],
            ['A01 ④ 인원',model.employeeCount,'해당 귀속·지급월의 근로자 수'],
            ['A01 ⑤ 총지급액',model.reportableGross,'승인 급여대장 신고 대상 지급 합계'],
            ['A01 ⑥ 소득세 등',model.totals.income,'급여대장의 국세 원천징수액'],
            ['위택스 ⑦ 근로소득 인원',model.employeeCount,'같은 신고의 근로소득 인원'],
            ['위택스 ⑦ 근로소득 과세표준',model.totals.income,'근로소득이 A01뿐인 월의 국세 원천징수 기준액'],
            ['위택스 ⑦ 근로소득 지방소득세',model.totals.local,'급여대장의 지방소득세 공제 합계']
        ];
    }
    function enteredWon(v) {
        const s=String(v??'').trim();
        if(!/^\d+$|^\d{1,3}(?:,\d{3})+$/.test(s))return null;
        const n=Number(s.replaceAll(',',''));
        return Number.isSafeInteger(n)?n:null;
    }
    function analyze(month, coopId, journals, docs, taxDocs) {
        const {start, end} = period(month);
        const warnings = new Set();
        const payments = new Map();
        for (const row of journals) {
            if (row.coop_id !== coopId) throw new Error('TENANT_MISMATCH');
            if (row.Account !== '보통예금' || row.Date < start || row.Date >= end) throw new Error('PAYMENT_SCOPE');
            const match = String(row.Trans_ID).match(/^APR-(\d+)$/);
            if (!match) continue;
            const credit = amount(row.Credit), debit = amount(row.Debit, true);
            if (credit < 0 || debit < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(row.Date)) throw new Error('PAYMENT_SCOPE');
            if (!credit && !debit) continue;
            const p = payments.get(match[1]) || {credit:0, debit:0, dates:new Set()};
            p.credit = sum(p.credit, credit); p.debit = sum(p.debit, debit);
            p.dates.add(row.Date); payments.set(match[1], p);
        }
        const retirements = [];
        const sources = [], seen = new Set(), employeeIds = new Set();
        let hasAdjustments=false, grossKnown=true;
        const totals = {gross:0, income:0, local:0, adjustmentIncome:0, adjustmentLocal:0};
        for (const doc of docs) {
            if (doc.coop_id !== coopId) throw new Error('TENANT_MISMATCH');
            const id = String(doc.id), p = payments.get(id);
            if (!p || seen.has(id)) continue;
            seen.add(id);
            if (!completed.includes(doc.status)) continue;
            if (doc.retirement || doc.expense_snapshot?.retirement_rev) {
                if (p.credit > p.debit) retirements.push(id);
                continue;
            }
            if (doc.doc_type !== '지출결의(급여)') continue;
            if (p.debit || !p.credit) {
                warnings.add('급여 전표에 반환·정정 입금이 있어 제외했습니다. 실제 지급 내역을 확인해 주세요.');
                continue;
            }
            const snap = doc.salary_ledger_snapshot;
            const rows = snap?.state?.rows;
            const salaryMonth = String(snap?.year_month || snap?.state?.yearMonth || '');
            if (!Array.isArray(rows) || !rows.length || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(salaryMonth)) {
                warnings.add('급여 완료본의 인원·금액 또는 귀속월이 빠져 있습니다. 해당 결재와 급여대장을 확인해 주세요.'); continue;
            }
            const t = {gross:0,income:0,local:0,adjustmentIncome:0,adjustmentLocal:0,net:0};
            let adjusted=false;
            try {
                for (const r of rows) {
                    for (const [key, field] of Object.entries({gross:'pay_total',income:'ded_income',local:'ded_local',net:'net_pay'})) {
                        const n = amount(r[field]); if (n < 0) throw new Error('AMOUNT_INVALID'); t[key] = sum(t[key], n);
                    }
                    const income=amount(r.payroll_tax_adjustment_income,true),local=amount(r.payroll_tax_adjustment_local,true);
                    adjusted=adjusted||income!==0||local!==0||Boolean(String(r.payroll_tax_adjustment_note??'').trim());
                    if(r.year_month&&r.year_month!==salaryMonth)warnings.add('급여 완료본 안에 다른 귀속월의 급여가 있습니다. 원본 급여대장을 확인해 주세요.');
                    t.adjustmentIncome = sum(t.adjustmentIncome,income);
                    t.adjustmentLocal = sum(t.adjustmentLocal,local);
                }
            } catch (_) { warnings.add('일부 급여 금액을 확인할 수 없어 그 완료본은 합계에서 제외했습니다. 급여대장을 확인해 주세요.'); continue; }
            if (t.net !== p.credit) {
                warnings.add('급여 실지급액과 지급 전표가 다른 완료본은 합계에서 제외했습니다. 부분 지급·추가 전표·지급일을 확인해 주세요.'); continue;
            }
            if(p.dates.size>1)warnings.add('지급일이 여러 개인 급여가 있습니다. 통장·급여대장에서 분할 지급 내역을 확인해 주세요.');
            hasAdjustments=hasAdjustments||adjusted;
            for (const r of rows) {
                if (r.emp_id) {
                    const employee=String(r.emp_id);
                    if(employeeIds.has(employee))warnings.add('같은 직원의 급여 기록이 여러 건입니다. 중복 결재·추가 지급 여부를 확인해 주세요.');
                    employeeIds.add(employee);
                }
                else warnings.add('직원 연결 정보가 없는 급여가 있어 인원 합계는 확인이 필요합니다.');
                // The approved snapshot distinguishes cash meal/child allowances, which are
                // reportable, but never separates the exempt part of a vehicle allowance.
                if(!Object.hasOwn(r,'pay_car')||enteredWon(r.pay_car)!==0)grossKnown=false;
            }
            for (const key of Object.keys(totals)) totals[key] = sum(totals[key], t[key]);
            sources.push({approvalId:id,title:doc.title || '급여 지출결의', salaryMonth, dates:[...p.dates].sort(), count:rows.length, ...t});
        }
        if ([...payments.keys()].some(id => !seen.has(id))) warnings.add('일부 지급 전표의 결재 원문을 조회하지 못했습니다. 급여 누락 여부와 열람 권한을 확인해 주세요.');
        const confirmed = [], notes = new Set(), included = new Set(), proofIds = new Set();
        for (const doc of taxDocs) {
            if (doc.coop_id !== coopId) throw new Error('TENANT_MISMATCH');
            if (!completed.includes(doc.status)) continue;
            const t = doc.expense_snapshot?.withholding_tax, i = doc.expense_snapshot?.instructor_tax;
            if (t?.payment_month !== month && i?.paid_month !== month) continue;
            if (doc.id!=null && included.has(String(doc.id))) continue;
            included.add(String(doc.id));
            try {
                if (t && (t.payment_confirmed !== true || t.payment_month !== month ||
                    (t.salary_month && t.salary_month!==previousMonth(new Date(month+'-01T00:00:00Z'))) ||
                    (t.filing_month && t.filing_month!==period(month).next))) throw Error('TAX_MONTH');
                const wages = t ? amount(t.actual_national_tax) : 0, wageLocal = t ? amount(t.actual_local_tax) : 0;
                const fee = i ? amount(i.national) : 0, feeLocal = i ? amount(i.local) : 0;
                if (i && (i.paid_month !== month || !Array.isArray(i.proofs) || i.count !== i.proofs.length ||
                    i.count < 1 || fee+feeLocal<=0 || new Set(i.proofs).size!==i.count ||
                    i.proofs.some(k=>typeof k!=='string'||!k||proofIds.has(k)))) throw Error('TAX_PROOFS');
                if ((!t && doc.doc_type !== '강사비 원천세 결의') || (t && doc.doc_type === '강사비 원천세 결의')) throw Error('TAX_TYPE');
                const national=sum(wages,fee), local=sum(wageLocal,feeLocal);
                if ([wages,wageLocal,fee,feeLocal].some(x=>x<0) || sum(national,local)!==amount(doc.amount) || national+local<=0)
                    throw Error('TAX_SUM');
                if(i)for(const proof of i.proofs)proofIds.add(proof);
                const source=t?.source_salary_approval_id;
                const stale=!!source&&t.source_payment_posted!==false&&!sources.some(s=>s.approvalId===String(source)&&(!t.salary_month||s.salaryMonth===t.salary_month));
                if(stale)notes.add('정정 확인 필요 · 완료 결재의 근거 급여와 지급 전표가 일치하지 않습니다.');
                if(t?.source_payment_posted===false&&!sources.length)notes.add('직접 지급 확인한 급여입니다. 지급 내역을 별도로 대조해 주세요.');
                confirmed.push({title:doc.title || doc.doc_no || '원천세 지출결의', national, local, payroll:!!t, fee, feeLocal, stale});
            } catch (_) { notes.add('정정 확인 필요 · 원천세 결재의 중복·금액·지급월을 확인해 주세요.'); }
        }
        if (confirmed.filter(c=>c.payroll).length > 1) notes.add('같은 지급월의 급여 원천세 완료 결재가 여러 건입니다. 중복·분할 여부를 확인해 주세요.');
        if (hasAdjustments) warnings.add('급여 세액 정산이 있습니다. 연말정산·중도퇴사·환급 내역을 구분하고 간이세액(A01)은 정산과 별도로 확인하세요.');
        if (new Set(sources.map(s => s.salaryMonth)).size > 1) warnings.add('여러 귀속월의 급여가 함께 지급됐습니다. 홈택스의 귀속연월 입력 기준을 확인해 주세요.');
        return {month, sources, totals, reportableGross:grossKnown&&sources.length?totals.gross:null, employeeCount:warnings.has('직원 연결 정보가 없는 급여가 있어 인원 합계는 확인이 필요합니다.') ? null : employeeIds.size, confirmed, retirements, notes:[...notes], warnings:[...warnings]};
    }
    function withSignal(query, signal) {
        if (signal?.aborted) throw new Error('READ_CANCELLED');
        return signal && typeof query.abortSignal === 'function' ? query.abortSignal(signal) : query;
    }
    async function allPages(makeQuery, signal, cap = 10000) {
        const rows = [], size = 500;
        for (let start = 0; start < cap; start += size) {
            const {data, error} = await withSignal(makeQuery().range(start, start + size - 1), signal);
            if (signal?.aborted) throw new Error('READ_CANCELLED');
            if (error) throw new Error('READ_FAILED');
            if (!Array.isArray(data)) throw new Error('READ_FAILED');
            rows.push(...data);
            if (data.length < size) return rows;
        }
        throw new Error('RESULT_TOO_LARGE'); // Never return a truncated tax total.
    }
    async function load(client, coopId, month, signal) {
        if (!client || !/^[a-f0-9-]{36}$/i.test(String(coopId || ''))) throw new Error('COOP_REQUIRED');
        const p = period(month);
        const [journals,taxDocs] = await Promise.all([
            allPages(() => client.from('ac_journal')
                .select('coop_id,Trans_ID,Date,Account,Credit,Debit').eq('coop_id',coopId)
                .eq('Account','보통예금').like('Trans_ID','APR-%').gte('Date',p.start).lt('Date',p.end)
                .order('Trans_ID').order('Date').order('Credit').order('Debit'),signal),
            allPages(() => client.from('ref_approval')
                .select('id,coop_id,doc_no,doc_type,status,amount,wages:expense_snapshot->withholding_tax,fees:expense_snapshot->instructor_tax')
                .eq('coop_id',coopId).in('status',completed)
                .or('expense_snapshot->withholding_tax->>payment_month.eq.'+month+',expense_snapshot->instructor_tax->>paid_month.eq.'+month)
                .order('id'),signal)
        ]);
        const ids = [...new Set(journals.map(r => String(r.Trans_ID).match(/^APR-(\d+)$/)?.[1]).filter(Boolean))];
        const docs = [];
        for (let i = 0; i < ids.length; i += 100) {
            docs.push(...await allPages(() => client.from('ref_approval')
                .select('id,coop_id,title,doc_type,status,salary_ledger_snapshot,retirement:expense_snapshot->>retirement_rev').eq('coop_id',coopId)
                .in('id',ids.slice(i,i+100)).order('id'),signal));
        }
        return analyze(month,coopId,journals,docs,taxDocs.map(d=>({...d,
            expense_snapshot:d.expense_snapshot || {withholding_tax:d.wages,instructor_tax:d.fees}})));
    }
    async function loadA01(client,coopId,month,signal) {
        const model=await load(client,coopId,month,signal), p=period(month);
        if (!model.sources.length || model.warnings.length) return model;
        const ids=model.sources.map(s=>'APR-'+s.approvalId);
        // Partial or duplicate payments may also have a bank entry in another month.
        // Check just these approvals, without changing the existing ledger totals.
        try {
            for(let i=0;i<ids.length;i+=100){
                const batch=ids.slice(i,i+100);
                const q=client.from('ac_journal').select('coop_id,Trans_ID,Date').eq('coop_id',coopId)
                    .eq('Account','보통예금').in('Trans_ID',batch)
                    .or('Date.lt.'+p.start+',Date.gte.'+p.end);
                const {data,error}=await withSignal(q.range(0,0),signal);
                if(signal?.aborted||error||!Array.isArray(data)||data.some(x=>x.coop_id!==coopId||!batch.includes(x.Trans_ID)
                    ||!/^\d{4}-\d{2}-\d{2}$/.test(x.Date) || (x.Date>=p.start&&x.Date<p.end))) throw Error('READ_FAILED');
                if(data.length){
                    model.warnings.push('같은 급여 결재에 다른 지급월의 전표가 연결되어 있습니다. 통장과 지급 일정을 다시 확인해 주세요.');break;
                }
            }
        } catch (e) {
            if(signal?.aborted)throw e;
            model.warnings.push('다른 지급월에 연결된 전표가 있는지 확인하지 못했습니다. 지급월을 다시 조회해 주세요.');
        }
        return model;
    }
    const vatPeriods = Object.freeze({q1:[1,4],q2:[4,7],q3:[7,10],q4:[10,13],h1:[1,7],h2:[7,13]});
    function vatPeriod(year, key) {
        if (!/^20\d{2}$/.test(String(year)) || !Object.hasOwn(vatPeriods,key)) throw new Error('VAT_PERIOD_REQUIRED');
        const format=m=>m===13?`${Number(year)+1}-01-01`:`${year}-${String(m).padStart(2,'0')}-01`;
        const [a,b]=vatPeriods[key], end=format(b);
        return {start:format(a),end,last:new Date(Date.parse(end+'T00:00:00Z')-86400000).toISOString().slice(0,10)};
    }
    const vatAccounts=['부가세예수금','부가세대급금'];
    function analyzeVat(rows, coopId, p) {
        const values=Object.fromEntries(vatAccounts.map(k=>[k,{debit:0,credit:0,count:0}]));
        for (const row of rows) {
            if (row.coop_id!==coopId) throw new Error('TENANT_MISMATCH');
            if (!/^\d{4}-\d{2}-\d{2}$/.test(row.Date) || row.Date<p.start || row.Date>=p.end || !Object.hasOwn(values,row.Account)) throw new Error('VAT_SCOPE');
            const value=values[row.Account], debit=amount(row.Debit), credit=amount(row.Credit);
            if (debit<0 || credit<0 || debit>0&&credit>0) throw new Error('AMOUNT_INVALID');
            value.debit=sum(value.debit,debit);value.credit=sum(value.credit,credit);value.count++;
        }
        return {period:p,values,count:rows.length};
    }
    async function loadVat(client,coopId,year,key,signal) {
        if (!client || !/^[a-f0-9-]{36}$/i.test(String(coopId||''))) throw new Error('COOP_REQUIRED');
        const p=vatPeriod(year,key);
        // 운영 장부에는 단일 행 키가 없으므로 순서가 흔들리는 여러 페이지를 합치지 않는다.
        // 한 조회의 반환 행 수를 서버의 전체 수와 대조한다. 같은 내용의 실제 두 행은 유지한다.
        const {data,count,error}=await withSignal(client.from('ac_journal')
            .select('coop_id,Date,Account,Debit,Credit',{count:'exact'}).eq('coop_id',coopId)
            .in('Account',vatAccounts).gte('Date',p.start).lt('Date',p.end).limit(1000),signal);
        if(signal?.aborted)throw new Error('READ_CANCELLED');
        if(error||!Array.isArray(data)||!Number.isSafeInteger(count))throw new Error('READ_FAILED');
        if(count!==data.length)throw new Error('RESULT_TOO_LARGE');
        return analyzeVat(data,coopId,p);
    }
    function vatResult(m) {
        const row=label=>{const v=m.values[label];return `<tr><th scope="row">${label}</th><td>${v.count?money(v.debit):'기록 없음'}</td><td>${v.count?money(v.credit):'기록 없음'}</td></tr>`;};
        return `<p class="ag-result-title">${esc(m.period.start)} ~ ${esc(m.period.last)} · 전표 대조</p>${m.count?`<div class="ag-table-wrap"><table><caption>예수금·대급금 장부 증감 · 대조용</caption><thead><tr><th>ERP 계정</th><th>차변</th><th>대변</th></tr></thead><tbody>${vatAccounts.map(row).join('')}</tbody></table></div><p>장부 대조값입니다. ERP 전표의 거래일·증빙을 홈택스 합계표와 대조하세요.</p>`:'<p class="ag-notice">이 기간에 두 세금 계정의 기록을 확인하지 못했습니다. 매출·매입 전표와 증빙을 확인하세요.</p>'}${vatReviewHtml()}`;
    }
    const vatFields=Object.freeze({
        1:['(1) 매출 세금계산서 발급분','매출처별 세금계산서합계표의 10% 과세 발급분. 전자·종이 중복과 수정발급을 확인하세요.'],
        3:['(3) 매출 신용카드·현금영수증 발행분','발행금액 집계표의 과세 매출 공급가액·세액. 세금계산서를 발급한 동일 거래는 (1)에만 넣으세요.'],
        4:['(4) 매출 기타(정규영수증 외)','앞 항목에 포함되지 않은 과세 매출. 공급일·대가·세액 구분 근거가 있는 매출 전표를 확인하세요.'],
        10:['(10) 세금계산서 수취분 일반매입','매입처별 세금계산서합계표에서 고정자산 등 별도 칸을 뺀 일반매입. 불공제 세금계산서는 (17)의 (53) 등에도 반영하세요.'],
        12:['(12) 세금계산서 수취분 고정자산','매입처별 세금계산서합계표와 고정자산 취득명세서. 감가상각비나 지급 잔액이 아니라 그 증빙의 공급가액·세액입니다.'],
        44:['(15) 명세 (44) 카드 등 일반매입','공제 대상 신용카드·현금영수증 수취명세서의 일반매입. 같은 매입의 세금계산서가 있으면 중복 공제하지 않아요.'],
        45:['(15) 명세 (45) 카드 등 고정자산매입','공제 대상 카드 등 수취명세서와 고정자산 취득명세서. (12)에 포함했는지 확인하세요.'],
        53:['(17) 명세 (53) 공제받지 못할 세금계산서','제22호 공제받지 못할 매입세액 명세서의 해당 공급가액·세액. 합계에서 차감되는 항목입니다.']
    });
    function reviewedRows(rows,label='담당자 확인값') {
        return `<div class="ag-checked-values"><h4>${esc(label)}</h4><dl>${rows.map(([title,value,why])=>`<div><dt>${esc(title)}</dt><dd><strong>${typeof value==='number'?value.toLocaleString('ko-KR'):esc(value)}</strong><button type="button" class="ag-copy" data-copy="${esc(value)}" aria-label="${esc(title)} 복사">복사</button></dd><dd class="ag-field-source">${esc(why)}</dd></div>`).join('')}</dl></div>`;
    }
    const screenPending = fields => `<p class="ag-screen-pending">화면 준비 중: ${esc(fields)}</p>`;
    function sourceGuide(rows) {
        return `<div class="ag-input-guide" role="group" aria-label="입력칸과 값의 출처"><div class="ag-input-legend" aria-hidden="true"><strong>입력칸</strong><span>가져올 값</span><small>출처</small></div>${rows.map(([field,value,source])=>`<div><strong>${esc(field)}</strong><span>${esc(value)}</span><small>${esc(source)}</small></div>`).join('')}</div>`;
    }
    function vatReviewHtml(fieldId='agVatBox') {
        return `<section class="ag-field-review" data-ag-review="vat"><h4>부가가치세 신고 칸 확인</h4><label for="${esc(fieldId)}">신고서 칸</label><select id="${esc(fieldId)}" data-ag-input="box"><option value="">선택하세요</option>${Object.entries(vatFields).map(([k,[name]])=>`<option value="${k}">${esc(name)}</option>`).join('')}</select><p class="ag-field-source" data-ag-source>칸을 고르면 확인할 증빙을 보여줍니다.</p><div class="ag-amount-inputs"><label>공급가액 (원)<input type="text" inputmode="numeric" data-number-group="won" data-ag-input="supply" autocomplete="off"></label><label>세액 (원)<input type="text" inputmode="numeric" data-number-group="won" data-ag-input="tax" autocomplete="off"></label></div><label class="ag-review-check"><input type="checkbox" data-ag-input="checked"> 선택한 기간의 증빙, 중복·취소와 공제 여부를 확인했습니다.</label><button type="button" data-ag-confirm class="btn btn-outline-primary">이 칸 확인</button><div data-ag-output aria-live="polite"></div></section>`;
    }
    function buildVatFields(box,supply,tax) {
        if(!Object.hasOwn(vatFields,box))return null;
        const s=enteredWon(supply),v=enteredWon(tax);
        if(s===null||v===null||(s===0&&v!==0))return null;
        const [name,why]=vatFields[box];
        return [[name+' 공급가액',s,why],[name+' 세액',v,'공급가액과 구분해 증빙에서 확인한 세액']];
    }
    const link = (url, text) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${text} ↗</a>`;
    const nts = 'https://www.nts.go.kr';
    const payPeriodSlots=[
        ['origin','② 귀속연월','승인 급여대장의 귀속월'],['paid','③ 지급연월','연결 지급 전표일 · 실제 이체와 대조']
    ];
    const a01Slots=[
        ['people','A01 ④ 인원수'],['gross','A01 ⑤ 총지급금액'],
        ['income','A01 ⑥ 소득세 등']
    ];
    const localPaySlots=[['localPeople','⑦ 근로소득 · 인원','같은 관할에 신고하는 인원'],['localBase','⑦ 근로소득 · 과세표준','같은 신고의 국세 원천징수액'],['localTax','⑦ 근로소득 · 지방소득세','급여대장 지방소득세 공제 합계']];
    function fieldSlots(rows,label='신고 입력칸과 ERP 확인값') {
        return `<div class="ag-slots" role="group" aria-label="${esc(label)}">${rows.map(([id,title,source])=>`<div class="ag-slot" id="ag-slot-${esc(id)}" data-ag-slot="${esc(id)}" tabindex="-1"><strong>${esc(title)}</strong><div class="ag-slot-value"><output aria-label="${esc(title)} 확인값"></output><span data-ag-empty>확인 필요</span><button type="button" class="ag-copy" data-ag-live-copy aria-label="${esc(title)} 복사" hidden disabled>복사</button></div>${source?`<small>${esc(source)}</small>`:''}</div>`).join('')}</div>`;
    }
    const withholdingShots=[
        ["01-withholding-regular.jpg",1145,443,"withholding-regular-menu",[[355.5,151,362,115,332,209]]],
        ["02-withholding-period.jpg",1145,515,"withholding-period",[[557,215,338,40,536,235]]],
        ["03-withholding-business.png",1142,601,"withholding-business-check",[[151,274,110,30,206,220],[438,274,110,30,493,220],[724,274,110,30,779,220],[1072.5,270.5,48,30,1096,220]]],
        ["04-withholding-business-result.jpg",858,712,"withholding-business-result",[[246,167,338,40,229,187]]],
        ["05-withholding-payroll-selection.jpg",1142,474,"withholding-income-type",[[26.5,136.5,108.2,35,152,154],[956.2,419.5,179.3,50,939,445]]],
        ["06-withholding-a01.png",1142,642,"withholding-a01-current",[[232.5,368.9,60,30,262.5,354],[312.5,368.9,96,30,360.5,354],[428.5,368.9,96,30,476.5,354],[544.5,368.9,96,30,592.5,354],[660.5,368.9,96,30,708.5,354]]],
        ["07-withholding-a99.png",1142,958,"withholding-a99",[[956,902,179,50,939,927]]],
        ["08-withholding-a01-confirm.png",1142,562,"withholding-a01-confirm",[[394,202,190,40,601,222]]],
        ["09-withholding-annex-type.png",1142,540,"withholding-annex-type",[[20,218,595,23,630,229]]],
        ["10-withholding-annex-warning.jpg",1142,452,"withholding-annex-warning",[[246,211,138,40,229,231],[394,211,189.5,40,601,231],[956,206,179.5,50,939,231]]],
        ["11-withholding-annex-empty.jpg",1142,440,"withholding-annex-empty",[[956.2,226.5,179.3,50,939,252]]],
        ["12-withholding-tax-due-review.png",1142,489,"withholding-tax-due",[[570.5,306,544,30,552,321],[570.5,346,544,30,552,361],[1013.3,424,122.2,50,998,449]]],
        ["13-withholding-submission.png",1142,731,"withholding-submission",[[609.2,559.3,165.3,35,592,577],[641.4,648.3,174.1,50,625,674]]]
    ];
    const inlinePayMarkup='<button type="button" class="ag-screen-action" data-ag-pay-inline aria-expanded="false" aria-controls="agInlinePay">ERP 값 확인</button><div id="agInlinePay" class="ag-inline-pay" data-ag-pay-inline-host hidden><div class="ag-loader"><label for="agPaymentMonth">지급월</label><input type="month" id="agPaymentMonth"><button type="button" id="agLoad" class="btn btn-primary">조회</button></div><div id="agResult" aria-live="polite"></div></div>';
    function withholdingContext(step,title,actions,intro='',note='',after='') {
        const [file,width,height,slot,points]=withholdingShots[step-1];
        const x=px=>`${(100*px/width).toFixed(4)}%`, y=px=>`${(100*px/height).toFixed(4)}%`;
        const marks=points.map(([rx,ry,w,h,bx,by],i)=>`<g><rect x="${x(rx)}" y="${y(ry)}" width="${x(w)}" height="${y(h)}" rx="5" class="${step===10&&i===2?'ag-context-background':''}"/><circle cx="${x(bx)}" cy="${y(by)}" r="11.5"/><text x="${x(bx)}" y="${y(by)}" dy=".35em">${i+1}</text></g>`).join('');
        const amounts=step===6?points.slice(0,a01Slots.length).map(([rx,ry,w,h],i)=>`<text class="ag-context-value" data-ag-shot-value="${a01Slots[i][0]}" data-ag-value-width="${w-14}" x="${x(rx+w-7)}" y="${y(ry+h/2)}" dominant-baseline="central"></text>`).join(''):'';
        const capture=`<div data-ag-capture-slot="${slot}"><figure class="ag-screen ag-screen-inline ag-withholding-shot"><div class="ag-context-map" style="--ag-context-width:${width}px"><img data-ag-src="accounting-guide/withholding-context/${file}" width="${width}" height="${height}" alt="홈택스 · ${esc(title)}" loading="lazy" decoding="async"><svg class="ag-context-annotations" viewBox="0 0 ${width} ${height}" aria-hidden="true" focusable="false">${marks}${amounts}</svg></div><figcaption><span>홈택스 화면 예시${note?' · '+esc(note):''}</span><button type="button" class="ag-screen-action" data-ag-screen-open aria-haspopup="dialog" aria-label="${esc(title)} 화면 크게 보기">크게 보기</button></figcaption></figure><p class="ag-screen-pending" data-ag-capture-fallback hidden>화면을 불러오지 못했습니다. 옆의 안내를 확인해 주세요.</p></div>`;
        return [title,`<div class="ag-context-layout">${capture}<div class="ag-context-instructions">${intro}<ol>${actions.map((text,i)=>`<li><span class="ag-context-number" aria-hidden="true">${i+1}</span><div>${text}</div></li>`).join('')}</ol>${after}</div></div>`];
    }
    const vatEvidence='https://www.nts.go.kr/nts/na/ntt/selectNttInfo.do?mi=2201&nttSn=1355405';
    const vaultTitle='국세청 2026. 10. 5. 참고 2 · 7쪽';
    const vatGuideShot=(file,title,width,height,source)=>`<figure class="ag-screen ag-screen-inline"><img data-ag-src="accounting-guide/${file}" width="${width}" height="${height}" alt="${esc(title)}" loading="lazy" decoding="async"><figcaption><span>${esc(source)}</span><button type="button" class="ag-screen-action" data-ag-screen-open aria-haspopup="dialog">크게 보기</button></figcaption></figure>`;
    const steps = {
        withholding: [
            withholdingContext(1,"정기신고 열기",[`<b>정기신고</b> 카드를 누릅니다. 이 안내는 일반 월별 근로소득 신고 기준입니다.`],`<p>홈택스 → 세금신고 → 원천세 신고 → 일반신고</p>`),
            withholdingContext(2,"지급분 안내 확인",[`안내에 나온 지급월이 이번에 신고할 급여 지급월과 같으면 <b>확인</b>을 누릅니다.`],``,"이미지의 2026년 11월 지급분은 촬영 예시입니다."),
            withholdingContext(3,"기본정보 확인과 사업자 조회",[`<b>제출연월</b>이 현재 신고 화면과 맞는지 봅니다. 지급연월과는 다른 항목입니다.`,`<b>귀속연월</b>을 승인 급여대장과 대조합니다.${fieldSlots([payPeriodSlots[0]],'귀속연월 ERP 확인값')}`,`<b>지급연월</b>을 실제 지급 전표와 대조합니다.${fieldSlots([payPeriodSlots[1]],'지급연월 ERP 확인값')}`,`현재 신고할 조합의 사업자등록번호가 맞는지 확인하고 옆의 <b>확인</b>을 누릅니다.`],``,"이미지의 날짜는 촬영 예시입니다."),
            withholdingContext(4,"사업자 조회 완료 확인",[`<b>조회가 완료되었습니다</b>가 보이면 <b>확인</b>을 누른 뒤 불러온 조합 정보가 맞는지 봅니다.`],``,"이미지의 날짜는 촬영 예시입니다."),
            withholdingContext(5,"근로소득 선택과 기본정보 이동",[`이 일반 급여 신고는 <b>근로소득</b>을 선택합니다.`,`조합·귀속연월·지급연월·소득 구분을 확인하고 <b>저장 후 다음이동</b>을 누릅니다.`],``,"",`<p>이동할지 묻는 안내가 나오면 기본정보가 맞을 때 <b>예</b>를 누릅니다.</p>`),
            withholdingContext(6,"간이세액 A01 입력",[`${fieldSlots([a01Slots[0]],'A01 인원수 ERP 확인값')}`,`${fieldSlots([a01Slots[1]],'A01 총지급금액 ERP 확인값')}<p id="agA01GrossNotice" class="ag-field-source" hidden>급여대장에서 ⑤ 총지급금액을 확인해 주세요.</p>`,`${fieldSlots([a01Slots[2]],'A01 소득세 ERP 확인값')}`,`<b>⑦ 농어촌특별세</b> · 해당하는 경우만 확인합니다.`,`<b>⑧ 가산세</b> · 해당하는 경우만 확인합니다.`],inlinePayMarkup),
            withholdingContext(7,"A99 자동 합계 대조와 이동",[`합계가 입력한 신고 내용과 맞으면 <b>저장 후 다음이동</b>을 누릅니다.`],`<p>상단 <b>총합계(코드 A99)</b>는 자동 집계입니다. 직접 입력하지 말고 인원·금액·세액을 대조하세요.</p>`,"",`<p>환급이 없는 이 예시는 아래 환급 조정과 차월이월환급세액 승계명세서를 작성하지 않습니다.</p>`),
            withholdingContext(8,"변경 내용 확인과 이동",[`<b>변동된 내용이 존재합니다</b>가 뜨면 대조를 마친 뒤 <b>예</b>, 더 확인할 것이 있으면 <b>아니오</b>를 누릅니다.`]),
            withholdingContext(9,"부표에 해당하는 소득 확인",[`화면의 소득 종류를 읽고 작성할 부표가 있는지 확인합니다. 해당하는 부표가 없을 때만 아무것도 선택하지 않고 <b>저장 후 다음이동</b>을 누릅니다.`]),
            withholdingContext(10,"기존 부표 삭제 경고 확인",[`보존할 기존 부표가 있거나 확실하지 않으면 <b>아니오</b>를 누르고 내용을 확인합니다.`,`작성할 부표와 지울 기존 내용이 모두 없다고 확인한 경우만 <b>예</b>를 누릅니다.`,`뒤 화면의 <b>저장 후 다음이동</b> 위치입니다. 팝업이 떠 있는 동안 누르는 버튼은 아닙니다.`],`<p>선택하지 않은 기존 부표 내용은 삭제될 수 있습니다.</p>`),
            withholdingContext(11,"작성할 부표가 없는 화면",[`<b>작성할 내역이 없습니다</b>가 보이면 <b>저장 후 다음이동</b>을 누릅니다.`],``,"",`<p>작성 완료화면으로 이동할지 묻는 안내가 나오면 부표가 없음을 확인한 뒤 <b>예</b>를 누릅니다.</p>`),
            withholdingContext(12,"납부세액 대조와 작성완료",[`<b>⑩ 소득세(가산세 포함)</b>는 홈택스 자동 표시값입니다. 신고서와 대조합니다.`,`<b>⑪ 농어촌특별세</b>도 홈택스 자동 표시값입니다. 별도로 입력하지 않습니다.`,`최종 납부·환급 금액까지 대조하고 <b>작성완료</b>를 눌러 검증합니다. 작성완료는 제출이 아닙니다.`],``,"",`<p>A01을 비워 전 항목이 0이면 검증 오류가 날 수 있으니 실제 증빙과 입력값을 다시 확인하세요.</p>`),
            withholdingContext(13,"신고서 제출 전 마지막 검토",[`본인 자료의 귀속·지급연월과 세액을 확인한 뒤 정식으로 제출할 때만 <b>이에 동의합니다</b>를 선택합니다.`,`신고서를 제출할 담당자만 <b>신고서 제출하기</b>를 누릅니다.`]),
            ['신고 완료 후 위택스 이동·납부', '<p>신고를 제출한 뒤에는 신고내역에서 위택스로 이동해 <b>지방소득세를 먼저 신고·납부</b>합니다. 그 다음 홈택스에서 원천세(국세)를 납부합니다.</p><p><button type="button" class="ag-screen-action" data-ag-withholding-payment>원천세·지방소득세 납부 안내</button></p><p>일반적인 매월 신고는 지급월의 다음 달 10일까지입니다. 휴일·기한 연장·반기납부 등은 실제 신고 안내의 기한을 확인하세요.</p>'],
            ['위택스에서 지방소득세 특별징수', `<p>${link('https://www.wetax.go.kr','위택스')}의 <b>지방소득세 → 특별징수</b>에서 해당 국세 신고와 같은 귀속·지급연월 및 관할을 확인하세요.</p><dl class="ag-fields"><dt>⑦ 근로소득 · 인원</dt><dd>동일 신고의 해당 관할 근로소득 인원. A01만 있으면 확인한 A01 ④를 사용합니다.</dd><dt>⑦ 근로소득 · 과세표준</dt><dd>확정된 근로소득의 국세 원천징수 기준액. A01만 있는 신고라면 확인한 A01 ⑥입니다.</dd><dt>⑦ 근로소득 · 지방소득세</dt><dd>급여대장의 지방소득세 공제 합계. 국세 납부 총액에 일괄 비율을 곱하지 말고, 직원별 세액·가감세액·환급을 해당 신고와 대조하세요.</dd></dl>${screenPending('위택스 지방소득세 특별징수의 근로소득 입력칸')}<p>${link('https://www.law.go.kr/flDownload.do?bylClsCd=110202&flSeq=157508863&gubun=','지방소득세 특별징수 납부서')}</p><button type="button" class="ag-screen-action" data-ag-local-pay>한 관할 전체 신고값 보기</button><div role="status" data-ag-local-status></div>${fieldSlots(localPaySlots,'위택스 · 확인한 단일 관할 입력칸')}`],
            ['간이지급명세서·연간 지급명세서 확인', `<p>원천세 신고와 별도로 홈택스 <b>지급명세·자료·공익법인 → 일용·간이지급명세서</b>에서 <b>간이지급명세서(근로소득)</b>를 선택해 직원별 자료를 제출하세요. 상용근로소득은 2026년 지급분까지 반기별, 2027년 1월 지급분부터 월별 제출입니다. 일용·사업·기타소득은 각자 다른 제출 경로와 기한을 확인합니다.</p><p>연간 지급명세서도 해당 연도 안내와 제출 내역을 별도로 확인하세요. ${link('https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=239032&mi=40678','국세청 간이지급명세서 제출 안내')}</p>`],
            ['ERP에 납부 증빙과 실제 납부일 기록', '<p><b>전자결재 → 지출결의 → 원천세</b>에서 국세·지방세를 구분해 확인하고 신고서·납부서를 첨부하세요. 이미 납부했다면 선지출과 실제 납부일을 입력합니다. 결재 완료 후 회계의 <b>자동연동</b> 탭에서 <b>전자결재 연동 → 실행</b>을 눌러 전표를 반영합니다.</p><p>신고서 제출, 실제 납부, 결재 승인, 회계 반영은 서로 다른 단계입니다. 이전에 입력한 전표가 있는지도 확인해 중복 반영하지 마세요.</p>']
        ],
        vat: [
            ['홈택스 신고 대상 확인·장부 대조', `<p>홈택스 <b>부가가치세 신고 → 신고도움자료조회 → 예정고지 세액 조회</b>에서 예정신고·예정고지 여부를 먼저 확인합니다. 확정신고는 화면이 표시하는 거래 기간을 확인하고 이미 신고한 예정분을 다시 넣지 마세요.</p><p>공급일 기준 세금계산서·카드·현금영수증·기타 과세매출과 매입 증빙을 준비합니다. 아래 장부 기간은 홈택스와 같게 선택하세요.</p><div class="ag-loader"><label for="agVatYear">거래 연도</label><input id="agVatYear" type="number" min="2000" max="2099" step="1"><label for="agVatPeriod">거래 기간</label><select id="agVatPeriod"><option value="q1">1~3월</option><option value="q2">4~6월</option><option value="q3">7~9월</option><option value="q4">10~12월</option><option value="h1">1~6월</option><option value="h2">7~12월</option></select><button type="button" id="agVatLoad" class="btn btn-primary">장부 대조</button></div><div id="agVatResult" role="status">신고 대상 거래 기간을 선택하고 장부 대조를 누르세요.</div><p>${link(nts+'/nts/cm/cntnts/cntntsView.do?cntntsId=7693&mi=2225','국세청 부가가치세 신고·납부기한')}</p>`],
            ['카드 매입세액 공제 여부 확인', `${vatGuideShot('hometax-card-vat.jpg','홈택스 매입세액 공제 확인 검색 결과',1300,450,'홈택스 공개 메뉴 · 2026. 10. 8.')}<p>홈택스의 <b>계산서·영수증·카드 → 신용카드 매입 → 사업용신용카드 사용내역 → 매입세액 공제 확인/변경</b>을 엽니다. 상단 검색창에 <b>매입세액 공제 확인</b>을 입력해도 됩니다.</p><p>조회 기간을 선택하고 각 건의 공제·불공제를 확인합니다. 업무와 무관한 지출, 기업업무추진비, 비영업용 소형승용차 관련 등 공제 제한 거래는 제외합니다. 면세 거래에는 공제할 부가세가 없습니다.</p><p>취소분을 반영하고 같은 거래를 세금계산서와 카드로 중복 공제하지 마세요. 법인 명의 카드는 통상 별도 등록 없이 조회됩니다. 누락된 카드는 원자료를 확인합니다.</p>`],
            ['홈택스 부가가치세 정기신고 열기', `<p>${link('https://www.hometax.go.kr','홈택스')}의 <b>세금신고 → 부가가치세 신고 → 일반과세자 신고 → 정기신고</b>로 이동하세요. 조합의 사업자등록번호와 예정·확정 신고 기간을 확인합니다.</p><p>${link(nts+'/nts/na/ntt/selectNttInfo.do?mi=2409&nttSn=1353101','국세청 2026년 전자신고 화면 안내')}</p>`],
            ['과세표준 및 매출세액 작성', `${sourceGuide([['(1) 세금계산서 발급분','공급가액·세액','매출처별 세금계산서합계표'],['(3) 카드·현금영수증 발행분','취소·(1) 중복 제외 후 공급가액·세액','신용카드매출전표 등 발행금액 집계표'],['(4) 기타','위 칸에 포함하지 않은 과세 공급','공급일과 과세 여부가 확인된 원거래 증빙']])}<p>${link('https://www.law.go.kr/LSW/flDownload.do?flSeq=162624807','2026년 일반과세자 부가가치세 신고서·작성방법')}</p>`],
            ['매입세액과 불공제 반영', `<div class="ag-context-layout"><div>${vatGuideShot('nts-vat-20261005-references.png','현금영수증 매입세액 공제 확인 바로가기',752,153,vaultTitle+' · 현금영수증 바로가기')}${vatGuideShot('nts-vat-20261005-card-link.png','화물운전자 복지카드 매입세액 공제 확인 바로가기',752,73,vaultTitle+' · 복지카드 해당 시')}${vatGuideShot('nts-vat-20261005-popup.png','현금영수증 매입세액 공제 확인·변경',734,486,vaultTitle+' · 현금영수증 확인 창 예시')}<p>${link(vatEvidence,'국세청 원본')}</p></div><section id="agVatMap" tabindex="-1"><p>수령명세서에서 <b>매입세액 공제 확인</b>을 열고 신고 기간의 공제 여부를 확인합니다.</p>${sourceGuide([['(10) 일반매입 · (12) 고정자산매입','해당 공급가액·세액을 구분','매입처별 세금계산서합계표·취득명세'],['(44) 일반매입 · (45) 고정자산매입','공제 대상 카드 등 수령명세의 금액·세액','신용카드매출전표 등 수령명세서 · (15) 세부명세'],['(53) 공제받지 못할 매입세액','불공제 공급가액·세액','별지 제22호 불공제 명세 · (17) 세부명세']])}<p>같은 매입을 세금계산서와 카드에 두 번 넣지 마세요.</p>${vatReviewHtml('agVatPurchaseBox')}</section></div>`],
            ['제출·접수·납부 대조', '<p>예정고지·기납부·가산세와 최종 납부/환급액을 검토한 뒤 제출합니다. 홈택스의 신고내역에서 실제 접수번호를 확인하고 신고서와 부속명세를 보관하세요. 납부내역과 통장 출금을 대조한 뒤 ERP 전표에 실제 거래일과 증빙을 연결합니다.</p>']
        ],
        closing: [
            ['결산 연도 선택·자료 정리', '<p>회계 조회 연도를 결산할 연도로 바꾸고 미반영 결재와 미분류 거래, 증빙 누락을 정리합니다. 전년도 마감 자료를 확인하려면 그 연도를 선택하세요.</p><p>통장 잔액, 현금, 카드 미결제액, 매출채권, 대출·미지급금과 장부를 대조합니다. 연말 전후 거래는 거래일과 공급 시기가 올바른 연도에 기록됐는지 확인합니다.</p>'],
            ['재고·자산·부채 확인', '<p><b>자산·재고</b> 탭에서 실제 보유 수량과 원가, 미입고 주문을 확인합니다. 검수되지 않은 물량을 보유 재고로 잘못 넣지 마세요. 판매·무료 사용·불량·폐기 내역도 대조합니다.</p><p>발전소 등 고정자산과 감가상각, 선급·미수·미지급, 선수수익, 출자금 반환채무를 확인합니다. 필요한 조정 전표는 근거를 남겨 등록합니다.</p>'],
            ['결산보고서 생성·확인', '<p>회계 화면 상단에서 연도를 선택한 뒤 <b>결산 보고서 생성</b>을 누르세요. 재무상태표·손익계산서·이익잉여금처분계산서의 자산과 부채·자본 합계, 당기손익과 잉여금 연결을 검토합니다.</p><p>법정·임의 적립금과 배당·결손금 처리는 해당 조합의 유형, 정관, 총회 의결에 맞춥니다. 일반협동조합과 사회적협동조합의 기준을 혼용하지 마세요. ERP의 법인세 계산은 실제 세무조정을 대신하지 않습니다.</p>'],
            ['감사 검토·총회 자료 연결', '<p>확인한 결산보고서를 감사에게 제공하고 <b>회의 꾸러미 → 감사보고서</b>에서 검토와 전자서명을 요청합니다. 정기총회 자료에는 승인 대상 결산 연도를 선택해 확정 자료를 연결하세요.</p><p>수정이 필요하면 먼저 장부와 결산 자료를 바로잡고 감사·의결 절차에 맞춰 다시 확인합니다. 서명한 보고서의 내용을 임의로 바꾸지 마세요.</p>'],
            ['법인세·법인지방소득세 신고', `<p>회계사무실에 맡기면 결산보고서, 장부, 증빙과 조정 근거를 전달하세요. 직접 신고하는 경우 홈택스 <b>세금신고 → 법인세 → 신고도움 서비스</b>에서 신고 자료를 확인하고 신고서·세무조정을 준비합니다.</p><p>일반적인 법인세 신고는 사업연도 종료월 말일부터 3개월 이내입니다. 법인지방소득세는 별도 신고이며, 실제 적용 기한과 대상은 국세청·위택스에서 확인하세요.</p><p>${link('https://g.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7970&mi=2374','국세청 법인세 신고 안내·공식 영상')} · ${link('https://www.wetax.go.kr','위택스')}</p>`],
            ['마감·보관', '<p>결산 검토와 필요한 수정을 반영한 뒤 <b>자동연동 → 연말결산(손익마감) → 실행</b>에서 연도와 마감 금액을 확인합니다. 최종 신고 후 추가 조정이 필요하면 기존 마감·재개방 절차를 이용하고 변경 근거를 남기세요.</p><p>최종 장부, 재무제표, 신고서·접수증과 증빙을 함께 보관합니다. ERP 마감은 홈택스 신고 완료나 총회 승인 그 자체가 아닙니다.</p>']
        ]
    };
    // The same month and verified ledger rows as the statement CSV. Retain totals only.
    async function feeTotals(client,month,signal) {
        try {
            const {data,error}=await withSignal(client.rpc('erp_instructor_statement',{
                p_year:Number(month.slice(0,4)),p_month:Number(month.slice(5)),p_summary:false
            }),signal);
            if(error||!Array.isArray(data?.rows)||!Array.isArray(data.review))throw Error('FEES');
            const totals=new Map();
            let national=0,local=0;
            for(const x of data.rows){
                const label=host.ServiceIncomeTax.label(x.rate).split(' ')[0];
                const gross=amount(x.gross),n=amount(x.national_tax),l=amount(x.local_tax),net=amount(x.net);
                if(!label||!x.paid_on?.startsWith(month+'-')||!['open','done','none'].includes(x.claim)
                    || gross!==sum(net,sum(n,l))||Math.min(net,n,l)<0||gross<=0)throw Error('FEES');
                const t=totals.get(label)||{label,gross:0,national:0,local:0,pending:0,unclaimed:0};
                if(x.claim==='open')t.pending=sum(t.pending,sum(n,l));
                if(x.claim==='none')t.unclaimed=sum(t.unclaimed,sum(n,l));
                t.gross=sum(t.gross,gross);t.national=sum(t.national,n);t.local=sum(t.local,l);
                totals.set(label,t);
                if(x.claim==='done'){national=sum(national,n);local=sum(local,l);}
            }
            return {groups:[...totals.values()],national,local,review:data.review.length};
        }catch(e){if(signal?.aborted)throw e;return {failed:true};}
    }
    async function retirementFiling(client,coopId,month,signal){
        try{
            const {data,error}=await withSignal(client.rpc('erp_retirement_filing',{p_month:month}),signal);
            if(error||data?.coop!==coopId||data.month!==month||!Array.isArray(data.groups)
             ||![data.review,data.institution].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error('RETIRE_READ');
            const seen=new Set();
            for(const g of data.groups){
                if(!['direct','irp'].includes(g.method)||seen.has(g.method)||
                    ![g.n,g.gross,g.net,g.national,g.local,g.unclaimed,g.pending].every(n=>Number.isSafeInteger(n)&&n>=0)||
                    !g.n||!g.gross||g.gross!==g.net+g.national+g.local||g.pending+g.unclaimed>g.n||
                    (g.method==='irp'&&g.gross!==g.net))throw Error('RETIRE_TOTAL');
                seen.add(g.method);
            }
            return data;
        }catch(e){if(signal?.aborted)throw e;return {failed:true};}
    }
    async function loadFiling(client,coopId,month,signal,includeFees,includeRetirement=false) {
        period(month);
        const [model,fees,retirement]=await Promise.all([loadA01(client,coopId,month,signal),
            includeFees?feeTotals(client,month,signal):null,
            includeRetirement?retirementFiling(client,coopId,month,signal):null]);
        model.retirement=retirement;
        if(retirement?.failed)model.notes.push('퇴직급여 지급 내역을 확인하지 못했습니다. 다시 조회해 주세요.');
        if(retirement?.review)model.notes.push('정정 확인 필요 · 지급 전표가 달라진 퇴직소득 원천세 결재 '+retirement.review+'건은 합계에서 제외했습니다.');
        model.fees=fees;
        if(fees?.failed)model.notes.push('강사비 지급 내역을 확인하지 못했습니다. 다시 조회해 주세요.');
        else if(fees){
            if(fees.review)model.notes.push('정정 확인 필요 · 강사비 지급 '+fees.review+'건은 지급 합계에서 제외했습니다.');
            const done=model.confirmed.reduce((t,v)=>[sum(t[0],v.fee),sum(t[1],v.feeLocal)],[0,0]);
            if(fees.national!==done[0]||fees.local!==done[1]){
                model.notes.push('정정 확인 필요 · 강사비 지급 전표와 원천세 완료 결재가 일치하지 않습니다.');
                for(const x of model.confirmed)if(x.fee||x.feeLocal)x.stale=true;
            }
        }
        return model;
    }
    function otherIncome(model,local=false) {
        const groups=model.fees?.groups||[];
        const amounts=groups.map(g=>'<p><b>강사비 · '+g.label+'</b> '+(local?'':'총지급 '+money(g.gross)+' · ')+
            '소득세 '+money(g.national)+' · 지방소득세 '+money(g.local)+
            (local?'':(g.pending?'<br>이 중 결재 진행 중 '+money(g.pending):'')+
            (g.unclaimed?'<br>이 중 미결재 '+money(g.unclaimed):''))+'</p>').join('');
        const rt=model.retirement;
        const retirement=rt?(rt.groups||[]).map(g=>'<p><b>퇴직소득 · '+(g.method==='irp'?'IRP 과세이연':'직접 지급')+'</b> '+g.n+'명 · 총지급 '+money(g.gross)+
            (g.method==='irp'?' · 현재 원천징수 없음':' · 퇴직소득세 '+money(g.national)+' · 지방소득세 '+money(g.local))+
            (g.pending?' · 결재 진행 중 '+g.pending+'건':'')+(g.unclaimed?' · 미결재 '+g.unclaimed+'건':'')+'</p>').join('')+
            (rt.institution?'<p>연금기관 납입 '+money(rt.institution)+' · 퇴직소득 합계 제외</p>':''):model.retirements?.length?'<p class="ag-notice">퇴직급여 지급 전표 '+model.retirements.length+
            '건 · 퇴직소득 원천징수영수증에서 소득세와 지방소득세를 별도로 확인해 주세요.</p>':'';
        const notes=(model.notes||[]).map(s=>'<p class="ag-notice">'+esc(s)+'</p>').join('');
        return amounts+retirement+notes;
    }
    function resultHtml(model) {
        const extra=otherIncome(model);
        const problem=model.warnings[0]||(!model.sources.length&&!extra&&!model.confirmed.length?'이 지급월의 급여 지급 전표를 확인해 주세요.':'');
        const confirmed=model.confirmed.length?'<div class="ag-confirmed"><strong>원천세 완료 결재 · 참고</strong>'+
            model.confirmed.map(t=>'<p>'+(t.stale?'정정 확인 필요 · ':'')+(t.payroll?(t.fee||t.feeLocal?'급여 + 강사비':'급여'):'강사비')+
                (model.confirmed.length>1?' · '+esc(t.title):'')+' · 국세 <b>'+money(t.national)+'</b> · 지방세 <b>'+money(t.local)+'</b></p>').join('')+'</div>':'';
        return (problem?'<p class="ag-notice">'+esc(problem)+'</p>':'')+extra+confirmed;
    }
    const withholdingPosition=(i,list)=>i<withholdingShots.length
        ?`홈택스 화면 ${i+1} / ${withholdingShots.length}`
        :`신고 후 ${i-withholdingShots.length+1} / ${list.length-withholdingShots.length}`;
    const flowLabels={withholding:'원천세 정기신고',vat:'부가가치세',closing:'연말결산',smarta:'법인세'};
    const flowPosition=(topic,i,list)=>topic==='withholding'?withholdingPosition(i,list):`${i+1} / ${list.length}`;
    function stepHtml(list,topic) {
        const base=topic==='withholding'?'agWithholding':'agGuide';
        const position=i=>flowPosition(topic,i,list);
        return `<section class="ag-guide-flow${topic==='withholding'?' ag-withholding-flow':''}" aria-label="${flowLabels[topic]} 순서"><header class="ag-flow-head"><div><p class="ag-flow-position" id="${base}Position">${position(0)}</p><h4 class="ag-flow-title" id="${base}Title" tabindex="-1">${esc(list[0][0])}</h4></div><label class="ag-flow-picker" for="${base}Select">단계 바로가기<select id="${base}Select">${list.map(([title],i)=>`<option value="${i}">${position(i)} · ${esc(title)}</option>`).join('')}</select></label></header><div class="ag-flow-body">${list.map(([title,html],i)=>`<div data-ag-flow-panel data-ag-flow-heading="${esc(title)}"${i?' hidden':''}>${html}</div>`).join('')}</div><nav class="ag-flow-nav" aria-label="${flowLabels[topic]} 단계 이동"><button type="button" data-ag-flow-move="-1" disabled>이전</button><button type="button" data-ag-flow-move="1">다음</button></nav></section>`;
    }
    function bindStepFlow(container,topic,active) {
        const doc=container.ownerDocument;
        const panels=[...container.querySelectorAll('[data-ag-flow-panel]')];
        for(const panel of panels){
            if(topic==='withholding')continue;
            const figures=[...panel.children].filter(el=>el.matches('figure.ag-screen-inline'));
            if(!figures.length)continue;
            const layout=doc.createElement('div'),media=doc.createElement('div'),copy=doc.createElement('div');
            layout.className='ag-context-layout';
            media.append(...figures);copy.append(...panel.childNodes);
            layout.append(media,copy);panel.append(layout);
        }
        for(const img of container.querySelectorAll('img[data-ag-src]')){
            img.addEventListener('error',()=>{
                const shot=img.closest('figure'),fallback=shot.nextElementSibling;
                if(fallback?.matches('[data-ag-capture-fallback]')){shot.hidden=true;fallback.hidden=false;}
                else{
                    img.hidden=true;
                    const button=shot.querySelector('[data-ag-screen-open]');if(button)button.hidden=true;
                    const text=doc.createElement('span');text.textContent='화면을 불러오지 못했습니다.';
                    shot.querySelector('figcaption')?.append(' · ',text);
                }
            },{once:true});
        }
        const body=container.querySelector('.ag-flow-body');
        const title=container.querySelector('.ag-flow-title'), position=container.querySelector('.ag-flow-position');
        const select=container.querySelector('.ag-flow-picker select');
        const list=panels.map(panel=>panel.dataset.agFlowHeading);
        const prev=container.querySelector('[data-ag-flow-move="-1"]'), next=container.querySelector('[data-ag-flow-move="1"]');
        let index=0;
        function showImages(panel) {
            for(const image of panel.querySelectorAll('img[data-ag-src]')){
                image.src=image.dataset.agSrc;image.removeAttribute('data-ag-src');
            }
        }
        showImages(panels[0]);
        function move(target,origin,heading) {
            if(!active()||!container.isConnected||!Number.isInteger(target)||target===index||!panels[target])return;
            const focused=doc.activeElement===origin;
            const inOldPanel=panels[index].contains(doc.activeElement);
            panels[index].hidden=true;index=target;panels[index].hidden=false;
            body.scrollTop=0;
            showImages(panels[index]);
            position.textContent=flowPosition(topic,index,list);title.textContent=list[index];select.value=String(index);
            prev.disabled=index===0;next.disabled=index===list.length-1;
            if(origin&&(inOldPanel||heading&&(focused||doc.activeElement===doc.body))){
                title.focus({preventScroll:true});title.scrollIntoView?.({block:'nearest'});
            }
        }
        select.addEventListener('change',()=>move(Number(select.value),select,false));
        container.addEventListener('keydown',event=>{
            if(event.key==='Enter'&&event.repeat&&!event.isComposing&&event.target.closest('[data-ag-flow-move],[data-ag-jump],[data-ag-pay-inline]'))event.preventDefault();
        });
        container.addEventListener('click',event=>{
            const button=event.target.closest('[data-ag-flow-move]');
            if(!button||button.disabled)return;
            move(index+Number(button.dataset.agFlowMove),button,true);
        });
        return target=>{
            if(!active()||!container.isConnected)return false;
            const to=panels.indexOf(target.closest('[data-ag-flow-panel]'));
            if(to<0)return false;
            move(to,null,false);
            return index===to;
        };
    }
    function bindRead({input,extra,button,out,active,load,render,error,loading,changed,timeout=12000,onReset=()=>{},onResult}) {
        let pending=null;
        const label=button.textContent;
        const setIdle=()=>{button.disabled=false;button.textContent=label;};
        function clear(note) {
            const job=pending;pending=null;
            if (job) {host.clearTimeout(job.timer);job.cancel?.();job.controller.abort();}
            setIdle();out.textContent=note||changed;onReset();
        }
        function refreshSelection(){clear(changed);}
        input.addEventListener('input',refreshSelection);
        extra?.addEventListener('change',refreshSelection);
        button.addEventListener('click',async()=>{
            if (pending||!active()) return;
            const controller=new host.AbortController(),job={controller},value=input.value,more=extra?.value;
            pending=job;button.disabled=true;button.textContent='불러오는 중…';out.textContent=loading;onReset();
            const match=()=>pending===job&&active()&&out.isConnected&&(!onResult||input.value===value&&extra?.value===more);
            try {
                const limit=new Promise((_,reject)=>{
                    job.cancel=()=>reject(new Error('READ_CANCELLED'));
                    job.timer=host.setTimeout(()=>{reject(new Error('READ_TIMEOUT'));controller.abort();},timeout);
                });
                const model=await Promise.race([load(value,more,controller.signal),limit]);
                if(match()){out.innerHTML=render(model);onResult?.(model);}
            } catch (e) {if(match())out.textContent=error(e);}
            finally {
                host.clearTimeout(job.timer);
                if (pending===job) {pending=null;setIdle();}
            }
        });
        return {clear};
    }
    function mount({root, client, coopId, active=()=>true, initialVat='', includeFees=false, includeRetirement=false, openWithholdingPayment}) {
        if (!root || root.dataset.mounted === '1') return null;
        root.dataset.mounted='1';
        root.innerHTML = `<header class="ag-heading"><div><p class="ag-eyebrow">회계 실무 안내</p><h3>신고·결산 매뉴얼</h3><p class="ag-intro" data-ag-intro></p></div><p class="ag-field-source">공식 서식 확인: 2026. 11. 19.</p></header><div class="ag-topics" role="group" aria-label="회계 안내 선택"><button type="button" data-topic="withholding" aria-pressed="true">원천세</button><button type="button" data-topic="vat" aria-pressed="false">부가가치세</button><button type="button" data-topic="closing" aria-pressed="false">연말결산</button><button type="button" data-topic="smarta" aria-pressed="false">법인세</button></div><div id="agSteps"></div>`;
        const introductions={withholding:'지급월별 원천세 확인부터 신고와 증빙 정리까지',vat:'부가가치세 신고 순서, 법인카드 공제 확인, 부가세의 기본 개념',closing:'장부와 결산보고서를 대조하고 마감 자료를 정리하는 순서',smarta:'결산 자료를 준비하고 Smart A에서 법인세 신고를 확인하는 순서'};
        let selected='', read=null, payroll=null, loadSmarta=null, visit=0, revealStep=null, selectVat=null, resumeVat=null;
        const choices=root.querySelector('#agSteps'), remembered=new Map();
        const liveCopies=new WeakMap();
        function putValues(ids,values={},current=()=>false) {
            for(const id of ids){
                const slot=choices.querySelector(`#ag-slot-${id}`);if(!slot)continue;
                const out=slot.querySelector('output'),empty=slot.querySelector('[data-ag-empty]'),b=slot.querySelector('[data-ag-live-copy]');
                const val=values[id],ok=current()&&(typeof val==='number'?Number.isSafeInteger(val):typeof val==='string'&&!!val.trim());
                out.textContent=ok?(typeof val==='number'?val.toLocaleString('ko-KR'):val):'';
                for(const node of root.querySelectorAll(`[data-ag-shot-value="${id}"]`)){
                    const text=out.textContent;
                    node.textContent=text;
                    if(text.length*10>Number(node.dataset.agValueWidth)){
                        node.setAttribute('textLength',node.dataset.agValueWidth);
                        node.setAttribute('lengthAdjust','spacingAndGlyphs');
                    }else{
                        node.removeAttribute('textLength');node.removeAttribute('lengthAdjust');
                    }
                }
                empty.hidden=ok;b.hidden=!ok;b.disabled=!ok;b.textContent='복사';
                liveCopies.set(b,ok?{value:String(val),current}:null);
            }
        }
        const payrollIds=[...payPeriodSlots,...a01Slots,...localPaySlots].map(r=>r[0]);
        const resetPayroll=()=>{
            payroll=null;putValues(payrollIds);
            const notice=choices.querySelector('#agA01GrossNotice');if(notice)notice.hidden=true;
            const toggle=choices.querySelector('[data-ag-pay-inline][aria-expanded="false"]');if(toggle)toggle.textContent='ERP 값 확인';
            const localNote=choices.querySelector('[data-ag-local-status]');if(localNote)localNote.textContent='';
        };
        const payrollCurrent=model=>active()&&selected==='withholding'&&model&&payroll===model&&choices.querySelector('#agPaymentMonth')?.value===model.month;
        const showPayValues=(model,local=false)=>{
            const rows=buildWithholdingFields(model),ids=payrollIds.slice(0,local?8:5);
            putValues(payrollIds,rows?Object.fromEntries(ids.map((k,i)=>[k,rows[i][1]])):{},()=>payrollCurrent(model));
            const notice=choices.querySelector('#agA01GrossNotice');if(notice)notice.hidden=!rows||rows[3][1]!==null;
        };
        const viewer=root.ownerDocument.createElement('dialog');
        viewer.className='ag-screen-dialog';viewer.setAttribute('aria-labelledby','agScreenTitle');
        viewer.innerHTML='<div class="ag-screen-head"><h4 id="agScreenTitle">매뉴얼 화면</h4><button type="button" data-ag-screen-size aria-pressed="false">원래 크기</button><button type="button" data-ag-screen-close>닫기</button><p class="ag-context-scroll-hint" hidden>화면을 밀어 다른 부분도 확인할 수 있습니다.</p></div><div class="ag-screen-viewport" tabindex="0" aria-label="확대 이미지 영역"><img alt=""><div class="ag-context-view" hidden></div></div>';
        root.append(viewer);
        const photo=viewer.querySelector('img'),scroll=viewer.querySelector('.ag-screen-viewport');
        const contextPreview=viewer.querySelector('.ag-context-view');
        const size=viewer.querySelector('[data-ag-screen-size]'),dismiss=viewer.querySelector('[data-ag-screen-close]');
        const hint=viewer.querySelector('.ag-context-scroll-hint');
        const zoom=inFullSize=>{
            size.setAttribute('aria-pressed',String(inFullSize));size.textContent=inFullSize?'창에 맞추기':'원래 크기';
            scroll.classList.toggle('ag-screen-actual',inFullSize);scroll.scrollTop=0;scroll.scrollLeft=0;
            hint.hidden=true;
            const first=inFullSize&&!contextPreview.hidden&&contextPreview.querySelector('.ag-context-annotations rect');
            if(first){
                hint.hidden=scroll.scrollWidth<=scroll.clientWidth&&scroll.scrollHeight<=scroll.clientHeight;
                const view=scroll.getBoundingClientRect(), mark=first.getBoundingClientRect();
                const annotatedAmounts=contextPreview.querySelectorAll('[data-ag-shot-value]').length;
                const last=annotatedAmounts?contextPreview.querySelectorAll('.ag-context-annotations rect')[annotatedAmounts-1]:first;
                const groupWidth=last.getBoundingClientRect().right-mark.left;
                const focusWidth=groupWidth<=scroll.clientWidth?groupWidth:mark.width;
                scroll.scrollLeft=mark.left-view.left-(scroll.clientWidth-focusWidth)/2;
                scroll.scrollTop=mark.top-view.top-(scroll.clientHeight-mark.height)/2;
            }
        };
        size.addEventListener('click',()=>zoom(size.getAttribute('aria-pressed')!=='true'));
        dismiss.addEventListener('click',()=>viewer.close());
        viewer.addEventListener('close',()=>{if(!viewer.open){photo.removeAttribute('src');photo.alt='';contextPreview.hidden=true;contextPreview.replaceChildren();photo.hidden=false;}});
        const reviewInput=(box,id)=>box.querySelector(`[data-ag-input="${id}"]`);
        function bindVatPurchaseDraft(box,year,period) {
            if(!box)return;
            const fields=['box','supply','tax'].map(id=>reviewInput(box,id));
            const drafts=new Map();
            const getScope=()=>/^20\d{2}$/.test(year.value)&&Object.hasOwn(vatPeriods,period.value)?`${year.value}:${period.value}`:'';
            let scope=getScope();
            function changeScope(){
                const next=getScope();
                if(next===scope)return;
                if(scope)drafts.set(scope,fields.map(field=>field.value));
                scope=next;
                const saved=drafts.get(scope)||['','',''];
                fields[0].value=saved[0];
                // Invalidate confirmation and keep the evidence label in sync.
                fields[0].dispatchEvent(new host.Event('input',{bubbles:true}));
                fields.slice(1).forEach((field,index)=>{field.value=saved[index+1];});
            }
            year.addEventListener('input',changeScope);
            period.addEventListener('change',changeScope);
        }
        const changedReview=event=>{
            const input=event.target;
            if(input.matches('[data-ag-standard-confirm]')){
                input.closest('.ag-standard').querySelectorAll('[data-ag-standard-copy]').forEach(button=>{button.hidden=!input.checked;button.textContent='복사';});
                return;
            }
            const box=input.closest('[data-ag-review]');
            if(!box||!input.dataset.agInput)return;
            box.querySelector('[data-ag-output]').replaceChildren();
            if(!['checked','localScope'].includes(input.dataset.agInput)){
                reviewInput(box,'checked').checked=false;
                const jurisdiction=reviewInput(box,'localScope');if(jurisdiction)jurisdiction.checked=false;
            }
            if(input.dataset.agInput==='box'){
                reviewInput(box,'supply').value='';reviewInput(box,'tax').value='';
                box.querySelector('[data-ag-source]').textContent=Object.hasOwn(vatFields,input.value)?vatFields[input.value][1]:'칸을 고르면 확인할 증빙을 보여줍니다.';
            }
        };
        choices.addEventListener('input',changedReview);
        const generic=e=>e?.message==='READ_TIMEOUT'?'조회가 지연되고 있습니다. 같은 버튼을 눌러 다시 확인하세요.':'자료를 불러오지 못했습니다. 열람 권한을 확인하고 다시 불러오세요.';
        const rememberInputs=(topic,restore=false)=>{
            const inputs=[...choices.querySelectorAll('.ag-loader input,.ag-loader select')];
            if(restore&&remembered.has(topic))inputs.forEach((el,i)=>{el.value=remembered.get(topic)[i];});
            else if(!restore&&inputs.length)remembered.set(topic,inputs.map(el=>el.value));
        };
        function leave() { if(viewer.open)viewer.close();read?.clear(selected==='withholding'?'':'자료를 보려면 다시 불러오세요.');resetPayroll(); }
        const shown=()=>{if(selected==='withholding'&&root.ownerDocument.visibilityState==='hidden')leave();};
        root.ownerDocument.addEventListener('visibilitychange',shown);
        const draw = (topic, vatEntry='filing') => {
            if (topic===selected || !active()) return;
            if(selected)rememberInputs(selected);
            leave();read=null;loadSmarta=null;revealStep=null;selectVat=null;resumeVat=null;selected=topic;
            const turn=++visit;
            root.querySelector('[data-ag-intro]').textContent=introductions[topic];
            root.querySelectorAll('[data-topic]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.topic===topic)));
            const current=()=>visit===turn&&selected===topic&&active()&&root.isConnected;
            let vatSection='filing';
            if (topic==='smarta') {
                let pending=false;
                const render=()=>{
                    if(!current()||read)return;
                    read=host.CoopSmartaGuide.mount({root:choices,client,coopId,active:current,bindRead,stepHtml:list=>stepHtml(list,topic),generic});
                    revealStep=bindStepFlow(choices.querySelector('.ag-guide-flow'),topic,current);
                    rememberInputs(topic,true);
                };
                loadSmarta=async()=>{
                    if(!current()||read||pending)return;
                    pending=true;
                    try{
                        if(!host.CoopSmartaGuide){
                            choices.textContent='법인세 안내를 불러오는 중…';
                            await host.ErpWorkflowAssets.load('smartaGuide');
                        }
                        render();
                    }catch(_){
                        if(!current())return;
                        choices.textContent='법인세 안내를 불러오지 못했습니다. ';
                        const retry=choices.ownerDocument.createElement('button');
                        retry.type='button';retry.className='ag-screen-action';retry.textContent='다시 확인';
                        retry.onclick=loadSmarta;choices.append(retry);
                    }finally{pending=false;}
                };
                loadSmarta();
            } else {
                const content=stepHtml(steps[topic],topic);
                choices.innerHTML=topic==='vat'
                    ? `<div class="ag-vat-topics" role="group" aria-label="부가가치세 안내 선택"><button type="button" data-ag-vat-section="filing" aria-pressed="true">신고 안내</button><button type="button" data-ag-vat-section="card" aria-pressed="false">법인카드 공제 확인</button><button type="button" data-ag-vat-section="basics" aria-pressed="false">부가세 설명</button></div><div data-ag-vat-filing>${content}</div><div data-ag-vat-reading hidden></div>`
                    : content;
                revealStep=bindStepFlow(choices.querySelector('.ag-guide-flow'),topic,current);
                const q=s=>choices.querySelector(s);
                if (topic==='withholding') {
                    const paymentGuide=q('[data-ag-withholding-payment]');
                    paymentGuide.hidden=typeof openWithholdingPayment!=='function';
                    paymentGuide.addEventListener('click',()=>{
                        if(current()&&!paymentGuide.closest('[data-ag-flow-panel]')?.hidden)void openWithholdingPayment?.(paymentGuide);
                    });
                    const input=q('#agPaymentMonth');
                    const loadButton=q('#agLoad');
                    const inPlace=q('[data-ag-pay-inline-host]'), toggle=q('[data-ag-pay-inline]');
                    const setOpen=open=>{
                        inPlace.hidden=!open;
                        toggle.setAttribute('aria-expanded',String(open));toggle.textContent=open?'지급월·결재 접기':payroll?'지급월·결재 보기':'ERP 값 확인';
                    };
                    toggle.addEventListener('click',()=>{
                        if(!current()||toggle.closest('[data-ag-flow-panel]').hidden)return;
                        const open=inPlace.hidden;setOpen(open);
                        if(open&&!payroll&&input.value&&!loadButton.disabled)loadButton.click();
                    });
                    input.value=previousMonth();
                    read=bindRead({input,button:loadButton,out:q('#agResult'),active:current,load:(m,_,s)=>loadFiling(client,coopId,m,s,includeFees,includeRetirement),render:resultHtml,onReset:resetPayroll,
                        onResult:model=>{payroll=model;showPayValues(model);if(inPlace.hidden)setOpen(false);},
                        loading:'불러오는 중…', changed:'',
                        error:e=>e.message==='MONTH_REQUIRED'?'지급월을 선택해 주세요.':e.message==='RESULT_TOO_LARGE'?'조회 범위를 확인해 주세요.':generic(e)});
                } else if(topic==='vat') {
                    const input=q('#agVatYear'),extra=q('#agVatPeriod'),recent=previousMonth();
                    input.value=recent.slice(0,4);extra.value=Number(recent.slice(5))<=6?'h1':'h2';
                    read=bindRead({input,extra,button:q('#agVatLoad'),out:q('#agVatResult'),active:()=>current()&&vatSection==='filing',load:(y,p,s)=>loadVat(client,coopId,y,p,s),render:vatResult,
                        loading:'선택한 기간의 세금 계정을 확인하고 있습니다.', changed:'선택한 기간의 장부를 대조하세요.',
                        error:e=>e.message==='VAT_PERIOD_REQUIRED'?'거래 연도와 기간을 확인하세요.':e.message==='RESULT_TOO_LARGE'?'전표가 많습니다. 기간을 분기로 좁히거나 장부에서 직접 대조하세요.':generic(e)});
                    const filing=q('[data-ag-vat-filing]'), reading=q('[data-ag-vat-reading]');
                    const buttons=[...choices.querySelectorAll('[data-ag-vat-section]')];
                    let pending=false, rendered='', jump='';
                    const onReading=()=>current()&&vatSection!=='filing';
                    function reveal() {
                        const target=jump&&reading.querySelector('#'+jump);
                        if(!target)return;
                        jump='';
                        target.focus({preventScroll:true});
                        target.scrollIntoView?.({block:'start'});
                    }
                    function renderVat() {
                        if(!onReading())return false;
                        const markup=host.CoopVatCardContent?.[vatSection];
                        if(typeof markup!=='string')return false;
                        if(rendered!==vatSection){
                            reading.innerHTML=markup;
                            rendered=vatSection;
                        }
                        reveal();return true;
                    }
                    async function loadVatReading() {
                        if(!onReading()||renderVat()||pending)return;
                        pending=true;
                        reading.textContent='안내를 불러오는 중입니다.';
                        try {
                            await host.ErpWorkflowAssets.load('vatCardContent');
                            renderVat();
                        } catch (_) {
                            if(!onReading())return;
                            reading.textContent='안내를 불러오지 못했습니다. ';
                            const retry=reading.ownerDocument.createElement('button');
                            retry.type='button';retry.className='ag-screen-action';retry.textContent='다시 불러오기';
                            retry.onclick=loadVatReading;reading.append(retry);
                        } finally {pending=false;}
                    }
                    resumeVat=loadVatReading;
                    selectVat=(section,target='')=>{
                        if(!current()||!['filing','card','basics'].includes(section))return;
                        if(vatSection==='filing'&&section!=='filing')read.clear('선택한 기간의 장부를 대조하세요.');
                        if(viewer.open)viewer.close();
                        vatSection=section;jump=target;
                        filing.hidden=section!=='filing';reading.hidden=section==='filing';
                        buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.agVatSection===section)));
                        if(section!=='filing')loadVatReading();
                    };
                }
            }
            rememberInputs(topic,true);
            if(topic==='vat'){
                bindVatPurchaseDraft(choices.querySelector('#agVatMap [data-ag-review="vat"]'),
                    choices.querySelector('#agVatYear'),choices.querySelector('#agVatPeriod'));
                if(vatEntry!=='filing')selectVat(vatEntry);
            }
        };
        function moveTopicFocus(event){
            if(!active()||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||
                !['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
            const item=event.target.closest('[data-topic],[data-ag-vat-section]');
            if(!item||!root.contains(item))return;
            const buttons=[...item.parentElement.querySelectorAll('button')],i=buttons.indexOf(item);
            const target=event.key==='Home'?0:event.key==='End'?buttons.length-1:
                (i+(event.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;
            event.preventDefault();event.stopPropagation();
            buttons[target].focus();buttons[target].click();
        }
        root.addEventListener('keydown',moveTopicFocus);
        root.onclick=async event=>{
            if (!active()) {if(selected==='withholding')leave();return;}
            const vatButton=event.target.closest('[data-ag-vat-section]');
            if(vatButton&&choices.contains(vatButton)){selectVat?.(vatButton.dataset.agVatSection);return;}
            const jump=event.target.closest('[data-ag-vat-jump]');
            if(jump&&choices.contains(jump)&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey){
                const id=jump.hash.slice(1);
                if(/^ag-vat-(lookup|review|change)$/.test(id)){event.preventDefault();selectVat?.('card',id);return;}
            }
            const enlarge=event.target.closest('[data-ag-screen-open]');
            if(enlarge&&choices.contains(enlarge)&&!viewer.open&&!enlarge.closest('[data-ag-flow-panel]')?.hidden){
                const figure=enlarge.closest('figure');
                const picture=figure&&!figure.hidden?figure.querySelector('img'):null;
                const onDemand=picture?.dataset.agVatImage;
                if(picture&&(onDemand||picture.getAttribute('src')&&!picture.hidden)){
                    const map=figure.querySelector('.ag-context-map');
                    contextPreview.replaceChildren();
                    contextPreview.hidden=!map;photo.hidden=Boolean(map);
                    viewer.querySelector('#agScreenTitle').textContent=picture.alt;
                    if(map){
                        const preview=map.cloneNode(true);
                        preview.querySelector('img').loading='eager';
                        contextPreview.append(preview);photo.removeAttribute('src');
                    }else{photo.src=onDemand||picture.src;photo.alt=picture.alt;}
                    zoom(false);
                    viewer.showModal();dismiss.focus({preventScroll:true});
                }
                return;
            }
            const tab=event.target.closest('[data-topic]');
            if(tab&&root.contains(tab)){draw(tab.dataset.topic);return;}
            const localButton=event.target.closest('[data-ag-local-pay]');
            if(localButton&&choices.contains(localButton)&&!localButton.closest('[data-ag-flow-panel]')?.hidden){
                if(payrollCurrent(payroll)){
                    const filled=buildWithholdingFields(payroll);
                    if(filled)showPayValues(payroll,true);
                    const extra=otherIncome(payroll,true);
                    localButton.nextElementSibling.innerHTML=(filled?'':'근로소득은 6페이지에서 지급 내역을 확인해 주세요.')+extra;
                }else localButton.nextElementSibling.textContent='6페이지에서 ERP 값을 불러오세요.';
                return;
            }
            const verify=event.target.closest('[data-ag-confirm]');
            if(verify&&choices.contains(verify)){
                const box=verify.closest('[data-ag-review]'),out=box.querySelector('[data-ag-output]');
                if(box.closest('[data-ag-flow-panel]')?.hidden||box.closest('[data-ag-pay-inline-host]')?.hidden)return;
                if(!reviewInput(box,'checked').checked){out.textContent='증빙을 대조한 뒤 확인란에 체크해 주세요.';return;}
                const boxNo=reviewInput(box,'box').value;
                const f=buildVatFields(boxNo,reviewInput(box,'supply').value,reviewInput(box,'tax').value);
                if(f){
                    out.innerHTML=reviewedRows(f);
                }else out.textContent='신고 칸을 고르고 증빙의 0 이상 원 단위 금액 두 개를 입력해 주세요. 차감·환급 등 음수 신고는 공식 명세에서 직접 확인하세요.';
                return;
            }
            const b=event.target.closest('[data-copy],[data-ag-live-copy]');if(!b||b.hidden||b.disabled||!choices.contains(b)||b.dataset.copying||b.closest('[data-ag-flow-panel]')?.hidden)return;
            const entry=liveCopies.get(b);
            if(b.hasAttribute('data-ag-live-copy')&&(!entry||!entry.current()))return;
            const topic=selected;b.dataset.copying='1';
            const current=()=>active()&&selected===topic&&!b.hidden&&b.isConnected&&choices.contains(b)&&!b.closest('[data-ag-flow-panel]')?.hidden&&(!entry||liveCopies.get(b)===entry&&entry.current());
            try {await host.navigator.clipboard.writeText(entry?entry.value:b.dataset.copy);if(current())b.textContent='복사됨';}
            catch(_){if(current())b.textContent='복사 실패';}
            finally{delete b.dataset.copying;}
        };
        if(['card','basics'].includes(initialVat))draw('vat',initialVat);else draw('withholding');
        return {leave,resume(){loadSmarta?.();resumeVat?.();},destroy(){leave();root.onclick=null;root.removeEventListener('keydown',moveTopicFocus);choices.removeEventListener('input',changedReview);root.ownerDocument.removeEventListener('visibilitychange',shown);delete root.dataset.mounted;root.replaceChildren();}};
    }
    const api={version:'1.4.19',mount,load,loadA01,loadFiling,analyze,period,previousMonth,resultHtml,vatPeriod,analyzeVat,loadVat,vatResult,bindRead,buildWithholdingFields,buildVatFields,enteredWon};
    if (typeof module !== 'undefined' && module.exports) module.exports=api;
    if (host) host.CoopAccountingGuide=api;
})(typeof window !== 'undefined' ? window : null);
