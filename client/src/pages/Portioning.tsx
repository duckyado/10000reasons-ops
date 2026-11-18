import AppLayout from "@/components/AppLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { trpc } from "@/lib/trpc";
import { allocationUnitsFor, fromBaseAmount, toBaseAmount } from "@shared/units";
import { groupAllocationsByPack } from "@shared/portioningAllocations";
import { isLowRemainingPercent, packMatchesMenuItemSearch, summarizeDailyPortioning } from "@shared/portioningInsights";
import { summarizeWasteByItem } from "@shared/portioningWasteBreakdown";
import { buildPortioningActivityLog, filterPortioningWaste } from "@shared/portioningActivity";
import React, { useMemo, useState } from "react";
import { toast } from "sonner";
import { Plus, ChevronDown, ChevronRight, Trash2, Pencil, Package, AlertTriangle, CalendarDays, CircleAlert, History } from "lucide-react";

const STATUS_COLORS: Record<string, string> = {
  available: "bg-emerald-100 text-emerald-700 border-emerald-200",
  in_use: "bg-blue-100 text-blue-700 border-blue-200",
  depleted: "bg-gray-100 text-gray-500 border-gray-200",
};
const STATUS_LABELS: Record<string, string> = { available: "Available", in_use: "In Use", depleted: "Depleted" };
const UNITS = ["kg", "g", "lbs", "oz", "pcs", "liters", "ml"];

type Pack = {
  id: number; ingredientName: string; totalWeight: string; unit: string;
  purchaseCost: string | null; purchaseDate: string | Date | null; status: "available" | "in_use" | "depleted";
  notes: string | null; loggedById: number | null; createdAt: Date;
};
type Allocation = {
  id: number; packId: number; menuItem: string;
  weightAllocated: string; allocationUnit: string; normalizedAmount?: string | null;
  servingCount: number; notes: string | null; createdAt?: string | Date;
};
type WasteLog = { id: number; packId: number; quantity: string; unit: string; reason: string | null; recordedFor: string | Date; createdAt?: string | Date };

