/* ============================================================
   Navalha & Estilo — site de barbearia (exemplo editável)

   >>> EDITE AQUI <<<
   Todos os dados da barbearia ficam no objeto CONFIG abaixo:
   nome, endereço, WhatsApp, Instagram, horários, serviços e
   barbeiros. Troque pelos dados reais e pronto — o resto do
   site se monta sozinho a partir daqui.

   Os agendamentos são salvos no navegador (localStorage),
   sem backend. Veja o README.md para detalhes.
   ============================================================ */

const CONFIG = {
  shopName: "Navalha & Estilo",
  address: "Rua das Tesouras, 123 — Centro\nSão Paulo/SP",
  whatsapp: "5511900000000", // DDI + DDD + número, só dígitos
  whatsappDisplay: "(11) 90000-0000",
  instagram: "@navalha.estilo",
  instagramUrl: "https://instagram.com/",

  // Quantos dias à frente aparecem no agendamento
  bookingDaysAhead: 14,
  // Intervalo entre os horários oferecidos (minutos)
  slotIntervalMinutes: 30,
  // Antecedência mínima para agendar no mesmo dia (minutos)
  leadTimeMinutes: 30,

  // Horário de funcionamento por dia da semana
  // 0 = domingo, 1 = segunda, ... 6 = sábado. null = fechado.
  openingHours: {
    0: null,
    1: { open: "09:00", close: "19:00" },
    2: { open: "09:00", close: "19:00" },
    3: { open: "09:00", close: "19:00" },
    4: { open: "09:00", close: "19:00" },
    5: { open: "09:00", close: "19:00" },
    6: { open: "09:00", close: "17:00" },
  },

  services: [
    {
      id: "corte",
      name: "Corte",
      description: "Degradê, social ou na tesoura, com acabamento na navalha e lavagem.",
      price: 45,
      durationMinutes: 40,
    },
    {
      id: "barba",
      name: "Barba",
      description: "Toalha quente, navalha e óleo finalizador. Barba desenhada do seu jeito.",
      price: 35,
      durationMinutes: 30,
    },
    {
      id: "corte-barba",
      name: "Corte + Barba",
      description: "O combo completo: corte, barba com toalha quente e finalização premium.",
      price: 70,
      durationMinutes: 70,
    },
    {
      id: "pezinho",
      name: "Pezinho / Acabamento",
      description: "Só o contorno pra manter o corte em dia entre uma visita e outra.",
      price: 20,
      durationMinutes: 15,
    },
    {
      id: "pigmentacao",
      name: "Pigmentação",
      description: "Cobertura de falhas na barba ou no cabelo, com acabamento natural.",
      price: 40,
      durationMinutes: 30,
    },
    {
      id: "infantil",
      name: "Corte Infantil",
      description: "Corte para crianças até 12 anos, com paciência e cadeira especial.",
      price: 35,
      durationMinutes: 30,
    },
  ],

  barbers: [
    {
      id: "rafael",
      name: "Rafael",
      specialty: "Degradê e freestyle",
      bio: "10 anos de navalha. Especialista em degradê navalhado e desenhos.",
    },
    {
      id: "diego",
      name: "Diego",
      specialty: "Barba e clássicos",
      bio: "O cara da barba perfeita e dos cortes sociais atemporais.",
    },
    {
      id: "lucas",
      name: "Lucas",
      specialty: "Tesoura e textura",
      bio: "Cortes na tesoura, franjas e textura para cabelos ondulados e cacheados.",
    },
  ],
};

/* ============================================================
   Lógica pura (sem DOM) — também testável no Node
   ============================================================ */

const STORAGE_KEY = "navalha-estilo:appointments:v1";
const ANY_BARBER_ID = "any";

function timeToMinutes(time) {
  const [hours, minutes] = String(time).split(":").map(Number);
  return hours * 60 + minutes;
}

function minutesToTime(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return String(hours).padStart(2, "0") + ":" + String(minutes).padStart(2, "0");
}

/** Dois intervalos [início, fim) se sobrepõem? Encostar não é conflito. */
function intervalsOverlap(startA, endA, startB, endB) {
  return startA < endB && startB < endA;
}

