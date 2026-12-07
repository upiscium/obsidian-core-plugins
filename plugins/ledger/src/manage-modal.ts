import { type App, Modal, Notice, Setting } from "obsidian";
import { keyboardSafe } from "../../../packages/shared/src/ui";
import { type RegistryVault, normalizeName, readRegistry, registerWorkplace, setDefaultWorkplace } from "../../../packages/shared/src/workplace-registry";

const STORAGE_HINT = "勤務先設定の読込・保存に失敗しました。96-Global/01-workplace/workplaces.jsonを確認してください。";

/** Register Workplaces and choose / clear the default (96-Global/01-workplace/workplaces.json). */
export class ManageWorkplacesModal extends Modal {
  private newName = "";
  private releaseKeyboard: () => void = () => {};
  constructor(app: App, private vault: RegistryVault) { super(app); }

  onOpen() { this.releaseKeyboard = keyboardSafe(this.modalEl, this.contentEl); void this.render(); }

  private async render() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: "勤務先の設定" });
    let state;
    try {
      state = await readRegistry(this.vault);
    } catch {
      contentEl.createEl("p", { text: STORAGE_HINT });
      return;
    }
    if (state.workplaces.length === 0) contentEl.createEl("p", { text: "勤務先はまだ登録されていません。" });
    for (const name of state.workplaces) {
      const isDefault = name === state.default_workplace;
      new Setting(contentEl).setName(isDefault ? `★ ${name}` : name).setDesc(isDefault ? "デフォルト" : "")
        .addButton(b => b.setButtonText(isDefault ? "解除" : "デフォルトにする").onClick(async () => {
          await this.run(async () => {
            const result = await setDefaultWorkplace(this.vault, isDefault ? null : name);
            new Notice(isDefault ? "デフォルト勤務先を解除しました。" : "デフォルト勤務先を設定しました: " + result.default_workplace);
          });
        }));
    }
    new Setting(contentEl).setName("勤務先を登録").addText(t => t.setPlaceholder("勤務先名 (80文字以内)").onChange(v => { this.newName = v; }))
      .addButton(b => b.setButtonText("登録").setCta().onClick(async () => {
        if (normalizeName(this.newName) === null) { new Notice("勤務先名が不正です。空欄、角括弧、改行は使用できません。"); return; }
        await this.run(async () => {
          const result = await registerWorkplace(this.vault, this.newName, false);
          new Notice(result.created ? "勤務先を登録しました: " + result.name : "既に登録済みの勤務先です: " + result.name);
          this.newName = "";
        });
      }));
  }

  private async run(action: () => Promise<void>) {
    try { await action(); } catch { new Notice(STORAGE_HINT); }
    await this.render();
  }

  onClose() { this.releaseKeyboard(); this.contentEl.empty(); }
}
