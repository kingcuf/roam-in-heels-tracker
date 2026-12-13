import React from 'react';
import {
  ActivityIndicator, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  useFonts, Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold,
  Manrope_700Bold, Manrope_800ExtraBold,
} from '@expo-google-fonts/manrope';
import { C, F, G } from './src/theme';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { Backdrop, Glass, TabStage } from './src/motion';
import { ToastProvider, ConfirmHost, Loader, Segmented, Sheet, Btn } from './src/ui';
import { ScrollDeepCtx } from './src/formkit';
import { StoreProvider, useStore, Tab, AddSeg, AnaSeg, ConSeg, MktSeg } from './src/store';
import { TAB_ICONS } from './src/icons';
import { ANA_TABS, CON_SECTIONS, MKT_SECTIONS, MKT_TABS, OPS_TABS, STUDIOS } from './src/studios';
import StudioHome from './src/screens/StudioHome';
import CaretakerScreen from './src/screens/CaretakerScreen';
import ShellStudio from './src/screens/ShellStudio';
import CampaignStudio from './src/screens/CampaignStudio';
import { AIAnalyst } from './src/AIAnalyst';
import Login from './src/screens/Login';
import ActionScreen from './src/screens/ActionScreen';
import CalendarScreen from './src/screens/CalendarScreen';
import Dashboard from './src/screens/Dashboard';
import BookingForm from './src/screens/BookingForm';
import ExpenseForm from './src/screens/ExpenseForm';
import SavingForm from './src/screens/SavingForm';
import PropertyForm from './src/screens/PropertyForm';
import LogsScreen from './src/screens/LogsScreen';
import LedgerScreen from './src/screens/LedgerScreen';
import Properties from './src/screens/Properties';
import Inventory from './src/screens/Inventory';
import IdSheet from './src/screens/IdSheet';
import BookingPage from './src/screens/BookingPage';
import MessageLibrary from './src/screens/MessageLibrary';
import UnitGallery from './src/screens/UnitGallery';
import Hosts from './src/screens/Hosts';
import { hostTotals } from './src/logic';
import { inr } from './src/theme';
import TeamScreen from './src/screens/TeamScreen';
import IntroFilm from './src/intro/IntroFilm';
import { markIntroPlayed, shouldPlayIntro } from './src/intro/policy';
import { introStarted } from './src/intro/cue';
import { LogCtx } from './src/formkit';
import { api } from './src/api';
import { Platform } from 'react-native';

/* Phones: stop the browser zooming in whenever a text box is tapped (iOS
   Safari zooms on any input under 16px, and the page then stays zoomed).
   The viewport is pinned to device width at scale 1, text boxes are 16px on
   the web, and double-tap zoom is off. Runs once, before the first render. */
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  let vp = document.querySelector('meta[name="viewport"]');
  if (!vp) { vp = document.createElement('meta'); vp.setAttribute('name', 'viewport'); document.head.appendChild(vp); }
  vp.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover, interactive-widget=resizes-visual');
  const css = document.createElement('style');
  css.textContent = `html, body { touch-action: manipulation; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; overscroll-behavior: none; }
input, textarea, select { font-size: 16px !important; }
input[type=date]::-webkit-date-and-time-value { text-align: left; margin: 0; }
input[type=date]::-webkit-calendar-picker-indicator { opacity: 0.55; }
input[type=date], input[type=time], input[type=date]::-webkit-datetime-edit, input[type=time]::-webkit-datetime-edit { font-family: Manrope_500Medium, system-ui, sans-serif !important; }`;
  document.head.appendChild(css);
}

/* The tabs no longer sit in one flat bar. Each studio owns its own, and the
   tables live in src/studios.ts — Operations keeps the four it always had,
   Analytics is a single screen, and the two shells name their sections.
   Which of a studio's tabs render still depends on the role's rights
   (store.tabs); which studios appear is store.studios. */

/* Add = Booking | Expense | Saving | Property | Inventory.
   Each segment pairs its form with that record's log directly beneath, which is
   what removed the separate Logs and Inventory tabs. All segments stay mounted
   so switching never loses a typed draft. */
const ADD_SEGMENTS: { key: AddSeg; label: string }[] = [
  { key: 'book', label: 'Booking' },
  { key: 'exp', label: 'Expense' },
  { key: 'sav', label: 'Saving' },
  { key: 'prop', label: 'Property' },
  { key: 'inv', label: 'Inventory' },
  { key: 'msg', label: 'Messages' },
  { key: 'host', label: 'Hosts' },
];

