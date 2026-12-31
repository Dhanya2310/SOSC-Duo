'use strict';
// Load .env when present (plain `npm start` does not), without overriding real environment variables.
try { process.loadEnvFile(); } catch { /* no .env file: use the real environment */ }
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { pool, initDb } = require('./lib/db');
const D = require('./lib/dates');
const { holidaysForYear } = require('./lib/holidays');

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_SECRET = process.env.SESSION_SECRET || (IS_PROD ? '' : 'dev-only-secret-change-me');
const SIGNUP_CODE = process.env.SIGNUP_CODE || '';
const RESET_CODE = process.env.RESET_CODE || '';
const TZ = process.env.APP_TIMEZONE || 'Asia/Kolkata';
const MAX_USERS = 2;
const SESSION_DAYS = 30;

const EXPENSE_CATS = ['Food & canteen', 'Travel', 'Hostel & rent', 'Books & stationery', 'Recharge & data',
  'Entertainment', 'Shopping', 'Health', 'College fees', 'Gifts', 'Shared goal', 'Settle up', 'Other'];
const INCOME_CATS = ['Pocket money', 'Scholarship', 'Part-time', 'Gift', 'Settle up', 'Other'];
const DAILY_TAGS = ['Study', 'Health', 'Money', 'Personal', 'Other'];
const CAL_KINDS = ['event', 'exam', 'test', 'todo', 'birthday', 'committed', 'met', 'milestone', 'holiday'];
const CAL_ONE_ONLY = ['committed'];                 // only one Committed day; Met days are a log (many)
const CAL_RANGE = ['event', 'exam', 'test', 'holiday']; // may span several days
const CAL_TIMED = ['event', 'exam', 'test', 'todo'];
const CAL_MAX = 3000;
const CAL_DEFAULT_TITLE = { committed: 'Committed day', met: 'We met' };

if (!SESSION_SECRET) { console.error('Missing SESSION_SECRET environment variable.'); process.exit(1); }
try { D.todayIn(TZ); } catch { console.error(`Invalid APP_TIMEZONE "${TZ}".`); process.exit(1); }
if (!SIGNUP_CODE) console.warn('SIGNUP_CODE is not set: sign-up is disabled.');
if (!RESET_CODE) console.warn('RESET_CODE is not set: "forgot password" is disabled.');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (m) => new HttpError(400, m);
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* ---------- validation helpers ---------- */
function text(v, field, { min = 0, max = 120 } = {}) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw bad(`${field} must be text.`);
  const s = v.trim();
  if (/[\u0000-\u001f\u007f]/.test(s)) throw bad(`${field} contains invalid characters.`);
  if (s.length < min) throw bad(`${field} is required.`);
  if (s.length > max) throw bad(`${field} must be at most ${max} characters.`);
  return s;
}
function money(v, field, { negative = false, zero = false } = {}) {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^-?\d{1,11}(\.\d{1,2})?$/.test(s)) throw bad(`${field} must be a number with at most 2 decimals.`);
  const n = Number(s);
  if (n < 0 && !negative) throw bad(`${field} cannot be negative.`);
  if (n === 0 && !zero) throw bad(`${field} must be more than 0.`);
  return n.toFixed(2);
}
function oneOf(v, list, field) {
  if (typeof v !== 'string' || !list.includes(v)) throw bad(`${field} is not valid.`);
  return v;
}
function dateStr(v, field) {
  if (!D.isValidDate(v)) throw bad(`${field} must be a valid date (YYYY-MM-DD).`);
  return v;
}
function monthStr(v, field) {
  if (!D.isValidMonth(v)) throw bad(`${field} must be a valid month (YYYY-MM).`);
  return v;
}
function intIn(v, lo, hi, field) {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^\d{1,3}$/.test(s) || Number(s) < lo || Number(s) > hi) throw bad(`${field} must be a whole number from ${lo} to ${hi}.`);
  return Number(s);
}
function idOf(req) {
  if (!/^\d{1,9}$/.test(req.params.id)) throw bad('Invalid id.');
  return Number(req.params.id);
}
function newPasswordOf(v) {
  if (typeof v !== 'string' || v.length < 8 || v.length > 72) throw bad('Password must be 8 to 72 characters.');
  return v;
}
const tagOf = (v) => (v === undefined || v === null || v === '' ? null : oneOf(v, DAILY_TAGS, 'Tag'));
async function linkOf(v, userId) {
  if (v === undefined || v === null || v === '') return null;
  const id = Number(v);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw bad('Linked entry is not valid.');
  const { rowCount } = await pool.query('SELECT 1 FROM tx WHERE id = $1 AND user_id = $2', [id, userId]);
  if (!rowCount) throw bad('Linked entry not found.');
  return id;
}

