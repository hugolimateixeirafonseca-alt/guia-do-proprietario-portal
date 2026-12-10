import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";

let onRequestPost;
let buildDirectory;
let calls;
let archiveSql;
const originalFetch = globalThis.fetch;

const env = {
  SENDER_API_TOKEN: "token-de-teste",
  SENDER_GROUP_NEWSLETTER: "eEvG4m",
  SENDER_GROUP_MARKETING: "egK8WG",
  SENDER_GROUP_GUIA_VENDER_CASA: "dJAl59",
  SENDER_GROUP_GUIA_PARCEIROS: "aKBm4l",
  CLEANING_DASHBOARD_API_URL: "https://guia-do-proprietario-parceiros.pages.dev/api/leads",
  CLEANING_DASHBOARD_API_TOKEN: "token-dashboard-teste"
};

const requestFor = (body) => new Request("https://guiadoproprietario.pt/api/subscribe", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "CF-Connecting-IP": "192.0.2.10"
  },
  body: JSON.stringify(body)
});

const ebookBody = {
  email: "Pessoa@Exemplo.pt",
  consent1: true,
  consent2: false,
  consentVersion: "2026-08-k",
  source: "ebook-vender-casa",
  pageUrl: "https://guiadoproprietario.pt/guias/vender-casa/",
  eventId: "evento-123"
};

const cleaningBody = {
  requestConfirmed: true,
  email: "limpeza@exemplo.pt",
  name: "Marta Silva",
  phone: "912 345 678",
  postalCode: "1000-001",
  serviceType: "profunda",
  spaceType: "apartamento",
  spaceSize: "t2",
  serviceFrequency: "one_time",
  oneTimeTiming: "this_week",
  preferredDate: "",
  preferredWeekdays: [],
  preferredTimePeriods: ["morning"],
  additionalNotes: "Há um cão em casa.",
  consent1: true,
  consent2: false,
  consentVersion: "limpeza-2026-11-d",
  source: "guia_limpeza_preco_disponibilidade",
  pageUrl: "https://guiadoproprietario.pt/servicos-limpeza/?utm_source=meta",
  eventId: "limpeza-123"
};

const alojamentoLocalBody = {
  ...cleaningBody,
  email: "gestor@exemplo.pt",
  name: "Rita Almeida",
  serviceType: "regular",
  spaceType: "alojamento_local",
  spaceSize: "unknown",
  serviceFrequency: "undecided",
  oneTimeTiming: "",
  preferredWeekdays: ["flexible"],
  preferredTimePeriods: ["flexible"],
  alUnits: "2-3",
  alServices: ["rotation", "laundry"],
  alTurnaround: "3_5h",
  alAccess: "lockbox",
  consentVersion: "alojamento-local-2026-11-c",
  source: "guia_limpeza_alojamento_local",
  pageUrl: "https://guiadoproprietario.pt/servicos-limpeza/alojamento-local/",
  eventId: "alojamento-local-123"
};

