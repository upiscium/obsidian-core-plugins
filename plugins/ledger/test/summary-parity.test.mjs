// The plugin's monthly summary must show the same numbers as the Dataview view it replaces
// (legacy budget_visualiser.js, run here against a fake Dataview), except where the legacy view is wrong.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";
import { El } from "./fake-dom.mjs";
import * as A from "../../../.test-build/shared-ledger-aggregate.mjs";
import { renderSummary } from "../../../.test-build/ledger-summary.mjs";
import { defaultSettings } from "../../../.test-build/shared-ledger-settings.mjs";

const require = createRequire(import.meta.url);
const moment = require("moment");
const read = n => fs.readFileSync(path.join(import.meta.dirname, "legacy", "finance", n), "utf8");
const libs = { "98-System/05-lib/shared/view_utils.js": read("view_utils.js"), "98-System/05-lib/finance/finance_view_utils.js": read("finance_view_utils.js") };
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const legacyView = read("budget_visualiser.js");

const e = (date, cat, amount, kind = "expense", extra = "") => `- [date:: ${date}] [cat:: ${cat}] ${kind === "expense" ? "[pay:: 現金] " : ""}[${kind}:: ${amount}]${extra} [memo:: x]`;
const notes = {
  "2026-09": `# 今月の支出\n${e("2026-09-02", "食費", 1200)}\n${e("2026-09-05", "交通", "3,400円")}\n\n# 今月の収入\n${e("2026-09-01", "アルバイト", 50000, "income")}\n`,
  "2026-10": `# 今月の支出\n${e("2026-10-02", "食費", 800)}\n${e("2026-10-03", "", 100)}\n\n# 今月の収入\n`,
  "2026-11": `# 今月の支出\n\n# 今月の収入\n${e("2026-11-01", "奨学金", 88000, "income")}\n${e("2026-11-02", "返金", "¥ 1 500", "income")}\n`,
  "2026-12": `# 今月の支出\n${e("2026-12-01", "食費", 30000)}\n${e("2026-12-02", "固定費", 45000)}\n${e("2026-12-03", "娯楽", 9000)}\n${e("2026-12-04", "食費", 500.5)}\n- [date:: x] [expense:: abc]\n- [expense:: 0] [cat:: 食費]\n\n# 今月の収入\n${e("2026-12-01", "アルバイト", 100000, "income")}\n\`\`\`\n${e("2026-12-09", "食費", 99999)}\n\`\`\`\n`,
  "2027-02": `# 今月の支出\n# 今月の収入\n`
};

function pagesFor(contents) {
  return Object.entries(contents).map(([month, text]) => ({
    file: { name: month, path: `01-MonthlyNote/${month.slice(0, 4)}/${month}.md`, lists: A.listItems(text).map(i => i.fields) }
  }));
}

async function runLegacy(contents, targetMonth) {
  const pages = pagesFor(contents);
  const container = new El("div");
  const dv = {
    container,
    io: { load: async p => libs[p] },
    current: () => ({ target_month: targetMonth, file: { name: targetMonth } }),
    pages: () => ({ where: fn => ({ array: () => pages.filter(fn) }) }),
    page: p => pages.find(x => x.file.path === p.replace(/\.md$/, "") + ".md") ?? null
  };
  await new AsyncFunction("dv", "moment", "app", "Notice", legacyView)(dv, moment, {}, function Notice() {});
  return container;
}

async function runPlugin(contents, targetMonth, settings = defaultSettings()) {
  const root = new El("div");
  const months = Object.entries(contents).map(([month, text]) => ({ month, aggregate: A.aggregate(A.listItems(text)) }));
  await renderSummary(root, { loadMonths: async () => months, settings: async () => settings, openMonthlyNote: async () => {}, today: () => "2026-12-07" }, targetMonth);
  return root;
}

test("the plugin view shows exactly the numbers of the Dataview view for every month", async () => {
  for (const month of ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03"]) {
    const legacy = (await runLegacy(notes, month)).summary();
    const plugin = (await runPlugin(notes, month)).summary();
    // the budget alert is the one intended difference (below); everything else must be identical
    for (const s of [legacy, plugin]) for (const c of s.cards) if (c.label === "今月出費") c.sub = "*";
    assert.deepEqual(plugin, legacy, month);
  }
});

