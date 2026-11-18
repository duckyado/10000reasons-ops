import { TRPCError } from "@trpc/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  createInventoryItem,
  deleteInventoryItem,
  getInventoryItemById,
  getInventoryItems,
  getLowStockItems,
  getUsageLogs,
  getUsageTrend,
  logInventoryUsage,
  updateInventoryItem,
  getCountHistory,
  saveQuickCount,
  getCountHistoryFiltered,
  getCountConsolidationComparison,
  getCountConsolidationWeeks,
  getHighValueWatchItems,
  getInventoryComparisonReportDetail,
  getInventoryComparisonReports,
  saveInventoryComparisonReport,
  setHighValueWatchItem,
  getAllEncoders,
  writeAuditLog,
  getAuditLog,
  saveReconcileSession,
  getReconcileSessions,
  getReconcileSessionRows,
  getDiscrepancyHistory,
  getDiscrepancyTrendInsights,
  getRecurringDiscrepancyCategorySummary,
  getRecurringDiscrepancyReviews,
  reviewRecurringDiscrepancy,
  createRecurringDiscrepancyNotification,
  getOwnerNotifications,
  markOwnerNotificationRead,
  settleReconcileDiscrepancy,
  resetAllInventoryCounts,
  getLatestInventoryResetSnapshot,
  getInventoryResetSnapshot,
  completeCountSession,
  getCurrentCountSession,
  markCountItemDone,
  startCountSession,
  getInventoryReconciliationLock,
  getLatestInventoryCountSession,
  getLatestReconcileSession,
  setInventoryReconciliationLock,
} from "../db";
import { saveCountHistoryEntry } from "../db";
import { protectedProcedure, router } from "../_core/trpc";
import { notifyOwner } from "../_core/notification";

async function assertInventoryIsUnlocked() {
  const lock = await getInventoryReconciliationLock();
  if (lock.isLocked) throw new TRPCError({ code: "FORBIDDEN", message: "Inventory is locked while the manager checks the Utak reconciliation. No inventory edits can be made until it is unlocked." });
}