/**
 * Um barbeiro está livre num dia/horário?
 * Agendamentos cancelados não bloqueiam; os demais bloqueiam.
 */
function isBarberFree(appointments, barberId, dateISO, startTime, durationMinutes) {
  const start = timeToMinutes(startTime);
  const end = start + durationMinutes;
  return !appointments.some((appointment) => {
    if (appointment.barberId !== barberId) return false;
    if (appointment.date !== dateISO) return false;
    if (appointment.status === "cancelado") return false;
    const otherStart = timeToMinutes(appointment.time);
    const otherEnd = otherStart + appointment.durationMinutes;
    return intervalsOverlap(start, end, otherStart, otherEnd);
  });
}

/**
 * Horário livre para a escolha do cliente?
 * Com "qualquer barbeiro", basta um barbeiro livre.
 */
function isSlotAvailable(appointments, barberId, dateISO, startTime, durationMinutes, barbers) {
  if (barberId === ANY_BARBER_ID) {
    return barbers.some((barber) =>
      isBarberFree(appointments, barber.id, dateISO, startTime, durationMinutes)
    );
  }
  return isBarberFree(appointments, barberId, dateISO, startTime, durationMinutes);
}

/** Primeiro barbeiro livre no horário (usado quando o cliente escolhe "qualquer"). */
function firstFreeBarber(appointments, dateISO, startTime, durationMinutes, barbers) {
  return (
    barbers.find((barber) =>
      isBarberFree(appointments, barber.id, dateISO, startTime, durationMinutes)
    ) || null
  );
}

/** Horários de início possíveis num dia, respeitando abertura/fechamento e duração. */
function generateDaySlots(date, durationMinutes, config) {
  const hours = config.openingHours[date.getDay()];
  if (!hours) return []; // fechado (ex.: domingo)
  const open = timeToMinutes(hours.open);
  const close = timeToMinutes(hours.close);
  const slots = [];
  for (let start = open; start + durationMinutes <= close; start += config.slotIntervalMinutes) {
    slots.push(minutesToTime(start));
  }
  return slots;
}

function toISODate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return year + "-" + month + "-" + day;
}

function parseISODate(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day);
}

/** Próximos dias agendáveis (pula dias fechados, como domingo). */
function upcomingBookableDays(fromDate, config) {
  const days = [];
  const cursor = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
  let guard = 0;
  while (days.length < config.bookingDaysAhead && guard < config.bookingDaysAhead + 14) {
    if (config.openingHours[cursor.getDay()]) {
      days.push(new Date(cursor));
    }
    cursor.setDate(cursor.getDate() + 1);
    guard += 1;
  }
  return days;
}

function formatPrice(value) {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatDateLong(iso) {
  return parseISODate(iso).toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

function onlyDigits(value) {
  return String(value || "").replace(/\D/g, "");
}

/** Telefone brasileiro válido: DDD + 8 ou 9 dígitos (com ou sem DDI 55). */
function normalizePhone(value) {
  let digits = onlyDigits(value);
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) {
    digits = digits.slice(2);
  }
  if (digits.length !== 10 && digits.length !== 11) return null;
  return digits;
}

function whatsappLink(phoneDigits, message) {
  const withCountry = phoneDigits.startsWith("55") ? phoneDigits : "55" + phoneDigits;
  return "https://wa.me/" + withCountry + "?text=" + encodeURIComponent(message);
}

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/* ============================================================
   Estado e persistência (localStorage)
   ============================================================ */

function loadAppointments() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

function saveAppointments(appointments) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(appointments));
}

const state = {
  step: 1,
  serviceId: null,
  barberId: null,
  dateISO: null,
  time: null,
  appointments: [],
};

/* ============================================================
   Interface
   ============================================================ */

function $(selector) {
  return document.querySelector(selector);
}

function serviceById(id) {
  return CONFIG.services.find((service) => service.id === id) || null;
}

function barberById(id) {
  return CONFIG.barbers.find((barber) => barber.id === id) || null;
}

function initials(name) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

