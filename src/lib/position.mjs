/**
 * Placement maths for the injected conversion card.
 *
 * Pure module: no DOM, no browser APIs — it takes rectangles and returns
 * coordinates. That is the whole point. The bugs this replaces (a card running
 * off the right edge of the window, a card rendered below the fold when the
 * selection sat near the bottom of the viewport) were invisible to the test
 * suite because the arithmetic was three inline expressions in the content
 * script. Here they are a table of cases.
 *
 * Every rectangle is in *viewport* coordinates, i.e. what
 * `getBoundingClientRect()` returns, with no scroll offsets added. The card is
 * positioned `fixed`, so viewport coordinates are exactly what it needs — and
 * that is also what makes it behave correctly inside scrollable containers,
 * which the old `absolute` + `scrollX/scrollY` maths could not.
 */

function clamp(value, min, max) {
  // max < min when the card is larger than the space available. Preferring min
  // keeps the top-left corner on screen, which is the readable failure mode.
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

/**
 * @param {object} options
 * @param {{left: number, top: number, right: number, bottom: number}} options.anchor
 *        The selection's bounding rect.
 * @param {{width: number, height: number}} options.size The measured card.
 * @param {{width: number, height: number}} options.viewport
 * @param {number} [options.gap]    Space between the anchor and the card.
 * @param {number} [options.margin] Minimum space to any viewport edge.
 * @param {boolean} [options.rtl]   Anchor's writing direction.
 * @returns {{visible: boolean, left: number, top: number,
 *            placement: 'below'|'above', arrowOffset: number}}
 */
export function computePopupPosition({
  anchor,
  size,
  viewport,
  gap = 8,
  margin = 8,
  rtl = false
}) {
  // An anchor scrolled entirely out of view: the caller hides the card rather
  // than destroying it, so scrolling back brings it straight back.
  const offscreen =
    anchor.bottom < 0 ||
    anchor.top > viewport.height ||
    anchor.right < 0 ||
    anchor.left > viewport.width;

  if (offscreen) {
    return { visible: false, left: 0, top: 0, placement: 'below', arrowOffset: 0 };
  }

  const spaceBelow = viewport.height - anchor.bottom - gap - margin;
  const spaceAbove = anchor.top - gap - margin;

  let placement;
  if (spaceBelow >= size.height) {
    placement = 'below';
  } else if (spaceAbove >= size.height) {
    placement = 'above';
  } else {
    // Neither fits. Take the roomier side and let the card's own max-height
    // and internal scrolling deal with the overflow.
    placement = spaceBelow >= spaceAbove ? 'below' : 'above';
  }

  const preferredTop = placement === 'below'
    ? anchor.bottom + gap
    : anchor.top - gap - size.height;

  const top = clamp(preferredTop, margin, viewport.height - size.height - margin);

  // In right-to-left text the card reads from its right edge, so align it to
  // the end of the selection rather than the start.
  const preferredLeft = rtl ? anchor.right - size.width : anchor.left;
  const left = clamp(preferredLeft, margin, viewport.width - size.width - margin);

  // Where a pointer notch would have to sit to line up with the selection,
  // kept far enough from the corners not to collide with the border radius.
  const anchorCenterX = (anchor.left + anchor.right) / 2;
  const arrowOffset = clamp(anchorCenterX - left, 14, Math.max(14, size.width - 14));

  return { visible: true, left, top, placement, arrowOffset };
}
