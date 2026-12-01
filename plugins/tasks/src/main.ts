import { Notice, Plugin, type TFile } from "obsidian";
import { askReschedule } from "./modal";
import { rescheduleTask, type Deps } from "./reschedule-flow";

export default class TasksPlugin extends Plugin {
  async onload() {
    this.addCommand({
      id: "reschedule-task",
      name: "Reschedule Task (start / due)",
      callback: () => { void this.reschedule(); }
    });
  }

  private async reschedule() {
    const { workspace, metadataCache, fileManager } = this.app;
    const deps: Deps = {
      activeFile: () => workspace.getActiveFile(),
      frontmatter: file => metadataCache.getFileCache(file as TFile)?.frontmatter,
      ask: (initial, today) => askReschedule(this.app, initial, today),
      today: () => {
        const d = new Date();
        const pad = (n: number) => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      },
      // The only write in this plugin: `start` / `due` of the open Task, inside processFrontMatter.
      update: (file, mutate) => fileManager.processFrontMatter(file as TFile, mutate),
      notify: message => { new Notice(message); }
    };
    await rescheduleTask(deps);
  }
}
