import { and, desc, eq, gte, inArray, lt, lte, or, sql } from "drizzle-orm";
import { drizzle, type MySql2Database } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import { alias } from "drizzle-orm/mysql-core";
import {
  IngredientPack,
  InsertIngredientPack,
  InsertInventoryItem,
  InsertPackAllocation,
  InsertPortioningWasteLog,
  InsertStockRequest,
  InsertUser,
  User,
  InventoryItem,
  PackAllocation,
  StockRequest,
  ingredientPacks,
  inventoryItems,
  inventoryUsageLogs,
  inventoryCountHistory,
  inventoryResetSnapshots,
  inventoryCountSessions,
  inventoryCountSessionItems,
  inventoryCountSessionContributors,
  inventoryReconciliationLocks,
  inventoryComparisonReportRows,
  inventoryComparisonReports,
  inventoryHighValueWatchItems,
  labStudentPromoClaimAuditEvents,
  labStudentPromoClaims,
  labStudentPromoSettings,
  auditLog,
  reconcileDiscrepancyEvents,
  recurringDiscrepancyReviews,
  ownerNotifications,
  reconcileSessions,
  reconcileRows,
  packAllocations,
  portioningWasteLogs,
  rosterAuditEvents,
  rosterCoverageRules,
  rosterPeriods,
  rosterShifts,
  stockRequests,
  users,
} from "../drizzle/schema";
import { ENV } from "./_core/env";
import { summarizeCountSessionProgress } from "../shared/countProgress";
import { aggregateUsageTrend } from "../shared/usageTrend";
import { areCompatibleUnits, fromBaseAmount, toBaseAmount } from "../shared/units";
import { buildDiscrepancyTrendInsights } from "../shared/discrepancyTrends";
import { summarizeRecurringFlagsByCategory } from "../shared/recurringCategorySummary";
import { addDaysISO, buildConsolidationComparison, formatConsolidationWeek, latestWeeklyConsolidation, startOfWeekISO, summarizeConsolidationComparison } from "../shared/weeklyConsolidation";
import { buildComparisonCategorySummary, findSharpWeeklyDrops, getDropPercent } from "../shared/comparisonEnhancements";
import { LAB_PROMO_DEFAULTS, dateKey as promoDateKey, manilaDateKey } from "../shared/labStudentPromo";
import { runInventoryReset } from "./inventoryReset";

let _db: MySql2Database<Record<string, unknown>> | null = null;
let _pool: mysql.Pool | null = null;

/** TiDB Cloud (and most hosted MySQL) require an encrypted connection. */
function poolOptionsFromUrl(databaseUrl: string): mysql.PoolOptions {
  const url = new URL(databaseUrl);
  const host = url.hostname;
  const isLocal = host === "localhost" || host === "127.0.0.1" || host === "::1";
  const sslDisabled = url.searchParams.get("ssl") === "false";
  url.searchParams.delete("ssl");
  return {
    uri: url.toString(),
    timezone: "Z",
    connectionLimit: 5,
    enableKeepAlive: true,
    ...(isLocal || sslDisabled ? {} : { ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true } }),
  };
}

export function getPool() {
  if (!_pool && ENV.databaseUrl) {
    _pool = mysql.createPool(poolOptionsFromUrl(ENV.databaseUrl));
    // Read and write all timestamps in UTC, whatever the database's own clock is.
    _pool.on("connection", connection => {
      connection.query("SET time_zone = '+00:00'");
    });
  }
  return _pool;
}

export async function getDb() {
  if (!_db) {
    try {
      const pool = getPool();
      if (pool) _db = drizzle(pool);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

// ─── Users ────────────────────────────────────────────────────────────────────
/** Never send password hashes to the browser. */
export type SafeUser = Omit<User, "passwordHash"> & { hasPassword: boolean };
export function toSafeUser(user: User): SafeUser {
  const { passwordHash, ...rest } = user;
  return { ...rest, hasPassword: Boolean(passwordHash) };
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function getUserById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return result[0];
}

export async function getUserByUsername(username: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.username, username)).limit(1);
  return result[0];
}

/** Approved accounts first, so a Google sign-in links to the account in use. */
export async function getUsersByEmail(email: string) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(users)
    .where(sql`LOWER(${users.email}) = ${email.toLowerCase()}`)
    .orderBy(desc(users.isApproved), desc(users.lastSignedIn));
}

export async function touchUserLastSignedIn(userId: number) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ lastSignedIn: new Date() }).where(eq(users.id, userId));
}

/**
 * Google sign-in: reuse the account already linked to this Google ID, else the
 * existing account with the same email (how Manus users carry over), else
 * create a new account waiting for manager approval.
 */
export async function findOrCreateGoogleUser(input: { googleId: string; email: string; name: string | null; isOwner: boolean }) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const openId = `google:${input.googleId}`;
  const now = new Date();
  let user = await getUserByOpenId(openId);
  if (!user) {
    const [byEmail] = await getUsersByEmail(input.email);
    if (byEmail) {
      await db.update(users).set({ openId }).where(eq(users.id, byEmail.id));
      user = { ...byEmail, openId };
    }
  }
  if (!user) {
    await db.insert(users).values({
      openId,
      name: input.name,
      email: input.email,
      loginMethod: "google",
      role: input.isOwner ? "manager" : "staff",
      isApproved: input.isOwner ? 1 : 0,
      lastSignedIn: now,
    });
    user = await getUserByOpenId(openId);
    if (!user) throw new Error("Could not create the account.");
    return user;
  }
  const update: Partial<InsertUser> = { lastSignedIn: now, email: input.email };
  if (!user.name && input.name) update.name = input.name;
  if (!user.loginMethod) update.loginMethod = "google";
  if (input.isOwner) {
    update.role = "manager";
    update.isApproved = 1;
  }
  await db.update(users).set(update).where(eq(users.id, user.id));
  return { ...user, ...update } as User;
}

export async function createStaffLoginUser(input: {
  name: string;
  username: string;
  passwordHash: string;
  role: "staff" | "head_chef" | "manager";
  email: string | null;
}) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  await db.insert(users).values({
    openId: `local:${input.username}`,
    name: input.name,
    email: input.email,
    username: input.username,
    passwordHash: input.passwordHash,
    loginMethod: "password",
    role: input.role,
    isApproved: 1,
    mustChangePassword: 1,
  });
  return getUserByUsername(input.username);
}

/**
 * Give any account (including Google accounts) a staff login, or change it.
 * A password set by a Manager is always temporary: the person must choose
 * their own at the next sign-in, and older sign-ins are ended.
 */
export async function setUserStaffLogin(userId: number, input: { username?: string; passwordHash?: string }) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const set: Record<string, unknown> = {};
  if (input.username !== undefined) set.username = input.username;
  if (input.passwordHash !== undefined) {
    set.passwordHash = input.passwordHash;
    set.mustChangePassword = 1;
    set.sessionVersion = sql`${users.sessionVersion} + 1`;
  }
  if (Object.keys(set).length === 0) return;
  await db.update(users).set(set as Partial<InsertUser>).where(eq(users.id, userId));
}

/** The person's own new password: clears the temporary flag, ends other sign-ins. */
export async function setOwnPassword(userId: number, passwordHash: string) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  await db
    .update(users)
    .set({ passwordHash, mustChangePassword: 0, sessionVersion: sql`${users.sessionVersion} + 1` } as never)
    .where(eq(users.id, userId));
  return getUserById(userId);
}

export async function updateUserProfile(userId: number, input: { name?: string; email?: string | null }) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const set: Partial<InsertUser> = {};
  if (input.name !== undefined) set.name = input.name;
  if (input.email !== undefined) set.email = input.email;
  if (Object.keys(set).length === 0) return;
  await db.update(users).set(set).where(eq(users.id, userId));
}

export async function getAllUsers() {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select().from(users).orderBy(users.name);
  return rows.map(toSafeUser);
}

export async function getApprovedRosterUsers() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({ id: users.id, name: users.name, role: users.role })
    .from(users)
    .where(eq(users.isApproved, 1))
    .orderBy(users.name);
}

export async function updateUserRole(userId: number, role: "staff" | "head_chef" | "manager") {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ role }).where(eq(users.id, userId));
}

export async function approveUser(userId: number, approved: boolean) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ isApproved: approved ? 1 : 0 }).where(eq(users.id, userId));
}

// ─── Inventory ────────────────────────────────────────────────────────────────
export async function getInventoryItems() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(inventoryItems).orderBy(inventoryItems.name);
}

export async function getInventoryItemById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(inventoryItems).where(eq(inventoryItems.id, id)).limit(1);
  return result[0];
}

export async function createInventoryItem(data: InsertInventoryItem) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const result = await db.insert(inventoryItems).values(data);
  return result;
}

export async function updateInventoryItem(id: number, data: Partial<InsertInventoryItem>) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  await db.update(inventoryItems).set(data).where(eq(inventoryItems.id, id));
}

export async function deleteInventoryItem(id: number) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  await db.delete(inventoryItems).where(eq(inventoryItems.id, id));
}

export async function getInventoryReconciliationLock() {
  const db = await getDb();
  if (!db) return { id: 0, isLocked: 0, lockedAt: null, lockedById: null, unlockedAt: null, unlockedById: null, note: null, updatedAt: new Date() };
  const rows = await db.select().from(inventoryReconciliationLocks).orderBy(desc(inventoryReconciliationLocks.id)).limit(1);
  return rows[0] ?? { id: 0, isLocked: 0, lockedAt: null, lockedById: null, unlockedAt: null, unlockedById: null, note: null, updatedAt: new Date() };
}

export async function getLatestInventoryCountSession() {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(inventoryCountSessions).orderBy(desc(inventoryCountSessions.id)).limit(1);
  return rows[0];
}

export async function getLatestReconcileSession() {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(reconcileSessions).orderBy(desc(reconcileSessions.id)).limit(1);
  return rows[0];
}

export async function setInventoryReconciliationLock(locked: boolean, managerId: number, note?: string) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const current = await getInventoryReconciliationLock();
  const now = new Date();
  const values = locked
    ? { isLocked: 1, lockedAt: now, lockedById: managerId, unlockedAt: null, unlockedById: null, note: note ?? null }
    : { isLocked: 0, unlockedAt: now, unlockedById: managerId, note: note ?? current.note ?? null };
  if (current.id) await db.update(inventoryReconciliationLocks).set(values).where(eq(inventoryReconciliationLocks.id, current.id));
  else await db.insert(inventoryReconciliationLocks).values(values);
  return getInventoryReconciliationLock();
}

export async function getLowStockItems() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(inventoryItems)
    .where(
      and(
        gte(sql`CAST(${inventoryItems.lowStockThreshold} AS DECIMAL(10,3))`, sql`0.001`),
        lte(
          sql`CAST(${inventoryItems.quantity} AS DECIMAL(10,3))`,
          sql`CAST(${inventoryItems.lowStockThreshold} AS DECIMAL(10,3))`
        )
      )
    );
}

