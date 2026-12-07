// Modals must stay usable with the on-screen keyboard open: limited to the visible area, scrolling
// inside it, anchored to the top on phones (Android's keyboard may overlay a full-height viewport),
// and the focused field is brought into view.
import assert from "node:assert/strict";
import test from "node:test";

function setup({ visualViewport = true, innerHeight = 800, availHeight = 800, vvHeight = 800 } = {}) {
  const listeners = { vv: {}, content: {} };
  const timers = [];
  const state = { active: null };
  globalThis.document = { get activeElement() { return state.active; } };
  globalThis.window = {
    innerHeight, screen: { availHeight },
    setTimeout: (fn, ms) => { timers.push([fn, ms]); return timers.length; },
    visualViewport: visualViewport ? {
      height: vvHeight,
      addEventListener: (type, fn) => { listeners.vv[type] = fn; },
      removeEventListener: type => { delete listeners.vv[type]; }
    } : null
  };
  const modalEl = { style: {} };
  const containerEl = { style: {} };
  const scrolled = [];
  const contentEl = {
    addEventListener: (type, fn) => { listeners.content[type] = fn; },
    removeEventListener: type => { delete listeners.content[type]; }
  };
  const field = { tagName: "INPUT", scrollIntoView: opts => scrolled.push(opts) };
  const button = { tagName: "BUTTON", scrollIntoView: opts => scrolled.push(opts) };
  const run = () => { const pending = timers.splice(0); for (const [fn] of pending) fn(); };
  return { listeners, timers, modalEl, containerEl, contentEl, scrolled, field, button, state, run };
}
const load = () => import("../../../.test-build/shared-ui.mjs");

test("the modal is limited to the visible area and follows a shrinking viewport", async () => {
  const { keyboardSafe } = await load();
  const env = setup({ vvHeight: 400 });
  const release = keyboardSafe(env.modalEl, env.contentEl);
  assert.equal(env.modalEl.style.maxHeight, "368px");
  assert.equal(env.modalEl.style.overflowY, "auto");
  globalThis.window.visualViewport.height = 300;
  env.listeners.vv.resize();
  assert.equal(env.modalEl.style.maxHeight, "276px");
  release();
  assert.deepEqual([Object.keys(env.listeners.vv), Object.keys(env.listeners.content)], [[], []]);
});

test("on phones the modal is pinned to the top and, while a field is focused, stays above the keyboard even if the viewport does not shrink", async () => {
  const { keyboardSafe } = await load();
  const env = setup({ innerHeight: 800, availHeight: 800, vvHeight: 800 });   // Android: the keyboard is drawn over a full-height viewport
  keyboardSafe(env.modalEl, env.contentEl, { anchorTop: true, containerEl: env.containerEl });
  assert.equal(env.containerEl.style.alignItems, "flex-start");
  assert.equal(env.modalEl.style.maxHeight, "736px");                          // keyboard closed: nearly the whole screen
  env.state.active = env.field;
  env.listeners.content.focusin({ target: env.field });
  assert.equal(env.modalEl.style.maxHeight, "360px");                          // keyboard open: the upper 45%
  // moving to another field must not relax the limit in between
  env.listeners.content.focusout({});
  env.listeners.content.focusin({ target: env.field });
  env.run();
  assert.equal(env.modalEl.style.maxHeight, "360px");
  // leaving the last field restores the full height
  env.state.active = env.button;
  env.listeners.content.focusout({});
  env.run();
  assert.equal(env.modalEl.style.maxHeight, "736px");
});

test("a viewport that does shrink is respected as well", async () => {
  const { keyboardSafe } = await load();
  const env = setup({ innerHeight: 450, availHeight: 800, vvHeight: 450 });
  keyboardSafe(env.modalEl, env.contentEl, { anchorTop: true, containerEl: env.containerEl });
  env.state.active = env.field;
  env.listeners.content.focusin({ target: env.field });
  assert.equal(env.modalEl.style.maxHeight, "360px");
  assert.ok(Number.parseInt(env.modalEl.style.maxHeight) <= 450 * 0.92);
});

test("the focused field is scrolled into view after the keyboard animation, and null targets are ignored", async () => {
  const { keyboardSafe } = await load();
  const env = setup();
  keyboardSafe(env.modalEl, env.contentEl);
  env.state.active = env.field;
  env.listeners.content.focusin({ target: env.field });
  assert.ok(env.timers[0][1] >= 200);
  env.run();
  assert.deepEqual(env.scrolled, [{ block: "center", behavior: "smooth" }]);
  env.listeners.content.focusin({ target: null });
});

test("without visualViewport it falls back to the window height and never throws", async () => {
  const { keyboardSafe } = await load();
  const env = setup({ visualViewport: false, innerHeight: 800 });
  const release = keyboardSafe(env.modalEl, env.contentEl);
  assert.equal(env.modalEl.style.maxHeight, "736px");
  release();
});
