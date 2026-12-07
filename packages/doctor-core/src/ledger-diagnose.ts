// Read-only checks of the household-ledger and work lines in the Monthly Notes (`01-MonthlyNote/**/YYYY-MM.md`).
// A line that the views cannot count correctly is reported with its line number, so it can be fixed by hand.
import { normalizeAmount, parseInlineFields } from "../../shared/src/ledger-aggregate";
import { isRealDate } from "../../shared/src/work";
import type { Issue } from "./types";

export interface LedgerLists { expense_categories: string[]; payment_methods: string[]; income_categories: string[] }

export interface LedgerSource {
  /** Every Markdown file path under `01-MonthlyNote/`. */
  monthlyNotePaths(): string[];
  read(path: string): Promise<string>;
  /** The user's lists. Null when the settings file does not exist: category / payment names are then not checked. */
  lists: LedgerLists | null;
}

const issue = (severity: Issue["severity"], path: string, field: string, message: string): Issue => ({ severity, path, field, message });

export async function diagnoseLedger(source: LedgerSource): Promise<{ issues: Issue[]; lines: number }> {
  const issues: Issue[] = [];
  let lines = 0;

  for (const path of source.monthlyNotePaths()) {
    const basename = path.split("/").pop()?.replace(/\.md$/, "") ?? "";
    if (!/^\d{4}-\d{2}$/.test(basename)) continue;
    const month = basename;
    const seenKeys = new Map<string, number>();
    let fence: string | null = null;

    const text = await source.read(path);
    const all = text.split(/\r?\n/);
    for (let index = 0; index < all.length; index += 1) {
      const line = all[index];
      const n = index + 1;
      const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line);
      if (fenceMatch) { if (fence === null) fence = fenceMatch[1][0]; else if (fenceMatch[1][0] === fence) fence = null; continue; }
      if (fence !== null || !/^\s*(?:[-*+]|\d+[.)])\s+/.test(line)) continue;
      const f = parseInlineFields(line);
      const where = `家計簿 ${n}行目`;

      const isMoney = "expense" in f || "income" in f;
      const isWork = "work_min" in f || "workplace" in f;
      if (!isMoney && !isWork) continue;
      lines += 1;

      if (!("date" in f) || f.date === "") {
        issues.push(issue("warning", path, "date", `${where}: 日付がありません（日別の集計に出ません）。`));
      } else if (!isRealDate(f.date)) {
        issues.push(issue("error", path, "date", `${where}: 日付が実在する YYYY-MM-DD ではありません: ${f.date}`));
      } else if (!f.date.startsWith(month + "-")) {
        issues.push(issue("warning", path, "date", `${where}: 日付 ${f.date} が、このノートの月（${month}）と違います（月の集計では、このノートの行として数えられます）。`));
      }

      if (isMoney) {
        for (const kind of ["expense", "income"] as const) {
          if (!(kind in f)) continue;
          const amount = normalizeAmount(f[kind]);
          if (amount === null || amount <= 0) {
            issues.push(issue("error", path, kind, `${where}: ${kind === "expense" ? "支出" : "収入"}の金額が正の数ではありません（集計に入りません）: ${f[kind]}`));
          }
        }
        if ("expense" in f && "income" in f) issues.push(issue("warning", path, "expense", `${where}: 1 行に支出と収入の両方があります。`));
        const kindName = "expense" in f ? "expense" : "income";
        const list = kindName === "expense" ? source.lists?.expense_categories : source.lists?.income_categories;
        if (!f.cat) issues.push(issue("warning", path, "cat", `${where}: カテゴリがありません（「未分類」として集計されます）。`));
        else if (list && !list.includes(f.cat)) issues.push(issue("warning", path, "cat", `${where}: カテゴリ「${f.cat}」は、設定に登録されていません。`));
        if (f.pay && source.lists && !source.lists.payment_methods.includes(f.pay)) {
          issues.push(issue("warning", path, "pay", `${where}: 決済手段「${f.pay}」は、設定に登録されていません。`));
        }
        if (f.subscription_key) {
          const first = seenKeys.get(f.subscription_key);
          if (first !== undefined) issues.push(issue("error", path, "subscription_key", `${where}: subscription_key「${f.subscription_key}」が ${first} 行目と重複しています（二重に計上されています）。`));
          else seenKeys.set(f.subscription_key, n);
        }
      }

      if (isWork) {
        const minutes = Number(f.work_min);
        if (!("work_min" in f) || !Number.isInteger(minutes) || minutes <= 0) {
          issues.push(issue("error", path, "work_min", `${where}: 勤務時間（work_min）が正の整数ではありません（集計に入りません）: ${f.work_min ?? "(なし)"}`));
        }
        if (!f.workplace) issues.push(issue("warning", path, "workplace", `${where}: 勤務先がありません（「未指定」として集計されます）。`));
      }
    }
  }
  return { issues, lines };
}
