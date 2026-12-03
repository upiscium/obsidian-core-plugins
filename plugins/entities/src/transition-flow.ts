// Idea transitions: Adopt (to a Project) / Cancel adoption / Archive.
// Port of ObsidianCore transition_idea.js (#233): same checks, same refusal messages, same
// optimistic-concurrency boundary. One intended difference: while searching Project candidates,
// a note under 10-Project/ without a usable frontmatter block is skipped instead of aborting Adopt. The Obsidian / Templater API is injected via
// `Deps`, so tests can drive the legacy script and this port against the same fake Vault.
import { inspectReference, normalizeLinkpath } from "../../../packages/shared/src/reference";
import { isProjectActiveStatus, isWorkspaceActiveLifecycle } from "../../../packages/shared/src/entity";
import { adoptionState, hasAdoptionValue, normalizeAdoptionDate } from "../../../packages/shared/src/idea";

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Action = "adopt" | "revoke" | "archive";
export interface VaultFile { path: string; extension: string; stat?: { mtime?: number; size?: number }; basename?: string }

export interface Deps {
  activeFile(): VaultFile | null | undefined;
  markdownFiles(): VaultFile[];
  fileByPath(path: string): VaultFile | null | undefined;
  read(file: VaultFile): Promise<unknown>;
  cachedFrontmatter(file: VaultFile): any;
  parseYaml(text: string): any;
  /** Obsidian: `fileManager.processFrontMatter`. */
  update(file: VaultFile, mutate: (frontmatter: any) => void): Promise<void>;
  /** Templater suggester; resolves null when cancelled. */
  choose<T>(prompt: string, labels: string[], values: T[]): Promise<T | null>;
  /** Local date `YYYY-MM-DD`, or undefined if unavailable. */
  today(): string | undefined;
  notify(message: string): void;
}

export type Outcome = "adopted" | "revoked" | "archived" | "unchanged" | "cancelled" | "refused" | "error";

