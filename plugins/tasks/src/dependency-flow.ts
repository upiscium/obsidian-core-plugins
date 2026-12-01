// Framework-free flows of the three dependency commands (add parent / add child / remove).
// Port of ObsidianCore add_task_dependency.js, add_child_task_dependency.js and
// remove_task_dependency.js, plus guards: eligibility and the written note are re-checked
// right before writing, and a note that changed while the user was choosing is never overwritten.
import { asArray, referenceLabel, type FileLike } from "../../../packages/shared/src/reference";
import { wouldCreateCycle } from "../../../packages/shared/src/graph";
import {
  isTaskActionableStatus, isTaskType, normalizeTaskStatus, stripTaskTimestamp, taskStatusLabel, taskStatusOrder
} from "../../../packages/shared/src/task";
import { normalizeLinkpath } from "../../../packages/shared/src/reference";

export type Frontmatter = Record<string, unknown>;
export interface FileRef extends FileLike { extension: string }

export interface Deps {
  activeFile(): FileRef | null;
  markdownFiles(): FileRef[];
  frontmatter(file: FileRef): Frontmatter | null | undefined;
  /** `metadataCache.getFirstLinkpathDest` */
  resolveLink(linkpath: string, sourcePath: string): FileRef | null;
  /** `fileManager.generateMarkdownLink(target, sourcePath, undefined, alias)` */
  makeLink(target: FileRef, sourcePath: string, alias: string): string;
  /** Resolves null when cancelled. */
  choose<T>(prompt: string, labels: string[], values: T[]): Promise<T | null>;
  /** Runs `mutate` on the live frontmatter (Obsidian: `processFrontMatter`). */
  update(file: FileRef, mutate: (frontmatter: Frontmatter) => void): Promise<void>;
  notify(message: string): void;
}

export type Result =
  | { status: "updated" }
  | { status: "cancelled" | "rejected"; reason: string };

interface TaskItem { file: FileRef; fm: Frontmatter; title: string; status: string | null; project: string }

const rejected = (deps: Deps, reason: string, message: string): Result => {
  deps.notify(message);
  return { status: "rejected", reason };
};

const resolveLinkFile = (deps: Deps, value: unknown, sourcePath: string): FileRef | null => {
  const linkpath = normalizeLinkpath(value);
  return linkpath ? deps.resolveLink(linkpath, sourcePath) ?? null : null;
};

function dependencyPaths(deps: Deps, file: FileRef): Set<string> {
  const fm = deps.frontmatter(file) ?? {};
  return new Set(asArray(fm.depends_on).map(v => resolveLinkFile(deps, v, file.path)?.path).filter((p): p is string => Boolean(p)));
}

function outgoingOf(deps: Deps) {
  const byPath = new Map(deps.markdownFiles().map(f => [f.path, f]));
  return (path: string): string[] => {
    const file = byPath.get(path);
    if (!file || file.extension !== "md") return [];
    return [...dependencyPaths(deps, file)];
  };
}

const taskTitle = (file: FileRef, fm: Frontmatter) => String(fm.title ?? "").trim() || stripTaskTimestamp(file.basename);

function taskCandidates(deps: Deps): TaskItem[] {
  return deps.markdownFiles()
    .filter(file => file.path.startsWith("02-Task/"))
    .map(file => {
      const fm = deps.frontmatter(file) ?? {};
      return { file, fm, title: taskTitle(file, fm), status: normalizeTaskStatus(fm.status), project: referenceLabel(fm.project) };
    })
    .filter(task => isTaskType(task.fm.type) && task.status !== null)
    .sort((a, b) => {
      const status = taskStatusOrder(a.status) - taskStatusOrder(b.status);
      return status !== 0 ? status : a.title.localeCompare(b.title, "ja");
    });
}

const taskLabel = (task: TaskItem) => `${taskStatusLabel(task.status)} | ${task.title}${task.project ? ` — ${task.project}` : ""}`;

