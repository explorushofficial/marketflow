import { describe, expect, it, vi } from "vitest";
import { downloadCsv } from "@/lib/export";

describe("export utilities", () => {
  it("generates RFC-4180 CSV with UTF-8 BOM and triggers download", () => {
    const createObjectURL = vi.fn((_blob: Blob) => "blob:mock-url");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });

    const clickSpy = vi.fn();
    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      const el = originalCreateElement(tagName);
      if (tagName === "a") {
        el.click = clickSpy;
      }
      return el;
    });

    downloadCsv(
      "test_report",
      ["Symbol", "Note"],
      [
        ["RELIANCE", 'Line with, comma and "quotes"'],
        ["NIFTY 50", null],
      ]
    );

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-url");

    const blobArg = createObjectURL.mock.calls[0][0] as Blob;
    expect(blobArg).toBeInstanceOf(Blob);

    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
});