function renderShopInfo() {
  document.querySelectorAll("[data-shop-name]").forEach((el) => {
    el.textContent = CONFIG.shopName;
  });
  document.title = CONFIG.shopName + " — Barbearia";

  const addressEl = document.querySelector("[data-shop-address]");
  if (addressEl) {
    addressEl.innerHTML = escapeHtml(CONFIG.address).replace(/\n/g, "<br />");
  }
  const mapsLink = $("#maps-link");
  if (mapsLink) {
    mapsLink.href =
      "https://www.google.com/maps/search/?api=1&query=" +
      encodeURIComponent(CONFIG.shopName + " " + CONFIG.address.replace(/\n/g, ", "));
  }

  const weekday = CONFIG.openingHours[1];
  const saturday = CONFIG.openingHours[6];
  const weekdayEl = document.querySelector("[data-hours-weekday]");
  const saturdayEl = document.querySelector("[data-hours-saturday]");
  if (weekdayEl && weekday) weekdayEl.textContent = weekday.open.replace(":", "h") + " às " + weekday.close.replace(":", "h");
  if (saturdayEl && saturday) saturdayEl.textContent = saturday.open.replace(":", "h") + " às " + saturday.close.replace(":", "h");

  const shopWhatsapp = $("#shop-whatsapp");
  if (shopWhatsapp) {
    shopWhatsapp.textContent = CONFIG.whatsappDisplay;
    shopWhatsapp.href = whatsappLink(CONFIG.whatsapp, "Olá! Quero agendar um horário.");
  }
  const instagram = $("#shop-instagram");
  if (instagram) {
    instagram.textContent = CONFIG.instagram;
    instagram.href = CONFIG.instagramUrl;
  }

  const dayNames = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
  const order = [1, 2, 3, 4, 5, 6, 0];
  const today = new Date().getDay();
  $("#hours-list").innerHTML = order
    .map((day) => {
      const hours = CONFIG.openingHours[day];
      const label = hours ? hours.open + " às " + hours.close : "Fechado";
      const todayClass = day === today ? ' class="is-today"' : "";
      const todaySuffix = day === today ? " (hoje)" : "";
      return "<li" + todayClass + "><span>" + dayNames[day] + todaySuffix + "</span><strong>" + label + "</strong></li>";
    })
    .join("");
}

function renderServices() {
  $("#services-grid").innerHTML = CONFIG.services
    .map(
      (service) =>
        '<article class="card">' +
        "<h3>" + escapeHtml(service.name) + "</h3>" +
        "<p>" + escapeHtml(service.description) + "</p>" +
        '<div class="card-meta"><span class="price">' + formatPrice(service.price) + "</span>" +
        '<span class="duration">' + service.durationMinutes + " min</span></div>" +
        '<button class="btn btn-small" type="button" data-book-service="' + service.id + '">Agendar este</button>' +
        "</article>"
    )
    .join("");
}

function renderBarbers() {
  $("#barbers-grid").innerHTML = CONFIG.barbers
    .map(
      (barber) =>
        '<article class="card">' +
        '<div class="avatar" aria-hidden="true">' + escapeHtml(initials(barber.name)) + "</div>" +
        "<h3>" + escapeHtml(barber.name) + "</h3>" +
        '<p class="specialty">' + escapeHtml(barber.specialty) + "</p>" +
        "<p>" + escapeHtml(barber.bio) + "</p>" +
        '<button class="btn btn-small btn-ghost" type="button" data-book-barber="' + barber.id + '">Agendar com ' + escapeHtml(barber.name) + "</button>" +
        "</article>"
    )
    .join("");
}

/* ---------- Agendamento em etapas ---------- */

function renderBookingServices() {
  $("#booking-services").innerHTML = CONFIG.services
    .map(
      (service) =>
        '<button class="option" type="button" data-service-option="' + service.id + '"' +
        ' aria-pressed="' + (state.serviceId === service.id) + '">' +
        "<strong>" + escapeHtml(service.name) + "</strong>" +
        "<span>" + escapeHtml(service.description) + "</span>" +
        '<span class="option-price">' + formatPrice(service.price) + " · " + service.durationMinutes + " min</span>" +
        "</button>"
    )
    .join("");
}

