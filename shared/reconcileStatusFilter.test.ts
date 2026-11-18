import { describe, expect, it } from "vitest";
import { filterReconcileRows } from "./reconcileStatusFilter";

describe("filterReconcileRows", () => {
  const rows = [
    { itemName: "Milk", status: "match" },
    { itemName: "Coffee", status: "discrepancy" },
    { itemName: "Sugar", status: "unit_mismatch" },
    { itemName: "Chicken", status: "needs_review" },
    { itemName: "Syrup", status: "missing_site" },
    { itemName: "Cups", status: "missing_utak" },
  ];

  it("filters all reconciliation outcomes without changing the source rows", () => {
    const snapshot = structuredClone(rows);
    expect(filterReconcileRows(rows, "match").map((row) => row.itemName)).toEqual(["Milk"]);
    expect(filterReconcileRows(rows, "discrepancy").map((row) => row.itemName)).toEqual(["Coffee", "Sugar"]);
    expect(filterReconcileRows(rows, "needs_review").map((row) => row.itemName)).toEqual(["Chicken"]);
    expect(filterReconcileRows(rows, "missing_site").map((row) => row.itemName)).toEqual(["Syrup"]);
    expect(filterReconcileRows(rows, "missing_utak").map((row) => row.itemName)).toEqual(["Cups"]);
    expect(rows).toEqual(snapshot);
  });
});
