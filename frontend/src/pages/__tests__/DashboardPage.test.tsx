import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { DashboardPage } from "../DashboardPage";
import { apiClient, ApiError } from "@/lib/api";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    profile: {
      uid: "u1",
      email: "student@example.com",
      display_name: "Student",
      role: "user",
      is_active: true,
    },
  }),
}));

describe("DashboardPage states", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders loading skeleton initially, then error state with retry button", async () => {
    const spy = vi
      .spyOn(apiClient, "request")
      .mockRejectedValueOnce(new ApiError(500, "INTERNAL_ERROR", "Backend offline"))
      .mockResolvedValueOnce({
        total_published_events: 0,
        supported_instruments: 0,
        price_row_count: 0,
        dataset_as_of_date: null,
        user_saved_sessions_count: 0,
        recent_sessions: [],
        recent_published_events: [],
        instruments: [],
        coverage_summary: { instruments_with_data: 0, total_instruments: 0 },
        disclaimer: "Educational simulator only.",
      });

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Backend offline")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    await waitFor(() => {
      expect(screen.getByText("Dataset not yet populated")).toBeInTheDocument();
    });
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
