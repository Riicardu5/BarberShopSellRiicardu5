/* ============================================================
   Navalha & Estilo (demonstrativo) — página pública.
   Loja, serviços, barbeiros e agendamento via /api.
   O painel do dono fica em /admin (admin.html + admin.js).
   ============================================================ */
'use strict';

const SLUG = new URLSearchParams(location.search).get('loja') || 'navalha-estilo';
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const state = {
  shop: null, services: [], barbers: [],
  booking: { step: 1, serviceId: null, barberId: 'any', date: null, startsAt: null },
};

const money = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Algo deu errado. Tente de novo.');
  return data;
}

function fmtDateTime(iso) {
  return new Date(iso).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: '2-digit',
    hour: '2-digit', minute: '2-digit',
  });
}
function fmtTime(iso) {
  return new Date(iso).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
}
function todayStr() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
function addDaysStr(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// ---------------- carregamento público ----------------

async function loadShop() {
  const data = await api(`/api/shop?slug=${encodeURIComponent(SLUG)}`);
  state.shop = data.shop;
  state.services = data.services;
  state.barbers = data.barbers;
  renderShop();
  renderServices();
  renderBarbers();
  renderBookingOptions();
}

function renderShop() {
  const shop = state.shop;
  document.title = `${shop.name} — Barbearia`;
  $$('[data-shop-name]').forEach((el) => { el.textContent = shop.name; });
  $('[data-shop-address]').innerHTML = esc(shop.address).replace(/\n/g, '<br>');
  const wa = $('#shop-whatsapp');
  wa.textContent = shop.whatsapp;
  wa.href = `https://wa.me/${shop.whatsapp.replace(/\D/g, '')}`;
  const ig = $('#shop-instagram');
  ig.textContent = shop.instagram;
  ig.href = `https://instagram.com/${shop.instagram.replace('@', '')}`;
  $('#maps-link').href = `https://www.google.com/maps/search/${encodeURIComponent(shop.address)}`;

  const days = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
  $('#hours-list').innerHTML = days.map((label, d) => {
    const h = shop.openingHours[String(d)];
    return `<li><span>${label}</span><strong>${h ? `${h[0]} às ${h[1]}` : 'Fechado'}</strong></li>`;
  }).join('');
  const weekday = shop.openingHours['1'];
  const saturday = shop.openingHours['6'];
  if (weekday) $('[data-hours-weekday]').textContent = `${weekday[0]} às ${weekday[1]}`;
  if (saturday) $('[data-hours-saturday]').textContent = `${saturday[0]} às ${saturday[1]}`;
}

function renderServices() {
  $('#services-grid').innerHTML = state.services.map((s) => `
    <article class="card">
      <h3>${esc(s.name)}</h3>
      <p>${esc(s.description)}</p>
      <div class="card-meta"><span class="price">${money(s.priceCents)}</span>
      <span class="duration">${s.durationMin} min</span></div>
      <button class="btn btn-small" type="button" data-book-service="${s.id}">Agendar</button>
    </article>`).join('') || '<p class="empty-note">Nenhum serviço cadastrado ainda.</p>';
  $$('[data-book-service]').forEach((btn) => btn.addEventListener('click', () => {
    selectService(btn.dataset.bookService);
    goStep(2);
    $('#agendar').scrollIntoView({ behavior: 'smooth' });
  }));
}

function renderBarbers() {
  $('#barbers-grid').innerHTML = state.barbers.map((b) => `
    <article class="card">
      <div class="avatar" aria-hidden="true">${esc(b.name.slice(0, 1).toUpperCase())}</div>
      <h3>${esc(b.name)}</h3>
      <p class="specialty">${esc(b.specialty)}</p>
    </article>`).join('') || '<p class="empty-note">Nenhum barbeiro cadastrado ainda.</p>';
}

// ---------------- agendamento ----------------

function renderBookingOptions() {
  $('#booking-services').innerHTML = state.services.map((s) => `
    <button class="option" type="button" data-service="${s.id}" aria-pressed="${state.booking.serviceId === s.id}">
      <strong>${esc(s.name)}</strong><span>${s.durationMin} min</span>
      <span class="option-price">${money(s.priceCents)}</span>
    </button>`).join('');
  $$('#booking-services [data-service]').forEach((btn) =>
    btn.addEventListener('click', () => selectService(btn.dataset.service)));

  const barberOptions = [{ id: 'any', name: 'Qualquer barbeiro', specialty: 'Primeiro horário livre da equipe' }, ...state.barbers];
  $('#booking-barbers').innerHTML = barberOptions.map((b) => `
    <button class="option" type="button" data-barber="${b.id}" aria-pressed="${state.booking.barberId === b.id}">
      <strong>${esc(b.name)}</strong><span>${esc(b.specialty)}</span>
    </button>`).join('');
  $$('#booking-barbers [data-barber]').forEach((btn) =>
    btn.addEventListener('click', () => {
      state.booking.barberId = btn.dataset.barber;
      state.booking.startsAt = null;
      renderBookingOptions(); renderSummary();
    }));
  renderDates();
}

function selectService(id) {
  state.booking.serviceId = id;
  state.booking.startsAt = null;
  renderBookingOptions(); renderSummary();
  if (state.booking.date) loadTimes();
}

function renderDates() {
  const today = todayStr();
  const strip = $('#booking-dates');
  strip.innerHTML = '';
  for (let i = 0; i < 14; i++) {
    const date = addDaysStr(today, i);
    const [y, m, d] = date.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const closed = !state.shop?.openingHours[String(dow)];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'date-option';
    btn.disabled = closed;
    btn.setAttribute('aria-pressed', String(state.booking.date === date));
    btn.innerHTML = `<small>${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][dow]}</small>
      <strong>${d}</strong><span>${closed ? 'fechado' : ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][m - 1]}</span>`;
    btn.addEventListener('click', () => {
      state.booking.date = date;
      state.booking.startsAt = null;
      renderDates(); loadTimes(); renderSummary();
    });
    strip.appendChild(btn);
  }
}

async function loadTimes() {
  const grid = $('#booking-times');
  const empty = $('#booking-times-empty');
  grid.innerHTML = '<p class="panel-hint">Buscando horários livres…</p>';
  empty.hidden = true;
  try {
    const params = new URLSearchParams({
      slug: SLUG, serviceId: state.booking.serviceId,
      barberId: state.booking.barberId, date: state.booking.date,
    });
    const { slots } = await api(`/api/availability?${params}`);
    grid.innerHTML = slots.map((iso) => `
      <button class="time-option" type="button" data-slot="${iso}"
        aria-pressed="${state.booking.startsAt === iso}">${fmtTime(iso)}</button>`).join('');
    empty.hidden = slots.length > 0;
    $$('#booking-times [data-slot]').forEach((btn) => btn.addEventListener('click', () => {
      state.booking.startsAt = btn.dataset.slot;
      $$('#booking-times [data-slot]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      renderSummary();
    }));
  } catch (err) {
    grid.innerHTML = '';
    showBookingError(err.message);
  }
}

function renderSummary() {
  const b = state.booking;
  const service = state.services.find((s) => s.id === b.serviceId);
  const barber = b.barberId === 'any' ? 'Qualquer barbeiro'
    : state.barbers.find((x) => x.id === b.barberId)?.name;
  const chips = [];
  if (service) chips.push(`${service.name} · ${money(service.priceCents)}`);
  if (barber) chips.push(barber);
  if (b.startsAt) chips.push(fmtDateTime(b.startsAt));
  $('#booking-summary').innerHTML = chips.map((c) => `<span class="summary-chip">${esc(c)}</span>`).join('');
}

function showBookingError(message) {
  const el = $('#booking-error');
  el.textContent = message || '';
  el.hidden = !message;
}

function goStep(step) {
  state.booking.step = step;
  $$('[data-panel]').forEach((panel) => {
    const active = String(step) === panel.dataset.panel;
    panel.hidden = !active;
    panel.classList.toggle('is-active', active);
  });
  $$('[data-step-indicator]').forEach((li) =>
    li.classList.toggle('is-active', Number(li.dataset.stepIndicator) <= step));
  $('#booking-back').hidden = step === 1;
  $('#booking-next').textContent = step === 4 ? 'Confirmar agendamento' : 'Continuar';
  $('#booking-nav').hidden = step === 'done';
  showBookingError('');
  if (step === 3 && state.booking.date) loadTimes();
}

async function bookingNext() {
  const b = state.booking;
  showBookingError('');
  if (b.step === 1 && !b.serviceId) return showBookingError('Escolha um serviço pra continuar.');
  if (b.step === 3 && !b.startsAt) return showBookingError('Escolha o dia e o horário.');
  if (b.step < 4) return goStep(b.step + 1);

  const name = $('#customer-name').value.trim();
  const phone = $('#customer-phone').value.trim();
  $('#error-name').hidden = name.length >= 2;
  $('#error-phone').hidden = phone.replace(/\D/g, '').length >= 10;
  if (name.length < 2 || phone.replace(/\D/g, '').length < 10) return;

  const btn = $('#booking-next');
  btn.disabled = true;
  btn.textContent = 'Reservando…';
  try {
    const { appointment } = await api('/api/appointments', {
      method: 'POST',
      body: {
        slug: SLUG, serviceId: b.serviceId, barberId: b.barberId,
        customerName: name, customerPhone: phone,
        notes: $('#customer-notes').value.trim(), startsAt: b.startsAt,
      },
    });
    $('#confirmation-details').innerHTML = `
      <p><strong>${esc(appointment.serviceName)}</strong> com ${esc(appointment.barberName)}</p>
      <p>${fmtDateTime(appointment.startsAt)} · ${money(appointment.priceCents)}</p>`;
    const msg = encodeURIComponent(
      `Oi! Sou ${name}, acabei de agendar ${appointment.serviceName} com ${appointment.barberName} em ${fmtDateTime(appointment.startsAt)} pelo site.`);
    $('#confirmation-whatsapp').href = `https://wa.me/${state.shop.whatsapp.replace(/\D/g, '')}?text=${msg}`;
    goStep('done');
  } catch (err) {
    showBookingError(err.message);
    if (state.booking.date) loadTimes();
  } finally {
    btn.disabled = false;
    btn.textContent = 'Confirmar agendamento';
  }
}

// ---------------- início ----------------

document.addEventListener('DOMContentLoaded', async () => {
  const toggle = $('#nav-toggle');
  toggle.addEventListener('click', () => {
    const nav = $('#menu-principal');
    const open = nav.classList.toggle('is-open');
    toggle.setAttribute('aria-expanded', String(open));
  });
  $('#booking-next').addEventListener('click', bookingNext);
  $('#booking-back').addEventListener('click', () => goStep(Math.max(1, state.booking.step - 1)));
  $('#booking-again').addEventListener('click', () => {
    state.booking = { step: 1, serviceId: null, barberId: 'any', date: null, startsAt: null };
    renderBookingOptions(); renderSummary(); goStep(1);
  });
  try {
    await loadShop();
    goStep(1);
  } catch (err) {
    showBookingError(`Não consegui carregar a loja: ${err.message}`);
  }
});
