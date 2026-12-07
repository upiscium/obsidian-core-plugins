// Modals must stay usable with the on-screen keyboard open: they are limited to the visible area,
// scroll inside it, and bring the focused field into view.
import assert from "node:assert/strict";
import test from "node:test";

function setup({ visualViewport = true } = {}) {
  const listeners = { vv: {}, content: {} };
  const timers = [];
  globalThis.window = {
    innerHeight: 800,
    setTimeout: (fn, ms) => { timers.push([fn, ms]); return timers.length; },
    visualViewport: visualViewport ? {
      height: 400,
      addEventListener: (type, fn) => { listeners.vv[type] = fn; },
      removeEventListener: type => { delete listeners.vv[type]; }
    } : null
  };
  const modalEl = { style: {} };
  const scrolled = [];
  const contentEl = {
    addEventListener: (type, fn) => { listeners.content[type] = fn; },
    removeEventListener: type => { delete listeners.content[type]; }
  };
  return { listeners, timers, modalEl, contentEl, scrolled, field: { scrollIntoView: opts => scrolled.push(opts) } };
}

test("the modal is limited to the visible area and follows the keyboard", async () => {
  const { keyboardSafe } = await import("../../../.test-build/shared-ui.mjs");
  const env = setup();
  const release = keyboardSafe(env.modalEl, env.contentEl);
  assert.equal(env.modalEl.style.maxHeight, "368px");        // 92% of the visible 400px, not of the 800px window
  assert.equal(env.modalEl.style.overflowY, "auto");
  env.window?.visualViewport;
  globalThis.window.visualViewport.height = 300;             // the keyboard grew
  env.listeners.vv.resize();
  assert.equal(env.modalEl.style.maxHeight, "276px");
  release();
  assert.deepEqual(Object.keys(env.listeners.vv), []);
  assert.deepEqual(Object.keys(env.listeners.content), []);
});

test("the field being edited is scrolled into view after the keyboard animation", async () => {
  const { keyboardSafe } = await import("../../../.test-build/shared-ui.mjs");
  const env = setup();
  keyboardSafe(env.modalEl, env.contentEl);
  env.listeners.content.focusin({ target: env.field });
  assert.equal(env.timers.length, 1);
  assert.ok(env.timers[0][1] >= 200);
  env.timers[0][0]();
  assert.deepEqual(env.scrolled, [{ block: "center", behavior: "smooth" }]);
});

test("without visualViewport it falls back to the window height and never throws", async () => {
  const { keyboardSafe } = await import("../../../.test-build/shared-ui.mjs");
  const env = setup({ visualViewport: false });
  const release = keyboardSafe(env.modalEl, env.contentEl);
  assert.equal(env.modalEl.style.maxHeight, "736px");
  env.listeners.content.focusin({ target: null });           // nothing focused: ignored
  release();
});
