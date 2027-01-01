/*
Version: v1.7.21
Change: Include non-operating expenses and tax in assembly statements and audit totals.
Change: Keep assembly and reporting years consistent in undated drafts.
Change: Align assembly scripts with the booklet's decision types and quorum.
*/

import { assemblyMinutePlan, encodeAssemblyMinutePlan, assemblyVoteRequirement } from './assembly_agenda_controls_v1.js';
import { businessReportMarkup, businessReportSummary } from './meeting_business_report_v1.js';

const seoulYear = new Intl.DateTimeFormat('en-US', { timeZone:'Asia/Seoul', year:'numeric' });

// A draft may be prepared before the year of the meeting. The creation timestamp
// is a last resort for historical numbering only, never a reporting-year choice.
export function meetingCalendarYear(row, history = false) {
  const day = String(row?.meeting_date || '').match(/^((?:19|20)\d{2})-/);
  if (day) return Number(day[1]);
  for (const label of [row?.title, row?.meeting_number]) {
    const match = String(label || '').match(/(?:^|[^\d])((?:19|20)\d{2})(?=\s*년|\s*[-./]\s*\d|\s|$)/);
    if (match) return Number(match[1]);
  }
  if (history) {
    const date = new Date(row?.created_at || '');
    return Number.isFinite(date.getTime()) ? Number(seoulYear.format(date)) : null;
  }
  return Number(seoulYear.format(new Date()));
}

function reportYear(row, sourceContext) {
  return Number(sourceContext?.fiscal_year || sourceContext?.closing?.fiscal_year || row?.fiscal_year)
    || meetingCalendarYear(row) - 1;
}

const safe = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');

const blocks = (value, fallback = '') => {
  const text = String(value || fallback || '').trim();
  return safe(text).replace(/\n/g, '<br>');
};

const dateText = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  return match ? `${match[1]}년 ${Number(match[2])}월 ${Number(match[3])}일` : (safe(value) || '미정');
};

const timeText = (row) => {
  const start = String(row.start_time || '').slice(0, 5);
  const end = String(row.end_time || '').slice(0, 5);
  if (!start) return '시간 미정';
  return end ? `${safe(start)} ~ ${safe(end)}` : safe(start);
};

const dateTimeText = (value) => {
  if (!value) return '서명 시각 미기록';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return safe(value);
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false
  }).format(date);
};

const chapter = (id, title, body, kind = 'body') => `
  <section class="meeting-chapter chapter-${safe(kind)}" data-chapter-id="${safe(id)}" data-chapter-title="${safe(title)}">
    ${body}
  </section>`;

const typeGroups = (agendas) => {
  const groups = { REPORT: [], DECISION: [], DISCUSSION: [], OTHER: [] };
  (agendas || []).forEach((agenda) => (groups[agenda.agenda_kind] || groups.OTHER).push(agenda));
  return groups;
};

const numberedAgenda = (agenda, label, index) => `
  <div class="source-agenda-row" data-board-source-agenda-id="${safe(agenda?.id || '')}">
    <strong>${safe(label)} 제${index + 1}호</strong>
    <span>${safe(agenda?.title || '안건 제목을 입력하세요')}</span>
    ${agenda?.summary ? `<small>${blocks(agenda.summary)}</small>` : ''}
  </div>`;

function boardMeta(row) {
  return `<table class="meeting-meta"><tbody>
    <tr><th>일시</th><td>${dateText(row.meeting_date)} ${timeText(row)}</td></tr>
    <tr><th>장소</th><td>${safe(row.location || '미정')}</td></tr>
  </tbody></table>`;
}

function firstCompanyValue(company, ...keys) {
  for (const key of keys) {
    const value = String(company?.[key] || '').trim();
    if (value) return value;
  }
  return '';
}

function organizationProfile(company, coopName) {
  const profileValue = (...keys) => {
    for (const key of keys) if (Object.hasOwn(company || {},key) && company[key] != null) return String(company[key]).trim();
    return '';
  };
  const contactName = profileValue('company_contact_name', 'contact_name');
  const phone = profileValue('company_contact_phone', 'contact_phone', 'phone');
  const rawContact = firstCompanyValue(company, 'contact', 'company_contact');
  const contact = Object.hasOwn(company || {},'company_contact_name') || Object.hasOwn(company || {},'company_contact_phone')
    ? [contactName, phone].filter(Boolean).join(' · ') : rawContact;
  return {
    name: String(coopName || firstCompanyValue(company, 'company_name', 'orgName') || '협동조합').trim(),
    address: profileValue('company_address', 'address'),
    contact,
    phone,
    email: profileValue('company_contact_email', 'company_email', 'email'),
    homepage: firstCompanyValue(company, 'homepage', 'homepage_url', 'website', 'site_url')
  };
}

function organizationInfo(company, coopName, { includeName = true } = {}) {
  const profile = organizationProfile(company, coopName);
  const rows = [];
  if (includeName && profile.name) rows.push(['조합', profile.name]);
  if (profile.address) rows.push(['주소', profile.address]);
  if (profile.contact) rows.push(['담당', profile.contact]);
  const contactContainsPhone = profile.phone && profile.contact.replace(/\D/g, '').includes(profile.phone.replace(/\D/g, ''));
  if (profile.phone && !contactContainsPhone) rows.push(['전화', profile.phone]);
  if (profile.email) rows.push(['이메일', profile.email]);
  if (profile.homepage) rows.push(['홈페이지', profile.homepage]);
  if (!rows.length) return '';
  return `<dl class="meeting-org-info">${rows.map(([label, value]) => `<div><dt>${safe(label)}</dt><dd>${safe(value)}</dd></div>`).join('')}</dl>`;
}

export function buildBoardMaterials({ row, agendas, coopName }) {
  const groups = typeGroups(agendas);
  const groupBlock = (title, label, rows) => `
    <h2>${safe(title)}</h2>
    ${rows.length ? rows.map((agenda, index) => numberedAgenda(agenda, label, index)).join('') : '<p class="empty-line">등록된 안건이 없습니다.</p>'}`;
  return `<article class="board-one-paper" data-chapter-id="board-materials">
    <h1>${safe(coopName)} ${safe(row.title)} 회의자료</h1>
    ${boardMeta(row)}
    ${groupBlock('1. 보고 안건', '보고', groups.REPORT)}
    ${groupBlock('2. 의결 안건', '의결', groups.DECISION)}
    ${groupBlock('3. 토의 안건', '토의', groups.DISCUSSION)}
    ${groupBlock('4. 기타 안건', '기타', groups.OTHER)}
    <h2>[메모]</h2>
    ${row.document_notes ? `<p>${blocks(row.document_notes)}</p>` : ''}
    <div class="board-memo-space" aria-label="회의 중 메모할 공간">${'<div class="board-memo-line"></div>'.repeat(6)}</div>
  </article>`;
}

// Text only. Generate a fixed set of markup shared by the editor, print and
// the published material reader. Ignore Markdown links, images and raw HTML.
function annexInline(value) {
  return safe(value).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
}
function annexCells(line) {
  if (!line?.startsWith('|') || !line.endsWith('|')) return null;
  const cells=line.slice(1,-1).split('|').map(cell=>cell.trim());
  return cells.length>=2 ? cells : null;
}
export function boardAnnexBodyHtml(body,kind='GENERAL') {
  const lines=String(body||'').replace(/\r\n?|\u2028|\u2029/g,'\n').split('\n').map(line=>line.trim());
  const rule=kind==='RULE', parts=[];
  for(let i=0;i<lines.length;i++) {
    const line=lines[i];
    if(!line){parts.push('<p><br></p>');continue;}
    const head=annexCells(line),sep=head && annexCells(lines[i+1]);
    if(sep && sep.length===head.length && sep.every(v=>/^:?-{3,}:?$/.test(v))
       && annexCells(lines[i+2])?.length===head.length) {
      const row=(cells,tag)=>'<tr>'+cells.map(v=>'<'+tag+'>'+annexInline(v)+'</'+tag+'>').join('')+'</tr>';
      parts.push('<table><thead>',row(head,'th'),'</thead><tbody>');
      i++;
      for(let cells;(cells=annexCells(lines[i+1]))?.length===head.length;i++)parts.push(row(cells,'td'));
      parts.push('</tbody></table>');
      continue;
    }
    const heading=/^(#{1,4})\s+(.+)$/.exec(line);
    if(heading) {
      const tag=heading[1].length>2?'h3':'h2';
      parts.push('<'+tag+'>'+annexInline(heading[2])+'</'+tag+'>');
      continue;
    }
    if(rule && /^제\s*\d+\s*장(?:\s|$)/.test(line))parts.push('<h2 class="board-annex-chapter">'+annexInline(line)+'</h2>');
    else if(rule && /^(?:제\s*\d+\s*절|부\s*칙)(?:\s|$)/.test(line))parts.push('<h2 class="board-annex-section">'+annexInline(line)+'</h2>');
    else {
      const article=rule && /^(제\s*\d+\s*조(?:의\s*\d+)?\s*(?:\([^)]{1,80}\))?)\s*(.*)$/.exec(line);
      if(article)parts.push('<h3 class="board-annex-article">'+annexInline(article[1])+'</h3>');
      if(!article || article[2])parts.push('<p>'+annexInline(article?article[2]:line)+'</p>');
    }
  }
  return parts.join('');
}

