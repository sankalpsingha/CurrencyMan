const fs = require('fs');
const path = require('path');
const webpack = require('webpack');
const CopyPlugin = require('copy-webpack-plugin');

const { version } = require('./package.json');

// Extension pages: each is an HTML + CSS pair alongside a bundled entry, and
// each name below must have a matching key in ENTRY. Driving the copy patterns
// from one list is what stops a new page shipping its script but not its markup.
const PAGES = ['popup', 'options', 'welcome'];

const ENTRY = {
  content: './src/content/content.js',
  background: './src/background/background.js',
  popup: './src/popup/popup.js',
  options: './src/options/options.js',
  welcome: './src/welcome/welcome.js'
};

// Shipped in the store package but referenced by nothing: logo-main.png is a
// 533 KB press asset that used to account for ~93% of the zip, and icon16.svg
// is an empty file.
const UNUSED_ICONS = ['**/README.txt', '**/.DS_Store', '**/logo-main.png', '**/icon16.svg'];

/**
 * Merge the shared manifest with a browser-specific one.
 *
 * The version is taken from package.json so the two cannot drift apart — they
 * were previously independent hand-edited strings.
 *
 * Development builds get a suffixed name so they are distinguishable from a
 * store install of the same extension in the browser's extension list and
 * toolbar tooltip.
 */
function buildManifest(content, browser, { dev = false } = {}) {
  const common = JSON.parse(content.toString());
  const specific = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'src', 'manifests', `${browser}.json`), 'utf8')
  );

  const merged = { ...common, ...specific, version };

  if (dev) {
    merged.name = `${merged.name} (dev)`;
  }

  return JSON.stringify(merged, null, 2);
}

/**
 * Compile-time flags. `__DEV_BUILD__` lets the extension mark itself at runtime
 * — a toolbar badge and a tag on the injected popup — and is statically false in
 * production, so the marking code is dropped by the minifier.
 */
function definePlugin({ dev = false } = {}) {
  return new webpack.DefinePlugin({
    __DEV_BUILD__: JSON.stringify(Boolean(dev))
  });
}

/**
 * Strip CSS comments and collapse whitespace.
 *
 * Only block comments are matched: the previous version also stripped `//` to
 * end-of-line, which would have mangled any `url(https://…)`.
 */
function minifyCss(content) {
  return content
    .toString()
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The static files every build copies. Identical for Chrome and Firefox apart
 * from which manifest overlay is merged in.
 */
function copyPatterns(browser, { minify = true, dev = false } = {}) {
  const cssTransform = minify ? { transform: minifyCss } : {};

  return [
    {
      from: 'src/manifests/common.json',
      to: 'manifest.json',
      transform: content => buildManifest(content, browser, { dev })
    },
    ...PAGES.flatMap(page => [
      { from: `src/${page}/${page}.html`, to: '.' },
      { from: `src/${page}/${page}.css`, to: '.', ...cssTransform }
    ]),
    // Design tokens and shared component styles, linked by every page. The
    // content script does not copy these — it imports tokens.css as a string
    // and puts it inside its shadow root, so the values cannot drift.
    { from: 'src/ui/tokens.css', to: 'ui/tokens.css', ...cssTransform },
    { from: 'src/ui/base.css', to: 'ui/base.css', ...cssTransform },
    {
      from: 'assets/icons',
      to: 'icons',
      globOptions: { ignore: UNUSED_ICONS }
    }
  ];
}

/**
 * Treat CSS reached from a JavaScript `import` as a string rather than a
 * stylesheet to emit.
 *
 * Only the content script does this, because its styles have to go inside a
 * shadow root rather than into the page. Files that are `<link>`ed by an
 * extension page are still plain copies and never touch this rule.
 */
function cssSourceRule({ minify = true } = {}) {
  return {
    test: /\.css$/i,
    type: 'asset/source',
    ...(minify ? { use: [require.resolve('./webpack.css-loader.js')] } : {})
  };
}

function copyPlugin(browser, options) {
  return new CopyPlugin({ patterns: copyPatterns(browser, options) });
}

// Local references in shipped markup and stylesheets. Absolute URLs, data URIs,
// mailto: links and fragments are not our files to check.
const REFERENCE_PATTERNS = [
  /\b(?:src|href)\s*=\s*["']([^"']+)["']/gi,
  /\burl\(\s*["']?([^"')]+)["']?\s*\)/gi
];

function isLocalReference(ref) {
  return !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref);
}

