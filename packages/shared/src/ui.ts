// Small UI helper shared by the plugins' modals (no Obsidian import: it only needs DOM elements).

/**
 * Keeps a modal usable when the on-screen keyboard is open (phones, tablets):
 * - the modal never grows beyond the visible area and scrolls inside it, and
 * - the field being edited is scrolled into view.
 * Returns a function that removes the listeners (call it from `onClose`).
 */
export function keyboardSafe(modalEl: HTMLElement, contentEl: HTMLElement): () => void {
  const vv = typeof window !== "undefined" ? window.visualViewport : null;
  const apply = () => {
    const height = vv?.height ?? window.innerHeight;
    modalEl.style.maxHeight = `${Math.max(160, Math.floor(height * 0.92))}px`;
    modalEl.style.overflowY = "auto";
    (modalEl.style as unknown as Record<string, string>).overscrollBehavior = "contain";
  };
  const reveal = (event: Event) => {
    const target = event.target as HTMLElement | null;
    if (!target || typeof target.scrollIntoView !== "function") return;
    // Wait for the keyboard animation, then keep the field (and the line shown above it) visible.
    window.setTimeout(() => target.scrollIntoView({ block: "center", behavior: "smooth" }), 300);
  };
  apply();
  vv?.addEventListener("resize", apply);
  vv?.addEventListener("scroll", apply);
  contentEl.addEventListener("focusin", reveal);
  return () => {
    vv?.removeEventListener("resize", apply);
    vv?.removeEventListener("scroll", apply);
    contentEl.removeEventListener("focusin", reveal);
  };
}
