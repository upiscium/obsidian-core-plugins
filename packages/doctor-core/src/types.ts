import type { FileLike } from "../../shared/src/reference";

export type Severity = "error" | "warning";
export interface Issue { severity: Severity; path: string; field: string; message: string }

export type Frontmatter = Record<string, unknown>;

/** Read-only view of the Vault. The Obsidian adapter and the test fixtures both implement it. */
export interface VaultSnapshot {
  files: FileLike[];
  frontmatter(path: string): Frontmatter | null | undefined;
  /** Obsidian-style link resolution (`metadataCache.getFirstLinkpathDest`). Without it, dependency checks are skipped. */
  resolveLink?(linkpath: string, sourcePath: string): FileLike | null;
}

export interface Summary {
  errors: number;
  warnings: number;
  entities: number;
  notes: number;
  tasks: number;
  ideas: number;
  cycleTasks: number;
  /** Ledger / work lines checked in the Monthly Notes (only when the ledger check ran). */
  ledgerLines?: number;
}
export interface Report { summary: Summary; issues: Issue[] }
