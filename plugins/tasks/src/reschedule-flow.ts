// Framework-free flow of "Reschedule Task". The Obsidian adapter (main.ts) supplies `Deps`;
// tests supply fakes. The only write is `deps.update`, limited to `start` / `due`.
import { applyReschedulePatch, buildReschedulePatch, type ReschedulePatch } from "../../../packages/shared/src/schedule";

export interface TaskFileRef { path: string; extension: string }
export type Frontmatter = Record<string, unknown>;

export interface Choice {
  duePreset: string; startPreset: string;
  customDue: string | null; customStart: string | null;
}

export interface Deps {
  activeFile(): TaskFileRef | null;
  frontmatter(file: TaskFileRef): Frontmatter | null | undefined;
  /** Ask the user. Resolves null when cancelled. */
  ask(initial: { start: unknown; due: unknown }, today: string): Promise<Choice | null>;
  today(): string;
  /** Runs `mutate` on the live frontmatter of `file` (Obsidian: `processFrontMatter`). */
  update(file: TaskFileRef, mutate: (frontmatter: Frontmatter) => void): Promise<void>;
  notify(message: string): void;
}

export type Result =
  | { status: "updated"; patch: ReschedulePatch }
  | { status: "unchanged" | "cancelled" | "rejected"; reason?: string };

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export async function rescheduleTask(deps: Deps): Promise<Result> {
  const file = deps.activeFile();
  if (!file || file.extension !== "md") {
    deps.notify("Taskファイルを開いてから実行してください。");
    return { status: "rejected", reason: "no-active-markdown" };
  }
  const fm = deps.frontmatter(file) ?? {};
  if (String(fm.type ?? "") !== "task") {
    deps.notify("現在のファイルはTaskではありません。");
    return { status: "rejected", reason: "not-a-task" };
  }
  const initial = { start: fm.start, due: fm.due };

  let choice: Choice | null;
  try {
    choice = await deps.ask(initial, deps.today());
  } catch {
    deps.notify("Taskの日程変更に失敗しました。");
    return { status: "rejected", reason: "ask-failed" };
  }
  if (!choice) return { status: "cancelled" };

  let patch;
  try {
    patch = buildReschedulePatch({
      currentStart: initial.start, currentDue: initial.due,
      startPreset: choice.startPreset, duePreset: choice.duePreset,
      customStart: choice.customStart, customDue: choice.customDue,
      today: deps.today()
    });
  } catch (error) {
    deps.notify(error instanceof Error ? error.message : "Taskの日程変更に失敗しました。");
    return { status: "rejected", reason: "invalid" };
  }
  if (Object.keys(patch).length === 0) {
    deps.notify("Taskの日程に変更はありません。");
    return { status: "unchanged" };
  }

  // The note may have changed while the user was choosing.
  if (deps.activeFile() !== file) {
    deps.notify("対象のTaskが変わったため、日程を変更しませんでした。");
    return { status: "rejected", reason: "stale-file" };
  }
  try {
    await deps.update(file, live => {
      if (String(live.type ?? "") !== "task" || !sameValue(live.start, initial.start) || !sameValue(live.due, initial.due)) {
        throw new StaleError();
      }
      applyReschedulePatch(live, patch);
    });
  } catch (error) {
    if (error instanceof StaleError) {
      deps.notify("選択中にTaskが変更されたため、日程を変更しませんでした。もう一度実行してください。");
      return { status: "rejected", reason: "stale-content" };
    }
    deps.notify("Taskの日程変更に失敗しました。");
    return { status: "rejected", reason: "write-failed" };
  }
  deps.notify("Taskの日程を更新しました。");
  return { status: "updated", patch };
}

class StaleError extends Error {}