export function buildBoardTextAnnex({ title, body, kind = 'GENERAL', number = 1 }) {
  const heading = String(title || '').trim();
  if (!heading || !String(body || '').trim()) throw new Error('별첨 제목과 본문을 입력해 주세요.');
  const rule = kind === 'RULE';
  const content = boardAnnexBodyHtml(body,kind);
  return `<section class="board-text-annex ${rule ? 'board-rule-annex' : 'board-general-annex'}" data-board-annex="true" data-board-annex-number="${Number(number) || 1}">
    <header class="board-annex-heading"><span>별첨 ${Number(number) || 1}</span><h1>${safe(heading)}</h1></header>
    <div class="board-annex-body">${content}</div>
  </section>`;
}

function boardScenarioAgenda(agenda, index, facilitator, includeSecretariat) {
  const number = index + 1;
  const title = safe(agenda.title || '안건 제목을 입력하세요');
  const report = includeSecretariat
    ? `<p class="speaker"><strong>${safe(facilitator)}</strong> ${blocks(agenda.office_report || agenda.proposal_text || agenda.summary, '회의자료의 내용을 설명드리겠습니다.')}</p>`
    : '';
  const legacyVotePhrase = /^원\s*(?:\(수정\)\s*)?안대로\s*가결\s*하도록\s*하겠습니다\.?$/u;
  const defaultVoteQuestion = '말씀 나눈 내용을 바탕으로 의결하겠습니다. 더 논의할 의견이나 이의가 있으십니까?';
  const voteQuestion = legacyVotePhrase.test(String(agenda.decision_draft || '').trim())
    ? defaultVoteQuestion
    : agenda.decision_draft;
  if (agenda.agenda_kind === 'REPORT') {
    return `<h2>[보고 제${number}호: ${title}]</h2>
      <p class="speaker"><strong>의장</strong> 다음은 보고 제${number}호, 「${title}」입니다. 먼저 보고를 듣고, 더 확인할 내용이 있는지 함께 살펴보겠습니다. ${safe(facilitator)}님, 주요 내용과 진행 상황을 말씀해 주세요.</p>
      ${report}
      ${includeSecretariat ? '' : '<p class="action">(사무국장 보고)</p>'}
      <p class="speaker"><strong>의장</strong> 고맙습니다. 보고 내용에 대해 궁금한 점이나 보태실 의견이 있으면 말씀해 주세요.<br><em>(질의응답)</em><br>더 확인할 내용이 없으시면 이 보고는 여기까지 듣고, 다음 순서로 넘어가겠습니다.</p>`;
  }
  const kind = agenda.agenda_kind === 'DISCUSSION' ? '토의' : agenda.agenda_kind === 'OTHER' ? '기타' : '의결';
  const discussionLead = agenda.agenda_kind === 'DECISION'
    ? '오늘 결정할 내용과 검토할 사항을 먼저 듣고 의견을 나누겠습니다.'
    : '현재 상황을 함께 살펴보고, 앞으로 어떻게 추진하면 좋을지 의견을 나누겠습니다.';
  const discussionPrompt = agenda.agenda_kind === 'DECISION'
    ? '설명 고맙습니다. 궁금한 점이나 우려되는 부분이 있으면 편하게 말씀해 주세요.<br>수정 의견이 있으시면 어느 부분을 어떻게 바꾸면 좋을지도 함께 말씀해 주세요. 더 확인할 사항이 있다면 그 내용부터 정리하겠습니다.'
    : '설명 고맙습니다. 어떤 방향이 좋을지 편하게 의견을 말씀해 주세요.<br>말씀 나눈 내용을 정리하면서, 추가로 확인할 사항과 이후 준비할 일도 함께 짚어보겠습니다.';
  return `<h2>[${kind} 제${number}호: ${title}]</h2>
    <p class="speaker"><strong>의장</strong> 다음은 ${kind} 제${number}호, 「${title}」${agenda.agenda_kind === 'DECISION' ? '을 상정합니다.' : '입니다.'} ${discussionLead} ${safe(facilitator)}님, ${agenda.agenda_kind === 'DECISION' ? '제안 취지와 주요 내용을 설명해 주세요.' : '현재 상황과 함께 논의할 사항을 설명해 주세요.'}</p>
    ${report}
    ${includeSecretariat ? '' : '<p class="action">(사무국장 설명)</p>'}
    <p class="speaker"><strong>의장</strong> ${discussionPrompt}</p>
    <p class="action">${agenda.agenda_kind === 'DECISION' ? '(질의·논의 후 원안 또는 수정한 의결 문안 확인)' : '(토의 후 확인할 사항과 후속 준비 내용 정리)'}</p>
    ${agenda.agenda_kind === 'DECISION' ? `<p class="speaker"><strong>의장</strong> ${blocks(voteQuestion, defaultVoteQuestion)}</p><p class="speaker"><strong>의장</strong> 이의가 없다면 본 안건은 원(수정)안대로 가결되었음을 선포합니다.</p>` : ''}`;
}

function boardScenario({ row, agendas, chairName, coopName, company, unifiedBoardScenario=false }, includeSecretariat) {
  const facilitator = row.facilitator_name || '사무국장';
  const agendaCounts = { REPORT: 0, DECISION: 0, DISCUSSION: 0, OTHER: 0 };
  const parts = (agendas || []).map((agenda) => {
    const kind = agendaCounts[agenda.agenda_kind] === undefined ? 'OTHER' : agenda.agenda_kind;
    return boardScenarioAgenda(agenda, agendaCounts[kind]++, facilitator, includeSecretariat);
  });
  if (!agendaCounts.DISCUSSION) {
    const firstOther = (agendas || []).findIndex(agenda => agenda.agenda_kind === 'OTHER');
    parts.splice(firstOther < 0 ? parts.length : firstOther, 0, '<h2 data-board-empty-kind="DISCUSSION">[토의 안건]</h2><p class="speaker"><strong>의장</strong> 다음은 토의 안건입니다. 저희가 따로 준비한 안건은 없는데, 혹시 토의하실 내용이 있으신가요?</p>');
  }
  if (!agendaCounts.OTHER) parts.push('<h2 data-board-empty-kind="OTHER">[기타 안건]</h2><p class="speaker"><strong>의장</strong> 다음은 기타 안건입니다. 더 하실 말씀이 있으신가요?</p>');
  const body = parts.join('<hr>');
  const heading = unifiedBoardScenario?'진행 시나리오':includeSecretariat?'실무자용 진행 시나리오':'의장용 진행 시나리오';
  return `<article class="board-scenario">
    <h1>${safe(coopName)} ${safe(row.title)} ${heading}</h1>
    <h2>개회 선언</h2>
    <p class="speaker"><strong>의장</strong> ${blocks(row.opening_message, `바쁜 일정 중에 시간 내주셔서 고맙습니다. 재적 이사 ${Number(row.eligible_count || 0)}명 중 ____명이 참석하셔서 이사회 성원이 되었습니다.`)}</p>
    <p class="speaker"><strong>의장</strong> 그럼 지금부터 ${safe(row.title)}를 시작하겠습니다.</p>
    <p class="speaker"><strong>의장</strong> 회의 기록 및 정확한 의사록 작성을 위해 회의 내용을 녹음하도록 하겠습니다.<br>녹음 파일은 사무국 내부 업무용으로만 활용하겠습니다.</p>
    ${body || '<p>등록된 안건이 없습니다.</p>'}
    <h2>폐회 선언</h2>
    <p class="speaker"><strong>의장</strong> ${blocks(row.closing_message, `오늘 준비한 안건은 여기까지입니다. 혹시 마지막으로 나누실 말씀이 있으신가요? 함께 의견 나눠주셔서 고맙습니다. 이것으로 ${row.title || '이사회'}를 마치겠습니다. 폐회를 선언합니다.`)}</p>
  </article>`;
}

