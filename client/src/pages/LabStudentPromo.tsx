import AppLayout from "@/components/AppLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { formatPeso, manilaDateKey, promoClaimFilename, promoIsActive, promoPolicySummary } from "@shared/labStudentPromo";
import { CalendarClock, CheckCircle2, ClipboardCheck, Download, FilePenLine, History, Loader2, Search, Settings2, ShieldAlert, TicketPercent, Trash2, XCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { toast } from "sonner";

type PromoSettings = { id: number; promoStartDate: string | Date; promoEndDate: string | Date; discountAmount: string | number; minimumSlipAmount: string | number; validityDays: number; updatedAt: Date | string };
type PromoClaim = { id: number; slipNumber: string; normalizedSlipNumber: string; studentInitials: string; slipDate: string | Date; slipAmount: string | number; school: string; cafeReceiptNumber: string; discountAmount: string | number; status: "active" | "voided"; claimedById: number; claimedByName: string | null; claimedAt: Date | string; voidedByName: string | null; voidedAt: Date | string | null; voidReason: string | null; updatedAt: Date | string };
type PromoAuditEvent = { id: number; action: "created" | "edited" | "voided"; beforeValue: string | null; afterValue: string | null; reason: string | null; performerName: string | null; createdAt: Date | string };

type ClaimDraft = { slipNumber: string; studentInitials: string; slipDate: string; slipAmount: string; school: string; cafeReceiptNumber: string };

const emptyDraft = (): ClaimDraft => ({ slipNumber: "", studentInitials: "", slipDate: manilaDateKey(), slipAmount: "", school: "", cafeReceiptNumber: "" });
const inputDate = (value: string | Date) => typeof value === "string" ? value.slice(0, 10) : value.toISOString().slice(0, 10);
const manilaDateTime = (value: string | Date) => new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
const claimStatus = (status: PromoClaim["status"]) => status === "voided" ? <Badge variant="outline" className="border-red-200 bg-red-50 text-red-800">Voided</Badge> : <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-800">Active</Badge>;
const toDraft = (claim: PromoClaim): ClaimDraft => ({ slipNumber: claim.slipNumber, studentInitials: claim.studentInitials, slipDate: inputDate(claim.slipDate), slipAmount: String(claim.slipAmount), school: claim.school, cafeReceiptNumber: claim.cafeReceiptNumber });
function counterDraftError(draft: ClaimDraft) {
  if (!draft.slipNumber.trim()) return "Check a transaction slip # before saving.";
  if (!draft.studentInitials.trim()) return "Enter the student's initials before saving.";
  if (!draft.slipDate) return "Enter the slip date before saving.";
  if (!draft.slipAmount.trim()) return "Enter the slip amount before saving.";
  if (!draft.school.trim()) return "Enter the student's school before saving.";
  if (!draft.cafeReceiptNumber.trim()) return "Enter the cafe order/receipt # before saving.";
  return null;
}

function changedFields(event: PromoAuditEvent) {
  try {
    const before = event.beforeValue ? JSON.parse(event.beforeValue) : {};
    const after = event.afterValue ? JSON.parse(event.afterValue) : {};
    return Object.keys(after).filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]) && !["normalizedSlipNumber", "claimedById", "discountAmount"].includes(key));
  } catch {
    return [];
  }
}

