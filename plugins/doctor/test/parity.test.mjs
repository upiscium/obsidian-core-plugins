// Parity: the TypeScript Doctor must report the same issues as the legacy validate_vault.js
// on the same Vault. Issues are compared as order-independent multisets (duplicates count).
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
const legacySource = fs.readFileSync(path.join(legacyDir, "validate_vault.js"), "utf8");
const helpers = Object.fromEntries(["reference_utils", "note_meta_utils", "idea_meta_utils", "knowledge_meta_utils"]
  .map(name => [`98-System/01-script/${name}.js`, fs.readFileSync(path.join(legacyDir, `${name}.js`), "utf8")]));

const fileOf = p => {
  const name = p.split("/").pop();
  return { path: p, basename: name.replace(/\.md$/, ""), extension: "md" };
};

function runLegacy(vault) {
  const files = Object.keys(vault).map(fileOf);
  const byPath = new Map(files.map(f => [f.path, f]));
  const app = {
    vault: {
      getMarkdownFiles: () => files,
      getAbstractFileByPath: p => helpers[p] ? { path: p, extension: "js" } : null,
      read: async file => helpers[file.path]
    },
    metadataCache: { getFileCache: file => ({ frontmatter: vault[file.path] }) }
  };
  const originalLog = console.log, originalTable = console.table;
  console.log = () => {}; console.table = () => {};
  const mod = { exports: {} };
  new Function("module", "exports", "app", "window", "Notice", legacySource)(
    mod, mod.exports, app, { moment }, function Notice() {});
  return mod.exports({}).then(r => { console.log = originalLog; console.table = originalTable; return r; },
    e => { console.log = originalLog; console.table = originalTable; throw e; });
}

function runTs(vault) {
  const files = Object.keys(vault).map(fileOf);
  return diagnose({ files, frontmatter: p => vault[p] });
}

const key = i => JSON.stringify([i.severity, i.path, i.field, i.message]);
const multiset = issues => issues.map(key).sort();

for (const [name, vault] of Object.entries(fixtures)) {
  test(`parity with legacy validator: ${name}`, async () => {
    const legacy = await runLegacy(vault);
    const ts = runTs(vault);
    assert.deepEqual(multiset(ts.issues), multiset(legacy.issues));
    for (const field of ["errors", "warnings", "entities", "tasks", "ideas"]) {
      assert.equal(ts.summary[field], legacy.summary[field], field);
    }
  });
}

test("the fixtures exercise every kind of issue (guards against a vacuous parity pass)", async () => {
  const messages = new Set();
  for (const vault of Object.values(fixtures)) for (const i of runTs(vault).issues) messages.add(i.field);
  for (const field of ["uid", "lifecycle", "status", "priority", "github_watch", "type", "completed", "start/due", "due",
    "workspace", "project", "workspace/project", "title", "created", "aliases", "tags", "adopted_project/adopted_at",
    "adopted_at", "workspace/project", "workspace/adopted_project"]) {
    assert.ok(messages.has(field), `no fixture produces an issue on field ${field}`);
  }
  assert.equal(runTs(fixtures.healthy).issues.length, 0);
  assert.equal(runTs(fixtures.ignoredTypes).issues.length, 0);
});

test("Phase 1 scope: Notes and Knowledge are deliberately not diagnosed yet", async () => {
  const vault = {
    "03-Workspace/Note.md": { type: "workspace-note" },
    "10-Project/PNote.md": { type: "project-note" },
    "11-Knowledge/K.md": { type: "knowledge-note", status: "bogus" }
  };
  assert.deepEqual(runTs(vault).issues, []);
  // The legacy validator does report them; this documents the intended gap.
  assert.ok((await runLegacy(vault)).issues.length > 0);
});
