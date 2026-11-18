import AppLayout from "@/components/AppLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { downloadCsv } from "@/lib/downloadCsv";
import { useAuth } from "@/_core/hooks/useAuth";
import React, { useState, useRef, useMemo, useEffect } from "react";
import { toast } from "sonner";
import { isVisibleInCountCategory } from "@shared/inventoryCategory";
import { filterReconcileRows, RECONCILE_FILTER_LABELS, type ReconcileStatusFilter } from "@shared/reconcileStatusFilter";
import { Plus, Search, Download, Upload, AlertTriangle, Pencil, Trash2, RefreshCw, Zap, History, CheckCircle2, Save, RotateCcw, Play, ListChecks, LockKeyhole, UnlockKeyhole } from "lucide-react";
import * as XLSX from "xlsx";

const CATEGORIES = ["Kitchen", "Barista", "Both", "Utility", "Equipment"];
const UNITS = ["g", "kg", "ml", "liters", "pcs", "inches", "boxes", "rolls"];

const ENCODER_COLORS = ["bg-primary text-primary-foreground","bg-emerald-500 text-white","bg-blue-500 text-white","bg-purple-500 text-white","bg-pink-500 text-white","bg-orange-500 text-white","bg-teal-500 text-white","bg-rose-500 text-white"];
function encoderColor(name: string) { let h=0; for(let i=0;i<name.length;i++) h=name.charCodeAt(i)+((h<<5)-h); return ENCODER_COLORS[Math.abs(h)%ENCODER_COLORS.length]; }
function initials(name: string) { return name.split(" ").map((w)=>w[0]).join("").toUpperCase().slice(0,2); }

type InventoryItem = {
  id: number; name: string; quantity: string; unit: string;
  category: string | null; expiryDate: string | Date | null;
  lowStockThreshold: string | null; notes: string | null;
  count3f?: string | null; count5f?: string | null;
  lastEncodedById?: number | null; lastCountedAt?: Date | null;
  createdAt: Date;
};

type ReconcileRow = {
  itemName: string;
  utakQty: string | null; utakUnit: string | null;
  siteQty: string | null; siteUnit: string | null;
  qtyDiff: string | null; pctDiff: string | null;
  status: "match" | "discrepancy" | "missing_site" | "missing_utak" | "unit_mismatch" | "needs_review";
  correctedUnit?: string;
  matchNote?: string;
};

function toNum(v: string | null | undefined) { const n = parseFloat(v ?? ""); return isNaN(n) ? null : n; }

function exportToCSV(items: Array<Pick<InventoryItem, "name" | "count3f" | "count5f" | "quantity" | "unit" | "category" | "expiryDate" | "lowStockThreshold" | "notes">>, filename = `inventory_${new Date().toISOString().split("T")[0]}.csv`) {
  const headers = ["Name","3F Count","5F Count","Total","Unit","Category","Expiry Date","Low Stock Threshold","Notes"];
  const rows = items.map((i) => [i.name, i.count3f??"0", i.count5f??"0", i.quantity, i.unit, i.category??"", i.expiryDate ? new Date(i.expiryDate).toLocaleDateString() : "", i.lowStockThreshold??"", i.notes??""]);
  downloadCsv([headers, ...rows], filename);
}

function toDateStr(v: string | Date | null | undefined) {
  if (!v) return ""; const d = v instanceof Date ? v : new Date(v); return isNaN(d.getTime()) ? "" : d.toISOString().split("T")[0];
}

