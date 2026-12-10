import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

/** Opened from the owner's reset email. */
export default function ResetPassword() {
  const token = new URLSearchParams(window.location.search).get("token") ?? "";
  const info = trpc.auth.ownerResetInfo.useQuery({ token }, { enabled: Boolean(token), retry: false });
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    if (info.data?.username) setUsername(info.data.username);
  }, [info.data?.username]);
  const complete = trpc.auth.completeOwnerReset.useMutation({
    onSuccess: result => setDone(result.username),
    onError: e => setError(e.message),
  });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 6) return setError("Use at least 6 characters.");
    if (password !== confirm) return setError("The passwords don't match.");
    complete.mutate({ token, username, password });
  };
  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm space-y-5">
        <img src="/logo.png" alt="10,000 Reasons Cafe" className="mx-auto h-20 w-full max-w-[280px] rounded-xl object-contain bg-[#2b1d14]" />
        <div className="rounded-xl border bg-card p-5 shadow-sm space-y-4">
          <h1 className="text-lg font-semibold">Reset owner sign-in</h1>
          {done ? (
            <>
              <p className="text-sm text-emerald-800">
                Done! Sign in as <strong>{done}</strong> with your new password. You&apos;ve been signed out on other devices.
              </p>
              <Button className="w-full" onClick={() => (window.location.href = "/")}>Go to sign in</Button>
            </>
          ) : info.isLoading ? (
            <Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" />
          ) : !info.data ? (
            <>
              <p className="text-sm text-muted-foreground">This link has expired or was already used. Ask for a new one from the sign-in page.</p>
              <Button variant="outline" className="w-full" onClick={() => (window.location.href = "/")}>Back to sign in</Button>
            </>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              {error && (
                <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="reset-username">Username</Label>
                <Input id="reset-username" autoCapitalize="none" value={username} onChange={e => setUsername(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reset-password">New password</Label>
                <Input id="reset-password" type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reset-confirm">Type it again</Label>
                <Input id="reset-confirm" type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} />
              </div>
              <Button type="submit" className="w-full" disabled={complete.isPending}>Save</Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
