/* UI modal revision: 20261013.1 — preserve business versions, authority and drafts. */
/* Member Telegram connection v1.0.4 — shared only for the same coop/own Auth account. */
(() => {
  'use strict';
  let client=null, context=null, revision=0, pending=false, request=null;
  const byId=id=>document.getElementById(id);
  function setBusy(value) {
    pending=value;
    for (const id of ['memberTelegramConnect','memberTelegramDisconnect','memberTelegramRefresh']) if (byId(id)) byId(id).disabled=value;
  }
  let expiresAt=0, expiryTimer=null;
  function clearLink() {
    clearTimeout(expiryTimer);expiryTimer=null;expiresAt=0;
    const link=byId('memberTelegramOpen');
    if (link) { link.hidden=true; link.removeAttribute('href'); }
  }
  function expireLink() {
    if (!expiresAt || expiresAt>Date.now()) return false;
    clearLink();
    byId('memberTelegramState').textContent='연결 시간이 만료됐습니다. 연결하기를 다시 눌러 주세요.';
    return true;
  }
  // A suspended tab may resume after its one-shot timer was due.
  window.addEventListener('pageshow',expireLink);
  window.addEventListener('focus',expireLink);
  document.addEventListener('visibilitychange',()=>{if (!document.hidden) expireLink();});
  byId('memberTelegramOpen')?.addEventListener('click',e=>{if (expireLink()) e.preventDefault();});
  async function invoke(name) {
    const controller=request=new AbortController();
    const {signal}=controller;
    const stop=new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
    const timer=setTimeout(()=>controller.abort(),10000);
    try {
      const query=client.rpc(name);
      const result=await Promise.race([query.abortSignal?.(signal)??query,stop]);
      if (result.error || result.data==null) throw new Error('TELEGRAM_UNAVAILABLE');
      return result.data;
    } finally {
      clearTimeout(timer);
      if (request===controller) request=null;
    }
  }
  function setContext(nextClient,next) {
    const key=JSON.stringify([next.authUserId,next.coopId,next.profileId,next.isOwn]);
    if (context?.key===key) return;
    request?.abort();client=nextClient;context={...next,key};revision++;setBusy(false);clearLink();
    const card=byId('memberTelegramCard');
    if (card) { card.hidden=next.isOwn!==true; card.open=false; }
    if (byId('memberTelegramState')) byId('memberTelegramState').textContent='';
    if (byId('memberTelegramConnect')) byId('memberTelegramConnect').hidden=true;
    if (byId('memberTelegramDisconnect')) byId('memberTelegramDisconnect').hidden=true;
  }
  async function perform(action) {
    if (pending || !client || context?.isOwn!==true || !context.authUserId || !context.coopId) return;
    const current=revision, owner=context.key;
    const isCurrent=()=>current===revision && context?.key===owner && context?.isOwn===true;
    setBusy(true);
    try {
      if (action==='connect') {
        clearLink();
        const data=await invoke('member_issue_my_telegram_link_request');
        if (!isCurrent()) return;
        const url=new URL(String(data?.connect_url || ''));
        if (url.protocol!=='https:' || url.hostname!=='t.me' || url.username || url.password || !/^\/[A-Za-z0-9_]{5,32}$/.test(url.pathname)
          || !/^[a-f0-9]{64}$/.test(url.searchParams.get('start') || '')) throw new Error('LINK_INVALID');
        const deadline=Date.parse(data.expires_at);
        if (!Number.isFinite(deadline)) throw new Error('LINK_INVALID');
        expiresAt=deadline;
        if (expireLink()) return;
        expiryTimer=setTimeout(expireLink,expiresAt-Date.now());
        byId('memberTelegramOpen').href=url.href;byId('memberTelegramOpen').hidden=false;
        byId('memberTelegramState').textContent='텔레그램을 열고 시작 버튼을 눌러 주세요. 연결 후 연결 확인을 누르면 됩니다.';
        return;
      }
      if (action==='disconnect') {
        if (!(await window.CoopDialog.confirm('이 조합의 본인 계정에서 사용하는 텔레그램 알림 연결을 해제할까요? ERP 연결도 함께 해제됩니다.'))) return;
        if (!isCurrent()) return;
        await invoke('member_disconnect_my_telegram_link').catch(()=>null);
        if (!isCurrent()) return;
        clearLink();
      }
      const data=await invoke('member_get_telegram_link_status');
      if (!isCurrent()) return;
      if (typeof data?.linked!=='boolean') throw new Error('STATUS_MISSING');
      byId('memberTelegramState').textContent=data?.connection_conflict
        ?'ERP와 조합원 화면의 연결이 다릅니다. 연결을 해제한 뒤 본인 텔레그램을 다시 연결해 주세요.'
        :data?.linked?(data?.shared_connection?'연결됨 · 같은 조합의 본인 ERP 계정에서도 이 연결을 사용합니다.':'연결됨'):data?.enabled?'미연결':'현재 텔레그램 연결을 사용할 수 없습니다.';
      byId('memberTelegramConnect').hidden=data?.enabled!==true || data?.linked===true;
      byId('memberTelegramDisconnect').hidden=data?.linked!==true;
      if (data.linked || !data.enabled) clearLink();
      else expireLink();
    } catch (_) {
      if (!isCurrent()) return;
      clearLink();
      byId('memberTelegramConnect').hidden=byId('memberTelegramDisconnect').hidden=true;
      byId('memberTelegramState').textContent=action==='connect'
        ?'연결 링크를 확인하지 못했습니다. 연결 확인을 눌러 주세요.'
        :'연결 상태를 확인하지 못했습니다. 연결 확인을 눌러 주세요.';
    } finally { if (isCurrent()) setBusy(false); }
  }
  const clear=()=>setContext(null,{authUserId:null,coopId:null,profileId:null,isOwn:false});
  window.MemberTelegramConnection={setContext,perform,clear};
})();
