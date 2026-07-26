# Settings Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the options page's hand-computed label offsets with a grid-based field contract, and add rule previews, a theme override, and reset-to-defaults.

**Architecture:** A `.cm-field` wrapper set to `display: contents` drops its label, control and messages into three named rows of a `.cm-form-row` grid, so controls align by construction. New user-visible logic goes into pure `src/lib/*.mjs` modules with Mocha tests; DOM and CSS work is verified by lint, build and a manual checklist.

**Tech Stack:** Vanilla JS (ES modules), plain CSS with custom properties, webpack 5, Mocha. No runtime dependencies, no TypeScript, no DOM test harness.

**Spec:** `docs/superpowers/specs/2026-07-26-settings-page-design.md`

## Global Constraints

- **Zero runtime dependencies.** No new npm packages of any kind.
- **No DOM test harness.** Only `src/lib/*.mjs` is unit-testable — those modules must contain no DOM and no browser APIs. Everything else is verified by `npm run lint`, the builds, and the manual checklist.
- **Browser floors:** Chrome 88, Firefox 109. No `light-dark()`, no `1lh` units, no CSS nesting, no subgrid.
- **No raw hex outside `src/ui/tokens.css`.** Enforced by review grep: `grep -nE '#[0-9a-fA-F]{3,8}' src/ui/base.css src/*/*.css` must return nothing.
- **No `//` comments in CSS.** `minifyCss` collapses whitespace and would swallow the rest of the file. Guarded by an existing test in `test/unit/build-config.test.mjs`.
- **No inline `style=` attributes in shipped HTML** (`popup.html`, `options.html`, `welcome.html`).
- **No `innerHTML` anywhere.** Build DOM with `createElement`/`textContent`, or the `el()` helper in `src/ui/dom.js`.
- **No new permissions.** The manifest must keep requesting exactly `["storage", "activeTab"]`.
- **Baseline:** 305 tests passing. `npm run lint && npm test && npm run build:dev && npm run build` must be green at every commit — husky runs lint and test on commit.
- **New settings keys are additive** with an in-code default in `src/utils/settings.js`, never seeded in `background.js`.

---

### Task 1: Pure theme resolution

**Files:**
- Create: `src/lib/theme.mjs`
- Test: `test/unit/theme.test.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces: `THEME_SETTINGS` (array `['system','light','dark']`), `resolveTheme(setting, prefersDark) -> 'light'|'dark'`.

- [ ] **Step 1: Write the failing test**

Create `test/unit/theme.test.mjs`:

```js
import assert from 'node:assert/strict';
import { THEME_SETTINGS, resolveTheme } from '../../src/lib/theme.mjs';

describe('resolveTheme', function () {
  it('follows the OS in system mode', function () {
    assert.equal(resolveTheme('system', true), 'dark');
    assert.equal(resolveTheme('system', false), 'light');
  });

  it('ignores the OS when a theme is forced', function () {
    assert.equal(resolveTheme('dark', false), 'dark');
    assert.equal(resolveTheme('dark', true), 'dark');
    assert.equal(resolveTheme('light', true), 'light');
    assert.equal(resolveTheme('light', false), 'light');
  });

  it('treats anything unrecognised as system', function () {
    assert.equal(resolveTheme(undefined, true), 'dark');
    assert.equal(resolveTheme(null, false), 'light');
    assert.equal(resolveTheme('sepia', true), 'dark');
  });

  it('offers exactly the three settings the UI renders', function () {
    assert.deepEqual(THEME_SETTINGS, ['system', 'light', 'dark']);
  });
});
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `npx mocha test/unit/theme.test.mjs`
Expected: FAIL — `Cannot find module '.../src/lib/theme.mjs'`.

- [ ] **Step 3: Write the implementation**

Create `src/lib/theme.mjs`:

```js
/**
 * Which colour scheme to actually render.
 *
 * Pure module: no DOM, no browser APIs. The caller supplies the OS preference
 * (from `matchMedia`) so this stays testable and so the same function serves
 * the extension pages and the content script.
 */

export const THEME_SETTINGS = ['system', 'light', 'dark'];

/**
 * @param {string} setting One of THEME_SETTINGS. Anything else is treated as
 *        'system', so a value written by a future version cannot brick the UI.
 * @param {boolean} prefersDark The OS preference.
 * @returns {'light'|'dark'}
 */
export function resolveTheme(setting, prefersDark) {
  if (setting === 'dark' || setting === 'light') {
    return setting;
  }
  return prefersDark ? 'dark' : 'light';
}
```

- [ ] **Step 4: Run the test and confirm it passes**

Run: `npx mocha test/unit/theme.test.mjs`
Expected: PASS, 4 passing.

- [ ] **Step 5: Run the full suite and commit**

Run: `npm test` — expected 309 passing.

```bash
git add src/lib/theme.mjs test/unit/theme.test.mjs
git commit -m "feat: add pure theme resolution"
```

---

### Task 2: Pure rule-preview wording

**Files:**
- Create: `src/lib/rule-preview.mjs`
- Test: `test/unit/rule-preview.test.mjs`

**Interfaces:**
- Consumes: `formatAmount` from `src/lib/format.mjs`; `getCurrencyName` from `src/lib/currencies.mjs`.
- Produces: `PREVIEW_AMOUNT` (number `19.99`), `buildRulePreview({domain, code, symbol, defaultCode, target, rate}) -> {full, compact, hasAmount}`.

`rate` is units of `target` per unit of `code`, or `null` when unavailable. When it is null the preview must not invent a number.

- [ ] **Step 1: Write the failing test**

Create `test/unit/rule-preview.test.mjs`:

