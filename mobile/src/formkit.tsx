/* Shared layout for the Add-tab forms.

   FormHeader — the title on the left, every action on the right (Log · Clear ·
   Delete · Save), so saving never means scrolling to the bottom.
   FormCard   — one card per group of fields (Booking, Stay dates, Guests …)
   instead of one long container.
   LogCtx     — lets a form open its record log, which now lives behind a
   button rather than under the form. */
import React, { createContext, useContext, useRef, useState } from 'react';
import { LayoutChangeEvent, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { C, F, G } from './theme';
import { Btn, Panel } from './ui';
import { Rise } from './motion';
import { SubmitCtx } from './formctx';
import { Field } from './fields';

export const LogCtx = createContext<{ open: () => void; label: string } | null>(null);

/* True once the form has been scrolled off the top. FormScroll sets it;
   FormHeader uses it to shrink out of the way. The whole point of a sticky
   header is to stay — but a 69px block of title, links and a gold button is
   a sixth of the window on a laptop, held there for the entire form. Once you
   are into the form it collapses to a single line and gives the space back. */
const DeepCtx = createContext(false);

/* The same signal, offered upwards. The Add tab's own segment bar is 64px of
   chrome above every form; once you are reading the form rather than choosing
   which one to fill, it folds away and gives that back. Hysteresis, so a form
   resting near the threshold cannot flicker. */
export const ScrollDeepCtx = createContext<((deep: boolean) => void) | null>(null);
const DEEP_IN = 90, DEEP_OUT = 30;

export { SubmitCtx } from './formctx';

/* ── The scroller every form sits in ──
   Sign-in was the only screen in the app that knew the keyboard existed
   (Login.tsx's KeyboardAvoidingView). On a real iPhone, tapping the guest-name
   field on Add Booking raised the keyboard straight over the field and the form
   did not move — the owner's own screenshots show the focused field off-screen
   entirely with the form scrolled back to the top.

   `automaticallyAdjustKeyboardInsets` is UIScrollView's own behaviour: iOS
   grows the scroller's bottom inset by however much of it the keyboard covers
   and scrolls the first responder into what is left. It is a ScrollView prop in
   RN 0.86 (Libraries/Components/ScrollView/ScrollView.js:190), iOS-only, and
   react-native-web drops it — so the web build QA measures is unchanged. It is
   also the only option that does not fight the existing layout: a
   KeyboardAvoidingView around a tab that stays mounted would resize every
   inactive form too, and drafts surviving tab switches is the reason they stay
   mounted.

   app.json now sets softwareKeyboardLayoutMode "resize" explicitly rather than
   relying on an SDK default staying put — but a native Android pass measured
   that under RN 0.86 / Android 15 edge-to-edge the window is NOT resized even
   so (app frame stays [0,0][1080,2400] with the IME over it), so Android must
   consume the IME insets itself and this prop alone will not fix it. That work
   is NOT done, and it also has to cover the sign-in screen, where the PIN box
   and Unlock both sit under the keypad. Recorded as open, not fixed. */
export const FormScroll = React.forwardRef<React.ComponentRef<typeof ScrollView>, React.ComponentProps<typeof ScrollView> & { onSubmit?: () => void; sticky?: boolean }>(
  function FormScroll({ onSubmit, sticky, children, contentContainerStyle, onScroll, scrollEventThrottle, ...rest }, ref) {
  /* One boolean, flipped once — not a value that re-renders the form on every
     scroll frame. The form's own onScroll (BookingForm tracks the viewport for
     revealCard) still runs. */
  const deepRef = useRef(false);
  const [deep, setDeep] = useState(false);
  const tell = useContext(ScrollDeepCtx);
  return (
    <SubmitCtx.Provider value={onSubmit || null}>
      <DeepCtx.Provider value={deep}>
        <ScrollView
          ref={ref}
          keyboardShouldPersistTaps="handled"
          /* Dragging the form puts the keyboard away: on a phone the keypad
             covers a third of a form you are trying to read. */
          keyboardDismissMode="on-drag"
          stickyHeaderIndices={sticky ? [0] : undefined}
          automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
          contentContainerStyle={[
            { padding: 14, paddingBottom: 60 },
            /* A sticky header cannot sit under a content padding it has to
               cancel: the negative margin that did the cancelling travelled
               with it when it stuck, parking the bar 14px ABOVE the window and
               slicing the top off the Save button. Nothing showed it while the
               studio header stood above; folding that away did. The header
               pads itself instead. */
            sticky ? { paddingTop: 0 } : null,
            contentContainerStyle,
          ]}
          scrollEventThrottle={scrollEventThrottle ?? 32}
          onScroll={(e) => {
            const y = e.nativeEvent.contentOffset.y;
            const d = deepRef.current ? y > DEEP_OUT : y > DEEP_IN;
            if (d !== deepRef.current) { deepRef.current = d; setDeep(d); tell?.(d); }
            onScroll?.(e);
          }}
          {...rest}
        >
          {children}
        </ScrollView>
      </DeepCtx.Provider>
    </SubmitCtx.Provider>
  );
});

/* No delete up here, deliberately. Four buttons on a 390 px line wrapped the
   destructive one onto the row directly above the primary one, so "Request
   delete" sat where the thumb goes for "Submit for approval". Delete is never
   the thing being done in a hurry: it lives at the foot of the form, on its own
   line, below everything else. */
export function FormHeader({ title, sub, onSave, saveTitle, saveDisabled, saveKind, showSave = true, onClear, clearTitle = 'Clear' }: {
  title: string; sub?: string;
  onSave: () => void; saveTitle: string; saveDisabled?: boolean; showSave?: boolean;
  /* Demotes the primary button out of gold. Used when the record already has a
     delete waiting on it: the biggest, most-pressed button on the page would
     otherwise replace that delete with a change. */
  saveKind?: 'primary' | 'ghost';
  onClear: () => void; clearTitle?: string;
}) {
  const log = useContext(LogCtx);
  const deep = useContext(DeepCtx);
  /* On a phone one line holds a title and one button, not a title, two links
     and a button — collapsed, the links step aside and come back the moment
     you scroll to the top, which is where they were always used from. */
  const [w, setW] = useState(0);
  const roomy = w === 0 || w >= 520;
  /* Compact and pinned (FormScroll makes it sticky): the title and Save stay
     in reach however far down the form you are; History and Clear are quiet
     text links, so the one gold button is the only thing competing for a tap.

     Two heights. At the top of the form it is a title with its links beneath.
     Once you scroll in, the same things fold onto one line — the title drops
     to a label, the links sit beside it, Save keeps its place — and roughly a
     third of the pinned block goes back to the form. Nothing is taken away,
     so Save and History are no further than they ever were. */
  const links = (
    <>
      {sub ? <Text style={st.sub} numberOfLines={1}>{sub}</Text> : null}
      {log ? (
        <TouchableOpacity onPress={log.open} hitSlop={8} accessibilityRole="button">
          <Text style={st.link}>☰ History</Text>
        </TouchableOpacity>
      ) : null}
      <TouchableOpacity onPress={onClear} hitSlop={8} accessibilityRole="button">
        <Text style={[st.link, { color: C.bark }]}>{clearTitle}</Text>
      </TouchableOpacity>
    </>
  );
  const save = showSave
    ? <Btn title={saveTitle} kind={saveKind || 'primary'} onPress={onSave} disabled={saveDisabled}
        style={[st.btn, st.save, deep && st.btnTight]} />
    : null;
  if (deep) {
    return (
      <View style={[st.headWrap, st.headWrapTight]} onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}>
        {/* flex:1 + minWidth:0 on the left, so the title gives way before the
            button does. With the title held at its natural width a long one
            ("Edit Booking", "Submit for approval") pushed the gold button off
            the right edge of a 360px phone, where it was simply cut. */}
        <View style={st.head}>
          <View style={st.tightLeft}>
            <Text style={st.h2Tight} numberOfLines={1}>{title}</Text>
            {roomy ? <View style={[st.links, { marginTop: 0, flexShrink: 1 }]}>{links}</View> : null}
          </View>
          {save}
        </View>
      </View>
    );
  }
  return (
    <View style={st.headWrap} onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}>
      <View style={st.head}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={st.h2} numberOfLines={1}>{title}</Text>
          <View style={st.links}>{links}</View>
        </View>
        {save}
      </View>
    </View>
  );
}

