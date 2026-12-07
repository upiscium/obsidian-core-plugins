import { type App, Modal } from "obsidian";
import { keyboardSafe } from "../../../packages/shared/src/ui";
import { type ElLike, type SummaryDeps, renderSummary } from "./summary-view";

/** The monthly summary in a window (for phones and for opening it without a Monthly Note). */
export class SummaryModal extends Modal {
  private release: () => void = () => {};
  constructor(app: App, private deps: SummaryDeps, private month: string) { super(app); }
  onOpen() {
    this.release = keyboardSafe(this.modalEl, this.contentEl);
    const root = this.contentEl.createEl("div", { cls: "household-dashboard-lite" });
    void renderSummary(root as unknown as ElLike, this.deps, this.month);
  }
  onClose() { this.release(); this.contentEl.empty(); }
}
