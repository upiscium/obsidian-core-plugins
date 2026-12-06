// Review actions for AI proposals and promotable notes: Discard, Keep as Idea, Promote to Knowledge.
// Ports of ObsidianCore discard_proposal.js, keep_proposal_as_idea.js and promote_to_knowledge.js.
// Same checks, messages and rollback behavior. Additions: the note is re-read right before any
// move, so a proposal edited while the user was confirming is never moved or overwritten with stale
// content, and Idea / destination collisions are re-checked.
import {
  type EntityNote, type EntitySource, entityMatchesReference, findEntityNotes,
  isProjectActiveStatus, isWorkspaceActiveLifecycle
} from "../../../packages/shared/src/entity";
import type { FileLike } from "../../../packages/shared/src/reference";
import { IDEA_ROOT, isProposalNote, planIdeaConversion } from "../../../packages/shared/src/proposal";
import {
  KNOWLEDGE_ROOT, applyPromotedFrontmatter, isPromotableType, planPromotion
} from "../../../packages/shared/src/knowledge-promotion";

export type Frontmatter = Record<string, unknown>;
export interface Note { path: string; extension: string; basename: string }

export interface Deps extends EntitySource {
  activeFile(): Note | null | undefined;
  frontmatter(file: FileLike): Frontmatter | null | undefined;
  read(file: Note): Promise<string>;
  /** The note at `path` if it is a file, otherwise null. */
  fileAt(path: string): Note | null;
  /** True when `path` is an existing folder. */
  isFolder(path: string): boolean;
  rename(file: Note, newPath: string): Promise<void>;
  modify(file: Note, content: string): Promise<void>;
  /** Respects the user's deletion setting (system trash / .trash / permanent). */
  trash(file: Note): Promise<void>;
  createFolder(path: string): Promise<void>;
  update(file: Note, mutate: (frontmatter: Frontmatter) => void): Promise<void>;
  open(file: Note): Promise<void>;
  makeLink(target: { path: string; basename: string }, sourcePath: string, alias: string): string;
  choose<T>(prompt: string, labels: string[], values: T[]): Promise<T | null>;
  today(): string;
  notify(message: string): void;
}

const msg = (error: unknown) => String((error as Error)?.message ?? error);

// ---------------------------------------------------------------- Discard

export async function discardProposal(deps: Deps): Promise<Record<string, unknown>> {
  const file = deps.activeFile();
  if (!file || file.extension !== "md") {
    deps.notify("破棄: 対象Markdownノートが開かれていません。");
    return { status: "rejected", reason: "no-active-markdown" };
  }
  const frontmatter = deps.frontmatter(file) ?? {};
  if (!isProposalNote(file.path, frontmatter)) {
    deps.notify("破棄: 04-AI/Proposalsの提案ノートを開いてから実行してください。");
    return { status: "rejected", reason: "not-a-proposal" };
  }

  const choice = await deps.choose("提案を破棄", [`破棄する: ${file.path}`, "キャンセル"], ["discard", "cancel"]);
  if (choice !== "discard") {
    deps.notify("破棄をキャンセルしました。");
    return { status: "cancelled" };
  }

  const path = file.path;
  // The note may have been moved or removed while the user was confirming.
  if (deps.fileAt(path) !== file) {
    deps.notify("破棄: 対象の提案ノートが見つかりません。");
    return { status: "rejected", reason: "stale-target" };
  }
  try {
    await deps.trash(file);
  } catch (error) {
    deps.notify(`破棄に失敗しました: ${msg(error)}`);
    return { status: "failed", path, error: msg(error) };
  }
  deps.notify(`提案を破棄しました: ${path}`);
  return { status: "discarded", path };
}

// ---------------------------------------------------------------- shared helpers

interface RollbackResult { ok: boolean; errors: string[] }

export async function ensureFolder(deps: Deps, path: string): Promise<void> {
  let current = "";
  for (const part of String(path).split("/").filter(Boolean)) {
    current = current ? `${current}/${part}` : part;
    if (deps.isFolder(current)) continue;
    if (deps.fileAt(current)) throw new Error(`フォルダではありません: ${current}`);
    await deps.createFolder(current);
  }
}

export function uniqueMarkdownPath(deps: Deps, folder: string, basename: string): string {
  if (!basename) throw new Error("Idea filenameが空です");
  let suffix = 1;
  while (true) {
    const name = suffix === 1 ? basename : `${basename}-${suffix}`;
    const path = `${folder}/${name}.md`;
    if (!deps.fileAt(path) && !deps.isFolder(path)) return path;
    suffix += 1;
  }
}

