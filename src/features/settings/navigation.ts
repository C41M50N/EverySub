const LAST_VISITED_COLLECTION_STORAGE_KEY = 'everysub:last-visited-collection-id';

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

const OVERLAY_SLOT_SELECTOR = [
  '[data-slot="dialog-content"]',
  '[data-slot="alert-dialog-content"]',
  '[data-slot="dropdown-menu-content"]',
  '[data-slot="dropdown-menu-sub-content"]',
  '[data-slot="popover-content"]',
  '[data-slot="select-content"]',
  '[data-slot="sheet-content"]',
  '[data-slot="combobox-content"]',
].join(', ');

const OVERLAY_ROLE_SELECTOR = [
  'dialog[open]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="listbox"]',
].join(', ');

const CLOSED_OR_HIDDEN_ANCESTOR_SELECTOR = '[hidden], [data-closed], [data-state="closed"], [aria-hidden="true"]';

export function resolveSettingsBackCollection<T extends { id: string }>(input: {
  collections: readonly T[];
  lastVisitedCollectionId?: string | null;
  activeSettingsCollectionId?: string | null;
}): T | null {
  if (input.lastVisitedCollectionId) {
    const lastVisited = input.collections.find((collection) => collection.id === input.lastVisitedCollectionId);

    if (lastVisited) {
      return lastVisited;
    }
  }

  if (input.activeSettingsCollectionId) {
    const active = input.collections.find((collection) => collection.id === input.activeSettingsCollectionId);

    if (active) {
      return active;
    }
  }

  return input.collections[0] ?? null;
}

export function shouldHandleSettingsEscape(input: {
  key: string;
  defaultPrevented: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  targetIsEditable: boolean;
  hasOpenOverlay: boolean;
}): boolean {
  return (
    input.key === 'Escape' &&
    !input.defaultPrevented &&
    !input.metaKey &&
    !input.ctrlKey &&
    !input.altKey &&
    !input.targetIsEditable &&
    !input.hasOpenOverlay
  );
}

export function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof Element === 'undefined' || !(target instanceof Element)) {
    return false;
  }

  if (EDITABLE_TAGS.has(target.tagName.toUpperCase())) {
    return true;
  }

  if (typeof HTMLElement !== 'undefined' && target instanceof HTMLElement && target.isContentEditable) {
    return true;
  }

  const contentEditable = target.getAttribute('contenteditable');

  return contentEditable === '' || contentEditable === 'true' || contentEditable === 'plaintext-only';
}

function isElementHiddenByStyle(element: Element, doc: Document): boolean {
  const getComputedStyleFn = doc.defaultView?.getComputedStyle;

  if (!getComputedStyleFn) {
    return false;
  }

  const style = getComputedStyleFn(element);

  return style.display === 'none' || style.visibility === 'hidden';
}

function isOpenOverlaySlotElement(element: Element, doc: Document): boolean {
  if (element.closest(CLOSED_OR_HIDDEN_ANCESTOR_SELECTOR)) {
    return false;
  }

  if (element.hasAttribute('data-open') || element.getAttribute('data-state') === 'open') {
    return !isElementHiddenByStyle(element, doc);
  }

  return false;
}

function isOpenOverlayRoleElement(element: Element, doc: Document): boolean {
  if (element.closest(CLOSED_OR_HIDDEN_ANCESTOR_SELECTOR)) {
    return false;
  }

  if (element.tagName.toUpperCase() === 'DIALOG' && !element.hasAttribute('open')) {
    return false;
  }

  return !isElementHiddenByStyle(element, doc);
}

export function hasOpenSettingsOverlay(root?: Document): boolean {
  const doc = root ?? (typeof document !== 'undefined' ? document : null);

  if (!doc) {
    return false;
  }

  for (const element of doc.querySelectorAll(OVERLAY_SLOT_SELECTOR)) {
    if (isOpenOverlaySlotElement(element, doc)) {
      return true;
    }
  }

  for (const element of doc.querySelectorAll(OVERLAY_ROLE_SELECTOR)) {
    if (isOpenOverlayRoleElement(element, doc)) {
      return true;
    }
  }

  return false;
}

export function getLastVisitedCollectionId(): string | null {
  try {
    if (typeof sessionStorage === 'undefined') {
      return null;
    }

    const value = sessionStorage.getItem(LAST_VISITED_COLLECTION_STORAGE_KEY);

    return value && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

export function setLastVisitedCollectionId(collectionId: string): void {
  try {
    if (typeof sessionStorage === 'undefined') {
      return;
    }

    if (collectionId.length === 0) {
      sessionStorage.removeItem(LAST_VISITED_COLLECTION_STORAGE_KEY);
      return;
    }

    sessionStorage.setItem(LAST_VISITED_COLLECTION_STORAGE_KEY, collectionId);
  } catch {
    // Ignore storage errors in private browsing or restricted contexts.
  }
}