/* ---------- sessions (signed, HttpOnly cookie) ---------- */
const COOKIE = 'duo_session';
const sign = (s) => crypto.createHmac('sha256', SESSION_SECRET).update(s).digest('base64url');
function makeToken(uid) {
  const body = `${uid}.${Date.now() + SESSION_DAYS * 86400000}`;
  return `${body}.${sign(body)}`;
}
function readToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const a = Buffer.from(sign(`${parts[0]}.${parts[1]}`));
  const b = Buffer.from(parts[2]);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (!(Number(parts[1]) > Date.now())) return null;
  const uid = Number(parts[0]);
  return Number.isInteger(uid) ? uid : null;
}
function cookieValue(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}
function setSession(res, uid) {
  res.append('Set-Cookie', `${COOKIE}=${makeToken(uid)}; Max-Age=${SESSION_DAYS * 86400}; Path=/; HttpOnly; SameSite=Lax${IS_PROD ? '; Secure' : ''}`);
}
function clearSession(res) {
  res.append('Set-Cookie', `${COOKIE}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax${IS_PROD ? '; Secure' : ''}`);
}
const requireAuth = ah(async (req, res, next) => {
  const uid = readToken(cookieValue(req, COOKIE));
  if (!uid) throw new HttpError(401, 'Please log in.');
  const { rows } = await pool.query(
    'SELECT id, username, display_name, opening_balance, monthly_budget FROM users WHERE id = $1', [uid]);
  if (!rows[0]) { clearSession(res); throw new HttpError(401, 'Please log in.'); }
  req.user = rows[0];
  next();
});

/* ---------- failed-login rate limit: 10 per IP per 15 minutes ---------- */
const fails = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 10;
function recentFails(ip) {
  const now = Date.now();
  const arr = (fails.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (arr.length) fails.set(ip, arr); else fails.delete(ip);
  return arr;
}
const isBlocked = (ip) => recentFails(ip).length >= MAX_FAILS;
function addFail(ip) { const arr = recentFails(ip); arr.push(Date.now()); fails.set(ip, arr); }
setInterval(() => { for (const ip of [...fails.keys()]) recentFails(ip); }, WINDOW_MS).unref();

const safeEqual = (a, b) => {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
};
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);
const pub = (u) => ({
  id: u.id, username: u.username, displayName: u.display_name,
  openingBalance: u.opening_balance, monthlyBudget: u.monthly_budget,
});

/* ---------- app + security headers ---------- */
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
  });
  if (IS_PROD) res.set('Strict-Transport-Security', 'max-age=15552000');
  if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
  next();
});
app.get('/healthz', (req, res) => res.type('text').send('ok'));
app.use(express.json({ limit: '20kb' }));
// Simple CSRF defence: state-changing API calls must carry a custom header.
app.use('/api', (req, res, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('x-requested-with') !== 'duo') {
    return next(new HttpError(403, 'Blocked request.'));
  }
  next();
});

/* ---------- auth routes ---------- */
app.get('/api/status', ah(async (req, res) => {
  const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM users');
  res.json({
    loggedIn: readToken(cookieValue(req, COOKIE)) !== null,
    signupOpen: Boolean(SIGNUP_CODE) && rows[0].n < MAX_USERS,
    userCount: rows[0].n,
    resetOpen: Boolean(RESET_CODE),
  });
}));

app.post('/api/signup', ah(async (req, res) => {
  const ip = req.ip;
  if (isBlocked(ip)) throw new HttpError(429, 'Too many failed attempts. Please wait 15 minutes.');
  if (!SIGNUP_CODE) throw new HttpError(403, 'Sign-up is disabled because SIGNUP_CODE is not set on the server.');
  const b = req.body || {};
  if (typeof b.code !== 'string' || !safeEqual(b.code, SIGNUP_CODE)) {
    addFail(ip);
    throw new HttpError(403, 'Wrong sign-up code.');
  }
  const username = text(b.username, 'Username', { min: 3, max: 30 }).toLowerCase();
  if (!/^[a-z0-9_.-]+$/.test(username)) throw bad('Username may only use letters, numbers, dot, dash and underscore.');
  if (typeof b.password !== 'string' || b.password.length < 8 || b.password.length > 72) {
    throw bad('Password must be 8 to 72 characters.');
  }
  const displayName = text(b.displayName || username, 'Display name', { min: 1, max: 40 });
  const hash = await bcrypt.hash(b.password, 10);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(7001)');
    const { rows } = await client.query('SELECT COUNT(*)::int AS n FROM users');
    if (rows[0].n >= MAX_USERS) throw new HttpError(403, 'Sign-up is closed: both accounts already exist.');
    const ins = await client.query(
      'INSERT INTO users (username, password_hash, display_name) VALUES ($1, $2, $3) RETURNING id',
      [username, hash, displayName]);
    await client.query('COMMIT');
    setSession(res, ins.rows[0].id);
    res.json({ ok: true });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e.code === '23505') throw new HttpError(409, 'That username is already taken.');
    throw e;
  } finally {
    client.release();
  }
}));