function renderBookingBarbers() {
  const anyOption =
    '<button class="option" type="button" data-barber-option="' + ANY_BARBER_ID + '"' +
    ' aria-pressed="' + (state.barberId === ANY_BARBER_ID) + '">' +
    "<strong>Qualquer barbeiro</strong>" +
    "<span>Primeiro horário livre da equipe — geralmente o mais rápido.</span>" +
    "</button>";
  const barberOptions = CONFIG.barbers
    .map(
      (barber) =>
        '<button class="option" type="button" data-barber-option="' + barber.id + '"' +
        ' aria-pressed="' + (state.barberId === barber.id) + '">' +
        "<strong>" + escapeHtml(barber.name) + "</strong>" +
        "<span>" + escapeHtml(barber.specialty) + "</span>" +
        "</button>"
    )
    .join("");
  $("#booking-barbers").innerHTML = anyOption + barberOptions;
}

function renderBookingDates() {
  const days = upcomingBookableDays(new Date(), CONFIG);
  if (!state.dateISO || !days.some((day) => toISODate(day) === state.dateISO)) {
    state.dateISO = toISODate(days[0]);
  }
  const weekdayShort = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const monthShort = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  $("#booking-dates").innerHTML = days
    .map((day) => {
      const iso = toISODate(day);
      const isToday = iso === toISODate(new Date());
      return (
        '<button class="date-option" type="button" data-date-option="' + iso + '"' +
        ' aria-pressed="' + (state.dateISO === iso) + '"' +
        ' aria-label="' + escapeHtml(formatDateLong(iso)) + (isToday ? " (hoje)" : "") + '">' +
        "<small>" + (isToday ? "hoje" : weekdayShort[day.getDay()]) + "</small>" +
        "<strong>" + day.getDate() + "</strong>" +
        "<span>" + monthShort[day.getMonth()] + "</span>" +
        "</button>"
      );
    })
    .join("");
}

function availableTimesForSelectedDay() {
  const service = serviceById(state.serviceId);
  if (!service || !state.dateISO) return [];
  const date = parseISODate(state.dateISO);
  const now = new Date();
  const isToday = state.dateISO === toISODate(now);
  const minStart = isToday
    ? now.getHours() * 60 + now.getMinutes() + CONFIG.leadTimeMinutes
    : -Infinity;
  return generateDaySlots(date, service.durationMinutes, CONFIG).filter((time) => {
    if (timeToMinutes(time) < minStart) return false;
    return isSlotAvailable(
      state.appointments,
      state.barberId || ANY_BARBER_ID,
      state.dateISO,
      time,
      service.durationMinutes,
      CONFIG.barbers
    );
  });
}

function renderBookingTimes() {
  const times = availableTimesForSelectedDay();
  if (state.time && !times.includes(state.time)) state.time = null;
  $("#booking-times").innerHTML = times
    .map(
      (time) =>
        '<button class="time-option" type="button" data-time-option="' + time + '"' +
        ' aria-pressed="' + (state.time === time) + '">' + time + "</button>"
    )
    .join("");
  $("#booking-times-empty").hidden = times.length > 0;
}

function renderSummary() {
  const chips = [];
  const service = serviceById(state.serviceId);
  if (service) chips.push(service.name + " · " + formatPrice(service.price));
  if (state.barberId === ANY_BARBER_ID) chips.push("Qualquer barbeiro");
  else if (state.barberId) chips.push("Com " + barberById(state.barberId).name);
  if (state.dateISO && state.step >= 3) {
    chips.push(formatDateLong(state.dateISO) + (state.time ? " às " + state.time : ""));
  }
  const summary = $("#booking-summary");
  summary.innerHTML = chips
    .map((chip) => '<span class="summary-chip">' + escapeHtml(chip) + "</span>")
    .join("");
  summary.classList.toggle("has-items", chips.length > 0);
}

function showBookingError(message) {
  const errorEl = $("#booking-error");
  errorEl.textContent = message || "";
  errorEl.hidden = !message;
}

