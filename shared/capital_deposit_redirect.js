/* v1.0.1 — Keep already-issued deposit links on the same tenant's payment guide. */
(function () {
  'use strict';
  const target = new URL('/pay', window.location.href);
  const query = new URLSearchParams(window.location.search);
  // An ambiguous or malformed amount must not turn into a valid default.
  const amounts = query.getAll('amount');
  if (amounts.length) target.searchParams.set('amount',
    amounts.length === 1 && amounts[0].length <= 20 ? amounts[0] : '');
  const link = document.getElementById('depositContinue');
  if (link) link.href = target.href;
  window.location.replace(target.href);
})();
