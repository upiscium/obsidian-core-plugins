// Doctor safe fixes. Two kinds:
//  1. relation fields (`workspace` / `project`): same diagnosis and "safe" rules as ObsidianCore
//     system_doctor_safe_fix.js (a fix exists only when the target is uniquely determined);
//  2. household-ledger lines in the Monthly Notes: an amount / date rewritten into its plain form when the
//     intended value is unambiguous (never deleted, never guessed).
// Everything is applied with a live check (a value / line that changed since planning is never overwritten)
// and recorded in an undo log.
import { diagnose } from "../../../packages/doctor-core/src/diagnose";
import type { Report } from "../../../packages/doctor-core/src/types";
import { type LineFix, applyLineFix, planLedgerLineFixes, revertLineFix } from "../../../packages/shared/src/ledger-fix";
import type { FileLike } from "../../../packages/shared/src/reference";
import { type Fix, type Record_, applySafeFixToFrontmatter, planSafeFixes } from "../../../packages/shared/src/safe-fix";

export type Frontmatter = Record<string, any>;
export interface FileRef extends FileLike { extension: string }

export interface FieldEntry { type?: "field"; path: string; field: string; hadField: boolean; original: unknown; after: string; kind: string; reason: string }
export interface LineEntry { type: "line"; path: string; line: number; before: string; after: string; kind: string; reason: string }
export type LogEntry = FieldEntry | LineEntry;
export interface LogBatch { at: string; source: "startup" | "manual"; entries: LogEntry[] }
export interface FixLog { batches: LogBatch[] }

export interface Deps {
  markdownFiles(): FileRef[];
  frontmatter(file: FileLike): Frontmatter | null | undefined;
  parentPath(file: FileLike): string | null;
  fileByPath(path: string): FileRef | null;
  /** `fileManager.generateMarkdownLink(target, sourcePath, undefined, alias)` */
  makeLink(target: FileLike, sourcePath: string, alias: string): string;
  /** `fileManager.processFrontMatter` */
  update(file: FileRef, mutate: (frontmatter: Frontmatter) => void): Promise<void>;
  loadLog(): Promise<FixLog>;
  saveLog(log: FixLog): Promise<void>;
  now(): string;
  notify(message: string): void;
  /** Ledger lines (optional: without these the ledger fixes are simply not offered). */
  monthlyNotePaths?(): string[];
  readText?(path: string): Promise<string>;
  /** `vault.process`: replaces the text of a note in one step. */
  processText?(path: string, update: (content: string) => string): Promise<void>;
}
export interface InteractiveDeps extends Deps {
  choose<T>(prompt: string, labels: string[], values: T[]): Promise<T | null>;
}
export interface Options { ledgerLines: boolean }

const FIXABLE = ["workspace", "project", "workspace-note", "project-note", "task"];
const MAX_BATCHES = 20;
const MAX_ENTRIES = 500;
export const AUTO_LIMIT = 200;

type Planned = { kind: "field"; fix: Fix } | { kind: "line"; fix: LineFix };

export async function plan(deps: Deps, options: Options): Promise<{ fixes: Planned[]; report: Report }> {
  const files = deps.markdownFiles();
  const report = diagnose({ files, frontmatter: p => deps.frontmatter({ path: p } as FileLike) });
  const records: Record_[] = files
    .map(file => ({ file, parentPath: deps.parentPath(file), fm: deps.frontmatter(file) ?? {} }))
    .filter(record => FIXABLE.includes(record.fm.type));
  const fixes: Planned[] = planSafeFixes({
    records, doctorIssues: report.issues,
    makeLink: (target, sourcePath) => deps.makeLink(target.file, sourcePath, String(target.fm.title ?? target.file.basename))
  }).map(fix => ({ kind: "field" as const, fix }));

  if (options.ledgerLines && deps.monthlyNotePaths && deps.readText) {
    for (const path of deps.monthlyNotePaths()) {
      if (!/^\d{4}-\d{2}$/.test(path.split("/").pop()?.replace(/\.md$/, "") ?? "")) continue;
      for (const fix of planLedgerLineFixes(path, await deps.readText(path))) fixes.push({ kind: "line", fix });
    }
  }
  return { fixes, report };
}

export interface ApplyResult { applied: number; stale: number; errors: string[]; entries: LogEntry[] }

