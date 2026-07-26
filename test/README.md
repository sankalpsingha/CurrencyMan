# CurrencyMan Tests

## Unit tests (`unit/`)

Mocha tests that import the real modules from `src/lib/`.

```
npm test
npm run test:watch
```

| File | Covers |
|---|---|
| `parser.test.mjs` | Symbol and code detection, ambiguous symbols and domain mappings, negatives, thousands separators in several locales, and text that must be ignored |
| `format.test.mjs` | Locale-aware amount formatting, currencies with no minor unit, and four-letter codes that `Intl` rejects |
| `rates.test.mjs` | Cache expiry and migration, inverse-rate lookup, endpoint fallback and response validation |

Tests are `.mjs` so Node loads them as ES modules and can import `src/lib/`
without a transform step. Anything needing a DOM or a live browser belongs in
the manual pages below.

## Manual tests (`manual/`)

HTML pages to open in a browser with the extension loaded. These are **not**
automated and are not run by `npm test`.

- **test-page.html** — assorted currency formats
- **positioning.html** — where the card lands and whether host CSS can reach it:
  prices at every viewport edge, inside scroll containers and transformed
  ancestors, right-to-left text, and a section of deliberately hostile page CSS
- **supported-formats.html** — reference of the formats the parser accepts
- **regex-test.html** — interactive pattern testing
- **api-test.html** — checks the exchange-rate API directly

To use them: build and load the extension, open the page, and select a currency
value.

## Adding tests

Put new logic in `src/lib/` so it can be imported and tested directly. Add cases
to the matching `*.test.mjs` file, or create a new one — `.mocharc.json` picks up
`test/unit/**/*.test.mjs` automatically.

When fixing a bug, add the failing case first and note the old behaviour in the
test description, as the existing regression blocks do.
