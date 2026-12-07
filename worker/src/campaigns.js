/**
 * Campaigns — one message, sent by hand to past guests over WhatsApp.
 *
 * What this module is NOT: a bulk sender. Nothing here contacts anybody. A
 * campaign is a saved message plus a record of who has already been written
 * to; the sending is a person opening each chat from the app and pressing
 * send. WhatsApp's click-to-chat link is the only path, and it carries text
 * only, so a campaign's photos travel through the phone's share sheet (the
 * same way the booking page's messages have always worked).
 *
 * The recipient list is not stored. There is no guest table in this schema —
 * a guest is a name on a booking row — so the app derives the list from the
 * booking log each time and this module records only what happened. The key
 * is the normalised guest name, which is how the app's own guest directory
 * identifies a returning guest (src/guests.tsx).
 *
 * Rights: reading a campaign, and ticking a guest off its list, is open to
 * any signed-in user — the list is built from the book, which a signed-in
 * user can already read, so gating it tighter would protect nothing. Writing
 * one is Admin, checked here; the same shape as the message library
 * (saveTemplate). If a role that must not read the book is ever added, gate
 * these in auth.js the way `logs` is gated at that point.
 */

const todayISO = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

class CampaignError extends Error {}
const fail = (m) => { throw new CampaignError(m); };

const MAX_IMAGES = 4;
const MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED = /^image\/(jpeg|png|webp|heic|heif)$/i;
const TITLE_MAX = 120;
const BODY_MAX = 4000;          // WhatsApp's own limit is ~65k; this is a message, not an essay

/* The same normalisation the app's guest directory uses. Both sides must
   agree or a tick would not find its guest again. */
const guestKey = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

const clean = (v, max) => String(v === undefined || v === null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, max);

/* Every campaign, newest first, each with its photos and its sends. The whole
   thing is small — a campaign is a few hundred bytes and a send a few dozen —
   so it is one payload rather than a list call plus a detail call. */
export async function listCampaigns(env) {
  const [{ results: rows }, { results: sends }, { results: images }] = await Promise.all([
    env.DB.prepare(
      `SELECT id, title, body, status, created_at, created_by, updated_at, updated_by
         FROM campaigns WHERE removed_at = '' ORDER BY id DESC`).all(),
    env.DB.prepare(
      `SELECT s.campaign_id, s.guest_key, s.guest_name, s.phone, s.times, s.sent_by, s.sent_at
         FROM campaign_sends s JOIN campaigns c ON c.id = s.campaign_id
        WHERE c.removed_at = '' ORDER BY s.sent_at`).all(),
    env.DB.prepare(
      `SELECT a.id, a.entity_id, a.filename, a.content_type FROM attachments a
         JOIN campaigns c ON c.id = a.entity_id
        WHERE a.entity_type = 'campaign' AND a.kind = 'campaign_image' AND c.removed_at = ''
        ORDER BY a.id`).all(),
  ]);
  const byId = new Map((rows || []).map((r) => [r.id, { ...r, images: [], sends: [] }]));
  for (const i of images || []) byId.get(i.entity_id)?.images.push({ id: i.id, name: i.filename, type: i.content_type });
  for (const s of sends || []) byId.get(s.campaign_id)?.sends.push({
    key: s.guest_key, name: s.guest_name, phone: s.phone, times: s.times, by: s.sent_by, at: s.sent_at,
  });
  return { ok: true, campaigns: [...byId.values()] };
}

/* Create or edit. An edit of a campaign already part-sent is allowed and
   deliberately does not clear the ticks: the usual reason to edit is a typo
   or a changed date, and wiping the record of who was already written to
   would send them the whole thing twice. */