export function buildBoardScenario(context) {
  return boardScenario(context, true);
}

export function buildBoardChairScenario({ row, agendas, chairName, coopName, company }) {
  return boardScenario({ row, agendas, chairName, coopName, company }, false);
}

const money = (value) => `${Math.round(Number(value || 0)).toLocaleString('ko-KR')}원`;

const sumAmounts = (rows) => (Array.isArray(rows) ? rows : [])
  .reduce((total, item) => total + Number(item?.amount || 0), 0);

function closingCosts(summary) {
  return Number(summary.total_expenses || 0) + Number(summary.total_other_expenses || 0) + Number(summary.tax_expense || 0);
}

function nonZeroSourceRows(rows) {
  return (Array.isArray(rows) ? rows : []).filter((item) => item?.showZero === true || Number(item?.amount || 0) !== 0);
}

function sourceRowsTable(rows, totalLabel = '', totalValue = null) {
  const list = nonZeroSourceRows(rows);
  const body = list.length
    ? list.map((item) => `<tr><td>${safe(item?.name || '-')}</td><td class="amount">${money(item?.amount)}</td></tr>`).join('')
    : '';
  const resolvedTotal = totalValue === null ? sumAmounts(list) : Number(totalValue || 0);
  const total = totalLabel && resolvedTotal !== 0
    ? `<tfoot><tr><th>${safe(totalLabel)}</th><th class="amount">${money(resolvedTotal)}</th></tr></tfoot>`
    : '';
  return `<table class="financial-data-table"><thead><tr><th>계정과목</th><th>금액</th></tr></thead><tbody>${body}</tbody>${total}</table>`;
}

function statementSection(title, rows, totalLabel, totalValue) {
  const list = nonZeroSourceRows(rows);
  const resolvedTotal = Number(totalValue || 0);
  if (!list.length && resolvedTotal === 0) return '';
  return `<section class="financial-statement-section financial-statement-card">
    <h2>${safe(title)}</h2>
    ${sourceRowsTable(list, totalLabel, resolvedTotal)}
  </section>`;
}

function closingPeriod(sourceContext) {
  const report = sourceContext?.closing_report || {};
  const summary = report?.report_payload?.summary || sourceContext?.closing || {};
  return {
    start: String(report.period_start || summary.period_start || ''),
    end: String(report.period_end || summary.period_end || '')
  };
}

function statementHeading(title, periodText) {
  return `<header class="financial-statement-heading">
    <span>결산자료</span>
    <h1>${safe(title)}</h1>
    <p>${safe(periodText || '결산 기준일 미기록')}</p>
    <small>단위: 원</small>
  </header>`;
}

function previousMinuteBill(source) {
  const prior = source?.previous_minute;
  const signatures = Array.isArray(prior?.signatures) ? prior.signatures : [];
  const signatureRows = signatures.length
    ? signatures.map((signature) => `<div class="book-signature-card">
        <span class="book-signature-preview" data-signature-preview-path="${safe(signature.preview_path || '')}">
          <span>전자서명 완료</span>
        </span>
        <div><strong>${safe(signature.signer_name || '서명자')}</strong>${signature.signer_role ? ` · ${safe(signature.signer_role)}` : ''}<small>${safe(dateTimeText(signature.signed_at))}</small></div>
      </div>`).join('')
    : '<p class="book-signature-empty">저장된 전자서명이 없습니다.</p>';
  return {
    key: 'previous-minute',
    title: '전차 총회 의사록 확인의 건',
    background: '전차 총회에서 심의·의결한 내용을 확인하고 기록의 정확성을 점검하기 위함입니다.',
    proposal: prior
      ? '전차 의사록을 확인합니다.'
      : '문서함에서 앞선 총회 의사록을 찾지 못했습니다. 총회 전에 전차 의사록을 확인해 연결해 주세요.',
    decision: '전차 총회 의사록을 원안대로 확인하여 승인하고자 합니다.',
    attachments: prior ? [chapter(
      'previous-minute-source',
      `전차 회의록 · ${prior.title}`,
      `<h1>전차 총회 의사록</h1><p class="source-caption">문서함에서 불러온 문서 · ${safe(prior.title || '')}${prior.doc_no ? ` · ${safe(prior.doc_no)}` : ''}</p><div class="linked-minute">${prior.content || '<p>본문이 없습니다.</p>'}</div><section class="book-signature-section"><h2>전자서명 확인</h2><p>아래 정보는 문서함에 보관된 전차 총회 의사록의 전자서명 기록입니다.</p><div class="book-signature-grid">${signatureRows}</div></section>`,
      'minutes'
    )] : []
  };
}

export function buildAuditReportDraft({ row, coopName, officials, sourceContext }) {
  const closing = sourceContext?.closing || {};
  const fiscalYear = reportYear(row, sourceContext);
  const period = closingPeriod(sourceContext);
  const auditors = (officials || []).filter((official) => String(official?.role || official?.position || '').trim() === '감사');
  const auditorRows = auditors.length
    ? auditors.map((official) => `<p>감사　${safe(official.name || '(성명)')}　(전자서명)</p>`).join('')
    : '<p>감사　(성명)　(전자서명)</p>';
  const stateLabel = closing.is_closed ? '확정 결산자료' : '가결산 자료';
  const netIncome = Number(closing.net_income || 0);
  return `<article class="audit-report-document" data-book-page-count="2">
    <header class="audit-document-heading"><span>${fiscalYear}년도 정기감사</span><h1>감 사 보 고 서</h1><p>${safe(coopName)}</p></header>
    <table class="audit-meta-table"><tbody>
      <tr><th>감사 대상</th><td>${safe(coopName)}</td></tr>
      <tr><th>감사 기간</th><td>${period.start && period.end ? `${dateText(period.start)} ~ ${dateText(period.end)}` : `${fiscalYear}년도`}</td></tr>
      <tr><th>감사 범위</th><td>${fiscalYear}년도 회계 및 업무 집행 전반</td></tr>
      <tr><th>검토 자료</th><td>ERP 회계관리의 ${stateLabel}${sourceContext?.closing_report?.report_payload?.budget_execution ? ', 예산 대비 실적표' : ''}, 사업 집행 자료와 관련 증빙</td></tr>
    </tbody></table>
    <p class="audit-purpose">본 감사는 협동조합기본법 및 조합 정관에 따라 위 기간의 회계 처리와 업무 집행 상황을 감사하고 그 결과를 보고하기 위해 작성합니다.</p>
    <h2 class="audit-section-title"><span>Ⅰ</span><strong>감사 결과</strong></h2>
    <section class="audit-result-block">
      <h3><span>1</span><strong>업무 감사</strong></h3>
      <ul>
        <li>총회 및 이사회 의결사항과 사업계획에 따른 업무 집행 내역을 확인하였습니다.</li>
        <li>조합원 명부, 출자금 관리와 주요 계약·행정 절차의 처리 내역을 확인하였습니다.</li>
      </ul>
      <div class="audit-writing-box"><strong>업무 감사 의견</strong><p class="audit-optional-opinion"></p></div>
    </section>
    <section class="audit-result-block">
      <h3><span>2</span><strong>회계 감사</strong></h3>
      <ul>
        <li>${fiscalYear}년도 ${stateLabel}의 자산총계는 ${money(closing.total_assets)}, 부채총계는 ${money(closing.total_liabilities)}, 자본총계는 ${money(closing.total_equity)}입니다.</li>
        <li>매출 및 영업외수익은 ${money(Number(closing.total_revenue || 0) + Number(closing.total_other_revenue || 0))}, 비용은 ${money(closingCosts(closing))}, 당기순손익은 ${money(netIncome)}으로 확인됩니다.</li>
      </ul>
      <div class="audit-writing-box"><strong>회계 감사 의견</strong><p class="audit-optional-opinion"></p></div>
    </section>
    <h2 class="audit-section-title"><span>Ⅱ</span><strong>결산 요약</strong></h2>
    <div class="audit-summary-grid">
      <div class="audit-summary-assets"><span>자산총계</span><strong>${money(closing.total_assets)}</strong></div>
      <div class="audit-summary-liabilities"><span>부채총계</span><strong>${money(closing.total_liabilities)}</strong></div>
      <div class="audit-summary-equity"><span>자본총계</span><strong>${money(closing.total_equity)}</strong></div>
      <div class="audit-summary-income"><span>당기순손익</span><strong>${money(netIncome)}</strong></div>
    </div>
    <h2 class="audit-section-title"><span>Ⅲ</span><strong>종합 의견</strong></h2>
    <div class="audit-writing-box audit-writing-box-required"><strong>종합 의견 · 필수</strong><p class="audit-overall-opinion">전반적인 업무 집행 및 회계 처리가 관련 법규와 정관에 따라 투명하고 적정하게 이루어졌음을 보고합니다.</p></div>
    <section class="audit-signature-panel"><p class="audit-signature-date">${dateText(row?.meeting_date || '')}</p>
      <div class="audit-signers"><strong>${safe(coopName)}</strong>${auditorRows}</div>
    </section>
  </article>`;
}