export function sanitizeFileName(input: unknown): string {
  const name = String(input ?? "").trim().replace(/[\\/:*?"<>|#^\[\]]/g, "").replace(/\s+/g, " ");
  if (!name || name === "." || name === "..") return "";
  return name;
}

export async function rollbackMove(deps: Deps, a: { sourcePath: string; targetPath: string; originalContent: string }, variant: "idea" | "knowledge"): Promise<RollbackResult> {
  const { sourcePath, targetPath, originalContent } = a;
  const errors: string[] = [];
  const moved = deps.fileAt(targetPath);
  if (moved) {
    try {
      await deps.rename(moved, sourcePath);
    } catch (error) {
      errors.push(`rename: ${msg(error)}`);
    }
  }
  if (variant === "idea") {
    const restored = deps.fileAt(sourcePath) ?? deps.fileAt(targetPath);
    if (restored) {
      try {
        await deps.modify(restored, originalContent);
      } catch (error) {
        errors.push(`content: ${msg(error)}`);
      }
    } else {
      errors.push("file: 元のノートも移動先も見つかりません");
    }
  } else {
    const restored = deps.fileAt(sourcePath);
    if (restored) {
      try {
        await deps.modify(restored, originalContent);
      } catch (error) {
        errors.push(`content: ${msg(error)}`);
      }
    } else {
      const destination = deps.fileAt(targetPath);
      if (destination) {
        try {
          await deps.modify(destination, originalContent);
        } catch (error) {
          errors.push(`destination-content: ${msg(error)}`);
        }
      } else {
        errors.push("file: source/destinationの両方が見つかりません");
      }
    }
  }
  return { ok: errors.length === 0 && Boolean(deps.fileAt(sourcePath)), errors };
}

// ---------------------------------------------------------------- Keep as Idea

export async function keepProposalAsIdea(deps: Deps): Promise<Record<string, unknown>> {
  const sourceFile = deps.activeFile();
  if (!sourceFile || sourceFile.extension !== "md") {
    deps.notify("Ideaとして保持: 対象Markdownノートが開かれていません。");
    return { status: "rejected", reason: "no-active-markdown" };
  }
  const frontmatter = deps.frontmatter(sourceFile) ?? {};
  if (!isProposalNote(sourceFile.path, frontmatter)) {
    deps.notify("Ideaとして保持: 04-AI/Proposalsの提案ノートを開いてから実行してください。");
    return { status: "rejected", reason: "not-a-proposal" };
  }

  const plannedPath = sourceFile.path;
  const originalContent = await deps.read(sourceFile);
  // Validate the whole conversion before asking anything or touching the Vault.
  const preview = planIdeaConversion({ sourcePath: sourceFile.path, frontmatter, content: originalContent, created: "2000-01-01", workspace: "preview" });
  if (!preview.ok) {
    deps.notify(`Ideaとして保持: ${preview.error}`);
    return { status: "rejected", reason: "unsafe-source", error: preview.error };
  }

  const findExisting = (): FileLike[] => {
    return deps.markdownFiles()
      .filter(file => file.path.startsWith(`${IDEA_ROOT}/`))
      .filter(file => {
        const fm = deps.frontmatter(file) ?? {};
        if (fm.type !== "idea" || String(fm.ai_proposal_source_sha256 ?? "").trim() !== preview.sourceSha256) return false;
        if (String(fm.ai_proposal_generation_sha256 ?? "").trim() !== preview.generationSha256) {
          throw new Error("同じ出所のIdeaの生成記録が、この提案と一致しません。System Doctorで確認してください。");
        }
        return true;
      });
  };
  let existing: FileLike[];
  try {
    existing = findExisting();
  } catch (error) {
    deps.notify(`Ideaとして保持: ${msg(error)}`);
    return { status: "rejected", reason: "provenance-mismatch" };
  }
  if (existing.length > 0) {
    // Never delete the proposal on the user's behalf: a person decides which copy stays.
    deps.notify(`同じ提案から作られたIdeaが既にあります: ${existing[0].path}。不要な提案ノートは削除してください。`);
    return { status: "rejected", reason: "idea-already-exists", ideaPath: existing[0].path };
  }

  const context = await chooseContext(deps);
  if (!context) {
    deps.notify("Ideaとして保持をキャンセルしました。");
    return { status: "cancelled" };
  }

  // The proposal may have been edited / moved, or a copy created, while the user was choosing.
  const current = sourceFile.path === plannedPath && deps.fileAt(plannedPath) === sourceFile ? await deps.read(sourceFile) : null;
  if (current !== originalContent) {
    deps.notify("Ideaとして保持: 選択中に提案ノートが変更されたため、移動しませんでした。もう一度実行してください。");
    return { status: "rejected", reason: "stale-source" };
  }
  try {
    if (findExisting().length > 0) throw new Error("exists");
  } catch {
    deps.notify("Ideaとして保持: 選択中に同じ提案のIdeaが作られたため、移動しませんでした。");
    return { status: "rejected", reason: "stale-duplicate" };
  }
  const freshWorkspace = findEntityNotes(deps, { folder: "03-Workspace", types: ["workspace"],
    isEligible: e => isWorkspaceActiveLifecycle(e.lifecycle) }).find(e => e.file.path === context.workspace.file.path);
  const freshProject = context.project && freshWorkspace
    ? findEntityNotes(deps, { folder: "10-Project", types: ["project"], isEligible: e => isProjectActiveStatus(e.status) })
      .filter(p => entityMatchesReference(p.workspace, freshWorkspace))
      .find(p => p.file.path === (context.project as EntityNote).file.path)
    : null;
  if (!freshWorkspace || (context.project && !freshProject)) {
    deps.notify("Ideaとして保持: 選択中にWorkspace / Projectの状態が変わったため、移動しませんでした。もう一度実行してください。");
    return { status: "rejected", reason: "stale-context" };
  }

  let ideaPath: string;
  let plan;
  try {
    await ensureFolder(deps, IDEA_ROOT);
    ideaPath = uniqueMarkdownPath(deps, IDEA_ROOT, sanitizeFileName(preview.title));
    const created = deps.today();
    plan = planIdeaConversion({
      sourcePath: sourceFile.path, frontmatter, content: originalContent, created,
      workspace: deps.makeLink(freshWorkspace.file, ideaPath, freshWorkspace.displayName),
      project: freshProject ? deps.makeLink(freshProject.file, ideaPath, freshProject.displayName) : null
    });
  } catch (error) {
    deps.notify(`Ideaとして保持に失敗しました: ${msg(error)}`);
    return { status: "rejected", reason: "prepare-failed", error: msg(error) };
  }
  if (!plan.ok) {
    deps.notify(`Ideaとして保持: ${plan.error}`);
    return { status: "rejected", reason: "unsafe-source", error: plan.error };
  }

  const sourcePath = sourceFile.path;
  try {
    await deps.rename(sourceFile, ideaPath);
    const ideaFile = deps.fileAt(ideaPath);
    if (!ideaFile || ideaFile.extension !== "md") throw new Error(`移動後のファイルを取得できません: ${ideaPath}`);
    await deps.modify(ideaFile, plan.content);
    try { await deps.open(ideaFile); } catch { /* the Idea exists; not opening it is not a failure */ }
    deps.notify(`Ideaとして保持しました: ${ideaPath}`);
    return { status: "kept", sourcePath, ideaPath };
  } catch (error) {
    const rollback = await rollbackMove(deps, { sourcePath, targetPath: ideaPath, originalContent }, "idea");
    const suffix = rollback.ok ? "元のノートへロールバックしました。" : `ロールバックにも失敗しました: ${rollback.errors.join(" / ")}`;
    deps.notify(`Ideaとして保持に失敗しました: ${msg(error)}. ${suffix}`);
    return { status: "failed", sourcePath, ideaPath, rolledBack: rollback.ok, error: msg(error), rollbackErrors: rollback.errors };
  }
}

async function chooseContext(deps: Deps): Promise<{ workspace: EntityNote; project: EntityNote | null } | null> {
  const workspaces = findEntityNotes(deps, { folder: "03-Workspace", types: ["workspace"], isEligible: e => isWorkspaceActiveLifecycle(e.lifecycle) });
  if (workspaces.length === 0) {
    deps.notify("Active Workspaceがありません。Ideaを保存できません。");
    return null;
  }
  const workspace = await deps.choose("IdeaのWorkspaceを選択", workspaces.map(e => e.displayName), workspaces);
  if (!workspace) return null;

  const projects = findEntityNotes(deps, { folder: "10-Project", types: ["project"], isEligible: e => isProjectActiveStatus(e.status) })
    .filter(p => entityMatchesReference(p.workspace, workspace));
  if (projects.length === 0) return { workspace, project: null };

  const none = { kind: "none" as const };
  const project = await deps.choose<EntityNote | typeof none>("IdeaのProjectを選択",
    ["▫️ Projectを設定しない", ...projects.map(e => e.displayName)], [none, ...projects]);
  if (!project) return null;
  return { workspace, project: "kind" in project ? null : project };
}

// ---------------------------------------------------------------- Promote to Knowledge

export async function promoteToKnowledge(deps: Deps): Promise<Record<string, unknown>> {
  const sourceFile = deps.activeFile();
  if (!sourceFile || sourceFile.extension !== "md") {
    deps.notify("Knowledge昇格: 対象Markdownノートが開かれていません。");
    return { status: "rejected", reason: "no-active-markdown" };
  }
  const frontmatter = deps.frontmatter(sourceFile) ?? {};
  if (!isPromotableType(frontmatter.type)) {
    deps.notify(`Knowledge昇格: 対象外のtypeです: ${String(frontmatter.type ?? "")}`);
    return { status: "rejected", reason: "unsupported-type" };
  }

  const plannedPath = sourceFile.path;
  const originalContent = await deps.read(sourceFile);
  const plan = planPromotion({ sourcePath: sourceFile.path, frontmatter, content: originalContent });
  if (!plan.ok) {
    deps.notify(`Knowledge昇格: ${plan.error}`);
    return { status: "rejected", reason: "unsafe-source", error: plan.error };
  }
  if (!deps.isFolder(KNOWLEDGE_ROOT)) {
    deps.notify(`Knowledge昇格: ${KNOWLEDGE_ROOT} フォルダが見つかりません。`);
    return { status: "rejected", reason: "missing-knowledge-folder" };
  }
  if (deps.fileAt(plan.destinationPath) || deps.isFolder(plan.destinationPath)) {
    deps.notify(`Knowledge昇格: 移動先が既に存在します: ${plan.destinationPath}`);
    return { status: "rejected", reason: "destination-collision" };
  }

  const choice = await deps.choose("Knowledgeに昇格", [`昇格する: ${sourceFile.path} → ${plan.destinationPath}`, "キャンセル"], ["promote", "cancel"]);
  if (choice !== "promote") {
    deps.notify("Knowledge昇格をキャンセルしました。");
    return { status: "cancelled" };
  }

  const sourcePath = plannedPath;
  // The note may have been edited / moved, or the destination taken, while the user was confirming.
  const current = sourceFile.path === sourcePath && deps.fileAt(sourcePath) === sourceFile ? await deps.read(sourceFile) : null;
  if (current !== originalContent) {
    deps.notify("Knowledge昇格: 確認中にノートが変更されたため、移動しませんでした。もう一度実行してください。");
    return { status: "rejected", reason: "stale-source" };
  }
  if (deps.fileAt(plan.destinationPath) || deps.isFolder(plan.destinationPath)) {
    deps.notify(`Knowledge昇格: 移動先が既に存在します: ${plan.destinationPath}`);
    return { status: "rejected", reason: "destination-collision" };
  }

  try {
    await deps.rename(sourceFile, plan.destinationPath);
    const destinationFile = deps.fileAt(plan.destinationPath);
    if (!destinationFile || destinationFile.extension !== "md") throw new Error(`移動後のファイルを取得できません: ${plan.destinationPath}`);
    await deps.modify(destinationFile, plan.content);
    await deps.update(destinationFile, fm => { applyPromotedFrontmatter(fm as Record<string, any>); });
    try { await deps.open(destinationFile); } catch { /* promoted; not opening it is not a failure */ }
    deps.notify(`Knowledgeへ昇格しました: ${plan.destinationPath}`);
    return { status: "promoted", sourcePath, destinationPath: plan.destinationPath };
  } catch (error) {
    const rollback = await rollbackMove(deps, { sourcePath, targetPath: plan.destinationPath, originalContent }, "knowledge");
    const suffix = rollback.ok ? "元のノートへロールバックしました。" : `ロールバックにも失敗しました: ${rollback.errors.join(" / ")}`;
    deps.notify(`Knowledge昇格に失敗しました: ${msg(error)}. ${suffix}`);
    return { status: "failed", sourcePath, destinationPath: plan.destinationPath, rolledBack: rollback.ok, error: msg(error), rollbackErrors: rollback.errors };
  }
}
