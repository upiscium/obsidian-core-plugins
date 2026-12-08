import { type App, Modal, Platform, Setting } from "obsidian";
import { keyboardSafe, preserveScroll } from "../../../packages/shared/src/ui";
import { DATE_PRESETS, fmt, relativeDate, strictDate } from "../../../packages/shared/src/task-create";
import type { EntityNote } from "../../../packages/shared/src/entity";
import {
  type Candidate, type Deps, type Mode, type TaskInput, candidateLabel, createTask, dependencyCandidates, eligibleProjects, eligibleWorkspaces
} from "./create-task-flow";
import { choose } from "./suggest";

const PRIORITIES: Array<[TaskInput["priority"], string]> = [["high", "🔴 高"], ["medium", "🟡 中"], ["low", "🟢 低"], [null, "▫️ 無"]];

/** One form for a new Task or Backlog item: title, priority, dates, Workspace / Project, dependencies. */
export class CreateTaskModal extends Modal {
  private mode: Mode;
  private title = "";
  private priority: TaskInput["priority"] = null;
  private start: string | null = null;
  private due: string | null = null;
  private workspace: EntityNote | null = null;
  private project: EntityNote | null = null;
  private dependencies: Candidate[] = [];
  private previewEl!: HTMLElement;
  private submitBtn: { setDisabled(disabled: boolean): unknown } | null = null;
  private busy = false;
  private release: () => void = () => {};

  constructor(app: App, private deps: Deps, mode: Mode) { super(app); this.mode = mode; }

  private chipRefs: Array<{ el: HTMLElement; selected(): boolean }> = [];

  onOpen() { this.render(true); }

  /** Structural change (mode, Workspace, dependencies): rebuild, but stay where the user was. */
  private rebuild() { preserveScroll(this.modalEl, this.contentEl, () => this.render()); }

  private input(): TaskInput {
    return { mode: this.mode, title: this.title, priority: this.priority, start: this.mode === "backlog" ? null : this.start,
      due: this.mode === "backlog" ? null : this.due, workspace: this.workspace, project: this.project, dependencies: this.dependencies };
  }

  private problem(): string | null {
    if (!this.title.trim()) return this.mode === "backlog" ? "Backlogのタイトルを入力してください。" : "Taskのタイトルを入力してください。";
    if (this.mode === "actionable") {
      if (!this.due) return "期限を選んでください。";
      if (!strictDate(this.due)) return "期限は実在する日付にしてください。";
      if (this.start && !strictDate(this.start)) return "開始日は実在する日付にしてください。";
      if (this.start && this.start > this.due) return "StartはDue以前の日付にしてください。";
    }
    return null;
  }

