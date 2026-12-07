import React, { useState } from "react";
import * as XLSX from "xlsx";
import { dateKey, rosterExportFilename } from "@shared/rosterRules";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import type { RosterPeriod } from "./model";

const iso = (year: number, monthIndex: number, day: number) =>
  new Date(Date.UTC(year, monthIndex, day)).toISOString().slice(0, 10);

/** Payroll cutoffs: 13th–27th, and 28th of the previous month – 12th. */
export function cutoffRanges(monthStart: string) {
  const [year, month] = monthStart.split("-").map(Number);
  const m = month - 1;
  return [
    { label: `28 ${monthName(year, m - 1)} – 12 ${monthName(year, m)}`, start: iso(year, m - 1, 28), end: iso(year, m, 12) },
    { label: `13 – 27 ${monthName(year, m)}`, start: iso(year, m, 13), end: iso(year, m, 27) },
  ];
}
function monthName(year: number, monthIndex: number) {
  return new Intl.DateTimeFormat("en-PH", { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(year, monthIndex, 1)));
}

function download(result: { rosterLabel: string; dtrRows: Record<string, string>[] }) {
  const book = XLSX.utils.book_new();
  // Server rows only: Date, Staff, Time In, Time Out, Designation — no status or hours.
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(result.dtrRows), "DTR Schedule");
  XLSX.writeFile(book, rosterExportFilename(result.rosterLabel));
  toast.success("DTR schedule downloaded.");
}

export function ExportDtrDialog({ period }: { period: RosterPeriod }) {
  const start = dateKey(period.startDate);
  const end = dateKey(period.endDate);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"month" | "range">("month");
  const [range, setRange] = useState({ start, end });
  const onError = (error: { message: string }) => toast.error(error.message);
  const monthExport = trpc.roster.exportDtrSchedule.useMutation({
    onSuccess: result => {
      download(result);
      setOpen(false);
    },
    onError,
  });
  const rangeExport = trpc.roster.exportDtrRange.useMutation({
    onSuccess: result => {
      download(result);
      setOpen(false);
    },
    onError,
  });
  const pending = monthExport.isPending || rangeExport.isPending;
  const run = () => {
    if (mode === "month") monthExport.mutate({ rosterPeriodId: period.id });
    else rangeExport.mutate({ startDate: range.start, endDate: range.end });
  };
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Download className="mr-2 h-4 w-4" />
        Export DTR schedule
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Export DTR schedule</DialogTitle>
            <DialogDescription>
              Approved entries only, as Date, Staff, Time In, Time Out and Designation. Day Off and Leave show their
              label with blank times.
            </DialogDescription>
          </DialogHeader>
          <fieldset className="space-y-3 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" name="dtr-mode" checked={mode === "month"} onChange={() => setMode("month")} />
              Whole month — {period.label}
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="dtr-mode" checked={mode === "range"} onChange={() => setMode("range")} />
              Payroll cutoff or custom dates
            </label>
            {mode === "range" && (
              <div className="space-y-3 rounded-lg border p-3">
                <div className="flex flex-wrap gap-2">
                  {cutoffRanges(start).map(option => (
                    <Button
                      key={option.label}
                      type="button"
                      size="sm"
                      variant={range.start === option.start && range.end === option.end ? "default" : "outline"}
                      onClick={() => setRange({ start: option.start, end: option.end })}
                    >
                      {option.label}
                    </Button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="dtr-start">From</Label>
                    <Input id="dtr-start" type="date" value={range.start} onChange={e => setRange(r => ({ ...r, start: e.target.value }))} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dtr-end">To</Label>
                    <Input id="dtr-end" type="date" value={range.end} onChange={e => setRange(r => ({ ...r, end: e.target.value }))} />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">A range can cross months (up to 62 days).</p>
              </div>
            )}
          </fieldset>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={run} disabled={pending || (mode === "range" && (!range.start || !range.end))}>
              {pending ? "Preparing…" : "Download Excel"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
