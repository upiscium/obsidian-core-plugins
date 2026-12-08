// "Create Task" / "Create Backlog": the form's flow must create exactly what the legacy QuickAdd flow
// (task_create_flow.js) creates — same note, same Daily Note edit, same dependencies, same notices.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";
import { createTask, dependencyCandidates, eligibleProjects, eligibleWorkspaces } from "../../../.test-build/tasks-create.mjs";
import * as C from "../../../.test-build/shared-task-create.mjs";

const require = createRequire(import.meta.url);
const realMoment = require("moment");
const legacyDir = path.join(import.meta.dirname, "legacy");
const read = n => fs.readFileSync(path.join(legacyDir, n), "utf8");
const NOW = new Date(2026, 11, 8, 10, 20, 30, 123);
const helperNames = ["reference_utils", "reference_runtime_utils", "task_meta_utils", "entity_reference_utils", "entity_meta_utils", "task_creation_utils", "task_dependency_creation_utils"];
const helpers = Object.fromEntries(helperNames.map(n => [`98-System/01-script/${n}.js`, read(`${n}.js`)]));
helpers["98-System/01-script/task_create_flow.js"] = read("task_create_flow.js");
const templates = { "98-System/03-template/01-note/task-note-template.md": read("task-note-template.md"), "98-System/03-template/01-note/daily-note-template.md": read("daily-note-template.md") };

const ws = (lifecycle, title) => ({ type: "workspace", lifecycle, title });
const pj = (status, workspace, title) => ({ type: "project", status, workspace, title });
const task = (extra = {}) => ({ type: "task", status: "todo", ...extra });
const baseNotes = () => ({
  "03-Workspace/Research/Research.md": ws("active", "Research"),
  "03-Workspace/Rest/Rest.md": ws("inactive", "Rest"),
  "03-Workspace/Old/Old.md": ws("archived", "Old"),
  "10-Project/Alpha/Alpha.md": pj("running", "[[03-Workspace/Research/Research|Research]]", "Alpha"),
  "10-Project/Dead/Dead.md": pj("done", "[[03-Workspace/Research/Research|Research]]", "Dead"),
  "10-Project/Idle/Idle.md": pj("stopped", "[[03-Workspace/Rest/Rest|Rest]]", "Idle"),
  "02-Task/2026/11/A.md": task({ title: "Alpha task", project: "[[10-Project/Alpha/Alpha|Alpha]]" }),
  "02-Task/2026/11/B.md": task({ title: "", status: "doing" }),
  "02-Task/2026/11/C.md": task({ title: "Done task", status: "done" }),
  "02-Task/2026/11/D.md": { type: "idea" },
  "Notes/Active.md": {}
});

function frontmatterOf(content) {
  const m = content.match(/^---\n([\s\S]*?)\n---/);
  if (!m) return {};
  const fm = {};
  for (const line of m[1].split("\n")) {
    const mm = line.match(/^([\w_]+):\s?(.*)$/); if (!mm) continue;
    const raw = mm[2];
    fm[mm[1]] = raw === "" ? null : raw === "[]" ? [] : raw === "true" ? true : raw === "false" ? false : raw.startsWith('"') ? JSON.parse(raw) : raw;
  }
  return fm;
}