function activeTask(deps: Deps): { file: FileRef; fm: Frontmatter } | Result {
  const file = deps.activeFile();
  if (!file || file.extension !== "md") return rejected(deps, "no-active-markdown", "Taskファイルを開いてから実行してください。");
  const fm = deps.frontmatter(file) ?? {};
  if (!isTaskType(fm.type)) return rejected(deps, "not-a-task", "現在のファイルはTaskではありません。");
  return { file, fm };
}
const isResult = (value: unknown): value is Result => typeof value === "object" && value !== null && "status" in value;

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
class StaleError extends Error {}

/** Writes `depends_on` of `target`, aborting if the live value differs from `expected`. */
async function writeDependsOn(deps: Deps, target: FileRef, expected: unknown, mutate: (current: string[]) => string[] | null): Promise<Result> {
  try {
    await deps.update(target, live => {
      if (!isTaskType(live.type) || !same(live.depends_on, expected)) throw new StaleError();
      const next = mutate(asArray(live.depends_on).map(v => String(v)));
      if (next === null) throw new StaleError();
      live.depends_on = next;
    });
  } catch (error) {
    if (error instanceof StaleError) {
      return rejected(deps, "stale-content", "選択中にTaskが変更されたため、依存関係を変更しませんでした。もう一度実行してください。");
    }
    return rejected(deps, "write-failed", "依存関係の変更に失敗しました。");
  }
  return { status: "updated" };
}

export async function addParentDependency(deps: Deps): Promise<Result> {
  const active = activeTask(deps);
  if (isResult(active)) return active;
  const { file: activeFile } = active;

  const outgoing = outgoingOf(deps);
  const existing = dependencyPaths(deps, activeFile);
  const candidates = taskCandidates(deps).filter(task =>
    task.file.path !== activeFile.path && isTaskActionableStatus(task.status) &&
    !existing.has(task.file.path) && !wouldCreateCycle(activeFile.path, task.file.path, outgoing));
  if (candidates.length === 0) return rejected(deps, "no-candidates", "追加できる親タスクがありません。");

  const initialDepends = active.fm.depends_on;
  const selected = await deps.choose("親タスクを選択", candidates.map(taskLabel), candidates);
  if (!selected) return { status: "cancelled", reason: "cancelled" };

  // Re-validate against the current state: the choice may be stale.
  if (deps.activeFile() !== activeFile) return rejected(deps, "stale-file", "対象のTaskが変わったため、依存関係を変更しませんでした。");
  const freshFm = deps.frontmatter(selected.file) ?? {};
  const freshOutgoing = outgoingOf(deps);
  if (!isTaskType(freshFm.type) || !isTaskActionableStatus(freshFm.status) ||
      dependencyPaths(deps, activeFile).has(selected.file.path) ||
      wouldCreateCycle(activeFile.path, selected.file.path, freshOutgoing)) {
    return rejected(deps, "stale-choice", "選択中に状況が変わったため、依存関係を追加しませんでした。もう一度実行してください。");
  }

  const link = deps.makeLink(selected.file, activeFile.path, selected.title);
  const result = await writeDependsOn(deps, activeFile, initialDepends, current => current.includes(link) ? current : [...current, link]);
  if (result.status === "updated") deps.notify(`親タスクを追加しました: ${selected.title}`);
  return result;
}