app.post('/api/login', ah(async (req, res) => {
  const ip = req.ip;
  if (isBlocked(ip)) throw new HttpError(429, 'Too many failed attempts. Please wait 15 minutes.');
  const b = req.body || {};
  const username = typeof b.username === 'string' ? b.username.trim().toLowerCase().slice(0, 30) : '';
  const password = typeof b.password === 'string' ? b.password.slice(0, 200) : '';
  const { rows } = await pool.query('SELECT id, password_hash FROM users WHERE username = $1', [username]);
  const ok = await bcrypt.compare(password, rows[0] ? rows[0].password_hash : DUMMY_HASH);
  if (!rows[0] || !ok) { addFail(ip); throw new HttpError(401, 'Wrong username or password.'); }
  fails.delete(ip);
  setSession(res, rows[0].id);
  res.json({ ok: true });
}));

app.post('/api/logout', (req, res) => { clearSession(res); res.json({ ok: true }); });

// Forgot password: needs the secret RESET_CODE (known only to whoever runs the app).
app.post('/api/reset-password', ah(async (req, res) => {
  const ip = req.ip;
  if (isBlocked(ip)) throw new HttpError(429, 'Too many failed attempts. Please wait 15 minutes.');
  if (!RESET_CODE) throw new HttpError(403, 'Password reset is disabled because RESET_CODE is not set on the server.');
  const b = req.body || {};
  if (typeof b.resetCode !== 'string' || !safeEqual(b.resetCode, RESET_CODE)) {
    addFail(ip);
    throw new HttpError(403, 'Wrong reset code.');
  }
  const username = typeof b.username === 'string' ? b.username.trim().toLowerCase().slice(0, 30) : '';
  const pw = newPasswordOf(b.newPassword);
  const hash = await bcrypt.hash(pw, 10);
  const r = await pool.query('UPDATE users SET password_hash = $1 WHERE username = $2 RETURNING id', [hash, username]);
  if (!r.rowCount) throw new HttpError(404, 'No account with that username.');
  fails.delete(ip);
  setSession(res, r.rows[0].id);
  res.json({ ok: true });
}));

// Change password while logged in.
app.post('/api/password', requireAuth, ah(async (req, res) => {
  const ip = req.ip;
  if (isBlocked(ip)) throw new HttpError(429, 'Too many failed attempts. Please wait 15 minutes.');
  const b = req.body || {};
  const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  const ok = typeof b.currentPassword === 'string'
    && await bcrypt.compare(b.currentPassword.slice(0, 200), rows[0].password_hash);
  if (!ok) { addFail(ip); throw new HttpError(403, 'Your current password is wrong.'); }
  const pw = newPasswordOf(b.newPassword);
  await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await bcrypt.hash(pw, 10), req.user.id]);
  res.json({ ok: true });
}));

// Delete my own account and everything in it (entries, repeating, daily, routine).
app.delete('/api/account', requireAuth, ah(async (req, res) => {
  const ip = req.ip;
  if (isBlocked(ip)) throw new HttpError(429, 'Too many failed attempts. Please wait 15 minutes.');
  const b = req.body || {};
  const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  const ok = typeof b.password === 'string' && await bcrypt.compare(b.password.slice(0, 200), rows[0].password_hash);
  if (!ok) { addFail(ip); throw new HttpError(403, 'Wrong password.'); }
  if (b.confirm !== 'DELETE') throw bad('Type DELETE to confirm.');
  await pool.query('DELETE FROM users WHERE id = $1', [req.user.id]);
  clearSession(res);
  res.json({ ok: true });
}));

