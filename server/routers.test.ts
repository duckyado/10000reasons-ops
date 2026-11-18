import { describe, expect, it, vi, beforeEach } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
import type { User } from "../drizzle/schema";
import { closeActiveCountSessionForReset, createIngredientPack, createInventoryItem, createLeaveRequest, createPackAllocation, createRecurringDiscrepancyNotification, createRosterShift, createRosterShiftsBatch, deletePackAllocation, getAllPackAllocations, getCurrentCountSession, getDailyPortioningSummary, getDiscrepancyHistory, getDiscrepancyTrendInsights, getHighValueWatchItems, getIngredientPackById, getInventoryComparisonReportDetail, getInventoryComparisonReports, getInventoryItemById, getInventoryReconciliationLock, getLatestInventoryCountSession, getLatestReconcileSession, getOwnerNotifications, getRecurringDiscrepancyCategorySummary, getRecurringDiscrepancyReviews, getRosterDetail, getRosterPeriodById, getRosterShiftById, markCountItemDone, markOwnerNotificationRead, recordPortioningWasteAndDeduct, reRequestStock, resetAllInventoryCounts, reviewRecurringDiscrepancy, reviewStockRequests, saveInventoryComparisonReport, saveQuickCount, setHighValueWatchItem, settleReconcileDiscrepancy, updateIngredientPack, updatePackAllocation, updateRosterPeriod, updateRosterShift, setInventoryReconciliationLock, writeAuditLog, writeRosterAuditEvent } from "./db";
import { notifyOwner } from "./_core/notification";
import { getLatestInventoryResetSnapshot, getInventoryResetSnapshot } from "./db";

// Mock the db module
vi.mock("./db", () => ({
  getInventoryItems: vi.fn().mockResolvedValue([
    { id: 1, name: "Chicken Wings", quantity: "5.000", unit: "kg", category: "Poultry", expiryDate: null, lowStockThreshold: "2.000", notes: null, createdById: 1, createdAt: new Date(), updatedAt: new Date() },
  ]),
  createInventoryItem: vi.fn().mockResolvedValue({ insertId: 2 }),
  getInventoryReconciliationLock: vi.fn().mockResolvedValue({ id: 1, isLocked: 0, lockedAt: null, lockedById: null, unlockedAt: null, unlockedById: null, note: null, updatedAt: new Date() }),
  getLatestInventoryCountSession: vi.fn().mockResolvedValue({ id: 1, status: "completed", completedAt: new Date() }),
  getLatestReconcileSession: vi.fn().mockResolvedValue({ id: 1, createdAt: new Date() }),
  setInventoryReconciliationLock: vi.fn().mockResolvedValue({ id: 1, isLocked: 1, lockedAt: new Date(), lockedById: 1, unlockedAt: null, unlockedById: null, note: null, updatedAt: new Date() }),
  writeAuditLog: vi.fn().mockResolvedValue(undefined),
  updateInventoryItem: vi.fn().mockResolvedValue(undefined),
  deleteInventoryItem: vi.fn().mockResolvedValue(undefined),
  getLowStockItems: vi.fn().mockResolvedValue([]),
  getInventoryItemById: vi.fn().mockResolvedValue(null),
  getUsageLogs: vi.fn().mockResolvedValue([]),
  getUsageTrend: vi.fn().mockResolvedValue([]),
  logInventoryUsage: vi.fn().mockResolvedValue(undefined),
  resetAllInventoryCounts: vi.fn().mockResolvedValue({ count: 1, closedSharedSessions: 0, snapshotId: 12, alreadyCompleted: false }),
  getLatestInventoryResetSnapshot: vi.fn().mockResolvedValue({ id: 12, itemCount: 1, createdAt: new Date() }),
  getInventoryResetSnapshot: vi.fn().mockResolvedValue({ id: 12, createdAt: new Date(), items: [{ id: 1, name: "Milk", count3f: "3.000", count5f: "4.000", quantity: "7.000", unit: "kg" }] }),
  closeActiveCountSessionForReset: vi.fn().mockResolvedValue(0),
  saveQuickCount: vi.fn().mockResolvedValue(undefined),
  getCurrentCountSession: vi.fn().mockResolvedValue({ id: 1, status: "active", label: "Closing Count", outstandingCount: 0 }),
  getCountConsolidationWeeks: vi.fn().mockResolvedValue([]),
  getCountConsolidationComparison: vi.fn().mockResolvedValue({ baseline: null, comparison: null, rows: [], summary: { increased: 0, decreased: 0, unchanged: 0, notCounted: 0 } }),
  getHighValueWatchItems: vi.fn().mockResolvedValue([]),
  setHighValueWatchItem: vi.fn().mockResolvedValue({ enabled: true, itemName: "Coffee Beans", sharpDropPercent: 30 }),
  saveInventoryComparisonReport: vi.fn().mockResolvedValue({ id: 7, name: "Weekly review", comparison: { baseline: { label: "Sep 7 – Sep 13" }, comparison: { label: "Sep 14 – Sep 20" }, summary: { increased: 1, decreased: 1, unchanged: 0, notCounted: 0 }, categorySummary: [] }, createdAlerts: [] }),
  getInventoryComparisonReports: vi.fn().mockResolvedValue([]),
  getInventoryComparisonReportDetail: vi.fn().mockResolvedValue(null),
  markCountItemDone: vi.fn().mockResolvedValue({ id: 1, status: "active" }),
  completeCountSession: vi.fn().mockResolvedValue({ completed: true, totalItems: 1 }),
  startCountSession: vi.fn().mockResolvedValue({ created: true, session: { id: 1, status: "active" } }),
  getStockRequests: vi.fn().mockResolvedValue([]),
  createStockRequest: vi.fn().mockResolvedValue(undefined),
  updateStockRequest: vi.fn().mockResolvedValue(undefined),
  reviewStockRequests: vi.fn().mockResolvedValue({ reviewed: 1, skipped: 0 }),
  reRequestStock: vi.fn().mockResolvedValue(undefined),
  getRosterPeriods: vi.fn().mockResolvedValue([]),
  getRosterPeriodById: vi.fn().mockResolvedValue(null),
  createRosterPeriod: vi.fn().mockResolvedValue(1),
  updateRosterPeriod: vi.fn().mockResolvedValue(undefined),
  getRosterCoverageRules: vi.fn().mockResolvedValue([]),
  upsertRosterCoverageRule: vi.fn().mockResolvedValue(undefined),
  getRosterDetail: vi.fn().mockResolvedValue({ shifts: [], auditEvents: [] }),
  getRosterShiftById: vi.fn().mockResolvedValue(null),
  createRosterShift: vi.fn().mockResolvedValue(1),
  createRosterShiftsBatch: vi.fn().mockResolvedValue([21, 22]),
  updateRosterShift: vi.fn().mockResolvedValue(undefined),
  reviewRosterShifts: vi.fn().mockResolvedValue(1),
  writeRosterAuditEvent: vi.fn().mockResolvedValue(undefined),
  getApprovedRosterUsers: vi.fn().mockResolvedValue([]),
  getLeaveRequests: vi.fn().mockResolvedValue([]),
  createLeaveRequest: vi.fn().mockResolvedValue(undefined),
  updateLeaveRequest: vi.fn().mockResolvedValue(undefined),
  getIngredientPacks: vi.fn().mockResolvedValue([]),
  getIngredientPackById: vi.fn().mockResolvedValue(null),
  createIngredientPack: vi.fn().mockResolvedValue(undefined),
  updateIngredientPack: vi.fn().mockResolvedValue(undefined),
  deleteIngredientPack: vi.fn().mockResolvedValue(undefined),
  getPackAllocations: vi.fn().mockResolvedValue([]),
  getAllPackAllocations: vi.fn().mockResolvedValue([{ id: 11, packId: 4, menuItem: "Lumpia", weightAllocated: "1.000", allocationUnit: "kg", normalizedAmount: "1000.000", servingCount: 20, notes: null }]),
  getPackAllocationById: vi.fn().mockResolvedValue({ id: 11, packId: 4, menuItem: "Lumpia", weightAllocated: "1.000", allocationUnit: "kg", normalizedAmount: "1000.000", servingCount: 20, notes: null }),
  createPackAllocation: vi.fn().mockResolvedValue(undefined),
  updatePackAllocation: vi.fn().mockResolvedValue(undefined),
  deletePackAllocation: vi.fn().mockResolvedValue(undefined),
  getAllPortioningWasteLogs: vi.fn().mockResolvedValue([]),
  getDailyPortioningSummary: vi.fn().mockResolvedValue({ allocations: [], wasteLogs: [] }),
  recordPortioningWasteAndDeduct: vi.fn().mockResolvedValue(undefined),
  saveReconcileSession: vi.fn().mockResolvedValue(1),
  getReconcileSessions: vi.fn().mockResolvedValue([]),
  getReconcileSessionRows: vi.fn().mockResolvedValue([]),
  settleReconcileDiscrepancy: vi.fn().mockResolvedValue({ rowId: 4, settlementStatus: "settled", inventoryItemId: 1, appliedQuantity: "3.000" }),
  getDiscrepancyHistory: vi.fn().mockResolvedValue([]),
  getDiscrepancyTrendInsights: vi.fn().mockResolvedValue([]),
  getRecurringDiscrepancyCategorySummary: vi.fn().mockResolvedValue([]),
  getRecurringDiscrepancyReviews: vi.fn().mockResolvedValue([]),
  reviewRecurringDiscrepancy: vi.fn().mockResolvedValue({ id: 1, inventoryItem: null }),
  createRecurringDiscrepancyNotification: vi.fn().mockResolvedValue(null),
  getOwnerNotifications: vi.fn().mockResolvedValue([]),
  markOwnerNotificationRead: vi.fn().mockResolvedValue(undefined),
  getDashboardStats: vi.fn().mockResolvedValue({ inventoryCount: 5, pendingStockRequests: 2, chefApprovedRequests: 1, pendingLeaves: 1, lowStockItems: [], recentLeaves: [], recentStockRequests: [] }),
  getAllUsers: vi.fn().mockResolvedValue([]),
  updateUserRole: vi.fn().mockResolvedValue(undefined),
  upsertUser: vi.fn().mockResolvedValue(undefined),
  getUserByOpenId: vi.fn().mockResolvedValue(null),
}));

