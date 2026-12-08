// Modals must stay usable with the on-screen keyboard open, but only a text field of the modal itself counts as
// "keyboard open": date pickers, drop-downs, buttons and other modals (a chooser opened from the form) must not
// shrink the form, and tapping a button must never move the page.
import assert from "node:assert/strict";
import test from "node:test";

function setup({ visualViewport = true, innerHeight = 800, availHeight = 800, vvHeight = 800 } = {}) {
  const listeners = { vv: {}, content: {} };
  const timers = [];
  const state = { active: null };
  const inside = new Set();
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
  const modalEl = { style: {}, scrollTop: 0 };
  const containerEl = { style: {} };
  const scrolled = [];
  const contentEl = {
    scrollTop: 0, contains: el => inside.has(el),
    addEventListener: (type, fn) => { listeners.content[type] = fn; },
    removeEventListener: type => { delete listeners.content[type]; }
  };
  const el = (tagName, type, isInside = true) => { const e = { tagName, type, scrollIntoView: opts => scrolled.push(opts) }; if (isInside) inside.add(e); return e; };
  const run = () => { const pending = timers.splice(0); for (const [fn] of pending) fn(); };
  return { listeners, timers, modalEl, containerEl, contentEl, scrolled, state, run, el };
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

test("on phones a focused text field of the modal keeps it above the keyboard; leaving it restores the height", async () => {
  const { keyboardSafe } = await load();
  const env = setup();
  keyboardSafe(env.modalEl, env.contentEl, { anchorTop: true, containerEl: env.containerEl });
  assert.equal(env.containerEl.style.alignItems, "flex-start");
  assert.equal(env.modalEl.style.maxHeight, "736px");
  const text = env.el("INPUT", "text");
  env.state.active = text;
  env.listeners.content.focusin({ target: text });
  assert.equal(env.modalEl.style.maxHeight, "360px");
  env.listeners.content.focusout({}); env.listeners.content.focusin({ target: text }); env.run();
  assert.equal(env.modalEl.style.maxHeight, "360px");                    // moving between fields: no flicker
  env.state.active = env.el("BUTTON");
  env.listeners.content.focusout({}); env.run();
  assert.equal(env.modalEl.style.maxHeight, "736px");
});

test("date pickers, drop-downs, buttons and checkboxes do not count as the keyboard and never scroll the page", async () => {
  const { keyboardSafe } = await load();
  const env = setup();
  keyboardSafe(env.modalEl, env.contentEl, { anchorTop: true, containerEl: env.containerEl });
  for (const target of [env.el("INPUT", "date"), env.el("INPUT", "time"), env.el("INPUT", "checkbox"), env.el("SELECT"), env.el("BUTTON")]) {
    env.state.active = target;
    env.listeners.content.focusin({ target });
    env.run();
    assert.equal(env.modalEl.style.maxHeight, "736px", `${target.tagName}/${target.type}`);
  }
  assert.deepEqual(env.scrolled, []);
  assert.deepEqual(env.timers, []);
});

test("a text field of another modal (a chooser opened from the form) does not keep the form shrunk", async () => {
  const { keyboardSafe } = await load();
  const env = setup();
  keyboardSafe(env.modalEl, env.contentEl, { anchorTop: true, containerEl: env.containerEl });
  const mine = env.el("INPUT", "text");
  env.state.active = mine; env.listeners.content.focusin({ target: mine });
  assert.equal(env.modalEl.style.maxHeight, "360px");
  const foreign = env.el("INPUT", "search", false);          // the chooser's own search box
  env.state.active = foreign;
  env.listeners.content.focusout({}); env.run();
  assert.equal(env.modalEl.style.maxHeight, "736px");
});

test("a focused text field is scrolled into view after the keyboard animation", async () => {
  const { keyboardSafe } = await load();
  const env = setup();
  keyboardSafe(env.modalEl, env.contentEl);
  const text = env.el("INPUT", "text");
  env.state.active = text;
  env.listeners.content.focusin({ target: text });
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

test("rebuilding the content keeps the scroll position", async () => {
  const { preserveScroll } = await load();
  const env = setup();
  env.modalEl.scrollTop = 420; env.contentEl.scrollTop = 17;
  preserveScroll(env.modalEl, env.contentEl, () => { env.modalEl.scrollTop = 0; env.contentEl.scrollTop = 0; });
  assert.deepEqual([env.modalEl.scrollTop, env.contentEl.scrollTop], [420, 17]);
});
