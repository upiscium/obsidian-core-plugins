// The list views as pure functions: pages in, a ViewModel out. Ports of ObsidianCore's Dataview views.
import { isArchivedStatus, isHiddenStatus, categoryLabel, maturityLabel, sourceTypeLabel, statusLabel, statusOrder } from "../../../packages/shared/src/knowledge";
import { adoptionState, hasAdoptionValue, ideaStatusLabel, normalizeAdoptionDate, normalizeIdeaStatus } from "../../../packages/shared/src/idea";
import { inspectReference, matchesReference, referenceLabel } from "../../../packages/shared/src/reference";
import { type Cell, type Page, type ViewModel, byMtimeDesc, fileLink, linkCell, localMonthDay } from "../../../packages/shared/src/views-model";

// ---------------------------------------------------------------- Ideas (idea_table.js)

export interface IdeaConfig {
  mode: "active" | "adopted" | "archived" | "all";
  workspace: string | null; project: string | null; adoptedProject: string | null;
  limit: number | null; emptyMessage: string;
}
export const defaultIdeaConfig = (): IdeaConfig => ({ mode: "active", workspace: null, project: null, adoptedProject: null, limit: null, emptyMessage: "対象のIdeaはありません。" });

export function ideaTable(pages: Page[], config: IdeaConfig): ViewModel {
  if (!["active", "adopted", "archived", "all"].includes(config.mode)) {
    throw new Error(`idea_table requires mode: active | adopted | archived | all (got: ${String(config.mode)})`);
  }
  let rows = pages.filter(p => p.file.path.startsWith("05-Idea/") && p.type === "idea");
  if (config.mode !== "all") rows = rows.filter(p => normalizeIdeaStatus(p.status) === config.mode);
  if (config.workspace) rows = rows.filter(p => matchesReference(p.workspace, config.workspace));
  if (config.project) rows = rows.filter(p => matchesReference(p.project, config.project));
  if (config.adoptedProject) rows = rows.filter(p => matchesReference(p.adopted_project, config.adoptedProject));
  rows = [...rows].sort(byMtimeDesc);
  if (Number.isInteger(config.limit) && (config.limit as number) > 0) rows = rows.slice(0, config.limit as number);

  // A reference becomes a link only when it resolves to exactly one existing page of the expected kind
  // (full path, or a unique name). Anything else is shown as plain text and marked unresolved.
  const workspaces = pages.filter(p => p.file.path.startsWith("03-Workspace/") && p.type === "workspace");
  const projects = pages.filter(p => p.file.path.startsWith("10-Project/") && p.type === "project");
  const cell = (value: unknown, candidates: Page[]): Cell => {
    if (!hasAdoptionValue(value)) return "—";
    const label = referenceLabel(value) || "—";
    const result = inspectReference(value, candidates);
    if (result.status === "resolved" && result.target?.file?.path) return linkCell(result.target.file.path, label);
    return `${label}（未解決）`;
  };
  const adoptedCell = (page: Page): Cell => {
    const state = adoptionState(page);
    if (state === "complete") return cell(page.adopted_project, projects);
    if (state === "none") return "—";
    return "未設定（旧形式）"; // an old adopted record without a formal target is shown, never hidden
  };
  const adoptedDate = (page: Page) => hasAdoptionValue(page.adopted_at) ? (normalizeAdoptionDate(page.adopted_at) ?? "—") : "—";
  const day = (page: Page) => page.file.mday || "—";

  if (rows.length === 0) return { kind: "paragraph", text: config.emptyMessage };
  if (config.mode === "active") {
    return { kind: "table", headers: ["Idea", "Workspace", "関連Project", "Status", "最終更新日"],
      rows: rows.map(p => [fileLink(p), cell(p.workspace, workspaces), cell(p.project, projects), ideaStatusLabel(p.status), day(p)]) };
  }
  return { kind: "table", headers: ["Idea", "Workspace", "関連Project", "採用先Project", "採用日", "Status", "最終更新日"],
    rows: rows.map(p => [fileLink(p), cell(p.workspace, workspaces), cell(p.project, projects), adoptedCell(p), adoptedDate(p), ideaStatusLabel(p.status), day(p)]) };
}

// ---------------------------------------------------------------- Knowledge (knowledge_table.js / recent_knowledge_table.js)

export interface KnowledgeConfig { source: string; emptyMessage: string }
export const defaultKnowledgeConfig = (): KnowledgeConfig => ({ source: "11-Knowledge", emptyMessage: "Knowledgeはまだありません。" });

