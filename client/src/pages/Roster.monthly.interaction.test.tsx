// @vitest-environment jsdom
import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ChangeRequest,
  RosterDetail,
  RosterPeriod,
  RosterShift,
  SpecialHours,
} from "@/components/roster/model";

const mocks = vi.hoisted(() => ({
  role: "staff",
  detail: null as RosterDetail | null,
  periods: [] as Array<RosterPeriod & { createdByName: string | null }>,
  mutations: Object.fromEntries(
    [
      "submitMonth",
      "managerSubmitMonth",
      "submitWeek",
      "requestChange",
      "reviewChangeRequest",
      "setSpecialHours",
      "removeSpecialHours",
      "resolveSpecialHoursReview",
      "createPeriod",
      "managerAddShift",
      "updateShift",
      "overrideApprovedShift",
      "reviewShifts",
      "setStaffEditLock",
      "finalizePeriod",
      "reopenFinalizedPeriod",
      "exportDtrSchedule",
      "exportDtrRange",
    ].map(name => [name, vi.fn()])
  ),
  listInput: vi.fn(),
  invalidate: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/components/AppLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: 7, name: "Mika", role: mocks.role } }),
}));
vi.mock("sonner", () => ({ toast: mocks.toast }));
vi.mock("xlsx", () => ({
  utils: {
    book_new: vi.fn(),
    book_append_sheet: vi.fn(),
    json_to_sheet: vi.fn(),
  },
  writeFile: vi.fn(),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      roster: {
        detail: { invalidate: mocks.invalidate },
        listPeriods: { invalidate: mocks.invalidate },
      },
    }),
    roster: {
      ...Object.fromEntries(
        Object.entries(mocks.mutations).map(([name, mutate]) => [
          name,
          { useMutation: () => ({ mutate, isPending: false }) },
        ])
      ),
      listPeriods: {
        useQuery: (input: unknown) => {
          mocks.listInput(input);
          return {
            data: mocks.periods,
            isLoading: false,
            error: null,
            refetch: vi.fn(),
          };
        },
      },
      detail: {
        useQuery: (input: { rosterPeriodId: number }) => ({
          data: input.rosterPeriodId > 0 ? mocks.detail : undefined,
          isLoading: false,
          error: null,
          refetch: vi.fn(),
        }),
      },
      listCoverageRules: { useQuery: () => ({ data: [] }) },
      listStaff: {
        useQuery: () => ({ data: [{ id: 7, name: "Mika", role: "staff" }] }),
      },
    },
  },
}));
import Roster from "./Roster";
import {
  WeeklySchedule,
  ChangeRequestDialog,
  SelectionFields,
} from "@/components/roster/WeeklySchedule";
import {
  PeriodDialog,
  monthlyFormValues,
  BulkReviewDialog,
} from "@/components/roster/ManagerForms";
import { SpecialHoursPanel } from "@/components/roster/SpecialHoursPanel";
import {
  ChangeRequestsPanel,
  RosterBoard,
} from "@/components/roster/RosterViews";

