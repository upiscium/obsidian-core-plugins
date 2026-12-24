import assert from "node:assert/strict";
import test from "node:test";
import { META_BIND_SELECT, keepSystemPicker } from "../../../.test-build/views-meta-bind-select.mjs";

const stopped = target => { let n = 0; keepSystemPicker({ target, stopPropagation: () => { n++; } }); return n === 1; };

test("only a Meta Bind select in the editor is kept away from Obsidian's handler", () => {
  assert.equal(META_BIND_SELECT, ".cm-editor .mb-input select");
  assert.equal(stopped({ closest: s => (s === META_BIND_SELECT ? {} : null) }), true);
  assert.equal(stopped({ closest: () => null }), false);
});

test("a target that is not an element is ignored", () => {
  assert.equal(stopped(null), false);
  assert.equal(stopped({}), false);
});
