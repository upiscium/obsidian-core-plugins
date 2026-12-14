// Read-only check that the plugins the Core embeds draw with are installed and enabled.
// Without them, a `core-*` / `ledger-*` code block is shown as plain code instead of a table.
import type { Issue } from "./types";

export interface PluginSource {
  /** Ids of the installed plugins (`app.plugins.manifests`), or null when Obsidian does not expose them. */
  installed: ReadonlySet<string> | null;
  /** Ids of the enabled plugins (`app.plugins.enabledPlugins`), or null when Obsidian does not expose them. */
  enabled: ReadonlySet<string> | null;
}

export const REQUIRED_PLUGINS = [
  { id: "upiscium-core-views", name: "Upiscium Core Views", blocks: "core-*", shows: "Dashboard・Task HUB・Workspace / Project のノートの、Task・Idea・Project・Note・Knowledge・AI 提案・サブスクの表" },
  { id: "upiscium-core-ledger", name: "Upiscium Core Ledger", blocks: "ledger-*", shows: "Dashboard・Monthly Note の、家計簿と勤務時間の表示" }
] as const;

export function diagnosePlugins(source: PluginSource): Issue[] {
  if (source.installed === null || source.enabled === null) return [];     // the plugin list is not available: nothing to judge
  const issues: Issue[] = [];
  for (const plugin of REQUIRED_PLUGINS) {
    const path = `plugins/${plugin.id}`;
    const fix = "BRAT で upiscium/obsidian-core-plugins から入れ、設定の「コミュニティプラグイン」で有効にしてください。";
    if (!source.installed.has(plugin.id)) {
      issues.push({ severity: "warning", path, field: "plugin", message: `${plugin.name}（${plugin.id}）が入っていません。${plugin.blocks} のコードブロックが表になりません。（${plugin.shows}）${fix}` });
    } else if (!source.enabled.has(plugin.id)) {
      issues.push({ severity: "warning", path, field: "plugin", message: `${plugin.name}（${plugin.id}）が無効です。${plugin.blocks} のコードブロックが表になりません。（${plugin.shows}）設定の「コミュニティプラグイン」で有効にしてください。` });
    }
  }
  return issues;
}
