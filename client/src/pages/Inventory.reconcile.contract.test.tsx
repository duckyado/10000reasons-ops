import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const inventorySource = readFileSync(new URL("./Inventory.tsx", import.meta.url), "utf8");

describe("Utak reconciliation filter contract", () => {
  it("uses the selected status filter only for visible table rows and matching totals", () => {
    expect(inventorySource).toContain("const filteredReconcileRows = useMemo(() => filterReconcileRows");
    expect(inventorySource).toContain("Showing {filteredReconcileRows.length} of {reconcileRows.length} rows");
    expect(inventorySource).toContain("filteredReconcileRows.map(({ row: r, index: i })");
  });

  it("keeps the full reconciliation session for save and Excel export when a filter is active", () => {
    expect(inventorySource).toContain("exportReconcileWorkbook(reconcileRows)");
    expect(inventorySource).toContain("rows: reconcileRows.map((r) =>");
    expect(inventorySource).toContain("Saving and Excel export retain all reconciliation rows.");
  });
});
