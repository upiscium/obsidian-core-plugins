// Port of ObsidianCore `task_schedule_utils.js` (normalizeDateKey) and
// `task_reschedule_utils.js`. Behavior and error messages are kept identical so the
// plugin command can be compared with the legacy one.

const DAY_MS = 24 * 60 * 60 * 1000;

export function normalizeDateKey(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  let raw: unknown = value;
  if (typeof value === "object") {
    const v = value as { toISODate?: () => string; toFormat?: (f: string) => string };
    if (typeof v.toISODate === "function") raw = v.toISODate();
    else if (typeof v.toFormat === "function") raw = v.toFormat("yyyy-MM-dd");
  }
  const text = String(raw).trim().slice(0, 10);
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return text;
}

function dayNumber(value: unknown): number | null {
  const key = normalizeDateKey(value);
  if (!key) return null;
  const [year, month, day] = key.split("-").map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
}

export function addDays(value: unknown, amount: number): string {
  const key = normalizeDateKey(value);
  if (!key) throw new Error(`基準日が不正です: ${String(value ?? "")}`);
  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + Number(amount)));
  return [
    String(date.getUTCFullYear()).padStart(4, "0"),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0")
  ].join("-");
}

export type DuePreset = "keep" | "tomorrow" | "plus3" | "nextWeek" | "custom";
export type StartPreset = "keep" | "clear" | "today" | "tomorrow" | "nextWeek" | "custom";
const DUE_PRESETS = new Set<string>(["keep", "tomorrow", "plus3", "nextWeek", "custom"]);
const START_PRESETS = new Set<string>(["keep", "clear", "today", "tomorrow", "nextWeek", "custom"]);

interface Resolved { changed: boolean; value: string | null }

function normalizeExistingDate(value: unknown, label: string): string | null {
  if (value === null || value === undefined || value === "") return null;
  const key = normalizeDateKey(value);
  if (!key) throw new Error(`既存${label}の日付が不正です`);
  return key;
}

function requireCustomDate(value: unknown, label: string): string {
  const key = normalizeDateKey(value);
  if (!key) throw new Error(`${label}はYYYY-MM-DD形式の正しい日付にしてください`);
  return key;
}

function resolveDuePreset(preset: string, customDate: unknown, today: string): Resolved {
  if (!DUE_PRESETS.has(preset)) throw new Error(`不正なDue操作です: ${String(preset)}`);
  if (preset === "keep") return { changed: false, value: null };
  if (preset === "custom") return { changed: true, value: requireCustomDate(customDate, "Due") };
  if (preset === "tomorrow") return { changed: true, value: addDays(today, 1) };
  if (preset === "plus3") return { changed: true, value: addDays(today, 3) };
  return { changed: true, value: addDays(today, 7) };
}

function resolveStartPreset(preset: string, customDate: unknown, today: string): Resolved {
  if (!START_PRESETS.has(preset)) throw new Error(`不正なStart操作です: ${String(preset)}`);
  if (preset === "keep") return { changed: false, value: null };
  if (preset === "clear") return { changed: true, value: null };
  if (preset === "custom") return { changed: true, value: requireCustomDate(customDate, "Start") };
  if (preset === "today") return { changed: true, value: normalizeDateKey(today) };
  if (preset === "tomorrow") return { changed: true, value: addDays(today, 1) };
  return { changed: true, value: addDays(today, 7) };
}

export interface ReschedulePatch { start?: string | null; due?: string | null }

export function buildReschedulePatch(args: {
  currentStart?: unknown; currentDue?: unknown;
  startPreset?: string; duePreset?: string;
  customStart?: unknown; customDue?: unknown;
  today: string;
}): ReschedulePatch {
  const { currentStart = null, currentDue = null, startPreset = "keep", duePreset = "keep",
    customStart = null, customDue = null, today } = args;
  const todayKey = normalizeDateKey(today);
  if (!todayKey) throw new Error("today must be a valid date");

  const start = resolveStartPreset(startPreset, customStart, todayKey);
  const due = resolveDuePreset(duePreset, customDue, todayKey);
  const finalStart = start.changed ? start.value : normalizeExistingDate(currentStart, "Start");
  const finalDue = due.changed ? due.value : normalizeExistingDate(currentDue, "Due");
  if (finalStart && finalDue && (dayNumber(finalStart) as number) > (dayNumber(finalDue) as number)) {
    throw new Error("StartはDue以前の日付にしてください");
  }
  const patch: ReschedulePatch = {};
  if (start.changed) patch.start = start.value;
  if (due.changed) patch.due = due.value;
  return patch;
}

export function applyReschedulePatch(frontmatter: Record<string, unknown>, patch: ReschedulePatch): Record<string, unknown> {
  if (!frontmatter || typeof frontmatter !== "object") throw new Error("frontmatter is required");
  if (Object.prototype.hasOwnProperty.call(patch, "start")) frontmatter.start = patch.start;
  if (Object.prototype.hasOwnProperty.call(patch, "due")) frontmatter.due = patch.due;
  return frontmatter;
}
