/* Version: v1.6.1 | School benefits and candidate stands; Hyeonam is a public school. */
(() => {
  'use strict';
  const common = {
    facilityName: '', facilityType: 'public', regionFull: '용인시', regionShort: '용인',
    siteAddress: '', siteOverlayLabel: '신규 설치 검토 대상지',
    siteFeatureLines: '', siteCheckLines: '대상지 주소·소유 및 관리 주체\n설치 가능 면적·차량과 보행 동선\n의무 적용 여부·기존 설비·계통 여건',
    siteProposalNote: '', mandatoryKnown: false, mandatoryKw: '', noMandatory: false, voluntaryBaseKw: '',
    existingInstallationKnown: false, hasExistingInstallation: false, existingKw: '',
    expandedMinKw: '', expandedKw: '', keepNamsaOverlay: false, useSamplePhoto: false,
    schoolPublicProgramStatus: 'checking', schoolPublicProgramKw: '', schoolInstallArea: 'both', schoolOtherArea: '', schoolOwnership: 'unknown'
  };
  const schoolDefaults = {
    facilityType: 'school', noMandatory: true, schoolInstallArea: 'roof,parking,stands',
    siteFeatureLines: '학생·교직원의 안전과 교육활동을 우선하는 배치 검토\n옥상·주차장·운동장 스탠드 등 활용 후보 공간 검토\n기존 설비와 향후 시설계획을 반영한 배치 검토',
    siteCheckLines: '학교의 소유·관리 및 부지 사용 절차\n기존·계획 설비의 위치와 실제 사용 가능 구역\n구조·방수·관람석 안전과 통학·보행·소방 동선\n별도 계량·한전 계통 여건',
    siteProposalNote: ''
  };
  const items = [
    { id: 'mohyeon', name: '모현 다목적복지관', mandatoryKw: '118',
      siteFeatureLines: '복지관 이용자의 주차 편의와 그늘 확보를 함께 검토\n주차공간의 햇빛발전소 조성 검토',
      siteProposalNote: '제공받은 의무용량은 118kW입니다. 복지관 이용자의 보행·승하차 동선과 그늘 확보를 함께 고려해 설치 범위를 검토할 것을 제안합니다.' },
    { id: 'giheung', name: '기흥 습지공원', mandatoryKw: '110',
      siteFeatureLines: '공원 이용자의 주차 편의와 그늘 확보를 함께 검토\n공원 경관·생태환경과 보행 동선을 고려한 배치 검토',
      siteProposalNote: '제공받은 의무용량은 110kW입니다. 공원 경관과 생태환경에 미치는 영향을 확인하면서 이용자에게 그늘을 제공하는 배치를 검토할 것을 제안합니다.' },
    { id: 'yubang2', name: '유방동 제2공영주차장', mandatoryKw: '103',
      siteFeatureLines: '제2공영주차장과 제1공영주차장의 연계 사업 검토\n두 주차장의 이용 동선과 그늘 확보를 함께 검토',
      siteProposalNote: '제2공영주차장의 의무용량은 제공받은 자료 기준 103kW입니다. 제1공영주차장도 함께 조사해 설계·시공·유지관리를 연계하는 방안을 제안합니다. 제1공영주차장의 용량은 별도로 확인하며, 103kW를 두 곳의 합산 의무량으로 보지는 않습니다.' },
    ...['현암고등학교', '흥덕고등학교', '홍천고등학교', '지곡초등학교'].map((name, index) => ({
      id: ['hyeonam', 'heungdeok', 'hongcheon', 'jigok'][index], name, ...schoolDefaults,
      schoolOwnership: index === 0 ? 'public' : 'unknown'
    }))
  ].map((item) => Object.freeze({ id: item.id, name: item.name, fields: Object.freeze({
    ...common, ...item, facilityName: item.name, mandatoryKnown: Boolean(item.mandatoryKw)
  }) }));
  // Only an untouched preset follows the capacity control. Custom text stays literal.
  function capacityNote(fields) {
    const item = items.find(({ fields: f }) => f.mandatoryKw && f.facilityName === fields.facilityName);
    if (!item || fields.facilityType !== 'public') return null;
    const { mandatoryKw, siteProposalNote } = item.fields;
    const amount = fields.noMandatory || !fields.mandatoryKnown ? '' : String(fields.mandatoryKw || '').trim();
    if (amount && Number.isFinite(Number(amount)) && Number(amount) >= 0) {
      return siteProposalNote.replaceAll(mandatoryKw + 'kW', Number(amount) + 'kW');
    }
    return item.id === 'yubang2'
      ? '제1공영주차장도 함께 조사해 설계·시공·유지관리를 연계하는 방안을 제안합니다. 제1공영주차장의 용량은 별도로 확인합니다.'
      : siteProposalNote.slice(siteProposalNote.indexOf('. ') + 2);
  }
  const api = Object.freeze({
    capacityNote,
    items: Object.freeze(items),
    blank: (facilityType = 'public') => facilityType === 'school' ? ({ ...common, ...schoolDefaults }) : ({ ...common })
  });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.ProposalPresets = api;
})();
