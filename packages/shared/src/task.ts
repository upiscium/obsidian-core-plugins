// Port of the parts of ObsidianCore `task_meta_utils.js` used by Task commands.
const STATUS_LABELS: Record<string, string> = {
  todo: "⬜ 未着手", doing: "🏃 進行中", done: "✅ 完了", cancelled: "🚫 キャンセル"
};
const STATUS_ORDER: Record<string, number> = { doing: 0, todo: 1, done: 2, cancelled: 3 };

export function normalizeTaskStatus(value: unknown): string | null {
  const key = String(value ?? "").trim();
  return Object.prototype.hasOwnProperty.call(STATUS_LABELS, key) ? key : null;
}
export const isTaskType = (value: unknown) => String(value ?? "") === "task";
export function isTaskActionableStatus(value: unknown): boolean {
  const status = normalizeTaskStatus(value);
  return status === "todo" || status === "doing";
}
export function taskStatusLabel(value: unknown): string {
  const key = normalizeTaskStatus(value);
  return key ? STATUS_LABELS[key] : `❓ ${String(value ?? "")}`;
}
export function taskStatusOrder(value: unknown): number {
  const key = normalizeTaskStatus(value);
  return key ? STATUS_ORDER[key] : 999;
}
export function stripTaskTimestamp(name: string): string {
  return String(name)
    .replace(/^\d{8}-\d{6}-\d{3}-/, "")
    .replace(/^\d{8}-\d{4}-/, "")
    .replace(/^\d{8}_\d{4}_/, "")
    .replace(/^\d{12}[\s_-]+/, "")
    .replace(/^[\s_-]+|[\s_-]+$/g, "")
    .trim();
}
