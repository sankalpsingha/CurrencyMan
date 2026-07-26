const path = require('path');
const TerserPlugin = require('terser-webpack-plugin');
const CssMinimizerPlugin = require('css-minimizer-webpack-plugin');
const ZipPlugin = require('zip-webpack-plugin');
const { CleanWebpackPlugin } = require('clean-webpack-plugin');
const { merge } = require('webpack-merge');

const {
  ENTRY,
  browserTargets,
  copyPlugin,
  cssSourceRule,
  definePlugin,
  verifyAssetReferencesPlugin
} = require('./webpack.shared');

const commonConfig = {
  entry: ENTRY,
  module: {
    rules: [cssSourceRule({ minify: true })]
  },
  optimization: {
    minimize: true,
    minimizer: [
      new TerserPlugin({
        terserOptions: { format: { comments: false } },
        extractComments: false
      }),
      new CssMinimizerPlugin()
    ]
  }
};

/** Production build for one browser: bundle, copy statics, zip for the store. */
function targetConfig(browser) {
  return {
    mode: 'production',
    output: {
      path: path.resolve(__dirname, `dist-${browser}`),
      filename: '[name].js'
    },
    plugins: [
      new CleanWebpackPlugin(),
      definePlugin({ dev: false }),
      copyPlugin(browser),
      verifyAssetReferencesPlugin(),
      new ZipPlugin({
        filename: `currencyman-${browser}.zip`,
        pathPrefix: '',
        pathMapper: assetPath => assetPath,
        exclude: [/\.map$/, /\.DS_Store$/]
      })
    ]
  };
}

module.exports = browserTargets(
  browser => merge(commonConfig, targetConfig(browser)),
  'production'
);
