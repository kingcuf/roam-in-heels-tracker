import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { C, F, G } from '../theme';
import { useStore } from '../store';
import { api } from '../api';
import { useToast } from '../ui';
import { Glass } from '../motion';
import { coverFor } from '../unitCovers';
import { unitNo } from '../propertyPicker';

/* ── The Caretaker Studio ───────────────────────────────────────────────────
   The daily clean, for the person who does it.

   This screen is written for someone who may not read English comfortably and
   is standing in a flat holding a phone in one hand. Everything follows from
   that:

     • One thing per screen. Pick a unit, then work down one list. There is no
       menu, no tab bar inside the studio, nothing to navigate back out of.
     • The picture is the label. Units are chosen by their photo, steps are
       answered with a photo, and a step that is done shows the photo you took
       rather than the word "done".
     • Colour and count carry the state, words only repeat it. Green is
       finished, amber is running low, red is missing, and "9 / 13" says how
       far along you are without a sentence.
     • Tap targets are large and never nested — no row where one half of it
       does one thing and the other half does another.
     • Nothing is ever lost by tapping twice. Opening a unit finds today's
       round or starts one; it never makes a second.

   The two caretaking roles have no other studio, so for them this is the whole
   app: signing in lands here (see the single-studio effect in store.tsx). */

type Area = { key: string; label: string; room: string; hint: string; required: boolean };
type Item = { key: string; label: string; sort: number };
type Photo = { id: number; area: string; attachmentId: number; uploadedAt: string; uploadedBy: string };
type Flag = 'low' | 'out';

type Setup = {
  properties: { name: string; location: string; status: string }[];
  areas: (Area & { property: string; stage: string; sort: number })[];
  items: (Item & { property: string })[];
  canUpload: boolean;
};

const STAGE = 'daily';

