import { TRPCError } from "@trpc/server";
import { desc, eq, inArray } from "drizzle-orm";
import { auditLog, inventoryCountSessions, inventoryItems, inventoryReconciliationLocks, inventoryResetSnapshots } from "../drizzle/schema";
import type { getDb } from "./db";

type Database = NonNullable<Awaited<ReturnType<typeof getDb>>>;

// One commit covers backup, inventory, session closure, and audit. No browser
// download or external service must complete before this transaction can run.
export async function runInventoryReset(db: Database, managerId: number, requestId: string) {
  return db.transaction(async (tx) => {
    const [lock] = await tx.select().from(inventoryReconciliationLocks)
      .orderBy(desc(inventoryReconciliationLocks.id)).limit(1).for("update");

    // A locking read sees an already-committed retry even under REPEATABLE READ.
    // Return the original outcome; never zero newly encoded counts a second time.
    const [existing] = await tx.select().from(inventoryResetSnapshots)
      .where(eq(inventoryResetSnapshots.requestId, requestId)).limit(1).for("update");
    if (existing) {
      return { count: existing.itemCount, closedSharedSessions: existing.closedSharedSessions, snapshotId: existing.id, alreadyCompleted: true };
    }
    if (lock?.isLocked) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Inventory is locked while the manager checks the Utak reconciliation. Unlock inventory before resetting counts." });
    }

    const items = await tx.select().from(inventoryItems).orderBy(inventoryItems.id).for("update");
    const sessions = await tx.select({ id: inventoryCountSessions.id }).from(inventoryCountSessions)
      .where(inArray(inventoryCountSessions.status, ["active", "handoff_pending"])).for("update");
    const now = new Date();
    const inserted = await tx.insert(inventoryResetSnapshots).values({
      requestId, performedById: managerId, itemCount: items.length,
      closedSharedSessions: sessions.length, snapshotData: JSON.stringify(items),
    }).$returningId();
    const snapshotId = inserted[0]?.id;
    if (!snapshotId) throw new Error("Inventory backup could not be saved. No counts were reset.");

    if (items.length > 0) {
      await tx.update(inventoryItems).set({
        quantity: "0", count3f: "0", count5f: "0",
        lastEncodedById: managerId, lastCountedAt: now,
      });
    }
    if (sessions.length > 0) {
      await tx.update(inventoryCountSessions).set({ status: "cancelled", updatedAt: now })
        .where(inArray(inventoryCountSessions.id, sessions.map((session) => session.id)));
    }
    await tx.insert(auditLog).values({
      action: "update", entityType: "inventory_reset", entityName: "ALL ITEMS",
      entityId: snapshotId,
      details: `Manager reset ${items.length} inventory items to 0. Pre-reset backup #${snapshotId} saved. ${sessions.length} active count session(s) closed; all previous count, contributor, and reconciliation records retained.`,
      beforeValue: JSON.stringify({ snapshotId, itemCount: items.length }),
      afterValue: JSON.stringify({ quantity: "0", count3f: "0", count5f: "0" }),
      performedById: managerId,
    });
    return { count: items.length, closedSharedSessions: sessions.length, snapshotId, alreadyCompleted: false };
  });
}
