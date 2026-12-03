// Create Workspace / Project / Workspace Note / Project Note: the TypeScript flows must match the
// four legacy scripts (prompts, notices, created notes and their final frontmatter).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createProjectNote, createWorkspace, createWorkspaceNote, createWorkspaceProject } from "../../../.test-build/entities-create-entity.mjs";

const legacyDir = path.join(import.meta.dirname, "legacy");
const read = name => fs.readFileSync(path.join(legacyDir, name), "utf8");
const templateNames = ["workspace-entry-template", "project-entry-template", "workspace-note-template", "project-note-template"];
const templates = Object.fromEntries(templateNames.map(n => [n, read(`templates/${n}.md`)]));

// The four templates only use flat `key: value` frontmatter.
function frontmatterOf(content) {
  const block = content.match(/^---\n([\s\S]*?)\n---/)[1];
  const fm = {};
  for (const line of block.split("\n")) {
    const [, key, raw] = line.match(/^([\w_]+):\s*(.*)$/);
    fm[key] = raw === "" ? null : raw === "[]" ? [] : raw === "false" ? false : raw === "true" ? true : raw;
  }
  return fm;
}
const folderOf = p => p.split("/").slice(0, -1).join("/");
const noteOf = p => ({ path: p, basename: p.split("/").pop().replace(/\.md$/, ""), extension: "md", parent: { path: folderOf(p) }, parentPath: folderOf(p) });

function environment({ active, vault, answers, missingTemplates = [], folders = ["03-Workspace", "10-Project"], failCreate = false, failUpdate = false }) {
  const notes = new Map(Object.keys(vault).map(p => [p, noteOf(p)]));
  const folderSet = new Set(folders);
  for (const p of notes.keys()) folderSet.add(folderOf(p));
  const store = JSON.parse(JSON.stringify(vault));
  const log = { notices: [], prompts: [], created: [], folders: [], opened: [] };
  const queue = [...answers];
  let uuidCounter = 0;
  const uuid = () => `uuid-${++uuidCounter}`;
  const prompt = async label => { log.prompts.push(label); const a = queue.shift(); return a === undefined ? null : a; };
  const exists = p => notes.has(p) || folderSet.has(p);
  const createFolder = async p => { folderSet.add(p); log.folders.push(p); };
  const createNote = async (p, content) => {
    if (failCreate) return null;
    const note = noteOf(p);
    notes.set(p, note); store[p] = frontmatterOf(content);
    log.created.push({ path: p, content });
    return note;
  };
  const update = async (file, fn) => { if (failUpdate) throw new Error("secret"); fn(store[file.path]); };
  const generate = (target, source) => `[[${target.path.replace(/\.md$/, "")}|${target.basename}]]`;
  const activeNote = active ? notes.get(active) ?? null : null;

  const legacyApp = {
    workspace: { getActiveFile: () => activeNote },
    vault: {
      getAbstractFileByPath: p => notes.get(p) ?? (folderSet.has(p) ? { path: p, children: [] } : null),
      createFolder: async p => { await createFolder(p); return { path: p, children: [] }; }
    },
    metadataCache: { getFileCache: f => ({ frontmatter: store[f.path] }) },
    fileManager: { generateMarkdownLink: generate, processFrontMatter: update }
  };
  const tp = { system: { prompt },
    file: {
      find_tfile: name => missingTemplates.includes(name) ? null : { name },
      create_new: async (template, filename, open, folder) => {
        const p = `${folder.path}/${filename}.md`;
        const note = await createNote(p, templates[template.name]);
        if (note && open) log.opened.push(p);
        return note;
      }
    } };
  const deps = {
    activeFile: () => activeNote,
    frontmatter: f => store[f.path],
    prompt,
    readTemplate: async name => missingTemplates.includes(name) ? null : templates[name],
    exists, createFolder,
    create: async (p, content) => { const n = await createNote(p, content); if (n) log.opened.push(p); return n; },
    open: async () => {},
    update, makeLink: generate, uuid, notify: m => log.notices.push(m)
  };
  return { log, store, legacyApp, tp, deps, uuid };
}

async function runLegacy(file, env) {
  const mod = { exports: {} };
  new Function("module", "exports", "app", "Notice", "crypto", read(file))(mod, mod.exports, env.legacyApp,
    function Notice(m) { env.log.notices.push(m); }, { randomUUID: env.uuid });
  await mod.exports(env.tp);
}

