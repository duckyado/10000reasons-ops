import {
  boolean,
  date,
  decimal,
  int,
  longtext,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/mysql-core";

// ─── Users ───────────────────────────────────────────────────────────────────
export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  // Staff login (username + password). Null for Google-only accounts.
  username: varchar("username", { length: 64 }).unique(),
  passwordHash: varchar("passwordHash", { length: 255 }),
  // 1 after a Manager reset: the person must choose a new password at sign-in.
  mustChangePassword: int("mustChangePassword").default(0).notNull(),
  // Raised on password reset/change so older sign-ins stop working.
  sessionVersion: int("sessionVersion").default(0).notNull(),
  // Set when a Manager removes an account that has history: hidden, can't sign in.
  removedAt: timestamp("removedAt"),
  role: mysqlEnum("role", ["staff", "head_chef", "manager"]).default("staff").notNull(),
  isApproved: int("isApproved").default(0).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

// ─── Inventory Items ─────────────────────────────────────────────────────────
export const inventoryItems = mysqlTable("inventory_items", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  quantity: decimal("quantity", { precision: 10, scale: 3 }).notNull().default("0"),
  unit: varchar("unit", { length: 50 }).notNull(),
  category: varchar("category", { length: 100 }),
  expiryDate: date("expiryDate"),
  lowStockThreshold: decimal("lowStockThreshold", { precision: 10, scale: 3 }).default("0"),
  notes: text("notes"),
  createdById: int("createdById"),
  count3f: decimal("count3f", { precision: 10, scale: 3 }).notNull().default("0"),
  count5f: decimal("count5f", { precision: 10, scale: 3 }).notNull().default("0"),
  lastEncodedById: int("lastEncodedById"),
  lastCountedAt: timestamp("lastCountedAt"),
  isEditLocked: int("isEditLocked").notNull().default(0),
  editLockedAt: timestamp("editLockedAt"),
  editLockedById: int("editLockedById"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const inventoryEditRequests = mysqlTable("inventory_edit_requests", {
  id: int("id").autoincrement().primaryKey(),
  inventoryItemId: int("inventoryItemId").notNull(),
  requestedById: int("requestedById").notNull(),
  reason: text("reason").notNull(),
  status: mysqlEnum("status", ["pending", "approved", "denied", "cancelled"]).notNull().default("pending"),
  reviewedById: int("reviewedById"),
  reviewedAt: timestamp("reviewedAt"),
  reviewerNote: text("reviewerNote"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type InventoryEditRequest = typeof inventoryEditRequests.$inferSelect;

// ─── Inventory-wide Utak Reconciliation Lock ──────────────────────────────────
// This table keeps one operational lock state for the whole inventory. Existing
// per-item lock fields remain untouched for historical compatibility only.
export const inventoryReconciliationLocks = mysqlTable("inventory_reconciliation_locks", {
  id: int("id").autoincrement().primaryKey(),
  isLocked: int("isLocked").notNull().default(0),
  lockedAt: timestamp("lockedAt"),
  lockedById: int("lockedById"),
  unlockedAt: timestamp("unlockedAt"),
  unlockedById: int("unlockedById"),
  note: text("note"),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type InventoryReconciliationLock = typeof inventoryReconciliationLocks.$inferSelect;

// ─── Inventory Count History ─────────────────────────────────────────────────
export const inventoryCountHistory = mysqlTable("inventory_count_history", {
  id: int("id").autoincrement().primaryKey(),
  inventoryItemId: int("inventoryItemId").notNull(),
  count3f: decimal("count3f", { precision: 10, scale: 3 }).notNull().default("0"),
  count5f: decimal("count5f", { precision: 10, scale: 3 }).notNull().default("0"),
  totalCount: decimal("totalCount", { precision: 10, scale: 3 }).notNull().default("0"),
  encodedById: int("encodedById").notNull(),
  sessionLabel: varchar("sessionLabel", { length: 128 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type InventoryCountHistory = typeof inventoryCountHistory.$inferSelect;
export type InsertInventoryCountHistory = typeof inventoryCountHistory.$inferInsert;

// Pre-reset counts live separately from staff count history so a backup does not
// become a new physical count in weekly inventory comparisons.
export const inventoryResetSnapshots = mysqlTable("inventory_reset_snapshots", {
  id: int("id").autoincrement().primaryKey(),
  requestId: varchar("requestId", { length: 64 }).notNull().unique(),
  performedById: int("performedById").notNull(),
  itemCount: int("itemCount").notNull(),
  closedSharedSessions: int("closedSharedSessions").notNull().default(0),
  snapshotData: longtext("snapshotData").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

// ─── Shift-safe Inventory Count Sessions ──────────────────────────────────────
export const inventoryCountSessions = mysqlTable("inventory_count_sessions", {
  id: int("id").autoincrement().primaryKey(),
  label: varchar("label", { length: 128 }),
  status: mysqlEnum("status", ["active", "handoff_pending", "completed", "cancelled"]).default("active").notNull(),
  handoffNote: text("handoffNote"),
  createdById: int("createdById").notNull(),
  handedOffById: int("handedOffById"),
  handedOffAt: timestamp("handedOffAt"),
  verifiedById: int("verifiedById"),
  verifiedAt: timestamp("verifiedAt"),
  completedAt: timestamp("completedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const inventoryCountSessionItems = mysqlTable("inventory_count_session_items", {
  id: int("id").autoincrement().primaryKey(),
  sessionId: int("sessionId").notNull(),
  inventoryItemId: int("inventoryItemId").notNull(),
  status: mysqlEnum("status", ["not_started", "in_progress", "completed"]).default("not_started").notNull(),
  startedById: int("startedById"),
  startedAt: timestamp("startedAt"),
  completedById: int("completedById"),
  completedAt: timestamp("completedAt"),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const inventoryCountSessionContributors = mysqlTable("inventory_count_session_contributors", {
  id: int("id").autoincrement().primaryKey(),
  sessionId: int("sessionId").notNull(),
  inventoryItemId: int("inventoryItemId").notNull(),
  userId: int("userId").notNull(),
  contributedAt: timestamp("contributedAt").defaultNow().notNull(),
});

export type InventoryCountSession = typeof inventoryCountSessions.$inferSelect;
export type InventoryCountSessionItem = typeof inventoryCountSessionItems.$inferSelect;
export type InventoryCountSessionContributor = typeof inventoryCountSessionContributors.$inferSelect;

// ─── Audit Log ───────────────────────────────────────────────────────────────
export const auditLog = mysqlTable("audit_log", {
  id: int("id").autoincrement().primaryKey(),
  action: mysqlEnum("action", ["create", "update", "delete"]).notNull(),
  entityType: varchar("entityType", { length: 64 }).notNull().default("inventory_item"),
  entityId: int("entityId"),
  entityName: varchar("entityName", { length: 255 }),
  details: text("details"),
  beforeValue: text("beforeValue"),
  afterValue: text("afterValue"),
  reason: text("reason"),
  performedById: int("performedById").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type AuditLog = typeof auditLog.$inferSelect;

// ─── Reconcile Sessions ───────────────────────────────────────────────────────
export const reconcileSessions = mysqlTable("reconcile_sessions", {
  id: int("id").autoincrement().primaryKey(),
  sessionLabel: varchar("sessionLabel", { length: 255 }),
  uploadedById: int("uploadedById").notNull(),
  totalItems: int("totalItems").notNull().default(0),
  matchCount: int("matchCount").notNull().default(0),
  discrepancyCount: int("discrepancyCount").notNull().default(0),
  missingInSiteCount: int("missingInSiteCount").notNull().default(0),
  missingInUtakCount: int("missingInUtakCount").notNull().default(0),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type ReconcileSession = typeof reconcileSessions.$inferSelect;

export const reconcileRows = mysqlTable("reconcile_rows", {
  id: int("id").autoincrement().primaryKey(),
  sessionId: int("sessionId").notNull(),
  itemName: varchar("itemName", { length: 255 }).notNull(),
  utakQty: varchar("utakQty", { length: 64 }),
  utakUnit: varchar("utakUnit", { length: 64 }),
  siteQty: varchar("siteQty", { length: 64 }),
  siteUnit: varchar("siteUnit", { length: 64 }),
  qtyDiff: varchar("qtyDiff", { length: 64 }),
  pctDiff: varchar("pctDiff", { length: 64 }),
  status: mysqlEnum("status", ["match", "discrepancy", "missing_site", "missing_utak", "unit_mismatch", "needs_review"]).notNull(),
  correctedUnit: varchar("correctedUnit", { length: 64 }),
  matchNote: text("matchNote"),
  settlementStatus: mysqlEnum("settlementStatus", ["open", "settled", "dismissed"]).notNull().default("open"),
  settlementAction: mysqlEnum("settlementAction", ["apply_utak_count", "dismissed"]),
  settlementNote: text("settlementNote"),
  settledById: int("settledById"),
  settledAt: timestamp("settledAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type ReconcileRow = typeof reconcileRows.$inferSelect;

// ─── Immutable Reconciliation Discrepancy History ─────────────────────────────
export const reconcileDiscrepancyEvents = mysqlTable("reconcile_discrepancy_events", {
  id: int("id").autoincrement().primaryKey(),
  reconcileRowId: int("reconcileRowId").notNull(),
  sessionId: int("sessionId").notNull(),
  inventoryItemId: int("inventoryItemId"),
  itemName: varchar("itemName", { length: 255 }).notNull(),
  systemQty: varchar("systemQty", { length: 64 }),
  systemUnit: varchar("systemUnit", { length: 64 }),
  countedQty: varchar("countedQty", { length: 64 }),
  countedUnit: varchar("countedUnit", { length: 64 }),
  qtyDiff: varchar("qtyDiff", { length: 64 }),
  pctDiff: varchar("pctDiff", { length: 64 }),
  direction: mysqlEnum("direction", ["over", "short", "missing", "unit_review"]).notNull(),
  action: mysqlEnum("action", ["apply_utak_count", "dismissed"]).notNull(),
  resolutionNote: text("resolutionNote"),
  resolvedById: int("resolvedById").notNull(),
  resolvedAt: timestamp("resolvedAt").defaultNow().notNull(),
});
export type ReconcileDiscrepancyEvent = typeof reconcileDiscrepancyEvents.$inferSelect;

// ─── Recurring Discrepancy Reviews ────────────────────────────────────────────
export const recurringDiscrepancyReviews = mysqlTable("recurring_discrepancy_reviews", {
  id: int("id").autoincrement().primaryKey(),
  itemName: varchar("itemName", { length: 255 }).notNull(),
  inventoryItemId: int("inventoryItemId"),
  occurrenceCount: int("occurrenceCount").notNull(),
  action: mysqlEnum("action", ["monitor", "review", "deleted"]).notNull(),
  note: text("note"),
  reviewedById: int("reviewedById").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type RecurringDiscrepancyReview = typeof recurringDiscrepancyReviews.$inferSelect;

// ─── Owner Notifications ──────────────────────────────────────────────────────
export const ownerNotifications = mysqlTable("owner_notifications", {
  id: int("id").autoincrement().primaryKey(),
  type: mysqlEnum("type", ["recurring_discrepancy", "high_value_inventory_drop"]).notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  content: text("content").notNull(),
  itemName: varchar("itemName", { length: 255 }),
  inventoryItemId: int("inventoryItemId"),
  comparisonReportId: int("comparisonReportId"),
  alertKey: varchar("alertKey", { length: 255 }).unique(),
  readAt: timestamp("readAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type OwnerNotification = typeof ownerNotifications.$inferSelect;

// ─── Inventory Comparison Reports & High-value Monitoring ─────────────────────
// A saved report records the exact weekly comparison that a manager reviewed.
// The row snapshot means later inventory edits cannot rewrite a prior report.
export const inventoryComparisonReports = mysqlTable("inventory_comparison_reports", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 160 }).notNull(),
  baselineWeekStart: date("baselineWeekStart").notNull(),
  comparisonWeekStart: date("comparisonWeekStart").notNull(),
  baselineLabel: varchar("baselineLabel", { length: 128 }).notNull(),
  comparisonLabel: varchar("comparisonLabel", { length: 128 }).notNull(),
  summaryJson: text("summaryJson").notNull(),
  savedById: int("savedById").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const inventoryComparisonReportRows = mysqlTable("inventory_comparison_report_rows", {
  id: int("id").autoincrement().primaryKey(),
  reportId: int("reportId").notNull(),
  inventoryItemId: int("inventoryItemId"),
  itemName: varchar("itemName", { length: 255 }).notNull(),
  itemCategory: varchar("itemCategory", { length: 100 }),
  unit: varchar("unit", { length: 50 }),
  baselineCount3f: decimal("baselineCount3f", { precision: 12, scale: 3 }),
  baselineCount5f: decimal("baselineCount5f", { precision: 12, scale: 3 }),
  baselineTotal: decimal("baselineTotal", { precision: 12, scale: 3 }),
  comparisonCount3f: decimal("comparisonCount3f", { precision: 12, scale: 3 }),
  comparisonCount5f: decimal("comparisonCount5f", { precision: 12, scale: 3 }),
  comparisonTotal: decimal("comparisonTotal", { precision: 12, scale: 3 }),
  delta3f: decimal("delta3f", { precision: 12, scale: 3 }),
  delta5f: decimal("delta5f", { precision: 12, scale: 3 }),
  deltaTotal: decimal("deltaTotal", { precision: 12, scale: 3 }),
  dropPercent: decimal("dropPercent", { precision: 8, scale: 2 }),
  trend: mysqlEnum("trend", ["increased", "decreased", "unchanged", "not_counted"]).notNull(),
});

// Managers identify critical/high-value items rather than relying on a guessed
// monetary value. A 30% weekly drop is the default and may be adjusted per item.
export const inventoryHighValueWatchItems = mysqlTable("inventory_high_value_watch_items", {
  id: int("id").autoincrement().primaryKey(),
  inventoryItemId: int("inventoryItemId").notNull().unique(),
  sharpDropPercent: decimal("sharpDropPercent", { precision: 5, scale: 2 }).notNull().default("30"),
  updatedById: int("updatedById").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type InventoryComparisonReport = typeof inventoryComparisonReports.$inferSelect;
export type InventoryComparisonReportRow = typeof inventoryComparisonReportRows.$inferSelect;
export type InventoryHighValueWatchItem = typeof inventoryHighValueWatchItems.$inferSelect;

export type InventoryItem = typeof inventoryItems.$inferSelect;
export type InsertInventoryItem = typeof inventoryItems.$inferInsert;

// ─── Inventory Usage Log ─────────────────────────────────────────────────────
export const inventoryUsageLogs = mysqlTable("inventory_usage_logs", {
  id: int("id").autoincrement().primaryKey(),
  inventoryItemId: int("inventoryItemId").notNull(),
  quantityUsed: decimal("quantityUsed", { precision: 10, scale: 3 }).notNull(),
  usedById: int("usedById"),
  notes: text("notes"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type InventoryUsageLog = typeof inventoryUsageLogs.$inferSelect;

// ─── Portioning: Ingredient Packs ────────────────────────────────────────────
export const ingredientPacks = mysqlTable("ingredient_packs", {
  id: int("id").autoincrement().primaryKey(),
  ingredientName: varchar("ingredientName", { length: 255 }).notNull(),
  totalWeight: decimal("totalWeight", { precision: 10, scale: 3 }).notNull(),
  unit: varchar("unit", { length: 50 }).notNull().default("kg"),
  purchaseCost: decimal("purchaseCost", { precision: 12, scale: 2 }),
  purchaseDate: date("purchaseDate"),
  status: mysqlEnum("status", ["available", "in_use", "depleted"]).default("available").notNull(),
  notes: text("notes"),
  loggedById: int("loggedById"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type IngredientPack = typeof ingredientPacks.$inferSelect;
export type InsertIngredientPack = typeof ingredientPacks.$inferInsert;

// ─── Portioning: Pack Allocations ────────────────────────────────────────────
export const packAllocations = mysqlTable("pack_allocations", {
  id: int("id").autoincrement().primaryKey(),
  packId: int("packId").notNull(),
  menuItem: varchar("menuItem", { length: 255 }).notNull(),
  weightAllocated: decimal("weightAllocated", { precision: 10, scale: 3 }).notNull(),
  allocationUnit: varchar("allocationUnit", { length: 50 }).notNull().default("g"),
  normalizedAmount: decimal("normalizedAmount", { precision: 12, scale: 3 }),
  servingCount: int("servingCount").notNull().default(0),
  notes: text("notes"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type PackAllocation = typeof packAllocations.$inferSelect;
export type InsertPackAllocation = typeof packAllocations.$inferInsert;

// ─── Portioning: Waste Logs ──────────────────────────────────────────────────
export const portioningWasteLogs = mysqlTable("portioning_waste_logs", {
  id: int("id").autoincrement().primaryKey(),
  packId: int("packId").notNull(),
  quantity: decimal("quantity", { precision: 10, scale: 3 }).notNull(),
  unit: varchar("unit", { length: 50 }).notNull(),
  normalizedAmount: decimal("normalizedAmount", { precision: 12, scale: 3 }),
  reason: text("reason"),
  recordedFor: date("recordedFor").notNull(),
  loggedById: int("loggedById").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type PortioningWasteLog = typeof portioningWasteLogs.$inferSelect;
export type InsertPortioningWasteLog = typeof portioningWasteLogs.$inferInsert;

// ─── Stock Requests ───────────────────────────────────────────────────────────
export const stockRequests = mysqlTable("stock_requests", {
  id: int("id").autoincrement().primaryKey(),
  itemName: varchar("itemName", { length: 255 }).notNull(),
  quantityNeeded: decimal("quantityNeeded", { precision: 10, scale: 3 }).notNull(),
  unit: varchar("unit", { length: 50 }).notNull(),
  quantityRemaining: decimal("quantityRemaining", { precision: 10, scale: 3 }),
  remainingUnit: varchar("remainingUnit", { length: 50 }),
  remarks: text("remarks"),
  status: mysqlEnum("status", [
    "pending",
    "chef_approved",
    "chef_rejected",
    "manager_approved",
    "manager_rejected",
  ])
    .default("pending")
    .notNull(),
  submittedById: int("submittedById").notNull(),
  chefReviewedById: int("chefReviewedById"),
  chefReviewedAt: timestamp("chefReviewedAt"),
  chefRemarks: text("chefRemarks"),
  managerReviewedById: int("managerReviewedById"),
  managerReviewedAt: timestamp("managerReviewedAt"),
  managerRemarks: text("managerRemarks"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type StockRequest = typeof stockRequests.$inferSelect;
export type InsertStockRequest = typeof stockRequests.$inferInsert;

// ─── Lab Student Promo ────────────────────────────────────────────────────────
// The normalized slip number is unique so concurrent counter staff cannot apply
// the same Vitalab transaction slip twice. Claims are voided—not deleted—to keep
// the original slip permanently blocked and the promotional record traceable.
export const labStudentPromoSettings = mysqlTable("lab_student_promo_settings", {
  id: int("id").autoincrement().primaryKey(),
  promoStartDate: date("promoStartDate").notNull(),
  promoEndDate: date("promoEndDate").notNull(),
  discountAmount: decimal("discountAmount", { precision: 10, scale: 2 }).notNull().default("25"),
  minimumSlipAmount: decimal("minimumSlipAmount", { precision: 12, scale: 2 }).notNull().default("900"),
  validityDays: int("validityDays").notNull().default(7),
  updatedById: int("updatedById"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const labStudentPromoClaims = mysqlTable("lab_student_promo_claims", {
  id: int("id").autoincrement().primaryKey(),
  slipNumber: varchar("slipNumber", { length: 128 }).notNull(),
  normalizedSlipNumber: varchar("normalizedSlipNumber", { length: 128 }).notNull().unique(),
  studentInitials: varchar("studentInitials", { length: 32 }).notNull(),
  slipDate: date("slipDate").notNull(),
  slipAmount: decimal("slipAmount", { precision: 12, scale: 2 }).notNull(),
  school: varchar("school", { length: 255 }).notNull(),
  cafeReceiptNumber: varchar("cafeReceiptNumber", { length: 128 }).notNull(),
  discountAmount: decimal("discountAmount", { precision: 10, scale: 2 }).notNull(),
  status: mysqlEnum("status", ["active", "voided"]).notNull().default("active"),
  claimedById: int("claimedById").notNull(),
  claimedAt: timestamp("claimedAt").defaultNow().notNull(),
  voidedById: int("voidedById"),
  voidedAt: timestamp("voidedAt"),
  voidReason: text("voidReason"),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const labStudentPromoClaimAuditEvents = mysqlTable("lab_student_promo_claim_audit_events", {
  id: int("id").autoincrement().primaryKey(),
  claimId: int("claimId").notNull(),
  action: mysqlEnum("action", ["created", "edited", "voided"]).notNull(),
  beforeValue: text("beforeValue"),
  afterValue: text("afterValue"),
  reason: text("reason"),
  performedById: int("performedById").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type LabStudentPromoSettings = typeof labStudentPromoSettings.$inferSelect;
export type LabStudentPromoClaim = typeof labStudentPromoClaims.$inferSelect;
export type InsertLabStudentPromoClaim = typeof labStudentPromoClaims.$inferInsert;
export type LabStudentPromoClaimAuditEvent = typeof labStudentPromoClaimAuditEvents.$inferSelect;

// ─── Staff Rosters & Payroll Scheduling ───────────────────────────────────────
// A roster period is manager-controlled. Staff add their own shifts while the
// period is open and unlocked. Archived rows retain history but are hidden by
// default. The legacy deadline column no longer controls access.
export const rosterPeriods = mysqlTable("roster_periods", {
  id: int("id").autoincrement().primaryKey(),
  label: varchar("label", { length: 128 }).notNull(),
  startDate: date("startDate").notNull(),
  endDate: date("endDate").notNull(),
  submissionDeadline: date("submissionDeadline").notNull(),
  status: mysqlEnum("status", ["open", "finalized", "archived"]).notNull().default("open"),
  staffEditsLocked: boolean("staffEditsLocked").notNull().default(false),
  createdById: int("createdById").notNull(),
  finalizedById: int("finalizedById"),
  finalizedAt: timestamp("finalizedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const rosterShifts = mysqlTable("roster_shifts", {
  id: int("id").autoincrement().primaryKey(),
  rosterPeriodId: int("rosterPeriodId").notNull(),
  staffUserId: int("staffUserId").notNull(),
  scheduledFor: date("scheduledFor").notNull(),
  timeIn: varchar("timeIn", { length: 5 }).notNull(),
  timeOut: varchar("timeOut", { length: 5 }).notNull(),
  designation: varchar("designation", { length: 50 }).notNull(),
  otherDesignation: varchar("otherDesignation", { length: 100 }),
  kind: mysqlEnum("kind", ["duty", "day_off", "leave"]).notNull().default("duty"),
  fixedShift: varchar("fixedShift", { length: 40 }),
  specialHoursId: int("specialHoursId"),
  specialHoursReviewRequired: boolean("specialHoursReviewRequired").notNull().default(false),
  status: mysqlEnum("status", ["pending", "approved", "rejected"]).notNull().default("pending"),
  submittedById: int("submittedById").notNull(),
  submittedAt: timestamp("submittedAt").defaultNow().notNull(),
  reviewedById: int("reviewedById"),
  reviewedAt: timestamp("reviewedAt"),
  reviewerNote: text("reviewerNote"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

// Rules are optional manager overrides. In their absence, the application uses
// its clearly displayed default coverage warning of 1–2 people per active role.
export const rosterCoverageRules = mysqlTable("roster_coverage_rules", {
  id: int("id").autoincrement().primaryKey(),
  designation: varchar("designation", { length: 50 }).notNull().unique(),
  minimumStaff: int("minimumStaff").notNull().default(1),
  maximumStaff: int("maximumStaff").notNull().default(2),
  updatedById: int("updatedById").notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

// Append-only history preserves the original staff submission and every
// manager adjustment, approval, rejection, re-open, and finalization decision.
export const rosterAuditEvents = mysqlTable("roster_audit_events", {
  id: int("id").autoincrement().primaryKey(),
  rosterPeriodId: int("rosterPeriodId").notNull(),
  rosterShiftId: int("rosterShiftId"),
  action: varchar("action", { length: 64 }).notNull(),
  details: text("details"),
  beforeValue: text("beforeValue"),
  afterValue: text("afterValue"),
  performedById: int("performedById").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type RosterPeriod = typeof rosterPeriods.$inferSelect;
export type InsertRosterPeriod = typeof rosterPeriods.$inferInsert;
export type RosterShift = typeof rosterShifts.$inferSelect;
export type InsertRosterShift = typeof rosterShifts.$inferInsert;
export type RosterCoverageRule = typeof rosterCoverageRules.$inferSelect;
export type RosterAuditEvent = typeof rosterAuditEvents.$inferSelect;

// Date-specific exceptions replace selectable fixed hours for their shift code.
// Existing submissions are flagged, never silently rewritten.
export const rosterSpecialHours = mysqlTable("roster_special_hours", {
  id: int("id").autoincrement().primaryKey(),
  rosterPeriodId: int("rosterPeriodId").notNull(),
  scheduledFor: date("scheduledFor").notNull(),
  fixedShift: varchar("fixedShift", { length: 40 }).notNull(),
  designation: varchar("designation", { length: 50 }),
  timeIn: varchar("timeIn", { length: 5 }).notNull(),
  timeOut: varchar("timeOut", { length: 5 }).notNull(),
  note: varchar("note", { length: 500 }).notNull(),
  createdById: int("createdById").notNull(),
  updatedById: int("updatedById").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const rosterChangeRequests = mysqlTable("roster_change_requests", {
  id: int("id").autoincrement().primaryKey(),
  rosterPeriodId: int("rosterPeriodId").notNull(),
  rosterShiftId: int("rosterShiftId").notNull(),
  requestedById: int("requestedById").notNull(),
  reason: varchar("reason", { length: 500 }).notNull(),
  originalShift: text("originalShift").notNull(),
  proposedShift: text("proposedShift").notNull(),
  status: mysqlEnum("status", ["pending", "approved", "rejected", "cancelled"]).notNull().default("pending"),
  reviewerNote: varchar("reviewerNote", { length: 500 }),
  reviewedById: int("reviewedById"),
  reviewedAt: timestamp("reviewedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

// ─── Staff Notifications (bell + phone + email) ──────────────────────────────
export const userNotifications = mysqlTable("user_notifications", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  type: varchar("type", { length: 64 }).notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  content: text("content").notNull(),
  link: varchar("link", { length: 255 }),
  readAt: timestamp("readAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type UserNotification = typeof userNotifications.$inferSelect;

// Browser/phone push subscriptions — one row per device a user turned on.
export const pushSubscriptions = mysqlTable("push_subscriptions", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  endpoint: varchar("endpoint", { length: 768 }).notNull().unique(),
  p256dh: varchar("p256dh", { length: 255 }).notNull(),
  auth: varchar("auth", { length: 255 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;

// Small key/value store for settings the app creates for itself (push keys).
export const appSettings = mysqlTable("app_settings", {
  settingKey: varchar("settingKey", { length: 100 }).primaryKey(),
  settingValue: text("settingValue").notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
