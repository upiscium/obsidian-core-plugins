// Ports of ObsidianCore `note_meta_utils.js` and `knowledge_meta_utils.js` (validation subset).
const NOTE_LIFECYCLES = new Set(["active", "archived"]);
const NOTE_CATEGORIES = new Set(["memo", "document", "list", "log", "index"]);
const KNOWLEDGE_STATUSES = new Set(["active", "outdated", "archived", "deleted"]);
const KNOWLEDGE_CATEGORIES = new Set(["explanation", "manual", "troubleshooting", "spec", "reference", "summary"]);
const KNOWLEDGE_MATURITIES = new Set(["seed", "draft", "verified", "stable"]);
const KNOWLEDGE_SOURCE_TYPES = new Set(["self", "official", "paper", "book", "web", "other"]);

const key = (value: unknown) => String(value ?? "").trim();
// Required value (null on mismatch).
const required = (value: unknown, allowed: Set<string>) => allowed.has(key(value)) ? key(value) : null;
// Optional value: absent is valid ("none"), otherwise must be allowed (null on mismatch).
const optional = (value: unknown, allowed: Set<string>) =>
  value === null || value === undefined || value === "" ? "none" : allowed.has(String(value).trim()) ? String(value).trim() : null;

export const normalizeNoteLifecycle = (v: unknown) => required(v, NOTE_LIFECYCLES);
export const normalizeNoteCategory = (v: unknown) => optional(v, NOTE_CATEGORIES);
export const normalizeKnowledgeStatus = (v: unknown) => required(v, KNOWLEDGE_STATUSES);
export const normalizeKnowledgeCategory = (v: unknown) => optional(v, KNOWLEDGE_CATEGORIES);
export const normalizeKnowledgeMaturity = (v: unknown) => optional(v, KNOWLEDGE_MATURITIES);
export const normalizeKnowledgeSourceType = (v: unknown) => optional(v, KNOWLEDGE_SOURCE_TYPES);
