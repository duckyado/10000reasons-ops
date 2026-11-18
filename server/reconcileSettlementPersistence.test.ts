import { describe, expect, it } from "vitest";
import { persistDiscrepancySettlement } from "./db";

function makePersistenceDb() {
  const updates: Array<{ values: Record<string, unknown> }> = [];
  const events: Array<Record<string, unknown>> = [];
  const db = {
    update: () => ({
      set: (values: Record<string, unknown>) => ({
        where: async () => { updates.push({ values }); },
      }),
    }),
    insert: () => ({
      values: async (values: Record<string, unknown>) => { events.push(values); },
    }),
  };
  return { db, updates, events };
}

const row = {
  id: 7,
  sessionId: 3,
  itemName: "Ground Pork",
  siteQty: "2.000",
  siteUnit: "kg",
  utakQty: "3.000",
  utakUnit: "kg",
  qtyDiff: "-1.000",
  pctDiff: "-33.3%",
  status: "discrepancy",
  correctedUnit: null,
} as any;

describe("persistDiscrepancySettlement", () => {
  it("updates online inventory exactly once and writes an immutable apply-count event", async () => {
    const { db, updates, events } = makePersistenceDb();
    const status = await persistDiscrepancySettlement(db, {
      row,
      managerId: 9,
      action: "apply_utak_count",
      resolutionNote: "Physical count verified",
      inventoryItem: { id: 14 } as any,
      appliedQuantity: "3.000",
    });

    expect(status).toBe("settled");
    expect(updates).toHaveLength(2);
    expect(updates[0]?.values).toMatchObject({ quantity: "3.000", count3f: "3.000", count5f: "0", lastEncodedById: 9 });
    expect(updates[1]?.values).toMatchObject({ settlementStatus: "settled", settlementAction: "apply_utak_count", settlementNote: "Physical count verified", settledById: 9 });
    expect(events).toEqual([expect.objectContaining({ reconcileRowId: 7, itemName: "Ground Pork", systemQty: "2.000", countedQty: "3.000", qtyDiff: "-1.000", action: "apply_utak_count", resolutionNote: "Physical count verified", resolvedById: 9 })]);
  });

  it("does not change inventory when dismissing but still writes an immutable dismissal event", async () => {
    const { db, updates, events } = makePersistenceDb();
    const status = await persistDiscrepancySettlement(db, { row, managerId: 9, action: "dismissed", resolutionNote: "Supplier timing difference" });

    expect(status).toBe("dismissed");
    expect(updates).toHaveLength(1);
    expect(updates[0]?.values).toMatchObject({ settlementStatus: "dismissed", settlementAction: "dismissed", settlementNote: "Supplier timing difference" });
    expect(updates[0]?.values).not.toHaveProperty("quantity");
    expect(events).toEqual([expect.objectContaining({ action: "dismissed", inventoryItemId: null, resolutionNote: "Supplier timing difference", systemQty: "2.000", countedQty: "3.000" })]);
  });
});
