// Port of ObsidianCore `task_triage_utils.js`: what "整理" writes to an Inbox Task. Messages are the legacy ones.
const ALLOWED_PRIORITIES = new Set(["high", "medium", "low"]);

export function normalizeTriagePriority(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  const priority = String(value).trim();
  if (!ALLOWED_PRIORITIES.has(priority)) throw new Error(`不正なTask priorityです: ${priority}`);
  return priority;
}

export function normalizeTriageDate(value: unknown, opts: { field: string; required?: boolean }): string | null {
  const text = String(value ?? "").trim();
  if (!text) {
    if (opts.required) throw new Error(`${opts.field}は必須です。`);
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new Error(`${opts.field}はYYYY-MM-DD形式で指定してください。`);
  const [year, month, day] = text.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new Error(`${opts.field}の日付が不正です: ${text}`);
  }
  return text;
}

export interface TriagePatch { priority: string | null; start: string | null; due: string; workspace: string | null; project: string | null; triaged: true }

export function buildTriagePatch(input: { priority?: unknown; start?: unknown; due?: unknown; workspace?: unknown; project?: unknown }): TriagePatch {
  const priority = normalizeTriagePriority(input.priority);
  const start = normalizeTriageDate(input.start, { field: "Start" });
  const due = normalizeTriageDate(input.due, { field: "Due", required: true }) as string;
  const link = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
  const workspace = link(input.workspace), project = link(input.project);
  if (start && start > due) throw new Error("StartはDue以前の日付にしてください。");
  if (project && !workspace) throw new Error("Projectを設定する場合はWorkspaceも設定してください。");
  return { priority, start, due, workspace, project, triaged: true };
}

export function applyTriagePatch(frontmatter: Record<string, unknown>, patch: TriagePatch): Record<string, unknown> {
  Object.assign(frontmatter, patch);
  return frontmatter;
}
