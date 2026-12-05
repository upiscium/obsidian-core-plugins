// "Delete Project / Workspace": move the canonical Entry folder and everything inside it to the
// local Obsidian trash. Port of ObsidianCore delete_entity.js: same checks, messages and result
// shapes. Links and entities outside the folder are not deleted or rewritten.
import { type VaultEntry, isCanonicalFolder, sameSnapshot, subtreeSnapshot } from "../../../packages/shared/src/subtree";

export type Frontmatter = Record<string, unknown>;
export type { VaultEntry };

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
