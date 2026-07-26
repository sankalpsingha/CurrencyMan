# Settings page: alignment system, rule previews, theme override

Status: approved, not yet implemented
Date: 2026-07-26

## Context

The options page shipped in the v1.4 UI refactor. Two placement defects are
visible on the "Site currency rules" section, and both share a cause: the
layout aligns controls by hand-padding around labels rather than letting a
shared structure align them.

**The currency picker is offset by roughly a full row.** `.op-add__currency`
carries `padding-top: 22px`, written to compensate for a combobox with no
label. But `options.js` constructs that combobox with `labelVisible: true`, and
`createCombobox` renders the label *inside* the container it was handed. The
field gets both offsets, so "Currency for this site" sits ~40px below "Domain"
beside it.

**Every label-compensating offset is 1.4px short.** `.cm-field__label` computes
to 23.4px (12px × 1.45 line-height, plus a 6px margin), not the `22px`
hardcoded in two places.

**The empty state has no top margin and no measure.** `.cm-empty` declares
neither, and the `<ul>` that would otherwise supply the gap is `display: none`
when empty — so the dashed box is welded to the green info notice above it. It
is also full-bleed while the description and notice are capped at `62ch`,
putting centred text on ~110-character lines.

Three further problems fall out of the same root cause: `.cm-btn` (34px),
`.cm-btn--icon` (32px) and `.cm-input`/`.cm-combo__input` (38px) collide in
single rows; and `.cm-field__error:empty { display: none }` means a validation
message shifts its neighbours when it appears.

Correcting the numbers would work today and break the next time a type token
moves. This spec replaces the compensation with structure, and takes the
opportunity to address three things the page cannot currently do.

## Goals

1. Controls align by construction, with no computed offsets anywhere.
2. The rules section stops repeating itself, and proves that a rule works.
3. The user can force light or dark instead of following the OS.
4. The user can reset settings to defaults.

## Non-goals

Explicitly considered and dropped: export/import of settings, rebinding the
fixed Alt+Shift+C hotkey, reordering the rules section so the form leads, and a
segmented pill control for the theme choice. The rules section keeps its
current block order — description, notice, list, form.

---

## 1. Alignment system

### The `.cm-field` contract

Every labelled control becomes three siblings under a wrapper:

```html
<div class="cm-field op-add__domain">
  <label class="cm-field__label" for="domainInput">Domain</label>
  <input id="domainInput" class="cm-input cm-field__control" />
  <p class="cm-field__hint">…</p>
  <p class="cm-field__error" role="alert"></p>
</div>
```

`--cm-col` is assigned per field **in the stylesheet**, keyed off the existing
layout classes (`.op-add__domain { --cm-col: 1 }` and so on), never as an inline
`style` attribute — the refactor established a no-inline-styles rule for shipped
HTML and greps for it as a quality gate.

The wrapper is `display: contents`, so those parts become grid items of the row
containing them.

### The `.cm-form-row` grid

```css
.cm-form-row {
  display: grid;
  grid-template-rows: [labels] auto [controls] auto [messages] auto;
  align-items: end;
  gap: var(--cm-space-3) var(--cm-space-5);
}

.cm-form-row > .cm-field { display: contents; }

.cm-form-row .cm-field__label   { grid-row: labels;   grid-column: var(--cm-col); }
.cm-form-row .cm-field__control { grid-row: controls; grid-column: var(--cm-col); }
.cm-form-row .cm-field__hint,
.cm-form-row .cm-field__error   { grid-row: messages; grid-column: var(--cm-col); }
```

`--cm-col` is set on each `.cm-field` and inherits through `display: contents`,
pinning a field's parts to one column. Forms that need an extra full-width row —
the add form's preview, below — extend the template rather than relying on
implicit rows:

```css
.op-add {
  grid-template-rows: [labels] auto [controls] auto [messages] auto [preview] auto;
  grid-template-columns: minmax(200px, 1fr) minmax(220px, 1fr) auto;
}
.op-add__domain   { --cm-col: 1; }
.op-add__currency { --cm-col: 2; }
.op-add__submit   { --cm-col: 3; }
.op-add__preview  { grid-row: preview; grid-column: 1 / -1; }
```

Three properties follow, and they are the point of the change:

- Controls align because they share a grid row, not because anyone computed a
  label's height. Both `22px` values are **deleted, not corrected**.
- A label wrapping to two lines grows the `labels` row for the whole form.
  Controls do not move.
- An error appearing grows the `messages` row, which is *below* the controls.
  **The validation layout shift disappears with no reserved space** — the grid
  handles it as a side effect.

### One control height

A `--cm-control-h: 38px` token in `tokens.css` replaces the 34/32/38px spread
across `.cm-btn`, `.cm-btn--icon`, `.cm-input` and `.cm-combo__input`.
`.cm-btn--icon` keeps its square aspect at the new size.

