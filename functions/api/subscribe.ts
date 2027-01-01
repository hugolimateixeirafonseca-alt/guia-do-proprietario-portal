import {recordCleaningMeasurement} from '../lib/cleaning-measurement-diagnostics.mjs';
import {clientIpKey} from "../lib/client-ip-key.mjs";
import { processSenderSync } from "../lib/cleaning-sender-sync.mjs";
import { cleaningLandingOrigin } from "../lib/cleaning-landing-origin.mjs";
import { cleaningAttribution } from "../lib/cleaning-attribution.mjs";
import { energyIntakeConfigured, landingLeadUrl, recordAcceptedLandingLead } from "../lib/landing-tests.mjs";
import { recordConsent } from "../lib/consent-archive.mjs";
import {
  CONSENT_TEXT,
  ENERGY_ANALYSIS_CONSENT_VERSION,
  LIMPEZA_CONSENT_VERSION,
  ALOJAMENTO_LOCAL_CONSENT_VERSION,
  NEWSLETTER_CONSENT_VERSION,
  VERIFICACAO_DIRECT_CONSENT_VERSION,
  type ConsentVersion
} from "../../src/data/consent";

interface Env {
  CONSENT_ARCHIVE_DB?: unknown;
  CONSENT_ARCHIVE_KEY?: string;
  LANDING_TESTS_DB?: unknown;
  SENDER_GROUP_ENERGY_ANALYSIS?: string;
  SENDER_API_TOKEN?: string;
  SENDER_GROUP_NEWSLETTER?: string;
  SENDER_GROUP_MARKETING?: string;
  SENDER_GROUP_GUIA_VENDER_CASA?: string;
  SENDER_GROUP_GUIA_PARCEIROS?: string;
  CLEANING_DASHBOARD_API_URL?: string;
  CLEANING_DASHBOARD_API_TOKEN?: string;
}

interface SubscribeBody {
  premiumRecoveryKey?: unknown;
  presentedPartners?: unknown;
  premiumPartner?: unknown;
  premiumPlan?: unknown;
  premiumName?: unknown;
  premiumVersion?: unknown;
  premiumProducts?: unknown;
  premiumPreferences?: unknown;
  measurementPixelState?: unknown;
  requestConfirmed?: unknown;
  email?: unknown;
  consent1?: unknown;
  consent2?: unknown;
  consentVersion?: unknown;
  source?: unknown;
  pageUrl?: unknown;
  eventId?: unknown;
  phone?: unknown;
  postalCode?: unknown;
  name?: unknown;
  saleTimeline?: unknown;
  serviceType?: unknown;
  serviceTypes?: unknown;
  spaceType?: unknown;
  spaceSize?: unknown;
  serviceFrequency?: unknown;
  oneTimeTiming?: unknown;
  preferredDate?: unknown;
  preferredWeekday?: unknown;
  preferredTimePeriod?: unknown;
  preferredWeekdays?: unknown;
  preferredTimePeriods?: unknown;
  contactPreferences?: unknown;
  additionalNotes?: unknown;
  alUnits?: unknown;
  alServices?: unknown;
  alTurnaround?: unknown;
  alAccess?: unknown;
}

interface RequestContext {
  waitUntil?: (promise: Promise<unknown>) => void;
  request: Request;
  env: Env;
}

const SENDER_API = "https://api.sender.net/v2";
const GEO_API = "https://json.geoapi.pt/codigo_postal";
const DEFAULT_GROUPS = {
  newsletter: "eEvG4m",
  marketing: "egK8WG",
  guiaVenderCasa: "dJAl59",
  guiaParceiros: "aKBm4l"
} as const;

const CLEANING_LABELS = {
  serviceType: {
    regular: "Limpeza regular", profunda: "Limpeza profunda", pos_obra: "Limpeza pós-obra",
    mudanca: "Limpeza de mudança", empresarial: "Limpeza de empresa", outra: "Outro serviço"
  },
  spaceType: {
    apartamento: "Apartamento", moradia: "Moradia", escritorio: "Escritório", loja: "Loja",
    alojamento_local: "Alojamento local", outro: "Outro espaço"
  },
  spaceSize: {
    t0_t1: "T0 / T1", t2: "T2", t3: "T3", t4_mais: "T4 ou superior",
    small_space: "Espaço pequeno", medium_space: "Espaço médio", large_space: "Espaço grande",
    unknown: "Não sabe indicar"
  },
  frequency: {
    one_time: "Apenas uma vez", weekly: "Todas as semanas", fortnightly: "De 15 em 15 dias",
    monthly: "Uma vez por mês", undecided: "Frequência por decidir"
  },
  timing: {
    asap: "O mais rápido possível", this_week: "Esta semana", next_week: "Próxima semana",
    specific_date: "Data específica", flexible: "A combinar com o profissional de limpeza", compare_prices: "A combinar"
  },
  weekday: {
    monday: "Segunda-feira", tuesday: "Terça-feira", wednesday: "Quarta-feira",
    thursday: "Quinta-feira", friday: "Sexta-feira", saturday: "Sábado", sunday: "Domingo", flexible: "Dia flexível"
  },
  period: { morning: "Manhã", afternoon: "Tarde", flexible: "Período indiferente" }
} as const;

