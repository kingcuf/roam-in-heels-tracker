/**
 * THE STAY PAGE — one page per booking, for the guest.
 *
 * A guest gets a link (the host copies it from the booking's Details tab) and
 * opens it on their phone. It shows their own stay: the flat they are in, its
 * photographs, when they arrive and leave, the Wi-Fi, how to get in, where to
 * park, the house rules and what is nearby. Nothing financial, nothing about
 * any other booking, nothing about the business.
 *
 * ── Why the shell holds no data ──
 * `albumPage` interpolates its data straight into the HTML, which is right for
 * an album: the photographs ARE the page and the token is the whole gate. This
 * page is different. It carries the Wi-Fi password and the door code, so the
 * link alone must not be enough — the host will paste it into WhatsApp, where
 * it can be forwarded on, screenshotted, or read off a stolen phone.
 *
 * So the page is served as a static shell with no booking data in it at all,
 * and the data arrives from ?action=stayData only after the guest proves who
 * they are. A stranger holding the link gets a sign-in form and nothing else;
 * "view source" shows them the same form. Interpolating the booking into the
 * HTML would have made the sign-in theatre.
 *
 * ── The two locks ──
 *   1. An HMAC token in the link, same scheme as the photo album, in its own
 *      'stay/' namespace so an album token cannot open a stay page and vice
 *      versa. This stops the booking row id from being walked (?b=1, ?b=2, …).
 *   2. The guest's own first name plus their mobile number, checked against
 *      the booking. Weak on its own — a first name is guessable and a phone
 *      number is often known — which is exactly why it is the SECOND lock and
 *      not the only one, and why failures feed the same IP throttle that
 *      guards the owner's PIN.
 *
 * The door code is held back until check-in day (see `entryVisible`): a link
 * sent at the time of booking should not carry a working door code for three
 * weeks. The Wi-Fi password is not held back — it is useless without being in
 * the flat, and a guest standing at the door with no internet needs it.
 */

import {
  phoneMatches, nameMatches, dateParts, nightsBetween,
  istToday, entryIsVisible, stayPropertyOf, unitNumberOf, FACTS,
  DEFAULT_HOUSE_RULES, parseCoords,
} from './staylogic.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ── The link's token ──
   Mirrors photos.js `tokenFor` deliberately: same secret, same truncation,
   different namespace. Twelve bytes is 96 bits of HMAC — not guessable, and
   short enough that the whole link still fits in a WhatsApp message without
   wrapping. */
