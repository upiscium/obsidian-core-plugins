// A fake Vault shared by the legacy scripts and the TypeScript flows, with failure injection.
import fs from "node:fs";
import path from "node:path";

const legacyDir = path.join(import.meta.dirname, "legacy");
export const readLegacy = name => fs.readFileSync(path.join(legacyDir, name), "utf8");
const helperNames = ["reference_utils", "entity_reference_utils", "entity_meta_utils", "proposal_idea_utils", "knowledge_promotion_utils"];
const helpers = Object.fromEntries(helperNames.map(n => [`98-System/01-script/${n}.js`, readLegacy(`${n}.js`)]));

export const SOURCE = "a".repeat(64);
export const GENERATION = "b".repeat(64);
export const PROV = `<!-- oa-proposal: {"source_sha256":"${SOURCE}","generation_sha256":"${GENERATION}"} -->`;
export const proposal = (extraFm = "") => `---
type: knowledge-proposal
status: proposed
category: manual
maturity: draft
source_type: web
${extraFm}---

\`\`\`meta-bind-embed
[[knowledge-proposal-meta]]
\`\`\`

# 見出し

本文です。

${PROV}
`;

const baseName = p => p.split("/").pop().replace(/\.md$/, "");

export function makeWorld({ notes = {}, folders = [], active = null, answers = [], fail = {}, moment = "2026-12-03" } = {}) {
  const entries = new Map();
  const fmStore = new Map();
  const folderSet = new Set(folders);
  const log = { notices: [], asked: [], created: [], trashed: [], opened: [], calls: { rename: 0, modify: 0, update: 0, trash: 0 } };
  for (const [p, spec] of Object.entries(notes)) {
    const note = { path: p, basename: baseName(p), extension: "md", content: spec.content ?? "" };
    entries.set(p, note); fmStore.set(note, structuredClone(spec.fm ?? {}));
    let dir = p.split("/").slice(0, -1);
    while (dir.length) { folderSet.add(dir.join("/")); dir.pop(); }
  }
  const fails = (kind, n) => fail[kind] === true || (Array.isArray(fail[kind]) && fail[kind].includes(n));
  const queue = [...answers];
  const choose = async (prompt, labels, values) => {
    log.asked.push([prompt, labels]);
    const pick = queue.shift();
    if (typeof pick === "string") return values[labels.indexOf(pick)] ?? null;
    return pick === null || pick === undefined ? null : values[pick] ?? null;
  };
  const vault = {
    getAbstractFileByPath: p => helpers[p] ? { path: p, extension: "js" } : entries.get(p) ?? (folderSet.has(p) ? { path: p, children: [] } : null),
    getMarkdownFiles: () => [...entries.values()],
    read: async f => helpers[f.path] ?? f.content,
    createFolder: async p => { if (fail.createFolder) throw new Error("mkdir failed"); folderSet.add(p); log.created.push(p); },
    rename: async (f, to) => {
      log.calls.rename += 1;
      if (fails("rename", log.calls.rename)) throw new Error(`rename failed #${log.calls.rename}`);
      if (entries.has(to)) throw new Error("destination exists");
      entries.delete(f.path); f.path = to; f.basename = baseName(to); entries.set(to, f);
    },
    modify: async (f, content) => {
      log.calls.modify += 1;
      if (fails("modify", log.calls.modify)) throw new Error(`modify failed #${log.calls.modify}`);
      f.content = content;
    },
    trash: async f => { log.calls.trash += 1; if (fail.trash) throw new Error("trash failed"); entries.delete(f.path); log.trashed.push(f.path); }
  };
  const activeNote = active ? entries.get(active) ?? null : null;
  const fileManager = {
    trashFile: async f => { log.calls.trash += 1; if (fail.trash) throw new Error("trash failed"); entries.delete(f.path); log.trashed.push(f.path); },
    processFrontMatter: async (f, fn) => {
      log.calls.update += 1;
      if (fails("update", log.calls.update)) throw new Error("frontmatter failed");
      fn(fmStore.get(f));
    },
    generateMarkdownLink: (f, _s, _sub, alias) => `[[${f.path.replace(/\.md$/, "")}|${alias}]]`
  };
  const openFile = async f => { if (fail.open) throw new Error("open failed"); log.opened.push(f.path); };
  const app = {
    workspace: { getActiveFile: () => activeNote, getLeaf: () => ({ openFile }) },
    vault, fileManager,
    metadataCache: { getFileCache: f => ({ frontmatter: fmStore.get(f) }) }
  };
  const tp = { app, system: { suggester: async (labels, values, _t, prompt) => choose(prompt, labels, values) } };
  const deps = {
    activeFile: () => activeNote,
    markdownFiles: () => vault.getMarkdownFiles(),
    frontmatter: f => fmStore.get(f),
    read: f => vault.read(f),
    fileAt: p => entries.get(p) ?? null,
    isFolder: p => folderSet.has(p) && !entries.has(p),
    rename: (f, to) => vault.rename(f, to),
    modify: (f, c) => vault.modify(f, c),
    trash: f => fileManager.trashFile(f),
    createFolder: p => vault.createFolder(p),
    update: (f, fn) => fileManager.processFrontMatter(f, fn),
    open: f => openFile(f),
    makeLink: (t, s, alias) => fileManager.generateMarkdownLink(t, s, undefined, alias),
    choose,
    today: () => moment,
    notify: m => log.notices.push(m)
  };
  const snapshot = () => JSON.stringify({
    notes: [...entries.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([p, f]) => [p, f.content, fmStore.get(f)]),
    folders: [...folderSet].sort(), log: { ...log }
  });
  return { app, tp, deps, log, snapshot, moment, entries };
}

export async function runLegacy(file, world) {
  const mod = { exports: {} };
  new Function("module", "exports", "app", "window", "Notice", read(file))(mod, mod.exports, world.app,
    { moment: () => ({ format: () => world.moment }) }, function Notice(m) { world.log.notices.push(m); });
  try { return await mod.exports(world.tp); } catch (error) { return { threw: String(error?.message ?? error) }; }
}
const read = readLegacy;
