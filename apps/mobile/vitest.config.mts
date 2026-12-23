import { defineConfig } from "vitest/config";

/**
 * Vitest runs the pure TypeScript logic (offline queue, focus timer, auth storage, API error
 * mapping, widget snapshot). React Native components are not rendered here.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["lib/__tests__/*.test.ts", "lib/**/__tests__/**/*.test.ts", "modules/**/__tests__/**/*.test.ts", "widgets/**/__tests__/**/*.test.ts"],
  },
});
