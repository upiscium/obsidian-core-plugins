// "Delete Task": move one Task note to the local Obsidian trash.
// Port of ObsidianCore delete_task.js (#241): same checks, same messages, same result shapes.
// Only the one note is trashed; no references, recurring definitions or sibling files are changed.
export type Frontmatter = Record<string, unknown>;
export interface TaskFile { path: string; extension: string; basename: string; stat?: { mtime?: number; size?: number } }

export interface Deps {
  activeFile(): TaskFile | null | undefined;
  /** The vault entry at `path` (identity matters), or null. */
  entryAt(path: string): unknown;
  frontmatter(file: TaskFile): Frontmatter | null | undefined;
  /** Ask the user to type `token`. Resolves null when cancelled; may throw if the dialog cannot open. */
  confirm(info: { file: TaskFile; path: string; title: string; token: string }): Promise<string | null>;
  /** Local `.trash` (`vault.trash(file, false)`): not the system trash, never permanent deletion. */
  trash(file: TaskFile): Promise<void>;
  notify(message: string): void;
}

export interface Options {
  /** Only Tasks with `status: done` may be deleted (used by completed-Task lists). */
  completedOnly?: boolean;
  /** Delete this Task instead of the open note. */
  file?: TaskFile | null;
}

export type Result = { ok: true; path: string } | { ok: false; reason: string };

function isTaskPath(path: unknown): boolean {
  if (typeof path !== "string" || !path.startsWith("02-Task/") || !path.endsWith(".md")) return false;
  const segments = path.split("/");
  return segments.length >= 2 && segments.every(segment => segment.length > 0 && segment !== "." && segment !== "..");
}

export async function deleteTask(deps: Deps, options: Options = {}): Promise<Result> {
  const reject = (reason: string, message: string): Result => { deps.notify(message); return { ok: false, reason }; };

  const fromActive = options.file == null;
  const file = options.file ?? deps.activeFile();
  if (!file || file.extension !== "md" || !isTaskPath(file.path) ||
      file.basename !== file.path.split("/").at(-1)!.slice(0, -3)) {
    return reject("invalid-target", "削除: 02-Task内のTaskノートを指定してください。");
  }
  if (deps.entryAt(file.path) !== file || (fromActive && deps.activeFile() !== file)) {
    return reject("stale-target", "削除: 対象Taskを確認できません。");
  }

  const initialMeta = deps.frontmatter(file);
  if (initialMeta?.type !== "task") return reject("unsupported-type", "削除: Task以外のノートは削除できません。");
  if (options.completedOnly === true && initialMeta.status !== "done") {
    return reject("not-completed", "削除: 完了済みTaskのみ削除できます。");
  }

  const path = file.path;
  const snapshot = {
    mtime: file.stat?.mtime ?? null,
    size: file.stat?.size ?? null,
    metadata: JSON.stringify(initialMeta)
  };
  const token = "DELETE";
  let answer: string | null;
  try {
    answer = await deps.confirm({ file, path, title: String(initialMeta.title || file.basename), token });
  } catch {
    return reject("confirmation-failed", "削除: 確認ダイアログを開けませんでした。");
  }
  if (answer !== token) return reject("cancelled", "Task削除をキャンセルしました。");

  // The user may have edited / replaced the Task while the prompt was open.
  const currentMeta = deps.frontmatter(file);
  if (file.path !== path || deps.entryAt(path) !== file ||
      (fromActive && deps.activeFile() !== file) ||
      currentMeta?.type !== "task" ||
      (options.completedOnly === true && currentMeta.status !== "done") ||
      (file.stat?.mtime ?? null) !== snapshot.mtime ||
      (file.stat?.size ?? null) !== snapshot.size ||
      JSON.stringify(currentMeta) !== snapshot.metadata) {
    return reject("changed-since-confirmation", "削除: 確認中にTaskが変更されたため中止しました。");
  }

  try {
    await deps.trash(file);
  } catch {
    return reject("trash-failed", "削除: ゴミ箱への移動結果が不明です。Vaultを確認してください。");
  }
  deps.notify("Task「" + String(initialMeta.title || file.basename) + "」をゴミ箱へ移動しました。");
  return { ok: true, path };
}