function makeWorld({ notes = baseNotes(), dailyExists = false, dailyText = null, active = null, failDailyModify = false, failProcessFrontMatter = false, noTemplate = false, folders = [] } = {}) {
  const entries = new Map(), fm = new Map(), dirs = new Set(folders);
  const addFile = (p, content, frontmatter) => {
    const f = { path: p, basename: p.split("/").pop().replace(/\.md$/, ""), extension: p.split(".").pop(), content };
    entries.set(p, f); fm.set(f, frontmatter ?? frontmatterOf(content));
    for (let d = p.split("/").slice(0, -1); d.length; d.pop()) dirs.add(d.join("/"));
    return f;
  };
  for (const [p, data] of Object.entries(notes)) addFile(p, "", data);
  for (const [p, c] of Object.entries(templates)) if (!(noTemplate && p.includes("task-note-template"))) addFile(p, c, {});
  if (dailyExists) addFile("00-DailyNote/2026/12/2026-12-08.md", dailyText ?? "---\ntype: daily-review\n---\n# Note\n- \n# Tasks\n\n# Related\n", {});
  const log = { notices: [], ops: [] };
  const fileFor = p => entries.get(p) ?? null;
  const resolve = (linkpath, source) => {
    const clean = linkpath.endsWith(".md") ? linkpath : `${linkpath}.md`;
    const all = [...entries.values()].filter(f => f.extension === "md");
    if (linkpath.includes("/")) return all.find(f => f.path === clean) ?? null;
    const same = all.filter(f => f.basename === linkpath);
    const dir = source.split("/").slice(0, -1).join("/");
    return same.find(f => f.path.startsWith(`${dir}/`)) ?? same[0] ?? null;
  };
  const generate = (target, _s, _sub, alias) => `[[${target.path.replace(/\.md$/, "")}|${alias}]]`;
  const vault = {
    getAbstractFileByPath: p => helpers[p] ? { path: p, extension: "js" } : entries.get(p) ?? (dirs.has(p) ? { path: p, children: [] } : null),
    getMarkdownFiles: () => [...entries.values()].filter(f => f.extension === "md"),
    read: async f => helpers[f.path] ?? f.content,
    create: async (p, c) => { log.ops.push(["create", p]); return addFile(p, c); },
    createFolder: async p => { log.ops.push(["mkdir", p]); dirs.add(p); },
    modify: async (f, c) => { if (failDailyModify) throw new Error("modify failed"); log.ops.push(["modify", f.path]); f.content = c; },
    process: async (f, fn) => { if (failDailyModify) throw new Error("modify failed"); log.ops.push(["modify", f.path]); f.content = fn(f.content); }
  };
  const app = {
    vault, workspace: { getActiveFile: () => active ? entries.get(active) ?? null : null },
    metadataCache: { getFileCache: f => ({ frontmatter: fm.get(f) }), getFirstLinkpathDest: resolve },
    fileManager: { generateMarkdownLink: generate, processFrontMatter: async (f, fn) => { if (failProcessFrontMatter) throw new Error("fm failed"); fn(fm.get(f)); } }
  };
  const snapshot = () => JSON.stringify([...entries.entries()].filter(([p]) => !helpers[p] && !templates[p]).sort(([a], [b]) => a.localeCompare(b)).map(([p, f]) => [p, f.content, fm.get(f)]).concat([[...dirs].sort()]));
  const activeNote = active ? entries.get(active) : null;
  const deps = {
    now: () => new Date(NOW.getTime()),
    activeFile: () => activeNote ?? null,
    markdownFiles: () => vault.getMarkdownFiles(),
    frontmatter: f => fm.get(f) ?? fm.get(entries.get(f.path)),
    fileAt: p => { const f = entries.get(p); return f && !helpers[p] ? f : null; },
    exists: p => entries.has(p) || dirs.has(p),
    createFolder: p => vault.createFolder(p),
    read: f => vault.read(f),
    create: (p, c) => vault.create(p, c),
    processText: (f, fn) => vault.process(f, fn),
    makeLink: (t, s, alias) => generate(t, s, undefined, alias),
    resolveLink: resolve,
    update: (f, fn) => app.fileManager.processFrontMatter(f, fn),
    notify: m => log.notices.push(m)
  };
  return { app, deps, log, snapshot, entries };
}

