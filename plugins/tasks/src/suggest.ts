import { type App, FuzzySuggestModal } from "obsidian";

/** Pick one of `values` by its `labels`. Resolves null when the picker is dismissed. */
export function choose<T>(app: App, prompt: string, labels: string[], values: T[]): Promise<T | null> {
  return new Promise(resolve => {
    let picked = false;
    const modal = new (class extends FuzzySuggestModal<number> {
      getItems() { return labels.map((_, i) => i); }
      getItemText(i: number) { return labels[i]; }
      onChooseItem(i: number) { picked = true; resolve(values[i]); }
      onClose() { super.onClose(); setTimeout(() => { if (!picked) resolve(null); }, 0); }
    })(app);
    modal.setPlaceholder(prompt);
    modal.open();
  });
}
