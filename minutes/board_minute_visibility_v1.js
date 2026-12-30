(() => {
  'use strict';
  const reasons=['개인정보 보호','인사·노무 관련','사업상 비밀·계약 협상','법률·분쟁·이해상반','외부 기관 비공개 요청','기타'];
  const el=(tag,cls,text)=>{
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    if(text!=null)node.textContent=text;
    return node;
  };
  function open({current,request,sanitize,notify,opener}) {
    if (!current()||document.getElementById('boardPrivacyDialog')) return;
    const d=el('dialog'),head=el('header'),title=el('h2','','안건별 공개 설정');
    d.id='boardPrivacyDialog';title.id=d.id+'Title';d.setAttribute('aria-labelledby',title.id);
    const body=el('div','privacy-body'),list=el('div'),view=el('div','privacy-preview');
    const note=el('p','privacy-note'),err=el('div','privacy-error'),footer=el('footer');
    err.setAttribute('role','alert');view.hidden=true;
    function button(label,handler,primary=false){
      const b=el('button','btn '+(primary?'btn-blue':'btn-outline'),label);
      b.type='button';b.onclick=handler;return b;
    }
    let busy=false,state=null,preview=null,selection=null,closed=false,rows=[],abort;
    const active=()=>!closed&&current()&&d.open;
    function dispose(){
      if(closed)return;
      closed=true;observer.disconnect();abort?.abort();
      window.removeEventListener('pagehide',dispose);
      if(d.open)d.close();d.remove();
      if(current())opener.focus({preventScroll:true});
    }
    const observer=new MutationObserver(()=>{if(!active())dispose();});
    const close=button('닫기',dispose),back=button('다시 선택',()=>edit()),next=button('조합원용 미리보기',advance,true);
    d.oncancel=e=>{if(busy&&preview)e.preventDefault();};
    d.onclose=dispose;head.append(title,close);
    body.append(note,list,view);footer.append(back,next);
    d.append(head,body,err,footer);document.body.append(d);d.showModal();
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
    if(window.frameElement)observer.observe(window.frameElement,{attributes:true,attributeFilter:['hidden']});
    window.addEventListener('pagehide',dispose);
    function renderItem(item){
      const wrap=el('div','privacy-item'),line=el('label'),box=el('input');
      box.type='checkbox';box.checked=item.locked||!!item.reason;box.disabled=!!item.locked;
      const text=el('span');text.append(el('small','',item.number),el('strong','',item.title));
      line.append(text,box,el('span','',item.locked?'기존 비공개':'비공개'));wrap.append(line);
      const fields=el('div','privacy-fields');
      const caption=el('input'),reason=el('select'),detail=el('input');
      function add(label,field){
        const row=el('label','',label);row.append(field);fields.append(row);
        return row;
      }
      caption.maxLength=300;caption.value=item.public_title||'비공개 안건';
      reason.add(new Option('사유 선택',''));
      reasons.forEach(r=>reason.add(new Option(r,r)));
      reason.value=!item.reason?'':reasons.includes(item.reason)?item.reason:'기타';
      detail.maxLength=200;detail.value=reason.value==='기타'?item.reason:'';
      add('공개용 제목',caption);add('비공개 사유',reason);const extra=add('공개용 사유',detail);
      function show(){
        fields.hidden=!box.checked;extra.hidden=reason.value!=='기타';
        if(!busy&&state)next.disabled=!state.orphaned&&!rows.some(r=>r.changed());
      }
      box.onchange=reason.onchange=caption.oninput=detail.oninput=show;
      if(!item.locked)wrap.append(fields);
      else wrap.append(el('small','',item.public_title+' · '+item.reason));
      list.append(wrap);show();
      const selected=()=>box.checked&&!item.locked;
      const value=()=>({id:item.id,public_title:caption.value.trim(),reason:extra.hidden?reason.value:detail.value.trim()});
      return {
        changed:()=>!item.locked&&(box.checked!==!!item.reason||(box.checked&&
          (value().public_title!==item.public_title||value().reason!==item.reason))),
        selected,value,
        invalid:()=>selected()&&(!value().public_title?caption:!value().reason?(extra.hidden?reason:detail):null)
      };
    }
    function edit(){
      list.hidden=false;view.hidden=back.hidden=true;view.replaceChildren();
      err.textContent='';preview=null;body.scrollTop=0;
      note.textContent=state.published?'저장하면 공개 중인 조합원 열람본에 바로 반영됩니다.':'공개 설정을 저장해도 의사록은 공개되지 않습니다.';
      next.textContent='조합원용 미리보기';next.disabled=!state.orphaned&&!rows.some(r=>r.changed());
    }
    async function advance(){
      if(busy||!active())return;
      if(!state)return load();
      if(!preview){
        const invalid=rows.map(r=>r.invalid()).find(Boolean);
        if(invalid){err.textContent='공개용 제목과 비공개 사유를 입력해 주세요.';invalid.focus();return;}
        selection=rows.filter(r=>r.selected()).map(r=>r.value());
      }
      const params={p_revision:state.revision,p_selection:selection};
      if(preview)params.p_confirm=preview.confirm;
      await run(params,data=>{
        if(preview){
          if(!data?.saved)throw Error();
          dispose();notify('공개 설정을 저장했습니다.');return;
        }
        if(!data?.html||!data.confirm)throw Error();
        view.innerHTML=sanitize(data.html);
        list.hidden=true;view.hidden=back.hidden=false;body.scrollTop=0;
        note.textContent=(data.summary?'조합원용 요약본 · 원본 본문과 첨부는 제외됩니다.':'조합원에게 원본과 첨부가 표시됩니다.')+(state.published?' 저장 즉시 반영됩니다.':'');
        next.textContent='설정 저장';preview=data;
      });
    }
    function load(){
      state=preview=null;list.replaceChildren();view.replaceChildren();view.hidden=back.hidden=true;
      note.textContent='공개 설정을 불러오고 있습니다.';next.textContent='다시 시도';
      return run({},data=>{
        if(!data?.revision||!Array.isArray(data.items))throw Error();
        state=data;rows=data.items.map(renderItem);edit();
        if(state.orphaned)note.textContent='비공개하던 안건이 삭제됐습니다. 미리보기에서 공개 범위를 다시 확인해 주세요.';
        else if(!rows.length)note.textContent='공개 설정을 변경할 안건이 없습니다.';
      });
    }
    async function run(params,done){
      busy=true;err.textContent='';next.disabled=back.disabled=true;close.disabled=!!preview;list.inert=true;
      abort=new AbortController();
      const timer=setTimeout(()=>abort.abort(),15000);
      try{
        const {data,error}=await request(params,abort.signal);
        if(!active())return;
        if(error)throw error;
        done(data);
      }catch(e){
        if(!active())return;
        if(preview||e?.code==='PT409'||e?.code==='42501'){
          const check=!!preview;
          state=preview=null;rows=[];view.replaceChildren();list.replaceChildren();back.hidden=true;
          next.textContent='다시 확인';
          note.textContent=e?.code==='42501'?'의사록 관리 권한을 확인해 주세요.':e?.code==='PT409'?
            '의사록이나 공개 설정이 변경됐습니다. 다시 확인해 주세요.':
            check?'저장 결과를 확인하지 못했습니다. 다시 확인해 주세요.':'공개 설정을 확인할 수 없습니다.';
        }else if(!state)note.textContent='공개 설정을 불러오지 못했습니다.';
        else err.textContent='미리보기를 불러오지 못했습니다. 다시 시도해 주세요.';
      }finally{
        clearTimeout(timer);busy=false;
        if(active()){
          list.inert=false;back.disabled=close.disabled=false;
          next.disabled=!!state&&!preview&&!state.orphaned&&!rows.some(r=>r.changed());
        }else dispose();
      }
    }
    load();
  }
  window.BoardMinuteVisibility=Object.freeze({open});
})();
