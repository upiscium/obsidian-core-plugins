// Expense / income entry: the lines must be exactly what the user's QuickAdd Capture choices write
// (their format strings are in legacy/quickadd-capture-formats.json), with the same validation as
// the legacy add_expense.js / add_income.js.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import * as L from "../../../.test-build/shared-ledger.mjs";
import { appendWorkRecord, WORK_HEADING } from "../../../.test-build/shared-work.mjs";
import { prepare, recordEntry } from "../../../.test-build/ledger-entry.mjs";

const legacyDir = path.join(import.meta.dirname, "legacy");
const read = n => fs.readFileSync(path.join(legacyDir, n), "utf8");
const formats = JSON.parse(read("quickadd-capture-formats.json"));
const TODAY = "2026-12-07";

// Runs a legacy QuickAdd user script with scripted answers; returns { variables } or { error, notices }.
async function runLegacy(file, answers, picks) {
  const mod = { exports: {} };
  const notices = [];
  const moment = (v, f, strict) => {
    const d = v === undefined ? TODAY : v;
    return { format: x => x === "YYYY-MM-DD" ? d : x === "YYYY" ? d.slice(0, 4) : d.slice(0, 7), isValid: () => /^\d{4}-\d{2}-\d{2}$/.test(d) && L.isRealDate(d) };
  };
  new Function("module", "exports", "window", "Notice", read(file))(mod, mod.exports, { moment }, function Notice(m) { notices.push(m); });
  const queue = [...answers], pickQueue = [...picks];
  const variables = {};
  const quickAddApi = {
    inputPrompt: async () => { const a = queue.shift(); return a === undefined ? null : a; },
    suggester: async (labels, values) => { const p = pickQueue.shift(); return p === null || p === undefined ? null : values[p]; }
  };
  try { await mod.exports({ quickAddApi, variables }); return { variables, notices }; }
  catch (error) { return { error: error.message, notices }; }
}
const substitute = (format, variables) => format.replace(/\{\{VALUE:(\w+)\}\}/g, (_, name) => variables[name] ?? "");

const dates = ["", "2026-12-07", "2026-12-31", "2027-01-05", "2026-02-30", "2026-13-01", "12/07/2026", "2026-1-5"];
const amounts = ["1200", "1,200円", "¥ 1 000", "12.5", "1e3", "0", "-5", "abc", "", "  ", "３００", "0.0001"];
const memos = ["", "  ランチ  ", "コンビニ", "a b"];

test("expense lines are exactly what the QuickAdd capture would write, with the legacy validation", async () => {
  let valid = 0, compared = 0;
  for (const date of dates) for (const amount of amounts) for (const memo of memos) for (const [catIdx, payIdx] of [[0, 0], [3, 2], [15, 5]]) {
    const legacy = await runLegacy("add_expense.js", [date, amount, memo], [catIdx, payIdx]);
    const cat = L.DEFAULT_EXPENSE_CATEGORIES[catIdx], pay = L.DEFAULT_PAYMENTS[payIdx];
    const plan = prepare({ kind: "expense", date, defaultDate: TODAY, cat, pay, amount, memo });
    const where = `${JSON.stringify([date, amount, memo, cat, pay])}`;
    if (legacy.error) {
      assert.equal(plan.ok, false, where);
      // a blank amount is a "cancelled" prompt in the legacy script (no notice); the form says what is missing
      if (legacy.notices.length) assert.equal(plan.message, legacy.notices[0], where);
    } else {
      assert.equal(plan.ok, true, where);
      const quickAddLine = substitute(formats["add-expense"].format, legacy.variables);
      assert.equal(plan.line + "\n", quickAddLine, where);
      assert.equal(plan.targetPath, legacy.variables.targetPath + ".md", where);
      valid += 1;
    }
    compared += 1;
  }
  assert.ok(valid > 100 && compared > 800, `${valid}/${compared}`);
});

test("income lines are exactly what the QuickAdd capture would write, with the legacy validation", async () => {
  let valid = 0;
  for (const date of dates) for (const amount of amounts) for (const memo of memos) for (const catIdx of [0, 4, 7]) {
    const legacy = await runLegacy("add_income.js", [date, amount, memo], [catIdx]);
    const cat = L.DEFAULT_INCOME_CATEGORIES[catIdx];
    const plan = prepare({ kind: "income", date, defaultDate: TODAY, cat, amount, memo });
    const where = `${JSON.stringify([date, amount, memo, cat])}`;
    if (legacy.error) {
      assert.equal(plan.ok, false, where);
      if (legacy.notices.length) assert.equal(plan.message, legacy.notices[0], where);
    } else {
      assert.equal(plan.ok, true, where);
      assert.equal(plan.line + "\n", substitute(formats["add-income"].format, legacy.variables), where);
      assert.equal(plan.targetPath, legacy.variables.targetPath + ".md", where);
      valid += 1;
    }
  }
  assert.ok(valid > 50, `${valid}`);
});

