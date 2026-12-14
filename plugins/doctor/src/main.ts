import { Notice, Plugin } from "obsidian";
import { diagnose } from "../../../packages/doctor-core/src/diagnose";
import { diagnoseLedger } from "../../../packages/doctor-core/src/ledger-diagnose";
import { diagnosePlugins } from "../../../packages/doctor-core/src/plugin-diagnose";
import type { VaultSnapshot } from "../../../packages/doctor-core/src/types";
import { readSettings } from "../../../packages/shared/src/ledger-settings";
import type { RegistryVault } from "../../../packages/shared/src/workplace-registry";
import { DoctorModal } from "./modal";

// Read-only by design: this plugin only reads the metadata cache and opens notes.
// `test/read-only.test.mjs` fails if a write API shows up in `src/`.
export default class DoctorPlugin extends Plugin {
  async onload() {
    this.addCommand({
      id: "run-doctor",
      name: "Run Doctor (read-only)",
      callback: () => { void this.run(); }
    });
  }

  private async run() {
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

    // Household ledger / work lines in the Monthly Notes (read-only). A corrupt settings file only
    // switches the category / payment-name checks off; it is reported by the settings tab, not here.
    let lists = null;
    try {
      const stored = await readSettings(vault as unknown as RegistryVault);
      lists = stored.exists ? stored.settings : null;
    } catch { lists = null; }
    const ledger = await diagnoseLedger({
      monthlyNotePaths: () => vault.getMarkdownFiles().map(f => f.path).filter(p => p.startsWith("01-MonthlyNote/")),
      read: async path => { const file = vault.getFileByPath(path); return file ? vault.cachedRead(file) : ""; },
      lists
    });
    report.issues.push(...ledger.issues);
    report.summary.ledgerLines = ledger.lines;
    report.summary.errors += ledger.issues.filter(i => i.severity === "error").length;
    report.summary.warnings += ledger.issues.filter(i => i.severity === "warning").length;

    // The plugins the Core embeds draw with (read-only; the list is skipped when Obsidian does not expose it).
    const pluginApi = (this.app as unknown as { plugins?: { manifests?: Record<string, unknown>; enabledPlugins?: Set<string> } }).plugins;
    const plugins = diagnosePlugins({
      installed: pluginApi?.manifests ? new Set(Object.keys(pluginApi.manifests)) : null,
      enabled: pluginApi?.enabledPlugins ?? null
    });
    report.issues.push(...plugins);
    report.summary.warnings += plugins.length;

    const { errors, warnings, entities, notes, tasks, ideas, cycleTasks, ledgerLines } = report.summary;
    new Notice(`Doctor: error ${errors} / warning ${warnings} / entity ${entities} / note ${notes} / task ${tasks} / idea ${ideas} / cycle ${cycleTasks} / ledger ${ledgerLines}`);
    new DoctorModal(this.app, report).open();
  }
}