vi.mock("./_core/notification", () => ({ notifyOwner: vi.fn().mockResolvedValue(true) }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getInventoryItemById).mockResolvedValue(null);
  vi.mocked(getInventoryReconciliationLock).mockResolvedValue({ id: 1, isLocked: 0, lockedAt: null, lockedById: null, unlockedAt: null, unlockedById: null, note: null, updatedAt: new Date() });
  vi.mocked(getLatestInventoryCountSession).mockResolvedValue({ id: 1, status: "completed", completedAt: new Date() } as any);
  vi.mocked(getLatestReconcileSession).mockResolvedValue({ id: 1, createdAt: new Date() } as any);
});

function makeCtx(role: "staff" | "head_chef" | "manager"): TrpcContext {
  const user: User = {
    id: 1,
    openId: "test-user",
    name: "Test User",
    email: "test@example.com",
    loginMethod: "manus",
    role,
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  };
  return {
    user,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: vi.fn() } as unknown as TrpcContext["res"],
  };
}

describe("inventory router", () => {
  it("returns inventory list for any authenticated user", async () => {
    const caller = appRouter.createCaller(makeCtx("staff"));
    const result = await caller.inventory.list();
    expect(Array.isArray(result)).toBe(true);
    expect(result[0]?.name).toBe("Chicken Wings");
  });

  it("creates inventory item", async () => {
    const caller = appRouter.createCaller(makeCtx("staff"));
    const result = await caller.inventory.create({ name: "Ground Pork", quantity: "3.5", unit: "kg" });
    expect(result.success).toBe(true);
  });

  it("writes an immutable audit entry through the live audited create route", async () => {
    const caller = appRouter.createCaller(makeCtx("staff"));
    await caller.inventory.createWithAudit({ name: "Coffee Beans", quantity: "1", unit: "kg", count3f: "400", count5f: "600", editReason: "Opening stock check" });
    expect(createInventoryItem).toHaveBeenCalled();
    expect(writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({
      action: "create",
      entityName: "Coffee Beans",
      reason: "Opening stock check",
      afterValue: expect.stringContaining('"quantity":"1000.000"'),
    }));
  });

  it("blocks all inventory edits while Utak reconciliation is locked", async () => {
    vi.mocked(getInventoryReconciliationLock).mockResolvedValue({ id: 1, isLocked: 1, lockedAt: new Date(), lockedById: 1, unlockedAt: null, unlockedById: null, note: "Checking Utak data", updatedAt: new Date() });
    const caller = appRouter.createCaller(makeCtx("staff"));
    await expect(caller.inventory.createWithAudit({ name: "Coffee Beans", quantity: "1", unit: "kg" })).rejects.toThrow("Inventory is locked while the manager checks the Utak reconciliation");
    await expect(caller.inventory.quickCountSave({ counts: [{ id: 7, count3f: "1", count5f: "2" }] })).rejects.toThrow("Inventory is locked while the manager checks the Utak reconciliation");
  });

  it("allows only a manager to lock or unlock the entire inventory for Utak reconciliation", async () => {
    const staff = appRouter.createCaller(makeCtx("staff"));
    await expect(staff.inventory.setReconciliationLock({ locked: true })).rejects.toThrow();
    const manager = appRouter.createCaller(makeCtx("manager"));
    await manager.inventory.setReconciliationLock({ locked: true, note: "Completed count is being checked against Utak." });
    expect(setInventoryReconciliationLock).toHaveBeenCalledWith(true, 1, "Completed count is being checked against Utak.");
    await manager.inventory.setReconciliationLock({ locked: false, note: "Utak check complete." });
    expect(setInventoryReconciliationLock).toHaveBeenLastCalledWith(false, 1, "Utak check complete.");
  });

  it("allows a manager to lock for Utak reconciliation even while a shared count is active", async () => {
    vi.mocked(getLatestInventoryCountSession).mockResolvedValueOnce({ id: 1, status: "active", completedAt: null } as any);
    const manager = appRouter.createCaller(makeCtx("manager"));
    await expect(manager.inventory.setReconciliationLock({ locked: true, note: "Beginning an Utak spot check." })).resolves.toBeDefined();
    expect(setInventoryReconciliationLock).toHaveBeenCalledWith(true, 1, "Beginning an Utak spot check.");
  });

  it("delegates reset, backup, session closure, and audit to one atomic persistence call", async () => {
    const manager = appRouter.createCaller(makeCtx("manager"));
    const requestId = "b565a6f1-1b9d-4488-802e-25330e4d26e5";
    await expect(manager.inventory.resetAllCounts({ requestId })).resolves.toMatchObject({ success: true, count: 1, closedSharedSessions: 0, snapshotId: 12 });
    expect(resetAllInventoryCounts).toHaveBeenCalledWith(1, requestId);
    expect(closeActiveCountSessionForReset).not.toHaveBeenCalled();
    expect(writeAuditLog).not.toHaveBeenCalled();
  });
  it("denies staff and head chef access to inventory resets and saved reset backups", async () => {
    for (const role of ["staff", "head_chef"] as const) {
      const caller = appRouter.createCaller(makeCtx(role));
      await expect(caller.inventory.resetAllCounts()).rejects.toThrow("Only managers");
      await expect(caller.inventory.getLatestResetSnapshot()).rejects.toThrow("Only managers");
      await expect(caller.inventory.downloadResetSnapshot({ id: 12 })).rejects.toThrow("Only managers");
    }
    expect(resetAllInventoryCounts).not.toHaveBeenCalled();
    expect(getInventoryResetSnapshot).not.toHaveBeenCalled();
  });
  it("lets a manager download the saved pre-reset values without resetting again", async () => {
    const manager = appRouter.createCaller(makeCtx("manager"));
    await expect(manager.inventory.getLatestResetSnapshot()).resolves.toMatchObject({ id: 12 });
    await expect(manager.inventory.downloadResetSnapshot({ id: 12 })).resolves.toMatchObject({ items: [{ quantity: "7.000" }] });
    expect(getLatestInventoryResetSnapshot).toHaveBeenCalledTimes(1);
    expect(resetAllInventoryCounts).not.toHaveBeenCalled();
    vi.mocked(getInventoryResetSnapshot).mockResolvedValueOnce(null);
    await expect(manager.inventory.downloadResetSnapshot({ id: 99 })).rejects.toThrow("backup not found");
  });
  it("propagates a reset transaction failure without running independent session or audit writes", async () => {
    vi.mocked(resetAllInventoryCounts).mockRejectedValueOnce(new Error("Backup write failed"));
    const manager = appRouter.createCaller(makeCtx("manager"));
    await expect(manager.inventory.resetAllCounts()).rejects.toThrow("Backup write failed");
    expect(closeActiveCountSessionForReset).not.toHaveBeenCalled();
    expect(writeAuditLog).not.toHaveBeenCalled();
  });

  it("saves the entered item count before a staff member explicitly marks it Done", async () => {
    vi.mocked(getCurrentCountSession).mockResolvedValue({ id: 1, status: "active", label: "Closing Count", outstandingCount: 1 } as any);
    const staff = appRouter.createCaller(makeCtx("staff"));
    await expect(staff.inventory.completeCountItem({ sessionId: 1, inventoryItemId: 7, count3f: "3", count5f: "4", sessionLabel: "Closing Count" })).resolves.toBeDefined();
    expect(saveQuickCount).toHaveBeenCalledWith([{ id: 7, count3f: "3", count5f: "4" }], 1, "Closing Count", 1);
    expect(markCountItemDone).toHaveBeenCalledWith(1, 7, 1);
  });

  it("blocks every remaining inventory-changing route while the reconciliation lock is active", async () => {
    vi.mocked(getInventoryReconciliationLock).mockResolvedValue({ id: 1, isLocked: 1, lockedAt: new Date(), lockedById: 1, unlockedAt: null, unlockedById: null, note: "Checking Utak data", updatedAt: new Date() });
    const staff = appRouter.createCaller(makeCtx("staff"));
    const manager = appRouter.createCaller(makeCtx("manager"));
    const chef = appRouter.createCaller(makeCtx("head_chef"));
    const lockedMessage = "Inventory is locked while the manager checks the Utak reconciliation";
    await expect(staff.inventory.update({ id: 1, name: "Coffee Beans" })).rejects.toThrow(lockedMessage);
    await expect(chef.inventory.delete({ id: 1 })).rejects.toThrow(lockedMessage);
    await expect(staff.inventory.bulkImport([{ name: "Milk" }])).rejects.toThrow(lockedMessage);
    await expect(staff.inventory.logUsage({ inventoryItemId: 1, quantityUsed: "1" })).rejects.toThrow(lockedMessage);
    await expect(staff.inventory.completeCountItem({ sessionId: 1, inventoryItemId: 1, count3f: "1", count5f: "2" })).rejects.toThrow(lockedMessage);
    await expect(staff.inventory.startCountSession({})).rejects.toThrow(lockedMessage);
    await expect(staff.inventory.completeCountSession({ sessionId: 1 })).resolves.toBeDefined();
  });

  it("staff cannot delete inventory items", async () => {
    const caller = appRouter.createCaller(makeCtx("staff"));
    await expect(caller.inventory.delete({ id: 1 })).rejects.toThrow();
  });

  it("head_chef can delete inventory items", async () => {
    const caller = appRouter.createCaller(makeCtx("head_chef"));
    const result = await caller.inventory.delete({ id: 1 });
    expect(result.success).toBe(true);
  });
});

