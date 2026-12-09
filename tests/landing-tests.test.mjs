import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseVariant, landingLeadUrl, recordLandingEvent, redirectToVariant } from '../functions/lib/landing-tests.mjs';

const origin = 'https://guiadoproprietario.pt';
const variants = [
  { code: 'A', path: '/analise-fatura-energia/a/', weight: 25, paused: false },
  { code: 'B', path: '/analise-fatura-energia/b/', weight: 75, paused: false },
];
const cookie = 'gp_cookie_preferences=' + encodeURIComponent(JSON.stringify({
  version: '2026-09-01-1', savedAt: new Date().toISOString(), measurement: true,
}));

test('weighted allocation and a paused variant', () => {
  assert.equal(chooseVariant(variants, .249).code, 'A');
  assert.equal(chooseVariant(variants, .25).code, 'B');
  assert.equal(chooseVariant([{ ...variants[0], paused: true }, { ...variants[1], weight: 100 }], 0).code, 'B');
});

test('same-domain signed assignment keeps paid traffic identifiers and gates measurement', async () => {
  let writes = 0;
  const env = {
    CONSENT_ARCHIVE_KEY: 'synthetic-key-for-this-unit-test-only',
    SENDER_API_TOKEN: 'synthetic', SENDER_GROUP_ENERGY_ANALYSIS: 'SyntheticGroup',
    LANDING_TESTS_DB: {
      prepare: () => ({ bind: () => ({
        first: async () => ({ revision: 1, variants: JSON.stringify(variants) }),
        run: async () => { writes++; },
      }) }),
    },
  };
  const entry = new Request(origin + '/go/energia?utm_campaign=An%C3%A1lise+de+fatura&fbclid=fb%3D&ttclid=tt');
  const response = await redirectToVariant({ env, request: entry, params: { slug: 'energia' } });
  assert.equal(response.status, 302);
  assert.match(response.headers.get('Cache-Control'), /no-store/);
  const target = new URL(response.headers.get('Location'));
  assert.equal(target.origin, origin);
  assert.equal(target.searchParams.get('utm_campaign'), 'Análise de fatura');
  assert.equal(target.searchParams.get('fbclid'), 'fb=');
  assert.equal(target.searchParams.get('ttclid'), 'tt');
  assert.ok(target.searchParams.get('gp_test'));
  assert.equal(landingLeadUrl(target.href, new Request(origin)).includes('fbclid'), false);
  assert.equal(landingLeadUrl(target.href, new Request(origin, { headers: { cookie } })).includes('gp_test'), false);
  const refused = new Request(origin, { headers: { Origin: origin } });
  await recordLandingEvent(refused, env, target.href, 'visit');
  const agreed = new Request(origin, { headers: { Origin: origin, cookie } });
  await recordLandingEvent(agreed, env, target.href + 'invalid', 'visit');
  assert.equal(writes, 0);
  await recordLandingEvent(agreed, env, target.href, 'visit');
  assert.equal(writes, 1);
});
