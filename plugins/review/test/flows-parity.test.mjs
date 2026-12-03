// Discard / Keep as Idea / Promote to Knowledge: the TypeScript flows must behave exactly like the
// legacy scripts (results, notices, questions, resulting Vault) including failures and rollbacks.
import assert from "node:assert/strict";
import test from "node:test";
import { discardProposal, keepProposalAsIdea, promoteToKnowledge } from "../../../.test-build/review-flows.mjs";
import { GENERATION, PROV, SOURCE, makeWorld, proposal, runLegacy } from "./world.mjs";

const PATH = "04-AI/Proposals/アイデアの種.md";
const proposalFm = { type: "knowledge-proposal", status: "proposed", category: "manual", source_type: "web" };
const ws = (lifecycle, extra = {}) => ({ fm: { type: "workspace", lifecycle, title: extra.title ?? "WS", ...extra.fm } });
const pj = (status, workspace, title) => ({ fm: { type: "project", status, workspace, title } });

const baseNotes = () => ({
  [PATH]: { content: proposal(), fm: proposalFm },
  "04-AI/Proposals/Other.md": { content: proposal(), fm: proposalFm },
  "04-AI/Proposals/NotProposal.md": { content: proposal(), fm: { type: "memo" } },
  "04-AI/Proposals/Broken.md": { content: proposal().replace(PROV, ""), fm: proposalFm },
  "04-AI/Proposals/Bad:Name.md": { content: proposal(), fm: proposalFm },
  "04-AI/Proposals/###.md": { content: proposal(), fm: proposalFm },
  "03-Workspace/A/A.md": ws("active", { title: "Alpha" }),
  "03-Workspace/B/B.md": ws("archived", { title: "Beta" }),
  "10-Project/P/P.md": pj("running", "[[03-Workspace/A/A|Alpha]]", "Proj"),
  "10-Project/Q/Q.md": pj("done", "[[03-Workspace/A/A|Alpha]]", "Done"),
  "05-Idea/Taken.md": { content: "x", fm: { type: "idea" } },
  "05-Idea/アイデアの種.md": { content: "x", fm: { type: "idea" } },
  "05-Idea/Note.md": { content: "idea body", fm: { type: "idea", title: "Note" } },
  "02-Task/T.md": { content: "task", fm: { type: "task" } },
  "11-Knowledge/Existing.md": { content: "k", fm: { type: "knowledge-note" } },
  "Dashboard.md": { content: "", fm: {} }
});

const promotables = {
  idea: n => `---\ntype: idea\n---\n\`\`\`meta-bind-embed\n[[idea-meta]]\n\`\`\`\n# ${n}\n`,
  projectNote: n => `---\ntype: project-note\n---\n\`\`\`meta-bind-embed\n[[project-note-meta]]\n\`\`\`\n# ${n}\n`,
  workspaceNote: n => `---\ntype: workspace-note\n---\n\`\`\`meta-bind-embed\n[[workspace-note-meta]]\n\`\`\`\n# ${n}\n`,
  noEmbed: n => `---\ntype: idea\n---\n# ${n}\n`,
  doubleEmbed: n => `---\ntype: idea\n---\n\`\`\`meta-bind-embed\n[[idea-meta]]\n\`\`\`\n\`\`\`meta-bind-embed\n[[idea-meta]]\n\`\`\`\n# ${n}\n`
};

const outcomeKey = r => JSON.stringify(r);
const compare = async (file, flow, options, where, counters) => {
  const a = makeWorld(options), b = makeWorld(options);
  const legacy = await runLegacy(file, a);
  const port = await flow(b.deps);
  assert.equal(outcomeKey(port), outcomeKey(legacy), `result: ${where}`);
  assert.deepEqual(b.log.notices, a.log.notices, `notices: ${where}`);
  assert.deepEqual(b.log.asked, a.log.asked, `questions: ${where}`);
  assert.equal(b.snapshot(), a.snapshot(), `vault: ${where}`);
  counters.scenarios += 1;
  counters.statuses.add(`${legacy.status ?? "threw"}`);
};

