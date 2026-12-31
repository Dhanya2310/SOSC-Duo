'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../public/js/calendar.js');
const { holidaysForYear, goodFriday } = require('../lib/holidays');

test('grid has 42 days, Sunday first, covers the month', () => {
  const g = C.gridDates('2026-11'); // 1 Nov 2026 is a Sunday
  assert.equal(g.length, 42);
  assert.equal(g[0], '2026-11-01');
  const g2 = C.gridDates('2027-02'); // 1 Feb 2027 is a Monday
  assert.equal(g2[0], '2027-01-31');
  assert.ok(g2.includes('2027-02-28'));
});

test('yearly items repeat, never before their first year, and 29 Feb moves to 28 Feb', () => {
  const b = { kind: 'birthday', date: '2000-02-29' };
  assert.ok(C.occursOn(b, '2024-02-29'));
  assert.ok(C.occursOn(b, '2027-02-28'));
  assert.ok(!C.occursOn(b, '2027-03-01'));
  assert.ok(!C.occursOn({ kind: 'committed', date: '2026-05-10' }, '2025-05-10'));
  assert.ok(C.occursOn({ kind: 'committed', date: '2026-05-10' }, '2030-05-10'));
  assert.ok(!C.occursOn({ kind: 'met', date: '2026-05-10' }, '2027-05-10')); // meetings do not repeat
  assert.ok(C.occursOn({ kind: 'met', date: '2026-05-10' }, '2026-05-10'));
});

test('multi-day events cover every day in range', () => {
  const e = { kind: 'exam', date: '2026-12-01', endDate: '2026-12-05' };
  assert.ok(C.occursOn(e, '2026-12-03'));
  assert.ok(C.occursOn(e, '2026-12-05'));
  assert.ok(!C.occursOn(e, '2026-12-06'));
  assert.ok(!C.occursOn({ kind: 'event', date: '2026-12-01' }, '2026-12-02'));
});

test('since() counts years, months and days', () => {
  assert.deepEqual(C.since('2024-01-31', '2026-03-01'), { y: 2, m: 1, d: 1 });
  assert.deepEqual(C.since('2025-11-25', '2026-11-25'), { y: 1, m: 0, d: 0 });
  assert.deepEqual(C.since('2026-01-10', '2026-01-09'), null);
});

test('nextYearly() gives the next anniversary and its number', () => {
  const ev = { kind: 'committed', date: '2023-12-02' };
  assert.deepEqual(C.nextYearly(ev, '2026-11-25'), { date: '2026-12-02', days: 7, n: 3 });
  assert.deepEqual(C.nextYearly(ev, '2026-12-02'), { date: '2026-12-02', days: 0, n: 3 });
  assert.deepEqual(C.nextYearly(ev, '2026-12-03'), { date: '2027-12-02', days: 364, n: 4 });
});

test('itemsOn merges holidays and events; upcoming skips done to-dos', () => {
  const holidays = { 2026: [{ date: '2026-12-25', name: 'Christmas' }] };
  const events = [
    { id: 1, kind: 'todo', title: 'a', date: '2026-12-25', done: true },
    { id: 2, kind: 'exam', title: 'b', date: '2026-12-25', time: '10:00' },
    { id: 3, kind: 'milestone', title: 'c', date: '2026-12-25' },
  ];
  const on = C.itemsOn('2026-12-25', events, holidays);
  assert.equal(on[0].kind, 'holiday');
  assert.equal(on.length, 4);
  const up = C.upcoming(events, holidays, '2026-12-24', 3).map((x) => x.item.title);
  assert.deepEqual(up, ['Christmas', 'b']);
});

test('holidays: fixed dates, Good Friday computed, festival years', () => {
  assert.equal(goodFriday(2026), '04-03');
  assert.equal(goodFriday(2027), '03-26');
  assert.equal(goodFriday(2025), '04-18');
  const h26 = holidaysForYear(2026);
  assert.ok(h26.some((h) => h.date === '2026-11-08' && h.name === 'Diwali'));
  assert.ok(h26.some((h) => h.date === '2026-11-01' && h.name === 'Karnataka Rajyotsava'));
  assert.ok(holidaysForYear(2030).some((h) => h.date === '2030-08-15'));
  assert.deepEqual(holidaysForYear(1800), []);
  const sorted = h26.map((h) => h.date);
  assert.deepEqual(sorted, [...sorted].sort());
});

test('upcoming lists a multi-day item only once', () => {
  const events = [{ id: 7, kind: 'exam', title: 'Finals', date: '2026-12-01', endDate: '2026-12-04' }];
  const up = C.upcoming(events, {}, '2026-12-02', 10);
  assert.equal(up.length, 1);
  assert.equal(up[0].date, '2026-12-02');
});
