(() => {
  'use strict';
  const ic = window.DLI.svg;
  const C = window.DLC;

  /* ---------- helpers ---------- */
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = C.esc;
  const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
  const inr0 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
  const fmt = (n) => inr.format(Math.round(n * 100) / 100);
  // Whole rupees when there are no paise, so big numbers stay clean.
  const money = (n) => { const r = Math.round(n * 100) / 100; return Number.isInteger(r) ? inr0.format(r) : inr.format(r); };
  const pc = (n) => `${Math.round(n * 10) / 10}%`;
  const num = (v) => Number(v);
  const pad = (n) => String(n).padStart(2, '0');
  const nextM = (m) => { let [y, mo] = m.split('-').map(Number); mo += 1; if (mo > 12) { mo = 1; y += 1; } return `${y}-${pad(mo)}`; };
  const prevM = (m) => { let [y, mo] = m.split('-').map(Number); mo -= 1; if (mo < 1) { mo = 12; y -= 1; } return `${y}-${pad(mo)}`; };
  const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
  const monthLabel = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const monthShort = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short' });
  const dateLabel = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const longDate = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const vals = (f) => Object.fromEntries(new FormData(f));
  const initial = (u) => esc(((u && u.displayName) || '?').trim().charAt(0).toUpperCase());

  // Only touch the page when the HTML really changed, so the 15-second refresh
  // does not restart animations or reset what you are doing.
  const htmlCache = new WeakMap();
  function setHtml(el, html) {
    if (htmlCache.get(el) !== html) { el.innerHTML = html; htmlCache.set(el, html); return true; }
    return false;
  }
  // Replays the page entrance animation.
  function playEnter(el) {
    el.classList.remove('enter');
    void el.offsetWidth; // restart the CSS animation
    el.classList.add('enter');
  }

  const TABS = ['dashboard', 'me', 'partner', 'compare', 'daily', 'calendar', 'goals', 'reports', 'settings'];
  const MONTH_TABS = ['dashboard', 'me', 'partner', 'compare', 'reports'];
  const RANGE_N = { '1M': 1, '3M': 3, '6M': 6, '1Y': 12 };
  const CAT_ICON = {
    'Food & canteen': 'utensils', Travel: 'plane', 'Hostel & rent': 'home', 'Books & stationery': 'book',
    'Recharge & data': 'phone', Entertainment: 'play', Shopping: 'bag', Health: 'heart', 'College fees': 'cap',
    Gifts: 'gift', Gift: 'gift', 'Shared goal': 'target', 'Settle up': 'swap', Other: 'dots',
    'Pocket money': 'wallet', Scholarship: 'cap', 'Part-time': 'briefcase',
  };
  const catIcon = (c) => ic(CAT_ICON[c] || 'receipt');
  const LOGO = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="12" r="5.5"/><circle cx="15" cy="12" r="5.5" stroke-opacity=".55"/></svg>';

  const S = {
    data: null, daily: null, tab: 'dashboard', month: null, dailyDate: null,
    cal: { events: [], holidays: {} }, calMonth: null, calSel: null, calEdit: null, slot: null,
    q: { me: '', partner: '' }, cat: { me: '', partner: '' },
    confirm: null, editDaily: null, goalEdit: false,
    range: '1M', rp: { person: 'all', cat: '' }, dCat: '', gq: '',
    countNext: true, signupOpen: false, resetOpen: false, userCount: 0, busy: false, poll: null, settingsFilled: false,
  };

  let toastTimer;
  function toast(msg, isBad) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = isBad ? 'show bad' : 'show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = ''; }, 3500);
  }

  async function api(path, opts = {}) {
    const o = { method: opts.method || 'GET', headers: { 'X-Requested-With': 'duo' }, credentials: 'same-origin' };
    if (opts.body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(opts.body); }
    const r = await fetch(path, o);
    let j = null;
    try { j = await r.json(); } catch { /* no body */ }
    if (r.status === 401 && !path.startsWith('/api/login')) { showAuth(); throw new Error('Please log in.'); }
    if (!r.ok) throw new Error((j && j.error) || 'Request failed.');
    return j;
  }

  /* ---------- derived data (business logic unchanged) ---------- */
  const user = (id) => S.data.users.find((u) => u.id === id);
  const partner = () => S.data.users.find((u) => u.id !== S.data.me) || null;
  const isTransfer = (t) => t.category === 'Settle up'; // money moving between the two of you, not household spending

  function stats(u, month) {
    const start = `${month}-01`;
    const end = `${nextM(month)}-01`;
    let startBal = num(u.openingBalance);
    let income = 0;
    let spent = 0;
    const byCat = {};
    for (const t of S.data.tx) {
      if (t.userId !== u.id) continue;
      const a = num(t.amount);
      if (t.date < start) startBal += t.type === 'income' ? a : -a;
      else if (t.date < end) {
        if (t.type === 'income') income += a;
        else { spent += a; byCat[t.category] = (byCat[t.category] || 0) + a; }
      }
    }
    return {
      start: startBal, income, spent, byCat, closing: startBal + income - spent, saved: income - spent,
      rate: income > 0 ? ((income - spent) / income) * 100 : null,
      budget: u.monthlyBudget === null ? null : num(u.monthlyBudget),
    };
  }

  // paise; > 0 means partner owes me, < 0 means I owe partner
  function splitDetail() {
    const me = S.data.me;
    let seMe = 0; let seP = 0; let siMe = 0; let sxMe = 0;
    for (const t of S.data.tx) {
      const c = Math.round(num(t.amount) * 100);
      if (t.split && t.type === 'expense') { if (t.userId === me) seMe += c; else seP += c; }
      if (t.category === 'Settle up' && t.userId === me) { if (t.type === 'income') siMe += c; else sxMe += c; }
    }
    return { seMe, seP, net: Math.round((seMe - seP) / 2) - siMe + sxMe };
  }
  const splitBalance = () => splitDetail().net;

  function goalTotals() {
    const t = {};
    for (const x of S.data.tx) if (x.type === 'expense' && x.category === 'Shared goal') t[x.userId] = (t[x.userId] || 0) + num(x.amount);
    return t;
  }

  const monthsBack = (end, n) => { const a = []; let m = end; for (let i = 0; i < n; i += 1) { a.unshift(m); m = prevM(m); } return a; };
  const periodMonths = () => monthsBack(S.month, RANGE_N[S.range]);
  const periodLabel = () => { const ms = periodMonths(); return ms.length === 1 ? monthLabel(ms[0]) : `${monthShort(ms[0])} ${ms[0].slice(0, 4)} – ${monthLabel(ms[ms.length - 1])}`; };

  function householdMonth(month) {
    let income = 0; let spent = 0;
    for (const t of S.data.tx) {
      if (isTransfer(t) || t.date.slice(0, 7) !== month) continue;
      if (t.type === 'income') income += num(t.amount); else spent += num(t.amount);
    }
    return { income, spent };
  }
  const change = (cur, prev) => (prev > 0 ? ((cur - prev) / prev) * 100 : null);
  function chip(v, goodWhenUp, title) {
    if (v === null || !Number.isFinite(v)) return '';
    const up = v >= 0;
    const good = up === goodWhenUp;
    return `<span class="chg${good ? '' : ' neg'}" title="${esc(title)}">${ic(up ? 'trendUp' : 'trendDown')}${up ? '+' : ''}${Math.round(v * 10) / 10}%</span>`;
  }
  const rel = (d) => (d === S.data.today ? 'Today' : d === addDays(S.data.today, -1) ? 'Yesterday' : dateLabel(d));

  /* ---------- chart data ---------- */
  function spendPoints() {
    const rows = S.data.tx.filter((t) => t.type === 'expense' && !isTransfer(t));
    if (S.range === '1M') {
      const [y, mo] = S.month.split('-').map(Number);
      const dim = new Date(y, mo, 0).getDate();
      const last = S.month === S.data.month ? Number(S.data.today.slice(8, 10)) : dim;
      const sums = Array(dim + 1).fill(0);
      for (const t of rows) if (t.date.slice(0, 7) === S.month) sums[Number(t.date.slice(8, 10))] += num(t.amount);
      return Array.from({ length: last }, (_, i) => ({ label: String(i + 1), value: sums[i + 1], tip: `${i + 1} ${monthShort(S.month)} ${y}\n${C.rupees(sums[i + 1])}` }));
    }
    return periodMonths().map((m) => {
      const v = rows.reduce((s, t) => s + (t.date.slice(0, 7) === m ? num(t.amount) : 0), 0);
      return { label: monthShort(m), value: v, tip: `${monthLabel(m)}\n${C.rupees(v)}` };
    });
  }

  function flowGroups() {
    const rows = S.data.tx.filter((t) => !isTransfer(t));
    const sum = (list, type) => list.reduce((s, t) => s + (t.type === type ? num(t.amount) : 0), 0);
    const mk = (label, list, name) => {
      const inc = sum(list, 'income'); const exp = sum(list, 'expense');
      return { label, tip: `${name}\nIncome ${C.rupees(inc)}\nExpenses ${C.rupees(exp)}`, bars: [{ value: inc, cls: 'inc' }, { value: exp, cls: 'exp' }] };
    };
    if (S.range === '1M') {
      const [y, mo] = S.month.split('-').map(Number);
      const dim = new Date(y, mo, 0).getDate();
      const cuts = [[1, 7], [8, 14], [15, 21], [22, 28], [29, dim]].filter(([a]) => a <= dim);
      return cuts.map(([a, b]) => mk(`${a}–${b}`, rows.filter((t) => t.date.slice(0, 7) === S.month && Number(t.date.slice(8, 10)) >= a && Number(t.date.slice(8, 10)) <= b), `${a}–${b} ${monthShort(S.month)}`));
    }
    return periodMonths().map((m) => mk(monthShort(m), rows.filter((t) => t.date.slice(0, 7) === m), monthLabel(m)));
  }

  function catTotals() {
    const set = new Set(periodMonths());
    const by = {};
    let total = 0;
    for (const t of S.data.tx) {
      if (t.type !== 'expense' || isTransfer(t) || !set.has(t.date.slice(0, 7))) continue;
      by[t.category] = (by[t.category] || 0) + num(t.amount);
      total += num(t.amount);
    }
    return { rows: Object.entries(by).sort((a, b) => b[1] - a[1]), total };
  }
  function catSlices() {
    const { rows, total } = catTotals();
    const top = rows.slice(0, 5).map(([label, value]) => ({ label, value }));
    const rest = rows.slice(5).reduce((s, [, v]) => s + v, 0);
    if (rest > 0) top.push({ label: 'Others', value: rest });
    return {
      total,
      slices: top.map((x, i) => ({ ...x, color: `var(--c${i + 1})`, pct: pc((x.value / total) * 100), tip: `${x.label}\n${C.rupees(x.value)} · ${pc((x.value / total) * 100)}` })),
    };
  }

  /* ---------- HTML builders ---------- */
  const stat = (label, value, cls = '', icon = '') => `<div class="stat"><div class="muted small">${icon ? ic(icon) : ''}${label}</div><div class="big ${cls}" data-count="${value}">${money(value)}</div></div>`;
  const rangeTabs = () => `<div class="range" role="group" aria-label="Time range">${Object.keys(RANGE_N).map((k) => `<button type="button" data-action="range" data-id="${k}" class="${S.range === k ? 'on' : ''}" aria-pressed="${S.range === k}">${k}</button>`).join('')}</div>`;

  function catRows(s) {
    const rows = Object.entries(s.byCat).sort((a, b) => b[1] - a[1]);
    if (!rows.length) return '<p class="muted">No spending this month.</p>';
    return rows.map(([c, a]) => {
      const p = (a / s.spent) * 100;
      return `<div class="catrow"><div class="between"><span class="cn">${catIcon(c)}${esc(c)}</span><span class="num">${fmt(a)} · ${pc(p)}</span></div><div class="bar thin"><span style="width:${p}%"></span></div></div>`;
    }).join('');
  }

  function summaryHtml(u, mode) {
    const s = stats(u, S.month);
    let h = `<div class="card"><div class="acct-h"><span class="av lg ${mode === 'me' ? '' : 'pt'}">${initial(u)}</span><div><h2>${esc(u.displayName)}${mode === 'me' ? ' (you)' : ''}</h2><span class="muted small">${esc(monthLabel(S.month))}</span></div></div>`;
    h += `<div class="stats">${stat('Starting balance', s.start, '', 'wallet')}${stat('Income', s.income, 'good', 'trendUp')}${stat('Total spending', s.spent, '', 'trendDown')}${stat('Closing balance', s.closing, s.closing < 0 ? 'bad' : '', 'receipt')}</div>`;
    if (s.budget) {
      const p = (s.spent / s.budget) * 100;
      h += `<div class="budget"><div class="between"><span>Budget</span><span class="num">${fmt(s.spent)} of ${fmt(s.budget)} (${pc(p)})</span></div><div class="bar" style="margin-top:8px"><span class="${p > 100 ? 'over' : ''}" style="width:${Math.min(100, p)}%"></span></div>${p > 100 ? `<p class="bad small" style="margin-top:8px">Over budget by ${fmt(s.spent - s.budget)}</p>` : ''}</div>`;
    } else if (mode === 'me') {
      h += '<p class="muted small" style="margin-top:16px">No monthly budget set. You can add one under Settings.</p>';
    }
    return `${h}<h3>Spending by category</h3>${catRows(s)}</div>`;
  }

  function delBtn(kind, id) {
    if (S.confirm === `${kind}:${id}`) {
      return `<span class="confirm"><button type="button" class="btn small danger" data-action="del-yes" data-kind="${kind}" data-id="${id}">Delete</button><button type="button" class="btn small" data-action="del-no">Keep</button></span>`;
    }
    return `<button type="button" class="btn small ghost" data-action="del-ask" data-kind="${kind}" data-id="${id}" aria-label="Delete">${ic('trash')}</button>`;
  }

  function txRow(t, { who = true, del = false, badges = true } = {}) {
    const mine = t.userId === S.data.me;
    const u = user(t.userId);
    const tag = badges ? `${t.split ? ' <span class="badge acc">split</span>' : ''}${t.recId ? ' <span class="badge">repeat</span>' : ''}` : '';
    return `<li class="tx ${t.type}"><span class="cic ${t.type}">${catIcon(t.category)}</span><div class="tx-m"><div class="tx-t">${esc(t.description || t.category)}${tag}</div><div class="tx-s">${esc(t.category)} · ${esc(rel(t.date))}</div></div>${who ? `<span class="who ${mine ? '' : 'pt'}"><i>${initial(u)}</i>${mine ? 'You' : esc(u ? u.displayName : '')}</span>` : ''}<div class="amt ${t.type}">${t.type === 'income' ? '+' : '−'}${fmt(num(t.amount))}</div>${del ? delBtn('tx', t.id) : ''}</li>`;
  }

  function listHtml(u, mode) {
    const start = `${S.month}-01`;
    const end = `${nextM(S.month)}-01`;
    const q = S.q[mode].trim().toLowerCase();
    const cat = S.cat[mode];
    const rows = S.data.tx.filter((t) => t.userId === u.id && t.date >= start && t.date < end
      && (!cat || t.category === cat) && (!q || `${t.description} ${t.category}`.toLowerCase().includes(q)));
    if (!rows.length) return '<p class="muted">No entries found.</p>';
    return `<ul class="list">${rows.map((t) => txRow(t, { who: false, del: mode === 'me' })).join('')}</ul>`;
  }

  function recHtml(u, mode) {
    const rows = S.data.rec.filter((r) => r.userId === u.id);
    if (!rows.length) return '<p class="muted">No repeating entries.</p>';
    return `<ul class="list">${rows.map((r) => `<li class="item"><span class="cic ${r.type}">${ic('repeat')}</span><div class="grow"><div><strong>${esc(r.category)}</strong> <span class="badge">${esc(r.type)}</span>${r.split ? ' <span class="badge acc">split</span>' : ''}${r.active ? '' : ' <span class="badge warn">paused</span>'}</div><div class="muted small">${esc(r.description)}${r.description ? ' · ' : ''}day ${r.day} of every month, from ${esc(monthLabel(r.startMonth))}</div></div><div class="amt ${r.type}">${fmt(num(r.amount))}</div>${mode === 'me' ? `<button type="button" class="btn small" data-action="rec-toggle" data-id="${r.id}" data-active="${r.active ? 0 : 1}">${r.active ? 'Pause' : 'Resume'}</button>${delBtn('rec', r.id)}` : ''}</li>`).join('')}</ul>`;
  }

  /* who owes whom */
  function owesHtml() {
    const p = partner();
    const me = user(S.data.me);
    if (!p) return `<div class="card"><div class="card-h"><h2>${ic('scale')}Who Owes Whom?</h2></div><div class="empty-state"><span class="cic">${ic('users')}</span><p>Your partner has not created an account yet. Split bills and comparisons appear once they do.</p></div></div>`;
    const d = splitDetail();
    const c = d.net;
    const row = (u, mode, paid, gets) => {
      let amt; let cls; let sub;
      if (gets > 0) { amt = `+${fmt(gets / 100)}`; cls = 'good'; sub = 'gets back'; } else if (gets < 0) { amt = fmt(-gets / 100); cls = 'bad'; sub = 'owes'; } else { amt = fmt(0); cls = 'muted'; sub = 'settled'; }
      return `<div class="owes-row"><span class="av lg ${mode}">${initial(u)}</span><div class="grow"><b>${mode === '' ? 'You' : esc(u.displayName)}</b><small>Paid ${money(paid / 100)} in split bills</small></div><div class="owes-amt ${cls}">${amt}<small>${sub}</small></div></div>`;
    };
    let h = `<div class="card"><div class="card-h"><h2>${ic('scale')}Who Owes Whom?</h2></div>${row(me, '', d.seMe, c)}${row(p, 'pt', d.seP, -c)}`;
    if (c === 0) h += `<div class="owes-net ok">${ic('check')}<span>You and ${esc(p.displayName)} are all settled up.</span></div>`;
    else h += `<div class="owes-net">${ic('swap')}<span><strong>Net balance:</strong> ${c > 0 ? `${esc(p.displayName)} owes you ${fmt(c / 100)}` : `You owe ${esc(p.displayName)} ${fmt(-c / 100)}`}</span></div><button class="btn outline block" data-action="prefill-settle">Settle Up ${ic('arrowRight')}</button>`;
    return `${h}<p class="muted small settle-note">To settle up, the person paying adds an expense and the other adds income, both in the "Settle up" category.</p></div>`;
  }
  const sharedHtml = owesHtml;

  /* goals */
  function goalArt(title, sub) {
    return `<div class="goal-art"><svg viewBox="0 0 300 130" preserveAspectRatio="xMaxYMid slice" aria-hidden="true"><circle class="ring2" cx="245" cy="60" r="105" stroke-width="1.5"/><circle class="ring" cx="245" cy="60" r="78" stroke-width="1.5"/><circle class="ring" cx="245" cy="60" r="52" stroke-width="2"/><circle class="core" cx="245" cy="60" r="10"/></svg><div class="goal-cap"><b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div></div>`;
  }
  function goalNumbers() {
    const g = S.data.goal;
    const target = num(g.target);
    const p = partner();
    const t = goalTotals();
    const mine = t[S.data.me] || 0;
    const theirs = p ? (t[p.id] || 0) : 0;
    const total = mine + theirs;
    return { g, target, p, mine, theirs, total, pct: target ? Math.min(100, (total / target) * 100) : 0, pm: target ? Math.min(100, (mine / target) * 100) : 0 };
  }
  function goalCardHtml() {
    const n = goalNumbers();
    const head = `<div class="card-h"><h2>${ic('target')}Savings Goal</h2>${n.g.title ? '<button class="link-more" data-tab="goals">View Goal ' + ic('arrowRight') + '</button>' : ''}</div>`;
    if (!n.g.title) return `<div class="card">${head}<div class="empty-state"><span class="cic">${ic('target')}</span><p>No goal yet. Pick something to save for together.</p><button class="btn primary" data-action="goal-new">${ic('plus')}Add Goal</button></div></div>`;
    return `<div class="card goal-mini">${head}${goalArt(n.g.title, `${pc(n.pct)} of the way there`)}<div class="goal-nums"><b data-count="${n.total}">${money(n.total)}</b><span>of ${money(n.target)}</span><span class="goal-pct">${pc(n.pct)}</span></div><div class="bar"><span class="${n.pct >= 100 ? 'full' : ''}" style="width:${n.pct}%"></span></div></div>`;
  }
  function goalsHtml() {
    const n = goalNumbers();
    if (S.goalEdit) {
      return `<div class="card"><h2>${n.g.title ? 'Edit goal' : 'Set a shared goal'}</h2><form id="goalForm"><div class="grid2"><label>Title<input name="title" maxlength="60" value="${esc(n.g.title)}" required placeholder="e.g. Trip to Goa"></label><label>Target (₹)<input name="goalTarget" inputmode="decimal" value="${n.target ? n.target : ''}" required placeholder="0.00"></label></div><div class="row"><button class="btn primary" type="submit">Save goal</button><button class="btn" type="button" data-action="goal-cancel">Cancel</button></div></form></div>`;
    }
    if (!n.g.title) return `<div class="card"><div class="empty-state"><span class="cic">${ic('target')}</span><h2 style="margin:0">No goal yet</h2><p>Pick something to save for together, like a trip, a gadget or a deposit.</p><button class="btn primary" data-action="goal-edit">${ic('plus')}Add Goal</button></div></div>`;
    const left = Math.max(0, n.target - n.total);
    const pp = n.target ? Math.min(100 - n.pm, (n.theirs / n.target) * 100) : 0;
    return `<div class="card goal-hero">${goalArt(n.g.title, n.pct >= 100 ? 'Goal reached!' : `${fmt(left)} to go`)}<div class="goal-stack"><div><span class="muted small">Saved so far</span><div class="goal-big" data-count="${n.total}">${money(n.total)}</div><span class="muted">of ${money(n.target)} target</span></div><div><div class="between small" style="margin-bottom:8px"><span class="goal-pct">${pc(n.pct)} complete</span><span class="muted">${n.pct >= 100 ? 'Reached' : `${fmt(left)} remaining`}</span></div><div class="bar"><span class="me" style="width:${n.pm}%"></span><span class="pt" style="width:${pp}%"></span></div></div><div class="contrib"><div><span class="small muted"><span class="sw me"></span>You</span><b>${fmt(n.mine)}</b></div><div><span class="small muted"><span class="sw pt"></span>${esc(n.p ? n.p.displayName : 'Partner')}</span><b>${fmt(n.theirs)}</b></div></div><div class="row"><button class="btn primary" data-action="qa" data-id="contribute">${ic('plus')}Add contribution</button><button class="btn" data-action="goal-edit">${ic('pencil')}Edit goal</button></div><p class="muted small" style="margin:0">Contributions are expenses in the "Shared goal" category.</p></div></div>`;
  }

  /* dashboard */
  function greeting() {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  }
  function kpiHtml(cls, icon, label, value, sub, chg) {
    return `<div class="card kpi lift"><span class="kpi-ic ${cls}">${ic(icon, '')}</span><div class="kpi-b"><div class="kpi-l">${label}</div><div class="kpi-row"><div class="kpi-v" data-count="${value}">${money(value)}</div>${chg}</div><div class="kpi-sub">${sub}</div></div></div>`;
  }
  // Light-theme hero (hidden in dark theme by CSS): headline plus a glass "Total Spent" card.
  function heroHtml(me, p, a, b, hh, hhPrev) {
    const months = monthsBack(S.month, 5).map((m) => ({ m, v: householdMonth(m).spent }));
    const max = Math.max(...months.map((x) => x.v), 1);
    const bars = months.map((x, i) => `<span class="hb${i === months.length - 1 ? ' now' : ''}" style="height:${Math.max(8, Math.round((x.v / max) * 100))}%" title="${esc(monthShort(x.m))}: ${money(x.v)}"></span>`).join('');
    const row = (cls, name, val) => `<div class="hero-row"><span class="hero-ava ${cls}">${ic('user')}</span><span class="hero-name">${name}</span><b>${val}</b></div>`;
    return `<section class="hero"><div class="hero-copy"><p class="hero-hi">${greeting()}, ${esc(me.displayName)}</p><p class="hero-eyebrow">Split. Track. Grow.</p><h1>A Better Way to Manage Expenses Together.</h1><button type="button" class="btn hero-btn" data-action="qa" data-id="expense">Add Expense ${ic('arrowRight')}</button></div><div class="hero-card"><div class="between"><span class="hero-lab">Total Spent</span><span class="muted small">${esc(monthLabel(S.month))}</span></div><div class="hero-top"><div class="hero-total" data-count="${hh.spent}">${money(hh.spent)}</div>${chip(change(hh.spent, hhPrev.spent), false, 'Compared with last month')}</div><div class="hero-bars" aria-hidden="true">${bars}</div>${row('me', 'You', money(a.spent))}${row('pt', p ? esc(p.displayName) : 'Partner', b ? money(b.spent) : '—')}</div></section>`;
  }
  function dashHtml() {
    const me = user(S.data.me);
    const p = partner();
    const a = stats(me, S.month);
    const b = p ? stats(p, S.month) : null;
    const hh = householdMonth(S.month);
    const hhPrev = householdMonth(prevM(S.month));
    const lab = monthLabel(S.month);
    const balChg = (s) => (s.start !== 0 ? ((s.closing - s.start) / Math.abs(s.start)) * 100 : null);

    let h = heroHtml(me, p, a, b, hh, hhPrev);
    h += `<div class="greet"><h1>${greeting()}, <span>${esc(me.displayName)}</span></h1><p class="muted">Track. Split. Grow together.</p></div>`;
    h += '<div class="kpis">';
    h += kpiHtml('', 'wallet', 'My Balance', a.closing, `${a.saved >= 0 ? 'Saved' : 'Overspent'} ${money(Math.abs(a.saved))} in ${esc(lab)}`, chip(balChg(a), true, 'Change since the start of the month'));
    h += b ? kpiHtml('pt', 'users', "Partner's Balance", b.closing, `${b.saved >= 0 ? 'Saved' : 'Overspent'} ${money(Math.abs(b.saved))} in ${esc(lab)}`, chip(balChg(b), true, 'Change since the start of the month'))
      : kpiHtml('pt', 'users', "Partner's Balance", 0, 'Waiting for your partner to join', '');
    h += kpiHtml('', 'receipt', 'Total Household Spending', hh.spent, `Income ${money(hh.income)} · ${esc(lab)}`, chip(change(hh.spent, hhPrev.spent), false, 'Compared with last month'));
    h += '</div><div class="dgrid">';

    const sp = spendPoints();
    h += `<div class="card c8"><div class="card-h"><h2>${ic('chart')}Spending Overview</h2>${rangeTabs()}</div>${C.line(sp)}</div>`;
    const cs = catSlices();
    h += `<div class="card c4"><div class="card-h"><h2>${ic('pie')}Top Categories</h2></div>${C.donut(cs.slices, { top: C.compact(cs.total), bottom: 'spent' })}</div>`;

    h += `<div class="card c8"><div class="card-h"><h2>${ic('trendUp')}Income vs Expenses</h2><span class="muted small">${esc(periodLabel())}</span></div><div class="legend"><span><i class="sw" style="background:var(--inc)"></i>Income</span><span><i class="sw" style="background:var(--accent)"></i>Expenses</span></div>${C.bars(flowGroups(), { empty: 'No income or expenses in this period.' })}</div>`;
    h += `<div class="c4">${goalCardHtml()}</div>`;

    const recent = S.data.tx.slice(0, 6);
    h += `<div class="card c5"><div class="card-h"><h2>${ic('repeat')}Recent Transactions</h2><button class="link-more" data-action="view-all">View All ${ic('arrowRight')}</button></div>${recent.length ? `<ul class="list">${recent.map((t) => txRow(t, { badges: false })).join('')}</ul>` : '<div class="empty-state"><span class="cic">' + ic('receipt') + '</span><p>No transactions yet. Add your first expense to get started.</p></div>'}</div>`;
    h += `<div class="card c3"><div class="card-h"><h2>${ic('plus')}Quick Actions</h2></div><div class="qa">
      <button data-action="qa" data-id="expense">${ic('plus')}Add Expense</button>
      <button data-action="qa" data-id="income">${ic('trendUp')}Add Income</button>
      <button data-action="qa" data-id="split">${ic('split')}Split Bill</button>
      <button data-action="qa" data-id="goal">${ic('flag')}Set Shared Goal</button>
      <button data-action="qa" data-id="reports">${ic('chart')}View Reports</button></div></div>`;
    h += `<div class="c4">${owesHtml()}</div>`;
    h += `<div class="c8">${upcomingHtml(true)}</div><div class="c4">${ourDaysHtml(true)}</div>`;
    return `${h}</div>`;
  }

  /* compare */
  function compareHtml() {
    const p = partner();
    if (!p) return '<div class="card"><p class="muted">Compare appears once your partner has created their account.</p></div>';
    const me = user(S.data.me);
    const a = stats(me, S.month);
    const b = stats(p, S.month);
    const tg = { start: a.start + b.start, income: a.income + b.income, spent: a.spent + b.spent, closing: a.closing + b.closing };
    tg.saved = tg.income - tg.spent;
    tg.rate = tg.income > 0 ? (tg.saved / tg.income) * 100 : null;
    const bb = (a.budget || 0) + (b.budget || 0);
    const bs = (a.budget ? a.spent : 0) + (b.budget ? b.spent : 0);
    const rate = (x) => (x === null ? '—' : pc(x));
    const used = (s) => (s.budget ? pc((s.spent / s.budget) * 100) : '—');
    const d = a.spent - b.spent;
    const insight = Math.abs(d) < 0.005
      ? `This month you and ${esc(p.displayName)} spent exactly the same.`
      : `This month you spent ${fmt(Math.abs(d))} ${d > 0 ? 'more' : 'less'} than ${esc(p.displayName)}.`;
    const rows = [
      ['Opening (start of month)', fmt(a.start), fmt(b.start), fmt(tg.start)],
      ['Income', fmt(a.income), fmt(b.income), fmt(tg.income)],
      ['Spent', fmt(a.spent), fmt(b.spent), fmt(tg.spent)],
      ['Saved', fmt(a.saved), fmt(b.saved), fmt(tg.saved)],
      ['Savings rate', rate(a.rate), rate(b.rate), rate(tg.rate)],
      ['Closing balance', fmt(a.closing), fmt(b.closing), fmt(tg.closing)],
      ['Budget used', used(a), used(b), bb ? pc((bs / bb) * 100) : '—'],
    ];
    const col = (u, s, mode, other) => {
      const more = s.spent > other.spent;
      return `<div class="card lift"><div class="acct-h"><span class="av lg ${mode}">${initial(u)}</span><div><h2>${mode === '' ? 'You' : esc(u.displayName)}</h2><span class="diff ${more ? 'hi' : ''}">${s.spent === other.spent ? 'Same spending' : `${fmt(Math.abs(s.spent - other.spent))} ${more ? 'more' : 'less'} spending`}</span></div></div><div class="stats"><div class="stat"><div class="muted small">Income</div><div class="big good" data-count="${s.income}">${money(s.income)}</div></div><div class="stat"><div class="muted small">Spent</div><div class="big" data-count="${s.spent}">${money(s.spent)}</div></div><div class="stat"><div class="muted small">Closing</div><div class="big ${s.closing < 0 ? 'bad' : ''}" data-count="${s.closing}">${money(s.closing)}</div></div></div></div>`;
    };
    let h = `<div class="card"><p class="insight"><span class="cic">${ic('scale')}</span><span>${insight}</span></p></div>`;
    h += `<div class="vs">${col(me, a, '', b)}${col(p, b, 'pt', a)}</div>`;
    h += `<div class="card"><h2>Month at a glance</h2><div class="scroll"><table><thead><tr><th></th><th>You</th><th>${esc(p.displayName)}</th><th>Together</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td></tr>`).join('')}</tbody></table></div></div>`;

    const months = monthsBack(S.month, 6);
    const spentIn = (uid, mo) => S.data.tx.reduce((s, t) => s + (t.userId === uid && t.type === 'expense' && t.date.slice(0, 7) === mo ? num(t.amount) : 0), 0);
    const groups = months.map((mo) => {
      const x = spentIn(me.id, mo); const y = spentIn(p.id, mo);
      return { label: monthShort(mo), tip: `${monthLabel(mo)}\nYou ${C.rupees(x)}\n${p.displayName} ${C.rupees(y)}`, bars: [{ value: x, cls: 'me' }, { value: y, cls: 'pt' }] };
    });
    h += `<div class="card"><div class="card-h"><h2>Spending, last 6 months</h2></div><div class="legend"><span><i class="sw me"></i>You</span><span><i class="sw pt"></i>${esc(p.displayName)}</span></div>${C.bars(groups, { empty: 'No spending in the last 6 months.' })}</div>`;

    const cats = [...new Set([...Object.keys(a.byCat), ...Object.keys(b.byCat)])]
      .sort((x, y) => ((b.byCat[y] || 0) + (a.byCat[y] || 0)) - ((a.byCat[x] || 0) + (b.byCat[x] || 0)));
    const cmax = Math.max(1, ...cats.flatMap((c) => [a.byCat[c] || 0, b.byCat[c] || 0]));
    h += `<div class="card"><h2>By category</h2>`;
    h += cats.length ? cats.map((c) => {
      const x = a.byCat[c] || 0;
      const y = b.byCat[c] || 0;
      const dd = x - y;
      return `<div class="catrow"><div class="between"><span class="cn">${catIcon(c)}<strong>${esc(c)}</strong></span><span class="diff ${dd ? 'hi' : ''}">${dd === 0 ? 'Equal' : `${dd > 0 ? 'You' : esc(p.displayName)} ${fmt(Math.abs(dd))} more`}</span></div><div class="between small muted" style="margin-top:6px"><span>You ${fmt(x)}${a.spent ? ` (${pc((x / a.spent) * 100)})` : ''}</span><span>${esc(p.displayName)} ${fmt(y)}${b.spent ? ` (${pc((y / b.spent) * 100)})` : ''}</span></div><div class="bar thin"><span class="me" style="width:${(x / cmax) * 100}%"></span></div><div class="bar thin"><span class="pt" style="width:${(y / cmax) * 100}%"></span></div></div>`;
    }).join('') : '<p class="muted">No spending this month.</p>';
    return `${h}</div>${sharedHtml()}`;
  }

  /* reports */
  function periodTx() {
    const set = new Set(periodMonths());
    return S.data.tx.filter((t) => set.has(t.date.slice(0, 7)));
  }
  function reportsHtml() {
    const me = user(S.data.me);
    const p = partner();
    const rows = periodTx().filter((t) => !isTransfer(t));
    const tot = (uid, type) => rows.reduce((s, t) => s + ((uid === null || t.userId === uid) && t.type === type ? num(t.amount) : 0), 0);
    const inc = tot(null, 'income'); const exp = tot(null, 'expense');
    const rate = inc > 0 ? ((inc - exp) / inc) * 100 : null;
    let h = `<div class="card-h" style="margin-bottom:18px"><span class="muted">${esc(periodLabel())}</span>${rangeTabs()}</div>`;
    h += `<div class="stats" style="margin-bottom:18px">${stat('Household income', inc, 'good', 'trendUp')}${stat('Household spending', exp, '', 'trendDown')}${stat('Net saved', inc - exp, inc - exp < 0 ? 'bad' : '', 'wallet')}<div class="stat"><div class="muted small">${ic('pie')}Savings rate</div><div class="big">${rate === null ? '—' : pc(rate)}</div></div></div>`;
    h += '<div class="dgrid">';
    h += `<div class="card c8"><div class="card-h"><h2>${ic('chart')}Monthly spending</h2></div>${C.line(spendPoints())}</div>`;
    const cs = catSlices();
    h += `<div class="card c4"><div class="card-h"><h2>${ic('pie')}Category split</h2></div>${C.donut(cs.slices, { top: C.compact(cs.total), bottom: 'spent' })}</div>`;
    h += `<div class="card c8"><div class="card-h"><h2>${ic('trendUp')}Income vs Expenses</h2></div><div class="legend"><span><i class="sw" style="background:var(--inc)"></i>Income</span><span><i class="sw" style="background:var(--accent)"></i>Expenses</span></div>${C.bars(flowGroups(), { empty: 'No income or expenses in this period.' })}</div>`;
    const maxS = Math.max(1, tot(me.id, 'expense'), p ? tot(p.id, 'expense') : 0);
    const person = (u, mode) => `<div class="catrow"><div class="between"><span class="cn"><span class="av ${mode}" style="width:26px;height:26px;font-size:.7rem;border:0">${initial(u)}</span>${mode === '' ? 'You' : esc(u.displayName)}</span><b class="num">${fmt(tot(u.id, 'expense'))}</b></div><div class="bar thin"><span class="${mode === '' ? 'me' : 'pt'}" style="width:${(tot(u.id, 'expense') / maxS) * 100}%"></span></div><div class="muted small" style="margin-top:6px">Income ${fmt(tot(u.id, 'income'))}</div></div>`;
    h += `<div class="card c4"><div class="card-h"><h2>${ic('users')}Spending by person</h2></div>${person(me, '')}${p ? person(p, 'pt') : '<p class="muted small">Your partner has not joined yet.</p>'}</div>`;

    const ct = catTotals();
    const byU = (uid, c) => rows.reduce((s, t) => s + (t.userId === uid && t.type === 'expense' && t.category === c ? num(t.amount) : 0), 0);
    h += `<div class="card c12"><div class="card-h"><h2>${ic('receipt')}Category breakdown</h2></div>${ct.rows.length ? `<div class="scroll"><table><thead><tr><th>Category</th><th>Total</th><th>Share</th><th>You</th><th>${esc(p ? p.displayName : 'Partner')}</th></tr></thead><tbody>${ct.rows.map(([c, v]) => `<tr><td><span class="cn" style="display:inline-flex;align-items:center;gap:10px">${catIcon(c)}${esc(c)}</span></td><td>${fmt(v)}</td><td>${pc((v / ct.total) * 100)}</td><td>${fmt(byU(me.id, c))}</td><td>${p ? fmt(byU(p.id, c)) : '—'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No spending in this period.</p>'}</div>`;

    const all = [...new Set([...S.data.meta.expenseCategories, ...S.data.meta.incomeCategories])];
    const list = periodTx().filter((t) => (S.rp.person === 'all' || (S.rp.person === 'me' ? t.userId === me.id : t.userId !== me.id)) && (!S.rp.cat || t.category === S.rp.cat));
    h += `<div class="card c12" id="rpTx"><div class="card-h"><h2>${ic('repeat')}Transactions</h2><div class="row"><div class="pills" role="group" aria-label="Person">${[['all', 'All'], ['me', 'You'], ['pt', p ? esc(p.displayName) : 'Partner']].map(([k, l]) => `<button type="button" data-action="rp-person" data-id="${k}" class="${S.rp.person === k ? 'on' : ''}">${l}</button>`).join('')}</div><select class="slim" data-rpcat aria-label="Filter by category"><option value="">All categories</option>${all.map((c) => `<option${S.rp.cat === c ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></div></div>${list.length ? `<ul class="list">${list.slice(0, 100).map((t) => txRow(t, { del: t.userId === me.id })).join('')}</ul>${list.length > 100 ? `<p class="muted small">Showing the latest 100 of ${list.length}.</p>` : ''}` : '<p class="muted">No transactions found.</p>'}</div>`;
    return `${h}</div>`;
  }

  /* daily */
  function dailySummaryHtml() {
    const d = S.dailyDate;
    const rows = S.data.tx.filter((t) => t.date === d && !isTransfer(t));
    const p = partner();
    const sum = (uid, type) => rows.reduce((s, t) => s + ((uid === null || t.userId === uid) && t.type === type ? num(t.amount) : 0), 0);
    const split = (type) => `<small>You ${money(sum(S.data.me, type))}${p ? ` · ${esc(p.displayName)} ${money(sum(p.id, type))}` : ''}</small>`;
    const inc = sum(null, 'income'); const exp = sum(null, 'expense');
    return `<div class="sum-grid"><div class="stat"><div class="muted small">${ic('trendUp')}Income</div><div class="big good" data-count="${inc}">${money(inc)}</div>${split('income')}</div><div class="stat"><div class="muted small">${ic('trendDown')}Spending</div><div class="big" data-count="${exp}">${money(exp)}</div>${split('expense')}</div><div class="stat"><div class="muted small">${ic('scale')}Net for the day</div><div class="big ${inc - exp < 0 ? 'bad' : ''}" data-count="${inc - exp}">${money(inc - exp)}</div><small>${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}</small></div></div>`;
  }
  function dailyTxHtml() {
    const rows = S.data.tx.filter((t) => t.date === S.dailyDate && (!S.dCat || t.category === S.dCat)).sort((x, y) => y.id - x.id);
    if (!rows.length) return `<div class="empty-state"><span class="cic">${ic('calendar')}</span><p>${S.dCat ? 'No entries in this category on this day.' : 'No transactions on this day.'}</p><button class="btn" data-action="qa" data-id="expense">${ic('plus')}Add expense</button></div>`;
    return `<ul class="tl">${rows.map((t) => txRow(t, { del: t.userId === S.data.me })).join('')}</ul>`;
  }

  function tagOptions(sel) {
    return `<option value="">No tag</option>${S.data.meta.dailyTags.map((t) => `<option${t === sel ? ' selected' : ''}>${esc(t)}</option>`).join('')}`;
  }

  function dailyCol(c, mode, title, name) {
    const done = c.items.filter((i) => i.done).length;
    const total = c.items.length;
    const pctDone = total ? (done / total) * 100 : 0;
    let h = `<div class="card"><div class="between"><h2>${title}${name ? ` <span class="muted small">${esc(name)}</span>` : ''}</h2><span class="badge acc">${c.streak}-day streak</span></div><p class="muted small">${done} of ${total} done</p><div class="bar"><span class="${total && done === total ? 'full' : ''}" style="width:${pctDone}%"></span></div><div class="dots" aria-label="Last 7 days">${c.days.map((x) => `<span class="dot ${x.status}" title="${esc(dateLabel(x.date))}: ${x.status === 'done' ? 'all done' : x.status === 'partly' ? 'partly done' : 'nothing done'}"></span>`).join('')}</div>`;
    if (!total) return `${h}<p class="muted">Nothing added for this day.</p></div>`;
    h += '<ul class="list">';
    for (const i of c.items) {
      if (mode === 'me' && S.editDaily === i.id) {
        h += `<li class="item inline-edit"><input id="dEditText" value="${esc(i.text)}" maxlength="200" aria-label="Item text"><select id="dEditTag" aria-label="Tag">${tagOptions(i.tag)}</select><button type="button" class="btn small primary" data-action="d-save" data-id="${i.id}">Save</button><button type="button" class="btn small" data-action="d-cancel">Cancel</button></li>`;
        continue;
      }
      const link = i.txId ? S.data.tx.find((t) => t.id === i.txId) : null;
      const fromRoutine = Boolean(i.routineId);
      h += `<li class="item"><label class="check grow" style="margin:0">${mode === 'me' ? `<input type="checkbox" data-action="d-toggle" data-id="${i.id}"${i.done ? ' checked' : ''}>` : `<span aria-hidden="true">${i.done ? '✓' : '○'}&nbsp;</span><span class="sr">${i.done ? 'Done' : 'Not done'}</span>`}<span class="${i.done ? 'struck' : ''}">${esc(i.text)}</span></label>${fromRoutine ? '<span class="badge">recurring</span>' : ''}${i.tag ? `<span class="badge">${esc(i.tag)}</span>` : ''}${link ? `<span class="badge acc">${esc(link.category)} ${esc(fmt(num(link.amount)))}</span>` : ''}${mode === 'me' && !fromRoutine ? `<button type="button" class="btn small ghost" data-action="d-edit" data-id="${i.id}" aria-label="Edit">${ic('pencil')}</button>${delBtn('d', i.id)}` : ''}</li>`;
    }
    return `${h}</ul></div>`;
  }

  function fillLink() {
    const sel = $('#dLink');
    const prev = sel.value;
    const mine = S.data.tx.filter((t) => t.userId === S.data.me).slice(0, 30);
    sel.innerHTML = `<option value="">No linked entry</option>${mine.map((t) => `<option value="${t.id}">${esc(dateLabel(t.date))} · ${esc(t.category)} · ${esc(fmt(num(t.amount)))}</option>`).join('')}`;
    sel.value = prev;
    $('#dLinkWrap').hidden = $('#dTag').value !== 'Money';
  }

  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dayNames = (mask) => (mask === 127 ? 'Every day' : DOW.filter((_, i) => (mask >> i) & 1).join(', '));
  const repeatText = (r) => (r.monthDay ? `Monthly on day ${r.monthDay}` : dayNames(r.days));

  function routineHtml(u, mode) {
    const rows = (S.data.routine || []).filter((r) => r.userId === u.id);
    if (!rows.length) return '<p class="muted">No recurring items yet.</p>';
    return `<ul class="list">${rows.map((r) => `<li class="item"><div class="grow"><div>${esc(r.text)}${r.tag ? ` <span class="badge">${esc(r.tag)}</span>` : ''}${r.active ? '' : ' <span class="badge warn">paused</span>'}</div><div class="muted small">${repeatText(r)} · from ${esc(dateLabel(r.startDate))}</div></div>${mode === 'me' ? `<button type="button" class="btn small" data-action="routine-toggle" data-id="${r.id}" data-active="${r.active ? 0 : 1}">${r.active ? 'Pause' : 'Resume'}</button>${delBtn('routine', r.id)}` : ''}</li>`).join('')}</ul>`;
  }

  function renderRoutine() {
    const p = partner();
    setHtml($('#routineMine'), routineHtml(user(S.data.me), 'me'));
    setHtml($('#routinePartner'), p ? routineHtml(p, 'partner') : '<p class="muted">Waiting for your partner to create their account.</p>');
  }

  /* ---------- top bar: alerts, search, profile ---------- */
  function alerts() {
    const out = [];
    const me = user(S.data.me);
    const p = partner();
    const s = stats(me, S.data.month);
    if (s.budget) {
      const pr = (s.spent / s.budget) * 100;
      if (pr > 100) out.push({ icon: 'alert', t: 'You are over budget', s: `${fmt(s.spent)} spent of ${fmt(s.budget)} this month.`, go: 'me' });
      else if (pr >= 80) out.push({ icon: 'alert', t: 'Budget almost used', s: `${pc(pr)} of this month's budget is spent.`, go: 'me' });
    }
    if (p) {
      const c = splitBalance();
      if (c > 0) out.push({ icon: 'scale', t: `${p.displayName} owes you ${fmt(c / 100)}`, s: 'See who owes whom.', go: 'dashboard' });
      else if (c < 0) out.push({ icon: 'scale', t: `You owe ${p.displayName} ${fmt(-c / 100)}`, s: 'Settle up when you are ready.', go: 'dashboard' });
    } else out.push({ icon: 'users', t: 'Waiting for your partner', s: 'Comparisons and split bills appear once they join.', go: 'dashboard' });
    const n = goalNumbers();
    if (n.g.title && n.target > 0 && n.total >= n.target) out.push({ icon: 'target', t: 'Shared goal reached', s: n.g.title, go: 'goals' });
    return out.concat(calAlerts());
  }
  function renderTopbar() {
    const me = user(S.data.me);
    $('#avatarBtn').textContent = (me.displayName || '?').trim().charAt(0).toUpperCase();
    $('#pmName').textContent = me.displayName;
    $('#pmUser').textContent = `@${me.username}`;
    const al = alerts();
    $('#notifDot').hidden = !al.length || (al.length === 1 && al[0].go === 'dashboard' && !partner());
    setHtml($('#notifMenu'), `<div class="menu-title">Notifications</div>${al.length ? al.map((a) => `<button class="nav-item" data-tab="${a.go}"><span class="cic">${ic(a.icon)}</span><span><b>${esc(a.t)}</b><small>${esc(a.s)}</small></span></button>`).join('') : '<div class="menu-empty">You are all caught up.</div>'}`);
    const p = partner();
    setHtml($('#sideDuo'), p
      ? `<div class="avs"><span class="av">${initial(me)}</span><span class="av pt">${initial(p)}</span></div><div><strong>${esc(me.displayName)} &amp; ${esc(p.displayName)}</strong>Better together</div>`
      : `<div class="avs"><span class="av">${initial(me)}</span></div><div><strong>Just you so far</strong>Your partner can join with the sign-up code</div>`);
  }
  function renderSearch() {
    const menu = $('#gsMenu');
    const q = S.gq.trim().toLowerCase();
    if (!q || !S.data) { menu.classList.remove('open'); return; }
    const rows = S.data.tx.filter((t) => `${t.description} ${t.category}`.toLowerCase().includes(q)).slice(0, 7);
    menu.innerHTML = rows.length
      ? `<div class="menu-title">Transactions</div>${rows.map((t) => `<button class="nav-item" data-action="goto-tx" data-id="${t.id}"><span class="cic ${t.type}">${catIcon(t.category)}</span><span class="grow"><b>${esc(t.description || t.category)}</b><small>${esc(t.category)} · ${esc(dateLabel(t.date))} · ${t.userId === S.data.me ? 'You' : esc((user(t.userId) || {}).displayName || '')}</small></span><span class="amt ${t.type}">${t.type === 'income' ? '+' : '−'}${fmt(num(t.amount))}</span></button>`).join('')}`
      : '<div class="menu-empty">No matching transactions.</div>';
    menu.classList.add('open');
  }
  /* ---------- calendar (shared by both of you) ---------- */
  const CAL = window.DLCal;
  const KINDS = {
    event: { label: 'Event', icon: 'calendar' },
    exam: { label: 'Exam', icon: 'book' },
    test: { label: 'Test', icon: 'pencil' },
    todo: { label: 'To-do', icon: 'circleCheck' },
    birthday: { label: 'Birthday', icon: 'cake' },
    committed: { label: 'Committed day', icon: 'heartPlain' },
    met: { label: 'We met', icon: 'users' },
    milestone: { label: 'Completed', icon: 'award' },
    holiday: { label: 'Holiday', icon: 'star' },
  };
  const RANGE_KINDS = ['event', 'exam', 'test', 'holiday'];
  const TIMED_KINDS = ['event', 'exam', 'test', 'todo'];
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const CAL_HINT = {
    event: '', exam: 'Add an end date for exams that run over several days.', test: 'Add an end date for tests that run over several days.',
    todo: 'Tick it off in the To-do list when it is done. Either of you can.',
    birthday: 'Repeats every year.', met: 'Add every day you two meet. Add as many as you like.',
    committed: 'There is only one Committed day. Saving again replaces the date.',
    milestone: 'Use the day you completed it, like finishing a course or reaching a goal.',
    holiday: 'Common holidays are already shown. Add your own here, like college breaks.',
  };
  const CAL_PH = {
    event: 'e.g. Movie night', exam: 'e.g. Maths semester exam', test: 'e.g. Physics unit test', todo: 'e.g. Submit assignment',
    birthday: "e.g. Amma's birthday", met: 'Optional (defaults to "We met")', committed: 'Optional (defaults to "Committed day")',
    milestone: 'e.g. Finished Python course', holiday: 'e.g. College fest holiday',
  };
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const when = (days) => (days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `in ${days} days`);
  const whenL = (days) => (days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`);
  const ord = (n) => { const v = n % 100; return `${n}${['th', 'st', 'nd', 'rd'][(v - 20) % 10] || ['th', 'st', 'nd', 'rd'][v] || 'th'}`; };
  const calItems = (date) => CAL.itemsOn(date, S.cal.events, S.cal.holidays);
  const kindOf = (it) => KINDS[it.kind] || KINDS.event;

  function calGridYears() {
    const g = CAL.gridDates(S.calMonth);
    const ty = Number(S.data.today.slice(0, 4));
    return [...new Set([ty, ty + 1, Number(g[0].slice(0, 4)), Number(g[41].slice(0, 4))])];
  }
  // Items are always reloaded; built-in holidays are fetched once per year and cached.
  async function loadCal() {
    const years = calGridYears();
    const missing = years.filter((y) => !S.cal.holidays[y]);
    const ask = missing.length ? missing : [years[0]];
    const res = await Promise.all(ask.map((y) => api(`/api/calendar?year=${y}`)));
    S.cal.events = res[0].events;
    for (const r of res) S.cal.holidays[r.year] = r.holidays;
  }

  const byTag = (e) => {
    const u = e.userId ? user(e.userId) : null;
    return u ? `<span class="cal-by${u.id === S.data.me ? '' : ' pt'}" title="Added by ${u.id === S.data.me ? 'you' : esc(u.displayName)}">${initial(u)}</span>` : '';
  };
  // Plain text subtitle (callers escape it).
  function calSub(it, date) {
    const k = kindOf(it);
    const parts = [];
    if (it.time) parts.push(it.time);
    const n = Number(date.slice(0, 4)) - Number(it.date.slice(0, 4));
    if (it.kind === 'birthday') parts.push(n >= 1 && it.forUser ? `Turns ${n}` : k.label);
    else if (it.kind === 'committed') parts.push(n >= 1 ? `${k.label} · ${plural(n, 'year')}` : k.label);
    else parts.push(k.label);
    if (it.endDate && it.kind !== 'birthday') parts.push(`${dateLabel(it.date)} – ${dateLabel(it.endDate)}`);
    if (it.note) parts.push(it.note);
    return parts.join(' · ');
  }

  function calItemRow(it, date, { acts = true, badge = '' } = {}) {
    const lead = it.kind === 'todo'
      ? `<input type="checkbox" data-action="cal-toggle" data-id="${it.id}"${it.done ? ' checked' : ''} aria-label="Mark done">`
      : `<span class="cic cal-ic">${ic(kindOf(it).icon)}</span>`;
    const overdue = it.kind === 'todo' && !it.done && it.date < S.data.today ? '<span class="badge warn">overdue</span>' : '';
    const tail = it.builtin ? '<span class="badge">holiday</span>'
      : acts ? `<button type="button" class="btn small ghost" data-action="cal-edit" data-id="${it.id}" aria-label="Edit">${ic('pencil')}</button>${delBtn('cal', it.id)}` : '';
    return `<li class="item cal-item k-${it.kind}">${lead}<div class="grow"><div class="${it.done ? 'struck' : ''}"><strong>${esc(it.title)}</strong> ${overdue}</div><div class="muted small">${esc(calSub(it, date))}</div></div>${badge}${it.builtin ? '' : byTag(it)}${tail}</li>`;
  }

  function calGridHtml() {
    const today = S.data.today;
    const dates = CAL.gridDates(S.calMonth);
    const cells = dates.map((d) => {
      const items = calItems(d);
      const hol = items.some((i) => i.kind === 'holiday');
      const chips = items.slice(0, 2).map((i) => `<i class="cal-chip k-${i.kind}${i.done ? ' done' : ''}">${esc(i.title)}</i>`).join('');
      const more = items.length > 2 ? `<i class="cal-more">+${items.length - 2}</i>` : '';
      const dots = items.slice(0, 4).map((i) => `<b class="k-${i.kind}"></b>`).join('');
      const label = `${longDate(d)}${items.length ? `, ${plural(items.length, 'item')}` : ''}`;
      return `<button type="button" class="cal-cell${d.startsWith(S.calMonth) ? '' : ' out'}${d === today ? ' today' : ''}${d === S.calSel ? ' sel' : ''}${hol ? ' hol' : ''}" data-action="cal-pick" data-id="${d}" aria-label="${esc(label)}" aria-pressed="${d === S.calSel}"><span class="cal-n">${Number(d.slice(8))}</span><span class="cal-evs">${chips}${more}</span><span class="cal-dots">${dots}</span></button>`;
    }).join('');
    const hols = [];
    for (const d of dates) if (d.startsWith(S.calMonth)) for (const i of calItems(d)) if (i.kind === 'holiday') hols.push(`<span><b>${Number(d.slice(8))}</b> ${esc(i.title)}</span>`);
    const legend = ['holiday', 'event', 'exam', 'test', 'todo', 'birthday', 'met', 'committed', 'milestone'].map((k) => `<span><i class="sw k-${k}"></i>${esc(KINDS[k].label)}</span>`).join('');
    const atNow = S.calMonth === S.data.month && S.calSel === today;
    return `<div class="card cal-card"><div class="between cal-head"><div class="row"><button type="button" class="icon-btn" data-action="cal-prev" aria-label="Previous month">${ic('chevLeft')}</button><h2 class="cal-title">${esc(monthLabel(S.calMonth))}</h2><button type="button" class="icon-btn" data-action="cal-next" aria-label="Next month">${ic('chevRight')}</button></div><button type="button" class="chip-btn" data-action="cal-today"${atNow ? ' disabled' : ''}>Today</button></div><div class="cal-dow">${WEEKDAYS.map((w) => `<span>${w}</span>`).join('')}</div><div class="cal-grid">${cells}</div><div class="legend cal-legend">${legend}</div><p class="muted small cal-hols">${hols.length ? `<strong>Holidays this month:</strong> ${hols.join('')}` : 'No holidays this month.'}</p><p class="muted small" style="margin:6px 0 0">Festival dates can move by a day with moon sighting, so double-check. Add your own holidays with the form.</p></div>`;
  }

  function calDayHtml() {
    const d = S.calSel;
    const items = calItems(d);
    const body = items.length
      ? `<ul class="list">${items.map((i) => calItemRow(i, d)).join('')}</ul>`
      : `<div class="empty-state"><span class="cic">${ic('calendar')}</span><p>Nothing planned for this day.</p></div>`;
    return `<div class="card"><div class="card-h"><h2>${ic('calendar')}${esc(longDate(d))}${d === S.data.today ? ' <span class="badge acc">Today</span>' : ''}</h2><button type="button" class="btn small primary" data-action="cal-add-day">${ic('plus')}Add</button></div>${body}</div>`;
  }

  /* "Our days": one Committed day, a birthday for each of you, and a log of every day you met. */
  const metList = () => S.cal.events.filter((e) => e.kind === 'met').sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  function metStats() {
    const today = S.data.today;
    const all = metList();
    const past = all.filter((e) => e.date <= today);
    const last = past[0] || null;
    const next = all.filter((e) => e.date > today).pop() || null;
    const ym = today.slice(0, 7);
    const thisMonth = past.filter((e) => e.date.slice(0, 7) === ym).length;
    const ago = last ? CAL.diffDays(last.date, today) : null;
    return { all, past, last, next, thisMonth, ago };
  }
  function metSummary(st) {
    if (!st.last) return st.next ? `Next on ${dateLabel(st.next.date)}` : 'No meetings recorded yet';
    const lastTxt = st.ago === 0 ? 'Last met today' : st.ago === 1 ? 'Last met yesterday' : `Last met ${st.ago} days ago`;
    return `${lastTxt} · ${plural(st.past.length, 'time')} in total`;
  }
  function meetingsHtml() {
    const st = metStats();
    const rows = st.all.map((e) => calItemRow(e, e.date, { badge: `<span class=\"badge${e.date > S.data.today ? '' : ' acc'}\">${esc(dateLabel(e.date))}</span>` })).join('');
    const body = st.all.length
      ? `<p class=\"muted small\">${esc(metSummary(st))} · ${plural(st.thisMonth, 'time')} this month</p><ul class=\"list\">${rows}</ul>`
      : `<div class=\"empty-state\"><span class=\"cic\">${ic('users')}</span><p>Record every day you two meet. Your list builds up here.</p></div>`;
    return `<div class=\"card\"><div class=\"card-h\"><h2>${ic('users')}Days we met${st.past.length ? ` <span class=\"badge acc\">${st.past.length}</span>` : ''}</h2><button type=\"button\" class=\"btn small primary\" data-action=\"cal-new\" data-id=\"met\">${ic('plus')}We met</button></div>${body}</div>`;
  }
  const findKind = (k) => S.cal.events.find((e) => e.kind === k);
  const findBday = (uid) => S.cal.events.find((e) => e.kind === 'birthday' && e.forUser === uid);
  function slotInfo(slot, ev) {
    const today = S.data.today;
    const nx = CAL.nextYearly(ev, today);
    if (slot.kind === 'birthday') {
      if (nx.days === 0) return 'Birthday today';
      return nx.n >= 1 ? `Turns ${nx.n} ${whenL(nx.days)}` : `Next ${whenL(nx.days)}`;
    }
    const s = CAL.since(ev.date, today);
    if (!s) return `Starts ${when(CAL.diffDays(today, ev.date))}`;
    const bits = [];
    if (s.y) bits.push(plural(s.y, 'year'));
    if (s.m) bits.push(plural(s.m, 'month'));
    if (s.d || !bits.length) bits.push(plural(s.d, 'day'));
    const next = nx.days === 0 ? 'Anniversary today' : `${nx.n >= 1 ? `${ord(nx.n)} anniversary` : 'Next anniversary'} ${whenL(nx.days)}`;
    return `${bits.join(', ')} · ${next}`;
  }
  function ourDaysHtml(compact) {
    const me = user(S.data.me);
    const p = partner();
    const slots = [
      { key: 'committed', kind: 'committed', label: 'Committed day', icon: 'heartPlain', ev: findKind('committed') },
      { key: `bday:${me.id}`, kind: 'birthday', forUser: me.id, label: 'My birthday', icon: 'cake', ev: findBday(me.id) },
    ];
    if (p) slots.push({ key: `bday:${p.id}`, kind: 'birthday', forUser: p.id, label: `${p.displayName}'s birthday`, icon: 'cake', ev: findBday(p.id) });
    const rows = slots.map((s) => {
      const editing = !compact && S.slot === s.key;
      let main;
      if (editing) {
        main = `<form id="slotForm" class="row slot-form" data-kind="${s.kind}" data-foruser="${s.forUser || ''}"><input type="date" name="date" value="${s.ev ? s.ev.date : ''}" required aria-label="${esc(s.label)} date"><button class="btn small primary" type="submit">Save</button><button type="button" class="btn small" data-action="slot-cancel">Cancel</button></form>`;
      } else if (s.ev) main = `<div>${esc(dateLabel(s.ev.date))}</div><div class="muted small">${esc(slotInfo(s, s.ev))}</div>`;
      else main = '<div class="muted small">Not set yet</div>';
      const acts = compact || editing ? '' : `<button type="button" class="btn small" data-action="slot-edit" data-id="${esc(s.key)}">${s.ev ? 'Edit' : 'Set'}</button>${s.ev ? delBtn('cal', s.ev.id) : ''}`;
      return `<li class="item slot k-${s.kind}"><span class="cic cal-ic">${ic(s.icon)}</span><div class="grow"><strong>${esc(s.label)}</strong>${main}</div>${acts}</li>`;
    }).join('');
    const metRow = compact ? `<li class="item slot k-met"><span class="cic cal-ic">${ic('users')}</span><div class="grow"><strong>Days we met</strong><div class="muted small">${esc(metSummary(metStats()))}</div></div></li>` : '';
    const more = compact ? `<button class="link-more" data-tab="calendar">Calendar ${ic('arrowRight')}</button>` : '';
    return `<div class="card"><div class="card-h"><h2>${ic('heartPlain')}Our days</h2>${more}</div><ul class="list">${metRow}${rows}</ul></div>`;
  }

  function upcomingHtml(compact) {
    const list = CAL.upcoming(S.cal.events, S.cal.holidays, S.data.today, 45).slice(0, compact ? 6 : 12);
    const mons = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { month: 'short' });
    const rows = list.map(({ date, days, item }) => `<li class="item cal-up k-${item.kind}"><div class="cal-date"><b>${Number(date.slice(8))}</b><span>${esc(mons(date))}</span></div><div class="grow"><strong>${esc(item.title)}</strong><div class="muted small">${esc(calSub(item, date))}</div></div><span class="badge${days <= 1 ? ' acc' : ''}">${esc(when(days))}</span></li>`).join('');
    const more = compact ? `<button class="link-more" data-tab="calendar">Open calendar ${ic('arrowRight')}</button>` : '<span class="muted small">Next 45 days</span>';
    return `<div class="card"><div class="card-h"><h2>${ic('calCheck')}Coming up</h2>${more}</div>${list.length ? `<ul class="list">${rows}</ul>` : `<div class="empty-state"><span class="cic">${ic('calendar')}</span><p>Nothing coming up. Add an exam, an event or a to-do.</p></div>`}</div>`;
  }

  function todosHtml() {
    const all = S.cal.events.filter((e) => e.kind === 'todo');
    const open = all.filter((e) => !e.done).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
    const done = all.filter((e) => e.done).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
    const row = (e) => calItemRow(e, e.date, { badge: `<span class="badge">${esc(dateLabel(e.date))}</span>` });
    let h = `<div class="card"><div class="card-h"><h2>${ic('circleCheck')}To-do</h2><button type="button" class="btn small" data-action="cal-new" data-id="todo">${ic('plus')}Add to-do</button></div>`;
    h += open.length ? `<ul class="list">${open.map(row).join('')}</ul>` : `<div class="empty-state"><span class="cic">${ic('circleCheck')}</span><p>${done.length ? 'All done. Nice work.' : 'No to-dos yet. Add the first one.'}</p></div>`;
    if (done.length) h += `<h3>Recently done</h3><ul class="list">${done.map(row).join('')}</ul>`;
    return `${h}</div>`;
  }

  function doneHtml() {
    const list = S.cal.events.filter((e) => e.kind === 'milestone').sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
    const body = list.length
      ? `<ul class="list">${list.map((e) => calItemRow(e, e.date, { badge: `<span class="badge acc">${esc(dateLabel(e.date))}</span>` })).join('')}</ul>`
      : `<div class="empty-state"><span class="cic">${ic('award')}</span><p>Finished a course, a book or a big goal? Add it here and build your list of wins.</p></div>`;
    return `<div class="card"><div class="card-h"><h2>${ic('award')}Completed together${list.length ? ` <span class="badge acc">${list.length}</span>` : ''}</h2><button type="button" class="btn small" data-action="cal-new" data-id="milestone">${ic('plus')}Add completed</button></div>${body}</div>`;
  }

  function calAlerts() {
    const out = [];
    const today = S.data.today;
    const seen = new Set();
    for (const [date, label] of [[today, 'Today'], [CAL.addDays(today, 1), 'Tomorrow']]) {
      for (const it of calItems(date)) {
        if (it.kind === 'milestone' || it.kind === 'met' || (it.kind === 'todo' && it.done)) continue;
        if (it.id) { if (seen.has(it.id)) continue; seen.add(it.id); }
        out.push({ icon: kindOf(it).icon, t: `${label}: ${it.title}`, s: calSub(it, date), go: 'calendar' });
      }
    }
    const late = S.cal.events.filter((e) => e.kind === 'todo' && !e.done && e.date < today).length;
    if (late) out.push({ icon: 'alert', t: `${plural(late, 'overdue to-do')}`, s: 'Open the calendar to tick them off.', go: 'calendar' });
    return out.slice(0, 5);
  }

  /* add / edit form (static HTML, so it keeps what you typed while the page refreshes) */
  function fillCalWho() {
    const me = user(S.data.me);
    const p = partner();
    setHtml($('#calWho'), `<option value="${me.id}">Me (${esc(me.displayName)})</option>${p ? `<option value="${p.id}">${esc(p.displayName)}</option>` : ''}<option value="">Someone else (friend, family)</option>`);
  }
  function calFormSync() {
    const f = $('#calForm');
    const k = f.elements.kind.value;
    const single = k === 'met' || k === 'committed'; // title optional for these
    $('#calWhoWrap').hidden = k !== 'birthday';
    $('#calTimeWrap').hidden = !TIMED_KINDS.includes(k);
    $('#calEndWrap').hidden = !RANGE_KINDS.includes(k);
    f.elements.title.required = !single && !(k === 'birthday' && f.elements.forUser.value);
    f.elements.title.placeholder = k === 'birthday' && f.elements.forUser.value ? 'Optional (defaults to their name)' : CAL_PH[k];
    const hint = k === 'birthday' && f.elements.forUser.value ? 'One birthday per person. Saving again replaces it. Repeats every year.' : CAL_HINT[k];
    $('#calHint').textContent = hint;
    $('#calHint').hidden = !hint;
  }
  function calFormReset() {
    S.calEdit = null;
    fillCalWho();
    const f = $('#calForm');
    f.reset();
    f.elements.kind.disabled = false;
    f.elements.forUser.disabled = false;
    f.elements.date.value = S.calSel || S.data.today;
    $('#calFormTitle').textContent = 'Add to calendar';
    $('#calSubmit').textContent = 'Add';
    $('#calCancel').hidden = true;
    calFormSync();
  }
  function calNew(kind) {
    calFormReset();
    const f = $('#calForm');
    if (kind) { f.elements.kind.value = kind; calFormSync(); }
    f.scrollIntoView({ behavior: 'smooth', block: 'center' });
    f.elements.title.focus({ preventScroll: true });
  }
  function startCalEdit(id) {
    const e = S.cal.events.find((x) => x.id === id);
    if (!e) return;
    fillCalWho();
    S.calEdit = id;
    const f = $('#calForm');
    f.elements.kind.value = e.kind;
    f.elements.kind.disabled = true;
    f.elements.forUser.value = e.forUser ? String(e.forUser) : '';
    f.elements.forUser.disabled = true;
    f.elements.title.value = e.title;
    f.elements.date.value = e.date;
    f.elements.time.value = e.time || '';
    f.elements.endDate.value = e.endDate || '';
    f.elements.note.value = e.note || '';
    $('#calFormTitle').textContent = 'Edit item';
    $('#calSubmit').textContent = 'Save changes';
    $('#calCancel').hidden = false;
    calFormSync();
    f.scrollIntoView({ behavior: 'smooth', block: 'center' });
    f.elements.title.focus({ preventScroll: true });
  }

  function closeMenus(except) {
    ['notifMenu', 'profMenu', 'gsMenu'].forEach((id) => { if (id !== except) $(`#${id}`).classList.remove('open'); });
  }

  /* ---------- render ---------- */
  function render() {
    const me = user(S.data.me);
    const p = partner();
    $$('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === S.tab && b.closest('.nav')));
    TABS.forEach((t) => { $(`#tab-${t}`).hidden = t !== S.tab; });
    $('#monthBar').hidden = !MONTH_TABS.includes(S.tab);
    $('#monthLabel').textContent = monthLabel(S.month);
    $('#monthNow').hidden = S.month === S.data.month;
    renderTopbar();

    if (S.tab === 'dashboard') {
      setHtml($('#dashBody'), dashHtml());
    } else if (S.tab === 'me') {
      setHtml($('#meSummary'), summaryHtml(me, 'me'));
      setHtml($('#meShared'), sharedHtml());
      setHtml($('#meList'), listHtml(me, 'me'));
      setHtml($('#recListMe'), recHtml(me, 'me'));
    } else if (S.tab === 'partner') {
      if (p) {
        setHtml($('#partnerSummary'), summaryHtml(p, 'partner'));
        setHtml($('#partnerList'), listHtml(p, 'partner'));
        setHtml($('#recListPartner'), recHtml(p, 'partner'));
      } else {
        setHtml($('#partnerSummary'), '<div class="card"><p class="muted">Your partner has not created an account yet.</p></div>');
        setHtml($('#partnerList'), '');
        setHtml($('#recListPartner'), '');
      }
    } else if (S.tab === 'compare') {
      setHtml($('#compareBody'), compareHtml());
    } else if (S.tab === 'goals') {
      setHtml($('#goalsBody'), goalsHtml());
    } else if (S.tab === 'reports') {
      setHtml($('#reportsBody'), reportsHtml());
    } else if (S.tab === 'calendar') {
      fillCalWho();
      setHtml($('#calMain'), calGridHtml());
      setHtml($('#calDay'), calDayHtml());
      setHtml($('#calOur'), meetingsHtml() + ourDaysHtml(false));
      setHtml($('#calUpcoming'), upcomingHtml(false));
      setHtml($('#calTodos'), todosHtml());
      setHtml($('#calDone'), doneHtml());
    } else if (S.tab === 'daily') {
      $('#dailyDate').textContent = longDate(S.dailyDate);
      $('#dailyPick').value = S.dailyDate;
      $('#dCatFilter').value = S.dCat;
      $('[data-action="d-today"]').disabled = S.dailyDate === S.data.today;
      setHtml($('#dailySummary'), dailySummaryHtml());
      setHtml($('#dailyTx'), dailyTxHtml());
      setHtml($('#dailyMe'), dailyCol(S.daily.me, 'me', 'Me', me.displayName));
      setHtml($('#dailyPartner'), p && S.daily.partner
        ? dailyCol(S.daily.partner, 'partner', 'Partner', p.displayName)
        : '<div class="card"><h2>Partner</h2><p class="muted">Waiting for your partner to create their account.</p></div>');
      fillLink();
      renderRoutine();
    }
    if (S.countNext) { S.countNext = false; C.countUp($(`#tab-${S.tab}`), money); }
  }

  function go(tab) {
    closeMenus();
    document.body.classList.remove('nav-open');
    if (S.tab === tab) return;
    S.tab = tab;
    S.countNext = true;
    render();
    playEnter($(`#tab-${tab}`));
    try { history.replaceState(null, '', `#${tab}`); } catch { /* ignore */ }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  /* ---------- forms setup ---------- */
  function splitVis(form) {
    const el = form.elements;
    const ok = el.type.value === 'expense' && el.category.value !== 'Settle up';
    form.querySelector('.splitwrap').hidden = !ok;
    if (!ok) el.split.checked = false;
  }
  function fillCats(form) {
    const el = form.elements;
    const list = S.data.meta[el.type.value === 'income' ? 'incomeCategories' : 'expenseCategories'];
    const prev = el.category.value;
    el.category.innerHTML = list.map((c) => `<option>${esc(c)}</option>`).join('');
    if (list.includes(prev)) el.category.value = prev;
    splitVis(form);
  }
  function fillStatic() {
    const m = S.data.meta;
    fillCats($('#txForm'));
    fillCats($('#recForm'));
    $('#txForm').elements.date.value = S.data.today;
    $('#recForm').elements.startMonth.value = S.data.month;
    const all = [...new Set([...m.expenseCategories, ...m.incomeCategories])];
    const opts = `<option value="">All categories</option>${all.map((c) => `<option>${esc(c)}</option>`).join('')}`;
    $$('[data-catfilter]').forEach((s) => { s.innerHTML = opts; });
    $('#dCatFilter').innerHTML = opts;
    const tagOpts = `<option value="">No tag</option>${m.dailyTags.map((t) => `<option>${esc(t)}</option>`).join('')}`;
    $('#dTag').innerHTML = tagOpts;
    $('#rTag').innerHTML = tagOpts;
  }
  function fillSettings() {
    const u = user(S.data.me);
    const f = $('#settingsForm').elements;
    f.displayName.value = u.displayName;
    f.openingBalance.value = u.openingBalance;
    f.monthlyBudget.value = u.monthlyBudget === null ? '' : u.monthlyBudget;
    S.settingsFilled = true;
  }
  // Jump to the add-entry form with the right type, category and split option.
  function startEntry(type, { split = false, category = '' } = {}) {
    go('me');
    const form = $('#txForm');
    const f = form.elements;
    f.type.value = type;
    fillCats(form);
    if (category) f.category.value = category;
    splitVis(form);
    if (split && !form.querySelector('.splitwrap').hidden) f.split.checked = true;
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    f.amount.focus({ preventScroll: true });
  }
  function prefillSettle() {
    const c = splitBalance();
    go('me');
    const form = $('#txForm');
    const f = form.elements;
    f.type.value = c < 0 ? 'expense' : 'income';
    fillCats(form);
    f.category.value = 'Settle up';
    splitVis(form);
    f.amount.value = (Math.abs(c) / 100).toFixed(2);
    f.description.value = 'Settle up';
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    f.amount.focus({ preventScroll: true });
  }

  /* ---------- loading ---------- */
  async function loadDaily() {
    const dl = await api(`/api/daily?date=${encodeURIComponent(S.dailyDate)}`);
    if (dl.date === S.dailyDate) S.daily = dl;
  }
  const editingNow = () => S.goalEdit || S.editDaily !== null || S.slot !== null;

  async function refresh(force = false) {
    if (S.busy) return;
    S.busy = true;
    try {
      const [d, dl] = await Promise.all([api('/api/data'), api(`/api/daily?date=${encodeURIComponent(S.dailyDate)}`)]);
      S.data = d;
      await loadCal();
      if (dl.date === S.dailyDate) S.daily = dl;
      if (force || !editingNow()) render();
    } catch (e) {
      if (e.message !== 'Please log in.') toast(e.message, true);
    } finally {
      S.busy = false;
    }
  }

  const hideBoot = () => $('#boot').classList.add('gone');
  async function enter() {
    S.data = await api('/api/data');
    $('#auth').hidden = true;
    $('#main').hidden = false;
    S.month = S.data.month;
    S.dailyDate = S.data.today;
    S.calMonth = S.data.month;
    S.calSel = S.data.today;
    fillStatic();
    fillSettings();
    await loadDaily();
    await loadCal();
    calFormReset();
    S.countNext = true;
    render();
    hideBoot();
    playEnter($(`#tab-${S.tab}`));
    if (!S.poll) {
      S.poll = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 15000);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.data) refresh(); });
    }
  }

  function toggleAuth(view) {
    $('#loginForm').hidden = view !== 'login';
    $('#signupForm').hidden = view !== 'signup';
    $('#resetForm').hidden = view !== 'reset';
  }
  function showAuth() {
    $('#main').hidden = true;
    $('#auth').hidden = false;
    hideBoot();
    $('#toSignupWrap').hidden = !S.signupOpen;
    $('#toResetWrap').hidden = !S.resetOpen;
    if (S.signupOpen && S.userCount === 0) toggleAuth('signup');
  }

  /* ---------- events ---------- */
  document.addEventListener('click', async (e) => {
    // close dropdowns when clicking elsewhere
    if (!e.target.closest('.pop') && !e.target.closest('.gsearch')) closeMenus();
    const tab = e.target.closest('[data-tab]');
    if (tab) { go(tab.dataset.tab); return; }
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const a = el.dataset.action;
    const id = el.dataset.id;
    try {
      switch (a) {
        case 'theme': {
          const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
          document.documentElement.dataset.theme = next;
          try { localStorage.setItem('theme', next); } catch { /* ignore */ }
          const meta = $('meta[name="theme-color"]');
          if (meta) meta.content = next === 'light' ? '#EEECE5' : '#0B0B0B';
          break;
        }
        case 'logout': await api('/api/logout', { method: 'POST' }); location.reload(); break;
        case 'nav-open': document.body.classList.add('nav-open'); break;
        case 'nav-close': document.body.classList.remove('nav-open'); break;
        case 'menu': {
          const m = $(id === 'notif' ? '#notifMenu' : '#profMenu');
          closeMenus(m.id);
          m.classList.toggle('open');
          break;
        }
        case 'range': S.range = id; render(); break;
        case 'view-all': go('reports'); break;
        case 'qa':
          if (id === 'expense') startEntry('expense');
          else if (id === 'income') startEntry('income');
          else if (id === 'split') startEntry('expense', { split: true });
          else if (id === 'contribute') startEntry('expense', { category: 'Shared goal' });
          else if (id === 'goal') { S.goalEdit = true; S.tab === 'goals' ? render() : go('goals'); }
          else if (id === 'reports') go('reports');
          break;
        case 'goto-tx': {
          const t = S.data.tx.find((x) => x.id === Number(id));
          if (!t) break;
          const mode = t.userId === S.data.me ? 'me' : 'partner';
          const term = S.gq;
          S.month = t.date.slice(0, 7);
          S.q[mode] = term; S.cat[mode] = '';
          const box = $(`[data-search="${mode}"]`); if (box) box.value = term;
          const sel = $(`[data-catfilter="${mode}"]`); if (sel) sel.value = '';
          S.gq = ''; $('#gSearch').value = ''; closeMenus();
          if (S.tab === mode) render(); else go(mode);
          break;
        }
        case 'rp-person': S.rp.person = id; render(); break;
        case 'goal-new': S.goalEdit = true; go('goals'); render(); break;
        case 'show-signup': toggleAuth('signup'); break;
        case 'show-login': toggleAuth('login'); break;
        case 'show-reset': toggleAuth('reset'); break;
        case 'm-prev': S.month = prevM(S.month); render(); break;
        case 'm-next': S.month = nextM(S.month); render(); break;
        case 'm-now': S.month = S.data.month; render(); break;
        case 'cal-prev': S.calMonth = prevM(S.calMonth); await loadCal(); render(); break;
        case 'cal-next': S.calMonth = nextM(S.calMonth); await loadCal(); render(); break;
        case 'cal-today': S.calMonth = S.data.month; S.calSel = S.data.today; await loadCal(); render(); break;
        case 'cal-pick':
          S.calSel = id;
          if (!id.startsWith(S.calMonth)) { S.calMonth = id.slice(0, 7); await loadCal(); }
          if (!S.calEdit) $('#calForm').elements.date.value = id;
          render();
          break;
        case 'cal-add-day': calNew(null); break;
        case 'cal-new': calNew(id); break;
        case 'cal-edit': startCalEdit(Number(id)); break;
        case 'cal-cancel': calFormReset(); break;
        case 'cal-toggle':
          await api(`/api/calendar/${id}`, { method: 'PATCH', body: { done: el.checked } });
          await refresh(true);
          break;
        case 'slot-edit': S.slot = id; render(); break;
        case 'slot-cancel': S.slot = null; render(); break;
        case 'del-ask': S.confirm = `${el.dataset.kind}:${id}`; render(); break;
        case 'del-no': S.confirm = null; render(); break;
        case 'del-yes': {
          const base = { tx: '/api/tx/', rec: '/api/rec/', d: '/api/daily/', routine: '/api/routine/', cal: '/api/calendar/' }[el.dataset.kind];
          await api(base + id, { method: 'DELETE' });
          S.confirm = null;
          await refresh(true);
          break;
        }
        case 'routine-toggle':
          await api(`/api/routine/${id}`, { method: 'PATCH', body: { active: el.dataset.active === '1' } });
          await refresh(true);
          break;
        case 'rec-toggle':
          await api(`/api/rec/${id}`, { method: 'PATCH', body: { active: el.dataset.active === '1' } });
          await refresh(true);
          break;
        case 'goal-edit': S.goalEdit = true; render(); break;
        case 'goal-cancel': S.goalEdit = false; render(); break;
        case 'prefill-settle': prefillSettle(); break;
        case 'd-prev': S.dailyDate = addDays(S.dailyDate, -1); await loadDaily(); render(); break;
        case 'd-next': S.dailyDate = addDays(S.dailyDate, 1); await loadDaily(); render(); break;
        case 'd-today': S.dailyDate = S.data.today; await loadDaily(); render(); break;
        case 'd-toggle':
          await api(`/api/daily/${id}`, { method: 'PATCH', body: { done: el.checked } });
          await refresh(true);
          break;
        case 'd-edit': S.editDaily = Number(id); render(); break;
        case 'd-cancel': S.editDaily = null; render(); break;
        case 'd-save':
          await api(`/api/daily/${id}`, { method: 'PATCH', body: { text: $('#dEditText').value, tag: $('#dEditTag').value || null } });
          S.editDaily = null;
          await refresh(true);
          break;
        default: break;
      }
    } catch (err) {
      toast(err.message, true);
      if (a === 'd-toggle' || a === 'cal-toggle') el.checked = !el.checked; // put the checkbox back
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeMenus(); document.body.classList.remove('nav-open'); }
  });

  document.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const v = vals(f);
    const btn = f.querySelector('button[type="submit"]');
    if (btn) { btn.disabled = true; btn.classList.add('busy'); }
    try {
      switch (f.id) {
        case 'loginForm':
          await api('/api/login', { method: 'POST', body: { username: v.username, password: v.password } });
          f.reset();
          await enter();
          break;
        case 'signupForm':
          await api('/api/signup', { method: 'POST', body: v });
          f.reset();
          await enter();
          break;
        case 'resetForm':
          await api('/api/reset-password', { method: 'POST', body: { username: v.username, resetCode: v.resetCode, newPassword: v.newPassword } });
          f.reset();
          await enter();
          break;
        case 'passwordForm':
          if (v.newPassword !== v.confirmPassword) throw new Error('The two new passwords do not match.');
          await api('/api/password', { method: 'POST', body: { currentPassword: v.currentPassword, newPassword: v.newPassword } });
          f.reset();
          toast('Password changed.');
          break;
        case 'deleteForm':
          await api('/api/account', { method: 'DELETE', body: { password: v.password, confirm: v.confirm } });
          location.reload();
          break;
        case 'txForm':
          await api('/api/tx', { method: 'POST', body: { type: v.type, amount: v.amount, category: v.category, description: v.description, date: v.date, split: v.split === 'on' } });
          f.elements.amount.value = '';
          f.elements.description.value = '';
          f.elements.split.checked = false;
          S.month = v.date.slice(0, 7);
          toast('Entry added.');
          await refresh(true);
          break;
        case 'recForm':
          await api('/api/rec', { method: 'POST', body: { type: v.type, amount: v.amount, category: v.category, description: v.description, day: v.day, startMonth: v.startMonth, split: v.split === 'on' } });
          f.elements.amount.value = '';
          f.elements.description.value = '';
          toast('Repeating entry added.');
          await refresh(true);
          break;
        case 'settingsForm':
          await api('/api/settings', { method: 'PUT', body: { displayName: v.displayName, openingBalance: v.openingBalance, monthlyBudget: v.monthlyBudget } });
          toast('Settings saved.');
          await refresh(true);
          fillSettings();
          break;
        case 'goalForm':
          await api('/api/goal', { method: 'PUT', body: { title: v.title, target: v.goalTarget } });
          S.goalEdit = false;
          await refresh(true);
          break;
        case 'routineForm': {
          const body = { text: v.text, tag: v.tag || null, kind: v.kind };
          if (v.kind === 'monthly') body.monthDay = v.monthDay;
          else body.days = new FormData(f).getAll('day').map(Number);
          await api('/api/routine', { method: 'POST', body });
          f.elements.text.value = '';
          toast('Added to your checklist.');
          await refresh(true);
          break;
        }
        case 'calForm': {
          const body = { title: v.title, note: v.note, date: v.date, endDate: v.endDate || null, time: v.time || null };
          if (S.calEdit) {
            if (!body.title) delete body.title; // We met / Committed day keep their name
            await api(`/api/calendar/${S.calEdit}`, { method: 'PATCH', body });
            toast('Saved.');
          } else {
            const kind = f.elements.kind.value;
            await api('/api/calendar', { method: 'POST', body: { ...body, kind, forUser: kind === 'birthday' && v.forUser ? Number(v.forUser) : null } });
            toast('Added to the calendar.');
          }
          S.calSel = v.date;
          S.calMonth = v.date.slice(0, 7);
          calFormReset();
          await refresh(true);
          break;
        }
        case 'slotForm':
          await api('/api/calendar', { method: 'POST', body: { kind: f.dataset.kind, date: v.date, title: '', forUser: f.dataset.foruser ? Number(f.dataset.foruser) : null } });
          S.slot = null;
          toast('Saved.');
          await refresh(true);
          break;
        case 'dailyForm':
          await api('/api/daily', { method: 'POST', body: { date: S.dailyDate, text: v.text, tag: v.tag || null, txId: v.tag === 'Money' && v.txId ? Number(v.txId) : null } });
          f.elements.text.value = '';
          await refresh(true);
          break;
        default: break;
      }
    } catch (err) {
      toast(err.message, true);
    } finally {
      if (btn) { btn.disabled = false; btn.classList.remove('busy'); }
    }
  });

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'gSearch') { S.gq = t.value; closeMenus('gsMenu'); renderSearch(); return; }
    const s = t.dataset && t.dataset.search;
    if (s) { S.q[s] = t.value; render(); }
  });
  document.addEventListener('focusin', (e) => { if (e.target.id === 'gSearch' && S.gq.trim()) { closeMenus('gsMenu'); renderSearch(); } });
  document.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.dataset && t.dataset.catfilter) { S.cat[t.dataset.catfilter] = t.value; render(); return; }
    if (t.dataset && 'rpcat' in t.dataset) { S.rp.cat = t.value; render(); return; }
    if (t.id === 'dCatFilter') { S.dCat = t.value; render(); return; }
    if (t.id === 'dailyPick') {
      if (/^\d{4}-\d{2}-\d{2}$/.test(t.value)) {
        try { S.dailyDate = t.value; await loadDaily(); render(); } catch (err) { toast(err.message, true); }
      }
      return;
    }
    const form = t.form;
    if (form && (form.id === 'txForm' || form.id === 'recForm')) {
      if (t.name === 'type') fillCats(form); else if (t.name === 'category') splitVis(form);
    }
    if (t.id === 'calKind' || t.id === 'calWho') calFormSync();
    if (t.id === 'dTag') $('#dLinkWrap').hidden = t.value !== 'Money';
    if (t.id === 'rKind') {
      $('#rWeekly').hidden = t.value !== 'weekly';
      $('#rMonthly').hidden = t.value !== 'monthly';
    }
  });

  /* ---------- boot ---------- */
  function hydrateIcons() {
    $$('[data-ic]').forEach((el) => el.insertAdjacentHTML('afterbegin', ic(el.dataset.ic)));
    $('#gsIc').innerHTML = ic('search');
    $('#themeBtn').innerHTML = ic('sun', 'ic-sun') + ic('moon', 'ic-moon');
    $('#notifBtn').insertAdjacentHTML('afterbegin', ic('bell'));
    $('#sideMark').innerHTML = LOGO;
    $('#authMark').innerHTML = LOGO;
    $('#dlCsv').innerHTML = `${ic('download')}Download CSV`;
    $('#dlJson').innerHTML = `${ic('download')}Download JSON backup`;
  }

  (async function boot() {
    let theme = 'dark';
    try { const t = localStorage.getItem('theme'); if (t === 'light' || t === 'dark') theme = t; } catch { /* ignore */ }
    document.documentElement.dataset.theme = theme;
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.content = theme === 'light' ? '#EEECE5' : '#0B0B0B';
    hydrateIcons();
    C.initTips($('#tip'));
    const h = location.hash.slice(1);
    if (TABS.includes(h)) S.tab = h;
    try {
      const st = await (await fetch('/api/status')).json();
      S.signupOpen = st.signupOpen;
      S.userCount = st.userCount;
      S.resetOpen = st.resetOpen;
      S.hasSession = st.loggedIn !== false;
    } catch { S.hasSession = true; }
    if (!S.hasSession) { showAuth(); return; }
    try { await enter(); } catch { showAuth(); }
  })();
})();
