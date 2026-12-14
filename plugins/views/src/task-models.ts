// Task tables (`task_table`, `task_attention`) as pure functions: pages in, a ViewModel out.
// The action columns (done / delete / promote / triage) are cells that only describe the control; the plugin draws and runs them.
import { type ActionCell, type Cell, type Page, type TriageProject, type ViewModel, linkCell, localDay } from "../../../packages/shared/src/views-model";
import { asArray, matchesReference, parseReference, referenceLabel } from "../../../packages/shared/src/reference";
import { type EntityNote, entityMatchesReference, findEntityNotes, isProjectTaskAssignableStatus, isWorkspaceTaskAssignableLifecycle, isWorkspaceActiveLifecycle, formatDate, normalizePriority, priorityLabel } from "../../../packages/shared/src/entity";
import { isTaskActionableStatus, isTaskType, normalizeTaskStatus, stripTaskTimestamp, taskStatusLabel, taskStatusOrder } from "../../../packages/shared/src/task";
import { normalizeDateKey } from "../../../packages/shared/src/schedule";

const DAY_MS = 86400000;
const FAR_FUTURE = "9999-12-31";
const PRIORITY_ORDER: Record<string, number> = { high: 0, medium: 1, low: 2, none: 3 };
export type TaskMode = "primary" | "overdue" | "today" | "next7" | "next30" | "later" | "inbox" | "backlog" | "completed";
export const TASK_MODES: TaskMode[] = ["primary", "overdue", "today", "next7", "next30", "later", "inbox", "backlog", "completed"];

export interface TaskConfig { mode: TaskMode; source: string; emptyMessage: string; project: string | null; workspace: string | null; actions: boolean }
export const defaultTaskConfig = (): TaskConfig => ({ mode: "primary", source: "02-Task", emptyMessage: "対象のTaskはありません。", project: null, workspace: null, actions: true });

