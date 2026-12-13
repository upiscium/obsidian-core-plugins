// The Task table buttons (done, Inboxへ, 削除, 整理): the plugin must draw the same controls and, when clicked,
// write the same frontmatter, show the same notices, remove the row in the same cases, and trash the same note as the Dataview view did.
import assert from "node:assert/strict";
import test from "node:test";
import { taskTable } from "../../../.test-build/views-task-models.mjs";
import { drawAction } from "../../../.test-build/views-task-controls.mjs";
import { deleteConfirmMessage } from "../../../.test-build/views-task-actions.mjs";
import { FakeEl, shape } from "./fake-ctl-dom.mjs";
import { P1, pluginPages, A, runLegacyRaw, specs, TODAY } from "./task-fixture.mjs";

const TODAY_TEXT = "2026-12-08";
const name = p => p.split("/").pop().replace(/\.md$/, "");
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/** A small Vault: the notes of the fixture with their raw frontmatter, plus the calls the code makes. */
function makeWorld({ missing = new Set(), confirmAnswer = true, mutate = () => {} } = {}) {
  const fm = new Map(), files = new Map();
  for (const s of specs) {
    fm.set(s.p, structuredClone(s.fm));
    files.set(s.p, { path: s.p, extension: "md", basename: name(s.p), stat: { mtime: s.mtime, size: 100 } });
  }
  mutate(fm);
  const world = { fm, notices: [], trashed: [], confirms: [], writes: [] };
  world.app = {
    vault: {
      getMarkdownFiles: () => [...files.values()], getAbstractFileByPath: p => (missing.has(p) ? null : files.get(p) ?? null),
      trash: async (file, system) => { world.trashed.push([file.path, system]); }
    },
    metadataCache: { getFileCache: file => ({ frontmatter: fm.get(file.path) }) },
    fileManager: {
      processFrontMatter: async (file, fn) => { world.writes.push(file.path); fn(fm.get(file.path)); },
      generateMarkdownLink: (file, source, subpath, alias) => `[[${file.path}|${alias}|from ${source}]]`
    },
    workspace: { getActiveFile: () => null }
  };
  world.Notice = class { constructor(message) { world.notices.push(message); } };
  world.window = { moment: () => ({ format: () => TODAY_TEXT }), confirm: message => { world.confirms.push(message); return confirmAnswer; } };
  world.deps = {
    file: p => (missing.has(p) ? null : files.get(p) ?? null),
    update: async (file, mutateFn) => { world.writes.push(file.path); mutateFn(fm.get(file.path)); },
    notify: message => { world.notices.push(message); },
    today: () => TODAY_TEXT,
    link: (path, source, label) => `[[${path}|${label}|from ${source}]]`,
    frontmatter: file => fm.get(file.path),
    confirmDelete: async ({ message }) => { world.confirms.push(message); return confirmAnswer; },
    trash: async file => { world.trashed.push([file.path, false]); }
  };
  return world;
}

/** The controls of a table in a mode, as the legacy view built them and as the plugin draws them, keyed by Task path and header. */
async function controls(mode, options = {}) {
  const legacyWorld = makeWorld(options), pluginWorld = makeWorld(options);
  const raw = await runLegacyRaw("task_table.js", { mode }, {
    app: legacyWorld.app, Notice: legacyWorld.Notice, window: legacyWorld.window, document: { createElement: tag => new FakeEl(tag) }
  });
  const legacy = new Map();
  const taskCol = raw.headers.indexOf("Task");
  for (const row of raw.rows) {
    const tr = new FakeEl("tr");
    const byHeader = {};
    row.forEach((cell, i) => { if (cell instanceof FakeEl) { tr.appendChild(cell); byHeader[raw.headers[i]] = cell; } });
    legacy.set(row[taskCol].link.path, { tr, ...byHeader });
  }
  const model = taskTable(pluginPages, { mode, source: "02-Task", emptyMessage: "", project: null, workspace: null, actions: true }, TODAY);
  const plugin = new Map();
  for (const row of model.rows) {
    const byHeader = {};
    const path = row[model.headers.indexOf("Task")].link.path;
    const state = { removed: false };
    row.forEach((cell, i) => {
      if (typeof cell !== "object" || !("action" in cell)) return;
      const td = new FakeEl("td");
      drawAction(td, cell, () => { state.removed = true; }, () => pluginWorld.deps);
      byHeader[model.headers[i]] = td.children[0];
    });
    plugin.set(path, { state, ...byHeader });
  }
  return { legacy, plugin, legacyWorld, pluginWorld };
}

