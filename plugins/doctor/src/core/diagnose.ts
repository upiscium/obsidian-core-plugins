// Doctor: read-only diagnosis of Workspace / Project / Note / Task / Idea / Knowledge and Task dependencies.
// Port of the matching parts of ObsidianCore `validate_vault.js`; messages are kept verbatim
// so results can be compared with the legacy validator.
import {
  type FileLike, type Item, indexByFilePath, inspectReference, looksLikeLink, resolveIndexedReference
} from "../../../../packages/shared/src/reference";
import { asDate } from "../../../../packages/shared/src/date";
import type { Frontmatter, Issue, Report, Severity, VaultSnapshot } from "./types";
import { diagnoseDependencies } from "./dependencies";
import {
  normalizeKnowledgeCategory, normalizeKnowledgeMaturity, normalizeKnowledgeSourceType, normalizeKnowledgeStatus,
  normalizeNoteCategory, normalizeNoteLifecycle
} from "./meta";
import { adoptionState, hasAdoptionValue, isActiveIdea, isStringArray, normalizeAdoptionDate, normalizeIdeaStatus } from "../../../../packages/shared/src/idea";

type Entry = Item<Frontmatter>;

const issue = (severity: Severity, path: string, field: string, message: string): Issue =>
  ({ severity, path, field, message });
const has = (fm: Frontmatter, key: string) => Object.prototype.hasOwnProperty.call(fm, key);

