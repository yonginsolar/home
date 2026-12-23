/* UI modal revision: 20261013.1 — preserve business versions, authority and drafts. */
/* v1.0.4 — Join capital reads and reconcile ambiguous saves. */
(function (global) {
  'use strict';
  let revision = '', busy = false, returnModal = null;
  let activeRead = null, uncertain = null;
  async function bounded(task) {
    let timer;
    try {
      return await Promise.race([task, new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('CAPITAL_TIMEOUT')), 10000);
      })]);
    } finally { clearTimeout(timer); }
  }
  function readRules(db, fresh = false) {
    if (!fresh && activeRead?.db === db) return activeRead.job;
    const read = { db };
    read.job = bounded(global.CoopMemberCapital.load(db, true))
      .finally(() => { if (activeRead === read) activeRead = null; });
    activeRead = read;
    return read.job;
  }
  function client() { return global._client || global._supabase || (typeof _supabase !== 'undefined' ? _supabase : null); }
  function notice(message, kind) {
    if (global.myAlert) global.myAlert(message, kind || 'error');
    else if (global.showStatus) global.showStatus(message, kind === 'success' ? 'success' : 'danger');
    else window.CoopDialog.alert(message);
  }
  function syncDisplays(rules) {
    ['memberExportShareUnitAmount', 'member-certificate-share-unit', 'set_memberShareUnitAmount', 'member_export_share_unit_amount'].forEach(id => {
      const input = document.getElementById(id);
      if (input) input.value = String(rules.unit);
    });
  }
  global.refreshMemberCapitalDisplays = async function () {
    const db = client();
    const rules = await readRules(db);
    if (client() === db) syncDisplays(rules);
    return rules;
  };
  function ensureModal() {
    let modal = document.getElementById('memberCapitalSettingsModal');
    if (modal) return modal;
    const wrapper = document.createElement('div');
    wrapper.innerHTML = '<div class="modal fade" id="memberCapitalSettingsModal" tabindex="-1" aria-labelledby="memberCapitalSettingsTitle" aria-hidden="true"><div class="modal-dialog"><div class="modal-content"><div class="modal-header"><h5 class="modal-title" id="memberCapitalSettingsTitle">출자 기준 설정</h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="닫기"></button></div><div class="modal-body"><div class="mb-3"><label class="form-label" for="member-capital-minimum">최소 출자금</label><div class="input-group"><input class="form-control" type="number" data-number-group id="member-capital-minimum" min="1" step="1" inputmode="numeric"><span class="input-group-text">원</span></div></div><div><label class="form-label" for="member-capital-unit">출자 1좌 금액</label><div class="input-group"><input class="form-control" type="number" data-number-group id="member-capital-unit" min="1" step="1" inputmode="numeric"><span class="input-group-text">원</span></div></div></div><div class="modal-footer"><button class="btn btn-secondary" data-bs-dismiss="modal">취소</button><button class="btn btn-primary" id="member-capital-save" onclick="saveMemberCapitalSettings()">저장</button></div></div></div></div>';
    modal = wrapper.firstElementChild;
    document.body.appendChild(modal);
    return modal;
  }
  global.openMemberCapitalSettings = async function () {
    const modal = ensureModal();
    if (!modal || busy) return;
    global.MemberAdmissionPolicy?.attachLauncher(modal);
    global.ERPNumberInput?.refresh(modal);
    const parentModal = () => document.activeElement?.closest?.('.modal.show')
      || Array.from(document.querySelectorAll('.modal.show')).filter(el => el !== modal).pop();
    const parent = parentModal();
    const db = client();
    const active = () => db === client() && parent === parentModal() && !document.hidden && !global.frameElement?.hidden;
    busy = true;
    try {
      const rules = await readRules(db);
      if (!active()) return;
      uncertain = null;
      revision = rules.revision;
      document.getElementById('member-capital-minimum').value = String(rules.minimum);
      document.getElementById('member-capital-unit').value = String(rules.unit);
      if (!modal.dataset.capitalReturnBound) {
        modal.addEventListener('hidden.bs.modal', () => {
          const parent = returnModal;
          returnModal = null;
          if (parent?.isConnected) global.bootstrap.Modal.getOrCreateInstance(parent).show();
        });
        modal.dataset.capitalReturnBound = '1';
      }
      if (parent && parent !== modal) {
        returnModal = parent;
        if (parent.contains(document.activeElement)) document.activeElement.blur();
        await new Promise(resolve => {
          parent.addEventListener('hidden.bs.modal', resolve, { once: true });
          global.bootstrap.Modal.getOrCreateInstance(parent).hide();
        });
      }
      global.applyAdminMemberModalLayer?.(modal);
      global.bootstrap.Modal.getOrCreateInstance(modal).show();
    } catch (_) { if (active()) notice('출자 기준을 불러오지 못했습니다. 다시 시도해주세요.'); }
    finally { busy = false; }
  };
  global.saveMemberCapitalSettings = async function () {
    if (document.querySelector('#member-capital-minimum:invalid,#member-capital-unit:invalid')?.reportValidity() === false) return;
    if (busy) return;
    const amount = id => Number(global.ERPNumberInput.raw(document.getElementById(id).value));
    const minimum = amount('member-capital-minimum');
    const unit = amount('member-capital-unit');
    if (![minimum, unit].every(value => Number.isSafeInteger(value) && value > 0 && value <= 1000000000)) {
      return notice('최소 출자금과 1좌 금액을 1원 이상 정수로 입력해주세요.', 'warning');
    }
    busy = true;
    const button = document.getElementById('member-capital-save');
    button.disabled = true;
    let saved = false;
    const db = client();
    const valuesMatch = rules => rules?.unit === unit && rules?.minimum === minimum;
    const fields = ['member-capital-minimum','member-capital-unit'].map(id => document.getElementById(id));
    const disabled = fields.map(field => field.disabled);
    fields.forEach(field => field.disabled = true);
    try {
      let rules;
      if (uncertain?.db === db) {
        const latest = await readRules(db, true);
        if (valuesMatch(latest)) rules = latest;
        else if (latest.revision !== revision) throw Error('CAPITAL_SETTINGS_CHANGED');
      }
      if (!rules) {
        uncertain = { db };
        try {
          const {data,error} = await bounded(db.rpc('save_member_capital_rules', {
            p_minimum:minimum, p_unit:unit, p_expected_revision:revision
          }));
          if (error) throw error;
          rules = global.CoopMemberCapital.normalize(data);
        } catch (error) {
          if (error?.message === 'CAPITAL_SETTINGS_CHANGED' || /^(?:22|42|PT4)/.test(error?.code)) {
            uncertain = null;
            throw error;
          }
        }
        if (!valuesMatch(rules)) rules = await readRules(db, true);
      }
      if (!valuesMatch(rules) || db !== client()) throw Error('CAPITAL_RESULT_UNKNOWN');
      uncertain = null;
      saved = true;
      global.CoopMemberCapital.remember(db, rules);
      revision = rules.revision;
      syncDisplays(rules);
      global.bootstrap.Modal.getOrCreateInstance(document.getElementById('memberCapitalSettingsModal')).hide();
      notice('출자 기준을 저장했습니다.', 'success');
    } catch (error) {
      if (error?.message !== 'CAPITAL_SETTINGS_CHANGED' && uncertain?.db === db) {
        notice('저장 결과를 확인하지 못했습니다. 다시 저장을 누르면 이전 결과부터 확인합니다.', 'warning');
        return;
      }
      notice(saved ? '출자 기준은 저장되었습니다. 설정을 다시 열어 표시된 금액을 확인해주세요.' : error?.message === 'CAPITAL_SETTINGS_CHANGED'
        ? '다른 관리자가 출자 기준을 변경했습니다. 설정을 다시 열어 확인해주세요.'
        : '출자 기준을 저장하지 못했습니다. 권한과 입력값을 확인해주세요.', saved ? 'warning' : 'error');
    } finally {
      fields.forEach((field,i) => field.disabled = disabled[i]);
      busy = false; button.disabled = false;
    }
  };
})(window);
