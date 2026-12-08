// The plugin views must show exactly what the Dataview views (idea_table, knowledge_table, recent_knowledge_table,
// proposal_table) showed: same tables, same cells, same order, same links.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { ideaTable, knowledgeTable, recentKnowledge, proposalTable, defaultIdeaConfig, defaultKnowledgeConfig, defaultRecentConfig, defaultProposalConfig } from "../../../.test-build/views-models.mjs";
import { parseArgs, resolveCurrent } from "../../../.test-build/views-args.mjs";

const read = n => fs.readFileSync(path.join(import.meta.dirname, "legacy", n), "utf8");
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const DAY = 86400000;
const TODAY = new Date(2026, 11, 8).getTime();       // local midnight
const libs = {
  "98-System/01-script/idea_meta_utils.js": read("idea_meta_utils.js"), "98-System/01-script/reference_utils.js": read("reference_utils.js"),
  "98-System/01-script/knowledge_meta_utils.js": read("knowledge_meta_utils.js"), "98-System/05-lib/shared/view_utils.js": read("view_utils.js"),
  "98-System/05-lib/knowledge/knowledge_view_utils.js": read("knowledge_view_utils.js")
};

const day = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const page = (p, fm, mtimeDays = 0, ctimeDays = mtimeDays) => ({ fm, p, mtime: TODAY - mtimeDays * DAY + 3600000, ctime: TODAY - ctimeDays * DAY + 7200000 });
const specs = [
  page("05-Idea/Active1.md", { type: "idea", status: "active", workspace: "[[03-Workspace/Research/Research|Research]]", project: "[[10-Project/Alpha/Alpha|Alpha]]" }, 1),
  page("05-Idea/Active2.md", { type: "idea", status: "active", workspace: "[[Research]]", project: "[[Alpha]]" }, 2),
  page("05-Idea/Active3.md", { type: "idea", status: "active", workspace: "[[03-Workspace/Other/Other|Other]]", project: "[[Gone]]" }, 3),
  page("05-Idea/Active4.md", { type: "idea", status: "active", workspace: "[[Twin]]" }, 4),
  page("05-Idea/Adopted1.md", { type: "idea", status: "adopted", workspace: "[[03-Workspace/Research/Research|Research]]", project: "[[10-Project/Alpha/Alpha|Alpha]]", adopted_project: "[[10-Project/Beta/Beta|Beta]]", adopted_at: "2026-11-02" }, 5),
  page("05-Idea/Adopted2.md", { type: "idea", status: "adopted", workspace: "[[03-Workspace/Research/Research|Research]]" }, 6),
  page("05-Idea/Adopted3.md", { type: "idea", status: "adopted", workspace: "[[03-Workspace/Research/Research|Research]]", adopted_project: "[[10-Project/Beta/Beta|Beta]]" }, 7),
  page("05-Idea/Archived1.md", { type: "idea", status: "archived", workspace: "[[03-Workspace/Research/Research|Research]]", adopted_project: "[[10-Project/Beta/Beta|Beta]]", adopted_at: "2026-02-30" }, 8),
  page("05-Idea/Weird.md", { type: "idea", status: "todo", workspace: "Research" }, 9),
  page("05-Idea/NotIdea.md", { type: "memo", status: "active" }, 10),
  page("03-Workspace/Research/Research.md", { type: "workspace", lifecycle: "active" }, 20),
  page("03-Workspace/Other/Other.md", { type: "workspace", lifecycle: "active" }, 20),
  page("03-Workspace/A/Twin.md", { type: "workspace" }, 20), page("03-Workspace/B/Twin.md", { type: "workspace" }, 20),
  page("10-Project/Alpha/Alpha.md", { type: "project", status: "running" }, 20), page("10-Project/Beta/Beta.md", { type: "project", status: "running" }, 20),
  page("11-Knowledge/hub.md", { type: "knowledge-note", status: "active" }, 0),
  page("11-Knowledge/K1.md", { type: "knowledge-note", status: "active", category: "spec", maturity: "stable", source_type: "web" }, 1),
  page("11-Knowledge/K2.md", { type: "knowledge-note", status: "outdated", category: "manual", maturity: "seed", source_type: "self" }, 0),
  page("11-Knowledge/K3.md", { type: "knowledge-note", status: "active", category: "bogus", maturity: "ripe", source_type: "dream" }, 3),
  page("11-Knowledge/K4.md", { type: "knowledge-note", status: "archived" }, 1), page("11-Knowledge/K5.md", { type: "knowledge-note", status: "deleted" }, 1),
  page("11-Knowledge/K6.md", { type: "knowledge-note" }, 30), page("11-Knowledge/Memo.md", { type: "memo", status: "active" }, 2),
  page("11-Knowledge/Old.md", { type: "knowledge-note", status: "active" }, 9), page("11-Knowledge/Edge.md", { type: "knowledge-note", status: "active" }, 7),
  page("04-AI/Proposals/P1.md", { type: "knowledge-proposal", category: "manual" }, 1, 1), page("04-AI/Proposals/P2.md", { type: "knowledge-proposal" }, 2, 3),
  page("04-AI/Proposals/P3.md", { type: "knowledge-proposal", category: "spec" }, 0, 0), page("04-AI/Proposals/sub/P4.md", { type: "knowledge-proposal" }, 0, 0),
  page("04-AI/Proposals/Other.md", { type: "memo" }, 0, 0)
];
// order shuffled so that nothing depends on the order files are listed in
const ordered = [...specs.slice(10), ...specs.slice(0, 10)].reverse();

