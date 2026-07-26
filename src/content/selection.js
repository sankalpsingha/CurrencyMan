/**
 * Reading the current selection robustly.
 *
 * The old content script called `selection.toString()` and
 * `selection.getRangeAt(0).getBoundingClientRect()` directly, which quietly did
 * the wrong thing in three common cases: text selected inside an `<input>` or
 * `<textarea>` (where the Selection API reports nothing on most browsers), a
 * multi-range selection (Firefox produces these with ctrl-click), and a range
 * whose bounding rect collapses to zeros because it starts at a line break.
 */

const MAX_SELECTION_LENGTH = 2000;

/** Is this an editable field whose selection the Selection API cannot see? */
function isTextField(node) {
  if (!node) return false;
  const tag = node.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA';
}

/**
 * The first rect with a real size. A range that begins on a line break has a
 * zero-width bounding box, but its client rects are fine.
 */
function usableRect(range) {
  const bounding = range.getBoundingClientRect();
  if (bounding.width > 0 || bounding.height > 0) {
    return bounding;
  }

  for (const rect of range.getClientRects()) {
    if (rect.width > 0 || rect.height > 0) {
      return rect;
    }
  }

  return null;
}

/**
 * Read what is currently selected.
 *
 * @param {Document} [doc]
 * @returns {{text: string, getRect: () => DOMRect|null, rtl: boolean}|null}
 */
export function readSelection(doc = document) {
  const active = doc.activeElement;

  // A text field's selection is exposed through its own API, and its caret
  // coordinates are not available at all — so the field itself is the anchor.
  if (isTextField(active) && typeof active.selectionStart === 'number') {
    const text = String(active.value || '')
      .slice(active.selectionStart, active.selectionEnd)
      .trim();

    if (text === '' || text.length > MAX_SELECTION_LENGTH) {
      return null;
    }

    return {
      text,
      getRect: () => (active.isConnected ? active.getBoundingClientRect() : null),
      rtl: directionOf(active)
    };
  }

  const selection = doc.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return null;
  }

  const text = selection.toString().trim();
  if (text === '' || text.length > MAX_SELECTION_LENGTH) {
    return null;
  }

  // With several ranges, anchor to the last one — that is where the pointer
  // finished, and therefore where the user is looking.
  const range = selection.getRangeAt(selection.rangeCount - 1).cloneRange();
  if (!usableRect(range)) {
    return null;
  }

  return {
    text,
    // Re-measured on every reflow rather than captured once, so the card tracks
    // the selection through scrolling and layout changes.
    getRect: () => usableRect(range),
    rtl: directionOf(range.commonAncestorContainer)
  };
}

/** The writing direction in effect where the selection sits. */
function directionOf(node) {
  const element = node && node.nodeType === Node.ELEMENT_NODE ? node : node && node.parentElement;
  if (!element || typeof getComputedStyle !== 'function') {
    return false;
  }

  try {
    return getComputedStyle(element).direction === 'rtl';
  } catch {
    return false;
  }
}
