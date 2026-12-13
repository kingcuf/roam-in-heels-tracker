/**
 * ─────────────── STAY-READY INSPECTIONS ───────────────
 *
 * The housekeeping round that happens before a guest walks in. The caretaker
 * opens a round on a unit, photographs a fixed list of corners from their
 * phone, and submits it; a manager, admin or host then looks at the pictures
 * and either approves the round or sends it back.
 *
 * Three tables (migration 0017):
 *   inspection_areas   the checklist — which corners, in which order, with the
 *                      instruction for each shot. '' property = house standard.
 *   inspections        one round: unit + stage + date + status + score.
 *   inspection_photos  one shot: its uploader, and its score out of 10.
 *
 * The bytes live in the existing private R2 bucket through the `attachments`
 * table (entity_type 'inspection', kind 'inspection_photo', slot = area key),
 * so a photo is streamed back through the Worker by getAttachment and is never
 * on a public URL. inspection_photos carries what attachments has no column
 * for: who shot it, what it scored, and why.
 *
 * SCORING. Every per-photo score written here is a person's: a reviewer taps a
 * figure out of 10 and, if something is wrong, names the issue. The round's
 * score is rolled up from those (see recomputeScore). The ai_* columns on
 * `inspections` are deliberately left empty — the image model that fills them
 * is the next piece of work, and `aiTarget` below is the one function it has
 * to implement. Nothing in the app assumes a score came from a model.
 *
 * SCOPE. A Caretaker or Host normally has users.property_scope set to the units
 * they clean or own; every read and write here goes through me.inScope(), so a
 * caretaker cannot open, see or shoot another building's round.
 */

const MAX_BYTES     = 12 * 1024 * 1024;   // one phone photo, generous
const MAX_PER_AREA  = 6;
const MAX_PHOTOS    = 80;
const ALLOWED       = /^image\/(jpeg|png|webp|heic|heif)$/i;
const STAGES        = { daily: 'Daily clean', pre_arrival: 'Before arrival', checkout: 'After check-out', mid_stay: 'During the stay', routine: 'Routine check' };
/* The inventory answer. Nothing is written for an item that is fine, so these
   are the only two states a row can hold — see 0018_caretaker.sql. */
const STOCK_STATES  = new Set(['low', 'out']);
const VERDICTS      = new Set(['clean', 'issue', 'blocker']);
const STATUSES      = new Set(['open', 'submitted', 'approved', 'rework']);
/* A single 'blocker' — something that would actually stop a guest moving in —
   holds the round down however good the rest of the pictures are. */
const BLOCKER_CAP   = 40;

class InspectionError extends Error {}
const fail = (m) => { throw new InspectionError(m); };
export { InspectionError, STAGES };

/* IST, like every other date in this API: a round shot at 00:30 IST belongs to
   that day, not to the one UTC is still on. */
const todayIST = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const nowISO = () => new Date().toISOString();
const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const ISO_D = /^\d{4}-\d{2}-\d{2}$/;
const KEY_RE = /^[a-z0-9_]{2,40}$/;
const r1 = (v) => Math.round(v * 10) / 10;

function parseIssues(v) {
  let a = v;
  if (typeof v === 'string') { try { a = JSON.parse(v); } catch { a = v ? [v] : []; } }
  if (!Array.isArray(a)) a = [];
  return a.map((x) => clip(x, 80)).filter(Boolean).slice(0, 8);
}

/* ─────────────── reads ─────────────── */

/* Units the caller may act on, newest-first checklist attached. Drives both
   the capture screen's unit picker and the Admin's checklist editor. */
export async function inspectionSetup(env, me) {
  const [props, areas, items] = await Promise.all([
    env.DB.prepare('SELECT name, location, status FROM properties ORDER BY sort, rowid').all(),
    env.DB.prepare(
      `SELECT id, property, area_key, label, room, hint, stage, min_photos, required, sort
         FROM inspection_areas WHERE removed_at = '' ORDER BY property, sort, id`).all(),
    env.DB.prepare(
      `SELECT id, property, item_key, label, sort
         FROM inspection_items WHERE removed_at = '' ORDER BY property, sort, id`).all(),
  ]);
  const units = (props.results || []).filter((p) => me.inScope(p.name));
  return {
    ok: true,
    properties: units.map((p) => ({ name: p.name, location: p.location, status: p.status })),
    areas: (areas.results || [])
      .filter((a) => !a.property || me.inScope(a.property))
      .map(areaOut),
    items: (items.results || [])
      .filter((i) => !i.property || me.inScope(i.property))
      .map(itemOut),
    stages: Object.entries(STAGES).map(([key, label]) => ({ key, label })),
    canUpload: me.can('inspection.upload'),
    canReview: me.can('inspection.review'),
    canManage: me.can('inspection.manage'),
  };
}

