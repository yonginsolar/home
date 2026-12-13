/* UI modal revision: 20261013.1 — preserve business versions, authority and drafts. */
/* Only an authenticated editor parent activates inline editing. No network or persistence. */
(function(root){
 'use strict';
 if(new URLSearchParams(location.search).get('home_preview')!=='1'||root.parent===root)return;
 const targets={heroTitle:'#public-hero-title',heroSubtitle:'#public-hero-subtitle',heroButton:'#public-hero-cta',impactTitle:'#public-impact-title',impactDescription:'#public-impact-description',impactKicker:'#public-impact-kicker span',impactButton:'#public-impact-cta span',aboutTitle:'#about-title',aboutSubtitle:'#about-subtitle',aboutContent:'#about-content',aboutList:'#about-list',contactPhone:'#public-contact-phone',contactEmail:'#public-contact-email',contactAddress:'#public-contact-address',activityTitle:'#home-preview-activity-article h3',activityContent:'#home-preview-activity-body'};
 let origin='',fields={},sections=[],active=null,pending=null,selectionRange=null,toolbar,sectionMenu,status,editHint,requested='',mobile=null,crop=null;
 const histories=new Map();let requestSequence=0,refreshSignature='',refreshNodes=[];
 function send(message){if(origin)root.parent.postMessage(message,origin);}
 function trusted(event){if(event.source!==root.parent)return false;try{const u=new URL(event.origin);return u.protocol===location.protocol&&u.port===location.port&&u.hostname.replace(/^(www|erp)\./,'')===location.hostname.replace(/^(www|erp)\./,'');}catch(_){return false;}}
 function readPlain(){const node=active.node.cloneNode(true);node.querySelectorAll('[data-inline-caret]').forEach(n=>n.remove());return root.CoopTextStyles.read(node);}
 function activityLines(text){
  const lines=document.createDocumentFragment();
  text.split(/\r\n?|\n/).forEach((line,i)=>{
   if(i)lines.append(document.createElement('br'));
   if(line)lines.append(document.createTextNode(line));
  });
  return lines;
 }
 function fieldValue(){
  if(active?.kind!=='rich')return root.CoopTextStyles?readPlain().value:(active?.node.innerText??active?.node.textContent??'');
  const html=root.CoopTextStyles?.sourceHtml(active.node)??active.node.innerHTML;
  if(active.key!=='activityContent'||!active.node.querySelector('div'))return html;
  // Enter can produce DIVs, which the ERP unwraps. Preserve line boundaries
  // on a detached copy without moving the caret or breaking undo.
  const copy=document.createElement('template');copy.innerHTML=html;
  for(const block of copy.content.querySelectorAll('div')){
   if(block.querySelector('p,div,ul,ol,h2,h3,blockquote'))continue;
   const paragraph=document.createElement('p');
   paragraph.append(...block.childNodes);
   block.replaceWith(paragraph);
  }
  return copy.innerHTML;
 }
 function announce(text){status.textContent=text;status.hidden=!text;}
 function transmit(value=fieldValue(),restore=false){if(!active)return true;if(value.length>active.maxLength){announce('입력할 수 있는 길이를 초과했습니다.');return false;}if(active.kind==='plain'&&root.CoopTextStyles)active.styles=readPlain().runs;root.CoopTextStyles?.adapt(active.node);active.last=value;active.renderedLast=fieldValue();active.latestRequest=++requestSequence;send({type:'coop-home-inline-edit',field:active.key,scope:active.scope||'',value,restore,...(active.kind==='plain'&&root.CoopTextStyles?{styles:active.styles}:{}),requestId:active.latestRequest});return true;}
 function bookmark(){
  if(!active)return null;const sel=root.getSelection();const range=sel.rangeCount&&active.node.contains(sel.anchorNode)?sel.getRangeAt(0):selectionRange;if(!range)return null;
  if(!active.node.contains(range.startContainer)||!active.node.contains(range.endContainer))return null;
  const before=document.createRange();before.selectNodeContents(active.node);before.setEnd(range.startContainer,range.startOffset);const start=before.toString().length;before.setEnd(range.endContainer,range.endOffset);return {start,end:before.toString().length};
 }
 function reselect(mark){
  selectionRange=null;if(!active||!mark)return;
  const walker=document.createTreeWalker(active.node,root.NodeFilter.SHOW_TEXT),nodes=[];let node,total=0;
  while((node=walker.nextNode())){nodes.push({node,start:total,end:total+node.length});total+=node.length;}
  const point=offset=>{offset=Math.max(0,Math.min(total,offset));const item=nodes.find(x=>offset<=x.end);return item?[item.node,offset-item.start]:[active.node,0];};
  const start=point(mark.start),end=point(mark.end),range=document.createRange();range.setStart(...start);range.setEnd(...end);const sel=root.getSelection();sel.removeAllRanges();sel.addRange(range);selectionRange=range.cloneRange();
 }
 function snapshot(previous=false){return {value:active.last,highlight:active.highlight,styles:active.styles,presentation:{...active.presentation},selection:previous?(active.beforeSelection||bookmark()):bookmark()};}
 function formatDisplay(value){if(!active||!mobile?.editable)return;active.presentation={...(value||{})};send({type:'coop-home-mobile-control',field:active.key,scope:active.scope||'',property:'format',value:active.presentation});}
 function paintHero(value){
  const mark=bookmark();active.node.replaceChildren();const at=active.highlight?value.indexOf(active.highlight):-1;
  if(at<0)active.node.textContent=value;else{active.node.append(document.createTextNode(value.slice(0,at)));const span=document.createElement('span');span.textContent=active.highlight;active.node.append(span,document.createTextNode(value.slice(at+active.highlight.length)));}reselect(mark);
 }
 function sendHighlight(){if(fields.heroHighlight)fields.heroHighlight.value=active.highlight;send({type:'coop-home-inline-edit',field:'heroHighlight',value:active.highlight});}
 function finish(cancel=false){
  if(!active)return true;const item=active;
  if(cancel){if(item.kind==='rich')item.node.innerHTML=root.sanitizeHtml(item.initial);else if(root.CoopTextStyles)root.CoopTextStyles.paint(item.node,item.initial,item.initialStyles);else item.node.textContent=item.initial;if(JSON.stringify(item.presentation)!==JSON.stringify(item.initialPresentation))formatDisplay(item.initialPresentation);if(item.key==='heroTitle'){item.highlight=item.initialHighlight;if(!root.CoopTextStyles)paintHero(item.initial);sendHighlight();}}
  if(item.changed&&(cancel?((item.last!==item.initial||JSON.stringify(item.styles)!==JSON.stringify(item.initialStyles))&&!transmit(item.initial,true)):fieldValue().length>item.maxLength||(fieldValue()!==item.renderedLast&&!transmit())))return false;
  if(fields[item.key]){fields[item.key].value=item.last;fields[item.key].styles=item.styles;}
  histories.set(item.key+'|'+(item.scope||''),{value:item.last,highlight:item.highlight,styles:item.styles,undo:item.undo,redo:item.redo});
  item.node.querySelectorAll('[data-inline-caret]').forEach(n=>n.remove());root.CoopTextStyles?.adapt(item.node);item.node.removeAttribute('contenteditable');item.node.classList.remove('home-inline-active');active=null;selectionRange=null;toolbar.hidden=true;announce('');
  // An echoed preview may predate the last keystroke. Request a fresh snapshot
  // after the final field message instead of applying that stale echo on blur.
  pending=null;root.resetHomePreviewField?.(item.key);send({type:'coop-home-preview-ready'});return true;
 }
 function begin(key,node){
  const config=fields[key];if(!config||!node)return false;if(active?.node===node)return true;if(!finish())return false;
  if(editHint)editHint.hidden=true;
  const highlight=key==='heroTitle'?String(fields.heroHighlight?.value||''):'',history=histories.get(key+'|'+(config.scope||'')),styles=config.styles||[],reuse=history?.value===config.value&&history.highlight===highlight&&JSON.stringify(history.styles||[])===JSON.stringify(styles);
  const presentation={...(mobile?.display?.text?.[key]||{})};
  active={...config,key,node,initial:config.value,last:config.value,styles,initialStyles:styles,presentation,initialPresentation:{...presentation},highlight,initialHighlight:highlight,undo:reuse?history.undo:[],redo:reuse?history.redo:[],changed:false};
  if(key==='activityContent'&&!/<[a-z][\s\S]*>/i.test(config.value||'')){
   const paragraph=document.createElement('p');
   paragraph.append(config.value?activityLines(String(config.value)):document.createElement('br'));
   node.replaceChildren(paragraph);
  }else if(config.kind==='rich')node.innerHTML=root.sanitizeHtml(String(config.value||''));else if(root.CoopTextStyles)root.CoopTextStyles.paint(node,config.value,styles);else node.textContent=config.value;
  if(key==='heroTitle'&&!root.CoopTextStyles)paintHero(config.value);
  root.CoopTextStyles?.adapt(node);
  node.hidden=false;node.removeAttribute('hidden');if(key.startsWith('hero')){const container=document.querySelector('#hero > .container');if(container)container.hidden=false;}if(key.startsWith('about'))node.style.removeProperty('display');node.classList.add('home-inline-active');node.classList.toggle('home-inline-plain',config.kind==='plain');node.setAttribute('contenteditable',config.kind==='rich'?'true':'plaintext-only');node.focus({preventScroll:true});
  const range=document.createRange();range.selectNodeContents(key==='activityContent'&&node.lastChild?.nodeName==='P'?node.lastChild:node);range.collapse(false);const sel=root.getSelection();sel.removeAllRanges();sel.addRange(range);showToolbar();return true;
 }
 function pointToolbar(rect){toolbar.style.left=Math.max(8,Math.min(innerWidth-toolbar.offsetWidth-8,rect.left))+'px';toolbar.style.top=Math.max(8,rect.top-toolbar.offsetHeight-10)+'px';}
 function hcrecAboutEditing(){return active?.key.startsWith('about')&&mobile?.editable&&fields[active.key]?.hcrecAbout===true;}
 function showToolbar(){
  if(!active)return;toolbar.hidden=false;const rich=active.kind==='rich',hero=active.key==='heroTitle';
  for(const button of toolbar.querySelectorAll('[data-command]'))button.hidden=!['done','undo','redo'].includes(button.dataset.command)&&!(root.CoopTextStyles&&['bold','italic','underline','highlight','color','clearHighlight'].includes(button.dataset.command)||rich&&button.dataset.command!=='clearHighlight'||hero&&['highlight','clearHighlight'].includes(button.dataset.command));
  for(const control of toolbar.querySelectorAll('select'))control.hidden=!rich&&!root.CoopTextStyles;
  for(const control of toolbar.querySelectorAll('[data-mobile-format]'))control.hidden=!mobile?.editable;
  if(hcrecAboutEditing())for(const control of toolbar.querySelectorAll('[data-mobile-format="align"],[data-mobile-format="size"]'))control.hidden=true;
  toolbar.querySelector('[data-about-style-link]').hidden=!hcrecAboutEditing();
  if(mobile){const more=toolbar.classList.contains('is-more');for(const n of toolbar.querySelectorAll('[data-command]'))if(!['bold','undo','redo','done'].includes(n.dataset.command))n.hidden=n.hidden||!more;for(const n of toolbar.querySelectorAll('[data-color-kind]'))n.hidden=n.hidden||!more;}
  const presentation=active.scope?mobile?.display:mobile?.display?.text?mobile.display:{};
  for(const property of ['align','size']){const n=toolbar.querySelector(`[data-mobile-format="${property}"]`);if(n)n.value=active.presentation?.[property]||(property==='align'?(root.getComputedStyle(active.node).textAlign==='right'?'right':root.getComputedStyle(active.node).textAlign==='center'?'center':'left'):'normal');}
  toolbar.querySelector('[data-command="undo"]').disabled=!active.undo.length;toolbar.querySelector('[data-command="redo"]').disabled=!active.redo.length;
  const sel=root.getSelection();if(sel.rangeCount&&active.node.contains(sel.anchorNode)&&active.node.contains(sel.focusNode)){selectionRange=sel.getRangeAt(0).cloneRange();pointToolbar(!sel.isCollapsed?(selectionRange.getBoundingClientRect?.()||active.node.getBoundingClientRect()):active.node.getBoundingClientRect());}else pointToolbar(active.node.getBoundingClientRect());
 }
 function remember(previous=false){if(!active)return;active.changed=true;active.undo.push(snapshot(previous));if(active.undo.length>100)active.undo.shift();active.redo=[];active.beforeSelection=null;}
 function restore(state){const before=JSON.stringify([active.last,active.styles]);active.changed=true;active.highlight=state.highlight;if(active.kind==='rich')active.node.innerHTML=root.sanitizeHtml(state.value);else if(root.CoopTextStyles){active.styles=state.styles||[];root.CoopTextStyles.paint(active.node,state.value,active.styles);if(active.key==='heroTitle')sendHighlight();}else if(active.key==='heroTitle'){paintHero(state.value);sendHighlight();}else active.node.textContent=state.value;if(JSON.stringify(active.presentation)!==JSON.stringify(state.presentation||{}))formatDisplay(state.presentation);active.node.focus({preventScroll:true});reselect(state.selection);if(before!==JSON.stringify([state.value,active.styles]))transmit(state.value,true);showToolbar();}
 function clearRichHighlight(){
  const mark=bookmark();if(!mark||mark.start===mark.end)return;
  const walker=document.createTreeWalker(active.node,root.NodeFilter.SHOW_TEXT),items=[],removed=new Set();let node,at=0;
  while((node=walker.nextNode())){
   const ancestors=[];for(let p=node.parentElement;p&&p!==active.node;p=p.parentElement)if(p.style.backgroundColor)ancestors.push(p);
   const item={node,start:at,end:at+node.length,ancestors,color:ancestors[0]?.style.backgroundColor};items.push(item);at=item.end;
   if(item.end>mark.start&&item.start<mark.end)ancestors.forEach(p=>removed.add(p));
  }
  if(!removed.size)return;
  remember();for(const p of removed){p.style.removeProperty('background-color');if(!p.getAttribute('style'))p.removeAttribute('style');}
  // Lift only the removed background onto unselected text. This preserves
  // paragraphs, links and every other format without a transparent child that
  // would still show its ancestor's background.
  for(const item of items){
   if(!item.color||!item.ancestors.some(p=>removed.has(p)))continue;
   const text=item.node.data,out=document.createDocumentFragment();
   const lo=Math.max(0,Math.min(text.length,mark.start-item.start)),hi=Math.max(lo,Math.min(text.length,mark.end-item.start));
   for(const [start,end,highlight] of [[0,lo,true],[lo,hi,false],[hi,text.length,true]]){
    if(end<=start)continue;const part=document.createTextNode(text.slice(start,end));
    if(highlight){const span=document.createElement('span');span.style.backgroundColor=item.color;span.append(part);out.append(span);}else out.append(part);
   }
   item.node.replaceWith(out);
  }
  reselect(mark);transmit();showToolbar();
 }
 async function command(name,color){
  if(!active)return;if(name==='done'){finish();return;}
  if(name==='undo'||name==='redo'){const from=name==='undo'?active.undo:active.redo,to=name==='undo'?active.redo:active.undo;if(from.length){to.push(snapshot());restore(from.pop());}return;}
  if(name==='clearHighlight'&&active.key==='heroTitle'&&!root.CoopTextStyles){if(active.highlight){remember();active.highlight='';paintHero(fieldValue());sendHighlight();showToolbar();}return;}
  if(!selectionRange||selectionRange.collapsed||!active.node.contains(selectionRange.commonAncestorContainer)){announce('서식을 적용할 글자를 선택해 주세요.');return;}
  if(active.kind==='plain'&&root.CoopTextStyles){
   const mark=bookmark(),value=fieldValue(),kind=name==='clearHighlight'?'highlight':name;if(!['bold','italic','underline','highlight','color'].includes(kind))return;
   remember();active.styles=root.CoopTextStyles.format(value,readPlain().runs,mark.start,mark.end,kind,name==='clearHighlight'?false:['color','highlight'].includes(kind)?color||toolbar.querySelector(`[data-color-kind="${kind}"]`).value:true);
   root.CoopTextStyles.paint(active.node,value,active.styles);reselect(mark);if(active.key==='heroTitle'&&active.highlight){active.highlight='';sendHighlight();}transmit();showToolbar();return;
  }
  if(active.key==='heroTitle'){
   const text=selectionRange.toString();if(text.length>60){announce('강조할 문구는 60자 이내로 선택해 주세요.');return;}
   if(text===active.highlight)return;remember();active.highlight=text;paintHero(fieldValue());transmit();sendHighlight();showToolbar();return;
  }
  if(active.kind!=='rich')return;
  if(name==='clearHighlight'){clearRichHighlight();return;}
  let tag={bold:'strong',italic:'em',underline:'u',highlight:'span',color:'span',link:'a'}[name];if(!tag)return;
  const wrapper=document.createElement(tag);
  if(name==='highlight')wrapper.style.backgroundColor=color||toolbar.querySelector('[data-color-kind="highlight"]').value;
  if(name==='color')wrapper.style.color=color||toolbar.querySelector('[data-color-kind="color"]').value;
  if(name==='link'){
   const owner=active,range=selectionRange.cloneRange(),before=fieldValue();
   const url=(await window.CoopDialog.prompt('연결할 주소','https://'));if(url===null||active!==owner||!owner.node.isConnected||fieldValue()!==before||!range.startContainer.isConnected||!range.endContainer.isConnected)return;
   selectionRange=range;
   const href=hcrecAboutEditing()?root.CoopHcrecAbout?.aboutHref(url):/^(https?:\/\/|mailto:|tel:|\/[^/]|#[^\s])/i.test(url.trim())?url.trim():'';
   if(!href){announce('https://, /, #, mailto: 또는 tel:로 시작하는 주소를 입력해 주세요.');return;}
   wrapper.setAttribute('href',href);wrapper.setAttribute('rel','noopener noreferrer');
  }
  remember();wrapper.append(selectionRange.extractContents());selectionRange.insertNode(wrapper);const range=document.createRange();range.selectNodeContents(wrapper);const sel=root.getSelection();sel.removeAllRanges();sel.addRange(range);selectionRange=range;transmit();showToolbar();
 }
 function ui(){
  if(toolbar)return;toolbar=document.createElement('div');toolbar.className='home-inline-toolbar';toolbar.hidden=true;toolbar.setAttribute('role','toolbar');toolbar.setAttribute('aria-label','글자 편집');
  for(const [name,label] of [['bold','굵게'],['italic','기울임'],['underline','밑줄'],['highlight','강조'],['clearHighlight','강조 해제'],['color','글자색'],['link','링크'],['undo','되돌리기'],['redo','다시 실행'],['done','편집 마침']]){const button=document.createElement('button');button.type='button';button.dataset.command=name;button.textContent=label;button.onmousedown=e=>e.preventDefault();button.onclick=()=>command(name);toolbar.append(button);}
  for(const [kind,title,palette] of [
   ['color','글자색 선택',[['#166534','초록'],['#1d4ed8','파랑'],['#b91c1c','빨강'],['#7e22ce','보라'],['#0f766e','청록'],['#c2410c','주황'],['#be185d','분홍'],['#854d0e','갈색'],['#475569','회색'],['#111827','검정'],['#ffffff','흰색']]],
   ['highlight','강조색 선택',[['#fef08a','노랑'],['#fed7aa','주황'],['#fecaca','빨강'],['#fbcfe8','분홍'],['#e9d5ff','보라'],['#c7d2fe','남보라'],['#bfdbfe','파랑'],['#bae6fd','하늘'],['#a5f3fc','청록'],['#a7f3d0','민트'],['#d9f99d','연두'],['#e2e8f0','회색']]]
  ]){const colors=document.createElement('select');colors.dataset.colorKind=kind;colors.setAttribute('aria-label',title);for(const [value,label] of palette){const option=document.createElement('option');option.value=value;option.textContent=(kind==='highlight'?'강조: ':'글자: ')+label;colors.append(option);}colors.onchange=()=>command(kind,colors.value);toolbar.append(colors);}
  status=document.createElement('div');status.className='home-inline-status';status.setAttribute('role','status');status.hidden=true;
  for(const [property,label,choices]of [['align','글자 정렬',[['left','왼쪽'],['center','가운데'],['right','오른쪽']]],['size','글자 크기',[['normal','보통'],['small','작게'],['large','크게']]]]){const select=document.createElement('select');select.dataset.mobileFormat=property;select.setAttribute('aria-label',label);for(const[value,text]of choices){const option=document.createElement('option');option.value=value;option.textContent=text;select.append(option);}select.onchange=()=>{if(!active||!mobile?.editable)return;remember();formatDisplay({...active.presentation,[property]:select.value});showToolbar();};toolbar.append(select);}
  const font=document.createElement('button');font.type='button';font.textContent='글꼴';font.dataset.mobileFormat='fonts';font.onclick=()=>{if(!active||!mobile?.editable)return;const field=active.key,scope=active.scope||'';if(finish())send({type:'coop-home-mobile-control',field,scope,property:'fonts'});};toolbar.append(font);
  const more=document.createElement('button');more.type='button';more.textContent='꾸미기';more.dataset.mobileFormat='more';more.onclick=()=>{toolbar.classList.toggle('is-more');more.setAttribute('aria-expanded',String(toolbar.classList.contains('is-more')));showToolbar();};toolbar.append(more);
  const about=document.createElement('button');about.type='button';about.textContent='글자·사진 설정';about.dataset.aboutStyleLink='';about.hidden=true;
  about.onclick=()=>{if(!hcrecAboutEditing())return;const field=active.key;if(finish())send({type:'coop-home-mobile-control',field,property:'about-settings'});};toolbar.append(about);
  sectionMenu=document.createElement('div');sectionMenu.className='home-inline-section-menu';sectionMenu.hidden=true;
  editHint=document.createElement('div');editHint.className='home-inline-edit-hint';editHint.textContent='✎ 글 수정';editHint.hidden=true;editHint.setAttribute('aria-hidden','true');root.document.body.append(toolbar,sectionMenu,status,editHint);
 }
 function refresh(config,rows,force=false){
  ui();fields=config&&typeof config==='object'?config:{};sections=Array.isArray(rows)?rows:[];
  if(editHint&&!Object.keys(fields).length)editHint.hidden=true;
  const signature=JSON.stringify([fields,sections]),nodes=Object.entries(targets).map(([,selector])=>document.querySelector(selector));
  const intact=Object.entries(targets).every(([key],i)=>!nodes[i]||nodes[i].classList.contains('home-inline-editable')===Object.hasOwn(fields,key));
  if(!force&&!requested&&signature===refreshSignature&&intact&&nodes.length===refreshNodes.length&&nodes.every((node,i)=>node===refreshNodes[i]))return;
  refreshSignature=signature;refreshNodes=nodes;
  for(const [key,selector] of Object.entries(targets)){const node=document.querySelector(selector);if(!node)continue;node.classList.toggle('home-inline-editable',Object.hasOwn(fields,key));if(Object.hasOwn(fields,key)){node.dataset.inlineField=key;node.setAttribute('tabindex','0');node.setAttribute('aria-label',key==='heroTitle'?'메인 제목 수정':key==='aboutContent'?'조합 소개 본문 수정':'내용 수정');}else{delete node.dataset.inlineField;node.removeAttribute('contenteditable');}}
  for(const area of new Set(['hero','about','impact','contact','activities',...sections.map(row=>row.id)])){
   const section=document.getElementById(area);if(!section)continue;
   let actions=section.querySelector(':scope > .home-inline-section-actions');if(!actions){actions=document.createElement('div');actions.className='home-inline-section-actions';section.append(actions);}actions.replaceChildren();
   const aboutFields=area==='about'?[['aboutTitle','제목 추가'],['aboutSubtitle','부제목 추가'],['aboutContent','본문 추가']].filter(([key])=>fields[key]&&!String(key==='aboutContent'?document.querySelector(targets[key])?.textContent||'':fields[key].value||'').trim()):[];
   for(const [kind,label] of [...(area==='hero'?[['image','사진'],['banner','배너 설정']]:['about','impact'].includes(area)?[['image','사진 변경']]:[]),...(area==='impact'?[['button','버튼 설정']]:[]),...(area==='about'&&mobile?.editable&&!document.querySelector('#public-site-certifications')?.childElementCount?[['certifications','인증 추가']]:[]),...aboutFields,...(area==='about'&&fields.aboutList&&!fields.aboutList.value.trim()?[['list','목록 추가']]:[]),['section','영역 설정']]){const b=document.createElement('button');b.type='button';b.textContent=label;b.dataset.inlineControl=kind;b.dataset.inlineArea=area;actions.append(b);}
  }
  if(requested&&fields[requested]){const key=requested;requested='';begin(key,document.querySelector(targets[key]));}
 }
 function sectionControls(area){
  finish();sectionMenu.replaceChildren();const row=sections.find(x=>x.id===area);if(!row)return;
  const configured=new Set(sections.map(x=>x.id));
  const ordered=[...document.querySelectorAll('#main > section[id]')].map(node=>node.id).filter(id=>configured.has(id)&&CoopHomeDesign.sectionMovable(id));
  const i=ordered.indexOf(area);
  const actions=i<0?[]:[['up','위로',i===0],['down','아래로',i===ordered.length-1]];
  actions.push(row.is_visible?['hide','숨기기',false]:['show','보이기',false]);
  for(const [action,label,disabled] of actions){const b=document.createElement('button');b.type='button';b.textContent=label;b.disabled=disabled;b.onclick=()=>{send({type:'coop-home-inline-section',area,action});sectionMenu.hidden=true;};sectionMenu.append(b);}
  sectionMenu.hidden=false;const rect=document.getElementById(area).getBoundingClientRect();sectionMenu.style.top=Math.max(8,Math.min(innerHeight-60,rect.top+16))+'px';sectionMenu.style.right='16px';
 }
 function bannerMenu(){
  if(!mobile?.editable||!finish())return;sectionMenu.replaceChildren();const data=mobile.slideId?mobile.display:mobile.display?.hero||{};
  for(const [field,key,label]of [['heroTitle','title_visible','제목 표시'],['heroSubtitle','subtitle_visible','설명 표시'],['heroButton','button_visible','버튼 표시']]){const lab=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=data[key]!==false;check.onchange=()=>send({type:'coop-home-mobile-control',field,scope:mobile.slideId||'',property:'visible',value:check.checked});lab.append(check,document.createTextNode(label));sectionMenu.append(lab);
   if(!String(fields[field]?.value||'').trim()){const add=document.createElement('button');add.type='button';add.textContent=label.replace(' 표시',' 입력');add.onclick=()=>{sectionMenu.hidden=true;begin(field,document.querySelector(targets[field]));};sectionMenu.append(add);}}
  for(const [property,label]of [['links','바로가기 설정'],['crop','사진 구도 조정']]){const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>{sectionMenu.hidden=true;if(property==='crop'){const hero=document.getElementById('hero');hero.classList.toggle('home-photo-crop');announce(hero.classList.contains('home-photo-crop')?'사진을 끌어서 구도를 조정하세요. 완료하려면 구도 조정을 다시 누르세요.':'');}else send({type:'coop-home-mobile-control',field:'hero',scope:mobile.slideId||'',property});};sectionMenu.append(b);}
  sectionMenu.hidden=false;sectionMenu.style.top='80px';sectionMenu.style.right='8px';
 }
 document.addEventListener('pointerdown',event=>{const hero=event.target.closest('#hero.home-photo-crop');if(!hero||event.target.closest('button,a,input,select,label,.home-inline-section-actions')||!mobile?.editable||event.button!==0)return;event.preventDefault();const data=mobile.slideId?mobile.display:mobile.display?.hero||{};crop={hero,scope:mobile.slideId||'',pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,x:data.image_x??50,y:data.image_y??50,old:hero.style.getPropertyValue('--hero-background-position')};hero.setPointerCapture?.(event.pointerId);},true);
 document.addEventListener('pointermove',event=>{if(!crop||event.pointerId!==crop.pointerId)return;const r=crop.hero.getBoundingClientRect();crop.next={x:Math.max(0,Math.min(100,crop.x-(event.clientX-crop.startX)*100/r.width)),y:Math.max(0,Math.min(100,crop.y-(event.clientY-crop.startY)*100/r.height))};crop.hero.style.setProperty('--hero-background-position',crop.next.x+'% '+crop.next.y+'%');},true);
 function endCrop(event,cancel=false){if(!crop||event.pointerId!==crop.pointerId)return;const c=crop;crop=null;c.hero.releasePointerCapture?.(c.pointerId);if(cancel||!mobile?.editable||(mobile.slideId||'')!==c.scope){c.hero.style.setProperty('--hero-background-position',c.old);return;}if(c.next)send({type:'coop-home-mobile-control',field:'hero',scope:c.scope,property:'crop',value:{x:Math.round(c.next.x*10)/10,y:Math.round(c.next.y*10)/10}});}
 document.addEventListener('pointerup',event=>endCrop(event),true);document.addEventListener('pointercancel',event=>endCrop(event,true),true);
 root.addEventListener('message',event=>{
  if(!trusted(event))return;const data=event.data;
  if(data?.type==='coop-home-preview-settings'){origin=event.origin;mobile=data.settings?.mobile_editor||null;const config=data.settings?.inline_fields||{};if(active&&(!Object.hasOwn(config,active.key)||(active.scope||'')!==(config[active.key]?.scope||''))){active.node.removeAttribute('contenteditable');active.node.classList.remove('home-inline-active');active=null;pending=null;toolbar&&(toolbar.hidden=true);root.applyHomePreviewDraft?.(data.settings);}if(!active)refresh(config,data.settings?.site_preview?.sections);}
  if(event.origin!==origin)return;
  if(data?.type==='coop-home-about-edit'&&['aboutTitle','aboutSubtitle','aboutContent','aboutList'].includes(data.field)&&fields[data.field]?.hcrecAbout===true){
   const node=document.querySelector(targets[data.field]);if(node&&begin(data.field,node))node.scrollIntoView?.({block:'nearest'});return;
  }
  if(data?.type==='coop-home-preview-select'||data?.type==='coop-home-preview-navigate')finish();
  if(data?.type==='coop-home-inline-flush'){send({type:'coop-home-inline-flushed',ok:finish()});}
  if(data?.type==='coop-home-inline-result'&&data.accepted===false){announce('이 내용은 지금 수정할 수 없습니다. 설정과 입력 길이를 확인해 주세요.');}
  if(data?.type==='coop-home-inline-result'&&data.accepted===true){announce('');if(active?.key===data.field&&active.latestRequest===data.requestId&&typeof data.value==='string'){active.last=data.value;active.renderedLast=fieldValue();if(fields[data.field])fields[data.field].value=data.value;}}
 });
 function hint(node){
  if(!editHint)return;
  if(active||!origin||!node||!Object.hasOwn(fields,node.dataset.inlineField)){editHint.hidden=true;return;}
  const rect=node.getBoundingClientRect();editHint.hidden=false;editHint.style.left=Math.max(8,Math.min(innerWidth-100,rect.left))+'px';editHint.style.top=Math.max(8,Math.min(innerHeight-32,rect.top-28))+'px';
 }
 document.addEventListener('pointerover',event=>hint(event.target.closest('[data-inline-field]')));
 document.addEventListener('pointerout',event=>{if(!event.relatedTarget||!event.target.closest('[data-inline-field]')?.contains(event.relatedTarget))hint(null);});
 document.addEventListener('focusin',event=>hint(event.target.closest('[data-inline-field]')));
 document.addEventListener('focusout',()=>hint(null));
 document.addEventListener('scroll',()=>hint(null),true);
 document.addEventListener('click',event=>{
  if(event.target.closest('[data-coop-dialog]'))return;
  if(!origin)return;
  if(event.target.closest('#hero.home-photo-crop')&&!event.target.closest('button,a,input,select,label,.home-inline-section-actions')){event.preventDefault();event.stopImmediatePropagation();return;}
  const control=event.target.closest('[data-inline-control]');if(control){event.preventDefault();event.stopImmediatePropagation();const area=control.dataset.inlineArea,kind=control.dataset.inlineControl;if(kind==='banner')bannerMenu();else if(kind==='certifications'){if(finish())send({type:'coop-home-preview-area',area:'certifications'});}else if(kind==='section')sectionControls(area);else if(kind==='list'&&area==='about')begin('aboutList',document.querySelector(targets.aboutList));else if(area==='about'&&['aboutTitle','aboutSubtitle','aboutContent'].includes(kind))begin(kind,document.querySelector(targets[kind]));else{if(!finish())return;send({type:'coop-home-inline-control',area,kind,scope:area==='hero'?mobile?.slideId||'':''});}return;}
  // Let each toolbar button receive its own click before stopping bubbling.
  if(event.target.closest('.home-inline-toolbar,.home-inline-section-menu'))return;
  const button=event.target.closest('#public-hero-cta,#public-impact-cta');
  const photo=event.target.closest('#about-img-src,#public-impact-image,.hero-mobile-image');
  const heroPhoto=event.target.closest('#hero')&&!event.target.closest('[data-inline-field],#public-hero-title,#public-hero-subtitle,#public-hero-certifications,a,button,input,select,label,.hero-banner-controls');
  if(button||photo||heroPhoto){event.preventDefault();event.stopImmediatePropagation();if(!finish())return;const area=button?.id==='public-impact-cta'||photo?.id==='public-impact-image'?'impact':photo?.id==='about-img-src'?'about':'hero',key=area==='hero'?'heroTitle':area==='impact'?'impactTitle':'aboutTitle';if(!fields[key])return;send({type:'coop-home-inline-control',area,kind:button?'button':'image',scope:area==='hero'?mobile?.slideId||'':''});return;}
  let node=event.target.closest('[data-inline-field]');
  if(!node){const found=Object.entries(targets).find(([,selector])=>event.target.closest(selector));if(found){requested=found[0];send({type:'coop-home-preview-area',area:requested.startsWith('about')?'about':requested.startsWith('activity')?'activities':requested.startsWith('impact')?'impact':requested.startsWith('contact')?'contact':'hero'});}finish();return;}
  if(active?.node!==node)event.preventDefault();event.stopImmediatePropagation();begin(node.dataset.inlineField,node);
 },true);
 document.addEventListener('beforeinput',event=>{if(active?.node.contains(event.target)){active.beforeSelection=bookmark();if(['historyUndo','historyRedo'].includes(event.inputType)){event.preventDefault();command(event.inputType==='historyUndo'?'undo':'redo');}}},true);
 document.addEventListener('input',event=>{if(active?.node.contains(event.target)){remember(true);transmit();showToolbar();}},true);
 document.addEventListener('compositionend',()=>{if(active)transmit();});
 document.addEventListener('selectionchange',()=>{if(active)showToolbar();});
 document.addEventListener('scroll',()=>{if(active)showToolbar();},true);
 document.addEventListener('contextmenu',event=>{if(active?.node.contains(event.target)){event.preventDefault();showToolbar();}});
 document.addEventListener('keydown',event=>{
  if(event.target.closest('[data-coop-dialog]'))return;
  if(active?.kind==='plain'&&event.key==='Enter'&&root.CoopTextStyles){event.preventDefault();const sel=root.getSelection();if(sel.rangeCount&&active.node.contains(sel.anchorNode)){remember();const range=sel.getRangeAt(0);range.deleteContents();const n=document.createTextNode('\n');range.insertNode(n);active.node.querySelectorAll('[data-inline-caret]').forEach(b=>b.remove());if(fieldValue().endsWith('\n')){const caret=document.createElement('br');caret.dataset.inlineCaret='';active.node.append(caret);}range.setStart(n,n.length);range.collapse(true);sel.removeAllRanges();sel.addRange(range);transmit();}return;}
  if(!origin)return;if(event.key==='Escape'){if(active){event.preventDefault();finish(true);}sectionMenu.hidden=true;if(crop)endCrop({pointerId:crop.pointerId},true);document.getElementById('hero')?.classList.remove('home-photo-crop');announce('');}
  if(event.key==='Enter'&&!active&&event.target.dataset.inlineField){event.preventDefault();if(['heroButton','impactButton'].includes(event.target.dataset.inlineField))event.target.closest('a')?.click();else begin(event.target.dataset.inlineField,event.target);}
  if(active&&(event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'){event.preventDefault();command(event.shiftKey?'redo':'undo');}
 });
 document.addEventListener('paste',event=>{
  if(!active?.node.contains(event.target))return;event.preventDefault();const text=event.clipboardData?.getData('text/plain')||'',sel=root.getSelection();
  if(!sel.rangeCount)return;const range=sel.getRangeAt(0);if(!active.node.contains(range.commonAncestorContainer))return;
  const rich=active.key==='aboutContent'&&hcrecAboutEditing()&&root.CoopHcrecAbout;
  const newsLines=active.key==='activityContent'&&/[\r\n]/.test(text);
  const insert=rich?rich.pasteFragment(event.clipboardData?.getData('text/html')||'',text):newsLines?activityLines(text):document.createTextNode(text);
  if(rich||newsLines){
   const specimen=active.node.cloneNode(false),selection=range.cloneContents();specimen.append(insert.cloneNode(true));
   const limit=(root.CoopTextStyles?.sourceHtml(active.node)||active.node.innerHTML).length;
   const deleted=document.createElement('div');deleted.append(selection);
   if(!insert.lastChild)return;
   if(limit+specimen.innerHTML.length-deleted.innerHTML.length>active.maxLength){announce('입력할 수 있는 길이를 초과했습니다.');return;}
  }
  const last=rich||newsLines?insert.lastChild:insert;
  const start=range.startContainer;
  const block=(start.nodeType===1?start:start.parentElement)?.closest('p,h2,h3');
  const split=rich&&block&&active.node.contains(block)&&block!==active.node&&block.contains(range.endContainer)
     &&Array.from(insert.children).some(n=>['P','H2','H3','UL','OL','BLOCKQUOTE'].includes(n.tagName));
  remember();range.deleteContents();
  if(split){
   const rest=document.createRange();rest.selectNodeContents(block);rest.setStart(range.startContainer,range.startOffset);
   const trailing=block.cloneNode(false);trailing.append(rest.extractContents());
   block.after(insert);if(trailing.textContent||trailing.children.length)last.after(trailing);
   if(!block.textContent&&!block.children.length)block.remove();
  }else range.insertNode(insert);
  range.setStartAfter(last);range.collapse(true);sel.removeAllRanges();sel.addRange(range);transmit();
 });
 document.addEventListener('drop',event=>{if(active?.node.contains(event.target))event.preventDefault();});
 root.CoopSiteInline=Object.freeze({defer(settings){if(!active)return false;pending=settings;root.CoopHomeDisplay?.apply(settings,settings.mobile_editor?.slideIndex||0);return true;},refresh,finish,isEditing(area){return !!active&&active.key.toLowerCase().startsWith(area==='activities'?'activity':area);}});
 const style=document.createElement('style');style.textContent='.home-inline-editable{cursor:text!important}.home-inline-editable:hover{outline:2px dashed #22c55e;outline-offset:5px}.home-inline-active{outline:2px solid #22c55e!important;min-height:1.5em;white-space:pre-wrap}.home-inline-toolbar,.home-inline-section-menu{position:fixed;z-index:100000;display:flex;flex-wrap:wrap;gap:4px;max-width:calc(100vw - 16px);padding:8px;background:#fff;color:#18322b;border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 8px 30px #0003;font:14px/1.5 Pretendard,sans-serif;word-break:keep-all}.home-inline-toolbar button,.home-inline-section-menu button,.home-inline-section-actions button{background:#fff;color:#18322b;border:1px solid #d3ded9;border-radius:6px;padding:6px 10px;font:inherit}.home-inline-section-actions{position:absolute;right:16px;top:16px;z-index:1000;display:flex;gap:5px;font:14px/1.5 Pretendard,sans-serif}section:has(>.home-inline-section-actions){position:relative}.home-inline-status{position:fixed;bottom:12px;left:12px;z-index:100001;background:#fff;color:#9f1239;padding:12px;border:1px solid #fda4af;border-radius:8px}.home-inline-toolbar[hidden],.home-inline-section-menu[hidden],.home-inline-status[hidden]{display:none!important}';document.head.append(style);
 const compactStyle=document.createElement('style');compactStyle.textContent='.home-inline-toolbar{width:fit-content;max-width:min(680px,calc(100vw - 16px));align-items:center}.home-inline-toolbar select{display:inline-block;width:auto!important;min-width:100px!important;max-width:150px;margin:0!important;padding:5px 24px 5px 8px!important;font:inherit;height:34px}.home-inline-toolbar [hidden]{display:none!important}.home-inline-active:not(.home-inline-plain){white-space:normal}';document.head.append(compactStyle);
 const hintStyle=document.createElement('style');hintStyle.textContent='.home-inline-edit-hint{position:fixed;z-index:99999;pointer-events:none;padding:3px 9px;border-radius:6px;background:#166c50;color:#fff;font:14px/1.5 Pretendard,sans-serif;word-break:keep-all}.home-inline-edit-hint[hidden]{display:none!important}.home-inline-editable:focus-visible:not(.home-inline-active){outline:2px dashed #22c55e;outline-offset:5px}';document.head.append(hintStyle);
 const mobileStyle=document.createElement('style');mobileStyle.textContent='.home-inline-section-actions{right:8px;top:8px;gap:3px;max-width:calc(100% - 16px);flex-wrap:wrap}.home-inline-section-actions button{padding:5px 7px;font-size:12px;background:#fff;color:#174733}.home-inline-section-menu label{display:flex;align-items:center;gap:5px;width:100%;padding:4px}.home-inline-toolbar{max-height:190px;overflow:auto}.home-inline-toolbar [data-mobile-format]{min-width:65px!important;max-width:100px}.home-photo-crop{cursor:grab!important;touch-action:none}.home-photo-crop:active{cursor:grabbing!important}'
  +'@media(max-width:767.98px){#hero:has(>.home-inline-section-actions){flex-direction:column;gap:8px}#hero>.home-inline-section-actions{position:relative;inset:auto;align-self:flex-end;margin:0 8px;justify-content:flex-end}}';document.head.append(mobileStyle);
})(window);
