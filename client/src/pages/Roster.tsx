import AppLayout from "@/components/AppLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import {
  buildCoverageWarnings,
  canFinalizeRoster,
  canStaffEditShift,
  coverageWarningText,
  createRosterWindow,
  dateKey,
  defaultCoverageRules,
  defaultRosterLabel,
  designationLabel,
  findPersonalShiftConflicts,
  rosterDateLabel,
  rosterExportFilename,
  rosterPeriodText,
  rosterSummary,
  rosterStatusLabel,
  ROSTER_DESIGNATIONS,
  ROSTER_FIXED_SHIFTS,
  scheduleShiftRangeLabel,
  SUNDAY_DUTY_SHIFT,
  totalApprovedHours,
  visibleRosterShifts,
  isSunday,
} from "@shared/rosterRules";
import { AlertTriangle, CalendarDays, CalendarPlus, CheckCircle2, ClipboardCheck, Download, Edit3, Lock, LockOpen, Plus, ShieldCheck, UsersRound, XCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import * as XLSX from "xlsx";

type RosterPeriod = {
  id: number;
  label: string;
  startDate: Date;
  endDate: Date;
  status: "open" | "finalized" | "archived";
  staffEditsLocked: boolean;
  createdByName: string | null;
  finalizedAt: Date | null;
};

type RosterShift = {
  id: number;
  rosterPeriodId: number;
  staffUserId: number;
  staffName: string | null;
  scheduledFor: Date;
  timeIn: string;
  timeOut: string;
  designation: string;
  otherDesignation: string | null;
  status: "pending" | "approved" | "rejected";
  submittedById: number;
  submittedByName: string | null;
  submittedAt: Date;
  reviewedById: number | null;
  reviewedByName: string | null;
  reviewedAt: Date | null;
  reviewerNote: string | null;
};

type CoverageRule = { id: number; designation: string; minimumStaff: number; maximumStaff: number };
type RosterStaff = { id: number; name: string | null; role: string };

const STATUS_STYLE: Record<RosterShift["status"], { label: string; className: string }> = {
  pending: { label: "Awaiting approval", className: "bg-amber-100 text-amber-800 border-amber-200" },
  approved: { label: "Approved", className: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  rejected: { label: "Needs changes", className: "bg-red-100 text-red-800 border-red-200" },
};

const designationClass: Record<string, string> = {
  barista: "bg-sky-50 text-sky-700 border-sky-200",
  utility: "bg-violet-50 text-violet-700 border-violet-200",
  cook: "bg-orange-50 text-orange-700 border-orange-200",
  cashier: "bg-rose-50 text-rose-700 border-rose-200",
  others: "bg-slate-100 text-slate-700 border-slate-200",
};

function isoToday() {
  return new Date().toISOString().slice(0, 10);
}

function plusDays(date: string, amount: number) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}

function periodDate(period: RosterPeriod, field: "startDate" | "endDate") {
  return dateKey(period[field]);
}

function PeriodForm({ onClose }: { onClose: () => void }) {
  const utils = trpc.useUtils();
  const defaultStart = plusDays(isoToday(), 7);
  const initialWindow = createRosterWindow(defaultStart);
  const [form, setForm] = useState({
    label: defaultRosterLabel(initialWindow.startDate, initialWindow.endDate),
    ...initialWindow,
  });
  const createPeriod = trpc.roster.createPeriod.useMutation({
    onSuccess: async () => {
      await utils.roster.listPeriods.invalidate();
      toast.success("15-day roster period opened for staff scheduling");
      onClose();
    },
    onError: (error) => toast.error(error.message),
  });
  const updateStart = (startDate: string) => {
    const window = createRosterWindow(startDate);
    setForm({ label: defaultRosterLabel(window.startDate, window.endDate), ...window });
  };
  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); createPeriod.mutate(form); }}>
      <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm text-muted-foreground">
        Every period covers <strong className="text-foreground">15 days</strong>. Staff can add or edit their own shifts while the roster is open; the <strong className="text-foreground">Manager lock</strong> is the only control that pauses staff input.
      </div>
      <div className="space-y-1.5">
        <Label>Roster label</Label>
        <Input value={form.label} onChange={(event) => setForm((current) => ({ ...current, label: event.target.value }))} required />
      </div>
      <div className="space-y-1.5">
        <Label>First roster date</Label>
        <Input type="date" value={form.startDate} min={isoToday()} onChange={(event) => updateStart(event.target.value)} required />
      </div>
      <div className="space-y-1.5">
        <Label>Last roster date</Label>
        <Input type="date" value={form.endDate} readOnly className="bg-muted" />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={createPeriod.isPending}>{createPeriod.isPending ? "Opening..." : "Open roster"}</Button>
      </DialogFooter>
    </form>
  );
}

type FixedShiftDraft = {
  scheduledFor: string;
  fixedShift: string;
  sundayDesignation: string;
  sundayOtherDesignation: string;
};

function applyDateToFixedShift(draft: FixedShiftDraft, scheduledFor: string): FixedShiftDraft {
  if (isSunday(scheduledFor)) return { ...draft, scheduledFor, fixedShift: SUNDAY_DUTY_SHIFT.code };
  return { ...draft, scheduledFor, fixedShift: draft.fixedShift === SUNDAY_DUTY_SHIFT.code ? "morning_barista" : draft.fixedShift };
}

