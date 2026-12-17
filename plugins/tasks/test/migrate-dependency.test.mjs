// "Migrate Task dependency blocks": exact block only, Task notes only, checked again at write time, and undoable byte for byte.
import assert from "node:assert/strict";
import test from "node:test";
import { migrate, plan, toLegacyBlock, toNewBlock, undoLast } from "../../../.test-build/tasks-migrate-dependency.mjs";

const LEGACY = '```dvjs\nawait dv.view("98-System/04-view/task_dependencies");\n```';
const NEW = "```core-task-dependencies\n```";
const body = (block, extra = "") => `---\ntype: task\n---\n# Title\n## Dependency\n\`\`\`meta-bind-embed\n[[x]]\n\`\`\`\n${block}\n${extra}`;

function world(notes, { answer = true } = {}) {
  const files = new Map(Object.entries(notes).map(([p, c]) => [p, { content: c, fm: p.startsWith("02-Task/") || p.startsWith("Other/") ? { type: p.includes("note-") ? "note" : "task" } : {} }]));
  const w = { files, log: { batches: [] }, notices: [], confirms: [], writes: [], answer, beforeWrite: null };
  w.deps = {
    markdownFiles: () => [...files.keys()].map(path => ({ path })),
    frontmatter: p => files.get(p)?.fm,
    readText: async p => files.get(p).content,
    processText: async (p, update) => { w.beforeWrite?.(p); const f = files.get(p); const next = update(f.content); if (next !== f.content) w.writes.push(p); f.content = next; },
    loadLog: async () => structuredClone(w.log), saveLog: async l => { w.log = structuredClone(l); },
    confirm: async info => { w.confirms.push(info); return w.answer; },
    now: () => "2026-12-17T00:00:00Z", notify: m => { w.notices.push(m); }
  };
  return w;
}

test("only the exact legacy block, once, is rewritten; the line ending is kept", () => {
  assert.equal(toNewBlock(body(LEGACY)).next, body(NEW));
  assert.equal(toNewBlock(body(LEGACY).replace(/\n/g, "\r\n")).next, body(NEW).replace(/\n/g, "\r\n"));
  assert.equal(toNewBlock(body(LEGACY.replace(";", ""))).next, body(NEW), "a missing semicolon is the same block");
  assert.equal(toNewBlock(body(`${LEGACY}\n${LEGACY}`)), null, "twice: left alone");
  assert.equal(toNewBlock(body('```dvjs\nawait dv.view("98-System/04-view/task_dependencies", { x: 1 });\n```')), null, "other arguments: left alone");
  assert.equal(toNewBlock(body("```dvjs\nconst a = 1;\n```")), null);
  assert.equal(toNewBlock(body(NEW)), null, "already migrated");
});

test("the migration is reversed exactly, whatever the block looked like", () => {
  const odd = '```dvjs  \n  await dv.view("98-System/04-view/task_dependencies")  \n```';
  for (const text of [body(LEGACY), body(LEGACY).replace(/\n/g, "\r\n"), body(LEGACY.replace(";", ""), "tail\n"), body(odd)]) {
    const { next, original } = toNewBlock(text);
    assert.equal(toLegacyBlock(next, original), text);
  }
  assert.ok(toLegacyBlock(body(NEW)).includes('await dv.view("98-System/04-view/task_dependencies");'), "without a record, the standard block");
  assert.equal(toLegacyBlock(body(LEGACY)), null);
});

test("plan: Task notes under 02-Task with the block; other notes and odd variants are not targets", async () => {
  const w = world({
    "02-Task/2026/12/a.md": body(LEGACY), "02-Task/2026/12/b.md": body(NEW), "02-Task/2026/12/c.md": body(`${LEGACY}\n${LEGACY}`),
    "02-Task/2026/12/note-d.md": body(LEGACY), "Other/e.md": body(LEGACY), "02-Task/2026/12/f.md": body('```dvjs\nawait dv.view("98-System/04-view/task_dependencies", {});\n```')
  });
  const { targets, skipped } = await plan(w.deps);
  assert.deepEqual(targets, ["02-Task/2026/12/a.md"]);
  assert.deepEqual(skipped, ["02-Task/2026/12/c.md", "02-Task/2026/12/f.md"]);
});