export async function logInventoryUsage(
  inventoryItemId: number,
  quantityUsed: string,
  usedById: number,
  notes?: string
) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  await db.insert(inventoryUsageLogs).values({ inventoryItemId, quantityUsed, usedById, notes });
  // Deduct from inventory
  await db
    .update(inventoryItems)
    .set({
      quantity: sql`CAST(CAST(${inventoryItems.quantity} AS DECIMAL(10,3)) - ${quantityUsed} AS CHAR)`,
    })
    .where(eq(inventoryItems.id, inventoryItemId));
}

export async function getUsageLogs(inventoryItemId?: number) {
  const db = await getDb();
  if (!db) return [];
  const query = db
    .select()
    .from(inventoryUsageLogs)
    .orderBy(desc(inventoryUsageLogs.createdAt))
    .limit(200);
  if (inventoryItemId) {
    return db
      .select()
      .from(inventoryUsageLogs)
      .where(eq(inventoryUsageLogs.inventoryItemId, inventoryItemId))
      .orderBy(desc(inventoryUsageLogs.createdAt))
      .limit(200);
  }
  return query;
}

// ─── Portioning ───────────────────────────────────────────────────────────────
export async function getIngredientPacks() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(ingredientPacks).orderBy(desc(ingredientPacks.createdAt));
}

export async function getIngredientPackById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(ingredientPacks).where(eq(ingredientPacks.id, id)).limit(1);
  return result[0];
}

export async function createIngredientPack(data: InsertIngredientPack) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  // Normalize purchaseDate string to Date object (same as updateIngredientPack)
  const { purchaseDate, ...rest } = data as any;
  const insertData: any = { ...rest };
  if (purchaseDate !== undefined) {
    insertData.purchaseDate = purchaseDate
      ? (typeof purchaseDate === "string" ? new Date(purchaseDate) : purchaseDate)
      : null;
  }
  await db.insert(ingredientPacks).values(insertData);
}

export async function updateIngredientPack(id: number, data: Partial<InsertIngredientPack> & { purchaseDate?: string | null | Date }) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const { purchaseDate, ...rest } = data;
  const updateData: Partial<InsertIngredientPack> = { ...rest };
  if (purchaseDate !== undefined) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (updateData as any).purchaseDate = purchaseDate
      ? (typeof purchaseDate === "string" ? new Date(purchaseDate) : purchaseDate)
      : null;
  }
  await db.update(ingredientPacks).set(updateData).where(eq(ingredientPacks.id, id));
}

/**
 * Persist one waste event and its matching pack deduction together so the
 * Portioning Activity Log and the remaining pack quantity cannot diverge.
 */
export async function recordPortioningWasteAndDeduct(
  wasteLog: InsertPortioningWasteLog,
  packId: number,
  remainingWeight: string,
  status: "available" | "in_use" | "depleted"
) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  await db.transaction(async (tx) => {
    await tx.insert(portioningWasteLogs).values(wasteLog);
    await tx.update(ingredientPacks).set({ totalWeight: remainingWeight, status }).where(eq(ingredientPacks.id, packId));
  });
}

export async function deleteIngredientPack(id: number) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  await db.delete(packAllocations).where(eq(packAllocations.packId, id));
  await db.delete(ingredientPacks).where(eq(ingredientPacks.id, id));
}

export async function getPackAllocations(packId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(packAllocations).where(eq(packAllocations.packId, packId));
}

export async function getAllPackAllocations() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(packAllocations).orderBy(packAllocations.packId, packAllocations.id);
}

export async function getPackAllocationById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(packAllocations).where(eq(packAllocations.id, id)).limit(1);
  return result[0];
}

export async function createPackAllocation(data: InsertPackAllocation) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  await db.insert(packAllocations).values(data);
}

export async function updatePackAllocation(id: number, data: Partial<InsertPackAllocation>) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  await db.update(packAllocations).set(data).where(eq(packAllocations.id, id));
}

export async function deletePackAllocation(id: number) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  await db.delete(packAllocations).where(eq(packAllocations.id, id));
}

export async function getAllPortioningWasteLogs() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(portioningWasteLogs).orderBy(desc(portioningWasteLogs.recordedFor), desc(portioningWasteLogs.id));
}

export async function createPortioningWasteLog(data: InsertPortioningWasteLog) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  await db.insert(portioningWasteLogs).values(data);
}

export async function getDailyPortioningSummary(summaryDate: string) {
  const db = await getDb();
  if (!db) return { allocations: [], wasteLogs: [] };
  const start = new Date(`${summaryDate}T00:00:00.000Z`);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  const [allocations, wasteLogs] = await Promise.all([
    db.select().from(packAllocations).where(and(gte(packAllocations.createdAt, start), lt(packAllocations.createdAt, end))),
    db.select().from(portioningWasteLogs).where(eq(portioningWasteLogs.recordedFor, new Date(`${summaryDate}T00:00:00.000Z`))),
  ]);
  return { allocations, wasteLogs };
}

// ─── Stock Requests ───────────────────────────────────────────────────────────
export async function getStockRequests(filters?: { status?: string; submittedById?: number }) {
  const db = await getDb();
  if (!db) return [];
  const submitter = alias(users, "stock_request_submitter");
  const chefReviewer = alias(users, "stock_request_chef_reviewer");
  const managerReviewer = alias(users, "stock_request_manager_reviewer");
  const conditions = [];
  if (filters?.submittedById) {
    conditions.push(eq(stockRequests.submittedById, filters.submittedById));
  }
  if (filters?.status) {
    conditions.push(
      eq(
        stockRequests.status,
        filters.status as
          | "pending"
          | "chef_approved"
          | "chef_rejected"
          | "manager_approved"
          | "manager_rejected"
      )
    );
  }
  const query = db
    .select({
      id: stockRequests.id,
      itemName: stockRequests.itemName,
      quantityNeeded: stockRequests.quantityNeeded,
      unit: stockRequests.unit,
      quantityRemaining: stockRequests.quantityRemaining,
      remainingUnit: stockRequests.remainingUnit,
      remarks: stockRequests.remarks,
      status: stockRequests.status,
      submittedById: stockRequests.submittedById,
      submittedByName: submitter.name,
      chefReviewedById: stockRequests.chefReviewedById,
      chefReviewedByName: chefReviewer.name,
      chefReviewedAt: stockRequests.chefReviewedAt,
      chefRemarks: stockRequests.chefRemarks,
      managerReviewedById: stockRequests.managerReviewedById,
      managerReviewedByName: managerReviewer.name,
      managerReviewedAt: stockRequests.managerReviewedAt,
      managerRemarks: stockRequests.managerRemarks,
      createdAt: stockRequests.createdAt,
      updatedAt: stockRequests.updatedAt,
    })
    .from(stockRequests)
    .leftJoin(submitter, eq(stockRequests.submittedById, submitter.id))
    .leftJoin(chefReviewer, eq(stockRequests.chefReviewedById, chefReviewer.id))
    .leftJoin(managerReviewer, eq(stockRequests.managerReviewedById, managerReviewer.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(stockRequests.createdAt));
  return query;
}

export async function createStockRequest(data: InsertStockRequest) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  await db.insert(stockRequests).values(data);
}

export async function updateStockRequest(id: number, data: Partial<StockRequest>) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  await db.update(stockRequests).set(data).where(eq(stockRequests.id, id));
}

export async function getStockRequestById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(stockRequests).where(eq(stockRequests.id, id)).limit(1);
  return result[0];
}

export async function reviewStockRequests(input: {
  ids: number[];
  approved: boolean;
  reviewerId: number;
  reviewerRole: "head_chef" | "manager";
  remarks?: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  if (input.ids.length === 0) throw new Error("Choose at least one stock request.");
  const eligibleStatuses = input.reviewerRole === "manager" ? ["pending", "chef_approved"] : ["pending"];
  const available = await db
    .select()
    .from(stockRequests)
    .where(inArray(stockRequests.id, input.ids));
  const selected = available.filter((request) => eligibleStatuses.includes(request.status));
  if (selected.length === 0) throw new Error("No selected requests are available for this decision.");
  const now = new Date();
  await db.transaction(async (tx) => {
    for (const request of selected) {
      const data = input.reviewerRole === "manager"
        ? {
            status: input.approved ? "manager_approved" : "manager_rejected",
            managerReviewedById: input.reviewerId,
            managerReviewedAt: now,
            managerRemarks: input.remarks ?? null,
          }
        : {
            status: input.approved ? "chef_approved" : "chef_rejected",
            chefReviewedById: input.reviewerId,
            chefReviewedAt: now,
            chefRemarks: input.remarks ?? null,
          };
      await tx.update(stockRequests).set(data as any).where(eq(stockRequests.id, request.id));
    }
  });
  return {
    reviewed: selected.length,
    skipped: input.ids.length - selected.length,
    declined: input.approved ? [] : selected.map(({ id, itemName, quantityNeeded, unit, submittedById }) => ({ id, itemName, quantityNeeded, unit, submittedById })),
  };
}

export async function reRequestStock(id: number, requesterId: number) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const original = await getStockRequestById(id);
  if (!original) throw new Error("Stock request not found.");
  if (original.submittedById !== requesterId) throw new Error("Only the original requester can re-request this stock item.");
  if (original.status !== "chef_rejected" && original.status !== "manager_rejected") {
    throw new Error("Only rejected stock requests can be re-requested.");
  }
  const rejectionReason = original.status === "manager_rejected" ? original.managerRemarks : original.chefRemarks;
  await db.insert(stockRequests).values({
    itemName: original.itemName,
    quantityNeeded: original.quantityNeeded,
    unit: original.unit,
    quantityRemaining: original.quantityRemaining,
    remainingUnit: original.remainingUnit ?? original.unit,
    remarks: [original.remarks, `Re-request of #${original.id}${rejectionReason ? ` (previous reason: ${rejectionReason})` : ""}`].filter(Boolean).join(" · "),
    submittedById: requesterId,
  } as any);
}

// ─── Lab Student Promo ────────────────────────────────────────────────────────
const PROMO_SETTINGS_SEED = {
  promoStartDate: new Date(`${LAB_PROMO_DEFAULTS.promoStartDate}T00:00:00.000Z`),
  promoEndDate: new Date(`${LAB_PROMO_DEFAULTS.promoEndDate}T00:00:00.000Z`),
  discountAmount: String(LAB_PROMO_DEFAULTS.discountAmount),
  minimumSlipAmount: String(LAB_PROMO_DEFAULTS.minimumSlipAmount),
  validityDays: LAB_PROMO_DEFAULTS.validityDays,
};

export async function getLabStudentPromoSettings() {
  const db = await getDb();
  if (!db) return { id: 1, ...PROMO_SETTINGS_SEED, createdAt: new Date(), updatedAt: new Date(), updatedById: null };
  const existing = await db.select().from(labStudentPromoSettings).orderBy(labStudentPromoSettings.id).limit(1);
  if (existing[0]) return existing[0];
  await db.insert(labStudentPromoSettings).values(PROMO_SETTINGS_SEED as any);
  return (await db.select().from(labStudentPromoSettings).orderBy(labStudentPromoSettings.id).limit(1))[0];
}

