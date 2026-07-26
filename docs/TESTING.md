# Testing CurrencyMan Extension

This document explains how to test the CurrencyMan browser extension during development with unminified code and how to run automated tests.

## Development Build

The development build produces unminified JavaScript with source maps, in its
own directory so it never collides with a production build.

```bash
npm run build:dev            # both browsers
npm run build:dev:chrome     # dist-dev-chrome only
npm run build:dev:firefox    # dist-dev-firefox only
```

| Output | Load in |
|---|---|
| `dist-dev-chrome/` | Chrome |
| `dist-dev-firefox/` | Firefox |

**The two are not interchangeable.** A Chrome build declares
`background.service_worker`, which Firefox MV3 does not support. Loading a
Chrome build in Firefox gives you an extension whose background worker never
starts — and since all network access happens there, nothing converts and
nothing explains why.

### Watch mode

```bash
npm run watch:dev            # both
npm run watch:dev:chrome
npm run watch:dev:firefox
```

Leave this running while developing; the extension rebuilds on every save. You
still have to reload the extension in the browser (see below).

## Loading the Extension in Chrome

1. Open `chrome://extensions/`
2. Enable "Developer mode" (top right)
3. Click "Load unpacked" and select the `dist-dev-chrome` directory

### Telling the dev build apart from a store install

Development builds mark themselves in three places, so a dev build sitting next
to a store install of the same extension is never ambiguous:

| Where | Marker |
|---|---|
| `chrome://extensions` and the toolbar tooltip | Name reads **CurrencyMan (dev)** |
| Toolbar icon | Red **DEV** badge |
| The card injected into pages | Red dashed border and a red accent spine |

All three come from a single `__DEV_BUILD__` flag injected by webpack
(`definePlugin` in `webpack.shared.js`). It is statically `false` in production,
so the minifier removes the marking code entirely — verify with
`grep -c DEV dist-chrome/background.js`.

**Disable the store version while testing.** If both are enabled, both content
scripts run on every page and both react to the same selection. Each clears
`.currency-conversion-popup` before rendering its own, so they delete each
other's popups and only one survives — and *which* one is not deterministic.
Without disabling the other, you can easily be looking at the store build's
result while believing you are testing your changes. If the popup has no DEV
tag, it did not come from your build.

### Testing against local files

The manual pages in `test/manual/` are opened over `file://`, and Chrome does
not inject content scripts into `file://` URLs unless you allow it:

- Click "Details" on the CurrencyMan card, then enable **"Allow access to file
  URLs"**

Without this the extension looks completely dead on exactly the pages meant to
test it. Alternatively, serve the directory over HTTP, which sidesteps the
toggle and is closer to real conditions:

```bash
npx serve test/manual
```

## Loading the Extension in Firefox

1. Open `about:debugging#/runtime/this-firefox`
2. Click "Load Temporary Add-on..."
3. Select `dist-dev-firefox/manifest.json`

The add-on is removed when Firefox closes.

Firefox treats Manifest V3 `host_permissions` as optional and user-granted, so
the first conversion may do nothing until access is approved. Check the add-on's
entry in `about:addons` → Permissions and grant access to the exchange-rate
endpoints if prompted.

## Reloading After Changes

1. With watch mode running, the rebuild is automatic
2. **Chrome:** click the refresh icon on the extension card in
   `chrome://extensions/`. Background changes need the service worker to restart
   — the refresh does this, or click "service worker" and close the DevTools
   window to let it terminate
3. **Firefox:** click "Reload" next to the extension in `about:debugging`
4. **Content-script changes require refreshing any open tabs.** The old script
   stays live in already-loaded pages

## Debugging

With the development build:

1. You can use `console.log()` statements in your code for debugging
2. Browser DevTools will show the unminified source code
3. Source maps allow you to set breakpoints and debug directly in the original source files

### Debugging the Content Script

To debug the content script:

1. Open a webpage where the extension is active
2. Right-click and select "Inspect" to open DevTools
3. Go to the "Sources" tab
4. Look for the "Content scripts" section in the file tree (Chrome) or "Moz-extension" (Firefox)
5. Find and open your content script file
6. You can now set breakpoints and debug

### Debugging the Background Worker

1. **Chrome:** `chrome://extensions/` → the CurrencyMan card → click
   **"service worker"** under "Inspect views". (Manifest V3 has no "background
   page"; if the link is missing the worker has gone idle — trigger a conversion
   to wake it.)
