// The other household views: one day's expenses, expenses per day of a month, and the Dashboard card row.
// Built to produce the same element tree (classes, texts) as the Dataview views they replace.
import {
  type MonthEntry, balanceClass, dayExpenses, formatYen, perDayExpenses, summarize
} from "../../../packages/shared/src/ledger-aggregate";
import type { LedgerItem } from "../../../packages/shared/src/ledger-aggregate";
import type { LedgerSettings } from "../../../packages/shared/src/ledger-settings";
import { type ElLike, breakdown } from "./summary-view";

export interface ViewDeps {
  /** The month's list items, or null when there is no Monthly Note for it. */
  monthItems(month: string): Promise<LedgerItem[] | null>;
  loadMonths(): Promise<MonthEntry[]>;
  settings(): Promise<LedgerSettings>;
}

export async function renderDaily(parent: ElLike, deps: ViewDeps, date: string): Promise<void> {
  const root = parent.createEl("div", { cls: "daily-expense-summary-lite" });
  const data = dayExpenses(await deps.monthItems(date.slice(0, 7)), date);
  root.createEl("h3", { text: `${date} の出費` });
  if (!data.pageExists) {
    root.createEl("p", { text: `⚠️ 対応するMonthly Noteが見つかりません．` });
  } else {
    breakdown(root, "出費内訳", data.rows, data.total, "この日の出費記録はありません．", "household-expense");
  }
}

export async function renderPerDay(parent: ElLike, deps: ViewDeps, month: string): Promise<void> {
  const root = parent.createEl("div", { cls: "household-stacked-section household-expense" });
  const data = perDayExpenses(await deps.monthItems(month), month);
  root.createEl("h4", { text: `${data.targetMonth} 日別出費` });
  if (!data.pageExists) { root.createEl("p", { cls: "household-stacked-empty", text: "対象のMonthly Noteが見つかりません．" }); return; }
  if (data.days.length === 0 || data.monthTotal <= 0) { root.createEl("p", { cls: "household-stacked-empty", text: "この月の出費記録はありません．" }); return; }

  const list = root.createEl("div", { cls: "household-per-day-list" });
  for (const day of data.days) {
    const item = list.createEl("div", { cls: "household-per-day-item" });
    const header = item.createEl("div", { cls: "household-per-day-header" });
    header.createEl("span", { cls: "household-per-day-date", text: day.date });
    header.createEl("span", { cls: "household-per-day-total", text: `${formatYen(day.total)} / 月合計の ${((day.total / data.monthTotal) * 100).toFixed(1)}%` });
    const track = item.createEl("div", { cls: "household-per-day-bar-track" });
    const barWidth = data.maxDailyTotal > 0 ? (day.total / data.maxDailyTotal) * 100 : 0;
    const bar = track.createEl("div", { cls: "household-per-day-bar", attr: { style: `width: ${barWidth.toFixed(3)}%;` } });
    for (const row of day.rows) {
      const percent = row.ratio * 100;
      const segment = bar.createEl("div", { cls: "household-stacked-segment", attr: {
        style: `width: ${percent.toFixed(3)}%;`, title: `${day.date} ${row.cat}: ${formatYen(row.sum)} / ${percent.toFixed(1)}%` } });
      if (percent >= 12) segment.createEl("span", { cls: "household-stacked-segment-label", text: `${percent.toFixed(0)}%` });
    }
    const amounts = item.createEl("div", { cls: "household-per-day-amount-list" });
    for (const row of day.rows) {
      amounts.createEl("span", { cls: "household-per-day-amount-item", text: `${row.cat}: ${formatYen(row.sum)} (${(row.ratio * 100).toFixed(1)}%)` });
    }
  }
  root.createEl("p", { cls: "household-stacked-total", text: `月合計: ${formatYen(data.monthTotal)}` });
}

/** The four-card row of the Dashboard (this month's income / expenses / balance and month-end balance). */
export async function renderDashboard(parent: ElLike, deps: ViewDeps, month: string): Promise<void> {
  const [months, settings] = await Promise.all([deps.loadMonths(), deps.settings()]);
  const data = summarize(months, month, settings.initial_balance);
  const root = parent.createEl("div", { cls: "household-dashboard-lite" });
  const summary = root.createEl("div", { cls: "household-summary household-summary-extended" });
  const card = (label: string, value: number, cls: string) => {
    const item = summary.createEl("div", { cls: `household-summary-card ${cls}` });
    item.createEl("div", { cls: "household-summary-label", text: label });
    item.createEl("div", { cls: "household-summary-value", text: formatYen(value) });
  };
  card("今月収入", data.incomeTotal, "household-income");
  card("今月支出", data.expenseTotal, "household-expense");
  card("今月収支", data.monthlyBalance, balanceClass(data.monthlyBalance));
  card("月末残高", data.monthEndBalance, balanceClass(data.monthEndBalance));
  if (!data.pageExists) root.createEl("p", { cls: "household-summary-sub", text: `${month} のMonthly Noteはまだありません。` });
}
