/**
 * Transient confirmations, with an optional undo.
 *
 * Replaces the old popup's `#status` div, which sat at the top of the document
 * and toggled `display`, so every message shoved the entire UI down and then
 * yanked it back two seconds later.
 *
 * `role="status"` rather than `role="alert"`: these are confirmations, and an
 * alert interrupts whatever a screen reader is currently saying. Field
 * validation is not a toast — it belongs next to the field, where it can be
 * associated with the input via aria-describedby.
 */

import { el } from './dom.js';

const DEFAULT_TIMEOUT = 4000;

/**
 * @param {HTMLElement} [container] Defaults to a container appended to <body>.
 * @returns {{show: Function, dismissAll: Function}}
 */
export function createToaster(container) {
  const host = container || el('div', {
    class: 'cm-toaster',
    role: 'status',
    'aria-live': 'polite',
    'aria-atomic': 'false'
  });

  if (!host.isConnected) {
    document.body.append(host);
  }

  const timers = new Map();

  function dismiss(toast) {
    const timer = timers.get(toast);
    if (timer) {
      clearTimeout(timer);
      timers.delete(toast);
    }
    toast.remove();
  }

  /**
   * @param {string} message
   * @param {object} [options]
   * @param {'default'|'danger'} [options.tone]
   * @param {string} [options.action]   Label for an action button, e.g. "Undo".
   * @param {Function} [options.onAction]
   * @param {number} [options.timeout]  An action gets longer by default: it is
   *        useless if it disappears before the user has read the message.
   */
  function show(message, options = {}) {
    const { tone = 'default', action, onAction, timeout } = options;

    const toast = el('div', { class: 'cm-toast', dataset: { tone } }, [
      el('span', { class: 'cm-toast__text', text: message })
    ]);

    if (action && typeof onAction === 'function') {
      // A real button, so it is reachable by Tab and announced as actionable —
      // an undo you can only reach with a mouse is not an undo for everyone.
      toast.append(el('button', {
        type: 'button',
        class: 'cm-toast__action',
        text: action,
        onClick: () => {
          dismiss(toast);
          onAction();
        }
      }));
    }

    host.append(toast);

    const delay = timeout ?? (action ? 8000 : DEFAULT_TIMEOUT);
    timers.set(toast, setTimeout(() => dismiss(toast), delay));

    return () => dismiss(toast);
  }

  function dismissAll() {
    for (const toast of [...host.children]) {
      dismiss(toast);
    }
  }

  return { show, dismissAll, element: host };
}
