// Work views: one day's hours, the month's rows, and the monthly summary. Ports of daily_work.js,
// monthly_work.js and work_summary.js; the element trees are the same.
import type { LedgerItem } from "../../../packages/shared/src/ledger-aggregate";
import {
  formatDuration, recordsForDate, rowsByWorkplaceForMonth, rowsForMonth, totalMinutes, workplaceTotalsForMonth
} from "../../../packages/shared/src/work-time";

export interface WorkNode {
  createEl(tag: string, options?: { cls?: string; text?: string }): WorkNode;
  empty(): void;
  classList: { add(cls: string): void };
}

export interface WorkDeps {
  /** The month's list items, or null when there is no Monthly Note for it. */
  monthItems(month: string): Promise<LedgerItem[] | null>;
}

export async function renderWorkDaily(root: WorkNode, deps: WorkDeps, date: string): Promise<void> {
  const items = await deps.monthItems(date.slice(0, 7));
  root.empty();
  root.classList.add("work-time-daily");
  root.createEl("h3", { text: `${date} の勤務` });
  if (items === null) { root.createEl("p", { text: "⚠️ 対応するMonthly Noteが見つかりません．" }); return; }
  const { total, records } = recordsForDate(items, date);
  if (records === 0) { root.createEl("p", { text: "この日の勤務記録はありません．" }); return; }
  root.createEl("p", { cls: "work-time-total", text: `勤務時間: ${formatDuration(total)}` });
  if (records > 1) root.createEl("p", { cls: "work-time-record-count", text: `${records}件の記録を合算しています．` });
}

export async function renderWorkMonthly(root: WorkNode, deps: WorkDeps, month: string): Promise<void> {
  const rows = rowsByWorkplaceForMonth((await deps.monthItems(month)) ?? [], month);
  root.empty();
  root.classList.add("work-time-monthly");
  if (rows.length === 0) { root.createEl("p", { text: "この月の勤務記録はありません．" }); return; }
  const table = root.createEl("table", { cls: "work-time-table" });
  const head = table.createEl("thead").createEl("tr");
  head.createEl("th", { text: "勤務日" });
  head.createEl("th", { text: "勤務先" });
  head.createEl("th", { text: "勤務時間" });
  const body = table.createEl("tbody");
  for (const row of rows) {
    const tr = body.createEl("tr");
    tr.createEl("td", { text: row.date });
    tr.createEl("td", { text: row.workplace });
    tr.createEl("td", { text: formatDuration(row.minutes) });
  }
}

/** `monthlyNote`: shown inside the Monthly Note itself (adds the per-Workplace table); otherwise "this month" on a Dashboard. */
export async function renderWorkSummary(root: WorkNode, deps: WorkDeps, month: string, monthlyNote: boolean): Promise<void> {
  const items = await deps.monthItems(month);
  root.empty();
  root.classList.add("work-time-dashboard");
  if (items === null) { root.createEl("p", { text: `${monthlyNote ? month : "今月"}のMonthly Noteが見つかりません．` }); return; }
  const rows = rowsForMonth(items, month);
  const total = totalMinutes(rows);
  const prefix = monthlyNote ? "" : "今月の";
  root.createEl("p", { text: `${prefix}勤務日数: ${rows.length}日` });
  root.createEl("p", { text: `${prefix}合計勤務時間: ${formatDuration(total)}` });
  if (!monthlyNote) return;
  const workplaces = workplaceTotalsForMonth(items, month);
  if (workplaces.length === 0) return;
  root.createEl("h4", { text: "勤務先別の勤務時間" });
  const table = root.createEl("table", { cls: "work-time-table" });
  const head = table.createEl("thead").createEl("tr");
  head.createEl("th", { text: "勤務先" });
  head.createEl("th", { text: "勤務日数" });
  head.createEl("th", { text: "勤務時間" });
  const body = table.createEl("tbody");
  for (const w of workplaces) {
    const tr = body.createEl("tr");
    tr.createEl("td", { text: w.workplace });
    tr.createEl("td", { text: `${w.days}日` });
    tr.createEl("td", { text: formatDuration(w.minutes) });
  }
}
