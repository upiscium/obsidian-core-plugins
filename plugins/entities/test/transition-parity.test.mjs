// Adopt / Cancel adoption / Archive: the TypeScript port must behave exactly like the legacy
// transition_idea.js (#233) on the same fake Vault: same result, same notices, same bytes written,
// including when the Vault changes while the user is choosing or confirming.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { transitionIdea } from "../../../.test-build/entities-transition.mjs";

const legacyDir = path.join(import.meta.dirname, "legacy");
const readLegacy = name => fs.readFileSync(path.join(legacyDir, name), "utf8");
const helpers = Object.fromEntries(["reference_utils", "entity_meta_utils", "idea_meta_utils"]
  .map(n => [`98-System/01-script/${n}.js`, readLegacy(`${n}.js`)]));
const legacyCode = readLegacy("transition_idea.js");

const yaml = fm => JSON.stringify(fm, null, 2);
const encode = (fm, body = "Body preserved\n") => `---\n${yaml(fm)}\n---\n${body}`;
const parse = raw => {
  const match = raw.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match) throw Error("bad yaml");
  return JSON.parse(match[1]);
};

function harness({ idea = {}, workspace = {}, projects = [], confirm = true, choose = 0, moment = "2026-10-28", missing = [],
  parseThrows = false, onChooser, beforeCallback, callbackMutation, cacheOverride } = {}) {
  const files = new Map();
  let writes = 0;
  const notices = [];
  const make = (p, fm, body = "Body preserved\n", extension = p.split(".").at(-1)) => {
    const file = { path: p, basename: p.split("/").at(-1).replace(/\.[^.]+$/, ""), extension, stat: { mtime: 1, size: 1 }, raw: encode(fm, body) };
    files.set(p, file); file.stat.size = file.raw.length;
    return file;
  };
  make("03-Workspace/Studio.md", { type: "workspace", lifecycle: "active", ...workspace });
  const ideaFile = make("05-Idea/Idea.md", { type: "idea", status: "active", workspace: "[[03-Workspace/Studio]]", custom: "keep", ...idea }, "Idea body\n");
  projects.forEach((p, i) => make(p.path ?? `10-Project/Project${i + 1}.md`, { type: "project", status: "planning", workspace: "[[03-Workspace/Studio]]", ...p.fm }));
  const get = p => files.get(p) ?? null;
  const app = {
    workspace: { getActiveFile: () => ideaFile },
    vault: {
      getAbstractFileByPath: p => {
        if (missing.includes(p)) return null;
        if (p.startsWith("98-System/01-script/")) return { path: p, extension: "js" };
        return get(p);
      },
      getMarkdownFiles: () => [...files.values()].filter(f => f.extension === "md"),
      read: async file => { if (!file) throw Error("missing"); return file.path.startsWith("98-System/01-script/") ? helpers[file.path] : file.raw; }
    },
    metadataCache: { getFileCache: file => ({ frontmatter: cacheOverride?.(file) ?? parse(file.raw) }) },
    fileManager: { processFrontMatter: async (file, callback) => {
      beforeCallback?.(file);
      const current = parse(file.raw), draft = structuredClone(current);
      callbackMutation?.(draft, file);
      callback(draft);
      const body = file.raw.match(/^---\n[\s\S]*?\n---\n([\s\S]*)$/)?.[1] ?? "";
      file.raw = encode(draft, body); file.stat.mtime++; file.stat.size = file.raw.length; writes++;
    } }
  };
  const asked = [];
  const tp = {
    app,
    obsidian: { parseYaml: text => { if (parseThrows) throw Error("untrusted parser detail"); return JSON.parse(text); }, Notice: function Notice(message) { notices.push(message); } },
    system: { suggester: async (labels, choices, _multiple, prompt) => {
      asked.push([prompt, labels]);
      const targetChoices = choices.some?.(x => x?.file && x?.fm);
      if (targetChoices) { await onChooser?.({ choices, prompt, files, app }); return choices[choose] ?? null; }
      return confirm;
    } }
  };
  const deps = {
    activeFile: () => app.workspace.getActiveFile(),
    markdownFiles: () => app.vault.getMarkdownFiles(),
    fileByPath: p => app.vault.getAbstractFileByPath(p),
    read: file => app.vault.read(file),
    cachedFrontmatter: file => app.metadataCache.getFileCache(file)?.frontmatter,
    parseYaml: text => tp.obsidian.parseYaml(text),
    update: (file, mutate) => app.fileManager.processFrontMatter(file, mutate),
    choose: (prompt, labels, values) => tp.system.suggester(labels, values, false, prompt),
    today: () => moment,
    notify: m => notices.push(m)
  };
  return { tp, deps, files, notices, asked, get writes() { return writes; }, moment };
}

async function runLegacy(env, action) {
  const module = { exports: {} };
  new Function("module", "exports", "window", legacyCode)(module, module.exports, { moment: () => ({ format: () => env.moment }) });
  return module.exports(env.tp, action);
}

