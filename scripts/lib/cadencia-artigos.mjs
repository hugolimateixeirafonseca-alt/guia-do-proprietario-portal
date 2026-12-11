const referencia = Date.parse("2026-12-11");
const milissegundosPorDia = 86_400_000;
const formatoLisboa = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon" });

function diaCivil(data) {
  return Date.parse(formatoLisboa.format(data));
}

export function artigoPodePublicar(agora, ultimaPublicacao = null) {
  const hoje = diaCivil(agora);
  const diasDesdeReferencia = (hoje - referencia) / milissegundosPorDia;
  if (diasDesdeReferencia < 0 || diasDesdeReferencia % 2 !== 0) return false;
  return ultimaPublicacao === null || hoje - diaCivil(ultimaPublicacao) >= 2 * milissegundosPorDia;
}
