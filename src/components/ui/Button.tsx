"use client";

import clsx from "clsx";
import { ButtonHTMLAttributes, forwardRef } from "react";

type Variant = "primary" | "ghost" | "outline" | "danger";
type Size = "sm" | "md" | "lg";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-oxblood-600 text-white hover:bg-oxblood-700 active:bg-oxblood-800 border-transparent shadow-sm",
  ghost:
    "bg-transparent text-ink-700 hover:bg-parchment-100 hover:text-ink-900 border-transparent",
  outline:
    "bg-surface text-ink-800 border-ink-500/20 hover:bg-parchment-100 hover:border-ink-500/30 shadow-[0_1px_2px_rgba(15,23,42,0.03)]",
  danger:
    "bg-transparent text-red-600 border-red-500/30 hover:bg-red-500/10",
};

const SIZES: Record<Size, string> = {
  sm: "px-3 py-1.5 text-xs rounded-lg",
  md: "px-4 py-2 text-sm rounded-lg",
  lg: "px-5 py-2.5 text-sm rounded-xl",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    { variant = "primary", size = "md", className, children, ...rest },
    ref,
  ) {
    return (
      <button
        ref={ref}
        className={clsx(
          "inline-flex items-center justify-center gap-2 border font-sans font-medium transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-50",
          VARIANTS[variant],
          SIZES[size],
          className,
        )}
        {...rest}
      >
        {children}
      </button>
    );
  },
);
