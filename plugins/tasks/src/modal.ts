import { type App, Modal, Setting } from "obsidian";
import { keyboardSafe, preserveScroll } from "../../../packages/shared/src/ui";
import { previewReschedule } from "./preview";
import type { Choice } from "./reschedule-flow";

const DUE: Array<[string, string]> = [["keep", "変更しない"], ["tomorrow", "明日"], ["plus3", "3日後"], ["nextWeek", "1週間後"], ["custom", "自由入力"]];
const START: Array<[string, string]> = [["keep", "変更しない"], ["clear", "設定解除"], ["today", "今日"], ["tomorrow", "明日"], ["nextWeek", "1週間後"], ["custom", "自由入力"]];

/** One form for Due and Start, with a live preview. Resolves null when dismissed or cancelled. */
export function askReschedule(app: App, initial: { start: unknown; due: unknown }, today: string): Promise<Choice | null> {
  return new Promise(resolve => {
    new RescheduleModal(app, initial, today, resolve).open();
  });
}

class RescheduleModal extends Modal {
  private choice: Choice;
  private done = false;
  private releaseKeyboard: () => void = () => {};
  private dueEl!: HTMLElement;
  private startEl!: HTMLElement;
  private errorEl!: HTMLElement;
  private submitBtn: { setDisabled(disabled: boolean): unknown } | null = null;

  constructor(app: App, private initial: { start: unknown; due: unknown }, private today: string,
    private finish: (c: Choice | null) => void) {
    super(app);
    this.choice = {
      duePreset: "keep", startPreset: "keep",
      customDue: initial.due ? String(initial.due) : "", customStart: initial.start ? String(initial.start) : ""
    };
  }

  onOpen() { this.releaseKeyboard = keyboardSafe(this.modalEl, this.contentEl); this.render(); }

  private render() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: "Taskの日程を変更" });
    this.dueEl = this.field("Due", this.initial.due, DUE, "duePreset", "customDue");
    this.startEl = this.field("Start", this.initial.start, START, "startPreset", "customStart");
    this.errorEl = contentEl.createEl("div");
    this.errorEl.style.color = "var(--text-error)";
    new Setting(contentEl)
      .addButton(b => b.setButtonText("キャンセル").onClick(() => this.close()))
      .addButton(b => { this.submitBtn = b; b.setButtonText("変更する").setCta().onClick(() => this.submit()); });
    this.updatePreview();
  }

  private field(label: string, current: unknown, options: Array<[string, string]>,
    presetKey: "duePreset" | "startPreset", customKey: "customDue" | "customStart"): HTMLElement {
    new Setting(this.contentEl)
      .setName(label)
      .setDesc(current ? `現在: ${String(current)}` : "現在: 未設定")
      .addDropdown(d => {
        for (const [value, text] of options) d.addOption(value, text);
        d.setValue(this.choice[presetKey]).onChange(value => { this.choice[presetKey] = value; preserveScroll(this.modalEl, this.contentEl, () => this.render()); });
      });
    if (this.choice[presetKey] === "custom") {
      new Setting(this.contentEl).setName(`${label} (YYYY-MM-DD)`).addText(t =>
        t.setValue(this.choice[customKey] ?? "").onChange(value => { this.choice[customKey] = value; this.updatePreview(); }));
    }
    // Updated in place (not re-rendered) so typing in the custom field keeps focus.
    return this.contentEl.createEl("div", { cls: "setting-item-description" });
  }

  private updatePreview() {
    const preview = previewReschedule(this.initial, this.choice, this.today);
    this.dueEl.setText(`Due: ${preview.due}`);
    this.startEl.setText(`Start: ${preview.start}`);
    this.errorEl.setText(preview.error ?? "");
    this.submitBtn?.setDisabled(preview.error !== null);
  }

  private submit() {
    if (previewReschedule(this.initial, this.choice, this.today).error !== null) return;
    this.done = true;
    this.finish(this.choice);
    this.close();
  }

  onClose() {
    this.releaseKeyboard();
    this.contentEl.empty();
    if (!this.done) this.finish(null);
  }
}
