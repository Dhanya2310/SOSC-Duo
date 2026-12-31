
## UI notes

The interface is a black + burnt-orange dashboard (dark by default, light theme available via the toggle).
It is plain HTML/CSS/JS with no build step and no extra dependencies:

- `public/index.html` – layout shell (sidebar, top bar, pages)
- `public/style.css` – design tokens for both themes, components, responsive rules
- `public/app.js` – state, rendering and API calls
- `public/js/icons.js` – inlined Lucide icons; `public/js/charts.js` – line, bar and donut charts
- Fonts (Inter, Manrope) load from Google Fonts; the app falls back to system fonts if offline.

## Calendar

The **Calendar** tab is shared by both of you: either person can add, edit or delete anything.

- Month grid with built-in holidays (fixed-date ones for any year, Good Friday computed, and festival dates for 2026–2027 in `lib/holidays.js`). Festival dates can shift by a day with moon sighting, so add or fix holidays yourselves with the **Holiday** type.
- Events, exams, tests (optional time, optional end date for several days) and shared to-dos you can tick off.
- **Our days**: one Met day, one Committed day (with "years, months, days" counters and the next anniversary) and a birthday for each of you. Saving again replaces the date. Other birthdays can be added too and repeat every year.
- **Completed together**: courses, goals and other wins.
- Upcoming items, today/tomorrow reminders in the bell menu, and a "Coming up" card on the dashboard.

The light theme has a new green look with a hero on the dashboard. Switch themes with the sun/moon button.
