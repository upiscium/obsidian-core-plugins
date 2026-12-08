// Port of ObsidianCore `knowledge_meta_utils.js` (statuses, labels and ordering of Knowledge notes).
const STATUS_LABELS: Record<string, string> = { active: "✅ 有効", outdated: "⚠️ 古い", archived: "📦 アーカイブ", deleted: "🗑️ 削除" };
const STATUS_ORDER: Record<string, number> = { active: 0, outdated: 1, archived: 2, deleted: 3 };
const CATEGORY_LABELS: Record<string, string> = { explanation: "解説", manual: "マニュアル", troubleshooting: "トラブルシューティング", spec: "仕様", reference: "リファレンス", summary: "要約", none: "▫️" };
const MATURITY_LABELS: Record<string, string> = { seed: "🌱 断片", draft: "📝 下書き", verified: "✅ 確認済み", stable: "📌 安定", none: "▫️" };
const SOURCE_TYPE_LABELS: Record<string, string> = { self: "自分の整理", official: "公式資料", paper: "論文", book: "書籍", web: "Web", other: "その他", none: "▫️" };

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
export function normalizeStatus(value: unknown): string | null { const key = String(value ?? "").trim(); return has(STATUS_LABELS, key) ? key : null; }
function normalizeOptional(value: unknown, labels: Record<string, string>): string | null {
  if (value === null || value === undefined || value === "") return "none";
  const key = String(value).trim();
  return has(labels, key) && key !== "none" ? key : null;
}
export const normalizeCategory = (v: unknown) => normalizeOptional(v, CATEGORY_LABELS);
export const normalizeMaturity = (v: unknown) => normalizeOptional(v, MATURITY_LABELS);
export const normalizeSourceType = (v: unknown) => normalizeOptional(v, SOURCE_TYPE_LABELS);
const labelFor = (value: unknown, normalize: (v: unknown) => string | null, labels: Record<string, string>) => {
  const key = normalize(value);
  return key ? labels[key] : `❓ ${String(value ?? "")}`;
};
export const statusLabel = (v: unknown) => labelFor(v, normalizeStatus, STATUS_LABELS);
export const statusOrder = (v: unknown) => { const key = normalizeStatus(v); return key ? STATUS_ORDER[key] : 999; };
export const categoryLabel = (v: unknown) => labelFor(v, normalizeCategory, CATEGORY_LABELS);
export const maturityLabel = (v: unknown) => labelFor(v, normalizeMaturity, MATURITY_LABELS);
export const sourceTypeLabel = (v: unknown) => labelFor(v, normalizeSourceType, SOURCE_TYPE_LABELS);
export const isArchivedStatus = (v: unknown) => normalizeStatus(v) === "archived";
export const isHiddenStatus = (v: unknown) => normalizeStatus(v) === "deleted";
