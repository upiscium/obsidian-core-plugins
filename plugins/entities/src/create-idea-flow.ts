// "Create Idea". Port of ObsidianCore create_idea.js (context-aware version, #235) with guards:
// the chosen Workspace / Project is re-validated right before the note is created, and a failed
// creation is reported without leaking details.
import {
  type EntityNote, type EntitySource, entityMatchesReference, findEntityNotes,
  isProjectActiveStatus, isWorkspaceActiveLifecycle
} from "../../../packages/shared/src/entity";
import type { FileLike } from "../../../packages/shared/src/reference";

export interface Deps extends EntitySource {
  activeFile(): (FileLike & { extension: string }) | null;
  /** `fileManager.generateMarkdownLink(target, sourcePath, undefined, alias)` */
  makeLink(target: FileLike, sourcePath: string, alias: string): string;
  choose<T>(prompt: string, labels: string[], values: T[]): Promise<T | null>;
  /** Resolves null when cancelled. */
  prompt(label: string): Promise<string | null>;
  /** Contents of `98-System/03-template/01-note/idea-note-template.md`, or null when missing. */
  readTemplate(): Promise<string | null>;
  exists(path: string): boolean;
  ensureFolder(path: string): Promise<void>;
  create(path: string, content: string): Promise<FileLike>;
  open(file: FileLike): Promise<void>;
  today(): string;
  notify(message: string): void;
}

export type Result =
  | { status: "created"; path: string; workspace: string; project: string | null }
  | { status: "cancelled" | "rejected"; reason: string };

const ROOT = "05-Idea";
const TEMPLATE_ERROR = "Idea Note templateが見つかりません。";

const rejected = (deps: Deps, reason: string, message: string): Result => { deps.notify(message); return { status: "rejected", reason }; };

const activeWorkspaces = (deps: Deps) => findEntityNotes(deps, { folder: "03-Workspace", types: ["workspace"],
  isEligible: e => isWorkspaceActiveLifecycle(e.lifecycle) });
const activeProjects = (deps: Deps) => findEntityNotes(deps, { folder: "10-Project", types: ["project"],
  isEligible: e => isProjectActiveStatus(e.status) });

type Entry =
  | { kind: "global" }
  | { kind: "refused"; message: string }
  | { kind: "workspace"; workspace: EntityNote }
  | { kind: "project"; workspace: EntityNote; project: EntityNote };

// Called from a Workspace / Project Entry, the Entry is the context. Anywhere else (Dashboard,
// Idea HUB, unrelated notes) the user chooses. An invalid Entry is refused, never replaced.
function resolveEntry(deps: Deps, workspaces: EntityNote[]): Entry {
  const active = deps.activeFile();
  if (!active || active.extension !== "md") return { kind: "global" };
  const fm = deps.frontmatter(active) ?? {};

  if (active.path.startsWith("03-Workspace/") && fm.type === "workspace") {
    const workspace = workspaces.find(e => e.file.path === active.path);
    return workspace ? { kind: "workspace", workspace }
      : { kind: "refused", message: "このWorkspaceはActiveではないため、Ideaを作成できません。" };
  }
  if (active.path.startsWith("10-Project/") && fm.type === "project") {
    const project = activeProjects(deps).find(e => e.file.path === active.path);
    if (!project) return { kind: "refused", message: "このProjectはplanning / runningではないため、Ideaを作成できません。" };
    const owners = workspaces.filter(e => entityMatchesReference(project.workspace, e));
    return owners.length === 1 ? { kind: "project", workspace: owners[0], project }
      : { kind: "refused", message: "ProjectのWorkspaceを一意に確認できないため、Ideaを作成できません。" };
  }
  return { kind: "global" };
}

/** undefined = cancelled, null = no Project. */
async function chooseProject(deps: Deps, workspace: EntityNote): Promise<EntityNote | null | undefined> {
  const projects = activeProjects(deps).filter(p => entityMatchesReference(p.workspace, workspace));
  if (projects.length === 0) return null;
  const none = { kind: "none" as const };
  const picked = await deps.choose<EntityNote | typeof none>("Projectを選択",
    ["▫️ Projectを設定しない", ...projects.map(e => e.displayName)], [none, ...projects]);
  if (!picked) return undefined;
  return "kind" in picked ? null : picked;
}

