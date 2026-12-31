'use strict';
// Built-in holidays for the calendar (India / Karnataka flavoured).
//  - FIXED: same date every year, so they work for any year.
//  - Good Friday is computed from Easter (Gregorian computus), so it also works for any year.
//  - FESTIVALS: moon-based dates that move every year. Only years listed here are covered;
//    sources can differ by a day (moon sighting), so the app tells people to double-check.
// Anything missing can be added by the two of you as a custom "Holiday" in the calendar.

const FIXED = [
  ['01-01', "New Year's Day"],
  ['01-26', 'Republic Day'],
  ['04-14', 'Ambedkar Jayanti'],
  ['05-01', 'May Day'],
  ['08-15', 'Independence Day'],
  ['10-02', 'Gandhi Jayanti'],
  ['11-01', 'Karnataka Rajyotsava'],
  ['12-25', 'Christmas'],
];

const FESTIVALS = {
  2026: [
    ['02-15', 'Maha Shivaratri'],
    ['03-04', 'Holi'],
    ['03-19', 'Ugadi'],
    ['03-21', 'Eid-ul-Fitr'],
    ['03-26', 'Ram Navami'],
    ['03-31', 'Mahavir Jayanti'],
    ['08-26', 'Milad-un-Nabi'],
    ['08-28', 'Raksha Bandhan'],
    ['09-04', 'Janmashtami'],
    ['09-14', 'Ganesh Chaturthi'],
    ['10-20', 'Dussehra'],
    ['11-08', 'Diwali'],
    ['11-24', "Guru Nanak's Birthday"],
  ],
  2027: [
    ['03-10', 'Eid-ul-Fitr'],
    ['06-16', 'Muharram'],
    ['08-25', 'Janmashtami'],
    ['09-04', 'Ganesh Chaturthi'],
    ['10-09', 'Dussehra'],
    ['10-29', 'Diwali'],
    ['11-14', "Guru Nanak's Birthday"],
  ],
};

const pad = (n) => String(n).padStart(2, '0');

// Easter Sunday (Anonymous Gregorian algorithm) -> { month, day }
function easter(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

function goodFriday(year) {
  const { month, day } = easter(year);
  const d = new Date(Date.UTC(year, month - 1, day - 2));
  return `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function holidaysForYear(year) {
  if (!Number.isInteger(year) || year < 1970 || year > 2100) return [];
  const list = [...FIXED, ['GF', 'Good Friday'], ...(FESTIVALS[year] || [])]
    .map(([md, name]) => [md === 'GF' ? goodFriday(year) : md, name]);
  return list
    .map(([md, name]) => ({ date: `${year}-${md}`, name }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

module.exports = { holidaysForYear, goodFriday };
