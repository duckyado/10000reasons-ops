import AppLayout from "@/components/AppLayout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { Users as UsersIcon, CheckCircle, Clock, UserPlus, KeyRound, Download, Pencil, Copy, Trash2, RotateCcw } from "lucide-react";

type Role = "staff" | "head_chef" | "manager";
type ListedUser = {
  id: number;
  name: string | null;
  email: string | null;
  username: string | null;
  hasPassword: boolean;
  mustChangePassword?: number;
  removedAt?: string | Date | null;
  loginMethod: string | null;
  role: string;
  isApproved: number;
  createdAt: string | Date;
};

function SignInMethods({ u }: { u: ListedUser }) {
  const hasStaffLogin = Boolean(u.username && u.hasPassword);
  return (
    <div className="flex flex-col gap-0.5 text-xs">
      {hasStaffLogin && (
        <span className="text-foreground">
          <KeyRound className="inline w-3 h-3 mr-1 -mt-0.5" />
          {u.username}
          {u.mustChangePassword ? (
            <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900">temporary password</span>
          ) : null}
        </span>
      )}
      {u.email && (
        <span className="text-muted-foreground">{u.loginMethod === "google" ? `Google: ${u.email}` : u.email}</span>
      )}
      {!hasStaffLogin && !u.email && <span className="text-muted-foreground">No sign-in yet — use Edit</span>}
    </div>
  );
}

