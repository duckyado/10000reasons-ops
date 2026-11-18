import AppLayout from "@/components/AppLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { trpc } from "@/lib/trpc";
import { useState } from "react";
import { Download, Activity, Plus, Pencil, Trash2, Filter } from "lucide-react";

const ENCODER_COLORS = [
  "bg-primary text-primary-foreground","bg-emerald-500 text-white","bg-blue-500 text-white",
  "bg-purple-500 text-white","bg-pink-500 text-white","bg-orange-500 text-white",
  "bg-teal-500 text-white","bg-rose-500 text-white",
];
function encoderColor(name: string) {
  let h = 0; for (let i = 0; i < name.length; i++) h = name.charCodeAt(i) + ((h << 5) - h);
  return ENCODER_COLORS[Math.abs(h) % ENCODER_COLORS.length];
}
function initials(name: string) { return name.split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2); }

type LogRow = {
  id: number; action: string; entityType: string; entityId: number | null;
  entityName: string | null; details: string | null; createdAt: Date;
  beforeValue: string | null; afterValue: string | null; reason: string | null;
  performerName: string | null; performerRole: string | null;
};

function formatSnapshot(value: string | null) {
  if (!value) return "—";
  try {
    return Object.entries(JSON.parse(value) as Record<string, unknown>).map(([key, entry]) => `${key}: ${entry === null ? "—" : String(entry)}`).join(" · ");
  } catch {
    return value;
  }
}

function ActionBadge({ action }: { action: string }) {
  if (action === "create") return <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200 gap-1"><Plus className="w-3 h-3" />Added</Badge>;
  if (action === "update") return <Badge className="bg-blue-100 text-blue-700 border-blue-200 gap-1"><Pencil className="w-3 h-3" />Edited</Badge>;
  if (action === "delete") return <Badge className="bg-red-100 text-red-700 border-red-200 gap-1"><Trash2 className="w-3 h-3" />Deleted</Badge>;
  return <Badge variant="outline">{action}</Badge>;
}

