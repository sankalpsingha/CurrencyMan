/**
 * An editable combobox over a list of currencies.
 *
 * Follows the ARIA 1.2 combobox-with-listbox pattern. The rule that shapes
 * everything here: **DOM focus never leaves the text input.** The highlighted
 * option is communicated only through `aria-activedescendant`. Moving real
 * focus into the list is the classic way to break a combobox for screen-reader
 * and keyboard users, and it is what makes `Esc`, `Tab` and typing behave
 * predictably.
 *
 * The component holds no matching logic at all — ranking lives in
 * `filterCurrencies` in src/lib/currencies.mjs, where it is pure and testable.
 * Over 166 currencies that ranking is the difference between a picker that
 * feels instant and one that feels wrong, and it is not something to tune by
 * clicking.
 */

import { clear, el } from './dom.js';

let sequence = 0;

/**
 * The component owns the control and nothing else. It deliberately does *not*
 * render a label: doing so put a box inside a container the page had already
 * sized for one, which is exactly how the options page ended up with its
 * currency picker offset by a full row. A page that wants a visible label
 * renders its own and points `labelledBy` at it.
 *
 * @param {HTMLElement} container Emptied and used as the combobox root.
 * @param {object} options
 * @param {string} options.label            Accessible name for the listbox,
 *        and for the input when `labelledBy` is absent.
 * @param {(query: string) => Array<{title: string|null, items: Array}>} options.getSections
 *        Sections to display for a query. Items are `{code, name, symbol}`.
 * @param {string} [options.id]             Input id, so a page `<label for>`
 *        can target it. Defaults to a generated one.
 * @param {string} [options.labelledBy]     Id of a visible label element.
 * @param {string} [options.value]          Initially selected code.
 * @param {(code: string) => void} [options.onChange]
 * @param {(message: string) => void} [options.announce] Result-count feedback.
 * @returns {{getValue, setValue, focus, element}}
 */
