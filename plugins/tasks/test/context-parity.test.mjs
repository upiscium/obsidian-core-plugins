// "Set Task Workspace / Project": the TypeScript flow must match the legacy select_task_context.js
// (labels, notices, resulting frontmatter) for every active note and every choice sequence,
// and must refuse stale writes.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { selectTaskContext } from "../../../.test-build/tasks-context.mjs";

const legacyDir = path.join(import.meta.dirname, "legacy");
const read = name => fs.readFileSync(path.join(legacyDir, name), "utf8");
const helperNames = ["reference_utils", "entity_reference_utils", "task_meta_utils", "entity_meta_utils"];
const helpers = Object.fromEntries(helperNames.map(n => [`98-System/01-script/${n}.js`, read(`${n}.js`)]));
const fileOf = p => ({ path: p, basename: p.split("/").pop().replace(/\.md$/, ""), extension: "md" });
const ws = (lifecycle, extra = {}) => ({ type: "workspace", lifecycle, ...extra });
const pj = (status, workspace, extra = {}) => ({ type: "project", status, workspace, ...extra });

const baseVault = () => ({
  "03-Workspace/Active.md": ws("active", { title: "あくてぃぶ" }),
  "03-Workspace/Inactive.md": ws("inactive", { title: "Inactive" }),
  "03-Workspace/Archived.md": ws("archived"),
  "03-Workspace/Unknown.md": ws("wrong"),
  "03-Workspace/Note.md": { type: "workspace-note" },
  "10-Project/Plan.md": pj("planning", "[[03-Workspace/Active|A]]", { title: "Plan" }),
  "10-Project/Run.md": pj("running", "[[03-Workspace/Active|A]]"),
  "10-Project/Stopped.md": pj("stopped", "[[03-Workspace/Inactive|I]]", { title: "Stopped" }),
  "10-Project/Stable.md": pj("stable", "[[03-Workspace/Inactive|I]]", { title: "Stable" }),
  "10-Project/Done.md": pj("done", "[[03-Workspace/Active|A]]", { title: "Done" }),
  "10-Project/Cancelled.md": pj("cancelled", "[[03-Workspace/Active|A]]", { title: "Cancelled" }),
  "10-Project/ShortRef.md": pj("running", "Active", { title: "Short" }),
  "10-Project/Orphan.md": pj("running", "[[Nowhere]]", { title: "Orphan" }),
  "02-Task/T1.md": { type: "task", status: "todo", workspace: null, project: null },
  "02-Task/T2.md": { type: "task", status: "todo", workspace: "[[03-Workspace/Archived|Archived]]", project: "[[10-Project/Done|Done]]" },
  "02-Task/Pack.md": { type: "task-pack" },
  "05-Idea/Idea.md": { type: "idea" }
});

function environment(vault, activePath, picks) {
  const files = Object.keys(vault).map(fileOf);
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
  const legacyApp = {
    workspace: { getActiveFile: () => activePath ? byPath.get(activePath) ?? null : null },
    vault: { getMarkdownFiles: () => files, getAbstractFileByPath: p => helpers[p] ? { path: p, extension: "js" } : byPath.get(p) ?? null, read: async f => helpers[f.path] },
    metadataCache: { getFileCache: f => ({ frontmatter: store[f.path] }) },
    fileManager: { generateMarkdownLink: generate, processFrontMatter: update }
  };
  const tp = { system: { suggester: async (labels, values, _t, prompt) => choose(prompt, labels, values) } };
  const tsDeps = {
    activeFile: () => activePath ? byPath.get(activePath) ?? null : null,
    markdownFiles: () => files,
    frontmatter: f => store[f.path],
    makeLink: (target, _s, alias) => generate(target, _s, undefined, alias),
    choose, update, notify: m => log.notices.push(m)
  };
  return { store, log, legacyApp, tp, tsDeps };
}

async function runLegacy(env) {
  const mod = { exports: {} };
  new Function("module", "exports", "app", "Notice", read("select_task_context.js"))(mod, mod.exports, env.legacyApp,
    function Notice(m) { env.log.notices.push(m); });
  await mod.exports(env.tp);
}