function exportCSV(rows: LogRow[]) {
  const headers = ["Action", "Item Name", "Previous Value", "New Value", "Reason", "Details", "Performed By", "Role", "Date & Time"];
  const data = rows.map((r) => [r.action, r.entityName ?? "—", formatSnapshot(r.beforeValue), formatSnapshot(r.afterValue), r.reason ?? "—", r.details ?? "—", r.performerName ?? "—", r.performerRole?.replace("_"," ") ?? "—", new Date(r.createdAt).toLocaleString()]);
  const csv = [headers, ...data].map((row) => row.map((v) => `"${v}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `activity_log_${new Date().toISOString().split("T")[0]}.csv`; a.click();
  URL.revokeObjectURL(url);
}

export default function ActivityLog() {
  const [actionFilter, setActionFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [search, setSearch] = useState("");

  const { data: rawRows = [], isLoading } = trpc.audit.list.useQuery({
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    limit: 500,
  });

  const rows = (rawRows as LogRow[]).filter((r) => {
    if (actionFilter !== "all" && r.action !== actionFilter) return false;
    if (search && !r.entityName?.toLowerCase().includes(search.toLowerCase()) && !r.performerName?.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  return (
    <AppLayout>
      <div className="p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              <Activity className="w-6 h-6 text-primary" />Activity &amp; Change History
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">{isLoading ? "Loading..." : `${rows.length} immutable records`} · Who changed what, when, and from which value.</p>
          </div>
          <Button variant="outline" size="sm" className="gap-1.5 shrink-0" onClick={() => exportCSV(rows)} disabled={rows.length === 0}>
            <Download className="w-4 h-4" />Export CSV
          </Button>
        </div>

        <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 grid gap-3 sm:grid-cols-2 text-sm">
          <div><p className="font-semibold text-primary">Activity log</p><p className="text-muted-foreground mt-1">Shows operational events such as an item being added, edited, deleted, or a count handoff being endorsed.</p></div>
          <div><p className="font-semibold text-primary">Change history</p><p className="text-muted-foreground mt-1">For an edit, the previous input and new input are retained permanently with the editor and exact timestamp.</p></div>
        </div>

        {/* Filters */}
        <div className="bg-card border border-border rounded-xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground mb-1"><Filter className="w-4 h-4" />Filters</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Action</Label>
              <Select value={actionFilter} onValueChange={setActionFilter}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Actions</SelectItem>
                  <SelectItem value="create">Added</SelectItem>
                  <SelectItem value="update">Edited</SelectItem>
                  <SelectItem value="delete">Deleted</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Date From</Label>
              <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Date To</Label>
              <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Search</Label>
              <Input placeholder="Item or staff name..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>
          {(actionFilter !== "all" || dateFrom || dateTo || search) && (
            <Button variant="ghost" size="sm" className="text-xs text-muted-foreground" onClick={() => { setActionFilter("all"); setDateFrom(""); setDateTo(""); setSearch(""); }}>
              Clear all filters
            </Button>
          )}
        </div>

        {rows.length === 0 && !isLoading ? (
          <div className="bg-card border border-border rounded-xl p-12 text-center text-muted-foreground">
            <Activity className="w-12 h-12 mx-auto mb-3 opacity-20" />
            <p className="font-medium">No activity recorded yet</p>
            <p className="text-sm mt-1">Operational events and preserved before-and-after inventory edits will appear here.</p>
          </div>
        ) : (
          <div className="bg-card border border-border rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
            <Table className="min-w-[1040px] table-fixed">
              <TableHeader>
                <TableRow className="bg-muted/50">
                  <TableHead className="w-[110px]">Action</TableHead>
                  <TableHead className="w-[175px]">Item</TableHead>
                  <TableHead className="w-[390px]">Immutable History</TableHead>
                  <TableHead className="w-[185px]">Performed By</TableHead>
                  <TableHead className="w-[180px]">Date & Time</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow><TableCell colSpan={5} className="text-center py-10 text-muted-foreground">Loading...</TableCell></TableRow>
                ) : rows.map((r) => (
                  <TableRow key={r.id} className="hover:bg-muted/30 transition-colors">
                    <TableCell><ActionBadge action={r.action} /></TableCell>
                    <TableCell className="font-medium whitespace-normal break-words">{r.entityName ?? "—"}</TableCell>
                    <TableCell className="text-sm whitespace-normal break-words align-top">
                      {(r.beforeValue || r.afterValue || r.reason) ? (
                        <details className="group">
                          <summary className="cursor-pointer text-primary font-medium">View preserved values</summary>
                          <div className="mt-2 space-y-2 text-xs text-muted-foreground rounded-lg bg-muted/50 p-2.5 whitespace-normal break-words">
                            <p className="break-words"><span className="font-semibold text-foreground">Before:</span> {formatSnapshot(r.beforeValue)}</p>
                            <p className="break-words"><span className="font-semibold text-foreground">After:</span> {formatSnapshot(r.afterValue)}</p>
                            {r.reason && <p className="break-words"><span className="font-semibold text-foreground">Reason:</span> {r.reason}</p>}
                          </div>
                        </details>
                      ) : <span className="text-muted-foreground" title={r.details ?? ""}>{r.details ?? "—"}</span>}
                    </TableCell>
                    <TableCell className="align-top">
                      {r.performerName ? (
                        <div className="flex items-center gap-2">
                          <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${encoderColor(r.performerName)}`}>{initials(r.performerName)}</div>
                          <div className="min-w-0">
                            <p className="text-sm font-medium leading-tight break-words">{r.performerName}</p>
                            <p className="text-xs text-muted-foreground capitalize leading-tight mt-0.5 break-words">{r.performerRole?.replace("_", " ")}</p>
                          </div>
                        </div>
                      ) : <span className="text-muted-foreground text-sm">—</span>}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground whitespace-normal break-words align-top leading-tight">{new Date(r.createdAt).toLocaleString()}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
