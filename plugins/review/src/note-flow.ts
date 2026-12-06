// "Keep proposal as Workspace Note / Project Note": move an AI proposal into a Workspace or Project
// folder and turn it into a note of that Workspace / Project (the same safe move-and-rewrite as
// "Keep as Idea": provenance kept, everything checked before and re-checked right before the move,
// rolled back if a step fails).
import {
  type EntityNote, entityMatchesReference, findEntityNotes, isProjectActiveStatus, isWorkspaceActiveLifecycle
} from "../../../packages/shared/src/entity";
import type { FileLike } from "../../../packages/shared/src/reference";
import { type NoteKind, isProposalNote, planNoteConversion } from "../../../packages/shared/src/proposal";
import { type Deps, type Note, rollbackMove, sanitizeFileName, uniqueMarkdownPath } from "./flows";

const msg = (error: unknown) => String((error as Error)?.message ?? error);
const LABEL: Record<NoteKind, string> = { "workspace-note": "Workspace Note", "project-note": "Project Note" };

const activeWorkspaces = (deps: Deps) => findEntityNotes(deps, { folder: "03-Workspace", types: ["workspace"], isEligible: e => isWorkspaceActiveLifecycle(e.lifecycle) });
const activeProjectsOf = (deps: Deps, workspace: EntityNote) => findEntityNotes(deps, { folder: "10-Project", types: ["project"], isEligible: e => isProjectActiveStatus(e.status) })
  .filter(p => entityMatchesReference(p.workspace, workspace));

// The Entry must sit at its canonical path (`03-Workspace/<n>/<n>.md`); the note goes into that folder.
function entryFolder(entry: EntityNote, root: string): string | null {
  const name = entry.file.basename;
  return entry.file.path === `${root}/${name}/${name}.md` ? `${root}/${name}` : null;
}

