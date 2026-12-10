import { MeetingPackageService } from './MeetingPackageService.js?v=1.9.4';
import { MinutesService } from './MinutesService.js?v=1.0.69';
import { buildAssemblyMaterials } from './meeting_templates_v1_11.js';
import { assemblyDecisionTypes } from './assembly_agenda_controls_v1.js';

// The notice compiler uses the saved booklet's protected bill headings. Only
// initialize a missing draft through the existing fenced document-edit path.
export async function prepareAssemblyNoticeDraft({client,packageId,coopId,userId,coopName,current}) {
  const type='MATERIALS',owner={packageId,coopId,userId};
  const edits=MeetingPackageService.documentEdits;
  const read=work=>window.ERPReadDeadline.run(signal=>{
    if(!current())throw new DOMException('회의 화면이 바뀌었습니다.','AbortError');
    return work(signal);
  });
  const packet=await read(signal=>MeetingPackageService.getPackage(packageId,{section:'notice-draft',signal}));
  if(!current())return;
  if(packet.error)throw packet.error;
  const row=packet.data?.package;
  if(row?.id!==packageId||row.coop_id!==coopId||row.meeting_type!=='GENERAL_ASSEMBLY'
     ||['FINAL','CANCELLED'].includes(row.status))throw Error('저장한 총회와 안건을 확인해 주세요.');
  const hasDraft=docs=>docs.some(doc=>doc.document_type===type&&doc.content_html?.trim());
  // Replay an uncertain response through the same local request key.
  const pending=edits.hasPending(owner);
  if(!pending&&hasDraft(packet.data.documents))return;
  const [officials,company,source]=await read(signal=>Promise.all([
    MinutesService.getOfficials({strict:true,signal}), MinutesService.getCompanyInfo(),
    row.assembly_kind==='EXTRAORDINARY'?{}:window.ERPReadDeadline.query(
      client.rpc('get_assembly_agenda_context',{p_package:packageId,p_sent_on:null}),signal)
  ]));
  if(!current())return;
  if(company.error||source.error)throw company.error||source.error;
  const types=row.assembly_booklet_data?.assembly_agenda_types||{};
  const agendas=packet.data.agendas.map(a=>({...a,assembly_decision_type:Object.hasOwn(assemblyDecisionTypes,types[a.id])?types[a.id]:''}));
  const html=buildAssemblyMaterials({row,agendas,coopName,officials,company:company.data||{},sourceContext:source.data});
  const doc=new DOMParser().parseFromString('<div>'+html+'</div>','text/html');
  doc.querySelectorAll('script,iframe,object,embed,form,input,button,textarea,select,link,meta,base').forEach(n=>n.remove());
  doc.querySelectorAll('*').forEach(n=>[...n.attributes].forEach(({name,value})=>{
    if(/^on|^srcdoc$/i.test(name)||(/^(href|src)$/i.test(name)&&/^javascript:/i.test(value.trim())))n.removeAttribute(name);
  }));
  const content=doc.body.firstElementChild;
  if(!pending&&!content?.querySelector('.meeting-chapter.chapter-bill > h2'))throw Error('공문에 넣을 안건을 먼저 저장해 주세요.');
  const lease=await edits.manage(owner,type,'acquire');
  if(!lease.owned)throw Error('총회 자료집을 다른 화면에서 편집하고 있습니다. 편집이 끝난 뒤 다시 불러와 주세요.');
  try {
    if(!current())return;
    const latest=await read(signal=>MeetingPackageService.getPackageSections(packageId,{section:'notice-draft',includeAgendas:false,signal}));
    if(!current())return;
    if(latest.error)throw latest.error;
    if(!pending&&hasDraft(latest.data.documents))return;
    const existing=latest.data.documents.find(doc=>doc.document_type===type);
    const result=await MeetingPackageService.saveDocuments(packageId,pending?[]:[{
      document_type:type,title:row.title+' 자료집',content_html:content.innerHTML,version:Number(existing?.version||0)+1,
      manually_edited:false
    }],owner);
    if(result.error||!hasDraft(result.data||[]))throw result.error||Error('저장된 의안 제목을 확인하지 못했습니다.');
  } finally {
    if(!edits.hasPending(owner)) {
      // The saved source can be verified while the original lease is returned.
      // A lost release response must not trigger a second save or hide this result.
      void edits.manage(owner,type,'release').catch(()=>{});
    }
  }
}

window.CoopAssemblyNoticeDraft=Object.freeze({prepare:prepareAssemblyNoticeDraft});
