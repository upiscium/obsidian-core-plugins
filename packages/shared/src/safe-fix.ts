// Port of ObsidianCore `system_doctor_safe_fix_utils.js`: planning of "safe" relation fixes.
// A fix is only planned when the target is uniquely determined; ambiguous cases are never guessed.
// Behavior and result shapes must stay identical (parity-tested against the original).
import { normalizeLinkpath, normalizePath } from "./reference";
import type { FileLike } from "./reference";

export interface Record_ { file: FileLike & { parent?: { path: string } | null }; parentPath?: string | null; fm: Record<string, any> }
export interface Fix {
  id: string; path: string; field: string; before: unknown; after: string; targetPath: string; kind: string; reason: string;
}
export interface DoctorIssueLike { path: string; field: string }

const blank = (value: unknown) => value === null || value === undefined || value === "";
const normalized = (value: unknown) => normalizePath(value);

function entityKeys(entity: Record_): string[] {
  const fm = entity?.fm ?? {};
  const values = [
    entity?.file?.path, entity?.file?.path?.replace(/\.md$/, ""), entity?.file?.basename,
    fm.title, ...(Array.isArray(fm.aliases) ? fm.aliases : [])
  ];
  return [...new Set(values.map(normalized).filter(Boolean))];
}

export function buildEntityIndex(entities: Record_[]): Map<string, Record_[]> {
  const index = new Map<string, Record_[]>();
  for (const entity of entities) {
    for (const key of entityKeys(entity)) {
      const matches = index.get(key) ?? [];
      if (!matches.some(item => item.file.path === entity.file.path)) matches.push(entity);
      index.set(key, matches);
    }
  }
  return index;
}

function uniqueMatches(matches: Record_[] | undefined): Record_[] {
  const byPath = new Map<string, Record_>();
  for (const match of matches ?? []) byPath.set(match.file.path, match);
  return [...byPath.values()];
}

type Resolution = { status: "ok"; entity: Record_ } | { status: "ambiguous"; matches: Record_[] } | { status: "unresolved"; matches: Record_[] };

export function resolveUnique(value: unknown, index: Map<string, Record_[]>): Resolution {
  if (blank(value)) return { status: "unresolved", matches: [] };
  const path = normalizeLinkpath(value);
  const keys = [normalized(path), normalized(path.split("/").pop())].filter(Boolean);
  const matches = uniqueMatches(keys.flatMap(key => index.get(key) ?? []));
  if (matches.length === 1) return { status: "ok", entity: matches[0] };
  if (matches.length > 1) return { status: "ambiguous", matches };
  return { status: "unresolved", matches: [] };
}

function buildFolderIndex(entities: Record_[]): Map<string, Record_[]> {
  const index = new Map<string, Record_[]>();
  for (const entity of entities) {
    const folder = entity?.file?.parent?.path ?? entity?.parentPath ?? null;
    if (!folder) continue;
    const matches = index.get(folder) ?? [];
    matches.push(entity);
    index.set(folder, matches);
  }
  return index;
}

export function inferUniqueFromFolder(record: Record_, folderIndex: Map<string, Record_[]>): Resolution {
  const folder = record?.file?.parent?.path ?? record?.parentPath ?? null;
  if (!folder) return { status: "unresolved", matches: [] };
  const matches = uniqueMatches(folderIndex.get(folder) ?? []);
  if (matches.length === 1) return { status: "ok", entity: matches[0] };
  if (matches.length > 1) return { status: "ambiguous", matches };
  return { status: "unresolved", matches: [] };
}

const doctorIssueSet = (issues: DoctorIssueLike[] | undefined) => new Set((issues ?? []).map(item => `${item.path}\u0000${item.field}`));
const hasIssue = (issueSet: Set<string>, record: Record_, field: string) => issueSet.has(`${record.file.path}\u0000${field}`);

function makeFix(a: { record: Record_; field: string; target: Record_; kind: string; reason: string; makeLink: (target: Record_, sourcePath: string) => string | null }): Fix | null {
  const { record, field, target, kind, reason, makeLink } = a;
  const before = blank(record.fm[field]) ? null : record.fm[field];
  const after = makeLink(target, record.file.path);
  if (!after) return null;
  if (!blank(before) && String(before) === String(after)) return null;
  return { id: `${record.file.path}::${field}::${kind}`, path: record.file.path, field, before, after, targetPath: target.file.path, kind, reason };
}