export async function saveCampaign(env, me, d) {
  if (!me.isAdmin) fail('Only an Admin can create or change a campaign');
  const id = Number(d?.id) || 0;
  const title = clean(d?.title, TITLE_MAX);
  const body = clean(d?.body, BODY_MAX);
  if (!title) fail('Give the campaign a name');
  if (!body) fail('Write the message first');
  const status = d?.status === 'done' ? 'done' : 'open';
  const now = new Date().toISOString();
  if (id) {
    const cur = await env.DB.prepare(`SELECT id FROM campaigns WHERE id = ? AND removed_at = ''`).bind(id).first();
    if (!cur) fail('Campaign not found');
    await env.DB.prepare(
      `UPDATE campaigns SET title = ?, body = ?, status = ?, updated_at = ?, updated_by = ? WHERE id = ?`)
      .bind(title, body, status, now, me.username, id).run();
    return { ok: true, message: 'Campaign saved', id };
  }
  const r = await env.DB.prepare(
    `INSERT INTO campaigns (title, body, status, created_at, created_by, updated_at, updated_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(title, body, status, now, me.username, now, me.username).run();
  return { ok: true, message: 'Campaign created', id: Number(r.meta?.last_row_id || 0) };
}

/* Soft delete, so a campaign that was half sent still has a record behind it;
   its photos are hard-deleted, because an orphaned object in the bucket is
   cost and risk with nothing reading it. */
export async function removeCampaign(env, me, d) {
  if (!me.isAdmin) fail('Only an Admin can delete a campaign');
  const id = Number(d?.id) || 0;
  const cur = await env.DB.prepare(`SELECT id FROM campaigns WHERE id = ? AND removed_at = ''`).bind(id).first();
  if (!cur) fail('Campaign not found');
  const { results } = await env.DB.prepare(
    `SELECT id, r2_key FROM attachments WHERE entity_type = 'campaign' AND entity_id = ? AND kind = 'campaign_image'`)
    .bind(id).all();
  for (const a of results || []) {
    if (env.FILES) { try { await env.FILES.delete(a.r2_key); } catch {} }
    await env.DB.prepare('DELETE FROM attachments WHERE id = ?').bind(a.id).run();
  }
  await env.DB.prepare(`UPDATE campaigns SET removed_at = ?, updated_by = ? WHERE id = ?`)
    .bind(new Date().toISOString(), me.username, id).run();
  return { ok: true, message: 'Campaign deleted' };
}

export async function uploadCampaignImage(env, me, campaignId, file) {
  if (!me.isAdmin) fail('Only an Admin can change a campaign');
  if (!campaignId) fail('Create the campaign first, then add a photo');
  if (!file || typeof file.arrayBuffer !== 'function') fail('No file received');
  if (!env.FILES) fail('File storage is not configured');
  const c = await env.DB.prepare(`SELECT id FROM campaigns WHERE id = ? AND removed_at = ''`).bind(campaignId).first();
  if (!c) fail('Campaign not found');
  const n = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM attachments WHERE entity_type = 'campaign' AND entity_id = ? AND kind = 'campaign_image'`)
    .bind(campaignId).first();
  if ((n?.n || 0) >= MAX_IMAGES) fail(`A campaign can carry at most ${MAX_IMAGES} photos`);
  const type = String(file.type || '');
  if (!ALLOWED.test(type)) fail('Only photos (JPEG, PNG, WebP, HEIC) can be attached');
  const buf = await file.arrayBuffer();
  if (!buf.byteLength) fail('File is empty');
  if (buf.byteLength > MAX_BYTES) fail('Photo is too large (max 8 MB)');
  const safe = String(file.name || 'photo').replace(/[^A-Za-z0-9._-]/g, '_').slice(-60);
  const key = `campaigns/${campaignId}/${Date.now()}-${safe}`;
  await env.FILES.put(key, buf, { httpMetadata: { contentType: type } });
  await env.DB.prepare(
    `INSERT INTO attachments (entity_type, entity_id, kind, slot, r2_key, filename, content_type, size_bytes, uploaded_at)
     VALUES ('campaign', ?, 'campaign_image', '', ?, ?, ?, ?, ?)`)
    .bind(campaignId, key, String(file.name || ''), type, buf.byteLength, todayISO()).run();
  return { ok: true, message: 'Photo added' };
}

export async function deleteCampaignImage(env, me, id) {
  if (!me.isAdmin) fail('Only an Admin can change a campaign');
  const row = await env.DB.prepare(
    `SELECT r2_key FROM attachments WHERE id = ? AND entity_type = 'campaign' AND kind = 'campaign_image'`)
    .bind(Number(id) || 0).first();
  if (!row) fail('Photo not found');
  if (env.FILES) { try { await env.FILES.delete(row.r2_key); } catch {} }
  await env.DB.prepare('DELETE FROM attachments WHERE id = ?').bind(Number(id) || 0).run();
  return { ok: true, message: 'Photo removed' };
}

/* One guest written to. Called after the chat has been opened, so the tick
   means "WhatsApp was opened for this guest with this text", which is as much
   as any client can honestly know — WhatsApp never tells us the message left.
   A repeat is an update with times + 1 rather than a second row. */
export async function logCampaignSend(env, me, d) {
  const campaign = Number(d?.campaign) || 0;
  const key = guestKey(d?.name);
  if (!campaign) fail('Campaign is required');
  if (!key) fail('Guest is required');
  const c = await env.DB.prepare(`SELECT id FROM campaigns WHERE id = ? AND removed_at = ''`).bind(campaign).first();
  if (!c) fail('Campaign not found');
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO campaign_sends (campaign_id, guest_key, guest_name, phone, times, sent_by, sent_at)
     VALUES (?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT(campaign_id, guest_key) DO UPDATE SET
       times = times + 1, sent_by = excluded.sent_by, sent_at = excluded.sent_at,
       phone = excluded.phone, guest_name = excluded.guest_name`)
    .bind(campaign, key, clean(d?.name, 120), clean(d?.phone, 32), me.username, now).run();
  return { ok: true, message: 'Marked as sent', at: now, by: me.username };
}

/* Untick — the chat was opened by mistake, or closed without sending. */
export async function unlogCampaignSend(env, me, d) {
  const campaign = Number(d?.campaign) || 0;
  const key = guestKey(d?.name);
  if (!campaign || !key) fail('Campaign and guest are required');
  await env.DB.prepare('DELETE FROM campaign_sends WHERE campaign_id = ? AND guest_key = ?')
    .bind(campaign, key).run();
  return { ok: true, message: 'Unmarked' };
}

export { CampaignError };