const AL_LABELS = {
  units: { "1": "1 alojamento", "2-3": "2 a 3 alojamentos", "4-9": "4 a 9 alojamentos", "10-plus": "10 ou mais alojamentos" },
  service: {
    rotation: "Limpeza entre estadias", laundry: "Roupa de cama e banho",
    consumables: "Reposição de consumíveis", deep: "Limpeza profunda pontual",
    maintenance: "Pequenas reparações"
  },
  turnaround: {
    under_3h: "Menos de 3 horas", "3_5h": "Entre 3 e 5 horas", over_5h: "Mais de 5 horas",
    free_day: "Costuma haver um dia livre", varies: "Varia muito"
  },
  access: {
    lockbox: "Cofre ou código", company_key: "A empresa fica com chave",
    in_person: "Alguém abre a porta", undecided: "Ainda por definir"
  }
} as const;

const SALE_TIMELINES = {
  selling_now: "Já estou a tentar vender",
  within_3_months: "Nos próximos 3 meses",
  "3_to_12_months": "Entre 3 e 12 meses",
  value_only: "Só quero saber o valor, sem intenção de vender para já"
} as const;

const json = (body: object, status: number) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

const cleanText = (value: unknown, maxLength: number) =>
  typeof value === "string" ? value.trim().slice(0, maxLength) : "";

const cleanChoiceList = (value: unknown, maxItems = 7, maxLength = 32) => {
  const source = Array.isArray(value) ? value : value === undefined || value === null || value === "" ? [] : [value];
  return [...new Set(source.map(item => cleanText(item, maxLength)).filter(Boolean))].slice(0, maxItems);
};

const normalizePostalCode = (value: unknown) => {
  const digits = cleanText(value, 16).replace(/\D/g, "").slice(0, 7);
  return digits.length === 7 ? `${digits.slice(0, 4)}-${digits.slice(4)}` : "";
};

type PostalLookup =
  | { status: "found"; locality: string; municipality: string }
  | { status: "not_found"; locality: ""; municipality: "" }
  | { status: "unavailable"; locality: "Por confirmar"; municipality: "Por confirmar" };

