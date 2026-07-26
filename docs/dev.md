# CurrencyMan — Technical Documentation

## Overview

CurrencyMan is a Manifest V3 browser extension for Chrome and Firefox. Selecting
text containing a currency amount shows a card with the value converted into the
user's preferred currency; the toolbar popup is a full converter in its own
right. It recognises roughly 75 currency symbols and codes, including several
cryptocurrencies, and the target currency can be any of the 166 the rate API
supports.

There are four UI surfaces: the injected card, the toolbar popup, a full-page
options screen, and a welcome page shown once on install. All four read one set
of design tokens from `src/ui/tokens.css`.

## Architecture

```
                       ┌──────────────────────────┐
   text selection ───► │ content script           │
                       │  content.js  (+ card.js) │
                       │   • selection handling   │
                       │   • card in a shadow root│
                       └───────────┬──────────────┘
                                   │ {action:'convertCurrency'}
   ┌──────────────┐                │
   │ popup.js     │ ───────────────┤ {action:'getRate'}
   │ options.js   │                │ {action:'refreshRates'}
   │ welcome.js   │                │
   └──────┬───────┘                ▼
          │            ┌──────────────────────────┐
          │            │ service worker           │
          │            │  background.js           │
          │            │   • the only fetch site  │
          │            │   • rate cache           │
          │            └───────────┬──────────────┘
          │                        │ fetch
          │ storage.local          ▼
          │               currency-api (jsDelivr,
          ▼               pages.dev fallback)
  ┌──────────────────────────────────────────────┐
  │ targetCurrency, domainMappings, theme,       │
  │ triggerMode, triggerModifier,                │
  │ disabledDomains, recentCurrencies, onboarding│
  └──────────────────────────────────────────────┘
```

Every surface reads and writes settings through `src/utils/settings.js`, and all
of them subscribe to `storage.onChanged` — so a rule added in the popup shows up
in an already-open options tab, and turning the extension off for a site quiets
every open tab on that host immediately.

Shared logic lives in `src/lib/` as pure ES modules with no DOM or browser-API
dependencies, which is what makes it directly unit-testable.

| Module | Responsibility |
|---|---|
| `lib/currencies.mjs` | Currency table, symbol → code resolution, locale mapping, target set, ranked search |
| `lib/currency-names.mjs` | Code → English name for all 166 target currencies |
| `lib/parser.mjs` | Extracting an amount and currency from selected text |
| `lib/format.mjs` | Rendering an amount for display |
| `lib/rates.mjs` | Fetching and caching exchange rates |
| `lib/domains.mjs` | Domain normalisation, walk-up matching, TLD currency guess |
| `lib/position.mjs` | Placement maths for the injected card |
| `lib/conversion-view.mjs` | Every user-visible string on the injected card |
| `lib/trigger.mjs` | Whether a selection or keypress should open the card |
| `lib/time.mjs` | Relative timestamps |
| `lib/theme.mjs` | Resolving 'system' against the OS preference |
| `lib/rule-preview.mjs` | Wording for the site-rule preview |
| `utils/browser-polyfill.js` | Promise-based facade over the Chrome callback APIs |
| `utils/settings.js` | Reading, writing and subscribing to settings (not pure — touches storage) |

Anything that *can* be pure goes into `lib/`. There is no DOM test harness and
adding one would mean a new dev dependency, so extracting logic into `lib/` is
the compensating control — `computePopupPosition` in particular turns the
card's viewport-edge behaviour into a table of test cases.

### Why the content script does not fetch

A cross-origin `fetch` issued from a content script is subject to the **host
page's** content security policy. On sites with a restrictive `connect-src`
(GitHub and many others) the request is blocked and conversion fails with no
useful error. All network access therefore happens in the service worker, and
the content script asks for results over runtime messaging.

## Component detail

### Manifests (`src/manifests/`)

`common.json` holds everything shared; `chrome.json` and `firefox.json` add the
background declaration and Firefox's `browser_specific_settings`. The build
merges `{...common, ...browserSpecific}` and injects `version` from
`package.json`, so the manifest version cannot drift from the package version.

The merge is shallow. A browser overlay that needs to change an array key
(`permissions`, `host_permissions`) must restate the whole array.

