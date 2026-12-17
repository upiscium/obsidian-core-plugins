// "Migrate Task dependency blocks": in existing Task notes, the Dataview block that draws the Dependency section
//   ```dvjs
//   await dv.view("98-System/04-view/task_dependencies");
//   ```
// becomes the views plugin's ```core-task-dependencies block. Only that exact block, only in Task notes under 02-Task,
// only when it appears once. Shown first, confirmed, checked again at write time, and recorded so it can be undone.
const LEGACY = /```dvjs[ \t]*(\r?\n)[ \t]*await dv\.view\("98-System\/04-view\/task_dependencies"\);?[ \t]*\r?\n```/;
const MIGRATED = /```core-task-dependencies[ \t]*(\r?\n)```/;
const MENTIONS = /task_dependencies/;

/** The note with the block replaced, and the block exactly as it was (kept so the change can be undone byte for byte). */
export const toNewBlock = (content: string): { next: string; original: string } | null => {
  if (count(content, LEGACY) !== 1) return null;
  const original = (LEGACY.exec(content) as RegExpExecArray)[0];
  return { next: content.replace(LEGACY, (_m, eol: string) => "```core-task-dependencies" + eol + "```"), original };
};
/** Undo: the migrated block goes back to `original` (or the standard legacy block when none was recorded). */
export const toLegacyBlock = (content: string, original?: string): string | null => count(content, MIGRATED) === 1
  ? content.replace(MIGRATED, (_m, eol: string) => original ?? ("```dvjs" + eol + 'await dv.view("98-System/04-view/task_dependencies");' + eol + "```")) : null;
function count(content: string, pattern: RegExp): number { return (content.match(new RegExp(pattern.source, "g")) ?? []).length; }

export interface Entry { path: string; original: string }
export interface Batch { at: string; entries: Entry[] }
export interface Log { batches: Batch[] }
export interface Deps {
  markdownFiles(): { path: string }[];
  frontmatter(path: string): Record<string, unknown> | null | undefined;
  readText(path: string): Promise<string>;
  /** `vault.process`: replaces the text of one note in one step. */
  processText(path: string, update: (content: string) => string): Promise<void>;
  loadLog(): Promise<Log>;
  saveLog(log: Log): Promise<void>;
  confirm(info: { count: number; sample: string[]; skipped: string[] }): Promise<boolean>;
  now(): string;
  notify(message: string): void;
}

const isTaskNote = (deps: Deps, path: string) => path.startsWith("02-Task/") && path.endsWith(".md") && deps.frontmatter(path)?.type === "task";
const MAX_BATCHES = 5;

export async function plan(deps: Deps): Promise<{ targets: string[]; skipped: string[] }> {
  const targets: string[] = [], skipped: string[] = [];
  for (const { path } of deps.markdownFiles()) {
    if (!isTaskNote(deps, path)) continue;
    const content = await deps.readText(path);
    if (toNewBlock(content) !== null) targets.push(path);
    else if (MENTIONS.test(content) && !MIGRATED.test(content)) skipped.push(path);   // mentions the view in some other form: left alone
  }
  return { targets: targets.sort(), skipped: skipped.sort() };
}

export async function migrate(deps: Deps): Promise<{ migrated: number; changedSince: number }> {
  const { targets, skipped } = await plan(deps);
  if (targets.length === 0) { deps.notify("移行する Task ノートはありません。"); return { migrated: 0, changedSince: 0 }; }
  if (!(await deps.confirm({ count: targets.length, sample: targets.slice(0, 10), skipped: skipped.slice(0, 10) }))) { deps.notify("移行をキャンセルしました。"); return { migrated: 0, changedSince: 0 }; }
  const done: Entry[] = [];
  let changedSince = 0;
  for (const path of targets) {
    let entry: Entry | null = null;
    try {
      await deps.processText(path, content => { const r = toNewBlock(content); if (r === null) return content; entry = { path, original: r.original }; return r.next; });
    } catch { entry = null; }
    if (entry) done.push(entry); else changedSince += 1;     // edited since the preview (or could not be written): left as it was
  }
  if (done.length > 0) {
    const log = await deps.loadLog();
    await deps.saveLog({ batches: [...log.batches, { at: deps.now(), entries: done }].slice(-MAX_BATCHES) });
  }
  deps.notify(`Task の依存関係ブロックを移行しました: ${done.length} 件${changedSince ? `（確認後に変更されていた ${changedSince} 件はそのまま）` : ""}`);
  return { migrated: done.length, changedSince };
}

export async function undoLast(deps: Deps): Promise<{ restored: number; skipped: number }> {
  const log = await deps.loadLog();
  const batch = log.batches.at(-1);
  if (!batch) { deps.notify("取り消せる移行がありません。"); return { restored: 0, skipped: 0 }; }
  let restored = 0, skipped = 0;
  for (const { path, original } of batch.entries) {
    let applied = false;
    try {
      await deps.processText(path, content => { const prev = toLegacyBlock(content, original); if (prev === null) return content; applied = true; return prev; });
    } catch { applied = false; }
    if (applied) restored += 1; else skipped += 1;
  }
  await deps.saveLog({ batches: log.batches.slice(0, -1) });
  deps.notify(`移行を取り消しました: ${restored} 件${skipped ? `（${skipped} 件は変更されていたため、そのまま）` : ""}`);
  return { restored, skipped };
}
