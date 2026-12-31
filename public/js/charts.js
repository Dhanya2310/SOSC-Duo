/* Dependency-free chart builders. Charts are mostly HTML/CSS (so text stays crisp and
   responsive); only the line and the donut are SVG. Every chart returns an HTML string. */
(() => {
  'use strict';
  const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr0 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
  const rupees = (n) => inr0.format(Math.round(n));
  let uid = 0;

  // Short axis labels in the Indian style: 2k, 1.5L, 2Cr.
  function compact(n) {
    const a = Math.abs(n);
    const t = (v, u) => `${Math.round(v * 10) / 10}${u}`.replace('.0', '');
    if (a >= 1e7) return `₹${t(n / 1e7, 'Cr')}`;
    if (a >= 1e5) return `₹${t(n / 1e5, 'L')}`;
    if (a >= 1e3) return `₹${t(n / 1e3, 'k')}`;
    return `₹${Math.round(n)}`;
  }

  // Axis with 4 equal steps and friendly numbers.
  function axis(max) {
    if (!(max > 0)) return { step: 250, top: 1000 };
    const raw = max / 4;
    const p = 10 ** Math.floor(Math.log10(raw));
    const f = [1, 2, 2.5, 5, 10].find((x) => x * p >= raw);
    return { step: f * p, top: f * p * 4 };
  }
  const yAxis = (top) => `<div class="cy">${[0, 1, 2, 3, 4].map((i) => `<span style="bottom:${i * 25}%">${compact((top / 4) * i)}</span>`).join('')}</div>`;
  const grid = () => `<div class="cgrid">${[1, 2, 3, 4].map((i) => `<i style="bottom:${i * 25}%"></i>`).join('')}</div>`;
  const empty = (msg) => `<div class="cempty">${esc(msg)}</div>`;

  /* points: [{ label, value, tip }] */
  function line(points, { empty: msg = 'No spending in this period.', showEvery } = {}) {
    if (!points.length || points.every((p) => !p.value)) return empty(msg);
    const n = points.length;
    const { top } = axis(Math.max(...points.map((p) => p.value)));
    const xs = points.map((_, i) => (n === 1 ? 50 : (i / (n - 1)) * 100));
    const ys = points.map((p) => 100 - (p.value / top) * 100);
    let d = `M${xs[0].toFixed(2)} ${ys[0].toFixed(2)}`;
    for (let i = 1; i < n; i += 1) {
      const mx = (xs[i - 1] + xs[i]) / 2;
      d += ` C${mx.toFixed(2)} ${ys[i - 1].toFixed(2)} ${mx.toFixed(2)} ${ys[i].toFixed(2)} ${xs[i].toFixed(2)} ${ys[i].toFixed(2)}`;
    }
    const area = `${d} L${xs[n - 1].toFixed(2)} 100 L${xs[0].toFixed(2)} 100 Z`;
    const gid = `lg${(uid += 1)}`;
    const step = showEvery || Math.max(1, Math.ceil(n / 7));
    const colW = n === 1 ? 100 : 100 / (n - 1);
    const cols = points.map((p, i) => {
      const left = n === 1 ? 0 : Math.max(0, xs[i] - colW / 2);
      const w = n === 1 ? 100 : Math.min(colW, 100 - left, xs[i] + colW / 2 - left);
      return `<div class="lcol" style="left:${left}%;width:${w}%" data-tip="${esc(p.tip)}"><i class="ldot${i === n - 1 ? ' on' : ''}" style="bottom:${100 - ys[i]}%;left:${((xs[i] - left) / w) * 100}%"></i></div>`;
    }).join('');
    const labels = points.map((p, i) => ((i % step === 0 || (i === n - 1 && (n - 1) % step >= Math.ceil(step / 2)))
      ? `<span style="left:${xs[i]}%">${esc(p.label)}</span>` : '')).join('');
    return `<div class="chart lc">${yAxis(top)}<div class="cmain"><div class="cplot">${grid()}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--accent);stop-opacity:.34"/><stop offset="1" style="stop-color:var(--accent);stop-opacity:0"/></linearGradient></defs>
      <path class="larea" d="${area}" fill="url(#${gid})"/><path class="lline" d="${d}" pathLength="1"/></svg>${cols}</div><div class="cx">${labels}</div></div></div>`;
  }

  /* groups: [{ label, tip, bars: [{ value, cls }] }] */
  function bars(groups, { empty: msg = 'Nothing to show for this period.' } = {}) {
    const max = Math.max(0, ...groups.flatMap((g) => g.bars.map((b) => b.value)));
    if (!(max > 0)) return empty(msg);
    const { top } = axis(max);
    const n = groups.length;
    const step = Math.max(1, Math.ceil(n / 8));
    return `<div class="chart bc">${yAxis(top)}<div class="cmain"><div class="cplot">${grid()}<div class="bgroups">${groups.map((g, i) => `
      <div class="bg" style="--i:${i}" data-tip="${esc(g.tip)}"><div class="bbars">${g.bars.map((b) => `<span class="bar-v ${b.cls}" style="height:${Math.max(0.6, (b.value / top) * 100)}%"></span>`).join('')}</div></div>`).join('')}</div></div>
      <div class="cx cx-flex">${groups.map((g, i) => `<span>${i % step === 0 ? esc(g.label) : ''}</span>`).join('')}</div></div></div>`;
  }

  /* slices: [{ label, value, color, tip }]; centre: { top, bottom } */
  function donut(slices, centre, { empty: msg = 'No spending in this period.' } = {}) {
    const total = slices.reduce((s, x) => s + x.value, 0);
    if (!(total > 0)) return empty(msg);
    let acc = 0;
    const r = 15.9155; // circumference = 100, so dash lengths are percentages
    const segs = slices.map((s, i) => {
      const len = (s.value / total) * 100;
      const gap = slices.length > 1 ? Math.min(0.9, len * 0.2) : 0;
      const el = `<circle class="dseg" cx="21" cy="21" r="${r}" fill="none" stroke-width="5.2" stroke-dasharray="${Math.max(0, len - gap).toFixed(2)} ${(100 - len + gap).toFixed(2)}" stroke-dashoffset="${(-acc).toFixed(2)}" style="stroke:${s.color};--d:${i * 70}ms" data-tip="${esc(s.tip)}"/>`;
      acc += len;
      return el;
    }).join('');
    return `<div class="donut"><div class="dwrap"><svg viewBox="0 0 42 42" role="img" aria-label="Spending by category"><circle cx="21" cy="21" r="${r}" fill="none" class="dtrack" stroke-width="5.2"/><g transform="rotate(-90 21 21)">${segs}</g></svg>
      <div class="dcentre"><span>${esc(centre.top)}</span><small>${esc(centre.bottom)}</small></div></div>
      <ul class="dlegend">${slices.map((s) => `<li><i style="background:${s.color}"></i><span class="dl-n">${esc(s.label)}</span><b>${esc(s.pct)}</b></li>`).join('')}</ul></div>`;
  }

  /* ---- number counting (runs once when asked; honours reduced motion) ---- */
  const reduce = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function countUp(root, format) {
    if (reduce()) return;
    root.querySelectorAll('[data-count]').forEach((el) => {
      const to = Number(el.dataset.count);
      if (!Number.isFinite(to) || to === 0) return;
      const t0 = performance.now();
      const dur = 650;
      const tick = (t) => {
        const k = Math.min(1, (t - t0) / dur);
        const e = 1 - (1 - k) ** 3;
        if (k < 1) { el.textContent = format(Math.round(to * e)); requestAnimationFrame(tick); } else el.textContent = format(to);
      };
      requestAnimationFrame(tick);
    });
  }

  /* ---- tooltips (one shared element, event delegation) ---- */
  function initTips(tipEl) {
    const place = (e) => {
      const r = tipEl.getBoundingClientRect();
      const x = Math.min(Math.max(8, e.clientX - r.width / 2), window.innerWidth - r.width - 8);
      const y = e.clientY - r.height - 14 < 8 ? e.clientY + 18 : e.clientY - r.height - 14;
      tipEl.style.transform = `translate(${x}px,${y}px)`;
    };
    const over = (e) => {
      const t = e.target.closest && e.target.closest('[data-tip]');
      if (!t) { tipEl.classList.remove('show'); return; }
      tipEl.textContent = t.dataset.tip;
      tipEl.classList.add('show');
      place(e);
    };
    document.addEventListener('pointermove', over);
    document.addEventListener('pointerdown', over);
    document.addEventListener('pointerleave', () => tipEl.classList.remove('show'));
    document.addEventListener('scroll', () => tipEl.classList.remove('show'), { passive: true });
  }

  window.DLC = { line, bars, donut, countUp, initTips, compact, rupees, esc };
})();
