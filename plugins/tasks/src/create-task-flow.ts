// "Create Task" / "Create Backlog": one form instead of a chain of QuickAdd prompts. Port of ObsidianCore
// task_create_flow.js: same note (frontmatter, body, path), same Daily Note handling, same write order and
// notices. The Workspace / Project chosen in the form are re-validated right before the note is created.
import {
  type EntityNote, type EntitySource, entityMatchesReference, findEntityNotes, isProjectTaskAssignableStatus, isWorkspaceTaskAssignableLifecycle
} from "../../../packages/shared/src/entity";
import type { FileLike } from "../../../packages/shared/src/reference";
import { isTaskActionableStatus, isTaskType, normalizeTaskStatus, stripTaskTimestamp, taskStatusLabel, taskStatusOrder } from "../../../packages/shared/src/task";
import { asArray, normalizeLinkpath, referenceLabel } from "../../../packages/shared/src/reference";
import {
  DAILY_TEMPLATE_PATH, FALLBACK_DAILY, TASK_ROOT, TASK_TEMPLATE_PATH, addTaskLine, buildDailyPath, buildTaskContent, fmt,
  renderKnownDailyTemplate, sanitizeFilename, stripLeadingFrontmatter, strictDate
} from "../../../packages/shared/src/task-create";

export type Mode = "actionable" | "backlog";
export type Frontmatter = Record<string, unknown>;
export interface NoteRef extends FileLike { extension: string }

export interface Candidate { file: NoteRef; title: string; status: string | null; project: string }

export interface Deps extends EntitySource {
  now(): Date;
  activeFile(): NoteRef | null;
  /** The file at `path` (null if none or a folder). */
  fileAt(path: string): NoteRef | null;
  exists(path: string): boolean;
  createFolder(path: string): Promise<void>;
  read(file: NoteRef): Promise<string>;
  /** Creates a new note. */
  create(path: string, content: string): Promise<NoteRef>;
  /** Replaces a note's text in one step (`vault.process`). */
  processText(file: NoteRef, update: (content: string) => string): Promise<void>;
  /** `fileManager.generateMarkdownLink(target, sourcePath, undefined, alias)` */
  makeLink(target: FileLike, sourcePath: string, alias: string): string;
  /** `metadataCache.getFirstLinkpathDest` */
  resolveLink(linkpath: string, sourcePath: string): NoteRef | null;
  update(file: NoteRef, mutate: (frontmatter: Frontmatter) => void): Promise<void>;
  notify(message: string): void;
}

export interface TaskInput {
  mode: Mode; title: string; priority: "high" | "medium" | "low" | null;
  start: string | null; due: string | null;
  workspace: EntityNote | null; project: EntityNote | null; dependencies: Candidate[];
}

export type Result = { status: "created"; path: string; warnings: string[] } | { status: "rejected"; reason: string };

const rejected = (deps: Deps, reason: string, message: string): Result => { deps.notify(message); return { status: "rejected", reason }; };

/** Tasks that can be chosen as dependencies (same list and order as the legacy chooser). */
export function dependencyCandidates(deps: Deps): Candidate[] {
  return deps.markdownFiles()
    .filter(file => file.path.startsWith(`${TASK_ROOT}/`))
    .map(file => {
      const fm = deps.frontmatter(file) ?? {};
      return { file: file as NoteRef, fm, title: String(fm.title ?? "").trim() || stripTaskTimestamp(file.basename), status: normalizeTaskStatus(fm.status), project: referenceLabel(fm.project), type: fm.type };
    })
    .filter(t => isTaskType(t.type) && isTaskActionableStatus(t.status))
    .sort((a, b) => { const s = taskStatusOrder(a.status) - taskStatusOrder(b.status); return s !== 0 ? s : a.title.localeCompare(b.title, "ja"); })
    .map(({ file, title, status, project }) => ({ file, title, status, project }));
}
export const candidateLabel = (t: Candidate) => `${taskStatusLabel(t.status)} | ${t.title}${t.project ? ` — ${t.project}` : ""}`;

