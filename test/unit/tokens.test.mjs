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

/** Semantic names a block assigns from the palette, e.g. `--cm-bg: var(--cm-dark-bg)`. */
function mapped(source) {
  const pattern = /--cm-([a-z0-9-]+)\s*:\s*var\(--cm-(?:light|dark)-/g;
  return new Set([...source.matchAll(pattern)].map(match => match[1]));
}

/** The body of the first block whose selector contains `needle`. */
function block(needle) {
  const start = css.indexOf(needle);
  assert.notEqual(start, -1, `no block containing "${needle}"`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  return css.slice(open, close);
}

describe('tokens.css', function () {
  it('declares every colour in both a light and a dark variant', function () {
    const light = declared('--cm-light-');
    const dark = declared('--cm-dark-');

    assert.ok(light.size > 10, 'expected a real palette');

    const missingDark = [...light].filter(name => !dark.has(name)).sort();
    const missingLight = [...dark].filter(name => !light.has(name)).sort();

    assert.deepEqual(missingDark, [], `no dark value for: ${missingDark}`);
    assert.deepEqual(missingLight, [], `no light value for: ${missingLight}`);
  });

  // Three blocks map the same semantic names onto the palette. Letting them
  // drift is the one real hazard of the two-layer approach, and it would show
  // up as a single token stuck on the wrong scheme — easy to miss by eye.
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
