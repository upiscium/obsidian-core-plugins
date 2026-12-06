import { Notice, Plugin, type TFile, type TFolder } from "obsidian";
import { discardProposal, keepProposalAsIdea, promoteToKnowledge, type Deps, type Note } from "./flows";
import { keepProposalAsNote } from "./note-flow";
import { choose } from "./suggest";

export default class ReviewPlugin extends Plugin {
  async onload() {
    this.addCommand({ id: "discard-proposal", name: "Discard proposal", callback: () => { void this.run(discardProposal); } });
    this.addCommand({ id: "keep-proposal-as-idea", name: "Keep proposal as Idea", callback: () => { void this.run(keepProposalAsIdea); } });
    this.addCommand({ id: "keep-proposal-as-workspace-note", name: "Keep proposal as Workspace Note", callback: () => { void this.run(d => keepProposalAsNote(d, "workspace-note")); } });
    this.addCommand({ id: "keep-proposal-as-project-note", name: "Keep proposal as Project Note", callback: () => { void this.run(d => keepProposalAsNote(d, "project-note")); } });
    this.addCommand({ id: "promote-to-knowledge", name: "Promote note to Knowledge", callback: () => { void this.run(promoteToKnowledge); } });
  }

  private async run(flow: (deps: Deps) => Promise<unknown>) {
    const { workspace, metadataCache, fileManager, vault } = this.app;
    const asNote = (file: TFile) => file as unknown as Note;
    const deps: Deps = {
      activeFile: () => workspace.getActiveFile() as unknown as Note | null,
      markdownFiles: () => vault.getMarkdownFiles() as unknown as Note[],
      frontmatter: file => metadataCache.getFileCache(file as unknown as TFile)?.frontmatter,
      read: file => vault.read(file as unknown as TFile),
      fileAt: path => {
        const entry = vault.getAbstractFileByPath(path);
        return entry && "extension" in entry ? asNote(entry as TFile) : null;
      },
      isFolder: path => {
        const entry = vault.getAbstractFileByPath(path);
        return !!entry && Array.isArray((entry as TFolder).children);
      },
      // Writes: rename / modify of the open note only, with rollback; trash respects the user's setting.
      rename: (file, newPath) => fileManager.renameFile(file as unknown as TFile, newPath),
      modify: (file, content) => vault.modify(file as unknown as TFile, content),
      trash: file => fileManager.trashFile(file as unknown as TFile),
      createFolder: async path => { await vault.createFolder(path); },
      update: (file, mutate) => fileManager.processFrontMatter(file as unknown as TFile, mutate),
      open: async file => { await workspace.getLeaf(false).openFile(file as unknown as TFile); },
      makeLink: (target, sourcePath, alias) => fileManager.generateMarkdownLink(target as unknown as TFile, sourcePath, undefined, alias),
      choose: (prompt, labels, values) => choose(this.app, prompt, labels, values),
      today: () => {
        const d = new Date();
        const pad = (n: number) => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      },
      notify: message => { new Notice(message); }
    };
    await flow(deps);
  }
}
