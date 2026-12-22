import type { Config } from "tailwindcss";
// Tokens from the iLEAD Radio design system ("Gig-Poster Studio"): colours, type scale, spacing, radii and motion.
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        "studio-black": "#121212", "college-crimson": "#6A1B1B", "college-navy": "#0A2342", "warm-cream": "#FFF8F8",
        primary: "#6A1B1B", "on-primary": "#FFF8F8", "primary-soft": "#FFB3AE",
        secondary: "#0A2342", "on-secondary": "#FFF8F8", "secondary-soft": "#B2C7EF",
        surface: "#121212", "surface-container-low": "#1C1B1B", "surface-container": "#242222", "surface-container-high": "#313030",
        "on-surface": "#FFF8F8", "on-surface-muted": "#C8C6C5", outline: "#616161", "outline-variant": "#313030",
        "live-signal": "#BA1A1A", "on-live-signal": "#FFF8F8",
      },
      borderRadius: { none: "0px", sm: "4px", DEFAULT: "8px", md: "12px", lg: "16px", full: "9999px" },
      spacing: { "gutter-xs": "4px", "gutter-sm": "8px", "gutter-md": "12px", "gutter-lg": "16px", "gutter-xl": "24px", section: "32px", "page-margin": "clamp(1rem, 3vw, 3rem)" },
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