const inFolder = (p: Page, folder: string) => p.file.path.startsWith(folder.replace(/\/+$/, "") + "/");
const dateText = (page: Page) => page.file.mday || "-";

export function knowledgeTable(pages: Page[], config: KnowledgeConfig): ViewModel {
  const rows = pages
    .filter(p => inFolder(p, config.source))
    .filter(p => p.file.name !== "hub")
    .filter(p => p.type === "knowledge-note")
    .filter(p => !isArchivedStatus(p.status) && !isHiddenStatus(p.status))
    .sort((a, b) => { const d = statusOrder(a.status) - statusOrder(b.status); return d !== 0 ? d : byMtimeDesc(a, b); });
  if (rows.length === 0) return { kind: "paragraph", text: config.emptyMessage };
  return { kind: "table", headers: ["Knowledge", "Status", "カテゴリ", "成熟度", "情報源", "最終更新日"],
    rows: rows.map(p => [fileLink(p), statusLabel(p.status), categoryLabel(p.category), maturityLabel(p.maturity), sourceTypeLabel(p.source_type), dateText(p)]) };
}

export interface RecentConfig { source: string; days: number; limit: number }
export const defaultRecentConfig = (): RecentConfig => ({ source: "11-Knowledge", days: 7, limit: 5 });

/** `today` is the start of the local day, in ms. */
export function recentKnowledge(pages: Page[], config: RecentConfig, today: number): ViewModel {
  if (!Number.isInteger(config.days) || config.days < 0) throw new Error("Recent Knowledge days must be a non-negative integer");
  if (!Number.isInteger(config.limit) || config.limit < 0) throw new Error("Recent Knowledge limit must be a non-negative integer");
  const cutoffDate = new Date(today);
  cutoffDate.setDate(cutoffDate.getDate() - config.days);
  const cutoff = cutoffDate.getTime();
  const visible = (status: unknown) => { const s = String(status ?? "").trim(); return s !== "archived" && s !== "deleted"; };
  const rows = pages
    .filter(p => inFolder(p, config.source))
    .filter(p => p.file.name !== "hub" && visible(p.status) && p.file.mtime >= cutoff)
    .sort(byMtimeDesc).slice(0, config.limit);
  return { kind: "table", headers: ["リンク", "最終更新日"], rows: rows.map(p => [fileLink(p), dateText(p)]) };
}

// ---------------------------------------------------------------- AI proposals (proposal_table.js)

export interface ProposalConfig { mode: "table" | "summary"; emptyMessage: string }
export const defaultProposalConfig = (): ProposalConfig => ({ mode: "table", emptyMessage: "承認待ちの提案はありません。" });
const PROPOSAL_ROOT = "04-AI/Proposals";

export function proposalTable(pages: Page[], config: ProposalConfig): ViewModel {
  if (config.mode !== "table" && config.mode !== "summary") throw new Error(`proposal_table requires a supported mode (got: ${String(config.mode)})`);
  const rows = pages
    .filter(p => String(p.type ?? "").trim() === "knowledge-proposal")
    .filter(p => p.file.folder === PROPOSAL_ROOT)
    .sort((a, b) => (b.file.ctime - a.file.ctime) || a.file.path.localeCompare(b.file.path));
  if (config.mode === "summary") return { kind: "stat", caption: "承認待ちの提案", value: rows.length };
  if (rows.length === 0) return { kind: "paragraph", text: config.emptyMessage };
  return { kind: "table", headers: ["提案（開いて振り分け）", "分類", "日付"],
    rows: rows.map(p => [fileLink(p), (p.category ?? "▫️") as string, Number.isFinite(p.file.ctime) ? localMonthDay(p.file.ctime) : "▫️"]) };
}

// ---------------------------------------------------------------- Projects / Workspaces / Notes

import {
  formatDate, isNoteActive, isNoteArchived, isProjectArchivedStatus, isProjectAttentionStatus, isProjectHiddenStatus, isProjectListStatus,
  isWorkspaceActiveLifecycle, isWorkspaceVisibleLifecycle, noteCategoryLabel, normalizePriority, normalizeProjectStatus, priorityLabel,
  projectStatusLabel, projectStatusOrder, workspaceLifecycleLabel, workspaceLifecycleOrder
} from "../../../packages/shared/src/entity";
import { normalizeLinkpath } from "../../../packages/shared/src/reference";
import type { StatusCount } from "../../../packages/shared/src/views-model";

