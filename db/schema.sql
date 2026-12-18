-- ============================================================
-- Barbearia (demonstrativo) — schema Neon Postgres
-- Idempotente: pode rodar de novo sem apagar dados.
-- Como usar: Neon Console -> seu projeto -> SQL Editor -> colar tudo -> Run.
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
-- btree_gist permite a constraint que impede dois agendamentos
-- sobrepostos do mesmo barbeiro, mesmo com cliques simultâneos.
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS shops (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug            text NOT NULL UNIQUE,
  name            text NOT NULL,
  address         text NOT NULL DEFAULT '',
  whatsapp        text NOT NULL DEFAULT '',
  instagram       text NOT NULL DEFAULT '',
  -- {"0": null, "1": ["09:00","19:00"], ...}  0=domingo ... 6=sábado
  opening_hours   jsonb NOT NULL DEFAULT '{"0":null,"1":["09:00","19:00"],"2":["09:00","19:00"],"3":["09:00","19:00"],"4":["09:00","19:00"],"5":["09:00","19:00"],"6":["09:00","17:00"]}'::jsonb,
  payment_enabled boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS owners (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id       uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name          text NOT NULL DEFAULT '',
  email         text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_owner_idx ON sessions(owner_id);

CREATE TABLE IF NOT EXISTS services (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id      uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name         text NOT NULL,
  description  text NOT NULL DEFAULT '',
  price_cents  integer NOT NULL CHECK (price_cents >= 0),
  duration_min integer NOT NULL CHECK (duration_min BETWEEN 5 AND 480),
  active       boolean NOT NULL DEFAULT true,
  sort_order   integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS services_shop_idx ON services(shop_id, active, sort_order);

CREATE TABLE IF NOT EXISTS barbers (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id    uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name       text NOT NULL,
  specialty  text NOT NULL DEFAULT '',
  active     boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS barbers_shop_idx ON barbers(shop_id, active, sort_order);

CREATE TABLE IF NOT EXISTS appointments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id         uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  service_id      uuid NOT NULL REFERENCES services(id),
  barber_id       uuid NOT NULL REFERENCES barbers(id),
  customer_name   text NOT NULL,
  customer_phone  text NOT NULL,
  notes           text NOT NULL DEFAULT '',
  starts_at       timestamptz NOT NULL,
  ends_at         timestamptz NOT NULL,
  status          text NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending','confirmed','completed','cancelled')),
  -- preço cobrado gravado no ato: faturamento não muda se o preço mudar depois
  price_cents     integer NOT NULL CHECK (price_cents >= 0),
  ip_hash         text,
  -- quando o dono concluiu: é essa data que conta no faturamento
  completed_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS appointments_shop_time_idx ON appointments(shop_id, starts_at);
CREATE INDEX IF NOT EXISTS appointments_barber_time_idx ON appointments(barber_id, starts_at);
CREATE INDEX IF NOT EXISTS appointments_phone_created_idx ON appointments(customer_phone, created_at);

-- ============================================================
-- Migração: completed_at (faturamento pela data da conclusão)
-- Idempotente e sem apagar dados: pode rodar de novo no Neon
-- (SQL Editor -> colar este bloco ou o arquivo inteiro -> Run).
-- Agendamentos já concluídos sem completed_at (ex.: teste feito
-- antes desta coluna existir) recebem now() e passam a contar
-- no faturamento do dia em que a migração rodar.
-- ============================================================
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS completed_at timestamptz;
UPDATE appointments SET completed_at = now()
WHERE status = 'completed' AND completed_at IS NULL;
CREATE INDEX IF NOT EXISTS appointments_completed_idx
  ON appointments(shop_id, completed_at) WHERE status = 'completed';

-- Anti-sobreposição no banco: mesmo barbeiro, intervalos que se cruzam,
-- ignorando cancelados. Encostar no fim (fim == início do outro) é permitido.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'appointments_no_overlap') THEN
    ALTER TABLE appointments ADD CONSTRAINT appointments_no_overlap
      EXCLUDE USING gist (
        barber_id WITH =,
        tstzrange(starts_at, ends_at, '[)') WITH &&
      ) WHERE (status <> 'cancelled');
  END IF;
END $$;

-- Pagamento: estrutura pronta, desligada no demonstrativo.
CREATE TABLE IF NOT EXISTS payments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id       uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  appointment_id uuid REFERENCES appointments(id) ON DELETE SET NULL,
  provider      text NOT NULL DEFAULT 'mercado_pago',
  status        text NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','paid','failed','refunded','cancelled')),
  amount_cents  integer NOT NULL CHECK (amount_cents >= 0),
  external_id   text,
  raw_webhook   jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payments_shop_idx ON payments(shop_id, created_at);

-- ============================================================
-- Seed do demonstrativo "Navalha & Estilo" (só insere se não existir)
-- ============================================================
INSERT INTO shops (slug, name, address, whatsapp, instagram, payment_enabled)
VALUES ('navalha-estilo', 'Navalha & Estilo',
        'Rua das Tesouras, 123 — Centro, São Paulo/SP',
        '5511900000000', '@navalha.estilo', false)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO services (shop_id, name, description, price_cents, duration_min, sort_order)
SELECT s.id, v.name, v.description, v.price_cents, v.duration_min, v.sort_order
FROM shops s
CROSS JOIN (VALUES
  ('Corte',          'Degradê, social ou na tesoura, com acabamento na navalha.', 4500, 40, 1),
  ('Barba',          'Barba desenhada com toalha quente e óleo finalizador.',     3500, 30, 2),
  ('Corte + Barba',  'O combo completo pra sair zerado da cadeira.',               7000, 70, 3),
  ('Pigmentação',    'Pigmentação capilar pra disfarçar falhas e fios brancos.',  6000, 50, 4),
  ('Sobrancelha',    'Design e limpeza da sobrancelha na navalha.',                2000, 15, 5),
  ('Corte infantil', 'Corte pra criançada, com paciência e pirulito no final.',    4000, 40, 6)
) AS v(name, description, price_cents, duration_min, sort_order)
WHERE s.slug = 'navalha-estilo'
  AND NOT EXISTS (SELECT 1 FROM services x WHERE x.shop_id = s.id);

INSERT INTO barbers (shop_id, name, specialty, sort_order)
SELECT s.id, v.name, v.specialty, v.sort_order
FROM shops s
CROSS JOIN (VALUES
  ('Rafael', 'Degradê e freestyle', 1),
  ('Diego',  'Barba e navalha',     2),
  ('Lucas',  'Social e tesoura',    3)
) AS v(name, specialty, sort_order)
WHERE s.slug = 'navalha-estilo'
  AND NOT EXISTS (SELECT 1 FROM barbers x WHERE x.shop_id = s.id);