2. **Firefox:** `about:debugging#/runtime/this-firefox` → "Inspect"
3. This is where conversion errors surface, since all fetching happens here

### Debugging the Popup

To debug the popup:

1. Click on the CurrencyMan icon in the browser toolbar to open the popup
2. Right-click inside the popup and select "Inspect"
3. This will open DevTools connected to the popup
4. You can now set breakpoints and debug

## Automated Testing

The extension includes automated tests to verify functionality across browsers.

### Unit Tests

```bash
npm test          # Mocha, importing the real modules from src/lib/
npm run lint      # ESLint
```

These cover parsing, formatting and the rate cache. Rate tests inject a fake
storage object and a fake `fetch`, so endpoint fallback, cache expiry and
response validation are all exercised offline.

See [`test/README.md`](../test/README.md) for what each file covers and how to
add cases.

### Browser-level testing

There is no automated browser suite. Behaviour that needs a real browser — the
injected card, content-script messaging, the toolbar UI — is verified using the
manual pages in `test/manual/` and the checks below.

## Manual Testing

### Smoke test after a change

Load the dev build, open any page, and select each string below. Most can be
typed into the address bar of a blank page or added to
`test/manual/test-page.html`, which already has a table of `$`/`€`/`£` values.

| Select this | Expect | Regression it guards |
|---|---|---|
| `kr 250` | **SEK** 250 | Mixed-case symbols used to resolve to USD |
| `Mex$40` | **MXN** 40 | Same |
| `¥1,000` | 1,000 — **not 1** | A single comma used to divide by 1000 |
| `1.234.567 IDR` | 1,234,567 | Dot-grouped thousands were truncated |
| `DOGE 420.69` | a formatted amount | `Intl` rejects 4-letter codes |
| `Total = $50` | converts | Any `=` used to discard the selection |
| `($10.99)` | a **negative** value | Accounting parentheses came back positive |
| A price on **github.com** | converts | **The headline fix — see below** |

Then, without reloading:

- Make ~20 selections in a row. The close button must never overlap the text,
  and `getEventListeners(document).mousedown` in DevTools must not grow. These
  cover the dead stylesheet and the leaked listener.
- Toggle your OS between light and dark. The popup should follow.

Finally, add a domain mapping for the current site (see below) and confirm
`¥1000` gives CNY and `kr 250` gives NOK.

### Testing on a strict-CSP site

This is the change most likely to be wrong and the least likely to be caught by
anything else, so do it first.

Conversion requests are made by the background worker precisely so that pages
with a restrictive `connect-src` still work — a `fetch` from a content script is
subject to the host page's CSP.

1. Open a page on a site with a strict CSP, such as `github.com`
2. Select a currency amount
3. The popup must show a conversion, not "Could not convert currency"
4. The page console must show no CSP violation, and the service worker console
   no "message port closed" error

### Testing Domain-Specific Currency Settings

To test the domain-specific currency settings feature:

1. Load the extension in development mode
2. Visit a website that uses a currency symbol that could be ambiguous (e.g., amazon.ca which uses "$" for CAD)
3. Click the CurrencyMan icon to open the popup
4. In the "Domain-Specific Currency Settings" section:
   - Enter the domain (e.g., "amazon.ca") manually, or
   - Click the "Use Current" button to automatically fill in the current website's domain
   - Select the currency (e.g., "CAD") if not automatically selected
   - Click "Add Domain Mapping"
5. Refresh the page
6. Select text containing a currency value (e.g., "$10.99")
7. Verify that the conversion popup shows the correct source currency (CAD instead of USD)

### Testing the "Use Current" Button

To specifically test the "Use Current" button functionality:

1. Load the extension in development mode
2. Visit different websites with different TLDs (e.g., amazon.ca, amazon.co.uk, amazon.de)
3. For each website:
   - Click the CurrencyMan icon to open the popup
   - Click the "Use Current" button
   - Verify that the domain input is filled with the correct domain
   - Verify that the currency dropdown is set to the appropriate currency based on the TLD (e.g., CAD for .ca, GBP for .co.uk, EUR for .de)
   - Click "Add Domain Mapping" to save the mapping
4. Verify that the mappings are saved correctly by checking the domain mappings table
5. Test the currency conversion on each website to ensure it uses the correct currency

## Cleaning Up

```bash
npm run clean
```

This removes every build output directory: `dist`, `dist-dev-chrome`,
`dist-dev-firefox`, `dist-chrome` and `dist-firefox`.
