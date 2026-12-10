const ESCAPES={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const escape=(value)=>String(value??'').replace(/[&<>"']/g,c=>ESCAPES[c]);
const clean=(value)=>String(value??'').replace(/[\u00a0\u200b\ufeff]/g,' ').trim();
const AGENDA_LABELS={REPORT:'보고',DECISION:'의결',DISCUSSION:'토의',OTHER:'기타'};
const LEGACY_NOTES=new Map([
  ['준비 메모','비공개 준비 메모'],['비공개 준비 메모','비공개 준비 메모'],
  ['진행 참고','진행 참고'],['비공개 안건 메모','비공개 안건 메모'],['안건 메모','안건 메모']
]);
const SCENARIO_ANNEXES='.board-text-annex,.board-pdf-annex,.board-rule-annex,.board-general-annex,.chapter-pdf-attachment,[data-board-annex="true"],[data-board-annex=""],[data-board-pdf-id],[data-pdf-attachment-id]';
const noteKey=(value)=>clean(value).replace(/\s+/gu,' ');

export function hasBoardScenarioBody(row, doc=document) {
  const html=String(row?.content_html??'').trim();
  if(!html)return false;
  if(!html.includes('<'))return !!clean(html);
  const template=doc.createElement('template');template.innerHTML=html;
  template.content.querySelectorAll('script,style,template').forEach(node=>node.remove());
  return !!clean(template.content.textContent)||!!template.content.querySelector('img,table,hr');
}

// The historic practical draft is a read fallback, never the write target.
export function chooseBoardScenario(current,legacy,{ownDraft=false,doc=document}={}) {
  if(ownDraft||hasBoardScenarioBody(current,doc))return {row:current,fromLegacy:false};
  if(hasBoardScenarioBody(legacy,doc))return {row:legacy,fromLegacy:true};
  return {row:current,fromLegacy:false};
}

export const unifiedScenarioTitle=(title)=>String(title??'').replace(/(?:의장용|실무자용|사무국장용)\s+(진행\s+시나리오)\s*$/u,'$1');

export function scenarioBodyForDisplay(html,doc=document) {
  if(!/(?:의장용|실무자용|사무국장용)\s+진행\s+시나리오/u.test(html))return html;
  const template=doc.createElement('template');template.innerHTML=html;
  const heading=template.content.querySelector('.board-scenario > h1');
  if(heading&&!heading.children.length)heading.textContent=unifiedScenarioTitle(heading.textContent);
  return template.innerHTML;
}

// Read the leading label, not words mentioned in the speech. Older saved
// scenarios already use this structure and do not need to be regenerated.
export function markScenarioSpeakers(root,facilitatorName='') {
  const name=value=>noteKey(value).replace(/\s*[:：]$/u,'');
  const facilitator=name(facilitatorName);
  for(const speech of root.querySelectorAll('p.speaker,[data-scenario-speaker]')){
    const first=speech.matches('p.speaker')?speech.firstElementChild:null;
    let label=first?.matches('strong,b')?name(first.textContent):'';
    for(let prefix=first?.previousSibling;label&&prefix;prefix=prefix.previousSibling){
      if(prefix.nodeType===3&&clean(prefix.textContent))label='';
    }
    const chair=/^의장(?=$|[\s(（:：])/u.test(label);
    const office=/^(?:사무국장|사무국)(?=$|[\s(（:：])/u.test(label)
      || (label&&label===facilitator&&!/^사회자(?=$|[\s(（:：])/u.test(label));
    const role=chair?'chair':office?'secretariat':'';
    if(role){if(speech.dataset.scenarioSpeaker!==role)speech.dataset.scenarioSpeaker=role;}
    else speech.removeAttribute('data-scenario-speaker');
  }
}

export const scenarioSpeakerCss=`
  :is(#documentEditor,#meetingPrintBody)[data-scenario-reading] p.speaker[data-scenario-speaker]{
    color:var(--speech-ink);background:var(--speech-tint);
    border-inline-start-color:var(--speech-rule);border-inline-start-width:var(--speech-rule-width);
    overflow-wrap:anywhere;
  }
  :is(#documentEditor,#meetingPrintBody)[data-scenario-reading] p.speaker[data-scenario-speaker="chair"]{
    --speech-ink:#172f54;--speech-tint:#eef3fa;--speech-rule:#2c5389;--speech-rule-width:5px;
    --speech-label-size:19px;--speech-label-weight:800;
  }
  :is(#documentEditor,#meetingPrintBody)[data-scenario-reading] p.speaker[data-scenario-speaker="secretariat"]{
    --speech-ink:#174c3f;--speech-tint:#eff7f3;--speech-rule:#387864;--speech-rule-width:3px;
    --speech-label-size:16px;--speech-label-weight:700;
  }
  :is(#documentEditor,#meetingPrintBody)[data-scenario-reading] p.speaker[data-scenario-speaker]>:is(strong,b):first-child{
    margin-inline-end:.3em;font-size:var(--speech-label-size);font-weight:var(--speech-label-weight);line-height:1.2;
  }
  @media print{
    #meetingPrintBody[data-scenario-reading] p.speaker[data-scenario-speaker="chair"]{--speech-label-size:14pt;--speech-rule-width:3pt}
    #meetingPrintBody[data-scenario-reading] p.speaker[data-scenario-speaker="secretariat"]{--speech-label-size:11.5pt;--speech-rule-width:1.5pt}
  }
`;

function legacyScenarioMemoLabel(node) {
  const first=node.firstElementChild;
  if(!first?.matches('strong'))return '';
  for(let prefix=first.previousSibling;prefix;prefix=prefix.previousSibling){
    if(clean(prefix.textContent))return '';
  }
  return LEGACY_NOTES.get(noteKey(first.textContent).replace(/\s*[:：]$/u,''))||'';
}

function readScenarioPrintBody(html,doc) {
  const template=doc.createElement('template');template.innerHTML=html;
  template.content.querySelectorAll(`${SCENARIO_ANNEXES},.board-scenario-print-notes`).forEach(node=>node.remove());
  return template;
}

function parseLegacyScenarioMemos(template,doc) {
  let agendaHeading='';
  const memos=[];
  for(const node of template.content.querySelectorAll('h1,h2,p.action')){
    if(node.matches('h1')){agendaHeading='';continue;}
    if(node.matches('h2')){
      const heading=noteKey(node.textContent);
      const agenda=/^\[?(보고|의결|토의|기타)\s+제\s*(\d+)\s*호\s*[:：·]\s*(.*?)\]?$/u.exec(heading);
      agendaHeading=agenda?`${agenda[1]} 제${Number(agenda[2])}호${agenda[3]?' · '+agenda[3]:''}`:'';
      continue;
    }
    const label=legacyScenarioMemoLabel(node);
    if(!label)continue;
    const note=node.cloneNode(true);
    note.firstElementChild.remove();
    note.querySelectorAll('script,style,template').forEach(block=>block.remove());
    note.querySelectorAll('br').forEach(br=>br.replaceWith(doc.createTextNode('\n')));
    const text=clean(note.textContent).replace(/^[:：]\s*/u,'');
    const heading=label==='비공개 준비 메모'?label:agendaHeading||'이전 시나리오 메모';
    memos.push({node,heading,label:heading===label?'':label,text});
  }
  return memos;
}

// Omit legacy notes and all meeting annexes only in the printable copy.
// The saved source still supplies any notes that no longer exist in fields.
export function scenarioBodyForPrint(html,doc=document) {
  const template=readScenarioPrintBody(html,doc);
  parseLegacyScenarioMemos(template,doc).forEach(({node})=>node.remove());
  return template.innerHTML;
}

// Compare exact printed text, not agenda numbers, names, or keywords such as
// '규정'. If a memo has both a copied passage and a real cue, keep the cue.
function printedNoteCopies(printedScenario, materialsHtml, doc) {
  const copies=new Set(), groups=[];
  const blocks='p,li,td,th,h1,h2,h3,h4,h5,h6,blockquote,pre';
  const add=root=>{
    const pieces=[...root.querySelectorAll(blocks)].map(node=>noteKey(node.textContent)).filter(Boolean);
    for(const piece of pieces)copies.add(piece);
    for(const whole of [noteKey(root.textContent),pieces.join(' ')])if(whole){copies.add(whole);groups.push(` ${whole} `);}
  };
  if(printedScenario)add(printedScenario.content);
  if(materialsHtml){
    const template=doc.createElement('template');template.innerHTML=materialsHtml;
    template.content.querySelectorAll('script,style,template,.board-scenario-print-notes').forEach(node=>node.remove());
    add(template.content);
    for(const annex of template.content.querySelectorAll(SCENARIO_ANNEXES))add(annex.querySelector('.board-annex-body')||annex);
  }
  return (value, whole=false)=>{
    const key=noteKey(value);
    return !!key&&(whole&&copies.has(key)||key.length>=18&&(copies.has(key)||groups.some(group=>group.includes(` ${key} `))));
  };
}

export function boardScenarioPrintNotes(meeting,agendas=[],legacyHtml='',doc=document,{materialsHtml=''}={}) {
  if(meeting?.meeting_type!=='BOARD')return [];
  const printedScenario=legacyHtml?readScenarioPrintBody(legacyHtml,doc):null;
  const oldMemos=printedScenario?parseLegacyScenarioMemos(printedScenario,doc):[];
  oldMemos.forEach(({node})=>node.remove());
  if(!clean(meeting.private_notes)&&!agendas.some(agenda=>clean(agenda.private_notes)||clean(agenda.scenario_notes))
    &&!oldMemos.some(memo=>memo.text))return [];
  const isPrinted=printedNoteCopies(printedScenario,materialsHtml,doc);
  const sections=new Map(),counts={};
  const append=(heading,label,text)=>{
    const titleOnly=value=>noteKey(value).replace(/[\[\]·:：]/gu,' ').replace(/\s+/gu,' ').trim();
    const plainTitle=heading.replace(/^(?:보고|의결|토의|기타)\s+제\d+호\s*·\s*/u,'');
    const sameTitle=line=>heading!=='이전 시나리오 메모'&&[titleOnly(heading),titleOnly(plainTitle)].includes(titleOnly(line));
    if(sameTitle(text)||isPrinted(text,true))return;
    text=clean(text.split(/\r?\n/u).filter(line=>!sameTitle(line)&&!isPrinted(line)).join('\n'));
    const key=noteKey(text);
    if(!key)return;
    const sectionKey=noteKey(heading);
    if(!sections.has(sectionKey))sections.set(sectionKey,{heading,notes:[]});
    const section=sections.get(sectionKey);
    if(!section.notes.some(note=>noteKey(note.text)===key))section.notes.push({label,text});
  };
  append('비공개 준비 메모','',clean(meeting.private_notes));
  for(const agenda of agendas){
    const kind=Object.hasOwn(AGENDA_LABELS,agenda.agenda_kind)?agenda.agenda_kind:'OTHER';
    const number=counts[kind]=(counts[kind]||0)+1;
    const heading=`${AGENDA_LABELS[kind]} 제${number}호${clean(agenda.title)?' · '+clean(agenda.title):''}`;
    append(heading,'비공개 안건 메모',clean(agenda.private_notes));
    append(heading,'진행 참고',clean(agenda.scenario_notes));
  }
  if(oldMemos.length){
    for(const {heading,label,text} of oldMemos){
      // If formatting hid the original agenda heading, don't duplicate a
      // literal field note. Do keep the same text on two identified agendas.
      if(heading==='이전 시나리오 메모'&&[...sections.values()].some(section=>
        section.notes.some(note=>note.label===label&&noteKey(note.text)===noteKey(text))))continue;
      append(heading,label,text);
    }
  }
  return [...sections.values()];
}

export function scenarioNotesPrintHtml(sections) {
  if(!sections?.length)return '';
  // The agenda title was already printed in the scenario; the reference number locates the memo.
  const reference=heading=>heading.replace(/^((?:보고|의결|토의|기타)\s+제\d+호)\s*·\s*.+$/u,'$1');
  return `<section class="board-scenario-print-notes" aria-label="진행 참고 메모"><h1>진행 참고 메모</h1>${sections.map(({heading,notes})=>
    `<section class="board-scenario-note"><h2>${escape(reference(heading))}</h2>${notes.map(({label,text})=>
      `<div class="board-scenario-note-entry">${label?`<h3>${escape(label)}</h3>`:''}<p>${escape(text)}</p></div>`).join('')}</section>`).join('')}</section>`;
}

export const boardScenarioNotesPrintCss=`
  .board-scenario-print-notes{break-before:page;page-break-before:always}
  .board-scenario-note{margin:0 0 14pt}
  .board-scenario-note h2{margin:8pt 0 5pt;padding:5pt 8pt;background:#f4f7f5;border-left:2pt solid #1b4d3e;break-after:avoid}
  .board-scenario-note-entry{margin:0 0 7pt;padding-inline:8pt}
  .board-scenario-note-entry h3{margin:0 0 3pt;break-after:avoid}
  .board-scenario-note-entry p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
`;