/* ---------- repeating entries: post everything that is due ---------- */
async function postDueRecurring(today) {
  const { rows } = await pool.query('SELECT id FROM rec WHERE active = true AND start_month <= $1', [today.slice(0, 7)]);
  for (const { id } of rows) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const r = (await client.query('SELECT * FROM rec WHERE id = $1 AND active = true FOR UPDATE', [id])).rows[0];
      if (r) {
        const due = D.dueEntries({
          startMonth: r.start_month, resumeFrom: r.resume_from,
          lastPostedMonth: r.last_posted_month, day: r.day, today,
        });
        for (const e of due) {
          await client.query(
            `INSERT INTO tx (user_id, type, amount, category, description, date, split, rec_id, rec_month)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
            [r.user_id, r.type, r.amount, r.category, r.description, e.date, r.split, r.id, e.month]);
        }
        if (due.length) {
          await client.query('UPDATE rec SET last_posted_month = $2 WHERE id = $1', [id, due[due.length - 1].month]);
        }
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('Repeating entry failed', id, e.message);
    } finally {
      client.release();
    }
  }
}

/* ---------- data ---------- */
app.get('/api/data', requireAuth, ah(async (req, res) => {
  const today = D.todayIn(TZ);
  await postDueRecurring(today);
  const [users, tx, rec, goal, routine] = await Promise.all([
    pool.query('SELECT id, username, display_name, opening_balance, monthly_budget FROM users ORDER BY id'),
    pool.query('SELECT id, user_id AS "userId", type, amount, category, description, date, split, rec_id AS "recId" FROM tx ORDER BY date DESC, id DESC'),
    pool.query('SELECT id, user_id AS "userId", type, amount, category, description, day, start_month AS "startMonth", split, active FROM rec ORDER BY id'),
    pool.query('SELECT title, target FROM goal WHERE id = 1'),
    pool.query('SELECT id, user_id AS "userId", body AS text, tag, days, month_day AS "monthDay", active, start_date AS "startDate" FROM routine ORDER BY id'),
  ]);
  res.json({
    me: req.user.id, today, month: today.slice(0, 7), tz: TZ,
    meta: { expenseCategories: EXPENSE_CATS, incomeCategories: INCOME_CATS, dailyTags: DAILY_TAGS },
    users: users.rows.map(pub), tx: tx.rows, rec: rec.rows, goal: goal.rows[0], routine: routine.rows,
  });
}));

app.put('/api/settings', requireAuth, ah(async (req, res) => {
  const b = req.body || {};
  const name = text(b.displayName, 'Display name', { min: 1, max: 40 });
  const opening = money(b.openingBalance === '' ? '0' : b.openingBalance, 'Opening balance', { negative: true, zero: true });
  let budget = null;
  if (b.monthlyBudget !== undefined && b.monthlyBudget !== null && String(b.monthlyBudget).trim() !== '') {
    budget = money(b.monthlyBudget, 'Monthly budget');
  }
  await pool.query('UPDATE users SET display_name = $1, opening_balance = $2, monthly_budget = $3 WHERE id = $4',
    [name, opening, budget, req.user.id]);
  res.json({ ok: true });
}));

app.post('/api/tx', requireAuth, ah(async (req, res) => {
  const b = req.body || {};
  const type = oneOf(b.type, ['income', 'expense'], 'Type');
  const amount = money(b.amount, 'Amount');
  const category = oneOf(b.category, type === 'income' ? INCOME_CATS : EXPENSE_CATS, 'Category');
  const description = text(b.description, 'Description', { max: 120 });
  const date = dateStr(b.date, 'Date');
  const split = type === 'expense' && category !== 'Settle up' && b.split === true;
  const r = await pool.query(
    'INSERT INTO tx (user_id, type, amount, category, description, date, split) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
    [req.user.id, type, amount, category, description, date, split]);
  res.json({ id: r.rows[0].id });
}));

app.delete('/api/tx/:id', requireAuth, ah(async (req, res) => {
  const r = await pool.query('DELETE FROM tx WHERE id = $1 AND user_id = $2 RETURNING id', [idOf(req), req.user.id]);
  if (!r.rowCount) throw new HttpError(404, 'Entry not found, or it belongs to your partner.');
  res.json({ ok: true });
}));

/* ---------- repeating entries ---------- */
app.post('/api/rec', requireAuth, ah(async (req, res) => {
  const b = req.body || {};
  const type = oneOf(b.type, ['income', 'expense'], 'Type');
  const amount = money(b.amount, 'Amount');
  const category = oneOf(b.category, type === 'income' ? INCOME_CATS : EXPENSE_CATS, 'Category');
  const description = text(b.description, 'Description', { max: 120 });
  const day = intIn(b.day, 1, 31, 'Day of month');
  const startMonth = monthStr(b.startMonth, 'Start month');
  const split = type === 'expense' && category !== 'Settle up' && b.split === true;
  const r = await pool.query(
    `INSERT INTO rec (user_id, type, amount, category, description, day, start_month, split)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [req.user.id, type, amount, category, description, day, startMonth, split]);
  res.json({ id: r.rows[0].id });
}));

