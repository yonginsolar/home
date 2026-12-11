export function withHomeBlocksGuide(chapters) {
  const chapter = chapters.ch6;
  if (!chapter) return chapters;
  const note = {
    type: 'paragraph',
    text: '**홈페이지 배치:** `홈페이지 관리 → 화면·소개 → 표시 영역·순서`에서 조합 소개, 최근 소식, 걸어온 길 등 본문 영역의 배치와 공개 여부를 관리합니다. 화성에서는 **우리가 하는 일**도 이 목록에서 관리합니다. **참여 안내**는 조합원·출자금 영역이고, **메인 배너**는 상단 고정입니다. 배너 사진과 문구는 **메인 화면**에서 바꿉니다.',
  };
  const preview = {
    type: 'paragraph',
    text: '**미리보기와 저장:** 숨긴 영역은 미리보기에서만 잠시 보입니다. 추천 배치에서 순서를 바꿔 저장하면 직접 정한 순서가 적용됩니다. 저장 응답이 늦으면 **저장 결과 확인**으로 기존 요청을 먼저 확인합니다.',
  };
  const edits = {
    type: 'paragraph',
    text: '**조합 소개·배너 동시 편집:** 조합 소개는 수정한 항목만, 슬라이드 배너는 수정한 슬라이드의 항목만 저장합니다. 같은 항목을 다른 창에서 바꿨다면 최신 저장값을 먼저 비교하며, 작성한 내용과 선택한 사진은 그대로 남습니다. 슬라이드 순서·구성이 동시에 달라진 경우 최신 구성을 먼저 확인하세요.',
  };
  return {
    ...chapters,
    ch6: {
      ...chapter,
      keywords: [...new Set([...(chapter.keywords || []), '우리가 하는 일', '표시 영역·순서', '우리 발전 현황', '최근 소식', '햇빛 퀴즈', '투명한 정보 공개', '걸어온 길', '추천 배치', '숨김 미리보기', '저장 결과 확인', '조합 소개 동시 편집', '배너 저장 충돌', '최신 저장값'])],
      sections: chapter.sections.map(section => section.id === 'ch6-1'
        ? {...section, blocks: [...section.blocks, note, preview, edits]} : section),
    },
  };
}
