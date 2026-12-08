const ESCAPES={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const escape=(value)=>String(value??'').replace(/[&<>"']/g,c=>ESCAPES[c]);
const clean=(value)=>String(value??'').replace(/[\u00a0\u200b\ufeff]/g,' ').trim();
const AGENDA_LABELS={REPORT:'보고',DECISION:'의결',DISCUSSION:'토의',OTHER:'기타'};
const LEGACY_NOTES=new Map([
  ['준비 메모','비공개 준비 메모'],['비공개 준비 메모','비공개 준비 메모'],
  ['진행 참고','진행 참고'],['비공개 안건 메모','비공개 안건 메모'],['안건 메모','안건 메모']
]);
const SCENARIO_ANNEXES='.board-text-annex,.board-pdf-annex,.board-rule-annex,.chapter-pdf-attachment';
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

export function boardScenarioPrintNotes(meeting,agendas=[],legacyHtml='',doc=document) {
  if(meeting?.meeting_type!=='BOARD')return [];
  const sections=new Map(),counts={};
  const append=(heading,label,text)=>{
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
  if(legacyHtml){
    const template=readScenarioPrintBody(legacyHtml,doc);
    for(const {heading,label,text} of parseLegacyScenarioMemos(template,doc)){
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
  return `<section class="board-scenario-print-notes" aria-label="진행 참고 메모"><h1>진행 참고 메모</h1>${sections.map(({heading,notes})=>
    `<section class="board-scenario-note"><h2>${escape(heading)}</h2>${notes.map(({label,text})=>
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