const TASK = p => `02-Task/2026/12/${p}.md`;
const observe = (world, path) => ({ fm: world.fm.get(path), notices: world.notices, trashed: world.trashed, writes: world.writes });

test("the controls are the same elements with the same labels in every mode", async () => {
  let seen = 0;
  for (const mode of ["primary", "overdue", "today", "next7", "next30", "later", "inbox", "backlog", "completed"]) {
    const { legacy, plugin } = await controls(mode);
    assert.deepEqual([...plugin.keys()].sort(), [...legacy.keys()].sort(), mode);
    for (const [path, mine] of plugin) for (const header of Object.keys(mine).filter(k => k !== "state")) {
      assert.deepEqual(shape(mine[header]), shape(legacy.get(path)[header]), `${mode} ${path} ${header}`);
      seen += 1;
    }
  }
  assert.ok(seen > 30);
});

test("done: status becomes done, `completed` keeps an existing date; the row goes", async () => {
  for (const withCompleted of [false, true]) {
    const mutate = fm => { if (withCompleted) fm.get(TASK("t03-primary")).completed = "2026-11-01"; };
    const { legacy, plugin, legacyWorld, pluginWorld } = await controls("primary", { mutate });
    for (const box of [legacy.get(TASK("t03-primary"))["完了"], plugin.get(TASK("t03-primary"))["完了"]]) {
      box.checked = true; await box.fire("change"); await settle();
      assert.equal(box.disabled, true);
    }
    assert.equal(plugin.get(TASK("t03-primary")).state.removed, true);
    assert.equal(legacy.get(TASK("t03-primary")).tr.removed, true);
    assert.deepEqual(observe(pluginWorld, TASK("t03-primary")), observe(legacyWorld, TASK("t03-primary")));
    assert.equal(pluginWorld.fm.get(TASK("t03-primary")).completed, withCompleted ? "2026-11-01" : TODAY_TEXT);
    assert.deepEqual(pluginWorld.notices, ["Taskを完了しました: Primary soon"]);
  }
});

test("done: unchecking does nothing, and a missing note fails the same way", async () => {
  const { legacy, plugin, legacyWorld, pluginWorld } = await controls("primary");
  for (const box of [legacy.get(TASK("t03-primary"))["完了"], plugin.get(TASK("t03-primary"))["完了"]]) { box.checked = false; await box.fire("change"); await settle(); }
  assert.deepEqual([pluginWorld.writes, pluginWorld.notices], [legacyWorld.writes, legacyWorld.notices]);
  assert.deepEqual(pluginWorld.writes, []);

  const missing = new Set([TASK("t03-primary")]);
  const l = await controls("primary", { missing }), real = console.error;
  console.error = () => {};
  try {
    // the view still lists the Task (its page is in Dataview's index) but the vault cannot find the file
    for (const box of [l.legacy.get(TASK("t03-primary"))["完了"], l.plugin.get(TASK("t03-primary"))["完了"]]) { box.checked = true; await box.fire("change"); await settle(); }
  } finally { console.error = real; }
  assert.deepEqual(l.pluginWorld.notices, ["Taskの完了処理に失敗しました。"]);
  assert.deepEqual(l.pluginWorld.notices, l.legacyWorld.notices);
  for (const side of [l.legacy.get(TASK("t03-primary")), l.plugin.get(TASK("t03-primary"))]) {
    assert.equal(side["完了"].checked, false); assert.equal(side["完了"].disabled, false);
  }
  assert.equal(l.plugin.get(TASK("t03-primary")).state.removed, false);
  assert.equal(l.legacy.get(TASK("t03-primary")).tr.removed, false);
});

