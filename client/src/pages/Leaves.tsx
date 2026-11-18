import AppLayout from "@/components/AppLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { resolveAdjustmentHours } from "@shared/attendanceTime";
import { useState, useMemo } from "react";
import { toast } from "sonner";
import { Plus, CalendarDays, Clock3, Timer, LogIn, LogOut } from "lucide-react";

const REQUEST_TYPES = [
  { value: "regular", label: "Regular Leave", group: "Leave" },
  { value: "emergency", label: "Emergency Leave", group: "Leave" },
  { value: "sick", label: "Sick Leave", group: "Leave" },
  { value: "overtime", label: "Overtime", group: "Time adjustment" },
  { value: "undertime", label: "Undertime", group: "Time adjustment" },
  { value: "early_in", label: "Early In", group: "Time adjustment" },
  { value: "early_out", label: "Early Out", group: "Time adjustment" },
  { value: "others", label: "Other Request", group: "Other" },
] as const;

type RequestType = (typeof REQUEST_TYPES)[number]["value"];
const TIME_ADJUSTMENTS: RequestType[] = ["overtime", "undertime", "early_in", "early_out"];

const STATUS_CONFIG: Record<string, { label: string; color: string }> = {
  pending: { label: "Pending", color: "bg-amber-100 text-amber-900 border-amber-300" },
  approved: { label: "Approved", color: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  rejected: { label: "Rejected", color: "bg-red-100 text-red-800 border-red-200" },
};

const TYPE_COLORS: Record<RequestType, string> = {
  regular: "bg-blue-100 text-blue-800 border-blue-200",
  emergency: "bg-orange-100 text-orange-800 border-orange-200",
  sick: "bg-purple-100 text-purple-800 border-purple-200",
  overtime: "bg-emerald-100 text-emerald-800 border-emerald-200",
  undertime: "bg-amber-100 text-amber-900 border-amber-300",
  early_in: "bg-cyan-100 text-cyan-800 border-cyan-200",
  early_out: "bg-rose-100 text-rose-800 border-rose-200",
  others: "bg-stone-100 text-stone-800 border-stone-200",
};

type AttendanceRequest = {
  id: number;
  submittedById: number;
  leaveType: RequestType;
  startDate: string | Date;
  endDate: string | Date;
  timeIn: string | null;
  timeOut: string | null;
  adjustmentHours: string | null;
  reason: string | null;
  status: "pending" | "approved" | "rejected";
  reviewerRemarks: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
};

function isTimeAdjustment(type: RequestType) {
  return TIME_ADJUSTMENTS.includes(type);
}

function requestLabel(type: RequestType) {
  return REQUEST_TYPES.find((item) => item.value === type)?.label ?? "Other Request";
}

function daysBetween(start: string | Date, end: string | Date) {
  const s = new Date(start);
  const e = new Date(end);
  const diff = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  return Math.max(1, diff);
}

function RequestTypeIcon({ type, className = "w-4 h-4" }: { type: RequestType; className?: string }) {
  if (type === "overtime") return <Timer className={className} />;
  if (type === "undertime") return <Clock3 className={className} />;
  if (type === "early_in") return <LogIn className={className} />;
  if (type === "early_out") return <LogOut className={className} />;
  return <CalendarDays className={className} />;
}

function FileRequestForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({ leaveType: "regular" as RequestType, startDate: "", endDate: "", timeIn: "", timeOut: "", adjustmentHours: "", reason: "" });
  const utils = trpc.useUtils();
  const file = trpc.leaves.file.useMutation({
    onSuccess: () => { utils.leaves.list.invalidate(); onSaved(); toast.success("Request filed for review"); },
    onError: (error) => toast.error(error.message),
  });
  const update = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const timeRequest = isTimeAdjustment(form.leaveType);
  const leaveDays = form.startDate && form.endDate ? daysBetween(form.startDate, form.endDate) : 0;
  const calculatedHours = timeRequest ? resolveAdjustmentHours(form.leaveType as "overtime" | "undertime" | "early_in" | "early_out", form.timeIn, form.timeOut, form.adjustmentHours) : null;
  const timeLabels = form.leaveType === "early_in" ? ["Actual Early In", "Scheduled Start"] : form.leaveType === "early_out" ? ["Actual Early Out", "Scheduled End"] : form.leaveType === "undertime" ? ["Actual Time Out", "Scheduled Time Out"] : ["Overtime Start", "Overtime End"];

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (timeRequest && !calculatedHours) {
      toast.error("Enter both times to calculate hours, or provide manual adjustment hours.");
      return;
    }
    file.mutate({
      ...form,
      endDate: timeRequest ? form.startDate : form.endDate,
      timeIn: form.timeIn || undefined,
      timeOut: form.timeOut || undefined,
      adjustmentHours: calculatedHours || undefined,
      reason: form.reason || undefined,
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-1.5">
        <Label>Request Type *</Label>
        <Select value={form.leaveType} onValueChange={(value) => update("leaveType", value)}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            {REQUEST_TYPES.map((type) => <SelectItem key={type.value} value={type.value}>{type.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {timeRequest ? (
        <>
          <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm text-primary">
            This record applies to a single work date and follows the same manager approval flow as leave requests.
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Work Date *</Label>
              <Input type="date" value={form.startDate} onChange={(event) => update("startDate", event.target.value)} required />
            </div>
            <div className="space-y-1.5"><Label>{form.timeIn && form.timeOut ? "Calculated Hours" : "Manual Hours (if times unavailable)"}</Label><Input type="number" step="0.01" min="0.01" value={form.timeIn && form.timeOut ? calculatedHours ?? "" : form.adjustmentHours} onChange={(event) => update("adjustmentHours", event.target.value)} placeholder="e.g. 1.50" readOnly={Boolean(form.timeIn && form.timeOut)} className={form.timeIn && form.timeOut ? "bg-muted/60 text-muted-foreground" : ""} /></div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>{timeLabels[0]}</Label>
              <Input type="time" value={form.timeIn} onChange={(event) => update("timeIn", event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>{timeLabels[1]}</Label>
              <Input type="time" value={form.timeOut} onChange={(event) => update("timeOut", event.target.value)} />
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Start Date *</Label>
              <Input type="date" value={form.startDate} onChange={(event) => update("startDate", event.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label>End Date *</Label>
              <Input type="date" value={form.endDate} min={form.startDate} onChange={(event) => update("endDate", event.target.value)} required />
            </div>
          </div>
          {leaveDays > 0 && (
            <div className="bg-primary/5 border border-primary/20 rounded-lg p-3 text-sm text-center">
              <span className="font-semibold text-primary">{leaveDays} day{leaveDays > 1 ? "s" : ""}</span><span className="text-muted-foreground"> requested</span>
            </div>
          )}
        </>
      )}

      <div className="space-y-1.5">
        <Label>Reason / Notes</Label>
        <Textarea value={form.reason} onChange={(event) => update("reason", event.target.value)} placeholder={timeRequest ? "Brief reason and shift context..." : "Brief reason for this request..."} rows={3} />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={file.isPending}>{file.isPending ? "Filing…" : "Submit for Review"}</Button>
      </DialogFooter>
    </form>
  );
}

function ReviewRequestDialog({ request, onClose }: { request: AttendanceRequest; onClose: () => void }) {
  const [remarks, setRemarks] = useState("");
  const utils = trpc.useUtils();
  const review = trpc.leaves.review.useMutation({
    onSuccess: () => { utils.leaves.list.invalidate(); onClose(); toast.success("Review submitted"); },
    onError: (error) => toast.error(error.message),
  });
  const timeRequest = isTimeAdjustment(request.leaveType);
  const duration = daysBetween(request.startDate, request.endDate);

  return (
    <div className="space-y-4">
      <div className="bg-muted/50 rounded-lg p-4 space-y-3 text-sm">
        <div className="flex justify-between gap-4"><span className="text-muted-foreground">Request Type</span><Badge className={TYPE_COLORS[request.leaveType]}>{requestLabel(request.leaveType)}</Badge></div>
        <div className="flex justify-between gap-4"><span className="text-muted-foreground">{timeRequest ? "Work Date" : "Duration"}</span><span className="font-medium text-right">{timeRequest ? new Date(request.startDate).toLocaleDateString() : `${new Date(request.startDate).toLocaleDateString()} — ${new Date(request.endDate).toLocaleDateString()} (${duration} day${duration > 1 ? "s" : ""})`}</span></div>
        {timeRequest && <div className="flex justify-between gap-4"><span className="text-muted-foreground">Recorded Duration</span><span className="font-medium">{request.adjustmentHours || "—"} hour(s)</span></div>}
        {timeRequest && (request.timeIn || request.timeOut) && <div className="flex justify-between gap-4"><span className="text-muted-foreground">Time Pair</span><span className="font-medium">{request.timeIn || "—"} — {request.timeOut || "—"}</span></div>}
        {request.reason && <div className="flex justify-between gap-4"><span className="text-muted-foreground shrink-0">Notes</span><span className="text-right">{request.reason}</span></div>}
      </div>
      <div className="space-y-1.5"><Label>Manager Remarks (optional)</Label><Textarea value={remarks} onChange={(event) => setRemarks(event.target.value)} placeholder="Add a note..." rows={2} /></div>
      <DialogFooter className="gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="destructive" onClick={() => review.mutate({ id: request.id, approved: false, remarks: remarks || undefined })} disabled={review.isPending}>Reject</Button><Button onClick={() => review.mutate({ id: request.id, approved: true, remarks: remarks || undefined })} disabled={review.isPending}>Approve</Button></DialogFooter>
    </div>
  );
}

function RequestRow({ request, role, onReview }: { request: AttendanceRequest; role: string; onReview: (request: AttendanceRequest) => void }) {
  const status = STATUS_CONFIG[request.status];
  const timeRequest = isTimeAdjustment(request.leaveType);
  const canReview = role === "manager" && request.status === "pending";
  return (
    <TableRow className="hover:bg-muted/30 transition-colors">
      <TableCell><Badge className={`gap-1 ${TYPE_COLORS[request.leaveType]}`}><RequestTypeIcon type={request.leaveType} className="w-3 h-3" />{requestLabel(request.leaveType)}</Badge></TableCell>
      <TableCell className="text-sm"><p>{timeRequest ? new Date(request.startDate).toLocaleDateString() : `${new Date(request.startDate).toLocaleDateString()} — ${new Date(request.endDate).toLocaleDateString()}`}</p><p className="text-xs text-muted-foreground">{timeRequest ? `${request.adjustmentHours || "—"} hour(s)` : `${daysBetween(request.startDate, request.endDate)} day(s)`}</p></TableCell>
      <TableCell className="text-sm text-muted-foreground">{timeRequest ? `${request.timeIn || "—"} — ${request.timeOut || "—"}` : "—"}</TableCell>
      <TableCell className="text-sm text-muted-foreground max-w-[200px]"><p className="truncate">{request.reason ?? "—"}</p></TableCell>
      <TableCell><Badge className={status.color}>{status.label}</Badge></TableCell>
      <TableCell className="text-right">{canReview && <Button size="sm" onClick={() => onReview(request)}>Review</Button>}</TableCell>
    </TableRow>
  );
}

export default function Leaves() {
  const { user } = useAuth();
  const role = user?.role as string;
  const [showFile, setShowFile] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<AttendanceRequest | null>(null);
  const [tab, setTab] = useState(role === "manager" ? "all" : "mine");
  const { data: allRequests = [], isLoading } = trpc.leaves.list.useQuery({ myOnly: false });
  const { data: myRequests = [] } = trpc.leaves.list.useQuery({ myOnly: true });
  const pendingRequests = useMemo(() => allRequests.filter((request) => request.status === "pending"), [allRequests]);
  const displayList = tab === "mine" ? myRequests : tab === "pending" ? pendingRequests : allRequests;

  return (
    <AppLayout>
      <div className="p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2"><div className="h-9 w-9 rounded-xl bg-primary/10 text-primary grid place-items-center"><CalendarDays className="w-4 h-4" /></div><h1 className="text-2xl font-bold text-foreground">Attendance &amp; Time</h1></div>
            <p className="text-sm text-muted-foreground mt-2">Manage leave, overtime, undertime, early-outs, and all approval records in one workspace.</p>
          </div>
          <Button size="sm" onClick={() => setShowFile(true)} className="gap-1.5"><Plus className="w-4 h-4" />New Request</Button>
        </div>

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList><TabsTrigger value="mine">My Requests</TabsTrigger>{role === "manager" && <><TabsTrigger value="all">All Requests</TabsTrigger><TabsTrigger value="pending">Pending {pendingRequests.length > 0 && <span className="ml-1.5 bg-amber-500 text-white text-xs rounded-full px-1.5 py-0.5">{pendingRequests.length}</span>}</TabsTrigger></>}</TabsList>
          <TabsContent value={tab} className="mt-4">
            <div className="bg-card border border-border rounded-xl overflow-hidden">
              <Table>
                <TableHeader><TableRow className="bg-muted/50"><TableHead>Request</TableHead><TableHead>Date / Duration</TableHead><TableHead>Time</TableHead><TableHead>Reason / Notes</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
                <TableBody>
                  {isLoading ? <TableRow><TableCell colSpan={6} className="text-center py-12 text-muted-foreground">Loading...</TableCell></TableRow> : displayList.length === 0 ? <TableRow><TableCell colSpan={6} className="text-center py-12 text-muted-foreground"><CalendarDays className="w-10 h-10 mx-auto mb-2 opacity-30" /><p>No attendance or leave requests found.</p></TableCell></TableRow> : displayList.map((request) => <RequestRow key={request.id} request={request as AttendanceRequest} role={role} onReview={setReviewTarget} />)}
                </TableBody>
              </Table>
            </div>
          </TabsContent>
        </Tabs>
      </div>

      <Dialog open={showFile} onOpenChange={setShowFile}><DialogContent className="max-w-md"><DialogHeader><DialogTitle>File Attendance or Leave Request</DialogTitle></DialogHeader><FileRequestForm onClose={() => setShowFile(false)} onSaved={() => setShowFile(false)} /></DialogContent></Dialog>
      <Dialog open={reviewTarget !== null} onOpenChange={() => setReviewTarget(null)}><DialogContent className="max-w-md"><DialogHeader><DialogTitle>Review Request</DialogTitle></DialogHeader>{reviewTarget && <ReviewRequestDialog request={reviewTarget} onClose={() => setReviewTarget(null)} />}</DialogContent></Dialog>
    </AppLayout>
  );
}
