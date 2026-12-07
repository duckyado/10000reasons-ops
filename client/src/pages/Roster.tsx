import AppLayout from "@/components/AppLayout";
import { useAuth } from "@/_core/hooks/useAuth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ChangeRequestDialog,
  WeeklySchedule,
} from "@/components/roster/WeeklySchedule";
import {
  ManagerMonthlySchedule,
  MonthlySchedule,
} from "@/components/roster/MonthlySchedule";
import {
  BulkReviewDialog,
  ManagerDutyDialog,
  PeriodDialog,
} from "@/components/roster/ManagerForms";
import {
  ChangeRequestsPanel,
  RosterBoard,
} from "@/components/roster/RosterViews";
import { SpecialHoursPanel } from "@/components/roster/SpecialHoursPanel";
import { ScheduleEntries } from "@/components/roster/ScheduleEntries";
import {
  entryKind,
  rosterWeeks,
  type RosterShift,
} from "@/components/roster/model";
import { trpc } from "@/lib/trpc";
import {
  buildCoverageWarnings,
  canFinalizeRoster,
  coverageWarningText,
  dateKey,
  defaultCoverageRules,
  findPersonalShiftConflicts,
  rosterDateLabel,
  rosterExportFilename,
  rosterStatusLabel,
  rosterSummary,
  totalApprovedHours,
} from "@shared/rosterRules";
import {
  Archive,
  CalendarDays,
  CheckCircle2,
  Download,
  Lock,
  LockOpen,
  Plus,
} from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import * as XLSX from "xlsx";

