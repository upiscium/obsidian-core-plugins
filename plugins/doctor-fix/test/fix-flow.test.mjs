// Startup auto-fix, manual fix and undo: only planned relation fields are written, nothing is
// overwritten if it changed, every applied fix is logged and can be undone.
import assert from "node:assert/strict";
import test from "node:test";
import { runAuto, runManual, undoLast, AUTO_LIMIT } from "../../../.test-build/doctor-fix-flow.mjs";

const fileOf = p => ({ path: p, basename: p.split("/").pop().replace(/\.md$/, ""), extension: "md" });
const baseVault = () => ({
  "03-Workspace/Research/Research.md": { type: "workspace", uid: "w1", lifecycle: "active", title: "Research" },
  "10-Project/Alpha/Alpha.md": { type: "project", uid: "p1", status: "running", workspace: "Research", title: "Alpha" },
  "10-Project/Alpha/Memo.md": { type: "project-note", lifecycle: "active", aliases: [], tags: [], keep: "me" },
  "02-Task/T1.md": { type: "task", status: "todo", project: "Alpha", title: "T1" },
  "02-Task/Fine.md": { type: "task", status: "todo", workspace: "[[03-Workspace/Research/Research|Research]]", project: "[[10-Project/Alpha/Alpha|Alpha]]" },
  "Dashboard.md": {}
});

function environment({ vault = baseVault(), failUpdate = [], answers = [], mutateOnUpdate } = {}) {
  const files = Object.keys(vault).map(fileOf);
  const byPath = new Map(files.map(f => [f.path, f]));
  const store = structuredClone(vault);
  const log = { notices: [], writes: [], saved: 0 };
  let saved = { batches: [] };
  let updateCalls = 0;
  const queue = [...answers];
  let clock = 0;
  const deps = {
    markdownFiles: () => files,
    frontmatter: f => store[f.path],
    parentPath: f => f.path.split("/").slice(0, -1).join("/"),
    fileByPath: p => byPath.get(p) ?? null,
    makeLink: (target, _s, alias) => `[[${target.path.replace(/\.md$/, "")}|${alias}]]`,
    update: async (file, mutate) => {
      updateCalls += 1;
      if (failUpdate.includes(updateCalls)) throw new Error("secret failure");
      mutateOnUpdate?.(store, file, updateCalls);
      log.writes.push(file.path);
      mutate(store[file.path]);
    },
    loadLog: async () => structuredClone(saved),
    saveLog: async l => { saved = structuredClone(l); log.saved += 1; },
    now: () => `t${++clock}`,
    notify: m => log.notices.push(m),
    choose: async (_p, labels, values) => { const a = queue.shift(); return a === null || a === undefined ? null : values[a] ?? null; }
  };
  return { deps, store, log, get saved() { return saved; } };
}

test("startup auto-fix repairs only unambiguous relation fields and keeps everything else", async () => {
  const env = environment();
  const result = await runAuto(env.deps);
  assert.equal(result.status, "applied");
  assert.equal(result.applied, 5);
  assert.equal(env.store["10-Project/Alpha/Alpha.md"].workspace, "[[03-Workspace/Research/Research|Research]]");
  assert.equal(env.store["02-Task/T1.md"].project, "[[10-Project/Alpha/Alpha|Alpha]]");
  assert.equal(env.store["02-Task/T1.md"].workspace, "[[03-Workspace/Research/Research|Research]]");
  assert.equal(env.store["10-Project/Alpha/Memo.md"].project, "[[10-Project/Alpha/Alpha|Alpha]]");
  assert.equal(env.store["10-Project/Alpha/Memo.md"].keep, "me");
  assert.equal(env.store["10-Project/Alpha/Memo.md"].workspace, "[[03-Workspace/Research/Research|Research]]");
  assert.deepEqual(env.store["02-Task/Fine.md"], baseVault()["02-Task/Fine.md"]);
  assert.equal(env.log.notices.length, 1);
  assert.match(env.log.notices[0], /5件を修正しました/);
  assert.equal(env.saved.batches.length, 1);
  assert.equal(env.saved.batches[0].source, "startup");
});

