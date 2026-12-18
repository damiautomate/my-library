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
        parchment: {
          50: rgb("--c-parchment-50"),
          100: rgb("--c-parchment-100"),
          200: rgb("--c-parchment-200"),
          300: rgb("--c-parchment-300"),
          400: rgb("--c-parchment-400"),
        },
        ink: {
          500: rgb("--c-ink-500"),
          600: rgb("--c-ink-600"),
          700: rgb("--c-ink-700"),
          800: rgb("--c-ink-800"),
          900: rgb("--c-ink-900"),
        },
        oxblood: {
          50: rgb("--c-oxblood-50"),
          400: rgb("--c-oxblood-400"),
          600: rgb("--c-oxblood-600"),
          700: rgb("--c-oxblood-700"),
          800: rgb("--c-oxblood-800"),
        },
        forest: {
          50: rgb("--c-forest-50"),
          400: rgb("--c-forest-400"),
          600: rgb("--c-forest-600"),
          700: rgb("--c-forest-700"),
          800: rgb("--c-forest-800"),
        },
        gold: {
          400: rgb("--c-gold-400"),
          500: rgb("--c-gold-500"),
          600: rgb("--c-gold-600"),
        },
      },
      fontFamily: {
        display: ["var(--font-fraunces)", "Georgia", "serif"],
        sans: ["var(--font-plex-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-plex-mono)", "ui-monospace", "monospace"],
      },
      letterSpacing: {
        tightest: "-0.04em",
      },
      boxShadow: {
        "paper": "0 1px 2px rgba(26, 20, 16, 0.05), 0 4px 16px rgba(26, 20, 16, 0.08)",
        "paper-lg": "0 2px 4px rgba(26, 20, 16, 0.07), 0 12px 32px rgba(26, 20, 16, 0.14)",
        "inset-warm": "inset 0 1px 2px rgba(26, 20, 16, 0.06)",
      },
      backgroundImage: {
        "paper-grain":
          "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.1  0 0 0 0 0.08  0 0 0 0 0.06  0 0 0 0.5 0'/></filter><rect width='100%' height='100%' filter='url(%23n)' opacity='0.55'/></svg>\")",
      },
    },
  },
  plugins: [],
};

export default config;