const vault = () => ({
  "03-Workspace/Research/Research.md": { type: "workspace", lifecycle: "active", title: "Research" },
  "03-Workspace/Rest/Rest.md": { type: "workspace", lifecycle: "inactive" },
  "03-Workspace/Old/Old.md": { type: "workspace", lifecycle: "archived" },
  "03-Workspace/Bare/Bare.md": { type: "workspace" },
  "03-Workspace/Research/Existing.md": { type: "workspace-note" },
  "10-Project/Alpha/Alpha.md": { type: "project", status: "running", workspace: "[[03-Workspace/Research/Research|Research]]" },
  "10-Project/NoWs/NoWs.md": { type: "project", status: "running" },
  "10-Project/Alpha/Taken.md": { type: "project-note" },
  "Dashboard.md": {}
});
const names = ["Alpha", "My Note", "a/b:c*?d", "  ", "..", ".", "A    B", "Existing", "Taken", "Research", "日本語", "x#y^[z]", null, ""];
const commands = [
  ["create_workspace.js", createWorkspace, ["Dashboard.md", null]],
  ["create_workspace_project.js", createWorkspaceProject, [null, ...Object.keys(vault())]],
  ["create_workspace_note.js", createWorkspaceNote, [null, ...Object.keys(vault())]],
  ["create_project_note.js", createProjectNote, [null, ...Object.keys(vault())]]
];
const snapshot = env => JSON.stringify({ created: env.log.created, store: env.store, folders: env.log.folders });

for (const [file, flow, actives] of commands) {
  test(`${file}: TypeScript flow matches the legacy script`, async () => {
    let scenarios = 0, created = 0;
    for (const active of actives) for (const name of names) for (const extra of [{}, { missingTemplates: templateNames },
      { folders: ["10-Project"] }, { folders: [] }, { failCreate: true }]) {
      const options = { active, vault: vault(), answers: [name], ...extra };
      const a = environment(options), b = environment({ ...options, vault: vault() });
      await runLegacy(file, a);
      await flow(b.deps);
      const where = `${file} active=${active} name=${JSON.stringify(name)} extra=${JSON.stringify(extra)}`;
      assert.deepEqual(b.log.prompts, a.log.prompts, `prompts: ${where}`);
      assert.deepEqual(b.log.notices, a.log.notices, `notices: ${where}`);
      assert.equal(snapshot(b), snapshot(a), `result: ${where}`);
      assert.deepEqual(b.log.opened, a.log.opened, `opened: ${where}`);
      scenarios += 1; created += a.log.created.length;
    }
    assert.ok(scenarios > 100);
    assert.ok(created > 5, "scenarios must create notes, not only refuse");
  });
}

test("created Workspace / Project get type, uid, title and a link to their parent", async () => {
  const env = environment({ active: "Dashboard.md", vault: vault(), answers: ["New WS"] });
  await createWorkspace(env.deps);
  assert.deepEqual(env.store["03-Workspace/New WS/New WS.md"], { type: "workspace", lifecycle: "active", uid: "ws_uuid-1", title: "New WS", aliases: [] });

  const project = environment({ active: "03-Workspace/Research/Research.md", vault: vault(), answers: ["Gamma"] });
  await createWorkspaceProject(project.deps);
  const fm = project.store["10-Project/Gamma/Gamma.md"];
  assert.equal(fm.type, "project"); assert.equal(fm.uid, "prj_uuid-1"); assert.equal(fm.title, "Gamma");
  assert.equal(fm.workspace, "[[03-Workspace/Research/Research|Research]]");
  assert.equal(fm.status, "planning");

  const note = environment({ active: "10-Project/NoWs/NoWs.md", vault: vault(), answers: ["Memo"] });
  await createProjectNote(note.deps);
  assert.equal(note.store["10-Project/NoWs/Memo.md"].workspace, null);
});

test("archived or inactive Workspaces cannot get Projects; existing notes are never overwritten", async () => {
  for (const active of ["03-Workspace/Rest/Rest.md", "03-Workspace/Old/Old.md", "03-Workspace/Bare/Bare.md"]) {
    const env = environment({ active, vault: vault(), answers: ["Gamma"] });
    assert.equal((await createWorkspaceProject(env.deps)).reason, "workspace-not-active");
    assert.equal(env.log.created.length, 0);
    assert.equal(env.log.prompts.length, 0);
  }
  const env = environment({ active: "03-Workspace/Research/Research.md", vault: vault(), answers: ["Existing"] });
  assert.equal((await createWorkspaceNote(env.deps)).reason, "exists");
  assert.equal(env.log.created.length, 0);
});

test("a failed frontmatter initialization is reported without leaking details", async () => {
  const env = environment({ active: "Dashboard.md", vault: vault(), answers: ["Fresh"], failUpdate: true });
  const result = await createWorkspace(env.deps);
  assert.equal(result.reason, "init-failed");
  assert.doesNotMatch(env.log.notices.join(" "), /secret/);
  assert.ok(env.log.notices.some(n => n.includes("プロパティの初期化に失敗")));
});
