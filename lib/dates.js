'use strict';

const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
const pad = (n) => String(n).padStart(2, '0');

// month is 1-12
function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function isValidMonth(s) {
  if (typeof s !== 'string') return false;
  const m = /^(\d{4})-(\d{2})$/.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  return y >= MIN_YEAR && y <= MAX_YEAR && mo >= 1 && mo <= 12;
}

function isValidDate(s) {
  if (typeof s !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < MIN_YEAR || y > MAX_YEAR || mo < 1 || mo > 12) return false;
  return d >= 1 && d <= daysInMonth(y, mo);
}

// Day 31 becomes the last day of shorter months.
function dueDate(month, day) {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${pad(Math.min(day, daysInMonth(y, m)))}`;
}

function nextMonth(month) {
  let [y, m] = month.split('-').map(Number);
  m += 1;
  if (m > 12) { m = 1; y += 1; }
  return `${y}-${pad(m)}`;
}

function prevMonth(month) {
  let [y, m] = month.split('-').map(Number);
  m -= 1;
  if (m < 1) { m = 12; y -= 1; }
  return `${y}-${pad(m)}`;
}

function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
const prevDay = (date) => addDays(date, -1);

// 0 = Sunday ... 6 = Saturday
function weekday(date) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function todayIn(tz, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/**
 * Which repeating-entry months are due to be posted right now?
 * - never before startMonth
 * - never before resumeFrom (so resuming does not back-fill paused months)
 * - never at or before lastPostedMonth (so deleted entries are not re-posted)
 * - a month is due once its (clamped) due date is today or earlier
 */
function dueEntries({ startMonth, resumeFrom = null, lastPostedMonth = null, day, today }) {
  let m = startMonth;
  if (resumeFrom && resumeFrom > m) m = resumeFrom;
  if (lastPostedMonth) {
    const n = nextMonth(lastPostedMonth);
    if (n > m) m = n;
  }
  const out = [];
  const current = today.slice(0, 7);
  for (let i = 0; i < 1300 && m <= current; i += 1, m = nextMonth(m)) {
    const date = dueDate(m, day);
    if (date > today) break;
    out.push({ month: m, date });
  }
  return out;
}

/**
 * Days in a row with at least one done item. If today has none yet,
 * counting starts from yesterday so the streak is not 0 every morning.
 */
function streak(doneDates, today) {
  let d = doneDates.has(today) ? today : prevDay(today);
  let n = 0;
  while (n < 5000 && doneDates.has(d)) { n += 1; d = prevDay(d); }
  return n;
}

module.exports = {
  daysInMonth, isValidMonth, isValidDate, dueDate, nextMonth, prevMonth,
  addDays, prevDay, todayIn, dueEntries, streak, weekday,
};