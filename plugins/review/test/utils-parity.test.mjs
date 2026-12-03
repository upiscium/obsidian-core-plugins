// The shared TypeScript ports of proposal_idea_utils.js and knowledge_promotion_utils.js must agree
// with the originals on a wide range of inputs.
import assert from "node:assert/strict";
import test from "node:test";
import * as P from "../../../.test-build/shared-proposal.mjs";
import * as K from "../../../.test-build/shared-knowledge-promotion.mjs";
import { readLegacy, proposal, PROV, SOURCE, GENERATION } from "./world.mjs";

const lp = new Function(`"use strict"; return (${readLegacy("proposal_idea_utils.js")});`)();
const lk = new Function(`"use strict"; return (${readLegacy("knowledge_promotion_utils.js")});`)();
const outcome = fn => { try { return { ok: fn() }; } catch (e) { return { error: e.message }; } };

const PATH = "04-AI/Proposals/アイデアの種.md";
const proposals = [
  proposal(), proposal("tags: [a]\n"), proposal().replace(PROV, ""), proposal().replace(SOURCE, "z".repeat(64)),
  proposal().replace(`"generation_sha256":"${GENERATION}"`, `"generation_sha256":"short"`), proposal().replace(/\{.*\}/, "{bad"),
  proposal().replace(/```meta-bind-embed[\s\S]*?```\n\n/, ""), proposal().replace("# 見出し\n\n本文です。\n\n", ""),
  proposal().replace("---\ntype", "type"), proposal().replace("type: knowledge-proposal", "type: idea"),
  proposal().replace(/\n/g, "\r\n"), proposal() + "\r", proposal().replace("\n---\n", "\n---"), `${PROV}\n\nlater\n`, "", "   ",
  proposal().replace("[[knowledge-proposal-meta]]", "[[98-System/02-embed/00-meta/knowledge-proposal-meta|knowledge-proposal-meta]]"),
  proposal() + "\n\n\n", proposal().replace("本文です。", "本文です。\n\n```\ncode\n```")
];
const paths = [PATH, "04-AI/Proposals/sub/a.md", "04-AI/Proposals/a.txt", "04-AI/Proposals/.md", "11-Knowledge/a.md", "", null, undefined, "04-AI/Proposals/..md"];
const fms = [{ type: "knowledge-proposal" }, { type: " knowledge-proposal " }, { type: "idea" }, {}, null, undefined];

test("proposal helpers match the originals", () => {
  for (const p of paths) {
    assert.equal(P.isProposalPath(p), lp.isProposalPath(p), String(p));
    assert.deepEqual(outcome(() => P.ideaTitleFromPath(p)), outcome(() => lp.ideaTitleFromPath(p)), String(p));
    for (const fm of fms) assert.equal(P.isProposalNote(p, fm), lp.isProposalNote(p, fm));
  }
  for (const content of proposals) {
    assert.deepEqual(outcome(() => P.parseProvenance(content)), outcome(() => lp.parseProvenance(content)));
    assert.deepEqual(outcome(() => P.stripProposalEnvelope(content)), outcome(() => lp.stripProposalEnvelope(content)));
    for (const [created, workspace, project] of [["2026-12-03", "[[W]]", null], ["2026-12-03", "[[W]]", "[[P]]"], ["12/03/2026", "[[W]]", null], ["2026-12-03", "", null]]) {
      for (const sourcePath of paths.slice(0, 3)) for (const frontmatter of fms.slice(0, 3)) {
        const args = { sourcePath, frontmatter, content, created, workspace, project };
        assert.deepEqual(P.planIdeaConversion(args), lp.planIdeaConversion(args));
      }
    }
  }
  for (const value of [SOURCE, "x", "", null, SOURCE.toUpperCase()]) assert.deepEqual(outcome(() => P.requireSha(value, "L")), outcome(() => lp.requireSha(value, "L")));
});

test("knowledge promotion helpers match the originals", () => {
  const types = ["project-note", "workspace-note", "idea", "knowledge-proposal", "memo", "", null, undefined, " idea "];
  const embeds = { "project-note": "project-note-meta", "workspace-note": "workspace-note-meta", idea: "idea-meta", "knowledge-proposal": "knowledge-proposal-meta" };
  const block = name => `\`\`\`meta-bind-embed\n[[${name}]]\n\`\`\``;
  const contents = ["", "# plain", ...Object.values(embeds).flatMap(n => [block(n), `${block(n)}\n${block(n)}`, `x\n${block(n)}\ny`]),
    `${block("idea-meta")}\n${block("project-note-meta")}`, "```meta-bind-embed  \r\n[[idea-meta]]  \r\n```"];
  for (const type of types) {
    assert.equal(K.isPromotableType(type), lk.isPromotableType(type));
    assert.equal(K.managedEmbedName(type), lk.managedEmbedName(type));
    for (const content of contents) {
      assert.deepEqual(K.transformManagedEmbed(content, type), lk.transformManagedEmbed(content, type));
      const args = { sourcePath: "05-Idea/Note.md", frontmatter: { type, status: "x", category: "spec", source_type: "web", project: "p", workspace: "w", adopted_project: "a", adopted_at: "d", tags: ["t"], custom: 1 }, content };
      assert.deepEqual(K.planPromotion(args), lk.planPromotion(args));
    }
  }
  for (const sp of ["05-Idea/Note.md", "Note.md", "a/b.txt", "", null, "x/"]) for (const root of [undefined, "11-Knowledge", "K/", "K//"]) {
    assert.equal(K.destinationPath(sp, root), lk.destinationPath(sp, root), `${sp} ${root}`);
  }
  for (const category of ["manual", "bogus", null, undefined, ""]) for (const source_type of ["web", "bogus", undefined]) for (const type of ["knowledge-proposal", "idea"]) {
    const fm = { type, category, source_type, status: "s", priority: "p", lifecycle: "l", created: "c", title: "t", extra: [1] };
    const a = structuredClone(fm), b = structuredClone(fm);
    assert.deepEqual(K.promotedFrontmatter(fm), lk.promotedFrontmatter(fm));
    K.applyPromotedFrontmatter(a); lk.applyPromotedFrontmatter(b);
    assert.deepEqual(a, b);
  }
});