```js
import assert from 'node:assert/strict';
import { PREVIEW_AMOUNT, buildRulePreview } from '../../src/lib/rule-preview.mjs';

function preview(overrides = {}) {
  return buildRulePreview({
    domain: 'amazon.ca',
    code: 'CAD',
    symbol: '$',
    defaultCode: 'USD',
    target: 'INR',
    rate: 62.03,
    ...overrides
  });
}

describe('buildRulePreview', function () {
  it('uses a fixed illustrative amount', function () {
    assert.equal(PREVIEW_AMOUNT, 19.99);
  });

  it('states the domain, the symbol and the converted amount', function () {
    const { full, hasAmount } = preview();
    assert.equal(hasAmount, true);
    assert.ok(full.includes('amazon.ca'), full);
    assert.ok(full.includes('$19.99'), full);
    assert.ok(full.includes('CAD'), full);
    assert.ok(full.includes('1,240'), full);
  });

  it('names the default the rule overrides', function () {
    assert.ok(preview().full.includes('instead of USD'), preview().full);
  });

  it('uses whichever symbol the currency shares', function () {
    const krona = preview({ code: 'SEK', symbol: 'kr', defaultCode: 'SEK' });
    assert.ok(krona.full.includes('kr19.99'), krona.full);
    const pound = preview({ code: 'EGP', symbol: '£', defaultCode: 'GBP' });
    assert.ok(pound.full.includes('£19.99'), pound.full);
    assert.ok(pound.full.includes('instead of GBP'), pound.full);
  });

  it('omits the amount when no rate is available', function () {
    const { full, hasAmount } = preview({ rate: null });
    assert.equal(hasAmount, false);
    assert.ok(full.includes('Canadian Dollar'), full);
    assert.ok(full.includes('US Dollar'), full);
    assert.ok(!full.includes('19.99'), full);
    assert.ok(!full.includes('NaN'), full);
  });

  it('omits the "instead of" clause when the rule changes nothing', function () {
    const same = preview({ code: 'USD', defaultCode: 'USD' });
    assert.ok(!same.full.includes('instead of'), same.full);
  });

  it('produces a compact form for a saved rule row', function () {
    const { compact } = preview();
    assert.ok(compact.includes('$19.99'), compact);
    assert.ok(compact.includes('1,240'), compact);
    assert.ok(!compact.includes('amazon.ca'), compact);
  });

  it('compacts to the currency name when there is no rate', function () {
    const { compact } = preview({ rate: null });
    assert.ok(compact.includes('CAD'), compact);
    assert.ok(!compact.includes('19.99'), compact);
  });
});
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `npx mocha test/unit/rule-preview.test.mjs`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the implementation**

Create `src/lib/rule-preview.mjs`:

```js
/**
 * Wording for the "this is what the rule does" preview.
 *
 * Pure module: no DOM, no browser APIs. A site rule only changes which
 * currency an ambiguous symbol means, and that is hard to picture from a
 * domain and a code alone — so the preview spells out the whole chain.
 */

import { formatAmount } from './format.mjs';
import { getCurrencyName } from './currencies.mjs';

/** A fixed illustrative amount. Nothing is fetched on the user's behalf. */
export const PREVIEW_AMOUNT = 19.99;

/**
 * @param {object} input
 * @param {string} input.domain      Normalised domain the rule applies to.
 * @param {string} input.code        Currency the rule selects.
 * @param {string} input.symbol      The shared symbol the rule disambiguates.
 * @param {string} input.defaultCode What that symbol means without the rule.
 * @param {string} input.target      The user's target currency.
 * @param {number|null} input.rate   Units of target per unit of code.
 * @returns {{full: string, compact: string, hasAmount: boolean}}
 */
export function buildRulePreview({ domain, code, symbol, defaultCode, target, rate }) {
  const source = `${symbol}${PREVIEW_AMOUNT}`;
  const changesSomething = code !== defaultCode;
  const suffix = changesSomething ? ` (instead of ${defaultCode})` : '';

  const hasAmount = typeof rate === 'number' && Number.isFinite(rate);

  if (!hasAmount) {
    // Never invent a number. Explain the reinterpretation instead, which is
    // the part that does not depend on the network.
    const instead = changesSomething
      ? ` instead of ${getCurrencyName(defaultCode)}`
      : '';
    return {
      full: `On ${domain}, “${symbol}” will mean ${getCurrencyName(code)}${instead}.`,
      compact: `“${symbol}” means ${code}`,
      hasAmount: false
    };
  }

  const converted = formatAmount(PREVIEW_AMOUNT * rate, target);

  return {
    full: `On ${domain}, ${source} reads as ${code} ${PREVIEW_AMOUNT} → ${converted}${suffix}`,
    compact: `${source} → ${converted}`,
    hasAmount: true
  };
}
```

- [ ] **Step 4: Run the test and confirm it passes**

Run: `npx mocha test/unit/rule-preview.test.mjs`
Expected: PASS, 8 passing. If the `1,240` assertion fails, print the actual output and adjust the *expected string in the test* to the real `Intl` rendering for `en-IN` — do not change the implementation to match a guess.

- [ ] **Step 5: Run the full suite and commit**

Run: `npm test` — expected 317 passing.

```bash
git add src/lib/rule-preview.mjs test/unit/rule-preview.test.mjs
git commit -m "feat: add pure rule-preview wording"
```

---

### Task 3: Two-layer palette and new layout tokens

**Files:**
- Modify: `src/ui/tokens.css` (whole file restructured)
- Test: `test/unit/tokens.test.mjs` (create)

**Interfaces:**
- Produces: `--cm-light-*` / `--cm-dark-*` colour pairs; `--cm-control-h: 38px`; `--cm-measure: 62ch`; `[data-theme="light"]` and `[data-theme="dark"]` override blocks. Every existing semantic token name (`--cm-surface`, `--cm-text`, …) keeps its exact name, so no other file changes.

The colour *values* are already in the file — light on `:root, :host` (lines 26–111) and dark in the media query (lines 113–145). This task moves them, it does not invent new ones.

- [ ] **Step 1: Write the failing test**

Create `test/unit/tokens.test.mjs`:

```js
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/tokens.css'), 'utf8');

