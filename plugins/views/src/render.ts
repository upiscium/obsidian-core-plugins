// Draws a ViewModel. The classes are Dataview's own, so the Vault's themes and snippets keep working.
import type { ActionCell, Cell, ViewModel } from "../../../packages/shared/src/views-model";

export interface Node {
  createEl(tag: string, options?: { cls?: string; text?: string; attr?: Record<string, string> }): Node;
  empty(): void;
}
export type Open = (path: string) => void;
/** Draws the control of an action cell (Task tables). `removeRow` drops the table row once the action is done. */
export type DrawAction = (td: Node, cell: ActionCell, removeRow: () => void) => void;

function drawCell(td: Node, cell: Cell, open: Open, drawAction: DrawAction | undefined, removeRow: () => void): void {
  if (typeof cell === "object" && "action" in cell) {
    drawAction?.(td, cell, removeRow);
  } else if (typeof cell === "object" && "counts" in cell) {
    const box = td.createEl("div", { cls: "workspace-project-counts" });
    for (const c of cell.counts) {
      const item = box.createEl("span", { cls: "workspace-project-count", attr: { "data-project-status": c.status, "data-empty": c.count === 0 ? "true" : "false", "aria-label": `${c.label}: ${c.count}件` } });
      item.createEl("span", { cls: "workspace-project-count-label", text: c.label });
      item.createEl("strong", { cls: "workspace-project-count-value", text: String(c.count) });
    }
  } else if (typeof cell === "object") {
    const a = td.createEl("a", { cls: "internal-link", text: cell.link.label, attr: { "data-href": cell.link.path, href: cell.link.path } });
    (a as unknown as { onclick: (e: Event) => void }).onclick = (event: Event) => { event.preventDefault(); open(cell.link.path); };
  } else {
    td.createEl("span", { text: String(cell) });
  }
}

export function draw(root: Node, model: ViewModel, open: Open, drawAction?: DrawAction): void {
  root.empty();
  drawInto(root, model, open, drawAction);
}

function drawInto(root: Node, model: ViewModel, open: Open, drawAction?: DrawAction): void {
  if (model.kind === "sections") {
    for (const section of model.sections) { root.createEl("h3", { text: section.heading }); drawInto(root, section.body, open, drawAction); }
    return;
  }
  if (model.kind === "paragraph") { root.createEl("p", { text: model.text }); return; }
  if (model.kind === "stat") {
    const grid = root.createEl("div", { attr: { style: "display:grid;grid-template-columns:repeat(auto-fit,minmax(8.5rem,1fr));gap:0.6rem;margin:0.5rem 0 1rem;" } });
    const panel = grid.createEl("section", { cls: "oc-panel", attr: { style: "padding:0.75rem;" } });
    panel.createEl("div", { cls: "oc-caption", text: model.caption });
    panel.createEl("div", { cls: "oc-number", text: String(model.value), attr: { style: "font-size:1.35rem;font-weight:700;" } });
    return;
  }
  // Dataview's own table classes (the Core styles target `table.dataview`); a wide table scrolls sideways inside its own box.
  const scroller = root.createEl("div", { attr: { style: "overflow-x:auto;max-width:100%" } });
  const table = scroller.createEl("table", { cls: "dataview table-view-table" });
  const head = table.createEl("thead", { cls: "table-view-thead" }).createEl("tr", { cls: "table-view-tr-header" });
  for (const header of model.headers) head.createEl("th", { cls: "table-view-th", text: header });
  const body = table.createEl("tbody");
  for (const row of model.rows) {
    const tr = body.createEl("tr");
    const removeRow = () => (tr as unknown as { remove(): void }).remove();
    for (const cell of row) drawCell(tr.createEl("td"), cell, open, drawAction, removeRow);
  }
}
