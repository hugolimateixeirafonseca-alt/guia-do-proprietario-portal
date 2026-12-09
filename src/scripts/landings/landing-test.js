import { measurementChoice } from '../../lib/cleaning-measurement.mjs';

const page = new URL(window.location.href);
const sent = new Set();
const pending = new Set();

function record(event) {
  if (!page.searchParams.has('gp_test') || sent.has(event) || pending.has(event)
    || measurementChoice(document.cookie) !== 'accepted') return;
  pending.add(event);
  fetch('/api/landing-test-event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event, page: page.href }),
    keepalive: true,
  }).then(response => {
    if (response.ok) sent.add(event);
  }).catch(() => {}).finally(() => pending.delete(event));
}
function recordVisit() {
  if (document.visibilityState === 'visible') record('visit');
}
recordVisit();
document.addEventListener('visibilitychange', recordVisit);
window.addEventListener('gp:measurement-choice', recordVisit);
document.addEventListener('click', event => {
  if (event.target instanceof Element && event.target.closest('[data-landing-test-cta]')) record('cta');
});
document.querySelectorAll('form[data-landing-test-form]').forEach(form => {
  form.addEventListener('input', () => record('start'));
  form.addEventListener('change', () => record('start'));
  form.addEventListener('submit', () => record('start'));
});
