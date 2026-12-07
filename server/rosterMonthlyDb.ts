import { and, desc, eq, getTableColumns, gte, lte, ne } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { alias } from "drizzle-orm/mysql-core";
import { getDb } from "./db";
import {
  rosterAuditEvents,
  rosterChangeRequests,
  rosterPeriods,
  rosterShifts,
  rosterSpecialHours,
  users,
} from "../drizzle/schema";

export type MonthlyPeriod = typeof rosterPeriods.$inferSelect;
export type MonthlyShift = typeof rosterShifts.$inferSelect;
export type MonthlySpecialHours = typeof rosterSpecialHours.$inferSelect;
export type MonthlyChangeRequest = typeof rosterChangeRequests.$inferSelect;
export type MonthlyShiftValues = Omit<
  typeof rosterShifts.$inferInsert,
  "scheduledFor"
> & { scheduledFor: string | Date };
export type MonthlyShiftPatch = Partial<MonthlyShiftValues>;
export type MonthlySpecialValues = Omit<
  typeof rosterSpecialHours.$inferInsert,
  "scheduledFor"
> & { scheduledFor: string | Date };
export type MonthlyAuditValues = typeof rosterAuditEvents.$inferInsert;
export type MonthlyRequestValues = typeof rosterChangeRequests.$inferInsert;
export type MonthlyPeriodPatch = Partial<typeof rosterPeriods.$inferInsert>;

/** The callback runs only after SELECT ... FOR UPDATE on the period row.
 * Every roster mutation follows this single lock order, including emergency
 * changes to finalized periods and special-hour revisions.
 */
export interface MonthlyRosterTransaction {
  period: MonthlyPeriod | undefined;
  getShifts(): Promise<MonthlyShift[]>;
  getSpecialHours(): Promise<MonthlySpecialHours[]>;
  getChangeRequests(): Promise<MonthlyChangeRequest[]>;
  insertShift(values: MonthlyShiftValues): Promise<number>;
  updateShift(id: number, values: MonthlyShiftPatch): Promise<void>;
  insertRequest(values: MonthlyRequestValues): Promise<number>;
  updateRequest(
    id: number,
    values: Partial<MonthlyRequestValues>
  ): Promise<void>;
  saveSpecialHours(
    id: number | undefined,
    values: MonthlySpecialValues
  ): Promise<number>;
  deleteSpecialHours(id: number): Promise<void>;
  updatePeriod(values: MonthlyPeriodPatch): Promise<void>;
  audit(values: MonthlyAuditValues): Promise<void>;
}

function asDate(value: string | Date): Date {
  return value instanceof Date ? value : new Date(`${value}T00:00:00.000Z`);
}
function shiftValues(values: MonthlyShiftPatch) {
  const { scheduledFor, ...rest } = values;
  return scheduledFor === undefined
    ? rest
    : { ...rest, scheduledFor: asDate(scheduledFor) };
}

async function requireDb() {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db;
}