const itemOut = (i) => ({ id: i.id, property: i.property, key: i.item_key, label: i.label, sort: i.sort });

const areaOut = (a) => ({
  id: a.id, property: a.property, key: a.area_key, label: a.label, room: a.room,
  hint: a.hint, stage: a.stage, minPhotos: a.min_photos, required: !!a.required, sort: a.sort,
});

/* The checklist a round is judged against: the house standard plus this unit's
   own steps. A step removed since the round started is still included when the
   round already has a photo under it, so an old round keeps the list it was
   actually shot against. */
async function areasForRound(env, property, stage, inspectionId) {
  const [{ results: live }, { results: used }] = await Promise.all([
    env.DB.prepare(
      `SELECT * FROM inspection_areas
        WHERE removed_at = '' AND (property = '' OR property = ?) AND (stage = ? OR stage = 'any')
        ORDER BY sort, id`).bind(property, stage).all(),
    inspectionId
      ? env.DB.prepare(
          `SELECT DISTINCT a.* FROM inspection_areas a
             JOIN inspection_photos p ON p.area_key = a.area_key
            WHERE p.inspection_id = ? AND (a.property = '' OR a.property = ?)`).bind(inspectionId, property).all()
      : Promise.resolve({ results: [] }),
  ]);
  const seen = new Set();
  const out = [];
  /* A unit's own step with the same key overrides the house standard. */
  for (const a of [...(live || []), ...(used || [])].sort((x, y) => (y.property ? 1 : 0) - (x.property ? 1 : 0))) {
    if (seen.has(a.area_key)) continue;
    seen.add(a.area_key);
    out.push(a);
  }
  return out.sort((x, y) => x.sort - y.sort || x.id - y.id);
}

const roundOut = (r, extra = {}) => ({
  id: r.id, property: r.property, bookingRow: r.booking_row, stage: r.stage,
  stageLabel: STAGES[r.stage] || r.stage, dueDate: r.due_date, status: r.status,
  notes: r.notes, startedAt: r.started_at, startedBy: r.started_by,
  submittedAt: r.submitted_at, submittedBy: r.submitted_by,
  reviewedAt: r.reviewed_at, reviewedBy: r.reviewed_by, reviewNote: r.review_note,
  score: r.score === null || r.score === undefined ? null : r1(r.score),
  coverage: r.coverage === null || r.coverage === undefined ? null : r.coverage,
  aiScore: r.ai_score === null || r.ai_score === undefined ? null : r1(r.ai_score),
  aiSummary: r.ai_summary, aiModel: r.ai_model, aiAt: r.ai_at,
  ...extra,
});

/* The list screen. Filters are all optional; a scoped user only ever sees
   their own units however they filter. */
export async function listInspections(env, me, p) {
  const where = [];
  const bind = [];
  const property = clip(p.property, 120);
  if (property) {
    if (!me.inScope(property)) fail('That unit is not one of yours');
    where.push('i.property = ?'); bind.push(property);
  } else if (me.scope.length) {
    where.push(`i.property IN (${me.scope.map(() => '?').join(',')})`); bind.push(...me.scope);
  }
  const from = clip(p.from, 10), to = clip(p.to, 10);
  if (from) { if (!ISO_D.test(from)) fail('Bad "from" date'); where.push('i.due_date >= ?'); bind.push(from); }
  if (to)   { if (!ISO_D.test(to))   fail('Bad "to" date');   where.push('i.due_date <= ?'); bind.push(to); }
  const status = clip(p.status, 20);
  if (status) { if (!STATUSES.has(status)) fail('Unknown status: ' + status); where.push('i.status = ?'); bind.push(status); }
  const stage = clip(p.stage, 20);
  if (stage) { if (!STAGES[stage]) fail('Unknown stage: ' + stage); where.push('i.stage = ?'); bind.push(stage); }
  const limit = Math.min(Math.max(Number(p.limit) || 60, 1), 300);

  const sql = `SELECT i.*,
      (SELECT COUNT(*) FROM inspection_photos ph WHERE ph.inspection_id = i.id) AS n_photos,
      (SELECT COUNT(DISTINCT ph.area_key) FROM inspection_photos ph WHERE ph.inspection_id = i.id) AS n_areas,
      (SELECT COUNT(*) FROM inspection_photos ph WHERE ph.inspection_id = i.id AND ph.verdict = 'blocker') AS n_blockers
    FROM inspections i
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY i.due_date DESC, i.id DESC LIMIT ?`;
  const { results } = await env.DB.prepare(sql).bind(...bind, limit).all();

  /* A guest's name is part of the book, so it only goes to a caller who may
     read the book. The dates go to everyone: the caretaker has to know when
     the flat is needed. */
  const rows = results || [];
  const bookingIds = [...new Set(rows.map((r) => r.booking_row).filter(Boolean))];
  const stays = {};
  if (bookingIds.length) {
    const { results: bs } = await env.DB.prepare(
      `SELECT id, lead_guest, checkin_date, checkout_date, checkin_time FROM bookings
        WHERE id IN (${bookingIds.map(() => '?').join(',')})`).bind(...bookingIds).all();
    for (const b of bs || []) {
      stays[b.id] = {
        checkin: b.checkin_date, checkout: b.checkout_date, checkinTime: b.checkin_time,
        guest: me.can('logs.read') ? b.lead_guest : '',
      };
    }
  }
  return {
    ok: true,
    rounds: rows.map((r) => roundOut(r, {
      photos: r.n_photos, areasShot: r.n_areas, blockers: r.n_blockers,
      stay: stays[r.booking_row] || null,
    })),
  };
}

