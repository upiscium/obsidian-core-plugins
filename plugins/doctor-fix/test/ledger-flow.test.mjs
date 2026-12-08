// Ledger line fixes through the Doctor Fix flows: startup run, manual run, undo, conflicts and the setting.
import assert from "node:assert/strict";
import test from "node:test";
import { runAuto, runManual, undoLast } from "../../../.test-build/doctor-fix-flow.mjs";

const P1 = "01-MonthlyNote/2026/2026-12.md", P2 = "01-MonthlyNote/2026/2026-11.md";
const fileOf = p => ({ path: p, basename: p.split("/").pop().replace(/\.md$/, ""), extension: "md" });
const notes = () => ({
  [P1]: "# 今月の支出\n- [date:: 2026/12/1] [cat:: 食費] [pay:: 現金] [expense:: 3,400円]\n- [date:: 2026-12-02] [cat:: 食費] [expense:: 800]\n- [date:: 2026-12-03] [cat:: 食費] [expense:: ¥ 1 500]\n",
  [P2]: "# 今月の支出\r\n- [date:: 2026.11.5] [cat:: 交通] [expense:: 460]\r\n",
  "Dashboard.md": ""
});

function environment({ texts = notes(), failProcess = [], answers = [], changeDuring } = {}) {
  const files = Object.keys(texts).map(fileOf);
  const store = { ...texts };
  let saved = { batches: [] };
  const log = { notices: [], processed: [] };
  const queue = [...answers];
  let calls = 0, clock = 0;
  const deps = {
    markdownFiles: () => files, frontmatter: () => ({}), parentPath: () => null, fileByPath: p => files.find(f => f.path === p) ?? null,
    makeLink: () => "[[x]]", update: async () => {},
    monthlyNotePaths: () => files.map(f => f.path).filter(p => p.startsWith("01-MonthlyNote/")),
    readText: async p => store[p],
    processText: async (p, fn) => {
      calls += 1;
      if (failProcess.includes(calls)) throw new Error("secret failure");
      changeDuring?.(store, calls);
      store[p] = fn(store[p]);
      log.processed.push(p);
    },
    loadLog: async () => structuredClone(saved), saveLog: async l => { saved = structuredClone(l); },
    now: () => `t${++clock}`, notify: m => log.notices.push(m),
    choose: async (_p, _l, values) => { const a = queue.shift(); return a === null || a === undefined ? null : values[a] ?? null; }
  };
  return { deps, store, log, get saved() { return saved; } };
}

test("startup run fixes amounts and dates in the Monthly Notes, one write per note, and logs the exact lines", async () => {
  const env = environment();
  const result = await runAuto(env.deps, { ledgerLines: true });
  assert.equal(result.applied, 3);
  assert.deepEqual(env.log.processed, [P1, P2]);
  assert.equal(env.store[P1], "# 今月の支出\n- [date:: 2026-12-01] [cat:: 食費] [pay:: 現金] [expense:: 3400]\n- [date:: 2026-12-02] [cat:: 食費] [expense:: 800]\n- [date:: 2026-12-03] [cat:: 食費] [expense:: 1500]\n");
  assert.equal(env.store[P2], "# 今月の支出\r\n- [date:: 2026-11-05] [cat:: 交通] [expense:: 460]\r\n");
  assert.equal(env.saved.batches[0].entries.length, 3);
  assert.deepEqual(env.saved.batches[0].entries.map(e => e.type), ["line", "line", "line"]);
  assert.equal(env.store["Dashboard.md"], "");
  assert.deepEqual(await runAuto(env.deps, { ledgerLines: true }), { status: "clean" });     // idempotent
});

test("the setting switches ledger fixes off, and without the file helpers they are not offered", async () => {
  const off = environment();
  assert.deepEqual(await runAuto(off.deps, { ledgerLines: false }), { status: "clean" });
  assert.deepEqual(off.store, notes());
  const noHelpers = environment();
  delete noHelpers.deps.monthlyNotePaths; delete noHelpers.deps.readText;
  assert.deepEqual(await runAuto(noHelpers.deps, { ledgerLines: true }), { status: "clean" });
});

test("a line edited after planning is skipped, other lines of the same note are still fixed", async () => {
  const env = environment({ changeDuring: (store, call) => { if (call === 1) store[P1] = store[P1].replace("3,400円", "3,500円"); } });
  const result = await runAuto(env.deps, { ledgerLines: true });
  assert.equal(result.stale, 1);
  assert.match(env.store[P1], /\[expense:: 3,500円\]/);       // the user's newer value is untouched
  assert.match(env.store[P1], /\[expense:: 1500\]/);
});

test("a failing write is reported without details and leaves that note unchanged", async () => {
  const env = environment({ failProcess: [1] });
  const result = await runAuto(env.deps, { ledgerLines: true });
  assert.equal(result.errors.length, 1);
  assert.equal(env.store[P1], notes()[P1]);
  assert.equal(result.applied, 1);                              // the other note was fixed
  assert.doesNotMatch(env.log.notices.join(" "), /secret failure/);
});

test("undo restores the lines exactly (keeping line endings) and leaves lines changed since", async () => {
  const env = environment();
  await runAuto(env.deps, { ledgerLines: true });
  env.store[P1] = env.store[P1].replace("[expense:: 1500]", "[expense:: 1600]");     // edited again by the user
  const result = await undoLast(env.deps);
  assert.equal(result.status, "undone");
  assert.equal(env.store[P2], notes()[P2]);
  assert.match(env.store[P1], /\[date:: 2026\/12\/1\].*\[expense:: 3,400円\]/);
  assert.match(env.store[P1], /\[expense:: 1600\]/);
  assert.equal(env.saved.batches.length, 0);
});

test("manual run previews every ledger line before and after, and applies only what is chosen", async () => {
  const env = environment({ answers: [1, 0] });          // the first single fix, then "apply"
  const result = await runManual(env.deps, { ledgerLines: true });
  assert.equal(result.applied, 1);
  assert.equal(env.log.processed.length, 1);
  const cancelled = environment({ answers: [null] });
  assert.equal((await runManual(cancelled.deps, { ledgerLines: true })).cancelled, true);
  assert.deepEqual(cancelled.store, notes());
});
