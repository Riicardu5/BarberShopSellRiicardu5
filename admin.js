/* ============================================================
   Painel do dono (/admin) — login, agenda, faturamento e
   gerenciamento da loja via /api. A página pública é o app.js.
   ============================================================ */
'use strict';

const SLUG = new URLSearchParams(location.search).get('loja') || 'navalha-estilo';
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const state = {
  shop: null, services: [], barbers: [],
  owner: null, revenuePeriod: 'month',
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


// ---------------- dados da loja (pro painel) ----------------

async function loadShop() {
  const data = await api(`/api/shop?slug=${encodeURIComponent(SLUG)}`);
  state.shop = data.shop;
  state.services = data.services;
  state.barbers = data.barbers;
  document.title = `Painel do dono — ${state.shop.name}`;
  $$('[data-shop-name]').forEach((el) => { el.textContent = state.shop.name; });
}

// ---------------- área do dono ----------------

async function refreshOwner() {
  try {
    const { owner } = await api('/api/auth/me');
    state.owner = owner;
  } catch {
    state.owner = null;
    const { needsSetup } = await api(`/api/auth/setup-status?slug=${encodeURIComponent(SLUG)}`).catch(() => ({ needsSetup: false }));
    $('#owner-setup-form').hidden = !needsSetup;
    $('#owner-login-form').hidden = needsSetup;
  }
  $('#owner-auth').hidden = Boolean(state.owner);
  $('#owner-panel').hidden = !state.owner;
  if (state.owner) {
    $('#owner-who').textContent = `Logado como ${state.owner.name || state.owner.email}`;
    loadAgenda();
    fillShopForm();
    renderOwnerCatalog();
  }
}

const STATUS_LABEL = { pending: 'pendente', confirmed: 'confirmado', completed: 'concluído', cancelled: 'cancelado' };

async function loadAgenda() {
  const filter = $('#agenda-filter').value;
  const { appointments } = await api(`/api/owner/appointments?filter=${filter}`);
  const active = appointments.filter((a) => a.status !== 'cancelled');
  $('#agenda-stats').innerHTML = `
    <span class="stat-chip"><strong>${active.length}</strong> agendamento(s)</span>
    <span class="stat-chip"><strong>${appointments.filter((a) => a.status === 'completed').length}</strong> concluído(s)</span>`;
  $('#agenda-empty').hidden = appointments.length > 0;
  $('#agenda-list').innerHTML = appointments.map((a) => `
    <article class="appointment is-${STATUS_LABEL[a.status]}">
      <div>
        <h3>${esc(a.customerName)} — ${esc(a.serviceName)}</h3>
        <p class="appointment-meta">${fmtDateTime(a.startsAt)} · ${esc(a.barberName)} · ${money(a.priceCents)}</p>
        ${a.notes ? `<p class="appointment-notes">“${esc(a.notes)}”</p>` : ''}
      </div>
      <span class="status-badge ${STATUS_LABEL[a.status]}">${STATUS_LABEL[a.status]}</span>
      <div class="appointment-actions">
        ${a.status === 'pending' ? `<button class="btn btn-small" data-appt="${a.id}" data-status="confirmed">Confirmar</button>` : ''}
        ${a.status !== 'completed' && a.status !== 'cancelled' ? `<button class="btn btn-small" data-appt="${a.id}" data-status="completed">Concluir</button>` : ''}
        ${a.status !== 'cancelled' ? `<button class="btn btn-ghost btn-danger-ghost" data-appt="${a.id}" data-status="cancelled">Cancelar</button>` : ''}
        <a class="btn btn-ghost" target="_blank" rel="noopener"
           href="https://wa.me/${a.customerPhone}?text=${encodeURIComponent(`Oi ${a.customerName}! Aqui é da ${state.shop.name}, sobre seu horário de ${fmtDateTime(a.startsAt)}.`)}">WhatsApp do cliente</a>
      </div>
    </article>`).join('');
  $$('#agenda-list [data-appt]').forEach((btn) => btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      await api(`/api/owner/appointments/${btn.dataset.appt}`, { method: 'PATCH', body: { status: btn.dataset.status } });
      loadAgenda();
    } catch (err) { alert(err.message); btn.disabled = false; }
  }));
}

