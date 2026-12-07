// Monthly household summary: totals, budget status, balances and category breakdown.
// Uses the same CSS classes as the Dataview view it replaces (`household-*`), so the Vault's styles apply.
import {
  type MonthEntry, type MonthSummary, type Row, balanceClass, expenseStatus, formatYen, shiftMonth, summarize
} from "../../../packages/shared/src/ledger-aggregate";
import type { LedgerSettings } from "../../../packages/shared/src/ledger-settings";

export interface ElLike {
  createEl(tag: string, options?: { cls?: string; text?: string; attr?: Record<string, string> }): ElLike;
  empty(): void;
  onclick: ((event?: unknown) => unknown) | null;
}

export interface SummaryDeps {
  loadMonths(): Promise<MonthEntry[]>;
  settings(): Promise<LedgerSettings>;
  openMonthlyNote(month: string): Promise<void>;
  today(): string; // YYYY-MM-DD
}

export async function renderSummary(root: ElLike, deps: SummaryDeps, month: string): Promise<void> {
  const [months, settings] = await Promise.all([deps.loadMonths(), deps.settings()]);
  draw(root, deps, months, settings, month);
}

function draw(root: ElLike, deps: SummaryDeps, months: MonthEntry[], settings: LedgerSettings, month: string): void {
  root.empty();
  const prev = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);
  const data = summarize(months, month, settings.initial_balance);

  const nav = root.createEl("div", { cls: "household-nav" });
  nav.createEl("button", { text: `◀ ${prev}`, cls: "oc-button" }).onclick = () => draw(root, deps, months, settings, prev);
  const center = nav.createEl("div", { cls: "household-nav-center" });
  center.createEl("strong", { text: month });
  center.createEl("button", { text: "Monthly Noteを開く", cls: "household-open-note-button oc-button oc-button--primary" }).onclick =
    async () => { await deps.openMonthlyNote(month); };
  nav.createEl("button", { text: `${next} ▶`, cls: "oc-button" }).onclick = () => draw(root, deps, months, settings, next);

  root.createEl("h3", { text: `${month} の家計簿` });

  if (!data.pageExists) {
    root.createEl("p", { text: `⚠️ 対象のMonthly Note (01-MonthlyNote/${month.slice(0, 4)}/${month}) が見つかりません．` });
    return;
  }

  const status = expenseStatus(data.expenseTotal, settings.monthly_budget, settings.danger_margin);
  const summary = root.createEl("div", { cls: "household-summary household-summary-extended" });
  card(summary, "今月収入", data.incomeTotal, "household-income");
  card(summary, "今月出費", data.expenseTotal, status.cls, status.label);
  card(summary, "今月収支", data.monthlyBalance, balanceClass(data.monthlyBalance), data.monthlyBalance >= 0 ? "黒字" : "赤字");
  card(summary, "前月繰越", data.carryover, balanceClass(data.carryover), "過去月から自動計算");
  card(summary, "月末残高", data.monthEndBalance, balanceClass(data.monthEndBalance), "前月繰越 + 今月収支");
  card(summary, "全期間残高", data.allTimeBalance, balanceClass(data.allTimeBalance), `${data.allTimeMonthCount}か月分`);

  if (data.incomeRows.length === 0 && data.expenseRows.length === 0) {
    root.createEl("p", { text: `ℹ️ ${month} の収入・出費記録はありません．` });
    return;
  }
  breakdown(root, "収入カテゴリ", data.incomeRows, data.incomeTotal, "今月の収入記録はありません．", "household-income");
  breakdown(root, "出費カテゴリ", data.expenseRows, data.expenseTotal, "今月の出費記録はありません．", "household-expense");
}

export const monthlyPath = (month: string) => `01-MonthlyNote/${month.slice(0, 4)}/${month}.md`;

function card(parent: ElLike, label: string, value: number, cls: string, sub = ""): void {
  const el = parent.createEl("div", { cls: `household-summary-card ${cls}` });
  el.createEl("div", { cls: "household-summary-label", text: label });
  el.createEl("div", { cls: "household-summary-value", text: formatYen(value) });
  if (sub) el.createEl("div", { cls: "household-summary-sub", text: sub });
}

export function breakdown(parent: ElLike, title: string, rows: Row[], total: number, empty: string, kindClass: string): void {
  const section = parent.createEl("div", { cls: `household-stacked-section ${kindClass}` });
  section.createEl("h4", { text: title });
  if (!rows || rows.length === 0 || total <= 0) {
    section.createEl("p", { cls: "household-stacked-empty", text: empty });
    return;
  }
  const bar = section.createEl("div", { cls: "household-stacked-bar-track" }).createEl("div", { cls: "household-stacked-bar" });
  for (const row of rows) {
    const percent = row.ratio * 100;
    const segment = bar.createEl("div", { cls: "household-stacked-segment", attr: {
      style: `width: ${percent.toFixed(3)}%;`, title: `${row.cat}: ${formatYen(row.sum)} / ${percent.toFixed(1)}%` } });
    if (percent >= 7) segment.createEl("span", { cls: "household-stacked-segment-label", text: `${percent.toFixed(0)}%` });
  }
  const list = section.createEl("div", { cls: "household-stacked-list" });
  for (const row of rows) {
    const line = list.createEl("div", { cls: "household-stacked-list-row" });
    line.createEl("span", { cls: "household-stacked-list-cat", text: row.cat });
    line.createEl("span", { cls: "household-stacked-list-amount", text: formatYen(row.sum) });
    line.createEl("span", { cls: "household-stacked-list-ratio", text: `${(row.ratio * 100).toFixed(1)}%` });
  }
  section.createEl("p", { cls: "household-stacked-total", text: `合計: ${formatYen(total)}` });
}

export type { MonthSummary };
