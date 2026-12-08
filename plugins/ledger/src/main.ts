import { Notice, Plugin, type TFile } from "obsidian";
import { EntryModal } from "./entry-modal";
import { ManageWorkplacesModal } from "./manage-modal";
import { makeMonthLoader } from "./months";
import { type LedgerData, LedgerSettingsTab, defaultData, loadLedgerSettings, normalizeData } from "./settings";
import { SummaryModal } from "./summary-modal";
import { type ElLike, type SummaryDeps, renderSummary } from "./summary-view";
import { renderExpenseDetail, renderIncomeDetail, type Node } from "./categories-view";
import { listItems } from "../../../packages/shared/src/ledger-aggregate";
import { renderWorkDaily, renderWorkMonthly, renderWorkSummary, type WorkNode } from "./work-views";
import { type ViewDeps, renderDaily, renderDashboard, renderPerDay } from "./views";
import type { Deps } from "./work-flow";
import { openAddWork } from "./work-modal";
import type { LedgerSettings } from "../../../packages/shared/src/ledger-settings";
import type { RegistryVault } from "../../../packages/shared/src/workplace-registry";

const pad = (n: number) => String(n).padStart(2, "0");
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const MONTH = /^\d{4}-\d{2}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export default class LedgerPlugin extends Plugin {
  data: LedgerData = defaultData();
  private loader?: ReturnType<typeof makeMonthLoader>;

  async onload() {
    this.data = normalizeData((await this.loadData()) as Partial<LedgerData> | null);
    this.addCommand({ id: "add-work", name: "Add Work", callback: () => { void this.addWork(); } });
    this.addCommand({ id: "add-expense", name: "Add Expense", callback: () => { void this.addEntry("expense"); } });
    this.addCommand({ id: "add-income", name: "Add Income", callback: () => { void this.addEntry("income"); } });
    this.addCommand({ id: "manage-workplaces", name: "Manage Workplaces", callback: () => { new ManageWorkplacesModal(this.app, this.app.vault as never).open(); } });
    this.addCommand({ id: "open-summary", name: "Open monthly summary", callback: () => { new SummaryModal(this.app, this.summaryDeps(), localToday().slice(0, 7)).open(); } });
    this.addSettingTab(new LedgerSettingsTab(this.app, this as never));

    // Code blocks. The month / date comes from the block (`month: YYYY-MM`, `date: YYYY-MM-DD`), else from the
    // note's `target_month` / `target_date`, else from the note's name, else today.
    this.registerMarkdownCodeBlockProcessor("ledger-summary", (source, el, ctx) => {
      const root = el.createEl("div", { cls: "household-dashboard-lite" });
      void renderSummary(root as unknown as ElLike, this.summaryDeps(), this.target(source, ctx.sourcePath).month);
    });
    this.registerMarkdownCodeBlockProcessor("ledger-daily", (source, el, ctx) => {
      void renderDaily(el as unknown as ElLike, this.viewDeps(), this.target(source, ctx.sourcePath).date);
    });
    this.registerMarkdownCodeBlockProcessor("ledger-per-day", (source, el, ctx) => {
      void renderPerDay(el as unknown as ElLike, this.viewDeps(), this.target(source, ctx.sourcePath).month);
    });
    // Category detail. `month: YYYY-MM` reads that Monthly Note; without it the note containing the block is read (as the Dataview view did).
    const detail = (kind: "expense" | "income") => (source: string, el: HTMLElement, ctx: { sourcePath: string }) => {
      void (async () => {
        const month = new RegExp("^\\s*month:\\s*(\\d{4}-\\d{2})\\s*$", "m").exec(source)?.[1] ?? null;
        const items = month ? (await this.months().monthItems(month)) ?? [] : await this.noteItems(ctx.sourcePath);
        (kind === "expense" ? renderExpenseDetail : renderIncomeDetail)(el as unknown as Node, items);
      })();
    };
    this.registerMarkdownCodeBlockProcessor("ledger-categories", detail("expense"));
    this.registerMarkdownCodeBlockProcessor("ledger-income-categories", detail("income"));
    // Work views. `ledger-work-summary` shows the per-Workplace table when the note itself is a Monthly Note (or `month:` is given).
    this.registerMarkdownCodeBlockProcessor("ledger-work-daily", (source, el, ctx) => {
      void renderWorkDaily(el as unknown as WorkNode, this.viewDeps(), this.target(source, ctx.sourcePath).date);
    });
    this.registerMarkdownCodeBlockProcessor("ledger-work-monthly", (source, el, ctx) => {
      void renderWorkMonthly(el as unknown as WorkNode, this.viewDeps(), this.target(source, ctx.sourcePath).month);
    });
    this.registerMarkdownCodeBlockProcessor("ledger-work-summary", (source, el, ctx) => {
      const name = ctx.sourcePath.split("/").pop()?.replace(/\.md$/, "") ?? "";
      const requested = /^\s*month:\s*(\d{4}-\d{2})\s*$/m.exec(source)?.[1] ?? null;
      const monthly = requested !== null || MONTH.test(name);
      void renderWorkSummary(el as unknown as WorkNode, this.viewDeps(), requested ?? (MONTH.test(name) ? name : localToday().slice(0, 7)), monthly);
    });
    this.registerMarkdownCodeBlockProcessor("ledger-dashboard", (_source, el) => {
      void renderDashboard(el as unknown as ElLike, this.viewDeps(), localToday().slice(0, 7));
    });
  }

  async saveAll() { await this.saveData(this.data); }

  private target(source: string, sourcePath: string): { month: string; date: string } {
    const fm = this.app.metadataCache.getCache(sourcePath)?.frontmatter ?? {};
    const name = sourcePath.split("/").pop()?.replace(/\.md$/, "") ?? "";
    const arg = (key: string, pattern: string) => new RegExp(`^\\s*${key}:\\s*(${pattern})\\s*$`, "m").exec(source)?.[1] ?? null;
    const pick = (value: unknown, re: RegExp) => re.test(String(value ?? "")) ? String(value) : null;
    return {
      month: arg("month", "\\d{4}-\\d{2}") ?? pick(fm.target_month, MONTH) ?? pick(name, MONTH) ?? localToday().slice(0, 7),
      date: arg("date", "\\d{4}-\\d{2}-\\d{2}") ?? pick(fm.target_date, DATE) ?? pick(name, DATE) ?? localToday()
    };
  }

  // A Daily Note named YYYY-MM-DD that is open selects that day (as the legacy commands did).
  private defaultDate(): string {
    const active = this.app.workspace.getActiveFile()?.basename ?? "";
    return DATE.test(active) ? active : localToday();
  }

  private async loadSettings(): Promise<LedgerSettings> {
    const loaded = await loadLedgerSettings(this.app.vault as unknown as RegistryVault, this.data);
    if (loaded.error) new Notice(`${loaded.error} 初期値を使います。`);
    return loaded.settings;
  }

  private async noteItems(path: string) {
    const file = this.app.vault.getFileByPath(path);
    return file ? listItems(await this.app.vault.cachedRead(file)) : [];
  }

  private months() { return this.loader ??= makeMonthLoader(this.app.vault); }

  private viewDeps(): ViewDeps {
    const months = this.months();
    return { monthItems: month => months.monthItems(month), loadMonths: months.entries, settings: () => this.loadSettings() };
  }

  private summaryDeps(): SummaryDeps {
    return {
      loadMonths: this.months().entries, settings: () => this.loadSettings(), today: localToday,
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
