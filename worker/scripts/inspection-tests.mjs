/**
 * Stay-ready inspection tests — LOCAL worker + local D1 only.
 *
 *   npx wrangler d1 execute spira --local --file=migrations/0017_inspections.sql
 *   npx wrangler dev --port 8799 --local
 *   node scripts/inspection-tests.mjs
 *
 * Covers the three things that would hurt most if they broke:
 *   1. a Caretaker cannot read the book, the stock or a guest's ID document;
 *   2. a scoped user cannot see, open or shoot a unit that is not theirs;
 *   3. a round cannot be handed in with a required shot missing.
 *
 * Creates uniquely-suffixed users and rounds each run, deletes the rounds it
 * created and deactivates the users (there is no deleteUser action by design —
 * a user is deactivated so their tickets keep an author).
 */
const API = process.env.NEW_API || 'http://127.0.0.1:8799/';
const OWNER_PIN = process.env.PIN || '2468';

if (!/127\.0\.0\.1|localhost/.test(API)) {
  console.error('Refusing to run against a non-local API:', API);
  process.exit(2);
}

const sfx = Date.now().toString(36).slice(-5);
const OWNER = { user: '', pin: OWNER_PIN };

function url(who, action, params = {}) {
  const u = new URL(API);
  u.searchParams.set('action', action);
  u.searchParams.set('pin', who.pin);
  if (who.user) u.searchParams.set('user', who.user);
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue;
    u.searchParams.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  }
  return u;
}
const call = async (who, action, params) => (await fetch(url(who, action, params))).json();

/* Any bytes will do: the Worker checks the declared type and the size, never
   decodes the image. Keeping it tiny keeps the local R2 directory tiny. */
const shot = (n = 1) => new Blob([new Uint8Array(512).fill(n)], { type: 'image/png' });
async function send(who, roundId, area, n = 1) {
  const fd = new FormData();
  fd.append('row', String(roundId));
  fd.append('area', area);
  fd.append('file', shot(n), area + '.png');
  const res = await fetch(url(who, 'uploadInspectionPhoto'), { method: 'POST', body: fd });
  return res.json();
}