// The only intended wording difference: the plugin does not run under Templater.
const normalizeNotices = list => list.map(m => m.replace("対象ノートを確認してから再試行するか、Templater設定を確認してください。", "対象ノートを確認してから再試行するか、設定を確認してください。"));
const snapshot = env => JSON.stringify([...env.files.entries()].map(([p, f]) => [p, f.raw, f.stat]));
const P = (status = "planning", extra = {}) => ({ fm: { status, ...extra } });
const link = (p, alias) => alias ? `[[${p}|${alias}]]` : `[[${p}]]`;

const ideas = {
  active: {},
  activeRelated: { project: "[[10-Project/Project1]]" },
  activeCrossRelated: { project: "[[10-Project/Foreign]]" },
  activeFragment: { project: "[[10-Project/Project1#h]]" },
  activeWithAdoption: { adopted_project: "[[10-Project/Project1]]", adopted_at: "2026-10-01" },
  adoptedComplete: { status: "adopted", adopted_project: "[[10-Project/Project1]]", adopted_at: "2026-10-01" },
  adoptedOther: { status: "adopted", adopted_project: "[[10-Project/Project2]]", adopted_at: "2026-10-01" },
  adoptedBadDate: { status: "adopted", adopted_project: "[[10-Project/Project1]]", adopted_at: "2026-02-30" },
  adoptedLegacy: { status: "adopted" },
  adoptedPartial: { status: "adopted", adopted_project: "[[10-Project/Project1]]" },
  adoptedGone: { status: "adopted", adopted_project: "[[10-Project/Gone]]", adopted_at: "2026-10-01", project: "[[10-Project/Gone]]" },
  archivedComplete: { status: "archived", adopted_project: "[[10-Project/Project1]]", adopted_at: "2026-10-01" },
  archivedClean: { status: "archived" },
  badStatus: { status: "todo" },
  notIdea: { type: "memo" },
  noWorkspace: { workspace: null },
  badWorkspace: { workspace: "[[03-Workspace/Nowhere]]" },
  arrayWorkspace: { workspace: ["[[03-Workspace/Studio]]"] }
};
const projectSets = {
  basic: [P("planning"), P("running"), P("stopped"), P("planning", { workspace: "[[03-Workspace/Other]]" }), P("done")],
  none: [],
  foreign: [{ path: "10-Project/Foreign.md", fm: { status: "running", workspace: "[[03-Workspace/Other]]" } }, P("planning")],
  ambiguousBasename: [P("planning"), { path: "10-Project/sub/Project1.md", fm: { status: "planning" } }],
  badOwner: [P("planning", { workspace: "[[Nowhere]]" }), P("running")]
};
const workspaces = { active: {}, inactive: { lifecycle: "inactive" }, archived: { lifecycle: "archived" }, notWorkspace: { type: "memo" } };
const interferences = {
  none: {},
  projectStatusChangesInChooser: { onChooser: ({ files }) => { const f = files.get("10-Project/Project1.md"); if (f) { const fm = parse(f.raw); fm.status = "done"; f.raw = encode(fm); f.stat.mtime++; f.stat.size = f.raw.length; } } },
  ideaEditedInChooser: { onChooser: ({ files }) => { const f = files.get("05-Idea/Idea.md"); const fm = parse(f.raw); fm.custom = "changed"; f.raw = encode(fm); f.stat.mtime++; f.stat.size = f.raw.length; } },
  projectDeletedInChooser: { onChooser: ({ files }) => { files.delete("10-Project/Project1.md"); } },
  workspaceArchivedInChooser: { onChooser: ({ files }) => { const f = files.get("03-Workspace/Studio.md"); const fm = parse(f.raw); fm.lifecycle = "archived"; f.raw = encode(fm); f.stat.mtime++; f.stat.size = f.raw.length; } },
  cacheLags: { cacheOverride: file => file.path === "05-Idea/Idea.md" ? { type: "idea", status: "active", workspace: "[[03-Workspace/Studio]]" } : undefined },
  callbackTargetChanged: { callbackMutation: draft => { if (draft.status) draft.status = "archived"; } },
  beforeCallbackEdit: { beforeCallback: file => { const fm = parse(file.raw); fm.custom = "edited"; file.raw = encode(fm); file.stat.mtime++; file.stat.size = file.raw.length; } },
  parserThrows: { parseThrows: true },
  workspaceMissing: { missing: ["03-Workspace/Studio.md"] }
};

