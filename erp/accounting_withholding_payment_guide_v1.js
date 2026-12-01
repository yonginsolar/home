(() => {
  'use strict';
  const endpoint='https://ifdqlwxgqgsvnawmhlfc.supabase.co/functions/v1/erp-withholding-payment-guide';
  const key='sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h';
  const colors=['ink','deep','soft','line','page'];
  function create(client) {
    let current=null;
    const make=(tag,label,style)=>{const e=document.createElement(tag);if(label)e.textContent=label;if(style)e.style.cssText=style;return e;};
    function close(restore=false) {
      const v=current;if(!v)return;
      current=null;v.controller.abort();
      if(v.dialog.open)v.dialog.close();
      v.dialog.remove();
      if(v.url)URL.revokeObjectURL(v.url);
      if(restore&&v.trigger.isConnected&&v.active())v.trigger.focus({preventScroll:true});
    }
    async function open({trigger,coopId,actorId,active}) {
      if(!coopId||!actorId||!active()||current)return;
      const dialog=make('dialog',null,'box-sizing:border-box;width:min(1100px,calc(100vw - 20px));max-width:none;max-height:calc(100dvh - 20px);padding:0;background:#fff;border:1px solid #b8cce2;border-radius:14px;color:#0f172a');
      dialog.id='withholdingPaymentGuide';dialog.setAttribute('aria-labelledby','withholdingPaymentGuideTitle');
      const heading=make('header',null,'display:flex;gap:12px;align-items:center;justify-content:space-between;padding:10px 14px;border-bottom:1px solid #e2e8f0');
      const title=make('h2','원천세·지방소득세 납부 안내','min-width:0;margin:0;font-size:1.05rem;line-height:1.4;word-break:keep-all');
      title.id='withholdingPaymentGuideTitle';
      const exit=make('button','닫기','flex:none;min-height:40px');exit.type='button';exit.className='btn btn-outline-secondary btn-sm';
      exit.onclick=()=>close(true);
      const status=make('p','납부 안내를 불러오는 중입니다.','margin:0;padding:14px');status.setAttribute('role','status');
      heading.append(title,exit);dialog.append(heading,status);document.body.append(dialog);
      const controller=new AbortController();
      const v=current={controller,dialog,trigger,active,url:''};
      const present=()=>current===v&&!controller.signal.aborted&&active()&&dialog.open;
      dialog.addEventListener('cancel',e=>{e.preventDefault();close(true);});
      dialog.addEventListener('close',()=>{if(current===v)close(true);});
      try {
        dialog.showModal();exit.focus();
        const session=await client.auth.getSession();
        if(!present()){if(current===v)close();return;}
        const token=session.data?.session?.access_token;
        if(session.error||!token||session.data?.session?.user?.id!==actorId){status.textContent='로그인 상태를 확인해 주세요.';return;}
        const response=await fetch(endpoint,{
          method:'POST',cache:'no-store',credentials:'omit',redirect:'error',
          headers:{authorization:'Bearer '+token,apikey:key,'Content-Type':'application/json','x-erp-host':location.hostname},
          body:JSON.stringify({coopId}),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])
        });
        if(!present()){if(current===v)close();return;}
        if(response.status===401||response.status===403){status.textContent=response.status===401?'로그인 상태를 확인해 주세요.':'현재 조합의 회계 권한으로 이 안내를 열 수 없습니다.';return;}
        if(!response.ok)throw Error('GUIDE_READ');
        const data=await response.json();
        if(!present()){if(current===v)close();return;}
        if(data?.coopId!==coopId||typeof data.html!=='string'||!data.html.startsWith('<!doctype html>'))throw Error('GUIDE_SCOPE');
        const palette=getComputedStyle(document.body);
        const values=colors.map(name=>{
          const value=palette.getPropertyValue('--erp-color-'+name).trim();
          return /^#[0-9a-f]{3,8}$/i.test(value)?'--erp-color-'+name+':'+value+';':'';
        }).join('');
        const sealed=data.html.replace('<head>',`<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"><style>:root{${values}}</style>`);
        v.url=URL.createObjectURL(new Blob([sealed],{type:'text/html;charset=utf-8'}));
        const frame=make('iframe',null,'display:block;border:0;width:100%;height:min(76dvh,820px);min-height:150px;background:#fff');
        // The Blob's origin is needed for same-document anchors; scripts remain sandboxed and blocked by CSP.
        frame.title=title.textContent;frame.setAttribute('sandbox','allow-same-origin');frame.referrerPolicy='no-referrer';
        frame.addEventListener('load',()=>{
          if(!present())return;
          frame.contentDocument?.addEventListener('keydown',event=>{
            if(event.key==='Escape'){event.preventDefault();close(true);}
          });
        });
        frame.src=v.url;status.replaceWith(frame);
      } catch (_) {
        if(present())status.textContent='납부 안내를 불러오지 못했습니다. 닫은 뒤 다시 열어 주세요.';
        else if(current===v)close();
      }
    }
    return {open,close};
  }
  window.AccountingWithholdingPaymentGuide=Object.freeze({version:'1.0.0',create});
})();
