/* Display only: inputs, totals and exports keep their original kWh values. */
(function (root) {
  'use strict';

  const plain = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
  const scaled = new Intl.NumberFormat('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const exact = new Intl.NumberFormat('ko-KR', { maximumSignificantDigits: 21 });
  // Half of the lower unit's last displayed digit, expressed in kWh.
  const mwhAt = 10_000 - 0.05;
  const gwhAt = 1_000_000 - 5;

  function amount(value) {
    const kwh = typeof value === 'number' ? value
      : typeof value === 'string' && /^[+\-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+\-]?\d+)?$/i.test(value.trim())
        ? Number(value) : NaN;
    return Number.isFinite(kwh) && kwh >= 0 ? (kwh === 0 ? 0 : kwh) : null;
  }

  function formatParts(value) {
    const kwh = amount(value);
    if (kwh === null) return null;
    const unit = kwh >= gwhAt ? 'GWh' : kwh >= mwhAt ? 'MWh' : 'kWh';
    const converted = unit !== 'kWh';
    const valueText = converted ? scaled.format(kwh / (unit === 'GWh' ? 1_000_000 : 1_000)) : plain.format(kwh);
    return { valueText, unit, text: valueText + ' ' + unit, exactKwhText: exact.format(kwh) + ' kWh', scaled: converted };
  }

  function formatText(value, fallback = '—') {
    return formatParts(value)?.text ?? fallback;
  }

  function formatExactKwh(value, fallback = '—') {
    const kwh = amount(value);
    return kwh === null ? fallback : exact.format(kwh) + ' kWh';
  }

  function highlightUnit(node) {
    // The suffix may follow existing animated digits. Do not replace them or the title.
    const tail = node.lastChild;
    const suffix = tail?.nodeType === 3 && /(^|[ (])([MG])Wh\)?$/.exec(tail.data);
    if (!suffix) return;
    const at = suffix.index + suffix[1].length;
    const prefix = node.ownerDocument.createElement('span');
    prefix.className = 'coop-energy-unit-prefix';
    prefix.dataset.energyPrefix = prefix.textContent = suffix[2];
    tail.replaceWith(tail.data.slice(0, at), prefix, tail.data.slice(at + 1));
  }

  root.CoopEnergyUnitFormat = Object.freeze({ formatParts, formatText, formatExactKwh, highlightUnit });
})(window);
