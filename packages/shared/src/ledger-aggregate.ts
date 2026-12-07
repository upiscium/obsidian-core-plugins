// Monthly household-ledger aggregation, working directly on the Monthly Note text (no Dataview).
// Totals and category rows follow ObsidianCore `finance_view_utils.js` (`aggregatePage` / `summarizeMonth`);
// the carry-over / month-end / all-time balances follow `budget_visualiser.js`. Parity-tested against both.

export interface LedgerItem { fields: Record<string, string> }

/** `[key:: value]` pairs of one line (the format the entry forms and QuickAdd write). */
export function parseInlineFields(line: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const match of line.matchAll(/\[([A-Za-z_][\w-]*)::\s*([^\]]*?)\s*\]/g)) fields[match[1]] = match[2];
  return fields;
}

/** All list items of a note that carry inline fields (like Dataview's `file.lists`; code blocks are skipped). */
export function listItems(content: string): LedgerItem[] {
  const items: LedgerItem[] = [];
  let fence: string | null = null;
  for (const line of String(content ?? "").split(/\r?\n/)) {
    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      if (fence === null) fence = fenceMatch[1][0]; else if (fenceMatch[1][0] === fence) fence = null;
      continue;
    }
    if (fence !== null) continue;
    if (!/^\s*(?:[-*+]|\d+[.)])\s+/.test(line)) continue;
    const fields = parseInlineFields(line);
    if (Object.keys(fields).length > 0) items.push({ fields });
  }
  return items;
}

export function normalizeAmount(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;
  const amount = Number(String(value).replace(/[,\s円¥]/g, ""));
  return Number.isFinite(amount) ? amount : null;
}

export interface Row { cat: string; sum: number; ratio: number }
export interface Aggregate { incomeTotal: number; expenseTotal: number; incomeRows: Row[]; expenseRows: Row[] }

function addCategoryTotal(totals: Record<string, number>, category: unknown, amount: number) {
  const key = category ? String(category) : "未分類";
  totals[key] = (totals[key] || 0) + amount;
}
function toRows(totals: Record<string, number>, total: number): Row[] {
  return Object.entries(totals).map(([cat, sum]) => ({ cat, sum, ratio: total > 0 ? sum / total : 0 })).sort((a, b) => b.sum - a.sum);
}

export function aggregate(items: LedgerItem[]): Aggregate {
  const result: Aggregate = { incomeTotal: 0, expenseTotal: 0, incomeRows: [], expenseRows: [] };
  const incomeTotals: Record<string, number> = Object.create(null);
  const expenseTotals: Record<string, number> = Object.create(null);
  for (const { fields } of items) {
    const income = normalizeAmount(fields.income);
    if (income !== null && income > 0) { result.incomeTotal += income; addCategoryTotal(incomeTotals, fields.cat, income); }
    const expense = normalizeAmount(fields.expense);
    if (expense !== null && expense > 0) { result.expenseTotal += expense; addCategoryTotal(expenseTotals, fields.cat, expense); }
  }
  result.incomeRows = toRows(incomeTotals, result.incomeTotal);
  result.expenseRows = toRows(expenseTotals, result.expenseTotal);
  return result;
}

export interface MonthEntry { month: string; aggregate: Aggregate }

export interface MonthSummary {
  targetMonth: string; pageExists: boolean;
  incomeTotal: number; expenseTotal: number; monthlyBalance: number;
  incomeRows: Row[]; expenseRows: Row[];
  carryover: number; monthEndBalance: number;
  allTimeBalance: number; allTimeMonthCount: number;
}

/** `months` = every Monthly Note that exists (one entry per `YYYY-MM`). */
export function summarize(months: MonthEntry[], targetMonth: string, initialBalance: number): MonthSummary {
  if (!/^\d{4}-\d{2}$/.test(String(targetMonth ?? ""))) throw new Error("targetMonth must be YYYY-MM");
  const initial = Number(initialBalance) || 0;
  const target = months.find(m => m.month === targetMonth);
  const incomeTotal = target?.aggregate.incomeTotal ?? 0;
  const expenseTotal = target?.aggregate.expenseTotal ?? 0;

  let carryIncome = 0, carryExpense = 0, allIncome = 0, allExpense = 0, allCount = 0;
  for (const { month, aggregate: a } of months) {
    allIncome += a.incomeTotal; allExpense += a.expenseTotal; allCount += 1;
    if (month < targetMonth) { carryIncome += a.incomeTotal; carryExpense += a.expenseTotal; }
  }
  const carryover = initial + carryIncome - carryExpense;
  const monthlyBalance = incomeTotal - expenseTotal;
  return {
    targetMonth, pageExists: Boolean(target),
    incomeTotal, expenseTotal, monthlyBalance,
    incomeRows: target?.aggregate.incomeRows ?? [], expenseRows: target?.aggregate.expenseRows ?? [],
    carryover, monthEndBalance: carryover + monthlyBalance,
    allTimeBalance: initial + allIncome - allExpense, allTimeMonthCount: allCount
  };
}

export type ExpenseStatus = { cls: "household-normal" | "household-warning" | "household-danger"; label: string };

/**
 * Over the monthly limit: danger. Within `margin` yen of the limit: warning.
 * (The Dataview view compared with `limit - margin` first and with `limit` second, so its warning branch
 * could never run; this is the behavior its labels describe.)
 */
export function expenseStatus(expenseTotal: number, monthlyBudget: number, dangerMargin: number): ExpenseStatus {
  if (expenseTotal > monthlyBudget) return { cls: "household-danger", label: "🚨 予算超過" };
  if (expenseTotal > monthlyBudget - dangerMargin) return { cls: "household-warning", label: "⚠️ 予算上限警告" };
  return { cls: "household-normal", label: "" };
}

export const balanceClass = (value: number) => value < 0 ? "household-danger" : value === 0 ? "household-warning" : "household-income";

export function formatYen(value: unknown): string {
  const amount = Number(value);
  const sign = amount < 0 ? "-" : "";
  return `${sign}¥${Math.abs(amount).toLocaleString()}`;
}

export function shiftMonth(month: string, diff: number): string {
  const [y, m] = month.split("-").map(Number);
  const index = y * 12 + (m - 1) + diff;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`.replace(/^(\d+)-/, (_, year) => `${String(year).padStart(4, "0")}-`);
}