test("Inboxへ: a Backlog item goes to the Inbox", async () => {
  const { legacy, plugin, legacyWorld, pluginWorld } = await controls("backlog");
  const path = TASK("t10-backlog");
  for (const b of [legacy.get(path)["昇格"], plugin.get(path)["昇格"]]) { await b.fire("click"); await settle(); }
  assert.deepEqual(observe(pluginWorld, path), observe(legacyWorld, path));
  assert.deepEqual([pluginWorld.fm.get(path).backlog, pluginWorld.fm.get(path).triaged], [false, false]);
  assert.deepEqual(pluginWorld.notices, ["Inboxへ移動しました: Backlog one"]);
  assert.equal(plugin.get(path).state.removed, true);
  assert.equal(legacy.get(path).tr.removed, true);
});

test("削除: confirms with the same words, then trashes only that note; cancelling leaves it", async () => {
  for (const [mode, path, header, confirmAnswer] of [
    ["primary", TASK("t03-primary"), "削除", true], ["completed", TASK("t12-done"), "削除", true], ["backlog", TASK("t11-backlog"), "削除", true],
    ["inbox", TASK("t08-inbox"), "削除", true], ["primary", TASK("t03-primary"), "削除", false]
  ]) {
    const { legacy, plugin, legacyWorld, pluginWorld } = await controls(mode, { confirmAnswer });
    for (const b of [legacy.get(path)[header], plugin.get(path)[header]]) { await b.fire("click"); await settle(); }
    assert.deepEqual(pluginWorld.trashed, legacyWorld.trashed, `${mode} ${path} trashed`);
    assert.deepEqual(pluginWorld.notices, legacyWorld.notices, `${mode} ${path} notices`);
    assert.deepEqual(pluginWorld.confirms, legacyWorld.confirms, `${mode} ${path} confirmation`);
    assert.equal(plugin.get(path).state.removed, legacy.get(path).tr.removed);
    assert.equal(plugin.get(path)[header].disabled, legacy.get(path)[header].disabled);
    assert.equal(plugin.get(path).state.removed, confirmAnswer);
    assert.equal(pluginWorld.trashed.length, confirmAnswer ? 1 : 0);
  }
  assert.match(deleteConfirmMessage("X"), /^Task「X」をゴミ箱へ移動します。\n依存参照は更新されず/);
});

test("削除 in the completed list only trashes a done Task", async () => {
  // the Task was reopened after the list was drawn: the completed list must refuse it, in both implementations
  const mutate = fm => { fm.get(TASK("t12-done")).status = "todo"; };
  const { legacy, plugin, legacyWorld, pluginWorld } = await controls("completed");
  for (const w of [legacyWorld, pluginWorld]) mutate(w.fm);
  for (const b of [legacy.get(TASK("t12-done"))["削除"], plugin.get(TASK("t12-done"))["削除"]]) { await b.fire("click"); await settle(); }
  assert.deepEqual(pluginWorld.trashed, []);
  assert.deepEqual(pluginWorld.notices, legacyWorld.notices);
  assert.deepEqual(pluginWorld.notices, ["削除: 完了済みTaskのみ削除できます。"]);
});

async function triage(path, steps) {
  const c = await controls("inbox");
  const drive = async el => {
    const [, panel] = el.children;
    const fields = Object.fromEntries(panel.children.filter(x => x.tag === "label").map(l => [l.children[0].textContent, l.children[1]]));
    await steps(fields);
    const apply = panel.children.at(-1);
    await apply.fire("click"); await settle();
    return { fields, apply };
  };
  const mine = await drive(c.plugin.get(path)["整理"]), old = await drive(c.legacy.get(path)["整理"]);
  return { c, mine, old };
}
const change = async (field, value) => { field.value = value; await field.fire("change"); };

