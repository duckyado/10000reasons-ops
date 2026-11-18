import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { ChefHat, Clock, LogOut } from "lucide-react";

export default function PendingApproval() {
  const { user, logout } = useAuth();
  const utils = trpc.useUtils();

  // Poll every 10 seconds to check if approved
  const { data: me } = trpc.auth.me.useQuery(undefined, {
    refetchInterval: 10000,
  });

  // If approved, reload the page to get into the app
  if (me && (me as { isApproved?: number }).isApproved === 1) {
    window.location.href = "/dashboard";
    return null;
  }

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center px-4">
      <div className="w-full max-w-sm text-center space-y-8">
        {/* Logo */}
        <div className="flex flex-col items-center gap-3">
          <div className="w-16 h-16 rounded-2xl bg-primary flex items-center justify-center shadow-lg">
            <ChefHat className="w-9 h-9 text-primary-foreground" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-foreground tracking-tight">10,000 Reasons</h1>
            <p className="text-sm text-muted-foreground mt-1">Operations Platform</p>
          </div>
        </div>

        {/* Waiting card */}
        <div className="bg-card border border-border rounded-xl p-8 shadow-sm space-y-5">
          <div className="w-12 h-12 rounded-full bg-yellow-100 flex items-center justify-center mx-auto">
            <Clock className="w-6 h-6 text-yellow-600" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-card-foreground">Awaiting Approval</h2>
            <p className="text-sm text-muted-foreground mt-2">
              Hi <span className="font-medium text-foreground">{user?.name?.split(" ")[0] ?? "there"}</span>! Your account has been created but is pending manager approval.
            </p>
            <p className="text-sm text-muted-foreground mt-2">
              Please inform your manager to approve your access. This page will update automatically once approved.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <div className="w-1.5 h-1.5 rounded-full bg-yellow-500 animate-pulse" />
            Checking for approval every 10 seconds...
          </div>
        </div>

        <button
          onClick={() => logout()}
          className="flex items-center gap-2 mx-auto text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <LogOut className="w-4 h-4" />
          Sign out
        </button>
      </div>
    </div>
  );
}
