import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DAY_STATE_LABEL,
  dateIsProtected,
  dateRevision,
  dayState,
  draftIsValid,
  type DayState,
  type ScheduleSelection,
} from "@shared/rosterMonthly";
import type { PatternPlan } from "@shared/rosterPattern";
import { dateKey, rosterDateLabel } from "@shared/rosterRules";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  Clock,
  Filter,
  Lock,
  PencilLine,
  RotateCcw,
  Send,
  SkipForward,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { SelectionFields } from "./WeeklySchedule";
import { PatternHelper } from "./PatternHelper";
import {
  entryLabel,
  rosterWeeks,
  selectionFromShift,
  selectClass,
  weekLabel,
  type RosterDetail,
  type RosterShift,
  type RosterStaff,
} from "./model";

/** A local, unsaved choice for one date. */
export type DraftEntry = {
  selection: ScheduleSelection;
  /** Fingerprint of the saved entries when this draft was made (stale check). */
  baseRevision: string;
  /** Pattern fill: only allowed while the date has no pending/approved entry. */
  fillOnly: boolean;
};
export type MonthDrafts = Record<string, DraftEntry>;
export type DraftStore = { drafts: MonthDrafts; undo: MonthDrafts | null };
const EMPTY_STORE: DraftStore = { drafts: {}, undo: null };

type MonthlyScheduleProps = {
  detail: RosterDetail;
  userId: number;
  managerOnBehalf?: boolean;
  onRequestChange?: (shift: RosterShift) => void;
  /** Optional outside storage so drafts survive switching staff members. */
  store?: DraftStore;
  onStoreChange?: (store: DraftStore) => void;
};

export function MonthlySchedule(props: MonthlyScheduleProps) {
  const [ownStore, setOwnStore] = useState<DraftStore>(EMPTY_STORE);
  // Drafts belong to one person and month, never to the currently viewed week.
  const key = `${props.detail.period.id}-${props.userId}`;
  const lastKey = useRef(key);
  useEffect(() => {
    if (lastKey.current !== key && !props.onStoreChange) setOwnStore(EMPTY_STORE);
    lastKey.current = key;
  }, [key, props.onStoreChange]);
  return (
    <MonthEditor
      key={key}
      {...props}
      store={props.store ?? ownStore}
      onStoreChange={props.onStoreChange ?? setOwnStore}
    />
  );
}

const STATE_STYLE: Record<DayState, string> = {
  unfilled: "border-2 border-dashed border-amber-500 bg-amber-50/50",
  rejected: "border-2 border-dashed border-red-400 bg-red-50/50",
  draft: "border-2 border-blue-500 bg-blue-50/50",
  invalid_draft: "border-2 border-red-600 bg-red-50",
  pending: "border border-border bg-card",
  approved: "border border-emerald-300 bg-emerald-50/40",
  special_review: "border-2 border-orange-400 bg-orange-50",
};
const STATE_TEXT: Record<DayState, string> = {
  unfilled: "text-amber-900",
  rejected: "text-red-800",
  draft: "text-blue-800",
  invalid_draft: "text-red-800",
  pending: "text-amber-800",
  approved: "text-emerald-800",
  special_review: "text-orange-900",
};
function StateIcon({ state }: { state: DayState }) {
  const cls = "h-4 w-4 shrink-0";
  switch (state) {
    case "unfilled":
      return <CircleDashed className={cls} aria-hidden />;
    case "rejected":
      return <XCircle className={cls} aria-hidden />;
    case "draft":
      return <PencilLine className={cls} aria-hidden />;
    case "invalid_draft":
    case "special_review":
      return <AlertTriangle className={cls} aria-hidden />;
    case "pending":
      return <Clock className={cls} aria-hidden />;
    case "approved":
      return <CheckCircle2 className={cls} aria-hidden />;
  }
}
const isGap = (state: DayState) =>
  state === "unfilled" || state === "rejected" || state === "invalid_draft";

