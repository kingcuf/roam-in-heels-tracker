/**
 * Suite for expenseLines (src/logic.ts) — the line items under the Report's
 * Total Expense drill.
 *
 * Run: bash qa/run-tests.sh
 *
 * The point of every assertion here is that the list must add up to the card
 * above it. The card is a Worker figure (getDashboard in worker/src/index.js);
 * these lines are computed in the app from the expense log, so the two filters
 * have to agree row for row: property, the range on txn_date falling back to
 * expense_month, and the three spend types (Deposit excluded).
 */
import { expenseLines, LogBlock } from '../src/logic';

let pass = 0, fail = 0;
const failures: string[] = [];
function eq(name: string, got: any, want: any) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; }
  else { fail++; failures.push(`✗ ${name}\n    got:  ${g}\n    want: ${w}`); }
}
const block = (rows: any[]): LogBlock => ({ headers: [], rows });

/* EXPENSE_COLS: 0 txn_date · 1 expense_month · 2 item · 3 property ·
   4 category · 6 amount · 7 type · 9 refundable · 12 init_invest */
let en = 1;
function ex(o: { txn?: string; month?: string; item?: string; prop?: string; cat?: string;
                 amt: number; type: string; ref?: string }) {
  const c: any[] = new Array(13).fill('');
  c[0] = o.txn || ''; c[1] = o.month || ''; c[2] = o.item === undefined ? 'Item' : o.item;
  c[3] = o.prop || 'Spira 2212'; c[4] = o.cat === undefined ? 'Rent' : o.cat;
  c[6] = o.amt; c[7] = o.type; c[9] = o.ref || 'No';
  return { r: en++, cells: c };
}
const sum = (ls: { amt: number }[]) => ls.reduce((t, x) => t + x.amt, 0);

/* ── the three spend types are in, a Deposit is not ──
   Mirrors the Worker: oneTime + recurring + operating is the whole card, and a
   refundable deposit is not part of it. 400 + 51920 + 1515 = 53,835.        */
{
  en = 1;
  const E = block([
    ex({ txn: '2026-11-02', item: 'Door lock',  amt: 400,   type: 'One-time' }),
    ex({ txn: '2026-11-05', item: 'Nov rent',   amt: 51920, type: 'Recurring' }),
    ex({ txn: '2026-11-09', item: 'Power bill', amt: 1515,  type: 'Operating' }),
    ex({ txn: '2026-11-10', item: 'Rent deposit', amt: 90000, type: 'Deposit', ref: 'Yes' }),
  ]);
  const ls = expenseLines(E, 'All', '2026-11-01', '2026-11-30');
  eq('three spend types, deposit dropped', ls.length, 3);
  eq('lines sum to the card', sum(ls), 53835);
}

/* ── the range, read exactly as the Worker reads it ──
   A row dates on txn_date, or on its month bucket when there is none; an
   undated row is in no range at all, but is still there with no range set.  */
{
  en = 1;
  const E = block([
    ex({ txn: '2026-10-31', item: 'Day before', amt: 100, type: 'Operating' }),
    ex({ txn: '2026-11-01', item: 'First day',  amt: 200, type: 'Operating' }),
    ex({ txn: '2026-11-30', item: 'Last day',   amt: 300, type: 'Operating' }),
    ex({ txn: '2026-12-01', item: 'Day after',  amt: 400, type: 'Operating' }),
    ex({ month: '2026-11-01', item: 'Month only', amt: 500, type: 'Recurring' }),
    ex({ item: 'Undated', amt: 600, type: 'Recurring' }),
  ]);
  const nov = expenseLines(E, 'All', '2026-11-01', '2026-11-30');
  eq('range keeps both edges and the month bucket', nov.map((x) => x.item),
     ['First day', 'Last day', 'Month only']);
  eq('range total', sum(nov), 1000);
  const all = expenseLines(E, 'All', '', '');
  eq('no range keeps the undated row too', all.length, 6);
  eq('no-range total', sum(all), 2100);
  /* Open-ended ranges: the app sends only `from` for "Last 7 days" style
     windows when the user clears the other end. */
  eq('from only', expenseLines(E, 'All', '2026-11-30', '').map((x) => x.item), ['Last day', 'Day after']);
  eq('to only', expenseLines(E, 'All', '', '2026-11-01').map((x) => x.item),
     ['Day before', 'First day', 'Month only']);
}

/* ── the property filter is the same name match the Worker does ── */
{
  en = 1;
  const E = block([
    ex({ txn: '2026-11-05', item: 'A rent', prop: 'Spira 2212', amt: 51920, type: 'Recurring' }),
    ex({ txn: '2026-11-05', item: 'B rent', prop: 'Spira 3028', amt: 45000, type: 'Recurring' }),
  ]);
  eq('All sees both', sum(expenseLines(E, 'All', '', '')), 96920);
  eq('one property sees its own', expenseLines(E, 'Spira 3028', '', '').map((x) => x.item), ['B rent']);
  eq('per-property views still sum to All',
     sum(expenseLines(E, 'Spira 2212', '', '')) + sum(expenseLines(E, 'Spira 3028', '', '')), 96920);
}

/* ── how a line reads ──
   A txn date shows as the day; a row carrying only its month bucket says so
   rather than claiming the 1st. Blank item and category fall back the same way
   the Worker's category fallback does ('Other'), so nothing lands unlabelled. */
{
  en = 1;
  const E = block([
    ex({ txn: '2026-11-09', item: 'Power bill', cat: 'Electricity bill', amt: 1515, type: 'Operating' }),
    ex({ month: '2026-11-01', item: '', cat: '', amt: 3000, type: 'Recurring' }),
  ]);
  const ls = expenseLines(E, 'All', '2026-11-01', '2026-11-30');
  eq('dated line shows the day', ls[0].date, '9 Nov');
  eq('dated line keeps its category', ls[0].category, 'Electricity bill');
  eq('month-bucket line shows the month', ls[1].date, 'Nov 2026');
  eq('blank item is labelled', ls[1].item, '(no label)');
  eq('blank category falls back to Other', ls[1].category, 'Other');
  eq('the bucket is carried for the By bucket split', ls.map((x) => x.type), ['Operating', 'Recurring']);
}

/* ── amounts as they really arrive ──
   Log cells come through sheetish(), so a plain number stays a number and
   anything formatted stays a string; ciNum has to read both.               */
{
  en = 1;
  const E = block([
    ex({ txn: '2026-11-05', item: 'Numeric', amt: 51920, type: 'Recurring' }),
    ex({ txn: '2026-11-06', item: 'Formatted', amt: '₹6,100' as any, type: 'Operating' }),
    ex({ txn: '2026-11-07', item: 'Blank', amt: '' as any, type: 'Operating' }),
  ]);
  eq('formatted and blank amounts', sum(expenseLines(E, 'All', '', '')), 58020);
}

/* ── no expense log at all (a rights-scoped or not-yet-loaded client) ── */
eq('null log is empty, not a crash', expenseLines(null, 'All', '2026-11-01', '2026-11-30'), []);

console.log(`\n${pass} passed, ${fail} failed`);
failures.forEach((f) => console.log(f));
process.exit(fail ? 1 : 0);
