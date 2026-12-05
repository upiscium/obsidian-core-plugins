// "Rename Project / Workspace". Port of ObsidianCore rename_entity.js (#170): same plan, same
// messages, same result shapes, same rollback of every step. Additions: after the user confirms,
// the relation callers, the Entry / folder identity and the folder contents are re-checked, so
// nothing is renamed or rewritten from a stale plan. Only relation *frontmatter* fields are
// rewritten (as before): links in note bodies are not touched.
import { mapPathAfterFolderRename, matchesEntityReference, planRename } from "../../../packages/shared/src/entity-rename";
import { type VaultEntry, isCanonicalFolder, sameSnapshot, subtreeSnapshot } from "../../../packages/shared/src/subtree";

export type Frontmatter = Record<string, any>;
export type { VaultEntry };

export interface Deps {
  activeFile(): VaultEntry | null | undefined;
  frontmatter(file: VaultEntry): Frontmatter | null | undefined;
  markdownFiles(): VaultEntry[];
  entryAt(path: string): VaultEntry | null | undefined;
  /** Resolves null when cancelled. */
  prompt(label: string, defaultValue: string): Promise<string | null>;
  /** Resolves "rename" / "cancel" (null when dismissed). `relationPaths` are shown to the user. */
  confirm(info: { prompt: string; labels: string[]; relationPaths: string[] }): Promise<"rename" | "cancel" | null>;
  /** `vault.rename`: moves the file / folder; does NOT rewrite links in other notes. */
  rename(entry: VaultEntry, newPath: string): Promise<void>;
  /** `fileManager.processFrontMatter` */
  update(file: VaultEntry, mutate: (frontmatter: Frontmatter) => void): Promise<void>;
  /** `fileManager.generateMarkdownLink(target, sourcePath)` */
  makeLink(target: VaultEntry, sourcePath: string): string;
  open(file: VaultEntry): Promise<void>;
  notify(message: string): void;
}

interface RelationSnapshot { file: VaultEntry; path: string; hadField: boolean; value: unknown }

const msg = (error: unknown) => String((error as Error)?.message ?? error);
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

function cloneValue(value: unknown): unknown {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof structuredClone === "function") {
    try { return structuredClone(value); } catch { /* fall through */ }
  }
  if (typeof value !== "object") return value;
  return JSON.parse(JSON.stringify(value));
}

function renamePlanError(plan: any): string {
  if (plan.reason === "noncanonical-entry") return `Rename: canonical Entryではありません。期待: ${plan.expectedPath}`;
  if (plan.reason === "missing-uid") return "Rename: uidがないEntityはrenameできません。";
  if (plan.reason === "invalid-name") return "Rename: 新しい名前が不正です。";
  if (plan.reason === "unchanged-name") return "Rename: 名前が変更されていません。";
  if (plan.reason === "case-only-rename") return "Rename: 大文字/小文字だけの変更は同期先互換性のため未対応です。";
  if (plan.reason === "destination-collision") return `Rename: 移動先が既に存在します: ${plan.newFolderPath}`;
  return `Renameを拒否しました: ${plan.reason}`;
}

function discoverRelationSnapshots(deps: Deps, plan: { relationField: string; oldEntryPath: string; oldName: string }): RelationSnapshot[] {
  const snapshots: RelationSnapshot[] = [];
  for (const file of deps.markdownFiles()) {
    const fm = deps.frontmatter(file) ?? {};
    const value = fm[plan.relationField];
    if (!matchesEntityReference(value, plan.oldEntryPath, plan.oldName)) continue;
    snapshots.push({ file, path: file.path, hadField: has(fm, plan.relationField), value: cloneValue(value) });
  }
  return snapshots.sort((a, b) => a.path.localeCompare(b.path));
}

function resolveSnapshotFile(deps: Deps, snapshot: RelationSnapshot, expectedPath: string): VaultEntry | null {
  const handle = snapshot?.file;
  if (handle?.extension === "md") return handle;
  const fallback = deps.entryAt(expectedPath);
  return fallback?.extension === "md" ? fallback : null;
}

function restoreProperty(target: Frontmatter, key: string, hadValue: boolean, value: unknown): void {
  if (hadValue) target[key] = cloneValue(value);
  else delete target[key];
}

const sameRelations = (a: RelationSnapshot[], b: RelationSnapshot[]) =>
  a.length === b.length && a.every((row, i) => row.file === b[i].file && row.path === b[i].path &&
    row.hadField === b[i].hadField && JSON.stringify(row.value ?? null) === JSON.stringify(b[i].value ?? null));

