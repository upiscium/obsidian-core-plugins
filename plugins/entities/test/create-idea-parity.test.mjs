// "Create Idea": the TypeScript flow must create exactly what the legacy create_idea.js creates
// (path, content, notices, questions) for every active note, answer and choice sequence.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createIdea } from "../../../.test-build/entities-create-idea.mjs";

const legacyDir = path.join(import.meta.dirname, "legacy");
const read = name => fs.readFileSync(path.join(legacyDir, name), "utf8");
const helperNames = ["reference_utils", "entity_reference_utils", "entity_meta_utils"];
const TEMPLATE_PATH = "98-System/03-template/01-note/idea-note-template.md";
const files = {
  ...Object.fromEntries(helperNames.map(n => [`98-System/01-script/${n}.js`, read(`${n}.js`)])),
  [TEMPLATE_PATH]: read("idea-note-template.md")
};

const fileOf = p => ({ path: p, basename: p.split("/").pop().replace(/\.md$/, ""), extension: "md" });
const ws = (lifecycle, extra = {}) => ({ type: "workspace", lifecycle, ...extra });
const pj = (status, workspace, extra = {}) => ({ type: "project", status, workspace, ...extra });

const baseVault = () => ({
  "03-Workspace/Research.md": ws("active", { title: "Research" }),
  "03-Workspace/Personal.md": ws("active", { title: "Personal" }),
  "03-Workspace/Old.md": ws("archived", { title: "Old" }),
  "03-Workspace/Rest.md": ws("inactive"),
  "03-Workspace/Note.md": { type: "workspace-note" },
  "10-Project/Alpha.md": pj("running", "[[03-Workspace/Research|Research]]", { title: "Alpha" }),
  "10-Project/Beta.md": pj("planning", "[[03-Workspace/Research|Research]]", { title: "Beta" }),
  "10-Project/Other.md": pj("running", "[[03-Workspace/Personal|Personal]]", { title: "Other" }),
  "10-Project/Stopped.md": pj("stopped", "[[03-Workspace/Research|Research]]", { title: "Stopped" }),
  "10-Project/InOld.md": pj("running", "[[03-Workspace/Old|Old]]", { title: "InOld" }),
  "10-Project/Orphan.md": pj("running", "[[Nowhere]]", { title: "Orphan" }),
  "10-Project/Short.md": pj("running", "Personal", { title: "Short" }),
  "Dashboard.md": {},
  "05-Idea/Taken.md": { type: "idea" },
  "05-Idea/Taken-2.md": { type: "idea" }
});

function environment(vault, activePath, answers, picks) {
  const mdFiles = Object.keys(vault).map(fileOf);
  const byPath = new Map(mdFiles.map(f => [f.path, f]));
  const created = [];
  const log = { notices: [], asked: [], opened: [] };
  const queue = [...picks];
  const answerQueue = [...answers];
  const generate = (file, _s, _sub, alias) => `[[${file.path.replace(/\.md$/, "")}|${alias}]]`;
  const choose = async (prompt, labels, values) => {
    log.asked.push([prompt, labels]);
    const pick = queue.shift();
    return pick === null || pick === undefined ? null : values[pick] ?? null;
  };
  const prompt = async label => { log.asked.push([label]); const a = answerQueue.shift(); return a === undefined ? null : a; };
  const legacyApp = {
    vault: {
      getMarkdownFiles: () => mdFiles,
      getAbstractFileByPath: p => {
        if (files[p]) return { path: p, extension: p.split(".").pop() };
        if (p === "05-Idea") return { children: [] };
        return byPath.get(p) ?? null;
      },
      read: async file => files[file.path],
      createFolder: async () => {},
      create: async (p, content) => { created.push({ path: p, content }); return fileOf(p); }
    },
    metadataCache: { getFileCache: f => ({ frontmatter: vault[f.path] }) },
    fileManager: { generateMarkdownLink: generate },
    workspace: {
      getActiveFile: () => activePath ? byPath.get(activePath) ?? null : null,
      getLeaf: () => ({ openFile: async f => { log.opened.push(f.path); } })
    }
  };
  const tp = { system: { prompt: async label => prompt(label), suggester: async (labels, values, _t, p) => choose(p, labels, values) } };
  const tsDeps = {
    activeFile: () => activePath ? byPath.get(activePath) ?? null : null,
    markdownFiles: () => mdFiles,
    frontmatter: f => vault[f.path],
    makeLink: (t, s, alias) => generate(t, s, undefined, alias),
    choose, prompt,
    readTemplate: async () => files[TEMPLATE_PATH],
    exists: p => byPath.has(p),
    ensureFolder: async () => {},
    create: async (p, content) => { created.push({ path: p, content }); return fileOf(p); },
    open: async f => { log.opened.push(f.path); },
    today: () => "2026-12-01",
    notify: m => log.notices.push(m)
  };
  return { created, log, legacyApp, tp, tsDeps };
}

