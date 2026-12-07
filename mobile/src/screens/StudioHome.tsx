/* The hub: four tiles, one per studio. This is what the app opens on.

   The tiles are not a menu of labels. Operations and Analytics each carry one
   live line read from data already in memory — what is arriving today, what
   the month's P&L is — so the hub answers "is anything waiting for me?"
   without being entered. Marketing and Content have no data of their own yet
   and say so on the tile rather than showing a zero.

   Nothing is computed here that the Action screen does not already compute
   from the same arrays; these are in-memory reductions over the booking log,
   memoised on it. */
import React, { useMemo } from 'react';
import {
  ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View,
} from 'react-native';
import { C, F, G, inr } from '../theme';
import { Glass } from '../motion';
import { useStore, Studio } from '../store';
import { STUDIOS, STUDIO_ORDER, OPS_TABS, MKT_SECTIONS, CON_SECTIONS } from '../studios';
import { STUDIO_MARKS } from '../icons';
import { computeCheckins, computePayouts, computeTasks } from '../logic';

/* The sections named under each tile. Operations and Analytics list the real
   screens they hold; the two shells list the rooms they will fill. */
function sectionsOf(st: Studio, opsLabels: string[]): string[] {
  if (st === 'ops') return opsLabels;
  if (st === 'analytics') return ['Report', 'Ask AI'];
  if (st === 'marketing') return MKT_SECTIONS.map((x) => x.label);
  return CON_SECTIONS.map((x) => x.label);
}

export default function StudioHome() {
  const s = useStore();
  const { width } = useWindowDimensions();
  /* Two columns from a comfortable phone upwards; one on a narrow phone, so a
     tile never squeezes its live line onto four lines. */
  const cols = width < 380 ? 1 : 2;
  const maxW = 820;
  const gap = 12;
  const pad = 14;
  const inner = Math.min(width, maxW) - pad * 2;
  const tileW = cols === 1 ? inner : (inner - gap) / 2;

  const b = s.logs?.bookings || null;
  const ci = useMemo(() => computeCheckins(b, 'All'), [b]);
  const pay = useMemo(() => computePayouts(b, 'All'), [b]);
  const tasks = useMemo(() => computeTasks(s.logs?.tasks || null), [s.logs]);

  /* Operations: what today asks for. Two short lines rather than one long
     one — a half-width tile truncates anything else, and a count cut off
     mid-word is worse than no count. The doors come first, money second. */
  const ops = (() => {
    if (!s.logs) return { line: 'Loading today…', sub: '' };
    const doors: string[] = [];
    if (ci.today.length) doors.push(ci.today.length + (ci.today.length === 1 ? ' arrival' : ' arrivals'));
    if (ci.checkoutsToday.length) doors.push(ci.checkoutsToday.length + (ci.checkoutsToday.length === 1 ? ' departure' : ' departures'));
    const line = doors.length ? doors.join(' · ') + ' today' : 'No arrivals or departures today';
    const sub = pay.list.length ? inr(pay.total) + ' to collect'
      : tasks.due.length ? tasks.due.length + (tasks.due.length === 1 ? ' to-do due' : ' to-dos due')
        : 'Nothing else waiting';
    return { line, sub };
  })();

  /* Analytics: the current month, exactly as the Report states it. */
  const canMoney = s.can('metric.money');
  const canBk = s.can('metric.bookings');
  const an = (() => {
    const d = s.dash;
    if (!d) return { line: 'Loading the books…', sub: '' };
    const m = d.kpisMonth || null;
    if (!m) return { line: 'Open the report', sub: '' };
    const bk = canBk ? (m.bookings || 0) + (m.bookings === 1 ? ' booking' : ' bookings') + ' this month' : '';
    if (!canMoney) return { line: bk || 'Open the report', sub: '' };
    const net = m.netPnL || 0;
    return {
      line: (d.currentMonth || 'This month') + ' · ' + (net >= 0 ? 'net ' : 'down ') + inr(Math.abs(net)),
      sub: bk,
    };
  })();

  /* Operations carries the one badge the app has: requests waiting on me, plus
     my own that were sent back. Same sum the Team tab's badge shows. */
  const opsBadge =
    (s.tickets?.review || []).filter((x) => x.status === 'pending').length +
    (s.tickets?.mine || []).filter((x) => x.status === 'open').length;

  const opsLabels = OPS_TABS.filter((t) => s.tabs.includes(t.key)).map((t) => t.label);
  const say: Record<Studio, { line: string; sub: string }> = {
    ops,
    analytics: an,
    marketing: { line: 'Nothing wired up yet', sub: MKT_SECTIONS.length + ' sections planned' },
    content: { line: 'Nothing wired up yet', sub: CON_SECTIONS.length + ' sections planned' },
  };

  return (
    <ScrollView
      contentContainerStyle={[st.page, { paddingHorizontal: pad }]}
      showsVerticalScrollIndicator={false}
    >
      <View style={{ width: inner, alignSelf: 'center' }}>
        <Text style={st.kicker}>Studios</Text>
        <Text style={st.lede}>
          Four rooms, one business. Pick the one you came for.
        </Text>

        <View style={[st.grid, { gap }]}>
          {STUDIO_ORDER.filter((k) => s.studios.includes(k)).map((k) => (
            <Tile
              key={k}
              studio={k}
              w={tileW}
              line={say[k].line}
              sub={say[k].sub}
              sections={sectionsOf(k, opsLabels)}
              badge={k === 'ops' ? opsBadge : 0}
              onPress={() => s.openStudio(k)}
            />
          ))}
        </View>

        <Text style={st.foot}>
          Signed in as {s.me?.username || 'owner'}
          {s.me?.role ? ' · ' + s.me.role : ''}
          {'\n'}Sign out lives in Operations → Team → Account.
        </Text>
      </View>
    </ScrollView>
  );
}