let appendixLoad;
export function loadBudgetAppendix(){
  if(window.ERPAnnualBudget?.version==='1.0.0')return Promise.resolve();
  if(!appendixLoad)appendixLoad=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    const finish=ok=>{
      clearTimeout(timer);script.onload=script.onerror=null;
      if(ok)resolve();else {script.remove();reject(new Error('예산 대비 실적표를 불러오지 못했습니다.'));}
    };
    const timer=setTimeout(()=>finish(false),12000);
    script.src='/shared/annual_budget_statement_v1.js?v=cf-4b6df052324a81aaf780c9326f40d67b';
    script.integrity='sha384-lBT8IbeV9MsIbBxrw7hmL5lCP39JZOqfTgnygyFe+w+hj+bsWfl7BjM9auhgiO4I';
    script.crossOrigin='anonymous';
    script.onload=()=>finish(window.ERPAnnualBudget?.version==='1.0.0');
    script.onerror=()=>finish(false);
    document.head.append(script);
  }).finally(()=>{appendixLoad=null;});
  return appendixLoad;
}

export function annualBudgetChapter(source, row) {
  const data = source?.closing_report?.report_payload?.budget_execution;
  if (!data) return [];
  const year = Number(reportYear(row,source));
  const title = year+'년 예산 대비 실적표';
  const body = window.ERPAnnualBudget.render(data, year);
  return [chapter('closing-budget-execution',title,
    '<div class="financial-statement-page"><h1>별첨 · '+safe(title)+'</h1>'+body+'</div>', 'financial')];
}

function otherDisposition(summary) {
  if (summary?.total_appropriation == null) return 0;
  return Number(summary.total_appropriation) - Number(summary.legal_reserve || 0) - Number(summary.voluntary_reserve || 0);
}

export function closingReportChapters(sourceContext, row = null) {
  const report = sourceContext?.closing_report;
  const fiscalYear = reportYear(row, sourceContext);
  const summary = report?.report_payload?.summary || sourceContext?.closing || {};
  const period = closingPeriod(sourceContext);
  if (!report || !Object.keys(summary).length) {
    return [];
  }
  const atClosing = period.end ? `${dateText(period.end)} 결산 기준` : `${fiscalYear}년도 결산 기준일 미기록`;
  const duringPeriod = period.start && period.end
    ? `${dateText(period.start)}부터 ${dateText(period.end)}까지`
    : atClosing;
  const assetStatement = statementSection('자산', summary.assets, '자산총계', summary.total_assets);
  const liabilityStatement = statementSection('부채', summary.liabilities, '부채총계', summary.total_liabilities);
  const equityStatement = statementSection('자본', summary.equity, '자본총계', summary.total_equity);
  const balanceBody = `<div class="financial-balance-grid"><div>${assetStatement}</div><div>${liabilityStatement}${equityStatement}</div></div>`;
  const incomeBody = [
    statementSection('매출', summary.revenue, '매출 합계', summary.total_revenue),
    statementSection('판매비와 관리비', summary.expenses, '판매비와 관리비 합계', summary.total_expenses),
    statementSection('영업외수익', summary.other_revenue, '영업외수익 합계', summary.total_other_revenue),
    statementSection('영업외비용', summary.other_expenses, '영업외비용 합계', summary.total_other_expenses)
  ].filter(Boolean).join('');
  const incomeSummary = nonZeroSourceRows([
    { name: '영업이익(손실)', amount: summary.operating_income },
    ...(Number(summary.tax_expense) ? [
      { name: '법인세비용차감전순이익(손실)', amount: summary.pretax_income ?? Number(summary.net_income) + Number(summary.tax_expense), showZero: true },
      { name: '법인세비용', amount: summary.tax_expense }
    ] : []),
    { name: '당기순이익(손실)', amount: summary.net_income, showZero: summary.net_income != null }
  ]);
  const surplusBefore = Number(summary.total_appropriation || 0) + Number(summary.carried_forward || 0);
  const surplusRows = [
    { name: '처분 전 이익잉여금', amount: surplusBefore },
    { name: '법정적립금', amount: summary.legal_reserve },
    { name: '임의적립금', amount: summary.voluntary_reserve },
    { name: '기타 처분·조정(차감 기준)', amount: otherDisposition(summary) },
    { name: '차기이월 이익잉여금', amount: summary.carried_forward }
  ];
  return [
    chapter('closing-balance-sheet', `${fiscalYear}년 재무상태표`, `<div class="financial-statement-page">${statementHeading(`${fiscalYear}년 재무상태표`, atClosing)}${balanceBody}</div>`, 'financial'),
    chapter('closing-income-statement', `${fiscalYear}년 손익계산서`, `<div class="financial-statement-page">${statementHeading(`${fiscalYear}년 손익계산서`, duringPeriod)}${incomeBody}${incomeSummary.length ? `<section class="financial-statement-section financial-statement-card financial-result"><h2>손익 요약</h2>${sourceRowsTable(incomeSummary)}</section>` : ''}</div>`, 'financial'),
    chapter('closing-surplus-statement', `${fiscalYear}년 이익잉여금처분계산서`, `<div class="financial-statement-page">${statementHeading(`${fiscalYear}년 이익잉여금처분계산서`, atClosing)}<section class="financial-statement-section financial-result">${sourceRowsTable(surplusRows)}</section></div>`, 'financial')
  ];
}

function auditBill({ row, coopName, officials, sourceContext }) {
  const audit = sourceContext?.audit_report;
  const blocked=Boolean(sourceContext?.audit_financial_state);
  const auditContent = blocked ? '' : audit?.content || (sourceContext?.closing_report
    ? buildAuditReportDraft({ row, coopName, officials, sourceContext })
    : '');
  const statusText = !blocked && audit
    ? `${audit.status === 'CLOSED' ? '감사 전자서명 완료' : '감사 전자검토·서명 진행 중'} · ${Number(audit.signature_count || 0)}/${Array.isArray(audit.signer_ids) ? audit.signer_ids.length : 0}명`
    : '';
  return {
    key: 'audit-report',
    title: '감사보고서 승인의 건',
    background: '결산자료와 업무 집행에 대한 감사의 검토 결과를 보고받고 승인하기 위함입니다.',
    proposal: statusText ? `${statusText}입니다. 감사가 수정하고 전자서명한 최종 보고서를 기준으로 심의합니다.` : '',
    decision: '감사보고서를 원안대로 승인하고자 합니다.',
    attachments: auditContent
      ? [chapter('audit-report', '감사보고서', `${statusText ? `<p class="source-caption">${safe(statusText)}</p>` : ''}${auditContent}`, 'audit')]
      : []
  };
}