test("TypeScript port matches the legacy transition_idea.js for every action, Vault state and interference", async () => {
  let scenarios = 0;
  const outcomes = new Set();
  for (const action of ["adopt", "revoke", "archive"]) {
    for (const [ideaName, idea] of Object.entries(ideas)) {
      for (const [setName, projects] of Object.entries(projectSets)) {
        for (const [wsName, workspace] of Object.entries(workspaces)) {
          for (const [interferenceName, interference] of Object.entries(interferences)) {
            for (const [choose, confirm, moment] of [[0, true, "2026-10-28"], [1, true, "2026-10-28"], [2, true, "2026-10-28"], [0, false, "2026-10-28"], [null, true, "2026-10-28"], [0, true, "not-a-date"]]) {
              const options = { idea, workspace, projects, choose, confirm, moment, ...interference };
              const a = harness(options), b = harness(options);
              const legacy = await runLegacy(a, action);
              const port = await transitionIdea(b.deps, action);
              const where = `${action} idea=${ideaName} projects=${setName} ws=${wsName} interference=${interferenceName} choose=${choose} confirm=${confirm} moment=${moment}`;
              assert.deepEqual(port, legacy, `result: ${where}`);
              assert.deepEqual(normalizeNotices(b.notices), normalizeNotices(a.notices), `notices: ${where}`);
              assert.deepEqual(b.asked, a.asked, `questions: ${where}`);
              assert.equal(snapshot(b), snapshot(a), `files: ${where}`);
              assert.equal(b.writes, a.writes, `writes: ${where}`);
              outcomes.add(`${action}:${legacy.status}`);
              scenarios += 1;
            }
          }
        }
      }
    }
  }
  assert.ok(scenarios > 20000, `only ${scenarios} scenarios`);
  for (const key of ["adopt:adopted", "adopt:unchanged", "adopt:refused", "adopt:cancelled", "revoke:revoked", "revoke:refused",
    "archive:archived", "archive:unchanged", "archive:refused", "adopt:error"]) {
    assert.ok(outcomes.has(key), `no scenario produced ${key}; got ${[...outcomes]}`);
  }
});

test("adoption writes the three fields together; revoke clears them; related project, body and custom keys are preserved", async () => {
  const adopt = harness({ projects: [P("planning")], idea: { project: "[[10-Project/Project1]]" } });
  assert.deepEqual(await transitionIdea(adopt.deps, "adopt"), { status: "adopted" });
  const fm = parse(adopt.files.get("05-Idea/Idea.md").raw);
  assert.deepEqual([fm.status, fm.adopted_project, fm.adopted_at, fm.project, fm.custom],
    ["adopted", "[[10-Project/Project1]]", "2026-10-28", "[[10-Project/Project1]]", "keep"]);
  assert.match(adopt.files.get("05-Idea/Idea.md").raw, /Idea body/);

  const again = await transitionIdea(adopt.deps, "adopt");
  assert.deepEqual(again, { status: "unchanged" });
  assert.equal(parse(adopt.files.get("05-Idea/Idea.md").raw).adopted_at, "2026-10-28");

  const revoke = await transitionIdea(adopt.deps, "revoke");
  assert.deepEqual(revoke, { status: "revoked" });
  const after = parse(adopt.files.get("05-Idea/Idea.md").raw);
  assert.equal(after.status, "active");
  assert.ok(!("adopted_project" in after) && !("adopted_at" in after));
  assert.equal(after.project, "[[10-Project/Project1]]");
});

test("a note without frontmatter under 10-Project is skipped (intended difference: the legacy script refuses to adopt at all)", async () => {
  const addNoise = env => {
    for (const [name, raw] of [["NoFrontmatter", "just some text, no frontmatter\n"], ["Broken", "---\n[1, 2]\n---\nbody\n"], ["Unclosed", "---\ntype: project\n"]]) {
      env.files.set(`10-Project/${name}.md`, { path: `10-Project/${name}.md`, basename: name, extension: "md", stat: { mtime: 1, size: raw.length }, raw });
    }
  };
  const legacy = harness({ projects: [P("planning")] }); addNoise(legacy);
  assert.equal((await runLegacy(legacy, "adopt")).status, "refused");

  const port = harness({ projects: [P("planning")] }); addNoise(port);
  assert.deepEqual(await transitionIdea(port.deps, "adopt"), { status: "adopted" });
  assert.equal(parse(port.files.get("05-Idea/Idea.md").raw).adopted_project, "[[10-Project/Project1]]");
  // The noise notes are never offered as candidates and never touched.
  assert.deepEqual(port.asked[0][1], ["10-Project/Project1.md"]);
  assert.equal(port.files.get("10-Project/NoFrontmatter.md").raw, "just some text, no frontmatter\n");

  // With only noise there is still nothing to adopt into.
  const onlyNoise = harness({ projects: [] }); addNoise(onlyNoise);
  assert.deepEqual(await transitionIdea(onlyNoise.deps, "adopt"), { status: "refused" });
  assert.equal(onlyNoise.writes, 0);
});

test("a source Idea or Workspace without frontmatter still refuses", async () => {
  const noFmIdea = harness({ projects: [P("planning")] });
  noFmIdea.files.get("05-Idea/Idea.md").raw = "no frontmatter at all\n";
  assert.equal((await transitionIdea(noFmIdea.deps, "adopt")).status, "refused");
  assert.equal(noFmIdea.writes, 0);

  const noFmWorkspace = harness({ projects: [P("planning")] });
  noFmWorkspace.files.get("03-Workspace/Studio.md").raw = "plain\n";
  assert.equal((await transitionIdea(noFmWorkspace.deps, "adopt")).status, "refused");
  assert.equal(noFmWorkspace.writes, 0);
});

test("notices never contain exception text, file contents or YAML", async () => {
  const env = harness({ projects: [P("planning")], parseThrows: true });
  await transitionIdea(env.deps, "adopt");
  assert.doesNotMatch(env.notices.join(" "), /untrusted|parser|Studio|custom/);
});