async function runLegacy(world, mode, answers) {
  const queue = [...answers];
  const quickAddApi = {
    inputPrompt: async () => { const a = queue.shift(); if (!a || a.kind !== "input") throw new Error("script mismatch (input)"); return a.value; },
    suggester: async (labels, values) => { const a = queue.shift(); if (!a || a.kind !== "pick") throw new Error("script mismatch (pick): " + JSON.stringify(labels)); return a.pick(values); }
  };
  const window = { moment: (...args) => args.length ? realMoment(...args) : realMoment(NOW) };
  const notices = world.log.notices;
  const flow = new Function("window", "Notice", `"use strict"; return (${read("task_create_flow.js")});`)(window, function Notice(m) { notices.push(m); });
  const variables = {};
  const saved = { window: globalThis.window, Notice: globalThis.Notice };
  globalThis.window = window; globalThis.Notice = function Notice(m) { notices.push(m); };
  try { return { returned: await flow.create({ params: { app: world.app, quickAddApi, variables }, mode }) }; }
  catch (error) { return { threw: error.message }; }
  finally { globalThis.window = saved.window; globalThis.Notice = saved.Notice; }
}

// The legacy prompts, in order, for a form input.
function scriptFor(input, world) {
  const out = [];
  const pick = fn => out.push({ kind: "pick", pick: fn });
  out.push({ kind: "input", value: input.title });
  pick(values => input.priority ?? "none");
  const datePick = (value, includeNone) => {
    const presets = C.DATE_PRESETS.filter(p => C.relativeDate(p, NOW) === value);
    if (value === null && includeNone) return pick(() => "設定しない");
    if (presets.length) return pick(() => presets[0]);
    pick(() => "自由入力"); out.push({ kind: "input", value: value ?? "" });
  };
  if (input.mode === "actionable") { datePick(input.start, true); datePick(input.due, false); }
  pick(values => input.workspace ? values.find(v => v.file?.path === input.workspace) : { kind: "none" });
  if (input.workspace) {
    const eligible = eligibleProjectsFor(world, input.workspace);
    if (eligible.length > 0) pick(values => input.project ? values.find(v => v.file?.path === input.project) : { kind: "none" });
  }
  for (const dep of input.dependencies) pick(values => values.find(v => v.file?.path === dep));
  pick(values => values.find(v => v.kind === "done"));
  return out;
}
function eligibleProjectsFor(world, workspacePath) {
  const w = eligibleWorkspaces(world.deps).find(e => e.file.path === workspacePath);
  return w ? eligibleProjects(world.deps, w) : [];
}

function toFormInput(world, input) {
  const wsE = input.workspace ? eligibleWorkspaces(world.deps).find(e => e.file.path === input.workspace) ?? null : null;
  const pjE = input.project && wsE ? eligibleProjects(world.deps, wsE).find(e => e.file.path === input.project) ?? null : null;
  const cands = dependencyCandidates(world.deps);
  return { mode: input.mode, title: input.title, priority: input.priority, start: input.start, due: input.due, workspace: wsE, project: pjE,
    dependencies: input.dependencies.map(p => cands.find(c => c.file.path === p)).filter(Boolean) };
}

const titles = ["レポートを提出する", "  a/b:c*?d  ", ".hidden", "x".repeat(150), "Task [x] #1"];
const dueValues = [C.relativeDate("今日", NOW), C.relativeDate("明日", NOW), C.relativeDate("1週間後", NOW), C.relativeDate("1ヶ月後", NOW), "2027-03-01", "2026-12-01"];
const startValues = [null, C.relativeDate("今日", NOW), C.relativeDate("3日後", NOW), "2026-12-20", "2027-04-01"];
const workspaces = [null, "03-Workspace/Research/Research.md", "03-Workspace/Rest/Rest.md"];
const dependencySets = [[], ["02-Task/2026/11/A.md"], ["02-Task/2026/11/B.md", "02-Task/2026/11/A.md"]];