function goToStep(step) {
  state.step = step;
  showBookingError("");
  document.querySelectorAll("[data-panel]").forEach((panel) => {
    const isCurrent = panel.dataset.panel === String(step);
    panel.hidden = !isCurrent;
    panel.classList.toggle("is-active", isCurrent);
  });
  document.querySelectorAll("[data-step-indicator]").forEach((indicator) => {
    const indicatorStep = Number(indicator.dataset.stepIndicator);
    indicator.classList.toggle("is-active", indicatorStep === step);
    indicator.classList.toggle("is-done", indicatorStep < step);
  });
  $("#booking-nav").hidden = step === "done";
  $("#booking-back").hidden = step === 1;
  $("#booking-next").textContent = step === 4 ? "Confirmar agendamento" : "Continuar";
  if (step === 3) {
    renderBookingDates();
    renderBookingTimes();
  }
  renderSummary();
}

function validateStep(step) {
  if (step === 1 && !state.serviceId) return "Escolha um serviço para continuar.";
  if (step === 2 && !state.barberId) return "Escolha um barbeiro (ou “qualquer barbeiro”).";
  if (step === 3 && !state.time) return "Escolha um horário livre para continuar.";
  return "";
}

function submitBooking() {
  const nameInput = $("#customer-name");
  const phoneInput = $("#customer-phone");
  const notesInput = $("#customer-notes");
  const name = nameInput.value.trim();
  const phone = normalizePhone(phoneInput.value);

  $("#error-name").hidden = Boolean(name);
  $("#error-phone").hidden = Boolean(phone);
  if (!name) { nameInput.focus(); return; }
  if (!phone) { phoneInput.focus(); return; }

  const service = serviceById(state.serviceId);

  // Confere o conflito de novo na hora de salvar (outra aba pode ter reservado).
  if (
    !isSlotAvailable(state.appointments, state.barberId, state.dateISO, state.time, service.durationMinutes, CONFIG.barbers)
  ) {
    showBookingError("Esse horário acabou de ser ocupado. Escolha outro, por favor.");
    state.time = null;
    goToStep(3);
    return;
  }

  const assignedBarber =
    state.barberId === ANY_BARBER_ID
      ? firstFreeBarber(state.appointments, state.dateISO, state.time, service.durationMinutes, CONFIG.barbers)
      : barberById(state.barberId);

  const appointment = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    serviceId: service.id,
    serviceName: service.name,
    price: service.price,
    durationMinutes: service.durationMinutes,
    barberId: assignedBarber.id,
    barberName: assignedBarber.name,
    date: state.dateISO,
    time: state.time,
    customerName: name,
    customerPhone: phone,
    notes: notesInput.value.trim(),
    status: "pendente",
    createdAt: new Date().toISOString(),
  };

  state.appointments.push(appointment);
  saveAppointments(state.appointments);
  renderAgenda();
  showConfirmation(appointment);
}

function showConfirmation(appointment) {
  goToStep("done");
  $("#confirmation-details").innerHTML =
    '<div class="confirmation-details">' +
    "<p><span>Serviço</span><strong>" + escapeHtml(appointment.serviceName) + "</strong></p>" +
    "<p><span>Barbeiro</span><strong>" + escapeHtml(appointment.barberName) + "</strong></p>" +
    "<p><span>Quando</span><strong>" + escapeHtml(formatDateLong(appointment.date)) + " às " + appointment.time + "</strong></p>" +
    "<p><span>Cliente</span><strong>" + escapeHtml(appointment.customerName) + "</strong></p>" +
    "<p><span>Valor</span><strong>" + formatPrice(appointment.price) + "</strong></p>" +
    "</div>";

  const message =
    "Olá, " + CONFIG.shopName + "! Sou " + appointment.customerName +
    " e acabei de agendar " + appointment.serviceName +
    " com " + appointment.barberName +
    " para " + formatDateLong(appointment.date) + " às " + appointment.time + ".";
  $("#confirmation-whatsapp").href = whatsappLink(CONFIG.whatsapp, message);
}

