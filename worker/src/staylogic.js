/**
 * THE STAY PAGE'S PURE LOGIC — matching, dates and unit resolution.
 *
 * Split out of guest.js for one reason: guest.js imports guest.html, which only
 * Wrangler's bundler can resolve, so nothing in it can be imported by a plain
 * `node` test. This file has no imports at all, which makes the part that
 * decides whether a stranger gets into a guest's booking testable on its own
 * (scripts/stay-tests.mjs) without a Worker, a database or a PIN.
 */

/* ── Matching what the guest types ──
   Phone: compare the last ten digits. The column keeps whatever the host or an
   OTA email wrote — '+91 98765 43210', '098765 43210', '9876543210' — and a
   guest types it however they remember it. Ten digits is the Indian mobile
   number itself, with country code and separators stripped from both sides.

   Anything shorter than ten digits never matches, so a blank or a stray '91'
   cannot slip past; a stored number too short to be a mobile matches nothing. */
export const digitsOf = (s) => String(s || '').replace(/\D/g, '');
export function phoneMatches(typed, stored) {
  const a = digitsOf(typed).slice(-10), b = digitsOf(stored).slice(-10);
  return a.length === 10 && b.length === 10 && a === b;
}

/* First name: the first word of the name on the booking, folded for case and
   accents. Either guest named on the booking can open it — a co-guest holding
   the link should not be locked out of the Wi-Fi because the booking is in
   someone else's name. */
export const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
export const firstWord = (s) => fold(s).split(/\s+/)[0] || '';
export function nameMatches(typed, lead, co) {
  const t = firstWord(typed);
  if (!t) return false;
  return t === firstWord(lead) || (!!fold(co) && t === firstWord(co));
}

/* ── Dates ──
   Every date in the database is a plain 'YYYY-MM-DD' with no zone, written by
   people working in IST. Compared against UTC "today", a check-in would flip a
   day early for five and a half hours every night, so "today" is computed in
   IST rather than taken from the server's clock. */
export const IST_MS = 5.5 * 60 * 60 * 1000;
export const istToday = (now = Date.now()) => new Date(now + IST_MS).toISOString().slice(0, 10);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/* '2026-12-25' -> { weekday: 'Friday', day: '25', month: 'December' }.
   Rejects anything that is not a real calendar date, so '2026-02-31' is absent
   rather than silently rolled forward to 3 March. */
export function dateParts(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (isNaN(d.getTime())) return null;
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
  return { iso: String(iso).trim(), weekday: DAYS[d.getUTCDay()], day: String(+m[3]), month: MONTHS[+m[2] - 1], year: m[1] };
}

export function nightsBetween(a, b) {
  const x = dateParts(a), y = dateParts(b);
  if (!x || !y) return null;
  const ms = Date.parse(y.iso + 'T00:00:00Z') - Date.parse(x.iso + 'T00:00:00Z');
  return ms >= 0 ? Math.round(ms / 86400000) : null;
}

/* The door code waits for the day: a link sent at booking time should not
   carry a working code for three weeks. */
export function entryIsVisible(checkinDate, today = istToday()) {
  const ci = String(checkinDate || '').trim();
  if (!dateParts(ci)) return false;
  return today >= ci;
}

/* The flat the guest actually sleeps in. On a cross-unit booking the row is
   filed under the unit whose listing took it, and `stay_property` names the one
   they were housed in — that is the flat whose door code and Wi-Fi they need,
   so it wins wherever it is set (see migrations/0008_cross_unit_split.sql). */
export const stayPropertyOf = (b) => String((b && b.stay_property) || '').trim() || String((b && b.property) || '').trim();

/* 'Spira 3028' / 'SPIRA-3028' -> '3028', for a title a guest recognises from
   the building's own door numbering. Falls back to the whole name. */
export const unitNumberOf = (name) => (String(name || '').match(/\d{3,4}/) || [String(name || '')])[0];

/* Facts the page knows how to place. Anything else the host has stored against
   the flat is ignored rather than dumped on the guest; `nearby` is read if
   present and simply absent until someone fills it in (property_facts is
   free-form key/value, so no migration adds it). */
export const FACTS = [
  'address', 'map_link', 'landmark', 'nearby', 'coords',
  'wifi_name', 'wifi_password', 'parking', 'entry', 'lockbox_code', 'house_rules',
];

/* The house rules every flat is let on. A flat may override them with its own
   `house_rules` fact; these are what a guest sees when it has none, so that the
   section is never silently missing from a stay page.
 *
 * Edit this list to change the rules for every flat at once. They are stated
 * as the booking terms already imply — nothing here is a new restriction. */
export const DEFAULT_HOUSE_RULES = [
  'No smoking anywhere inside the flat, including the balcony.',
  'No parties, events or loud music.',
  'Quiet hours between 10 PM and 7 AM, out of respect for the neighbours.',
  'Only the guests named on the booking may stay overnight.',
  'Every guest needs a valid photo ID at check-in, as the law requires.',
  'Please treat the flat as your own and tell us at once if something breaks.',
];

/* 'lat,lng' -> [lat, lng], for the map preview. Anything that is not a pair of
   real coordinates is absent rather than a map of the sea off West Africa. */
export function parseCoords(s) {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(String(s || ''));
  if (!m) return null;
  const lat = parseFloat(m[1]), lng = parseFloat(m[2]);
  if (!(lat >= -90 && lat <= 90) || !(lng >= -180 && lng <= 180)) return null;
  if (lat === 0 && lng === 0) return null;
  return [lat, lng];
}
