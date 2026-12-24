/* Integrated member/capital/bank workbook 1.5.12. Original writers remain separately guarded. */
(function (root) {
  "use strict";
  const memberHeaders = [
    "유형",
    "이름",
    "단체명",
    "조합원번호",
    "주민등록번호",
    "이메일",
    "연락처",
    "사업자번호",
    "법인번호",
    "상태",
    "주소",
    "가입구분",
    "가입일",
    "관리메모",
    "대표자명",
    "담당자명",
    "담당자 직함",
    "은행명", "계좌번호", "예금주",
  ];
  const paymentHeaders = [
    "유형",
    "이름·단체명",
    "조합원번호",
    "납입일",
    "금액",
    "입금자명",
    "메모",
    "거래 구분",
    "전화번호",
  ];
  const text = (v) => String(v ?? "").trim();
  function parse(wb, X, normalizeMember, memberPayload) {
    const ms = wb.Sheets["조합원"],
      ps = wb.Sheets["출자금 납입내역"], bs=wb.Sheets['계좌정보'];
    if (!ms && !ps && !bs)
      throw Error(
        "조합원 또는 출자금 납입내역 시트를 사용해 주세요. 양식 다운로드에서 두 시트 양식을 받을 수 있습니다.",
      );
    const read = (sheet) => {
      if (!sheet) return [];
      const range = sheet["!fullref"] || sheet["!ref"];
      if (range) {
        const b = X.utils.decode_range(range);
        if (b.e.r > 10000 || b.e.c > 100)
          throw Error("시트마다 500건 이내로 정리해 주세요.");
        if (sheet === ms) {
          let count = 0;
          for (let c = b.s.c; c <= b.e.c; c++)
            if (sheet[X.utils.encode_cell({r:b.s.r,c})]?.v === "추천인 조합원번호") count++;
          if (count > 1) throw Error("추천인 조합원번호 열은 한 개만 사용하세요.");
        }
      }
      const rows = root.MemberImportCells.rows(sheet,X,sheet===ms?'member':sheet===bs?'bank':'payment');
      if (rows.length > 500)
        throw Error("시트마다 500건까지 검사할 수 있습니다.");
      if (range)
        for (const [key, cell] of Object.entries(sheet))
          if (!key.startsWith("!") && cell?.f)
            throw Error("수식 대신 계산된 값을 붙여넣어 주세요.");
      return rows;
    };
    const memberRows = root.MemberImportExamples.split(read(ms)),
      paymentRows = root.MemberImportExamples.split(read(ps)),
      accountRows = root.MemberImportExamples.split(read(bs)),
      rawMembers = memberRows.real, rawPayments = paymentRows.real, legacyAccounts = accountRows.real,
      inlineAccounts=rawMembers.filter(r=>text(r["은행명"]||r["은행"])||text(r["계좌번호"])||text(r["예금주"])),
      rawAccounts=inlineAccounts.length?inlineAccounts:legacyAccounts,
      memberRaw=rawMembers.filter(r=>!inlineAccounts.includes(r)||text(r["유형"])||(!text(r["조합원번호"])&&!(text(r["이름"]||r["단체명"])&&text(r["연락처"]||r["전화번호"])))),
      members = memberRaw.map(r => normalizeMember(r, Number.isInteger(r.__rowNum__)?r.__rowNum__-1:rawMembers.indexOf(r))),
      errors = [];
    if(inlineAccounts.length&&legacyAccounts.length)throw Error("계좌정보가 두 시트에 있습니다. 조합원 시트 한 곳에 정리해 주세요.");
    const payload = memberPayload(members).map((r, i) => {
      delete r.capital_amount;
      delete r.capital_date;
      r._issues = [...(members[i].errors || [])];
      if (members[i].capital_amount || members[i].capital_date)
        r._issues.push("출자금은 납입내역 시트에 입력해 주세요.");
      return r;
    });
    for (const key of [
      "email",
      "member_id",
      "rrn",
      "business_number",
      "corp_number",
    ]) {
      const normalize = value => key === "email" ? text(value).toLowerCase()
        : ["rrn","business_number","corp_number"].includes(key) ? text(value).replace(/[ -]/g, "") : text(value);
      const label = {email:"이메일",member_id:"조합원번호",rrn:"주민번호",business_number:"사업자번호",corp_number:"법인번호"}[key];
      for (const r of payload) {
        const value = normalize(r[key]);
        const rows = payload.filter(other => value && normalize(other[key]) === value).map(other => other.row_no);
        if (rows.length > 1) r._issues.push(label + " 중복: 조합원 " + rows.join("·") + "행");
      }
    }
    const payment = rawPayments.map((r, i) => {
      const row = {
        row_no: Number.isInteger(r.__rowNum__) ? r.__rowNum__ + 1 : i + 2,
        member_type: text(r["유형"]),
        name: text(r["이름·단체명"] || r["이름"] || r["단체명"]),
        member_id: text(r["조합원번호"]),
        date: root.CapitalExcelImport.parseDate(
          r["납입일"],
          X,
          wb.Workbook?.WBProps?.date1904 === true,
        ),
        amount: root.CapitalExcelImport.parseAmount(r["금액"]),
        depositor: text(r["입금자명"]),
        note: text(r["메모"]),
        reference: text(r["거래 구분"]),
        ...(text(r["전화번호"]||r["연락처"]||r["휴대전화번호"]||r["휴대전화"]||r["휴대폰"]||r.phone)?{phone:text(r["전화번호"]||r["연락처"]||r["휴대전화번호"]||r["휴대전화"]||r["휴대폰"]||r.phone)}:{}),
        confirmed_duplicate: false,
        _issues: [],
      };
      if (
        !row.date ||
        row.amount === null ||
        (!row.member_id &&
          (!row.name || !["개인", "단체"].includes(row.member_type)))
      )
        row._issues.push("유형·이름 또는 조합원번호, 납입일·금액을 확인해 주세요.");
      if(row.phone&&!/^[0-9 ()+.-]+$/.test(row.phone))row._issues.push('전화번호 형식을 확인해 주세요.');
      return row;
    });
    const examples = {members:[...memberRows.samples,...accountRows.samples.map(row => ({...row,sheet:'계좌정보'}))],payments:paymentRows.samples};
    if (!payload.length && !payment.length && !rawAccounts.length && !examples.members.length && !examples.payments.length)
      errors.push("등록할 내용이 없습니다. 조합원 또는 출자금 납입내역 시트에 작성한 행을 확인해 주세요.");
    const sources = {members: {}, payments: {}, date1904: wb.Workbook?.WBProps?.date1904 === true};
    for (const [key, raw, rows] of [["members",memberRaw,payload],["payments",rawPayments,payment]])
      rows.forEach((row,i) => { sources[key][row.row_no] = {...raw[i]}; });
    return { data: { members: payload, payments: payment, mode: "groups", protocol: "existing-capital-1" }, errors, sources, accounts:rawAccounts, accountMembers:inlineAccounts.length>0, examples };
  }
  function create({
    client,
    getContext,
    ensureSpreadsheet,
    normalizeMember,
    memberPayload,
    refresh,
    canUseReferrals = () => false,
    downloadTemplate,
    registrationProgress = false,
    ensureBankImport = null,
  }) {
      let state = null,
      modal,
      file,
      status,
      summary,
      table,
      submit,
      check,
      clear,
      tab = "members",
      opener,
      activeProgress = null, retryConfirmation = null, bankController=null, bankPane=null, bankOpening=null;
    const context = () => getContext() || {},
      same = (s) => s === state && s.owner === context().owner && s.coopId === context().coopId,
      allowed = (s) => same(s) && context().allowed === true,
      visible = () =>
        modal?.classList.contains("show") && !root.frameElement?.hidden;
    const locked = (s) =>
        ["saving", "confirming", "uncertain", "result_checking"].includes(s?.phase),
      el = (tag, value) => {
        const n = document.createElement(tag);
        if (value !== undefined) n.textContent = value;
        return n;
      };
    function finishProgress(handle = activeProgress) {
      if (!handle) return;
      if (handle.dialog.open) handle.dialog.close();
      handle.dialog.remove();
      if (activeProgress === handle) activeProgress = null;
    }
    function finishRetryConfirmation(handle, yes=false, returnFocus=false) {
      if (!handle || retryConfirmation !== handle) return false;
      const {dialog,state:s,attempt,epoch,resolve} = handle;
      const focused = dialog.contains(document.activeElement);
      const current = same(s) && s.epoch === epoch && s.attempt === attempt && allowed(s) && visible();
      retryConfirmation = null;
      if (focused && current && dialog.open) dialog.close();
      dialog.remove();
      if (returnFocus && focused && current && document.hasFocus() && !submit.disabled
          && [dialog,modal,submit,document.body].includes(document.activeElement)) {
        submit.focus({preventScroll:true});
      }
      resolve(yes && current && s.phase === 'confirming');
      return true;
    }
    function confirmRetry(s, attempt, message) {
      return new Promise(resolve => {
        const dialog=el('dialog'),title=el('h2','회원·출자금 등록'),body=el('p',message),actions=el('div');
        dialog.className='member-workbook-progress';
        dialog.dataset.workbookRetryConfirm='';
        dialog.setAttribute('role','alertdialog');
        dialog.setAttribute('aria-modal','true');
        dialog.setAttribute('aria-labelledby','memberWorkbookRetryTitle');
        dialog.setAttribute('aria-describedby','memberWorkbookRetryMessage');
        title.id='memberWorkbookRetryTitle';title.className='h5';body.id='memberWorkbookRetryMessage';
        actions.className='d-flex flex-wrap justify-content-end gap-2';
        const cancel=el('button','취소'),accept=el('button','같은 요청으로 등록');
        cancel.type=accept.type='button';
        cancel.className='btn btn-outline-secondary';accept.className='btn btn-success';
        accept.dataset.workbookRetryYes='';
        actions.append(cancel,accept);dialog.append(title,body,actions);modal.append(dialog);
        const handle={dialog,state:s,attempt,epoch:s.epoch,resolve};retryConfirmation=handle;
        cancel.onclick=()=>finishRetryConfirmation(handle);
        accept.onclick=()=>finishRetryConfirmation(handle,true);
        dialog.addEventListener('cancel',e=>{e.preventDefault();finishRetryConfirmation(handle);});
        dialog.addEventListener('close',()=>finishRetryConfirmation(handle));
        dialog.addEventListener('keydown',e=>{
          e.stopPropagation();
          if(e.repeat&&(e.key==='Enter'||e.key===' '))e.preventDefault();
          if(e.key==='Escape'){e.preventDefault();finishRetryConfirmation(handle);}
        });
        try { dialog.showModal();cancel.focus({preventScroll:true}); }
        catch (_) { finishRetryConfirmation(handle); }
      });
    }
    function startProgress(s, recovering) {
      if (!registrationProgress || !same(s) || !allowed(s) || !visible()) return null;
      finishProgress();
      const dialog = el('dialog');
      dialog.className = 'member-workbook-progress';
      dialog.setAttribute('role', 'alertdialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-labelledby', 'memberWorkbookProgressTitle');
      dialog.setAttribute('aria-busy', 'true');
      dialog.tabIndex = -1;
      const title = el('h2', recovering ? '등록 여부 확인 중' : '등록 중');
      title.id = 'memberWorkbookProgressTitle';
      title.className = 'h5';
      const spinner = el('span');
      spinner.className = 'spinner-border text-primary';
      spinner.setAttribute('aria-hidden', 'true');
      const message = el('p', recovering ? '앞서 요청한 등록 결과를 확인하고 있습니다.' : '회원 정보를 등록하고 있습니다. 처리 결과가 나오면 알려드릴게요.');
      message.className = 'mt-3 mb-0';
      message.setAttribute('role', 'status');
      dialog.append(title, spinner, message);
      dialog.addEventListener('cancel', e => e.preventDefault());
      dialog.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') e.preventDefault(); });
      modal.append(dialog);
      const handle = { dialog, state: s }; activeProgress = handle;
      try { dialog.showModal(); dialog.focus({ preventScroll: true }); }
      catch (_) { finishProgress(handle); }
      return handle;
    }
    function pause() {
      if (!state) return;
      bankController?.pause();
      finishProgress();
      state.epoch++;
      state.ctl?.abort();
      if (["saving", "result_checking"].includes(state.phase)) {
        state.phase = "uncertain";
        if (state.attempt) { state.attempt.uncertain = true; state.attempt.retryable = false; }
        state.message = "등록 요청은 유지했습니다. 다시 열어 ‘등록 결과 확인’을 눌러 주세요.";
      }
      if (state.phase === "reading") state.phase = "pending";
      if (state.phase === "checking") state.phase = "needs_check";
      if (state.phase === "confirming") {
        state.phase = state.attempt?.uncertain ? "uncertain" : "ready";
        if (!state.attempt?.uncertain) state.attempt = null;
      }
      finishRetryConfirmation(retryConfirmation);
      render();
    }
    function syncContext() {
      bankController?.syncContext();
      if (!state) return;
      if (!same(state)) {
        pause();
        state = null;
        file.value = "";
        root.bootstrap.Modal.getInstance(modal)?.hide();
      } else if (!context().allowed) {
        pause();
        state.message = "현재 권한으로는 등록할 수 없습니다.";
      }
      render();
    }
    function build() {
      if (modal) return;
      modal = el("div");
      modal.id = "memberWorkbookModal";
      modal.className = "modal fade";
      modal.tabIndex = -1;
      modal.setAttribute("aria-labelledby", "memberWorkbookTitle");
      // The whole dialog must remain scrollable when its header/footer alone exceed a short viewport.
      const layout = el("style");
      layout.textContent = "#memberWorkbookModal dialog.member-workbook-progress{box-sizing:border-box;width:min(440px,calc(100vw - 32px));max-height:calc(100dvh - 32px);overflow:auto;margin:auto;padding:24px;border:1px solid #cbd5e1;border-radius:16px;background:#fff;color:#172033;word-break:keep-all;overflow-wrap:anywhere}#memberWorkbookModal dialog.member-workbook-progress::backdrop{background:#0f172a75}#memberWorkbookModal .modal-dialog-scrollable .modal-content{max-height:calc(100vh - var(--bs-modal-margin, .5rem)*2);max-height:calc(100dvh - var(--bs-modal-margin, .5rem)*2);overflow-y:auto}#memberWorkbookModal .modal-body{flex:0 0 auto;overflow:visible}@media(max-width:575.98px){#memberWorkbookModal .modal-footer{padding:8px;gap:8px}#memberWorkbookModal .modal-footer>button{flex:1 1 14rem;max-width:100%;min-width:0;min-height:44px;margin:0;padding:8px 12px;white-space:normal;word-break:keep-all;overflow-wrap:anywhere}}";
      document.head.append(layout);
      layout.textContent+='#memberWorkbookModal .modal-dialog{width:min(1140px,calc(100vw - 2rem));max-width:none;height:min(780px,calc(100dvh - 2rem));margin:1rem auto}#memberWorkbookModal .modal-content{height:100%}#memberWorkbookModal [data-sheet]{min-width:0;max-width:100%;white-space:normal;word-break:keep-all;overflow-wrap:anywhere}#memberWorkbookModal .member-bank-import-panel .table-responsive{max-height:min(45vh,360px);overflow:auto}';
      layout.textContent+='#memberWorkbookModal .workbook-payment-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem;align-items:start}#memberWorkbookModal .workbook-payment-pair>div{min-width:0}#memberWorkbookModal .workbook-payment-pair>div>:first-child{box-sizing:border-box;width:100%;height:2.875rem;margin:0}';
      modal.innerHTML =
        '<div class="modal-dialog modal-xl modal-dialog-scrollable"><div class="modal-content"><div class="modal-header"><h2 class="modal-title h5" id="memberWorkbookTitle">회원·출자금·계좌정보 통합 검토</h2><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="닫기"></button></div><div class="modal-body"><div class="d-flex gap-2 flex-wrap mb-3"><button type="button" class="btn btn-outline-success btn-sm" data-template>통합 양식 다운로드</button><button type="button" class="btn btn-outline-secondary btn-sm coop-workflow-help" data-help aria-label="통합 엑셀 업로드 도움말">?</button></div><label class="form-label" for="memberWorkbookFile">엑셀 파일</label><input id="memberWorkbookFile" class="form-control mb-2" type="file" accept=".xlsx,.xls"><p class="small text-muted">회원과 은행명·계좌번호·예금주는 조합원 시트에, 실제 입금은 출자금 납입내역 시트에 입력하세요. 목록에 없는 금융기관은 직접 입력할 수 있습니다. 기존 계좌는 비어 있는 항목만 보완하고 다른 값은 자동으로 바꾸지 않습니다. 기존 회원이 확인되면 출자금만 추가합니다. 파일 10MB·시트별 500건까지 검사합니다.</p><p data-status class="small" role="status" aria-live="polite"></p><p data-summary class="small fw-bold"></p><div class="d-flex gap-2 flex-wrap mb-2"><button type="button" class="btn btn-outline-secondary btn-sm" data-check>다시 검사</button><button type="button" class="btn btn-outline-secondary btn-sm" data-export>검토 목록 다운로드</button><button type="button" class="btn btn-outline-secondary btn-sm" data-clear>검토 비우기</button></div><div class="d-flex gap-2 mb-2" role="group" aria-label="검토 시트"><button type="button" class="btn btn-outline-primary btn-sm" data-sheet="members">조합원</button><button type="button" class="btn btn-outline-primary btn-sm" data-sheet="payments">출자금 납입내역</button></div><div class="table-responsive border rounded" style="max-height:45vh;overflow:auto"><table class="table table-sm align-middle mb-0" style="min-width:850px;table-layout:fixed"><thead></thead><tbody></tbody></table></div></div><div class="modal-footer"><button type="button" class="btn btn-secondary" data-bs-dismiss="modal">닫기</button><button type="button" class="btn btn-primary" data-submit>회원·납입내역 등록</button></div></div></div>';
      document.body.append(modal);
      const $ = (s) => modal.querySelector(s);
      $('[data-sheet="members"]').parentElement.classList.add('flex-wrap');
      bankPane=el('section');bankPane.hidden=true;bankPane.dataset.bankPane='';$('.table-responsive').after(bankPane);
      file = $("input[type=file]");
      status = $("[data-status]");
      status.style.whiteSpace = "pre-line";
      status.style.maxHeight = "8rem";
      status.style.overflow = "auto";
      summary = $("[data-summary]");
      table = $("table");
      submit = $("[data-submit]");
      submit.addEventListener('keydown',e=>{if(e.repeat&&(e.key==='Enter'||e.key===' '))e.preventDefault();});
      check = $("[data-check]");
      clear = $("[data-clear]");
      file.onchange = () => {
        if (!allowed(state) || locked(state) || bankController?.pending() || !file.files[0]) {restoreSelection(state?.file);return;}
        const selected = file.files[0];
        if (
          selected.size > 10 * 1024 * 1024 ||
          !/\.(xlsx|xls)$/i.test(selected.name)
        ) {
          restoreSelection(state.file);
          state.message = "10MB 이하의 엑셀(.xlsx, .xls) 파일을 선택해 주세요.";
          render(false);
          return;
        }
        state.fallback = state.data
          ? {
              file: state.file,
              data: state.data,
              review: state.review,
              acks: state.acks,
              rechecks: state.rechecks,
              errors: state.errors,
              dirty: state.dirty,
              phase: state.phase,
              sources: state.sources,
              failures: state.failures,
              examples: state.examples,
              accounts:state.accounts, accountMembers:state.accountMembers, bankRows:state.bankRows,
            }
          : null;
        pause();
        state.file = selected;
        state.selectInitialSheet = true;
        state.data = null;
        state.review = null;
        state.acks = new Map();
        state.rechecks = new Set();
        state.attempt = null;
        state.dirty = true;
        const snapshot=state,ticket=state.epoch;
        const read=()=>{if(same(snapshot)&&snapshot.epoch===ticket&&snapshot.file===selected&&allowed(snapshot)&&visible())void readFile();};
        if(visible())read();else modal.addEventListener('shown.bs.modal',read,{once:true});
      };
      check.onclick = () => void (state?.data ? review() : readFile());
      submit.onclick = () => void save();
      clear.onclick = async () => {
        const s = state;
        if (!s || !allowed(s) || locked(s) || bankController?.pending()) return;
        const epoch = s.epoch;
        if (
          !(await root.CoopDialog.confirm("이 파일의 회원·출자금·계좌 검토 초안을 버릴까요? 이미 반영한 자료는 바뀌지 않습니다.")) ||
          !same(s) ||
          s.epoch !== epoch ||
          !allowed(s) ||
          !visible()
        )
          return;
        pause();
        bankController?.resetDraft();
        state = null;
        file.value = "";
        const originalOpener = opener;
        open();
        opener = originalOpener;
        file.focus({ preventScroll: true });
        root.ErpWorkspaceResume?.checkpoint(file);
      };
      const download = (action) => {
        const s = state,
          epoch = s?.epoch;
        void action().catch(() => {
          if (same(s) && s.epoch === epoch && allowed(s) && visible()) {
            s.message = "파일을 내려받지 못했습니다. 다시 시도해 주세요.";
            render(false);
          }
        });
      };
      $("[data-template]").onclick = () => download(template);
      $("[data-help]").onclick = () =>
        void root.CoopDialog.alert(
          (typeof stakeholderOn==='function'&&stakeholderOn()?'조합원 시트 이해관계자유형(선택): 생산자, 소비자, 직원, 자원봉사자, 후원자 중 하나를 입력하세요.\n':'')+"통합 양식은 어떻게 쓰나요?\n‘조합원’에는 명부에 새로 넣을 회원을 한 줄씩, ‘출자금 납입내역’에는 실제 입금을 한 줄씩 적습니다. 회원만 등록하면 조합원 시트만 사용하고, 출자금을 함께 등록할 때만 출자금 등록 권한을 추가로 확인합니다. 동명이인과 같은 연락처는 등록할 수 있습니다. 납입내역은 이름·전화번호로 기존 조합원을 찾고, 여러 명이 겹치면 검토 목록에서 직접 선택합니다. 조합원번호를 아는 경우에는 그대로 사용할 수 있습니다. 이미 명부에 있는 회원은 납입내역 시트만 사용해도 됩니다. 두 시트에 함께 들어 있다면 조합원번호·주민번호 등으로 같은 회원인지 확인한 뒤 기존 회원의 출자금만 추가합니다. 회원 정보는 덮어쓰지 않습니다.\n\n계좌정보도 함께 올리려면\n‘조합원’ 시트의 은행명·계좌번호·예금주를 입력하고 조합원 검토 아래에서 확인하세요. 신규 회원은 회원 등록이 확인된 뒤 같은 파일에서 계좌 연결을 다시 검사해 주세요. 기존 회원의 정보나 출자금 없이 계좌정보만 작성해도 됩니다.\n\n이메일이 없는 기존 회원은요?\n명부 등록에서는 이메일을 비워 둘 수 있습니다. 임의의 이메일을 만들지 마세요. 명부 등록과 로그인 계정 생성은 별개이며, 이메일 로그인에는 본인의 실제 이메일 인증·계정 연결이 필요합니다.\n\n같은 날 같은 금액을 두 번 냈다면\n통장 거래번호·입금 시각 등 서로 다른 거래 구분을 적고 각 별도 입금을 확인하세요. 거래 구분을 수정하면 다시 확인해야 합니다.\n\n확인할 행이 있다면\n신규 회원과 연결된 납입내역은 함께 등록합니다. 기존 회원은 납입일이나 금액이 다르면 미확인 입금과 별도로 등록할 수 있습니다. ‘남은 행 다운로드’에서 입력값과 사유를 받아 수정한 뒤 다시 올리세요. 이미 등록한 납입은 다시 등록하지 않고 건너뜁니다. 남은 납입에 필요한 기존 회원 정보는 다운로드에 함께 남습니다.",
          { title: "회원·출자금 함께 등록" },
        );
      $("[data-export]").textContent = "남은 행 다운로드";
      $("[data-export]").onclick = () => download(exportReview);
      for (const b of modal.querySelectorAll("[data-sheet]"))
        b.onclick = () => {
          if(locked(state)||bankController?.pending())return;
          bankController?.pause();tab = b.dataset.sheet;
          render();if(tab==='members')void openAccounts();
        };
      modal.addEventListener("hide.bs.modal", (e) => {
        if (state?.phase === "saving") {
          e.preventDefault();
          return;
        }
        pause();
      });
      modal.addEventListener("hidden.bs.modal", () => {
        const focused=document.activeElement;
        if (state&&opener?.isConnected&&allowed(state)&&!root.frameElement?.hidden&&!modal.classList.contains('show')&&!document.querySelector('.modal.show,dialog[open]')&&(focused===document.body||focused===modal||modal.contains(focused))&&opener.getClientRects().length&&!opener.disabled) opener.focus({ preventScroll: true });
      });
      modal.addEventListener('keydown',event=>{if(event.key!=='Tab'||root.CoopDialog?.hasPending?.()||event.target.closest?.('[role="alertdialog"],dialog[open]'))return;const nodes=[...modal.querySelectorAll('button,input,select,textarea,[tabindex]')].filter(n=>!n.disabled&&n.tabIndex>=0&&!n.closest('[hidden],[inert]')&&n.getClientRects().length);const index=nodes.indexOf(document.activeElement);if(index<0||(!event.shiftKey&&index===nodes.length-1)||(event.shiftKey&&index===0)){event.preventDefault();(event.shiftKey?nodes.at(-1):nodes[0])?.focus();}});
      root.addEventListener("beforeunload", (e) => {
        if (state?.dirty || bankController?.hasUnsaved()) {
          e.preventDefault();
          e.returnValue = "";
        }
      });
      if (root.frameElement)
        new MutationObserver(() => {
          if (root.frameElement.hidden) pause();
        }).observe(root.frameElement, {
          attributes: true,
          attributeFilter: ["hidden"],
        });
    }
    function renderRows() {
      if (!modal) return;
      const s = state,
        head = table.tHead,
        body = table.tBodies[0];
      head.replaceChildren();
      body.replaceChildren();
      for (const b of modal.querySelectorAll("[data-sheet]"))
        b.setAttribute("aria-pressed", String(b.dataset.sheet === tab));
      const hr = el("tr");
      for (const t of tab === "members"
        ? ["행", "유형", "이름·단체명", ...(typeof stakeholderOn==='function'&&stakeholderOn()?['이해관계자유형']:[]), ...(canUseReferrals() ? ["추천인 조합원번호"] : []), "검사 결과"]
        : ["행", "유형·이름", "납입일", "금액", "검사 결과", "거래 구분·확인"])
        hr.append(el("th", t));
      head.append(hr);
      const rows = s?.data?.[tab] || [],
        results = new Map((s?.review?.[tab] || []).map((r) => [r.row_no, r]));
      root.MemberImportExamples.append(body,s?.data ? s.examples?.[tab] || [] : [],hr.children.length);
      for (const row of rows) {
        const r = results.get(row.row_no),
          tr = el("tr");
        const values =
          tab === "members"
            ? [
                row.row_no,
                row.member_type,
                row.name,
                ...(typeof stakeholderOn==='function'&&stakeholderOn()?[stakeholderNames[row.stakeholder_type]||'—']:[]),
                ...(canUseReferrals() ? [row.referrer_number || "—"] : []),
                r?.existing ? "기존 조합원 · 출자금 연결" : r?.skipped ? "이 파일에서 등록 완료" : s.phase === "saved"
                  ? "등록 완료"
                  : s.failures?.[tab]?.[row.row_no] || row._issues?.filter(issue => !(r?.email_checked === true && typeof issue === "string" && issue.startsWith("이메일 중복:"))).join(" / ") || r?.reason || (r ? "등록 가능" : "검사 전"),
              ]
            : [
                row.row_no,
                [row.member_type, r?.name || row.name || row.member_id]
                  .filter(Boolean)
                  .join(" · "),
                row.date || "날짜 확인",
                row.amount == null
                  ? "금액 확인"
                  : row.amount.toLocaleString("ko-KR") + "원",
                r?.skipped ? "이 파일에서 등록 완료" : s.phase === "saved"
                  ? "등록 완료"
                  : s.rechecks?.has(row.row_no)
                    ? "재확인 필요"
                    : s.failures?.[tab]?.[row.row_no] || row._issues?.join(" / ") ||
                    (r?.status === "error" ? r.reason : "") ||
                    (r?.needs_confirmation && !row.confirmed_duplicate
                      ? "별도 입금 확인 필요"
                      : r?.needs_confirmation && row.confirmed_duplicate
                        ? "별도 입금 확인됨"
                          : r
                            ? r.reason || "등록 가능"
                          : "검사 전"),
              ];
        for (const v of values) {
          const td = el("td", v);
          td.style.overflowWrap = "anywhere";
          tr.append(td);
        }
        const match=(s.matches?.[tab]||[]).find(x=>x.row_no===row.row_no);
        root.CapitalMemberMatching?.render(tr.children[tab==='members'?3:4],match,{
          source:row,enabled:allowed(s)&&s.phase==='ready'&&!r?.skipped,
          onChoose:id=>changeMatch(tab,row,id),onSearch:value=>changeMatch(tab,row,'',value)
        });
        if (tab === "payments") {
          const resultCell = tr.lastElementChild;
          const select = resultCell.querySelector(".capital-target-match select");
          const td = el(select ? "div" : "td"),
            input = el("input");
          input.className = "form-control form-control-sm";
          input.maxLength = 200;
          input.value = row.reference;
          input.setAttribute("aria-label", row.row_no + "행 거래 구분");
          input.placeholder = "통장 거래번호·입금 시각";
          input.disabled =
            r?.skipped === true || s.phase === "saved" ||
            !allowed(s) ||
            locked(s) ||
            ["reading", "checking"].includes(s.phase);
          input.oninput = () => {
            if (
              !allowed(s) ||
              locked(s) ||
              ["reading", "checking", "saved"].includes(s.phase)
            ) {
              input.value = row.reference;
              return;
            }
            row.reference = input.value;
            row.confirmed_duplicate = false;
            s.acks.delete(row.row_no);
            s.rechecks.add(row.row_no);
            s.epoch++;
            s.review = null;
            s.attempt = null;
            s.phase = "needs_check";
            s.dirty = true;
            s.message = "거래 구분을 입력했습니다. 다시 검사를 눌러 주세요.";
            resultCell.firstChild.textContent = "재확인 필요";
            if (select) select.disabled = true;
            const confirmation = td.querySelector("button");
            if (confirmation) {
              confirmation.textContent = "재확인 필요";
              confirmation.classList.remove("btn-outline-success");
              confirmation.classList.add("btn-outline-warning");
              confirmation.disabled = true;
            }
            for (const button of table.tBodies[0].querySelectorAll("button")) {
              button.disabled = true;
            }
            render(false);
          };
          td.append(input);
          if (r?.needs_confirmation || s.rechecks?.has(row.row_no)) {
            const b = el(
              "button",
              s.rechecks?.has(row.row_no) ? "재확인 필요" : row.confirmed_duplicate ? "별도 입금 확인됨" : "별도 입금 확인",
            );
            b.type = "button";
            b.className =
              "btn btn-sm mt-1 " +
              (row.confirmed_duplicate
                ? "btn-outline-success"
                : "btn-outline-warning");
            b.disabled =
              !allowed(s) ||
              !readyForConfirm(s) ||
              locked(s) ||
              !text(row.reference) ||
              row.confirmed_duplicate;
            b.onclick = () => void confirmDuplicate(row);
            td.append(b);
          }
          if (select) {
            // Keep both controls on one track, below the variable-length match hint.
            const box = select.parentElement, search = select.nextElementSibling;
            const pair = el("div"), member = el("div");
            pair.className = "workbook-payment-pair mt-1";
            select.classList.remove("mt-1");
            member.append(select, search);
            pair.append(member, td);
            box.append(pair);
            resultCell.colSpan = 2;
          } else tr.append(td);
        }
        body.append(tr);
      }
    }
    function changeMatch(sheet,row,id,lookup){
      const s=state;if(!s||!allowed(s)||s.phase!=='ready'||!visible())return;
      s.choices=root.CapitalMemberMatching.choose(s.choices,sheet,row.row_no,id,lookup);
      for(const p of s.data.payments){p.confirmed_duplicate=false;s.acks.delete(p.row_no);}
      s.attempt=null;s.dirty=true;void review();
    }
    function ready(s) {
      return (
        !bankController?.pending() && !!(s?.data?.members.length||s?.data?.payments.length) &&
        s?.phase === "ready" &&
        s.review &&
        !s.errors?.length &&
        (s.review.members.some(r => r.eligible === true) || s.review.payments.some(r => r.eligible === true) ||
        (["members", "payments"].every((k) =>
          s.review[k].every((r) => r.status === "ready"),
        ) &&
        s.review.payments.every(
          (r) =>
            !r.needs_confirmation ||
            s.data.payments.find((p) => p.row_no === r.row_no)
              ?.confirmed_duplicate,
        ) && [...s.review.members,...s.review.payments].every(r => r.eligible === undefined)))
      );
    }
    function render(rows = true) {
      if (!modal) return;
      const s = state,
        can = !!s && allowed(s),
        busy = locked(s) || !!bankController?.pending() || ["reading", "checking"].includes(s?.phase);
      file.disabled = !can || busy;
      check.disabled = !can || busy || !s.file;
      clear.disabled = !can || busy || !s.file;
      modal.querySelector('[data-export]').disabled = !can || busy || !(s?.data?.members.length || s?.data?.payments.length || s?.accounts?.length);
      submit.disabled = !can || (!ready(s) && s.phase !== "uncertain");
      submit.hidden=!!s?.accounts?.length&&!s?.data?.members.length&&!s?.data?.payments.length;bankPane.hidden=tab!=='members'||!s?.accounts?.length||['reading','checking'].includes(s?.phase);table.parentElement.hidden=tab==='members'&&!s?.data?.members.length&&!s?.examples?.members.length&&!!s?.accounts?.length;
      const counts=can&&s?.data?s.data:null;
      const accountCount=counts?(s.accounts?.length||0):0;
      for (const b of modal.querySelectorAll('[data-sheet]')) {
        const key=b.dataset.sheet;
        const label=key==='members'?'조합원':'출자금 납입내역';
        b.disabled=!can||busy;
        b.setAttribute('aria-pressed',String(key===tab));
        if(!counts){b.textContent=label;continue;}
        const details=key==='members'
          ? [counts.members.length||!accountCount?counts.members.length+'명':'',accountCount?'계좌 '+accountCount+'건':''].filter(Boolean).join(' · ')
          : counts.payments.length+'건';
        b.textContent=label+' ('+details+')';
      }
      clear.hidden=false;check.hidden=false;modal.querySelector('[data-export]').hidden=false;
      submit.textContent =
        s?.phase === "result_checking" ? "등록 결과 확인 중…" : s?.phase === "uncertain" ? (s.attempt?.retryable ? "같은 요청으로 등록" : "등록 결과 확인") : registrationProgress ? "등록" : "등록 가능한 묶음 등록";
      status.textContent = s?.message || "";
      const eligibleMembers = s?.review?.members.filter(r => r.eligible === true).length || 0;
      const eligiblePayments = s?.review?.payments.filter(r => r.eligible === true).length || 0;
      const existingMembers = s?.review?.members.filter(r => r.existing === true).length || 0;
      const skippedMembers = s?.review?.members.filter(r => r.skipped === true).length || 0;
      const skippedPayments = s?.review?.payments.filter(r => r.skipped === true).length || 0;
      summary.textContent = s?.data
        ? "신규 회원 " +
          (s.data.members.length - existingMembers - skippedMembers) +
          "명 · 납입 " +
          (s.data.payments.length - skippedPayments) +
          "건 / " +
          (s.data.payments.some(r => r.amount === null) ? "금액 확인 필요" : s.data.payments.filter(row => !s.review?.payments.some(r => r.row_no === row.row_no && r.skipped))
            .reduce((n, r) => n + BigInt(r.amount || 0), 0n)
            .toLocaleString("ko-KR") +
          "원") + (existingMembers ? " · 기존 조합원 연결 " + existingMembers + "명" : "") + (skippedMembers + skippedPayments ? " · 이미 등록 " + (skippedMembers + skippedPayments) + "행 제외" : "") + (s.review ? " · 지금 등록 가능: 회원 " + eligibleMembers + "명·납입 " + eligiblePayments + "건" : "")
        : "";
      const examples = counts ? (s.examples?.members.length || 0) + (s.examples?.payments.length || 0) : 0;
      if (examples) summary.textContent += " · " + root.MemberImportExamples.summary(examples);
      if (rows) renderRows();
    }
    function restoreSelection(selected) {
      try {
        const transfer = new root.DataTransfer();
        if (selected) transfer.items.add(selected);
        file.files = transfer.files;
      } catch (_) {
        file.value = "";
      }
    }
    async function readFile() {
      const s = state;
      if (!s || !allowed(s) || locked(s) || !s.file || !visible()) return;
      const epoch = ++s.epoch;
      s.phase = "reading";
      s.message = "통합 파일의 내용을 읽는 중입니다…";
      render();
      try {
        if (s.file.size > 10 * 1024 * 1024)
          throw Error("파일은 10MB 이하로 선택해 주세요.");
        await ensureSpreadsheet();
        const current=()=>same(s)&&s.epoch===epoch&&allowed(s)&&visible();
        if(!current())return;
        const handed=takeMemberFile(s.file);
        const bytes=handed?null:await s.file.arrayBuffer();
        if(!current())return;
        const source=handed?{book:handed,protectedFile:true}:await readMemberOffice(bytes,{type:'array',cellDates:false},modal,current);
        if(!current())return;
        const parsed = parse(
          source.book,
          root.XLSX,
          normalizeMember,
          memberPayload,
        );
        s.bankRows=null;
        if(source.protectedFile&&parsed.accounts.length){
          const bank=await ensureBankImport();
          if(!current())return;
          s.bankRows=bank.parse(source.book,root.XLSX,{integrated:true});
        }
        if (s.selectInitialSheet) {
          tab = parsed.data.members.length || parsed.accounts.length || (!parsed.data.payments.length && !parsed.examples.payments.length) ? 'members' : 'payments';
          s.selectInitialSheet = false;
        }
        s.data = parsed.data;
        s.choices={};s.matches=null;
        s.sources = parsed.sources;
        s.failures = null;
        s.fallback = null;
        s.errors = parsed.errors;s.accounts=parsed.accounts;s.accountMembers=parsed.accountMembers;s.examples=parsed.examples;
        if (!s.data.members.length && !s.data.payments.length && !s.accounts.length &&
            (s.examples.members.length || s.examples.payments.length)) {
          s.phase = "needs_check"; s.dirty = false; s.message = "등록할 행이 없습니다.";
          bankController?.resetDraft();
          root.ErpWorkspaceResume?.checkpoint?.(file);
          render();
          return;
        }
        s.phase = "needs_check";
        if (parsed.errors.length) {
          s.message = parsed.errors.join("\n");
          render();
          return;
        }
        bankController?.resetDraft();
        if(!s.data.members.length&&!s.data.payments.length){s.phase='ready';s.review=null;s.message='조합원 검토 아래에서 연결할 회원과 금융기관을 확인해 주세요.';render();await openAccounts();}
        else {render();await review();if(tab==='members')await openAccounts();}
      } catch (e) {
        if (same(s) && s.epoch === epoch) {
          if (s.fallback) {
            Object.assign(s, s.fallback);
            s.fallback = null;
            s.selectInitialSheet = false;
            restoreSelection(s.file);
          } else s.phase = "pending";
          s.message = /[가-힣]/.test(e.message || "")
            ? e.message
            : "파일을 읽지 못했습니다. 양식과 파일을 확인하고 다시 선택해 주세요.";
          render();
        }
      }
    }
    async function request(action, payload, key, signal, frozenMatch, coopId = context().coopId) {
      const M=root.CapitalMemberMatching;
      const matching=frozenMatch !== undefined ? frozenMatch : (M?.needed('workbook',payload)?M.envelope(payload,state?.choices):null);
      let q = matching?client.rpc('capital_member_matching_admin',{
        p_action:action,p_coop_id:coopId,p_kind:'workbook',p_data:matching,p_request_key:key||null
      }):client.rpc("member_workbook_admin", {
        p_action: action,
        p_coop_id: coopId,
        p_data: payload,
        p_request_key: key || null,
      });
      if (signal && q.abortSignal) q = q.abortSignal(signal);
      const r = await q;
      if (r.error) throw r.error;
      return r.data;
    }
    async function review() {
      const s = state;
      if (!s || !allowed(s) || locked(s) || !s.data || !visible()) return;
      if(!s.data.members.length&&!s.data.payments.length){s.phase=s.accounts?.length?'ready':'needs_check';s.review=null;render();return;}
      if (s.errors?.length) {
        s.message = s.errors.join("\n");
        render();
        return;
      }
      const epoch = ++s.epoch;
      s.phase = "checking";
      s.review = null;
      s.message = "조합원 연결과 기존 납입 내역을 확인하는 중입니다…";
      s.ctl?.abort();
      s.ctl = new AbortController();
      render();
      let timer;
      try {
        const r = await Promise.race([
          request("preview", s.data, null, s.ctl.signal),
          new Promise((_, reject) => {
            timer = setTimeout(() => {
              s.ctl.abort();
              reject(Error("조회 시간이 길어졌습니다. 다시 검사해 주세요."));
            }, 15000);
          }),
        ]);
        if (!same(s) || s.epoch !== epoch || !allowed(s) || !visible()) return;
        if(r.matches){s.matches=r.matches;s.choices=root.CapitalMemberMatching.accept(s.choices,r.matches);}
        if (
          r?.outcome !== "preview" ||
          !r.expected ||
          !Array.isArray(r.members) ||
          !Array.isArray(r.payments) ||
          r.members.length !== s.data.members.length ||
          r.payments.length !== s.data.payments.length ||
          ["members", "payments"].some((k) =>
            new Set(r[k].map(x => x.row_no)).size !== s.data[k].length || r[k].some(
              (x) =>
                !s.data[k].some((v) => v.row_no === x.row_no) ||
                !["ready", "error", "existing", "done"].includes(x.status) ||
                (x.status === "existing" && (k !== "members" || x.existing !== true || x.eligible !== false || x.skipped)) ||
                (x.status === "done" && (x.skipped !== true || x.eligible !== false || x.existing)) ||
                (!["existing", "done"].includes(x.status) && (x.existing || x.skipped)),
            ),
          )
        )
          throw Error("검사 결과를 확인하지 못했습니다. 다시 검사해 주세요.");
        let changedAcknowledgement = false;
        for (const p of s.data.payments) {
          const current = r.payments.find((x) => x.row_no === p.row_no);
          if (
            p.confirmed_duplicate &&
            s.acks.get(p.row_no) !== acknowledgement(current)
          ) {
            p.confirmed_duplicate = false;
            s.acks.delete(p.row_no);
            changedAcknowledgement = true;
          }
        }
        if (changedAcknowledgement) {
          s.phase = "needs_check";
          return await review();
        }
        s.review = r;
        s.failures = null;
        s.rechecks.clear();
        s.phase = "ready";
        s.message = ["members", "payments"].some((k) =>
          r[k].some((x) => x.status === "error"),
        )
          ? "확인할 행은 남겨두고 등록 가능한 묶음부터 등록할 수 있습니다. 남은 행은 내려받아 수정해 주세요."
          : r.payments.some(
                (x) =>
                  x.needs_confirmation &&
                  !s.data.payments.find((p) => p.row_no === x.row_no)
                    ?.confirmed_duplicate,
              )
            ? "같은 날짜·금액은 거래 구분을 입력하고 별도 입금임을 확인해 주세요."
            : "검토 내용을 확인한 뒤 등록해 주세요.";
      } catch (e) {
        if (same(s) && s.epoch === epoch) {
          s.phase = "needs_check";
          s.message =
            e.code === "42501"
              ? root.CapitalExcelImport.errorMessage(e,{action:'preview',subject:s.data.payments.length?'출자금':'조합원'})
              : e.message || "다시 검사해 주세요.";
        }
      } finally {
        clearTimeout(timer);
        if (same(s) && s.epoch === epoch) render();
      }
    }
    const acknowledgement = (r) =>
      JSON.stringify([
        r?.target,
        r?.snapshot,
        r?.existing_count,
        r?.date,
        r?.amount,
        r?.reference,
      ]);
    async function confirmDuplicate(row) {
      const s = state;
      if (!s || !allowed(s) || !readyForConfirm(s) || !text(row.reference))
        return;
      const epoch = s.epoch,
        ref = row.reference;
      const reviewed = s.review.payments.find((r) => r.row_no === row.row_no);
      const yes = await root.CoopDialog.confirm(
        (reviewed?.name || row.name || row.member_id) +
          "\n" +
          row.date +
          " · " +
          row.amount.toLocaleString("ko-KR") +
          "원\n거래 구분: " +
          ref +
          "\n\n통장에서 확인한 별도 입금인가요?",
        { title: "같은 날짜·금액 확인", confirmText: "별도 입금 확인" },
      );
      if (
        !yes ||
        !same(s) ||
        s.epoch !== epoch ||
        row.reference !== ref ||
        !allowed(s) ||
        !visible()
      )
        return;
      row.confirmed_duplicate = true;
      s.acks.set(row.row_no, acknowledgement(reviewed));
      await review();
      if (
        same(s) &&
        s.epoch === epoch + 1 &&
        allowed(s) &&
        visible() &&
        s.phase === "ready"
      )
        modal
          .querySelector('input[aria-label="' + row.row_no + '행 거래 구분"]')
          ?.focus({ preventScroll: true });
    }
    const readyForConfirm = (s) => s.phase === "ready";
    async function save() {
      const s = state;
      if (
        !s ||
        !allowed(s) ||
        !visible() ||
        (!ready(s) && s.phase !== "uncertain")
      )
        return;
      if (s.phase === "uncertain" && !s.attempt?.retryable) return checkResult(s);
      if (!s.attempt)
        s.attempt = {
          key: root.crypto.randomUUID(),
          coopId: s.coopId,
          payload: JSON.parse(
            JSON.stringify({ ...s.data, expected: s.review.expected }),
          ),
          uncertain: false,
          writes: new Set(),
          writeRevision: 0,
          refusal: null,
          memberCount: s.review.members.filter(r => r.eligible ?? r.status === "ready").length,
          paymentCount: s.review.payments.filter(r => r.eligible ?? r.status === "ready").length,
          emailClearedCount: s.review.members.filter(r => r.eligible === true && r.email_resolution === "personal_cleared").length,
          managerLinkCount: s.review.members.filter(r => r.eligible === true && r.email_resolution === "manager_link").length,
          hasUnresolved: [...s.review.members,...s.review.payments].some(r => !r.existing && !r.skipped && (r.eligible === false || r.status === "error")),
        };
      const attempt = s.attempt,
        epoch = s.epoch, wasUncertain=attempt.uncertain, submitFocused=document.activeElement===submit;
      if(attempt.matchData === undefined)attempt.matchData=root.CapitalMemberMatching?.needed('workbook',attempt.payload)?root.CapitalMemberMatching.envelope(attempt.payload,s.choices):null;
      s.phase = "confirming";
      render();
      const yes = await (wasUncertain ? confirmRetry(s,attempt,
        "서버에서 아직 등록 결과가 확인되지 않았습니다. 처음 요청한 내용 그대로 다시 등록할까요? 앞선 요청이 처리됐다면 같은 결과를 확인하며 중복 등록하지 않습니다.")
        : root.CoopDialog.confirm(
        (attempt.memberCount ? "신규 회원 " + attempt.memberCount + "명과 납입 " : "납입 ") +
          attempt.paymentCount +
          "건을 등록할까요?" + (attempt.emailClearedCount ? "\n개인 " + attempt.emailClearedCount + "명의 중복 이메일은 빈칸으로 등록합니다." : "") + (attempt.managerLinkCount ? "\n단체 " + attempt.managerLinkCount + "건은 같은 이메일의 개인을 관리자로 연결하고 단체 이메일은 비워 둡니다." : "") + (attempt.hasUnresolved ? "\n확인할 묶음은 검토 목록에 남습니다." : ""),
        { title: "회원·출자금 등록", confirmText: "등록" },
      ));
      if (!same(s) || s.epoch !== epoch || s.attempt !== attempt || s.phase !== 'confirming' || !allowed(s) || !visible()) return;
      if (!yes) {
        s.phase = attempt.uncertain ? "uncertain" : "ready";
        if (!attempt.uncertain) s.attempt = null;
        render();
        if(submitFocused&&!submit.disabled&&visible()&&document.visibilityState!=='hidden'&&[document.body,modal,submit].includes(document.activeElement)){
          let activeFrame=true;
          try{if(root.frameElement)activeFrame=root.parent.document.activeElement===root.frameElement;}catch(_){activeFrame=false;}
          if(activeFrame)submit.focus({preventScroll:true});
        }
        return;
      }
      s.phase = "saving";
      attempt.retryable = false;
      const run = {}; attempt.run = run;
      attempt.writes.add(run);
      s.message = "회원과 납입 내역을 등록하는 중입니다…";
      render();
      const progress = startProgress(s, attempt.uncertain);
      let resultNotice = null;
      // UI deadline only. Never cancel a possibly committed write or create a new key.
      const deadline = setTimeout(() => {
        if (!same(s) || s.attempt !== attempt || attempt.run !== run || s.epoch !== epoch || s.phase !== 'saving') return;
        attempt.uncertain = true;
        s.phase = "uncertain";
        s.message = "등록에 시간이 걸리고 있습니다. 파일과 검토 내용은 유지했어요. ‘등록 결과 확인’으로 처리 상태를 확인해 주세요. 창을 닫아도 이 요청은 유지됩니다.";
        finishProgress(progress);
        render();
      }, Math.min(60000, 20000 + Math.ceil((attempt.memberCount + attempt.paymentCount) / 100) * 5000));
      try {
        const r = await request("apply", attempt.payload, attempt.key,null,attempt.matchData,attempt.coopId);
        if (!same(s) || s.attempt !== attempt) return;
        if (!allowed(s)) {
          attempt.uncertain = true;
          s.phase = "uncertain";
          s.message =
            "등록 결과는 권한 확인 후 같은 요청으로 다시 확인해 주세요.";
          render();
          return;
        }
        resultNotice = await acceptResult(s, attempt, r, epoch);
      } catch (e) {
        if (!same(s) || s.attempt !== attempt) return;
        const refused = ["22023", "PT409", "42501", "55000"].includes(e.code);
        if (refused) attempt.refusal = {
          code: e.code,
          message: e.code === '42501'
            ? root.CapitalExcelImport.errorMessage(e,{action:'apply',subject:s.data.payments.length?'출자금':'조합원'})
            : e.hint || "입력이나 현재 상태를 다시 검사해 주세요.",
        };
        if (attempt.run !== run) return;
        // The active status read owns the UI. Keep refusal evidence above, but
        // let that read finish before offering a fresh check after settlement.
        if (s.phase === "result_checking") return;
        if (!wasUncertain && !attempt.uncertain && refused && attempt.writes.size === 1) {
          s.attempt = null;
          s.phase = "needs_check";
          s.review = null;
          s.message = e.code==='42501'?root.CapitalExcelImport.errorMessage(e,{action:'apply',subject:s.data.payments.length?'출자금':'조합원'})
            :e.hint || "입력이나 현재 상태를 다시 검사해 주세요.";
        } else {
          attempt.uncertain = true;
          attempt.retryable = false;
          s.phase = "uncertain";
          s.message = attempt.refusal
            ? attempt.refusal.message + "\n‘등록 결과 확인’으로 앞선 요청의 처리 여부를 확인해 주세요."
            : "등록 여부를 아직 확인하지 못했습니다. 입력·파일은 유지했어요. ‘등록 결과 확인’을 눌러 주세요.";
        }
        resultNotice = s.message;
        render();
        if (retryConfirmation?.attempt === attempt && finishRetryConfirmation(retryConfirmation,false,true)) resultNotice = null;
      } finally {
        attempt.writes.delete(run);
        attempt.writeRevision++;
        clearTimeout(deadline);
        finishProgress(progress);
        if (registrationProgress && resultNotice && same(s) && s.epoch === epoch && allowed(s) && visible()) {
          await root.CoopDialog.alert(resultNotice, { title: s.phase === 'saved' ? '등록 완료' : s.phase === 'uncertain' ? '등록 여부 확인 필요' : '등록 결과' });
        }
      }
    }
    async function checkResult(s) {
      const attempt = s.attempt;
      if (!attempt || !allowed(s) || !visible() || s.phase !== 'uncertain') return;
      const epoch = s.epoch, run = {}, writeRevision = attempt.writeRevision,
        writesSettled = attempt.writes.size === 0;
      attempt.readRun = run; attempt.retryable = false;
      s.phase = 'result_checking'; s.message = '처음 요청한 등록 결과를 확인하고 있습니다…'; render();
      const ctl = new AbortController(); s.ctl = ctl;
      let timer;
      const current = () => same(s) && s.attempt === attempt && attempt.readRun === run && s.epoch === epoch && allowed(s) && visible();
      try {
        const r = await Promise.race([
          request('status',attempt.payload,attempt.key,ctl.signal,attempt.matchData,attempt.coopId),
          new Promise((_,reject) => {timer=setTimeout(()=>{ctl.abort();reject(Error('RESULT_TIMEOUT'));},15000);})
        ]);
        if (!current()) return;
        if (['saved','partial'].includes(r?.outcome)) {
          const notice = await acceptResult(s,attempt,r,epoch);
          if (registrationProgress && same(s) && s.epoch === epoch && allowed(s) && visible()) await root.CoopDialog.alert(notice,{title:s.phase==='saved'?'등록 완료':'등록 결과'});
        } else if (r?.outcome === 'pending' || r?.outcome === 'not_found') {
          // A refusal cannot release an older unresolved dispatch. The result read
          // must start and finish after every local same-key apply has settled.
          const canRecheck = r.outcome === 'not_found' && attempt.refusal && writesSettled &&
            attempt.writes.size === 0 && attempt.writeRevision === writeRevision;
          if (canRecheck) {
            s.attempt = null;
            s.epoch++;
            s.phase = 'needs_check';
            s.review = null;
            s.message = attempt.refusal.message + "\n앞선 요청은 등록되지 않았습니다. ‘다시 검사’를 눌러 현재 내역을 확인해 주세요.";
          } else {
            s.phase = 'uncertain'; attempt.retryable = r.outcome === 'not_found' && !attempt.refusal;
            s.message = attempt.refusal
              ? attempt.refusal.message + "\n앞선 요청의 처리가 아직 확인되지 않았습니다. 잠시 뒤 ‘등록 결과 확인’을 눌러 주세요."
              : attempt.retryable ? '아직 서버에 등록 결과가 없습니다. ‘같은 요청으로 등록’을 누르면 처음 요청한 내용으로만 이어갑니다. 이미 처리됐다면 중복 등록하지 않습니다.' : '서버에서 등록을 처리 중이거나 다른 등록 작업을 마무리하고 있습니다. 잠시 뒤 ‘등록 결과 확인’을 눌러 주세요.';
          }
          render();
        } else throw Error('UNCONFIRMED');
      } catch (e) {
        if (!current()) return;
        s.phase = 'uncertain';
        s.message = e.code === '42501' ? '현재 권한으로는 등록 결과를 확인할 수 없습니다. 파일과 원래 요청은 유지했습니다. 권한 확인 후 다시 시도해 주세요.' : e.status === 429 || e.code === '429' ? '요청이 많아 결과를 확인하지 못했습니다. 잠시 뒤 다시 확인해 주세요. 새 등록 요청은 보내지 않았습니다.' : '등록 결과를 확인하지 못했습니다. 실패로 확정된 것은 아닙니다. 파일을 다시 올리지 말고 ‘등록 결과 확인’을 눌러 주세요.';
        render();
      } finally { clearTimeout(timer); }
    }
    async function acceptResult(s, attempt, r, epoch) {
        if (!["saved","partial"].includes(r?.outcome)) throw Error("UNCONFIRMED");
        const successes = {members:new Set(),payments:new Set()}, failures = {members:{},payments:{}}, existing = new Set(), skipped = {members:new Set(),payments:new Set()};
        for (const k of ["members","payments"]) {
          const expectedRows = new Set(attempt.payload[k].map(row => row.row_no));
          const results = r[k] || (r.outcome === "saved" ? attempt.payload[k].map(row => ({row_no:row.row_no,ok:true})) : null);
          if (!Array.isArray(results) || results.length !== expectedRows.size || new Set(results.map(row => row.row_no)).size !== expectedRows.size || results.some(row => !expectedRows.has(row.row_no) || typeof row.ok !== "boolean")) throw Error("UNCONFIRMED");
          for (const row of results) {
            if ((row.existing !== undefined && typeof row.existing !== "boolean") || (row.skipped !== undefined && typeof row.skipped !== "boolean") || (row.existing && (k !== "members" || !row.ok || row.skipped)) || (row.skipped && !row.ok)) throw Error("UNCONFIRMED");
            if (row.existing) existing.add(row.row_no);
            else if (row.skipped) skipped[k].add(row.row_no);
            else if (row.ok) successes[k].add(row.row_no);
            else failures[k][row.row_no] = row.reason || "다시 검사해 주세요.";
          }
        }
        if (r.member_count !== successes.members.size || r.payment_count !== successes.payments.size || (r.member_existing_count ?? 0) !== existing.size || (r.member_skipped_count ?? 0) !== skipped.members.size || (r.payment_skipped_count ?? 0) !== skipped.payments.size) throw Error("UNCONFIRMED");
        // Either same-key response may finish first; close only this workbook's current progress.
        if (activeProgress?.state === s) finishProgress(activeProgress);
        if (retryConfirmation?.attempt === attempt) finishRetryConfirmation(retryConfirmation);
        for (const k of ["members","payments"]) s.data[k] = s.data[k].filter(row => !successes[k].has(row.row_no) && !skipped[k].has(row.row_no));
        // Keep strong member references with unresolved payments, without re-registering them.
        if (!s.data.payments.length) s.data.members = s.data.members.filter(row => !existing.has(row.row_no));
        const remaining = s.data.members.filter(row => !existing.has(row.row_no)).length + s.data.payments.length;
        s.phase = remaining ? "needs_check" : "saved";
        s.attempt = null;
        s.review = existing.size && remaining ? {members:s.data.members.filter(row => existing.has(row.row_no)).map(row => ({row_no:row.row_no,existing:true,eligible:false,reason:"기존 조합원 · 출자금 연결"})),payments:[]} : null;
        s.failures = failures;
        s.dirty = remaining > 0 || (!!s.accounts?.length&&(!bankController||bankController.hasUnsaved()));
        s.message = "등록 완료: 회원 " + r.member_count + "명·납입 " + r.payment_count + "건" + (remaining ? " · 남은 " + remaining + "행은 내려받아 수정하거나 다시 검사해 주세요." : "");
        const resultNotice = (r.member_count || r.payment_count ? "회원 " + r.member_count + "명·납입 " + r.payment_count + "건을 등록했습니다." : "등록된 항목이 없습니다.") + (remaining ? "\n남은 " + remaining + "행은 검토 목록에서 확인해 주세요." : "");
        bankController?.invalidate('회원·납입 처리 후 연결 대상을 다시 검사해 주세요. 새 회원은 등록이 확인된 뒤 계좌를 연결합니다.');
        if (!remaining && !s.accounts?.length) {
          file.value = "";
          s.file = null;
          root.ErpWorkspaceResume?.checkpoint(file);
        }
        render();
        try {
          if (!r.member_count && !r.payment_count) return resultNotice;
          if ((await refresh?.()) === false) throw Error("REFRESH");
        } catch (_) {
          if (same(s) && s.epoch === epoch && allowed(s) && visible()) {
            s.message += " 목록은 다시 불러와 주세요.";
            render();
          }
        }
        return resultNotice;
    }
    async function template() {
      const s = state,
        epoch = s?.epoch;
      if (!s) return;
      downloadTemplate?.(() => same(s) && s.epoch === epoch && allowed(s) && visible());
    }
    async function openAccounts(){
      const s=state,ticket=s?.epoch,selected=s?.file;
      const current=()=>!!s&&!!selected&&!!s.data&&same(s)&&s.epoch===ticket&&s.file===selected
        &&allowed(s)&&visible()&&tab==='members'&&!locked(s)&&!bankController?.pending()
        &&!['reading','checking'].includes(s.phase);
      if(!current())return;
      if(bankOpening?.state===s&&bankOpening.epoch===ticket&&bankOpening.file===selected)return bankOpening.promise;
      let notice=bankPane.querySelector('[data-bank-notice]');if(!notice){notice=el('p');notice.dataset.bankNotice='';bankPane.prepend(notice);}notice.replaceChildren();
      if(s.accounts?.length)notice.textContent='계좌정보 보완 · 기존 회원의 비어 있는 항목만 보완합니다. 새 회원은 등록 확인 후 다시 검사해 주세요.';
      const panel=bankPane.querySelector('#memberBankImportPanel');if(panel)panel.hidden=!s.accounts?.length;
      if(!s.accounts?.length){notice.textContent='이 파일에는 계좌정보가 없습니다. 조합원 시트의 은행명·계좌번호·예금주에 입력해 주세요.';return;}
      const opening={state:s,epoch:ticket,file:selected,promise:null};bankOpening=opening;
      opening.promise=(async()=>{try{
        if(!ensureBankImport)throw Error('BANK_TOOL');const feature=await ensureBankImport();
        if(bankOpening!==opening||!current())return;
        if(!bankController){bankController=feature.create({client,getContext:()=>({...context(),allowed:context().allowed&&!locked(state)&&!['reading','checking'].includes(state?.phase)}),ensureSpreadsheet,refresh,mount:bankPane,onClose:()=>{bankController.pause();tab='payments';render();},onExport:exportReview,onStateChange:()=>{if(state){const pendingMembers=state.data?.members.some(row=>!state.review?.members.some(v=>v.row_no===row.row_no&&(v.existing||v.skipped))),pendingPayments=state.data?.payments.some(row=>!state.review?.payments.some(v=>v.row_no===row.row_no&&v.skipped));if(!pendingMembers&&!pendingPayments&&bankController?.currentFile()===state.file)state.dirty=bankController.hasUnsaved();render(false);}}});}
        if(bankController.currentFile()===selected){bankController.open();return;}
        await bankController.acceptFile(selected,s.bankRows);
      }catch(_){if(bankOpening===opening&&current()){notice.replaceChildren(document.createTextNode('계좌 검토 도구를 불러오지 못했어요. '));const retry=el('button','다시 확인');retry.type='button';retry.className='btn btn-outline-primary';retry.onclick=()=>void openAccounts();notice.append(retry);}}
      finally{if(bankOpening===opening)bankOpening=null;}})();return opening.promise;
    }
    async function exportReview() {
      const s = state,
        epoch = s?.epoch;
      if (!s || !allowed(s) || locked(s) || bankController?.pending() || !s.data) return;
      await ensureSpreadsheet();
      if (!same(s) || s.epoch !== epoch || !allowed(s) || !visible() || locked(s) || bankController?.pending()) return;
      const accounts=bankController?.currentFile()===s.file?bankController.remainingRows().map(r=>({row_no:r.row_no,'조합원번호':r.member_id,'이름':r.name,'연락처':r.phone,'은행명':r.bank_name,'계좌번호':r.bank_account,'예금주':r.account_holder,...(r._issues?.length?{'계좌번호 원본확인':'필요'}:{})})):(s.accounts||[]).map((r,i)=>({row_no:Number.isInteger(r.__rowNum__)?r.__rowNum__+1:i+2,...r}));
      const accountByRow=new Map(accounts.map(r=>[r.row_no,r]));
      if (!s.data.members.length && !s.data.payments.length && !accounts.length) return;
      const X = root.XLSX, wb = X.utils.book_new();
      let needsPin=false;
      wb.Workbook = {WBProps:{date1904:s.sources?.date1904 === true}};
      for (const k of ["members", "payments"]) {
        const rows = s.data[k].filter(r => !s.review?.[k]?.some(v => v.row_no === r.row_no && v.skipped)).map((r) => {
          const v = s.review?.[k]?.find((v) => v.row_no === r.row_no);
          return {
            ...(s.sources?.[k]?.[r.row_no] || {}),
            ...(k === "payments" ? {"거래 구분":r.reference || ""} : {}),
            "원본 행": r.row_no,
            "확인할 내용": v?.existing ? "기존 조합원 · 남은 납입 연결용" : s.failures?.[k]?.[r.row_no] || r._issues?.join(" / ") || v?.reason ||
              (s.phase === "saved"
                ? "등록 완료"
                : v?.needs_confirmation
                  ? r.confirmed_duplicate
                    ? "별도 입금 확인됨"
                    : "별도 입금 확인 필요"
                  : v
                    ? "등록 가능"
                    : "검사 전"),
          };
        });
        if(k==='members'){
          for(const row of rows){const bank=s.accountMembers?accountByRow.get(row['원본 행']):null;for(const h of ['은행명','계좌번호','예금주'])row[h]=bank?.[h]??'';if(bank){if(bank['계좌번호 원본확인'])row['계좌번호 원본확인']=bank['계좌번호 원본확인'];accountByRow.delete(bank.row_no);}}
          for(const bank of accountByRow.values()){const {row_no,...values}=bank;rows.push({...values,'이름':values['이름']||values['이름·단체명']||values['단체명'],'연락처':values['연락처']||values['전화번호'],'원본 행':row_no});}
        }
        if(k==='members'&&!canUseReferrals())for(const row of rows)delete row['추천인 조합원번호'];
        if(memberFileHasIdentity(rows))needsPin=true;
        const sheet=X.utils.json_to_sheet(rows,{header:[...(k==='members'?memberHeaders:paymentHeaders)]});for(const [key,cell]of Object.entries(sheet))if(!key.startsWith('!')&&(k==='members'||cell.t==='s'))cell.z='@';
        X.utils.book_append_sheet(
          wb,
          sheet,
          k === "members" ? "조합원" : "출자금 납입내역",
        );
      }
      await downloadMemberReview(wb,"회원_출자금_계좌정보_남은행.xlsx",needsPin,modal,
        ()=>same(s)&&s.epoch===epoch&&allowed(s)&&visible()&&!locked(s)&&!bankController?.pending());
    }
    function open({replacementFile=null}={}) {
      build();
      syncContext();
      const c = context();
      if (!c.owner || !c.allowed) return false;
      if (!state)
        state = {
          owner: c.owner,
          coopId: c.coopId,
          epoch: 0,
          file: null,
          data: null,
          review: null,
          phase: "idle",
          message: "",
          dirty: false,
          acks: new Map(),
          rechecks: new Set(),
          attempt: null,
        };
      const replacing = replacementFile instanceof root.File;
      if (replacing && (locked(state)||bankController?.pending())) return false;
      // A new File follows the normal change/parser path after handoff, not the old-file recheck.
      if (replacing) pause();
      opener = document.activeElement;
      render();
      root.bootstrap.Modal.getOrCreateInstance(modal).show();
      if (state.file && !locked(state) && !replacing) {
        const snapshot=state, ticket=state.epoch;
        const go = () => {if(state===snapshot && state.epoch===ticket && allowed(state) && visible() && !locked(state))void (state.data ? review() : readFile());};
        if (visible()) go();
        else modal.addEventListener("shown.bs.modal", go, { once: true });
      }
      return true;
    }
    return Object.freeze({ open, syncContext, hasDraft: () => !!(state?.dirty||bankController?.hasUnsaved()) });
  }
  root.MemberCapitalWorkbook = Object.freeze({
    version: "1.5.12",
    create,
    parse,
    memberHeaders,
    paymentHeaders,
  });
})(window);
