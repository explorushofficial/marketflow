import { Input } from "./Input";

interface DateRangeProps {
  fromDate: string;
  toDate: string;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
  fromLabel?: string;
  toLabel?: string;
}

export function DateRange({
  fromDate,
  toDate,
  onFromChange,
  onToChange,
  fromLabel = "From date",
  toLabel = "To date",
}: DateRangeProps) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Input
        type="date"
        label={fromLabel}
        value={fromDate}
        onChange={(e) => onFromChange(e.target.value)}
      />
      <Input
        type="date"
        label={toLabel}
        value={toDate}
        onChange={(e) => onToChange(e.target.value)}
      />
    </div>
  );
}
