// Neutral description of what a list view shows, so the same model can be drawn in a note and compared in tests.
export interface PageFile { path: string; name: string; basename: string; folder: string; mtime: number; ctime: number; mday: string }
export interface Page { file: PageFile; [property: string]: unknown }

export interface StatusCount { status: string; label: string; count: number }
export interface TriageOption { path: string; label: string }
export interface TriageProject extends TriageOption { /** Workspaces (paths) this Project belongs to; the Project list follows the chosen Workspace. */ workspaces: string[] }
/** A button or control in a Task table. The plugin draws it; the model only says what and for which Task. */
export type ActionCell =
  | { action: "done"; path: string; title: string }
  | { action: "promote"; path: string; title: string }
  | { action: "delete"; path: string; title: string; completedOnly: boolean }
  | { action: "triage"; path: string; title: string; priority: string; start: string; due: string; workspace: string; project: string;
      workspaces: TriageOption[]; projects: TriageProject[] };
export type Cell = string | number | { link: { path: string; label: string } } | { counts: StatusCount[] } | ActionCell;
export type ViewModel =
  | { kind: "paragraph"; text: string }
  | { kind: "table"; headers: string[]; rows: Cell[][] }
  | { kind: "stat"; caption: string; value: number }
  /** Several views under headings (Dataview's `dv.header(3, ...)` followed by a paragraph or table). */
  | { kind: "sections"; sections: { heading: string; body: ViewModel }[] };

export const linkCell = (path: string, label: string): Cell => ({ link: { path, label } });
export const fileLink = (page: Page): Cell => linkCell(page.file.path, page.file.name);

/** `YYYY-MM-DD` of a local date, as the views print `file.mday`. */
export function localDay(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getFullYear()).padStart(4, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function localMonthDay(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Newest first; equal times fall back to the path so the order never depends on how the Vault lists files. */
export const byMtimeDesc = (a: Page, b: Page) => (b.file.mtime - a.file.mtime) || a.file.path.localeCompare(b.file.path);
