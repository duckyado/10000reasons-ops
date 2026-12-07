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
  RosterDetail,
  RosterPeriod,
  RosterShift,
  RosterStaff,
} from "@/components/roster/model";

const mocks = vi.hoisted(() => ({
  role: "staff",
  detail: null as RosterDetail | null,
  periods: [] as Array<RosterPeriod & { createdByName: string | null }>,
  staff: [] as RosterStaff[],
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
        useQuery: () => ({
          data: mocks.periods,
          isLoading: false,
          error: null,
          refetch: vi.fn(),
        }),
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
        useQuery: () => ({ data: mocks.staff, isLoading: false, error: null }),
      },
    },
  },
}));
import Roster from "./Roster";
import {
  MonthlySchedule,
  ManagerMonthlySchedule,
} from "@/components/roster/MonthlySchedule";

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
const detail = (overrides: Partial<RosterDetail> = {}): RosterDetail => ({
  period: period(),
  shifts: [],
  auditEvents: [],
  specialHours: [],
  changeRequests: [],
  ...overrides,
});
const region = (date: string) =>
  within(screen.getByRole("region", { name: `Schedule ${date}` }));
const choose = (date: string, code: string) =>
  fireEvent.change(region(date).getByRole("combobox", { name: /Shift for/ }), {
    target: { value: code },
  });
const month = (value = detail(), onRequestChange = vi.fn()) =>
  render(
    <MonthlySchedule
      detail={value}
      userId={7}
      onRequestChange={onRequestChange}
    />
  );
beforeEach(() => {
  vi.clearAllMocks();
  mocks.role = "staff";
  mocks.detail = detail();
  mocks.periods = [{ ...period(), createdByName: "Manager" }];
  mocks.staff = [
    { id: 7, name: "Mika", role: "staff" },
    { id: 8, name: "Kai", role: "head_chef" },
  ];
});
afterEach(cleanup);