The injected card's own controls (`.cm-button`, `.cm-select`, `.cm-close` in
`card.css`) are **not** changed. That surface is deliberately denser.

### Shared measure

A `--cm-measure: 62ch` token, applied to the section description, `.cm-notice`
and `.cm-empty`. `.cm-empty` also gains `margin-top: var(--cm-space-6)`, the
missing gap.

### The combobox interface change

`createCombobox` stops rendering a label. This is what removes the failure
mode: the component can no longer inject a box the page's layout did not
account for.

| Option | Change |
|---|---|
| `labelVisible` | **Removed.** |
| `id` | **New.** The input's id, so a page `<label for>` can target it. Falls back to the generated uid. |
| `labelledBy` | **New.** Id of a visible label. When present the input gets `aria-labelledby` and no `aria-label`. |
| `label` | Retained. Always the listbox's accessible name; also the input's `aria-label` when `labelledBy` is absent. |

Call sites to update: `options.js` (target picker, rule picker, per-row
pickers), `popup.js` (from, to, site-rule picker), `welcome.js` (target
picker). Only the rule-picker call sites pass `labelledBy`; the rest already
rely on `aria-label` and are unaffected beyond the removed option.

---

## 2. Rules section

### Cutting the duplication

Block order is unchanged. Content moves:

- **The green info notice** ("open that page and click the toolbar icon") folds
  into the empty state. The tip is useful only when you have no rules; once you
  have some it is permanent noise. When rules exist, neither block renders.
- **The empty state** drops "Only currencies that share a symbol can be
  selected, because those are the only ones a rule can change." That is a
  constraint on the picker, so it becomes the currency field's hint, read at
  the moment it applies.
- **The section description** is unchanged.

Hint and error are two elements, not one with a swapped tone: the hint is
always present, the error is empty with `role="alert"` until it fires, and JS
hides the hint while an error shows. A single element carrying `role="alert"`
would announce the hint on page load.

### The preview

The add form uses its `[preview]` row (declared above), spanning all columns and
updating live as the domain and currency change:

> On **amazon.ca**, `$19.99` reads as **CAD** 19.99 → **₹1,240** *(instead of USD)*

- The symbol is not hardcoded. `getDomainMappingChoices()` already returns
  `{code, symbol, name}`, so a `kr` rule previews with `kr` and a `£` rule with
  `£`.
- "instead of USD" comes from `resolveCurrencyCode(symbol)` called with no
  preference — by definition the default the rule overrides.
- `19.99` is a fixed illustrative amount.
- Debounced. Falls back to the no-amount form — "On amazon.ca, `$` will mean
  Canadian Dollar instead of US Dollar" — when no rate is available.

Each saved rule row carries a compact version (`$19.99 → ₹1,240`), muted, under
the domain.

Previews resolve through the existing `getRate` message. Because every row
converts *into* the single target currency, and `getCachedRate` already does
inverse lookups, one cached table for the target answers every row — normally
zero network.

### New pure module

`src/lib/rule-preview.mjs`, following the existing `conversion-view.mjs`
pattern: takes `{domain, code, symbol, defaultCode, target, rate}` and returns
the full and compact strings. Pure, so the wording is unit-tested.

---

## 3. Theme override

### The setting

`theme: 'system' | 'light' | 'dark'`, default `'system'`, added to `DEFAULTS` in
`src/utils/settings.js`. Additive with an in-code default, so an upgrade is a
no-op.

### Token restructure

MV3's CSP forbids inline scripts, so JS cannot set a theme before first paint.
The `prefers-color-scheme` media query must therefore remain the pre-JS
default, or dark-mode users get a white flash on every page load. This rules
out the tidiest approach — resolve in JS, emit one explicit attribute, drop the
media query.

`tokens.css` becomes two-layer:

1. Every hex is declared exactly once as `--cm-light-*` / `--cm-dark-*`.
2. Semantic tokens are *mapped* to one set or the other in three blocks: the
   media query (OS default), `[data-theme="dark"]`, and `[data-theme="light"]`.

Verbose in mappings, but no colour value is written twice — the property that
matters, and the one the pre-refactor `popup.css` failed.

### Reaching the injected card

The override selector is a bare `[data-theme="…"]`, not
`:host([data-theme=…])`. One rule then serves both worlds:

- On the pages, the attribute goes on `<html>`.
- In the card, it goes on the `.cm-card` element **inside** the shadow root —
  not the host. This preserves the property that the shadow host carries no
  class, id or attribute a hostile page could hook.

The same rule sets `color-scheme`, so the card's native `<select>` renders in
the matching scheme.

Ownership is split so neither module reaches into the other: `card.js` exposes
`setTheme(effectiveTheme)`, which sets the attribute on its own `.cm-card`;
`content.js` owns the setting, resolves `system` through `matchMedia`, and calls
it — re-applying on both `storage.onChanged` and `matchMedia` change, so
switching the OS theme updates already-open tabs.