function FixedShiftSelectionFields({ draft, onChange, period }: { draft: FixedShiftDraft; onChange: (value: FixedShiftDraft) => void; period: RosterPeriod }) {
  const sundayDuty = draft.fixedShift === SUNDAY_DUTY_SHIFT.code;
  return <div className="grid gap-3 rounded-xl border bg-muted/15 p-3 sm:grid-cols-2">
    <div className="space-y-1.5"><Label>Date</Label><Input type="date" value={draft.scheduledFor} min={periodDate(period, "startDate")} max={periodDate(period, "endDate")} onChange={(event) => onChange(applyDateToFixedShift(draft, event.target.value))} required /></div>
    <div className="space-y-1.5"><Label>Fixed shift</Label><Select value={draft.fixedShift} onValueChange={(fixedShift) => onChange({ ...draft, fixedShift })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{ROSTER_FIXED_SHIFTS.map((shift) => <SelectItem key={shift.code} value={shift.code} disabled={isSunday(draft.scheduledFor)}>{shift.label} · {shift.description}</SelectItem>)}<SelectItem value={SUNDAY_DUTY_SHIFT.code} disabled={!isSunday(draft.scheduledFor)}>{SUNDAY_DUTY_SHIFT.label} · {SUNDAY_DUTY_SHIFT.description}</SelectItem></SelectContent></Select></div>
    {sundayDuty && <><div className="space-y-1.5"><Label>Sunday designation</Label><Select value={draft.sundayDesignation} onValueChange={(sundayDesignation) => onChange({ ...draft, sundayDesignation })}><SelectTrigger><SelectValue placeholder="Choose designation" /></SelectTrigger><SelectContent>{ROSTER_DESIGNATIONS.map((designation) => <SelectItem key={designation} value={designation}>{designationLabel(designation)}</SelectItem>)}</SelectContent></Select></div>{draft.sundayDesignation === "others" && <div className="space-y-1.5"><Label>Other Sunday designation</Label><Input value={draft.sundayOtherDesignation} placeholder="Enter designation" onChange={(event) => onChange({ ...draft, sundayOtherDesignation: event.target.value })} /></div>}</>}
    <p className={`text-xs text-muted-foreground ${sundayDuty ? "sm:col-span-2" : "sm:col-span-2"}`}>{sundayDuty ? "Sunday duty uses the fixed 12:00 NN – 9:30 PM hours. Choose your designation above." : "Hours and designation are automatically set by the selected fixed shift."}</p>
  </div>;
}

function FixedShiftBatchForm({ period, onClose, hasSundayDuty }: { period: RosterPeriod; onClose: () => void; hasSundayDuty: boolean }) {
  const utils = trpc.useUtils();
  const [rows, setRows] = useState<FixedShiftDraft[]>([{ scheduledFor: periodDate(period, "startDate"), fixedShift: "morning_barista", sundayDesignation: "barista", sundayOtherDesignation: "" }]);
  const submit = trpc.roster.submitFixedShifts.useMutation({
    onSuccess: async (result) => {
      await utils.roster.detail.invalidate({ rosterPeriodId: period.id });
      await utils.roster.listPeriods.invalidate();
      toast.success(`${result.ids.length} fixed schedule shift${result.ids.length === 1 ? "" : "s"} submitted for approval.`);
      onClose();
    },
    onError: (error) => toast.error(error.message),
  });
  const updateRow = (index: number, value: FixedShiftDraft) => setRows((current) => current.map((row, rowIndex) => rowIndex === index ? value : row));
  const save = () => {
    if (!hasSundayDuty && !rows.some((row) => row.fixedShift === SUNDAY_DUTY_SHIFT.code)) {
      toast.error("Include one Sunday Duty choice before submitting your first schedule.");
      return;
    }
    const missingSundayDesignation = rows.some((row) => row.fixedShift === SUNDAY_DUTY_SHIFT.code && (!row.sundayDesignation || (row.sundayDesignation === "others" && !row.sundayOtherDesignation.trim())));
    if (missingSundayDesignation) { toast.error("Choose a designation for each Sunday Duty selection."); return; }
    submit.mutate({ rosterPeriodId: period.id, selections: rows.map((row) => ({ scheduledFor: row.scheduledFor, fixedShift: row.fixedShift as any, designation: row.fixedShift === SUNDAY_DUTY_SHIFT.code ? row.sundayDesignation as any : undefined, otherDesignation: row.fixedShift === SUNDAY_DUTY_SHIFT.code ? row.sundayOtherDesignation || undefined : undefined })) });
  };
  return <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save(); }}><div className={`rounded-lg border p-3 text-sm ${hasSundayDuty ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}><p className="font-semibold">{hasSundayDuty ? "Sunday Duty already selected" : "Sunday Duty required"}</p><p className="mt-1">Choose up to three fixed date-and-shift entries at once. {hasSundayDuty ? "You can submit more shifts without repeating Sunday." : "Include a Sunday date; its hours automatically become 12:00 NN – 9:30 PM."}</p></div><div className="space-y-3">{rows.map((row, index) => <div key={`${row.scheduledFor}-${index}`} className="space-y-2"><div className="flex items-center justify-between"><p className="text-sm font-semibold">Shift {index + 1}</p>{rows.length > 1 && <Button type="button" variant="ghost" size="sm" onClick={() => setRows((current) => current.filter((_, rowIndex) => rowIndex !== index))}>Remove</Button>}</div><FixedShiftSelectionFields draft={row} onChange={(value) => updateRow(index, value)} period={period} /></div>)}</div>{rows.length < 3 && <Button type="button" variant="outline" className="w-full" onClick={() => setRows((current) => [...current, { scheduledFor: periodDate(period, "startDate"), fixedShift: "morning_barista", sundayDesignation: "barista", sundayOtherDesignation: "" }])}><CalendarPlus className="mr-1.5 h-4 w-4" /> Add another shift ({rows.length}/3)</Button>}<DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={submit.isPending}>{submit.isPending ? "Submitting..." : `Submit ${rows.length} fixed shift${rows.length === 1 ? "" : "s"}`}</Button></DialogFooter></form>;
}

function fixedShiftCodeFor(shift: RosterShift) {
  if (isSunday(shift.scheduledFor)) return SUNDAY_DUTY_SHIFT.code;
  return ROSTER_FIXED_SHIFTS.find((template) => template.designation === shift.designation && template.timeIn === shift.timeIn && template.timeOut === shift.timeOut)?.code ?? "morning_barista";
}

function FixedShiftEditForm({ period, shift, onClose }: { period: RosterPeriod; shift: RosterShift; onClose: () => void }) {
  const utils = trpc.useUtils();
  const [draft, setDraft] = useState<FixedShiftDraft>({ scheduledFor: dateKey(shift.scheduledFor), fixedShift: fixedShiftCodeFor(shift), sundayDesignation: shift.designation, sundayOtherDesignation: shift.otherDesignation ?? "" });
  const update = trpc.roster.updateShift.useMutation({ onSuccess: async () => { await utils.roster.detail.invalidate({ rosterPeriodId: period.id }); toast.success("Fixed shift updated and returned for approval."); onClose(); }, onError: (error) => toast.error(error.message) });
  const save = () => {
    const isSundayDuty = draft.fixedShift === SUNDAY_DUTY_SHIFT.code;
    if (isSundayDuty && (!draft.sundayDesignation || (draft.sundayDesignation === "others" && !draft.sundayOtherDesignation.trim()))) { toast.error("Choose a Sunday designation."); return; }
    const template = ROSTER_FIXED_SHIFTS.find((item) => item.code === draft.fixedShift);
    const payload = isSundayDuty
      ? { scheduledFor: draft.scheduledFor, timeIn: SUNDAY_DUTY_SHIFT.timeIn, timeOut: SUNDAY_DUTY_SHIFT.timeOut, designation: draft.sundayDesignation as any, otherDesignation: draft.sundayOtherDesignation || undefined }
      : template ? { scheduledFor: draft.scheduledFor, timeIn: template.timeIn, timeOut: template.timeOut, designation: template.designation as any } : null;
    if (!payload) { toast.error("Choose a valid fixed shift."); return; }
    update.mutate({ id: shift.id, ...payload });
  };
  return <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save(); }}><FixedShiftSelectionFields draft={draft} onChange={setDraft} period={period} /><p className="text-xs text-muted-foreground">Your change keeps the fixed schedule times and returns the shift to Manager approval.</p><DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={update.isPending}>{update.isPending ? "Saving..." : "Save fixed shift"}</Button></DialogFooter></form>;
}

function ShiftForm({ period, shift, staff, currentUserId, isManager, onClose }: {
  period: RosterPeriod;
  shift?: RosterShift | null;
  staff: RosterStaff[];
  currentUserId: number;
  isManager: boolean;
  onClose: () => void;
}) {
  const utils = trpc.useUtils();
  const isApprovalOverride = Boolean(isManager && shift?.status === "approved");
  const [form, setForm] = useState({
    scheduledFor: shift ? dateKey(shift.scheduledFor) : periodDate(period, "startDate"),
    timeIn: shift?.timeIn ?? "08:00",
    timeOut: shift?.timeOut ?? "17:00",
    designation: shift?.designation ?? "barista",
    otherDesignation: shift?.otherDesignation ?? "",
    staffUserId: shift?.staffUserId ?? currentUserId,
  });
  const [overrideReason, setOverrideReason] = useState("");
  const refresh = async () => {
    await utils.roster.detail.invalidate({ rosterPeriodId: period.id });
    await utils.roster.listPeriods.invalidate();
    onClose();
  };
  const submit = trpc.roster.submitShift.useMutation({ onSuccess: refresh, onError: (error) => toast.error(error.message) });
  const managerAdd = trpc.roster.managerAddShift.useMutation({ onSuccess: refresh, onError: (error) => toast.error(error.message) });
  const update = trpc.roster.updateShift.useMutation({ onSuccess: refresh, onError: (error) => toast.error(error.message) });
  const overrideApproved = trpc.roster.overrideApprovedShift.useMutation({ onSuccess: refresh, onError: (error) => toast.error(error.message) });
  const pending = submit.isPending || managerAdd.isPending || update.isPending || overrideApproved.isPending;
  const save = () => {
    const payload = { scheduledFor: form.scheduledFor, timeIn: form.timeIn, timeOut: form.timeOut, designation: form.designation as (typeof ROSTER_DESIGNATIONS)[number], otherDesignation: form.otherDesignation || undefined };
    if (shift && isApprovalOverride) {
      if (!overrideReason.trim()) { toast.error("Enter a correction reason for the approved-shift override"); return; }
      overrideApproved.mutate({ id: shift.id, ...payload, reason: overrideReason.trim() });
    }
    else if (shift) update.mutate({ id: shift.id, ...payload });
    else if (isManager) managerAdd.mutate({ rosterPeriodId: period.id, staffUserId: form.staffUserId, ...payload });
    else submit.mutate({ rosterPeriodId: period.id, ...payload });
  };
  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save(); }}>
      {!shift && isManager && (
        <div className="space-y-1.5">
          <Label>Staff member</Label>
          <Select value={String(form.staffUserId)} onValueChange={(value) => setForm((current) => ({ ...current, staffUserId: Number(value) }))}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{staff.map((member) => <SelectItem key={member.id} value={String(member.id)}>{member.name ?? `Staff #${member.id}`} · {member.role.replace("_", " ")}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label>Date</Label>
          <Input type="date" value={form.scheduledFor} min={periodDate(period, "startDate")} max={periodDate(period, "endDate")} onChange={(event) => setForm((current) => ({ ...current, scheduledFor: event.target.value }))} required />
        </div>
        <div className="space-y-1.5">
          <Label>Designation</Label>
          <Select value={form.designation} onValueChange={(value) => setForm((current) => ({ ...current, designation: value }))}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{ROSTER_DESIGNATIONS.map((designation) => <SelectItem key={designation} value={designation}>{designationLabel(designation)}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
      {form.designation === "others" && <div className="space-y-1.5"><Label>Other designation</Label><Input value={form.otherDesignation} onChange={(event) => setForm((current) => ({ ...current, otherDesignation: event.target.value }))} placeholder="e.g. Delivery support" required /></div>}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5"><Label>Time in</Label><Input type="time" value={form.timeIn} onChange={(event) => setForm((current) => ({ ...current, timeIn: event.target.value }))} required /></div>
        <div className="space-y-1.5"><Label>Time out</Label><Input type="time" value={form.timeOut} onChange={(event) => setForm((current) => ({ ...current, timeOut: event.target.value }))} required /></div>
      </div>
      {isApprovalOverride ? <div className="space-y-1.5"><Label>Correction reason</Label><Textarea value={overrideReason} onChange={(event) => setOverrideReason(event.target.value)} placeholder="Required: explain why the approved shift must be corrected" rows={3} required /></div> : null}
      <p className="text-xs text-muted-foreground">Personal overlapping shifts are blocked immediately. Any edit returns the shift to <strong>Awaiting approval</strong> so payroll stays accurate.</p>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={pending}>{pending ? "Saving..." : isApprovalOverride ? "Override & send to review" : shift ? "Save change" : "Submit shift"}</Button>
      </DialogFooter>
    </form>
  );
}

function BulkDecisionDialog({ periodId, shiftIds, onClose }: { periodId: number; shiftIds: number[]; onClose: () => void }) {
  const utils = trpc.useUtils();
  const [reason, setReason] = useState("");
  const review = trpc.roster.reviewShifts.useMutation({
    onSuccess: async (result) => {
      await utils.roster.detail.invalidate({ rosterPeriodId: periodId });
      toast.success(`${result.reviewed} schedule shift${result.reviewed === 1 ? "" : "s"} updated`);
      onClose();
    },
    onError: (error) => toast.error(error.message),
  });
  const decide = (approved: boolean) => {
    if (!approved && !reason.trim()) { toast.error("Enter one common reason for the selected shifts"); return; }
    review.mutate({ rosterPeriodId: periodId, shiftIds, approved, note: reason.trim() || undefined });
  };
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">You selected <strong className="text-foreground">{shiftIds.length}</strong> pending shift{shiftIds.length === 1 ? "" : "s"}. Approval is final for payroll unless a later edit returns a shift to review.</p>
      <div className="space-y-1.5"><Label>Common decision note <span className="text-muted-foreground">(required when rejecting)</span></Label><Textarea value={reason} onChange={(event) => setReason(event.target.value)} placeholder="For example: Please adjust to the updated service hours." rows={3} /></div>
      <DialogFooter className="gap-2">
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button variant="destructive" onClick={() => decide(false)} disabled={review.isPending}><XCircle className="mr-1.5 h-4 w-4" /> Reject selected</Button>
        <Button onClick={() => decide(true)} disabled={review.isPending}><CheckCircle2 className="mr-1.5 h-4 w-4" /> Approve selected</Button>
      </DialogFooter>
    </div>
  );
}

