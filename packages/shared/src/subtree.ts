// Recursive snapshot of a vault folder, used to detect changes made while the user was confirming.
// Shared by the delete and rename commands (same logic as ObsidianCore delete_entity.js).
export interface VaultEntry {
  path: string; extension?: string; basename?: string;
  parent?: VaultEntry | null; children?: VaultEntry[];
  stat?: { mtime?: number; size?: number };
}
export interface Row { item: VaultEntry; path: string; isFolder: boolean; mtime: number | null; size: number | null }

export function isCanonicalFolder(parent: VaultEntry | null | undefined, folder: VaultEntry | null | undefined,
  file: VaultEntry, folderPath: string): boolean {
  return Boolean(
    parent && Array.isArray(parent.children) &&
    folder && folder.path === folderPath && Array.isArray(folder.children) &&
    folder.parent === parent && parent.children.includes(folder) &&
    file.parent === folder && folder.children.includes(file)
  );
}

export function subtreeSnapshot(folder: VaultEntry, folderPath: string): Row[] | null {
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

export function sameSnapshot(before: Row[], after: Row[] | null): boolean {
  if (!after || before.length !== after.length) return false;
  return before.every((row, i) =>
    row.item === after[i].item && row.path === after[i].path && row.isFolder === after[i].isFolder &&
    row.mtime === after[i].mtime && row.size === after[i].size);
}
