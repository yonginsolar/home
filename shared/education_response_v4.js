(function () {
  'use strict';
  const find=id=>document.getElementById(id);
  const qs=new URLSearchParams(location.search), purpose=qs.get('purpose'), token=qs.get('qr');
  const status=find('publicStatus'), retry=find('retryContext'), member=find('memberArea');
  const guest=find('guestForm'), feedback=find('feedbackForm');
  const ratingLabel=find('feedbackRatingLabel'), commentLabel=find('feedbackCommentLabel');
  const legacy=find('legacyFeedback'), questionArea=find('feedbackQuestions');
  let formLoading;
  function surveyForm(){
    if(window.CoopEducationSurveyForm)return Promise.resolve(window.CoopEducationSurveyForm);
    return formLoading??=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=questionArea.dataset.surveySrc;script.integrity=questionArea.dataset.surveyIntegrity;script.crossOrigin='anonymous';
      script.onload=()=>window.CoopEducationSurveyForm?resolve(window.CoopEducationSurveyForm):reject(new Error());
      script.onerror=()=>{script.remove();reject(new Error());};
      document.head.append(script);
    }).catch(error=>{formLoading=null;throw error;});
  }
  const defaultRating=ratingLabel.textContent, defaultComment=commentLabel.textContent;
  const memberSubmit=find('memberSubmit'), login=find('memberSignIn'), loginHint=find('memberSignInHint');
  const controls=()=>[...document.querySelectorAll('button,input,textarea,select')].filter(el=>el!==retry);
  let version=0, working=false, completed=false, open=false, receipt=null, revision=null, collect=null;
  const valid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const application=purpose==='application';

  if ((!application && purpose!=='feedback') || !valid.test(token||'')) {
    status.textContent='사용할 수 없는 QR입니다.';
    return;
  }
  const publicHost=window.CoopRouteGuard?.getPublicRuntimeHost?.(location) || location.hostname;
  const db=window.supabase?.createClient(
    'https://ifdqlwxgqgsvnawmhlfc.supabase.co','sb_publishable_lkVhLJDe8WmOPzsWOMkKdg_pjVwVS-h',
    {global:{headers:{'x-public-host':publicHost}},auth:{persistSession:application,autoRefreshToken:application,detectSessionInUrl:false}}
  );
  if (!db) {status.textContent='화면을 열지 못했습니다. 인터넷 연결을 확인한 뒤 다시 열어 주세요.';return;}
  const formatter=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'long',timeStyle:'short'});
  const formatted=value=>value?formatter.format(new Date(value)):'';
  find('purposeLabel').textContent=application?'교육 사전 신청':'교육 익명 피드백';
  const messages={
    INVALID:'사용할 수 없는 QR입니다.', CLOSED:'사전 신청이 마감됐습니다.', NOT_OPEN:'교육이 끝난 뒤 피드백을 남길 수 있습니다.',
    GUEST_NOT_ALLOWED:'이 교육은 비조합원 사전 신청을 받지 않습니다.', LOGIN_REQUIRED:'이 조합의 조합원 계정으로 로그인해 주세요.',
    CONSENT_REQUIRED:'나이 확인과 개인정보 수집 동의가 필요합니다.', INVALID_INPUT:'입력한 내용을 다시 확인해 주세요.',
    SURVEY_CHANGED:'설문이 수정됐습니다. 새 질문을 확인한 뒤 제출해 주세요.'
  };
  const codeBox=find('applicationReceipt'), cancel=find('guestCancellation'), code=find('cancelInput');
  let mine=null,lastContext=null,submission='',identity=0;
  function clearNumber(){
    code.value='';find('cancelCode').textContent='';codeBox.hidden=true;
    cancel.open=false;find('copyCancelCode').textContent='번호 복사';
  }
  function applicationView(data){
    lastContext=data;
    mine=data.my_application||null;
    member.hidden=false;memberSubmit.hidden=!data.member_can_apply;
    memberSubmit.textContent=mine?'내 신청 취소':'조합원으로 신청';
    login.hidden=loginHint.hidden=!!data.member_can_apply;
    guest.hidden=!data.guest_registration||!!data.member_can_apply;
    cancel.hidden=false;
  }
  const hide=()=>{member.hidden=guest.hidden=feedback.hidden=cancel.hidden=codeBox.hidden=true;};
  async function request(action,fields={}) {
    const rpc=application?'education_flow_public_v1':'education_flow_public_v3';
    const {data,error}=await db.rpc(rpc,{p_purpose:purpose,p_action:action,p_token:token,p_fields:fields});
    if(error || !data?.status)throw new Error('EDUCATION_RESPONSE_UNCONFIRMED');
    return data;
  }
  async function load(message='') {
    if(completed||working)return;
    const requestVersion=++version;
    retry.hidden=true;open=false;
    try {
      const data=await request('context');
      if(requestVersion!==version || completed)return;
      if(data.title) {
        find('workshopTitle').textContent=data.title;
        const address=[data.location,data.address_detail].filter(Boolean).join(' ');
        const meta=find('workshopMeta');
        meta.textContent=[formatted(data.starts_at),address].filter(Boolean).join(' · ');
        meta.hidden=!meta.textContent;
        const details=find('workshopDetails');
        details.textContent=application?[data.instructor&&`강사: ${data.instructor}`,data.instructor_profile,data.education_content].filter(Boolean).join('\n'):'';
        details.hidden=!details.textContent;
      }
      hide();
      if(data.status!=='OPEN') {status.textContent=messages[data.status]||messages.INVALID;return;}
      open=true;status.textContent=message;
      if(application){
        applicationView(data);
        if(mine&&!message)status.textContent='이미 사전 신청했습니다. 현장 출석은 별도 QR로 해 주세요.';
        if (!data.guest_registration && !data.member_can_apply && !message) status.textContent=messages.GUEST_NOT_ALLOWED;
      }else {
        const next=data.survey?.revision||null;
        if(next&&(next!==revision||!collect)){
          const form=await surveyForm();
          if(requestVersion!==version||completed)return;
          collect=form.render(questionArea,data.survey.questions);
          receipt=null;
        }
        revision=next;
        legacy.hidden=!!next;
        find('feedbackRating').required=!next;
        questionArea.hidden=!next;
        if(!next){
          questionArea.replaceChildren();collect=null;
          ratingLabel.textContent=data.feedback_prompt?.rating_label||defaultRating;
          commentLabel.textContent=data.feedback_prompt?.comment_label?data.feedback_prompt.comment_label+' (선택)':defaultComment;
        }
        feedback.hidden=false;
      }
    }catch(_){
      if(requestVersion!==version||completed)return;
      open=false;hide();retry.hidden=false;
      status.textContent='QR을 확인하지 못했습니다. 다시 시도해 주세요.';
    }
  }
  async function submit(action,fields) {
    if(!open||working||completed)return;
    const session=identity;
    if(action==='guest'||action==='member'){
      submission ||= Array.from(crypto.getRandomValues(new Uint8Array(12)),v=>v.toString(16).padStart(2,'0')).join('');
      fields.key=submission;
    }
    working=true;++version;
    for(const input of controls())input.disabled=true;
    status.textContent='전송 중입니다.';
    let reload='';
    try{
      const data=await request(action,fields);
      if(session!==identity)return;
      if(application && ['CANCELLED','INACTIVE_CODE','CHANGED'].includes(data.status)){
        submission='';clearNumber();hide();
        reload=data.status==='CANCELLED'?'사전 신청을 취소했습니다.':data.status==='CHANGED'?'신청 내역이 변경됐습니다. 다시 확인해 주세요.':'이미 취소된 번호입니다. 새 신청은 처음 받은 번호로 취소해 주세요.';
        status.textContent=reload;return;
      }
      if(data.status==='UNKNOWN_CODE'){status.textContent='취소번호를 확인해 주세요.';code.focus();return;}
      if(application&&data.status==='RECEIVED'){
        status.textContent='사전 신청을 접수했습니다. 현장 출석은 별도 QR로 해 주세요.';
        submission='';
        if(action==='member'){
          applicationView({...lastContext,my_application:data.my_application});
        }else{
          hide();guest.reset();codeBox.hidden=cancel.hidden=false;
          code.value=find('cancelCode').textContent=fields.key.match(/.{4}/g).join('-');
        }
        return;
      }
      if(data.status==='RECEIVED'||data.status==='ALREADY_RECEIVED'){
        completed=true;open=false;hide();
        status.textContent=data.status==='ALREADY_RECEIVED'?'이 화면에서 앞서 보낸 피드백이 이미 접수됐습니다.'
          :'익명 피드백을 받았습니다.';

        if(!application)feedback.reset();
      }else{
        reload=messages[data.status]||'접수하지 못했습니다. 다시 확인해 주세요.';
        status.textContent=reload;
      }
    }catch(_){
      if(session!==identity)return;
      status.textContent='접수 결과를 확인하지 못했습니다. 입력을 유지했으니 다시 시도해 주세요.';
    }finally{
      working=false;
      if(!completed){for(const input of controls())input.disabled=false;if(session!==identity||reload)void load(session===identity?reload:'');}
    }
  }
  retry.onclick=()=>void load();
  memberSubmit.onclick=()=>{
    if(!mine)return void submit('member',{});
    if(window.confirm('이 교육의 사전 신청을 취소할까요?'))void submit('cancel_member',{application_id:mine});
  };
  find('copyCancelCode').onclick=async()=>{
    const value=find('cancelCode').textContent;
    try{await navigator.clipboard.writeText(value);if(value===code.value)find('copyCancelCode').textContent='복사 완료';}
    catch{status.textContent='취소번호를 길게 눌러 복사해 주세요.';}
  };
  find('cancelForm').onsubmit=e=>{
    e.preventDefault();
    const key=code.value.trim().replace(/[\s-]/g,'').toLowerCase();
    if(!/^[0-9a-f]{24}$/.test(key)){status.textContent='취소번호를 확인해 주세요.';code.focus();return;}
    if(window.confirm('이 교육의 사전 신청을 취소할까요?'))void submit('cancel_guest',{key});
  };
  guest.addEventListener('input',()=>{if(!working)submission='';});
  guest.onsubmit=event=>{
    event.preventDefault();
    if(guest.hidden)return;
    void submit('guest',{name:find('guestName').value,phone:find('guestPhone').value,age_confirmed:find('guestAge').checked,
      consent:find('guestConsent').checked,consent_version:'education-application-v1'});
  };
  feedback.onsubmit=event=>{
    event.preventDefault();
    if(feedback.hidden)return;
    if(revision){
      const blank=[...questionArea.querySelectorAll('textarea[required]')].find(field=>!field.value.trim());
      if(blank){blank.value='';blank.reportValidity();return;}
    }
    const answers=collect?.();
    if(revision&&!Object.keys(answers||{}).length){status.textContent='답변을 하나 이상 입력해 주세요.';return;}
    if(!receipt)receipt=crypto.randomUUID();
    void submit('submit',revision?{revision,answers,receipt}:{rating:Number(find('feedbackRating').value),comment:find('feedbackComment').value,receipt});
  };
  if(application){
    let active,loginWait=false;
    db.auth.onAuthStateChange((event,session)=>{
      const next=session?.user?.id||null;
      if(event==='INITIAL_SESSION'){active=next;return;}
      if(!['SIGNED_IN','SIGNED_OUT'].includes(event)||next===active)return;
      active=next;loginWait=false;identity++;version++;open=false;mine=null;submission='';
      hide();guest.reset();clearNumber();status.textContent='';
      if(!working)setTimeout(()=>void load(),0);
    });
    login.onclick=()=>{loginWait=true;};
    window.addEventListener('focus',()=>{if(loginWait){loginWait=false;void load();}});
    window.addEventListener('pageshow',e=>{if(e.persisted){hide();clearNumber();guest.reset();submission='';void load();}});
  }
  void load();
})();