describe("inventory comparison reports and alerts", () => {
  it("blocks staff from viewing or changing high-value alert settings", async () => {
    const staff = appRouter.createCaller(makeCtx("staff"));
    await expect(staff.inventoryReport.getHighValueWatchItems()).rejects.toThrow();
    await expect(staff.inventoryReport.setHighValueWatchItem({ inventoryItemId: 1, enabled: true, sharpDropPercent: 30 })).rejects.toThrow();
  });

  it("allows a manager to configure a high-value alert and writes an audit event", async () => {
    const manager = appRouter.createCaller(makeCtx("manager"));
    await expect(manager.inventoryReport.setHighValueWatchItem({ inventoryItemId: 1, enabled: true, sharpDropPercent: 35 })).resolves.toMatchObject({ enabled: true });
    expect(setHighValueWatchItem).toHaveBeenCalledWith({ inventoryItemId: 1, enabled: true, sharpDropPercent: 35, managerId: 1 });
    expect(writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({ entityType: "inventory_high_value_watch", entityId: 1, action: "update" }));
  });

  it("saves a manager report and dispatches each newly created high-value drop alert", async () => {
    vi.mocked(saveInventoryComparisonReport).mockResolvedValueOnce({
      id: 9,
      name: "September review",
      comparison: { baseline: { label: "Sep 7 – Sep 13" }, comparison: { label: "Sep 14 – Sep 20" }, summary: { increased: 0, decreased: 1, unchanged: 0, notCounted: 0 }, categorySummary: [] },
      createdAlerts: [{ id: 1, title: "High-value inventory drop: Coffee Beans", content: "Coffee Beans fell by 40%." }],
    } as any);
    const manager = appRouter.createCaller(makeCtx("manager"));
    await expect(manager.inventoryReport.saveConsolidationReport({ name: "September review", baselineWeekStart: "2026-09-07", comparisonWeekStart: "2026-09-14" })).resolves.toEqual({ id: 9, alertCount: 1 });
    expect(saveInventoryComparisonReport).toHaveBeenCalledWith({ name: "September review", baselineWeekStart: "2026-09-07", comparisonWeekStart: "2026-09-14", savedById: 1 });
    expect(notifyOwner).toHaveBeenCalledWith({ title: "High-value inventory drop: Coffee Beans", content: "Coffee Beans fell by 40%." });
    expect(writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({ entityType: "inventory_comparison_report", entityId: 9, action: "create" }));
  });

  it("blocks staff from saving or reading manager report snapshots", async () => {
    const staff = appRouter.createCaller(makeCtx("staff"));
    await expect(staff.inventoryReport.saveConsolidationReport({ name: "Test", baselineWeekStart: "2026-09-07", comparisonWeekStart: "2026-09-14" })).rejects.toThrow();
    await expect(staff.inventoryReport.getSavedConsolidationReports({ limit: 10 })).rejects.toThrow();
    await expect(staff.inventoryReport.getSavedConsolidationReportDetail({ reportId: 1 })).rejects.toThrow();
  });

  it("returns saved reports and report details to a manager", async () => {
    vi.mocked(getInventoryComparisonReports).mockResolvedValueOnce([{ id: 7, name: "Weekly review" }] as any);
    vi.mocked(getInventoryComparisonReportDetail).mockResolvedValueOnce({ id: 7, name: "Weekly review", rows: [] } as any);
    const manager = appRouter.createCaller(makeCtx("manager"));
    await expect(manager.inventoryReport.getSavedConsolidationReports({ limit: 10 })).resolves.toEqual([{ id: 7, name: "Weekly review" }]);
    await expect(manager.inventoryReport.getSavedConsolidationReportDetail({ reportId: 7 })).resolves.toMatchObject({ id: 7, name: "Weekly review" });
  });
});

