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
    text: '**조합 소개·배너 동시 편집:** 조합 소개는 수정한 항목만, 배너는 수정한 슬라이드의 항목만 저장합니다. 순서·구성이 충돌하면 최신 순서와 PC·모바일 사진을 확인하고 **최신 순서로 이어서 편집**을 선택하세요. 사진·문구 초안은 남고, 이동·삭제는 새 순서에서 다시 선택합니다. 4장을 넘으면 사용할 사진을 골라 저장합니다.',
  };
  const photos = {
    type: 'paragraph',
    text: '**사진 빼기·되돌리기:** 조합 소개에서 **사진 사용 안 함**을 선택하면 미리보기에는 바로 빠지고, 공개 화면에는 저장 후 반영됩니다. 배너 작업을 되돌려 같은 사진으로 돌아오면 이미 업로드한 파일을 다시 올리지 않고 연결합니다.',
  };
  return {
    ...chapters,
    ch6: {
      ...chapter,
      keywords: [...new Set([...(chapter.keywords || []), '우리가 하는 일', '표시 영역·순서', '우리 발전 현황', '최근 소식', '햇빛 퀴즈', '투명한 정보 공개', '걸어온 길', '추천 배치', '숨김 미리보기', '저장 결과 확인', '조합 소개 동시 편집', '배너 저장 충돌', '최신 저장값', '최신 순서로 이어서 편집', '사진 사용 안 함', '배너 사진 되돌리기'])],
      sections: chapter.sections.map(section => section.id === 'ch6-1'
        ? {...section, blocks: [...section.blocks, note, preview, edits, photos]} : section),
    },
  };
}