export async function addChildDependency(deps: Deps): Promise<Result> {
  const active = activeTask(deps);
  if (isResult(active)) return active;
  const { file: activeFile, fm: activeFm } = active;
  const activeTitle = taskTitle(activeFile, activeFm);

  const outgoing = outgoingOf(deps);
  const candidates = taskCandidates(deps).filter(task => {
    if (task.file.path === activeFile.path || !isTaskActionableStatus(task.status)) return false;
    return !dependencyPaths(deps, task.file).has(activeFile.path) &&
      !wouldCreateCycle(task.file.path, activeFile.path, outgoing);
  });
  if (candidates.length === 0) return rejected(deps, "no-candidates", "追加できる子タスクがありません。");

  const selected = await deps.choose("子タスクを選択", candidates.map(taskLabel), candidates);
  if (!selected) return { status: "cancelled", reason: "cancelled" };

  if (deps.activeFile() !== activeFile) return rejected(deps, "stale-file", "対象のTaskが変わったため、依存関係を変更しませんでした。");
  const freshActive = deps.frontmatter(activeFile) ?? {};
  const freshChild = deps.frontmatter(selected.file) ?? {};
  if (!isTaskType(freshActive.type) || !isTaskType(freshChild.type) || !isTaskActionableStatus(freshChild.status) ||
      dependencyPaths(deps, selected.file).has(activeFile.path) ||
      wouldCreateCycle(selected.file.path, activeFile.path, outgoingOf(deps))) {
    return rejected(deps, "stale-choice", "選択中に状況が変わったため、依存関係を追加しませんでした。もう一度実行してください。");
  }

  const link = deps.makeLink(activeFile, selected.file.path, activeTitle);
  const result = await writeDependsOn(deps, selected.file, selected.fm.depends_on, current => current.includes(link) ? current : [...current, link]);
  if (result.status === "updated") deps.notify(`子タスクを追加しました: ${selected.title}`);
  return result;
}

interface RemoveCandidate { kind: "parent" | "child"; value: string | null; file: FileRef | null; title: string; status: string | null; fm?: Frontmatter }

export async function removeDependency(deps: Deps): Promise<Result> {
  const active = activeTask(deps);
  if (isResult(active)) return active;
  const { file: activeFile, fm } = active;

  const parents: RemoveCandidate[] = asArray(fm.depends_on).map(value => {
    const raw = String(value);
    const file = resolveLinkFile(deps, raw, activeFile.path);
    const targetFm = file ? deps.frontmatter(file) ?? {} : {};
    return { kind: "parent" as const, value: raw, file, title: file ? taskTitle(file, targetFm) : referenceLabel(raw),
      status: file ? normalizeTaskStatus(targetFm.status) : null };
  });
  const children: RemoveCandidate[] = deps.markdownFiles()
    .filter(file => file.path.startsWith("02-Task/") && file.path !== activeFile.path)
    .map(file => ({ file, fm: deps.frontmatter(file) ?? {} }))
    .filter(item => isTaskType(item.fm.type))
    .filter(item => asArray(item.fm.depends_on).some(v => resolveLinkFile(deps, v, item.file.path)?.path === activeFile.path))
    .map(item => ({ kind: "child" as const, value: null, file: item.file, title: taskTitle(item.file, item.fm),
      status: normalizeTaskStatus(item.fm.status), fm: item.fm }));
  const candidates = [...parents, ...children];
  if (candidates.length === 0) return rejected(deps, "no-candidates", "削除できる依存関係がありません。");

  const labels = candidates.map(c => {
    const relation = c.kind === "parent" ? "親" : "子";
    if (!c.file) return `${relation} | ⚠️ 参照不明 | ${c.title || c.value}`;
    return `${relation} | ${taskStatusLabel(c.status)} | ${c.title}`;
  });
  const selected = await deps.choose("削除する依存関係を選択", labels, candidates);
  if (!selected) return { status: "cancelled", reason: "cancelled" };

  if (deps.activeFile() !== activeFile) return rejected(deps, "stale-file", "対象のTaskが変わったため、依存関係を変更しませんでした。");

  let result: Result;
  if (selected.kind === "parent") {
    result = await writeDependsOn(deps, activeFile, fm.depends_on, current => {
      const index = current.indexOf(selected.value as string);
      if (index < 0) return null; // already removed elsewhere
      return current.filter((_, i) => i !== index);
    });
  } else {
    const child = selected.file as FileRef;
    result = await writeDependsOn(deps, child, selected.fm?.depends_on, current => {
      const index = current.findIndex(v => resolveLinkFile(deps, v, child.path)?.path === activeFile.path);
      if (index < 0) return null;
      return current.filter((_, i) => i !== index);
    });
  }
  if (result.status === "updated") deps.notify(`依存関係を削除しました: ${selected.title || selected.value}`);
  return result;
}