export default function CaretakerScreen() {
  const s = useStore();
  const toast = useToast();

  const [setup, setSetup] = useState<Setup | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [prop, setProp] = useState('');
  const [roundId, setRoundId] = useState(0);
  const [areas, setAreas] = useState<Area[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [status, setStatus] = useState('open');
  const [flags, setFlags] = useState<Record<string, Flag>>({});
  const [stockAt, setStockAt] = useState('');
  const [opening, setOpening] = useState('');
  const [shooting, setShooting] = useState('');
  const [saving, setSaving] = useState(false);

  /* Today's state per flat, for the badge on each photo. Worth a second
     call: a caretaker who has already done 3028 this morning should be able
     to see that from the grid rather than by opening it. If the call fails
     the badges simply do not appear — picking a flat still works. */
  const [today, setToday] = useState<Record<string, string>>({});

  /* ── loading ── */
  useEffect(() => {
    let live = true;
    api.inspectionSetup(s.pin)
      .then((r) => { if (live) setSetup(r as any); })
      .catch((e: any) => { if (live) setLoadErr(e?.message || 'Could not load'); });
    return () => { live = false; };
  }, [s.pin]);

  /* Re-read whenever the caretaker comes back to the grid, so a flat they
     have just finished is marked done without a reload. */
  useEffect(() => {
    if (prop) return;
    let live = true;
    api.cleaningToday(s.pin)
      .then((r: any) => {
        if (!live || !r?.ok) return;
        setToday(Object.fromEntries((r.units || []).map((u: any) => [u.property, u.status])));
      })
      .catch(() => {});
    return () => { live = false; };
  }, [s.pin, prop]);

  const loadRound = useCallback(async (id: number) => {
    const r = await api.inspection(s.pin, id);
    setRoundId(id);
    setAreas(r.areas || []);
    setPhotos(r.photos || []);
    setStatus(r.round?.status || 'open');
    const f: Record<string, Flag> = {};
    for (const x of r.stock || []) f[x.key] = x.state;
    setFlags(f);
    setStockAt(r.stockCheckedAt || '');
  }, [s.pin]);

  async function openUnit(name: string) {
    if (opening) return;
    setOpening(name);
    try {
      const r = await api.openInspection(s.pin, { property: name, stage: STAGE });
      await loadRound(r.id);
      setProp(name);
    } catch (e: any) {
      toast(e?.message || 'Could not open today’s round', false);
    } finally { setOpening(''); }
  }

  function leaveUnit() {
    setProp(''); setRoundId(0); setAreas([]); setPhotos([]);
    setFlags({}); setStockAt(''); setStatus('open');
  }

  /* ── the photos ── */
  const shotFor = (key: string) => photos.find((p) => p.area === key);

  async function shoot(area: Area, fromCamera: boolean) {
    if (shooting) return;
    try {
      const perm = fromCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) { toast('Allow the camera to take photos', false); return; }
      const r = fromCamera
        ? await ImagePicker.launchCameraAsync({ quality: 0.7 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
      if (r.canceled || !r.assets?.length) return;
      const a = r.assets[0];
      setShooting(area.key);
      await api.uploadInspectionPhoto(s.pin, roundId, area.key, {
        uri: a.uri, name: a.fileName || 'photo.jpg', mimeType: a.mimeType || 'image/jpeg',
      });
      await loadRound(roundId);
    } catch (e: any) {
      toast(e?.message || 'Photo did not go up — try again', false);
    } finally { setShooting(''); }
  }

  async function removeShot(p: Photo) {
    if (shooting) return;
    setShooting(p.area);
    try {
      await api.deleteInspectionPhoto(s.pin, p.id);
      await loadRound(roundId);
    } catch (e: any) {
      toast(e?.message || 'Could not remove', false);
    } finally { setShooting(''); }
  }

  /* ── the inventory ── */
  const items = (setup?.items || [])
    .filter((i) => !i.property || i.property === prop)
    .sort((a, b) => a.sort - b.sort);
  const short = Object.keys(flags).length;

  function setFlag(key: string, v: Flag) {
    setFlags((f) => {
      const n = { ...f };
      if (n[key] === v) delete n[key]; else n[key] = v;
      return n;
    });
    setStockAt('');          // the answer changed; it is unsaved again
  }

  async function saveStock() {
    if (saving) return;
    setSaving(true);
    try {
      const r = await api.saveInspectionStock(s.pin, roundId,
        Object.entries(flags).map(([key, state]) => ({ key, state })));
      setStockAt(r.checkedAt);
      toast(short ? `Saved — ${short} to restock` : 'Saved — everything is there', true);
    } catch (e: any) {
      toast(e?.message || 'Could not save', false);
    } finally { setSaving(false); }
  }

  /* ── handing in ── */
  const need = areas.filter((a) => a.required);
  const done = need.filter((a) => shotFor(a.key)).length;
  const ready = done === need.length && need.length > 0 && !!stockAt;

  async function handIn() {
    if (saving) return;
    setSaving(true);
    try {
      await api.submitInspection(s.pin, roundId);
      setStatus('submitted');
      toast('Work done — thank you', true);
    } catch (e: any) {
      toast(e?.message || 'Could not send', false);
    } finally { setSaving(false); }
  }

  /* ── screens ── */
  if (loadErr) return <Center><Text style={st.err}>{loadErr}</Text></Center>;
  if (!setup) return <Center><ActivityIndicator color={C.bark} size="large" /></Center>;

  if (!prop) {
    return (
      <ScrollView contentContainerStyle={st.page} keyboardShouldPersistTaps="handled">
        <Text style={st.h1}>Which flat?</Text>
        <Text style={st.lede}>Tap the one you are cleaning now.</Text>
        {setup.properties.length === 0 ? (
          <Glass radius={24} padding={20}>
            <Text style={st.empty}>No flats have been given to you yet. Ask your manager.</Text>
          </Glass>
        ) : (
          <View style={st.units}>
            {setup.properties.map((p) => (
              <UnitCard
                key={p.name} name={p.name} where={p.location || ''}
                state={today[p.name]} busy={opening === p.name}
                onPress={() => openUnit(p.name)}
              />
            ))}
          </View>
        )}
        {/* The two caretaking roles never reach Operations → Team, where
            everyone else signs out. This is their only door. */}
        <View style={st.foot}>
          <Text style={st.footT}>{s.me?.username || 'Signed in'}</Text>
          <Pressable onPress={() => s.logout()} style={({ pressed }: any) => [st.out, pressed && st.pressed]}>
            <Text style={st.outT}>Sign out</Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  const sent = status === 'submitted' || status === 'approved';

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={st.page} keyboardShouldPersistTaps="handled">
      {/* Which flat, how far along, and the way back. It scrolls with the
          round rather than sitting over it: on a phone the round is already
          three screens tall, and a bar pinned to the top of a screen that is
          nothing but photographs costs a step you could have been looking at. */}
      <View style={st.bar}>
        <Pressable onPress={leaveUnit} style={st.back} hitSlop={10} accessibilityLabel="Choose another flat">
          <Text style={st.backT}>‹</Text>
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={st.barUnit} numberOfLines={1}>{unitNo(prop) || prop}</Text>
          <Text style={st.barSub} numberOfLines={1}>{todayLabel()}</Text>
        </View>
        <View style={st.count}>
          <Text style={st.countN}>{done}<Text style={st.countOf}> / {need.length}</Text></Text>
        </View>
      </View>
      <View style={st.track}>
        <View style={[st.fill, { width: `${need.length ? (done / need.length) * 100 : 0}%` }]} />
      </View>

        {sent ? (
          <View style={st.sent}>
            <Text style={st.sentTick}>✓</Text>
            <Text style={st.sentT}>Work done</Text>
            <Text style={st.sentS}>Your photos have gone to the office.</Text>
          </View>
        ) : null}

        <Text style={st.h2}>Photos</Text>
        {areas.map((a, i) => (
          <StepCard
            key={a.key} n={i + 1} area={a} photo={shotFor(a.key)} pin={s.pin}
            busy={shooting === a.key} locked={sent}
            onShoot={() => shoot(a, true)}
            onPick={() => shoot(a, false)}
            onRemove={(p) => removeShot(p)}
          />
        ))}

        <Text style={st.h2}>What is missing?</Text>
        <Glass radius={24} padding={0} style={{ marginBottom: 12 }}>
          <View style={st.stock}>
            {items.map((it) => (
              <ItemRow
                key={it.key} label={it.label} flag={flags[it.key]} locked={sent}
                onLow={() => setFlag(it.key, 'low')}
                onOut={() => setFlag(it.key, 'out')}
              />
            ))}
          </View>
        </Glass>

        {!sent ? (
          <Pressable
            onPress={saveStock} disabled={saving}
            style={({ pressed }: any) => [st.big, short ? st.bigAmber : st.bigGreen, pressed && st.pressed]}
          >
            <Text style={st.bigT}>
              {short ? `Save — ${short} to restock` : '✓  Everything is there'}
            </Text>
          </Pressable>
        ) : null}
        {stockAt ? <Text style={st.saved}>Saved ✓</Text> : <Text style={st.todo}>Answer this before you send.</Text>}

        {!sent ? (
          <Pressable
            onPress={handIn} disabled={!ready || saving}
            style={({ pressed }: any) => [st.big, st.bigSend, !ready && st.bigOff, pressed && ready && st.pressed]}
          >
            <Text style={[st.bigT, !ready && st.bigTOff]}>
              {saving ? 'Sending…' : '✓  Work done'}
            </Text>
          </Pressable>
        ) : null}
        {!sent && !ready ? (
          <Text style={st.todo}>
            {done < need.length
              ? `${need.length - done} photo${need.length - done === 1 ? '' : 's'} still to take.`
              : 'Answer the missing-items list first.'}
          </Text>
        ) : null}
      </ScrollView>
    </View>
  );
}

/* ── one flat ──────────────────────────────────────────────────────────────
   Photo first and the number huge on top of it: the flats are told apart by
   sight long before the address is read. */
/* The flat's own day, for the badge on its photo. */
const UNIT_STATE: Record<string, { t: string; dot: string }> = {
  none: { t: 'To clean', dot: C.muted },
  open: { t: 'Started', dot: C.amber },
  submitted: { t: 'Done today', dot: C.green },
  approved: { t: 'Done today', dot: C.green },
  rework: { t: 'Do again', dot: C.red },
};

function UnitCard({ name, where, state, busy, onPress }: {
  name: string; where: string; state?: string; busy: boolean; onPress: () => void;
}) {
  /* coverFor is keyed by the unit number, not the property name: '3028',
     never 'Spira 3028'. */
  const no = unitNo(name);
  const cover = coverFor(no);
  const tag = state ? UNIT_STATE[state] : null;
  return (
    <Pressable
      onPress={onPress} disabled={busy}
      style={({ pressed }: any) => [st.unit, pressed && st.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`Clean unit ${no || name}${tag ? '. ' + tag.t : ''}`}
    >
      {/* The photograph is left alone. It used to carry the number burnt into
          a dark gradient across its bottom third, which meant every flat was
          half in shadow to make one word legible. The number reads better
          under the picture than over it, and the room reads better clean. */}
      <View style={st.unitShot}>
        {cover ? <Image source={cover} style={st.unitImg} resizeMode="cover" /> : <View style={[st.unitImg, st.unitBlank]} />}
        {tag ? (
          <View style={st.unitTag}>
            <View style={[st.unitDot, { backgroundColor: tag.dot }]} />
            <Text style={st.unitTagT}>{tag.t}</Text>
          </View>
        ) : null}
        {busy ? (
          <View style={st.unitBusy}><ActivityIndicator color="#fff" size="large" /></View>
        ) : null}
      </View>
      <Text style={st.unitNo} numberOfLines={1}>{no || name}</Text>
      {where ? <Text style={st.unitWhere} numberOfLines={1}>{where}</Text> : null}
    </Pressable>
  );
}

/* ── one photo step ────────────────────────────────────────────────────────
   Two states and no third. Not done: a camera the width of the card, which is
   the only thing to tap. Done: the photo you took, big enough to check at a
   glance, with one small way to redo it. */
function StepCard({ n, area, photo, pin, busy, locked, onShoot, onPick, onRemove }: {
  n: number; area: Area; photo?: Photo; pin: string; busy: boolean; locked: boolean;
  onShoot: () => void; onPick: () => void; onRemove: (p: Photo) => void;
}) {
  return (
    <Glass radius={24} padding={0} style={{ marginBottom: 12 }}>
      <View style={st.step}>
        <View style={st.stepHead}>
          <View style={[st.num, photo && st.numOn]}>
            <Text style={[st.numT, photo && st.numTOn]}>{photo ? '✓' : n}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={st.stepT}>{area.label}</Text>
            {area.hint ? <Text style={st.stepH}>{area.hint}</Text> : null}
          </View>
          {!area.required ? <View style={st.opt}><Text style={st.optT}>Only if there is one</Text></View> : null}
        </View>

        {busy ? (
          <View style={st.shotBusy}><ActivityIndicator color={C.bark} /><Text style={st.shotBusyT}>Sending the photo…</Text></View>
        ) : photo ? (
          <View>
            <Image
              source={{ uri: api.attachmentUrl(pin, photo.attachmentId) }}
              style={st.shot} resizeMode="cover"
            />
            {!locked ? (
              <View style={st.redo}>
                <Pressable onPress={onShoot} style={({ pressed }: any) => [st.redoBtn, pressed && st.pressed]}>
                  <Text style={st.redoT}>Take again</Text>
                </Pressable>
                <Pressable onPress={() => onRemove(photo)} style={({ pressed }: any) => [st.redoBtn, pressed && st.pressed]}>
                  <Text style={[st.redoT, { color: C.red }]}>Delete</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        ) : locked ? (
          <Text style={st.skipped}>No photo</Text>
        ) : (
          <View>
            <Pressable onPress={onShoot} style={({ pressed }: any) => [st.cam, pressed && st.pressed]}>
              <Text style={st.camIcon}>📷</Text>
              <Text style={st.camT}>Take photo</Text>
            </Pressable>
            {Platform.OS !== 'web' ? (
              <Pressable onPress={onPick} style={({ pressed }: any) => [st.fromGallery, pressed && st.pressed]}>
                <Text style={st.fromGalleryT}>Choose from gallery</Text>
              </Pressable>
            ) : null}
          </View>
        )}
      </View>
    </Glass>
  );
}

/* ── one inventory item ────────────────────────────────────────────────────
   Nothing to tap means it is fine, which is nearly always true and so costs
   nothing. The two buttons are the exceptions, and each is its own target —
   the row itself is never tappable, so a thumb landing on the label cannot
   change an answer by accident. */
function ItemRow({ label, flag, locked, onLow, onOut }: {
  label: string; flag?: Flag; locked: boolean; onLow: () => void; onOut: () => void;
}) {
  return (
    <View style={[st.row, flag === 'low' && st.rowLow, flag === 'out' && st.rowOut]}>
      <Text style={st.rowT} numberOfLines={2}>{label}</Text>
      {locked ? (
        <Text style={st.rowLocked}>{flag === 'low' ? 'Low' : flag === 'out' ? 'Missing' : 'OK'}</Text>
      ) : (
        <View style={st.rowBtns}>
          <Pressable onPress={onLow} style={({ pressed }: any) => [st.tag, flag === 'low' && st.tagLowOn, pressed && st.pressed]}>
            <Text style={[st.tagT, flag === 'low' && st.tagTOn]}>Low</Text>
          </Pressable>
          <Pressable onPress={onOut} style={({ pressed }: any) => [st.tag, flag === 'out' && st.tagOutOn, pressed && st.pressed]}>
            <Text style={[st.tagT, flag === 'out' && st.tagTOn]}>None</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const Center = ({ children }: { children: React.ReactNode }) => (
  <View style={st.center}>{children}</View>
);

const todayLabel = () => {
  const d = new Date(Date.now() + (330 - new Date().getTimezoneOffset()) * 60_000);
  return d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
};

const st = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30 },
  err: { color: C.red, fontFamily: F.semi, fontSize: 15, textAlign: 'center' },
  page: { padding: 14, paddingBottom: 70 },

  h1: { fontSize: 30, color: C.ink, fontFamily: F.xbold, letterSpacing: -0.8 },
  lede: { fontSize: 15.5, color: C.bark, fontFamily: F.med, marginTop: 4, marginBottom: 16 },
  h2: { fontSize: 20, color: C.ink, fontFamily: F.xbold, letterSpacing: -0.4, marginTop: 10, marginBottom: 10 },
  empty: { fontSize: 15, color: C.bark, fontFamily: F.med, lineHeight: 22 },

  /* flats */
  units: { gap: 12 },
  /* The caption belongs to the photo above it, so the air between cards
     has to beat the air between a photo and its own number. */
  unit: { marginBottom: 16 },
  /* 4:3, so the room is shown rather than hinted at. */
  unitShot: { width: '100%', aspectRatio: 4 / 3, borderRadius: 18, overflow: 'hidden', backgroundColor: C.card },
  unitImg: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, width: '100%', height: '100%' },
  unitBlank: { backgroundColor: '#D9CFC2' },
  unitTag: {
    position: 'absolute', left: 12, top: 12, flexDirection: 'row', alignItems: 'center', gap: 7,
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: '#fff',
    shadowColor: '#0A161C', shadowOpacity: 0.14, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2,
  },
  unitDot: { width: 8, height: 8, borderRadius: 4 },
  unitTagT: { fontSize: 13, color: C.ink, fontFamily: F.bold },
  /* The same voice as before, moved below the picture. */
  unitNo: { color: C.ink, fontSize: 30, fontFamily: F.xbold, letterSpacing: -1, marginTop: 11 },
  unitWhere: { fontSize: 14.5, color: C.muted, fontFamily: F.semi, marginTop: 1 },
  unitBusy: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(10,22,28,0.45)' },

  /* the bar */
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 2, paddingBottom: 10 },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  backT: { fontSize: 28, color: C.ink, fontFamily: F.xbold, marginTop: -4 },
  barUnit: { fontSize: 24, color: C.ink, fontFamily: F.xbold, letterSpacing: -0.6 },
  barSub: { fontSize: 12.5, color: C.bark, fontFamily: F.med, marginTop: 1 },
  count: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, backgroundColor: '#fff' },
  countN: { fontSize: 18, color: C.ink, fontFamily: F.xbold },
  countOf: { fontSize: 14, color: C.muted, fontFamily: F.bold },
  track: { height: 7, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.7)', overflow: 'hidden', marginBottom: 6 },
  fill: { height: 7, borderRadius: 999, backgroundColor: C.green },

  /* a step */
  step: { padding: 14 },
  stepHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 12 },
  num: { width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(185,128,54,0.16)', alignItems: 'center', justifyContent: 'center' },
  numOn: { backgroundColor: C.green },
  numT: { fontSize: 17, color: C.bark, fontFamily: F.xbold },
  numTOn: { color: '#fff', fontSize: 20 },
  stepT: { fontSize: 20, color: C.ink, fontFamily: F.xbold, letterSpacing: -0.4 },
  stepH: { fontSize: 14, color: C.bark, fontFamily: F.med, marginTop: 2, lineHeight: 19 },
  opt: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.05)' },
  optT: { fontSize: 10.5, color: C.muted, fontFamily: F.bold },

  cam: {
    height: 92, borderRadius: 18, backgroundColor: C.navy,
    alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 12,
  },
  camIcon: { fontSize: 28 },
  camT: { fontSize: 19, color: '#fff', fontFamily: F.xbold, letterSpacing: -0.3 },
  fromGallery: { marginTop: 8, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  fromGalleryT: { fontSize: 14.5, color: C.bark, fontFamily: F.bold },

  shot: { width: '100%', height: 220, borderRadius: 18, backgroundColor: '#E8E0D6' },
  shotBusy: { height: 92, alignItems: 'center', justifyContent: 'center', gap: 8 },
  shotBusyT: { fontSize: 14, color: C.bark, fontFamily: F.semi },
  redo: { flexDirection: 'row', gap: 8, marginTop: 8 },
  redoBtn: { flex: 1, height: 46, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.045)', alignItems: 'center', justifyContent: 'center' },
  redoT: { fontSize: 14.5, color: C.ink, fontFamily: F.bold },
  skipped: { fontSize: 14, color: C.muted, fontFamily: F.semi },

  /* inventory */
  stock: { paddingVertical: 2 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingHorizontal: 14, paddingVertical: 9, minHeight: 58,
    borderBottomWidth: 1, borderBottomColor: 'rgba(185,128,54,0.10)',
  },
  rowLow: { backgroundColor: 'rgba(224,160,46,0.10)' },
  rowOut: { backgroundColor: 'rgba(190,74,56,0.10)' },
  rowT: { flex: 1, fontSize: 16.5, color: C.ink, fontFamily: F.semi },
  rowLocked: { fontSize: 13.5, color: C.bark, fontFamily: F.bold },
  rowBtns: { flexDirection: 'row', gap: 8 },
  tag: {
    minWidth: 62, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 10, backgroundColor: 'rgba(0,0,0,0.05)',
  },
  tagLowOn: { backgroundColor: C.amber },
  tagOutOn: { backgroundColor: C.red },
  tagT: { fontSize: 14.5, color: C.bark, fontFamily: F.bold },
  tagTOn: { color: '#fff' },

  /* the two big buttons */
  big: { height: 64, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  bigGreen: { backgroundColor: C.green },
  bigAmber: { backgroundColor: C.amber },
  bigSend: { backgroundColor: C.navy, marginTop: 18 },
  bigOff: { backgroundColor: 'rgba(0,0,0,0.08)' },
  bigT: { fontSize: 19, color: '#fff', fontFamily: F.xbold, letterSpacing: -0.3 },
  bigTOff: { color: C.muted },
  pressed: { opacity: 0.82 },
  saved: { fontSize: 14, color: C.green, fontFamily: F.bold, textAlign: 'center', marginTop: 8 },
  todo: { fontSize: 14, color: C.bark, fontFamily: F.semi, textAlign: 'center', marginTop: 8 },

  sent: {
    alignItems: 'center', padding: 22, borderRadius: 24, marginBottom: 16,
    backgroundColor: 'rgba(58,138,94,0.12)',
  },
  sentTick: { fontSize: 44, color: C.green, fontFamily: F.xbold, lineHeight: 50 },
  sentT: { fontSize: 22, color: C.ink, fontFamily: F.xbold, marginTop: 2 },
  sentS: { fontSize: 14.5, color: C.bark, fontFamily: F.med, marginTop: 3 },

  foot: { marginTop: 26, alignItems: 'center', gap: 10 },
  footT: { fontSize: 13.5, color: C.bark, fontFamily: F.semi },
  out: { paddingHorizontal: 22, height: 46, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.05)', alignItems: 'center', justifyContent: 'center' },
  outT: { fontSize: 15, color: C.ink, fontFamily: F.bold },
});