Permissions requested:

| Permission | Why |
|---|---|
| `storage` | Settings and the rate cache |
| `activeTab` | The popup's one-click site rule reads the active tab's URL |
| `host_permissions` | The two rate-API endpoints, nothing else |

Firefox treats MV3 `host_permissions` as optional and user-granted, so the first
conversion after install may require the user to approve access.

### Content script (`src/content/`)

Listens for `mouseup` (or Alt+Shift+C in hotkey mode), parses the selection, and
renders a card positioned against the selection's bounding rect.

- Exactly one card exists at a time. Its listeners — outside click, Escape,
  close button, scroll, resize, `visualViewport` — are all registered against a
  single `AbortController` and torn down together, so repeated selections cannot
  leak handlers.
- The card lives in an **open shadow root**. A bare `<div>` on `document.body`
  inherits and is targeted by host-page CSS: rules like
  `* { font-family: X !important }` or `div { all: unset }` used to reach
  straight into it. Shadow DOM blocks selectors but *not* inheritance, so
  `card.css` re-declares every inheritable typographic property on `.cm-card`.
- The one thing shadow DOM does not protect is the host element itself, and per
  CSS Scoping outer-tree author rules beat `:host` rules regardless of
  specificity. The host's geometry is therefore set inline with `!important`,
  and the host deliberately carries no class or id for a page selector to hook.
- Styles reach the shadow root through `adoptedStyleSheets`, falling back to a
  `<style>` element. CSSOM is not subject to a host page's `style-src` policy,
  whereas a `<style>` element's text is — so a site sending `style-src 'none'`
  would otherwise get an unstyled card.
- Positioning is `position: fixed` in viewport coordinates. The previous
  `absolute` + `scrollX/scrollY` maths ignored scrollable containers, inherited
  any offset from a positioned `<body>`, and had no viewport clamping at all —
  so a selection near the right edge or the bottom of the window produced a card
  that could not be read. `fixed`'s own failure mode (a transformed ancestor
  becoming the containing block) is handled by measuring where the host actually
  landed and correcting by the difference, rather than by sniffing ancestors.
- The card is built with `createElement` and `textContent`, never `innerHTML`.
  `CSSStyleSheet.replaceSync` and `style.textContent` are CSS sinks, not markup
  sinks; the invariant holds.
- Semantics are `role="group"` with a separate visually-hidden
  `role="status"` region, not `role="dialog"` — the card never takes focus by
  itself. The first `Tab` after it opens moves focus into it, but only while
  focus is still on the document body and only for ten seconds, so it never
  hijacks the page's tab order.

### Service worker (`src/background/background.js`)

Routes messages to handlers and owns the cache.

| Message | Payload | Response |
|---|---|---|
| `convertCurrency` | `fromCurrency`, `toCurrency`, `amount` | `{success, result, rate, staleSince}` |
| `getRate` | `from`, `to` | `{success, rate, staleSince, fetchedAt}` |
| `refreshRates` | `base` | `{success, fetchedAt}` |

`getRate` exists so the popup can fetch once per currency pair and then multiply
locally on every keystroke, rather than sending a message per character. The
popup could technically fetch for itself — an extension page is not subject to a
host CSP — but `cacheRates()` is a read-modify-write on a single storage key, so
a second writer racing the worker would silently drop a whole rate table.

`refreshRates` is deliberately not `prefetchRates`: the latter skips when the
cache is fresh, which is exactly wrong for a button labelled "Refresh".

Unhandled messages return `false`. Returning any truthy value — including a
promise — tells Chrome to hold the message port open and produces a "message
port closed before a response was received" error.

### Toolbar popup (`src/popup/`)

A converter first: an amount, two currency pickers, a live result, the rate and
its freshness. Writing `targetCurrency` triggers a prefetch in the worker, so
the first conversion afterwards is warm.

The "use this site's currency" affordance lives here and only here.
`tabs.query({active: true, currentWindow: true})` called from a full-page
options tab returns *that tab*, and reading any other tab's URL needs the broad
`tabs` permission — so the options page shows a pointer to the popup instead.

### Options page (`src/options/`)

