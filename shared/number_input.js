/* Shared opt-in amounts, domestic phone and resident number fields. */
(function (global) {
  'use strict';
  if (global.ERPNumberInput?.wonInKorean) return;
  const selector = 'input[data-number-group]', states = new WeakMap();
  const nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const raw = value => value == null ? value : String(value).replace(/,/g, '');
  function format(value) {
    const text = raw(value) ?? '';
    if (!/^-?\d*(?:\.\d*)?$/.test(text) || !/\d/.test(text)) return text;
    const [integer, fraction] = text.split('.');
    const sign = integer.startsWith('-') ? '-' : '';
    const digits = integer.replace(/^-/, '').replace(/^0+(?=\d)/, '');
    return sign + digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction === undefined ? '' : '.' + fraction);
  }
  function wonInKorean(value) {
    const digits = typeof value === 'string' ? value.trim() : value;
    if (typeof digits === 'string' && !/^-?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(digits)) return '';
    const input = raw(digits);
    if (input == null || input === '' || !/^-?\d+$/.test(input)) return '';
    const amount = Number(input);
    if (!Number.isSafeInteger(amount)) return '';
    let rest = Math.abs(amount);
    const parts = [];
    for (const [factor, unit] of [[1e12,'조'],[1e8,'억'],[1e4,'만'],[1,'']]) {
      const part = Math.floor(rest / factor);
      if (part) parts.push(part.toLocaleString('ko-KR') + unit);
      rest %= factor;
    }
    return (amount < 0 ? '-' : '') + (parts.join(' ') || '0') + '원';
  }
  // Domestic contact numbers only. Preserve international numbers, existing masks
  // and extension labels instead of dropping their characters or truncating them.
  const contactSelector = 'input[data-phone],input[data-rrn]';
  const partsSelector = 'input[data-number-parts]';
  // Account limits belong to the individual workflow. Never apply amount or phone formatting.
  const identifierSelector = 'input[data-bank-account],input[data-business-number],input[data-business-parts]';
  const contactFields = [contactSelector, partsSelector, identifierSelector].join(',');
  const allInputs = [selector, contactFields].join(',');
  function phone(value) {
    const text = String(value ?? '').trim();
    if (!/^[\d ()-]+$/.test(text)) return text;
    const d = text.replace(/\D/g, '');
    if (/^1[568]\d{3,6}$/.test(d)) return d.slice(0,4)+'-'+d.slice(4);
    if (!/^0\d{0,10}$/.test(d)) return text;
    const area = d.startsWith('02') ? 2 : 3;
    if (d.length > area + 8) return text;
    const middle = d.startsWith('010') || d.length > area + 7 ? 4 : 3;
    return [d.slice(0,area), d.slice(area,area+middle), d.slice(area+middle)].filter(Boolean).join('-');
  }
  function rrn(value) {
    const text = String(value ?? '').trim();
    if (!/^[\d -]*$/.test(text)) return text;
    const d = text.replace(/\D/g,'');
    return d.length > 6 ? d.slice(0,6)+'-'+d.slice(6) : d;
  }
  function contact(el) {
    return el.hasAttribute('data-rrn') ? rrn : phone;
  }
  function setContact(el, value) {
    const text = String(value ?? ''), next = contact(el)(text);
    nativeValue.set.call(el, el.maxLength >= 0 && next.length > el.maxLength ? text : next);
  }
  const contacts = new WeakSet();
  function bind(el) {
    if (!el.matches?.(contactFields)) return init(el);
    if (contacts.has(el)) return;
    contacts.add(el);
    if (!el.matches(contactSelector)) {
      Object.defineProperty(el,'value',{configurable:true, get(){return nativeValue.get.call(this);},
        set(value){clearContactError(this);nativeValue.set.call(this,value);}});
      return;
    }
    if (!el.inputMode) el.inputMode = el.hasAttribute('data-rrn') ? 'numeric' : 'tel';
    // No history or copies of identifiers outside the input.
    Object.defineProperty(el, 'value', {configurable:true, get(){return nativeValue.get.call(this);},
      set(value){clearContactError(this);setContact(this,value);}});
    setContact(el,el.value);
  }
  function editContact(el) {
    const text = el.value, start = el.selectionStart, end = el.selectionEnd;
    bind(el);
    setContact(el,text);
    if (start == null || text === el.value) return;
    const pos = index => {
      let count = text.slice(0,index).replace(/\D/g,'').length, at = 0;
      while (count && at < el.value.length) if (/\d/.test(el.value[at++])) count--;
      return at;
    };
    el.setSelectionRange(pos(start),pos(end));
  }
  // Rejected edits must also stop RPC handlers which do not submit a form.
  // Remember only the control, never a prior number or clipboard contents.
  const rejectedContacts = new WeakSet();
  function clearContactError(el) {
    if (rejectedContacts.delete(el)) el.setCustomValidity('');
  }
  function rejectContact(el) {
    const rrnField = el.hasAttribute('data-rrn') || el.dataset.numberParts?.split(' ').length === 2;
    rejectedContacts.add(el);
    const label = el.hasAttribute('data-bank-account') ? '계좌번호' :
      el.matches('[data-business-number],[data-business-parts]') ? '사업자등록번호' :
      rrnField ? '주민등록번호' : '전화번호';
    el.setCustomValidity(label + ' 형식과 자릿수를 확인해 다시 입력해 주세요.');
    el.reportValidity();
  }
  function reportContacts(...controls) {
    for (const target of controls) {
      const el = typeof target === 'string' ? document.getElementById(target) : target;
      if (!rejectedContacts.has(el) || el.matches(':disabled') || el.readOnly) continue;
      el.reportValidity();
      return false;
    }
    return true;
  }
  function partsOf(el) {
    const ids = el.dataset.businessParts || el.dataset.numberParts;
    const parts = ids.split(' ').map(id => el.ownerDocument.getElementById(id));
    return parts.includes(el) && new Set(parts).size === parts.length &&
      parts.every(x => x?.dataset[el.dataset.businessParts ? 'businessParts' : 'numberParts'] === ids && x.form === el.form &&
        !x.matches(':disabled') && !x.readOnly) ? parts : [];
  }
  function phoneParts(text) {
    const m = /^(?:\((02|0[13-9]\d)\)|(02|0[13-9]\d))[ .-]?(\d{3,4})[ .-]?(\d{4})$/.exec(text);
    if (!m || (m[1] || m[2]) === '010' && m[3].length !== 4) return null;
    return [m[1] || m[2], m[3], m[4]];
  }
  const fits = (el, text) => el.maxLength < 0 || text.length <= el.maxLength;
  const editedText = (el, text) => el.value.slice(0,el.selectionStart) + text + el.value.slice(el.selectionEnd);
  function notifyEdit(el) {
    el.dispatchEvent(new Event('input',{bubbles:true}));
  }
  function pasteParts(el, text) {
    const parts = partsOf(el);
    if (parts.length !== 2 && parts.length !== 3) return rejectContact(el);
    const limited = parts.length === 2 && parts[1].maxLength === 1;
    const whole = limited ? /^(\d{6})[- ]?(\d)$/.exec(text)?.slice(1) :
      parts.length === 2 ? /^(\d{6})[- ]?(\d{7})$/.exec(text)?.slice(1) : phoneParts(text);
    if (whole && whole.every((v,i) => fits(parts[i],v))) {
      parts.forEach((field,i) => {field.value = whole[i];});
      parts.forEach(notifyEdit);
      const last = parts.at(-1);
      last.focus();last.setSelectionRange(last.value.length,last.value.length);
      return;
    }
    const next = editedText(el,text);
    const allowed = parts.length === 2 ? [/^\d{6}$/, limited ? /^\d$/ : /^\d{7}$/] :
      [/^(?:02|0[13-9]\d)$/, /^\d{3,4}$/, /^\d{4}$/];
    if (!/^\d+$/.test(text) || !fits(el,next) || !allowed[parts.indexOf(el)].test(next) ||
        (parts.length === 3 && parts[0].value === '010' && el === parts[1] && next.length !== 4)) {
      return rejectContact(el);
    }
    el.setRangeText(text,el.selectionStart,el.selectionEnd,'end');
    notifyEdit(el);
  }
  const businessParts = value => /^(\d{3})(\d{2})(\d{5})$/.exec(value)?.slice(1) ||
    /^(\d{3})([- ])(\d{2})\2(\d{5})$/.exec(value)?.filter((_,i) => i === 1 || i === 3 || i === 4);
  function pasteIdentifier(el, text) {
    // Check the whole replacement before touching any field (including maxlength).
    if (el.hasAttribute('data-business-parts')) {
      const fields = partsOf(el);
      if (fields.length !== 3) return rejectContact(el);
      const values = businessParts(text);
      if (values) {
        if (!values.every((v,i) => fits(fields[i],v))) return rejectContact(el);
        fields.forEach((field,i) => {field.value = values[i];});
        fields.forEach(notifyEdit);
        const last = fields[2];
        last.focus();last.setSelectionRange(last.value.length,last.value.length);
        return;
      }
      const next = editedText(el,text);
      if (!/^\d+$/.test(next) || next.length !== [3,2,5][fields.indexOf(el)] || !fits(el,next)) return rejectContact(el);
    } else {
      const next = editedText(el,text);
      if (el.hasAttribute('data-bank-account')) {
        const [min,max] = el.dataset.bankAccount.split(':').map(Number);
        const count = next.replace(/[ -]/g,'').length;
        if (!/^\d+(?:[- ]\d+)*$/.test(next) || !(min <= count && count <= max)) return rejectContact(el);
        if (!el.hasAttribute('data-keep-separators')) text = text.replace(/[ -]/g,'');
      } else {
        if (!businessParts(next)) return rejectContact(el);
        if (el.dataset.businessNumber === 'digits') text = text.replace(/[ -]/g,'');
      }
      if (!fits(el,editedText(el,text))) return rejectContact(el);
    }
    el.setRangeText(text,el.selectionStart,el.selectionEnd,'end');
    notifyEdit(el);
  }
  function pasteContact(event,el,data) {
    if (!event.cancelable) return;
    event.preventDefault();
    bind(el);
    const text = typeof data === 'string' ? data.trim() : '';
    if (!text || el.selectionStart == null) return rejectContact(el);
    if (el.matches(identifierSelector)) return pasteIdentifier(el,text);
    if (el.matches(partsSelector)) return pasteParts(el,text);
    const inserted = el.hasAttribute('data-phone') ? text.replaceAll('.', '-') : text;
    const next = editedText(el,inserted);
    const formatted = contact(el)(next);
    const valid = el.hasAttribute('data-rrn') ? /^\d{6}[ -]?\d{7}$/.test(next) :
      phoneParts(next) || /^1[568]\d{2}[ .-]?\d{4}$/.test(next) ||
      /^050\d[ -]?\d{4}[ -]?\d{4}$/.test(next) ||
      (/^\+[1-9]\d*(?:[ -]\d+)*$/.test(next) && /^\d{7,15}$/.test(next.replace(/\D/g,'')));
    if (!valid || !fits(el,formatted)) return rejectContact(el);
    el.setRangeText(inserted,el.selectionStart,el.selectionEnd,'end');
    notifyEdit(el);
  }
  function validate(el, state) {
    if (state.rejectedPaste) {
      el.setCustomValidity('금액과 쉼표 위치를 확인해 다시 입력해 주세요.');
      return;
    }
    const value = raw(el.value);
    for (const attr of ['min', 'max', 'step', 'required']) {
      if (el.hasAttribute(attr)) state.probe.setAttribute(attr, el.getAttribute(attr));
      else state.probe.removeAttribute(attr);
    }
    state.probe.value = value;
    const numeric = Number(value);
    const invalid = value !== '' && (invalidWon(el,value) || !/^-?\d+(?:\.\d*)?$/.test(value) || !Number.isFinite(numeric) || Math.abs(numeric) > Number.MAX_SAFE_INTEGER);
    el.setCustomValidity(invalid ? '숫자를 확인해 주세요.' : state.probe.validationMessage);
  }
  const snapshot = el => ({value:el.value, start:el.selectionStart, end:el.selectionEnd});
  function init(el) {
    if (!el.matches?.(selector)) return null;
    if (states.has(el)) return states.get(el);
    const value = el.value, probe = document.createElement('input'); probe.type = 'number';
    const state = {probe, undo:[], redo:[], replay:false}; states.set(el, state);
    el.type = 'text'; el.inputMode = el.getAttribute('step') && !/^\d+$/.test(el.getAttribute('step')) ? 'decimal' : 'numeric';
    // Only this explicitly opted-in node: the native getter still returns the visible text.
    Object.defineProperty(el, 'value', {configurable:true, get(){return nativeValue.get.call(this);}, set(value){
      state.rejectedPaste = false;
      nativeValue.set.call(this, format(amountText(this,value))); validate(this, state);
      if (!state.replay) {state.undo.length = 0; state.redo.length = 0;}
    }});
    el.value = value; return state;
  }
  function refresh(root = document) {
    if (root.matches?.(allInputs)) bind(root);
    root.querySelectorAll?.(allInputs).forEach(bind);
  }
  function caret(text, offset) {
    if (!offset) return 0;
    let count = 0;
    for (let i=0; i<text.length; i++) if (text[i] !== ',' && ++count === offset) return i+1;
    return text.length;
  }
  function render(el, state) {
    const before = el.value, start = raw(before.slice(0, el.selectionStart)).length, end = raw(before.slice(0, el.selectionEnd)).length;
    const next = format(amountText(el,before));
    if (next !== before) {
      nativeValue.set.call(el, next);
      el.setSelectionRange(caret(next, start), caret(next, end));
    }
    validate(el, state);
  }
  function amountText(el, value) {
    const text = String(value ?? '');
    if (el.dataset.numberGroup !== 'statement') return text;
    return text.replace(/\s/g,'').replace(/^[△▲−]/,'-').replace(/^\(([\d,]+)\)$/,'-$1');
  }
  function invalidWon(el,text) {
    const kind = el.dataset.numberGroup;
    if (kind === 'statement') return !/^-?\d*$/.test(text) && !/^\(\d*$/.test(text);
    return kind === 'won' && !/^\d*$/.test(text);
  }
  function validGrouping(text) {
    return !text.includes(',') || /^-?\d{1,3}(?:,\d{3})+(?:\.\d*)?$/.test(text);
  }
  function pasteAmount(el, state, data, event) {
    if (typeof data!=='string') return;
    const text = amountText(el,data.trim());
    if (validGrouping(text) && !invalidWon(el,raw(text)) && !(el.dataset.numberGroup==='statement' && text.startsWith('('))) {
      if (text === data && el.maxLength < 0) return;
      const next = el.value.slice(0,el.selectionStart)+raw(text)+el.value.slice(el.selectionEnd);
      if (el.maxLength < 0 || format(next).length <= el.maxLength) {
        event.preventDefault();
        state.undo.push(snapshot(el)); if (state.undo.length>64) state.undo.shift(); state.redo.length=0;
        el.setRangeText(raw(text),el.selectionStart,el.selectionEnd,'end');
        el.dispatchEvent(new Event('input',{bubbles:true}));
        return;
      }
    }
    event.preventDefault();
    state.rejectedPaste = true;
    validate(el,state);
    el.reportValidity();
  }
  function inputChanged(el) {
    clearContactError(el);
    if (el.matches?.(contactSelector)) return editContact(el);
    const state = init(el);
    if (state) {state.rejectedPaste=false;render(el,state);}
  }
  document.addEventListener('focusin', event => bind(event.target), true);
  document.addEventListener('paste', event => {
    const el=event.target, data=event.clipboardData?.getData('text/plain');
    if (el.matches?.(':disabled') || el.readOnly || event.defaultPrevented) return;
    if (el.matches?.(contactFields)) return pasteContact(event,el,data);
    if (!data) return;
    const state=init(el);
    if (state) pasteAmount(el,state,data,event);
  },true);
  document.addEventListener('beforeinput', event => {
    const el=event.target;
    if (el.disabled || el.readOnly || event.isComposing) return;
    if (el.matches?.(contactFields) && /^insertFromPaste/.test(event.inputType) && !event.defaultPrevented && !el.matches(':disabled')) {
      return pasteContact(event,el,event.dataTransfer?.getData('text/plain') || event.data);
    }
    const isContact = el.matches?.(contactSelector);
    const state = isContact ? null : init(el);
    if (!isContact && (!state || state.replay)) return;
    if (state && event.inputType==='insertFromPaste') {
      pasteAmount(el,state,event.dataTransfer?.getData('text/plain') || event.data,event);
      if (event.defaultPrevented) return;
    }
    if (state) {
      state.undo.push(snapshot(el)); if(state.undo.length>64)state.undo.shift();state.redo.length=0;
    }
    const at=el.selectionStart, separator=isContact?'-':',';
    if (isContact && at===el.selectionEnd) {
      // Move over a delimiter without deleting an adjacent digit.
      if (event.inputType==='deleteContentBackward' && el.value[at-1]==='-') {
        event.preventDefault();el.setSelectionRange(at-1,at-1);
      } else if (event.inputType==='deleteContentForward' && el.value[at]==='-') {
        event.preventDefault();el.setSelectionRange(at+1,at+1);
      }
      return;
    }
    if (at===el.selectionEnd && event.inputType==='deleteContentBackward' && el.value[at-1]===separator) el.setSelectionRange(Math.max(0,at-2),at);
    if (at===el.selectionEnd && event.inputType==='deleteContentForward' && el.value[at]===separator) el.setSelectionRange(at,at+2);
  },true);
  for (const name of ['input','compositionend']) document.addEventListener(name, event=>{
    if (!event.isComposing) inputChanged(event.target);
  },true);
  document.addEventListener('keydown', event => {
    const el=event.target, state=states.get(el);
    if (!state || el.disabled || el.readOnly || !(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key=event.key.toLowerCase(), undo=key==='z'&&!event.shiftKey, redo=key==='y'||(key==='z'&&event.shiftKey);
    if (!undo && !redo) return;
    const from=undo?state.undo:state.redo, to=undo?state.redo:state.undo;
    // Native history cannot safely replay text rewritten for thousands separators.
    event.preventDefault(); if (!from.length) return;
    const next=from.pop(); to.push(snapshot(el)); state.replay=true;
    nativeValue.set.call(el,next.value);el.setSelectionRange(next.start,next.end);validate(el,state);
    el.dispatchEvent(new Event('input',{bubbles:true}));state.replay=false;
  }, true);
  document.addEventListener('submit', event => {
    const controls = Array.from(event.target.elements || []).filter(el => rejectedContacts.has(el) && el.getClientRects().length);
    if (!reportContacts(...controls)) {event.preventDefault();event.stopImmediatePropagation();return;}
    const inputs = event.target.querySelectorAll(selector);
    if (!inputs.length) return;
    refresh(event.target);
    inputs.forEach(el=>validate(el,states.get(el)));
    if (event.target.noValidate && Array.from(event.target.elements).some(el=>rejectedContacts.has(el) && !el.getClientRects().length)) {
      const first=Array.from(event.target.elements).find(el=>el.willValidate && !el.validity.valid && !(rejectedContacts.has(el) && !el.getClientRects().length));
      if(first){event.preventDefault();event.stopImmediatePropagation();first.reportValidity();}
      return;
    }
    if (!event.target.checkValidity()) {event.preventDefault();event.stopImmediatePropagation();event.target.reportValidity();}
  }, true);
  document.addEventListener('reset', event => queueMicrotask(()=>{
    if (!event.defaultPrevented) event.target.querySelectorAll(contactFields).forEach(clearContactError);
    event.target.querySelectorAll(selector).forEach(el=>{const state=init(el);el.value=el.value;state.undo.length=0;state.redo.length=0;});
  }), true);
  global.ERPNumberInput = Object.freeze({raw, format, refresh, wonInKorean, phone, rrn, reportContacts});
  global.CoopSignupAmount = global.ERPNumberInput;
  const start=()=>{
    refresh();
    new MutationObserver(records=>records.forEach(record=>{
      if (record.type==='childList') record.addedNodes.forEach(refresh);
      else if (record.target.matches?.(selector)) {const state=init(record.target);validate(record.target,state);}
    })).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['min','max','step','required']});
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',start,{once:true}); else start();
})(window);
