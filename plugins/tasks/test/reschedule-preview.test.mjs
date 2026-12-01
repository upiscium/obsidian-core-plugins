import assert from "node:assert/strict";
import test from "node:test";
import { previewReschedule } from "../../../.test-build/tasks-preview.mjs";

const today = "2026-08-09";
const base = { duePreset: "keep", startPreset: "keep", customDue: "", customStart: "" };
const initial = { start: "2026-08-01", due: "2026-08-30" };

test("presets show the concrete value they would write", () => {
  const p = previewReschedule(initial, { ...base, duePreset: "plus3", startPreset: "tomorrow" }, today);
  assert.equal(p.due, "2026-08-30 → 2026-08-12");
  assert.equal(p.start, "2026-08-01 → 2026-08-10");
  assert.equal(p.error, null);
  assert.equal(previewReschedule(initial, { ...base, duePreset: "nextWeek" }, today).due, "2026-08-30 → 2026-08-16");
  assert.equal(previewReschedule({ start: null, due: null }, { ...base, duePreset: "tomorrow" }, today).due, "未設定 → 2026-08-10");
});

test("keep and clear are described without a date", () => {
  const p = previewReschedule(initial, { ...base, startPreset: "clear" }, today);
  assert.equal(p.start, "2026-08-01 → 未設定");
  assert.equal(p.due, "変更なし（2026-08-30）");
  assert.equal(previewReschedule({ start: null, due: null }, base, today).start, "変更なし（未設定）");
});

test("an invalid custom date or Start after Due is an error, and the form can show why", () => {
  const bad = previewReschedule(initial, { ...base, duePreset: "custom", customDue: "2026-02-30" }, today);
  assert.match(bad.error, /Dueは/);
  assert.match(bad.due, /Dueは/);

  const conflict = previewReschedule(initial, { ...base, duePreset: "plus3" , startPreset: "custom", customStart: "2026-08-20" }, today);
  assert.equal(conflict.error, "StartはDue以前の日付にしてください");
  assert.equal(conflict.due, "2026-08-30 → 2026-08-12"); // each field still shows its own result
  assert.equal(conflict.start, "2026-08-01 → 2026-08-20");
});

test("the preview agrees with the value the command would write", async () => {
  const { buildReschedulePatch } = await import("../../../.test-build/shared-schedule.mjs");
  for (const duePreset of ["tomorrow", "plus3", "nextWeek"]) for (const startPreset of ["clear", "today", "tomorrow"]) {
    const p = previewReschedule({ start: null, due: null }, { ...base, duePreset, startPreset }, today);
    const patch = buildReschedulePatch({ duePreset, startPreset, today });
    assert.equal(p.due.endsWith(patch.due), true);
    assert.equal(p.start.endsWith(patch.start ?? "未設定"), true);
  }
});
