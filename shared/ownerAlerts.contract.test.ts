import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("recurring flag report and owner alert presentation", () => {
  it("keeps the visual recurring-category report in Reconcile History", () => {
    const reconciliation = source("client/src/pages/ReconcileHistory.tsx");
    expect(reconciliation).toContain("Recurring Flags by Category");
    expect(reconciliation).toContain("getRecurringCategorySummary.useQuery");
    expect(reconciliation).toContain("3 or more discrepancies");
    expect(reconciliation).toContain("report-from");
    expect(reconciliation).toContain("Generate weekly summary");
    expect(reconciliation).toContain("getWeeklyReportRange");
    expect(reconciliation).toContain("Export CSV");
    expect(reconciliation).toContain("buildRecurringDiscrepancyCsv");
  });

  it("keeps the Owner Alerts dashboard routable and visible to managers", () => {
    const alerts = source("client/src/pages/OwnerNotifications.tsx");
    const routes = source("client/src/App.tsx");
    const layout = source("client/src/components/AppLayout.tsx");
    expect(alerts).toContain("Owner Alerts");
    expect(alerts).toContain("getOwnerNotifications.useQuery");
    expect(alerts).toContain("Mark read");
    expect(routes).toContain('path="/owner-alerts"');
    expect(layout).toContain('href: "/owner-alerts"');
  });
});
