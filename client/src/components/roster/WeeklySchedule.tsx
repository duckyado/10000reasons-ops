import React, { useEffect, useMemo, useState } from "react";
import {
  availableShiftOptions,
  dateRevision,
  resolveScheduleSelection,
  type ScheduleSelection,
} from "@shared/rosterMonthly";
import {
  dateKey,
  designationLabel,
  isSunday,
  ROSTER_DESIGNATIONS,
  rosterDateLabel,
} from "@shared/rosterRules";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { Copy, Lock, Send } from "lucide-react";
import {
  entryLabel,
  rosterWeeks,
  selectionFromShift,
  selectClass,
  STATUS_LABEL,
  STATUS_STYLE,
  weekLabel,
  type RosterDetail,
  type RosterShift,
} from "./model";

export function SelectionFields({
  selection,
  specialHours,
  onChange,
  disabled = false,
  requestOnly = false,
  id,
}: {
  selection: ScheduleSelection;
  specialHours: RosterDetail["specialHours"];
  onChange: (selection: ScheduleSelection) => void;
  disabled?: boolean;
  requestOnly?: boolean;
  id: string;
}) {
  const options = availableShiftOptions(
    selection.scheduledFor,
    specialHours,
    selection.designation ?? "barista"
  ).filter(option => !requestOnly || option.kind !== "leave");
  const selected = options.find(
    option => option.value === selection.fixedShift
  );
  const sundayDuty = selection.fixedShift === "sunday_duty";
  return (
    <div className="space-y-2">
      <Label htmlFor={`${id}-shift`}>
        Shift for {rosterDateLabel(selection.scheduledFor)}
      </Label>
      <select
        id={`${id}-shift`}
        className={selectClass}
        value={selection.fixedShift}
        disabled={disabled}
        onChange={event =>
          onChange({
            ...selection,
            fixedShift: event.target.value,
            designation:
              selection.designation &&
              ROSTER_DESIGNATIONS.includes(
                selection.designation as (typeof ROSTER_DESIGNATIONS)[number]
              )
                ? selection.designation
                : "barista",
          })
        }
      >
        <option value="">
          {requestOnly ? "Choose proposed shift" : "Skip — no new entry"}
        </option>
        {options.map(option => (
          <option key={option.value} value={option.value}>
            {option.label}
            {option.kind === "leave" ? " (schedule only)" : ""}
          </option>
        ))}
      </select>
      {isSunday(selection.scheduledFor) && (
        <p className="text-xs text-amber-800">
          Sunday: regular AM/PM/Utility shifts are not available. Choose Sunday
          Duty (12:00–22:30 unless special hours apply), Day Off
          {!requestOnly && ", or Leave"}.
        </p>
      )}
      {sundayDuty && (
        <>
          <Label htmlFor={`${id}-role`}>Sunday designation</Label>
          <select
            id={`${id}-role`}
            className={selectClass}
            disabled={disabled}
            value={selection.designation ?? "barista"}
            onChange={event =>
              onChange({ ...selection, designation: event.target.value })
            }
          >
            {ROSTER_DESIGNATIONS.map(role => (
              <option key={role} value={role}>
                {designationLabel(role)}
              </option>
            ))}
          </select>
          {selection.designation === "others" && (
            <>
              <Label htmlFor={`${id}-other`}>Other designation</Label>
              <Input
                id={`${id}-other`}
                disabled={disabled}
                value={selection.otherDesignation ?? ""}
                required
                onChange={event =>
                  onChange({
                    ...selection,
                    otherDesignation: event.target.value,
                  })
                }
              />
            </>
          )}
        </>
      )}
      {selected?.specialHoursId != null && (
        <p className="rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
          Special hours override:{" "}
          <strong>
            {selected.timeIn}–{selected.timeOut}
          </strong>
          . These date-specific hours replace the regular fixed shift for this
          choice.
        </p>
      )}
      {selection.fixedShift === "leave" && (
        <p className="text-xs text-muted-foreground">
          Schedule only. This does not file or approve an attendance leave
          request.
        </p>
      )}
    </div>
  );
}