test("discard_proposal: TypeScript flow matches the legacy script", async () => {
  const counters = { scenarios: 0, statuses: new Set() };
  const actives = [null, ...Object.keys(baseNotes())];
  for (const active of actives) for (const answers of [[0], [1], [null]]) for (const fail of [{}, { trash: true }]) {
    await compare("discard_proposal.js", discardProposal, { notes: baseNotes(), active, answers, fail }, `${active} ${answers} ${JSON.stringify(fail)}`, counters);
  }
  for (const s of ["discarded", "cancelled", "failed", "rejected"]) assert.ok(counters.statuses.has(s), s);
});

test("keep_proposal_as_idea: TypeScript flow matches the legacy script, including failures and rollbacks", async () => {
  const counters = { scenarios: 0, statuses: new Set() };
  const actives = [null, PATH, "04-AI/Proposals/Other.md", "04-AI/Proposals/NotProposal.md", "04-AI/Proposals/Broken.md",
    "04-AI/Proposals/Bad:Name.md", "05-Idea/Note.md", "Dashboard.md"];
  const answerSets = [[0, 0], [0, 1], ["Alpha", "Proj"], ["Alpha", null], ["Beta"], [null], [5], []];
  const failures = [{}, { rename: [1] }, { modify: [1] }, { rename: [1, 2] }, { modify: [1, 2] }, { rename: [2], modify: [1] },
    { createFolder: true }, { open: true }];
  const variants = [
    notes => notes,
    notes => { delete notes["05-Idea/アイデアの種.md"]; delete notes["05-Idea/Taken.md"]; return notes; },
    notes => { notes["05-Idea/Dup.md"] = { content: "", fm: { type: "idea", ai_proposal_source_sha256: SOURCE, ai_proposal_generation_sha256: GENERATION } }; return notes; },
    notes => { notes["05-Idea/Dup.md"] = { content: "", fm: { type: "idea", ai_proposal_source_sha256: SOURCE, ai_proposal_generation_sha256: "c".repeat(64) } }; return notes; },
    notes => { for (const k of Object.keys(notes)) if (k.startsWith("03-Workspace/A")) delete notes[k]; return notes; }
  ];
  for (const [vi, variant] of variants.entries()) for (const active of actives) for (const answers of answerSets) for (const fail of failures) {
    await compare("keep_proposal_as_idea.js", keepProposalAsIdea, { notes: variant(baseNotes()), active, answers, fail }, `variant=${vi} ${active} ${JSON.stringify(answers)} ${JSON.stringify(fail)}`, counters);
  }
  for (const s of ["kept", "failed", "cancelled", "rejected"]) assert.ok(counters.statuses.has(s), `${s} in ${[...counters.statuses]}`);
  assert.ok(counters.scenarios > 1000);
});

test("promote_to_knowledge: TypeScript flow matches the legacy script, including failures and rollbacks", async () => {
  const counters = { scenarios: 0, statuses: new Set() };
  const notes = () => {
    const n = baseNotes();
    for (const [key, make] of Object.entries(promotables)) n[`05-Idea/${key}.md`] = { content: make(key), fm: { type: key === "projectNote" ? "project-note" : key === "workspaceNote" ? "workspace-note" : "idea", title: key, project: "[[P]]", adopted_project: "[[P]]", adopted_at: "2026-11-01", tags: ["t"] } };
    n["05-Idea/Existing.md"] = { content: promotables.idea("Existing"), fm: { type: "idea" } };
    return n;
  };
  const actives = [null, PATH, "02-Task/T.md", "Dashboard.md", ...Object.keys(promotables).map(k => `05-Idea/${k}.md`), "05-Idea/Existing.md"];
  const failures = [{}, { rename: [1] }, { modify: [1] }, { update: [1] }, { rename: [1, 2] }, { update: [1], modify: [2] }, { update: [1], rename: [2] }, { open: true }];
  for (const withFolder of [true, false]) for (const active of actives) for (const answers of [[0], [1], [null]]) for (const fail of failures) {
    const options = { notes: notes(), active, answers, fail };
    if (!withFolder) { for (const k of Object.keys(options.notes)) if (k.startsWith("11-Knowledge")) delete options.notes[k]; }
    else options.folders = ["11-Knowledge"];
    await compare("promote_to_knowledge.js", promoteToKnowledge, options, `folder=${withFolder} ${active} ${answers} ${JSON.stringify(fail)}`, counters);
  }
  for (const s of ["promoted", "failed", "cancelled", "rejected"]) assert.ok(counters.statuses.has(s), `${s} in ${[...counters.statuses]}`);
});
