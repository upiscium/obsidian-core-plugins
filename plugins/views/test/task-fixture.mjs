// The Task fixture shared by the Task table / action tests: Vault pages as the plugin reads them and as Dataview hands them out.
import fs from "node:fs";
import path from "node:path";

export const read = n => fs.readFileSync(path.join(import.meta.dirname, "legacy", n), "utf8");
export const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
export const DAY = 86400000;
export const TODAY = new Date(2026, 11, 8).getTime();
const S = "98-System/01-script/";
export const libs = Object.fromEntries([
  ["task_meta_utils", S], ["task_schedule_utils", S], ["task_sort_utils", S], ["reference_utils", S], ["reference_runtime_utils", S], ["task_reference_utils", S],
  ["entity_reference_utils", S], ["entity_meta_utils", S], ["task_triage_utils", S], ["workspace_task_visibility_utils", S], ["task_attention_utils", S],
  ["task_table_view_utils", "98-System/05-lib/tasks/"]
].map(([n, dir]) => [`${dir}${n}.js`, read(`${n}.js`)]));
libs[`${S}delete_task.js`] = read("delete_task.js");

// A Luxon-like DateTime, as Dataview hands out for dates.
const pad = n => String(n).padStart(2, "0");
export class DT {
  constructor(ms) { this.ms = ms; }
  startOf() { const d = new Date(this.ms); d.setHours(0, 0, 0, 0); return new DT(d.getTime()); }
  plus({ days }) { const d = new Date(this.ms); d.setDate(d.getDate() + days); return new DT(d.getTime()); }
  toISODate() { const d = new Date(this.ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
  toFormat() { return this.toISODate(); }
}
const parseDate = text => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(text); return m ? new DT(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime()) : null; };
const num = v => (v instanceof DT ? v.ms : v);
export const compare = (a, b) => { a = num(a); b = num(b); return a < b ? -1 : a > b ? 1 : 0; };

const day = off => { const d = new Date(TODAY); d.setDate(d.getDate() + off); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const wl = (p, alias) => `[[${p}${alias ? `|${alias}` : ""}]]`;
export const A = "03-Workspace/Alpha/Alpha", B = "03-Workspace/Beta/Beta", P1 = "10-Project/P1/P1", P2 = "10-Project/P2/P2";
let seq = 0;
const task = (name, fm, mtimeDays = 1) => ({ p: `02-Task/2026/12/${name}.md`, fm: { type: "task", status: "todo", triaged: true, ...fm }, mtime: TODAY - mtimeDays * DAY + 3600000 + (seq += 1) * 60000, ctime: TODAY - mtimeDays * DAY - seq * 1000 });
const page = (p, fm, d) => ({ p, fm, mtime: TODAY - d * DAY + 3600000 + (seq += 1) * 60000, ctime: TODAY - d * DAY });
export const specs = [
  page(`${A}.md`, { type: "workspace", lifecycle: "active" }, 30), page(`${B}.md`, { type: "workspace", lifecycle: "archived" }, 30),
  page(`${P1}.md`, { type: "project", status: "running", priority: "high", workspace: wl(A) }, 30),
  page(`${P2}.md`, { type: "project", status: "planning", priority: "low", workspace: wl(A) }, 30),
  page("10-Project/P3/P3.md", { type: "project", status: "running", priority: "medium", workspace: wl(A), title: "Idle project" }, 30),
  page("10-Project/P4/P4.md", { type: "project", status: "running", workspace: wl(B) }, 30),
  page("10-Project/P5/P5.md", { type: "project", status: "running", workspace: wl(A) }, 30),
  task("t01-overdue", { title: "Overdue high", due: day(-3), priority: "high", workspace: wl(A), project: wl(P1) }),
  task("t02-today", { title: "Today doing", status: "doing", due: day(0), priority: "medium", workspace: wl(A), project: wl(P2) }),
  task("t03-primary", { title: "Primary soon", due: day(5), start: day(-1), priority: "low", project: wl(P1) }),
  task("t04-high", { title: "Primary by priority", priority: "high" }),
  task("t05-start", { title: "Future start", start: day(3), due: day(10) }),
  task("t06-30", { title: "Next month", due: day(20), priority: "medium", project: wl(P2) }),
  task("t07-later", { title: "Much later", due: day(60) }),
  task("t08-inbox", { title: "Inbox new", triaged: false, created: day(-1), source: wl("00-Inbox/Mail", "Mail") }),
  task("t09-inbox", { title: "Inbox old", triaged: false, created: day(-9), priority: "low", workspace: wl(B) }),
  task("t10-backlog", { title: "Backlog one", backlog: true, workspace: wl(A) }, 8),
  task("t11-backlog", { title: "Backlog two", backlog: true }, 3),
  task("t12-done", { title: "Done early", status: "done", completed: day(-5), due: day(-6) }),
  task("t13-done", { title: "Done late", status: "done", completed: day(-1), priority: "high", project: wl(P1) }),
  task("t14-cancel", { title: "Cancelled", status: "cancelled", due: day(-2) }),
  task("t15-blocked", { title: "Waiting", due: day(2), depends_on: [wl("02-Task/2026/12/t01-overdue")] }),
  task("t16-cycle-a", { title: "Cycle A", due: day(1), depends_on: [wl("02-Task/2026/12/t17-cycle-b")] }),
  task("t17-cycle-b", { title: "Cycle B", due: day(1), depends_on: [wl("02-Task/2026/12/t16-cycle-a")] }),
  task("t18-missing", { title: "Missing dependency", due: day(3), depends_on: [wl("02-Task/Nope", "Nope")] }),
  task("t19-hidden", { title: "In archived Workspace", due: day(-4), workspace: wl(B) }),
  task("t20-stale", { title: "Stale doing", status: "doing", due: day(4) }, 10),
  task("t21-weird", { title: "Odd values", status: "bogus", priority: "urgent", due: day(-1) }),
  task("20261201-1200-From name", { due: day(6) }),
  task("t23-done-dep", { title: "Depends on done", due: day(2), depends_on: [wl("02-Task/2026/12/t12-done")] })
];
const name = p => p.split("/").pop().replace(/\.md$/, "");
const folder = p => p.split("/").slice(0, -1).join("/");
const asLink = v => { if (typeof v !== "string") return v; const m = /^\[\[([^\]|]+)(?:\|([^\]]*))?\]\]$/.exec(v); return m ? { path: m[1], display: m[2] ?? undefined, type: "file" } : v; };
const dateKeys = new Set(["due", "start", "created", "completed"]);
const linkKeys = new Set(["workspace", "project", "source"]);
const mk = (s, legacy) => {
  const fm = {};
  for (const [k, v] of Object.entries(s.fm)) {
    fm[k] = !legacy ? v
      : dateKeys.has(k) && typeof v === "string" ? parseDate(v)
      : linkKeys.has(k) ? asLink(v)
      : k === "depends_on" ? v.map(asLink) : v;
  }
  return { ...fm, file: { path: s.p, name: name(s.p), basename: name(s.p), folder: folder(s.p),
    mtime: legacy ? new DT(s.mtime) : s.mtime, ctime: legacy ? new DT(s.ctime) : s.ctime,
    mday: legacy ? new DT(s.mtime) : new DT(s.mtime).toISODate() } };
};
export const pluginPages = specs.map(s => mk(s, false));
export const legacyPages = specs.map(s => mk(s, true));