app.patch('/api/rec/:id', requireAuth, ah(async (req, res) => {
  const id = idOf(req);
  if (typeof (req.body || {}).active !== 'boolean') throw bad('active must be true or false.');
  const r = req.body.active
    ? await pool.query('UPDATE rec SET active = true, resume_from = $3 WHERE id = $1 AND user_id = $2 RETURNING id',
      [id, req.user.id, D.todayIn(TZ).slice(0, 7)])
    : await pool.query('UPDATE rec SET active = false WHERE id = $1 AND user_id = $2 RETURNING id', [id, req.user.id]);
  if (!r.rowCount) throw new HttpError(404, 'Repeating entry not found.');
  res.json({ ok: true });
}));

app.delete('/api/rec/:id', requireAuth, ah(async (req, res) => {
  const r = await pool.query('DELETE FROM rec WHERE id = $1 AND user_id = $2 RETURNING id', [idOf(req), req.user.id]);
  if (!r.rowCount) throw new HttpError(404, 'Repeating entry not found.');
  res.json({ ok: true });
}));

/* ---------- shared goal ---------- */
app.put('/api/goal', requireAuth, ah(async (req, res) => {
  const b = req.body || {};
  const title = text(b.title, 'Goal title', { min: 1, max: 60 });
  const target = money(b.target, 'Target');
  await pool.query('UPDATE goal SET title = $1, target = $2, updated_at = now() WHERE id = 1', [title, target]);
  res.json({ ok: true });
}));

/* ---------- daily update log ---------- */
// Creates routine items for the given day (only for dates up to today).
// Weekly items match on weekday; monthly items match on day of month
// (day 31 becomes the last day of shorter months).
async function materializeRoutine(date) {
  const [y, m, d] = date.split('-').map(Number);
  await pool.query(
    `INSERT INTO daily (user_id, day, body, tag, done, routine_id)
     SELECT r.user_id, $1::date, r.body, r.tag, false, r.id FROM routine r
     WHERE r.active AND r.start_date <= $1::date
       AND ( (r.month_day IS NULL AND ((r.days::int >> $2::int) & 1) = 1)
          OR (r.month_day IS NOT NULL AND LEAST(r.month_day::int, $4::int) = $3::int) )
     ON CONFLICT DO NOTHING`,
    [date, D.weekday(date), d, D.daysInMonth(y, m)]);
}

app.get('/api/daily', requireAuth, ah(async (req, res) => {
  const today = D.todayIn(TZ);
  const date = req.query.date === undefined ? today : dateStr(req.query.date, 'Date');
  const uid = req.user.id;
  if (date <= today) await materializeRoutine(date);
  const other = await pool.query('SELECT id FROM users WHERE id <> $1 ORDER BY id LIMIT 1', [uid]);
  const pid = other.rows[0] ? other.rows[0].id : null;

  const items = await pool.query(
    'SELECT id, user_id AS "userId", day AS date, body AS text, tag, done, tx_id AS "txId", routine_id AS "routineId" FROM daily WHERE day = $1 ORDER BY id', [date]);
  const sum = await pool.query(
    `SELECT user_id, day, COUNT(*)::int AS total, (COUNT(*) FILTER (WHERE done))::int AS done
     FROM daily WHERE day BETWEEN $1 AND $2 GROUP BY user_id, day`, [D.addDays(today, -1100), today]);

  const byUser = new Map();
  for (const r of sum.rows) {
    if (!byUser.has(r.user_id)) byUser.set(r.user_id, new Map());
    byUser.get(r.user_id).set(r.day, r);
  }
  const summarize = (id) => {
    const m = byUser.get(id) || new Map();
    const doneSet = new Set([...m.entries()].filter(([, v]) => v.done > 0).map(([k]) => k));
    const days = [];
    for (let i = 6; i >= 0; i -= 1) {
      const dd = D.addDays(today, -i);
      const v = m.get(dd);
      days.push({ date: dd, status: !v || v.done === 0 ? 'none' : v.done === v.total ? 'done' : 'partly' });
    }
    return { streak: D.streak(doneSet, today), days };
  };
  const mk = (id) => ({ items: items.rows.filter((r) => r.userId === id), ...summarize(id) });
  res.json({ date, today, me: mk(uid), partner: pid ? mk(pid) : null });
}));

