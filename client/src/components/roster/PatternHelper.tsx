import React, { useState } from "react";
import { DAY_STATE_LABEL, type DayState, type ScheduleSelection, type SpecialHoursRecord } from "@shared/rosterMonthly";
import {
  PATTERN_WEEKDAYS,
  emptyTemplate,
  patternChoiceOptions,
  planWeeklyPattern,
  templateFromWeek,
  type PatternMode,
  type PatternPlan,
  type WeekTemplate,
} from "@shared/rosterPattern";
import { ROSTER_DESIGNATIONS, designationLabel, rosterDateLabel } from "@shared/rosterRules";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ChevronDown, ChevronUp, Eye, Repeat, RotateCcw, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { selectClass, weekLabel } from "./model";

type Props = {
  weeks: Array<{ weekStart: string; dates: string[] }>;
  monthDates: string[];
  specialHours: SpecialHoursRecord[];
  stateFor: (date: string) => DayState;
  currentChoice: (date: string) => ScheduleSelection | undefined;
  sourceChoice: (date: string) => ScheduleSelection | undefined;
  disabled?: boolean;
  canUndo: boolean;
  onApply: (plan: PatternPlan) => void;
  onUndo: () => void;
};

const shortDate = (date: string) => rosterDateLabel(date).replace(/,?\s*\d{4}$/, "");

function DateList({ dates }: { dates: string[] }) {
  if (dates.length === 0) return <span className="text-muted-foreground">none</span>;
  return <span className="break-words">{dates.map(shortDate).join(", ")}</span>;
}