const stamp = new Date("2026-11-26T00:00:00Z");
const period = (overrides: Partial<RosterPeriod> = {}): RosterPeriod => ({
  id: 60001,
  label: "December 2026",
  startDate: new Date("2026-12-01T00:00:00Z"),
  endDate: new Date("2026-12-31T00:00:00Z"),
  submissionDeadline: stamp,
  status: "open",
  staffEditsLocked: false,
  createdById: 1,
  finalizedById: null,
  finalizedAt: null,
  createdAt: stamp,
  updatedAt: stamp,
  ...overrides,
});
const shift = (overrides: Partial<RosterShift> = {}): RosterShift => ({
  id: 11,
  rosterPeriodId: 60001,
  staffUserId: 7,
  staffName: "Mika",
  scheduledFor: new Date("2026-12-01T00:00:00Z"),
  timeIn: "07:15",
  timeOut: "16:30",
  designation: "barista",
  otherDesignation: null,
  kind: "duty",
  fixedShift: "morning_barista",
  specialHoursId: null,
  specialHoursReviewRequired: false,
  status: "pending",
  submittedById: 7,
  submittedByName: "Mika",
  submittedAt: stamp,
  reviewedById: null,
  reviewedByName: null,
  reviewedAt: null,
  reviewerNote: null,
  createdAt: stamp,
  updatedAt: stamp,
  ...overrides,
});
const special = (overrides: Partial<SpecialHours> = {}): SpecialHours => ({
  id: 4,
  rosterPeriodId: 60001,
  scheduledFor: new Date("2026-12-06T00:00:00Z"),
  fixedShift: "sunday_duty",
  designation: "cook",
  timeIn: "10:00",
  timeOut: "19:00",
  note: "Holiday service",
  createdById: 1,
  updatedById: 1,
  createdAt: stamp,
  updatedAt: stamp,
  ...overrides,
});
const request = (overrides: Partial<ChangeRequest> = {}): ChangeRequest => ({
  id: 9,
  rosterPeriodId: 60001,
  rosterShiftId: 11,
  requestedById: 7,
  requesterName: "Mika",
  reason: "Emergency transport",
  originalShift: JSON.stringify({
    scheduledFor: "2026-12-01",
    timeIn: "07:15",
    timeOut: "16:30",
    designation: "barista",
    kind: "duty",
  }),
  proposedShift: JSON.stringify({
    scheduledFor: "2026-12-01",
    kind: "day_off",
    fixedShift: "day_off",
  }),
  status: "pending",
  reviewerNote: null,
  reviewerName: null,
  reviewedById: null,
  reviewedAt: null,
  createdAt: stamp,
  ...overrides,
});
const detail = (overrides: Partial<RosterDetail> = {}): RosterDetail => ({
  period: period(),
  shifts: [],
  auditEvents: [],
  specialHours: [],
  changeRequests: [],
  ...overrides,
});
function week(value: RosterDetail, index = 0) {
  return render(
    <WeeklySchedule
      detail={value}
      userId={7}
      weekIndex={index}
      onWeekChange={vi.fn()}
      onRequestChange={vi.fn()}
    />
  );
}
const choose = (date: string, code: string) =>
  fireEvent.change(
    within(screen.getByRole("region", { name: `Schedule ${date}` })).getByRole(
      "combobox",
      { name: /Shift for/ }
    ),
    { target: { value: code } }
  );

beforeEach(() => {
  vi.clearAllMocks();
  mocks.role = "staff";
  mocks.detail = detail();
  mocks.periods = [{ ...period(), createdByName: "Manager" }];
});
afterEach(cleanup);