export function diagnose(snapshot: VaultSnapshot): Report {
  const files = snapshot.files;
  const collect = (prefix: string, types: string[]): Entry[] =>
    files
      .filter(file => file.path.startsWith(prefix))
      .map(file => ({ file, fm: snapshot.frontmatter(file.path) ?? {} }))
      .filter(item => types.includes(item.fm.type as string));

  const workspaces = collect("03-Workspace/", ["workspace"]);
  const projects = collect("10-Project/", ["project"]);
  const entities = [...workspaces, ...projects];
  const notes = collect("03-Workspace/", ["workspace-note", "project-note"])
    .concat(collect("10-Project/", ["workspace-note", "project-note"]));
  const knowledge = collect("11-Knowledge/", ["knowledge-note"]);
  const tasks = collect("02-Task/", ["task", "task-pack"]);
  const ideas = collect("05-Idea/", ["idea"]);

  const issues: Issue[] = [];
  const uidOwners = new Map<string, string[]>();

  for (const entity of entities) {
    validateEntitySchema(entity, issues);
    const uid = String(entity.fm.uid ?? "").trim();
    if (!uid) {
      issues.push(issue("error", entity.file.path, "uid", "Workspace/Project Entryにuidがありません"));
      continue;
    }
    const owners = uidOwners.get(uid) ?? [];
    owners.push(entity.file.path);
    uidOwners.set(uid, owners);
  }
  for (const [uid, owners] of uidOwners) {
    if (owners.length <= 1) continue;
    for (const path of owners) issues.push(issue("error", path, "uid", `uidが重複しています: ${uid}`));
  }

  const workspaceByPath = indexByFilePath(workspaces);
  const projectByPath = indexByFilePath(projects);

  for (const project of projects) {
    validateRelation({ owner: project, field: "workspace", targets: workspaceByPath, required: true, issues });
  }

  for (const note of notes) validateNoteSchema(note, issues);
  for (const note of notes) {
    if (note.fm.type === "workspace-note") {
      validateRelation({ owner: note, field: "workspace", targets: workspaceByPath, required: true, issues });
      continue;
    }
    const project = validateRelation({ owner: note, field: "project", targets: projectByPath, required: true, issues });
    const workspace = validateRelation({ owner: note, field: "workspace", targets: workspaceByPath, required: false, issues });
    if (project) {
      const projectWorkspace = resolveIndexedReference(project.fm.workspace, workspaceByPath);
      if (!projectWorkspace) {
        issues.push(issue("error", note.file.path, "project", "参照ProjectのWorkspaceを解決できません"));
      } else if (!workspace) {
        issues.push(issue("warning", note.file.path, "workspace", "Project NoteにWorkspaceが未設定です"));
      } else if (projectWorkspace.file.path !== workspace.file.path) {
        issues.push(issue("error", note.file.path, "workspace/project",
          `Project NoteのWorkspaceとProject所属Workspaceが一致しません: ${workspace.file.basename} / ${projectWorkspace.file.basename}`));
      }
    }
  }

  for (const task of tasks) {
    validateTaskSchema(task, issues);
    const workspace = validateRelation({ owner: task, field: "workspace", targets: workspaceByPath, required: false, issues });
    const project = validateRelation({ owner: task, field: "project", targets: projectByPath, required: false, issues });
    if (project) {
      const projectWorkspace = resolveIndexedReference(project.fm.workspace, workspaceByPath);
      if (!projectWorkspace) {
        issues.push(issue("error", task.file.path, "project", "参照ProjectのWorkspaceを解決できません"));
      } else if (!workspace) {
        issues.push(issue("warning", task.file.path, "workspace", "Projectは設定されていますがWorkspaceが未設定です"));
      } else if (projectWorkspace.file.path !== workspace.file.path) {
        issues.push(issue("error", task.file.path, "workspace/project",
          `TaskのWorkspaceとProject所属Workspaceが一致しません: ${workspace.file.basename} / ${projectWorkspace.file.basename}`));
      }
    }
  }

  for (const idea of ideas) {
    validateIdeaSchema(idea, issues);
    const workspace = validateStrictRelation({ owner: idea, field: "workspace", targets: workspaces, required: true, files, issues });
    for (const field of ["project", "adopted_project"]) {
      const project = validateStrictRelation({ owner: idea, field, targets: projects, required: false, files, issues });
      if (!project) continue;
      const projectWorkspace = inspectReference(project.fm.workspace, workspaces, files).target;
      if (!projectWorkspace) {
        issues.push(issue("error", idea.file.path, field,
          "参照ProjectのWorkspaceは単一の有効な参照である必要があります（欠落・曖昧・不正な参照を確認してください）"));
      } else if (workspace && projectWorkspace.file.path !== workspace.file.path) {
        issues.push(issue("error", idea.file.path, `workspace/${field}`,
          `IdeaのWorkspaceとProject所属Workspaceが一致しません: ${workspace.file.basename} / ${projectWorkspace.file.basename}`));
      }
    }
  }

  for (const note of knowledge) validateKnowledgeSchema(note, issues);
  const dependencies = diagnoseDependencies(snapshot);
  issues.push(...dependencies.issues);

  return {
    summary: {
      errors: issues.filter(x => x.severity === "error").length,
      warnings: issues.filter(x => x.severity === "warning").length,
      entities: entities.length,
      notes: notes.length,
      tasks: tasks.length,
      ideas: ideas.length,
      cycleTasks: dependencies.cycleTasks
    },
    issues
  };
}

function validateEntitySchema(entity: Entry, issues: Issue[]): void {
  const fm = entity.fm;
  const path = entity.file.path;
  if (fm.type === "workspace") {
    if (!["active", "inactive", "archived"].includes(fm.lifecycle as string)) {
      issues.push(issue("error", path, "lifecycle", `不正なWorkspace lifecycle: ${String(fm.lifecycle)}`));
    }
    if (has(fm, "status")) issues.push(issue("error", path, "status", "旧Workspace statusが残っています"));
    if (has(fm, "priority")) issues.push(issue("error", path, "priority", "旧Workspace priorityが残っています"));
    return;
  }
  const allowedStatus = new Set(["planning", "running", "stopped", "stable", "done", "cancelled"]);
  const allowedPriority = new Set<unknown>(["high", "medium", "low", null, undefined, ""]);
  if (!allowedStatus.has(fm.status as string)) {
    issues.push(issue("error", path, "status", `不正なProject status: ${String(fm.status)}`));
  }
  if (!allowedPriority.has(fm.priority)) {
    issues.push(issue("error", path, "priority", `不正なProject priority: ${String(fm.priority)}`));
  }
  if ((fm.status === "done" || fm.status === "cancelled") && fm.github_watch === true) {
    issues.push(issue("warning", path, "github_watch", "終端ProjectですがGitHub監視が有効です"));
  }
}

