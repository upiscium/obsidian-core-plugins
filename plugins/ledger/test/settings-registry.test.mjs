import assert from "node:assert/strict";
import test from "node:test";
import * as S from "../../../.test-build/shared-ledger-settings.mjs";

function makeVault({ files = {}, folders = [], failProcess = false } = {}) {
  const entries = new Map(Object.entries(files).map(([p, content]) => [p, { path: p, extension: p.split(".").pop(), content }]));
  const dirs = new Set(folders);
  return {
    entries,
    vault: {
      getFileByPath: p => entries.get(p) ?? null,
      getAbstractFileByPath: p => entries.get(p) ?? (dirs.has(p) ? { path: p } : null),
      read: async f => f.content,
      process: async (f, fn) => { if (failProcess) throw new Error("x"); f.content = fn(f.content); },
      create: async (p, c) => { if (entries.has(p)) throw new Error("exists"); entries.set(p, { path: p, extension: p.split(".").pop(), content: c }); },
      createFolder: async p => { if (dirs.has(p)) throw new Error("exists"); dirs.add(p); }
    }
  };
}

test("defaults reproduce the values hard-coded in the Dataview views", () => {
  const d = S.defaultSettings();
  assert.equal(d.monthly_budget, 82800);
  assert.equal(d.danger_margin, 5000);
  assert.equal(d.initial_balance, 0);
  assert.equal(d.expense_categories.length, 16);
  assert.deepEqual(S.parseSettings(S.serializeSettings(d)), d);
});

test("a missing file means defaults and is not created by reading", async () => {
  const env = makeVault();
  assert.deepEqual(await S.readSettings(env.vault), { settings: S.defaultSettings(), exists: false });
  assert.equal(env.entries.size, 0);
});

test("saving creates the folders and file, then replaces the content", async () => {
  const env = makeVault({ folders: ["96-Global"] });
  const next = { ...S.defaultSettings(), monthly_budget: 100000, initial_balance: -2500, expense_categories: ["食費", "交通"] };
  await S.saveSettings(env.vault, next);
  assert.deepEqual((await S.readSettings(env.vault)).settings, next);
  await S.saveSettings(env.vault, { ...next, danger_margin: 1 });
  assert.equal((await S.readSettings(env.vault)).settings.danger_margin, 1);
});

test("corrupt, unknown or unsafe content is rejected and never overwritten", async () => {
  const path = S.SETTINGS_PATH;
  const good = JSON.parse(S.serializeSettings(S.defaultSettings()));
  const bad = [
    "{nope", "", JSON.stringify({ ...good, schema_version: 2 }), JSON.stringify({ ...good, extra: 1 }),
    JSON.stringify({ ...good, monthly_budget: -1 }), JSON.stringify({ ...good, monthly_budget: "100" }), JSON.stringify({ ...good, expense_categories: [] }),
    JSON.stringify({ ...good, expense_categories: ["a", "a"] }), JSON.stringify({ ...good, payment_methods: ["[x]"] }), JSON.stringify({ ...good, income_categories: [" a"] }),
    JSON.stringify((({ danger_margin, ...rest }) => rest)(good))
  ];
  for (const content of bad) {
    const env = makeVault({ files: { [path]: content } });
    await assert.rejects(() => S.readSettings(env.vault));
    await assert.rejects(() => S.saveSettings(env.vault, S.defaultSettings()));
    assert.equal(env.entries.get(path).content, content);
  }
  const folderInTheWay = makeVault({ folders: [path] });
  await assert.rejects(() => S.readSettings(folderInTheWay.vault), /通常のJSONファイル/);
});

test("sanitizing turns user input into valid settings", () => {
  const s = S.sanitizeSettings({ expense_categories: ["食費", " 食費 ", "[x]", "", "交通\n"], payment_methods: [], monthly_budget: "100,000円", danger_margin: "-5", initial_balance: "¥ -2,500" });
  assert.deepEqual(s.expense_categories, ["食費", "［x］", "交通"]);   // brackets become full-width, never dropped silently
  assert.deepEqual(s.payment_methods, S.defaultSettings().payment_methods);
  assert.equal(s.monthly_budget, 100000);
  assert.equal(s.danger_margin, 5000);          // negative: keeps the previous value
  assert.equal(s.initial_balance, -2500);
  assert.deepEqual(S.parseSettings(S.serializeSettings(s)), s);
});
