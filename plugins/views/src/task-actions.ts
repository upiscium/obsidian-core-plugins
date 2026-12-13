// The writes behind the Task table buttons: done, Backlog -> Inbox, triage, delete.
// Each one changes only the frontmatter keys the Dataview view changed (or trashes the one Task), and only on a click.
import { applyTriagePatch, buildTriagePatch } from "../../../packages/shared/src/task-triage";
import type { ActionCell } from "../../../packages/shared/src/views-model";
import { deleteTask, type TaskFile } from "../../tasks/src/delete-task-flow";

type Simple = Extract<ActionCell, { action: "done" | "promote" }>;
export type Frontmatter = Record<string, unknown>;
export interface ActionDeps {
  /** The Markdown note at `path` (identity matters), or null. */
  file(path: string): TaskFile | null;
  /** The only way a note's frontmatter is changed here (`processFrontMatter`). */
  update(file: TaskFile, mutate: (fm: Frontmatter) => void): Promise<void>;
  notify(message: string): void;
  today(): string;
  /** `[[link]]` text for the note at `path`, as seen from `sourcePath` (generateMarkdownLink). */
  link(path: string, sourcePath: string, label: string): string;
  frontmatter(file: TaskFile): Frontmatter | null | undefined;
  /** Ask whether to trash the Task (`message` is deleteConfirmMessage). Resolves true to go ahead. */
  confirmDelete(info: { title: string; message: string }): Promise<boolean>;
  /** Local `.trash` (`vault.trash(file, false)`). */
  trash(file: TaskFile): Promise<void>;
}

/** What the delete confirmation says (the legacy wording). */
export const deleteConfirmMessage = (title: string) => `Task「${title}」をゴミ箱へ移動します。\n依存参照は更新されず、繰り返しTaskは再生成される場合があります。`;

const taskFile = (deps: ActionDeps, path: string): TaskFile => {
  const file = deps.file(path);
  if (!file || file.extension !== "md") throw new Error(`Taskファイルが見つかりません: ${path}`);
  return file;
};

/** status -> done; `completed` keeps an existing date, else today. */
export async function markDone(deps: ActionDeps, cell: Simple): Promise<boolean> {
  try {
    await deps.update(taskFile(deps, cell.path), fm => { fm.status = "done"; fm.completed = fm.completed || deps.today(); });
    deps.notify(`Taskを完了しました: ${cell.title}`);
    return true;
  } catch (error) {
    console.error(error);
    deps.notify("Taskの完了処理に失敗しました。");
    return false;
  }
}

/** Backlog item -> Inbox (backlog: false, triaged: false). */
export async function promoteToInbox(deps: ActionDeps, cell: Simple): Promise<boolean> {
  try {
    await deps.update(taskFile(deps, cell.path), fm => { fm.backlog = false; fm.triaged = false; });
    deps.notify(`Inboxへ移動しました: ${cell.title}`);
    return true;
  } catch (error) {
    console.error(error);
    deps.notify("Backlogからの移動に失敗しました。");
    return false;
  }
}

export interface TriageForm { priority: string; start: string; due: string; workspace: string; project: string }

/** Inbox "整理": priority / start / due / workspace / project and `triaged: true`. */
export async function applyTriage(deps: ActionDeps, cell: Extract<ActionCell, { action: "triage" }>, form: TriageForm): Promise<boolean> {
  try {
    const label = (options: { path: string; label: string }[], path: string) => options.find(o => o.path === path)?.label ?? "";
    const projects = cell.projects.filter(p => p.workspaces.includes(form.workspace));
    const project = projects.find(p => p.path === form.project);
    const workspaceOption = cell.workspaces.find(w => w.path === form.workspace);
    const patch = buildTriagePatch({
      priority: form.priority === "none" ? null : form.priority,
      start: form.start, due: form.due,
      workspace: workspaceOption ? deps.link(workspaceOption.path, cell.path, label(cell.workspaces, workspaceOption.path)) : null,
      project: project ? deps.link(project.path, cell.path, project.label) : null
    });
    await deps.update(taskFile(deps, cell.path), fm => { applyTriagePatch(fm, patch); });
    deps.notify(`Taskを整理しました: ${cell.title}`);
    return true;
  } catch (error) {
    console.error(error);
    deps.notify((error as Error)?.message ?? "Taskの整理に失敗しました。");
    return false;
  }
}

/** Move the Task to the local trash after a confirmation (the checks of the Delete Task command apply). */
export async function trashTask(deps: ActionDeps, cell: Extract<ActionCell, { action: "delete" }>): Promise<boolean> {
  try {
    const file = taskFile(deps, cell.path);
    const result = await deleteTask({
      activeFile: () => null, entryAt: path => deps.file(path), frontmatter: f => deps.frontmatter(f),
      confirm: async ({ title }) => ((await deps.confirmDelete({ title, message: deleteConfirmMessage(title) })) ? "DELETE" : null),
      trash: f => deps.trash(f), notify: deps.notify
    }, { file, completedOnly: cell.completedOnly });
    return result.ok;
  } catch (error) {
    console.error(error);
    deps.notify("Taskの削除処理に失敗しました。");
    return false;
  }
}
