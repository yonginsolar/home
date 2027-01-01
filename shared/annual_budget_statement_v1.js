/* v1.0.0 — one year-end appendix for Accounting and the assembly booklet. */
(() => {
  'use strict';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  const money = n => Number(n).toLocaleString('ko-KR');
  function render(data,year) {
    if (!data || Number(year)!==data.year || !Array.isArray(data.items) || !data.items.length)
      throw new Error('결산연도와 예산 대비 실적표를 확인해 주세요.');
    const row=(line,total=false)=>{
      const {name,base,delta,confirmed,actual}=line;
      const rate=confirmed>0?(actual*100/confirmed).toFixed(1)+'%':'—';
      const cell=(v,i)=>'<td class="'+(i?'amount text-end':'')+'">'+(total?'<strong>'+v+'</strong>':v)+'</td>';
      return '<tr>'+[escape(name),money(base),money(delta),money(confirmed),money(actual),money(confirmed-actual),rate].map(cell).join('')+'</tr>';
    };
    const subtotal=(name,list)=>row(list.reduce((tot,r)=>{
      for (const k of ['base','delta','confirmed','actual']) tot[k]+=r[k];
      return tot;
    },{name,base:0,delta:0,confirmed:0,actual:0}),true);
    function section(income) {
      const lines=data.items.filter(r=>r.type===(income?'revenue':'expense'));
      if(!lines.length)return '';
      const headers=income?['항목','당초 목표','추경','연간 목표','실적','차이','달성률']:['항목','본예산','추경·전용','확정 예산','실적','차이','집행률'];
      const body=['operating','capital'].map(scope=>{
        const list=lines.filter(r=>r.scope===scope);
        if(!list.length)return '';
        return list.map(r=>row(r)).join('')+subtotal(scope==='operating'?'운영 소계':'시설·자금 소계',list);
      }).join('');
      return '<h3>'+(income?'수입 목표 대비 실적':'지출 예산 대비 집행 실적')+'</h3>'+
        '<div class="annual-budget-scroll"><table class="annual-budget-table"><thead><tr>'+
        headers.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+body+
        subtotal('전체 합계',lines)+'</tbody></table></div>';
    }
    const excluded=data.unmapped.map(r=>(r.kind==='revenue'?'수입 ':'지출 ')+escape(r.account)+' '+money(r.total)+'원');
    return '<div class="annual-budget-sheet"><p>단위: 원</p>'+section(true)+section(false)+
      (excluded.length?'<p>미연결 계정 제외: '+excluded.join(' · ')+'</p>':'')+'</div>';
  }
  window.ERPAnnualBudget=Object.freeze({version:'1.0.0',render});
})();