describe("stock requests router", () => {
  it("staff can submit a stock request", async () => {
    const caller = appRouter.createCaller(makeCtx("staff"));
    const result = await caller.stockRequests.submit({ itemName: "Chicken Wings", quantityNeeded: "5", unit: "kg" });
    expect(result.success).toBe(true);
  });

  it("staff cannot do chef review", async () => {
    const caller = appRouter.createCaller(makeCtx("staff"));
    await expect(caller.stockRequests.chefReview({ id: 1, approved: true })).rejects.toThrow();
  });

  it("head_chef can do chef review", async () => {
    const caller = appRouter.createCaller(makeCtx("head_chef"));
    const result = await caller.stockRequests.chefReview({ id: 1, approved: true });
    expect(result.success).toBe(true);
  });

  it("only manager can do final approval", async () => {
    const chefCaller = appRouter.createCaller(makeCtx("head_chef"));
    await expect(chefCaller.stockRequests.managerReview({ id: 1, approved: true })).rejects.toThrow();
    const managerCaller = appRouter.createCaller(makeCtx("manager"));
    const result = await managerCaller.stockRequests.managerReview({ id: 1, approved: true });
    expect(result.success).toBe(true);
    expect(reviewStockRequests).toHaveBeenCalledWith(expect.objectContaining({ ids: [1], reviewerRole: "manager" }));
  });

  it("lets a manager directly bulk decide pending or chef-approved requests", async () => {
    const managerCaller = appRouter.createCaller(makeCtx("manager"));
    const result = await managerCaller.stockRequests.bulkReview({ ids: [11, 12], approved: false, remarks: "Out of stock until delivery" });
    expect(result.success).toBe(true);
    expect(reviewStockRequests).toHaveBeenCalledWith(expect.objectContaining({
      ids: [11, 12],
      reviewerRole: "manager",
      approved: false,
      remarks: "Out of stock until delivery",
    }));
  });

  it("allows the original staff member to create a fresh request from a rejection", async () => {
    const caller = appRouter.createCaller(makeCtx("staff"));
    const result = await caller.stockRequests.reRequest({ id: 9 });
    expect(result.success).toBe(true);
    expect(reRequestStock).toHaveBeenCalledWith(9, 1);
  });
});