test("a month with all kinds of records is aggregated as the Dataview view does", async () => {
  const plugin = (await runPlugin(notes, "2026-12")).summary();
  const byLabel = Object.fromEntries(plugin.cards.map(c => [c.label, c.value]));
  assert.equal(byLabel["今月収入"], "¥100,000");
  assert.equal(byLabel["今月出費"], "¥84,500.5");
  assert.equal(byLabel["前月繰越"], "¥134,000");   // 50000-4600 ; -900 ; +89500
  assert.equal(byLabel["全期間残高"], "¥149,499.5");
  const expense = plugin.sections.find(s => s.title === "出費カテゴリ");
  assert.deepEqual(expense.rows.map(r => r[0]), ["固定費", "食費", "娯楽"]);   // code-block lines are ignored
});

test("budget status: over the limit is danger, within the margin is a warning (the Dataview view could never warn)", () => {
  const s = defaultSettings();   // 82,800 / margin 5,000
  assert.deepEqual(A.expenseStatus(60000, s.monthly_budget, s.danger_margin), { cls: "household-normal", label: "" });
  assert.deepEqual(A.expenseStatus(77800, s.monthly_budget, s.danger_margin), { cls: "household-normal", label: "" });
  assert.deepEqual(A.expenseStatus(77801, s.monthly_budget, s.danger_margin), { cls: "household-warning", label: "⚠️ 予算上限警告" });
  assert.deepEqual(A.expenseStatus(82800, s.monthly_budget, s.danger_margin), { cls: "household-warning", label: "⚠️ 予算上限警告" });
  assert.deepEqual(A.expenseStatus(82801, s.monthly_budget, s.danger_margin), { cls: "household-danger", label: "🚨 予算超過" });
});

test("the alert follows the settings and shows on the expense card", async () => {
  const card = async settings => (await runPlugin(notes, "2026-12", settings)).summary().cards.find(c => c.label === "今月出費");
  assert.equal((await card(defaultSettings())).sub, "🚨 予算超過");              // 84,500.5 > 82,800: over the limit
  const loose = { ...defaultSettings(), monthly_budget: 200000 };
  assert.equal((await card(loose)).sub, "");
  const near = { ...defaultSettings(), monthly_budget: 85000, danger_margin: 1000 };  // 84,500.5 is within 1,000 of 85,000
  assert.equal((await card(near)).sub, "⚠️ 予算上限警告");
});

test("the initial balance setting moves carry-over and balances, and a missing Monthly Note is reported", async () => {
  const withInitial = (await runPlugin(notes, "2026-12", { ...defaultSettings(), initial_balance: 10000 })).summary();
  const byLabel = Object.fromEntries(withInitial.cards.map(c => [c.label, c.value]));
  assert.equal(byLabel["前月繰越"], "¥144,000");
  const missing = (await runPlugin(notes, "2026-08")).summary();
  assert.deepEqual(missing.cards, []);
  assert.match(missing.paragraphs[0], /01-MonthlyNote\/2026\/2026-08.*見つかりません/);
});

test("inline fields and list items are parsed the way the entry forms write them", () => {
  const items = A.listItems("# x\n- [date:: 2026-12-01] [cat:: 食費] [pay:: 現金] [expense:: 800] [memo:: a b]\n  - [income:: 5] [cat:: 返金]\ntext [expense:: 9]\n* [expense:: 7] [cat:: 交通]\n1. [expense:: 6]\n");
  assert.deepEqual(items.map(i => i.fields.expense ?? i.fields.income), ["800", "5", "7", "6"]);
  assert.equal(items[0].fields.memo, "a b");
  assert.equal(A.shiftMonth("2026-12", 1), "2027-01");
  assert.equal(A.shiftMonth("2026-01", -1), "2025-12");
  assert.equal(A.shiftMonth("2026-03", -14), "2025-01");
});
