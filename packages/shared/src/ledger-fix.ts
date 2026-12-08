// "Safe" repairs of household-ledger lines in the Monthly Notes: only rewrites of a value into the plain
// form the views already read, when the intended value is unambiguous. Nothing is ever deleted or guessed.
//   - an amount written with `,` / `円` / `¥` / thousands spaces / full-width digits  ->  plain digits
//   - a date written `2026/12/1`, `2026.12.01`, `2026-1-5`, full-width                ->  `YYYY-MM-DD` (only if it is a real date)
import { parseInlineFields } from "./ledger-aggregate";
import { isRealDate } from "./work";

export interface LineFix { path: string; line: number; before: string; after: string; kind: "normalize-amount" | "normalize-date"; reason: string }

/** The plain form of an amount, or null when it is already plain, not a number, or ambiguous. */
export function canonicalAmount(raw: string): string | null {
  const text = raw.normalize("NFKC").trim();
  let s = text.replace(/^[¥￥]\s*/, "").replace(/\s*円$/, "").trim();
  if (!s) return null;
  if (/^\d{1,3}([, ]\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/[, ]/g, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  if (!(Number(s) > 0)) return null;
  return s === raw ? null : s;
}

/** `YYYY-MM-DD` for a date written with `/` `.` or unpadded numbers, or null. */
export function canonicalDate(raw: string): string | null {
  const m = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/.exec(raw.normalize("NFKC").trim());
  if (!m) return null;
  const date = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  return isRealDate(date) && date !== raw ? date : null;
}

function rewrite(line: string): { after: string; kinds: Array<LineFix["kind"]> } {
  const kinds: Array<LineFix["kind"]> = [];
  const after = line.replace(/\[(date|expense|income)::(\s*)([^\]]*?)(\s*)\]/g, (whole, key: string, lead: string, value: string, trail: string) => {
    const next = key === "date" ? canonicalDate(value) : canonicalAmount(value);
    if (next === null) return whole;
    kinds.push(key === "date" ? "normalize-date" : "normalize-amount");
    return `[${key}::${lead}${next}${trail}]`;
  });
  return { after, kinds };
}

export function planLedgerLineFixes(path: string, content: string): LineFix[] {
  const fixes: LineFix[] = [];
  const lines = String(content ?? "").split(/\r?\n/);
  let fence: string | null = null;
  lines.forEach((line, index) => {
    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) { if (fence === null) fence = fenceMatch[1][0]; else if (fenceMatch[1][0] === fence) fence = null; return; }
    if (fence !== null || !/^\s*(?:[-*+]|\d+[.)])\s+/.test(line)) return;
    const fields = parseInlineFields(line);
    if (!("expense" in fields || "income" in fields || "work_min" in fields)) return;   // only ledger / work lines
    const { after, kinds } = rewrite(line);
    if (after === line) return;
    const amount = kinds.includes("normalize-amount"), date = kinds.includes("normalize-date");
    fixes.push({
      path, line: index + 1, before: line, after, kind: amount ? "normalize-amount" : "normalize-date",
      reason: [amount ? "金額を数字だけの形に直す" : "", date ? "日付を YYYY-MM-DD の形に直す" : ""].filter(Boolean).join("・")
    });
  });
  return fixes;
}

function replaceLine(content: string, fix: LineFix, from: string, to: string): { content: string; changed: boolean } {
  const tokens = String(content ?? "").split(/(\r\n|\n)/);   // keeps each line ending exactly as it was
  const at = (fix.line - 1) * 2;
  if (tokens[at] !== from) return { content, changed: false };  // the line is no longer what was planned: never overwrite
  tokens[at] = to;
  return { content: tokens.join(""), changed: true };
}
export const applyLineFix = (content: string, fix: LineFix) => replaceLine(content, fix, fix.before, fix.after);
export const revertLineFix = (content: string, fix: LineFix) => replaceLine(content, fix, fix.after, fix.before);
