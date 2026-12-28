// Loaded only on the first explicit send/history action in a managed corporate shelf.
(()=>{'use strict';
// Shared with the isolated ERP tab. Keep the preview and the delivery copy identical.
function corporateMailCore(){
 const clean=value=>String(value??'').replace(/[\p{Cc}\u2028\u2029]/gu,' ').trim();
 function address(value){
  if(typeof value!=='string'||value.length>254||/\p{Cc}/u.test(value))return '';
  const t=value.trim(),[local,domain,...extra]=t.split('@');
  if(extra.length||!domain||!domain.includes('.')||!local||local.length>64||local.startsWith('.')||local.endsWith('.')||local.includes('..')||
     !/^[A-Za-z0-9.!#$%&'*+/=?^_{|}~-]+$/.test(local)||!domain.split('.').every(s=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(s)))return '';
  return t;
 }
 function recipients(to,cc,blind=''){
  const seen=new Set();
  function read(raw,kind){
   if(typeof raw!=='string'||raw.length>4096)throw Error(kind);
   const list=[];
   for(const token of raw.split(/[,\r\n]+/).map(s=>s.trim()).filter(Boolean)){
    const valid=address(token);
    if(!valid)throw Error(kind);
    if(!seen.has(valid.toLowerCase()))list.push(valid);
    seen.add(valid.toLowerCase());
   }
   if(list.length>5||(!list.length&&kind==='to'))throw Error(kind);
   return list;
  }
  return {to:read(to,'to'),cc:read(cc,'cc'),blind:read(blind,'blind'),seen};
 }
 function subject(profile,files){
  if(!files.length)return '['+clean(profile.name)+'] 요청 서류 송부드립니다';
  return '['+clean(profile.name)+'] 요청 서류 송부드립니다 ('+clean(files[0].title)+(files.length>1?' 외 '+(files.length-1)+'건':'')+')';
 }
 function intro(profile){
  return '안녕하세요, '+clean(profile.name)+'입니다.\n요청하신 서류를 첨부하여 보내드립니다.';
 }
 function body(profile,files,note,message=intro(profile)){
  const name=clean(profile.name),person=[profile.role,profile.contact].map(clean).filter(Boolean).join(' ');
  const phone=clean(profile.phone),email=clean(profile.email);
  return [message.trim(),'','[첨부 서류]',
   ...files.map(f=>'- '+clean(f.title)+(f.issued_on?' (발급일 '+f.issued_on+')':'')),
   '',...(note.trim()?[note.trim(),'']:[]),'---','본 메일은 '+name+' ERP에서 자동으로 발송되었습니다.',
   '서류 관련 문의 사항이 있으시면 이 메일로 회신하시거나 아래 담당자에게 연락해 주세요.',
   ...[person&&'담당자: '+person,phone&&'연락처: '+phone,email&&'이메일: '+email].filter(Boolean).map((s,i)=>i?s:'\n'+s)].join('\n');
 }
 return {clean,address,recipients,subject,intro,body};
}

const core=corporateMailCore(),maxSize=25*1024*1024;
const problems={
 to:'받는 사람 이메일을 확인해 주세요. 최대 5명입니다.',cc:'참조 이메일을 확인해 주세요. 최대 5명입니다.',
 blind:'숨은참조 이메일을 확인해 주세요. 최대 5명입니다.',message:'본문은 1~4,000자로 입력해 주세요.',
 subject:'제목을 한 줄로 입력해 주세요.',note:'메모는 4,000자 이내로 입력해 주세요.',
 reply:'회신받을 이메일이 없습니다. 대표 이메일을 확인해 주세요.',config:'발신 설정을 확인해 주세요.',
 changed:'서류나 회신 정보가 변경됐습니다. 목록을 새로 불러와 확인해 주세요.',
 file:'첨부파일을 가져오지 못했습니다.',provider:'메일 서비스에서 접수를 거절했습니다.',
 quota:'오늘 조합 발송 한도 30회에 도달했습니다.',limits:'첨부는 최대 15건, 합계 25MB까지 가능합니다.',
 demo:'시연 계정에서는 이메일을 발송할 수 없습니다.',uncertain:'메일 접수 여부를 확인할 수 없습니다. 다시 보내기 전에 발송 상태를 확인해 주세요.',
 pending:'이 발송 요청을 처리 중입니다. 발송 이력을 확인해 주세요.',record:'메일이 접수됐으나 이력 저장을 확인하지 못했습니다. 다시 보내지 마세요.',
 conflict:'이전 발송 결과를 먼저 확인해 주세요.',denied:'발송 권한을 확인해 주세요.',retry:'메일 처리 결과를 확인하지 못했습니다.',
 request:'입력 내용을 확인해 주세요.'
};
function open({db,coop,el,button,row,today,docTitle,dialog:m,close,current,deny,signal,documents,available}){
 const alive=()=>!signal.aborted&&current()&&m.open&&m.isConnected;
 m.classList.add('corp-mail');
 const status=el('div','corp-mail-status');status.setAttribute('role','status');
 const style=el('style','',`
 #corporateRoot .corp-mail {width:min(730px,96vw);max-height:94dvh;overflow-y:auto;overscroll-behavior:contain}
 #corporateRoot .corp-mail textarea{resize:vertical;min-height:46px;line-height:1.45}
 #corporateRoot .corp-mail .mail-field{display:grid;gap:4px;min-width:0;font-size:14px;font-weight:600}
 #corporateRoot .corp-mail .form-control{font-weight:400;display:block}
 #corporateRoot .mail-pane{display:grid;gap:12px;grid-template-columns:minmax(0,1fr)}
 #corporateRoot .mail-card{border:1px solid var(--bs-border-color);border-radius:11px;padding:12px;min-width:0;overflow-wrap:anywhere}
 #corporateRoot .mail-card .mail-file{display:grid;gap:8px;align-items:center;grid-template-columns:minmax(0,1fr) auto;margin-top:6px}
 #corporateRoot .mail-card .mail-file button{min-height:36px;padding:5px 10px}
 #corporateRoot .mail-preview{white-space:pre-wrap;font-size:14px;overflow-wrap:anywhere;padding-top:10px;line-height:1.6}
 #corporateRoot .mail-choices{max-height:182px;overflow:auto}
 #corporateRoot .mail-choice{display:grid;grid-template-columns:22px minmax(0,1fr);align-items:center;gap:6px;min-height:44px;cursor:pointer}
 #corporateRoot .corp-mail summary{cursor:pointer;font-size:14px;font-weight:600;color:var(--doc-accent)}
 #corporateRoot .corp-mail .mail-send{padding:10px 24px;min-height:44px}
 #corporateRoot .mail-footer{display:flex;justify-content:flex-end;align-items:center;gap:8px;position:sticky;bottom:-16px;background:var(--bs-body-bg);border-top:1px solid var(--bs-border-color);padding:10px 0;z-index:2}
 #corporateRoot .mail-footer .mail-hint{flex:1;min-width:0;font-size:13px}
 #corporateRoot .corp-mail-status:not(:empty){margin:8px 0}
 #corporateRoot .mail-pane .corp-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
 #corporateRoot .corp-mail .mail-field textarea{resize:vertical;scroll-margin-bottom:80px}
 #corporateRoot .corp-mail .mail-field textarea:focus{min-height:52px}
 #corporateRoot .corp-mail .mail-copy{font-size:14px;cursor:pointer;display:grid;grid-template-columns:20px minmax(0,1fr)}
 @media(max-width:575px){#corporateRoot .corp-mail{padding:12px}#corporateRoot .mail-footer{bottom:-12px}
 #corporateRoot .mail-card .mail-file button{min-height:42px}#corporateRoot .corp-mail .mail-send{padding:10px 14px}}
 `);
 const pane=el('section','mail-pane');
 m.append(style,status,pane);
 if(!m.open)m.showModal();
 const say=(msg,err=true)=>{status.className='corp-mail-status'+(err?' text-danger':'');status.textContent=msg;};
 const small=text=>el('div','corp-file-hint',text);
 const badge=(text,cls='danger')=>el('span','badge text-bg-'+cls,text);
 const history=el('section','mail-pane'),logStatus=el('div','corp-mail-status');
 const historyButton=button('발송 이력',()=>{
  if(sending||!alive())return;
  const viewing=history.hidden;
  history.hidden=!viewing;status.hidden=pane.hidden=footer.hidden=viewing;
  historyButton.textContent=viewing?'작성으로 돌아가기':'발송 이력';
  m.scrollTop=0;
  if(viewing&&!history.hasChildNodes())loadHistory();
 });
 const closer=m.querySelector('button'),actions=el('div',row);
 closer.replaceWith(actions);actions.append(historyButton,closer);
 history.hidden=true;m.append(history);
 function loadHistory(){
  const pane=el('div','mail-pane');
  const say=(msg,err=true)=>{logStatus.className='corp-mail-status'+(err?' text-danger':'');logStatus.textContent=msg;};
  const more=button('더보기',historyPage),formatter=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'medium'});
  let cursor=null,loading=false;
  history.append(logStatus,pane,more);
  async function historyPage(){
   if(!alive()||loading)return;
   loading=true;more.disabled=true;more.hidden=!cursor;say('발송 이력을 불러오는 중…',false);
   try{
    const r=await db.rpc('erp_corporate_mail_history',{p_coop:coop,p_before:cursor?.created_at||null,p_before_id:cursor?.id||null}).abortSignal(signal);
    if(!alive())return;
    if([401,403].includes(r.status)||r.error?.code==='42501')return deny();
    if(r.error||!Array.isArray(r.data))throw Error();
    const list=r.data.slice(0,25),fragment=document.createDocumentFragment();
    for(const entry of list){
     const card=el('article','mail-card'),sent=entry.status==='sent';
     const head=el('div',row+' justify-content-between');
     head.append(el('strong','',entry.subject),badge(sent?'발송 완료':entry.error_code==='uncertain'?'접수 확인 필요':'실패',sent?'success':'danger'));
     card.append(head,small(formatter.format(new Date(entry.created_at))+' · '+(entry.actor_name||entry.actor_emp_id||'관리자')),
      el('div','small','받는 사람: '+entry.to_emails.join(', ')));
     if(entry.cc_emails.length)card.append(el('div','small','참조: '+entry.cc_emails.join(', ')));
     if(entry.bcc_count)card.append(small('숨은참조 '+entry.bcc_count+'명'+(entry.bcc_included?' · 대표 이메일 포함':'')));
     else if(entry.bcc_included)card.append(small('조합 대표 이메일로 사본 발송 요청'));
     card.append(el('div','small',entry.attachments.map(d=>d.title+' v'+d.version_no).join(' · ')));
     if(!sent)card.append(el('div','text-danger small',problems[entry.error_code]||'발송에 실패했습니다.'));
     fragment.append(card);
    }
    pane.append(fragment);cursor=list.at(-1)||cursor;
    say(cursor?'':'발송 이력이 없습니다.',false);more.hidden=r.data.length<=25;more.textContent='더보기';
    if(cursor&&more.hidden)more.remove();
   }catch{
    if(!alive())return;
    say('발송 이력을 불러오지 못했습니다.');more.hidden=false;more.textContent='다시 시도';
   }finally{loading=false;more.disabled=false;}
  }
  void historyPage();return;
 }
 const files=[],excluded=[],choices=[];
 for(const d of available){
  const v=d.versions.find(x=>x.id===d.current_version_id);
  if(!v){say(problems.changed);return;}
  const picked=documents.includes(d);
  if(v.link_host){if(picked)excluded.push(docTitle(d));continue;}
  const entry={id:d.id,version:v.id,version_no:v.version_no,title:d.title,label:docTitle(d),issued_on:v.issued_on,valid_until:v.valid_until,size:Number(v.file_size)};
  choices.push(entry);if(picked)files.push(entry);
 }
 const notice=el('div',row),summary=el('strong'),items=el('div'),card=el('section','mail-card');
 const chooser=el('details','mail-card'),lookup=el('input','form-control'),matches=el('div','mail-choices');
 lookup.type='search';lookup.placeholder='서류명 검색';lookup.setAttribute('aria-label','첨부 서류 검색');lookup.autocomplete='off';
 chooser.open=!files.length;
 chooser.append(el('summary','','서류 선택'),lookup,matches);
 function fillChoices(){
  const term=lookup.value.trim().toLowerCase();
  matches.replaceChildren();
  for(const f of choices){
   if(!f.label.toLowerCase().includes(term))continue;
   const label=el('label','mail-choice'),c=el('input','form-check-input');
   c.type='checkbox';c.checked=files.includes(f);
   c.onchange=()=>{
    if(!alive()||sending||locked||unknown)return;
    if(c.checked)files.push(f);else files.splice(files.indexOf(f),1);
    render(false);
   };
   label.append(c,el('span','',f.label));matches.append(label);
  }
  if(!matches.childElementCount)matches.textContent=choices.length?'검색 결과가 없습니다.':'목록에 첨부할 파일이 없습니다.';
 }
 lookup.oninput=fillChoices;chooser.ontoggle=()=>{if(chooser.open)fillChoices();};
 card.append(summary,items);pane.append(notice);
 if(!files.length)pane.append(chooser);
 if(excluded.length)pane.append(small('외부 링크는 첨부할 수 없어 '+excluded.length+'건 제외: '+excluded.join(', ')));
 const fields=el('div','mail-pane'),top=el('div','corp-grid');
 const footer=el('div','mail-footer'),hint=el('div','mail-hint text-danger'),send=button('발송',submit,'primary');
 hint.setAttribute('role','alert');send.classList.add('mail-send');send.disabled=true;footer.append(hint,send);
 pane.append(fields,card);if(!chooser.parentNode)pane.append(chooser);m.append(footer);
 let profile,sending=false,locked=false,dirty=false,key=crypto.randomUUID(),unknown=false;
 const mb=size=>size>0&&size<5243?'<0.01':(size/1048576).toFixed(2);
 const sum=()=>files.reduce((s,f)=>s+f.size,0);
 const blocked=()=>!files.length?'첨부할 파일이 없습니다.':files.length>15?'첨부는 최대 15건까지 가능합니다.':sum()>maxSize?'25MB 한도를 '+(sum()-maxSize).toLocaleString('ko-KR')+'바이트 초과했습니다. 첨부를 줄여 주세요.':'';

 function field(title,rows=1,placeholder=''){
  const wrap=el('label','mail-field',title),n=el(rows?'textarea':'input','form-control');
  if(rows)n.rows=rows;
  n.placeholder=placeholder;n.setAttribute('aria-label',title);n.autocomplete='off';
  wrap.append(n);return n;
 }
 const to=field('받는 사람',1,'쉼표 또는 줄바꿈으로 최대 5명'),cc=field('참조 (선택)',1,'최대 5명'),
  blind=field('숨은참조 (선택)',1,'최대 5명'),subject=field('제목',1),message=field('본문',3);
 const fit=()=>{subject.style.height='auto';subject.style.height=Math.min(165,subject.scrollHeight+3)+'px';};
 subject.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)e.preventDefault();};
 to.inputMode=cc.inputMode=blind.inputMode='email';to.autocapitalize=cc.autocapitalize=blind.autocapitalize='none';to.spellcheck=cc.spellcheck=blind.spellcheck=false;
 const copy=el('label',row+' mail-copy'),bcc=el('input','form-check-input');
 bcc.type='checkbox';copy.append(bcc,el('span','','조합 대표 이메일로 사본 받기(숨은참조)'));
 const preview=el('details','mail-card'),body=el('div','mail-preview');
 preview.append(el('summary','','발송 본문 미리보기'),body);pane.append(preview);
 preview.hidden=true;
 top.append(cc.parentNode,blind.parentNode);
 function render(sync=true){
  if(sync&&chooser.open)fillChoices();
  const warning=files.filter(f=>f.valid_until&&f.valid_until<today());
  notice.hidden=!warning.length;notice.replaceChildren();
  if(warning.length)notice.append(badge('만료 서류 '+warning.length+'건'),small('만료일을 확인해 주세요.'));
  summary.textContent='선택 서류 '+files.length+'건 · 총 '+mb(sum())+' MB / 최대 25MB';
  items.replaceChildren();
  for(const f of files){
   const line=el('div','mail-file'),text=el('div','',f.label);
   text.append(small('v'+f.version_no+' · '+mb(f.size)+' MB'));
   if(warning.includes(f))text.append(badge('만료됨 · '+f.valid_until));
   const exclude=button('제외',()=>{
    if(!alive()||sending||locked||unknown)return;
    files.splice(files.indexOf(f),1);render();
   });
   exclude.setAttribute('aria-label',f.label+' 제외');line.append(text,exclude);items.append(line);
  }
  if(profile){
   if(!dirty)subject.value=core.subject(profile,files);
   fit();
   body.textContent=core.body(profile,files,'',message.value);
   preview.hidden=!files.length;
  }
  hint.textContent=blocked();send.disabled=!!blocked()||!profile||sending||locked;
 }
 message.oninput=()=>{body.textContent=core.body(profile,files,'',message.value);};
 subject.oninput=()=>{dirty=true;fit();};
 fields.oninput=()=>{hint.textContent=blocked();};
 const invoke=async(action,p={},id)=>{
  const headers={'x-erp-host':window.CoopRouteGuard?.getErpRuntimeHost(location)||location.hostname};
  if(id)headers['Idempotency-Key']=id;
  const {data,error}=await db.functions.invoke('coop-corporate-document-mail',{body:{action,coop,...p},headers,signal});
  if(!alive())return;
  if(error){
   const status=error.context?.status;
   let code;try{code=(await error.context.json()).code;}catch{}
   if(!alive())return;
   if(status===401||(status===403&&code!=='demo')){deny();return;}
   return {ok:false,code:code||'retry',status};
  }
  if(!data)throw Error();
  return {ok:true,data};
 };
 async function prepare(){
  if(!alive()||!choices.length)return;
  const retry=button('다시 시도',prepare);
  fields.replaceChildren();say('발신 정보를 확인하는 중…',false);
  try{
   const result=await invoke('context');
   if(!result||!alive())return;
   if(!result.ok)throw Error(result.code);
   profile=result.data;
   if(!profile.revision||!profile.from||!profile.reply_to)throw Error('retry');
   say('',false);
   copy.hidden=!profile.email;bcc.checked=!!profile.email;
   message.value=core.intro(profile);
   fields.append(small('발신: '+profile.from+' · 회신: '+profile.reply_to),to.parentNode,top,copy,subject.parentNode,message.parentNode);
   render();if(!pane.hidden&&!matchMedia('(pointer:coarse)').matches)(files.length?to:lookup).focus({preventScroll:true});
  }catch(e){
   if(!alive())return;
   say(problems[e.message]||'발신 정보를 확인하지 못했습니다.');
   if(e.message!=='demo')fields.append(retry);
  }
 }
 async function submit(){
  if(!alive()||sending||locked||!profile||blocked())return;
  let fieldError;
  try{core.recipients(to.value,cc.value,blind.value);}catch(e){fieldError=e.message;}
  if(!fieldError&&(!subject.value.trim()||subject.value.length>500||/[\p{Cc}\u2028\u2029]/u.test(subject.value)))fieldError='subject';
  if(!fieldError&&(!message.value.trim()||message.value.length>4000))fieldError='message';
  if(fieldError){
   hint.textContent=problems[fieldError];({to,cc,blind,subject,message})[fieldError]?.focus();return;
  }
  sending=true;send.disabled=true;send.textContent='발송 중…';pane.inert=true;
  historyButton.disabled=closer.disabled=true;
  const cancel=m.oncancel;m.oncancel=e=>e.preventDefault();
  const args={items:files.map(({id,version,title,issued_on,valid_until})=>({id,version,title,issued_on,valid_until})),
    to:to.value,cc:cc.value,bcc:bcc.checked,subject:subject.value,note:'',message:message.value,blind:blind.value,revision:profile.revision};
  try{
   const res=await invoke('send',args,key);
   if(!alive()||!res)return;
   if(res.ok&&res.data.code==='sent'){
    locked=true;
    say('이메일을 발송했습니다.',false);pane.replaceChildren();footer.remove();history.replaceChildren();m.scrollTop=0;
    return;
   }
   if(!res.status||res.status>=500&&res.code!=='record'||res.code==='pending')throw Error('retry');
   unknown=false;
   hint.textContent=problems[res.code]||'발송하지 못했습니다.';
   locked=['record','quota','conflict','uncertain','changed','demo'].includes(res.code);
   if(!locked)key=crypto.randomUUID();
  }catch{
   unknown=true;
   hint.textContent='응답을 확인하지 못했습니다. 같은 요청으로 다시 확인해 주세요.';
  }finally{
   if(alive()){
    sending=false;pane.inert=unknown||locked;historyButton.disabled=closer.disabled=false;m.oncancel=cancel;
    send.disabled=locked;send.textContent=unknown?'다시 확인':'발송';
    if(locked)closer.focus({preventScroll:true});
   }
  }
 }
 render();void prepare();
}
window.CoopDocumentMail={open};
})();