export function planSafeFixes(args: { records: Record_[]; doctorIssues: DoctorIssueLike[]; makeLink: (target: Record_, sourcePath: string) => string | null }): Fix[] {
  const { records, doctorIssues, makeLink } = args;
  if (typeof makeLink !== "function") throw new Error("makeLink is required");
  const issueSet = doctorIssueSet(doctorIssues);
  const workspaces = records.filter(record => record.fm.type === "workspace");
  const projects = records.filter(record => record.fm.type === "project");
  const workspaceIndex = buildEntityIndex(workspaces);
  const projectIndex = buildEntityIndex(projects);
  const workspaceByFolder = buildFolderIndex(workspaces);
  const projectByFolder = buildFolderIndex(projects);
  const fixes: Fix[] = [];
  const plannedFields = new Set<string>();

  function addFix(fix: Fix | null): Fix | null {
    if (!fix) return null;
    const key = `${fix.path}\u0000${fix.field}`;
    if (plannedFields.has(key)) return fixes.find(item => `${item.path}\u0000${item.field}` === key) ?? null;
    plannedFields.add(key);
    fixes.push(fix);
    return fix;
  }

  function planResolvableRelation(record: Record_, field: string, index: Map<string, Record_[]>, label: string): Fix | null {
    if (!hasIssue(issueSet, record, field) || blank(record.fm[field])) return null;
    const resolved = resolveUnique(record.fm[field], index);
    if (resolved.status !== "ok") return null;
    return addFix(makeFix({ record, field, target: resolved.entity, kind: "canonicalize-relation",
      reason: `${label}参照を一意に解決してcanonical linkへ正規化`, makeLink }));
  }

  for (const record of records) {
    if (record.fm.type === "project") {
      planResolvableRelation(record, "workspace", workspaceIndex, "Workspace");
    } else if (record.fm.type === "workspace-note") {
      planResolvableRelation(record, "workspace", workspaceIndex, "Workspace");
    } else if (record.fm.type === "project-note" || record.fm.type === "task") {
      planResolvableRelation(record, "workspace", workspaceIndex, "Workspace");
      planResolvableRelation(record, "project", projectIndex, "Project");
    }
  }

  for (const record of records.filter(item => item.fm.type === "workspace-note")) {
    if (!hasIssue(issueSet, record, "workspace") || !blank(record.fm.workspace) || plannedFields.has(`${record.file.path}\u0000workspace`)) continue;
    const inferred = inferUniqueFromFolder(record, workspaceByFolder);
    if (inferred.status !== "ok") continue;
    addFix(makeFix({ record, field: "workspace", target: inferred.entity, kind: "infer-folder-workspace",
      reason: "親フォルダ内のWorkspace Entryが1件だけなのでrelationを補完", makeLink }));
  }

  for (const record of records.filter(item => item.fm.type === "project-note")) {
    let effectiveProject: Record_ | null = null;
    const currentProject = resolveUnique(record.fm.project, projectIndex);
    if (currentProject.status === "ok") effectiveProject = currentProject.entity;

    if (!effectiveProject && hasIssue(issueSet, record, "project") && blank(record.fm.project)) {
      const inferred = inferUniqueFromFolder(record, projectByFolder);
      if (inferred.status === "ok") {
        effectiveProject = inferred.entity;
        addFix(makeFix({ record, field: "project", target: inferred.entity, kind: "infer-folder-project",
          reason: "親フォルダ内のProject Entryが1件だけなのでrelationを補完", makeLink }));
      }
    }

    const projectWasPlanned = plannedFields.has(`${record.file.path}\u0000project`);
    const workspaceNeedsFix = hasIssue(issueSet, record, "workspace") || projectWasPlanned;
    if (!workspaceNeedsFix || !blank(record.fm.workspace) || plannedFields.has(`${record.file.path}\u0000workspace`) || !effectiveProject) continue;
    const projectWorkspace = resolveUnique(effectiveProject.fm.workspace, workspaceIndex);
    if (projectWorkspace.status !== "ok") continue;
    addFix(makeFix({ record, field: "workspace", target: projectWorkspace.entity, kind: "derive-project-workspace",
      reason: "参照Projectの所属Workspaceが一意なのでWorkspace relationを補完", makeLink }));
  }

  for (const record of records.filter(item => item.fm.type === "task")) {
    if (!hasIssue(issueSet, record, "workspace") || !blank(record.fm.workspace) || plannedFields.has(`${record.file.path}\u0000workspace`)) continue;
    const project = resolveUnique(record.fm.project, projectIndex);
    if (project.status !== "ok") continue;
    const projectWorkspace = resolveUnique(project.entity.fm.workspace, workspaceIndex);
    if (projectWorkspace.status !== "ok") continue;
    addFix(makeFix({ record, field: "workspace", target: projectWorkspace.entity, kind: "derive-project-workspace",
      reason: "Taskの参照Project所属Workspaceが一意なのでWorkspace relationを補完", makeLink }));
  }
  return fixes;
}

/** Applies one fix to live frontmatter. Returns false (and changes nothing) if the value changed since planning. */
export function applySafeFixToFrontmatter(frontmatter: Record<string, any>, fix: Fix): boolean {
  if (!frontmatter || typeof frontmatter !== "object") throw new Error("frontmatter is required");
  const current = frontmatter[fix.field];
  if (fix.before === null) {
    if (!blank(current)) return false;
  } else if (String(current) !== String(fix.before)) {
    return false;
  }
  frontmatter[fix.field] = fix.after;
  return true;
}