function resetBooking() {
  state.serviceId = null;
  state.barberId = null;
  state.dateISO = null;
  state.time = null;
  $("#booking-form").reset();
  $("#error-name").hidden = true;
  $("#error-phone").hidden = true;
  renderBookingServices();
  renderBookingBarbers();
  goToStep(1);
}

/* ---------- Agenda local ---------- */

const STATUS_LABELS = {
  pendente: "Pendente",
  confirmado: "Confirmado",
  concluido: "Concluído",
  cancelado: "Cancelado",
};

function sortedAppointments() {
  return [...state.appointments].sort((a, b) =>
    (a.date + a.time).localeCompare(b.date + b.time)
  );
}

function renderAgenda() {
  const filter = $("#agenda-filter").value;
  const todayISO = toISODate(new Date());
  const all = sortedAppointments();

  const active = all.filter((a) => a.status === "pendente" || a.status === "confirmado");
  const stats = [
    { label: "hoje", value: active.filter((a) => a.date === todayISO).length },
    { label: "próximos", value: active.filter((a) => a.date >= todayISO).length },
    { label: "pendentes", value: all.filter((a) => a.status === "pendente").length },
  ];
  $("#agenda-stats").innerHTML = stats
    .map((stat) => '<span class="stat-chip"><strong>' + stat.value + "</strong> " + stat.label + "</span>")
    .join("");

  let visible = all;
  if (filter === "upcoming") {
    visible = all.filter((a) => a.date >= todayISO && a.status !== "cancelado" && a.status !== "concluido");
  } else if (filter === "today") {
    visible = all.filter((a) => a.date === todayISO);
  }

  $("#agenda-empty").hidden = visible.length > 0;
  $("#agenda-list").innerHTML = visible
    .map((appointment) => {
      const message =
        "Olá, " + appointment.customerName + "! Aqui é da " + CONFIG.shopName +
        ". Passando para confirmar seu horário de " + appointment.serviceName +
        " com " + appointment.barberName +
        " em " + formatDateLong(appointment.date) + " às " + appointment.time + ". Te esperamos!";
      const actions = [];
      if (appointment.status === "pendente") {
        actions.push('<button class="btn" type="button" data-agenda-action="confirmado" data-id="' + appointment.id + '">Confirmar</button>');
      }
      if (appointment.status === "pendente" || appointment.status === "confirmado") {
        actions.push('<button class="btn btn-ghost" type="button" data-agenda-action="concluido" data-id="' + appointment.id + '">Concluir</button>');
        actions.push('<button class="btn btn-ghost btn-danger-ghost" type="button" data-agenda-action="cancelado" data-id="' + appointment.id + '">Cancelar</button>');
      }
      actions.push(
        '<a class="btn btn-ghost" target="_blank" rel="noopener" href="' +
          whatsappLink(appointment.customerPhone, message) + '">WhatsApp do cliente</a>'
      );

      return (
        '<article class="appointment is-' + appointment.status + '">' +
        "<div>" +
        "<h3>" + escapeHtml(appointment.customerName) + " — " + escapeHtml(appointment.serviceName) + "</h3>" +
        '<p class="appointment-meta">' +
          escapeHtml(formatDateLong(appointment.date)) + " às " + appointment.time +
          " · com " + escapeHtml(appointment.barberName) +
          " · " + formatPrice(appointment.price) +
          " · tel. " + escapeHtml(appointment.customerPhone) +
        "</p>" +
        (appointment.notes
          ? '<p class="appointment-notes">“' + escapeHtml(appointment.notes) + "”</p>"
          : "") +
        "</div>" +
        '<span class="status-badge ' + appointment.status + '">' + STATUS_LABELS[appointment.status] + "</span>" +
        '<div class="appointment-actions">' + actions.join("") + "</div>" +
        "</article>"
      );
    })
    .join("");
}

/* ---------- Eventos ---------- */

function scrollToBooking() {
  document.getElementById("agendar").scrollIntoView({ behavior: "smooth", block: "start" });
}

