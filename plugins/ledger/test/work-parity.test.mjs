// Work recording: the TypeScript ports must behave exactly like the legacy add_work.js and
// workplace_registry.js (same record line, insertion point, registry file, notices, errors).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import * as W from "../../../.test-build/shared-work.mjs";
import * as R from "../../../.test-build/shared-workplace-registry.mjs";
import { recordWork, workplaceOptions } from "../../../.test-build/ledger-work.mjs";

const legacyDir = path.join(import.meta.dirname, "legacy");
const read = n => fs.readFileSync(path.join(legacyDir, n), "utf8");
const REGISTRY_SOURCE_PATH = "98-System/05-lib/work/workplace_registry.js";
const loadModule = source => { const m = { exports: {} }; new Function("module", "exports", '"use strict";\n' + source)(m, m.exports); return m.exports; };
const addWork = loadModule(read("add_work.js"));
const legacyRegistry = loadModule(read("workplace_registry.js"));
const outcome = fn => { try { return { ok: fn() }; } catch (e) { return { error: e.message }; } };
const outcomeAsync = async fn => { try { return { ok: await fn() }; } catch (e) { return { error: e.message }; } };

test("pure Work helpers match the legacy add_work.js", () => {
  const durations = ["7:30", "0:00", "0:01", "24:00", "24:01", "25:00", "07:05", "7:5", " 7:30 ", "7:60", "", null, undefined, "abc", "12:345", "1:00\n"];
  for (const d of durations) assert.equal(W.parseWorkDuration(d), addWork.parseWorkDuration(d), String(d));
  for (const m of [0, 1, 59, 60, 61, 90, 1440, -1, 1.5, "90", "x", null, undefined]) assert.equal(W.formatWorkDuration(m), addWork.formatWorkDuration(m), String(m));
  for (const w of ["Lab", " Lab ", "", "  ", "[x]", "a\nb", "日本語", null, undefined, "a\u0001b", "a]b"]) {
    assert.equal(W.normalizeWorkplaceInput(w), addWork.normalizeWorkplaceInput(w), JSON.stringify(w));
    assert.deepEqual(outcome(() => W.buildWorkRecord("2026-12-07", 450, w)), outcome(() => addWork.buildWorkRecord("2026-12-07", 450, w)), JSON.stringify(w));
  }
  const record = "- [date:: 2026-12-07] [workplace:: Lab] [work_min:: 450]";
  const notes = ["", "\n", "# 今月の勤務\n", "# 今月の勤務", "# 今月の勤務\n\n", "# 今月の勤務\n- a\n\n# 次\ntext\n", "# 今月の勤務\r\n- a\r\n\r\n# 次\r\n", "intro\n\n# 今月の収入\n- x\n", "x\n# 今月の勤務\n- a\n- b\n## sub\ny\n", "no heading\r\n", "  # 今月の勤務  \n- a\n"];
  for (const n of notes) assert.equal(W.appendWorkRecord(n, record), addWork.appendWorkRecord(n, record), JSON.stringify(n));
  assert.equal(W.appendWorkRecord(null, record), addWork.appendWorkRecord(null, record));
});

// ---- fake Vault ----
const dirOf = p => p.split("/").slice(0, -1).join("/");
function makeVault({ files = {}, folders = [], failProcess = false, raceOnCreate = null, failCreateFolder = false } = {}) {
  const entries = new Map();
  const dirs = new Set(folders);
  for (const [p, content] of Object.entries(files)) { entries.set(p, { path: p, extension: p.split(".").pop(), content }); }
  let creates = 0;
  const vault = {
    getFileByPath: p => entries.get(p) ?? null,
    getAbstractFileByPath: p => entries.get(p) ?? (dirs.has(p) ? { path: p } : null),
    read: async f => f.content,
    process: async (f, fn) => { if (failProcess) throw new Error("process failed"); f.content = fn(f.content); },
    create: async (p, content) => {
      creates += 1;
      if (raceOnCreate && creates === 1) { entries.set(p, { path: p, extension: "json", content: raceOnCreate }); throw new Error("exists"); }
      if (entries.has(p)) throw new Error("exists");
      entries.set(p, { path: p, extension: p.split(".").pop(), content });
    },
    createFolder: async p => { if (failCreateFolder) throw new Error("mkdir failed"); if (dirs.has(p)) throw new Error("exists"); dirs.add(p); }
  };
  return { vault, snapshot: () => JSON.stringify([...entries.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([p, f]) => [p, f.content]).concat([[...dirs].sort()])) };
}