const pluginPages = ordered.map(s => ({ ...s.fm, file: { path: s.p, name: s.p.split("/").pop().replace(/\.md$/, ""), basename: s.p.split("/").pop().replace(/\.md$/, ""), folder: s.p.split("/").slice(0, -1).join("/"), mtime: s.mtime, ctime: s.ctime, mday: day(s.mtime) } }));
// Dataview dates are DateTime objects: they print through `toFormat` and compare by time.
const dt = ms => ({ valueOf: () => ms, toFormat: f => f === "MM-dd" ? day(ms).slice(5) : day(ms) });
const legacyPages = ordered.map(s => {
  const name = s.p.split("/").pop().replace(/\.md$/, "");
  return { ...s.fm, file: { path: s.p, name, basename: name, folder: s.p.split("/").slice(0, -1).join("/"), mtime: s.mtime, ctime: dt(s.ctime), mday: { toFormat: () => day(s.mtime) }, link: { link: { path: s.p, label: name } } } };
});

class Arr extends Array { where(fn) { return Arr.from(this.filter(fn)); } }
async function runLegacy(file, input, extra = {}) {
  const calls = [];
  const dv = {
    io: { load: async p => libs[p] },
    pages: source => Arr.from(legacyPages.filter(p => p.file.path.startsWith(String(source).replace(/"/g, "") + "/"))),
    compare: (a, b) => (a < b ? -1 : a > b ? 1 : 0),
    fileLink: (p, _e, label) => ({ link: { path: p, label } }),
    table: (headers, rows) => calls.push({ kind: "table", headers, rows }),
    paragraph: text => calls.push({ kind: "paragraph", text }),
    date: () => ({ startOf() { return this; }, minus: ({ days }) => TODAY - days * DAY }),
    container: { append: node => calls.push({ kind: "stat-node", node }) }
  };
  const nodes = [];
  const document = { createElement: tag => { const n = { tag, style: {}, children: [], append(...c) { this.children.push(...c); } }; nodes.push(n); return n; } };
  const old = globalThis.document; globalThis.document = document;
  try { await new AsyncFunction("dv", "input", read(file))(dv, input); } finally { globalThis.document = old; }
  const out = calls.find(c => c.kind !== "stat-node");
  if (out) return out;
  const stat = calls.find(c => c.kind === "stat-node").node;
  const panel = stat.children[0];
  return { kind: "stat", caption: panel.children[0].textContent, value: Number(panel.children[1].textContent) };
}
const outcome = async fn => { try { return { ok: await fn() }; } catch (e) { return { error: e.message }; } };

test("idea tables: every mode, filter and limit matches the Dataview view", async () => {
  const filters = [{}, { workspace: "03-Workspace/Research/Research.md" }, { workspace: "Research" }, { project: "10-Project/Alpha/Alpha.md" }, { project: "Alpha" },
    { adoptedProject: "10-Project/Beta/Beta.md" }, { limit: 2 }, { limit: 0 }, { emptyMessage: "なし" }, { workspace: "03-Workspace/Nowhere.md", emptyMessage: "なし" }];
  let tables = 0, adoptedCells = new Set();
  for (const mode of ["active", "adopted", "archived", "all", "bogus", undefined]) for (const filter of filters) {
    const input = { ...(mode ? { mode } : {}), ...filter };
    const legacy = await outcome(() => runLegacy("idea_table.js", input));
    const mine = await outcome(() => ideaTable(pluginPages, { ...defaultIdeaConfig(), ...input }));
    assert.deepEqual(mine, legacy, JSON.stringify(input));
    if (mine.ok?.kind === "table") { tables += 1; for (const row of mine.ok.rows) if (row.length === 7) adoptedCells.add(JSON.stringify(row[3])); }
  }
  assert.ok(tables >= 20, `${tables}`);
  for (const expected of ['"—"', '"未設定（旧形式）"']) assert.ok(adoptedCells.has(expected), `${expected} not exercised: ${[...adoptedCells]}`);
});

test("knowledge table matches the Dataview view", async () => {
  for (const input of [{}, { emptyMessage: "x" }, { source: '"11-Knowledge"' }, { source: '"Nowhere"', emptyMessage: "none" }]) {
    const legacy = await runLegacy("knowledge_table.js", input);
    const mine = knowledgeTable(pluginPages, { ...defaultKnowledgeConfig(), ...(input.source ? { source: input.source.replace(/"/g, "") } : {}), ...(input.emptyMessage ? { emptyMessage: input.emptyMessage } : {}) });
    assert.deepEqual(mine, legacy, JSON.stringify(input));
  }
});

test("recent Knowledge matches the Dataview view for several windows", async () => {
  for (const input of [{}, { days: 3 }, { days: 0 }, { days: 30, limit: 3 }, { limit: 0 }, { days: 7, limit: 100 }, { days: -1 }, { limit: 1.5 }]) {
    const legacy = await outcome(() => runLegacy("recent_knowledge_table.js", input));
    const mine = await outcome(() => recentKnowledge(pluginPages, { ...defaultRecentConfig(), ...input }, TODAY));
    assert.deepEqual(mine, legacy, JSON.stringify(input));
  }
});

test("proposal views (table, empty, summary count) match the Dataview view", async () => {
  for (const input of [{}, { mode: "table" }, { mode: "summary" }, { mode: "bogus" }, { emptyMessage: "なし" }]) {
    const legacy = await outcome(() => runLegacy("proposal_table.js", input));
    const mine = await outcome(() => proposalTable(pluginPages, { ...defaultProposalConfig(), ...input }));
    assert.deepEqual(mine, legacy, JSON.stringify(input));
  }
  const none = pluginPages.filter(p => !p.file.path.startsWith("04-AI"));
  const legacyPages0 = legacyPages.splice(0, legacyPages.length, ...legacyPages.filter(p => !p.file.path.startsWith("04-AI")));
  const legacy = await runLegacy("proposal_table.js", { emptyMessage: "なし" });
  legacyPages.splice(0, legacyPages.length, ...legacyPages0);
  assert.deepEqual(proposalTable(none, { ...defaultProposalConfig(), emptyMessage: "なし" }), legacy);
});

test("code block arguments", () => {
  assert.deepEqual(parseArgs("mode: adopted\nworkspace: current\nlimit: 5\nemptyMessage: 'ありません'\nproject:\n# comment\nbad line"),
    { mode: "adopted", workspace: "current", limit: 5, emptyMessage: "ありません", project: null });
  assert.equal(resolveCurrent("current", "03-Workspace/A/A.md"), "03-Workspace/A/A.md");
  assert.equal(resolveCurrent("10-Project/B.md", "x.md"), "10-Project/B.md");
  assert.equal(resolveCurrent(null, "x.md"), null);
});
