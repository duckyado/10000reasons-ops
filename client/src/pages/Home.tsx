import { useAuth } from "@/_core/hooks/useAuth";
import { startGoogleLogin } from "@/const";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc";
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Loader2, Eye, EyeOff } from "lucide-react";

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="w-5 h-5" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

export default function Home() {
  const { loading, isAuthenticated, refresh } = useAuth();
  const [, navigate] = useLocation();
  const { data: config } = trpc.auth.config.useQuery();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const loginError = params.get("login_error");
    if (loginError) {
      setError(loginError);
      window.history.replaceState(null, "", "/");
    }
  }, []);

  useEffect(() => {
    if (!loading && isAuthenticated) navigate("/dashboard");
  }, [loading, isAuthenticated, navigate]);

  const login = trpc.auth.login.useMutation({
    onSuccess: async () => {
      await refresh();
      navigate("/dashboard");
    },
    onError: e => setError(e.message),
  });

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError("Enter your username (or email) and password.");
      return;
    }
    login.mutate({ username: username.trim(), password });
  };

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm space-y-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <img
            src="/logo.png"
            alt="10,000 Reasons Cafe — Not Just Coffee"
            className="w-full max-w-[280px] h-24 rounded-xl border border-[#d9b55a]/35 object-contain bg-[#2b1d14] shadow-[0_8px_24px_rgba(0,0,0,0.18)]"
          />
          <p className="text-sm text-muted-foreground">Operations Platform</p>
        </div>

        <div className="bg-card border border-border rounded-xl p-6 shadow-sm space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-card-foreground">Welcome back 👋</h2>
            <p className="text-sm text-muted-foreground mt-1">Sign in to continue.</p>
          </div>

          {error && (
            <div role="alert" className="text-sm rounded-lg border border-destructive/30 bg-destructive/10 text-destructive px-3 py-2">
              {error}
            </div>
          )}

          {config?.googleEnabled && (
            <>
              <Button type="button" variant="outline" size="lg" className="w-full gap-2" onClick={() => startGoogleLogin()}>
                <GoogleMark />
                Sign in with Google
              </Button>
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <div className="h-px flex-1 bg-border" />
                or use your staff login
                <div className="h-px flex-1 bg-border" />
              </div>
            </>
          )}

          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="username">Username or email</Label>
              <Input
                id="username"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={username}
                onChange={e => setUsername(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(v => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <Button type="submit" size="lg" className="w-full" disabled={login.isPending}>
              {login.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
              Sign in
            </Button>
          </form>
        </div>

        <ForgotPassword emailEnabled={Boolean(config?.emailEnabled)} />
      </div>
    </div>
  );
}

function ForgotPassword({ emailEnabled }: { emailEnabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const request = trpc.auth.requestOwnerReset.useMutation({ onSuccess: () => setSent(true) });
  if (!open) {
    return (
      <p className="text-xs text-center text-muted-foreground">
        <button type="button" className="underline" onClick={() => setOpen(true)}>
          Forgot your password?
        </button>
      </p>
    );
  }
  return (
    <div className="rounded-xl border border-border bg-card p-4 text-sm space-y-3">
      <p>
        <strong>Staff:</strong> please don&apos;t make a new account — ask your manager to reset your password. You&apos;ll
        get a temporary one.
      </p>
      {emailEnabled ? (
        sent ? (
          <p className="text-emerald-800">
            If that&apos;s the owner&apos;s email, a reset link is on its way. Check your inbox (and spam). It works for 30 minutes.
          </p>
        ) : (
          <form
            className="space-y-2"
            onSubmit={e => {
              e.preventDefault();
              if (email.trim()) request.mutate({ email: email.trim() });
            }}
          >
            <Label htmlFor="owner-email">
              <strong>Owner:</strong> get a reset link by email
            </Label>
            <div className="flex gap-2">
              <Input id="owner-email" type="email" placeholder="Owner email" value={email} onChange={e => setEmail(e.target.value)} />
              <Button type="submit" variant="outline" disabled={request.isPending}>
                Send link
              </Button>
            </div>
          </form>
        )
      ) : (
        <p className="text-muted-foreground">
          <strong className="text-foreground">Owner:</strong> email reset isn&apos;t turned on yet (it needs the site&apos;s Gmail
          settings). Use the reset in the hosting settings for now.
        </p>
      )}
    </div>
  );
}
