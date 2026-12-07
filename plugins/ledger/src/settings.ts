import { type App, Plugin, PluginSettingTab, Setting } from "obsidian";
import { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES, DEFAULT_PAYMENTS, inlineValue } from "../../../packages/shared/src/ledger";

export interface LedgerData {
  lists: { expenseCategories: string[]; payments: string[]; incomeCategories: string[] };
  last: { workplace: string | null; expenseCategory: string | null; payment: string | null; incomeCategory: string | null };
}

export const defaultData = (): LedgerData => ({
  lists: { expenseCategories: [...DEFAULT_EXPENSE_CATEGORIES], payments: [...DEFAULT_PAYMENTS], incomeCategories: [...DEFAULT_INCOME_CATEGORIES] },
  last: { workplace: null, expenseCategory: null, payment: null, incomeCategory: null }
});

const cleanList = (value: unknown, fallback: string[]): string[] => {
  const list = Array.isArray(value) ? value.map(item => inlineValue(item)).filter(Boolean) : [];
  return list.length > 0 ? [...new Set(list)] : [...fallback];
};

export function normalizeData(raw: Partial<LedgerData> | null | undefined): LedgerData {
  const base = defaultData();
  return {
    lists: {
      expenseCategories: cleanList(raw?.lists?.expenseCategories, base.lists.expenseCategories),
      payments: cleanList(raw?.lists?.payments, base.lists.payments),
      incomeCategories: cleanList(raw?.lists?.incomeCategories, base.lists.incomeCategories)
    },
    last: { ...base.last, ...raw?.last }
  };
}

interface Host extends Plugin { data: LedgerData; saveAll(): Promise<void> }

/** Categories and payment methods used by the entry forms (kept in the plugin's own data, not in the Vault). */
export class LedgerSettings extends PluginSettingTab {
  constructor(app: App, private host: Host) { super(app, host); }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("p", { text: "入力フォームの選択肢です。1 行に 1 つ。空にすると初期値に戻ります。ノートに書き込まれる行の形式は変わりません。" });
    const field = (name: string, key: keyof LedgerData["lists"], fallback: string[]) =>
      new Setting(containerEl).setName(name).addTextArea(t => {
        t.inputEl.rows = 8;
        t.setValue(this.host.data.lists[key].join("\n")).onChange(async value => {
          this.host.data.lists[key] = cleanList(value.split("\n"), fallback);
          await this.host.saveAll();
        });
      });
    field("支出のカテゴリ", "expenseCategories", DEFAULT_EXPENSE_CATEGORIES);
    field("決済手段", "payments", DEFAULT_PAYMENTS);
    field("収入のカテゴリ", "incomeCategories", DEFAULT_INCOME_CATEGORIES);
  }
}
