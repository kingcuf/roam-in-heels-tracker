/* The ledger — every rupee in and out of the business account, in order.
 *
 * The Report answers "how are we doing?". This answers "where is the money?",
 * which is not the same question: profit counts a booking the day it is
 * earned, and the bank only sees it when the guest actually pays. The panel
 * at the top walks from one to the other, line by line, and the list below it
 * is the movements themselves with the balance after each.
 *
 * Every figure here comes from computeCash and computeLedger, which share
 * their inclusion rules — so the last balance in the list IS the Bank balance
 * on the Report. If they ever disagree, one of the two is wrong; nothing here
 * is computed a second way.
 */
import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { C, F, G, inr } from '../theme';
import { CountUp, Glass, Rise } from '../motion';
import { useStore } from '../store';
import { computeCash, computeLedger, ciFmtDay, ciParse, LedgerRow } from '../logic';
import { Btn, Hint, Panel, PanelTitle, SearchInput, SumLine } from '../ui';
import { SelectField } from '../fields';

const PAGE = 80;

/* inr() renders a negative as '₹-1,200' — the sign reading as part of the
   currency. On a ledger, where half the column is negative and the eye is
   scanning for direction, the sign belongs in front. Local to this screen:
   inr() is the app's format everywhere else and the qa suite pins it. */
const money = (n: number) => (n < 0 ? '−' : '') + inr(Math.abs(n));

