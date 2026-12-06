import { Notice, Plugin } from "obsidian";
import { ManageWorkplacesModal } from "./manage-modal";
import type { Deps } from "./work-flow";
import { openAddWork } from "./work-modal";

export default class LedgerPlugin extends Plugin {
  async onload() {
    this.addCommand({ id: "add-work", name: "Add Work", callback: () => { void this.addWork(); } });
    this.addCommand({ id: "manage-workplaces", name: "Manage Workplaces", callback: () => { new ManageWorkplacesModal(this.app, this.app.vault as never).open(); } });
  }

  private async addWork() {
    const { vault, workspace } = this.app;
    const today = (() => {
      const d = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    })();
    // A Daily Note named YYYY-MM-DD that is open selects that day (as the legacy command did).
    const active = workspace.getActiveFile()?.basename ?? "";
    const defaultDate = /^\d{4}-\d{2}-\d{2}$/.test(active) ? active : today;
    // Writes: one line appended to the Monthly Note (vault.process) and, when a new Workplace is
    // registered, 96-Global/01-workplace/workplaces.json. Nothing else.
    const deps: Deps = { vault: vault as never, notify: message => { new Notice(message); } };
    await openAddWork(this.app, deps, defaultDate);
  }
}
