import AppLayout from "@/components/AppLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { useMemo } from "react";
import { Package, ShoppingCart, Calendar, AlertTriangle, TrendingDown, Clock } from "lucide-react";
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts";

const STATUS_LABELS: Record<string, string> = {
  pending: "Pending", chef_approved: "Chef Approved", chef_rejected: "Chef Rejected",
  manager_approved: "Approved", manager_rejected: "Rejected",
};
const LEAVE_TYPE_LABELS: Record<string, string> = { regular: "Regular", emergency: "Emergency", sick: "Sick", others: "Others" };
const LEAVE_STATUS_COLORS: Record<string, string> = {
  pending: "bg-yellow-100 text-yellow-700 border-yellow-200",
  approved: "bg-emerald-100 text-emerald-700 border-emerald-200",
  rejected: "bg-red-100 text-red-700 border-red-200",
};

export default function Dashboard() {
  const { user } = useAuth();
  const role = user?.role as string;

  const { data: stats, isLoading } = trpc.dashboard.stats.useQuery();
  const { data: trendData = [] } = trpc.inventory.getUsageTrend.useQuery({ days: 14 });
  const { data: inventoryItems = [] } = trpc.inventory.list.useQuery();

  // Build chart data: group by date, sum across all items
  const chartData = useMemo(() => {
    const byDate: Record<string, number> = {};
    trendData.forEach((row) => {
      const d = row.date as string;
      byDate[d] = (byDate[d] ?? 0) + Number(row.totalUsed);
    });
    return Object.entries(byDate)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, total]) => ({ date: date.slice(5), total: Number(total.toFixed(3)) }));
  }, [trendData]);

  // Per-item trend for top 5 items
  const itemTrendData = useMemo(() => {
    const itemNames: Record<number, string> = {};
    inventoryItems.forEach((i) => { itemNames[i.id] = i.name; });
    const byDateItem: Record<string, Record<string, number>> = {};
    trendData.forEach((row) => {
      const d = row.date as string;
      const name = itemNames[row.inventoryItemId] ?? `Item ${row.inventoryItemId}`;
      if (!byDateItem[d]) byDateItem[d] = {};
      byDateItem[d][name] = (byDateItem[d][name] ?? 0) + Number(row.totalUsed);
    });
    return Object.entries(byDateItem)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, items]) => ({ date: date.slice(5), ...items }));
  }, [trendData, inventoryItems]);

  const topItems = useMemo(() => {
    const totals: Record<string, number> = {};
    trendData.forEach((row) => {
      const name = inventoryItems.find((i) => i.id === row.inventoryItemId)?.name ?? `Item ${row.inventoryItemId}`;
      totals[name] = (totals[name] ?? 0) + Number(row.totalUsed);
    });
    return Object.entries(totals).sort(([, a], [, b]) => b - a).slice(0, 5).map(([name]) => name);
  }, [trendData, inventoryItems]);

  const CHART_COLORS = ["#d97706", "#0ea5e9", "#10b981", "#8b5cf6", "#f43f5e"];

  if (isLoading) {
    return (
      <AppLayout>
        <div className="p-6 grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-28 bg-muted/50 rounded-xl animate-pulse" />
          ))}
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Dashboard</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Welcome back, {user?.name?.split(" ")[0] ?? "there"} — here's your operations overview
          </p>
        </div>

        {/* Overview Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Card>
            <CardContent className="pt-5 pb-5">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-3xl font-bold text-foreground">{stats?.inventoryCount ?? 0}</p>
                  <p className="text-sm text-muted-foreground mt-0.5">Inventory Items</p>
                </div>
                <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
                  <Package className="w-5 h-5 text-primary" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-5 pb-5">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-3xl font-bold text-foreground">{(stats?.pendingStockRequests ?? 0) + (stats?.chefApprovedRequests ?? 0)}</p>
                  <p className="text-sm text-muted-foreground mt-0.5">Pending Requests</p>
                  {stats?.chefApprovedRequests ? (
                    <p className="text-xs text-blue-600 mt-1">{stats.chefApprovedRequests} awaiting manager</p>
                  ) : null}
                </div>
                <div className="w-10 h-10 rounded-lg bg-blue-500/10 flex items-center justify-center">
                  <ShoppingCart className="w-5 h-5 text-blue-500" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-5 pb-5">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-3xl font-bold text-foreground">{stats?.pendingLeaves ?? 0}</p>
                  <p className="text-sm text-muted-foreground mt-0.5">Pending Leaves</p>
                </div>
                <div className="w-10 h-10 rounded-lg bg-purple-500/10 flex items-center justify-center">
                  <Calendar className="w-5 h-5 text-purple-500" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className={stats?.lowStockItems?.length ? "border-destructive/50" : ""}>
            <CardContent className="pt-5 pb-5">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-3xl font-bold text-foreground">{stats?.lowStockItems?.length ?? 0}</p>
                  <p className="text-sm text-muted-foreground mt-0.5">Low Stock Alerts</p>
                </div>
                <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${stats?.lowStockItems?.length ? "bg-destructive/10" : "bg-muted"}`}>
                  <AlertTriangle className={`w-5 h-5 ${stats?.lowStockItems?.length ? "text-destructive" : "text-muted-foreground"}`} />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Usage Trend Chart */}
          <Card className="lg:col-span-2">
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-semibold">Stock Usage — Last 14 Days</CardTitle>
            </CardHeader>
            <CardContent>
              {chartData.length === 0 ? (
                <div className="h-48 flex items-center justify-center text-muted-foreground text-sm">
                  <TrendingDown className="w-8 h-8 mr-2 opacity-30" />
                  No usage data yet. Log inventory usage to see trends.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height={200}>
                  <AreaChart data={chartData}>
                    <defs>
                      <linearGradient id="usageGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#d97706" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#d97706" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" />
                    <YAxis tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" />
                    <Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: "8px", fontSize: "12px" }} />
                    <Area type="monotone" dataKey="total" stroke="#d97706" strokeWidth={2} fill="url(#usageGrad)" name="Total Used" />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          {/* Low Stock Alerts */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-destructive" />
                Low Stock Alerts
              </CardTitle>
            </CardHeader>
            <CardContent>
              {!stats?.lowStockItems?.length ? (
                <div className="text-center py-6 text-muted-foreground text-sm">
                  <p>All stock levels are OK.</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {stats.lowStockItems.map((item) => (
                    <div key={item.id} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                      <div>
                        <p className="text-sm font-medium text-foreground">{item.name}</p>
                        <p className="text-xs text-muted-foreground">{item.category ?? "Uncategorized"}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-mono font-semibold text-destructive">{item.quantity} {item.unit}</p>
                        <p className="text-xs text-muted-foreground">min: {item.lowStockThreshold}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Recent Stock Requests */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-semibold">Recent Stock Requests</CardTitle>
            </CardHeader>
            <CardContent>
              {!stats?.recentStockRequests?.length ? (
                <p className="text-sm text-muted-foreground text-center py-4">No requests yet.</p>
              ) : (
                <div className="space-y-2">
                  {stats.recentStockRequests.map((req) => (
                    <div key={req.id} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                      <div>
                        <p className="text-sm font-medium text-foreground">{req.itemName}</p>
                        <p className="text-xs text-muted-foreground">{req.quantityNeeded} {req.unit} · {new Date(req.createdAt).toLocaleDateString()}</p>
                      </div>
                      <Badge className={
                        req.status === "manager_approved" ? "bg-emerald-100 text-emerald-700 border-emerald-200" :
                        req.status.includes("rejected") ? "bg-red-100 text-red-700 border-red-200" :
                        "bg-yellow-100 text-yellow-700 border-yellow-200"
                      }>
                        {STATUS_LABELS[req.status]}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Recent Leaves */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-semibold">Recent Leave Filings</CardTitle>
            </CardHeader>
            <CardContent>
              {!stats?.recentLeaves?.length ? (
                <p className="text-sm text-muted-foreground text-center py-4">No leave filings yet.</p>
              ) : (
                <div className="space-y-2">
                  {stats.recentLeaves.map((leave) => (
                    <div key={leave.id} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                      <div>
                        <p className="text-sm font-medium text-foreground capitalize">{LEAVE_TYPE_LABELS[leave.leaveType]} Leave</p>
                        <p className="text-xs text-muted-foreground">
                          {new Date(leave.startDate).toLocaleDateString()} — {new Date(leave.endDate).toLocaleDateString()}
                        </p>
                      </div>
                      <Badge className={LEAVE_STATUS_COLORS[leave.status]}>{leave.status}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </AppLayout>
  );
}
