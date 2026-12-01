import { type App, Modal, Setting } from "obsidian";
import type { Choice } from "./reschedule-flow";

const DUE: Array<[string, string]> = [["keep", "変更しない"], ["tomorrow", "明日"], ["plus3", "3日後"], ["nextWeek", "1週間後"], ["custom", "自由入力"]];
const START: Array<[string, string]> = [["keep", "変更しない"], ["clear", "設定解除"], ["today", "今日"], ["tomorrow", "明日"], ["nextWeek", "1週間後"], ["custom", "自由入力"]];

/** One form for Due and Start. Resolves null when dismissed or cancelled. */
export function askReschedule(app: App, initial: { start: unknown; due: unknown }): Promise<Choice | null> {
  return new Promise(resolve => {
    new RescheduleModal(app, initial, resolve).open();
  });
}

class RescheduleModal extends Modal {
  private choice: Choice;
  private done = false;

  constructor(app: App, private initial: { start: unknown; due: unknown }, private finish: (c: Choice | null) => void) {
    super(app);
    this.choice = {
      duePreset: "keep", startPreset: "keep",
      customDue: initial.due ? String(initial.due) : "", customStart: initial.start ? String(initial.start) : ""
    };
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h3", { text: "Taskの日程を変更" });
    const render = () => {
      contentEl.empty();
      contentEl.createEl("h3", { text: "Taskの日程を変更" });
      this.field("Due", this.initial.due, DUE, "duePreset", "customDue", render);
      this.field("Start", this.initial.start, START, "startPreset", "customStart", render);
      new Setting(contentEl)
        .addButton(b => b.setButtonText("キャンセル").onClick(() => this.close()))
        .addButton(b => b.setButtonText("変更する").setCta().onClick(() => this.submit()));
    };
    render();
  }

  private field(label: string, current: unknown, options: Array<[string, string]>,
    presetKey: "duePreset" | "startPreset", customKey: "customDue" | "customStart", render: () => void) {
    new Setting(this.contentEl)
      .setName(label)
      .setDesc(current ? `現在: ${String(current)}` : "現在: 未設定")
      .addDropdown(d => {
        for (const [value, text] of options) d.addOption(value, text);
        d.setValue(this.choice[presetKey]).onChange(value => { this.choice[presetKey] = value; render(); });
      });
    if (this.choice[presetKey] === "custom") {
      new Setting(this.contentEl).setName(`${label} (YYYY-MM-DD)`).addText(t =>
        t.setValue(this.choice[customKey] ?? "").onChange(value => { this.choice[customKey] = value; }));
    }
  }

  private submit() {
    this.done = true;
    this.finish(this.choice);
    this.close();
  }

  onClose() {
    this.contentEl.empty();
    if (!this.done) this.finish(null);
  }
}
