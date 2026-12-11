import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { Card, ToastProvider } from "@/components/ui";
import { NotFoundPage } from "@/pages/NotFoundPage";

function PlaceholderShellPage({ title, description }: { title: string; description: string }) {
  return (
    <Card title={title} subtitle="Phase 1 foundation shell">
      <p className="text-xs text-ink-secondary">{description}</p>
    </Card>
  );
}

export function App() {
  return (
    <ToastProvider>
      <BrowserRouter>
        <AppShell
          title="MARKETFLOW Foundation"
          breadcrumbs={[{ label: "Home", to: "/" }, { label: "Dashboard" }]}
          user={null}
          asOfDate={null}
          onLogout={() => {}}
        >
          <Routes>
            <Route
              path="/"
              element={
                <PlaceholderShellPage
                  title="Dashboard"
                  description="Phase 1 foundation active. Authentication and data modules follow in Phases 2-7."
                />
              }
            />
            <Route path="/login" element={<Navigate to="/" replace />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </AppShell>
      </BrowserRouter>
    </ToastProvider>
  );
}

export default App;