async function loadRevenue() {
  const date = $('#revenue-date').value || todayStr();
  const data = await api(`/api/owner/revenue?period=${state.revenuePeriod}&date=${date}`);
  $('#revenue-stats').innerHTML = `
    <span class="stat-chip">Total <strong>${money(data.total_cents)}</strong></span>
    <span class="stat-chip"><strong>${data.count}</strong> atendimento(s)</span>
    <span class="stat-chip">Ticket médio <strong>${money(data.average_ticket_cents)}</strong></span>
    <span class="stat-chip">${data.range.start} a ${addDaysStr(data.range.end, -1)}</span>`;
  const list = (rows) => rows.length
    ? rows.map((r) => `<li><span>${esc(r.name)} (${r.count})</span><strong>${money(r.total_cents)}</strong></li>`).join('')
    : '<li><span>Nada concluído no período.</span></li>';
  $('#revenue-by-barber').innerHTML = list(data.by_barber);
  $('#revenue-by-service').innerHTML = list(data.by_service);
}

function fillShopForm() {
  const shop = state.shop;
  $('#shop-name').value = shop.name;
  $('#shop-address').value = shop.address;
  $('#shop-whatsapp-input').value = shop.whatsapp;
  $('#shop-instagram-input').value = shop.instagram;
  const days = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
  $('#shop-hours-editor').innerHTML = days.map((label, d) => {
    const h = shop.openingHours[String(d)];
    return `<div class="form-grid">
      <div class="field"><label for="hours-open-${d}">${label} — abre</label>
        <input id="hours-open-${d}" type="time" value="${h ? h[0] : ''}" /></div>
      <div class="field"><label for="hours-close-${d}">${label} — fecha (vazio = fechado)</label>
        <input id="hours-close-${d}" type="time" value="${h ? h[1] : ''}" /></div>
    </div>`;
  }).join('');
}

function renderOwnerCatalog() {
  $('#owner-services').innerHTML = state.services.map((s) => `
    <div class="appointment">
      <div><h3>${esc(s.name)}</h3>
      <p class="appointment-meta">${money(s.priceCents)} · ${s.durationMin} min</p></div>
      <div class="appointment-actions">
        <button class="btn btn-ghost btn-small" data-edit-service="${s.id}">Editar preço</button>
        <button class="btn btn-ghost btn-danger-ghost" data-del-service="${s.id}">Desativar</button>
      </div>
    </div>`).join('');
  $('#owner-barbers').innerHTML = state.barbers.map((b) => `
    <div class="appointment">
      <div><h3>${esc(b.name)}</h3><p class="appointment-meta">${esc(b.specialty)}</p></div>
      <div class="appointment-actions">
        <button class="btn btn-ghost btn-danger-ghost" data-del-barber="${b.id}">Desativar</button>
      </div>
    </div>`).join('');

  $$('[data-edit-service]').forEach((btn) => btn.addEventListener('click', async () => {
    const s = state.services.find((x) => x.id === btn.dataset.editService);
    const value = prompt(`Novo preço de ${s.name} (R$):`, (s.priceCents / 100).toFixed(2).replace('.', ','));
    if (value === null) return;
    const priceCents = Math.round(Number(value.replace(',', '.')) * 100);
    if (!Number.isFinite(priceCents) || priceCents < 0) return alert('Preço inválido.');
    await api(`/api/owner/services/${s.id}`, {
      method: 'PUT',
      body: { name: s.name, description: s.description, priceCents, durationMin: s.durationMin, active: true },
    });
    await loadShop(); renderOwnerCatalog();
  }));
  $$('[data-del-service]').forEach((btn) => btn.addEventListener('click', async () => {
    if (!confirm('Desativar este serviço? Ele some do site, o histórico fica.')) return;
    await api(`/api/owner/services/${btn.dataset.delService}`, { method: 'DELETE' });
    await loadShop(); renderOwnerCatalog();
  }));
  $$('[data-del-barber]').forEach((btn) => btn.addEventListener('click', async () => {
    if (!confirm('Desativar este barbeiro? Ele some do site, o histórico fica.')) return;
    await api(`/api/owner/barbers/${btn.dataset.delBarber}`, { method: 'DELETE' });
    await loadShop(); renderOwnerCatalog();
  }));
}