test("TypeScript flow matches the legacy select_task_context.js for every note and choice sequence", async () => {
  const vault = baseVault();
  let scenarios = 0;
  const sequences = [[null], [0], [0, 0], [1], [1, 0], [1, 1], [1, 2], [2], [2, 1], [2, 2], [3], [3, 1], [4], [5], [6], [1, null], [2, null]];
  for (const active of [null, "05-Idea/Idea.md", ...Object.keys(vault)]) {
    for (const picks of sequences) {
      const a = environment(vault, active, picks), b = environment(vault, active, picks);
      await runLegacy(a);
      await selectTaskContext(b.tsDeps);
      const where = `active=${active} picks=${JSON.stringify(picks)}`;
      assert.deepEqual(b.log.asked, a.log.asked, `questions: ${where}`);
      assert.deepEqual(b.log.notices, a.log.notices, `notices: ${where}`);
      assert.deepEqual(b.store, a.store, `result: ${where}`);
      scenarios += 1;
    }
  }
  assert.ok(scenarios > 300);
});

test("only workspace and project are written, project-less Workspaces and 'none' are handled", async () => {
  const vault = baseVault(); vault["02-Task/T1.md"].keep = "me";
  const none = environment(vault, "02-Task/T2.md", [0]);
  assert.deepEqual(await selectTaskContext(none.tsDeps), { status: "updated" });
  assert.deepEqual(none.store["02-Task/T2.md"], { type: "task", status: "todo", workspace: null, project: null });

  const lonely = { "03-Workspace/Empty.md": ws("active", { title: "Empty" }), "02-Task/T1.md": { type: "task", status: "todo", keep: "me" } };
  const noProjects = environment(lonely, "02-Task/T1.md", ["Empty"]);
  assert.deepEqual(await selectTaskContext(noProjects.tsDeps), { status: "updated" });
  assert.equal(noProjects.store["02-Task/T1.md"].keep, "me");
  assert.equal(noProjects.store["02-Task/T1.md"].project, null);
  assert.match(noProjects.store["02-Task/T1.md"].workspace, /Empty/);
  assert.equal(noProjects.log.notices[0], "Workspaceを設定しました。所属ProjectがないためProjectは未設定です: Empty");

  const cancelled = environment(vault, "02-Task/T1.md", [null]);
  assert.equal((await selectTaskContext(cancelled.tsDeps)).status, "cancelled");
  assert.equal(cancelled.log.writes, 0);
});

test("a Task changed, or a Workspace/Project that became ineligible, while choosing is not written", async () => {
  const mutateDuring = (vault, activePath, picks, mutate, atCall = 1) => {
    const env = environment(vault, activePath, picks);
    const choose = env.tsDeps.choose;
    let calls = 0;
    // The change lands while the `atCall`-th chooser is open (after its list was built).
    env.tsDeps.choose = async (...args) => { calls += 1; if (calls === atCall) mutate(env.store); return choose(...args); };
    return env;
  };
  const vault = baseVault();
  const changedTask = mutateDuring(vault, "02-Task/T1.md", ["あくてぃぶ", "Plan"], s => { s["02-Task/T1.md"].workspace = "[[03-Workspace/Inactive|x]]"; });
  assert.equal((await selectTaskContext(changedTask.tsDeps)).reason, "stale-content");
  assert.equal(changedTask.log.writes, 0);

  const archivedWs = mutateDuring(vault, "02-Task/T1.md", ["あくてぃぶ", "Plan"], s => { s["03-Workspace/Active.md"].lifecycle = "archived"; });
  assert.equal((await selectTaskContext(archivedWs.tsDeps)).reason, "stale-choice");
  assert.equal(archivedWs.log.writes, 0);

  const doneProject = mutateDuring(vault, "02-Task/T1.md", ["あくてぃぶ", "Plan"], s => { s["10-Project/Plan.md"].status = "done"; }, 2);
  assert.equal((await selectTaskContext(doneProject.tsDeps)).reason, "stale-choice");
  assert.equal(doneProject.log.writes, 0);

  const moved = environment(vault, "02-Task/T1.md", ["あくてぃぶ", "Plan"]);
  const other = { path: "02-Task/T2.md", basename: "T2", extension: "md" };
  const original = moved.tsDeps.choose;
  let current = moved.tsDeps.activeFile();
  moved.tsDeps.activeFile = () => current;
  moved.tsDeps.choose = async (...a) => { current = other; return original(...a); };
  assert.equal((await selectTaskContext(moved.tsDeps)).reason, "stale-file");
  assert.equal(moved.log.writes, 0);
});

test("write failures are reported without leaking details", async () => {
  const env = environment(baseVault(), "02-Task/T1.md", [0]);
  env.tsDeps.update = async () => { throw new Error("disk secret"); };
  assert.equal((await selectTaskContext(env.tsDeps)).reason, "write-failed");
  assert.doesNotMatch(env.log.notices.join(" "), /secret/);
});