export class Arr extends Array { where(fn) { return Arr.from(this.filter(fn)); } array() { return [...this]; } }
const handler = { get: (t, k) => (k in t ? t[k] : k === "style" || k === "dataset" || k === "classList" ? (t[k] = new Proxy({}, handler)) : (...a) => undefined), set: (t, k, v) => { t[k] = v; return true; } };
/** Runs a legacy Dataview view and returns the first thing it drew (a table with the control cells as the view built them). */
export async function runLegacyRaw(file, input, env = {}) {
  const calls = [];
  const dv = {
    io: { load: async p => libs[p] },
    pages: source => Arr.from(legacyPages.filter(p => p.file.path.startsWith(String(source).replace(/"/g, "") + "/"))),
    page: p => legacyPages.find(x => x.file.path === p || x.file.path === `${p}.md`) ?? legacyPages.find(x => x.file.name === String(p).split("/").pop()) ?? null,
    date: v => (v === "today" ? new DT(TODAY) : parseDate(String(v))),
    compare, fileLink: (p, _embed, display) => ({ link: { path: p, label: display } }),
    table: (headers, rows) => calls.push({ kind: "table", headers, rows }),
    paragraph: text => calls.push({ kind: "paragraph", text })
  };
  const globals = { app: { vault: { getMarkdownFiles: () => [], getAbstractFileByPath: () => null }, metadataCache: {}, fileManager: {} },
    document: { createElement: () => new Proxy({}, handler) }, Notice: class {}, window: {}, ...env };
  Object.assign(globalThis, globals);
  await new AsyncFunction("dv", "input", "app", "document", "Notice", "window", read(file))(dv, input, globals.app, globals.document, globals.Notice, globals.window);
  return calls[0];
}
