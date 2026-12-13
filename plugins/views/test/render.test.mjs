import assert from "node:assert/strict";
import test from "node:test";
import { draw } from "../../../.test-build/views-render.mjs";

class El {
  constructor(tag, o = {}) { this.tag = tag; this.cls = o.cls ?? ""; this.text = o.text ?? ""; this.attr = o.attr ?? {}; this.children = []; this.onclick = null; }
  createEl(tag, o) { const e = new El(tag, o); this.children.push(e); return e; }
  empty() { this.children = []; }
  *walk() { yield this; for (const c of this.children) yield* c.walk(); }
}

test("a table is drawn with Dataview's classes and clickable internal links", () => {
  const root = new El("div"); const opened = [];
  draw(root, { kind: "table", headers: ["Idea", "Status"], rows: [[{ link: { path: "05-Idea/A.md", label: "A" } }, "💡 Active"]] }, p => opened.push(p));
  const all = [...root.walk()];
  assert.ok(all.some(e => e.tag === "table" && e.cls === "dataview table-view-table"));
  assert.ok(all.some(e => e.tag === "div" && /overflow-x:auto/.test(e.attr.style ?? "")), "a wide table scrolls inside its own box");
  assert.deepEqual(all.filter(e => e.tag === "th").map(e => e.text), ["Idea", "Status"]);
  const link = all.find(e => e.tag === "a");
  assert.equal(link.text, "A"); assert.equal(link.attr["data-href"], "05-Idea/A.md"); assert.equal(link.cls, "internal-link");
  let prevented = false; link.onclick({ preventDefault() { prevented = true; } });
  assert.deepEqual([opened, prevented], [["05-Idea/A.md"], true]);
  assert.ok(all.some(e => e.tag === "span" && e.text === "💡 Active"));
});

test("paragraphs and the stat card replace whatever was drawn before", () => {
  const root = new El("div");
  draw(root, { kind: "paragraph", text: "なし" }, () => {});
  draw(root, { kind: "paragraph", text: "また" }, () => {});
  assert.deepEqual(root.children.map(c => c.text), ["また"]);
  draw(root, { kind: "stat", caption: "承認待ちの提案", value: 3 }, () => {});
  const all = [...root.walk()];
  assert.equal(all.find(e => e.cls === "oc-caption").text, "承認待ちの提案");
  assert.equal(all.find(e => e.cls === "oc-number").text, "3");
});
