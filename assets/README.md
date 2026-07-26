# CurrencyMan Assets

This directory contains assets used by the CurrencyMan browser extension.

## Directory Structure

The assets are organized into the following directories:

### 1. Icons (`/icons`)

Contains the icons used by the extension:

- **icon16.png**: 16x16 icon for favicon and small UI elements
- **icon48.png**: 48x48 icon for the extension toolbar
- **icon128.png**: 128x128 icon for the store listing and extension management
  page. Also used as the logo in the settings popup, rendered at 64px so the
  source is an exact 2x match on HiDPI displays
- **logo-main.png**: 576x576 press/branding asset for store listings, at 533 KB.
  Deliberately excluded from extension packages via `UNUSED_ICONS` in
  `webpack.shared.js` — it once accounted for ~93% of the zip. Nothing in `src/`
  may reference it; the build fails if anything does

### 2. Images (`/images`)

Contains promotional images and other graphics:

- **banner.jpg**: Banner image for the store listings
- **promo-tile.jpg**: Small promotional tile for the store listings

## Usage

When referencing these assets in the extension:

- For icons in the manifest.json file, use the path relative to the built extension (e.g., "icons/icon16.png")
- For images in HTML files, use the path relative to the HTML file

## Adding New Assets

When adding new assets:

1. Place them in the appropriate directory
2. Use descriptive filenames
3. Optimize images for web use (compress when possible)
4. Update references in code as needed
