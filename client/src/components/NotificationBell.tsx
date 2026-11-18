import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import {
  getExistingSubscription,
  needsHomeScreenFirst,
  pushSupported,
  subscribeToPush,
} from "@/lib/push";
import { Bell, BellRing, CheckCheck, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";

function timeAgo(value: string | Date) {
  const diff = Date.now() - new Date(value).getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(value).toLocaleDateString();
}

function PhoneNotificationsSetup() {
  const { data: publicKey } = trpc.notifications.pushPublicKey.useQuery(undefined, { staleTime: Infinity });
  const subscribe = trpc.notifications.subscribePush.useMutation();
  const [state, setState] = useState<"checking" | "on" | "off" | "unsupported" | "homescreen">("checking");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (needsHomeScreenFirst()) return setState("homescreen");
    if (!pushSupported()) return setState("unsupported");
    getExistingSubscription()
      .then(sub => setState(sub && Notification.permission === "granted" ? "on" : "off"))
      .catch(() => setState("off"));
  }, []);

  if (state === "checking" || state === "unsupported") return null;

  if (state === "homescreen") {
    return (
      <div className="flex gap-2 rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
        <Smartphone className="w-4 h-4 shrink-0 mt-0.5" />
        <span>
          For phone pop-ups on iPhone: tap <strong>Share</strong> → <strong>Add to Home Screen</strong>, open the app from
          your Home Screen, then turn them on here.
        </span>
      </div>
    );
  }

  if (state === "on") {
    return (
      <p className="flex items-center gap-1.5 text-xs text-emerald-700">
        <BellRing className="w-3.5 h-3.5" /> Phone pop-ups are on for this device.
      </p>
    );
  }

  const enable = async () => {
    if (!publicKey) return;
    setBusy(true);
    try {
      const sub = await subscribeToPush(publicKey);
      const json = sub.toJSON();
      await subscribe.mutateAsync({
        endpoint: sub.endpoint,
        keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" },
      });
      setState("on");
      toast.success("Phone pop-ups turned on for this device");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not turn on pop-ups");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button size="sm" variant="outline" className="w-full gap-2" onClick={enable} disabled={busy || !publicKey}>
      <Smartphone className="w-4 h-4" />
      Turn on phone pop-ups
    </Button>
  );
}

export default function NotificationBell({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const { data: unread = 0 } = trpc.notifications.unreadCount.useQuery(undefined, {
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const { data: items = [], isLoading } = trpc.notifications.list.useQuery(undefined, { enabled: open });
  const markRead = trpc.notifications.markRead.useMutation({
    onSuccess: () => {
      utils.notifications.unreadCount.invalidate();
      utils.notifications.list.invalidate();
    },
  });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          className={cn("relative p-2 rounded-lg hover:bg-accent transition-colors", className)}
          aria-label={unread > 0 ? `${unread} unread notifications` : "Notifications"}
        >
          <Bell className="w-5 h-5" />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(22rem,calc(100vw-1.5rem))] p-0">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <p className="font-semibold text-sm">Notifications</p>
          {unread > 0 && (
            <button
              className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => markRead.mutate({})}
            >
              <CheckCheck className="w-3.5 h-3.5" /> Mark all read
            </button>
          )}
        </div>
        <div className="max-h-[60vh] overflow-y-auto">
          {isLoading ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">Loading…</p>
          ) : items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">No notifications yet.</p>
          ) : (
            items.map(item => (
              <button
                key={item.id}
                className={cn(
                  "w-full text-left px-4 py-3 border-b border-border last:border-b-0 hover:bg-muted/50 transition-colors",
                  !item.readAt && "bg-amber-50/70"
                )}
                onClick={() => {
                  if (!item.readAt) markRead.mutate({ id: item.id });
                  setOpen(false);
                  if (item.link) navigate(item.link);
                }}
              >
                <div className="flex items-start gap-2">
                  {!item.readAt && <span className="mt-1.5 w-2 h-2 rounded-full bg-red-600 shrink-0" />}
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">{item.title}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{item.content}</p>
                    <p className="text-[11px] text-muted-foreground/80 mt-1">{timeAgo(item.createdAt)}</p>
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
        <div className="px-4 py-3 border-t border-border">
          <PhoneNotificationsSetup />
        </div>
      </PopoverContent>
    </Popover>
  );
}
