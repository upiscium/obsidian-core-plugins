// A minimal DOM with Obsidian's createEl / empty, enough to run the legacy Dataview view and the plugin view.
export class El {
  constructor(tag, opts = {}) {
    this.tag = tag; this.cls = opts.cls ?? ""; this.text = opts.text ?? ""; this.attr = opts.attr ?? {};
    this.children = []; this.onclick = null;
    this.value = opts.value; this.listeners = {};
    const self = this;
    this.classList = { add(c) { self.cls = [self.cls, c].filter(Boolean).join(" "); } };
  }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  fire(type) { for (const fn of this.listeners[type] ?? []) fn(); }
  set innerHTML(_v) { this.children = []; this.text = ""; }
  createEl(tag, opts = {}) { const el = new El(tag, opts); this.children.push(el); return el; }
  empty() { this.children = []; this.text = ""; }
  setText(t) { this.text = t; }
  appendText(t) { this.text += t; }
  find(cls) { return [...this.walk()].filter(e => e.cls.split(/\s+/).includes(cls)); }
  *walk() { yield this; for (const c of this.children) yield* c.walk(); }
  /** Plain-data view used to compare two renderings. */
  summary() {
    const cards = this.find("household-summary-card").map(card => ({
      label: card.find("household-summary-label")[0]?.text,
      value: card.find("household-summary-value")[0]?.text,
      sub: card.find("household-summary-sub")[0]?.text ?? ""
    }));
    const sections = this.find("household-stacked-section").map(section => ({
      title: section.children.find(c => c.tag === "h4")?.text,
      rows: section.find("household-stacked-list-row").map(r => r.children.map(c => c.text)),
      total: section.find("household-stacked-total")[0]?.text ?? null,
      empty: section.find("household-stacked-empty")[0]?.text ?? null,
      segments: section.find("household-stacked-segment").map(s => s.attr.style)
    }));
    return { cards, sections, headings: [...this.walk()].filter(e => e.tag === "h3").map(e => e.text), paragraphs: [...this.walk()].filter(e => e.tag === "p" && !e.cls).map(e => e.text),
      nav: this.find("household-nav")[0]?.children.map(c => c.text || c.children.map(x => x.text).join("|")) };
  }
}

/** Exact structure of an element tree (tag, class, text, style / title attributes, children). */
export function dump(el) {
  return { tag: el.tag, cls: el.cls, text: el.text, value: el.value, attr: { ...el.attr }, children: el.children.map(dump) };
}
