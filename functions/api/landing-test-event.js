import { recordLandingEvent } from '../lib/landing-tests.mjs';

const response = status => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });

export async function onRequestPost({ request, env }) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return response(403);
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) return response(415);
  if (Number(request.headers.get('Content-Length')) > 9000) return response(413);
  const raw = await request.text();
  if (raw.length > 9000) return response(413);
  let payload;
  try { payload = JSON.parse(raw); } catch { return response(400); }
  if (!['visit', 'cta', 'start'].includes(payload?.event) || typeof payload.page !== 'string') return response(400);
  try {
    await recordLandingEvent(request, env, payload.page, payload.event);
    return response(204);
  } catch { return response(503); }
}
