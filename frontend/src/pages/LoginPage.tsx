import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { Lock, Mail, ShieldAlert } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Button, Card, Input } from "@/components/ui";

function friendlyFirebaseError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Invalid email or password. Please verify your credentials.";
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/too-many-requests":
      return "Too many failed attempts. Wait a few minutes before retrying.";
    case "auth/user-disabled":
      return "This account has been disabled.";
    default:
      return err instanceof Error ? err.message : "Sign-in failed. Please try again.";
  }
}

export function LoginPage() {
  const { firebaseUser, profile, loading, login, sessionNotice, authError, requestPasswordReset } =
    useAuth();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from || "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [resetMessage, setResetMessage] = useState<string | null>(null);

  if (!loading && firebaseUser && profile) {
    return <Navigate to={from} replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setResetMessage(null);
    if (!email.trim() || !password) {
      setFormError("Email and password are required.");
      return;
    }
    setSubmitting(true);
    try {
      await login(email, password);
    } catch (err) {
      setFormError(friendlyFirebaseError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = async () => {
    setFormError(null);
    setResetMessage(null);
    if (!email.trim()) {
      setFormError("Enter your email address first to request a password reset.");
      return;
    }
    try {
      await requestPasswordReset(email);
      setResetMessage("If an account exists for that email, a password reset email has been sent.");
    } catch (err) {
      setFormError(friendlyFirebaseError(err));
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-md space-y-4">
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-md border border-accent/40 bg-accent-muted text-sm font-bold text-accent">
            MF
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-ink-primary">
            MARKETFLOW
          </h1>
          <p className="mt-1 text-xs text-ink-secondary">
            Event-Driven Indian Equity Analysis &amp; Historical Replay Simulator
          </p>
        </div>

        <Card>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {sessionNotice && (
              <div
                role="status"
                className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning"
              >
                {sessionNotice}
              </div>
            )}

            {(formError || authError) && (
              <div
                role="alert"
                className="rounded-md border border-negative/40 bg-negative/10 px-3 py-2 text-xs text-negative"
              >
                {formError || authError}
              </div>
            )}

            {resetMessage && (
              <div
                role="status"
                className="rounded-md border border-positive/40 bg-positive/10 px-3 py-2 text-xs text-positive"
              >
                {resetMessage}
              </div>
            )}

            <Input
              label="Email address"
              type="email"
              autoComplete="email"
              placeholder="student@university.edu"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />

            <Input
              label="Password"
              type="password"
              autoComplete="current-password"
              placeholder="Enter password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />

            <Button type="submit" className="w-full" disabled={submitting}>
              <Lock className="h-3.5 w-3.5" />
              {submitting ? "Signing in..." : "Sign in"}
            </Button>

            <div className="flex items-center justify-between pt-1 text-xs">
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1 text-ink-secondary hover:text-accent"
              >
                <Mail className="h-3 w-3" />
                Reset password
              </button>
              <Link to="/signup" className="font-medium text-accent hover:underline">
                Create account
              </Link>
            </div>
          </form>
        </Card>

        <div className="flex items-start gap-2 rounded-md border border-border bg-surface p-3 text-[11px] leading-relaxed text-ink-muted">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
          <span>
            Educational tool only. MARKETFLOW is not a live trading terminal, brokerage, or
            investment advisory service. Historical association does not establish causation.
          </span>
        </div>
      </div>
    </div>
  );
}
