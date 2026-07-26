/**
 * Small DOM helpers shared by the extension pages and the injected card.
 *
 * Deliberately not a framework. The UI here is three modest pages; what they
 * actually repeat is "build an element with some attributes and children" and
 * "say something to a screen reader without saying it on every keystroke".
 */

/**
 * Build an element.
 *
 * Children are appended as text nodes when they are strings, which is what
 * keeps the whole UI free of innerHTML — a documented security invariant of
 * this extension, and one that matters most for the card injected into pages
 * we do not control.
 *
 * @param {string} tag
 * @param {Object} [props] `class`, `text`, `html` is not supported, `dataset`,
 *        `aria` and anything else is set as an attribute. Function values are
 *        treated as event listeners when the key starts with `on`.
 * @param {Array<Node|string>} [children]
 * @returns {HTMLElement}
 */
export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);

  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) {
      continue;
    }

    if (key === 'class') {
      node.className = value;
    } else if (key === 'text') {
      node.textContent = value;
    } else if (key === 'dataset') {
      Object.assign(node.dataset, value);
    } else if (key === 'style') {
      Object.assign(node.style, value);
    } else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === true) {
      node.setAttribute(key, '');
    } else {
      node.setAttribute(key, value);
    }
  }

  for (const child of [].concat(children)) {
    if (child === null || child === undefined || child === false) {
      continue;
    }
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }

  return node;
}

/** Remove every child of a node. */
export function clear(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

/** Shorthand for a scoped querySelector that throws on a typo'd id. */
export function need(id, root = document) {
  const node = root.getElementById ? root.getElementById(id) : root.querySelector(`#${id}`);
  if (!node) {
    throw new Error(`CurrencyMan: expected an element with id "${id}"`);
  }
  return node;
}

/** Mark a control as busy, for both sighted and assistive users. */
export function setBusy(node, busy) {
  node.setAttribute('aria-busy', busy ? 'true' : 'false');
  if ('disabled' in node) {
    node.disabled = busy;
  }
}

/**
 * Build a debounced announcer for a live region.
 *
 * The delay is the point. A converter that announces on every keystroke is
 * unusable with a screen reader — the single most common accessibility failure
 * in this kind of UI. Waiting for a pause in typing turns a stream of noise
 * into one useful sentence.
 *
 * @param {HTMLElement} region An aria-live element.
 * @param {number} [delay]
 * @returns {(message: string, options?: {immediate?: boolean}) => void}
 */
export function createAnnouncer(region, delay = 500) {
  let timer = null;

  return (message, { immediate = false } = {}) => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }

    const write = () => {
      // Rewriting identical text is not announced again, so nudge it.
      region.textContent = region.textContent === message ? `${message} ` : message;
    };

    if (immediate) {
      write();
      return;
    }

    timer = setTimeout(write, delay);
  };
}

/** Trailing-edge debounce. */
export function debounce(fn, delay) {
  let timer = null;
  return (...args) => {
    if (timer !== null) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => fn(...args), delay);
  };
}

/** True when the user has asked for less motion. */
export function prefersReducedMotion() {
  return typeof matchMedia === 'function' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches;
}
