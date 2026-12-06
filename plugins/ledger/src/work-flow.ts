// "Add Work": record a work session in the Monthly Note. One form instead of five prompts, same
// validation, same messages, same record line and insertion point as ObsidianCore add_work.js.
import { MONTHLY_FOLDER, appendWorkRecord, buildWorkRecord, formatWorkDuration, isRealDate, parseWorkDuration } from "../../../packages/shared/src/work";
import {
  type RegFile, type RegistryState, type RegistryVault, readRegistry, registerWorkplace
} from "../../../packages/shared/src/workplace-registry";

export interface Deps {
  vault: RegistryVault & { getFileByPath(path: string): RegFile | null; process(file: RegFile, update: (source: string) => string): Promise<unknown> };
  notify(message: string): void;
}

export type WorkplaceChoice =
  | { kind: "existing"; name: string }
  | { kind: "new"; name: string; makeDefault: boolean };

export interface WorkInput {
  /** Empty means `defaultDate` (the legacy prompt did the same). */
  date: string; duration: string; workplace: WorkplaceChoice | null; defaultDate?: string
}

export type Result =
  | { status: "recorded"; date: string; workplace: string; work_min: number; target_path: string }
  | { status: "rejected"; reason: string };

const rejected = (deps: Deps, reason: string, message: string): Result => { deps.notify(message); return { status: "rejected", reason }; };

/** What the form needs: registered Workplaces, the default first (same order as the legacy selector). */
export async function workplaceOptions(vault: RegistryVault): Promise<RegistryState & { ordered: string[] }> {
  const state = await readRegistry(vault);
  const ordered = [...state.workplaces].sort((a, b) => {
    if (a === state.default_workplace) return -1;
    if (b === state.default_workplace) return 1;
    return a.localeCompare(b);
  });
  return { ...state, ordered };
}

export async function recordWork(deps: Deps, input: WorkInput): Promise<Result> {
  const date = String(input.date ?? "").trim() || String(input.defaultDate ?? "").trim();
  if (!isRealDate(date)) return rejected(deps, "invalid-date", "勤務日はYYYY-MM-DD形式の実在する日付にしてください。");

  const workMin = parseWorkDuration(input.duration);
  if (workMin === null) return rejected(deps, "invalid-duration", "勤務時間は0:01〜24:00のH:MM形式で入力してください。");

  const year = date.slice(0, 4);
  const month = date.slice(0, 7);
  const targetPath = `${MONTHLY_FOLDER}/${year}/${month}.md`;
  const targetFile = deps.vault.getFileByPath(targetPath);
  if (!targetFile) return rejected(deps, "no-monthly-note", `対象のMonthly Noteが見つかりません:\n${targetPath}`);

  let workplace: string;
  try {
    const choice = input.workplace;
    if (!choice) return { status: "rejected", reason: "no-workplace" };
    const state = await readRegistry(deps.vault); // a corrupt registry is reported before anything else
    if (choice.kind === "new") {
      // The very first Workplace always becomes the default (as in the legacy flow).
      const first = state.workplaces.length === 0 && state.default_workplace === null;
      const result = await registerWorkplace(deps.vault, choice.name, first ? true : choice.makeDefault);
      deps.notify(result.created ? "勤務先を登録しました: " + result.name : "既に登録済みの勤務先です: " + result.name);
      workplace = result.name;
    } else {
      if (!state.workplaces.includes(choice.name)) throw new Error("無効な勤務先選択です。");
      workplace = choice.name;
    }
  } catch (error) {
    const message = String((error as Error)?.message ?? error);
    // An invalid new name is reported like the legacy prompt flow did; storage problems get the settings hint.
    if (message === "勤務先名が不正です。") return rejected(deps, "invalid-workplace", "勤務先名が不正です。空欄、角括弧、改行は使用できません。");
    return rejected(deps, "registry-failed", "勤務先設定の読込・保存に失敗しました。96-Global/01-workplace/workplaces.jsonを確認してください。");
  }

  const record = buildWorkRecord(date, workMin, workplace);
  try {
    // `vault.process` serializes writes on this client; it is not a lock across synchronized devices.
    await deps.vault.process(targetFile, current => appendWorkRecord(current, record));
  } catch {
    return rejected(deps, "write-failed", "勤務時間を記録できませんでした。");
  }
  deps.notify(`勤務時間を記録しました: ${date} / ${workplace} / ${formatWorkDuration(workMin)}`);
  return { status: "recorded", date, workplace, work_min: workMin, target_path: targetPath };
}
