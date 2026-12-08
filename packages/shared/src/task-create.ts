// Port of the pure parts of ObsidianCore `task_creation_utils.js` (new Task notes). Parity-tested.
export const TASK_ROOT = "02-Task";
export const TASK_TEMPLATE_PATH = "98-System/03-template/01-note/task-note-template.md";
export const DAILY_ROOT = "00-DailyNote";
export const DAILY_TEMPLATE_PATH = "98-System/03-template/01-note/daily-note-template.md";
export const DAILY_TASK_HEADING = "# Tasks";

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** `moment`-style formatting for the few patterns the Task flow uses (local time). */
export function fmt(date: Date, pattern: "YYYY" | "MM" | "DD" | "YYYY-MM-DD" | "YYYYMMDD-HHmmss-SSS"): string {
  const y = pad(date.getFullYear(), 4), m = pad(date.getMonth() + 1), d = pad(date.getDate());
  if (pattern === "YYYY") return y;
  if (pattern === "MM") return m;
  if (pattern === "DD") return d;
  if (pattern === "YYYY-MM-DD") return `${y}-${m}-${d}`;
  return `${y}${m}${d}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-${pad(date.getMilliseconds(), 3)}`;
}

export const DATE_PRESETS = ["今日", "明日", "明後日", "3日後", "1週間後", "1ヶ月後"] as const;
export type DatePreset = typeof DATE_PRESETS[number];

/** `moment().add(n, unit)`: months clamp to the end of the target month. */
export function relativeDate(selected: DatePreset | string, now: Date): string {
  const offsets: Record<string, [number, "day" | "week" | "month"]> = {
    "今日": [0, "day"], "明日": [1, "day"], "明後日": [2, "day"], "3日後": [3, "day"], "1週間後": [1, "week"], "1ヶ月後": [1, "month"]
  };
  const [amount, unit] = offsets[selected] ?? [0, "day"];
  const date = new Date(now.getTime());
  if (unit === "month") {
    const day = date.getDate();
    date.setDate(1);
    date.setMonth(date.getMonth() + amount);
    const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    date.setDate(Math.min(day, last));
  } else {
    date.setDate(date.getDate() + (unit === "week" ? amount * 7 : amount));
  }
  return fmt(date, "YYYY-MM-DD");
}

/** Strict `YYYY-MM-DD` of a real date, else null. */
export function strictDate(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d ? value : null;
}

export const yamlString = (value: unknown) => JSON.stringify(String(value ?? ""));
export const stripLeadingFrontmatter = (content: string) => String(content).replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
export function sanitizeFilename(value: string): string {
  const sanitized = String(value).replace(/[\\/:*?"<>|#^\[\]]+/g, "-").replace(/\s+/g, " ").replace(/^\.+/, "").trim().slice(0, 100);
  return sanitized || "Task";
}
export const escapeRegExp = (value: string) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function buildTaskContent(a: {
  title: string; source: string; created: string; start?: string | null; due?: string | null; workspace?: string | null;
  project?: string | null; priority?: string | null; triaged?: boolean; backlog?: boolean; body: string;
}): string {
  const { title, source, created, start = null, due = null, workspace = null, project = null, priority = null, triaged = false, backlog = false, body } = a;
  return ["---", "type: task", `title: ${yamlString(title)}`, `source: ${yamlString(source)}`, `created: ${created}`, "completed:",
    `start: ${start ?? ""}`, `due: ${due ?? ""}`, `workspace: ${workspace ? yamlString(workspace) : ""}`,
    `project: ${project ? yamlString(project) : ""}`, "status: todo", `priority: ${priority ?? ""}`,
    `triaged: ${triaged ? "true" : "false"}`, `backlog: ${backlog ? "true" : "false"}`, "depends_on: []", "---", body.trimStart()].join("\n");
}

export const buildDailyPath = (date: Date) => `${DAILY_ROOT}/${fmt(date, "YYYY")}/${fmt(date, "MM")}/${fmt(date, "YYYY-MM-DD")}.md`;

export function renderKnownDailyTemplate(template: string, date: Date): string {
  const year = fmt(date, "YYYY"), month = `${fmt(date, "YYYY")}-${fmt(date, "MM")}`, day = fmt(date, "YYYY-MM-DD");
  return String(template)
    .replace(/<%\s*moment\(tp\.file\.title,\s*['"]YYYY-MM-DD['"]\)\.format\(['"]YYYY['"]\)\s*%>/g, year)
    .replace(/<%\s*moment\(tp\.file\.title,\s*['"]YYYY-MM-DD['"]\)\.format\(['"]YYYY-MM['"]\)\s*%>/g, month)
    .replace(/<%\s*tp\.file\.title\s*%>/g, day);
}

export const FALLBACK_DAILY = ["---", "type: daily-review", "---", "# Note", "- ", "# Tasks", "", "# Related", ""].join("\n");

/** Inserts `line` under the `# Tasks` heading (or appends the heading), once per Task. */
export function addTaskLine(content: string, taskBasename: string, line: string): string {
  if (content.includes(taskBasename)) return content;
  const headingPattern = new RegExp(`(^${escapeRegExp(DAILY_TASK_HEADING)}[ \\t]*\\r?\\n)`, "m");
  return headingPattern.test(content) ? content.replace(headingPattern, `$1${line}\n`) : `${content.trimEnd()}\n\n${DAILY_TASK_HEADING}\n${line}\n`;
}
