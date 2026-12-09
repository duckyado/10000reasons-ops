import { useAuth } from "@/_core/hooks/useAuth";
import NotificationBell from "@/components/NotificationBell";
import { ChangePasswordForm } from "@/components/ChangePasswordForm";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useEffect } from "react";
import { useLocation, Link } from "wouter";
import { Loader2, LayoutDashboard, Package, Scissors, ShoppingCart, CalendarDays, Users, LogOut, Menu, ClipboardList, Activity, History, BellRing, TicketPercent, KeyRound } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import PendingApproval from "@/pages/PendingApproval";

const APP_NAME = "10,000 Reasons Cafe";
const APP_SUBTITLE = "Not Just Coffee · Operations";

const navItems = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ["staff", "head_chef", "manager"] },
  { href: "/inventory", label: "Inventory", icon: Package, roles: ["staff", "head_chef", "manager"] },
  { href: "/count-history", label: "Count History", icon: ClipboardList, roles: ["head_chef", "manager"] },
  { href: "/activity-log", label: "Activity Log", icon: Activity, roles: ["head_chef", "manager"] },
  { href: "/portioning", label: "Portioning", icon: Scissors, roles: ["staff", "head_chef", "manager"] },
  { href: "/stock-requests", label: "Stock Requests", icon: ShoppingCart, roles: ["staff", "head_chef", "manager"] },
  { href: "/lab-student-promo", label: "Lab Promo", icon: TicketPercent, roles: ["staff", "head_chef", "manager"] },
  { href: "/roster", label: "Staff Schedules", icon: CalendarDays, roles: ["staff", "head_chef", "manager"] },
  { href: "/users", label: "Manage Users", icon: Users, roles: ["manager"] },
  { href: "/reconcile-history", label: "Reconcile History", icon: History, roles: ["manager"] },
  { href: "/owner-alerts", label: "Owner Alerts", icon: BellRing, roles: ["manager"] },
];

const roleBadgeMap: Record<string, { label: string; color: string }> = {
  manager: { label: "Manager", color: "bg-primary/20 text-primary" },
  head_chef: { label: "Head Chef", color: "bg-emerald-500/20 text-emerald-400" },
  staff: { label: "Staff", color: "bg-sidebar-accent text-sidebar-accent-foreground" },
};

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, isAuthenticated, logout } = useAuth();
  const [, navigate] = useLocation();
  const [location] = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);

  useEffect(() => {
    if (!loading && !isAuthenticated) {
      navigate("/");
    }
  }, [loading, isAuthenticated, navigate]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!isAuthenticated || !user) return null;

  // Block unapproved users — show waiting screen
  if ((user as { isApproved?: number }).isApproved !== 1) {
    return <PendingApproval />;
  }

  // After a Manager reset, nothing else opens until a new password is chosen.
  if ((user as { mustChangePassword?: number }).mustChangePassword) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-sm space-y-5">
          <div className="text-center space-y-1">
            <img src="/logo.png" alt="10,000 Reasons Cafe" className="mx-auto h-16 w-56 rounded-xl object-cover object-[50%_52%]" />
            <h1 className="pt-3 text-lg font-semibold">Choose your new password</h1>
            <p className="text-sm text-muted-foreground">
              Hi {user.name?.split(" ")[0] ?? "there"}! You signed in with a temporary password. Pick your own to continue.
            </p>
          </div>
          <div className="rounded-xl border bg-card p-5 shadow-sm">
            <ChangePasswordForm temporary />
          </div>
          <button onClick={() => logout()} className="mx-auto flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
            <LogOut className="w-4 h-4" /> Sign out
          </button>
        </div>
      </div>
    );
  }

  const role = user.role as string;
  const visibleNav = navItems.filter((item) => item.roles.includes(role));
  const badge = roleBadgeMap[role] ?? { label: role, color: "bg-sidebar-accent text-sidebar-accent-foreground" };

  const SidebarContent = () => (
    <div className="flex flex-col h-full">
      {/* Logo */}
      <div className="px-3 py-4 border-b border-sidebar-border">
        <img src="/logo.png" alt="10,000 Reasons Cafe — Not Just Coffee" className="w-full h-20 rounded-xl border border-[#d9b55a]/35 object-cover object-[50%_52%] shadow-[0_8px_24px_rgba(0,0,0,0.18)]" />
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          const active = location === item.href || location.startsWith(item.href + "/");
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setSidebarOpen(false)}
              className={cn(
                "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors",
                active
                  ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-[0_8px_18px_rgba(0,0,0,0.16)]"
                  : "text-sidebar-foreground/72 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              )}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="flex-1">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* User */}
      <div className="px-3 py-4 border-t border-sidebar-border space-y-2">
        <div className="flex items-center gap-3 px-3 py-2">
          <div className="w-8 h-8 rounded-full bg-primary/15 border border-primary/25 flex items-center justify-center shrink-0">
            <span className="text-xs font-bold text-primary">
              {(user.name ?? "U").charAt(0).toUpperCase()}
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-sidebar-foreground truncate">{user.name ?? "User"}</p>
            <span className={cn("text-xs px-1.5 py-0.5 rounded font-medium", badge.color)}>
              {badge.label}
            </span>
          </div>
          <NotificationBell className="hidden lg:inline-flex text-sidebar-foreground hover:bg-sidebar-accent" />
        </div>
        {(user as { hasPassword?: boolean }).hasPassword && (
          <button
            onClick={() => setPasswordOpen(true)}
            className="flex items-center gap-2 w-full px-3 py-2 rounded-lg text-sm text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors"
          >
            <KeyRound className="w-4 h-4" />
            Change password
          </button>
        )}
        <button
          onClick={() => logout()}
          className="flex items-center gap-2 w-full px-3 py-2 rounded-lg text-sm text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors"
        >
          <LogOut className="w-4 h-4" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex w-60 shrink-0 flex-col bg-sidebar border-r border-sidebar-border">
        <SidebarContent />
      </aside>

      {/* Mobile sidebar overlay */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setSidebarOpen(false)} />
          <aside className="relative z-50 w-60 bg-sidebar flex flex-col">
            <SidebarContent />
          </aside>
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Mobile top bar */}
        <header className="lg:hidden flex items-center gap-3 px-4 py-3 border-b border-border bg-card">
          <button
            onClick={() => setSidebarOpen(true)}
            className="p-1.5 rounded-lg hover:bg-accent transition-colors"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2">
            <img src="/logo.png" alt="10,000 Reasons Cafe" className="w-28 h-9 rounded-lg border border-[#d9b55a]/35 object-cover object-[50%_52%]" />
          </div>
          <NotificationBell className="ml-auto" />
        </header>

        <main className="flex-1 overflow-y-auto">
          {children}
        </main>
      </div>
      <Dialog open={passwordOpen} onOpenChange={setPasswordOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Change password</DialogTitle>
          </DialogHeader>
          <ChangePasswordForm temporary={false} onDone={() => setPasswordOpen(false)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
