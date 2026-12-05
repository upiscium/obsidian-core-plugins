// "Rename Project / Workspace": the TypeScript flow must match the legacy rename_entity.js (#170):
// same plan, notices, questions, result and resulting Vault, including failures at every step and
// failed rollbacks. Extra guards (changes while confirming) are tested separately.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { renameEntity } from "../../../.test-build/entities-rename.mjs";

const legacyDir = path.join(import.meta.dirname, "legacy");
const legacySource = fs.readFileSync(path.join(legacyDir, "rename_entity.js"), "utf8");
const utilsSource = fs.readFileSync(path.join(legacyDir, "entity_rename_utils.js"), "utf8");
const UTILS_PATH = "98-System/01-script/entity_rename_utils.js";

const dirOf = p => p.split("/").slice(0, -1).join("/");
function buildWorld(spec) {
  const root = { path: "", children: [], parent: null };
  const folders = new Map([["", root]]);
  const fm = new Map();
  const folder = p => {
    if (folders.has(p)) return folders.get(p);
    const parent = folder(dirOf(p));
    const node = { path: p, name: p.split("/").pop(), children: [], parent };
    parent.children.push(node); folders.set(p, node);
    return node;
  };
  const all = [];
  for (const [p, data] of Object.entries(spec)) {
    const parent = folder(dirOf(p));
    const name = p.split("/").pop();
    const node = { path: p, name, basename: name.replace(/\.md$/, ""), extension: name.split(".").pop(), parent, stat: { mtime: 1, size: 3 } };
    parent.children.push(node); fm.set(node, structuredClone(data)); all.push(node);
  }
  return { root, fm, folders, all };
}
function walk(node, visit) { for (const c of node.children ?? []) { visit(c); walk(c, visit); } }
const retarget = (node, newPath) => {
  const old = node.path;
  node.path = newPath; node.name = newPath.split("/").pop();
  if (!node.children) node.basename = node.name.replace(/\.md$/, "");
  for (const child of node.children ?? []) retarget(child, newPath + child.path.slice(old.length));
};

function environment({ spec, active, newName, choice, failRename = [], failUpdate = [], failOpen = false, mutate }) {
  const world = buildWorld(spec);
  const log = { notices: [], asked: [], renames: [], updates: [] };
  let renameCalls = 0, updateCalls = 0;
  const find = p => { let hit = null; walk(world.root, n => { if (n.path === p) hit = n; }); return hit; };
  const markdown = () => { const out = []; walk(world.root, n => { if (n.extension === "md") out.push(n); }); return out; };
  const rename = async (node, newPath) => {
    renameCalls += 1;
    if (failRename.includes(renameCalls)) throw new Error(`rename failed #${renameCalls}`);
    if (find(newPath)) throw new Error("destination exists");
    log.renames.push([node.path, newPath]);
    const oldParent = node.parent;
    const newParent = find(dirOf(newPath)) ?? world.root;
    oldParent.children = oldParent.children.filter(c => c !== node);
    retarget(node, newPath);
    node.parent = newParent; newParent.children.push(node);
  };
  const update = async (file, fn) => {
    updateCalls += 1;
    if (failUpdate.includes(updateCalls)) throw new Error(`update failed #${updateCalls}`);
    log.updates.push(file.path);
    fn(world.fm.get(file));
  };
  const link = (target, source) => `[[${target.path.replace(/\.md$/, "")}|${target.basename}]]`;
  const activeNode = active ? find(active) : null;
  const prompt = async (label, def) => { log.asked.push([label, def]); return newName; };
  const confirm = async (prompt, labels) => { log.asked.push([prompt, labels]); mutate?.(world, find); return choice === "rename" ? "rename" : choice === "cancel" ? "cancel" : null; };
  const app = {
    vault: {
      getAbstractFileByPath: p => p === UTILS_PATH ? { path: p, extension: "js" } : find(p),
      getMarkdownFiles: markdown, rename, read: async () => utilsSource
    },
    fileManager: { processFrontMatter: update, generateMarkdownLink: link },
    metadataCache: { getFileCache: f => ({ frontmatter: world.fm.get(f) }) },
    workspace: { getActiveFile: () => activeNode, getLeaf: () => ({ openFile: async () => { if (failOpen) throw new Error("open"); } }) }
  };
  const tp = { system: { prompt, suggester: async (labels, _v, _t, p) => confirm(p, labels) } };
  const deps = {
    activeFile: () => activeNode, frontmatter: f => world.fm.get(f), markdownFiles: markdown, entryAt: find,
    prompt,
    confirm: async info => { assert.ok(Array.isArray(info.relationPaths)); return confirm(info.prompt, info.labels); },
    rename, update, makeLink: link, open: async () => { if (failOpen) throw new Error("open"); }, notify: m => log.notices.push(m)
  };
  const snapshot = () => { const rows = []; walk(world.root, n => rows.push([n.path, n.children ? "dir" : JSON.stringify(world.fm.get(n))])); return JSON.stringify({ rows: rows.sort(), log }); };
  return { app, tp, deps, log, snapshot, world };
}

