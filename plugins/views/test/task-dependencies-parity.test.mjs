// The Task note's "Dependency" section: the plugin must show what task_dependencies.js showed
// (the Tasks this one depends on, and the Tasks that depend on it, with the same headings, rows and order).
import assert from "node:assert/strict";
import test from "node:test";
import { taskDependencies } from "../../../.test-build/views-task-models.mjs";
import { Arr, compare, legacyPages, libs, pluginPages, read, AsyncFunction } from "./task-fixture.mjs";

const T = n => `02-Task/2026/12/${n}.md`;
const byPath = (pages, p) => pages.find(x => x.file.path === p);
// Dataview hands out a Link whose text form is the markdown link the note contained.
const dataviewLink = text => { const m = /^\[\[([^\]|]+)(?:\|([^\]]*))?\]\]$/.exec(text); return { path: m[1], display: m[2], type: "file", toString: () => text }; };

async function legacy(currentPath) {
  const pages = legacyPages.map((p, i) => ({ ...p, ...(pluginPages[i].depends_on ? { depends_on: pluginPages[i].depends_on.map(dataviewLink) } : {}) }));
  const calls = [];
  const dv = {
    io: { load: async p => libs[p] }, current: () => byPath(pages, currentPath),
    pages: source => Arr.from(pages.filter(p => p.file.path.startsWith(String(source).replace(/"/g, "") + "/"))),
    page: p => pages.find(x => x.file.path === p || x.file.path === `${p}.md`) ?? pages.find(x => x.file.name === String(p).split("/").pop()) ?? null,
    compare, fileLink: (p, _e, display) => ({ link: { path: p, label: display } }),
    header: (level, text) => calls.push({ header: [level, text] }),
    paragraph: text => calls.push({ kind: "paragraph", text }),
    table: (headers, rows) => calls.push({ kind: "table", headers, rows })
  };
  await new AsyncFunction("dv", read("task_dependencies.js"))(dv);
  const sections = [];
  for (let i = 0; i < calls.length; i += 2) { assert.equal(calls[i].header[0], 3); sections.push({ heading: calls[i].header[1], body: calls[i + 1] }); }
  return { kind: "sections", sections };
}

test("task_dependencies matches the Dataview view", async () => {
  const kinds = new Set();
  for (const name of ["t01-overdue", "t15-blocked", "t16-cycle-a", "t17-cycle-b", "t18-missing", "t23-done-dep", "t04-high", "t12-done"]) {
    const mine = taskDependencies(pluginPages, byPath(pluginPages, T(name)));
    assert.deepEqual(mine, await legacy(T(name)), name);
    for (const s of mine.sections) kinds.add(`${s.body.kind}`);
  }
  assert.deepEqual([...kinds].sort(), ["paragraph", "table"]);
});

test("task_dependencies: dependents sorted by status then title, a missing reference is shown as written", () => {
  const model = taskDependencies(pluginPages, byPath(pluginPages, T("t01-overdue")));
  assert.equal(model.sections[1].body.rows.length, 1);
  assert.deepEqual(model.sections[1].body.rows[0][1], "⬜ 未着手");
  const missing = taskDependencies(pluginPages, byPath(pluginPages, T("t18-missing")));
  assert.deepEqual(missing.sections[0].body.rows, [["[[02-Task/Nope|Nope]]", "⚠️ 参照不明"]]);
});
