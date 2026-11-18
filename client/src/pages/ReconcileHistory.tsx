import AppLayout from "@/components/AppLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { trpc } from "@/lib/trpc";
import { buildRecurringDiscrepancyCsv } from "@shared/recurringDiscrepancyReport";
import { getWeeklyReportRange } from "@shared/weeklyReportRange";
import { useAuth } from "@/_core/hooks/useAuth";
import { useMemo, useState } from "react";
import { ArrowLeft, Download, History, CheckCircle2, AlertTriangle, TrendingUp, Flag, Trash2 } from "lucide-react";

type Session = {
  id: number; sessionLabel: string | null; totalItems: number; matchCount: number;
  discrepancyCount: number; missingInSiteCount: number; missingInUtakCount: number;
  createdAt: Date; uploaderName: string | null;
};
type SessionRow = {
  id: number; itemName: string; utakQty: string | null; utakUnit: string | null;
  siteQty: string | null; siteUnit: string | null; qtyDiff: string | null;
  pctDiff: string | null; status: string; correctedUnit: string | null; matchNote: string | null;
  settlementStatus: "open" | "settled" | "dismissed"; settlementAction: string | null; settlementNote: string | null;
  settledById: number | null; settledAt: Date | null; createdAt: Date;
};
type Trend = { itemName: string; occurrences: number; totalAbsVariance: number; leadingDirection: string; recommendation: string; latestResolvedAt: Date; isRecurring: boolean };
type DiscrepancyEvent = { id: number; itemName: string; systemQty: string | null; systemUnit: string | null; countedQty: string | null; countedUnit: string | null; qtyDiff: string | null; direction: string; action: string; resolutionNote: string | null; resolvedAt: Date; resolvedByName: string | null };
type RecurringReview = { id: number; itemName: string; occurrenceCount: number; action: "monitor" | "review" | "deleted"; note: string | null; reviewedAt: Date; reviewedByName: string | null };
type RecurringCategorySummary = { category: string; recurringItems: number; totalOccurrences: number; totalAbsVariance: number; itemNames: string[] };

function StatusBadge({ status }: { status: string }) {
  if (status === "match") return <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200">Match</Badge>;
  if (status === "discrepancy") return <Badge className="bg-yellow-100 text-yellow-700 border-yellow-200">Discrepancy</Badge>;
  if (status === "unit_mismatch") return <Badge className="bg-orange-100 text-orange-700 border-orange-200">Unit Mismatch</Badge>;
  if (status === "needs_review") return <Badge className="bg-orange-100 text-orange-700 border-orange-200">Needs Review</Badge>;
  if (status === "missing_site") return <Badge variant="destructive">Not in Site</Badge>;
  if (status === "missing_utak") return <Badge className="bg-blue-100 text-blue-700 border-blue-200">Not in Utak</Badge>;
  return <Badge variant="outline">{status}</Badge>;
}