  private render(focusTitle = false) {
    const { contentEl } = this;
    contentEl.empty();
    this.chipRefs = [];
    this.release();
    this.release = keyboardSafe(this.modalEl, contentEl, { anchorTop: Platform.isMobile, containerEl: this.containerEl });
    contentEl.createEl("h3", { text: this.mode === "backlog" ? "Backlogに追加" : "Taskを作成" });

    // What will be created stays visible above the keyboard.
    this.previewEl = contentEl.createEl("div");
    Object.assign(this.previewEl.style, { position: "sticky", top: "0", zIndex: "1", background: "var(--background-primary)", padding: "0.4em 0", borderBottom: "1px solid var(--background-modifier-border)", marginBottom: "0.6em" });

    const modeRow = contentEl.createEl("div"); Object.assign(modeRow.style, { display: "flex", gap: "0.4em", marginBottom: "0.6em" });
    for (const [mode, label] of [["actionable", "通常Task（期限あり）"], ["backlog", "Backlog（期限なし）"]] as const) {
      const b = modeRow.createEl("button", { text: label, cls: this.mode === mode ? "mod-cta" : "" });
      b.onclick = () => { this.mode = mode; this.rebuild(); };
    }

    new Setting(contentEl).setName(this.mode === "backlog" ? "Backlogタイトル" : "Taskタイトル").addText(t => {
      t.setPlaceholder(this.mode === "backlog" ? "いつかやりたいこと" : "例: レポートを提出する").setValue(this.title).onChange(v => { this.title = v; this.update(); });
      t.inputEl.enterKeyHint = "done";
      t.inputEl.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); void this.submit(); } });
      if (focusTitle) window.setTimeout(() => t.inputEl.focus(), 0);
    });

    this.chips(contentEl, "優先度", PRIORITIES.map(([value, label]) => ({ label, selected: () => this.priority === value, onPick: () => { this.priority = value; } })));

    if (this.mode === "actionable") {
      this.dateRow(contentEl, "取り掛かる予定日", () => this.start, v => { this.start = v; }, true);
      this.dateRow(contentEl, "期限", () => this.due, v => { this.due = v; }, false);
    }

    const workspaces = eligibleWorkspaces(this.deps);
    new Setting(contentEl).setName("Workspace").addDropdown(d => {
      d.addOption("", "▫️ 設定しない");
      for (const w of workspaces) d.addOption(w.file.path, w.displayName);
      d.setValue(this.workspace?.file.path ?? "").onChange(v => { this.workspace = workspaces.find(w => w.file.path === v) ?? null; this.project = null; this.rebuild(); });
    });
    if (this.workspace) {
      const projects = eligibleProjects(this.deps, this.workspace);
      if (projects.length > 0) {
        new Setting(contentEl).setName("Project").addDropdown(d => {
          d.addOption("", "▫️ 設定しない");
          for (const p of projects) d.addOption(p.file.path, p.displayName);
          d.setValue(this.project?.file.path ?? "").onChange(v => { this.project = projects.find(p => p.file.path === v) ?? null; this.update(); });
        });
      }
    }

    const dependencySetting = new Setting(contentEl).setName("依存Task").setDesc(this.dependencies.length ? "" : "なし");
    for (const dep of this.dependencies) {
      dependencySetting.addButton(b => b.setButtonText(`${dep.title} ✕`).onClick(() => { this.dependencies = this.dependencies.filter(d => d !== dep); this.rebuild(); }));
    }
    dependencySetting.addButton(b => b.setButtonText("＋ 追加").onClick(async () => {
      const available = dependencyCandidates(this.deps).filter(c => !this.dependencies.some(d => d.file.path === c.file.path));
      if (available.length === 0) return;
      const picked = await choose(this.app, "依存Taskを選択", available.map(candidateLabel), available);
      if (picked) { this.dependencies = [...this.dependencies, picked]; this.rebuild(); }
    }));

    new Setting(contentEl)
      .addButton(b => b.setButtonText("キャンセル").onClick(() => this.close()))
      .addButton(b => { this.submitBtn = b; b.setButtonText(this.mode === "backlog" ? "追加する" : "作成する").setCta().onClick(() => { void this.submit(); }); });
    this.update();
  }

  private chips(parent: HTMLElement, label: string, items: Array<{ label: string; selected(): boolean; onPick(): void }>) {
    const setting = new Setting(parent).setName(label);
    const row = setting.controlEl.createEl("div"); Object.assign(row.style, { display: "flex", gap: "0.3em", flexWrap: "wrap", justifyContent: "flex-end" });
    for (const item of items) {
      const el = row.createEl("button", { text: item.label, cls: item.selected() ? "mod-cta" : "" });
      this.chipRefs.push({ el, selected: item.selected });
      el.onclick = () => { item.onPick(); this.update(); };   // no rebuild: the page must not jump
    }
  }

  private dateRow(parent: HTMLElement, label: string, get: () => string | null, set: (v: string | null) => void, optional: boolean) {
    const now = this.deps.now();
    let dateInput: { setValue(v: string): unknown } | null = null;
    const items = [
      ...(optional ? [{ label: "なし", selected: () => get() === null, onPick: () => { set(null); dateInput?.setValue(""); } }] : []),
      ...DATE_PRESETS.map(p => ({ label: p, selected: () => get() !== null && get() === relativeDate(p, now), onPick: () => { set(relativeDate(p, now)); dateInput?.setValue(relativeDate(p, now)); } }))
    ];
    this.chips(parent, label, items);
    new Setting(parent).setName(`${label}（日付を選ぶ）`).addText(t => {
      dateInput = t;
      t.inputEl.type = "date";
      t.setValue(get() ?? "").onChange(v => { set(v || null); this.update(); });
    });
  }

  private update() {
    for (const chip of this.chipRefs) chip.el.classList.toggle("mod-cta", chip.selected());
    const problem = this.problem();
    this.previewEl.empty();
    if (problem) { this.previewEl.setText(problem); this.previewEl.style.color = "var(--text-error)"; }
    else {
      this.previewEl.style.color = "";
      const parts = [this.title.trim(), this.mode === "actionable" ? `期限 ${this.due}${this.start ? ` / 開始 ${this.start}` : ""}` : "Backlog",
        this.workspace ? `${this.workspace.displayName}${this.project ? ` / ${this.project.displayName}` : ""}` : "", this.dependencies.length ? `依存 ${this.dependencies.length}件` : ""].filter(Boolean);
      this.previewEl.setText(parts.join(" ・ "));
    }
    this.submitBtn?.setDisabled(problem !== null || this.busy);
  }

  private async submit() {
    if (this.problem() !== null || this.busy) return;
    this.busy = true; this.update();
    const result = await createTask(this.deps, this.input());
    this.busy = false;
    if (result.status === "created") this.close(); else this.update();
  }

  onClose() { this.release(); this.contentEl.empty(); }
}

export { fmt };
