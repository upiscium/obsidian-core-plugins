import { Notice, Plugin, parseYaml, type TFile, type TFolder } from "obsidian";
import { createProjectNote, createWorkspace, createWorkspaceNote, createWorkspaceProject, type Deps as EntityDeps, type NoteRef, type TemplateName } from "./create-entity-flow";
import { createIdea, type Deps } from "./create-idea-flow";
import { deleteEntity, type Deps as DeleteDeps, type VaultEntry } from "./delete-entity-flow";
import { selectIdeaContext, type Deps as ContextDeps } from "./idea-context-flow";
import { confirmRename } from "./confirm";
import { promptText } from "./prompt";
import { renameEntity, type Deps as RenameDeps } from "./rename-entity-flow";
import { choose } from "./suggest";
import { transitionIdea, type Action, type Deps as TransitionDeps, type VaultFile } from "./transition-flow";

const TEMPLATE_PATH = "98-System/03-template/01-note/idea-note-template.md";

export default class EntitiesPlugin extends Plugin {
  async onload() {
    this.addCommand({ id: "create-idea", name: "Create Idea", callback: () => { void this.createIdea(); } });
    this.addCommand({ id: "create-workspace", name: "Create Workspace", callback: () => { void this.createEntity(createWorkspace); } });
    this.addCommand({ id: "create-workspace-project", name: "Create Project in this Workspace", callback: () => { void this.createEntity(createWorkspaceProject); } });
    this.addCommand({ id: "create-workspace-note", name: "Create Workspace Note", callback: () => { void this.createEntity(createWorkspaceNote); } });
    this.addCommand({ id: "create-project-note", name: "Create Project Note", callback: () => { void this.createEntity(createProjectNote); } });
    this.addCommand({ id: "rename-entity", name: "Rename Project / Workspace", callback: () => { void this.renameEntity(); } });
    this.addCommand({ id: "delete-entity", name: "Delete Project / Workspace (move folder to trash)", callback: () => { void this.deleteEntity(); } });
    this.addCommand({ id: "set-idea-context", name: "Set Idea Workspace / Project", callback: () => { void this.ideaContext(); } });
    this.addCommand({ id: "adopt-idea", name: "Adopt Idea into a Project", callback: () => { void this.transition("adopt"); } });
    this.addCommand({ id: "cancel-idea-adoption", name: "Cancel Idea adoption", callback: () => { void this.transition("revoke"); } });
    this.addCommand({ id: "archive-idea", name: "Archive Idea", callback: () => { void this.transition("archive"); } });
  }

  private async renameEntity() {
    const { workspace, metadataCache, fileManager, vault } = this.app;
    const deps: RenameDeps = {
      activeFile: () => workspace.getActiveFile() as unknown as VaultEntry | null,
      frontmatter: file => metadataCache.getFileCache(file as unknown as TFile)?.frontmatter,
      markdownFiles: () => vault.getMarkdownFiles() as unknown as VaultEntry[],
      entryAt: path => vault.getAbstractFileByPath(path) as unknown as VaultEntry | null,
      prompt: (label, defaultValue) => promptText(this.app, label, { submitLabel: "次へ", defaultValue }),
      confirm: info => confirmRename(this.app, info),
      // Writes: moves the Entry file and folder (vault.rename, which does not rewrite links in note bodies),
      // updates the Entry's title / aliases and the relation field of the notes that point to it.
      // Every step is rolled back if one fails.
      rename: (entry, newPath) => vault.rename(entry as unknown as TFile, newPath),
      update: (file, mutate) => fileManager.processFrontMatter(file as unknown as TFile, mutate),
      makeLink: (target, sourcePath) => fileManager.generateMarkdownLink(target as unknown as TFile, sourcePath),
      open: async file => { await workspace.getLeaf(false).openFile(file as unknown as TFile); },
      notify: message => { new Notice(message); }
    };
    await renameEntity(deps);
  }

  private async deleteEntity() {
    const { workspace, metadataCache, vault } = this.app;
    const deps: DeleteDeps = {
      activeFile: () => workspace.getActiveFile() as unknown as VaultEntry | null,
      entryAt: path => vault.getAbstractFileByPath(path) as unknown as VaultEntry | null,
      frontmatter: file => metadataCache.getFileCache(file as unknown as TFile)?.frontmatter,
      prompt: (token, { files, subfolders }) => promptText(this.app, `Type ${token}`, {
        submitLabel: "削除",
        description: `フォルダ全体（ファイル ${files} 件、サブフォルダ ${subfolders} 件）をゴミ箱へ移動します。他のノートからのリンクは書き換えません。` }),
      // Write: moves the canonical Entry folder and its contents to the local Obsidian trash (.trash).
      trash: folder => vault.trash(folder as unknown as TFolder, false),
      notify: message => { new Notice(message); }
    };
    await deleteEntity(deps);
  }

