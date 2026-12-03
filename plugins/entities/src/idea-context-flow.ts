// "Set Idea Workspace / Project". Port of ObsidianCore select_idea_context.js (#235) with write
// guards: the choice is re-validated right before writing, and an Idea whose context or
// adoption changed while the user was choosing is never overwritten.
import {
  type EntityNote, type EntitySource, entityMatchesReference, findEntityNotes,
  isProjectActiveStatus, isWorkspaceActiveLifecycle
} from "../../../packages/shared/src/entity";
import type { FileLike } from "../../../packages/shared/src/reference";

export type Frontmatter = Record<string, unknown>;
export interface FileRef extends FileLike { extension: string }

export interface Deps extends EntitySource {
  activeFile(): FileRef | null;
  makeLink(target: FileLike, sourcePath: string, alias: string): string;
  choose<T>(prompt: string, labels: string[], values: T[]): Promise<T | null>;
  update(file: FileRef, mutate: (frontmatter: Frontmatter) => void): Promise<void>;
  notify(message: string): void;
}

export type Result =
  | { status: "updated"; workspace: string; project: string | null }
  | { status: "cancelled" | "rejected"; reason: string };

const rejected = (deps: Deps, reason: string, message: string): Result => { deps.notify(message); return { status: "rejected", reason }; };
const nonempty = (value: unknown) => value !== null && value !== undefined && value !== "";
// Adoption history (status adopted, or any adoption field) pins the Workspace / Project (#235).
const isAdoptionLocked = (fm: Frontmatter) => fm.status === "adopted" || nonempty(fm.adopted_project) || nonempty(fm.adopted_at);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
class StaleError extends Error {}
class LockedError extends Error {}

const workspacesOf = (deps: Deps) => findEntityNotes(deps, { folder: "03-Workspace", types: ["workspace"],
  isEligible: e => isWorkspaceActiveLifecycle(e.lifecycle) });
const projectsOf = (deps: Deps, workspace: EntityNote) => findEntityNotes(deps, { folder: "10-Project", types: ["project"],
  isEligible: e => isProjectActiveStatus(e.status) }).filter(p => entityMatchesReference(p.workspace, workspace));

export async function selectIdeaContext(deps: Deps): Promise<Result> {
  try {
    const file = deps.activeFile();
    if (!file || file.extension !== "md") return rejected(deps, "no-active-markdown", "Ideaを開いてから実行してください。");
    const fm = deps.frontmatter(file) ?? {};
    if (fm.type !== "idea" || !file.path.startsWith("05-Idea/")) return rejected(deps, "not-an-idea", "現在のファイルはIdeaではありません。");
    if (isAdoptionLocked(fm)) {
      return rejected(deps, "adoption-locked", "採用中または採用履歴のあるIdeaのWorkspace / Projectは変更できません。先に採用取消または履歴を修復してください。");
    }
    const before = { workspace: fm.workspace, project: fm.project };

    const workspaces = workspacesOf(deps);
    if (workspaces.length === 0) return rejected(deps, "no-workspace", "Active Workspaceがありません。");
    const workspace = await deps.choose("Workspaceを選択", workspaces.map(e => e.displayName), workspaces);
    if (!workspace) return { status: "cancelled", reason: "cancelled" };

    const projects = projectsOf(deps, workspace);
    let project: EntityNote | null = null;
    if (projects.length > 0) {
      const none = { kind: "none" as const };
      const picked = await deps.choose<EntityNote | typeof none>("Projectを選択",
        ["▫️ Projectを設定しない", ...projects.map(e => e.displayName)], [none, ...projects]);
      if (!picked) return { status: "cancelled", reason: "cancelled" };
      if (!("kind" in picked)) project = picked;
    }

    // Re-read the Idea immediately before committing: adoption may have changed while a chooser was open.
    if (isAdoptionLocked(deps.frontmatter(file) ?? {})) {
      return rejected(deps, "adoption-locked", "選択中にIdeaが採用または履歴化されたため、Contextを変更しませんでした。先に採用取消または履歴を修復してください。");
    }
    if (deps.activeFile() !== file) return rejected(deps, "stale-file", "対象のIdeaが変わったため、Contextを変更しませんでした。");
    const freshWorkspace = workspacesOf(deps).find(e => e.file.path === workspace.file.path);
    const freshProject = project && freshWorkspace
      ? projectsOf(deps, freshWorkspace).find(e => e.file.path === (project as EntityNote).file.path) : null;
    if (!freshWorkspace || (project && !freshProject)) {
      return rejected(deps, "stale-choice", "選択中にWorkspace / Projectの状態が変わったため、変更しませんでした。もう一度実行してください。");
    }

    const workspaceLink = deps.makeLink(freshWorkspace.file, file.path, freshWorkspace.displayName);
    const projectLink = freshProject ? deps.makeLink(freshProject.file, file.path, freshProject.displayName) : null;
    await deps.update(file, live => {
      if (isAdoptionLocked(live)) throw new LockedError();
      if (live.type !== "idea" || !same(live.workspace, before.workspace) || !same(live.project, before.project)) throw new StaleError();
      live.workspace = workspaceLink;
      live.project = projectLink;
    });

    deps.notify("IdeaのWorkspace / Projectを更新しました。");
    return { status: "updated", workspace: workspaceLink, project: projectLink };
  } catch (error) {
    if (error instanceof StaleError) {
      return rejected(deps, "stale-content", "選択中にIdeaが変更されたため、Contextを変更しませんでした。もう一度実行してください。");
    }
    // Never echo exception text, file names or YAML.
    return rejected(deps, error instanceof LockedError ? "adoption-locked" : "write-failed",
      "IdeaのContextを更新できませんでした。設定と対象Ideaを確認してください。");
  }
}