before(async () => {
  buildDirectory = await mkdtemp(path.join(process.cwd(), ".tmp-subscribe-test-"));
  const outfile = path.join(buildDirectory, "subscribe.mjs");
  const {build}=await import(process.env.KIT_TEST_ESBUILD || "esbuild");
  await build({entryPoints:[path.resolve("functions/api/subscribe.ts")],outfile,bundle:true,platform:"node",format:"esm",tsconfigRaw:{compilerOptions:{}}});
  ({ onRequestPost } = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`));
});

beforeEach(async () => {
  archiveSql?.close();
  archiveSql = new DatabaseSync(":memory:");
  archiveSql.exec(await readFile("migrations/consent-archive/0001_consent_evidence.sql","utf8"));
  archiveSql.exec(await readFile('migrations/consent-archive/0002_cleaning_measurement_diagnostics.sql','utf8'));
  env.CONSENT_ARCHIVE_KEY="synthetic-archive-secret-for-local-tests-only";
  env.CONSENT_ARCHIVE_DB={prepare(query){let values=[];return {bind(...args){values=args;return this},async first(){return archiveSql.prepare(query).get(...values)||null},async run(){archiveSql.prepare(query).run(...values);return {success:true}}}}};
  calls = [];
});

after(async () => {
  globalThis.fetch = originalFetch;
  archiveSql?.close();
  await rm(buildDirectory, { recursive: true, force: true });
});

test("recusa pedidos sem o consentimento obrigatório", async () => {
  globalThis.fetch = async () => {
    throw new Error("A API não deveria ser chamada");
  };
  const response = await onRequestPost({
    request: requestFor({ ...ebookBody, consent1: false }),
    env
  });
  assert.equal(response.status, 400);
});

test("o formulário separa a newsletter obrigatória da publicidade opcional", async () => {
  const newsletterSource = await readFile(path.resolve("src/components/Newsletter.astro"), "utf8");
  assert.match(newsletterSource, /name="newsletter_consent"[^>]*required/u);
  assert.match(newsletterSource, /name="advertising_consent"/u);
  assert.match(newsletterSource, /Publicidade e ofertas[\s\S]*Opcional/u);
  assert.match(newsletterSource, /consent2: advertisingConsent\.checked/u);
});

test("mantém a recolha desligada quando falta o token", async () => {
  globalThis.fetch = async () => {
    throw new Error("A API não deveria ser chamada");
  };
  const response = await onRequestPost({
    request: requestFor(ebookBody),
    env: { ...env, SENDER_API_TOKEN: "" }
  });
  assert.equal(response.status, 503);
});

test("recusa versões anteriores ao consentimento que inclui o prazo de venda", async () => {
  globalThis.fetch = async () => {
    throw new Error("A API não deveria ser chamada");
  };
  const response = await onRequestPost({
    request: requestFor({ ...ebookBody, consentVersion: "2026-08-j" }),
    env
  });
  assert.equal(response.status, 400);
});

test("usa os grupos confirmados mesmo sem variáveis adicionais na Cloudflare", async () => {
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const response = await onRequestPost({
    request: requestFor({
      ...ebookBody,
      source: "newsletter",
      consentVersion: "newsletter-2026-09-b"
    }),
    env: { SENDER_API_TOKEN: "token-de-teste", CONSENT_ARCHIVE_DB:env.CONSENT_ARCHIVE_DB, CONSENT_ARCHIVE_KEY:env.CONSENT_ARCHIVE_KEY }
  });
  assert.equal(response.status, 200);
  assert.match(calls[2].url, /subscribers\/groups\/eEvG4m$/);
  assert.equal(calls[3].init.method, "DELETE");
  assert.match(calls[3].url, /subscribers\/groups\/egK8WG$/);
});

test("atualiza um subscritor e adiciona uma newsletter single opt-in ao grupo ativo", async () => {
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  };

  const response = await onRequestPost({
    request: requestFor({
      ...ebookBody,
      source: "newsletter",
      consentVersion: "newsletter-2026-09-b"
    }),
    env
  });

  assert.equal(response.status, 200);
  assert.equal(calls.length, 4);
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[1].init.method, "PATCH");
  assert.match(calls[2].url, /subscribers\/groups\/eEvG4m$/);
  assert.deepEqual(JSON.parse(calls[2].init.body), {
    subscribers: ["pessoa@exemplo.pt"],
    trigger_automation: false
  });
  assert.equal(calls[3].init.method, "DELETE");
  assert.match(calls[3].url, /subscribers\/groups\/egK8WG$/);
  assert.deepEqual(JSON.parse(calls[3].init.body), {
    subscribers: ["pessoa@exemplo.pt"]
  });
});

test("cria o pedido do guia sem autorização de parceiros e aciona a automação no fim", async () => {
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const status = init.method === "GET" ? 404 : init.method === "POST" && String(url).endsWith("/subscribers") ? 201 : 200;
    return new Response("{}", { status, headers: { "Content-Type": "application/json" } });
  };

  const response = await onRequestPost({
    request: requestFor(ebookBody),
    env
  });

  assert.equal(response.status, 200);
  assert.equal(calls.length, 2);
  const createBody = JSON.parse(calls[1].init.body);
  assert.equal(createBody.email, "pessoa@exemplo.pt");
  assert.equal(createBody.fields["{$CONSENT_PARCEIROS}"], "false");
  assert.equal(createBody.fields["{$LEAD_SOURCE}"], "ebook-vender-casa");
  assert.deepEqual(createBody.groups, ["egK8WG", "dJAl59"]);
  assert.equal(createBody.trigger_automation, true);
});

test("recusa o pedido de parceiros sem nome, telefone, código postal, prazo de venda ou autorização", async () => {
  globalThis.fetch = async () => {
    throw new Error("A API não deveria ser chamada");
  };

  const partnerBody = {
    ...ebookBody,
    source: "ebook-vender-casa-partner",
    name: "Marta Silva",
    phone: "912 345 678",
    postalCode: "1000-001",
    saleTimeline: "within_3_months"
  };

  const withoutConsent = await onRequestPost({
    request: requestFor(partnerBody),
    env
  });
  const withoutPhone = await onRequestPost({
    request: requestFor({ ...partnerBody, consent2: true, phone: "123" }),
    env
  });
  const withoutName = await onRequestPost({
    request: requestFor({ ...partnerBody, consent2: true, name: "" }),
    env
  });
  const invalidNameCharacter = await onRequestPost({
    request: requestFor({ ...partnerBody, consent2: true, name: "Marta@" }),
    env
  });
  const withoutPostalCode = await onRequestPost({
    request: requestFor({ ...partnerBody, consent2: true, postalCode: "1000" }),
    env
  });
  const withoutSaleTimeline = await onRequestPost({
    request: requestFor({ ...partnerBody, consent2: true, saleTimeline: "" }),
    env
  });

  assert.equal(withoutConsent.status, 400);
  assert.equal(withoutPhone.status, 400);
  assert.equal(withoutName.status, 400);
  assert.equal(invalidNameCharacter.status, 400);
  assert.equal(withoutPostalCode.status, 400);
  assert.equal(withoutSaleTimeline.status, 400);
  assert.deepEqual(await withoutConsent.json(), { error: "invalid_consent" });
  assert.deepEqual(await withoutPhone.json(), { error: "invalid_phone" });
  assert.deepEqual(await withoutName.json(), { error: "invalid_name" });
  assert.deepEqual(await invalidNameCharacter.json(), { error: "invalid_name" });
  assert.deepEqual(await withoutPostalCode.json(), { error: "invalid_postal_code" });
  assert.deepEqual(await withoutSaleTimeline.json(), { error: "invalid_sale_timeline" });
});

test("atualiza o contacto, guarda nome, telefone e localização e adiciona apenas o grupo de parceiros", async () => {
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith("https://json.geoapi.pt/")) {
      return Response.json({ Localidade: "Lisboa", Concelho: "Lisboa" });
    }
    return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  };

  const response = await onRequestPost({
    request: requestFor({
      ...ebookBody,
      source: "ebook-vender-casa-partner",
      name: "Marta Silva",
      phone: "+351 912 345 678",
      postalCode: "1000-001",
      saleTimeline: "3_to_12_months",
      consent2: true,
      eventId: "partner-123"
    }),
    env
  });

  assert.equal(response.status, 200);
  assert.equal(calls.length, 5);
  const updateBody = JSON.parse(calls[2].init.body);
  assert.equal(updateBody.phone, "+351 912 345 678");
  assert.equal(updateBody.firstname, "Marta Silva");
  assert.equal(updateBody.fields["{$CONSENT_PARCEIROS}"], "true");
  assert.equal(updateBody.fields["{$LEAD_SOURCE}"], "ebook-vender-casa-partner");
  assert.equal(updateBody.fields["{$CODIGO_POSTAL}"], "1000-001");
  assert.equal(updateBody.fields["{$LOCALIDADE}"], "Lisboa");
  assert.equal(updateBody.fields["{$PRAZO_VENDA}"], "Entre 3 e 12 meses");
  assert.match(calls[3].url, /subscribers\/groups\/egK8WG$/);
  assert.match(calls[4].url, /subscribers\/groups\/aKBm4l$/);
  assert.equal(calls.some(({ url }) => url.endsWith("/dJAl59")), false);
  assert.deepEqual(await response.json(), { ok: true, locality: "Lisboa", locationStored: true });
});

test("recusa um código postal que o serviço identifica como inexistente", async () => {
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return new Response("{}", { status: 404, headers: { "Content-Type": "application/json" } });
  };

  const response = await onRequestPost({
    request: requestFor({
      ...ebookBody,
      source: "ebook-vender-casa-partner",
      name: "Marta Silva",
      phone: "912 345 678",
      postalCode: "9999-999",
      saleTimeline: "selling_now",
      consent2: true
    }),
    env
  });

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "postal_not_found" });
  assert.equal(calls.length, 1);
});

test("cria uma lead direta de valor líquido apenas no grupo de parceiros quando o marketing não é autorizado", async () => {
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith("https://json.geoapi.pt/")) {
      return Response.json({ Localidade: "Lisboa" });
    }
    const status = init.method === "GET" ? 404 : 201;
    return new Response("{}", { status, headers: { "Content-Type": "application/json" } });
  };

  const response = await onRequestPost({
    request: requestFor({
      email: "direta@exemplo.pt",
      name: "Marta Silva",
      phone: "912 345 678",
      postalCode: "1000-001",
      saleTimeline: "within_3_months",
      consent1: true,
      consent2: false,
      consentVersion: "valor-liquido-2026-08-a",
      source: "valor-liquido-venda-direct",
      pageUrl: "https://guiadoproprietario.pt/quanto-me-sobra-se-vender/?utm_source=meta",
      eventId: "valor-liquido-123"
    }),
    env
  });

  assert.equal(response.status, 200);
  const createBody = JSON.parse(calls[2].init.body);
  assert.deepEqual(createBody.groups, ["aKBm4l"]);
  assert.equal(createBody.fields["{$CONSENT_PARCEIROS}"], "true");
  assert.equal("{$CONSENT_MARKETING}" in createBody.fields, false);
  assert.equal(createBody.fields["{$LEAD_SOURCE}"], "valor-liquido-venda-direct");
  assert.equal(createBody.trigger_automation, false);
});

test("adiciona a lead direta aos grupos de parceiros e marketing quando os dois consentimentos são dados", async () => {
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith("https://json.geoapi.pt/")) {
      return Response.json({ Localidade: "Lisboa" });
    }
    const status = init.method === "GET" ? 404 : 201;
    return new Response("{}", { status, headers: { "Content-Type": "application/json" } });
  };

  const response = await onRequestPost({
    request: requestFor({
      email: "marketing@exemplo.pt",
      name: "Marta Silva",
      phone: "912345678",
      postalCode: "1000-001",
      saleTimeline: "selling_now",
      consent1: true,
      consent2: true,
      consentVersion: "valor-liquido-2026-08-a",
      source: "valor-liquido-venda-direct",
      pageUrl: "https://guiadoproprietario.pt/quanto-me-sobra-se-vender/",
      eventId: "valor-liquido-456"
    }),
    env
  });

  assert.equal(response.status, 200);
  const createBody = JSON.parse(calls[2].init.body);
  assert.deepEqual(createBody.groups, ["egK8WG", "aKBm4l"]);
  assert.equal(createBody.fields["{$CONSENT_MARKETING}"], "true");
});

test("guarda o pedido de limpeza no dashboard e não envia dados operacionais ao Sender", async () => {
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith("https://json.geoapi.pt/")) {
      return Response.json({ Localidade: "Lisboa", Concelho: "Lisboa" });
    }
    if (String(url) === env.CLEANING_DASHBOARD_API_URL) return Response.json({ ok: true, lead_id: "lead-1" }, { status: 201 });
    return new Response("{}", {status:init.method === "GET" ? 404 : 201});
  };

  const response = await onRequestPost({ request: requestFor({...cleaningBody, contactPreferences:["whatsapp","email"]}), env });
  assert.equal(response.status, 200);
  assert.ok(calls[2].url.endsWith("/api/sender-sync"));
  assert.ok(calls[3].url.endsWith("/api/partner-sender-sync"));
  assert.equal(calls.some(call => call.url.startsWith("https://api.sender.net/")), false);
  const dashboardCall = calls[1];
  const dashboardBody = JSON.parse(dashboardCall.init.body);
  assert.equal(dashboardCall.init.headers.Authorization, "Bearer token-dashboard-teste");
  assert.equal(dashboardBody.event_id, "limpeza-123");
  assert.equal(dashboardBody.municipality, "Lisboa");
  assert.equal(dashboardBody.service_type, "profunda");
  assert.equal(dashboardBody.name, "Marta Silva");
  assert.equal(dashboardBody.phone, "912 345 678");
  assert.deepEqual(dashboardBody.preferred_weekdays, []);
  assert.deepEqual(dashboardBody.preferred_time_periods, ["morning"]);
  assert.deepEqual(dashboardBody.contact_preferences, ["whatsapp","email"]);
  const {clientIpKey}=await import("../functions/lib/client-ip-key.mjs");
  assert.equal(dashboardBody.client_ip_key,await clientIpKey(env.CONSENT_ARCHIVE_KEY,"192.0.2.10"));
  assert.equal(dashboardBody.client_ip,undefined);
  assert.equal(dashboardBody.consent_partner_sharing, true);
  assert.equal(dashboardBody.consent_marketing, false);
  assert.deepEqual(await response.json(), { ok: true, locality: "Lisboa", senderSyncQueued:true, dashboardStored: true });
});

test("recupera o concelho local do dashboard quando a confirmação externa está indisponível", async () => {
  let geoAttempts = 0;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith("https://json.geoapi.pt/")) {
      geoAttempts += 1;
      throw new Error("serviço temporariamente indisponível");
    }
    if (String(url) === env.CLEANING_DASHBOARD_API_URL) {
      return Response.json({ ok: true, lead_id: "lead-local", municipality: "Lisboa" }, { status: 201 });
    }
    return new Response("{}", {status:init.method === "GET" ? 404 : 201});
  };

  const response = await onRequestPost({ request: requestFor(cleaningBody), env });
  assert.equal(response.status, 200);
  assert.equal(geoAttempts, 2);
  const dashboardBody = JSON.parse(calls.find(x=>x.url===env.CLEANING_DASHBOARD_API_URL).init.body);
  assert.equal(dashboardBody.postal_code, "1000-001");
  assert.equal(dashboardBody.municipality, "Por confirmar");
  assert.deepEqual(await response.json(), {
    ok: true,
    locality: "Lisboa",
    senderSyncQueued:true,
    dashboardStored: true
  });
});

test("adiciona o pedido de limpeza à newsletter apenas com autorização opcional via fila persistente", async () => {
 globalThis.fetch=async(url,init={})=>{calls.push({url:String(url),init});if(String(url).startsWith('https://json.geoapi.pt/'))return Response.json({Localidade:'Lisboa',Concelho:'Lisboa'});if(String(url)===env.CLEANING_DASHBOARD_API_URL)return Response.json({ok:true,lead_id:'queued'}, {status:201});return Response.json({ok:true,job:null});};
 const response=await onRequestPost({request:requestFor({...cleaningBody,consent2:true}),env});assert.equal(response.status,200);
 assert.equal(JSON.parse(calls.find(c=>c.url===env.CLEANING_DASHBOARD_API_URL).init.body).consent_marketing,true);
 assert.equal((await response.json()).senderSyncQueued,true);
 assert.ok(calls.some(c=>c.url.endsWith('/api/sender-sync')));
});

test("guarda o pedido AL no dashboard e regista o utilizador no grupo de limpeza", async () => {
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith("https://json.geoapi.pt/")) return Response.json({ Localidade: "Porto", Concelho: "Porto" });
    if (String(url) === env.CLEANING_DASHBOARD_API_URL) return Response.json({ ok: true, lead_id: "lead-al-1" }, { status: 201 });
    return new Response("{}", {status:init.method === "GET" ? 404 : 201});
  };

  const response = await onRequestPost({ request: requestFor(alojamentoLocalBody), env });
  assert.equal(response.status, 200);
  const dashboardBody = JSON.parse(calls.find(x=>x.url===env.CLEANING_DASHBOARD_API_URL).init.body);
  assert.equal(dashboardBody.segmento, "alojamento-local");
  assert.equal(dashboardBody.space_type, "alojamento_local");
  assert.equal(dashboardBody.municipality, "Porto");
  assert.equal(dashboardBody.al_units, "2-3");
  assert.deepEqual(dashboardBody.al_services, ["rotation", "laundry"]);
  assert.equal(dashboardBody.al_turnaround, "3_5h");
  assert.equal(dashboardBody.al_access, "lockbox");
  assert.equal(dashboardBody.origem, "landing-alojamento-local");
});

test("adiciona o contacto de alojamento local ao Sender apenas com consentimento opcional via fila persistente", async () => {
 globalThis.fetch=async(url,init={})=>{calls.push({url:String(url),init});if(String(url).startsWith('https://json.geoapi.pt/'))return Response.json({Localidade:'Lisboa',Concelho:'Lisboa'});if(String(url)===env.CLEANING_DASHBOARD_API_URL)return Response.json({ok:true,lead_id:'queued'}, {status:201});return Response.json({ok:true,job:null});};
 const response=await onRequestPost({request:requestFor({...alojamentoLocalBody,consent2:true}),env});assert.equal(response.status,200);
 assert.equal(JSON.parse(calls.find(c=>c.url===env.CLEANING_DASHBOARD_API_URL).init.body).consent_marketing,true);
 assert.equal((await response.json()).senderSyncQueued,true);
 assert.ok(calls.some(c=>c.url.endsWith('/api/sender-sync')));
});

test("preserva a localidade do pedido enfileirado quando o serviço externo falha", async () => {
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith("https://json.geoapi.pt/")) throw new Error("serviço externo indisponível");
    if (String(url) === env.CLEANING_DASHBOARD_API_URL) {
      return Response.json({ ok: true, lead_id: "lead-al-local", municipality: "Lisboa" }, { status: 201 });
    }
    const status = init.method === "GET" ? 404 : 201;
    return new Response("{}", { status, headers: { "Content-Type": "application/json" } });
  };

  const response = await onRequestPost({
    request: requestFor({ ...alojamentoLocalBody, postalCode: "1600-014", consent2: true }),
    env
  });

  assert.equal(response.status, 200);
  const dashboardCall = calls.find(({ url }) => url === env.CLEANING_DASHBOARD_API_URL);
  assert.equal(JSON.parse(dashboardCall.init.body).postal_code, "1600-014");
  assert.ok(calls.some(c=>c.url.endsWith("/api/sender-sync")));
  assert.equal((await response.json()).locality, "Lisboa");
});

test("recusa pedidos de alojamento local incompletos", async () => {
  globalThis.fetch = async () => { throw new Error("A API não deveria ser chamada"); };
  const missingUnits = await onRequestPost({ request: requestFor({ ...alojamentoLocalBody, alUnits: "" }), env });
  const missingServices = await onRequestPost({ request: requestFor({ ...alojamentoLocalBody, alServices: [] }), env });
  const missingTurnaround = await onRequestPost({ request: requestFor({ ...alojamentoLocalBody, alTurnaround: "" }), env });
  const missingAccess = await onRequestPost({ request: requestFor({ ...alojamentoLocalBody, alAccess: "" }), env });
  assert.deepEqual(await missingUnits.json(), { error: "invalid_al_units" });
  assert.deepEqual(await missingServices.json(), { error: "invalid_al_services" });
  assert.deepEqual(await missingTurnaround.json(), { error: "invalid_al_turnaround" });
  assert.deepEqual(await missingAccess.json(), { error: "invalid_al_access" });
});

test("não apresenta sucesso quando o dashboard de limpeza falha", async () => {
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith("https://json.geoapi.pt/")) return Response.json({ Localidade: "Lisboa", Concelho: "Lisboa" });
    return new Response("{}", { status: 401, headers: { "Content-Type": "application/json" } });
  };

  const response = await onRequestPost({ request: requestFor(cleaningBody), env });
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "dashboard_error", code: "dashboard_401" });
});

test("recusa pedidos de limpeza incompletos ou com disponibilidade incompatível", async () => {
  globalThis.fetch = async () => { throw new Error("A API não deveria ser chamada"); };
  const missingService = await onRequestPost({ request: requestFor({ ...cleaningBody, serviceType: "" }), env });
  const missingTiming = await onRequestPost({ request: requestFor({ ...cleaningBody, oneTimeTiming: "" }), env });
  const missingDate = await onRequestPost({ request: requestFor({ ...cleaningBody, oneTimeTiming: "specific_date", preferredDate: "" }), env });
  const missingWeekday = await onRequestPost({
    request: requestFor({ ...cleaningBody, serviceFrequency: "weekly", oneTimeTiming: "next_week", preferredWeekdays: [] }), env
  });
  assert.deepEqual(await missingService.json(), { error: "invalid_service_type" });
  assert.deepEqual(await missingTiming.json(), { error: "invalid_one_time_timing" });
  assert.deepEqual(await missingDate.json(), { error: "invalid_preferred_date" });
  assert.deepEqual(await missingWeekday.json(), { error: "invalid_preferred_weekday" });
});

test("envia vários dias e períodos para o matching", async () => {
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith("https://json.geoapi.pt/")) return Response.json({ Localidade: "Lisboa", Concelho: "Lisboa" });
    if (String(url) === env.CLEANING_DASHBOARD_API_URL) return Response.json({ ok: true, lead_id: "lead-multi" }, { status: 201 });
    return new Response("{}", {status:init.method === "GET" ? 404 : 201});
  };

  const response = await onRequestPost({
    request: requestFor({
      ...cleaningBody,
      serviceFrequency: "weekly", oneTimeTiming: "next_week",
      preferredWeekdays: ["monday", "wednesday", "friday"],
      preferredTimePeriods: ["morning", "afternoon"]
    }),
    env
  });

  assert.equal(response.status, 200);
  const dashboardBody = JSON.parse(calls.find(x=>x.url===env.CLEANING_DASHBOARD_API_URL).init.body);
  assert.deepEqual(dashboardBody.preferred_weekdays, ["monday", "wednesday", "friday"]);
  assert.deepEqual(dashboardBody.preferred_time_periods, ["morning", "afternoon"]);
});

test("não perde a lead se os campos de localização ainda não existirem no Sender", async () => {
  let senderWriteAttempts = 0;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith("https://json.geoapi.pt/")) {
      return Response.json({ Localidade: "Lisboa" });
    }
    if (init.method === "PATCH") {
      senderWriteAttempts += 1;
      return new Response("{}", { status: senderWriteAttempts === 1 ? 422 : 200 });
    }
    return new Response("{}", { status: 200 });
  };

  const response = await onRequestPost({
    request: requestFor({
      ...ebookBody,
      source: "ebook-vender-casa-partner",
      name: "Marta Silva",
      phone: "912 345 678",
      postalCode: "1000-001",
      saleTimeline: "value_only",
      consent2: true
    }),
    env
  });

  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.locationStored, false);
  const fallbackBody = JSON.parse(calls[3].init.body);
  assert.equal("{$CODIGO_POSTAL}" in fallbackBody.fields, false);
  assert.equal("{$LOCALIDADE}" in fallbackBody.fields, false);
  assert.equal("{$PRAZO_VENDA}" in fallbackBody.fields, false);
});

test("cria uma subscrição nova da newsletter diretamente no grupo ativo", async () => {
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const status = init.method === "GET" ? 404 : 201;
    return new Response("{}", { status, headers: { "Content-Type": "application/json" } });
  };

  const response = await onRequestPost({
    request: requestFor({
      ...ebookBody,
      source: "newsletter",
      consentVersion: "newsletter-2026-09-b"
    }),
    env
  });

  assert.equal(response.status, 200);
  assert.equal(calls.length, 2);
  const createBody = JSON.parse(calls[1].init.body);
  assert.deepEqual(createBody.groups, ["eEvG4m"]);
  assert.equal(createBody.fields["{$CONSENT_PUBLICIDADE}"], "false");
  assert.equal(createBody.fields["{$CONSENT_PARCEIROS}"], "false");
  assert.equal(createBody.trigger_automation, false);
});

test("adiciona publicidade apenas quando o segundo consentimento é dado", async () => {
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const status = init.method === "GET" ? 404 : 201;
    return new Response("{}", { status, headers: { "Content-Type": "application/json" } });
  };

  const response = await onRequestPost({
    request: requestFor({
      ...ebookBody,
      consent2: true,
      source: "newsletter",
      consentVersion: "newsletter-2026-09-b"
    }),
    env
  });

  assert.equal(response.status, 200);
  const createBody = JSON.parse(calls[1].init.body);
  assert.deepEqual(createBody.groups, ["eEvG4m", "egK8WG"]);
  assert.equal(createBody.fields["{$CONSENT_PUBLICIDADE}"], "true");
  assert.equal(createBody.fields["{$CONSENT_PARCEIROS}"], "false");
});

test("guarda o consentimento da landing direta de verificação no grupo de marketing", async () => {
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const status = init.method === "GET" ? 404 : 201;
    return new Response("{}", { status, headers: { "Content-Type": "application/json" } });
  };

  const response = await onRequestPost({
    request: requestFor({
      email: "verificacao@exemplo.pt",
      consent1: true,
      consent2: false,
      consentVersion: "verificacao-direto-2026-09-a",
      source: "verificacao-anuncio-direct",
      pageUrl: "https://guiadoproprietario.pt/verificacao/enviar-direto/",
      eventId: "verificacao-direta-123"
    }),
    env
  });

  assert.equal(response.status, 200);
  const createBody = JSON.parse(calls[1].init.body);
  assert.deepEqual(createBody.groups, ["egK8WG"]);
  assert.equal(createBody.fields["{$CONSENT_MARKETING}"], "true");
  assert.equal(createBody.fields["{$CONSENT_PARCEIROS}"], "false");
  assert.equal(createBody.fields["{$CONSENT_VERSAO}"], "verificacao-direto-2026-09-a");
  assert.equal(createBody.fields["{$LEAD_SOURCE}"], "verificacao-anuncio-direct");
  assert.equal(createBody.trigger_automation, false);
});

test("não apresenta sucesso quando o Sender falha", async () => {
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return new Response("{}", { status: 401, headers: { "Content-Type": "application/json" } });
  };

  const response = await onRequestPost({ request: requestFor(ebookBody), env });
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "provider_error", code: "lookup_401" });
});

test("regista as submissões válidas das duas landings de limpeza como Lead no Meta", async () => {
  const [generalLanding, localAccommodationLanding, deployWorkflow] = await Promise.all([
    readFile(path.resolve("src/scripts/landings/limpezas.js"), "utf8"),
    readFile(path.resolve("public/scripts/landings/alojamento-local-cleaning.js"), "utf8"),
    readFile(path.resolve(".github/workflows/deploy-pages-functions-direct.yml"), "utf8")
  ]);

  assert.match(generalLanding, /trackCleaningLead\(window, submissionId\)/);
  assert.match(localAccommodationLanding, /fbq\("track", "Lead", \{ content_name: "limpeza-alojamento-local" \}, \{ eventID: submissionId \}\)/);
  assert.doesNotMatch(generalLanding, /fbq\("track", "Contact"/);
  assert.doesNotMatch(localAccommodationLanding, /fbq\("track", "Contact"/);
  assert.match(deployWorkflow, /src\/scripts\/landings\/limpezas\.js/);
  assert.match(deployWorkflow, /public\/scripts\/landings\/alojamento-local-cleaning\.js/);
});

test("não envia para o Sender sem guardar primeiro a evidência",async()=>{globalThis.fetch=async()=>{throw Error("Sender não deve ser contactado")};const response=await onRequestPost({request:requestFor(ebookBody),env:{...env,CONSENT_ARCHIVE_DB:undefined}});assert.equal(response.status,503);});
test("falha do Sender conserva a evidência original",async()=>{globalThis.fetch=async()=>new Response("{}",{status:503});const response=await onRequestPost({request:requestFor(ebookBody),env});assert.equal(response.status,502);assert.equal(archiveSql.prepare("SELECT count(*) AS n FROM consent_evidence").get().n,1);});

for(const body of [cleaningBody,alojamentoLocalBody])for(const consent2 of [false,true])test('Sender unavailable keeps cleaning lead queued '+body.source+' newsletter='+consent2,async()=>{
 globalThis.fetch=async(url,init={})=>{calls.push({url:String(url),init});if(String(url).startsWith('https://json.geoapi.pt/'))return Response.json({Localidade:'Lisboa',Concelho:'Lisboa'});if(String(url).endsWith('/api/sender-sync'))throw Error('temporary failure');return Response.json({ok:true,lead_id:'test'});};
 const r=await onRequestPost({request:requestFor({...body,consent2}),env});assert.equal(r.status,200);assert.equal((await r.json()).senderSyncQueued,true);assert.equal(JSON.parse(calls.find(c=>c.url===env.CLEANING_DASHBOARD_API_URL).init.body).consent_marketing,consent2);
});

test('cleaning requests cannot bypass the final confirmation, including AL',async()=>{
 for(const body of [cleaningBody,alojamentoLocalBody])for(const requestConfirmed of [false,undefined]){
  globalThis.fetch=async()=>{throw Error('No external service should be called');};
  const r=await onRequestPost({request:requestFor({...body,requestConfirmed}),env});assert.equal(r.status,400);assert.equal((await r.json()).error,'request-not-confirmed');
 }
});

test("recusa preferências de contacto inválidas antes de encaminhar o pedido", async () => {
 globalThis.fetch = async () => { throw new Error("Não deve encaminhar dados inválidos"); };
 for(const contactPreferences of [[], ["telegram"], "whatsapp"]){
  const response=await onRequestPost({request:requestFor({...cleaningBody,contactPreferences}),env});
  assert.equal(response.status,400);assert.deepEqual(await response.json(),{error:"invalid_contact_preferences"});
 }
});

test("encaminha curiosidade sobre preços mantendo a autorização e as preferências", async () => {
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith("https://json.geoapi.pt/")) {
      return Response.json({ Localidade: "Lisboa", Concelho: "Lisboa" });
    }
    if (String(url) === env.CLEANING_DASHBOARD_API_URL) return Response.json({ ok: true, lead_id: "lead-1" }, { status: 201 });
    return new Response("{}", {status:init.method === "GET" ? 404 : 201});
  };

  const response = await onRequestPost({ request: requestFor({...cleaningBody, contactPreferences:["whatsapp","email"], oneTimeTiming:"compare_prices"}), env });
  assert.equal(response.status, 200);
  assert.ok(calls[2].url.endsWith("/api/sender-sync"));
  assert.ok(calls[3].url.endsWith("/api/partner-sender-sync"));
  assert.equal(calls.some(call => call.url.startsWith("https://api.sender.net/")), false);
  const dashboardCall = calls[1];
  const dashboardBody = JSON.parse(dashboardCall.init.body);
  assert.equal(dashboardCall.init.headers.Authorization, "Bearer token-dashboard-teste");
  assert.equal(dashboardBody.event_id, "limpeza-123");
  assert.equal(dashboardBody.municipality, "Lisboa");
  assert.equal(dashboardBody.service_type, "profunda");
  assert.equal(dashboardBody.one_time_timing, "compare_prices");
  assert.equal(dashboardBody.name, "Marta Silva");
  assert.equal(dashboardBody.phone, "912 345 678");
  assert.deepEqual(dashboardBody.preferred_weekdays, []);
  assert.deepEqual(dashboardBody.preferred_time_periods, ["morning"]);
  assert.deepEqual(dashboardBody.contact_preferences, ["whatsapp","email"]);
  assert.equal(dashboardBody.consent_partner_sharing, true);
  assert.equal(dashboardBody.consent_marketing, false);
  assert.deepEqual(await response.json(), { ok: true, locality: "Lisboa", senderSyncQueued:true, dashboardStored: true });
});

test("encaminha a data a combinar mantendo a autorização e as preferências", async () => {
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith("https://json.geoapi.pt/")) {
      return Response.json({ Localidade: "Lisboa", Concelho: "Lisboa" });
    }
    if (String(url) === env.CLEANING_DASHBOARD_API_URL) return Response.json({ ok: true, lead_id: "lead-1" }, { status: 201 });
    return new Response("{}", {status:init.method === "GET" ? 404 : 201});
  };

  const response = await onRequestPost({ request: requestFor({...cleaningBody, contactPreferences:["whatsapp","email"], oneTimeTiming:"flexible"}), env });
  assert.equal(response.status, 200);
  assert.ok(calls[2].url.endsWith("/api/sender-sync"));
  assert.ok(calls[3].url.endsWith("/api/partner-sender-sync"));
  assert.equal(calls.some(call => call.url.startsWith("https://api.sender.net/")), false);
  const dashboardCall = calls[1];
  const dashboardBody = JSON.parse(dashboardCall.init.body);
  assert.equal(dashboardCall.init.headers.Authorization, "Bearer token-dashboard-teste");
  assert.equal(dashboardBody.event_id, "limpeza-123");
  assert.equal(dashboardBody.municipality, "Lisboa");
  assert.equal(dashboardBody.service_type, "profunda");
  assert.equal(dashboardBody.one_time_timing, "flexible");
  assert.equal(dashboardBody.name, "Marta Silva");
  assert.equal(dashboardBody.phone, "912 345 678");
  assert.deepEqual(dashboardBody.preferred_weekdays, []);
  assert.deepEqual(dashboardBody.preferred_time_periods, ["morning"]);
  assert.deepEqual(dashboardBody.contact_preferences, ["whatsapp","email"]);
  assert.equal(dashboardBody.consent_partner_sharing, true);
  assert.equal(dashboardBody.consent_marketing, false);
  assert.deepEqual(await response.json(), { ok: true, locality: "Lisboa", senderSyncQueued:true, dashboardStored: true });
});


test("encaminha várias modalidades num único pedido, mantendo notas e consentimentos", async () => {
 globalThis.fetch=async (url,init={})=>{
  calls.push({url:String(url),init});
  if(String(url).startsWith("https://json.geoapi.pt/"))return Response.json({Localidade:"Lisboa"});
  if(String(url)===env.CLEANING_DASHBOARD_API_URL)return Response.json({ok:true,lead_id:"one-combined-request",municipality:"Lisboa"},{status:201});
  return Response.json({ok:true});
 };
 const response=await onRequestPost({env,request:requestFor({...cleaningBody,serviceTypes:["profunda","regular","regular"],additionalNotes:"Profunda inicial e manutenção semanal"})});
 assert.equal(response.status,200);
 const stored=calls.filter(c=>c.url===env.CLEANING_DASHBOARD_API_URL);assert.equal(stored.length,1);
 const body=JSON.parse(stored[0].init.body);assert.deepEqual(body.service_types,["regular","profunda"]);assert.equal(body.service_type,"regular");
 assert.equal(body.additional_notes,"Profunda inicial e manutenção semanal");assert.equal(body.consent_partner_sharing,true);assert.equal(body.request_confirmed,true);
});

test("recusa listas vazias, inválidas ou contraditórias antes de criar o pedido", async () => {
 globalThis.fetch=async()=>{throw Error("No external call expected");};
 for(const serviceTypes of [[],["profunda","unknown"],"profunda",null,Array(7).fill("profunda")]){
  const response=await onRequestPost({env,request:requestFor({...cleaningBody,serviceTypes})});assert.equal(response.status,400);assert.equal((await response.json()).error,"invalid_service_type");
 }
 const conflicting=await onRequestPost({env,request:requestFor({...cleaningBody,serviceType:"mudanca",serviceTypes:["regular","profunda"]})});assert.equal(conflicting.status,400);
});

test('successful cleaning lead records measurement choice separately from newsletter permission',async()=>{
 globalThis.fetch=async(url,init={})=>{calls.push({url:String(url),init});if(String(url).startsWith('https://json.geoapi.pt/'))return Response.json({Localidade:'Lisboa',Concelho:'Lisboa'});if(String(url).endsWith('/api/sender-sync'))throw Error('temporary failure');return Response.json({ok:true,lead_id:'test'});};
 const request=requestFor({...cleaningBody,consent2:false,measurementPixelState:'callable'});
 request.headers.set('Cookie','gp_cookie_preferences='+encodeURIComponent(JSON.stringify({version:'2026-09-01-1',measurement:true,savedAt:new Date().toISOString()})));
 const response=await onRequestPost({request,env});assert.equal(response.status,200);
 const row=archiveSql.prepare('SELECT * FROM cleaning_measurement_diagnostics').get();assert.equal(row.measurement_choice,'accepted');assert.equal(row.browser_pixel_state,'callable');
 const invalid=await onRequestPost({request:requestFor({...cleaningBody,eventId:'invalid-attempt',requestConfirmed:false}),env});assert.equal(invalid.status,400);
 assert.equal(archiveSql.prepare('SELECT count(*) n FROM cleaning_measurement_diagnostics').get().n,1);
});
test('retired premium submissions return the normal-form destination without integrations',async()=>{
 const result=await onRequestPost({request:new Request('https://test/api/subscribe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source:'guia_limpeza_premium',email:'test@example.invalid'})}),env,waitUntil:()=>{throw Error('No job expected');}});assert.equal(result.status,410);assert.equal((await result.json()).redirect,'/servicos-limpeza/#pedido');assert.equal(calls.length,0);
});


for (const [code, path, expectedOrigin] of [
 ['A','/servicos-limpeza/','landing-servicos-limpeza'],
 ['B','/servicos-limpeza/plataforma/','landing-limpeza-plataforma'],
 ['C','/servicos-limpeza/mais-tempo/','landing-limpeza-mais-tempo'],
]) test('cleaning variant '+code+': accepted requests use the durable Sender queue and deduplicated test conversion', async()=>{
 const {redirectToVariant}=await import('../functions/lib/landing-tests.mjs');
 archiveSql.exec(`CREATE TABLE landing_tests (slug TEXT PRIMARY KEY,revision INTEGER,active INTEGER,variants TEXT);
 CREATE TABLE landing_test_runs (slug TEXT,revision INTEGER,active INTEGER,variants TEXT);
 CREATE TABLE landing_test_visits (id TEXT PRIMARY KEY,slug TEXT,revision INTEGER,variant TEXT,assigned_at INTEGER,cta INTEGER,started INTEGER);
 CREATE TABLE landing_test_leads (slug TEXT,lead_key TEXT,visit_id TEXT,PRIMARY KEY(slug,lead_key));`);
 const variants=JSON.stringify([{code,path,weight:100,paused:false}]);
 archiveSql.prepare('INSERT INTO landing_tests VALUES (?,1,1,?)').run('limpeza',variants);
 archiveSql.prepare('INSERT INTO landing_test_runs VALUES (?,1,1,?)').run('limpeza',variants);
 const database={prepare(sql){const statement=archiveSql.prepare(sql);const bind=(...args)=>({first:async()=>statement.get(...args)||null,run:async()=>{statement.run(...args);return {success:true}}});return {...bind(),bind};},async batch(statements){for(const statement of statements)await statement.run();}};
 const testEnv={...env,LANDING_TESTS_DB:database};
 const response=await redirectToVariant({request:new Request('https://guiadoproprietario.pt/go/limpeza?utm_campaign=teste&utm_content=criativo&fbclid=click-test'),env:testEnv,params:{slug:'limpeza'}});
 const pageUrl=response.headers.get('Location');
 assert.equal(response.status,302);assert.equal(new URL(pageUrl).pathname,path);
 assert.equal(new URL(pageUrl).searchParams.get('utm_campaign'),'teste');
 let accepted=0;
 globalThis.fetch=async(url,init={})=>{
  calls.push({url:String(url),init});
  if(String(url).startsWith('https://json.geoapi.pt/'))return Response.json({Localidade:'Lisboa',Concelho:'Lisboa'});
  if(String(url)===env.CLEANING_DASHBOARD_API_URL){accepted++;return Response.json({ok:true,lead_id:'local-test'}, {status:201});}
  // Provider/worker failure after durable storage must not lose the accepted request.
  if(String(url).endsWith('/api/sender-sync'))throw Error('Temporary worker failure');
  return Response.json({ok:true});
 };
 const request=()=>{
  const result=requestFor({...cleaningBody,pageUrl,consent2:false,contactPreferences:['whatsapp']});
  result.headers.set('Origin','https://guiadoproprietario.pt');
  result.headers.set('Cookie','gp_cookie_preferences='+encodeURIComponent(JSON.stringify({version:'2026-09-01-1',measurement:true,savedAt:new Date().toISOString()})));
  return result;
 };
 for(let i=0;i<2;i++){
  const result=await onRequestPost({request:request(),env:testEnv});assert.equal(result.status,200);assert.equal((await result.json()).senderSyncQueued,true);
 }
 assert.equal(accepted,2);
 const payload=JSON.parse(calls.find(c=>c.url===env.CLEANING_DASHBOARD_API_URL).init.body);
 assert.equal(payload.origem,expectedOrigin);assert.equal(payload.utm_campaign,'teste');assert.equal(payload.utm_content,'criativo');
 assert.equal(payload.request_confirmed,true);assert.equal(payload.consent_partner_sharing,true);assert.equal(payload.consent_marketing,false);
 assert.equal(calls.some(c=>c.url.startsWith('https://api.sender.net')),false);
 assert.equal(archiveSql.prepare('SELECT count(*) n FROM landing_test_leads').get().n,1);
 assert.equal(archiveSql.prepare('SELECT variant FROM landing_test_visits').get().variant,code);
 // Backend refusal must never count a conversion.
 globalThis.fetch=async(url)=>String(url).startsWith('https://json.geoapi.pt/')?Response.json({Localidade:'Lisboa',Concelho:'Lisboa'}):Response.json({error:'rejected'},{status:503});
 assert.equal((await onRequestPost({request:request(),env:testEnv})).status,503);
 assert.equal(archiveSql.prepare('SELECT count(*) n FROM landing_test_leads').get().n,1);
});
