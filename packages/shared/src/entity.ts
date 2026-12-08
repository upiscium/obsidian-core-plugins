// Ports of ObsidianCore `entity_meta_utils.js` (assignment rules) and
// `entity_reference_utils.js` (entity listing / linking), shared by Task and Entity commands.
import { matchesReference, type FileLike } from "./reference";

const PROJECT_STATUSES = new Set(["planning", "running", "stopped", "stable", "done", "cancelled"]);
const WORKSPACE_LIFECYCLES = new Set(["active", "inactive", "archived"]);
const key = (value: unknown) => String(value ?? "").trim();
const normalizeFrom = (value: unknown, allowed: Set<string>) => allowed.has(key(value)) ? key(value) : null;

export const normalizeWorkspaceLifecycle = (v: unknown) => normalizeFrom(v, WORKSPACE_LIFECYCLES);
export const normalizeProjectStatus = (v: unknown) => normalizeFrom(v, PROJECT_STATUSES);
export const isWorkspaceActiveLifecycle = (v: unknown) => normalizeWorkspaceLifecycle(v) === "active";
/** Task assignment accepts inactive Workspaces but not archived or unknown ones. */
export function isWorkspaceTaskAssignableLifecycle(v: unknown): boolean {
  const lifecycle = normalizeWorkspaceLifecycle(v);
  return lifecycle === "active" || lifecycle === "inactive";
}
export function isProjectActiveStatus(v: unknown): boolean {
  const status = normalizeProjectStatus(v);
  return status === "planning" || status === "running";
}
/** Task assignment excludes archived (done) and hidden (cancelled) Projects. */
export function isProjectTaskAssignableStatus(v: unknown): boolean {
  const status = normalizeProjectStatus(v);
  return status === "planning" || status === "running" || status === "stopped" || status === "stable";
}

export type Frontmatter = Record<string, unknown>;
export interface EntityNote {
  file: FileLike; type: string; status: string; lifecycle: string; displayName: string; workspace: unknown;
}
export interface EntitySource {
  markdownFiles(): FileLike[];
  frontmatter(file: FileLike): Frontmatter | null | undefined;
}

export function findEntityNotes(source: EntitySource, opts: {
  folder: string; types: string[]; isEligible: (entity: EntityNote) => boolean;
}): EntityNote[] {
  return source.markdownFiles()
    .filter(file => file.path.startsWith(`${opts.folder}/`))
    .map(file => {
      const fm = source.frontmatter(file) ?? {};
      return {
        file,
        type: String(fm.type ?? "").trim(),
        status: String(fm.status ?? "").trim(),
        lifecycle: String(fm.lifecycle ?? "").trim(),
        displayName: String(fm.title ?? fm.project ?? fm.workspace ?? file.basename).trim(),
        workspace: fm.workspace ?? null
      };
    })
    .filter(entity => opts.types.includes(entity.type))
    .filter(opts.isEligible)
    .sort((a, b) => a.displayName.localeCompare(b.displayName, "ja"));
}

export function entityMatchesReference(value: unknown, entity: EntityNote | null): boolean {
  if (!entity) return false;
  return matchesReference(value, [entity.file.path, entity.file.basename]);
}

// ---- Labels, ordering and visibility used by the list views (rest of `entity_meta_utils.js`) ----
const PROJECT_STATUS_LABELS: Record<string, string> = { planning: "📝 計画", running: "🏃 進行中", stopped: "⏸️ 停止", stable: "🟦 安定", done: "✅ 完了", cancelled: "🚫 キャンセル" };
const PROJECT_STATUS_ORDER: Record<string, number> = { running: 0, planning: 1, stopped: 2, stable: 3, done: 4, cancelled: 5 };
const WORKSPACE_LIFECYCLE_LABELS: Record<string, string> = { active: "✅ 有効", inactive: "⏸️ 休止", archived: "📦 アーカイブ" };
const WORKSPACE_LIFECYCLE_ORDER: Record<string, number> = { active: 0, inactive: 1, archived: 2 };
const PRIORITY_LABELS: Record<string, string> = { high: "🔴 高", medium: "🟡 中", low: "🟢 低", none: "▫️ 無" };

export const projectStatusLabel = (v: unknown) => { const k = normalizeProjectStatus(v); return k ? PROJECT_STATUS_LABELS[k] : `❓ ${String(v ?? "")}`; };
export const projectStatusOrder = (v: unknown) => { const k = normalizeProjectStatus(v); return k ? PROJECT_STATUS_ORDER[k] : 999; };
export const workspaceLifecycleLabel = (v: unknown) => { const k = normalizeWorkspaceLifecycle(v); return k ? WORKSPACE_LIFECYCLE_LABELS[k] : `❓ ${String(v ?? "")}`; };
export const workspaceLifecycleOrder = (v: unknown) => { const k = normalizeWorkspaceLifecycle(v); return k ? WORKSPACE_LIFECYCLE_ORDER[k] : 999; };
export function isWorkspaceVisibleLifecycle(v: unknown): boolean { const l = normalizeWorkspaceLifecycle(v); return l === "active" || l === "inactive"; }
export function isProjectListStatus(v: unknown): boolean { const s = normalizeProjectStatus(v); return s === "planning" || s === "running" || s === "stopped" || s === "stable"; }
export function isProjectAttentionStatus(v: unknown): boolean { const s = normalizeProjectStatus(v); return s === "planning" || s === "running" || s === "stopped"; }
export const isProjectArchivedStatus = (v: unknown) => normalizeProjectStatus(v) === "done";
export const isProjectHiddenStatus = (v: unknown) => normalizeProjectStatus(v) === "cancelled";
export function normalizePriority(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return "none";
  const key = String(value).trim();
  return Object.prototype.hasOwnProperty.call(PRIORITY_LABELS, key) && key !== "none" ? key : null;
}
export const priorityLabel = (v: unknown) => { const k = normalizePriority(v); return k ? PRIORITY_LABELS[k] : `❓ ${String(v ?? "")}`; };
/** Dates in the tables: `-` when empty, otherwise the text (the page's `mday` is already `YYYY-MM-DD`). */
export const formatDate = (value: unknown): string => !value ? "-" : String(value);

// ---- Notes (`note_meta_utils.js`) ----
const NOTE_CATEGORY_LABELS: Record<string, string> = { memo: "メモ", document: "ドキュメント", list: "リスト", log: "ログ", index: "インデックス", none: "▫️" };
export const normalizeNoteLifecycle = (v: unknown) => { const k = String(v ?? "").trim(); return k === "active" || k === "archived" ? k : null; };
export const isNoteActive = (v: unknown) => normalizeNoteLifecycle(v) === "active";
export const isNoteArchived = (v: unknown) => normalizeNoteLifecycle(v) === "archived";
export function noteCategoryLabel(value: unknown): string {
  let key: string | null;
  if (value === null || value === undefined || value === "") key = "none";
  else { const k = String(value).trim(); key = Object.prototype.hasOwnProperty.call(NOTE_CATEGORY_LABELS, k) && k !== "none" ? k : null; }
  return key ? NOTE_CATEGORY_LABELS[key] : `❓ ${String(value ?? "")}`;
}
