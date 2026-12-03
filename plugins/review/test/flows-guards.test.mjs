// Guards added on top of the legacy behavior: nothing is moved, overwritten or deleted from a stale choice.
import assert from "node:assert/strict";
import test from "node:test";
import { discardProposal, keepProposalAsIdea, promoteToKnowledge } from "../../../.test-build/review-flows.mjs";
import { GENERATION, SOURCE, makeWorld, proposal } from "./world.mjs";

const PATH = "04-AI/Proposals/Seed.md";
const fm = { type: "knowledge-proposal", status: "proposed" };
const notes = () => ({
  [PATH]: { content: proposal(), fm },
  "03-Workspace/A/A.md": { fm: { type: "workspace", lifecycle: "active", title: "Alpha" } },
  "10-Project/P/P.md": { fm: { type: "project", status: "running", workspace: "[[03-Workspace/A/A|Alpha]]", title: "Proj" } },
  "05-Idea/Note.md": { content: "---\ntype: idea\n---\n```meta-bind-embed\n[[idea-meta]]\n```\n# N\n", fm: { type: "idea" } }
});
// Runs `flow`, letting `mutate(world)` happen while the n-th chooser is open.
async function withChange(flow, options, mutate, atCall = 1) {
  const world = makeWorld(options);
  const choose = world.deps.choose; let calls = 0;
  world.deps.choose = async (...args) => { calls += 1; if (calls === atCall) mutate(world); return choose(...args); };
  const result = await flow(world.deps);
  return { world, result };
}
const noWrites = world => assert.deepEqual([world.log.calls.rename, world.log.calls.modify, world.log.calls.update, world.log.calls.trash], [0, 0, 0, 0]);

test("keep: a proposal edited while choosing is neither moved nor overwritten", async () => {
  const { world, result } = await withChange(keepProposalAsIdea, { notes: notes(), active: PATH, answers: ["Alpha", "Proj"] },
    w => { w.entries.get(PATH).content += "\nmy late edit\n"; }, 2);
  assert.equal(result.reason, "stale-source");
  noWrites(world);
  assert.match(world.entries.get(PATH).content, /my late edit/);
});

test("keep: an Idea from the same proposal created while choosing blocks the move", async () => {
  const { world, result } = await withChange(keepProposalAsIdea, { notes: notes(), active: PATH, answers: ["Alpha", "Proj"] },
    w => { const idea = { path: "05-Idea/Late.md", basename: "Late", extension: "md", content: "" };
      w.entries.set(idea.path, idea); w.deps.frontmatter = f => f === idea ? { type: "idea", ai_proposal_source_sha256: SOURCE, ai_proposal_generation_sha256: GENERATION } : fmOf(w, f); }, 2);
  assert.equal(result.reason, "stale-duplicate");
  noWrites(world);
});
const fmOf = (w, f) => w.app.metadataCache.getFileCache(f).frontmatter;

test("keep: a Workspace / Project that became unusable while choosing blocks the move", async () => {
  const archived = await withChange(keepProposalAsIdea, { notes: notes(), active: PATH, answers: ["Alpha", "Proj"] },
    w => { fmOf(w, w.entries.get("03-Workspace/A/A.md")).lifecycle = "archived"; }, 2);
  assert.equal(archived.result.reason, "stale-context");
  noWrites(archived.world);
  const done = await withChange(keepProposalAsIdea, { notes: notes(), active: PATH, answers: ["Alpha", "Proj"] },
    w => { fmOf(w, w.entries.get("10-Project/P/P.md")).status = "done"; }, 2);
  assert.equal(done.result.reason, "stale-context");
  noWrites(done.world);
});

test("keep: a title that is empty after sanitizing is reported instead of throwing", async () => {
  const n = notes(); n["04-AI/Proposals/###.md"] = { content: proposal(), fm };
  const world = makeWorld({ notes: n, active: "04-AI/Proposals/###.md", answers: ["Alpha", "Proj"] });
  const result = await keepProposalAsIdea(world.deps);
  assert.equal(result.reason, "prepare-failed");
  noWrites(world);
});

test("promote: a note edited, moved or shadowed while confirming is not moved", async () => {
  const n = () => ({ ...notes(), "11-Knowledge/Keep.md": { content: "k", fm: { type: "knowledge-note" } } });
  const edited = await withChange(promoteToKnowledge, { notes: n(), active: "05-Idea/Note.md", answers: [0], folders: ["11-Knowledge"] },
    w => { w.entries.get("05-Idea/Note.md").content += "late\n"; });
  assert.equal(edited.result.reason, "stale-source");
  noWrites(edited.world);

  const taken = await withChange(promoteToKnowledge, { notes: n(), active: "05-Idea/Note.md", answers: [0], folders: ["11-Knowledge"] },
    w => { w.entries.set("11-Knowledge/Note.md", { path: "11-Knowledge/Note.md", basename: "Note", extension: "md", content: "mine" }); });
  assert.equal(taken.result.reason, "destination-collision");
  noWrites(taken.world);
  assert.equal(taken.world.entries.get("11-Knowledge/Note.md").content, "mine");

  const moved = await withChange(promoteToKnowledge, { notes: n(), active: "05-Idea/Note.md", answers: [0], folders: ["11-Knowledge"] },
    w => { const f = w.entries.get("05-Idea/Note.md"); w.entries.delete(f.path); f.path = "05-Idea/Renamed.md"; w.entries.set(f.path, f); });
  assert.equal(moved.result.reason, "stale-source");
  noWrites(moved.world);
});

test("discard: a proposal that vanished while confirming is not 'discarded'", async () => {
  const { world, result } = await withChange(discardProposal, { notes: notes(), active: PATH, answers: [0] }, w => { w.entries.delete(PATH); });
  assert.deepEqual(result, { status: "rejected", reason: "stale-target" });
  noWrites(world);
});