export default function LedgerScreen() {
  const s = useStore();
  const [side, setSide] = useState<'all' | 'in' | 'out'>('all');
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(PAGE);

  const cash = useMemo(
    () => computeCash(s.logs?.bookings || null, s.logs?.expenses || null, s.filter, s.logs?.savings || null),
    [s.logs, s.filter]
  );
  const led = useMemo(
    () => computeLedger(s.logs?.bookings || null, s.logs?.expenses || null, s.filter, s.logs?.savings || null),
    [s.logs, s.filter]
  );

  const nq = q.trim().toLowerCase();
  const rows = useMemo(() => led.rows.filter((x) => {
    if (side === 'in' && x.amount <= 0) return false;
    if (side === 'out' && x.amount >= 0) return false;
    if (nq && (x.title + ' ' + x.sub).toLowerCase().indexOf(nq) < 0) return false;
    return true;
  }), [led, side, nq]);

  if (!s.logs) {
    return (
      <View style={{ flex: 1, padding: 14 }}>
        <Panel><Text style={{ color: C.muted }}>Loading the books…</Text></Panel>
      </View>
    );
  }

  /* The walk from profit to cash. Each line is a figure computeCash already
     holds, named in the words the owner would use, so the arithmetic can be
     followed down the column rather than taken on trust. */
  const perProp = s.filter !== 'All';
  const page = rows.slice(0, shown);

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 84 }}>
        <Rise i={0}>
          <Glass radius={28} strong style={{ marginBottom: 14 }}>
            <View style={st.hero}>
              <Text style={st.heroLbl}>In the bank{perProp ? ' · ' + s.filter : ''}</Text>
              <CountUp value={money(led.bank)} style={st.heroVal} numberOfLines={1} adjustsFontSizeToFit duration={1000} />
              <Text style={st.heroSub}>
                {led.rows.length} movement{led.rows.length === 1 ? '' : 's'} · {inr(led.credits)} in · {inr(led.debits)} out
              </Text>
            </View>
          </Glass>
        </Rise>

        <Panel style={{ marginBottom: 12 }}>
          <Text style={st.tLbl}>Property</Text>
          <SelectField
            title="Property" value={s.filter}
            options={['All', ...s.props.map((p) => p.name)]}
            onChange={(v) => { s.setFilter(v); s.refreshReport({ filter: v }); setShown(PAGE); }}
          />
        </Panel>

        {/* ── profit → cash ── */}
        <Panel style={{ marginBottom: 12 }}>
          <PanelTitle>From profit to the bank</PanelTitle>
          {/* The sign does the work, so the labels do not have to say
              "less" and "plus" as well — the column reads straight down. */}
          <SumLine label="Profit, every month added up" amt={money(cash.netPnL)} raw />
          <SumLine label="Earned, but the guest has not paid yet" amt={money(-cash.pending)} raw />
          <SumLine label="One-time spend out of our own cash" amt={money(-cash.oneTime)} raw />
          {!perProp && <SumLine label="Moved into savings schemes" amt={money(-cash.svInvested)} raw />}
          {!perProp && <SumLine label="Gains on schemes already exited" amt={money(cash.svReturns)} raw />}
          <SumLine label="In the bank" amt={money(cash.bank)} raw tot />
          <Hint>
            {'Profit counts a booking the day it is earned; the bank only sees it when the guest pays. '
              + 'Setup costs flagged initial investment are outside money and are not in either figure'
              + (perProp ? '. Savings are never split by property, so they are left out of a single-property view.' : '.')}
          </Hint>
        </Panel>

        {/* ── month by month ──
            Laid out as rows, not a table: five money columns cannot fit a
            phone without truncating, and a ledger that shows '−₹53,…' is
            worse than no table at all. */}
        {led.months.length ? (
          <Panel style={{ marginBottom: 12 }}>
            <PanelTitle>Month by month</PanelTitle>
            {led.months.map((m, i) => (
              <View key={m.month} style={[st.mrow, i > 0 && st.mrowLine]}>
                <View style={{ flex: 1 }}>
                  <Text style={st.mName}>{m.month}</Text>
                  <Text style={st.mFlow}>{inr(m.inAmt)} in · {inr(m.outAmt)} out</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[st.mNet, { color: m.net >= 0 ? C.green : C.red }]}>
                    {(m.net >= 0 ? '+' : '−') + inr(Math.abs(m.net))}
                  </Text>
                  <Text style={st.mBal}>closed {money(m.close)}</Text>
                </View>
              </View>
            ))}
            <Hint>“Closed” is where the account stood when that month ended, so the top row is where it stands now.</Hint>
          </Panel>
        ) : null}

        {/* ── the movements ── */}
        <PanelTitle>Every credit and debit</PanelTitle>
        <View style={st.chips}>
          {([['all', 'Everything'], ['in', 'Money in'], ['out', 'Money out']] as const).map(([k, label]) => (
            <TouchableOpacity key={k} onPress={() => { setSide(k); setShown(PAGE); }} activeOpacity={0.8}
              style={[st.chip, side === k && st.chipOn]}>
              <Text style={[st.chipT, side === k && st.chipTOn]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={{ marginBottom: 10 }}>
          <SearchInput value={q} onChange={(v) => { setQ(v); setShown(PAGE); }} placeholder="Search a guest, item or scheme…" />
        </View>

        {led.undated > 0 && side !== 'in' ? (
          <Hint>
            {led.undated} record{led.undated === 1 ? ' carries' : 's carry'} no usable date. They still moved money, so
            they are counted in the balance and listed at the very bottom.
          </Hint>
        ) : null}

        {!page.length ? (
          <Panel><Text style={{ color: C.muted }}>Nothing matches.</Text></Panel>
        ) : page.map((x, i) => (
          <Row key={x.id} x={x} head={i === 0 || page[i - 1].month !== x.month}
            onPress={x.kind === 'booking' ? () => s.openBooking(x.r) : undefined} />
        ))}

        {rows.length > shown ? (
          <Btn kind="ghost" title={'Show ' + Math.min(PAGE, rows.length - shown) + ' more'}
            onPress={() => setShown((n) => n + PAGE)} />
        ) : page.length ? (
          <Text style={st.foot}>
            {rows.length} movement{rows.length === 1 ? '' : 's'}
            {side === 'all' && !nq ? ' — adding up to ' + money(led.bank) : ''}
          </Text>
        ) : null}
      </ScrollView>
    </View>
  );
}

function Row({ x, head, onPress }: { x: LedgerRow; head: boolean; onPress?: () => void }) {
  const inFlow = x.amount > 0;
  const dt = x.dayKey ? ciParse(x.dayKey) : null;
  const body = (
    <View style={st.row}>
      <View style={[st.dot, { backgroundColor: inFlow ? C.greenbg : C.redbg }]}>
        <Text style={[st.dotT, { color: inFlow ? C.green : C.red }]}>{inFlow ? '↓' : '↑'}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={st.title} numberOfLines={1}>{x.title}</Text>
        <Text style={st.sub} numberOfLines={1}>
          {(dt ? ciFmtDay(dt) : 'No date')}
          {x.sub ? ' · ' + x.sub : ''}
          {x.extra ? ' · ' + (x.extra.kind === 'due'
            ? inr(x.extra.amount) + ' still due'
            : (x.extra.amount >= 0 ? 'gain ' : 'loss ') + inr(Math.abs(x.extra.amount))) : ''}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={[st.amt, { color: inFlow ? C.green : C.red }]} numberOfLines={1}>
          {(inFlow ? '+' : '−') + inr(Math.abs(x.amount))}
        </Text>
        <Text style={st.bal} numberOfLines={1}>{money(x.balance)}</Text>
      </View>
    </View>
  );
  return (
    <>
      {head ? <Text style={st.month}>{x.month || 'No date on the record'}</Text> : null}
      <Glass radius={16} style={{ marginBottom: 8 }}>
        {onPress
          ? <TouchableOpacity onPress={onPress} activeOpacity={0.75}>{body}</TouchableOpacity>
          : body}
      </Glass>
    </>
  );
}

const st = StyleSheet.create({
  hero: { padding: 20 },
  heroLbl: { fontFamily: F.semi, fontSize: 11.5, letterSpacing: 1.1, textTransform: 'uppercase', color: C.bark },
  heroVal: { fontFamily: F.xbold, fontSize: 38, color: C.ink, marginTop: 4 },
  heroSub: { fontFamily: F.med, fontSize: 12.5, color: C.bark, marginTop: 6 },
  tLbl: { fontFamily: F.semi, fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase', color: C.muted, marginBottom: 5 },
  chips: { flexDirection: 'row', gap: 8, marginBottom: 10, flexWrap: 'wrap' },
  chip: { paddingVertical: 7, paddingHorizontal: 14, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.7)', borderWidth: 1, borderColor: G.glassLine },
  chipOn: { backgroundColor: C.navy, borderColor: C.navy },
  chipT: { fontFamily: F.semi, fontSize: 12.5, color: C.bark },
  chipTOn: { color: '#fff' },
  mrow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11, gap: 10 },
  mrowLine: { borderTopWidth: 1, borderTopColor: C.hair },
  mName: { fontFamily: F.bold, fontSize: 14, color: C.ink },
  mFlow: { fontFamily: F.reg, fontSize: 11.5, color: C.bark, marginTop: 2 },
  mNet: { fontFamily: F.bold, fontSize: 14 },
  mBal: { fontFamily: F.reg, fontSize: 11, color: C.muted, marginTop: 2 },
  month: { fontFamily: F.bold, fontSize: 12, letterSpacing: 0.8, textTransform: 'uppercase', color: C.bark, marginTop: 10, marginBottom: 7 },
  row: { flexDirection: 'row', alignItems: 'center', padding: 12, gap: 11 },
  dot: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  dotT: { fontFamily: F.bold, fontSize: 15, lineHeight: 18 },
  title: { fontFamily: F.bold, fontSize: 14.5, color: C.ink },
  sub: { fontFamily: F.reg, fontSize: 11.5, color: C.bark, marginTop: 2 },
  amt: { fontFamily: F.bold, fontSize: 14.5 },
  bal: { fontFamily: F.reg, fontSize: 11, color: C.muted, marginTop: 2 },
  foot: { fontFamily: F.med, fontSize: 12, color: C.muted, textAlign: 'center', paddingVertical: 14 },
});
