import { describe, expect, it } from "vitest";
import {
  formatDateISO,
  formatIndianNumber,
  formatINR,
  formatPercent,
  formatPercentagePoints,
  formatRatio,
} from "../format";

describe("format helpers", () => {
  it("formats INR with Indian grouping", () => {
    expect(formatINR(100000)).toBe("₹1,00,000.00");
    expect(formatINR(1234567.5)).toBe("₹12,34,567.50");
    expect(formatINR(null)).toBe("—");
  });

  it("formats Indian integers and percentages", () => {
    expect(formatIndianNumber(2543210)).toBe("25,43,210");
    expect(formatPercent(0.0523)).toBe("+5.23%");
    expect(formatPercent(-0.015)).toBe("-1.50%");
    expect(formatPercentagePoints(0.0245)).toBe("+2.45 pp");
    expect(formatRatio(1.854)).toBe("1.85x");
    expect(formatDateISO("2025-03-14T10:00:00Z")).toBe("2025-03-14");
  });
});