export function createCombobox(container, options) {
  const {
    label,
    getSections,
    value = null,
    onChange,
    announce,
    id,
    labelledBy
  } = options;

  const uid = id || `cm-combo-${++sequence}`;
  const listId = `${uid}-list`;

  let selected = value;
  let open = false;
  // Flat list of navigable options, in visual order. Section headings are not
  // in here, which is exactly how arrow keys skip over them.
  let navigable = [];
  let activeIndex = -1;

  container.className = `cm-combo ${container.className}`.trim();
  clear(container);

  const input = el('input', {
    type: 'text',
    id: uid,
    class: 'cm-combo__input',
    role: 'combobox',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    'aria-expanded': 'false',
    'aria-controls': listId,
    'aria-haspopup': 'listbox',
    'aria-autocomplete': 'list'
  });

  const list = el('ul', {
    id: listId,
    class: 'cm-combo__list',
    role: 'listbox',
    'aria-label': label,
    hidden: true
  });

  // A visible page label names the input; otherwise the component names it
  // itself, so the control is never anonymous either way.
  if (labelledBy) {
    input.setAttribute('aria-labelledby', labelledBy);
  } else {
    input.setAttribute('aria-label', label);
  }

  container.append(input, el('span', {
    class: 'cm-combo__caret',
    'aria-hidden': 'true',
    text: '▾'
  }), list);

  /* Rendering ---------------------------------------------------------- */

  function displayText(code) {
    if (!code) return '';
    for (const section of getSections('')) {
      const item = section.items.find(candidate => candidate.code === code);
      if (item) {
        return `${item.code} · ${item.name}`;
      }
    }
    return code;
  }

  function render(query) {
    clear(list);
    navigable = [];

    const sections = getSections(query);
    const total = sections.reduce((sum, section) => sum + section.items.length, 0);

    if (total === 0) {
      // Still an option element, so the listbox is never empty of children —
      // some screen readers say nothing at all about an empty listbox.
      list.append(el('li', {
        class: 'cm-combo__option',
        role: 'option',
        'aria-disabled': 'true',
        'aria-selected': 'false',
        text: `No currency matches “${query}”`
      }));
      announceCount(0);
      return;
    }

    for (const section of sections) {
      if (section.items.length === 0) {
        continue;
      }

      if (section.title) {
        // role="presentation" keeps headings out of the option count and out of
        // the arrow-key path, without the screen-reader inconsistencies that
        // nested role="group" brings.
        list.append(el('li', {
          class: 'cm-combo__group',
          role: 'presentation',
          text: section.title
        }));
      }

      for (const item of section.items) {
        const index = navigable.length;
        const option = el('li', {
          id: `${uid}-opt-${index}`,
          class: 'cm-combo__option',
          role: 'option',
          'aria-selected': item.code === selected ? 'true' : 'false',
          dataset: { code: item.code, active: 'false' }
        }, [
          el('span', { class: 'cm-combo__code', text: item.code }),
          el('span', { class: 'cm-combo__name', text: item.name }),
          item.symbol && item.symbol !== item.code
            ? el('span', { class: 'cm-combo__symbol', text: item.symbol })
            : null
        ]);

        navigable.push({ code: item.code, node: option });
        list.append(option);
      }
    }

    announceCount(total);
  }

  function announceCount(count) {
    if (typeof announce !== 'function') {
      return;
    }
    announce(count === 1 ? '1 currency' : `${count} currencies`);
  }

  /* Active option ------------------------------------------------------ */

  function setActive(index, { scroll = true } = {}) {
    if (activeIndex >= 0 && navigable[activeIndex]) {
      navigable[activeIndex].node.dataset.active = 'false';
    }

    activeIndex = index;

    if (index < 0 || !navigable[index]) {
      input.removeAttribute('aria-activedescendant');
      return;
    }

    const { node } = navigable[index];
    node.dataset.active = 'true';
    input.setAttribute('aria-activedescendant', node.id);

    if (scroll) {
      node.scrollIntoView({ block: 'nearest' });
    }
  }

  function move(delta) {
    if (navigable.length === 0) {
      return;
    }
    const next = activeIndex < 0
      ? (delta > 0 ? 0 : navigable.length - 1)
      // Wrapping, so holding ArrowDown never dead-ends at the last currency.
      : (activeIndex + delta + navigable.length) % navigable.length;
    setActive(next);
  }

  /* Open / close ------------------------------------------------------- */

  function openList(query = '') {
    render(query);
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    open = true;

    const index = navigable.findIndex(entry => entry.code === selected);
    setActive(index >= 0 ? index : -1);

    document.addEventListener('pointerdown', onDocumentPointerDown, true);
  }

  function closeList() {
    if (!open) return;
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    setActive(-1, { scroll: false });
    open = false;
    document.removeEventListener('pointerdown', onDocumentPointerDown, true);
  }

  function onDocumentPointerDown(event) {
    // The options page rebuilds its rule rows, which can detach a combobox that
    // was left open. Without this the listener would outlive its container.
    if (!container.isConnected) {
      closeList();
      return;
    }

    if (!container.contains(event.target)) {
      revert();
      closeList();
    }
  }

  /* Commit / revert ---------------------------------------------------- */

  function commit(code) {
    const changed = code !== selected;
    selected = code;
    input.value = displayText(code);
    closeList();

    if (changed && typeof onChange === 'function') {
      onChange(code);
    }
  }

  function revert() {
    input.value = displayText(selected);
  }

  function commitActive() {
    if (activeIndex >= 0 && navigable[activeIndex]) {
      commit(navigable[activeIndex].code);
      return true;
    }
    return false;
  }

  /* Events ------------------------------------------------------------- */

  // Set while a click on an option is being committed, so the focus handler
  // below does not immediately reopen the list we just closed.
  let committing = false;

  input.addEventListener('focus', () => {
    input.select();
    if (!open && !committing) {
      openList('');
    }
  });

  input.addEventListener('input', () => {
    if (!open) {
      list.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      open = true;
      document.addEventListener('pointerdown', onDocumentPointerDown, true);
    }
    render(input.value);
    // Pre-highlight the best match so Enter does the obvious thing.
    setActive(navigable.length > 0 ? 0 : -1);
  });

  input.addEventListener('keydown', event => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (!open) { openList(''); } else { move(1); }
        break;

      case 'ArrowUp':
        event.preventDefault();
        if (!open) { openList(''); } else { move(-1); }
        break;

      case 'Home':
        if (open) { event.preventDefault(); setActive(0); }
        break;

      case 'End':
        if (open) { event.preventDefault(); setActive(navigable.length - 1); }
        break;

      case 'PageDown':
        if (open) {
          event.preventDefault();
          setActive(Math.min(navigable.length - 1, Math.max(0, activeIndex) + 10));
        }
        break;

      case 'PageUp':
        if (open) {
          event.preventDefault();
          setActive(Math.max(0, Math.max(0, activeIndex) - 10));
        }
        break;

      case 'Enter':
        if (open && commitActive()) {
          // Only swallow Enter when it actually picked something, so the key
          // still submits the surrounding form otherwise.
          event.preventDefault();
        }
        break;

      case 'Escape':
        if (open) {
          event.preventDefault();
          event.stopPropagation();
          revert();
          closeList();
        }
        break;

      case 'Tab':
        // Commit rather than revert: the highlighted option is what the user
        // is looking at, and tabbing away from it should keep it.
        if (open) {
          commitActive();
          closeList();
        }
        break;

      default:
        break;
    }
  });

  input.addEventListener('blur', () => {
    // A click on an option fires blur before click; the mousedown handler below
    // prevents that, so reaching here means focus really left.
    if (open) {
      revert();
      closeList();
    }
  });

  // Keep focus on the input when an option is clicked — otherwise the browser
  // moves it to the <li>, blur fires, and the list closes before the click.
  list.addEventListener('mousedown', event => event.preventDefault());

  list.addEventListener('click', event => {
    const option = event.target.closest('[role="option"]');
    if (!option || option.getAttribute('aria-disabled') === 'true') {
      return;
    }

    committing = true;
    commit(option.dataset.code);
    input.focus();
    committing = false;
  });

  input.value = displayText(selected);

  return {
    getValue: () => selected,
    setValue: code => {
      selected = code;
      input.value = displayText(code);
    },
    focus: () => input.focus(),
    element: input
  };
}

