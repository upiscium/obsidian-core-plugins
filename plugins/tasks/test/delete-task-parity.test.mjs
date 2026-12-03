// "Delete Task": the TypeScript flow must match the legacy delete_task.js (#241): same result,
// same notices, same trashed notes, including changes made while the confirmation was open.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { deleteTask } from "../../../.test-build/tasks-delete.mjs";

const legacySource = fs.readFileSync(path.join(import.meta.dirname, "legacy", "delete_task.js"), "utf8");
const fileOf = (p, extension = "md") => ({ path: p, extension, basename: p.split("/").pop().replace(/\.[^.]+$/, ""), stat: { mtime: 1, size: 10 } });
const taskFm = (extra = {}) => ({ type: "task", status: "todo", title: "Do it", ...extra });

const baseVault = () => ({
  "02-Task/2026/12/Do.md": taskFm(),
  "02-Task/Done.md": taskFm({ status: "done", title: "" }),
  "02-Task/Idea.md": { type: "idea" },
  "02-Task/Sub/Deep/Nested.md": taskFm({ title: "Nested" }),
  "02-Task/..md": taskFm(),
  "05-Idea/Outside.md": taskFm(),
  "02-Task/pic.png": {},
  "Dashboard.md": {}
});

function environment({ vault, active, answer, mutate, trashFails = false, confirmThrows = false, extension }) {
  const files = new Map(Object.keys(vault).map(p => [p, fileOf(p, p.endsWith(".png") ? "png" : "md")]));
  const store = JSON.parse(JSON.stringify(vault));
  const log = { notices: [], trashed: [], prompts: [] };
  const world = { files, store };
  let activeFile = active ? files.get(active) ?? null : null;
  const prompt = async label => {
    log.prompts.push(label);
    if (confirmThrows) throw new Error("ui");
    mutate?.({ ...world, setActive: f => { activeFile = f; } });
    return answer === "token" ? "DELETE" : answer;
  };
  const trash = async (file, system) => {
    if (system !== false) throw new Error("must be the local trash");
    if (trashFails) throw new Error("trash failed");
    files.delete(file.path); log.trashed.push(file.path);
  };
  const app = {
    workspace: { getActiveFile: () => activeFile },
    vault: { trash, getAbstractFileByPath: p => files.get(p) ?? null },
    metadataCache: { getFileCache: f => ({ frontmatter: store[f.path] }) }
  };
  const tp = { app, system: { prompt } };
  const deps = {
    activeFile: () => activeFile,
    entryAt: p => files.get(p) ?? null,
    frontmatter: f => store[f.path],
    confirm: async () => prompt("Type DELETE"),
    trash: f => trash(f, false),
    notify: m => log.notices.push(m)
  };
  return { world, log, tp, deps, app, files, store, activeFile: () => activeFile };
}

async function runLegacy(env, options) {
  const mod = { exports: {} };
  new Function("module", "exports", legacySource)(mod, mod.exports);
  return mod.exports(env.tp, { app: env.app, Notice: function Notice(m) { env.log.notices.push(m); }, ...options });
}

const interferences = {
  none: undefined,
  edited: w => { w.store["02-Task/2026/12/Do.md"].title = "changed"; w.store["02-Task/Done.md"].title = "changed"; },
  mtime: w => { for (const f of w.files.values()) f.stat = { mtime: 2, size: 10 }; },
  size: w => { for (const f of w.files.values()) f.stat = { mtime: 1, size: 11 }; },
  becameIdea: w => { for (const k of Object.keys(w.store)) if (w.store[k].type === "task") w.store[k].type = "idea"; },
  reopened: w => { w.store["02-Task/Done.md"].status = "todo"; },
  removed: w => { w.files.delete("02-Task/2026/12/Do.md"); w.files.delete("02-Task/Done.md"); },
  switched: w => { w.setActive(w.files.get("Dashboard.md")); }
};

test("TypeScript flow matches the legacy delete_task.js for every note, answer and interference", async () => {
  const vault = baseVault();
  let scenarios = 0, trashed = 0;
  const statuses = new Set();
  for (const active of [null, ...Object.keys(vault)]) for (const answer of ["token", "DELETE ", "delete", null, ""])
    for (const [name, mutate] of Object.entries(interferences)) for (const flags of [{}, { trashFails: true }, { confirmThrows: true }]) {
      for (const completedOnly of [false, true]) {
        const a = environment({ vault, active, answer, mutate, ...flags }), b = environment({ vault, active, answer, mutate, ...flags });
        const legacy = await runLegacy(a, { completedOnly });
        const port = await deleteTask(b.deps, { completedOnly });
        const where = `active=${active} answer=${answer} interference=${name} flags=${JSON.stringify(flags)} completedOnly=${completedOnly}`;
        assert.deepEqual(port, legacy, `result: ${where}`);
        assert.deepEqual(b.log.notices, a.log.notices, `notices: ${where}`);
        assert.deepEqual(b.log.trashed, a.log.trashed, `trashed: ${where}`);
        assert.deepEqual(b.log.prompts, a.log.prompts, `prompts: ${where}`);
        scenarios += 1; trashed += a.log.trashed.length;
        statuses.add(legacy.ok ? "ok" : legacy.reason);
      }
    }
  assert.ok(scenarios > 1000 && trashed > 5, `${scenarios} scenarios, ${trashed} trashed`);
  for (const s of ["ok", "invalid-target", "unsupported-type", "not-completed", "cancelled", "changed-since-confirmation", "trash-failed", "confirmation-failed"]) {
    assert.ok(statuses.has(s), `${s} not exercised: ${[...statuses]}`);
  }
});

test("an explicit file is deleted without needing it to be open", async () => {
  const vault = baseVault();
  const a = environment({ vault, active: "Dashboard.md", answer: "token" }), b = environment({ vault, active: "Dashboard.md", answer: "token" });
  const legacy = await runLegacy(a, { file: a.files.get("02-Task/Done.md"), completedOnly: true });
  const port = await deleteTask(b.deps, { file: b.files.get("02-Task/Done.md"), completedOnly: true });
  assert.deepEqual(port, legacy);
  assert.deepEqual(b.log.trashed, a.log.trashed);
  assert.deepEqual(b.log.trashed, ["02-Task/Done.md"]);
});

test("only the one Task is trashed and the notice names it", async () => {
  const env = environment({ vault: baseVault(), active: "02-Task/2026/12/Do.md", answer: "token" });
  assert.deepEqual(await deleteTask(env.deps), { ok: true, path: "02-Task/2026/12/Do.md" });
  assert.deepEqual(env.log.trashed, ["02-Task/2026/12/Do.md"]);
  assert.ok(env.files.has("02-Task/Done.md"));
  assert.equal(env.log.notices.at(-1), "Task「Do it」をゴミ箱へ移動しました。");
});
