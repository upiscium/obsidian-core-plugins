// Doctor's check of the plugins the Core embeds draw with: missing and disabled ones are warnings; an unavailable list is skipped.
import assert from "node:assert/strict";
import test from "node:test";
import { REQUIRED_PLUGINS, diagnosePlugins } from "../../../.test-build/doctor-plugins.mjs";

const ids = REQUIRED_PLUGINS.map(p => p.id);
const set = (...v) => new Set(v);

test("the required plugin ids are the ones the plugins publish", async () => {
  const { readFileSync } = await import("node:fs");
  for (const [dir, id] of [["views", "upiscium-core-views"], ["ledger", "upiscium-core-ledger"]]) {
    assert.equal(JSON.parse(readFileSync(new URL(`../../${dir}/manifest.json`, import.meta.url), "utf8")).id, id);
  }
  assert.deepEqual(ids, ["upiscium-core-views", "upiscium-core-ledger"]);
});

test("installed and enabled: no findings", () => {
  assert.deepEqual(diagnosePlugins({ installed: set(...ids, "dataview"), enabled: set(...ids) }), []);
});

test("installed but disabled: one warning each, naming the plugin and what stops being a table", () => {
  const issues = diagnosePlugins({ installed: set(...ids), enabled: set("upiscium-core-ledger") });
  assert.equal(issues.length, 1);
  assert.deepEqual([issues[0].severity, issues[0].path, issues[0].field], ["warning", "plugins/upiscium-core-views", "plugin"]);
  assert.match(issues[0].message, /Upiscium Core Views.*無効です/);
  assert.match(issues[0].message, /core-\*/);
  assert.match(issues[0].message, /Task HUB/);
});

test("not installed: a warning that says how to install", () => {
  const issues = diagnosePlugins({ installed: set("dataview"), enabled: set("dataview") });
  assert.deepEqual(issues.map(i => i.path), ["plugins/upiscium-core-views", "plugins/upiscium-core-ledger"]);
  for (const i of issues) { assert.match(i.message, /入っていません/); assert.match(i.message, /BRAT/); assert.match(i.message, /upiscium\/obsidian-core-plugins/); }
  assert.match(issues[1].message, /ledger-\*/);
});

test("a plugin that is enabled but not listed as installed is still reported as missing", () => {
  assert.equal(diagnosePlugins({ installed: set(), enabled: set(...ids) }).length, 2);
});

test("the plugin list is not available: nothing is reported", () => {
  assert.deepEqual(diagnosePlugins({ installed: null, enabled: null }), []);
  assert.deepEqual(diagnosePlugins({ installed: set(...ids), enabled: null }), []);
  assert.deepEqual(diagnosePlugins({ installed: null, enabled: set(...ids) }), []);
});
