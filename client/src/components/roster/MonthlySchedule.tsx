import React, { useMemo, useState } from "react";
import {
  resolveScheduleSelection,
  type ScheduleSelection,
} from "@shared/rosterMonthly";
import { dateKey, rosterDateLabel } from "@shared/rosterRules";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Lock, Send } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { SelectionFields } from "./WeeklySchedule";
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
  type RosterStaff,
} from "./model";

type MonthlyScheduleProps = {
  detail: RosterDetail;
  userId: number;
  managerOnBehalf?: boolean;
  onRequestChange?: (shift: RosterShift) => void;
};

export function MonthlySchedule(props: MonthlyScheduleProps) {
  // Drafts belong to one person and month, never to the currently viewed week.
  return (
    <MonthEditor key={`${props.detail.period.id}-${props.userId}`} {...props} />
  );
}

function MonthEditor({
  detail,
  userId,
  managerOnBehalf = false,
  onRequestChange,
}: MonthlyScheduleProps) {
  const utils = trpc.useUtils();
  const weeks = useMemo(() => rosterWeeks(detail.period), [detail.period]);
  const ownShifts = useMemo(
    () => detail.shifts.filter(shift => shift.staffUserId === userId),
    [detail.shifts, userId]
  );
  // Only locally changed dates are drafts; refreshed server entries remain current.
  const [drafts, setDrafts] = useState<Record<string, ScheduleSelection>>({});
  const editable =
    detail.period.status === "open" &&
    (managerOnBehalf || !detail.period.staffEditsLocked);
  const archived = detail.period.status === "archived";
  const shiftsForDate = (date: string) =>
    ownShifts.filter(shift => dateKey(shift.scheduledFor) === date);
  const protectedShift = (date: string) =>
    shiftsForDate(date).find(shift => shift.status === "approved") ??
    shiftsForDate(date).find(
      shift => shift.status !== "rejected" && shift.specialHoursReviewRequired
    );
  const existingForDate = (date: string) =>
    protectedShift(date) ??
    shiftsForDate(date).find(shift => shift.status !== "rejected") ??
    shiftsForDate(date)[0];
  const selectionForDate = (date: string) =>
    drafts[date] ??
    (existingForDate(date)
      ? selectionFromShift(existingForDate(date)!, detail.specialHours)
      : { scheduledFor: date, fixedShift: "", designation: "barista" });
  const selections = weeks
    .flatMap(week => week.dates)
    .filter(date => !protectedShift(date))
    .map(selectionForDate)
    .filter(selection => Boolean(selection.fixedShift));
  const onSuccess = async (result: { ids: number[] }) => {
    await utils.roster.detail.invalidate({ rosterPeriodId: detail.period.id });
    await utils.roster.listPeriods.invalidate();
    setDrafts({});
    toast.success(
      `${result.ids.length} monthly selections submitted together for approval.`
    );
  };
  const onError = (error: { message: string }) => toast.error(error.message);
  const submit = trpc.roster.submitMonth.useMutation({ onSuccess, onError });
  const managerSubmit = trpc.roster.managerSubmitMonth.useMutation({
    onSuccess,
    onError,
  });
  const pending = managerOnBehalf ? managerSubmit.isPending : submit.isPending;
  const save = () => {
    if (!editable || pending || selections.length === 0) return;
    try {
      selections.forEach(selection =>
        resolveScheduleSelection(selection, detail.specialHours)
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Choose valid monthly shifts."
      );
      return;
    }
    const input = { rosterPeriodId: detail.period.id, selections };
    if (managerOnBehalf)
      managerSubmit.mutate({ ...input, staffUserId: userId });
    else submit.mutate(input);
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">
          {managerOnBehalf
            ? "Monthly schedule for selected staff"
            : "Your monthly schedule"}
        </CardTitle>
        <CardDescription>
          All dates in {detail.period.label}, grouped Monday–Sunday. Choose a
          whole month or just a few dates, then submit once. Blank days are
          skipped, not deleted. Approved and special-review entries stay
          unchanged.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {!editable && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {archived
              ? "Read-only archive. No submissions or changes are available."
              : detail.period.status === "finalized"
                ? "This schedule is finalized. Ask the Manager to reopen it before adding schedules."
                : "Staff input is locked by the Manager."}
            {!managerOnBehalf &&
              !archived &&
              " You can still request an emergency change to existing entries; original approvals remain in effect."}
          </p>
        )}
        {managerOnBehalf && editable && detail.period.staffEditsLocked && (
          <p className="rounded-lg border bg-muted/40 p-3 text-sm">
            Staff input is locked. As Manager, you can still add schedules on
            behalf of staff while this month is open. Approved and
            special-review entries remain protected.
          </p>
        )}
        {weeks.map((week, index) => (
          <div key={week.weekStart} className="space-y-3">
            <h3 className="border-b pb-2 text-sm font-semibold">
              Week {index + 1} · {weekLabel(week)}
            </h3>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {week.dates.map(date => {
                const existing = existingForDate(date);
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
                const id = `month-${detail.period.id}-${userId}-${date}`;
                return (
                  <section
                    key={date}
                    aria-label={`Schedule ${date}`}
                    className={`min-w-0 space-y-3 rounded-xl border p-3 ${locked ? "border-emerald-200 bg-emerald-50/30" : "bg-muted/10"}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold">
                        {rosterDateLabel(date)}
                      </h4>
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
                        <Label htmlFor={`${id}-locked`}>
                          {locked
                            ? "Approved choice (locked)"
                            : "Current choice (special review required)"}
                        </Label>
                        <select
                          id={`${id}-locked`}
                          className={selectClass}
                          disabled
                          value="preserved"
                        >
                          <option value="preserved">
                            {entryLabel(existing)}
                          </option>
                        </select>
                        <p className="flex items-center gap-1 text-xs text-emerald-800">
                          <Lock className="h-3 w-3" /> Preserved and skipped
                          from submission.
                        </p>
                      </>
                    ) : (
                      <SelectionFields
                        id={id}
                        selection={selectionForDate(date)}
                        specialHours={detail.specialHours}
                        disabled={!editable || pending}
                        onChange={selection =>
                          setDrafts(current => ({
                            ...current,
                            [date]: selection,
                          }))
                        }
                      />
                    )}
                    {existing?.reviewerNote && (
                      <p className="break-words text-xs text-muted-foreground">
                        Manager note: {existing.reviewerNote}
                      </p>
                    )}
                    {flagged && (
                      <p className="rounded-md bg-amber-100 p-2 text-xs font-semibold text-amber-900">
                        {locked
                          ? "Previously approved — needs special review. Original approved hours remain."
                          : "Needs special hours review."}
                      </p>
                    )}
                    {!archived &&
                      onRequestChange &&
                      existing &&
                      (locked || flagged || !editable) && (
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
          </div>
        ))}
        <p className="text-xs text-muted-foreground">
          Day Off and Leave are explicit non-duty schedule entries and do not
          count as coverage. Leave here is schedule-only, not attendance filing.
          Submissions await Manager approval.
        </p>
        {editable && (
          <div className="flex justify-end">
            <Button
              type="button"
              disabled={pending || selections.length === 0}
              onClick={save}
            >
              <Send className="mr-2 h-4 w-4" />
              {pending
                ? "Submitting month…"
                : `Submit ${managerOnBehalf ? "staff " : ""}month (${selections.length} selections)`}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function ManagerMonthlySchedule({
  detail,
  staff,
}: {
  detail: RosterDetail;
  staff: RosterStaff[];
}) {
  const [staffUserId, setStaffUserId] = useState("");
  // listStaff is Manager-only and returns approved accounts only.
  const selected = staff.find(member => member.id === Number(staffUserId));
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Add schedules for staff</CardTitle>
          <CardDescription>
            Select an approved staff account, then enter all month dates or a
            few dates on their behalf. Duty, Day Off, and schedule-only Leave
            use the same rules as staff input.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Label htmlFor="monthly-manager-staff">Approved staff member</Label>
          <select
            id="monthly-manager-staff"
            className={selectClass}
            value={staffUserId}
            onChange={event => setStaffUserId(event.target.value)}
          >
            <option value="">Choose staff member</option>
            {staff.map(member => (
              <option key={member.id} value={member.id}>
                {member.name ?? `Staff #${member.id}`}
              </option>
            ))}
          </select>
          {staff.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No approved staff accounts are available.
            </p>
          )}
          {detail.period.status === "finalized" && (
            <p className="text-sm text-amber-900">
              This month is finalized. Use Reopen for staff input in the Manager
              workspace before adding schedules.
            </p>
          )}
          {detail.period.status === "archived" && (
            <p className="text-sm text-muted-foreground">
              Archived schedules are read-only.
            </p>
          )}
        </CardContent>
      </Card>
      {selected && (
        <MonthlySchedule detail={detail} userId={selected.id} managerOnBehalf />
      )}
    </div>
  );
}
