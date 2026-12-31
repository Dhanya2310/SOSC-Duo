'use strict';
const { Pool, types } = require('pg');

// DATE columns come back as plain 'YYYY-MM-DD' strings (no timezone shifts).
types.setTypeParser(1082, (v) => v);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : undefined,
  max: 5,
});
pool.on('error', (e) => console.error('Postgres pool error:', e.message));

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username VARCHAR(30) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name VARCHAR(40) NOT NULL,
  opening_balance NUMERIC(14,2) NOT NULL DEFAULT 0,
  monthly_budget NUMERIC(14,2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rec (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type VARCHAR(7) NOT NULL CHECK (type IN ('income','expense')),
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  category VARCHAR(40) NOT NULL,
  description VARCHAR(120) NOT NULL DEFAULT '',
  day SMALLINT NOT NULL CHECK (day BETWEEN 1 AND 31),
  start_month VARCHAR(7) NOT NULL,
  split BOOLEAN NOT NULL DEFAULT false,
  active BOOLEAN NOT NULL DEFAULT true,
  resume_from VARCHAR(7),
  last_posted_month VARCHAR(7),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rec_user_idx ON rec(user_id);

CREATE TABLE IF NOT EXISTS tx (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type VARCHAR(7) NOT NULL CHECK (type IN ('income','expense')),
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  category VARCHAR(40) NOT NULL,
  description VARCHAR(120) NOT NULL DEFAULT '',
  date DATE NOT NULL,
  split BOOLEAN NOT NULL DEFAULT false,
  rec_id INTEGER REFERENCES rec(id) ON DELETE SET NULL,
  rec_month VARCHAR(7),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tx_user_date_idx ON tx(user_id, date);
CREATE INDEX IF NOT EXISTS tx_date_idx ON tx(date);
CREATE UNIQUE INDEX IF NOT EXISTS tx_rec_month_uq ON tx(rec_id, rec_month) WHERE rec_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS goal (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  title VARCHAR(60) NOT NULL DEFAULT '',
  target NUMERIC(14,2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO goal (id) VALUES (1) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS daily (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  body VARCHAR(200) NOT NULL,
  tag VARCHAR(20) CHECK (tag IS NULL OR tag IN ('Study','Health','Money','Personal','Other')),
  done BOOLEAN NOT NULL DEFAULT false,
  tx_id INTEGER REFERENCES tx(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS daily_user_day_idx ON daily(user_id, day, done);
CREATE INDEX IF NOT EXISTS daily_day_idx ON daily(day);

CREATE TABLE IF NOT EXISTS routine (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body VARCHAR(200) NOT NULL,
  tag VARCHAR(20) CHECK (tag IS NULL OR tag IN ('Study','Health','Money','Personal','Other')),
  days SMALLINT NOT NULL DEFAULT 127 CHECK (days BETWEEN 1 AND 127),
  active BOOLEAN NOT NULL DEFAULT true,
  start_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE routine ADD COLUMN IF NOT EXISTS month_day SMALLINT CHECK (month_day IS NULL OR month_day BETWEEN 1 AND 31);
CREATE INDEX IF NOT EXISTS routine_user_idx ON routine(user_id);
ALTER TABLE daily ADD COLUMN IF NOT EXISTS routine_id INTEGER REFERENCES routine(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS daily_routine_day_uq ON daily(routine_id, day) WHERE routine_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS cal_event (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  for_user INTEGER REFERENCES users(id) ON DELETE CASCADE,
  kind VARCHAR(12) NOT NULL CHECK (kind IN ('event','exam','test','todo','birthday','committed','met','milestone','holiday')),
  title VARCHAR(80) NOT NULL,
  note VARCHAR(200) NOT NULL DEFAULT '',
  day DATE NOT NULL,
  end_day DATE CHECK (end_day IS NULL OR end_day >= day),
  start_time VARCHAR(5),
  done BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cal_event_day_idx ON cal_event(day);
DROP INDEX IF EXISTS cal_event_once_uq;
CREATE UNIQUE INDEX IF NOT EXISTS cal_event_committed_uq ON cal_event(kind) WHERE kind = 'committed';
CREATE UNIQUE INDEX IF NOT EXISTS cal_event_bday_uq ON cal_event(for_user) WHERE kind = 'birthday' AND for_user IS NOT NULL;
`;

async function initDb() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set.');
  await pool.query(SCHEMA);
}

module.exports = { pool, initDb };