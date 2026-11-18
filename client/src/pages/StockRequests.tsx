import AppLayout from "@/components/AppLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { CheckCircle, ClipboardCheck, Clock, Plus, RefreshCw, ShoppingCart, UserRound, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

const UNITS = ["kg", "g", "lbs", "oz", "pcs", "bottles", "btl", "liters", "ml", "cups", "boxes", "bags", "cans"];
const STATUS_CONFIG: Record<string, { label: string; className: string; icon: React.ReactNode }> = {
  pending: { label: "Awaiting review", className: "bg-amber-100 text-amber-800 border-amber-200", icon: <Clock className="h-3 w-3" /> },
  chef_approved: { label: "Chef approved", className: "bg-sky-100 text-sky-800 border-sky-200", icon: <CheckCircle className="h-3 w-3" /> },
  chef_rejected: { label: "Chef declined", className: "bg-red-100 text-red-800 border-red-200", icon: <XCircle className="h-3 w-3" /> },
  manager_approved: { label: "Approved", className: "bg-emerald-100 text-emerald-800 border-emerald-200", icon: <CheckCircle className="h-3 w-3" /> },
  manager_rejected: { label: "Declined", className: "bg-red-100 text-red-800 border-red-200", icon: <XCircle className="h-3 w-3" /> },
};

type StockRequest = {
  id: number;
  itemName: string;
  quantityNeeded: string;
  unit: string;
  quantityRemaining: string | null;
  remainingUnit: string | null;
  remarks: string | null;
  status: "pending" | "chef_approved" | "chef_rejected" | "manager_approved" | "manager_rejected";
  submittedById: number;
  submittedByName: string | null;
  chefReviewedById: number | null;
  chefReviewedByName: string | null;
  chefRemarks: string | null;
  managerReviewedById: number | null;
  managerReviewedByName: string | null;
  managerRemarks: string | null;
  createdAt: Date;
};