app.post('/api/daily', requireAuth, ah(async (req, res) => {
  const b = req.body || {};
  const date = dateStr(b.date, 'Date');
  const body = text(b.text, 'Text', { min: 1, max: 200 });
  const tag = tagOf(b.tag);
  const txId = await linkOf(b.txId, req.user.id);
  const r = await pool.query(
    'INSERT INTO daily (user_id, day, body, tag, done, tx_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
    [req.user.id, date, body, tag, b.done === true, txId]);
  res.json({ id: r.rows[0].id });
}));

app.patch('/api/daily/:id', requireAuth, ah(async (req, res) => {
  const id = idOf(req);
  const b = req.body || {};
  const sets = [];
  const vals = [];
  const add = (col, v) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
  if ('text' in b) add('body', text(b.text, 'Text', { min: 1, max: 200 }));
  if ('tag' in b) add('tag', tagOf(b.tag));
  if ('done' in b) {
    if (typeof b.done !== 'boolean') throw bad('done must be true or false.');
    add('done', b.done);
  }
  if ('txId' in b) add('tx_id', await linkOf(b.txId, req.user.id));
  if (!sets.length) throw bad('Nothing to update.');
  vals.push(id, req.user.id);
  const r = await pool.query(
    `UPDATE daily SET ${sets.join(', ')}, updated_at = now() WHERE id = $${vals.length - 1} AND user_id = $${vals.length} RETURNING id`, vals);
  if (!r.rowCount) throw new HttpError(404, 'Item not found, or it belongs to your partner.');
  res.json({ ok: true });
}));

app.delete('/api/daily/:id', requireAuth, ah(async (req, res) => {
  const r = await pool.query(
    'DELETE FROM daily WHERE id = $1 AND user_id = $2 AND routine_id IS NULL RETURNING id', [idOf(req), req.user.id]);
  if (!r.rowCount) throw new HttpError(404, 'Item not found, it belongs to your partner, or it is a routine item (remove it from your routine instead).');
  res.json({ ok: true });
}));

/* ---------- daily routine (weekly or monthly checklist items) ---------- */
app.post('/api/routine', requireAuth, ah(async (req, res) => {
  const b = req.body || {};
  const body = text(b.text, 'Routine item', { min: 1, max: 200 });
  const tag = tagOf(b.tag);
  const kind = oneOf(b.kind === undefined ? 'weekly' : b.kind, ['weekly', 'monthly'], 'Repeat type');
  let mask = 127;
  let monthDay = null;
  if (kind === 'monthly') {
    monthDay = intIn(b.monthDay, 1, 31, 'Day of month');
  } else {
    if (!Array.isArray(b.days) || !b.days.length || b.days.length > 7) throw bad('Pick at least one day of the week.');
    mask = 0;
    for (const d of b.days) {
      if (!Number.isInteger(d) || d < 0 || d > 6) throw bad('Days must be from 0 (Sunday) to 6 (Saturday).');
      mask |= 1 << d;
    }
  }
  const count = (await pool.query('SELECT COUNT(*)::int AS n FROM routine WHERE user_id = $1', [req.user.id])).rows[0].n;
  if (count >= 30) throw bad('You can have at most 30 routine items.');
  const r = await pool.query(
    'INSERT INTO routine (user_id, body, tag, days, month_day, start_date) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
    [req.user.id, body, tag, mask, monthDay, D.todayIn(TZ)]);
  res.json({ id: r.rows[0].id });
}));

app.patch('/api/routine/:id', requireAuth, ah(async (req, res) => {
  const id = idOf(req);
  if (typeof (req.body || {}).active !== 'boolean') throw bad('active must be true or false.');
  // Resuming restarts from today, so paused days are not back-filled.
  const r = req.body.active
    ? await pool.query('UPDATE routine SET active = true, start_date = $3 WHERE id = $1 AND user_id = $2 RETURNING id',
      [id, req.user.id, D.todayIn(TZ)])
    : await pool.query('UPDATE routine SET active = false WHERE id = $1 AND user_id = $2 RETURNING id', [id, req.user.id]);
  if (!r.rowCount) throw new HttpError(404, 'Routine item not found.');
  res.json({ ok: true });
}));

app.delete('/api/routine/:id', requireAuth, ah(async (req, res) => {
  const r = await pool.query('DELETE FROM routine WHERE id = $1 AND user_id = $2 RETURNING id', [idOf(req), req.user.id]);
  if (!r.rowCount) throw new HttpError(404, 'Routine item not found.');
  res.json({ ok: true });
}));