export default function LabStudentPromo() {
  const { user } = useAuth();
  const isManager = user?.role === "manager";
  const utils = trpc.useUtils();
  const [tab, setTab] = useState("counter");
  const [slipToCheck, setSlipToCheck] = useState("");
  const [checkedSlip, setCheckedSlip] = useState("");
  const [draft, setDraft] = useState<ClaimDraft>(emptyDraft);
  const [filters, setFilters] = useState({ dateFrom: "", dateTo: "", school: "all", staffUserId: "all", search: "", status: "all" as "all" | "active" | "voided" });
  const [selectedClaim, setSelectedClaim] = useState<PromoClaim | null>(null);
  const [dialogMode, setDialogMode] = useState<"edit" | "void" | "audit" | null>(null);
  const [editDraft, setEditDraft] = useState<ClaimDraft>(emptyDraft);
  const [reason, setReason] = useState("");
  const [settingsDraft, setSettingsDraft] = useState({ promoStartDate: "", promoEndDate: "", discountAmount: "", minimumSlipAmount: "", validityDays: "" });

  const { data: settingsData, isLoading: settingsLoading } = trpc.labStudentPromo.getSettings.useQuery();
  const settings = settingsData as PromoSettings | undefined;
  const check = trpc.labStudentPromo.checkSlip.useQuery({ slipNumber: checkedSlip || "_" }, { enabled: Boolean(checkedSlip), retry: false });
  const { data: schoolSuggestions = [] } = trpc.labStudentPromo.getSchoolSuggestions.useQuery();
  const managerInput = useMemo(() => ({
    dateFrom: filters.dateFrom || undefined,
    dateTo: filters.dateTo || undefined,
    school: filters.school === "all" ? undefined : filters.school,
    staffUserId: filters.staffUserId === "all" ? undefined : Number(filters.staffUserId),
    search: filters.search.trim() || undefined,
    status: filters.status,
  }), [filters]);
  const { data: managerClaims = [], isLoading: claimsLoading } = trpc.labStudentPromo.listClaims.useQuery(managerInput, { enabled: isManager });
  const { data: dashboardData } = trpc.labStudentPromo.dashboard.useQuery(managerInput, { enabled: isManager });
  const { data: auditEvents = [], isLoading: auditLoading } = trpc.labStudentPromo.getClaimAudit.useQuery({ claimId: selectedClaim?.id ?? 0 }, { enabled: isManager && dialogMode === "audit" && Boolean(selectedClaim) });

  useEffect(() => {
    if (!settings) return;
    setSettingsDraft({
      promoStartDate: inputDate(settings.promoStartDate),
      promoEndDate: inputDate(settings.promoEndDate),
      discountAmount: String(settings.discountAmount),
      minimumSlipAmount: String(settings.minimumSlipAmount),
      validityDays: String(settings.validityDays),
    });
  }, [settings]);

  const createClaim = trpc.labStudentPromo.createClaim.useMutation({
    onSuccess: () => {
      toast.success("Promo claim saved and linked to your staff account.");
      setCheckedSlip("");
      setSlipToCheck("");
      setDraft(emptyDraft());
      utils.labStudentPromo.checkSlip.invalidate();
      utils.labStudentPromo.listClaims.invalidate();
      utils.labStudentPromo.dashboard.invalidate();
      utils.labStudentPromo.getSchoolSuggestions.invalidate();
    },
    onError: (error) => toast.error(error.message),
  });
  const editClaim = trpc.labStudentPromo.editClaim.useMutation({
    onSuccess: () => { toast.success("Claim corrected and recorded in the audit trail."); closeDialog(); refreshManager(); },
    onError: (error) => toast.error(error.message),
  });
  const voidClaim = trpc.labStudentPromo.voidClaim.useMutation({
    onSuccess: () => { toast.success("Claim voided. Its transaction slip remains blocked."); closeDialog(); refreshManager(); },
    onError: (error) => toast.error(error.message),
  });
  const saveSettings = trpc.labStudentPromo.updateSettings.useMutation({
    onSuccess: () => { toast.success("Promo settings updated."); utils.labStudentPromo.getSettings.invalidate(); },
    onError: (error) => toast.error(error.message),
  });
  const exportClaims = trpc.labStudentPromo.exportClaims.useMutation({
    onSuccess: (rows) => {
      const exportRows = (rows as PromoClaim[]).map((claim) => ({
        "Transaction slip #": claim.slipNumber,
        "Student initials": claim.studentInitials,
        "Slip date": inputDate(claim.slipDate),
        "Slip amount": Number(claim.slipAmount),
        School: claim.school,
        "Cafe order/receipt #": claim.cafeReceiptNumber,
        "Discount amount": Number(claim.discountAmount),
        Status: claim.status,
        "Claimed by": claim.claimedByName ?? "—",
        "Claimed at (Asia/Manila)": manilaDateTime(claim.claimedAt),
        "Void reason": claim.voidReason ?? "",
        "Voided by": claim.voidedByName ?? "",
        "Voided at (Asia/Manila)": claim.voidedAt ? manilaDateTime(claim.voidedAt) : "",
      }));
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(exportRows), "Promo claims");
      XLSX.writeFile(workbook, promoClaimFilename());
      toast.success(`${rows.length} claim record(s) exported to Excel.`);
    },
    onError: (error) => toast.error(error.message),
  });

  function refreshManager() {
    utils.labStudentPromo.listClaims.invalidate();
    utils.labStudentPromo.dashboard.invalidate();
    utils.labStudentPromo.getClaimAudit.invalidate();
    utils.labStudentPromo.getSchoolSuggestions.invalidate();
  }
  function closeDialog() { setDialogMode(null); setSelectedClaim(null); setReason(""); setEditDraft(emptyDraft()); }
  function checkSlip() {
    if (!slipToCheck.trim()) { toast.error("Enter a transaction slip # first."); return; }
    setCheckedSlip(slipToCheck.trim());
    setDraft((current) => ({ ...current, slipNumber: slipToCheck.trim() }));
  }
  function saveCounterClaim() {
    if (!checkedSlip || check.data?.claimed) { toast.error("Check an unclaimed transaction slip before saving."); return; }
    const fieldError = counterDraftError(draft);
    if (fieldError) { toast.error(fieldError); return; }
    createClaim.mutate(draft);
  }
  function openDialog(claim: PromoClaim, mode: "edit" | "void" | "audit") {
    setSelectedClaim(claim);
    setDialogMode(mode);
    setReason("");
    if (mode === "edit") setEditDraft(toDraft(claim));
  }
  function saveEdit() {
    if (!selectedClaim || !reason.trim()) { toast.error("Enter an edit reason for the audit trail."); return; }
    editClaim.mutate({ id: selectedClaim.id, reason: reason.trim(), ...editDraft });
  }
  function saveVoid() {
    if (!selectedClaim || !reason.trim()) { toast.error("Enter a reason before voiding this claim."); return; }
    voidClaim.mutate({ id: selectedClaim.id, reason: reason.trim() });
  }
  function savePromoSettings() {
    saveSettings.mutate({
      promoStartDate: settingsDraft.promoStartDate,
      promoEndDate: settingsDraft.promoEndDate,
      discountAmount: Number(settingsDraft.discountAmount),
      minimumSlipAmount: Number(settingsDraft.minimumSlipAmount),
      validityDays: Number(settingsDraft.validityDays),
    });
  }

  const checkResult = check.data;
  const canLog = Boolean(checkedSlip && checkResult && !checkResult.claimed);
  const claims = managerClaims as PromoClaim[];
  const availableSchools = Array.from(new Set([...schoolSuggestions as string[], ...claims.map((claim) => claim.school)])).sort((a, b) => a.localeCompare(b));
  const staffOptions = Array.from(new Map(claims.map((claim) => [claim.claimedById, claim.claimedByName ?? "Unknown staff"])).entries());
  const dashboard = dashboardData as { summary: { claimsToday: number; claimsThisWeek: number; claimsThisMonth: number; totalDiscount: number; activeClaims: number; voidedClaims: number }; bySchool: Array<{ school: string; claims: number }>; byStaff: Array<{ staff: string; claims: number }> } | undefined;

  return <AppLayout><div className="space-y-5 p-4 sm:p-6">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div><p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary"><TicketPercent className="h-4 w-4" /> Vitalab Davao partner offer</p><h1 className="mt-1 text-2xl font-bold">Lab Student Promo</h1><p className="mt-1 max-w-2xl text-sm text-muted-foreground">Check a transaction slip before logging the ₱25 food discount. Each normalized slip number is permanently blocked after one claim, including a later void.</p></div>
      {settings && <PromoState settings={settings} />}
    </div>

    <Tabs value={tab} onValueChange={setTab}>
      <TabsList className="h-auto flex-wrap"><TabsTrigger value="counter"><ClipboardCheck className="mr-1.5 h-4 w-4" />Counter claim</TabsTrigger>{isManager && <TabsTrigger value="manager"><ShieldAlert className="mr-1.5 h-4 w-4" />Manager dashboard</TabsTrigger>}</TabsList>
      <TabsContent value="counter" className="mt-4"><CounterPanel settings={settings} settingsLoading={settingsLoading} slipToCheck={slipToCheck} setSlipToCheck={setSlipToCheck} checkSlip={checkSlip} checkLoading={check.isFetching} checkedSlip={checkedSlip} checkResult={checkResult} canLog={canLog} draft={draft} setDraft={setDraft} schoolSuggestions={schoolSuggestions as string[]} userName={user?.name ?? "Staff member"} saveClaim={saveCounterClaim} saving={createClaim.isPending} /></TabsContent>
      {isManager && <TabsContent value="manager" className="mt-4 space-y-5">
        <section className="rounded-xl border border-primary/20 bg-primary/[0.035] p-4"><div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between"><div><h2 className="font-semibold">Manager controls</h2><p className="mt-1 text-sm text-muted-foreground">Review active and voided claims, correct records only with an audit reason, set the editable promo period, and export the selected records.</p></div><Button variant="outline" className="shrink-0" onClick={() => exportClaims.mutate(managerInput)} disabled={exportClaims.isPending}><Download className="mr-1.5 h-4 w-4" />{exportClaims.isPending ? "Preparing..." : "Export Excel"}</Button></div></section>
        {dashboard && <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><StatCard label="Claims today" value={dashboard.summary.claimsToday} icon={<CalendarClock className="h-5 w-5" />} /><StatCard label="Claims this week" value={dashboard.summary.claimsThisWeek} icon={<ClipboardCheck className="h-5 w-5" />} /><StatCard label="Claims this month" value={dashboard.summary.claimsThisMonth} icon={<TicketPercent className="h-5 w-5" />} /><StatCard label="Total discount given" value={formatPeso(dashboard.summary.totalDiscount)} icon={<CheckCircle2 className="h-5 w-5" />} /></section>}
        <section className="grid gap-4 xl:grid-cols-[1.5fr_1fr]"><ClaimFilters filters={filters} setFilters={setFilters} schools={availableSchools} staffOptions={staffOptions} /><SettingsPanel draft={settingsDraft} setDraft={setSettingsDraft} save={savePromoSettings} saving={saveSettings.isPending} /></section>
        {dashboard && <section className="grid gap-4 lg:grid-cols-2"><Breakdown title="Claims per school" items={dashboard.bySchool.map((item) => ({ label: item.school, value: item.claims }))} /><Breakdown title="Claims per staff member" items={dashboard.byStaff.map((item) => ({ label: item.staff, value: item.claims }))} /></section>}
        <ClaimsTable claims={claims} loading={claimsLoading} openDialog={openDialog} />
      </TabsContent>}
    </Tabs>

    <Dialog open={Boolean(dialogMode && selectedClaim)} onOpenChange={(open) => !open && closeDialog()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        {dialogMode === "edit" && selectedClaim && <><DialogHeader><DialogTitle>Edit claim with audit reason</DialogTitle><DialogDescription>Changes are recorded with the previous values, your name, time, and reason. A voided claim cannot be edited.</DialogDescription></DialogHeader><ClaimForm draft={editDraft} setDraft={setEditDraft} schoolSuggestions={availableSchools} lockedSlip={false} /><ReasonField value={reason} setValue={setReason} label="Why is this claim being corrected?" /><DialogFooter><Button variant="outline" onClick={closeDialog}>Cancel</Button><Button onClick={saveEdit} disabled={editClaim.isPending}><FilePenLine className="mr-1.5 h-4 w-4" />{editClaim.isPending ? "Saving..." : "Save audited edit"}</Button></DialogFooter></>}
        {dialogMode === "void" && selectedClaim && <><DialogHeader><DialogTitle>Void promo claim</DialogTitle><DialogDescription>This will not delete the record. Transaction slip <strong>{selectedClaim.slipNumber}</strong> stays blocked so it cannot be used again.</DialogDescription></DialogHeader><ReasonField value={reason} setValue={setReason} label="Why is this claim being voided?" /><DialogFooter><Button variant="outline" onClick={closeDialog}>Cancel</Button><Button variant="destructive" onClick={saveVoid} disabled={voidClaim.isPending}><Trash2 className="mr-1.5 h-4 w-4" />{voidClaim.isPending ? "Voiding..." : "Void claim"}</Button></DialogFooter></>}
        {dialogMode === "audit" && selectedClaim && <><DialogHeader><DialogTitle>Claim audit history</DialogTitle><DialogDescription>Slip {selectedClaim.slipNumber} · all manager corrections and voids remain traceable.</DialogDescription></DialogHeader><div className="space-y-3">{auditLoading ? <div className="py-8 text-center text-sm text-muted-foreground"><Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />Loading audit events...</div> : (auditEvents as PromoAuditEvent[]).length === 0 ? <p className="rounded-lg border border-dashed p-5 text-center text-sm text-muted-foreground">No audit events found.</p> : (auditEvents as PromoAuditEvent[]).map((event) => <article key={event.id} className="rounded-lg border bg-muted/15 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><Badge variant="outline" className={event.action === "voided" ? "border-red-200 bg-red-50 text-red-800" : event.action === "edited" ? "border-amber-200 bg-amber-50 text-amber-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}>{event.action}</Badge><span className="text-xs text-muted-foreground">{manilaDateTime(event.createdAt)}</span></div><p className="mt-2 text-sm">By <strong>{event.performerName ?? "Unknown user"}</strong>{event.reason ? ` · Reason: ${event.reason}` : ""}</p>{event.action === "edited" && <p className="mt-1 text-xs text-muted-foreground">Changed: {changedFields(event).join(", ") || "record values"}</p>}</article>)}</div><DialogFooter><Button variant="outline" onClick={closeDialog}>Close</Button></DialogFooter></>}
      </DialogContent>
    </Dialog>
  </div></AppLayout>;
}

