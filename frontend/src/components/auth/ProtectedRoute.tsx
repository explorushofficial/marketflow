import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Button, Card, ErrorState, Skeleton } from "@/components/ui";

interface ProtectedRouteProps {
  children: ReactNode;
  requireAdmin?: boolean;
}

export function ProtectedRoute({ children, requireAdmin = false }: ProtectedRouteProps) {
  const { firebaseUser, profile, loading, authError, logout, refreshProfile } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl p-6 space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton lines={4} />
      </div>
    );
  }

  if (!firebaseUser) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (authError && !profile) {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-md items-center justify-center p-6">
        <Card>
          <ErrorState
            title="Account access issue"
            message={authError}
            onRetry={() => {
              void refreshProfile();
            }}
          />
          <div className="mt-4 flex justify-center">
            <Button variant="ghost" size="sm" onClick={() => void logout()}>
              Sign out
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="mx-auto max-w-4xl p-6">
        <Skeleton lines={3} />
      </div>
    );
  }

  if (requireAdmin && profile.role !== "admin") {
    return (
      <Card title="Administrator Access Required" subtitle="403 Forbidden">
        <p className="text-xs text-ink-secondary">
          This section is restricted to MARKETFLOW dataset administrators.
        </p>
      </Card>
    );
  }

  return <>{children}</>;
}