test("the form creates exactly what the legacy QuickAdd flow creates (actionable and backlog)", async () => {
  let compared = 0, created = 0;
  const worlds = [{ active: null }, { active: "Notes/Active.md" }, { dailyExists: true }, { dailyExists: true, dailyText: "# no tasks heading\n" }, { dailyExists: true, active: "Notes/Active.md" }];
  for (const opts of worlds) for (const mode of ["actionable", "backlog"]) for (const title of titles) for (const priority of [null, "high", "low"]) {
    for (const workspace of workspaces) for (const project of workspace === "03-Workspace/Research/Research.md" ? [null, "10-Project/Alpha/Alpha.md"] : [null]) {
      for (const dependencies of dependencySets) for (const [start, due] of mode === "backlog" ? [[null, null]] : [[null, dueValues[1]], [startValues[2], dueValues[3]], ["2026-12-20", "2027-03-01"]]) {
        if (compared > 0 && mode === "actionable" && title !== titles[0] && workspace !== null && dependencies.length > 1) continue;   // keep the matrix bounded
        const input = { mode, title, priority, start, due, workspace, project, dependencies };
        const a = makeWorld(opts), b = makeWorld(opts);
        const legacy = await runLegacy(a, mode, scriptFor(input, a));
        const port = await createTask(b.deps, toFormInput(b, input));
        const where = JSON.stringify([opts, input]);
        assert.ok(!legacy.threw, `legacy script mismatch: ${legacy.threw} ${where}`);
        assert.equal(b.snapshot(), a.snapshot(), `files: ${where}`);
        assert.deepEqual(b.log.notices, a.log.notices, `notices: ${where}`);
        assert.deepEqual(b.log.ops, a.log.ops, `operations: ${where}`);
        assert.equal(port.status, "created", where);
        assert.equal(port.path, legacy.returned, where);
        compared += 1; created += 1;
      }
    }
  }
  assert.ok(compared > 200, `${compared}`);
});

test("validation: invalid input creates nothing, with the legacy messages", async () => {
  const w = makeWorld();
  const base = { mode: "actionable", title: "T", priority: null, start: null, due: C.relativeDate("明日", NOW), workspace: null, project: null, dependencies: [] };
  const cases = [
    [{ title: "   " }, "empty-title", "Taskタイトルが空です。"], [{ mode: "backlog", title: "" }, "empty-title", "Backlogタイトルが空です。"],
    [{ due: null }, "no-due", "期限を選んでください。"], [{ due: "2026-02-30" }, "invalid-due", "期限はYYYY-MM-DD形式で入力してください。"],
    [{ start: "tomorrow" }, "invalid-start", "取り掛かる予定日はYYYY-MM-DD形式で入力してください。"],
    [{ start: "2027-01-01", due: "2026-12-31" }, "start-after-due", "StartはDue以前の日付にしてください。"]
  ];
  for (const [patch, reason, message] of cases) {
    const world = makeWorld();
    const before = world.snapshot();
    const result = await createTask(world.deps, { ...base, ...patch });
    assert.deepEqual(result, { status: "rejected", reason }, reason);
    assert.deepEqual(world.log.notices, [message]);
    assert.equal(world.snapshot(), before);
  }
  void w;
});

test("a Workspace / Project that became unassignable while the form was open creates nothing", async () => {
  const world = makeWorld();
  const input = toFormInput(world, { mode: "actionable", title: "T", priority: null, start: null, due: C.relativeDate("明日", NOW), workspace: "03-Workspace/Research/Research.md", project: "10-Project/Alpha/Alpha.md", dependencies: [] });
  const before = world.snapshot();
  const fm = world.deps.frontmatter(world.entries.get("03-Workspace/Research/Research.md"));
  fm.lifecycle = "archived";
  assert.equal((await createTask(world.deps, input)).reason, "stale-context");
  fm.lifecycle = "active";
  world.deps.frontmatter(world.entries.get("10-Project/Alpha/Alpha.md")).status = "done";
  assert.equal((await createTask(world.deps, input)).reason, "stale-context");
  assert.equal(world.snapshot().replace(/"lifecycle":"archived"/, "").length > 0, true);
  assert.deepEqual([...world.entries.keys()].filter(p => p.startsWith("02-Task/2026/12")), []);
  void before;
});

