import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = (relativePath: string) => readFileSync(new URL(`../${relativePath}`, import.meta.url), "utf8");

// Keep these checks independent of database availability and roster migrations.
describe("Attendance & Time removal contract", () => {
  it("removes the old page route and sidebar entry while retaining staff schedules", () => {
    const app = source("client/src/App.tsx");
    const layout = source("client/src/components/AppLayout.tsx");
    for (const content of [app, layout]) {
      expect(content).not.toMatch(/\/leaves\b|Attendance\s*&(?:amp;)?\s*Time|pages\/Leaves/);
    }
    expect(app).toContain('<Route path="/roster" component={Roster} />');
    expect(layout).toMatch(/href: "\/roster", label: "Staff Schedules".*roles: \["staff", "head_chef", "manager"\]/);
  });

  it("removes dashboard leave panels and attendance persistence dependencies", () => {
    const dashboard = source("client/src/pages/Dashboard.tsx");
    const db = source("server/db.ts");
    const rootRouter = source("server/routers.ts");
    expect(dashboard).not.toMatch(/pendingLeaves|recentLeaves|LEAVE_TYPE_LABELS|LEAVE_STATUS_COLORS|Pending Leaves|Recent Leave Filings/);
    expect(db).not.toMatch(/\b(?:leaveRequests|InsertLeaveRequest|LeaveRequest|getLeaveRequests|createLeaveRequest|updateLeaveRequest|pendingLeaves|recentLeaves)\b/);
    expect(rootRouter).not.toMatch(/leavesRouter|routers\/leaves|\bleaves\s*:/);
    expect(dashboard).toContain("Recent Stock Requests");
    expect(db).toContain("recentStockRequests");
  });

  it("deletes the retired attendance-only implementation and timing tests", () => {
    for (const relativePath of [
      "client/src/pages/Leaves.tsx",
      "server/routers/leaves.ts",
      "shared/attendanceTime.ts",
      "shared/attendanceTime.test.ts",
    ]) {
      expect(existsSync(new URL(`../${relativePath}`, import.meta.url))).toBe(false);
    }
  });
});