export async function stayTokenFor(env, row) {
  const secret = String(env.MIRROR_SECRET || env.PIN || 'spira');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('stay:' + secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('stay/' + row));
  return [...new Uint8Array(sig)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function same(a, b) {   // constant-time-ish compare of two hex strings
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/* The link the host copies. Built here so the client never holds the secret. */
export async function stayLinkFor(env, row, origin) {
  const r = Number(row);
  if (!r) return '';
  return `${origin}/?action=stay&b=${r}&t=${await stayTokenFor(env, r)}`;
}


/* ── ?action=stayData — the only call that returns a guest's own booking ── */
export async function guestData(env, p, deps) {
  const { throttleCheck, recordFail, clearFails, ip } = deps;
  const row = Number(p.b);
  /* One refusal for every failure mode. Telling a caller that the token was
     right but the name was wrong would confirm the booking exists. */
  const no = (msg) => new Response(JSON.stringify({ ok: false, error: msg }), {
    status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
  const wrong = () => no('That name and number do not match this booking.');

  if (!row || !same(p.t, await stayTokenFor(env, row))) return no('This link is not valid.');

  /* The name/number pair is guessable, so it is rate-limited per IP on the
     same table as the owner's PIN. The throttle's own message names the PIN;
     a guest has never heard of it, so only the fact of the block is used. */
  const th = await throttleCheck(env, ip);
  if (th.blocked) return no('Too many tries. Please wait 15 minutes and try again.');

  const b = await env.DB.prepare(
    `SELECT lead_guest, co_guest, phone, guests, checkin_date, checkout_date, checkin_time, checkout_time,
            property, stay_property, booking_id
       FROM bookings WHERE id = ?`).bind(row).first();
  if (!b) { await recordFail(env, ip); return wrong(); }

  if (!nameMatches(p.n, b.lead_guest, b.co_guest) || !phoneMatches(p.m, b.phone)) {
    await recordFail(env, ip);
    return wrong();
  }
  if (th.seen) await clearFails(env, ip);

  const propName = stayPropertyOf(b);
  const prop = await env.DB.prepare('SELECT rowid AS rid, name, location, type FROM properties WHERE name = ?')
    .bind(propName).first();

  /* Photographs of that flat, by the album's own storage contract. */
  let photos = [];
  if (prop) {
    const { results } = await env.DB.prepare(
      `SELECT id FROM attachments WHERE entity_type = 'property' AND entity_id = ? AND kind = 'property_photo' ORDER BY id`
    ).bind(prop.rid).all();
    photos = (results || []).map((r) => r.id);
  }

  const { results: factRows } = await env.DB.prepare(
    'SELECT key, value FROM property_facts WHERE property = ?').bind(propName).all();
  const facts = {};
  for (const f of factRows || []) {
    const k = String(f.key || '').trim();
    if (FACTS.indexOf(k) >= 0 && String(f.value || '').trim()) facts[k] = String(f.value).trim();
  }

  /* The door code waits for the day. A link sent at booking time should not
     carry a working code for three weeks; by check-in morning the guest is
     travelling and needs it. */
  /* The flats store the door code under `lockbox_code`; `entry` is the key the
     message library documents. Accept either, and let an explicit `entry` win
     where a host has written fuller directions than a bare code. */
  if (!facts.entry && facts.lockbox_code) facts.entry = facts.lockbox_code;
  delete facts.lockbox_code;

  const today = istToday();
  const entryVisible = entryIsVisible(b.checkin_date, today);
  if (!entryVisible) delete facts.entry;

  /* Every flat is let on the same rules unless it carries its own. Sending a
     guest a stay page with no rules on it at all is the worse default. */
  if (!facts.house_rules) facts.house_rules = DEFAULT_HOUSE_RULES.join('\n');

  const first = String(b.lead_guest || '').trim().split(/\s+/)[0] || 'Guest';
  const data = {
    ok: true,
    ref: String(b.booking_id || '').trim(),
    guest: {
      first,
      lead: String(b.lead_guest || '').trim(),
      co: String(b.co_guest || '').trim(),
      guests: b.guests ? Math.round(b.guests) : null,
    },
    unit: {
      name: prop ? prop.name : propName,
      number: unitNumberOf(propName),
      location: prop ? String(prop.location || '') : '',
      type: prop ? String(prop.type || '') : '',
    },
    stay: {
      inDate: dateParts(b.checkin_date),
      outDate: dateParts(b.checkout_date),
      inTime: String(b.checkin_time || '').trim(),
      outTime: String(b.checkout_time || '').trim(),
      nights: nightsBetween(b.checkin_date, b.checkout_date),
      today,
    },
    facts,
    coords: parseCoords(facts.coords),
    /* The map preview is drawn only when a tile provider is configured.
       OpenStreetMap's own servers refuse hotlinking from an app that is not
       registered with them — they answer 403 with a "tile usage policy"
       picture, which tiles a guest's screen with an error rather than failing
       quietly. So no provider means no map, never a broken one.

       To switch it on, set a tile URL template with {z}/{x}/{y} from a
       provider whose terms cover this use, plus the attribution they require:
         npx wrangler secret put MAP_TILE_URL
         npx wrangler secret put MAP_ATTRIBUTION                          */
    map: env.MAP_TILE_URL
      ? { url: String(env.MAP_TILE_URL), by: String(env.MAP_ATTRIBUTION || '') }
      : null,
    entryVisible,
    photos: photos.map((id) => `?action=stayImg&b=${row}&t=${encodeURIComponent(String(p.t))}&id=${id}`),
  };
  return new Response(JSON.stringify(data), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/* ── ?action=stayImg — a photograph of the flat this booking is in ──
   Token-gated like the album, and additionally pinned to the booking: the id
   must belong to the flat that booking actually stays in, so a valid stay
   token cannot be pointed at another unit's photographs. */
export async function guestImage(env, p) {
  const row = Number(p.b);
  const miss = () => new Response('Not found', { status: 404 });
  if (!row || !same(p.t, await stayTokenFor(env, row))) return miss();
  const b = await env.DB.prepare('SELECT property, stay_property FROM bookings WHERE id = ?').bind(row).first();
  if (!b) return miss();
  const prop = await env.DB.prepare('SELECT rowid AS rid FROM properties WHERE name = ?').bind(stayPropertyOf(b)).first();
  if (!prop) return miss();
  const img = await env.DB.prepare(
    `SELECT r2_key, content_type FROM attachments
      WHERE id = ? AND entity_type = 'property' AND entity_id = ? AND kind = 'property_photo'`
  ).bind(Number(p.id), prop.rid).first();
  if (!img || !env.FILES) return miss();
  const obj = await env.FILES.get(img.r2_key);
  if (!obj) return miss();
  return new Response(obj.body, {
    headers: {
      'Content-Type': img.content_type || 'image/jpeg',
      /* Private: a guest's own flat, not a public album. */
      'Cache-Control': 'private, max-age=86400',
      'X-Robots-Tag': 'noindex',
    },
  });
}

/* ── ?action=stay — the page itself ──
   Static, data-free, and identical for every booking, so it caches and tells
   a stranger nothing. Same CSP posture as the Stay Ready app — the page talks
   only to its own origin, and the one outbound link (the map) is a plain
   anchor the browser handles, not a fetch — widened by exactly two hosts for
   Manrope, the brand's face, which the app loads from the same place. The
   stylesheet names a system fallback in the same declaration, so a guest on
   hotel wifi gets the page immediately and the brand face when it arrives. */
import HTML from './guest.html';

/* The https origin of the configured tile template, for the CSP. A template
   that is not a parseable https URL is ignored rather than widening the policy
   to something unintended. */
function tileOrigin(env) {
  try {
    const u = new URL(String((env && env.MAP_TILE_URL) || '').replace(/\{[zxy]\}/g, '0'));
    return u.protocol === 'https:' ? ' ' + u.origin : '';
  } catch { return ''; }
}

export function guestPage(env) {
  return new Response(HTML, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      'X-Robots-Tag': 'noindex, nofollow',
      'Content-Security-Policy':
        /* The map tiles' origin, and only when one is configured. Images
           only: no script, no frame, and the map is a plain <a> to the host's
           own map link, so nothing here is driven by another origin. */
        "default-src 'self'; img-src 'self' data: blob:" + tileOrigin(env) + "; " +
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; " +
        "script-src 'self' 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export { esc };
