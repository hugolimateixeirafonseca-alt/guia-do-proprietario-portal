import { measurementChoice } from '../../src/lib/cleaning-measurement.mjs';

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const pathPattern = /^\/(?:[a-z0-9][a-z0-9-]*\/){1,6}$/;
const campaignFields = new Set([
  'source', 'campaign_id', 'adset_id', 'ad_id', 'creative_id',
  'fbclid', 'gclid', 'gbraid', 'wbraid', 'ttclid', 'msclkid', 'dclid', 'twclid',
  'li_fat_id', 'sccid', 'yclid', 'rdt_cid', 'click_id', 'subid', 'sub_id',
]);
const encoder = new TextEncoder();
const privateHeaders = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };

function copyCampaignParams(source, destination) {
  for (const [key, value] of source) {
    if ((campaignFields.has(key) || /^utm_[a-z0-9_]{1,30}$/.test(key))
      && value && value.length <= 384 && !/[\x00-\x1f\x7f]/.test(value)
      && !destination.has(key)
      && destination.toString().length + new URLSearchParams([[key, value]]).toString().length < 6000) {
      destination.set(key, value);
    }
  }
}

export function chooseVariant(variants, roll = Math.random()) {
  let position = roll * 100;
  for (const variant of variants) {
    if (variant.paused || variant.weight <= 0) continue;
    if (position < variant.weight) return variant;
    position -= variant.weight;
  }
  return null;
}

function safePath(path) {
  return typeof path === 'string' && pathPattern.test(path) && !/^\/(go|api)\//.test(path);
}

async function signature(secret, text) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(text)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function sameSignature(left, right) {
  let mismatch = 0;
  for (let i = 0; i < right.length; i++) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}

function secretFor(env) {
  const key = env.CONSENT_ARCHIVE_KEY;
  return typeof key === 'string' && key.length >= 32 ? key : null;
}

export function energyIntakeConfigured(env) {
  return Boolean(env.SENDER_API_TOKEN && /^[A-Za-z0-9_-]{1,64}$/.test(env.SENDER_GROUP_ENERGY_ANALYSIS ?? ''));
}

function unavailable(status) {
  return new Response('Teste indisponível.', { status, headers: privateHeaders });
}

export async function redirectToVariant({ request, env, params }) {
  const slug = params.slug;
  if (typeof slug !== 'string' || slug.length > 64 || !slugPattern.test(slug)) return unavailable(404);
  const secret = secretFor(env);
  if (!env.LANDING_TESTS_DB || !secret) return unavailable(503);
  const test = await env.LANDING_TESTS_DB.prepare(
    'SELECT revision, variants FROM landing_tests WHERE slug = ? AND active = 1',
  ).bind(slug).first();
  if (!test) return unavailable(404);
  const variant = chooseVariant(JSON.parse(test.variants));
  if (!variant || !safePath(variant.path)) return unavailable(503);
  if (variant.path.startsWith('/analise-fatura-energia/') && !energyIntakeConfigured(env)) return unavailable(503);
  const incoming = new URL(request.url);
  const target = new URL(variant.path, incoming.origin);
  copyCampaignParams(incoming.searchParams, target.searchParams);
  const payload = [slug, test.revision, variant.code, Date.now(), crypto.randomUUID()].join('.');
  target.searchParams.set('gp_test', payload + '.' + await signature(secret, 'landing-assignment:' + payload));
  return new Response(null, {
    status: 302,
    headers: { ...privateHeaders, Location: target.href, 'Referrer-Policy': 'no-referrer' },
  });
}

async function measuredAssignment(request, env, page) {
  const db = env.LANDING_TESTS_DB;
  const secret = secretFor(env);
  if (!db || !secret || measurementChoice(request.headers.get('Cookie') || '') !== 'accepted') return null;
  const origin = new URL(request.url).origin;
  if (request.headers.get('Origin') !== origin || typeof page !== 'string' || page.length > 8192) return null;
  let url;
  try { url = new URL(page); } catch { return null; }
  if (url.origin !== origin) return null;
  const token = url.searchParams.get('gp_test') || '';
  const match = /^([a-z0-9-]{1,64})\.([1-9][0-9]{0,8})\.([A-F])\.([0-9]{13})\.([0-9a-f-]{36})\.([0-9a-f]{64})$/.exec(token);
  if (!match) return null;
  const [, slug, revision, code, timestamp, id, actual] = match;
  const assignedAt = Number(timestamp);
  const now = Date.now();
  if (assignedAt > now || now - assignedAt > 7 * 86400_000) return null;
  const expected = await signature(secret, 'landing-assignment:' + token.slice(0, -65));
  if (!sameSignature(actual, expected)) return null;
  const run = await db.prepare(
    'SELECT variants FROM landing_test_runs WHERE slug = ? AND revision = ? AND active = 1',
  ).bind(slug, Number(revision)).first();
  const variant = run && JSON.parse(run.variants).find(item => item.code === code);
  if (!variant || variant.path !== url.pathname) return null;
  return { db, secret, id, slug, revision: Number(revision), code, assignedAt };
}

function visitStatement(assignment, event) {
  const { db, id, slug, revision, code, assignedAt } = assignment;
  return db.prepare(
    'INSERT INTO landing_test_visits (id, slug, revision, variant, assigned_at, cta, started) VALUES (?, ?, ?, ?, ?, ?, ?) ' +
    'ON CONFLICT(id) DO UPDATE SET cta = MAX(cta, excluded.cta), started = MAX(started, excluded.started)',
  ).bind(id, slug, revision, code, assignedAt, Number(event === 'cta'), Number(event === 'start'));
}

export async function recordLandingEvent(request, env, page, event) {
  const assignment = await measuredAssignment(request, env, page);
  if (assignment) await visitStatement(assignment, event).run();
}

export function landingLeadUrl(page, request) {
  try {
    const url = new URL(page);
    if (url.origin !== new URL(request.url).origin || !safePath(url.pathname)) return '';
    const result = new URL(url.pathname, url.origin);
    if (measurementChoice(request.headers.get('Cookie') || '') === 'accepted') {
      copyCampaignParams(url.searchParams, result.searchParams);
    }
    return result.href;
  } catch { return ''; }
}

// Called after the existing lead backend has confirmed acceptance.
export async function recordAcceptedLandingLead(request, env, page, email) {
  const assignment = await measuredAssignment(request, env, page);
  if (!assignment) return;
  const { db, secret, slug, id } = assignment;
  const leadKey = await signature(secret, 'landing-lead:' + slug + ':' + email.trim().toLowerCase());
  await db.batch([
    visitStatement(assignment, 'start'),
    db.prepare(
      'INSERT INTO landing_test_leads (slug, lead_key, visit_id) VALUES (?, ?, ?) ON CONFLICT(slug, lead_key) DO NOTHING',
    ).bind(slug, leadKey, id),
  ]);
}
