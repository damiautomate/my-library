import type { Config } from "tailwindcss";

const rgb = (varName: string) => `rgb(var(${varName}) / <alpha-value>)`;

const config: Config = {
  content: [
    "./src/app/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
    "./src/contexts/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        surface: rgb("--c-surface"),
        parchment: {
          50: rgb("--c-parchment-50"),
          100: rgb("--c-parchment-100"),
          200: rgb("--c-parchment-200"),
          300: rgb("--c-parchment-300"),
          400: rgb("--c-parchment-400"),
        },
        ink: {
          400: rgb("--c-ink-400"),
          500: rgb("--c-ink-500"),
          600: rgb("--c-ink-600"),
          700: rgb("--c-ink-700"),
          800: rgb("--c-ink-800"),
          900: rgb("--c-ink-900"),
        },
        oxblood: {
          50: rgb("--c-accent-50"),
          100: rgb("--c-accent-100"),
          400: rgb("--c-accent-400"),
          600: rgb("--c-accent-600"),
          700: rgb("--c-accent-700"),
          800: rgb("--c-accent-800"),
        },
        forest: {
          50: rgb("--c-forest-50"),
          100: rgb("--c-forest-100"),
          400: rgb("--c-forest-400"),
          600: rgb("--c-forest-600"),
          700: rgb("--c-forest-700"),
          800: rgb("--c-forest-800"),
        },
        gold: {
          50: rgb("--c-gold-50"),
          400: rgb("--c-gold-400"),
          500: rgb("--c-gold-500"),
          600: rgb("--c-gold-600"),
        },
      },
      fontFamily: {
        display: ["var(--font-serif-display)", "Georgia", "serif"],
        sans: ["var(--font-sans-ui)", "system-ui", "-apple-system", "sans-serif"],
        mono: ["var(--font-mono-code)", "ui-monospace", "monospace"],
      },
      letterSpacing: {
        tightest: "-0.03em",
      },
      boxShadow: {
        paper:
          "0 1px 2px rgba(15, 23, 42, 0.04), 0 4px 14px rgba(15, 23, 42, 0.035)",
        "paper-lg":
          "0 4px 12px rgba(15, 23, 42, 0.07), 0 16px 36px rgba(15, 23, 42, 0.08)",
        "book-cover":
          "0 6px 18px rgba(15, 23, 42, 0.14), 0 1px 3px rgba(15, 23, 42, 0.10)",
        "inset-warm": "inset 0 1px 2px rgba(15, 23, 42, 0.04)",
      },
    },
  },
  plugins: [],
};

export default config;
