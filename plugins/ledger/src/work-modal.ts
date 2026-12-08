import { type App, Modal, Notice, Platform, Setting } from "obsidian";
import { MONTHLY_FOLDER, buildWorkRecord, formatWorkDuration, isRealDate, normalizeWorkplaceInput, parseWorkDuration } from "../../../packages/shared/src/work";
import { normalizeName } from "../../../packages/shared/src/workplace-registry";
import { keyboardSafe, preserveScroll } from "../../../packages/shared/src/ui";
import { type Deps, type WorkplaceChoice, recordWork, workplaceOptions } from "./work-flow";

const NEW = "__new__";

/** One form for a work session: date, duration (with shortcuts), Workplace. */
export async function openAddWork(app: App, deps: Deps, defaultDate: string, lastWorkplace: string | null,
  onRecorded: (workplace: string) => void | Promise<void>): Promise<void> {
  let options;
  try {
    options = await workplaceOptions(deps.vault);
  } catch {
    new Notice("勤務先設定の読込・保存に失敗しました。96-Global/01-workplace/workplaces.jsonを確認してください。");
    return;
  }
  new AddWorkModal(app, deps, defaultDate, options, lastWorkplace, onRecorded).open();
}

class AddWorkModal extends Modal {
  private date: string;
  private duration = "";
  private selection: string;
  private newName = "";
  private makeDefault = false;
  private previewEl!: HTMLElement;
  private submitBtn: { setDisabled(disabled: boolean): unknown } | null = null;
  private busy = false;
  private releaseKeyboard: () => void = () => {};

  private hint: string;

  constructor(app: App, private deps: Deps, private defaultDate: string,
    private options: { ordered: string[]; default_workplace: string | null; workplaces: string[] },
    lastWorkplace: string | null, private onRecorded: (workplace: string) => void | Promise<void>) {
    super(app);
    this.date = defaultDate;
    // Preselect: the default Workplace, else the one used last time, else the first in the list.
    if (options.default_workplace && options.ordered.includes(options.default_workplace)) {
      this.selection = options.default_workplace; this.hint = "デフォルトの勤務先を選んでいます。";
    } else if (lastWorkplace && options.ordered.includes(lastWorkplace)) {
      this.selection = lastWorkplace; this.hint = "デフォルトが未設定のため、前回の勤務先を選んでいます（「Manage Workplaces」でデフォルトを設定できます）。";
    } else if (options.ordered.length > 0) {
      this.selection = options.ordered[0]; this.hint = "デフォルトが未設定のため、一覧の先頭を選んでいます（「Manage Workplaces」でデフォルトを設定できます）。";
    } else {
      this.selection = NEW; this.hint = "勤務先がまだ登録されていません。下で登録してください（最初の 1 件はデフォルトになります）。";
    }
  }

  onOpen() { this.render(); }