test("the insertion rule is the one already used (and verified) for Work records", () => {
  const record = "- [date:: 2026-12-07] [cat:: 食費] [pay:: 現金] [expense:: 800] [memo:: x]";
  const notes = ["", "\n", "# 今月の勤務\n", "# 今月の勤務\n\n", "# 今月の勤務\n- a\n\n# 次\ntext\n", "# 今月の勤務\r\n- a\r\n\r\n# 次\r\n", "x\n# 今月の勤務\n- a\n## sub\ny\n", "no heading\r\n"];
  for (const n of notes) assert.equal(L.appendUnderHeading(n, WORK_HEADING, record), appendWorkRecord(n, record), JSON.stringify(n));
});

const MONTH = `---
type: monthly-review
target_month: "2026-12"
---
# 💰 今月の家計簿
## 支出
## 収入
# 🕒 勤務時間
# 今月の支出

# 今月の収入

`;
test("records go to the end of their own section of the Monthly Note and nowhere else", () => {
  const expense = "- [date:: 2026-12-07] [cat:: 食費] [pay:: 現金] [expense:: 800] [memo:: x]";
  const income = "- [date:: 2026-12-07] [cat:: アルバイト] [income:: 5000] [memo:: y]";
  let note = L.appendUnderHeading(MONTH, L.EXPENSE_HEADING, expense);
  note = L.appendUnderHeading(note, L.INCOME_HEADING, income);
  note = L.appendUnderHeading(note, L.EXPENSE_HEADING, expense.replace("800", "900"));
  assert.equal(note, MONTH.replace("# 今月の支出\n\n", `# 今月の支出\n${expense}\n${expense.replace("800", "900")}\n\n`).replace("# 今月の収入\n\n", `# 今月の収入\n${income}\n\n`));
});

test("brackets and line breaks in the memo cannot corrupt the inline field", () => {
  const plan = prepare({ kind: "expense", date: "2026-12-07", cat: "食費", pay: "現金", amount: "100", memo: "a [b]\nc" });
  assert.equal(plan.ok, true);
  assert.equal(plan.line, "- [date:: 2026-12-07] [cat:: 食費] [pay:: 現金] [expense:: 100] [memo:: a ［b］ c]");
});

function fakeVault({ note = MONTH, fail = false } = {}) {
  const file = { path: "01-MonthlyNote/2026/2026-12.md", extension: "md", content: note };
  const log = { writes: 0, notices: [] };
  return {
    file, log,
    deps: {
      vault: {
        getFileByPath: p => p === file.path ? file : null,
        process: async (f, fn) => { if (fail) throw new Error("secret failure"); log.writes += 1; f.content = fn(f.content); }
      },
      notify: m => log.notices.push(m)
    }
  };
}

test("recordEntry writes one line into the Monthly Note, reports problems and never touches anything else", async () => {
  const env = fakeVault();
  const result = await recordEntry(env.deps, { kind: "expense", date: "2026-12-07", cat: "食費", pay: "現金", amount: "1,200円", memo: "昼" });
  assert.equal(result.status, "recorded");
  assert.match(env.file.content, /# 今月の支出\n- \[date:: 2026-12-07\] \[cat:: 食費\] \[pay:: 現金\] \[expense:: 1200\] \[memo:: 昼\]\n\n# 今月の収入/);
  assert.equal(env.log.writes, 1);

  const missing = fakeVault();
  const r2 = await recordEntry(missing.deps, { kind: "income", date: "2027-01-05", cat: "アルバイト", amount: "5000", memo: "" });
  assert.deepEqual(r2, { status: "rejected", reason: "no-monthly-note" });
  assert.equal(missing.log.writes, 0);

  const bad = fakeVault();
  assert.equal((await recordEntry(bad.deps, { kind: "income", date: "2026-12-07", cat: "アルバイト", amount: "abc", memo: "" })).reason, "invalid-amount");
  assert.equal(bad.log.writes, 0);

  const failing = fakeVault({ fail: true });
  assert.equal((await recordEntry(failing.deps, { kind: "income", date: "2026-12-07", cat: "アルバイト", amount: "5", memo: "" })).reason, "write-failed");
  assert.doesNotMatch(failing.log.notices.join(" "), /secret/);
  assert.equal(failing.file.content, MONTH);
});
