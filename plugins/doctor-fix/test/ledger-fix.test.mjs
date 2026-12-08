// Ledger line fixes: only unambiguous rewrites into the plain form, never deleting or guessing, exact-line guarded.
import assert from "node:assert/strict";
import test from "node:test";
import * as F from "../../../.test-build/shared-ledger-fix.mjs";
import * as A from "../../../.test-build/shared-ledger-aggregate.mjs";
import { diagnoseLedger } from "../../../.test-build/doctor-ledger.mjs";

const P = "01-MonthlyNote/2026/2026-12.md";

test("amounts are rewritten to plain digits only when the intended number is unambiguous", () => {
  const cases = { "3,400円": "3400", "¥ 1 500": "1500", "¥1200": "1200", "1,200": "1200", "１２００": "1200", "12,345.5円": "12345.5", "1 000 000": "1000000", "800 円": "800" };
  for (const [raw, plain] of Object.entries(cases)) assert.equal(F.canonicalAmount(raw), plain, raw);
  for (const raw of ["800", "12.5", "abc", "", "0", "0円", "-5", "1,2,3", "12,34", "1,2345", "1e3", "¥", "円", "1,000,"]) assert.equal(F.canonicalAmount(raw), null, JSON.stringify(raw));
});

test("dates are rewritten only to a real YYYY-MM-DD", () => {
  const cases = { "2026/12/1": "2026-12-01", "2026.1.5": "2026-01-05", "2026-1-5": "2026-01-05", "２０２６-１２-０１": "2026-12-01", "2026/12/01": "2026-12-01" };
  for (const [raw, date] of Object.entries(cases)) assert.equal(F.canonicalDate(raw), date, raw);
  for (const raw of ["2026-12-01", "2026/02/30", "2026/13/01", "12/1/2026", "yesterday", "", "2026-12"]) assert.equal(F.canonicalDate(raw), null, raw);
});

test("planning rewrites only values inside ledger / work lines, keeps the rest of the line byte for byte, and skips code blocks", () => {
  const note = [
    "# 今月の支出",
    "- [date:: 2026/12/1] [cat:: 食費] [pay:: 現金] [expense:: 3,400円] [memo:: 昼 [x]]",   // 2: date + amount
    "- [date:: 2026-12-02]   [cat:: 食費]  [expense::   ¥ 800  ]",                          // 3: spacing kept
    "- [date:: 2026-12-03] [cat:: 食費] [expense:: 800]",                                    // 4: already plain
    "- [date:: 2026-12-04] [cat:: 食費] [expense:: abc]",                                    // 5: not a number: untouched
    "- [date:: 2026-12-05] [workplace:: Lab] [work_min:: 450]",
    "- [date:: 2026/12/6] [workplace:: Lab] [work_min:: 450]",                               // 7: work line: date only
    "- [date:: 2026/12/7] just a note",                                                       // 8: not a ledger line
    "```", "- [date:: 2026/12/8] [expense:: 1,000]", "```"
  ].join("\n");
  const fixes = F.planLedgerLineFixes(P, note);
  assert.deepEqual(fixes.map(f => f.line), [2, 3, 7]);
  assert.equal(fixes[0].after, "- [date:: 2026-12-01] [cat:: 食費] [pay:: 現金] [expense:: 3400] [memo:: 昼 [x]]");
  assert.equal(fixes[1].after, "- [date:: 2026-12-02]   [cat:: 食費]  [expense::   800  ]");
  assert.equal(fixes[2].after, "- [date:: 2026-12-06] [workplace:: Lab] [work_min:: 450]");
  assert.equal(fixes[0].reason, "金額を数字だけの形に直す・日付を YYYY-MM-DD の形に直す");
});

test("applying and reverting are exact-line guarded and keep every line ending", () => {
  const note = "# x\r\n- [date:: 2026/12/1] [expense:: 1,200]\r\n- other\r\n";
  const [fix] = F.planLedgerLineFixes(P, note);
  const applied = F.applyLineFix(note, fix);
  assert.equal(applied.content, "# x\r\n- [date:: 2026-12-01] [expense:: 1200]\r\n- other\r\n");
  assert.equal(F.applyLineFix(applied.content, fix).changed, false);                     // idempotent: nothing left to do
  assert.equal(F.applyLineFix(note.replace("1,200", "1,300"), fix).changed, false);      // changed by someone else: skipped
  assert.equal(F.revertLineFix(applied.content, fix).content, note);
  assert.equal(F.revertLineFix(note, fix).changed, false);
  assert.equal(F.planLedgerLineFixes(P, applied.content).length, 0);                      // a second plan finds nothing
});

test("after the fixes, the views count what they could not read before, and Doctor stops reporting those lines", async () => {
  const note = ["- [date:: 2026/12/1] [cat:: 食費] [expense:: 3,400円]", "- [date:: 2026-12-02] [cat:: 食費] [expense:: ¥ 1 500]", "- [date:: 2026-12-03] [cat:: 食費] [expense:: 100]"].join("\n");
  const report = text => diagnoseLedger({ monthlyNotePaths: () => [P], read: async () => text, lists: null });
  const before = await report(note);
  assert.ok(before.issues.some(i => i.field === "date"));
  let fixed = note;
  for (const fix of F.planLedgerLineFixes(P, note)) fixed = F.applyLineFix(fixed, fix).content;
  assert.deepEqual((await report(fixed)).issues, []);
  const detail = A.detailItems(A.listItems(fixed), "expense");
  assert.deepEqual(detail.map(d => [d.date, d.amount]), [["2026-12-01", 3400], ["2026-12-02", 1500], ["2026-12-03", 100]]);   // the category table could not read "3,400円" before
  assert.equal(A.detailItems(A.listItems(note), "expense").length, 1);
});
