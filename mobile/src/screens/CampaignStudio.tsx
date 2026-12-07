/* Campaigns — Marketing studio.
 *
 * One message, written once, then sent by hand to past guests over WhatsApp,
 * one chat at a time. Three views in one container:
 *
 *   list    every campaign, with how far through it is
 *   edit    write the message, attach photos (Admin)
 *   send    the guest list, one tap per guest
 *
 * Nothing here sends anything by itself, and that is the design, not a gap.
 * WhatsApp's click-to-chat link opens the chat with the text ready and a
 * person presses send: it is the only way a business may write to people it
 * has hosted without a template approved by Meta, and it means a careless
 * campaign cannot reach two hundred guests before anyone reads it.
 *
 * The recipient list is never stored. It is derived from the booking log the
 * app already holds (useGuestDirectory), so it is always current, and the
 * server records only who was actually written to.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  Image, Linking, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { C, F, G } from '../theme';
import { Glass } from '../motion';
import { useStore } from '../store';
import { api } from '../api';
import { Btn, SearchInput, ShimmerCard, confirmDestructive, useToast } from '../ui';
import { usePhotoFiles } from '../messages';
import { useGuestDirectory, KnownGuest } from '../guests';
import { renderMessage, waLink } from '../logic';

/* ── the shape the worker returns (src/campaigns.js) ── */
type CampImage = { id: number; name: string; type: string };
type CampSend = { key: string; name: string; phone: string; times: number; by: string; at: string };
type Campaign = {
  id: number; title: string; body: string; status: 'open' | 'done';
  created_at: string; created_by: string; updated_at: string; updated_by: string;
  images: CampImage[]; sends: CampSend[];
};
type Staged = { uri: string; name: string; mimeType: string };

const MAX_PHOTOS = 4;          // the worker enforces the same number
/* The same normalisation the guest directory and the worker use, so a tick
   finds its guest again however the name was typed on a later booking. */
const keyOf = (n: string) => String(n || '').trim().replace(/\s+/g, ' ').toLowerCase();
const firstName = (n: string) => String(n || '').trim().split(/\s+/)[0] || '';
const digits = (p: string) => String(p || '').replace(/\D/g, '');
/* What a campaign may say about the guest it is going to. Anything else left
   in {braces} is flagged in the editor rather than sent as-is. */
const VARS = ['first_name', 'name', 'unit'];

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayLabel = (k: string) =>
  (k ? Number(k.slice(8)) + ' ' + MON[Number(k.slice(5, 7)) - 1] + ' ' + k.slice(2, 4) : '');
const stamp = (iso: string) => {
  const d = iso ? new Date(iso) : null;
  if (!d || isNaN(d.getTime())) return '';
  let h = d.getHours(); const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12;
  return d.getDate() + ' ' + MON[d.getMonth()] + ', ' + h + ':' + String(d.getMinutes()).padStart(2, '0') + ap;
};

