// Ports of ObsidianCore `entity_meta_utils.js` (assignment rules) and
// `entity_reference_utils.js` (entity listing / linking), shared by Task and Entity commands.
import { matchesReference, type FileLike } from "./reference";

const PROJECT_STATUSES = new Set(["planning", "running", "stopped", "stable", "done", "cancelled"]);
const WORKSPACE_LIFECYCLES = new Set(["active", "inactive", "archived"]);
const key = (value: unknown) => String(value ?? "").trim();
const normalizeFrom = (value: unknown, allowed: Set<string>) => allowed.has(key(value)) ? key(value) : null;

export const normalizeWorkspaceLifecycle = (v: unknown) => normalizeFrom(v, WORKSPACE_LIFECYCLES);
export const normalizeProjectStatus = (v: unknown) => normalizeFrom(v, PROJECT_STATUSES);
export const isWorkspaceActiveLifecycle = (v: unknown) => normalizeWorkspaceLifecycle(v) === "active";
/** Task assignment accepts inactive Workspaces but not archived or unknown ones. */
export function isWorkspaceTaskAssignableLifecycle(v: unknown): boolean {
  const lifecycle = normalizeWorkspaceLifecycle(v);
  return lifecycle === "active" || lifecycle === "inactive";
}
export function isProjectActiveStatus(v: unknown): boolean {
  const status = normalizeProjectStatus(v);
  return status === "planning" || status === "running";
}
/** Task assignment excludes archived (done) and hidden (cancelled) Projects. */
export function isProjectTaskAssignableStatus(v: unknown): boolean {
  const status = normalizeProjectStatus(v);
  return status === "planning" || status === "running" || status === "stopped" || status === "stable";
}

export type Frontmatter = Record<string, unknown>;
export interface EntityNote {
  file: FileLike; type: string; status: string; lifecycle: string; displayName: string; workspace: unknown;
}
export interface EntitySource {
  markdownFiles(): FileLike[];
  frontmatter(file: FileLike): Frontmatter | null | undefined;
}

export function findEntityNotes(source: EntitySource, opts: {
  folder: string; types: string[]; isEligible: (entity: EntityNote) => boolean;
}): EntityNote[] {
  return source.markdownFiles()
    .filter(file => file.path.startsWith(`${opts.folder}/`))
    .map(file => {
      const fm = source.frontmatter(file) ?? {};
      return {
        file,
        type: String(fm.type ?? "").trim(),
        status: String(fm.status ?? "").trim(),
        lifecycle: String(fm.lifecycle ?? "").trim(),
        displayName: String(fm.title ?? fm.project ?? fm.workspace ?? file.basename).trim(),
        workspace: fm.workspace ?? null
      };
    })
    .filter(entity => opts.types.includes(entity.type))
    .filter(opts.isEligible)
    .sort((a, b) => a.displayName.localeCompare(b.displayName, "ja"));
}

export function entityMatchesReference(value: unknown, entity: EntityNote | null): boolean {
  if (!entity) return false;
  return matchesReference(value, [entity.file.path, entity.file.basename]);
}