const registry = (workplaces, def) => JSON.stringify({ schema_version: 1, workplaces, default_workplace: def }, null, 2) + "\n";
const REG = "96-Global/01-workplace/workplaces.json";
const registryStates = {
  absent: {},
  oneDefault: { files: { [REG]: registry(["Lab"], "Lab") } },
  twoNoDefault: { files: { [REG]: registry(["Lab", "Cafe"], null) } },
  twoDefault: { files: { [REG]: registry(["Cafe", "Lab"], "Lab") } },
  corruptJson: { files: { [REG]: "{nope" } },
  wrongSchema: { files: { [REG]: JSON.stringify({ schema_version: 2, workplaces: [], default_workplace: null }) } },
  extraKey: { files: { [REG]: JSON.stringify({ schema_version: 1, workplaces: [], default_workplace: null, x: 1 }) } },
  duplicate: { files: { [REG]: JSON.stringify({ schema_version: 1, workplaces: ["Lab", "lab"], default_workplace: null }) } },
  badDefault: { files: { [REG]: JSON.stringify({ schema_version: 1, workplaces: ["Lab"], default_workplace: "Other" }) } },
  empty: { files: { [REG]: "" } },
  hugeName: { files: { [REG]: JSON.stringify({ schema_version: 1, workplaces: ["x".repeat(81)], default_workplace: null }) } },
  rootIsFile: { files: { "96-Global": "x" } },
  folderExists: { folders: ["96-Global", "96-Global/01-workplace"] },
  rootExists: { folders: ["96-Global"] },
  registryIsFolder: { folders: [REG] },
  failMkdir: { failCreateFolder: true },
  race: { raceOnCreate: registry(["Other"], "Other") },
  raceCorrupt: { raceOnCreate: "{bad" },
  failProcess: { files: { [REG]: registry(["Lab"], "Lab") }, failProcess: true }
};

test("workplace registry functions match the legacy workplace_registry.js", async () => {
  const names = ["Lab", "lab", "ＬＡＢ", "New Place", " Padded ", "", "  ", "[x]", "未指定", "a".repeat(80), "a".repeat(81), "日本語の勤務先", null, 5, "a\nb"];
  let compared = 0;
  for (const [stateName, state] of Object.entries(registryStates)) {
    {
      const a = makeVault(state), b = makeVault(state);
      assert.deepEqual(await outcomeAsync(() => R.readRegistry(b.vault)), await outcomeAsync(() => legacyRegistry.readRegistry({ vault: a.vault })), `read ${stateName}`);
      assert.equal(b.snapshot(), a.snapshot());
    }
    for (const name of names) for (const makeDefault of [false, true]) {
      const a = makeVault(state), b = makeVault(state);
      assert.deepEqual(await outcomeAsync(() => R.registerWorkplace(b.vault, name, makeDefault)), await outcomeAsync(() => legacyRegistry.registerWorkplace({ vault: a.vault }, name, makeDefault)), `register ${stateName} ${JSON.stringify(name)} ${makeDefault}`);
      assert.equal(b.snapshot(), a.snapshot(), `register ${stateName} ${JSON.stringify(name)} ${makeDefault}`);
      compared += 1;
    }
    for (const name of [...names, null]) {
      const a = makeVault(state), b = makeVault(state);
      assert.deepEqual(await outcomeAsync(() => R.setDefaultWorkplace(b.vault, name)), await outcomeAsync(() => legacyRegistry.setDefaultWorkplace({ vault: a.vault }, name)), `default ${stateName} ${JSON.stringify(name)}`);
      assert.equal(b.snapshot(), a.snapshot(), `default ${stateName} ${JSON.stringify(name)}`);
      compared += 1;
    }
  }
  assert.ok(compared > 800);
});

// ---- the whole flow ----
const MONTH = "01-MonthlyNote/2026/2026-12.md";
const monthlyNotes = {
  withHeading: "# 💰 今月の家計簿\n\n# 今月の勤務\n- [date:: 2026-12-01] [workplace:: Lab] [work_min:: 60]\n\n# 🧭 最近\n",
  noHeading: "# 💰 今月の家計簿\n",
  crlf: "# 今月の勤務\r\n- a\r\n\r\n# 次\r\n"
};

function legacyContext(vault, { answers, picks, active = null, today = "2026-12-07", notices }) {
  const queue = [...answers], pickQueue = [...picks];
  return {
    app: {
      workspace: { getActiveFile: () => active ? { basename: active } : null },
      vault: { ...vault, getAbstractFileByPath: p => p === REGISTRY_SOURCE_PATH ? { path: p, extension: "js" } : vault.getAbstractFileByPath(p),
        getFileByPath: p => p === REGISTRY_SOURCE_PATH ? { path: p, extension: "js" } : vault.getFileByPath(p),
        read: async f => f.path === REGISTRY_SOURCE_PATH ? read("workplace_registry.js") : vault.read(f) }
    },
    moment: (v, fmt, strict) => {
      const d = v === undefined ? today : v;
      const valid = /^(\d{4})-(\d{2})-(\d{2})$/.test(d) && W.isRealDate(d);
      return { format: f => f === "YYYY-MM-DD" ? d : f === "YYYY" ? d.slice(0, 4) : d.slice(0, 7), isValid: () => valid };
    },
    system: {
      prompt: async () => { const a = queue.shift(); return a === undefined ? null : a; },
      suggester: async (_labels, values) => { const p = pickQueue.shift(); return p === null || p === undefined ? null : (values[p] ?? null); }
    },
    Notice: function Notice(m) { notices.push(m); }
  };
}