export const inventoryRouter = router({
  list: protectedProcedure.query(() => getInventoryItems()),
  getLowStock: protectedProcedure.query(() => getLowStockItems()),

  getById: protectedProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ input }) => {
      const item = await getInventoryItemById(input.id);
      if (!item) throw new TRPCError({ code: "NOT_FOUND" });
      return item;
    }),

  create: protectedProcedure
    .input(z.object({
      name: z.string().min(1), quantity: z.string(), unit: z.string().min(1),
      category: z.string().optional(), expiryDate: z.string().optional(),
      lowStockThreshold: z.string().optional(), notes: z.string().optional(),
      count3f: z.string().optional(), count5f: z.string().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      await assertInventoryIsUnlocked();
      const count3f = input.count3f ?? "0"; const count5f = input.count5f ?? "0";
      const total = (parseFloat(count3f) + parseFloat(count5f)).toFixed(3);
      await createInventoryItem({ ...input, quantity: total, count3f, count5f, lastEncodedById: ctx.user.id, lastCountedAt: new Date(), expiryDate: (input.expiryDate || undefined) as any, createdById: ctx.user.id } as any);
      return { success: true };
    }),

  createWithAudit: protectedProcedure
    .input(z.object({
      name: z.string().min(1), quantity: z.string(), unit: z.string().min(1),
      category: z.string().optional(), expiryDate: z.string().optional(),
      lowStockThreshold: z.string().optional(), notes: z.string().optional(),
      count3f: z.string().optional(), count5f: z.string().optional(), editReason: z.string().max(1000).optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      await assertInventoryIsUnlocked();
      const { editReason, ...itemInput } = input;
      const count3f = itemInput.count3f ?? "0"; const count5f = itemInput.count5f ?? "0";
      const total = (parseFloat(count3f) + parseFloat(count5f)).toFixed(3);
      await createInventoryItem({ ...itemInput, quantity: total, count3f, count5f, lastEncodedById: ctx.user.id, lastCountedAt: new Date(), expiryDate: (itemInput.expiryDate || undefined) as any, createdById: ctx.user.id } as any);
      await writeAuditLog({ action: "create", entityName: itemInput.name, details: `Added item: ${itemInput.name} (${total} ${itemInput.unit})`, afterValue: JSON.stringify({ name: itemInput.name, quantity: total, unit: itemInput.unit, category: itemInput.category ?? null, count3f, count5f }), reason: editReason, performedById: ctx.user.id });
      return { success: true };
    }),

  update: protectedProcedure
    .input(z.object({
      id: z.number(), name: z.string().min(1).optional(), quantity: z.string().optional(),
      unit: z.string().optional(), category: z.string().optional(),
      expiryDate: z.string().optional().nullable(), lowStockThreshold: z.string().optional(),
      notes: z.string().optional(), count3f: z.string().optional(), count5f: z.string().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      await assertInventoryIsUnlocked();
      const { id, count3f, count5f, ...rest } = input;
      const current = await getInventoryItemById(id);
      if (!current) throw new TRPCError({ code: "NOT_FOUND" });
      const updates: Record<string, unknown> = { ...rest };
      if (count3f !== undefined || count5f !== undefined) {
        const f3 = count3f ?? "0"; const f5 = count5f ?? "0";
        updates.count3f = f3; updates.count5f = f5;
        updates.quantity = (parseFloat(f3) + parseFloat(f5)).toFixed(3);
        updates.lastEncodedById = ctx.user.id; updates.lastCountedAt = new Date();
      }
      await updateInventoryItem(id, updates as any);
      return { success: true };
    }),

  updateWithAudit: protectedProcedure
    .input(z.object({
      id: z.number(), name: z.string().min(1).optional(), quantity: z.string().optional(),
      unit: z.string().optional(), category: z.string().optional(),
      expiryDate: z.string().optional().nullable(), lowStockThreshold: z.string().optional(),
      notes: z.string().optional(), count3f: z.string().optional(), count5f: z.string().optional(), editReason: z.string().max(1000).optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      await assertInventoryIsUnlocked();
      const { id, count3f, count5f, editReason, ...rest } = input;
      const before = await getInventoryItemById(id);
      if (!before) throw new TRPCError({ code: "NOT_FOUND" });
      const updates: Record<string, unknown> = { ...rest };
      let f3 = count3f; let f5 = count5f;
      if (count3f !== undefined || count5f !== undefined) {
        f3 = count3f ?? "0"; f5 = count5f ?? "0";
        updates.count3f = f3; updates.count5f = f5;
        updates.quantity = (parseFloat(f3) + parseFloat(f5)).toFixed(3);
        updates.lastEncodedById = ctx.user.id; updates.lastCountedAt = new Date();
      }
      await updateInventoryItem(id, updates as any);
      // Write count history entry so Encoded By tab and Count History Report auto-populate
      if (f3 !== undefined || f5 !== undefined) {
        const c3 = f3 ?? "0"; const c5 = f5 ?? "0";
        await saveCountHistoryEntry(id, c3, c5, ctx.user.id, "Manual Edit");
      }
      const item = await getInventoryItemById(id);
      const name = item?.name ?? before.name ?? `Item #${id}`;
      const changedFields = Object.keys(updates).filter((key) => !["lastEncodedById", "lastCountedAt"].includes(key));
      const beforeValue = Object.fromEntries(changedFields.map((key) => [key, (before as any)[key] ?? null]));
      const afterValue = Object.fromEntries(changedFields.map((key) => [key, (item as any)?.[key] ?? null]));
      const details = changedFields.map((key) => `${key}: ${String((beforeValue as any)[key] ?? "—")} → ${String((afterValue as any)[key] ?? "—")}`).join(", ");
      await writeAuditLog({ action: "update", entityId: id, entityName: name, details: `Updated: ${details}`, beforeValue: JSON.stringify(beforeValue), afterValue: JSON.stringify(afterValue), reason: editReason, performedById: ctx.user.id });
      return { success: true };
    }),

  delete: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role === "staff") throw new TRPCError({ code: "FORBIDDEN" });
      await assertInventoryIsUnlocked();
      const item = await getInventoryItemById(input.id);
      await deleteInventoryItem(input.id);
      return { success: true };
    }),

  deleteWithAudit: protectedProcedure
    .input(z.object({ id: z.number(), name: z.string().optional() }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role === "staff") throw new TRPCError({ code: "FORBIDDEN" });
      await assertInventoryIsUnlocked();
      const item = await getInventoryItemById(input.id);
      const name = item?.name ?? input.name ?? `Item #${input.id}`;
      await deleteInventoryItem(input.id);
      await writeAuditLog({ action: "delete", entityId: input.id, entityName: name, details: `Deleted item: ${name}`, beforeValue: item ? JSON.stringify(item) : undefined, performedById: ctx.user.id });
      return { success: true };
    }),

  // Back up and reset in a single commit. The optional input preserves older
  // clients; new clients reuse a request ID if their connection is interrupted.
  resetAllCounts: protectedProcedure
    .input(z.object({ requestId: z.string().uuid() }).optional())
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "manager") throw new TRPCError({ code: "FORBIDDEN", message: "Only managers can reset inventory counts" });
      // The lock is checked inside the transaction to avoid a reset racing a
      // reconciliation lock. A retry can still return its prior committed result.
      const result = await resetAllInventoryCounts(ctx.user.id, input?.requestId ?? randomUUID());
      return { success: true, ...result };
    }),

  getLatestResetSnapshot: protectedProcedure.query(async ({ ctx }) => {
    if (ctx.user.role !== "manager") throw new TRPCError({ code: "FORBIDDEN", message: "Only managers can access inventory reset backups" });
    return getLatestInventoryResetSnapshot();
  }),

  downloadResetSnapshot: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "manager") throw new TRPCError({ code: "FORBIDDEN", message: "Only managers can access inventory reset backups" });
      const snapshot = await getInventoryResetSnapshot(input.id);
      if (!snapshot) throw new TRPCError({ code: "NOT_FOUND", message: "Inventory reset backup not found" });
      return snapshot;
    }),

  logUsage: protectedProcedure
    .input(z.object({ inventoryItemId: z.number(), quantityUsed: z.string(), notes: z.string().optional() }))
    .mutation(async ({ input, ctx }) => {
      await assertInventoryIsUnlocked();
      await logInventoryUsage(input.inventoryItemId, input.quantityUsed, ctx.user.id, input.notes);
      return { success: true };
    }),

  getUsageLogs: protectedProcedure
    .input(z.object({ inventoryItemId: z.number().optional() }))
    .query(({ input }) => getUsageLogs(input.inventoryItemId)),

  getUsageTrend: protectedProcedure
    .input(z.object({ inventoryItemId: z.number().optional(), days: z.number().default(30) }))
    .query(({ input }) => getUsageTrend(input.inventoryItemId, input.days)),

  exportData: protectedProcedure.query(() => getInventoryItems()),

  bulkImport: protectedProcedure
    .input(z.array(z.object({
      name: z.string(), quantity: z.string().optional(), unit: z.string().optional(),
      category: z.string().optional(), expiryDate: z.string().optional(),
      lowStockThreshold: z.string().optional(), notes: z.string().optional(),
    })))
    .mutation(async ({ input, ctx }) => {
      await assertInventoryIsUnlocked();
      let imported = 0;
      for (const row of input) {
        if (!row.name) continue;
        await createInventoryItem({ name: row.name, quantity: row.quantity ?? "0", unit: row.unit ?? "pcs", category: row.category ?? null, expiryDate: (row.expiryDate ? new Date(row.expiryDate) : null) as any, lowStockThreshold: row.lowStockThreshold ?? null, notes: row.notes ?? null, count3f: "0", count5f: "0", createdById: ctx.user.id, lastEncodedById: ctx.user.id, lastCountedAt: new Date() } as any);
        imported++;
      }
      return { imported };
    }),

  quickCountSave: protectedProcedure
    .input(z.object({
      counts: z.array(z.object({ id: z.number(), count3f: z.string(), count5f: z.string() })),
      sessionLabel: z.string().optional(),
      countSessionId: z.number().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      await assertInventoryIsUnlocked();
      if (input.countSessionId) {
        const session = await getCurrentCountSession();
        if (!session || session.id !== input.countSessionId || session.status !== "active") {
          throw new TRPCError({ code: "CONFLICT", message: "This shared count session is no longer active. Start a new count before saving more values." });
        }
      }
      await saveQuickCount(input.counts, ctx.user.id, input.sessionLabel, input.countSessionId);
      return { saved: input.counts.length };
    }),

  getReconciliationLock: protectedProcedure.query(async () => {
    const [lock, latestCountSession, latestReconcileSession] = await Promise.all([getInventoryReconciliationLock(), getLatestInventoryCountSession(), getLatestReconcileSession()]);
    const canLock = !lock.isLocked;
    const canUnlock = !!lock.isLocked && !!lock.lockedAt && !!latestReconcileSession?.createdAt && latestReconcileSession.createdAt >= lock.lockedAt;
    return { ...lock, latestCountStatus: latestCountSession?.status ?? null, latestCountCompletedAt: latestCountSession?.completedAt ?? null, latestReconcileAt: latestReconcileSession?.createdAt ?? null, canLock, canUnlock };
  }),

  setReconciliationLock: protectedProcedure
    .input(z.object({ locked: z.boolean(), note: z.string().trim().max(1000).optional() }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "manager") throw new TRPCError({ code: "FORBIDDEN", message: "Only managers can lock or unlock inventory for Utak reconciliation." });
      const [currentLock, latestReconcileSession] = await Promise.all([getInventoryReconciliationLock(), getLatestReconcileSession()]);
      if (!input.locked && currentLock.isLocked && (!currentLock.lockedAt || !latestReconcileSession?.createdAt || latestReconcileSession.createdAt < currentLock.lockedAt)) throw new TRPCError({ code: "CONFLICT", message: "Save the Utak reconciliation after locking inventory before unlocking edits." });
      const result = await setInventoryReconciliationLock(input.locked, ctx.user.id, input.note);
      await writeAuditLog({ action: "update", entityType: "inventory_reconciliation_lock", entityName: "Inventory-wide reconciliation lock", details: input.locked ? "Manager locked all inventory edits for Utak reconciliation checking." : "Manager unlocked all inventory edits after Utak reconciliation checking.", reason: input.note, performedById: ctx.user.id });
      return result;
    }),

  getCurrentCountSession: protectedProcedure.query(() => getCurrentCountSession()),

  startCountSession: protectedProcedure
    .input(z.object({ label: z.string().max(128).optional() }))
    .mutation(async ({ input, ctx }) => {
      await assertInventoryIsUnlocked();
      const result = await startCountSession(input.label, ctx.user.id);
      if (result.created) {
        await writeAuditLog({ action: "create", entityType: "inventory_count_session", entityName: result.session?.label ?? "Inventory count", details: "Started a shared inventory count session", performedById: ctx.user.id });
      }
      return result;
    }),

  completeCountItem: protectedProcedure
    .input(z.object({
      sessionId: z.number(),
      inventoryItemId: z.number(),
      count3f: z.string(),
      count5f: z.string(),
      sessionLabel: z.string().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      await assertInventoryIsUnlocked();
      const session = await getCurrentCountSession();
      if (!session || session.id !== input.sessionId || session.status !== "active") {
        throw new TRPCError({ code: "CONFLICT", message: "Only an active shared count can mark an item Done." });
      }
      await saveQuickCount([{ id: input.inventoryItemId, count3f: input.count3f, count5f: input.count5f }], ctx.user.id, input.sessionLabel ?? session.label ?? undefined, input.sessionId);
      const result = await markCountItemDone(input.sessionId, input.inventoryItemId, ctx.user.id);
      await writeAuditLog({ action: "update", entityType: "inventory_count_session_item", entityId: input.inventoryItemId, entityName: `Inventory item #${input.inventoryItemId}`, details: "Staff explicitly marked this shared count item Done.", performedById: ctx.user.id });
      return result;
    }),

  completeCountSession: protectedProcedure
    .input(z.object({ sessionId: z.number() }))
    .mutation(async ({ input, ctx }) => {
      const session = await getCurrentCountSession();
      if (!session || session.id !== input.sessionId || session.status !== "active") throw new TRPCError({ code: "CONFLICT", message: "Only an active count session can be completed." });
      try {
        const result = await completeCountSession(input.sessionId);
        await writeAuditLog({ action: "update", entityType: "inventory_count_session", entityId: input.sessionId, entityName: session.label ?? "Inventory count", details: "Completed all inventory count items.", performedById: ctx.user.id });
        return result;
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Unable to complete this count session." });
      }
    }),

  getCountHistory: protectedProcedure
    .input(z.object({ inventoryItemId: z.number().optional(), limit: z.number().default(50) }))
    .query(({ input }) => getCountHistory(input.inventoryItemId, input.limit)),
});