async function lookupPostalCode(postalCode: string): Promise<PostalLookup> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(`${GEO_API}/${encodeURIComponent(postalCode)}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(6500)
      });
      if (response.status === 404) return { status: "not_found", locality: "", municipality: "" };
      if (!response.ok) continue;

      const data = await response.json() as { Localidade?: unknown; Concelho?: unknown };
      const locality = cleanText(data.Localidade || data.Concelho, 120);
      const municipality = cleanText(data.Concelho, 120);
      if (locality && municipality) return { status: "found", locality, municipality };
      return { status: "unavailable", locality: "Por confirmar", municipality: "Por confirmar" };
    } catch {
      // Uma falha transitória não deve fazer perder um pedido válido.
    }
  }
  return { status: "unavailable", locality: "Por confirmar", municipality: "Por confirmar" };
}

async function sendCleaningLead(
  env: Env,
  body: SubscribeBody,
  postalCode: string,
  municipality: string,
  locality: string,
  consentText: { readonly c1: string; readonly c2: string },
  ipKey: string | null
) {
  if (!env.CLEANING_DASHBOARD_API_TOKEN) return { ok: false, status: 503, code: "not_configured" };
  const dashboard = env.CLEANING_DASHBOARD_API_URL || "https://guia-do-proprietario-parceiros.pages.dev/api/leads";
  const directed = body.source === "guia_limpeza_premium";
  const endpoint = directed ? new URL("/api/premium", dashboard).href : dashboard;
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.CLEANING_DASHBOARD_API_TOKEN}`,
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        ...((directed || body.source === "guia_limpeza_regular_lisboa") ? {recovery_key:body.premiumRecoveryKey} : {}),
        ...(directed ? {presented:body.presentedPartners,premium_partner:body.premiumPartner,premium_plan:body.premiumPlan,premium_version:body.premiumVersion,premium_name:body.premiumName,premium_products:body.premiumProducts,premium_preferences:body.premiumPreferences} : {}),
        event_id: cleanText(body.eventId, 128),
        client_ip_key: ipKey,
        request_confirmed: body.requestConfirmed === true,
        service_type: cleanText(body.serviceType, 32),
        ...(body.serviceTypes !== undefined ? {service_types: body.serviceTypes} : {}),
        space_type: cleanText(body.spaceType, 32),
        space_size: cleanText(body.spaceSize, 32),
        postal_code: postalCode,
        municipality,
        locality,
        service_frequency: cleanText(body.serviceFrequency, 32),
        one_time_timing: cleanText(body.oneTimeTiming, 32),
        preferred_date: cleanText(body.preferredDate, 10),
        preferred_weekdays: cleanChoiceList(body.preferredWeekdays ?? body.preferredWeekday),
        preferred_time_periods: cleanChoiceList(body.preferredTimePeriods ?? body.preferredTimePeriod, 3),
        name: cleanText(body.name, 80),
        phone: cleanText(body.phone, 32),
        email: cleanText(body.email, 254).toLowerCase(),
        ...(body.contactPreferences !== undefined ? {contact_preferences: cleanChoiceList(body.contactPreferences, 4)} : {}),
        additional_notes: cleanText(body.additionalNotes, 500),
        consent_partner_sharing: true,
        consent_partner_sharing_text: consentText.c1,
        consent_marketing: body.consent2 === true,
        consent_marketing_text: body.consent2 === true ? consentText.c2 : "",
        segmento: cleanText(body.source, 64) === "guia_limpeza_alojamento_local" ? "alojamento-local" : "geral",
        al_units: cleanText(body.alUnits, 32),
        al_services: cleanChoiceList(body.alServices, 5),
        al_turnaround: cleanText(body.alTurnaround, 32),
        al_access: cleanText(body.alAccess, 32),
        ...cleaningAttribution(body.pageUrl),
        origem: directed ? "landing-limpeza-premium" : body.source === "guia_limpeza_regular_lisboa" ? "landing-limpeza-premium-normal" : cleanText(body.source, 64) === "guia_limpeza_alojamento_local" ? "landing-alojamento-local" : cleaningLandingOrigin(body.pageUrl)
      })
    });
    if (!response.ok) return { ok: false, status: response.status, code: `dashboard_${response.status}`, municipality: "" };
    const data = await response.json().catch(() => ({})) as { municipality?: unknown };
    return {
      ok: true,
      status: response.status,
      code: "",
      municipality: cleanText(data.municipality, 120)
    };
  } catch {
    return { ok: false, status: 502, code: "dashboard_unavailable", municipality: "" };
  }
}

class SenderError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

async function senderRequest(env: Env, path: string, init: RequestInit = {}) {
  return fetch(`${SENDER_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.SENDER_API_TOKEN}`,
      Accept: "application/json",
      "Content-Type": "application/json",
      ...init.headers
    }
  });
}

async function createOrUpdateSubscriber(
  env: Env,
  email: string,
  fields: Record<string, string>,
  groupIds: string[],
  triggerAutomation: boolean,
  phone = "",
  firstname = ""
) {
  const optionalProfileFields = [
    "{$CONSENT_PUBLICIDADE}",
    "{$CODIGO_POSTAL}", "{$LOCALIDADE}", "{$PRAZO_VENDA}", "{$LIMPEZA_SERVICO}",
    "{$LIMPEZA_ESPACO}", "{$LIMPEZA_DIMENSAO}", "{$LIMPEZA_FREQUENCIA}",
    "{$LIMPEZA_QUANDO}", "{$LIMPEZA_DATA}", "{$LIMPEZA_DIA}",
    "{$LIMPEZA_PERIODO}", "{$LIMPEZA_NOTAS}", "{$PEDIDO_RESUMO}",
    "{$AL_UNIDADES}", "{$AL_SERVICOS}", "{$AL_JANELA}", "{$AL_ACESSO}"
  ];
  const hasOptionalProfileFields = optionalProfileFields.some((field) => field in fields);
  const fieldsWithoutOptionalProfile = { ...fields };
  optionalProfileFields.forEach((field) => delete fieldsWithoutOptionalProfile[field]);

  const writeSubscriber = async (path: string, method: "POST" | "PATCH", payload: Record<string, unknown>) => {
    let response = await senderRequest(env, path, { method, body: JSON.stringify(payload) });
    let locationStored = hasOptionalProfileFields;

    // A lead não se perde se os dois campos personalizados ainda não existirem no Sender.
    if (!response.ok && hasOptionalProfileFields && (response.status === 400 || response.status === 422)) {
      response = await senderRequest(env, path, {
        method,
        body: JSON.stringify({ ...payload, fields: fieldsWithoutOptionalProfile })
      });
      locationStored = false;
    }

    return { response, locationStored };
  };

  const identifier = encodeURIComponent(email);
  const existing = await senderRequest(env, `/subscribers/${identifier}`, { method: "GET" });

  if (existing.ok) {
    const updated = await writeSubscriber(`/subscribers/${identifier}`, "PATCH", {
      fields,
      ...(phone ? { phone } : {}),
      ...(firstname ? { firstname } : {}),
      trigger_automation: false
    });
    if (!updated.response.ok) throw new SenderError(`update_${updated.response.status}`);
    return { created: false, locationStored: updated.locationStored };
  }

  if (existing.status !== 404) throw new SenderError(`lookup_${existing.status}`);

  const created = await writeSubscriber("/subscribers", "POST", {
    email,
    groups: groupIds,
    fields,
    ...(phone ? { phone } : {}),
    ...(firstname ? { firstname } : {}),
    trigger_automation: triggerAutomation
  });

  if (created.response.ok) return { created: true, locationStored: created.locationStored };

  // Protege contra duas submissões simultâneas do mesmo endereço.
  if (created.response.status === 409) {
    const updated = await writeSubscriber(`/subscribers/${identifier}`, "PATCH", {
      fields,
      ...(phone ? { phone } : {}),
      ...(firstname ? { firstname } : {}),
      trigger_automation: false
    });
    if (updated.response.ok) return { created: false, locationStored: updated.locationStored };
  }

  throw new SenderError(`create_${created.response.status}`);
}