export default function Roster() {
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const isManager = user?.role === "manager";
  const canExportRoster = user?.role === "manager" || user?.role === "head_chef";
  const currentUserId = user?.id ?? 0;
  const [periodId, setPeriodId] = useState<number | null>(null);
  const [showPeriodForm, setShowPeriodForm] = useState(false);
  const [showFixedShiftForm, setShowFixedShiftForm] = useState(false);
  const [shiftTarget, setShiftTarget] = useState<RosterShift | null | "new">(null);
  const [selectedShiftIds, setSelectedShiftIds] = useState<number[]>([]);
  const [showBulkDecision, setShowBulkDecision] = useState(false);
  const [entryFilters, setEntryFilters] = useState({ status: "all", designation: "all", staff: "all", sort: "date_asc" });
  const { data: periods = [], isLoading: periodsLoading } = trpc.roster.listPeriods.useQuery();
  const { data: rules = [] } = trpc.roster.listCoverageRules.useQuery();
  const { data: staff = [] } = trpc.roster.listStaff.useQuery(undefined, { enabled: isManager });
  useEffect(() => {
    if (periods.length > 0 && !periodId) setPeriodId(periods[0].id);
  }, [periods, periodId]);
  const { data: detail, isLoading: detailLoading } = trpc.roster.detail.useQuery({ rosterPeriodId: periodId ?? -1 }, { enabled: periodId !== null });
  const finalize = trpc.roster.finalizePeriod.useMutation({
    onSuccess: async () => {
      if (periodId) await utils.roster.detail.invalidate({ rosterPeriodId: periodId });
      await utils.roster.listPeriods.invalidate();
      toast.success("Roster finalized. Approved shifts are ready for payroll export.");
    },
    onError: (error) => toast.error(error.message),
  });
  const reopenFinalized = trpc.roster.reopenFinalizedPeriod.useMutation({
    onSuccess: async () => {
      if (periodId) await utils.roster.detail.invalidate({ rosterPeriodId: periodId });
      await utils.roster.listPeriods.invalidate();
      toast.success("Roster reopened and staff schedule input is unlocked. Review new entries before finalizing again.");
    },
    onError: (error) => toast.error(error.message),
  });
  const setStaffEditLock = trpc.roster.setStaffEditLock.useMutation({
    onSuccess: async (result) => {
      if (periodId) await utils.roster.detail.invalidate({ rosterPeriodId: periodId });
      await utils.roster.listPeriods.invalidate();
      toast.success(result.locked ? "Staff schedule editing is now locked. Manager adjustments remain available." : "Staff schedule editing is now open.");
    },
    onError: (error) => toast.error(error.message),
  });
  const exportDtrSchedule = trpc.roster.exportDtrSchedule.useMutation({
    onSuccess: (exportData) => {
      const workbook = XLSX.utils.book_new();
      const dtrSheet = XLSX.utils.json_to_sheet(exportData.dtrRows);
      XLSX.utils.book_append_sheet(workbook, dtrSheet, "DTR Schedule");
      XLSX.writeFile(workbook, rosterExportFilename(exportData.rosterLabel));
      toast.success("DTR schedule Excel downloaded");
    },
    onError: (error) => toast.error(error.message),
  });

  const period = detail?.period as RosterPeriod | undefined;
  const shifts = (detail?.shifts ?? []) as RosterShift[];
  const staffInputState = !period
    ? { label: "Loading", description: "Checking roster access.", className: "text-muted-foreground" }
    : period.status === "finalized"
      ? { label: "Finalized — reopen required", description: "Use Reopen for staff input to let staff encode again.", className: "text-amber-700" }
      : period.staffEditsLocked
        ? { label: "Manually locked", description: "Manager changes stay available.", className: "text-amber-700" }
        : { label: "Open", description: "Manager can lock this at any time.", className: "text-emerald-700" };
  const safeRules = ((rules as CoverageRule[]).length ? rules : defaultCoverageRules()) as CoverageRule[];
  const normalizedShifts = useMemo(() => shifts.map((shift) => ({ ...shift, scheduledFor: dateKey(shift.scheduledFor), staffName: shift.staffName })), [shifts]);
  const conflicts = useMemo(() => findPersonalShiftConflicts(normalizedShifts), [normalizedShifts]);
  const coverageWarnings = useMemo(() => buildCoverageWarnings(normalizedShifts, safeRules), [normalizedShifts, safeRules]);
  const summary = useMemo(() => rosterSummary(normalizedShifts), [normalizedShifts]);
  const submitOpen = Boolean(period && !period.staffEditsLocked && period.status === "open");
  const hasSundayDuty = useMemo(() => shifts.some((shift) => shift.staffUserId === currentUserId && shift.status !== "rejected" && isSunday(shift.scheduledFor)), [shifts, currentUserId]);
  const editable = (shift: RosterShift) => period
    ? (!period.staffEditsLocked || user?.role === "manager") && canStaffEditShift(period.status, shift.staffUserId, currentUserId, user?.role ?? "staff")
    : false;
  const pendingShifts = shifts.filter((shift) => shift.status === "pending");
  const selectedPendingIds = selectedShiftIds.filter((id) => pendingShifts.some((shift) => shift.id === id));
  const entryStaffNames = useMemo(() => Array.from(new Set(shifts.map((shift) => shift.staffName ?? "Unknown staff"))).sort((first, second) => first.localeCompare(second)), [shifts]);
  const displayedEntries = useMemo(() => [...shifts]
    .filter((shift) => entryFilters.status === "all" || shift.status === entryFilters.status)
    .filter((shift) => entryFilters.designation === "all" || shift.designation === entryFilters.designation)
    .filter((shift) => entryFilters.staff === "all" || (shift.staffName ?? "Unknown staff") === entryFilters.staff)
    .sort((first, second) => {
      if (entryFilters.sort === "date_desc") return `${dateKey(second.scheduledFor)}-${second.timeIn}`.localeCompare(`${dateKey(first.scheduledFor)}-${first.timeIn}`);
      if (entryFilters.sort === "staff") return `${first.staffName ?? ""}-${dateKey(first.scheduledFor)}-${first.timeIn}`.localeCompare(`${second.staffName ?? ""}-${dateKey(second.scheduledFor)}-${second.timeIn}`);
      if (entryFilters.sort === "status") return `${first.status}-${dateKey(first.scheduledFor)}-${first.timeIn}`.localeCompare(`${second.status}-${dateKey(second.scheduledFor)}-${second.timeIn}`);
      return `${dateKey(first.scheduledFor)}-${first.timeIn}`.localeCompare(`${dateKey(second.scheduledFor)}-${second.timeIn}`);
    }), [shifts, entryFilters]);
  const displayedPendingShifts = displayedEntries.filter((shift) => shift.status === "pending");
  const selectedDisplayedPendingIds = selectedPendingIds.filter((id) => displayedPendingShifts.some((shift) => shift.id === id));

  useEffect(() => setSelectedShiftIds([]), [periodId, entryFilters]);

  const toggleShift = (id: number, checked: boolean) => setSelectedShiftIds((current) => checked ? Array.from(new Set([...current, id])) : current.filter((value) => value !== id));
  const requestDtrExport = () => {
    if (!period) return;
    exportDtrSchedule.mutate({ rosterPeriodId: period.id });
  };

  return (
    <AppLayout>
      <div className="p-4 sm:p-6 space-y-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-primary"><CalendarDays className="h-5 w-5" /><span className="text-sm font-semibold uppercase tracking-[0.16em]">Schedule & DTR planning</span></div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">Staff Schedules</h1>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Staff choose fixed shifts in batches of up to three. Managers review, finalize, reopen if a staff member still needs to encode, and export a clean DTR schedule.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {period && canExportRoster && <Button variant="outline" onClick={requestDtrExport} disabled={exportDtrSchedule.isPending}><Download className="mr-1.5 h-4 w-4" /> {exportDtrSchedule.isPending ? "Preparing DTR..." : "Export DTR schedule"}</Button>}
            {isManager && period?.status === "finalized" && <Button variant="outline" onClick={() => reopenFinalized.mutate({ rosterPeriodId: period.id })} disabled={reopenFinalized.isPending}><LockOpen className="mr-1.5 h-4 w-4" /> {reopenFinalized.isPending ? "Reopening..." : "Reopen for staff input"}</Button>}
            {isManager && <Button onClick={() => setShowPeriodForm(true)}><Plus className="mr-1.5 h-4 w-4" /> Open 15-day roster</Button>}
          </div>
        </div>

        {periodsLoading ? <Card><CardContent className="py-14 text-center text-muted-foreground">Loading roster periods...</CardContent></Card> : periods.length === 0 ? (
          <Card className="border-dashed"><CardContent className="py-14 text-center"><CalendarDays className="mx-auto h-11 w-11 text-muted-foreground/45" /><h2 className="mt-3 font-semibold">No roster is open yet</h2><p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{isManager ? "Open a 15-day roster period and staff can add their shifts until you lock staff editing." : "Ask your manager to open the next 15-day roster period."}</p>{isManager && <Button className="mt-4" onClick={() => setShowPeriodForm(true)}>Open roster</Button>}</CardContent></Card>
        ) : <>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {periods.map((item) => {
              const typed = item as RosterPeriod;
              const active = typed.id === periodId;
              return <button key={typed.id} onClick={() => setPeriodId(typed.id)} className={`min-w-[220px] rounded-xl border p-3 text-left transition-colors ${active ? "border-primary bg-primary/5 shadow-sm" : "border-border bg-card hover:border-primary/40"}`}>
                <div className="flex items-center justify-between gap-2"><span className="truncate font-semibold">{typed.label}</span><Badge variant="outline" className="shrink-0">{typed.status === "open" ? "Open" : typed.status === "finalized" ? "Final" : "Archived"}</Badge></div>
                <p className="mt-1 text-xs text-muted-foreground">{rosterDateLabel(periodDate(typed, "startDate"))} – {rosterDateLabel(periodDate(typed, "endDate"))}</p>
              </button>;
            })}
          </div>

          {detailLoading || !period ? <Card><CardContent className="py-14 text-center text-muted-foreground">Loading roster...</CardContent></Card> : <>
            <Card className="border-primary/20 bg-gradient-to-br from-primary/[0.07] via-card to-card">
              <CardHeader className="pb-3"><div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between"><div><CardTitle className="text-xl">{period.label}</CardTitle><CardDescription className="mt-1">{period.status === "finalized" ? "Finalized roster — reopen it if a staff member still needs to encode." : rosterPeriodText(periodDate(period, "startDate"), periodDate(period, "endDate"))}</CardDescription></div><Badge variant="outline" className="w-fit bg-background">{rosterStatusLabel(period.status)}</Badge></div></CardHeader>
              <CardContent><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5"><div className="rounded-lg border border-border/80 bg-background/70 p-3"><p className="text-xs text-muted-foreground">Staff editing</p><p className={`mt-1 text-sm font-semibold ${staffInputState.className}`}>{staffInputState.label}</p><p className="mt-1 text-xs text-muted-foreground">{staffInputState.description}</p></div><div className="rounded-lg border border-border/80 bg-background/70 p-3"><p className="text-xs text-muted-foreground">Submitted shifts</p><p className="mt-1 text-xl font-bold">{summary.total}</p></div><div className="rounded-lg border border-border/80 bg-background/70 p-3"><p className="text-xs text-muted-foreground">Awaiting decision</p><p className="mt-1 text-xl font-bold text-amber-700">{summary.pending}</p></div><div className="rounded-lg border border-border/80 bg-background/70 p-3"><p className="text-xs text-muted-foreground">Approved shifts</p><p className="mt-1 text-xl font-bold text-emerald-700">{summary.approved}</p></div><div className="rounded-lg border border-border/80 bg-background/70 p-3"><p className="text-xs text-muted-foreground">Approved payroll hours</p><p className="mt-1 text-xl font-bold">{totalApprovedHours(normalizedShifts)}</p></div></div></CardContent>
            </Card>

            {period.status === "open" && <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"><div className="flex gap-3"><div className={`rounded-full p-2 ${period.staffEditsLocked ? "bg-amber-100 text-amber-800" : "bg-primary/10 text-primary"}`}>{period.staffEditsLocked ? <Lock className="h-5 w-5" /> : <ClipboardCheck className="h-5 w-5" />}</div><div><p className="font-semibold">{isManager ? "Manager review workspace" : "Your fixed schedule selection"}</p><p className="text-sm text-muted-foreground">{isManager ? "Use the team board to check coverage, then select pending shifts for one bulk decision. Manager adjustments and audited approved-shift overrides remain available." : period.staffEditsLocked ? "Staff schedule editing is manually locked. Ask the manager to make a change." : "Choose up to three fixed shifts at once. Sunday Duty is required once per roster and always runs 12:00 NN – 9:30 PM."}</p></div></div><div className="flex flex-wrap gap-2">{isManager && <Button onClick={() => setShiftTarget("new")}><Plus className="mr-1.5 h-4 w-4" /> Add a shift</Button>}{submitOpen && !isManager && <Button onClick={() => setShowFixedShiftForm(true)}><CalendarPlus className="mr-1.5 h-4 w-4" /> Pick fixed shifts</Button>}{isManager && <Button variant="outline" onClick={() => setStaffEditLock.mutate({ rosterPeriodId: period.id, locked: !period.staffEditsLocked })} disabled={setStaffEditLock.isPending}>{period.staffEditsLocked ? <><LockOpen className="mr-1.5 h-4 w-4" /> Unlock staff edits</> : <><Lock className="mr-1.5 h-4 w-4" /> Lock staff edits</>}</Button>}{isManager && selectedPendingIds.length > 0 && <Button variant="outline" onClick={() => setShowBulkDecision(true)}><ShieldCheck className="mr-1.5 h-4 w-4" /> Review {selectedPendingIds.length}</Button>}{isManager && canFinalizeRoster(period.status, normalizedShifts) && <Button className="bg-emerald-700 hover:bg-emerald-800" onClick={() => finalize.mutate({ rosterPeriodId: period.id })} disabled={finalize.isPending}><CheckCircle2 className="mr-1.5 h-4 w-4" /> Finalize for payroll</Button>}</div></div>}

            <Tabs defaultValue="board" className="space-y-4">
              <TabsList className="h-auto flex-wrap justify-start"><TabsTrigger value="board">Visual roster</TabsTrigger><TabsTrigger value="entries">Schedule entries</TabsTrigger><TabsTrigger value="alerts" className="gap-1">Warnings {(conflicts.length + coverageWarnings.length) > 0 && <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] text-white">{conflicts.length + coverageWarnings.length}</span>}</TabsTrigger>{isManager && <TabsTrigger value="audit">Audit history</TabsTrigger>}</TabsList>
              <TabsContent value="board"><RosterBoard shifts={shifts} period={period} /></TabsContent>
              <TabsContent value="entries" className="space-y-3">
                {isManager && <section className="rounded-xl border bg-card p-3"><div className="flex flex-col gap-3 sm:flex-row sm:items-end"><div className="min-w-0 flex-1"><p className="text-sm font-semibold">Approval filters & order</p><p className="text-xs text-muted-foreground">Filter the entries you want to review; bulk selection still applies only to pending shifts.</p></div><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4"><Select value={entryFilters.status} onValueChange={(status) => setEntryFilters((current) => ({ ...current, status }))}><SelectTrigger className="min-w-36"><SelectValue placeholder="Status" /></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem><SelectItem value="pending">Awaiting approval</SelectItem><SelectItem value="approved">Approved</SelectItem><SelectItem value="rejected">Needs changes</SelectItem></SelectContent></Select><Select value={entryFilters.designation} onValueChange={(designation) => setEntryFilters((current) => ({ ...current, designation }))}><SelectTrigger className="min-w-32"><SelectValue placeholder="Position" /></SelectTrigger><SelectContent><SelectItem value="all">All positions</SelectItem>{ROSTER_DESIGNATIONS.map((designation) => <SelectItem key={designation} value={designation}>{designationLabel(designation)}</SelectItem>)}</SelectContent></Select><Select value={entryFilters.staff} onValueChange={(staff) => setEntryFilters((current) => ({ ...current, staff }))}><SelectTrigger className="min-w-32"><SelectValue placeholder="Staff" /></SelectTrigger><SelectContent><SelectItem value="all">All staff</SelectItem>{entryStaffNames.map((staff) => <SelectItem key={staff} value={staff}>{staff}</SelectItem>)}</SelectContent></Select><Select value={entryFilters.sort} onValueChange={(sort) => setEntryFilters((current) => ({ ...current, sort }))}><SelectTrigger className="min-w-36"><SelectValue placeholder="Arrange" /></SelectTrigger><SelectContent><SelectItem value="date_asc">Date: earliest first</SelectItem><SelectItem value="date_desc">Date: latest first</SelectItem><SelectItem value="staff">Staff name</SelectItem><SelectItem value="status">Approval status</SelectItem></SelectContent></Select></div></div></section>}
                <div className="overflow-x-auto rounded-xl border border-border bg-card"><Table className="min-w-[1040px]"><TableHeader><TableRow className="bg-muted/50">{isManager && <TableHead className="w-10"><Checkbox checked={displayedPendingShifts.length > 0 && selectedDisplayedPendingIds.length === displayedPendingShifts.length} onCheckedChange={(checked) => setSelectedShiftIds((current) => checked ? Array.from(new Set([...current, ...displayedPendingShifts.map((shift) => shift.id)])) : current.filter((id) => !displayedPendingShifts.some((shift) => shift.id === id)))} aria-label="Select pending shifts" /></TableHead>}<TableHead>Date</TableHead><TableHead>Staff</TableHead><TableHead>Time</TableHead><TableHead>Designation</TableHead><TableHead>Status</TableHead><TableHead>Review / note</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader><TableBody>{displayedEntries.length === 0 ? <TableRow><TableCell colSpan={isManager ? 8 : 7} className="py-14 text-center text-muted-foreground">{shifts.length === 0 ? "No shifts have been submitted for this period yet." : "No schedule entries match these filters."}</TableCell></TableRow> : displayedEntries.map((shift) => <TableRow key={shift.id}>{isManager && <TableCell>{shift.status === "pending" && <Checkbox checked={selectedShiftIds.includes(shift.id)} onCheckedChange={(checked) => toggleShift(shift.id, checked === true)} aria-label={`Select ${shift.staffName ?? "staff"} shift`} />}</TableCell>}<TableCell className="font-medium">{rosterDateLabel(dateKey(shift.scheduledFor))}</TableCell><TableCell><div><p className="font-medium">{shift.staffName ?? "Unknown staff"}</p><p className="text-xs text-muted-foreground">Submitted by {shift.submittedByName ?? "staff"}</p></div></TableCell><TableCell className="font-mono text-sm">{scheduleShiftRangeLabel(shift.timeIn, shift.timeOut)}</TableCell><TableCell><Badge variant="outline" className={designationClass[shift.designation] ?? designationClass.others}>{designationLabel(shift.designation, shift.otherDesignation)}</Badge></TableCell><TableCell><Badge variant="outline" className={STATUS_STYLE[shift.status].className}>{STATUS_STYLE[shift.status].label}</Badge></TableCell><TableCell className="max-w-[220px]"><p className="text-sm text-muted-foreground">{shift.reviewerNote ?? (shift.reviewedByName ? `Reviewed by ${shift.reviewedByName}` : "—")}</p></TableCell><TableCell className="text-right">{editable(shift) && <Button size="sm" variant="outline" onClick={() => setShiftTarget(shift)}><Edit3 className="mr-1 h-3.5 w-3.5" /> Edit</Button>}{isManager && shift.status === "pending" && <Button size="sm" className="ml-2" onClick={() => { setSelectedShiftIds([shift.id]); setShowBulkDecision(true); }}>Review</Button>}</TableCell></TableRow>)}</TableBody></Table></div>
              </TabsContent>
              <TabsContent value="alerts"><div className="grid gap-4 lg:grid-cols-2"><WarningCard title="Personal shift conflicts" description="A person cannot be booked for overlapping times on the same day." icon={<UsersRound className="h-5 w-5" />} empty="No staff overlap conflicts found." warnings={conflicts.map((conflict) => `${conflict.scheduledFor}: ${conflict.message}`)} variant="red" /><WarningCard title="Designation coverage warnings" description="The default expectation is 1–2 people per designation at the same time. The page flags team coverage outside that range for manager review." icon={<AlertTriangle className="h-5 w-5" />} empty="No coverage warnings found." warnings={coverageWarnings.map(coverageWarningText)} variant="amber" /></div></TabsContent>
              {isManager && <TabsContent value="audit"><Card><CardHeader><CardTitle className="text-base">Roster audit trail</CardTitle><CardDescription>Original staff submissions and every manager edit, approval, rejection, and finalization action remain traceable.</CardDescription></CardHeader><CardContent>{(detail?.auditEvents ?? []).length === 0 ? <p className="py-6 text-sm text-muted-foreground">No roster activity yet.</p> : <div className="space-y-3">{detail?.auditEvents?.map((event: any) => <div key={event.id} className="flex gap-3 border-b border-border pb-3 last:border-0"><div className="mt-0.5 rounded-full bg-primary/10 p-2 text-primary"><ClipboardCheck className="h-4 w-4" /></div><div><p className="font-medium capitalize">{String(event.action).replace(/_/g, " ")}</p><p className="text-sm text-muted-foreground">{event.details}</p><p className="mt-1 text-xs text-muted-foreground">{event.performerName ?? "Staff"} · {new Date(event.createdAt).toLocaleString()}</p></div></div>)}</div>}</CardContent></Card></TabsContent>}
            </Tabs>
          </>}
        </>}
      </div>

      <Dialog open={showPeriodForm} onOpenChange={setShowPeriodForm}><DialogContent className="max-w-lg"><DialogHeader><DialogTitle>Open a 15-day roster</DialogTitle><DialogDescription>Set the roster dates. Staff can input schedules until the Manager chooses to lock editing.</DialogDescription></DialogHeader><PeriodForm onClose={() => setShowPeriodForm(false)} /></DialogContent></Dialog>
      <Dialog open={showFixedShiftForm} onOpenChange={setShowFixedShiftForm}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>Pick fixed shifts</DialogTitle><DialogDescription>Select one to three date-and-shift choices for Manager approval. Sunday Duty is 12:00 NN – 9:30 PM and requires your designation.</DialogDescription></DialogHeader>{period && <FixedShiftBatchForm period={period} hasSundayDuty={hasSundayDuty} onClose={() => setShowFixedShiftForm(false)} />}</DialogContent></Dialog>
      <Dialog open={shiftTarget !== null} onOpenChange={(open) => !open && setShiftTarget(null)}><DialogContent className="max-w-lg"><DialogHeader><DialogTitle>{shiftTarget === "new" ? "Add roster shift" : !isManager ? "Edit fixed schedule shift" : shiftTarget?.status === "approved" ? "Override approved roster shift" : "Edit roster shift"}</DialogTitle><DialogDescription>{shiftTarget === "new" ? "Manager-added shifts begin as awaiting approval." : !isManager ? "Choose a fixed schedule option. Your change returns the shift to Manager approval." : shiftTarget?.status === "approved" ? "A correction reason is required. The original approval is kept in the audit trail and the corrected shift returns to review." : "The edit will be retained in the audit trail and returns the shift to approval."}</DialogDescription></DialogHeader>{period && shiftTarget !== null && (shiftTarget !== "new" && !isManager ? <FixedShiftEditForm period={period} shift={shiftTarget} onClose={() => setShiftTarget(null)} /> : <ShiftForm period={period} shift={shiftTarget === "new" ? undefined : shiftTarget} staff={staff as RosterStaff[]} currentUserId={currentUserId} isManager={isManager} onClose={() => setShiftTarget(null)} />)}</DialogContent></Dialog>
      <Dialog open={showBulkDecision} onOpenChange={setShowBulkDecision}>{period && <DialogContent className="max-w-lg"><DialogHeader><DialogTitle>Review selected schedules</DialogTitle><DialogDescription>Apply one manager decision to selected pending schedules.</DialogDescription></DialogHeader><BulkDecisionDialog periodId={period.id} shiftIds={selectedPendingIds} onClose={() => { setShowBulkDecision(false); setSelectedShiftIds([]); }} /></DialogContent>}</Dialog>
    </AppLayout>
  );
}

function WarningCard({ title, description, icon, empty, warnings, variant }: { title: string; description: string; icon: React.ReactNode; empty: string; warnings: string[]; variant: "red" | "amber" }) {
  const palette = variant === "red" ? "border-red-200 bg-red-50/40 text-red-700" : "border-amber-200 bg-amber-50/45 text-amber-700";
  return <Card><CardHeader><div className="flex items-start gap-3"><div className={`rounded-lg border p-2 ${palette}`}>{icon}</div><div><CardTitle className="text-base">{title}</CardTitle><CardDescription className="mt-1">{description}</CardDescription></div></div></CardHeader><CardContent>{warnings.length === 0 ? <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 className="mr-1.5 inline h-4 w-4" />{empty}</div> : <ul className="space-y-2">{warnings.map((warning, index) => <li key={`${warning}-${index}`} className={`rounded-lg border p-3 text-sm ${palette}`}>{warning}</li>)}</ul>}</CardContent></Card>;
}

function RosterBoard({ shifts, period }: { shifts: RosterShift[]; period: RosterPeriod }) {
  const visibleShifts = useMemo(() => visibleRosterShifts(shifts), [shifts]);
  const days = useMemo(() => {
    const result: string[] = [];
    let current = periodDate(period, "startDate");
    const end = periodDate(period, "endDate");
    while (current <= end) { result.push(current); current = plusDays(current, 1); }
    return result;
  }, [period]);
  return <div className="space-y-3"><div className="flex flex-wrap gap-2 rounded-xl border bg-card p-3 text-xs"><span className="mr-1 font-semibold text-muted-foreground">Position colors:</span>{ROSTER_DESIGNATIONS.map((designation) => <Badge key={designation} variant="outline" className={designationClass[designation] ?? designationClass.others}>{designationLabel(designation)}</Badge>)}<span className="ml-auto text-muted-foreground">Border color reflects the job position; status stays in Schedule entries.</span></div><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">{days.map((day) => {
    const dayShifts = visibleShifts.filter((shift) => dateKey(shift.scheduledFor) === day);
    return <Card key={day} className={`overflow-hidden ${isSunday(day) ? "border-amber-300 bg-amber-50/20" : ""}`}><CardHeader className="border-b bg-muted/30 p-3"><CardTitle className="text-sm">{rosterDateLabel(day)}{isSunday(day) && <Badge variant="outline" className="ml-2 border-amber-300 bg-amber-50 text-amber-900">Sunday duty</Badge>}</CardTitle><CardDescription>{dayShifts.length} scheduled{isSunday(day) ? " · 12:00–21:30 fixed" : ""}</CardDescription></CardHeader><CardContent className="min-h-28 space-y-2 p-3">{dayShifts.length === 0 ? <p className="py-3 text-center text-xs text-muted-foreground">No shifts yet</p> : dayShifts.map((shift) => <div key={shift.id} className={`rounded-lg border p-2 text-xs ${designationClass[shift.designation] ?? designationClass.others}`}><div className="flex justify-between gap-1"><span className="truncate font-semibold">{shift.staffName ?? "Staff"}</span><span className="font-mono">{scheduleShiftRangeLabel(shift.timeIn, shift.timeOut)}</span></div><p className="mt-1 font-medium">{designationLabel(shift.designation, shift.otherDesignation)}</p><p className="mt-0.5 text-[10px] opacity-75">{STATUS_STYLE[shift.status].label}</p></div>)}</CardContent></Card>;
  })}</div></div>;
}
