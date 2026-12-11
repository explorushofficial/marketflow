import { BrowserRouter, Route, Routes } from "react-router-dom";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { AppShell } from "@/components/layout/AppShell";
import { Card, ToastProvider } from "@/components/ui";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { LoginPage } from "@/pages/LoginPage";
import { NotFoundPage } from "@/pages/NotFoundPage";

function PlaceholderPage({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <Card title={title} subtitle={subtitle}>
      <p className="text-xs text-ink-secondary">
        Authenticated module shell ready. Implementation proceeds in the upcoming phase.
      </p>
    </Card>
  );
}

function AuthenticatedShell({
  title,
  breadcrumbs,
  requireAdmin = false,
  children,
}: {
  title: string;
  breadcrumbs: { label: string; to?: string }[];
  requireAdmin?: boolean;
  children: React.ReactNode;
}) {
  const { profile, isWakingUp, logout } = useAuth();

  return (
    <ProtectedRoute requireAdmin={requireAdmin}>
      <AppShell
        title={title}
        breadcrumbs={breadcrumbs}
        user={
          profile
            ? {
                uid: profile.uid,
                email: profile.email,
                display_name: profile.display_name,
                role: profile.role,
              }
            : null
        }
        asOfDate={null}
        isWakingUp={isWakingUp}
        onLogout={() => {
          void logout();
        }}
      >
        {children}
      </AppShell>
    </ProtectedRoute>
  );
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/"
              element={
                <AuthenticatedShell
                  title="Dashboard"
                  breadcrumbs={[{ label: "Dashboard" }]}
                >
                  <PlaceholderPage
                    title="Dashboard"
                    subtitle="Module 2 overview"
                  />
                </AuthenticatedShell>
              }
            />
            <Route
              path="/events"
              element={
                <AuthenticatedShell
                  title="Event Library"
                  breadcrumbs={[{ label: "Home", to: "/" }, { label: "Event Library" }]}
                >
                  <PlaceholderPage
                    title="Event Library"
                    subtitle="Module 3 published macro & corporate events"
                  />
                </AuthenticatedShell>
              }
            />
            <Route
              path="/impact"
              element={
                <AuthenticatedShell
                  title="Event Impact Explorer"
                  breadcrumbs={[{ label: "Home", to: "/" }, { label: "Impact Explorer" }]}
                >
                  <PlaceholderPage
                    title="Event Impact Explorer"
                    subtitle="Module 4 quantitative event study"
                  />
                </AuthenticatedShell>
              }
            />
            <Route
              path="/replay"
              element={
                <AuthenticatedShell
                  title="Historical Replay"
                  breadcrumbs={[{ label: "Home", to: "/" }, { label: "Historical Replay" }]}
                >
                  <PlaceholderPage
                    title="Historical Replay"
                    subtitle="Module 5 bar-by-bar paper trading simulator"
                  />
                </AuthenticatedShell>
              }
            />
            <Route
              path="/journal"
              element={
                <AuthenticatedShell
                  title="Decision Journal"
                  breadcrumbs={[{ label: "Home", to: "/" }, { label: "Decision Journal" }]}
                >
                  <PlaceholderPage
                    title="Decision Journal"
                    subtitle="Module 6 pre/post-replay reflections"
                  />
                </AuthenticatedShell>
              }
            />
            <Route
              path="/admin"
              element={
                <AuthenticatedShell
                  title="Data Administration"
                  breadcrumbs={[{ label: "Home", to: "/" }, { label: "Data Administration" }]}
                  requireAdmin
                >
                  <PlaceholderPage
                    title="Data Administration"
                    subtitle="Module 7 CSV import, instruments & events editorial workflow"
                  />
                </AuthenticatedShell>
              }
            />
            <Route
              path="/settings"
              element={
                <AuthenticatedShell
                  title="Settings & Profile"
                  breadcrumbs={[{ label: "Home", to: "/" }, { label: "Settings" }]}
                >
                  <PlaceholderPage
                    title="Settings"
                    subtitle="Module 8 profile & methodology"
                  />
                </AuthenticatedShell>
              }
            />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
