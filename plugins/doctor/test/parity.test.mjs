// Parity: the TypeScript Doctor must report the same issues as the legacy validators
// (validate_vault.js + validate_task_dependencies.js) on the same Vault.
// Issues are compared as order-independent multisets (duplicates count).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";
import { fixtures } from "./fixtures.mjs";
import { diagnose } from "../../../.test-build/doctor-core.mjs";

const require = createRequire(import.meta.url);
const moment = require("moment");
const legacyDir = path.join(import.meta.dirname, "legacy");
const read = name => fs.readFileSync(path.join(legacyDir, name), "utf8");
const helperNames = ["reference_utils", "reference_runtime_utils", "note_meta_utils", "idea_meta_utils",
  "knowledge_meta_utils", "task_meta_utils", "task_dependency_utils"];
const helpers = Object.fromEntries(helperNames.map(n => [`98-System/01-script/${n}.js`, read(`${n}.js`)]));

const fileOf = p => {
  const name = p.split("/").pop();
  return { path: p, basename: name.replace(/\.md$/, ""), extension: "md" };
};

// Obsidian-style link resolution, shared by the legacy mock and the TS snapshot.
function makeResolver(files) {
  return (linkpath, source) => {
    const clean = linkpath.endsWith(".md") ? linkpath : `${linkpath}.md`;
    if (linkpath.includes("/")) return files.find(f => f.path === clean) ?? null;
    const sameBase = files.filter(f => f.basename === linkpath.replace(/\.md$/, ""));
    const dir = source.split("/").slice(0, -1).join("/");
    return sameBase.find(f => f.path.startsWith(`${dir}/`)) ?? sameBase[0] ?? null;
  };
}

async function runLegacyScript(name, vault) {
  const files = Object.keys(vault).map(fileOf);
  const byPath = new Map(files.map(f => [f.path, f]));
  const app = {
    vault: {
      getMarkdownFiles: () => files,
      getAbstractFileByPath: p => helpers[p] ? { path: p, extension: "js" } : byPath.get(p) ?? null,
      read: async file => helpers[file.path]
    },
    metadataCache: {
      getFileCache: file => ({ frontmatter: vault[file.path] }),
      getFirstLinkpathDest: makeResolver(files)
    }
  };
  const mod = { exports: {} };
  new Function("module", "exports", "app", "window", "Notice", read(name))(
    mod, mod.exports, app, { moment }, function Notice() {});
  const log = console.log, table = console.table;
  console.log = () => {}; console.table = () => {};
  try { return await mod.exports({}); } finally { console.log = log; console.table = table; }
}

async function runLegacy(vault) {
  const base = await runLegacyScript("validate_vault.js", vault);
  const deps = await runLegacyScript("validate_task_dependencies.js", vault);
  return {
    issues: [...base.issues, ...deps.issues],
    summary: { ...base.summary, errors: base.summary.errors + deps.summary.errors,
      warnings: base.summary.warnings + deps.summary.warnings, cycleTasks: deps.summary.cycleTasks }
  };
}

function runTs(vault) {
  const files = Object.keys(vault).map(fileOf);
  return diagnose({ files, frontmatter: p => vault[p], resolveLink: makeResolver(files) });
}

const key = i => JSON.stringify([i.severity, i.path, i.field, i.message]);
const multiset = issues => issues.map(key).sort();

for (const [name, vault] of Object.entries(fixtures)) {
  test(`parity with legacy validators: ${name}`, async () => {
    const legacy = await runLegacy(vault);
    const ts = runTs(vault);
    assert.deepEqual(multiset(ts.issues), multiset(legacy.issues));
    for (const field of ["errors", "warnings", "entities", "notes", "tasks", "ideas", "cycleTasks"]) {
      assert.equal(ts.summary[field], legacy.summary[field], field);
    }
  });
}

test("the fixtures exercise every kind of issue (guards against a vacuous parity pass)", () => {
  const seen = new Set();
  for (const vault of Object.values(fixtures)) for (const i of runTs(vault).issues) seen.add(`${i.field}|${i.severity}`);
  for (const expected of ["uid|error", "lifecycle|error", "status|error", "priority|error", "github_watch|warning",
    "type|error", "completed|error", "completed|warning", "start/due|error", "due|warning", "workspace|error",
    "workspace|warning", "project|error", "workspace/project|error", "title|error", "created|error", "aliases|error",
    "tags|error", "category|error", "maturity|error", "source_type|error", "adopted_project/adopted_at|warning",
    "adopted_project/adopted_at|error", "adopted_at|error", "workspace/adopted_project|error",
    "depends_on|warning", "depends_on|error"]) {
    assert.ok(seen.has(expected), `no fixture produces ${expected}`);
  }
  assert.equal(runTs(fixtures.healthy).issues.length, 0);
  assert.equal(runTs(fixtures.ignoredTypes).issues.length, 0);
});

test("cycle and self-dependency are reported through the dependency check only when a resolver exists", () => {
  const files = Object.keys(fixtures.dependencies).map(fileOf);
  const withoutResolver = diagnose({ files, frontmatter: p => fixtures.dependencies[p] });
  assert.equal(withoutResolver.issues.filter(i => i.field === "depends_on").length, 0);
  assert.ok(runTs(fixtures.dependencies).summary.cycleTasks >= 3);
});