function exportSessionCSV(rows: SessionRow[], label: string) {
  const headers = ["Item","Utak Qty","Utak Unit","Site Qty","Site Unit","Difference","% Diff","Status","Corrected Unit","Review Note"];
  const data = rows.map((r) => [r.itemName, r.utakQty??"—", r.utakUnit??"—", r.siteQty??"—", r.siteUnit??"—", r.qtyDiff??"—", r.pctDiff??"—", r.status, r.correctedUnit??"—", r.matchNote??"—"]);
  const csv = [headers,...data].map((row) => row.map((v) => `"${v}"`).join(",")).join("\n");
  const blob = new Blob([csv],{type:"text/csv"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href=url; a.download=`reconcile_${label.replace(/\s+/g,"_")}.csv`; a.click(); URL.revokeObjectURL(url);
}

function SettlementDialog({ row, onClose }: { row: SessionRow | null; onClose: () => void }) {
  const [note, setNote] = useState("");
  const utils = trpc.useUtils();
  const settle = trpc.reconcile.settleDiscrepancy.useMutation({
    onSuccess: () => {
      utils.reconcile.getSessionRows.invalidate();
      utils.reconcile.getDiscrepancyHistory.invalidate();
      utils.reconcile.getTrendInsights.invalidate();
      utils.inventory.list.invalidate();
      onClose();
    },
  });
  if (!row) return null;
  const submit = (action: "apply_utak_count" | "dismissed") => settle.mutate({ rowId: row.id, action, resolutionNote: note || undefined });
  return <Dialog open={Boolean(row)} onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="max-w-md">
      <DialogHeader><DialogTitle>Settle Discrepancy</DialogTitle></DialogHeader>
      <div className="space-y-3 text-sm">
        <div className="rounded-lg bg-muted p-3"><p className="font-semibold">{row.itemName}</p><p className="text-muted-foreground mt-1">Online: {row.siteQty ?? "—"} {row.siteUnit ?? ""} · Utak count: {row.utakQty ?? "—"} {row.correctedUnit ?? row.utakUnit ?? ""}</p></div>
        <p className="text-muted-foreground">Applying the Utak count updates the online inventory quantity and preserves this original discrepancy in history. Dismissing keeps the online quantity unchanged.</p>
        <div className="space-y-1.5"><Label>Resolution note</Label><Input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Cause, correction, or follow-up action" /></div>
      </div>
      <DialogFooter className="flex-col-reverse sm:flex-row gap-2">
        <Button variant="outline" onClick={() => submit("dismissed")} disabled={settle.isPending}>Dismiss without change</Button>
        <Button onClick={() => submit("apply_utak_count")} disabled={settle.isPending || !row.utakQty || !row.utakUnit}>{settle.isPending ? "Saving..." : "Apply Utak Count"}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function RecurringReviewDialog({ trend, onClose }: { trend: Trend | null; onClose: () => void }) {
  const [note, setNote] = useState("");
  const utils = trpc.useUtils();
  const review = trpc.reconcile.reviewRecurringDiscrepancy.useMutation({
    onSuccess: () => { utils.reconcile.getRecurringDiscrepancyReviews.invalidate(); utils.reconcile.getTrendInsights.invalidate(); utils.inventory.list.invalidate(); onClose(); },
  });
  if (!trend) return null;
  const submit = (action: "monitor" | "review" | "deleted") => {
    if (action === "deleted" && !confirm(`Delete "${trend.itemName}" from online inventory? The item will remain in discrepancy history and this action is logged.`)) return;
    review.mutate({ itemName: trend.itemName, occurrenceCount: trend.occurrences, action, note: note || undefined });
  };
  return <Dialog open={Boolean(trend)} onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="max-w-md"><DialogHeader><DialogTitle>Review Recurring Discrepancy</DialogTitle></DialogHeader>
      <div className="space-y-3 text-sm"><div className="rounded-lg border border-amber-300 bg-amber-50 p-3"><p className="font-semibold text-amber-950">{trend.itemName}</p><p className="text-amber-900/75 mt-1">Flagged after {trend.occurrences} settled or dismissed discrepancies. Total absolute variance: {trend.totalAbsVariance}.</p></div><p className="text-muted-foreground">Keep &amp; monitor retains the item. Mark for review records a manager follow-up. Delete removes the online inventory item only; reconciliation history is preserved.</p><div className="space-y-1.5"><Label>Manager note</Label><Input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Cause, decision, or next action" /></div></div>
      <DialogFooter className="flex-col-reverse sm:flex-row gap-2"><Button variant="outline" onClick={() => submit("monitor")} disabled={review.isPending}>Keep &amp; Monitor</Button><Button onClick={() => submit("review")} disabled={review.isPending}>Mark for Review</Button><Button variant="destructive" onClick={() => submit("deleted")} disabled={review.isPending}><Trash2 className="w-3.5 h-3.5 mr-1" />Delete Inventory Item</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

function SessionDetail({ sessionId, label, onBack, isManager }: { sessionId: number; label: string; onBack: () => void; isManager: boolean }) {
  const { data: rows = [], isLoading } = trpc.reconcile.getSessionRows.useQuery({ sessionId });
  const typedRows = rows as SessionRow[];
  const [settlementRow, setSettlementRow] = useState<SessionRow | null>(null);

  const summary = {
    match: typedRows.filter(r=>r.status==="match").length,
    discrepancy: typedRows.filter(r=>r.status==="discrepancy"||r.status==="unit_mismatch"||r.status==="needs_review").length,
    missing_site: typedRows.filter(r=>r.status==="missing_site").length,
    missing_utak: typedRows.filter(r=>r.status==="missing_utak").length,
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onBack} className="gap-1.5"><ArrowLeft className="w-4 h-4" />Back</Button>
        <div className="flex-1">
          <h2 className="text-lg font-bold text-foreground">{label || "Untitled Session"}</h2>
          <p className="text-sm text-muted-foreground">{typedRows.length} items</p>
        </div>
        <Button variant="outline" size="sm" className="gap-1.5" onClick={() => exportSessionCSV(typedRows, label)} disabled={typedRows.length === 0}>
          <Download className="w-4 h-4" />Export CSV
        </Button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Match", count: summary.match, color: "text-emerald-600 bg-emerald-50 border-emerald-200" },
          { label: "Discrepancy", count: summary.discrepancy, color: "text-yellow-700 bg-yellow-50 border-yellow-200" },
          { label: "Not in Site", count: summary.missing_site, color: "text-red-700 bg-red-50 border-red-200" },
          { label: "Not in Utak", count: summary.missing_utak, color: "text-blue-700 bg-blue-50 border-blue-200" },
        ].map((s) => (
          <div key={s.label} className={`border rounded-xl p-3 text-center ${s.color}`}>
            <p className="text-2xl font-bold">{s.count}</p>
            <p className="text-xs font-medium mt-0.5">{s.label}</p>
          </div>
        ))}
      </div>

      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50">
                <TableHead>Item</TableHead>
                <TableHead>Utak Qty</TableHead><TableHead>Utak Unit</TableHead>
                <TableHead>Site Qty</TableHead><TableHead>Site Unit</TableHead>
                <TableHead>Difference</TableHead><TableHead>% Diff</TableHead>
                <TableHead>Status</TableHead><TableHead>Settlement</TableHead><TableHead>Corrected Unit</TableHead><TableHead>Review Note</TableHead>{isManager && <TableHead className="text-right">Action</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={isManager ? 12 : 11} className="text-center py-10 text-muted-foreground">Loading...</TableCell></TableRow>
              ) : typedRows.map((r) => (
                <TableRow key={r.id} className="hover:bg-muted/30">
                  <TableCell className="font-medium">{r.itemName}</TableCell>
                  <TableCell className="text-sm">{r.utakQty ?? "—"}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{r.utakUnit ?? "—"}</TableCell>
                  <TableCell className="text-sm">{r.siteQty ?? "—"}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{r.siteUnit ?? "—"}</TableCell>
                  <TableCell className="text-sm font-medium">
                    {r.qtyDiff !== null ? (
                      <span className={parseFloat(r.qtyDiff) > 0 ? "text-emerald-600" : parseFloat(r.qtyDiff) < 0 ? "text-red-600" : "text-muted-foreground"}>
                        {parseFloat(r.qtyDiff) > 0 ? "+" : ""}{r.qtyDiff}
                      </span>
                    ) : "—"}
                  </TableCell>
                  <TableCell className="text-sm">{r.pctDiff ?? "—"}</TableCell>
                  <TableCell><StatusBadge status={r.status} /></TableCell>
                  <TableCell>{r.status === "match" ? "—" : r.settlementStatus === "settled" ? <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200">Settled</Badge> : r.settlementStatus === "dismissed" ? <Badge variant="outline">Dismissed</Badge> : <Badge className="bg-amber-100 text-amber-800 border-amber-200">Open</Badge>}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{r.correctedUnit ?? "—"}</TableCell>
                  <TableCell className="max-w-[280px] text-xs text-muted-foreground whitespace-normal">{r.settlementNote ?? r.matchNote ?? "—"}</TableCell>
                  {isManager && <TableCell className="text-right">{r.status !== "match" && r.settlementStatus === "open" && <Button size="sm" onClick={() => setSettlementRow(r)}><CheckCircle2 className="w-3.5 h-3.5 mr-1" />Settle</Button>}</TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
      <SettlementDialog row={settlementRow} onClose={() => setSettlementRow(null)} />
    </div>
  );
}

export default function ReconcileHistory() {
  const [selectedSession, setSelectedSession] = useState<{ id: number; label: string } | null>(null);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const { user } = useAuth();
  const dateRange = useMemo(() => ({ from: dateFrom || undefined, to: dateTo || undefined }), [dateFrom, dateTo]);
  const { data: sessions = [], isLoading } = trpc.reconcile.getSessions.useQuery({ limit: 50 });
  const { data: trendData = [] } = trpc.reconcile.getTrendInsights.useQuery(dateRange);
  const { data: categorySummaryData = [] } = trpc.reconcile.getRecurringCategorySummary.useQuery(dateRange);
  const { data: discrepancyHistory = [] } = trpc.reconcile.getDiscrepancyHistory.useQuery({ limit: 5, ...dateRange });
  const { data: recurringReviewData = [] } = trpc.reconcile.getRecurringDiscrepancyReviews.useQuery({ limit: 100, ...dateRange });
  const typedSessions = sessions as Session[];
  const trends = trendData as Trend[];
  const categorySummary = categorySummaryData as RecurringCategorySummary[];
  const events = discrepancyHistory as DiscrepancyEvent[];
  const reviewsByItem = useMemo(() => new Map((recurringReviewData as RecurringReview[]).map((review) => [review.itemName.toLowerCase(), review])), [recurringReviewData]);
  const [reviewTrend, setReviewTrend] = useState<Trend | null>(null);
  const maxCategoryOccurrences = Math.max(1, ...categorySummary.map((entry) => entry.totalOccurrences));
  const setWeeklySummary = () => {
    const range = getWeeklyReportRange();
    setDateFrom(range.from);
    setDateTo(range.to);
  };
  const exportReport = () => {
    const csv = buildRecurringDiscrepancyCsv({ from: dateRange.from, to: dateRange.to, categories: categorySummary, trends, reviews: recurringReviewData as RecurringReview[] });
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    anchor.download = `recurring-discrepancy-report-${dateRange.from || "all"}-to-${dateRange.to || "today"}.csv`;
    anchor.click();
    URL.revokeObjectURL(anchor.href);
  };

  return (
    <AppLayout>
      <div className="p-6 space-y-5">
        {selectedSession ? (
          <SessionDetail
            sessionId={selectedSession.id}
            label={selectedSession.label}
            onBack={() => setSelectedSession(null)}
            isManager={user?.role === "manager"}
          />
        ) : (
          <>
            <div>
              <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
                <History className="w-6 h-6 text-primary" />Reconcile History
              </h1>
              <p className="text-sm text-muted-foreground mt-0.5">All saved Utak reconcile sessions</p>
            </div>

            <section className="bg-card border border-border rounded-xl p-4 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-end gap-3"><div className="space-y-1.5"><Label htmlFor="report-from">From</Label><Input id="report-from" type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} className="w-full lg:w-40" /></div><div className="space-y-1.5"><Label htmlFor="report-to">To</Label><Input id="report-to" type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} className="w-full lg:w-40" /></div><div className="flex flex-wrap gap-2"><Button variant="outline" onClick={setWeeklySummary}>Generate weekly summary</Button><Button variant="outline" onClick={() => { setDateFrom(""); setDateTo(""); }}>All time</Button><Button onClick={exportReport} className="gap-1.5"><Download className="w-4 h-4" />Export CSV</Button></div></div>
              <p className="text-xs text-muted-foreground">Filters apply to discrepancy trends, the category visual, recent settlements, and manager decisions. “Generate weekly summary” sets the report to the latest seven calendar days.</p>
            </section>

            <section className="bg-card border border-border rounded-xl p-4 space-y-4">
              <div><h2 className="font-semibold text-foreground flex items-center gap-2"><TrendingUp className="w-4 h-4 text-primary" />Discrepancy Trends</h2><p className="text-sm text-muted-foreground mt-0.5">Items are flagged as <strong>Recurring</strong> after 3 or more settled or dismissed discrepancies. Managers can keep, review, or delete a flagged online item.</p></div>
              {trends.length === 0 ? <p className="text-sm text-muted-foreground py-2">No settled discrepancies yet. Trends will build as you settle reconcile rows.</p> : <div className="grid gap-3 md:grid-cols-2">{trends.slice(0, 6).map((trend) => { const review = reviewsByItem.get(trend.itemName.toLowerCase()); return <div key={trend.itemName} className={`rounded-lg border p-3 ${trend.isRecurring ? "border-amber-300 bg-amber-50/40" : "border-border"}`}><div className="flex justify-between gap-3"><p className="font-medium">{trend.itemName}</p><div className="flex gap-1.5 flex-wrap justify-end"><Badge className="bg-amber-100 text-amber-800 border-amber-200">{trend.occurrences} occurrence{trend.occurrences === 1 ? "" : "s"}</Badge>{trend.isRecurring && <Badge className="bg-rose-100 text-rose-800 border-rose-200"><Flag className="w-3 h-3 mr-1" />Recurring</Badge>}</div></div><p className="text-sm text-muted-foreground mt-1">Total absolute variance: {trend.totalAbsVariance} · Mainly {trend.leadingDirection.replace("_", " ")}</p><p className="text-xs text-foreground mt-2 flex gap-1.5"><AlertTriangle className="w-3.5 h-3.5 mt-0.5 text-amber-700 shrink-0" />{trend.recommendation}</p>{review && <p className="text-xs text-muted-foreground mt-2">Latest manager action: <strong className="text-foreground">{review.action === "monitor" ? "Keep & monitor" : review.action === "review" ? "Marked for review" : "Deleted from inventory"}</strong>{review.note ? ` · ${review.note}` : ""}</p>}{trend.isRecurring && user?.role === "manager" && <Button size="sm" variant="outline" className="mt-3" onClick={() => setReviewTrend(trend)}>Manage flagged item</Button>}</div>; })}</div>}
            </section>

            <section className="bg-card border border-border rounded-xl p-4 space-y-4">
              <div><h2 className="font-semibold text-foreground flex items-center gap-2"><Flag className="w-4 h-4 text-primary" />Recurring Flags by Category</h2><p className="text-sm text-muted-foreground mt-0.5">A visual summary of problem areas. Only items flagged after 3 or more discrepancies are included.</p></div>
              {categorySummary.length === 0 ? <p className="text-sm text-muted-foreground py-2">No recurring item flags yet. This report will appear once an item reaches the three-discrepancy threshold.</p> : <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{categorySummary.map((entry) => <div key={entry.category} className="rounded-lg border border-border p-3"><div className="flex items-start justify-between gap-3"><div><p className="font-medium">{entry.category}</p><p className="text-xs text-muted-foreground mt-0.5">{entry.recurringItems} flagged item{entry.recurringItems === 1 ? "" : "s"}</p></div><Badge className="bg-rose-100 text-rose-800 border-rose-200">{entry.totalOccurrences} repeats</Badge></div><div className="h-2 rounded-full bg-muted mt-3 overflow-hidden"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(8, (entry.totalOccurrences / maxCategoryOccurrences) * 100)}%` }} /></div><p className="text-xs text-muted-foreground mt-2">Total variance: {entry.totalAbsVariance}</p><p className="text-xs text-foreground mt-1 break-words">{entry.itemNames.join(" · ")}</p></div>)}</div>}
            </section>

            {events.length > 0 && <section className="bg-card border border-border rounded-xl p-4"><h2 className="font-semibold text-foreground mb-3">Recent Settled Discrepancies</h2><div className="space-y-2">{events.map((event) => <div key={event.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 rounded-lg bg-muted/40 p-2.5 text-sm"><span><strong>{event.itemName}</strong> · {event.systemQty ?? "—"} {event.systemUnit ?? ""} → {event.countedQty ?? "—"} {event.countedUnit ?? ""}</span><span className="text-xs text-muted-foreground">{event.action === "apply_utak_count" ? "Online count updated" : "Dismissed"} by {event.resolvedByName ?? "Manager"} · {new Date(event.resolvedAt).toLocaleString()}</span></div>)}</div></section>}

            {isLoading ? (
              <div className="text-center py-12 text-muted-foreground">Loading sessions...</div>
            ) : typedSessions.length === 0 ? (
              <div className="bg-card border border-border rounded-xl p-12 text-center text-muted-foreground">
                <History className="w-12 h-12 mx-auto mb-3 opacity-20" />
                <p className="font-medium">No reconcile sessions yet</p>
                <p className="text-sm mt-1">Upload a Utak CSV from the Inventory page and click "Save Session" to start building history.</p>
              </div>
            ) : (
              <div className="bg-card border border-border rounded-xl overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50">
                      <TableHead>Session Label</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Uploaded By</TableHead>
                      <TableHead>Total Items</TableHead>
                      <TableHead>Match</TableHead>
                      <TableHead>Discrepancy</TableHead>
                      <TableHead>Not in Site</TableHead>
                      <TableHead>Not in Utak</TableHead>
                      <TableHead></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {typedSessions.map((s) => (
                      <TableRow key={s.id} className="hover:bg-muted/30 cursor-pointer" onClick={() => setSelectedSession({ id: s.id, label: s.sessionLabel ?? `Session #${s.id}` })}>
                        <TableCell className="font-medium">{s.sessionLabel ?? <span className="text-muted-foreground italic">Untitled</span>}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{new Date(s.createdAt).toLocaleString()}</TableCell>
                        <TableCell className="text-sm">{s.uploaderName ?? "—"}</TableCell>
                        <TableCell className="text-sm font-medium">{s.totalItems}</TableCell>
                        <TableCell><Badge className="bg-emerald-100 text-emerald-700 border-emerald-200">{s.matchCount}</Badge></TableCell>
                        <TableCell><Badge className="bg-yellow-100 text-yellow-700 border-yellow-200">{s.discrepancyCount}</Badge></TableCell>
                        <TableCell><Badge variant="destructive">{s.missingInSiteCount}</Badge></TableCell>
                        <TableCell><Badge className="bg-blue-100 text-blue-700 border-blue-200">{s.missingInUtakCount}</Badge></TableCell>
                        <TableCell className="text-right">
                          <Button variant="ghost" size="sm" className="text-xs gap-1" onClick={(e) => { e.stopPropagation(); setSelectedSession({ id: s.id, label: s.sessionLabel ?? `Session #${s.id}` }); }}>
                            View Details →
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </>
        )}
        <RecurringReviewDialog trend={reviewTrend} onClose={() => setReviewTrend(null)} />
      </div>
    </AppLayout>
  );
}
