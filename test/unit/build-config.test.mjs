import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// webpack.shared.js is CommonJS and deliberately stays that way — webpack reads
// it directly. createRequire is how an ES module test gets at it.
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const { ENTRY, PAGES, buildManifest, copyPatterns } = require('../../webpack.shared.js');
const pkg = require('../../package.json');

describe('build configuration', function () {
  it('has a bundled entry for every page', function () {
    for (const page of PAGES) {
      assert.ok(ENTRY[page], `no webpack entry for the "${page}" page`);
    }
  });

  // The failure this guards against is silent at build time and fatal at load:
  // the page ships its script but not its markup, or vice versa.
  it('copies a file that actually exists for every pattern', function () {
    for (const pattern of copyPatterns('chrome')) {
      const from = path.join(ROOT, pattern.from);
      assert.ok(fs.existsSync(from), `copy pattern points at a missing path: ${pattern.from}`);
    }
  });

  it('ships the HTML and CSS for every page', function () {
    const targets = copyPatterns('chrome').map(pattern => pattern.from);
    for (const page of PAGES) {
      assert.ok(targets.includes(`src/${page}/${page}.html`), `${page}.html is not copied`);
      assert.ok(targets.includes(`src/${page}/${page}.css`), `${page}.css is not copied`);
    }
  });

  it('ships the shared stylesheets the pages link to', function () {
    const targets = copyPatterns('chrome').map(pattern => pattern.to);
    assert.ok(targets.includes('ui/tokens.css'));
    assert.ok(targets.includes('ui/base.css'));
  });

  describe('manifest', function () {
    const common = fs.readFileSync(path.join(ROOT, 'src/manifests/common.json'));

    for (const browser of ['chrome', 'firefox']) {
      it(`builds a valid ${browser} manifest at the package version`, function () {
        const manifest = JSON.parse(buildManifest(common, browser));
        assert.equal(manifest.version, pkg.version);
        assert.equal(manifest.manifest_version, 3);
        assert.equal(manifest.action.default_popup, 'popup.html');
        assert.equal(manifest.options_ui.page, 'options.html');
      });
    }

    it('suffixes the name for development builds', function () {
      const manifest = JSON.parse(buildManifest(common, 'chrome', { dev: true }));
      assert.match(manifest.name, /\(dev\)$/);
    });

    // Adding a page must not quietly add a permission; the whole refactor is
    // meant to be reviewable as a no-new-permissions change.
    it('requests only storage and activeTab', function () {
      const manifest = JSON.parse(buildManifest(common, 'chrome'));
      assert.deepEqual(manifest.permissions, ['storage', 'activeTab']);
    });
  });

  // minifyCss collapses all whitespace and strips only /* */ comments. A //
  // comment therefore swallows the rest of the now-single-line file — silently,
  // and only in builds that minify.
  it('has no // comments in any shipped stylesheet', function () {
    const dirs = ['src/ui', 'src/popup', 'src/options', 'src/welcome', 'src/content'];
    const offenders = [];

    for (const dir of dirs) {
      const full = path.join(ROOT, dir);
      if (!fs.existsSync(full)) continue;

      for (const name of fs.readdirSync(full)) {
        if (!name.endsWith('.css')) continue;
        const lines = fs.readFileSync(path.join(full, name), 'utf8').split('\n');
        lines.forEach((line, index) => {
          if (/^\s*\/\//.test(line)) {
            offenders.push(`${dir}/${name}:${index + 1}`);
          }
        });
      }
    }

    assert.deepEqual(offenders, [], `use /* */ instead: ${offenders.join(', ')}`);
  });
});
