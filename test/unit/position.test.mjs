import assert from 'node:assert/strict';
import { computePopupPosition } from '../../src/lib/position.mjs';

const VIEWPORT = { width: 1000, height: 800 };
const SIZE = { width: 300, height: 120 };

/** Build an anchor rect from a top-left corner and a size. */
function anchorAt(left, top, width = 80, height = 20) {
  return { left, top, right: left + width, bottom: top + height };
}

function place(anchor, overrides = {}) {
  return computePopupPosition({
    anchor,
    size: SIZE,
    viewport: VIEWPORT,
    ...overrides
  });
}

describe('computePopupPosition', function () {
  describe('vertical placement', function () {
    it('sits below the selection when there is room', function () {
      const result = place(anchorAt(100, 100));
      assert.equal(result.visible, true);
      assert.equal(result.placement, 'below');
      assert.equal(result.top, 128); // anchor.bottom (120) + gap (8)
    });

    // The bug this replaces: a selection near the bottom of the window used to
    // put the card below the fold, where it could not be read at all.
    it('flips above when there is no room below', function () {
      const result = place(anchorAt(100, 760));
      assert.equal(result.placement, 'above');
      assert.equal(result.top, 760 - 8 - SIZE.height);
    });

    it('takes the roomier side when neither fits', function () {
      const tall = { width: 300, height: 700 };
      const below = computePopupPosition({
        anchor: anchorAt(100, 100), size: tall, viewport: VIEWPORT
      });
      assert.equal(below.placement, 'below');

      const above = computePopupPosition({
        anchor: anchorAt(100, 700), size: tall, viewport: VIEWPORT
      });
      assert.equal(above.placement, 'above');
    });

    it('keeps the top on screen when the card is taller than the viewport', function () {
      const result = computePopupPosition({
        anchor: anchorAt(100, 400),
        size: { width: 300, height: 900 },
        viewport: VIEWPORT
      });
      assert.equal(result.top, 8);
    });

    it('never overlaps the bottom margin', function () {
      const result = place(anchorAt(100, 690));
      assert.ok(result.top + SIZE.height <= VIEWPORT.height - 8);
    });
  });

  describe('horizontal placement', function () {
    it('aligns with the start of the selection', function () {
      assert.equal(place(anchorAt(100, 100)).left, 100);
    });

    // The other bug this replaces: a selection near the right edge used to push
    // the card off the side of the window.
    it('clamps against the right edge', function () {
      const result = place(anchorAt(950, 100));
      assert.equal(result.left, VIEWPORT.width - SIZE.width - 8);
      assert.ok(result.left + SIZE.width <= VIEWPORT.width);
    });

    it('clamps against the left edge', function () {
      assert.equal(place(anchorAt(-40, 100)).left, 8);
    });

    it('keeps the left edge on screen when the card is wider than the viewport', function () {
      const result = computePopupPosition({
        anchor: anchorAt(100, 100),
        size: { width: 1200, height: 120 },
        viewport: VIEWPORT
      });
      assert.equal(result.left, 8);
    });
  });

  describe('right-to-left', function () {
    it('aligns with the end of the selection', function () {
      const anchor = anchorAt(500, 100);
      assert.equal(place(anchor, { rtl: true }).left, anchor.right - SIZE.width);
    });

    it('still clamps to the viewport', function () {
      assert.equal(place(anchorAt(10, 100), { rtl: true }).left, 8);
    });
  });

  describe('off-screen anchors', function () {
    // Hiding rather than destroying is what lets the card come back when the
    // user scrolls the selection into view again.
    it('reports not visible when the anchor has scrolled away', function () {
      assert.equal(place(anchorAt(100, -200)).visible, false);
      assert.equal(place(anchorAt(100, 900)).visible, false);
      assert.equal(place(anchorAt(-300, 100)).visible, false);
      assert.equal(place(anchorAt(1200, 100)).visible, false);
    });

    it('stays visible when the anchor is only partly off screen', function () {
      assert.equal(place(anchorAt(100, -10)).visible, true);
      assert.equal(place(anchorAt(980, 100)).visible, true);
    });
  });

  describe('arrowOffset', function () {
    it('points at the centre of the selection', function () {
      const result = place(anchorAt(100, 100));
      assert.equal(result.arrowOffset, 140 - result.left); // centre 140
    });

    it('is clamped away from both corners', function () {
      assert.equal(place(anchorAt(-40, 100)).arrowOffset, 14);
      assert.equal(place(anchorAt(950, 100)).arrowOffset, SIZE.width - 14);
    });
  });

  it('honours custom gap and margin', function () {
    const result = place(anchorAt(100, 100), { gap: 20, margin: 40 });
    assert.equal(result.top, 140);
    assert.equal(place(anchorAt(0, 100), { margin: 40 }).left, 40);
  });
});
