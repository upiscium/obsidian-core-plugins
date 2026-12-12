// The Subscription table must show what subscription_table.js showed: label, state, amount (JPY / USD with the yen ceiling), cycle, start, category, order.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { subscriptionTable } from "../../../.test-build/views-subscription.mjs";

const read = n => fs.readFileSync(path.join(import.meta.dirname, "legacy", n), "utf8");
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
class Arr extends Array {}
const page = (name, fm) => ({ type: "subscription", name, ...fm, file: { path: `96-Global/00-subscription/${name}.md`, name, basename: name, folder: "96-Global/00-subscription", mtime: 0, ctime: 0, mday: "" } });
const pages = [
  page("Netflix", { enabled: true, amount: 1490, currency: "JPY", cycle: "monthly", start: "2025-01-05", category: "娯楽" }),
  page("Cloud", { enabled: true, amount: "12,000", cycle: "yearly", payment_month: 4, start: "2024-04-01", category: "仕事" }),
  page("Music", { enabled: true, amount: 9.99, currency: "usd", exchange_rate_mode: "manual", exchange_rate_jpy_per_usd: 150.5, cycle: "interval", interval_months: 3, start: "2025-03-01" }),
  page("Auto USD", { enabled: true, amount: 5, currency: "USD", exchange_rate_mode: "auto", cycle: "monthly" }),
  page("No rate", { enabled: false, amount: 5, currency: "USD", cycle: "monthly", start: "2023-02-02", category: "x" }),
  page("Bad amount", { enabled: true, amount: "abc", cycle: "monthly" }),
  page("No amount", { enabled: true, currency: "JPY", cycle: "weekly" }),
  page("Three decimals", { enabled: true, amount: 1.005, currency: "USD", cycle: "monthly" }),
  page("Euro", { enabled: false, amount: 3, currency: "EUR", cycle: "monthly" }),
  page("Negative", { enabled: true, amount: -1, cycle: "monthly" }),
  page("Exact cents", { enabled: true, amount: 0.07, currency: "USD", exchange_rate_jpy_per_usd: "1e2", cycle: "monthly" }),
  { type: "note", name: "Not a subscription", file: { path: "96-Global/00-subscription/n.md", name: "n", basename: "n", folder: "x", mtime: 0, ctime: 0, mday: "" } },
  { ...page("Elsewhere", { enabled: true, amount: 1 }), file: { path: "99/Elsewhere.md", name: "Elsewhere", basename: "Elsewhere", folder: "99", mtime: 0, ctime: 0, mday: "" } }
];
const cmp = (a, b) => (a == null ? (b == null ? 0 : -1) : b == null ? 1 : a === b ? 0 : a < b ? -1 : 1);

async function legacy(list) {
  const calls = [];
  const dv = { io: { load: async p => read("subscription_view_utils.js") },
    pages: () => Arr.from(list.filter(p => p.file.path.startsWith("96-Global/00-subscription/"))),
    compare: cmp, fileLink: (p, _e, display) => ({ link: { path: p, label: display } }), table: (headers, rows) => calls.push({ kind: "table", headers, rows }) };
  await new AsyncFunction("dv", read("subscription_table.js"))(dv);
  const norm = v => (v === undefined || v === null ? "" : v);
  return { ...calls[0], rows: calls[0].rows.map(r => r.map(norm)) };
}

test("subscription table matches the Dataview view", async () => {
  const mine = subscriptionTable(pages);
  assert.deepEqual(mine, await legacy(pages));
  assert.equal(mine.rows.length, 11);
  assert.deepEqual(mine.rows.map(r => r[1]).slice(0, 9).every(s => s === "🟢 有効"), true);   // enabled ones first
  assert.equal(mine.rows[mine.rows.length - 1][1], "⚪ 終了");
});
test("amounts: yen ceiling, invalid values, currency", () => {
  const amounts = Object.fromEntries(subscriptionTable(pages).rows.map(r => [r[0].link.label, r[2]]));
  assert.equal(amounts.Music, "$9.99（約¥1,504）");
  assert.equal(amounts["Exact cents"], "$0.07（約¥7）");
  assert.equal(amounts["Three decimals"], "金額不正");
  assert.equal(amounts.Euro, "通貨不正");
  assert.equal(amounts["No rate"], "$5.00（円換算レート未設定）");
});
