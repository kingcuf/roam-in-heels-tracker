/* ─────────────── HOST MESSAGE → OUR GUEST MESSAGE ───────────────
   On a resold booking the host sends their unit's details (address, Wi-Fi,
   lockbox, directions) in their own words and branding. This rewrites that
   text as a Roam in Heels message to the guest, in the voice of our own guest
   templates, keeping every practical detail exactly.

   The model is trusted with tone, never with facts: after it answers, every
   URL, phone number, code, password-looking token and 3+ digit number in the
   host's text is checked against the rewrite, and anything missing is
   returned as a warning to look at before sending. */
import { geminiOnce, Busy, MODEL_DEFAULT, FALLBACK_DEFAULT } from './ai.js';
import { checkBudget, recordUsage, costUsd, cachedReport } from './aibudget.js';

const PROMPT_V = 9;

/* The number every guest message points to (owner, 02-Dec-2026). */
const ROAM_CONTACT_PHONE = '+91 89203 72018';

const LANG = {
  en: 'English',
  hinglish: 'Hinglish — Hindi sentences written in English letters, the way Indian guests text (e.g. "Gate 3 par guard ko batayein ki aap Flat 302 ke liye aaye hain. Chaabi guard ke paas hai."). Labels like Wi-Fi, Password, Check-out can stay in English; every sentence must be Hindi in English letters, NOT English',
  hi: 'simple Hindi in Devanagari script — every sentence in Hindi, NOT English (keep Wi-Fi names, passwords, codes, links and addresses exactly as given, in English letters)',
};

/* Details a guest cannot do without. Normalised so "98765 43210" and
   "9876543210" match. */
