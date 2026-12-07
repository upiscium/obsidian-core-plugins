// Household-ledger settings kept in the Vault (shared by all devices), next to the Workplace registry:
// `96-Global/02-ledger/settings.json`. Same safety rules as the Workplace registry: unknown or corrupt
// content is rejected and never overwritten; a missing file simply means "defaults".
import {
  DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES, DEFAULT_PAYMENTS, inlineValue
} from "./ledger";
import type { RegFile, RegistryVault } from "./workplace-registry";

export const SETTINGS_ROOT = "96-Global";
export const SETTINGS_FOLDER = "96-Global/02-ledger";
export const SETTINGS_PATH = SETTINGS_FOLDER + "/settings.json";
const MAX_FILE_LENGTH = 65536;
const MAX_ITEMS = 100;
const MAX_NAME = 40;

export interface LedgerSettings {
  schema_version: 1;
  expense_categories: string[];
  payment_methods: string[];
  income_categories: string[];
  /** Monthly expense limit (yen). */
  monthly_budget: number;
  /** Warn when the month's expenses are within this many yen of the limit. */
  danger_margin: number;
  /** Balance before the first Monthly Note. */
  initial_balance: number;
}

/** The Dataview views hard-coded `30000 + 1600 * (5.5 * 2 * 3)` = 82,800, a margin of 5,000 and a balance of 0. */
export const defaultSettings = (): LedgerSettings => ({
  schema_version: 1,
  expense_categories: [...DEFAULT_EXPENSE_CATEGORIES],
  payment_methods: [...DEFAULT_PAYMENTS],
  income_categories: [...DEFAULT_INCOME_CATEGORIES],
  monthly_budget: 30000 + 1600 * (5.5 * 2 * 3),
  danger_margin: 5000,
  initial_balance: 0
});

const KEYS = ["schema_version", "expense_categories", "payment_methods", "income_categories", "monthly_budget", "danger_margin", "initial_balance"];

export function normalizeItem(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  if (!name || Array.from(name).length > MAX_NAME || /[\[\]\u0000-\u001f\u007f]/.test(name)) return null;
  return name;
}

function parseList(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_ITEMS) throw new Error(`家計簿設定の${label}が不正です。`);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const name = normalizeItem(item);
    if (name === null || name !== item || seen.has(name)) throw new Error(`家計簿設定の${label}に無効または重複した項目があります。`);
    seen.add(name);
    out.push(name);
  }
  return out;
}

const amount = (value: unknown, label: string, allowNegative: boolean): number => {
  if (typeof value !== "number" || !Number.isFinite(value) || (!allowNegative && value < 0) || Math.abs(value) > 1e12) {
    throw new Error(`家計簿設定の${label}が不正です。`);
  }
  return value;
};

export function parseSettings(source: unknown): LedgerSettings {
  if (typeof source !== "string" || source.length === 0 || source.length > MAX_FILE_LENGTH) throw new Error("家計簿設定ファイルのサイズまたは内容が不正です。");
  let parsed: any;
  try { parsed = JSON.parse(source); } catch { throw new Error("家計簿設定ファイルがJSONとして読み取れません。"); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || parsed.schema_version !== 1 ||
      Object.keys(parsed).some(key => !KEYS.includes(key)) || KEYS.some(key => !Object.prototype.hasOwnProperty.call(parsed, key))) {
    throw new Error("家計簿設定ファイルの形式が不正です。");
  }
  return {
    schema_version: 1,
    expense_categories: parseList(parsed.expense_categories, "支出カテゴリ"),
    payment_methods: parseList(parsed.payment_methods, "決済手段"),
    income_categories: parseList(parsed.income_categories, "収入カテゴリ"),
    monthly_budget: amount(parsed.monthly_budget, "月の予算", false),
    danger_margin: amount(parsed.danger_margin, "警告の余裕", false),
    initial_balance: amount(parsed.initial_balance, "初期残高", true)
  };
}

export const serializeSettings = (settings: LedgerSettings) => JSON.stringify(settings, null, 2) + "\n";

/** Turns user-edited text lists / numbers into valid settings (invalid items dropped; an empty list keeps the default). */
export function sanitizeSettings(input: Partial<Record<keyof LedgerSettings, unknown>>, base: LedgerSettings = defaultSettings()): LedgerSettings {
  const list = (value: unknown, fallback: string[]) => {
    const items = Array.isArray(value) ? value.map(item => normalizeItem(inlineValue(item))).filter((x): x is string => x !== null) : [];
    const unique = [...new Set(items)].slice(0, MAX_ITEMS);
    return unique.length > 0 ? unique : [...fallback];
  };
  const number = (value: unknown, fallback: number, allowNegative: boolean) => {
    const n = typeof value === "number" ? value : Number(String(value ?? "").replace(/[,\s円¥]/g, ""));
    return Number.isFinite(n) && (allowNegative || n >= 0) && Math.abs(n) <= 1e12 ? n : fallback;
  };
  return {
    schema_version: 1,
    expense_categories: list(input.expense_categories, base.expense_categories),
    payment_methods: list(input.payment_methods, base.payment_methods),
    income_categories: list(input.income_categories, base.income_categories),
    monthly_budget: number(input.monthly_budget, base.monthly_budget, false),
    danger_margin: number(input.danger_margin, base.danger_margin, false),
    initial_balance: number(input.initial_balance, base.initial_balance, true)
  };
}

function settingsFile(vault: RegistryVault): RegFile | null {
  const file = vault.getFileByPath?.(SETTINGS_PATH) ?? (vault.getAbstractFileByPath?.(SETTINGS_PATH) as RegFile | null) ?? null;
  if (file && (file.path !== SETTINGS_PATH || file.extension !== "json")) throw new Error("家計簿設定の保存先が通常のJSONファイルではありません。");
  return file;
}

/** `exists: false` means the file is absent and the defaults apply. Corrupt content throws. */
export async function readSettings(vault: RegistryVault): Promise<{ settings: LedgerSettings; exists: boolean }> {
  const file = settingsFile(vault);
  return file ? { settings: parseSettings(await vault.read(file)), exists: true } : { settings: defaultSettings(), exists: false };
}

/** Creates or replaces the settings file. Corrupt existing content is never overwritten. */
export async function saveSettings(vault: RegistryVault, settings: LedgerSettings): Promise<void> {
  if (typeof vault.process !== "function" || typeof vault.create !== "function" || typeof vault.createFolder !== "function") {
    throw new Error("家計簿設定にはObsidian Vault APIが必要です。");
  }
  const checked = parseSettings(serializeSettings(settings)); // never write something we would refuse to read
  let file = settingsFile(vault);
  if (!file) {
    for (const folder of [SETTINGS_ROOT, SETTINGS_FOLDER]) {
      const existing = vault.getAbstractFileByPath?.(folder) ?? null;
      if (existing && (existing.path !== folder || typeof existing.extension === "string")) throw new Error("家計簿設定の保存先がフォルダではありません: " + folder);
      if (existing) continue;
      try {
        await vault.createFolder(folder);
      } catch (error) {
        const current = vault.getAbstractFileByPath?.(folder) ?? null;
        if (!current || current.path !== folder || typeof current.extension === "string") throw error;
      }
    }
    try {
      await vault.create(SETTINGS_PATH, serializeSettings(checked));
      return;
    } catch (error) {
      file = settingsFile(vault); // a simultaneous first writer: fall through to the checked replace
      if (!file) throw error;
    }
  }
  await vault.process(file, source => {
    parseSettings(source); // corrupt data is never overwritten
    return serializeSettings(checked);
  });
}