export const inventoryReportRouter = router({
  getFiltered: protectedProcedure
    .input(z.object({
      dateFrom: z.string().optional(), dateTo: z.string().optional(),
      encoderName: z.string().optional(), itemName: z.string().optional(),
      limit: z.number().default(500),
    }))
    .query(({ input }) => getCountHistoryFiltered(input)),
  getEncoders: protectedProcedure.query(() => getAllEncoders()),
  getConsolidationWeeks: protectedProcedure.query(() => getCountConsolidationWeeks()),
  getConsolidationComparison: protectedProcedure
    .input(z.object({ baselineWeekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), comparisonWeekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }))
    .query(({ input }) => getCountConsolidationComparison(input.baselineWeekStart, input.comparisonWeekStart)),
  getHighValueWatchItems: protectedProcedure
    .query(async ({ ctx }) => {
      if (ctx.user.role !== "manager") throw new TRPCError({ code: "FORBIDDEN", message: "Only managers can view high-value inventory alert settings." });
      return getHighValueWatchItems();
    }),
  setHighValueWatchItem: protectedProcedure
    .input(z.object({ inventoryItemId: z.number().int().positive(), enabled: z.boolean(), sharpDropPercent: z.number().min(1).max(100).optional() }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "manager") throw new TRPCError({ code: "FORBIDDEN", message: "Only managers can change high-value inventory alert settings." });
      const result = await setHighValueWatchItem({ ...input, managerId: ctx.user.id });
      await writeAuditLog({
        action: "update",
        entityType: "inventory_high_value_watch",
        entityId: input.inventoryItemId,
        entityName: result.itemName,
        details: result.enabled ? `Manager enabled high-value weekly-drop monitoring at ${result.sharpDropPercent}% or more.` : "Manager removed high-value weekly-drop monitoring.",
        performedById: ctx.user.id,
      });
      return result;
    }),
  saveConsolidationReport: protectedProcedure
    .input(z.object({
      name: z.string().trim().min(1).max(160),
      baselineWeekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      comparisonWeekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }).refine((value) => value.baselineWeekStart !== value.comparisonWeekStart, { message: "Choose two different weeks before saving a report." }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "manager") throw new TRPCError({ code: "FORBIDDEN", message: "Only managers can save inventory comparison reports." });
      const result = await saveInventoryComparisonReport({ ...input, savedById: ctx.user.id });
      await writeAuditLog({
        action: "create",
        entityType: "inventory_comparison_report",
        entityId: result.id,
        entityName: result.name,
        details: `Saved weekly comparison report: ${result.comparison.baseline?.label} compared with ${result.comparison.comparison?.label}.`,
        afterValue: JSON.stringify({ summary: result.comparison.summary, categorySummary: result.comparison.categorySummary }),
        performedById: ctx.user.id,
      });
      await Promise.all(result.createdAlerts.map((alert) => notifyOwner({ title: alert.title, content: alert.content }).catch(() => false)));
      return { id: result.id, alertCount: result.createdAlerts.length };
    }),
  getSavedConsolidationReports: protectedProcedure
    .input(z.object({ limit: z.number().int().min(1).max(100).default(30) }))
    .query(async ({ input, ctx }) => {
      if (ctx.user.role !== "manager") throw new TRPCError({ code: "FORBIDDEN", message: "Only managers can view saved inventory comparison reports." });
      return getInventoryComparisonReports(input.limit);
    }),
  getSavedConsolidationReportDetail: protectedProcedure
    .input(z.object({ reportId: z.number().int().positive() }))
    .query(async ({ input, ctx }) => {
      if (ctx.user.role !== "manager") throw new TRPCError({ code: "FORBIDDEN", message: "Only managers can view saved inventory comparison reports." });
      const report = await getInventoryComparisonReportDetail(input.reportId);
      if (!report) throw new TRPCError({ code: "NOT_FOUND", message: "Saved comparison report not found." });
      return report;
    }),
});

