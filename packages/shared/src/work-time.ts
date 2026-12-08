// Port of ObsidianCore `work_time_utils.js`: aggregation of Work records (`[date::] [workplace::] [work_min::]`).
// Behavior must stay identical (parity-tested against the original views).
import { type LedgerItem, dvDate } from "./ledger-aggregate";

export const normalizeDate = (value: unknown): string | null => value ? dvDate(String(value)) : null;

export function normalizeMinutes(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;
  const minutes = Number(value);
  return Number.isInteger(minutes) && minutes > 0 ? minutes : null;
}
export const normalizeWorkplace = (value: unknown): string => String(value ?? "").trim() || "未指定";

export function formatDuration(totalMinutes: unknown): string {
  const total = Number(totalMinutes);
  if (!Number.isFinite(total) || total <= 0) return "0m";
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (hours && minutes) return `${hours}h ${minutes}m`;
  if (hours) return `${hours}h`;
  return `${minutes}m`;
}

export interface Entry { date: string; workplace: string; minutes: number }

function monthEntries(items: LedgerItem[], targetMonth: string): Entry[] {
  const entries: Entry[] = [];
  for (const { fields } of items ?? []) {
    const date = normalizeDate(fields.date);
    if (!date || !date.startsWith(targetMonth + "-")) continue;
    const minutes = normalizeMinutes(fields.work_min);
    if (minutes === null) continue;
    entries.push({ date, workplace: normalizeWorkplace(fields.workplace), minutes });
  }
  return entries;
}

export function recordsForDate(items: LedgerItem[], date: string): { total: number; records: number } {
  let total = 0, records = 0;
  for (const { fields } of items ?? []) {
    if (normalizeDate(fields.date) !== date) continue;
    const minutes = normalizeMinutes(fields.work_min);
    if (minutes === null) continue;
    total += minutes; records += 1;
  }
  return { total, records };
}

/** One row per date and Workplace; never lose hours to a fixed Workplace filter. */
export function rowsByWorkplaceForMonth(items: LedgerItem[], targetMonth: string): Entry[] {
  const rows = new Map<string, Entry>();
  for (const entry of monthEntries(items, targetMonth)) {
    const key = JSON.stringify([entry.date, entry.workplace]);
    const previous = rows.get(key);
    if (previous) previous.minutes += entry.minutes; else rows.set(key, { ...entry });
  }
  return [...rows.values()].sort((a, b) => a.date.localeCompare(b.date) || a.workplace.localeCompare(b.workplace));
}

/** All Workplaces combined, with each worked date counted only once. */
export function rowsForMonth(items: LedgerItem[], targetMonth: string): Array<{ date: string; minutes: number }> {
  const byDate = new Map<string, number>();
  for (const { date, minutes } of rowsByWorkplaceForMonth(items, targetMonth)) byDate.set(date, (byDate.get(date) ?? 0) + minutes);
  return [...byDate.entries()].map(([date, minutes]) => ({ date, minutes })).sort((a, b) => a.date.localeCompare(b.date));
}

export function workplaceTotalsForMonth(items: LedgerItem[], targetMonth: string): Array<{ workplace: string; minutes: number; days: number }> {
  const totals = new Map<string, { workplace: string; minutes: number; days: number }>();
  for (const { workplace, minutes } of rowsByWorkplaceForMonth(items, targetMonth)) {
    const previous = totals.get(workplace);
    if (previous) { previous.minutes += minutes; previous.days += 1; } else totals.set(workplace, { workplace, minutes, days: 1 });
  }
  return [...totals.values()].sort((a, b) => b.minutes - a.minutes || a.workplace.localeCompare(b.workplace));
}

export const totalMinutes = (rows: Array<{ minutes: number }>): number => (rows ?? []).reduce((sum, row) => sum + row.minutes, 0);
