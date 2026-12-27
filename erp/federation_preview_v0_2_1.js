/* Federation 0.2.1. Explicitly published aggregates + local simulation; no business writers. */
(function(root){'use strict';
 const fields=['fedBase','fedRate','fedMinimum','fedMaximum','fedRounding'];
 function scaled(value,digits,optional=false){const raw=String(value??'').trim();if(raw.includes(',')&&!/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(raw))throw Error('쉼표는 세 자리마다, 소수는 점(.)으로 입력해 주세요.');const s=raw.replaceAll(',','');if(optional&&!s)return 0n;const pattern=digits===0?/^\d{1,15}$/:new RegExp('^\\d{1,15}(?:\\.\\d{1,'+digits+'})?$');if(!pattern.test(s))throw Error('숫자 형식을 확인해 주세요.');const [a,b='']=s.split('.');return BigInt(a)*10n**BigInt(digits)+BigInt((b+'0'.repeat(digits)).slice(0,digits)||'0');}
 function fee(kwh,v){if(String(v.fedRate??'').trim()===''||kwh==null)return null;const units=scaled(kwh,3),rate=scaled(v.fedRate,4),base=scaled(v.fedBase,0,true),min=scaled(v.fedMinimum,0,true),max=String(v.fedMaximum??'').trim()===''?null:scaled(v.fedMaximum,0);if(max!==null&&max<min)throw Error('최대회비는 최소회비 이상으로 입력해 주세요.');const x=units*rate,den=10000000n;let n=base+(v.fedRounding==='ceil'?(x+den-1n)/den:v.fedRounding==='floor'?x/den:(x+den/2n)/den);if(n<min)n=min;if(max!==null&&n>max)n=max;return n.toString();}
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const money=v=>v==null?'미등록':BigInt(v).toLocaleString('ko-KR')+'원';
 const num=(v,unit='')=>v==null?'미등록':Number(v).toLocaleString('ko-KR',{maximumFractionDigits:3})+unit;
 const reviewText={missing_daily_match:'수동 입력 날짜의 모니터 일별 자료가 없어 월 합계와 대조가 필요합니다.',inconsistent_monitor_total:'모니터 월 합계와 일별 합계가 달라 대조가 필요합니다.',negative_merged_total:'같은 날짜의 값을 대체하면 합계가 음수가 되어 대조가 필요합니다.',participation_basis_required:'수동 입력과 모니터 자료의 조합 참여분 산정 기준을 확인해 주세요.',partial_month_needs_daily:'선택한 기준일까지의 일별 자료가 부족해 월 중간 발전량을 확인해야 합니다.'};
 function create({client}){
  const $=id=>document.getElementById(id),year=$('federationYear'),date=$('federationDate'),filter=$('federationCoop'),retry=$('federationRetry'),status=$('federationStatus');
  let active=true,seq=0,data=null,authorized=false,pending=null,simulation=null;
  const kst=new Intl.DateTimeFormat('sv-SE',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Seoul'});
  let today='';
  function syncLimits(){
   const day=kst.format(new Date());
   if(today===day)return;
   const first=!today, y=Number(day.slice(0,4));
   today=day;date.max=today;
   const previous=year.value,last=Number(year.options[0]?.value||1999);
   for(let n=last+1;n<=y;n++){const o=el('option',n+'년');o.value=String(n);year.prepend(o);}
   if(first){date.min='2000-01-01';date.value=today;year.value=String(y);}
   else if(previous&&previous!==year.value)year.value=previous;
  }
  syncLimits();
  for(const field of [year,date])for(const event of ['focus','pointerdown'])field.addEventListener(event,syncLimits);
  root.addEventListener('focus',syncLimits);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncLimits();});
  const values=()=>Object.fromEntries(fields.map(id=>[id,id==='fedRounding'?$(id).value:root.ERPNumberInput.raw($(id).value)]));
  const byCode=new Map(), duplicateNames=new Set();
  const label=c=>duplicateNames.has(c.name)?c.name+' · '+c.code:c.name;
  function clearFees(){
   const computed=!!simulation;
   simulation=null;$('fedFeeStatus').textContent='';
   if(computed)renderDues();
  }
  function message(text,error=false){status.textContent=text;status.dataset.error=String(error);}
  function clearData(){data=null;byCode.clear();duplicateNames.clear();authorized=false;clearFees();for(const id of ['fedMetrics','fedCoopCards','fedMemberCards','fedGeneration','fedPlants','fedDuesCards'])$(id).replaceChildren();$('federationReadAt').textContent='';filter.replaceChildren(el('option','전체 조합'));filter.firstChild.value='';}
  function sync(){retry.disabled=false;$('fedCalculate').disabled=!authorized||!!pending;}
  function cancel(){seq++;pending?.abort.abort();pending=null;sync();}
  const selected=()=>!data?[]:data.coops.filter(c=>!filter.value||c.code===filter.value);
  function stats(card,items){const dl=el('dl',undefined,'stat-list');for(const [k,v]of items){const r=el('div');r.append(el('dt',k),el('dd',v));dl.append(r);}card.append(dl);}
  function card(title){const n=el('article',undefined,'surface');n.append(el('h3',title));return n;}
  function renderDues(){
   const box=$('fedDuesCards'),visible=selected();box.replaceChildren();
   if(simulation){
    const incomplete=visible.some(c=>c.review_count);
    $('fedFeeStatus').textContent=incomplete?'검토가 필요한 조합은 계산에서 제외했습니다. 발전량 탭을 확인해 주세요.':
      visible.some(c=>c.kwh!=null)?'시험 계산을 완료했습니다.':'발전량 자료가 필요합니다.';
   }
   for(const c of visible){const n=card(label(c)),amount=simulation?.find(x=>x.code===c.code)?.amount,review=Number(c.review_count)>0;const state=review?'발전량 검토 필요':simulation&&c.kwh==null?'발전량 확인 필요':$('fedRate').value.trim()?'계산 전':'산정 규칙 미설정';n.append(el('p',amount==null?state:money(amount),review?'review-note':amount==null?'muted':'fee-amount'));if(amount==null)n.append(el('p',review?'발전량 탭에서 검토할 항목을 확인해 주세요.':simulation&&c.kwh==null?'발전량 자료가 필요합니다.':'단가를 확인하고 예상 회비 계산을 눌러 주세요.','muted'));stats(n,[['발전량 기준',review?'검토 필요 '+c.review_count+'건':c.kwh==null?'자료 없음':num(c.kwh,' kWh')],['자료 수집',c.generation_months+'개월 / '+c.generation_plants+'개 발전소'],['청구 상태','청구자료 미연결'],['납부 상태','납부자료 미연결']]);box.append(n);}}
  function render(){if(!data)return;const rows=selected(),metrics=$('fedMetrics');metrics.replaceChildren();const memberReview=rows.some(c=>c.member_count==null||c.member_review),capitalReview=rows.some(c=>c.capital_review);const items=[['조합',rows.length+'곳',''],['정조합원 합계',memberReview?'확인 필요':rows.reduce((s,c)=>s+c.member_count,0).toLocaleString()+'명',''],['납입출자 잔액',capitalReview?'확인 필요':money(rows.reduce((s,c)=>s+BigInt(c.capital),0n).toString()),''],['현재 운영 사업',rows.reduce((s,c)=>s+c.plant_count,0)+'곳','조합별 등록 기준']];for(const [name,v,hint]of items){const n=el('article',undefined,'metric');n.append(el('p',name,'muted'),el('p',v,'value'));if(hint)n.append(el('p',hint,'muted'));metrics.append(n);}
   const cards=$('fedCoopCards'),members=$('fedMemberCards'),gen=$('fedGeneration'),plants=$('fedPlants');cards.replaceChildren();members.replaceChildren();gen.replaceChildren();plants.replaceChildren();
   for(const c of rows){let n=card(label(c));stats(n,[['정조합원',c.member_review?'확인 필요':num(c.member_count,'명')],['납입출자 잔액',c.capital_review?'확인 필요':money(c.capital)],['현재 운영 사업',num(c.plant_count,'곳')],['직접 운영',num(c.direct_count,'곳')],['SPC·공동 참여',num(c.participation_count,'곳')]]);cards.append(n);
    n=card(label(c));stats(n,[['기준일',data.as_of],['정조합원',c.member_review?'확인 필요':num(c.member_count,'명')],['납입출자 잔액',c.capital_review?'확인 필요':money(c.capital)]]);if(c.member_review)n.append(el('p','가입일·탈퇴 효력일이 부족해 이 기준일의 조합원 수를 확인해야 합니다.','review-note'));if(c.capital_review)n.append(el('p','납입일이 없는 내역이 있어 기준일 출자금을 확인해야 합니다.','review-note'));members.append(n);
    n=card(label(c));const review=Number(c.review_count)>0;n.append(el('p',review?'검토 필요 '+c.review_count+'건':c.kwh==null?'발전량 자료 없음':num(c.kwh,' kWh'),review?'review-note':'fee-amount'),el('p',data.year+'년 수집분 · '+c.generation_months+'개월 · '+c.generation_plants+'/'+c.plant_count+'개 발전소','muted'));if(review&&c.collected_kwh!=null)n.append(el('p','검토 대상 제외 소계 '+num(c.collected_kwh,' kWh'),'muted'));if(c.last_generation_update)n.append(el('p','최근 반영 '+new Date(c.last_generation_update).toLocaleString('ko-KR'),'muted'));if(review){const details=el('details');details.append(el('summary','검토할 항목 보기'));for(const r of c.review_items||[]){const item=el('div',undefined,'review-item');item.append(el('strong',r.month+' · '+r.plant),el('p',reviewText[r.reason]||'발전량 원본을 대조해 주세요.'));if(r.missing_dates?.length)item.append(el('p','대조할 날짜: '+r.missing_dates.join(', '),'muted'));details.append(item);}n.append(details);}const ul=el('ul',undefined,'month-list');for(const m of c.monthly||[])ul.append(el('li',m.month+' · '+(m.review_count?'검토 필요 '+m.review_count+'건':m.kwh==null?'미수집':num(m.kwh,' kWh'))));n.append(ul);gen.append(n);
   }
   const codes=new Set(rows.map(c=>c.code));
   const matches=p=>p.coop_code?codes.has(p.coop_code):!filter.value||
     (!duplicateNames.has(p.coop)&&rows.some(c=>c.name===p.coop));
   const labels={equity:'SPC 지분 참여',bond:'채권·대여 참여',fund:'펀드 참여',other:'기타 참여'};
   for(const [type,title]of [['direct','직접 운영'],['participation','SPC·공동 참여'],['unclassified','운영 구분 확인 필요']]){const list=data.plants.filter(p=>matches(p)&&p.status==='운영중'&&p.type===type);if(type==='unclassified'&&!list.length)continue;const section=el('section');section.append(el('h3',title));const grid=el('div',undefined,'coop-cards');for(const p of list){const n=card(p.name);n.append(el('p',byCode.has(p.coop_code)?label(byCode.get(p.coop_code)):p.coop,'muted'));if(type==='participation')n.append(el('span',labels[p.participation_method]||'참여 방식 확인 필요','tag'));stats(n,[['전체 설비 용량',num(p.capacity_kw,' kW')]]);grid.append(n);}if(!list.length)grid.append(el('p','운영 중으로 등록된 발전소가 없습니다.','muted'));section.append(grid);plants.append(section);}renderDues();
  }
  async function refresh(){if(!active)return;syncLimits();const requested=Number(year.value),asOf=date.value,key=asOf+'|'+requested;if(pending?.key===key)return pending.promise;cancel();authorized=false;clearFees();
   if(!/^\d{4}-\d{2}-\d{2}$/.test(asOf)||asOf<'2000-01-01'||asOf>today||new Date(asOf+'T00:00:00Z').toISOString().slice(0,10)!==asOf||requested>Number(asOf.slice(0,4))){message('오늘 이전의 기준일과 해당 연도 이내의 발전량 연도를 선택해 주세요.',true);sync();return;}
   const ticket=++seq,abort=new AbortController(),job={key,abort,promise:null};pending=job;sync();message('집계를 불러오고 있습니다.');let timer;
   job.promise=(async()=>{try{const result=await Promise.race([(async()=>{const r=await client.rpc('federation_public_summary',{p_year:requested,p_as_of:asOf}).abortSignal(abort.signal);if(r.error)throw r.error;return r.data;})(),new Promise((_,reject)=>{timer=setTimeout(()=>{abort.abort();reject({code:'READ_TIMEOUT'});},15000);})]);
    if(ticket!==seq||!active||year.value!==String(requested)||date.value!==asOf)return;
    if(result?.phase!=='public_read_only'||result.as_of!==asOf||result.year!==requested||!Array.isArray(result.coops)||!Array.isArray(result.plants))throw {code:'INVALID_RESULT'};
    for(const c of result.coops)if(typeof c.code!=='string'||typeof c.name!=='string'||!/^[-]?\d+$/.test(String(c.capital))||![c.plant_count,c.member_count??0].every(n=>Number.isSafeInteger(n)&&n>=0))throw {code:'INVALID_RESULT'};
    if(!result.coops.length){clearData();message('공개된 조합이 없습니다.');return;}
    byCode.clear();duplicateNames.clear();
    const seen=new Set();
    for(const c of result.coops){
     byCode.set(c.code,c);if(seen.has(c.name))duplicateNames.add(c.name);seen.add(c.name);
    }
    data=result;authorized=true;simulation=null;const previous=filter.value;filter.replaceChildren(el('option','전체 조합'));filter.firstChild.value='';for(const c of data.coops){const o=el('option',label(c));o.value=c.code;filter.append(o);}filter.value=[...filter.options].some(x=>x.value===previous)?previous:'';render();$('federationReadAt').textContent='표시 중인 자료: '+data.as_of+' 기준 · 발전량 '+data.year+'년';message('');
   }catch(e){if(ticket!==seq||!active)return;const denied=e.code==='42501';if(denied)clearData();message(denied?'현황판 공개가 중지되었거나 조회할 수 없습니다.':(e.code==='READ_TIMEOUT'?'조회가 지연되고 있습니다.':'집계를 확인하지 못했습니다.')+(data?' 이전 결과와 입력은 유지했습니다.':' 입력은 유지했습니다.')+' 다시 확인을 눌러 주세요.',true);}
   finally{clearTimeout(timer);if(ticket===seq){pending=null;sync();}}})();return job.promise;
  }
  year.onchange=()=>void refresh();date.oninput=()=>{cancel();authorized=false;clearFees();sync();message('기준일을 확인하고 다시 확인을 눌러 주세요.');};date.onchange=()=>{if(date.value&&Number(year.value)>Number(date.value.slice(0,4)))year.value=date.value.slice(0,4);void refresh();};retry.onclick=()=>void refresh();filter.onchange=render;
  $('fedFeeForm').onsubmit=e=>{e.preventDefault();if(!authorized||pending||!data)return;clearFees();try{const v=values();if(!v.fedRate.trim())throw Error('kWh당 회비를 입력해 주세요.');fee('0.000',v);simulation=data.coops.map(c=>({code:c.code,amount:c.review_count?null:fee(c.kwh,v)}));renderDues();}catch(error){$('fedFeeStatus').textContent=error.message;}};
  for(const id of fields)$(id).addEventListener('input',()=>{simulation=null;$('fedFeeStatus').textContent='';renderDues();});
  $('fedFeeForm').addEventListener('invalid',clearFees,true);
  const tabs=[...document.querySelectorAll('[role=tab]')];function tab(n,focus=false){tabs.forEach((b,i)=>{b.setAttribute('aria-selected',String(i===n));b.tabIndex=i===n?0:-1;$(b.getAttribute('aria-controls')).hidden=i!==n;});if(focus)tabs[n].focus({preventScroll:true});}tabs.forEach((b,i)=>{b.onclick=()=>tab(i);b.onkeydown=e=>{let n;if(e.key==='ArrowRight')n=(i+1)%tabs.length;if(e.key==='ArrowLeft')n=(i+tabs.length-1)%tabs.length;if(e.key==='Home')n=0;if(e.key==='End')n=tabs.length-1;if(n!==undefined){e.preventDefault();tab(n,true);}};});
  function pause(){active=false;cancel();clearData();sync();}root.addEventListener('pagehide',pause);root.addEventListener('pageshow',e=>{if(e.persisted){active=true;void refresh();}});
  return{refresh,pause,version:'0.2.1'};
 }
 root.FederationPreview={create,fee,scaled,version:'0.2.1'};
})(window);