export async function updateLabStudentPromoSettings(input: {
  promoStartDate: string;
  promoEndDate: string;
  discountAmount: number;
  minimumSlipAmount: number;
  validityDays: number;
  updatedById: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const current = await getLabStudentPromoSettings();
  const values = {
    promoStartDate: new Date(`${input.promoStartDate}T00:00:00.000Z`),
    promoEndDate: new Date(`${input.promoEndDate}T00:00:00.000Z`),
    discountAmount: input.discountAmount.toFixed(2),
    minimumSlipAmount: input.minimumSlipAmount.toFixed(2),
    validityDays: input.validityDays,
    updatedById: input.updatedById,
  };
  await db.update(labStudentPromoSettings).set(values as any).where(eq(labStudentPromoSettings.id, current.id));
  return getLabStudentPromoSettings();
}

const promoClaimSelection = (staff: ReturnType<typeof alias>, voider: ReturnType<typeof alias>) => ({
  id: labStudentPromoClaims.id,
  slipNumber: labStudentPromoClaims.slipNumber,
  normalizedSlipNumber: labStudentPromoClaims.normalizedSlipNumber,
  studentInitials: labStudentPromoClaims.studentInitials,
  slipDate: labStudentPromoClaims.slipDate,
  slipAmount: labStudentPromoClaims.slipAmount,
  school: labStudentPromoClaims.school,
  cafeReceiptNumber: labStudentPromoClaims.cafeReceiptNumber,
  discountAmount: labStudentPromoClaims.discountAmount,
  status: labStudentPromoClaims.status,
  claimedById: labStudentPromoClaims.claimedById,
  claimedByName: staff.name,
  claimedAt: labStudentPromoClaims.claimedAt,
  voidedById: labStudentPromoClaims.voidedById,
  voidedByName: voider.name,
  voidedAt: labStudentPromoClaims.voidedAt,
  voidReason: labStudentPromoClaims.voidReason,
  updatedAt: labStudentPromoClaims.updatedAt,
});

export async function getLabStudentPromoClaimByNormalizedSlip(normalizedSlipNumber: string) {
  const db = await getDb();
  if (!db) return undefined;
  const staff = alias(users, "promo_claim_staff");
  const voider = alias(users, "promo_claim_voider");
  const rows = await db.select(promoClaimSelection(staff, voider))
    .from(labStudentPromoClaims)
    .leftJoin(staff, eq(labStudentPromoClaims.claimedById, staff.id))
    .leftJoin(voider, eq(labStudentPromoClaims.voidedById, voider.id))
    .where(eq(labStudentPromoClaims.normalizedSlipNumber, normalizedSlipNumber))
    .limit(1);
  return rows[0];
}

export async function getLabStudentPromoClaimById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(labStudentPromoClaims).where(eq(labStudentPromoClaims.id, id)).limit(1);
  return rows[0];
}

export async function createLabStudentPromoClaim(input: {
  slipNumber: string;
  normalizedSlipNumber: string;
  studentInitials: string;
  slipDate: string;
  slipAmount: number;
  school: string;
  cafeReceiptNumber: string;
  discountAmount: number;
  claimedById: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  let claimId = 0;
  await db.transaction(async (tx) => {
    const [result] = await tx.insert(labStudentPromoClaims).values({
      slipNumber: input.slipNumber,
      normalizedSlipNumber: input.normalizedSlipNumber,
      studentInitials: input.studentInitials,
      slipDate: new Date(`${input.slipDate}T00:00:00.000Z`),
      slipAmount: input.slipAmount.toFixed(2),
      school: input.school,
      cafeReceiptNumber: input.cafeReceiptNumber,
      discountAmount: input.discountAmount.toFixed(2),
      claimedById: input.claimedById,
    } as any);
    claimId = Number((result as any).insertId);
    await tx.insert(labStudentPromoClaimAuditEvents).values({
      claimId,
      action: "created",
      afterValue: JSON.stringify({ ...input, discountAmount: input.discountAmount.toFixed(2) }),
      performedById: input.claimedById,
    } as any);
  });
  return claimId;
}

export async function updateLabStudentPromoClaim(input: {
  id: number;
  slipNumber: string;
  normalizedSlipNumber: string;
  studentInitials: string;
  slipDate: string;
  slipAmount: number;
  school: string;
  cafeReceiptNumber: string;
  reason: string;
  performedById: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const current = await getLabStudentPromoClaimById(input.id);
  if (!current) throw new Error("Promo claim not found.");
  if (current.status === "voided") throw new Error("Voided promo claims cannot be edited.");
  const afterValue = {
    slipNumber: input.slipNumber,
    normalizedSlipNumber: input.normalizedSlipNumber,
    studentInitials: input.studentInitials,
    slipDate: input.slipDate,
    slipAmount: input.slipAmount.toFixed(2),
    school: input.school,
    cafeReceiptNumber: input.cafeReceiptNumber,
  };
  await db.transaction(async (tx) => {
    await tx.update(labStudentPromoClaims).set({
      ...afterValue,
      slipDate: new Date(`${input.slipDate}T00:00:00.000Z`),
    } as any).where(eq(labStudentPromoClaims.id, input.id));
    await tx.insert(labStudentPromoClaimAuditEvents).values({
      claimId: input.id,
      action: "edited",
      beforeValue: JSON.stringify(current),
      afterValue: JSON.stringify(afterValue),
      reason: input.reason,
      performedById: input.performedById,
    } as any);
  });
}

export async function voidLabStudentPromoClaim(input: { id: number; reason: string; performedById: number }) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const current = await getLabStudentPromoClaimById(input.id);
  if (!current) throw new Error("Promo claim not found.");
  if (current.status === "voided") throw new Error("This promo claim is already voided.");
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(labStudentPromoClaims).set({
      status: "voided",
      voidedById: input.performedById,
      voidedAt: now,
      voidReason: input.reason,
    } as any).where(eq(labStudentPromoClaims.id, input.id));
    await tx.insert(labStudentPromoClaimAuditEvents).values({
      claimId: input.id,
      action: "voided",
      beforeValue: JSON.stringify(current),
      afterValue: JSON.stringify({ status: "voided", voidedAt: now, voidReason: input.reason }),
      reason: input.reason,
      performedById: input.performedById,
    } as any);
  });
}

export type LabStudentPromoClaimFilters = {
  dateFrom?: string;
  dateTo?: string;
  school?: string;
  staffUserId?: number;
  search?: string;
  status?: "active" | "voided" | "all";
  limit?: number;
};

export async function getLabStudentPromoClaims(filters: LabStudentPromoClaimFilters = {}) {
  const db = await getDb();
  if (!db) return [];
  const staff = alias(users, "promo_list_staff");
  const voider = alias(users, "promo_list_voider");
  const conditions: any[] = [];
  if (filters.dateFrom) conditions.push(sql`DATE(${labStudentPromoClaims.claimedAt}) >= ${filters.dateFrom}`);
  if (filters.dateTo) conditions.push(sql`DATE(${labStudentPromoClaims.claimedAt}) <= ${filters.dateTo}`);
  if (filters.school) conditions.push(eq(labStudentPromoClaims.school, filters.school));
  if (filters.staffUserId) conditions.push(eq(labStudentPromoClaims.claimedById, filters.staffUserId));
  if (filters.status && filters.status !== "all") conditions.push(eq(labStudentPromoClaims.status, filters.status));
  if (filters.search?.trim()) {
    const term = `%${filters.search.trim().toLowerCase()}%`;
    conditions.push(or(sql`LOWER(${labStudentPromoClaims.slipNumber}) LIKE ${term}`, sql`LOWER(${labStudentPromoClaims.studentInitials}) LIKE ${term}`));
  }
  return db.select(promoClaimSelection(staff, voider))
    .from(labStudentPromoClaims)
    .leftJoin(staff, eq(labStudentPromoClaims.claimedById, staff.id))
    .leftJoin(voider, eq(labStudentPromoClaims.voidedById, voider.id))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(labStudentPromoClaims.claimedAt))
    .limit(filters.limit ?? 1000);
}

export async function getLabStudentPromoSchoolSuggestions() {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.selectDistinct({ school: labStudentPromoClaims.school })
    .from(labStudentPromoClaims)
    .orderBy(labStudentPromoClaims.school)
    .limit(100);
  return rows.map((row) => row.school).filter(Boolean);
}

export async function getLabStudentPromoDashboard(filters: LabStudentPromoClaimFilters = {}) {
  const claims = await getLabStudentPromoClaims({ ...filters, limit: 5000 });
  const today = manilaDateKey();
  const thisWeek = (() => {
    const date = new Date(`${today}T12:00:00Z`);
    return promoDateKey(new Date(date.getTime() - ((date.getUTCDay() + 6) % 7) * 86400000));
  })();
  const thisMonth = `${today.slice(0, 7)}-01`;
  const active = claims.filter((claim) => claim.status === "active");
  const claimedDate = (value: Date | string) => manilaDateKey(new Date(value));
  const totalDiscount = active.reduce((total, claim) => total + Number(claim.discountAmount), 0);
  const bySchool = new Map<string, number>();
  const byStaff = new Map<string, number>();
  active.forEach((claim) => {
    bySchool.set(claim.school, (bySchool.get(claim.school) ?? 0) + 1);
    const name = claim.claimedByName ?? "Unknown staff";
    byStaff.set(name, (byStaff.get(name) ?? 0) + 1);
  });
  const breakdown = (source: Map<string, number>, key: "school" | "staff") => Array.from(source.entries())
    .map(([name, claims]) => ({ [key]: name, claims }))
    .sort((first, second) => Number(second.claims) - Number(first.claims) || String(first[key]).localeCompare(String(second[key])));
  return {
    summary: {
      claimsToday: active.filter((claim) => claimedDate(claim.claimedAt) === today).length,
      claimsThisWeek: active.filter((claim) => claimedDate(claim.claimedAt) >= thisWeek).length,
      claimsThisMonth: active.filter((claim) => claimedDate(claim.claimedAt) >= thisMonth).length,
      totalDiscount: Number(totalDiscount.toFixed(2)),
      activeClaims: active.length,
      voidedClaims: claims.filter((claim) => claim.status === "voided").length,
    },
    bySchool: breakdown(bySchool, "school"),
    byStaff: breakdown(byStaff, "staff"),
  };
}

export async function getLabStudentPromoClaimAuditEvents(claimId: number) {
  const db = await getDb();
  if (!db) return [];
  const performer = alias(users, "promo_audit_performer");
  return db.select({
    id: labStudentPromoClaimAuditEvents.id,
    claimId: labStudentPromoClaimAuditEvents.claimId,
    action: labStudentPromoClaimAuditEvents.action,
    beforeValue: labStudentPromoClaimAuditEvents.beforeValue,
    afterValue: labStudentPromoClaimAuditEvents.afterValue,
    reason: labStudentPromoClaimAuditEvents.reason,
    performedById: labStudentPromoClaimAuditEvents.performedById,
    performerName: performer.name,
    createdAt: labStudentPromoClaimAuditEvents.createdAt,
  }).from(labStudentPromoClaimAuditEvents)
    .leftJoin(performer, eq(labStudentPromoClaimAuditEvents.performedById, performer.id))
    .where(eq(labStudentPromoClaimAuditEvents.claimId, claimId))
    .orderBy(desc(labStudentPromoClaimAuditEvents.createdAt));
}

