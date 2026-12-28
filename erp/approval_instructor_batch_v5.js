(function (root) {
    'use strict';
    const maxPayees = 20;
    const maxCases = 50;
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    const money = new Intl.NumberFormat('ko-KR');
    const won = value => money.format(value) + '원';
    const error = (code, message) => { throw Object.assign(new Error(message), {code}); };
    const clean = (value, limit) => {
        if (typeof value !== 'string') return '';
        const text = value.trim().normalize('NFC');
        return text.length <= limit && !/[\u0000-\u001f\u007f]/u.test(text) ? text : '';
    };
    function localDateTime(value) {
        const stamp = clean(value,16);
        if (!/^20\d\d-(0[1-9]|1[0-2])-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(stamp)) return '';
        const date = new Date(stamp + ':00Z');
        return Number.isFinite(+date) && date.toISOString().slice(0,16) === stamp ? stamp : '';
    }
    function collect(input, {calculate,raw,requireEvidence=true}) {
        if (!Array.isArray(input?.payees) || !input.payees.length || input.payees.length > maxPayees
            || !Array.isArray(input?.cases) || !input.cases.length || input.cases.length > maxCases) {
            error('BATCH_SIZE','강사와 지급 건을 각각 한 건 이상 입력해 주세요.');
        }
        const people = new Map(), evidence = new Set(), ids = new Set(), caseKeys = new Set();
        for (const person of input.payees) {
            const name = clean(person.name,100);
            if (!uuid.test(person.id || '') || people.has(person.id) || !name) error('PAYEE','강사 이름을 확인해 주세요.');
            const copy = { id:person.id, name };
            if(person.instructor_id){
                if(!uuid.test(person.instructor_id)||evidence.has(person.instructor_id)||person.identity||person.bank)
                    error('PAYEE','등록된 강사와 증빙을 다시 확인해 주세요.');
                evidence.add(person.instructor_id);
                copy.instructor_id=person.instructor_id;
            } else for (const kind of ['identity','bank']) {
                const ref = person[kind];
                if (ref == null || ref === '') {
                    if (requireEvidence) error('EVIDENCE_REQUIRED','강사마다 신분증과 계좌사본을 각각 추가해 주세요.');
                    continue;
                }
                if (typeof ref !== 'string' || !uuid.test(ref) || evidence.has(ref))
                    error('EVIDENCE_DUPLICATE','강사별 증빙을 다시 확인해 주세요.');
                evidence.add(ref);
                copy[kind] = ref;
            }
            people.set(person.id,copy);
        }
        const totals = {gross:0,national:0,local:0,net:0};
        const used = new Set();
        const cases = input.cases.map(item=>{
            const title = clean(item.title,200), place = clean(item.place,200), at = localDateTime(item.at);
            if (!uuid.test(item.id || '') || ids.has(item.id) || !people.has(item.payeeId) || !title || !place || !at)
                error('CASE','지급 건마다 강사·교육명·일시·장소를 확인해 주세요.');
            const caseKey = JSON.stringify([item.payeeId,title.replace(/\s+/gu,' '),at]);
            if (caseKeys.has(caseKey)) error('DUPLICATE_CASE','같은 강사·교육·일시가 두 번 있습니다. 한 지급 건으로 정리해 주세요.');
            if (typeof item.gross !== 'string') error('AMOUNT','강사비 총액을 확인해 주세요.');
            const displayed = item.gross.trim();
            if (!/^(?:\d{1,12}|\d{1,3}(?:,\d{3}){1,3})$/.test(displayed))
                error('AMOUNT','강사비 총액은 1원 이상인 정수로 입력해 주세요.');
            if(!input.plannedOn)error('DATE','지급예정일을 확인해 주세요.');
            const computed = calculate(String(raw(displayed)),item.rate,input.plannedOn);
            if (!computed) error('AMOUNT_RATE','강사비 총액과 소득 구분·지급예정일을 확인해 주세요.');
            for (const part of Object.keys(totals)) totals[part] += computed[part];
            used.add(item.payeeId); ids.add(item.id); caseKeys.add(caseKey);
            return {id:item.id,payee_id:item.payeeId,title,at,place,rate:computed.rate,income_class:computed.income_class,
                gross:computed.gross,national:computed.national,local:computed.local,net:computed.net};
        });
        if (used.size !== people.size) error('PAYEE_UNUSED','지급 건이 없는 강사를 확인해 주세요.');
        return {version:1,planned_on:input.plannedOn,payees:[...people.values()],cases,totals};
    }
    function approvalText({payees,cases,totals,planned_on}) {
        const sums=payeeSummary(payees,cases);
        const names=new Map(sums.map(p=>[p.id,p.label]));
        return ['[강사별 지급액]'+(planned_on?' · 지급예정일 '+planned_on:''),...sums.map(p=>p.label+' · '+won(p.net)),
        '승인금액(실지급액) '+won(totals.net),'','[교육별 지급 근거]',...cases.map(c=>
            [c.title,c.at.replace('T',' '),c.place,names.get(c.payee_id),
                (root.ServiceIncomeTax?.classes[c.income_class]||'원천징수')+' '+c.rate+'%','총액 '+won(c.gross),'소득세 '+won(c.national),'지방소득세 '+won(c.local),'실지급 '+won(c.net)].join(' · ')),
        '강사비 총액 '+won(totals.gross),
        '소득세 '+won(totals.national)+' · 지방소득세 '+won(totals.local)].join('\n');
    }
    function payeeSummary(payees,cases){
        const counts=new Map(),totals=new Map();
        for(const p of payees)counts.set(p.name,(counts.get(p.name)||0)+1);
        for(const c of cases)totals.set(c.payee_id,(totals.get(c.payee_id)||0)+c.net);
        return payees.map((p,i)=>({id:p.id,label:counts.get(p.name)>1?p.name+' (강사 '+(i+1)+')':p.name,net:totals.get(p.id)||0}));
    }
    function mount(container,{calculate,raw,onChange,current,loadEducation,pickTeacher,manageTeachers}) {
        const doc=container.ownerDocument, random=()=>root.crypto.randomUUID();
        const tax=root.ServiceIncomeTax;
        let state={payees:[],cases:[],plannedOn:tax.today()};
        const draftCopy=()=>({plannedOn:state.plannedOn,
            payees:state.payees.map(({id,name,identity,bank,instructor_id,defaultRate,chooseFirst})=>({id,name,identity,bank,
                ...(instructor_id?{instructor_id,defaultRate}:chooseFirst?{chooseFirst:true}:{})})),
            cases:state.cases.map(item=>({...item}))
        });
        const files=new Map();
        function element(tag,attrs={},text) {
            const node=doc.createElement(tag);
            for (const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
            if (text!=null) node.textContent=text;
            return node;
        }
        function appendField(wrap,input,label) {
            const block=element('div',{class:'col-12 col-sm-6'});
            block.append(element('label',{for:input.id,class:'form-label small'},label),input);
            wrap.append(block);
        }
        function action(label,handler) {
            const b=element('button',{type:'button',class:'btn btn-sm btn-outline-secondary'},label);
            b.addEventListener('click',handler);return b;
        }
        const heading=element('h3',{class:'h6'},'강사비 지급 내역');
        const people=element('div',{'aria-label':'강사와 증빙'}), rows=element('div',{'aria-label':'지급 건'});
        const byPayee=element('ul',{class:'mb-1 mt-3 small',hidden:''});
        const summary=element('output',{class:'d-block mt-3 fw-semibold','aria-live':'polite'});
        const message=element('div',{class:'small mt-2',role:'status'});
        const due=element('label',{class:'form-label small mb-2',hidden:''},'지급예정일');
        const planned=element('input',{id:'ib-planned-on',type:'date',class:'form-control',min:'2000-01-01',max:'2099-12-31'});
        due.append(planned);
        planned.addEventListener('input',()=>{
            if(!current())return;
            state.plannedOn=planned.value;
            for(const item of state.cases){
                const s=doc.getElementById('ib-rate-'+item.id);
                if(s)tax.fill(s,item.rate,state.plannedOn,true);
            }
            edited();
        });
        function recalc() {
            let preview=null;
            if (current()) {
                try{preview=collect(draftCopy(),{calculate,raw,requireEvidence:false});}catch(_){}
            }
            summary.textContent=preview?'승인금액(실지급액) '+won(preview.totals.net)+' · 소득세 '+won(preview.totals.national)+' · 지방소득세 '+won(preview.totals.local):'';
            byPayee.replaceChildren(...(preview?payeeSummary(preview.payees,preview.cases):[]).map(p=>element('li',{},p.label+' · '+won(p.net))));
            byPayee.hidden=!preview;
            return preview;
        }
        function edited() {message.textContent='';recalc();onChange?.(draftCopy());}
        function input(id,label,wrap,value,handler,attrs={}) {
            const field=element('input',{id,type:'text',class:'form-control',...attrs});
            field.value=Object.hasOwn(attrs,'data-number-group') && root.ERPNumberInput
                ? root.ERPNumberInput.format(value) : value;
            field.addEventListener('input',()=>{if(current())handler(field.value);});
            appendField(wrap,field,label);
        }
        function render(focus) {
            due.hidden=!state.cases.length;planned.value=state.plannedOn;
            people.replaceChildren();
            addPayee.hidden=!state.payees.length;
            addCase.textContent=state.cases.length?'+ 지급 건 추가':'일회성 수기 입력으로 전환';
            for (const [idx,person] of state.payees.entries()) {
                const card=element('fieldset',{class:'border rounded-3 p-3 mb-2'});
                const title=element('legend',{class:'h6 w-auto float-none'},'강사 '+(idx+1));
                const fields=element('div',{class:'row g-2'});
                card.append(title,fields);
                if(person.instructor_id){
                    fields.append(element('strong',{class:'col-12'},person.name+' · 등록된 강사'));
                    fields.append(element('div',{class:'col-12 small'},person.mask||'지급정보 연결됨'));
                    card.append(action('일회성 수기 입력으로 전환',()=>{
                        if(!current())return;
                        delete person.instructor_id;delete person.mask;delete person.defaultRate;
                        render('ib-person-'+person.id);edited();
                    }));
                }else if(!person.chooseFirst){
                input('ib-person-'+person.id,'강사명',fields,person.name,value=>{
                    person.name=value;
                    rows.querySelectorAll('option').forEach(o=>{
                        if(o.value===person.id)o.textContent=person.name.trim()||'강사 '+(idx+1);
                    });
                    edited();
                },{maxlength:'100'});
                for (const [kind,label] of [['identity','강사 신분증'],['bank','계좌사본']]) {
                    const id='ib-file-'+person.id+'-'+kind;
                    const f=element('input',{id,type:'file',class:'form-control',accept:'.pdf,.png,.jpg,.jpeg'});
                    const status=element('span',{class:'small'});
                    const slot=person.id+':'+kind;
                    status.textContent=files.has(slot)?'선택됨':person[kind]?'저장된 증빙':'';
                    f.addEventListener('change',()=>{
                        if (!current()||!f.files?.length)return;
                        const file=f.files[0];f.value='';
                        if (!/\.(pdf|png|jpe?g)$/i.test(file.name)||file.size<1||file.size>10485760){
                            message.textContent='PDF·PNG·JPG 파일을 10MB 이내로 선택해 주세요.';return;
                        }
                        files.set(slot,file);status.textContent='선택됨';edited();
                    });
                    appendField(fields,f,label);
                    f.after(status);
                }
                }
                if(person.chooseFirst)card.append(action('일회성 수기 입력으로 전환',()=>{delete person.chooseFirst;render('ib-person-'+person.id);}));
                if(pickTeacher)card.append(action('등록 강사 선택',()=>pickTeacher(p=>{
                    if(!current()||!state.payees.includes(person))return false;
                    if(state.payees.some(x=>x!==person&&x.instructor_id===p.id)){message.textContent='이미 추가된 강사입니다.';return;}
                    if(['identity','bank'].some(k=>files.has(person.id+':'+k)||person[k])&&!root.confirm('선택한 수기 증빙을 등록 강사 정보로 바꿀까요?'))return false;
                    for(const k of ['identity','bank']){files.delete(person.id+':'+k);delete person[k];}
                    delete person.chooseFirst;Object.assign(person,fromTeacher(p));
                    for(const item of state.cases)if(item.payeeId===person.id)item.rate=person.defaultRate;
                    render();edited();
                })));
                const remove=action('강사 삭제',()=>{
                    if(!current())return;
                    if(state.cases.some(c=>c.payeeId===person.id)){
                        message.textContent='이 강사의 지급 건을 먼저 삭제하거나 다른 강사를 선택해 주세요.';return;
                    }
                    files.delete(person.id+':identity');files.delete(person.id+':bank');
                    state.payees=state.payees.filter(p=>p!==person);
                    render(addPayee);edited();
                });
                card.append(remove);people.append(card);
            }
            addPayee.disabled=state.payees.length>=maxPayees;
            rows.replaceChildren();
            for(const [idx,item] of state.cases.entries()){
                const card=element('fieldset',{class:'border rounded-3 p-3 mb-2'});
                const fields=element('div',{class:'row g-2'});
                card.append(element('legend',{class:'h6 w-auto float-none'},'지급 건 '+(idx+1)),fields);
                const col=element('select',{id:'ib-payee-'+item.id,class:'form-select'});
                col.append(element('option',{value:''},'강사 선택'));
                state.payees.forEach((p,i)=>col.append(element('option',{value:p.id},p.name.trim()||'강사 '+(i+1))));
                col.value=item.payeeId;
                col.addEventListener('change',()=>{if(current()){if(item.payeeId===col.value)return;
                    item.payeeId=col.value;const p=state.payees.find(x=>x.id===col.value);
                    item.rate=p?.defaultRate||'';rates.value=item.rate;edited();}});
                appendField(fields,col,'강사');
                for(const [k,label,attrs] of [['title','교육 제목',{maxlength:'200'}],['at','교육 일시',{type:'datetime-local'}],
                    ['place','장소',{maxlength:'200'}],['gross','강사비 총액 (원)',{inputmode:'numeric','data-number-group':'won'}]]){
                    input('ib-'+k+'-'+item.id,label,fields,item[k],value=>{item[k]=value;edited();},attrs);
                }
                const rates=element('select',{id:'ib-rate-'+item.id,class:'form-select'});
                tax.fill(rates,item.rate,state.plannedOn,true);
                rates.addEventListener('change',()=>{if(current()){item.rate=rates.value;edited();}});
                appendField(fields,rates,'소득 구분');
                card.append(action('지급 건 삭제',()=>{
                    if(!current())return;
                    state.cases=state.cases.filter(c=>c!==item);render(addCase);edited();
                }));rows.append(card);
            }
            addCase.disabled=state.cases.length>=maxCases;
            importButton.disabled=addCase.disabled;
            (typeof focus==='string'?doc.getElementById(focus):focus)?.focus();
            recalc();
        }
        const addPayee=action('+ 수기 강사 추가',()=>{
            if(!current()||state.payees.length>=maxPayees)return;
            const id=random();
            state.payees.push({id,name:''});render('ib-person-'+id);edited();
        });
        function fromTeacher(p){
            return {instructor_id:p.id,name:p.name,mask:[p.bank_name,p.account_num_display,p.account_holder].join(' · '),defaultRate:tax.classify(p.default_income_rate)};
        }
        function addPayment(education={}){
            if(!current()||state.cases.length>=maxCases)return;
            const first=!state.payees.length;
            const teacher=education.teacher;
            let match=teacher&&state.payees.find(x=>x.instructor_id===teacher.id);
            if(teacher&&!match){
                if(state.payees.length>=maxPayees){message.textContent='강사 수를 확인해 주세요.';return;}
                match={id:random(),...fromTeacher(teacher)};state.payees.push(match);
            }else if(first)state.payees.push({id:random(),name:education.instructor||'',chooseFirst:!!(pickTeacher&&education.title&&!education.manual)});
            const id=random();
            const only=state.payees.length===1?state.payees[0]:null;
            const payeeId=match?.id||(only&&(first||!education.title)?only.id:'');
            state.cases.push({id,payeeId,at:education.at||'',place:education.place||'',title:education.title||'',gross:'',rate:match?.defaultRate||(payeeId&&only?.defaultRate)||''});
            render(education.title&&payeeId?'ib-gross-'+id:payeeId?'ib-title-'+id:'ib-payee-'+id);edited();
        }
        const addCase=action('일회성 수기 입력으로 전환',()=>addPayment({manual:true}));
        const picker=element('div',{class:'mt-2',hidden:''});
        const choices=element('select',{class:'form-select',id:'approvalInstructorEducationChoices','aria-label':'교육 선택'});
        const educationStatus=element('div',{class:'small my-1',role:'status'});
        let educationRows=[],educationRead=0,loadingEducation=null;
        const apply=action('선택한 교육 추가',()=>{
            const row=educationRows.find(r=>r.id===choices.value);
            if(!row||!current())return;
            addPayment(row);picker.hidden=true;
        });
        const close=action('닫기',()=>{educationRead++;picker.hidden=true;importButton.focus();});
        const importButton=action('교육 불러오기',async()=>{
            if(!current()||!loadEducation||state.cases.length>=maxCases)return;
            const request=++educationRead;
            picker.hidden=false;choices.hidden=true;apply.hidden=true;
            educationRows=[];educationStatus.textContent='교육을 불러오고 있습니다.';
            try{
                if(!loadingEducation)loadingEducation=Promise.resolve().then(loadEducation).finally(()=>{loadingEducation=null;});
                const result=await loadingEducation;
                if(!current()||request!==educationRead)return;
                educationRows=result;
                if(!result.length){educationStatus.textContent='불러올 교육이 없습니다. 직접 입력할 수 있습니다.';return;}
                choices.replaceChildren(...result.map(r=>element('option',{value:r.id},r.at.replace('T',' ')+' · '+r.title)));
                educationStatus.textContent='';choices.hidden=false;apply.hidden=false;
                if(doc.activeElement===importButton)choices.focus();
            }catch(_){
                if(current()&&request===educationRead)educationStatus.textContent='교육을 불러올 수 없습니다. 교육 열람 권한을 확인하거나 직접 입력해 주세요.';
            }
        });
        picker.append(educationStatus,choices,apply,close);
        const entry=element('div',{class:'d-flex flex-wrap gap-2 mb-2'});
        if(pickTeacher)entry.append(action('등록 강사 검색',()=>pickTeacher(p=>addPayment({teacher:p}))));
        if(loadEducation)entry.append(importButton);
        if(manageTeachers)entry.append(action('강사·출연자 관리',manageTeachers));
        entry.append(addCase);
        container.replaceChildren(heading,entry,picker,due,rows,people,addPayee,byPayee,summary,message);
        render();
        return Object.freeze({snapshot:draftCopy, files:()=>new Map(files), addSelectedEducation(education){
            if(!current()||state.cases.length||!education?.id||!education.title||!education.at)return false;
            addPayment(education);
            return true;
        },applyEvidence(receipts){
            for(const {personId,kind,id,file} of receipts){
                const key=personId+':'+kind,person=state.payees.find(p=>p.id===personId);
                if(!person||!['identity','bank'].includes(kind)||!uuid.test(id)||files.get(key)!==file)
                    error('EVIDENCE_STALE','선택한 증빙이 바뀌었습니다. 다시 확인해 주세요.');
            }
            for(const {personId,kind,id} of receipts){
                state.payees.find(p=>p.id===personId)[kind]=id;
                files.delete(personId+':'+kind);
            }
            render();edited();
        }, restore(saved){
            // Undo/account switching belongs to the caller. File bytes never enter the JSON draft.
            files.clear();
            educationRead++;picker.hidden=true;educationRows=[];
            state={payees:[],cases:[],plannedOn:typeof saved?.plannedOn==='string'?saved.plannedOn:tax.today()};
            if(Array.isArray(saved?.payees)&&Array.isArray(saved?.cases)){
                const validId=value=>typeof value==='string'&&uuid.test(value);
                state.payees=saved.payees.filter(x=>x&&validId(x.id)&&typeof x.name==='string').slice(0,maxPayees)
                    .map(p=>({id:p.id,name:p.name,...(validId(p.instructor_id)?{
                        instructor_id:p.instructor_id,defaultRate:tax.classify(p.defaultRate)
                    }:p.chooseFirst===true&&!p.identity&&!p.bank?{chooseFirst:true}:{}),identity:validId(p.identity)?p.identity:undefined,bank:validId(p.bank)?p.bank:undefined}));
                state.cases=saved.cases.filter(x=>x&&validId(x.id)).slice(0,maxCases)
                    .map(c=>Object.fromEntries(['id','payeeId','at','place','title','gross','rate'].map(k=>[k,typeof c[k]==='string'?c[k]:''])));
            }
            for(const item of state.cases)item.rate=tax.classify(item.rate);
            message.textContent='';render();
        }});
    }
    const api = Object.freeze({collect,approvalText,localDateTime,payeeSummary,mount,maxPayees,maxCases});
    if (typeof module !== 'undefined' && module.exports) module.exports=api;
    else root.ApprovalInstructorBatch=api;
})(globalThis);