describe("roster router", () => {
  it("allows only the manager to open a roster period", async () => {
    const staff = appRouter.createCaller(makeCtx("staff"));
    await expect(staff.roster.createPeriod({ label: "October payroll", startDate: "2026-11-01", endDate: "2026-11-15" })).rejects.toThrow("Only Manager");
    const manager = appRouter.createCaller(makeCtx("manager"));
    const result = await manager.roster.createPeriod({ label: "October payroll", startDate: "2026-11-01", endDate: "2026-11-15" });
    expect(result.success).toBe(true);
  });

  it("allows staff to submit Sunday Duty to an open, unlocked roster even if its legacy deadline is in the past", async () => {
    vi.mocked(getRosterPeriodById).mockResolvedValueOnce({
      id: 1,
      startDate: new Date("2026-10-01T00:00:00.000Z"),
      endDate: new Date("2026-10-15T00:00:00.000Z"),
      submissionDeadline: new Date("2026-09-24T00:00:00.000Z"),
      status: "open",
      staffEditsLocked: false,
    } as any);
    vi.mocked(getRosterDetail).mockResolvedValueOnce({ shifts: [], auditEvents: [] } as any);
    const staff = appRouter.createCaller(makeCtx("staff"));
    await expect(staff.roster.submitShift({ rosterPeriodId: 1, scheduledFor: "2026-10-04", timeIn: "12:00", timeOut: "21:30", designation: "barista" })).resolves.toMatchObject({ success: true });
    expect(createRosterShift).toHaveBeenCalledWith(expect.objectContaining({ rosterPeriodId: 1, staffUserId: 1, scheduledFor: "2026-10-04" }));
  });

  it("submits up to three fixed choices atomically and requires Sunday Duty in the first submission", async () => {
    const openPeriod = { id: 1, startDate: new Date("2026-10-01T00:00:00.000Z"), endDate: new Date("2026-10-15T00:00:00.000Z"), status: "open", staffEditsLocked: false } as any;
    vi.mocked(getRosterPeriodById).mockResolvedValueOnce(openPeriod);
    vi.mocked(getRosterDetail).mockResolvedValueOnce({ shifts: [], auditEvents: [] } as any);
    const staff = appRouter.createCaller(makeCtx("staff"));
    await expect(staff.roster.submitFixedShifts({ rosterPeriodId: 1, selections: [
      { scheduledFor: "2026-10-04", fixedShift: "sunday_duty", designation: "barista" },
      { scheduledFor: "2026-10-05", fixedShift: "morning_barista" },
      { scheduledFor: "2026-10-06", fixedShift: "day_cook" },
    ] })).resolves.toMatchObject({ success: true, ids: [21, 22] });
    expect(createRosterShiftsBatch).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ scheduledFor: "2026-10-04", timeIn: "12:00", timeOut: "21:30", designation: "barista" }),
      expect.objectContaining({ scheduledFor: "2026-10-05", timeIn: "07:15", timeOut: "16:30", designation: "barista" }),
    ]));

    vi.mocked(getRosterPeriodById).mockResolvedValueOnce(openPeriod);
    vi.mocked(getRosterDetail).mockResolvedValueOnce({ shifts: [], auditEvents: [] } as any);
    await expect(staff.roster.submitFixedShifts({ rosterPeriodId: 1, selections: [{ scheduledFor: "2026-10-05", fixedShift: "morning_barista" }] })).rejects.toThrow("Include one Sunday Duty");
  });

  it("blocks staff from bypassing fixed schedule templates on edits", async () => {
    const staff = appRouter.createCaller(makeCtx("staff"));
    vi.mocked(getRosterShiftById).mockResolvedValueOnce({ id: 4, rosterPeriodId: 1, staffUserId: 1, status: "pending" } as any);
    vi.mocked(getRosterPeriodById).mockResolvedValueOnce({ id: 1, startDate: new Date("2026-10-01T00:00:00.000Z"), endDate: new Date("2026-10-15T00:00:00.000Z"), status: "open", staffEditsLocked: false } as any);
    await expect(staff.roster.updateShift({ id: 4, scheduledFor: "2026-10-05", timeIn: "09:00", timeOut: "17:00", designation: "barista" })).rejects.toThrow("fixed shift picker");
  });

  it("keeps one Sunday Duty choice when staff move an existing Sunday shift", async () => {
    const sundayShift = { id: 4, rosterPeriodId: 1, staffUserId: 1, scheduledFor: new Date("2026-10-04T00:00:00.000Z"), timeIn: "12:00", timeOut: "21:30", designation: "barista", status: "pending" } as any;
    vi.mocked(getRosterShiftById).mockResolvedValueOnce(sundayShift);
    vi.mocked(getRosterPeriodById).mockResolvedValueOnce({ id: 1, startDate: new Date("2026-10-01T00:00:00.000Z"), endDate: new Date("2026-10-15T00:00:00.000Z"), status: "open", staffEditsLocked: false } as any);
    vi.mocked(getRosterDetail).mockResolvedValueOnce({ shifts: [sundayShift], auditEvents: [] } as any);
    const staff = appRouter.createCaller(makeCtx("staff"));
    await expect(staff.roster.updateShift({ id: 4, scheduledFor: "2026-10-05", timeIn: "07:15", timeOut: "16:30", designation: "barista" })).rejects.toThrow("Keep a Sunday Duty");
  });

  it("blocks staff from reviewing schedules and requires a rejection reason", async () => {
    const staff = appRouter.createCaller(makeCtx("staff"));
    await expect(staff.roster.reviewShifts({ rosterPeriodId: 1, shiftIds: [1], approved: true })).rejects.toThrow("Only Manager");
    const manager = appRouter.createCaller(makeCtx("manager"));
    await expect(manager.roster.reviewShifts({ rosterPeriodId: 1, shiftIds: [1], approved: false })).rejects.toThrow("common reason");
  });

  it("blocks staff schedule additions and edits when a manager lock is active", async () => {
    const lockedPeriod = {
      id: 1,
      label: "October payroll",
      startDate: new Date("2026-10-01T00:00:00.000Z"),
      endDate: new Date("2026-10-15T00:00:00.000Z"),
      submissionDeadline: new Date("2026-09-30T00:00:00.000Z"),
      status: "open",
      staffEditsLocked: true,
    } as any;
    vi.mocked(getRosterPeriodById).mockResolvedValueOnce(lockedPeriod);
    const staff = appRouter.createCaller(makeCtx("staff"));
    await expect(staff.roster.submitShift({ rosterPeriodId: 1, scheduledFor: "2026-10-03", timeIn: "08:00", timeOut: "17:00", designation: "barista" })).rejects.toThrow("currently locked");

    vi.mocked(getRosterShiftById).mockResolvedValueOnce({ id: 4, rosterPeriodId: 1, staffUserId: 1, status: "pending" } as any);
    vi.mocked(getRosterPeriodById).mockResolvedValueOnce(lockedPeriod);
    await expect(staff.roster.updateShift({ id: 4, scheduledFor: "2026-10-03", timeIn: "09:00", timeOut: "17:00", designation: "barista" })).rejects.toThrow("currently locked");
  });

  it("allows only a manager to change the staff edit lock and writes an immutable event", async () => {
    const staff = appRouter.createCaller(makeCtx("staff"));
    await expect(staff.roster.setStaffEditLock({ rosterPeriodId: 1, locked: true })).rejects.toThrow("Only Manager");

    vi.mocked(getRosterPeriodById).mockResolvedValueOnce({ id: 1, status: "open", staffEditsLocked: false } as any);
    const manager = appRouter.createCaller(makeCtx("manager"));
    await expect(manager.roster.setStaffEditLock({ rosterPeriodId: 1, locked: true })).resolves.toMatchObject({ locked: true, unchanged: false });
    expect(updateRosterPeriod).toHaveBeenCalledWith(1, { staffEditsLocked: true });
    expect(writeRosterAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ rosterPeriodId: 1, action: "staff_editing_locked", performedById: 1 }));
  });

  it("requires an audited manager override to correct an approved shift", async () => {
    const approvedShift = { id: 4, rosterPeriodId: 1, staffUserId: 2, scheduledFor: new Date("2026-10-03T00:00:00.000Z"), timeIn: "08:00", timeOut: "17:00", designation: "barista", otherDesignation: null, status: "approved" } as any;
    vi.mocked(getRosterShiftById).mockResolvedValueOnce(approvedShift);
    vi.mocked(getRosterPeriodById).mockResolvedValueOnce({ id: 1, startDate: new Date("2026-10-01T00:00:00.000Z"), endDate: new Date("2026-10-15T00:00:00.000Z"), status: "open", staffEditsLocked: true } as any);
    vi.mocked(getRosterDetail).mockResolvedValueOnce({ shifts: [approvedShift], auditEvents: [] } as any);

    const manager = appRouter.createCaller(makeCtx("manager"));
    await expect(manager.roster.overrideApprovedShift({ id: 4, scheduledFor: "2026-10-03", timeIn: "09:00", timeOut: "17:00", designation: "barista", reason: "Corrected opening shift time" })).resolves.toEqual({ success: true });
    expect(updateRosterShift).toHaveBeenCalledWith(4, expect.objectContaining({ status: "pending", timeIn: "09:00", reviewedById: null }));
    expect(writeRosterAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "manager_approval_overridden", rosterShiftId: 4, performedById: 1 }));
  });

  it("allows only a Manager to reopen a finalized roster and restores staff input", async () => {
    const staff = appRouter.createCaller(makeCtx("staff"));
    await expect(staff.roster.reopenFinalizedPeriod({ rosterPeriodId: 1 })).rejects.toThrow("Only Manager");

    vi.mocked(getRosterPeriodById).mockResolvedValueOnce({ id: 1, status: "finalized", staffEditsLocked: true, finalizedAt: new Date("2026-10-15T12:00:00.000Z") } as any);
    const manager = appRouter.createCaller(makeCtx("manager"));
    await expect(manager.roster.reopenFinalizedPeriod({ rosterPeriodId: 1 })).resolves.toEqual({ success: true });
    expect(updateRosterPeriod).toHaveBeenCalledWith(1, { status: "open", staffEditsLocked: false, finalizedById: null, finalizedAt: null });
    expect(writeRosterAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ rosterPeriodId: 1, action: "period_reopened", performedById: 1 }));

    vi.mocked(getRosterPeriodById).mockResolvedValueOnce({ id: 1, status: "open", staffEditsLocked: false } as any);
    await expect(manager.roster.reopenFinalizedPeriod({ rosterPeriodId: 1 })).rejects.toThrow("Only a finalized roster");
  });

  it("allows only Manager and Head Chef to export a DTR-ready approved schedule without status or hours", async () => {
    vi.mocked(getRosterPeriodById).mockResolvedValueOnce({
      id: 1,
      label: "October payroll",
      startDate: new Date("2026-10-01T00:00:00.000Z"),
      endDate: new Date("2026-10-15T00:00:00.000Z"),
      submissionDeadline: new Date("2026-09-24T00:00:00.000Z"),
      status: "finalized",
    } as any);
    vi.mocked(getRosterDetail).mockResolvedValueOnce({
      shifts: [{
        id: 4,
        rosterPeriodId: 1,
        staffUserId: 2,
        staffName: "Coffee Staff",
        scheduledFor: new Date("2026-10-01T00:00:00.000Z"),
        timeIn: "08:00",
        timeOut: "17:00",
        designation: "barista",
        otherDesignation: null,
        status: "approved",
      }],
      auditEvents: [],
    } as any);

    const staff = appRouter.createCaller(makeCtx("staff"));
    await expect(staff.roster.exportDtrSchedule({ rosterPeriodId: 1 })).rejects.toThrow("Only Manager or Head Chef");

    const headChef = appRouter.createCaller(makeCtx("head_chef"));
    const chefResult = await headChef.roster.exportDtrSchedule({ rosterPeriodId: 1 });
    expect(chefResult.dtrRows).toEqual([{ Date: "2026-10-01", Staff: "Coffee Staff", "Time In": "08:00", "Time Out": "17:00", Designation: "Barista" }]);
    expect(chefResult.dtrRows[0]).not.toHaveProperty("Status");
    expect(chefResult.dtrRows[0]).not.toHaveProperty("Hours");

    vi.mocked(getRosterPeriodById).mockResolvedValueOnce({
      id: 1,
      label: "October payroll",
      startDate: new Date("2026-10-01T00:00:00.000Z"),
      endDate: new Date("2026-10-15T00:00:00.000Z"),
      submissionDeadline: new Date("2026-09-24T00:00:00.000Z"),
      status: "finalized",
    } as any);
    vi.mocked(getRosterDetail).mockResolvedValueOnce({
      shifts: [{
        id: 4,
        rosterPeriodId: 1,
        staffUserId: 2,
        staffName: "Coffee Staff",
        scheduledFor: new Date("2026-10-01T00:00:00.000Z"),
        timeIn: "08:00",
        timeOut: "17:00",
        designation: "barista",
        otherDesignation: null,
        status: "approved",
      }],
      auditEvents: [],
    } as any);
    const manager = appRouter.createCaller(makeCtx("manager"));
    await expect(manager.roster.exportDtrSchedule({ rosterPeriodId: 1 })).resolves.toMatchObject({ rosterLabel: "October payroll" });
    expect(writeRosterAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "dtr_schedule_exported", rosterPeriodId: 1 }));
  });
});

