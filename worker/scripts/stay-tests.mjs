/**
 * The guest stay page's gate — pure tests, no Worker, no database, no PIN.
 *
 *   node scripts/stay-tests.mjs
 *
 * Unlike split-tests.mjs and rbac-tests.mjs, this suite needs nothing running:
 * everything it checks lives in src/staylogic.js, which has no imports. That is
 * deliberate. The logic here decides whether a stranger holding a forwarded
 * link gets into a guest's booking — the Wi-Fi password and the door code — so
 * it should be checkable on any machine, including one without the production
 * PIN, rather than only as part of an integration run somebody has to set up.
 */
import {
  phoneMatches, nameMatches, dateParts, nightsBetween,
  istToday, entryIsVisible, stayPropertyOf, unitNumberOf,
} from '../src/staylogic.js';

let pass = 0, fail = 0;
const eq = (got, want, what) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) { pass++; return; }
  fail++;
  console.error(`✗ ${what}\n    got  ${a}\n    want ${b}`);
};
const ok = (cond, what) => eq(!!cond, true, what);
const no = (cond, what) => eq(!!cond, false, what);

/* ── Phone ── */
ok(phoneMatches('9876543210', '+91 98765 43210'), 'bare 10 digits matches a stored +91 number');
ok(phoneMatches('+91 98765 43210', '9876543210'), 'typed +91 matches a stored bare number');
ok(phoneMatches('098765 43210', '9876543210'), 'a leading zero is ignored');
ok(phoneMatches('  98765-43210  ', '91-9876543210'), 'spaces and dashes are ignored');
no(phoneMatches('9876543211', '9876543210'), 'one wrong digit does not match');
no(phoneMatches('', '9876543210'), 'a blank number never matches');
no(phoneMatches('43210', '9876543210'), 'a partial number never matches');
no(phoneMatches('9876543210', ''), 'nothing matches a booking with no number on it');
no(phoneMatches('91', '9876543210'), 'a stray country code never matches');
/* The last-ten rule accepts any country-code prefix by design — '91…',
   '0091…', a stray '00' from a pasted contact — because the ten digits after
   it are the number itself, and those are what the guest has to know. */
ok(phoneMatches('00919876543210', '9876543210'), 'any dialling prefix is accepted ahead of the ten digits');
no(phoneMatches('9876543210', '9876543219'), 'the tenth digit still has to match');

/* ── Name ── */
ok(nameMatches('Priya', 'Priya Sharma', ''), 'the lead guest first name matches');
ok(nameMatches('priya', 'Priya Sharma', ''), 'case does not matter');
ok(nameMatches('  PRIYA  ', 'Priya Sharma', ''), 'surrounding space does not matter');
ok(nameMatches('Priya Sharma', 'Priya Sharma', ''), 'typing the full name still matches on the first word');
ok(nameMatches('Rahul', 'Priya Sharma', 'Rahul Mehta'), 'the co-guest can open it too');
ok(nameMatches('José', 'Jose Garcia', ''), 'accents fold to the plain letter');
ok(nameMatches('Jose', 'José Garcia', ''), 'and fold the other way round');
no(nameMatches('Sharma', 'Priya Sharma', ''), 'the surname is not the first name');
no(nameMatches('', 'Priya Sharma', ''), 'a blank name never matches');
no(nameMatches('   ', 'Priya Sharma', ''), 'whitespace is not a name');
no(nameMatches('Priyanka', 'Priya Sharma', ''), 'a longer name that starts the same does not match');
no(nameMatches('Rahul', 'Priya Sharma', ''), 'no co-guest means no co-guest match');

/* ── Dates ── */
eq(dateParts('2026-12-25'), { iso: '2026-12-25', weekday: 'Friday', day: '25', month: 'December', year: '2026' }, 'a date is spelled out');
eq(dateParts(''), null, 'a blank date is absent');
eq(dateParts('25-12-2026'), null, 'a non-ISO date is absent');
eq(dateParts('2026-02-31'), null, 'an impossible date is absent, not rolled forward');
eq(nightsBetween('2026-12-20', '2026-12-25'), 5, 'five nights');
eq(nightsBetween('2026-12-20', '2026-12-20'), 0, 'a day-use booking is zero nights');
eq(nightsBetween('2026-12-25', '2026-12-20'), null, 'a reversed range is absent rather than negative');
eq(nightsBetween('2026-12-20', ''), null, 'a missing checkout gives no night count');

/* IST, not UTC: 23:30 UTC on the 24th is already the 25th in Delhi. */
eq(istToday(Date.parse('2026-12-24T23:30:00Z')), '2026-12-25', 'late UTC evening is already tomorrow in IST');
eq(istToday(Date.parse('2026-12-24T10:00:00Z')), '2026-12-24', 'UTC midday is the same day in IST');

/* ── The door code's day ── */
no(entryIsVisible('2026-12-25', '2026-12-24'), 'the entry code is held back the day before');
ok(entryIsVisible('2026-12-25', '2026-12-25'), 'the entry code appears on check-in day');
ok(entryIsVisible('2026-12-25', '2026-12-27'), 'and stays visible during the stay');
no(entryIsVisible('', '2026-12-25'), 'a booking with no check-in date never shows a code');
no(entryIsVisible('not a date', '2026-12-25'), 'an unparseable check-in date never shows a code');

/* ── Which flat ── */
eq(stayPropertyOf({ property: 'Spira 3028', stay_property: '' }), 'Spira 3028', 'the booked unit when there is no split');
eq(stayPropertyOf({ property: 'Spira 3028', stay_property: 'Spira 2212' }), 'Spira 2212', 'the stay unit wins on a cross-unit booking');
eq(stayPropertyOf({ property: 'Spira 3028', stay_property: '   ' }), 'Spira 3028', 'a blank stay unit is not a unit');
eq(stayPropertyOf({}), '', 'an empty row resolves to nothing');
eq(unitNumberOf('Spira 3028'), '3028', 'the door number comes out of the name');
eq(unitNumberOf('SPIRA-2212'), '2212', 'with a dash too');
eq(unitNumberOf('The Garden Flat'), 'The Garden Flat', 'a name with no number is used whole');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
