/**
 * NativeWind 4 (Tailwind 3) config. Colours, radii, spacing and type come from the shared
 * `@syllo/design-tokens/nativewind` preset; semantic colours resolve to `--syllo-*` CSS
 * variables set at the app root by ThemeProvider (`vars(nativeCssVariables[scheme])`).
 * Tailwind loads TS configs (and their TS imports) through jiti.
 */
import { nativewindPreset } from "@syllo/design-tokens/nativewind";
import type { Config } from "tailwindcss";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const nativewind = require("nativewind/preset");

export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./features/**/*.{ts,tsx}"],
  presets: [nativewind, nativewindPreset],
  darkMode: "class",
  theme: { extend: { fontFamily: { sans: ["Inter_400Regular"] } } },
  plugins: [],
} satisfies Config;