Registered through `options_ui` with `open_in_tab`, which needs no permission.
Navigation is anchor links with an `IntersectionObserver`, not an ARIA tablist:
every section stays in the document, so `Ctrl+F` finds all of it and
`options.html#rules` is a real deep link.

Forms use the `.cm-form-row` grid from `ui/base.css`. Each field is
`display: contents`, so its label, control and messages become grid items of
three named rows — `labels`, `controls`, `messages` — and a `--cm-col` custom
property, inherited through `display: contents`, pins them to one column.

This replaced hand-computed offsets, and it is worth saying why. The previous
form padded the currency field down by a hardcoded `22px` to make room for a
label the combobox was rendering *itself*, so the field sat a full row low; the
same `22px` was also 1.4px short of the label's real height. Aligning by shared
grid rows means nothing compensates for anything. It also removes the
validation layout shift for free: an error grows the `messages` row, which is
below the controls, so nothing above it moves and no space has to be reserved.

## Theming

Three settings — `system`, `light`, `dark` — resolved by `lib/theme.mjs` and
written as `data-theme` by `ui/theme-apply.js`.

`tokens.css` is in two layers. Every colour appears exactly once as a
`--cm-light-*` / `--cm-dark-*` pair; the semantic tokens are then *mapped* onto
one layer in three blocks: a `prefers-color-scheme` media query,
`[data-theme="dark"]` and `[data-theme="light"]`.

The repetition is not an oversight. MV3 forbids inline scripts, so JavaScript
cannot set a theme before first paint — the media query has to remain the
pre-JS default, or a dark-mode user gets a white flash on every page load. That
rules out resolving once in JS and emitting a single attribute.
`test/unit/tokens.test.mjs` asserts all three blocks cover the same key set,
because a token omitted from one would silently stick to the wrong scheme.

The override selector is a bare `[data-theme="…"]` rather than
`:host([data-theme=…])`, so one rule serves both worlds: the attribute goes on
`<html>` for the extension pages, and on `.cm-card` **inside** the shadow root
for the injected card — never on the shadow host, which must stay free of
anything a hostile page could target. The same rule sets `color-scheme`, so the
card's native `<select>` matches.

### Welcome page (`src/welcome/`)

Opened once from `runtime.onInstalled`. The guard is a stored timestamp, not
just `details.reason === 'install'` — reloading an unpacked extension fires
`onInstalled` with reason `install` *every time*, so without it every
development rebuild would open a tab. An `update` marks onboarding complete so
existing users get neither the tour nor the popup's first-run banner.

Its demo imports the real `content/card.js`; the content script does not run on
extension pages, so the alternative was mocking the card up and keeping two
versions in step.

## Parsing

`parseCurrencyFromText(text, { preferredCurrency })` tries four patterns in
order, with the parenthesised accounting-negative forms first so `($10.99)`
is not read as positive:

1. `( SYMBOL|CODE NUMBER )` → negative
2. `( NUMBER SYMBOL|CODE )` → negative
3. `SYMBOL|CODE NUMBER`
4. `NUMBER SYMBOL|CODE`

Details that matter:

- **Symbols are matched longest-first**, so `A$`, `HK$` and `Mex$` win over a
  bare `$` at the same position.
- **Codes may not touch letters but may touch digits**, so `GBP50` and `50EUR`
  parse while `SOLD` is not read as `SOL`. A plain `\b` would get both wrong.
- **Symbol lookup is case-normalised.** Symbol keys are uppercased on both
  sides; comparing an uppercased input against the mixed-case table silently
  resolved `kr`, `Fr`, `Rp`, `Kč`, `Ft`, `Mex$` and others to USD.

### Ambiguous symbols

Some symbols belong to more than one currency:

| Symbol | Currencies |
|---|---|
| `$` | USD, ARS |
| `¥` | JPY, CNY |
| `kr` | SEK, NOK, DKK |

`SYMBOL_TO_CODES` keeps every candidate. When the user has a domain mapping and
the mapped currency is one of the candidates, it wins; otherwise the first
listed currency is used. This is what makes `¥` mean CNY on a Chinese site.

### Number formats

`normalizeAndParseFloat` disambiguates separators:

