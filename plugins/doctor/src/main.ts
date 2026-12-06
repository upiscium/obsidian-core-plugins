import { Notice, Plugin } from "obsidian";
import { diagnose } from "../../../packages/doctor-core/src/diagnose";
import type { VaultSnapshot } from "../../../packages/doctor-core/src/types";
import { DoctorModal } from "./modal";

// Read-only by design: this plugin only reads the metadata cache and opens notes.
// `test/read-only.test.mjs` fails if a write API shows up in `src/`.
export default class DoctorPlugin extends Plugin {
  async onload() {
    this.addCommand({
      id: "run-doctor",
      name: "Run Doctor (read-only)",
      callback: () => this.run()
    });
  }

  private run() {
    const { vault, metadataCache } = this.app;
    const snapshot: VaultSnapshot = {
      files: vault.getMarkdownFiles(),
      frontmatter: path => {
        const file = vault.getFileByPath(path);
        return file ? metadataCache.getFileCache(file)?.frontmatter ?? {} : {};
      },
      resolveLink: (linkpath, sourcePath) => metadataCache.getFirstLinkpathDest(linkpath, sourcePath)
    };
    const report = diagnose(snapshot);
    const { errors, warnings, entities, notes, tasks, ideas, cycleTasks } = report.summary;
    new Notice(`Doctor: error ${errors} / warning ${warnings} / entity ${entities} / note ${notes} / task ${tasks} / idea ${ideas} / cycle ${cycleTasks}`);
    new DoctorModal(this.app, report).open();
  }
}