/** A frontmatter value shown as a cell: a `[[wiki link]]` becomes a link (Dataview does the same), anything else its text. */
function valueCell(value: unknown): Cell {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "string") {
    const m = /^\[\[([^\]|]+)(?:\|([^\]]*))?\]\]$/.exec(value.trim());
    if (m) { const path = normalizeLinkpath(m[1]); return linkCell(path, m[2] || path.split("/").pop() || path); }
  }
  return String(value);
}

const workspacePathOf = (w: Page | string) => typeof w === "string" ? w : w?.file?.path ?? null;
const projectMatchesWorkspace = (project: Page, workspace: Page | string) => { const t = workspacePathOf(workspace); return Boolean(t && matchesReference(project?.workspace, t)); };
const projectHasActiveWorkspace = (project: Page, workspaces: Page[]) => {
  const w = workspaces.find(c => projectMatchesWorkspace(project, c));
  return Boolean(w && isWorkspaceActiveLifecycle(w.lifecycle));
};
const byRecent = byMtimeDesc;

export interface ProjectListConfig { mode: "active" | "archived"; emptyMessage: string }
/** The Projects of a Workspace Entry (`current` = that Entry's page). Port of project_table.js. */
export function projectTable(pages: Page[], current: Page, config: ProjectListConfig): ViewModel {
  let rows = pages.filter(p => p.file.path.startsWith("10-Project/") && p.type === "project")
    .filter(p => projectMatchesWorkspace(p, current.file.path)).filter(p => !isProjectHiddenStatus(p.status));
  if (!isWorkspaceActiveLifecycle(current.lifecycle)) rows = [];
  else if (config.mode === "active") rows = rows.filter(p => isProjectListStatus(p.status));
  else if (config.mode === "archived") rows = rows.filter(p => isProjectArchivedStatus(p.status));
  rows = [...rows].sort(byRecent);
  if (rows.length === 0) return { kind: "paragraph", text: config.emptyMessage };
  if (config.mode === "archived") return { kind: "table", headers: ["Project", "最終更新日"], rows: rows.map(p => [fileLink(p), formatDate(p.file.mday)]) };
  return { kind: "table", headers: ["Project", "ステータス", "優先度", "最終更新日"],
    rows: rows.map(p => [fileLink(p), projectStatusLabel(p.status), priorityLabel(p.priority), formatDate(p.file.mday)]) };
}

const COUNT_STATUSES = ["running", "planning", "stopped", "stable"];
export function workspaceTable(pages: Page[], emptyMessage = "Workspaceはまだありません。"): ViewModel {
  const workspaces = pages.filter(p => p.file.path.startsWith("03-Workspace/") && p.type === "workspace").filter(w => isWorkspaceVisibleLifecycle(w.lifecycle));
  const projects = pages.filter(p => p.file.path.startsWith("10-Project/") && p.type === "project");
  const rows = workspaces.map(w => {
    const counts: Record<string, number> = { planning: 0, running: 0, stopped: 0, stable: 0 };
    for (const p of projects) {
      if (!projectMatchesWorkspace(p, w)) continue;
      const status = normalizeProjectStatus(p.status);
      if (status && Object.prototype.hasOwnProperty.call(counts, status)) counts[status] += 1;
    }
    return { w, counts };
  }).sort((a, b) => (workspaceLifecycleOrder(a.w.lifecycle) - workspaceLifecycleOrder(b.w.lifecycle)) || byRecent(a.w, b.w));
  if (rows.length === 0) return { kind: "paragraph", text: emptyMessage };
  return { kind: "table", headers: ["Workspace", "ライフサイクル", "Project数", "最終更新日"],
    rows: rows.map(({ w, counts }) => [fileLink(w), workspaceLifecycleLabel(w.lifecycle),
      { counts: COUNT_STATUSES.map((status): StatusCount => ({ status, label: projectStatusLabel(status), count: Number(counts[status] ?? 0) })) }, formatDate(w.file.mday)]) };
}

export function projectHubTable(pages: Page[], config: ProjectListConfig): ViewModel {
  if (!["active", "archived"].includes(config.mode)) throw new Error(`Unknown Project HUB mode: ${config.mode}`);
  const workspaces = pages.filter(p => p.file.path.startsWith("03-Workspace/") && p.type === "workspace");
  let projects = pages.filter(p => p.file.path.startsWith("10-Project/") && p.type === "project").filter(p => !isProjectHiddenStatus(p.status));
  if (config.mode === "active") {
    projects = projects.filter(p => isProjectListStatus(p.status) && projectHasActiveWorkspace(p, workspaces))
      .sort((a, b) => (projectStatusOrder(a.status) - projectStatusOrder(b.status)) || byRecent(a, b));
  } else {
    projects = projects.filter(p => isProjectArchivedStatus(p.status)).sort(byRecent);
  }
  if (projects.length === 0) return { kind: "paragraph", text: config.emptyMessage };
  if (config.mode === "archived") return { kind: "table", headers: ["Project", "Workspace", "最終更新日"], rows: projects.map(p => [fileLink(p), valueCell(p.workspace), formatDate(p.file.mday)]) };
  return { kind: "table", headers: ["Project", "Workspace", "Status", "Priority", "最終更新日"],
    rows: projects.map(p => [fileLink(p), valueCell(p.workspace), projectStatusLabel(p.status), priorityLabel(p.priority), formatDate(p.file.mday)]) };
}

