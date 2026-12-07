import React, { useState } from "react";
import {
  dateKey,
  designationLabel,
  isDesignation,
  isSunday,
  ROSTER_DESIGNATIONS,
} from "@shared/rosterRules";
import { availableShiftOptions } from "@shared/rosterMonthly";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import {
  selectClass,
  type RosterDetail,
  type RosterShift,
  type RosterStaff,
} from "./model";

export function monthlyFormValues(month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) return null;
  const first = new Date(`${month}-01T12:00:00Z`);
  if (
    !Number.isFinite(first.getTime()) ||
    first.toISOString().slice(0, 7) !== month
  )
    return null;
  const last = new Date(first);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  return {
    label: first.toLocaleDateString("en-PH", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }),
    startDate: `${month}-01`,
    endDate: last.toISOString().slice(0, 10),
  };
}
export function PeriodDialog({ onClose }: { onClose: () => void }) {
  const utils = trpc.useUtils();
  const [month, setMonth] = useState(() => {
    const date = new Date();
    date.setUTCMonth(date.getUTCMonth() + 1, 1);
    return date.toISOString().slice(0, 7);
  });
  const values = monthlyFormValues(month);
  const create = trpc.roster.createPeriod.useMutation({
    onSuccess: async () => {
      await utils.roster.listPeriods.invalidate();
      toast.success("Monthly schedule opened for staff input.");
      onClose();
    },
    onError: error => toast.error(error.message),
  });
  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Open monthly schedule</DialogTitle>
          <DialogDescription>
            Choose a calendar month. The label and first/last dates are set
            automatically.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={event => {
            event.preventDefault();
            if (values) create.mutate(values);
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="roster-month">Schedule month</Label>
            <Input
              id="roster-month"
              type="month"
              value={month}
              onChange={event => setMonth(event.target.value)}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="roster-label">Month-year label</Label>
            <Input id="roster-label" value={values?.label ?? ""} readOnly />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="roster-start">First day</Label>
              <Input
                id="roster-start"
                type="date"
                value={values?.startDate ?? ""}
                readOnly
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="roster-end">Last day</Label>
              <Input
                id="roster-end"
                type="date"
                value={values?.endDate ?? ""}
                readOnly
              />
            </div>
          </div>
          <DialogFooter className="flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!values || create.isPending}>
              {create.isPending ? "Opening…" : "Open month"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function BulkReviewDialog({
  detail,
  shiftIds,
  onClose,
}: {
  detail: RosterDetail;
  shiftIds: number[];
  onClose: () => void;
}) {
  const utils = trpc.useUtils();
  const [note, setNote] = useState("");
  const review = trpc.roster.reviewShifts.useMutation({
    onSuccess: async result => {
      await utils.roster.detail.invalidate({
        rosterPeriodId: detail.period.id,
      });
      toast.success(`${result.reviewed} schedule entries reviewed.`);
      onClose();
    },
    onError: error => toast.error(error.message),
  });
  const decide = (approved: boolean) => {
    if (!approved && !note.trim()) {
      toast.error("Enter one common reason when rejecting schedules.");
      return;
    }
    review.mutate({
      rosterPeriodId: detail.period.id,
      shiftIds,
      approved,
      note: note.trim() || undefined,
    });
  };
  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Review selected schedules</DialogTitle>
          <DialogDescription>
            Apply one decision to {shiftIds.length} pending entries.
            Special-hours flagged entries must be reviewed separately first.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="bulk-note">
            Common decision note (required for rejection)
          </Label>
          <Textarea
            id="bulk-note"
            value={note}
            maxLength={500}
            onChange={event => setNote(event.target.value)}
          />
        </div>
        <DialogFooter className="flex-wrap gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={review.isPending || !note.trim() || shiftIds.length === 0}
            onClick={() => decide(false)}
          >
            Reject selected
          </Button>
          <Button
            disabled={review.isPending || shiftIds.length === 0}
            onClick={() => decide(true)}
          >
            Approve selected
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// This is a Manager-only legacy duty correction path, never a staff editor.
export function ManagerDutyDialog({
  detail,
  shift,
  staff,
  userId,
  onClose,
}: {
  detail: RosterDetail;
  shift: RosterShift | null;
  staff: RosterStaff[];
  userId: number;
  onClose: () => void;
}) {
  const utils = trpc.useUtils();
  const [form, setForm] = useState({
    scheduledFor: shift
      ? dateKey(shift.scheduledFor)
      : dateKey(detail.period.startDate),
    timeIn: shift?.timeIn ?? "07:15",
    timeOut: shift?.timeOut ?? "16:30",
    designation: shift?.designation ?? "barista",
    otherDesignation: shift?.otherDesignation ?? "",
    staffUserId: shift?.staffUserId ?? staff[0]?.id ?? userId,
  });
  const [reason, setReason] = useState("");
  const [warning, setWarning] = useState("");
  const refresh = async () => {
    await utils.roster.detail.invalidate({ rosterPeriodId: detail.period.id });
    toast.success("Manager duty entry sent for review.");
    onClose();
  };
  const onError = (error: { message: string }) => toast.error(error.message);
  const add = trpc.roster.managerAddShift.useMutation({
    onSuccess: refresh,
    onError,
  });
  const update = trpc.roster.updateShift.useMutation({
    onSuccess: refresh,
    onError,
  });
  const override = trpc.roster.overrideApprovedShift.useMutation({
    onSuccess: refresh,
    onError,
  });
  const approved = shift?.status === "approved";
  const pending = add.isPending || update.isPending || override.isPending;
  const save = () => {
    if (!isDesignation(form.designation)) return;
    if (isSunday(form.scheduledFor)) {
      const duty = availableShiftOptions(
        form.scheduledFor,
        detail.specialHours,
        form.designation
      ).find(option => option.value === "sunday_duty");
      if (
        !duty ||
        form.timeIn !== duty.timeIn ||
        form.timeOut !== duty.timeOut
      ) {
        setWarning(
          `Sunday uses Sunday Duty ${duty?.timeIn ?? "12:00"}–${duty?.timeOut ?? "22:30"} for this designation. Regular shift hours are not allowed.`
        );
        return;
      }
    }
    const payload = {
      scheduledFor: form.scheduledFor,
      timeIn: form.timeIn,
      timeOut: form.timeOut,
      designation: form.designation,
      otherDesignation: form.otherDesignation.trim() || undefined,
    };
    if (shift && approved) {
      if (!reason.trim()) return;
      override.mutate({ id: shift.id, ...payload, reason: reason.trim() });
    } else if (shift) update.mutate({ id: shift.id, ...payload });
    else
      add.mutate({
        rosterPeriodId: detail.period.id,
        staffUserId: form.staffUserId,
        ...payload,
      });
  };
  const updateDate = (scheduledFor: string) => {
    setWarning("");
    const duty = isSunday(scheduledFor)
      ? availableShiftOptions(
          scheduledFor,
          detail.specialHours,
          form.designation
        ).find(option => option.value === "sunday_duty")
      : undefined;
    setForm(current => ({
      ...current,
      scheduledFor,
      ...(duty ? { timeIn: duty.timeIn, timeOut: duty.timeOut } : {}),
    }));
  };
  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {shift
              ? approved
                ? "Manager approved-duty override"
                : "Manager duty correction"
              : "Add duty on behalf of staff"}
          </DialogTitle>
          <DialogDescription>
            {approved
              ? "Explicit override: the corrected duty returns to pending review; the prior approval is retained in the audit history. For a non-destructive proposed change, use Request change on your own shift."
              : "Manager duty entries return to pending approval. This form does not add Day Off or Leave on behalf of another staff member."}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={event => {
            event.preventDefault();
            save();
          }}
        >
          {!shift && (
            <div className="space-y-2">
              <Label htmlFor="manager-staff">Staff member</Label>
              <select
                id="manager-staff"
                className={selectClass}
                value={form.staffUserId}
                onChange={event =>
                  setForm(current => ({
                    ...current,
                    staffUserId: Number(event.target.value),
                  }))
                }
              >
                {staff.map(member => (
                  <option key={member.id} value={member.id}>
                    {member.name ?? `Staff #${member.id}`}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="manager-date">Date</Label>
              <Input
                id="manager-date"
                type="date"
                min={dateKey(detail.period.startDate)}
                max={dateKey(detail.period.endDate)}
                value={form.scheduledFor}
                onChange={event => updateDate(event.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="manager-role">Designation</Label>
              <select
                id="manager-role"
                className={selectClass}
                value={form.designation}
                onChange={event => {
                  const designation = event.target.value;
                  const duty = isSunday(form.scheduledFor)
                    ? availableShiftOptions(
                        form.scheduledFor,
                        detail.specialHours,
                        designation
                      ).find(option => option.value === "sunday_duty")
                    : undefined;
                  setForm(current => ({
                    ...current,
                    designation,
                    ...(duty
                      ? { timeIn: duty.timeIn, timeOut: duty.timeOut }
                      : {}),
                  }));
                }}
              >
                {ROSTER_DESIGNATIONS.map(role => (
                  <option key={role} value={role}>
                    {designationLabel(role)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {form.designation === "others" && (
            <div className="space-y-2">
              <Label htmlFor="manager-other">Other designation</Label>
              <Input
                id="manager-other"
                required
                value={form.otherDesignation}
                onChange={event =>
                  setForm(current => ({
                    ...current,
                    otherDesignation: event.target.value,
                  }))
                }
              />
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="manager-in">Time in</Label>
              <Input
                id="manager-in"
                type="time"
                required
                value={form.timeIn}
                onChange={event =>
                  setForm(current => ({
                    ...current,
                    timeIn: event.target.value,
                  }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="manager-out">Time out</Label>
              <Input
                id="manager-out"
                type="time"
                required
                value={form.timeOut}
                onChange={event =>
                  setForm(current => ({
                    ...current,
                    timeOut: event.target.value,
                  }))
                }
              />
            </div>
          </div>
          {isSunday(form.scheduledFor) && (
            <p className="text-xs text-amber-900">
              Sunday duties must match the designation’s Sunday hours (normally
              12:00–22:30). Set exceptions in Special hours.
            </p>
          )}
          {warning && (
            <p
              role="alert"
              className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
            >
              {warning}
            </p>
          )}
          {approved && (
            <div className="space-y-2">
              <Label htmlFor="override-reason">
                Required correction reason
              </Label>
              <Textarea
                id="override-reason"
                required
                maxLength={500}
                value={reason}
                onChange={event => setReason(event.target.value)}
              />
            </div>
          )}
          <DialogFooter className="flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={pending || (approved && !reason.trim())}
            >
              {pending
                ? "Saving…"
                : approved
                  ? "Override & send to review"
                  : "Save duty for review"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