test("migrate: confirm first, then rewrite only the targets, and record them", async () => {
  const w = world({ "02-Task/a.md": body(LEGACY), "02-Task/b.md": body(LEGACY, "x"), "02-Task/c.md": body(NEW), "Other/e.md": body(LEGACY) });
  const result = await migrate(w.deps);
  assert.equal(w.confirms.length, 1);
  assert.equal(w.confirms[0].count, 2);
  assert.deepEqual(result, { migrated: 2, changedSince: 0 });
  assert.deepEqual(w.writes.sort(), ["02-Task/a.md", "02-Task/b.md"]);
  assert.equal(w.files.get("02-Task/a.md").content, body(NEW));
  assert.equal(w.files.get("Other/e.md").content, body(LEGACY), "notes outside 02-Task are untouched");
  assert.deepEqual(w.log.batches.map(b => b.entries.map(e => e.path)), [["02-Task/a.md", "02-Task/b.md"]]);
  assert.equal(w.log.batches[0].entries[0].original, LEGACY);
  assert.match(w.notices.at(-1), /2 件/);
});

test("migrate: cancelling writes nothing; nothing to do says so", async () => {
  const w = world({ "02-Task/a.md": body(LEGACY) }, { answer: false });
  assert.deepEqual(await migrate(w.deps), { migrated: 0, changedSince: 0 });
  assert.deepEqual(w.writes, []); assert.deepEqual(w.log.batches, []);
  const none = world({ "02-Task/a.md": body(NEW) });
  await migrate(none.deps);
  assert.equal(none.confirms.length, 0);
  assert.match(none.notices[0], /ありません/);
});

test("migrate: a note edited after the preview is left as it was", async () => {
  const w = world({ "02-Task/a.md": body(LEGACY), "02-Task/b.md": body(LEGACY) });
  w.beforeWrite = p => { if (p === "02-Task/a.md") w.files.get(p).content = body("edited by the user"); };
  const result = await migrate(w.deps);
  assert.deepEqual(result, { migrated: 1, changedSince: 1 });
  assert.equal(w.files.get("02-Task/a.md").content, body("edited by the user"));
  assert.deepEqual(w.log.batches[0].entries.map(e => e.path), ["02-Task/b.md"]);
});

test("undo: restores the recorded notes byte for byte and leaves edited ones", async () => {
  const original = { "02-Task/a.md": body(LEGACY), "02-Task/b.md": body(LEGACY.replace(";", ""), "tail").replace(/\n/g, "\r\n"), "02-Task/c.md": body(LEGACY) };
  const w = world(original);
  await migrate(w.deps);
  w.files.get("02-Task/c.md").content = body("rewritten by the user");
  const result = await undoLast(w.deps);
  assert.deepEqual(result, { restored: 2, skipped: 1 });
  assert.equal(w.files.get("02-Task/a.md").content, original["02-Task/a.md"]);
  assert.equal(w.files.get("02-Task/b.md").content, original["02-Task/b.md"], "even a block written without the semicolon comes back exactly");
  assert.equal(w.files.get("02-Task/c.md").content, body("rewritten by the user"));
  assert.deepEqual(w.log.batches, []);
  await undoLast(w.deps);
  assert.match(w.notices.at(-1), /取り消せる移行がありません/);
});

test("the log keeps the last five batches", async () => {
  const w = world({});
  w.log = { batches: Array.from({ length: 5 }, (_, i) => ({ at: String(i), entries: [] })) };
  w.files.set("02-Task/a.md", { content: body(LEGACY), fm: { type: "task" } });
  await migrate(w.deps);
  assert.equal(w.log.batches.length, 5);
  assert.deepEqual(w.log.batches.at(-1).entries.map(e => e.path), ["02-Task/a.md"]);
});
