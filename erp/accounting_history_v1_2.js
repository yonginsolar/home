/* v1.2.0 — Retire temporary receipt links with their journal search. */
(function(root){
  'use strict';
  const doc=root.document,ids=['journalHistoryFrom','journalHistoryTo','journalHistoryKeyword'];
  let revision=0,pending=null,page=null,phase='idle',readyCheck=null,appendRetry=false;
  const values=()=>ids.map(id=>String(doc.getElementById(id)?.value||'').trim());
  const visible=(allowHidden=false)=>(allowHidden||!root.frameElement?.hidden) && !!doc.getElementById('tabHistory')?.classList.contains('active');
  const ready=()=>phase==='loaded'&&!!page&&visible()&&!!readyCheck?.();
  function controls(){
    const list=doc.getElementById('historyList');
    list.dataset.historyState=phase;list.setAttribute('aria-busy',String(phase==='loading'));
    const enabled=ready();
    list.querySelectorAll('[data-history-process]').forEach(button=>{button.disabled=!enabled;});
    if(!enabled)list.querySelectorAll('[data-receipt] + [role="status"]').forEach(status=>status.replaceChildren());
  }
  function invalidate(){revision++;pending?.controller.abort();pending=null;phase='stale';readyCheck=null;appendRetry=false;const more=doc.getElementById('journalHistoryMore');if(more){more.disabled=false;more.hidden=true;}controls();}
  function guard(){const seq=revision;return ()=>seq===revision&&ready();}
  function clear(){invalidate();ids.forEach(id=>{doc.getElementById(id).value='';});}
  function load({more=false,allowHidden=false,client,owner,authorized,currentOwner,render}){
    const status=doc.getElementById('journalHistoryStatus'),button=doc.getElementById('journalHistoryMore');
    if(!authorized||!owner?.coop_id||!visible(allowHidden)){invalidate();if(!authorized)doc.getElementById('historyList').hidden=true;return Promise.resolve(false);}
    const filters=values(),identity=JSON.stringify([owner.auth_user_id||owner.emp_id||owner.id,owner.coop_id]);
    const key=JSON.stringify([identity,filters]),pendingKey=JSON.stringify([key,allowHidden]);
    if(page&&page.identity!==identity){page=null;doc.getElementById('historyList').textContent='';doc.getElementById('historyMeta').textContent='';}
    doc.getElementById('historyList').hidden=false;
    if(pending?.key===pendingKey&&pending.more===more)return pending.promise;
    if(filters[0]&&filters[1]&&filters[0]>filters[1]){invalidate();status.textContent='시작일과 종료일을 확인해 주세요.';return Promise.resolve(false);}
    if(more&&(!page||page.key!==key||!page.hasMore||(!ready()&&!appendRetry)))return Promise.resolve(false);
    invalidate();const seq=revision,controller=new AbortController();
    const current=()=>seq===revision&&currentOwner()&&visible(allowHidden)&&key===JSON.stringify([identity,values()]);
    const cursor=more?page.next:null;
    phase='loading';controls();
    status.textContent=(page?'이전 조회 목록을 표시 중입니다. ':'')+(more?'이전 내역을 불러오는 중…':'장부를 불러오는 중…');button.hidden=!more;button.disabled=true;
    let timer,timedOut=false;
    const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{timedOut=true;reject(new Error('TIMEOUT'));controller.abort();},15000);});
    const read=Promise.resolve().then(()=>client.rpc('accounting_history_page',{
      p_from:filters[0]||null,p_to:filters[1]||null,p_keyword:filters[2],p_before_date:cursor?.date||null,p_before_key:cursor?.key||null,p_limit:20
    }).abortSignal(controller.signal));
    const promise=Promise.race([read,deadline]).then(({data,error})=>{
      if(!current())return false;if(error)throw error;
      if(!data||!Array.isArray(data.groups))throw new Error('INVALID_RESULT');
      const groups=more?new Map(page.groups):new Map();
      data.groups.forEach(group=>{if(typeof group.key!=='string'||!Array.isArray(group.rows))throw new Error('INVALID_RESULT');groups.set(group.key,group.rows);});
      page={identity,key,groups,next:data.next,hasMore:data.has_more===true};
      render([...groups.values()].flat());
      phase='loaded';readyCheck=current;appendRetry=false;controls();
      status.textContent=groups.size?(page.hasMore?'이전 내역을 더 볼 수 있습니다.':'마지막 내역까지 확인했습니다.'):'조회 조건에 맞는 전표가 없습니다.';
      button.hidden=!page.hasMore;return true;
    }).catch(()=>{
      if(!current())return false;
      phase='error';appendRetry=more;controls();
      status.textContent=(timedOut?'조회 시간이 길어지고 있습니다.':'장부를 불러오지 못했습니다.')+(page?' 이전 조회 목록을 유지했습니다.':'')+(more?' 이전 내역 더 보기를 다시 눌러 주세요.':' 조회를 눌러 다시 확인해 주세요.');
      if(more)button.hidden=false;
      return false;
    }).finally(()=>{clearTimeout(timer);if(pending?.promise===promise){pending=null;button.disabled=false;}});
    pending={key:pendingKey,more,promise,controller,allowHidden};return promise;
  }
  ids.forEach(id=>doc.getElementById(id)?.addEventListener('input',()=>{
    invalidate();
    doc.getElementById('journalHistoryMore').hidden=true;
    doc.getElementById('journalHistoryStatus').textContent=(page?'이전 조회 목록입니다. ':'')+'조회를 눌러 변경한 조건으로 확인해 주세요.';
  }));
  root.addEventListener('pagehide',invalidate);
  doc.getElementById('accTab')?.addEventListener('shown.bs.tab',()=>{if(!visible())invalidate();else controls();});
  if(root.frameElement&&root.MutationObserver)new root.MutationObserver(()=>{
    if(root.frameElement.hidden&&!pending?.allowHidden)invalidate();else controls();
  }).observe(root.frameElement,{attributes:true,attributeFilter:['hidden']});
  function describe(item){
    const raw=String(item.rawDescription||''),tx=String(item.transId||''),debits=item.debits||[],credits=item.credits||[];
    const cash=a=>/예금|현금|시재금/.test(String(a.account||''));
    const cashNet=debits.filter(cash).reduce((n,a)=>n+Number(a.amount||0),0)-credits.filter(cash).reduce((n,a)=>n+Number(a.amount||0),0);
    const side=(entries,account)=>entries.some(a=>a.account===account&&Number(a.amount)>0);
    const donation=/^DON-\d+(?:$|-(?:REV|POST)-)/.test(tx)||/^\[기부금\]/.test(raw);
    const capital=/^CAP-\d+(?:$|-(?:REV|POST)-)/.test(tx)||/^\[출자\]/.test(raw);
    const salary=/^SAL-\d{4}-\d{2}(?:$|-)/.test(tx)||/^\[급여\]/.test(raw);
    const reverse=/-REV-/.test(tx)||/\[정정취소\]/.test(raw),repost=/-POST-/.test(tx)||/\[정정재기표\]/.test(raw);
    const base=donation?'기부금':capital?'출자금':salary?'급여':/^DIV-\d+(?:$|-)/.test(tx)?'배당금':'';
    if(base&&reverse)return {title:`${base} 정정취소`,explanation:`기존 ${base} 기록을 되돌리는 전표입니다. 새 입금이나 지급 기록과 구분해 주세요.`};
    if(base&&repost)return {title:`${base} 정정 반영`,explanation:`정정한 ${base} 내용을 다시 기록한 전표입니다.`};
    if(/^FUND-RECLASS-DON-\d+-CAPITAL$/.test(tx)&&side(debits,'자산수증이익')&&side(credits,'출자금'))return {title:'기부금의 출자금 전환',explanation:'기부금으로 기록했던 금액을 출자금으로 옮긴 전표입니다. 새 입금은 아닙니다.'};
    const method=donation&&/\/transfer(?:\s|$)/.test(raw)?' · 계좌이체':donation&&/\/cash(?:\s|$)/.test(raw)?' · 현금':'';
    if(donation&&cashNet>0&&side(credits,'자산수증이익'))return {title:'기부금 입금'+method,explanation:'받은 기부금을 통장·현금의 증가와 자산수증이익으로 기록한 거래입니다.'};
    if(capital&&cashNet>0&&side(credits,'출자금'))return {title:'출자금 입금',explanation:'조합원이 납입한 출자금을 통장·현금의 증가와 출자금으로 기록한 거래입니다.'};
    if(salary&&cashNet===0&&debits.some(a=>/급여/.test(a.account)))return {title:'급여 발생 기록',explanation:'급여와 공제액·지급할 금액을 기록한 전표입니다. 통장에서 실제 지급한 전표와 구분됩니다.'};
    if(salary&&cashNet<0)return {title:'급여 지급 전표',explanation:'급여 지급에 따른 통장·현금의 출금을 기록한 전표입니다.'};
    const tax=raw.match(/부가가치세|부가세|원천세|지방소득세|법인세/);
    if(tax&&cashNet<0&&!reverse&&!/환급|취소|반환/.test(raw))return {title:`${tax[0]} 관련 출금`,explanation:`${tax[0]}와 관련된 통장·현금의 출금을 기록한 전표입니다.`};
    if(/^MONEY-/.test(tx)&&/^\[카드환급 정산\]/.test(raw)&&side(credits,'미수금')){
      if(cashNet>0)return {title:'카드 환급금 입금',explanation:'카드 취소로 돌려받을 금액을 통장으로 받은 기록입니다.'};
      if(cashNet===0&&side(debits,'미지급금'))return {title:'카드 환급금의 대금 차감',explanation:'돌려받을 금액을 카드대금에서 뺀 기록입니다. 통장 입금은 아닙니다.'};
    }
    if(/^MONEY-/.test(tx)&&/^\[착오입금 반환\]/.test(raw)&&cashNet<0&&side(debits,'가수금'))return {title:'착오입금 반환',explanation:'잘못 입금된 금액을 돌려주고 가수금을 줄인 기록입니다.'};
    // A return/cancellation is not inferred from cash direction alone.
    return {title:'',explanation:''};
  }
  function createDelete(api){
    const pane=doc.getElementById('journalDeleteRecovery'), status=doc.getElementById('journalDeleteStatus');
    const retry=doc.getElementById('journalDeleteResult');
    const prefix='erp.accounting.history.delete.v1:';
    const key=owner=>owner?prefix+encodeURIComponent(owner):'';
    const store=owner=>root.ERPWriteResult.store(key(owner),entry=>Number.isSafeInteger(entry.started));
    const version=/^[0-9a-f]{64}$/;
    const protectedMessage={
      balance:'원전표를 삭제하면 잔액이 음수가 됩니다. 해당 거래처의 차감·회수 전표를 먼저 확인해 주세요.',
      workflow:'보호된 전표입니다. 원래 처리한 화면에서 확인해 주세요.',
      closed:'결산이 마감된 전표는 삭제할 수 없습니다.',
      withdrawal:'출자금 반환과 연결된 전표입니다. 조합원 관리에서 지급일을 정정해 주세요.',
      paired:'원전표와 재분류 전표가 연결돼 있습니다. 재분류 처리 내역을 확인해 주세요.',
      money:'취소·환급과 연결된 전표입니다. 업무별 입력·카드 환급에서 확인해 주세요.',
      festival:'행사 매출에 연결된 전표입니다. 행사 매출관리에서 확인해 주세요.'
    };
    let busy=null,notice=null;
    const show=()=>api.editable()&&api.current(api.scope());
    const active=ctx=>ctx.owner===api.owner()&&api.editable()&&api.current(ctx.scope);
    function sync(){
      const owner=api.owner(),pending=show()?store(owner).read():{};
      const working=show()&&busy?.owner===owner;
      const msg=show()?(notice?.owner===owner?notice.text:pending.entry?'앞선 전표 삭제 결과를 먼저 확인해 주세요.':pending.blocked?'이전 요청 정보를 읽지 못했습니다. 장부를 다시 확인해 주세요.':''):'';
      status.textContent=msg;
      retry.hidden=!pending.entry;retry.disabled=!!working;
      retry.textContent=working?'확인 중…':'삭제 결과 확인';
      pane.hidden=!msg&&!pending.entry;
      pane.setAttribute('aria-busy',String(!!working));
    }
    function note(ctx,text){if(active(ctx)){notice={owner:ctx.owner,text};sync();}}
    const call=(name,args)=>root.ERPReadDeadline.run(signal=>{
      const q=api.client().rpc(name,args);
      return root.ERPReadDeadline.query(typeof q?.retry==='function'?q.retry(false):q,signal);
    }).then(r=>{if(!r||r.error)throw r?.error||Error('DELETE_RESULT');return r.data;});
    const request=(ctx,id,action,target=null,fingerprint=null)=>api.client().rpc('accounting_journal_delete_request',{
      p_action:action,p_coop:ctx.scope.owner.coop_id,p_request:id,p_trans:target,p_version:fingerprint
    });
    function peek(ctx,target){
      return call('accounting_journal_delete_preview',{p_coop:ctx.scope.owner.coop_id,p_trans:target}).then(view=>{
        if(view?.verified!==true||view.trans_id!==target||!['ready','missing','protected'].includes(view.state)
            ||view.state==='ready'&&(!version.test(view.version)||!Number.isSafeInteger(view.count)||view.count<1))throw Error('DELETE_PREVIEW');
        return view;
      });
    }
    function format(view){
      const money=v=>{try{return BigInt(v??'0').toLocaleString('ko-KR')+'원';}catch(_){return '금액 확인 필요';}};
      const from=view.date_from||'날짜 없음',to=view.date_to||from;
      const lines=Array.isArray(view.lines)?view.lines.map(x=>{
        const left=x.debit!=null&&x.debit!=='0'?'차변 '+money(x.debit):'';
        const right=x.credit!=null&&x.credit!=='0'?'대변 '+money(x.credit):'';
        return [String(x.account||'계정 없음').slice(0,85),left,right].filter(Boolean).join(' · ');
      }):[];
      if(view.count>lines.length)lines.push('외 '+(view.count-lines.length)+'행');
      return ['전표 '+view.trans_id,from===to?from:from+' ~ '+to,view.description||'',
        '차변 '+money(view.debit)+' · 대변 '+money(view.credit)+' · 분개 '+view.count+'행',...lines].filter(Boolean).join('\n');
    }
    async function showLatest(ctx,target,reason){
      if(!active(ctx))return;
      const fresh=peek(ctx,target).catch(()=>null);
      void api.refresh(false);
      const next=await fresh;
      if(!active(ctx))return;
      if(next?.state==='missing'){note(ctx,'전표가 바뀌어 삭제하지 않았습니다. 지금 장부에서 이 전표를 찾을 수 없습니다.');return;}
      const blocked=next?.state==='protected'?protectedMessage[next.reason]||protectedMessage.workflow:null;
      const message=blocked||(reason&&protectedMessage[reason])||'전표가 변경돼 삭제하지 않았습니다.';
      if(!next){note(ctx,message+' 장부에서 최신 전표를 다시 조회해 주세요.');return;}
      void api.alert(message+'\n\n'+format(next),'최신 전표');
      note(ctx,blocked||'최신 전표를 확인했습니다. 삭제하려면 목록에서 다시 선택해 주세요.');
    }
    function terminal(ctx,entry){
      const s=store(ctx.owner);
      if(s.clear(entry))return true;
      const live=s.read();return !live.entry&&!live.blocked;
    }
    async function settle(ctx,entry,result,target){
      if(!active(ctx))return;
      if(result?.verified!==true||result.request_id!==entry.request)throw Error('DELETE_RESULT');
      if(result.state==='processing'){
        note(ctx,'앞선 요청이 처리 중입니다. 잠시 후 삭제 결과를 다시 확인해 주세요.');return;
      }
      if(result.state==='not_received'){
        if(terminal(ctx,entry)){
          note(ctx,'이전 삭제 요청은 접수되지 않았습니다. 최신 전표를 확인하고 다시 선택해 주세요.');
          void api.refresh(false);
        }
        return;
      }
      const trans=result.trans_id;
      if(typeof trans!=='string'||!trans.trim()||trans.length>180||target&&target!==trans
        ||!['changed','missing','protected','deleted'].includes(result.state))throw Error('DELETE_RESULT');
      if(result.state==='deleted'&&(!Number.isSafeInteger(result.count)||result.count<1))throw Error('DELETE_RESULT');
      if(!terminal(ctx,entry))return;
      if(result.state==='deleted'){
        note(ctx,'전표를 삭제했습니다.');void api.refresh(true);
      }else if(result.state==='changed'){
        note(ctx,'전표가 변경돼 삭제하지 않았습니다. 최신 전표를 확인합니다.');
        await showLatest(ctx,trans);
      }else if(result.state==='missing'){
        note(ctx,'삭제하지 않았습니다. 현재 장부에서 이 전표를 찾을 수 없습니다.');void api.refresh(false);
      }else{
        note(ctx,protectedMessage[result.reason]||protectedMessage.workflow);
        await showLatest(ctx,trans,result.reason);
      }
    }
    async function recover(){
      const ctx={owner:api.owner(),scope:api.scope()};
      if(!active(ctx)||busy)return;
      const {entry}=store(ctx.owner).read();
      if(!entry)return;
      busy=ctx;note(ctx,'앞선 전표 삭제 결과를 확인합니다.');
      try{
        const result=await root.ERPReadDeadline.run(signal=>{
          const q=request(ctx,entry.request,'result');
          return root.ERPReadDeadline.query(typeof q?.retry==='function'?q.retry(false):q,signal);
        });
        if(!result||result.error)throw result?.error||Error('DELETE_RESULT');
        await settle(ctx,entry,result.data);
      }catch(_){note(ctx,'삭제 결과를 확인하지 못했습니다. 잠시 후 다시 확인해 주세요.');}
      finally{if(busy===ctx)busy=null;sync();}
    }
    async function begin(target,opener){
      const ctx={owner:api.owner(),scope:api.scope()}, current=guard();
      if(!active(ctx)||!current()||busy||typeof target!=='string'||!target||target.length>180)return;
      const s=store(ctx.owner), held=s.read();
      if(held.entry){retry.focus();return;}
      if(held.blocked){note(ctx,'이전 요청 정보를 읽지 못했습니다. 장부를 다시 확인해 주세요.');return;}
      busy=ctx;opener?.setAttribute('aria-busy','true');note(ctx,'삭제할 전표를 확인하는 중입니다.');
      try{
        const initial=await peek(ctx,target);
        if(!active(ctx)||!current())return;
        if(initial.state==='missing'){
          note(ctx,'현재 장부에서 이 전표를 찾을 수 없습니다. 목록을 다시 확인합니다.');
          void api.refresh(false);return;
        }
        if(initial.state==='protected'){note(ctx,protectedMessage[initial.reason]||protectedMessage.workflow);return;}
        const accept=await api.confirm(format(initial)+'\n\n이 전표의 차변과 대변 전체를 삭제하시겠습니까?');
        if(!active(ctx)||!current())return;
        if(!accept){notice=null;sync();return;}
        const valid=()=>active(ctx)&&current();
        const entry=await s.claim({started:Date.now()},valid);
        if(!entry){note(ctx,'앞선 삭제 결과를 먼저 확인해 주세요.');return;}
        if(!valid()){s.clear(entry);return;}
        note(ctx,'전표 삭제 결과를 기다리고 있습니다.');
        const outcome=await root.ERPWriteResult.send(()=>{
          if(!valid()||!s.matches(entry))throw Error('DELETE_SCOPE');
          return request(ctx,entry.request,'commit',target,initial.version);
        });
        if(!active(ctx))return;
        if(outcome.state==='acknowledged')await settle(ctx,entry,outcome.data,target);
        else if(outcome.state==='not_sent'){
          if(terminal(ctx,entry))note(ctx,'삭제 요청을 보내지 못했습니다. 전표를 다시 확인해 주세요.');
        }else{
          note(ctx,'삭제 결과를 받지 못했습니다. 다시 삭제하지 말고 먼저 결과를 확인해 주세요.');
        }
      }catch(_){note(ctx,s.read().entry?'삭제 결과를 확인하지 못했습니다. 잠시 후 다시 확인해 주세요.':'삭제할 전표를 확인하지 못했습니다. 장부에서 다시 선택해 주세요.');}
      finally{if(busy===ctx)busy=null;opener?.removeAttribute('aria-busy');sync();}
    }
    retry.addEventListener('click',()=>void recover());
    root.addEventListener('storage',event=>{if(event.key===null||event.key===key(api.owner()))sync();});
    return Object.freeze({begin,sync});
  }
  root.CoopAccountingHistory=Object.freeze({load,clear,invalidate,isCurrent:ready,guard,describe,createDelete});
})(window);
