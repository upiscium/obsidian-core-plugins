// Port of ObsidianCore `98-System/01-script/reference_utils.js` (subset used by Doctor).
// Behavior must stay identical to the original: Doctor parity tests compare against it.

export interface FileLike { path: string; basename: string }
export interface Item<T = Record<string, unknown>> { file: FileLike; fm: T }
export type InspectStatus = "missing" | "malformed" | "ambiguous" | "unresolved" | "resolved";
export interface InspectResult<I> { status: InspectStatus; target: I | null; legacy?: boolean }

type LinkObject = { path: string; display?: string };

function isLinkObject(value: unknown): value is LinkObject {
  return typeof value === "object" && value !== null && Boolean((value as LinkObject).path);
}

export function normalizeLinkpath(value: unknown): string {
  if (isLinkObject(value)) return String(value.path).replace(/\.md$/, "").trim();
  return String(value ?? "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/^\[\[/, "")
    .replace(/\]\]$/, "")
    .split("|")[0]
    .replace(/\.md$/, "")
    .trim();
}

export function looksLikeLink(value: unknown): boolean {
  if (isLinkObject(value)) return true;
  const raw = String(value ?? "").trim();
  return raw.startsWith("[[") && raw.endsWith("]]");
}

export function normalizePath(value: unknown): string {
  return normalizeLinkpath(value).toLowerCase();
}

export function indexByFilePath<I extends { file: FileLike }>(items: I[]): Map<string, I> {
  const index = new Map<string, I>();
  for (const item of items) {
    const path = item?.file?.path;
    const basename = item?.file?.basename;
    if (!path || !basename) continue;
    index.set(normalizePath(path), item);
    index.set(normalizePath(String(path).replace(/\.md$/, "")), item);
    index.set(normalizePath(basename), item);
  }
  return index;
}

export function resolveIndexedReference<I>(value: unknown, index: Map<string, I>): I | null {
  const path = normalizeLinkpath(value);
  if (!path) return null;
  return index.get(normalizePath(path)) ??
    index.get(normalizePath(path.split("/").pop())) ??
    null;
}

// Strict diagnostics: never pick a duplicate basename and never repair a stale
// qualified path by falling back to its basename.
export function inspectReference<I extends { file: FileLike }>(
  value: unknown,
  items: I[],
  files: FileLike[] = items.map(item => item.file)
): InspectResult<I> {
  if (value === null || value === undefined || value === "") return { status: "missing", target: null };
  const objectLink = typeof value === "object" && value !== null && !Array.isArray(value) &&
    typeof (value as LinkObject).path === "string";
  if (typeof value !== "string" && !objectLink) return { status: "malformed", target: null };
  const raw = objectLink ? (value as LinkObject).path : (value as string).trim();
  const wikiLink = !objectLink && /^\[\[[^\[\]|\r\n]+(?:\|[^\[\]|\r\n]+)?\]\]$/.test(raw);
  if ((!objectLink && !wikiLink && /[\[\]|\r\n]/.test(raw)) || (objectLink && /[\[\]|\r\n]/.test(raw))) {
    return { status: "malformed", target: null };
  }
  const path = normalizePath(objectLink ? raw : value);
  if (!path || path.includes("#")) return { status: "malformed", target: null };
  const qualified = path.includes("/");
  const matches = files.filter(file => qualified
    ? normalizePath(file.path) === path
    : normalizePath(file.basename) === path);
  if (matches.length !== 1) return { status: matches.length ? "ambiguous" : "unresolved", target: null };
  const target = items.find(item => item.file.path === matches[0].path);
  if (!target) return { status: "unresolved", target: null };
  return { status: "resolved", target, legacy: !objectLink && !wikiLink };
}

/** Port of `asArray`: null / "" -> [], Dataview-style `.array()` supported, scalars wrapped. */
export function asArray(value: unknown): unknown[] {
  if (value === null || value === undefined || value === "") return [];
  if (Array.isArray(value)) return value;
  if (typeof value === "object" && value !== null && typeof (value as { array?: unknown }).array === "function") {
    return (value as { array: () => unknown[] }).array();
  }
  return [value];
}

export function parseReference(value: unknown): { path: string; alias: string | null } {
  if (isLinkObject(value)) {
    return { path: normalizeLinkpath(value), alias: (value as LinkObject).display ?? null };
  }
  const raw = String(value ?? "").trim();
  return { path: normalizeLinkpath(raw), alias: raw.match(/\|([^\]]+)\]\]$/)?.[1] ?? null };
}

export function referenceLabel(value: unknown): string {
  if (!value) return "";
  const ref = parseReference(value);
  return ref.alias ?? ref.path.split("/").pop() ?? "";
}

export function normalizeReferences(value: unknown): string[] {
  return asArray(value).map(normalizeLinkpath).filter(Boolean);
}

export function referenceKeys(value: unknown): string[] {
  return normalizeReferences(value).flatMap(path => [path, path.split("/").pop() as string]);
}

export function matchesReference(value: unknown, target: unknown): boolean {
  if (!target) return true;
  const keys = new Set(referenceKeys(value));
  return referenceKeys(target).some(key => keys.has(key));
}