function validateNoteSchema(note: Entry, issues: Issue[]): void {
  const fm = note.fm;
  const path = note.file.path;
  if (normalizeNoteLifecycle(fm.lifecycle) === null) issues.push(issue("error", path, "lifecycle", `不正なNote lifecycle: ${String(fm.lifecycle)}`));
  if (normalizeNoteCategory(fm.category) === null) issues.push(issue("error", path, "category", `不正なNote category: ${String(fm.category)}`));
  if (!isStringArray(fm.aliases)) issues.push(issue("error", path, "aliases", "Note aliasesは文字列配列である必要があります"));
  if (!isStringArray(fm.tags)) issues.push(issue("error", path, "tags", "Note tagsは文字列配列である必要があります"));
  if (has(fm, "status")) issues.push(issue("error", path, "status", "旧Note statusが残っています"));
  if (has(fm, "priority")) issues.push(issue("error", path, "priority", "旧Note priorityが残っています"));
}

function validateKnowledgeSchema(note: Entry, issues: Issue[]): void {
  const fm = note.fm;
  const path = note.file.path;
  if (normalizeKnowledgeStatus(fm.status) === null) issues.push(issue("error", path, "status", `不正なKnowledge status: ${String(fm.status)}`));
  if (normalizeKnowledgeCategory(fm.category) === null) issues.push(issue("error", path, "category", `不正なKnowledge category: ${String(fm.category)}`));
  if (normalizeKnowledgeMaturity(fm.maturity) === null) issues.push(issue("error", path, "maturity", `不正なKnowledge maturity: ${String(fm.maturity)}`));
  if (normalizeKnowledgeSourceType(fm.source_type) === null) issues.push(issue("error", path, "source_type", `不正なKnowledge source_type: ${String(fm.source_type)}`));
}

function validateTaskSchema(task: Entry, issues: Issue[]): void {
  const fm = task.fm;
  const path = task.file.path;
  const allowedStatus = new Set(["todo", "doing", "done", "cancelled"]);
  const allowedPriority = new Set<unknown>(["high", "medium", "low", null, undefined, ""]);

  if (fm.type !== "task") issues.push(issue("error", path, "type", `旧Task typeが残っています: ${String(fm.type)}`));
  if (!allowedStatus.has(fm.status as string)) issues.push(issue("error", path, "status", `不正なTask status: ${String(fm.status)}`));
  if (!allowedPriority.has(fm.priority)) issues.push(issue("error", path, "priority", `不正なTask priority: ${String(fm.priority)}`));
  if (fm.status === "done" && !asDate(fm.completed)) issues.push(issue("error", path, "completed", "doneですがcompletedがありません"));
  if (fm.status !== "done" && fm.completed) issues.push(issue("warning", path, "completed", "done以外ですがcompletedが設定されています"));

  const start = asDate(fm.start);
  const due = asDate(fm.due);
  if (start && due && start > due) issues.push(issue("error", path, "start/due", "StartがDueより後です"));
  if (fm.backlog !== true && fm.triaged === true && !due) {
    issues.push(issue("warning", path, "due", "Backlogではないtriaged済みTaskにDueがありません"));
  }
  if (fm.workspace && !looksLikeLink(fm.workspace)) issues.push(issue("warning", path, "workspace", "旧文字列形式のWorkspace参照が残っています"));
  if (fm.project && !looksLikeLink(fm.project)) issues.push(issue("warning", path, "project", "旧文字列形式のProject参照が残っています"));
}

