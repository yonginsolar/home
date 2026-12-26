(function(root){
  'use strict';
  const create=(tag,text,classe)=>{
    const n=document.createElement(tag);
    if(text)n.textContent=text;if(classe)n.className=classe;return n;
  };
  const makeButton=(label,fn)=>{
    const el=create('button',label,'btn btn-sm btn-outline-primary');el.type='button';el.onclick=fn;return el;
  };
  const descriptions={
    application:{label:'사전 신청',timing:'교육 시작 전까지 신청할 수 있습니다.',list:'신청 명단',action:'applications'},
    feedback:{label:'익명 피드백',timing:'교육 종료 후 제출할 수 있습니다.',list:'받은 피드백',action:'feedback'}
  };
  function mount({containers,lists,rpc,origin,getRecord,inAttendance,getStage=()=>'',stillCurrent,confirm,loadQr,canCancel=()=>false}) {
    let record=null, tickets=null, survey=null, legacyPrompt=null, fetching=null, epoch=0, applicationTimer=null;
    const panels = Object.entries(containers).map(([purpose,section])=>{
      const details=purpose==='application'?section.querySelector('details'):section;
      const ended=purpose==='application'?section.querySelector('[data-application-ended]'):null;
      const area=details.querySelector('[data-controls]'), status=create('p','','small mb-2');
      status.setAttribute('role','status');status.setAttribute('aria-live','polite');
      const code=create('div','','qr-code-box p-2'), preview=create('div','','mb-2'), actions=create('div','','d-flex flex-wrap gap-2 mb-2');
      code.style.width='10rem';code.style.height='10rem';preview.append(code);
      const list=create('div','','small');
      const panel={purpose,section,details,ended,status,preview,code,actions,list,offset:0,listOpen:false,busy:false,listTick:0};
      const listSection=lists[purpose];
      listSection.querySelector('[data-controls]').append(list);
      area.append(status);
      area.append(preview,actions);
      details.addEventListener('toggle',()=>{
        if(details.open&&!details.hidden&&!section.hidden)void initialize(panel);
      });
      listSection.addEventListener('toggle',()=>{
        if(listSection.open&&!listSection.hidden){panel.offset=0;void readList(panel);}
      });
      panel.listSection=listSection;
      return panel;
    });
    const qrVisible=p=>getStage()?getStage()===(p.purpose==='application'?'attendance':'feedback'):!inAttendance();
    const listVisible=p=>getStage()?getStage()===(p.purpose==='application'?'attendance':'feedback'):inAttendance();
    const applicationOpen=r=>Number.isFinite(Date.parse(r?.startsAt))&&Date.now()<Date.parse(r.startsAt);
    function watchApplicationCutoff(){
      clearTimeout(applicationTimer);
      const p=panels.find(item=>item.purpose==='application');
      const canShow=qrVisible(p)&&!!record;
      const open=canShow&&applicationOpen(record);
      p.section.hidden=!canShow;
      p.details.hidden=!open;
      p.ended.hidden=!canShow||open;
      if(!open){
        p.details.open=false;p.actions.replaceChildren();p.code.replaceChildren();p.preview.hidden=true;
        return;
      }
      applicationTimer=setTimeout(watchApplicationCutoff,Math.min(2147483000,Math.max(1,Date.parse(record.startsAt)-Date.now())));
    }
    document.addEventListener('visibilitychange',watchApplicationCutoff);
    const current=(r,v)=>!!r?.id&&r===record&&v===epoch&&stillCurrent(r);
    const ask=async(action,r,fields={})=>{
      const {data,error}=await rpc(action,r.id,fields);
      if(error||!data)throw Object.assign(new Error('교육 QR을 확인하지 못했습니다.'),{code:error?.code,messageCode:error?.message});
      return data;
    };
    function link(purpose,token){
      const destination=new URL('/education_response_v1.html',origin);
      destination.search=new URLSearchParams({purpose,qr:token});
      return destination.href;
    }
    function printer(p,token){
      const r=record,v=epoch;
      if(!current(r,v)||typeof root.QRCode!=='function'||p.purpose==='application'&&!applicationOpen(r))return;
      const printPane=document.getElementById('educationFlowPrintSheet');
      const sheetTitle=create('h1',record.title||'교육');
      const sheetTopic=create('h2',descriptions[p.purpose].label+' QR');
      const qr=create('div','','education-flow-print-code');
      const schedule=record.schedule||'';
      printPane.replaceChildren(sheetTitle,sheetTopic,create('p',schedule),create('p',record.location||''),qr,create('p',descriptions[p.purpose].timing));
      new root.QRCode(qr,{text:link(p.purpose,token),width:420,height:420});
      document.body.classList.add('print-education-flow');
      root.requestAnimationFrame(()=>{
        if(current(r,v)&&(p.purpose!=='application'||applicationOpen(r)))root.print();
        else {document.body.classList.remove('print-education-flow');printPane.replaceChildren();}
      });
    }
    root.addEventListener('afterprint',()=>{
      document.body.classList.remove('print-education-flow');
      document.getElementById('educationFlowPrintSheet')?.replaceChildren();
    });
    const dialog=document.getElementById('educationSurveyDialog');
    const dialogTitle=dialog.querySelector('h2'), dialogBody=dialog.querySelector('[data-survey-body]');
    const dialogStatus=dialog.querySelector('[data-survey-status]'), dialogFooter=dialog.querySelector('[data-survey-actions]');
    const eventModal=document.getElementById('eventModal');
    let dialogTrigger=null;
    let formLoading;
    function surveyForm(){
      if(root.CoopEducationSurveyForm)return Promise.resolve(root.CoopEducationSurveyForm);
      return formLoading??=new Promise((resolve,reject)=>{
        const script=create('script');
        script.src=dialog.dataset.surveySrc;script.integrity=dialog.dataset.surveyIntegrity;script.crossOrigin='anonymous';
        script.onload=()=>root.CoopEducationSurveyForm?resolve(root.CoopEducationSurveyForm):reject(new Error());
        script.onerror=()=>{script.remove();reject(new Error());};
        document.head.append(script);
      }).catch(error=>{formLoading=null;throw error;});
    }
    dialog.addEventListener('keydown',event=>{if(event.key==='Escape')event.stopPropagation();});
    dialog.addEventListener('cancel',event=>{if(dialog.dataset.saving==='true')event.preventDefault();});
    dialog.addEventListener('close',()=>{
      if(dialogTrigger?.isConnected)dialogTrigger.focus({preventScroll:true});
      dialogTrigger=null;
    });
    eventModal.addEventListener('hide.bs.modal',()=>{dialogTrigger=null;if(dialog.open)dialog.close();});
    async function showSurvey(p,trigger,mode){
      const r=record,v=epoch,base=survey?.revision||null;
      if(!current(r,v)||dialog.open)return;
      let form;
      try{form=await surveyForm();}
      catch(_){if(current(r,v))p.status.textContent='피드백 화면을 불러오지 못했습니다. 다시 시도해 주세요.';return;}
      if(!current(r,v)||dialog.open||!trigger.isConnected)return;
      const blank=(title='',type='scale5',required=true)=>({id:crypto.randomUUID(),title,type,required});
      const draft=mode==='preview'?(survey?.questions||[]):(survey?.questions.map(q=>({...q}))||[blank()]);
      const button=(label,fn,style='btn btn-sm btn-outline-primary')=>{
        const b=makeButton(label,fn);b.className=style;return b;
      };
      const close=button('닫기',()=>dialog.close(),'btn btn-sm btn-outline-secondary');
      const edit=()=>displayEditor();
      const editor=mode!=='preview';
      const valid=()=>{
        if(!draft.length){dialogStatus.textContent='질문을 하나 이상 추가해 주세요.';return false;}
        const missing=draft.findIndex(q=>!q.title.trim());
        if(missing!==-1){
          dialogStatus.textContent='질문을 입력해 주세요.';
          dialogBody.querySelectorAll('input[data-survey-title]')[missing]?.focus();
          return false;
        }
        return true;
      };
      function displayPreview(){
        dialogTitle.textContent='익명 피드백 미리보기';
        dialogStatus.textContent='';
        const caption=create('p',r.title,'fw-bold');
        const questions=create('div');
        if(draft.length)form.render(questions,draft);
        else form.previewLegacy(questions,legacyPrompt);
        dialogBody.replaceChildren(caption,questions);
        dialogFooter.replaceChildren(editor?button('편집으로 돌아가기',()=>{edit();dialogBody.querySelector('input')?.focus();}):close);
        dialogFooter.firstElementChild.focus();
      }
      function displayEditor(focusIndex=null){
        dialogTitle.textContent=base?'익명 피드백 수정':'익명 피드백 만들기';
        dialogStatus.textContent='';
        dialogBody.replaceChildren();
        draft.forEach((q,index)=>{
          const card=create('fieldset','','form-section mt-2');
          const legend=create('legend','질문 '+(index+1),'h6 fw-bold');
          const input=create('input','','form-control mb-2');
          input.type='text';input.maxLength=160;input.value=q.title;
          input.setAttribute('data-survey-title','');
          input.setAttribute('aria-label','질문 '+(index+1)+' 문구');
          input.oninput=()=>{q.title=input.value;};
          const type=create('select','','form-select mb-2');
          type.setAttribute('aria-label','질문 '+(index+1)+' 유형');
          for(const [value,label] of Object.entries(form.types)){
            const option=create('option',label);option.value=value;type.append(option);
          }
          type.value=q.type;type.onchange=()=>{q.type=type.value;};
          const tools=create('div','','d-flex flex-wrap align-items-center gap-2');
          const required=create('label',' 필수 응답','me-2');
          const check=create('input');check.type='checkbox';check.checked=q.required;
          check.onchange=()=>{q.required=check.checked;};required.prepend(check);
          const move=(by)=>{
            [draft[index],draft[index+by]]=[draft[index+by],draft[index]];
            displayEditor(index+by);
          };
          const up=button('위로',()=>move(-1)),down=button('아래로',()=>move(1));
          up.disabled=index===0;down.disabled=index===draft.length-1;
          tools.append(required,up,down,button('삭제',()=>{draft.splice(index,1);displayEditor(Math.min(index,draft.length-1));},'btn btn-sm btn-outline-danger'));
          card.append(legend,input,type,tools);dialogBody.append(card);
        });
        const add=button('질문 추가',()=>{draft.push(blank('', 'text',false));displayEditor(draft.length-1);});
        add.disabled=draft.length>=20;dialogBody.append(add);
        dialogFooter.replaceChildren(close,button('미리보기',()=>{if(valid())displayPreview();}),
          button('저장',()=>void save(),'btn btn-sm btn-primary'));
        if(focusIndex!==null)(dialogBody.querySelectorAll('input[data-survey-title]')[focusIndex]||add).focus();
      }
      async function save(){
        if(dialog.dataset.saving==='true'||!current(r,v)||!valid())return;
        dialog.dataset.saving='true';
        const fields=[...dialog.querySelectorAll('button,input,select')].filter(el=>!el.disabled);
        for(const field of fields)field.disabled=true;
        dialogStatus.textContent='저장 중입니다.';
        try{
          const result=await ask('save_survey',r,{expected_revision:base,questions:draft.map(q=>({...q,title:q.title.trim()}))});
          if(!current(r,v)||!dialog.open)return;
          if(!result.survey||!result.token)throw new Error();
          survey=result.survey;tickets.feedback_survey=result.token;
          p.status.textContent='익명 피드백을 저장했습니다.';
          paint(p);dialogTrigger=p.actions.querySelector('button');dialog.close();
        }catch(error){
          if(current(r,v)&&dialog.open)dialogStatus.textContent=error.code==='40001'
            ?'다른 화면에서 설문이 바뀌었습니다. 입력을 확인한 뒤 교육 수정 창을 다시 열어 주세요.'
            :'저장 결과를 확인하지 못했습니다. 입력은 그대로 두었으니 다시 시도해 주세요.';
        }finally{
          delete dialog.dataset.saving;
          for(const field of fields)field.disabled=false;
        }
      }
      dialogTrigger=trigger;
      dialog.showModal();
      if(mode==='preview')displayPreview();
      else displayEditor(0);
    }
    function paint(p){
      p.paintStamp={};
      p.actions.replaceChildren();p.code.replaceChildren();
      if(p.purpose==='application'&&!applicationOpen(record)){watchApplicationCutoff();return;}
      const isFeedback=p.purpose==='feedback', hasSurvey=isFeedback&&!!survey;
      const legacy=isFeedback&&!!tickets?.feedback;
      const token=hasSurvey?tickets.feedback_survey:tickets?.[p.purpose], d=descriptions[p.purpose];
      if(isFeedback){
        const edit=makeButton(hasSurvey?'익명 피드백 수정':'익명 피드백 만들기',event=>showSurvey(p,event.currentTarget,'editor'));
        p.actions.append(edit);
      }
      p.preview.hidden=!token;
      if(token){
        const url=link(p.purpose,token);
        const r=record,v=epoch, stamp=p.paintStamp;
        const valid=()=>p.paintStamp===stamp && current(r,v) && (isFeedback||applicationOpen(r));
        const draw=async()=>{
          const ok=typeof root.QRCode==='function'||await loadQr?.();
          if(!valid())return false;
          if(!ok){p.code.textContent='QR 이미지를 만들지 못했습니다.';return false;}
          if(p.code.querySelector('canvas, img, table'))return true;
          p.code.replaceChildren();
          new root.QRCode(p.code,{text:url,width:128,height:128});
          return true;
        };
        const printButton=makeButton('QR 인쇄',async()=>{
          if(!valid())return;
          if(typeof root.QRCode!=='function'){
            printButton.disabled=true;
            if(!await draw()){printButton.disabled=p.busy;return;}
            printButton.disabled=p.busy;
          }
          if(valid())printer(p,token);
        });
        const open=create('a','신청 화면 열기','btn btn-sm btn-outline-primary');
        open.textContent=isFeedback?'미리보기':d.label+' 화면 열기';open.href=url;open.target='_blank';open.rel='noopener noreferrer';
        p.actions.append(isFeedback?makeButton('미리보기',event=>void showSurvey(p,event.currentTarget,'preview')):open,
          makeButton('링크 복사',async()=>{
            if(p.purpose==='application'&&!applicationOpen(record)){watchApplicationCutoff();return;}
            try{await navigator.clipboard.writeText(url);p.status.textContent='링크를 복사했습니다.';}
            catch(_){p.status.textContent='링크를 복사하지 못했습니다. 화면 열기에서 주소를 복사할 수 있습니다.';}
          }),
          printButton,
          makeButton(d.label+' QR 중지',()=>void change(p,hasSurvey?'close_survey':'close')));
        void draw();
      }else if(!isFeedback)p.actions.append(makeButton(d.label+' QR 만들기',()=>void change(p,'issue')));
      if(hasSurvey&&legacy)p.actions.append(makeButton('기존 피드백 QR 중지',()=>void change(p,'close')));
      for(const button of p.actions.querySelectorAll('button'))button.disabled=p.busy;
    }
    async function initialize(p){
      const r=record,v=epoch;
      if(!current(r,v)||p.purpose==='application'&&!applicationOpen(r))return;
      if(!tickets){
        p.status.textContent='QR 설정을 확인하는 중입니다.';
        if(!fetching)fetching=ask('codes',r);
        const call=fetching;
        try{
          const data=await call;
          if(!current(r,v))return;tickets=data.codes||{};
          survey=data.survey||null;
          legacyPrompt=data.feedback_prompt||null;
        }catch(_){
          if(current(r,v)&&(p.purpose!=='application'||applicationOpen(r))){
            p.status.textContent='QR 설정을 확인하지 못했습니다.';
            p.actions.replaceChildren(makeButton('다시 확인',()=>void initialize(p)));
          }
          return;
        }finally{if(fetching===call)fetching=null;}
      }
      p.status.textContent=descriptions[p.purpose].timing;paint(p);
    }
    async function change(p,action){
      const r=record,v=epoch;
      if(p.busy||!current(r,v))return;
      if(p.purpose==='application'&&!applicationOpen(r)){watchApplicationCutoff();return;}
      const fields={purpose:p.purpose};
      if(action==='close_survey')fields.expected_revision=survey?.revision||null;
      p.busy=true;
      for(const button of p.actions.querySelectorAll('button'))button.disabled=true;
      try{
        if(action!=='issue'&&!(await confirm('이 QR을 중지할까요? 이미 받은 신청이나 피드백은 그대로 남습니다.')))return;
        if(!current(r,v))return;
        if(p.purpose==='application'&&!applicationOpen(r)){watchApplicationCutoff();return;}
        const data=await ask(action,r,fields);
        if(!current(r,v))return;
        if(action==='issue'&&data.token)tickets[p.purpose]=data.token;
        else if(action==='close'&&data.closed)delete tickets[p.purpose];
        else if(action==='close_survey'&&data.closed){delete tickets.feedback_survey;survey=null;}
        else throw new Error();
        p.status.textContent=action==='issue'?'QR을 만들었습니다.':'QR을 중지했습니다.';
      }catch(error){
        if(current(r,v))p.status.textContent=error.code==='40001'
          ?'다른 화면에서 설문이 바뀌었습니다. 최신 설문을 확인하려면 이 창을 닫았다 다시 열어 주세요.'
          :error.messageCode==='EDUCATION_APPLICATION_CLOSED'
            ?'교육이 시작되어 사전 신청을 마감했습니다.'
            :'QR 상태를 확인하지 못했습니다. 다시 시도해 주세요.';
      }finally{
        if(current(r,v)){p.busy=false;paint(p);}
      }
    }
    async function readList(p){
      const r=record,v=epoch,seq=++p.listTick;
      if(!current(r,v))return;
      p.list.textContent='목록을 불러오는 중입니다.';
      try{
        const page=async offset=>{
          const data=await ask(descriptions[p.purpose].action,r,{offset});
          if(!Array.isArray(data.rows)||!Number.isSafeInteger(data.total)||data.total<0)throw new Error();
          return data;
        };
        let offset=p.offset,data=await page(offset);
        if(!current(r,v)||seq!==p.listTick)return;
        // A cancellation can remove the last page. Keep this in the same read, without replaying the write.
        if(offset>0&&!data.rows.length&&data.total<=offset){
          offset=data.total?Math.floor((data.total-1)/50)*50:0;
          if(data.total)data=await page(offset);
          if(!current(r,v)||seq!==p.listTick)return;
        }
        if(data.rows.length!==Math.min(51,data.total-offset))throw new Error();
        p.offset=offset;
        const renderer=p.purpose==='feedback'&&data.rows.some(value=>Array.isArray(value.questions))?await surveyForm():null;
        if(!current(r,v)||seq!==p.listTick)return;
        const caption=create('p',`${descriptions[p.purpose].list} · ${data.total}건`,'fw-bold mb-2');
        const list=create('ul','','ps-3');
        for(const value of data.rows.slice(0,50)){
          if(p.purpose==='feedback'&&Array.isArray(value.questions)){
            const row=create('li','','mb-3');
            const details=create('dl','','mb-0');
            for(const q of value.questions){
              details.append(create('dt',q.title,'text-break'),create('dd',
                renderer.answerText(q,value.answers?.[q.id]),'education-survey-answers mb-1'));
            }
            row.append(details);list.append(row);continue;
          }
          const row=p.purpose==='application'
            ?[value.name,value.is_guest?'비조합원':'조합원',value.phone_display].filter(Boolean).join(' · ')
            :`${value.rating}점${value.comment?' · '+value.comment:''}`;
          const li=create('li',row,'text-break mb-1');
          if(p.purpose==='application'&&value.id&&canCancel()){
            const cancel=makeButton('신청 취소',async()=>{
              if(p.removing||!current(r,v)||seq!==p.listTick||!canCancel())return;
              p.removing=true;cancel.disabled=true;
              try{
                if(!await confirm(row+' 님의 사전 신청을 취소할까요? 출석 기록은 유지됩니다.'))return;
                if(!current(r,v)||seq!==p.listTick||!canCancel())return;
                const result=await ask('cancel_application',r,{id:value.id});
                if(!current(r,v)||seq!==p.listTick)return;
                await readList(p);
                if(current(r,v)&&seq+1===p.listTick&&result.removed===false)
                  p.list.prepend(create('p','이미 처리된 신청입니다.','mb-2'));
              }catch(_){
                if(current(r,v)&&seq===p.listTick){
                  caption.textContent='취소 결과를 확인하지 못했습니다.';
                  p.list.replaceChildren(caption,makeButton('다시 확인',()=>void readList(p)));
                }
              }finally{p.removing=false;cancel.disabled=false;}
            });
            cancel.className='btn btn-sm btn-outline-danger flex-shrink-0';
            cancel.setAttribute('aria-label',row+' 신청 취소');
            li.className='d-flex justify-content-between align-items-center gap-2 mb-2';
            li.replaceChildren(create('span',row,'text-break'),cancel);
          }
          list.append(li);
        }
        p.list.replaceChildren(caption,list);
        if(p.offset>0)p.list.append(makeButton('이전 50건',()=>{p.offset=Math.max(0,p.offset-50);void readList(p);}));
        if(data.rows.length>50)p.list.append(makeButton('다음 50건',()=>{p.offset+=50;void readList(p);}));
      }catch(_){
        if(current(r,v)&&seq===p.listTick)p.list.replaceChildren(create('p','목록을 확인하지 못했습니다.'),makeButton('다시 확인',()=>void readList(p)));
      }
    }
    function reset(){
      const next=getRecord();
      record=next;epoch++;fetching=null;tickets=null;survey=null;legacyPrompt=null;
      if(dialog.open){dialogTrigger=null;dialog.close();}
      for(const p of panels){
        p.section.hidden=!next||!qrVisible(p);p.details.open=false;
        p.listSection.hidden=!next||!listVisible(p);p.listSection.open=false;
        p.list.replaceChildren();p.code.replaceChildren();p.actions.replaceChildren();
        p.preview.hidden=true;p.status.textContent='';p.offset=0;p.busy=false;p.listTick++;
      }
      watchApplicationCutoff();
    }
    reset();
    function activate(){
      if(getStage()!=='feedback'||!current(record,epoch))return;
      const panel=panels.find(item=>item.purpose==='feedback');
      if(!panel.section.hidden)panel.details.open=true;
      if(!panel.listSection.hidden)panel.listSection.open=true;
    }
    return Object.freeze({reset,activate});
  }
  // Attach completion controls to saved attendance rows, not the advance application list.
  function renderCompletion({form,list,bar,canEdit,isCurrent,hasEdits,rpc,confirm,refresh}){
    bar.replaceChildren();bar.hidden=true;
    if(!canEdit||!form.completions||!form.eventId||!Number.isFinite(Date.parse(form.flowInfo?.startsAt)))return;
    const sources=[], selected=()=>sources.filter(s=>s.check.checked);
    const day=x=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date(x));
    const first=day(form.flowInfo.startsAt),today=day(Date.now());
    const initial=day(form.flowInfo.endsAt||form.flowInfo.startsAt);
    let busy=false,previousMode='',previousDay='';
    function attach(el,kind,row){
      if(!row?.id||first>today)return;
      const key=kind+':'+row.id, saved=form.completions[key]||{};
      const holder=el.querySelector('.attendee-name'), label=create('label','','d-inline-flex align-items-center gap-1 me-2 py-1');
      const name=row.actual_attendee_name||row.name||row.display_name;
      if(saved.day){
        holder.prepend(create('span','수료 '+saved.day,'badge text-bg-primary me-1'));
        const actual=el.querySelector('[data-actual-attendee]');
        if(actual){
          actual.readOnly=true;
          holder.append(create('div','참석자 변경은 수료 취소 후 가능합니다.','attendee-meta'));
        }
      }
      if(kind==='member'&&(row.attendance_status!=='ATTENDED'||!row.member_id||row.member_type==='단체'&&!row.actual_attendee_name&&!saved.day))return;
      if(kind!=='member'&&(row.record_status==='ANONYMIZED'||Date.parse(row.name_expires_at)<=Date.now()))return;
      const check=create('input','','form-check-input m-0');check.type='checkbox';
      check.setAttribute('aria-label',name+' 수료 선택');
      label.append(check);holder.prepend(label);
      check.addEventListener('change',sync);
      sources.push({check,key,kind,row,saved,el});
    }
    list.querySelectorAll('[data-attendee-index]').forEach(el=>attach(el,'member',form.attendees[Number(el.dataset.attendeeIndex)]));
    list.querySelectorAll('[data-guest-checkin-id]').forEach((el,i)=>attach(el,'guest',form.guestAttendees[i]));
    list.querySelectorAll('[data-manual-attendee-id]').forEach((el,i)=>attach(el,'manual',form.manualAttendees[i]));
    if(!sources.length||first>today)return;
    bar.hidden=false;
    const actions=create('div','','d-flex gap-2 align-items-center flex-wrap');
    const all=create('input','','form-check-input m-0');all.type='checkbox';
    const allLabel=create('label','','d-flex gap-2 align-items-center py-2');
    allLabel.append(all,'미수료 전체');
    const dateLabel=create('label','','d-flex flex-wrap align-items-center gap-2');
    const date=create('input','','form-control form-control-sm w-auto');date.type='date';date.min=first;date.max=today;
    dateLabel.append('수료일',date);
    const submit=makeButton('수료 처리',()=>void save(false)),cancel=makeButton('수료 취소',()=>void save(true));
    submit.className='btn btn-sm btn-success';cancel.className='btn btn-sm btn-outline-danger';
    const status=create('div','','small mt-1');status.setAttribute('role','status');
    actions.append(allLabel,dateLabel,submit,cancel);bar.append(actions,status);
    const filter=document.getElementById('educationMobileAttendeeFilter');
    const visible=s=>!filter?.value.trim()||!filter.offsetWidth||!s.el.hasAttribute('data-mobile-filtered');
    const available=()=>sources.filter(s=>!s.saved.day&&visible(s));
    const filtered=()=>{
      if(busy)return;
      for(const s of sources)if(!visible(s))s.check.checked=false;
      sync();
    };
    // The existing mobile filter marks the rows synchronously, including after re-render.
    if(filter)filter.oninput=()=>queueMicrotask(filtered);
    if(filter?.value.trim())queueMicrotask(()=>{
      if(bar.contains(actions)){
        const message=status.textContent;
        filtered();status.textContent=message;
      }
    });
    all.onchange=()=>{for(const s of available())s.check.checked=all.checked;sync();};
    function sync(){
      const rows=selected(),editing=!!rows[0]?.saved.day,undone=available();
      allLabel.classList.toggle('d-none',!undone.length);
      allLabel.lastChild.textContent=filter?.value.trim()&&filter.offsetWidth?'검색된 미수료 전체':'미수료 전체';
      const mode=editing?'correct':'new';
      const currentDay=editing?rows[0].saved.day:(initial<=today?initial:today);
      if(mode!==previousMode||editing&&currentDay!==previousDay)date.value=currentDay;
      previousMode=mode;previousDay=currentDay;
      all.disabled=busy||editing;all.checked=undone.length>0&&rows.length===undone.length&&!editing;
      all.indeterminate=!editing&&rows.length>0&&!all.checked;
      for(const s of sources)s.check.disabled=busy||!!rows.length&&!!s.saved.day!==editing;
      submit.disabled=busy||!rows.length;date.disabled=busy;
      submit.textContent=(rows.length?rows.length+'명 ':'')+(editing?'수료일 정정':'수료 처리');
      cancel.hidden=!editing;cancel.disabled=busy;
      status.textContent='';
    }
    sync();
    async function save(remove){
      const rows=selected().filter(visible);
      if(busy||!rows.length||!isCurrent()||!bar.contains(actions))return;
      if(hasEdits()){status.textContent='출석 변경을 먼저 저장해 주세요.';return;}
      if(!remove&&(!date.value||!date.reportValidity())){status.textContent='교육 시작일부터 오늘까지의 수료일을 입력해 주세요.';return;}
      const action=remove?'cancel_completion':rows[0].saved.day?'correct_completion':'complete';
      const fields={day:remove?null:date.value,items:rows.map(s=>({id:s.row.id,kind:s.kind,revision:s.saved.revision||null,actual:s.row.actual_attendee_name||null}))};
      const chosenDay=date.value;busy=true;sync();date.value=chosenDay;
      try{
        if(remove&&!await confirm(rows.length+'명의 수료를 취소할까요? 출석 기록은 유지됩니다.'))return;
        if(!isCurrent()||!bar.contains(actions)||hasEdits())return;
        status.textContent='저장 중…';
        const {data,error}=await rpc(action,form.eventId,fields);
        if(!isCurrent()||!bar.contains(actions))return;
        if(error||!data?.updated||rows.some(s=>!data.updated[s.key]?.revision))throw error||new Error();
        Object.assign(form.completions,data.updated);
        const y=list.scrollTop;refresh();list.scrollTop=y;
        const note=bar.querySelector('[role=status]');
        if(note)note.textContent=rows.length+'명 '+({complete:'수료 처리',correct_completion:'수료일 정정',cancel_completion:'수료 취소'})[action]+' 완료';
      }catch(error){
        if(!isCurrent()||!bar.contains(actions))return;
        busy=false;sync();
        if(error?.message==='EDUCATION_COMPLETION_DATE'){status.textContent='교육 시작일부터 오늘까지의 수료일을 입력해 주세요.';return;}
        for(const s of sources)s.check.disabled=true;
        date.disabled=all.disabled=submit.disabled=cancel.disabled=true;
        const reload=makeButton('출석부 다시 확인',async()=>{
          if(!isCurrent()||reload.disabled)return;
          reload.disabled=true;
          try{await refresh(true);}catch{if(isCurrent()){status.firstChild.textContent='출석부를 불러오지 못했습니다. ';reload.disabled=false;}}
        });
        status.replaceChildren(error?.code==='40001'?'다른 담당자가 변경한 내역을 확인해 주세요. ':'처리 결과를 확인하지 못했습니다. ',reload);
        return;
      }finally{
        if(busy&&bar.contains(actions)){busy=false;sync();}
      }
    }
  }
  root.EducationFlowControls=Object.freeze({mount,renderCompletion});
})(window);
