import { useState, type FormEvent } from "react";
import { KeyRound, LogOut, Save, ShieldAlert } from "lucide-react";
import { Badge, Button, Card, Input, useToast } from "@/components/ui";
import { useAuth } from "@/contexts/AuthContext";
import { apiClient, ApiError } from "@/lib/api";

export function SettingsPage() {
  const { profile, refreshProfile, requestPasswordReset, logout } = useAuth();
  const { pushToast } = useToast();
  const [displayName, setDisplayName] = useState(profile?.display_name || "");
  const [saving, setSaving] = useState(false);

  const handleSaveName = async (e: FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      pushToast("Display name cannot be blank.", "error");
      return;
    }
    setSaving(true);
    try {
      await apiClient.request("/api/auth/me", {
        method: "PATCH",
        body: { display_name: displayName.trim() },
      });
      await refreshProfile();
      pushToast("Display name updated.", "success");
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : "Failed to update profile.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordReset = async () => {
    if (!profile?.email) return;
    try {
      await requestPasswordReset(profile.email);
      pushToast(`Password reset email sent to ${profile.email}.`, "success");
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : "Failed to send password reset email.",
        "error"
      );
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <Card title="Profile &amp; Account" subtitle="Manage your display name and authentication">
        <form onSubmit={handleSaveName} className="space-y-4 text-xs">
          <div className="flex items-center justify-between rounded border border-border bg-canvas px-3 py-2.5">
            <div>
              <div className="text-ink-muted">Email</div>
              <div className="font-medium text-ink-primary">{profile?.email}</div>
            </div>
            <Badge tone={profile?.role === "admin" ? "accent" : "info"}>
              {profile?.role || "user"}
            </Badge>
          </div>

          <Input
            label="Display Name"
            value={displayName}
            maxLength={80}
            onChange={(e) => setDisplayName(e.target.value)}
            required
          />

          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={saving}>
              <Save className="h-3.5 w-3.5" />
              {saving ? "Saving..." : "Save Display Name"}
            </Button>
            <Button variant="secondary" onClick={() => void handlePasswordReset()}>
              <KeyRound className="h-3.5 w-3.5" />
              Send Password Reset Email
            </Button>
            <Button variant="danger" onClick={() => void logout()}>
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </Button>
          </div>
        </form>
      </Card>

      <Card title="Methodology &amp; Educational Disclaimers">
        <div className="space-y-2.5 text-xs leading-relaxed text-ink-secondary">
          <div className="flex items-start gap-2 text-warning">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              MARKETFLOW is an educational Indian equity event-study and historical paper-trading
              simulator. It is not a live trading terminal, brokerage, or investment advisor.
            </span>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-ink-muted">
            <li>
              <strong>No Causation Claims:</strong> Historical association between events and price
              moves does not establish causation, and past performance does not predict future
              outcomes.
            </li>
            <li>
              <strong>Event Day 0 Rule:</strong> Events during NSE regular trading hours use that
              session as Day 0; non-trading days or announcements after 15:30 IST anchor to the next
              trading session.
            </li>
            <li>
              <strong>Market-Adjusted CAR:</strong> Computed as the cumulative sum of daily stock
              minus benchmark returns on paired trading dates (not an OLS market-model beta CAR).
            </li>
            <li>
              <strong>Replay Gross P&amp;L:</strong> All paper-trade figures are gross, before
              brokerage, STT, GST, stamp duty, or slippage, and execute at the next session&apos;s
              open without look-ahead.
            </li>
          </ul>
        </div>
      </Card>
    </div>
  );
}
