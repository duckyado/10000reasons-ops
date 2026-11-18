import AppLayout from "@/components/AppLayout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { useEffect } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { Users as UsersIcon, CheckCircle, XCircle, Clock } from "lucide-react";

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

  const { data: users = [], isLoading } = trpc.dashboard.listUsers.useQuery();
  const utils = trpc.useUtils();

  const updateRole = trpc.dashboard.updateUserRole.useMutation({
    onSuccess: () => { utils.dashboard.listUsers.invalidate(); toast.success("Role updated"); },
    onError: (e) => toast.error(e.message),
  });

  const approveUser = trpc.dashboard.approveUser.useMutation({
    onSuccess: () => { utils.dashboard.listUsers.invalidate(); toast.success("Access updated"); },
    onError: (e) => toast.error(e.message),
  });

  const pendingCount = users.filter((u) => !(u as { isApproved?: number }).isApproved).length;

  return (
    <AppLayout>
      <div className="p-6 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Manage Users</h1>
            <p className="text-sm text-muted-foreground mt-0.5">Approve access and assign roles to staff members</p>
          </div>
          {pendingCount > 0 && (
            <div className="flex items-center gap-2 bg-yellow-50 border border-yellow-200 rounded-lg px-3 py-2 text-sm text-yellow-700">
              <Clock className="w-4 h-4 shrink-0" />
              <span><strong>{pendingCount}</strong> user{pendingCount > 1 ? "s" : ""} awaiting approval</span>
            </div>
          )}
        </div>

        <div className="bg-card border border-border rounded-xl overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50">
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Access</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Change Role</TableHead>
                <TableHead>Joined</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={6} className="text-center py-12 text-muted-foreground">Loading users...</TableCell></TableRow>
              ) : users.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-12 text-muted-foreground">
                    <UsersIcon className="w-10 h-10 mx-auto mb-2 opacity-30" />
                    <p>No users yet. Staff will appear here after signing in.</p>
                  </TableCell>
                </TableRow>
              ) : users.map((u) => {
                const isApproved = !!(u as { isApproved?: number }).isApproved;
                const isMe = u.id === user?.id;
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
                    <TableCell className="text-sm text-muted-foreground">{u.email ?? "—"}</TableCell>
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
                      <Badge className={ROLE_COLORS[u.role]}>{ROLE_LABELS[u.role]}</Badge>
                    </TableCell>
                    <TableCell>
                      {!isMe ? (
                        <Select
                          value={u.role}
                          onValueChange={(v) => updateRole.mutate({ userId: u.id, role: v as "staff" | "head_chef" | "manager" })}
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
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        <div className="bg-muted/40 border border-border rounded-lg p-4 text-sm text-muted-foreground">
          <p><strong className="text-foreground">How it works:</strong> When a staff member signs in for the first time, they land on a waiting screen and cannot access any features. You approve them here, then assign their role. You can also revoke access at any time.</p>
        </div>
      </div>
    </AppLayout>
  );
}
