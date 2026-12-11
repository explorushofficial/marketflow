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
    { to: "/admin", label: "Data Admin", icon: Database, adminOnly: true },
    { to: "/settings", label: "Settings", icon: Settings, adminOnly: false },
  ].filter((item) => !item.adminOnly || user?.role === "admin");

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink-primary">
      {/* Top Terminal Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1480px] items-center justify-between gap-3 px-4 lg:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md border border-border p-1.5 text-ink-secondary hover:bg-surface-elevated hover:text-ink-primary lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>

            <Link to="/" className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-accent/50 bg-accent-muted text-xs font-bold text-accent shadow-sm shadow-accent/20">
                MF
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-bold tracking-tight text-ink-primary">
                    MARKETFLOW
                  </span>
                  <span className="rounded bg-accent-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-accent">
                    NSE LAB
                  </span>
                </div>
                <div className="hidden text-[10px] text-ink-muted sm:block">
                  Event-Driven Equity &amp; Replay Terminal
                </div>
              </div>
            </Link>
          </div>

          {/* Center Horizontal Nav Pills (Desktop) */}
          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-1 rounded-lg border border-border bg-canvas/80 p-1 lg:flex"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === "/"}
                  className={({ isActive }) =>
                    `flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all ${
                      isActive
                        ? "bg-accent text-white shadow-sm shadow-accent/30"
                        : "text-ink-secondary hover:bg-surface-elevated hover:text-ink-primary"
                    }`
                  }
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>

          {/* Right Status & User Controls */}
          <div className="flex items-center gap-2 text-xs">
            <Badge tone="neutral" className="hidden tabular-nums xl:inline-flex">
              As of: {asOfDate || "Not loaded"}
            </Badge>
            {user && (
              <div className="hidden items-center gap-2 rounded-lg border border-border bg-canvas px-2.5 py-1 sm:flex">
                <span className="max-w-[120px] truncate font-medium text-ink-primary">
                  {user.display_name}
                </span>
                <Badge tone={user.role === "admin" ? "accent" : "info"}>
                  {user.role}
                </Badge>
              </div>
            )}
            <button
              type="button"
              onClick={onLogout}
              title="Logout"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-elevated px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-negative/40 hover:text-negative"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>

        {/* Sub-header Bar: Breadcrumb + Title + Educational Notice */}
        <div className="border-t border-border/70 bg-canvas/70">
          <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-2 px-4 py-2 lg:px-6">
            <div className="flex items-center gap-3">
              <h1 className="text-sm font-semibold tracking-tight text-ink-primary">
                {title}
              </h1>
              {breadcrumbs.length > 0 && (
                <nav
                  aria-label="Breadcrumb"
                  className="hidden items-center gap-1.5 border-l border-border pl-3 text-[11px] text-ink-muted sm:flex"
                >
                  {breadcrumbs.map((crumb, idx) => (
                    <span key={`${crumb.label}-${idx}`} className="flex items-center gap-1.5">
                      {idx > 0 && <span>/</span>}
                      {crumb.to ? (
                        <Link to={crumb.to} className="hover:text-ink-primary">
                          {crumb.label}
                        </Link>
                      ) : (
                        <span className="text-ink-secondary">{crumb.label}</span>
                      )}
                    </span>
                  ))}
                </nav>
              )}
            </div>

            <div className="flex items-center gap-2 text-[11px]">
              <Badge tone="neutral" className="tabular-nums xl:hidden">
                As of: {asOfDate || "Not loaded"}
              </Badge>
              <Badge tone="warning" className="gap-1">
                <ShieldAlert className="h-3 w-3" />
                Educational Simulator Only
              </Badge>
            </div>
          </div>
        </div>

        {isWakingUp && (
          <div
            role="status"
            className="border-t border-info/30 bg-info/10 px-4 py-1.5 text-center text-xs text-info"
          >
            Waking up server... Free-tier backend cold starts can take up to 60 seconds.
          </div>
        )}
      </header>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 flex w-64 flex-col justify-between border-r border-border bg-surface p-4">
            <div>
              <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
                <span className="text-sm font-bold text-ink-primary">MARKETFLOW</span>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded p-1 text-ink-secondary hover:bg-surface-elevated"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <nav aria-label="Mobile navigation" className="space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.to === "/"}
                      onClick={() => setDrawerOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                          isActive
                            ? "bg-accent text-white"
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

            <div className="rounded-lg border border-border bg-canvas p-3 text-[11px] leading-relaxed text-ink-muted">
              Educational market simulator only. Not investment advice or live pricing.
            </div>
          </aside>
        </div>
      )}

      {/* Full-Width Main Content */}
      <main className="mx-auto w-full max-w-[1480px] flex-1 p-4 lg:p-6">
        {children}
      </main>
    </div>
  );
}
