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
  const allInputs = [selector, contactSelector].join(',');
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
    if (!el.matches?.(contactSelector)) return init(el);
    if (contacts.has(el)) return;
    contacts.add(el);
    if (!el.inputMode) el.inputMode = el.hasAttribute('data-rrn') ? 'numeric' : 'tel';
    // No history or copies of identifiers outside the input.
    Object.defineProperty(el, 'value', {configurable:true, get(){return nativeValue.get.call(this);},
      set(value){setContact(this,value);}});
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
  function partsOf(el) {
    const ids = el.dataset.numberParts;
    const parts = ids.split(' ').map(id => el.ownerDocument.getElementById(id));
    return parts.includes(el) && parts.every(x=>x?.dataset.numberParts===ids &&
      x.form===el.form && !x.disabled && !x.readOnly) ? parts : [];
  }
  function pasteParts(event, el, text) {
    const parts = partsOf(el);
    if (!parts.length) return;
    const d = text.replace(/[ ()-]/g,'');
    let values;
    if (parts.length === 2 && /^\d{6}[- ]?\d{7}$/.test(text)) values = [d.slice(0,6),d.slice(6)];
    if (parts.length === 3 && /^(?:02\d{7,8}|0[13-9]\d{8,9})$/.test(d)) values = phone(d).split('-');
    if (!values || values.length!==parts.length || values.some((v,i)=>v.length>parts[i].maxLength)) {
      if (!/^\d+$/.test(text) || text.length>el.maxLength-(el.value.length-(el.selectionEnd-el.selectionStart))) event.preventDefault();
      return;
    }
    event.preventDefault();
    parts.forEach((field,i)=>{field.value=values[i];});
    parts.forEach(field=>field.dispatchEvent(new Event('input',{bubbles:true})));
    const last = parts[parts.length-1];
    last.focus();last.setSelectionRange(last.value.length,last.value.length);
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
    if (el.matches?.(contactSelector)) return editContact(el);
    const state = init(el);
    if (state) {state.rejectedPaste=false;render(el,state);}
  }
  document.addEventListener('focusin', event => bind(event.target), true);
  document.addEventListener('paste', event => {
    const el=event.target, data=event.clipboardData?.getData('text/plain');
    if (el.disabled || el.readOnly || !data || event.defaultPrevented) return;
    if (el.matches?.(partsSelector)) return pasteParts(event,el,data.trim());
    if (el.matches?.(contactSelector)) {
      const next=contact(el)(data);
      if (el.maxLength>=0 && next.length > el.maxLength-(el.value.length-(el.selectionEnd-el.selectionStart))) {
        const combined=el.value.slice(0,el.selectionStart)+data+el.value.slice(el.selectionEnd);
        if (contact(el)(combined).length>el.maxLength) {event.preventDefault();return;}
      }
      if (data!==next || el.maxLength>=0) {
        event.preventDefault();
        el.setRangeText(data,el.selectionStart,el.selectionEnd,'end');
        el.dispatchEvent(new Event('input',{bubbles:true}));
      }
      return;
    }
    const state=init(el);
    if (state) pasteAmount(el,state,data,event);
  },true);
  document.addEventListener('beforeinput', event => {
    const el=event.target;
    if (el.disabled || el.readOnly || event.isComposing) return;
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
    const inputs = event.target.querySelectorAll(selector);
    if (!inputs.length) return;
    refresh(event.target);
    inputs.forEach(el=>validate(el,states.get(el)));
    if (!event.target.checkValidity()) {event.preventDefault();event.stopImmediatePropagation();event.target.reportValidity();}
  }, true);
  document.addEventListener('reset', event => queueMicrotask(()=>{
    event.target.querySelectorAll(selector).forEach(el=>{const state=init(el);el.value=el.value;state.undo.length=0;state.redo.length=0;});
  }), true);
  global.ERPNumberInput = Object.freeze({raw, format, refresh, wonInKorean, phone, rrn});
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
