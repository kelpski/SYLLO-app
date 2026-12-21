/**
 * NativeWind 4 (Tailwind 3) config.
 * Semantic colours resolve to CSS variables set at the app root by ThemeProvider (`vars()`),
 * so `bg-card`, `text-muted`, … follow the active light/dark theme automatically.
 *
 * TODO(stage2): `presets: [require("@syllo/design-tokens/nativewind")]`.
 */
const v = (name) => `rgb(var(--color-${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./features/**/*.{ts,tsx}"],
  presets: [require("nativewind/preset")],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        bg: v("bg"),
        "bg-muted": v("bg-muted"),
        card: v("card"),
        elevated: v("elevated"),
        border: v("border"),
        fg: v("text"),
        muted: v("text-muted"),
        subtle: v("text-subtle"),
        primary: { DEFAULT: v("primary"), pressed: v("primary-pressed") },
        accent: v("accent"),
        success: v("success"),
        warning: v("warning"),
        danger: v("danger"),
        info: v("info"),
        brand: {
          indigo: "#635BFF",
          hover: "#5148E5",
          lavender: "#B8A5FF",
          sky: "#58C4FF",
          mint: "#36D399",
          amber: "#F5B942",
          coral: "#FF5964",
        },
      },
      borderRadius: { card: "18px", sheet: "24px", control: "14px" },
      fontFamily: {
        sans: ["Inter_400Regular"],
        medium: ["Inter_500Medium"],
        semibold: ["Inter_600SemiBold"],
        bold: ["Inter_700Bold"],
      },
    },
  },
  plugins: [],
};
