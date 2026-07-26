![CurrencyMan Banner](assets/images/banner.jpg)

# CurrencyMan Browser Extension

CurrencyMan is a browser extension for Chrome and Firefox that allows you to convert currency values on webpages to your preferred local currency. Simply select any text containing a currency value, and a popup will show the converted amount.

[![CurrencyMan Intro Video](https://img.youtube.com/vi/c8HS6t1bosw/0.jpg)](https://youtu.be/c8HS6t1bosw)

## Features

![Promo Tile](assets/images/promo-tile.jpg)

- Convert currencies by selecting text on any webpage
- A full converter in the toolbar popup — type an amount, pick a pair, done
- Searchable pickers over all 166 currencies the rate API supports
- Supports multiple currency formats (symbols and codes)
- Uses real-time exchange rates, and says so when it has to fall back to
  yesterday's
- Per-site currency rules for ambiguous symbols like `$`, `¥` and `kr`
- Choose when the conversion card appears, or switch it off per site
- Light and dark themes, full keyboard operation, screen-reader support
- Caches exchange rates to minimize API calls

## Project Structure

```
src/
  lib/          Pure logic: currencies, parser, formatting, rates, placement
  background/   Service worker — owns all network access and caching
  content/      Content script and the card it renders in a shadow root
  popup/        Toolbar popup — the converter
  options/      Full settings page
  welcome/      First-run tour
  ui/           Design tokens and shared components used by all three pages
  manifests/    common.json plus per-browser overlays
  utils/        Chrome/Firefox API facade and the settings store
assets/         Icons and promotional images
docs/           Developer and release documentation
test/
  unit/         Mocha tests (run by `npm test`)
  manual/       HTML pages for hand-testing in a real browser
tools/          Icon generator
```

The `src/lib/` modules are deliberately free of DOM and browser-API access so
the unit tests can import them directly.

## Installation

### From Browser Stores

Install the extension directly from your browser's store:

- **Chrome Web Store:** [Install CurrencyMan for Chrome](https://chromewebstore.google.com/detail/ofpmjlpibnfenfoiofbgecdjpdkiipmf?utm_source=item-share-cb)
- **Firefox Add-ons:** [Install CurrencyMan for Firefox](https://addons.mozilla.org/en-US/firefox/addon/currencyman/)

### Manual Installation in Chrome

1. Download the latest release from the [Releases](https://github.com/sankalpsingha/currencyman/releases) page
2. Unzip the downloaded file to a location on your computer
3. Open Chrome and navigate to `chrome://extensions/`
4. Enable "Developer mode" by toggling the switch in the top right corner
5. Click "Load unpacked" and select the unzipped `dist-chrome` directory
6. The extension should now be installed and active

### Manual Installation in Firefox

1. Download the latest release from the [Releases](https://github.com/sankalpsingha/currencyman/releases) page
2. Unzip the downloaded file to a location on your computer
3. Open Firefox and navigate to `about:debugging#/runtime/this-firefox`
4. Click "Load Temporary Add-on..."
5. Navigate to the unzipped `dist-firefox` directory and select the `manifest.json` file
6. The extension will be installed temporarily (until Firefox is closed)

For permanent installation in Firefox, see [Firefox Installation Guide](docs/FIREFOX.md).

### From Source Code

1. Clone or download this repository
2. Install dependencies: `npm install`
3. Build the extension:
   - For Chrome: `npm run build:chrome`
   - For Firefox: `npm run build:firefox`
   - For both: `npm run build`
4. Load the extension in your browser:
   - Chrome: Navigate to `chrome://extensions/`, enable "Developer mode", click "Load unpacked", and select the `dist-chrome` directory
   - Firefox: Navigate to `about:debugging#/runtime/this-firefox`, click "Load Temporary Add-on...", and select the `manifest.json` file in the `dist-firefox` directory

## Development

### Building the Extension

```
npm run build            # Chrome and Firefox, minified and zipped
npm run build:chrome
npm run build:firefox
npm run build:dev        # Both, unminified with source maps
npm run build:dev:chrome
npm run build:dev:firefox
```

Watch mode is available for each: `npm run watch`, `watch:chrome`,
`watch:firefox`, `watch:dev`, `watch:dev:chrome`, `watch:dev:firefox`.

Development builds go to `dist-dev-chrome/` and `dist-dev-firefox/`. They are
not interchangeable — see [docs/TESTING.md](docs/TESTING.md).

### Running Tests

```
npm test          # Mocha unit tests
npm run test:watch
npm run lint      # ESLint
```

The unit tests import the real modules from `src/lib/` and cover:

- Currency symbols and codes, before and after the amount
- Ambiguous symbols (`$`, `¥`, `kr`) and how domain mappings resolve them
- Negative values, both with a minus sign and in accounting parentheses
- Thousands separators in US, European and space-grouped formats
- Amount formatting, including four-letter codes such as `DOGE`
- Rate-cache expiry, inverse lookups and API fallback behaviour
- Text that must be ignored: bare numbers, percentages, times, URLs, code
- Card placement: viewport clamping, flipping above the selection, RTL
- Domain normalisation and the subdomain walk-up used by site rules
- Currency search ranking, and that every recognisable currency is selectable

### Pre-commit Hook

Husky runs `npm run lint` and `npm test` before each commit. Continuous
integration runs the same checks plus a full build on Node 20 and 22
(`.github/workflows/ci.yml`).

### Manual Testing

Manual test pages are included to verify behaviour in a real browser:

1. Build and load the extension
2. Open `test/manual/test-page.html`
3. Select any currency value on the page to see the conversion

`test/manual/positioning.html` covers the harder cases: prices at every viewport
edge, inside scroll containers and transformed ancestors, right-to-left text,
and a section of deliberately hostile page CSS that the card must ignore.

## Usage

1. Browse any webpage with currency values
2. Select any text containing a currency value (e.g., "$10.50", "EUR 100", "10 GBP")
3. A card appears showing the converted value, the rate used, and how fresh it is
4. Click the extension icon for a full converter — type any amount and pick any
   pair, without needing a price on a page at all
5. Open the settings page (the gear in the popup) to:
   - Change your target currency
   - Add per-site currency rules, so ambiguous symbols resolve correctly
   - Choose when the card appears, or turn it off for particular sites
   - Inspect and refresh the cached exchange rates

The card itself can convert to another currency on the spot, copy the result,
and switch the extension off for the current site.

### Site currency rules

Some symbols mean different things on different sites: `$` is used by the US,
Canada, Australia, Argentina and others, `¥` by Japan and China, `£` by Britain
and Egypt, and `kr` by Sweden, Norway and Denmark. Map a domain to a currency
and CurrencyMan will prefer it whenever it sees an ambiguous symbol there — so
`$19.99` on a Canadian store reads as CAD. Rules apply to subdomains too, so
`example.com` also covers `shop.example.com`.

The quickest way to add one is from the toolbar popup while you are on the site:
it offers a rule for the current domain in one click, with the currency already
guessed from the top-level domain. The settings page manages the full list.

The picker lists only the currencies that share a symbol with another, because
those are the only ones a rule can change. A currency with a symbol of its own —
`₹` is always the rupee — never needs one.

### When the card appears

By default it appears whenever you select a price. If that is too eager, the
settings page can require a modifier key while selecting, or a shortcut
(Alt+Shift+C) after selecting. You can also switch the extension off for
individual sites — from the settings page, or straight from the card.

### When rates cannot be refreshed

Rates are cached for 24 hours. If the cache has expired and the network is
unreachable, CurrencyMan uses the expired rates rather than failing, and says so
on the card ("rates from yesterday") and in the popup.

## API Information

Exchange rates come from the free
[@fawazahmed0/currency-api](https://github.com/fawazahmed0/exchange-api):

```
https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/{currency}.json
https://latest.currency-api.pages.dev/v1/currencies/{currency}.json   (fallback)
```

Requests are made only by the background service worker — never by the content
script, whose cross-origin requests would be subject to the host page's content
security policy. One request returns every rate for a base currency, and the
whole table is cached for 24 hours, so changing your target currency costs no
extra requests.

## Troubleshooting

If currency conversion is not working:

1. Make sure the extension is enabled in your browser
2. Check if you have an active internet connection for API access
3. Try selecting a different currency value
4. Make sure you're selecting text that contains a valid currency format
5. Clear the extension's cache by uninstalling and reinstalling it

For Firefox-specific troubleshooting, see [Firefox Documentation](docs/FIREFOX.md).

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add some amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

Before submitting your PR, please make sure lint and tests pass:

```
npm run lint && npm test
```

## License

Released under the [ISC License](LICENSE).
