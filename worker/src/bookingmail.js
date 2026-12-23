/**
 * ─────────────── BOOKING INTAKE FROM EMAIL ───────────────
 *
 * An OTA reservation email is forwarded (Gmail filter) to a Resend receiving
 * address. Resend calls this Worker with an `email.received` webhook carrying
 * only an id; we fetch the body from Resend's Receiving API and turn it into a
 * booking.
 *
 * WHY THE PLAIN-TEXT PART, NOT THE HTML: Airbnb's confirmation is ~62 KB of
 * nested layout tables and ~6.6 KB of cleanly laid out text/plain saying the
 * same thing. The text alternative is parsed deterministically — no model, no
 * cost, no drift when they restyle the HTML.
 *
 * WHY THE ROOM ID, NOT THE LISTING TITLE: the email links the listing as
 * /rooms/1789171154499946061. No string match gets from "Premium private 1 BHK
 * - Curated for longer stays" to "403, Plot no 685, Sector 45", so the room id
 * is stored on properties.airbnb_room_id and matched exactly.
 *
 * TRUST: a MANUALLY forwarded mail loses Airbnb's DKIM signature — Gmail
 * re-signs it as gmail.com, and the only trace of the real sender is the
 * `From: Airbnb <automated@airbnb.com>` line inside the body, which anyone
 * could type. So provenance here rests on the forwarding address being secret
 * and on the webhook secret, NOT on cryptography. `dkim_origin` records
 * whether Airbnb's own signature survived, so a later change can require it.
 */

const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
                 Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

const iso = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
const money = (s) => Number(String(s).replace(/,/g, ''));
const first = (re, t) => { const m = t.match(re); return m ? m[1].trim() : null; };

/* "Dec 25" has no year. Take the first occurrence on or after the booking
   date — a stay is never booked for the past, and a December booking for
   January rolls into the next year correctly. */
function dateAfter(monDay, after) {
  const m = String(monDay).match(/^(\w{3}) (\d{1,2})$/);
  if (!m || !(m[1] in MONTHS)) return null;
  for (const y of [after.getUTCFullYear(), after.getUTCFullYear() + 1]) {
    const d = new Date(Date.UTC(y, MONTHS[m[1]], Number(m[2])));
    if (d >= after) return d;
  }
  return null;
}