async function addSubscriberToGroup(env: Env, groupId: string, email: string, triggerAutomation: boolean) {
  const response = await senderRequest(env, `/subscribers/groups/${encodeURIComponent(groupId)}`, {
    method: "POST",
    body: JSON.stringify({ subscribers: [email], trigger_automation: triggerAutomation })
  });
  if (!response.ok) throw new SenderError(`group_${response.status}`);
}

async function removeSubscriberFromGroup(env: Env, groupId: string, email: string) {
  const response = await senderRequest(env, `/subscribers/groups/${encodeURIComponent(groupId)}`, {
    method: "DELETE",
    body: JSON.stringify({ subscribers: [email] })
  });
  if (!response.ok) throw new SenderError(`group_remove_${response.status}`);
}


async function measureAcceptedLanding(request: Request, env: Env, pageUrl: unknown, email: string) {
  if (typeof pageUrl !== "string" || !pageUrl.includes("gp_test=")) return;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await recordAcceptedLandingLead(request, env, pageUrl, email);
      return;
    } catch {
      if (attempt === 1) console.error("landing_test_accepted_lead_write_failed");
    }
  }
}

async function submitEnergyAnalysis(
  { request, env }: RequestContext,
  body: SubscribeBody,
  contact: { email: string; firstname: string; phone: string }
) {
  if (request.headers.get("Origin") !== new URL(request.url).origin) return json({ error: "invalid_origin" }, 403);
  if (!energyIntakeConfigured(env)) return json({ error: "not_configured" }, 503);
  const energyGroup = env.SENDER_GROUP_ENERGY_ANALYSIS!;
  const eventId = cleanText(body.eventId, 128);
  const page = landingLeadUrl(body.pageUrl, request);
  const pagePath = page ? new URL(page).pathname : "";
  if (!/^\/analise-fatura-energia\/[a-d]\/$/.test(pagePath) || !/^[0-9a-f-]{36}$/.test(eventId)) {
    return json({ error: "invalid" }, 400);
  }

  const source = "energia-analise-fatura";
  const version = ENERGY_ANALYSIS_CONSENT_VERSION;
  const { email, firstname, phone } = contact;
  const marketing = body.consent2 === true;
  let evidence;
  try {
    evidence = await recordConsent(env, request, {
      email, eventId, source, version,
      text: CONSENT_TEXT[version],
      choices: { c1: true, c2: marketing },
      pageUrl: new URL(pagePath, request.url).href,
    });
  } catch {
    return json({ error: "consent_archive_unavailable" }, 503);
  }

  const groupIds = [...new Set([energyGroup, ...(marketing
    ? [env.SENDER_GROUP_MARKETING || DEFAULT_GROUPS.marketing] : [])])];
  try {
    const subscriber = await createOrUpdateSubscriber(env, email, {
      "{$LEAD_SOURCE}": source,
      "{$ORIGEM}": page,
      "{$CONSENT_DATA}": evidence.received_at,
      "{$CONSENT_VERSAO}": version,
      "{$EVENT_ID}": eventId,
      ...(marketing ? { "{$CONSENT_MARKETING}": "true" } : {}),
    }, groupIds, false, phone, firstname);
    if (!subscriber.created) {
      for (const groupId of groupIds) await addSubscriberToGroup(env, groupId, email, false);
    }
  } catch {
    return json({ error: "provider_error" }, 502);
  }

  await measureAcceptedLanding(request, env, body.pageUrl, email);
  return json({ ok: true }, 200);
}

