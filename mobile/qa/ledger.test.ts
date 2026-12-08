/**
 * Suite for computeLedger (src/logic.ts) — the Analytics → Ledger screen.
 *
 * Run: bash qa/run-tests.sh
 *
 * The ledger makes exactly one promise: the running balance on its newest row
 * is the Bank Balance card's figure, for every property filter. So almost
 * every assertion here is a RECONCILIATION — computeLedger put beside
 * computeCash on the same fixture — rather than a hand-typed expected number.
 * A number typed by hand can agree with a bug in both; a reconciliation
 * cannot, because the two functions walk the rows by different routes.
 *
 * Fixture shapes copied from qa/math-cash.test.ts so the two suites describe
 * the same world.
 */
import { computeCash, computeLedger, LogBlock } from '../src/logic';

let pass = 0, fail = 0;
const failures: string[] = [];
function eq(name: string, got: any, want: any) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; }
  else { fail++; failures.push(`✗ ${name}\n    got:  ${g}\n    want: ${w}`); }
}
const block = (rows: any[]): LogBlock => ({ headers: [], rows });

/* BOOKING_COLS: 0 date · 1 property · 2 lead_guest · 3 type · 4 channel ·
   9 net_earned · 11 pending_amount · 18 booking_id · 28 stay_property · 29 split_fee */
let bn = 1;
function bk(o: { date: string; prop: string; net: number; pend?: number; stayProp?: string; fee?: number }) {
  const c: any[] = new Array(30).fill('');
  c[0] = o.date; c[1] = o.prop; c[2] = 'Guest ' + bn; c[3] = 'Stay'; c[4] = 'Airbnb';
  c[9] = o.net; c[11] = o.pend === undefined ? '' : o.pend;
  c[18] = 'B' + bn;
  if (o.stayProp) { c[28] = o.stayProp; c[29] = o.fee === undefined ? 500 : o.fee; }
  return { r: bn++, cells: c };
}
/* EXPENSE_COLS: 0 txn_date · 1 expense_month · 2 item · 3 property · 4 category ·
   6 amount · 7 type · 12 init_invest */
let en = 1;
function ex(o: { txn: string; month?: string; item: string; prop: string; amt: number; type: string; init?: any }) {
  const c: any[] = new Array(13).fill('');
  c[0] = o.txn; c[1] = o.month || o.txn; c[2] = o.item; c[3] = o.prop; c[4] = 'Rent';
  c[6] = o.amt; c[7] = o.type; c[12] = o.init === undefined ? 0 : o.init;
  return { r: en++, cells: c };
}
/* SAVING_COLS: 0 date · 1 amount · 2 scheme · 3 platform · 4 status ·
   5 returns (TOTAL received on exit) · 8 exit_date */
let sn = 1;
function sv(o: { date: string; amt: number; status: string; ret?: number; exit?: string }) {
  const c: any[] = new Array(9).fill('');
  c[0] = o.date; c[1] = o.amt; c[2] = 'FD'; c[3] = 'HDFC';
  c[4] = o.status; c[5] = o.ret === undefined ? '' : o.ret; c[8] = o.exit || '';
  return { r: sn++, cells: c };
}
const reset = () => { bn = 1; en = 1; sn = 1; };

/* ══════════════════════════════════════════════════════════════════════════
   THE CORE FIXTURE — mirrors math-cash.test.ts, plus a one-time expense and
   both kinds of savings row, so every branch of the ledger is exercised.

   Bookings                              net    pending   → banked
     B1  2026-05-10  Spira 3028       10,000          0     10,000
     B2  2026-05-20  Spira 2212        6,000      2,000      4,000
     B3  2026-08-05  Spira 3028        4,000          0      4,000
   Expenses
     E1  2026-05-01  Spira 3028  Recurring   3,000  init=0   −3,000
     E2  2026-08-06  Spira 2212  Recurring   1,000  init=0   −1,000
     E3  2026-05-02  Spira 3028  Recurring  45,000  init=1        0  (outside capital)
     E4  2026-06-01  Spira 3028  One-time    2,500  init=0   −2,500
   Savings
     S1  2026-05-15  5,000  Active                           −5,000
     S2  2026-06-01  3,000  Matured, 3,400 back 2026-09-01   −3,000 +3,400

   Bank = 10,000 + 4,000 + 4,000 − 3,000 − 1,000 − 2,500 − 5,000 − 3,000 + 3,400
        = 6,900                                                              */
