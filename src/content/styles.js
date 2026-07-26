/**
 * Getting the card's stylesheet into a shadow root.
 *
 * The CSS arrives here as a *string*, bundled by webpack's `asset/source` rule
 * (see `cssSourceRule` in webpack.shared.js). Two files are concatenated:
 * tokens.css, shared verbatim with the extension pages, and card.css. Because
 * tokens.css declares on `:root, :host`, the same file works in both worlds —
 * `:host` matches here, `:root` matches on a page, and neither leaks.
 *
 * Delivery prefers a constructable stylesheet over a `<style>` element for one
 * concrete reason: a host page with `Content-Security-Policy: style-src 'none'`
 * blocks the text content of an injected `<style>`, but not CSSOM. The
 * `<style>` path stays as a fallback for any environment where constructable
 * sheets misbehave — content scripts run in an isolated world, where this has
 * historically been quirky.
 *
 * Constructable stylesheets: Chrome 73+, Firefox 101+. The extension's floors
 * are Chrome 88 and Firefox 109, so both are comfortably covered.
 */

import tokens from '../ui/tokens.css';
import card from './card.css';

export const CSS_TEXT = `${tokens}\n${card}`;

// Built once per frame and shared by every card, since only one exists at a
// time but the page may create and destroy many.
let sharedSheet;

function getSheet() {
  if (sharedSheet !== undefined) {
    return sharedSheet;
  }

  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS_TEXT);
    sharedSheet = sheet;
  } catch {
    sharedSheet = null;
  }

  return sharedSheet;
}

/**
 * Attach the card styles to a shadow root.
 * @param {ShadowRoot} shadowRoot
 */
export function attachStyles(shadowRoot) {
  const sheet = getSheet();

  if (sheet) {
    // Assignment rather than `.push()`: in-place mutation of adoptedStyleSheets
    // needs Chrome 99+, assignment works everywhere the feature exists at all.
    shadowRoot.adoptedStyleSheets = [sheet];
    return;
  }

  const style = document.createElement('style');
  // textContent, never innerHTML — the no-innerHTML invariant holds. This is a
  // CSS sink, not a markup sink.
  style.textContent = CSS_TEXT;
  shadowRoot.append(style);
}
