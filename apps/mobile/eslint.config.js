// ESLint 9 flat config (Expo preset: React, React Hooks, import, TypeScript).
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["dist/*", "android/*", "ios/*", ".expo/*", "expo-env.d.ts", "modules/*/android/*", "modules/*/ios/*"],
  },
]);