export async function renameEntity(deps: Deps): Promise<Record<string, unknown>> {
  const reject = (message: string, reason: string, extra: Record<string, unknown> = {}) => {
    deps.notify(message);
    return { status: "rejected", reason, ...extra };
  };

  const activeFile = deps.activeFile();
  if (!activeFile || activeFile.extension !== "md") return reject("Rename: Project / Workspace Entryが開かれていません。", "no-active-entry");

  const frontmatter = deps.frontmatter(activeFile) ?? {};
  const type = String(frontmatter.type ?? "");
  if (!["project", "workspace"].includes(type)) return reject("Rename: Project / Workspace Entry上で実行してください。", "unsupported-type");

  const rawName = await deps.prompt(`${type === "project" ? "Project" : "Workspace"}の新しい名前を入力してください:`, activeFile.basename as string);
  if (rawName === null || rawName === undefined) {
    deps.notify("Renameをキャンセルしました。");
    return { status: "cancelled" };
  }

  const plan = planRename({
    filePath: activeFile.path, fileBasename: activeFile.basename, type, frontmatter, rawName,
    pathExists: path => Boolean(deps.entryAt(path))
  });
  if (!plan.ok) {
    return reject(renamePlanError(plan), plan.reason, { expectedPath: plan.expectedPath, destination: plan.newEntryPath });
  }

  const oldFolder = deps.entryAt(plan.oldFolderPath);
  if (!oldFolder || !Array.isArray(oldFolder.children)) return reject(`Rename: 親フォルダが見つかりません: ${plan.oldFolderPath}`, "missing-source-folder");

  const relationSnapshots = discoverRelationSnapshots(deps, plan);
  const childCount = oldFolder.children.length;
  const parent = deps.entryAt(plan.root);
  const before = parent && isCanonicalFolder(parent, oldFolder, activeFile, plan.oldFolderPath)
    ? subtreeSnapshot(oldFolder, plan.oldFolderPath) : null;

  const choice = await deps.confirm({
    prompt: `${plan.label}をrename`,
    labels: [`Rename: ${plan.oldName} → ${plan.newName}（relation ${relationSnapshots.length}件 / folder内 ${childCount} item）`, "キャンセル"],
    relationPaths: relationSnapshots.map(s => s.path)
  });
  if (choice !== "rename") {
    deps.notify("Renameをキャンセルしました。");
    return { status: "cancelled" };
  }

  // Re-check everything the plan was based on: nothing may have changed while the user was confirming.
  const unchanged = deps.activeFile() === activeFile &&
    String(deps.frontmatter(activeFile)?.type ?? "") === type &&
    activeFile.path === plan.oldEntryPath &&
    deps.entryAt(plan.oldFolderPath) === oldFolder &&
    !deps.entryAt(plan.newFolderPath) && !deps.entryAt(plan.newEntryPath) &&
    (before === null || sameSnapshot(before, subtreeSnapshot(oldFolder, plan.oldFolderPath))) &&
    sameRelations(relationSnapshots, discoverRelationSnapshots(deps, plan));
  if (!unchanged) {
    return reject("Rename: 確認中にEntity・フォルダ・参照元が変更されたため、何も変更せず中止しました。もう一度実行してください。", "changed-since-confirmation");
  }

  const entitySnapshot = {
    title: cloneValue(frontmatter.title), hadTitle: has(frontmatter, "title"),
    aliases: cloneValue(frontmatter.aliases), hadAliases: has(frontmatter, "aliases")
  };
  const state = { fileRenamed: false, folderRenamed: false };

  try {
    await deps.rename(activeFile, `${plan.oldFolderPath}/${plan.newName}.md`);
    state.fileRenamed = true;

    await deps.rename(oldFolder, plan.newFolderPath);
    state.folderRenamed = true;

    const renamedEntry = activeFile;
    if (renamedEntry.extension !== "md" || renamedEntry.path !== plan.newEntryPath) {
      throw new Error(`rename後のEntry pathが不正です: ${renamedEntry.path}`);
    }

    await deps.update(renamedEntry, fm => {
      fm.title = plan.newName;
      fm.aliases = [...plan.nextAliases];
    });

    for (const snapshot of relationSnapshots) {
      const currentPath = mapPathAfterFolderRename(snapshot.path, plan.oldFolderPath, plan.newFolderPath);
      const file = resolveSnapshotFile(deps, snapshot, currentPath);
      if (!file) throw new Error(`relation callerを取得できません: ${currentPath}`);
      const link = deps.makeLink(renamedEntry, file.path);
      await deps.update(file, fm => { fm[plan.relationField] = link; });
    }

    try { await deps.open(renamedEntry); } catch { /* the Entity was renamed; not opening it is not a failure */ }

    deps.notify(`${plan.label}をrenameしました: ${plan.oldName} → ${plan.newName}（relation ${relationSnapshots.length}件更新）`);
    return {
      status: "renamed", type: plan.type, uid: plan.uid, oldName: plan.oldName, newName: plan.newName,
      oldEntryPath: plan.oldEntryPath, newEntryPath: plan.newEntryPath, relationUpdates: relationSnapshots.length
    };
  } catch (error) {
    const rollback = await rollbackRename(deps, { plan, relationSnapshots, entitySnapshot, state, entityFile: activeFile, entityFolder: oldFolder });
    const detail = rollback.ok ? "元のEntityへロールバックしました。" : `ロールバックにも失敗しました: ${rollback.errors.join(" / ")}`;
    deps.notify(`Renameに失敗しました: ${msg(error)}. ${detail}`);
    return {
      status: "failed", type: plan.type, uid: plan.uid, oldEntryPath: plan.oldEntryPath, newEntryPath: plan.newEntryPath,
      error: msg(error), rolledBack: rollback.ok, rollbackErrors: rollback.errors
    };
  }
}

