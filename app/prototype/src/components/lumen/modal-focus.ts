const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'a[href]',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export interface ModalFocusSession {
  handleKeyDown: (event: KeyboardEvent) => void;
  restoreFocus: () => void;
}

function getFocusable(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => !element.hidden && element.getAttribute('aria-hidden') !== 'true' && element.tabIndex >= 0,
  );
}

/** DOM-only modal behavior keeps focus logic independently testable without a browser runner. */
export function createModalFocusSession(
  dialog: HTMLElement,
  previouslyFocused: HTMLElement | null,
  onEscape?: () => void,
): ModalFocusSession {
  (getFocusable(dialog)[0] ?? dialog).focus();

  return {
    handleKeyDown(event) {
      if (event.key === 'Escape') {
        if (!onEscape) return;
        event.preventDefault();
        onEscape();
        return;
      }
      if (event.key !== 'Tab') return;

      const focusable = getFocusable(dialog);
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = dialog.ownerDocument.activeElement;
      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    },
    restoreFocus() {
      previouslyFocused?.focus();
    },
  };
}
