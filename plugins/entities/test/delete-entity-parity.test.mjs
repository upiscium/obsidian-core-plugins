// "Delete Project / Workspace": the TypeScript flow must match the legacy delete_entity.js, including
// changes made to the folder while the confirmation was open.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { deleteEntity } from "../../../.test-build/entities-delete.mjs";

const legacySource = fs.readFileSync(path.join(import.meta.dirname, "legacy", "delete_entity.js"), "utf8");

function buildTree(paths) {
  const nodes = new Map();
  const root = { path: "/", children: [], parent: null };
  nodes.set("", root);
  const ensureFolder = p => {
    if (nodes.has(p)) return nodes.get(p);
    const parentPath = p.split("/").slice(0, -1).join("/");
    const parent = ensureFolder(parentPath);
    const node = { path: p, name: p.split("/").pop(), children: [], parent };
    parent.children.push(node); nodes.set(p, node);
    return node;
  };
  for (const p of paths) {
    const parent = ensureFolder(p.split("/").slice(0, -1).join("/"));
    const name = p.split("/").pop();
    const node = { path: p, name, basename: name.replace(/\.md$/, ""), extension: name.split(".").pop(), parent, stat: { mtime: 1, size: 5 } };
    parent.children.push(node); nodes.set(p, node);
  }
  return nodes;
}
const detach = node => { node.parent.children = node.parent.children.filter(c => c !== node); };

const vaultPaths = () => [
  "10-Project/Alpha/Alpha.md", "10-Project/Alpha/Note.md", "10-Project/Alpha/sub/deep/Deep.md", "10-Project/Alpha/sub/pic.png",
  "10-Project/Beta/Beta.md", "10-Project/Beta/Other.md",
  "10-Project/Wrong/Different.md",
  "03-Workspace/Research/Research.md", "03-Workspace/Research/Memo.md",
  "03-Workspace/Lonely/Lonely.md",
  "05-Idea/Idea.md", "Dashboard.md"
];
const frontmatterOf = {
  "10-Project/Alpha/Alpha.md": { type: "project" }, "10-Project/Beta/Beta.md": { type: "project" },
  "10-Project/Wrong/Different.md": { type: "project" }, "03-Workspace/Research/Research.md": { type: "workspace" },
  "03-Workspace/Lonely/Lonely.md": { type: "workspace" }, "05-Idea/Idea.md": { type: "idea" }, "10-Project/Alpha/Note.md": { type: "project-note" },
  "Dashboard.md": {}
};

function environment({ active, answerFor, mutate, trashFails = false, promptMissing = false }) {
  const nodes = buildTree(vaultPaths());
  const log = { notices: [], trashed: [], prompts: [] };
  const world = { nodes, detach, setActive: n => { activeNode = n; }, store: structuredClone(frontmatterOf) };
  let activeNode = active ? nodes.get(active) ?? null : null;
  const trash = async (entry, system) => {
    if (system !== false) throw new Error("must be the local trash");
    if (trashFails) throw new Error("trash failed");
    detach(entry); log.trashed.push(entry.path);
  };
  const prompt = async label => {
    log.prompts.push(label);
    mutate?.(world);
    return answerFor(label);
  };
  const app = {
    workspace: { getActiveFile: () => activeNode },
    vault: { trash, getAbstractFileByPath: p => { for (const n of nodes.values()) if (n.path === p && n.parent && n.parent.children.includes(n)) return n; return null; } },
    metadataCache: { getFileCache: f => ({ frontmatter: world.store[f.path] }) }
  };
  const tp = promptMissing ? { system: {} } : { system: { prompt } };
  const deps = {
    activeFile: () => activeNode,
    entryAt: p => app.vault.getAbstractFileByPath(p),
    frontmatter: f => world.store[f.path],
    prompt: (token, summary) => { assert.ok(Number.isInteger(summary.files) && Number.isInteger(summary.subfolders)); return prompt(`Type ${token}`); },
    trash: e => trash(e, false),
    notify: m => log.notices.push(m)
  };
  return { log, tp, deps, app, world };
}

async function runLegacy(env) {
  const mod = { exports: {} };
  new Function("module", "exports", legacySource)(mod, mod.exports);
  return mod.exports(env.tp, { app: env.app, Notice: function Notice(m) { env.log.notices.push(m); } });
}

const answers = { token: l => l.replace("Type ", ""), wrong: () => "DELETE", cancel: () => null };
const interferences = {
  none: undefined,
  fileAdded: w => { const f = w.nodes.get("10-Project/Alpha"); const n = { path: "10-Project/Alpha/New.md", name: "New.md", basename: "New", extension: "md", parent: f, stat: { mtime: 1, size: 1 } }; f.children.push(n); },
  fileRemoved: w => { const n = w.nodes.get("10-Project/Alpha/Note.md"); w.detach(n); },
  fileEdited: w => { w.nodes.get("10-Project/Alpha/Note.md").stat = { mtime: 2, size: 5 }; },
  entryRetyped: w => { w.store["10-Project/Alpha/Alpha.md"] = { type: "idea" }; },
  switched: w => { w.setActive(w.nodes.get("Dashboard.md")); },
  folderDetached: w => { w.detach(w.nodes.get("10-Project/Alpha")); },
  brokenParent: w => { w.nodes.get("10-Project/Alpha/sub/pic.png").parent = null; },
  entryNotInFolder: w => { const f = w.nodes.get("10-Project/Alpha"); f.children = f.children.filter(c => c.path !== "10-Project/Alpha/Alpha.md"); }
};

test("TypeScript flow matches the legacy delete_entity.js for every note, answer and interference", async () => {
  const actives = [null, ...vaultPaths()];
  let scenarios = 0, trashed = 0;
  const statuses = new Set();
  for (const active of actives) for (const [answerName, answerFor] of Object.entries(answers))
    for (const [name, mutate] of Object.entries(interferences)) for (const flags of [{}, { trashFails: true }]) {
      const a = environment({ active, answerFor, mutate, ...flags }), b = environment({ active, answerFor, mutate, ...flags });
      const legacy = await runLegacy(a);
      const port = await deleteEntity(b.deps);
      const where = `active=${active} answer=${answerName} interference=${name} flags=${JSON.stringify(flags)}`;
      assert.deepEqual(port, legacy, `result: ${where}`);
      assert.deepEqual(b.log.notices, a.log.notices, `notices: ${where}`);
      assert.deepEqual(b.log.trashed, a.log.trashed, `trashed: ${where}`);
      assert.deepEqual(b.log.prompts, a.log.prompts, `prompts: ${where}`);
      scenarios += 1; trashed += a.log.trashed.length;
      statuses.add(legacy.ok ? "ok" : legacy.reason);
    }
  assert.ok(scenarios > 300 && trashed > 5, `${scenarios} scenarios, ${trashed} trashed`);
  for (const s of ["ok", "no-active-entry", "unsupported-type", "noncanonical-path", "cancelled", "changed-since-confirmation", "trash-failed"]) {
    assert.ok(statuses.has(s), `${s} not exercised: ${[...statuses]}`);
  }
});

test("the whole folder is trashed once, other entities are untouched, and the counts are reported", async () => {
  const env = environment({ active: "10-Project/Alpha/Alpha.md", answerFor: answers.token });
  const result = await deleteEntity(env.deps);
  assert.deepEqual(result, { ok: true, path: "10-Project/Alpha", files: 4, subfolders: 2 });
  assert.deepEqual(env.log.trashed, ["10-Project/Alpha"]);
  assert.ok(env.world.nodes.get("10-Project/Beta").parent.children.length >= 2);
});
