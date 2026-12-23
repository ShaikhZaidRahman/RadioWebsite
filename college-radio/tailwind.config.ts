import type { Config } from "tailwindcss";
// iLEAD Radio design tokens: colours, type scale, spacing, radii and motion.
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      // Colours are CSS variables (see globals.css) so light/dark and each coloured section restyle the same components.
      colors: Object.fromEntries(["primary", "on-primary", "primary-soft", "secondary", "on-secondary", "secondary-soft", "surface", "surface-container-low", "surface-container", "surface-container-high", "on-surface", "on-surface-muted", "outline", "outline-variant", "live-signal", "on-live-signal"].map(n => [n, `rgb(var(--c-${n}) / <alpha-value>)`])),
      borderRadius: { none: "0px", sm: "10px", DEFAULT: "14px", md: "24px", lg: "32px", full: "9999px" },
      spacing: { "gutter-xs": "4px", "gutter-sm": "8px", "gutter-md": "12px", "gutter-lg": "16px", "gutter-xl": "24px", section: "32px", "page-margin": "max(clamp(1rem, 5vw, 4rem), calc((100vw - 1280px) / 2))" },
      fontFamily: {
        display: ['"Hubot Sans Variable"', '"Hubot Sans"', "system-ui", "sans-serif"], headline: ['"Hubot Sans Variable"', '"Hubot Sans"', "system-ui", "sans-serif"],
        title: ['"Commissioner Variable"', "Commissioner", "system-ui", "sans-serif"], body: ['"Commissioner Variable"', "Commissioner", "system-ui", "sans-serif"], label: ['"Commissioner Variable"', "Commissioner", "system-ui", "sans-serif"],
        mono: ['"Reddit Mono Variable"', '"Reddit Mono"', "ui-monospace", "Menlo", "Consolas", "monospace"],
      },
      fontSize: {
        "display-lg": ["44px", { lineHeight: "48px", letterSpacing: "-0.8px", fontWeight: "800" }],
        "display-lg-mobile": ["32px", { lineHeight: "36px", letterSpacing: "-0.5px", fontWeight: "800" }],
        "headline-lg": ["28px", { lineHeight: "32px", letterSpacing: "-0.3px", fontWeight: "700" }],
        "headline-md": ["22px", { lineHeight: "26px", letterSpacing: "-0.2px", fontWeight: "700" }],
        "title-lg": ["18px", { lineHeight: "24px", letterSpacing: "0px", fontWeight: "700" }],
        "title-md": ["16px", { lineHeight: "22px", letterSpacing: "0px", fontWeight: "600" }],
        "body-md": ["14px", { lineHeight: "21px", letterSpacing: "0px", fontWeight: "400" }],
        "body-sm": ["13px", { lineHeight: "18px", letterSpacing: "0.1px", fontWeight: "400" }],
        "label-lg": ["14px", { lineHeight: "18px", letterSpacing: "0.2px", fontWeight: "600" }],
        "label-sm": ["12px", { lineHeight: "16px", letterSpacing: "0.8px", fontWeight: "600" }],
        "mono-sm": ["12px", { lineHeight: "16px", letterSpacing: "0.3px", fontWeight: "500" }],
      },
      transitionDuration: { "state-change": "100ms", "surface-enter": "220ms" },
      transitionTimingFunction: { "state-change": "ease-out", "surface-enter": "cubic-bezier(0.2, 0, 0, 1)" },
    },
  },
  plugins: [],
} satisfies Config;
