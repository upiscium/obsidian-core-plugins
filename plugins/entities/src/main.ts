import { Notice, Plugin, type TFile } from "obsidian";
import { createIdea, type Deps } from "./create-idea-flow";
import { promptText } from "./prompt";
import { choose } from "./suggest";

const TEMPLATE_PATH = "98-System/03-template/01-note/idea-note-template.md";

export default class EntitiesPlugin extends Plugin {
  async onload() {
    this.addCommand({ id: "create-idea", name: "Create Idea", callback: () => { void this.createIdea(); } });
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
