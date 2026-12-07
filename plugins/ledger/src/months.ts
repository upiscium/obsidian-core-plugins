import type { TFile, Vault } from "obsidian";
import { type LedgerItem, type MonthEntry, aggregate, listItems } from "../../../packages/shared/src/ledger-aggregate";

const FOLDER = "01-MonthlyNote/";

/** Reads every Monthly Note (`YYYY-MM.md` at any depth under 01-MonthlyNote) and aggregates it. Parsed notes are cached by modification time. */
export function makeMonthLoader(vault: Vault) {
  const cache = new Map<string, { mtime: number; entry: MonthEntry; items: LedgerItem[] }>();
  const entries = async (): Promise<MonthEntry[]> => {
    const files = vault.getMarkdownFiles().filter((f: TFile) => f.path.startsWith(FOLDER) && /^\d{4}-\d{2}$/.test(f.basename));
    const out: MonthEntry[] = [];
    for (const file of files) {
      const hit = cache.get(file.path);
      if (hit && hit.mtime === file.stat.mtime) { out.push(hit.entry); continue; }
      const items = listItems(await vault.cachedRead(file));
      const entry: MonthEntry = { month: file.basename, aggregate: aggregate(items) };
      cache.set(file.path, { mtime: file.stat.mtime, entry, items });
      out.push(entry);
    }
    return out.sort((a, b) => a.month.localeCompare(b.month));
  };
  /** The list items of one month, or null when that month has no Monthly Note. */
  const monthItems = async (month: string): Promise<LedgerItem[] | null> => {
    const file = vault.getFileByPath(`${FOLDER}${month.slice(0, 4)}/${month}.md`);
    if (!file) return null;
    await entries();
    return cache.get(file.path)?.items ?? [];
  };
  return { entries, monthItems };
}
