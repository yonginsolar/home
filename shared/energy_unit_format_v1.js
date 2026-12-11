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

  root.CoopEnergyUnitFormat = Object.freeze({ formatParts, formatText, formatExactKwh });
})(window);
