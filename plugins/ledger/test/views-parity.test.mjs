// Daily, per-day and Dashboard views: the plugin must build exactly the element tree of the Dataview
// views it replaces (budget_visualiser has its own test), for every month / date.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";
import { El, dump } from "./fake-dom.mjs";
import * as A from "../../../.test-build/shared-ledger-aggregate.mjs";
import { renderDaily, renderDashboard, renderPerDay } from "../../../.test-build/ledger-views.mjs";
import { defaultSettings } from "../../../.test-build/shared-ledger-settings.mjs";

const require = createRequire(import.meta.url);
const realMoment = require("moment");
const NOW = "2026-12-07";
const moment = (...args) => args.length === 0 ? realMoment(NOW) : realMoment(...args);
const read = n => fs.readFileSync(path.join(import.meta.dirname, "legacy", "finance", n), "utf8");
const libs = { "98-System/05-lib/shared/view_utils.js": read("view_utils.js"), "98-System/05-lib/finance/finance_view_utils.js": read("finance_view_utils.js") };
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

const e = (date, cat, amount, kind = "expense") => `- [date:: ${date}] [cat:: ${cat}] ${kind === "expense" ? "[pay:: 現金] " : ""}[${kind}:: ${amount}] [memo:: x]`;
const notes = {
  "2026-10": `# 今月の支出\n${e("2026-10-02", "食費", 800)}\n${e("2026-10-03", "", 100)}\n\n# 今月の収入\n${e("2026-10-01", "アルバイト", 20000, "income")}\n`,
  "2026-11": `# 今月の支出\n${e("2026-11-05", "交通", 460)}\n# 今月の収入\n${e("2026-11-01", "奨学金", 88000, "income")}\n`,
  "2026-12": [`# 今月の支出`,
    e("2026-12-01", "食費", 30000), e("2026-12-01", "娯楽", 4500), e("2026-12-01", "食費", "1,200円"), e("2026-12-02", "固定費", 45000),
    e("2026-12-03", "娯楽", 9000), e("2026-12-03", "", 500.5), e("2026-12-03", "交通", 80), e("2026-12-03", "食費", 20),
    "- [date:: 2026-12-04] [expense:: abc] [cat:: 食費]", "- [expense:: 100] [cat:: 食費]", "- [date:: 2026-12-04] [expense:: 0] [cat:: 食費]", "- [date:: 2026-12-04] [expense:: -5] [cat:: 食費]",
    "", "# 今月の収入", e("2026-12-01", "アルバイト", 100000, "income"), "```", e("2026-12-09", "食費", 99999), "```", ""].join("\n"),
  "2027-01": `# 今月の支出\n# 今月の収入\n`
};
const pagesFor = contents => Object.entries(contents).map(([month, text]) => ({
  file: { name: month, path: `01-MonthlyNote/${month.slice(0, 4)}/${month}.md`, lists: A.listItems(text).map(i => i.fields) }
}));

function legacyDv(contents, current) {
  const pages = pagesFor(contents);
  const container = new El("div");
  const dv = {
    container, io: { load: async p => libs[p] }, current: () => current,
    pages: () => ({ where: fn => ({ array: () => pages.filter(fn) }) }),
    page: p => pages.find(x => x.file.path === p.replace(/\.md$/, "") + ".md") ?? null
  };
  return { dv, container };
}
async function runLegacy(file, contents, current) {
  const { dv, container } = legacyDv(contents, current);
  await new AsyncFunction("dv", "moment", read(file))(dv, moment);
  return container;
}

const deps = (contents, settings = defaultSettings()) => {
  const months = Object.entries(contents).map(([month, text]) => ({ month, items: A.listItems(text), aggregate: A.aggregate(A.listItems(text)) }));
  return {
    monthItems: async month => months.find(m => m.month === month)?.items ?? null,
    loadMonths: async () => months.map(({ month, aggregate }) => ({ month, aggregate })),
    settings: async () => settings
  };
};

test("the daily view builds the same tree as daily_budget.js", async () => {
  let withRows = 0;
  for (const date of ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-09", "2026-12-31", "2026-11-05", "2026-10-02", "2026-09-01", "2027-01-15", "2027-02-01"]) {
    const legacy = await runLegacy("daily_budget.js", notes, { file: { name: date }, target_date: date });
    const parent = new El("div");
    await renderDaily(parent, deps(notes), date);
    assert.deepEqual(dump(parent), dump(legacy), date);
    if (legacy.find("household-stacked-list-row").length > 0) withRows += 1;
  }
  assert.ok(withRows >= 4);
});

test("the per-day view builds the same tree as per_day_budget.js", async () => {
  let withDays = 0;
  for (const month of ["2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02"]) {
    const legacy = await runLegacy("per_day_budget.js", notes, { file: { name: month }, target_month: month });
    const parent = new El("div");
    await renderPerDay(parent, deps(notes), month);
    assert.deepEqual(dump(parent), dump(legacy), month);
    if (legacy.find("household-per-day-item").length > 0) withDays += 1;
  }
  assert.ok(withDays >= 3);
});

test("the Dashboard cards build the same tree as dashboard_finance_summary.js", async () => {
  for (const current of [notes, { ...notes, "2026-12": undefined }, { "2026-11": notes["2026-11"] }, {}]) {
    const contents = Object.fromEntries(Object.entries(current).filter(([, v]) => v !== undefined));
    const legacy = await runLegacy("dashboard_finance_summary.js", contents, { file: { name: "Dashboard" } });
    const parent = new El("div");
    await renderDashboard(parent, deps(contents), "2026-12");
    assert.deepEqual(dump(parent), dump(legacy), Object.keys(contents).join(","));
  }
});

test("the initial balance setting reaches the Dashboard", async () => {
  const parent = new El("div");
  await renderDashboard(parent, deps(notes, { ...defaultSettings(), initial_balance: 5000 }), "2026-12");
  const values = parent.find("household-summary-value").map(v => v.text);
  // the month summary counts every record with an amount, dated or not (as the Dataview view does), so the undated 100 yen is included
  assert.equal(values[3], "¥" + (5000 + 20000 - 900 + 88000 - 460 + 100000 - 90400.5).toLocaleString());
});

test("per-day arithmetic: a day's bar is relative to the busiest day, segments to the day", () => {
  const data = A.perDayExpenses(A.listItems(notes["2026-12"]), "2026-12");
  assert.deepEqual(data.days.map(d => d.date), ["2026-12-01", "2026-12-02", "2026-12-03"]);
  assert.equal(data.maxDailyTotal, 45000);
  assert.equal(data.monthTotal, 90300.5);
  assert.equal(A.perDayExpenses(null, "2026-12").pageExists, false);
});