  private render() {
    const { contentEl } = this;
    contentEl.empty();
    this.releaseKeyboard();
    this.releaseKeyboard = keyboardSafe(this.modalEl, contentEl, { anchorTop: Platform.isMobile, containerEl: this.containerEl });
    contentEl.createEl("h3", { text: "勤務時間を記録" });
    // The line that will be written stays visible above the keyboard while typing.
    this.previewEl = contentEl.createEl("div");
    Object.assign(this.previewEl.style, { position: "sticky", top: "0", zIndex: "1", background: "var(--background-primary)", padding: "0.4em 0", borderBottom: "1px solid var(--background-modifier-border)", marginBottom: "0.6em" });


    new Setting(contentEl).setName("勤務時間 (H:MM)").setDesc("例: 7:30。下のボタンで足すこともできます。").addText(t => {
      t.inputEl.inputMode = "numeric";
      t.setPlaceholder("7:30").setValue(this.duration).onChange(v => { this.duration = v; this.update(); });
      this.durationInput = t.inputEl;
    });
    const quick = contentEl.createEl("div");
    quick.style.display = "flex"; quick.style.gap = "0.4em"; quick.style.flexWrap = "wrap"; quick.style.marginBottom = "0.8em";
    for (const [label, minutes] of [["+15分", 15], ["+30分", 30], ["+1時間", 60], ["+4時間", 240]] as const) {
      quick.createEl("button", { text: label }).onclick = () => this.add(minutes);
    }
    quick.createEl("button", { text: "クリア" }).onclick = () => this.setDuration("");

    new Setting(contentEl).setName("勤務先").addDropdown(d => {
      for (const name of this.options.ordered) d.addOption(name, name === this.options.default_workplace ? `★ ${name}` : name);
      d.addOption(NEW, "＋ 新しい勤務先を登録");
      d.setValue(this.selection).onChange(v => { this.selection = v; preserveScroll(this.modalEl, this.contentEl, () => this.render()); });
    });
    contentEl.createEl("div", { text: this.hint }).style.opacity = "0.7";
    if (this.selection === NEW) {
      new Setting(contentEl).setName("新しい勤務先名").addText(t => t.setValue(this.newName).onChange(v => { this.newName = v; this.update(); }));
      if (this.options.workplaces.length > 0) {
        new Setting(contentEl).setName("デフォルトにする").addToggle(t => t.setValue(this.makeDefault).onChange(v => { this.makeDefault = v; }));
      }
    }

    new Setting(contentEl).setName("勤務日").addText(t => {
      t.inputEl.type = "date";
      t.setValue(this.date).onChange(v => { this.date = v; this.update(); });
    });
    new Setting(contentEl)
      .addButton(b => b.setButtonText("キャンセル").onClick(() => this.close()))
      .addButton(b => { this.submitBtn = b; b.setButtonText("記録する").setCta().onClick(() => { void this.submit(); }); });
    this.update();
  }

  private durationInput: HTMLInputElement | null = null;
  private setDuration(value: string) { this.duration = value; if (this.durationInput) this.durationInput.value = value; this.update(); }
  private add(minutes: number) {
    const current = parseWorkDuration(this.duration) ?? 0;
    const total = Math.min(current + minutes, 24 * 60);
    this.setDuration(`${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`);
  }

  private choice(): WorkplaceChoice | null {
    if (this.selection !== NEW) return { kind: "existing", name: this.selection };
    const name = normalizeName(this.newName);
    return name === null ? null : { kind: "new", name, makeDefault: this.makeDefault };
  }

  private problem(): string | null {
    if (!isRealDate(this.date.trim())) return "勤務日を選んでください。";
    if (parseWorkDuration(this.duration) === null) return "勤務時間は 0:01〜24:00 の H:MM で入力してください。";
    if (this.selection === NEW && normalizeName(this.newName) === null) return "勤務先名を入力してください（角括弧と改行は使えません）。";
    return null;
  }

  private update() {
    const problem = this.problem();
    const choice = this.choice();
    const minutes = parseWorkDuration(this.duration);
    this.previewEl.empty();
    if (problem) {
      this.previewEl.setText(problem);
      this.previewEl.style.color = "var(--text-error)";
    } else {
      this.previewEl.style.color = "";
      const name = choice?.name ?? "";
      this.previewEl.createEl("div", { text: `${this.date} / ${name} / ${formatWorkDuration(minutes)}` });
      this.previewEl.createEl("div", { text: `記録先: ${MONTHLY_FOLDER}/${this.date.slice(0, 4)}/${this.date.slice(0, 7)}.md` }).style.opacity = "0.7";
      const line = buildWorkRecord(this.date, minutes as number, normalizeWorkplaceInput(name));
      this.previewEl.createEl("code", { text: line });
    }
    this.submitBtn?.setDisabled(problem !== null || this.busy);
  }

  private async submit() {
    if (this.problem() !== null || this.busy) return;
    this.busy = true; this.update();
    const result = await recordWork(this.deps, { date: this.date, duration: this.duration, workplace: this.choice(), defaultDate: this.defaultDate });
    this.busy = false;
    if (result.status === "recorded") { await this.onRecorded(result.workplace); this.close(); } else this.update();
  }

  onClose() { this.releaseKeyboard(); this.contentEl.empty(); }
}
