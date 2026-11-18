import { describe, expect, it } from "vitest";
import { getWeeklyReportRange } from "./weeklyReportRange";

describe("on-demand weekly report range", () => {
  it("returns the selected day and the preceding six days", () => {
    expect(getWeeklyReportRange(new Date(2026, 7, 19))).toEqual({ from: "2026-08-13", to: "2026-08-19" });
  });

  it("crosses month boundaries correctly", () => {
    expect(getWeeklyReportRange(new Date(2026, 2, 3))).toEqual({ from: "2026-02-25", to: "2026-03-03" });
  });
});