function PackForm({ pack, onClose, onSaved }: { pack?: Pack | null; onClose: () => void; onSaved: () => void }) {
  const toDateStr = (v: string | Date | null | undefined) => {
    if (!v) return "";
    if (v instanceof Date) return v.toISOString().split("T")[0];
    const d = new Date(v); return isNaN(d.getTime()) ? "" : d.toISOString().split("T")[0];
  };
  const [form, setForm] = useState({
    ingredientName: pack?.ingredientName ?? "",
    totalWeight: pack?.totalWeight ?? "",
    unit: pack?.unit ?? "kg",
    purchaseCost: pack?.purchaseCost ?? "",
    purchaseDate: toDateStr(pack?.purchaseDate),
    status: (pack?.status ?? "available") as "available" | "in_use" | "depleted",
    notes: pack?.notes ?? "",
  });
  const utils = trpc.useUtils();
  const create = trpc.portioning.createPack.useMutation({
    onSuccess: () => { utils.portioning.listPacks.invalidate(); onSaved(); onClose(); toast.success("Pack logged"); },
    onError: (e) => toast.error("Failed to log pack: " + e.message),
  });
  const update = trpc.portioning.updatePack.useMutation({
    onSuccess: () => { utils.portioning.listPacks.invalidate(); onSaved(); onClose(); toast.success("Pack updated"); },
    onError: (e) => toast.error("Failed to update pack: " + e.message),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.ingredientName.trim()) { toast.error("Ingredient name is required"); return; }
    if (!form.totalWeight || parseFloat(form.totalWeight) <= 0) { toast.error("Total weight must be greater than 0"); return; }
    const payload = {
        ingredientName: form.ingredientName.trim(),
        totalWeight: form.totalWeight,
        unit: form.unit,
        purchaseCost: form.purchaseCost || undefined,
        purchaseDate: form.purchaseDate || undefined,
      status: form.status,
      notes: form.notes || undefined,
    };
    if (pack) update.mutate({ id: pack.id, ...payload });
    else create.mutate(payload);
  };
  const f = (k: string, v: string) => setForm((p) => ({ ...p, [k]: v }));

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div className="col-span-2 space-y-1.5">
          <Label>Ingredient Name *</Label>
          <Input value={form.ingredientName} onChange={(e) => f("ingredientName", e.target.value)} placeholder="e.g. Ground Pork, Chicken Wings" required />
        </div>
        <div className="space-y-1.5">
          <Label>Total Weight / Quantity *</Label>
          <Input type="number" step="0.001" min="0.001" value={form.totalWeight} onChange={(e) => f("totalWeight", e.target.value)} placeholder="e.g. 6.5" required />
        </div>
        <div className="space-y-1.5">
          <Label>Unit</Label>
          <Select value={form.unit} onValueChange={(v) => f("unit", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{UNITS.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Purchase Cost (₱)</Label>
          <Input type="number" step="0.01" min="0" value={form.purchaseCost} onChange={(e) => f("purchaseCost", e.target.value)} placeholder="Optional; needed for waste cost" />
        </div>
        <div className="space-y-1.5">
          <Label>Purchase Date</Label>
          <Input type="date" value={form.purchaseDate} onChange={(e) => f("purchaseDate", e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label>Status</Label>
          <Select value={form.status} onValueChange={(v) => f("status", v as any)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="available">Available</SelectItem>
              <SelectItem value="in_use">In Use</SelectItem>
              <SelectItem value="depleted">Depleted</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="col-span-2 space-y-1.5">
          <Label>Notes</Label>
          <Input value={form.notes} onChange={(e) => f("notes", e.target.value)} placeholder="Optional notes" />
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={create.isPending || update.isPending}>
          {create.isPending || update.isPending ? "Saving..." : pack ? "Update Pack" : "Log Pack"}
        </Button>
      </DialogFooter>
    </form>
  );
}

function AllocationForm({ packId, alloc, onClose, onSaved, totalWeight, unit, existingTotal, onAllocated }: {
  packId: number; alloc?: Allocation | null; onClose: () => void; onSaved: () => void;
  totalWeight: string; unit: string; existingTotal: number; onAllocated: () => void;
}) {
  const [form, setForm] = useState({
    menuItem: alloc?.menuItem ?? "",
    weightAllocated: alloc?.weightAllocated ?? "",
    allocationUnit: alloc?.allocationUnit ?? unit,
    servingCount: alloc?.servingCount?.toString() ?? "",
    notes: alloc?.notes ?? "",
  });
  const utils = trpc.useUtils();

  // Auto set pack to in_use when allocation is added
  const updatePack = trpc.portioning.updatePack.useMutation();

  const create = trpc.portioning.createAllocation.useMutation({
    onSuccess: () => {
      utils.portioning.listAllocations.invalidate();
      // Auto-set pack status to in_use
      updatePack.mutate({ id: packId, status: "in_use" }, {
        onSuccess: () => utils.portioning.listPacks.invalidate(),
      });
      onAllocated();
      onSaved();
      onClose();
      toast.success("Allocation added — pack set to In Use");
    },
    onError: (e) => toast.error(e.message),
  });
  const update = trpc.portioning.updateAllocation.useMutation({
    onSuccess: () => { utils.portioning.listAllocations.invalidate(); onSaved(); onClose(); toast.success("Allocation updated"); },
    onError: (e) => toast.error(e.message),
  });

  const packTotalBase = toBaseAmount(totalWeight, unit);
  const existingAllocationBase = alloc ? parseFloat(alloc.normalizedAmount ?? String(toBaseAmount(alloc.weightAllocated, alloc.allocationUnit ?? unit))) : 0;
  const remainingBase = packTotalBase - existingTotal + existingAllocationBase;
  const remaining = fromBaseAmount(remainingBase, unit);
  const enteredBase = toBaseAmount(form.weightAllocated || "0", form.allocationUnit);
  const enteredInPackUnit = fromBaseAmount(enteredBase, unit);
  const availableUnits = allocationUnitsFor(unit);
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (enteredBase > remainingBase + 0.001) { toast.error(`Allocation exceeds the remaining ${remaining.toFixed(3)} ${unit} in this pack`); return; }
    const data = { menuItem: form.menuItem, weightAllocated: form.weightAllocated, allocationUnit: form.allocationUnit, servingCount: parseInt(form.servingCount) || 0, notes: form.notes || undefined };
    if (alloc) update.mutate({ id: alloc.id, ...data });
    else create.mutate({ packId, ...data });
  };
  const f = (k: string, v: string) => setForm((p) => ({ ...p, [k]: v }));
  const perServing = form.weightAllocated && form.servingCount ? (parseFloat(form.weightAllocated) / parseInt(form.servingCount)).toFixed(3) : null;

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="bg-muted/50 rounded-lg p-3 text-sm">
        <span className="text-muted-foreground">Remaining unallocated: </span>
        <span className="font-semibold text-foreground">{remaining.toFixed(3)} {unit}</span>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="col-span-2 space-y-1.5">
          <Label>Menu Item *</Label>
          <Input value={form.menuItem} onChange={(e) => f("menuItem", e.target.value)} placeholder="e.g. Lumpia, Nacho Sauce" required />
        </div>
        <div className="space-y-1.5">
          <Label>Allocation Amount *</Label>
          <Input type="number" step="0.001" value={form.weightAllocated} onChange={(e) => f("weightAllocated", e.target.value)} placeholder="0" required />
        </div>
        <div className="space-y-1.5">
          <Label>Allocation Unit</Label>
          <Select value={form.allocationUnit} onValueChange={(value) => f("allocationUnit", value)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{availableUnits.map((availableUnit) => <SelectItem key={availableUnit} value={availableUnit}>{availableUnit}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Serving Count</Label>
          <Input type="number" value={form.servingCount} onChange={(e) => f("servingCount", e.target.value)} placeholder="0" />
        </div>
        {form.weightAllocated && form.allocationUnit !== unit && (
          <div className="col-span-2 bg-muted/50 rounded-lg p-3 text-sm text-muted-foreground">
            <strong className="text-foreground">{form.weightAllocated} {form.allocationUnit}</strong> = <strong className="text-foreground">{enteredInPackUnit.toFixed(3)} {unit}</strong> from this pack.
          </div>
        )}
        {perServing && (
          <div className="col-span-2 bg-primary/5 border border-primary/20 rounded-lg p-3 text-sm">
            <span className="text-muted-foreground">Per serving: </span>
            <span className="font-semibold text-primary">{perServing} {form.allocationUnit}</span>
          </div>
        )}
        <div className="col-span-2 space-y-1.5">
          <Label>Notes</Label>
          <Input value={form.notes} onChange={(e) => f("notes", e.target.value)} placeholder="Optional" />
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={create.isPending || update.isPending}>
          {create.isPending || update.isPending ? "Saving..." : alloc ? "Update" : "Add Allocation"}
        </Button>
      </DialogFooter>
    </form>
  );
}

function WasteForm({ pack, onClose }: { pack: Pack; onClose: () => void }) {
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState(pack.unit);
  const [reason, setReason] = useState("");
  const [recordedFor, setRecordedFor] = useState(() => new Date().toISOString().slice(0, 10));
  const utils = trpc.useUtils();
  const recordWaste = trpc.portioning.recordWaste.useMutation({
    onSuccess: () => {
      utils.portioning.listWasteLogs.invalidate();
      utils.portioning.dailySummary.invalidate();
      utils.portioning.listPacks.invalidate();
      onClose();
      toast.success("Waste recorded and pack balance updated");
    },
    onError: (error) => toast.error(error.message),
  });
  const units = allocationUnitsFor(pack.unit);

  return (
    <form className="space-y-4" onSubmit={(event) => {
      event.preventDefault();
      if (!quantity || Number(quantity) <= 0) { toast.error("Enter a waste quantity greater than zero."); return; }
      recordWaste.mutate({ packId: pack.id, quantity, unit, reason: reason || undefined, recordedFor });
    }}>
      <p className="text-sm text-muted-foreground">Record unusable trim, spoilage, or preparation loss for <strong className="text-foreground">{pack.ingredientName}</strong>.</p>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5"><Label>Waste quantity *</Label><Input type="number" min="0.001" step="0.001" value={quantity} onChange={(event) => setQuantity(event.target.value)} required /></div>
        <div className="space-y-1.5"><Label>Unit</Label><Select value={unit} onValueChange={setUnit}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{units.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div>
        <div className="col-span-2 space-y-1.5"><Label>Report date</Label><Input type="date" value={recordedFor} onChange={(event) => setRecordedFor(event.target.value)} required /></div>
        <div className="col-span-2 space-y-1.5"><Label>Reason</Label><Input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Spoilage, preparation trim, damaged pack" /></div>
      </div>
      <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={recordWaste.isPending}>{recordWaste.isPending ? "Saving..." : "Record Waste"}</Button></DialogFooter>
    </form>
  );
}

function PackRow({ pack, allocations }: { pack: Pack; allocations: Allocation[] }) {
  const [expanded, setExpanded] = useState(false);
  const [showAllocForm, setShowAllocForm] = useState(false);
  const [editAlloc, setEditAlloc] = useState<Allocation | null>(null);
  const [showDepletionPrompt, setShowDepletionPrompt] = useState(false);
  const [showWasteForm, setShowWasteForm] = useState(false);
  const utils = trpc.useUtils();
  const deleteAlloc = trpc.portioning.deleteAllocation.useMutation({
    onSuccess: () => { utils.portioning.listAllocations.invalidate(); toast.success("Allocation removed"); },
  });
  const updatePack = trpc.portioning.updatePack.useMutation({
    onSuccess: () => { utils.portioning.listPacks.invalidate(); setShowDepletionPrompt(false); },
  });

  const packTotalBase = toBaseAmount(pack.totalWeight, pack.unit);
  const totalAllocatedBase = allocations.reduce((sum, allocation) => sum + parseFloat(allocation.normalizedAmount ?? String(toBaseAmount(allocation.weightAllocated, allocation.allocationUnit ?? pack.unit))), 0);
  const totalAllocated = fromBaseAmount(totalAllocatedBase, pack.unit);
  const totalServings = allocations.reduce((s, a) => s + a.servingCount, 0);
  const remaining = fromBaseAmount(packTotalBase - totalAllocatedBase, pack.unit);
  const remainingBase = packTotalBase - totalAllocatedBase;
  const pct = packTotalBase > 0 ? (totalAllocatedBase / packTotalBase) * 100 : 0;
  const lowRemaining = isLowRemainingPercent(remainingBase, packTotalBase);

  // Check if remaining hits 0 after allocation is added
  const handleAllocated = () => {
    utils.portioning.listAllocations.invalidate();
  };

  // After allocations load, check if remaining is 0 and pack is in_use → prompt depletion
  const checkDepletion = () => {
    if (pack.status === "in_use" && remaining <= 0 && allocations.length > 0) {
      setShowDepletionPrompt(true);
    }
  };

  return (
    <>
      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="flex items-center gap-4 p-4 cursor-pointer hover:bg-muted/30 transition-colors" onClick={() => setExpanded(!expanded)}>
          <button type="button" className="text-muted-foreground shrink-0">
            {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-foreground">{pack.ingredientName}</span>
              <Badge className={STATUS_COLORS[pack.status]}>{STATUS_LABELS[pack.status]}</Badge>
              {remaining <= 0 && pack.status === "in_use" && (
                <Badge className="bg-orange-100 text-orange-700 border-orange-200 gap-1 cursor-pointer" onClick={(e) => { e.stopPropagation(); setShowDepletionPrompt(true); }}>
                  <AlertTriangle className="w-3 h-3" />Fully Allocated — Confirm Depletion?
                </Badge>
              )}
              {lowRemaining && <Badge className="bg-amber-100 text-amber-800 border-amber-300 gap-1"><CircleAlert className="w-3 h-3" />Low remaining: {(100 - pct).toFixed(0)}%</Badge>}
            </div>
            <p className="text-sm text-muted-foreground mt-0.5">
              {pack.totalWeight} {pack.unit}
              {pack.purchaseDate && ` · Purchased ${new Date(pack.purchaseDate).toLocaleDateString()}`}
            </p>
            {allocations.length > 0 && <p className="text-xs text-primary mt-1 truncate" title={allocations.map((allocation) => allocation.menuItem).join(", ")}>Allocated to: {allocations.map((allocation) => allocation.menuItem).join(", ")}</p>}
          </div>
          <div className="text-right shrink-0 hidden sm:block">
            <p className="text-sm font-medium text-foreground">{remaining.toFixed(3)} {pack.unit} remaining</p>
            <p className="text-xs text-muted-foreground">{totalServings} total servings</p>
          </div>
        </div>

        <div className="px-4 pb-3">
          <div className="h-1.5 bg-muted rounded-full overflow-hidden">
            <div className="h-full bg-primary rounded-full transition-all" style={{ width: `${Math.min(pct, 100)}%` }} />
          </div>
          <div className="flex justify-between text-xs text-muted-foreground mt-1">
            <span>{totalAllocated.toFixed(3)} {pack.unit} allocated</span>
            <span>{pct.toFixed(0)}%</span>
          </div>
        </div>

        {expanded && (
          <div className="border-t border-border bg-muted/20 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-medium text-foreground">Allocations</h4>
              <div className="flex gap-2">
                {pack.status !== "depleted" && <Button size="sm" variant="outline" className="text-amber-800 border-amber-300" onClick={() => setShowWasteForm(true)}>Record Waste</Button>}
                {pack.status === "in_use" && (
                  <Button size="sm" variant="outline" className="text-gray-600 gap-1" onClick={() => { if (confirm("Mark this pack as Depleted?")) updatePack.mutate({ id: pack.id, status: "depleted" }); }}>
                    Mark Depleted
                  </Button>
                )}
                {pack.status !== "depleted" && (
                  <Button size="sm" variant="outline" onClick={() => { setEditAlloc(null); setShowAllocForm(true); }}>
                    <Plus className="w-3.5 h-3.5 mr-1" /> Add Allocation
                  </Button>
                )}
              </div>
            </div>
            {allocations.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">No allocations yet. Add one to track portions.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Menu Item</TableHead><TableHead>Weight</TableHead>
                    <TableHead>Servings</TableHead><TableHead>Per Serving</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {allocations.map((a) => {
                    const allocationUnit = a.allocationUnit ?? pack.unit;
                    const perServing = a.servingCount > 0 ? (parseFloat(a.weightAllocated) / a.servingCount).toFixed(3) : "—";
                    return (
                      <TableRow key={a.id}>
                        <TableCell className="font-medium">{a.menuItem}</TableCell>
                        <TableCell className="font-mono text-sm">{a.weightAllocated} {allocationUnit}</TableCell>
                        <TableCell>{a.servingCount}</TableCell>
                        <TableCell className="font-mono text-sm text-primary">{perServing !== "—" ? `${perServing} ${allocationUnit}` : "—"}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => { setEditAlloc(a as Allocation); setShowAllocForm(true); }}>
                              <Pencil className="w-3 h-3" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive" onClick={() => { if (confirm("Remove this allocation?")) deleteAlloc.mutate({ id: a.id }); }}>
                              <Trash2 className="w-3 h-3" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </div>
        )}
      </div>

      {/* Allocation dialog */}
      <Dialog open={showAllocForm} onOpenChange={(o) => { if (!o) { setShowAllocForm(false); setEditAlloc(null); } }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editAlloc ? "Edit Allocation" : "Add Allocation"}</DialogTitle></DialogHeader>
          <AllocationForm
            packId={pack.id} alloc={editAlloc}
            onClose={() => { setShowAllocForm(false); setEditAlloc(null); }}
            onSaved={() => utils.portioning.listAllocations.invalidate()}
            totalWeight={pack.totalWeight} unit={pack.unit}
            existingTotal={totalAllocatedBase}
            onAllocated={() => { handleAllocated(); setTimeout(checkDepletion, 800); }}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={showWasteForm} onOpenChange={setShowWasteForm}>
        <DialogContent className="max-w-md"><DialogHeader><DialogTitle>Record Portioning Waste</DialogTitle></DialogHeader><WasteForm pack={pack} onClose={() => setShowWasteForm(false)} /></DialogContent>
      </Dialog>

      {/* Depletion confirmation dialog */}
      <Dialog open={showDepletionPrompt} onOpenChange={setShowDepletionPrompt}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-orange-700">
              <AlertTriangle className="w-5 h-5" />Pack Fully Allocated
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-sm text-foreground">
              <strong>{pack.ingredientName}</strong> has been fully allocated ({pack.totalWeight} {pack.unit}).
            </p>
            <p className="text-sm text-muted-foreground">
              Is this pack depleted? If yes, mark it as Depleted. If there is still physical stock remaining, keep it as In Use.
            </p>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setShowDepletionPrompt(false)}>Keep as In Use</Button>
            <Button className="bg-gray-600 hover:bg-gray-700 text-white" onClick={() => updatePack.mutate({ id: pack.id, status: "depleted" })} disabled={updatePack.isPending}>
              {updatePack.isPending ? "Saving..." : "Mark as Depleted"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default function Portioning() {
  const [showPackForm, setShowPackForm] = useState(false);
  const [editPack, setEditPack] = useState<Pack | null>(null);
  const [activeSection, setActiveSection] = useState<"work" | "insights" | "history">("work");
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [summaryDate, setSummaryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [activityFrom, setActivityFrom] = useState("");
  const [activityTo, setActivityTo] = useState("");

  const { data: packs = [], isLoading } = trpc.portioning.listPacks.useQuery();
  const { data: allAllocations = [] } = trpc.portioning.listAllocations.useQuery();
  const { data: wasteLogs = [] } = trpc.portioning.listWasteLogs.useQuery();
  const { data: dailySummary } = trpc.portioning.dailySummary.useQuery({ date: summaryDate });
  const utils = trpc.useUtils();
  const allocationsByPack = useMemo(() => groupAllocationsByPack(allAllocations as Allocation[]), [allAllocations]);
  const dailyMetrics = useMemo(() => summarizeDailyPortioning((dailySummary?.allocations ?? []) as Allocation[], (dailySummary?.wasteLogs ?? []) as WasteLog[]), [dailySummary]);
  const activityRange = useMemo(() => ({ from: activityFrom || undefined, to: activityTo || undefined }), [activityFrom, activityTo]);
  const portioningHistory = useMemo(() => buildPortioningActivityLog({ allocations: allAllocations as Allocation[], wasteLogs: wasteLogs as WasteLog[], packs: packs as Pack[], range: activityRange }), [allAllocations, wasteLogs, packs, activityRange]);
  const filteredWasteLogs = useMemo(() => filterPortioningWaste(wasteLogs as WasteLog[], activityRange), [wasteLogs, activityRange]);
  const wasteByItem = useMemo(() => summarizeWasteByItem(filteredWasteLogs, packs as Pack[]), [filteredWasteLogs, packs]);
  const deletePack = trpc.portioning.deletePack.useMutation({
    onSuccess: () => { utils.portioning.listPacks.invalidate(); toast.success("Pack deleted"); },
    onError: (e) => toast.error(e.message),
  });

  const filtered = (packs as Pack[]).filter((p) => {
    const matchStatus = statusFilter === "all" || p.status === statusFilter;
    const matchSearch = packMatchesMenuItemSearch(p.ingredientName, allocationsByPack.get(p.id) ?? [], search);
    return matchStatus && matchSearch;
  });

  const counts = {
    available: (packs as Pack[]).filter((p) => p.status === "available").length,
    in_use: (packs as Pack[]).filter((p) => p.status === "in_use").length,
    depleted: (packs as Pack[]).filter((p) => p.status === "depleted").length,
  };
  const lowRemainingCount = (packs as Pack[]).filter((pack) => {
    const packTotalBase = toBaseAmount(pack.totalWeight, pack.unit);
    const totalAllocatedBase = (allocationsByPack.get(pack.id) ?? []).reduce((sum, allocation) => sum + parseFloat(allocation.normalizedAmount ?? String(toBaseAmount(allocation.weightAllocated, allocation.allocationUnit ?? pack.unit))), 0);
    return isLowRemainingPercent(Math.max(0, packTotalBase - totalAllocatedBase), packTotalBase);
  }).length;

  return (
    <AppLayout>
      <div className="p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              <Package className="w-6 h-6 text-primary" />Portioning
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">Log today’s pack work first, then review waste and history when needed.</p>
          </div>
          <Button size="sm" onClick={() => { setEditPack(null); setShowPackForm(true); }} className="gap-1.5 shrink-0">
            <Plus className="w-4 h-4" />Log New Pack
          </Button>
        </div>

        <nav className="grid grid-cols-3 border border-border rounded-xl overflow-hidden" aria-label="Portioning sections">
          {[
            { id: "work" as const, label: "Daily Work", detail: "Packs, allocations, and waste" },
            { id: "insights" as const, label: "Insights", detail: "Daily totals and wastage cost" },
            { id: "history" as const, label: "History", detail: "Allocation and waste records" },
          ].map((section) => (
            <button key={section.id} type="button" onClick={() => setActiveSection(section.id)} className={`text-left px-4 py-3 border-r last:border-r-0 border-border ${activeSection === section.id ? "bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-muted/50"}`}>
              <span className="block text-sm font-semibold">{section.label}</span>
              <span className={`block text-xs mt-0.5 ${activeSection === section.id ? "text-primary-foreground/80" : "text-muted-foreground"}`}>{section.detail}</span>
            </button>
          ))}
        </nav>

        {activeSection === "work" && <section className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: "Available", count: counts.available, color: "text-emerald-700 bg-emerald-50 border-emerald-200" },
              { label: "In Use", count: counts.in_use, color: "text-blue-700 bg-blue-50 border-blue-200" },
              { label: "Low Remaining", count: lowRemainingCount, color: "text-amber-800 bg-amber-50 border-amber-200" },
              { label: "Depleted", count: counts.depleted, color: "text-gray-600 bg-gray-50 border-gray-200" },
            ].map((summary) => <div key={summary.label} className={`border rounded-xl p-3 ${summary.color}`}><p className="text-2xl font-bold">{summary.count}</p><p className="text-xs font-medium mt-0.5">{summary.label}</p></div>)}
          </div>
          <section className="bg-card border border-border rounded-xl p-4 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div><h2 className="font-semibold text-foreground">Active packs</h2><p className="text-sm text-muted-foreground mt-0.5">Search a pack, add an allocation, or record waste from the ingredient you are using now.</p></div>
              <div className="flex gap-2 flex-wrap"><Input placeholder="Search ingredient or menu item..." value={search} onChange={(event) => setSearch(event.target.value)} className="w-64" /><Select value={statusFilter} onValueChange={setStatusFilter}><SelectTrigger className="w-36"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All Status</SelectItem><SelectItem value="available">Available</SelectItem><SelectItem value="in_use">In Use</SelectItem><SelectItem value="depleted">Depleted</SelectItem></SelectContent></Select></div>
            </div>
            {isLoading ? <div className="text-center py-12 text-muted-foreground">Loading packs...</div> : filtered.length === 0 ? <div className="rounded-lg bg-muted/40 px-5 py-10 text-center text-muted-foreground"><Package className="w-10 h-10 mx-auto mb-3 opacity-30" /><p className="font-medium text-foreground">No packs match this view</p><p className="text-sm mt-1">Change the filters or log a new pack to start portioning work.</p></div> : <div className="space-y-3">{filtered.map((pack) => <div key={pack.id} className="relative group"><PackRow pack={pack} allocations={allocationsByPack.get(pack.id) ?? []} /><div className="absolute top-3 right-3 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity"><Button variant="ghost" size="icon" className="h-7 w-7 bg-background/80" onClick={() => { setEditPack(pack); setShowPackForm(true); }}><Pencil className="w-3 h-3" /></Button><Button variant="ghost" size="icon" className="h-7 w-7 bg-background/80 text-destructive hover:text-destructive" onClick={() => { if (confirm(`Delete pack "${pack.ingredientName}"? This will also remove all its allocations.`)) deletePack.mutate({ id: pack.id }); }}><Trash2 className="w-3 h-3" /></Button></div></div>)}</div>}
          </section>
        </section>}

        {activeSection === "insights" && <section className="space-y-4">
          <section className="bg-card border border-border rounded-xl p-4 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3"><div><h2 className="font-semibold text-foreground flex items-center gap-2"><CalendarDays className="w-4 h-4 text-primary" />Daily snapshot</h2><p className="text-sm text-muted-foreground mt-0.5">Allocation activity and recorded preparation loss for one selected day.</p></div><Input aria-label="Summary date" type="date" value={summaryDate} onChange={(event) => setSummaryDate(event.target.value)} className="w-44" /></div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3"><div className="rounded-lg bg-primary/5 p-3"><p className="text-xl font-bold text-primary">{dailyMetrics.allocationEntries}</p><p className="text-xs text-muted-foreground">Allocations logged</p></div><div className="rounded-lg bg-blue-50 p-3"><p className="text-xl font-bold text-blue-700">{dailyMetrics.menuItemsPortioned}</p><p className="text-xs text-muted-foreground">Menu items portioned</p></div><div className="rounded-lg bg-emerald-50 p-3"><p className="text-xl font-bold text-emerald-700">{dailyMetrics.servingsPlanned}</p><p className="text-xs text-muted-foreground">Servings planned</p></div><div className="rounded-lg bg-amber-50 p-3"><p className="text-xl font-bold text-amber-800">{dailyMetrics.wasteEntries}</p><p className="text-xs text-muted-foreground">Waste records{Object.keys(dailyMetrics.wasteByUnit).length ? ` · ${Object.entries(dailyMetrics.wasteByUnit).map(([unit, amount]) => `${amount} ${unit}`).join(", ")}` : ""}</p></div></div>
          </section>
          <section className="bg-card border border-border rounded-xl p-4 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3"><div><h2 className="font-semibold text-foreground flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-700" />Wastage by Ingredient</h2><p className="text-sm text-muted-foreground mt-0.5">Use this view to compare preparation trim, spoilage, and estimated cost for the selected period.</p></div><div className="flex flex-wrap gap-2"><Input aria-label="Insights from date" type="date" value={activityFrom} onChange={(event) => setActivityFrom(event.target.value)} className="w-40" /><Input aria-label="Insights to date" type="date" value={activityTo} onChange={(event) => setActivityTo(event.target.value)} className="w-40" /><Button variant="outline" size="sm" onClick={() => { setActivityFrom(""); setActivityTo(""); }}>All time</Button></div></div>
            {wasteByItem.length === 0 ? <p className="text-sm text-muted-foreground rounded-lg bg-muted/40 px-3 py-5">No wastage records match this period. Record trim or spoilage from Daily Work when it occurs.</p> : <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{wasteByItem.map((item) => <div key={`${item.itemName}-${item.unit}`} className="rounded-lg border border-amber-200 bg-amber-50/30 p-3"><div className="flex justify-between gap-3"><p className="font-medium">{item.itemName}</p><Badge className="bg-amber-100 text-amber-800 border-amber-300">{item.totalQuantity} {item.unit}</Badge></div><div className="mt-2 rounded-md bg-background/70 px-2.5 py-2"><p className="text-xs text-muted-foreground">Estimated waste cost</p><p className="font-semibold text-foreground">{item.estimatedCost === null ? "Cost unavailable" : `₱${item.estimatedCost.toFixed(2)}`}</p>{item.uncostedEntries > 0 && <p className="text-[11px] text-muted-foreground mt-0.5">{item.estimatedCost === null ? "Add this pack’s purchase cost to value waste." : `${item.uncostedEntries} record${item.uncostedEntries === 1 ? "" : "s"} excluded—pack cost missing.`}</p>}</div><p className="text-xs text-muted-foreground mt-2">{item.entries} waste record{item.entries === 1 ? "" : "s"}</p><div className="mt-3 space-y-1.5">{item.reasons.map((reason) => <div key={reason.reason} className="flex justify-between gap-3 text-xs"><span className="text-foreground break-words">{reason.reason}</span><span className="text-muted-foreground shrink-0">{reason.quantity} {item.unit}</span></div>)}</div></div>)}</div>}
          </section>
        </section>}

        {activeSection === "history" && <section className="bg-card border border-border rounded-xl p-4 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3"><div className="flex items-center gap-2"><History className="w-4 h-4 text-primary" /><div><h2 className="font-semibold text-foreground">Portioning Activity Log</h2><p className="text-sm text-muted-foreground">Allocation and waste records live here, separate from Inventory activity.</p></div></div><div className="flex flex-wrap gap-2"><Input aria-label="Activity from date" type="date" value={activityFrom} onChange={(event) => setActivityFrom(event.target.value)} className="w-40" /><Input aria-label="Activity to date" type="date" value={activityTo} onChange={(event) => setActivityTo(event.target.value)} className="w-40" /><Button variant="outline" size="sm" onClick={() => { setActivityFrom(""); setActivityTo(""); }}>All time</Button></div></div>
          {portioningHistory.length === 0 ? <p className="text-sm text-muted-foreground rounded-lg bg-muted/40 px-3 py-8 text-center">No allocation or waste records match this period.</p> : <div className="divide-y divide-border max-h-[560px] overflow-y-auto pr-1">{portioningHistory.map((entry) => <div key={entry.id} className="flex flex-col sm:flex-row sm:items-center gap-2 py-3"><Badge className={entry.type === "Waste" ? "w-fit bg-amber-100 text-amber-800 border-amber-300" : "w-fit bg-primary/10 text-primary border-primary/20"}>{entry.type}</Badge><div className="flex-1 min-w-0"><p className="font-medium text-sm break-words">{entry.title}</p><p className="text-xs text-muted-foreground break-words">{entry.detail}{entry.note ? ` · ${entry.note}` : ""}</p></div><p className="text-xs text-muted-foreground shrink-0">{entry.at.toLocaleString()}</p></div>)}</div>}
        </section>}
      </div>

      <Dialog open={showPackForm} onOpenChange={(o) => { if (!o) { setShowPackForm(false); setEditPack(null); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{editPack ? "Edit Pack" : "Log New Pack"}</DialogTitle></DialogHeader>
          <PackForm pack={editPack} onClose={() => { setShowPackForm(false); setEditPack(null); }} onSaved={() => utils.portioning.listPacks.invalidate()} />
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}