async function runLegacy(env) {
  const mod = { exports: {} };
  new Function("module", "exports", "app", "window", "Notice", read("create_idea.js"))(mod, mod.exports, env.legacyApp,
    { moment: () => ({ format: () => "2026-12-01" }) }, function Notice(m) { env.log.notices.push(m); });
  await mod.exports(env.tp);
}

test("TypeScript flow creates exactly what the legacy create_idea.js creates", async () => {
  const vault = baseVault();
  const actives = [null, "Dashboard.md", "03-Workspace/Note.md", ...Object.keys(vault).filter(p => !p.startsWith("05-Idea/"))];
  const titles = ["My Idea", "Taken", "a/b:c*?d", "   ", "##", "[[x]]  y", ".", "日本語 の タイトル"];
  const pickSets = [[0], [1], [0, 0], [0, 1], [1, 0], [1, 1], [1, 2], [2, 1], [3], [null], [0, null]];
  let scenarios = 0, createdCount = 0;
  for (const active of actives) for (const picks of pickSets) for (const title of [...titles, null]) {
    const a = environment(vault, active, [title], picks), b = environment(vault, active, [title], picks);
    await runLegacy(a);
    await createIdea(b.tsDeps);
    const where = `active=${active} picks=${JSON.stringify(picks)} title=${JSON.stringify(title)}`;
    assert.deepEqual(b.log.asked, a.log.asked, `questions: ${where}`);
    assert.deepEqual(b.log.notices, a.log.notices, `notices: ${where}`);
    assert.deepEqual(b.created, a.created, `created: ${where}`);
    assert.deepEqual(b.log.opened, a.log.opened, `opened: ${where}`);
    scenarios += 1; createdCount += a.created.length;
  }
  assert.ok(scenarios > 1000);
  assert.ok(createdCount > 100, "scenarios must create notes, not only refuse");
});

test("Workspace / Project Entries preset the context and adopted fields stay empty", async () => {
  const vault = baseVault();
  const fromWorkspace = environment(vault, "03-Workspace/Research.md", ["Idea"], [1]);
  await createIdea(fromWorkspace.tsDeps);
  assert.match(fromWorkspace.created[0].content, /workspace: "\[\[03-Workspace\/Research\|Research\]\]"/);
  assert.match(fromWorkspace.created[0].content, /project: "\[\[10-Project\/Alpha\|Alpha\]\]"/);
  assert.match(fromWorkspace.created[0].content, /status: active\nadopted_project:\nadopted_at:\n/);
  const fromProject = environment(vault, "10-Project/Other.md", ["Idea"], []);
  await createIdea(fromProject.tsDeps);
  assert.equal(fromProject.log.asked.length, 1); // only the title
  assert.match(fromProject.created[0].content, /workspace: "\[\[03-Workspace\/Personal\|Personal\]\]"/);
});

test("an invalid Entry or a stale choice creates nothing", async () => {
  const vault = baseVault();
  for (const active of ["03-Workspace/Old.md", "10-Project/Stopped.md", "10-Project/InOld.md", "10-Project/Orphan.md"]) {
    const env = environment(vault, active, ["Idea"], [0, 0]);
    const result = await createIdea(env.tsDeps);
    assert.equal(result.status, "rejected", active);
    assert.equal(env.created.length, 0, active);
    assert.equal(env.log.asked.length, 0, active);
  }
  // The Workspace is archived while the title is being typed.
  const env = environment(vault, "03-Workspace/Research.md", ["Idea"], [0]);
  const prompt = env.tsDeps.prompt;
  env.tsDeps.prompt = async l => { vault["03-Workspace/Research.md"].lifecycle = "archived"; return prompt(l); };
  assert.equal((await createIdea(env.tsDeps)).reason, "stale-context");
  assert.equal(env.created.length, 0);
});

test("missing template and creation failures are reported without leaking details", async () => {
  const vault = baseVault();
  const noTemplate = environment(vault, "03-Workspace/Research.md", ["Idea"], [0]);
  noTemplate.tsDeps.readTemplate = async () => null;
  assert.equal((await createIdea(noTemplate.tsDeps)).reason, "no-template");
  assert.equal(noTemplate.created.length, 0);

  const failing = environment(vault, "03-Workspace/Research.md", ["Idea"], [0]);
  failing.tsDeps.create = async () => { throw new Error("disk secret"); };
  assert.equal((await createIdea(failing.tsDeps)).reason, "write-failed");
  assert.doesNotMatch(failing.log.notices.join(" "), /secret/);

  const noOpen = environment(vault, "03-Workspace/Research.md", ["Idea"], [0]);
  noOpen.tsDeps.open = async () => { throw new Error("ui"); };
  assert.equal((await createIdea(noOpen.tsDeps)).status, "created");
});
