import { type App, Modal, Platform, Setting } from "obsidian";
import { keyboardSafe } from "../../../packages/shared/src/ui";
import { type Deps, type EntryInput, prepare, recordEntry } from "./ledger-flow";

export interface EntryFormOptions {
  kind: "expense" | "income";
  defaultDate: string;
  categories: string[];
  payments: string[];
  lastCategory: string | null;
  lastPayment: string | null;
  onRecorded(info: { category: string; payment: string | null }): void | Promise<void>;
}

/** One form for an expense or an income (date, amount, category, payment, memo). */
export class EntryModal extends Modal {
  private date: string;
  private amount = "";
  private cat: string;
  private pay: string;
  private memo = "";
  private previewEl!: HTMLElement;
  private submitBtn: { setDisabled(disabled: boolean): unknown } | null = null;
  private busy = false;
  private releaseKeyboard: () => void = () => {};

  constructor(app: App, private deps: Deps, private opts: EntryFormOptions) {
    super(app);
    this.date = opts.defaultDate;
    this.cat = opts.lastCategory && opts.categories.includes(opts.lastCategory) ? opts.lastCategory : opts.categories[0] ?? "";
    this.pay = opts.lastPayment && opts.payments.includes(opts.lastPayment) ? opts.lastPayment : opts.payments[0] ?? "";
  }

  onOpen() {
    const { contentEl } = this;
    const expense = this.opts.kind === "expense";
    this.releaseKeyboard = keyboardSafe(this.modalEl, contentEl, { anchorTop: Platform.isMobile, containerEl: this.containerEl });
    contentEl.createEl("h3", { text: expense ? "支出を記録" : "収入を記録" });
    // The line that will be written stays visible above the keyboard while typing.
    this.previewEl = contentEl.createEl("div");
    Object.assign(this.previewEl.style, { position: "sticky", top: "0", zIndex: "1", background: "var(--background-primary)", padding: "0.4em 0", borderBottom: "1px solid var(--background-modifier-border)", marginBottom: "0.6em" });
    new Setting(contentEl).setName(expense ? "金額（円）" : "収入金額（円）").addText(t => {
      t.inputEl.inputMode = "decimal";
      t.setPlaceholder("1200").onChange(v => { this.amount = v; this.update(); });
      window.setTimeout(() => t.inputEl.focus(), 0);
    });
    new Setting(contentEl).setName("メモ").addText(t => {
      t.inputEl.enterKeyHint = "done";
      t.onChange(v => { this.memo = v; this.update(); });
      t.inputEl.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); void this.submit(); } });
    });
    new Setting(contentEl).setName("カテゴリ").addDropdown(d => {
      for (const c of this.opts.categories) d.addOption(c, c);
      d.setValue(this.cat).onChange(v => { this.cat = v; this.update(); });
    });
    if (expense) {
      new Setting(contentEl).setName("決済手段").addDropdown(d => {
        for (const p of this.opts.payments) d.addOption(p, p);
        d.setValue(this.pay).onChange(v => { this.pay = v; this.update(); });
      });
    }
    new Setting(contentEl).setName("日付").addText(t => { t.inputEl.type = "date"; t.setValue(this.date).onChange(v => { this.date = v; this.update(); }); });
    new Setting(contentEl)
      .addButton(b => b.setButtonText("キャンセル").onClick(() => this.close()))
      .addButton(b => { this.submitBtn = b; b.setButtonText("記録する").setCta().onClick(() => { void this.submit(); }); });
    this.update();
  }

  private input(): EntryInput {
    const base = { date: this.date, defaultDate: this.opts.defaultDate, cat: this.cat, amount: this.amount, memo: this.memo };
    return this.opts.kind === "expense" ? { kind: "expense", ...base, pay: this.pay } : { kind: "income", ...base };
  }

  private update() {
    const plan = prepare(this.input());
    this.previewEl.empty();
    if (!plan.ok) {
      this.previewEl.setText(this.amount ? plan.message : "金額を入力してください。");
      this.previewEl.style.color = "var(--text-error)";
    } else {
      this.previewEl.style.color = "";
      this.previewEl.createEl("div", { text: `記録先: ${plan.targetPath}` }).style.opacity = "0.7";
      this.previewEl.createEl("code", { text: plan.line });
    }
    this.submitBtn?.setDisabled(!plan.ok || this.busy);
  }

  private async submit() {
    if (!prepare(this.input()).ok || this.busy) return;
    this.busy = true; this.update();
    const result = await recordEntry(this.deps, this.input());
    this.busy = false;
    if (result.status === "recorded") {
      await this.opts.onRecorded({ category: this.cat, payment: this.opts.kind === "expense" ? this.pay : null });
      this.close();
    } else {
      this.update();
    }
  }

  onClose() { this.releaseKeyboard(); this.contentEl.empty(); }
}
