import { Notice, Plugin, PluginSettingTab, Setting, type TFile } from "obsidian";
import { type Deps, type FixLog, type InteractiveDeps, runAuto, runManual, undoLast } from "./fix-flow";
import { choose } from "./suggest";

interface Stored { settings: { autoFixOnStartup: boolean; fixLedgerLines: boolean }; log: FixLog }
const DEFAULTS: Stored = { settings: { autoFixOnStartup: true, fixLedgerLines: true }, log: { batches: [] } };

export default class DoctorFixPlugin extends Plugin {
  private stored: Stored = structuredClone(DEFAULTS);

  async onload() {
    const loaded = (await this.loadData()) as Partial<Stored> | null;
    this.stored = { settings: { ...DEFAULTS.settings, ...loaded?.settings }, log: { batches: loaded?.log?.batches ?? [] } };

    this.addCommand({ id: "run-safe-fixes", name: "Run safe fixes now (preview and confirm)", callback: () => { void runManual(this.interactive(), { ledgerLines: this.stored.settings.fixLedgerLines }); } });
    this.addCommand({ id: "undo-last-fix", name: "Undo last Doctor fix", callback: () => { void undoLast(this.deps()); } });
    this.addSettingTab(new DoctorFixSettings(this.app, this));

    // Startup: wait until the Vault is indexed, so a relation is never "uniquely resolved" against an
    // incomplete picture of the Vault. Runs once per launch.
    this.app.workspace.onLayoutReady(() => { void this.startup(); });
  }

  get autoFix() { return this.stored.settings.autoFixOnStartup; }
  async setAutoFix(value: boolean) { this.stored.settings.autoFixOnStartup = value; await this.saveData(this.stored); }
  get fixLedger() { return this.stored.settings.fixLedgerLines; }
  async setFixLedger(value: boolean) { this.stored.settings.fixLedgerLines = value; await this.saveData(this.stored); }

  private async startup() {
    if (!this.stored.settings.autoFixOnStartup) return;
    await this.whenIndexed();
    if (!this.stored.settings.autoFixOnStartup) return;
    try {
      await runAuto(this.deps(), { ledgerLines: this.stored.settings.fixLedgerLines });
    } catch {
      new Notice("Doctor自動修正を実行できませんでした。");
    }
  }

  private whenIndexed(): Promise<void> {
    const cache = this.app.metadataCache;
    return new Promise(resolve => {
      let done = false;
      const finish = () => { if (done) return; done = true; window.setTimeout(resolve, 1500); };
      // `resolved` fires when indexing has finished; the timer covers a Vault that was already indexed.
      this.registerEvent(cache.on("resolved", finish));
      window.setTimeout(finish, 8000);
    });
  }

  private deps(): Deps {
    const { metadataCache, fileManager, vault } = this.app;
    return {
      markdownFiles: () => vault.getMarkdownFiles(),
      frontmatter: file => metadataCache.getFileCache(vault.getFileByPath(file.path) ?? (file as TFile))?.frontmatter,
      parentPath: file => vault.getFileByPath(file.path)?.parent?.path ?? null,
      fileByPath: path => vault.getFileByPath(path),
      makeLink: (target, sourcePath, alias) => fileManager.generateMarkdownLink(vault.getFileByPath(target.path) as TFile, sourcePath, undefined, alias),
      // Write: only the relation field named in the fix, only if its value is still the planned "before".
      update: (file, mutate) => fileManager.processFrontMatter(file as TFile, mutate),
      monthlyNotePaths: () => vault.getMarkdownFiles().map(f => f.path).filter(p => p.startsWith("01-MonthlyNote/")),
      readText: async path => { const f = vault.getFileByPath(path); return f ? vault.read(f) : ""; },
      // Write: replaces the text of one Monthly Note in a single step (vault.process), only changing the planned lines.
      processText: async (path, update) => { const f = vault.getFileByPath(path); if (f) await vault.process(f, update); },
      loadLog: async () => structuredClone(this.stored.log),
      saveLog: async log => { this.stored.log = log; await this.saveData(this.stored); },
      now: () => new Date().toISOString(),
      notify: message => { new Notice(message, 10000); }
    };
  }

  private interactive(): InteractiveDeps {
    return { ...this.deps(), choose: (prompt, labels, values) => choose(this.app, prompt, labels, values) };
  }
}

class DoctorFixSettings extends PluginSettingTab {
  constructor(app: PluginSettingTab["app"], private plugin: DoctorFixPlugin) { super(app, plugin); }
  display() {
    this.containerEl.empty();
    new Setting(this.containerEl)
      .setName("起動時に安全な修正を自動で適用する")
      .setDesc("参照先を一意に決められる関連項目（workspace / project）だけを、正規のリンクに直します。曖昧なものは直しません。直した内容は記録され、コマンド「Undo last Doctor fix」で元に戻せます。")
      .addToggle(t => t.setValue(this.plugin.autoFix).onChange(v => { void this.plugin.setAutoFix(v); }));
    new Setting(this.containerEl)
      .setName("家計簿の行も直す")
      .setDesc("Monthly Note の家計簿・勤務の行のうち、金額（3,400円 → 3400）と日付（2026/12/1 → 2026-12-01）を、集計が読める形に直します。意味が一意に決まるものだけで、削除や推測はしません。直した行は記録され、「Undo last Doctor fix」で元に戻せます。")
      .addToggle(t => t.setValue(this.plugin.fixLedger).onChange(v => { void this.plugin.setFixLedger(v); }));
  }
}
