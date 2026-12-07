import { type App, Modal, Setting } from "obsidian";
import { keyboardSafe } from "../../../packages/shared/src/ui";

const SHOWN = 10;

/** Confirm a rename, listing (some of) the notes whose relation will be rewritten. Resolves null when dismissed. */
export function confirmRename(app: App, info: { prompt: string; labels: string[]; relationPaths: string[] }): Promise<"rename" | "cancel" | null> {
  return new Promise(resolve => {
    let done = false;
    const modal = new (class extends Modal {
      private release: () => void = () => {};
      onOpen() {
        this.release = keyboardSafe(this.modalEl, this.contentEl);
        this.contentEl.createEl("h3", { text: info.prompt });
        this.contentEl.createEl("p", { text: info.labels[0] });
        if (info.relationPaths.length > 0) {
          this.contentEl.createEl("p", { text: "リンクを書き換えるノート:" });
          const list = this.contentEl.createEl("ul");
          for (const path of info.relationPaths.slice(0, SHOWN)) list.createEl("li", { text: path });
          if (info.relationPaths.length > SHOWN) this.contentEl.createEl("p", { text: `…ほか ${info.relationPaths.length - SHOWN} 件` });
        }
        this.contentEl.createEl("p", { text: "ノート本文中のリンクは書き換えません（frontmatter の関連項目のみ）。" });
        new Setting(this.contentEl)
          .addButton(b => b.setButtonText(info.labels[1] ?? "キャンセル").onClick(() => choose("cancel")))
          .addButton(b => b.setButtonText("Renameする").setWarning().onClick(() => choose("rename")));
      }
      onClose() { this.release(); this.contentEl.empty(); if (!done) { done = true; resolve(null); } }
    })(app);
    const choose = (value: "rename" | "cancel") => { if (done) return; done = true; resolve(value); modal.close(); };
    modal.open();
  });
}
