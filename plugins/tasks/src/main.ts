import { Notice, Plugin, type TFile } from "obsidian";
import { addChildDependency, addParentDependency, removeDependency, type Deps, type Result } from "./dependency-flow";
import { askReschedule } from "./modal";
import { rescheduleTask, type Deps as RescheduleDeps } from "./reschedule-flow";
import { selectTaskContext, type Deps as ContextDeps } from "./context-flow";
import { deleteTask, type Deps as DeleteDeps, type TaskFile } from "./delete-task-flow";
import { promptText } from "./prompt";
import { CreateTaskModal } from "./create-task-modal";
import type { Deps as CreateDeps, Mode } from "./create-task-flow";
import { choose } from "./suggest";
import { confirmList } from "./confirm-list";
import * as migrate from "./migrate-dependency-flow";

export default class TasksPlugin extends Plugin {
  async onload() {
    this.addCommand({ id: "reschedule-task", name: "Reschedule Task (start / due)", callback: () => { void this.reschedule(); } });
    this.addCommand({ id: "create-task", name: "Create Task", callback: () => { this.createTask("actionable"); } });
    this.addCommand({ id: "create-backlog", name: "Create Backlog item", callback: () => { this.createTask("backlog"); } });
    this.addCommand({ id: "delete-task", name: "Delete Task (move to trash)", callback: () => { void this.deleteTask(); } });
    this.addCommand({ id: "set-task-context", name: "Set Task Workspace / Project", callback: () => { void this.context(); } });
    this.addCommand({ id: "migrate-dependency-blocks", name: "Migrate Task dependency blocks (preview and confirm)", callback: () => { void migrate.migrate(this.migrateDeps()); } });
    this.addCommand({ id: "undo-migrate-dependency-blocks", name: "Undo last Task dependency block migration", callback: () => { void migrate.undoLast(this.migrateDeps()); } });
    this.addCommand({ id: "add-parent-dependency", name: "Add parent Task (depends on)", callback: () => { void this.dependency(addParentDependency); } });
    this.addCommand({ id: "add-child-dependency", name: "Add child Task (blocked by this)", callback: () => { void this.dependency(addChildDependency); } });
    this.addCommand({ id: "remove-dependency", name: "Remove Task dependency", callback: () => { void this.dependency(removeDependency); } });
  }

  /** Writes: the text of existing Task notes (`vault.process`, only the Dependency block) and this plugin's own undo log (`saveData`). */
  private migrateDeps(): migrate.Deps {
    const { vault, metadataCache } = this.app;
    return {
      markdownFiles: () => vault.getMarkdownFiles(),
      frontmatter: path => { const f = vault.getFileByPath(path); return f ? metadataCache.getFileCache(f)?.frontmatter : null; },
      readText: async path => { const f = vault.getFileByPath(path); if (!f) throw new Error(path); return vault.read(f); },
      processText: async (path, update) => { const f = vault.getFileByPath(path); if (!f) throw new Error(path); await vault.process(f, update); },
      loadLog: async () => ({ batches: ((await this.loadData()) as { migration?: migrate.Log } | null)?.migration?.batches ?? [] }),
      saveLog: async log => { const data = ((await this.loadData()) as Record<string, unknown> | null) ?? {}; await this.saveData({ ...data, migration: log }); },
      confirm: ({ count, sample, skipped }) => confirmList(this.app, "Task の依存関係ブロックを移行",
        `${count} 件の Task ノートの、Dependency の節の Dataview ブロックを、core-task-dependencies に書き換えます（そのブロックだけ。views プラグインが必要です）。\n取り消しコマンドで元に戻せます。`,
        [...sample, ...(count > sample.length ? [`… ほか ${count - sample.length} 件`] : []), ...(skipped.length ? [`対象外（ほかの書き方で task_dependencies に触れているノート）: ${skipped.length} 件以上`] : [])], "移行する"),
      now: () => new Date().toISOString(),
      notify: message => { new Notice(message); }
    };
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

  private createTask(mode: Mode) {
    const { workspace, metadataCache, fileManager, vault } = this.app;
    const deps: CreateDeps = {
      now: () => new Date(),
      activeFile: () => workspace.getActiveFile() as never,
      markdownFiles: () => vault.getMarkdownFiles(),
      frontmatter: file => metadataCache.getFileCache(vault.getFileByPath(file.path) ?? (file as TFile))?.frontmatter,
      fileAt: path => vault.getFileByPath(path) as never,
      exists: path => vault.getAbstractFileByPath(path) !== null,
      createFolder: async path => { await vault.createFolder(path); },
      read: file => vault.read(file as TFile),
      // Writes: one new Task note (02-Task/YYYY/MM), the Daily Note (created if missing; the Task link is added in one step),
      // and the new Task's depends_on. Nothing else.
      create: (path, content) => vault.create(path, content) as never,
      processText: async (file, update) => { await vault.process(file as TFile, update); },
      makeLink: (target, sourcePath, alias) => fileManager.generateMarkdownLink(target as TFile, sourcePath, undefined, alias),
      resolveLink: (linkpath, sourcePath) => metadataCache.getFirstLinkpathDest(linkpath, sourcePath) as never,
      update: (file, mutate) => fileManager.processFrontMatter(file as TFile, mutate),
      notify: message => { new Notice(message); }
    };
    new CreateTaskModal(this.app, deps, mode).open();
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
