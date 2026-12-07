import { Notice, Plugin, type TFile } from "obsidian";
import { EntryModal } from "./entry-modal";
import { ManageWorkplacesModal } from "./manage-modal";
import { makeMonthLoader } from "./months";
import { type LedgerData, LedgerSettingsTab, defaultData, loadLedgerSettings, normalizeData } from "./settings";
import { SummaryModal } from "./summary-modal";
import { type ElLike, type SummaryDeps, renderSummary } from "./summary-view";
import type { Deps } from "./work-flow";
import { openAddWork } from "./work-modal";
import type { LedgerSettings } from "../../../packages/shared/src/ledger-settings";
import type { RegistryVault } from "../../../packages/shared/src/workplace-registry";

const pad = (n: number) => String(n).padStart(2, "0");
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

export default class LedgerPlugin extends Plugin {
  data: LedgerData = defaultData();

  async onload() {
    this.data = normalizeData((await this.loadData()) as Partial<LedgerData> | null);
    this.addCommand({ id: "add-work", name: "Add Work", callback: () => { void this.addWork(); } });
    this.addCommand({ id: "add-expense", name: "Add Expense", callback: () => { void this.addEntry("expense"); } });
    this.addCommand({ id: "add-income", name: "Add Income", callback: () => { void this.addEntry("income"); } });
    this.addCommand({ id: "manage-workplaces", name: "Manage Workplaces", callback: () => { new ManageWorkplacesModal(this.app, this.app.vault as never).open(); } });
    this.addCommand({ id: "open-summary", name: "Open monthly summary", callback: () => { new SummaryModal(this.app, this.summaryDeps(), this.monthOf(null)).open(); } });
    this.addSettingTab(new LedgerSettingsTab(this.app, this as never));

    // ```ledger-summary``` (optionally `month: YYYY-MM`) shows the monthly summary inside a note.
    this.registerMarkdownCodeBlockProcessor("ledger-summary", (source, el, ctx) => {
      const requested = /^\s*month:\s*(\d{4}-\d{2})\s*$/m.exec(source)?.[1] ?? null;
      const fromPath = /^(\d{4}-\d{2})$/.exec(ctx.sourcePath.split("/").pop()?.replace(/\.md$/, "") ?? "")?.[1] ?? null;
      const root = el.createEl("div", { cls: "household-dashboard-lite" });
      void renderSummary(root as unknown as ElLike, this.summaryDeps(), requested ?? fromPath ?? this.monthOf(null));
    });
  }

  async saveAll() { await this.saveData(this.data); }

  private monthOf(date: string | null): string { return (date ?? localToday()).slice(0, 7); }

  // A Daily Note named YYYY-MM-DD that is open selects that day (as the legacy commands did).
  private defaultDate(): string {
    const active = this.app.workspace.getActiveFile()?.basename ?? "";
    return /^\d{4}-\d{2}-\d{2}$/.test(active) ? active : localToday();
  }

  private async loadSettings(): Promise<LedgerSettings> {
    const loaded = await loadLedgerSettings(this.app.vault as unknown as RegistryVault, this.data);
    if (loaded.error) new Notice(`${loaded.error} 初期値を使います。`);
    return loaded.settings;
  }

  private summaryDeps(): SummaryDeps {
    const loadMonths = makeMonthLoader(this.app.vault);
    return {
      loadMonths, settings: () => this.loadSettings(), today: localToday,
      openMonthlyNote: async month => {
        const file = this.app.vault.getFileByPath(`01-MonthlyNote/${month.slice(0, 4)}/${month}.md`);
        if (!file) { new Notice(`Monthly Noteが見つかりません: 01-MonthlyNote/${month.slice(0, 4)}/${month}.md`); return; }
        await this.app.workspace.getLeaf(false).openFile(file as TFile);
      }
    };
  }

  // Writes: one line appended to the Monthly Note (vault.process) and, when a new Workplace is
  // registered, 96-Global/01-workplace/workplaces.json. (The settings tab writes 96-Global/02-ledger/settings.json.)
  private deps(): Deps { return { vault: this.app.vault as never, notify: message => { new Notice(message); } }; }

  private async addWork() {
    await openAddWork(this.app, this.deps(), this.defaultDate(), this.data.last.workplace, async workplace => {
      this.data.last.workplace = workplace;
      await this.saveAll();
    });
  }

  private async addEntry(kind: "expense" | "income") {
    const settings = await this.loadSettings();
    const last = this.data.last;
    new EntryModal(this.app, this.deps(), {
      kind, defaultDate: this.defaultDate(),
      categories: kind === "expense" ? settings.expense_categories : settings.income_categories,
      payments: settings.payment_methods,
      lastCategory: kind === "expense" ? last.expenseCategory : last.incomeCategory,
      lastPayment: last.payment,
      onRecorded: async ({ category, payment }) => {
        if (kind === "expense") { last.expenseCategory = category; last.payment = payment; } else { last.incomeCategory = category; }
        await this.saveAll();
      }
    }).open();
  }
}
