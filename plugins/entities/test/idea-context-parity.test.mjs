// "Set Idea Workspace / Project": the TypeScript flow must match the legacy select_idea_context.js
// (questions, notices, resulting frontmatter) and must refuse stale or adopted writes.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { selectIdeaContext } from "../../../.test-build/entities-idea-context.mjs";

const legacyDir = path.join(import.meta.dirname, "legacy");
const read = name => fs.readFileSync(path.join(legacyDir, name), "utf8");
const helpers = Object.fromEntries(["reference_utils", "entity_reference_utils", "entity_meta_utils"]
  .map(n => [`98-System/01-script/${n}.js`, read(`${n}.js`)]));
const fileOf = (p, extension = "md") => ({ path: p, basename: p.split("/").pop().replace(/\.[^.]+$/, ""), extension });
const ws = (lifecycle, extra = {}) => ({ type: "workspace", lifecycle, ...extra });
const pj = (status, workspace, extra = {}) => ({ type: "project", status, workspace, ...extra });
const idea = (extra = {}) => ({ type: "idea", title: "T", status: "active", workspace: "[[03-Workspace/Research|Research]]", project: "", adopted_project: "", adopted_at: "", ...extra });

const baseVault = () => ({
  "03-Workspace/Research.md": ws("active", { title: "Research" }),
  "03-Workspace/Personal.md": ws("active", { title: "Personal" }),
  "03-Workspace/Old.md": ws("archived"),
  "10-Project/Alpha.md": pj("running", "[[03-Workspace/Research|Research]]", { title: "Alpha" }),
  "10-Project/Beta.md": pj("planning", "[[03-Workspace/Research|Research]]", { title: "Beta" }),
  "10-Project/Other.md": pj("running", "[[03-Workspace/Personal|Personal]]", { title: "Other" }),
  "10-Project/Stopped.md": pj("stopped", "[[03-Workspace/Research|Research]]", { title: "Stopped" }),
  "05-Idea/Free.md": idea(),
  "05-Idea/Related.md": idea({ project: "[[10-Project/Alpha|Alpha]]" }),
  "05-Idea/Adopted.md": idea({ status: "adopted", adopted_project: "[[10-Project/Alpha|Alpha]]", adopted_at: "2026-11-01" }),
  "05-Idea/Legacy.md": idea({ status: "adopted" }),
  "05-Idea/PartialProject.md": idea({ adopted_project: "[[10-Project/Alpha|Alpha]]" }),
  "05-Idea/PartialDate.md": idea({ adopted_at: "2026-11-01" }),
  "05-Idea/Archived.md": idea({ status: "archived" }),
  "05-Idea/NotIdea.md": { type: "memo" },
  "Elsewhere/Idea.md": idea(),
  "Dashboard.md": {}
});

function environment(vault, activePath, picks, { extension } = {}) {
  const files = Object.keys(vault).map(p => fileOf(p));
  const byPath = new Map(files.map(f => [f.path, f]));
  const store = JSON.parse(JSON.stringify(vault));
  const log = { notices: [], asked: [], writes: 0 };
  const queue = [...picks];
  const choose = async (prompt, labels, values) => {
    log.asked.push([prompt, labels]);
    const pick = queue.shift();
    if (typeof pick === "string") return values[labels.indexOf(pick)] ?? null;
    return pick === null || pick === undefined ? null : values[pick] ?? null;
  };
  const generate = (file, _s, _sub, alias) => `[[${file.path.replace(/\.md$/, "")}|${alias}]]`;
  const update = async (file, fn) => { fn(store[file.path]); log.writes += 1; };
  const activeFile = () => activePath ? (extension ? fileOf(activePath, extension) : byPath.get(activePath) ?? null) : null;
  const active = activeFile();
  const legacyApp = {
    workspace: { getActiveFile: () => active },
    vault: { getMarkdownFiles: () => files, getAbstractFileByPath: p => helpers[p] ? { path: p, extension: "js" } : byPath.get(p) ?? null, read: async f => helpers[f.path] },
    metadataCache: { getFileCache: f => ({ frontmatter: store[f.path] }) },
    fileManager: { generateMarkdownLink: generate, processFrontMatter: update }
  };
  const tp = { app: legacyApp, obsidian: { Notice: function Notice(m) { log.notices.push(m); } },
    system: { suggester: async (labels, values, _t, prompt) => choose(prompt, labels, values) } };
  const tsDeps = {
    activeFile: () => active, markdownFiles: () => files, frontmatter: f => store[f.path],
    makeLink: (t, s, alias) => generate(t, s, undefined, alias), choose, update, notify: m => log.notices.push(m)
  };
  return { store, log, tp, tsDeps };
}

async function runLegacy(env) {
  const mod = { exports: {} };
  new Function("module", "exports", "app", "Notice", read("select_idea_context.js"))(mod, mod.exports, env.tp.app, env.tp.obsidian.Notice);
  await mod.exports(env.tp);
}