function DeleteUserDialog({ target, onClose }: { target: ListedUser | null; onClose: () => void }) {
  const utils = trpc.useUtils();
  const { data: history, isLoading } = trpc.dashboard.userHistory.useQuery(
    { userId: target?.id ?? 0 },
    { enabled: Boolean(target) }
  );
  const remove = trpc.dashboard.removeUser.useMutation({
    onSuccess: result => {
      utils.dashboard.listUsers.invalidate();
      toast.success(
        result.result === "deleted"
          ? `${target?.name ?? "Account"} was deleted.`
          : `${target?.name ?? "Account"} was removed. Their name stays on past records.`
      );
      onClose();
    },
    onError: e => toast.error(e.message),
  });
  if (!target) return null;
  const hasHistory = (history?.length ?? 0) > 0;
  return (
    <Dialog open onOpenChange={v => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete {target.name ?? "this account"}?</DialogTitle>
          <DialogDescription>
            {isLoading
              ? "Checking this account's records…"
              : hasHistory
                ? "This account has work history, so it will be removed instead of erased: hidden from lists, signed out and unable to sign in again. Their name stays on past records so your schedules, exports and stock history stay correct."
                : "This account has no records anywhere, so it will be deleted permanently. This can't be undone."}
          </DialogDescription>
        </DialogHeader>
        {hasHistory && (
          <ul className="list-disc space-y-0.5 rounded-lg bg-muted/40 py-3 pl-8 pr-3 text-sm">
            {history!.map(item => (
              <li key={item.table}>
                {item.count} {item.label}
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            variant="destructive"
            disabled={isLoading || remove.isPending}
            onClick={() => remove.mutate({ userId: target.id })}
          >
            <Trash2 className="mr-1.5 h-4 w-4" />
            {hasHistory ? "Remove account" : "Delete permanently"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ResetPasswordDialog({ target, onClose }: { target: ListedUser | null; onClose: () => void }) {
  const utils = trpc.useUtils();
  const [result, setResult] = useState<{ name: string | null; username: string; tempPassword: string } | null>(null);
  const reset = trpc.dashboard.resetPassword.useMutation({
    onSuccess: data => {
      setResult(data);
      utils.dashboard.listUsers.invalidate();
    },
    onError: e => toast.error(e.message),
  });
  useEffect(() => setResult(null), [target]);
  if (!target) return null;
  const message = result
    ? `Hi ${result.name?.split(" ")[0] ?? ""}! Your 10,000 Reasons login was reset.\nUsername: ${result.username}\nTemporary password: ${result.tempPassword}\nYou'll be asked to choose a new password when you sign in.`
    : "";
  return (
    <Dialog open onOpenChange={v => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        {!result ? (
          <>
            <DialogHeader>
              <DialogTitle>Reset password for {target.name ?? "this account"}?</DialogTitle>
              <DialogDescription>
                This makes a temporary password and signs them out on every device. When they sign in with it, they
                must choose their own new password. Their account, role and history stay the same.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="ghost" onClick={onClose}>Cancel</Button>
              <Button onClick={() => reset.mutate({ userId: target.id })} disabled={reset.isPending}>
                <KeyRound className="mr-1.5 h-4 w-4" /> Reset password
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Temporary password ready</DialogTitle>
              <DialogDescription>Give these to {result.name ?? "them"}. The password is shown only once.</DialogDescription>
            </DialogHeader>
            <div className="space-y-2 rounded-lg border bg-muted/40 p-4 font-mono text-sm">
              <p>Username: <strong>{result.username}</strong></p>
              <p>Temporary password: <strong className="text-base">{result.tempPassword}</strong></p>
            </div>
            <DialogFooter className="gap-2 sm:gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  navigator.clipboard?.writeText(message).then(
                    () => toast.success("Copied — paste it in Messenger or SMS"),
                    () => toast.error("Couldn't copy — please write it down")
                  );
                }}
              >
                <Copy className="mr-1.5 h-4 w-4" /> Copy message
              </Button>
              <Button onClick={onClose}>Done</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AddStaffDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const utils = trpc.useUtils();
  const [form, setForm] = useState({ name: "", username: "", password: "", email: "", role: "staff" as Role });
  const create = trpc.dashboard.createStaffAccount.useMutation({
    onSuccess: () => {
      utils.dashboard.listUsers.invalidate();
      toast.success("Staff account created. Share the username and temporary password — they'll choose their own when they first sign in.");
      setForm({ name: "", username: "", password: "", email: "", role: "staff" });
      onOpenChange(false);
    },
    onError: e => toast.error(e.message),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add staff login</DialogTitle>
          <DialogDescription>For staff who sign in with a username and password. Approved right away; they choose their own password the first time they sign in.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={e => {
            e.preventDefault();
            create.mutate({ ...form, email: form.email || undefined });
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="new-name">Full name</Label>
            <Input id="new-name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="new-username">Username</Label>
              <Input id="new-username" autoCapitalize="none" placeholder="e.g. juan.dc" value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-password">Temporary password</Label>
              <Input id="new-password" placeholder="6+ characters" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="new-email">Email <span className="text-muted-foreground font-normal">(optional, for decline emails)</span></Label>
            <Input id="new-email" type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>Role</Label>
            <Select value={form.role} onValueChange={v => setForm({ ...form, role: v as Role })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="staff">Staff</SelectItem>
                <SelectItem value="head_chef">Head Chef</SelectItem>
                <SelectItem value="manager">Manager</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={create.isPending}>Create account</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditUserDialog({ target, onClose }: { target: ListedUser | null; onClose: () => void }) {
  const utils = trpc.useUtils();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  useEffect(() => {
    if (!target) return;
    setName(target.name ?? "");
    setEmail(target.email ?? "");
    setUsername(target.username ?? "");
    setPassword("");
  }, [target]);
  const saveProfile = trpc.dashboard.updateUserProfile.useMutation();
  const saveLogin = trpc.dashboard.setStaffLogin.useMutation();
  if (!target) return null;
  const loginChanged = username.trim() !== (target.username ?? "") || password.length > 0;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await saveProfile.mutateAsync({ userId: target.id, name, email: email || undefined });
      if (loginChanged && username.trim()) {
        await saveLogin.mutateAsync({ userId: target.id, username, password: password || undefined });
      }
      await utils.dashboard.listUsers.invalidate();
      toast.success(password ? "Saved. Share the temporary password — they'll choose their own at sign-in." : "Saved");
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save");
    }
  };
  return (
    <Dialog open onOpenChange={v => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit {target.name ?? "account"}</DialogTitle>
          <DialogDescription>Update their details, or set / reset their staff login.</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={save}>
          <div className="space-y-1.5">
            <Label htmlFor="edit-name">Full name</Label>
            <Input id="edit-name" value={name} onChange={e => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-email">Email</Label>
            <Input id="edit-email" type="email" value={email} onChange={e => setEmail(e.target.value)} />
            <p className="text-xs text-muted-foreground">Used for Google sign-in and decline emails.</p>
          </div>
          <div className="rounded-lg border border-border p-3 space-y-3">
            <p className="text-sm font-medium">Staff login</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="edit-username">Username</Label>
                <Input id="edit-username" autoCapitalize="none" value={username} onChange={e => setUsername(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-password">{target.hasPassword ? "New password" : "Password"}</Label>
                <Input id="edit-password" placeholder={target.hasPassword ? "Leave blank to keep" : "6+ characters"} value={password} onChange={e => setPassword(e.target.value)} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={saveProfile.isPending || saveLogin.isPending}>Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const ROLE_COLORS: Record<string, string> = {
  manager: "bg-primary/10 text-primary border-primary/20",
  head_chef: "bg-emerald-100 text-emerald-700 border-emerald-200",
  staff: "bg-gray-100 text-gray-600 border-gray-200",
};
const ROLE_LABELS: Record<string, string> = { manager: "Manager", head_chef: "Head Chef", staff: "Staff" };

export default function Users() {
  const { user } = useAuth();
  const [, navigate] = useLocation();

  useEffect(() => {
    if (user && user.role !== "manager") navigate("/dashboard");
  }, [user, navigate]);

  const { data: usersData = [], isLoading } = trpc.dashboard.listUsers.useQuery();
  const users = usersData as unknown as ListedUser[];
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<ListedUser | null>(null);
  const [resetting, setResetting] = useState<ListedUser | null>(null);
  const [deleting, setDeleting] = useState<ListedUser | null>(null);
  const [showRemoved, setShowRemoved] = useState(false);
  const utils = trpc.useUtils();
  const restore = trpc.dashboard.restoreUser.useMutation({
    onSuccess: () => {
      utils.dashboard.listUsers.invalidate();
      toast.success("Account restored. Approve it to give access again.");
    },
    onError: e => toast.error(e.message),
  });
  const removedCount = users.filter(u => u.removedAt).length;
  const visibleUsers = users.filter(u => (showRemoved ? true : !u.removedAt));

  const updateRole = trpc.dashboard.updateUserRole.useMutation({
    onSuccess: () => { utils.dashboard.listUsers.invalidate(); toast.success("Role updated"); },
    onError: (e) => toast.error(e.message),
  });

  const approveUser = trpc.dashboard.approveUser.useMutation({
    onSuccess: () => { utils.dashboard.listUsers.invalidate(); toast.success("Access updated"); },
    onError: (e) => toast.error(e.message),
  });

  const pendingCount = users.filter((u) => !u.removedAt && !(u as { isApproved?: number }).isApproved).length;

  return (
    <AppLayout>
      <div className="p-6 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Manage Users</h1>
            <p className="text-sm text-muted-foreground mt-0.5">Approve access and assign roles to staff members</p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {pendingCount > 0 && (
              <div className="flex items-center gap-2 bg-yellow-50 border border-yellow-200 rounded-lg px-3 py-2 text-sm text-yellow-700">
                <Clock className="w-4 h-4 shrink-0" />
                <span><strong>{pendingCount}</strong> user{pendingCount > 1 ? "s" : ""} awaiting approval</span>
              </div>
            )}
            <Button variant="outline" className="gap-2" asChild>
              <a href="/api/backup" download>
                <Download className="w-4 h-4" /> Download backup
              </a>
            </Button>
            <Button className="gap-2" onClick={() => setAddOpen(true)}>
              <UserPlus className="w-4 h-4" /> Add staff login
            </Button>
          </div>
        </div>
        <AddStaffDialog open={addOpen} onOpenChange={setAddOpen} />
        <EditUserDialog target={editing} onClose={() => setEditing(null)} />
        <ResetPasswordDialog target={resetting} onClose={() => setResetting(null)} />
        <DeleteUserDialog target={deleting} onClose={() => setDeleting(null)} />

        {removedCount > 0 && (
          <label className="flex w-fit items-center gap-2 text-sm text-muted-foreground">
            <input type="checkbox" checked={showRemoved} onChange={e => setShowRemoved(e.target.checked)} />
            Show removed accounts ({removedCount})
          </label>
        )}
        <div className="bg-card border border-border rounded-xl overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50">
                <TableHead>Name</TableHead>
                <TableHead>Sign-in</TableHead>
                <TableHead>Access</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Change Role</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={7} className="text-center py-12 text-muted-foreground">Loading users...</TableCell></TableRow>
              ) : visibleUsers.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-12 text-muted-foreground">
                    <UsersIcon className="w-10 h-10 mx-auto mb-2 opacity-30" />
                    <p>No users yet. Staff will appear here after signing in.</p>
                  </TableCell>
                </TableRow>
              ) : visibleUsers.map((u) => {
                const isApproved = !!(u as { isApproved?: number }).isApproved;
                const isMe = u.id === user?.id;
                if (u.removedAt) {
                  return (
                    <TableRow key={u.id} className="bg-muted/40 text-muted-foreground">
                      <TableCell colSpan={6}>
                        <span className="font-medium line-through">{u.name ?? "Unnamed"}</span>
                        <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs">Removed {new Date(u.removedAt).toLocaleDateString()}</span>
                        <span className="ml-2 text-xs">Can't sign in · name kept on past records</span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Button variant="ghost" size="sm" className="h-8 gap-1.5" onClick={() => restore.mutate({ userId: u.id })} disabled={restore.isPending}>
                          <RotateCcw className="w-3.5 h-3.5" /> Restore
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                }
                return (
                  <TableRow key={u.id} className={`hover:bg-muted/30 transition-colors ${!isApproved ? "bg-yellow-50/50" : ""}`}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                          <span className="text-xs font-bold text-primary">{(u.name ?? "U").charAt(0).toUpperCase()}</span>
                        </div>
                        <span className="font-medium text-foreground">{u.name ?? "—"}</span>
                        {isMe && <Badge variant="outline" className="text-xs">You</Badge>}
                      </div>
                    </TableCell>
                    <TableCell><SignInMethods u={u} /></TableCell>
                    <TableCell>
                      {isMe ? (
                        <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200 gap-1">
                          <CheckCircle className="w-3 h-3" /> Approved
                        </Badge>
                      ) : isApproved ? (
                        <div className="flex items-center gap-2">
                          <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200 gap-1">
                            <CheckCircle className="w-3 h-3" /> Approved
                          </Badge>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs text-destructive hover:text-destructive px-2"
                            onClick={() => approveUser.mutate({ userId: u.id, approved: false })}
                            disabled={approveUser.isPending}
                          >
                            Revoke
                          </Button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <Badge className="bg-yellow-100 text-yellow-700 border-yellow-200 gap-1">
                            <Clock className="w-3 h-3" /> Pending
                          </Badge>
                          <Button
                            size="sm"
                            className="h-7 text-xs px-3"
                            onClick={() => approveUser.mutate({ userId: u.id, approved: true })}
                            disabled={approveUser.isPending}
                          >
                            Approve
                          </Button>
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge className={ROLE_COLORS[u.role]}>{ROLE_LABELS[u.role] ?? u.role}</Badge>
                    </TableCell>
                    <TableCell>
                      {!isMe ? (
                        <Select
                          value={u.role}
                          onValueChange={(v) => updateRole.mutate({ userId: u.id, role: v as Role })}
                        >
                          <SelectTrigger className="w-36 h-8 text-sm">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="staff">Staff</SelectItem>
                            <SelectItem value="head_chef">Head Chef</SelectItem>
                            <SelectItem value="manager">Manager</SelectItem>
                          </SelectContent>
                        </Select>
                      ) : (
                        <span className="text-xs text-muted-foreground">Cannot change own role</span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{new Date(u.createdAt).toLocaleDateString()}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {!isMe && (
                        <Button variant="ghost" size="icon" className="h-8 w-8" title="Reset password (temporary)" aria-label={`Reset password for ${u.name ?? "account"}`} onClick={() => setResetting(u)}>
                          <KeyRound className="w-4 h-4" />
                        </Button>
                      )}
                      <Button variant="ghost" size="icon" className="h-8 w-8" title="Edit name, email or staff login" aria-label={`Edit ${u.name ?? "account"}`} onClick={() => setEditing(u)}>
                        <Pencil className="w-4 h-4" />
                      </Button>
                      {!isMe && (
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-red-700 hover:text-red-800" title="Delete account" aria-label={`Delete ${u.name ?? "account"}`} onClick={() => setDeleting(u)}>
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        <div className="bg-muted/40 border border-border rounded-lg p-4 text-sm text-muted-foreground">
          <p><strong className="text-foreground">How it works:</strong> Staff can sign in two ways. <strong className="text-foreground">Google:</strong> the first time someone signs in with Google, they land on a waiting screen until you approve them here. <strong className="text-foreground">Staff login:</strong> use “Add staff login” to create a username and password — those accounts are approved right away. Forgot password? Press the 🔑 button to make a temporary one — they choose their own at their next sign-in, so there's no need for a new account. Use ✏️ to change names, emails or usernames. 🗑 deletes an account: if it has no records it's erased; if it has history it's removed (hidden, can't sign in) and the name stays on past records. You can revoke access at any time.</p>
          <p className="mt-2"><strong className="text-foreground">Backups:</strong> “Download backup” saves a complete copy of all app data. Keep one weekly somewhere safe (e.g. Google Drive).</p>
        </div>
      </div>
    </AppLayout>
  );
}
