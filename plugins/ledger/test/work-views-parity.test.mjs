// Work views: the plugin must build the same element trees as the Dataview views it replaces
// (daily_work.js, monthly_work.js, work_summary.js) in every situation.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";
import { El, dump } from "./fake-dom.mjs";
import * as A from "../../../.test-build/shared-ledger-aggregate.mjs";
import { renderWorkDaily, renderWorkMonthly, renderWorkSummary } from "../../../.test-build/ledger-work-views.mjs";

const require = createRequire(import.meta.url);
const realMoment = require("moment");
const NOW = "2026-12-07";
const moment = (...args) => args.length === 0 ? realMoment(NOW) : realMoment(...args);
const read = n => fs.readFileSync(path.join(import.meta.dirname, "legacy", "finance", n), "utf8");
const libs = {
  "98-System/05-lib/shared/view_utils.js": read("view_utils.js"),
  "98-System/05-lib/work/work_time_utils.js": read("work_time_utils.js")
};
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

const dvValue = (key, raw) => {
  if (key === "date" && /^\d{4}-\d{2}-\d{2}/.test(raw)) return { toFormat: () => raw.slice(0, 10), toString: () => raw };
  if (/^[-+]?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  return raw;
};
const dvLists = items => items.map(({ fields }) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, dvValue(k, v)])));
const w = (date, workplace, min) => `- ${date ? `[date:: ${date}] ` : ""}${workplace !== null ? `[workplace:: ${workplace}] ` : ""}[work_min:: ${min}]`;

const notes = {
  "2026-11": ["# 今月の勤務", w("2026-11-05", "Lab", 450), w("2026-11-06", "Cafe", 120)].join("\n"),
  "2026-12": ["# 今月の勤務",
    w("2026-12-01", "Lab", 450), w("2026-12-01", "Lab", 30), w("2026-12-01", "Cafe", 120), w("2026-12-02", "Cafe", 60), w("2026-12-03", "Lab", 90),
    w("2026-12-03", null, 15), w("2026-12-04T09:00", "Lab", 60), w("2026-12-05", "Lab", 7.5), w("2026-12-05", "Lab", 0), w("2026-12-05", "Lab", "abc"),
    w("2026-12-05", "Lab", -3), w("2026-11-30", "Lab", 500), w("2027-01-01", "Lab", 500), w("", "Lab", 60), "```", w("2026-12-09", "Lab", 999), "```", "text"].join("\n"),
  "2027-01": "# 今月の勤務\n",
  "2027-02": "# 今月の勤務\n" + w("2027-02-03", "Lab", 60)
};

function legacyEnv(current, pages) {
  const container = new El("div");
  const dv = {
    container, io: { load: async p => libs[p] },
    current: () => current,
    page: p => pages.find(x => x.file.path === p + ".md") ?? null
  };
  return { dv, container };
}
const pageOf = (month, text) => ({ file: { name: month, path: `01-MonthlyNote/${month.slice(0, 4)}/${month}.md`, lists: dvLists(A.listItems(text)) } });
const pages = Object.entries(notes).map(([m, t]) => pageOf(m, t));
const deps = { monthItems: async month => notes[month] === undefined ? null : A.listItems(notes[month]) };
async function runLegacy(file, current) {
  const { dv, container } = legacyEnv(current, pages);
  await new AsyncFunction("dv", "moment", read(file))(dv, moment);
  return container;
}

test("the daily work view builds the same tree as daily_work.js", async () => {
  let withHours = 0, merged = 0;
  for (const date of ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-09", "2026-11-05", "2027-01-01", "2027-01-15", "2025-05-05"]) {
    const legacy = await runLegacy("daily_work.js", { file: { name: date }, target_date: date });
    const mine = new El("div");
    await renderWorkDaily(mine, deps, date);
    assert.deepEqual(dump(mine), dump(legacy), date);
    if (legacy.find("work-time-total").length) withHours += 1;
    if (legacy.find("work-time-record-count").length) merged += 1;
  }
  assert.ok(withHours >= 4 && merged >= 1);
});

test("the monthly work view builds the same tree as monthly_work.js", async () => {
  for (const month of ["2026-11", "2026-12", "2027-01", "2027-02"]) {
    const page = pages.find(p => p.file.name === month);
    const legacy = await runLegacy("monthly_work.js", page);
    const mine = new El("div");
    await renderWorkMonthly(mine, deps, month);
    assert.deepEqual(dump(mine), dump(legacy), month);
  }
});

test("the work summary builds the same tree as work_summary.js, inside a Monthly Note and on a Dashboard", async () => {
  for (const month of ["2026-11", "2026-12", "2027-01", "2027-02"]) {
    const page = pages.find(p => p.file.name === month);
    const legacy = await runLegacy("work_summary.js", page);
    const mine = new El("div");
    await renderWorkSummary(mine, deps, month, true);
    assert.deepEqual(dump(mine), dump(legacy), `monthly ${month}`);
  }
  // On a Dashboard the view shows "this month" (2026-12 in the test clock)
  const legacyDash = await runLegacy("work_summary.js", { file: { name: "Dashboard" } });
  const mine = new El("div");
  await renderWorkSummary(mine, deps, "2026-12", false);
  assert.deepEqual(dump(mine), dump(legacyDash));
  // ... and when this month has no Monthly Note
  const emptyPages = pages.filter(p => p.file.name !== "2026-12");
  const env = legacyEnv({ file: { name: "Dashboard" } }, emptyPages);
  await new AsyncFunction("dv", "moment", read("work_summary.js"))(env.dv, moment);
  const none = new El("div");
  await renderWorkSummary(none, { monthItems: async () => null }, "2026-12", false);
  assert.deepEqual(dump(none), dump(env.container));
});

test("the figures: hours merge per date and Workplace, undated and invalid records are not counted", async () => {
  const mine = new El("div");
  await renderWorkMonthly(mine, deps, "2026-12");
  const rows = mine.find("work-time-table")[0].children[1].children.map(tr => tr.children.map(td => td.text));
  assert.deepEqual(rows, [
    ["2026-12-01", "Cafe", "2h"], ["2026-12-01", "Lab", "8h"], ["2026-12-02", "Cafe", "1h"],
    ["2026-12-03", "Lab", "1h 30m"], ["2026-12-03", "未指定", "15m"], ["2026-12-04", "Lab", "1h"]
  ]);
});