export const eligibleWorkspaces = (deps: Deps) => findEntityNotes(deps, { folder: "03-Workspace", types: ["workspace"], isEligible: e => isWorkspaceTaskAssignableLifecycle(e.lifecycle) });
export const eligibleProjects = (deps: Deps, workspace: EntityNote) => findEntityNotes(deps, { folder: "10-Project", types: ["project"], isEligible: e => isProjectTaskAssignableStatus(e.status) })
  .filter(p => entityMatchesReference(p.workspace, workspace));

export async function createTask(deps: Deps, input: TaskInput): Promise<Result> {
  const backlog = input.mode === "backlog";
  const title = String(input.title ?? "").trim();
  if (!title) return rejected(deps, "empty-title", `${backlog ? "Backlogタイトル" : "Taskタイトル"}が空です。`);

  let start: string | null = null, due: string | null = null;
  if (!backlog) {
    if (input.start) {
      start = strictDate(input.start);
      if (!start) return rejected(deps, "invalid-start", "取り掛かる予定日はYYYY-MM-DD形式で入力してください。");
    }
    if (!input.due) return rejected(deps, "no-due", "期限を選んでください。");
    due = strictDate(input.due);
    if (!due) return rejected(deps, "invalid-due", "期限はYYYY-MM-DD形式で入力してください。");
    if (start && start > due) return rejected(deps, "start-after-due", "StartはDue以前の日付にしてください。");
  }

  // Workspace / Project must still be assignable now (the Vault may have changed while the form was open).
  const workspace = input.workspace ? eligibleWorkspaces(deps).find(e => e.file.path === input.workspace!.file.path) ?? null : null;
  const project = input.project && workspace ? eligibleProjects(deps, workspace).find(e => e.file.path === input.project!.file.path) ?? null : null;
  if ((input.workspace && !workspace) || (input.project && !project)) {
    return rejected(deps, "stale-context", "Workspace / Projectの状態が変わったため、Taskを作成しませんでした。もう一度選択してください。");
  }
  const dependencies = input.dependencies.filter(c => {
    const fm = deps.frontmatter(c.file) ?? {};
    return isTaskType(fm.type) && isTaskActionableStatus(fm.status);
  });

  const now = deps.now();
  const activeFile = deps.activeFile();
  const dailyPath = buildDailyPath(now);
  let taskPath: string;
  try {
    if (backlog) {
      taskPath = await prepareTaskFile(deps, now, title);
    } else {
      await ensureDailyNote(deps, dailyPath, now);
      taskPath = await prepareTaskFile(deps, now, title);
    }
  } catch {
    return rejected(deps, "prepare-failed", "Taskを作成できませんでした。");
  }

  const dailyFile = deps.fileAt(dailyPath);
  const sourceFile = activeFile?.extension === "md" ? activeFile : dailyFile;
  const source = sourceFile?.extension === "md"
    ? deps.makeLink(sourceFile, taskPath, sourceFile.basename)
    : `[[${dailyPath.replace(/\.md$/, "")}|${fmt(now, "YYYY-MM-DD")}]]`;
  const templateFile = deps.fileAt(TASK_TEMPLATE_PATH);
  if (!templateFile || templateFile.extension !== "md") return rejected(deps, "no-template", `Taskテンプレートが見つかりません: ${TASK_TEMPLATE_PATH}`);
  const body = stripLeadingFrontmatter(await deps.read(templateFile)).split("__TITLE__").join(title);

  const content = buildTaskContent({
    title, source, created: fmt(now, "YYYY-MM-DD"), ...(backlog ? {} : { start, due }),
    workspace: workspace ? deps.makeLink(workspace.file, taskPath, workspace.displayName) : null,
    project: project ? deps.makeLink(project.file, taskPath, project.displayName) : null,
    priority: input.priority, triaged: true, backlog, body
  });

  let taskFile: NoteRef;
  try {
    taskFile = await deps.create(taskPath, content);
  } catch {
    return rejected(deps, "create-failed", "Taskを作成できませんでした。");
  }

  const warnings: string[] = [];
  try {
    await applyDependencies(deps, taskFile, dependencies);
  } catch {
    const message = backlog ? "Backlog Taskは作成しましたが、依存Taskの設定に失敗しました。" : "Taskは作成しましたが、依存Taskの設定に失敗しました。";
    warnings.push(message); deps.notify(message);
  }
  if (!backlog) {
    try {
      await appendTaskLinkToDaily(deps, dailyPath, taskFile, title);
    } catch {
      const message = "Taskは作成しましたが、Daily Noteへのリンク追加に失敗しました。";
      warnings.push(message); deps.notify(message);
      return { status: "created", path: taskFile.path, warnings };
    }
  }
  deps.notify(backlog ? `Backlogへ追加しました: ${title}` : `Taskを作成しました: ${title}`);
  return { status: "created", path: taskFile.path, warnings };
}