function validateIdeaSchema(idea: Entry, issues: Issue[]): void {
  const fm = idea.fm;
  const path = idea.file.path;
  if (typeof fm.title !== "string" || !fm.title.trim()) issues.push(issue("error", path, "title", "Idea titleが未設定です"));
  if (!asDate(fm.created)) issues.push(issue("error", path, "created", `不正なIdea created: ${String(fm.created)}`));
  if (normalizeIdeaStatus(fm.status) === null) issues.push(issue("error", path, "status", `不正なIdea status: ${String(fm.status)}`));
  if (!isStringArray(fm.aliases)) issues.push(issue("error", path, "aliases", "Idea aliasesは文字列配列である必要があります"));
  if (!isStringArray(fm.tags)) issues.push(issue("error", path, "tags", "Idea tagsは文字列配列である必要があります"));

  const adoption = adoptionState(fm);
  if (adoption === "legacy") {
    issues.push(issue("warning", path, "adopted_project/adopted_at", "旧Idea: adoptedですが正式採用先・採用日が未記録です。履歴を保全したまま、ユーザーが採用先Projectと採用日を確認し手動で両方を記録してください。関連projectから推測・自動補完しません"));
  } else if (adoption === "partial") {
    issues.push(issue("error", path, "adopted_project/adopted_at", "採用履歴が不完全です。adopted_projectとadopted_atは両方が必要です。履歴を確認して手動で整合させてください"));
  }
  if (isActiveIdea(fm.status) && adoption !== "none") {
    issues.push(issue("error", path, "adopted_project/adopted_at", "active Ideaに採用済みメタデータを設定できません。採用履歴とstatusを手動で確認してください"));
  }
  if (hasAdoptionValue(fm.adopted_at) && !normalizeAdoptionDate(fm.adopted_at)) {
    issues.push(issue("error", path, "adopted_at", "Idea adopted_atは実在する日付（厳密なYYYY-MM-DD）である必要があります"));
  }
}

// Permissive relation check (Workspace / Project / Task).
function validateRelation(args: {
  owner: Entry; field: string; targets: Map<string, Entry>; required: boolean; issues: Issue[];
}): Entry | null {
  const { owner, field, targets, required, issues } = args;
  const value = owner.fm[field];
  if (!value) {
    if (required) issues.push(issue("error", owner.file.path, field, `${field}が未設定です`));
    return null;
  }
  if (!looksLikeLink(value)) issues.push(issue("warning", owner.file.path, field, "旧文字列形式の参照です"));
  const resolved = resolveIndexedReference(value, targets);
  if (!resolved) issues.push(issue("error", owner.file.path, field, `参照先を解決できません: ${String(value)}`));
  return resolved;
}

// Strict relation check (Idea): ambiguous / stale references are errors, never repaired.
function validateStrictRelation(args: {
  owner: Entry; field: string; targets: Entry[]; required: boolean; files: FileLike[]; issues: Issue[];
}): Entry | null {
  const { owner, field, targets, required, files, issues } = args;
  const path = owner.file.path;
  const result = inspectReference(owner.fm[field], targets, files);
  if (result.status === "missing") {
    if (required) issues.push(issue("error", path, field, `${field}が未設定です（単一の参照が必須です）`));
  } else if (result.status === "malformed") {
    issues.push(issue("error", path, field, `${field}は単一の有効なノートリンクである必要があります（配列・複数・不正な参照は不可）`));
  } else if (result.status === "ambiguous") {
    issues.push(issue("error", path, field, `参照先が曖昧です。ノートの完全パスを指定してください: ${String(owner.fm[field])}`));
  } else if (result.status === "unresolved") {
    issues.push(issue("error", path, field, `参照先を解決できません（パス・type・所属フォルダを確認してください）: ${String(owner.fm[field])}`));
  } else if (result.legacy) {
    issues.push(issue("warning", path, field, "旧文字列形式の参照です。参照先を確認しノートリンクで記録してください"));
  }
  return result.target;
}