export async function apply(deps: Deps, planned: Planned[]): Promise<ApplyResult> {
  const result: ApplyResult = { applied: 0, stale: 0, errors: [], entries: [] };

  for (const { fix } of planned.filter((p): p is Extract<Planned, { kind: "field" }> => p.kind === "field")) {
    const file = deps.fileByPath(fix.path);
    if (!file || file.extension !== "md") { result.errors.push(`${fix.path}: ファイルが見つかりません`); continue; }
    try {
      let changed = false;
      let hadField = false;
      let original: unknown;
      await deps.update(file, fm => {
        hadField = Object.prototype.hasOwnProperty.call(fm, fix.field);
        original = fm[fix.field];
        changed = applySafeFixToFrontmatter(fm, fix);
      });
      if (changed) {
        result.applied += 1;
        result.entries.push({ type: "field", path: fix.path, field: fix.field, hadField, original: original === undefined ? null : original, after: fix.after, kind: fix.kind, reason: fix.reason });
      } else {
        result.stale += 1;
      }
    } catch (error) {
      result.errors.push(`${fix.path} ${fix.field}: ${String((error as Error)?.message ?? error)}`);
    }
  }

  // Ledger lines: one note at a time, all of its fixes in a single write; a line that is no longer the planned one is skipped.
  const lineFixes = planned.filter((p): p is Extract<Planned, { kind: "line" }> => p.kind === "line").map(p => p.fix);
  const byPath = new Map<string, LineFix[]>();
  for (const fix of lineFixes) byPath.set(fix.path, [...(byPath.get(fix.path) ?? []), fix]);
  for (const [path, fixes] of byPath) {
    if (!deps.processText) { result.errors.push(`${path}: この環境では家計簿の行を直せません`); continue; }
    try {
      const done: LineFix[] = [];
      await deps.processText(path, content => {
        let text = content;
        done.length = 0;                        // the callback may run again
        for (const fix of fixes) {
          const r = applyLineFix(text, fix);
          if (r.changed) { text = r.content; done.push(fix); }
        }
        return text;
      });
      result.applied += done.length;
      result.stale += fixes.length - done.length;
      for (const fix of done) result.entries.push({ type: "line", path, line: fix.line, before: fix.before, after: fix.after, kind: fix.kind, reason: fix.reason });
    } catch (error) {
      result.errors.push(`${path}: ${String((error as Error)?.message ?? error)}`);
    }
  }
  return result;
}

async function remember(deps: Deps, source: LogBatch["source"], entries: LogEntry[]): Promise<void> {
  if (entries.length === 0) return;
  const log = await deps.loadLog();
  log.batches.push({ at: deps.now(), source, entries: entries.slice(0, MAX_ENTRIES) });
  while (log.batches.length > MAX_BATCHES) log.batches.shift();
  await deps.saveLog(log);
}

/** Startup run: applies safe fixes without asking, never more than AUTO_LIMIT at once. */
export async function runAuto(deps: Deps, options: Options = { ledgerLines: false }): Promise<Record<string, unknown>> {
  const { fixes } = await plan(deps, options);
  if (fixes.length === 0) return { status: "clean" };
  if (fixes.length > AUTO_LIMIT) {
    deps.notify(`Doctor自動修正: 候補が${fixes.length}件と多いため、自動では適用しませんでした。コマンド「Run safe fixes now」で内容を確認してください。`);
    return { status: "too-many", planned: fixes.length };
  }
  const result = await apply(deps, fixes);
  try { await remember(deps, "startup", result.entries); } catch { /* the fixes are applied; a lost log entry must not hide that */ }
  if (result.applied > 0 || result.errors.length > 0) {
    deps.notify(`Doctor自動修正: ${result.applied}件を修正しました` +
      (result.stale ? `（${result.stale}件は変更済みのためskip）` : "") +
      (result.errors.length ? `（${result.errors.length}件でエラー）` : "") +
      "。元に戻すにはコマンド「Undo last Doctor fix」を使います。");
  }
  return { status: "applied", planned: fixes.length, applied: result.applied, stale: result.stale, errors: result.errors };
}

const display = (value: unknown) => value === null || value === undefined || value === "" ? "(未設定)" : String(value);
const previewLabel = (p: Planned) => p.kind === "field"
  ? `${p.fix.path} | ${p.fix.field} | ${display(p.fix.before)} → ${display(p.fix.after)} | ${p.fix.reason}`
  : `${p.fix.path} | ${p.fix.line}行目 | ${p.fix.before.trim()} → ${p.fix.after.trim()} | ${p.fix.reason}`;