test("a Vault with nothing to fix is left alone, silently, and a second run changes nothing", async () => {
  const clean = environment({ vault: { "Dashboard.md": {} } });
  assert.deepEqual(await runAuto(clean.deps), { status: "clean" });
  assert.deepEqual([clean.log.notices.length, clean.log.writes.length, clean.log.saved], [0, 0, 0]);

  const env = environment();
  await runAuto(env.deps);
  const writes = env.log.writes.length;
  assert.deepEqual(await runAuto(env.deps), { status: "clean" });
  assert.equal(env.log.writes.length, writes); // idempotent: the same fixes are not planned again
});

test("a value changed after planning is skipped, never overwritten", async () => {
  const env = environment({ mutateOnUpdate: (store, file) => { if (file.path === "02-Task/T1.md") store[file.path].project = "[[Beta]]"; } });
  const result = await runAuto(env.deps);
  assert.ok(result.stale >= 1);
  assert.equal(env.store["02-Task/T1.md"].project, "[[Beta]]");
});

test("failures are counted without leaking details, and the other fixes still apply", async () => {
  const env = environment({ failUpdate: [1] });
  const result = await runAuto(env.deps);
  assert.equal(result.errors.length, 1);
  assert.equal(result.applied, 4);
  assert.doesNotMatch(env.log.notices.join(" "), /secret failure/);
});

test("too many candidates are not applied automatically", async () => {
  const vault = { "03-Workspace/R/R.md": { type: "workspace", uid: "w", lifecycle: "active", title: "R" }, "Dashboard.md": {} };
  for (let i = 0; i <= AUTO_LIMIT; i++) vault[`02-Task/T${i}.md`] = { type: "task", status: "todo", workspace: "R" };
  const env = environment({ vault });
  const result = await runAuto(env.deps);
  assert.equal(result.status, "too-many");
  assert.equal(env.log.writes.length, 0);
  assert.match(env.log.notices[0], /自動では適用しませんでした/);
});

test("undo restores the replaced values, removes fields that did not exist, and skips values changed since", async () => {
  const env = environment();
  const before = structuredClone(env.store);
  await runAuto(env.deps);
  env.store["02-Task/T1.md"].workspace = "[[Mine]]";      // changed again by the user
  const result = await undoLast(env.deps);
  assert.equal(result.status, "undone");
  assert.equal(env.store["02-Task/T1.md"].workspace, "[[Mine]]");
  assert.equal(env.store["02-Task/T1.md"].project, "Alpha");
  assert.equal(env.store["10-Project/Alpha/Alpha.md"].workspace, "Research");
  assert.ok(!("project" in env.store["10-Project/Alpha/Memo.md"]));  // the field did not exist before
  assert.deepEqual(env.store["10-Project/Alpha/Memo.md"], before["10-Project/Alpha/Memo.md"]);
  assert.equal(env.saved.batches.length, 0);
  assert.equal((await undoLast(env.deps)).status, "nothing");
});

test("manual run previews every fix, asks, and logs what it applied", async () => {
  const env = environment({ answers: [0, 0] });          // "apply all", then "apply"
  const result = await runManual(env.deps);
  assert.equal(result.applied, 5);
  assert.equal(env.saved.batches[0].source, "manual");
  const cancelled = environment({ answers: [null] });
  assert.equal((await runManual(cancelled.deps)).cancelled, true);
  assert.equal(cancelled.log.writes.length, 0);
  const declined = environment({ answers: [0, 1] });
  assert.equal((await runManual(declined.deps)).cancelled, true);
  assert.equal(declined.log.writes.length, 0);
  const one = environment({ answers: [1, 0] });          // a single fix
  assert.equal((await runManual(one.deps)).applied, 1);
});

test("the log is bounded", async () => {
  const env = environment();
  for (let i = 0; i < 30; i++) { // alternate: break one field, auto-fix it again
    env.store["02-Task/T1.md"].project = "Alpha"; env.store["02-Task/T1.md"].workspace = null;
    await runAuto(env.deps);
  }
  assert.ok(env.saved.batches.length <= 20);
});
