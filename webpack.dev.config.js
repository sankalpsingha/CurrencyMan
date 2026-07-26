const path = require('path');
const { CleanWebpackPlugin } = require('clean-webpack-plugin');

const {
  ENTRY,
  browserTargets,
  copyPlugin,
  cssSourceRule,
  definePlugin,
  verifyAssetReferencesPlugin
} = require('./webpack.shared');

// Unminified builds with source maps, for loading unpacked during development.
// Store packages come from webpack.multi.config.js.
//
// Each browser gets its own directory: a Chrome build declares
// `background.service_worker`, which Firefox MV3 does not support, so the two
// are not interchangeable.
function targetConfig(browser) {
  return {
    mode: 'development',
    entry: ENTRY,
    output: {
      path: path.resolve(__dirname, `dist-dev-${browser}`),
      filename: '[name].js'
    },
    // Not an eval-based variant: the MV3 content security policy blocks those.
    devtool: 'source-map',
    module: {
      rules: [cssSourceRule({ minify: false })]
    },
    optimization: {
      minimize: false
    },
    plugins: [
      new CleanWebpackPlugin(),
      definePlugin({ dev: true }),
      copyPlugin(browser, { minify: false, dev: true }),
      verifyAssetReferencesPlugin()
    ]
  };
}

module.exports = browserTargets(targetConfig, 'development');