/* One round, with its checklist and every shot under it. */
export async function getInspection(env, me, id) {
  const r = await env.DB.prepare('SELECT * FROM inspections WHERE id = ?').bind(Number(id) || 0).first();
  if (!r) fail('Round not found');
  if (!me.inScope(r.property)) fail('That round is not on one of your units');
  const [areas, { results: photos }, { results: stock }, { results: catalogue }] = await Promise.all([
    areasForRound(env, r.property, r.stage, r.id),
    env.DB.prepare(
      `SELECT * FROM inspection_photos WHERE inspection_id = ? ORDER BY id`).bind(r.id).all(),
    env.DB.prepare(
      `SELECT item_key, state, note FROM inspection_stock WHERE inspection_id = ?`).bind(r.id).all(),
    env.DB.prepare(
      `SELECT item_key, label, sort FROM inspection_items
        WHERE removed_at = '' AND (property = '' OR property = ?) ORDER BY sort, id`).bind(r.property).all(),
  ]);
  /* The checklist as a reviewer needs to read it: every item, with the state
     resolved. `stock` holds only the exceptions, so an item with no row is
     'ok' once the caretaker has answered and 'unknown' before they have —
     and a reader must be able to tell those apart, which a bare list of
     flags cannot. */
  const flagged = new Map((stock || []).map((x) => [x.item_key, x]));
  const answered = !!r.stock_checked_at;
  const items = (catalogue || []).map((i) => {
    const f = flagged.get(i.item_key);
    return {
      key: i.item_key, label: i.label,
      state: f ? f.state : answered ? 'ok' : 'unknown',
      note: f ? f.note : '',
    };
  });
  let stay = null;
  if (r.booking_row) {
    const b = await env.DB.prepare(
      'SELECT lead_guest, checkin_date, checkout_date, checkin_time, guests FROM bookings WHERE id = ?').bind(r.booking_row).first();
    if (b) stay = {
      checkin: b.checkin_date, checkout: b.checkout_date, checkinTime: b.checkin_time,
      guests: b.guests, guest: me.can('logs.read') ? b.lead_guest : '',
    };
  }
  return {
    ok: true,
    round: roundOut(r, { stay }),
    areas: areas.map(areaOut),
    photos: (photos || []).map((x) => ({
      id: x.id, area: x.area_key, attachmentId: x.attachment_id,
      uploadedAt: x.uploaded_at, uploadedBy: x.uploaded_by,
      score: x.score === null || x.score === undefined ? null : x.score,
      verdict: x.verdict, issues: parseIssues(x.issues), source: x.score_source,
      scoredAt: x.scored_at, scoredBy: x.scored_by, note: x.note,
    })),
    /* Only the flagged items come back. An item the caretaker left alone has
       no row: `stockCheckedAt` is what says they answered at all. */
    stock: (stock || []).map((x) => ({ key: x.item_key, state: x.state, note: x.note })),
    items,
    stockCheckedAt: r.stock_checked_at || '',
    stockCheckedBy: r.stock_checked_by || '',
  };
}

/* ─────────────── today, across every unit ───────────────
   What Operations needs in one call: for each unit this person may see, has
   today's clean happened, how far through it is, and what the caretaker said
   is running out. Built for the Action tab's tile, which cannot afford a
   request per flat.

   A unit with no round today is reported as `none` rather than left out — the
   flat nobody has been to is the one worth seeing. */
