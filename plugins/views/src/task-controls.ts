// The controls of the Task tables: done checkbox, "Inboxへ", "削除" and the Inbox "整理" panel.
// Same elements, labels and wording as the Dataview view; the writes live in task-actions.ts.
import type { ActionCell } from "../../../packages/shared/src/views-model";
import { type ActionDeps, type TriageForm, applyTriage, markDone, promoteToInbox, trashTask } from "./task-actions";

export interface Ctl {
  createEl(tag: string, options?: { cls?: string; text?: string; attr?: Record<string, string> }): Ctl;
  empty(): void;
  addEventListener(type: string, listener: (event: { target?: unknown }) => void): void;
  value: string; checked: boolean; disabled: boolean; selected: boolean;
  setAttribute(name: string, value: string): void;
}

const PRIORITIES = [["high", "🔴 高"], ["medium", "🟡 中"], ["low", "🟢 低"], ["none", "▫️ 無"]] as const;

function button(td: Ctl, text: string, label: string): Ctl {
  // nowrap: the label stays on one line however narrow the table gets
  return td.createEl("button", { cls: "oc-button", text, attr: { type: "button", "aria-label": label, style: "white-space:nowrap" } });
}

/** Draws one action cell. `deps` is created per click so the Vault is read when the user acts. */
export function drawAction(td: Ctl, cell: ActionCell, removeRow: () => void, deps: () => ActionDeps): void {
  if (cell.action === "done") {
    const box = td.createEl("input", { attr: { type: "checkbox", "aria-label": "Taskを完了にする" } });
    box.addEventListener("change", () => {
      if (!box.checked) return;
      box.disabled = true;
      void markDone(deps(), cell).then(ok => { if (ok) removeRow(); else { box.checked = false; box.disabled = false; } });
    });
  } else if (cell.action === "promote") {
    const b = button(td, "Inboxへ", "BacklogからInboxへ移動する");
    b.addEventListener("click", () => {
      b.disabled = true;
      void promoteToInbox(deps(), cell).then(ok => { if (ok) removeRow(); else b.disabled = false; });
    });
  } else if (cell.action === "delete") {
    const b = button(td, "削除", `Taskをゴミ箱へ移動: ${cell.title}`);
    b.addEventListener("click", () => {
      b.disabled = true;
      void trashTask(deps(), cell).then(ok => { if (ok) removeRow(); else b.disabled = false; });
    });
  } else {
    drawTriage(td, cell, removeRow, deps);
  }
}

function option(select: Ctl, value: string, label: string, selected: boolean) {
  const o = select.createEl("option", { text: label, attr: { value } });
  o.selected = selected;
}

function drawTriage(td: Ctl, cell: Extract<ActionCell, { action: "triage" }>, removeRow: () => void, deps: () => ActionDeps) {
  const details = td.createEl("details");
  details.createEl("summary", { text: "整理", attr: { style: "cursor:pointer" } });
  const panel = details.createEl("div", { attr: { style: "display:grid;gap:0.35rem;min-width:18rem;padding-top:0.4rem" } });
  const field = (caption: string) => {
    const row = panel.createEl("label", { attr: { style: "display:grid;grid-template-columns:5.5rem minmax(9rem,1fr);gap:0.4rem;align-items:center" } });
    row.createEl("span", { text: caption });
    return row;
  };

  const priority = field("Priority").createEl("select", { attr: { "aria-label": "Priority" } });
  for (const [value, label] of PRIORITIES) option(priority, value, label, value === cell.priority);
  const start = field("Start").createEl("input", { attr: { type: "date", "aria-label": "Start" } });
  start.value = cell.start;
  const due = field("Due").createEl("input", { attr: { type: "date", "aria-label": "Due", required: "" } });
  due.value = cell.due;
  const workspace = field("Workspace").createEl("select", { attr: { "aria-label": "Workspace" } });
  option(workspace, "", "▫️ Workspaceなし", cell.workspace === "");
  for (const w of cell.workspaces) option(workspace, w.path, w.label, w.path === cell.workspace);
  const project = field("Project").createEl("select", { attr: { "aria-label": "Project" } });
  const fillProjects = (selected: string) => {
    project.empty();
    option(project, "", "▫️ Projectなし", selected === "");
    for (const p of cell.projects.filter(p => p.workspaces.includes(workspace.value))) option(project, p.path, p.label, p.path === selected);
  };
  // The select's own value follows what is chosen; the Project list follows the chosen Workspace.
  workspace.addEventListener("change", () => fillProjects(""));
  fillProjects(cell.project);

  const apply = panel.createEl("button", { text: "適用", attr: { type: "button", "aria-label": "Taskを整理済みにする" } });
  apply.addEventListener("click", () => {
    apply.disabled = true;
    const form: TriageForm = { priority: priority.value, start: start.value, due: due.value, workspace: workspace.value, project: project.value };
    void applyTriage(deps(), cell, form).then(ok => { if (ok) removeRow(); else apply.disabled = false; });
  });
}
