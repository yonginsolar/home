/* 회계 관리 · 예산 및 발전소 손익 1.0.1 — loaded by intent, no timers or persistence. */
(() => {
 'use strict';
 const $=id=>document.getElementById(id), esc=s=>String(s??'').replace(/[&<>"']/g,t=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[t]));
 const num=n=>Number(n).toLocaleString('ko-KR'), won=n=>num(n)+'원', total=(r,k)=>r.reduce((v,x)=>v+x[k],0);
 const btn=(label,action,id='',strong=false)=>`<button type="button" class="btn btn-sm btn-${strong?'primary':'outline-secondary'}" data-do="${action}" data-id="${esc(id)}">${esc(label)}</button>`;
 const options=(pairs,key)=>pairs.map(([k,v])=>`<option value="${esc(k)}"${String(k)===String(key)?' selected':''}>${esc(v)}</option>`).join('');
 const label=(name,field)=>`<label class="ab-field">${esc(name)}${field}</label>`;
 const select=(id,opts,key)=>`<select id="${id}" class="form-select" data-erp-query-control>${options(opts,key)}</select>`;
 const sumBox=rows=>`<div class="ab-summary">${rows.map(([t,v,s=''])=>`<div><small>${t}</small><strong>${v}</strong>${s?`<small>${s}</small>`:''}</div>`).join('')}</div>`;
 function table(head,body){
   return `<table class="ab-table"><thead><tr>${head.map(x=>`<th scope="col">${x}</th>`).join('')}</tr></thead><tbody>${body.map(row=>`<tr>${row.map((x,i)=>`<td data-label="${head[i]}">${x}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
 }
 const pct=(n,d)=>d>0?(100*n/d).toFixed(1)+'%':'—';
 function progress(a,income){
   const used=a.actual+a.pending, rate=a.confirmed?100*used/a.confirmed:used>0?Infinity:0;
   const [tone,state]=income?(rate>=100?['good','목표 달성']:rate>=75?['good','순조']:rate>=55?['mid','진행']:['warn','부진']):
    rate>=100?['bad','초과']:rate>=85?['warn','주의']:rate>=65?['mid','진행']:['good','여유'];
   return `<span class="ab-rate ${tone}">${pct(used,a.confirmed)} ${state}<i><b style="width:${Math.min(100,Math.max(0,rate))}%"></b></i></span>`;
 }
 let owner,api,view='',year,month='',type='expense',data,version=0,popup,busy=false,changed=false;
 const hints=new Map();
 const live=()=>owner&&api?.id()===owner;
 const visible=()=>live()&&!document.hidden&&!window.frameElement?.hidden;
 const nowYear=()=>Number(new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'}).slice(0,4));
 const root=()=>$(view),body=()=>root()?.querySelector('.ab-body');
 function close(force=false){
   if(!force&&(busy||changed&&!confirm('입력한 예산 변경을 취소할까요?')))return false;
   if(popup){popup.close();popup.remove();popup=null;}
   changed=false;busy=false;return true;
 }
 function clear(){
   ++version;close(true);data=null;owner=null;api=null;view='';hints.clear();
   for(const id of ['tabBudget','tabPlantPnl'])$(id)?.replaceChildren();
   document.querySelectorAll('[data-budget-hint]').forEach(n=>n.replaceChildren());
 }


 function attach(config){
   if(owner!==config.id()){clear();year=config.year();type='expense';month='';}
   api=config;owner=config.id();
 }
 function buttonBar(){
   const budget=view==='tabBudget';
   root().innerHTML=`<section class="ab-wrap"><div class="ab-top">
   ${label('회계연도',select('abYear',Array.from({length:Math.max(12,nowYear()-year+4)},(_,i)=>[nowYear()+3-i,(nowYear()+3-i)+'년']),year))}
   ${budget?`<div class="ab-switch">${btn('지출 예산','expense')}${btn('수입(매출) 목표','revenue')}</div><div id="abActions"></div>`:
     label('조회 기간',select('abMonth',[['','연간 누적'],...Array.from({length:12},(_,i)=>[i+1,i+1+'월'])],month))}
   </div><div class="ab-body" aria-live="polite"></div></section>`;
   root().onchange=e=>{
     if(e.target.id==='abYear')year=Number(e.target.value);
     else if(e.target.id==='abMonth')month=e.target.value;
     else return;
     refresh();
   };
   root().onclick=click;
 }
 const note=t=>`<p class="ab-note">${t}</p>`;
 function segment(){
   root().querySelectorAll('.ab-switch button').forEach(b=>b.setAttribute('aria-pressed',String(type===b.dataset.do)));
 }
 async function refresh(){
   const visit=++version, budget=view==='tabBudget';
   data=null;hints.clear();segment();
   if(budget){$('abActions').innerHTML='';}
   body().innerHTML=note(budget?'예산과 집행 내역 확인 중…':'발전소 손익 확인 중…');
   try{
     const result=await api.read(budget?'erp_budget_overview':'erp_plant_pnl',budget?{p_year:year}:{p_year:year,p_month:Number(month)||null});
     if(!live()||visit!==version)return;
     data=result;
     if(budget)renderBudget();else renderPlants();
   }catch{
     if(live()&&visit===version)body().innerHTML=note('자료를 확인하지 못했습니다. '+btn('다시 확인','retry'));
   }
 }


 const adjName=a=>a.kind==='transfer'?'전용':'추경';
 function renderBudget(){
   const income=type==='revenue',items=data.items.filter(x=>x.type===type),un=data.unmapped.filter(x=>x.kind===type);
   const budget=total(items,'confirmed'),actual=total(items,'actual'),held=total(items,'pending'),left=budget-actual-held;
   const changes=data.adjustments.filter(a=>items.some(x=>x.id===a.target)||data.history.some(h=>h.id===a.target&&h.detail.type===type));
   const history=data.history.filter(h=>h.detail.type===type||items.some(x=>x.id===h.id));
   const kpi=income?[['연간 수입(매출) 목표',won(budget)],['누적 실제 매출·수입액',won(actual)],['목표 대비 달성률',pct(actual,budget)],
     [left<0?'목표 초과 달성액':'남은 목표 매출액',won(Math.abs(left))]]:
     [['확정 지출 예산',won(budget)],['실제 집행액',won(actual)],['결재 진행액',won(held)],['가용 예산 잔액',won(left),'확정 − 집행 − 진행']];
   const head=income?['수입(매출) 항목 · 연결 계정과목','당초 목표','추경 조정','연간 목표','실제 매출·수입','남은 목표액','목표 달성률']:
     ['지출 예산 항목 · 연결 계정과목','본예산','추경·전용','확정 예산','실제 집행액','결재 진행액','가용 잔액','집행률'];
   segment();
   $('abActions').innerHTML=(data.editable?btn('+ 항목 추가','add','',true)+(items.length?btn(income?'추경(총회)':'추경(총회) · 전용(이사회)','adjust'):''):'')+
      (data.items.length?btn('총회·결산용 표','print'):'');
   body().innerHTML=(un.length?`<div class="ab-alert">예산 미연결 계정 ${un.length}건 · ${esc(un[0].account)} ${won(un[0].total)}${un.length>1?' 외':''} (집계 제외)
      ${data.editable&&items.length?btn('예산 항목에 연결','map'):''}
      ${un.length>1?`<details><summary>미연결 내역</summary>${un.map(a=>esc(a.account)+' '+won(a.total)).join(' · ')}</details>`:''}</div>`:'')+
     (items.length?sumBox(kpi)+table(head,items.map(a=>[
       `<button type="button" class="ab-link" data-do="item" data-id="${a.id}">${esc(a.name)}</button><small>${esc(a.accounts.join(' · ')||'연결 계정 없음')}</small>`,
       num(a.base),(a.delta>0?'+':'')+num(a.delta),`<b>${num(a.confirmed)}</b>`,num(a.actual),...(income?[]:[num(a.pending)]),
       num(a.confirmed-a.actual-a.pending),progress(a,income)])) : note(`${year}년 ${income?'수입(매출) 목표가':'지출 예산이'} 등록되지 않았습니다.`))+
     (changes.length?`<details class="ab-history"><summary>${income?'추경':'추경·전용'} 이력 (${changes.length})</summary>
       ${changes.map(a=>`<div>${a.date} · ${adjName(a)} · ${a.source?esc(a.source_name)+' → ':''}${esc(a.target_name)} <b>${won(a.amount)}</b>
        ${a.cancelled_at?'취소 · '+esc(a.cancel_reason):data.editable?btn('수정','adjust',a.id)+btn('취소','cancel',a.id):''}
        <small>${a.source?'이사회':'총회'} · ${esc(a.resolution)}</small></div>`).join('')}</details>`:'')+
     (history.length?`<details class="ab-history"><summary>항목·계정 변경 이력 (${history.length})</summary>
       ${history.map(h=>`<div>${new Date(h.date).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'})} · ${{save:h.detail.before==null?'등록':'수정',map:'계정 연결',deactivate:'비활성화',assembly:'총회 의결'}[h.action]}
         · ${esc(h.detail.name)} ${won(h.detail.base)} <small>${esc(h.detail.accounts.join(' · '))}</small></div>`).join('')}</details>`:'');
 }
 function renderPlants(){
   const {plants,hq,months}=data;
   if(!plants.length){body().innerHTML=note('등록된 발전소가 없습니다. 발전소 관리에서 발전소를 등록해 주세요.');return;}
   const power=plants.filter(p=>p.kwh!=null),rev=total(plants,'sales'),cost=total(plants,'operating')+total(plants,'interest');
   const head=['발전소명(사업 구분)','실제 발전량(kWh)','전력 매출','유지관리·임대료·운영비','이자비용','발전소 순손익','kWh당 매출 / 비용'];
   const row=p=>{const expense=p.operating+p.interest;
     return [`<button type="button" class="ab-link" data-do="site" data-id="${p.id}">${esc(p.name)}</button><small>${esc(p.category)}</small>`,
       p.kwh==null?'—':num(p.kwh)+(p.covered<months?`<small>${p.covered}/${months}개월 수집</small>`:''),
       num(p.sales),num(p.operating),num(p.interest),`<b>${num(p.sales-expense)}</b>`,p.kwh>0&&p.covered===months?
       `${(p.sales/p.kwh).toFixed(1)} / ${(expense/p.kwh).toFixed(1)}`:'—'];};
   const common=hq?hq.operating+hq.interest:0;
   body().innerHTML=sumBox([['누적 발전량',power.length?num(total(power,'kwh'))+' kWh':'—',`발전량 확인 ${power.length}/${plants.length}곳`],
     ['발전소 매출 합계',won(rev)],['발전소 비용 합계',won(cost)],['발전소 순손익 합계',won(rev-cost)]])+
     table(head,plants.map(row))+note(`본사(조합 공통) · 매출 ${won(hq?.sales||0)} · 비용 ${won(common)} · 전체 장부 순손익 ${won(rev-cost+(hq?.sales||0)-common)}`);
 }
 function ledger(lines){
   return lines.length?table(['일자','구분','계정과목','적요','금액'],lines.map(l=>[l.date,l.type==='expense'?'지출':'수입',esc(l.account),esc(l.memo),won(l.amount)])):note('해당 기간 전표가 없습니다.');
 }


 async function site(button,key){
   const tr=button.closest('tr');
   if(tr.nextElementSibling?.classList.contains('ab-extra')){tr.nextElementSibling.remove();button.setAttribute('aria-expanded','false');return;}
   const next=document.createElement('tr');next.className='ab-extra';
   const cell=next.insertCell();cell.colSpan=7;cell.textContent='전표 확인 중…';tr.after(next);
   button.setAttribute('aria-expanded','true');
   try{
     const result=await api.read('erp_plant_pnl',{p_year:year,p_month:Number(month)||null,p_site:key});
     if(live()&&next.isConnected)cell.innerHTML=ledger(result);
   }catch{cell.textContent='조회 실패 · 발전소를 접었다가 다시 열어 주세요.';}
 }
 const money=(id,v='',min='0')=>`<input type="number" class="form-control" required data-number-group step="1" ${min?'min="'+min+'"':''} id="${id}" value="${v}">`;
 const field=(id,v='',max=500)=>`<input class="form-control" type="text" maxlength="${max}" id="${id}" value="${esc(v)}">`;
 function amount(id,negative=false){
   const s=ERPNumberInput.raw($(id).value);
   if(!$(id).validity.valid||!/^-?\d+$/.test(s)||(!negative&&Number(s)<0)||!Number.isSafeInteger(Number(s)))throw Error('원 단위 정수 금액을 입력해 주세요.');
   return Number(s);
 }
 function sheet(title,html,onSave,save='저장'){
   if(!close())return;
   const box=popup=document.createElement('dialog');
   box.className='ab-wrap ab-modal';
   box.setAttribute('aria-labelledby','abTitle');
   box.innerHTML=`<form novalidate><header><h2 id="abTitle">${esc(title)}</h2>${btn('닫기','close')}</header>${html}<div class="ab-error" role="alert"></div>${onSave?`<footer><button type="submit" class="btn btn-primary">${save}</button></footer>`:''}</form>`;

   box.oncancel=e=>{e.preventDefault();close();};
   box.onclick=click;
   box.oninput=()=>{changed=!!onSave;};
   box.onsubmit=e=>{
     e.preventDefault();
     if(!busy&&onSave)try{onSave();}catch(err){box.querySelector('.ab-error').textContent=err.message;}
   };
   document.body.append(box);box.showModal();
   return box;
 }
 async function save(action,payload){
   if(!data?.editable||!visible()||busy)return;
   const box=popup,err=box.querySelector('.ab-error'), controls=[...box.querySelectorAll('button,input,select')].filter(i=>!i.disabled);
   const args={p_year:year,p_revision:data.revision,p_action:action,p_data:payload};
   const proof=JSON.stringify(args);
   if(box.proof!==proof){box.proof=proof;box.request=crypto.randomUUID();}
   args.p_request=box.request;
   busy=true;err.textContent='저장 중…';controls.forEach(n=>n.disabled=true);
   try{
     await api.read('erp_budget_change',args,true);
     if(!live()||box!==popup)return;
     close(true);await refresh();
   }catch(e){
     if(!live()||box!==popup)return;
     busy=false;controls.forEach(n=>n.disabled=false);
     const msg=String(e.message||'');
     err.textContent=e.code==='PT409'?'다른 화면에서 변경했습니다. 입력 내용을 확인하고 최신 예산을 다시 열어 주세요.':
       e.code==='23505'?'같은 이름의 항목 또는 이미 연결된 계정과목이 있습니다.':
       msg.includes('BUDGET_IN_USE')?'결재 진행 중이거나 추경·전용 이력이 적용 중인 항목입니다.':
       msg.includes('BUDGET_RANGE')?'조정 후 예산이 음수이거나 입력 한도를 초과합니다.':
       e.code==='42501'?'현재 수정 권한을 확인해 주세요.':'저장 결과를 확인하지 못했습니다. 같은 내용으로 다시 저장해도 중복되지 않습니다.';
     if(e.code==='PT409')err.insertAdjacentHTML('beforeend',btn('최신 예산 확인','reload'));
   }
 }
 function itemEditor(a){
   const editable=data.editable, inc=type==='revenue';
   const blocked=new Set(data.items.filter(i=>i!==a).flatMap(i=>i.accounts));
   const candidates=data.catalog.filter(([t,k])=>t===type&&!blocked.has(k)).map(v=>v[1]);
   const selected=new Set(a?.accounts||[]);
   const box=sheet(a?a.name:'항목 추가 · '+(inc?'수입 목표':'지출 예산'),(editable?
    label('항목명',field('abName',a?.name,120))+label(inc?'당초 목표 (원)':'본예산 (원)',money('abBase',a?.base))+
    label('근거·비고',field('abNote',a?.note))+
    `<div class="ab-field"><label for="abAccount">연결 계정과목</label><div id="abTags"></div><input type="search" id="abAccount" class="form-control" placeholder="계정과목 검색"><div id="abChoices"></div></div>`:
    note(esc(a?.note||'')+' '+esc([...selected].join(' · '))))+
    (a?`<div id="abLines">내역 확인 중…</div>${editable?btn('항목 비활성화','disable',a.id):''}`:''),editable?()=>{
      const name=$('abName').value.trim();
      if(!name)throw Error('항목명을 입력해 주세요.');
      if($('abAccount').value.trim())throw Error('검색한 계정을 선택하거나 검색어를 지워 주세요.');
      return save('save',{id:a?.id||null,type,name,base:amount('abBase'),note:$('abNote').value.trim(),accounts:[...selected]});
    }:null);
   if(!box)return;
   if(editable){
     const input=$('abAccount');
     const paint=()=>{
       $('abTags').innerHTML=[...selected].map(k=>btn(k+' ×','untag',k)).join('');
       const q=input.value.trim().replace(/\s/g,'');
       const hits=q?candidates.filter(k=>!selected.has(k)&&k.replace(/\s/g,'').includes(q)):[];
       $('abChoices').innerHTML=q?(hits.slice(0,8).map(k=>btn('+ '+k,'tag',k)).join('')||'연결 가능한 계정이 없습니다.'):'';
     };
     input.addEventListener('input',paint);
     box.addEventListener('click',e=>{
       const b=e.target.closest('[data-do]');if(!b||!['tag','untag'].includes(b.dataset.do))return;
       if(b.dataset.do==='tag')selected.add(b.dataset.id);else selected.delete(b.dataset.id);
       changed=true;input.value='';paint();input.focus();
     });
     paint();
   }
   if(a)detail(a.id);
 }
 async function detail(id){
   const box=popup,el=$('abLines');
   try{
    const r=await api.read('erp_budget_item_detail',{p_year:year,p_item:id});
    if(!live()||box!==popup)return;
    el.innerHTML='<h3>최근 확정 전표</h3>'+ledger(r.lines.map(x=>({...x,date:x.day,type})))+
     '<h3>결재 진행 문서</h3>'+(r.pending.length?r.pending.map(x=>`<p>${x.day} · ${esc(x.title)} · ${won(x.amount)} · ${esc(x.status)}</p>`).join(''):note('진행 중인 결재가 없습니다.'));
   }catch{if(box===popup)el.innerHTML=note('조회 실패 '+btn('다시 확인','detail',id));}
 }
 function adjust(item){
   const rows=data.items.filter(a=>a.type===type).map(a=>[a.id,a.name]),transfer=type==='expense'&&rows.length>1;
   const keys=[['supplement','추가경정예산 — 총회(임시·대의원총회) 의결 필수']];
   if(transfer)keys.push(['transfer','예산 전용 — 총회 위임 범위 내 이사회 의결']);
   const box=sheet(item?'추경·전용 수정':type==='expense'?'추경(총회) · 전용(이사회)':'추경(총회)',
     label('구분',select('abKind',keys,item?.kind))+
     label('전출 항목',select('abSource',rows,item?.source))+
     label('대상 예산 항목',select('abTarget',rows,item?.target))+
     label('금액 (원) · 추경 감액은 - 입력',money('abDelta',item?.amount,''))+
     label('의결일',`<input class="form-control" id="abDate" type="date" value="${item?.date||''}">`)+
     label('의결 근거',field('abResolution',item?.resolution)),()=>{
       const kind=$('abKind').value,move=kind==='transfer',resolution=$('abResolution').value.trim(),date=$('abDate').value;
       if(!resolution||Number(date.slice(0,4))!==year)throw Error('해당 연도의 의결일과 의결 근거를 입력해 주세요.');
       const delta=amount('abDelta',!move);
       if(!delta)throw Error('0원은 반영할 수 없습니다.');
       return save('adjust',{id:item?.id||null,kind,authority:move?'board':'general_assembly',resolution,date,amount:delta,
         source:move?$('abSource').value:null,target:$('abTarget').value});
     },'반영하기');

   const sync=()=>{
     const move=$('abKind').value==='transfer',old=$('abTarget').value;
     $('abSource').parentElement.hidden=!move;
     $('abTarget').innerHTML=options(rows.filter(([k])=>!move||k!==$('abSource').value),old);
     $('abResolution').placeholder=move?'이사회명 · 총회 위임 근거':'총회명 · 의결 내용';
   };
   if(box){$('abKind').onchange=$('abSource').onchange=sync;sync();}
 }
 function report(){
   const html=['revenue','expense'].map(t=>{
     const inc=t==='revenue',rows=data.items.filter(a=>a.type===t);
     const row=a=>[esc(a.name),num(a.base),num(a.delta),num(a.confirmed),num(a.actual),num(a.confirmed-a.actual),pct(a.actual,a.confirmed)];
     return `<h3>${inc?'수입 목표 대비 실적':'지출 예산 대비 집행 실적'}</h3>`+(rows.length?
       table(['항목',inc?'당초 목표':'본예산',inc?'추경':'추경·전용',inc?'연간 목표':'확정 예산','실적','차이',inc?'달성률':'집행률'],
       [...rows.map(row),row({name:'합계',base:total(rows,'base'),delta:total(rows,'delta'),confirmed:total(rows,'confirmed'),actual:total(rows,'actual')})]):note('등록 항목 없음'));
   }).join('');
   sheet(year+'년 총회·결산용 예산 대비 실적표',html+
    (data.unmapped.length?note('미연결 계정 제외: '+data.unmapped.map(u=>esc(u.account)+' '+won(u.total)).join(' · ')):'')+
    btn('인쇄 / PDF','output','',true));
 }


 function click(e){
   const b=e.target.closest('[data-do]')||e.target.closest('tr')?.querySelector('.ab-link');
   if(!b||!visible()||busy)return;
   const {do:op,id}=b.dataset;
   if(op==='close')return close();
   if(op==='reload'){if(close())refresh();return;}
   if(op==='retry')return refresh();
   if(op==='expense'||op==='revenue'){type=op;segment();if(data)renderBudget();return;}
   if(!data)return;
   const a=data.items?.find(x=>x.id===id),adj=data.adjustments?.find(x=>x.id===id);
   switch(op){
    case 'print':return report();
    case 'output':
     document.body.classList.add('ab-print');
     try{window.print();}finally{document.body.classList.remove('ab-print');}
     return;
    case 'site':return site(b,id);
    case 'add':case 'item':return itemEditor(a);
    case 'detail':return detail(id);
    case 'adjust':return adjust(adj);
    case 'cancel':return sheet('조정 취소',note(esc(adj.target_name)+' · '+won(adj.amount))+label('취소 사유',field('abCancel')),()=>{
       const reason=$('abCancel').value.trim();
       if(!reason)throw Error('취소 사유를 입력해 주세요.');
       return save('cancel',{id,reason});
    },'조정 취소');
    case 'disable':if(confirm(a.name+' 항목을 비활성화하고 계정 연결을 해제할까요?'))save('deactivate',{id});return;
    case 'map':return sheet('예산 항목에 연결',
     label('미연결 계정',select('abFrom',data.unmapped.filter(x=>x.kind===type).map(x=>[x.account,x.account+' · '+won(x.total)])))+
     label('연결할 예산 항목',select('abTo',[['','선택하세요'],...data.items.filter(x=>x.type===type).map(x=>[x.id,x.name])])),()=>{
       if(!$('abTo').value)throw Error('연결할 예산 항목을 선택하세요.');
       return save('map',{id:$('abTo').value,account:$('abFrom').value});
     },'연결 저장');
   }
 }
 async function hint(config,node,year1,kind,account,value,docId){
   attach(config);
   const seq=node.dataset.visit,visit=version;
   node.replaceChildren();node.classList.remove('ab-over');
   if(!account||!kind||!Number.isSafeInteger(value)||!value||!visible()||!year1)return;
   const current=()=>live()&&node.isConnected&&node.dataset.visit===seq&&version===visit;
   if(!hints.has(year1))hints.set(year1,api.read('erp_budget_overview',{p_year:year1,p_mode:'balances'}).then(r=>r.items));
   try{
     const items=await hints.get(year1);
     if(!current())return;
     const a=items.find(x=>x.type===kind&&(x.accounts.includes(account)||docId&&x.id===account));
     if(!a)return;
     const existing=docId?a.linked?.[docId]||0:0;
     const remaining=a.confirmed-a.actual-a.pending+existing;
     node.classList.toggle('ab-over',kind==='expense'&&remaining-value<0);
     node.textContent=kind==='expense'?
       `연결 예산: ${a.name} · 현재 잔액 ${won(remaining)} → 반영 후 ${won(remaining-value)} (집행률 ${pct(a.confirmed-remaining+value,a.confirmed)})`:
       `연결 수입 목표: ${a.name} · 반영 후 누적 ${won(a.actual+value)} (목표 달성률 ${pct(a.actual+value,a.confirmed)})`;
   }catch{
     if(!current())return;
     node.textContent='예산 잔액을 확인하지 못했습니다. ';
     const b=document.createElement('button');b.type='button';b.className='ab-link';b.textContent='다시 확인';
     b.onclick=()=>{hints.delete(year1);hint(config,node,year1,kind,account,value,docId);};node.append(b);
   }
 }
 window.AccBudget=Object.freeze({
  clear,hint,dirty:()=>changed||busy,
  open(config,id){
    attach(config);
    if(!visible())return;
    if(view===id&&popup)return;
    if(view!==id){if(view)root()?.replaceChildren();view=id;buttonBar();}
    return refresh();
  },
  leave(){++version;hints.clear();},
  invalidate(){hints.clear();if(view&&visible()&&root()?.classList.contains('active')&&!popup)refresh();}
 });
})();
