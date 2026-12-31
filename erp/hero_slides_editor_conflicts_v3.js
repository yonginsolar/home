/* Optional banner settings. Existing home draft, Auth, checked-upload and save RPC only. */
(function(root){
 'use strict';
 let mounted=false,loaded=false,saving=false,items=[],panel,list,source,mode,play,link,lastBlocked=null,singleDisplay,singleImages,recoveryNote,recoveryText='',fileSequence=0;
 const cards=new Map(),targets=[['','연결 안 함'],['/signup.html','조합원 가입'],['#about','조합 소개'],['#activities','조합 소식'],['#contact','문의하기'],['#status','발전량 현황'],['__custom__','직접 입력']];
 const photoSelections=new WeakMap(),fileIds=new WeakMap();
 function validatePhotoFile(file){file=window.CoopPhotoInput.file(file);if(file&&(!/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type||'')||file.size>10*1024*1024))throw Error('PNG·JPG·WebP·GIF·AVIF 사진을 10MB 이하로 선택해 주세요.');return file;}
 function acceptPhotoFile(input){const file=input?.files?.[0];if(!file)return null;try{validatePhotoFile(file);photoSelections.set(input,{file,list:input.files});return file;}catch(e){const prior=photoSelections.get(input);let restored=false;if(prior){try{const transfer=new DataTransfer();transfer.items.add(prior.file);input.files=transfer.files;restored=input.files?.[0]===prior.file;}catch(_){}if(!restored)try{input.files=prior.list;restored=input.files?.[0]===prior.file;}catch(_){}}if(!restored)input.value='';error(e.message);return null;}}
 function resetPhotoSelection(input){if(input)photoSelections.delete(input);}
 function validatePending(){for(const item of items){validatePhotoFile(item.file);validatePhotoFile(item.mobileFile);}for(const kind of ['hero','hero-mobile'])validatePhotoFile(document.getElementById(`site-home-${kind}-image-file`)?.files?.[0]);}
 const defaults=()=>({image_url:'',mobile_image_url:'',title:'',subtitle:'',button_label:'',button_url:'',link_url:'',image_position:'center',text_align:'center',text_position:'center',overlay:35});
 const key=()=>root.crypto?.randomUUID?.()||Math.random().toString(36).slice(2);
 function allowed(){return loaded&&!saving&&typeof canAccessAdminMemberTab==='function'&&canAccessAdminMemberTab('site')&&getSiteEditorDraft('home').refresh().loaded&&!getSiteEditorDraft('home').refresh().busy;}
 function fileMark(file){if(!file)return null;if(!fileIds.has(file))fileIds.set(file,++fileSequence);return [file.name,file.size,file.lastModified,file.type,fileIds.get(file)];}
 function deck(rows){return {slides:rows.map(x=>({...defaults(),...x.value})),presentations:rows.map(x=>x.presentation||{}),files:rows.map(x=>fileMark(x.file)),mobile_files:rows.map(x=>fileMark(x.mobileFile)),order:rows.map(x=>x.editId)};}
 function raw(){return {enabled:mode?.value==='slides',autoplay:play?.checked!==false,banner_link:link?.read()||'',...deck(items)};}
 function ownsControl(el){return !!el.closest('[data-slide-card]')||[...cards.keys()].some(id=>el.id.startsWith(id+'-'));}
 function syncImages(){singleImages?.sync();for(const r of cards.values())r.images.sync();}
 function changed(){syncImages();source.value=JSON.stringify(raw());source.dispatchEvent(new Event('input',{bubbles:true}));queueHomePreviewUpdate();panel.dispatchEvent(new Event('coop-banner-change'));}
 function error(message){root.myAlert(message,'warning');}
 function label(container,text,id){const n=document.createElement('label');n.className='form-label mt-2';n.htmlFor=id;n.textContent=text;container.append(n);return n;}
 function input(container,text,id,type='text',max=240){label(container,text,id);const n=document.createElement(type==='textarea'?'textarea':'input');if(type!=='textarea')n.type=type;n.id=id;n.className='form-control';n.maxLength=max;if(type==='textarea')n.rows=2;container.append(n);return n;}
 function select(container,text,id,values){label(container,text,id);const n=document.createElement('select');n.id=id;n.className='form-select';for(const [value,text] of values){const o=document.createElement('option');o.value=value;o.textContent=text;n.append(o);}container.append(n);return n;}
 function mobileDisplay(container,id,read,change,device='mobile'){
  const group=document.createElement('div');group.id=id;group.className='border-top mt-3 pt-2';container.append(group);
  const fit=select(group,(device==='mobile'?'모바일':'PC')+' 사진 표시',id+'-fit',[['contain','전체 보기 (줄이기)'],['cover','화면 채우기 (자르기)']]);
  const position=select(group,'자르기 기준 위치',id+'-position',[['center','가운데'],['top','위'],['bottom','아래'],['left','왼쪽'],['right','오른쪽']]),positionLabel=group.querySelector(`label[for="${position.id}"]`),positionBox=document.createElement('div');positionBox.append(positionLabel,position);group.append(positionBox);
  const sync=(p=read()||{})=>{fit.value=p[device+'_fit']==='cover'?'cover':'contain';position.value=['center','top','bottom','left','right'].includes(p[device+'_position'])?p[device+'_position']:'center';positionBox.hidden=fit.value!=='cover';};
  fit.onchange=()=>{if(allowed()&&['contain','cover'].includes(fit.value))change(device+'Fit',fit.value);sync();};position.onchange=()=>{if(allowed()&&fit.value==='cover'&&['center','top','bottom','left','right'].includes(position.value))change(device+'Position',position.value);sync();};sync();return {group,fit,position,sync};
 }
 function changeMobileDisplay(item,property,value){if(!allowed()||!items.includes(item))return false;const p={...(item.presentation||{})},key=property.replace(/(Fit|Position)$/,s=>'_'+s.toLowerCase()),fallback=property.endsWith('Fit')?'contain':'center';if(value===fallback)delete p[key];else p[key]=value;item.presentation=p;changed();return true;}
 function deviceImages(container,id,read,hasMobile,change,files){
  const choice=select(container,'PC·모바일 이미지',id,[['desktop','같은 이미지 사용'],['separate','기기별 다른 이미지']]);
  const sync=()=>{const saved=read()?.mobile_image_source;choice.value=['desktop','separate'].includes(saved)?saved:hasMobile()?'separate':'desktop';if(files)files.hidden=choice.value!=='separate';};
  const apply=()=>{const selected=choice.value;if(allowed()&&['desktop','separate'].includes(selected))change(selected,hasMobile()?'separate':'desktop');sync();};choice.oninput=apply;choice.onchange=apply;sync();return {sync,choice};
 }
 function linkField(container,text,id,onChange,buttonPreset=false){
  const choice=select(container,text,id,targets),custom=input(container,'이동할 주소',id+'-custom','url',500);custom.placeholder='https:// 또는 /로 시작하는 주소';
  const read=()=>choice.value==='__custom__'?custom.value.trim():choice.value;
  const show=()=>custom.hidden=choice.value!=='__custom__';
  choice.addEventListener('change',()=>{show();onChange?.(read());});custom.addEventListener('input',()=>onChange?.(read()));
  return {read,set(value){const v=String(value||'');const shortcut=root.CoopHcrecCapitalShortcut;
   if(buttonPreset)shortcut?.setPreset(choice,shortcut.isEditor(typeof g_adminMemberRuntime==='undefined'?null:g_adminMemberRuntime?.coop_id)&&canAccessAdminMemberTab('site'));
   choice.value=Array.from(choice.options).some(x=>x.value===v)&&v!=='__custom__'?v:'__custom__';custom.value=choice.value==='__custom__'?v:'';show();}};
 }
 function lock(){const blocked=!loaded||saving||typeof canAccessAdminMemberTab!=='function'||!canAccessAdminMemberTab('site');panel?.querySelectorAll('input,textarea,select,button').forEach(n=>{if(n.closest('.hero-visual-ui'))return;const item=items.find(x=>x.id===n.closest('[data-slide-card]')?.dataset.slideCard),i=items.indexOf(item);n.disabled=blocked||(n.dataset.slideAction==='up'&&i===0)||(n.dataset.slideAction==='down'&&i===items.length-1);});if(singleDisplay)singleDisplay.group.hidden=mode.value!=='single';if(play)play.closest('label').hidden=mode.value!=='slides';singleImages?.sync();if(list)list.hidden=mode.value!=='slides';const add=panel?.querySelector('[data-slide-add]');if(add)add.hidden=mode.value!=='slides';if(lastBlocked!==blocked){lastBlocked=blocked;panel?.dispatchEvent(new Event('coop-banner-change'));}root.CoopHeroVisual?.refresh();}
 function row(item){
  if(cards.has(item.id))return cards.get(item.id);
  const card=document.createElement('article');card.dataset.slideCard=item.id;card.className='border rounded-3 p-3 mt-3';const heading=document.createElement('h6');heading.className='fw-bold';card.append(heading);
  const sourceGroup=document.createElement('div');sourceGroup.id=item.id+'-device-images';card.append(sourceGroup);
  const photo=input(card,'PC용 사진 · 1920 × 720px',item.id+'-image','file');photo.accept='image/png,image/jpeg,image/webp,image/gif,image/avif';photo.removeAttribute('maxlength');
  const preview=document.createElement('img');preview.alt='배너 사진 미리보기';preview.style.cssText='display:block;max-width:100%;height:150px;object-fit:contain;margin-top:8px';preview.hidden=true;card.append(preview);
  const name=document.createElement('div');name.className='form-text';card.append(name);
  photo.addEventListener('change',()=>{if(!allowed())return;const file=acceptPhotoFile(photo);if(!file)return;if(item.objectUrl)URL.revokeObjectURL(item.objectUrl);item.file=file;item.objectUrl=URL.createObjectURL(file);preview.src=item.objectUrl;preview.hidden=false;name.textContent=file.name;changed();});
  const mobileFiles=document.createElement('div');mobileFiles.id=item.id+'-mobile-files';card.append(mobileFiles);
  const mobilePhoto=input(mobileFiles,'모바일용 사진 (선택) · 1080 × 810px',item.id+'-mobile-image','file');mobilePhoto.accept=photo.accept;mobilePhoto.removeAttribute('maxlength');
  const mobilePreview=document.createElement('img');mobilePreview.id=item.id+'-mobile-preview';mobilePreview.alt='모바일용 배너 사진 미리보기';mobilePreview.style.cssText='display:block;max-width:100%;height:150px;object-fit:contain;margin-top:8px';mobilePreview.hidden=true;mobileFiles.append(mobilePreview);
  const mobileName=document.createElement('div');mobileName.className='form-text';mobileFiles.append(mobileName);preview.id=item.id+'-pc-preview';
  mobilePhoto.addEventListener('change',()=>{if(!allowed())return;const file=acceptPhotoFile(mobilePhoto);if(!file)return;if(item.mobileObjectUrl)URL.revokeObjectURL(item.mobileObjectUrl);item.mobileFile=file;item.mobileObjectUrl=URL.createObjectURL(file);mobilePreview.src=item.mobileObjectUrl;mobilePreview.hidden=false;mobileName.textContent=file.name;changed();});
  const mobileClear=document.createElement('button');mobileClear.id=item.id+'-mobile-clear';mobileClear.type='button';mobileClear.className='btn btn-sm btn-outline-secondary mt-2';mobileClear.textContent='모바일용을 빼고 PC용 사용';mobileClear.onclick=()=>{if(!allowed()||!items.includes(item))return;if(item.mobileObjectUrl)URL.revokeObjectURL(item.mobileObjectUrl);item.mobileObjectUrl='';item.mobileFile=null;item.value.mobile_image_url='';mobilePhoto.value='';resetPhotoSelection(mobilePhoto);mobilePreview.removeAttribute('src');mobilePreview.hidden=true;mobileName.textContent='PC용 사진을 사용합니다.';images.sync();changed();};mobileFiles.append(mobileClear);
  const images=deviceImages(sourceGroup,item.id+'-image-source',()=>item.presentation,()=>!!item.mobileFile||!!item.value.mobile_image_url,(value,inferred)=>{if(!items.includes(item))return;const p={...(item.presentation||{})};if(value===inferred)delete p.mobile_image_source;else p.mobile_image_source=value;item.presentation=p;changed();},mobileFiles);
  const pcDisplay=mobileDisplay(card,item.id+'-desktop-display',()=>item.presentation,(property,value)=>changeMobileDisplay(item,property,value),'desktop');
  const display=mobileDisplay(card,item.id+'-mobile-display',()=>item.presentation,(property,value)=>changeMobileDisplay(item,property,value));
  const controls={};
  for(const [field,text,type,max] of [['title','제목','text',120],['subtitle','설명','textarea',240],['button_label','버튼 문구','text',40]]){const n=input(card,text,item.id+'-'+field,type,max);controls[field]=n;n.addEventListener('input',()=>{if(!allowed())return;n.value=n.value.slice(0,max);item.value[field]=n.value;changed();});}
  const button=linkField(card,'바로가기 설정',item.id+'-button-url',v=>{if(allowed()){item.value.button_url=v;changed();}},true),click=linkField(card,'사진 클릭 바로가기',item.id+'-link-url',v=>{if(allowed()){item.value.link_url=v;changed();}});
  for(const [field,text,values] of [['image_position','사진 기준 위치',[['center','가운데'],['top','위'],['bottom','아래'],['left','왼쪽'],['right','오른쪽']]],['text_align','글자 정렬',[['center','가운데'],['left','왼쪽'],['right','오른쪽']]],['text_position','글자 높이',[['center','가운데'],['top','위'],['bottom','아래']]]]){const n=select(card,text,item.id+'-'+field,values);controls[field]=n;n.addEventListener('change',()=>{if(allowed()){item.value[field]=n.value;changed();}});}
  const overlay=input(card,'사진 어둡게 (%)',item.id+'-overlay','number');overlay.min='0';overlay.max='80';controls.overlay=overlay;overlay.addEventListener('input',()=>{if(allowed()){item.value.overlay=Number(overlay.value);changed();}});
  const actions=document.createElement('div');actions.className='d-flex gap-2 mt-3';card.append(actions);
  for(const [action,text] of [['up','위로'],['down','아래로'],['remove','사진 삭제']]){const b=document.createElement('button');b.type='button';b.className='btn btn-sm btn-outline-secondary';b.textContent=text;b.dataset.slideAction=action;b.onclick=async()=>{if(!allowed())return;const i=items.indexOf(item);if(i<0)return;if(action==='remove'){if(!await root.CoopDialog.confirm('이 사진의 배너 설정을 삭제할까요?'))return;if(!allowed()||!items.includes(item))return;items=items.filter(x=>x!==item);if(item.objectUrl)URL.revokeObjectURL(item.objectUrl);if(item.mobileObjectUrl)URL.revokeObjectURL(item.mobileObjectUrl);card.remove();cards.delete(item.id);}else{const next=i+(action==='up'?-1:1);if(next<0||next>=items.length)return;[items[i],items[next]]=[items[next],items[i]];}render();changed();};actions.append(b);}
  const record={card,heading,photo,preview,name,mobilePhoto,mobilePreview,mobileName,images,display,pcDisplay,controls,button,click};cards.set(item.id,record);return record;
 }
 function render(){
  items.forEach((item,i)=>{const r=row(item);r.heading.textContent='사진 '+(i+1);list.append(r.card);r.images.sync();r.display.sync();r.pcDisplay.sync();for(const [field,n] of Object.entries(r.controls))if(n.value!==String(item.value[field]??''))n.value=String(item.value[field]??'');r.button.set(item.value.button_url);r.click.set(item.value.link_url);
   if(!item.file){r.name.textContent='';if(item.value.image_url){r.preview.src=root.CoopDisplayImages?.display(item.value.image_url)||item.value.image_url;r.preview.hidden=false;}else{r.preview.removeAttribute('src');r.preview.hidden=true;}}
   if(!item.mobileFile){r.mobileName.textContent=item.value.mobile_image_url?'':'없으면 PC용에 선택한 표시 방식을 적용합니다.';if(item.value.mobile_image_url){r.mobilePreview.src=root.CoopDisplayImages?.display(item.value.mobile_image_url)||item.value.mobile_image_url;r.mobilePreview.hidden=false;}else{r.mobilePreview.removeAttribute('src');r.mobilePreview.hidden=true;}}
   r.card.querySelector('[data-slide-action="up"]').disabled=i===0;r.card.querySelector('[data-slide-action="down"]').disabled=i===items.length-1;
  });
  if(recoveryNote){
   recoveryNote.textContent=items.length>4?'사진 초안은 남겨 두었습니다. 저장하기 전에 사용할 사진을 4장 이하로 골라 주세요.':recoveryText;
   recoveryNote.hidden=!recoveryNote.textContent;
  }
  lock();
 }
 function mount(){
  if(mounted)return;const file=document.getElementById('site-home-hero-image-file');const parent=file?.closest('.card-body');if(!parent)return;
  source=document.createElement('input');source.type='hidden';source.id='site-home-slide-draft';source.value='{}';parent.append(source);
  const position=document.createElement('input');position.type='hidden';position.id='site-home-hero-text-position';position.value='center';parent.append(position);
  panel=document.createElement('div');panel.id='site-home-slide-config';panel.className='border-top pt-3 mt-3';parent.append(panel);
  mode=select(panel,'배너 사진 구성','site-home-slide-mode',[['single','한 장 배너'],['slides','슬라이드 배너 (최대 4장)']]);mode.addEventListener('change',()=>{if(!allowed())return;lock();changed();});
  link=linkField(panel,'한 장 배너 클릭 시 이동','site-home-banner-click',()=>{if(allowed())changed();});
  const playLabel=document.createElement('label');playLabel.className='form-check mt-3';playLabel.htmlFor='site-home-slide-autoplay';play=document.createElement('input');play.type='checkbox';play.className='form-check-input';play.id=playLabel.htmlFor;play.checked=true;playLabel.append(play,document.createTextNode('8초마다 자동 전환'));panel.append(playLabel);play.addEventListener('change',()=>{if(allowed())changed();});
  const help=document.createElement('p');help.className='form-text';help.textContent='PC용 1920 × 720px, 모바일용 1080 × 810px, 사진 한 장당 최대 10MB입니다. 모바일용이 없으면 PC용에 선택한 표시 방식을 적용하며, 기기별 사진 틀은 일정합니다. 사진별 제목·설명·버튼을 비우면 사진만 표시합니다.';panel.append(help);
  const singleGroup=document.createElement('div');singleGroup.id='site-home-single-display';panel.append(singleGroup);
  const pcDisplay=mobileDisplay(singleGroup,'site-home-single-desktop-display',()=>root.CoopHeroVisual?.payload().hero,(property,value)=>{if(mode.value==='single')root.CoopHeroVisual?.config('hero',property,value);},'desktop');
  const phoneDisplay=mobileDisplay(singleGroup,'site-home-single-mobile-display',()=>root.CoopHeroVisual?.payload().hero,(property,value)=>{if(mode.value==='single')root.CoopHeroVisual?.config('hero',property,value);});
  singleDisplay={group:singleGroup,sync(p){pcDisplay.sync(p);phoneDisplay.sync(p);}};
  const singleSource=document.getElementById('site-home-single-device-images');
  singleImages=deviceImages(singleSource,'site-home-single-image-source',()=>root.CoopHeroVisual?.payload().hero,()=>!!document.getElementById('site-home-hero-mobile-image-file')?.files?.length||!!document.getElementById('site-home-hero-mobile-image-url')?.value,(value)=>{if(mode.value==='single')root.CoopHeroVisual?.config('hero','mobileImageSource',value);},document.getElementById('site-home-single-mobile-files'));
  recoveryNote=document.createElement('p');recoveryNote.className='mt-2 fw-semibold';recoveryNote.hidden=true;recoveryNote.setAttribute('role','status');panel.append(recoveryNote);
  list=document.createElement('div');list.id='site-home-slide-list';panel.append(list);
  const add=document.createElement('button');add.type='button';add.dataset.slideAdd='';add.className='btn btn-outline-primary btn-sm mt-3';add.textContent='사진 추가';add.onclick=()=>{if(!allowed())return;if(items.length>=4)return error('배너 사진은 최대 4장까지 등록할 수 있습니다.');const id=key();items.push({id,editId:id,value:defaults(),file:null});render();changed();};panel.append(add);
  mounted=true;source.value=JSON.stringify(raw());lock();
 }
 function set(settings){
  mount();if(!mounted)return;items.forEach(x=>{if(x.objectUrl)URL.revokeObjectURL(x.objectUrl);if(x.mobileObjectUrl)URL.revokeObjectURL(x.mobileObjectUrl);});cards.clear();list.replaceChildren();
  recoveryText='';
  items=(Array.isArray(settings?.hero_slides)?settings.hero_slides:[]).slice(0,4).map((value,i)=>({id:key(),editId:settings?.hero_edit_ids?.[i],value:{...defaults(),...value},presentation:settings?.home_display_options?.slides?.[i]||{},file:null}));
  mode.value=settings?.hero_slides_enabled===true?'slides':'single';play.checked=settings?.hero_autoplay!==false;link.set(settings?.hero_banner_link||'');loaded=true;render();singleDisplay.sync(settings?.home_display_options?.hero||{});source.value=JSON.stringify(raw());panel.dispatchEvent(new Event('coop-banner-change'));
  document.getElementById('site-home-hero-text-position').value=settings?.hero_text_position||'center';root.CoopHeroVisual?.refresh();
 }
 function recoverDeck(plan){
  if(!loaded||!saving||!canAccessAdminMemberTab('site'))return null;
  const byId=new Map(items.map(item=>[item.editId,item]));
  const next=plan.rows.map(row=>{
   const item=byId.get(row.from)||{id:key(),file:null,mobileFile:null};
   byId.delete(row.from);
   const record=cards.get(item.id);
   for(const [kind,field,obj,input] of [['desktop','file','objectUrl',record?.photo],['mobile','mobileFile','mobileObjectUrl',record?.mobilePhoto]]){
    if(row.photos[kind]||!item[field])continue;
    if(item[obj])URL.revokeObjectURL(item[obj]);
    item[field]=null;item[obj]='';
    if(input){input.value='';resetPhotoSelection(input);}
   }
   item.editId=row.id;item.value={...defaults(),...row.value};item.presentation=row.presentation;return item;
  });
  for(const item of byId.values()){
   if(item.objectUrl)URL.revokeObjectURL(item.objectUrl);
   if(item.mobileObjectUrl)URL.revokeObjectURL(item.mobileObjectUrl);
   cards.get(item.id)?.card.remove();cards.delete(item.id);
  }
  items=next;
  recoveryText=plan.recovered?'다른 창에서 삭제된 사진의 수정 초안은 맨 뒤에 남겨 두었습니다.':'최신 순서로 열었습니다. 이동·삭제는 이 순서에서 다시 선택해 주세요.';
  render();changed();
  return deck(plan.savedRows.map(row=>({...row,editId:row.id})));
 }
 function validateLink(value){const v=String(value||'').trim();if(!v)return '';if(/[\x00-\x20<>"'\\]/.test(v)||/^\/\//.test(v))throw Error('연결 주소를 확인해 주세요.');if(/^#[A-Za-z0-9_-]+$/.test(v)||/^\/[^/]/.test(v))return v;try{const u=new URL(v);if(u.protocol==='https:'&&!u.username&&!u.password)return u.href;}catch(_){}throw Error('연결 주소는 https://, / 또는 #으로 시작해야 합니다.');}
 function payload(previewOnly=false){mount();const state=raw();if(!previewOnly&&items.length>4)throw Error('배너 사진이 4장을 넘습니다. 저장할 사진을 4장 이하로 골라 주세요.');if(!previewOnly&&state.enabled&&items.length<1)throw Error('슬라이드 배너 사진을 한 장 이상 추가해 주세요.');if(!previewOnly&&state.enabled&&items.some(x=>!x.file&&!x.value.image_url))throw Error('사진마다 PC용 이미지를 등록해 주세요.');const readLink=value=>{if(!previewOnly)return validateLink(value);try{return validateLink(value);}catch(_){return '';}};const rows=state.slides.map(x=>({...x,button_url:readLink(x.button_url),link_url:readLink(x.link_url)}));return {p_hero_slides_enabled:state.enabled,p_hero_slides:rows,p_hero_autoplay:state.autoplay,p_hero_banner_link:readLink(state.banner_link)};}
 async function uploadPending(coopId,upload){
  if(!loaded)throw Error('배너 설정을 먼저 불러와 주세요.');const owner=String(coopId||'');if(!owner)throw Error('조합 정보를 확인할 수 없습니다.');validatePending();
  // The upload result belongs to the chosen File, not the current card or
  // the URL in an undo snapshot. Always reconnect that File's URL.
  for(const item of items)if(item.file)item.value.image_url=await upload(item.file,`site-home/${owner}`);
  for(const item of items)if(item.mobileFile)item.value.mobile_image_url=await upload(item.mobileFile,`site-home/${owner}`);
  const singleFile=document.getElementById('site-home-hero-mobile-image-file')?.files?.[0];
  if(singleFile)document.getElementById('site-home-hero-mobile-image-url').value=await upload(singleFile,`site-home/${owner}`);
  source.value=JSON.stringify(raw());return payload();
 }
 async function preview(readFile,options){const p=payload(true),snapshot=items.map((item,i)=>({id:item.id,value:{...p.p_hero_slides[i]},presentation:{...item.presentation},file:item.file,mobileFile:item.mobileFile})),slides=[];for(const item of snapshot){const row=item.value,selected=!options||item.id===options.slideId,mobile=options?.device==='mobile',hasMobile=item.presentation.mobile_image_source!=='desktop'&&(!!item.mobileFile||!!row.mobile_image_url);if(item.file&&selected&&(!options||!mobile||!hasMobile))row.image_url=await readFile(item.file);if(item.mobileFile&&selected&&(!options||mobile)&&item.presentation.mobile_image_source!=='desktop')row.mobile_image_url=await readFile(item.mobileFile);slides.push(row);}return {hero_slides_enabled:p.p_hero_slides_enabled,hero_slides:slides,hero_autoplay:p.p_hero_autoplay,hero_banner_link:p.p_hero_banner_link};}
 function edit(id,field,value){if(!allowed())return false;const item=items.find(x=>x.id===id),record=item&&cards.get(id),node=record?.controls[field];if(!node||node.disabled)return false;node.value=String(value);node.dispatchEvent(new Event(node.tagName==='SELECT'?'change':'input',{bubbles:true}));return true;}
 function move(id,target){if(!allowed())return false;const from=items.findIndex(x=>x.id===id),to=items.findIndex(x=>x.id===target);if(from<0||to<0||from===to)return false;const [item]=items.splice(from,1);items.splice(to,0,item);render();changed();return true;}
 function action(id,kind){if(!allowed()||!['photo','up','down','remove'].includes(kind))return false;const record=cards.get(id);if(!record)return false;if(kind==='photo'){record.photo.click();return true;}const b=record.card.querySelector(`[data-slide-action="${kind}"]`);if(!b||b.disabled)return false;b.click();return true;}
 function present(id,value){if(!allowed())return false;const item=items.find(x=>x.id===id);if(!item)return false;item.presentation=JSON.parse(JSON.stringify(value));cards.get(id)?.images.sync();cards.get(id)?.display.sync();cards.get(id)?.pcDisplay.sync();changed();return true;}
 function checkpoint(){return {mode:mode?.value,play:play?.checked,link:link?.read(),rows:items.map(item=>({item,record:cards.get(item.id),value:{...item.value},presentation:JSON.parse(JSON.stringify(item.presentation||{})),file:item.file||null,mobileFile:item.mobileFile||null,fileList:cards.get(item.id)?.photo.files,mobileList:cards.get(item.id)?.mobilePhoto.files}))};}
 function restoreCheckpoint(saved){
  if(!allowed()||!saved||!Array.isArray(saved.rows))return false;
  for(const item of items){if(item.objectUrl)URL.revokeObjectURL(item.objectUrl);if(item.mobileObjectUrl)URL.revokeObjectURL(item.mobileObjectUrl);}
  list.replaceChildren();cards.clear();items=saved.rows.map(row=>{const item=row.item;item.value={...row.value};item.presentation=JSON.parse(JSON.stringify(row.presentation));item.file=row.file;item.mobileFile=row.mobileFile;item.objectUrl=row.file?URL.createObjectURL(row.file):'';item.mobileObjectUrl=row.mobileFile?URL.createObjectURL(row.mobileFile):'';
   const r=row.record;cards.set(item.id,r);for(const [input,file,preview,url,files]of [[r.photo,item.file,r.preview,item.objectUrl,row.fileList],[r.mobilePhoto,item.mobileFile,r.mobilePreview,item.mobileObjectUrl,row.mobileList]]){root.CoopHomeEditorTools.restoreFiles(input,file?[file]:[],files);if(file){preview.src=url;preview.hidden=false;}}return item;});
  mode.value=saved.mode;play.checked=saved.play;link.set(saved.link);render();changed();return true;
 }
 function view(){return {enabled:mode?.value==='slides',editable:loaded&&!saving&&typeof canAccessAdminMemberTab==='function'&&canAccessAdminMemberTab('site')&&document.getElementById('site-home-hero-title')?.disabled===false,items:items.map(x=>({id:x.id,value:{...x.value},presentation:JSON.parse(JSON.stringify(x.presentation||{})),image:x.objectUrl||root.CoopDisplayImages?.display(x.value.image_url)||x.value.image_url||'',thumb:x.objectUrl||root.CoopDisplayImages?.display(x.value.image_url,'small')||x.value.image_url||''}))};}
 root.CoopHeroSlides=Object.freeze({mount,set,payload,uploadPending,preview,edit,move,action,view,present,checkpoint,restoreCheckpoint,recoverDeck,ownsControl,syncImages,validatePhotoFile,acceptPhotoFile,resetPhotoSelection,refresh:lock,editorIds:()=>items.map(item=>item.editId),enabled:()=>mode?.value==='slides',setSaving(value){saving=!!value;lock();panel?.dispatchEvent(new Event('coop-banner-change'));}});
})(window);
