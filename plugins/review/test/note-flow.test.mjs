// "Keep proposal as Workspace Note / Project Note": new command (no legacy script), so the tests
// check the result directly — and that Doctor accepts what it creates.
import assert from "node:assert/strict";
import test from "node:test";
import { keepProposalAsNote } from "../../../.test-build/review-note-flow.mjs";
import { diagnose } from "../../../.test-build/doctor-core.mjs";
import { GENERATION, SOURCE, makeWorld, proposal } from "./world.mjs";

const PATH = "04-AI/Proposals/調査メモ.md";
const proposalFm = { type: "knowledge-proposal", status: "proposed", category: "manual", source_type: "web" };
const baseNotes = () => ({
  [PATH]: { content: proposal(), fm: proposalFm },
  "03-Workspace/Research/Research.md": { fm: { type: "workspace", uid: "w1", lifecycle: "active", title: "Research" } },
  "03-Workspace/Old/Old.md": { fm: { type: "workspace", uid: "w2", lifecycle: "archived", title: "Old" } },
  "10-Project/Alpha/Alpha.md": { fm: { type: "project", uid: "p1", status: "running", workspace: "[[03-Workspace/Research/Research|Research]]", title: "Alpha" } },
  "10-Project/Dead/Dead.md": { fm: { type: "project", uid: "p2", status: "done", workspace: "[[03-Workspace/Research/Research|Research]]", title: "Dead" } },
  "10-Project/Misplaced.md": { fm: { type: "project", uid: "p3", status: "running", workspace: "[[03-Workspace/Research/Research|Research]]", title: "Misplaced" } },
  "05-Idea/Other.md": { content: "x", fm: { type: "idea" } }
});

function parseFlatYaml(content) {
  const block = content.match(/^---\n([\s\S]*?)\n---/)[1];
  const fm = {};
  for (const line of block.split("\n")) {
    const [, key, raw] = line.match(/^([\w_]+):\s?(.*)$/);
    fm[key] = raw === "" ? null : raw === "[]" ? [] : raw.startsWith('"') ? JSON.parse(raw) : raw;
  }
  return fm;
}
const doctorOver = (world, notePath) => {
  const files = [...world.entries.values()].map(f => ({ path: f.path, basename: f.basename, extension: "md" }));
  const fmByPath = Object.fromEntries([...world.entries.values()].map(f => [f.path,
    f.content.startsWith("---\n") && !f.path.startsWith("04-AI") ? parseFlatYaml(f.content) : world.app.metadataCache.getFileCache(f).frontmatter]));
  const report = diagnose({ files, frontmatter: p => fmByPath[p] });
  return { ...report, issues: report.issues.filter(i => i.path === notePath) };
};
const noWrites = w => assert.deepEqual([w.log.calls.rename, w.log.calls.modify], [0, 0]);

