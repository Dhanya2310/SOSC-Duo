/* Pure calendar helpers (no DOM). Loaded in the browser as window.DLCal and testable in Node.
   Dates are always plain 'YYYY-MM-DD' strings, so there are no timezone shifts. */
(() => {
  'use strict';
  const YEARLY = ['birthday', 'committed']; // repeat every year (Met days are one-off records)
  const ORDER = ['holiday', 'birthday', 'met', 'committed', 'exam', 'test', 'event', 'todo', 'milestone'];
  const pad = (n) => String(n).padStart(2, '0');
  const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return { y, m, d }; };
  const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const addDays = (s, n) => { const { y, m, d } = parse(s); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
  const diffDays = (a, b) => { const p = parse(a); const q = parse(b); return Math.round((Date.UTC(q.y, q.m - 1, q.d) - Date.UTC(p.y, p.m - 1, p.d)) / 86400000); };

  // The date a yearly item lands on in year y (29 Feb becomes 28 Feb in common years).
  function yearlyOn(ev, y) {
    const { m, d } = parse(ev.date);
    return ymd(y, m, m === 2 && d === 29 && !isLeap(y) ? 28 : d);
  }

  function occursOn(ev, date) {
    if (YEARLY.includes(ev.kind)) {
      const y = Number(date.slice(0, 4));
      return y >= Number(ev.date.slice(0, 4)) && yearlyOn(ev, y) === date;
    }
    return date >= ev.date && date <= (ev.endDate || ev.date);
  }

  // 42 dates (6 weeks, Sunday first) that fill the month grid.
  function gridDates(month) {
    const [y, m] = month.split('-').map(Number);
    const first = ymd(y, m, 1);
    const dow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const start = addDays(first, -dow);
    return Array.from({ length: 42 }, (_, i) => addDays(start, i));
  }

  const rank = (it) => { const i = ORDER.indexOf(it.kind); return i < 0 ? 99 : i; };
  // Everything on one date: built-in holidays + saved items. holidays = { '2026': [{date,name}] }.
  function itemsOn(date, events, holidays) {
    const out = [];
    for (const h of holidays[date.slice(0, 4)] || []) {
      if (h.date === date) out.push({ id: null, kind: 'holiday', title: h.name, builtin: true, date });
    }
    for (const e of events) if (occursOn(e, date)) out.push(e);
    return out.sort((a, b) => (rank(a) - rank(b)) || String(a.time || '99').localeCompare(String(b.time || '99')) || ((a.id || 0) - (b.id || 0)));
  }

  // Whole years / months / days from start up to today (null if start is in the future).
  // Month steps that overshoot a short month are clamped to its last day (31 Jan + 1 month = 28 Feb).
  function since(start, today) {
    const a = parse(start);
    const b = parse(today);
    const anchorOf = (k) => {
      const t = a.m - 1 + k;
      const yy = a.y + Math.floor(t / 12);
      const mm = (((t % 12) + 12) % 12) + 1;
      return ymd(yy, mm, Math.min(a.d, dim(yy, mm)));
    };
    let months = (b.y - a.y) * 12 + (b.m - a.m);
    if (anchorOf(months) > today) months -= 1;
    if (months < 0) return null;
    return { y: Math.floor(months / 12), m: months % 12, d: diffDays(anchorOf(months), today) };
  }

  // Next time a yearly item falls on or after today.
  function nextYearly(ev, today) {
    const ty = Number(today.slice(0, 4));
    const sy = Number(ev.date.slice(0, 4));
    let y = Math.max(ty, sy);
    let date = yearlyOn(ev, y);
    if (date < today) { y += 1; date = yearlyOn(ev, y); }
    return { date, days: diffDays(today, date), n: y - sy };
  }

  // What is coming up in the next `span` days (done to-dos and completed things are skipped).
  function upcoming(events, holidays, today, span) {
    const out = [];
    const seen = new Set(); // a multi-day item is listed once, on its first day in the window
    for (let i = 0; i < span; i += 1) {
      const date = addDays(today, i);
      for (const it of itemsOn(date, events, holidays)) {
        if (it.kind === 'milestone' || it.kind === 'met' || (it.kind === 'todo' && it.done)) continue;
        if (it.id && it.endDate) { if (seen.has(it.id)) continue; seen.add(it.id); }
        out.push({ date, days: i, item: it });
      }
    }
    return out;
  }

  const api = { YEARLY, ORDER, parse, ymd, dim, addDays, diffDays, yearlyOn, occursOn, gridDates, itemsOn, since, nextYearly, upcoming };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.DLCal = api;
})();
