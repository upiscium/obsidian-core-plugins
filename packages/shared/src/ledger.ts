// Household-ledger records in the Monthly Note: expense and income lines.
// Line formats come from the user's QuickAdd Capture choices (`add-expense` / `add-income`),
// validation from ObsidianCore `add_expense.js` / `add_income.js`. Parity-tested against both.
import { MONTHLY_FOLDER, isRealDate } from "./work";

export const EXPENSE_HEADING = "# 今月の支出";
export const INCOME_HEADING = "# 今月の収入";

export const DEFAULT_EXPENSE_CATEGORIES = ["食費", "日用品", "交通", "学業", "書籍", "研究", "開発", "サーバ", "ガジェット", "サブスク", "医療", "衣服", "交際", "娯楽", "固定費", "その他"];
export const DEFAULT_PAYMENTS = ["現金", "クレカ", "PayPay", "Suica", "銀行", "その他"];
export const DEFAULT_INCOME_CATEGORIES = ["アルバイト", "奨学金", "仕送り", "臨時収入", "返金", "売却", "ポイント", "その他"];

/** Same parsing as the legacy scripts: `,`, whitespace, `円` and `¥` are ignored; must be a positive finite number. */
export function parseAmount(raw: unknown): number | null {
  if (!raw) return null;
  const amount = Number(String(raw).replace(/[,\s円¥]/g, ""));
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

/** A value inside `[key:: value]` cannot contain brackets or line breaks without corrupting the line. */
export function inlineValue(value: unknown): string {
  return String(value ?? "").replace(/\r?\n|\r/g, " ").replace(/\[/g, "［").replace(/\]/g, "］").trim();
}

export function buildExpenseRecord(a: { date: string; cat: string; pay: string; amount: number | string; memo: string }): string {
  return `- [date:: ${a.date}] [cat:: ${a.cat}] [pay:: ${a.pay}] [expense:: ${a.amount}] [memo:: ${a.memo}]`;
}
export function buildIncomeRecord(a: { date: string; cat: string; amount: number | string; memo: string }): string {
  return `- [date:: ${a.date}] [cat:: ${a.cat}] [income:: ${a.amount}] [memo:: ${a.memo}]`;
}

/** Appends `record` at the end of the section under `heading` (before trailing blank lines), or adds the heading at the end. */
export function appendUnderHeading(content: unknown, heading: string, record: string): string {
  const source = String(content ?? "");
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/);
  const headingIndex = lines.findIndex(line => line.trim() === heading);

  if (headingIndex < 0) {
    const trimmedEnd = source.replace(/[\r\n]+$/, "");
    return `${trimmedEnd}${trimmedEnd ? eol + eol : ""}${heading}${eol}${record}${eol}`;
  }
  let sectionEnd = headingIndex + 1;
  while (sectionEnd < lines.length && !/^#{1,6}\s+/.test(lines[sectionEnd])) sectionEnd += 1;
  let insertAt = sectionEnd;
  while (insertAt > headingIndex + 1 && lines[insertAt - 1].trim() === "") insertAt -= 1;
  lines.splice(insertAt, 0, record);
  return lines.join(eol);
}

export const monthlyNotePath = (date: string) => `${MONTHLY_FOLDER}/${date.slice(0, 4)}/${date.slice(0, 7)}.md`;
export { isRealDate };
