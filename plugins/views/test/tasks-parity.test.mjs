// Task tables: the plugin must show what the Dataview `task_table` / `task_attention` views showed:
// the same headers (including the action columns) and, apart from the control cells, the same cells in the same order.
import assert from "node:assert/strict";
import test from "node:test";
import { taskTable, taskAttention } from "../../../.test-build/views-task-models.mjs";
import { TODAY, pluginPages, runLegacyRaw, A, B, P1 } from "./task-fixture.mjs";

const ACTION_HEADERS = ["完了", "削除", "昇格", "整理"];
const KIND = { 完了: "done", 削除: "delete", 昇格: "promote", 整理: "triage" };
/** The legacy table without its control cells (they are DOM nodes there). */
async function runLegacy(file, input) {
  const out = await runLegacyRaw(file, input);
  if (out.kind !== "table") return out;
  const drop = out.headers.map((h, i) => (ACTION_HEADERS.includes(h) ? i : -1)).filter(i => i >= 0);
  const keep = (_, i) => !drop.includes(i);
  return { ...out, headers: out.headers.filter(keep), rows: out.rows.map(r => r.filter(keep)) };
}
/** The plugin table without its control cells; checks they sit under the headers the legacy view used. */
function withoutActions(model) {
  if (model.kind !== "table") return model;
  const drop = model.headers.map((h, i) => (ACTION_HEADERS.includes(h) ? i : -1)).filter(i => i >= 0);
  for (const row of model.rows) for (const i of drop) assert.equal(row[i].action, KIND[model.headers[i]], `${model.headers[i]} column holds a ${KIND[model.headers[i]]} control`);
  const keep = (_, i) => !drop.includes(i);
  return { ...model, headers: model.headers.filter(keep), rows: model.rows.map(r => r.filter(keep)) };
}

test("task_table matches the Dataview view in every mode", async () => {
  const shown = {};
  for (const mode of ["primary", "overdue", "today", "next7", "next30", "later", "inbox", "backlog", "completed"]) {
    const legacy = await runLegacy("task_table.js", { mode, emptyMessage: "なし" });
    const mine = withoutActions(taskTable(pluginPages, { mode, source: "02-Task", emptyMessage: "なし", project: null, workspace: null, actions: true }, TODAY));
    assert.deepEqual(mine, legacy, mode);
    const full = taskTable(pluginPages, { mode, source: "02-Task", emptyMessage: "なし", project: null, workspace: null, actions: true }, TODAY);
    if (full.kind === "table") assert.deepEqual(full.headers, (await runLegacyRaw("task_table.js", { mode })).headers, `${mode}: headers with the action columns`);
    shown[mode] = mine.kind === "table" ? mine.rows.length : 0;
  }
  for (const mode of ["primary", "overdue", "today", "next7", "next30", "later", "inbox", "backlog", "completed"]) assert.ok(shown[mode] > 0, `${mode} has rows in the fixture`);
});

test("task_table matches with a project / workspace filter, a custom source and an empty result", async () => {
  for (const [mode, project, workspace] of [["primary", P1, null], ["overdue", null, A], ["completed", P1, null], ["today", "10-Project/Nowhere/Nowhere", null], ["inbox", null, B]]) {
    const legacy = await runLegacy("task_table.js", { mode, project, workspace, emptyMessage: "なし" });
    const mine = withoutActions(taskTable(pluginPages, { mode, source: "02-Task", emptyMessage: "なし", project, workspace, actions: true }, TODAY));
    assert.deepEqual(mine, legacy, JSON.stringify([mode, project, workspace]));
  }
  const legacy = await runLegacy("task_table.js", { mode: "overdue", source: '"02-Task/2026"' });
  assert.deepEqual(withoutActions(taskTable(pluginPages, { mode: "overdue", source: '"02-Task/2026"', emptyMessage: "対象のTaskはありません。", project: null, workspace: null, actions: true }, TODAY)), legacy);
});

test("task_table refuses an unknown mode like the Dataview view", async () => {
  await assert.rejects(runLegacy("task_table.js", { mode: "nope" }), /Unknown task-table mode/);
  assert.throws(() => (taskTable(pluginPages, { mode: "nope", source: "02-Task", emptyMessage: "", project: null, workspace: null, actions: true }, TODAY)), /Unknown task-table mode/);
});

test("task_attention matches the Dataview view", async () => {
  const legacy = await runLegacy("task_attention.js", {});
  const mine = taskAttention(pluginPages, TODAY);
  assert.deepEqual(mine, legacy);
  assert.equal(mine.kind, "table");
  assert.ok(mine.rows.some(r => r[0] === "Project") && mine.rows.some(r => r[0] === "Task"));
  for (const doingStaleDays of [0, 3, 30]) assert.deepEqual(taskAttention(pluginPages, TODAY, { doingStaleDays }), await runLegacy("task_attention.js", { thresholds: { doingStaleDays } }));
  assert.deepEqual(taskAttention(pluginPages.filter(p => p.type === "workspace"), TODAY), { kind: "paragraph", text: "要対応のTask / Projectはありません。" });
});