test("recordWork writes exactly what the legacy add_work.js writes, for valid and invalid input", async () => {
  const dates = ["2026-12-07", "2026-12-31", "2026-02-30", "2026-13-01", "2026-12-7", "", "12/07/2026", "2027-01-05"];
  const durations = ["7:30", "0:00", "24:00", "24:01", "1:5", "abc", "", "0:01"];
  let compared = 0, recorded = 0;
  for (const [stateName, state] of Object.entries(registryStates)) for (const [noteName, note] of Object.entries(monthlyNotes)) for (const noteExists of [true, false]) {
    for (const date of dates) for (const duration of durations) {
      // each scenario: choose the first registered Workplace if any, otherwise register "Lab"
      const probe = makeVault({ ...state, files: { ...(state.files ?? {}), ...(noteExists ? { [MONTH]: note } : {}) } });
      const reg = await outcomeAsync(() => legacyRegistry.readRegistry({ vault: probe.vault }));
      if (reg.error) continue;
      const hasWorkplaces = reg.ok.workplaces.length > 0;
      const ordered = [...reg.ok.workplaces].sort((a, b) => a === reg.ok.default_workplace ? -1 : b === reg.ok.default_workplace ? 1 : a.localeCompare(b));
      const plans = hasWorkplaces
        ? [{ legacyPicks: [0], ts: { kind: "existing", name: ordered[0] } },
           { legacyPicks: [ordered.length, 0], extraAnswers: ["Brand New"], ts: { kind: "new", name: "Brand New", makeDefault: true } },
           { legacyPicks: [ordered.length, 1], extraAnswers: ["Brand New"], ts: { kind: "new", name: "Brand New", makeDefault: false } },
           { legacyPicks: [ordered.length], extraAnswers: ["[bad]"], ts: { kind: "new", name: "[bad]", makeDefault: false } }]
        : [{ legacyPicks: [], extraAnswers: ["Lab"], ts: { kind: "new", name: "Lab", makeDefault: false } },
           { legacyPicks: [], extraAnswers: ["  "], ts: { kind: "new", name: "  ", makeDefault: false } }];
      for (const plan of plans) {
        const files = { ...(state.files ?? {}), ...(noteExists ? { [MONTH]: note } : {}) };
        const a = makeVault({ ...state, files }), b = makeVault({ ...state, files });
        const noticesA = [], noticesB = [];
        const ctx = legacyContext(a.vault, { answers: [date, duration, ...(plan.extraAnswers ?? [])], picks: plan.legacyPicks, notices: noticesA });
        const legacy = await outcomeAsync(() => addWork(ctx));
        const port = await recordWork({ vault: b.vault, notify: m => noticesB.push(m) }, { date, duration, workplace: plan.ts, defaultDate: "2026-12-07" });
        const where = `${stateName}/${noteName}/exists=${noteExists} date=${JSON.stringify(date)} duration=${JSON.stringify(duration)} plan=${JSON.stringify(plan.ts)}`;
        assert.equal(b.snapshot(), a.snapshot(), `files: ${where}`);
        if (legacy.error) {
          // The legacy command let a write failure escape as an exception; the plugin reports it instead.
          assert.equal(port.status, "rejected", where);
          assert.ok(noticesB.length >= noticesA.length, where);
        } else {
          assert.deepEqual(noticesB, noticesA, `notices: ${where}`);
        }
        if (legacy.ok && legacy.ok !== null) {
          assert.equal(port.status, "recorded", where);
          assert.deepEqual({ date: port.date, workplace: port.workplace, work_min: port.work_min, target_path: port.target_path }, legacy.ok, where);
          recorded += 1;
        } else {
          assert.notEqual(port.status, "recorded", where);
        }
        compared += 1;
      }
    }
  }
  assert.ok(compared > 1500 && recorded > 100, `compared=${compared} recorded=${recorded}`);
});

test("the form lists the default Workplace first and never offers an unregistered one", async () => {
  const { vault } = makeVault({ files: { [REG]: registry(["Cafe", "Lab", "Zoo"], "Zoo") } });
  const options = await workplaceOptions(vault);
  assert.deepEqual(options.ordered, ["Zoo", "Cafe", "Lab"]);
  const note = makeVault({ files: { [REG]: registry(["Lab"], "Lab"), [MONTH]: monthlyNotes.withHeading } });
  const notices = [];
  const result = await recordWork({ vault: note.vault, notify: m => notices.push(m) }, { date: "2026-12-07", duration: "7:30", workplace: { kind: "existing", name: "Nowhere" } });
  assert.equal(result.status, "rejected");
  assert.doesNotMatch(note.snapshot(), /Nowhere/);
});

test("a write failure is reported and leaves the Monthly Note untouched", async () => {
  const note = makeVault({ files: { [REG]: registry(["Lab"], "Lab"), [MONTH]: monthlyNotes.withHeading }, failProcess: true });
  const before = note.snapshot();
  const notices = [];
  const result = await recordWork({ vault: note.vault, notify: m => notices.push(m) }, { date: "2026-12-07", duration: "7:30", workplace: { kind: "existing", name: "Lab" } });
  assert.deepEqual(result, { status: "rejected", reason: "write-failed" });
  assert.equal(note.snapshot(), before);
  assert.doesNotMatch(notices.join(" "), /process failed/);
});
