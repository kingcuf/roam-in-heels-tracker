/* Marketing and Content: the two studios with nothing behind them yet.

   One container, driven by the section tables in src/studios.ts. A shell
   section is deliberately honest — it states what it is for and what it will
   hold, and it never shows a figure, a chart or an empty list that could be
   mistaken for real data. Where the work already exists somewhere in the app
   (the enquiry queue, the unit albums, the message library) the section opens
   that screen rather than imitating it, so the structure is useful on the day
   it ships.

   To fill a section, replace the <Shell> pane for its key with the real one
   and drop `plan` from its table entry. Nothing else in the app changes. */
import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { C, F, G } from '../theme';
import { Glass } from '../motion';
import { useStore } from '../store';
import { ShellSection } from '../studios';

export default function ShellStudio<K extends string>({ sections, active }: {
  sections: ShellSection<K>[]; active: K;
}) {
  const cur = sections.find((x) => x.key === active) || sections[0];
  return (
    <ScrollView contentContainerStyle={st.page} showsVerticalScrollIndicator={false}>
      <Shell key={cur.key} sec={cur} />
    </ScrollView>
  );
}

function Shell<K extends string>({ sec }: { sec: ShellSection<K> }) {
  const s = useStore();
  const open = () => {
    if (!sec.opens) return;
    if (sec.opens.to === 'photos') { s.openGallery(''); return; }
    if (sec.opens.to === 'enquiries') { s.openActionPage('enq'); return; }
    /* The message library is one of the Add tab's segments, and Admin-only —
       setTab carries the user into Operations with it. */
    s.setAddSeg('msg'); s.setTab('add');
  };
  const canOpen = !sec.opens || sec.opens.to !== 'messages' || s.addSegs.includes('msg');

  return (
    <View style={{ gap: 12 }}>
      <Glass radius={22} strong>
        <View style={st.card}>
          <Text style={st.h}>{sec.title}</Text>
          <Text style={st.lead}>{sec.lead}</Text>
        </View>
      </Glass>

      {sec.opens && canOpen ? (
        <Glass radius={22} strong>
          <View style={st.card}>
            <Text style={st.tag}>Already built</Text>
            <Text style={st.note}>{sec.opens.note}</Text>
            <TouchableOpacity style={st.btn} activeOpacity={0.8} onPress={open}>
              <Text style={st.btnTxt}>{sec.opens.label}</Text>
              <Text style={st.btnChev}>›</Text>
            </TouchableOpacity>
          </View>
        </Glass>
      ) : null}

      <Glass radius={22} strong>
        <View style={st.card}>
          <Text style={st.tag}>Planned for this room</Text>
          {sec.plan.map((x) => (
            <View key={x} style={st.row}>
              <View style={st.bullet} />
              <Text style={st.rowTxt}>{x}</Text>
            </View>
          ))}
          <Text style={st.caveat}>
            None of this is wired up yet. Nothing on this screen is read from
            your data, so nothing here can be acted on — it is the shape of the
            room, agreed before it is furnished.
          </Text>
        </View>
      </Glass>
    </View>
  );
}

const st = StyleSheet.create({
  page: { padding: 14, paddingBottom: 130, gap: 12 },
  card: { padding: 16 },
  h: { fontFamily: F.xbold, fontSize: 21, color: C.ink, letterSpacing: -0.5 },
  lead: { fontFamily: F.med, fontSize: 13.5, color: C.bark, lineHeight: 20.5, marginTop: 6 },
  tag: {
    fontFamily: F.xbold, fontSize: 10.5, letterSpacing: 1.2, textTransform: 'uppercase',
    color: C.muted, marginBottom: 10,
  },
  note: { fontFamily: F.med, fontSize: 13, color: C.bark, lineHeight: 19.5, marginBottom: 12 },
  btn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: C.navy, borderRadius: 14, paddingVertical: 13, paddingHorizontal: 15,
  },
  btnTxt: { fontFamily: F.bold, fontSize: 14, color: '#fff' },
  btnChev: { fontFamily: F.bold, fontSize: 19, color: G.gold1 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 6 },
  bullet: { width: 6, height: 6, borderRadius: 3, backgroundColor: G.gold2, marginTop: 7 },
  rowTxt: { flex: 1, fontFamily: F.med, fontSize: 13, color: C.ink, lineHeight: 19.5 },
  caveat: {
    fontFamily: F.med, fontSize: 11.5, color: C.muted, lineHeight: 17.5, marginTop: 12,
    paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line,
  },
});