export default function Roster() {
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const isManager = user?.role === "manager";
  const userId = user?.id ?? 0;
  const canExport = isManager || user?.role === "head_chef";
  const [includeArchived, setIncludeArchived] = useState(false);
  const [periodId, setPeriodId] = useState<number | null>(null);
  const [weekIndex, setWeekIndex] = useState(0);
  const [tab, setTab] = useState(isManager ? "board" : "mine");
  const [showCreate, setShowCreate] = useState(false);
  const [managerTarget, setManagerTarget] = useState<
    RosterShift | "new" | null
  >(null);
  const [requestTarget, setRequestTarget] = useState<RosterShift | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [reviewIds, setReviewIds] = useState<number[] | null>(null);
  const periodsQuery = trpc.roster.listPeriods.useQuery({
    includeArchived: isManager && includeArchived,
  });
  const periods = periodsQuery.data ?? [];
  const visiblePeriods = periods.filter(
    period => period.status !== "archived" || (isManager && includeArchived)
  );
  const rulesQuery = trpc.roster.listCoverageRules.useQuery();
  const staffQuery = trpc.roster.listStaff.useQuery(undefined, {
    enabled: isManager,
  });
  useEffect(() => {
    if (periodsQuery.isLoading) return;
    if (!visiblePeriods.some(period => period.id === periodId)) {
      setPeriodId(
        visiblePeriods.find(period => period.status === "open")?.id ??
          visiblePeriods[0]?.id ??
          null
      );
    }
  }, [
    periodsQuery.data,
    periodsQuery.isLoading,
    periodId,
    includeArchived,
    isManager,
  ]);
  useEffect(() => {
    setWeekIndex(0);
    setTab(isManager ? "board" : "mine");
    setSelectedIds([]);
    setReviewIds(null);
    setManagerTarget(null);
    setRequestTarget(null);
  }, [periodId, isManager]);
  const detailQuery = trpc.roster.detail.useQuery(
    { rosterPeriodId: periodId ?? -1 },
    { enabled: periodId !== null }
  );
  const detail = detailQuery.data;
  const period = detail?.period;
  const archived = period?.status === "archived";
  const staffOpen = period?.status === "open" && !period.staffEditsLocked;
  const refresh = async () => {
    if (periodId !== null)
      await utils.roster.detail.invalidate({ rosterPeriodId: periodId });
    await utils.roster.listPeriods.invalidate();
  };
  const mutationError = (error: { message: string }) =>
    toast.error(error.message);
  const finalize = trpc.roster.finalizePeriod.useMutation({
    onSuccess: async () => {
      await refresh();
      toast.success("Monthly schedule finalized.");
    },
    onError: mutationError,
  });
  const reopen = trpc.roster.reopenFinalizedPeriod.useMutation({
    onSuccess: async () => {
      await refresh();
      toast.success("Schedule reopened for staff monthly input.");
    },
    onError: mutationError,
  });
  const lock = trpc.roster.setStaffEditLock.useMutation({
    onSuccess: async result => {
      await refresh();
      toast.success(
        result.locked
          ? "Staff input locked; emergency requests remain available."
          : "Staff input unlocked."
      );
    },
    onError: mutationError,
  });
  const exportDtr = trpc.roster.exportDtrSchedule.useMutation({
    onSuccess: result => {
      const book = XLSX.utils.book_new();
      // Use the server's clean approved schedule rows, never append status or calculated hours.
      XLSX.utils.book_append_sheet(
        book,
        XLSX.utils.json_to_sheet(result.dtrRows),
        "DTR Schedule"
      );
      XLSX.writeFile(book, rosterExportFilename(result.rosterLabel));
      toast.success("DTR schedule downloaded.");
    },
    onError: mutationError,
  });
  const shifts = detail?.shifts ?? [];
  const normalizedDuty = useMemo(
    () =>
      shifts
        .filter(shift => entryKind(shift) === "duty")
        .map(shift => ({
          ...shift,
          scheduledFor: dateKey(shift.scheduledFor),
        })),
    [detail?.shifts]
  );
  const summary = rosterSummary(shifts);
  const safeRules = rulesQuery.data?.length
    ? rulesQuery.data
    : defaultCoverageRules();
  const conflicts = findPersonalShiftConflicts(normalizedDuty);
  const warnings = buildCoverageWarnings(normalizedDuty, safeRules);
  const flaggedCount = shifts.filter(
    shift => shift.specialHoursReviewRequired
  ).length;
  const pendingRequests =
    detail?.changeRequests.filter(
      request =>
        request.status === "pending" &&
        (isManager || request.requestedById === userId)
    ).length ?? 0;
  const activeIds = selectedIds.filter(id =>
    shifts.some(
      shift =>
        shift.id === id &&
        shift.status === "pending" &&
        !shift.specialHoursReviewRequired
    )
  );
  const editInWeek = (shift: RosterShift) => {
    if (!period) return;
    const index = rosterWeeks(period).findIndex(week =>
      week.dates.includes(dateKey(shift.scheduledFor))
    );
    setWeekIndex(Math.max(0, index));
    setTab("weekly");
  };

  return (
    <AppLayout>
      <div className="space-y-5 p-4 sm:p-6">
        <header className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-primary">
              <CalendarDays className="h-5 w-5" />
              Monthly schedule & DTR planning
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">
              Staff Schedules
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Plan a calendar month in Monday–Sunday weeks. Approved shifts stay
              locked; emergency changes need a separate Manager decision.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {period && canExport && (
              <Button
                variant="outline"
                disabled={exportDtr.isPending}
                onClick={() => exportDtr.mutate({ rosterPeriodId: period.id })}
              >
                <Download className="mr-2 h-4 w-4" />
                {exportDtr.isPending ? "Preparing…" : "Export DTR schedule"}
              </Button>
            )}
            {isManager && (
              <Button onClick={() => setShowCreate(true)}>
                <Plus className="mr-2 h-4 w-4" />
                Open monthly schedule
              </Button>
            )}
          </div>
        </header>
        {isManager && (
          <label className="flex w-fit items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm">
            <Checkbox
              checked={includeArchived}
              onCheckedChange={checked => setIncludeArchived(checked === true)}
              aria-label="Show archived schedules"
            />
            <Archive className="h-4 w-4" />
            Show archived schedules (read-only)
          </label>
        )}
        {periodsQuery.error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"
          >
            Unable to load schedules: {periodsQuery.error.message}
            <Button
              className="ml-2"
              variant="outline"
              size="sm"
              onClick={() => periodsQuery.refetch()}
            >
              Retry
            </Button>
          </div>
        )}
        {periodsQuery.isLoading ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              Loading monthly schedules…
            </CardContent>
          </Card>
        ) : !periodsQuery.error && visiblePeriods.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="space-y-2 py-10 text-center">
              <h2 className="font-semibold">No active monthly schedules</h2>
              <p className="text-sm text-muted-foreground">
                {isManager
                  ? "Open a calendar month for staff to submit monthly choices, or view archived schedules."
                  : "Ask your Manager to open the next monthly schedule. Old schedules are archived and hidden."}
              </p>
            </CardContent>
          </Card>
        ) : (
          <>
            <nav
              className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3"
              aria-label="Schedule months"
            >
              {visiblePeriods.map(item => (
                <button
                  type="button"
                  key={item.id}
                  aria-pressed={item.id === periodId}
                  onClick={() => setPeriodId(item.id)}
                  className={`min-w-0 rounded-xl border p-3 text-left transition-colors ${item.id === periodId ? "border-primary bg-primary/5" : "bg-card hover:border-primary/40"}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="break-words font-semibold">
                      {item.label}
                    </span>
                    <Badge variant="outline">
                      {item.status === "open"
                        ? "Open"
                        : item.status === "finalized"
                          ? "Finalized"
                          : "Archived · read-only"}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {rosterDateLabel(dateKey(item.startDate))} –{" "}
                    {rosterDateLabel(dateKey(item.endDate))}
                  </p>
                </button>
              ))}
            </nav>
            {detailQuery.error ? (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900"
              >
                Unable to load this schedule: {detailQuery.error.message}
                <Button
                  variant="outline"
                  className="ml-2"
                  onClick={() => detailQuery.refetch()}
                >
                  Retry
                </Button>
              </div>
            ) : detailQuery.isLoading || !detail || !period ? (
              <Card>
                <CardContent className="py-10 text-center text-sm text-muted-foreground">
                  Loading schedule details…
                </CardContent>
              </Card>
            ) : (
              <>
                <Card className="border-primary/20 bg-primary/[0.03]">
                  <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <CardTitle>{period.label}</CardTitle>
                        <CardDescription className="mt-1">
                          {archived
                            ? "Historical archive. All schedule and review controls are read-only."
                            : staffOpen
                              ? "Monthly staff input is open. The Manager may lock submissions at any time."
                              : "New staff submissions are paused. Request change remains available for existing entries."}
                        </CardDescription>
                      </div>
                      <Badge variant="outline">
                        {rosterStatusLabel(period.status)}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div
                      className={`grid grid-cols-2 gap-3 ${isManager ? "xl:grid-cols-5" : ""}`}
                    >
                      {[
                        {
                          label: "Staff input",
                          value: archived
                            ? "Archived"
                            : staffOpen
                              ? "Open"
                              : period.status === "finalized"
                                ? "Finalized"
                                : "Locked",
                        },
                        { label: "Schedule entries", value: summary.total },
                        { label: "Awaiting approval", value: summary.pending },
                        { label: "Approved entries", value: summary.approved },
                        {
                          label: "Approved duty hours",
                          value: totalApprovedHours(normalizedDuty),
                        },
                      ]
                        .filter(
                          stat =>
                            isManager ||
                            stat.label === "Staff input" ||
                            stat.label === "Awaiting approval"
                        )
                        .map(stat => (
                          <div
                            className="rounded-lg border bg-card p-3"
                            key={stat.label}
                          >
                            <p className="text-xs text-muted-foreground">
                              {stat.label}
                            </p>
                            <p className="mt-1 text-lg font-semibold">
                              {stat.value}
                            </p>
                          </div>
                        ))}
                    </div>
                  </CardContent>
                </Card>
                {archived && (
                  <p className="rounded-xl border bg-muted/40 p-4 text-sm">
                    <strong>Read-only archive.</strong> No submissions, changes,
                    approvals, special-hours edits, unlocking, or reopening are
                    available.
                  </p>
                )}
                {isManager && !archived && (
                  <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
                    <div>
                      <h2 className="font-semibold">
                        Manager review workspace
                      </h2>
                      <p className="text-sm text-muted-foreground">
                        Add schedules for staff, review monthly selections,
                        resolve special-hour flags, and decide change requests.
                        Original approvals are preserved until a change is
                        explicitly applied.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        onClick={() => setTab("staff-month")}
                      >
                        <Plus className="mr-2 h-4 w-4" />
                        Add schedules for staff
                      </Button>
                      {period.status === "open" && (
                        <>
                          <Button
                            variant="outline"
                            disabled={lock.isPending}
                            onClick={() =>
                              lock.mutate({
                                rosterPeriodId: period.id,
                                locked: !period.staffEditsLocked,
                              })
                            }
                          >
                            {period.staffEditsLocked ? (
                              <LockOpen className="mr-2 h-4 w-4" />
                            ) : (
                              <Lock className="mr-2 h-4 w-4" />
                            )}
                            {period.staffEditsLocked
                              ? "Unlock staff input"
                              : "Lock staff input"}
                          </Button>
                          <Button
                            variant="outline"
                            onClick={() => setManagerTarget("new")}
                          >
                            <Plus className="mr-2 h-4 w-4" />
                            Add duty for staff
                          </Button>
                          <Button
                            disabled={activeIds.length === 0}
                            onClick={() => setReviewIds(activeIds)}
                          >
                            Review selected ({activeIds.length})
                          </Button>
                          {canFinalizeRoster(period.status, shifts) &&
                            flaggedCount === 0 &&
                            pendingRequests === 0 && (
                              <Button
                                disabled={finalize.isPending}
                                className="bg-emerald-700 hover:bg-emerald-800 text-white"
                                onClick={() =>
                                  finalize.mutate({ rosterPeriodId: period.id })
                                }
                              >
                                <CheckCircle2 className="mr-2 h-4 w-4" />
                                Finalize month
                              </Button>
                            )}
                        </>
                      )}
                      {period.status === "finalized" && (
                        <Button
                          variant="outline"
                          disabled={reopen.isPending}
                          onClick={() =>
                            reopen.mutate({ rosterPeriodId: period.id })
                          }
                        >
                          <LockOpen className="mr-2 h-4 w-4" />
                          Reopen for staff input
                        </Button>
                      )}
                    </div>
                  </section>
                )}
                <Tabs value={tab} onValueChange={setTab} className="space-y-4">
                  <TabsList className="h-auto flex-wrap justify-start gap-1">
                    {!archived && (
                      <>
                        <TabsTrigger value="mine">
                          My monthly schedule
                        </TabsTrigger>
                        <TabsTrigger value="weekly">
                          Weekly entry (optional)
                        </TabsTrigger>
                      </>
                    )}
                    {isManager && !archived && (
                      <TabsTrigger value="staff-month">
                        Add schedules for staff
                      </TabsTrigger>
                    )}
                    <TabsTrigger value="board">Team board</TabsTrigger>
                    <TabsTrigger value="entries">Schedule entries</TabsTrigger>
                    <TabsTrigger value="requests">
                      Change requests
                      {pendingRequests > 0 && ` (${pendingRequests})`}
                    </TabsTrigger>
                    {isManager && (
                      <TabsTrigger value="special">
                        Special hours{flaggedCount > 0 && ` (${flaggedCount})`}
                      </TabsTrigger>
                    )}
                    <TabsTrigger value="warnings">
                      Warnings ({conflicts.length + warnings.length})
                    </TabsTrigger>
                    {isManager && (
                      <TabsTrigger value="audit">Audit history</TabsTrigger>
                    )}
                  </TabsList>
                  {!archived && (
                    <>
                      <TabsContent
                        value="mine"
                        forceMount
                        hidden={tab !== "mine"}
                        className={tab === "mine" ? undefined : "hidden"}
                      >
                        <MonthlySchedule
                          detail={detail}
                          userId={userId}
                          onRequestChange={setRequestTarget}
                        />
                      </TabsContent>
                      <TabsContent value="weekly">
                        <WeeklySchedule
                          detail={detail}
                          userId={userId}
                          weekIndex={weekIndex}
                          onWeekChange={setWeekIndex}
                          onRequestChange={setRequestTarget}
                        />
                      </TabsContent>
                    </>
                  )}
                  {isManager && !archived && (
                    <TabsContent
                      value="staff-month"
                      forceMount
                      hidden={tab !== "staff-month"}
                      className={tab === "staff-month" ? undefined : "hidden"}
                    >
                      {staffQuery.error ? (
                        <p role="alert">
                          Unable to load approved staff:{" "}
                          {staffQuery.error.message}
                        </p>
                      ) : staffQuery.isLoading ? (
                        <p className="text-sm text-muted-foreground">
                          Loading approved staff…
                        </p>
                      ) : (
                        <ManagerMonthlySchedule
                          key={period.id}
                          detail={detail}
                          staff={staffQuery.data ?? []}
                        />
                      )}
                    </TabsContent>
                  )}
                  <TabsContent value="board">
                    <RosterBoard
                      detail={detail}
                      weekIndex={weekIndex}
                      onWeekChange={setWeekIndex}
                    />
                  </TabsContent>
                  <TabsContent value="entries">
                    <ScheduleEntries
                      detail={detail}
                      userId={userId}
                      isManager={isManager}
                      readOnly={archived}
                      selectedIds={activeIds}
                      onSelection={setSelectedIds}
                      onReview={setReviewIds}
                      onManagerEdit={setManagerTarget}
                      onRequestChange={setRequestTarget}
                      onEditWeek={editInWeek}
                    />
                  </TabsContent>
                  <TabsContent value="requests">
                    <ChangeRequestsPanel
                      detail={detail}
                      userId={userId}
                      isManager={isManager}
                      readOnly={archived}
                    />
                  </TabsContent>
                  {isManager && (
                    <TabsContent value="special">
                      <SpecialHoursPanel
                        key={period.id}
                        detail={detail}
                        readOnly={archived}
                      />
                    </TabsContent>
                  )}
                  <TabsContent value="warnings">
                    <div className="grid gap-4 lg:grid-cols-2">
                      <Card>
                        <CardHeader>
                          <CardTitle className="text-base">
                            Personal duty conflicts
                          </CardTitle>
                          <CardDescription>
                            Day Off and Leave never create time overlaps.
                          </CardDescription>
                        </CardHeader>
                        <CardContent>
                          {conflicts.length ? (
                            conflicts.map((value, index) => (
                              <p
                                key={index}
                                className="mb-2 rounded-lg bg-red-50 p-3 text-sm text-red-900"
                              >
                                {value.scheduledFor}: {value.message}
                              </p>
                            ))
                          ) : (
                            <p className="text-sm text-emerald-800">
                              No personal conflicts.
                            </p>
                          )}
                        </CardContent>
                      </Card>
                      <Card>
                        <CardHeader>
                          <CardTitle className="text-base">
                            Position coverage
                          </CardTitle>
                          <CardDescription>
                            Duty assignments only; approved and pending entries
                            are checked against coverage rules. Rejected, Day
                            Off, and Leave entries are excluded.
                          </CardDescription>
                        </CardHeader>
                        <CardContent>
                          {warnings.length ? (
                            warnings.map((value, index) => (
                              <p
                                key={index}
                                className="mb-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
                              >
                                {coverageWarningText(value)}
                              </p>
                            ))
                          ) : (
                            <p className="text-sm text-emerald-800">
                              No coverage warnings.
                            </p>
                          )}
                        </CardContent>
                      </Card>
                    </div>
                  </TabsContent>
                  {isManager && (
                    <TabsContent value="audit">
                      <Card>
                        <CardHeader>
                          <CardTitle className="text-base">
                            Immutable roster audit history
                          </CardTitle>
                          <CardDescription>
                            Submissions, approvals, corrections, emergency
                            requests, special-hour decisions, and period actions
                            remain traceable.
                          </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-3">
                          {detail.auditEvents.length ? (
                            detail.auditEvents.map(event => (
                              <article
                                className="min-w-0 border-b pb-3 last:border-0"
                                key={event.id}
                              >
                                <p className="font-semibold capitalize">
                                  {event.action.replace(/_/g, " ")}
                                </p>
                                <p className="break-words text-sm text-muted-foreground">
                                  {event.details}
                                </p>
                                <p className="mt-1 text-xs text-muted-foreground">
                                  {event.performerName ?? "Staff"} ·{" "}
                                  {new Date(event.createdAt).toLocaleString()}
                                </p>
                              </article>
                            ))
                          ) : (
                            <p className="text-sm text-muted-foreground">
                              No schedule activity yet.
                            </p>
                          )}
                        </CardContent>
                      </Card>
                    </TabsContent>
                  )}
                </Tabs>
              </>
            )}
          </>
        )}
      </div>
      {isManager && showCreate && (
        <PeriodDialog onClose={() => setShowCreate(false)} />
      )}
      {isManager &&
        detail &&
        !archived &&
        period?.status === "open" &&
        managerTarget !== null && (
          <ManagerDutyDialog
            detail={detail}
            shift={managerTarget === "new" ? null : managerTarget}
            staff={staffQuery.data ?? []}
            userId={userId}
            onClose={() => setManagerTarget(null)}
          />
        )}
      {detail && !archived && requestTarget && (
        <ChangeRequestDialog
          key={requestTarget.id}
          detail={detail}
          shift={requestTarget}
          onClose={() => setRequestTarget(null)}
        />
      )}
      {isManager &&
        detail &&
        !archived &&
        period?.status === "open" &&
        reviewIds && (
          <BulkReviewDialog
            detail={detail}
            shiftIds={reviewIds.filter(id =>
              shifts.some(
                shift =>
                  shift.id === id &&
                  shift.status === "pending" &&
                  !shift.specialHoursReviewRequired
              )
            )}
            onClose={() => {
              setReviewIds(null);
              setSelectedIds([]);
            }}
          />
        )}
    </AppLayout>
  );
}
