import { type App, Modal, Setting } from "obsidian";
import { keyboardSafe } from "../../../packages/shared/src/ui";

/** Ask for one line of text. Resolves null when dismissed or cancelled. */
export function promptText(app: App, label: string, options: { submitLabel?: string; description?: string; defaultValue?: string } = {}): Promise<string | null> {
  return new Promise(resolve => {
    let done = false;
    const modal = new (class extends Modal {
      private value = options.defaultValue ?? "";
      private release: () => void = () => {};
      onOpen() {
        this.release = keyboardSafe(this.modalEl, this.contentEl);
        this.contentEl.createEl("h3", { text: label });
        if (options.description) this.contentEl.createEl("p", { text: options.description });
        new Setting(this.contentEl).addText(t => {
          t.setValue(options.defaultValue ?? "");
          t.onChange(v => { this.value = v; });
          t.inputEl.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); submit(this.value); } });
          setTimeout(() => t.inputEl.focus(), 0);
        });
        new Setting(this.contentEl)
          .addButton(b => b.setButtonText("キャンセル").onClick(() => this.close()))
          .addButton(b => b.setButtonText(options.submitLabel ?? "作成").setCta().onClick(() => submit(this.value)));
      }
      onClose() { this.release(); this.contentEl.empty(); if (!done) { done = true; resolve(null); } }
    })(app);
    const submit = (value: string) => { if (done) return; done = true; resolve(value); modal.close(); };
    modal.open();
  });
}
