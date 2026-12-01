// Port of ObsidianCore `task_dependency_utils.js` (dependency graph helpers).
const normalize = (value: unknown) => String(value ?? "").trim();

export type Outgoing = (path: string) => string[];

export function outgoingPaths(path: string, getOutgoing: Outgoing): string[] {
  const raw = getOutgoing(normalize(path));
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.map(normalize).filter(Boolean))];
}

export function reaches(start: string, target: string, getOutgoing: Outgoing, visited = new Set<string>()): boolean {
  const from = normalize(start);
  const to = normalize(target);
  if (!from || !to) return false;
  if (from === to) return true;
  if (visited.has(from)) return false;
  visited.add(from);
  return outgoingPaths(from, getOutgoing).some(next => reaches(next, to, getOutgoing, visited));
}

export function wouldCreateCycle(taskPath: string, dependencyPath: string, getOutgoing: Outgoing): boolean {
  const task = normalize(taskPath);
  const dependency = normalize(dependencyPath);
  if (!task || !dependency) return false;
  if (task === dependency) return true;
  return reaches(dependency, task, getOutgoing, new Set());
}

export function cycleMembers(paths: string[], getOutgoing: Outgoing): Set<string> {
  const nodes = [...new Set((Array.isArray(paths) ? paths : []).map(normalize).filter(Boolean))];
  const nodeSet = new Set(nodes);
  const members = new Set<string>();
  const knownOutgoing = (path: string) => outgoingPaths(path, getOutgoing).filter(next => nodeSet.has(next));
  for (const path of nodes) {
    if (knownOutgoing(path).some(next => reaches(next, path, knownOutgoing, new Set()))) members.add(path);
  }
  return members;
}
