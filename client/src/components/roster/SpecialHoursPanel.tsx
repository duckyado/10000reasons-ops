import React, { useState } from "react";
import { availableShiftOptions, inferFixedShift } from "@shared/rosterMonthly";
import {
  dateKey,
  designationLabel,
  isFixedRosterShiftCode,
  isSunday,
  ROSTER_DESIGNATIONS,
  rosterDateLabel,
} from "@shared/rosterRules";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import {
  entryLabel,
  selectClass,
  type RosterDetail,
  type RosterShift,
} from "./model";

function SpecialEntryReview({
  detail,
  shift,
  readOnly,
}: {
  detail: RosterDetail;
  shift: RosterShift;
  readOnly: boolean;
}) {
  const utils = trpc.useUtils();
  const [note, setNote] = useState("");
  const resolve = trpc.roster.resolveSpecialHoursReview.useMutation({
    onSuccess: async () => {
      await utils.roster.detail.invalidate({
        rosterPeriodId: detail.period.id,
      });
      toast.success("Special hours decision saved with audit note.");
    },
    onError: error => toast.error(error.message),
  });
  const option = availableShiftOptions(
    dateKey(shift.scheduledFor),
    detail.specialHours,
    shift.designation
  ).find(value => value.value === inferFixedShift(shift, detail.specialHours));
  return (
    <section className="space-y-3 rounded-xl border border-amber-300 bg-amber-50/30 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold">
            {shift.staffName ?? "Staff"} ·{" "}
            {rosterDateLabel(dateKey(shift.scheduledFor))}
          </p>
          <p className="text-sm">Current: {entryLabel(shift)}</p>
        </div>
        <Badge
          className="border-amber-300 bg-amber-100 text-amber-900"
          variant="outline"
        >
          {shift.status === "approved"
            ? "Previously approved — needs special review"
            : "Needs special review"}
        </Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        {option
          ? `New selectable hours: ${option.timeIn}–${option.timeOut}`
          : "No matching exception remains. Keep existing hours to acknowledge this review."}{" "}
        The existing approval and hours stay in effect until you explicitly
        apply a change.
      </p>
      {!readOnly && (
        <>
          <Label htmlFor={`special-note-${shift.id}`}>
            Decision note (required for either action)
          </Label>
          <Textarea
            id={`special-note-${shift.id}`}
            value={note}
            maxLength={500}
            onChange={event => setNote(event.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={resolve.isPending || !note.trim()}
              onClick={() =>
                resolve.mutate({
                  shiftId: shift.id,
                  applySpecial: false,
                  note: note.trim(),
                })
              }
            >
              Keep existing hours
            </Button>
            <Button
              disabled={resolve.isPending || !note.trim() || !option}
              onClick={() =>
                resolve.mutate({
                  shiftId: shift.id,
                  applySpecial: true,
                  note: note.trim(),
                })
              }
            >
              Apply special hours
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

export function SpecialHoursPanel({
  detail,
  readOnly,
}: {
  detail: RosterDetail;
  readOnly: boolean;
}) {
  const utils = trpc.useUtils();
  const [form, setForm] = useState({
    scheduledFor: dateKey(detail.period.startDate),
    fixedShift: isSunday(detail.period.startDate)
      ? "sunday_duty"
      : "morning_barista",
    designation: "",
    timeIn: isSunday(detail.period.startDate) ? "12:00" : "07:15",
    timeOut: isSunday(detail.period.startDate) ? "22:30" : "16:30",
    note: "",
  });
  const refresh = async () => {
    await utils.roster.detail.invalidate({ rosterPeriodId: detail.period.id });
  };
  const setSpecial = trpc.roster.setSpecialHours.useMutation({
    onSuccess: async () => {
      await refresh();
      toast.success(
        "Special hours saved. Affected existing entries need explicit review; approved hours are not silently replaced."
      );
      setForm(current => ({ ...current, note: "" }));
    },
    onError: error => toast.error(error.message),
  });
  const remove = trpc.roster.removeSpecialHours.useMutation({
    onSuccess: async () => {
      await refresh();
      toast.success(
        "Exception removed. Review affected entries without changing their original approval."
      );
    },
    onError: error => toast.error(error.message),
  });
  const options = availableShiftOptions(
    form.scheduledFor,
    [],
    form.designation || "barista"
  ).filter(option => option.kind === "duty");
  const flagged = detail.shifts.filter(
    shift => shift.specialHoursReviewRequired
  );
  const changeDate = (scheduledFor: string) => {
    if (!scheduledFor) return;
    const nextOptions = availableShiftOptions(
      scheduledFor,
      [],
      form.designation || "barista"
    ).filter(option => option.kind === "duty");
    const next =
      nextOptions.find(option => option.value === form.fixedShift) ??
      nextOptions[0];
    setForm(current => ({
      ...current,
      scheduledFor,
      fixedShift: next.value,
      timeIn: next.timeIn,
      timeOut: next.timeOut,
      designation: isSunday(scheduledFor) ? current.designation : "",
    }));
  };
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Date-specific special hours</CardTitle>
          <CardDescription>
            Exceptions replace selectable fixed hours on this date. Existing
            entries are flagged for review, never automatically overwritten.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!readOnly && (
            <form
              className="space-y-3 rounded-xl border bg-muted/10 p-3"
              onSubmit={event => {
                event.preventDefault();
                if (form.note.trim() && isFixedRosterShiftCode(form.fixedShift))
                  setSpecial.mutate({
                    ...form,
                    rosterPeriodId: detail.period.id,
                    fixedShift: form.fixedShift,
                    designation: isSunday(form.scheduledFor)
                      ? form.designation || undefined
                      : undefined,
                    note: form.note.trim(),
                  });
              }}
            >
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="special-date">Exception date</Label>
                  <Input
                    id="special-date"
                    type="date"
                    value={form.scheduledFor}
                    min={dateKey(detail.period.startDate)}
                    max={dateKey(detail.period.endDate)}
                    onChange={event => changeDate(event.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="special-shift">Fixed shift</Label>
                  <select
                    id="special-shift"
                    className={selectClass}
                    value={form.fixedShift}
                    onChange={event => {
                      const option = options.find(
                        value => value.value === event.target.value
                      )!;
                      setForm(current => ({
                        ...current,
                        fixedShift: option.value,
                        timeIn: option.timeIn,
                        timeOut: option.timeOut,
                      }));
                    }}
                  >
                    {options.map(option => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {isSunday(form.scheduledFor) && (
                <div className="space-y-2">
                  <Label htmlFor="special-role">
                    Sunday designation (optional)
                  </Label>
                  <select
                    id="special-role"
                    className={selectClass}
                    value={form.designation}
                    onChange={event =>
                      setForm(current => ({
                        ...current,
                        designation: event.target.value,
                      }))
                    }
                  >
                    <option value="">All Sunday designations</option>
                    {ROSTER_DESIGNATIONS.map(role => (
                      <option key={role} value={role}>
                        {designationLabel(role)}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-amber-900">
                    Sunday Duty only. A role-specific exception takes precedence
                    over the all-designation rule.
                  </p>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="special-in">Custom time in</Label>
                  <Input
                    id="special-in"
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
                  <Label htmlFor="special-out">Custom time out</Label>
                  <Input
                    id="special-out"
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
              <div className="space-y-2">
                <Label htmlFor="special-reason">Reason (required)</Label>
                <Textarea
                  id="special-reason"
                  value={form.note}
                  onChange={event =>
                    setForm(current => ({
                      ...current,
                      note: event.target.value,
                    }))
                  }
                  required
                  maxLength={500}
                />
              </div>
              <Button
                disabled={setSpecial.isPending || !form.note.trim()}
                type="submit"
              >
                {setSpecial.isPending ? "Saving…" : "Save special hours"}
              </Button>
            </form>
          )}
          {detail.specialHours.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No special-hour exceptions for this period.
            </p>
          ) : (
            <div className="space-y-2">
              {detail.specialHours.map(rule => (
                <div
                  className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
                  key={rule.id}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">
                      {rosterDateLabel(dateKey(rule.scheduledFor))} ·{" "}
                      {rule.fixedShift.replace(/_/g, " ")}{" "}
                      {rule.designation
                        ? `· ${designationLabel(rule.designation)}`
                        : ""}{" "}
                      · {rule.timeIn}–{rule.timeOut}
                    </p>
                    <p className="break-words text-xs text-muted-foreground">
                      {rule.note}
                    </p>
                  </div>
                  {!readOnly && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={remove.isPending}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Remove this special-hours rule? Existing hours remain unchanged and affected entries require review."
                          )
                        )
                          remove.mutate({ id: rule.id });
                      }}
                    >
                      Remove exception
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">
            Affected entries · {flagged.length}
          </CardTitle>
          <CardDescription>
            Previously approved entries keep their approved schedule until
            explicitly applied. Both decisions require an audit note.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {flagged.length ? (
            flagged.map(shift => (
              <SpecialEntryReview
                key={shift.id}
                detail={detail}
                shift={shift}
                readOnly={readOnly}
              />
            ))
          ) : (
            <p className="text-sm text-muted-foreground">
              No entries need special review.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
