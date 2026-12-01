import type { FileLike } from "../../../../packages/shared/src/reference";

export type Severity = "error" | "warning";
export interface Issue { severity: Severity; path: string; field: string; message: string }

export type Frontmatter = Record<string, unknown>;

/** Read-only view of the Vault. The Obsidian adapter and the test fixtures both implement it. */
export interface VaultSnapshot {
  files: FileLike[];
  frontmatter(path: string): Frontmatter | null | undefined;
}

export interface Summary {
  errors: number;
  warnings: number;
  entities: number;
  tasks: number;
  ideas: number;
}
export interface Report { summary: Summary; issues: Issue[] }