function fixture() {
  reset();
  const B = block([
    bk({ date: '2026-05-10', prop: 'Spira 3028', net: 10000 }),
    bk({ date: '2026-05-20', prop: 'Spira 2212', net: 6000, pend: 2000 }),
    bk({ date: '2026-08-05', prop: 'Spira 3028', net: 4000 }),
  ]);
  const E = block([
    ex({ txn: '2026-05-01', item: 'Rent', prop: 'Spira 3028', amt: 3000, type: 'Recurring' }),
    ex({ txn: '2026-08-06', item: 'Rent', prop: 'Spira 2212', amt: 1000, type: 'Recurring' }),
    ex({ txn: '2026-05-02', item: 'Fit-out', prop: 'Spira 3028', amt: 45000, type: 'Recurring', init: 1 }),
    ex({ txn: '2026-06-01', item: 'Sofa', prop: 'Spira 3028', amt: 2500, type: 'One-time' }),
  ]);
  const S = block([
    sv({ date: '2026-05-15', amt: 5000, status: 'Active' }),
    sv({ date: '2026-06-01', amt: 3000, status: 'Matured', ret: 3400, exit: '2026-09-01' }),
  ]);
  return { B, E, S };
}

/* ── 1. the one promise: the ledger adds up to the bank, on every view ── */
{
  const { B, E, S } = fixture();
  for (const f of ['All', 'Spira 3028', 'Spira 2212']) {
    const cash = computeCash(B, E, f, S);
    const led = computeLedger(B, E, f, S);
    eq(`[${f}] Σ ledger = Cash.bank`, led.bank, cash.bank);
    eq(`[${f}] newest row's running balance = Cash.bank`,
       led.rows.length ? led.rows[0].balance : 0, cash.bank);
  }
  eq('All: bank is the hand-derived 6,900', computeLedger(B, E, 'All', S).bank, 6900);
}

/* ── 2. credits and debits are the two halves of it ── */
{
  const { B, E, S } = fixture();
  const led = computeLedger(B, E, 'All', S);
  eq('credits − debits = bank', led.credits - led.debits, led.bank);
  // in: 10,000 + 4,000 + 4,000 + 3,400 = 21,400 · out: 3,000+1,000+2,500+5,000+3,000 = 14,500
  eq('credits', led.credits, 21400);
  eq('debits', led.debits, 14500);
  eq('row count — 3 bookings, 3 expenses, 3 savings legs', led.rows.length, 9);
}

/* ── 3. what is deliberately absent ── */
{
  const { B, E, S } = fixture();
  const led = computeLedger(B, E, 'All', S);
  eq('the initial-investment expense is not a ledger row',
     led.rows.filter((x) => x.title === 'Fit-out').length, 0);
  // B2 banked 4,000 of its 6,000; the 2,000 still owed is carried as `extra`,
  // not as money. Addressed by guest, not by amount — B3 also banks 4,000.
  const b2 = led.rows.filter((x) => x.title === 'Guest 2')[0];
  eq('a part-paid booking banks only what was received', b2 && b2.amount, 4000);
  eq('…and names what is still owed beside it', b2 && b2.extra, { kind: 'due', amount: 2000 });
}

/* ── 4. a fully-unpaid booking moves no money, so it is not a row ── */
{
  reset();
  const B = block([bk({ date: '2026-05-10', prop: 'Spira 3028', net: 8000, pend: 8000 })]);
  const led = computeLedger(B, null, 'All', null);
  eq('a booking paid nothing yet is not in the ledger', led.rows.length, 0);
  eq('…and the bank is untouched by it', led.bank, 0);
  eq('…which still matches computeCash', led.bank, computeCash(B, null, 'All', null).bank);
}

/* ── 5. savings are global — they stay out of a single-property ledger,
       exactly as they stay out of that view's bank balance ── */
{
  const { B, E, S } = fixture();
  const led = computeLedger(B, E, 'Spira 3028', S);
  eq('no savings rows in a property view', led.rows.filter((x) => x.kind.indexOf('save') === 0).length, 0);
  eq('property ledger still reconciles', led.bank, computeCash(B, E, 'Spira 3028', S).bank);
}

