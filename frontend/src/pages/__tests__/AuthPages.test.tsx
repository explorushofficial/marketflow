import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LoginPage } from "../LoginPage";
import { SignUpPage } from "../SignUpPage";

const mockLogin = vi.fn();
const mockSignup = vi.fn();
const mockReset = vi.fn();

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    firebaseUser: null,
    profile: null,
    loading: false,
    authError: null,
    sessionNotice: null,
    login: mockLogin,
    signup: mockSignup,
    requestPasswordReset: mockReset,
  }),
}));

describe("LoginPage & SignUpPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders link to /signup on LoginPage", () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );
    const link = screen.getByRole("link", { name: /create account/i });
    expect(link).toHaveAttribute("href", "/signup");
  });

  it("validates password mismatch and submits signup cleanly", async () => {
    render(
      <MemoryRouter>
        <SignUpPage />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: "Aarav Mehta" } });
    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: "aarav@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: "Pass1234" } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: "Different" },
    });
    fireEvent.click(screen.getByRole("button", { name: /create account/i }));

    expect(await screen.findByText(/passwords do not match/i)).toBeInTheDocument();
    expect(mockSignup).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: "Pass1234" },
    });
    fireEvent.click(screen.getByRole("button", { name: /create account/i }));

    await waitFor(() => {
      expect(mockSignup).toHaveBeenCalledWith("aarav@example.com", "Pass1234", "Aarav Mehta");
    });
  });
});
