import { useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import { ShieldAlert, UserPlus } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Button, Card, Input } from "@/components/ui";

function friendlySignUpError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? "";
  switch (code) {
    case "auth/email-already-in-use":
      return "An account with this email already exists. Try signing in instead.";
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/weak-password":
      return "Password must be at least 6 characters.";
    case "auth/operation-not-allowed":
      return "Email/password sign-up is not enabled on this Firebase project.";
    default:
      return err instanceof Error ? err.message : "Account creation failed. Please try again.";
  }
}

export function SignUpPage() {
  const { firebaseUser, profile, loading, signup, authError } = useAuth();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  if (!loading && firebaseUser && profile) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!displayName.trim()) {
      setFormError("Display name is required.");
      return;
    }
    if (!email.trim()) {
      setFormError("Email address is required.");
      return;
    }
    if (password.length < 6) {
      setFormError("Password must be at least 6 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setFormError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      await signup(email, password, displayName);
    } catch (err) {
      setFormError(friendlySignUpError(err));
    } finally {
      setSubmitting(false);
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
            Create Student Account
          </h1>
          <p className="mt-1 text-xs text-ink-secondary">
            Register for MARKETFLOW Event Analysis &amp; Historical Replay
          </p>
        </div>

        <Card>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {(formError || authError) && (
              <div
                role="alert"
                className="rounded-md border border-negative/40 bg-negative/10 px-3 py-2 text-xs text-negative"
              >
                {formError || authError}
              </div>
            )}

            <Input
              label="Full name"
              type="text"
              autoComplete="name"
              placeholder="Aarav Mehta"
              maxLength={80}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
            />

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
              autoComplete="new-password"
              placeholder="Minimum 6 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />

            <Input
              label="Confirm password"
              type="password"
              autoComplete="new-password"
              placeholder="Re-enter password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />

            <Button type="submit" className="w-full" disabled={submitting}>
              <UserPlus className="h-3.5 w-3.5" />
              {submitting ? "Creating account..." : "Create account"}
            </Button>

            <div className="border-t border-border/70 pt-3 text-center text-xs text-ink-secondary">
              Already have an account?{" "}
              <Link to="/login" className="font-medium text-accent hover:underline">
                Sign in
              </Link>
            </div>
          </form>
        </Card>

        <div className="flex items-start gap-2 rounded-md border border-border bg-surface p-3 text-[11px] leading-relaxed text-ink-muted">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
          <span>
            New accounts are provisioned with standard learner access. Educational tool only — not
            a brokerage or investment advisory service.
          </span>
        </div>
      </div>
    </div>
  );
}