function ItemForm({ item, onClose, onSaved }: { item?: InventoryItem | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    name: item?.name ?? "", category: item?.category ?? "Kitchen", unit: item?.unit ?? "pcs",
    count3f: item?.count3f ?? "0", count5f: item?.count5f ?? "0",
    lowStockThreshold: item?.lowStockThreshold ?? "0",
    expiryDate: toDateStr(item?.expiryDate), notes: item?.notes ?? "", editReason: "",
  });
  const f = (k: string, v: string) => setForm((p) => ({ ...p, [k]: v }));
  const total = (parseFloat(form.count3f || "0") + parseFloat(form.count5f || "0")).toFixed(3);
  const utils = trpc.useUtils();

  const create = trpc.inventory.createWithAudit.useMutation({ onSuccess: () => { toast.success("Item added"); utils.inventory.list.invalidate(); utils.audit.list.invalidate(); onSaved(); onClose(); }, onError: (e) => toast.error(e.message) });
  const update = trpc.inventory.updateWithAudit.useMutation({ onSuccess: () => { toast.success("Item updated"); utils.inventory.list.invalidate(); utils.audit.list.invalidate(); onSaved(); onClose(); }, onError: (e) => toast.error(e.message) });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const payload = { ...form, quantity: total, count3f: form.count3f, count5f: form.count5f, expiryDate: form.expiryDate || undefined };
    if (item) update.mutate({ id: item.id, ...payload });
    else create.mutate(payload);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 py-2">
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Item Name</Label>
        <Input value={form.name} onChange={(e) => f("name", e.target.value)} required placeholder="e.g. Coffee Beans" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Category</Label>
          <Select value={form.category} onValueChange={(v) => f("category", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Unit</Label>
          <Select value={form.unit} onValueChange={(v) => f("unit", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{UNITS.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">3F Count</Label>
          <Input type="number" step="0.001" min="0" value={form.count3f} onChange={(e) => f("count3f", e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">5F Count</Label>
          <Input type="number" step="0.001" min="0" value={form.count5f} onChange={(e) => f("count5f", e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Total (Auto)</Label>
          <Input value={parseFloat(total).toString()} readOnly className="bg-muted/60 text-muted-foreground cursor-not-allowed" />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Low Stock Threshold</Label>
        <Input type="number" step="0.001" min="0" value={form.lowStockThreshold} onChange={(e) => f("lowStockThreshold", e.target.value)} placeholder="0" />
      </div>
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Expiry Date (Optional)</Label>
        <Input type="date" value={form.expiryDate} onChange={(e) => f("expiryDate", e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Remarks</Label>
        <Textarea value={form.notes} onChange={(e) => f("notes", e.target.value)} placeholder="Supplier, notes..." rows={2} />
      </div>
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{item ? "Reason for Change" : "Opening Note"} <span className="normal-case font-normal">(optional)</span></Label>
        <Textarea value={form.editReason} onChange={(e) => f("editReason", e.target.value)} placeholder={item ? "Example: Recounted after shift handoff" : "Example: Opening stock entry"} rows={2} />
      </div>
      <Button type="submit" className="w-full" disabled={create.isPending || update.isPending}>
        {item ? "Save Changes" : "Add Item"}
      </Button>
    </form>
  );
}

// ── Normalize Utak unit strings to site unit format ──────────────────────────
function normalizeUnit(raw: string): string {
  const u = raw.trim().toLowerCase();
  if (["grams","gram","g","gr"].includes(u)) return "g";
  if (["kilograms","kilogram","kg","kilo"].includes(u)) return "kg";
  if (["ml","milliliter","milliliters","millilitre"].includes(u)) return "ml";
  if (["l","liter","liters","litre","litres"].includes(u)) return "liters";
  if (["pcs","pc","piece","pieces","units","unit"].includes(u)) return "pcs";
  if (["boxes","box","bx"].includes(u)) return "boxes";
  if (["rolls","roll"].includes(u)) return "rolls";
  if (["inches","inch","in"].includes(u)) return "inches";
  return raw.trim();
}

export function InventoryWorkspace({ initialReconcileRows, initialActiveTab = "inventory" }: { initialReconcileRows?: ReconcileRow[]; initialActiveTab?: string } = {}) {
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [showForm, setShowForm] = useState(false);
  const [editItem, setEditItem] = useState<InventoryItem | null>(null);
  const [reconcileRows, setReconcileRows] = useState<ReconcileRow[]>(initialReconcileRows ?? []);
  const [reconcileSessionLabel, setReconcileSessionLabel] = useState("");
  const [reconcileStatusFilter, setReconcileStatusFilter] = useState<ReconcileStatusFilter>("all");
  const [activeTab, setActiveTab] = useState(initialActiveTab);
  const [unitCorrections, setUnitCorrections] = useState<Record<number, string>>({});
  const [showResetDialog, setShowResetDialog] = useState(false);
  const [resetError, setResetError] = useState("");
  const resetRequestId = useRef<string | null>(null);

  // Quick Count state
  const [quickCounts, setQuickCounts] = useState<Record<number, { count3f: string; count5f: string }>>({});
  const [hasUnsaved, setHasUnsaved] = useState(false);
  const [sessionLabel, setSessionLabel] = useState("");
  const [quickCategoryFilter, setQuickCategoryFilter] = useState("all");

  const { data: items = [], isLoading, error: inventoryLoadError, refetch } = trpc.inventory.list.useQuery();
  const { data: countHistory = [] } = trpc.inventory.getCountHistory.useQuery({ limit: 200 });
  const { data: countSession, isLoading: isCountSessionLoading } = trpc.inventory.getCurrentCountSession.useQuery();
  const { data: reconciliationLock } = trpc.inventory.getReconciliationLock.useQuery();
  const { data: latestResetSnapshot } = trpc.inventory.getLatestResetSnapshot.useQuery(undefined, { enabled: user?.role === "manager" });
  const utils = trpc.useUtils();
  const inventoryIsLocked = !!reconciliationLock?.isLocked;
  const canUnlockAfterUtak = !!reconciliationLock?.canUnlock;

  const deleteItem = trpc.inventory.deleteWithAudit.useMutation({
    onSuccess: () => { utils.inventory.list.invalidate(); utils.audit.list.invalidate(); toast.success("Item deleted"); },
    onError: (e) => toast.error(e.message),
  });
  const setReconciliationLock = trpc.inventory.setReconciliationLock.useMutation({
    onSuccess: (_, variables) => { utils.inventory.getReconciliationLock.invalidate(); utils.audit.list.invalidate(); toast.success(variables.locked ? "All inventory edits are locked for Utak reconciliation." : "All inventory edits are unlocked."); },
    onError: (error) => toast.error(error.message),
  });

  const quickCountSave = trpc.inventory.quickCountSave.useMutation({
    onSuccess: (r) => { utils.inventory.list.invalidate(); utils.inventory.getCountHistory.invalidate(); utils.inventory.getCurrentCountSession.invalidate(); setHasUnsaved(false); setQuickCounts({}); toast.success(`${r.saved} item${r.saved === 1 ? "" : "s"} saved. Use Done only after the count is checked.`); },
    onError: (e) => toast.error(e.message),
  });

  const startCountSession = trpc.inventory.startCountSession.useMutation({
    onSuccess: (result) => { utils.inventory.getCurrentCountSession.invalidate(); toast.success(result.created ? "Shared count session started" : "A count session is already active"); },
    onError: (e) => toast.error(e.message),
  });
  const completeCountSession = trpc.inventory.completeCountSession.useMutation({
    onSuccess: () => { utils.inventory.getCurrentCountSession.invalidate(); toast.success("Inventory count completed and recorded"); },
    onError: (e) => toast.error(e.message),
  });
  const completeCountItem = trpc.inventory.completeCountItem.useMutation({
    onSuccess: () => { utils.inventory.list.invalidate(); utils.inventory.getCountHistory.invalidate(); utils.inventory.getCurrentCountSession.invalidate(); toast.success("Item marked Done for the shared count."); },
    onError: (e) => toast.error(e.message),
  });

  const saveReconcile = trpc.reconcile.saveSession.useMutation({
    onSuccess: () => toast.success("Reconcile session saved for traceability"),
    onError: (e) => toast.error("Could not save reconcile: " + e.message),
  });

  const resetCounts = trpc.inventory.resetAllCounts.useMutation({
    onSuccess: (r) => {
      utils.inventory.list.invalidate();
      utils.audit.list.invalidate();
      utils.inventory.getCurrentCountSession.invalidate();
      utils.inventory.getLatestResetSnapshot.invalidate();
      setQuickCounts({});
      setHasUnsaved(false);
      setResetError("");
      setShowResetDialog(false);
      resetRequestId.current = null;
      try { sessionStorage.removeItem(`inventory-reset-pending-${user?.id}`); } catch { /* Some private browsers disable storage. */ }
      toast.success(r.alreadyCompleted
        ? `The earlier reset already completed (${r.count} items). It was not repeated; newer counts were left unchanged. Your backup is available.`
        : `${r.count} items reset to 0. Your pre-reset backup and count history are saved. Use Download reset backup if you want a CSV copy.`);
    },
    onError: (e) => {
      const message = e.data?.code
        ? e.message
        : "Connection interrupted. The reset may have completed. Retry safely with the same request, or refresh to check counts; do not start a separate reset.";
      setResetError(message);
      utils.inventory.list.invalidate();
      utils.inventory.getLatestResetSnapshot.invalidate();
      toast.error(message);
    },
    retry: false,
  });
  const downloadResetBackup = trpc.inventory.downloadResetSnapshot.useMutation({
    onSuccess: (snapshot) => {
      exportToCSV(snapshot.items, `inventory_before_reset_${snapshot.id}.csv`);
      toast.success("Pre-reset inventory backup downloaded");
    },
    onError: (error) => toast.error(`Backup download failed: ${error.message}. Your saved backup is still available.`),
  });

  const handleReset = () => {
    // A CSV opening on iOS can unload the page and interrupt the request. The
    // server saves the backup first; downloading it is a separate optional tap.
    if (resetCounts.isPending || inventoryIsLocked || isLoading || inventoryLoadError) return;
    if (!resetRequestId.current) {
      let pendingId: string | null = null;
      try { pendingId = sessionStorage.getItem(`inventory-reset-pending-${user?.id}`); } catch { /* In-memory retry protection still works. */ }
      resetRequestId.current = pendingId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(pendingId) ? pendingId : crypto.randomUUID();
      try { sessionStorage.setItem(`inventory-reset-pending-${user?.id}`, resetRequestId.current); } catch { /* In-memory retry protection still works. */ }
    }
    resetCounts.mutate({ requestId: resetRequestId.current });
  };

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => { if (hasUnsaved) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [hasUnsaved]);

  const fileRef = useRef<HTMLInputElement>(null);
  const utakRef = useRef<HTMLInputElement>(null);

  const isLowStock = (item: InventoryItem) => { const qty = parseFloat(item.quantity); const t = parseFloat(item.lowStockThreshold ?? "0"); return t > 0 && qty <= t; };
  const isExpiringSoon = (item: InventoryItem) => { if (!item.expiryDate) return false; const diff = (new Date(item.expiryDate).getTime() - Date.now()) / 86400000; return diff >= 0 && diff <= 7; };

  const filtered = useMemo(() => (items as InventoryItem[]).filter((i) => i.name.toLowerCase().includes(search.toLowerCase()) && isVisibleInCountCategory(i.category, categoryFilter)), [items, search, categoryFilter]);
  const quickFiltered = useMemo(() => (items as InventoryItem[]).filter((i) => isVisibleInCountCategory(i.category, quickCategoryFilter)), [items, quickCategoryFilter]);
  const sessionItemById = useMemo(() => new Map((countSession?.items ?? []).map((entry) => [entry.id, entry])), [countSession]);
  const filteredReconcileRows = useMemo(() => filterReconcileRows(reconcileRows.map((row, index) => ({ ...row, row, index })), reconcileStatusFilter), [reconcileRows, reconcileStatusFilter]);

  const handleQuickChange = (id: number, field: "count3f" | "count5f", value: string) => {
    setQuickCounts((prev) => ({ ...prev, [id]: { count3f: prev[id]?.count3f ?? "", count5f: prev[id]?.count5f ?? "", [field]: value } }));
    setHasUnsaved(true);
  };

  const handleQuickSave = () => {
    // Normalize empty strings to "0"
    const counts = Object.entries(quickCounts).map(([id, c]) => ({
      id: Number(id),
      count3f: c.count3f.trim() === "" ? "0" : c.count3f,
      count5f: c.count5f.trim() === "" ? "0" : c.count5f,
    }));
    if (counts.length === 0) { toast.info("No changes to save"); return; }
    quickCountSave.mutate({ counts, sessionLabel: sessionLabel || countSession?.label || undefined, countSessionId: countSession?.id });
  };

  const handleStartSession = () => {
    startCountSession.mutate({ label: sessionLabel.trim() || undefined });
  };

  const handleMarkDone = (item: InventoryItem) => {
    if (!countSession || countSession.status !== "active") { toast.error("Start a shared count before marking an item Done."); return; }
    const count = quickCounts[item.id];
    completeCountItem.mutate({
      sessionId: countSession.id,
      inventoryItemId: item.id,
      count3f: count?.count3f?.trim() || item.count3f || "0",
      count5f: count?.count5f?.trim() || item.count5f || "0",
      sessionLabel: sessionLabel || countSession.label || undefined,
    });
  };

  const bulkImport = trpc.inventory.bulkImport.useMutation({
    onSuccess: (r) => { utils.inventory.list.invalidate(); toast.success(`Imported ${r.imported} items`); },
    onError: (e) => toast.error(e.message),
  });

  const handleImportCSV = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target?.result as string;
      const lines = text.split("\n").filter(Boolean);
      const headers = lines[0].split(",").map((h) => h.replace(/"/g,"").trim().toLowerCase());
      const rows = lines.slice(1).map((line) => {
        const vals = line.split(",").map((v) => v.replace(/"/g,"").trim());
        const obj: Record<string,string> = {}; headers.forEach((h,i) => { obj[h] = vals[i]??""; });
        return { name: obj.name, quantity: obj.quantity||obj.total||"0", unit: obj.unit||"pcs", category: obj.category, expiryDate: obj["expiry date"]||obj.expiry||undefined, lowStockThreshold: obj["low stock threshold"]||obj.threshold||undefined, notes: obj.notes||undefined };
      }).filter((r) => r.name);
      bulkImport.mutate(rows);
    };
    reader.readAsText(file); e.target.value = "";
  };

  // ── Utak Reconcile ────────────────────────────────────────────────────────
  // Utak source: Ingredient + Measure + End Yesterday Amount / Current Count.
  // Site source: the current manual Total saved in this Inventory page.
  const handleUtakCSV = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const matrix = parseCsv(ev.target?.result as string);
      if (matrix.length < 2) { toast.error("CSV appears empty"); return; }
      const headers = matrix[0].map((value) => canonicalName(value));
      const nameIdx = Math.max(0, headers.findIndex((h) => ["ingredient", "name", "item name", "stock name", "item"].some((key) => h.includes(key))));
      const unitIdx = Math.max(1, headers.findIndex((h) => ["measure", "unit", "measurement"].some((key) => h.includes(key))));
      const foundQuantityIdx = headers.findIndex((h) => h.includes("end yesterday amount") || h.includes("current count") || h.includes("end amount") || h.startsWith("end "));
      const quantityIdx = foundQuantityIdx >= 0 ? foundQuantityIdx : 5;

      type SourceEntry = { key: string; name: string; qty: number; unit: string; category?: string | null };
      const systemMap = new Map<string, SourceEntry>();
      matrix.slice(1).forEach((values) => {
        const name = values[nameIdx]?.trim(); if (!name) return;
        const unit = normalizeUnit(values[unitIdx] ?? ""); const qty = toNum(values[quantityIdx]) ?? 0;
        const key = `${canonicalName(name)}|${unit}`;
        const existing = systemMap.get(key);
        systemMap.set(key, existing ? { ...existing, qty: existing.qty + qty } : { key, name, qty, unit });
      });

      const siteMap = new Map<string, SourceEntry>();
      (items as InventoryItem[]).forEach((item) => {
        const unit = normalizeUnit(item.unit); const category = item.category ?? null;
        // Category is retained in the aggregation key so a plain "Milk" can remain separate in Barista and Kitchen.
        const key = `${canonicalName(item.name)}|${unit}|${canonicalName(category ?? "")}`;
        const existing = siteMap.get(key); const qty = toNum(item.quantity) ?? 0;
        siteMap.set(key, existing ? { ...existing, qty: existing.qty + qty } : { key, name: item.name, qty, unit, category });
      });

      const siteEntries = Array.from(siteMap.values()); const pairedSiteKeys = new Set<string>();
      const rows: ReconcileRow[] = [];
      const resultRow = (system: SourceEntry, site: SourceEntry | undefined, status: ReconcileRow["status"], note: string) => {
        const unitMismatch = !!site && normalizeUnit(system.unit) !== normalizeUnit(site.unit);
        const difference = site && !unitMismatch ? site.qty - system.qty : null;
        const percent = difference === null ? null : system.qty === 0 ? (difference === 0 ? "0.0%" : "∞") : `${((difference / system.qty) * 100).toFixed(1)}%`;
        rows.push({
          itemName: site?.name ?? system.name,
          utakQty: system.qty.toFixed(3), utakUnit: system.unit,
          siteQty: site ? site.qty.toFixed(3) : null, siteUnit: site?.unit ?? null,
          qtyDiff: difference === null ? null : difference.toFixed(3), pctDiff: percent,
          status: unitMismatch ? "unit_mismatch" : status,
          matchNote: unitMismatch ? `${note}. Unit mismatch: system ${system.unit} vs site ${site?.unit}.` : note,
        });
      };

      for (const system of Array.from(systemMap.values())) {
        const systemIdentity = identityParts(system.name);
        const unused = siteEntries.filter((site) => !pairedSiteKeys.has(site.key));
        const exact = unused.filter((site) => canonicalName(site.name) === canonicalName(system.name));
        if (exact.length === 1) { pairedSiteKeys.add(exact[0].key); resultRow(system, exact[0], Math.abs(exact[0].qty - system.qty) < 0.01 ? "match" : "discrepancy", "Exact item-name match"); continue; }
        if (exact.length > 1) {
          rows.push({ itemName: system.name, utakQty: system.qty.toFixed(3), utakUnit: system.unit, siteQty: null, siteUnit: null, qtyDiff: null, pctDiff: null, status: "needs_review", matchNote: `Exact name matches ${exact.length} separate site records; review their categories before pairing.` });
          continue;
        }

        const highConfidence = unused.filter((site) => isHighConfidenceMatch(system.name, site.name));
        if (highConfidence.length === 1) { pairedSiteKeys.add(highConfidence[0].key); resultRow(system, highConfidence[0], Math.abs(highConfidence[0].qty - system.qty) < 0.01 ? "match" : "discrepancy", `High-confidence name match (${(similarity(canonicalName(system.name), canonicalName(highConfidence[0].name)) * 100).toFixed(0)}%)`); continue; }
        if (highConfidence.length > 1) {
          rows.push({ itemName: system.name, utakQty: system.qty.toFixed(3), utakUnit: system.unit, siteQty: null, siteUnit: null, qtyDiff: null, pctDiff: null, status: "needs_review", matchNote: `More than one 90%+ candidate: ${highConfidence.map((site) => site.name).join(", ")}.` });
          continue;
        }

        // Example: "Milk (Barista)" in Utak + "Milk" with Category "Barista" on site.
        const possibleCategory = unused.filter((site) => {
          const siteIdentity = identityParts(site.name);
          return !!systemIdentity.qualifier && !siteIdentity.qualifier && systemIdentity.base === siteIdentity.base && !!site.category && (canonicalName(site.category) === systemIdentity.qualifier || systemIdentity.qualifier.includes(canonicalName(site.category)));
        });
        if (possibleCategory.length === 1) {
          pairedSiteKeys.add(possibleCategory[0].key);
          resultRow(system, possibleCategory[0], "needs_review", `Possible department/category pair: "${system.name}" ↔ "${possibleCategory[0].name}" [${possibleCategory[0].category}]. Not auto-merged.`);
        } else {
          rows.push({ itemName: system.name, utakQty: system.qty.toFixed(3), utakUnit: system.unit, siteQty: null, siteUnit: null, qtyDiff: null, pctDiff: null, status: "missing_site", matchNote: "No exact or 90%+ qualifier-compatible site match." });
        }
      }

      siteEntries.filter((site) => !pairedSiteKeys.has(site.key)).forEach((site) => rows.push({
        itemName: site.name, utakQty: null, utakUnit: null, siteQty: site.qty.toFixed(3), siteUnit: site.unit,
        qtyDiff: null, pctDiff: null, status: "missing_utak", matchNote: site.category ? `Site category: ${site.category}` : "No system match.",
      }));

      setReconcileRows(rows); setActiveTab("reconcile");
      toast.success(`Reconcile complete: ${rows.filter((row) => row.status === "match").length} matched, ${rows.filter((row) => row.status === "needs_review").length} need review, ${rows.filter((row) => row.status === "discrepancy" || row.status === "unit_mismatch").length} discrepancies.`);
    };
    reader.readAsText(file); e.target.value = "";
  };

  const handleSaveReconcile = () => {
    if (reconcileRows.length === 0) return;
    saveReconcile.mutate({ sessionLabel: reconcileSessionLabel || undefined, rows: reconcileRows.map((r) => ({ itemName: r.itemName, utakQty: r.utakQty, utakUnit: r.utakUnit, siteQty: r.siteQty, siteUnit: r.siteUnit, qtyDiff: r.qtyDiff, pctDiff: r.pctDiff, status: r.status, correctedUnit: r.correctedUnit ?? null, matchNote: r.matchNote ?? null })) });
  };

  const encoderMap = useMemo(() => { const map: Record<string,string> = {}; (countHistory as any[]).forEach((h) => { if (h.encoderName) map[h.encoderName] = encoderColor(h.encoderName); }); return map; }, [countHistory]);

  return (
    <AppLayout>
      <div className="p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Inventory</h1>
            <p className="text-sm text-muted-foreground mt-0.5">{(items as InventoryItem[]).length} items across all categories</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => utakRef.current?.click()} className="gap-1.5"><RefreshCw className="w-4 h-4" />Utak Reconcile</Button>
            <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={inventoryIsLocked} className="gap-1.5"><Upload className="w-4 h-4" />Import CSV</Button>
            <Button variant="outline" size="sm" onClick={() => exportToCSV(items as InventoryItem[])} className="gap-1.5"><Download className="w-4 h-4" />Export CSV</Button>
            <Button size="sm" onClick={() => { setEditItem(null); setShowForm(true); }} disabled={inventoryIsLocked} className="gap-1.5"><Plus className="w-4 h-4" />Add Item</Button>
            {user?.role === "manager" && (
              <>
                <Button variant="outline" size="sm" onClick={() => setReconciliationLock.mutate({ locked: !inventoryIsLocked, note: inventoryIsLocked ? "Utak reconciliation check completed." : "Manager initiated Utak reconciliation check; pausing all inventory changes." })} disabled={setReconciliationLock.isPending || (inventoryIsLocked && !canUnlockAfterUtak)} className={inventoryIsLocked ? "gap-1.5 border-emerald-300 text-emerald-800 hover:bg-emerald-50" : "gap-1.5 border-amber-300 text-amber-900 hover:bg-amber-50"}>
                  {inventoryIsLocked ? <UnlockKeyhole className="w-4 h-4" /> : <LockKeyhole className="w-4 h-4" />}{setReconciliationLock.isPending ? "Updating..." : inventoryIsLocked ? "Unlock Inventory" : "Lock for Utak Check"}
                </Button>
                {latestResetSnapshot && <Button variant="outline" size="sm" onClick={() => downloadResetBackup.mutate({ id: latestResetSnapshot.id })} disabled={downloadResetBackup.isPending || resetCounts.isPending} className="gap-1.5"><Download className="w-4 h-4" />{downloadResetBackup.isPending ? "Preparing backup..." : "Download reset backup"}</Button>}
                <Button variant="outline" size="sm" onClick={() => setShowResetDialog(true)} disabled={resetCounts.isPending || inventoryIsLocked || isLoading || !!inventoryLoadError} className="gap-1.5 text-destructive border-destructive/30 hover:bg-destructive/5">
                  <RotateCcw className="w-4 h-4" />{resetCounts.isPending ? "Resetting..." : "Reset to 0"}
                </Button>
              </>
            )}
          </div>
          <input ref={fileRef} type="file" accept=".csv" className="hidden" onChange={handleImportCSV} />
          <input ref={utakRef} type="file" accept=".csv" className="hidden" onChange={handleUtakCSV} />
        </div>

        {inventoryLoadError && <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm"><p className="font-medium text-destructive">Could not load inventory. Reset is paused until the list is available.</p><p className="mt-1 text-muted-foreground">{inventoryLoadError.message}</p><Button variant="outline" size="sm" className="mt-2" onClick={() => refetch()}>Reload inventory</Button></div>}

        {inventoryIsLocked ? <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 sm:p-5 flex gap-3"><div className="h-10 w-10 shrink-0 rounded-xl bg-amber-500 text-white grid place-items-center"><LockKeyhole className="w-4 h-4" /></div><div><p className="font-semibold text-amber-950">Inventory is locked for Utak reconciliation</p><p className="text-sm text-amber-900/75 mt-0.5">All item edits, count saves, imports, and resets are paused while the manager checks the data against Utak. {canUnlockAfterUtak ? "The saved Utak reconciliation is ready; the manager may now unlock inventory." : "Save the Utak reconciliation after this lock was applied before the manager can unlock inventory."}</p></div></div> : <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm text-muted-foreground"><span className="font-semibold text-primary">Manager Utak control:</span> You may use <strong>Lock for Utak Check</strong> whenever you need to pause inventory changes. To unlock, save a fresh Utak reconciliation after the lock is applied.</div>}


        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="gap-1 flex-wrap h-auto">
            <TabsTrigger value="inventory">Inventory</TabsTrigger>
            <TabsTrigger value="quickcount" className="gap-1.5">
              <Zap className="w-3.5 h-3.5" />Quick Count
              {hasUnsaved && <span className="w-2 h-2 rounded-full bg-yellow-500 inline-block" />}
            </TabsTrigger>
            <TabsTrigger value="encodedby" className="gap-1.5"><History className="w-3.5 h-3.5" />Encoded By</TabsTrigger>
            {reconcileRows.length > 0 && <TabsTrigger value="reconcile">Utak Reconcile</TabsTrigger>}
          </TabsList>

          {/* ── INVENTORY TAB ── */}
          <TabsContent value="inventory" className="mt-4 space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input className="pl-9" placeholder="Search items..." value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger className="w-40"><SelectValue placeholder="All categories" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Categories</SelectItem>
                  {CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="bg-card border border-border rounded-xl overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50">
                    <TableHead>Item</TableHead><TableHead>3F</TableHead><TableHead>5F</TableHead><TableHead>Total</TableHead><TableHead>Unit</TableHead><TableHead>Category</TableHead><TableHead>Expiry</TableHead><TableHead>Last Counted</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoading ? <TableRow><TableCell colSpan={10} className="text-center py-12 text-muted-foreground">Loading inventory...</TableCell></TableRow>
                  : filtered.length === 0 ? <TableRow><TableCell colSpan={10} className="text-center py-12 text-muted-foreground">No items found.</TableCell></TableRow>
                  : filtered.map((item) => (
                    <TableRow key={item.id} className="hover:bg-muted/30 transition-colors">
                      <TableCell className="font-medium">{item.name}</TableCell>
                      <TableCell className="text-sm">{parseFloat(item.count3f ?? "0").toString()}</TableCell>
                      <TableCell className="text-sm">{parseFloat(item.count5f ?? "0").toString()}</TableCell>
                      <TableCell className="font-semibold">{parseFloat(item.quantity).toString()}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{item.unit}</TableCell>
                      <TableCell><Badge variant="outline" className="text-xs">{item.category ?? "—"}</Badge></TableCell>
                      <TableCell className="text-sm">
                        {item.expiryDate ? <span className={isExpiringSoon(item) ? "text-orange-600 font-medium" : "text-muted-foreground"}>{new Date(item.expiryDate).toLocaleDateString()}{isExpiringSoon(item) && " ⚠"}</span> : <span className="text-muted-foreground">—</span>}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{item.lastCountedAt ? new Date(item.lastCountedAt).toLocaleString() : "—"}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {isLowStock(item) ? <Badge variant="destructive" className="gap-1"><AlertTriangle className="w-3 h-3" />Low Stock</Badge> : <Badge variant="outline" className="text-emerald-600 border-emerald-200 bg-emerald-50">OK</Badge>}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="icon" className="h-8 w-8" title={inventoryIsLocked ? "Inventory is locked for Utak reconciliation" : "Edit item"} disabled={inventoryIsLocked} onClick={() => { setEditItem(item); setShowForm(true); }}><Pencil className="w-4 h-4" /></Button>
                          {user?.role !== "staff" && <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" disabled={inventoryIsLocked} onClick={() => { if (confirm(`Delete "${item.name}"?`)) deleteItem.mutate({ id: item.id, name: item.name }); }}><Trash2 className="w-4 h-4" /></Button>}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </TabsContent>

          {/* ── QUICK COUNT TAB ── */}
          <TabsContent value="quickcount" className="mt-4 space-y-4">
            <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 sm:p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div><p className="font-semibold text-primary">Where staff see count progress</p><p className="text-sm text-muted-foreground mt-1">Open <strong>Inventory → Quick Count</strong>. Every item row shows its status in the <strong>Count status</strong> column for all shifts.</p></div>
                <div className="flex flex-wrap gap-2 shrink-0"><Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">Not yet started · not marked Done</Badge><Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 hover:bg-emerald-100">Done · staff checked it</Badge></div>
              </div>
            </div>
            {!isCountSessionLoading && !countSession && (
              <div className="rounded-xl border border-primary/25 bg-primary/5 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center gap-4 justify-between">
                <div className="flex gap-3">
                  <div className="h-10 w-10 shrink-0 rounded-xl bg-primary text-primary-foreground grid place-items-center"><Play className="h-4 w-4" /></div>
                  <div>
                    <p className="font-semibold">Start a shared count session</p>
                    <p className="text-sm text-muted-foreground mt-0.5">Saved values remain a draft until a staff member deliberately marks each item Done for the whole team.</p>
                  </div>
                </div>
                <Button onClick={handleStartSession} disabled={startCountSession.isPending || inventoryIsLocked} className="shrink-0 gap-1.5">
                  <Play className="w-4 h-4" />{startCountSession.isPending ? "Starting…" : "Start Count"}
                </Button>
              </div>
            )}

            {countSession?.status === "active" && (
              <div className="rounded-xl border border-primary/20 bg-card p-4 sm:p-5">
                <div className="flex flex-col lg:flex-row lg:items-center gap-4 justify-between">
                  <div className="flex gap-3">
                    <div className="h-10 w-10 shrink-0 rounded-xl bg-primary/12 text-primary grid place-items-center"><ListChecks className="h-5 w-5" /></div>
                    <div>
                      <p className="font-semibold">{countSession.label || "Shared inventory count"}</p>
                      <p className="text-sm text-muted-foreground mt-0.5">{countSession.completedCount} done · {countSession.outstandingCount} not yet started. Saved contributors are visible to all staff.</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Badge className="border-primary/20 bg-primary/10 text-primary hover:bg-primary/10">{countSession.completedCount} completed</Badge>
                    <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">{countSession.outstandingCount} not yet started</Badge>
                    {countSession.outstandingCount === 0 ? (
                      <Button size="sm" onClick={() => completeCountSession.mutate({ sessionId: countSession.id })} disabled={completeCountSession.isPending} className="gap-1.5">
                        <CheckCircle2 className="w-4 h-4" />{completeCountSession.isPending ? "Completing…" : "Complete Count"}
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
            )}

            {hasUnsaved && (
              <div className="flex items-center gap-2 bg-yellow-50 border border-yellow-200 rounded-lg px-4 py-3 text-sm text-yellow-800">
                <AlertTriangle className="w-4 h-4 shrink-0 text-yellow-600" />
                <span><strong>Unsaved changes</strong> — Do not refresh or close this tab. Your counts will be lost if you navigate away without saving.</span>
              </div>
            )}
            <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
              <div className="flex gap-2 flex-wrap">
                <Select value={quickCategoryFilter} onValueChange={setQuickCategoryFilter}>
                  <SelectTrigger className="w-40"><SelectValue placeholder="All categories" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Categories</SelectItem>
                    {CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                  </SelectContent>
                </Select>
                {(quickCategoryFilter === "Kitchen" || quickCategoryFilter === "Barista") && <Badge variant="outline" className="h-9 border-primary/25 bg-primary/5 text-primary">Includes shared Both items</Badge>}
                <Input placeholder="Session label (e.g. Week 30 - July 27)" value={sessionLabel} onChange={(e) => setSessionLabel(e.target.value)} className="w-72" />
              </div>
              <Button onClick={handleQuickSave} disabled={!countSession || countSession.status !== "active" || !hasUnsaved || quickCountSave.isPending || inventoryIsLocked} className="gap-1.5 shrink-0">
                <Save className="w-4 h-4" />Save draft {Object.keys(quickCounts).length > 0 ? `(${Object.keys(quickCounts).length} items)` : ""}
              </Button>
            </div>
            <div className="bg-card border border-border rounded-xl overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50">
                    <TableHead className="w-8">#</TableHead><TableHead>Item</TableHead><TableHead>Category</TableHead><TableHead>Count status</TableHead>
                    <TableHead className="w-32">3F Count</TableHead><TableHead className="w-32">5F Count</TableHead><TableHead className="w-28">Total</TableHead><TableHead>Unit</TableHead><TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {quickFiltered.map((item, idx) => {
                    const qc = quickCounts[item.id];
                    const f3 = qc?.count3f ?? item.count3f ?? "";
                    const f5 = qc?.count5f ?? item.count5f ?? "";
                    const total = (parseFloat(f3 || "0") + parseFloat(f5 || "0")).toFixed(3);
                    const changed = !!qc;
                    const progress = sessionItemById.get(item.id);
                    return (
                      <TableRow key={item.id} className={`transition-colors ${changed ? "bg-primary/5" : "hover:bg-muted/20"}`}>
                        <TableCell className="text-xs text-muted-foreground">{idx + 1}</TableCell>
                        <TableCell className="font-medium">{item.name}</TableCell>
                        <TableCell><Badge variant="outline" className="text-xs">{item.category ?? "—"}</Badge></TableCell>
                        <TableCell>
                          {progress?.progressStatus === "completed" ? (
                            <div className="space-y-1"><Badge className="bg-emerald-100 text-emerald-800 border border-emerald-200 hover:bg-emerald-100">Done</Badge><p className="text-[10px] text-muted-foreground">Checked by {progress.completedByName || "Staff"} · {progress.updatedAt ? new Date(progress.updatedAt).toLocaleString() : "Updated now"}</p>{(progress.contributors ?? []).length > 0 && <p className="text-[10px] text-muted-foreground">Contributors: {(progress.contributors ?? []).map((contributor) => contributor.name || "Staff").join(", ")}</p>}</div>
                          ) : <div className="space-y-1"><Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">Not yet started</Badge>{(progress?.contributors ?? []).length > 0 && <p className="text-[10px] text-muted-foreground">Saved by: {(progress?.contributors ?? []).map((contributor) => contributor.name || "Staff").join(", ")}</p>}</div>}
                        </TableCell>
                        <TableCell>
                          <Input type="number" step="0.001" min="0" value={f3} placeholder="0"
                            onChange={(e) => handleQuickChange(item.id, "count3f", e.target.value)} disabled={!countSession || countSession.status !== "active" || inventoryIsLocked}
                            className={`h-8 text-sm ${changed ? "border-primary/50 bg-primary/5" : ""}`} />
                        </TableCell>
                        <TableCell>
                          <Input type="number" step="0.001" min="0" value={f5} placeholder="0"
                            onChange={(e) => handleQuickChange(item.id, "count5f", e.target.value)} disabled={!countSession || countSession.status !== "active" || inventoryIsLocked}
                            className={`h-8 text-sm ${changed ? "border-primary/50 bg-primary/5" : ""}`} />
                        </TableCell>
                        <TableCell className="font-semibold text-sm">{parseFloat(total).toString()}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{item.unit}</TableCell>
                        <TableCell className="text-right"><Button size="sm" variant={progress?.progressStatus === "completed" ? "outline" : "default"} onClick={() => handleMarkDone(item)} disabled={!countSession || countSession.status !== "active" || inventoryIsLocked || progress?.progressStatus === "completed" || completeCountItem.isPending} className="gap-1.5"><CheckCircle2 className="w-3.5 h-3.5" />{progress?.progressStatus === "completed" ? "Done" : "Mark Done"}</Button></TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </TabsContent>

          {/* ── ENCODED BY TAB ── */}
          <TabsContent value="encodedby" className="mt-4 space-y-4">
            <div className="flex flex-wrap gap-2 mb-2">
              {Object.entries(encoderMap).map(([name, color]) => (
                <div key={name} className="flex items-center gap-2 bg-card border border-border rounded-full px-3 py-1.5 text-sm">
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${color}`}>{initials(name)}</div>
                  <span className="font-medium">{name}</span>
                </div>
              ))}
              {Object.keys(encoderMap).length === 0 && <p className="text-sm text-muted-foreground">No count history yet. Use Quick Count to start tracking.</p>}
            </div>
            {(countHistory as any[]).length > 0 && (
              <div className="bg-card border border-border rounded-xl overflow-hidden">
                <Table>
                  <TableHeader><TableRow className="bg-muted/50"><TableHead>Item</TableHead><TableHead>3F</TableHead><TableHead>5F</TableHead><TableHead>Total</TableHead><TableHead>Session</TableHead><TableHead>Encoded By</TableHead><TableHead>Date & Time</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {(countHistory as any[]).map((h) => (
                      <TableRow key={h.id} className="hover:bg-muted/30 transition-colors">
                        <TableCell className="font-medium">{h.itemName ?? "—"}</TableCell>
                        <TableCell className="text-sm">{parseFloat(h.count3f).toString()}</TableCell>
                        <TableCell className="text-sm">{parseFloat(h.count5f).toString()}</TableCell>
                        <TableCell className="font-semibold text-sm">{parseFloat(h.totalCount).toString()}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{h.sessionLabel ?? "—"}</TableCell>
                        <TableCell>
                          {h.encoderName ? (
                            <div className="flex items-center gap-2">
                              <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${encoderColor(h.encoderName)}`}>{initials(h.encoderName)}</div>
                              <div><p className="text-sm font-medium leading-none">{h.encoderName}</p><p className="text-xs text-muted-foreground capitalize">{h.encoderRole?.replace("_"," ")}</p></div>
                            </div>
                          ) : <span className="text-muted-foreground text-sm">—</span>}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">{new Date(h.createdAt).toLocaleString()}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </TabsContent>

          {/* ── UTAK RECONCILE TAB ── */}
          {reconcileRows.length > 0 && (
            <TabsContent value="reconcile" className="mt-4 space-y-4">
              {/* Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {[
                  { filter: "match" as const, label: "Match", count: reconcileRows.filter(r=>r.status==="match").length, color: "text-emerald-600 bg-emerald-50 border-emerald-200" },
                  { filter: "discrepancy" as const, label: "Discrepancy", count: reconcileRows.filter(r=>r.status==="discrepancy"||r.status==="unit_mismatch").length, color: "text-yellow-700 bg-yellow-50 border-yellow-200" },
                  { filter: "needs_review" as const, label: "Needs Review", count: reconcileRows.filter(r=>r.status==="needs_review").length, color: "text-orange-700 bg-orange-50 border-orange-200" },
                  { filter: "missing_site" as const, label: "Not in Site", count: reconcileRows.filter(r=>r.status==="missing_site").length, color: "text-red-700 bg-red-50 border-red-200" },
                  { filter: "missing_utak" as const, label: "Not in Utak", count: reconcileRows.filter(r=>r.status==="missing_utak").length, color: "text-blue-700 bg-blue-50 border-blue-200" },
                ].map((s) => (
                  <button type="button" key={s.label} onClick={() => setReconcileStatusFilter(reconcileStatusFilter === s.filter ? "all" : s.filter)} className={`border rounded-xl p-3 text-center transition-colors ${s.color} ${reconcileStatusFilter === s.filter ? "ring-2 ring-primary ring-offset-1" : "hover:brightness-95"}`}>
                    <p className="text-2xl font-bold">{s.count}</p>
                    <p className="text-xs font-medium mt-0.5">{s.label}</p>
                  </button>
                ))}
              </div>
              {/* Save session */}
              <div className="flex gap-2 items-center flex-wrap">
                <Input placeholder="Session label (e.g. Utak Reconcile Jul 27)" value={reconcileSessionLabel} onChange={(e) => setReconcileSessionLabel(e.target.value)} className="w-72" />
                <Button variant="outline" size="sm" className="gap-1.5" onClick={handleSaveReconcile} disabled={saveReconcile.isPending}>
                  <Save className="w-4 h-4" />{saveReconcile.isPending ? "Saving..." : "Save Session"}
                </Button>
                <Button variant="outline" size="sm" className="gap-1.5" onClick={() => exportReconcileWorkbook(reconcileRows)}>
                  <Download className="w-4 h-4" />Download Excel
                </Button>
                <Select value={reconcileStatusFilter} onValueChange={(value) => setReconcileStatusFilter(value as ReconcileStatusFilter)}><SelectTrigger aria-label="Utak reconciliation status filter" className="w-44"><SelectValue /></SelectTrigger><SelectContent>{(Object.keys(RECONCILE_FILTER_LABELS) as ReconcileStatusFilter[]).map((status) => <SelectItem key={status} value={status}>{RECONCILE_FILTER_LABELS[status]}</SelectItem>)}</SelectContent></Select>
                <p className="text-xs text-muted-foreground">Showing {filteredReconcileRows.length} of {reconcileRows.length} rows. Saving and Excel export retain all reconciliation rows.</p>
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
                        <TableHead>Status</TableHead>
                        <TableHead>Review Note</TableHead>
                        <TableHead>Resolve Unit</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredReconcileRows.map(({ row: r, index: i }) => (
                        <TableRow key={i} className="hover:bg-muted/30">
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
                          <TableCell>
                            {r.status === "match" && <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200">Match</Badge>}
                            {r.status === "discrepancy" && <Badge className="bg-yellow-100 text-yellow-700 border-yellow-200">Discrepancy</Badge>}
                            {r.status === "unit_mismatch" && <Badge className="bg-orange-100 text-orange-700 border-orange-200">Unit Mismatch</Badge>}
                            {r.status === "needs_review" && <Badge className="bg-orange-100 text-orange-700 border-orange-200">Needs Review</Badge>}
                            {r.status === "missing_site" && <Badge variant="destructive">Not in Site</Badge>}
                            {r.status === "missing_utak" && <Badge className="bg-blue-100 text-blue-700 border-blue-200">Not in Utak</Badge>}
                          </TableCell>
                          <TableCell className="max-w-[260px] text-xs text-muted-foreground whitespace-normal">{r.matchNote ?? "—"}</TableCell>
                          <TableCell>
                            {r.status === "unit_mismatch" ? (
                              <div className="flex items-center gap-1">
                                <Select
                                  value={unitCorrections[i] ?? r.siteUnit ?? ""}
                                  onValueChange={(v) => {
                                    setUnitCorrections((prev) => ({ ...prev, [i]: v }));
                                    setReconcileRows((prev) => prev.map((row, idx) => idx === i ? { ...row, correctedUnit: v, status: "discrepancy" as const } : row));
                                  }}
                                >
                                  <SelectTrigger className="h-7 w-24 text-xs"><SelectValue placeholder="Fix unit" /></SelectTrigger>
                                  <SelectContent>
                                    {["g","kg","ml","liters","pcs","inches","boxes","rolls"].map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}
                                  </SelectContent>
                                </Select>
                                {unitCorrections[i] && <span className="text-xs text-emerald-600 font-medium">✓</span>}
                              </div>
                            ) : <span className="text-xs text-muted-foreground">—</span>}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            </TabsContent>
          )}
        </Tabs>
      </div>

      <Dialog open={showForm} onOpenChange={(o) => { if (!o) { setShowForm(false); setEditItem(null); } }}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{editItem ? "Edit item" : "Add new item"}</DialogTitle></DialogHeader>
          <ItemForm item={editItem} onClose={() => { setShowForm(false); setEditItem(null); }} onSaved={() => utils.inventory.list.invalidate()} />
        </DialogContent>
      </Dialog>

      <Dialog open={showResetDialog} onOpenChange={(open) => { if (!resetCounts.isPending) setShowResetDialog(open); }}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Reset all inventory counts to 0?</DialogTitle>
            <DialogDescription>The server will save a backup of all {(items as InventoryItem[]).length} items before clearing 3F, 5F, and Total counts. Your previous count history, staff attribution, and reconciliation records will remain.</DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">No download will interrupt the reset. Once it succeeds, use <strong>Download reset backup</strong> for a CSV copy. Any active count session will be closed.</p>
          {hasUnsaved && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">You have unsaved Quick Count entries. They are not in the backup and will be cleared if you reset. Cancel and save them first if you need to keep them.</p>}
          {resetError && <p role="alert" className="rounded-lg bg-destructive/5 p-3 text-sm text-destructive">{resetError}</p>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setShowResetDialog(false)} disabled={resetCounts.isPending}>Cancel</Button>
            <Button variant="destructive" onClick={handleReset} disabled={resetCounts.isPending || inventoryIsLocked || isLoading || !!inventoryLoadError}>{resetCounts.isPending ? "Saving backup and resetting..." : resetError ? "Retry reset safely" : "Save backup & reset"}</Button>
          </div>
        </DialogContent>
      </Dialog>

    </AppLayout>
  );
}

// ── Strict name identity / matching helpers ─────────────────────────────────
function levenshtein(a: string, b: string): number {
  const m = a.length, n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => i === 0 ? j : j === 0 ? i : 0));
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) dp[i][j] = a[i-1] === b[j-1] ? dp[i-1][j-1] : 1 + Math.min(dp[i-1][j], dp[i][j-1], dp[i-1][j-1]);
  return dp[m][n];
}
function canonicalName(name: string) {
  return name
    .toLowerCase()
    .replace(/[’'`]/g, "")
    .replace(/[–—-]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}
function identityParts(name: string) {
  const canonical = canonicalName(name);
  const qualifiers = Array.from(canonical.matchAll(/\(([^)]+)\)/g)).map((m) => m[1].trim()).filter(Boolean).sort();
  const base = canonical.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  return { canonical, base, qualifier: qualifiers.join(" | ") };
}
function similarity(a: string, b: string) {
  const maxLength = Math.max(a.length, b.length);
  return maxLength === 0 ? 1 : 1 - levenshtein(a, b) / maxLength;
}
function isHighConfidenceMatch(systemName: string, siteName: string) {
  const system = identityParts(systemName);
  const site = identityParts(siteName);
  // Parenthetical qualifiers are identity-critical; never auto-match across different qualifiers.
  if (system.qualifier !== site.qualifier) return false;
  return similarity(system.canonical, site.canonical) >= 0.9;
}
function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ""; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]; const next = text[i + 1];
    if (char === '"' && quoted && next === '"') { cell += '"'; i++; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { row.push(cell.trim()); cell = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") i++;
      row.push(cell.trim()); if (row.some((value) => value !== "")) rows.push(row); row = []; cell = "";
    } else cell += char;
  }
  row.push(cell.trim()); if (row.some((value) => value !== "")) rows.push(row);
  return rows;
}

export default function Inventory() {
  return <InventoryWorkspace />;
}

function exportReconcileWorkbook(rows: ReconcileRow[]) {
  const asSheetRows = (source: ReconcileRow[]) => source.map((row) => ({
    Item: row.itemName,
    "System / Utak Qty": row.utakQty ?? "",
    "System / Utak Unit": row.utakUnit ?? "",
    "Manual Site Count": row.siteQty ?? "",
    "Site Unit": row.siteUnit ?? "",
    Difference: row.qtyDiff ?? "",
    "% Difference": row.pctDiff ?? "",
    Status: row.status.replace("_", " "),
    "Review / Match Note": row.matchNote ?? "",
  }));
  const workbook = XLSX.utils.book_new();
  const addSheet = (name: string, source: ReconcileRow[]) => XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(asSheetRows(source)), name);
  addSheet("Discrepancies", rows.filter((row) => ["discrepancy", "unit_mismatch", "needs_review"].includes(row.status)));
  addSheet("Matched OK", rows.filter((row) => row.status === "match"));
  addSheet("System Only", rows.filter((row) => row.status === "missing_site"));
  addSheet("Site Count Only", rows.filter((row) => row.status === "missing_utak"));
  XLSX.writeFile(workbook, `utak_reconciliation_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