/* ---------- downloads ---------- */
function csvCell(v) {
  let s = String(v === null || v === undefined ? '' : v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
app.get('/api/export.csv', requireAuth, ah(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT t.id, u.display_name AS person, t.date, t.type, t.category, t.description, t.amount, t.split,
            (t.rec_id IS NOT NULL) AS repeating
     FROM tx t JOIN users u ON u.id = t.user_id ORDER BY t.date, t.id`);
  const head = ['id', 'person', 'date', 'type', 'category', 'description', 'amount_inr', 'split_50_50', 'from_repeating'];
  const lines = [head.join(',')].concat(rows.map((r) =>
    [r.id, r.person, r.date, r.type, r.category, r.description, r.amount, r.split, r.repeating].map(csvCell).join(',')));
  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': 'attachment; filename="Duo-entries.csv"',
  });
  res.send(`\uFEFF${lines.join('\r\n')}\r\n`);
}));

app.get('/api/backup.json', requireAuth, ah(async (req, res) => {
  const q = (sql) => pool.query(sql).then((r) => r.rows);
  const backup = {
    app: 'Duo', schemaVersion: 4, exportedAt: new Date().toISOString(),
    users: (await q('SELECT id, username, display_name, opening_balance, monthly_budget FROM users ORDER BY id')).map(pub),
    transactions: await q('SELECT id, user_id AS "userId", type, amount, category, description, date, split, rec_id AS "recId", rec_month AS "recMonth" FROM tx ORDER BY date, id'),
    repeating: await q('SELECT id, user_id AS "userId", type, amount, category, description, day, start_month AS "startMonth", split, active, resume_from AS "resumeFrom", last_posted_month AS "lastPostedMonth" FROM rec ORDER BY id'),
    goal: (await q('SELECT title, target FROM goal WHERE id = 1'))[0],
    routines: await q('SELECT id, user_id AS "userId", body AS text, tag, days, month_day AS "monthDay", active, start_date AS "startDate" FROM routine ORDER BY id'),
    daily: await q('SELECT id, user_id AS "userId", day AS date, body AS text, tag, done, tx_id AS "txId", routine_id AS "routineId" FROM daily ORDER BY day, id'),
    calendar: await q(`SELECT ${CAL_COLS} FROM cal_event ORDER BY day, id`),
  };
  res.set('Content-Disposition', `attachment; filename="Duo-backup-${D.todayIn(TZ)}.json"`);
  res.type('json').send(JSON.stringify(backup, null, 2));
}));

/* ---------- shared calendar: events, exams, to-dos, birthdays, our days, completed things ---------- */
const CAL_COLS = `id, user_id AS "userId", for_user AS "forUser", kind, title, note, day AS date,
  end_day AS "endDate", start_time AS "time", done`;
// Calendar dates allow older years than the money dates do, so birthdays and anniversaries work.
function calDate(v, field) {
  const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v) : null;
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (y >= 1900 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate()) return v;
  }
  throw bad(`${field} must be a valid date (YYYY-MM-DD).`);
}
const timeOf = (v) => {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw bad('Time must look like 14:30.');
  return v;
};
async function calForUser(v) {
  if (v === undefined || v === null || v === '') return null;
  const id = Number(v);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw bad('Person is not valid.');
  const { rowCount } = await pool.query('SELECT 1 FROM users WHERE id = $1', [id]);
  if (!rowCount) throw bad('Person not found.');
  return id;
}

app.get('/api/calendar', requireAuth, ah(async (req, res) => {
  const thisYear = Number(D.todayIn(TZ).slice(0, 4));
  let year = thisYear;
  if (req.query.year !== undefined) {
    year = Number(req.query.year);
    if (!Number.isInteger(year) || year < 1970 || year > 2100) throw bad('Year is not valid.');
  }
  const { rows } = await pool.query(`SELECT ${CAL_COLS} FROM cal_event ORDER BY day, id LIMIT ${CAL_MAX}`);
  res.json({ year, events: rows, holidays: holidaysForYear(year) });
}));

app.post('/api/calendar', requireAuth, ah(async (req, res) => {
  const b = req.body || {};
  const kind = oneOf(b.kind, CAL_KINDS, 'Type');
  const day = calDate(b.date, 'Date');
  const forUser = kind === 'birthday' ? await calForUser(b.forUser) : null;
  let title = text(b.title, 'Title', { max: 80 });
  if (!title) {
    if (CAL_DEFAULT_TITLE[kind]) title = CAL_DEFAULT_TITLE[kind];
    else if (kind === 'birthday' && forUser) {
      const u = await pool.query('SELECT display_name FROM users WHERE id = $1', [forUser]);
      title = `${u.rows[0].display_name}'s birthday`;
    } else throw bad('Title is required.');
  }
  const note = text(b.note, 'Note', { max: 200 });
  let endDay = null;
  if (CAL_RANGE.includes(kind) && b.endDate) {
    endDay = calDate(b.endDate, 'End date');
    if (endDay < day) throw bad('End date cannot be before the start date.');
    if (endDay === day) endDay = null;
  }
  const time = CAL_TIMED.includes(kind) ? timeOf(b.time) : null;
  const done = kind === 'todo' && b.done === true;

  if (kind === 'met') {
    const dup = await pool.query("SELECT 1 FROM cal_event WHERE kind = 'met' AND day = $1", [day]);
    if (dup.rowCount) throw bad('You already recorded meeting on that date.');
  }
  const count = await pool.query('SELECT COUNT(*)::int AS n FROM cal_event');
  const vals = [req.user.id, forUser, kind, title, note, day, endDay, time, done];
  const insert = 'INSERT INTO cal_event (user_id, for_user, kind, title, note, day, end_day, start_time, done) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)';
  const set = 'user_id = EXCLUDED.user_id, title = EXCLUDED.title, note = EXCLUDED.note, day = EXCLUDED.day, updated_at = now()';
  let sql;
  if (CAL_ONE_ONLY.includes(kind)) sql = `${insert} ON CONFLICT (kind) WHERE kind = 'committed' DO UPDATE SET ${set} RETURNING id`;
  else if (kind === 'birthday' && forUser) sql = `${insert} ON CONFLICT (for_user) WHERE kind = 'birthday' AND for_user IS NOT NULL DO UPDATE SET ${set} RETURNING id`;
  else {
    if (count.rows[0].n >= CAL_MAX) throw bad('The calendar is full. Delete some old items first.');
    sql = `${insert} RETURNING id`;
  }
  const r = await pool.query(sql, vals);
  res.json({ id: r.rows[0].id });
}));

