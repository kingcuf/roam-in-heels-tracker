import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { C, F, G, inr } from '../theme';
import { useStore } from '../store';
import { Btn, Panel, Sheet } from '../ui';
import { LogBlock, parseExtraGuests } from '../logic';

const PER_PAGE = 50;
const ID_W = 58;
const ROW_H = 46;
/* The preview sheet's exit is ~220 ms; the form must not swap the log out from
   under a Modal that is still animating (same wait as CalendarScreen.editStay). */
const SHEET_DISMISS_MS = 320;
type LogRow = { r: number; cells: any[] };

/* ── What a column IS ──────────────────────────────────────────────────────
   Every log used to be one width (110px) of left-aligned 12px text, so a date,
   a rupee figure and a two-line flat name all got the same room and the same
   shape: nothing to scan down. A column's kind now decides its width, its
   alignment and how its value is written — money right-aligned and grouped,
   dates and flags narrow, names and notes wide. Matched on the header text,
   so one table serves bookings, expenses and savings. */
type ColKind = 'id' | 'date' | 'money' | 'num' | 'flag' | 'text' | 'name' | 'long';

const KIND_W: Record<ColKind, number> = {
  id: ID_W, date: 104, money: 108, num: 80, flag: 82, text: 116, name: 150, long: 200,
};
const MONEY = ['list price', 'discount', 'guest paid', 'net earned', 'commission paid',
  'pending amount', 'split fee', 'amount', 'amount received'];
const DATES = ['booking date', 'check-in date', 'check-out date', 'date', 'exit date',
  'created at', 'expense month', 'month'];
const NUMS = ['guests', 'quantity', 'lead birth yr', 'co-guest birth yr'];
const FLAGS = ['repeat flag', 'initial investment flag', 'refundable'];
const NAMES = ['property', 'lead guest', 'item / description', 'co-guest', 'stay property',
  'vendor', 'scheme', 'referrer / source'];
const LONGS = ['notes', 'notes / ref no', 'extra guests'];

const keyOf = (h: any) => String(h ?? '').trim().toLowerCase();
function kindOf(h: any): ColKind {
  const k = keyOf(h);
  if (MONEY.indexOf(k) >= 0) return 'money';
  if (DATES.indexOf(k) >= 0) return 'date';
  if (NUMS.indexOf(k) >= 0) return 'num';
  if (FLAGS.indexOf(k) >= 0) return 'flag';
  if (LONGS.indexOf(k) >= 0) return 'long';
  if (NAMES.indexOf(k) >= 0) return 'name';
  return 'text';
}

/* A header has to say what the column is in one line at 10px — wrapping was
   what knocked "Referrer / Source" out of step with every filter box beside
   it. Anything that cannot, is said shorter. */
const SHORT: Record<string, string> = {
  'booking date': 'Booked', 'referrer / source': 'Referrer', 'commission paid': 'Commission',
  'pending amount': 'Pending', 'item / description': 'Item', 'expense month': 'Month',
  'initial investment flag': 'Initial inv.', 'repeat flag': 'Repeat', 'review status': 'Review',
  'amount received': 'Received', 'notes / ref no': 'Notes / ref', 'lead birth yr': 'Birth yr',
  'co-guest birth yr': 'Co-guest yr', 'check-in date': 'Check-in', 'check-out date': 'Check-out',
  'check-in time': 'In time', 'check-out time': 'Out time', 'stay property': 'Stay flat',
};
const headLabel = (h: any) => SHORT[keyOf(h)] || String(h ?? '');

/* Columns the log never shows. Hidden here rather than dropped from the API:
   every screen reads booking cells POSITIONALLY (c[9] is net earned, c[20]
   check-in…), so removing a column upstream would silently shift every figure
   after it. Matched on header text so the list survives a column being added
   before them. What is off: list price and discount, read off the channel. */
const HIDDEN: Record<string, string[]> = { blog: ['list price', 'discount'] };

/* The columns worth scanning, which is the view the table opens on. A booking
   log is thirty columns wide; all thirty at once is a thing to scroll through,
   not a thing to read. "All columns" is one tap away and nothing is lost —
   every field is in the record itself. */
const KEY_COLS: Record<string, string[]> = {
  blog: ['booking date', 'property', 'lead guest', 'booking type', 'channel',
    'check-in date', 'guest paid', 'net earned', 'pending amount'],
  elog: ['date', 'expense month', 'item / description', 'property', 'category',
    'amount', 'type', 'status'],
  slog: ['date', 'amount', 'scheme', 'platform', 'status', 'amount received', 'exit date'],
};