/* One Add segment: the form, with its record log a tap away behind the
   header's Log button (it used to hang under the form and pushed Save out of
   reach). Opening a record for editing from the log returns to the form. */
function FormPane({ form, log, label, editing }: {
  form: React.ReactNode; log: React.ReactNode; label: string; editing: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => { if (editing) setOpen(false); }, [editing]);
  return (
    <LogCtx.Provider value={{ open: () => setOpen(true), label: 'Log' }}>
      <View style={[{ flex: 1 }, open && st.hidden]}>{form}</View>
      {open ? (
        <View style={{ flex: 1 }}>
          <View style={st.logBar}>
            <TouchableOpacity onPress={() => setOpen(false)} style={st.logBack} activeOpacity={0.7}>
              <Text style={st.logBackTxt}>‹  Back to form</Text>
            </TouchableOpacity>
            <Text style={st.logLabel}>{label} log</Text>
          </View>
          <View style={{ flex: 1 }}>{log}</View>
        </View>
      ) : null}
    </LogCtx.Provider>
  );
}

/* Setup = the catalog behind the daily forms: units, stock, message library.
   Each opens from a hub card and returns to it, so the top bar carries only
   the three things recorded every day. */
const SETUP: { key: AddSeg; label: string; icon: string; desc: string }[] = [
  { key: 'prop', label: 'Properties', icon: '⌂', desc: 'Units, rent, guest info for messages' },
  { key: 'inv', label: 'Inventory', icon: '▤', desc: 'Linen, toiletries and stock per unit' },
  { key: 'msg', label: 'Messages', icon: '✉', desc: 'WhatsApp templates for guests and hosts' },
  { key: 'host', label: 'Hosts', icon: '⇄', desc: 'Partner hosts, their units, and who owes whom' },
];
const hostSub = (s: ReturnType<typeof useStore>) => {
  const t = hostTotals(s.logs?.hosts, s.logs?.bookings?.rows || []);
  return t.weOwe < 1 && t.owedToUs < 1 ? 'All settled with every host'
    : [t.weOwe >= 1 ? 'You owe ' + inr(t.weOwe) : '', t.owedToUs >= 1 ? 'Owed to you ' + inr(t.owedToUs) : ''].filter(Boolean).join(' · ');
};
const SETUP_KEYS: AddSeg[] = ['prop', 'inv', 'msg', 'host'];
/* Segmented's own height plus its margins (src/ui.tsx segTrack). */

