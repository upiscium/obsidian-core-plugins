// Code block arguments: `key: value` lines. Values are numbers, `null`, quoted strings or plain text.
export type Args = Record<string, string | number | null>;

export function parseArgs(source: string): Args {
  const args: Args = {};
  for (const line of String(source ?? "").split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][\w-]*)\s*:\s*(.*?)\s*$/.exec(line);
    if (!match) continue;
    const raw = match[2];
    if (raw === "" || raw === "null" || raw === "~") args[match[1]] = null;
    else if (/^-?\d+$/.test(raw)) args[match[1]] = Number(raw);
    else if (/^(["']).*\1$/.test(raw)) args[match[1]] = raw.slice(1, -1);
    else args[match[1]] = raw;
  }
  return args;
}

/** `current` means the note containing the block (what the Dataview embeds passed as `dv.current().file.path`). */
export function resolveCurrent(value: string | number | null | undefined, sourcePath: string): string | null {
  if (value === null || value === undefined) return null;
  return value === "current" ? sourcePath : String(value);
}
