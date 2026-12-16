const origins = new Map([
  ['/servicos-limpeza/pedido-direto/', 'landing-limpeza-pedido-direto'],
  ['/servicos-limpeza/plataforma/', 'landing-limpeza-plataforma'],
  ['/servicos-limpeza/mais-tempo/', 'landing-limpeza-mais-tempo'],
]);
export function cleaningLandingOrigin(pageUrl) {
  try {
    const url = new URL(pageUrl);
    if (url.protocol !== 'https:' || url.hostname !== 'guiadoproprietario.pt') return 'landing-servicos-limpeza';
    return origins.get(url.pathname) || 'landing-servicos-limpeza';
  } catch { return 'landing-servicos-limpeza'; }
}