export const auditRouter = router({
  list: protectedProcedure
    .input(z.object({
      entityType: z.string().optional(), dateFrom: z.string().optional(),
      dateTo: z.string().optional(), limit: z.number().default(200),
    }))
    .query(({ input }) => getAuditLog(input)),
});

export const reconcileRouter = router({
  saveSession: protectedProcedure
    .input(z.object({
      sessionLabel: z.string().optional(),
      rows: z.array(z.object({
        itemName: z.string(), utakQty: z.string().nullable(), utakUnit: z.string().nullable(),
        siteQty: z.string().nullable(), siteUnit: z.string().nullable(),
        qtyDiff: z.string().nullable(), pctDiff: z.string().nullable(),
        status: z.enum(["match","discrepancy","missing_site","missing_utak","unit_mismatch","needs_review"]),
        correctedUnit: z.string().optional().nullable(),
        matchNote: z.string().optional().nullable(),
      })),
    }))
    .mutation(({ input, ctx }) => saveReconcileSession(ctx.user.id, input.sessionLabel, input.rows)),

  getSessions: protectedProcedure
    .input(z.object({ limit: z.number().default(20) }))
    .query(({ input }) => getReconcileSessions(input.limit)),

  getSessionRows: protectedProcedure
    .input(z.object({ sessionId: z.number() }))
    .query(({ input }) => getReconcileSessionRows(input.sessionId)),

  settleDiscrepancy: protectedProcedure
    .input(z.object({
      rowId: z.number(),
      action: z.enum(["apply_utak_count", "dismissed"]),
      resolutionNote: z.string().max(1000).optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "manager") throw new TRPCError({ code: "FORBIDDEN", message: "Only managers can settle reconciliation discrepancies." });
      try {
        const result = await settleReconcileDiscrepancy({ ...input, managerId: ctx.user.id });
        await writeAuditLog({
          action: "update",
          entityType: "reconcile_discrepancy",
          entityId: input.rowId,
          entityName: "Reconciliation discrepancy",
          details: input.action === "apply_utak_count" ? `Applied settled Utak count${result.appliedQuantity ? ` of ${result.appliedQuantity}` : ""} to the online inventory.` : "Dismissed discrepancy without changing online inventory.",
          reason: input.resolutionNote,
          performedById: ctx.user.id,
        });
        const trend = (await getDiscrepancyTrendInsights()).find((entry) => entry.itemName.toLowerCase() === result.itemName.toLowerCase());
        if (trend?.isRecurring) {
          const notification = await createRecurringDiscrepancyNotification({ itemName: trend.itemName, occurrences: trend.occurrences, totalAbsVariance: trend.totalAbsVariance });
          if (notification) await notifyOwner({ title: notification.title, content: notification.content });
        }
        return result;
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Unable to settle discrepancy." });
      }
    }),

  getDiscrepancyHistory: protectedProcedure
    .input(z.object({ limit: z.number().default(200), from: z.string().optional(), to: z.string().optional() }))
    .query(({ input }) => getDiscrepancyHistory(input.limit, input)),

  getTrendInsights: protectedProcedure
    .input(z.object({ from: z.string().optional(), to: z.string().optional() }).optional())
    .query(({ input }) => getDiscrepancyTrendInsights(input)),

  getRecurringCategorySummary: protectedProcedure
    .input(z.object({ from: z.string().optional(), to: z.string().optional() }).optional())
    .query(({ input }) => getRecurringDiscrepancyCategorySummary(input)),

  getOwnerNotifications: protectedProcedure
    .input(z.object({ limit: z.number().default(100) }))
    .query(async ({ input, ctx }) => {
      if (ctx.user.role !== "manager") throw new TRPCError({ code: "FORBIDDEN", message: "Only managers can view owner notifications." });
      return getOwnerNotifications(input.limit);
    }),

  markOwnerNotificationRead: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "manager") throw new TRPCError({ code: "FORBIDDEN", message: "Only managers can manage owner notifications." });
      await markOwnerNotificationRead(input.id);
      return { success: true };
    }),

  getRecurringDiscrepancyReviews: protectedProcedure
    .input(z.object({ limit: z.number().default(200), from: z.string().optional(), to: z.string().optional() }))
    .query(({ input }) => getRecurringDiscrepancyReviews(input.limit, input)),

  reviewRecurringDiscrepancy: protectedProcedure
    .input(z.object({
      itemName: z.string().min(1),
      occurrenceCount: z.number().int().min(1),
      action: z.enum(["monitor", "review", "deleted"]),
      note: z.string().max(1000).optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "manager") throw new TRPCError({ code: "FORBIDDEN", message: "Only managers can review recurring discrepancy flags." });
      if (input.action === "deleted") await assertInventoryIsUnlocked();
      try {
        const result = await reviewRecurringDiscrepancy({ ...input, managerId: ctx.user.id });
        await writeAuditLog({
          action: input.action === "deleted" ? "delete" : "update",
          entityType: "recurring_discrepancy_flag",
          entityId: result.inventoryItem?.id,
          entityName: input.itemName,
          details: input.action === "deleted" ? `Deleted inventory item after ${input.occurrenceCount} recurring reconciliation discrepancies.` : `${input.action === "review" ? "Marked for manager review" : "Kept for monitoring"} after ${input.occurrenceCount} recurring reconciliation discrepancies.`,
          beforeValue: input.action === "deleted" && result.inventoryItem ? JSON.stringify(result.inventoryItem) : undefined,
          reason: input.note,
          performedById: ctx.user.id,
        });
        return result;
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Unable to record recurring discrepancy review." });
      }
    }),
});
