import { useAuth } from "@/_core/hooks/useAuth";
import { startLogin } from "@/const";
import { Button } from "@/components/ui/button";
import { useEffect } from "react";
import { useLocation } from "wouter";
import { Loader2, ChefHat } from "lucide-react";

export default function Home() {
  const { user, loading, isAuthenticated } = useAuth();
  const [, navigate] = useLocation();

  useEffect(() => {
    if (!loading && isAuthenticated) {
      navigate("/dashboard");
    }
  }, [loading, isAuthenticated, navigate]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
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

        {/* Card */}
        <div className="bg-card border border-border rounded-xl p-8 shadow-sm space-y-6">
          <div>
            <h2 className="text-lg font-semibold text-card-foreground">Welcome back 👋</h2>
            <p className="text-sm text-muted-foreground mt-1">
              Sign in to access the 10,000 Reasons operations platform.
            </p>
          </div>
          <Button
            className="w-full"
            size="lg"
            onClick={() => startLogin()}
          >
            Sign In
          </Button>
        </div>

        <p className="text-xs text-muted-foreground">
          Contact your manager if you need access.
        </p>
      </div>
    </div>
  );
}