/* The same actions again at the end of the form, so a long form can be saved
   from where you finish filling it. No Log button here — that one belongs up top. */
export function FormFooter({ onSave, saveTitle, saveDisabled, saveKind, showSave = true, onClear, clearTitle = 'Clear', onDelete, deleteTitle, deleteDisabled }: {
  title?: string; sub?: string;
  onSave: () => void; saveTitle: string; saveDisabled?: boolean; showSave?: boolean;
  saveKind?: 'primary' | 'ghost';
  onClear: () => void; clearTitle?: string;
  onDelete?: () => void; deleteTitle?: string; deleteDisabled?: boolean;
}) {
  return (
    <>
      <View style={[st.actions, st.foot]}>
        <Btn title={clearTitle} kind="ghost" onPress={onClear} style={st.btn} />
        {showSave ? <Btn title={saveTitle} kind={saveKind || 'primary'} onPress={onSave} disabled={saveDisabled} style={[st.btn, st.save]} /> : null}
      </View>
      {/* Below the rule, left-aligned, opposite corner to the primary button. */}
      {onDelete ? (
        <View style={st.danger}>
          <Btn title={deleteTitle || 'Delete'} kind="danger" onPress={onDelete} disabled={deleteDisabled} style={st.btn} />
        </View>
      ) : null}
    </>
  );
}

/* A card's fields flow two to a line once there is room for two.

   One field per line is right on a phone and wasteful on a laptop: a date
   picker 1,150 px wide tells you nothing a 560 px one does not, and the form
   ran to three screens of scrolling because of it. Each field becomes a cell
   that wants half the line but will not go under 280 px — so a phone stacks
   them exactly as before, and nothing had to be marked up per screen size.

   Only a Field pairs up. Everything else a card holds — a row that is already
   two fields wide, a banner, a button, a block of its own — keeps the whole
   line, so nothing can be halved by accident. A Field whose content needs the
   full width anyway (a unit picker with its photo, a row of six channel chips)
   takes `span`. */
