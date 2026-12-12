// The Subscription table (`subscription_table.js`, `subscription_view_utils.js`): pages in, a ViewModel out.
import { type Cell, type Page, type ViewModel, linkCell } from "../../../packages/shared/src/views-model";

const name = (p: Page) => String(p.name ?? p.file.name ?? "");
export const stateLabel = (enabled: unknown) => (enabled ? "🟢 有効" : "⚪ 終了");

// Whole-JPY ceiling with decimal integer arithmetic (a binary float can land just above an exact integer).
function ceilYenFromUsd(amount: number, rate: unknown): number | null {
  const centsNumber = amount * 100;
  const cents = Math.round(centsNumber);
  if (!Number.isSafeInteger(cents) || Math.abs(centsNumber - cents) > 1e-7) return null;
  const match = String(rate).match(/^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i);
  if (!match) return null;
  const digits = (match[1] + (match[2] ?? "")).replace(/^0+(?=\d)/, "");
  const exponent = Number(match[3] ?? 0) - (match[2]?.length ?? 0);
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 18) return null;
  const numerator = BigInt(digits) * (exponent >= 0 ? 10n ** BigInt(exponent) : 1n);
  const denominator = 100n * (exponent < 0 ? 10n ** BigInt(-exponent) : 1n);
  const yen = (BigInt(cents) * numerator + denominator - 1n) / denominator;
  return yen <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(yen) : null;
}

export function amountLabel(sub: Record<string, unknown>): string {
  const raw = sub.amount;
  if (raw == null || String(raw).trim() === "") return "金額不正";
  const amount = Number(String(raw).replace(/,/g, "").trim());
  if (!Number.isFinite(amount) || amount < 0) return "金額不正";
  const currency = sub.currency === undefined ? "JPY" : String(sub.currency ?? "").trim().toUpperCase();
  if (currency === "JPY") return `¥${amount.toLocaleString("ja-JP")}`;
  if (currency === "USD") {
    if (Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-7) return "金額不正";
    const dollars = amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (sub.exchange_rate_mode === "auto") return `${dollars}（課金時に自動円換算）`;
    const rawRate = sub.exchange_rate_jpy_per_usd;
    const rate = rawRate == null || String(rawRate).trim() === "" ? NaN : Number(String(rawRate).replace(/,/g, "").trim());
    if (!Number.isFinite(rate) || rate <= 0) return `$${dollars}（円換算レート未設定）`;
    const yen = ceilYenFromUsd(amount, rate);
    if (yen == null) return `$${dollars}（円換算額不正）`;
    return `$${dollars}（約¥${yen.toLocaleString("ja-JP")}）`;
  }
  return "通貨不正";
}

export function cycleLabel(sub: Record<string, unknown>): Cell {
  const cycle = sub.cycle;
  if (cycle === "monthly") return "毎月";
  if (cycle === "yearly") return `年1回（${String(sub.payment_month)}月）`;
  if (cycle === "interval") return `${String(sub.interval_months)}か月ごと`;
  return cycle == null ? "" : String(cycle);
}

const cmp = (a: unknown, b: unknown) => ((a as never) < (b as never) ? -1 : (a as never) > (b as never) ? 1 : 0);
const text = (v: unknown): Cell => (v == null ? "" : typeof v === "number" ? v : String(v));

export function subscriptionTable(pages: Page[]): ViewModel {
  const rows = pages.filter(p => p.file.path.startsWith("96-Global/00-subscription/") && p.type === "subscription")
    .sort((a, b) => cmp(Boolean(b.enabled), Boolean(a.enabled)) || cmp(a.name, b.name));
  return { kind: "table", headers: ["サブスク", "状態", "金額", "周期", "開始", "カテゴリ"],
    rows: rows.map(p => [linkCell(p.file.path, name(p)), stateLabel(p.enabled), amountLabel(p), cycleLabel(p), text(p.start), text(p.category)]) };
}
