import { useId, type InputHTMLAttributes } from "react";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export function Input({
  label,
  error,
  hint,
  id,
  className = "",
  ...rest
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;

  return (
    <div className="flex flex-col gap-1">
      {label && (
        <label htmlFor={inputId} className="text-xs font-medium text-ink-secondary">
          {label}
        </label>
      )}
      <input
        id={inputId}
        className={`w-full rounded-md border bg-canvas px-3 py-2 text-sm text-ink-primary placeholder:text-ink-muted focus:border-accent focus:outline-none disabled:opacity-60 ${
          error ? "border-negative" : "border-border"
        } ${className}`}
        aria-invalid={Boolean(error)}
        {...rest}
      />
      {error && <span className="text-xs text-negative">{error}</span>}
      {!error && hint && <span className="text-xs text-ink-muted">{hint}</span>}
    </div>
  );
}