`resolveTheme(setting, prefersDark)` goes in `src/lib/theme.mjs` — pure, and
therefore unit-tested.

### The control

A plain `<select>` styled with `.cm-input`, matching the modifier-key select
already on the page, in a new **Appearance** section placed after "When the
card appears" and added to the nav rail.

---

## 4. Reset to defaults

A button in the About section. No modal and no `confirm()`: it snapshots the
current settings, writes the defaults, and raises the existing toast with
**Undo** — the same pattern as deleting a rule, and reversible, which beats a
confirmation dialog.

Two deliberate exclusions:

- **The rate cache is untouched.** It is not a setting and already has its own
  "Clear cached rates" button.
- **Onboarding flags are preserved.** Resetting `onboardingShownAt` and
  `onboardingCompletedAt` would show a first-run banner to someone who is
  plainly not a first-run user.

---

## Sequencing

Section 1 is independently shippable and must land first: sections 2 and 3 both
consume the `.cm-field` contract and the combobox interface change. Sections 2,
3 and 4 are then independent of each other and can land in any order.

## Files

| File | Change |
|---|---|
| `src/ui/tokens.css` | Two-layer palette; `--cm-control-h`, `--cm-measure`; theme mapping blocks |
| `src/ui/base.css` | `.cm-form-row` grid, `.cm-field` contract, `.cm-field__hint`; unified control height; measure applied to `.cm-empty` and `.cm-notice` |
| `src/ui/combobox.js` | Drop `labelVisible`; add `id` and `labelledBy` |
| `src/options/options.html` | Field markup for the grid; Appearance section; nav entry; reset button; preview slots |
| `src/options/options.css` | `.op-add` becomes a `.cm-form-row`; delete both `22px` offsets |
| `src/options/options.js` | Preview wiring, theme control, reset with undo, combobox call sites |
| `src/popup/popup.js`, `src/welcome/welcome.js` | Combobox call sites; apply theme attribute |
| `src/content/content.js`, `src/content/card.js` | Apply and live-update `data-theme` on `.cm-card` |
| `src/utils/settings.js` | `theme` default; snapshot/restore helper for reset |
| `src/lib/theme.mjs`, `src/lib/rule-preview.mjs` | New pure modules |
| `test/unit/theme.test.mjs`, `test/unit/rule-preview.test.mjs` | New |
| `test/manual/positioning.html` | Alignment, theme and preview checks |
| `docs/dev.md`, `src/README.md` | Document the field contract, the theme mechanism and the combobox interface |

## Verification

Automated — must stay green, currently 305 passing:

```
npm run lint && npm test
npm run build:dev && npm run build
```

New unit coverage: `resolveTheme` across all three settings × both OS
preferences; `rule-preview` string assembly for `$`, `kr` and `£`, with and
without a rate, including the "instead of" default.

Manual, in Chrome and Firefox, both OS themes:

- **Alignment** — labels and controls line up in the add form; force a long
  label and confirm controls do not move; trigger a domain validation error and
  confirm nothing above it shifts; check rule rows for a single control height.
- **Theme** — force light on a dark OS and dark on a light OS; verify the
  popup, options, welcome page **and** a card injected into a live webpage;
  reload with dark forced and confirm no white flash; change the OS theme with
  `system` selected and confirm open tabs follow.
- **Reset** — settings return to defaults; Undo restores them; rules survive a
  reset→undo round trip; the onboarding banner does not reappear; cached rates
  are still present.
- **Preview** — matches the card's real output for `$`, `kr` and `£` rules;
  degrades to the no-amount line with the network off.
- **Regression** — `test/manual/positioning.html` section 6 (hostile host CSS)
  still passes, confirming the theme attribute did not weaken shadow isolation.

## Risks

1. **`display: contents` and accessibility.** Historically it removed elements
   from the accessibility tree in some browsers. Fixed in Chrome 89+ and
   Firefox 68+; the extension's floors are Chrome 88 and Firefox 109. Chrome 88
   is one version below the fix, and the affected elements are layout wrappers
   with no semantics of their own, so the exposure is a wrapper `<div>` — not a
   label, control or message. Acceptable; verify with the accessibility
   inspector during the manual pass.
2. **Theme mapping verbosity.** Three mapping blocks are easy to let drift out
   of sync. Mitigation: a unit test asserting that every `--cm-light-*` token
   has a `--cm-dark-*` counterpart and that all three blocks map the same key
   set.
3. **Combobox interface change touches six call sites.** A missed one loses a
   control's accessible name silently. Mitigation: the removed `labelVisible`
   option means a stale call site is visible in review rather than silently
   ignored.
4. **Preview cost with many rules.** Mitigated by the shared target table, but
   worth checking with ~20 rules that the page does not stall.