const closed = (v: unknown) => { const s = normalizeTaskStatus(v); return s === "done" || s === "cancelled"; };
const taskPriorityOrder = (v: unknown) => { const k = normalizePriority(v); return k ? PRIORITY_ORDER[k] : 999; };
const taskTitle = (t: Page) => String(t.title ?? "").trim() || stripTaskTimestamp(t.file.name) || t.file.name || "(untitled)";
const key = (v: unknown) => normalizeDateKey(v);
const dayNo = (k: string) => { const [y, m, d] = k.split("-").map(Number); return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS); };
const addDaysKey = (k: string, n: number) => { const [y, m, d] = k.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
export const dayKey = (ms: number) => localDay(ms);

/** `dv.page(path)`: a full path (with or without `.md`), else the note with that name. */
export function resolvePage(pages: Page[], raw: unknown): Page | null {
  if (!raw) return null;
  const path = parseReference(raw).path;
  if (!path) return null;
  const exact = pages.find(p => p.file.path === path || p.file.path === `${path}.md`);
  if (exact) return exact;
  const name = path.split("/").pop();
  return pages.find(p => p.file.basename === name) ?? null;
}
/** `dataviewReferenceDisplay`: a link when the note exists, else the alias or last path segment. */
function referenceDisplay(pages: Page[], value: unknown): Cell {
  if (!value) return "-";
  const ref = parseReference(value);
  if (!ref.path) return "-";
  const page = resolvePage(pages, value);
  if (!page) return ref.alias ?? ref.path.split("/").pop() ?? "-";
  return linkCell(page.file.path, ref.alias ?? page.file.name);
}

function dependencyHasPathTo(pages: Page[], task: Page, target: string, visited: Set<string>): boolean {
  const path = String(task.file.path ?? "");
  if (!path) return false;
  if (path === target) return true;
  if (visited.has(path)) return false;
  visited.add(path);
  return asArray(task.depends_on).map(raw => resolvePage(pages, raw)).filter((p): p is Page => !!p).some(p => dependencyHasPathTo(pages, p, target, visited));
}
export function dependencyInfo(pages: Page[], task: Page) {
  const deps = asArray(task.depends_on).map(raw => ({ raw, page: resolvePage(pages, raw) }));
  const unresolved: Page[] = [], missing: string[] = [];
  for (const d of deps) {
    if (!d.page) { missing.push(referenceLabel(d.raw) || "不明"); continue; }
    if (!closed(d.page.status)) unresolved.push(d.page);
  }
  const cyclic = deps.filter(d => d.page).some(d => dependencyHasPathTo(pages, d.page as Page, task.file.path, new Set()));
  return { blocked: cyclic || unresolved.length > 0 || missing.length > 0, cyclic, unresolved, missing };
}

function operationallyVisible(task: Page, workspaces: Page[]): boolean {
  if (!task.workspace) return true;
  const ws = workspaces.find(w => w.file.path && matchesReference(task.workspace, w.file.path));
  return ws ? isWorkspaceActiveLifecycle(ws.lifecycle) : true;
}

function futureBucket(task: Page, today: string): string | null {
  const t = dayNo(today), s = key(task.start), d = key(task.due);
  let future: string | null = null;
  if (s && dayNo(s) > t) future = s; else if (d && dayNo(d) > t) future = d;
  if (!future) return null;
  const delta = dayNo(future) - t;
  return delta <= 7 ? "next7" : delta <= 30 ? "next30" : "later";
}

export function taskTable(pages: Page[], config: TaskConfig, todayMs: number): ViewModel {
  if (!TASK_MODES.includes(config.mode)) throw new Error(`Unknown task-table mode: ${config.mode}`);
  const today = dayKey(todayMs), limit = addDaysKey(today, 14);
  const workspaces = pages.filter(p => p.file.path.startsWith("03-Workspace/") && p.type === "workspace");
  const projects = pages.filter(p => p.file.path.startsWith("10-Project/") && p.type === "project");
  const source = config.source.replace(/"/g, "").replace(/\/$/, "");
  let tasks = pages.filter(p => p.file.path.startsWith(`${source}/`) && isTaskType(p.type))
    .filter(t => matchesReference(t.project, config.project) && matchesReference(t.workspace, config.workspace));
  if (!["inbox", "backlog", "completed"].includes(config.mode)) tasks = tasks.filter(t => operationallyVisible(t, workspaces));
  const open = (t: Page) => isTaskActionableStatus(t.status);
  const backlog = (t: Page) => t.backlog === true;
  const isPrimary = (t: Page) => {
    if (!open(t) || backlog(t) || t.triaged === false) return false;
    const s = key(t.start); if (s && dayNo(s) > dayNo(today)) return false;
    const d = key(t.due); if (d && dayNo(d) <= dayNo(today)) return false;
    return Boolean((d && dayNo(d) <= dayNo(limit)) || normalizePriority(t.priority) === "high");
  };
  switch (config.mode) {
    case "overdue": tasks = tasks.filter(t => open(t) && !backlog(t) && t.due && (key(t.due) ?? "") !== "" && dayNo(key(t.due) as string) < dayNo(today)); break;
    case "today": tasks = tasks.filter(t => open(t) && !backlog(t) && t.due && key(t.due) === today); break;
    case "primary": tasks = tasks.filter(isPrimary); break;
    case "inbox": tasks = tasks.filter(t => open(t) && !backlog(t) && t.triaged === false); break;
    case "backlog": tasks = tasks.filter(t => open(t) && backlog(t)); break;
    case "completed": tasks = tasks.filter(t => normalizeTaskStatus(t.status) === "done"); break;
    default: tasks = tasks.filter(t => open(t) && !backlog(t) && futureBucket(t, today) === config.mode);
  }
  const dateOrPast = (v: unknown) => key(v) ?? "0001-01-01";
  const str = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const sortKey = (t: Page) => {
    const project = projects.find(p => matchesReference(t.project, [p.file.path, p.file.name]));
    const po = normalizePriority(project?.priority ?? null);
    return { tp: taskPriorityOrder(t.priority), pp: po ? PRIORITY_ORDER[po] : 999, due: key(t.due) ?? FAR_FUTURE, start: key(t.start) ?? FAR_FUTURE, title: taskTitle(t) };
  };
  tasks = [...tasks].sort((a, b) => {
    if (config.mode === "completed") return str(dateOrPast(b.completed), dateOrPast(a.completed)) || (b.file.mtime - a.file.mtime) || str(taskTitle(a), taskTitle(b));
    if (config.mode === "backlog") return a.file.mtime - b.file.mtime;
    if (config.mode === "inbox") return str(dateOrPast(b.created), dateOrPast(a.created)) || (b.file.ctime - a.file.ctime);
    const x = sortKey(a), y = sortKey(b);
    return (x.tp - y.tp) || (x.pp - y.pp) || x.due.localeCompare(y.due) || x.start.localeCompare(y.start) || x.title.localeCompare(y.title, "ja");
  });
  if (tasks.length === 0) return { kind: "paragraph", text: config.emptyMessage };

  const link = (t: Page) => linkCell(t.file.path, taskTitle(t));
  const effective = (t: Page): string => {
    const info = dependencyInfo(pages, t), parts: string[] = [];
    if (info.cyclic) parts.push("循環依存");
    if (info.unresolved.length > 0) parts.push(info.unresolved.map(p => String(p.title ?? stripTaskTitle(p))).join(", "));
    if (info.missing.length > 0) parts.push(`参照不明: ${info.missing.join(", ")}`);
    const reason = parts.join(" / ");
    return reason ? `⛔ Blocked — ${reason}` : taskStatusLabel(t.status);
  };
  const prio = (t: Page) => priorityLabel(t.priority);
  const ref = (v: unknown) => referenceDisplay(pages, v);
  const withActions = config.actions;
  const act = (a: ActionCell): Cell[] => (withActions ? [a] : []);
  const done = (t: Page) => act({ action: "done", path: t.file.path, title: taskTitle(t) });
  const del = (t: Page, completedOnly = false) => act({ action: "delete", path: t.file.path, title: taskTitle(t), completedOnly });
  const head = (...names: string[]) => (withActions ? names : []);
  if (config.mode === "completed") {
    return { kind: "table", headers: ["Task", "完了日", "Priority", "Due", "Workspace", "Project", ...head("削除")],
      rows: tasks.map(t => [link(t), formatDate(t.completed), prio(t), formatDate(t.due), ref(t.workspace), ref(t.project), ...del(t, true)]) };
  }
  if (config.mode === "backlog") {
    return { kind: "table", headers: [...head("昇格"), "Task", "Status", "Priority", "Workspace", "Project", "Modified", ...head("削除")],
      rows: tasks.map(t => [...act({ action: "promote", path: t.file.path, title: taskTitle(t) }), link(t), effective(t), prio(t), ref(t.workspace), ref(t.project), localDay(t.file.mtime), ...del(t)]) };
  }
  const common = (t: Page): Cell[] => [...done(t), link(t), effective(t), prio(t), formatDate(t.start), formatDate(t.due), ref(t.workspace), ref(t.project)];
  const headers = [...head("完了"), "Task", "Status", "Priority", "Start", "Due", "Workspace", "Project"];
  if (config.mode === "inbox") {
    const triage = withActions ? triageOptions(pages) : null;
    return { kind: "table", headers: [...head("整理"), ...headers, "Source", "Created", ...head("削除")],
      rows: tasks.map(t => [...(triage ? [triageCell(t, triage)] : []), ...common(t), ref(t.source), formatDate(t.created), ...del(t)]) };
  }
  return { kind: "table", headers: [...headers, ...head("削除")], rows: tasks.map(t => [...common(t), ...del(t)]) };
}

// ---- the "整理" (triage) control of an Inbox Task ----
interface TriageLists { workspaces: EntityNote[]; projects: EntityNote[] }
function triageOptions(pages: Page[]): TriageLists {
  const source = { markdownFiles: () => pages.map(p => p.file), frontmatter: (file: { path: string }) => pages.find(p => p.file.path === file.path) as never };
  return {
    workspaces: findEntityNotes(source, { folder: "03-Workspace", types: ["workspace"], isEligible: e => isWorkspaceTaskAssignableLifecycle(e.lifecycle) }),
    projects: findEntityNotes(source, { folder: "10-Project", types: ["project"], isEligible: e => isProjectTaskAssignableStatus(e.status) })
  };
}
function triageCell(task: Page, lists: TriageLists): ActionCell {
  const projectsOf = (workspace: EntityNote | null) => (workspace ? lists.projects.filter(p => entityMatchesReference(p.workspace, workspace)) : []);
  const workspace = lists.workspaces.find(w => entityMatchesReference(task.workspace, w)) ?? null;
  const project = projectsOf(workspace).find(p => entityMatchesReference(task.project, p)) ?? null;
  const projects: TriageProject[] = lists.projects.map(p => ({
    path: p.file.path, label: p.displayName, workspaces: lists.workspaces.filter(w => entityMatchesReference(p.workspace, w)).map(w => w.file.path)
  }));
  return { action: "triage", path: task.file.path, title: taskTitle(task), priority: normalizePriority(task.priority) ?? "none",
    start: key(task.start) ?? "", due: key(task.due) ?? "", workspace: workspace?.file.path ?? "", project: project?.file.path ?? "",
    workspaces: lists.workspaces.map(w => ({ path: w.file.path, label: w.displayName })), projects };
}
const stripTaskTitle = (p: Page) => stripTaskTimestamp(p.file.name);

// ---------------------------------------------------------------- task_attention.js
export function taskAttention(pages: Page[], todayMs: number, overrides: { doingStaleDays?: number } = {}): ViewModel {
  const stale = overrides.doingStaleDays ?? 7;
  if (!Number.isFinite(stale) || stale < 0) throw new Error("Invalid Task attention threshold: doingStaleDays");
  const staleDays = Math.floor(stale);
  const today = dayKey(todayMs);
  const tasks = pages.filter(p => isTaskType(p.type));
  const projects = pages.filter(p => p.type === "project" && p.file.path.startsWith("10-Project/"));
  const workspaces = pages.filter(p => p.type === "workspace" && p.file.path.startsWith("03-Workspace/"));
  const operational = tasks.filter(t => operationallyVisible(t, workspaces));
  const title = (p: Page) => String(p.title ?? "").trim() || p.file.name || p.file.path || "(untitled)";
  const mark = (p: Page) => `[[${p.file.path}|${title(p)}]]`;      // how Dataview prints a link when it sorts rows
  const dateText = (v: unknown) => (!v ? "-" : key(v) ?? String(v));
  const rows: { cells: Cell[]; sort: string; due: string }[] = [];
  for (const t of operational) {
    const reasons: string[] = [];
    const info = dependencyInfo(pages, t);
    if (t.backlog !== true && info.blocked && isTaskActionableStatus(t.status)) {
      const parts: string[] = [];
      if (info.cyclic) parts.push("循環依存");
      if (info.unresolved.length > 0) parts.push(`未完了: ${info.unresolved.map(title).join(", ")}`);
      if (info.missing.length > 0) parts.push(`参照不明: ${info.missing.join(", ")}`);
      reasons.push(parts.join(" / ") || "依存関係によりBlocked");
    }
    if (t.backlog !== true && String(t.status ?? "") === "doing") {
      const age = dayNo(today) - dayNo(dayKey(t.file.mtime));
      if (age >= staleDays) reasons.push(`doingのまま${age}日更新されていません（基準 ${staleDays}日）`);
    }
    if (reasons.length > 0) rows.push({ cells: ["Task", linkCell(t.file.path, title(t)), dateText(t.due), reasons.join(" / ")], sort: mark(t), due: dateText(t.due) });
  }
  rows.sort((a, b) => {
    if (a.due === b.due) return a.sort.localeCompare(b.sort, "ja");
    if (a.due === "-") return 1;
    if (b.due === "-") return -1;
    return a.due.localeCompare(b.due);
  });
  const projectRows = projects
    .filter(p => { const w = workspaces.find(x => matchesReference(p.workspace, x.file.path)); return Boolean(w && isWorkspaceActiveLifecycle(w.lifecycle)); })
    .filter(p => String(p.status ?? "") === "running" && operational.filter(t => t.backlog !== true && isTaskActionableStatus(t.status) && matchesReference(t.project, p.file.path)).length === 0)
    .sort((a, b) => title(a).localeCompare(title(b), "ja"))
    .map((p): Cell[] => ["Project", linkCell(p.file.path, title(p)), "-", "runningですが、Backlog以外のactionable Taskがありません"]);
  const all = [...rows.map(r => r.cells), ...projectRows];
  if (all.length === 0) return { kind: "paragraph", text: "要対応のTask / Projectはありません。" };
  return { kind: "table", headers: ["Type", "Item", "Due", "Reason"], rows: all };
}

// ---------------------------------------------------------------- task_dependencies.js
/** The Tasks the open Task depends on, and the Tasks that depend on it (the "Dependency" section of a Task note). */
export function taskDependencies(pages: Page[], current: Page): ViewModel {
  const title = (p: Page) => String(p?.title ?? "").trim() || stripTaskTimestamp(p?.file?.name ?? "Task");
  const row = (page: Page | null, raw: unknown = null): Cell[] =>
    page ? [linkCell(page.file.path, title(page)), taskStatusLabel(page.status)] : [String(raw ?? ""), "⚠️ 参照不明"];
  const deps = asArray(current?.depends_on);
  const upstream: ViewModel = deps.length === 0
    ? { kind: "paragraph", text: "依存Taskはありません。" }
    : { kind: "table", headers: ["Task", "Status"], rows: deps.map(value => row(resolvePage(pages, value), value)) };
  const dependents = pages
    .filter(p => p.file.path.startsWith("02-Task/") && isTaskType(p.type))
    .filter(p => p.file.path !== current?.file?.path)
    .filter(p => asArray(p.depends_on).some(value => resolvePage(pages, value)?.file?.path === current?.file?.path))
    .sort((a, b) => (taskStatusOrder(a.status) - taskStatusOrder(b.status)) || title(a).localeCompare(title(b), "ja"));
  const downstream: ViewModel = dependents.length === 0
    ? { kind: "paragraph", text: "このTaskに依存するTaskはありません。" }
    : { kind: "table", headers: ["Task", "Status"], rows: dependents.map(p => row(p)) };
  return { kind: "sections", sections: [{ heading: "このTaskが依存するTask", body: upstream }, { heading: "このTaskに依存するTask", body: downstream }] };
}