async function rollbackRename(deps: Deps, a: {
  plan: Extract<ReturnType<typeof planRename>, { ok: true }>; relationSnapshots: RelationSnapshot[];
  entitySnapshot: { title: unknown; hadTitle: boolean; aliases: unknown; hadAliases: boolean };
  state: { fileRenamed: boolean; folderRenamed: boolean }; entityFile: VaultEntry; entityFolder: VaultEntry;
}): Promise<{ ok: boolean; errors: string[] }> {
  const { plan, relationSnapshots, entitySnapshot, state, entityFile, entityFolder } = a;
  const errors: string[] = [];

  const currentFolderPath = state.folderRenamed ? plan.newFolderPath : plan.oldFolderPath;
  const currentEntryPath = state.fileRenamed ? `${currentFolderPath}/${plan.newName}.md` : plan.oldEntryPath;

  const currentEntry = entityFile?.extension === "md" ? entityFile : deps.entryAt(currentEntryPath);
  if (currentEntry?.extension === "md") {
    try {
      await deps.update(currentEntry, fm => {
        restoreProperty(fm, "title", entitySnapshot.hadTitle, entitySnapshot.title);
        restoreProperty(fm, "aliases", entitySnapshot.hadAliases, entitySnapshot.aliases);
      });
    } catch (error) {
      errors.push(`entity-frontmatter: ${msg(error)}`);
    }
  }

  for (const snapshot of relationSnapshots) {
    const currentPath = state.folderRenamed ? mapPathAfterFolderRename(snapshot.path, plan.oldFolderPath, plan.newFolderPath) : snapshot.path;
    const file = resolveSnapshotFile(deps, snapshot, currentPath);
    if (!file) { errors.push(`relation-missing: ${currentPath}`); continue; }
    try {
      await deps.update(file, fm => { restoreProperty(fm, plan.relationField, snapshot.hadField, snapshot.value); });
    } catch (error) {
      errors.push(`relation: ${currentPath}: ${msg(error)}`);
    }
  }

  if (state.fileRenamed) {
    if (currentEntry?.extension === "md") {
      try {
        await deps.rename(currentEntry, `${currentFolderPath}/${plan.oldName}.md`);
      } catch (error) {
        errors.push(`entry-rename: ${msg(error)}`);
      }
    } else {
      errors.push(`entry-missing: ${currentEntryPath}`);
    }
  }

  if (state.folderRenamed) {
    const folder = Array.isArray(entityFolder?.children) ? entityFolder : deps.entryAt(plan.newFolderPath);
    if (folder) {
      try {
        await deps.rename(folder, plan.oldFolderPath);
      } catch (error) {
        errors.push(`folder-rename: ${msg(error)}`);
      }
    } else {
      errors.push(`folder-missing: ${plan.newFolderPath}`);
    }
  }

  const entryRestored = entityFile?.path === plan.oldEntryPath || Boolean(deps.entryAt(plan.oldEntryPath));
  const folderRestored = entityFolder?.path === plan.oldFolderPath || Boolean(deps.entryAt(plan.oldFolderPath));
  return { ok: errors.length === 0 && entryRestored && folderRestored, errors };
}
