/**
 * Metro config for the pnpm + Turborepo monorepo.
 *
 * `expo/metro-config` auto-detects the workspace root (SDK 52+) and adds it to `watchFolders`
 * and `resolver.nodeModulesPaths`, and supports pnpm's isolated (symlinked) layout. We make
 * that explicit so `@syllo/*` workspace packages, which ship TypeScript source
 * (`"exports": { ".": "./src/index.ts" }`), always resolve and hot-reload.
 */
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");
const { withNativeWind } = require("nativewind/metro");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");

const config = getDefaultConfig(projectRoot);

config.watchFolders = Array.from(new Set([...(config.watchFolders ?? []), workspaceRoot]));
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
];
// Workspace packages use `exports` maps; keep package-exports resolution on (default in SDK 53+).
config.resolver.unstable_enablePackageExports = true;

module.exports = withNativeWind(config, { input: "./global.css" });