describe("reconcile router", () => {
  it("exposes recurring flag history to authenticated users", async () => {
    const caller = appRouter.createCaller(makeCtx("staff"));
    await caller.reconcile.getRecurringDiscrepancyReviews({ limit: 25 });
    expect(getRecurringDiscrepancyReviews).toHaveBeenCalledWith(25, expect.objectContaining({ limit: 25 }));
  });

  it("allows only managers to record a recurring-item review and writes an audit entry", async () => {
    const staff = appRouter.createCaller(makeCtx("staff"));
    await expect(staff.reconcile.reviewRecurringDiscrepancy({ itemName: "Milk", occurrenceCount: 3, action: "review" })).rejects.toThrow("Only managers");

    const manager = appRouter.createCaller(makeCtx("manager"));
    await manager.reconcile.reviewRecurringDiscrepancy({ itemName: "Milk", occurrenceCount: 3, action: "monitor", note: "Check closing count procedure." });
    expect(reviewRecurringDiscrepancy).toHaveBeenCalledWith(expect.objectContaining({ itemName: "Milk", occurrenceCount: 3, action: "monitor", managerId: 1 }));
    expect(writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({ entityType: "recurring_discrepancy_flag", entityName: "Milk", reason: "Check closing count procedure." }));
  });

  it("records an audited deletion disposition only through the manager recurring-item workflow", async () => {
    vi.mocked(reviewRecurringDiscrepancy).mockResolvedValueOnce({ id: 2, inventoryItem: { id: 9, name: "Expired Syrup", quantity: "1.000" } as any });
    const manager = appRouter.createCaller(makeCtx("manager"));
    await manager.reconcile.reviewRecurringDiscrepancy({ itemName: "Expired Syrup", occurrenceCount: 4, action: "deleted", note: "No longer carried by the cafe." });
    expect(reviewRecurringDiscrepancy).toHaveBeenCalledWith(expect.objectContaining({ action: "deleted", managerId: 1 }));
    expect(writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "delete", entityId: 9, entityName: "Expired Syrup", reason: "No longer carried by the cafe." }));
  });

  it("creates and sends an owner alert when a newly settled item reaches the recurring threshold", async () => {
    vi.mocked(settleReconcileDiscrepancy).mockResolvedValueOnce({ rowId: 4, itemName: "Milk", settlementStatus: "settled", inventoryItemId: 1, appliedQuantity: "3.000" });
    vi.mocked(getDiscrepancyTrendInsights).mockResolvedValueOnce([{ itemName: "Milk", occurrences: 3, totalAbsVariance: 2.5, leadingDirection: "short", recommendation: "Recurring discrepancy", latestResolvedAt: new Date(), isRecurring: true }] as any);
    vi.mocked(createRecurringDiscrepancyNotification).mockResolvedValueOnce({ id: 3, title: "Recurring discrepancy: Milk", content: "Milk reached 3 discrepancies." });
    const manager = appRouter.createCaller(makeCtx("manager"));
    await manager.reconcile.settleDiscrepancy({ rowId: 4, action: "apply_utak_count" });
    expect(createRecurringDiscrepancyNotification).toHaveBeenCalledWith({ itemName: "Milk", occurrences: 3, totalAbsVariance: 2.5 });
    expect(notifyOwner).toHaveBeenCalledWith({ title: "Recurring discrepancy: Milk", content: "Milk reached 3 discrepancies." });
  });

  it("keeps owner alerts manager-only and allows managers to mark an alert as read", async () => {
    const staff = appRouter.createCaller(makeCtx("staff"));
    await expect(staff.reconcile.getOwnerNotifications({ limit: 10 })).rejects.toThrow("Only managers");
    await expect(staff.reconcile.markOwnerNotificationRead({ id: 2 })).rejects.toThrow("Only managers");
    const manager = appRouter.createCaller(makeCtx("manager"));
    await manager.reconcile.getOwnerNotifications({ limit: 10 });
    await manager.reconcile.markOwnerNotificationRead({ id: 2 });
    expect(getOwnerNotifications).toHaveBeenCalledWith(10);
    expect(markOwnerNotificationRead).toHaveBeenCalledWith(2);
  });

  it("passes a selected report date range to trend, category, and decision history queries", async () => {
    const manager = appRouter.createCaller(makeCtx("manager"));
    const range = { from: "2026-08-01", to: "2026-08-07" };
    await manager.reconcile.getTrendInsights(range);
    await manager.reconcile.getRecurringCategorySummary(range);
    await manager.reconcile.getRecurringDiscrepancyReviews({ limit: 100, ...range });
    expect(getDiscrepancyTrendInsights).toHaveBeenCalledWith(range);
    expect(getRecurringDiscrepancyCategorySummary).toHaveBeenCalledWith(range);
    expect(getRecurringDiscrepancyReviews).toHaveBeenCalledWith(100, expect.objectContaining(range));
  });
});

