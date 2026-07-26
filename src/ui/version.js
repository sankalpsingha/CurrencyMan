/**
 * Stamp the extension version into the page.
 *
 * Read back from the manifest the build already wrote from package.json, rather
 * than injected as a second build-time constant. One source of truth means the
 * number on screen cannot disagree with the number the store sees — the old
 * popup hardcoded "v1.0" in its footer and was four minor versions out of date.
 */

import browserAPI from '../utils/browser-polyfill.js';

export function getVersion() {
  try {
    const manifest = browserAPI.runtime.getManifest && browserAPI.runtime.getManifest();
    return (manifest && manifest.version) || '';
  } catch {
    return '';
  }
}

/** Fill every `[data-version]` element with `v<version>`. */
export function stampVersion(root = document) {
  const version = getVersion();
  for (const node of root.querySelectorAll('[data-version]')) {
    node.textContent = version ? `v${version}` : '';
  }
}
