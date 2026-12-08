// Port of ObsidianCore `idea_meta_utils.js` (the parts Doctor needs).
type Frontmatter = Record<string, unknown>;

const STATUSES = new Set(["active", "adopted", "archived"]);

export function normalizeIdeaStatus(value: unknown): string | null {
  const key = String(value ?? "").trim();
  return STATUSES.has(key) ? key : null;
}
export const isActiveIdea = (value: unknown) => normalizeIdeaStatus(value) === "active";
export const isAdoptedIdea = (value: unknown) => normalizeIdeaStatus(value) === "adopted";

export function isStringArray(value: unknown): boolean {
  return Array.isArray(value) && value.every(item => typeof item === "string");
}

// Missing / null / empty scalars all mean "absent".
export function hasAdoptionValue(value: unknown): boolean {
  return value !== null && value !== undefined && value !== "";
}

export function adoptionState(fm: Frontmatter): "complete" | "partial" | "legacy" | "none" {
  const project = hasAdoptionValue(fm.adopted_project);
  const date = hasAdoptionValue(fm.adopted_at);
  if (project && date) return "complete";
  if (project || date) return "partial";
  return isAdoptedIdea(fm.status) ? "legacy" : "none";
}

export function normalizeAdoptionDate(value: unknown): string | null {
  if (typeof value !== "string" || value.length !== 10 || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1] ? value : null;
}

const IDEA_LABELS: Record<string, string> = { active: "💡 Active", adopted: "✅ Adopted", archived: "📦 Archived" };
export function ideaStatusLabel(value: unknown): string {
  const key = normalizeIdeaStatus(value);
  return key ? IDEA_LABELS[key] : `❓ ${String(value ?? "")}`;
}
