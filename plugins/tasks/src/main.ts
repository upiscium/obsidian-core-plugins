import { Notice, Plugin, type TFile } from "obsidian";
import { addChildDependency, addParentDependency, removeDependency, type Deps, type Result } from "./dependency-flow";
import { askReschedule } from "./modal";
import { rescheduleTask, type Deps as RescheduleDeps } from "./reschedule-flow";
import { selectTaskContext, type Deps as ContextDeps } from "./context-flow";
import { deleteTask, type Deps as DeleteDeps, type TaskFile } from "./delete-task-flow";
import { promptText } from "./prompt";
import { choose } from "./suggest";

export default class TasksPlugin extends Plugin {
  async onload() {
    this.addCommand({ id: "reschedule-task", name: "Reschedule Task (start / due)", callback: () => { void this.reschedule(); } });
    this.addCommand({ id: "delete-task", name: "Delete Task (move to trash)", callback: () => { void this.deleteTask(); } });
    this.addCommand({ id: "set-task-context", name: "Set Task Workspace / Project", callback: () => { void this.context(); } });
    this.addCommand({ id: "add-parent-dependency", name: "Add parent Task (depends on)", callback: () => { void this.dependency(addParentDependency); } });
    this.addCommand({ id: "add-child-dependency", name: "Add child Task (blocked by this)", callback: () => { void this.dependency(addChildDependency); } });
    this.addCommand({ id: "remove-dependency", name: "Remove Task dependency", callback: () => { void this.dependency(removeDependency); } });
  }

  private async reschedule() {
    const { workspace, metadataCache, fileManager } = this.app;
    const deps: RescheduleDeps = {
      activeFile: () => workspace.getActiveFile(),
      frontmatter: file => metadataCache.getFileCache(file as TFile)?.frontmatter,
      ask: (initial, today) => askReschedule(this.app, initial, today),
      today: () => {
        const d = new Date();
        const pad = (n: number) => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      },
      // Write: `start` / `due` of the open Task, inside processFrontMatter.
      update: (file, mutate) => fileManager.processFrontMatter(file as TFile, mutate),
      notify: message => { new Notice(message); }
    };
    await rescheduleTask(deps);
  }

  private async deleteTask() {
    const { workspace, metadataCache, vault } = this.app;
    const deps: DeleteDeps = {
      activeFile: () => workspace.getActiveFile() as unknown as TaskFile | null,
      entryAt: path => vault.getAbstractFileByPath(path),
      frontmatter: file => metadataCache.getFileCache(file as unknown as TFile)?.frontmatter,
      confirm: ({ title, token }) => promptText(this.app, `Type ${token}`, {
        submitLabel: "削除", description: `Task「${title}」をゴミ箱へ移動します。確認のため ${token} と入力してください。` }),
      // Write: moves this one note to the local Obsidian trash (.trash). Nothing else is touched.
      trash: file => vault.trash(file as unknown as TFile, false),
      notify: message => { new Notice(message); }
    };
    await deleteTask(deps);
  }

  private async context() {
    const { workspace, metadataCache, fileManager, vault } = this.app;
    const deps: ContextDeps = {
      activeFile: () => workspace.getActiveFile(),
      markdownFiles: () => vault.getMarkdownFiles(),
      frontmatter: file => metadataCache.getFileCache(file as TFile)?.frontmatter,
      makeLink: (target, sourcePath, alias) => fileManager.generateMarkdownLink(target as TFile, sourcePath, undefined, alias),
      choose: (prompt, labels, values) => choose(this.app, prompt, labels, values),
      // Write: only `workspace` / `project` of the open Task, inside processFrontMatter, after a live re-check.
      update: (file, mutate) => fileManager.processFrontMatter(file as TFile, mutate),
      notify: message => { new Notice(message); }
    };
    await selectTaskContext(deps);
  }

  private async dependency(flow: (deps: Deps) => Promise<Result>) {
    const { workspace, metadataCache, fileManager, vault } = this.app;
    const deps: Deps = {
      activeFile: () => workspace.getActiveFile(),
      markdownFiles: () => vault.getMarkdownFiles(),
      frontmatter: file => metadataCache.getFileCache(file as TFile)?.frontmatter,
      resolveLink: (linkpath, sourcePath) => metadataCache.getFirstLinkpathDest(linkpath, sourcePath),
      makeLink: (target, sourcePath, alias) => fileManager.generateMarkdownLink(target as TFile, sourcePath, undefined, alias),
      choose: (prompt, labels, values) => choose(this.app, prompt, labels, values),
      // Write: only `depends_on`, inside processFrontMatter, after a live re-check.
      update: (file, mutate) => fileManager.processFrontMatter(file as TFile, mutate),
      notify: message => { new Notice(message); }
    };
    await flow(deps);
  }
}