1. Both `.` and `,` present → the **last** one is the decimal separator.
2. One kind appearing more than once → all are grouping separators
   (`1.234.567` → 1234567).
3. One kind appearing once → grouping when followed by exactly three digits and
   preceded by a one-to-three digit group that is not `0`; decimal otherwise.
   So `1,000` is a thousand, `76,95` is 76.95, and `0.123` stays 0.123.

Plain spaces and no-break spaces (U+00A0, U+202F) are accepted as grouping
characters and stripped before parsing.

### What is deliberately ignored

Selections containing `://`, clock times (`10:30`), no digits at all, or no
currency indicator are rejected before any pattern runs.

## Formatting

`formatAmount` uses `Intl.NumberFormat` with `style: 'currency'` and the
currency's usual locale. `Intl` only accepts three-letter ISO 4217 codes, so
four-letter codes such as `DOGE` and `USDT` fall back to a symbol-prefixed
decimal instead of throwing. Sub-unit amounts get extra precision so small
crypto values do not round to `0.00`; ordinary amounts keep each currency's own
convention, which is why JPY renders without decimals.

## Rate fetching and caching

`fetchRates` tries each endpoint in order:

```
https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/{base}.json
https://latest.currency-api.pages.dev/v1/currencies/{base}.json
```

Requests time out after 8 seconds. Because the primary is pinned to a floating
`@latest` tag, the response shape is validated before anything is cached.

The response contains every rate for the base currency, and the whole table is
stored:

```json
{
  "rates": {
    "usd": { "fetchedAt": 1700000000000, "rates": { "eur": 0.92, "gbp": 0.79 } }
  }
}
```

- Each base carries **its own** `fetchedAt`, checked against a 24-hour TTL.
  A single shared expiry rewritten on every save (the pre-1.4 shape) never
  actually expired anything.
- A cached table answers the inverse direction too: a USD table serves
  EUR → USD without a request.
- Entries in the pre-1.4 shape are treated as stale and refetched.

## Build system

| Config | Output | Notes |
|---|---|---|
| `webpack.multi.config.js` | `dist-chrome/`, `dist-firefox/` | Production, minified, zipped for the stores |
| `webpack.dev.config.js` | `dist-dev-chrome/`, `dist-dev-firefox/` | Unminified, with source maps |
| `webpack.shared.js` | — | Entry points, manifest merging, copy patterns |

Copy patterns, manifest merging, CSS minification and the `--env browser=<name>`
dispatch all live in `webpack.shared.js` so the targets cannot drift apart.

Extension pages are driven from one `PAGES` list, so adding a surface is a
single-line change rather than two easily-forgotten copy entries.
`test/unit/build-config.test.mjs` asserts that every page has a webpack entry,
that every copy pattern points at a file that exists, and that the manifest
still requests only `storage` and `activeTab`.

CSS reaches the output two different ways. Stylesheets that a page `<link>`s are
copied and minified by `CopyPlugin`'s transform. `src/ui/tokens.css` and
`src/content/card.css` are *also* imported from JavaScript by the content
script, which needs them as text to put inside a shadow root; the
`cssSourceRule` gives those the `asset/source` type and runs `webpack.css-loader.js`
over them. `CssMinimizerPlugin` never sees string-imported CSS, which is why
that loader exists.

`minifyCss` strips `/* */` comments and collapses all whitespace. A `//` comment
in a stylesheet is **not** stripped and would therefore swallow the rest of the
now-single-line file — silently, and only in builds that minify. A unit test
guards against it.

Each browser gets its own output directory in both modes. A Chrome build
declares `background.service_worker`, which Firefox MV3 does not support, so the
directories are not interchangeable.

`definePlugin` injects a `__DEV_BUILD__` compile-time flag. Development builds
append `(dev)` to the manifest name, show a `DEV` badge on the toolbar icon and
tag the injected card, so a dev build is distinguishable from a store install
of the same extension. The flag is statically `false` in production, so all of
that code is dropped by the minifier rather than shipped and skipped.

`assets/icons/logo-main.png` (533 KB) and the empty `icon16.svg` are excluded
from packages — they were previously shipped despite the manifest referencing
neither, and accounted for about 93% of the zip. The popup uses `icon128.png`
for its logo instead, which ships anyway.

