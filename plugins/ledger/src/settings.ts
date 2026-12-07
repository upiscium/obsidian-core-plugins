import { type App, Notice, Plugin, PluginSettingTab, Setting } from "obsidian";
import {
  type LedgerSettings, SETTINGS_PATH, defaultSettings, readSettings, saveSettings, sanitizeSettings
} from "../../../packages/shared/src/ledger-settings";
import type { RegistryVault } from "../../../packages/shared/src/workplace-registry";

/** Per-device data: what was used last (to preselect it). The ledger settings themselves live in the Vault. */
export interface LedgerData {
  last: { workplace: string | null; expenseCategory: string | null; payment: string | null; incomeCategory: string | null };
  /** Lists from earlier versions (device-local). Only used as the starting point until the Vault file exists. */
  lists?: { expenseCategories?: string[]; payments?: string[]; incomeCategories?: string[] };
}

export const defaultData = (): LedgerData => ({ last: { workplace: null, expenseCategory: null, payment: null, incomeCategory: null } });

export function normalizeData(raw: Partial<LedgerData> | null | undefined): LedgerData {
  return { last: { ...defaultData().last, ...raw?.last }, lists: raw?.lists };
}

interface Host extends Plugin { data: LedgerData }

/** Reads the Vault settings; absent file -> defaults (seeded from the lists an earlier version kept on this device). */
export async function loadLedgerSettings(vault: RegistryVault, data: LedgerData): Promise<{ settings: LedgerSettings; exists: boolean; error: string | null }> {
  try {
    const { settings, exists } = await readSettings(vault);
    if (exists) return { settings, exists, error: null };
    const l = data.lists;
    return { settings: l ? sanitizeSettings({ expense_categories: l.expenseCategories, payment_methods: l.payments, income_categories: l.incomeCategories }) : settings, exists, error: null };
  } catch (error) {
    return { settings: defaultSettings(), exists: true, error: String((error as Error)?.message ?? error) };
  }
}

/** Edits `96-Global/02-ledger/settings.json` (shared by every device that syncs the Vault). */
export class LedgerSettingsTab extends PluginSettingTab {
  constructor(app: App, private host: Host) { super(app, host); }

  display() { void this.render(); }

  private async render() {
    const { containerEl } = this;
    containerEl.empty();
    const vault = this.app.vault as unknown as RegistryVault;
    const loaded = await loadLedgerSettings(vault, this.host.data);
    containerEl.createEl("p", { text: `家計簿の設定は、Vault の ${SETTINGS_PATH} に保存されます（同期される全ての端末で共通）。ノートに書き込まれる行の形式は変わりません。` });
    if (loaded.error) {
      containerEl.createEl("p", { text: `${loaded.error} ファイルを確認してください。壊れたファイルは、上書きしません。` }).style.color = "var(--text-error)";
      return;
    }
    if (!loaded.exists) containerEl.createEl("p", { text: "設定ファイルはまだありません。「保存」で作成します（いまの値は初期値です）。" }).style.opacity = "0.7";

    const draft: Record<string, unknown> = { ...loaded.settings };
    const list = (name: string, key: keyof LedgerSettings) => new Setting(containerEl).setName(name).setDesc("1 行に 1 つ")
      .addTextArea(t => { t.inputEl.rows = 7; t.setValue((loaded.settings[key] as string[]).join("\n")).onChange(v => { draft[key] = v.split("\n"); }); });
    const num = (name: string, desc: string, key: keyof LedgerSettings) => new Setting(containerEl).setName(name).setDesc(desc)
      .addText(t => { t.inputEl.inputMode = "numeric"; t.setValue(String(loaded.settings[key])).onChange(v => { draft[key] = v; }); });

    num("月の予算（円）", "今月の支出がこれを超えると「予算超過」、この金額に近づくと「予算上限警告」を表示します。", "monthly_budget");
    num("警告の余裕（円）", "予算からこの金額以内に近づいたら警告します。", "danger_margin");
    num("初期残高（円）", "最初の Monthly Note より前の残高。", "initial_balance");
    list("支出のカテゴリ", "expense_categories");
    list("決済手段", "payment_methods");
    list("収入のカテゴリ", "income_categories");

    new Setting(containerEl).addButton(b => b.setButtonText("保存").setCta().onClick(async () => {
      const next = sanitizeSettings(draft, loaded.settings);
      try {
        await saveSettings(vault, next);
        new Notice("家計簿の設定を保存しました。");
        await this.render();
      } catch {
        new Notice("家計簿の設定を保存できませんでした。" + SETTINGS_PATH + " を確認してください。");
      }
    }));
  }
}