function bindOwner() {
  $('#owner-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#login-error');
    err.hidden = true;
    try {
      await api('/api/auth/login', {
        method: 'POST',
        body: { email: $('#login-email').value, password: $('#login-password').value },
      });
      refreshOwner();
    } catch (ex) { err.textContent = ex.message; err.hidden = false; }
  });

  $('#owner-setup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#setup-error');
    err.hidden = true;
    try {
      await api('/api/auth/setup', {
        method: 'POST',
        body: {
          slug: SLUG, name: $('#setup-name').value, email: $('#setup-email').value,
          password: $('#setup-password').value, setupToken: $('#setup-token').value,
        },
      });
      refreshOwner();
    } catch (ex) { err.textContent = ex.message; err.hidden = false; }
  });

  $('#owner-logout').addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST', body: {} }).catch(() => {});
    refreshOwner();
  });

  $$('[data-owner-tab]').forEach((btn) => btn.addEventListener('click', () => {
    $$('[data-owner-tab]').forEach((b) => b.classList.toggle('btn-ghost', b !== btn));
    $$('[data-owner-pane]').forEach((pane) => { pane.hidden = pane.dataset.ownerPane !== btn.dataset.ownerTab; });
    if (btn.dataset.ownerTab === 'faturamento') loadRevenue();
    if (btn.dataset.ownerTab === 'agenda') loadAgenda();
  }));

  $$('[data-revenue-period]').forEach((btn) => btn.addEventListener('click', () => {
    state.revenuePeriod = btn.dataset.revenuePeriod;
    $$('[data-revenue-period]').forEach((b) => b.classList.toggle('btn-ghost', b !== btn));
    loadRevenue();
  }));
  $('#revenue-date').value = todayStr();
  $('#revenue-date').addEventListener('change', loadRevenue);
  $('#agenda-filter').addEventListener('change', loadAgenda);

  $('#shop-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#shop-error');
    err.hidden = true;
    const openingHours = {};
    for (let d = 0; d <= 6; d++) {
      const open = $(`#hours-open-${d}`).value;
      const close = $(`#hours-close-${d}`).value;
      openingHours[String(d)] = open && close ? [open, close] : null;
    }
    try {
      await api('/api/owner/shop', {
        method: 'PUT',
        body: {
          name: $('#shop-name').value, address: $('#shop-address').value,
          whatsapp: $('#shop-whatsapp-input').value,
          instagram: $('#shop-instagram-input').value, openingHours,
        },
      });
      await loadShop();
      alert('Dados da loja salvos.');
    } catch (ex) { err.textContent = ex.message; err.hidden = false; }
  });

  $('#service-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await api('/api/owner/services', {
      method: 'POST',
      body: {
        name: $('#service-name').value, description: $('#service-description').value,
        priceCents: Math.round(Number($('#service-price').value) * 100),
        durationMin: Number($('#service-duration').value),
      },
    });
    e.target.reset();
    await loadShop(); renderOwnerCatalog();
  });

  $('#barber-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await api('/api/owner/barbers', {
      method: 'POST',
      body: { name: $('#barber-name').value, specialty: $('#barber-specialty').value },
    });
    e.target.reset();
    await loadShop(); renderOwnerCatalog();
  });
}

// ---------------- início ----------------

document.addEventListener('DOMContentLoaded', async () => {
  bindOwner();
  try {
    await loadShop();
    refreshOwner();
  } catch (err) {
    const el = $('#login-error');
    el.textContent = `Não consegui carregar a loja: ${err.message}`;
    el.hidden = false;
  }
});
