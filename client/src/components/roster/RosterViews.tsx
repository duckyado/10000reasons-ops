import React, { useMemo, useState } from "react";
import {
  dateKey,
  designationLabel,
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
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import {
  entryKind,
  entryLabel,
  NEUTRAL_STYLE,
  POSITION_STYLE,
  rosterWeeks,
  selectClass,
  snapshotLabel,
  STATUS_LABEL,
  STATUS_STYLE,
  weekLabel,
  type ChangeRequest,
  type RosterDetail,
} from "./model";

export function RosterBoard({
  detail,
  weekIndex,
  onWeekChange,
}: {
  detail: RosterDetail;
  weekIndex: number;
  onWeekChange: (index: number) => void;
}) {
  const weeks = useMemo(() => rosterWeeks(detail.period), [detail.period]);
  const week = weeks[weekIndex] ?? weeks[0];
  const visible = detail.shifts.filter(shift => shift.status !== "rejected");
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-muted-foreground">Positions</span>
          {ROSTER_DESIGNATIONS.map(role => (
            <Badge
              key={role}
              variant="outline"
              className={POSITION_STYLE[role]}
            >
              {designationLabel(role)}
            </Badge>
          ))}
          <Badge variant="outline" className={NEUTRAL_STYLE}>
            Day Off / Leave · no coverage
          </Badge>
        </div>
        <div className="space-y-1">
          <Label htmlFor="board-week">Board week</Label>
          <select
            id="board-week"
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
      <p className="text-xs text-muted-foreground">
        Rejected entries are hidden. Proposed change requests are not displayed
        here until approved. Coverage counts include duties only.
      </p>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {week?.dates.map(date => {
          const entries = visible.filter(
            shift => dateKey(shift.scheduledFor) === date
          );
          const coverage = entries.filter(
            shift => entryKind(shift) === "duty"
          ).length;
          return (
            <Card
              key={date}
              className={isSunday(date) ? "border-amber-300" : ""}
            >
              <CardHeader className="border-b bg-muted/20 p-3">
                <CardTitle className="text-sm">
                  {rosterDateLabel(date)}
                  {isSunday(date) && (
                    <span className="ml-2 text-amber-800">Sunday</span>
                  )}
                </CardTitle>
                <CardDescription>
                  {coverage} duty{" "}
                  {coverage === 1 ? "assignment" : "assignments"} ·{" "}
                  {entries.length - coverage} non-duty
                </CardDescription>
              </CardHeader>
              <CardContent className="min-h-28 space-y-2 p-3">
                {entries.length ? (
                  entries.map(shift => (
                    <div
                      key={shift.id}
                      className={`space-y-1 rounded-lg border p-2 text-xs ${entryKind(shift) === "duty" ? (POSITION_STYLE[shift.designation] ?? POSITION_STYLE.others) : NEUTRAL_STYLE}`}
                    >
                      <p className="break-words font-semibold">
                        {shift.staffName ?? "Staff"}
                      </p>
                      <p>{entryLabel(shift)}</p>
                      <p className="text-[11px] opacity-80">
                        {STATUS_LABEL[shift.status]}
                      </p>
                      {shift.specialHoursId != null && (
                        <p className="font-semibold">Special hours applied</p>
                      )}
                      {shift.specialHoursReviewRequired && (
                        <p className="rounded bg-amber-100 p-1 font-semibold text-amber-900">
                          {shift.status === "approved"
                            ? "Approved — needs special review; original hours"
                            : "Needs special hours review"}
                        </p>
                      )}
                    </div>
                  ))
                ) : (
                  <p className="py-4 text-center text-xs text-muted-foreground">
                    No entries yet
                  </p>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

function RequestCard({
  detail,
  request,
  manager,
  readOnly,
}: {
  detail: RosterDetail;
  request: ChangeRequest;
  manager: boolean;
  readOnly: boolean;
}) {
  const utils = trpc.useUtils();
  const [note, setNote] = useState("");
  const review = trpc.roster.reviewChangeRequest.useMutation({
    onSuccess: async () => {
      await utils.roster.detail.invalidate({
        rosterPeriodId: detail.period.id,
      });
      toast.success(
        "Change request reviewed. Only approved changes replace the current schedule."
      );
    },
    onError: error => toast.error(error.message),
  });
  return (
    <section className="space-y-3 rounded-xl border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold">{request.requesterName ?? "Staff"}</p>
          <p className="text-xs text-muted-foreground">
            {new Date(request.createdAt).toLocaleString()}
          </p>
        </div>
        <Badge variant="outline" className={STATUS_STYLE[request.status]}>
          {STATUS_LABEL[request.status]}
        </Badge>
      </div>
      <div className="grid gap-2 md:grid-cols-2">
        <div className="rounded-lg bg-muted/50 p-3">
          <p className="text-xs font-semibold text-muted-foreground">
            Original schedule
          </p>
          <p className="mt-1 text-sm">{snapshotLabel(request.originalShift)}</p>
        </div>
        <div className="rounded-lg border border-primary/20 bg-primary/5 p-3">
          <p className="text-xs font-semibold text-primary">
            Proposed — not on board until approved
          </p>
          <p className="mt-1 text-sm">{snapshotLabel(request.proposedShift)}</p>
        </div>
      </div>
      <p className="break-words text-sm">
        <strong>Emergency / reason:</strong> {request.reason}
      </p>
      {request.reviewerNote && (
        <p className="break-words text-sm text-muted-foreground">
          Manager note: {request.reviewerNote}
        </p>
      )}
      {request.reviewerName && (
        <p className="text-xs text-muted-foreground">
          Reviewed by {request.reviewerName}
        </p>
      )}
      {manager && !readOnly && request.status === "pending" && (
        <>
          <Label htmlFor={`request-review-${request.id}`}>
            Decision note (required to decline)
          </Label>
          <Textarea
            id={`request-review-${request.id}`}
            value={note}
            maxLength={500}
            onChange={event => setNote(event.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="destructive"
              disabled={review.isPending || !note.trim()}
              onClick={() =>
                review.mutate({
                  id: request.id,
                  approved: false,
                  note: note.trim(),
                })
              }
            >
              Decline request
            </Button>
            <Button
              disabled={review.isPending}
              onClick={() =>
                review.mutate({
                  id: request.id,
                  approved: true,
                  note: note.trim() || undefined,
                })
              }
            >
              Approve request
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

export function ChangeRequestsPanel({
  detail,
  userId,
  isManager,
  readOnly,
}: {
  detail: RosterDetail;
  userId: number;
  isManager: boolean;
  readOnly: boolean;
}) {
  const requests = detail.changeRequests.filter(
    request => isManager || request.requestedById === userId
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">
          {isManager ? "Team change requests" : "Your change requests"}
        </CardTitle>
        <CardDescription>
          Original approvals remain valid while requests await review. Only the
          requester and Manager can view proposed changes.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {requests.length ? (
          requests.map(request => (
            <RequestCard
              key={request.id}
              detail={detail}
              request={request}
              manager={isManager}
              readOnly={readOnly}
            />
          ))
        ) : (
          <p className="py-4 text-sm text-muted-foreground">
            No change requests for this period.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