async function ensureFolder(deps: Deps, folderPath: string): Promise<void> {
  let current = "";
  for (const part of String(folderPath).split("/").filter(Boolean)) {
    current = current ? `${current}/${part}` : part;
    if (!deps.exists(current)) await deps.createFolder(current);
  }
}

async function prepareTaskFile(deps: Deps, now: Date, title: string): Promise<string> {
  const folder = `${TASK_ROOT}/${fmt(now, "YYYY")}/${fmt(now, "MM")}`;
  await ensureFolder(deps, folder);
  const baseName = `${fmt(now, "YYYYMMDD-HHmmss-SSS")}-${sanitizeFilename(title)}`;
  let candidate = `${folder}/${baseName}.md`;
  for (let counter = 2; deps.exists(candidate); counter += 1) candidate = `${folder}/${baseName}-${counter}.md`;
  return candidate;
}

async function ensureDailyNote(deps: Deps, dailyPath: string, now: Date): Promise<void> {
  if (deps.exists(dailyPath)) {
    const existing = deps.fileAt(dailyPath);
    if (!existing || existing.extension !== "md") throw new Error(`Daily NoteのパスがMarkdownファイルではありません: ${dailyPath}`);
    return;
  }
  await ensureFolder(deps, dailyPath.split("/").slice(0, -1).join("/"));
  const template = deps.fileAt(DAILY_TEMPLATE_PATH);
  const content = template?.extension === "md" ? renderKnownDailyTemplate(await deps.read(template), now) : FALLBACK_DAILY;
  await deps.create(dailyPath, content);
}

async function applyDependencies(deps: Deps, taskFile: NoteRef, dependencies: Candidate[]): Promise<void> {
  if (dependencies.length === 0) return;
  const links = dependencies.map(task => ({ path: task.file.path, link: deps.makeLink(task.file, taskFile.path, task.title) }));
  await deps.update(taskFile, fm => {
    const current = asArray(fm.depends_on).map(value => String(value));
    const existingPaths = new Set(current.map(value => resolve(deps, value, taskFile.path)).filter((p): p is string => Boolean(p)));
    for (const dependency of links) {
      if (existingPaths.has(dependency.path)) continue;
      current.push(dependency.link);
      existingPaths.add(dependency.path);
    }
    fm.depends_on = current;
  });
}

function resolve(deps: Deps, value: string, sourcePath: string): string | null {
  const linkpath = normalizeLinkpath(value);
  return linkpath ? deps.resolveLink(linkpath, sourcePath)?.path ?? null : null;
}

async function appendTaskLinkToDaily(deps: Deps, dailyPath: string, taskFile: NoteRef, taskTitle: string): Promise<void> {
  const dailyFile = deps.fileAt(dailyPath);
  if (!dailyFile || dailyFile.extension !== "md") throw new Error(`Daily Noteが見つかりません: ${dailyPath}`);
  const line = `- ${deps.makeLink(taskFile, dailyPath, taskTitle)}`;
  await deps.processText(dailyFile, content => addTaskLine(content, taskFile.basename, line));
}