/**
 * The standard section layout for a currency picker.
 *
 * An empty query gets the shortcuts a user actually wants — what they picked
 * recently, then the majors, then crypto, then everything else. A real query
 * gets one ranked list, because sectioning search results just hides the best
 * match somewhere down the page.
 *
 * @param {(query: string, options?: object) => Array} filter Usually filterCurrencies.
 * @param {() => string[]} getRecent
 */
export function currencySections(filter, getRecent = () => []) {
  return query => {
    const trimmed = (query || '').trim();

    if (trimmed !== '') {
      return [{ title: null, items: filter(trimmed) }];
    }

    const all = filter('');
    const byCode = new Map(all.map(item => [item.code, item]));

    const recent = getRecent()
      .map(code => byCode.get(code))
      .filter(Boolean);
    const recentCodes = new Set(recent.map(item => item.code));

    const rest = all.filter(item => !recentCodes.has(item.code));

    return [
      { title: recent.length > 0 ? 'Recent' : null, items: recent },
      { title: 'Popular', items: rest.filter(item => item.group === 'popular') },
      { title: 'Crypto', items: rest.filter(item => item.group === 'crypto') },
      { title: 'All currencies', items: rest.filter(item => item.group === 'fiat') }
    ].filter(section => section.items.length > 0);
  };
}