/** Manual run: shows every before / after and asks before writing (same flow as the legacy command). */
export async function runManual(deps: InteractiveDeps, options: Options = { ledgerLines: true }): Promise<Record<string, unknown>> {
  const { fixes, report } = await plan(deps, options);
  if (fixes.length === 0) {
    deps.notify("System Doctor: 安全に自動修正できる候補はありません。");
    return { planned: 0, applied: 0, stale: 0, errors: [] };
  }
  const all = { mode: "all" as const };
  const choices: Array<typeof all | { mode: "one"; fix: Planned }> = [all, ...fixes.map(fix => ({ mode: "one" as const, fix }))];
  const selected = await deps.choose("System Doctor Safe Fix — before / afterを確認",
    [`✅ 安全候補を全件適用 (${fixes.length}件)`, ...fixes.map(previewLabel)], choices);
  if (!selected) return { planned: fixes.length, applied: 0, stale: 0, errors: [], cancelled: true };

  const selectedFixes = selected.mode === "all" ? fixes : [selected.fix];
  const confirmed = await deps.choose(`${selectedFixes.length}件の安全修正を適用しますか？`, ["適用する", "キャンセル"], [true, false]);
  if (!confirmed) return { planned: fixes.length, applied: 0, stale: 0, errors: [], cancelled: true };

  const result = await apply(deps, selectedFixes);
  try { await remember(deps, "manual", result.entries); } catch { /* see runAuto */ }
  const after = (await plan(deps, options)).report;
  deps.notify(`Safe Fix: ${result.applied}件適用 / ${result.stale}件競合skip / ${result.errors.length}件エラー。` +
    ` Doctor: error ${report.summary.errors}→${after.summary.errors}, warning ${report.summary.warnings}→${after.summary.warnings}`);
  return { planned: fixes.length, selected: selectedFixes.length, applied: result.applied, stale: result.stale, errors: result.errors };
}

/** Restores what the last batch replaced, unless it was changed again since. */
export async function undoLast(deps: Deps): Promise<Record<string, unknown>> {
  const log = await deps.loadLog();
  const batch = log.batches[log.batches.length - 1];
  if (!batch) {
    deps.notify("Doctor: 元に戻せる自動修正の記録がありません。");
    return { status: "nothing" };
  }
  let restored = 0, skipped = 0;
  const errors: string[] = [];

  for (const entry of [...batch.entries].reverse()) {
    if (entry.type === "line") continue;
    const file = deps.fileByPath(entry.path);
    if (!file || file.extension !== "md") { skipped += 1; continue; }
    try {
      let did = false;
      await deps.update(file, fm => {
        if (String(fm[entry.field]) !== String(entry.after)) return; // changed again since: leave it alone
        if (entry.hadField) fm[entry.field] = entry.original; else delete fm[entry.field];
        did = true;
      });
      if (did) restored += 1; else skipped += 1;
    } catch (error) {
      errors.push(`${entry.path} ${entry.field}: ${String((error as Error)?.message ?? error)}`);
    }
  }

  const lineEntries = batch.entries.filter((e): e is LineEntry => e.type === "line");
  const byPath = new Map<string, LineEntry[]>();
  for (const entry of lineEntries) byPath.set(entry.path, [...(byPath.get(entry.path) ?? []), entry]);
  for (const [path, entries] of byPath) {
    if (!deps.processText) { skipped += entries.length; continue; }
    try {
      let did = 0;
      await deps.processText(path, content => {
        let text = content;
        did = 0;
        for (const entry of [...entries].reverse()) {
          const r = revertLineFix(text, { path, line: entry.line, before: entry.before, after: entry.after, kind: entry.kind as LineFix["kind"], reason: entry.reason });
          if (r.changed) { text = r.content; did += 1; }
        }
        return text;
      });
      restored += did; skipped += entries.length - did;
    } catch (error) {
      errors.push(`${path}: ${String((error as Error)?.message ?? error)}`);
    }
  }

  if (errors.length === 0) {
    log.batches.pop();
    await deps.saveLog(log);
  }
  deps.notify(`Doctor: ${restored}件を元に戻しました（${skipped}件は変更済みのためskip${errors.length ? `、${errors.length}件でエラー` : ""}）。`);
  return { status: "undone", restored, skipped, errors };
}
