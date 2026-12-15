// Testes da lógica pura — rodar com: npm test (não precisa de banco)
import assert from 'node:assert/strict';
import {
  overlaps, freeSlots, zonedTimeToUtc, periodRange, summarizeRevenue, normalizePhone,
} from '../lib/logic.mjs';
import { hashPassword, verifyPassword, hashToken, safeEqual } from '../lib/auth.mjs';

let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log('ok -', name); };
const checkAsync = async (name, fn) => { await fn(); passed++; console.log('ok -', name); };

// conflito de horários
check('sobreposição parcial é conflito', () => {
  assert.equal(overlaps(new Date('2026-12-15T12:00Z'), new Date('2026-12-15T12:40Z'),
    new Date('2026-12-15T12:30Z'), new Date('2026-12-15T13:00Z')), true);
});
check('encostar no fim não é conflito', () => {
  assert.equal(overlaps(new Date('2026-12-15T12:00Z'), new Date('2026-12-15T12:40Z'),
    new Date('2026-12-15T12:40Z'), new Date('2026-12-15T13:10Z')), false);
});

// fuso America/Sao_Paulo (UTC-3)
check('09:00 em SP = 12:00 UTC', () => {
  assert.equal(zonedTimeToUtc('2026-12-15', 9, 0).toISOString(), '2026-12-15T12:00:00.000Z');
});

// slots livres
check('domingo fechado não gera slot', () => {
  assert.deepEqual(freeSlots({ dateStr: '2026-12-20', opening: null, durationMin: 40 }), []);
});
check('slot ocupado some, encostado fica', () => {
  const busy = [{ start: zonedTimeToUtc('2026-12-15', 10, 0), end: zonedTimeToUtc('2026-12-15', 10, 40) }];
  const slots = freeSlots({
    dateStr: '2026-12-15', opening: ['09:00', '12:00'], durationMin: 40,
    busy, now: zonedTimeToUtc('2026-12-14', 9, 0),
  }).map((d) => d.toISOString());
  assert.ok(!slots.includes(zonedTimeToUtc('2026-12-15', 10, 0).toISOString()));
  assert.ok(!slots.includes(zonedTimeToUtc('2026-12-15', 9, 30).toISOString())); // 9:30+40 cruza 10:00
  assert.ok(slots.includes(zonedTimeToUtc('2026-12-15', 9, 0).toISOString()));
});
check('último slot respeita fechamento e duração', () => {
  const slots = freeSlots({
    dateStr: '2026-12-19', opening: ['09:00', '17:00'], durationMin: 70,
    now: zonedTimeToUtc('2026-12-14', 9, 0),
  });
  assert.equal(slots.at(-1).toISOString(), zonedTimeToUtc('2026-12-19', 15, 30).toISOString());
});

// faturamento: períodos
check('período dia', () => {
  assert.deepEqual(periodRange('day', '2026-12-15'), { start: '2026-12-15', end: '2026-12-16' });
});
check('período semana começa na segunda', () => {
  // 2026-12-15 é terça; semana = seg 14 a dom 20
  assert.deepEqual(periodRange('week', '2026-12-15'), { start: '2026-12-14', end: '2026-12-21' });
  // domingo pertence à semana que começou na segunda anterior
  assert.deepEqual(periodRange('week', '2026-12-20'), { start: '2026-12-14', end: '2026-12-21' });
});
check('período mês (incl. dezembro)', () => {
  assert.deepEqual(periodRange('month', '2026-12-15'), { start: '2026-12-01', end: '2027-01-01' });
  assert.deepEqual(periodRange('month', '2026-02-10'), { start: '2026-02-01', end: '2026-03-01' });
});
check('resumo de faturamento', () => {
  const r = summarizeRevenue([
    { price_cents: 4500, barber_name: 'Rafael', service_name: 'Corte' },
    { price_cents: 7000, barber_name: 'Rafael', service_name: 'Corte + Barba' },
    { price_cents: 3500, barber_name: 'Diego', service_name: 'Barba' },
  ]);
  assert.equal(r.total_cents, 15000);
  assert.equal(r.count, 3);
  assert.equal(r.average_ticket_cents, 5000);
  assert.equal(r.by_barber[0].name, 'Rafael');
  assert.equal(r.by_barber[0].total_cents, 11500);
  assert.deepEqual(summarizeRevenue([]), {
    total_cents: 0, count: 0, average_ticket_cents: 0, by_barber: [], by_service: [],
  });
});

// telefone
check('telefone BR válido normaliza com 55', () => {
  assert.equal(normalizePhone('(11) 98765-4321'), '5511987654321');
  assert.equal(normalizePhone('+55 11 3456-7890'), '551134567890');
  assert.equal(normalizePhone('123'), null);
  assert.equal(normalizePhone('(11) 18765-4321'), null); // 11 dígitos sem 9
});

// senha / token
await checkAsync('hash de senha verifica e rejeita errada', async () => {
  const stored = await hashPassword('senha-do-dono-123');
  assert.ok(stored.startsWith('scrypt$'));
  assert.equal(await verifyPassword('senha-do-dono-123', stored), true);
  assert.equal(await verifyPassword('outra-senha', stored), false);
  assert.equal(await verifyPassword('senha-do-dono-123', 'lixo'), false);
});
check('hash de token é estável e safeEqual funciona', () => {
  assert.equal(hashToken('abc'), hashToken('abc'));
  assert.notEqual(hashToken('abc'), hashToken('abd'));
  assert.equal(safeEqual('segredo', 'segredo'), true);
  assert.equal(safeEqual('segredo', 'segredx'), false);
  assert.equal(safeEqual('', ''), false);
});

console.log(`\nALL PASS (${passed} testes)`);