  private async createEntity(flow: (deps: EntityDeps) => Promise<unknown>) {
    const { workspace, metadataCache, fileManager, vault } = this.app;
    const dirs: Record<TemplateName, string> = {
      "workspace-entry-template": "98-System/03-template/00-entry",
      "project-entry-template": "98-System/03-template/00-entry",
      "workspace-note-template": "98-System/03-template/01-note",
      "project-note-template": "98-System/03-template/01-note"
    };
    const deps: EntityDeps = {
      activeFile: () => {
        const file = workspace.getActiveFile();
        return file ? Object.assign(file, { parentPath: file.parent?.path ?? null }) as unknown as NoteRef : null;
      },
      frontmatter: file => metadataCache.getFileCache(file as TFile)?.frontmatter,
      prompt: label => promptText(this.app, label),
      readTemplate: async name => {
        const file = vault.getFileByPath(`${dirs[name]}/${name}.md`) ?? metadataCache.getFirstLinkpathDest(name, "");
        return file ? vault.read(file) : null;
      },
      exists: path => vault.getAbstractFileByPath(path) !== null,
      createFolder: async path => { await vault.createFolder(path); },
      // Write: one new note (never modifies an existing one), then its own frontmatter initialization.
      create: async (path, content) => {
        const file = await vault.create(path, content);
        return Object.assign(file, { parentPath: file.parent?.path ?? null }) as unknown as NoteRef;
      },
      open: async file => { await workspace.getLeaf(false).openFile(file as unknown as TFile); },
      update: (file, mutate) => fileManager.processFrontMatter(file as unknown as TFile, mutate),
      makeLink: (target, sourcePath) => fileManager.generateMarkdownLink(target as TFile, sourcePath),
      uuid: () => crypto.randomUUID(),
      notify: message => { new Notice(message); }
    };
    await flow(deps);
  }

  private async ideaContext() {
    const { workspace, metadataCache, fileManager, vault } = this.app;
    const deps: ContextDeps = {
      activeFile: () => workspace.getActiveFile(),
      markdownFiles: () => vault.getMarkdownFiles(),
      frontmatter: file => metadataCache.getFileCache(file as TFile)?.frontmatter,
      makeLink: (target, sourcePath, alias) => fileManager.generateMarkdownLink(target as TFile, sourcePath, undefined, alias),
      choose: (prompt, labels, values) => choose(this.app, prompt, labels, values),
      // Write: only `workspace` / `project` of the open Idea, inside processFrontMatter, after a live re-check.
      update: (file, mutate) => fileManager.processFrontMatter(file as TFile, mutate),
      notify: message => { new Notice(message); }
    };
    await selectIdeaContext(deps);
  }

  private async transition(action: Action) {
    const { workspace, metadataCache, fileManager, vault } = this.app;
    const deps: TransitionDeps = {
      activeFile: () => workspace.getActiveFile(),
      markdownFiles: () => vault.getMarkdownFiles(),
      fileByPath: path => vault.getAbstractFileByPath(path) as VaultFile | null,
      read: file => vault.read(file as TFile),
      cachedFrontmatter: file => metadataCache.getFileCache(file as TFile)?.frontmatter,
      parseYaml: text => parseYaml(text),
      // Write: only status / adopted_project / adopted_at of the open Idea, inside processFrontMatter,
      // after the optimistic-concurrency boundary check (same as the legacy command).
      update: (file, mutate) => fileManager.processFrontMatter(file as TFile, mutate),
      choose: (prompt, labels, values) => choose(this.app, prompt, labels, values),
      today: () => {
        const d = new Date();
        const pad = (n: number) => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      },
      notify: message => { new Notice(message, 8000); }
    };
    await transitionIdea(deps, action);
  }

  private async createIdea() {
    const { workspace, metadataCache, fileManager, vault } = this.app;
    const deps: Deps = {
      activeFile: () => workspace.getActiveFile(),
      markdownFiles: () => vault.getMarkdownFiles(),
      frontmatter: file => metadataCache.getFileCache(file as TFile)?.frontmatter,
      makeLink: (target, sourcePath, alias) => fileManager.generateMarkdownLink(target as TFile, sourcePath, undefined, alias),
      choose: (prompt, labels, values) => choose(this.app, prompt, labels, values),
      prompt: label => promptText(this.app, label),
      readTemplate: async () => {
        const file = vault.getFileByPath(TEMPLATE_PATH);
        return file ? vault.read(file) : null;
      },
      exists: path => vault.getAbstractFileByPath(path) !== null,
      ensureFolder: async path => {
        let current = "";
        for (const part of path.split("/").filter(Boolean)) {
          current = current ? `${current}/${part}` : part;
          if (vault.getAbstractFileByPath(current)) continue;
          await vault.createFolder(current);
        }
      },
      // Write: one new note under 05-Idea (never modifies an existing note).
      create: (path, content) => vault.create(path, content),
      open: async file => { await workspace.getLeaf(false).openFile(file as TFile); },
      today: () => {
        const d = new Date();
        const pad = (n: number) => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      },
      notify: message => { new Notice(message); }
    };
    await createIdea(deps);
  }
}