test("整理: priority, dates, Workspace and Project are written like the Dataview view wrote them", async () => {
  const path = TASK("t08-inbox");
  const { c, mine, old } = await triage(path, async f => {
    await change(f.Priority, "high");
    await change(f.Due, "2026-12-20"); await change(f.Start, "2026-12-10");
    await change(f.Workspace, `${A}.md`);
    assert.ok(f.Project.children.length >= 4, "the Projects of the chosen Workspace are offered");
    assert.ok(f.Project.children.every(o => o.value === "" || o.value.startsWith("10-Project/")));
    await change(f.Project, `${P1}.md`);
  });
  assert.deepEqual(shape(mine.fields.Project), shape(old.fields.Project));
  assert.deepEqual(observe(c.pluginWorld, path), observe(c.legacyWorld, path));
  const fm = c.pluginWorld.fm.get(path);
  assert.deepEqual([fm.priority, fm.start, fm.due, fm.triaged], ["high", "2026-12-10", "2026-12-20", true]);
  assert.match(fm.workspace, /^\[\[03-Workspace\/Alpha\/Alpha\.md\|/);
  assert.match(fm.project, /^\[\[10-Project\/P1\/P1\.md\|/);
  assert.equal(c.plugin.get(path).state.removed, true);
  assert.equal(c.legacy.get(path).tr.removed, true);
});

test("整理: changing the Workspace resets the Project list; 'none' priority clears it", async () => {
  const path = TASK("t08-inbox");
  const { c, mine, old } = await triage(path, async f => {
    await change(f.Due, "2026-12-15");
    await change(f.Workspace, `${A}.md`); await change(f.Project, `${P1}.md`);
    await change(f.Workspace, "");
    await change(f.Priority, "none");
  });
  assert.deepEqual(shape(mine.fields.Project), shape(old.fields.Project));
  assert.deepEqual(observe(c.pluginWorld, path), observe(c.legacyWorld, path));
  const fm = c.pluginWorld.fm.get(path);
  assert.deepEqual([fm.priority, fm.workspace, fm.project, fm.triaged], [null, null, null, true]);
});

test("整理: invalid input is refused with the same message and keeps the row", async () => {
  const cases = [["", ""], ["2026-02-30", ""], ["2026-12-10", "2026-12-20"]];
  const real = console.error; console.error = () => {};
  try {
    for (const [due, start] of cases) {
      const path = TASK("t08-inbox");
      const { c, mine, old } = await triage(path, async f => { await change(f.Due, due); await change(f.Start, start); });
      assert.deepEqual(c.pluginWorld.notices, c.legacyWorld.notices, `due=${due} start=${start}`);
      assert.deepEqual(c.pluginWorld.writes, []);
      assert.equal(mine.apply.disabled, old.apply.disabled);
      assert.equal(mine.apply.disabled, false);
      assert.equal(c.plugin.get(path).state.removed, false);
    }
    const first = await triage(TASK("t08-inbox"), async f => { await change(f.Due, ""); });
    assert.deepEqual(first.c.pluginWorld.notices, ["Dueは必須です。"]);
  } finally { console.error = real; }
});

test("整理: an Inbox Task already in an assignable Workspace starts on it", async () => {
  const { legacy, plugin } = await controls("inbox");
  // t09 points at an archived Workspace, which is not offered: both start on "Workspaceなし"
  const path = TASK("t09-inbox");
  const mine = shape(plugin.get(path)["整理"]), old = shape(legacy.get(path)["整理"]);
  assert.deepEqual(mine, old);
  const workspaceOptions = mine.children[1].children.find(l => l.children[0].text === "Workspace").children[1].children;
  assert.equal(workspaceOptions.find(o => o.selected).value, "");
});