export async function cleaningToday(env, me, p) {
  const day = ISO_D.test(String(p && p.date || '')) ? p.date : todayIST();
  const [props, rounds, areas] = await Promise.all([
    env.DB.prepare("SELECT name FROM properties WHERE status != 'Archived' ORDER BY sort, rowid").all(),
    env.DB.prepare(
      `SELECT id, property, status, submitted_at, submitted_by, started_by, stock_checked_at
         FROM inspections WHERE stage = 'daily' AND due_date = ?`).bind(day).all(),
    env.DB.prepare(
      `SELECT property, area_key FROM inspection_areas
        WHERE removed_at = '' AND stage = 'daily' AND required = 1`).all(),
  ]);

  const mine = (props.results || []).map((x) => x.name).filter((n) => me.inScope(n));
  const byProp = new Map();
  for (const r of rounds.results || []) if (me.inScope(r.property)) byProp.set(r.property, r);

  const ids = [...byProp.values()].map((r) => r.id);
  const shots = new Map(), shorts = new Map();
  if (ids.length) {
    const marks = ids.map(() => '?').join(',');
    const [ph, sk, labels] = await Promise.all([
      env.DB.prepare(`SELECT inspection_id, area_key FROM inspection_photos WHERE inspection_id IN (${marks})`).bind(...ids).all(),
      env.DB.prepare(`SELECT inspection_id, item_key, state FROM inspection_stock WHERE inspection_id IN (${marks})`).bind(...ids).all(),
      env.DB.prepare("SELECT item_key, label FROM inspection_items WHERE removed_at = ''").all(),
    ]);
    const name = new Map((labels.results || []).map((x) => [x.item_key, x.label]));
    for (const x of ph.results || []) {
      if (!shots.has(x.inspection_id)) shots.set(x.inspection_id, new Set());
      shots.get(x.inspection_id).add(x.area_key);
    }
    for (const x of sk.results || []) {
      if (!shorts.has(x.inspection_id)) shorts.set(x.inspection_id, []);
      shorts.get(x.inspection_id).push({ key: x.item_key, label: name.get(x.item_key) || x.item_key, state: x.state });
    }
  }

  const units = mine.map((property) => {
    const need = (areas.results || [])
      .filter((a) => !a.property || a.property === property).map((a) => a.area_key);
    const r = byProp.get(property);
    if (!r) return { property, status: 'none', done: 0, need: need.length, by: '', at: '', answered: false, short: [] };
    const got = shots.get(r.id) || new Set();
    return {
      property, id: r.id, status: r.status,
      done: need.filter((k) => got.has(k)).length, need: need.length,
      by: r.submitted_by || r.started_by || '', at: r.submitted_at || '',
      answered: !!r.stock_checked_at,
      short: (shorts.get(r.id) || []).sort((a, b) => (a.state === b.state ? 0 : a.state === 'out' ? -1 : 1)),
    };
  });

  return { ok: true, date: day, units };
}

/* ─────────────── the inventory check ───────────────
   One call for the whole answer, not one per item. The caretaker's screen
   lets them tap through the list and hand in the result once, and the common
   answer — "everything is here" — is an empty `flags` array, which still
   stamps stock_checked_at so a silent round and a stocked one stay different
   things. Re-answering replaces the previous answer outright. */
export async function saveInspectionStock(env, me, d) {
  const r = await writableRound(env, me, d.row);
  if (!me.can('inspection.upload')) fail('You cannot change this round');

  const flags = Array.isArray(d.flags) ? d.flags : [];
  if (flags.length > 60) fail('Too many items');
  const seen = new Set();
  const rows = [];
  for (const f of flags) {
    const key = clip(f && f.key, 40);
    if (!KEY_RE.test(key) || seen.has(key)) continue;
    const state = String(f.state || '').trim();
    if (!STOCK_STATES.has(state)) continue;
    seen.add(key);
    rows.push({ key, state, note: clip(f.note, 200) });
  }

  const now = nowISO();
  const batch = [env.DB.prepare('DELETE FROM inspection_stock WHERE inspection_id = ?').bind(r.id)];
  for (const x of rows) {
    batch.push(env.DB.prepare(
      `INSERT INTO inspection_stock (inspection_id, item_key, state, note, saved_at, saved_by)
       VALUES (?, ?, ?, ?, ?, ?)`).bind(r.id, x.key, x.state, x.note, now, me.name || ''));
  }
  batch.push(env.DB.prepare(
    'UPDATE inspections SET stock_checked_at = ?, stock_checked_by = ? WHERE id = ?')
    .bind(now, me.name || '', r.id));
  await env.DB.batch(batch);

  return { ok: true, saved: rows.length, checkedAt: now };
}

/* ─────────────── the checklist, edited ─────────────── */