function cellText(kind: ColKind, raw: any): string {
  const t = String(raw ?? '').trim();
  if (!t) return '';
  if (kind === 'money') {
    const n = Number(t.replace(/[^0-9.-]/g, ''));
    return Number.isFinite(n) ? inr(n) : t;
  }
  if (kind === 'flag') return t === '1' ? 'Yes' : t === '0' ? 'No' : t;
  return t;
}
const numOf = (v: any) => Number(String(v ?? '').replace(/[^0-9.-]/g, ''));

/* `embedded` = rendered beneath a form inside the Add tab rather than as a
   standalone screen, so it must not claim flex:1 or scroll independently. */
export default function LogsScreen({ which, embedded }: { which: 'blog' | 'elog' | 'slog'; embedded?: boolean }) {
  const s = useStore();
  const block: LogBlock | null =
    which === 'blog' ? s.logs?.bookings || null :
    which === 'elog' ? s.logs?.expenses || null :
    s.logs?.savings || null;
  const kind = which === 'blog' ? 'booking' : which === 'elog' ? 'expense' : 'saving';
  const pendingNew = s.myLive.filter((t) => t.kind === kind && t.op === 'create');

  const [search, setSearch] = useState('');
  const [colf, setColf] = useState<Record<number, string>>({});
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);
  /* Full screen. On a phone this table gets six rows: the studio bar, the
     segment bar, the title, the search box and the filter chips are all above
     it and the pager and the tab bar below, and what is left of a 640px window
     is about 300px. A log is the one screen here you read rather than fill in,
     and reading 519 rows six at a time is not reading. Expanded it is a Modal,
     so it covers the tab bar too — the one thing an in-place layout cannot do
     — and the same table, with the same search, filters, sort and page, simply
     has the whole screen. Close puts it back exactly where it was. */
  const [full, setFull] = useState(false);
  const [wide, setWide] = useState(false);          // false = key columns only
  const [sortCol, setSortCol] = useState<number | null>(null);   // null = newest first
  const [sortDir, setSortDir] = useState<1 | -1>(-1);

  /* Typing filters the whole log on every keystroke; on a five-hundred-row
     booking log that is thirty columns wide that was felt. Settle first. */
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim().toLowerCase()), 180);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => { setPage(1); }, [q]);
  /* Words, not one string: "aryaman airbnb" should find the row that holds
     both, which a single indexOf of the whole phrase never could. */
  const terms = useMemo(() => q.split(/\s+/).filter(Boolean), [q]);

  const headers = block?.headers || [];
  const hidden = HIDDEN[which] || [];
  const keySet = KEY_COLS[which] || [];
  const shown = useMemo(() => {
    const all = headers.map((_, i) => i).filter((i) => hidden.indexOf(keyOf(headers[i])) < 0);
    if (wide || !keySet.length) return all;
    const few = all.filter((i) => keySet.indexOf(keyOf(headers[i])) >= 0);
    return few.length ? few : all;
  }, [headers, wide, which]);
  const baseW = ID_W + shown.reduce((a, i) => a + KIND_W[kindOf(headers[i])], 0);

  const sorted = useMemo(() => {
    if (!block?.rows) return [];
    const rows = [...block.rows];
    if (sortCol === null) {
      rows.sort((a, b) => {
        const ka = which === 'elog' ? String(a.cells[0] || a.cells[1] || '') : String(a.cells[0] || '');
        const kb = which === 'elog' ? String(b.cells[0] || b.cells[1] || '') : String(b.cells[0] || '');
        return ka < kb ? 1 : ka > kb ? -1 : 0;      // newest first
      });
      return rows;
    }
    const k: ColKind = sortCol === -1 ? 'num' : kindOf(headers[sortCol]);
    const val = (o: LogRow) => (sortCol === -1 ? o.r : o.cells[sortCol]);
    rows.sort((a, b) => {
      const A = val(a), B = val(b);
      /* A blank is not the smallest value, it is a missing one: it belongs at
         the end whichever way the column is pointing. */
      const ea = String(A ?? '').trim() === '', eb = String(B ?? '').trim() === '';
      if (ea || eb) return ea && eb ? 0 : ea ? 1 : -1;
      if (k === 'money' || k === 'num') {
        const na = numOf(A), nb = numOf(B);
        if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return (na - nb) * sortDir;
      }
      return String(A).localeCompare(String(B), undefined, { numeric: true }) * sortDir;
    });
    return rows;
  }, [block, which, sortCol, sortDir, headers]);

  const filtered = useMemo(() => {
    return sorted.filter((o) => {
      const idTxt = String(o.r);
      /* The row id is the only handle on an expense or saving — those grids
         carry no identifier of their own (bookings at least have Booking ID),
         so a row could be seen but not named when something needed correcting. */
      const idF = (colf[-1] || '').toLowerCase();
      if (idF && idTxt.indexOf(idF) < 0) return false;
      let all = ' ' + idTxt;
      for (let i = 0; i < o.cells.length; i++) {
        const txt = String(o.cells[i] ?? '').toLowerCase();
        all += ' ' + txt;
        const f = (colf[i] || '').toLowerCase();
        if (f && txt.indexOf(f) < 0) return false;
      }
      for (let i = 0; i < terms.length; i++) if (all.indexOf(terms[i]) < 0) return false;
      return true;
    });
  }, [sorted, terms, colf]);

  const pages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const pg = Math.min(Math.max(1, page), pages);
  const pageRows = filtered.slice((pg - 1) * PER_PAGE, pg * PER_PAGE);

  /* Every filter in force, named, with its own way off. A column filter used
     to be a box you had to scroll sideways to find again — and in the key-column
     view its column may not even be on screen, so a hidden filter could quietly
     be holding rows back. Here they are always in sight. */
  const activeF = useMemo(
    () => Object.keys(colf).map(Number).filter((i) => (colf[i] || '').trim() !== '')
      .map((i) => ({ i, label: i === -1 ? 'ID' : headLabel(headers[i]), v: colf[i] })),
    [colf, headers]
  );
  const dropF = (i: number) => { setColf((p) => { const n = { ...p }; delete n[i]; return n; }); setPage(1); };
  const clearAll = () => { setColf({}); setSearch(''); setPage(1); };

  const onSort = (i: number) => {
    /* Three states, so a column can always be put back: ↓ newest/largest
       first, then ↑, then off — the log's own order again. */
    if (sortCol !== i) { setSortCol(i); setSortDir(-1); }
    else if (sortDir === -1) setSortDir(1);
    else { setSortCol(null); setSortDir(-1); }
    setPage(1);
  };

  /* How far across the table has been scrolled, so the edges can say there is
     more to the right (or back to the left) instead of slicing a word in half
     and leaving it there. */
  const [hx, setHx] = useState(0);
  const [viewW, setViewW] = useState(0);
  /* On a phone the search box and the two pills cannot share a line without
     the pills sitting on top of the placeholder. Below this, they stack. */
  const [barW, setBarW] = useState(0);
  const tight = barW > 0 && barW < 560;
  /* Narrower than the card? Share the slack out rather than leaving a dead
     strip down the right — on a laptop the key columns then fill the width and
     there is nothing to scroll sideways at all. Capped, so a two-column log
     does not stretch into a banner. */
  const grow = viewW > baseW + 1 ? Math.min(viewW / baseW, 2.2) : 1;
  const colW = (i: number) => Math.floor((i === -1 ? ID_W : KIND_W[kindOf(headers[i])]) * grow);
  const totalW = Math.round(baseW * grow);
  /* Only the two edge fades read the offset, and each is a yes/no. Storing
     the pixel meant every scroll event re-rendered the whole table — fifty
     rows of nine cells — which is what made dragging it sideways stutter.
     Store what is actually used instead: two booleans that change twice. */
  const moreR = totalW - viewW - hx > 6;
  const moreL = hx > 6;

  /* A row tap opens a read-only preview first: most taps are "what was this
     booking again?", not "change it" — landing straight in the edit form made
     every look-up risk an accidental edit. Edit is one more tap from there. */
  const [preview, setPreview] = useState<LogRow | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const navTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (navTimer.current) clearTimeout(navTimer.current); }, []);
  /* A booking has its own full page (BookingPage); expenses and savings keep
     the preview sheet. */
  const openPreview = (o: LogRow) => {
    if (which === 'blog') { s.openBooking(o.r); return; }
    setPreview(o); setSheetOpen(true);
  };
  const canChange = s.can(kind + '.update') || s.can(kind + '.delete');
  const editFromPreview = () => {
    const o = preview;
    if (!o) return;
    setSheetOpen(false);
    if (navTimer.current) clearTimeout(navTimer.current);
    navTimer.current = setTimeout(() => { navTimer.current = null; setPreview(null); openEdit(o); }, SHEET_DISMISS_MS);
  };

  // T8/T9/T15: Edit (from the preview) → Add tab, matching segment, edit prefilled
  const openEdit = (o: LogRow) => {
    if (which === 'blog') {
      s.setEditB({ row: o.r, bookingId: o.cells[18], from: 'blog', cells: o.cells });
      s.setAddSeg('book');
    } else if (which === 'elog') {
      s.setEditE({ row: o.r, from: 'elog', cells: o.cells });
      s.setAddSeg('exp');
    } else {
      s.setEditS({ row: o.r, from: 'slog', cells: o.cells });
      s.setAddSeg('sav');
    }
    s.setTab('add');
  };

  const title = which === 'blog' ? 'Booking Logs' : which === 'elog' ? 'Expense Logs' : 'Savings Logs';
  const noun = which === 'blog' ? 'booking' : which === 'elog' ? 'expense' : 'saving';
  const narrowed = filtered.length !== sorted.length;
  const hint = !s.can(noun + '.update') && !s.can(noun + '.delete')
    ? 'Tap a row to open it'
    : 'Tap a row to open it · ' + (s.needsApproval ? 'request a change' : 'edit') + ' from there';

  const headCell = (i: number, w: number, k: ColKind) => {
    const on = sortCol === i;
    return (
      <Pressable
        key={i} onPress={() => onSort(i)}
        style={({ pressed }: any) => [st.hcell, { width: w }, pressed && { backgroundColor: 'rgba(185,128,54,0.10)' }]}
      >
        <View style={[st.hrow, (k === 'money' || k === 'num') && { justifyContent: 'flex-end' }]}>
          <Text style={[st.th, on && st.thOn]} numberOfLines={1}>
            {i === -1 ? 'ID' : headLabel(headers[i])}
          </Text>
          {on ? <Text style={st.caret}>{sortDir === -1 ? '↓' : '↑'}</Text> : null}
        </View>
      </Pressable>
    );
  };
  const filterCell = (i: number, w: number) => (
    <View key={i} style={[st.fcell, { width: w }]}>
      <TextInput
        value={colf[i] || ''}
        onChangeText={(v) => { setColf((p) => ({ ...p, [i]: v })); setPage(1); }}
        placeholder="—" placeholderTextColor="#C7C5CC"
        style={[st.colf, (colf[i] || '') !== '' && st.colfOn]}
        autoCapitalize="none" autoCorrect={false}
        keyboardType={i === -1 ? 'number-pad' : 'default'}
      />
    </View>
  );

  const body = (
    <View style={{ flex: 1, padding: 14 }}>
      <View style={st.head}>
        <View style={{ flex: 1 }}>
          <Text style={st.h2} numberOfLines={1}>{title}</Text>
          {block ? (
            <Text style={st.sub}>
              {narrowed
                ? `${filtered.length} of ${sorted.length} rows`
                : `${sorted.length} row${sorted.length === 1 ? '' : 's'}`}
              {sortCol !== null ? ` · by ${sortCol === -1 ? 'ID' : headLabel(headers[sortCol])}` : ''}
            </Text>
          ) : null}
        </View>
        <View style={st.headBtns}>
          {/* Labelled, not a lone glyph: the one control on this screen that
              changes how much of it you can see should say so. */}
          <Pressable
            onPress={() => setFull((v) => !v)}
            style={[st.tool, full && st.toolOn]}
            accessibilityLabel={full ? 'Leave full screen' : 'Open the log full screen'}
          >
            <Text style={[st.toolT, full && st.toolTOn]}>{full ? '✕  Close' : '⤢  Full screen'}</Text>
          </Pressable>
          <Btn title="↻" kind="mini" onPress={() => s.reloadLogs()} />
        </View>
      </View>

      {/* ── toolbar ── search, how much of the table to show, filters ── */}
      <View
        style={[st.tools, tight && { flexDirection: 'column', alignItems: 'stretch' }]}
        onLayout={(e: LayoutChangeEvent) => setBarW(e.nativeEvent.layout.width)}
      >
        <View style={[st.searchWrap, !tight && { flex: 1 }]}>
          <Text style={st.searchIcon}>⌕</Text>
          <TextInput
            value={search} onChangeText={setSearch}
            placeholder={`Search ${noun}s — any word, in any column`}
            placeholderTextColor={C.muted}
            style={st.searchIn} autoCapitalize="none" autoCorrect={false} enterKeyHint="search"
          />
          {search ? (
            <Pressable onPress={() => setSearch('')} hitSlop={10} style={st.clear}>
              <Text style={st.clearT}>×</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={st.toolBtns}>
          {KEY_COLS[which] ? (
            <Pressable onPress={() => setWide((v) => !v)} style={[st.tool, wide && st.toolOn]}>
              <Text style={[st.toolT, wide && st.toolTOn]}>{wide ? 'All columns' : 'Key columns'}</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={() => setShowFilters((v) => !v)} style={[st.tool, showFilters && st.toolOn]}>
            <Text style={[st.toolT, showFilters && st.toolTOn]}>
              Filters{activeF.length ? ` · ${activeF.length}` : ''}
            </Text>
          </Pressable>
        </View>
      </View>

      {activeF.length ? (
        <View style={st.chips}>
          {activeF.map((f) => (
            <Pressable key={f.i} onPress={() => dropF(f.i)} style={st.chip}>
              <Text style={st.chipT}><Text style={st.chipK}>{f.label}: </Text>{f.v}</Text>
              <Text style={st.chipX}>×</Text>
            </Pressable>
          ))}
          <Pressable onPress={clearAll} style={st.chipClear}><Text style={st.chipClearT}>Clear all</Text></Pressable>
        </View>
      ) : null}

      {/* A record you submitted but that is not approved yet does not exist, so
          it cannot be in this table — searching for it and finding nothing read
          as "the app ate it". Say where it is instead. */}
      {pendingNew.length ? (
        <Pressable onPress={() => s.openMyRequests(pendingNew[0].id)} style={st.waitBar}>
          <Text style={st.waitTxt}>
            {pendingNew.length} {pendingNew.length === 1 ? 'record you sent is' : 'records you sent are'} waiting for
            approval — not in this log until approved.
          </Text>
          <Text style={st.waitLink}>View requests ›</Text>
        </Pressable>
      ) : null}

      <Panel style={{ flex: 1 }} padding={0}>
        {/* Everything below is clipped to the card. The table used to run out
            of the bottom of the panel and paint over the footer and the tab
            bar; it is now bounded by the card and scrolls inside it. */}
        <View style={st.clip}>
          {!block && <Text style={st.note}>Loading…</Text>}
          {block && !sorted.length && <Text style={st.note}>No rows yet.</Text>}
          {block && sorted.length > 0 && (
            <View style={{ flex: 1 }}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                /* With no rows the table is only its header, and the "nothing
                   matches" note below has to sit in the middle of the CARD —
                   inside here it would be centred on a table two thousand
                   pixels wide, i.e. somewhere off to the right. */
                style={pageRows.length ? { flex: 1 } : undefined}
                contentContainerStyle={{ flexGrow: 1, alignItems: 'stretch' }}
                scrollEventThrottle={32}
                onScroll={(e) => {
                  const x = e.nativeEvent.contentOffset.x;
                  const l = x > 6, r = totalW - viewW - x > 6;
                  if (l !== moreL || r !== moreR) setHx(x);
                }}
                onLayout={(e: LayoutChangeEvent) => setViewW(e.nativeEvent.layout.width)}
              >
                <View style={{ minWidth: totalW, flexGrow: 1 }}>
                  <View style={st.hband}>
                    {headCell(-1, colW(-1), 'id')}
                    {shown.map((i) => headCell(i, colW(i), kindOf(headers[i])))}
                  </View>
                  {showFilters ? (
                    <View style={st.fband}>
                      {filterCell(-1, colW(-1))}
                      {shown.map((i) => filterCell(i, colW(i)))}
                    </View>
                  ) : null}
                  {pageRows.length ? (
                  <ScrollView style={{ flex: 1 }} nestedScrollEnabled contentContainerStyle={{ paddingBottom: 4 }}>
                    {pageRows.map((o, ri) => (
                      <Pressable
                        key={o.r}
                        onPress={() => openPreview(o)}
                        style={({ pressed, hovered }: any) => [
                          st.row,
                          ri % 2 === 1 && st.rowAlt,
                          hovered && st.rowHover,
                          pressed && st.rowPress,
                        ]}
                      >
                        <View style={[st.cell, { width: colW(-1) }]}>
                          <Text style={st.idT} numberOfLines={1}>{o.r}</Text>
                        </View>
                        {shown.map((i) => {
                          const k = kindOf(headers[i]);
                          const txt = cellText(k, o.cells[i]);
                          const right = k === 'money' || k === 'num';
                          return (
                            <View key={i} style={[st.cell, { width: colW(i) }, right && { alignItems: 'flex-end' }]}>
                              <Text
                                style={[st.td, right && st.tdNum, k === 'date' && st.tdDate,
                                  k === 'money' && !numOf(o.cells[i]) && st.tdZero]}
                                numberOfLines={1}
                              >
                                {txt || '·'}
                              </Text>
                            </View>
                          );
                        })}
                      </Pressable>
                    ))}
                  </ScrollView>
                  ) : null}
                </View>
              </ScrollView>
              {!pageRows.length ? (
                <View style={st.empty}>
                  <Text style={st.emptyT}>Nothing matches</Text>
                  <Text style={st.emptyS}>
                    {activeF.length && terms.length
                      ? 'Neither those words nor the column filters leave anything behind.'
                      : activeF.length ? 'A column filter is holding every row back.'
                      : 'No row carries all of those words.'}
                  </Text>
                  <Btn title="Clear the search and filters" kind="mini" onPress={clearAll} style={{ marginTop: 14 }} />
                </View>
              ) : null}
              {/* The table is wider than the screen; say so at the edge rather
                  than cutting a column off mid-word with no sign of it. */}
              {moreL ? (
                <LinearGradient pointerEvents="none" colors={['rgba(239,227,208,0.98)', 'rgba(239,227,208,0)']}
                  start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[st.fade, { left: 0 }]} />
              ) : null}
              {moreR ? (
                <>
                  <LinearGradient pointerEvents="none" colors={['rgba(239,227,208,0)', 'rgba(239,227,208,0.98)']}
                    start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[st.fade, { right: 0 }]} />
                  <View pointerEvents="none" style={st.moreTag}><Text style={st.moreTagT}>›</Text></View>
                </>
              ) : null}
            </View>
          )}

          {/* pager + the one line of guidance, inside the card so nothing can
              land on top of either */}
          {block && sorted.length > 0 && (
            <View style={st.foot}>
              <Text style={st.hint} numberOfLines={1}>{hint}</Text>
              {filtered.length > PER_PAGE ? (
                <View style={st.pager}>
                  <Btn title="‹" kind="mini" disabled={pg <= 1} onPress={() => setPage(pg - 1)} />
                  <Text style={st.pginfo}>
                    {(pg - 1) * PER_PAGE + 1}–{Math.min(pg * PER_PAGE, filtered.length)} of {filtered.length}
                  </Text>
                  <Btn title="›" kind="mini" disabled={pg >= pages} onPress={() => setPage(pg + 1)} />
                </View>
              ) : (
                <Text style={st.pginfo}>{filtered.length} row{filtered.length === 1 ? '' : 's'}</Text>
              )}
            </View>
          )}
        </View>
      </Panel>

      <Sheet
        visible={sheetOpen}
        title={preview ? previewSub(which, preview) : ''}
        value={preview ? previewTitle(which, preview) : ''}
        onClose={() => setSheetOpen(false)}
      >
        {preview ? (
          <View>
            {groupFields(which, headers, preview.cells).map((g) => (
              <View key={g.title} style={{ marginTop: 14 }}>
                <Text style={st.pSec}>{g.title}</Text>
                {g.rows.map((f) => (
                  <View key={f.i} style={st.pRow}>
                    <Text style={st.pLbl}>{f.label}</Text>
                    <Text style={st.pVal} selectable>{f.v}</Text>
                  </View>
                ))}
              </View>
            ))}
            <View style={[st.pRow, { marginTop: 10 }]}>
              <Text style={st.pLbl}>Row ID</Text>
              <Text style={[st.pVal, { color: C.muted }]}>{preview.r}</Text>
            </View>
            {canChange ? (
              <Btn
                title={s.needsApproval ? 'Request a change' : 'Edit this ' + kind}
                onPress={editFromPreview}
                style={{ marginTop: 16 }}
              />
            ) : null}
          </View>
        ) : null}
      </Sheet>
    </View>
  );

  /* Mounted in place, or over everything. One component either way, so the
     search text, the filters, the sort and the page you were on all survive
     the trip in both directions — it is the same table, given more room. */
  if (!full) return body;
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setFull(false)}>
      <View style={{ flex: 1 }}>
        {/* A Modal is its own window: without the app's own field behind it
            the table would open onto bare white. */}
        <LinearGradient colors={[G.bgTop, G.bgMid, G.bgBot]} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />
        <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>{body}</SafeAreaView>
      </View>
    </Modal>
  );
}