// ─── Staff Roster & Payroll Scheduling ────────────────────────────────────────
export async function getRosterPeriods() {
  const db = await getDb();
  if (!db) return [];
  const creator = alias(users, "roster_creator");
  return db
    .select({
      id: rosterPeriods.id,
      label: rosterPeriods.label,
      startDate: rosterPeriods.startDate,
      endDate: rosterPeriods.endDate,
      submissionDeadline: rosterPeriods.submissionDeadline,
      status: rosterPeriods.status,
      staffEditsLocked: rosterPeriods.staffEditsLocked,
      createdById: rosterPeriods.createdById,
      createdByName: creator.name,
      finalizedById: rosterPeriods.finalizedById,
      finalizedAt: rosterPeriods.finalizedAt,
      createdAt: rosterPeriods.createdAt,
      updatedAt: rosterPeriods.updatedAt,
    })
    .from(rosterPeriods)
    .leftJoin(creator, eq(rosterPeriods.createdById, creator.id))
    .orderBy(desc(rosterPeriods.startDate));
}

export async function getRosterPeriodById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(rosterPeriods).where(eq(rosterPeriods.id, id)).limit(1);
  return result[0];
}

export async function createRosterPeriod(data: {
  label: string;
  startDate: string;
  endDate: string;
  createdById: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const [result] = await db.insert(rosterPeriods).values({
    ...data,
    startDate: new Date(`${data.startDate}T00:00:00.000Z`),
    endDate: new Date(`${data.endDate}T00:00:00.000Z`),
    // Retained only for older database rows. The Manager lock is now the sole
    // control over staff schedule input, so this field has no access effect.
    submissionDeadline: new Date(`${data.startDate}T00:00:00.000Z`),
  } as any);
  await writeRosterAuditEvent({
    rosterPeriodId: (result as any).insertId,
    action: "period_created",
    details: `Roster period ${data.startDate} to ${data.endDate} opened for staff scheduling.`,
    performedById: data.createdById,
  });
  return (result as any).insertId as number;
}

export async function updateRosterPeriod(
  id: number,
  data: {
    status?: "open" | "finalized" | "archived";
    staffEditsLocked?: boolean;
    finalizedById?: number | null;
    finalizedAt?: Date | null;
  }
) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  await db.update(rosterPeriods).set(data as any).where(eq(rosterPeriods.id, id));
}

export async function getRosterCoverageRules() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(rosterCoverageRules).orderBy(rosterCoverageRules.designation);
}

export async function upsertRosterCoverageRule(data: {
  designation: string;
  minimumStaff: number;
  maximumStaff: number;
  updatedById: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  await db.insert(rosterCoverageRules).values(data).onDuplicateKeyUpdate({
    set: { minimumStaff: data.minimumStaff, maximumStaff: data.maximumStaff, updatedById: data.updatedById },
  });
}

export async function getRosterDetail(rosterPeriodId: number) {
  const db = await getDb();
  if (!db) return { shifts: [], auditEvents: [] };
  const staff = alias(users, "roster_staff");
  const submitter = alias(users, "roster_submitter");
  const reviewer = alias(users, "roster_reviewer");
  const eventUser = alias(users, "roster_event_user");
  const [shifts, auditEvents] = await Promise.all([
    db
      .select({
        id: rosterShifts.id,
        rosterPeriodId: rosterShifts.rosterPeriodId,
        staffUserId: rosterShifts.staffUserId,
        staffName: staff.name,
        scheduledFor: rosterShifts.scheduledFor,
        timeIn: rosterShifts.timeIn,
        timeOut: rosterShifts.timeOut,
        designation: rosterShifts.designation,
        otherDesignation: rosterShifts.otherDesignation,
        kind: rosterShifts.kind,
        fixedShift: rosterShifts.fixedShift,
        specialHoursId: rosterShifts.specialHoursId,
        specialHoursReviewRequired: rosterShifts.specialHoursReviewRequired,
        status: rosterShifts.status,
        submittedById: rosterShifts.submittedById,
        submittedByName: submitter.name,
        submittedAt: rosterShifts.submittedAt,
        reviewedById: rosterShifts.reviewedById,
        reviewedByName: reviewer.name,
        reviewedAt: rosterShifts.reviewedAt,
        reviewerNote: rosterShifts.reviewerNote,
        createdAt: rosterShifts.createdAt,
        updatedAt: rosterShifts.updatedAt,
      })
      .from(rosterShifts)
      .leftJoin(staff, eq(rosterShifts.staffUserId, staff.id))
      .leftJoin(submitter, eq(rosterShifts.submittedById, submitter.id))
      .leftJoin(reviewer, eq(rosterShifts.reviewedById, reviewer.id))
      .where(eq(rosterShifts.rosterPeriodId, rosterPeriodId))
      .orderBy(rosterShifts.scheduledFor, rosterShifts.timeIn, staff.name),
    db
      .select({
        id: rosterAuditEvents.id,
        rosterPeriodId: rosterAuditEvents.rosterPeriodId,
        rosterShiftId: rosterAuditEvents.rosterShiftId,
        action: rosterAuditEvents.action,
        details: rosterAuditEvents.details,
        beforeValue: rosterAuditEvents.beforeValue,
        afterValue: rosterAuditEvents.afterValue,
        performedById: rosterAuditEvents.performedById,
        performerName: eventUser.name,
        createdAt: rosterAuditEvents.createdAt,
      })
      .from(rosterAuditEvents)
      .leftJoin(eventUser, eq(rosterAuditEvents.performedById, eventUser.id))
      .where(eq(rosterAuditEvents.rosterPeriodId, rosterPeriodId))
      .orderBy(desc(rosterAuditEvents.createdAt)),
  ]);
  return { shifts, auditEvents };
}

export async function getRosterShiftById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(rosterShifts).where(eq(rosterShifts.id, id)).limit(1);
  return result[0];
}

export async function createRosterShift(data: {
  rosterPeriodId: number;
  staffUserId: number;
  scheduledFor: string;
  timeIn: string;
  timeOut: string;
  designation: string;
  otherDesignation?: string | null;
  submittedById: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const [result] = await db.insert(rosterShifts).values({
    ...data,
    scheduledFor: new Date(`${data.scheduledFor}T00:00:00.000Z`),
    otherDesignation: data.otherDesignation ?? null,
  } as any);
  const shiftId = (result as any).insertId as number;
  await writeRosterAuditEvent({
    rosterPeriodId: data.rosterPeriodId,
    rosterShiftId: shiftId,
    action: "shift_submitted",
    details: `Staff submitted ${data.scheduledFor} ${data.timeIn}–${data.timeOut} as ${data.otherDesignation ?? data.designation}.`,
    afterValue: JSON.stringify(data),
    performedById: data.submittedById,
  });
  return shiftId;
}

export async function createRosterShiftsBatch(data: Array<{
  rosterPeriodId: number;
  staffUserId: number;
  scheduledFor: string;
  timeIn: string;
  timeOut: string;
  designation: string;
  otherDesignation?: string | null;
  submittedById: number;
  label: string;
}>) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  if (data.length === 0) throw new Error("Choose at least one fixed shift.");
  return db.transaction(async (tx) => {
    const shiftIds: number[] = [];
    for (const shift of data) {
      const [result] = await tx.insert(rosterShifts).values({
        rosterPeriodId: shift.rosterPeriodId,
        staffUserId: shift.staffUserId,
        scheduledFor: new Date(`${shift.scheduledFor}T00:00:00.000Z`),
        timeIn: shift.timeIn,
        timeOut: shift.timeOut,
        designation: shift.designation,
        otherDesignation: shift.otherDesignation ?? null,
        submittedById: shift.submittedById,
      } as any);
      const shiftId = (result as any).insertId as number;
      shiftIds.push(shiftId);
      await tx.insert(rosterAuditEvents).values({
        rosterPeriodId: shift.rosterPeriodId,
        rosterShiftId: shiftId,
        action: "fixed_shift_submitted",
        details: `Staff selected fixed shift: ${shift.label} on ${shift.scheduledFor} (${shift.timeIn}–${shift.timeOut}).`,
        afterValue: JSON.stringify(shift),
        performedById: shift.submittedById,
      } as any);
    }
    return shiftIds;
  });
}

export async function updateRosterShift(
  id: number,
  data: Partial<{
    scheduledFor: string;
    timeIn: string;
    timeOut: string;
    designation: string;
    otherDesignation: string | null;
    status: "pending" | "approved" | "rejected";
    reviewedById: number | null;
    reviewedAt: Date | null;
    reviewerNote: string | null;
  }>
) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const values: any = { ...data };
  if (data.scheduledFor) values.scheduledFor = new Date(`${data.scheduledFor}T00:00:00.000Z`);
  await db.update(rosterShifts).set(values).where(eq(rosterShifts.id, id));
}

