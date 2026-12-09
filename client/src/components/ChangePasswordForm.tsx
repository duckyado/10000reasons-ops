import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

/** Used for the required change after a reset, and for a voluntary change. */
export function ChangePasswordForm({ temporary, onDone }: { temporary: boolean; onDone?: () => void }) {
  const utils = trpc.useUtils();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const change = trpc.auth.changePassword.useMutation({
    onSuccess: async () => {
      await utils.auth.me.invalidate();
      toast.success("Password changed. Use your new password next time you sign in.");
      setCurrent("");
      setNext("");
      setConfirm("");
      onDone?.();
    },
    onError: e => setError(e.message),
  });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (next.length < 6) return setError("Use at least 6 characters.");
    if (next !== confirm) return setError("The new passwords don't match.");
    change.mutate({ currentPassword: current, newPassword: next });
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      {error && (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="pw-current">{temporary ? "Temporary password (from your manager)" : "Current password"}</Label>
        <Input id="pw-current" type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="pw-new">New password</Label>
        <Input id="pw-new" type="password" autoComplete="new-password" placeholder="At least 6 characters" value={next} onChange={e => setNext(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="pw-confirm">Type the new password again</Label>
        <Input id="pw-confirm" type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} />
      </div>
      <Button type="submit" className="w-full" disabled={change.isPending}>
        {change.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
        Save new password
      </Button>
    </form>
  );
}
