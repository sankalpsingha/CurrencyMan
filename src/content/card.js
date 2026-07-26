/**
 * The conversion card injected into pages.
 *
 * Isolation is by open shadow DOM. The alternatives were considered and
 * rejected: an `all: initial` reset on a light-DOM div loses to any host
 * `!important` rule and cannot defend its descendants; an iframe needs
 * `web_accessible_resources` (which exposes the extension ID to every page for
 * fingerprinting), can be blocked by a host `frame-src` policy, and cannot hug
 * its content; a *closed* root gives no real security benefit — a hostile page
 * can patch `attachShadow` before we ever run — while making the card
 * impossible to debug.
 *
 * The one thing shadow DOM does not protect is the host element itself, and per
 * CSS Scoping outer-tree author rules beat `:host` rules regardless of
 * specificity. So the host's geometry is set inline with `!important`, and the
 * host deliberately carries no class or id for a page selector to hook.
 *
 * Built with createElement and textContent throughout. No innerHTML anywhere:
 * that is a documented invariant of this extension and it matters most here, on
 * pages we do not control.
 */

import { computePopupPosition } from '../lib/position.mjs';
import { getTargetCurrencyChoices } from '../lib/currencies.mjs';
import { CLASS } from './classnames.js';
import { CSS_TEXT, attachStyles } from './styles.js';

/**
 * Host properties that must survive any host-page stylesheet. `all: initial`
 * does not reset custom properties, so the tokens inside the shadow root are
 * unaffected. CSSOM mutations are also not subject to a `style-src` CSP, unlike
 * a <style> element's text.
 */
const HOST_STYLE = [
  ['all', 'initial'],
  ['position', 'fixed'],
  ['top', '0'],
  ['left', '0'],
  ['z-index', '2147483647'],
  ['display', 'block'],
  ['width', 'auto'],
  ['height', 'auto'],
  ['margin', '0'],
  ['padding', '0'],
  ['pointer-events', 'auto'],
  ['color-scheme', 'light dark']
];

/**
 * Warn about a class name with no matching rule. Possible only because the CSS
 * is a string in this same bundle, and dropped entirely from production builds.
 */
function checkClassNames() {
  for (const name of Object.values(CLASS)) {
    if (!CSS_TEXT.includes(`.${name}`)) {
      console.warn(`CurrencyMan: class "${name}" has no rule in card.css`);
    }
  }
}

if (__DEV_BUILD__) {
  checkClassNames();
}

function span(className, text, dir) {
  const node = document.createElement('span');
  node.className = className;
  if (text !== undefined) {
    node.textContent = text;
  }
  if (dir !== undefined) {
    node.dir = dir;
  }
  return node;
}

function button(className, label, action) {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = className;
  node.textContent = label;
  node.dataset.action = action;
  return node;
}

/**
 * @param {object} options
 * @param {() => ({left, top, right, bottom}|null)} options.getAnchorRect
 *        Viewport coordinates of whatever the card points at, or null when it
 *        has gone away.
 * @param {boolean} [options.rtl]
 * @param {object} [options.handlers] close, retry, copy, targetChange,
 *        setDefault, disableSite — all optional; a missing handler hides its
 *        control.
 * @param {Document} [options.doc]
 */
