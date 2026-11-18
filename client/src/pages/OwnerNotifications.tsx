import AppLayout from "@/components/AppLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { BellRing, Check, History, ShieldAlert, TriangleAlert } from "lucide-react";
import { Link } from "wouter";

type OwnerNotification = { id: number; type: "recurring_discrepancy" | "high_value_inventory_drop"; title: string; content: string; itemName: string | null; inventoryItemId: number | null; comparisonReportId: number | null; readAt: Date | null; createdAt: Date };

function notificationStyle(type: OwnerNotification["type"]) {
  return type === "high_value_inventory_drop"
    ? { label: "High-value drop", icon: <TriangleAlert className="h-4 w-4" />, box: "border-red-300 bg-red-50/40", iconBox: "bg-red-100 text-red-800", badge: "border-red-300 bg-red-100 text-red-800" }
    : { label: "Recurring discrepancy", icon: <ShieldAlert className="h-4 w-4" />, box: "border-amber-300 bg-amber-50/40", iconBox: "bg-amber-100 text-amber-800", badge: "border-amber-300 bg-amber-100 text-amber-800" };
}

export default function OwnerNotifications() {
  const { user } = useAuth();
  const { data = [], isLoading } = trpc.reconcile.getOwnerNotifications.useQuery({ limit: 100 }, { enabled: user?.role === "manager" });
  const utils = trpc.useUtils();
  const markRead = trpc.reconcile.markOwnerNotificationRead.useMutation({ onSuccess: () => utils.reconcile.getOwnerNotifications.invalidate() });
  const notifications = data as OwnerNotification[];
  const unreadCount = notifications.filter((notification) => !notification.readAt).length;
  const highValueDrops = notifications.filter((notification) => notification.type === "high_value_inventory_drop").length;

  return <AppLayout><div className="max-w-5xl space-y-5 p-4 sm:p-6"><div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"><div><h1 className="flex items-center gap-2 text-2xl font-bold text-foreground"><BellRing className="h-6 w-6 text-primary" />Owner Alerts</h1><p className="mt-1 text-sm text-muted-foreground">Recurring reconciliation flags and sharp weekly drops for your watched high-value items appear here and are sent to the project owner.</p></div><div className="flex flex-wrap gap-2"><Link href="/count-history"><Button variant="outline" className="gap-1.5"><History className="h-4 w-4" />Inventory comparison</Button></Link><Link href="/reconcile-history"><Button variant="outline" className="gap-1.5"><ShieldAlert className="h-4 w-4" />Discrepancy trends</Button></Link></div></div><div className="grid gap-3 sm:grid-cols-2"><div className="rounded-xl border border-primary/20 bg-primary/5 p-4"><p className="font-semibold text-primary">{unreadCount} unread alert{unreadCount === 1 ? "" : "s"}</p><p className="mt-1 text-sm text-muted-foreground">Mark alerts as read after reviewing the relevant inventory movement or discrepancy.</p></div><div className="rounded-xl border border-red-200 bg-red-50/50 p-4"><p className="font-semibold text-red-800">{highValueDrops} high-value drop alert{highValueDrops === 1 ? "" : "s"}</p><p className="mt-1 text-sm text-red-900/75">These are created when a saved manager comparison crosses a watched item’s sharp-drop threshold.</p></div></div>{isLoading ? <p className="py-10 text-center text-muted-foreground">Loading owner alerts...</p> : notifications.length === 0 ? <div className="rounded-xl border border-dashed border-border p-12 text-center text-muted-foreground"><BellRing className="mx-auto mb-3 h-12 w-12 opacity-20" /><p className="font-medium">No owner alerts yet</p><p className="mt-1 text-sm">Alerts will appear after a recurring reconciliation issue or when a watched high-value item drops sharply in a saved weekly comparison.</p></div> : <div className="space-y-3">{notifications.map((notification) => { const style = notificationStyle(notification.type); return <article key={notification.id} className={`rounded-xl border p-4 ${notification.readAt ? "border-border bg-card" : style.box}`}><div className="flex flex-col gap-3 sm:flex-row sm:items-start"><div className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${style.iconBox}`}>{style.icon}</div><div className="flex-1"><div className="flex flex-wrap items-center gap-2"><p className="font-semibold">{notification.title}</p><Badge variant="outline" className={style.badge}>{style.label}</Badge>{!notification.readAt && <Badge className={style.badge}>New</Badge>}</div><p className="mt-1 text-sm text-muted-foreground">{notification.content}</p><p className="mt-2 text-xs text-muted-foreground">{new Date(notification.createdAt).toLocaleString()}</p></div>{!notification.readAt && <Button size="sm" variant="outline" onClick={() => markRead.mutate({ id: notification.id })} disabled={markRead.isPending} className="shrink-0 gap-1.5"><Check className="h-3.5 w-3.5" />Mark read</Button>}</div></article>; })}</div>}</div></AppLayout>;
}
