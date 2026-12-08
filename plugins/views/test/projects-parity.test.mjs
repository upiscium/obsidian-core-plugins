// Project / Workspace / Note tables: the plugin must show what the Dataview views showed (project_table, workspace_table,
// project_hub_table, high_priority_project_table, note_table): same headers, cells, links, counts and order.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { projectTable, workspaceTable, projectHubTable, highPriorityProjects, noteTable, updatedWorkspaces } from "../../../.test-build/views-models.mjs";

const read = n => fs.readFileSync(path.join(import.meta.dirname, "legacy", n), "utf8");
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const DAY = 86400000;
const TODAY = new Date(2026, 11, 8).getTime();
const libs = Object.fromEntries([
  ["98-System/01-script/entity_meta_utils.js", "entity_meta_utils.js"], ["98-System/01-script/reference_utils.js", "reference_utils.js"], ["98-System/01-script/note_meta_utils.js", "note_meta_utils.js"],
  ["98-System/05-lib/shared/view_utils.js", "view_utils.js"], ["98-System/05-lib/projects/entity_view_utils.js", "entity_view_utils.js"]
].map(([k, f]) => [k, read(f)]));

const day = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const wl = (p, alias) => `[[${p}${alias ? `|${alias}` : ""}]]`;
const spec = (p, fm, days) => ({ p, fm, mtime: TODAY - days * DAY + 3600000, ctime: TODAY - days * DAY });
const R = "03-Workspace/Research/Research", O = "03-Workspace/Other/Other", Z = "03-Workspace/Old/Old", I = "03-Workspace/Rest/Rest";
const specs = [
  spec("03-Workspace/Research/Research.md", { type: "workspace", lifecycle: "active", title: "Research" }, 1),
  spec("03-Workspace/Other/Other.md", { type: "workspace", lifecycle: "active" }, 5),
  spec("03-Workspace/Rest/Rest.md", { type: "workspace", lifecycle: "inactive" }, 2),
  spec("03-Workspace/Old/Old.md", { type: "workspace", lifecycle: "archived" }, 3),
  spec("03-Workspace/Bad/Bad.md", { type: "workspace", lifecycle: "weird" }, 4),
  spec("10-Project/A/A.md", { type: "project", status: "running", priority: "high", workspace: wl(R, "Research") }, 1),
  spec("10-Project/B/B.md", { type: "project", status: "planning", priority: "high", workspace: wl(R) }, 2),
  spec("10-Project/C/C.md", { type: "project", status: "stopped", priority: "medium", workspace: wl(R, "R") }, 3),
  spec("10-Project/D/D.md", { type: "project", status: "stable", priority: "low", workspace: wl(R, "Research") }, 4),
  spec("10-Project/E/E.md", { type: "project", status: "done", priority: "high", workspace: wl(R, "Research") }, 6),
  spec("10-Project/F/F.md", { type: "project", status: "cancelled", workspace: wl(R, "Research") }, 7),
  spec("10-Project/G/G.md", { type: "project", status: "running", priority: "high", workspace: wl(O, "Other") }, 8),
  spec("10-Project/H/H.md", { type: "project", status: "running", priority: "high", workspace: wl(Z, "Old") }, 9),
  spec("10-Project/I/I.md", { type: "project", status: "running", workspace: wl(I, "Rest") }, 10),
  spec("10-Project/J/J.md", { type: "project", status: "bogus", priority: "urgent", workspace: wl("Ghost") }, 11),
  spec("10-Project/K/K.md", { type: "project", status: "planning", priority: "high" }, 12),
  spec("10-Project/L/L.md", { type: "project", status: "done", workspace: wl(O, "Other") }, 13),
  spec("10-Project/A/Note1.md", { type: "project-note", lifecycle: "active", category: "memo" }, 14),
  spec("10-Project/A/Note2.md", { type: "project-note", lifecycle: "active", category: "document" }, 15),
  spec("10-Project/A/Note3.md", { type: "project-note", lifecycle: "archived", category: "log" }, 16),
  spec("10-Project/A/Note4.md", { type: "project-note", lifecycle: "active", category: "bogus" }, 17),
  spec("10-Project/A/Note5.md", { type: "project-note", lifecycle: "active" }, 18),
  spec("10-Project/B/Other.md", { type: "project-note", lifecycle: "active", category: "index" }, 19),
  spec("03-Workspace/Research/WNote.md", { type: "workspace-note", lifecycle: "active", category: "list" }, 20),
  spec("03-Workspace/Research/WNote2.md", { type: "workspace-note", lifecycle: "archived" }, 21),
  spec("Dashboard.md", {}, 0)
];
const ordered = [...specs.slice(8), ...specs.slice(0, 8)].reverse();
const name = p => p.split("/").pop().replace(/\.md$/, "");
const folder = p => p.split("/").slice(0, -1).join("/");
// Dataview shows a frontmatter `[[..]]` as a Link object; the plugin reads the text.
const asLink = v => { if (typeof v !== "string") return v; const m = /^\[\[([^\]|]+)(?:\|([^\]]*))?\]\]$/.exec(v); return m ? { path: m[1], display: m[2] ?? undefined, type: "file" } : v; };
const mk = (s, dataview) => {
  const fm = { ...s.fm }; if (dataview && "workspace" in fm) fm.workspace = asLink(fm.workspace);
  return { ...fm, file: { path: s.p, name: name(s.p), basename: name(s.p), folder: folder(s.p), mtime: s.mtime, ctime: s.ctime,
    mday: dataview ? { toFormat: () => day(s.mtime) } : day(s.mtime), ...(dataview ? { link: { link: { path: s.p, label: name(s.p) } } } : {}) } };
};
const pluginPages = ordered.map(s => mk(s, false));
const legacyPages = ordered.map(s => mk(s, true));
const byPath = (pages, p) => pages.find(x => x.file.path === p);