function init() {
  state.appointments = loadAppointments();

  renderShopInfo();
  renderServices();
  renderBarbers();
  renderBookingServices();
  renderBookingBarbers();
  goToStep(1);
  renderAgenda();

  // Menu mobile
  const navToggle = $("#nav-toggle");
  const mainNav = $("#menu-principal");
  navToggle.addEventListener("click", () => {
    const isOpen = mainNav.classList.toggle("is-open");
    navToggle.setAttribute("aria-expanded", String(isOpen));
  });
  mainNav.addEventListener("click", (event) => {
    if (event.target.closest("a")) {
      mainNav.classList.remove("is-open");
      navToggle.setAttribute("aria-expanded", "false");
    }
  });

  // Atalhos dos cards de serviço/barbeiro
  document.addEventListener("click", (event) => {
    const serviceButton = event.target.closest("[data-book-service]");
    if (serviceButton) {
      state.serviceId = serviceButton.dataset.bookService;
      renderBookingServices();
      goToStep(state.barberId ? 3 : 2);
      scrollToBooking();
      return;
    }
    const barberButton = event.target.closest("[data-book-barber]");
    if (barberButton) {
      state.barberId = barberButton.dataset.bookBarber;
      renderBookingBarbers();
      goToStep(state.serviceId ? 3 : 1);
      scrollToBooking();
    }
  });

  // Seleção nas etapas
  $("#booking-services").addEventListener("click", (event) => {
    const option = event.target.closest("[data-service-option]");
    if (!option) return;
    state.serviceId = option.dataset.serviceOption;
    state.time = null; // duração mudou, horário pode não servir mais
    renderBookingServices();
    showBookingError("");
    renderSummary();
  });

  $("#booking-barbers").addEventListener("click", (event) => {
    const option = event.target.closest("[data-barber-option]");
    if (!option) return;
    state.barberId = option.dataset.barberOption;
    state.time = null;
    renderBookingBarbers();
    showBookingError("");
    renderSummary();
  });

  $("#booking-dates").addEventListener("click", (event) => {
    const option = event.target.closest("[data-date-option]");
    if (!option) return;
    state.dateISO = option.dataset.dateOption;
    state.time = null;
    renderBookingDates();
    renderBookingTimes();
    showBookingError("");
    renderSummary();
  });

  $("#booking-times").addEventListener("click", (event) => {
    const option = event.target.closest("[data-time-option]");
    if (!option) return;
    state.time = option.dataset.timeOption;
    renderBookingTimes();
    showBookingError("");
    renderSummary();
  });

  // Navegação entre etapas
  $("#booking-next").addEventListener("click", () => {
    if (state.step === 4) {
      submitBooking();
      return;
    }
    const error = validateStep(state.step);
    if (error) {
      showBookingError(error);
      return;
    }
    goToStep(state.step + 1);
  });

  $("#booking-back").addEventListener("click", () => {
    if (state.step > 1) goToStep(state.step - 1);
  });

  $("#booking-form").addEventListener("submit", (event) => {
    event.preventDefault();
    submitBooking();
  });

  $("#booking-again").addEventListener("click", resetBooking);

  // Agenda
  $("#agenda-filter").addEventListener("change", renderAgenda);
  $("#agenda-list").addEventListener("click", (event) => {
    const button = event.target.closest("[data-agenda-action]");
    if (!button) return;
    const appointment = state.appointments.find((a) => a.id === button.dataset.id);
    if (!appointment) return;
    appointment.status = button.dataset.agendaAction;
    saveAppointments(state.appointments);
    renderAgenda();
    if (state.step === 3) renderBookingTimes();
  });

  // Outra aba mexeu nos agendamentos? Atualiza aqui também.
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY) {
      state.appointments = loadAppointments();
      renderAgenda();
      if (state.step === 3) renderBookingTimes();
    }
  });
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
}

// Exporta a lógica pura para testes no Node (não afeta o navegador).
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    CONFIG,
    ANY_BARBER_ID,
    timeToMinutes,
    minutesToTime,
    intervalsOverlap,
    isBarberFree,
    isSlotAvailable,
    firstFreeBarber,
    generateDaySlots,
    upcomingBookableDays,
    toISODate,
    normalizePhone,
  };
}
