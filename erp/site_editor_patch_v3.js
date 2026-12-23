/* Per-field homepage draft deltas; saved and draft values never leave this page except via the save RPC. */
(function (root) {
  'use strict';
  const homeKeys = 'signup_entry_path home_template home_layout_mode home_title_font home_body_font home_external_fonts hero_content_visible hero_text_position hero_slides_enabled hero_autoplay hero_banner_link hero_title hero_highlight hero_subtitle hero_image_url hero_mobile_image_url hero_image_position hero_overlay_percent hero_text_align hero_cta_label hero_cta_url impact_kicker impact_title impact_description impact_image_url impact_image_position impact_cta_label impact_cta_url impact_display_mode impact_regions impact_visible contact_name contact_role contact_phone contact_email contact_address'.split(' ');
  const homeStyles = {hero_title:'heroTitle',hero_subtitle:'heroSubtitle',hero_cta_label:'heroButton',impact_title:'impactTitle',impact_description:'impactDescription',impact_kicker:'impactKicker',impact_cta_label:'impactButton',contact_phone:'contactPhone',contact_email:'contactEmail',contact_address:'contactAddress'};
  const slideStyles = {title:'heroTitle',subtitle:'heroSubtitle',button_label:'heroButton'};
  const labels = {
    signup_entry_path:'조합원 가입 화면',
    about_created:'조합 소개', home_created:'메인 배너·홈페이지 설정', title:'제목', subtitle:'설명', content:'본문', list_items:'목록', image_url:'사진', mobile_image_url:'모바일 사진',
    button_label:'버튼 문구', button_url:'버튼 주소', link_url:'사진 연결 주소', image_position:'사진 위치', text_align:'글자 정렬',
    text_position:'글자 높이', overlay:'사진 어둡게', slide_order:'슬라이드 순서·구성', presentation:'표시 설정',
    title_size:'제목 크기', title_align:'제목 정렬', body_size:'본문 크기', body_align:'본문 정렬', photo:'사진 배치', alt:'사진 대체 문구',
    hero_title:'배너 제목', hero_subtitle:'배너 설명', hero_highlight:'배너 강조 문구', hero_image_url:'PC 배너 사진',
    hero_mobile_image_url:'모바일 배너 사진', hero_cta_label:'배너 버튼 문구', hero_cta_url:'배너 버튼 주소',
    hero_image_position:'배너 사진 위치', hero_text_align:'배너 문구 정렬', hero_text_position:'배너 문구 높이',
    hero_content_visible:'배너 문구 표시', hero_overlay_percent:'배너 사진 어둡게', hero_slides_enabled:'배너 구성 방식',
    hero_autoplay:'배너 자동 전환', hero_banner_link:'배너 사진 연결 주소', impact_title:'참여 안내 제목',
    impact_kicker:'참여 안내 머리말', impact_description:'참여 안내 설명', impact_image_url:'참여 안내 사진',
    impact_cta_label:'참여 안내 버튼 문구', impact_cta_url:'참여 안내 버튼 주소', impact_visible:'참여 안내 표시',
    home_template:'홈페이지 구성', home_layout_mode:'영역 배치', home_title_font:'제목 글꼴', home_body_font:'본문 글꼴', home_external_fonts:'외부 글꼴',
    home_display_options:'사진·문구 배치', contact_name:'담당자', contact_role:'직책', contact_phone:'전화', contact_email:'이메일', contact_address:'주소',
    desktop_fit:'PC 사진 표시', desktop_position:'PC 자르기 위치', mobile_fit:'모바일 사진 표시', mobile_position:'모바일 자르기 위치',
    mobile_image_source:'PC·모바일 이미지', image_x:'사진 가로 위치', image_y:'사진 세로 위치',
    title_visible:'제목 표시', subtitle_visible:'설명 표시', button_visible:'버튼 표시', align:'정렬', size:'크기'
  };
  const clone = v => JSON.parse(JSON.stringify(v));
  const record = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const canonical = v => record(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : Array.isArray(v) ? v.map(canonical) : v;
  const equal = (a,b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
  const caption = (value,runs) => ({value:value ?? '',runs:runs ?? []});
  const at = (doc,path) => path.reduce((x,k) => x?.[k],doc) ?? null;
  const put = (doc,path,value) => {
    let node=doc;
    for (const k of path.slice(0,-1)) node=node[k] ||= {};
    if (value === null) delete node[path.at(-1)]; else node[path.at(-1)]=clone(value);
  };
  function about(raw) {
    return {title:caption(raw.title,raw.text_styles?.aboutTitle),subtitle:caption(raw.subtitle,raw.text_styles?.aboutSubtitle),
      list_items:caption(raw.list_items,raw.text_styles?.aboutList),content:raw.content??'',image_url:raw.image_url??'',
      presentation:clone(raw.presentation||{})};
  }
  function home(raw) {
    const order=raw.hero_edit_ids, rows=raw.hero_slides;
    if (!Array.isArray(order) || !Array.isArray(rows) || order.length!==rows.length || new Set(order).size!==order.length
      || !order.every(id=>/^(?:s-[a-f0-9]{32}-[1-4]|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.test(id))) {
      throw Error('슬라이드 설정을 확인하지 못했습니다. 작성 내용은 유지됩니다.');
    }
    const fields=Object.fromEntries(homeKeys.filter(k=>Object.hasOwn(raw,k)).map(k=>[k,raw[k]]));
    fields.hero_image_url=raw.hero_image_url??''; fields.impact_image_url=raw.impact_image_url??'';
    for (const [k,s] of Object.entries(homeStyles)) fields[k]=caption(raw[k],raw.text_styles?.[s]);
    const display={...(raw.home_display_options||{})};delete display.slides;fields.home_display_options=display;
    return {home:fields,slide_order:order.slice(),slides:Object.fromEntries(order.map((id,i)=>{
      const r={...rows[i]}, p={...(raw.home_display_options?.slides?.[i]||{})};
      for (const [k,s] of Object.entries(slideStyles))r[k]=caption(r[k],p.text_styles?.[s]);
      delete p.text_styles;r.presentation=p;return [id,r];
    }))};
  }
  function homeForm(payload,styles,ids) {
    const raw=Object.fromEntries(Object.entries(payload).map(([key,value])=>[key.slice(2),value]));
    return home({...raw,text_styles:styles,hero_edit_ids:ids});
  }
  function delta(kind, base, mine, serverBase) {
    const edits=[];
    const one=(path,a,b)=>{
      if(equal(a??null,b??null))return;
      const before=at(serverBase,path), after=b??null;
      if (!equal(before,after)) edits.push({path,before:clone(before),after:clone(after)});
    };
    const nested=(path,a,b,depth)=>{
      if(equal(a??null,b??null))return;
      if(depth>0 && (record(a)||record(b)) && (a==null||record(a)) && (b==null||record(b))) {
        for(const k of new Set([...Object.keys(a||{}),...Object.keys(b||{})])) nested([...path,k],a?.[k],b?.[k],depth-1);
      }else one(path,a,b);
    };
    if(kind==='about'){
      for(const key of ['title','subtitle','content','list_items','image_url'])one([key],base[key],mine[key]);
      nested(['presentation'],base.presentation,mine.presentation,1);
    }else{
      for(const k of Object.keys(mine.home)){
        if(k==='home_display_options')nested(['home',k],base.home[k],mine.home[k],3);
        else one(['home',k],base.home[k],mine.home[k]);
      }
      one(['slide_order'],base.slide_order,mine.slide_order);
      for(const id of new Set([...base.slide_order,...mine.slide_order])){
        const a=base.slides[id], b=mine.slides[id], path=['slides',id];
        if(!a||!b){one(path,a,b);continue;}
        for(const k of new Set([...Object.keys(a),...Object.keys(b)])){
          if(k==='presentation')nested([...path,k],a[k],b[k],2);
          else one([...path,k],a[k],b[k]);
        }
      }
    }
    return edits;
  }
  function rebase(baseline, submitted, saved, edits) {
    // Untouched local fields may still display an older value. Never give them
    // a fresh expected value unless that value was actually shown in the form.
    const form=clone(submitted), server=clone(baseline.server);
    for(const edit of edits)put(server,edit.path,at(saved,edit.path));
    return {form,server};
  }
  function reviewedEdits(edits, conflicts) {
    if (!conflicts.length || conflicts.some(c=>c.missing_slide || ['slide_order','about_created','home_created'].includes(c.path[0])
      || (c.path[0]==='slides'&&c.path.length===2))) return null;
    return edits.map(edit=>{
      const match=conflicts.find(x=>equal(x.path,edit.path));
      return match ? {...edit,before:match.latest??null} : edit;
    });
  }
  function canResumeDeck(conflicts) {
    return conflicts.some(c=>c.missing_slide||c.path[0]==='slide_order'||(c.path[0]==='slides'&&c.path.length===2));
  }
  function resumeDeck(submitted, latest, edits) {
    const saved=home(latest);
    const unpack=(id,model,from='',photos={})=>{
      const {presentation,...value}=clone(model);
      const styles={};
      for(const [field,key] of Object.entries(slideStyles)){
        if(value[field].runs.length)styles[key]=value[field].runs;
        value[field]=value[field].value;
      }
      const display=presentation||{};
      if(Object.keys(styles).length)display.text_styles=styles;
      return {id,from,value,presentation:display,photos};
    };
    const savedRows=saved.slide_order.map(id=>unpack(id,saved.slides[id],id));
    const rows=savedRows.slice();
    let recovered=0;
    // Latest order and deletions are authoritative. Only carry the draft's
    // field edits and new slides; absent-but-edited cards become new drafts.
    for(const id of submitted.slide_order){
      const pending=edits.filter(e=>e.path[0]==='slides'&&e.path[1]===id);
      if(!pending.length)continue;
      const pos=saved.slide_order.indexOf(id);
      const whole=pending.some(e=>e.path.length===2);
      if(pos>=0&&whole&&equal(saved.slides[id],submitted.slides[id]))continue;
      const reuse=pos>=0&&!whole;
      if(pos>=0&&whole)rows[pos]={...rows[pos],from:''};
      const slot=reuse?clone(saved.slides[id]):submitted.slides[id];
      if(reuse)for(const edit of pending)put(slot,edit.path.slice(2),edit.after);
      const keep=field=>!reuse||pending.some(e=>e.path[2]===field);
      const nextId=reuse||(pos<0&&whole)?id:root.crypto.randomUUID();
      const draft=unpack(nextId,slot,id,{desktop:keep('image_url'),mobile:keep('mobile_image_url')});
      if(reuse)rows[pos]=draft;
      else{rows.push(draft);if(!whole||pos>=0)recovered++;}
    }
    return {saved,savedRows,rows,recovered};
  }
  function slotLabel(path,latest,submission){
    const id=path[1], count=(latest?.hero_edit_ids||[]).indexOf(id), prior=(submission?.slide_order||[]).indexOf(id);
    const name=labels[path.at(-1)] || labels[path.at(-2)] || '설정';
    return path[0]==='slides' ? '슬라이드 '+((count>=0?count:prior)+1)+' · '+(path.length===2?'구성':name) : name;
  }
  function appendLatest(target, value, path, snapshot) {
    if(path[0]==='slide_order'){
      const rows=snapshot?.hero_slides||[];
      if(!rows.length){target.textContent='저장된 슬라이드 없음';return;}
      const list=document.createElement('ol');
      for(const r of rows){const li=document.createElement('li');li.textContent=r.title||'제목 없는 사진';list.append(li);}
      target.append(list);return;
    }
    let text=record(value)&&Object.hasOwn(value,'value')?value.value:value;
    if(path[0]==='about_created'){text=value?.title?.value||'';}
    if(path[0]==='home_created'){text=snapshot?.hero_title||'다른 창에서 처음 저장했습니다.';}
    if(path.at(-1)==='content')text=root.CoopAboutDesign?.unpack(text).content??text;
    if((path.at(-1)||'').endsWith('image_url')&&typeof text==='string'&&text){
      try{
        const url=new URL(text,location.origin);
        if(url.protocol==='https:'&&!url.username&&!url.password&&(/^https:\/\//i.test(text)||/^\/(?!\/)/.test(text))){
          const image=document.createElement('img');image.className='img-fluid rounded d-block';
          image.style.cssText='max-block-size:180px;max-inline-size:100%;object-fit:contain';image.alt='최신 저장 사진';
          image.src=url.href;target.append(image);return;
        }
      }catch(_){}
    }
    if(typeof text==='string'&&['content','list_items'].includes(path.at(-1))&&/<[a-z]/i.test(text)){
      const body=new DOMParser().parseFromString(text,'text/html').body;
      body.querySelectorAll('script,style,iframe,object,embed,template').forEach(n=>n.remove());
      body.querySelectorAll('p,li,br').forEach(n=>n.append('\n'));
      text=body.textContent;
    }
    if(record(text)&&Object.hasOwn(text,'title'))text=text.title?.value??text.title;
    target.textContent=typeof text==='boolean'?(text?'켜짐':'꺼짐'):text==null||text===''?'없음':typeof text==='object'?JSON.stringify(text):String(text);
    if(Array.isArray(value?.runs)&&value.runs.length&&typeof text==='string'&&text===value.value)root.CoopTextStyles?.paint(target,text,value.runs);
  }
  let activeReview=null;
  function review(data, draft, allowRetry, current, resume=false) {
    if(!current())return Promise.resolve(false);
    activeReview?.close();
    const dialog=document.createElement('dialog'),title=document.createElement('h2'),note=document.createElement('p');
    dialog.className='home-element-dialog site-editor-conflict';dialog.id='site-editor-conflict';
    dialog.setAttribute('aria-labelledby','site-editor-conflict-title');
    dialog.style.cssText='width:min(560px,calc(100% - 24px));max-height:calc(100dvh - 28px);overflow:auto';
    title.id='site-editor-conflict-title';title.textContent='최신 저장값 확인';
    note.textContent=resume?
      '최신 순서를 기준으로 사진·문구 초안을 계속 편집할 수 있습니다. 이동·삭제는 다시 선택해 주세요.':
      '다른 창에서 같은 항목을 변경했습니다. 입력한 초안과 선택한 사진은 그대로 남아 있습니다.';
    const list=document.createElement('dl');list.className='mb-3';
    for(const item of data.conflicts){
      if(resume&&item.path[0]==='slide_order')continue;
      const label=document.createElement('dt'), value=document.createElement('dd');
      label.textContent=slotLabel(item.path,data.latest,draft);value.className='border rounded p-2 mt-1 mb-3';
      value.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:260px;overflow:auto';
      if(item.missing_slide)value.textContent='최신 설정에 이 슬라이드가 없습니다.';
      else appendLatest(value,item.latest,item.path,data.latest);
      list.append(label,value);
    }
    const latestDeck=document.createElement('ol');
    latestDeck.className='list-group list-group-numbered mb-3';
    latestDeck.id='site-editor-latest-slides';
    if(resume){
      const heading=document.createElement('h3');heading.className='h6 fw-bold';heading.textContent='최신 배너 순서와 사진';
      dialog.append(title,note,heading);
      const rows=data.latest.hero_slides||[];
      for(const slide of rows){
        const card=document.createElement('li');card.className='list-group-item d-flex gap-2 align-items-start';
        const content=document.createElement('div');content.className='d-grid gap-1 flex-grow-1';content.style.minWidth='0';
        const name=document.createElement('strong');name.style.overflowWrap='anywhere';name.textContent=slide.title||'제목 없는 사진';
        content.append(name);card.append(content);latestDeck.append(card);
        const photos=document.createElement('div');photos.className='d-flex flex-wrap gap-2';
        for(const [key,label] of [['image_url','PC'],['mobile_image_url','모바일']]){
          if(!slide[key]||key==='mobile_image_url'&&slide[key]===slide.image_url)continue;
          const photo=document.createElement('div');photo.className='d-grid gap-1';
          const device=document.createElement('span');device.textContent=label;
          photo.append(device);appendLatest(photo,slide[key],['slides',key],data.latest);
          const img=photo.querySelector('img');
          if(img){img.loading='lazy';img.style.cssText='inline-size:112px;max-inline-size:100%;block-size:65px;object-fit:contain;background:#f2f5f8';}
          photos.append(photo);
        }
        if(photos.childElementCount)content.append(photos);
      }
      if(rows.length)dialog.append(latestDeck);
      else{const empty=document.createElement('p');empty.textContent='저장된 슬라이드 없음';dialog.append(empty);}
    }else dialog.append(title,note);
    const buttons=document.createElement('div');buttons.className='d-flex flex-wrap gap-2 justify-content-end';
    const close=document.createElement('button');close.type='button';close.className='btn btn-outline-secondary';close.textContent='초안 유지';
    close.style.minHeight='44px';buttons.append(close);dialog.append(list,buttons);
    return new Promise(resolve=>{
      const focus=document.activeElement;let done=false;
      const finish=accept=>{
        if(done)return;done=true;if(activeReview?.dialog===dialog)activeReview=null;
        dialog.close();dialog.remove();
        if(current()&&focus?.isConnected&&!focus.disabled)focus.focus({preventScroll:true});
        resolve(current()?accept:false);
      };
      activeReview={dialog,close:()=>finish(false),current};
      close.onclick=()=>finish(false);
      if(allowRetry){
        const apply=document.createElement('button');apply.type='button';apply.className='btn btn-primary';apply.textContent='내 변경만 저장';
        apply.style.minHeight='44px';apply.onclick=()=>finish(true);buttons.append(apply);
      }
      if(resume){
        const edit=document.createElement('button');edit.type='button';edit.className='btn btn-primary';edit.textContent='최신 순서로 이어서 편집';
        edit.style.minHeight='44px';edit.onclick=()=>finish('resume');buttons.append(edit);
      }
      dialog.addEventListener('cancel',event=>{event.preventDefault();finish(false);});
      dialog.addEventListener('close',()=>finish(false));
      (document.querySelector('.modal.show')||document.body).append(dialog);
      try{dialog.showModal();close.focus();}catch(_){finish(false);}
    });
  }
  function cancelReview(force=false){if(activeReview&&(force||!activeReview.current()))activeReview.close();}
  root.CoopSiteEditPatch=Object.freeze({about,home,homeForm,delta,rebase,reviewedEdits,canResumeDeck,resumeDeck,review,cancelReview,equal,version:'1.1.0'});
})(window);