`verifyAssetReferencesPlugin` fails the build if any emitted HTML or CSS points
at a file that is not in the output. This exists because excluding
`logo-main.png` broke the popup logo — `popup.html` referenced it even though no
manifest key did — and nothing in lint, the tests or CI noticed. Local `src`,
`href` and `url(...)` references are checked; absolute URLs, `data:`, `mailto:`
and fragments are ignored.

```
npm run build            # both targets, minified and zipped
npm run build:chrome
npm run build:firefox
npm run build:dev        # both targets, unminified with source maps
npm run build:dev:chrome
npm run build:dev:firefox
npm run clean
```

## Testing

Unit tests are Mocha, written as `.mjs` so Node can import `src/lib/` directly
with no transform step.

```
npm test
npm run test:watch
npm run lint
```

Coverage is concentrated where the risk is: `parser.test.mjs`, `format.test.mjs`
and `rates.test.mjs`. `rates.test.mjs` injects a fake storage object and a fake
`fetch`, so endpoint fallback, cache expiry and response validation are all
tested offline.

There is no DOM test harness, and adding one would mean a new dev dependency.
The compensating control is that anything which *can* be pure lives in `src/lib/`
and is tested there — `position.test.mjs` in particular covers the card's
viewport-edge and flip-above behaviour, which was previously only checkable by
dragging a window around.

Anything requiring a real browser is covered by the manual pages in
`test/manual/`. See [TESTING.md](TESTING.md).

### Quality gates

- `.husky/pre-commit` runs `npm run lint` and `npm test`.
- `.github/workflows/ci.yml` runs lint, tests and a full build on Node 20 and 22
  for every push and pull request, and uploads the store packages.

To bypass the hook in an emergency: `git commit --no-verify`.

## Browser compatibility

| | Chrome | Firefox |
|---|---|---|
| Manifest | V3 | V3 |
| Background | `service_worker` | `scripts` |
| API namespace | `chrome` (callbacks, wrapped) | `browser` (promises) |
| Minimum version | 88 | 109 |

`src/utils/browser-polyfill.js` returns Firefox's `browser` namespace unchanged
and builds a small promise facade for Chrome. It constructs a new object rather
than spreading `chrome` and assigning into it, which would mutate the real
namespace in place.

## Security notes

- No `innerHTML` anywhere; every surface is built from `createElement` and
  `textContent`. The shadow-root stylesheet is delivered through
  `CSSStyleSheet.replaceSync` or `style.textContent`, both of which are CSS
  sinks rather than markup sinks — the invariant is intact, not relaxed.
- The injected card is isolated in an open shadow root, so host-page CSS cannot
  restyle it and page scripts cannot reach it through `document.querySelector`.
  A *closed* root was considered and rejected: it prevents no attack a page
  could not already mount by patching `attachShadow`, and it makes the card
  impossible to debug.
- No inline scripts or handlers, so the default MV3 CSP is sufficient.
- No `externally_connectable`. It previously allowed any page served from
  `https://cdn.jsdelivr.net/*` — a public CDN hosting arbitrary packages — to
  message the extension, with nothing listening for those messages.
- Host permissions are limited to the two rate endpoints.
- Nothing is transmitted anywhere except the currency code in the rate request;
  selected text never leaves the browser.

## Known limitations

- The content script does not declare `all_frames`, so a selection inside an
  iframe does nothing. Enabling it would render a card clipped to the iframe's
  box with no way to escape it, which is worse than nothing.
- Extension pages (`chrome-extension://`, `moz-extension://`) never run content
  scripts, so the options page's "How it works" section has to describe the
  gesture rather than demonstrate it. The welcome page works around this by
  importing the card module directly.
- The hotkey is fixed at Alt+Shift+C and is handled inside the content script
  rather than through a `commands` manifest entry, because `commands` cannot
  reach a content script without a background round trip.

## Possible future work

- Convert every amount on a page rather than only the selection
- User-configurable cache TTL
- A historical-rates view
- A pointer notch on the card (`computePopupPosition` already returns
  `arrowOffset` for it)
- Restrict the content script to `activeTab` injection instead of `<all_urls>`