function areaFields(d) {
  const label = clip(d.label, 120);
  if (!label) fail('Give the step a name');
  const key = clip(d.key, 40).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
    || label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
  if (!KEY_RE.test(key)) fail('That step name cannot be turned into a key — use some letters or digits');
  const stage = clip(d.stage, 20) || 'pre_arrival';
  if (stage !== 'any' && !STAGES[stage]) fail('Unknown stage: ' + stage);
  const min = Math.min(Math.max(Number(d.minPhotos) || 1, 1), MAX_PER_AREA);
  return {
    key, label, stage, min,
    room: clip(d.room, 40),
    hint: clip(d.hint, 240),
    required: d.required === undefined ? 1 : (d.required === true || d.required === 1 || d.required === '1' ? 1 : 0),
    sort: Number.isFinite(Number(d.sort)) ? Number(d.sort) : 0,
  };
}

export async function saveInspectionArea(env, me, d) {
  const f = areaFields(d);
  const property = clip(d.property, 120);
  if (property) {
    const p = await env.DB.prepare('SELECT 1 FROM properties WHERE name = ?').bind(property).first();
    if (!p) fail('Unknown unit: ' + property);
    if (!me.inScope(property)) fail('That unit is not one of yours');
  } else if (!me.isAdmin) {
    fail('Only an Admin can change the house standard — add the step to one unit instead');
  }
  const id = Number(d.id) || 0;
  if (id) {
    const cur = await env.DB.prepare(`SELECT property FROM inspection_areas WHERE id = ? AND removed_at = ''`).bind(id).first();
    if (!cur) fail('Step not found');
    if (cur.property !== property) fail('A step cannot be moved between units — remove it and add it again');
    await env.DB.prepare(
      `UPDATE inspection_areas SET label = ?, room = ?, hint = ?, stage = ?, min_photos = ?, required = ?, sort = ?
        WHERE id = ?`).bind(f.label, f.room, f.hint, f.stage, f.min, f.required, f.sort, id).run();
    return { ok: true, message: `“${f.label}” saved` };
  }
  const dup = await env.DB.prepare(
    `SELECT 1 FROM inspection_areas WHERE property = ? AND area_key = ? AND removed_at = ''`).bind(property, f.key).first();
  if (dup) fail(`“${f.label}” is already on this checklist`);
  if (!f.sort) {
    const n = await env.DB.prepare(
      `SELECT COALESCE(MAX(sort), 0) + 10 AS n FROM inspection_areas WHERE property = ?`).bind(property).first();
    f.sort = n.n;
  }
  await env.DB.prepare(
    `INSERT INTO inspection_areas (property, area_key, label, room, hint, stage, min_photos, required, sort, created_at, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(property, f.key, f.label, f.room, f.hint, f.stage, f.min, f.required, f.sort, nowISO(), me.username).run();
  return { ok: true, message: `“${f.label}” added${property ? ' to ' + property : ' to every unit'}` };
}

/* Soft remove, like property checklist steps: a round already submitted keeps
   the list it was judged against. */
export async function removeInspectionArea(env, me, d) {
  const id = Number(d.id) || 0;
  const a = await env.DB.prepare(`SELECT property, label FROM inspection_areas WHERE id = ? AND removed_at = ''`).bind(id).first();
  if (!a) fail('Step not found');
  if (!a.property && !me.isAdmin) fail('Only an Admin can change the house standard');
  if (a.property && !me.inScope(a.property)) fail('That unit is not one of yours');
  await env.DB.prepare(`UPDATE inspection_areas SET removed_at = ? WHERE id = ?`).bind(nowISO(), id).run();
  return { ok: true, message: `“${a.label}” removed` };
}

/* ─────────────── a round ─────────────── */

/* Opening a round is idempotent per unit + stage + date: a caretaker who taps
   twice, or two caretakers on the same flat, land on the same round rather
   than splitting the photos across two. */
export async function openInspection(env, me, d) {
  const property = clip(d.property, 120);
  if (!property) fail('Pick a unit');
  if (!me.inScope(property)) fail('That unit is not one of yours');
  const prop = await env.DB.prepare('SELECT 1 FROM properties WHERE name = ?').bind(property).first();
  if (!prop) fail('Unknown unit: ' + property);
  const stage = clip(d.stage, 20) || 'pre_arrival';
  if (!STAGES[stage]) fail('Unknown stage: ' + stage);
  const dueDate = clip(d.dueDate, 10) || todayIST();
  if (!ISO_D.test(dueDate)) fail('Bad date');
  let bookingRow = Number(d.bookingRow) || 0;
  if (bookingRow) {
    const b = await env.DB.prepare('SELECT id FROM bookings WHERE id = ?').bind(bookingRow).first();
    if (!b) fail('Booking not found');
  }
  const open = await env.DB.prepare(
    `SELECT * FROM inspections WHERE property = ? AND stage = ? AND due_date = ? AND status IN ('open','rework')
      ORDER BY id DESC LIMIT 1`).bind(property, stage, dueDate).first();
  if (open) {
    if (bookingRow && !open.booking_row) {
      await env.DB.prepare('UPDATE inspections SET booking_row = ? WHERE id = ?').bind(bookingRow, open.id).run();
      open.booking_row = bookingRow;
    }
    return { ok: true, id: open.id, round: roundOut(open), message: 'Carrying on with the round already open' };
  }
  const res = await env.DB.prepare(
    `INSERT INTO inspections (property, booking_row, stage, due_date, status, started_at, started_by)
     VALUES (?, ?, ?, ?, 'open', ?, ?)`
  ).bind(property, bookingRow, stage, dueDate, nowISO(), me.username).run();
  const id = res.meta.last_row_id;
  return { ok: true, id, message: `Round opened for ${property}` };
}

/* The round must still be open (or sent back) and in the caller's scope. */
async function writableRound(env, me, id) {
  const r = await env.DB.prepare('SELECT * FROM inspections WHERE id = ?').bind(Number(id) || 0).first();
  if (!r) fail('Round not found');
  if (!me.inScope(r.property)) fail('That round is not on one of your units');
  if (r.status === 'approved') fail('This round is approved — open a new one to shoot again');
  if (r.status === 'submitted' && !me.can('inspection.review')) {
    fail('This round is handed in and waiting for review. Ask your manager to send it back if a photo needs redoing.');
  }
  return r;
}

export async function uploadInspectionPhoto(env, me, id, areaKey, file) {
  const r = await writableRound(env, me, id);
  if (!file || typeof file.arrayBuffer !== 'function') fail('No photo received');
  if (!env.FILES) fail('Photo storage is not configured');
  const key = clip(areaKey, 40);
  const areas = await areasForRound(env, r.property, r.stage, r.id);
  const area = areas.find((a) => a.area_key === key);
  if (!area) fail('That step is not on this unit’s checklist');

  const counts = await env.DB.prepare(
    `SELECT COUNT(*) AS total, SUM(CASE WHEN area_key = ? THEN 1 ELSE 0 END) AS here
       FROM inspection_photos WHERE inspection_id = ?`).bind(key, r.id).first();
  if ((counts.total || 0) >= MAX_PHOTOS) fail(`A round can hold at most ${MAX_PHOTOS} photos`);
  if ((counts.here || 0) >= MAX_PER_AREA) fail(`“${area.label}” already has ${MAX_PER_AREA} photos — delete one first`);

  const type = String(file.type || '');
  if (!ALLOWED.test(type)) fail('Only photos (JPEG, PNG, WebP, HEIC) can be uploaded');
  const buf = await file.arrayBuffer();
  if (!buf.byteLength) fail('That photo is empty');
  if (buf.byteLength > MAX_BYTES) fail('Photo is too large (max 12 MB) — let the app shrink it first');

  const safe = String(file.name || 'shot.jpg').replace(/[^A-Za-z0-9._-]/g, '_').slice(-60);
  const r2key = `inspections/${r.id}/${key}-${Date.now()}-${safe}`;
  await env.FILES.put(r2key, buf, { httpMetadata: { contentType: type } });
  const att = await env.DB.prepare(
    `INSERT INTO attachments (entity_type, entity_id, kind, slot, r2_key, filename, content_type, size_bytes, uploaded_at)
     VALUES ('inspection', ?, 'inspection_photo', ?, ?, ?, ?, ?, ?)`
  ).bind(r.id, key, r2key, String(file.name || ''), type, buf.byteLength, todayIST()).run();
  const attachmentId = att.meta.last_row_id;
  const ins = await env.DB.prepare(
    `INSERT INTO inspection_photos (inspection_id, area_key, attachment_id, uploaded_at, uploaded_by)
     VALUES (?, ?, ?, ?, ?)`).bind(r.id, key, attachmentId, nowISO(), me.username).run();

  /* Shooting again after a send-back puts the round back in the caretaker's
     hands, so a reviewer is never looking at a half-redone set. */
  if (r.status === 'rework') {
    await env.DB.prepare(`UPDATE inspections SET status = 'open' WHERE id = ? AND status = 'rework'`).bind(r.id).run();
  }
  await recomputeScore(env, r.id);
  return { ok: true, id: ins.meta.last_row_id, attachmentId, area: key, message: `${area.label} — photo saved` };
}

export async function deleteInspectionPhoto(env, me, photoId) {
  const ph = await env.DB.prepare('SELECT * FROM inspection_photos WHERE id = ?').bind(Number(photoId) || 0).first();
  if (!ph) fail('Photo not found');
  const r = await env.DB.prepare('SELECT * FROM inspections WHERE id = ?').bind(ph.inspection_id).first();
  if (!r || !me.inScope(r.property)) fail('That photo is not from one of your units');
  /* A reviewer may prune at any time; the person who shot it may delete their
     own while the round is still theirs. */
  if (!me.can('inspection.review')) {
    if (r.status !== 'open' && r.status !== 'rework') fail('This round is handed in — a photo can no longer be deleted');
    if (ph.uploaded_by !== me.username && !me.isAdmin) fail('That photo was uploaded by someone else');
  }
  const att = await env.DB.prepare('SELECT r2_key FROM attachments WHERE id = ?').bind(ph.attachment_id).first();
  if (att && env.FILES) { try { await env.FILES.delete(att.r2_key); } catch {} }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM attachments WHERE id = ?').bind(ph.attachment_id),
    env.DB.prepare('DELETE FROM inspection_photos WHERE id = ?').bind(ph.id),
  ]);
  await recomputeScore(env, r.id);
  return { ok: true, message: 'Photo removed' };
}

/* What is still missing before a round can be handed in. */
async function missingAreas(env, round) {
  const areas = await areasForRound(env, round.property, round.stage, round.id);
  const { results } = await env.DB.prepare(
    `SELECT area_key, COUNT(*) AS n FROM inspection_photos WHERE inspection_id = ? GROUP BY area_key`).bind(round.id).all();
  const have = Object.fromEntries((results || []).map((r) => [r.area_key, r.n]));
  const required = areas.filter((a) => a.required);
  const missing = required.filter((a) => (have[a.area_key] || 0) < a.min_photos);
  return {
    areas, required, missing,
    coverage: required.length ? (required.length - missing.length) / required.length : 1,
  };
}

export async function submitInspection(env, me, d) {
  const r = await writableRound(env, me, d.row || d.id);
  const m = await missingAreas(env, r);
  if (m.missing.length) {
    fail(`${m.missing.length} photo${m.missing.length === 1 ? '' : 's'} still needed: ` +
      m.missing.slice(0, 6).map((a) => a.label).join(', ') + (m.missing.length > 6 ? '…' : ''));
  }
  const notes = clip(d.notes, 600);
  await env.DB.prepare(
    `UPDATE inspections SET status = 'submitted', submitted_at = ?, submitted_by = ?, notes = ?, coverage = ?
      WHERE id = ?`).bind(nowISO(), me.username, notes || r.notes, m.coverage, r.id).run();
  await recomputeScore(env, r.id);
  return { ok: true, message: `${r.property} handed in — ${m.required.length} required shots done` };
}

export async function reviewInspection(env, me, d) {
  const r = await env.DB.prepare('SELECT * FROM inspections WHERE id = ?').bind(Number(d.row || d.id) || 0).first();
  if (!r) fail('Round not found');
  if (!me.inScope(r.property)) fail('That round is not on one of your units');
  const decision = clip(d.decision, 20);
  if (decision !== 'approve' && decision !== 'rework') fail('Say approve or rework');
  const note = clip(d.note, 600);
  if (decision === 'rework' && !note) fail('Say what needs redoing — the caretaker only sees this note');
  await env.DB.prepare(
    `UPDATE inspections SET status = ?, reviewed_at = ?, reviewed_by = ?, review_note = ? WHERE id = ?`
  ).bind(decision === 'approve' ? 'approved' : 'rework', nowISO(), me.username, note, r.id).run();
  await recomputeScore(env, r.id);
  return {
    ok: true,
    message: decision === 'approve' ? `${r.property} approved — guest-ready` : `Sent back to ${r.submitted_by || 'the caretaker'}`,
  };
}

/* A reviewer's score on one picture: 0–10, plus a verdict and the issues they
   can see. This is the per-image figure the feature exists to produce. */
export async function scoreInspectionPhoto(env, me, d) {
  const ph = await env.DB.prepare('SELECT * FROM inspection_photos WHERE id = ?').bind(Number(d.id) || 0).first();
  if (!ph) fail('Photo not found');
  const r = await env.DB.prepare('SELECT property FROM inspections WHERE id = ?').bind(ph.inspection_id).first();
  if (!r || !me.inScope(r.property)) fail('That photo is not from one of your units');
  const clear = d.score === null || d.score === '' || d.score === undefined;
  let score = null;
  if (!clear) {
    score = Number(d.score);
    if (!Number.isFinite(score) || score < 0 || score > 10) fail('Score must be between 0 and 10');
    score = r1(score);
  }
  const verdict = clip(d.verdict, 20);
  if (verdict && !VERDICTS.has(verdict)) fail('Verdict must be clean, issue or blocker');
  const issues = parseIssues(d.issues);
  await env.DB.prepare(
    `UPDATE inspection_photos SET score = ?, verdict = ?, issues = ?, note = ?,
            score_source = ?, scored_at = ?, scored_by = ? WHERE id = ?`
  ).bind(score, verdict, JSON.stringify(issues), clip(d.note, 240),
         clear ? '' : 'manual', clear ? '' : nowISO(), clear ? '' : me.username, ph.id).run();
  const round = await recomputeScore(env, ph.inspection_id);
  return { ok: true, score, roundScore: round, message: clear ? 'Score cleared' : `Scored ${score}/10` };
}

/**
 * The round's score, out of 100.
 *
 *   average of the scored photos (0–10)  ×10          -> the quality figure
 *   × coverage (required areas actually photographed)  -> an incomplete round
 *                                                         cannot score full marks
 *   capped at 40 if any photo is a 'blocker'
 *
 * NULL until at least one photo is scored — an unscored round reads as "not
 * looked at yet", which is the truth, rather than as zero.
 */
async function recomputeScore(env, id) {
  const r = await env.DB.prepare('SELECT * FROM inspections WHERE id = ?').bind(id).first();
  if (!r) return null;
  const [agg, m] = await Promise.all([
    env.DB.prepare(
      `SELECT AVG(score) AS avg, COUNT(score) AS n,
              SUM(CASE WHEN verdict = 'blocker' THEN 1 ELSE 0 END) AS blockers
         FROM inspection_photos WHERE inspection_id = ?`).bind(id).first(),
    missingAreas(env, r),
  ]);
  let score = null;
  if (agg && agg.n) {
    score = r1(Math.min(agg.avg * 10 * m.coverage, agg.blockers ? BLOCKER_CAP : 100));
  }
  await env.DB.prepare('UPDATE inspections SET score = ?, coverage = ? WHERE id = ?')
    .bind(score, m.coverage, id).run();
  return score;
}

/* Deleting a round takes its photos and their R2 objects with it. */
export async function deleteInspection(env, me, d) {
  const id = Number(d.row || d.id) || 0;
  const r = await env.DB.prepare('SELECT * FROM inspections WHERE id = ?').bind(id).first();
  if (!r) fail('Round not found');
  if (!me.inScope(r.property)) fail('That round is not on one of your units');
  if (r.status === 'approved' && !me.isAdmin) fail('An approved round is the record of that stay — only an Admin can delete it');
  const { results } = await env.DB.prepare(
    `SELECT id, r2_key FROM attachments WHERE entity_type = 'inspection' AND entity_id = ?`).bind(id).all();
  for (const a of results || []) { if (env.FILES) { try { await env.FILES.delete(a.r2_key); } catch {} } }
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM attachments WHERE entity_type = 'inspection' AND entity_id = ?`).bind(id),
    env.DB.prepare('DELETE FROM inspection_photos WHERE inspection_id = ?').bind(id),
    env.DB.prepare('DELETE FROM inspections WHERE id = ?').bind(id),
  ]);
  return { ok: true, message: `Round for ${r.property} deleted (${(results || []).length} photos)` };
}