export function highPriorityProjects(pages: Page[], emptyMessage = "High Priority Projectはありません。"): ViewModel {
  const workspaces = pages.filter(p => p.file.path.startsWith("03-Workspace/") && p.type === "workspace");
  const projects = pages.filter(p => p.file.path.startsWith("10-Project/") && p.type === "project")
    .filter(p => normalizePriority(p.priority) === "high").filter(p => isProjectAttentionStatus(p.status)).filter(p => projectHasActiveWorkspace(p, workspaces))
    .sort((a, b) => (projectStatusOrder(a.status) - projectStatusOrder(b.status)) || byRecent(a, b));
  if (projects.length === 0) return { kind: "paragraph", text: emptyMessage };
  return { kind: "table", headers: ["Project", "Workspace", "Status", "最終更新日"], rows: projects.map(p => [fileLink(p), valueCell(p.workspace), projectStatusLabel(p.status), formatDate(p.file.mday)]) };
}

export interface NoteConfig { source: string; type: "project-note" | "workspace-note"; mode: "active" | "archived"; excludeCurrentFile: boolean; emptyMessage: string }
/** Notes of a Project / Workspace (default: the folder of the current note, without the note itself). Port of note_table.js. */
export function noteTable(pages: Page[], current: Page, config: NoteConfig): ViewModel {
  if (!["project-note", "workspace-note"].includes(config.type)) throw new Error(`note_table requires type: project-note | workspace-note (got: ${String(config.type)})`);
  if (!["active", "archived"].includes(config.mode)) throw new Error(`note_table requires mode: active | archived (got: ${String(config.mode)})`);
  let rows = pages.filter(p => inFolder(p, config.source)).filter(p => p.type === config.type);
  if (config.excludeCurrentFile) rows = rows.filter(p => p.file.name !== current.file.name);
  rows = rows.filter(p => config.mode === "active" ? isNoteActive(p.lifecycle) : isNoteArchived(p.lifecycle)).sort(byMtimeDesc);
  if (rows.length === 0) return { kind: "paragraph", text: config.emptyMessage };
  return { kind: "table", headers: ["ノート名", "カテゴリ", "最終更新日"], rows: rows.map(p => [fileLink(p), noteCategoryLabel(p.category), formatDate(p.file.mday)]) };
}

/** Workspaces that had notes changed in the last month (port of the `updated-workspace-table` Dataview query). */
export function updatedWorkspaces(pages: Page[], today: number): ViewModel {
  const cutoffDate = new Date(today); cutoffDate.setMonth(cutoffDate.getMonth() - 1);
  const cutoff = cutoffDate.getTime();
  const groups = new Map<string, { path: string; label: string; latest: number; count: number }>();
  for (const page of pages) {
    const raw = page.workspace;
    if (!raw || page.file.mtime < cutoff || page.file.path.includes("98-System") || page.file.name.includes("hub")) continue;
    for (const ws of Array.isArray(raw) ? raw : [raw]) {          // FLATTEN workspace AS ws
      const cell = valueCell(ws);
      if (typeof cell !== "object" || !("link" in cell)) continue;
      const key = cell.link.path;
      const group = groups.get(key);
      if (group) { group.latest = Math.max(group.latest, page.file.mtime); group.count += 1; }
      else groups.set(key, { path: cell.link.path, label: cell.link.label, latest: page.file.mtime, count: 1 });
    }
  }
  const rows = [...groups.values()].sort((a, b) => (b.latest - a.latest) || a.path.localeCompare(b.path));
  const stamp = (ms: number) => { const d = new Date(ms); return `${localMonthDayYear(d)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  return { kind: "table", headers: ["Workspace", "最終更新", "更新ファイル数"], rows: rows.map(r => [linkCell(r.path, r.label), stamp(r.latest), r.count]) };
}
const localMonthDayYear = (d: Date) => `${String(d.getFullYear()).padStart(4, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
