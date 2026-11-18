import { describe, expect, it } from "vitest";
import { calculateTimeDifferenceHours, resolveAdjustmentHours } from "./attendanceTime";

describe("attendance time adjustments", () => {
  it("calculates exact overtime duration from time-in and time-out", () => {
    expect(calculateTimeDifferenceHours("17:30", "20:15")).toBe(2.75);
    expect(resolveAdjustmentHours("overtime", "17:30", "20:15", "")).toBe("2.75");
  });

  it("supports early-in, early-out, and overnight times", () => {
    expect(resolveAdjustmentHours("early_in", "06:30", "08:00", "")).toBe("1.50");
    expect(resolveAdjustmentHours("early_out", "14:00", "16:30", "")).toBe("2.50");
    expect(calculateTimeDifferenceHours("22:00", "01:30")).toBe(3.5);
  });

  it("uses manual hours only when complete times are unavailable", () => {
    expect(resolveAdjustmentHours("undertime", "", "", "1.25")).toBe("1.25");
    expect(resolveAdjustmentHours("overtime", "09:00", "", "")).toBeNull();
  });
});