export async function reviewRosterShifts(input: {
  rosterPeriodId: number;
  shiftIds: number[];
  approved: boolean;
  reviewerId: number;
  note?: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const selected = await db
    .select()
    .from(rosterShifts)
    .where(and(eq(rosterShifts.rosterPeriodId, input.rosterPeriodId), inArray(rosterShifts.id, input.shiftIds), eq(rosterShifts.status, "pending")));
  if (selected.length === 0) throw new Error("No pending schedule shifts were available for review.");
  const now = new Date();
  await db.transaction(async (tx) => {
    for (const shift of selected) {
      await tx
        .update(rosterShifts)
        .set({ status: input.approved ? "approved" : "rejected", reviewedById: input.reviewerId, reviewedAt: now, reviewerNote: input.note ?? null } as any)
        .where(eq(rosterShifts.id, shift.id));
      await tx.insert(rosterAuditEvents).values({
        rosterPeriodId: input.rosterPeriodId,
        rosterShiftId: shift.id,
        action: input.approved ? "shift_approved" : "shift_rejected",
        details: input.approved ? "Manager approved schedule shift." : `Manager rejected schedule shift: ${input.note ?? "No reason recorded"}`,
        beforeValue: JSON.stringify({ status: shift.status }),
        afterValue: JSON.stringify({ status: input.approved ? "approved" : "rejected", note: input.note ?? null }),
        performedById: input.reviewerId,
      } as any);
    }
  });
  return selected.length;
}

export async function writeRosterAuditEvent(entry: {
  rosterPeriodId: number;
  rosterShiftId?: number | null;
  action: string;
  details?: string;
  beforeValue?: string;
  afterValue?: string;
  performedById: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  await db.insert(rosterAuditEvents).values({
    rosterPeriodId: entry.rosterPeriodId,
    rosterShiftId: entry.rosterShiftId ?? null,
    action: entry.action,
    details: entry.details ?? null,
    beforeValue: entry.beforeValue ?? null,
    afterValue: entry.afterValue ?? null,
    performedById: entry.performedById,
  } as any);
}

// ─── Dashboard Stats ──────────────────────────────────────────────────────────
export async function getDashboardStats() {
  const db = await getDb();
  if (!db) return null;

  const [
    inventoryCount,
    pendingStockRequests,
    chefApprovedRequests,
    lowStockItems,
    recentStockRequests,
  ] = await Promise.all([
    db.select({ count: sql<number>`count(*)` }).from(inventoryItems),
    db
      .select({ count: sql<number>`count(*)` })
      .from(stockRequests)
      .where(eq(stockRequests.status, "pending")),
    db
      .select({ count: sql<number>`count(*)` })
      .from(stockRequests)
      .where(eq(stockRequests.status, "chef_approved")),
    getLowStockItems(),
    getTeamStockRequests(7),
  ]);

  return {
    inventoryCount: Number(inventoryCount[0]?.count ?? 0),
    pendingStockRequests: Number(pendingStockRequests[0]?.count ?? 0),
    chefApprovedRequests: Number(chefApprovedRequests[0]?.count ?? 0),
    lowStockItems,
    recentStockRequests,
  };
}

/**
 * Everyone's stock requests from the last few days for the dashboard:
 * who asked, the status, and — for declines — who declined and why.
 */
export async function getTeamStockRequests(days = 7) {
  const db = await getDb();
  if (!db) return [];
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const requester = alias(users, "team_requester");
  const chef = alias(users, "team_chef");
  const manager = alias(users, "team_manager");
  const rows = await db
    .select({
      id: stockRequests.id,
      itemName: stockRequests.itemName,
      quantityNeeded: stockRequests.quantityNeeded,
      unit: stockRequests.unit,
      status: stockRequests.status,
      createdAt: stockRequests.createdAt,
      updatedAt: stockRequests.updatedAt,
      chefRemarks: stockRequests.chefRemarks,
      managerRemarks: stockRequests.managerRemarks,
      submittedByName: requester.name,
      chefName: chef.name,
      managerName: manager.name,
    })
    .from(stockRequests)
    .leftJoin(requester, eq(stockRequests.submittedById, requester.id))
    .leftJoin(chef, eq(stockRequests.chefReviewedById, chef.id))
    .leftJoin(manager, eq(stockRequests.managerReviewedById, manager.id))
    .where(gte(stockRequests.createdAt, since))
    .orderBy(desc(stockRequests.createdAt))
    .limit(60);
  return rows.map(row => ({
    id: row.id,
    itemName: row.itemName,
    quantityNeeded: row.quantityNeeded,
    unit: row.unit,
    status: row.status,
    createdAt: row.createdAt,
    submittedByName: row.submittedByName,
    declinedBy:
      row.status === "manager_rejected" ? row.managerName : row.status === "chef_rejected" ? row.chefName : null,
    declineReason:
      row.status === "manager_rejected" ? row.managerRemarks : row.status === "chef_rejected" ? row.chefRemarks : null,
  }));
}

export async function getUsageTrend(inventoryItemId?: number, days = 30) {
  const db = await getDb();
  if (!db) return [];
  const since = new Date();
  since.setDate(since.getDate() - days);
  const records = inventoryItemId
    ? await db.select().from(inventoryUsageLogs).where(eq(inventoryUsageLogs.inventoryItemId, inventoryItemId))
    : await db.select().from(inventoryUsageLogs);
  return aggregateUsageTrend(records, since);
}

// ─── Quick Count & Count History ─────────────────────────────────────────────
export async function saveQuickCount(
  counts: Array<{ id: number; count3f: string; count5f: string }>,
  encodedById: number,
  sessionLabel?: string,
  countSessionId?: number
) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const now = new Date();
  for (const c of counts) {
    const previous = await db.select().from(inventoryItems).where(eq(inventoryItems.id, c.id)).limit(1);
    const previousItem = previous[0];
    const total = (parseFloat(c.count3f) + parseFloat(c.count5f)).toFixed(3);
    await db
      .update(inventoryItems)
      .set({
        count3f: c.count3f,
        count5f: c.count5f,
        quantity: total,
        lastEncodedById: encodedById,
        lastCountedAt: now,
      } as any)
      .where(eq(inventoryItems.id, c.id));
    // Write to history
    await db.insert(inventoryCountHistory).values({
      inventoryItemId: c.id,
      count3f: c.count3f,
      count5f: c.count5f,
      totalCount: total,
      encodedById,
      sessionLabel: sessionLabel ?? null,
    } as any);
    await writeAuditLog({
      action: "update",
      entityType: "inventory_count",
      entityId: c.id,
      entityName: previousItem?.name ?? `Item #${c.id}`,
      details: `Quick count saved${sessionLabel ? ` for ${sessionLabel}` : ""}`,
      beforeValue: JSON.stringify({ count3f: previousItem?.count3f ?? null, count5f: previousItem?.count5f ?? null, quantity: previousItem?.quantity ?? null }),
      afterValue: JSON.stringify({ count3f: c.count3f, count5f: c.count5f, quantity: total }),
      performedById: encodedById,
    });
    if (countSessionId) {
      const existing = await db
        .select({ id: inventoryCountSessionItems.id })
        .from(inventoryCountSessionItems)
        .where(and(eq(inventoryCountSessionItems.sessionId, countSessionId), eq(inventoryCountSessionItems.inventoryItemId, c.id)))
        .limit(1);
      if (existing[0]) {
        await db
          .update(inventoryCountSessionItems)
          .set({ updatedAt: now } as any)
          .where(eq(inventoryCountSessionItems.id, existing[0].id));
      } else {
        await db.insert(inventoryCountSessionItems).values({
          sessionId: countSessionId,
          inventoryItemId: c.id,
          status: "not_started",
        } as any);
      }
      const contributor = await db
        .select({ id: inventoryCountSessionContributors.id })
        .from(inventoryCountSessionContributors)
        .where(and(
          eq(inventoryCountSessionContributors.sessionId, countSessionId),
          eq(inventoryCountSessionContributors.inventoryItemId, c.id),
          eq(inventoryCountSessionContributors.userId, encodedById),
        ))
        .limit(1);
      if (!contributor[0]) {
        await db.insert(inventoryCountSessionContributors).values({
          sessionId: countSessionId,
          inventoryItemId: c.id,
          userId: encodedById,
          contributedAt: now,
        } as any);
      }
    }
  }
}

// ─── Shift-safe Inventory Count Sessions ──────────────────────────────────────
export async function getCurrentCountSession() {
  const db = await getDb();
  if (!db) return null;
  const sessionRows = await db
    .select({
      id: inventoryCountSessions.id,
      label: inventoryCountSessions.label,
      status: inventoryCountSessions.status,
      handoffNote: inventoryCountSessions.handoffNote,
      createdAt: inventoryCountSessions.createdAt,
      updatedAt: inventoryCountSessions.updatedAt,
      createdById: inventoryCountSessions.createdById,
      handedOffById: inventoryCountSessions.handedOffById,
      handedOffAt: inventoryCountSessions.handedOffAt,
      verifiedById: inventoryCountSessions.verifiedById,
      verifiedAt: inventoryCountSessions.verifiedAt,
      completedAt: inventoryCountSessions.completedAt,
    })
    .from(inventoryCountSessions)
    .where(eq(inventoryCountSessions.status, "active"))
    .orderBy(desc(inventoryCountSessions.createdAt))
    .limit(1);
  const session = sessionRows[0];
  if (!session) return null;

  const startedByUser = alias(users, "count_started_by_user");
  const completedByUser = alias(users, "count_completed_by_user");
  const contributorUser = alias(users, "count_contributor_user");
  const [items, progressEntries, contributorEntries] = await Promise.all([
    db.select({ id: inventoryItems.id, name: inventoryItems.name, category: inventoryItems.category, unit: inventoryItems.unit }).from(inventoryItems).orderBy(inventoryItems.name),
    db
      .select({
        inventoryItemId: inventoryCountSessionItems.inventoryItemId,
        status: inventoryCountSessionItems.status,
        startedAt: inventoryCountSessionItems.startedAt,
        startedById: inventoryCountSessionItems.startedById,
        startedByName: startedByUser.name,
        completedAt: inventoryCountSessionItems.completedAt,
        completedById: inventoryCountSessionItems.completedById,
        completedByName: completedByUser.name,
        updatedAt: inventoryCountSessionItems.updatedAt,
      })
      .from(inventoryCountSessionItems)
      .leftJoin(startedByUser, eq(inventoryCountSessionItems.startedById, startedByUser.id))
      .leftJoin(completedByUser, eq(inventoryCountSessionItems.completedById, completedByUser.id))
      .where(eq(inventoryCountSessionItems.sessionId, session.id)),
    db
      .select({
        inventoryItemId: inventoryCountSessionContributors.inventoryItemId,
        userId: inventoryCountSessionContributors.userId,
        name: contributorUser.name,
        contributedAt: inventoryCountSessionContributors.contributedAt,
      })
      .from(inventoryCountSessionContributors)
      .leftJoin(contributorUser, eq(inventoryCountSessionContributors.userId, contributorUser.id))
      .where(eq(inventoryCountSessionContributors.sessionId, session.id))
      .orderBy(inventoryCountSessionContributors.contributedAt),
  ]);
  const contributorsByItem = new Map<number, Array<{ userId: number; name: string | null; contributedAt: Date | null }>>();
  for (const contributor of contributorEntries) {
    const current = contributorsByItem.get(contributor.inventoryItemId) ?? [];
    current.push({ userId: contributor.userId, name: contributor.name, contributedAt: contributor.contributedAt });
    contributorsByItem.set(contributor.inventoryItemId, current);
  }
  const progress = summarizeCountSessionProgress(items, (progressEntries as any[]).map((entry) => ({
    ...entry,
    contributors: contributorsByItem.get(entry.inventoryItemId) ?? [],
  })) as any);
  return {
    ...session,
    ...progress,
  };
}

export async function markCountItemDone(sessionId: number, inventoryItemId: number, completedById: number) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const now = new Date();
  const existing = await db
    .select({ id: inventoryCountSessionItems.id })
    .from(inventoryCountSessionItems)
    .where(and(eq(inventoryCountSessionItems.sessionId, sessionId), eq(inventoryCountSessionItems.inventoryItemId, inventoryItemId)))
    .limit(1);
  if (existing[0]) {
    await db
      .update(inventoryCountSessionItems)
      .set({ status: "completed", completedById, completedAt: now, updatedAt: now } as any)
      .where(eq(inventoryCountSessionItems.id, existing[0].id));
  } else {
    await db.insert(inventoryCountSessionItems).values({
      sessionId,
      inventoryItemId,
      status: "completed",
      completedById,
      completedAt: now,
    } as any);
  }
  return getCurrentCountSession();
}

export async function startCountSession(label: string | undefined, createdById: number) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const current = await getCurrentCountSession();
  if (current) return { session: current, created: false };
  await db.insert(inventoryCountSessions).values({ label: label ?? null, createdById } as any);
  return { session: await getCurrentCountSession(), created: true };
}

export async function closeActiveCountSessionForReset() {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const active = await db
    .select({ id: inventoryCountSessions.id })
    .from(inventoryCountSessions)
    .where(sql`${inventoryCountSessions.status} IN ('active', 'handoff_pending')`);
  if (active.length > 0) {
    await db
      .update(inventoryCountSessions)
      .set({ status: "cancelled", updatedAt: new Date() } as any)
      .where(sql`${inventoryCountSessions.status} IN ('active', 'handoff_pending')`);
  }
  return active.length;
}