describe("leaves router", () => {
  it("any authenticated user can file a leave", async () => {
    const caller = appRouter.createCaller(makeCtx("staff"));
    const result = await caller.leaves.file({ leaveType: "sick", startDate: "2025-08-01", endDate: "2025-08-02" });
    expect(result.success).toBe(true);
  });

  it("calculates and stores precise overtime hours from the entered time range", async () => {
    const caller = appRouter.createCaller(makeCtx("staff"));
    const result = await caller.leaves.file({ leaveType: "overtime", startDate: "2025-08-01", endDate: "2025-08-01", adjustmentHours: "2", timeIn: "09:00", timeOut: "11:00" });
    expect(result.success).toBe(true);
    expect(createLeaveRequest).toHaveBeenCalledWith(expect.objectContaining({
      leaveType: "overtime",
      adjustmentHours: "2.00",
      timeIn: "09:00",
      timeOut: "11:00",
      startDate: "2025-08-01",
      endDate: "2025-08-01",
    }));
  });

  it("requires times or manual hours for an attendance adjustment", async () => {
    const caller = appRouter.createCaller(makeCtx("staff"));
    await expect(caller.leaves.file({ leaveType: "early_out", startDate: "2025-08-01", endDate: "2025-08-01" })).rejects.toThrow("Enter both times for automatic calculation");
  });

  it("accepts Early In time pairs and persists their calculated duration", async () => {
    const caller = appRouter.createCaller(makeCtx("staff"));
    await expect(caller.leaves.file({ leaveType: "early_in", startDate: "2025-08-01", endDate: "2025-08-01", timeIn: "06:30", timeOut: "08:00" })).resolves.toEqual({ success: true });
    expect(createLeaveRequest).toHaveBeenLastCalledWith(expect.objectContaining({ leaveType: "early_in", timeIn: "06:30", timeOut: "08:00", adjustmentHours: "1.50" }));
  });

  it("only manager can approve/reject leaves", async () => {
    const staffCaller = appRouter.createCaller(makeCtx("staff"));
    await expect(staffCaller.leaves.review({ id: 1, approved: true })).rejects.toThrow();
    const managerCaller = appRouter.createCaller(makeCtx("manager"));
    const result = await managerCaller.leaves.review({ id: 1, approved: true });
    expect(result.success).toBe(true);
  });
});

