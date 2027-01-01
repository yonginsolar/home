// Retry only a caller-owned, randomly named, non-overwriting upload.
// No lookup on a first attempt; never treat access or transport errors as absence.
(function (root) {
  'use strict';
  async function digest(blob) {
    const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  }
  async function received(read, file, current, expected) {
    const ensure = () => {
      if (!current()) throw Error('등록 대상이 변경되었습니다.');
    };
    ensure();
    let saved;
    try { saved = await read(); }
    catch (e) {
      ensure();
      const status = Number(e?.statusCode || e?.status);
      if (status === 404 || ((!status || status === 400) &&
          /^(?:NoSuchKey|not_found|Object not found\.?)$/i.test(e?.code || e?.message || ''))) return false;
      throw Error('파일 저장 여부를 확인하지 못했습니다. 잠시 후 다시 확인해 주세요.');
    }
    ensure();
    if (!(saved instanceof Blob) || !saved.size || saved.size !== file.size ||
        await digest(saved) !== (expected || await digest(file))) {
      throw Error('저장된 파일이 선택한 원본과 일치하지 않습니다.');
    }
    ensure();
    return true;
  }
  // One tab, one sign-in and one business target. No raw names, paths, form data,
  // account IDs, tokens or file contents. A receipt never grants access.
  const key='coop.upload.pending.v2', lifetime=24*3600000;
  const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
  let memory=[], volatile=false;
  const watched=new WeakSet();
  function list() {
    let rows=memory;
    if(!volatile)try { rows=JSON.parse(sessionStorage.getItem(key)||'[]'); } catch { volatile=true; }
    const now=Date.now();
    return Array.isArray(rows)?rows.filter(r=>r&&/^[a-f0-9]{64}$/.test(r.k)&&uuid.test(r.id)
      && Number.isSafeInteger(r.at)&&r.at<=now&&now-r.at<lifetime).slice(-128):[];
  }
  function keep(rows) {
    memory=rows.slice(-128);
    if(!volatile)try {
      if(memory.length)sessionStorage.setItem(key,JSON.stringify(memory));
      else sessionStorage.removeItem(key);
    } catch { volatile=true; }
  }
  function finish(id) {
    const rows=list();
    if(rows.some(r=>r.id===id))keep(rows.filter(r=>r.id!==id));
  }
  async function begin(client,scope,file,current,expected) {
    const auth=client.auth;
    if(!watched.has(auth)){
      watched.add(auth);
      auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT')keep([]);});
    }
    const [session,hash]=await Promise.all([auth.getSession(),expected||digest(file)]);
    const user=session.data?.session?.user;
    if(!user?.id||session.error||!current())throw Error('등록 대상이 변경되었습니다.');
    const k=await digest(new Blob([JSON.stringify([user.id,user.last_sign_in_at,scope,file.name,file.size,hash])]));
    if(!current())throw Error('등록 대상이 변경되었습니다.');
    const rows=list(), saved=rows.find(r=>r.k===k);
    const row=saved||{k,id:crypto.randomUUID(),at:Date.now()};
    if(!saved)keep([...rows,row]);
    return {id:row.id,at:row.at,resumed:!!saved,finish:()=>finish(row.id),
      received:read=>received(read,file,current,hash)};
  }
  root.CoopFileRetry = Object.freeze({received,begin,finish});
})(window);
