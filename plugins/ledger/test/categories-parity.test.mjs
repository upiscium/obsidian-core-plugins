// Category detail: the expense view must build the same element tree as categorized_expense_visualiser.js
// (also after every filter choice); the income view must show the same numbers as categorized_income_visualiser.js.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { El, dump } from "./fake-dom.mjs";
import * as A from "../../../.test-build/shared-ledger-aggregate.mjs";
import { renderExpenseDetail, renderIncomeDetail } from "../../../.test-build/ledger-categories.mjs";

const read = n => fs.readFileSync(path.join(import.meta.dirname, "legacy", "finance", n), "utf8");
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

// Dataview-like value parsing and DataArray, so the legacy scripts run as they do in Obsidian.
class DataArray {
  constructor(items) { this.items = items; }
  where(fn) { return new DataArray(this.items.filter(fn)); }
  map(fn) { return new DataArray(this.items.map(fn)); }
  array() { return [...this.items]; }
}
const dvValue = (key, raw) => {
  if (key === "date" && /^\d{4}-\d{2}-\d{2}/.test(raw)) return { toFormat: () => raw.slice(0, 10), toString: () => raw };
  if (/^[-+]?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  return raw;
};
const dvLists = items => new DataArray(items.map(({ fields }) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, dvValue(k, v)]))));

const line = (kind, date, cat, amount, memo = "") => `- ${date ? `[date:: ${date}] ` : ""}${cat !== null ? `[cat:: ${cat}] ` : ""}[${kind}:: ${amount}]${memo ? ` [memo:: ${memo}]` : ""}`;
const variants = {
  normal: ["# x", line("expense", "2026-12-01", "食費", 800, "昼"), line("expense", "2026-12-03", "食費", 1200), line("expense", "2026-12-02", "交通", 460, "電車"), line("expense", "2026-12-05", "娯楽", 9000),
    line("expense", "2026-12-04", "固定費", 45000, "家賃"), line("income", "2026-12-01", "アルバイト", 100000), line("income", "2026-12-02", "返金", 1500, "x"), line("income", "2026-12-03", "アルバイト", 20000)],
  messy: ["# x", line("expense", "2026-12-01", "食費", "3,400円"), line("expense", "2026-12-02", "食費", "abc"), line("expense", "2026-12-02", "食費", "0"), line("expense", "2026-12-03", "", 100),
    line("expense", "", "食費", 100), line("expense", "2026-12-04T09:30", "あ", 50), line("expense", "2026-12-04", "い", 12.5), line("expense", "2026-12-04", "あ", 1e3),
    line("income", "2026-12-04", "返金", "¥ 1 500"), line("income", "2026-12-04", "返金", 0), line("income", "2026-12-04", "売却", 77, "z")],
  none: ["# x", "text only"],
  expenseOnly: [line("expense", "2026-12-01", "食費", 1)],
  incomeOnly: [line("income", "2026-12-01", "返金", 1)]
};

async function legacyExpense(items) {
  const container = new El("div");
  const dv = { current: () => ({ file: { lists: dvLists(items) } }), container, paragraph: () => {} };
  await new AsyncFunction("dv", read("categorized_expense_visualiser.js"))(dv);
  return container;
}

test("the expense detail view builds the same tree as the Dataview view, for every filter choice", async () => {
  let filtered = 0;
  for (const [name, lines] of Object.entries(variants)) {
    const items = A.listItems(lines.join("\n"));
    const legacy = await legacyExpense(items);
    const mine = new El("div");
    renderExpenseDetail(mine, items);
    assert.deepEqual(dump(mine), dump(legacy), `${name}: initial`);
    const select = legacy.find("monthly-expense-filter-control")[0]?.children[1];
    const mySelect = mine.find("monthly-expense-filter-control")[0]?.children[1];
    if (!select) continue;
    for (const option of select.children.map(o => o.value)) {
      select.value = option; select.fire("change");
      mySelect.value = option; mySelect.fire("change");
      assert.deepEqual(dump(mine), dump(legacy), `${name}: ${option}`);
      filtered += 1;
    }
  }
  assert.ok(filtered >= 6);
});

test("the income detail view shows the same figures as the Dataview view", async () => {
  for (const [name, lines] of Object.entries(variants)) {
    const items = A.listItems(lines.join("\n"));
    const calls = [];
    const dv = { current: () => ({ file: { lists: dvLists(items) } }),
      paragraph: t => calls.push(["p", t]), table: (h, r) => calls.push(["table", h, r.map(row => row.map(String))]), header: (n, t) => calls.push(["h", n, t]) };
    await new AsyncFunction("dv", read("categorized_income_visualiser.js"))(dv);

    const mine = new El("div");
    renderIncomeDetail(mine, items);
    const got = [];
    for (const child of mine.children) {
      if (child.tag === "p") got.push(["p", child.children.length ? `**${child.children[0].text}**${child.children[1].text}` : child.text]);
      else if (child.tag === "h3") got.push(["h", 3, child.text]);
      else if (child.tag === "table") got.push(["table", child.children[0].children[0].children.map(th => th.text), child.children[1].children.map(tr => tr.children.map(td => td.text))]);
    }
    assert.deepEqual(got, calls, name);
  }
});

test("zero amounts are skipped like Dataview's falsy 0, and times are cut from dates", () => {
  const items = A.listItems("- [date:: 2026-12-01T10:00] [cat:: a] [expense:: 5]\n- [date:: 2026-12-01] [cat:: a] [expense:: 0]\n- [date:: 2026-12-01] [cat:: a] [expense:: 0.0]\n");
  assert.deepEqual(A.detailItems(items, "expense"), [{ date: "2026-12-01", amount: 5, cat: "a", memo: "" }]);
});
