// Port of ObsidianCore `entity_rename_utils.js` (planning of Project / Workspace renames).
// Behavior and result shapes must stay identical (parity-tested against the original).
interface Spec { root: string; relationField: string; label: string }
export const SPECS: Readonly<Record<string, Spec>> = Object.freeze({
  project: Object.freeze({ root: "10-Project", relationField: "project", label: "Project" }),
  workspace: Object.freeze({ root: "03-Workspace", relationField: "workspace", label: "Workspace" })
});

export function sanitizeFileName(input: unknown): string {
  if (!input) return "";
  const name = String(input).trim().replace(/[\\/:*?"<>|#^\[\]]/g, "").replace(/\s+/g, " ");
  if (!name || name === "." || name === "..") return "";
  return name;
}

export function normalizeReferencePath(value: unknown): string {
  if (value && typeof value === "object" && (value as { path?: unknown }).path) {
    return String((value as { path: unknown }).path).replace(/\.md$/, "").trim();
  }
  return String(value ?? "").trim().replace(/^["']|["']$/g, "").replace(/^\[\[/, "").replace(/\]\]$/, "")
    .split("|")[0].replace(/\.md$/, "").trim();
}

function asArray(value: unknown): unknown[] {
  if (value === undefined || value === null || value === "") return [];
  if (Array.isArray(value)) return value;
  if (typeof value === "object" && value !== null && typeof (value as { array?: unknown }).array === "function") {
    return (value as { array: () => unknown[] }).array();
  }
  return [value];
}

export function matchesEntityReference(value: unknown, oldEntryPath: unknown, oldName: unknown): boolean {
  const canonical = String(oldEntryPath ?? "").replace(/\.md$/, "");
  const basename = String(oldName ?? "").trim();
  if (!canonical || !basename) return false;
  return asArray(value).some(item => {
    const path = normalizeReferencePath(item);
    return path === canonical || path === basename;
  });
}

export function normalizeAliases(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : value === undefined || value === null || value === "" ? [] : [value];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const text = String(item ?? "").trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
  }
  return out;
}

export function nextAliases(existing: unknown, oldTitle: unknown, oldName: unknown, newName: string): string[] {
  const result = normalizeAliases(existing);
  const seen = new Set(result);
  for (const candidate of [oldTitle, oldName]) {
    const value = String(candidate ?? "").trim();
    if (!value || value === newName || seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }
  return result;
}

export type RenamePlan =
  | {
    ok: true; type: string; label: string; relationField: string; root: string; uid: string;
    oldName: string; newName: string; oldTitle: string;
    oldFolderPath: string; newFolderPath: string; oldEntryPath: string; newEntryPath: string; nextAliases: string[];
  }
  | { ok: false; reason: string; expectedPath?: string; newFolderPath?: string; newEntryPath?: string };

export function planRename(args: {
  filePath: unknown; fileBasename: unknown; type: unknown; frontmatter: Record<string, unknown> | null | undefined;
  rawName: unknown; pathExists?: (path: string) => boolean;
}): RenamePlan {
  const { filePath, fileBasename, type, frontmatter, rawName, pathExists = () => false } = args;
  const spec = SPECS[String(type ?? "")];
  if (!spec) return { ok: false, reason: "unsupported-type" };

  const oldName = String(fileBasename ?? "").trim();
  const oldFolderPath = `${spec.root}/${oldName}`;
  const oldEntryPath = `${oldFolderPath}/${oldName}.md`;
  if (!oldName || String(filePath ?? "") !== oldEntryPath) return { ok: false, reason: "noncanonical-entry", expectedPath: oldEntryPath };

  const uid = String(frontmatter?.uid ?? "").trim();
  if (!uid) return { ok: false, reason: "missing-uid" };

  const newName = sanitizeFileName(rawName);
  if (!newName) return { ok: false, reason: "invalid-name" };
  if (newName === oldName) return { ok: false, reason: "unchanged-name" };
  if (newName.toLocaleLowerCase() === oldName.toLocaleLowerCase()) return { ok: false, reason: "case-only-rename" };

  const newFolderPath = `${spec.root}/${newName}`;
  const newEntryPath = `${newFolderPath}/${newName}.md`;
  if (pathExists(newFolderPath) || pathExists(newEntryPath)) return { ok: false, reason: "destination-collision", newFolderPath, newEntryPath };

  const oldTitle = String(frontmatter?.title ?? oldName).trim() || oldName;
  return {
    ok: true, type: String(type), label: spec.label, relationField: spec.relationField, root: spec.root, uid,
    oldName, newName, oldTitle, oldFolderPath, newFolderPath, oldEntryPath, newEntryPath,
    nextAliases: nextAliases(frontmatter?.aliases, oldTitle, oldName, newName)
  };
}

export function mapPathAfterFolderRename(path: unknown, oldFolderPath: string, newFolderPath: string): string {
  const value = String(path ?? "");
  if (value === oldFolderPath) return newFolderPath;
  if (!value.startsWith(`${oldFolderPath}/`)) return value;
  return `${newFolderPath}${value.slice(oldFolderPath.length)}`;
}