const previewTitle = (which: string, o: LogRow) => {
  const c = o.cells;
  if (which === 'blog') return String(c[2] || 'Booking');
  if (which === 'elog') return String(c[2] || 'Expense');
  return String(c[2] || 'Saving');
};
const previewSub = (which: string, o: LogRow) => {
  const c = o.cells;
  const parts = which === 'blog' ? [c[1], c[0], c[18]] : which === 'elog' ? [c[3], c[0] || c[1], c[6]] : [c[3], c[0], c[1]];
  return parts.map((x) => String(x ?? '').trim()).filter(Boolean).join(' · ');
};
/* The preview is grouped into the same cards the form uses (BookingForm /
   ExpenseForm / SavingForm FormCard titles), so a record reads the way it was
   entered. Matched on header text, not index. Anything not on a form (Month,
   Review status, Created At…) lands in "Other" rather than disappearing. */
const SECTIONS: Record<string, [string, string[]][]> = {
  blog: [
    ['Booking', ['booking date', 'property', 'stay unit', 'stay property', 'booking type', 'channel', 'referrer / source', 'booking id']],
    ['Stay dates', ['check-in date', 'check-in time', 'check-out date', 'check-out time']],
    ['Guests', ['guests', 'lead guest', 'lead birth yr', 'phone', 'co-guest', 'co-guest birth yr', 'extra guests', 'repeat flag']],
    ['Money', ['list price', 'discount', 'guest paid', 'net earned', 'commission paid', 'pending amount', 'split fee']],
    ['Notes', ['notes']],
  ],
  elog: [
    ['Expense', ['property', 'category', 'item / description', 'amount', 'type']],
    ['When', ['expense month', 'date']],
    ['Details', ['refundable', 'quantity', 'vendor', 'status', 'initial investment flag']],
    ['Notes', ['notes']],
  ],
  slog: [
    ['Investment', ['date', 'amount', 'scheme', 'platform']],
    ['Status', ['status', 'returns received']],
    ['Notes', ['notes / ref no']],
  ],
};
/* Form wording where the sheet header differs. */
const LABELS: Record<string, string> = {
  'repeat flag': 'Repeat guest', 'initial investment flag': 'Initial investment',
  'date': 'Transaction date', 'referrer / source': 'Referrer / source',
};
type Field = { i: number; label: string; v: string };
function groupFields(which: string, headers: any[], cells: any[]) {
  const key = (i: number) => String(headers[i] ?? '').trim().toLowerCase();
  const field = (i: number): Field | null => {
    const v = fmtCell(String(headers[i] ?? ''), cells[i]);
    if (!v) return null;
    const k = key(i);
    const label = which === 'slog' && k === 'date' ? 'Created date' : LABELS[k] || String(headers[i]);
    return { i, label, v };
  };
  const used = new Set<number>();
  const out: { title: string; rows: Field[] }[] = [];
  for (const [title, names] of SECTIONS[which] || []) {
    const rows: Field[] = [];
    for (const n of names) {
      const i = headers.findIndex((_, j) => key(j) === n);
      if (i < 0) continue;
      used.add(i);
      const f = field(i);
      if (f) rows.push(f);
    }
    if (rows.length) out.push({ title, rows });
  }
  const rest = headers.map((_, i) => i).filter((i) => !used.has(i)).map(field).filter(Boolean) as Field[];
  if (rest.length) out.push({ title: 'Other', rows: rest });
  return out;
}

