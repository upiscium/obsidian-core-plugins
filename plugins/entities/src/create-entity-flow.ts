// Create Workspace / Project / Workspace Note / Project Note.
// Port of ObsidianCore create_workspace.js, create_workspace_project.js, create_workspace_note.js
// and create_project_note.js. Messages and order of checks are kept; the Templater calls
// (`find_tfile`, `create_new`) are replaced by reading the template file and creating the note
// (the four templates contain no Templater syntax, so the contents are identical).
import type { FileLike } from "../../../packages/shared/src/reference";

export type Frontmatter = Record<string, unknown>;
export interface NoteRef extends FileLike { extension: string; parentPath?: string | null }
export type TemplateName = "workspace-entry-template" | "project-entry-template" | "workspace-note-template" | "project-note-template";

export interface Deps {
  activeFile(): NoteRef | null;
  frontmatter(file: FileLike): Frontmatter | null | undefined;
  /** Resolves null when cancelled. */
  prompt(label: string): Promise<string | null>;
  /** Template contents, or null when the template does not exist. */
  readTemplate(name: TemplateName): Promise<string | null>;
  exists(path: string): boolean;
  createFolder(path: string): Promise<void>;
  /** Creates a new note; resolves null when it could not be created. */
  create(path: string, content: string): Promise<NoteRef | null>;
  open(file: NoteRef): Promise<void>;
  /** `fileManager.processFrontMatter` */
  update(file: NoteRef, mutate: (frontmatter: Frontmatter) => void): Promise<void>;
  /** `fileManager.generateMarkdownLink(target, sourcePath)` */
  makeLink(target: FileLike, sourcePath: string): string;
  uuid(): string;
  notify(message: string): void;
}

export type Result =
  | { status: "created"; path: string }
  | { status: "cancelled" | "rejected"; reason: string };

