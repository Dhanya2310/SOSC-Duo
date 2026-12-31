'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../lib/dates');

test('daysInMonth handles leap years', () => {
  assert.equal(D.daysInMonth(2024, 2), 29);
  assert.equal(D.daysInMonth(2025, 2), 28);
  assert.equal(D.daysInMonth(2000, 2), 29);
  assert.equal(D.daysInMonth(2100, 2), 28);
  assert.equal(D.daysInMonth(2026, 4), 30);
  assert.equal(D.daysInMonth(2026, 12), 31);
});

test('validators reject bad input', () => {
  assert.equal(D.isValidDate('2024-02-29'), true);
  assert.equal(D.isValidDate('2025-02-29'), false);
  assert.equal(D.isValidDate('2025-13-01'), false);
  assert.equal(D.isValidDate('2025-1-01'), false);
  assert.equal(D.isValidDate(20250101), false);
  assert.equal(D.isValidMonth('2026-11'), true);
  assert.equal(D.isValidMonth('2026-00'), false);
  assert.equal(D.isValidMonth('2026-11-01'), false);
  assert.equal(D.isValidMonth('1999-12'), false);
});

test('day 31 becomes the last day of shorter months', () => {
  assert.equal(D.dueDate('2026-01', 31), '2026-01-31');
  assert.equal(D.dueDate('2026-02', 31), '2026-02-28');
  assert.equal(D.dueDate('2024-02', 31), '2024-02-29');
  assert.equal(D.dueDate('2026-04', 31), '2026-04-30');
  assert.equal(D.dueDate('2026-02', 30), '2026-02-28');
  assert.equal(D.dueDate('2026-03', 5), '2026-03-05');
});

test('nextMonth and prevMonth cross year boundaries', () => {
  assert.equal(D.nextMonth('2026-12'), '2027-01');
  assert.equal(D.prevMonth('2026-01'), '2025-12');
  assert.equal(D.nextMonth('2026-02'), '2026-03');
});

test('missed months are all posted', () => {
  const r = D.dueEntries({ startMonth: '2026-01', day: 15, today: '2026-03-20' });
  assert.deepEqual(r.map((x) => x.date), ['2026-01-15', '2026-02-15', '2026-03-15']);
});

test('current month is not posted before its day', () => {
  const r = D.dueEntries({ startMonth: '2026-01', day: 15, today: '2026-03-10' });
  assert.deepEqual(r.map((x) => x.month), ['2026-01', '2026-02']);
});

test('day 31 across short months', () => {
  const r = D.dueEntries({ startMonth: '2026-01', day: 31, today: '2026-03-31' });
  assert.deepEqual(r.map((x) => x.date), ['2026-01-31', '2026-02-28', '2026-03-31']);
  const leap = D.dueEntries({ startMonth: '2024-02', day: 31, today: '2024-02-29' });
  assert.deepEqual(leap.map((x) => x.date), ['2024-02-29']);
});

test('resuming does not back-fill paused months', () => {
  const r = D.dueEntries({
    startMonth: '2026-01', resumeFrom: '2026-05', lastPostedMonth: '2026-02', day: 10, today: '2026-06-20',
  });
  assert.deepEqual(r.map((x) => x.month), ['2026-05', '2026-06']);
});

test('already posted months are never posted again', () => {
  const none = D.dueEntries({ startMonth: '2026-01', lastPostedMonth: '2026-03', day: 5, today: '2026-04-04' });
  assert.deepEqual(none, []);
  const one = D.dueEntries({ startMonth: '2026-01', lastPostedMonth: '2026-03', day: 5, today: '2026-04-05' });
  assert.deepEqual(one.map((x) => x.month), ['2026-04']);
});

test('future start month posts nothing, and results are repeatable', () => {
  const input = { startMonth: '2027-01', day: 1, today: '2026-11-22' };
  assert.deepEqual(D.dueEntries(input), []);
  const again = { startMonth: '2026-01', day: 1, today: '2026-05-02' };
  assert.deepEqual(D.dueEntries(again), D.dueEntries(again));
});

test('addDays and prevDay use calendar dates', () => {
  assert.equal(D.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(D.prevDay('2024-03-01'), '2024-02-29');
  assert.equal(D.prevDay('2025-03-01'), '2025-02-28');
});

test('todayIn respects the timezone', () => {
  const t = new Date('2026-11-21T20:00:00Z');
  assert.equal(D.todayIn('Asia/Kolkata', t), '2026-11-22');
  assert.equal(D.todayIn('UTC', t), '2026-11-21');
});

test('streak counts from today when today is done', () => {
  const s = new Set(['2026-11-22', '2026-11-21', '2026-11-20', '2026-11-18']);
  assert.equal(D.streak(s, '2026-11-22'), 3);
});

test('streak is forgiving until today has a done item', () => {
  assert.equal(D.streak(new Set(['2026-11-21', '2026-11-20']), '2026-11-22'), 2);
  assert.equal(D.streak(new Set(['2026-11-20']), '2026-11-22'), 0);
});

test('streak crosses a leap day', () => {
  const s = new Set(['2024-03-01', '2024-02-29', '2024-02-28']);
  assert.equal(D.streak(s, '2024-03-01'), 3);
});