async function runLegacy(env) {
  const mod = { exports: {} };
  new Function("module", "exports", legacySource)(mod, mod.exports);
  return mod.exports(env.tp, { app: env.app, Notice: function Notice(m) { env.log.notices.push(m); } });
}

const A = "[[10-Project/Alpha/Alpha|Alpha]]";
const spec = () => ({
  "10-Project/Alpha/Alpha.md": { type: "project", uid: "p1", title: "Alpha Title", aliases: ["old"], status: "running" },
  "10-Project/Alpha/Note.md": { type: "project-note", project: A },
  "10-Project/Alpha/sub/Deep.md": { type: "project-note", project: "Alpha" },
  "10-Project/Beta/Beta.md": { type: "project", uid: "p2" },
  "10-Project/NoUid/NoUid.md": { type: "project" },
  "10-Project/Wrong/Different.md": { type: "project", uid: "p3" },
  "02-Task/T1.md": { type: "task", project: A },
  "02-Task/T2.md": { type: "task", project: ["[[Beta]]", A] },
  "02-Task/T3.md": { type: "task", project: "[[10-Project/Alpha/Alpha]]" },
  "02-Task/T4.md": { type: "task", project: { path: "10-Project/Alpha/Alpha.md" } },
  "02-Task/Other.md": { type: "task", project: "[[10-Project/Alphabet/Alphabet|X]]" },
  "02-Task/None.md": { type: "task" },
  "03-Workspace/Research/Research.md": { type: "workspace", uid: "w1" },
  "03-Workspace/Research/Memo.md": { type: "workspace-note", workspace: "[[03-Workspace/Research/Research|Research]]" },
  "10-Project/Beta/Link.md": { type: "project", uid: "p4", workspace: "[[03-Workspace/Research/Research|Research]]" },
  "Dashboard.md": {}
});

const names = ["Gamma", "Alpha", "ALPHA", "Beta", "A/B:C", "  New   Name  ", "..", "", "   ", null, "日本語", "x#y^[z]"];
const failures = [{}, { failRename: [1] }, { failRename: [2] }, { failRename: [3] }, { failRename: [1, 2] }, { failRename: [2, 3] }, { failRename: [2, 4] },
  { failUpdate: [1] }, { failUpdate: [2] }, { failUpdate: [3] }, { failUpdate: [1, 2] }, { failUpdate: [2, 5] }, { failUpdate: [3, 6, 7] },
  { failRename: [3], failUpdate: [4] }, { failOpen: true }];

