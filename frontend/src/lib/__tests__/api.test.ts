import { describe, expect, it, vi } from "vitest";
import { ApiClient, ApiError } from "../api";

describe("ApiClient", () => {
  it("parses structured backend errors and triggers unauthorized handler on 401", async () => {
    const onUnauthorized = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "INVALID_TOKEN",
            message: "Token expired.",
            details: {},
          },
        }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = new ApiClient("http://localhost:8000");
    client.configureAuth(async () => "bad-token", onUnauthorized);

    await expect(client.request("/api/dashboard")).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("retries transient 503 cold-start errors on GET", async () => {
    const wakingStates: boolean[] = [];
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("Service Unavailable", { status: 503 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "ok" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );
    vi.stubGlobal("fetch", fetchMock);

    const client = new ApiClient("http://localhost:8000");
    client.configureWakingListener((waking) => wakingStates.push(waking));

    const res = await client.request<{ status: string }>("/health", { maxRetries: 2 });
    expect(res.status).toBe("ok");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(wakingStates).toContain(true);
    expect(wakingStates[wakingStates.length - 1]).toBe(false);
    vi.unstubAllGlobals();
  });
});