class Arr extends Array { where(fn) { return Arr.from(this.filter(fn)); } }
function fakeNode() {
  const node = { children: [], dataset: {}, attributes: {}, textContent: "", classes: [],
    classList: { add(c) { node.classes.push(c); } }, setAttribute(k, v) { node.attributes[k] = v; },
    append(...c) { node.children.push(...c); }, appendChild(c) { node.children.push(c); return c; } };
  return node;
}
async function runLegacy(file, input, currentPath, pages = legacyPages) {
  const calls = [];
  const dv = {
    io: { load: async p => libs[p] },
    current: () => byPath(pages, currentPath),
    pages: source => Arr.from(pages.filter(p => p.file.path.startsWith(String(source).replace(/"/g, "") + "/"))),
    compare: (a, b) => (a < b ? -1 : a > b ? 1 : 0),
    table: (headers, rows) => calls.push({ kind: "table", headers, rows }),
    paragraph: text => calls.push({ kind: "paragraph", text })
  };
  const old = globalThis.document; globalThis.document = { createElement: () => fakeNode() };
  try { await new AsyncFunction("dv", "input", read(file))(dv, input); } finally { globalThis.document = old; }
  return normalize(calls[0]);
}
// Dataview Link objects / DOM nodes -> the plugin's cell shapes
function normalize(model) {
  if (model.kind !== "table") return model;
  const cell = c => {
    if (c && typeof c === "object" && "link" in c) return c;
    if (c && typeof c === "object" && "type" in c && c.type === "file") { const p = c.path.replace(/\.md$/, ""); return { link: { path: p, label: c.display ?? p.split("/").pop() } }; }
    if (c && typeof c === "object" && Array.isArray(c.children)) return { counts: c.children.map(item => ({ status: item.dataset.projectStatus, label: item.children[0].textContent, count: Number(item.children[1].textContent) })) };
    return c;
  };
  return { ...model, rows: model.rows.map(r => r.map(cell)) };
}
const outcome = async fn => { try { return { ok: await fn() }; } catch (e) { return { error: e.message }; } };

test("project_table (the Projects of a Workspace Entry) matches the Dataview view", async () => {
  let tables = 0;
  for (const current of ["03-Workspace/Research/Research.md", "03-Workspace/Other/Other.md", "03-Workspace/Rest/Rest.md", "03-Workspace/Old/Old.md", "03-Workspace/Bad/Bad.md"]) for (const mode of ["active", "archived"]) {
    const input = { mode, emptyMessage: "なし" };
    const legacy = await outcome(() => runLegacy("project_table.js", input, current));
    const mine = await outcome(() => projectTable(pluginPages, byPath(pluginPages, current), { mode, emptyMessage: "なし" }));
    assert.deepEqual(mine, legacy, `${current} ${mode}`);
    if (mine.ok?.kind === "table") tables += 1;
  }
  assert.ok(tables >= 3);
});

test("workspace_table (with the per-status Project counts) matches the Dataview view", async () => {
  assert.deepEqual(workspaceTable(pluginPages), await runLegacy("workspace_table.js", {}, "Dashboard.md"));
  const none = pluginPages.filter(p => !p.file.path.startsWith("03-Workspace"));
  assert.deepEqual(workspaceTable(none, "ない"), await runLegacy("workspace_table.js", { emptyMessage: "ない" }, "Dashboard.md", legacyPages.filter(p => !p.file.path.startsWith("03-Workspace") || p.file.name === "Dashboard")));
});

test("project_hub_table matches the Dataview view in both modes", async () => {
  for (const mode of ["active", "archived", "bogus"]) {
    const legacy = await outcome(() => runLegacy("project_hub_table.js", { mode, emptyMessage: "なし" }, "Dashboard.md"));
    const mine = await outcome(() => projectHubTable(pluginPages, { mode, emptyMessage: "なし" }));
    assert.deepEqual(mine, legacy, mode);
  }
});

test("high_priority_project_table matches the Dataview view", async () => {
  assert.deepEqual(highPriorityProjects(pluginPages), await runLegacy("high_priority_project_table.js", {}, "Dashboard.md"));
  assert.deepEqual(highPriorityProjects(pluginPages.filter(p => !p.file.path.startsWith("10-Project/")), "なし"),
    await runLegacy("high_priority_project_table.js", { emptyMessage: "なし" }, "Dashboard.md", legacyPages.filter(p => !p.file.path.startsWith("10-Project/"))));
});

test("note_table matches the Dataview view for Project and Workspace notes", async () => {
  const cases = [
    ["10-Project/A/A.md", { type: "project-note", mode: "active" }], ["10-Project/A/A.md", { type: "project-note", mode: "archived" }],
    ["10-Project/A/Note1.md", { type: "project-note", mode: "active" }], ["10-Project/A/Note1.md", { type: "project-note", mode: "active", excludeCurrentFile: false }],
    ["03-Workspace/Research/Research.md", { type: "workspace-note", mode: "active" }], ["03-Workspace/Research/Research.md", { type: "workspace-note", mode: "archived" }],
    ["10-Project/B/B.md", { type: "project-note", mode: "active", source: '"10-Project"' }], ["10-Project/K/K.md", { type: "project-note", mode: "active", emptyMessage: "なし" }],
    ["10-Project/A/A.md", { type: "memo", mode: "active" }], ["10-Project/A/A.md", { mode: "bogus", type: "project-note" }]
  ];
  for (const [current, input] of cases) {
    const legacy = await outcome(() => runLegacy("note_table.js", input, current));
    const config = { source: input.source ? input.source.replace(/"/g, "") : folder(current), type: input.type, mode: input.mode, excludeCurrentFile: input.excludeCurrentFile ?? true, emptyMessage: input.emptyMessage ?? "対象のノートはありません。" };
    const mine = await outcome(() => noteTable(pluginPages, byPath(pluginPages, current), config));
    assert.deepEqual(mine, legacy, JSON.stringify([current, input]));
  }
});

test("updated Workspaces: notes changed in the last month, grouped by Workspace (the Dataview query)", () => {
  const model = updatedWorkspaces(pluginPages, TODAY);
  assert.deepEqual(model.headers, ["Workspace", "最終更新", "更新ファイル数"]);
  // A..F -> Research (6), G and L -> Other (2), H -> Old, I -> Rest, J -> Ghost; K has no Workspace. Newest change first.
  const got = Object.fromEntries(model.rows.map(r => [r[0].link.path, r[2]]));
  assert.deepEqual(got, { [R]: 6, [O]: 2, [Z]: 1, [I]: 1, Ghost: 1 });
  assert.equal(model.rows[0][0].link.path, R);
  assert.match(model.rows[0][1], /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  assert.deepEqual(updatedWorkspaces(pluginPages.map(p => ({ ...p, file: { ...p.file, mtime: TODAY - 90 * DAY } })), TODAY).rows, []);
  // 98-System and hub notes never count
  const extra = ["98-System/x.md", "A/hub.md"].map(p => ({ workspace: wl(R, "R"), file: { path: p, name: name(p), basename: name(p), folder: folder(p), mtime: TODAY, ctime: TODAY, mday: day(TODAY) } }));
  assert.deepEqual(updatedWorkspaces([...pluginPages, ...extra], TODAY).rows, model.rows);
});