function AddContainer({ deep }: { deep: boolean }) {
  const s = useStore();
  const [hub, setHub] = React.useState(false);
  /* The segment bar folds away once the open form has been scrolled into.
     Choosing which form to fill happens once, at the top; reading and filling
     it happens for the next three screens, and on a phone those 64px were a
     tenth of everything the form had to show itself in. Scrolling back up
     brings it straight back, and switching segment resets it. The flag is
     Root's — it folds the studio header on the same signal. */
  const setup = SETUP.filter((x) => s.addSegs.includes(x.key));
  const inSetup = SETUP_KEYS.includes(s.addSeg);
  /* Something outside opened a Setup pane (e.g. "Edit property"): show it. */
  React.useEffect(() => { if (!inSetup) setHub(false); }, [inSetup]);
  React.useEffect(() => { if (s.editP && s.addSeg === 'prop') setHub(false); }, [s.editP]);
  const segs = [
    ...ADD_SEGMENTS.filter((g) => !SETUP_KEYS.includes(g.key) && s.addSegs.includes(g.key)).map((g) => ({
      key: g.key as string, label: g.label,
      dot: (g.key === 'book' && !!s.editB) || (g.key === 'exp' && !!s.editE) || (g.key === 'sav' && !!s.editS),
    })),
    ...(setup.length ? [{ key: 'setup', label: 'Setup', dot: !!s.editP || !!s.invEdit }] : []),
  ];
  const value = inSetup ? 'setup' : s.addSeg;
  const showHub = inSetup ? hub : false;
  const pane = (k: AddSeg) => s.addSeg !== k || (SETUP_KEYS.includes(k) && showHub);
  const back = setup.length > 1 ? (
    <TouchableOpacity onPress={() => setHub(true)} style={st.setupBack} activeOpacity={0.7} hitSlop={6}>
      <Text style={st.logBackTxt}>‹  Setup</Text>
    </TouchableOpacity>
  ) : null;
  return (
    <View style={{ flex: 1 }}>
      {/* Folds in one step, like the studio header above it: the two move
          together, and a height animated frame by frame is a full page layout
          per frame on a phone — the opposite of what folding them is for. */}
      <View style={deep ? st.hidden : null}>
        <Segmented
          segments={segs}
          value={value}
          onChange={(k) => {
            if (k !== 'setup') { s.setAddSeg(k as AddSeg); return; }
            if (setup.length === 1) { s.setAddSeg(setup[0].key); setHub(false); return; }
            if (!inSetup) s.setAddSeg(setup[0].key);
            setHub(true);
          }}
        />
      </View>
      {/* A segment the role has no rights on is not mounted at all. */}
      {s.addSegs.includes('book') && (
        <View style={[{ flex: 1 }, pane('book') && st.hidden]}>
          <FormPane form={<BookingForm />} log={<LogsScreen which="blog" />} label="Booking" editing={!!s.editB} />
        </View>
      )}
      {s.addSegs.includes('exp') && (
        <View style={[{ flex: 1 }, pane('exp') && st.hidden]}>
          <FormPane form={<ExpenseForm />} log={<LogsScreen which="elog" />} label="Expense" editing={!!s.editE} />
        </View>
      )}
      {s.addSegs.includes('sav') && (
        <View style={[{ flex: 1 }, pane('sav') && st.hidden]}>
          <FormPane form={<SavingForm />} log={<LogsScreen which="slog" />} label="Saving" editing={!!s.editS} />
        </View>
      )}
      {showHub ? (
        <ScrollView contentContainerStyle={{ padding: 14, gap: 10, paddingBottom: 120 }}>
          <Text style={st.hubH}>Setup</Text>
          <Text style={st.hubSub}>The details every booking draws on. Changed now and then, not every day.</Text>
          <TouchableOpacity style={st.hubCard} activeOpacity={0.8} onPress={() => s.openGallery('')}>
            <View style={st.hubIcon}><Text style={st.hubIconT}>▦</Text></View>
            <View style={{ flex: 1 }}>
              <Text style={st.hubT}>Unit photos</Text>
              <Text style={st.hubD}>Each unit’s album — send photos or a link on WhatsApp</Text>
            </View>
            <Text style={st.hubChev}>›</Text>
          </TouchableOpacity>
          {setup.map((x) => (
            <TouchableOpacity key={x.key} style={st.hubCard} activeOpacity={0.8}
              onPress={() => { s.setAddSeg(x.key); setHub(false); }}>
              <View style={st.hubIcon}><Text style={st.hubIconT}>{x.icon}</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={st.hubT}>{x.label}</Text>
                <Text style={st.hubD}>{x.key === 'host' && s.logs?.hosts?.hosts.length ? hostSub(s) : x.desc}</Text>
              </View>
              {(x.key === 'prop' && s.editP) || (x.key === 'inv' && s.invEdit) ? <View style={st.hubDot} /> : null}
              <Text style={st.hubChev}>›</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      ) : null}
      {s.addSegs.includes('prop') && (
        <View style={[{ flex: 1 }, pane('prop') && st.hidden]}>
          {back}
          <FormPane form={<PropertyForm />} log={<Properties />} label="Property" editing={!!s.editP} />
        </View>
      )}
      {/* Inventory keeps its own items/movements handling internally. */}
      {s.addSegs.includes('inv') && (
        <View style={[{ flex: 1 }, pane('inv') && st.hidden]}>{back}<Inventory /></View>
      )}
      {s.addSegs.includes('host') && (
        <View style={[{ flex: 1 }, pane('host') && st.hidden]}>{s.hostFocus ? null : back}<Hosts /></View>
      )}
      {/* The message library (Admin only — see store.addSegs). */}
      {s.addSegs.includes('msg') && (
        <View style={[{ flex: 1 }, pane('msg') && st.hidden]}>{back}<MessageLibrary active={!pane('msg')} /></View>
      )}
    </View>
  );
}

function Root() {
  const s = useStore();
  const insets = useSafeAreaInsets();
  /* Scrolled into a form. The studio header and the Add tab's segment bar
     both fold on this one signal: on a phone browser they are 130px of chrome
     held above a form that has three screens of its own to show, and neither
     is being used while you fill it in. One flick up brings both back, and any
     move — another tab, another studio, another segment — resets it. */
  const [deep, setDeep] = React.useState(false);
  React.useEffect(() => { setDeep(false); }, [s.tab, s.studio, s.addSeg]);
  /* The studio header folds without animating, and that is deliberate. It is
     a Glass `strong` surface — the one kind that carries a real backdrop blur
     — and Chrome paints a blurred backdrop as a hard-edged SQUARE of the
     element's box whenever an ancestor is being animated. Folding it with an
     animated height left a pale rectangle sitting across the segment bar
     below, for as long as the page stayed up. Nothing inside Glass fixes it;
     the animated ancestor is the trigger. It takes the height in one step
     instead, which is also one layout instead of twenty. */

  if (s.booting) {
    return (
      <View style={st.boot}>
        <StatusBar style="dark" />
        <ActivityIndicator color={C.navy} size="large" />
      </View>
    );
  }
  if (!s.loggedIn) {
    return (
      <>
        <StatusBar style="dark" />
        <Login />
      </>
    );
  }

  const onTab = (t: Tab) => {
    if (t === s.tab) { s.retap(); return; }                    // re-tap → scroll to top
    if (t === 'add') {
      if (s.editB) s.setAddSeg('book');                        // land on the editing segment
      else if (s.editE) s.setAddSeg('exp');
      else if (s.editS) s.setAddSeg('sav');
      else if (s.editP) s.setAddSeg('prop');
      s.maybeReloadLogs();                                     // logs now live here
    }
    if (t === 'action' || t === 'cal') s.maybeReloadLogs();    // both are entirely log-derived
    if (t === 'team') s.maybeReloadTickets();
    s.setTab(t);
  };
  /* Team badge: requests waiting for me + my requests that were sent back. */
  const teamBadge =
    (s.tickets?.review || []).filter((x) => x.status === 'pending').length +
    (s.tickets?.mine || []).filter((x) => x.status === 'open').length;

  const home = s.studio === null;
  const meta = s.studio ? STUDIOS[s.studio] : null;
  /* An Action queue page brings its own back bar, so the studio header would
     be a second back button stacked on the first. */
  const deepPage = s.studio === 'ops' && s.tab === 'action' && s.actionDeep;
  /* A role with one studio cannot go anywhere else: no "‹ Studios". */
  const canGoHome = s.studios.length > 1;

  /* The bar at the foot of the open studio. Analytics shows only the rooms
     this person may actually read: the Ledger and the two logs carry money, so
     each names the metric right that opens it, and the Report is always there.
     A bar of one item would be furniture, so it is dropped in that case. */
  const anaItems = ANA_TABS.filter((t) => !t.right || s.can(t.right))
    .map((t) => ({ key: t.key as string, label: t.label, Icon: TAB_ICONS[t.key] }));
  const anaSeg: AnaSeg = anaItems.some((i) => i.key === s.anaSeg) ? s.anaSeg : 'report';
  const bar: null | { items: BarItem[]; active: string; onTab: (k: string) => void } =
    s.studio === 'analytics'
      ? (anaItems.length > 1
          ? { items: anaItems, active: anaSeg as string, onTab: (k) => s.setAnaSeg(k as AnaSeg) }
          : null)
      : s.studio === 'ops'
      ? {
          items: OPS_TABS.filter((t) => s.tabs.includes(t.key))
            .map((t) => ({ key: t.key as string, label: t.label, Icon: TAB_ICONS[t.key] })),
          active: s.tab as string,
          onTab: (k) => onTab(k as Tab),
        }
      : s.studio === 'marketing'
        ? {
            items: MKT_TABS.map((x) => ({ key: x.key as string, label: x.label, Icon: TAB_ICONS[x.key] })),
            active: s.mktSeg as string,
            onTab: (k) => s.setMktSeg(k as MktSeg),
          }
        : s.studio === 'content'
          ? {
              items: CON_SECTIONS.map((x) => ({ key: x.key as string, label: x.label, Icon: TAB_ICONS[x.key] })),
              active: s.conSeg as string,
              onTab: (k) => s.setConSeg(k as ConSeg),
            }
          : null;

  const photosBtn = (
    <TouchableOpacity style={st.hdrPill} onPress={() => s.openGallery('')} activeOpacity={0.7} accessibilityLabel="Unit photos">
      <Text style={st.hdrPillT}>Photos</Text>
    </TouchableOpacity>
  );
  const refreshBtn = (
    <TouchableOpacity style={st.refresh} onPress={() => s.refresh()} activeOpacity={0.7} accessibilityLabel="Refresh">
      <Text style={{ color: '#fff', fontFamily: F.bold, fontSize: 15 }}>↻</Text>
    </TouchableOpacity>
  );

  return (
    <ScrollDeepCtx.Provider value={setDeep}>
    <View style={[st.safe, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />
      <Backdrop />

      {/* The brand header belongs to the hub. Inside a studio it gives way to
          that studio's own bar — the way back out, and the studio's name, so
          you always know which room you are standing in. */}
      {home ? (
        <Glass style={st.header} radius={26} strong>
          <View style={st.headerRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
              {/* Your own photo once you have one; the brand mark until then. */}
              <Image
                source={s.me?.avatarAt ? { uri: api.avatarUrl(s.pin, s.me.id, s.me.avatarAt) } : require('./assets/logo.png')}
                style={st.logo}
              />
              <View style={{ flex: 1 }}>
                <Text style={st.title} numberOfLines={1}>Roam in Heels</Text>
              </View>
            </View>
            {/* Unit photos, one tap from the hub: "send me pictures of 3028". */}
            {photosBtn}
            {refreshBtn}
          </View>
        </Glass>
      ) : deepPage ? null : (
        <View style={deep ? st.hidden : null}>
        <Glass style={st.header} radius={26} strong>
          <View style={st.headerRow}>
            {canGoHome ? (
              <TouchableOpacity onPress={() => s.goHome()} style={st.homeBtn} activeOpacity={0.7} hitSlop={8} accessibilityLabel="All studios">
                <Text style={st.homeChev}>‹</Text>
                <Text style={st.homeTxt}>Studios</Text>
              </TouchableOpacity>
            ) : null}
            <View style={{ flex: 1, marginLeft: canGoHome ? 10 : 0 }}>
              <Text style={st.studioName} numberOfLines={1}>{meta?.short}</Text>
              <Text style={st.studioKick} numberOfLines={1}>Studio</Text>
            </View>
            {s.studio === 'analytics' ? (
              <TouchableOpacity style={st.hdrPill} onPress={() => s.setAiOpen(true)} activeOpacity={0.7} accessibilityLabel="Ask AI">
                <Text style={st.hdrPillT}>Ask AI</Text>
              </TouchableOpacity>
            ) : s.studio === 'ops' ? photosBtn : null}
            {meta?.shell ? null : refreshBtn}
          </View>
        </Glass>
        </View>
      )}

      {/* Every studio, and every container inside Operations, stays mounted:
          a typed draft has to survive both a tab switch and a walk out to the
          hub and back. */}
      <View style={{ flex: 1 }}>
        <TabStage active={home}><StudioHome /></TabStage>

        <TabStage active={s.studio === 'ops'}>
          <View style={{ flex: 1 }}>
            <View style={[{ flex: 1 }, s.tab !== 'action' && st.hidden]}><ActionScreen /></View>
            <View style={[{ flex: 1 }, s.tab !== 'cal' && st.hidden]}><CalendarScreen /></View>
            {s.tabs.includes('add') && (
              <View style={[{ flex: 1 }, s.tab !== 'add' && st.hidden]}><AddContainer deep={deep} /></View>
            )}
            <View style={[{ flex: 1 }, s.tab !== 'team' && st.hidden]}><TeamScreen /></View>
          </View>
        </TabStage>

        {/* Analytics: the Report plus the books behind it. All five panes stay
            mounted, so a scrolled log or a half-typed search survives a glance
            at the Ledger — the same rule Operations and Marketing follow.
            The Calendar here is a second, independent CalendarScreen: it keeps
            its own view, month and unit, so reading the year in Analytics
            doesn't move the one Operations is working from. */}
        <TabStage active={s.studio === 'analytics'}>
          <View style={{ flex: 1 }}>
            <View style={[{ flex: 1 }, anaSeg !== 'report' && st.hidden]}><Dashboard /></View>
            {s.can('metric.cash') && (
              <View style={[{ flex: 1 }, anaSeg !== 'ledger' && st.hidden]}><LedgerScreen /></View>
            )}
            {s.can('metric.bookings') && (
              <View style={[{ flex: 1 }, anaSeg !== 'cal' && st.hidden]}><CalendarScreen /></View>
            )}
            {s.can('metric.bookings') && (
              <View style={[{ flex: 1 }, anaSeg !== 'blog' && st.hidden]}><LogsScreen which="blog" /></View>
            )}
            {s.can('metric.expenses') && (
              <View style={[{ flex: 1 }, anaSeg !== 'elog' && st.hidden]}><LogsScreen which="elog" /></View>
            )}
          </View>
        </TabStage>

        {/* Marketing: Campaigns is real, the other three are still shells.
            Both panes stay mounted, so a half-written campaign survives a
            glance at Pricing — the same rule the Operations tabs follow. */}
        <TabStage active={s.studio === 'marketing'}>
          <View style={{ flex: 1 }}>
            <View style={[{ flex: 1 }, s.mktSeg !== 'camp' && st.hidden]}><CampaignStudio /></View>
            <View style={[{ flex: 1 }, s.mktSeg === 'camp' && st.hidden]}>
              <ShellStudio sections={MKT_SECTIONS} active={s.mktSeg} />
            </View>
          </View>
        </TabStage>
        <TabStage active={s.studio === 'content'}>
          <ShellStudio sections={CON_SECTIONS} active={s.conSeg} />
        </TabStage>
        {/* Caretaker: one screen, no tab bar of its own. The studio IS the
            round — picking a flat and working down it — so a bar across the
            bottom would be a row of one. */}
        {s.studios.includes('caretaker') ? (
          <TabStage active={s.studio === 'caretaker'}>
            <CaretakerScreen />
          </TabStage>
        ) : null}
      </View>

      {bar ? (
        <TabBar
          items={bar.items} active={bar.active} onTab={bar.onTab}
          badge={{ team: teamBadge }} bottom={Math.max(insets.bottom, 10)}
        />
      ) : (
        <View style={{ height: Math.max(insets.bottom, 10) }} />
      )}

      {/* full-screen booking page, over the tabs and the tab bar */}
      <BookingPage />
      <UnitGallery />
      {/* guest-ID upload, opened from the Action tab's IDs pending list */}
      <IdSheet />
      {/* The AI analyst. It belongs to Analytics but is rendered here, above
          everything, because it is a full-screen overlay. */}
      <AIAnalyst visible={s.aiOpen} onClose={() => s.setAiOpen(false)} />
      <Loader visible={s.busy} />
    </View>
    </ScrollDeepCtx.Provider>
  );
}

/* Phone browsers: is the on-screen keyboard up? Flips on the tap itself
   (focus on a text box, touch screens only) so anything reacting to it moves
   in step with the keyboard rather than after it, and flips back once focus
   has really left every text box. The visual viewport confirms it either way.
   `interactive-widget=resizes-visual` (viewport tag above) keeps the page
   itself from re-laying out under the keyboard — the main source of jank. */
function useWebKeyboard() {
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const touch = window.matchMedia?.('(pointer: coarse)').matches;
    if (!touch) return;
    const isField = (el: any) => !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|file|range|color|date|time)$/i.test(el.type || '')));
    const vv = window.visualViewport;
    /* The keyboard is judged by the visible area, not by focus: Android's back
       button (and iOS's keyboard-down) hide the keyboard but leave the box
       focused, which used to leave the tab bar hidden. `full` is the tallest
       visible area seen, so a browser that resizes the page still works. */
    let full = vv ? vv.height : window.innerHeight;
    const kbUp = () => (vv ? full - vv.height > 120 : isField(document.activeElement));
    let t: any, guard: any;
    const onIn = (e: any) => {
      if (!isField(e.target)) return;
      clearTimeout(t); clearTimeout(guard);
      setOpen(true);   // move with the tap, not after the keyboard
      /* No keyboard appeared (hardware keyboard, or it was already up and
         dismissed): don't leave the bar hidden. */
      guard = setTimeout(() => { if (!kbUp()) setOpen(false); }, 900);
    };
    const onOut = () => { clearTimeout(t); t = setTimeout(() => { if (!isField(document.activeElement) || !kbUp()) setOpen(false); }, 120); };
    const onVV = () => {
      if (!vv) return;
      if (vv.height > full) full = vv.height;
      setOpen(kbUp());
    };
    const onRot = () => { full = vv ? vv.height : window.innerHeight; setTimeout(() => { if (vv) full = Math.max(full, vv.height); setOpen(kbUp()); }, 400); };
    document.addEventListener('focusin', onIn);
    document.addEventListener('focusout', onOut);
    vv?.addEventListener('resize', onVV);
    window.addEventListener('orientationchange', onRot);
    return () => {
      clearTimeout(t); clearTimeout(guard);
      document.removeEventListener('focusin', onIn); document.removeEventListener('focusout', onOut);
      vv?.removeEventListener('resize', onVV); window.removeEventListener('orientationchange', onRot);
    };
  }, []);
  return open;
}

/* One item in a studio's bar. The bar is shared by all three studios that
   have one, so it takes its icon with it rather than looking one up by a key
   it would have to know about. */
export type BarItem = { key: string; label: string; Icon: React.ComponentType<{ active: boolean; size?: number }> };

/* Floating glass pill with a sliding gold highlight under the active tab. */
function TabBar({ items, active, onTab, badge, bottom }: {
  items: BarItem[]; active: string; onTab: (k: string) => void;
  badge?: Record<string, number>; bottom: number;
}) {
  const [w, setW] = React.useState(0);
  const idx = Math.max(0, items.findIndex((t) => t.key === active));
  const slot = items.length ? (w - 12) / items.length : 0;
  const x = useSharedValue(0);
  React.useEffect(() => { x.value = withSpring(idx * slot, { damping: 17, stiffness: 190, mass: 0.7 }); }, [idx, slot]);
  const hl = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  /* While typing on a phone the bar fades and sinks out of the way instead of
     riding up on top of the keyboard. Opacity/transform only: no re-layout. */
  const kb = useWebKeyboard();
  const vis = useSharedValue(1);
  React.useEffect(() => { vis.value = withTiming(kb ? 0 : 1, { duration: kb ? 140 : 220 }); }, [kb]);
  const fade = useAnimatedStyle(() => ({ opacity: vis.value, transform: [{ translateY: (1 - vis.value) * 24 }] }));
  return (
    <Animated.View pointerEvents={kb ? 'none' : 'auto'} style={[{ paddingHorizontal: 14, paddingBottom: bottom, paddingTop: 6 }, fade]}>
      <Glass radius={30} strong>
        <View style={st.tabbar} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
          {w > 0 ? <Animated.View style={[st.tabHl, { width: slot }, hl]} /> : null}
          {items.map((t) => {
            const on = active === t.key;
            const Icon = t.Icon;
            const n = badge?.[t.key] || 0;
            return (
              <TouchableOpacity key={t.key} style={st.tab} onPress={() => onTab(t.key)} activeOpacity={0.7}>
                <View>
                  <Icon active={on} size={t.key === 'add' ? 26 : 23} />
                  {n > 0 ? (
                    <View style={st.badge}><Text style={st.badgeTxt}>{n > 9 ? '9+' : n}</Text></View>
                  ) : null}
                </View>
                <Text style={[st.tabLbl, on && { color: C.ink, fontFamily: F.bold }]}>{t.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </Glass>
    </Animated.View>
  );
}

export default function App() {
  /* When the film plays is decided in src/intro/policy.ts — the owner's
     branding, one constant, revertible on its own. The login card is held
     back ONLY when a film is actually going to play, and this initialiser
     runs before Login renders, so it still wins that race. Holding it
     unconditionally (which is what importing IntroFilm used to do) left the
     sign-in screen waiting forever for a cue that was never coming. */
  const [intro, setIntro] = React.useState(() => {
    const play = shouldPlayIntro();
    if (play) { introStarted(); markIntroPlayed(); }   // counts once it starts
    return play;
  });
  const [fontsLoaded] = useFonts({
    Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold,
  });
  if (!fontsLoaded) {
    return (
      <View style={st.boot}>
        <ActivityIndicator color={C.navy} size="large" />
      </View>
    );
  }
  return (
    <SafeAreaProvider>
      <ToastProvider>
        <StoreProvider>
          <Root />
          {/* The app's own answer to "are you sure?", in place of the phone's. */}
          <ConfirmHost />
          {intro ? <IntroFilm onDone={() => setIntro(false)} /> : null}
        </StoreProvider>
      </ToastProvider>
    </SafeAreaProvider>
  );
}

const st = StyleSheet.create({
  hdrPill: { borderRadius: 999, paddingVertical: 8, paddingHorizontal: 13, backgroundColor: 'rgba(255,255,255,0.85)', borderWidth: 1, borderColor: C.line, marginRight: 8 },
  hdrPillT: { fontFamily: F.bold, fontSize: 12.5, color: C.ink },
  /* The way out of a studio, and the studio's name. */
  homeBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999,
    paddingVertical: 8, paddingLeft: 10, paddingRight: 13,
    backgroundColor: 'rgba(255,255,255,0.85)', borderWidth: 1, borderColor: C.line,
  },
  homeChev: { fontFamily: F.bold, fontSize: 16, color: C.ink, marginTop: -2 },
  homeTxt: { fontFamily: F.bold, fontSize: 12.5, color: C.ink },
  studioName: { fontFamily: F.xbold, fontSize: 17, color: C.ink, letterSpacing: -0.4 },
  studioKick: {
    fontFamily: F.bold, fontSize: 9.5, letterSpacing: 1.3, textTransform: 'uppercase',
    color: C.muted, marginTop: 1,
  },
  setupBack: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 2 },
  hubH: { fontFamily: F.xbold, fontSize: 22, color: C.ink, letterSpacing: -0.5, marginTop: 4 },
  hubSub: { fontFamily: F.med, fontSize: 13, color: C.bark, lineHeight: 19, marginBottom: 4 },
  hubCard: {
    flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.82)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.9)',
  },
  hubIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: C.amberbg, alignItems: 'center', justifyContent: 'center' },
  hubIconT: { fontSize: 20, color: C.blue2 },
  hubT: { fontFamily: F.xbold, fontSize: 15.5, color: C.ink },
  hubD: { fontFamily: F.med, fontSize: 12.5, color: C.muted, marginTop: 2 },
  hubDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.blue },
  hubChev: { fontFamily: F.bold, fontSize: 22, color: C.muted },
  boot: { flex: 1, backgroundColor: G.bgMid, alignItems: 'center', justifyContent: 'center' },
  safe: { flex: 1, backgroundColor: G.bgMid },
  hidden: { display: 'none' },
  header: { marginHorizontal: 14, marginTop: 8, marginBottom: 4 },
  headerRow: { paddingHorizontal: 14, paddingVertical: 10, flexDirection: 'row', alignItems: 'center' },
  logo: { width: 42, height: 42, borderRadius: 21, borderWidth: 2, borderColor: '#fff' },
  title: { color: C.ink, fontSize: 19, letterSpacing: -0.4, fontFamily: F.xbold },
  sub: { fontSize: 11, color: C.bark, marginTop: 1, fontFamily: F.med },
  signout: {
    backgroundColor: 'rgba(255,255,255,0.8)', borderRadius: 999, paddingVertical: 8, paddingHorizontal: 13,
    borderWidth: 1, borderColor: G.glassLine, marginLeft: 8,
  },
  refresh: {
    backgroundColor: C.navy, borderRadius: 999, width: 36, height: 36, alignItems: 'center', justifyContent: 'center',
  },
  tabbar: { flexDirection: 'row', padding: 6 },
  tabHl: {
    position: 'absolute', top: 6, bottom: 6, left: 6, borderRadius: 24,
    backgroundColor: 'rgba(233,185,110,0.28)', borderWidth: 1, borderColor: 'rgba(185,128,54,0.25)',
  },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 7, gap: 3 },
  tabLbl: { fontSize: 11, color: C.muted, fontFamily: F.semi },
  badge: {
    position: 'absolute', top: -4, right: -10, minWidth: 17, height: 17, borderRadius: 9, paddingHorizontal: 4,
    backgroundColor: C.red, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: '#fff',
  },
  badgeTxt: { color: '#fff', fontSize: 9.5, fontFamily: F.bold },
  logBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingTop: 6, paddingBottom: 4 },
  logBack: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.8)', borderWidth: 1, borderColor: G.glassLine },
  logBackTxt: { fontFamily: F.bold, fontSize: 13, color: C.ink },
  logLabel: {
    fontFamily: F.xbold, fontSize: 11.5, color: C.muted, letterSpacing: 1.1,
    textTransform: 'uppercase',
  },
});