const HALF_TYPES = new Set<any>([Field]);
export function FormCard({ title, note, step, children, i = 0, grid = true }: {
  title: string; note?: string; step?: number; children: React.ReactNode; i?: number;
  /* Off for a card that lays itself out — a list, a table, its own rows. */
  grid?: boolean;
}) {
  const kids = React.Children.toArray(children).filter(Boolean);
  const body = !grid ? children : (
    <View style={st.grid}>
      {kids.map((c, k) => {
        const el: any = c;
        const full = !React.isValidElement(el) || !HALF_TYPES.has(el.type) || (el.props as any)?.span;
        return <View key={el?.key ?? k} style={full ? st.cellFull : st.cell}>{c}</View>;
      })}
    </View>
  );
  return (
    <Rise i={i}>
      <Panel>
        <View style={st.cardHead}>
          {step ? <View style={st.step}><Text style={st.stepTxt}>{step}</Text></View> : null}
          <View style={{ flex: 1 }}>
            <Text style={st.cTitle}>{title}</Text>
            {note ? <Text style={st.cNote}>{note}</Text> : null}
          </View>
        </View>
        {body}
      </Panel>
    </Rise>
  );
}

/* Two fields side by side; stacks on a narrow phone. */
export function Two({ children }: { children: React.ReactNode }) {
  return <View style={st.two}>{children}</View>;
}
export function Col({ children }: { children: React.ReactNode }) {
  return <View style={st.col}>{children}</View>;
}

const st = StyleSheet.create({
  headWrap: {
    marginHorizontal: -14, marginBottom: 10, paddingHorizontal: 14, paddingTop: 14, paddingBottom: 10,
    backgroundColor: '#F8F0E6', zIndex: 10, borderBottomWidth: 1, borderBottomColor: 'rgba(185,128,54,0.10)',
  },
  headWrapTight: { paddingTop: 9, paddingBottom: 9, marginBottom: 8 },
  tightLeft: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 14 },
  h2Tight: { fontSize: 15, color: C.ink, fontFamily: F.xbold, letterSpacing: -0.2, flexShrink: 1 },
  btnTight: { paddingVertical: 7, paddingHorizontal: 18 },
  /* Last resort on a very narrow phone: the label gives way rather than the
     button leaving the screen. */
  save: { paddingHorizontal: 22, maxWidth: '62%' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  h2: { fontSize: 22, color: C.ink, fontFamily: F.xbold, letterSpacing: -0.5 },
  links: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 3, flexWrap: 'wrap' },
  link: { fontFamily: F.bold, fontSize: 12.5, color: C.blue2 },
  sub: { fontFamily: F.med, fontSize: 12, color: C.bark, flexShrink: 1 },
  /* maxWidth clamps this to the line. In the footer `actions` IS the outer
     container, so it inherits the page width and its flexWrap works — the four
     buttons wrap and Submit stays on screen. In the header it is a flex ITEM
     inside `head`, so it was sized to max-content (measured 488 px inside a
     390 px page) and its own flexWrap never had a narrower line to wrap onto;
     the row was simply clipped by an ancestor, which is why it caused no
     page-level overflow and measured clean. */
  actions: {
    flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap',
    justifyContent: 'flex-end', marginLeft: 'auto', maxWidth: '100%',
  },
  /* flexShrink:0 so the row WRAPS instead of squeezing. react-native-web resets
     flex items to min-width:0, so four buttons (☰ Log · Cancel edit · Request
     delete · Submit for approval) on a 390 px phone were compressed past their
     text rather than wrapping, and the primary action showed as "S…" half off
     the right edge. Nothing overflows the page, which is why this measured
     clean — the clipping is inside the row. */
  btn: { paddingVertical: 10, paddingHorizontal: 16, flexShrink: 0 },
  foot: { marginTop: 4, marginBottom: 8 },
  danger: {
    flexDirection: 'row', justifyContent: 'flex-start',
    borderTopWidth: 1, borderTopColor: C.line, paddingTop: 14, marginTop: 10, marginBottom: 8,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  step: {
    width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(233,185,110,0.22)', borderWidth: 1, borderColor: 'rgba(185,128,54,0.3)',
  },
  stepTxt: { fontFamily: F.xbold, fontSize: 12, color: G.gold3 },
  cTitle: { fontFamily: F.xbold, fontSize: 15, color: C.ink, letterSpacing: -0.2 },
  cNote: { fontFamily: F.med, fontSize: 11.5, color: C.muted, marginTop: 2, lineHeight: 16 },
  two: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14 },
  /* flexBasis 48% + a 280 floor: two per line when the card is wide enough for
     two real fields, one per line on a phone, and never three. */
  cell: { flexGrow: 1, flexBasis: '48%', minWidth: 280, maxWidth: '100%' },
  cellFull: { flexBasis: '100%', width: '100%' },
  col: { flexGrow: 1, flexBasis: 240 },
});