const PHONE_RE = /\+?\d[\d\s-]{8,}\d/g;
const tenDigits = (p) => String(p).replace(/\D/g, '').slice(-10);
function phonesIn(text) { return [...new Set((String(text).match(PHONE_RE) || []).map(tenDigits).filter((d) => d.length === 10))]; }
function criticalTokens(full) {
  /* Lines about money or the host's own paperwork are meant to be dropped,
     so their numbers are not "details the guest needs". */
  const text = full.split('\n').filter((l) => !/(payment|commission|paid|recei?ved|recived|settle|invoice|\brent\b|\bcash\b|\bthx\b|\brate\b|tariff|₹|rs\.?\s*\d|inr|booking ?(ref|id)|\bref\b|regards|thank you for booking)/i.test(l)).join('\n');
  const out = new Map();   // normalised -> as written
  const add = (raw, norm) => { const n = norm ?? raw.toLowerCase(); if (n && !out.has(n)) out.set(n, raw.trim()); };
  const urls = text.match(/https?:\/\/[^\s)>\]]+|(?:maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs|bit\.ly)\/[^\s)>\]]+/gi) || [];
  urls.forEach((u) => add(u.replace(/[.,;!]+$/, ''), u.replace(/[.,;!]+$/, '').toLowerCase()));
  let rest = text;
  urls.forEach((u) => { rest = rest.split(u).join(' '); });
  /* Phone numbers are NOT carried over — guests get our contact only (see
     phonesIn / the leak check). They are removed here so their digits are
     not mistaken for codes. */
  (rest.match(PHONE_RE) || []).forEach((p) => { rest = rest.split(p).join(' '); });
  (rest.match(/\b(?=[A-Za-z0-9@#_.\-]*\d)(?=[A-Za-z0-9@#_.\-]*[A-Za-z])[A-Za-z0-9@#_.\-]{4,}\b/g) || []).forEach((t) => add(t));
  /* Times are reworded freely (10am → 10:00 AM), so they are not checked. */
  rest = rest.replace(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)/gi, ' ');
  (rest.match(/\b\d{3,}\b/g) || []).forEach((n) => {
    if ([...out.keys()].some((k) => k.startsWith('tel:') && k.includes(n))) return;
    add(n);
  });
  /* "Password: sunset", "code - 4471", "wifi name: Spira_5G" */
  const kv = /\b(pass(?:word)?|pwd|pin|code|lock ?box|key ?box|wi-?fi(?: name| id| network)?|ssid|network|flat|apartment|apt|unit|tower|block|floor|gate)\b\s*(?:no\.?|number|#)?\s*[:=\-–]\s*([^\n,;]{1,40})/gi;
  let m;
  while ((m = kv.exec(text))) { const v = m[2].trim().replace(/[.!]+$/, ''); if (v) add(v); }
  for (const k of [...out.keys()]) {
    if (k.startsWith('tel:')) continue;
    if ([...out.keys()].some((o) => o !== k && !o.startsWith('tel:') && /^\d+$/.test(k) && o.replace(/[^a-z0-9]/g, '') === k)) out.delete(k);
  }
  return out;
}
function missingFrom(text, out) {
  const flat = out.toLowerCase();
  const digits = out.replace(/\D/g, '');
  const miss = [];
  for (const [norm, raw] of criticalTokens(text)) {
    const ok = norm.startsWith('tel:') ? digits.includes(norm.slice(4)) : flat.includes(norm);
    if (!ok) miss.push(raw);
  }
  return miss.slice(0, 12);
}

/* Facts pulled from the host's text for the booking's other messages. Keys
   match the unit facts the message library already uses ({address},
   {wifi_name} …) plus three the host message often has. */
const FACT_KEYS = [
  ['address', 'Full address: flat/tower/floor, building, area, city, pincode'],
  ['map_link', 'Google Maps or other map URL, exactly'],
  ['landmark', 'Nearby landmark'],
  ['wifi_name', 'Wi-Fi network name, exactly'],
  ['wifi_password', 'Wi-Fi password, exactly, character for character'],
  ['checkin_time', 'Check-in time as the host gave it'],
  ['checkout_time', 'Check-out time as the host gave it'],
  ['entry', 'How to get in: lockbox/door/gate codes and where, key pickup — exactly, without any person\'s name or phone'],
  ['parking', 'Parking instructions'],
  ['house_rules', 'House rules'],
];
/* A fact the guest types or taps must be in the host's text verbatim, or it
   is dropped rather than trusted. */
const VERBATIM = new Set(['map_link', 'wifi_name', 'wifi_password']);
/* Placeholders a guest template may use that are filled from the booking
   itself, not from the flat — never asked of the host's message. */
const BOOKING_VARS = new Set(['guest_first_name', 'guest_name', 'guest_phone', 'co_guest', 'guests', 'checkin_date',
  'checkout_date', 'nights', 'booking_id', 'unit', 'property', 'manager_name', 'manager_phone', 'host_name', 'host_phone']);
/* Anything that is typed into a keypad or a Wi-Fi box must be copied, not
   composed: such values are kept only if they are in the host text as-is. */
const CODE_LIKE = /(code|pin|pass|pwd|otp|lock|key|wifi|ssid|gate|door|map|link|url)/i;
function cleanFacts(raw, text, keys) {
  const f = {};
  for (const k of keys) {
    let v = String((raw && raw[k]) || '').trim().slice(0, 600);
    if (!v) continue;
    if ((VERBATIM.has(k) || CODE_LIKE.test(k)) && !text.includes(v)) continue;
    v = v.replace(PHONE_RE, '').replace(/\s{2,}/g, ' ').trim();   // never a host's number
    if (v) f[k] = v;
  }
  return f;
}

function schemaFor(extra) {
  const props = Object.fromEntries(FACT_KEYS.map(([k, d]) => [k, { type: 'STRING', description: d }]));
  for (const [k, label] of extra) props[k] = { type: 'STRING', description: (label || k.replace(/_/g, ' ')) + ' — exactly as the host wrote it (empty string if not given)' };
  const sch = JSON.parse(JSON.stringify(SCHEMA));
  sch.properties.facts.properties = props;
  sch.properties.facts.required = Object.keys(props);
  return sch;
}

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    message: { type: 'STRING', description: 'The finished WhatsApp message to the guest.' },
    removed: { type: 'ARRAY', items: { type: 'STRING' }, description: 'What you deliberately left out of the host text, briefly (e.g. "host\'s brand name", "payment note").' },
    missing: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Things to check before sending: details a guest usually needs that the host did NOT give (e.g. Wi-Fi, check-in time), or clashes between the host text and the booking. Empty if none.' },
    facts: {
      type: 'OBJECT',
      description: 'The unit details from the HOST text, copied exactly (empty string if not given). Used to fill our other guest messages for this booking.',
      properties: Object.fromEntries(FACT_KEYS.map(([k, d]) => [k, { type: 'STRING', description: d }])),
      required: FACT_KEYS.map(([k]) => k),
    },
  },
  required: ['message', 'removed', 'missing', 'facts'],
};

async function saveForBooking(env, me, row, text, out) {
  if (!row) return;
  await env.DB.prepare(
    `INSERT INTO booking_facts (booking_row, source, facts, message, lang, updated_at, updated_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(booking_row) DO UPDATE SET source = excluded.source, facts = excluded.facts, message = excluded.message,
       lang = excluded.lang, updated_at = excluded.updated_at, updated_by = excluded.updated_by`
  ).bind(row, text, JSON.stringify(out.facts || {}), out.message, out.lang || 'en', new Date().toISOString(), me.username || '')
    .run().catch(() => {});   // table not created yet: the rewrite still works
}

export async function rewriteHostMessage(env, me, d, deps) {
  if (!env.GEMINI_API_KEY) throw new Error('AI is not set up yet (missing GEMINI_API_KEY).');
  const text = String(d.text || '').trim().slice(0, 4000);
  if (text.length < 15) throw new Error('Paste the host’s message first.');
  const lang = LANG[d.lang] ? d.lang : 'en';
  const row = Number(d.row) || 0;
  const t0 = Date.now();

  const [b, tpl] = await Promise.all([
    row ? env.DB.prepare(`SELECT lead_guest, checkin_date, checkout_date, checkin_time, checkout_time, guests, booking_type, referrer, property
                            FROM bookings WHERE id = ?`).bind(row).first() : null,
    env.DB.prepare(`SELECT title, body FROM message_templates WHERE removed_at = '' AND audience = 'guest' ORDER BY sort, id`).all(),
  ]);
  let first = b && b.lead_guest ? String(b.lead_guest).trim().split(/\s+/)[0] : '';
  if (/^(guest|na|n\/a|-|\d+)$/i.test(first)) first = '';
  const day = (iso) => {
    if (!/^\d{4}-\d{2}-\d{2}/.test(String(iso || ''))) return String(iso || '');
    const dt = new Date(String(iso).slice(0, 10) + 'T00:00:00Z');
    return dt.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  };
  const booking = b ? [
    first && `Guest first name: ${first}`,
    b.checkin_date && `Check-in: ${day(b.checkin_date)}${b.checkin_time ? ' from ' + b.checkin_time : ''}`,
    b.checkout_date && `Check-out: ${day(b.checkout_date)}${b.checkout_time ? ' by ' + b.checkout_time : ''}`,
    b.guests && `Guests: ${b.guests}`,
  ].filter(Boolean).join('\n') : '';
  const examples = (tpl.results || []).slice(0, 4).map((t) => `--- ${t.title} ---\n${t.body}`).join('\n\n');
  /* Every {placeholder} our guest templates use that is about the flat (e.g. an
     Admin's own {lockbox_code}) is asked of the host's message too, so those
     messages fill for a resold booking. Labels come from the units' facts. */
  const known = new Set(FACT_KEYS.map(([k]) => k));
  const inTemplates = new Set();
  for (const t of tpl.results || []) for (const m of String(t.body || '').matchAll(/\{([a-z][a-z0-9_]*)\}/g)) inTemplates.add(m[1]);
  const extraKeys = [...inTemplates].filter((k) => !known.has(k) && !BOOKING_VARS.has(k)).slice(0, 15);
  const { results: lbl } = extraKeys.length
    ? await env.DB.prepare(`SELECT key, MAX(label) label FROM property_facts WHERE key IN (${extraKeys.map(() => '?').join(',')}) GROUP BY key`).bind(...extraKeys).all()
    : { results: [] };
  const labelOf = Object.fromEntries((lbl || []).map((r) => [r.key, r.label]));
  const extra = extraKeys.map((k) => [k, labelOf[k] || '']);
  const factKeys = [...known, ...extraKeys];
  /* Our contact for the guest: the Roam in Heels number, always — never the
     host's people, and not a unit's manager either (owner's call, 02-Dec-2026).
     Override with the ROAM_CONTACT_PHONE / ROAM_CONTACT_NAME vars. */
  const ours = { name: env.ROAM_CONTACT_NAME || 'Roam in Heels', phone: env.ROAM_CONTACT_PHONE || ROAM_CONTACT_PHONE };

  const system = `LANGUAGE: write the guest message entirely in ${LANG[lang]}.

You write WhatsApp messages to guests for Roam in Heels, a short-stay rental company in India.

The user pastes a message that ANOTHER HOST sent us about their unit (our guest will stay there). Rewrite it as one message from Roam in Heels to the guest.

Rules:
- Keep EVERY practical detail exactly as written: address, flat/tower/floor, landmarks, directions, map links, Wi-Fi name and password, lockbox/door/gate codes, key pickup, parking, check-in/out times, house rules, emergency or caretaker contact numbers. Copy codes, passwords, numbers and links character for character. Never invent, correct or "fix" a detail.
- Remove anything that shows it is another host's property or business: their brand or company name, their own sign-off, their booking references, payment, commission or rates talk, and anything addressed to us rather than to the guest. Do not mention another host, a partner or a resale.
- CONTACT: the guest must only ever contact Roam in Heels. Remove EVERY phone number and contact name from the host's text (host, caretaker, guard, manager, owner) — do not mention them. ${ours.phone ? `End the details with one line, in the message's language, telling the guest to call or WhatsApp ${ours.name} on ${ours.phone} for anything during the stay — that exact name and number, written exactly as given.` : 'For help, tell the guest to reply on this WhatsApp chat — do not give any phone number.'} If the host says to collect keys from a guard or caretaker, keep that instruction (e.g. "collect the key from the guard at Gate 3") but without their name or number.
- Voice: warm, short and clear like our own templates below — "Hi <name>!", a line or two, then the details. Use a few emoji the way the examples do (📍 address, 📶 Wi-Fi, 🔑 entry, 🚗 parking). Put each detail on its own line, label first ("Wi-Fi: …", "Password: …"). WhatsApp formatting only (*bold* sparingly), no markdown headings.
- Order: greeting → address & how to reach → how to get in → Wi-Fi → house rules → our contact → warm close signed "Team Roam in Heels".
- If the host's check-in or check-out time differs from the booking's, use the HOST's time (it is their unit's rule) and add a line to "missing" such as "Host says check-in 1 PM; booking says 2 PM — confirm with the guest".
- Write in ${LANG[lang]}.
${booking ? `- Personalise with this booking (use only what is useful):\n${booking}` : '- No booking is linked: greet with "Hi there" and do not invent a name or dates.'}

Our own guest templates, for tone and layout only — copy their warmth, NOT their language (their {placeholders} are not data):
${examples || '(none yet)'}`;

  /* Free first: the Gemini FREE tier, through a key from a Google project
     with no billing (GEMINI_FREE_API_KEY). No charge — but on that tier
     Google may use what is sent to improve its products (the owner chose
     this on 02-Dec-2026). Its rate limits are tight; when it says "busy" or
     "limit", or the key is not set, the paid key is used and metered. */
  const model = env.GEMINI_MODEL || MODEL_DEFAULT;
  const freeKey = env.GEMINI_FREE_API_KEY || '';
  /* Bump PROMPT_V whenever the instructions change, so old cached rewrites are not served. */
  const key = 'msg' + PROMPT_V + '|' + lang + '|' + row + '|' + text;
  const kbuf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(model + '§' + key + '§' + booking));
  const cacheKey = [...new Uint8Array(kbuf)].map((x) => x.toString(16).padStart(2, '0')).join('');
  const hit = await cachedReport(env, cacheKey);
  const label = '[host message] ' + text.replace(/\s+/g, ' ').slice(0, 60);
  if (hit) {
    await recordUsage(env, { user: me.username, model, question: label, ok: 1, cached: 1, key: cacheKey });
    await saveForBooking(env, me, row, text, hit);
    return { ok: true, ...hit, cached: true, ms: Date.now() - t0 };
  }
  const req = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: 'Host’s message:\n"""\n' + text + '\n"""\n\nWrite the guest message in ' + LANG[lang] + '.' }] }],
    generationConfig: { maxOutputTokens: 2500, responseMimeType: 'application/json', responseSchema: schemaFor(extra), thinkingConfig: { thinkingLevel: 'low' } },
  };
  const deadline = t0 + 45000;

  let resp = null, engine = 'free', used = model;
  if (freeKey) {
    try { resp = await geminiOnce(env, model, req, t0 + 20000, freeKey); }
    catch (e) { console.log(JSON.stringify({ t: 'rewrite-free', err: String(e?.message || e).slice(0, 160) })); resp = null; }
  }
  if (!resp) {
    /* Paid key: metered against the credit budget like every other AI call. */
    engine = 'paid';
    await checkBudget(env);
    try { resp = await geminiOnce(env, model, req, deadline); }
    catch (e) {
      const fb = env.GEMINI_FALLBACK || FALLBACK_DEFAULT;
      if (!(e instanceof Busy) || model === fb) throw e;
      used = fb;
      resp = await geminiOnce(env, fb, req, deadline);
    }
  }
  const um = resp.usageMetadata || {};
  const cachedTok = um.cachedContentTokenCount || 0;
  const usage = { in: Math.max(0, (um.promptTokenCount || 0) - cachedTok), cached: cachedTok, out: (um.candidatesTokenCount || 0) + (um.thoughtsTokenCount || 0) };
  const cost = engine === 'free' ? 0 : costUsd(used, usage);
  const tag = engine === 'free' ? used + ' (free tier)' : used;
  const raw = (resp.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  let j;
  try { j = JSON.parse(raw); } catch { j = null; }
  if (!j || !String(j.message || '').trim()) {
    await recordUsage(env, { user: me.username, model: tag, question: label, ok: 0, in: usage.in, cachedTok: usage.cached, out: usage.out, cost });
    throw new Error('The AI could not rewrite this message. Try again.');
  }
  const message = String(j.message).trim().slice(0, 4000);
  /* Contact rule, checked rather than trusted: no host number may survive,
     and ours should be there. */
  const outPhones = phonesIn(message);
  const ourTen = ours.phone ? tenDigits(ours.phone) : '';
  const leaked = phonesIn(text).filter((p) => p !== ourTen && outPhones.includes(p));
  const strange = outPhones.filter((p) => p !== ourTen && !phonesIn(text).includes(p));
  const contactNotes = [
    ...leaked.map((p) => 'A host phone number is still in the message (' + p + ') — remove it before sending'),
    ...strange.map((p) => 'An unknown phone number appeared (' + p + ') — check it'),
    ...(ourTen && !outPhones.includes(ourTen) ? ['Our contact (' + ours.phone + ') is not in the message — add it'] : []),
  ];
  const out = {
    message,
    contactNotes,
    ourContact: ours.name + ' · ' + ours.phone,
    notCarried: missingFrom(text, message),
    facts: cleanFacts(j.facts, text, factKeys),
    removed: (Array.isArray(j.removed) ? j.removed : []).slice(0, 6).map((x) => String(x).slice(0, 120)),
    missing: (Array.isArray(j.missing) ? j.missing : []).slice(0, 6).map((x) => String(x).slice(0, 200)),
    lang, engine,
  };
  const u = await recordUsage(env, { user: me.username, model: tag, question: label, ok: 1, in: usage.in, cachedTok: usage.cached, out: usage.out, cost, key: cacheKey, report: out });
  await saveForBooking(env, me, row, text, out);
  return { ok: true, ...out, ms: Date.now() - t0, usage: { budget: u.budget, spentInr: u.spentInr, pct: u.pct } };
}

export const _msgInternals = { criticalTokens, missingFrom, phonesIn };
