import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  children: ReactNode;
}

const variantStyles: Record<Variant, string> = {
  primary:
    "bg-accent text-white font-medium hover:bg-accent-hover shadow-sm shadow-accent/20 disabled:opacity-50",
  secondary:
    "border border-border-strong bg-surface-elevated text-ink-primary hover:bg-surface-hover disabled:opacity-50",
  ghost:
    "text-ink-secondary hover:bg-surface-elevated hover:text-ink-primary disabled:opacity-50",
  danger:
    "border border-negative/40 bg-negative/15 text-negative hover:bg-negative/25 disabled:opacity-50",
};

const sizeStyles: Record<Size, string> = {
  sm: "px-2.5 py-1.5 text-xs",
  md: "px-3.5 py-2 text-sm",
};

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  type = "button",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed ${variantStyles[variant]} ${sizeStyles[size]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