function MonthEditor({
  detail,
  userId,
  managerOnBehalf = false,
  onRequestChange,
  store,
  onStoreChange,
}: MonthlyScheduleProps & { store: DraftStore; onStoreChange: (store: DraftStore) => void }) {
  const utils = trpc.useUtils();
  const drafts = store.drafts;
  const setStore = onStoreChange;
  const weeks = useMemo(() => rosterWeeks(detail.period), [detail.period]);
  const monthDates = useMemo(() => weeks.flatMap(week => week.dates), [weeks]);
  const ownShifts = useMemo(
    () => detail.shifts.filter(shift => shift.staffUserId === userId),
    [detail.shifts, userId]
  );
  const savedFor = useCallback(
    (date: string) => ownShifts.filter(shift => dateKey(shift.scheduledFor) === date),
    [ownShifts]
  );
  const editable =
    detail.period.status === "open" &&
    (managerOnBehalf || !detail.period.staffEditsLocked);
  const archived = detail.period.status === "archived";
  const [showGapsOnly, setShowGapsOnly] = useState(false);
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});
  const lastJump = useRef<string>("");

  const stateFor = useCallback(
    (date: string) => dayState(savedFor(date), drafts[date]?.selection, detail.specialHours),
    [savedFor, drafts, detail.specialHours]
  );
  const pendingSaved = (date: string) =>
    savedFor(date).find(shift => shift.status === "pending");
  const activeSaved = (date: string) =>
    savedFor(date).find(shift => shift.status === "approved" && shift.specialHoursReviewRequired) ??
    savedFor(date).find(shift => shift.status !== "rejected" && shift.specialHoursReviewRequired) ??
    savedFor(date).find(shift => shift.status === "approved") ??
    pendingSaved(date);
  const latestRejected = (date: string) =>
    savedFor(date)
      .filter(shift => shift.status === "rejected")
      .sort((a, b) => b.id - a.id)[0];
  const savedChoice = (date: string) => {
    const shift = pendingSaved(date);
    return shift ? selectionFromShift(shift, detail.specialHours) : undefined;
  };
  /** What the pattern compares against: the draft, else the pending entry. */
  const currentChoice = (date: string) => drafts[date]?.selection ?? savedChoice(date);
  /** What "Load from week" copies: a valid draft, else a saved pending/approved choice. */
  const sourceChoice = (date: string) => {
    const draft = drafts[date]?.selection;
    if (draft && draftIsValid(draft, detail.specialHours)) return draft;
    const shift = activeSaved(date);
    if (!shift) return undefined;
    const choice = selectionFromShift(shift, detail.specialHours);
    return choice.fixedShift ? choice : undefined; // custom/legacy hours stay unspecified
  };

  const states = useMemo(
    () => Object.fromEntries(monthDates.map(date => [date, stateFor(date)])) as Record<string, DayState>,
    [monthDates, stateFor]
  );
  const counts = useMemo(() => {
    const result: Record<DayState, number> = {
      unfilled: 0, rejected: 0, draft: 0, invalid_draft: 0, pending: 0, approved: 0, special_review: 0,
    };
    for (const date of monthDates) result[states[date]] += 1;
    return result;
  }, [monthDates, states]);
  const missing = counts.unfilled + counts.rejected;

  // Drafts that no longer match what is saved (someone else saved first).
  const changedSince = (date: string) =>
    Boolean(drafts[date]) && drafts[date].baseRevision !== dateRevision(savedFor(date));
  const submittable = monthDates.filter(date => states[date] === "draft" && drafts[date]);
  const staleDates = submittable.filter(changedSince);
  const blockedDrafts = monthDates.filter(date => drafts[date] && dateIsProtected(states[date]));

  const setDraft = (date: string, selection: ScheduleSelection) => {
    const saved = savedChoice(date);
    const next = { ...drafts };
    const unchangedFromSaved =
      saved &&
      saved.fixedShift === selection.fixedShift &&
      (saved.designation ?? "barista") === (selection.designation ?? "barista") &&
      (saved.otherDesignation ?? "") === (selection.otherDesignation ?? "");
    if (!selection.fixedShift || unchangedFromSaved) {
      // Clearing the picker only removes the local draft; saved entries stay.
      delete next[date];
    } else {
      next[date] = {
        selection,
        baseRevision: drafts[date]?.baseRevision ?? dateRevision(savedFor(date)),
        fillOnly: false,
      };
    }
    setStore({ drafts: next, undo: store.undo });
  };
  const discardDraft = (date: string) => {
    const next = { ...drafts };
    delete next[date];
    setStore({ drafts: next, undo: store.undo });
  };
  const keepDraftAfterChange = (date: string) => {
    if (!drafts[date]) return;
    setStore({
      drafts: { ...drafts, [date]: { ...drafts[date], baseRevision: dateRevision(savedFor(date)), fillOnly: false } },
      undo: store.undo,
    });
  };

  const applyPattern = (plan: PatternPlan) => {
    const next = { ...drafts };
    for (const item of plan.fill)
      next[item.date] = { selection: item.selection, baseRevision: dateRevision(savedFor(item.date)), fillOnly: true };
    for (const item of plan.replace)
      next[item.date] = {
        selection: item.selection,
        baseRevision: drafts[item.date]?.baseRevision ?? dateRevision(savedFor(item.date)),
        fillOnly: false,
      };
    setStore({ drafts: next, undo: drafts });
  };
  const undoPattern = () => {
    if (store.undo) setStore({ drafts: store.undo, undo: null });
  };

  const onSuccess = async (result: { ids: number[] }) => {
    await utils.roster.detail.invalidate({ rosterPeriodId: detail.period.id });
    await utils.roster.listPeriods.invalidate();
    const next = { ...drafts };
    submittable.forEach(date => delete next[date]);
    setStore({ drafts: next, undo: null });
    toast.success(`${result.ids.length} date${result.ids.length === 1 ? "" : "s"} submitted for Manager approval.`);
  };
  const onError = async (error: { message: string; data?: { code?: string } | null }) => {
    toast.error(error.message);
    // Show what changed; drafts are kept so nothing typed is lost.
    if (error.data?.code === "CONFLICT")
      await utils.roster.detail.invalidate({ rosterPeriodId: detail.period.id });
  };
  const submit = trpc.roster.submitMonth.useMutation({ onSuccess, onError });
  const managerSubmit = trpc.roster.managerSubmitMonth.useMutation({ onSuccess, onError });
  const pending = managerOnBehalf ? managerSubmit.isPending : submit.isPending;

  const save = () => {
    if (!editable || pending || submittable.length === 0) return;
    if (counts.invalid_draft > 0) {
      toast.error("Fix the dates marked “Fix this choice” before submitting.");
      return;
    }
    if (staleDates.length > 0) {
      toast.error("Some dates changed since you started. Review the dates marked “Changed since you started”.");
      return;
    }
    const selections = submittable.map(date => {
      const { selection, baseRevision, fillOnly } = drafts[date];
      return {
        scheduledFor: date,
        fixedShift: selection.fixedShift,
        ...(selection.fixedShift === "sunday_duty"
          ? { designation: selection.designation ?? "barista", otherDesignation: selection.otherDesignation || undefined }
          : {}),
        expectedRevision: baseRevision,
        fillOnly,
      };
    });
    const input = { rosterPeriodId: detail.period.id, selections };
    if (managerOnBehalf) managerSubmit.mutate({ ...input, staffUserId: userId });
    else submit.mutate(input);
  };

  const jumpToNextGap = () => {
    const gaps = monthDates.filter(date => isGap(states[date]));
    if (gaps.length === 0) {
      toast.success("Every date has a choice.");
      return;
    }
    const next = gaps.find(date => date > lastJump.current) ?? gaps[0];
    lastJump.current = next;
    const card = cardRefs.current[next];
    card?.scrollIntoView({ behavior: "smooth", block: "center" });
    card?.querySelector<HTMLElement>("select, input")?.focus({ preventScroll: true });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">
          {managerOnBehalf ? "Monthly schedule for selected staff" : "Your monthly schedule"}
        </CardTitle>
        <CardDescription>
          All dates in {detail.period.label}, grouped Monday–Sunday. Pick choices for the whole month or just a few
          dates, then submit once. Blank dates are skipped, never deleted. Approved and special-review entries stay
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
            {!managerOnBehalf && !archived &&
              " You can still request an emergency change to existing entries; original approvals remain in effect."}
          </p>
        )}
        {managerOnBehalf && editable && detail.period.staffEditsLocked && (
          <p className="rounded-lg border bg-muted/40 p-3 text-sm">
            Staff input is locked. As Manager, you can still add schedules on behalf of staff while this month is open.
            Approved and special-review entries remain protected.
          </p>
        )}

        {/* Completeness summary — personal choices, not staffing coverage */}
        <div className="z-10 rounded-xl border bg-background/95 p-3 shadow-sm backdrop-blur lg:sticky lg:top-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" aria-live="polite">
            <span className={`flex items-center gap-1.5 font-semibold ${missing ? "text-amber-900" : "text-emerald-800"}`}>
              {missing ? <CircleDashed className="h-4 w-4" aria-hidden /> : <CheckCircle2 className="h-4 w-4" aria-hidden />}
              {missing ? `${missing} date${missing === 1 ? "" : "s"} missing a choice` : "Every date has a choice"}
            </span>
            <span className="flex items-center gap-1.5 text-blue-800">
              <PencilLine className="h-4 w-4" aria-hidden />
              {counts.draft} unsaved draft{counts.draft === 1 ? "" : "s"}
            </span>
            {counts.invalid_draft > 0 && (
              <span className="flex items-center gap-1.5 text-red-800">
                <AlertTriangle className="h-4 w-4" aria-hidden /> {counts.invalid_draft} to fix
              </span>
            )}
            <span className="text-muted-foreground">
              {counts.pending} awaiting · {counts.approved} approved
              {counts.rejected ? ` · ${counts.rejected} rejected` : ""}
              {counts.special_review ? ` · ${counts.special_review} special review` : ""}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" size="sm" variant={showGapsOnly ? "default" : "outline"} onClick={() => setShowGapsOnly(v => !v)}>
              <Filter className="mr-1.5 h-4 w-4" /> {showGapsOnly ? "Show all dates" : "Show unfilled"}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={jumpToNextGap} disabled={missing + counts.invalid_draft === 0}>
              <SkipForward className="mr-1.5 h-4 w-4" /> Jump to next gap
            </Button>
            {editable && Object.keys(drafts).length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setStore({ drafts: {}, undo: drafts })}
                disabled={pending}
              >
                <RotateCcw className="mr-1.5 h-4 w-4" /> Discard drafts
              </Button>
            )}
          </div>
        </div>

        {editable && (
          <PatternHelper
            weeks={weeks}
            monthDates={monthDates}
            specialHours={detail.specialHours}
            stateFor={date => states[date]}
            currentChoice={currentChoice}
            sourceChoice={sourceChoice}
            disabled={pending}
            canUndo={Boolean(store.undo)}
            onApply={applyPattern}
            onUndo={undoPattern}
          />
        )}

        {weeks.map((week, index) => {
          const visibleDates = showGapsOnly ? week.dates.filter(date => isGap(states[date])) : week.dates;
          if (visibleDates.length === 0) return null;
          return (
            <div key={week.weekStart} className="space-y-3">
              <h3 className="border-b pb-2 text-sm font-semibold">
                Week {index + 1} · {weekLabel(week)}
              </h3>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {visibleDates.map(date => {
                  const state = states[date];
                  const saved = activeSaved(date);
                  const rejected = latestRejected(date);
                  const isProtected = dateIsProtected(state);
                  const draft = drafts[date];
                  const stale = changedSince(date) && !isProtected;
                  const pendingRequest =
                    saved &&
                    detail.changeRequests.some(
                      request => request.rosterShiftId === saved.id && request.status === "pending"
                    );
                  const id = `month-${detail.period.id}-${userId}-${date}`;
                  const pickerSelection: ScheduleSelection =
                    draft?.selection ??
                    savedChoice(date) ?? { scheduledFor: date, fixedShift: "", designation: "barista" };
                  return (
                    <section
                      key={date}
                      ref={element => {
                        cardRefs.current[date] = element;
                      }}
                      aria-label={`Schedule ${date}`}
                      data-day-state={state}
                      className={`min-w-0 space-y-3 rounded-xl p-3 ${STATE_STYLE[state]}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold">{rosterDateLabel(date)}</h4>
                        <span className={`flex items-center gap-1 text-xs font-semibold ${STATE_TEXT[state]}`}>
                          <StateIcon state={state} /> {DAY_STATE_LABEL[state]}
                        </span>
                      </div>

                      {isProtected && saved ? (
                        <>
                          <Label htmlFor={`${id}-locked`}>
                            {state === "approved" ? "Approved choice (locked)" : "Current choice (special review required)"}
                          </Label>
                          <select id={`${id}-locked`} className={selectClass} disabled value="preserved">
                            <option value="preserved">{entryLabel(saved)}</option>
                          </select>
                          <p className="flex items-center gap-1 text-xs text-emerald-800">
                            <Lock className="h-3 w-3" /> Protected — not included in submissions.
                          </p>
                          {draft && (
                            <p className="rounded-md bg-amber-100 p-2 text-xs text-amber-900">
                              Your draft for this date can't be used because the date is now{" "}
                              {state === "approved" ? "approved" : "under special-hours review"}.{" "}
                              <button type="button" className="underline" onClick={() => discardDraft(date)}>
                                Discard draft
                              </button>
                            </p>
                          )}
                        </>
                      ) : (
                        <>
                          {state === "draft" && saved?.status === "pending" && (
                            <p className="text-xs text-blue-900">Replaces your awaiting entry: {entryLabel(saved)}</p>
                          )}
                          {(state === "rejected" || (rejected && !saved && draft)) && rejected && (
                            <p className="break-words text-xs text-red-800">
                              Rejected choice: {entryLabel(rejected)}
                              {rejected.reviewerNote ? ` · Manager note: ${rejected.reviewerNote}` : ""}
                            </p>
                          )}
                          <SelectionFields
                            id={id}
                            selection={pickerSelection}
                            specialHours={detail.specialHours}
                            disabled={!editable || pending}
                            onChange={selection => setDraft(date, { ...selection, scheduledFor: date })}
                          />
                          {draft && editable && (
                            <button
                              type="button"
                              className="text-xs text-muted-foreground underline"
                              onClick={() => discardDraft(date)}
                            >
                              Undo my change for this date
                            </button>
                          )}
                          {stale && (
                            <div className="rounded-md bg-amber-100 p-2 text-xs text-amber-950">
                              <p className="font-semibold">Changed since you started — review.</p>
                              <p>
                                Now saved: {saved ? `${entryLabel(saved)} (${saved.status === "pending" ? "awaiting" : saved.status})` : "nothing"}
                              </p>
                              <div className="mt-1 flex gap-3">
                                <button type="button" className="underline" onClick={() => keepDraftAfterChange(date)}>
                                  Keep my draft
                                </button>
                                <button type="button" className="underline" onClick={() => discardDraft(date)}>
                                  Use what's saved
                                </button>
                              </div>
                            </div>
                          )}
                        </>
                      )}

                      {saved?.reviewerNote && state !== "rejected" && (
                        <p className="break-words text-xs text-muted-foreground">Manager note: {saved.reviewerNote}</p>
                      )}
                      {state === "special_review" && (
                        <p className="rounded-md bg-amber-100 p-2 text-xs font-semibold text-amber-900">
                          {saved?.status === "approved"
                            ? "Previously approved — needs special-hours review. Original approved hours remain."
                            : "Needs special-hours review by the Manager."}
                        </p>
                      )}
                      {!archived && onRequestChange && saved && (isProtected || !editable) && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={Boolean(pendingRequest)}
                          onClick={() => onRequestChange(saved)}
                        >
                          {pendingRequest ? "Change request pending" : "Request change"}
                        </Button>
                      )}
                    </section>
                  );
                })}
              </div>
            </div>
          );
        })}
        {showGapsOnly && missing + counts.invalid_draft === 0 && (
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
            No unfilled dates left this month.
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Day Off and Leave fill your date but don't count as duty coverage. Leave here is schedule-only, not
          attendance filing. Submissions await Manager approval.
        </p>
        {blockedDrafts.length > 0 && (
          <p className="text-xs text-amber-900">
            {blockedDrafts.length} draft{blockedDrafts.length === 1 ? " is" : "s are"} on protected dates and won't be submitted.
          </p>
        )}
        {editable && (
          <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-end">
            {submittable.length > 0 && (
              <p className="text-xs text-muted-foreground sm:mr-auto">
                Only the {submittable.length} date{submittable.length === 1 ? "" : "s"} you changed will be submitted.
              </p>
            )}
            <Button
              type="button"
              disabled={pending || submittable.length === 0 || counts.invalid_draft > 0 || staleDates.length > 0}
              onClick={save}
            >
              <Send className="mr-2 h-4 w-4" />
              {pending
                ? "Submitting…"
                : `Submit ${managerOnBehalf ? "for staff " : ""}(${submittable.length} date${submittable.length === 1 ? "" : "s"})`}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function ManagerMonthlySchedule({ detail, staff }: { detail: RosterDetail; staff: RosterStaff[] }) {
  const [staffUserId, setStaffUserId] = useState("");
  // Unsent drafts are kept per staff member while switching between them.
  const [stores, setStores] = useState<Record<string, DraftStore>>({});
  const selected = staff.find(member => member.id === Number(staffUserId));
  const storeKey = selected ? `${detail.period.id}:${selected.id}` : "";
  const unsentFor = (id: number) => Object.keys(stores[`${detail.period.id}:${id}`]?.drafts ?? {}).length;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Add schedules for staff</CardTitle>
          <CardDescription>
            Choose an approved staff account, then fill one date, several dates or the whole month on their behalf.
            Entries are saved under their name, record you as the person who entered them, and stay awaiting approval
            until approved.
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
                {unsentFor(member.id) ? ` — ${unsentFor(member.id)} unsent draft${unsentFor(member.id) === 1 ? "" : "s"}` : ""}
              </option>
            ))}
          </select>
          {staff.length === 0 && <p className="text-sm text-muted-foreground">No approved staff accounts are available.</p>}
          {detail.period.status === "finalized" && (
            <p className="text-sm text-amber-900">
              This month is finalized. Use Reopen for staff input in the Manager workspace before adding schedules.
            </p>
          )}
          {detail.period.status === "archived" && (
            <p className="text-sm text-muted-foreground">Archived schedules are read-only.</p>
          )}
        </CardContent>
      </Card>
      {selected && (
        <MonthlySchedule
          detail={detail}
          userId={selected.id}
          managerOnBehalf
          store={stores[storeKey] ?? EMPTY_STORE}
          onStoreChange={store => setStores(current => ({ ...current, [storeKey]: store }))}
        />
      )}
    </div>
  );
}