/**
 * Fail the build when shipped HTML or CSS points at a file that is not in the
 * output.
 *
 * A 533 KB logo was once dropped from the package because no *manifest* key
 * referenced it — but popup.html did, and the result was a broken image that
 * survived a clean build, a passing lint and the whole test suite. Nothing else
 * checks this.
 */
function verifyAssetReferencesPlugin() {
  return {
    apply(compiler) {
      const { Compilation, WebpackError } = compiler.webpack;

      compiler.hooks.thisCompilation.tap('VerifyAssetReferences', compilation => {
        compilation.hooks.processAssets.tap(
          {
            name: 'VerifyAssetReferences',
            // Last stage: every copied and generated asset exists by now.
            // Reporting here (rather than afterEmit) is what makes a missing
            // reference fail the build instead of printing a late warning.
            stage: Compilation.PROCESS_ASSETS_STAGE_REPORT
          },
          assets => {
            const emitted = new Set(Object.keys(assets).map(name => name.replace(/\\/g, '/')));
            const missing = [];

            for (const name of emitted) {
              if (!/\.(html|css)$/i.test(name)) {
                continue;
              }

              const source = assets[name].source().toString();
              const baseDir = path.posix.dirname(name);

              for (const pattern of REFERENCE_PATTERNS) {
                // Patterns are module-level and global; reset per use.
                pattern.lastIndex = 0;
                let match;

                while ((match = pattern.exec(source)) !== null) {
                  const ref = match[1].trim();
                  if (!isLocalReference(ref)) {
                    continue;
                  }

                  const target = path.posix.normalize(
                    path.posix.join(baseDir === '.' ? '' : baseDir, ref.split(/[?#]/)[0])
                  );

                  if (!emitted.has(target)) {
                    missing.push(`  ${name} -> ${ref}`);
                  }
                }
              }
            }

            if (missing.length > 0) {
              compilation.errors.push(new WebpackError(
                `Asset reference(s) missing from the build output:\n${missing.join('\n')}\n` +
                'The file is referenced but not emitted — check the copy patterns in webpack.shared.js.'
              ));
            }
          }
        );
      });
    }
  };
}

const BROWSERS = ['chrome', 'firefox'];

/**
 * Turn a per-browser config factory into a webpack export that honours
 * `--env browser=<name>`, returning one config for a named browser and an array
 * for all of them.
 *
 * Shared by the production and development configs so the two cannot drift.
 *
 * @param {(browser: string) => object} configFor
 * @param {string} label Build name used in the console output.
 */
function browserTargets(configFor, label) {
  return env => {
    const requested = env && env.browser;

    if (requested && BROWSERS.includes(requested)) {
      console.log(`Building ${label} for ${requested} only...`);
      return configFor(requested);
    }

    if (requested) {
      console.log(`Unknown browser "${requested}", building ${label} for all targets...`);
    } else {
      console.log(`Building ${label} for ${BROWSERS.join(' and ')}...`);
    }

    return BROWSERS.map(configFor);
  };
}

module.exports = {
  BROWSERS,
  ENTRY,
  PAGES,
  browserTargets,
  buildManifest,
  copyPatterns,
  copyPlugin,
  cssSourceRule,
  definePlugin,
  minifyCss,
  verifyAssetReferencesPlugin,
  version
};
