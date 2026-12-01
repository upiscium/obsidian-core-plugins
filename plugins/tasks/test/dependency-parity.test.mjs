// The TypeScript dependency commands must behave like the legacy scripts on the same Vault:
// same candidate labels (same order), same resulting depends_on, same notices.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { addChildDependency, addParentDependency, removeDependency } from "../../../.test-build/tasks-dependency.mjs";

const legacyDir = path.join(import.meta.dirname, "legacy");
const read = name => fs.readFileSync(path.join(legacyDir, name), "utf8");
const helperNames = ["reference_utils", "reference_runtime_utils", "task_meta_utils", "task_dependency_utils"];
const helpers = Object.fromEntries(helperNames.map(n => [`98-System/01-script/${n}.js`, read(`${n}.js`)]));

const fileOf = p => ({ path: p, basename: p.split("/").pop().replace(/\.md$/, ""), extension: "md" });
const task = (extra = {}) => ({ type: "task", status: "todo", title: "", ...extra });
const link = (p, alias) => `[[${p.replace(/\.md$/, "")}|${alias}]]`;

const baseVault = () => ({
  "02-Task/20261101-0900-Alpha.md": task({ title: "Alpha", project: "[[10-Project/P|Proj]]" }),
  "02-Task/Beta.md": task({ title: "Beta", status: "doing", depends_on: [link("02-Task/20261101-0900-Alpha.md", "Alpha")] }),
  "02-Task/Gamma.md": task({ title: "", status: "todo", depends_on: [link("02-Task/Beta.md", "Beta"), "[[Ghost]]"] }),
  "02-Task/Delta.md": task({ title: "Delta", status: "done" }),
  "02-Task/Epsilon.md": task({ title: "Epsilon", status: "cancelled" }),
  "02-Task/Zeta.md": task({ title: "ぜーた", status: "todo", depends_on: "[[02-Task/Alpha]]" }),
  "02-Task/Eta.md": task({ title: "えーた", status: "bogus" }),
  "02-Task/Pack.md": { type: "task-pack", status: "todo" },
  "02-Task/Theta.md": task({ title: "Theta", depends_on: [link("02-Task/Gamma.md", "Gamma")] }),
  "05-Idea/Idea.md": { type: "idea", title: "I" },
  "02-Task/Loop1.md": task({ title: "Loop1", depends_on: [link("02-Task/Loop2.md", "Loop2")] }),
  "02-Task/Loop2.md": task({ title: "Loop2", depends_on: [link("02-Task/Loop1.md", "Loop1")] })
});

function makeResolver(files) {
  return (linkpath, source) => {
    const clean = linkpath.endsWith(".md") ? linkpath : `${linkpath}.md`;
    if (linkpath.includes("/")) return files.find(f => f.path === clean) ?? null;
    const sameBase = files.filter(f => f.basename === linkpath.replace(/\.md$/, ""));
    const dir = source.split("/").slice(0, -1).join("/");
    return sameBase.find(f => f.path.startsWith(`${dir}/`)) ?? sameBase[0] ?? null;
  };
}

function environment(vault, activePath, pick) {
  const files = Object.keys(vault).map(fileOf);
  const byPath = new Map(files.map(f => [f.path, f]));
  const log = { notices: [], labels: null, prompt: null, writes: [] };
  const store = JSON.parse(JSON.stringify(vault));
  const resolve = makeResolver(files);
  const generate = (file, _source, _sub, alias) => link(file.path, alias);
  const update = async (file, fn) => { fn(store[file.path]); log.writes.push(file.path); };
  const choose = async (prompt, labels, values) => {
    log.prompt = prompt; log.labels = labels;
    return pick === null ? null : values[pick] ?? null;
  };
  const legacyApp = {
    workspace: { getActiveFile: () => activePath ? byPath.get(activePath) ?? null : null },
    vault: {
      getMarkdownFiles: () => files,
      getAbstractFileByPath: p => helpers[p] ? { path: p, extension: "js" } : byPath.get(p) ?? null,
      read: async file => helpers[file.path]
    },
    metadataCache: { getFileCache: file => ({ frontmatter: store[file.path] }), getFirstLinkpathDest: resolve },
    fileManager: { generateMarkdownLink: generate, processFrontMatter: update }
  };
  const tp = { system: { suggester: async (labels, values, _throw, prompt) => choose(prompt, labels, values) } };
  const tsDeps = {
    activeFile: () => activePath ? byPath.get(activePath) ?? null : null,
    markdownFiles: () => files,
    frontmatter: file => store[file.path],
    resolveLink: resolve,
    makeLink: (target, source, alias) => generate(target, source, undefined, alias),
    choose,
    update,
    notify: m => log.notices.push(m)
  };
  return { store, log, legacyApp, tp, tsDeps };
}

async function runLegacy(scriptName, env) {
  const mod = { exports: {} };
  new Function("module", "exports", "app", "Notice", read(scriptName))(mod, mod.exports, env.legacyApp,
    function Notice(m) { env.log.notices.push(m); });
  await mod.exports(env.tp);
}

const commands = [
  ["add_task_dependency.js", addParentDependency],
  ["add_child_task_dependency.js", addChildDependency],
  ["remove_task_dependency.js", removeDependency]
];

for (const [script, flow] of commands) {
  test(`${script}: TypeScript flow matches the legacy script for every active note and choice`, async () => {
    const vault = baseVault();
    let scenarios = 0;
    for (const active of [null, "05-Idea/Idea.md", ...Object.keys(vault)]) {
      for (const pick of [null, 0, 1, 2, 3, 4, 5, 6, 7]) {
        const a = environment(vault, active, pick), b = environment(vault, active, pick);
        await runLegacy(script, a);
        await flow(b.tsDeps);
        const where = `${script} active=${active} pick=${pick}`;
        assert.deepEqual(b.log.labels, a.log.labels, `labels: ${where}`);
        assert.deepEqual(b.log.notices, a.log.notices, `notices: ${where}`);
        assert.deepEqual(b.store, a.store, `result: ${where}`);
        scenarios += 1;
      }
    }
    assert.ok(scenarios > 100);
  });
}

test("the scenarios actually exercise adds, removes and refusals", async () => {
  const seen = new Set();
  const vault = baseVault();
  for (const [, flow] of commands) for (const active of Object.keys(vault)) for (const pick of [0, 1]) {
    const env = environment(vault, active, pick);
    const result = await flow(env.tsDeps);
    seen.add(`${flow.name}:${result.status}`);
  }
  for (const key of ["addParentDependency:updated", "addParentDependency:rejected", "addChildDependency:updated",
    "removeDependency:updated", "removeDependency:rejected"]) assert.ok(seen.has(key), key);
});
