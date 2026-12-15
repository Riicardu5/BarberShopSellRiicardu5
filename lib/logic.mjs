// Lógica pura (sem banco, sem rede) — compartilhada pela API e pelos testes.

export const TIME_ZONE = 'America/Sao_Paulo';

/** true se [aStart,aEnd) sobrepõe [bStart,bEnd). Encostar no fim NÃO é conflito. */
export function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Gera horários livres de um dia.
 * opening: ["09:00","19:00"] ou null (fechado)
 * busy: [{start: Date, end: Date}] já ocupados (do barbeiro, ou de todos se "qualquer")
 * Retorna array de Date (inícios livres).
 */
export function freeSlots({ dateStr, opening, durationMin, busy = [], now = new Date(), stepMin = 30, minLeadMin = 30 }) {
  if (!opening) return [];
  const [openH, openM] = opening[0].split(':').map(Number);
  const [closeH, closeM] = opening[1].split(':').map(Number);
  const open = zonedTimeToUtc(dateStr, openH, openM);
  const close = zonedTimeToUtc(dateStr, closeH, closeM);
  const earliest = new Date(now.getTime() + minLeadMin * 60000);
  const slots = [];
  for (let t = open.getTime(); t + durationMin * 60000 <= close.getTime(); t += stepMin * 60000) {
    const start = new Date(t);
    const end = new Date(t + durationMin * 60000);
    if (start < earliest) continue;
    if (busy.some((b) => overlaps(start, end, b.start, b.end))) continue;
    slots.push(start);
  }
  return slots;
}

/** "2026-12-14" + 9:30 em America/Sao_Paulo -> Date UTC correto. */
export function zonedTimeToUtc(dateStr, hour, minute, timeZone = TIME_ZONE) {
  const [y, m, d] = dateStr.split('-').map(Number);
  // Chute inicial como se fosse UTC, depois corrige pelo offset real do fuso.
  let guess = Date.UTC(y, m - 1, d, hour, minute);
  for (let i = 0; i < 2; i++) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(guess));
    const p = Object.fromEntries(parts.map((x) => [x.type, Number(x.value)]));
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    guess += Date.UTC(y, m - 1, d, hour, minute) - asUtc;
  }
  return new Date(guess);
}

/** Data (YYYY-MM-DD) de um instante no fuso da loja. */
export function dateStrInZone(date = new Date(), timeZone = TIME_ZONE) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/** Dia da semana (0=domingo) de uma data YYYY-MM-DD. */
export function weekdayOf(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/**
 * Intervalo [start, end) em datas locais pra faturamento.
 * period: 'day' | 'week' (segunda a domingo) | 'month'
 */
export function periodRange(period, anchorDateStr) {
  if (period === 'day') return { start: anchorDateStr, end: addDays(anchorDateStr, 1) };
  if (period === 'week') {
    const dow = weekdayOf(anchorDateStr); // 0 dom .. 6 sáb
    const monday = addDays(anchorDateStr, -((dow + 6) % 7));
    return { start: monday, end: addDays(monday, 7) };
  }
  if (period === 'month') {
    const start = anchorDateStr.slice(0, 8) + '01';
    const [y, m] = anchorDateStr.split('-').map(Number);
    const end = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
    return { start, end };
  }
  throw new Error(`period inválido: ${period}`);
}

/**
 * Resume faturamento de agendamentos concluídos.
 * rows: [{price_cents, barber_name, service_name}]
 */
export function summarizeRevenue(rows) {
  const byBarber = new Map();
  const byService = new Map();
  let total = 0;
  for (const r of rows) {
    total += r.price_cents;
    for (const [map, key] of [[byBarber, r.barber_name], [byService, r.service_name]]) {
      const cur = map.get(key) || { name: key, count: 0, total_cents: 0 };
      cur.count += 1;
      cur.total_cents += r.price_cents;
      map.set(key, cur);
    }
  }
  const sort = (map) => [...map.values()].sort((a, b) => b.total_cents - a.total_cents);
  return {
    total_cents: total,
    count: rows.length,
    average_ticket_cents: rows.length ? Math.round(total / rows.length) : 0,
    by_barber: sort(byBarber),
    by_service: sort(byService),
  };
}

/** Normaliza telefone BR pra dígitos com DDI 55. Retorna null se inválido. */
export function normalizePhone(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('55') && digits.length >= 12) digits = digits.slice(2);
  if (digits.length < 10 || digits.length > 11) return null;
  const ddd = Number(digits.slice(0, 2));
  if (ddd < 11 || ddd > 99) return null;
  if (digits.length === 11 && digits[2] !== '9') return null;
  return '55' + digits;
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim());
}
