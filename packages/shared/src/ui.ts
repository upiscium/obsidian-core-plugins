// Small UI helper shared by the plugins' modals (no Obsidian import: it only needs DOM elements).

export interface KeyboardSafeOptions {
  /** Phones: pin the modal to the top of the screen and keep it above the keyboard while a field is focused. */
  anchorTop?: boolean;
  /** The element that centers the modal (`modal.containerEl`); needed for `anchorTop`. */
  containerEl?: HTMLElement;
}

const isField = (el: Element | null): boolean =>
  !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || (el as HTMLElement).isContentEditable === true);

/**
 * Keeps a modal usable when the on-screen keyboard is open.
 * - The modal never grows beyond the visible area and scrolls inside it.
 * - With `anchorTop` (phones) it sits at the top of the screen, and while a text field is focused it is
 *   limited to the part of the screen the keyboard does not cover (Android's WebView often leaves the
 *   viewport at full height and simply draws the keyboard over it, so the visible height cannot be trusted).
 * - The focused field is scrolled into view.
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

  const reveal = (target: HTMLElement) => {
    // Wait for the keyboard animation, then keep the field (and the line pinned above it) visible.
    window.setTimeout(() => { if (typeof target.scrollIntoView === "function") target.scrollIntoView({ block: "center", behavior: "smooth" }); }, 300);
  };
  const onFocusIn = (event: Event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (isField(target)) { focused = true; apply(); }
    reveal(target);
  };
  const onFocusOut = () => {
    // Moving between fields fires focusout then focusin: only relax the limit if nothing in the modal keeps focus.
    window.setTimeout(() => {
      if (!isField(typeof document !== "undefined" ? document.activeElement : null)) { focused = false; apply(); }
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
