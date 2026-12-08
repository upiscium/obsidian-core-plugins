// Small UI helpers shared by the plugins' modals (no Obsidian import: they only need DOM elements).

export interface KeyboardSafeOptions {
  /** Phones: pin the modal to the top of the screen and keep it above the keyboard while a text field is focused. */
  anchorTop?: boolean;
  /** The element that centers the modal (`modal.containerEl`); needed for `anchorTop`. */
  containerEl?: HTMLElement;
}

/** Types of `<input>` that bring up the on-screen keyboard. Date / time pickers, checkboxes and buttons do not. */
const TEXT_INPUT_TYPES = new Set(["", "text", "search", "number", "tel", "email", "url", "password"]);

export function isTextField(el: Element | null | undefined): boolean {
  if (!el) return false;
  if (el.tagName === "TEXTAREA") return true;
  if (el.tagName === "INPUT") return TEXT_INPUT_TYPES.has(String((el as HTMLInputElement).type ?? "").toLowerCase());
  return (el as HTMLElement).isContentEditable === true;
}

/**
 * Keeps a modal usable when the on-screen keyboard is open.
 * - The modal never grows beyond the visible area and scrolls inside it.
 * - With `anchorTop` (phones) it sits at the top of the screen, and while a text field *of this modal* is
 *   focused it is limited to the part of the screen the keyboard does not cover (Android's WebView often leaves
 *   the viewport at full height and simply draws the keyboard over it, so the visible height cannot be trusted).
 *   Date pickers, drop-downs, buttons and other modals (for example a chooser opened from this one) do not count.
 * - The focused text field is scrolled into view; nothing else is ever scrolled (tapping a button must not move the page).
 * Returns a function that removes the listeners (call it from `onClose`).
 */
export function keyboardSafe(modalEl: HTMLElement, contentEl: HTMLElement, options: KeyboardSafeOptions = {}): () => void {
  const vv = typeof window !== "undefined" ? window.visualViewport : null;
  let focused = false;

  const apply = () => {
    const visible = vv?.height ?? window.innerHeight;
    let max = visible * 0.92;
    if (options.anchorTop && focused) {
      const full = Math.max(window.innerHeight, window.screen?.availHeight ?? 0);
      max = Math.min(max, full * 0.45);   // a phone keyboard covers about the lower 40-45%
    }
    modalEl.style.maxHeight = `${Math.max(160, Math.floor(max))}px`;
    modalEl.style.overflowY = "auto";
    (modalEl.style as unknown as Record<string, string>).overscrollBehavior = "contain";
  };

  const mine = (el: Element | null | undefined) => !!el && typeof contentEl.contains === "function" && contentEl.contains(el);
  const onFocusIn = (event: Event) => {
    const target = event.target as HTMLElement | null;
    if (!target || !isTextField(target) || !mine(target)) return;
    focused = true; apply();
    // Wait for the keyboard animation, then keep the field visible.
    window.setTimeout(() => { if (typeof target.scrollIntoView === "function") target.scrollIntoView({ block: "center", behavior: "smooth" }); }, 300);
  };
  const onFocusOut = () => {
    // Moving between fields fires focusout then focusin: only relax the limit if no text field of this modal keeps focus.
    window.setTimeout(() => {
      const active = typeof document !== "undefined" ? document.activeElement : null;
      if (!(isTextField(active) && mine(active))) { focused = false; apply(); }
    }, 150);
  };

  if (options.anchorTop && options.containerEl) {
    options.containerEl.style.alignItems = "flex-start";
    modalEl.style.marginTop = "env(safe-area-inset-top, 0px)";
  }
  apply();
  vv?.addEventListener("resize", apply);
  vv?.addEventListener("scroll", apply);
  contentEl.addEventListener("focusin", onFocusIn);
  contentEl.addEventListener("focusout", onFocusOut);
  return () => {
    vv?.removeEventListener("resize", apply);
    vv?.removeEventListener("scroll", apply);
    contentEl.removeEventListener("focusin", onFocusIn);
    contentEl.removeEventListener("focusout", onFocusOut);
  };
}

/** Runs `rebuild` (which re-creates the modal's content) without losing the scroll position. */
export function preserveScroll(modalEl: HTMLElement, contentEl: HTMLElement, rebuild: () => void): void {
  const top = [modalEl.scrollTop, contentEl.scrollTop];
  rebuild();
  modalEl.scrollTop = top[0];
  contentEl.scrollTop = top[1];
}
