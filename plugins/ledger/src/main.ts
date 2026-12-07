import { Notice, Plugin } from "obsidian";
import { EntryModal } from "./entry-modal";
import { ManageWorkplacesModal } from "./manage-modal";
import { type LedgerData, LedgerSettings, defaultData, normalizeData } from "./settings";
import type { Deps } from "./work-flow";
import { openAddWork } from "./work-modal";

const pad = (n: number) => String(n).padStart(2, "0");
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

export default class LedgerPlugin extends Plugin {
  data: LedgerData = defaultData();

  async onload() {
    this.data = normalizeData((await this.loadData()) as Partial<LedgerData> | null);
    this.addCommand({ id: "add-work", name: "Add Work", callback: () => { void this.addWork(); } });
    this.addCommand({ id: "add-expense", name: "Add Expense", callback: () => { this.addEntry("expense"); } });
    this.addCommand({ id: "add-income", name: "Add Income", callback: () => { this.addEntry("income"); } });
    this.addCommand({ id: "manage-workplaces", name: "Manage Workplaces", callback: () => { new ManageWorkplacesModal(this.app, this.app.vault as never).open(); } });
    this.addSettingTab(new LedgerSettings(this.app, this));
  }

  async saveAll() { await this.saveData(this.data); }

  // A Daily Note named YYYY-MM-DD that is open selects that day (as the legacy commands did).
  private defaultDate(): string {
    const active = this.app.workspace.getActiveFile()?.basename ?? "";
    return /^\d{4}-\d{2}-\d{2}$/.test(active) ? active : localToday();
  }

  // Writes: one line appended to the Monthly Note (vault.process) and, when a new Workplace is
  // registered, 96-Global/01-workplace/workplaces.json. Nothing else is written to the Vault.
  private deps(): Deps { return { vault: this.app.vault as never, notify: message => { new Notice(message); } }; }

  private async addWork() {
    await openAddWork(this.app, this.deps(), this.defaultDate(), this.data.last.workplace, async workplace => {
      this.data.last.workplace = workplace;
      await this.saveAll();
    });
  }

  private addEntry(kind: "expense" | "income") {
    const { lists, last } = this.data;
    new EntryModal(this.app, this.deps(), {
      kind, defaultDate: this.defaultDate(),
      categories: kind === "expense" ? lists.expenseCategories : lists.incomeCategories,
      payments: lists.payments,
      lastCategory: kind === "expense" ? last.expenseCategory : last.incomeCategory,
      lastPayment: last.payment,
      onRecorded: async ({ category, payment }) => {
        if (kind === "expense") { last.expenseCategory = category; last.payment = payment; } else { last.incomeCategory = category; }
        await this.saveAll();
      }
    }).open();
  }
}