export const onRequestPost = async ({ request, env, waitUntil }: RequestContext) => {
  let body: SubscribeBody;
  try {
    body = await request.json() as SubscribeBody;
  } catch {
    return json({ error: "invalid" }, 400);
  }

  if(body.source==='guia_limpeza_premium')return json({error:'opcao_descontinuada',redirect:'/servicos-limpeza/#pedido',message:'Continue no formulário normal de limpeza.'},410);

  const email = cleanText(body.email, 254).toLowerCase();
  const emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
  const consentVersion = cleanText(body.consentVersion, 64);
  const baseText = CONSENT_TEXT[consentVersion as ConsentVersion];
  const consentText = consentVersion === "limpeza-premium-2026-11" ? {...baseText,c1:baseText.c1.replace("{nome}",()=>cleanText(body.premiumName,100))} : baseText;
  const source = body.source === "guia_limpeza_premium" || body.source === "guia_limpeza_regular_lisboa" || body.source === "newsletter" || body.source === "ebook-vender-casa" || body.source === "ebook-vender-casa-partner" || body.source === "valor-liquido-venda-direct" || body.source === "guia_limpeza_preco_disponibilidade" || body.source === "guia_limpeza_alojamento_local" || body.source === "verificacao-anuncio-direct" ? body.source : "";
  const isNewsletter = source === "newsletter";
  const isPartnerFollowup = source === "ebook-vender-casa-partner";
  const isDirectValueLead = source === "valor-liquido-venda-direct";
  const isCleaningAlLead = source === "guia_limpeza_alojamento_local";
  const isCleaningLead = source === "guia_limpeza_premium" || source === "guia_limpeza_regular_lisboa" || source === "guia_limpeza_preco_disponibilidade" || isCleaningAlLead;
  const isQualifiedLead = isPartnerFollowup || isDirectValueLead || isCleaningLead;
  const expectedVersion = isNewsletter
    ? NEWSLETTER_CONSENT_VERSION
    : source === "verificacao-anuncio-direct"
      ? VERIFICACAO_DIRECT_CONSENT_VERSION
    : isDirectValueLead
      ? "valor-liquido-2026-08-a"
      : isCleaningLead
        ? source === "guia_limpeza_premium" ? "limpeza-premium-2026-11" : isCleaningAlLead ? ALOJAMENTO_LOCAL_CONSENT_VERSION : LIMPEZA_CONSENT_VERSION
      : "2026-08-k";
  const phone = cleanText(body.phone, 32);
  const phoneDigits = phone.replace(/\D/g, "");
  const localPhoneDigits = phoneDigits.startsWith("00351")
    ? phoneDigits.slice(5)
    : phoneDigits.startsWith("351")
      ? phoneDigits.slice(3)
      : phoneDigits;
  const phoneOk = /^9\d{8}$/.test(localPhoneDigits) && !/[^\d+\s()-]/.test(phone);
  const postalCode = normalizePostalCode(body.postalCode);
  const firstname = cleanText(body.name, 80).replace(/\s+/g, " ");
  const nameOk = firstname.length >= 2 && /^[\p{L}\p{M}]+(?:[ '\u2019-][\p{L}\p{M}]+)*$/u.test(firstname);
  if (body.source === "energia-analise-fatura") {
    if (!emailOk) return json({ error: "invalid_email" }, 400);
    if (!nameOk) return json({ error: "invalid_name" }, 400);
    if (!phoneOk) return json({ error: "invalid_phone" }, 400);
    if (body.consent1 !== true || consentVersion !== ENERGY_ANALYSIS_CONSENT_VERSION) {
      return json({ error: "invalid_consent" }, 400);
    }
    return submitEnergyAnalysis({ request, env }, body, { email, firstname, phone: "+351" + localPhoneDigits });
  }
  const saleTimelineCode = cleanText(body.saleTimeline, 32) as keyof typeof SALE_TIMELINES;
  const saleTimeline = SALE_TIMELINES[saleTimelineCode] || "";
  const partnerConsent = isDirectValueLead || isCleaningLead ? body.consent1 === true : !isNewsletter && body.consent2 === true;
  const marketingConsent = isDirectValueLead || isCleaningLead ? body.consent2 === true : body.consent1 === true;
  const advertisingConsent = isNewsletter && body.consent2 === true;
  const rawServiceTypes = body.serviceTypes === undefined ? [body.serviceType] : body.serviceTypes;
  const serviceTypeValues: unknown[] = Array.isArray(rawServiceTypes) ? rawServiceTypes.map(value=>typeof value==='string'?value.trim():value) : [];
  const validServiceTypes = Array.isArray(rawServiceTypes) && serviceTypeValues.length>0 && serviceTypeValues.length<=6 && serviceTypeValues.every(value=>typeof value==='string' && Object.hasOwn(CLEANING_LABELS.serviceType,value));
  const serviceTypeCodes = validServiceTypes ? Object.keys(CLEANING_LABELS.serviceType).filter(code=>serviceTypeValues.includes(code)) as Array<keyof typeof CLEANING_LABELS.serviceType> : [];
  const serviceTypeCode = serviceTypeCodes[0];
  const spaceTypeCode = cleanText(body.spaceType, 32) as keyof typeof CLEANING_LABELS.spaceType;
  const spaceSizeCode = cleanText(body.spaceSize, 32) as keyof typeof CLEANING_LABELS.spaceSize;
  const frequencyCode = cleanText(body.serviceFrequency, 32) as keyof typeof CLEANING_LABELS.frequency;
  const timingCode = cleanText(body.oneTimeTiming, 32) as keyof typeof CLEANING_LABELS.timing;
  const weekdayCodes = cleanChoiceList(body.preferredWeekdays ?? body.preferredWeekday) as Array<keyof typeof CLEANING_LABELS.weekday>;
  const periodCodes = cleanChoiceList(body.preferredTimePeriods ?? body.preferredTimePeriod, 3) as Array<keyof typeof CLEANING_LABELS.period>;
  const serviceType = CLEANING_LABELS.serviceType[serviceTypeCode] || "";
  const spaceType = CLEANING_LABELS.spaceType[spaceTypeCode] || "";
  const spaceSize = CLEANING_LABELS.spaceSize[spaceSizeCode] || "";
  const serviceFrequency = CLEANING_LABELS.frequency[frequencyCode] || "";
  const oneTimeTiming = CLEANING_LABELS.timing[timingCode] || "";
  const preferredWeekdays = weekdayCodes.map(code => CLEANING_LABELS.weekday[code]).filter(Boolean);
  const preferredTimePeriods = periodCodes.map(code => CLEANING_LABELS.period[code]).filter(Boolean);
  const preferredDate = cleanText(body.preferredDate, 10);
  const additionalNotes = cleanText(body.additionalNotes, 500);
  if (body.contactPreferences !== undefined && (!Array.isArray(body.contactPreferences) || !body.contactPreferences.length || body.contactPreferences.length > 4 || body.contactPreferences.some(value => !["phone", "sms", "whatsapp", "email"].includes(String(value))))) {
    return json({ error: "invalid_contact_preferences" }, 400);
  }

  const alUnitsCode = cleanText(body.alUnits, 32) as keyof typeof AL_LABELS.units;
  const alServiceCodes = cleanChoiceList(body.alServices, 5) as Array<keyof typeof AL_LABELS.service>;
  const alTurnaroundCode = cleanText(body.alTurnaround, 32) as keyof typeof AL_LABELS.turnaround;
  const alAccessCode = cleanText(body.alAccess, 32) as keyof typeof AL_LABELS.access;
  const alUnits = AL_LABELS.units[alUnitsCode] || "";
  const alServices = alServiceCodes.map(code => AL_LABELS.service[code]).filter(Boolean);
  const alTurnaround = AL_LABELS.turnaround[alTurnaroundCode] || "";
  const alAccess = AL_LABELS.access[alAccessCode] || "";

  if (!emailOk) return json({ error: "invalid_email" }, 400);
  if (isCleaningLead && body.requestConfirmed !== true) return json({ ok: false, error: 'request-not-confirmed' }, 400);
    if (body.consent1 !== true) return json({ error: "invalid_consent" }, 400);
  const priorCleaningVersion = isCleaningAlLead ? "alojamento-local-2026-11-c" : "limpeza-2026-11-d";
  const cachedCleaningConsent = isCleaningLead && source !== "guia_limpeza_premium" && consentVersion === priorCleaningVersion;
  if (!consentText || !source || (consentVersion !== expectedVersion && !cachedCleaningConsent)) {
    return json({ error: "invalid" }, 400);
  }

  if (isQualifiedLead) {
    if (!partnerConsent) return json({ error: "invalid_consent" }, 400);
    if (!nameOk) return json({ error: "invalid_name" }, 400);
    if (!phoneOk) return json({ error: "invalid_phone" }, 400);
    if (!postalCode) return json({ error: "invalid_postal_code" }, 400);
    if (!isCleaningLead && !saleTimeline) return json({ error: "invalid_sale_timeline" }, 400);
  }

  if (isCleaningLead) {
    if (isCleaningAlLead) {
      if (!alUnits) return json({ error: "invalid_al_units" }, 400);
      if (!alServices.length || alServices.length !== alServiceCodes.length) return json({ error: "invalid_al_services" }, 400);
      if (!alTurnaround) return json({ error: "invalid_al_turnaround" }, 400);
      if (!alAccess) return json({ error: "invalid_al_access" }, 400);
    } else {
      if (!validServiceTypes || !serviceType || (body.serviceTypes!==undefined && body.serviceType!==undefined && !serviceTypeCodes.includes(cleanText(body.serviceType,32) as keyof typeof CLEANING_LABELS.serviceType))) return json({ error: "invalid_service_type" }, 400);
      body.serviceType=serviceTypeCode;
      if(body.serviceTypes!==undefined)body.serviceTypes=serviceTypeCodes;
      if (!spaceType) return json({ error: "invalid_space_type" }, 400);
      if (!spaceSize || spaceSizeCode === "unknown") return json({ error: "invalid_space_size" }, 400);
      if (!serviceFrequency || frequencyCode === "undecided") return json({ error: "invalid_service_frequency" }, 400);
    }
    if (!preferredTimePeriods.length || preferredTimePeriods.length !== periodCodes.length || (periodCodes.includes("flexible") && periodCodes.length > 1)) {
      return json({ error: "invalid_preferred_time_period" }, 400);
    }
    if (!isCleaningAlLead && !oneTimeTiming) return json({ error: "invalid_one_time_timing" }, 400);
    if (!isCleaningAlLead && timingCode === "specific_date" && !/^\d{4}-\d{2}-\d{2}$/.test(preferredDate)) {
      return json({ error: "invalid_preferred_date" }, 400);
    }
    if (!isCleaningAlLead && ["weekly", "fortnightly", "monthly"].includes(frequencyCode) && (!preferredWeekdays.length || preferredWeekdays.length !== weekdayCodes.length || (weekdayCodes.includes("flexible") && weekdayCodes.length > 1))) {
      return json({ error: "invalid_preferred_weekday" }, 400);
    }
    if (cleanText(body.eventId, 128).length < 8) return json({ error: "invalid_event_id" }, 400);
  }

  const groups = {
    newsletter: env.SENDER_GROUP_NEWSLETTER || DEFAULT_GROUPS.newsletter,
    marketing: isCleaningLead ? "egK8WG" : env.SENDER_GROUP_MARKETING || DEFAULT_GROUPS.marketing,
    guiaVenderCasa: env.SENDER_GROUP_GUIA_VENDER_CASA || DEFAULT_GROUPS.guiaVenderCasa,
    guiaParceiros: env.SENDER_GROUP_GUIA_PARCEIROS || DEFAULT_GROUPS.guiaParceiros
  };

  const postalLookup = isQualifiedLead ? await lookupPostalCode(postalCode) : null;
  let resolvedPostalLookup: PostalLookup | null = postalLookup;
  if (postalLookup?.status === "not_found") {
    return json({ error: "postal_not_found" }, 400);
  }

  let evidence;
  try {
    evidence = await recordConsent(env, request, {email, eventId:cleanText(body.eventId,128), source,
      version:consentVersion, text:consentText, choices:{c1:body.consent1 === true,c2:body.consent2 === true},
      pageUrl:cleanText(body.pageUrl,2048)});
  } catch { return json({error:"consent_archive_unavailable"},503); }

  if (isCleaningLead) {
    const dashboardResult = await sendCleaningLead(env, body, postalCode, postalLookup?.municipality || "Por confirmar", postalLookup?.status === "found" ? postalLookup.locality : "", consentText, await clientIpKey(env.CONSENT_ARCHIVE_KEY,evidence.ip));
    if (!dashboardResult.ok) {
      return json({ error: "dashboard_error", code: dashboardResult.code }, dashboardResult.status === 409 ? 409 : dashboardResult.status === 503 ? 503 : 502);
    }
    if (dashboardResult.municipality && postalLookup?.status !== "found") {
      resolvedPostalLookup = {
        status: "found",
        locality: dashboardResult.municipality,
        municipality: dashboardResult.municipality
      };
    }

  }

  if (isCleaningLead) {
    await recordCleaningMeasurement(env, request, evidence, body);
    // The lead transaction queued Sender sync durably. Provider failures cannot lose it.
    const delivery = processSenderSync(env).catch(() => ({state:"pending"}));
    if (waitUntil) waitUntil(delivery); else await delivery;
    await measureAcceptedLanding(request, env, body.pageUrl, email);
    return json({ok:true,dashboardStored:true,senderSyncQueued:true,locality:resolvedPostalLookup?.locality},200);
  }

  if (!env.SENDER_API_TOKEN) {
    return json({ error: "not_configured" }, 503);
  }

  const consentDate = evidence.received_at;
  const fields = {
    "{$CONSENT_DATA}": consentDate,
    "{$CONSENT_IP}": evidence.ip || "",
    "{$CONSENT_VERSAO}": consentVersion,
    ...(!isDirectValueLead && !isCleaningLead || marketingConsent ? { "{$CONSENT_MARKETING}": marketingConsent ? "true" : "false" } : {}),
    ...(isNewsletter ? { "{$CONSENT_PUBLICIDADE}": advertisingConsent ? "true" : "false" } : {}),
    ...(!isCleaningLead ? { "{$CONSENT_PARCEIROS}": partnerConsent ? "true" : "false" } : {}),
    "{$ORIGEM}": cleanText(body.pageUrl, 2048),
    "{$LEAD_SOURCE}": source,
    "{$EVENT_ID}": evidence.event_id,
    ...(isQualifiedLead && !isCleaningLead ? {
      "{$CODIGO_POSTAL}": postalCode,
      "{$LOCALIDADE}": resolvedPostalLookup?.locality || "Por confirmar",
      "{$PRAZO_VENDA}": saleTimeline
    } : {}),
    ...(isCleaningAlLead && marketingConsent ? {
      "{$CODIGO_POSTAL}": postalCode,
      "{$LOCALIDADE}": resolvedPostalLookup?.locality || "Por confirmar",
      "{$AL_UNIDADES}": alUnits,
      "{$AL_SERVICOS}": alServices.join(", "),
      "{$AL_JANELA}": alTurnaround,
      "{$AL_ACESSO}": alAccess,
      "{$PEDIDO_RESUMO}": [alUnits, alServices.join(", "), alTurnaround, alAccess].filter(Boolean).join(" · ")
    } : {})
  };

  try {
    const subscriberGroups = [
      ...(isCleaningLead ? ["bWv1LJ"] : []),
      ...(isNewsletter
        ? [groups.newsletter]
        : (!isDirectValueLead && !isCleaningLead) || marketingConsent
          ? [groups.marketing]
          : []),
      ...(advertisingConsent ? [groups.marketing] : []),
      ...(partnerConsent && !isCleaningLead ? [groups.guiaParceiros] : []),
      ...(source === "ebook-vender-casa" ? [groups.guiaVenderCasa] : [])
    ];
    const subscriberResult = await createOrUpdateSubscriber(
      env,
      email,
      fields,
      subscriberGroups,
      source === "ebook-vender-casa",
      isCleaningLead ? "" : phone,
      firstname
    );

    if (subscriberResult.created) {
      await measureAcceptedLanding(request, env, body.pageUrl, email);
      return json({
        ok: true,
        ...(isQualifiedLead ? { locality: resolvedPostalLookup?.locality, locationStored: subscriberResult.locationStored } : {}),
        ...(isCleaningLead ? { dashboardStored: true } : {})
      }, 200);
    }

    if (isCleaningLead) await addSubscriberToGroup(env, "bWv1LJ", email, false);

    if (isNewsletter) {
      await addSubscriberToGroup(env, groups.newsletter, email, false);
    } else if (!isDirectValueLead && !isCleaningLead || marketingConsent) {
      await addSubscriberToGroup(env, groups.marketing, email, false);
    }

    if (advertisingConsent) {
      await addSubscriberToGroup(env, groups.marketing, email, false);
    } else if (isNewsletter) {
      await removeSubscriberFromGroup(env, groups.marketing, email);
    }

    if (partnerConsent && !isCleaningLead) {
      await addSubscriberToGroup(env, groups.guiaParceiros, email, false);
    }

    if (source === "ebook-vender-casa") {
      await addSubscriberToGroup(env, groups.guiaVenderCasa, email, true);
    }

    await measureAcceptedLanding(request, env, body.pageUrl, email);
    return json({
      ok: true,
      ...(isQualifiedLead ? { locality: resolvedPostalLookup?.locality, locationStored: subscriberResult.locationStored } : {}),
      ...(isCleaningLead ? { dashboardStored: true } : {})
    }, 200);
  } catch (error) {
    const code = error instanceof SenderError ? error.code : "unknown";
    return json({ error: "provider_error", code }, 502);
  }
};