export const rosterMonthlyDb = {
  async listPeriods(includeArchived = false) {
    const db = await requireDb();
    const creator = alias(users, "monthly_roster_creator");
    return db
      .select({
        ...getTableColumns(rosterPeriods),
        createdByName: creator.name,
      })
      .from(rosterPeriods)
      .leftJoin(creator, eq(rosterPeriods.createdById, creator.id))
      .where(includeArchived ? undefined : ne(rosterPeriods.status, "archived"))
      .orderBy(desc(rosterPeriods.startDate));
  },
  async getPeriod(id: number) {
    const db = await requireDb();
    return (
      await db
        .select()
        .from(rosterPeriods)
        .where(eq(rosterPeriods.id, id))
        .limit(1)
    )[0];
  },
  async getShift(id: number) {
    const db = await requireDb();
    return (
      await db
        .select()
        .from(rosterShifts)
        .where(eq(rosterShifts.id, id))
        .limit(1)
    )[0];
  },
  async getRequest(id: number) {
    const db = await requireDb();
    return (
      await db
        .select()
        .from(rosterChangeRequests)
        .where(eq(rosterChangeRequests.id, id))
        .limit(1)
    )[0];
  },
  async getSpecialHoursRule(id: number) {
    const db = await requireDb();
    return (
      await db
        .select()
        .from(rosterSpecialHours)
        .where(eq(rosterSpecialHours.id, id))
        .limit(1)
    )[0];
  },
  /** Approved-export source: entries in a date range across months (read-only). */
  async shiftsInRange(startDate: string, endDate: string, includeArchived: boolean) {
    const db = await requireDb();
    const staff = alias(users, "range_roster_staff");
    return db
      .select({
        ...getTableColumns(rosterShifts),
        staffName: staff.name,
        periodStatus: rosterPeriods.status,
      })
      .from(rosterShifts)
      .innerJoin(rosterPeriods, eq(rosterShifts.rosterPeriodId, rosterPeriods.id))
      .leftJoin(staff, eq(rosterShifts.staffUserId, staff.id))
      .where(
        and(
          gte(rosterShifts.scheduledFor, asDate(startDate)),
          lte(rosterShifts.scheduledFor, asDate(endDate)),
          includeArchived ? undefined : ne(rosterPeriods.status, "archived")
        )
      )
      .orderBy(rosterShifts.scheduledFor, rosterShifts.timeIn, staff.name);
  },
  async recordAudit(values: MonthlyAuditValues) {
    const db = await requireDb();
    await db.insert(rosterAuditEvents).values(values);
  },
  async detail(rosterPeriodId: number) {
    const db = await requireDb();
    const staff = alias(users, "monthly_roster_staff");
    const submitter = alias(users, "monthly_roster_submitter");
    const reviewer = alias(users, "monthly_roster_reviewer");
    const performer = alias(users, "monthly_roster_performer");
    const requester = alias(users, "monthly_roster_requester");
    const requestReviewer = alias(users, "monthly_roster_request_reviewer");
    const [shifts, auditEvents, specialHours, changeRequests] =
      await Promise.all([
        db
          .select({
            ...getTableColumns(rosterShifts),
            staffName: staff.name,
            submittedByName: submitter.name,
            reviewedByName: reviewer.name,
          })
          .from(rosterShifts)
          .leftJoin(staff, eq(rosterShifts.staffUserId, staff.id))
          .leftJoin(submitter, eq(rosterShifts.submittedById, submitter.id))
          .leftJoin(reviewer, eq(rosterShifts.reviewedById, reviewer.id))
          .where(eq(rosterShifts.rosterPeriodId, rosterPeriodId))
          .orderBy(rosterShifts.scheduledFor, rosterShifts.timeIn, staff.name),
        db
          .select({
            ...getTableColumns(rosterAuditEvents),
            performerName: performer.name,
          })
          .from(rosterAuditEvents)
          .leftJoin(
            performer,
            eq(rosterAuditEvents.performedById, performer.id)
          )
          .where(eq(rosterAuditEvents.rosterPeriodId, rosterPeriodId))
          .orderBy(
            desc(rosterAuditEvents.createdAt),
            desc(rosterAuditEvents.id)
          ),
        db
          .select()
          .from(rosterSpecialHours)
          .where(eq(rosterSpecialHours.rosterPeriodId, rosterPeriodId))
          .orderBy(
            rosterSpecialHours.scheduledFor,
            rosterSpecialHours.fixedShift,
            rosterSpecialHours.id
          ),
        db
          .select({
            ...getTableColumns(rosterChangeRequests),
            requesterName: requester.name,
            reviewerName: requestReviewer.name,
          })
          .from(rosterChangeRequests)
          .leftJoin(
            requester,
            eq(rosterChangeRequests.requestedById, requester.id)
          )
          .leftJoin(
            requestReviewer,
            eq(rosterChangeRequests.reviewedById, requestReviewer.id)
          )
          .where(eq(rosterChangeRequests.rosterPeriodId, rosterPeriodId))
          .orderBy(
            desc(rosterChangeRequests.createdAt),
            desc(rosterChangeRequests.id)
          ),
      ]);
    return { shifts, auditEvents, specialHours, changeRequests };
  },
  async createPeriod(values: {
    label: string;
    startDate: string;
    endDate: string;
    createdById: number;
  }) {
    const db = await requireDb();
    return db.transaction(async tx => {
      // All creators take the same stable existing Manager row lock, including
      // when no roster periods exist yet. A per-creator lock would race when
      // two Managers create the same month concurrently.
      const [creationLock] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.role, "manager"), eq(users.isApproved, 1)))
        .orderBy(users.id)
        .limit(1)
        .for("update");
      if (!creationLock)
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "An approved Manager account is required to create roster periods",
        });
      const overlaps = await tx
        .select({ id: rosterPeriods.id })
        .from(rosterPeriods)
        .where(
          and(
            lte(rosterPeriods.startDate, asDate(values.endDate)),
            gte(rosterPeriods.endDate, asDate(values.startDate))
          )
        )
        .limit(1)
        .for("update");
      if (overlaps.length)
        throw new TRPCError({
          code: "CONFLICT",
          message:
            "A roster period already exists for this month or overlaps these dates",
        });
      const [result] = await tx.insert(rosterPeriods).values({
        ...values,
        startDate: asDate(values.startDate),
        endDate: asDate(values.endDate),
        submissionDeadline: asDate(values.startDate),
      });
      const id = result.insertId;
      await tx.insert(rosterAuditEvents).values({
        rosterPeriodId: id,
        action: "period_created",
        details: `Calendar-month roster ${values.startDate} to ${values.endDate} opened.`,
        performedById: values.createdById,
      });
      return id;
    });
  },
  async transaction<T>(
    rosterPeriodId: number,
    run: (tx: MonthlyRosterTransaction) => Promise<T>
  ): Promise<T> {
    const db = await requireDb();
    return db.transaction(async tx => {
      const [period] = await tx
        .select()
        .from(rosterPeriods)
        .where(eq(rosterPeriods.id, rosterPeriodId))
        .limit(1)
        .for("update");
      const store: MonthlyRosterTransaction = {
        period,
        getShifts: () =>
          tx
            .select()
            .from(rosterShifts)
            .where(eq(rosterShifts.rosterPeriodId, rosterPeriodId))
            .for("update"),
        getSpecialHours: () =>
          tx
            .select()
            .from(rosterSpecialHours)
            .where(eq(rosterSpecialHours.rosterPeriodId, rosterPeriodId))
            .for("update"),
        getChangeRequests: () =>
          tx
            .select()
            .from(rosterChangeRequests)
            .where(eq(rosterChangeRequests.rosterPeriodId, rosterPeriodId))
            .for("update"),
        async insertShift(values) {
          const [result] = await tx
            .insert(rosterShifts)
            .values({ ...values, scheduledFor: asDate(values.scheduledFor) });
          return result.insertId;
        },
        async updateShift(id, values) {
          await tx
            .update(rosterShifts)
            .set(shiftValues(values))
            .where(
              and(
                eq(rosterShifts.id, id),
                eq(rosterShifts.rosterPeriodId, rosterPeriodId)
              )
            );
        },
        async insertRequest(values) {
          const [result] = await tx.insert(rosterChangeRequests).values(values);
          return result.insertId;
        },
        async updateRequest(id, values) {
          await tx
            .update(rosterChangeRequests)
            .set(values)
            .where(
              and(
                eq(rosterChangeRequests.id, id),
                eq(rosterChangeRequests.rosterPeriodId, rosterPeriodId)
              )
            );
        },
        async saveSpecialHours(id, values) {
          const data = { ...values, scheduledFor: asDate(values.scheduledFor) };
          if (id !== undefined) {
            const { createdById: _creator, ...patch } = data;
            await tx
              .update(rosterSpecialHours)
              .set(patch)
              .where(
                and(
                  eq(rosterSpecialHours.id, id),
                  eq(rosterSpecialHours.rosterPeriodId, rosterPeriodId)
                )
              );
            return id;
          }
          const [result] = await tx.insert(rosterSpecialHours).values(data);
          return result.insertId;
        },
        async deleteSpecialHours(id) {
          await tx
            .delete(rosterSpecialHours)
            .where(
              and(
                eq(rosterSpecialHours.id, id),
                eq(rosterSpecialHours.rosterPeriodId, rosterPeriodId)
              )
            );
        },
        async updatePeriod(values) {
          await tx
            .update(rosterPeriods)
            .set(values)
            .where(eq(rosterPeriods.id, rosterPeriodId));
        },
        async audit(values) {
          await tx.insert(rosterAuditEvents).values(values);
        },
      };
      return run(store);
    });
  },
};
