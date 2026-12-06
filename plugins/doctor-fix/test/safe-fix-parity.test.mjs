// The TypeScript safe-fix planner must produce exactly the fixes of the legacy
// system_doctor_safe_fix_utils.js for the same Vault and Doctor findings.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { planSafeFixes, applySafeFixToFrontmatter } from "../../../.test-build/shared-safe-fix.mjs";
import { diagnose } from "../../../.test-build/doctor-core.mjs";
import { fixtures } from "../../doctor/test/fixtures.mjs";

const legacyDir = path.join(import.meta.dirname, "legacy");
const expr = name => new Function(`"use strict"; return (${fs.readFileSync(path.join(legacyDir, name), "utf8")});`)();
const G = expr("reference_utils.js");
const L = expr("system_doctor_safe_fix_utils.js")(G);

const W = "[[03-Workspace/Research/Research|Research]]";
const extra = {
  safe: {
    "03-Workspace/Research/Research.md": { type: "workspace", uid: "w1", lifecycle: "active", title: "Research", aliases: ["Lab"] },
    "03-Workspace/Other/Other.md": { type: "workspace", uid: "w2", lifecycle: "active", title: "Other" },
    "10-Project/Alpha/Alpha.md": { type: "project", uid: "p1", status: "running", workspace: "Research", title: "Alpha" },
    "10-Project/Beta/Beta.md": { type: "project", uid: "p2", status: "running", workspace: "Lab" },
    "10-Project/Beta/Memo.md": { type: "project-note", lifecycle: "active", aliases: [], tags: [] },
    "10-Project/Alpha/Memo2.md": { type: "project-note", project: "Alpha", lifecycle: "active", aliases: [], tags: [] },
    "10-Project/Alpha/Memo3.md": { type: "project-note", project: "[[10-Project/Alpha/Alpha|Alpha]]", workspace: "Research", lifecycle: "active", aliases: [], tags: [] },
    "03-Workspace/Research/Note.md": { type: "workspace-note", lifecycle: "active", aliases: [], tags: [] },
    "03-Workspace/Research/Note2.md": { type: "workspace-note", workspace: "Research", lifecycle: "active", aliases: [], tags: [] },
    "02-Task/T1.md": { type: "task", status: "todo", project: "Alpha" },
    "02-Task/T2.md": { type: "task", status: "todo", project: "[[Alpha]]", workspace: "Research" },
    "02-Task/T3.md": { type: "task", status: "todo", project: "Ghost", workspace: "Ghost" },
    "02-Task/T4.md": { type: "task", status: "todo", workspace: "Other" }
  },
  ambiguous: {
    "03-Workspace/A/A.md": { type: "workspace", uid: "w1", lifecycle: "active", title: "Same" },
    "03-Workspace/B/B.md": { type: "workspace", uid: "w2", lifecycle: "active", title: "Same" },
    "10-Project/P/P.md": { type: "project", uid: "p1", status: "running", workspace: "Same" },
    "10-Project/P/Note.md": { type: "project-note", lifecycle: "active", aliases: [], tags: [] },
    "03-Workspace/A/Memo.md": { type: "workspace-note", lifecycle: "active", aliases: [], tags: [] },
    "03-Workspace/Shared/Memo.md": { type: "workspace-note", lifecycle: "active", aliases: [], tags: [] },
    "03-Workspace/Shared/W1.md": { type: "workspace", uid: "w3", lifecycle: "active" },
    "03-Workspace/Shared/W2.md": { type: "workspace", uid: "w4", lifecycle: "active" },
    "02-Task/T.md": { type: "task", status: "todo", project: "P" }
  }
};
const vaults = { ...fixtures, ...extra };
const fileOf = p => ({ path: p, basename: p.split("/").pop().replace(/\.md$/, ""), extension: "md" });
const link = (target, source) => `[[${target.file.path.replace(/\.md$/, "")}|${target.fm.title ?? target.file.basename}]]`;

test("planSafeFixes matches the legacy planner for every fixture Vault", () => {
  let planned = 0;
  const kinds = new Set();
  for (const [name, vault] of Object.entries(vaults)) {
    const files = Object.keys(vault).map(fileOf);
    const issues = diagnose({ files, frontmatter: p => vault[p] }).issues;
    const records = files.map(file => ({ file, parentPath: file.path.split("/").slice(0, -1).join("/"), fm: structuredClone(vault[file.path]) }))
      .filter(r => ["workspace", "project", "workspace-note", "project-note", "task"].includes(r.fm.type));
    const legacy = L.planSafeFixes({ records, doctorIssues: issues, makeLink: link });
    const port = planSafeFixes({ records, doctorIssues: issues, makeLink: link });
    assert.deepEqual(port, legacy, name);
    planned += legacy.length; for (const f of legacy) kinds.add(f.kind);
  }
  assert.ok(planned >= 8, `only ${planned} fixes planned`);
  for (const kind of ["canonicalize-relation", "infer-folder-workspace", "infer-folder-project", "derive-project-workspace"]) assert.ok(kinds.has(kind), kind);
});

test("ambiguous or unresolved targets are never fixed", () => {
  const vault = extra.ambiguous;
  const files = Object.keys(vault).map(fileOf);
  const issues = diagnose({ files, frontmatter: p => vault[p] }).issues;
  const records = files.map(file => ({ file, parentPath: file.path.split("/").slice(0, -1).join("/"), fm: vault[file.path] }));
  const fixes = planSafeFixes({ records, doctorIssues: issues, makeLink: link });
  // P.md's Workspace "Same" is ambiguous, the Shared folder holds two Workspaces: neither is guessed.
  for (const fix of fixes) assert.ok(!["10-Project/P/P.md", "03-Workspace/Shared/Memo.md"].includes(fix.path), fix.path);
  // The Project of Note.md is unique in its folder (fixable), but its Workspace would need the ambiguous one.
  assert.deepEqual(fixes.filter(f => f.path === "10-Project/P/Note.md").map(f => f.field), ["project"]);
  // a Task pointing at P cannot derive its Workspace either
  assert.ok(!fixes.some(f => f.path === "02-Task/T.md" && f.field === "workspace"));
});

test("applySafeFixToFrontmatter matches the legacy implementation, including stale values", () => {
  const fix = { field: "workspace", before: "Research", after: W };
  const nullFix = { field: "workspace", before: null, after: W };
  for (const current of [{ workspace: "Research" }, { workspace: "Changed" }, {}, { workspace: "" }, { workspace: null }, { workspace: W }, { workspace: ["Research"] }]) {
    for (const f of [fix, nullFix]) {
      const a = structuredClone(current), b = structuredClone(current);
      assert.equal(applySafeFixToFrontmatter(a, f), L.applySafeFixToFrontmatter(b, f));
      assert.deepEqual(a, b);
    }
  }
  assert.throws(() => applySafeFixToFrontmatter(null, fix), /frontmatter is required/);
});