function Tile({ studio, w, line, sub, sections, badge, onPress }: {
  studio: Studio; w: number; line: string; sub: string; sections: string[]; badge: number; onPress: () => void;
}) {
  const meta = STUDIOS[studio];
  const Mark = STUDIO_MARKS[studio];
  const shell = meta.shell;
  return (
    /* alignSelf stretch + flex on the card: the two tiles on a row end level
       however long their blurbs run. Without it a four-chip tile stands a
       head taller than a two-chip one and the grid reads as broken. */
    <TouchableOpacity style={{ width: w, alignSelf: 'stretch' }} activeOpacity={0.85} onPress={onPress} accessibilityRole="button" accessibilityLabel={meta.name}>
      <Glass radius={24} strong style={{ flex: 1 }}>
        <View style={st.tile}>
          <View style={st.tileTop}>
            <View style={[st.mark, shell && st.markSoft]}>
              <Mark size={28} color={shell ? C.bark : C.navy} accent={shell ? C.muted : G.gold2} />
            </View>
            {badge > 0 ? (
              <View style={st.badge}><Text style={st.badgeTxt}>{badge > 9 ? '9+' : badge}</Text></View>
            ) : shell ? (
              <View style={st.soonPill}><Text style={st.soonTxt}>Soon</Text></View>
            ) : null}
          </View>

          <Text style={st.name}>{meta.name}</Text>
          <Text style={st.blurb} numberOfLines={3}>{meta.blurb}</Text>

          <View style={st.lineRow}>
            <View style={[st.dot, shell && { backgroundColor: C.muted }]} />
            <View style={{ flex: 1 }}>
              <Text style={[st.line, shell && st.lineSoft]} numberOfLines={2}>{line}</Text>
              {sub ? <Text style={st.sub} numberOfLines={1}>{sub}</Text> : null}
            </View>
          </View>

          {/* The chips sit on the floor of the tile so every row ends level. */}
          <View style={{ flex: 1 }} />
          <View style={st.chips}>
            {sections.map((x) => (
              <View key={x} style={[st.chip, shell && st.chipSoft]}>
                <Text style={[st.chipTxt, shell && st.chipTxtSoft]}>{x}</Text>
              </View>
            ))}
          </View>
        </View>
      </Glass>
    </TouchableOpacity>
  );
}

const st = StyleSheet.create({
  page: { paddingTop: 6, paddingBottom: 40 },
  kicker: {
    fontFamily: F.xbold, fontSize: 11.5, letterSpacing: 1.4, textTransform: 'uppercase',
    color: C.bark, marginTop: 6,
  },
  lede: { fontFamily: F.med, fontSize: 13.5, color: C.bark, lineHeight: 20, marginTop: 4, marginBottom: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  tile: { padding: 16, minHeight: 196, flex: 1 },
  tileTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 12 },
  mark: {
    width: 48, height: 48, borderRadius: 16, backgroundColor: C.amberbg,
    alignItems: 'center', justifyContent: 'center',
  },
  markSoft: { backgroundColor: C.bone },
  name: { fontFamily: F.xbold, fontSize: 16.5, color: C.ink, letterSpacing: -0.4 },
  blurb: { fontFamily: F.med, fontSize: 12.5, color: C.bark, lineHeight: 18.5, marginTop: 4 },
  lineRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 7, marginTop: 11 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.green, marginTop: 5 },
  line: { fontFamily: F.bold, fontSize: 12.5, color: C.ink, lineHeight: 18 },
  sub: { fontFamily: F.med, fontSize: 11.5, color: C.muted, marginTop: 2 },
  lineSoft: { fontFamily: F.semi, color: C.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 12 },
  chip: {
    paddingVertical: 4, paddingHorizontal: 9, borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.75)', borderWidth: 1, borderColor: G.glassLine,
  },
  chipSoft: { borderColor: C.line, backgroundColor: 'rgba(255,255,255,0.5)' },
  chipTxt: { fontFamily: F.semi, fontSize: 10.5, color: C.bark },
  chipTxtSoft: { color: C.muted },
  soonPill: {
    paddingVertical: 3, paddingHorizontal: 9, borderRadius: 999,
    backgroundColor: C.bone, borderWidth: 1, borderColor: C.line,
  },
  soonTxt: { fontFamily: F.bold, fontSize: 10, letterSpacing: 0.6, textTransform: 'uppercase', color: C.muted },
  badge: {
    minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: C.red,
    alignItems: 'center', justifyContent: 'center',
  },
  badgeTxt: { color: '#fff', fontSize: 11, fontFamily: F.bold },
  foot: { fontFamily: F.med, fontSize: 11.5, color: C.muted, textAlign: 'center', marginTop: 18, lineHeight: 17 },
});
