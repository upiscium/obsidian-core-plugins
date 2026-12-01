// Guards of the dependency commands: only `depends_on` is written, never from a stale choice.
import assert from "node:assert/strict";
import test from "node:test";
import { addChildDependency, addParentDependency, removeDependency } from "../../../.test-build/tasks-dependency.mjs";

const fileOf = p => ({ path: p, basename: p.split("/").pop().replace(/\.md$/, ""), extension: "md" });
const link = p => `[[${p.replace(/\.md$/, "")}|${p.split("/").pop().replace(/\.md$/, "")}]]`;
const task = (extra = {}) => ({ type: "task", status: "todo", ...extra });

function setup({ store, active, pick = 0, duringChoose = null, activeAfter, writeThrows = false }) {
  const files = Object.keys(store).map(fileOf);
  const byPath = new Map(files.map(f => [f.path, f]));
  let current = byPath.get(active);
  const log = { notices: [], writes: [], labels: null };
  const deps = {
    activeFile: () => current,
    markdownFiles: () => files,
    frontmatter: f => store[f.path],
    resolveLink: (lp, source) => {
      const clean = lp.endsWith(".md") ? lp : `${lp}.md`;
      return lp.includes("/") ? files.find(f => f.path === clean) ?? null : files.find(f => f.basename === lp) ?? null;
    },
    makeLink: (target, _s, alias) => `[[${target.path.replace(/\.md$/, "")}|${alias}]]`,
    choose: async (_p, labels, values) => {
      log.labels = labels;
      if (duringChoose) duringChoose(store);
      if (activeAfter) current = byPath.get(activeAfter);
      return pick === null ? null : values[pick] ?? null;
    },
    update: async (f, mutate) => {
      if (writeThrows) throw new Error("disk secret");
      const copy = JSON.parse(JSON.stringify(store[f.path]));
      mutate(copy);
      store[f.path] = copy;
      log.writes.push(f.path);
    },
    notify: m => log.notices.push(m)
  };
  return { deps, log, store };
}

const A = "02-Task/A.md", B = "02-Task/B.md", C = "02-Task/C.md";
const vault = () => ({ [A]: task({ title: "A" }), [B]: task({ title: "B" }), [C]: task({ title: "C" }) });

test("add parent writes only depends_on of the open Task and keeps everything else", async () => {
  const store = vault(); store[A].keep = "me";
  const { deps, log } = setup({ store, active: A, pick: 0 });
  assert.deepEqual(await addParentDependency(deps), { status: "updated" });
  assert.deepEqual(log.writes, [A]);
  assert.equal(store[A].depends_on.length, 1);
  assert.equal(store[A].keep, "me");
  assert.deepEqual(store[B], task({ title: "B" }));
});

test("add child writes the selected Task, not the open one", async () => {
  const store = vault();
  const { deps, log } = setup({ store, active: A, pick: 0 });
  assert.deepEqual(await addChildDependency(deps), { status: "updated" });
  assert.deepEqual(log.writes, ["02-Task/B.md"]);
  assert.equal(store[A].depends_on, undefined);
});

test("cycles are never offered and cancelling writes nothing", async () => {
  const store = vault(); store[B].depends_on = [link(A)];
  const { deps, log } = setup({ store, active: A, pick: null });
  await addParentDependency(deps);
  assert.ok(!log.labels.some(l => l.includes("| B")));
  assert.equal(log.writes.length, 0);
});

test("a dependency added by someone else while choosing is not overwritten", async () => {
  const store = vault();
  const { deps, log } = setup({ store, active: A, pick: 0, duringChoose: s => { s[A].depends_on = [link(C)]; } });
  const result = await addParentDependency(deps);
  assert.equal(result.status, "rejected");
  assert.equal(log.writes.length, 0);
  assert.deepEqual(store[A].depends_on, [link(C)]);
});

test("a choice that became a cycle while choosing is refused", async () => {
  const store = vault();
  const { deps, log } = setup({ store, active: A, pick: 0, duringChoose: s => { s[B].depends_on = [link(A)]; } });
  assert.deepEqual(await addParentDependency(deps), { status: "rejected", reason: "stale-choice" });
  assert.equal(log.writes.length, 0);
});

test("a Task that was closed while choosing is refused as a parent", async () => {
  const store = vault();
  const { deps, log } = setup({ store, active: A, pick: 0, duringChoose: s => { s[B].status = "done"; } });
  assert.equal((await addParentDependency(deps)).reason, "stale-choice");
  assert.equal(log.writes.length, 0);
});

test("switching notes while choosing writes nothing", async () => {
  const store = vault();
  for (const flow of [addParentDependency, addChildDependency]) {
    const { deps, log } = setup({ store: vault(), active: A, pick: 0, activeAfter: C });
    assert.equal((await flow(deps)).reason, "stale-file");
    assert.equal(log.writes.length, 0);
  }
  void store;
});

test("remove: an entry removed elsewhere while choosing is not silently reported as removed", async () => {
  const store = vault(); store[A].depends_on = [link(B)];
  const { deps, log } = setup({ store, active: A, pick: 0, duringChoose: s => { s[A].depends_on = []; } });
  const result = await removeDependency(deps);
  assert.equal(result.status, "rejected");
  assert.equal(log.writes.length, 0);
  assert.ok(!log.notices.some(n => n.startsWith("依存関係を削除しました")));
});

test("remove deletes exactly one matching entry, parent or child side", async () => {
  const store = vault(); store[A].depends_on = [link(B), link(B)];
  const first = setup({ store, active: A, pick: 0 });
  await removeDependency(first.deps);
  assert.deepEqual(store[A].depends_on, [link(B)]);

  const store2 = vault(); store2[B].depends_on = [link(A), link(C)];
  const second = setup({ store: store2, active: A, pick: 0 });
  await removeDependency(second.deps);
  assert.deepEqual(store2[B].depends_on, [link(C)]);
  assert.deepEqual(second.log.writes, [B]);
});

test("write failures are reported without leaking details", async () => {
  const { deps, log } = setup({ store: vault(), active: A, pick: 0, writeThrows: true });
  assert.equal((await addParentDependency(deps)).reason, "write-failed");
  assert.doesNotMatch(log.notices.join(" "), /secret/);
});

test("non-Task and non-markdown notes are rejected before any question", async () => {
  const store = { ...vault(), "05-Idea/I.md": { type: "idea" } };
  for (const flow of [addParentDependency, addChildDependency, removeDependency]) {
    const { deps, log } = setup({ store, active: "05-Idea/I.md" });
    assert.equal((await flow(deps)).reason, "not-a-task");
    assert.equal(log.labels, null);
  }
});