export async function transitionIdea(deps: Deps, action: Action): Promise<{ status: Outcome }> {
  class Refusal extends Error {}
  // A note without a usable frontmatter block. While searching Project candidates this is not an
  // error: such a note simply is not a Project. Everywhere else it still refuses.
  class NoFrontmatter extends Refusal {}
  const refuse = (message: string): never => { throw new Refusal(message); };
  const retry = (): never => refuse("Ideaまたは参照先が変更されました。キャッシュの更新を待ち、最初から実行してください。");
  const repair = (): never => refuse("採用履歴が不完全です。Idea adoptionの手動照合手順で正式なProjectと実際の採用日を確認してください。自動補完はしません。");
  const ideaKeys = ["type", "status", "workspace", "project", "adopted_project", "adopted_at"];
  const projectKeys = ["type", "status", "workspace"];
  const workspaceKeys = ["type", "lifecycle"];
  const projection = (fm: any, keys: string[]) => JSON.stringify(keys.map(key => fm?.[key]));
  const version = (file: VaultFile) => [file.stat?.mtime, file.stat?.size];
  const sameVersion = (file: VaultFile, stamp: unknown[]) => JSON.stringify(version(file)) === JSON.stringify(stamp);
  const safePath = (path: unknown) => typeof path === "string" && !/^[\/]|[\\\[\]#|\r\n]/.test(path) &&
    path.split("/").every(part => part && part !== "." && part !== "..");

  const validFile = (file: VaultFile | null | undefined, folder: string): boolean =>
    !!file && file.extension === "md" && safePath(file.path) && file.path.startsWith(`${folder}/`) &&
    deps.fileByPath(file.path) === file;

  async function readSnapshot(file: VaultFile, keys: string[]) {
    const path = file.path;
    const stamp = version(file);
    if (!stamp.every(Number.isFinite as any)) retry();
    const raw = await deps.read(file);
    if (deps.fileByPath(path) !== file || file.path !== path || !sameVersion(file, stamp)) retry();
    const match = typeof raw === "string" && raw.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
    if (!match) throw new NoFrontmatter("参照ノートのfrontmatterを確認してください。");
    const fm = deps.parseYaml((match as RegExpMatchArray)[1]);
    if (!fm || typeof fm !== "object" || Array.isArray(fm)) throw new NoFrontmatter("参照ノートのfrontmatterが無効です。");
    const snapshot = { file, path, stamp, fm, keys };
    assertCurrent(snapshot);
    return snapshot;
  }
  function assertCurrent(snapshot: { file: VaultFile; path: string; stamp: unknown[]; fm: any; keys: string[] }) {
    if (snapshot.file.path !== snapshot.path || deps.fileByPath(snapshot.path) !== snapshot.file ||
        !sameVersion(snapshot.file, snapshot.stamp) ||
        projection(deps.cachedFrontmatter(snapshot.file), snapshot.keys) !== projection(snapshot.fm, snapshot.keys)) retry();
  }

  function resolve(value: unknown, folder: string): VaultFile {
    const files = deps.markdownFiles();
    const result = inspectReference(value, files.map(file => ({ file: file as any })), files as any);
    const file = result.target?.file as VaultFile | undefined;
    const linkpath = normalizeLinkpath(value);
    if (result.status !== "resolved" || !safePath(linkpath) || !validFile(file, folder)) {
      refuse("参照が不明・古い・曖昧、または対象範囲外です。完全なVault内リンクを確認してください。");
    }
    return file as VaultFile;
  }

  try {
    const source = deps.activeFile() as VaultFile;
    const sourcePath = source?.path;
    if (!["adopt", "revoke", "archive"].includes(action)) refuse("不明なIdea操作です。");
    if (!validFile(source, "05-Idea")) refuse("05-Idea内のIdeaを開いてから実行してください。");

    const initial = await readSnapshot(source, ideaKeys);
    const initialState = projection(initial.fm, ideaKeys);
    validateIdea(initial.fm);
    const historical = action !== "adopt";
    const initialContext = await context(initial.fm, historical);

    let selected: any = null;
    if (action === "adopt") {
      if (initial.fm.status === "archived") refuse("Archived Ideaは採用できません。");
      const candidates: any[] = [];
      for (const file of deps.markdownFiles().filter(f => validFile(f, "10-Project"))) {
        let snapshot: Awaited<ReturnType<typeof readSnapshot>>;
        try {
          snapshot = await readSnapshot(file, projectKeys);
        } catch (error) {
          if (error instanceof NoFrontmatter) continue; // not a Project: not a candidate, not an error
          throw error;
        }
        if (snapshot.fm.type !== "project" || !isProjectActiveStatus(snapshot.fm.status)) continue;
        // Invalid, stale, ambiguous or foreign owners are not selectable.
        try {
          const owner = resolve(snapshot.fm.workspace, "03-Workspace");
          if (owner === initialContext.workspace.file) candidates.push(snapshot);
        } catch (error) {
          if (!(error instanceof Refusal)) throw error;
        }
      }
      if (!candidates.length) refuse("同じActive Workspaceに採用可能なProject（planning / running）がありません。");
      selected = await deps.choose("正式な採用先Projectを選択", candidates.map(item => item.path), candidates);
      if (!selected) return { status: "cancelled" };
      if (!candidates.includes(selected)) refuse("選択されたProjectは採用候補ではありません。");
    } else if (action === "revoke" && initial.fm.status !== "adopted") {
      refuse("採用取消はAdopted Ideaで実行してください。Archiveの履歴は保持します。");
    } else if (action === "archive" && initial.fm.status === "archived") {
      return { status: "unchanged" };
    }

    const prompt = action === "adopt" ? `このProjectへ正式に採用しますか？ ${selected.path}`
      : action === "revoke" ? "採用を取り消しActiveへ戻しますか？採用先と採用日を両方クリアします。"
        : "IdeaをArchiveしますか？既存の完全な採用履歴は保持します。";
    const confirmed = await deps.choose<boolean>(prompt, ["キャンセル", "確認して実行"], [false, true]);
    if (confirmed !== true) return { status: "cancelled" };

    // Fresh disk YAML, not chooser-era cache data, is authoritative here.
    const current = await readSnapshot(source, ideaKeys);
    if (projection(current.fm, ideaKeys) !== initialState) retry();
    validateIdea(current.fm);
    const finalContext = await context(current.fm, historical);
    if (finalContext.workspace.file !== initialContext.workspace.file) retry();
    for (const before of initialContext.dependencies) {
      const after = finalContext.dependencies.find((item: any) => item.file === before.file);
      if (!after || projection(before.fm, before.keys) !== projection(after.fm, after.keys)) retry();
    }
    let target: any = null;
    if (selected) {
      if (selected.file.path !== selected.path) retry();
      target = await readSnapshot(selected.file, projectKeys);
      if (projection(target.fm, projectKeys) !== projection(selected.fm, projectKeys)) retry();
      validateProject(target, finalContext.workspace, false);
    }
    const dependencies = [...finalContext.dependencies, ...(target ? [target] : [])];
    const date = action === "adopt" && current.fm.status === "active"
      ? normalizeAdoptionDate(deps.today())
      : null;
    if (action === "adopt" && current.fm.status === "active" && !date) refuse("ローカル採用日を取得できませんでした。日付設定を確認してください。");
    const targetLink = target ? `[[${target.path.replace(/\.md$/, "")}]]` : null;
    const idempotent = action === "adopt" && current.fm.status === "adopted";
    if (idempotent && finalContext.adopted.file !== target.file) {
      refuse("別のProjectへは上書きできません。明示的に採用取消してから再採用してください。");
    }

    // Synchronous optimistic boundary: no awaits and no assignments until all checks succeed.
    // Obsidian offers no cross-file / cross-device transaction.
    const stillSame = (value: unknown, expected: VaultFile | null | undefined) => {
      let file: VaultFile | null = null;
      try { file = resolve(value, "10-Project"); } catch (error) { if (!(error instanceof Refusal)) throw error; }
      if (file !== (expected ?? null)) retry();
    };
    const checkBoundary = (fm: any) => {
      if (deps.activeFile() !== source || source.path !== sourcePath ||
          !validFile(source, "05-Idea") || projection(fm, ideaKeys) !== initialState) retry();
      validateIdea(fm);
      for (const dependency of dependencies) assertCurrent(dependency);
      if (resolve(fm.workspace, "03-Workspace") !== finalContext.workspace.file) retry();
      if (hasAdoptionValue(fm.project)) stillSame(fm.project, finalContext.related?.file);
      for (const project of [finalContext.related, finalContext.adopted, target].filter(Boolean)) {
        if (resolve(project.fm.workspace, "03-Workspace") !== finalContext.workspace.file) retry();
      }
      if (adoptionState(fm) === "complete") stillSame(fm.adopted_project, finalContext.adopted?.file);
      if (target) validateProject(target, finalContext.workspace, false);
    };
    if (idempotent) {
      assertCurrent(current);
      checkBoundary(current.fm);
      deps.notify("同じProjectへ採用済みです。採用日は変更しません。");
      return { status: "unchanged" };
    }
    let callbackRan = false;
    await deps.update(source, fm => {
      checkBoundary(fm);
      if (action === "adopt") {
        Object.assign(fm, { status: "adopted", adopted_project: targetLink, adopted_at: date });
      } else if (action === "revoke") {
        fm.status = "active";
        delete fm.adopted_project;
        delete fm.adopted_at;
      } else {
        fm.status = "archived";
      }
      callbackRan = true;
    });
    if (!callbackRan) throw new Error("Frontmatter callback did not run");
    deps.notify(action === "adopt" ? "IdeaをProjectへ正式に採用しました。"
      : action === "revoke" ? "採用を取り消しました。関連先と本文は保持しました。" : "IdeaをArchiveしました。採用履歴は保持しました。");
    return { status: action === "adopt" ? "adopted" : action === "revoke" ? "revoked" : "archived" };

    function validateIdea(fm: any) {
      if (fm.type !== "idea" || !["active", "adopted", "archived"].includes(fm.status)) refuse("有効なIdeaの状態ではありません。");
      const state = adoptionState(fm);
      if (state === "legacy" || state === "partial" || (fm.status === "active" && state !== "none")) repair();
      if (state === "complete" && !normalizeAdoptionDate(fm.adopted_at)) repair();
    }
    async function context(fm: any, history: boolean) {
      const workspace = await readSnapshot(resolve(fm.workspace, "03-Workspace"), workspaceKeys);
      if (workspace.fm.type !== "workspace") refuse("IdeaのWorkspace参照が無効です。");
      if (!history && !isWorkspaceActiveLifecycle(workspace.fm.lifecycle)) refuse("採用にはActive Workspaceが必要です。");
      const dependencies: any[] = [workspace];
      let related: any = null;
      let adopted: any = null;
      // Revoke and archive only clear or keep the Idea's own fields. A related or adopted
      // Project that was deleted, renamed or became ambiguous must not trap an Idea in
      // "adopted" (history = true): such a reference is simply not a dependency. Adopt
      // (history = false) still refuses every unresolved reference.
      const reference = async (value: unknown) => {
        let file: VaultFile;
        try {
          file = resolve(value, "10-Project");
        } catch (error) {
          if (history && error instanceof Refusal) return null;
          throw error;
        }
        const snapshot = await readSnapshot(file, projectKeys);
        validateProject(snapshot, workspace, true); // a resolvable foreign-Workspace link is still refused
        return snapshot;
      };
      if (hasAdoptionValue(fm.project)) {
        related = await reference(fm.project);
        if (related) dependencies.push(related);
      }
      if (adoptionState(fm) === "complete") {
        adopted = await reference(fm.adopted_project);
        if (adopted) dependencies.push(adopted);
      }
      return { workspace, related, adopted, dependencies };
    }
    function validateProject(snapshot: any, workspace: any, history: boolean) {
      if (!validFile(snapshot.file, "10-Project") || snapshot.fm.type !== "project" ||
          resolve(snapshot.fm.workspace, "03-Workspace") !== workspace.file) {
        refuse("ProjectはIdeaと同じWorkspaceに所属する必要があります。");
      }
      if (!history && !isProjectActiveStatus(snapshot.fm.status)) refuse("採用先Projectはplanning / runningである必要があります。");
    }
  } catch (error) {
    // Never echo an exception, filename contents, YAML, or plugin error text.
    deps.notify(error instanceof Refusal ? error.message : "Idea操作を完了できませんでした。対象ノートを確認してから再試行するか、設定を確認してください。");
    return { status: error instanceof Refusal ? "refused" : "error" };
  }
}