/* "1:00 PM" -> "13:00". The app stores times as plain strings. */
function hhmm(t) {
  const m = String(t || '').match(/(\d{1,2}):(\d{2})\s*([AP])M/i);
  if (!m) return '';
  let h = Number(m[1]) % 12;
  if (m[3].toUpperCase() === 'P') h += 12;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

export function isAirbnbReservation(mail) {
  const t = `${mail.subject || ''}\n${mail.text || ''}`;
  return /automated@airbnb\.com/i.test(t) && /Reservation confirmed/i.test(t);
}

/**
 * Pull the booking out of an Airbnb "Reservation confirmed" email.
 * Returns { fields, meta } or throws with a reason.
 */
export function parseAirbnbMail(mail) {
  const t = String(mail.text || '');
  if (!t) throw new Error('No text part in the email');

  /* The forwarded header block carries Airbnb's own send date — that is the
     booking date, not when it was forwarded on. Falls back to the envelope. */
  const sentRaw = first(/^Date:\s*(.+)$/m, t);
  const sent = sentRaw ? new Date(sentRaw.replace(' at ', ' ')) : new Date(mail.created_at);
  if (isNaN(sent)) throw new Error('Could not read the email date');
  const bookedOn = new Date(Date.UTC(sent.getUTCFullYear(), sent.getUTCMonth(), sent.getUTCDate()));

  /* The subject is the most reliable place for the guest's name:
     "Reservation confirmed - Vijay Bisht arrives Dec 25" */
  const guest = first(/Reservation confirmed\s*[-–]\s*(.+?)\s+arrives\b/i, `${mail.subject}\n${t}`);
  const code = first(/Confirmation code\s*([A-Z0-9]{6,14})/, t);
  const roomId = first(/\/rooms\/(\d+)/, t);
  const listing = first(/\/rooms\/\d+[^\n]*\n+([^\n<]+)/, t);

  const ciDay = first(/Check-in\s+\w{3},\s*(\w{3} \d{1,2})/, t);
  const coDay = first(/Checkout\s+\w{3},\s*(\w{3} \d{1,2})/, t);
  const ciTime = first(/Check-in\s+\w{3},\s*\w{3} \d{1,2}\s+(\d{1,2}:\d{2}\s*[AP]M)/i, t);
  const coTime = first(/Checkout\s+\w{3},\s*\w{3} \d{1,2}\s+(\d{1,2}:\d{2}\s*[AP]M)/i, t);

  const ci = ciDay ? dateAfter(ciDay, bookedOn) : null;
  const co = coDay ? dateAfter(coDay, bookedOn) : null;

  const total = first(/Total \(INR\)\s*₹([\d,]+\.?\d*)/, t);
  const earn = first(/You earn\s*₹([\d,]+\.?\d*)/, t);
  const nights = first(/₹[\d,]+\.?\d*\s*x\s*(\d+)\s*night/i, t);
  const adults = first(/Guests\s+(\d+)\s*adult/i, t);

  if (!code) throw new Error('No confirmation code found');
  if (!total || !earn) throw new Error('Could not read the money lines');

  const guestPaid = money(total);
  const net = money(earn);

  /* Sanity: Airbnb's cut has run ~15–25% of the guest total on this account.
     Outside that, the two figures were probably read from the wrong lines. */
  const take = guestPaid > 0 ? (guestPaid - net) / guestPaid : 0;
  const warnings = [];
  if (net > guestPaid) warnings.push('net earned is above the guest total');
  if (take < 0.05 || take > 0.35) warnings.push(`channel take ${(take * 100).toFixed(1)}% is outside the usual 15–25%`);
  if (ci && co && nights && Math.round((co - ci) / 86400000) !== Number(nights))
    warnings.push(`nights (${nights}) do not match the dates`);

  return {
    fields: {
      date: iso(bookedOn),
      guest: guest || '',
      type: 'Stay',
      channel: 'Airbnb',
      guestPaid,
      net,
      /* commission is left out: bookingFields derives it as guestPaid - net,
         which is exactly right here and keeps one rule in one place. */
      checkinDate: ci ? iso(ci) : '',
      checkoutDate: co ? iso(co) : '',
      checkinTime: hhmm(ciTime),
      checkoutTime: hhmm(coTime),
      guests: adults ? Number(adults) : null,
      otaRef: code,
    },
    meta: { roomId, listing: listing || '', nights: nights ? Number(nights) : null, warnings },
  };
}

/* ── Resend ── */

export async function fetchReceivedEmail(env, id) {
  const r = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}` },
  });
  if (!r.ok) throw new Error(`Resend returned ${r.status} for email ${id}`);
  return await r.json();
}

/* Did Airbnb's own signature survive the forward? Gmail's filter-forwarding
   normally preserves it; a hand-forward does not. Recorded, not enforced. */
export function dkimOrigin(mail) {
  const h = (mail && mail.headers) || {};
  const ar = String(h['authentication-results'] || '');
  const m = ar.match(/dkim=pass[^;]*header\.d=([a-z0-9.-]+)/i);
  return m ? m[1].toLowerCase() : '';
}

export async function propertyForRoom(env, roomId) {
  if (!roomId) return null;
  const row = await env.DB.prepare('SELECT id, name FROM properties WHERE airbnb_room_id = ?')
    .bind(String(roomId)).first();
  return row || null;
}

async function logIntake(env, row) {
  try {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO email_intake
         (received_at, resend_id, channel, ota_ref, subject, outcome, booking_row, note, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(new Date().toISOString(), row.resendId || null, row.channel || null, row.otaRef || null,
           (row.subject || '').slice(0, 200), row.outcome, row.bookingRow || null,
           (row.note || '').slice(0, 500), row.payload ? JSON.stringify(row.payload) : null).run();
  } catch (e) { console.log(JSON.stringify({ t: 'intake_log_failed', e: String(e) })); }
}

/**
 * The whole intake, from a Resend received-email id to a booking.
 * `addBooking` is injected so this module does not import index.js back.
 */
export async function intakeResendEmail(env, resendId, addBooking) {
  const done = async (o) => { await logIntake(env, { resendId, ...o }); return o; };

  /* Seen this exact email before? Resend retries webhooks. */
  const seen = await env.DB.prepare('SELECT outcome FROM email_intake WHERE resend_id = ?')
    .bind(resendId).first();
  if (seen) return { outcome: 'duplicate', note: 'this email was already processed' };

  let mail;
  try { mail = await fetchReceivedEmail(env, resendId); }
  catch (e) { return await done({ outcome: 'error', note: String(e.message || e) }); }

  const subject = mail.subject || '';
  if (!isAirbnbReservation(mail))
    return await done({ outcome: 'ignored', subject, note: 'not an Airbnb reservation email' });

  let parsed;
  try { parsed = parseAirbnbMail(mail); }
  catch (e) { return await done({ outcome: 'error', subject, channel: 'Airbnb', note: String(e.message || e) }); }

  const { fields, meta } = parsed;

  /* Already in the book? The confirmation code is the OTA's own key. */
  const dupe = await env.DB.prepare('SELECT id, booking_id FROM bookings WHERE ota_ref = ?')
    .bind(fields.otaRef).first();
  if (dupe)
    return await done({ outcome: 'duplicate', subject, channel: 'Airbnb', otaRef: fields.otaRef,
                        bookingRow: dupe.id, note: `already added as ${dupe.booking_id}`, payload: fields });

  const prop = await propertyForRoom(env, meta.roomId);
  if (!prop)
    return await done({ outcome: 'unmatched', subject, channel: 'Airbnb', otaRef: fields.otaRef, payload: { ...fields, ...meta },
                        note: `no property has airbnb_room_id = ${meta.roomId || '(none in the email)'}` });

  const d = { ...fields, property: prop.name, stayUnit: prop.name };
  let res;
  try { res = await addBooking(env, null, d); }
  catch (e) { return await done({ outcome: 'error', subject, channel: 'Airbnb', otaRef: fields.otaRef, payload: d, note: String(e.message || e) }); }

  /* addBooking owns every other column; ota_ref is written here so the insert
     contract above is untouched. */
  await env.DB.prepare('UPDATE bookings SET ota_ref = ? WHERE id = ?').bind(fields.otaRef, res.row).run();

  const note = [`dkim ${dkimOrigin(mail) || 'unknown'}`, ...meta.warnings].join(' · ');
  return await done({ outcome: 'added', subject, channel: 'Airbnb', otaRef: fields.otaRef,
                      bookingRow: res.row, note, payload: d, bookingId: res.bookingId, warnings: meta.warnings });
}
