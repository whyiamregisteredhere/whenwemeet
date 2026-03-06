import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(',');

function isVisible(element: HTMLElement): boolean {
  return element.offsetParent !== null || element === document.activeElement;
}

function getFocusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((element) => isVisible(element));
}

type UseDialogA11yOptions = {
  initialFocusRef?: RefObject<HTMLElement | null>;
};

type HiddenTargetState = {
  element: HTMLElement;
  prevAriaHidden: string | null;
  hadInertAttribute: boolean;
  prevInertValue: boolean;
};

function markElementInert(element: HTMLElement): HiddenTargetState {
  const prevAriaHidden = element.getAttribute('aria-hidden');
  const hadInertAttribute = element.hasAttribute('inert');
  const elementWithInert = element as HTMLElement & { inert?: boolean };
  const canUseInertProperty = typeof elementWithInert.inert === 'boolean';
  const prevInertValue = canUseInertProperty ? Boolean(elementWithInert.inert) : false;

  element.setAttribute('aria-hidden', 'true');
  if (canUseInertProperty) {
    elementWithInert.inert = true;
  } else {
    element.setAttribute('inert', '');
  }

  return {
    element,
    prevAriaHidden,
    hadInertAttribute,
    prevInertValue
  };
}

function restoreElementInert(state: HiddenTargetState) {
  const elementWithInert = state.element as HTMLElement & { inert?: boolean };
  const canUseInertProperty = typeof elementWithInert.inert === 'boolean';

  if (state.prevAriaHidden === null) {
    state.element.removeAttribute('aria-hidden');
  } else {
    state.element.setAttribute('aria-hidden', state.prevAriaHidden);
  }

  if (canUseInertProperty) {
    elementWithInert.inert = state.prevInertValue;
  } else if (state.hadInertAttribute) {
    state.element.setAttribute('inert', '');
  } else {
    state.element.removeAttribute('inert');
  }
}

function collectBackgroundTargets(dialog: HTMLElement): HiddenTargetState[] {
  const hiddenStates: HiddenTargetState[] = [];
  const seen = new Set<HTMLElement>();
  let node: HTMLElement | null = dialog;

  while (node && node.parentElement) {
    const parentElement: HTMLElement = node.parentElement;
    for (const sibling of Array.from(parentElement.children)) {
      if (!(sibling instanceof HTMLElement) || sibling === node) {
        continue;
      }
      if (sibling.dataset.dialogAllowInteraction === 'true') {
        continue;
      }
      if (seen.has(sibling)) {
        continue;
      }
      seen.add(sibling);
      hiddenStates.push(markElementInert(sibling));
    }
    if (parentElement === document.body) {
      break;
    }
    node = parentElement;
  }

  return hiddenStates;
}

export function useDialogA11y(
  open: boolean,
  dialogRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  options?: UseDialogA11yOptions
) {
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const hiddenTargets = collectBackgroundTargets(dialog);

    const focusables = getFocusableElements(dialog);
    const initialFocus = options?.initialFocusRef?.current || focusables[0] || dialog;
    if (initialFocus && typeof initialFocus.focus === 'function') {
      initialFocus.focus();
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== 'Tab') {
        return;
      }

      const currentFocusables = getFocusableElements(dialog);
      if (currentFocusables.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = currentFocusables[0];
      const last = currentFocusables[currentFocusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (event.shiftKey) {
        if (!active || active === first || !dialog.contains(active)) {
          event.preventDefault();
          last.focus();
        }
        return;
      }

      if (!active || active === last || !dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      hiddenTargets.forEach(restoreElementInert);
      const target = restoreFocusRef.current;
      if (target && document.contains(target)) {
        target.focus();
      }
    };
  }, [dialogRef, onClose, open, options?.initialFocusRef]);
}