/**
 * ─────────────── THE AI SLOT ───────────────
 *
 * Not implemented, on purpose: the system has to collect the pictures before a
 * model has anything to look at. This is the whole contract when it is wired.
 *
 * `aiTarget` returns exactly what an image model needs for one round — each
 * photo's area, the instruction that shot was meant to satisfy, and the
 * attachment id to fetch the bytes with. A scorer then writes back through
 * scoreInspectionPhoto's own columns with score_source 'ai' and fills
 * inspections.ai_score / ai_summary / ai_model / ai_at, which every screen
 * already displays beside the human score rather than instead of it.
 *
 * Deliberate design notes for whoever builds it:
 *   * Score per IMAGE, not per round: 'the kitchen counter is 4/10' is
 *     actionable, 'the flat is 71' is not.
 *   * Judge the picture against `hint` — the instruction the cleaner was given
 *     — not against an idea of a clean flat in general.
 *   * Never overwrite a manual score. A person who has looked at the photo
 *     outranks the model; write the model's figure only where score_source is
 *     '' or 'ai'.
 *   * Meter it. src/aibudget.js already holds the spend meter and the stop at
 *     100% of budget; a round is ~15 images, so cost per round is the number
 *     that matters, and it should be recorded there like a question is.
 */
export async function aiTarget(env, me, id) {
  const { round, areas, photos } = await getInspection(env, me, id);
  const byKey = Object.fromEntries(areas.map((a) => [a.key, a]));
  return {
    ok: true,
    round: { id: round.id, property: round.property, stage: round.stage, dueDate: round.dueDate },
    shots: photos.map((p) => ({
      photoId: p.id, attachmentId: p.attachmentId, area: p.area,
      label: (byKey[p.area] || {}).label || p.area,
      hint: (byKey[p.area] || {}).hint || '',
      scored: p.score !== null, source: p.source,
    })),
    note: 'No scorer is wired yet — see the AI SLOT note in src/inspections.js.',
  };
}
