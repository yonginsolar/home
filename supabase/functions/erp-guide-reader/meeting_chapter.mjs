// New chapter 7 wording applied after loading the existing private guide.
export function withMeetingChapter(chapters) {
  const chapter=chapters.ch7;
  const intro=chapter.sections.find(section=>section.id==='ch7-intro');
  const overview=chapter.sections.find(section=>section.id==='ch7-1');
  const list=overview.blocks.find(block=>block.type==='list'&&block.ordered);
  const notices=[
    ["소집 공문 결재·소집 공고","저장한 안건은 **소집 공문 결재** 탭에서 불러와 상신합니다. 정기총회는 **감사보고서** 다음, 이사회와 임시총회는 **안건** 다음입니다. 회의자료나 총회 자료집을 먼저 확정할 필요는 없습니다. 결재 후 **소집 공고** 탭에서 공문을 게시합니다."],
    ["회의자료·총회 자료집 및 진행 시나리오","**소집 공고** 뒤 이사회는 **회의자료**, 총회는 **총회 자료집** 탭에서 자료를 처음 만들거나 본문·별첨을 보완하고 확정합니다. 이미 확정된 공문의 안건 제목·목록을 바꾸려면 별도 변경 소집 공문 절차를 따릅니다. 이사회는 같은 화면의 **의장용 시나리오**와 **실무자용 시나리오**, 총회는 **총회 진행 시나리오**에서 생성·편집·저장·출력합니다."]
  ];
  if(list.items.length!==6||chapter.quick.steps.length!==6)throw Error('Unexpected chapter 7 card structure');
  const labels=notices.map(([label])=>'**'+label+'**');
  const items=list.items.map((item,i)=>i===2||i===3?{
    ...item,text:labels[i-2],children:item.children.map((block,n)=>n===0?{...block,text:notices[i-2][1]}:block)
  }:item);
  const lead="`회의·문서 → 회의 진행 → 대상 회의 선택`에서 회의를 엽니다.\n\n**이사회:** 1. 기본정보 → 2. 안건 → 3. 소집 공문 결재 → 4. 소집 공고 → 5. 회의자료(이사회 회의자료 · 의장용 시나리오 · 실무자용 시나리오) → 6. 회의 결과·의사록 → 7. 서명 → 8. 의사록 공개\n\n**총회:** 1. 기본정보 → 2. 안건 → (정기: 3. 감사보고서) → 소집 공문 결재 → 소집 공고 → 총회 자료집(진행 시나리오 포함) → 회의 결과·의사록 → 서명 → 의사록 공개 → 의결 후 할 일";
  return {...chapters,ch7:{
    ...chapter,quick:{...chapter.quick,steps:chapter.quick.steps.map((item,i)=>i===2||i===3?labels[i-2]:item)},
    sections:chapter.sections.map(section=>section===intro?{
      ...section,blocks:lead.split('\n\n').map(text=>({type:'paragraph',text}))
    }:section===overview?{...section,blocks:section.blocks.map(block=>block===list?{...list,items}:block)}:section)
  }};
}
