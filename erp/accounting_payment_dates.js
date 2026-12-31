/* v1.3.7 — optional expense classification at payment confirmation. */
(function () {
    'use strict';
    let active = null, activeExpenseClose = null, salaryActive = null, editing = false, draftOwner = '';
    const drafts = new Map();
    const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) &&
        !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime()) &&
        new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
    const signature = doc => JSON.stringify([doc.coop_id, String(doc.id), doc.status,
        Number(doc.amount), doc.processed_at, doc.approval_line, doc.expense_snapshot, doc.doc_type,
        window.CoopExpenseExecution?.eligible(doc) ? doc.file_links : null]);
    function eligible(doc) {
        const snapshot = doc.expense_snapshot || {};
        if (window.CoopInsurancePayment.isInsurance(doc)) return snapshot.adjustment_type !== 'decrease' && !/감액/.test(String(doc.doc_type || ''));
        return !/급여|보험|원천세|출자금반환|배당금|감액/.test(String(doc.doc_type || '')) &&
            !['급여', '4대보험', '원천세', '출자금반환', '배당금'].includes(snapshot.expense_sub_type) &&
            snapshot.adjustment_type !== 'decrease' && !snapshot.payout && !snapshot.withholding_tax && !snapshot.insurance;
    }
    function canChooseMethod(doc) {
        const s = doc.expense_snapshot || {};
        return eligible(doc) && !s.retirement_payment && !window.CoopInsurancePayment.isInsurance(doc) &&
            !s.adjustment_type && !s.original_approval_id && !['credit_card','check_card'].includes(s.payment_method);
    }
    function resolvePayment(doc, payment, cards = []) {
        const s = doc.expense_snapshot || {};
        if (!payment?.method || payment.method === 'auto') return { method: s.payment_method || 'auto', alias: s.card_alias || '' };
        if (!canChooseMethod(doc) || payment.method !== 'card') throw Error('결재의 결제수단을 다시 확인해 주세요.');
        const matches = cards.filter(c => c.card_alias === payment.card_alias && c.coop_id === doc.coop_id);
        if (matches.length !== 1 || !['credit_card','check_card'].includes(matches[0].card_type) ||
            matches[0].card_type !== payment.card_type) throw Error('카드 정보가 바뀌었습니다. 사용한 카드를 다시 확인해 주세요.');
        return { method: matches[0].card_type, alias: matches[0].card_alias };
    }
    function validate(payment, today) {
        if (payment?.confirmed !== true) return '지출 확인을 선택하지 않아 이번 연동에서 제외했습니다.';
        if (!validDate(payment.date)) return '실제 지출일 또는 카드 사용일을 입력해 주세요.';
        if (!validDate(today) || payment.date > today) return '실제 지출일은 오늘 이후로 입력할 수 없습니다.';
        return '';
    }
    function salarySignature(doc, { salaryMonth, scheduledDate, earliestDate }) {
        return JSON.stringify([signature(doc), salaryMonth, scheduledDate, earliestDate, doc.salary_ledger_snapshot]);
    }
    function validateSalaryPayment(doc, payment, today, schedule) {
        if (payment?.confirmed !== true) return '실제 급여 지급을 확인하지 않아 지급전표는 이번 연동에서 제외했습니다.';
        if (!validDate(payment.date)) return '실제 급여 지급일을 입력해 주세요.';
        if (!validDate(today) || payment.date > today) return '실제 급여 지급일은 오늘 이후로 입력할 수 없습니다.';
        if (!validDate(schedule.earliestDate) || payment.date < schedule.earliestDate) return '급여 지급전표를 반영할 수 있는 날짜 이후의 실제 지급일을 확인해 주세요.';
        if (payment.signature !== salarySignature(doc, schedule)) return '급여 결재 내용이 달라졌습니다. 실제 지급 여부를 다시 확인해 주세요.';
        return '';
    }
    const el = (tag, cls, text) => {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text) node.textContent = text;
        return node;
    };
    function dialog(titleText, id) {
        const root = el('div', 'modal fade'); root.id = id; root.tabIndex = -1;
        root.setAttribute('aria-labelledby', `${id}Title`); root.setAttribute('data-bs-theme', 'light');
        root.style.wordBreak = 'keep-all';
        const box = el('div', 'modal-dialog modal-dialog-centered modal-dialog-scrollable modal-lg');
        const content = el('div', 'modal-content'), header = el('div', 'modal-header');
        const title = el('h5', 'modal-title fw-bold', titleText); title.id = `${id}Title`;
        header.append(title);
        const form = el('form'), body = el('div', 'modal-body'), footer = el('div', 'modal-footer');
        Object.assign(form.style, { display: 'flex', flexDirection: 'column', minHeight: '0', overflow: 'hidden' });
        body.style.overflowY = 'auto'; footer.style.flexShrink = '0';
        const error = el('p', 'text-danger mb-0 px-3'); error.setAttribute('role', 'alert');
        const cancel = el('button', 'btn btn-outline-secondary', '취소'); cancel.type = 'button';
        const submit = el('button', 'btn btn-primary', '확인'); submit.type = 'submit';
        footer.append(cancel, submit); form.append(body, error, footer); content.append(header, form);
        box.append(content); root.append(box); document.body.append(root);
        window.CoopWithholdingPayment?.fitDialog(root, form, body, footer);
        const modal = new bootstrap.Modal(root, { backdrop: 'static', keyboard: false });
        cancel.addEventListener('click', () => modal.hide());
        return { root, form, body, error, cancel, submit, modal };
    }
    const closeExpense = () => activeExpenseClose?.();
    // Optional in-place classification. Nothing is persisted until the reviewed posting.
    const proofs=["세금계산서","카드(공제)","카드(불공제)","기타(영수증)","금융거래","원천징수","내부기표"];
    const suggest=(card,vat)=>card?(vat?'카드(공제)':'카드(불공제)'):(vat?'세금계산서':'기타(영수증)');
    function proofSelect(card,vat,chosen){
        const sel=el('select','form-select form-select-sm');
        sel.setAttribute('aria-label','증빙 구분');
        sel.style.flex='0 1 10rem';
        sel.replaceChildren(...proofs.map(p=>new Option(p,p)));
        sel.value=chosen||suggest(card,vat);
        if(chosen)sel.dataset.manual='1';
        sel.addEventListener('change',()=>{sel.dataset.manual='1';});
        return sel;
    }
    window.CoopAccountingProof=Object.freeze({suggest,select:proofSelect});
    function classify(section,check,doc,draft,options,index){
        if(!options.accounts)return null;
        const master=options.accounts();
        const items=doc.expense_snapshot?.items;
        const fixed=Array.isArray(items)?items.filter(x=>x.account_id&&x.account&&x.account!=='미분류비용'): [];
        if(fixed.length&&fixed.length===items.length)return null;
        const fixedSum=fixed.reduce((n,x)=>n+Number(x.amount),0);
        const total=()=>Number(draft.execution?.different?ERPNumberInput.raw(draft.execution.amount):doc.amount)-fixedSum;
        const wrap=el('div','mt-2'),list=el('datalist'),body=el('div'),bar=el('div','d-flex gap-2 flex-wrap');
        list.id='importAccounts'+index;
        const btn=(s,action)=>{const b=el('button','btn btn-sm btn-outline-secondary',s);b.type='button';b.onclick=action;return b;};
        const choices=new Map();
        for(const row of master)choices.set(row.Item+' · '+row.Type,row);
        const match=q=>choices.get(q)||([...choices.values()].filter(x=>x.Item===q).length===1&&master.find(x=>x.Item===q));
        let rows=[];
        section.addEventListener('change',()=>rows.forEach(row=>row.update()));
        function add(){
            if(!rows.length)list.replaceChildren(...Array.from(choices.keys(),k=>new Option(k,k)));
            const row=el('div','mt-2'),line=el('div','d-flex flex-wrap align-items-center gap-2');
            const account=el('input','form-control form-control-sm'),amount=el('input','form-control form-control-sm');
            account.setAttribute('list',list.id);account.placeholder='계정과목 검색';account.setAttribute('aria-label','계정과목 검색');
            account.autocomplete='off';account.style.flex='1 1 10rem';
            amount.type='text';amount.inputMode='numeric';amount.placeholder='분할 금액';amount.setAttribute('aria-label','분할 금액');
            amount.dataset.numberGroup='won';amount.style.flex='1 1 7rem';
            const vat=el('input','form-check-input'),label=el('label','small');
            vat.type='checkbox';label.append(vat,' 부가세 포함');label.hidden=true;
            account.oninput=()=>{const m=match(account.value.trim());label.hidden=!m||m.Type!=='비용'||options.taxFree(m.tax_free);if(label.hidden)vat.checked=false;};
            const isCard=()=>draft.method==='card'||['credit_card','check_card'].includes(doc.expense_snapshot?.payment_method);
            const proof=proofSelect(isCard(),false);
            const update=()=>{if(!proof.dataset.manual)proof.value=suggest(isCard(),vat.checked);};
            const entry={row,account,amount,vat,proof,update};
            account.addEventListener('input',update);
            vat.addEventListener('change',update);
            amount.oninput=()=>{
                const other=rows.find(x=>x!==entry)?.amount;
                if(rows.length!==2||!amount.validity.valid||!other.validity.valid)return;
                const n=Number(ERPNumberInput.raw(amount.value)),rest=total()-n;
                other.value=n>0&&rest>0?String(rest):'';
                ERPNumberInput.refresh(other.parentNode);
            };
            rows.push(entry);
            line.append(account,amount,proof,label,btn('삭제',()=>{rows=rows.filter(x=>x!==entry);row.remove();paint();}));
            row.append(line);body.append(row);paint();account.focus();
        }
        function paint(){
            for(const r of rows){r.amount.hidden=rows.length===1;r.amount.disabled=rows.length===1||!check.checked;}
            const split=btn(rows.length<2?'분할':'항목 추가',()=>{if(!rows.length)add();add();rows[0].account.focus();});
            bar.replaceChildren(...(!rows.length?[btn('계정과목 선택',add)]:[]),split);
            wrap.hidden=!check.checked;
        }
        wrap.append(bar,list,body);section.append(wrap);paint();check.addEventListener('change',paint);
        return ()=>{
            if(!rows.length)return;
            const result=rows.map(({account,amount,vat,proof})=>{
                const m=match(account.value.trim());
                if(!m){account.focus();throw Error('목록에서 계정과목을 선택하세요.');}
                const n=rows.length===1?total():Number(ERPNumberInput.raw(amount.value));
                if(rows.length>1&&!amount.reportValidity()||!Number.isSafeInteger(n)||n<=0){
                    amount.focus();throw Error('분할 금액을 확인하세요.');
                }
                const tax_free=options.taxFree(m.tax_free);
                return {account:m.Item,type:m.Type,amount:n,proof:proof.value,tax_free,use_vat:m.Type==='비용'&&!tax_free&&vat.checked};
            });
            if(result.reduce((n,r)=>n+r.amount,0)!==total())throw Error('분할 합계와 미분류 금액이 다릅니다.');
            return result;
        };
    }
    function collect(candidates, today, options = {}) {
        candidates = candidates.filter(({doc}) => !window.CoopInsurancePayment.syncWaitReason(doc, today));
        if (!candidates.length) return Promise.resolve(new Map());
        if (active) return active;
        active = new Promise(resolve => {
            const owner = String(options.owner || candidates[0]?.doc.coop_id || '');
            if (owner !== draftOwner) { drafts.clear(); draftOwner = owner; }
            const cards = options.cards || [];
            const ui = dialog(options.inventorySummary?'재고 매입 전표 반영':'결제수단·사용일 확인', 'expensePaymentDateModal');
            if(options.inventorySummary)ui.body.append(el('p','fw-bold',options.inventorySummary));
            ui.cancel.textContent = '전체 취소';
            ui.body.append(el('p', 'text-muted', '실제로 이체하거나 카드를 사용한 건을 선택해 주세요. 날짜를 비워 둔 건은 다음에 연동할 수 있습니다. 신용카드는 사용액만 기록합니다.'));
            const controls = candidates.map(({ doc, approvedDate, scheduledDate }, index) => {
                const managed = !doc.expense_snapshot?.retirement_payment && options.executionEnabled!==false && window.CoopExpenseExecution?.eligible(doc);
                const prepaid = doc.expense_snapshot?.execution?.prepaid === true;
                const insurance = window.CoopInsurancePayment.isInsurance(doc);
                const automatic = insurance && window.CoopInsurancePayment.isAuto(doc.expense_snapshot?.insurance);
                const sig = signature(doc), held = drafts.get(String(doc.id));
                const draft = held?.signature === sig ? held : { signature: sig, confirmed: prepaid, date: prepaid ? String(doc.expense_snapshot.execution.date || '') : automatic ? scheduledDate || '' : scheduledDate || approvedDate, method: 'auto', card_alias: '', card_type: '' };
                drafts.set(String(doc.id), draft);
                const section = el('section', 'border rounded p-3 mb-3');
                section.append(el('h6', 'fw-bold', doc.title || '지출결의'),
                    el('p', 'mb-2', `${managed?'승인금액 ':''}${Number(doc.amount).toLocaleString()}원${prepaid ? ' · 선지출' : ''}`));
                const r=doc.expense_snapshot?.retirement_payment;
                const seen=options.insurancePreview?.get(String(doc.id));
                if(seen)section.append(el('p','fw-semibold',seen.label));
                if(r) section.append(el('p','fw-semibold',[
                    r.net?(r.method==='irp'?'IRP 이전 ':'실지급 ')+r.net.toLocaleString()+'원':'',
                    r.pension?'기관 납입 '+r.pension.toLocaleString()+'원':'',
                    r.national+r.local?'예수금 '+(r.national+r.local).toLocaleString()+'원':''
                ].filter(Boolean).join(' · ')));
                const row = el('div', 'form-check mb-2'), check = el('input', 'form-check-input');
                check.type = 'checkbox'; check.id = `expensePaidCheck${index}`; check.checked = draft.confirmed;
                const checkLabel = el('label', 'form-check-label', automatic ? '자동이체 출금을 확인했습니다.' : insurance ? '실제 납부를 확인했습니다.' : '이체 또는 카드 사용을 확인했습니다.'); checkLabel.htmlFor = check.id;
                row.append(check, checkLabel);
                const date = el('input', 'form-control'); date.type = 'date'; date.id = `expensePaidDate${index}`;
                date.max = today; date.value = draft.date;
                if (automatic) date.min = doc.expense_snapshot.insurance.due_date;
                date.disabled = !check.checked || prepaid;
                const label = el('label', 'form-label', '실제 지출일'); label.htmlFor = date.id;
                let method, card;
                if (!managed && canChooseMethod(doc)) {
                    method = el('select', 'form-select mb-2'); method.id = `expensePaidMethod${index}`;
                    for (const [value,text] of [['auto','계좌 이체'],['card','조합 등록 카드']]) { const o=el('option','',text);o.value=value;method.append(o); }
                    method.value = draft.method;
                    const ml=el('label','form-label','결제수단');ml.htmlFor=method.id;
                    card=el('select','form-select mb-2');card.id=`expensePaidCard${index}`;
                    const empty=el('option','','사용한 카드 선택');empty.value='';card.append(empty);
                    for(const c of cards.filter(c=>c.coop_id===doc.coop_id&&['credit_card','check_card'].includes(c.card_type))){const o=el('option','',`${c.card_alias} · ${c.card_type==='credit_card'?'신용카드':'체크카드'}`);o.value=c.card_alias;card.append(o);}
                    card.value=draft.card_alias;const cl=el('label','form-label','사용한 카드');cl.htmlFor=card.id;
                    section.append(ml,method,cl,card);cl.dataset.cardLabel='';
                    const update=()=>{draft.method=method.value;draft.card_alias=card.value;draft.card_type=cards.find(c=>c.coop_id===doc.coop_id&&c.card_alias===card.value)?.card_type||'';card.hidden=cl.hidden=method.value!=='card';card.disabled=!check.checked;method.disabled=!check.checked;label.textContent=method.value==='card'?'카드 사용일':'실제 지출(이체)일';};
                    method.addEventListener('change',update);card.addEventListener('change',update);check.addEventListener('change',update);update();
                } else {
                    const s=doc.expense_snapshot||{};
                    section.append(el('p','small mb-2',insurance?window.CoopInsurancePayment.label(s.insurance):s.payment_method==='credit_card'?`신용카드 · ${s.card_alias||''}`:s.payment_method==='check_card'?`체크카드 · ${s.card_alias||''}`:'계좌 이체'));
                    label.textContent=automatic?'실제 출금일':['credit_card','check_card'].includes(s.payment_method)?'카드 사용일':'실제 지출(이체)일';
                }
                check.addEventListener('change', () => {
                    draft.confirmed = check.checked;
                    date.disabled = !check.checked || prepaid;
                    if (automatic && !date.disabled && !date.value) {
                        date.value = doc.expense_snapshot.insurance.due_date;
                        draft.date = date.value;
                    }
                });
                date.addEventListener('input',()=>{draft.date=date.value;});
                section.append(row, label, date);
                if (managed) {
                    const updateDateTitle = () => {
                        const x=draft.execution||{};
                        const selected=x.methodDifferent===true?x.method:'';
                        const card = selected==='card' || (selected!=='bank' && window.CoopExpenseExecution.sourceMethod(doc)!=='bank');
                        label.textContent=card?'카드 사용일':'실제 지출(이체)일';
                    };
                    window.CoopExpenseExecution.controls({doc, cards, section, check, draft, index, el, onInput:updateDateTitle});
                }
                const snap=doc.expense_snapshot||{};
                if (!insurance && !snap.adjustment_type && options.projects?.length>1) {
                    const project=el('select','form-select form-select-sm mt-1');
                    const title=el('label','form-label d-block mt-2','회계 구분 · 발전소');
                    for(const site of options.projects)project.add(new Option(site.name,site.name));
                    const pick=()=>{const v=options.projects[project.selectedIndex];draft.project=v.name;draft.site=v.site;};
                    const i=options.projects.findIndex(s=>s.name===draft.project && s.site===draft.site);
                    project.selectedIndex=i<0?0:i;
                    pick();project.addEventListener('change',pick);
                    title.append(project);section.append(title);
                } else {delete draft.site; delete draft.project;}
                const account=snap.budget_item_id||(snap.items?.length===1&&snap.items[0].account_type==='비용'?snap.items[0].account:'');
                if(options.hint&&(account||(!insurance&&doc.doc_type==='지출결의'&&doc.id&&!snap.adjustment_type))){
                    const hint=el('div','small mt-2');
                    hint.dataset.budgetHint='';hint.setAttribute('role','status');section.append(hint);
                    const refresh=()=>{
                        const x=managed&&draft.execution;
                        const value=x?.different?Number(window.ERPNumberInput.raw(x.amount||'')):Number(doc.amount);
                        options.hint(hint,date.value,'expense',account||null,check.checked&&value>0?value:0,doc.id);
                    };
                    section.addEventListener('input',refresh);section.addEventListener('change',refresh);
                    if(check.checked)queueMicrotask(refresh);
                }
                if (prepaid) section.append(el('p', 'small text-muted mt-2 mb-0', '선지출은 승인된 문서에 기재한 날짜를 사용합니다.'));
                const clearWarning=()=>{
                    if(ui.error.dataset.expenseDocument===String(doc.id)){
                        ui.error.textContent='';delete ui.error.dataset.expenseDocument;
                    }
                };
                section.addEventListener('input',clearWarning);section.addEventListener('change',clearWarning);
                const classification=managed?classify(section,check,doc,draft,options,index):null;
                ui.body.append(section); return { doc, check, date, prepaid, draft, managed, classification };
            });
            let result = null, submitted = false;
            const paymentFor = ({ check, date, prepaid, draft, managed }) => ({
                ...draft, execution:managed?window.CoopExpenseExecution.selectedDraft(draft.execution):undefined,
                confirmed: check.checked && (prepaid || Boolean(date.value)), date: date.value
            });
            const updateAction = () => {
                const ready = controls.some(control => {
                    const payment = paymentFor(control);
                    return !validate(payment, today) && !window.CoopInsurancePayment.syncPaymentError(control.doc, payment, today);
                });
                ui.submit.textContent = ready ? (options.inventorySummary?'원가·전표 반영':options.insurancePreview?'납부 확인·전표 반영':'연동 내용 확인') : '다음에 연동';
            };
            for (const { check, date } of controls) {
                check.addEventListener('change', updateAction);
                date.addEventListener('input', updateAction);
                date.addEventListener('change', updateAction);
            }
            updateAction();
            let shown=false, leaving=false;
            activeExpenseClose=()=>{leaving=true;result=null;if(shown)ui.modal.hide();};
            ui.root.addEventListener('shown.bs.modal',()=>{shown=true;if(leaving)ui.modal.hide();},{once:true});
            ui.root.addEventListener('hidden.bs.modal', () => { ui.modal.dispose(); ui.root.remove(); active = null; activeExpenseClose=null; resolve(result); }, { once: true });
            ui.form.addEventListener('submit', event => {
                event.preventDefault(); if (submitted || leaving) return;
                const values = new Map();
                for (const control of controls) {
                    const payment = { ...paymentFor(control), signature: signature(control.doc) };
                    if (payment.confirmed) {
                        const message = window.CoopInsurancePayment.syncPaymentError(control.doc, payment, today) || validate(payment, today);
                        const warn=text=>{ui.error.dataset.expenseDocument=String(control.doc.id);ui.error.textContent=text;};
                        if (message) { warn(message); return; }
                        try {
                            if(control.managed) window.CoopExpenseExecution.assess(control.doc,payment.execution,cards);
                            else resolvePayment(control.doc, payment, cards);
                            if(control.classification)payment.classification=control.classification();
                        } catch(error) { warn(error.message);return; }
                    }
                    values.set(String(control.doc.id), payment);
                }
                submitted = true; result = values; ui.modal.hide();
            });
            ui.modal.show();
        });
        return active;
    }
    function collectSalary(candidates, today) {
        if (!candidates.length) return Promise.resolve(new Map());
        if (salaryActive) return salaryActive;
        salaryActive = new Promise(resolve => {
            const ui = dialog('급여 실제 지급 확인', 'salaryPaymentDateModal');
            ui.cancel.textContent = '전체 취소';
            ui.body.append(el('p', 'text-muted', '실제로 지급한 급여만 선택해 주세요. 아직 지급하지 않은 건은 지급전표만 다음에 연동할 수 있습니다.'));
            const controls = candidates.map(({ doc, ...schedule }, index) => {
                const section = el('section', 'border rounded p-3 mb-3');
                section.append(el('h6', 'fw-bold', doc.title || `${schedule.salaryMonth} 급여`),
                    el('p', 'small text-muted mb-2', `지급 예정일: ${schedule.scheduledDate}`));
                const row = el('div', 'form-check mb-2'), check = el('input', 'form-check-input');
                check.type = 'checkbox'; check.id = `salaryPaidCheck${index}`;
                const paidLabel = el('label', 'form-check-label', '급여를 실제로 지급했습니다.');
                paidLabel.htmlFor = check.id;
                row.append(check, paidLabel);
                const date = el('input', 'form-control'); date.type = 'date'; date.id = `salaryPaidDate${index}`;
                date.min = schedule.earliestDate; date.max = today; date.disabled = true;
                const dateLabel = el('label', 'form-label', '실제 지급일'); dateLabel.htmlFor = date.id;
                check.addEventListener('change', () => {
                    date.disabled = !check.checked;
                    if (check.checked && !date.value) date.value = schedule.scheduledDate<=today&&schedule.scheduledDate>=schedule.earliestDate?schedule.scheduledDate:'';
                });
                section.append(row, dateLabel, date);
                ui.body.append(section);
                const boundSignature = salarySignature(doc, schedule);
                return { doc, schedule, check, date, payment: () => ({
                    confirmed: check.checked && Boolean(date.value), date: date.value, signature: boundSignature
                }) };
            });
            let result = null, submitted = false, shown = false;
            ui.cancel.disabled = ui.submit.disabled = true;
            ui.root.addEventListener('shown.bs.modal', () => {
                shown = true;
                ui.cancel.disabled = ui.submit.disabled = false;
            }, { once: true });
            const updateAction = () => {
                ui.submit.textContent = controls.some(control => {
                    const payment = control.payment();
                    return payment.confirmed && validDate(payment.date)
                        && payment.date >= control.schedule.earliestDate && payment.date <= today;
                })
                    ? '연동 내용 확인' : '다음에 연동';
            };
            for (const { check, date } of controls) {
                check.addEventListener('change', updateAction);
                date.addEventListener('input', updateAction);
                date.addEventListener('change', updateAction);
            }
            updateAction();
            ui.root.addEventListener('hidden.bs.modal', () => { ui.modal.dispose(); ui.root.remove(); salaryActive = null; resolve(result); }, { once: true });
            ui.form.addEventListener('submit', event => {
                event.preventDefault(); if (!shown || submitted) return;
                const values = new Map();
                for (const control of controls) {
                    const payment = control.payment();
                    if (!payment.confirmed) continue;
                    const message = validateSalaryPayment(control.doc, payment, today, control.schedule);
                    if (message) { ui.error.textContent = message; control.date.focus(); return; }
                    values.set(String(control.doc.id), payment);
                }
                submitted = true; result = values; ui.modal.hide();
            });
            ui.modal.show();
        });
        return salaryActive;
    }
    async function edit(client, transIds, onSaved) {
        if (editing) return;
        editing = true;
        let ui;
        const rpc = async (action, data) => {
            const result = await client.rpc('accounting_journal_date_admin', { p_action: action, p_data: data });
            if (result.error) throw new Error(result.error.message);
            return result.data;
        };
        try {
            const items = [];
            for (const transId of [...new Set(transIds)].slice(0, 10)) items.push(await rpc('inspect', { trans_id: transId }));
            if (!items.length) throw new Error('수정할 전표를 확인할 수 없습니다.');
            ui = dialog('전표 날짜 수정', 'journalDateEditModal');
            const select = el('select', 'form-select mb-3'); select.setAttribute('aria-label', '날짜를 수정할 전표');
            items.forEach((item, index) => { const option = el('option', '', `${item.date} · ${index === 0 ? '원전표' : '분류 변경 전표'} · ${Number(item.amount).toLocaleString()}원`); option.value = String(index); select.append(option); });
            const date = el('input', 'form-control mb-3'); date.type = 'date'; date.id = 'journalDateNew'; date.required = true;
            date.max = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
            const label = el('label', 'form-label', '변경할 날짜'); label.htmlFor = date.id;
            const note = el('p', 'text-muted'), warning = el('div', 'alert alert-warning');
            const ackRow = el('div', 'form-check mb-3'), ack = el('input', 'form-check-input'); ack.type = 'checkbox'; ack.id = 'journalDatePeriodAck';
            const ackLabel = el('label', 'form-check-label', '신고 기간 변경에 따른 영향을 확인했습니다.'); ackLabel.htmlFor = ack.id; ackRow.append(ack, ackLabel);
            const history = el('details', 'mt-3'), historyTitle = el('summary', '', '날짜 수정 이력'); history.append(historyTitle);
            ui.body.append(select, note, label, date, warning, ackRow, history);
            ui.body.append(el('p', 'small text-muted mt-3 mb-0', '선택한 전표의 차변·대변 날짜를 함께 변경합니다. 승인 문서와 금액·계정은 바뀌지 않습니다.'));
            const period = value => `${value.slice(0, 4)}-${Math.ceil(Number(value.slice(5, 7)) / 3)}`;
            function updateWarning() {
                const item = items[Number(select.value)];
                const changedPeriod = validDate(date.value) && period(item.date) !== period(date.value);
                warning.hidden = !changedPeriod; ackRow.hidden = !changedPeriod;
                warning.textContent = '부가세 분기 또는 회계연도가 달라집니다. 이미 신고한 자료가 있다면 정정 필요 여부를 확인해 주세요.';
                ack.checked = false;
            }
            function render() {
                const item = items[Number(select.value)]; date.value = item.date;
                note.textContent = item.locked_reason || `현재 날짜 ${item.date} · 분개 ${item.row_count}행`;
                date.disabled = !!item.locked_reason; ui.submit.disabled = !!item.locked_reason;
                history.replaceChildren(historyTitle);
                for (const change of item.history || []) history.append(el('p', 'small mb-2', `${change.old_date} → ${change.new_date} · ${change.actor_name} · ${new Date(change.changed_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}`));
                if (!item.history?.length) history.append(el('p', 'small text-muted', '날짜 수정 이력이 없습니다.'));
                updateWarning();
            }
            select.value = '0'; select.addEventListener('change', render); date.addEventListener('input', updateWarning); render();
            let saving = false;
            ui.form.addEventListener('submit', async event => {
                event.preventDefault(); if (saving) return;
                const item = items[Number(select.value)];
                if (item.locked_reason) return;
                if (!validDate(date.value) || date.value > date.max) { ui.error.textContent = '오늘까지의 실제 날짜를 입력해 주세요.'; return; }
                if (!ackRow.hidden && !ack.checked) { ui.error.textContent = '신고 기간 변경의 영향을 확인해 주세요.'; return; }
                saving = true; ui.submit.disabled = true; ui.cancel.disabled = true;
                try {
                    await rpc('commit', { trans_id: item.trans_id, fingerprint: item.fingerprint, date: date.value, acknowledge_period_change: ack.checked });
                    ui.modal.hide();
                    try { await onSaved(); }
                    catch (_) { window.showAlert('날짜 수정 완료', '날짜는 저장되었습니다. 화면을 새로고침해 변경 내용을 확인해 주세요.'); }
                } catch (error) { ui.error.textContent = error.message; saving = false; ui.submit.disabled = false; ui.cancel.disabled = false; }
            });
            ui.root.addEventListener('hidden.bs.modal', () => { ui.modal.dispose(); ui.root.remove(); editing = false; }, { once: true });
            ui.modal.show();
        } catch (error) { editing = false; if (ui) ui.root.remove(); window.showAlert('날짜 수정 확인', error.message); }
    }
    window.CoopPaymentDates = { version: '1.3.7', validDate, eligible, canChooseMethod, resolve:resolvePayment, signature, validate, collect, closeExpense, collectSalary, validateSalaryPayment, edit };
})();