export async function keepProposalAsNote(deps: Deps, kind: NoteKind): Promise<Record<string, unknown>> {
  const label = LABEL[kind];
  const prefix = `${label}として保持`;
  const sourceFile = deps.activeFile();
  if (!sourceFile || sourceFile.extension !== "md") {
    deps.notify(`${prefix}: 対象Markdownノートが開かれていません。`);
    return { status: "rejected", reason: "no-active-markdown" };
  }
  const frontmatter = deps.frontmatter(sourceFile) ?? {};
  if (!isProposalNote(sourceFile.path, frontmatter)) {
    deps.notify(`${prefix}: 04-AI/Proposalsの提案ノートを開いてから実行してください。`);
    return { status: "rejected", reason: "not-a-proposal" };
  }

  const plannedPath = sourceFile.path;
  const originalContent = await deps.read(sourceFile);
  // Validate the whole conversion before asking anything or touching the Vault.
  const preview = planNoteConversion({ kind, sourcePath: sourceFile.path, frontmatter, content: originalContent, workspace: "preview", project: "preview" });
  if (!preview.ok) {
    deps.notify(`${prefix}: ${preview.error}`);
    return { status: "rejected", reason: "unsafe-source", error: preview.error };
  }

  // One proposal becomes one note: refuse if anything already came from this proposal.
  const findExisting = (): FileLike[] => deps.markdownFiles().filter(file => {
    if (file.path === sourceFile.path) return false;
    const fm = deps.frontmatter(file) ?? {};
    if (String(fm.ai_proposal_source_sha256 ?? "").trim() !== preview.sourceSha256) return false;
    if (String(fm.ai_proposal_generation_sha256 ?? "").trim() !== preview.generationSha256) {
      throw new Error("同じ出所のノートの生成記録が、この提案と一致しません。System Doctorで確認してください。");
    }
    return true;
  });
  let existing: FileLike[];
  try {
    existing = findExisting();
  } catch (error) {
    deps.notify(`${prefix}: ${msg(error)}`);
    return { status: "rejected", reason: "provenance-mismatch" };
  }
  if (existing.length > 0) {
    deps.notify(`同じ提案から作られたノートが既にあります: ${existing[0].path}。不要な提案ノートは削除してください。`);
    return { status: "rejected", reason: "already-converted", notePath: existing[0].path };
  }

  // Choose the owner.
  const workspaces = activeWorkspaces(deps);
  if (workspaces.length === 0) {
    deps.notify("Active Workspaceがありません。ノートを保存できません。");
    return { status: "cancelled" };
  }
  const workspace = await deps.choose(kind === "project-note" ? "ProjectのWorkspaceを選択" : `${label}の所属Workspaceを選択`, workspaces.map(e => e.displayName), workspaces);
  if (!workspace) { deps.notify(`${prefix}をキャンセルしました。`); return { status: "cancelled" }; }
  let project: EntityNote | null = null;
  if (kind === "project-note") {
    const projects = activeProjectsOf(deps, workspace);
    if (projects.length === 0) {
      deps.notify("このWorkspaceにはplanning / runningのProjectがありません。Project Noteを保存できません。");
      return { status: "rejected", reason: "no-project" };
    }
    project = await deps.choose("所属Projectを選択", projects.map(e => e.displayName), projects);
    if (!project) { deps.notify(`${prefix}をキャンセルしました。`); return { status: "cancelled" }; }
  }
  const owner = project ?? workspace;
  const folder = entryFolder(owner, project ? "10-Project" : "03-Workspace");
  if (!folder) {
    deps.notify(`${prefix}: ${project ? "Project" : "Workspace"} Entryが正規の場所にないため、保存先を決められません。`);
    return { status: "rejected", reason: "noncanonical-entry" };
  }

  // The proposal may have been edited / moved, a note created, or the owner changed while the user was choosing.
  const current = sourceFile.path === plannedPath && deps.fileAt(plannedPath) === sourceFile ? await deps.read(sourceFile) : null;
  if (current !== originalContent) {
    deps.notify(`${prefix}: 選択中に提案ノートが変更されたため、移動しませんでした。もう一度実行してください。`);
    return { status: "rejected", reason: "stale-source" };
  }
  try {
    if (findExisting().length > 0) throw new Error("exists");
  } catch {
    deps.notify(`${prefix}: 選択中に同じ提案のノートが作られたため、移動しませんでした。`);
    return { status: "rejected", reason: "stale-duplicate" };
  }
  const freshWorkspace = activeWorkspaces(deps).find(e => e.file.path === workspace.file.path);
  const freshProject = project && freshWorkspace
    ? activeProjectsOf(deps, freshWorkspace).find(p => p.file.path === (project as EntityNote).file.path) : null;
  if (!freshWorkspace || (project && !freshProject)) {
    deps.notify(`${prefix}: 選択中にWorkspace / Projectの状態が変わったため、移動しませんでした。もう一度実行してください。`);
    return { status: "rejected", reason: "stale-context" };
  }

  let notePath: string;
  let plan;
  try {
    notePath = uniqueMarkdownPath(deps, folder, sanitizeFileName(preview.title));
    plan = planNoteConversion({
      kind, sourcePath: sourceFile.path, frontmatter, content: originalContent,
      workspace: deps.makeLink(freshWorkspace.file, notePath, freshWorkspace.displayName),
      project: freshProject ? deps.makeLink(freshProject.file, notePath, freshProject.displayName) : null
    });
  } catch (error) {
    deps.notify(`${prefix}に失敗しました: ${msg(error)}`);
    return { status: "rejected", reason: "prepare-failed", error: msg(error) };
  }
  if (!plan.ok) {
    deps.notify(`${prefix}: ${plan.error}`);
    return { status: "rejected", reason: "unsafe-source", error: plan.error };
  }

  const sourcePath = sourceFile.path;
  try {
    await deps.rename(sourceFile, notePath);
    const noteFile = deps.fileAt(notePath);
    if (!noteFile || noteFile.extension !== "md") throw new Error(`移動後のファイルを取得できません: ${notePath}`);
    await deps.modify(noteFile, plan.content);
    try { await deps.open(noteFile as Note); } catch { /* the note exists; not opening it is not a failure */ }
    deps.notify(`${label}として保持しました: ${notePath}`);
    return { status: "kept", sourcePath, notePath };
  } catch (error) {
    const rollback = await rollbackMove(deps, { sourcePath, targetPath: notePath, originalContent }, "idea");
    const suffix = rollback.ok ? "元のノートへロールバックしました。" : `ロールバックにも失敗しました: ${rollback.errors.join(" / ")}`;
    deps.notify(`${prefix}に失敗しました: ${msg(error)}. ${suffix}`);
    return { status: "failed", sourcePath, notePath, rolledBack: rollback.ok, error: msg(error), rollbackErrors: rollback.errors };
  }
}