export async function completeCountSession(sessionId: number) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const totalItems = await db.select({ id: inventoryItems.id }).from(inventoryItems);
  const completedItems = await db
    .select({ id: inventoryCountSessionItems.id })
    .from(inventoryCountSessionItems)
    .where(and(eq(inventoryCountSessionItems.sessionId, sessionId), eq(inventoryCountSessionItems.status, "completed")));
  if (completedItems.length < totalItems.length) {
    throw new Error(`Cannot complete session: ${totalItems.length - completedItems.length} item(s) are still outstanding.`);
  }
  await db
    .update(inventoryCountSessions)
    .set({ status: "completed", completedAt: new Date() } as any)
    .where(and(eq(inventoryCountSessions.id, sessionId), eq(inventoryCountSessions.status, "active")));
  return { completed: true, totalItems: totalItems.length };
}

export async function getCountHistory(inventoryItemId?: number, limit = 50) {
  const db = await getDb();
  if (!db) return [];
  const query = db
    .select({
      id: inventoryCountHistory.id,
      inventoryItemId: inventoryCountHistory.inventoryItemId,
      itemName: inventoryItems.name,
      count3f: inventoryCountHistory.count3f,
      count5f: inventoryCountHistory.count5f,
      totalCount: inventoryCountHistory.totalCount,
      sessionLabel: inventoryCountHistory.sessionLabel,
      createdAt: inventoryCountHistory.createdAt,
      encoderName: users.name,
      encoderRole: users.role,
    })
    .from(inventoryCountHistory)
    .leftJoin(inventoryItems, eq(inventoryCountHistory.inventoryItemId, inventoryItems.id))
    .leftJoin(users, eq(inventoryCountHistory.encodedById, users.id))
    .orderBy(desc(inventoryCountHistory.createdAt))
    .limit(limit);
  if (inventoryItemId) {
    return (await query).filter((r) => r.inventoryItemId === inventoryItemId);
  }
  return query;
}

export async function getCountHistoryFiltered(filters: {
  dateFrom?: string;
  dateTo?: string;
  encoderName?: string;
  itemName?: string;
  limit?: number;
}) {
  const db = await getDb();
  if (!db) return [];

  const conditions: any[] = [];

  if (filters.dateFrom) {
    conditions.push(sql`DATE(${inventoryCountHistory.createdAt}) >= ${filters.dateFrom}`);
  }
  if (filters.dateTo) {
    conditions.push(sql`DATE(${inventoryCountHistory.createdAt}) <= ${filters.dateTo}`);
  }

  const rows = await db
    .select({
      id: inventoryCountHistory.id,
      inventoryItemId: inventoryCountHistory.inventoryItemId,
      itemName: inventoryItems.name,
      itemCategory: inventoryItems.category,
      count3f: inventoryCountHistory.count3f,
      count5f: inventoryCountHistory.count5f,
      totalCount: inventoryCountHistory.totalCount,
      sessionLabel: inventoryCountHistory.sessionLabel,
      createdAt: inventoryCountHistory.createdAt,
      encoderName: users.name,
      encoderRole: users.role,
      encoderId: inventoryCountHistory.encodedById,
    })
    .from(inventoryCountHistory)
    .leftJoin(inventoryItems, eq(inventoryCountHistory.inventoryItemId, inventoryItems.id))
    .leftJoin(users, eq(inventoryCountHistory.encodedById, users.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(inventoryCountHistory.createdAt))
    .limit(filters.limit ?? 500);

  // Apply JS-side filters for name searches (case-insensitive)
  return rows.filter((r) => {
    if (filters.encoderName && filters.encoderName !== "all") {
      if (!r.encoderName?.toLowerCase().includes(filters.encoderName.toLowerCase())) return false;
    }
    if (filters.itemName) {
      if (!r.itemName?.toLowerCase().includes(filters.itemName.toLowerCase())) return false;
    }
    return true;
  });
}

export async function getCountConsolidationWeeks() {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({ createdAt: inventoryCountHistory.createdAt })
    .from(inventoryCountHistory)
    .orderBy(desc(inventoryCountHistory.createdAt))
    .limit(20000);
  const weeks = Array.from(new Set(rows.map((row) => startOfWeekISO(row.createdAt))));
  return weeks.sort((a, b) => b.localeCompare(a)).map((weekStart) => ({ weekStart, label: formatConsolidationWeek(weekStart) }));
}

export async function getCountConsolidationComparison(baselineWeekStart: string, comparisonWeekStart: string) {
  const db = await getDb();
  if (!db) return { baseline: null, comparison: null, rows: [], summary: { increased: 0, decreased: 0, unchanged: 0, notCounted: 0 }, categorySummary: buildComparisonCategorySummary([]) };
  const earliest = baselineWeekStart < comparisonWeekStart ? baselineWeekStart : comparisonWeekStart;
  const latest = baselineWeekStart > comparisonWeekStart ? baselineWeekStart : comparisonWeekStart;
  const rangeStart = new Date(`${earliest}T00:00:00.000Z`);
  const rangeEnd = new Date(`${addDaysISO(latest, 7)}T00:00:00.000Z`);
  const rows = await db
    .select({
      inventoryItemId: inventoryCountHistory.inventoryItemId,
      itemName: inventoryItems.name,
      itemCategory: inventoryItems.category,
      unit: inventoryItems.unit,
      count3f: inventoryCountHistory.count3f,
      count5f: inventoryCountHistory.count5f,
      totalCount: inventoryCountHistory.totalCount,
      createdAt: inventoryCountHistory.createdAt,
    })
    .from(inventoryCountHistory)
    .leftJoin(inventoryItems, eq(inventoryCountHistory.inventoryItemId, inventoryItems.id))
    .where(and(gte(inventoryCountHistory.createdAt, rangeStart), lt(inventoryCountHistory.createdAt, rangeEnd)))
    .orderBy(desc(inventoryCountHistory.createdAt));
  const baselineRows = latestWeeklyConsolidation(rows, baselineWeekStart);
  const comparisonRows = latestWeeklyConsolidation(rows, comparisonWeekStart);
  const comparison = buildConsolidationComparison(baselineRows, comparisonRows);
  return {
    baseline: { weekStart: baselineWeekStart, label: formatConsolidationWeek(baselineWeekStart), itemCount: baselineRows.length },
    comparison: { weekStart: comparisonWeekStart, label: formatConsolidationWeek(comparisonWeekStart), itemCount: comparisonRows.length },
    rows: comparison,
    summary: summarizeConsolidationComparison(comparison),
    categorySummary: buildComparisonCategorySummary(comparison),
  };
}

export async function getHighValueWatchItems() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: inventoryHighValueWatchItems.id,
      inventoryItemId: inventoryHighValueWatchItems.inventoryItemId,
      itemName: inventoryItems.name,
      itemCategory: inventoryItems.category,
      unit: inventoryItems.unit,
      sharpDropPercent: inventoryHighValueWatchItems.sharpDropPercent,
      updatedById: inventoryHighValueWatchItems.updatedById,
      updatedAt: inventoryHighValueWatchItems.updatedAt,
    })
    .from(inventoryHighValueWatchItems)
    .leftJoin(inventoryItems, eq(inventoryHighValueWatchItems.inventoryItemId, inventoryItems.id))
    .orderBy(inventoryItems.name);
}

export async function setHighValueWatchItem(input: { inventoryItemId: number; enabled: boolean; sharpDropPercent?: number; managerId: number }) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const item = await getInventoryItemById(input.inventoryItemId);
  if (!item) throw new Error("Inventory item not found.");
  if (!input.enabled) {
    await db.delete(inventoryHighValueWatchItems).where(eq(inventoryHighValueWatchItems.inventoryItemId, input.inventoryItemId));
    return { enabled: false, itemName: item.name };
  }
  const sharpDropPercent = Math.max(1, Math.min(100, Number(input.sharpDropPercent ?? 30)));
  await db.insert(inventoryHighValueWatchItems).values({ inventoryItemId: input.inventoryItemId, sharpDropPercent: sharpDropPercent.toFixed(2), updatedById: input.managerId }).onDuplicateKeyUpdate({
    set: { sharpDropPercent: sharpDropPercent.toFixed(2), updatedById: input.managerId },
  });
  return { enabled: true, itemName: item.name, sharpDropPercent };
}

export async function createHighValueDropNotifications(input: {
  reportId: number;
  baselineWeekStart: string;
  comparisonWeekStart: string;
  baselineLabel: string;
  comparisonLabel: string;
  rows: Awaited<ReturnType<typeof getCountConsolidationComparison>>["rows"];
}) {
  const db = await getDb();
  if (!db) return [];
  const watches = await getHighValueWatchItems();
  const sharpDrops = findSharpWeeklyDrops(input.rows, watches);
  const created: Array<{ id: number; title: string; content: string }> = [];
  for (const drop of sharpDrops) {
    const row = drop.row;
    if (!row.inventoryItemId || !row.baseline || !row.comparison) continue;
    const alertKey = `high-value-drop:${row.inventoryItemId}:${input.baselineWeekStart}:${input.comparisonWeekStart}`;
    const existing = await db.select({ id: ownerNotifications.id }).from(ownerNotifications).where(eq(ownerNotifications.alertKey, alertKey)).limit(1);
    if (existing[0]) continue;
    const title = `High-value inventory drop: ${row.itemName}`;
    const content = `${row.itemName} fell from ${row.baseline.totalCount} ${row.unit ?? "units"} in ${input.baselineLabel} to ${row.comparison.totalCount} ${row.unit ?? "units"} in ${input.comparisonLabel} (${drop.dropPercent}% drop; alert threshold ${drop.thresholdPercent}%).`;
    try {
      const result = await db.insert(ownerNotifications).values({
        type: "high_value_inventory_drop",
        title,
        content,
        itemName: row.itemName,
        inventoryItemId: row.inventoryItemId,
        comparisonReportId: input.reportId,
        alertKey,
      } as any);
      created.push({ id: Number((result as any)[0]?.insertId ?? 0), title, content });
    } catch (error) {
      // A concurrent save may insert the same unique alert key first. The saved
      // report remains valid and no duplicate manager alert is sent.
      console.warn("[Inventory comparison] Could not create duplicate-safe alert", error);
    }
  }
  return created;
}

