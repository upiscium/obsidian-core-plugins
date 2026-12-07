// "Add Expense" / "Add Income": append one record line to the Monthly Note (same lines as the user's
// QuickAdd Capture choices, same validation as add_expense.js / add_income.js).
import {
  EXPENSE_HEADING, INCOME_HEADING, appendUnderHeading, buildExpenseRecord, buildIncomeRecord, inlineValue, isRealDate, monthlyNotePath, parseAmount
} from "../../../packages/shared/src/ledger";
import type { RegFile } from "../../../packages/shared/src/workplace-registry";

export interface Deps {
  vault: { getFileByPath(path: string): RegFile | null; process(file: RegFile, update: (source: string) => string): Promise<unknown> };
  notify(message: string): void;
}

export type EntryInput =
  | { kind: "expense"; date: string; defaultDate?: string; cat: string; pay: string; amount: string; memo: string }
  | { kind: "income"; date: string; defaultDate?: string; cat: string; amount: string; memo: string };

export type Result =
  | { status: "recorded"; line: string; targetPath: string }
  | { status: "rejected"; reason: string };

const rejected = (deps: Deps, reason: string, message: string): Result => { deps.notify(message); return { status: "rejected", reason }; };

/** Builds the record line (or says why not) without touching the Vault. */
export function prepare(input: EntryInput): { ok: true; line: string; targetPath: string; heading: string; date: string }
  | { ok: false; reason: string; message: string } {
  const date = String(input.date ?? "").trim() || String(input.defaultDate ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, reason: "invalid-date", message: "日付は YYYY-MM-DD 形式で入力してください。" };
  if (!isRealDate(date)) return { ok: false, reason: "invalid-date", message: "存在しない日付です。" };
  if (!input.cat) return { ok: false, reason: "no-category", message: "カテゴリを選んでください。" };
  if (input.kind === "expense" && !input.pay) return { ok: false, reason: "no-payment", message: "決済手段を選んでください。" };
  if (!input.amount) return { ok: false, reason: "no-amount", message: "金額を入力してください。" };
  const amount = parseAmount(input.amount);
  if (amount === null) return { ok: false, reason: "invalid-amount", message: "金額が不正です。数字だけで入力してください。" };
  const memo = inlineValue(input.memo);
  const targetPath = monthlyNotePath(date);
  return input.kind === "expense"
    ? { ok: true, date, targetPath, heading: EXPENSE_HEADING, line: buildExpenseRecord({ date, cat: input.cat, pay: input.pay, amount: String(amount), memo }) }
    : { ok: true, date, targetPath, heading: INCOME_HEADING, line: buildIncomeRecord({ date, cat: input.cat, amount: String(amount), memo }) };
}

export async function recordEntry(deps: Deps, input: EntryInput): Promise<Result> {
  const plan = prepare(input);
  if (!plan.ok) return rejected(deps, plan.reason, plan.message);
  const file = deps.vault.getFileByPath(plan.targetPath);
  if (!file) return rejected(deps, "no-monthly-note", `対象のMonthly Noteが見つかりません:\n${plan.targetPath}`);
  try {
    // `vault.process` serializes writes on this client; it is not a lock across synchronized devices.
    await deps.vault.process(file, current => appendUnderHeading(current, plan.heading, plan.line));
  } catch {
    return rejected(deps, "write-failed", "記録できませんでした。");
  }
  deps.notify(input.kind === "expense" ? `支出を記録しました: ${plan.date} / ${input.cat} / ${parseAmount(input.amount)}円` : `収入を記録しました: ${plan.date} / ${input.cat} / ${parseAmount(input.amount)}円`);
  return { status: "recorded", line: plan.line, targetPath: plan.targetPath };
}
