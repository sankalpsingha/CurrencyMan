# CurrencyMan Source Code

Source for the CurrencyMan browser extension (Chrome and Firefox).

## Layout

### `lib/` — pure logic

No DOM access and no browser APIs, so the unit tests import these directly.

- **currencies.mjs** — Currency table, symbol lookup, locale mapping and the
  target-currency set. `SYMBOL_TO_CODES` maps an uppercased symbol to every
  currency that uses it, which is what lets an ambiguous symbol (`$`, `¥`, `kr`)
  be resolved against a domain mapping. `filterCurrencies` is the ranked search
  behind every currency picker — the pickers themselves hold no matching logic.
- **currency-names.mjs** — Code to English name for all 166 target currencies.
  Data only, so `currencies.mjs` can import it without a cycle.
- **parser.mjs** — `parseCurrencyFromText` and `normalizeAndParseFloat`. All
  patterns are built once at module load.
- **format.mjs** — `formatAmount`, which falls back to a symbol-prefixed decimal
  for codes `Intl` rejects, such as `DOGE` and `USDT`.
- **rates.mjs** — Rate fetching and the 24-hour cache. Storage is injected so it
  can be tested without a browser.
- **domains.mjs** — Domain normalisation, the walk-up matcher shared by site
  rules and the per-site off switch, and the TLD currency guess.
- **position.mjs** — `computePopupPosition`, the placement maths for the
  injected card. Pure, so viewport-edge and flip-above behaviour is a table of
  test cases rather than something you drag a window to check.
- **conversion-view.mjs** — Every user-visible string on the injected card,
  including the sentence read to screen readers.
- **trigger.mjs** — When the card should appear (always, modifier key, hotkey).
- **time.mjs** — `relativeTime` and `describeAge`.
- **theme.mjs** — `resolveTheme(setting, prefersDark)`. The OS preference is
  passed in rather than read, so one function serves the pages and the content
  script and stays testable.
- **rule-preview.mjs** — The wording for "this is what the rule does",
  including the fallback used when no rate is available.

### `background/` — service worker

**background.js** owns every network request. Content scripts ask for
conversions over runtime messaging, because a cross-origin fetch made from a
content script is subject to the host page's content security policy and fails
on sites that restrict `connect-src`.

### `content/` — content script

- **content.js** — orchestration only: triggering, settings, messaging and the
  single-instance card lifecycle.
- **card.js** — builds the card inside an open shadow root and renders its
  loading, result and error states. The host element's geometry is the only
  thing set inline, with `!important`, because outer-tree author rules beat
  `:host` rules regardless of specificity.
- **card.css** — card styles. Never copied to the build output; imported as a
  string and adopted into the shadow root together with `ui/tokens.css`.
- **styles.js** — turns that CSS string into a `CSSStyleSheet`, with a `<style>`
  fallback. `adoptedStyleSheets` is preferred because CSSOM is not subject to a
  host page's `style-src` policy.
- **classnames.js** — the one JS-side source for the card's class names.
- **selection.js** — normalises `getSelection()`, including text inside
  `<input>`/`<textarea>` and multi-range selections.

### `ui/` — shared across all three extension pages

- **tokens.css** — every colour, space, type and motion value, declared on
  `:root, :host` so the same file serves both the pages (`<link>`) and the
  injected card (imported as a string). No other stylesheet may contain raw hex.
  Two layers: a `--cm-light-*` / `--cm-dark-*` palette where each value appears
  once, and semantic tokens mapped onto it in three blocks (OS default, forced
  dark, forced light). `test/unit/tokens.test.mjs` guards the three against
  drift.
- **base.css** — reset plus the shared component classes, including the
  `.cm-form-row` / `.cm-field` grid. Fields are `display: contents`, so their
  label, control and messages land in three named rows and align by
  construction rather than by computed offsets.
- **theme-apply.js** — writes the resolved theme as `data-theme`.
- **combobox.js** — the ARIA 1.2 currency picker. DOM focus never leaves the
  text input; the active option is communicated by `aria-activedescendant`. It
  renders the control and nothing else: a page wanting a visible label renders
  its own and passes `labelledBy`. Rendering one internally put a box inside a
  container the page had already sized for one, which is how the options page
  ended up with its currency picker a full row too low.
- **toast.js**, **dom.js**, **version.js**.

### `popup/` — toolbar UI

A converter first: amount, from/to pickers, live result, rate line and
freshness. Settings live on the options page, except the one-click site rule for
the current tab — which can only live here, because `tabs.query` from a
full-page options tab returns that tab rather than the page underneath.

### `options/` — full settings page

Target currency, site rules, trigger behaviour, cached rates, help and about.
Registered through `options_ui` with `open_in_tab`.

### `welcome/` — first-run tour

Opened once from `runtime.onInstalled`. Its demo imports the real
`content/card.js` rather than mocking one up, so there is nothing to keep in
sync.

### `manifests/`

**common.json** plus **chrome.json** / **firefox.json** overlays. The build
merges them and injects `version` from `package.json`.

### `utils/`

- **browser-polyfill.js** — a promise-based facade over the Chrome callback
  APIs; Firefox's `browser` namespace is used directly. `getURL` and
  `getManifest` are synchronous and deliberately not promisified.
- **settings.js** — the one place that reads, writes and subscribes to settings.
  Every surface uses it, which is what keeps the popup, the options page and the
  content script from drifting apart while all three are open.

## Development

1. Edit the relevant files
2. `npm run build:dev` for unminified builds with source maps
3. Load `dist-dev-chrome` unpacked in Chrome, or `dist-dev-firefox` in Firefox
4. `npm run lint && npm test` before committing

See [`docs/dev.md`](../docs/dev.md) for architecture detail.