app.patch('/api/calendar/:id', requireAuth, ah(async (req, res) => {
  const id = idOf(req);
  const b = req.body || {};
  const cur = await pool.query('SELECT kind, day, end_day AS "endDay" FROM cal_event WHERE id = $1', [id]);
  if (!cur.rows[0]) throw new HttpError(404, 'Item not found.');
  const { kind } = cur.rows[0];
  const sets = [];
  const vals = [];
  const add = (col, v) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
  const day = 'date' in b ? calDate(b.date, 'Date') : cur.rows[0].day;
  if ('title' in b) add('title', text(b.title, 'Title', { min: 1, max: 80 }));
  if ('note' in b) add('note', text(b.note, 'Note', { max: 200 }));
  if ('date' in b) add('day', day);
  if ('endDate' in b || 'date' in b) {
    let endDay = 'endDate' in b ? (b.endDate ? calDate(b.endDate, 'End date') : null) : cur.rows[0].endDay;
    if (!CAL_RANGE.includes(kind)) endDay = null;
    if (endDay && endDay < day) throw bad('End date cannot be before the start date.');
    if (endDay === day) endDay = null;
    add('end_day', endDay);
  }
  if ('time' in b) add('start_time', CAL_TIMED.includes(kind) ? timeOf(b.time) : null);
  if ('done' in b) {
    if (typeof b.done !== 'boolean') throw bad('done must be true or false.');
    if (kind !== 'todo') throw bad('Only to-dos can be ticked off.');
    add('done', b.done);
  }
  if (!sets.length) throw bad('Nothing to update.');
  vals.push(id);
  await pool.query(`UPDATE cal_event SET ${sets.join(', ')}, updated_at = now() WHERE id = $${vals.length}`, vals);
  res.json({ ok: true });
}));

app.delete('/api/calendar/:id', requireAuth, ah(async (req, res) => {
  const r = await pool.query('DELETE FROM cal_event WHERE id = $1 RETURNING id', [idOf(req)]);
  if (!r.rowCount) throw new HttpError(404, 'Item not found.');
  res.json({ ok: true });
}));

/* ---------- static files, 404, errors ---------- */
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request too large.' });
  console.error(err);
  return res.status(500).json({ error: 'Something went wrong on the server.' });
});

initDb()
  .then(() => {
    const server = app.listen(PORT, () => console.log(`Duo listening on port ${PORT}`));
    process.on('SIGTERM', () => server.close(() => pool.end()));
  })
.catch((e) => {
  console.error('Startup failed:', e);
  console.error(e?.stack);
  process.exit(1);
});