export async function saveInventoryComparisonReport(input: { name: string; baselineWeekStart: string; comparisonWeekStart: string; savedById: number }) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const comparison = await getCountConsolidationComparison(input.baselineWeekStart, input.comparisonWeekStart);
  if (!comparison.baseline || !comparison.comparison) throw new Error("Both weekly consolidations are required before saving a report.");
  let reportId = 0;
  await db.transaction(async (tx) => {
    const [result] = await tx.insert(inventoryComparisonReports).values({
      name: input.name,
      baselineWeekStart: new Date(`${input.baselineWeekStart}T00:00:00.000Z`),
      comparisonWeekStart: new Date(`${input.comparisonWeekStart}T00:00:00.000Z`),
      baselineLabel: comparison.baseline!.label,
      comparisonLabel: comparison.comparison!.label,
      summaryJson: JSON.stringify({ summary: comparison.summary, categorySummary: comparison.categorySummary }),
      savedById: input.savedById,
    } as any);
    reportId = Number((result as any).insertId ?? (result as any)[0]?.insertId ?? 0);
    if (comparison.rows.length) {
      await tx.insert(inventoryComparisonReportRows).values(comparison.rows.map((row) => ({
        reportId,
        inventoryItemId: row.inventoryItemId,
        itemName: row.itemName,
        itemCategory: row.itemCategory,
        unit: row.unit,
        baselineCount3f: row.baseline?.count3f ?? null,
        baselineCount5f: row.baseline?.count5f ?? null,
        baselineTotal: row.baseline?.totalCount ?? null,
        comparisonCount3f: row.comparison?.count3f ?? null,
        comparisonCount5f: row.comparison?.count5f ?? null,
        comparisonTotal: row.comparison?.totalCount ?? null,
        delta3f: row.delta3f,
        delta5f: row.delta5f,
        deltaTotal: row.deltaTotal,
        dropPercent: getDropPercent(row),
        trend: row.trend,
      })) as any);
    }
  });
  const createdAlerts = await createHighValueDropNotifications({
    reportId,
    baselineWeekStart: input.baselineWeekStart,
    comparisonWeekStart: input.comparisonWeekStart,
    baselineLabel: comparison.baseline.label,
    comparisonLabel: comparison.comparison.label,
    rows: comparison.rows,
  });
  return { id: reportId, name: input.name, comparison, createdAlerts };
}

export async function getInventoryComparisonReports(limit = 50) {
  const db = await getDb();
  if (!db) return [];
  const saver = alias(users, "comparison_report_saver");
  return db.select({
    id: inventoryComparisonReports.id,
    name: inventoryComparisonReports.name,
    baselineWeekStart: inventoryComparisonReports.baselineWeekStart,
    comparisonWeekStart: inventoryComparisonReports.comparisonWeekStart,
    baselineLabel: inventoryComparisonReports.baselineLabel,
    comparisonLabel: inventoryComparisonReports.comparisonLabel,
    summaryJson: inventoryComparisonReports.summaryJson,
    savedById: inventoryComparisonReports.savedById,
    savedByName: saver.name,
    createdAt: inventoryComparisonReports.createdAt,
  }).from(inventoryComparisonReports).leftJoin(saver, eq(inventoryComparisonReports.savedById, saver.id)).orderBy(desc(inventoryComparisonReports.createdAt)).limit(limit);
}

export async function getInventoryComparisonReportDetail(reportId: number) {
  const db = await getDb();
  if (!db) return null;
  const report = (await db.select().from(inventoryComparisonReports).where(eq(inventoryComparisonReports.id, reportId)).limit(1))[0];
  if (!report) return null;
  const rows = await db.select().from(inventoryComparisonReportRows).where(eq(inventoryComparisonReportRows.reportId, reportId)).orderBy(inventoryComparisonReportRows.itemName);
  return { ...report, summary: JSON.parse(report.summaryJson), rows };
}

export async function getAllEncoders() {
  const db = await getDb();
  if (!db) return [];
  // Return distinct encoders who have count history
  const rows = await db
    .selectDistinct({ id: users.id, name: users.name, role: users.role })
    .from(inventoryCountHistory)
    .leftJoin(users, eq(inventoryCountHistory.encodedById, users.id))
    .orderBy(users.name);
  return rows.filter((r) => r.name);
}

// ─── Audit Log ────────────────────────────────────────────────────────────────
export async function writeAuditLog(entry: {
  action: "create" | "update" | "delete";
  entityType?: string;
  entityId?: number;
  entityName?: string;
  details?: string;
  beforeValue?: string;
  afterValue?: string;
  reason?: string;
  performedById: number;
}) {
  const db = await getDb();
  if (!db) return;
  await db.insert(auditLog).values({
    action: entry.action,
    entityType: entry.entityType ?? "inventory_item",
    entityId: entry.entityId ?? null,
    entityName: entry.entityName ?? null,
    details: entry.details ?? null,
    beforeValue: entry.beforeValue ?? null,
    afterValue: entry.afterValue ?? null,
    reason: entry.reason ?? null,
    performedById: entry.performedById,
  } as any);
}

export async function getAuditLog(filters: { entityType?: string; limit?: number; dateFrom?: string; dateTo?: string }) {
  const db = await getDb();
  if (!db) return [];
  const conditions: any[] = [];
  if (filters.entityType) conditions.push(eq(auditLog.entityType, filters.entityType));
  if (filters.dateFrom) conditions.push(sql`DATE(${auditLog.createdAt}) >= ${filters.dateFrom}`);
  if (filters.dateTo) conditions.push(sql`DATE(${auditLog.createdAt}) <= ${filters.dateTo}`);
  return db
    .select({
      id: auditLog.id,
      action: auditLog.action,
      entityType: auditLog.entityType,
      entityId: auditLog.entityId,
      entityName: auditLog.entityName,
      details: auditLog.details,
      beforeValue: auditLog.beforeValue,
      afterValue: auditLog.afterValue,
      reason: auditLog.reason,
      createdAt: auditLog.createdAt,
      performerName: users.name,
      performerRole: users.role,
    })
    .from(auditLog)
    .leftJoin(users, eq(auditLog.performedById, users.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(auditLog.createdAt))
    .limit(filters.limit ?? 200);
}

// ─── Reconcile Sessions ───────────────────────────────────────────────────────
export async function saveReconcileSession(
  uploadedById: number,
  sessionLabel: string | undefined,
  rows: Array<{
    itemName: string;
    utakQty: string | null;
    utakUnit: string | null;
    siteQty: string | null;
    siteUnit: string | null;
    qtyDiff: string | null;
    pctDiff: string | null;
    status: "match" | "discrepancy" | "missing_site" | "missing_utak" | "unit_mismatch" | "needs_review";
    correctedUnit?: string | null;
    matchNote?: string | null;
  }>
) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const counts = { match: 0, discrepancy: 0, missing_site: 0, missing_utak: 0 };
  rows.forEach((r) => {
    if (r.status === "match") counts.match++;
    else if (r.status === "discrepancy" || r.status === "unit_mismatch" || r.status === "needs_review") counts.discrepancy++;
    else if (r.status === "missing_site") counts.missing_site++;
    else if (r.status === "missing_utak") counts.missing_utak++;
  });
  const [result] = await db.insert(reconcileSessions).values({
    uploadedById,
    sessionLabel: sessionLabel ?? null,
    totalItems: rows.length,
    matchCount: counts.match,
    discrepancyCount: counts.discrepancy,
    missingInSiteCount: counts.missing_site,
    missingInUtakCount: counts.missing_utak,
  } as any);
  const sessionId = (result as any).insertId;
  if (rows.length > 0) {
    await db.insert(reconcileRows).values(rows.map((r) => ({ sessionId, ...r, correctedUnit: r.correctedUnit ?? null, matchNote: r.matchNote ?? null })) as any);
  }
  return sessionId;
}

export async function getReconcileSessions(limit = 20) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: reconcileSessions.id,
      sessionLabel: reconcileSessions.sessionLabel,
      totalItems: reconcileSessions.totalItems,
      matchCount: reconcileSessions.matchCount,
      discrepancyCount: reconcileSessions.discrepancyCount,
      missingInSiteCount: reconcileSessions.missingInSiteCount,
      missingInUtakCount: reconcileSessions.missingInUtakCount,
      createdAt: reconcileSessions.createdAt,
      uploaderName: users.name,
    })
    .from(reconcileSessions)
    .leftJoin(users, eq(reconcileSessions.uploadedById, users.id))
    .orderBy(desc(reconcileSessions.createdAt))
    .limit(limit);
}

export async function getReconcileSessionRows(sessionId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(reconcileRows).where(eq(reconcileRows.sessionId, sessionId)).orderBy(reconcileRows.itemName);
}

function discrepancyDirection(row: { status: string; siteQty: string | null; utakQty: string | null }) {
  if (row.status === "unit_mismatch" || row.status === "needs_review") return "unit_review" as const;
  if (row.status === "missing_site" || row.status === "missing_utak") return "missing" as const;
  return Number(row.utakQty ?? 0) >= Number(row.siteQty ?? 0) ? "over" as const : "short" as const;
}

export async function persistDiscrepancySettlement(db: any, input: {
  row: typeof reconcileRows.$inferSelect;
  managerId: number;
  action: "apply_utak_count" | "dismissed";
  resolutionNote?: string;
  inventoryItem?: InventoryItem;
  appliedQuantity?: string;
}) {
  const settlementStatus = input.action === "apply_utak_count" ? "settled" as const : "dismissed" as const;
  const now = new Date();
  if (input.inventoryItem && input.appliedQuantity) {
    await db.update(inventoryItems).set({
      quantity: input.appliedQuantity,
      count3f: input.appliedQuantity,
      count5f: "0",
      lastEncodedById: input.managerId,
      lastCountedAt: now,
    }).where(eq(inventoryItems.id, input.inventoryItem.id));
  }
  await db.update(reconcileRows).set({
    settlementStatus,
    settlementAction: input.action,
    settlementNote: input.resolutionNote ?? null,
    settledById: input.managerId,
    settledAt: now,
  }).where(eq(reconcileRows.id, input.row.id));
  await db.insert(reconcileDiscrepancyEvents).values({
    reconcileRowId: input.row.id,
    sessionId: input.row.sessionId,
    inventoryItemId: input.inventoryItem?.id ?? null,
    itemName: input.row.itemName,
    systemQty: input.row.siteQty,
    systemUnit: input.row.siteUnit,
    countedQty: input.row.utakQty,
    countedUnit: input.row.correctedUnit ?? input.row.utakUnit,
    qtyDiff: input.row.qtyDiff,
    pctDiff: input.row.pctDiff,
    direction: discrepancyDirection(input.row),
    action: input.action,
    resolutionNote: input.resolutionNote ?? null,
    resolvedById: input.managerId,
    resolvedAt: now,
  } as any);
  return settlementStatus;
}