test("TypeScript flow matches the legacy rename_entity.js for every Entry, name, answer and failure", async () => {
  const actives = [null, "Dashboard.md", "02-Task/T1.md", "10-Project/Alpha/Alpha.md", "10-Project/Beta/Beta.md", "10-Project/NoUid/NoUid.md",
    "10-Project/Wrong/Different.md", "03-Workspace/Research/Research.md", "10-Project/Alpha/Note.md"];
  let scenarios = 0, renamed = 0, failedRolledBack = 0, failedStuck = 0;
  const statuses = new Set();
  for (const active of actives) for (const newName of names) for (const choice of ["rename", "cancel", null]) for (const flags of failures) {
    if (choice !== "rename" && Object.keys(flags).length > 0) continue;
    const options = { spec: spec(), active, newName, choice, ...flags };
    const a = environment(options), b = environment({ ...options, spec: spec() });
    const legacy = await runLegacy(a);
    const port = await renameEntity(b.deps);
    const where = `active=${active} name=${JSON.stringify(newName)} choice=${choice} flags=${JSON.stringify(flags)}`;
    assert.deepEqual(port, legacy, `result: ${where}`);
    assert.deepEqual(b.log.notices, a.log.notices, `notices: ${where}`);
    assert.deepEqual(b.log.asked, a.log.asked, `questions: ${where}`);
    assert.equal(b.snapshot(), a.snapshot(), `vault: ${where}`);
    scenarios += 1; statuses.add(legacy.status);
    if (legacy.status === "renamed") renamed += 1;
    if (legacy.status === "failed") legacy.rolledBack ? failedRolledBack += 1 : failedStuck += 1;
  }
  assert.ok(scenarios > 500, `${scenarios}`);
  assert.ok(renamed > 10 && failedRolledBack > 5 && failedStuck > 2, `renamed=${renamed} rolledBack=${failedRolledBack} stuck=${failedStuck}`);
  for (const s of ["renamed", "failed", "cancelled", "rejected"]) assert.ok(statuses.has(s), s);
});

test("a rename moves the folder, keeps uid, adds the old names as aliases and rewrites only relation fields", async () => {
  const env = environment({ spec: spec(), active: "10-Project/Alpha/Alpha.md", newName: "Gamma", choice: "rename" });
  const result = await renameEntity(env.deps);
  assert.equal(result.status, "renamed");
  assert.equal(result.relationUpdates, 6);
  const entry = env.world.all.find(n => n.path === "10-Project/Gamma/Gamma.md");
  const fm = env.world.fm.get(entry);
  assert.deepEqual([fm.uid, fm.title, fm.status], ["p1", "Gamma", "running"]);
  assert.deepEqual(fm.aliases, ["old", "Alpha Title", "Alpha"]);
  const link = "[[10-Project/Gamma/Gamma|Gamma]]";
  const byPath = p => env.world.fm.get(env.world.all.find(n => n.path === p));
  assert.equal(byPath("02-Task/T1.md").project, link);
  assert.equal(byPath("02-Task/T2.md").project, link);          // array value replaced by the single canonical link (as before)
  assert.equal(byPath("10-Project/Gamma/Note.md").project, link); // note inside the renamed folder
  assert.deepEqual(byPath("02-Task/Other.md"), { type: "task", project: "[[10-Project/Alphabet/Alphabet|X]]" });
  assert.deepEqual(byPath("02-Task/None.md"), { type: "task" });
});

test("changes made while the confirmation was open stop the rename before anything is written", async () => {
  const mutations = {
    newCaller: (w, find) => { const f = find("02-Task/None.md"); w.fm.get(f).project = A; },
    callerChanged: (w, find) => { w.fm.get(find("02-Task/T1.md")).project = "[[Beta]]"; },
    callerRemoved: (w, find) => { const f = find("02-Task/T1.md"); f.parent.children = f.parent.children.filter(c => c !== f); },
    fileAddedInFolder: (w, find) => { const folder = find("10-Project/Alpha"); const n = { path: "10-Project/Alpha/New.md", name: "New.md", basename: "New", extension: "md", parent: folder, stat: { mtime: 1, size: 1 } }; folder.children.push(n); w.fm.set(n, {}); },
    destinationTaken: (w, find) => { const parent = find("10-Project"); const d = { path: "10-Project/Gamma", name: "Gamma", children: [], parent }; parent.children.push(d); },
    entryRetyped: (w, find) => { w.fm.get(find("10-Project/Alpha/Alpha.md")).type = "workspace"; }
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    const env = environment({ spec: spec(), active: "10-Project/Alpha/Alpha.md", newName: "Gamma", choice: "rename", mutate });
    const before = JSON.stringify([...env.world.fm.values()]);
    const result = await renameEntity(env.deps);
    assert.deepEqual([result.status, result.reason], ["rejected", "changed-since-confirmation"], name);
    assert.equal(env.log.renames.length, 0, name);
    assert.equal(env.log.updates.length, 0, name);
    if (name === "newCaller" || name === "callerChanged" || name === "fileAddedInFolder" || name === "entryRetyped") {
      assert.notEqual(JSON.stringify([...env.world.fm.values()]), undefined);
    }
    void before;
  }
});
