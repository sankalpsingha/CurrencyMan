// Minifies CSS that is imported from JavaScript as a string.
//
// `CssMinimizerPlugin` only sees CSS that webpack emits as an asset, and the
// CopyPlugin `transform` only sees files that are copied. The content script's
// stylesheet is neither: it is bundled into content.js as text and handed to a
// shadow root, so it needs its own pass. Reusing `minifyCss` keeps it identical
// to what the copied stylesheets get.

const { minifyCss } = require('./webpack.shared');

module.exports = function cssSourceLoader(source) {
  return minifyCss(source);
};
