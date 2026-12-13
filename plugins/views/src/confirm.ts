import { type App, Modal, Setting } from "obsidian";

/** Ask a yes / no question. Resolves false when dismissed. */
export function confirmModal(app: App, title: string, message: string, submitLabel: string): Promise<boolean> {
  return new Promise(resolve => {
    let done = false;
    const modal = new (class extends Modal {
      onOpen() {
        this.contentEl.createEl("h3", { text: title });
        for (const line of message.split("\n")) this.contentEl.createEl("p", { text: line });
        new Setting(this.contentEl)
          .addButton(b => b.setButtonText("キャンセル").onClick(() => this.close()))
          .addButton(b => b.setButtonText(submitLabel).setWarning().onClick(() => { done = true; resolve(true); this.close(); }));
      }
      onClose() { this.contentEl.empty(); if (!done) { done = true; resolve(false); } }
    })(app);
    modal.open();
  });
}
