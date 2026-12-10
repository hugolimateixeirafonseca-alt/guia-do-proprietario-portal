import {cleaningPixelState, trackCleaningLead} from '../../lib/cleaning-measurement.mjs';
(() => {
  const form = document.getElementById("quoteForm");
  if (!form) return;

  const steps = [...document.querySelectorAll(".form-step")];
  const dots = [...document.querySelectorAll(".step-dot")];
  const stepLabel = document.getElementById("stepLabel");
  const oneTimeFields = document.getElementById("oneTimeFields");
  const recurringFields = document.getElementById("recurringFields");
  const dateBlock = document.getElementById("dateBlock");
  const summary = document.getElementById("requestSummary");
  const sendingState = document.getElementById("sendingState");
  const successState = document.getElementById("successState");
  const errorState = document.getElementById("technicalErrorState");
  const confirmation = document.getElementById("confirmPreferences");
  const confirmButton = document.getElementById("confirmRequest");
  const resetConfirmation = () => { confirmation.checked = false; confirmButton.disabled = true; };
  let currentStep = 1;

  const labels = {
    service_type: { regular: "Limpeza regular", profunda: "Limpeza profunda", pos_obra: "Pós-obra", mudanca: "Mudança", empresarial: "Empresa", outra: "Outra" },
    service_frequency: { one_time: "Uma vez", weekly: "Semanal", fortnightly: "Quinzenal", monthly: "Mensal", undecided: "Por decidir" },
    preferred_weekday: { monday: "Segunda-feira", tuesday: "Terça-feira", wednesday: "Quarta-feira", thursday: "Quinta-feira", friday: "Sexta-feira", saturday: "Sábado", sunday: "Domingo", flexible: "Flexível" },
    preferred_time_period: { morning: "Manhã", afternoon: "Tarde", flexible: "Indiferente" }
  };

  const getValue = (name) => {
    const checked = form.querySelector(`[name="${name}"]:checked`);
    if (checked) return checked.value;
    const element = form.elements[name];
    return element ? String(element.value || "").trim() : "";
  };

  const getValues = (name) => [...form.querySelectorAll(`[name="${name}"]:checked`)].map(input => input.value);

  const setError = (name, text = "") => {
    const error = document.querySelector(`[data-error-for="${name}"]`);
    const field = form.elements[name];
    if (error) error.textContent = text;
    if (field instanceof RadioNodeList) {
      [...form.querySelectorAll(`[name="${name}"]`)].forEach((item) => item.setAttribute("aria-invalid", text ? "true" : "false"));
    } else if (field) {
      field.setAttribute("aria-invalid", text ? "true" : "false");
    }
  };

  const clearErrors = (step) => {
    step.querySelectorAll(".field-error").forEach((error) => { error.textContent = ""; });
    step.querySelectorAll("[aria-invalid='true']").forEach((field) => field.setAttribute("aria-invalid", "false"));
  };

  const showStep = (number, scroll = true) => {
    currentStep = Math.max(1, Math.min(6, number));
    steps.forEach((step) => step.classList.toggle("is-active", Number(step.dataset.step) === currentStep));
    dots.forEach((dot, index) => {
      dot.classList.toggle("is-active", index + 1 === currentStep);
      dot.classList.toggle("is-done", index + 1 < currentStep);
    });
    stepLabel.textContent = `Passo ${currentStep} de 6`;
    if (currentStep >= 5) updateSummary();
    if (currentStep !== 6) resetConfirmation();
    if (currentStep === 6) document.getElementById("confirmationTitle")?.focus({preventScroll:true});
    if (scroll) document.getElementById("pedido")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const validateStep = (number) => {
    const step = steps.find((item) => Number(item.dataset.step) === number);
    clearErrors(step);
    let valid = true;
    const fail = (name, message) => { setError(name, message); valid = false; };

    if (number === 1 && !getValues("service_type").length) fail("service_type", "Escolha pelo menos uma modalidade para continuar.");
    if (number === 2) {
      if (!getValue("space_type")) fail("space_type", "Escolha o tipo de espaço.");
      if (!getValue("space_size")) fail("space_size", "Indique a dimensão aproximada.");
      if (!/^\d{4}-\d{3}$/.test(getValue("postal_code"))) fail("postal_code", "Use um código postal válido no formato 1234-567.");
    }
    if (number === 3 && !getValue("service_frequency")) fail("service_frequency", "Escolha a frequência pretendida.");
    if (number === 4) {
      const frequency = getValue("service_frequency");
      {
        if (!getValue("one_time_timing")) fail("one_time_timing", "Escolha quando precisa da limpeza.");
        if (getValue("one_time_timing") === "specific_date" && !getValue("preferred_date")) fail("preferred_date", "Escolha uma data.");
      }
      if (["weekly", "fortnightly", "monthly"].includes(frequency) && !getValues("preferred_weekdays").length) fail("preferred_weekdays", "Escolha pelo menos um dia preferido.");
      if (!getValues("preferred_time_periods").length) fail("preferred_time_periods", "Escolha pelo menos um período.");
    }
    if (number === 5) {
      if (!getValues("contact_preferences").length) fail("contact_preferences", "Escolha pelo menos uma forma de contacto.");
      const name = getValue("name").replace(/\s+/g, " ");
      const phone = getValue("phone");
      const localPhone = phone.replace(/\D/g, "").replace(/^(00351|351)/, "");
      const email = getValue("email").toLowerCase();
      if (name.length < 2 || !/^[\p{L}\p{M}]+(?:[ '\u2019-][\p{L}\p{M}]+)*$/u.test(name)) fail("name", "Use apenas letras, espaços, apóstrofos ou hífenes no nome.");
      if (!/^9\d{8}$/.test(localPhone) || /[^\d+\s()-]/.test(phone)) fail("phone", "Introduza um telemóvel português com 9 algarismos, começado por 9.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("email", "Introduza um endereço de email válido.");
      if (!form.querySelector('[name="consent_partner_sharing"]:checked')) fail("consent_partner_sharing", "Aceite o consentimento de partilha para enviar o pedido");
    }
    return valid;
  };

  const updateConditional = () => {
    const frequency = getValue("service_frequency");
    oneTimeFields.classList.remove("is-hidden");
    recurringFields.classList.toggle("is-hidden", !["weekly", "fortnightly", "monthly"].includes(frequency));
  };

  const updateDate = () => dateBlock.classList.toggle("is-hidden", getValue("one_time_timing") !== "specific_date");

  const updateSummary = () => {
    const service = getValues("service_type").map(value=>labels.service_type[value]).filter(Boolean).join(" + ");
    const frequency = labels.service_frequency[getValue("service_frequency")] || "";
    const day = ["weekly", "fortnightly", "monthly"].includes(getValue("service_frequency")) ? getValues("preferred_weekdays").map(value => labels.preferred_weekday[value]).filter(Boolean).join(", ") : "";
    const period = getValues("preferred_time_periods").map(value => labels.preferred_time_period[value]).filter(Boolean).join(", ");
    const timing = (getValue("one_time_timing") === "specific_date" ? getValue("preferred_date").split("-").reverse().join("/") : ({asap:"O mais breve possível",this_week:"Esta semana",next_week:"Próxima semana",flexible:"A combinar com o profissional de limpeza"})[getValue("one_time_timing")] || "");
    const text = [service, frequency, timing, day, period, getValue("postal_code")].filter(Boolean).join(" · ");
    confirmation.nextElementSibling.textContent="Confirmo que o número de telemóvel/WhatsApp está correto, que preciso deste serviço e que aceito ser contactado(a) por profissionais da minha zona.";confirmButton.textContent="Confirmar e receber propostas";summary.textContent = "Resumo: " + text;
    const phoneDigits = getValue("phone").replace(/\D/g, "").replace(/^(00351|351)/, "");
    const phoneReview = document.getElementById("confirmationPhoneNumber");
    if (phoneReview) phoneReview.textContent = /^9\d{8}$/.test(phoneDigits) ? "+351 " + phoneDigits.replace(/(\d{3})(?=\d)/g, "$1 ") : getValue("phone");
    document.getElementById("confirmationSummary").textContent = text;
  };

  const eventId = () => globalThis.crypto?.randomUUID?.() || `limpeza-${Date.now()}-${Math.random().toString(16).slice(2)}`;

  const errorMap = {
    invalid_contact_preferences: ["contact_preferences", "Escolha uma ou mais formas de contacto válidas."],
    invalid_name: ["name", "Use apenas letras, espaços, apóstrofos ou hífenes no nome."],
    invalid_phone: ["phone", "Introduza um telemóvel português com 9 algarismos, começado por 9."],
    invalid_email: ["email", "Introduza um endereço de email válido."],
    invalid_postal_code: ["postal_code", "Use um código postal válido no formato 1234-567."],
    postal_not_found: ["postal_code", "Não encontrámos este código postal. Confirme os 7 algarismos."],
    location_unavailable: ["postal_code", "Não foi possível confirmar o concelho agora. Tente novamente dentro de instantes."],
    invalid_service_type: ["service_type", "Escolha o tipo de limpeza."],
    invalid_space_type: ["space_type", "Escolha o tipo de espaço."],
    invalid_space_size: ["space_size", "Indique a dimensão aproximada."],
    invalid_service_frequency: ["service_frequency", "Escolha a frequência pretendida."],
    invalid_one_time_timing: ["one_time_timing", "Escolha quando precisa da limpeza."],
    invalid_preferred_date: ["preferred_date", "Escolha uma data válida."],
    invalid_preferred_weekday: ["preferred_weekdays", "Escolha pelo menos um dia preferido."],
    invalid_preferred_time_period: ["preferred_time_periods", "Escolha pelo menos um período."],
    invalid_consent: ["consent_partner_sharing", "Aceite o consentimento de partilha para enviar o pedido"]
  };

  document.querySelectorAll(".next-step").forEach((button) => button.addEventListener("click", () => {
    if (validateStep(currentStep)) showStep(currentStep + 1);
  }));
  document.querySelectorAll(".prev-step").forEach((button) => button.addEventListener("click", () => showStep(currentStep - 1)));

  form.addEventListener("input", (event) => { setError(event.target.name, ""); if(event.target !== confirmation) resetConfirmation(); });
  confirmation.addEventListener("change", () => { confirmButton.disabled = !confirmation.checked; });
  document.getElementById("editPreferences").addEventListener("click", () => showStep(1));
  document.getElementById("editPhoneNumber")?.addEventListener("click", () => { showStep(5); form.elements.phone?.focus(); });
  form.addEventListener("change", (event) => {
    if (event.target !== confirmation) resetConfirmation();
    if (event.target.name === "service_frequency") updateConditional();
    if (event.target.name === "one_time_timing") updateDate();
    if (["preferred_weekdays", "preferred_time_periods"].includes(event.target.name)) {
      const inputs = [...form.querySelectorAll(`[name="${event.target.name}"]`)];
      const flexible = inputs.find(input => input.value === "flexible");
      if (event.target.value === "flexible" && event.target.checked) {
        inputs.forEach(input => { if (input !== event.target) input.checked = false; });
      } else if (event.target.checked && flexible) {
        flexible.checked = false;
      }
    }
    setError(event.target.name, "");
  });

  form.elements.postal_code?.addEventListener("input", (event) => {
    const digits = event.target.value.replace(/\D/g, "").slice(0, 7);
    event.target.value = digits.length > 4 ? `${digits.slice(0, 4)}-${digits.slice(4)}` : digits;
  });

  let submissionInFlight = false;
  let pendingSubmission = null;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submissionInFlight) return;
    for (let step = 1; step <= 5; step++) {
      if (!validateStep(step)) { showStep(step); return; }
    }
    if (currentStep !== 6) { resetConfirmation(); showStep(6); return; }
    if (!confirmation.checked) { confirmation.focus(); return; }

    let submissionId = eventId();
    const payload = {
      source: new URLSearchParams(window.location.search).get("origem_pedido") === "premium" ? "guia_limpeza_regular_lisboa" : "guia_limpeza_preco_disponibilidade",
      measurementPixelState: cleaningPixelState(window),
      consentVersion: form.dataset.consentVersion,
      consent1: form.elements.consent_partner_sharing.checked,
      requestConfirmed: confirmation.checked,
      consent2: form.elements.consent_marketing.checked,
      pageUrl: window.location.href,
      eventId: submissionId,
      serviceType: getValues("service_type")[0],
      serviceTypes: getValues("service_type"),
      spaceType: getValue("space_type"),
      spaceSize: getValue("space_size"),
      postalCode: getValue("postal_code"),
      serviceFrequency: getValue("service_frequency"),
      oneTimeTiming: getValue("one_time_timing"),
      preferredDate: getValue("preferred_date"),
      preferredWeekdays: getValues("preferred_weekdays"),
      preferredTimePeriods: getValues("preferred_time_periods"),
      name: getValue("name"),
      phone: getValue("phone"),
      email: getValue("email"),
      contactPreferences: getValues("contact_preferences"),
      additionalNotes: getValue("additional_notes")
    };

    form.classList.add("is-hidden");
    sendingState.classList.remove("is-hidden");
    errorState.classList.add("is-hidden");

    const identity = JSON.stringify({...payload, eventId:undefined, measurementPixelState:undefined});
    if (pendingSubmission?.identity === identity) submissionId = pendingSubmission.id;
    pendingSubmission = {identity, id:submissionId};
    payload.eventId = submissionId;
    submissionInFlight = true;
    try {
      const response = await fetch("/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const fieldError = errorMap[result.error];
        if (fieldError) {
          sendingState.classList.add("is-hidden");
          form.classList.remove("is-hidden");
          setError(fieldError[0], fieldError[1]);
          showStep(fieldError[0] === "postal_code" ? 2 : fieldError[0].startsWith("service_") ? 1 : fieldError[0].startsWith("preferred_") || fieldError[0].startsWith("one_time") ? 4 : 5);
          return;
        }
        throw new Error(result.error || "provider_error");
      }

      sendingState.classList.add("is-hidden");
      successState.classList.remove("is-hidden");successState.querySelector("h3").textContent="Pedido enviado com sucesso";successState.querySelector("p").textContent="Recebemos os seus dados e vamos encaminhar o pedido de acordo com a sua zona e preferência de disponibilidade.";
      trackCleaningLead(window, submissionId);
    } catch {
      sendingState.classList.add("is-hidden");
      errorState.classList.remove("is-hidden");
    } finally { submissionInFlight = false; }
  });

  document.getElementById("resetForm")?.addEventListener("click", () => {
    pendingSubmission = null;
    form.reset();
    successState.classList.add("is-hidden");
    form.classList.remove("is-hidden");
    oneTimeFields.classList.remove("is-hidden");
    recurringFields.classList.add("is-hidden");
    dateBlock.classList.add("is-hidden");
    showStep(1);
  });

  document.getElementById("retryForm")?.addEventListener("click", () => {
    errorState.classList.add("is-hidden");
    form.classList.remove("is-hidden");
    showStep(5);
  });

  const panel = document.getElementById("pedido");
  const reveal = (service = "", postal = "") => {
    panel.hidden = false;
    if (service) {
      form.querySelectorAll('[name="service_type"]').forEach(input => { input.checked = input.value === service; });
      form.querySelector('[name="service_type"]')?.dispatchEvent(new Event('change', {bubbles:true}));
    }
    if (postal) form.elements.postal_code.value = postal;
    // Keep an existing request intact when a general CTA is used to return to it.
    showStep(service ? 2 : currentStep);
    if (service) form.querySelector('[data-step="2"] input')?.focus({preventScroll:true});
  };
  document.querySelectorAll('a[href="#pedido"]').forEach(link => link.addEventListener('click', event => {
    event.preventDefault();
    reveal(link.dataset.cleaningService || "");
    if (!link.dataset.cleaningService) document.getElementById("form-title")?.focus({preventScroll:true});
  }));
  const starter = document.querySelector('[data-cleaning-starter]');
  if (starter) {
    const postal = starter.elements.starter_postal;
    postal.addEventListener('input', () => {
      const digits = postal.value.replace(/\D/g, '').slice(0, 7);
      postal.value = digits.length > 4 ? digits.slice(0, 4) + '-' + digits.slice(4) : digits;
      postal.setCustomValidity('');
      document.getElementById('starter-error').textContent = '';
    });
    starter.addEventListener('submit', event => {
      event.preventDefault();
      const service = new FormData(starter).get('starter_service');
      if (!service || !/^\d{4}-\d{3}$/.test(postal.value)) {
        document.getElementById('starter-error').textContent = 'Escolha o tipo de limpeza e indique um código postal no formato 1234-567.';
        return;
      }
      reveal(String(service), postal.value);
    });
  }
  document.getElementById('form-title')?.setAttribute('tabindex','-1');
  showStep(1, false);
})();