function PromoState({ settings }: { settings: PromoSettings }) {
  const active = promoIsActive(settings);
  const start = inputDate(settings.promoStartDate); const end = inputDate(settings.promoEndDate);
  return <div className={`rounded-xl border px-3 py-2 text-sm ${active ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}><p className="font-semibold">{active ? "Promo active" : "Promo not currently active"}</p><p className="mt-0.5 text-xs">{start} to {end}</p></div>;
}

function CounterPanel({ settings, settingsLoading, slipToCheck, setSlipToCheck, checkSlip, checkLoading, checkedSlip, checkResult, canLog, draft, setDraft, schoolSuggestions, userName, saveClaim, saving }: { settings: PromoSettings | undefined; settingsLoading: boolean; slipToCheck: string; setSlipToCheck: (value: string) => void; checkSlip: () => void; checkLoading: boolean; checkedSlip: string; checkResult: { claimed: boolean; claim: { id: number; status: string; claimedAt: Date | string; claimedByName: string; voidedAt: Date | string | null } | null } | undefined; canLog: boolean; draft: ClaimDraft; setDraft: (value: ClaimDraft | ((current: ClaimDraft) => ClaimDraft)) => void; schoolSuggestions: string[]; userName: string; saveClaim: () => void; saving: boolean }) {
  return <div className="mx-auto grid max-w-5xl gap-5 lg:grid-cols-[0.9fr_1.1fr]"><section className="rounded-2xl border bg-card p-5 shadow-sm"><div className="flex items-start gap-3"><div className="rounded-xl bg-primary/10 p-2.5 text-primary"><Search className="h-5 w-5" /></div><div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Step 1</p><h2 className="mt-1 text-xl font-bold">Check transaction slip</h2><p className="mt-1 text-sm text-muted-foreground">Checking does not save a claim. Spaces and hyphens are treated the same when matching.</p></div></div><div className="mt-5 flex gap-2"><Input value={slipToCheck} onChange={(event) => setSlipToCheck(event.target.value)} placeholder="Transaction slip #" className="h-12 text-base" onKeyDown={(event) => event.key === "Enter" && checkSlip()} /><Button className="h-12 shrink-0 px-5" onClick={checkSlip} disabled={checkLoading}>{checkLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Check"}</Button></div>{checkedSlip && <CheckResult result={checkResult} loading={checkLoading} />}{settingsLoading ? <p className="mt-5 text-sm text-muted-foreground">Loading promo rules...</p> : settings && <div className="mt-5 rounded-xl border border-primary/15 bg-primary/[0.035] p-4"><p className="font-medium">Eligibility reminder</p><p className="mt-1 text-sm text-muted-foreground">{promoPolicySummary(settings)}</p><p className="mt-2 text-xs text-muted-foreground">Check the Vitalab slip and school ID before saving. Do not store full names or lab-test details.</p></div>}</section>
    <section className={`rounded-2xl border p-5 shadow-sm ${canLog ? "border-emerald-200 bg-emerald-50/35" : "bg-card"}`}><div className="flex items-start gap-3"><div className={`rounded-xl p-2.5 ${canLog ? "bg-emerald-100 text-emerald-800" : "bg-muted text-muted-foreground"}`}><ClipboardCheck className="h-5 w-5" /></div><div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Step 2</p><h2 className="mt-1 text-xl font-bold">Log eligible claim</h2><p className="mt-1 text-sm text-muted-foreground">Slip, claim time, and staff identity are protected from editing on this counter form.</p></div></div>{canLog ? <><div className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"><CheckCircle2 className="mr-1 inline h-4 w-4" />Not yet claimed. Check the slip and school ID, then log below.</div><div className="mt-4 grid gap-4 sm:grid-cols-2"><div className="space-y-1.5 sm:col-span-2"><Label>Transaction slip #</Label><Input value={draft.slipNumber} readOnly className="bg-muted" /></div><div className="space-y-1.5"><Label>Student initials</Label><Input value={draft.studentInitials} maxLength={32} placeholder="J.M.D.C." onChange={(event) => setDraft((current) => ({ ...current, studentInitials: event.target.value }))} /></div><div className="space-y-1.5"><Label>Slip date</Label><Input type="date" value={draft.slipDate} onChange={(event) => setDraft((current) => ({ ...current, slipDate: event.target.value }))} /></div><div className="space-y-1.5"><Label>Slip amount (₱)</Label><Input type="number" min="0" step="0.01" value={draft.slipAmount} placeholder="1000.00" onChange={(event) => setDraft((current) => ({ ...current, slipAmount: event.target.value }))} /></div><div className="space-y-1.5"><Label>School</Label><Input list="lab-promo-schools" value={draft.school} placeholder="Start typing a school" onChange={(event) => setDraft((current) => ({ ...current, school: event.target.value }))} /><datalist id="lab-promo-schools">{schoolSuggestions.map((school) => <option key={school} value={school} />)}</datalist></div><div className="space-y-1.5 sm:col-span-2"><Label>Cafe order/receipt #</Label><Input value={draft.cafeReceiptNumber} onChange={(event) => setDraft((current) => ({ ...current, cafeReceiptNumber: event.target.value }))} /></div></div><div className="mt-4 grid gap-3 rounded-xl border bg-card p-3 sm:grid-cols-2"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Auto-filled staff</p><p className="mt-1 font-medium">{userName}</p></div><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Discount</p><p className="mt-1 font-medium">{settings ? formatPeso(settings.discountAmount) : "—"}</p></div><div className="sm:col-span-2"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Claim date & time (Asia/Manila)</p><p className="mt-1 font-medium">Recorded automatically when you save · {manilaDateTime(new Date())}</p></div></div><Button size="lg" className="mt-5 w-full" onClick={saveClaim} disabled={saving}>{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}{saving ? "Saving claim..." : "Save claim"}</Button></> : <div className="mt-6 rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground"><ClipboardCheck className="mx-auto mb-3 h-9 w-9 opacity-25" /><p>Check an unclaimed transaction slip in Step 1 to unlock this form.</p></div>}</section>
  </div>;
}

function CheckResult({ result, loading }: { result: { claimed: boolean; claim: { status: string; claimedAt: Date | string; claimedByName: string; voidedAt: Date | string | null } | null } | undefined; loading: boolean }) { if (loading) return <div className="mt-4 flex items-center gap-2 rounded-lg border p-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Checking transaction slip...</div>; if (!result) return null; if (result.claimed && result.claim) return <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900"><XCircle className="mr-1 inline h-4 w-4" /><strong>Already claimed on {manilaDateTime(result.claim.claimedAt)} by {result.claim.claimedByName}.</strong> Decline politely.{result.claim.status === "voided" && " The prior record is voided, but its slip remains blocked."}</div>; return <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"><CheckCircle2 className="mr-1 inline h-4 w-4" /><strong>Not yet claimed.</strong> Check the slip and school ID, then log below.</div>; }

function ClaimForm({ draft, setDraft, schoolSuggestions, lockedSlip }: { draft: ClaimDraft; setDraft: (value: ClaimDraft | ((current: ClaimDraft) => ClaimDraft)) => void; schoolSuggestions: string[]; lockedSlip: boolean }) { return <div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1.5 sm:col-span-2"><Label>Transaction slip #</Label><Input value={draft.slipNumber} readOnly={lockedSlip} onChange={(event) => setDraft((current) => ({ ...current, slipNumber: event.target.value }))} className={lockedSlip ? "bg-muted" : ""} /></div><div className="space-y-1.5"><Label>Student initials</Label><Input value={draft.studentInitials} maxLength={32} onChange={(event) => setDraft((current) => ({ ...current, studentInitials: event.target.value }))} /></div><div className="space-y-1.5"><Label>Slip date</Label><Input type="date" value={draft.slipDate} onChange={(event) => setDraft((current) => ({ ...current, slipDate: event.target.value }))} /></div><div className="space-y-1.5"><Label>Slip amount (₱)</Label><Input type="number" min="0" step="0.01" value={draft.slipAmount} onChange={(event) => setDraft((current) => ({ ...current, slipAmount: event.target.value }))} /></div><div className="space-y-1.5"><Label>School</Label><Input list="lab-promo-edit-schools" value={draft.school} onChange={(event) => setDraft((current) => ({ ...current, school: event.target.value }))} /><datalist id="lab-promo-edit-schools">{schoolSuggestions.map((school) => <option key={school} value={school} />)}</datalist></div><div className="space-y-1.5 sm:col-span-2"><Label>Cafe order/receipt #</Label><Input value={draft.cafeReceiptNumber} onChange={(event) => setDraft((current) => ({ ...current, cafeReceiptNumber: event.target.value }))} /></div></div>; }

function ReasonField({ value, setValue, label }: { value: string; setValue: (value: string) => void; label: string }) { return <div className="space-y-1.5"><Label>{label}</Label><Textarea value={value} onChange={(event) => setValue(event.target.value)} placeholder="Required for the audit trail" maxLength={500} /></div>; }

function StatCard({ label, value, icon }: { label: string; value: string | number; icon: React.ReactNode }) { return <div className="rounded-xl border bg-card p-4"><div className="flex items-center justify-between gap-3"><p className="text-sm font-medium text-muted-foreground">{label}</p><div className="rounded-lg bg-primary/10 p-2 text-primary">{icon}</div></div><p className="mt-3 text-3xl font-bold">{value}</p></div>; }

function ClaimFilters({ filters, setFilters, schools, staffOptions }: { filters: { dateFrom: string; dateTo: string; school: string; staffUserId: string; search: string; status: "all" | "active" | "voided" }; setFilters: (value: { dateFrom: string; dateTo: string; school: string; staffUserId: string; search: string; status: "all" | "active" | "voided" }) => void; schools: string[]; staffOptions: Array<[number, string]> }) { return <section className="rounded-xl border bg-card p-4"><div className="flex items-center gap-2"><Search className="h-4 w-4 text-primary" /><h2 className="font-semibold">Claim filters</h2></div><div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3"><div className="space-y-1.5"><Label>Date from</Label><Input type="date" value={filters.dateFrom} onChange={(event) => setFilters({ ...filters, dateFrom: event.target.value })} /></div><div className="space-y-1.5"><Label>Date to</Label><Input type="date" value={filters.dateTo} onChange={(event) => setFilters({ ...filters, dateTo: event.target.value })} /></div><div className="space-y-1.5"><Label>Search slip # or initials</Label><Input value={filters.search} placeholder="e.g. 12345 or J.M.D.C." onChange={(event) => setFilters({ ...filters, search: event.target.value })} /></div><div className="space-y-1.5"><Label>School</Label><Select value={filters.school} onValueChange={(school) => setFilters({ ...filters, school })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All schools</SelectItem>{schools.map((school) => <SelectItem key={school} value={school}>{school}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1.5"><Label>Staff</Label><Select value={filters.staffUserId} onValueChange={(staffUserId) => setFilters({ ...filters, staffUserId })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All staff</SelectItem>{staffOptions.map(([id, name]) => <SelectItem key={id} value={String(id)}>{name}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1.5"><Label>Status</Label><Select value={filters.status} onValueChange={(status) => setFilters({ ...filters, status: status as "all" | "active" | "voided" })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All records</SelectItem><SelectItem value="active">Active only</SelectItem><SelectItem value="voided">Voided only</SelectItem></SelectContent></Select></div></div><Button variant="ghost" size="sm" className="mt-3" onClick={() => setFilters({ dateFrom: "", dateTo: "", school: "all", staffUserId: "all", search: "", status: "all" })}>Clear filters</Button></section>; }

function SettingsPanel({ draft, setDraft, save, saving }: { draft: { promoStartDate: string; promoEndDate: string; discountAmount: string; minimumSlipAmount: string; validityDays: string }; setDraft: (value: { promoStartDate: string; promoEndDate: string; discountAmount: string; minimumSlipAmount: string; validityDays: string }) => void; save: () => void; saving: boolean }) { return <section className="rounded-xl border border-primary/20 bg-primary/[0.03] p-4"><div className="flex items-center gap-2"><Settings2 className="h-4 w-4 text-primary" /><h2 className="font-semibold">Promo settings</h2></div><p className="mt-1 text-sm text-muted-foreground">Manager-only. Claim discounts already issued keep their recorded amount.</p><div className="mt-4 grid gap-3 sm:grid-cols-2"><div className="space-y-1.5"><Label>Promo start date</Label><Input type="date" value={draft.promoStartDate} onChange={(event) => setDraft({ ...draft, promoStartDate: event.target.value })} /></div><div className="space-y-1.5"><Label>Promo end date</Label><Input type="date" value={draft.promoEndDate} onChange={(event) => setDraft({ ...draft, promoEndDate: event.target.value })} /></div><div className="space-y-1.5"><Label>Discount amount (₱)</Label><Input type="number" min="0.01" step="0.01" value={draft.discountAmount} onChange={(event) => setDraft({ ...draft, discountAmount: event.target.value })} /></div><div className="space-y-1.5"><Label>Minimum slip amount (₱)</Label><Input type="number" min="0.01" step="0.01" value={draft.minimumSlipAmount} onChange={(event) => setDraft({ ...draft, minimumSlipAmount: event.target.value })} /></div><div className="space-y-1.5"><Label>Slip validity (days)</Label><Input type="number" min="1" max="60" step="1" value={draft.validityDays} onChange={(event) => setDraft({ ...draft, validityDays: event.target.value })} /></div></div><Button className="mt-4 w-full" onClick={save} disabled={saving}>{saving ? "Saving settings..." : "Save promo settings"}</Button></section>; }

function Breakdown({ title, items }: { title: string; items: Array<{ label: string; value: number }> }) { return <section className="rounded-xl border bg-card p-4"><h2 className="font-semibold">{title}</h2>{items.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No active claims in the selected range.</p> : <div className="mt-3 space-y-2">{items.slice(0, 8).map((item) => <div key={item.label} className="flex items-center justify-between gap-3 rounded-lg bg-muted/35 px-3 py-2 text-sm"><span className="min-w-0 truncate font-medium">{item.label}</span><Badge variant="outline">{item.value}</Badge></div>)}</div>}</section>; }

function ClaimsTable({ claims, loading, openDialog }: { claims: PromoClaim[]; loading: boolean; openDialog: (claim: PromoClaim, mode: "edit" | "void" | "audit") => void }) { return <section className="overflow-hidden rounded-xl border bg-card"><div className="flex items-center justify-between gap-3 border-b px-4 py-3"><div><h2 className="font-semibold">Claim records</h2><p className="text-sm text-muted-foreground">Voided claims remain visible and their slips stay blocked.</p></div><Badge variant="outline">{claims.length} records</Badge></div><div className="overflow-x-auto"><Table className="min-w-[1140px]"><TableHeader><TableRow className="bg-muted/50"><TableHead>Slip & student</TableHead><TableHead>Slip details</TableHead><TableHead>School & cafe receipt</TableHead><TableHead>Claimed by</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader><TableBody>{loading ? <TableRow><TableCell colSpan={6} className="py-12 text-center text-muted-foreground"><Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />Loading claims...</TableCell></TableRow> : claims.length === 0 ? <TableRow><TableCell colSpan={6} className="py-12 text-center text-muted-foreground">No promo claims match these filters.</TableCell></TableRow> : claims.map((claim) => <TableRow key={claim.id}><TableCell><p className="font-medium">{claim.slipNumber}</p><p className="text-xs text-muted-foreground">{claim.studentInitials}</p></TableCell><TableCell><p>{inputDate(claim.slipDate)} · {formatPeso(claim.slipAmount)}</p><p className="text-xs text-muted-foreground">Discount {formatPeso(claim.discountAmount)}</p></TableCell><TableCell><p>{claim.school}</p><p className="text-xs text-muted-foreground">Receipt {claim.cafeReceiptNumber}</p></TableCell><TableCell><p>{claim.claimedByName ?? "—"}</p><p className="text-xs text-muted-foreground">{manilaDateTime(claim.claimedAt)}</p></TableCell><TableCell>{claimStatus(claim.status)}{claim.voidReason && <p className="mt-1 max-w-48 text-xs text-red-700">{claim.voidReason}</p>}</TableCell><TableCell><div className="flex justify-end gap-1"><Button variant="ghost" size="sm" onClick={() => openDialog(claim, "audit")}><History className="h-4 w-4" /><span className="sr-only">Audit</span></Button>{claim.status === "active" && <><Button variant="ghost" size="sm" onClick={() => openDialog(claim, "edit")}><FilePenLine className="h-4 w-4" /><span className="sr-only">Edit</span></Button><Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => openDialog(claim, "void")}><Trash2 className="h-4 w-4" /><span className="sr-only">Void</span></Button></>}</div></TableCell></TableRow>)}</TableBody></Table></div></section>; }
