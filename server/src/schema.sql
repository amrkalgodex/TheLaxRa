-- Work FinDoFy schema (PostgreSQL)
-- Collections from the spec map 1:1 to these tables. Safe to run repeatedly.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  role          TEXT NOT NULL CHECK (role IN ('customer','professional','admin')),
  email         TEXT NOT NULL UNIQUE,
  mobile        TEXT,
  full_name     TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'active',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS categories (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  slug        TEXT NOT NULL UNIQUE,
  icon        TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS plans (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  code          TEXT NOT NULL UNIQUE,
  price         INTEGER NOT NULL,               -- whole rupees
  duration_days INTEGER NOT NULL DEFAULT 365,
  benefits      JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active     BOOLEAN NOT NULL DEFAULT true,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS professionals (
  id                 TEXT PRIMARY KEY,
  user_id            TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  professional_id    TEXT NOT NULL UNIQUE,
  full_name          TEXT NOT NULL,
  mobile_number      TEXT,
  email              TEXT,
  business_name      TEXT,
  profession         TEXT,
  service_category   TEXT,
  category_id        TEXT REFERENCES categories(id) ON DELETE SET NULL,
  services           JSONB NOT NULL DEFAULT '[]'::jsonb,
  skills             JSONB NOT NULL DEFAULT '[]'::jsonb,
  description        TEXT,
  experience         INTEGER NOT NULL DEFAULT 0,
  state              TEXT,
  district           TEXT,
  city               TEXT,
  locality           TEXT,
  full_address       TEXT,
  service_areas      JSONB NOT NULL DEFAULT '[]'::jsonb,
  profile_image      TEXT,
  gallery_images     JSONB NOT NULL DEFAULT '[]'::jsonb,
  approval_status    TEXT NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending','approved','rejected')),
  rejection_reason   TEXT,
  payment_status     TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','pending','paid')),
  is_active          BOOLEAN NOT NULL DEFAULT true,
  is_published       BOOLEAN NOT NULL DEFAULT false,
  is_verified        BOOLEAN NOT NULL DEFAULT false,
  views              INTEGER NOT NULL DEFAULT 0,
  inquiries_count    INTEGER NOT NULL DEFAULT 0,
  contact_requests   INTEGER NOT NULL DEFAULT 0,
  search_appearances INTEGER NOT NULL DEFAULT 0,
  plan_id            TEXT REFERENCES plans(id) ON DELETE SET NULL,
  plan_expires_at    TIMESTAMPTZ,
  keywords           TEXT NOT NULL DEFAULT '',
  search_blob        TEXT NOT NULL DEFAULT '',
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS professionals_public_idx ON professionals (approval_status, is_published, is_active);
CREATE INDEX IF NOT EXISTS professionals_state_idx  ON professionals (state, city);
CREATE INDEX IF NOT EXISTS professionals_blob_idx   ON professionals USING gin (search_blob gin_trgm_ops);

CREATE TABLE IF NOT EXISTS payments (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  professional_id   TEXT REFERENCES professionals(id) ON DELETE SET NULL,
  plan_id           TEXT REFERENCES plans(id) ON DELETE SET NULL,
  plan_name         TEXT NOT NULL,
  amount            INTEGER NOT NULL,
  currency          TEXT NOT NULL DEFAULT 'INR',
  method            TEXT NOT NULL DEFAULT 'upi',
  status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','submitted','verified','rejected')),
  utr               TEXT,
  utr_submitted_at  TIMESTAMPTZ,
  verified_at       TIMESTAMPTZ,
  verified_by       TEXT REFERENCES users(id) ON DELETE SET NULL,
  note              TEXT,
  gateway           TEXT,
  gateway_order_id  TEXT,
  gateway_payment_id TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One UTR can only ever be submitted once (duplicate-transaction guard).
CREATE UNIQUE INDEX IF NOT EXISTS payments_utr_uniq ON payments (utr) WHERE utr IS NOT NULL;

CREATE TABLE IF NOT EXISTS inquiries (
  id              TEXT PRIMARY KEY,
  professional_id TEXT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  customer_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  type            TEXT NOT NULL DEFAULT 'inquiry' CHECK (type IN ('inquiry','contact_request')),
  name            TEXT NOT NULL,
  mobile          TEXT,
  message         TEXT,
  status          TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','responded','closed')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS inquiries_pro_idx ON inquiries (professional_id, created_at DESC);
CREATE INDEX IF NOT EXISTS inquiries_cust_idx ON inquiries (customer_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS favorites (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  professional_id TEXT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, professional_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  link       TEXT,
  is_read    BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS search_history (
  id         TEXT PRIMARY KEY,
  user_id    TEXT REFERENCES users(id) ON DELETE CASCADE,
  query      TEXT NOT NULL,
  filters    JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS search_history_user_idx ON search_history (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS search_history_query_idx ON search_history (query);

CREATE TABLE IF NOT EXISTS subscriptions (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  professional_id TEXT REFERENCES professionals(id) ON DELETE CASCADE,
  plan_id         TEXT REFERENCES plans(id) ON DELETE SET NULL,
  payment_id      TEXT REFERENCES payments(id) ON DELETE SET NULL,
  status          TEXT NOT NULL DEFAULT 'active',
  starts_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS admin_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reports (
  id              TEXT PRIMARY KEY,
  reporter_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  professional_id TEXT REFERENCES professionals(id) ON DELETE CASCADE,
  reason          TEXT NOT NULL,
  details         TEXT,
  status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at     TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS audit_log (
  id          TEXT PRIMARY KEY,
  actor_id    TEXT,
  actor_email TEXT,
  action      TEXT NOT NULL,
  entity      TEXT NOT NULL,
  entity_id   TEXT,
  meta        JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_log_created_idx ON audit_log (created_at DESC);
