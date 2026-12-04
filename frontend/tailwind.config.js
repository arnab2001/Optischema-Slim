/** @type {import('tailwindcss').Config} */
const colors = require("tailwindcss/colors");

// Palette rationale
// - slate/gray  -> "graphite": cool neutral chrome. Every existing slate-* class in the
//                  app re-skins through this one scale, so light/dark pairs stay coherent.
// - blue/sky/indigo -> "pg": the single interaction accent, derived from PostgreSQL's
//                  elephant blue rather than a stock violet. It means "you can act here".
// - amber/yellow -> "heat": where database time is being spent (cost, slow, caution).
// - green/emerald -> "faster": a measured improvement.
// - red/rose     -> "slower": a regression or a destructive action.
const graphite = {
  50: "#f6f7f9",
  100: "#eef0f3",
  200: "#e1e4e9",
  300: "#c8cdd5",
  400: "#98a0ab",
  500: "#6b7380",
  600: "#4e5561",
  700: "#30353d",
  800: "#1c1f24",
  900: "#141619",
  950: "#0c0d0f",
};

const pg = {
  50: "#eef6fc",
  100: "#d9eaf7",
  200: "#b6d5ef",
  300: "#87b9e3",
  400: "#5fa0da",
  500: "#3a80c4",
  600: "#2c68a8",
  700: "#255489",
  800: "#22476f",
  900: "#1f3c5c",
  950: "#14263c",
};

module.exports = {
  content: [
    "./index.html",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        slate: graphite,
        gray: graphite,
        zinc: graphite,
        neutral: graphite,
        blue: pg,
        sky: pg,
        indigo: pg,
        yellow: colors.amber,
        amber: colors.amber,
        green: colors.emerald,
        emerald: colors.emerald,
        rose: colors.red,
      },
      fontFamily: {
        sans: ['"Inter Variable"', "Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono Variable"', "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      fontSize: {
        "2xs": ["0.6875rem", { lineHeight: "1rem" }],
      },
      borderRadius: {
        lg: "0.5rem",
        xl: "0.625rem",
        "2xl": "0.75rem",
      },
      boxShadow: {
        // Elevation is expressed by a hairline plus a short, tight shadow. No glows.
        sm: "0 1px 0 0 rgb(0 0 0 / 0.04)",
        DEFAULT: "0 1px 2px 0 rgb(0 0 0 / 0.06)",
        md: "0 4px 12px -2px rgb(0 0 0 / 0.10)",
        lg: "0 8px 24px -6px rgb(0 0 0 / 0.16)",
        xl: "0 12px 32px -8px rgb(0 0 0 / 0.22)",
        "2xl": "0 24px 48px -12px rgb(0 0 0 / 0.35)",
      },
      transitionDuration: {
        DEFAULT: "140ms",
      },
      keyframes: {
        "wb-enter": {
          from: { opacity: "0", transform: "translateY(4px)" },
          to: { opacity: "1", transform: "none" },
        },
        "wb-progress": {
          "0%": { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(250%)" },
        },
      },
      animation: {
        "wb-enter": "wb-enter 160ms cubic-bezier(.2,.8,.2,1) both",
        "wb-progress": "wb-progress 900ms cubic-bezier(.4,0,.2,1) infinite",
      },
    },
  },
  plugins: [require("@tailwindcss/typography"), require("tailwindcss-animate")],
};