export default function CampaignStudio() {
  const s = useStore();
  const [list, setList] = useState<Campaign[] | null>(null);
  const [err, setErr] = useState('');
  const [view, setView] = useState<'list' | 'edit' | 'send'>('list');
  const [openId, setOpenId] = useState(0);
  const [editId, setEditId] = useState(0);          // 0 = a new campaign
  const admin = s.me?.role === 'Admin';

  /* Loaded the first time the Marketing studio is opened, not at sign-in:
     the pane is mounted from the start so a half-written campaign survives a
     glance at another tab, and nobody should pay for a call they never asked
     for. */
  const load = async (quiet?: boolean) => {
    try {
      const r = await api.campaigns(s.pin);
      setList((r.campaigns || []) as Campaign[]);
      setErr('');
    } catch (e: any) {
      const m = String(e?.message || e);
      setErr(/unknown action/i.test(m) ? 'Campaigns need the latest server — try again in a minute.' : m);
      if (!quiet) setList([]);
    }
  };
  useEffect(() => { if (s.studio === 'marketing' && list === null && !err) load(); }, [s.studio]);

  const open = list?.find((c) => c.id === openId) || null;
  const editing = editId ? list?.find((c) => c.id === editId) || null : null;

  if (view === 'edit') {
    return (
      <Editor
        key={editId}
        campaign={editing}
        onCancel={() => setView(editing ? 'send' : 'list')}
        onSaved={async (id) => {
          await load();
          setOpenId(id);
          setView('send');
        }}
      />
    );
  }
  if (view === 'send' && open) {
    return (
      <SendList
        campaign={open}
        onBack={() => setView('list')}
        onEdit={() => { setEditId(open.id); setView('edit'); }}
        onChanged={(next) => setList((l) => (l || []).map((c) => (c.id === next.id ? next : c)))}
        onDeleted={() => { setView('list'); load(); }}
      />
    );
  }

  return (
    <ScrollView contentContainerStyle={st.page} showsVerticalScrollIndicator={false}>
      <Glass radius={22} strong>
        <View style={st.card}>
          <Text style={st.h}>Campaigns</Text>
          <Text style={st.lead}>
            One message to the guests who have already stayed — an offer, a new
            unit, a festival rate. Write it once here, then work down the list
            and send it to each guest on WhatsApp.
          </Text>
          {admin ? (
            <Btn
              title="New campaign"
              style={{ marginTop: 14 }}
              onPress={() => { setEditId(0); setView('edit'); }}
            />
          ) : null}
        </View>
      </Glass>

      {err ? (
        <Glass radius={22} strong><View style={st.card}><Text style={st.warn}>{err}</Text></View></Glass>
      ) : null}

      {list === null ? (
        <ShimmerCard lines={3} />
      ) : list.length === 0 && !err ? (
        <Glass radius={22} strong>
          <View style={st.card}>
            <Text style={st.emptyT}>No campaigns yet</Text>
            <Text style={st.lead}>
              {admin
                ? 'Create one above. Nothing is sent when you create it — a campaign is just the message, waiting for you to work through the guest list.'
                : 'An Admin writes the campaign; you will see it here and can send it to guests.'}
            </Text>
          </View>
        </Glass>
      ) : (
        list.map((c) => (
          <CampaignRow
            key={c.id}
            c={c}
            onPress={() => { setOpenId(c.id); setView('send'); }}
          />
        ))
      )}
    </ScrollView>
  );
}

/* ══ the list ══ */
function CampaignRow({ c, onPress }: { c: Campaign; onPress: () => void }) {
  const dir = useGuestDirectory();
  const total = useMemo(() => [...dir.values()].filter((g) => digits(g.phone).length >= 10).length, [dir]);
  const done = c.sends.length;
  const pct = total ? Math.min(1, done / total) : 0;
  return (
    <TouchableOpacity activeOpacity={0.85} onPress={onPress} accessibilityRole="button">
      <Glass radius={22} strong>
        <View style={st.card}>
          <View style={st.rowTop}>
            <Text style={st.cTitle} numberOfLines={2}>{c.title}</Text>
            <View style={[st.pill, c.status === 'done' && st.pillDone]}>
              <Text style={[st.pillT, c.status === 'done' && st.pillTDone]}>
                {c.status === 'done' ? 'Finished' : 'Open'}
              </Text>
            </View>
          </View>
          <Text style={st.preview} numberOfLines={2}>{c.body}</Text>
          <View style={st.barTrack}><View style={[st.barFill, { width: (pct * 100) + '%' }]} /></View>
          <Text style={st.meta}>
            {done} of {total || '—'} guests messaged
            {c.images.length ? ' · ' + c.images.length + ' photo' + (c.images.length === 1 ? '' : 's') : ''}
            {c.created_by ? ' · by ' + c.created_by : ''}
          </Text>
        </View>
      </Glass>
    </TouchableOpacity>
  );
}

