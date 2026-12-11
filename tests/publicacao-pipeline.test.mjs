import assert from "node:assert/strict";
import test from "node:test";
import { datasEditoriais } from "../src/lib/datas-editoriais.mjs";
import { artigoPodePublicar } from "../scripts/lib/cadencia-artigos.mjs";
import { selecionarArtigo } from "../scripts/selecionar-artigo-publicacao.mjs";

test("rascunho de agosto publicado em setembro apresenta a publicação de setembro", () => {
  const datas = datasEditoriais({ publicado_em: "2026-09-09T07:01:37Z", revisto: "2026-08-12" });
  assert.equal(datas.publicacao.toISOString(), "2026-09-09T07:01:37.000Z");
  assert.equal(datas.atualizacao.toISOString(), datas.publicacao.toISOString());
  assert.equal(datas.revisaoPosterior, false);
});

test("revisão posterior à publicação continua visível", () => {
  const datas = datasEditoriais({ publicado_em: "2026-08-12T07:00:00Z", revisto: "2026-09-09" });
  assert.equal(datas.revisaoPosterior, true);
  assert.equal(datas.atualizacao.toISOString(), "2026-09-09T00:00:00.000Z");
});

test("datas do mesmo dia em Lisboa não criam uma atualização artificial", () => {
  assert.equal(datasEditoriais({ publicado_em: "2026-09-08T23:30:00Z", revisto: "2026-09-09" }).revisaoPosterior, false);
});

test("fila mantém prioridade e ignora entradas já publicadas", () => {
  assert.equal(selecionarArtigo({ fila: "# Fila\r\nantigo.mdx\r\nsegundo.mdx\r\nprimeiro.mdx\r\n", pendentes: ["primeiro.mdx", "segundo.mdx"], publicados: ["antigo.mdx"] }), "segundo.mdx");
});

test("fila desatualizada não escolhe silenciosamente outro artigo", () => {
  assert.throws(() => selecionarArtigo({ fila: "antigo.mdx", pendentes: ["novo.mdx"], publicados: ["antigo.mdx"] }), /FILA_DESATUALIZADA/);
  assert.throws(() => selecionarArtigo({ fila: "inexistente.mdx", pendentes: ["novo.mdx"], publicados: [] }), /não encontrado/);
});

test("artigos publicados nunca são sobrescritos", () => {
  assert.throws(() => selecionarArtigo({ fila: "antigo.mdx", pendentes: ["antigo.mdx"], publicados: ["antigo.mdx"] }), /já publicado/);
  assert.throws(() => selecionarArtigo({ fila: "../artigos/antigo.mdx", pendentes: [], publicados: [] }), /inválida/);
  assert.equal(selecionarArtigo({ fila: "antigo.mdx", pendentes: [], publicados: ["antigo.mdx"] }), "");
});

test("cadência alterna dias incluindo mudanças de mês e de ano", () => {
  for (const [dia, esperado] of [
    ["2026-12-10", false], ["2026-12-11", true], ["2026-12-12", false],
    ["2026-12-13", true], ["2026-12-31", true], ["2027-01-01", false], ["2027-01-02", true],
  ]) {
    assert.equal(artigoPodePublicar(new Date(dia + "T08:00:00Z")), esperado, dia);
  }
});

test("repetir uma execução ou publicar num dia imediatamente anterior bloqueia avanço", () => {
  const agora = new Date("2026-12-13T08:00:00Z");
  assert.equal(artigoPodePublicar(agora, new Date("2026-12-13T08:00:00Z")), false);
  assert.equal(artigoPodePublicar(agora, new Date("2026-12-12T08:00:00Z")), false);
  assert.equal(artigoPodePublicar(agora, new Date("2026-12-11T08:00:00Z")), true);
});

test("o calendário usa o dia de Lisboa na passagem para a meia-noite de verão", () => {
  const lisboaAntes = new Date("2027-07-01T22:59:59Z");
  const lisboaDepois = new Date("2027-07-01T23:00:00Z");
  assert.equal(artigoPodePublicar(lisboaAntes), true);
  assert.equal(artigoPodePublicar(lisboaDepois), false);
  assert.equal(artigoPodePublicar(new Date("2027-07-03T07:00:00Z"), lisboaDepois), false);
});
