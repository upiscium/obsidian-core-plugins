// Port of ObsidianCore `workplace_registry.js`: the user's Workplace list in
// `96-Global/01-workplace/workplaces.json`. Behavior and messages must stay identical
// (parity-tested against the original). Corrupt data is never overwritten.
export const REGISTRY_ROOT = "96-Global";
export const REGISTRY_FOLDER = "96-Global/01-workplace";
export const REGISTRY_PATH = REGISTRY_FOLDER + "/workplaces.json";
const MAX_FILE_LENGTH = 65536;
const MAX_WORKPLACES = 200;

export interface RegistryState { schema_version: 1; workplaces: string[]; default_workplace: string | null }
export interface RegFile { path: string; extension: string }
export interface RegistryVault {
  getFileByPath(path: string): RegFile | null;
  getAbstractFileByPath(path: string): (RegFile | { path: string; extension?: undefined }) | null;
  read(file: RegFile): Promise<string>;
  process(file: RegFile, update: (source: string) => string): Promise<unknown>;
  create(path: string, content: string): Promise<unknown>;
  createFolder(path: string): Promise<unknown>;
}

export const emptyRegistry = (): RegistryState => ({ schema_version: 1, workplaces: [], default_workplace: null });

export function normalizeName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  if (!name || Array.from(name).length > 80 || /[\[\]\u0000-\u001f\u007f]/.test(name) || name === "未指定") return null;
  return name;
}

const nameKey = (value: string) => value.normalize("NFKC").toLocaleLowerCase("ja-JP");
const findRegistered = (state: RegistryState, name: string) => state.workplaces.find(entry => nameKey(entry) === nameKey(name)) ?? null;

export function parseRegistry(source: unknown): RegistryState {
  if (typeof source !== "string" || source.length === 0 || source.length > MAX_FILE_LENGTH) {
    throw new Error("Workplace設定ファイルのサイズまたは内容が不正です。");
  }
  let parsed: any;
  try {
    parsed = JSON.parse(source);
  } catch {
    throw new Error("Workplace設定ファイルがJSONとして読み取れません。");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
      parsed.schema_version !== 1 || !Array.isArray(parsed.workplaces) ||
      !Object.prototype.hasOwnProperty.call(parsed, "default_workplace") ||
      Object.keys(parsed).some(key => !["schema_version", "workplaces", "default_workplace"].includes(key)) ||
      parsed.workplaces.length > MAX_WORKPLACES) {
    throw new Error("Workplace設定ファイルの形式が不正です。");
  }
  const workplaces: string[] = [];
  const keys = new Set<string>();
  for (const value of parsed.workplaces) {
    const name = normalizeName(value);
    if (name === null || name !== value || keys.has(nameKey(name))) {
      throw new Error("Workplace設定ファイルに無効または重複した勤務先があります。");
    }
    keys.add(nameKey(name));
    workplaces.push(name);
  }
  const defaultName = parsed.default_workplace;
  if (defaultName !== null && (typeof defaultName !== "string" || !workplaces.includes(defaultName))) {
    throw new Error("Workplace設定ファイルのデフォルト勤務先が登録一覧と一致しません。");
  }
  return { schema_version: 1, workplaces, default_workplace: defaultName };
}

const serializeRegistry = (state: RegistryState) => JSON.stringify(state, null, 2) + "\n";

function registryFile(vault: RegistryVault): RegFile | null {
  const file = vault.getFileByPath?.(REGISTRY_PATH) ?? (vault.getAbstractFileByPath?.(REGISTRY_PATH) as RegFile | null) ?? null;
  if (file && (file.path !== REGISTRY_PATH || file.extension !== "json")) {
    throw new Error("Workplace設定の保存先が通常のJSONファイルではありません。");
  }
  return file;
}

export async function readRegistry(vault: RegistryVault): Promise<RegistryState> {
  const file = registryFile(vault);
  return file ? parseRegistry(await vault.read(file)) : emptyRegistry();
}

interface Planned<R> { state: RegistryState; changed: boolean; result: R }

async function updateRegistry<R>(vault: RegistryVault, update: (current: RegistryState) => Planned<R>): Promise<R> {
  if (typeof vault.process !== "function" || typeof vault.create !== "function" || typeof vault.createFolder !== "function") {
    throw new Error("Workplace設定にはObsidian Vault APIが必要です。");
  }
  let file = registryFile(vault);
  if (!file) {
    const planned = update(emptyRegistry());
    if (!planned.changed) return planned.result;
    // A new Vault may not have the shared Global root yet. Create only our own folder chain,
    // and never modify existing sibling folders.
    for (const folder of [REGISTRY_ROOT, REGISTRY_FOLDER]) {
      const existing = vault.getAbstractFileByPath?.(folder) ?? null;
      if (existing && (existing.path !== folder || typeof existing.extension === "string")) {
        throw new Error("Workplace設定の保存先がフォルダではありません: " + folder);
      }
      if (existing) continue;
      try {
        await vault.createFolder(folder);
      } catch (error) {
        const current = vault.getAbstractFileByPath?.(folder) ?? null;
        if (!current || current.path !== folder || typeof current.extension === "string") throw error;
      }
    }
    try {
      await vault.create(REGISTRY_PATH, serializeRegistry(planned.state));
      return planned.result;
    } catch (error) {
      // A simultaneous first writer may have created it: re-evaluate on the latest bytes.
      file = registryFile(vault);
      if (!file) throw error;
    }
  }
  let result!: R;
  await vault.process(file, source => {
    const current = parseRegistry(source); // corrupt data is never overwritten
    const planned = update(current);
    result = planned.result;
    return planned.changed ? serializeRegistry(planned.state) : source;
  });
  return result;
}

export async function registerWorkplace(vault: RegistryVault, rawName: unknown, makeDefault = false):
  Promise<{ name: string; created: boolean; default_workplace: string | null }> {
  const name = normalizeName(rawName);
  if (name === null) throw new Error("勤務先名が不正です。");
  return updateRegistry(vault, current => {
    const existing = findRegistered(current, name);
    const registered = existing ?? name;
    if (!existing && current.workplaces.length >= MAX_WORKPLACES) throw new Error("登録可能な勤務先の上限を超えています。");
    const next: RegistryState = {
      schema_version: 1,
      workplaces: existing ? current.workplaces : [...current.workplaces, name],
      default_workplace: makeDefault || current.workplaces.length === 0 ? registered : current.default_workplace
    };
    return {
      state: next,
      changed: !existing || next.default_workplace !== current.default_workplace,
      result: { name: registered, created: !existing, default_workplace: next.default_workplace }
    };
  });
}

export async function setDefaultWorkplace(vault: RegistryVault, rawName: unknown): Promise<{ default_workplace: string | null }> {
  const name = rawName === null ? null : normalizeName(rawName);
  if (rawName !== null && name === null) throw new Error("勤務先名が不正です。");
  return updateRegistry(vault, current => {
    const registered = name === null ? null : findRegistered(current, name);
    if (name !== null && registered === null) throw new Error("デフォルト勤務先は登録済みの勤務先から選択してください。");
    return { state: { ...current, default_workplace: registered }, changed: current.default_workplace !== registered, result: { default_workplace: registered } };
  });
}