describe("portioning router", () => {
  it("preserves optional purchase cost when packs are created or updated for waste valuation", async () => {
    const caller = appRouter.createCaller(makeCtx("staff"));
    await caller.portioning.createPack({ ingredientName: "Chicken", totalWeight: "2", unit: "kg", purchaseCost: "400" });
    expect(createIngredientPack).toHaveBeenCalledWith(expect.objectContaining({ ingredientName: "Chicken", purchaseCost: "400" }));
    await caller.portioning.updatePack({ id: 4, purchaseCost: "450" });
    expect(updateIngredientPack).toHaveBeenCalledWith(4, expect.objectContaining({ purchaseCost: "450" }));
  });

  it("returns all allocations in one query so every pack can show allocated items without expansion", async () => {
    const caller = appRouter.createCaller(makeCtx("staff"));
    const allocations = await caller.portioning.listAllocations();
    expect(getAllPackAllocations).toHaveBeenCalledTimes(1);
    expect(allocations).toEqual([expect.objectContaining({ packId: 4, menuItem: "Lumpia" })]);
  });

  it("supports allocation create, update, and delete mutations that refresh the shared allocation view", async () => {
    const caller = appRouter.createCaller(makeCtx("staff"));
    vi.mocked(getIngredientPackById).mockResolvedValue({ id: 4, ingredientName: "Pork", totalWeight: "3.000", unit: "kg", status: "available" } as any);
    await caller.portioning.createAllocation({ packId: 4, menuItem: "Lumpia", weightAllocated: "1", allocationUnit: "kg", servingCount: 20 });
    expect(createPackAllocation).toHaveBeenCalledWith(expect.objectContaining({ packId: 4, normalizedAmount: "1000.000" }));
    await caller.portioning.updateAllocation({ id: 11, menuItem: "Lumpia Special" });
    expect(updatePackAllocation).toHaveBeenCalledWith(11, expect.objectContaining({ menuItem: "Lumpia Special", normalizedAmount: "1000.000" }));
    await caller.portioning.deleteAllocation({ id: 11 });
    expect(deletePackAllocation).toHaveBeenCalledWith(11);
  });

  it("returns a date-specific daily portioning and waste summary", async () => {
    vi.mocked(getDailyPortioningSummary).mockResolvedValueOnce({ allocations: [{ id: 11, menuItem: "Lumpia", servingCount: 20 }], wasteLogs: [{ id: 3, quantity: "0.250", unit: "kg" }] } as any);
    const caller = appRouter.createCaller(makeCtx("staff"));
    const result = await caller.portioning.dailySummary({ date: "2026-08-19" });
    expect(getDailyPortioningSummary).toHaveBeenCalledWith("2026-08-19");
    expect(result).toEqual(expect.objectContaining({ allocations: [expect.objectContaining({ menuItem: "Lumpia" })], wasteLogs: [expect.objectContaining({ quantity: "0.250" })] }));
  });

  it("records compatible portioning waste, deducts the source pack once, and retains a waste activity event", async () => {
    vi.mocked(getIngredientPackById).mockResolvedValue({ id: 4, ingredientName: "Pork", totalWeight: "3.000", unit: "kg", status: "in_use" } as any);
    const caller = appRouter.createCaller(makeCtx("staff"));
    const result = await caller.portioning.recordWaste({ packId: 4, quantity: "0.25", unit: "kg", recordedFor: "2026-08-19", reason: "Preparation trim" });
    expect(result).toEqual({ success: true, remainingWeight: "2.750", unit: "kg" });
    expect(recordPortioningWasteAndDeduct).toHaveBeenCalledWith(expect.objectContaining({
      packId: 4,
      quantity: "0.25",
      unit: "kg",
      normalizedAmount: "250.000",
      reason: "Preparation trim",
      loggedById: 1,
      recordedFor: new Date("2026-08-19T00:00:00.000Z"),
    }), 4, "2.750", "in_use");
  });

  it("prevents wastage from deducting more than the remaining pack quantity", async () => {
    vi.mocked(getIngredientPackById).mockResolvedValue({ id: 4, ingredientName: "Pork", totalWeight: "0.100", unit: "kg", status: "in_use" } as any);
    const caller = appRouter.createCaller(makeCtx("staff"));
    await expect(caller.portioning.recordWaste({ packId: 4, quantity: "0.25", unit: "kg", recordedFor: "2026-08-19", reason: "Spoilage" })).rejects.toThrow("Waste exceeds the remaining");
    expect(recordPortioningWasteAndDeduct).not.toHaveBeenCalled();
  });

  it("allows only managers to settle a discrepancy and writes an audit record", async () => {
    const staffCaller = appRouter.createCaller(makeCtx("staff"));
    await expect(staffCaller.reconcile.settleDiscrepancy({ rowId: 4, action: "apply_utak_count", resolutionNote: "Count verified" })).rejects.toMatchObject({ code: "FORBIDDEN" });

    const managerCaller = appRouter.createCaller(makeCtx("manager"));
    const result = await managerCaller.reconcile.settleDiscrepancy({ rowId: 4, action: "apply_utak_count", resolutionNote: "Count verified" });
    expect(result).toMatchObject({ rowId: 4, settlementStatus: "settled", appliedQuantity: "3.000" });
    expect(settleReconcileDiscrepancy).toHaveBeenCalledWith({ rowId: 4, action: "apply_utak_count", resolutionNote: "Count verified", managerId: 1 });
    expect(writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({ entityType: "reconcile_discrepancy", reason: "Count verified" }));
  });

  it("returns immutable discrepancy history and item-level trend insights", async () => {
    vi.mocked(getDiscrepancyHistory).mockResolvedValueOnce([{ id: 1, itemName: "Ground Pork", action: "apply_utak_count" }] as any);
    vi.mocked(getDiscrepancyTrendInsights).mockResolvedValueOnce([{ itemName: "Ground Pork", occurrences: 3, totalAbsVariance: 1.5, leadingDirection: "short" }] as any);
    const caller = appRouter.createCaller(makeCtx("manager"));
    await expect(caller.reconcile.getDiscrepancyHistory({ limit: 20 })).resolves.toHaveLength(1);
    await expect(caller.reconcile.getTrendInsights()).resolves.toEqual([expect.objectContaining({ itemName: "Ground Pork", occurrences: 3 })]);
  });
});

describe("dashboard router", () => {
  it("returns stats for any authenticated user", async () => {
    const caller = appRouter.createCaller(makeCtx("staff"));
    const result = await caller.dashboard.stats();
    expect(result?.inventoryCount).toBe(5);
  });

  it("only manager can list users", async () => {
    const staffCaller = appRouter.createCaller(makeCtx("staff"));
    await expect(staffCaller.dashboard.listUsers()).rejects.toThrow();
    const managerCaller = appRouter.createCaller(makeCtx("manager"));
    const result = await managerCaller.dashboard.listUsers();
    expect(Array.isArray(result)).toBe(true);
  });
});
