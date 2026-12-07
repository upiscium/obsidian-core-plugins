import type { TFile, Vault } from "obsidian";
import { type MonthEntry, aggregate, listItems } from "../../../packages/shared/src/ledger-aggregate";

const FOLDER = "01-MonthlyNote/";

/** Reads every Monthly Note (`YYYY-MM.md` at any depth under 01-MonthlyNote) and aggregates it. Parsed notes are cached by modification time. */
export function makeMonthLoader(vault: Vault) {
  const cache = new Map<string, { mtime: number; entry: MonthEntry }>();
  return async (): Promise<MonthEntry[]> => {
    const files = vault.getMarkdownFiles().filter((f: TFile) => f.path.startsWith(FOLDER) && /^\d{4}-\d{2}$/.test(f.basename));
    const out: MonthEntry[] = [];
    for (const file of files) {
      const hit = cache.get(file.path);
      if (hit && hit.mtime === file.stat.mtime) { out.push(hit.entry); continue; }
      const entry: MonthEntry = { month: file.basename, aggregate: aggregate(listItems(await vault.cachedRead(file))) };
      cache.set(file.path, { mtime: file.stat.mtime, entry });
      out.push(entry);
    }
    return out.sort((a, b) => a.month.localeCompare(b.month));
  };
}