function sanitizeFileName(input: unknown): string {
  if (!input) return "";
  const name = String(input).trim().replace(/[\\/:*?"<>|#^\[\]]/g, "").replace(/\s+/g, " ");
  if (name === "." || name === "..") return "";
  return name;
}

const reject = (deps: Deps, reason: string, message: string): Result => { deps.notify(message); return { status: "rejected", reason }; };
const cancel = (deps: Deps, message: string): Result => { deps.notify(message); return { status: "cancelled", reason: "cancelled" }; };

/** Creates `<folder>/<name>.md` from the template, opens it, then initializes its frontmatter. */
async function createFromTemplate(deps: Deps, template: string, path: string, failMessage: string): Promise<NoteRef | null> {
  let created: NoteRef | null;
  try {
    created = await deps.create(path, template);
  } catch {
    created = null;
  }
  if (!created) { deps.notify(failMessage); return null; }
  try { await deps.open(created); } catch { /* the note exists; not being able to open it is not a failure */ }
  return created;
}

async function initializeFrontmatter(deps: Deps, created: NoteRef, mutate: (fm: Frontmatter) => void): Promise<boolean> {
  try {
    await deps.update(created, mutate);
    return true;
  } catch {
    deps.notify("ノートは作成しましたが、プロパティの初期化に失敗しました。ノートを確認してください。");
    return false;
  }
}

export async function createWorkspace(deps: Deps): Promise<Result> {
  const workspaceName = sanitizeFileName(await deps.prompt("新規Workspace名を入力してください:"));
  if (!workspaceName) return cancel(deps, "Workspace作成をキャンセルしました。");

  const basePath = "03-Workspace";
  const folderPath = `${basePath}/${workspaceName}`;
  const template = await deps.readTemplate("workspace-entry-template");
  if (template === null) return reject(deps, "no-template", "致命的なエラー: テンプレートファイル「workspace-entry-template」が見つかりません。");
  if (!deps.exists(basePath)) return reject(deps, "no-base-folder", `エラー: 親フォルダ「${basePath}」が存在しません。`);
  if (!deps.exists(folderPath)) await deps.createFolder(folderPath);

  const filePath = `${folderPath}/${workspaceName}.md`;
  if (deps.exists(filePath)) return reject(deps, "exists", `エラー: 既に ${filePath} が存在します。`);

  const created = await createFromTemplate(deps, template, filePath, "Workspaceファイルの作成に失敗しました。");
  if (!created) return { status: "rejected", reason: "create-failed" };
  const ok = await initializeFrontmatter(deps, created, fm => {
    fm.type = "workspace";
    fm.uid = fm.uid || `ws_${deps.uuid()}`;
    fm.title = workspaceName;
    fm.aliases = Array.isArray(fm.aliases) ? fm.aliases : [];
  });
  if (!ok) return { status: "rejected", reason: "init-failed" };
  deps.notify(`Workspace「${workspaceName}」を生成しました。`);
  return { status: "created", path: created.path };
}

export async function createWorkspaceProject(deps: Deps): Promise<Result> {
  const active = deps.activeFile();
  if (!active) return reject(deps, "no-active-file", "エラー: アクティブなファイルがありません。");
  const fm = deps.frontmatter(active);
  if (fm?.type !== "workspace") return reject(deps, "not-a-workspace", "エラー: Workspace Entry上で実行してください。");
  if (fm.lifecycle !== "active") return reject(deps, "workspace-not-active", "エラー: Projectは有効なWorkspaceでのみ作成できます。");

  const projectName = sanitizeFileName(await deps.prompt("Workspaceに所属するProject名を入力してください:"));
  if (!projectName) return cancel(deps, "Project作成をキャンセルしました。");

  const folderPath = `10-Project/${projectName}`;
  const template = await deps.readTemplate("project-entry-template");
  if (template === null) return reject(deps, "no-template", "致命的なエラー: project-entry-template が見つかりません。");
  if (!deps.exists(folderPath)) await deps.createFolder(folderPath);

  const filePath = `${folderPath}/${projectName}.md`;
  if (deps.exists(filePath)) return reject(deps, "exists", `エラー: 既に ${filePath} が存在します。`);

  const created = await createFromTemplate(deps, template, filePath, "Projectファイルの作成に失敗しました。");
  if (!created) return { status: "rejected", reason: "create-failed" };
  const workspaceLink = deps.makeLink(active, created.path);
  const ok = await initializeFrontmatter(deps, created, live => {
    live.type = "project";
    live.uid = live.uid || `prj_${deps.uuid()}`;
    live.title = projectName;
    live.aliases = Array.isArray(live.aliases) ? live.aliases : [];
    live.workspace = workspaceLink;
  });
  if (!ok) return { status: "rejected", reason: "init-failed" };
  deps.notify(`Workspace「${active.basename}」にProject「${projectName}」を作成しました。`);
  return { status: "created", path: created.path };
}

export async function createWorkspaceNote(deps: Deps): Promise<Result> {
  const active = deps.activeFile();
  if (!active) return reject(deps, "no-active-file", "エラー: アクティブなファイルがありません。");
  const folder = active.parentPath;
  const fm = deps.frontmatter(active);
  if (!folder || fm?.type !== "workspace") return reject(deps, "not-a-workspace", "エラー: Workspace Entry上で実行してください。");

  const noteName = sanitizeFileName(await deps.prompt("Workspace Note名を入力してください:"));
  if (!noteName) return cancel(deps, "Workspace Note作成をキャンセルしました。");

  const template = await deps.readTemplate("workspace-note-template");
  if (template === null) return reject(deps, "no-template", "致命的なエラー: workspace-note-template が見つかりません。");

  const filePath = `${folder}/${noteName}.md`;
  if (deps.exists(filePath)) return reject(deps, "exists", `エラー: 既に ${filePath} が存在します。`);

  const created = await createFromTemplate(deps, template, filePath, "Workspace Noteの作成に失敗しました。");
  if (!created) return { status: "rejected", reason: "create-failed" };
  const workspaceLink = deps.makeLink(active, created.path);
  const ok = await initializeFrontmatter(deps, created, live => {
    live.type = "workspace-note";
    live.workspace = workspaceLink;
  });
  if (!ok) return { status: "rejected", reason: "init-failed" };
  deps.notify(`Workspace Note「${noteName}」を作成しました。`);
  return { status: "created", path: created.path };
}

export async function createProjectNote(deps: Deps): Promise<Result> {
  const active = deps.activeFile();
  if (!active) return reject(deps, "no-active-file", "エラー: アクティブなファイルがありません。");
  const folder = active.parentPath;
  const fm = deps.frontmatter(active) ?? {};
  if (!folder || fm.type !== "project") return reject(deps, "not-a-project", "エラー: Project Entry上で実行してください。");

  const noteName = sanitizeFileName(await deps.prompt("Project Note名を入力してください:"));
  if (!noteName) return cancel(deps, "Project Note作成をキャンセルしました。");

  const template = await deps.readTemplate("project-note-template");
  if (template === null) return reject(deps, "no-template", "致命的なエラー: project-note-template が見つかりません。");

  const filePath = `${folder}/${noteName}.md`;
  if (deps.exists(filePath)) return reject(deps, "exists", `エラー: 既に ${filePath} が存在します。`);

  const created = await createFromTemplate(deps, template, filePath, "Project Noteの作成に失敗しました。");
  if (!created) return { status: "rejected", reason: "create-failed" };
  const projectLink = deps.makeLink(active, created.path);
  const ok = await initializeFrontmatter(deps, created, live => {
    live.type = "project-note";
    live.project = projectLink;
    live.workspace = fm.workspace || null;
  });
  if (!ok) return { status: "rejected", reason: "init-failed" };
  deps.notify(`Project Note「${noteName}」を作成しました。`);
  return { status: "created", path: created.path };
}