export async function settleReconcileDiscrepancy(input: {
  rowId: number;
  managerId: number;
  action: "apply_utak_count" | "dismissed";
  resolutionNote?: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const row = (await db.select().from(reconcileRows).where(eq(reconcileRows.id, input.rowId)).limit(1))[0];
  if (!row) throw new Error("Reconciliation row not found");
  if (row.status === "match") throw new Error("Matched rows do not need discrepancy settlement");
  if (row.settlementStatus !== "open") throw new Error("This discrepancy has already been settled");

  let inventoryItem: InventoryItem | undefined;
  let appliedQuantity: string | undefined;
  if (input.action === "apply_utak_count") {
    if (!row.utakQty || !row.utakUnit) throw new Error("An Utak quantity and unit are required before updating the online inventory");
    inventoryItem = (await db.select().from(inventoryItems).where(eq(inventoryItems.name, row.itemName)).limit(1))[0];
    if (!inventoryItem) throw new Error(`No online inventory item named "${row.itemName}" was found. Add or rename the item before applying this count.`);
    const sourceUnit = row.correctedUnit ?? row.utakUnit;
    if (!areCompatibleUnits(inventoryItem.unit, sourceUnit)) throw new Error(`The Utak unit (${sourceUnit}) is incompatible with the online inventory unit (${inventoryItem.unit}). Review the unit before settling.`);
    appliedQuantity = fromBaseAmount(toBaseAmount(row.utakQty, sourceUnit), inventoryItem.unit).toFixed(3);
  }

  const settlementStatus = await persistDiscrepancySettlement(db, { row, managerId: input.managerId, action: input.action, resolutionNote: input.resolutionNote, inventoryItem, appliedQuantity });
  return { rowId: row.id, itemName: row.itemName, settlementStatus, inventoryItemId: inventoryItem?.id ?? null, appliedQuantity };
}

export async function getDiscrepancyHistory(limit = 200, range?: { from?: string; to?: string }) {
  const db = await getDb();
  if (!db) return [];
  const conditions = [];
  if (range?.from) conditions.push(gte(reconcileDiscrepancyEvents.resolvedAt, new Date(`${range.from}T00:00:00.000Z`)));
  if (range?.to) conditions.push(lte(reconcileDiscrepancyEvents.resolvedAt, new Date(`${range.to}T23:59:59.999Z`)));
  const query = db.select({
    id: reconcileDiscrepancyEvents.id,
    itemName: reconcileDiscrepancyEvents.itemName,
    systemQty: reconcileDiscrepancyEvents.systemQty,
    systemUnit: reconcileDiscrepancyEvents.systemUnit,
    countedQty: reconcileDiscrepancyEvents.countedQty,
    countedUnit: reconcileDiscrepancyEvents.countedUnit,
    qtyDiff: reconcileDiscrepancyEvents.qtyDiff,
    pctDiff: reconcileDiscrepancyEvents.pctDiff,
    direction: reconcileDiscrepancyEvents.direction,
    action: reconcileDiscrepancyEvents.action,
    resolutionNote: reconcileDiscrepancyEvents.resolutionNote,
    resolvedAt: reconcileDiscrepancyEvents.resolvedAt,
    resolvedByName: users.name,
  }).from(reconcileDiscrepancyEvents).leftJoin(users, eq(reconcileDiscrepancyEvents.resolvedById, users.id));
  return conditions.length ? query.where(and(...conditions)).orderBy(desc(reconcileDiscrepancyEvents.resolvedAt)).limit(limit) : query.orderBy(desc(reconcileDiscrepancyEvents.resolvedAt)).limit(limit);
}

export async function getDiscrepancyTrendInsights(range?: { from?: string; to?: string }) {
  const history = await getDiscrepancyHistory(1000, range);
  return buildDiscrepancyTrendInsights(history);
}

export async function getRecurringDiscrepancyCategorySummary(range?: { from?: string; to?: string }) {
  const [trends, items] = await Promise.all([getDiscrepancyTrendInsights(range), getInventoryItems()]);
  return summarizeRecurringFlagsByCategory(trends, new Map(items.map((item) => [item.name.toLowerCase(), item.category])));
}

export async function getRecurringDiscrepancyReviews(limit = 200, range?: { from?: string; to?: string }) {
  const db = await getDb();
  if (!db) return [];
  const conditions = [];
  if (range?.from) conditions.push(gte(recurringDiscrepancyReviews.createdAt, new Date(`${range.from}T00:00:00.000Z`)));
  if (range?.to) conditions.push(lte(recurringDiscrepancyReviews.createdAt, new Date(`${range.to}T23:59:59.999Z`)));
  const query = db.select({
    id: recurringDiscrepancyReviews.id,
    itemName: recurringDiscrepancyReviews.itemName,
    inventoryItemId: recurringDiscrepancyReviews.inventoryItemId,
    occurrenceCount: recurringDiscrepancyReviews.occurrenceCount,
    action: recurringDiscrepancyReviews.action,
    note: recurringDiscrepancyReviews.note,
    reviewedAt: recurringDiscrepancyReviews.createdAt,
    reviewedByName: users.name,
  }).from(recurringDiscrepancyReviews).leftJoin(users, eq(recurringDiscrepancyReviews.reviewedById, users.id));
  return conditions.length ? query.where(and(...conditions)).orderBy(desc(recurringDiscrepancyReviews.createdAt)).limit(limit) : query.orderBy(desc(recurringDiscrepancyReviews.createdAt)).limit(limit);
}

export async function reviewRecurringDiscrepancy(input: {
  itemName: string;
  occurrenceCount: number;
  action: "monitor" | "review" | "deleted";
  note?: string;
  managerId: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const inventoryItem = (await db.select().from(inventoryItems).where(eq(inventoryItems.name, input.itemName)).limit(1))[0];
  if (input.action === "deleted" && !inventoryItem) throw new Error(`No online inventory item named "${input.itemName}" was found to delete.`);
  if (input.action === "deleted" && inventoryItem) await db.delete(inventoryItems).where(eq(inventoryItems.id, inventoryItem.id));
  const result = await db.insert(recurringDiscrepancyReviews).values({
    itemName: input.itemName,
    inventoryItemId: inventoryItem?.id ?? null,
    occurrenceCount: input.occurrenceCount,
    action: input.action,
    note: input.note ?? null,
    reviewedById: input.managerId,
  });
  return { id: Number((result as any)[0]?.insertId ?? 0), inventoryItem: inventoryItem ?? null };
}

export async function createRecurringDiscrepancyNotification(input: { itemName: string; occurrences: number; totalAbsVariance: number }) {
  const db = await getDb();
  if (!db) return null;
  const existing = (await db.select({ id: ownerNotifications.id }).from(ownerNotifications).where(and(eq(ownerNotifications.type, "recurring_discrepancy"), eq(ownerNotifications.itemName, input.itemName))).limit(1))[0];
  if (existing) return null;
  const title = `Recurring discrepancy: ${input.itemName}`;
  const content = `${input.itemName} reached ${input.occurrences} settled or dismissed discrepancies. Total absolute variance: ${input.totalAbsVariance}. Review it in Reconcile History.`;
  const result = await db.insert(ownerNotifications).values({ type: "recurring_discrepancy", title, content, itemName: input.itemName });
  return { id: Number((result as any)[0]?.insertId ?? 0), title, content };
}

export async function getOwnerNotifications(limit = 100) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(ownerNotifications).orderBy(desc(ownerNotifications.createdAt)).limit(limit);
}

export async function markOwnerNotificationRead(id: number) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  await db.update(ownerNotifications).set({ readAt: new Date() }).where(eq(ownerNotifications.id, id));
}

// ─── Inventory Reset ──────────────────────────────────────────────────────────
export async function resetAllInventoryCounts(performedById: number, requestId: string) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  return runInventoryReset(db, performedById, requestId);
}

export async function getLatestInventoryResetSnapshot() {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const [snapshot] = await db.select({ id: inventoryResetSnapshots.id, itemCount: inventoryResetSnapshots.itemCount, createdAt: inventoryResetSnapshots.createdAt })
    .from(inventoryResetSnapshots).orderBy(desc(inventoryResetSnapshots.id)).limit(1);
  return snapshot ?? null;
}

export async function getInventoryResetSnapshot(id: number) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  const [snapshot] = await db.select().from(inventoryResetSnapshots).where(eq(inventoryResetSnapshots.id, id)).limit(1);
  if (!snapshot) return null;
  // The JSON is our own immutable serialization, not client-supplied inventory.
  return { id: snapshot.id, createdAt: snapshot.createdAt, items: JSON.parse(snapshot.snapshotData) as Array<{
    id: number; name: string; count3f: string; count5f: string; quantity: string; unit: string;
    category: string | null; expiryDate: string | null; lowStockThreshold: string | null; notes: string | null;
  }> };
}

// ─── Single-item count history entry (for pencil/edit saves) ─────────────────
export async function saveCountHistoryEntry(
  inventoryItemId: number,
  count3f: string,
  count5f: string,
  encodedById: number,
  sessionLabel?: string
) {
  const db = await getDb();
  if (!db) return;
  const total = (parseFloat(count3f) + parseFloat(count5f)).toFixed(3);
  await db.insert(inventoryCountHistory).values({
    inventoryItemId,
    count3f,
    count5f,
    totalCount: total,
    encodedById,
    sessionLabel: sessionLabel ?? "Manual Edit",
  } as any);
}

// ─── Removing accounts ───────────────────────────────────────────────────────
/** Tables that only belong to the account itself and go with it on delete. */
const OWN_TABLES = new Set(["user_notifications", "push_subscriptions"]);
const FRIENDLY_TABLE: Record<string, string> = {
  roster_shifts: "schedule entries",
  stock_requests: "stock requests",
  audit_log: "activity log entries",
  roster_audit_events: "schedule history entries",
  roster_change_requests: "schedule change requests",
  inventory_counts: "inventory counts",
};

/**
 * Every place an account appears in the records (schedules, requests, counts,
 * logs…), found by column name so new tables are covered automatically.
 */
export async function userHistory(userId: number) {
  const pool = getPool();
  if (!pool) return [];
  const [columns] = await pool.query(
    `SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME <> 'users'
       AND (COLUMN_NAME = 'userId' OR COLUMN_NAME LIKE '%UserId' OR COLUMN_NAME LIKE '%ById')`
  );
  const counts = new Map<string, number>();
  for (const { t, c } of columns as { t: string; c: string }[]) {
    if (OWN_TABLES.has(t)) continue;
    const [rows] = await pool.query(`SELECT COUNT(*) AS n FROM \`${t}\` WHERE \`${c}\` = ?`, [userId]);
    const n = Number((rows as { n: number }[])[0]?.n ?? 0);
    if (n) counts.set(t, (counts.get(t) ?? 0) + n);
  }
  return Array.from(counts.entries())
    .map(([table, count]) => ({ table, label: FRIENDLY_TABLE[table] ?? table.replace(/_/g, " "), count }))
    .sort((a, b) => b.count - a.count);
}

/** No history → deleted for good. History → hidden and signed out, records keep the name. */
export async function removeUserAccount(userId: number) {
  const pool = getPool();
  if (!pool) throw new Error("DB unavailable");
  const history = await userHistory(userId);
  if (history.length === 0) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      for (const table of Array.from(OWN_TABLES)) await connection.query(`DELETE FROM \`${table}\` WHERE userId = ?`, [userId]).catch(() => undefined);
      await connection.query("DELETE FROM users WHERE id = ?", [userId]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    return { result: "deleted" as const, history };
  }
  await pool.query(
    `UPDATE users SET removedAt = NOW(), isApproved = 0, passwordHash = NULL, username = NULL,
       mustChangePassword = 0, sessionVersion = sessionVersion + 1 WHERE id = ?`,
    [userId]
  );
  await pool.query("DELETE FROM push_subscriptions WHERE userId = ?", [userId]);
  return { result: "removed" as const, history };
}

/** Brings a removed account back as "awaiting approval". */
export async function restoreUserAccount(userId: number) {
  const pool = getPool();
  if (!pool) throw new Error("DB unavailable");
  await pool.query("UPDATE users SET removedAt = NULL WHERE id = ?", [userId]);
}
