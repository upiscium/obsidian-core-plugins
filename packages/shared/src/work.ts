// Port of the pure parts of ObsidianCore `add_work.js` (Work records in a Monthly Note).
// Behavior must stay identical (parity-tested against the original).
export const MONTHLY_FOLDER = "01-MonthlyNote";
export const WORK_HEADING = "# 今月の勤務";

export function parseWorkDuration(value: unknown): number | null {
  const match = String(value ?? "").trim().match(/^(\d{1,2}):([0-5]\d)$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 24 || (hours === 24 && minutes !== 0)) return null;
  const total = hours * 60 + minutes;
  return total > 0 ? total : null;
}

export function formatWorkDuration(value: unknown): string {
  const total = Number(value);
  if (!Number.isInteger(total) || total < 0) return "0m";
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (hours && minutes) return `${hours}h ${minutes}m`;
  if (hours) return `${hours}h`;
  return `${minutes}m`;
}

export function normalizeWorkplaceInput(value: unknown): string | null {
  const workplace = String(value ?? "").trim();
  return workplace && !/[\[\]\u0000-\u001f]/.test(workplace) ? workplace : null;
}

export function buildWorkRecord(date: string, workMin: number, workplace: unknown): string {
  const normalized = normalizeWorkplaceInput(workplace);
  if (normalized === null) throw new TypeError("A valid Workplace is required");
  return `- [date:: ${date}] [workplace:: ${normalized}] [work_min:: ${workMin}]`;
}

export function appendWorkRecord(content: unknown, record: string): string {
  const source = String(content ?? "");
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/);
  const headingIndex = lines.findIndex(line => line.trim() === WORK_HEADING);

  if (headingIndex < 0) {
    const trimmedEnd = source.replace(/[\r\n]+$/, "");
    return `${trimmedEnd}${trimmedEnd ? eol + eol : ""}${WORK_HEADING}${eol}${record}${eol}`;
  }

  let sectionEnd = headingIndex + 1;
  while (sectionEnd < lines.length && !/^#{1,6}\s+/.test(lines[sectionEnd])) sectionEnd += 1;

  let insertAt = sectionEnd;
  while (insertAt > headingIndex + 1 && lines[insertAt - 1].trim() === "") insertAt -= 1;
  lines.splice(insertAt, 0, record);
  return lines.join(eol);
}

/** `YYYY-MM-DD` that is a real calendar date (the legacy code used `moment(date, "YYYY-MM-DD", true)`). */
export function isRealDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}