export function createCard({ getAnchorRect, rtl = false, handlers = {}, doc = document }) {
  const host = doc.createElement('div');
  for (const [property, value] of HOST_STYLE) {
    host.style.setProperty(property, value, 'important');
  }

  const shadow = host.attachShadow({ mode: 'open' });
  attachStyles(shadow);

  const card = doc.createElement('div');
  card.className = CLASS.card;
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', 'Currency conversion');
  // Focusable only programmatically: the card is not modal and must never
  // insert itself into the page's tab order uninvited.
  card.tabIndex = -1;
  card.dataset.state = 'loading';
  if (__DEV_BUILD__) {
    card.dataset.dev = 'true';
  }

  const spine = span(CLASS.spine);
  spine.setAttribute('aria-hidden', 'true');

  const main = doc.createElement('div');
  main.className = CLASS.main;

  const closeButton = button(CLASS.close, '×', 'close');
  closeButton.setAttribute('aria-label', 'Close');

  // A separate polite region rather than making the visible result live: the
  // result is rewritten on every state change, and announcing each one would
  // bury the useful sentence.
  const live = doc.createElement('div');
  live.className = `${CLASS.live} ${CLASS.srOnly}`;
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('aria-atomic', 'true');

  card.append(spine, main, closeButton, live);
  shadow.append(card);

  let targetSelect = null;
  // Retained across renders so switching target currency does not make the
  // controls blink out from under the pointer that is still on them.
  let actionsRow = null;

  /* Rendering ---------------------------------------------------------- */

  function setActionsDisabled(disabled) {
    if (!actionsRow) {
      return;
    }
    for (const control of actionsRow.querySelectorAll('button, select')) {
      control.disabled = disabled;
    }
    actionsRow.setAttribute('aria-disabled', disabled ? 'true' : 'false');
  }

  function clearMain() {
    while (main.firstChild) {
      main.removeChild(main.firstChild);
    }
  }

  function skeleton(width) {
    const node = span(CLASS.skeleton);
    node.style.width = width;
    return node;
  }

  /**
   * The loading state lays out the same rows the result will, at fixed widths,
   * so the card's box does not change size when the rate arrives.
   */
  function renderLoading() {
    card.dataset.state = 'loading';
    clearMain();

    const result = doc.createElement('div');
    result.className = CLASS.result;
    result.append(skeleton('82px'), span(CLASS.resultArrow, '→'), skeleton('96px'));

    const meta = doc.createElement('div');
    meta.className = CLASS.meta;
    meta.append(skeleton('132px'));

    main.append(result, meta);

    // Re-attached rather than rebuilt: clearMain detaches the node but the
    // reference survives, so the same controls stay put while the new rate is
    // fetched. They are disabled meanwhile so a second click cannot queue up.
    if (actionsRow) {
      setActionsDisabled(true);
      main.append(actionsRow);
    }

    reflow();
  }

  /**
   * @param {object} view A view model from src/lib/conversion-view.mjs.
   * @param {object} [options]
   * @param {string} [options.targetCurrency] Current target, for the switcher.
   * @param {boolean} [options.canSetDefault] Show "Set default".
   */
  function renderResult(view, { targetCurrency, canSetDefault = false } = {}) {
    card.dataset.state = 'ready';
    clearMain();

    const result = doc.createElement('div');
    result.className = CLASS.result;

    const arrow = span(CLASS.resultArrow, '→');
    arrow.setAttribute('aria-hidden', 'true');

    // `dir="auto"` on each amount, paired with `unicode-bidi: isolate` in the
    // stylesheet. Intl wraps right-to-left currencies in directional marks —
    // `formatAmount(41.8, 'AED')` is "‏41.80 د.إ.‏" — and inside
    // the card's forced-LTR run those marks leaked out and reordered the line,
    // rendering AED as ".¦.ﺩ 41.80". Isolating each amount lets it lay itself
    // out correctly without disturbing the from → to ordering around it.
    result.append(
      span(CLASS.resultFrom, view.from, 'auto'),
      arrow,
      span(CLASS.resultTo, view.to, 'auto')
    );
    main.append(result);

    const meta = doc.createElement('div');
    meta.className = CLASS.meta;
    if (view.rateLine) {
      meta.append(span(CLASS.metaRate, view.rateLine));
    }
    const age = span(CLASS.metaAge, view.ageLine);
    age.dataset.tone = view.tone;
    meta.append(age);
    main.append(meta);

    if (view.note) {
      const note = doc.createElement('p');
      note.className = CLASS.note;
      note.textContent = view.note;
      main.append(note);
    }

    // Skipped entirely when no handlers were supplied — the welcome page's demo
    // card is read-only, and an empty actions row would still take up space.
    const actions = buildActions({ targetCurrency, canSetDefault, copyText: view.copyText });
    if (actions.childElementCount > 0) {
      actionsRow = actions;
      setActionsDisabled(false);
      main.append(actions);
    }

    // A live region that is already populated when it enters the DOM is not
    // reliably announced, so this waits a frame.
    requestAnimationFrame(() => {
      live.textContent = view.announcement;
    });

    reflow();
  }

  function renderError(errorView, { onRetry } = {}) {
    card.dataset.state = 'error';
    clearMain();
    // Dropped rather than carried into the error state: the controls act on a
    // result that is no longer on screen. renderResult rebuilds them on retry.
    actionsRow = null;

    const wrapper = doc.createElement('div');
    wrapper.className = CLASS.error;

    const text = doc.createElement('p');
    text.className = CLASS.errorText;
    text.textContent = errorView.text;
    wrapper.append(text);

    if (onRetry) {
      const retry = button(CLASS.button, errorView.retryLabel, 'retry');
      retry.dataset.variant = 'primary';
      retry.addEventListener('click', onRetry);
      wrapper.append(retry);
    }

    main.append(wrapper);
    requestAnimationFrame(() => {
      live.textContent = errorView.text;
    });
    reflow();
  }

  /* Actions ------------------------------------------------------------ */

  function buildActions({ targetCurrency, canSetDefault, copyText }) {
    const actions = doc.createElement('div');
    actions.className = CLASS.actions;

    if (handlers.targetChange) {
      const label = doc.createElement('label');
      label.className = CLASS.srOnly;
      label.setAttribute('for', 'cm-target');
      label.textContent = 'Convert to';

      targetSelect = doc.createElement('select');
      targetSelect.id = 'cm-target';
      targetSelect.className = CLASS.select;

      // Only the current value up front. 166 options is real DOM cost on every
      // selection, and most cards are read and dismissed without ever being
      // touched; the rest are filled in on first interaction.
      const current = doc.createElement('option');
      current.value = targetCurrency;
      current.textContent = targetCurrency;
      current.selected = true;
      targetSelect.append(current);

      let populated = false;
      const populate = () => {
        if (populated) return;
        populated = true;
        const fragment = doc.createDocumentFragment();
        for (const choice of getTargetCurrencyChoices()) {
          const option = doc.createElement('option');
          option.value = choice.code;
          option.textContent = `${choice.code} · ${choice.name}`;
          option.selected = choice.code === targetCurrency;
          fragment.append(option);
        }
        targetSelect.replaceChildren(fragment);
      };

      targetSelect.addEventListener('pointerdown', populate);
      targetSelect.addEventListener('focus', populate);
      targetSelect.addEventListener('keydown', populate);
      targetSelect.addEventListener('change', () => handlers.targetChange(targetSelect.value));

      actions.append(label, targetSelect);
    }

    if (handlers.copy) {
      const copy = button(CLASS.button, 'Copy', 'copy');
      copy.addEventListener('click', () => {
        handlers.copy(copyText, copy);
      });
      actions.append(copy);
    }

    // Appears only after the user has switched target, which is what teaches
    // that the switch was temporary in the first place.
    if (canSetDefault && handlers.setDefault) {
      const setDefault = button(CLASS.button, 'Set default', 'set-default');
      setDefault.addEventListener('click', () => handlers.setDefault());
      actions.append(setDefault);
    }

    if (handlers.disableSite) {
      const off = button(CLASS.button, 'Off here', 'disable-site');
      off.title = 'Stop showing conversions on this site';
      off.addEventListener('click', () => handlers.disableSite());
      actions.append(off);
    }

    return actions;
  }

  /* Positioning -------------------------------------------------------- */

  function reflow({ correct = true } = {}) {
    const anchor = getAnchorRect();
    if (!anchor) {
      return false;
    }

    const size = { width: card.offsetWidth, height: card.offsetHeight };
    const viewport = {
      width: doc.documentElement.clientWidth,
      height: doc.documentElement.clientHeight
    };

    const placement = computePopupPosition({ anchor, size, viewport, rtl });

    if (!placement.visible) {
      host.style.setProperty('visibility', 'hidden', 'important');
      return true;
    }

    host.style.setProperty('visibility', 'visible', 'important');
    host.style.setProperty('left', `${placement.left}px`, 'important');
    host.style.setProperty('top', `${placement.top}px`, 'important');
    card.dataset.placement = placement.placement;

    if (!correct) {
      return true;
    }

    // A transformed, filtered or will-change ancestor turns the viewport
    // containing block into that ancestor, so `fixed` coordinates land
    // somewhere else entirely. Rather than sniffing ancestors, measure where
    // the host actually ended up and correct by the difference — which also
    // absorbs body offsets and zoom rounding with no special cases.
    const actual = host.getBoundingClientRect();
    const dx = placement.left - actual.left;
    const dy = placement.top - actual.top;

    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
      host.style.setProperty('left', `${placement.left + dx}px`, 'important');
      host.style.setProperty('top', `${placement.top + dy}px`, 'important');
    }

    return true;
  }

  /* Lifecycle ---------------------------------------------------------- */

  if (handlers.close) {
    closeButton.addEventListener('click', handlers.close);
  }

  /**
   * The attribute goes on `.cm-card`, inside the shadow root — never on the
   * host. The host deliberately carries no class, id or attribute for a page
   * selector to hook, and tokens.css keys its overrides off a bare
   * `[data-theme]` selector precisely so this works. The same rule sets
   * `color-scheme`, so the native <select> below matches too.
   */
  function setTheme(effectiveTheme) {
    card.dataset.theme = effectiveTheme;
  }

  return {
    host,
    card,
    live,
    setTheme,
    renderLoading,
    renderResult,
    renderError,
    reflow,
    focusCard: () => card.focus(),
    focusTarget: () => (targetSelect ? targetSelect.focus() : card.focus()),
    /** Shadow-aware hit test: `contains` is false for retargeted events. */
    containsEvent: event => event.composedPath().includes(host),
    mount: () => doc.body.append(host),
    destroy: () => host.remove()
  };
}
