/**
 * Babel config.
 * - `jsxImportSource: "nativewind"` + `nativewind/babel` enable `className` on RN components.
 * - babel-preset-expo automatically appends the `react-native-worklets/plugin` (Reanimated 4)
 *   when react-native-worklets is installed, so it is not listed here.
 * - The `"widget"` directive used by expo-widgets layouts is handled by babel-preset-expo too.
 */
module.exports = function (api) {
  api.cache(true);
  return {
    presets: [["babel-preset-expo", { jsxImportSource: "nativewind" }], "nativewind/babel"],
  };
};
