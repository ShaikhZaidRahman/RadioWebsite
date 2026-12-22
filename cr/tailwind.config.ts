import type { Config } from "tailwindcss";
// iLEAD Radio Control Room design system: studio surfaces, crimson actions, navy tags; red/amber/green only for operational status.
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        primary: "#6A1B1B", "on-primary": "#FFF8F8", "primary-soft": "#FFB3AE",
        secondary: "#0A2342", "secondary-soft": "#B2C7EF",
        surface: "#121212", "surface-low": "#1C1B1B", "surface-mid": "#242222", "surface-high": "#313030",
        "on-surface": "#FFF8F8", muted: "#C8C6C5", subtle: "#A3A1A0", outline: "#616161", line: "#313030",
        "status-red": "#DC2626", "red-bg": "#3B1212", "red-text": "#FCA5A5",
        "status-amber": "#D97706", "amber-bg": "#332208", "amber-text": "#FCD34D",
        "status-green": "#15803D", "green-bg": "#0D2B1A", "green-text": "#86EFAC",
      },
      fontFamily: {
        display: ['"Hubot Sans Variable"', '"Hubot Sans"', "system-ui", "sans-serif"],
        sans: ['"Commissioner Variable"', "Commissioner", "system-ui", "sans-serif"],
        mono: ['"Reddit Mono Variable"', '"Reddit Mono"', "ui-monospace", "Menlo", "Consolas", "monospace"],
      },
    },
  },
  plugins: [],
};
export default config;