describe("full-month roster interactions", () => {
  it("defaults staff to all month dates and preserves drafts when viewing the optional weekly tab", async () => {
    render(<Roster />);
    expect(
      screen
        .getByRole("tab", { name: "My monthly schedule" })
        .getAttribute("data-state")
    ).toBe("active");
    expect(
      screen.getAllByRole("region", { name: /Schedule 2026-12/ })
    ).toHaveLength(31);
    expect(
      screen.queryByRole("tab", { name: "Add schedules for staff" })
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Add schedules for staff" })
    ).toBeNull();
    choose("2026-12-01", "morning_barista");
    choose("2026-12-31", "leave");
    await userEvent.click(
      screen.getByRole("tab", { name: "Weekly entry (optional)" })
    );
    expect(screen.getByText("Your weekly schedule")).toBeTruthy();
    await userEvent.click(
      screen.getByRole("tab", { name: "My monthly schedule" })
    );
    expect(
      (region("2026-12-01").getByRole("combobox") as HTMLSelectElement).value
    ).toBe("morning_barista");
    expect(
      (region("2026-12-31").getByRole("combobox") as HTMLSelectElement).value
    ).toBe("leave");
  });

  it("submits 31 date selections in exactly one monthly call, never per-day or weekly calls", () => {
    month();
    for (let day = 1; day <= 31; day++)
      choose(`2026-12-${String(day).padStart(2, "0")}`, "day_off");
    fireEvent.click(
      screen.getByRole("button", { name: "Submit (31 dates)" })
    );
    expect(mocks.mutations.submitMonth).toHaveBeenCalledTimes(1);
    const input = mocks.mutations.submitMonth.mock.calls[0][0];
    expect(input.rosterPeriodId).toBe(60001);
    expect(input.selections).toHaveLength(31);
    expect(
      new Set(
        input.selections.map(
          (value: { scheduledFor: string }) => value.scheduledFor
        )
      ).size
    ).toBe(31);
    expect(mocks.mutations.submitWeek).not.toHaveBeenCalled();
    expect(mocks.mutations.updateShift).not.toHaveBeenCalled();
    expect(mocks.mutations.managerSubmitMonth).not.toHaveBeenCalled();
  });

  it("includes the last day and excludes adjacent months without losing earlier-week choices", () => {
    month();
    expect(
      screen.queryByRole("region", { name: "Schedule 2026-11-30" })
    ).toBeNull();
    expect(
      screen.queryByRole("region", { name: "Schedule 2027-01-01" })
    ).toBeNull();
    choose("2026-12-01", "morning_barista");
    choose("2026-12-31", "night_cook");
    fireEvent.click(
      screen.getByRole("button", { name: "Submit (2 dates)" })
    );
    expect(mocks.mutations.submitMonth).toHaveBeenCalledWith({
      rosterPeriodId: 60001,
      selections: [
        {
          scheduledFor: "2026-12-01",
          fixedShift: "morning_barista",
          expectedRevision: "none",
          fillOnly: false,
        },
        {
          scheduledFor: "2026-12-31",
          fixedShift: "night_cook",
          expectedRevision: "none",
          fillOnly: false,
        },
      ],
    });
  });

  it("reuses Sunday designation and role-specific special hours with no regular Sunday shifts", () => {
    month(
      detail({
        specialHours: [
          {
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
          },
        ],
      })
    );
    const sunday = region("2026-12-06");
    expect(
      sunday.queryByRole("option", { name: /Morning Barista/ })
    ).toBeNull();
    choose("2026-12-06", "sunday_duty");
    fireEvent.change(sunday.getByLabelText("Sunday designation"), {
      target: { value: "cook" },
    });
    expect(
      sunday.getByRole("option", {
        name: /Sunday Duty · 10:00–19:00 \(special hours\)/,
      })
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Submit (1 date)" })
    );
    expect(
      mocks.mutations.submitMonth.mock.calls[0][0].selections
    ).toMatchObject([
      {
        scheduledFor: "2026-12-06",
        fixedShift: "sunday_duty",
        designation: "cook",
      },
    ]);
  });

  it("opens the Manager approved-user picker and submits a few dates even when staff input is locked", async () => {
    mocks.role = "manager";
    mocks.detail = detail({ period: period({ staffEditsLocked: true }) });
    render(<Roster />);
    expect(
      screen.getByRole("button", { name: "Add duty for staff" })
    ).toBeTruthy();
    await userEvent.click(
      screen.getByRole("button", { name: "Add schedules for staff" })
    );
    expect(
      screen.queryByRole("button", { name: /Submit for staff/ })
    ).toBeNull();
    fireEvent.change(screen.getByLabelText("Approved staff member"), {
      target: { value: "8" },
    });
    expect(
      screen.getByText(/As Manager, you can still add schedules/)
    ).toBeTruthy();
    choose("2026-12-02", "day_cook");
    choose("2026-12-20", "day_off");
    choose("2026-12-31", "leave");
    fireEvent.click(
      screen.getByRole("button", { name: "Submit for staff (3 dates)" })
    );
    expect(mocks.mutations.managerSubmitMonth).toHaveBeenCalledTimes(1);
    expect(mocks.mutations.managerSubmitMonth).toHaveBeenCalledWith({
      rosterPeriodId: 60001,
      staffUserId: 8,
      selections: expect.arrayContaining([
        expect.objectContaining({
          scheduledFor: "2026-12-02",
          fixedShift: "day_cook",
        }),
        expect.objectContaining({
          scheduledFor: "2026-12-20",
          fixedShift: "day_off",
        }),
        expect.objectContaining({
          scheduledFor: "2026-12-31",
          fixedShift: "leave",
        }),
      ]),
    });
    expect(mocks.mutations.submitMonth).not.toHaveBeenCalled();
  });

  it("skips blanks without deleting existing entries and protects approved and flagged entries", () => {
    month(
      detail({
        shifts: [
          shift({ status: "approved" }),
          shift({
            id: 12,
            scheduledFor: new Date("2026-12-02T00:00:00Z"),
            specialHoursReviewRequired: true,
          }),
          shift({ id: 13, scheduledFor: new Date("2026-12-03T00:00:00Z") }),
        ],
      })
    );
    expect(
      (region("2026-12-01").getByRole("combobox") as HTMLSelectElement).disabled
    ).toBe(true);
    expect(
      (region("2026-12-02").getByRole("combobox") as HTMLSelectElement).disabled
    ).toBe(true);
    choose("2026-12-03", "");
    choose("2026-12-04", "day_off");
    choose("2026-12-31", "leave");
    fireEvent.click(
      screen.getByRole("button", { name: "Submit (2 dates)" })
    );
    expect(
      mocks.mutations.submitMonth.mock.calls[0][0].selections
    ).toMatchObject([
      { scheduledFor: "2026-12-04", fixedShift: "day_off" },
      { scheduledFor: "2026-12-31", fixedShift: "leave" },
    ]);
    expect(
      region("2026-12-01").getByRole("button", { name: "Request change" })
    ).toBeTruthy();
    expect(mocks.mutations.updateShift).not.toHaveBeenCalled();
  });

  it("disables finalized monthly input while keeping own emergency requests and Manager reopen guidance", () => {
    const onRequestChange = vi.fn();
    const original = shift({ status: "approved" });
    const value = detail({
      period: period({ status: "finalized" }),
      shifts: [original],
    });
    const view = month(value, onRequestChange);
    expect(screen.queryByRole("button", { name: /^Submit \(/ })).toBeNull();
    expect(
      (region("2026-12-31").getByRole("combobox") as HTMLSelectElement).disabled
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Request change" }));
    expect(onRequestChange).toHaveBeenCalledWith(original);
    view.unmount();
    render(<ManagerMonthlySchedule detail={value} staff={mocks.staff} />);
    fireEvent.change(screen.getByLabelText("Approved staff member"), {
      target: { value: "7" },
    });
    expect(screen.getByText(/Use Reopen for staff input/)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /Submit for staff/ })
    ).toBeNull();
    expect(mocks.mutations.managerSubmitMonth).not.toHaveBeenCalled();
  });

  it("keeps archives read-only with no monthly workspaces or emergency entry points", () => {
    mocks.role = "manager";
    const old = period({ status: "archived" });
    mocks.detail = detail({
      period: old,
      shifts: [shift({ status: "approved" })],
    });
    mocks.periods = [{ ...old, createdByName: "Manager" }];
    render(<Roster />);
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Show archived schedules" })
    );
    expect(screen.getByText("Read-only archive.")).toBeTruthy();
    expect(
      screen.queryByRole("tab", { name: "My monthly schedule" })
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Add schedules for staff" })
    ).toBeNull();
    expect(screen.queryByLabelText("Approved staff member")).toBeNull();
    expect(screen.queryByRole("button", { name: "Request change" })).toBeNull();
    expect(mocks.mutations.submitMonth).not.toHaveBeenCalled();
    expect(mocks.mutations.managerSubmitMonth).not.toHaveBeenCalled();
  });
});

