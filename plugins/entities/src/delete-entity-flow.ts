// "Delete Project / Workspace": move the canonical Entry folder and everything inside it to the
// local Obsidian trash. Port of ObsidianCore delete_entity.js: same checks, messages and result
// shapes. Links and entities outside the folder are not deleted or rewritten.
export type Frontmatter = Record<string, unknown>;
export interface VaultEntry {
  path: string; extension?: string; basename?: string;
  parent?: VaultEntry | null; children?: VaultEntry[];
  stat?: { mtime?: number; size?: number };
}

export interface Deps {
  activeFile(): VaultEntry | null | undefined;
  entryAt(path: string): VaultEntry | null | undefined;
  frontmatter(file: VaultEntry): Frontmatter | null | undefined;
  /** Ask the user to type `token` (`summary` is shown next to the buttons). Resolves null when cancelled. */
  prompt(token: string, summary: { files: number; subfolders: number }): Promise<string | null>;
  /** Local `.trash` (`vault.trash(folder, false)`): not permanent deletion. */
  trash(folder: VaultEntry): Promise<void>;
  notify(message: string): void;
}

export type Result =
  | { ok: true; path: string; files: number; subfolders: number }
  | { ok: false; reason: string };

interface Row { item: VaultEntry; path: string; isFolder: boolean; mtime: number | null; size: number | null }

export async function deleteEntity(deps: Deps): Promise<Result> {
  const reject = (reason: string, message: string): Result => { deps.notify(message); return { ok: false, reason }; };

  const file = deps.activeFile();
  if (!file || file.extension !== "md") return reject("no-active-entry", "削除: Project / Workspace Entryを開いてください。");

  const type = deps.frontmatter(file)?.type;
  if (type !== "project" && type !== "workspace") return reject("unsupported-type", "削除: Project / Workspace Entry以外は削除できません。");

  const base = type === "project" ? "10-Project" : "03-Workspace";
  const folderPath = base + "/" + file.basename;
  const entryPath = folderPath + "/" + file.basename + ".md";
  if (file.path !== entryPath) return reject("noncanonical-path", "削除: 正規のEntity Entryパスではありません。");

  const parent = deps.entryAt(base);
  const folder = deps.entryAt(folderPath);
  if (!isCanonicalFolder(parent, folder, file, folderPath)) return reject("invalid-folder", "削除: Entityフォルダの構造を確認できません。");

  const before = subtreeSnapshot(folder as VaultEntry, folderPath);
  if (!before) return reject("invalid-subtree", "削除: 配下のファイル構成を確認できません。");

  const files = before.filter(row => !row.isFolder).length;
  const subfolders = before.filter(row => row.isFolder).length - 1;
  const token = "DELETE " + file.basename;
  const answer = await deps.prompt(token, { files, subfolders });
  if (answer !== token) return reject("cancelled", "Entity削除をキャンセルしました。");

  // Do not trash newly added, removed or renamed contents, or a different folder, after the
  // confirmation. Check the recursive descendant set.
  if (deps.activeFile() !== file ||
      deps.frontmatter(file)?.type !== type ||
      file.path !== entryPath ||
      deps.entryAt(entryPath) !== file ||
      deps.entryAt(base) !== parent ||
      deps.entryAt(folderPath) !== folder ||
      !isCanonicalFolder(parent, folder, file, folderPath) ||
      !sameSnapshot(before, subtreeSnapshot(folder as VaultEntry, folderPath))) {
    return reject("changed-since-confirmation", "削除: 確認中にフォルダ内容が変更されたため中止しました。");
  }

  try {
    await deps.trash(folder as VaultEntry);
  } catch {
    return reject("trash-failed", "削除: ゴミ箱への移動結果を確認できません。Vaultとゴミ箱を確認してください。");
  }

  deps.notify((type === "project" ? "Project" : "Workspace") + "「" + file.basename + "」のフォルダ全体をゴミ箱へ移動しました。");
  return { ok: true, path: folderPath, files, subfolders };
}

function isCanonicalFolder(parent: VaultEntry | null | undefined, folder: VaultEntry | null | undefined, file: VaultEntry, folderPath: string): boolean {
  return Boolean(
    parent && Array.isArray(parent.children) &&
    folder && folder.path === folderPath && Array.isArray(folder.children) &&
    folder.parent === parent && parent.children.includes(folder) &&
    file.parent === folder && folder.children.includes(file)
  );
}

function subtreeSnapshot(folder: VaultEntry, folderPath: string): Row[] | null {
  const rows: Row[] = [];
  const visited = new Set<VaultEntry>();
  const pending: VaultEntry[] = [folder];
  while (pending.length) {
    if (rows.length >= 10000) return null;
    const item = pending.pop();
    if (!item || visited.has(item) || typeof item.path !== "string" ||
        (item.path !== folderPath && !item.path.startsWith(folderPath + "/"))) {
      return null;
    }
    visited.add(item);
    const isFolder = Array.isArray(item.children);
    rows.push({ item, path: item.path, isFolder, mtime: item.stat?.mtime ?? null, size: item.stat?.size ?? null });
    if (isFolder) {
      for (const child of item.children as VaultEntry[]) {
        if (child?.parent !== item) return null;
        pending.push(child);
      }
    }
  }
  rows.sort((a, b) => a.path.localeCompare(b.path));
  for (let i = 1; i < rows.length; i++) {
    if (rows[i - 1].path === rows[i].path) return null;
  }
  return rows;
}

function sameSnapshot(before: Row[], after: Row[] | null): boolean {
  if (!after || before.length !== after.length) return false;
  return before.every((row, i) =>
    row.item === after[i].item && row.path === after[i].path && row.isFolder === after[i].isFolder &&
    row.mtime === after[i].mtime && row.size === after[i].size);
}