describe("monthly roster interactions", () => {
  it("uses calendar-month boundaries and a generated month-year label", () => {
    expect(monthlyFormValues("2026-12")).toEqual({
      label: "December 2026",
      startDate: "2026-12-01",
      endDate: "2026-12-31",
    });
    expect(monthlyFormValues("2028-02")?.endDate).toBe("2028-02-29");
    render(<PeriodDialog onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Schedule month"), {
      target: { value: "2027-02" },
    });
    expect(
      (screen.getByLabelText("Month-year label") as HTMLInputElement).value
    ).toBe("February 2027");
    fireEvent.click(screen.getByRole("button", { name: "Open month" }));
    expect(mocks.mutations.createPeriod).toHaveBeenCalledWith({
      label: "February 2027",
      startDate: "2027-02-01",
      endDate: "2027-02-28",
    });
  });
  it("clamps the first and last Monday–Sunday weeks inside December", () => {
    const view = week(detail());
    expect(
      screen.getAllByRole("region", { name: /Schedule 2026/ })
    ).toHaveLength(6);
    expect(
      screen.queryByRole("region", { name: "Schedule 2026-11-30" })
    ).toBeNull();
    view.rerender(
      <WeeklySchedule
        detail={detail()}
        userId={7}
        weekIndex={4}
        onWeekChange={vi.fn()}
        onRequestChange={vi.fn()}
      />
    );
    expect(
      screen.getAllByRole("region", { name: /Schedule 2026/ })
    ).toHaveLength(4);
    expect(
      screen.queryByRole("region", { name: "Schedule 2027-01-01" })
    ).toBeNull();
  });
  it("submits seven selections as one atomic week request without per-day calls", () => {
    week(detail(), 1);
    for (const date of ["07", "08", "09", "10", "11", "12"])
      choose(`2026-12-${date}`, "morning_barista");
    choose("2026-12-13", "sunday_duty");
    fireEvent.click(
      screen.getByRole("button", { name: "Submit week (7 selections)" })
    );
    expect(mocks.mutations.submitWeek).toHaveBeenCalledTimes(1);
    expect(mocks.mutations.submitWeek.mock.calls[0][0]).toMatchObject({
      rosterPeriodId: 60001,
      weekStart: "2026-12-07",
    });
    expect(mocks.mutations.submitWeek.mock.calls[0][0].selections).toHaveLength(
      7
    );
    expect(mocks.mutations.updateShift).not.toHaveBeenCalled();
  });
  it("skips blank dates and allows explicit Day Off and schedule-only Leave", () => {
    week(detail());
    choose("2026-12-01", "day_off");
    choose("2026-12-02", "leave");
    fireEvent.click(
      screen.getByRole("button", { name: "Submit week (2 selections)" })
    );
    expect(
      mocks.mutations.submitWeek.mock.calls[0][0].selections.map(
        (value: { fixedShift: string }) => value.fixedShift
      )
    ).toEqual(["day_off", "leave"]);
    expect(
      screen.getByText(/does not file or approve an attendance leave request/)
    ).toBeTruthy();
  });
  it("preserves approved and flagged pending entries, excluding them from weekly submission", () => {
    week(
      detail({
        shifts: [
          shift({ status: "approved" }),
          shift({
            id: 12,
            scheduledFor: new Date("2026-12-02T00:00:00Z"),
            specialHoursReviewRequired: true,
          }),
        ],
      })
    );
    expect(
      (
        within(
          screen.getByRole("region", { name: "Schedule 2026-12-01" })
        ).getByRole("combobox") as HTMLSelectElement
      ).disabled
    ).toBe(true);
    expect(
      (
        within(
          screen.getByRole("region", { name: "Schedule 2026-12-02" })
        ).getByRole("combobox") as HTMLSelectElement
      ).disabled
    ).toBe(true);
    choose("2026-12-03", "night_cook");
    fireEvent.click(
      screen.getByRole("button", { name: "Submit week (1 selections)" })
    );
    expect(
      mocks.mutations.submitWeek.mock.calls[0][0].selections
    ).toMatchObject([{ scheduledFor: "2026-12-03", fixedShift: "night_cook" }]);
    expect(screen.getByRole("button", { name: "Request change" })).toBeTruthy();
  });
  it("keeps emergency requests available when finalized and requires a reason with no Leave proposal", () => {
    const original = shift({ status: "approved" });
    const value = detail({
      period: period({ status: "finalized" }),
      shifts: [original],
    });
    const view = week(value);
    expect(screen.getByRole("button", { name: "Request change" })).toBeTruthy();
    view.unmount();
    render(
      <ChangeRequestDialog detail={value} shift={original} onClose={vi.fn()} />
    );
    const proposal = screen.getByRole("combobox", { name: /Shift for/ });
    expect(
      within(proposal).queryByRole("option", { name: /Leave/ })
    ).toBeNull();
    expect(
      (
        screen.getByRole("button", {
          name: "Send change request",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    fireEvent.change(proposal, { target: { value: "day_off" } });
    fireEvent.change(screen.getByLabelText("Emergency / reason (required)"), {
      target: { value: "Emergency transport" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Send change request" })
    );
    expect(mocks.mutations.requestChange).toHaveBeenCalledWith(
      expect.objectContaining({
        shiftId: 11,
        reason: "Emergency transport",
        selection: expect.objectContaining({
          fixedShift: "day_off",
          scheduledFor: "2026-12-01",
        }),
      })
    );
    expect(mocks.mutations.updateShift).not.toHaveBeenCalled();
  });
  it("re-resolves copied Sunday designation and special hours for the destination date", () => {
    week(
      detail({
        shifts: [
          shift({
            scheduledFor: new Date("2026-12-06T00:00:00Z"),
            fixedShift: "sunday_duty",
            designation: "cook",
            timeIn: "12:00",
            timeOut: "22:30",
          }),
        ],
        specialHours: [
          special({ scheduledFor: new Date("2026-12-13T00:00:00Z") }),
        ],
      }),
      1
    );
    fireEvent.click(screen.getByRole("button", { name: "Copy previous week" }));
    const sunday = within(
      screen.getByRole("region", { name: "Schedule 2026-12-13" })
    );
    expect(
      (sunday.getByLabelText("Sunday designation") as HTMLSelectElement).value
    ).toBe("cook");
    expect(
      sunday.getByRole("option", { name: /Sunday Duty · 10:00–19:00/ })
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Submit week (1 selections)" })
    );
    expect(
      mocks.mutations.submitWeek.mock.calls[0][0].selections
    ).toMatchObject([
      {
        scheduledFor: "2026-12-13",
        fixedShift: "sunday_duty",
        designation: "cook",
      },
    ]);
  });
  it("disallows regular Sunday shifts and recomputes role-specific Sunday option hours", () => {
    const onChange = vi.fn();
    const rules = [special()];
    const view = render(
      <SelectionFields
        id="sun"
        selection={{
          scheduledFor: "2026-12-06",
          fixedShift: "sunday_duty",
          designation: "barista",
        }}
        specialHours={rules}
        onChange={onChange}
      />
    );
    const shiftSelect = screen.getByRole("combobox", { name: /Shift for/ });
    expect(
      within(shiftSelect).queryByRole("option", { name: /Morning Barista/ })
    ).toBeNull();
    expect(
      screen.getByText(/regular AM\/PM\/Utility shifts are not available/)
    ).toBeTruthy();
    view.rerender(
      <SelectionFields
        id="sun"
        selection={{
          scheduledFor: "2026-12-06",
          fixedShift: "sunday_duty",
          designation: "cook",
        }}
        specialHours={rules}
        onChange={onChange}
      />
    );
    expect(
      screen.getByRole("option", { name: /10:00–19:00 \(special hours\)/ })
    ).toBeTruthy();
  });
  it("requires a note for Apply or Keep and sends period ID on special-hour save", () => {
    render(
      <SpecialHoursPanel
        detail={detail({
          shifts: [
            shift({ status: "approved", specialHoursReviewRequired: true }),
          ],
          specialHours: [
            special({
              scheduledFor: new Date("2026-12-01T00:00:00Z"),
              fixedShift: "morning_barista",
              designation: null,
            }),
          ],
        })}
        readOnly={false}
      />
    );
    expect(
      (
        screen.getByRole("button", {
          name: "Apply special hours",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    expect(
      (
        screen.getByRole("button", {
          name: "Keep existing hours",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    fireEvent.change(
      screen.getByLabelText("Decision note (required for either action)"),
      { target: { value: "Keep approved staffing" } }
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Keep existing hours" })
    );
    expect(mocks.mutations.resolveSpecialHoursReview).toHaveBeenCalledWith({
      shiftId: 11,
      applySpecial: false,
      note: "Keep approved staffing",
    });
    fireEvent.change(screen.getByLabelText("Reason (required)"), {
      target: { value: "Short service" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save special hours" }));
    expect(mocks.mutations.setSpecialHours).toHaveBeenCalledWith(
      expect.objectContaining({
        rosterPeriodId: 60001,
        note: "Short service",
        fixedShift: "morning_barista",
      })
    );
  });
  it("initializes Sunday-start special-hour forms to Sunday Duty 12:00–22:30", () => {
    render(
      <SpecialHoursPanel
        detail={detail({
          period: period({
            startDate: new Date("2026-11-01T00:00:00Z"),
            endDate: new Date("2026-11-30T00:00:00Z"),
          }),
        })}
        readOnly={false}
      />
    );
    expect(
      (screen.getByLabelText("Custom time in") as HTMLInputElement).value
    ).toBe("12:00");
    expect(
      (screen.getByLabelText("Custom time out") as HTMLInputElement).value
    ).toBe("22:30");
  });
  it("limits requests to their owner, permits Manager decisions, and requires a decline note", () => {
    const value = detail({
      changeRequests: [
        request(),
        request({
          id: 10,
          requestedById: 99,
          requesterName: "Other staff",
          reason: "Private emergency",
        }),
      ],
    });
    const view = render(
      <ChangeRequestsPanel
        detail={value}
        userId={7}
        isManager={false}
        readOnly={false}
      />
    );
    expect(screen.queryByText("Private emergency")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Approve request" })
    ).toBeNull();
    view.rerender(
      <ChangeRequestsPanel
        detail={detail({ changeRequests: [request()] })}
        userId={7}
        isManager
        readOnly={false}
      />
    );
    expect(
      (
        screen.getByRole("button", {
          name: "Decline request",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    fireEvent.change(
      screen.getByLabelText("Decision note (required to decline)"),
      { target: { value: "Need scheduled coverage" } }
    );
    fireEvent.click(screen.getByRole("button", { name: "Decline request" }));
    expect(mocks.mutations.reviewChangeRequest).toHaveBeenCalledWith({
      id: 9,
      approved: false,
      note: "Need scheduled coverage",
    });
  });
  it("keeps rejected and proposed changes off board and counts non-duty separately", () => {
    render(
      <RosterBoard
        detail={detail({
          shifts: [
            shift({ status: "approved" }),
            shift({ id: 12, staffName: "Rejected staff", status: "rejected" }),
            shift({
              id: 13,
              staffName: "Off staff",
              kind: "day_off",
              designation: "day_off",
              fixedShift: "day_off",
              timeIn: "00:00",
              timeOut: "00:00",
            }),
          ],
          changeRequests: [request()],
        })}
        weekIndex={0}
        onWeekChange={vi.fn()}
      />
    );
    expect(screen.queryByText("Rejected staff")).toBeNull();
    expect(screen.getByText("1 duty assignment · 1 non-duty")).toBeTruthy();
    expect(screen.getByText("Barista · 07:15–16:30")).toBeTruthy();
    expect(screen.queryByText("00:00–00:00")).toBeNull();
  });
  it("requires one rejection reason for bulk review", () => {
    render(
      <BulkReviewDialog
        detail={detail()}
        shiftIds={[11, 12]}
        onClose={vi.fn()}
      />
    );
    expect(
      (
        screen.getByRole("button", {
          name: "Reject selected",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    fireEvent.change(
      screen.getByLabelText("Common decision note (required for rejection)"),
      { target: { value: "Service plan changed" } }
    );
    fireEvent.click(screen.getByRole("button", { name: "Reject selected" }));
    expect(mocks.mutations.reviewShifts).toHaveBeenCalledWith({
      rosterPeriodId: 60001,
      shiftIds: [11, 12],
      approved: false,
      note: "Service plan changed",
    });
  });
  it("staff land on monthly cards with optional weekly entry, archives hidden and no DTR export", async () => {
    render(<Roster />);
    expect(screen.getByText("Your monthly schedule")).toBeTruthy();
    await userEvent.click(
      screen.getByRole("tab", { name: "Weekly entry (optional)" })
    );
    expect(screen.getByText("Your weekly schedule")).toBeTruthy();
    expect(mocks.listInput).toHaveBeenCalledWith({ includeArchived: false });
    expect(
      screen.queryByRole("checkbox", { name: "Show archived schedules" })
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Export DTR schedule" })
    ).toBeNull();
  });
  it("Manager archive toggle requests archives and every archived panel is read-only", async () => {
    mocks.role = "manager";
    const old = period({
      id: 2,
      label: "Historical roster",
      status: "archived",
    });
    mocks.periods.push({ ...old, createdByName: "Manager" });
    const view = render(<Roster />);
    expect(
      screen.queryByRole("button", { name: /Historical roster/ })
    ).toBeNull();
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Show archived schedules" })
    );
    expect(mocks.listInput).toHaveBeenCalledWith({ includeArchived: true });
    mocks.detail = detail({
      period: old,
      shifts: [shift({ status: "approved", specialHoursReviewRequired: true })],
      changeRequests: [request()],
    });
    await userEvent.click(
      screen.getByRole("button", { name: /Historical roster/ })
    );
    view.rerender(<Roster />);
    expect(screen.getByText("Read-only archive.")).toBeTruthy();
    expect(
      screen.queryByRole("tab", { name: "My monthly schedule" })
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Reopen for staff input" })
    ).toBeNull();
    await userEvent.click(
      screen.getByRole("tab", { name: "Schedule entries" })
    );
    expect(screen.queryByRole("button", { name: "Request change" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Manager override" })
    ).toBeNull();
    await userEvent.click(screen.getByRole("tab", { name: /Special hours/ }));
    expect(
      screen.queryByRole("button", { name: "Save special hours" })
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Keep existing hours" })
    ).toBeNull();
    await userEvent.click(screen.getByRole("tab", { name: /Change requests/ }));
    expect(
      screen.queryByRole("button", { name: "Approve request" })
    ).toBeNull();
  });
});