describe("unfilled dates, drafts and the weekly pattern", () => {
  const state = (date: string) =>
    screen.getByRole("region", { name: `Schedule ${date}` }).getAttribute("data-day-state");

  it("labels each date by saved data and explicit drafts, not by the dropdown", () => {
    month(
      detail({
        shifts: [
          shift({ id: 1, scheduledFor: new Date("2026-12-01T00:00:00Z"), status: "approved" }),
          shift({ id: 2, scheduledFor: new Date("2026-12-02T00:00:00Z"), status: "pending" }),
          shift({ id: 3, scheduledFor: new Date("2026-12-03T00:00:00Z"), status: "rejected", reviewerNote: "Too many baristas" }),
          shift({ id: 4, scheduledFor: new Date("2026-12-04T00:00:00Z"), status: "pending", specialHoursReviewRequired: true }),
          shift({ id: 5, scheduledFor: new Date("2026-12-05T00:00:00Z"), status: "approved", kind: "day_off", fixedShift: null, designation: "day_off", timeIn: "00:00", timeOut: "00:00" }),
          // Custom Manager hours with no fixed-shift code still count as a choice.
          shift({ id: 6, scheduledFor: new Date("2026-12-08T00:00:00Z"), status: "approved", fixedShift: null, timeIn: "09:00", timeOut: "15:00" }),
        ],
      })
    );
    expect(state("2026-12-01")).toBe("approved");
    expect(state("2026-12-02")).toBe("pending");
    expect(state("2026-12-03")).toBe("rejected");
    expect(state("2026-12-04")).toBe("special_review");
    expect(state("2026-12-05")).toBe("approved");
    expect(state("2026-12-08")).toBe("approved");
    expect(state("2026-12-09")).toBe("unfilled");
    expect(region("2026-12-09").getByText("Unfilled")).toBeTruthy();
    expect(region("2026-12-03").getByText("Rejected — resubmit")).toBeTruthy();
    // A rejected entry is shown as history, not prefilled as a current choice.
    expect((region("2026-12-03").getByRole("combobox", { name: /Shift for/ }) as HTMLSelectElement).value).toBe("");
    // 31 days − 4 with a saved active choice − 1 flagged = 26 missing (25 unfilled + 1 rejected).
    expect(screen.getByText("26 dates missing a choice")).toBeTruthy();
    expect(screen.getByText("0 unsaved drafts")).toBeTruthy();

    choose("2026-12-09", "utility");
    expect(state("2026-12-09")).toBe("draft");
    expect(region("2026-12-09").getByText("Draft — not submitted")).toBeTruthy();
    expect(screen.getByText("25 dates missing a choice")).toBeTruthy();
    expect(screen.getByText("1 unsaved draft")).toBeTruthy();
    // Clearing the picker removes the draft only.
    choose("2026-12-09", "");
    expect(state("2026-12-09")).toBe("unfilled");
    choose("2026-12-02", "");
    expect(state("2026-12-02")).toBe("pending");
  });

  it("marks an invalid Sunday Others draft as a problem and blocks submit", () => {
    month();
    choose("2026-12-06", "sunday_duty");
    fireEvent.change(region("2026-12-06").getByLabelText("Sunday designation"), { target: { value: "others" } });
    expect(state("2026-12-06")).toBe("invalid_draft");
    expect(region("2026-12-06").getByText("Fix this choice")).toBeTruthy();
    expect((screen.getByRole("button", { name: /^Submit \(/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("Show unfilled hides dates that already have a choice", () => {
    month(detail({ shifts: [shift({ id: 1, status: "approved" })] }));
    fireEvent.click(screen.getByRole("button", { name: "Show unfilled" }));
    expect(screen.queryByRole("region", { name: "Schedule 2026-12-01" })).toBeNull();
    expect(screen.getAllByRole("region", { name: /Schedule 2026-12/ })).toHaveLength(30);
  });

  it("previews, applies to drafts, undoes, and submits only generated dates with fill-only checks", () => {
    month(
      detail({
        shifts: [
          shift({ id: 1, scheduledFor: new Date("2026-12-07T00:00:00Z"), status: "approved" }), // Monday approved
          shift({ id: 2, scheduledFor: new Date("2026-12-14T00:00:00Z"), status: "pending", fixedShift: "utility", designation: "utility", timeIn: "12:00", timeOut: "21:00" }),
        ],
      })
    );
    fireEvent.click(screen.getByRole("button", { name: /Repeat weekly pattern across month/ }));
    fireEvent.change(screen.getByLabelText("Monday"), { target: { value: "night_barista" } });
    fireEvent.click(screen.getByRole("button", { name: /Preview/ }));
    expect(screen.getByText("Will fill (2):")).toBeTruthy(); // Dec 21, 28
    expect(screen.getByText("Protected, skipped (1):")).toBeTruthy(); // Dec 7
    expect(screen.getByText(/Kept — already has an editable choice \(1\)/)).toBeTruthy(); // Dec 14
    // Nothing is saved by preview or apply.
    fireEvent.click(screen.getByRole("button", { name: /Apply to drafts/ }));
    expect(mocks.mutations.submitMonth).not.toHaveBeenCalled();
    expect(state("2026-12-21")).toBe("draft");
    expect(state("2026-12-28")).toBe("draft");
    expect(state("2026-12-14")).toBe("pending");
    expect(state("2026-12-07")).toBe("approved");
    // Undo restores the previous drafts.
    fireEvent.click(screen.getAllByRole("button", { name: /Undo/ })[0]);
    expect(state("2026-12-21")).toBe("unfilled");
    // Apply again, then submit: only the generated dates, as fill-only.
    fireEvent.click(screen.getByRole("button", { name: /Preview/ }));
    fireEvent.click(screen.getByRole("button", { name: /Apply to drafts/ }));
    fireEvent.click(screen.getByRole("button", { name: "Submit (2 dates)" }));
    expect(mocks.mutations.submitMonth).toHaveBeenCalledWith({
      rosterPeriodId: 60001,
      selections: [
        { scheduledFor: "2026-12-21", fixedShift: "night_barista", expectedRevision: "none", fillOnly: true },
        { scheduledFor: "2026-12-28", fixedShift: "night_barista", expectedRevision: "none", fillOnly: true },
      ],
    });
  });

  it("replaces an awaiting entry only after the separate confirmation", () => {
    month(
      detail({
        shifts: [shift({ id: 2, scheduledFor: new Date("2026-12-14T00:00:00Z"), status: "pending", fixedShift: "utility", designation: "utility", timeIn: "12:00", timeOut: "21:00" })],
      })
    );
    fireEvent.click(screen.getByRole("button", { name: /Repeat weekly pattern across month/ }));
    fireEvent.change(screen.getByLabelText("Monday"), { target: { value: "day_cook" } });
    fireEvent.click(screen.getByLabelText(/Also replace my drafts and awaiting entries/));
    fireEvent.click(screen.getByRole("button", { name: /Preview/ }));
    expect(screen.queryByText(/Will replace/)).toBeNull(); // refused without the confirmation tick
    fireEvent.click(screen.getByLabelText(/I understand this replaces existing editable choices/));
    fireEvent.click(screen.getByRole("button", { name: /Preview/ }));
    expect(screen.getByText("Will replace (1):")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Apply to drafts/ }));
    expect(state("2026-12-14")).toBe("draft");
    expect(region("2026-12-14").getByText(/Replaces your awaiting entry/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Submit (4 dates)" }));
    const sent = mocks.mutations.submitMonth.mock.calls[0][0].selections;
    const replaced = sent.find((row: { scheduledFor: string }) => row.scheduledFor === "2026-12-14");
    expect(replaced).toMatchObject({ fixedShift: "day_cook", fillOnly: false });
    expect(replaced.expectedRevision).not.toBe("none");
  });

  it("loads a partial source week without inventing the missing Monday", () => {
    month(
      detail({
        shifts: [
          shift({ id: 1, scheduledFor: new Date("2026-12-01T00:00:00Z"), status: "approved", fixedShift: "night_cook", designation: "cook", timeIn: "16:30", timeOut: "23:30" }),
        ],
      })
    );
    fireEvent.click(screen.getByRole("button", { name: /Repeat weekly pattern across month/ }));
    fireEvent.change(screen.getByLabelText("Start from a week (optional)"), { target: { value: "2026-11-30" } });
    fireEvent.click(screen.getByRole("button", { name: "Load into pattern" }));
    expect((screen.getByLabelText("Tuesday") as HTMLSelectElement).value).toBe("night_cook");
    expect((screen.getByLabelText("Monday") as HTMLSelectElement).value).toBe("");
    expect((screen.getByLabelText("Wednesday") as HTMLSelectElement).value).toBe("");
  });

  it("keeps the Manager's unsent drafts per staff member when switching between them", () => {
    render(<ManagerMonthlySchedule detail={detail()} staff={mocks.staff} />);
    fireEvent.change(screen.getByLabelText("Approved staff member"), { target: { value: "7" } });
    choose("2026-12-02", "day_cook");
    fireEvent.change(screen.getByLabelText("Approved staff member"), { target: { value: "8" } });
    expect(state("2026-12-02")).toBe("unfilled");
    expect(screen.getByRole("option", { name: /Mika — 1 unsent draft/ })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Approved staff member"), { target: { value: "7" } });
    expect(state("2026-12-02")).toBe("draft");
  });
});
