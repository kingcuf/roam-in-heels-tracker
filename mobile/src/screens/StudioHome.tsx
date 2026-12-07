/* The hub: four tiles, one per studio. This is what the app opens on.

   The tile is a door, not a summary: a mark and a name, nothing else. The
   numbers that used to sit here — today's arrivals, the month's net — live
   one tap in, on the screens that own them, and were saying the same thing
   twice. What stays on a tile is what a door needs: which room it is, and
   whether anything in there is waiting (the request badge) or not built
   yet (the Soon pill). */
import React from 'react';
import {
  ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View,
} from 'react-native';
import { C, F, G } from '../theme';
import { Glass } from '../motion';
import { useStore, Studio } from '../store';
import { STUDIOS, STUDIO_ORDER } from '../studios';
import { STUDIO_MARKS } from '../icons';

export default function StudioHome() {
  const s = useStore();
  const { width } = useWindowDimensions();
  /* Two columns everywhere. The tiles carry one short name each now, so even
     a 320pt phone has room for a pair without squeezing a word in half. */
  const cols = 2;
  const maxW = 820;
  const gap = 12;
  const pad = 14;
  const inner = Math.min(width, maxW) - pad * 2;
  const tileW = (inner - gap * (cols - 1)) / cols;

  /* Operations carries the one badge the app has: requests waiting on me, plus
     my own that were sent back. Same sum the Team tab's badge shows. */
  const opsBadge =
    (s.tickets?.review || []).filter((x) => x.status === 'pending').length +
    (s.tickets?.mine || []).filter((x) => x.status === 'open').length;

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

function Tile({ studio, w, badge, onPress }: {
  studio: Studio; w: number; badge: number; onPress: () => void;
}) {
  const meta = STUDIOS[studio];
  const Mark = STUDIO_MARKS[studio];
  const shell = meta.shell;
  return (
    /* alignSelf stretch + flex on the card: the two tiles on a row end level
       even when one name wraps to two lines and the other does not. */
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

          {/* The name sits on the floor of the tile, so a one-line name and a
              two-line one still line up across a row. */}
          <View style={{ flex: 1 }} />
          <Text style={st.name} numberOfLines={2}>{meta.name}</Text>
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
  tile: { padding: 16, minHeight: 132, flex: 1 },
  tileTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  mark: {
    width: 48, height: 48, borderRadius: 16, backgroundColor: C.amberbg,
    alignItems: 'center', justifyContent: 'center',
  },
  markSoft: { backgroundColor: C.bone },
  name: { fontFamily: F.xbold, fontSize: 16.5, color: C.ink, letterSpacing: -0.4, marginTop: 14, lineHeight: 21 },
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
