import { type App, Modal, Setting } from "obsidian";

/** Ask a yes / no question with a list of lines under it. Resolves false when dismissed. */
export function confirmList(app: App, title: string, intro: string, lines: string[], submitLabel: string): Promise<boolean> {
  return new Promise(resolve => {
    let done = false;
    const modal = new (class extends Modal {
      onOpen() {
        this.contentEl.createEl("h3", { text: title });
        for (const line of intro.split("\n")) this.contentEl.createEl("p", { text: line });
        const list = this.contentEl.createEl("ul");
        for (const line of lines) list.createEl("li", { text: line });
        new Setting(this.contentEl)
          .addButton(b => b.setButtonText("キャンセル").onClick(() => this.close()))
          .addButton(b => b.setButtonText(submitLabel).setCta().onClick(() => { done = true; resolve(true); this.close(); }));
      }
      onClose() { this.contentEl.empty(); if (!done) { done = true; resolve(false); } }
    })(app);
    modal.open();
  });
}
