/* 회계 관리 · 예산 및 발전소 손익 1.7.3 — loaded by intent, no timers or persistence. */
(() => {
 'use strict';
 const $=id=>document.getElementById(id), esc=s=>String(s??'').replace(/[&<>"']/g,t=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[t]));
 const num=n=>Number(n).toLocaleString('ko-KR'), won=n=>num(n)+'원', total=(r,k)=>r.reduce((v,x)=>v+x[k],0);
 // Keep the editable cap independent of the booked share after refunds and corrections.
 const capped=(x,net)=>Math.min(x.fixed_amount,Math.max(0,net));
 const applied=x=>x.applied_fixed??capped(x,x.total);
 const portion=(x,id)=>x.id===id?applied(x):x.total-applied(x);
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
    used>a.confirmed?['bad','초과']:used===a.confirmed?['mid',used?'소진':'']:rate>=85?['warn','주의']:rate>=65?['mid','진행']:['good','여유'];
   return `<span class="ab-rate ${tone}">${pct(used,a.confirmed)} ${state}<i><b style="width:${Math.min(100,Math.max(0,rate))}%"></b></i></span>`;
 }
 let owner,api,view='',year,baseYear,yearPicked,month='',type='expense',data,version=0,popup,busy=false,changed=false;
 const hints=new Map();
 const live=()=>owner&&api?.id()===owner;
 const visible=()=>live()&&!document.hidden&&!window.frameElement?.hidden;
 const nowYear=()=>Number(new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'}).slice(0,4));
 const root=()=>$(view),body=()=>root()?.querySelector('.ab-body');
 function close(force=false){
   if(!force&&(busy||changed&&!confirm(view==='tabBudget'?'입력한 예산 변경을 취소할까요?':'입력한 사업 변경을 취소할까요?')))return false;
   if(popup){popup.cleanup?.();popup.close();popup.remove();popup=null;}
   changed=false;busy=false;return true;
 }
 function clear(){
   ++version;close(true);data=null;owner=null;api=null;view='';hints.clear();
   for(const id of ['tabBudget','tabPlantPnl'])$(id)?.replaceChildren();
   document.querySelectorAll('[data-budget-hint]').forEach(n=>n.replaceChildren());
 }


 function attach(config){
   if(owner!==config.id()){clear();year=config.year();baseYear=nowYear();yearPicked=false;type='expense';month='';}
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
     if(e.target.id==='abYear'){year=Number(e.target.value);yearPicked=true;}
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
   // A held workspace can survive the year boundary. Keep manual selections and open edits.
   const currentYear=nowYear();
   if(!popup && baseYear!==currentYear){
     if(!yearPicked && year===baseYear)year=api.year();
     baseYear=currentYear;
     const picker=root().querySelector('#abYear');
     if(picker){
       if(!Array.from(picker.options).some(o=>o.value===String(year)))picker.add(new Option(year+'년',year),0);
       picker.value=String(year);
     }
   }
   const visit=++version, budget=view==='tabBudget';
   data=null;hints.clear();segment();
   if(budget){$('abActions').innerHTML='';}
   body().innerHTML=note(budget?'예산과 집행 내역 확인 중…':api.projects?.()?'사업 손익 확인 중…':'발전소 손익 확인 중…');
   try{
     const result=await api.read(budget?'erp_budget_overview':api.projects?.()?'erp_project_pnl':'erp_plant_pnl',budget?{p_year:year}:{p_year:year,p_month:Number(month)||null});
     if(!live()||visit!==version)return;
     data=result;
     if(budget)renderBudget();else if(api.projects?.())renderProjects();else renderPlants();
   }catch{
     if(!live()||visit!==version)return;
     data=null;
     if(budget)$('abActions').replaceChildren();
     body().innerHTML=note('자료를 확인하지 못했습니다. '+btn('다시 확인','retry'));
   }
 }


 const adjName=a=>a.kind==='transfer'?'전용':'추경';
 function renderBudget(){
   const income=type==='revenue',items=data.items.filter(x=>x.type===type),un=data.unmapped.filter(x=>x.kind===type);
   const scopeOf=a=>a.scope||'operating';
   const pendingLink=label=>`<button type="button" data-do="pending" class="ab-link">${esc(label)}</button>`;
   const changes=data.adjustments.filter(a=>items.some(x=>x.id===a.target)||data.history.some(h=>h.id===a.target&&h.detail.type===type));
   const history=data.history.filter(h=>h.detail.connections?.some(x=>x.kind===type)||h.detail.type===type||items.some(x=>x.id===h.id));
   const title=capital=>income?(capital?'② 자금 조달 계획 (출자금 · 차입금)':'① 운영 수입(매출) 목표 (손익 기준)'):
      (capital?'② 시설 · 자금 지출 예산 (자산 취득 · 원금 상환)':'① 운영 지출 예산 (손익 기준)');
   function section(scope){
     const capital=scope==='capital',rows=items.filter(a=>scopeOf(a)===scope),missing=income||capital?null:data.unassigned;
     if(!rows.length&&(capital||!missing?.count))return '';
   const budget=total(rows,'confirmed'),actual=total(rows,'actual');
   const held=total(rows,'pending')+(missing?.amount||0),left=budget-actual-held;
     const kpi=income?[[capital?'자금 조달 목표':'연간 수입(매출) 목표',won(budget)],[capital?'누적 조달액':'누적 실제 매출·수입액',won(actual)],['목표 대비 달성률',pct(actual,budget)],
       [left<0?'목표 초과 달성액':capital?'남은 조달 목표액':'남은 목표 매출액',won(Math.abs(left))]]:
       [['확정 지출 예산',won(budget),'집행률 '+pct(actual+held,budget)+' · 결재 진행액 포함'],['실제 집행액',won(actual)],
        ['결재 진행액',held?pendingLink(won(held)):won(held),missing?.count?'미연결 '+missing.count+'건 포함':''],
        ['가용 예산 잔액',won(left),'확정 − 집행 − 진행']];
     const head=income?[capital?'조달 항목 · 연결 계정과목':'수입(매출) 항목 · 연결 계정과목','당초 목표','추경 조정','연간 목표',capital?'실제 조달액':'실제 매출·수입','남은 목표액','목표 달성률']:
       ['지출 예산 항목 · 연결 계정과목','본예산','추경·전용','확정 예산','실제 집행액','결재 진행액','가용 잔액','집행률'];
     const heading='<h3 class="ab-section-title">'+title(capital)+'</h3>';
     const info=!income&&!capital&&data.prior_salary_excluded?'<p class="small mb-2">2026-01-12 지급된 2025년 귀속 급여 1,500,000원은 2026년 예산 집행 집계에서 제외됨 · 장부 유지</p>':'';
     if(!rows.length)return heading+info+note(pendingLink('결재 진행액 '+won(held)+' · 미연결 '+missing.count+'건'));
     return heading+sumBox(kpi)+info+table(head,rows.map(a=>[
       `<button type="button" class="ab-link" data-do="item" data-id="${a.id}">${esc(a.name)}</button><small>${esc(linkedNames(a)||'연결 계정 없음')}</small>`,
       num(a.base),(a.delta>0?'+':'')+num(a.delta),`<b>${num(a.confirmed)}</b>`,num(a.actual),...(income?[]:[num(a.pending)]),
       num(a.confirmed-a.actual-a.pending),progress(a,income)]).concat(missing?.count?
       [[pendingLink('미연결 · '+missing.count+'건'),'—','—','—','—',num(missing.amount),'—','—']]:[]));
   }
   segment();
   const add=btn('+ 예산 항목 추가','add','',!data.items.length),booklet=btn('총회 자료집에서 불러오기','booklet');
   const map=btn('계정과목 연결 관리','map');
   $('abActions').innerHTML=(data.editable&&items.length?btn(income?'추경(총회)':'추경(총회) · 전용(이사회)','adjust'):'')+
      (data.items.length?btn('총회·결산용 표','print'):'')+
      (data.editable?(data.items.length?'<details><summary>예산 설정 ▾</summary><div class="ab-settings-list">'+add+map+booklet+'</div></details>':add+booklet):'');
   const settings=$('abActions').querySelector('details');
   if(settings){
     settings.onkeydown=e=>{if(e.key==='Escape'){settings.open=false;settings.querySelector('summary').focus();}};
     settings.onfocusout=e=>{if(e.relatedTarget&&!settings.contains(e.relatedTarget))settings.open=false;};
   }
   if(typeof paintOperatingRate==='function'&&data.subtotals)paintOperatingRate(data.subtotals.operating.expense,year);
   body().innerHTML=(un.length?`<div class="ab-alert">예산 미연결 계정 ${un.length}건 · ${esc(canonical(un[0].account))} ${won(un[0].total)}${un.length>1?' 외':''} (집계 제외)
      ${un.length>1?`<details><summary>미연결 내역</summary>${un.map(a=>esc(a.account)+' '+won(a.total)).join(' · ')}</details>`:''}</div>`:'')+
     section('operating')+section('capital')+
     (items.length?'':note(`${year}년 ${income?'수입(매출) 목표가':'지출 예산이'} 등록되지 않았습니다.`))+
     (changes.length?`<details class="ab-history"><summary>${income?'추경':'추경·전용'} 이력 (${changes.length})</summary>
       ${changes.map(a=>`<div>${a.date} · ${adjName(a)} · ${a.source?esc(a.source_name)+' → ':''}${esc(a.target_name)} <b>${won(a.amount)}</b>
        ${a.cancelled_at?'취소 · '+esc(a.cancel_reason):data.editable?btn('수정','adjust',a.id)+btn('취소','cancel',a.id):''}
        <small>${a.source?'이사회':'총회'} · ${esc(a.resolution)}</small></div>`).join('')}</details>`:'')+
     (history.length?`<details class="ab-history"><summary>항목·계정 변경 이력 (${history.length})</summary>
       ${history.map(h=>linkHistory(h,type)).join('')}</details>`:'');
 }
 const projectStatus=[['active','진행'],['completed','종료'],['inactive','비활성']];
 function renderProjects(){
   const {projects,hq}=data, rev=total(projects,'sales'),cost=total(projects,'operating')+total(projects,'interest');
   const common=(hq?.operating||0)+(hq?.interest||0), edit=api.editProjects();
   body().innerHTML=(edit&&projects.length?'<div class="text-end mb-2">'+btn('사업(프로젝트) 관리','projects')+'</div>':'')+
    sumBox([['사업 매출 합계',won(rev)],['사업 비용 합계',won(cost)],['사업 순손익 합계',won(rev-cost)]])+
    (projects.length?table(['사업명(구분)','매출','사업·운영비','이자비용','사업 순손익'],projects.map(p=>[
      '<button type="button" class="ab-link" aria-expanded="false" data-do="site" data-id="'+esc(p.id)+'">'+esc(p.name)+'</button><small>'+esc(p.category)+'</small>',
      won(p.sales),won(p.operating),won(p.interest),won(p.sales-p.operating-p.interest)])):
      note('등록된 사업이 없습니다.'+(edit?' ‘사업(프로젝트) 관리’에서 사업을 추가하면 사업별 손익이 자동 집계됩니다. '+btn('사업 추가','newProject','',true):'')))+
    note('본사(조합 공통) · 매출 '+won(hq?.sales||0)+' · 비용 '+won(common)+' · 전체 장부 순손익 '+won(rev-cost+(hq?.sales||0)-common));
 }
 async function projects(){
   if(!api.editProjects())return;
   const box=sheet('사업(프로젝트) 관리','<p role="status">사업 확인 중…</p>');
   if(!box)return;
   try{
     const rows=await api.read('erp_projects_list',{p_active_only:false});
     if(!live()||box!==popup||!box.isConnected)return;
     box.records=rows;
     box.querySelector('header').insertAdjacentHTML('afterend',btn('사업 추가','newProject','',true)+
        table(['사업명','상태','전표','관리'],rows.map(p=>[esc(p.name),new Map(projectStatus).get(p.status),num(p.linked),
          btn('수정','editProject',p.id)+(p.linked?'':btn('삭제','deleteProject',p.id))])));
     box.querySelector('[role="status"]').remove();
   }catch{
     if(!live()||box!==popup)return;
     box.querySelector('[role="status"]')?.remove();
     box.querySelector('.ab-error').innerHTML='목록을 불러오지 못했습니다. '+btn('다시 확인','projects');
   }
 }
 function projectEditor(p={}){
   if(!api.editProjects())return;
   sheet(p.id?'사업 수정':'사업 추가',
    label('사업명',field('prName',p.name,100))+label('구분',field('prCategory',p.category,60))+
    label('상태',select('prState',projectStatus,p.status||'active'))+label('정렬순서','<input class="form-control" id="prOrder" type="number" min="0" max="9999" step="1" value="'+Number(p.display_order||0)+'">')+
    label('메모',field('prMemo',p.memo)),()=>{
      const name=$('prName').value.trim(),order=$('prOrder').value;
      if(!name||name==='본사')throw Error('본사와 구분되는 사업명을 입력해 주세요.');
      if(!/^\d{1,4}$/.test(order))throw Error('정렬순서를 0~9999 사이로 입력해 주세요.');
      void writeProject(p.id?'update':'create',{id:p.id,updated_at:p.updated_at,name,category:$('prCategory').value.trim(),status:$('prState').value,display_order:Number(order),memo:$('prMemo').value.trim()});
    });
 }
 async function writeProject(action,payload){
   if(busy||!api.editProjects()||!visible())return;
   const box=popup;busy=true;
   box.querySelectorAll('input,select,button').forEach(n=>n.disabled=true);
   try{
     await api.read('erp_projects_manage',{p_action:action,p_payload:payload},true);
     if(!live()||popup!==box)return;
     close(true);api.resetProjects();await refresh();
   }catch(err){
     if(!live()||popup!==box)return;
     busy=false;box.querySelectorAll('input,select,button').forEach(n=>n.disabled=false);
     box.querySelector('.ab-error').textContent=err.code==='23505'?'같은 이름의 사업이 있습니다.':
      err.message?.startsWith('전표가')||err.message?.startsWith('사업명으로만')?err.message:'저장하지 못했습니다. 목록을 다시 확인해 주세요.';
   }
 }
 function renderPlants(){
   const {plants,hq,months}=data;
   if(!Array.isArray(plants))throw Error('invalid plants');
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
 function memoText(value){
   let text=accountingHistoryToPlainText(value);
   // Some legacy receipts stored entity-encoded tags.
   for(let pass=0;pass<2&&/(?:<\/?[a-z][^>]*>|&lt;)/i.test(text);pass++)text=accountingHistoryToPlainText(text);
   return esc(text).replace(/\n/g,'<br>');
 }
 const canonical=name=>/^(?:임직원)?급여$/.test(name.replace(/\s/g,''))?'임직원급여':name;
 const memberReceipt=a=>a&&data.member_sources?.find(row=>row.id===a.id);
 const receiptLabel=r=>r.source==='initial'?'첫 납입':'2회차 이후 납입';
 const linkedNames=a=>{
   const names=[...a.accounts];
   for(const x of data.connections||[])if(x.remainder_id===a.id)names.push(x.account);
   const labels=names.map(name=>{
     const split=data.connections?.find(x=>x.account===name&&x.remainder_id&&[x.id,x.remainder_id].includes(a.id));
     return split?name+' · '+won(portion(split,a.id)):canonical(name);
   });
   const direct=data.assigned?.find(row=>row.id===a.id);
   if(direct)labels.push('결재 지정 '+won(direct.amount));
   const r=memberReceipt(a);
   if(r)labels.unshift('출자 원장 자동 · '+receiptLabel(r)+' '+num(r.qty)+'건');
   return [...new Set(labels)].join(' · ');
 };
 function linkHistory(h,kind){
   const date=new Date(h.date).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'});
   if(h.action==='pending')return `<div>${date} · 결재 예정액 연결${h.detail.assignments.map(x=>
     `<small>${won(x.amount)} · ${esc(x.before||'지정 전')} → ${esc(x.to||'지정 해제')}</small>`).join('')}</div>`;
   if(h.action!=='connect')return `<div>${date} · ${{save:h.detail.before==null?'등록':'수정',map:'계정 연결',deactivate:'비활성화',assembly:'총회 의결'}[h.action]}
      · ${esc(h.detail.name)} ${won(h.detail.base)} <small>${esc(h.detail.accounts.join(' · '))}</small></div>`;
   const name=(a,n,b)=>esc(a||'연결 안 함')+(b?' '+won(n)+' / '+esc(b)+' 나머지':'');
   return `<div>${date} · 계정 연결 변경${h.detail.connections.filter(x=>x.kind===kind).map(x=>
    `<small>${esc(x.account)} · ${name(x.before,x.beforeFixed,x.beforeOther)} → ${name(x.to,x.fixed,x.other)}</small>`).join('')}</div>`;
 }
 const compact=name=>name.normalize('NFKC').replace(/[\s·ㆍ,_()（）/.-]/g,'');
 // Only make an offer if exactly one same-type target fits. Not an accounting rule.
 function recommend(row,items,links){
   const unique=(found,why)=>found.length===1?{id:found[0].id,why}:null;
   const key=compact(canonical(row.account));
   const alias=[...new Set(links.filter(x=>x.kind===row.kind&&compact(canonical(x.account))===key).map(x=>x.id))];
   if(alias.length)return unique(items.filter(a=>alias.includes(a.id)),'같은 계정의 기존 연결');
   if(key==='자산수증이익'&&row.kind==='revenue'&&row.total>1){
     const gifts=items.filter(a=>/^후원금(수익|수입)?$/.test(compact(a.name)));
     const dues=items.filter(a=>/^회비(수익|수입)?$/.test(compact(a.name)));
     if(gifts.length===1&&dues.length===1)return {id:gifts[0].id,other:dues[0].id,why:'금액 직접 입력'};
   }
   const match=(pattern,why,review=false)=>{
     const one=unique(items.filter(a=>pattern.test(compact(a.name))),why);
     return one?{...one,review}:null;
   };
   if(row.kind==='expense'&&key==='세금과공과'&&row.basis==='insurance'){
     const plan=links.find(x=>x.kind===row.kind&&compact(x.account)==='4대보험회사분');
     return plan?{id:plan.id,why:'전표 전체가 보험 관련 · 4대보험회사분과 같은 항목',review:true}:
        match(/인건비|4대보험/,'전표 전체가 보험 관련',true);
   }
   const exact=items.filter(a=>compact(a.name)===key);
   if(exact.length)return unique(exact,'항목명 일치');
   const rules=row.kind==='expense'?[
     [/^(임직원급여|퇴직급여|4대보험회사분|상여금|직원급여)$/,/인건비|급여및수당/],
     [/^(회의비|총회비|이사회비|총회운영비|이사회운영비)$/,/총회|이사회|회의비/],
     [/^(교육비|교육훈련비|조합원교육비)$/,/교육/],
     [/^(홍보비|광고선전비)$/,/홍보|광고선전/],
     [/^(지급임차료|임차료|부지임차료|임대료)$/,/임차료|임대료/],
     [/^(수선비|유지보수비|발전소유지관리비)$/,/유지보수|수선비|유지관리/],
     [/^(이자비용|지급이자)$/,/이자비용|지급이자|차입금이자/],
     [/^(세금과공과|세금과공과금)$/,/세금과공과|제세공과/],
     [/^(소모품비|사무용품비|통신비|우편료|도서인쇄비|사무관리비)$/,/사무관리비|사무운영비/],
     [/^(복리후생비|감가상각비|보험료|지급수수료|여비교통비)$/,null]
   ]:[
     [/^(전력판매수익|전력판매매출|전력매출|전력판매|SMP매출|REC매출|전력판매수입)$/i,/전력판매|발전수입|발전사업|전력매출/],
     [/^(이자수익|수입이자)$/,/수입이자|이자수익|이자수입/],
     [/^(회비수익|회비수입)$/,/회비/],
     [/^(후원금수익|후원금|후원금수입)$/,/후원금/]
   ];
   const rule=rules.find(([match])=>match.test(key));
   if(rule){
     const matches=items.filter(a=>rule[1]?rule[1].test(compact(a.name)):compact(a.name).includes(key));
     if(matches.length)return unique(matches,'계정 성격이 비슷한 항목');
   }
   if(row.kind==='expense'){
     if(key==='출장비'&&row.basis==='education')return match(/교육/,'교육 관련 출장 · 대상 확인',true);
     if(/^(소모품비|송금수수료|기타수수료|알림톡발송|인쇄제본|협회비|총회이사회|등록면허세|주민세재산세)$/.test(key))
       return match(/^(조합)?운영비$/,'조합 운영 관련 비용');
     if(/^(거래처경조사비|경조사비|도서구입|출장비|법인세)$/.test(key))
       return match(/^(조합)?운영비$/,'운영비 포함 여부 확인',true);
     if(/^(행사재료비|홍보물제작|컨설팅비)$/.test(key))
       return match(/^(일반)?사업비$/,'사업 관련 지출인지 확인',true);
   }
   if(row.kind==='revenue'&&/^(체험행사매출|행사재료비수입)$/.test(key))
     return match(/^사업(수익|수입)$/,'행사 사업 수입');
   if(row.kind==='revenue'&&/^(전력판매수익|전력판매매출|전력매출|전력판매|SMP매출|REC매출|전력판매수입)$/i.test(key))
     return unique(items.filter(a=>/^사업(수익|수입)$/.test(compact(a.name))),'전력 판매 수입');
   if(key.length>=3&&key!=='자산수증이익')return unique(items.filter(a=>compact(a.name).includes(key)),'계정명 포함');
   return null;
 }

 function ledger(lines){
   if(!Array.isArray(lines))throw Error('invalid ledger');
   return lines.length?table(['일자','구분','계정과목','적요','금액'],lines.map(l=>[l.date,l.type==='expense'?'지출':'수입',esc(l.account),memoText(l.memo),won(l.amount)])):note('해당 기간 전표가 없습니다.');
 }


 async function site(button,key){
   const tr=button.closest('tr');
   if(tr.nextElementSibling?.classList.contains('ab-extra')){tr.nextElementSibling.remove();button.setAttribute('aria-expanded','false');return;}
   const next=document.createElement('tr');next.className='ab-extra';
   const cell=next.insertCell();cell.colSpan=tr.cells.length;cell.textContent='전표 확인 중…';tr.after(next);
   button.setAttribute('aria-expanded','true');
   try{
     const result=await api.read(api.projects?.()?'erp_project_pnl':'erp_plant_pnl',{p_year:year,p_month:Number(month)||null,[api.projects?.()?'p_project':'p_site']:key});
     if(live()&&next.isConnected)cell.innerHTML=ledger(result);
   }catch{cell.textContent=api.projects?.()?'조회 실패 · 사업을 접었다가 다시 열어 주세요.':'조회 실패 · 발전소를 접었다가 다시 열어 주세요.';}
 }
 const money=(id,v='',min='0')=>`<input type="number" class="form-control" required data-number-group="${min?'won':'statement'}" step="1" ${min?'min="'+min+'"':''} id="${id}" value="${v}">`;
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
   document.body.append(box);ERPNumberInput.refresh(box);box.showModal();
   return box;
 }
 function afterBudgetSave(){
   const finish=api.budgetChanged?.(year);
   close(true);
   return refresh().finally(finish);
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
     await afterBudgetSave();
   }catch(e){
     if(!live()||box!==popup)return;
     busy=false;controls.forEach(n=>n.disabled=false);
     const msg=String(e.message||'');
     err.textContent=e.code==='PT409'?'다른 화면에서 변경했습니다. 입력 내용을 확인하고 최신 예산을 다시 열어 주세요.':
       e.code==='23505'?'같은 이름의 항목 또는 이미 연결된 계정과목이 있습니다.':
       msg.includes('BUDGET_SPLIT_IN_USE')?'계정 연결 관리에서 금액 나누기를 먼저 취소해 주세요.':
       msg.includes('BUDGET_SPLIT')?'나눌 금액과 두 예산 항목을 확인해 주세요.':
       msg.includes('BUDGET_TARGET')||msg.includes('BUDGET_DUPLICATE')?'계정별로 같은 구분의 예산 항목을 선택해 주세요.':
       msg.includes('BUDGET_ACCOUNT_SCOPE')?'예산 구분에 맞는 계정과목을 연결해 주세요.':
       msg.includes('BUDGET_IN_USE')?'결재 진행 중이거나 추경·전용 이력이 적용 중인 항목입니다.':
       msg.includes('BUDGET_RANGE')?'조정 후 예산이 음수이거나 입력 한도를 초과합니다.':
       e.code==='42501'?'현재 수정 권한을 확인해 주세요.':'저장 결과를 확인하지 못했습니다. 같은 내용으로 다시 저장해도 중복되지 않습니다.';
     if(e.code==='PT409')err.insertAdjacentHTML('beforeend',btn('최신 예산 확인','reload'));
   }
 }
 // Read only explicitly dated, unit-labelled, totalled tables. Numbers in the basis column are not money cells.
 function bookletPage(items,page,period){
   const clean=s=>s.normalize('NFKC').replace(/\s/g,'');
   const lines=[];
   for(const item of items.filter(t=>t.str?.replace(/[\s\x00-\x1F]/g,'')).sort((a,b)=>b.transform[5]-a.transform[5])){
     const [x,y]=item.transform.slice(4);
     let l=lines.at(-1);
     if(!l||l.y-y>Math.min(3.5,Math.abs(item.height)*.4))lines.push(l={y,cells:[]});
     l.cells.push({x,end:x+item.width,s:item.str.replace(/[\x00-\x1F]/g,' ').trim()});
   }
   for(const l of lines){
     l.cells.sort((a,b)=>a.x-b.x);
     l.text=clean(l.cells.map(c=>c.s).join(''));
   }
   const tables=[];
   let dated=false,unit=0,side='',table=null;
   const ambiguous=()=>{throw Error('BOOKLET_TABLE');};
   const amountCell=str=>{
     const s=clean(str).replace(/원$/,'');
     if(!/^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(s))ambiguous();
     const n=Number(s.replaceAll(',',''))*unit;
     if(!Number.isSafeInteger(n))ambiguous();
     return n;
   };
   for(const {text:t,cells} of lines){
     if(!table){
       const match=t.match(/((?:19|20)\d\d)년(?:도)?(?:수지|사업|세입세출|수입|지출|일반회계|본)?예산/);
       if(match){dated=Number(match[1])===period;side='';}
       if(!dated)continue;
       const u=t.match(/단위[:：]?(백만원|천원|원)/);
       if(u)unit=({원:1,천원:1000,백만원:1000000})[u[1]];
       if(/^(?:\d+[.)]?)?(?:수입|세입)예산/.test(t))side='revenue';
       if(/^(?:\d+[.)]?)?(?:지출|세출)예산/.test(t))side='expense';
       if(!side||!/^항목(?:산출근거|산출내역)?금액$/.test(t))continue;
       if(!unit)ambiguous();
       let pos=0;
       const cols=[[],[],[]];
       for(const c of cells){
         const len=clean(c.s).length;
         cols[pos<2?0:pos>=t.length-2?2:1].push(c);
         pos+=len;
       }
       const mid=a=>(a[0].x+a.at(-1).end)/2;
       if(!cols[0].length||!cols[2].length)ambiguous();
       const left=mid(cols[0]),right=mid(cols[2]),basis=cols[1].length?mid(cols[1]):null;
       table={rows:[],sum:0,split:basis?left+(basis-left)*.35:(left+right)/2,amount:basis?(basis+right)/2:(left+right)/2};
       continue;
     }
     const parts=[[],[],[]];
     for(const c of cells)parts[c.x>=table.amount?2:c.x<table.split?0:1].push(c.s);
     const [name,basis,raw]=parts.map(c=>c.join(' ').trim());
     const total=/^(수입|세입|지출|세출)?(?:합계|총계)$/.exec(clean(name+basis));
     if(total){
       if(total[1]&&/수입|세입/.test(total[1])!==(side==='revenue'))ambiguous();
       if(!table.rows.length||amountCell(raw)!==table.sum)ambiguous();
       tables.push({type:side,rows:table.rows,page});
       side='';table=null;continue;
     }
     if(!name||name.length>120||/소계|합계|총계/.test(clean(name))||!raw)ambiguous();
     const base=amountCell(raw);
     table.sum+=base;
     if(!Number.isSafeInteger(table.sum))ambiguous();
     table.rows.push({key:side+':'+page+':'+(table.rows.length+1),name,type:side,base,basis:basis.slice(0,500)});
   }
   if(table)ambiguous();
   return tables;
 }

 const pdfBase='/shared/vendor/pdfjs/';
 let pdfModule;
 function budgetPdfLibrary(){
   if(pdfModule)return pdfModule;
   const path=pdfBase+'pdf.mjs?v=cf-495588717f62303a839e91a5343deebf';
   pdfModule=new Promise((resolve,reject)=>{
     const tag=document.createElement('link');
     tag.rel='modulepreload';tag.href=path;tag.integrity='sha384-0OgWHZfXor+qczHagCPClXPhU5PNRmQHN/nLlm+WoS1ia5Q91mavvN5QmkBVNq6F';
     tag.crossOrigin='anonymous';
     const timer=setTimeout(()=>finish(false),15000);
     function finish(ok){
       clearTimeout(timer);tag.remove();tag.onload=tag.onerror=null;
       if(ok)resolve(import(path));else reject(Error('PDF_MODULE'));
     }
     tag.onload=()=>finish(true);tag.onerror=()=>finish(false);
     document.head.append(tag);
   }).catch(e=>{pdfModule=null;throw e;});
   return pdfModule;
 }
 function pdfReviewJob(){
   const controller=new AbortController(),{signal}=controller;
   let task,port,worker,doc,url,rendering;
   const stop=()=>{
     if(signal.aborted)return;
     controller.abort();rendering?.cancel();
     task?.destroy().catch(()=>{});worker?.destroy();port?.terminate();
     if(url)URL.revokeObjectURL(url);
     doc=null;
   };
   async function read(s,period){
     if(!(Number(s.size)>0&&Number(s.size)<=25*1024*1024))throw Error('PDF_SIZE');
     const [lib,script,result]=await Promise.all([
       budgetPdfLibrary(),
       fetch(pdfBase+'pdf.worker.mjs?v=cf-f2870db902eaff8397442c912b694599',{
         integrity:'sha384-AzcYX25yPL+RXO1exGVxYnTOllKYsHH8WoZX+n+Z+Cekli52UJoV4i8f2nC9LwEL',signal
       }).then(r=>{if(!r.ok)throw Error('PDF_MODULE');return r.blob();}),
       _supabase.storage.from('attachments').download(s.path,{cacheNonce:s.version},{signal,cache:'no-store'})
     ]);
     signal.throwIfAborted();
     if(result.error||!result.data||result.data.size!==Number(s.size))throw Error('PDF_FILE');
     const bytes=await result.data.arrayBuffer();
     signal.throwIfAborted();
     url=URL.createObjectURL(script);
     port=new Worker(url,{type:'module'});
     worker=lib.PDFWorker.create({port});
     const root=location.origin+pdfBase;
     task=lib.getDocument({data:new Uint8Array(bytes),worker,enableXfa:false,isEvalSupported:false,
       cMapUrl:root+'cmaps/',cMapPacked:true,standardFontDataUrl:root+'standard_fonts/',wasmUrl:root+'wasm/'});
     task.onPassword=()=>task.destroy().catch(()=>{});
     doc=await task.promise;
     if(doc.numPages>200)throw Error('PDF_SIZE');
     const tables=[];
     for(let i=1;i<=doc.numPages;i++){
       signal.throwIfAborted();
       const pg=await doc.getPage(i);
       const {items}=await pg.getTextContent();
       tables.push(...bookletPage(items,i,period));
       pg.cleanup();
     }
     if(tables.length!==2||new Set(tables.map(t=>t.type)).size!==2)throw Error('BOOKLET_TABLE');
     return {rows:tables.flatMap(t=>t.rows),pages:[...new Set(tables.map(t=>t.page))]};
   }
   async function render(page,canvas){
     const pg=await doc.getPage(page);
     signal.throwIfAborted();
     const rect=pg.getViewport({scale:1});
     const viewport=pg.getViewport({scale:Math.min(1550/rect.width,2250/rect.height)});
     canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
     rendering=pg.render({canvas,viewport});
     await rendering.promise;
   }
   return {read,render,stop};
 }

 function openBooklet(){
   if(!data?.editable||!visible())return;
   let source,snapshot,request,review,loading=false;
   const box=sheet(year+'년 총회 자료집 불러오기',
     '<div id="abBookletPick"></div><div id="abBookletBody" aria-live="polite"></div>',()=>{submit();},'선택 항목 저장');
   if(!box)return;
   box.classList.add('ab-import');
   let job,timer;
   const reset=box.cleanup=()=>{clearTimeout(timer);job?.stop();job=null;};
   const panel=$('abBookletBody'),pick=$('abBookletPick'),error=box.querySelector('.ab-error'),go=box.querySelector('[type=submit]');
   const active=()=>live()&&box===popup&&view==='tabBudget';
   const status=(msg,retry=false)=>{
     go.hidden=true;
     panel.innerHTML=note(esc(msg)+(retry?' '+btn('다시 확인','retry-import'):''));
   };
   const choose=async()=>{
     if(!active()||loading)return;
     reset();loading=true;error.textContent='';source=null;review=null;
     pick.replaceChildren();status('총회 자료집을 확인하고 있습니다…');
     try{
       const result=await api.read('erp_budget_booklets',{p_year:year});
       if(!active())return;
       snapshot=result;
       if(!result.sources.length)return status(year+'년 불러올 수 있는 총회 예산표가 없습니다.');
       if(result.sources.length===1)return show(result.sources[0]);
       pick.innerHTML=label('총회 자료집',select('abImportSource',[['','자료집 선택'],...result.sources.map((s,i)=>[i,sourceName(s)])],''));
       $('abImportSource').onchange=e=>{
         if(changed&&!confirm('검토 중인 변경을 취소하고 다른 자료집을 선택할까요?')){
           e.target.value=String(snapshot.sources.indexOf(source));return;
         }
         changed=false;show(result.sources[e.target.value]);
       };
       panel.replaceChildren();
     }catch(e){if(active())status(e.code==='42501'?'회계 수정 권한을 확인해 주세요.':'자료집을 불러오지 못했습니다.',e.code!=='42501');}
     finally{loading=false;}
   };
   const sourceName=s=>[s.title,s.date,s.kind==='pdf'?'PDF '+s.file:'',s.draft?'작성 중':''].filter(Boolean).join(' · ');

   function show(s){
     reset();
     source=s;review=null;request=null;error.textContent='';go.hidden=true;panel.replaceChildren();
     if(!s)return;
     if(s.kind!=='pdf')return populate(s);
     status('자료집 PDF에서 '+year+'년 예산표와 합계를 확인하고 있습니다…');
     const current=job=pdfReviewJob();
     timer=setTimeout(()=>{
       if(active()&&job===current){reset();status('자료집 확인 시간이 초과되었습니다.',true);}
     },25000);
     current.read(s,year).then(result=>{
       if(!active()||job!==current)return;
       clearTimeout(timer);populate({...s,...result});
     }).catch(e=>{
       if(!active()||job!==current)return;
       reset();
       if(e.message==='BOOKLET_TABLE')return status(year+'년 수입·지출 예산표와 합계를 확인할 수 없습니다. 원문을 확인하고 항목을 직접 추가해 주세요.');
       if(e.message==='PDF_SIZE')return status('25MB 이하, 200쪽 이내의 자료집을 선택해 주세요.');
       status('자료집 PDF를 읽지 못했습니다.',true);
     });
   }
   function populate(s){
     if(!s.rows?.length)return status('불러올 수 있는 항목이 없습니다.');
     const title=pick.childElementCount?'':'<strong>'+esc(sourceName(s))+'</strong>';
     const fields=s.rows.map((x,i)=>{
       const inc=x.type==='revenue',side=inc?'수입':'지출',name=String(x.name||'').trim(),
        base=/^\d+$/.test(x.base)&&Number.isSafeInteger(Number(x.base))?Number(x.base):'';
       const old=snapshot.existing.find(o=>o.type===x.type&&((o.booklet===s.key&&o.line===x.key)||o.name===name));
       const title=side+' '+(i+1),label=title+' '+name;
       const flag=old?'<small>'+(old.base===base?'이미 등록':'기존 '+won(old.base))+' · 제외</small>':'';
       return '<div class="ab-row'+(old?' ab-done':'')+'"><label><input type="checkbox" class="form-check-input" aria-label="'+esc(label)+' 선택" '+
         (old?'disabled':'checked')+'> '+side+'</label><div>'+
         (old?esc(name):field('abLine'+i,name,120).replace('<input','<input aria-label="'+title+' 항목명"'))+
         (x.basis?'<small>'+esc(x.basis)+'</small>':'')+'</div><div>'+
         (old?won(base):money('abCash'+i,base).replace('<input','<input aria-label="'+title+' 금액"'))+flag+'</div></div>';
     });
     panel.innerHTML=title+'<div class="ab-summary"><div>수입(매출) 목표<strong id="abSumIn"></strong></div><div>지출 예산<strong id="abSumOut"></strong></div></div>'+
       '<div class="ab-grid"><div class="ab-row ab-head"><span>선택</span><span>항목</span><span>금액 (원)</span></div>'+
       fields.join('')+'</div><p id="abImportNote" role="status"></p>';
     if(s.pages){
       const current=job;
       for(const page of s.pages){
         const original=document.createElement('details');
         original.innerHTML='<summary>PDF '+page+'쪽 원문 보기</summary>';
         original.addEventListener('toggle',async()=>{
           if(!original.open||original.childElementCount>1||job!==current||!active())return;
           const canvas=document.createElement('canvas');
           original.append(canvas);
           try{await current.render(page,canvas);}
           catch{if(active()&&job===current)canvas.replaceWith('원문을 표시할 수 없습니다.');}
         });
         panel.querySelector('.ab-grid').before(original);
       }
     }
     review=Array.from(panel.querySelectorAll('.ab-row:not(.ab-head)')).map((row,i)=>({entry:s.rows[i],check:row.querySelector('[type=checkbox]'),row,i}));
     refreshTotals();
   }
   function refreshTotals(){
     if(!review||busy||request)return;
     const chosen=[],seen=new Set(),sums={revenue:0,expense:0},invalid=new Set();
     let issue='';
     for(const {entry:x,row,check,i} of review){
       if(check.disabled)continue;
       const line=$('abLine'+i),cash=$('abCash'+i);
       row.classList.remove('ab-invalid');line.disabled=cash.disabled=!check.checked;
       if(!check.checked)continue;
       const name=line.value.trim(),key=x.type+'|'+name;
       let base;
       try{base=amount('abCash'+i);}catch{base=null;}
       if(base===null||!Number.isSafeInteger(base+sums[x.type])){
         issue='선택한 항목에 0원 이상의 정수 금액을 입력해 주세요.';invalid.add(x.type);row.classList.add('ab-invalid');
       }else sums[x.type]+=base;
       if(!name||name.length>120||seen.has(key)||snapshot.existing.some(e=>e.type===x.type&&e.name===name)){
         issue=name?'기존 항목과 겹치지 않도록 항목명을 확인해 주세요.':'선택한 항목의 이름을 입력해 주세요.';row.classList.add('ab-invalid');
       }
       seen.add(key);chosen.push({key:x.key,type:x.type,name,base});
     }
     $('abSumIn').textContent=invalid.has('revenue')?'—':won(sums.revenue);
     $('abSumOut').textContent=invalid.has('expense')?'—':won(sums.expense);
     const all=review.every(x=>x.check.disabled);
     $('abImportNote').textContent=issue||(all?'모든 항목이 이미 등록되어 있습니다.':!chosen.length?'저장할 항목을 선택해 주세요.':'');
     go.hidden=all;go.disabled=!!issue||!chosen.length;go.textContent='선택 '+chosen.length+'건 저장';
     return go.disabled?null:chosen;
   }

   function block(state){
     busy=state;box.querySelectorAll('#abBookletPick select,#abBookletBody input').forEach(n=>{
       if(state&&!n.disabled){n.dataset.locked='';n.disabled=true;}
       else if(!state&&n.dataset.locked===''){delete n.dataset.locked;n.disabled=false;}
     });
     go.disabled=state;
   }
   async function submit(){
     if(!active()||!visible()||busy)return;
     if(request)return checkReceipt();
     const rows=refreshTotals();
     if(!rows)return;
     request=crypto.randomUUID();
     block(true);error.textContent='저장 중…';
     try{
       await api.read('erp_budget_import_booklet',{p_year:year,p_revision:snapshot.revision,p_request:request,
         p_source:source.key,p_version:source.version,p_rows:rows},true);
       if(active())await afterBudgetSave();
     }catch(e){
       if(!active())return;
       if(!['PT409','23505','42501','22023','23514'].includes(e.code))return checkReceipt();
       busy=false;request=null;
       if(e.code==='42501'){close(true);await refresh();return;}
       if(['PT409','23505'].includes(e.code)){
         go.hidden=true;
         error.innerHTML='예산 또는 자료집이 변경됐습니다. '+btn('최신 내용 확인','retry-import');return;
       }
       block(false);error.textContent='선택한 항목명과 금액을 확인해 주세요.';
     }
   }
   async function checkReceipt(){
     busy=true;go.disabled=true;error.textContent='저장 결과 확인 중…';
     try{
       const r=await api.read('erp_budget_booklets',{p_year:year,p_request:request});
       if(!active())return;
       if(r.received===true){await afterBudgetSave();return;}
       if(r.received!==false)throw Error('unknown');
       request=null;block(false);refreshTotals();
       error.textContent='저장되지 않았습니다. 내용을 확인하고 다시 저장해 주세요.';
     }catch(e){
       if(!active())return;
       if(e.code==='42501'){close(true);await refresh();return;}
       busy=false;go.disabled=false;go.textContent='저장 결과 확인';error.textContent='저장 여부를 확인하지 못했습니다.';
     }
   }
   box.addEventListener('click',e=>{
     if(e.target.closest('[data-do="retry-import"]')&&!busy&&(!changed||confirm('검토 중인 변경을 취소하고 다시 불러올까요?'))){
       changed=false;choose();
     }
   });
   panel.addEventListener('input',refreshTotals);
   panel.addEventListener('change',refreshTotals);
   box.oninput=e=>{if(panel.contains(e.target))changed=true;};
   choose();
 }

 function journalPreview(x){
   return `<details class="ab-tickets"><summary>${x.cnt>15?'최근 확정 전표 15건':'확정 전표 '+x.cnt+'건'}</summary><div></div></details>`;
 }
 function attachPreview(box,el,x){
   if(!el)return;
   const panel=el.lastElementChild;
   el.addEventListener('toggle',async()=>{
     if(!el.open||el.dataset.state||!visible()||popup!==box)return;
     el.dataset.state='loading';panel.textContent='전표 확인 중…';
     try{
       const {lines}=await api.read('erp_budget_account_detail',{p_year:year,p_kind:x.kind,p_account:x.account});
       if(!live()||popup!==box)return;
       panel.innerHTML=lines.map(l=>`<div><span>${esc(l.day)} · ${memoText(l.memo)}</span><b>${won(l.amount)}</b></div>`).join('')||'전표가 없습니다.';
       el.dataset.state='done';
     }catch{
       if(box===popup){delete el.dataset.state;panel.textContent='전표를 확인하지 못했습니다. 접었다가 다시 열어 주세요.';}
     }
   });
 }
 function connect(){
   if(!data?.editable||!visible())return;
   const links=data.connections||[],rows=[],labels={expense:'지출 예산',revenue:'수입(매출) 목표'};
   // A split's second item receives the remainder but has no direct account tag.
   const linked=new Set(links.flatMap(x=>[x.id,x.remainder_id]));
   const name=id=>data.items.find(i=>i.id===id)?.name;
   const allKinds=Object.keys(labels),group=kind=>{
     const groupItems=data.items.filter(a=>a.type===kind);
     const capital=new Set(data.catalog.filter(([t,,s])=>t===kind&&s==='capital').map(([,n])=>n));
     if(!groupItems.length)return note(labels[kind]+' 항목이 없습니다.');
     function line(x){
       const scope=groupItems.find(i=>i.id===x.id)?.scope||'operating';
       const keepOnly=scope==='capital'&&!capital.has(x.account);
       const items=groupItems.filter(i=>(i.scope||'operating')===scope&&
         ((!keepOnly&&!memberReceipt(i))||i.id===x.id||i.id===x.remainder_id));
       const pairs=[['','연결 안 함'],...items.map(a=>[a.id,a.name])];
       const i=rows.length,key='abc'+i,rec=x.id?null:recommend(x,items,links);
       const alias=canonical(x.account),legacy=alias!==x.account;
       const sibling=legacy?links.find(l=>l.kind===kind&&l.account===alias):null;
       const split=(x.total>1&&items.length>1)||x.remainder_id;
       rows.push({x,key,rec,split:!!x.remainder_id});
       const menu=(s,value,desc)=>`<select aria-label="${esc(x.account+' '+desc)}" id="${key+s}" class="form-select">${options(pairs,value)}</select>`;
       return `<div class="ab-connection" data-idx="${i}">
        <div class="abc-head"><div><strong>${esc(alias)}</strong>${legacy?`<small>기존 명칭 ‘${esc(x.account)}’</small>`:''}
         ${sibling?`<small>${esc(name(sibling.id))}에 ${won(sibling.total)} 연결됨</small>`:''}</div>
         <b>${won(x.total)}</b></div>
        <div class="abc-grid"><div>${menu('To',x.id,'연결 항목')}</div>
         ${split?`<div class="abc-value"><button class="ab-link" type="button" data-part aria-expanded="false">금액 나누기</button>
           <label hidden><span class="visually-hidden">${esc(x.account)} 직접 입력할 금액 (원)</span>${money(key+'Part',x.fixed_amount??'',1)}</label></div>
           <div hidden class="abc-rest">${menu('Rest',x.remainder_id,'나머지 '+(kind==='expense'?'지출':'수입')+' 항목')}</div><output hidden aria-live="polite"></output>`:''}
        </div>
        ${split?`<div class="abc-bottom" hidden><small>잔액 자동 계산</small><button type="button" class="ab-link" data-collapse>나누기 취소</button></div>`:''}
        ${rec?`<div class="abc-rec"><button type="button" data-accept class="ab-link">${rec.review?'검토 추천':'추천'} · ${esc(name(rec.id))}${rec.other?' + '+esc(name(rec.other))+' 나누기':''}</button><small>${rec.why}</small></div>`:!x.id&&kind==='revenue'&&/^(이자수익|잡이익)$/.test(x.account)?'<small>맞는 항목이 없어 별도 수입 항목 검토</small>':''}
        <small class="abc-warn" role="alert" hidden></small>
        ${x.cnt?journalPreview(x):''}
       </div>`;
     }
     const free=data.unmapped.filter(x=>x.kind===kind),existing=links.filter(x=>x.kind===kind);
     const draft=free.map(line).join('');
     const missing=groupItems.filter(a=>a.scope==='capital'&&!memberReceipt(a)&&!a.accounts.length&&!linked.has(a.id));
     const shortcuts=missing.length?`<div class="ab-portion abc-capital mt-2">
       <strong>시설 · 자금 예산 계정 연결 (미연결 ${missing.length}건)</strong>
       <div class="d-flex flex-wrap gap-2 mt-2">${missing.map(a=>btn(a.name+' 연결','capital-item',a.id)).join('')}</div>
     </div>`:'';
     const count=rows.filter(r=>r.x.kind===kind&&r.rec&&!r.rec.other&&!r.rec.review).length;
     return (count>1?`<div class="abc-suggest"><button type="button" class="ab-link" data-pick="${kind}">추천 ${count}개 선택</button></div>`:'')+
       draft+
       (existing.length?`<details class="abc-linked" ${free.length||missing.length?'':'open'}><summary>연결된 계정 ${existing.length}개</summary>${existing.map(line).join('')}</details>`:'')+
       (shortcuts||(!free.length&&!existing.length?note('연결할 전표가 없습니다. 예산 항목을 열면 계정과목을 미리 연결할 수 있습니다.'):''));
   };
   let pane=type,payload=[];
   const box=sheet('예산 항목에 연결',`<div class="ab-switch">${allKinds.map(k=>`<button type="button" class="btn" data-pane="${k}">${labels[k]}</button>`).join('')}</div>
    ${allKinds.map(k=>`<section data-group="${k}">${group(k)}</section>`).join('')}
    <div id="abcStatus" role="status"></div>`,()=>{
      recalc();
      if(payload.length&&!submit.disabled)save('connect',{entries:payload});
    },'한 번에 저장');
   if(!box)return;
   box.classList.add('ab-connect');
   const submit=box.querySelector('[type=submit]'),status=$('abcStatus');
   submit.before(status);
   const show=k=>{
     pane=k;
     box.querySelectorAll('[data-pane]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.pane===k)));
     box.querySelectorAll('[data-group]').forEach(el=>el.hidden=el.dataset.group!==k);
   };
   function recalc(){
     let problem='';
     payload=[];
     for(const r of rows){
       const {node,x,first,rest,part,split,rec}=r;
       const target=first.value||null,other=split?rest.value||null:null;
       const fixed=split?Number(ERPNumberInput.raw(part.value)):null;
       const dirty=target!==(x.id||null)||other!==(x.remainder_id||null)||fixed!==(x.fixed_amount??null);
       let invalid='';
       if(part){
         const ok=Number.isSafeInteger(fixed)&&fixed>0&&fixed<x.total&&part.validity.valid;
         const limited=split&&!dirty&&x.remainder_id&&applied(x)<x.fixed_amount;
         node.querySelector('output').textContent=split&&!dirty?won(x.total-applied(x)):split&&ok?won(x.total-fixed):'—';
         node.querySelector('.abc-bottom small').textContent=limited?'현재 반영 '+won(applied(x))+' · 입력 금액 유지':'잔액 자동 계산';
         if(split&&!ok&&dirty)invalid=x.total>1?'1원부터 '+won(x.total-1)+'까지 입력하세요.':'순액을 확인하고 나누기를 취소하세요.';
         else if(split&&(!target||!other||target===other))invalid='서로 다른 '+(x.kind==='expense'?'지출':'수입')+' 항목을 선택하세요.';
       }
       if(rec)node.querySelector('.abc-rec').hidden=!!target||split;
       const warn=node.querySelector('.abc-warn');
       warn.textContent=invalid;warn.hidden=!invalid;
       if(invalid&&(dirty||!x.remainder_id)&&!problem)problem=labels[x.kind]+' · '+x.account+' 확인';
       if(dirty)payload.push({kind:x.kind,account:x.account,total:x.total,target,other,fixed});
     }
     for(const b of box.querySelectorAll('[data-pick]')){
       const n=rows.filter(r=>r.x.kind===b.dataset.pick&&r.rec&&!r.rec.other&&!r.rec.review&&!r.first.value&&!r.split&&!r.manuallyCleared).length;
       b.hidden=!n;b.textContent='추천 '+n+'개 선택';
     }
     changed=!!payload.length;
     status.textContent=problem||payload.length+'개 계정 선택';
     submit.disabled=!!problem||!changed||busy;
   }
   function toggle(r,split){
     r.split=split;
     r.node.querySelector('.abc-grid').classList.toggle('is-split',split);
     r.node.querySelector('[data-part]').hidden=split;
     r.node.querySelector('[data-part]').setAttribute('aria-expanded',String(split));
     r.node.querySelectorAll('label,.abc-rest,output,.abc-bottom').forEach(el=>el.hidden=!split);
     r.part.disabled=r.rest.disabled=!split;
   }
   rows.forEach(r=>{
     r.first=$(r.key+'To');r.node=r.first.closest('.ab-connection');
     r.part=$(r.key+'Part');r.rest=$(r.key+'Rest');
     if(r.part)toggle(r,r.split);
     attachPreview(box,r.node.querySelector('.ab-tickets'),r.x);
   });
   box.oninput=recalc;
   box.onchange=e=>{
     const r=rows[e.target.closest('.ab-connection')?.dataset.idx];
     if(r&&e.target===r.first)r.manuallyCleared=!r.first.value;
     recalc();
   };
   box.addEventListener('click',e=>{
     const b=e.target.closest('button');
     if(!b||busy||b.matches('[data-do],[type=submit]'))return;
     if(b.dataset.pane){show(b.dataset.pane);return;}
     if(b.dataset.pick){
       for(const r of rows)if(r.x.kind===pane&&r.rec&&!r.rec.other&&!r.rec.review&&!r.first.value&&!r.split&&!r.manuallyCleared)r.first.value=r.rec.id;
     }else{
       const r=rows[b.closest('.ab-connection')?.dataset.idx];
       if(!r)return;
       if(b.hasAttribute('data-accept')){r.first.value=r.rec.id;
         if(r.rec.other){toggle(r,true);r.rest.value=r.rec.other;r.part.select();}else r.first.focus();}
       else if(b.hasAttribute('data-part')){toggle(r,true);r.part.select();}
       else if(b.hasAttribute('data-collapse')){toggle(r,false);r.first.focus();}
     }
     recalc();
   });
   show(pane);recalc();
 }

 function pendingEditor(){
   if(!visible()||!data)return;
   const targets=data.items.filter(a=>a.type==='expense'),names=new Map(targets.map(a=>[a.id,a.name]));
   const edit=data.editable&&targets.length>0;
   let list=[],entries=[],loading=false;
   const box=sheet('결재 진행액','<div class="ab-pending-list" aria-live="polite"></div>',edit?()=>{
     recalc();
     if(entries.length&&!loading)save('pending',{entries});
   }:null,'한 번에 저장');
   if(!box)return;
   const panel=box.querySelector('.ab-pending-list'),submit=box.querySelector('[type=submit]');
   const recalc=()=>{
     entries=[];
     for(const sel of panel.querySelectorAll('select')){
       const doc=list[Number(sel.dataset.index)],target=sel.value||null;
       if(target!==(doc.chosen||null))entries.push({doc:doc.doc,stamp:doc.stamp,target});
     }
     changed=entries.length>0;
     if(submit)submit.disabled=busy||loading||!changed;
   };
   box.oninput=box.onchange=recalc;
   async function load(){
     if(loading||popup!==box||!visible())return;
     loading=true;recalc();panel.textContent='결재 내역 확인 중…';
     try{
       const result=await api.read('erp_budget_item_detail',{p_year:year,p_item:null});
       if(!live()||popup!==box)return;
       list=result.pending;
       if(result.revision!==data.revision||total(list,'amount')!==total(targets,'pending')+(data.unassigned?.amount||0)){
         panel.innerHTML=note('결재 내역이 바뀌었습니다. '+btn('최신 예산 확인','reload'));return;
       }
       const fixed=targets.map(a=>[a.id,a.name]);
       panel.innerHTML=list.map((d,i)=>{
         const heading=memoText(d.title||'지출결의');
         const fallback=d.automatic?'자동 · '+names.get(d.automatic):'미연결';
         const select=edit&&!d.locked?`<select class="form-select" data-index="${i}" aria-label="${i+1}번 결재 예산 항목">${options([['',fallback],...fixed],d.chosen)}</select>`:
            `<b>${esc(names.get(d.item)||'미연결')}</b>`;
         return `<div class="ab-pending-row"><div><small>${esc(d.day)} · ${esc(d.status)}</small><strong>${heading}</strong></div><b>${won(d.amount)}</b>${select}</div>`;
       }).join('')||note('진행 중인 지출결의가 없습니다.');
       if(submit)submit.hidden=!panel.querySelector('select');
     }catch{
       if(box===popup){
         panel.innerHTML=note('결재 내역을 확인하지 못했습니다. ')+btn('다시 확인','retryPending');
         panel.querySelector('button').onclick=load;
       }
     }finally{loading=false;if(box===popup)recalc();}
   }
   load();
 }
 function itemEditor(a){
   const editable=data.editable, inc=type==='revenue',receipt=memberReceipt(a);
   const blocked=new Set(data.items.filter(i=>i!==a).flatMap(i=>i.accounts));
   const scopes=[['operating','운영 예산(손익)'],['capital','시설·자금 예산(자산·부채·자본)']];
   const inScope=k=>data.catalog.some(([t,n,s])=>t===type&&n===k&&(s||'operating')===$('abScope').value);
   const selected=new Set(a?.accounts||[]);
   const splits=(data.connections||[]).filter(x=>x.remainder_id&&a&&[x.id,x.remainder_id].includes(a.id));
   const allocation=splits.map(x=>`<section class="ab-portion"><b>${esc(x.account)} · ${won(portion(x,a.id))} 반영</b>
    <small>나누기 전 ${inc?'순수입':'순지출'} ${won(x.total)}</small>${journalPreview(x)}</section>`).join('');
   const box=sheet(a?a.name:'항목 추가 · '+(inc?'수입 목표':'지출 예산'),'<div class="ab-item-fields">'+(editable?
    label('항목명',field('abName',a?.name,120))+label(inc?'당초 목표 (원)':'본예산 (원)',money('abBase',a?.base))+
    label('예산 구분',select('abScope',scopes,a?.scope||'operating'))+
    label('근거·비고',field('abNote',a?.note))+
    `<div class="ab-field" id="abManualAccount"><label for="abAccount">연결 계정과목</label><div id="abTags"></div><input type="search" id="abAccount" class="form-control" placeholder="계정과목 검색"><div id="abChoices"></div></div>`:
    note(esc(a?.note||'')+' '+esc([...selected].join(' · '))))+
    allocation+(a?`<div id="abLines">내역 확인 중…</div>${editable?btn('항목 비활성화','disable',a.id):''}`:'')+'</div>',editable?()=>{
      const name=$('abName').value.trim();
      if(!name)throw Error('항목명을 입력해 주세요.');
      if($('abAccount').value.trim())throw Error('검색한 계정을 선택하거나 검색어를 지워 주세요.');
      return save('save',{id:a?.id||null,type,scope:$('abScope').value,name,base:amount('abBase'),note:$('abNote').value.trim(),accounts:[...selected]});
    }:null);
   if(!box)return;
   box.querySelectorAll('.ab-portion .ab-tickets').forEach((el,i)=>attachPreview(box,el,splits[i]));
   if(editable){
     box.classList.add('ab-item-edit');
     const input=$('abAccount');
     const paint=()=>{
       $('abTags').innerHTML=[...selected].map(k=>splits.some(x=>x.account===k)?'<span class="ab-fixed">'+esc(k)+' · 금액 나누기</span>':btn(k+' ×','untag',k)).join('');
       const q=input.value.trim().replace(/\s/g,'');
       const scope=$('abScope').value;
       $('abManualAccount').hidden=!!receipt&&scope==='capital'&&!selected.size;
       const remaining=data.catalog.filter(([t,k,s])=>t===type&&(s||'operating')===scope&&!blocked.has(k)&&!selected.has(k)).map(v=>v[1]);
       const immediate=scope==='capital'||remaining.length<=10;
       const hits=q?remaining.filter(k=>k.replace(/\s/g,'').includes(q)):immediate?remaining:[];
       const shown=immediate?hits:hits.slice(0,8);
       $('abChoices').innerHTML=shown.map(k=>btn('+ '+k,'tag',k)).join('')||
         (q&&remaining.length?'연결 가능한 계정이 없습니다.':'');
     };
     const originalScope=a?.scope||'operating';
     const drafts=new Map();
     let previous=originalScope;
     $('abScope').onchange=()=>{
       if(splits.length){$('abScope').value=originalScope;return;}
       changed=true;drafts.set(previous,[...selected]);previous=$('abScope').value;
       const saved=drafts.get(previous)||[...selected].filter(inScope);
       selected.clear();saved.forEach(k=>selected.add(k));
       input.value='';paint();
     };
     if(splits.length){
       $('abScope').disabled=true;
       $('abScope').after('금액 나누기를 해제한 뒤 구분을 바꿀 수 있습니다.');
     }
     input.addEventListener('input',paint);
     box.addEventListener('click',e=>{
       const b=e.target.closest('[data-do]');if(!b||!['tag','untag'].includes(b.dataset.do))return;
       if(b.dataset.do==='tag')selected.add(b.dataset.id);else selected.delete(b.dataset.id);
       const searching=!!input.value;
       changed=true;input.value='';paint();
       if(searching||e.detail===0)input.focus({preventScroll:true});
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
    const receipt=memberReceipt({id});
    if(!Array.isArray(r.lines)||(!receipt&&!Array.isArray(r.pending)))throw Error('invalid budget detail');
    if(receipt){
      if(!Array.isArray(r.receipts)||total(r.receipts,'amount')!==receipt.amount||total(r.receipts,'qty')!==receipt.qty){
        el.innerHTML=note('출자 원장이 변경되었습니다. '+btn('최신 예산 확인','reload'));return;
      }
      el.innerHTML='<h3>출자 원장 · '+receiptLabel(receipt)+' '+num(receipt.qty)+'건 · '+won(receipt.amount)+'</h3>'+
        (r.receipts.length?table(['납입일','건수','납입액'],r.receipts.map(d=>[
          esc(d.date),num(d.qty)+(receipt.source==='initial'&&d.prior_join?'<small>이전 연도 가입 '+num(d.prior_join)+'건</small>':''),won(d.amount)
        ])):note('해당 연도 납입이 없습니다.'))+
        (r.lines.length?'<h3>그 외 확정 전표</h3>'+ledger(r.lines.map(x=>({...x,date:x.day,type}))):'');
      return;
    }
    el.innerHTML=(box.querySelector('.ab-portion')?'<h3>그 외 확정 전표</h3>':'<h3>최근 확정 전표</h3>')+ledger(r.lines.map(x=>({...x,date:x.day,type})))+
     '<h3>결재 진행 문서</h3>'+(r.pending.length?r.pending.map(x=>`<p>${x.day} · ${memoText(x.title)} · ${won(x.amount)} · ${esc(x.status)}</p>`).join(''):note('진행 중인 결재가 없습니다.'));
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
     const subtotal=(list,name)=>row({name,base:total(list,'base'),delta:total(list,'delta'),confirmed:total(list,'confirmed'),actual:total(list,'actual')}).map(v=>'<strong>'+v+'</strong>');
     return `<h3>${inc?'수입 목표 대비 실적':'지출 예산 대비 집행 실적'}</h3>`+(rows.length?
       table(['항목',inc?'당초 목표':'본예산',inc?'추경':'추경·전용',inc?'연간 목표':'확정 예산','실적','차이',inc?'달성률':'집행률'],
       [...['operating','capital'].flatMap(scope=>{
          const group=rows.filter(a=>(a.scope||'operating')===scope);
          return group.length?[...group.map(row),subtotal(group,scope==='operating'?'운영 소계':'시설·자금 소계')]:[];
        }),subtotal(rows,'전체 합계')]):note('등록 항목 없음'));
   }).join('');
   sheet(year+'년 총회·결산용 예산 대비 실적표',html+
    (data.unmapped.length?note('미연결 계정 제외: '+data.unmapped.map(u=>esc(u.account)+' '+won(u.total)).join(' · ')):'')+
    btn('인쇄 / PDF','output','',true));
 }


 function click(e){
   const b=e.target.closest('[data-do]')||e.target.closest('tr')?.querySelector('.ab-link');
   if(!b||!visible()||busy)return;
   const {do:op,id}=b.dataset;
   const menu=b.closest('#abActions details');if(menu)menu.open=false;
   if(op==='close')return close();
   if(op==='reload'){if(close())refresh();return;}
   if(op==='retry')return refresh();
   if(op==='expense'||op==='revenue'){type=op;segment();if(data)renderBudget();return;}
   if(!data)return;
   const a=data.items?.find(x=>x.id===id),adj=data.adjustments?.find(x=>x.id===id);
   switch(op){
    case 'pending':return pendingEditor();
    case 'booklet':return openBooklet();
    case 'print':return report();
    case 'output':
     document.body.classList.add('ab-print');
     try{window.print();}finally{document.body.classList.remove('ab-print');}
     return;
    case 'projects':return projects();
    case 'newProject':return projectEditor();
    case 'editProject':return projectEditor(popup.records.find(p=>p.id===id));
    case 'deleteProject':{
      const p=popup.records.find(p=>p.id===id);
      if(!p.linked&&confirm(p.name+' 사업을 삭제할까요?'))void writeProject('delete',{id,updated_at:p.updated_at});
      return;
    }
    case 'site':return site(b,id);
    case 'capital-item':
      if(!data.editable||a?.scope!=='capital'||!close())return;
      if(type!==a.type){type=a.type;renderBudget();}
      return itemEditor(a);
    case 'add':case 'item':return itemEditor(a);
    case 'detail':return detail(id);
    case 'adjust':return adjust(adj);
    case 'cancel':return sheet('조정 취소',note(esc(adj.target_name)+' · '+won(adj.amount))+label('취소 사유',field('abCancel')),()=>{
       const reason=$('abCancel').value.trim();
       if(!reason)throw Error('취소 사유를 입력해 주세요.');
       return save('cancel',{id,reason});
    },'조정 취소');
    case 'disable':if(confirm(a.name+' 항목을 비활성화하고 계정 연결을 해제할까요?'))save('deactivate',{id});return;
    case 'map':return connect();
   }
 }
 async function hint(config,node,year1,kind,account,value,docId){
   attach(config);
   const seq=node.dataset.visit,visit=version;
   node.replaceChildren();node.classList.remove('ab-over');
   if((!account&&!docId)||!kind||!Number.isSafeInteger(value)||!value||!visible()||!year1)return;
   const current=()=>live()&&node.isConnected&&node.dataset.visit===seq&&version===visit;
   if(!hints.has(year1))hints.set(year1,api.read('erp_budget_overview',{p_year:year1,p_mode:'balances'}));
   try{
     const {items,splits,byDoc}=await hints.get(year1);
     if(!current())return;
     const direct=docId&&items.find(x=>x.type===kind&&(x.id===byDoc?.[docId]||x.id===account));
     const share=!direct&&splits?.find(x=>x.kind===kind&&x.account===account);
     const a=direct||items.find(x=>x.type===kind&&(share?x.id===share.remainder_id:x.accounts.includes(account)));
     if(!a)return;
     const fixed=share&&items.find(x=>x.id===share.id);

     const existing=docId?a.linked?.[docId]||0:0;
     if(direct&&docId&&!existing&&byDoc?.[docId]){
       node.textContent=`결재 지정 예산: ${a.name} · 기존 전표 반영분 포함`;return;
     }
     const firstDelta=fixed?capped(share,share.total+value)-applied(share):0;
     const prefix=fixed&&!firstDelta?`${fixed.name} ${won(share.fixed_amount)} 고정 · 나머지 `:'';
     const parts=[[fixed,firstDelta],[a,value-firstDelta]].filter(([item,delta])=>item&&delta);
     node.classList.toggle('ab-over',kind==='expense'&&parts.some(([item,delta])=>
       item.confirmed-item.actual-item.pending+(item===a?existing:0)-delta<0));
     node.textContent=parts.map(([item,delta])=>{
       const remaining=item.confirmed-item.actual-item.pending+(item===a?existing:0);
       return kind==='expense'?
         `연결 예산: ${prefix}${item.name} · 현재 잔액 ${won(remaining)} → 반영 후 ${won(remaining-delta)} (집행률 ${pct(item.confirmed-remaining+delta,item.confirmed)})`:
         `연결 수입 목표: ${prefix}${item.name} · 반영 후 누적 ${won(item.actual+delta)} (목표 달성률 ${pct(item.actual+delta,item.confirmed)})`;
     }).join(' / ');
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