function listFromLines(value) {
  return String(value || '')
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^[-•·]\s*/, ''))
    .filter(Boolean);
}

function businessReportChapter(row, sourceContext) {
  const data = row?.assembly_booklet_data || {};
  const year = reportYear(row, sourceContext);
  const html=businessReportMarkup(data,year);
  return html?[chapter('business-report',`${year}년도 사업보고서`,html,'business-report')]:[];
}

function closingBill(row, sourceContext) {
  const closing = sourceContext?.closing || {};
  const report = sourceContext?.closing_report;
  const year = reportYear(row, sourceContext);
  const data = row?.assembly_booklet_data || {};
  const business = businessReportSummary(data,year);
  const count=business.comparison?.rows.length||0;
  const hasClosingSummary = Object.keys(closing).length > 0;
  const businessText = business.hasContent
    ? [business.intro,count?`승인 계획 대비 실적 ${count}건`:'',business.highlights.length?`${count?'추가로 진행한 사업':'주요 추진 실적'} ${business.highlights.length}건`:''].filter(Boolean).join(' · ')
    : '사업보고 내용을 입력해 주세요.';
  const closingText = hasClosingSummary
    ? `당기순손익 ${money(closing.net_income)}, 수익 ${money(Number(closing.total_revenue || 0) + Number(closing.total_other_revenue || 0))}, 비용 ${money(closingCosts(closing))}입니다.`
    : '회계관리의 결산자료를 연결하거나 결산보고서 PDF를 첨부해 주세요.';
  const appropriationParts = hasClosingSummary
    ? [
        `법정적립금 ${money(closing.legal_reserve)}`,
        Number(closing.voluntary_reserve || 0) ? `임의적립금 ${money(closing.voluntary_reserve)}` : '',
        otherDisposition(closing) ? `기타 처분·조정(차감 기준) ${money(otherDisposition(closing))}` : '',
        `차기이월 이익잉여금 ${money(closing.carried_forward)}`
      ].filter(Boolean).join(', ')
    : '결산자료가 연결되면 적립금과 차기이월액을 표시합니다.';
  return {
    key: 'closing-report',
    title: `${year}년도 사업보고 및 결산 승인의 건`,
    background: `${year}년도 사업 추진 실적과 재무 결산 내역을 보고하고 총회의 승인을 받기 위함입니다.`,
    proposalHtml: `<dl class="bill-major-content">
      <dt>사업보고</dt><dd>${safe(businessText)}</dd>
      <dt>결산개요</dt><dd>${safe(closingText)}</dd>
      <dt>잉여금 처분</dt><dd>${safe(appropriationParts)}</dd>
    </dl>`,
    proposal: `사업보고: ${businessText}\n결산개요: ${closingText}\n잉여금 처분: ${appropriationParts}`,
    decision: `${year}년도 사업보고 및 결산을 승인하고자 합니다.`,
    attachments: [...businessReportChapter(row, sourceContext), ...closingReportChapters(sourceContext, row), ...annualBudgetChapter(sourceContext, row)]
  };
}

function dividendBill(row, sourceContext) {
  const rows = Array.isArray(sourceContext?.dividend_batches) ? sourceContext.dividend_batches : [];
  if (!rows.length) return null;
  const year = reportYear(row, sourceContext);
  const total = rows.reduce((sum, row) => sum + Number(row?.total_gross_amount || 0), 0);
  const table = `<table><thead><tr><th>배당 회차</th><th>상태</th><th>출자배당</th><th>이용고배당</th><th>합계</th></tr></thead><tbody>${rows.map((row) => `<tr><td>${safe(row.title || `${year}년 배당`)}</td><td>${safe(row.status || '-')}</td><td class="amount">${money(row.capital_dividend_pool)}</td><td class="amount">${money(row.usage_dividend_pool)}</td><td class="amount">${money(row.total_gross_amount)}</td></tr>`).join('')}</tbody><tfoot><tr><th colspan="4">총 배당 예정액</th><th class="amount">${money(total)}</th></tr></tfoot></table>`;
  return {
    key: 'surplus-appropriation',
    title: `${year}년도 이익잉여금 처분 및 배당 승인의 건`,
    background: '결산 후 이익잉여금의 적립·이월·배당 방안을 확정하기 위함입니다.',
    proposal: `배당 관리에 등록된 ${rows.length}개 회차, 총 ${money(total)}의 안을 총회에서 심의합니다.`,
    decision: '이익잉여금 처분 및 배당안을 원안대로 승인하고자 합니다.',
    attachments: [chapter('surplus-appropriation', '이익잉여금 처분 및 배당안', `<h1>${year}년도 이익잉여금 처분 및 배당안</h1>${table}`, 'financial')]
  };
}

function capitalReturnBill(sourceContext, kind) {
  const source=kind==='탈퇴'?sourceContext?.eligible_withdrawals:sourceContext?.capital_returns;
  const rows = Array.isArray(source) ? source.filter(r=>!kind||r.kind===kind) : [];
  if (!rows.length) return null;
  const total = rows.reduce((sum, row) => sum + Number(row?.amount || 0), 0);
  const table = `<table><thead><tr><th>구분</th><th>대상</th><th>반환 심의액</th></tr></thead><tbody>${rows.map((row) => `<tr><td>${safe(row.kind || '-')}</td><td>${safe(row.member_name || '-')}</td><td class="amount">${money(row.amount)}</td></tr>`).join('')}</tbody><tfoot><tr><th colspan="2">합계</th><th class="amount">${money(total)}</th></tr></tfoot></table>`;
  return {
    key: kind==='감자'?'capital-reduction':'capital-return',
    title: kind==='탈퇴'?'탈퇴 조합원 출자금 환급 승인의 건':kind==='감자'?'출자금 감자 승인의 건':'감자·탈퇴 조합원 출자금 반환 승인의 건',
    background: '감자 또는 탈퇴로 출자금 반환을 청구한 조합원의 반환 여부와 금액을 총회에서 확정하기 위함입니다.',
    proposal: `ERP 감자·탈퇴 관리에 총회 의결 대기로 등록된 ${rows.length}명, 총 ${money(total)}의 반환안을 심의합니다.`,
    decision: '대상자별 반환 여부와 금액을 심의하여 확정하고자 합니다.',
    attachments: [chapter('capital-return-list', '감자·탈퇴 출자금 반환 대상', `<h1>감자·탈퇴 출자금 반환 심의표</h1>${table}<p>총회 의결 후 실제 확정 결과는 감자·탈퇴 관리에서 대상자별로 기록하고, 완성된 총회 의사록을 근거 문서로 연결합니다.</p>`, 'financial')]
  };
}

function budgetRowsTable(rows, totalLabel) {
  const list = Array.isArray(rows) ? rows : [];
  const body = list.length
    ? list.map((item) => `<tr><td>${safe(item?.name || '-')}</td><td>${safe(item?.basis || '-')}</td><td class="amount">${money(item?.amount)}</td></tr>`).join('')
    : '<tr><td colspan="3">입력된 예산 항목이 없습니다.</td></tr>';
  return `<table class="budget-data-table"><thead><tr><th>항목</th><th>산출 근거</th><th>금액</th></tr></thead><tbody>${body}</tbody><tfoot><tr><th colspan="2">${safe(totalLabel)}</th><th class="amount">${money(sumAmounts(list))}</th></tr></tfoot></table>`;
}

