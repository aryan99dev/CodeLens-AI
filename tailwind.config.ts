import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#09090B",
        panel: "#111114",
        elevated: "#17171B",
        edge: "#27272A",
        "edge-soft": "#1E1E22",
        ink: "#F4F4F5",
        muted: "#A1A1AA",
        faint: "#71717A",
        accent: {
          DEFAULT: "#38BDF8",
          soft: "rgba(56, 189, 248, 0.12)",
          strong: "rgba(56, 189, 248, 0.28)",
        },
        emerald: {
          DEFAULT: "#10B981",
          soft: "rgba(16, 185, 129, 0.12)",
        },
        amber: {
          DEFAULT: "#F59E0B",
          soft: "rgba(245, 158, 11, 0.12)",
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "JetBrains Mono", "monospace"],
      },
      fontSize: {
        "2xs": ["10px", { lineHeight: "14px" }],
      },
      borderColor: {
        DEFAULT: "#27272A",
      },
      boxShadow: {
        panel: "0 24px 60px rgba(0, 0, 0, 0.45)",
        glow: "0 0 0 1px rgba(56, 189, 248, 0.45), 0 0 24px rgba(56, 189, 248, 0.18)",
      },
      keyframes: {
        "fade-up": {
          from: { opacity: "0", transform: "translateY(6px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        shimmer: {
          "0%": { backgroundPosition: "-500px 0" },
          "100%": { backgroundPosition: "500px 0" },
        },
        "pulse-ring": {
          "0%": { boxShadow: "0 0 0 0 rgba(56, 189, 248, 0.35)" },
          "100%": { boxShadow: "0 0 0 8px rgba(56, 189, 248, 0)" },
        },
      },
      animation: {
        "fade-up": "fade-up 0.35s ease-out both",
        shimmer: "shimmer 1.8s linear infinite",
        "pulse-ring": "pulse-ring 1.2s ease-out",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
