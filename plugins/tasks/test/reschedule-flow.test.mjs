// Behavior of the command flow with fake Obsidian dependencies.
import assert from "node:assert/strict";
import test from "node:test";
import { rescheduleTask } from "../../../.test-build/tasks-reschedule.mjs";

function setup({ fm = { type: "task", title: "T", start: "2026-08-01", due: "2026-08-30", custom: "keep" }, choice, file = { path: "02-Task/T.md", extension: "md" },
  mutateBeforeWrite = null, activeAfter = undefined, askThrows = false, writeThrows = false } = {}) {
  const live = { ...fm };
  const log = { notices: [], writes: 0, asked: 0 };
  let active = file;
  const deps = {
    activeFile: () => active,
    frontmatter: () => fm,
    ask: async (_initial, _today) => {
      log.asked += 1;
      if (askThrows) throw new Error("ui");
      if (activeAfter !== undefined) active = activeAfter;
      if (mutateBeforeWrite) mutateBeforeWrite(live);
      return typeof choice === "function" ? choice() : choice;
    },
    today: () => "2026-08-09",
    update: async (f, mutate) => {
      if (writeThrows) throw new Error("disk");
      const copy = { ...live };
      mutate(copy); // throws on stale content; the real frontmatter is only replaced on success
      log.writes += 1;
      Object.assign(live, copy);
    },
    notify: m => log.notices.push(m)
  };
  return { deps, live, log };
}
const choice = (o = {}) => ({ duePreset: "keep", startPreset: "keep", customDue: null, customStart: null, ...o });

test("updates only start and due, keeping every other key", async () => {
  const { deps, live, log } = setup({ choice: choice({ duePreset: "plus3", startPreset: "clear" }) });
  const result = await rescheduleTask(deps);
  assert.deepEqual(result, { status: "updated", patch: { start: null, due: "2026-08-12" } });
  assert.deepEqual(live, { type: "task", title: "T", start: null, due: "2026-08-12", custom: "keep" });
  assert.equal(log.writes, 1);
});

test("nothing is written when cancelled, unchanged, or invalid", async () => {
  for (const [c, status] of [[null, "cancelled"], [choice(), "unchanged"],
    [choice({ duePreset: "custom", customDue: "2026-02-30" }), "rejected"],
    [choice({ startPreset: "tomorrow", duePreset: "custom", customDue: "2026-08-01" }), "rejected"]]) {
    const { deps, log } = setup({ choice: c });
    assert.equal((await rescheduleTask(deps)).status, status);
    assert.equal(log.writes, 0);
  }
});

test("non-Task, non-markdown or missing files are rejected before any question", async () => {
  for (const options of [{ fm: { type: "idea" } }, { fm: {} }, { file: { path: "a.png", extension: "png" } }, { file: null }]) {
    const { deps, log } = setup({ ...options, choice: choice({ duePreset: "plus3" }) });
    assert.equal((await rescheduleTask(deps)).status, "rejected");
    assert.equal(log.asked, 0);
    assert.equal(log.writes, 0);
    assert.equal(log.notices.length, 1);
  }
});

test("a Task changed while the form was open is not overwritten", async () => {
  for (const mutate of [live => { live.due = "2026-09-09"; }, live => { live.start = null; }, live => { live.type = "idea"; }]) {
    const { deps, live, log } = setup({ choice: choice({ duePreset: "plus3" }), mutateBeforeWrite: mutate });
    const before = JSON.stringify(live);
    const result = await rescheduleTask(deps);
    assert.deepEqual(result, { status: "rejected", reason: "stale-content" });
    assert.equal(log.writes, 0);
    assert.notEqual(JSON.stringify(live), undefined);
    assert.equal(live.due === "2026-08-12", false, before);
  }
});

test("switching to another note while the form was open writes nothing", async () => {
  const { deps, log } = setup({ choice: choice({ duePreset: "plus3" }), activeAfter: { path: "02-Task/Other.md", extension: "md" } });
  assert.deepEqual(await rescheduleTask(deps), { status: "rejected", reason: "stale-file" });
  assert.equal(log.writes, 0);
});

test("dialog and write failures are reported without leaking details", async () => {
  const a = setup({ choice: choice({ duePreset: "plus3" }), askThrows: true });
  assert.equal((await rescheduleTask(a.deps)).reason, "ask-failed");
  const b = setup({ choice: choice({ duePreset: "plus3" }), writeThrows: true });
  assert.equal((await rescheduleTask(b.deps)).reason, "write-failed");
  for (const s of [a, b]) {
    assert.equal(s.log.notices.length, 1);
    assert.doesNotMatch(s.log.notices[0], /ui|disk/);
  }
});
