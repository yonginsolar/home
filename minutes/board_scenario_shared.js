const ESCAPES={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const escape=(value)=>String(value??'').replace(/[&<>"']/g,c=>ESCAPES[c]);
const clean=(value)=>String(value??'').replace(/[\u00a0\u200b\ufeff]/g,' ').trim();
const AGENDA_LABELS={REPORT:'보고',DECISION:'의결',DISCUSSION:'토의',OTHER:'기타'};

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

// The old practical template put typed "진행 참고" into the script. Leave
// saved HTML untouched; omit only that legacy paragraph shape on output.
export function scenarioBodyForPrint(html,doc=document) {
  const template=doc.createElement('template');template.innerHTML=html;
  for(const node of template.content.querySelectorAll('.board-scenario > p.action')){
    if(node.firstElementChild?.matches('strong')&&node.firstElementChild.textContent.trim()==='진행 참고')node.remove();
  }
  return template.innerHTML;
}

export function boardScenarioPrintNotes(meeting,agendas=[]) {
  if(meeting?.meeting_type!=='BOARD')return [];
  const sections=[],preparation=clean(meeting.private_notes),counts={};
  if(preparation)sections.push({heading:'비공개 준비 메모',notes:[{label:'',text:preparation}]});
  for(const agenda of agendas){
    const kind=Object.hasOwn(AGENDA_LABELS,agenda.agenda_kind)?agenda.agenda_kind:'OTHER';
    const number=counts[kind]=(counts[kind]||0)+1;
    const notes=[
      {label:'비공개 안건 메모',text:clean(agenda.private_notes)},
      {label:'진행 참고',text:clean(agenda.scenario_notes)}
    ].filter(note=>note.text);
    if(notes.length)sections.push({heading:`${AGENDA_LABELS[kind]} 제${number}호${clean(agenda.title)?' · '+clean(agenda.title):''}`,notes});
  }
  return sections;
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
  .board-scenario-note h2{margin:8pt 0 5pt;padding:5pt 8pt;background:#f4f7f5;border-left:2pt solid #1b4d3e}
  .board-scenario-note-entry{margin:0 0 7pt;padding-inline:8pt}
  .board-scenario-note-entry h3{margin:0 0 3pt}
  .board-scenario-note-entry p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
`;
