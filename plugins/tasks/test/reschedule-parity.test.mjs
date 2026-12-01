// The TypeScript reschedule logic must behave exactly like the legacy task_reschedule_utils.js:
// same patches, same thrown messages, over a grid of inputs.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { buildReschedulePatch, addDays, applyReschedulePatch, normalizeDateKey } from "../../../.test-build/shared-schedule.mjs";

const legacyDir = path.join(import.meta.dirname, "legacy");
const expr = name => new Function(`"use strict"; return (${fs.readFileSync(path.join(legacyDir, name), "utf8")});`)();
const S = expr("task_schedule_utils.js");
const Q = expr("task_reschedule_utils.js")(S);

const outcome = fn => { try { return { ok: fn() }; } catch (e) { return { error: e.message }; } };

const today = ["2026-08-09", "2026-12-31", "2028-02-28", "2026-02-30", "", "nope"];
const current = [null, undefined, "", "2026-08-10", "2026-08-30", "2026-08-09", "2026-13-01", "2026-08-10T10:00", 20260810, { toISODate: () => "2026-08-11" }];
const duePresets = ["keep", "tomorrow", "plus3", "nextWeek", "custom", "bogus", undefined];
const startPresets = ["keep", "clear", "today", "tomorrow", "nextWeek", "custom", "bogus", undefined];
const customs = [null, undefined, "", "2026-09-01", "2026-02-30", "2026-08-01", "x"];

test("buildReschedulePatch matches the legacy implementation over the whole input grid", () => {
  let cases = 0;
  for (const t of today) for (const cs of current) for (const cd of current.slice(0, 6)) {
    for (const dp of duePresets) for (const sp of startPresets) for (const custom of customs) {
      const args = { currentStart: cs, currentDue: cd, duePreset: dp, startPreset: sp, customStart: custom, customDue: custom, today: t };
      assert.deepEqual(outcome(() => buildReschedulePatch(args)), outcome(() => Q.buildReschedulePatch(args)), JSON.stringify(args));
      cases += 1;
    }
  }
  assert.ok(cases > 10000);
});

test("addDays, normalizeDateKey and applyReschedulePatch match the legacy implementation", () => {
  for (const base of today) for (const n of [-31, -1, 0, 1, 3, 7, 366]) {
    assert.deepEqual(outcome(() => addDays(base, n)), outcome(() => Q.addDays(base, n)), `${base}+${n}`);
  }
  for (const v of [...current, ...today, "2026-02-29", "2028-02-29", " 2026-08-10 "]) {
    assert.equal(normalizeDateKey(v), S.normalizeDateKey(v), String(v));
  }
  for (const patch of [{}, { start: null }, { due: "2026-08-12" }, { start: "2026-08-10", due: null }]) {
    const a = { title: "t", start: "x", due: "y", keep: 1 }, b = { ...a };
    assert.deepEqual(applyReschedulePatch(a, patch), Q.applyReschedulePatch(b, patch));
  }
  assert.throws(() => applyReschedulePatch(null, {}), /frontmatter is required/);
});