export async function createIdea(deps: Deps): Promise<Result> {
  const workspaces = activeWorkspaces(deps);
  const entry = resolveEntry(deps, workspaces);
  if (entry.kind === "refused") return rejected(deps, "invalid-entry", entry.message);

  let workspace: EntityNote;
  let project: EntityNote | null;
  if (entry.kind === "project") {
    ({ workspace, project } = entry);
  } else if (entry.kind === "workspace") {
    const picked = await chooseProject(deps, entry.workspace);
    if (picked === undefined) return { status: "cancelled", reason: "cancelled" };
    workspace = entry.workspace; project = picked;
  } else {
    if (workspaces.length === 0) return rejected(deps, "no-workspace", "Active Workspaceがありません。Ideaを作成できません。");
    const picked = await deps.choose("Workspaceを選択", workspaces.map(e => e.displayName), workspaces);
    if (!picked) return { status: "cancelled", reason: "cancelled" };
    const pickedProject = await chooseProject(deps, picked);
    if (pickedProject === undefined) return { status: "cancelled", reason: "cancelled" };
    workspace = picked; project = pickedProject;
  }

  const rawTitle = await deps.prompt("Idea名を入力してください:");
  if (rawTitle === null || rawTitle === undefined) return { status: "cancelled", reason: "cancelled" };
  const title = sanitizeFileName(String(rawTitle));
  if (!title) return rejected(deps, "invalid-title", "Idea名が空か，ファイル名として使用できません。");

  // The Vault may have changed while the user was choosing / typing.
  const freshWorkspace = activeWorkspaces(deps).find(e => e.file.path === workspace.file.path);
  const freshProject = project ? activeProjects(deps).find(e => e.file.path === (project as EntityNote).file.path
    && entityMatchesReference(e.workspace, freshWorkspace ?? null)) : null;
  if (!freshWorkspace || (project && !freshProject)) {
    return rejected(deps, "stale-context", "選択中にWorkspace / Projectの状態が変わったため、Ideaを作成しませんでした。もう一度実行してください。");
  }

  const template = await deps.readTemplate();
  if (template === null) return rejected(deps, "no-template", TEMPLATE_ERROR);

  await deps.ensureFolder(ROOT);
  const path = uniqueMarkdownPath(deps, ROOT, title);
  const body = stripLeadingFrontmatter(template).split("__TITLE__").join(title);
  const workspaceLink = deps.makeLink(freshWorkspace.file, path, freshWorkspace.displayName);
  const projectLink = freshProject ? deps.makeLink(freshProject.file, path, freshProject.displayName) : null;
  const content = [
    "---",
    "type: idea",
    `title: ${yamlString(title)}`,
    `created: ${deps.today()}`,
    `workspace: ${yamlString(workspaceLink)}`,
    `project: ${projectLink ? yamlString(projectLink) : ""}`,
    "status: active",
    "adopted_project:",
    "adopted_at:",
    "aliases: []",
    "tags: []",
    "---",
    body.trimStart()
  ].join("\n");

  let file: FileLike;
  try {
    file = await deps.create(path, content.endsWith("\n") ? content : content + "\n");
  } catch {
    return rejected(deps, "write-failed", "Ideaを作成できませんでした。");
  }
  try {
    await deps.open(file);
  } catch {
    // The note exists; failing to open it is not an error worth reporting as one.
  }
  const suffix = freshProject ? ` / Project: ${freshProject.displayName}` : "";
  deps.notify(`Idea「${title}」を作成しました。Workspace: ${freshWorkspace.displayName}${suffix}`);
  return { status: "created", path, workspace: workspaceLink, project: projectLink };
}

function uniqueMarkdownPath(deps: Deps, folder: string, basename: string): string {
  let suffix = 1;
  while (true) {
    const name = suffix === 1 ? basename : `${basename}-${suffix}`;
    const path = `${folder}/${name}.md`;
    if (!deps.exists(path)) return path;
    suffix += 1;
  }
}

function stripLeadingFrontmatter(content: string): string {
  const text = String(content ?? "");
  const match = text.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/);
  return match ? text.slice(match[0].length) : text;
}

function sanitizeFileName(input: string): string {
  const name = String(input ?? "").trim().replace(/[\\/:*?"<>|#^\[\]]/g, "").replace(/\s+/g, " ");
  if (!name || name === "." || name === "..") return "";
  return name;
}

const yamlString = (value: string) => JSON.stringify(String(value ?? ""));