/* ── 6. the exited scheme books both legs, on their own days ── */
{
  const { B, E, S } = fixture();
  const led = computeLedger(B, E, 'All', S);
  const out = led.rows.filter((x) => x.kind === 'saveOut' && x.amount === -3000)[0];
  const back = led.rows.filter((x) => x.kind === 'saveIn')[0];
  eq('principal leaves on the investment date', out && out.dayKey, '2026-06-01');
  eq('the whole amount returns on the exit date', back && [back.dayKey, back.amount], ['2026-09-01', 3400]);
  eq('the gain is named, not double-counted', back && back.extra, { kind: 'gain', amount: 400 });
}

/* ── 7. a split booking splits in the ledger the same way it splits in cash ── */
{
  reset();
  /* 3028 took a 10,000 booking and the guest slept in 2212. Per the rule in
     worker/src/index.js: the unit that TOOK it keeps the capped 500 fee, and
     the unit the guest actually slept in earns the remaining 9,500. */
  const B = block([bk({ date: '2026-05-10', prop: 'Spira 3028', net: 10000, stayProp: 'Spira 2212', fee: 500 })]);
  for (const f of ['All', 'Spira 3028', 'Spira 2212']) {
    eq(`[${f}] split booking reconciles`, computeLedger(B, null, f, null).bank, computeCash(B, null, f, null).bank);
  }
  eq('the unit that took it keeps the capped fee', computeLedger(B, null, 'Spira 3028', null).bank, 500);
  eq('the unit slept in earns the rest', computeLedger(B, null, 'Spira 2212', null).bank, 9500);
  eq('and the two shares still sum to the whole net',
     computeLedger(B, null, 'Spira 3028', null).bank + computeLedger(B, null, 'Spira 2212', null).bank,
     computeLedger(B, null, 'All', null).bank);
}

/* ── 8. rows with no usable date are kept, counted, and sorted to the end.
       Dropping them would silently break the one promise above. ── */
{
  reset();
  const B = block([
    bk({ date: '2026-05-10', prop: 'Spira 3028', net: 1000 }),
    bk({ date: '', prop: 'Spira 3028', net: 700 }),
  ]);
  const led = computeLedger(B, null, 'All', null);
  eq('the undated row is counted', led.bank, 1700);
  eq('…and flagged', led.undated, 1);
  eq('…and sits at the oldest end', led.rows[led.rows.length - 1].amount, 700);
  eq('…under its own heading', led.rows[led.rows.length - 1].month, '');
  eq('still reconciles', led.bank, computeCash(B, null, 'All', null).bank);
}

/* ── 9. ordering and the running balance ── */
{
  const { B, E, S } = fixture();
  const led = computeLedger(B, E, 'All', S);
  const keys = led.rows.map((x) => x.dayKey);
  eq('newest first', keys, [...keys].sort().reverse());
  // walking the list from the oldest end must reproduce every balance
  let run = 0, ok = true;
  [...led.rows].reverse().forEach((x) => { run += x.amount; if (Math.abs(run - x.balance) > 1e-9) ok = false; });
  eq('every running balance is the sum of everything up to it', ok, true);
}

/* ── 10. month totals are read off the same rows the list shows ── */
{
  const { B, E, S } = fixture();
  const led = computeLedger(B, E, 'All', S);
  const sum = led.months.reduce((a, m) => a + m.net, 0);
  eq('the months add up to the bank', sum, led.bank);
  eq('the newest month closes on the bank', led.months[0].close, led.bank);
  // May 2026: +10,000 +4,000 −3,000 −5,000 = +6,000
  const may = led.months.filter((m) => m.month === 'May 2026')[0];
  eq('May in', may && may.inAmt, 14000);
  eq('May out', may && may.outAmt, 8000);
  eq('May net', may && may.net, 6000);
}

/* ── 11. empty books are not an error ── */
{
  const led = computeLedger(null, null, 'All', null);
  eq('no books, no rows', [led.rows.length, led.bank, led.months.length], [0, 0, 0]);
}

console.log(`\n${pass} passed, ${fail} failed`);
failures.forEach((f) => console.log(f));
process.exit(fail ? 1 : 0);