function SubmitForm({ onClose }: { onClose: () => void }) {
  const [form, setForm] = useState({ itemName: "", quantityNeeded: "", unit: "kg", quantityRemaining: "", remainingUnit: "kg", remarks: "" });
  const utils = trpc.useUtils();
  const submit = trpc.stockRequests.submit.useMutation({
    onSuccess: async () => { await utils.stockRequests.list.invalidate(); toast.success("Stock request submitted"); onClose(); },
    onError: (error) => toast.error(error.message),
  });
  const updateField = (field: string, value: string) => setForm((current) => field === "unit" ? { ...current, unit: value, remainingUnit: current.quantityRemaining ? current.remainingUnit : value } : { ...current, [field]: value });
  return <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); submit.mutate({ ...form, quantityRemaining: form.quantityRemaining || undefined, remainingUnit: form.remainingUnit || form.unit, remarks: form.remarks || undefined }); }}>
    <div className="grid grid-cols-2 gap-4"><div className="col-span-2 space-y-1.5"><Label>Item name *</Label><Input value={form.itemName} onChange={(event) => updateField("itemName", event.target.value)} placeholder="e.g. Chicken Wings" required /></div><div className="space-y-1.5"><Label>Quantity needed *</Label><Input type="number" step="0.001" min="0" value={form.quantityNeeded} onChange={(event) => updateField("quantityNeeded", event.target.value)} required /></div><div className="space-y-1.5"><Label>Request unit *</Label><Select value={form.unit} onValueChange={(value) => updateField("unit", value)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{UNITS.map((unit) => <SelectItem key={unit} value={unit}>{unit}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1.5"><Label>Remaining on hand</Label><Input type="number" step="0.001" min="0" value={form.quantityRemaining} onChange={(event) => updateField("quantityRemaining", event.target.value)} placeholder="Current stock" /></div><div className="space-y-1.5"><Label>Remaining unit</Label><Select value={form.remainingUnit} onValueChange={(value) => updateField("remainingUnit", value)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{UNITS.map((unit) => <SelectItem key={unit} value={unit}>{unit}</SelectItem>)}</SelectContent></Select></div><div className="col-span-2 space-y-1.5"><Label>Remarks</Label><Textarea value={form.remarks} onChange={(event) => updateField("remarks", event.target.value)} placeholder="Urgency, preferred alternative, or other notes..." rows={3} /></div></div>
    <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={submit.isPending}>{submit.isPending ? "Submitting..." : "Submit request"}</Button></DialogFooter>
  </form>;
}

function DecisionDialog({ request, role, onClose }: { request: StockRequest; role: "head_chef" | "manager"; onClose: () => void }) {
  const utils = trpc.useUtils();
  const [remarks, setRemarks] = useState("");
  const decide = trpc.stockRequests.bulkReview.useMutation({
    onSuccess: async () => { await utils.stockRequests.list.invalidate(); toast.success("Stock decision recorded"); onClose(); },
    onError: (error) => toast.error(error.message),
  });
  const submit = (approved: boolean) => {
    if (!approved && !remarks.trim()) { toast.error("Enter a reason before declining this request"); return; }
    decide.mutate({ ids: [request.id], approved, remarks: remarks.trim() || undefined });
  };
  return <div className="space-y-4"><div className="space-y-2 rounded-lg bg-muted/50 p-4 text-sm"><div className="flex justify-between gap-4"><span className="text-muted-foreground">Requested by</span><strong>{request.submittedByName ?? "Unknown staff"}</strong></div><div className="flex justify-between gap-4"><span className="text-muted-foreground">Item</span><strong>{request.itemName}</strong></div><div className="flex justify-between gap-4"><span className="text-muted-foreground">Quantity needed</span><strong>{request.quantityNeeded} {request.unit}</strong></div>{request.quantityRemaining && <div className="flex justify-between gap-4"><span className="text-muted-foreground">Remaining</span><strong>{request.quantityRemaining} {request.remainingUnit ?? request.unit}</strong></div>}{request.remarks && <p className="border-t pt-2 text-muted-foreground">{request.remarks}</p>}</div><div className="space-y-1.5"><Label>Decision note <span className="text-muted-foreground">(required when declining)</span></Label><Textarea value={remarks} onChange={(event) => setRemarks(event.target.value)} placeholder="For example: Out of stock; request again after the next delivery." rows={3} /></div><DialogFooter className="gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="destructive" onClick={() => submit(false)} disabled={decide.isPending}>Decline</Button><Button onClick={() => submit(true)} disabled={decide.isPending}>Approve</Button></DialogFooter></div>;
}

function BulkDecisionDialog({ ids, onClose }: { ids: number[]; onClose: () => void }) {
  const [remarks, setRemarks] = useState("");
  const utils = trpc.useUtils();
  const decide = trpc.stockRequests.bulkReview.useMutation({
    onSuccess: async (result) => { await utils.stockRequests.list.invalidate(); toast.success(`${result.reviewed} request${result.reviewed === 1 ? "" : "s"} decided${result.skipped ? `; ${result.skipped} skipped` : ""}`); onClose(); },
    onError: (error) => toast.error(error.message),
  });
  const submit = (approved: boolean) => {
    if (!approved && !remarks.trim()) { toast.error("Enter one common reason before declining selected requests"); return; }
    decide.mutate({ ids, approved, remarks: remarks.trim() || undefined });
  };
  return <div className="space-y-4"><p className="text-sm text-muted-foreground">Apply one decision to <strong className="text-foreground">{ids.length}</strong> selected request{ids.length === 1 ? "" : "s"}. Managers decide directly—there is no redundant Chef step.</p><div className="space-y-1.5"><Label>Common decision note <span className="text-muted-foreground">(required when declining)</span></Label><Textarea value={remarks} onChange={(event) => setRemarks(event.target.value)} placeholder="For example: Out of stock until the next delivery." rows={3} /></div><DialogFooter className="gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="destructive" onClick={() => submit(false)} disabled={decide.isPending}><XCircle className="mr-1.5 h-4 w-4" /> Decline selected</Button><Button onClick={() => submit(true)} disabled={decide.isPending}><CheckCircle className="mr-1.5 h-4 w-4" /> Approve selected</Button></DialogFooter></div>;
}

function RequestRow({ request, role, currentUserId, selected, onToggle, onReview }: { request: StockRequest; role: string; currentUserId: number; selected: boolean; onToggle: (checked: boolean) => void; onReview: () => void }) {
  const config = STATUS_CONFIG[request.status];
  const canReview = (role === "head_chef" && request.status === "pending") || (role === "manager" && ["pending", "chef_approved"].includes(request.status));
  const utils = trpc.useUtils();
  const reRequest = trpc.stockRequests.reRequest.useMutation({
    onSuccess: async () => { await utils.stockRequests.list.invalidate(); toast.success("A new pending request was created from the declined item"); },
    onError: (error) => toast.error(error.message),
  });
  const rejected = request.status === "chef_rejected" || request.status === "manager_rejected";
  const reviewerReason = request.status === "chef_rejected" ? request.chefRemarks : request.status === "manager_rejected" ? request.managerRemarks : null;
  return <TableRow className="hover:bg-muted/30"><TableCell>{canReview && <Checkbox checked={selected} onCheckedChange={(checked) => onToggle(checked === true)} aria-label={`Select ${request.itemName}`} />}</TableCell><TableCell><div><p className="font-medium">{request.itemName}</p><p className="text-xs text-muted-foreground">{new Date(request.createdAt).toLocaleDateString()}</p></div></TableCell><TableCell><div className="flex items-center gap-1.5"><UserRound className="h-3.5 w-3.5 text-muted-foreground" /><div><p className="text-sm font-medium">{request.submittedByName ?? "Unknown staff"}</p><p className="text-xs text-muted-foreground">Requester</p></div></div></TableCell><TableCell className="font-mono text-sm">{request.quantityNeeded} {request.unit}</TableCell><TableCell className="font-mono text-sm">{request.quantityRemaining ? `${request.quantityRemaining} ${request.remainingUnit ?? request.unit}` : <span className="text-muted-foreground">—</span>}</TableCell><TableCell><Badge variant="outline" className={`gap-1 ${config.className}`}>{config.icon}{config.label}</Badge></TableCell><TableCell className="max-w-[250px]"><p className="truncate text-sm text-muted-foreground">{request.remarks ?? "—"}</p>{reviewerReason && <p className="mt-1 whitespace-normal text-xs text-red-700"><strong>Reason:</strong> {reviewerReason}</p>}{request.status === "manager_approved" && request.managerReviewedByName && <p className="mt-1 text-xs text-emerald-700">Approved by {request.managerReviewedByName}</p>}</TableCell><TableCell className="text-right whitespace-nowrap">{canReview && <Button size="sm" onClick={onReview}>{role === "manager" ? "Manager decision" : "Chef review"}</Button>}{rejected && request.submittedById === currentUserId && <Button size="sm" variant="outline" onClick={() => reRequest.mutate({ id: request.id })} disabled={reRequest.isPending}><RefreshCw className="mr-1 h-3.5 w-3.5" /> Re-request</Button>}</TableCell></TableRow>;
}

export default function StockRequests() {
  const { user } = useAuth();
  const role = user?.role ?? "staff";
  const currentUserId = user?.id ?? 0;
  const [tab, setTab] = useState("all");
  const [showSubmit, setShowSubmit] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<StockRequest | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [showBulkDecision, setShowBulkDecision] = useState(false);
  const { data: allRequests = [], isLoading } = trpc.stockRequests.list.useQuery({ myOnly: false });
  const { data: myRequests = [] } = trpc.stockRequests.list.useQuery({ myOnly: true });
  const typedAll = allRequests as StockRequest[];
  const chefQueue = useMemo(() => typedAll.filter((request) => request.status === "pending"), [typedAll]);
  const managerQueue = useMemo(() => typedAll.filter((request) => request.status === "pending" || request.status === "chef_approved"), [typedAll]);
  const display = tab === "mine" ? (myRequests as StockRequest[]) : tab === "chef" ? chefQueue : tab === "manager" ? managerQueue : typedAll;
  const reviewable = display.filter((request) => (role === "head_chef" && request.status === "pending") || (role === "manager" && ["pending", "chef_approved"].includes(request.status)));
  const selectedReviewable = selectedIds.filter((id) => reviewable.some((request) => request.id === id));
  const toggle = (id: number, checked: boolean) => setSelectedIds((current) => checked ? Array.from(new Set([...current, id])) : current.filter((value) => value !== id));
  return <AppLayout><div className="space-y-6 p-4 sm:p-6"><div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><div className="flex items-center gap-2 text-primary"><ShoppingCart className="h-5 w-5" /><span className="text-sm font-semibold uppercase tracking-[0.16em]">Replenishment</span></div><h1 className="mt-1 text-2xl font-bold">Stock Requests</h1><p className="mt-1 text-sm text-muted-foreground">See who requested each item, decide requests in bulk, and let staff re-request declined stock in one click.</p></div><Button onClick={() => setShowSubmit(true)}><Plus className="mr-1.5 h-4 w-4" /> New request</Button></div>
    <Tabs value={tab} onValueChange={(value) => { setTab(value); setSelectedIds([]); }}><div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between"><TabsList className="h-auto flex-wrap justify-start"><TabsTrigger value="all">All requests</TabsTrigger><TabsTrigger value="mine">My requests</TabsTrigger>{role === "head_chef" && <TabsTrigger value="chef">Awaiting Chef {chefQueue.length > 0 && <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 py-0.5 text-xs text-white">{chefQueue.length}</span>}</TabsTrigger>}{role === "manager" && <TabsTrigger value="manager">Awaiting Manager {managerQueue.length > 0 && <span className="ml-1.5 rounded-full bg-primary px-1.5 py-0.5 text-xs text-primary-foreground">{managerQueue.length}</span>}</TabsTrigger>}</TabsList>{(role === "head_chef" || role === "manager") && selectedReviewable.length > 0 && <Button variant="outline" size="sm" onClick={() => setShowBulkDecision(true)}><ClipboardCheck className="mr-1.5 h-4 w-4" /> Bulk decide ({selectedReviewable.length})</Button>}</div>
      <TabsContent value={tab} className="mt-4"><div className="overflow-x-auto rounded-xl border border-border bg-card"><Table className="min-w-[1120px]"><TableHeader><TableRow className="bg-muted/50"><TableHead className="w-10">{(role === "head_chef" || role === "manager") && <Checkbox checked={reviewable.length > 0 && selectedReviewable.length === reviewable.length} onCheckedChange={(checked) => setSelectedIds(checked ? reviewable.map((request) => request.id) : [])} aria-label="Select reviewable requests" />}</TableHead><TableHead>Item</TableHead><TableHead>Requested by</TableHead><TableHead>Need</TableHead><TableHead>On hand</TableHead><TableHead>Status</TableHead><TableHead>Remarks / decision</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader><TableBody>{isLoading ? <TableRow><TableCell colSpan={8} className="py-12 text-center text-muted-foreground">Loading requests...</TableCell></TableRow> : display.length === 0 ? <TableRow><TableCell colSpan={8} className="py-12 text-center text-muted-foreground"><ShoppingCart className="mx-auto mb-2 h-10 w-10 opacity-30" />No requests found.</TableCell></TableRow> : display.map((request) => <RequestRow key={request.id} request={request} role={role} currentUserId={currentUserId} selected={selectedIds.includes(request.id)} onToggle={(checked) => toggle(request.id, checked)} onReview={() => setReviewTarget(request)} />)}</TableBody></Table></div></TabsContent></Tabs>
  </div><Dialog open={showSubmit} onOpenChange={setShowSubmit}><DialogContent className="max-w-lg"><DialogHeader><DialogTitle>New stock request</DialogTitle></DialogHeader><SubmitForm onClose={() => setShowSubmit(false)} /></DialogContent></Dialog><Dialog open={reviewTarget !== null} onOpenChange={(open) => !open && setReviewTarget(null)}><DialogContent className="max-w-md"><DialogHeader><DialogTitle>{role === "manager" ? "Manager stock decision" : "Head Chef stock review"}</DialogTitle></DialogHeader>{reviewTarget && <DecisionDialog request={reviewTarget} role={role as "head_chef" | "manager"} onClose={() => setReviewTarget(null)} />}</DialogContent></Dialog><Dialog open={showBulkDecision} onOpenChange={setShowBulkDecision}>{selectedReviewable.length > 0 && <DialogContent className="max-w-lg"><DialogHeader><DialogTitle>Bulk stock decision</DialogTitle></DialogHeader><BulkDecisionDialog ids={selectedReviewable} onClose={() => { setShowBulkDecision(false); setSelectedIds([]); }} /></DialogContent>}</Dialog></AppLayout>;
}
