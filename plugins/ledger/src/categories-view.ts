// Category detail: per-category totals and the list of records, with a category filter (expenses)
// or the share of each category (income). Ports of categorized_expense_visualiser.js and
// categorized_income_visualiser.js; the expense view builds the same element tree.
import { type DetailItem, detailItems, groupByCategory, yenText } from "../../../packages/shared/src/ledger-aggregate";
import type { LedgerItem } from "../../../packages/shared/src/ledger-aggregate";

export interface Node {
  createEl(tag: string, options?: { cls?: string; text?: string; value?: string; attr?: Record<string, string> }): Node;
  empty(): void;
  value?: string;
  addEventListener?(type: string, listener: () => void): void;
}

function table(parent: Node, headers: string[], rows: Array<Array<string | number>>): void {
  const t = parent.createEl("table");
  const headerRow = t.createEl("thead").createEl("tr");
  for (const header of headers) headerRow.createEl("th", { text: header });
  const body = t.createEl("tbody");
  for (const row of rows) {
    const tr = body.createEl("tr");
    for (const cell of row) tr.createEl("td", { text: String(cell) });
  }
}

export function renderExpenseDetail(root: Node, items: LedgerItem[]): void {
  const expenses = detailItems(items, "expense");
  if (expenses.length === 0) { root.createEl("p", { text: "今月の支出データはまだありません。" }); return; }

  const categories = [...new Set(expenses.map(item => item.cat))].sort((a, b) => a.localeCompare(b, "ja"));
  const control = root.createEl("div", { cls: "monthly-expense-filter-control" });
  control.createEl("span", { text: "表示する種別: " });
  const select = control.createEl("select");
  select.createEl("option", { text: "すべて", value: "__ALL__" });
  for (const cat of categories) select.createEl("option", { text: cat, value: cat });
  const result = root.createEl("div", { cls: "monthly-expense-filter-result" });

  const render = (selected: string) => {
    result.empty();
    const filtered: DetailItem[] = selected === "__ALL__" ? expenses : expenses.filter(item => item.cat === selected);
    const total = filtered.reduce((sum, item) => sum + item.amount, 0);
    result.createEl("p", { text: `表示中の合計: ${yenText(total)}` });
    table(result, ["種別", "件数", "合計"], groupByCategory(filtered).map(g => [g.cat, g.count, yenText(g.total)]));
    result.createEl("h3", { text: "明細" });
    table(result, ["日付", "種別", "金額", "メモ"],
      [...filtered].sort((a, b) => a.date.localeCompare(b.date)).map(item => [item.date, item.cat, yenText(item.amount), item.memo]));
  };
  select.addEventListener?.("change", () => render(select.value ?? "__ALL__"));
  render("__ALL__");
}

export function renderIncomeDetail(root: Node, items: LedgerItem[]): void {
  const incomes = detailItems(items, "income");
  if (incomes.length === 0) { root.createEl("p", { text: "今月の収入データはまだありません。" }); return; }
  const total = incomes.reduce((sum, item) => sum + item.amount, 0);
  const p = root.createEl("p");
  p.createEl("strong", { text: "収入合計:" });
  p.createEl("span", { text: ` ${yenText(total)}` });
  table(root, ["種別", "件数", "合計", "割合"], groupByCategory(incomes).map(g => [g.cat, g.count, yenText(g.total), `${((g.total / total) * 100).toFixed(1)}%`]));
  root.createEl("h3", { text: "収入明細" });
  table(root, ["日付", "種別", "金額", "メモ"], [...incomes].sort((a, b) => a.date.localeCompare(b.date)).map(item => [item.date, item.cat, yenText(item.amount), item.memo]));
}
