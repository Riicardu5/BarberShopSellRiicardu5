// API do site da barbearia — Netlify Function + Neon Postgres.
// A connection string vive SÓ na env DATABASE_URL (nunca no front/código).
import { neon } from '@neondatabase/serverless';
import { createHash } from 'node:crypto';
import {
  freeSlots, periodRange, summarizeRevenue, normalizePhone, isValidEmail,
  dateStrInZone, weekdayOf, zonedTimeToUtc, addDays, TIME_ZONE,
} from '../../lib/logic.mjs';
import { hashPassword, verifyPassword, newSessionToken, hashToken, safeEqual } from '../../lib/auth.mjs';

const DEFAULT_SLUG = process.env.SHOP_SLUG || 'navalha-estilo';
const SESSION_DAYS = 30;

let _sql = null;
function db() {
  if (!process.env.DATABASE_URL) throw Object.assign(new Error('DATABASE_URL não configurada'), { status: 500, code: 'config' });
  if (!_sql) _sql = neon(process.env.DATABASE_URL);
  return _sql;
}

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extraHeaders },
  });
}
function fail(status, message) {
  return json({ error: message }, status);
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function sessionCookie(token, maxAgeSec) {
  return `session=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;
}
function clientIp(req) {
  return req.headers.get('x-nf-client-connection-ip')
    || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim()
    || 'unknown';
}
const ipHash = (req) => createHash('sha256').update(clientIp(req)).digest('hex');

async function getShop(sql, slug) {
  const [shop] = await sql`SELECT * FROM shops WHERE slug = ${slug || DEFAULT_SLUG}`;
  return shop || null;
}

async function requireOwner(req, sql) {
  const token = parseCookies(req).session;
  if (!token) return null;
  const [row] = await sql`
    SELECT o.id AS owner_id, o.shop_id, o.name, o.email, s.slug AS shop_slug
    FROM sessions se
    JOIN owners o ON o.id = se.owner_id
    JOIN shops s ON s.id = o.shop_id
    WHERE se.token_hash = ${hashToken(token)} AND se.expires_at > now()`;
  return row || null;
}

async function createSession(sql, ownerId) {
  const token = newSessionToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000);
  await sql`INSERT INTO sessions (owner_id, token_hash, expires_at) VALUES (${ownerId}, ${hashToken(token)}, ${expires.toISOString()})`;
  await sql`DELETE FROM sessions WHERE owner_id = ${ownerId} AND expires_at <= now()`;
  return token;
}

const publicShop = (shop, services, barbers) => ({
  shop: {
    slug: shop.slug, name: shop.name, address: shop.address,
    whatsapp: shop.whatsapp, instagram: shop.instagram,
    openingHours: shop.opening_hours, paymentEnabled: shop.payment_enabled,
  },
  services: services.map((s) => ({
    id: s.id, name: s.name, description: s.description,
    priceCents: s.price_cents, durationMin: s.duration_min,
  })),
  barbers: barbers.map((b) => ({ id: b.id, name: b.name, specialty: b.specialty })),
});

async function shopBundle(sql, slug) {
  const shop = await getShop(sql, slug);
  if (!shop) return null;
  const services = await sql`SELECT * FROM services WHERE shop_id = ${shop.id} AND active ORDER BY sort_order, name`;
  const barbers = await sql`SELECT * FROM barbers WHERE shop_id = ${shop.id} AND active ORDER BY sort_order, name`;
  return { shop, services, barbers };
}

// ---------------- rotas públicas ----------------

async function handleAvailability(sql, url) {
  const slug = url.searchParams.get('slug');
  const serviceId = url.searchParams.get('serviceId');
  const barberId = url.searchParams.get('barberId') || 'any';
  const date = url.searchParams.get('date');
  if (!serviceId || !/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return fail(400, 'Parâmetros inválidos.');
  const bundle = await shopBundle(sql, slug);
  if (!bundle) return fail(404, 'Loja não encontrada.');
  const service = bundle.services.find((s) => s.id === serviceId);
  if (!service) return fail(404, 'Serviço não encontrado.');
  const candidates = barberId === 'any' ? bundle.barbers : bundle.barbers.filter((b) => b.id === barberId);
  if (!candidates.length) return fail(404, 'Barbeiro não encontrado.');

  const dayStart = zonedTimeToUtc(date, 0, 0);
  const dayEnd = zonedTimeToUtc(addDays(date, 1), 0, 0);
  const busyRows = await sql`
    SELECT barber_id, starts_at, ends_at FROM appointments
    WHERE shop_id = ${bundle.shop.id} AND status <> 'cancelled'
      AND starts_at < ${dayEnd.toISOString()} AND ends_at > ${dayStart.toISOString()}`;
  const opening = bundle.shop.opening_hours[String(weekdayOf(date))] || null;

  const slotSet = new Set();
  for (const barber of candidates) {
    const busy = busyRows.filter((r) => r.barber_id === barber.id)
      .map((r) => ({ start: new Date(r.starts_at), end: new Date(r.ends_at) }));
    for (const slot of freeSlots({ dateStr: date, opening, durationMin: service.duration_min, busy })) {
      slotSet.add(slot.toISOString());
    }
  }
  return json({ date, slots: [...slotSet].sort() });
}

async function handleCreateAppointment(req, sql, body) {
  const bundle = await shopBundle(sql, body.slug);
  if (!bundle) return fail(404, 'Loja não encontrada.');
  const service = bundle.services.find((s) => s.id === body.serviceId);
  if (!service) return fail(404, 'Serviço não encontrado.');
  const name = String(body.customerName || '').trim();
  const phone = normalizePhone(body.customerPhone);
  const notes = String(body.notes || '').slice(0, 500);
  const start = new Date(body.startsAt || '');
  if (name.length < 2) return fail(400, 'Informe seu nome.');
  if (!phone) return fail(400, 'Informe um WhatsApp válido com DDD.');
  if (Number.isNaN(start.getTime())) return fail(400, 'Horário inválido.');
  const end = new Date(start.getTime() + service.duration_min * 60000);
  const now = new Date();
  if (start < new Date(now.getTime() + 15 * 60000)) return fail(400, 'Escolha um horário um pouco mais pra frente.');
  if (start > new Date(now.getTime() + 30 * 86400000)) return fail(400, 'Agendamentos só até 30 dias pra frente.');

  // Horário precisa cair dentro do expediente da loja naquele dia.
  const dateStr = dateStrInZone(start);
  const opening = bundle.shop.opening_hours[String(weekdayOf(dateStr))] || null;
  if (!opening) return fail(400, 'A barbearia está fechada nesse dia.');
  const [oh, om] = opening[0].split(':').map(Number);
  const [ch, cm] = opening[1].split(':').map(Number);
  if (start < zonedTimeToUtc(dateStr, oh, om) || end > zonedTimeToUtc(dateStr, ch, cm)) {
    return fail(400, 'Horário fora do expediente.');
  }

  // Anti-abuso simples: teto de reservas recentes por telefone e por IP.
  const hash = ipHash(req);
  const [{ phone_count, ip_count }] = await sql`
    SELECT
      count(*) FILTER (WHERE customer_phone = ${phone})::int AS phone_count,
      count(*) FILTER (WHERE ip_hash = ${hash})::int AS ip_count
    FROM appointments
    WHERE shop_id = ${bundle.shop.id} AND created_at > now() - interval '1 hour'`;
  if (phone_count >= 5 || ip_count >= 20) return fail(429, 'Muitos agendamentos seguidos. Tente de novo daqui a pouco.');

  const candidates = (!body.barberId || body.barberId === 'any')
    ? bundle.barbers
    : bundle.barbers.filter((b) => b.id === body.barberId);
  if (!candidates.length) return fail(404, 'Barbeiro não encontrado.');

  // A constraint de exclusão no banco é a trava final contra sobreposição,
  // mesmo se dois clientes clicarem no mesmo segundo.
  for (const barber of candidates) {
    try {
      const [appt] = await sql`
        INSERT INTO appointments
          (shop_id, service_id, barber_id, customer_name, customer_phone, notes,
           starts_at, ends_at, price_cents, ip_hash)
        VALUES (${bundle.shop.id}, ${service.id}, ${barber.id}, ${name}, ${phone}, ${notes},
                ${start.toISOString()}, ${end.toISOString()}, ${service.price_cents}, ${hash})
        RETURNING id, starts_at, ends_at, status, price_cents`;
      return json({
        appointment: {
          id: appt.id, startsAt: appt.starts_at, endsAt: appt.ends_at,
          status: appt.status, priceCents: appt.price_cents,
          serviceName: service.name, barberName: barber.name,
        },
        paymentEnabled: bundle.shop.payment_enabled,
      }, 201);
    } catch (err) {
      const code = err?.code || err?.cause?.code;
      if (code === '23P01' || String(err?.message || '').includes('appointments_no_overlap')) continue;
      throw err;
    }
  }
  return fail(409, 'Esse horário acabou de ser ocupado. Escolha outro, por favor.');
}

// ---------------- auth do dono ----------------

async function handleSetup(req, sql, body) {
  const shop = await getShop(sql, body.slug);
  if (!shop) return fail(404, 'Loja não encontrada.');
  if (!process.env.SETUP_TOKEN || !safeEqual(body.setupToken, process.env.SETUP_TOKEN)) {
    return fail(403, 'Token de configuração inválido.');
  }
  const [{ count }] = await sql`SELECT count(*)::int AS count FROM owners WHERE shop_id = ${shop.id}`;
  if (count > 0) return fail(409, 'O dono desta loja já foi cadastrado. Use o login.');
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!isValidEmail(email)) return fail(400, 'E-mail inválido.');
  if (password.length < 8) return fail(400, 'A senha precisa de pelo menos 8 caracteres.');
  const [owner] = await sql`
    INSERT INTO owners (shop_id, name, email, password_hash)
    VALUES (${shop.id}, ${String(body.name || '').slice(0, 120)}, ${email}, ${await hashPassword(password)})
    RETURNING id, name, email`;
  const token = await createSession(sql, owner.id);
  return json({ owner: { name: owner.name, email: owner.email } }, 201,
    { 'set-cookie': sessionCookie(token, SESSION_DAYS * 86400) });
}

async function handleLogin(sql, body) {
  const email = String(body.email || '').trim().toLowerCase();
  const [owner] = await sql`SELECT * FROM owners WHERE email = ${email}`;
  // Resposta genérica: não revela se o e-mail existe.
  if (!owner || !(await verifyPassword(String(body.password || ''), owner.password_hash))) {
    return fail(401, 'E-mail ou senha incorretos.');
  }
  const token = await createSession(sql, owner.id);
  return json({ owner: { name: owner.name, email: owner.email } }, 200,
    { 'set-cookie': sessionCookie(token, SESSION_DAYS * 86400) });
}

// ---------------- rotas do dono ----------------

const apptOut = (r) => ({
  id: r.id, customerName: r.customer_name, customerPhone: r.customer_phone,
  notes: r.notes, startsAt: r.starts_at, endsAt: r.ends_at, status: r.status,
  completedAt: r.completed_at ?? null,
  priceCents: r.price_cents, serviceName: r.service_name, barberName: r.barber_name,
});

async function ownerAppointments(sql, owner, url) {
  const filter = url.searchParams.get('filter') || 'upcoming';
  const today = dateStrInZone();
  let rows;
  if (filter === 'today') {
    rows = await sql`
      SELECT a.*, s.name AS service_name, b.name AS barber_name
      FROM appointments a JOIN services s ON s.id = a.service_id JOIN barbers b ON b.id = a.barber_id
      WHERE a.shop_id = ${owner.shop_id}
        AND a.starts_at >= (${today}::timestamp AT TIME ZONE ${TIME_ZONE})
        AND a.starts_at < ((${today}::date + 1)::timestamp AT TIME ZONE ${TIME_ZONE})
      ORDER BY a.starts_at`;
  } else if (filter === 'all') {
    rows = await sql`
      SELECT a.*, s.name AS service_name, b.name AS barber_name
      FROM appointments a JOIN services s ON s.id = a.service_id JOIN barbers b ON b.id = a.barber_id
      WHERE a.shop_id = ${owner.shop_id} ORDER BY a.starts_at DESC LIMIT 200`;
  } else {
    rows = await sql`
      SELECT a.*, s.name AS service_name, b.name AS barber_name
      FROM appointments a JOIN services s ON s.id = a.service_id JOIN barbers b ON b.id = a.barber_id
      WHERE a.shop_id = ${owner.shop_id} AND a.ends_at >= now() - interval '2 hours'
      ORDER BY a.starts_at LIMIT 200`;
  }
  return json({ appointments: rows.map(apptOut) });
}

async function ownerRevenue(sql, owner, url) {
  const period = url.searchParams.get('period') || 'month';
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('date') || '')
    ? url.searchParams.get('date') : dateStrInZone();
  let range;
  try { range = periodRange(period, anchor); } catch { return fail(400, 'Período inválido.'); }
  // Faturamento conta pela data da conclusão (quando o dinheiro entrou),
  // não pela data agendada — concluir hoje um horário de amanhã entra hoje.
  const rows = await sql`
    SELECT a.price_cents, b.name AS barber_name, s.name AS service_name
    FROM appointments a JOIN barbers b ON b.id = a.barber_id JOIN services s ON s.id = a.service_id
    WHERE a.shop_id = ${owner.shop_id} AND a.status = 'completed'
      AND COALESCE(a.completed_at, a.starts_at) >= (${range.start}::timestamp AT TIME ZONE ${TIME_ZONE})
      AND COALESCE(a.completed_at, a.starts_at) < (${range.end}::timestamp AT TIME ZONE ${TIME_ZONE})`;
  return json({ period, range, ...summarizeRevenue(rows) });
}

function validOpeningHours(value) {
  if (!value || typeof value !== 'object') return null;
  const out = {};
  for (let d = 0; d <= 6; d++) {
    const v = value[String(d)];
    if (v === null || v === undefined) { out[String(d)] = null; continue; }
    if (!Array.isArray(v) || v.length !== 2 || !v.every((t) => /^\d{2}:\d{2}$/.test(t)) || v[0] >= v[1]) return null;
    out[String(d)] = v;
  }
  return out;
}

async function ownerCrud(sql, owner, kind, method, id, body) {
  const isService = kind === 'services';
  if (method === 'POST' || method === 'PUT') {
    const name = String(body.name || '').trim();
    if (name.length < 2) return fail(400, 'Informe o nome.');
    if (isService) {
      const price = Number(body.priceCents);
      const duration = Number(body.durationMin);
      if (!Number.isInteger(price) || price < 0) return fail(400, 'Preço inválido.');
      if (!Number.isInteger(duration) || duration < 5 || duration > 480) return fail(400, 'Duração inválida.');
      if (method === 'POST') {
        const [row] = await sql`
          INSERT INTO services (shop_id, name, description, price_cents, duration_min)
          VALUES (${owner.shop_id}, ${name}, ${String(body.description || '').slice(0, 300)}, ${price}, ${duration})
          RETURNING id`;
        return json({ id: row.id }, 201);
      }
      const rows = await sql`
        UPDATE services SET name = ${name}, description = ${String(body.description || '').slice(0, 300)},
          price_cents = ${price}, duration_min = ${duration}, active = ${body.active !== false}
        WHERE id = ${id} AND shop_id = ${owner.shop_id} RETURNING id`;
      return rows.length ? json({ ok: true }) : fail(404, 'Serviço não encontrado.');
    }
    if (method === 'POST') {
      const [row] = await sql`
        INSERT INTO barbers (shop_id, name, specialty)
        VALUES (${owner.shop_id}, ${name}, ${String(body.specialty || '').slice(0, 120)}) RETURNING id`;
      return json({ id: row.id }, 201);
    }
    const rows = await sql`
      UPDATE barbers SET name = ${name}, specialty = ${String(body.specialty || '').slice(0, 120)},
        active = ${body.active !== false}
      WHERE id = ${id} AND shop_id = ${owner.shop_id} RETURNING id`;
    return rows.length ? json({ ok: true }) : fail(404, 'Barbeiro não encontrado.');
  }
  if (method === 'DELETE') {
    // Soft delete: histórico e faturamento antigos continuam íntegros.
    const rows = isService
      ? await sql`UPDATE services SET active = false WHERE id = ${id} AND shop_id = ${owner.shop_id} RETURNING id`
      : await sql`UPDATE barbers SET active = false WHERE id = ${id} AND shop_id = ${owner.shop_id} RETURNING id`;
    return rows.length ? json({ ok: true }) : fail(404, 'Registro não encontrado.');
  }
  return fail(405, 'Método não suportado.');
}

// ---------------- roteador ----------------

export default async function handler(req) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/(?:\.netlify\/functions\/api|api)/, '') || '/';
  const method = req.method;
  let body = {};
  if (method !== 'GET' && method !== 'DELETE') {
    try { body = await req.json(); } catch { body = {}; }
  }

  try {
    const sql = db();

    if (method === 'GET' && path === '/shop') {
      const bundle = await shopBundle(sql, url.searchParams.get('slug'));
      return bundle ? json(publicShop(bundle.shop, bundle.services, bundle.barbers))
        : fail(404, 'Loja não encontrada.');
    }
    if (method === 'GET' && path === '/availability') return await handleAvailability(sql, url);
    if (method === 'POST' && path === '/appointments') return await handleCreateAppointment(req, sql, body);

    if (method === 'GET' && path === '/auth/setup-status') {
      const shop = await getShop(sql, url.searchParams.get('slug'));
      if (!shop) return fail(404, 'Loja não encontrada.');
      const [{ count }] = await sql`SELECT count(*)::int AS count FROM owners WHERE shop_id = ${shop.id}`;
      return json({ needsSetup: count === 0 });
    }
    if (method === 'POST' && path === '/auth/setup') return await handleSetup(req, sql, body);
    if (method === 'POST' && path === '/auth/login') return await handleLogin(sql, body);
    if (method === 'POST' && path === '/auth/logout') {
      const token = parseCookies(req).session;
      if (token) await sql`DELETE FROM sessions WHERE token_hash = ${hashToken(token)}`;
      return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
    }
    if (method === 'GET' && path === '/auth/me') {
      const owner = await requireOwner(req, sql);
      return owner ? json({ owner: { name: owner.name, email: owner.email, shopSlug: owner.shop_slug } })
        : fail(401, 'Não logado.');
    }

    if (method === 'POST' && path === '/payments/webhook') {
      // Preparado, desligado no demonstrativo. Ao ligar o Pix/Mercado Pago do
      // cliente: validar a assinatura com o segredo da env, gravar em
      // payments e marcar o agendamento. Ver README.
      return fail(501, 'Pagamento ainda não ativado nesta loja.');
    }

    if (path.startsWith('/owner/')) {
      const owner = await requireOwner(req, sql);
      if (!owner) return fail(401, 'Faça login como dono pra continuar.');

      if (method === 'GET' && path === '/owner/appointments') return await ownerAppointments(sql, owner, url);
      if (method === 'GET' && path === '/owner/revenue') return await ownerRevenue(sql, owner, url);

      const apptMatch = path.match(/^\/owner\/appointments\/([0-9a-f-]{36})$/);
      if (method === 'PATCH' && apptMatch) {
        const status = body.status;
        if (!['pending', 'confirmed', 'completed', 'cancelled'].includes(status)) return fail(400, 'Status inválido.');
        try {
          const rows = await sql`
            UPDATE appointments SET status = ${status},
              completed_at = CASE WHEN ${status}::text = 'completed'
                                  THEN COALESCE(completed_at, now())
                                  ELSE NULL END
            WHERE id = ${apptMatch[1]} AND shop_id = ${owner.shop_id} RETURNING id`;
          return rows.length ? json({ ok: true }) : fail(404, 'Agendamento não encontrado.');
        } catch (err) {
          if (String(err?.message || '').includes('appointments_no_overlap')) {
            return fail(409, 'Outro agendamento ocupa esse horário com o mesmo barbeiro.');
          }
          throw err;
        }
      }

      if (method === 'PUT' && path === '/owner/shop') {
        const hours = validOpeningHours(body.openingHours);
        if (!hours) return fail(400, 'Horários de funcionamento inválidos.');
        const name = String(body.name || '').trim();
        if (name.length < 2) return fail(400, 'Informe o nome da loja.');
        await sql`
          UPDATE shops SET name = ${name}, address = ${String(body.address || '').slice(0, 300)},
            whatsapp = ${normalizePhone(body.whatsapp) || String(body.whatsapp || '').replace(/\D/g, '')},
            instagram = ${String(body.instagram || '').slice(0, 80)},
            opening_hours = ${JSON.stringify(hours)}::jsonb
          WHERE id = ${owner.shop_id}`;
        return json({ ok: true });
      }

      const crudMatch = path.match(/^\/owner\/(services|barbers)(?:\/([0-9a-f-]{36}))?$/);
      if (crudMatch) return await ownerCrud(sql, owner, crudMatch[1], method, crudMatch[2], body);
    }

    return fail(404, 'Rota não encontrada.');
  } catch (err) {
    console.error('api error', err);
    return fail(err?.status || 500, err?.code === 'config'
      ? 'Servidor ainda não configurado (falta DATABASE_URL).'
      : 'Algo deu errado no servidor. Tente de novo.');
  }
}