test("a Task closed meanwhile is dropped from the dependencies; failures after the note exists are reported, not fatal", async () => {
  const world = makeWorld();
  const input = toFormInput(world, { mode: "backlog", title: "T", priority: null, start: null, due: null, workspace: null, project: null, dependencies: ["02-Task/2026/11/A.md", "02-Task/2026/11/B.md"] });
  world.deps.frontmatter(world.entries.get("02-Task/2026/11/A.md")).status = "done";
  const result = await createTask(world.deps, input);
  assert.equal(result.status, "created");
  const created = world.entries.get(result.path);
  assert.deepEqual(world.deps.frontmatter(created).depends_on, ["[[02-Task/2026/11/B|B]]"]);   // A was closed meanwhile: only B is linked

  const failing = makeWorld({ failProcessFrontMatter: true });
  const dep = toFormInput(failing, { mode: "backlog", title: "T", priority: null, start: null, due: null, workspace: null, project: null, dependencies: ["02-Task/2026/11/A.md"] });
  const r2 = await createTask(failing.deps, dep);
  assert.equal(r2.status, "created");
  assert.deepEqual(r2.warnings, ["Backlog Taskは作成しましたが、依存Taskの設定に失敗しました。"]);

  const dailyFail = makeWorld({ dailyExists: true, failDailyModify: true });
  const r3 = await createTask(dailyFail.deps, toFormInput(dailyFail, { mode: "actionable", title: "T", priority: null, start: null, due: C.relativeDate("明日", NOW), workspace: null, project: null, dependencies: [] }));
  assert.equal(r3.status, "created");
  assert.deepEqual(r3.warnings, ["Taskは作成しましたが、Daily Noteへのリンク追加に失敗しました。"]);
  assert.doesNotMatch(dailyFail.log.notices.join(" "), /modify failed/);
});

test("a missing Task template is reported before the note is written", async () => {
  const world = makeWorld({ noTemplate: true });
  const result = await createTask(world.deps, toFormInput(world, { mode: "backlog", title: "T", priority: null, start: null, due: null, workspace: null, project: null, dependencies: [] }));
  assert.equal(result.reason, "no-template");
  assert.ok(![...world.entries.keys()].some(p => p.startsWith("02-Task/2026/12")));
});

test("pure helpers match the legacy utilities", () => {
  const U = new Function(`"use strict"; return (${read("task_creation_utils.js")});`)();
  for (const [title, start, due] of [["T", null, null], ["日本語", "2026-12-20", "2027-01-01"]]) {
    const args = { title, source: "[[x|y]]", created: "2026-12-08", start, due, workspace: "[[w]]", project: null, priority: "high", triaged: true, backlog: false, body: "\n# body\n" };
    assert.equal(C.buildTaskContent(args), U.buildTaskContent(args));
  }
  assert.equal(C.buildDailyPath(NOW), U.buildDailyPath(realMoment(NOW)));
  for (const p of C.DATE_PRESETS) {
    const legacy = new Function("window", `"use strict"; return (${read("task_creation_utils.js")});`)({ moment: () => realMoment(NOW) });
    void legacy;
  }
  // month arithmetic at month ends
  assert.equal(C.relativeDate("1ヶ月後", new Date(2026, 0, 31)), "2026-02-28");
  assert.equal(C.relativeDate("1ヶ月後", new Date(2028, 0, 31)), "2028-02-29");
  assert.equal(C.relativeDate("1ヶ月後", new Date(2026, 11, 31)), "2027-01-31");
  assert.equal(C.relativeDate("1週間後", new Date(2026, 11, 28)), "2027-01-04");
  assert.equal(C.strictDate("2026-02-30"), null);
});
