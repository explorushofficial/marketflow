import type { ReactNode } from "react";

interface MetricCardProps {
  label: string;
  value: string;
  hint?: string;
  tone?: "neutral" | "positive" | "negative" | "accent";
  icon?: ReactNode;
}

const toneClasses: Record<NonNullable<MetricCardProps["tone"]>, string> = {
  neutral: "text-ink-primary",
  positive: "text-positive",
  negative: "text-negative",
  accent: "text-accent",
};

export function MetricCard({
  label,
  value,
  hint,
  tone = "neutral",
  icon,
}: MetricCardProps) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4 shadow-sm shadow-black/20">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary">
          {label}
        </span>
        {icon && <span className="text-accent/80">{icon}</span>}
      </div>
      <div className={`mt-2 text-2xl font-semibold tracking-tight tabular-nums ${toneClasses[tone]}`}>
        {value}
      </div>
      {hint && <p className="mt-1 text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}
