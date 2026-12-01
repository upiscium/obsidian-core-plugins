// Replacement for the legacy `moment(value, ["YYYY-MM-DD", moment.ISO_8601], true)` check.
// Accepted: calendar-valid YYYY-MM-DD, YYYYMMDD, and ISO 8601 date-time with `T` or a space,
// optional seconds / fraction / offset. Not covered (documented divergence): ISO week dates
// and ordinal dates such as 2026-W48-1 or 2026-335.

function validCalendarDate(year: number, month: number, day: number): boolean {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1];
}

function validTime(h: number, m: number, s: number): boolean {
  return (h < 24 && m < 60 && s < 60) || (h === 24 && m === 0 && s === 0);
}

/** Returns the `YYYY-MM-DD` date part if `value` is a strict date, otherwise null. */
export function asDate(value: unknown): string | null {
  if (!value) return null;
  const text = typeof value === "number" ? String(value) : value;
  if (typeof text !== "string") return null;
  const match = /^(\d{4})-?(\d{2})-?(\d{2})(?:[T ](\d{2}):?(\d{2})(?::?(\d{2})(?:[.,]\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)?)?$/.exec(text);
  if (!match) return null;
  // Mixed separators (e.g. 2026-1101) are not valid ISO 8601.
  const dashed = text.slice(4, 5) === "-";
  if (dashed !== (text.slice(7, 8) === "-")) return null;
  const [, y, mo, d, h, mi, s] = match;
  if (!validCalendarDate(Number(y), Number(mo), Number(d))) return null;
  if (h !== undefined && !validTime(Number(h), Number(mi), Number(s ?? 0))) return null;
  return `${y}-${mo}-${d}`;
}
