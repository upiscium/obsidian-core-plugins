// Doctor's household-ledger check: reports exactly the lines the views cannot count correctly.
import assert from "node:assert/strict";
import test from "node:test";
import { diagnoseLedger } from "../../../.test-build/doctor-ledger.mjs";
import * as A from "../../../.test-build/shared-ledger-aggregate.mjs";
import { defaultSettings } from "../../../.test-build/shared-ledger-settings.mjs";

const PATH = "01-MonthlyNote/2026/2026-12.md";
const lists = defaultSettings();
const run = async (content, opts = {}) => diagnoseLedger({
  monthlyNotePaths: () => opts.paths ?? [PATH], read: async () => content, lists: "lists" in opts ? opts.lists : lists
});
const messages = report => report.issues.map(i => `${i.severity}:${i.field}`);

test("a healthy Monthly Note has no findings", async () => {
  const note = `# 今月の支出
- [date:: 2026-12-01] [cat:: 食費] [pay:: 現金] [expense:: 800] [memo:: x]
- [date:: 2026-12-03] [cat:: サブスク] [expense:: 1500] [memo:: s] [subscription_key:: a@2026-12]
# 今月の収入
- [date:: 2026-12-01] [cat:: アルバイト] [income:: 5000] [memo:: y]
# 今月の勤務
- [date:: 2026-12-02] [workplace:: Lab] [work_min:: 450]
`;
  const report = await run(note);
  assert.deepEqual(report.issues, []);
  assert.equal(report.lines, 4);
});

test("each kind of problem is reported once with its line number", async () => {
  const note = [
    "# 今月の支出",
    "- [date:: 2026-12-01] [cat:: 食費] [pay:: 現金] [expense:: abc] [memo:: x]",       // 2: amount not a number
    "- [date:: 2026-12-01] [cat:: 食費] [pay:: 現金] [expense:: 0] [memo:: x]",         // 3: amount not positive
    "- [cat:: 食費] [pay:: 現金] [expense:: 100] [memo:: x]",                           // 4: no date
    "- [date:: 2026-02-30] [cat:: 食費] [pay:: 現金] [expense:: 100]",                  // 5: not a real date
    "- [date:: 2026-11-30] [cat:: 食費] [pay:: 現金] [expense:: 100]",                  // 6: other month
    "- [date:: 2026-12-01] [expense:: 100] [pay:: 現金]",                               // 7: no category
    "- [date:: 2026-12-01] [cat:: 未登録] [pay:: 現金] [expense:: 100]",                // 8: unknown category
    "- [date:: 2026-12-01] [cat:: 食費] [pay:: 謎] [expense:: 100]",                    // 9: unknown payment
    "- [date:: 2026-12-01] [cat:: 食費] [expense:: 1] [income:: 2]",                    // 10: both
    "- [date:: 2026-12-01] [cat:: サブスク] [expense:: 1] [subscription_key:: k@2026-12]", // 11
    "- [date:: 2026-12-01] [cat:: サブスク] [expense:: 1] [subscription_key:: k@2026-12]", // 12: duplicate of 11
    "- [date:: 2026-12-02] [workplace:: Lab] [work_min:: 7.5]",                         // 13: minutes not an integer
    "- [date:: 2026-12-02] [work_min:: 60]",                                            // 14: no workplace
    "```",
    "- [date:: 2026-12-02] [expense:: bad]",                                             // ignored: code block
    "```"
  ].join("\n");
  const report = await run(note);
  const byLine = Object.fromEntries(report.issues.map(i => [i.message.match(/(\d+)行目/)[1], []]));
  for (const i of report.issues) byLine[i.message.match(/(\d+)行目/)[1]].push(`${i.severity}:${i.field}`);
  assert.deepEqual(byLine, {
    2: ["error:expense"], 3: ["error:expense"], 4: ["warning:date"], 5: ["error:date"], 6: ["warning:date"],
    7: ["warning:cat"], 8: ["warning:cat"], 9: ["warning:pay"], 10: ["warning:expense"], 12: ["error:subscription_key"],
    13: ["error:work_min"], 14: ["warning:workplace"]
  });
  assert.ok(report.issues.every(i => i.path === PATH));
});

test("every line reported as an unusable amount is really ignored by the views (and the others are counted)", async () => {
  const note = ["- [date:: 2026-12-01] [cat:: a] [expense:: 100]", "- [date:: 2026-12-01] [cat:: a] [expense:: abc]", "- [date:: 2026-12-01] [cat:: a] [expense:: 0]",
    "- [date:: 2026-12-01] [cat:: a] [expense:: 3,400円]", "- [date:: 2026-12-01] [cat:: a] [income:: -5]", "- [date:: 2026-12-01] [cat:: b] [income:: ¥ 1 500]"].join("\n");
  const report = await run(note, { lists: null });
  const flagged = new Set(report.issues.filter(i => i.severity === "error").map(i => Number(i.message.match(/(\d+)行目/)[1])));
  assert.deepEqual([...flagged], [2, 3, 5]);
  const agg = A.aggregate(A.listItems(note));
  assert.equal(agg.expenseTotal, 100 + 3400);
  assert.equal(agg.incomeTotal, 1500);
});

test("without a settings file, names are not checked; other notes and files are skipped", async () => {
  const note = "- [date:: 2026-12-01] [cat:: 何でも] [pay:: 何でも] [expense:: 100]\n";
  assert.deepEqual((await run(note, { lists: null })).issues, []);
  const skipped = await run("- [expense:: bad]\n", { paths: ["01-MonthlyNote/2026/notes.md", "01-MonthlyNote/2026/2026-1.md"] });
  assert.deepEqual([skipped.issues, skipped.lines], [[], 0]);
});

test("CRLF notes are read the same way", async () => {
  const report = await run("- [date:: 2026-12-01] [cat:: 食費] [expense:: x]\r\n- [date:: 2026-12-01] [cat:: 食費] [expense:: 1]\r\n");
  assert.deepEqual(messages(report), ["error:expense"]);
});