function businessPlanDraft(row) {
  const year = meetingCalendarYear(row);
  const data = row?.assembly_booklet_data || {};
  const goal = String(data.business_plan_goal || '').trim();
  const details = listFromLines(data.business_plan_details);
  const income = Array.isArray(data.income_budget) ? data.income_budget : [];
  const expense = Array.isArray(data.expense_budget) ? data.expense_budget : [];
  const incomeTotal = sumAmounts(income);
  const expenseTotal = sumAmounts(expense);
  const difference = incomeTotal - expenseTotal;
  return `<article class="business-plan-document">
    <header class="business-plan-heading"><span>${year}년도 정기총회</span><h1>사업계획 및 예산(안)</h1><p>${safe(row?.title || '정기 대의원총회')}</p></header>
    <section class="business-plan-section business-plan-goal">
      <h2><span>Ⅰ</span><strong>사업 목표</strong></h2>
      ${goal ? `<blockquote><strong>${blocks(goal)}</strong></blockquote>` : '<p class="business-plan-empty">사업 목표를 입력해 주세요.</p>'}
    </section>
    <section class="business-plan-section business-plan-projects">
      <h2><span>Ⅱ</span><strong>주요 사업 계획</strong></h2>
      ${details.length ? `<ol class="business-plan-list">${details.map((item) => `<li>${safe(item)}</li>`).join('')}</ol>` : '<p class="business-plan-empty">주요 사업 계획을 입력해 주세요.</p>'}
    </section>
    <section class="business-plan-section business-plan-budget">
      <h2><span>Ⅲ</span><strong>${year}년도 수지 예산(안)</strong></h2>
      <div class="budget-panel budget-income"><h3><span>1</span><strong>수입 예산</strong></h3>${budgetRowsTable(income, '수입 합계')}</div>
      <div class="budget-panel budget-expense"><h3><span>2</span><strong>지출 예산</strong></h3>${budgetRowsTable(expense, '지출 합계')}</div>
      ${difference === 0 ? '' : `<p class="budget-balance is-unbalanced">수입·지출 합계 차액 ${money(Math.abs(difference))}을 조정해야 합니다.</p>`}
    </section>
  </article>`;
}

function businessPlanBill(row, sourceContext) {
  const year = meetingCalendarYear(row);
  return {
    key: 'business-plan',
    title: `${year}년도 사업계획 및 예산안 승인의 건`,
    background: `${year}년도 사업 목표, 주요 사업과 수지예산을 정하고 총회의 승인을 받기 위함입니다.`,
    proposal: '기존 총회 자료집의 사업계획·예산 초안을 불러왔습니다. 목표, 사업내용, 산출근거와 금액을 현재 계획에 맞게 수정해 심의합니다.',
    decision: `${year}년도 사업계획 및 예산안을 원안대로 승인하고자 합니다.`,
    attachments: [chapter('business-plan', `${year}년 사업계획 및 예산안`, businessPlanDraft(row), 'business-plan')]
  };
}

function borrowingLimitBill(row) {
  const data = row?.assembly_booklet_data || {};
  const year = meetingCalendarYear(row);
  const limit = Number(data.borrowing_limit || 0);
  const rule = String(data.borrowing_rule || '').trim();
  const purpose = String(data.borrowing_purpose || '').trim() || '조합 사업 추진에 필요한 자금 조달';
  return {
    key: 'borrowing-limit',
    title: `${year}년도 차입금 최고한도액 결정의 건`,
    background: `${year}년도 사업계획을 수행하는 데 필요한 차입의 최고한도를 총회에서 정하기 위함입니다.`,
    proposal: `차입금 최고한도: ${limit > 0 ? money(limit) : (rule || '한도액 또는 산정 기준을 입력해 주세요.')}\n사용 목적: ${purpose}`,
    decision: `${year}년도 차입금 최고한도액을 심의하여 결정하고자 합니다.`,
    attachments: []
  };
}

function otherAgendaBill(row) {
  const data = row?.assembly_booklet_data || {};
  const detail = String(data.other_agenda_text || '').trim();
  return {
    key: 'other-agenda',
    title: '기타안건',
    background: '총회에서 추가로 공유하거나 논의할 사항을 확인하기 위함입니다.',
    proposal: detail || '총회 당일 제안되는 기타 사항을 논의합니다.',
    decision: '제안된 기타 사항을 논의하고 필요한 경우 처리 방향을 정합니다.',
    attachments: []
  };
}

// Rebuild the allowed structure; never interpolate document markup into the booklet.
function assemblyCopyBody(input) {
  const source=document.createElement('template');
  source.innerHTML=String(input||'');
  function render(node) {
    if(node.nodeType===3)return safe(node.data);
    const tag=node.localName;
    if(!tag||/^(script|style|iframe|template|object|svg|math)$/.test(tag))return '';
    const children=Array.from(node.childNodes,render).join('');
    if(tag==='br')return '<br>';
    if(!/^(h[234]|p|ul|ol|li|table|thead|tbody|tfoot|tr|th|td|caption|blockquote|b|i|strong|em|span|div|sup|sub)$/.test(tag))return children;
    const spans=['th','td'].includes(tag)?['rowspan','colspan'].map(k=>{
      const n=node.getAttribute(k);
      return /^[1-9][0-9]{0,2}$/.test(n)?' '+k+'="'+n+'"':'';
    }).join(''):'';
    return '<'+tag+spans+'>'+children+'</'+tag+'>';
  }
  return Array.from(source.content.childNodes,render).join('');
}

function additionalAgendaBill(agenda, index) {
  const copied=Array.isArray(agenda?.assembly_board_annexes)?agenda.assembly_board_annexes:[];
  const chapters=copied.map((file,i)=>chapter('board-text-'+agenda.id+'-'+i,file.title,
    '<h1>'+safe(file.title)+'</h1>'+assemblyCopyBody(file.html),'comparison'));
  return {
    key: `additional-${agenda?.id || index + 1}`,
    title: agenda?.title || '추가 의안 제목을 입력하세요',
    background: agenda?.background || '제안사유를 입력하세요.',
    proposal: agenda?.proposal_text || agenda?.summary || '주요 내용을 입력하세요.',
    decision: agenda?.decision_draft || '심의 결과에 따라 의결하고자 합니다.',
    sourceAgenda: agenda,
    attachments: chapters.length ? chapters : agenda?.requires_article_comparison ? [chapter(
      `articles-comparison-${agenda?.id || 'new'}`,
      `${agenda?.title || '규정 변경'} · 신구조문 대비표`,
      sourceAttachment('신구조문 대비표', '정관·규약·규정의 변경 전·후 조문과 변경 이유를 정리합니다.', [['현행', '기존 조문을 입력하세요.'], ['개정안', '변경할 조문을 입력하세요.'], ['변경 이유', '개정 이유를 입력하세요.']]),
      'comparison'
    )] : []
  };
}

export function buildAssemblyAgendaPlan({ row, agendas, coopName, officials, sourceContext }) {
  if (row?.assembly_kind === 'EXTRAORDINARY') {
    return (agendas || []).map(additionalAgendaBill).filter(Boolean).map((item, index) => ({ ...item, number: index + 1 }));
  }
  const custom=(agendas || []).map(additionalAgendaBill);
  const datedSource=sourceContext?.source_meeting_date===row?.meeting_date?sourceContext:null;
  const basics=[
    previousMinuteBill(sourceContext),
    auditBill({ row, coopName, officials, sourceContext }),
    closingBill(row, sourceContext),
    dividendBill(row, sourceContext),
    capitalReturnBill(datedSource,'탈퇴'),capitalReturnBill(sourceContext,'감자'),
    businessPlanBill(row, sourceContext),borrowingLimitBill(row),otherAgendaBill(row)
  ].filter(Boolean);
  const by=new Map(basics.map(b=>[b.key,[b]]));by.set('additional',custom);
  const fallback=['previous-minute','audit-report','closing-report','surplus-appropriation','capital-return','capital-reduction','business-plan','borrowing-limit','additional','other-agenda'];
  const order=row?.assembly_booklet_data?.assembly_agenda_order;
  const ordered=[...new Set(Array.isArray(order)?order:fallback)];
  if(custom.length&&!ordered.includes('additional'))ordered.push('additional');
  return ordered.flatMap(key=>by.get(key)||[]).map((item,index)=>({...item,number:index+1}));
}