/** Names declared with a given prefix, e.g. `--cm-light-`. */
function declared(prefix) {
  const pattern = new RegExp(`${prefix}([a-z0-9-]+)\\s*:`, 'g');
  return new Set([...css.matchAll(pattern)].map(match => match[1]));
}

/** The semantic names a mapping block assigns, e.g. `--cm-surface: var(...)`. */
function mapped(blockSource) {
  const pattern = /--cm-([a-z0-9-]+)\s*:\s*var\(--cm-(?:light|dark)-/g;
  return new Set([...blockSource.matchAll(pattern)].map(match => match[1]));
}

function block(selector) {
  const start = css.indexOf(selector);
  assert.notEqual(start, -1, `no block for ${selector}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  return css.slice(open, close);
}

describe('tokens.css', function () {
  it('declares every colour in both a light and a dark variant', function () {
    const light = declared('--cm-light-');
    const dark = declared('--cm-dark-');
    assert.ok(light.size > 10, 'expected a real palette');
    const missingDark = [...light].filter(name => !dark.has(name));
    const missingLight = [...dark].filter(name => !light.has(name));
    assert.deepEqual(missingDark, [], `no dark value for: ${missingDark}`);
    assert.deepEqual(missingLight, [], `no light value for: ${missingLight}`);
  });

  // Three blocks map the same semantic names; letting them drift is the one
  // real hazard of the two-layer approach.
  it('maps the same semantic tokens in all three blocks', function () {
    const media = mapped(block('prefers-color-scheme: dark'));
    const forcedDark = mapped(block('[data-theme="dark"]'));
    const forcedLight = mapped(block('[data-theme="light"]'));

    assert.ok(media.size > 10, 'expected the media query to map tokens');
    assert.deepEqual([...forcedDark].sort(), [...media].sort());
    assert.deepEqual([...forcedLight].sort(), [...media].sort());
  });

  it('exposes the shared layout tokens', function () {
    assert.match(css, /--cm-control-h:\s*38px/);
    assert.match(css, /--cm-measure:\s*62ch/);
  });
});
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `npx mocha test/unit/tokens.test.mjs`
Expected: FAIL — no `--cm-light-` declarations exist yet.

- [ ] **Step 3: Restructure `src/ui/tokens.css`**

Keep the file's existing header comment, and extend it to explain the two layers. The shape:

```css
:root,
:host {
  color-scheme: light dark;

  /* Palette. Every colour value in the extension appears exactly once, here. */
  --cm-light-bg: #f4f7f4;
  --cm-dark-bg: #0e1512;
  --cm-light-surface: #ffffff;
  --cm-dark-surface: #16201b;
  /* …one pair per colour, using the values already in this file… */

  /* Semantic tokens, light by default. */
  --cm-bg: var(--cm-light-bg);
  --cm-surface: var(--cm-light-surface);
  /* …one line per semantic token… */

  /* Layout */
  --cm-control-h: 38px;
  --cm-measure: 62ch;

  /* Space, type, radius, motion — unchanged from the current file. */
}

/*
 * MV3 forbids inline scripts, so JS cannot set a theme before first paint.
 * This media query therefore has to remain the pre-JS default, or a dark-mode
 * user gets a white flash on every page load. That is why the mappings below
 * are repeated rather than resolved once in JS.
 */
@media (prefers-color-scheme: dark) {
  :root,
  :host {
    --cm-bg: var(--cm-dark-bg);
    --cm-surface: var(--cm-dark-surface);
    /* …same key set… */
  }
}

/*
 * Forced themes. A bare attribute selector, not `:host([data-theme])`, so one
 * rule serves both the extension pages (attribute on <html>) and the injected
 * card (attribute on .cm-card inside the shadow root — never on the shadow
 * host, which must stay free of anything a hostile page could target).
 */
[data-theme="dark"] {
  color-scheme: dark;
  --cm-bg: var(--cm-dark-bg);
  /* …same key set… */
}

[data-theme="light"] {
  color-scheme: light;
  --cm-bg: var(--cm-light-bg);
  /* …same key set… */
}
```

Rules while transcribing:
- The `--cm-green-*` ramp is currently unreferenced by any other file. Delete it rather than duplicating it into both layers; `grep -rn "cm-green" src/` must return nothing afterwards.
- `--cm-shadow-1/2/3` differ between schemes and are colours — give them light/dark pairs too.
- Space, type, radius and motion tokens are scheme-independent. Leave them on `:root, :host` only.
- Keep the `prefers-reduced-motion` block exactly as it is.

- [ ] **Step 4: Run the test and confirm it passes**

Run: `npx mocha test/unit/tokens.test.mjs` — expected PASS, 3 passing.
Run: `npm test` — expected 320 passing.
Run: `npm run build` — must compile; this is the cssnano validity gate.
Run: `grep -rn "cm-green" src/` — expected no output.

- [ ] **Step 5: Verify nothing regressed visually, then commit**

Run `npm run build:dev:chrome`, load unpacked, and open the options page in both OS themes. Nothing should look different yet — this task is a pure refactor of the token file.

```bash
git add src/ui/tokens.css test/unit/tokens.test.mjs
git commit -m "refactor: split tokens into a two-layer palette and add layout tokens"
```

---

### Task 4: The field contract and one control height

**Files:**
- Modify: `src/ui/base.css`

**Interfaces:**
- Produces: `.cm-form-row`, `.cm-field`, `.cm-field__control`, `.cm-field__hint` (existing `.cm-field__label` and `.cm-field__error` gain grid placement). All controls become `--cm-control-h` tall.

No test — this is CSS with no testable surface. The gate is lint, both builds, and the manual check in Step 3.

- [ ] **Step 1: Add the grid and field rules to `src/ui/base.css`**

Insert after the existing Fields section:

```css
/*
 * Rows of labelled controls.
 *
 * Each field is `display: contents`, so its label, control and messages become
 * grid items of this row and land in three named rows. Controls therefore
 * align because they share a row — not because anyone computed a label's
 * height, which is what the two hardcoded 22px offsets used to do and got
 * wrong by 1.4px in both places.
 *
 * Two properties fall out of this: a label wrapping to two lines grows the
 * `labels` row without moving any control, and an error appearing grows the
 * `messages` row, which is below the controls — so validation no longer
 * shifts the layout, with no space reserved for it.
 */
.cm-form-row {
  display: grid;
  grid-template-rows: [labels] auto [controls] auto [messages] auto;
  align-items: end;
  gap: var(--cm-space-3) var(--cm-space-5);
}

.cm-form-row > .cm-field {
  display: contents;
}

.cm-form-row .cm-field__label {
  grid-row: labels;
  grid-column: var(--cm-col);
}

.cm-form-row .cm-field__control {
  grid-row: controls;
  grid-column: var(--cm-col);
}

.cm-form-row .cm-field__hint,
.cm-form-row .cm-field__error {
  grid-row: messages;
  grid-column: var(--cm-col);
}

.cm-field__hint {
  margin: 0;
  color: var(--cm-text-subtle);
  font-size: var(--cm-fs-2);
}

.cm-field__hint[hidden] {
  display: none;
}
```

- [ ] **Step 2: Unify control heights**

In `src/ui/base.css`, replace the hardcoded heights with the token:

- `.cm-btn` — `min-height: 34px` becomes `min-height: var(--cm-control-h)`.
- `.cm-btn--icon` — `width: 32px; min-height: 32px` becomes `width: var(--cm-control-h); min-height: var(--cm-control-h)`.
- `.cm-input` — `min-height: 38px` becomes `min-height: var(--cm-control-h)`.
- `.cm-combo__input` — `min-height: 38px` becomes `min-height: var(--cm-control-h)`.

Then apply the shared measure, and give the empty state the margin it is missing:

```css
.cm-empty {
  max-width: var(--cm-measure);
  margin-top: var(--cm-space-6);
  /* …existing declarations… */
}
```

Do **not** touch `src/content/card.css`. The injected card's `.cm-button`, `.cm-select` and `.cm-close` are deliberately denser.

- [ ] **Step 3: Verify and commit**

Run: `npm run lint && npm test` — 320 passing.
Run: `npm run build:dev && npm run build`.
Run: `grep -nE '#[0-9a-fA-F]{3,8}' src/ui/base.css` — expected no output.

Load unpacked and open the options page. The dashed empty state should now have a gap above it and be capped at the same width as the description. Rule rows should show a single control height. The add form is still misaligned — Task 6 fixes that.

```bash
git add src/ui/base.css
git commit -m "feat: add the cm-field grid contract and unify control heights"
```

---

### Task 5: Combobox owns the control, the page owns the label

**Files:**
- Modify: `src/ui/combobox.js:40-62` (options destructuring and `labelNode`)
- Modify: `src/options/options.js:135,430,448`
- Modify: `src/popup/popup.js:368,429,440`
- Modify: `src/welcome/welcome.js:243`
- Modify: `src/welcome/welcome.html`, `src/options/options.html` (labels for the two visible cases)

**Interfaces:**
- Consumes: nothing new.
- Produces: `createCombobox(container, {id, label, labelledBy, getSections, value, onChange, announce})`. `labelVisible` is **removed**. `id` defaults to the generated `cm-combo-N` uid. When `labelledBy` is given the input gets `aria-labelledby` and no `aria-label`; otherwise it gets `aria-label` from `label`. The listbox always takes its `aria-label` from `label`.

- [ ] **Step 1: Change the component**

In `src/ui/combobox.js`, replace `labelVisible = false` in the options destructuring with `id`, `labelledBy`, delete the `labelNode` creation, and stop appending it. The uid becomes a fallback:

```js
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
```

The input gains its accessible name explicitly. Where `input` is created, add:

```js
  // The page owns any visible label. The component only ever names the control
  // — rendering a label inside a container the page had already sized for one
  // is what produced the double offset this refactor removes.
  if (labelledBy) {
    input.setAttribute('aria-labelledby', labelledBy);
  } else {
    input.setAttribute('aria-label', label);
  }
```

Then delete `labelNode` from the `container.append(...)` call, leaving `container.append(input, caret, list)`.

- [ ] **Step 2: Update the two call sites that showed a visible label**

`src/options/options.js:448` — drop `labelVisible: true`, add `id` and `labelledBy`:

```js
  ruleCurrencyCombo = createCombobox(need('ruleCurrencyCombo'), {
    id: 'ruleCurrencyInput',
    labelledBy: 'ruleCurrencyLabel',
    label: 'Currency for this site',
    getSections: mappingSections,
    value: MAPPING_CODES[0],
    announce
  });
```

`src/welcome/welcome.js:243` — same treatment with `id: 'welcomeTargetInput'`, `labelledBy: 'welcomeTargetLabel'`.

- [ ] **Step 3: Move those labels into the markup**

In `src/welcome/welcome.html`, inside `.wl-picker`, above `<div id="targetCombo">`:

```html
<label class="cm-field__label" id="welcomeTargetLabel" for="welcomeTargetInput">
  Your currency
</label>
```

`options.html` gets its label in Task 6, which restructures that form. Until then the rule picker has no visible label — acceptable for one commit, and the accessible name is intact via `labelledBy` pointing at the label added in Task 6. **To avoid a dangling reference in the interim, omit `labelledBy` from the options call site in this task and add it in Task 6.**

- [ ] **Step 4: Confirm no call site still passes the removed option**

Run: `grep -rn "labelVisible" src/` — expected no output.
Run: `npm run lint && npm test && npm run build:dev`.

- [ ] **Step 5: Verify and commit**

Load unpacked. Every combobox still works; the welcome page still shows "Your currency" above its picker. Tab to each combobox with a screen reader or the accessibility inspector and confirm it announces a name.

```bash
git add src/ui/combobox.js src/options/options.js src/welcome/welcome.js src/welcome/welcome.html
git commit -m "refactor: combobox no longer renders its own label"
```

---

### Task 6: Rebuild the add-rule form on the grid

**Files:**
- Modify: `src/options/options.html` (the `#addRuleForm` block)
- Modify: `src/options/options.css` (`.op-add*` rules)
- Modify: `src/options/options.js:448` (add `labelledBy`)

**Interfaces:**
- Consumes: `.cm-form-row`, `.cm-field`, `.cm-field__control`, `.cm-field__hint` from Task 4; `id`/`labelledBy` from Task 5.
- Produces: `#rulePreview` — the element Task 8 writes the preview into.

- [ ] **Step 1: Replace the form markup**

In `src/options/options.html`:

```html
<form class="op-add cm-form-row" id="addRuleForm" novalidate>
  <div class="cm-field op-add__domain">
    <label class="cm-field__label" for="domainInput">Domain</label>
    <input
      type="text"
      id="domainInput"
      class="cm-input cm-field__control"
      placeholder="amazon.ca"
      autocomplete="off"
      spellcheck="false"
      aria-describedby="domainError"
    />
    <p class="cm-field__error" id="domainError" role="alert"></p>
  </div>

  <div class="cm-field op-add__currency">
    <label class="cm-field__label" id="ruleCurrencyLabel" for="ruleCurrencyInput">
      Currency for this site
    </label>
    <div class="cm-field__control" id="ruleCurrencyCombo"></div>
    <p class="cm-field__hint" id="ruleCurrencyHint">
      Only currencies that share a symbol — $, ¥, kr, £ — can be changed by a rule.
    </p>
  </div>

  <div class="cm-field op-add__submit">
    <button type="submit" class="cm-btn cm-btn--primary cm-field__control">
      Add rule
    </button>
  </div>

  <p class="op-add__preview" id="rulePreview"></p>
</form>
```

- [ ] **Step 2: Replace the form's CSS**

In `src/options/options.css`, delete the whole `.op-add`, `.op-add__domain`, `.op-add__currency`, `.op-add__submit` block — **including both `22px` values** — and replace with:

```css
.op-add {
  margin-top: var(--cm-space-7);
  padding: var(--cm-space-6);
  border: 1px solid var(--cm-border);
  border-radius: var(--cm-radius-md);
  background-color: var(--cm-surface-2);
  grid-template-rows: [labels] auto [controls] auto [messages] auto [preview] auto;
  grid-template-columns: minmax(200px, 1fr) minmax(220px, 1fr) auto;
}

/* Pins each field's parts to one column. Inherits through display: contents. */
.op-add__domain { --cm-col: 1; }
.op-add__currency { --cm-col: 2; }
.op-add__submit { --cm-col: 3; }

.op-add__preview {
  grid-row: preview;
  grid-column: 1 / -1;
  margin: 0;
  color: var(--cm-text-muted);
  font-size: var(--cm-fs-2);
}

.op-add__preview:empty {
  display: none;
}

@media (max-width: 620px) {
  .op-add {
    grid-template-columns: 1fr;
  }

  .op-add__domain,
  .op-add__currency,
  .op-add__submit {
    --cm-col: 1;
  }
}
```

The narrow-width rule matters: with all fields in column 1 the grid would stack their parts into the same three rows and overlap. Change the row template for that case by letting each field flow into its own implicit rows — set `grid-template-rows: none` and remove the `grid-row` pinning:

```css
@media (max-width: 620px) {
  .op-add {
    display: flex;
    flex-direction: column;
    gap: var(--cm-space-5);
  }

  .op-add > .cm-field {
    display: block;
  }
}
```

Use this flex fallback rather than fighting the grid — below 620px there is one column, so there is nothing to align.

- [ ] **Step 3: Restore `labelledBy` on the rule picker**

In `src/options/options.js:448`, add `labelledBy: 'ruleCurrencyLabel'` to the `ruleCurrencyCombo` options (deferred from Task 5, now that the label exists).

- [ ] **Step 4: Verify**

Run: `npm run lint && npm test && npm run build:dev && npm run build`.
Run: `grep -n "22px" src/options/options.css` — expected no output.
Run: `grep -n 'style="' src/options/options.html` — expected no output.

Load unpacked and open `options.html#rules`:
- "Domain" and "Currency for this site" labels sit on the same baseline.
- The input, the combobox and the "Add rule" button all sit on the same line, all the same height.
- Submit with an empty domain: the error appears **below** the input and nothing above it moves.
- Narrow the window below 620px: fields stack cleanly.
- Zoom to 200%: no overlap.

- [ ] **Step 5: Commit**

```bash
git add src/options/options.html src/options/options.css src/options/options.js
git commit -m "fix: align the add-rule form with the field grid, deleting both magic offsets"
```

---

### Task 7: Cut the duplicated prose

**Files:**
- Modify: `src/options/options.html` (the `#rules` section)
- Modify: `src/options/options.js` (`renderRules`)

- [ ] **Step 1: Fold the notice into the empty state**

In `src/options/options.html`, delete the standalone `<p class="cm-notice" data-tone="info">` block from the `#rules` section, and rewrite the empty state:

```html
<p class="cm-empty" id="rulesEmpty">
  No site rules yet. The quickest way to add one: open the site, then click the
  CurrencyMan toolbar icon — the popup offers a rule for that domain in one click.
</p>
```

The shared-symbol sentence is gone; it now lives in `#ruleCurrencyHint` from Task 6, where it is read at the moment it applies.

- [ ] **Step 2: Verify**

Run: `npm run lint && npm test && npm run build:dev`.

Load unpacked. With no rules: one dashed block carrying the toolbar tip, with a proper gap above it. Add a rule: the block disappears entirely and no green notice remains.

- [ ] **Step 3: Commit**

```bash
git add src/options/options.html src/options/options.js
git commit -m "refactor: stop the rules section repeating itself"
```

---

### Task 8: Wire the rule preview

**Files:**
- Modify: `src/options/options.js`

**Interfaces:**
- Consumes: `buildRulePreview`, `PREVIEW_AMOUNT` from Task 2; `resolveCurrencyCode`, `getDomainMappingChoices` from `src/lib/currencies.mjs`; `normalizeDomain` from `src/lib/domains.mjs`; the existing `getRate` background message.
- Produces: nothing consumed later.

- [ ] **Step 1: Add a rate helper**

```js
/**
 * The rate for a preview, or null when it cannot be had cheaply.
 *
 * Every row converts into the one target currency, and getCachedRate does
 * inverse lookups, so a single cached table for the target answers all of
 * them — normally zero network. A failure degrades the preview rather than
 * surfacing an error: nobody asked for a rate, they asked for a rule.
 */
async function previewRate(code) {
  try {
    const response = await browserAPI.runtime.sendMessage({
      action: 'getRate',
      from: code,
      to: settings.targetCurrency
    });
    return response && response.success ? response.rate : null;
  } catch {
    return null;
  }
}
```

- [ ] **Step 2: Render the live preview in the form**

```js
const SYMBOL_BY_CODE = new Map(MAPPING_CHOICES.map(choice => [choice.code, choice.symbol]));

const refreshRulePreview = debounce(async () => {
  const node = need('rulePreview');
  const result = normalizeDomain(need('domainInput').value);
  const code = ruleCurrencyCombo.getValue();

  if (!result.ok || !code) {
    node.textContent = '';
    return;
  }

  const symbol = SYMBOL_BY_CODE.get(code) || code;
  const view = buildRulePreview({
    domain: result.domain,
    code,
    symbol,
    // What the symbol means with no rule in play — by definition the thing
    // this rule overrides.
    defaultCode: resolveCurrencyCode(symbol),
    target: settings.targetCurrency,
    rate: await previewRate(code)
  });

  node.textContent = view.full;
}, 250);
```

Import `debounce` from `../ui/dom.js` (already exported).

Call `refreshRulePreview()` from the `domainInput` `input` handler, from the `ruleCurrencyCombo` `onChange`, and once at the end of `init()`.

- [ ] **Step 3: Add the compact preview to each saved rule row**

In `buildRuleRow(domain, code)`, after the combobox is created, append a muted line and fill it asynchronously:

```js
  const preview = el('p', { class: 'op-rule__preview' });
  row.append(preview);

  const symbol = SYMBOL_BY_CODE.get(code) || code;
  previewRate(code).then(rate => {
    if (!preview.isConnected) {
      return;
    }
    preview.textContent = buildRulePreview({
      domain, code, symbol,
      defaultCode: resolveCurrencyCode(symbol),
      target: settings.targetCurrency,
      rate
    }).compact;
  });
```

Add to `src/options/options.css`:

```css
.op-rule__preview {
  flex-basis: 100%;
  margin: 0;
  color: var(--cm-text-subtle);
  font-size: var(--cm-fs-2);
  font-variant-numeric: tabular-nums;
}

.op-rule__preview:empty {
  display: none;
}
```

- [ ] **Step 4: Verify**

Run: `npm run lint && npm test && npm run build:dev`.

Load unpacked, open `options.html#rules`:
- Type `amazon.ca`, pick Canadian Dollar: the preview reads `On amazon.ca, $19.99 reads as CAD 19.99 → …(instead of USD)`.
- Pick Swedish Krona: the symbol becomes `kr`.
- Pick Egyptian Pound: `£`, and "instead of GBP".
- Add the rule: the saved row shows the compact form.
- Go offline in DevTools and clear `rates` from storage: previews fall back to the "will mean Canadian Dollar instead of US Dollar" wording, with no error and no `NaN`.
- Add ~20 rules and confirm the page does not stall.

- [ ] **Step 5: Commit**

```bash
git add src/options/options.js src/options/options.css
git commit -m "feat: preview what a site rule actually does"
```

---

### Task 9: Theme setting and the Appearance section

**Files:**
- Modify: `src/utils/settings.js` (add `theme` to `DEFAULTS`)
- Create: `src/ui/theme-apply.js`
- Modify: `src/options/options.html`, `src/options/options.js`
- Modify: `src/popup/popup.js`, `src/welcome/welcome.js`

**Interfaces:**
- Consumes: `resolveTheme`, `THEME_SETTINGS` from Task 1; `[data-theme]` blocks from Task 3.
- Produces: `applyTheme(setting, root)` and `watchTheme(getSetting, root)` from `src/ui/theme-apply.js`. `watchTheme` returns an unsubscribe function.

- [ ] **Step 1: Add the setting**

In `src/utils/settings.js`, add `theme: 'system'` to `DEFAULTS`, with a comment noting it is additive so an upgrade is a no-op. Do **not** add it to `DEFAULT_SETTINGS` in `background.js`.

- [ ] **Step 2: Create the applier**

Create `src/ui/theme-apply.js`:

```js
/**
 * Puts the resolved theme on an element as `data-theme`.
 *
 * Not in src/lib/ because it touches matchMedia and the DOM; the decision
 * itself is pure and lives in src/lib/theme.mjs.
 */

import { resolveTheme } from '../lib/theme.mjs';

function prefersDark() {
  return typeof matchMedia === 'function' &&
    matchMedia('(prefers-color-scheme: dark)').matches;
}

/** @param {HTMLElement} root Usually document.documentElement. */
export function applyTheme(setting, root = document.documentElement) {
  root.dataset.theme = resolveTheme(setting, prefersDark());
}

/**
 * Keep `root` in step with the OS while the setting is 'system'.
 * @param {() => string} getSetting Read the current setting on demand.
 * @returns {() => void} Unsubscribe.
 */
export function watchTheme(getSetting, root = document.documentElement) {
  if (typeof matchMedia !== 'function') {
    return () => {};
  }

  const query = matchMedia('(prefers-color-scheme: dark)');
  const listener = () => applyTheme(getSetting(), root);

  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}
```

- [ ] **Step 3: Apply it on all three pages**

In each of `options.js`, `popup.js` and `welcome.js`, immediately after `settings = await readSettings()`:

```js
  applyTheme(settings.theme);
  watchTheme(() => settings.theme);
```

In `options.js`, also call `applyTheme` from the theme control's `change` handler, and from the `onSettingsChanged` callback so a change made elsewhere is reflected.

- [ ] **Step 4: Add the Appearance section**

In `src/options/options.html`, add a nav entry `<li><a href="#appearance">Appearance</a></li>` after "When the card appears", and the section after `#behaviour`:

```html
<section class="op-section" id="appearance" tabindex="-1">
  <h2>Appearance</h2>
  <p class="cm-muted">
    Applies to this page, the toolbar popup and the card shown on webpages.
  </p>

  <div class="cm-field op-theme">
    <label class="cm-field__label" for="themeSelect">Theme</label>
    <select id="themeSelect" class="cm-input cm-field__control">
      <option value="system">Match my system</option>
      <option value="light">Always light</option>
      <option value="dark">Always dark</option>
    </select>
  </div>
</section>
```

CSS: `.op-theme { max-width: 240px; margin-top: var(--cm-space-6); }`

Wire it in `options.js`: set `themeSelect.value = settings.theme` in `init()`, and on `change` set `settings.theme`, `write({ theme: value })` and `applyTheme(value)`.

- [ ] **Step 5: Verify and commit**

Run: `npm run lint && npm test && npm run build:dev && npm run build`.

Load unpacked. Force light on a dark OS and dark on a light OS; check the options page, the popup and the welcome page. Reload with dark forced — there must be no white flash. With `system` selected, change the OS theme and confirm open pages follow live.

```bash
git add src/utils/settings.js src/ui/theme-apply.js src/options/options.html src/options/options.css src/options/options.js src/popup/popup.js src/welcome/welcome.js
git commit -m "feat: let the user force light or dark instead of following the OS"
```

---

### Task 10: Carry the theme into the injected card

**Files:**
- Modify: `src/content/card.js`
- Modify: `src/content/content.js`

**Interfaces:**
- Consumes: `resolveTheme` from Task 1.
- Produces: `card.setTheme(effectiveTheme)` on the object returned by `createCard`.

- [ ] **Step 1: Expose `setTheme` on the card**

In `src/content/card.js`, add before the return:

```js
  /**
   * The attribute goes on `.cm-card`, inside the shadow root — never on the
   * host. The host deliberately carries no class, id or attribute for a page
   * selector to hook, and tokens.css keys its overrides off a bare
   * [data-theme] selector precisely so this works.
   */
  function setTheme(effectiveTheme) {
    card.dataset.theme = effectiveTheme;
  }
```

Add `setTheme` to the returned object.

- [ ] **Step 2: Drive it from the content script**

In `src/content/content.js`:

```js
import { resolveTheme } from '../lib/theme.mjs';

function effectiveTheme() {
  const prefersDark = typeof matchMedia === 'function' &&
    matchMedia('(prefers-color-scheme: dark)').matches;
  return resolveTheme(settings.theme, prefersDark);
}
```

Call `card.setTheme(effectiveTheme())` immediately after `createCard(...)` in `showCard`. In the `storage.onChanged` handler, after `applyChanges`, add `if (active) { active.card.setTheme(effectiveTheme()); }`.

Register an OS listener once in `init()`:

```js
  if (typeof matchMedia === 'function') {
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (active) {
        active.card.setTheme(effectiveTheme());
      }
    });
  }
```

- [ ] **Step 3: Remove the now-redundant inline colour-scheme**

`HOST_STYLE` in `card.js` sets `['color-scheme', 'light dark']`. Leave it — it is the correct default before `setTheme` runs, and `[data-theme]` in tokens.css overrides `color-scheme` on `.cm-card` where the native `<select>` actually lives.

- [ ] **Step 4: Verify and commit**

Run: `npm run lint && npm test && npm run build:dev && npm run build`.

Load unpacked. Force dark, then select a price on a **light** webpage: the card must be dark. Force light on a dark OS and repeat. With the card open, change the OS theme while set to `system` and confirm it re-themes without reselecting. Re-run `test/manual/positioning.html` section 6 to confirm the hostile-CSS isolation still holds.

```bash
git add src/content/card.js src/content/content.js
git commit -m "feat: apply the theme setting to the injected card"
```

---

### Task 11: Reset to defaults

**Files:**
- Modify: `src/utils/settings.js`
- Modify: `src/options/options.html`, `src/options/options.js`

**Interfaces:**
- Consumes: `DEFAULTS`, `readSettings`, `saveSettings`; the existing toaster's `{action, onAction}` support.
- Produces: `RESETTABLE_KEYS` from `src/utils/settings.js`.

- [ ] **Step 1: Define what resets**

In `src/utils/settings.js`:

```js
/**
 * Keys "Reset all settings" restores.
 *
 * Onboarding flags are excluded deliberately: clearing them would show a
 * first-run banner to someone who is plainly not a first-run user. The rate
 * cache is not a setting and has its own "Clear cached rates" button.
 */
export const RESETTABLE_KEYS = KEYS.filter(
  key => key !== 'onboardingShownAt' && key !== 'onboardingCompletedAt'
);
```

- [ ] **Step 2: Add the button**

In the About section of `src/options/options.html`, inside `.op-about__actions`:

```html
<button type="button" class="cm-btn cm-btn--danger" id="resetButton">
  Reset all settings
</button>
```

- [ ] **Step 3: Wire it with undo**

In `src/options/options.js`:

```js
need('resetButton').addEventListener('click', async () => {
  // Snapshot first, then reset, then offer undo — the same pattern as deleting
  // a rule. Reversible beats a confirmation dialog, and this page has no modals.
  const previous = {};
  for (const key of RESETTABLE_KEYS) {
    previous[key] = settings[key];
  }

  const defaults = {};
  for (const key of RESETTABLE_KEYS) {
    defaults[key] = DEFAULTS[key];
  }

  await write(defaults);
  settings = await readSettings();
  await rerenderEverything();

  toaster.show('All settings reset', {
    action: 'Undo',
    onAction: async () => {
      await write(previous);
      settings = await readSettings();
      await rerenderEverything();
      toaster.show('Settings restored');
    }
  });
});
```

Extract the existing render calls in `init()` into one `rerenderEverything()` so both paths reuse it:

```js
async function rerenderEverything() {
  applyTheme(settings.theme);
  need('themeSelect').value = settings.theme;
  renderTarget();
  renderRules();
  renderBehaviour();
  await renderRates();
}
```

`targetCombo.setValue(settings.targetCurrency)` already happens inside `renderTarget`.

- [ ] **Step 4: Verify and commit**

Run: `npm run lint && npm test && npm run build:dev`.

Load unpacked: add two rules, force dark, set trigger to hotkey, change target currency. Click Reset — everything returns to defaults and the page re-renders. Click Undo — rules, theme, trigger and target all come back. Confirm cached rates survive both, and the popup's first-run banner does not reappear.

```bash
git add src/utils/settings.js src/options/options.html src/options/options.js
git commit -m "feat: reset settings to defaults, with undo"
```

---

### Task 12: Documentation and the manual checklist

**Files:**
- Modify: `test/manual/positioning.html`
- Modify: `docs/dev.md`, `src/README.md`

- [ ] **Step 1: Add manual sections**

Append two sections to `test/manual/positioning.html` (renumbering the CSP section last, as the existing file does):

- **Field alignment** — open `options.html#rules`; labels share a baseline; input, combobox and button share a line and a height; submitting an empty domain puts the error below the input without moving anything above it; below 620px the fields stack.
- **Theme** — force light on a dark OS and dark on a light OS; check popup, options, welcome **and** a card on this page; reload with dark forced and confirm no white flash; with `system`, change the OS theme and confirm an open card re-themes.

- [ ] **Step 2: Update the docs**

In `src/README.md`, under `ui/`, document `.cm-form-row`/`.cm-field` and note that `combobox.js` no longer renders labels. Add `theme-apply.js`. Under `lib/`, add `theme.mjs` and `rule-preview.mjs`.

In `docs/dev.md`:
- Options page section: describe the field grid and why it replaced computed offsets.
- A short **Theming** subsection: the two-layer palette, why the media query has to stay (MV3 forbids inline scripts, so JS cannot beat first paint), and that the override selector is a bare `[data-theme]` so one rule serves both `<html>` and `.cm-card`.
- Settings table: add `theme`.

- [ ] **Step 3: Final verification**

```bash
npm run lint
npm test                                  # expected 320 passing
npm run build:dev && npm run build
grep -rnE '#[0-9a-fA-F]{3,8}' src/ui/base.css src/*/*.css   # no output
grep -rn "labelVisible\|22px" src/                          # no output
grep -n 'style="' src/*/*.html                              # no output
```

- [ ] **Step 4: Commit**

```bash
git add test/manual/positioning.html docs/dev.md src/README.md
git commit -m "docs: document the field grid, theming and the new manual checks"
```

---

## Self-Review

**Spec coverage.** §1 alignment → Tasks 3, 4, 5, 6. §2 rules section → Tasks 7 (prose), 8 (preview), 2 (wording module). §3 theme → Tasks 1, 3, 9, 10. §4 reset → Task 11. Sequencing note ("§1 first") → Tasks 3–6 precede 7–11. Risk 2 (mapping drift) → the `tokens.test.mjs` parity test in Task 3. Risk 3 (six call sites) → Task 5 Step 4 grep. Risk 4 (preview cost) → Task 8 Step 4 twenty-rule check. Risk 1 (`display: contents` on Chrome 88) is a manual accessibility-inspector check, called out in Task 6 Step 4. No gaps.

**Placeholder scan.** No TBD/TODO. Every code step carries real code. The one deliberate ellipsis is in Task 3's `tokens.css` sketch, where the instruction is explicitly to transcribe values that already exist in the file, with rules given for the three cases that need judgement.

**Type consistency.** `resolveTheme(setting, prefersDark)` is defined in Task 1 and used with that signature in Tasks 9 and 10. `buildRulePreview` returns `{full, compact, hasAmount}` in Task 2 and only `.full`/`.compact` are read in Task 8. `applyTheme(setting, root)` / `watchTheme(getSetting, root)` are defined in Task 9 and used there and in Task 11's `rerenderEverything`. `card.setTheme(effectiveTheme)` is defined in Task 10 and called only there. `RESETTABLE_KEYS` is defined in Task 11 Step 1 and used in Step 3. `--cm-col`, `--cm-control-h` and `--cm-measure` are introduced in Tasks 3–4 before Task 6 consumes them.

**One correction made during review.** Task 6's original narrow-width rule collapsed the grid to a single column, which would have stacked every field's parts into the same three rows and overlapped them. It now switches to flex below 620px, where there is nothing to align.