/* Blank cells are left out of the preview — a wall of empty labels hides the
   few that matter. Flags and the JSON guest list read as people would say them. */
function fmtCell(header: string, v: any): string {
  const h = header.trim().toLowerCase();
  const t = String(v ?? '').trim();
  if (h === 'extra guests') return parseExtraGuests(t).map((g) => g.name).filter((n) => n.trim()).join(', ');
  if (!t) return '';
  if (h === 'repeat flag' || h === 'initial investment flag') return t === '1' ? 'Yes' : t === '0' ? 'No' : t;
  return t;
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12, gap: 10 },
  headBtns: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 },
  h2: { fontSize: 25, color: C.ink, fontFamily: F.xbold, letterSpacing: -0.6 },
  sub: { fontSize: 12, color: C.muted, fontFamily: F.semi, marginTop: 2 },

  /* toolbar */
  tools: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  toolBtns: { flexDirection: 'row', gap: 8 },
  searchWrap: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: 'rgba(255,255,255,0.85)', borderWidth: 1, borderColor: G.glassLine,
    borderRadius: 14, paddingLeft: 12, paddingRight: 6, height: 42,
  },
  searchIcon: { fontSize: 17, color: C.bark, marginTop: -1 },
  searchIn: { flex: 1, fontSize: 14, fontFamily: F.med, color: C.ink, height: 40, outlineStyle: 'none' as any },
  clear: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bone },
  clearT: { fontSize: 15, color: C.bark, marginTop: -2, fontFamily: F.bold },
  tool: {
    height: 42, paddingHorizontal: 14, borderRadius: 14, justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.85)', borderWidth: 1, borderColor: G.glassLine,
  },
  toolOn: { backgroundColor: C.navy, borderColor: C.navy },
  toolT: { fontSize: 12.5, fontFamily: F.bold, color: C.bark },
  toolTOn: { color: '#fff' },

  /* active filters */
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10, alignItems: 'center' },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 5, paddingLeft: 10, paddingRight: 8,
    borderRadius: 999, backgroundColor: C.amberbg, borderWidth: 1, borderColor: '#E7D4AE',
  },
  chipT: { fontSize: 12, fontFamily: F.semi, color: C.ink },
  chipK: { color: C.blue2, fontFamily: F.bold },
  chipX: { fontSize: 14, color: C.blue2, marginTop: -2, fontFamily: F.bold },
  chipClear: { paddingVertical: 5, paddingHorizontal: 8 },
  chipClearT: { fontSize: 12, fontFamily: F.bold, color: C.bark, textDecorationLine: 'underline' },

  waitBar: {
    backgroundColor: C.amberbg, borderWidth: 1, borderColor: '#e9d2a3', borderRadius: 12,
    paddingVertical: 9, paddingHorizontal: 12, marginBottom: 10,
  },
  waitTxt: { fontFamily: F.semi, fontSize: 12, color: C.ink, lineHeight: 17 },
  waitLink: { fontFamily: F.bold, fontSize: 12, color: C.amber, marginTop: 4 },

  /* table */
  clip: { flex: 1, borderRadius: 24, overflow: 'hidden' },
  note: { color: C.muted, padding: 18, fontFamily: F.semi },
  hband: {
    flexDirection: 'row', backgroundColor: 'rgba(250,248,243,0.96)',
    borderBottomWidth: 1, borderBottomColor: G.glassLine,
  },
  hcell: { height: 42, justifyContent: 'center', paddingHorizontal: 9 },
  hrow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  th: { fontSize: 10, textTransform: 'uppercase', color: C.bark, letterSpacing: 0.5, fontFamily: F.bold },
  thOn: { color: C.blue2 },
  caret: { fontSize: 10, color: C.blue2, fontFamily: F.bold },
  fband: { flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.5)', borderBottomWidth: 1, borderBottomColor: C.hair },
  fcell: { paddingHorizontal: 6, paddingVertical: 6 },
  colf: {
    borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingVertical: 4, paddingHorizontal: 7,
    fontSize: 12, fontFamily: F.med, backgroundColor: '#fff', color: C.ink, height: 28,
    outlineStyle: 'none' as any,
  },
  colfOn: { borderColor: C.blue, backgroundColor: C.amberbg, fontFamily: F.bold },

  row: { flexDirection: 'row', height: ROW_H, alignItems: 'center', borderBottomWidth: 1, borderBottomColor: C.hair },
  rowAlt: { backgroundColor: 'rgba(255,255,255,0.45)' },
  rowHover: { backgroundColor: 'rgba(185,128,54,0.07)' },
  rowPress: { backgroundColor: 'rgba(185,128,54,0.15)' },
  cell: { paddingHorizontal: 9, justifyContent: 'center' },
  idT: { fontSize: 11.5, color: C.muted, fontFamily: F.bold },
  td: { fontSize: 12.5, color: C.ink, fontFamily: F.med },
  tdNum: { fontFamily: F.semi, textAlign: 'right', fontVariant: ['tabular-nums'] },
  tdDate: { color: C.bark, fontVariant: ['tabular-nums'] },
  tdZero: { color: C.muted },

  fade: { position: 'absolute', top: 0, bottom: 0, width: 38 },

  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 40, paddingHorizontal: 20 },
  moreTag: {
    position: 'absolute', right: 8, top: '50%', width: 22, height: 22, borderRadius: 11,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.95)', borderWidth: 1, borderColor: G.glassLine,
  },
  moreTagT: { fontSize: 14, color: C.bark, fontFamily: F.bold, marginTop: -2 },
  emptyT: { fontSize: 15, fontFamily: F.bold, color: C.ink },
  emptyS: { fontSize: 12.5, fontFamily: F.med, color: C.muted, marginTop: 4, textAlign: 'center' },

  foot: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    paddingHorizontal: 14, paddingVertical: 9,
    borderTopWidth: 1, borderTopColor: G.glassLine, backgroundColor: 'rgba(250,248,243,0.9)',
  },
  hint: { fontSize: 11.5, color: C.muted, fontFamily: F.semi, flexShrink: 1 },
  pager: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pginfo: { fontSize: 12, color: C.bark, fontFamily: F.semi, fontVariant: ['tabular-nums'] },

  pRow: {
    flexDirection: 'row', justifyContent: 'space-between', gap: 14,
    paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: C.hair,
  },
  pSec: {
    fontFamily: F.bold, fontSize: 11, color: C.blue2, textTransform: 'uppercase',
    letterSpacing: 0.8, marginBottom: 2,
  },
  pLbl: { fontFamily: F.semi, fontSize: 12, color: C.muted, flexShrink: 0, maxWidth: '45%' },
  pVal: { fontFamily: F.semi, fontSize: 13, color: C.ink, flex: 1, textAlign: 'right' },
});