function assemblyOrder(row, plan, sourceContext) {
  const agendaItems = (plan || []).map((agenda) => `<li><strong>제${agenda.number}호</strong> ${safe(agenda.title)}</li>`).join('');
  const items = assemblyMinutePlan(plan || [], row.assembly_booklet_data);
  const closingItem=items.find(item=>item.id==='closing-report');
  const closing=sourceContext?.closing;
  if(closingItem && closing && closing.net_income!=null && closing.carried_forward!=null) {
    const fields=['total_assets','total_liabilities','total_equity','total_revenue','total_expenses',
      'total_other_revenue','total_other_expenses','tax_expense','pretax_income','net_income','legal_reserve','voluntary_reserve','total_appropriation','carried_forward'];
    const basis={fiscal_year:Number(sourceContext.fiscal_year||closing.fiscal_year),is_closed:closing.is_closed===true};
    for (const field of fields) {
      if (closing[field]!=null && Number.isFinite(Number(closing[field]))) basis[field]=Number(closing[field]);
    }
    if (Number.isInteger(basis.fiscal_year)) closingItem.closing_basis_v1=basis;
    if (sourceContext.financial_revision) closingItem.financial_revision=sourceContext.financial_revision;
  }
  const resolution=items.find(item=>item.id==='surplus-appropriation');
  if(resolution && Array.isArray(sourceContext?.dividend_batches)) {
    // Keep only amounts already printed on the bill, never member-level rows.
    resolution.dividend_basis_v1=sourceContext.dividend_batches.map(b=>[
      b.id,Number(b.capital_dividend_pool||0),Number(b.usage_dividend_pool||0),Number(b.total_gross_amount)
    ]);
  }
  const manifest = encodeAssemblyMinutePlan(items);
  return `<h1 data-assembly-plan="${manifest}">${safe(row.title)} 순서</h1>
    <p class="chapter-subtitle">${dateText(row.meeting_date)} · ${timeText(row)} · ${safe(row.location || '장소 미정')}</p>
    <h2>[제1부] 개회식</h2>
    <ol><li>개회 선언</li><li>의장 인사</li><li>기념 촬영</li></ol>
    <h2>[제2부] 본회의</h2>
    <ol><li>성원 보고 및 개회 선언</li><li>서기 및 기명날인인 선임</li><li>의사일정 확정</li><li>부의 안건 심의</li></ol>
    <ol class="bill-list">${agendaItems || '<li>안건을 입력하면 이곳에 순서대로 표시됩니다.</li>'}</ol>
    <p>마지막 순서　폐회 선언</p>
    ${row.document_notes ? `<h2>참고사항</h2><p>${blocks(row.document_notes)}</p>` : ''}`;
}

function assemblyBill(item, requirement) {
  return `<h1>제${item.number}호 의안</h1>
    <h2>${safe(item.title)}</h2>
    ${requirement ? `<p class="bill-vote-requirement"><strong>${safe(requirement)}</strong></p>` : ''}
    <section class="bill-content-card bill-reason-card"><h3><span>1</span> 제안사유</h3><div class="bill-content-body"><p>${blocks(item.background)}</p></div></section>
    <section class="bill-content-card bill-details-card"><h3><span>2</span> 주요내용</h3><div class="bill-content-body">${item.proposalHtml || `<p>${blocks(item.proposal)}</p>`}</div></section>
    ${item.sourceAgenda?.document_notes ? `<section class="bill-content-card bill-note-card"><h3>자료 메모</h3><div class="bill-content-body"><p>${blocks(item.sourceAgenda.document_notes)}</p></div></section>` : ''}`;
}

function sourceAttachment(title, intro, rows = []) {
  return `<h1>${safe(title)}</h1><p>${safe(intro)}</p>${rows.length ? `<table><thead><tr><th>구분</th><th>내용</th></tr></thead><tbody>${rows.map(([key, value]) => `<tr><th>${safe(key)}</th><td>${safe(value)}</td></tr>`).join('')}</tbody></table>` : '<p>이 챕터를 선택해 기존 자료나 최신 수치를 입력하세요.</p>'}`;
}

export function buildAssemblyMaterials({ row, agendas, coopName, company, officials, sourceContext }) {
  const plan = buildAssemblyAgendaPlan({ row, agendas, coopName, officials, sourceContext });
  const rules = assemblyMinutePlan(plan, row.assembly_booklet_data);
  const delegates = (officials || []).some(official => official.category === 'delegate');
  const companyProfile = organizationProfile(company, coopName);
  const chapters = [
    chapter('cover', '표지', `<div class="assembly-cover"><p class="org-name">${safe(coopName)}</p><p>${safe(meetingCalendarYear(row))}년도</p><h1>${safe(row.title)}</h1><dl><dt>일시</dt><dd>${dateText(row.meeting_date)} ${timeText(row)}</dd><dt>장소</dt><dd>${safe(row.location || '미정')}</dd></dl></div>`, 'cover'),
    chapter('front-blank-1', '표지 뒤 여백 1', '<div class="assembly-book-blank" aria-label="표지 뒤 여백 1"></div>', 'book-blank front-blank'),
    chapter('front-blank-2', '표지 뒤 여백 2', '<div class="assembly-book-blank" aria-label="표지 뒤 여백 2"></div>', 'book-blank front-blank'),
    chapter('front-blank-3', '표지 뒤 여백 3', '<div class="assembly-book-blank" aria-label="표지 뒤 여백 3"></div>', 'book-blank front-blank'),
    chapter('order', '총회 순서', assemblyOrder(row, plan, sourceContext), 'order'),
    ...plan.flatMap((item,index) => [
      chapter(Array.isArray(item.sourceAgenda?.assembly_board_annexes)?`board-appendix-${item.sourceAgenda.id}`:`bill-${item.number}-${item.key}`, `제${item.number}호 의안 ${item.title}`, assemblyBill(item, assemblyVoteRequirement(rules[index].type,{delegates})), 'bill'),
      ...(item.attachments || [])
    ]),
    chapter('rear-blank-1', '뒷표지 앞 여백 1', '<div class="assembly-book-blank" aria-label="뒷표지 앞 여백 1"></div>', 'book-blank rear-blank'),
    chapter('rear-blank-2', '뒷표지 앞 여백 2', '<div class="assembly-book-blank" aria-label="뒷표지 앞 여백 2"></div>', 'book-blank rear-blank'),
    chapter('back-cover', '뒷표지', `<div class="assembly-back"><h1>햇빛으로 만드는<br>우리의 내일</h1><p>함께해주신 조합원 여러분 감사합니다.</p><hr><h2>${safe(companyProfile.name)}</h2>${organizationInfo(company, coopName, { includeName:false })}</div>`, 'back')
  ];
  return chapters.join('');
}

const hiddenBudgetPhrases=new Set([
  '수입과 지출 합계가 일치합니다.',
  '사업 규모나 재원이 크게 달라질 경우 추가경정예산안을 별도로 마련해 승인받습니다.'
]);

// Display existing drafts without rebuilding body text or touching announced headings.
export function presentAssemblyBooklet(html,{delegates=false}={}) {
  const t=document.createElement('template');t.innerHTML=String(html||'');
  let changed=false;
  for(const p of t.content.querySelectorAll('.business-plan-budget p, .business-plan-document .budget-balance, .business-plan-document .business-plan-note')){
    if(hiddenBudgetPhrases.has(p.textContent.trim().replace(/\s+/g,' '))){p.remove();changed=true;}
  }
  const encoded=t.content.querySelector('[data-assembly-plan]')?.dataset.assemblyPlan;
  if(!encoded||encoded.length>200000||!/^(?:[0-9a-f]{2})+$/i.test(encoded))return changed?t.innerHTML:html;
  let rows;
  try{rows=JSON.parse(new TextDecoder().decode(Uint8Array.from(encoded.match(/../g),b=>parseInt(b,16))));}catch(_){return changed?t.innerHTML:html;}
  const chapters=[...t.content.querySelectorAll('section.meeting-chapter.chapter-bill')];
  if(!Array.isArray(rows)||rows.length!==chapters.length)return changed?t.innerHTML:html;
  const normalize=s=>String(s||'').trim().replace(/\s+/g,' ');
  for(const [i,chapter] of chapters.entries()){
    const heading=chapter.querySelector(':scope > h2'),row=rows[i];
    if(!heading||row?.kind!=='DECISION'||normalize(heading.textContent)!==normalize(row.title))continue;
    const label=assemblyVoteRequirement(row.type,{delegates}),prior=chapter.querySelector(':scope > .bill-vote-requirement');
    if(!label){if(prior){prior.remove();changed=true;}continue;}
    if(prior?.textContent===label)continue;
    const badge=document.createElement('p'),strong=document.createElement('strong');badge.className='bill-vote-requirement';strong.textContent=label;badge.append(strong);
    if(prior)prior.replaceWith(badge);else heading.after(badge);
    changed=true;
  }
  return changed?t.innerHTML:html;
}

