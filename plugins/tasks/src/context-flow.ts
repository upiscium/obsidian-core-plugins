// "Set Task Workspace / Project". Port of ObsidianCore select_task_context.js with write guards:
// the choice is re-validated right before writing, and a Task whose context changed while the
// user was choosing is never overwritten.
import {
  type EntityNote, type EntitySource, entityMatchesReference, findEntityNotes,
  isProjectTaskAssignableStatus, isWorkspaceTaskAssignableLifecycle
} from "../../../packages/shared/src/entity";
import type { FileLike } from "../../../packages/shared/src/reference";
import { isTaskType } from "../../../packages/shared/src/task";

export type Frontmatter = Record<string, unknown>;
export interface FileRef extends FileLike { extension: string }

export interface Deps extends EntitySource {
  activeFile(): FileRef | null;
  /** `fileManager.generateMarkdownLink(target, sourcePath, undefined, alias)` */
  makeLink(target: FileLike, sourcePath: string, alias: string): string;
  choose<T>(prompt: string, labels: string[], values: T[]): Promise<T | null>;
  update(file: FileRef, mutate: (frontmatter: Frontmatter) => void): Promise<void>;
  notify(message: string): void;
}

export type Result =
  | { status: "updated" }
  | { status: "cancelled" | "rejected"; reason: string };

const rejected = (deps: Deps, reason: string, message: string): Result => { deps.notify(message); return { status: "rejected", reason }; };
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
class StaleError extends Error {}

const workspacesOf = (deps: Deps) => findEntityNotes(deps, { folder: "03-Workspace", types: ["workspace"],
  isEligible: e => isWorkspaceTaskAssignableLifecycle(e.lifecycle) });
const projectsOf = (deps: Deps, workspace: EntityNote) => findEntityNotes(deps, { folder: "10-Project", types: ["project"],
  isEligible: e => isProjectTaskAssignableStatus(e.status) }).filter(p => entityMatchesReference(p.workspace, workspace));

export async function selectTaskContext(deps: Deps): Promise<Result> {
  const file = deps.activeFile();
  if (!file || file.extension !== "md") return rejected(deps, "no-active-markdown", "Taskファイルを開いてから実行してください。");
  const initial = deps.frontmatter(file) ?? {};
  if (!isTaskType(initial.type)) return rejected(deps, "not-a-task", "現在のファイルはTaskではありません。");
  const before = { workspace: initial.workspace, project: initial.project };

  const workspaces = workspacesOf(deps);
  const none = { kind: "none" as const };
  const selectedWorkspace = await deps.choose<EntityNote | typeof none>(
    "Workspaceを選択", ["▫️ Workspaceを設定しない", ...workspaces.map(e => e.displayName)], [none, ...workspaces]);
  if (!selectedWorkspace) return { status: "cancelled", reason: "cancelled" };

  if ("kind" in selectedWorkspace) {
    const result = await write(deps, file, before, null, null);
    if (result.status === "updated") deps.notify("WorkspaceとProjectを未設定にしました。");
    return result;
  }

  const projects = projectsOf(deps, selectedWorkspace);
  let selectedProject: EntityNote | null = null;
  if (projects.length > 0) {
    const noProject = { kind: "none" as const };
    const picked = await deps.choose<EntityNote | typeof noProject>(
      "Projectを選択", ["▫️ Projectを設定しない", ...projects.map(e => e.displayName)], [noProject, ...projects]);
    if (!picked) return { status: "cancelled", reason: "cancelled" };
    selectedProject = "kind" in picked ? null : picked;
  }

  // Re-validate the choice against the current Vault.
  if (deps.activeFile() !== file) return rejected(deps, "stale-file", "対象のTaskが変わったため、Workspace / Projectを変更しませんでした。");
  const freshWorkspace = workspacesOf(deps).find(e => e.file.path === selectedWorkspace.file.path);
  const freshProject = selectedProject && freshWorkspace
    ? projectsOf(deps, freshWorkspace).find(e => e.file.path === (selectedProject as EntityNote).file.path)
    : null;
  if (!freshWorkspace || (selectedProject && !freshProject)) {
    return rejected(deps, "stale-choice", "選択中にWorkspace / Projectの状態が変わったため、変更しませんでした。もう一度実行してください。");
  }

  const result = await write(deps, file, before, freshWorkspace, freshProject ?? null);
  if (result.status === "updated") {
    deps.notify(projects.length === 0
      ? `Workspaceを設定しました。所属ProjectがないためProjectは未設定です: ${selectedWorkspace.displayName}`
      : "Workspace / Projectを更新しました。");
  }
  return result;
}

async function write(deps: Deps, file: FileRef, before: { workspace: unknown; project: unknown },
  workspace: EntityNote | null, project: EntityNote | null): Promise<Result> {
  const workspaceLink = workspace ? deps.makeLink(workspace.file, file.path, workspace.displayName) : null;
  const projectLink = project ? deps.makeLink(project.file, file.path, project.displayName) : null;
  try {
    await deps.update(file, live => {
      if (!isTaskType(live.type) || !same(live.workspace, before.workspace) || !same(live.project, before.project)) throw new StaleError();
      live.workspace = workspaceLink;
      live.project = projectLink;
    });
  } catch (error) {
    if (error instanceof StaleError) {
      return rejected(deps, "stale-content", "選択中にTaskが変更されたため、Workspace / Projectを変更しませんでした。もう一度実行してください。");
    }
    return rejected(deps, "write-failed", "Workspace / Projectの変更に失敗しました。");
  }
  return { status: "updated" };
}