export function WeeklySchedule({
  detail,
  userId,
  weekIndex,
  onWeekChange,
  onRequestChange,
}: {
  detail: RosterDetail;
  userId: number;
  weekIndex: number;
  onWeekChange: (index: number) => void;
  onRequestChange: (shift: RosterShift) => void;
}) {
  const utils = trpc.useUtils();
  const weeks = useMemo(() => rosterWeeks(detail.period), [detail.period]);
  const week = weeks[weekIndex] ?? weeks[0];
  const ownShifts = useMemo(
    () => detail.shifts.filter(shift => shift.staffUserId === userId),
    [detail.shifts, userId]
  );
  const [drafts, setDrafts] = useState<Record<string, ScheduleSelection>>({});
  // What each date showed when this week was opened, and its saved fingerprint.
  const [baseline, setBaseline] = useState<
    Record<string, { selection: ScheduleSelection; revision: string }>
  >({});
  const editable =
    detail.period.status === "open" && !detail.period.staffEditsLocked;
  const savedForDate = (date: string) =>
    ownShifts.filter(shift => dateKey(shift.scheduledFor) === date);
  const initialFor = (date: string): ScheduleSelection => {
    const saved = savedForDate(date);
    // Rejected entries are never prefilled as if they were a current choice.
    const existing =
      saved.find(shift => shift.status === "approved") ??
      saved.find(shift => shift.status !== "rejected");
    return existing
      ? selectionFromShift(existing, detail.specialHours)
      : { scheduledFor: date, fixedShift: "", designation: "barista" };
  };
  const resetWeek = () => {
    const initial: Record<string, ScheduleSelection> = {};
    const base: Record<string, { selection: ScheduleSelection; revision: string }> = {};
    for (const date of week?.dates ?? []) {
      initial[date] = initialFor(date);
      base[date] = { selection: initial[date], revision: dateRevision(savedForDate(date)) };
    }
    setDrafts(initial);
    setBaseline(base);
  };
  // Rebuild only when the week (or month) changes — a data refresh never wipes edits.
  useEffect(resetWeek, [week?.weekStart, detail.period.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = (date: string) => {
    const draft = drafts[date];
    const base = baseline[date]?.selection;
    if (!draft?.fixedShift) return false;
    return (
      !base ||
      draft.fixedShift !== base.fixedShift ||
      (draft.designation ?? "barista") !== (base.designation ?? "barista") ||
      (draft.otherDesignation ?? "") !== (base.otherDesignation ?? "")
    );
  };
  const submit = trpc.roster.submitWeek.useMutation({
    onSuccess: async result => {
      await utils.roster.detail.invalidate({
        rosterPeriodId: detail.period.id,
      });
      await utils.roster.listPeriods.invalidate();
      toast.success(
        `${result.ids.length} weekly selections submitted together for approval.`
      );
      resetWeek();
    },
    onError: error => toast.error(error.message),
  });
  const lockedForDate = (date: string) =>
    ownShifts.some(
      shift =>
        dateKey(shift.scheduledFor) === date &&
        (shift.status === "approved" ||
          (shift.status !== "rejected" && shift.specialHoursReviewRequired))
    );
  // Only dates the person actually changed are submitted.
  const changedDates = (week?.dates ?? []).filter(
    date => !lockedForDate(date) && changed(date)
  );
  const selections = changedDates.map(date => drafts[date]);
  const save = () => {
    if (!editable || !week || selections.length === 0) return;
    try {
      selections.forEach(selection =>
        resolveScheduleSelection(selection, detail.specialHours)
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Choose valid weekly shifts."
      );
      return;
    }
    submit.mutate({
      rosterPeriodId: detail.period.id,
      weekStart: week.weekStart,
      selections: changedDates.map(date => ({
        scheduledFor: date,
        fixedShift: drafts[date].fixedShift,
        ...(drafts[date].fixedShift === "sunday_duty"
          ? {
              designation: drafts[date].designation ?? "barista",
              otherDesignation: drafts[date].otherDesignation || undefined,
            }
          : {}),
        expectedRevision: baseline[date]?.revision ?? "none",
      })),
    });
  };
  const copyPrevious = () => {
    const previous = weeks[weekIndex - 1];
    if (!previous) return;
    setDrafts(current => {
      const next = { ...current };
      for (const date of week.dates) {
        if (lockedForDate(date)) continue;
        const day = new Date(`${date}T12:00:00Z`).getUTCDay();
        const sourceDate = previous.dates.find(
          value => new Date(`${value}T12:00:00Z`).getUTCDay() === day
        );
        const source = ownShifts.find(
          shift =>
            dateKey(shift.scheduledFor) === sourceDate &&
            shift.status !== "rejected"
        );
        if (!source) {
          next[date] = {
            scheduledFor: date,
            fixedShift: "",
            designation: "barista",
          };
          continue;
        }
        const choice = {
          ...selectionFromShift(source, detail.specialHours),
          scheduledFor: date,
        };
        // Copy codes, never source hours. Re-resolve against this date and Sunday role.
        if (
          !availableShiftOptions(
            date,
            detail.specialHours,
            choice.designation
          ).some(option => option.value === choice.fixedShift)
        )
          choice.fixedShift = "";
        next[date] = choice;
      }
      return next;
    });
    toast.info(
      "Previous week copied. Hours are recalculated for each destination date; review before submitting."
    );
  };
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:justify-between">
          <div>
            <CardTitle className="text-lg">Your weekly schedule</CardTitle>
            <CardDescription className="mt-1">
              Monday–Sunday, within this month. Submit 1–7 choices together;
              blank days are skipped, not deleted.
            </CardDescription>
          </div>
          <div className="space-y-1">
            <Label htmlFor="staff-week">Week</Label>
            <select
              id="staff-week"
              className={selectClass}
              value={weekIndex}
              onChange={event => onWeekChange(Number(event.target.value))}
            >
              {weeks.map((value, index) => (
                <option key={value.weekStart} value={index}>
                  {weekLabel(value)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {!editable && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {detail.period.status === "finalized"
              ? "This schedule is finalized."
              : "Staff input is locked by the Manager."}{" "}
            You can still request an emergency change to your existing entries.
            Original approvals stay in effect while a request is pending.
          </p>
        )}
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {week?.dates.map(date => {
            const existing =
              ownShifts.find(
                shift =>
                  dateKey(shift.scheduledFor) === date &&
                  shift.status === "approved"
              ) ??
              ownShifts.find(
                shift =>
                  dateKey(shift.scheduledFor) === date &&
                  shift.status !== "rejected"
              ) ??
              ownShifts.find(shift => dateKey(shift.scheduledFor) === date);
            const locked = existing?.status === "approved";
            const flagged = Boolean(
              existing?.status !== "rejected" &&
                existing?.specialHoursReviewRequired
            );
            const pendingRequest =
              existing &&
              detail.changeRequests.some(
                request =>
                  request.rosterShiftId === existing.id &&
                  request.status === "pending"
              );
            return (
              <section
                key={date}
                className={`min-w-0 space-y-3 rounded-xl border p-3 ${locked ? "border-emerald-200 bg-emerald-50/30" : "bg-muted/10"}`}
                aria-label={`Schedule ${date}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">
                    {rosterDateLabel(date)}
                  </h3>
                  {existing && (
                    <Badge
                      variant="outline"
                      className={STATUS_STYLE[existing.status]}
                    >
                      {STATUS_LABEL[existing.status]}
                    </Badge>
                  )}
                </div>
                {(locked || flagged) && existing ? (
                  <>
                    <Label htmlFor={`locked-${date}`}>
                      {locked
                        ? "Approved choice (locked)"
                        : "Current choice (special review required)"}
                    </Label>
                    <select
                      id={`locked-${date}`}
                      className={selectClass}
                      disabled
                      value="approved"
                    >
                      <option value="approved">{entryLabel(existing)}</option>
                    </select>
                    <p className="flex items-center gap-1 text-xs text-emerald-800">
                      <Lock className="h-3 w-3" />{" "}
                      {locked
                        ? "Approval stays unchanged until a request is approved."
                        : "Current entry is preserved and skipped from submission until Manager special review."}
                    </p>
                  </>
                ) : (
                  <SelectionFields
                    id={`week-${date}`}
                    selection={
                      drafts[date] ?? {
                        scheduledFor: date,
                        fixedShift: "",
                        designation: "barista",
                      }
                    }
                    specialHours={detail.specialHours}
                    disabled={!editable || submit.isPending}
                    onChange={selection =>
                      setDrafts(current => ({ ...current, [date]: selection }))
                    }
                  />
                )}
                {existing?.reviewerNote && (
                  <p className="break-words text-xs text-muted-foreground">
                    Manager note: {existing.reviewerNote}
                  </p>
                )}
                {existing?.specialHoursReviewRequired && (
                  <p className="rounded-md bg-amber-100 p-2 text-xs font-semibold text-amber-900">
                    {locked
                      ? "Previously approved — needs special review. Original approved hours remain."
                      : "Needs special hours review."}
                  </p>
                )}
                {existing && (locked || !editable) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={Boolean(pendingRequest)}
                    onClick={() => onRequestChange(existing)}
                  >
                    {pendingRequest
                      ? "Change request pending"
                      : "Request change"}
                  </Button>
                )}
              </section>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">
          Day Off and Leave are explicit non-duty schedule entries and do not
          count as coverage. Leave here is schedule-only, not attendance filing.
        </p>
        {editable && (
          <div className="flex flex-wrap justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={weekIndex === 0 || submit.isPending}
              onClick={copyPrevious}
            >
              <Copy className="mr-2 h-4 w-4" />
              Copy previous week
            </Button>
            <Button
              type="button"
              disabled={submit.isPending || selections.length === 0}
              onClick={save}
            >
              <Send className="mr-2 h-4 w-4" />
              {submit.isPending
                ? "Submitting week…"
                : `Submit week (${selections.length} selections)`}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function ChangeRequestDialog({
  detail,
  shift,
  onClose,
}: {
  detail: RosterDetail;
  shift: RosterShift;
  onClose: () => void;
}) {
  const utils = trpc.useUtils();
  const initial = selectionFromShift(shift, detail.specialHours);
  const [selection, setSelection] = useState<ScheduleSelection>({
    ...initial,
    fixedShift: initial.fixedShift === "leave" ? "day_off" : initial.fixedShift,
  });
  const [reason, setReason] = useState("");
  const request = trpc.roster.requestChange.useMutation({
    onSuccess: async () => {
      await utils.roster.detail.invalidate({
        rosterPeriodId: detail.period.id,
      });
      toast.success(
        "Change request sent. The current shift remains unchanged until approved."
      );
      onClose();
    },
    onError: error => toast.error(error.message),
  });
  const save = () => {
    if (
      !reason.trim() ||
      !selection.fixedShift ||
      selection.fixedShift === "leave"
    )
      return;
    try {
      resolveScheduleSelection(selection, detail.specialHours);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Choose a valid proposed shift."
      );
      return;
    }
    request.mutate({ shiftId: shift.id, selection, reason: reason.trim() });
  };
  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Request schedule change</DialogTitle>
          <DialogDescription>
            The current schedule stays in effect while the Manager reviews your
            request, including locked or finalized schedules.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={event => {
            event.preventDefault();
            save();
          }}
        >
          <p className="rounded-lg bg-muted p-3 text-sm">
            Current: <strong>{entryLabel(shift)}</strong> ·{" "}
            {rosterDateLabel(dateKey(shift.scheduledFor))}
          </p>
          <SelectionFields
            id="change-request"
            selection={selection}
            specialHours={detail.specialHours}
            onChange={setSelection}
            requestOnly
          />
          <div className="space-y-2">
            <Label htmlFor="change-reason">Emergency / reason (required)</Label>
            <Textarea
              id="change-reason"
              value={reason}
              onChange={event => setReason(event.target.value)}
              maxLength={500}
              required
              placeholder="Explain the emergency or reason for this change."
            />
          </div>
          <DialogFooter className="flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              disabled={
                request.isPending || !reason.trim() || !selection.fixedShift
              }
              type="submit"
            >
              {request.isPending ? "Sending…" : "Send change request"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
