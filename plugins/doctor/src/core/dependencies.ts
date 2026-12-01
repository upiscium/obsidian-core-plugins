// Port of ObsidianCore `validate_task_dependencies.js` (graph helpers live in packages/shared).
import { asArray, looksLikeLink, normalizeLinkpath as normalizeLinkpathLocal, type FileLike } from "../../../../packages/shared/src/reference";
import { cycleMembers } from "../../../../packages/shared/src/graph";
import type { Frontmatter, Issue, VaultSnapshot } from "./types";

const issue = (severity: Issue["severity"], path: string, field: string, message: string): Issue =>
  ({ severity, path, field, message });

/** Only `type: task` participates (task-pack does not), like the legacy dependency validator. */
export function diagnoseDependencies(snapshot: VaultSnapshot): { issues: Issue[]; cycleTasks: number } {
  const resolve = snapshot.resolveLink;
  if (!resolve) return { issues: [], cycleTasks: 0 };

  const tasks = snapshot.files
    .filter(file => file.path.startsWith("02-Task/"))
    .map(file => ({ file, fm: (snapshot.frontmatter(file.path) ?? {}) as Frontmatter }))
    .filter(task => String(task.fm.type ?? "") === "task");
  const taskPaths = new Set(tasks.map(task => task.file.path));
  const issues: Issue[] = [];

  const resolveFile = (value: unknown, source: string): FileLike | null => {
    const linkpath = normalizeLinkpathLocal(value);
    return linkpath ? resolve(linkpath, source) : null;
  };

  for (const task of tasks) {
    const raw = task.fm.depends_on;
    const values = asArray(raw);
    if (raw !== null && raw !== undefined && raw !== "" && !Array.isArray(raw)) {
      issues.push(issue("warning", task.file.path, "depends_on", "depends_onは配列で管理してください"));
    }
    const seen = new Set<string>();
    for (const value of values) {
      if (!looksLikeLink(value)) {
        issues.push(issue("warning", task.file.path, "depends_on", `Wiki Link形式ではない依存Task参照です: ${String(value)}`));
      }
      const dependency = resolveFile(value, task.file.path);
      if (!dependency || !taskPaths.has(dependency.path)) {
        issues.push(issue("error", task.file.path, "depends_on", `依存Taskを解決できません: ${String(value)}`));
        continue;
      }
      if (dependency.path === task.file.path) issues.push(issue("error", task.file.path, "depends_on", "Task自身には依存できません"));
      if (seen.has(dependency.path)) issues.push(issue("error", task.file.path, "depends_on", `依存Taskが重複しています: ${dependency.basename}`));
      seen.add(dependency.path);
    }
  }

  const outgoing = (path: string): string[] => {
    const file = snapshot.files.find(f => f.path === path);
    if (!file) return [];
    const fm = (snapshot.frontmatter(path) ?? {}) as Frontmatter;
    return asArray(fm.depends_on)
      .map(value => resolveFile(value, path)?.path)
      .filter((p): p is string => Boolean(p) && taskPaths.has(p as string));
  };
  const cycles = cycleMembers([...taskPaths], outgoing);
  for (const path of cycles) issues.push(issue("error", path, "depends_on", "依存Taskグラフに循環があります"));
  return { issues, cycleTasks: cycles.size };
}