export function buildAssemblyScenario({ row, agendas, chairName, coopName, company, officials, sourceContext }) {
  const facilitator = row.facilitator_name || '사무국장';
  const plan = buildAssemblyAgendaPlan({ row, agendas, coopName, officials, sourceContext });
  const rules = assemblyMinutePlan(plan, row.assembly_booklet_data);
  const delegates = (officials || []).some(official => official.category === 'delegate');
  const voteScript = (item, rule) => {
    if (rule.kind !== 'DECISION') return '';
    const requirement = assemblyVoteRequirement(rule.type, {delegates});
    if (requirement && delegates && ['merger','dissolve'].includes(rule.type)) {
      return '<p class="action">' + safe(requirement) + '</p>';
    }
    if (requirement) return `<p class="speaker"><strong>의장</strong> ${blocks(item.decision, '표결하겠습니다.')}</p>
    <p class="action">재적 과반수 출석 · ${safe(requirement)}</p>
    <p class="speaker"><strong>의장</strong> 출석 ____명 중 찬성 ____표로 본 안건은 (가결 / 부결)되었음을 선포합니다.</p>`;
    return `<p class="speaker"><strong>의장</strong> ${blocks(item.decision, '원안대로 승인하는 데 이의 없으십니까?')}</p>
    <p class="speaker"><strong>의장</strong> 이의가 없다면 본 안건은 원(수정)안대로 가결되었음을 선포합니다.</p>`;
  };
  const agendaScripts = plan.map((item, index) => `
    <h3>제${item.number}호 의안 ${safe(item.title)}</h3>
    <p class="speaker"><strong>의장</strong> 제${item.number}호 의안, 「${safe(item.title)}」을 상정합니다. ${safe(facilitator)} 제안 설명해 주십시오.</p>
    <p class="speaker"><strong>${safe(facilitator)}</strong> ${blocks(item.sourceAgenda?.office_report || item.proposal, '자료집 내용에 따라 설명드리겠습니다.')}</p>
    <p class="speaker"><strong>의장</strong> 질문이나 의견 있으십니까?</p>
    ${voteScript(item, rules[index])}
    ${item.sourceAgenda?.scenario_notes ? `<p class="action"><strong>진행 참고</strong> ${blocks(item.sourceAgenda.scenario_notes)}</p>` : ''}`).join('');
  return `<article class="assembly-scenario">
    <h1>${safe(coopName)} ${safe(row.title)} 시나리오</h1>
    <p class="scenario-meta"><strong>일시</strong> ${dateText(row.meeting_date)} ${timeText(row)}　<strong>사회</strong> ${safe(facilitator)}</p>
    ${organizationInfo(company, coopName)}
    ${row.document_notes ? `<p><strong>준비 메모</strong><br>${blocks(row.document_notes)}</p>` : ''}
    <h2>[제1부] 개회식 진행 ${safe(facilitator)}</h2>
    <p class="speaker"><strong>사회자</strong> 시작 5분 전 안내 말씀 드립니다. 잠시 후 ${safe(coopName || coopNameFor(row, '협동조합'))} ${safe(row.title)}를 시작하겠습니다.</p>
    <h3>1. 개회 선언</h3><p class="speaker"><strong>사회자</strong> 지금부터 ${safe(row.title)} 제1부 개회식을 시작하겠습니다.</p>
    <h3>2. 의장 인사</h3><p class="speaker"><strong>사회자</strong> ${safe(chairName || '의장')}님의 인사 말씀을 듣겠습니다.</p>
    <h3>3. 기념 촬영</h3><p class="speaker"><strong>사회자</strong> 본격적인 회의에 앞서 기념 촬영을 진행하겠습니다.</p>
    <h2>[제2부] 본회의 진행 의장</h2>
    <h3>1. 성원 보고 및 개회 선언</h3><p class="speaker"><strong>${safe(facilitator)}</strong> 재적 ${delegates ? '대의원' : '조합원'} ${Number(row.eligible_count) > 0 ? Number(row.eligible_count) : '____'}명 중 현재 참석 ____명으로 성원 여부를 보고드립니다.</p>
    <p class="speaker"><strong>의장</strong> 성원이 되었으므로 ${safe(row.title)} 본회의 개회를 선언합니다.</p>
    <h3>2. 서기 및 기명날인인 선임</h3><p class="speaker"><strong>의장</strong> 서기와 의사록 기명날인인은 회의에서 추천받아 선임하겠습니다.</p>
    <h3>3. 의사일정 확정</h3><p class="speaker"><strong>의장</strong> 오늘 회의는 배포한 자료집의 순서에 따라 진행하고자 합니다. 이의 없으십니까?</p>
    <h3>4. 안건 심의</h3>${agendaScripts || '<p>안건을 입력하면 의안별 진행 문구가 표시됩니다.</p>'}
    <h3>5. 폐회 선언</h3><p class="speaker"><strong>의장</strong> ${blocks(row.closing_message, `이상으로 ${row.title} 폐회를 선언합니다.`)}</p>
  </article>`;
}

function coopNameFor(row, fallback) {
  return row.coop_name || fallback;
}

export function buildPreMeetingDocuments(context) {
  const row = { ...context.row, coop_name: context.coopName };
  if (row.meeting_type === 'GENERAL_ASSEMBLY') {
    return [
      { type: 'MATERIALS', title: `${row.title} 자료집`, content: buildAssemblyMaterials({ ...context, row }) },
      { type: 'SCENARIO', title: `${row.title} 진행 시나리오`, content: buildAssemblyScenario({ ...context, row }) }
    ];
  }
  if(context.unifiedBoardScenario===true){
    return [
      { type: 'MATERIALS', title: `${row.title} 회의자료`, content: buildBoardMaterials({ ...context, row }) },
      { type: 'SCENARIO', title: `${row.title} 진행 시나리오`, content: buildBoardScenario({ ...context, row }) }
    ];
  }
  return [
    { type: 'MATERIALS', title: `${row.title} 회의자료`, content: buildBoardMaterials({ ...context, row }) },
    { type: 'SCENARIO', title: `${row.title} 의장용 진행 시나리오`, content: buildBoardChairScenario({ ...context, row }) },
    { type: 'SCENARIO_SECRETARIAT', title: `${row.title} 실무자용 진행 시나리오`, content: buildBoardScenario({ ...context, row }) }
  ];
}

export function usesChapterEditor(meetingType, documentType) {
  return meetingType === 'GENERAL_ASSEMBLY' && documentType === 'MATERIALS';
}

export function getAssemblyChapterEditLock(chapterId, sourceContext = {}) {
  if (chapterId === 'closing-budget-execution') return {locked:true,reason:'회계관리 결산 보고서의 별첨입니다. 예산이나 전표를 정정한 뒤 결산 보고서를 다시 생성해 주세요.'};
  if (chapterId === 'previous-minute-source') {
    return {
      locked:true,
      reason:'문서함에서 불러온 전차 총회 의사록 원본입니다. 내용과 제목은 문서함의 확정 기록을 그대로 표시하므로 여기에서 수정할 수 없습니다.'
    };
  }
  if (chapterId === 'audit-report') {
    const audit = sourceContext?.audit_report;
    const signed = Number(audit?.signature_count || 0) > 0 || audit?.status === 'CLOSED';
    if (signed) {
      return {
        locked:true,
        reason:'감사가 확인하고 전자서명한 감사보고서입니다. 서명 이후의 내용과 제목은 이 화면에서 수정할 수 없습니다.'
      };
    }
  }
  return { locked:false, reason:'' };
}
