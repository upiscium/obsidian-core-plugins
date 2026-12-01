// Live preview of what "Reschedule Task" would write, shown in the form before confirming.
import { buildReschedulePatch, normalizeDateKey } from "../../../packages/shared/src/schedule";
import type { Choice } from "./reschedule-flow";

export interface Preview {
  due: string;
  start: string;
  /** Set when confirming would be rejected (invalid date, Start after Due, ...). */
  error: string | null;
}

const show = (value: unknown) => normalizeDateKey(value) ?? (value ? String(value) : "未設定");

function field(kind: "due" | "start", current: unknown, choice: Choice, today: string): string {
  const preset = kind === "due" ? choice.duePreset : choice.startPreset;
  if (preset === "keep") return `変更なし（${show(current)}）`;
  try {
    // Resolve this field alone so a conflict with the other field does not hide its value.
    const patch = buildReschedulePatch({
      currentStart: null, currentDue: null,
      duePreset: kind === "due" ? choice.duePreset : "keep",
      startPreset: kind === "start" ? choice.startPreset : "keep",
      customDue: choice.customDue, customStart: choice.customStart, today
    });
    const value = patch[kind];
    return value ? `${show(current)} → ${value}` : `${show(current)} → 未設定`;
  } catch (error) {
    return error instanceof Error ? error.message : "日付を確認してください";
  }
}

export function previewReschedule(initial: { start: unknown; due: unknown }, choice: Choice, today: string): Preview {
  let error: string | null = null;
  try {
    buildReschedulePatch({
      currentStart: initial.start, currentDue: initial.due,
      startPreset: choice.startPreset, duePreset: choice.duePreset,
      customStart: choice.customStart, customDue: choice.customDue, today
    });
  } catch (e) {
    error = e instanceof Error ? e.message : "日付を確認してください";
  }
  return { due: field("due", initial.due, choice, today), start: field("start", initial.start, choice, today), error };
}