test("Workspace Note: the proposal moves into the Workspace folder with relation, provenance and its body", async () => {
  const world = makeWorld({ notes: baseNotes(), active: PATH, answers: ["Research"], folders: [] });
  const result = await keepProposalAsNote(world.deps, "workspace-note");
  assert.deepEqual(result, { status: "kept", sourcePath: PATH, notePath: "03-Workspace/Research/調査メモ.md" });
  assert.ok(!world.entries.has(PATH));
  const note = world.entries.get("03-Workspace/Research/調査メモ.md");
  const fm = parseFlatYaml(note.content);
  assert.deepEqual(fm, { type: "workspace-note", workspace: "[[03-Workspace/Research/Research|Research]]", category: null, lifecycle: "active",
    aliases: [], tags: [], origin: "ai-proposal", ai_proposal_source_sha256: SOURCE, ai_proposal_generation_sha256: GENERATION });
  assert.match(note.content, /```meta-bind-embed\n\[\[workspace-note-meta\]\]\n```\n\n# 見出し\n\n本文です。\n$/);
  assert.ok(!note.content.includes("knowledge-proposal") && !note.content.includes("oa-proposal"));
  assert.equal(world.log.opened[0], "03-Workspace/Research/調査メモ.md");
  assert.deepEqual(doctorOver(world, "03-Workspace/Research/調査メモ.md").issues, []);
});

test("Project Note: Project and its Workspace are both linked, in the Project's folder", async () => {
  const world = makeWorld({ notes: baseNotes(), active: PATH, answers: ["Research", "Alpha"] });
  const result = await keepProposalAsNote(world.deps, "project-note");
  assert.equal(result.notePath, "10-Project/Alpha/調査メモ.md");
  const fm = parseFlatYaml(world.entries.get(result.notePath).content);
  assert.equal(fm.type, "project-note");
  assert.equal(fm.project, "[[10-Project/Alpha/Alpha|Alpha]]");
  assert.equal(fm.workspace, "[[03-Workspace/Research/Research|Research]]");
  assert.deepEqual(doctorOver(world, result.notePath).issues, []);
  // only active Projects are offered
  assert.deepEqual(world.log.asked[1][1], ["Alpha", "Misplaced"]);
});

test("an existing file with the same name gets a numeric suffix and is never overwritten", async () => {
  const notes = baseNotes(); notes["03-Workspace/Research/調査メモ.md"] = { content: "mine", fm: { type: "workspace-note" } };
  const world = makeWorld({ notes, active: PATH, answers: ["Research"] });
  assert.equal((await keepProposalAsNote(world.deps, "workspace-note")).notePath, "03-Workspace/Research/調査メモ-2.md");
  assert.equal(world.entries.get("03-Workspace/Research/調査メモ.md").content, "mine");
});

test("refusals happen before anything is moved", async () => {
  const cases = {
    notProposal: { active: "05-Idea/Other.md", reason: "not-a-proposal" },
    noActive: { active: null, reason: "no-active-markdown" },
    alreadyConverted: { active: PATH, reason: "already-converted", mutate: n => { n["05-Idea/Done.md"] = { content: "x", fm: { type: "idea", ai_proposal_source_sha256: SOURCE, ai_proposal_generation_sha256: GENERATION } }; } },
    provenanceMismatch: { active: PATH, reason: "provenance-mismatch", mutate: n => { n["03-Workspace/Research/Old.md"] = { content: "x", fm: { type: "workspace-note", ai_proposal_source_sha256: SOURCE, ai_proposal_generation_sha256: "c".repeat(64) } }; } },
    brokenProposal: { active: PATH, reason: "unsafe-source", mutate: n => { n[PATH].content = n[PATH].content.replace(/<!-- oa-proposal.*-->/, ""); } },
    noncanonicalProject: { active: PATH, reason: "noncanonical-entry", kind: "project-note", answers: ["Research", "Misplaced"] }
  };
  for (const [name, c] of Object.entries(cases)) {
    const notes = baseNotes(); c.mutate?.(notes);
    const world = makeWorld({ notes, active: c.active, answers: c.answers ?? ["Research", "Alpha"] });
    const result = await keepProposalAsNote(world.deps, c.kind ?? "workspace-note");
    assert.equal(result.reason, c.reason, name);
    noWrites(world);
  }
});

test("cancelling a chooser, an archived Workspace or a Workspace without active Projects moves nothing", async () => {
  const cancelled = makeWorld({ notes: baseNotes(), active: PATH, answers: [null] });
  assert.equal((await keepProposalAsNote(cancelled.deps, "workspace-note")).status, "cancelled");
  noWrites(cancelled);
  const cancelledProject = makeWorld({ notes: baseNotes(), active: PATH, answers: ["Research", null] });
  assert.equal((await keepProposalAsNote(cancelledProject.deps, "project-note")).status, "cancelled");
  noWrites(cancelledProject);
  const labels = makeWorld({ notes: baseNotes(), active: PATH, answers: [null] });
  await keepProposalAsNote(labels.deps, "workspace-note");
  assert.deepEqual(labels.log.asked[0][1], ["Research"]); // the archived Workspace is not offered
  const notes = baseNotes(); delete notes["10-Project/Alpha/Alpha.md"]; delete notes["10-Project/Misplaced.md"];
  const none = makeWorld({ notes, active: PATH, answers: ["Research"] });
  assert.equal((await keepProposalAsNote(none.deps, "project-note")).reason, "no-project");
  noWrites(none);
});

test("a change made while choosing stops the move: edit, new copy, unusable owner, moved proposal", async () => {
  const run = async (mutate, atCall = 1) => {
    const world = makeWorld({ notes: baseNotes(), active: PATH, answers: ["Research"] });
    const choose = world.deps.choose; let calls = 0;
    world.deps.choose = async (...a) => { calls += 1; if (calls === atCall) mutate(world); return choose(...a); };
    return { world, result: await keepProposalAsNote(world.deps, "workspace-note") };
  };
  const edited = await run(w => { w.entries.get(PATH).content += "\nlate edit\n"; });
  assert.equal(edited.result.reason, "stale-source"); noWrites(edited.world);
  assert.match(edited.world.entries.get(PATH).content, /late edit/);

  const copy = await run(w => {
    const n = { path: "05-Idea/Late.md", basename: "Late", extension: "md", content: "" };
    w.entries.set(n.path, n);
    const orig = w.deps.frontmatter;
    w.deps.frontmatter = f => f === n ? { type: "idea", ai_proposal_source_sha256: SOURCE, ai_proposal_generation_sha256: GENERATION } : orig(f);
  });
  assert.equal(copy.result.reason, "stale-duplicate"); noWrites(copy.world);

  const archived = await run(w => { w.app.metadataCache.getFileCache(w.entries.get("03-Workspace/Research/Research.md")).frontmatter.lifecycle = "archived"; });
  assert.equal(archived.result.reason, "stale-context"); noWrites(archived.world);

  const moved = await run(w => { const f = w.entries.get(PATH); w.entries.delete(PATH); f.path = "04-AI/Proposals/Renamed.md"; w.entries.set(f.path, f); });
  assert.equal(moved.result.reason, "stale-source"); noWrites(moved.world);
});

test("a failed move or rewrite rolls the proposal back to its original path and bytes", async () => {
  for (const fail of [{ rename: [1] }, { modify: [1] }, { modify: [1, 2] }, { modify: [1], rename: [2] }]) {
    const world = makeWorld({ notes: baseNotes(), active: PATH, answers: ["Research"], fail });
    const original = world.entries.get(PATH).content;
    const result = await keepProposalAsNote(world.deps, "workspace-note");
    assert.equal(result.status, "failed", JSON.stringify(fail));
    if (result.rolledBack) {
      assert.equal(world.entries.get(PATH)?.content, original, JSON.stringify(fail));
      assert.ok(![...world.entries.keys()].some(p => p.startsWith("03-Workspace/Research/調査")), JSON.stringify(fail));
    } else {
      assert.ok(result.rollbackErrors.length > 0);
    }
  }
});
