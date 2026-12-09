import { redirectToVariant } from '../lib/landing-tests.mjs';

export async function onRequestGet(context) {
  try { return await redirectToVariant(context); }
  catch {
    return new Response('Teste temporariamente indisponível.', {
      status: 503, headers: { 'Cache-Control': 'no-store' },
    });
  }
}
