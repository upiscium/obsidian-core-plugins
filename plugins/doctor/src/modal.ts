import { type App, Modal, Notice } from "obsidian";
import { keyboardSafe } from "../../../packages/shared/src/ui";
import type { Report } from "../../../packages/doctor-core/src/types";

const MAX_ROWS = 300; // keep Mobile responsive; the full list is available via "Copy JSON".

export class DoctorModal extends Modal {
  constructor(app: App, private report: Report) { super(app); }

  private releaseKeyboard: () => void = () => {};

  onOpen() {
    this.releaseKeyboard = keyboardSafe(this.modalEl, this.contentEl);
    const { contentEl } = this;
    const { summary, issues } = this.report;
    contentEl.createEl("h3", { text: "Doctor (read-only)" });
    contentEl.createEl("p", {
      text: `error ${summary.errors} / warning ${summary.warnings} / entity ${summary.entities} / note ${summary.notes} / task ${summary.tasks} / idea ${summary.ideas} / cycle ${summary.cycleTasks}${summary.ledgerLines !== undefined ? ` / ledger ${summary.ledgerLines}` : ""}`
    });

    const copy = contentEl.createEl("button", { text: "Copy JSON" });
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(JSON.stringify(this.report, null, 2));
        new Notice("Doctor: 結果をJSONでコピーしました。");
      } catch {
        new Notice("Doctor: コピーできませんでした。");
      }
    };

    if (issues.length === 0) {
      contentEl.createEl("p", { text: "問題は見つかりませんでした。" });
      return;
    }
    const list = contentEl.createEl("div");
    for (const item of issues.slice(0, MAX_ROWS)) {
      const row = list.createEl("div", { cls: "upiscium-doctor-row" });
      row.createEl("strong", { text: item.severity === "error" ? "❌ error " : "⚠️ warning " });
      const link = row.createEl("a", { text: item.path, href: "#" });
      link.onclick = event => {
        event.preventDefault();
        void this.app.workspace.openLinkText(item.path, "", false);
        this.close();
      };
      row.createEl("div", { text: `${item.field}: ${item.message}` });
      row.style.marginBottom = "0.6em";
    }
    if (issues.length > MAX_ROWS) {
      contentEl.createEl("p", { text: `先頭 ${MAX_ROWS} 件のみ表示（全 ${issues.length} 件）。全件は「Copy JSON」で取得できます。` });
    }
  }

  onClose() { this.releaseKeyboard(); this.contentEl.empty(); }
}
