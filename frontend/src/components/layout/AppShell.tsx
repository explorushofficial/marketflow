import { useState, type ReactNode } from "react";
import { NavLink, Link } from "react-router-dom";
import {
  Activity,
  BookOpen,
  CalendarDays,
  Database,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  ShieldAlert,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui";

export interface NavUser {
  uid: string;
  email: string;
  display_name: string;
  role: "user" | "admin";
}

interface BreadcrumbItem {
  label: string;
  to?: string;
}

interface AppShellProps {
  title: string;
  breadcrumbs?: BreadcrumbItem[];
  user: NavUser | null;
  asOfDate?: string | null;
  isWakingUp?: boolean;
  onLogout: () => void;
  children: ReactNode;
}

export function AppShell({
  title,
  breadcrumbs = [],
  user,
  asOfDate,
  isWakingUp = false,
  onLogout,
  children,
}: AppShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const navItems = [
    { to: "/", label: "Dashboard", icon: LayoutDashboard, adminOnly: false },
    { to: "/events", label: "Event Library", icon: CalendarDays, adminOnly: false },
    { to: "/impact", label: "Impact Explorer", icon: Activity, adminOnly: false },
    { to: "/replay", label: "Historical Replay", icon: History, adminOnly: false },
    { to: "/journal", label: "Decision Journal", icon: BookOpen, adminOnly: false },
    { to: "/admin", label: "Data Administration", icon: Database, adminOnly: true },
    { to: "/settings", label: "Settings", icon: Settings, adminOnly: false },
  ].filter((item) => !item.adminOnly || user?.role === "admin");

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-surface">
      <div>
        <div className="flex h-14 items-center justify-between border-b border-border px-4">
          <Link to="/" className="flex items-center gap-2.5" onClick={() => setDrawerOpen(false)}>
            <div className="flex h-7 w-7 items-center justify-center rounded border border-accent/40 bg-accent-muted text-xs font-bold text-accent">
              MF
            </div>
            <div>
              <div className="text-sm font-semibold tracking-tight text-ink-primary">
                MARKETFLOW
              </div>
              <div className="text-[10px] uppercase tracking-wider text-ink-muted">
                Equity Lab
              </div>
            </div>
          </Link>
          <button
            type="button"
            className="rounded p-1 text-ink-secondary hover:bg-surface-elevated lg:hidden"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close navigation menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav aria-label="Primary navigation" className="space-y-1 p-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/"}
                onClick={() => setDrawerOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium transition-colors ${
                    isActive
                      ? "bg-accent-muted text-accent"
                      : "text-ink-secondary hover:bg-surface-elevated hover:text-ink-primary"
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-border p-3">
        <div className="mb-3 rounded-md border border-border/80 bg-canvas px-3 py-2 text-[11px] leading-relaxed text-ink-muted">
          Educational market simulator only. Not investment advice, live pricing, or causation proof.
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-elevated hover:text-negative"
        >
          <LogOut className="h-4 w-4" />
          <span>Logout</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-canvas text-ink-primary">
      {/* Desktop sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-border lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile/Tablet drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-64 border-r border-border bg-surface">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main content area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 border-b border-border bg-surface/95 px-4 py-3 lg:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open navigation menu"
                className="rounded-md border border-border p-1.5 text-ink-secondary hover:bg-surface-elevated hover:text-ink-primary lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div>
                {breadcrumbs.length > 0 && (
                  <nav aria-label="Breadcrumb" className="mb-0.5 flex items-center gap-1.5 text-[11px] text-ink-muted">
                    {breadcrumbs.map((crumb, idx) => (
                      <span key={`${crumb.label}-${idx}`} className="flex items-center gap-1.5">
                        {idx > 0 && <span>/</span>}
                        {crumb.to ? (
                          <Link to={crumb.to} className="hover:text-ink-primary">
                            {crumb.label}
                          </Link>
                        ) : (
                          <span>{crumb.label}</span>
                        )}
                      </span>
                    ))}
                  </nav>
                )}
                <h1 className="text-base font-semibold tracking-tight text-ink-primary">{title}</h1>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <Badge tone="warning" className="gap-1">
                <ShieldAlert className="h-3 w-3" />
                Educational Only
              </Badge>
              <Badge tone="neutral" className="tabular-nums">
                Data as of: {asOfDate || "Not loaded"}
              </Badge>
              {user && (
                <div className="flex items-center gap-2 rounded-md border border-border bg-canvas px-2.5 py-1">
                  <span className="max-w-[140px] truncate font-medium text-ink-primary">
                    {user.display_name}
                  </span>
                  <Badge tone={user.role === "admin" ? "accent" : "info"}>
                    {user.role}
                  </Badge>
                </div>
              )}
            </div>
          </div>

          {isWakingUp && (
            <div
              role="status"
              className="mt-2 rounded-md border border-info/40 bg-info/10 px-3 py-1.5 text-xs text-info"
            >
              Waking up server... Free-tier backend cold starts can take up to 60 seconds.
            </div>
          )}
        </header>

        <main className="mx-auto w-full max-w-[1400px] flex-1 p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}
