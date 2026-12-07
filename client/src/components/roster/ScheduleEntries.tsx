import React, { useEffect, useMemo, useState } from "react";
import {
  dateKey,
  designationLabel,
  ROSTER_DESIGNATIONS,
  rosterDateLabel,
} from "@shared/rosterRules";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  entryKind,
  entryLabel,
  NEUTRAL_STYLE,
  POSITION_STYLE,
  selectClass,
  STATUS_LABEL,
  STATUS_STYLE,
  type RosterDetail,
  type RosterShift,
} from "./model";

export function ScheduleEntries({
  detail,
  userId,
  isManager,
  readOnly,
  selectedIds,
  onSelection,
  onReview,
  onManagerEdit,
  onRequestChange,
  onEditWeek,
}: {
  detail: RosterDetail;
  userId: number;
  isManager: boolean;
  readOnly: boolean;
  selectedIds: number[];
  onSelection: (ids: number[]) => void;
  onReview: (ids: number[]) => void;
  onManagerEdit: (shift: RosterShift) => void;
  onRequestChange: (shift: RosterShift) => void;
  onEditWeek: (shift: RosterShift) => void;
}) {
  const [filters, setFilters] = useState({
    status: "all",
    designation: "all",
    staff: "all",
    sort: "date_asc",
  });
  useEffect(() => onSelection([]), [filters]);
  const staffNames = Array.from(
    new Set(detail.shifts.map(shift => shift.staffName ?? "Unknown staff"))
  ).sort();
  const entries = useMemo(
    () =>
      [...detail.shifts]
        .filter(
          shift => filters.status === "all" || shift.status === filters.status
        )
        .filter(
          shift =>
            filters.designation === "all" ||
            shift.designation === filters.designation ||
            entryKind(shift) === filters.designation
        )
        .filter(
          shift =>
            filters.staff === "all" ||
            (shift.staffName ?? "Unknown staff") === filters.staff
        )
        .sort((first, second) => {
          const a = `${dateKey(first.scheduledFor)}-${first.timeIn}`,
            b = `${dateKey(second.scheduledFor)}-${second.timeIn}`;
          if (filters.sort === "date_desc") return b.localeCompare(a);
          if (filters.sort === "staff")
            return (
              (first.staffName ?? "").localeCompare(second.staffName ?? "") ||
              a.localeCompare(b)
            );
          if (filters.sort === "status")
            return (
              first.status.localeCompare(second.status) || a.localeCompare(b)
            );
          return a.localeCompare(b);
        }),
    [detail.shifts, filters]
  );
  const reviewable = entries.filter(
    shift => shift.status === "pending" && !shift.specialHoursReviewRequired
  );
  const allSelected =
    reviewable.length > 0 &&
    reviewable.every(shift => selectedIds.includes(shift.id));
  const updateFilter = (key: keyof typeof filters, value: string) =>
    setFilters(current => ({ ...current, [key]: value }));
  const openForManager = !readOnly && detail.period.status === "open";
  const openForStaff =
    !readOnly &&
    detail.period.status === "open" &&
    !detail.period.staffEditsLocked;
  return (
    <div className="space-y-3">
      <section className="space-y-3 rounded-xl border bg-card p-3">
        <h3 className="font-semibold">Schedule entries · {entries.length}</h3>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-1">
            <Label htmlFor="entry-status">Status</Label>
            <select
              id="entry-status"
              className={selectClass}
              value={filters.status}
              onChange={event => updateFilter("status", event.target.value)}
            >
              <option value="all">All statuses</option>
              <option value="pending">Awaiting approval</option>
              <option value="approved">Approved</option>
              <option value="rejected">Needs changes</option>
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="entry-role">Position / kind</Label>
            <select
              id="entry-role"
              className={selectClass}
              value={filters.designation}
              onChange={event =>
                updateFilter("designation", event.target.value)
              }
            >
              <option value="all">All positions & kinds</option>
              {ROSTER_DESIGNATIONS.map(role => (
                <option key={role} value={role}>
                  {designationLabel(role)}
                </option>
              ))}
              <option value="day_off">Day Off</option>
              <option value="leave">Leave (schedule only)</option>
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="entry-staff">Staff</Label>
            <select
              id="entry-staff"
              className={selectClass}
              value={filters.staff}
              onChange={event => updateFilter("staff", event.target.value)}
            >
              <option value="all">All staff</option>
              {staffNames.map(name => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="entry-sort">Order</Label>
            <select
              id="entry-sort"
              className={selectClass}
              value={filters.sort}
              onChange={event => updateFilter("sort", event.target.value)}
            >
              <option value="date_asc">Date: earliest first</option>
              <option value="date_desc">Date: latest first</option>
              <option value="staff">Staff name</option>
              <option value="status">Approval status</option>
            </select>
          </div>
        </div>
        {isManager && openForManager && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={allSelected}
                disabled={reviewable.length === 0}
                aria-label="Select visible pending shifts"
                onCheckedChange={checked =>
                  onSelection(
                    checked
                      ? Array.from(
                          new Set([
                            ...selectedIds,
                            ...reviewable.map(shift => shift.id),
                          ])
                        )
                      : selectedIds.filter(
                          id => !reviewable.some(shift => shift.id === id)
                        )
                  )
                }
              />
              Select visible pending entries ({reviewable.length})
            </label>
            <Button
              disabled={selectedIds.length === 0}
              onClick={() => onReview(selectedIds)}
            >
              Review selected ({selectedIds.length})
            </Button>
          </div>
        )}
      </section>
      {entries.length === 0 ? (
        <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
          No schedule entries match these filters.
        </p>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {entries.map(shift => {
            const own = shift.staffUserId === userId;
            const pendingRequest = detail.changeRequests.some(
              request =>
                request.rosterShiftId === shift.id &&
                request.status === "pending"
            );
            return (
              <article
                key={shift.id}
                className="space-y-3 rounded-xl border bg-card p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">
                      {shift.staffName ?? "Unknown staff"}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {rosterDateLabel(dateKey(shift.scheduledFor))}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {isManager &&
                      openForManager &&
                      shift.status === "pending" &&
                      !shift.specialHoursReviewRequired && (
                        <Checkbox
                          checked={selectedIds.includes(shift.id)}
                          aria-label={`Select ${shift.staffName ?? "staff"} ${dateKey(shift.scheduledFor)} shift`}
                          onCheckedChange={checked =>
                            onSelection(
                              checked
                                ? [...selectedIds, shift.id]
                                : selectedIds.filter(id => id !== shift.id)
                            )
                          }
                        />
                      )}
                    <Badge
                      variant="outline"
                      className={STATUS_STYLE[shift.status]}
                    >
                      {STATUS_LABEL[shift.status]}
                    </Badge>
                  </div>
                </div>
                <Badge
                  variant="outline"
                  className={`whitespace-normal text-left ${entryKind(shift) === "duty" ? (POSITION_STYLE[shift.designation] ?? POSITION_STYLE.others) : NEUTRAL_STYLE}`}
                >
                  {entryLabel(shift)}
                </Badge>
                <p className="text-xs text-muted-foreground">
                  Submitted by {shift.submittedByName ?? "Staff"}
                  {shift.reviewedByName
                    ? ` · Reviewed by ${shift.reviewedByName}`
                    : ""}
                </p>
                {shift.reviewerNote && (
                  <p className="break-words rounded-lg bg-muted/40 p-2 text-sm">
                    Manager note: {shift.reviewerNote}
                  </p>
                )}
                {shift.specialHoursReviewRequired && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs font-semibold text-amber-900">
                    {shift.status === "approved"
                      ? "Previously approved — needs special review. Original hours remain approved."
                      : "Needs special hours review before approval."}
                  </p>
                )}
                {!readOnly && (
                  <div className="flex flex-wrap gap-2">
                    {isManager &&
                      openForManager &&
                      entryKind(shift) === "duty" &&
                      !shift.specialHoursReviewRequired && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onManagerEdit(shift)}
                        >
                          {shift.status === "approved"
                            ? "Manager override"
                            : "Manager edit duty"}
                        </Button>
                      )}
                    {isManager &&
                      openForManager &&
                      shift.status === "pending" &&
                      !shift.specialHoursReviewRequired && (
                        <Button size="sm" onClick={() => onReview([shift.id])}>
                          Review entry
                        </Button>
                      )}
                    {own &&
                      shift.status !== "approved" &&
                      openForStaff &&
                      !shift.specialHoursReviewRequired && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => onEditWeek(shift)}
                        >
                          Edit in weekly selection
                        </Button>
                      )}
                    {own && (shift.status === "approved" || !openForStaff) && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={pendingRequest}
                        onClick={() => onRequestChange(shift)}
                      >
                        {pendingRequest
                          ? "Change request pending"
                          : "Request change"}
                      </Button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