test("TypeScript flow matches the legacy select_idea_context.js for every note and choice sequence", async () => {
  const vault = baseVault();
  const sequences = [[null], [0], [1], [0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [0, null], [5], ["Research", "Alpha"], ["Personal", "Other"], ["Research", "Beta"]];
  let scenarios = 0, written = 0;
  for (const active of [null, ...Object.keys(vault)]) for (const picks of sequences) for (const extension of [undefined, "png"]) {
    if (extension && active !== "05-Idea/Free.md") continue;
    const a = environment(vault, active, picks, { extension }), b = environment(vault, active, picks, { extension });
    await runLegacy(a);
    await selectIdeaContext(b.tsDeps);
    const where = `active=${active} picks=${JSON.stringify(picks)} ext=${extension}`;
    assert.deepEqual(b.log.asked, a.log.asked, `questions: ${where}`);
    assert.deepEqual(b.log.notices, a.log.notices, `notices: ${where}`);
    assert.deepEqual(b.store, a.store, `result: ${where}`);
    scenarios += 1; written += a.log.writes;
  }
  assert.ok(scenarios > 200);
  assert.ok(written > 10, "scenarios must update Ideas, not only refuse");
});

test("only workspace and project are written; adopted / archived-history Ideas are never touched", async () => {
  const vault = baseVault(); vault["05-Idea/Free.md"].keep = "me";
  const env = environment(vault, "05-Idea/Free.md", ["Personal", "Other"]);
  const result = await selectIdeaContext(env.tsDeps);
  assert.equal(result.status, "updated");
  assert.deepEqual(env.store["05-Idea/Free.md"], { ...vault["05-Idea/Free.md"], workspace: "[[03-Workspace/Personal|Personal]]", project: "[[10-Project/Other|Other]]" });
  for (const locked of ["05-Idea/Adopted.md", "05-Idea/Legacy.md", "05-Idea/PartialProject.md", "05-Idea/PartialDate.md"]) {
    const e = environment(vault, locked, ["Personal"]);
    assert.equal((await selectIdeaContext(e.tsDeps)).reason, "adoption-locked", locked);
    assert.equal(e.log.writes, 0, locked);
    assert.equal(e.log.asked.length, 0, locked);
  }
});

test("adoption, edits or an ineligible choice while choosing never overwrite the Idea", async () => {
  const run = (mutate, picks = ["Research", "Alpha"], atCall = 1) => {
    const env = environment(baseVault(), "05-Idea/Free.md", picks);
    const choose = env.tsDeps.choose; let calls = 0;
    env.tsDeps.choose = async (...a) => { calls += 1; if (calls === atCall) mutate(env.store); return choose(...a); };
    return env;
  };
  const adopted = run(s => { s["05-Idea/Free.md"].status = "adopted"; s["05-Idea/Free.md"].adopted_project = "[[10-Project/Alpha|Alpha]]"; s["05-Idea/Free.md"].adopted_at = "2026-11-01"; });
  assert.equal((await selectIdeaContext(adopted.tsDeps)).reason, "adoption-locked");
  assert.equal(adopted.log.writes, 0);

  const edited = run(s => { s["05-Idea/Free.md"].project = "[[10-Project/Beta|Beta]]"; });
  assert.equal((await selectIdeaContext(edited.tsDeps)).reason, "stale-content");
  assert.equal(edited.log.writes, 0);

  const archivedWs = run(s => { s["03-Workspace/Research.md"].lifecycle = "archived"; });
  assert.equal((await selectIdeaContext(archivedWs.tsDeps)).reason, "stale-choice");
  assert.equal(archivedWs.log.writes, 0);

  const doneProject = run(s => { s["10-Project/Alpha.md"].status = "done"; }, ["Research", "Alpha"], 2);
  assert.equal((await selectIdeaContext(doneProject.tsDeps)).reason, "stale-choice");
  assert.equal(doneProject.log.writes, 0);

  const moved = environment(baseVault(), "05-Idea/Free.md", ["Research", "Alpha"]);
  let current = moved.tsDeps.activeFile(); const choose = moved.tsDeps.choose;
  moved.tsDeps.activeFile = () => current;
  moved.tsDeps.choose = async (...a) => { current = { path: "05-Idea/Related.md", basename: "Related", extension: "md" }; return choose(...a); };
  assert.equal((await selectIdeaContext(moved.tsDeps)).reason, "stale-file");
  assert.equal(moved.log.writes, 0);
});

test("write failures are reported without leaking details", async () => {
  const env = environment(baseVault(), "05-Idea/Free.md", ["Research", "Alpha"]);
  env.tsDeps.update = async () => { throw new Error("disk secret"); };
  assert.equal((await selectIdeaContext(env.tsDeps)).reason, "write-failed");
  assert.doesNotMatch(env.log.notices.join(" "), /secret/);
});
