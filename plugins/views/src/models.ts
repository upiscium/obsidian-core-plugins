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