/* ══ write it ══ */
function Editor({ campaign, onCancel, onSaved }: {
  campaign: Campaign | null; onCancel: () => void; onSaved: (id: number) => void;
}) {
  const s = useStore();
  const toast = useToast();
  const dir = useGuestDirectory();
  const [title, setTitle] = useState(campaign?.title || '');
  const [body, setBody] = useState(campaign?.body || '');
  const [kept, setKept] = useState<CampImage[]>(campaign?.images || []);
  const [added, setAdded] = useState<Staged[]>([]);
  const [busy, setBusy] = useState(false);

  /* Previewed against a real guest — the most recent one — so {first_name}
     is seen filled in rather than as a brace. */
  const sample = useMemo(
    () => [...dir.values()].filter((g) => digits(g.phone).length >= 10)
      .sort((a, b) => b.lastKey.localeCompare(a.lastKey))[0] || null,
    [dir]);
  const preview = renderFor(body, sample);
  /* A variable the campaign cannot fill would reach the guest as "{offer}". */
  const unknown = [...new Set((body.match(/\{([a-z][a-z0-9_]*)\}/g) || [])
    .map((x) => x.slice(1, -1)).filter((k) => VARS.indexOf(k) < 0))];

  const room = MAX_PHOTOS - kept.length - added.length;
  const pick = async () => {
    if (room <= 0) { toast('A campaign can carry ' + MAX_PHOTOS + ' photos', false); return; }
    if (Platform.OS !== 'web') {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) { toast('Photo access is needed to pick an image', false); return; }
    }
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'], quality: 0.75, allowsMultipleSelection: true, selectionLimit: room,
    });
    if (r.canceled || !r.assets?.length) return;
    setAdded((a) => [...a, ...r.assets.slice(0, room).map((x, i) => ({
      uri: x.uri, name: x.fileName || 'photo-' + (i + 1) + '.jpg', mimeType: x.mimeType || 'image/jpeg',
    }))]);
  };

  const save = async () => {
    if (!title.trim()) { toast('Give the campaign a name', false); return; }
    if (!body.trim()) { toast('Write the message first', false); return; }
    setBusy(true);
    try {
      const r = await api.saveCampaign(s.pin, { id: campaign?.id, title: title.trim(), body: body.trim() });
      const id = campaign?.id || r.id;
      /* Photos are staged while writing and uploaded once the campaign has an
         id — a new campaign has none until this call returns. */
      for (const im of (campaign?.images || [])) {
        if (!kept.find((k) => k.id === im.id)) await api.deleteCampaignImage(s.pin, im.id);
      }
      for (const f of added) await api.uploadCampaignImage(s.pin, id, f);
      toast(campaign ? 'Campaign saved' : 'Campaign created', true);
      onSaved(id);
    } catch (e: any) { toast(String(e?.message || e), false); }
    finally { setBusy(false); }
  };

  return (
    <ScrollView contentContainerStyle={st.page} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      <Glass radius={22} strong>
        <View style={st.card}>
          <Text style={st.h}>{campaign ? 'Edit campaign' : 'New campaign'}</Text>

          <Text style={st.label}>Name it (only you see this)</Text>
          <TextInput
            value={title} onChangeText={setTitle} style={st.input}
            placeholder="Diwali offer — returning guests" placeholderTextColor="#C0BFC6"
          />

          <Text style={[st.label, { marginTop: 14 }]}>The message</Text>
          <TextInput
            value={body} onChangeText={setBody} style={[st.input, st.area]} multiline
            textAlignVertical="top"
            placeholder={'Hi {first_name}! 🪔 …'} placeholderTextColor="#C0BFC6"
          />
          <Text style={st.hint}>
            {'{first_name}'} becomes the guest’s first name, {'{name}'} their full name,
            and {'{unit}'} the flat they last stayed in. Everything else is sent exactly as written.
          </Text>
          {unknown.length ? (
            <Text style={st.warn}>
              {'“' + unknown.map((u) => '{' + u + '}').join('”, “') + '” '}
              {unknown.length === 1 ? 'is not something a campaign can fill' : 'are not things a campaign can fill'} —
              it would reach the guest with the braces showing.
            </Text>
          ) : null}
        </View>
      </Glass>

      <Glass radius={22} strong>
        <View style={st.card}>
          <Text style={st.tag}>Photos</Text>
          <Text style={st.note}>
            WhatsApp’s chat link carries text only, so a photo is handed to the
            same chat through {Platform.OS === 'web' ? 'your browser’s share sheet, or saved to drag in' : 'the phone’s share sheet'}.
            It is attached to the campaign, not to the link.
          </Text>
          <View style={st.thumbs}>
            {kept.map((im) => (
              <View key={'k' + im.id}>
                <Image source={{ uri: api.attachmentUrl(s.pin, im.id) }} style={st.thumb} />
                <TouchableOpacity style={st.thumbX} hitSlop={6} accessibilityLabel="Remove photo"
                  onPress={() => setKept((k) => k.filter((x) => x.id !== im.id))}>
                  <Text style={st.thumbXT}>×</Text>
                </TouchableOpacity>
              </View>
            ))}
            {added.map((f, i) => (
              <View key={'a' + i}>
                <Image source={{ uri: f.uri }} style={st.thumb} />
                <TouchableOpacity style={st.thumbX} hitSlop={6} accessibilityLabel="Remove photo"
                  onPress={() => setAdded((a) => a.filter((_, j) => j !== i))}>
                  <Text style={st.thumbXT}>×</Text>
                </TouchableOpacity>
              </View>
            ))}
            {room > 0 ? (
              <TouchableOpacity style={st.addPhoto} onPress={pick} activeOpacity={0.8}>
                <Text style={st.addPhotoT}>+</Text>
                <Text style={st.addPhotoS}>Add</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </Glass>

      {body.trim() ? (
        <Glass radius={22} strong>
          <View style={st.card}>
            <Text style={st.tag}>{sample ? 'As ' + sample.name.split(/\s+/)[0] + ' will read it' : 'Preview'}</Text>
            <View style={st.bubble}><Text style={st.bubbleTxt}>{preview}</Text></View>
          </View>
        </Glass>
      ) : null}

      <View style={st.actions}>
        <Btn title="Cancel" kind="ghost" onPress={onCancel} style={{ flex: 1 }} />
        <Btn
          title={busy ? 'Saving…' : campaign ? 'Save changes' : 'Create campaign'}
          onPress={save} disabled={busy} style={{ flex: 1.4 }}
        />
      </View>
      <Text style={st.foot}>
        Creating a campaign sends nothing. The guest list opens next, and each
        guest is one tap from there.
      </Text>
    </ScrollView>
  );
}

/* ══ work through the guests ══ */
function SendList({ campaign, onBack, onEdit, onChanged, onDeleted }: {
  campaign: Campaign; onBack: () => void; onEdit: () => void;
  onChanged: (c: Campaign) => void; onDeleted: () => void;
}) {
  const s = useStore();
  const toast = useToast();
  const dir = useGuestDirectory();
  const admin = s.me?.role === 'Admin';
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'todo' | 'done'>('all');
  const [shown, setShown] = useState(60);

  const sent = useMemo(() => new Map(campaign.sends.map((x) => [x.key, x])), [campaign.sends]);
  const guests = useMemo(
    () => [...dir.values()]
      .filter((g) => digits(g.phone).length >= 10)
      .sort((a, b) => b.lastKey.localeCompare(a.lastKey) || a.name.localeCompare(b.name)),
    [dir]);

  const nq = q.trim().toLowerCase();
  const rows = guests.filter((g) => {
    if (nq && g.name.toLowerCase().indexOf(nq) < 0 && digits(g.phone).indexOf(nq) < 0) return false;
    const done = sent.has(keyOf(g.name));
    return filter === 'all' ? true : filter === 'done' ? done : !done;
  });

  const files = usePhotoFiles(campaign.images as any, s.pin);
  const canShareFiles = Platform.OS === 'web' && !!files && !!(navigator as any)?.canShare?.({ files });
  const sharePhotos = async () => {
    if (!campaign.images.length) return;
    if (Platform.OS === 'web') {
      if (!files) { toast('Photos are still loading — try again in a moment', false); return; }
      if (canShareFiles) { try { await (navigator as any).share({ files }); } catch { /* dismissed */ } return; }
      for (const f of files) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(f); a.download = f.name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }
      toast(files.length + ' photo' + (files.length === 1 ? '' : 's') + ' saved — drag them into the chat', true);
      return;
    }
    for (const im of campaign.images) await Linking.openURL(api.attachmentUrl(s.pin, im.id)).catch(() => {});
  };

  /* The tick is applied locally the moment WhatsApp opens: the list is being
     worked down one row at a time and must not jump about while the server
     answers. A failure puts the row back and says so. */
  const mark = (g: KnownGuest, on: boolean) => {
    const k = keyOf(g.name);
    const before = campaign.sends;
    const next = on
      ? [...before.filter((x) => x.key !== k),
         { key: k, name: g.name, phone: g.phone, times: 1, by: s.me?.username || '', at: new Date().toISOString() }]
      : before.filter((x) => x.key !== k);
    onChanged({ ...campaign, sends: next });
    const call = on
      ? api.logCampaignSend(s.pin, campaign.id, g.name, g.phone)
      : api.unlogCampaignSend(s.pin, campaign.id, g.name);
    call.catch((e: any) => {
      onChanged({ ...campaign, sends: before });
      toast(String(e?.message || e), false);
    });
  };

  const send = (g: KnownGuest) => {
    /* Open WhatsApp first, straight from the tap: on the web a popup opened
       after an await is blocked by the browser. */
    Linking.openURL(waLink(g.phone, renderFor(campaign.body, g)))
      .catch(() => toast('Couldn’t open WhatsApp', false));
    mark(g, true);
  };

  const done = campaign.sends.length;
  const left = guests.length - done;

  return (
    <ScrollView contentContainerStyle={st.page} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      <TouchableOpacity onPress={onBack} hitSlop={8} style={st.back} accessibilityRole="button">
        <Text style={st.backT}>‹ All campaigns</Text>
      </TouchableOpacity>

      <Glass radius={22} strong>
        <View style={st.card}>
          <View style={st.rowTop}>
            <Text style={st.h} numberOfLines={2}>{campaign.title}</Text>
            {admin ? (
              <TouchableOpacity onPress={onEdit} hitSlop={8}><Text style={st.link}>Edit</Text></TouchableOpacity>
            ) : null}
          </View>
          <View style={st.bubble}><Text style={st.bubbleTxt} selectable>{campaign.body}</Text></View>

          {campaign.images.length ? (
            <View style={st.photoRow}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {campaign.images.map((im) => (
                  <TouchableOpacity key={im.id} activeOpacity={0.85}
                    onPress={() => Linking.openURL(api.attachmentUrl(s.pin, im.id)).catch(() => {})}>
                    <Image source={{ uri: api.attachmentUrl(s.pin, im.id) }} style={st.thumb} />
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <Btn
                kind="mini"
                title={(Platform.OS === 'web' && !canShareFiles ? 'Save ' : 'Share ') + (campaign.images.length === 1 ? 'the photo' : 'the photos')}
                onPress={sharePhotos}
                disabled={Platform.OS === 'web' && !files}
              />
              <Text style={st.photoNote}>
                Send the text first, then {Platform.OS === 'web' && !canShareFiles ? 'save the photo and drag it into the same chat' : 'share the photo and pick the same chat'}.
              </Text>
            </View>
          ) : null}

          <View style={st.barTrack}>
            <View style={[st.barFill, { width: (guests.length ? (done / guests.length) * 100 : 0) + '%' }]} />
          </View>
          <Text style={st.meta}>
            {done} messaged · {left} to go
            {campaign.status === 'done' ? ' · marked finished' : ''}
          </Text>

          {admin ? (
            <View style={[st.actions, { marginTop: 12 }]}>
              <Btn
                kind="ghost"
                title={campaign.status === 'done' ? 'Reopen' : 'Mark finished'}
                style={{ flex: 1 }}
                onPress={async () => {
                  try {
                    const next = campaign.status === 'done' ? 'open' : 'done';
                    await api.saveCampaign(s.pin, { id: campaign.id, title: campaign.title, body: campaign.body, status: next });
                    onChanged({ ...campaign, status: next as 'open' | 'done' });
                  } catch (e: any) { toast(String(e?.message || e), false); }
                }}
              />
              <Btn
                kind="danger" title="Delete" style={{ flex: 1 }}
                onPress={() => confirmDestructive(
                  'Delete this campaign?',
                  'The message and its photos go. The record of who was already messaged goes with it.',
                  async () => {
                    try { await api.removeCampaign(s.pin, campaign.id); onDeleted(); }
                    catch (e: any) { toast(String(e?.message || e), false); }
                  })}
              />
            </View>
          ) : null}
        </View>
      </Glass>

      <Glass radius={22} strong>
        <View style={st.card}>
          <Text style={st.tag}>Past guests</Text>
          <Text style={st.note}>
            Everyone with a mobile number on a booking, most recent stay first.
            One tap opens their WhatsApp chat with the message filled in — you
            still press send there.
          </Text>
          <SearchInput value={q} onChange={setQ} placeholder="Search a name or number" />
          <View style={st.chips}>
            {([['all', 'Everyone'], ['todo', 'Not messaged'], ['done', 'Messaged']] as const).map(([k, label]) => (
              <TouchableOpacity key={k} onPress={() => { setFilter(k); setShown(60); }} activeOpacity={0.8}
                style={[st.chip, filter === k && st.chipOn]}>
                <Text style={[st.chipT, filter === k && st.chipTOn]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </Glass>

      {!s.logs ? (
        <ShimmerCard lines={3} />
      ) : rows.length === 0 ? (
        <Glass radius={22} strong>
          <View style={st.card}>
            <Text style={st.emptyT}>
              {guests.length === 0
                ? 'No past guest has a mobile number on their booking yet'
                : filter === 'todo' ? 'Everyone on this list has been messaged' : 'Nobody matches that'}
            </Text>
          </View>
        </Glass>
      ) : (
        <>
          {rows.slice(0, shown).map((g) => (
            <GuestRow
              key={keyOf(g.name)}
              g={g}
              send={sent.get(keyOf(g.name)) || null}
              onSend={() => send(g)}
              onUndo={() => mark(g, false)}
            />
          ))}
          {rows.length > shown ? (
            <Btn kind="ghost" title={'Show ' + Math.min(60, rows.length - shown) + ' more'} onPress={() => setShown((n) => n + 60)} />
          ) : (
            <Text style={st.foot}>{rows.length} guest{rows.length === 1 ? '' : 's'} on this list.</Text>
          )}
        </>
      )}
    </ScrollView>
  );
}

function GuestRow({ g, send, onSend, onUndo }: {
  g: KnownGuest; send: CampSend | null; onSend: () => void; onUndo: () => void;
}) {
  return (
    <Glass radius={18} strong>
      <View style={st.guest}>
        <View style={{ flex: 1 }}>
          <Text style={st.gName} numberOfLines={1}>{g.name}</Text>
          <Text style={st.gMeta} numberOfLines={1}>
            {g.stays} stay{g.stays === 1 ? '' : 's'}
            {g.lastKey ? ' · last ' + dayLabel(g.lastKey) : ''}
            {g.lastProp ? ' · ' + g.lastProp : ''}
            {g.stayingNow ? ' · staying now' : ''}
          </Text>
          {send ? (
            <Text style={st.gSent} numberOfLines={1}>
              ✓ Sent {stamp(send.at)}{send.by ? ' by ' + send.by : ''}{send.times > 1 ? ' · ' + send.times + '×' : ''}
            </Text>
          ) : null}
        </View>
        {send ? (
          <View style={st.gBtns}>
            <TouchableOpacity onPress={onUndo} hitSlop={8}><Text style={st.undo}>Undo</Text></TouchableOpacity>
            <Btn kind="mini" title="Again" onPress={onSend} />
          </View>
        ) : (
          <Btn kind="wa" title="WhatsApp" onPress={onSend} style={{ paddingHorizontal: 16 }} />
        )}
      </View>
    </Glass>
  );
}

/* The message as one guest will read it. Unknown braces are left alone, which
   is what the editor warns about rather than hiding. */
function renderFor(body: string, g: KnownGuest | null): string {
  return renderMessage(body, {
    first_name: firstName(g?.name || '') || 'there',
    name: g?.name || '',
    unit: g?.lastProp || '',
  }).text;
}

const st = StyleSheet.create({
  page: { padding: 14, paddingBottom: 130, gap: 12 },
  card: { padding: 16 },
  h: { flex: 1, fontFamily: F.xbold, fontSize: 21, color: C.ink, letterSpacing: -0.5 },
  lead: { fontFamily: F.med, fontSize: 13.5, color: C.bark, lineHeight: 20.5, marginTop: 6 },
  tag: {
    fontFamily: F.xbold, fontSize: 10.5, letterSpacing: 1.2, textTransform: 'uppercase',
    color: C.muted, marginBottom: 8,
  },
  note: { fontFamily: F.med, fontSize: 12.5, color: C.bark, lineHeight: 19, marginBottom: 12 },
  label: { fontFamily: F.semi, fontSize: 12, color: C.bark, marginBottom: 6 },
  hint: { fontFamily: F.med, fontSize: 11.5, color: C.muted, lineHeight: 17, marginTop: 7 },
  warn: { fontFamily: F.semi, fontSize: 12, color: C.red, lineHeight: 18, marginTop: 8 },
  input: {
    backgroundColor: 'rgba(255,255,255,0.8)', borderWidth: 1, borderColor: C.line, borderRadius: 14,
    paddingHorizontal: 13, paddingVertical: 11, fontFamily: F.med, fontSize: 14, color: C.ink,
  },
  area: { minHeight: 150, lineHeight: 21 },
  bubble: {
    backgroundColor: '#EAF6EC', borderRadius: 14, borderTopLeftRadius: 4,
    padding: 12, marginTop: 10,
  },
  bubbleTxt: { fontFamily: F.med, fontSize: 13.5, color: C.ink, lineHeight: 20 },
  actions: { flexDirection: 'row', gap: 10 },
  foot: { fontFamily: F.med, fontSize: 11.5, color: C.muted, textAlign: 'center', lineHeight: 17, marginTop: 4 },
  back: { paddingVertical: 2 },
  backT: { fontFamily: F.bold, fontSize: 13, color: C.bark },
  link: { fontFamily: F.bold, fontSize: 13, color: C.blue2 },

  rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  cTitle: { flex: 1, fontFamily: F.xbold, fontSize: 16, color: C.ink, letterSpacing: -0.3 },
  preview: { fontFamily: F.med, fontSize: 12.5, color: C.bark, lineHeight: 19, marginTop: 5 },
  pill: { paddingVertical: 3, paddingHorizontal: 9, borderRadius: 999, backgroundColor: C.amberbg },
  pillT: { fontFamily: F.bold, fontSize: 10, letterSpacing: 0.5, textTransform: 'uppercase', color: C.amber },
  pillDone: { backgroundColor: C.greenbg },
  pillTDone: { color: C.green },
  barTrack: { height: 5, borderRadius: 3, backgroundColor: C.bone, marginTop: 12, overflow: 'hidden' },
  barFill: { height: 5, borderRadius: 3, backgroundColor: G.gold2 },
  meta: { fontFamily: F.med, fontSize: 11.5, color: C.muted, marginTop: 7 },
  emptyT: { fontFamily: F.bold, fontSize: 14, color: C.ink },

  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  thumb: { width: 64, height: 64, borderRadius: 12, backgroundColor: C.bone },
  thumbX: {
    position: 'absolute', top: -6, right: -6, width: 22, height: 22, borderRadius: 11,
    backgroundColor: C.navy, alignItems: 'center', justifyContent: 'center',
  },
  thumbXT: { color: '#fff', fontFamily: F.bold, fontSize: 14, lineHeight: 16 },
  addPhoto: {
    width: 64, height: 64, borderRadius: 12, borderWidth: 1, borderColor: C.line,
    borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center',
  },
  addPhotoT: { fontFamily: F.bold, fontSize: 18, color: C.bark, lineHeight: 20 },
  addPhotoS: { fontFamily: F.semi, fontSize: 10.5, color: C.muted },
  photoRow: { gap: 8, marginTop: 12 },
  photoNote: { fontFamily: F.med, fontSize: 11.5, color: C.muted, lineHeight: 17 },

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 10 },
  chip: {
    paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.7)', borderWidth: 1, borderColor: C.line,
  },
  chipOn: { backgroundColor: C.navy, borderColor: C.navy },
  chipT: { fontFamily: F.semi, fontSize: 12, color: C.bark },
  chipTOn: { color: '#fff' },

  guest: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 13 },
  gName: { fontFamily: F.bold, fontSize: 14.5, color: C.ink },
  gMeta: { fontFamily: F.med, fontSize: 11.5, color: C.muted, marginTop: 2 },
  gSent: { fontFamily: F.semi, fontSize: 11.5, color: C.green, marginTop: 3 },
  gBtns: { alignItems: 'flex-end', gap: 6 },
  undo: { fontFamily: F.semi, fontSize: 11.5, color: C.bark },
});