let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  ✅ ${name}`); }
  else { fail++; console.log(`  ❌ ${name}${detail ? ' — ' + JSON.stringify(detail) : ''}`); }
}
const errs = (r, re) => re.test(String((r && r.error) || ''));

/* ── two units to scope against ── */
const props = await call(OWNER, 'properties');
if (!Array.isArray(props) || props.length < 2) {
  console.error('Needs at least two properties in the local DB. Seed it first.');
  process.exit(2);
}
const UNIT = props[0].name, OTHER = props[1].name;
console.log(`units: "${UNIT}" (in scope) / "${OTHER}" (out of scope)\n`);

/* ── people ── */
console.log('people');
const CARE = { user: 'care_' + sfx, pin: '7311' };
const MGR  = { user: 'imgr_' + sfx, pin: '7312' };
const HOST = { user: 'host_' + sfx, pin: '7313' };

let r = await call(OWNER, 'addUser', { payload: { username: MGR.user, pin: MGR.pin, role: 'Manager', managerId: 0 } });
check('create a Manager', r.ok, r);
const mgrId = (await call(OWNER, 'users')).users.find((u) => u.username === MGR.user).id;

r = await call(OWNER, 'addUser', { payload: { username: CARE.user, pin: CARE.pin, role: 'Caretaker', managerId: mgrId, propertyScope: [UNIT] } });
check('create a Caretaker scoped to one unit', r.ok, r);
r = await call(OWNER, 'addUser', { payload: { username: HOST.user, pin: HOST.pin, role: 'Host', managerId: mgrId, propertyScope: [OTHER] } });
check('create a Host scoped to the other unit', r.ok, r);
check('a scope cannot name a unit that does not exist',
  errs(await call(OWNER, 'addUser', { payload: { username: 'x_' + sfx, pin: '1234', role: 'Host', managerId: 0, propertyScope: ['Nowhere 101'] } }), /Unknown unit/));
check('an Admin cannot be scoped to certain units',
  errs(await call(OWNER, 'addUser', { payload: { username: 'y_' + sfx, pin: '1234', role: 'Admin', propertyScope: [UNIT] } }), /never limited/));

const care = (await call(OWNER, 'users')).users.find((u) => u.username === CARE.user);
const host = (await call(OWNER, 'users')).users.find((u) => u.username === HOST.user);
check('the scope comes back on the user list', JSON.stringify(care.propertyScope) === JSON.stringify([UNIT]), care.propertyScope);

/* ── what a Caretaker must not reach ── */
console.log('\nwhat a Caretaker cannot read');
r = await call(CARE, 'login');
check('Caretaker signs in', r.ok && r.user.role === 'Caretaker', r);
check('login reports the scope', JSON.stringify(r.user.scope) === JSON.stringify([UNIT]), r.user);
check('the book is refused',        errs(await call(CARE, 'logs'), /does not have the right/));
check('the stock is refused',       errs(await call(CARE, 'invData'), /does not have the right/));
check('the ID list is refused',     errs(await call(CARE, 'idDocs'), /does not have the right/));
check('ID slots are refused',       errs(await call(CARE, 'idStatus'), /does not have the right/));
check('the report is refused',      errs(await call(CARE, 'dashboard'), /does not have the right/));
check('the AI analyst is refused',  errs(await call(CARE, 'askAI', { payload: { question: 'revenue?' } }), /does not have the right/));
check('user management is refused', errs(await call(CARE, 'addUser', { payload: { username: 'z', pin: '1234', role: 'Admin' } }), /does not have the right/));

const cp = await call(CARE, 'properties');
check('only the scoped unit is listed', Array.isArray(cp) && cp.length === 1 && cp[0].name === UNIT, cp);
check('the rent we pay is stripped', cp[0].rent === 0, cp[0]);
const op = await call(OWNER, 'properties');
check('an Admin still sees every unit and its rent', op.length >= 2, op.length);

/* ── the checklist ── */
console.log('\nthe checklist');
const setup = await call(CARE, 'inspectionSetup');
check('the house standard is 20 steps', setup.areas.filter((a) => !a.property).length === 20, setup.areas.length);
check('the caretaker only sees their unit', setup.properties.length === 1 && setup.properties[0].name === UNIT, setup.properties);
check('a Caretaker cannot edit the checklist',
  errs(await call(CARE, 'saveInspectionArea', { payload: { label: 'Nope' } }), /does not have the right/));
r = await call(MGR, 'saveInspectionArea', { payload: { property: UNIT, label: 'Jacuzzi ' + sfx, room: 'Bathroom', hint: 'Drained and wiped', required: false, sort: 999 } });
check('a Manager adds a step to one unit', r.ok, r);
const unitArea = (await call(OWNER, 'inspectionSetup')).areas.find((a) => a.label === 'Jacuzzi ' + sfx);
check('the unit step is on that unit only', unitArea && unitArea.property === UNIT, unitArea);
check('a Manager cannot change the house standard',
  errs(await call(MGR, 'saveInspectionArea', { payload: { label: 'House wide ' + sfx } }), /Only an Admin/));
check('a step needs a name', errs(await call(OWNER, 'saveInspectionArea', { payload: { property: UNIT, label: '' } }), /Give the step a name/));
check('the same step cannot be added twice',
  errs(await call(MGR, 'saveInspectionArea', { payload: { property: UNIT, label: 'Jacuzzi ' + sfx } }), /already on this checklist/));

/* ── opening a round ── */
console.log('\nopening a round');
check('a unit out of scope cannot be opened',
  errs(await call(CARE, 'openInspection', { payload: { property: OTHER } }), /not one of yours/));
check('an unknown unit is refused',
  errs(await call(OWNER, 'openInspection', { payload: { property: 'Nowhere 101' } }), /Unknown unit/));
r = await call(CARE, 'openInspection', { payload: { property: UNIT, stage: 'pre_arrival' } });
check('the Caretaker opens a round', r.ok && r.id > 0, r);
const ROUND = r.id;
const again = await call(CARE, 'openInspection', { payload: { property: UNIT, stage: 'pre_arrival' } });
check('opening it twice lands on the same round', again.id === ROUND, again);
check('a Host cannot open a round at all',
  errs(await call(HOST, 'openInspection', { payload: { property: OTHER } }), /does not have the right/));

/* ── shooting it ── */
console.log('\nshooting the round');
r = await send(CARE, ROUND, 'entrance');
check('upload a photo against a step', r.ok && r.attachmentId > 0, r);
const ATT = r.attachmentId;
check('a step not on the checklist is refused', errs(await send(CARE, ROUND, 'helipad'), /not on this unit/));
r = await call(HOST, 'inspection', { row: ROUND });
check('a Host cannot open another unit’s round', errs(r, /not on one of your units/), r);

let det = await call(CARE, 'inspection', { row: ROUND });
check('the round carries its checklist and photos', det.areas.length === 21 && det.photos.length === 1, [det.areas.length, det.photos.length]);
check('the photo records who shot it', det.photos[0].uploadedBy === CARE.user, det.photos[0]);
check('the photo starts unscored', det.photos[0].score === null, det.photos[0]);

const required = det.areas.filter((a) => a.required);
r = await call(CARE, 'submitInspection', { row: ROUND });
check('an incomplete round cannot be handed in', errs(r, /still needed/), r);
check('the error names what is missing', /Living room/.test(r.error || ''), r.error);

for (const a of required) if (a.key !== 'entrance') {
  const u = await send(CARE, ROUND, a.key);
  if (u.error) { check('upload ' + a.key, false, u); break; }
}
det = await call(CARE, 'inspection', { row: ROUND });
check(`all ${required.length} required steps shot`, det.photos.length === required.length, det.photos.length);
r = await call(CARE, 'submitInspection', { row: ROUND, payload: { notes: 'Kettle replaced' } });
check('a complete round hands in', r.ok, r);
check('a handed-in round cannot be shot again by the caretaker', errs(await send(CARE, ROUND, 'sofa'), /waiting for review/));

/* ── the photos themselves ── */
console.log('\nreading the photos back');
let res = await fetch(url(CARE, 'getAttachment', { id: ATT }));
check('the Caretaker can open their own inspection photo', res.status === 200 && /^image\//.test(res.headers.get('content-type')), res.status);
res = await fetch(url(HOST, 'getAttachment', { id: ATT }));
check('a Host cannot open another unit’s photo', /not from one of your units/.test(await res.text()));
/* A guest ID document on any booking, to prove the kind gate holds. */
const logs = await call(OWNER, 'logs');
const bookingRow = logs.bookings.rows[0].r;
const idFd = new FormData();
idFd.append('row', String(bookingRow)); idFd.append('slot', 'lead');
idFd.append('file', shot(9), 'id.png');
const idUp = await (await fetch(url(OWNER, 'uploadAttachment'), { method: 'POST', body: idFd })).json();
if (idUp.ok) {
  const idAtt = (await call(OWNER, 'listAttachments', { row: bookingRow })).find((a) => a.slot === 'lead');
  res = await fetch(url(CARE, 'getAttachment', { id: idAtt.id }));
  check('a Caretaker cannot open a guest ID document', /cannot open guest ID documents/.test(await res.text()));
  res = await fetch(url(MGR, 'getAttachment', { id: idAtt.id }));
  check('a Manager still can', res.status === 200, res.status);
  await call(OWNER, 'deleteAttachment', { id: idAtt.id });
} else {
  check('upload a guest ID to test the kind gate', false, idUp);
}

/* ── scoring and review ── */
console.log('\nscoring and review');
const photo = det.photos[0];
check('a Caretaker cannot score',
  errs(await call(CARE, 'scoreInspectionPhoto', { payload: { id: photo.id, score: 9 } }), /does not have the right/));
check('a score above 10 is refused',
  errs(await call(MGR, 'scoreInspectionPhoto', { payload: { id: photo.id, score: 11 } }), /between 0 and 10/));
r = await call(MGR, 'scoreInspectionPhoto', { payload: { id: photo.id, score: 8, verdict: 'clean' } });
check('a Manager scores one photo out of 10', r.ok && r.score === 8, r);
check('the round score follows the photo', r.roundScore === 80, r);
r = await call(MGR, 'scoreInspectionPhoto', { payload: { id: det.photos[1].id, score: 4, verdict: 'blocker', issues: ['hair on floor'] } });
check('a blocker caps the round at 40', r.roundScore === 40, r);
r = await call(MGR, 'scoreInspectionPhoto', { payload: { id: det.photos[1].id, score: 7, verdict: 'issue' } });
check('clearing the blocker lifts the cap', r.roundScore === 75, r);
det = await call(MGR, 'inspection', { row: ROUND });
check('the issue text is kept', det.photos[1].verdict === 'issue', det.photos[1]);
check('the scorer is recorded', det.photos[0].scoredBy === MGR.user && det.photos[0].source === 'manual', det.photos[0]);

check('sending back needs a reason',
  errs(await call(MGR, 'reviewInspection', { row: ROUND, payload: { decision: 'rework' } }), /Say what needs redoing/));
r = await call(MGR, 'reviewInspection', { row: ROUND, payload: { decision: 'rework', note: 'Redo the bathroom mirror' } });
check('a Manager sends the round back', r.ok, r);
det = await call(CARE, 'inspection', { row: ROUND });
check('the caretaker sees the note', det.round.status === 'rework' && /mirror/.test(det.round.reviewNote), det.round);
r = await send(CARE, ROUND, 'bath1_basin');
check('a sent-back round can be shot again', r.ok, r);
det = await call(CARE, 'inspection', { row: ROUND });
check('shooting again reopens it', det.round.status === 'open', det.round.status);
await call(CARE, 'submitInspection', { row: ROUND });
r = await call(MGR, 'reviewInspection', { row: ROUND, payload: { decision: 'approve', note: 'Good' } });
check('a Manager approves', r.ok && /approved/.test(r.message), r);
check('an approved round is closed to new photos', errs(await send(CARE, ROUND, 'sofa'), /approved/));
check('a Caretaker cannot approve',
  errs(await call(CARE, 'reviewInspection', { row: ROUND, payload: { decision: 'approve' } }), /does not have the right/));

/* ── the list ── */
console.log('\nthe list');
let list = await call(CARE, 'inspections');
check('the Caretaker sees their round', list.rounds.some((x) => x.id === ROUND), list.rounds.length);
check('the list carries the score and the counts',
  list.rounds[0].score === 75 && list.rounds[0].photos === required.length + 1, list.rounds[0]);
check('a guest name is not in a Caretaker’s list', list.rounds.every((x) => !x.stay || !x.stay.guest));
list = await call(HOST, 'inspections');
check('a Host sees nothing from a unit that is not theirs', !list.rounds.some((x) => x.id === ROUND), list.rounds.length);
check('a Host filtering by another unit is refused',
  errs(await call(HOST, 'inspections', { property: UNIT }), /not one of yours/));
list = await call(MGR, 'inspections', { status: 'approved', property: UNIT });
check('a Manager can filter by unit and status', list.rounds.every((x) => x.status === 'approved' && x.property === UNIT), list.rounds.length);
check('a bad status is refused', errs(await call(MGR, 'inspections', { status: 'sideways' }), /Unknown status/));

/* ── the AI slot ── */
r = await call(MGR, 'inspectionAiTarget', { row: ROUND });
check('the AI hand-off lists each shot with its instruction',
  r.ok && r.shots.length === required.length + 1 && r.shots[0].hint, r.shots && r.shots[0]);

/* ── cleanup ── */
console.log('\ncleanup');
check('a Caretaker cannot delete a round',
  errs(await call(CARE, 'deleteInspection', { row: ROUND }), /does not have the right/));
check('a Manager cannot delete an approved round', errs(await call(MGR, 'deleteInspection', { row: ROUND }), /only an Admin/));
r = await call(OWNER, 'deleteInspection', { row: ROUND });
check('an Admin deletes the round and its photos', r.ok, r);
check('the photos are gone with it', (await (await fetch(url(OWNER, 'getAttachment', { id: ATT }))).text()).includes('not found'));
await call(OWNER, 'removeInspectionArea', { payload: { id: unitArea.id } });
for (const u of [care.id, host.id, mgrId]) await call(OWNER, 'updateUser', { row: u, payload: { active: false } });
console.log('  (test users deactivated)');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
