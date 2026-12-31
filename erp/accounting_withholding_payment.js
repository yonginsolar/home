(function () {
    'use strict';
    let active = null;
    const validDate = value => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
        const parsed = new Date(`${value}T00:00:00Z`);
        return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
    };
    const submissionDateFormat = new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'
    });
    function submissionDate(value) {
        if (typeof value !== 'string') return '';
        if (validDate(value)) return value;
        if (!validDate(value.slice(0, 10)) || !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return '';
        const submitted = new Date(value);
        return Number.isNaN(submitted.getTime()) ? '' : submissionDateFormat.format(submitted);
    }
    const canSplit = tax => Number(tax?.nationalAmount) > 0 && Number(tax?.localAmount) > 0;
    function dates(payment) {
        return payment?.split === true
            ? { nationalDate: payment.nationalDate || '', localDate: payment.localDate || '' }
            : { nationalDate: payment?.date || '', localDate: payment?.date || '' };
    }
    function dateSummary(payment) {
        const { nationalDate, localDate } = dates(payment);
        return nationalDate === localDate
            ? `실제 납부일 ${nationalDate}`
            : `국세 ${nationalDate} · 지방세 ${localDate}`;
    }
    function invalidDate(date, today, label) {
        if (!validDate(date)) return `${label}을 입력해 주세요.`;
        if (!validDate(today) || date > today) return `${label}은 오늘 이후로 입력할 수 없습니다.`;
        return '';
    }
    function validate(payment, today, tax) {
        if (payment?.confirmed !== true) return '납부 확인을 선택하지 않아 이번 연동에서 제외했습니다.';
        if (payment.split !== true) return invalidDate(payment.date, today, '실제 납부일');
        if (!canSplit(tax)) return '국세와 지방세 금액을 다시 확인해 주세요.';
        return invalidDate(payment.nationalDate, today, '국세 실제 납부일')
            || invalidDate(payment.localDate, today, '지방세 실제 납부일');
    }
    function signature(doc, tax) {
        return JSON.stringify([String(doc.coop_id || ''), String(doc.id), doc.status,
            Number(doc.amount), tax.paymentMonth, tax.salaryMonth, tax.filingMonth,
            tax.nationalAmount, tax.localAmount, Number(tax.instructorNational || 0), Number(tax.instructorLocal || 0)]);
    }
    async function readClosingPeriod(client, coopId, signal) {
        const query=client.from('ac_journal').select('Trans_ID').eq('coop_id',coopId).like('Trans_ID','CLOSE-%')
            .order('Trans_ID',{ascending:false}).limit(1);
        const {data,error}=await (signal&&typeof query.abortSignal==='function'?query.abortSignal(signal):query);
        if(error||!Array.isArray(data))throw Error('결산 마감 여부를 확인하지 못했습니다. 다시 시도해 주세요.');
        if(!data.length)return {year:''};
        const match=/^CLOSE-(\d{4})$/.exec(String(data[0]?.Trans_ID || ''));
        return match?{year:match[1]}:{message:'결산 마감 기록을 확인해 주세요.'};
    }
    function createPeriodChecker(client, coopId, run) {
        let read;
        return async date => {
            if(!coopId||!validDate(date))return '조합과 실제 납부일을 확인할 수 없습니다.';
            const work=signal=>readClosingPeriod(client,coopId,signal);
            read ||= run?run(work):(window.ERPReadDeadline?window.ERPReadDeadline.run(work):work())
                .catch(()=>({message:'결산 마감 여부를 확인하지 못했습니다. 다시 시도해 주세요.'}));
            const {year,message}=await read;
            if(message)return message;
            return year&&date<=`${year}-12-31`
                ?`${year}년까지 결산이 마감되어 이 날짜로 원천세를 연동할 수 없습니다. 열린 회계기간의 처리 방법을 확인해 주세요.`:'';
        };
    }
    const periodError=(client,coopId,date)=>createPeriodChecker(client,coopId)(date);
    function element(tag, className, text) {
        const el = document.createElement(tag);
        if (className) el.className = className;
        if (text) el.textContent = text;
        return el;
    }
    // Keep the body scrollable, but let the whole card scroll when its fixed controls cannot fit.
    function fitDialog(root, form, body, footer) {
        if (!root.querySelector || !window.addEventListener) return;
        const box = root.querySelector('.modal-dialog'), content = root.querySelector('.modal-content');
        const header = root.querySelector('.modal-header');
        function fit() {
            if (!root.classList.contains('show')) return;
            const whole = header.scrollHeight + footer.scrollHeight + 100 > box.clientHeight;
            content.style.display = whole ? 'block' : 'flex';
            content.style.overflowY = whole ? 'auto' : 'hidden';
            form.style.display = whole ? 'block' : 'flex';
            form.style.overflow = whole ? 'visible' : 'hidden';
            body.style.overflowY = whole ? 'visible' : 'auto';
        }
        const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;
        observer?.observe(header); observer?.observe(footer);
        root.addEventListener('shown.bs.modal', fit);
        window.addEventListener('resize', fit);
        root.addEventListener('hidden.bs.modal', () => {
            observer?.disconnect(); window.removeEventListener('resize', fit);
        }, { once: true });
    }
    function collect(candidates, today, direct=false) {
        if (!candidates.length) return Promise.resolve(new Map());
        if (active) return active;
        active = new Promise(resolve => {
            const root = element('div', 'modal fade');
            root.id = 'withholdingPaymentModal';
            root.tabIndex = -1;
            root.setAttribute('aria-labelledby', 'withholdingPaymentTitle');
            root.setAttribute('data-bs-theme', 'light');
            const dialog = element('div', 'modal-dialog modal-dialog-centered modal-dialog-scrollable modal-lg');
            const content = element('div', 'modal-content');
            const header = element('div', 'modal-header');
            const title = element('h5', 'modal-title fw-bold', '원천세 납부 확인');
            title.id = 'withholdingPaymentTitle';
            header.append(title);
            const form = element('form');
            Object.assign(form.style, { display: 'flex', flexDirection: 'column', minHeight: '0', overflow: 'hidden' });
            const body = element('div', 'modal-body');
            body.style.overflowY = 'auto';
            body.style.wordBreak = 'keep-all';
            body.append(element('p', 'text-muted', '납부한 원천세만 선택하고 실제 납부일을 입력해 주세요. 아직 납부하지 않은 건은 선택하지 않고 다음에 연동할 수 있습니다.'));
            const controls = candidates.map(({ doc, tax }, index) => {
                const section = element('section', 'border rounded p-3 mb-3');
                section.append(element('h6', 'fw-bold', doc.title || '원천세 신고·납부'));
                const planned=validDate(tax.dueDate)?tax.dueDate:'';
                section.append(element('p', 'small text-muted mb-2',[
                    tax.salaryMonth?'귀속월 '+tax.salaryMonth:'',tax.paymentMonth?'지급월 '+tax.paymentMonth:'',
                    planned?'납부예정일 '+planned:''
                ].filter(Boolean).join(' · ')||('상신일 '+(submissionDate(doc.created_at)||'확인 필요'))));
                section.append(element('p', 'mb-2', `국세 ${tax.nationalAmount.toLocaleString()}원 · 지방세 ${tax.localAmount.toLocaleString()}원`));
                const checkRow = element('div', 'form-check mb-3');
                const check = element('input', 'form-check-input');
                check.type = 'checkbox';
                check.id = `withholdingPaidCheck${index}`;
                const checkLabel = element('label', 'form-check-label', '위 세금의 납부를 확인했습니다.');
                checkLabel.htmlFor = check.id;
                checkRow.append(check, checkLabel);
                const makeDate = (suffix, text) => {
                    const field = element('div');
                    const label = element('label', 'form-label', text);
                    const input = element('input', 'form-control');
                    input.id = `withholding${suffix}${index}`;
                    input.type = 'date';
                    input.max = today;
                    if(planned&&planned<=today)input.value=planned;
                    label.htmlFor = input.id;
                    field.append(label, input);
                    return { field, input };
                };
                const single = makeDate('PaidDate', '실제 납부일');
                const national = makeDate('NationalPaidDate', '국세 실제 납부일');
                const local = makeDate('LocalPaidDate', '지방세 실제 납부일');
                const fields = element('div', 'withholding-payment-date-fields');
                const pair = element('div', 'withholding-payment-date-grid');
                pair.id = `withholdingSplitDates${index}`;
                pair.append(national.field, local.field);
                fields.append(single.field, pair);
                const dateOption = element('div', 'form-check mt-3');
                const split = element('input', 'form-check-input');
                split.type = 'checkbox';
                split.id = `withholdingSplitDate${index}`;
                split.setAttribute('aria-controls', pair.id);
                const splitLabel = element('label', 'form-check-label', '국세·지방세 납부일 다름');
                splitLabel.htmlFor = split.id;
                dateOption.append(split, splitLabel);
                const eligible = canSplit(tax);
                let previousSingle = null;
                function syncDateMode() {
                    const useSplit = eligible && split.checked;
                    single.field.hidden = useSplit;
                    pair.hidden = !useSplit;
                    split.disabled = !eligible || !check.checked;
                    for (const [control, live] of [[single, !useSplit], [national, useSplit], [local, useSplit]]) {
                        control.input.disabled = !check.checked || !live;
                        control.input.required = check.checked && live;
                    }
                }
                split.addEventListener('change', () => {
                    if (split.checked && previousSingle !== single.input.value) {
                        previousSingle = single.input.value;
                        national.input.value = local.input.value = single.input.value;
                    } else if (!split.checked && national.input.value && national.input.value === local.input.value) {
                        single.input.value = national.input.value;
                        previousSingle = single.input.value;
                    }
                    syncDateMode();
                });
                check.addEventListener('change', () => {
                    syncDateMode();
                    if (check.checked) (split.checked ? national.input : single.input).focus();
                });
                section.append(checkRow, fields);
                if (eligible) section.append(dateOption);
                syncDateMode();
                body.append(section);
                return { doc, tax, check, split, single, national, local };
            });
            const error = element('p', 'text-danger mb-0');
            error.setAttribute('role', 'alert');
            body.append(error);
            const footer = element('div', 'modal-footer');
            footer.style.flexShrink = '0';
            const cancel = element('button', 'btn btn-outline-secondary', '취소');
            cancel.type = 'button';
            const next = element('button', 'btn btn-primary', direct?'납부 확인·전표 반영':'연동 내용 확인');
            next.type = 'submit';
            footer.append(cancel, next);
            form.append(body, footer);
            content.append(header, form);
            dialog.append(content);
            root.append(dialog);
            document.body.append(root);
            fitDialog(root, form, body, footer);
            const modal = new bootstrap.Modal(root, { backdrop: 'static', keyboard: true });
            let result = null, submitted = false;
            cancel.addEventListener('click', () => modal.hide());
            root.addEventListener('hidden.bs.modal', () => {
                modal.dispose();
                root.remove();
                active = null;
                resolve(result);
            }, { once: true });
            form.addEventListener('submit', event => {
                event.preventDefault();
                if (submitted) return;
                const values = new Map();
                for (const { doc, tax, check, split, single, national, local } of controls) {
                    if (!check.checked) continue;
                    const payment = { confirmed: true, signature: signature(doc, tax), ...(split.checked
                        ? { split: true, nationalDate: national.input.value, localDate: local.input.value }
                        : { date: single.input.value }) };
                    const message = validate(payment, today, tax);
                    if (message) {
                        error.textContent = message;
                        (!split.checked ? single : invalidDate(national.input.value, today, '') ? national : local).input.focus();
                        return;
                    }
                    values.set(String(doc.id), payment);
                }
                submitted = true;
                next.disabled = true;
                result = values;
                modal.hide();
            });
            modal.show();
        });
        return active;
    }
    function review(message, callback) {
        return new Promise((resolve, reject) => {
            const root = document.getElementById('confirmModal');
            const yes = document.getElementById('btnConfirmYes');
            let accepted = false;
            const accept = () => { accepted = true; };
            const clean = () => {
                yes.removeEventListener('click', accept, true);
                root.removeEventListener('hidden.bs.modal', hidden);
            };
            const hidden = () => { if (!accepted) { clean(); resolve(); } };
            yes.addEventListener('click', accept, true);
            root.addEventListener('hidden.bs.modal', hidden);
            window.showConfirm('전자결재 연동', message, async () => {
                try { await callback(); resolve(); }
                catch (error) { reject(error); }
                finally { clean(); }
            });
        });
    }
    window.CoopWithholdingPayment = Object.freeze({ validDate, validate, dates, dateSummary, signature, periodError, createPeriodChecker, collect, review, fitDialog });
})();
