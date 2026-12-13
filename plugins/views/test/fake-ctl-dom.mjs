// A small DOM that speaks both APIs: `document.createElement` + properties (the legacy Dataview view)
// and Obsidian's `createEl` / `empty` (the plugin). Select elements keep the browser's value semantics.
export class FakeEl {
  constructor(tag) {
    this.tag = tag; this.children = []; this.attrs = {}; this.listeners = {}; this.classes = []; this.style = {}; this.dataset = {};
    this.removed = false; this.parent = null; this.textContent = ""; this.disabled = false; this.checked = false; this.selected = false;
    this.required = false; this.type = undefined; this._value = ""; this.classList = { add: c => { this.classes.push(c); } };
  }
  get value() {
    if (this.tag === "select") { const opts = this.children.filter(c => c.tag === "option"); return (opts.find(o => o.selected) ?? opts[0])?.value ?? ""; }
    return this._value;
  }
  set value(v) {
    if (this.tag === "select") { for (const o of this.children) if (o.tag === "option") o.selected = o.value === v; } else this._value = v;
  }
  set className(v) { this.classes = String(v).split(/\s+/).filter(Boolean); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  async fire(type) { for (const fn of this.listeners[type] ?? []) await fn({ target: this }); }
  append(...nodes) { for (const n of nodes) this.appendChild(n); }
  appendChild(n) { n.parent = this; this.children.push(n); return n; }
  replaceChildren() { this.children = []; }
  empty() { this.children = []; }
  closest(sel) { let e = this; while (e) { if (e.tag === sel) return e; e = e.parent; } return null; }
  remove() { this.removed = true; }
  createEl(tag, opts = {}) {
    const el = new FakeEl(tag); this.appendChild(el);
    if (opts.cls) el.classes.push(...String(opts.cls).split(/\s+/));
    if (opts.text !== undefined) el.textContent = opts.text;
    for (const [k, v] of Object.entries(opts.attr ?? {})) {
      if (k === "type") el.type = v; else if (k === "value") el.value = v; else if (k === "required") el.required = true; else if (k !== "style") el.attrs[k] = v;
    }
    return el;
  }
  *walk() { yield this; for (const c of this.children) yield* c.walk(); }
}

/** The comparable shape of a control: tag, type, classes, label, text, value, state and children. */
export function shape(el) {
  const out = { tag: el.tag, text: el.textContent ?? "", children: el.children.map(shape) };
  if (el.type) out.type = el.type;
  if (el.classes.length) out.classes = [...el.classes].sort();
  if (el.attrs["aria-label"]) out.label = el.attrs["aria-label"];
  if (el.tag === "option") { out.value = el.value; out.selected = !!el.selected; }
  if (el.tag === "input" && el.type === "date") { out.value = el.value; out.required = !!el.required; }
  if (el.tag === "input" && el.type === "checkbox") out.checked = !!el.checked;
  return out;
}