export function PatternHelper(props: Props) {
  const [open, setOpen] = useState(false);
  const [template, setTemplate] = useState<WeekTemplate>(emptyTemplate);
  const [mode, setMode] = useState<PatternMode>("fill");
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [preview, setPreview] = useState<PatternPlan | null>(null);
  const [sourceWeek, setSourceWeek] = useState("");
  const [applied, setApplied] = useState<number | null>(null);

  const reset = () => {
    setPreview(null);
    setApplied(null);
  };
  const setDay = (index: number, value: WeekTemplate[number]) => {
    setTemplate(current => current.map((entry, i) => (i === index ? value : entry)));
    reset();
  };
  const plan = () =>
    planWeeklyPattern({
      monthDates: props.monthDates,
      template,
      mode,
      stateFor: props.stateFor,
      currentChoice: props.currentChoice,
      specialHours: props.specialHours,
    });
  const runPreview = () => {
    if (template.every(entry => !entry)) {
      toast.error("Choose at least one weekday in the pattern first.");
      return;
    }
    if (mode === "replace" && !confirmReplace) {
      toast.error("Tick the confirmation to replace existing editable choices.");
      return;
    }
    setPreview(plan());
    setApplied(null);
  };
  const apply = () => {
    if (!preview) return;
    // Re-check against the latest saved data; never apply an outdated preview.
    const fresh = plan();
    if (JSON.stringify(fresh) !== JSON.stringify(preview)) {
      setPreview(fresh);
      toast.error("Schedules changed since the preview. Check the updated preview, then apply again.");
      return;
    }
    const changes = fresh.fill.length + fresh.replace.length;
    if (changes === 0) {
      toast.info("Nothing to apply — no dates would change.");
      return;
    }
    props.onApply(fresh);
    setApplied(changes);
    setPreview(null);
    toast.success(`Pattern added as drafts on ${changes} date${changes === 1 ? "" : "s"}. Nothing is saved until you submit.`);
  };
  const loadWeek = () => {
    const week = props.weeks.find(entry => entry.weekStart === sourceWeek);
    if (!week) return;
    const loaded = templateFromWeek(week.dates, props.sourceChoice);
    setTemplate(loaded);
    reset();
    const filled = loaded.filter(Boolean).length;
    toast.info(
      filled
        ? `Loaded ${filled} weekday${filled === 1 ? "" : "s"} from that week. Days without a choice stay blank.`
        : "That week has no choices to copy yet."
    );
  };

  return (
    <div className="rounded-xl border border-dashed bg-muted/20">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 p-3 text-left text-sm font-semibold"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
      >
        <span className="flex items-center gap-2">
          <Repeat className="h-4 w-4" /> Repeat weekly pattern across month
        </span>
        {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
      </button>
      {(props.canUndo || applied) && !open && (
        <div className="flex flex-wrap items-center gap-2 px-3 pb-3 text-xs">
          {applied && <span className="text-blue-800">Pattern applied as drafts — not submitted yet.</span>}
          {props.canUndo && (
            <Button type="button" size="sm" variant="outline" onClick={() => { props.onUndo(); setApplied(null); }}>
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Undo pattern
            </Button>
          )}
        </div>
      )}
      {open && (
        <div className="space-y-4 border-t p-3">
          <p className="text-xs text-muted-foreground">
            Pick a choice for each weekday. Mondays go to every Monday in this month, Tuesdays to every Tuesday, and so
            on. Weekdays left on “Leave unchanged” are not touched. Hours are worked out for each date separately
            (Sunday rules and special hours apply).
          </p>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1 space-y-1">
              <Label htmlFor="pattern-source">Start from a week (optional)</Label>
              <select id="pattern-source" className={selectClass} value={sourceWeek} onChange={e => setSourceWeek(e.target.value)}>
                <option value="">Choose a week of this month</option>
                {props.weeks.map((week, index) => (
                  <option key={week.weekStart} value={week.weekStart}>
                    Week {index + 1} · {weekLabel(week)}
                  </option>
                ))}
              </select>
            </div>
            <Button type="button" variant="outline" disabled={!sourceWeek || props.disabled} onClick={loadWeek}>
              Load into pattern
            </Button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {PATTERN_WEEKDAYS.map((weekday, index) => {
              const entry = template[index];
              const id = `pattern-${index}`;
              return (
                <div key={weekday} className="min-w-0 space-y-1.5 rounded-lg border bg-background p-2.5">
                  <Label htmlFor={id}>{weekday}</Label>
                  <select
                    id={id}
                    className={selectClass}
                    value={entry?.fixedShift ?? ""}
                    disabled={props.disabled}
                    onChange={event =>
                      setDay(
                        index,
                        event.target.value
                          ? { fixedShift: event.target.value, designation: index === 6 ? (entry?.designation ?? "barista") : undefined }
                          : null
                      )
                    }
                  >
                    <option value="">Leave unchanged</option>
                    {patternChoiceOptions(index).map(option => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  {entry?.fixedShift === "sunday_duty" && (
                    <>
                      <Label htmlFor={`${id}-role`} className="text-xs">Sunday designation</Label>
                      <select
                        id={`${id}-role`}
                        className={selectClass}
                        value={entry.designation ?? "barista"}
                        onChange={event => setDay(index, { ...entry, designation: event.target.value })}
                      >
                        {ROSTER_DESIGNATIONS.map(role => (
                          <option key={role} value={role}>{designationLabel(role)}</option>
                        ))}
                      </select>
                      {entry.designation === "others" && (
                        <Input
                          aria-label="Other designation"
                          placeholder="Describe the designation"
                          value={entry.otherDesignation ?? ""}
                          onChange={event => setDay(index, { ...entry, otherDesignation: event.target.value })}
                        />
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>

          <fieldset className="space-y-2 text-sm">
            <legend className="mb-1 font-medium">What to fill</legend>
            <label className="flex items-start gap-2">
              <input type="radio" name="pattern-mode" checked={mode === "fill"} onChange={() => { setMode("fill"); setConfirmReplace(false); reset(); }} />
              <span>
                <strong>Fill unfilled dates only</strong> (recommended) — dates that already have a draft or an awaiting
                entry are kept.
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" name="pattern-mode" checked={mode === "replace"} onChange={() => { setMode("replace"); reset(); }} />
              <span>Also replace my drafts and awaiting entries on those weekdays</span>
            </label>
            {mode === "replace" && (
              <label className="ml-6 flex items-start gap-2 rounded-md bg-amber-50 p-2 text-amber-950">
                <input type="checkbox" checked={confirmReplace} onChange={e => { setConfirmReplace(e.target.checked); reset(); }} />
                <span>I understand this replaces existing editable choices. Approved and special-review dates are never changed.</span>
              </label>
            )}
          </fieldset>

          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={runPreview} disabled={props.disabled}>
              <Eye className="mr-1.5 h-4 w-4" /> Preview
            </Button>
            <Button type="button" onClick={apply} disabled={!preview || props.disabled}>
              <Wand2 className="mr-1.5 h-4 w-4" /> Apply to drafts
            </Button>
            {props.canUndo && (
              <Button type="button" variant="ghost" onClick={() => { props.onUndo(); setApplied(null); setPreview(null); }}>
                <RotateCcw className="mr-1.5 h-4 w-4" /> Undo
              </Button>
            )}
          </div>

          {applied !== null && (
            <p className="rounded-md bg-blue-50 p-2 text-sm text-blue-900">
              Added {applied} draft{applied === 1 ? "" : "s"}. They are <strong>not saved yet</strong> — review the
              month below, then press Submit. You can Undo until then.
            </p>
          )}

          {preview && (
            <div className="space-y-2 rounded-lg border bg-background p-3 text-sm" aria-live="polite">
              <p className="font-semibold">Preview</p>
              <p>
                <span className="font-medium text-blue-800">Will fill ({preview.fill.length}):</span>{" "}
                <DateList dates={preview.fill.map(item => item.date)} />
              </p>
              {mode === "replace" && (
                <p>
                  <span className="font-medium text-orange-800">Will replace ({preview.replace.length}):</span>{" "}
                  {preview.replace.length ? (
                    <span className="break-words">
                      {preview.replace.map(item => `${shortDate(item.date)} (${DAY_STATE_LABEL[item.from].toLowerCase()})`).join(", ")}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">none</span>
                  )}
                </p>
              )}
              {preview.keptEditable.length > 0 && (
                <p>
                  <span className="font-medium">Kept — already has an editable choice ({preview.keptEditable.length}):</span>{" "}
                  <DateList dates={preview.keptEditable.map(item => item.date)} />
                  <span className="block text-xs text-muted-foreground">
                    Choose “Also replace…” if you want the pattern on these dates.
                  </span>
                </p>
              )}
              <p>
                <span className="font-medium text-emerald-800">Protected, skipped ({preview.protectedSkipped.length}):</span>{" "}
                <DateList dates={preview.protectedSkipped.map(item => item.date)} />
              </p>
              {preview.unchanged.length > 0 && (
                <p className="text-muted-foreground">
                  Already the same ({preview.unchanged.length}): <DateList dates={preview.unchanged} />
                </p>
              )}
              {preview.problems.length > 0 && (
                <div className="rounded-md bg-red-50 p-2 text-red-900">
                  <p className="font-medium">Problems — these dates will be skipped ({preview.problems.length}):</p>
                  <ul className="list-disc pl-5">
                    {preview.problems.map(problem => (
                      <li key={problem.date}>{shortDate(problem.date)}: {problem.message}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
