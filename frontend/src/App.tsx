import { useCallback, useEffect, useState } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { AppShell } from "@/components/layout/AppShell";
import { Card, ToastProvider } from "@/components/ui";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { apiClient } from "@/lib/api";
import { AdminPage } from "@/pages/AdminPage";
import { DashboardPage } from "@/pages/DashboardPage";
import { EventDetailPage } from "@/pages/EventDetailPage";
import { EventsPage } from "@/pages/EventsPage";
import { ImpactExplorerPage } from "@/pages/ImpactExplorerPage";
import { JournalPage } from "@/pages/JournalPage";
import { LoginPage } from "@/pages/LoginPage";
import { NotFoundPage } from "@/pages/NotFoundPage";
import { ReplayPage } from "@/pages/ReplayPage";
import { SettingsPage } from "@/pages/SettingsPage";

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
  asOfDate,
  children,
}: {
  title: string;
  breadcrumbs: { label: string; to?: string }[];
  requireAdmin?: boolean;
  asOfDate: string | null;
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
        asOfDate={asOfDate}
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

function AppRoutes() {
  const { profile } = useAuth();
  const [asOfDate, setAsOfDate] = useState<string | null>(null);

  const refreshStats = useCallback(async () => {
    if (!profile) return;
    try {
      const stats = await apiClient.request<{ as_of_date?: string | null }>("/api/meta/stats");
      setAsOfDate(stats.as_of_date ?? null);
    } catch {
      // Non-fatal header indicator
    }
  }, [profile]);

  useEffect(() => {
    void refreshStats();
  }, [refreshStats]);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/"
          element={
            <AuthenticatedShell
              title="Dashboard"
              breadcrumbs={[{ label: "Dashboard" }]}
              asOfDate={asOfDate}
            >
              <PlaceholderPage title="Dashboard" subtitle="Module 2 overview" />
            </AuthenticatedShell>
          }
        />
        <Route
          path="/events"
          element={
            <AuthenticatedShell
              title="Event Library"
              breadcrumbs={[{ label: "Home", to: "/" }, { label: "Event Library" }]}
              asOfDate={asOfDate}
            >
              <EventsPage />
            </AuthenticatedShell>
          }
        />
        <Route
          path="/events/:eventId"
          element={
            <AuthenticatedShell
              title="Event Details"
              breadcrumbs={[
                { label: "Home", to: "/" },
                { label: "Event Library", to: "/events" },
                { label: "Details" },
              ]}
              asOfDate={asOfDate}
            >
              <EventDetailPage />
            </AuthenticatedShell>
          }
        />
        <Route
          path="/impact"
          element={
            <AuthenticatedShell
              title="Event Impact Explorer"
              breadcrumbs={[{ label: "Home", to: "/" }, { label: "Impact Explorer" }]}
              asOfDate={asOfDate}
            >
              <ImpactExplorerPage />
            </AuthenticatedShell>
          }
        />
        <Route
          path="/replay"
          element={
            <AuthenticatedShell
              title="Historical Replay"
              breadcrumbs={[{ label: "Home", to: "/" }, { label: "Historical Replay" }]}
              asOfDate={asOfDate}
            >
              <ReplayPage />
            </AuthenticatedShell>
          }
        />
        <Route
          path="/journal"
          element={
            <AuthenticatedShell
              title="Decision Journal"
              breadcrumbs={[{ label: "Home", to: "/" }, { label: "Decision Journal" }]}
              asOfDate={asOfDate}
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
              asOfDate={asOfDate}
            >
              <AdminPage onDataChanged={() => void refreshStats()} />
            </AuthenticatedShell>
          }
        />
        <Route
          path="/settings"
          element={
            <AuthenticatedShell
              title="Settings & Profile"
              breadcrumbs={[{ label: "Home", to: "/" }, { label: "Settings" }]}
              asOfDate={asOfDate}
            >
              <PlaceholderPage title="Settings" subtitle="Module 8 profile & methodology" />
            </AuthenticatedShell>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </BrowserRouter>
  );
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
