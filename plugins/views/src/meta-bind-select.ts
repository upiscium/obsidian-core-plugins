/**
 * Workaround: Meta Bind's `inlineSelect` does not open on Android since Obsidian 1.16 (live preview only).
 *
 * Obsidian 1.16 listens on `document`: its `mousedown` handler cancels the system picker of a <select>, and its `click`
 * handler then opens Obsidian's own menu. Meta Bind stops every `click` inside its inputs at the editor, so that menu
 * never opens. Stopping the `mousedown` on <body> (after the editor saw it, before `document`) leaves the <select> to
 * the system picker, as before 1.16. Reading view is left alone: the new menu works there.
 *
 * Remove when Meta Bind is fixed: https://github.com/mProjectsCode/obsidian-meta-bind-plugin/issues/680
 */
export const META_BIND_SELECT = ".cm-editor .mb-input select";

export function keepSystemPicker(event: Pick<Event, "target" | "stopPropagation">): void {
  const target = event.target as Element | null;
  if (typeof target?.closest === "function" && target.closest(META_BIND_SELECT)) event.stopPropagation();
}
