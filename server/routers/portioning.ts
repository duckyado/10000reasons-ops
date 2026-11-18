import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  createIngredientPack,
  recordPortioningWasteAndDeduct,
  createPackAllocation,
  deleteIngredientPack,
  deletePackAllocation,
  getIngredientPackById,
  getIngredientPacks,
  getAllPortioningWasteLogs,
  getAllPackAllocations,
  getDailyPortioningSummary,
  getPackAllocationById,
  getPackAllocations,
  updateIngredientPack,
  updatePackAllocation,
} from "../db";
import { protectedProcedure, router } from "../_core/trpc";
import { areCompatibleUnits, fromBaseAmount, toBaseAmount } from "../../shared/units";

export const portioningRouter = router({
  listPacks: protectedProcedure.query(() => getIngredientPacks()),

  getPackById: protectedProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ input }) => {
      const pack = await getIngredientPackById(input.id);
      if (!pack) throw new TRPCError({ code: "NOT_FOUND" });
      return pack;
    }),

  createPack: protectedProcedure
    .input(
      z.object({
        ingredientName: z.string().min(1),
        totalWeight: z.string(),
        unit: z.string().default("kg"),
        purchaseCost: z.string().optional(),
        purchaseDate: z.string().optional(),
        status: z.enum(["available", "in_use", "depleted"]).default("available"),
        notes: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await createIngredientPack({ ...input, loggedById: ctx.user.id } as any);
      return { success: true };
    }),

  updatePack: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        ingredientName: z.string().optional(),
        totalWeight: z.string().optional(),
        unit: z.string().optional(),
        purchaseCost: z.string().optional(),
        purchaseDate: z.string().optional(),
        status: z.enum(["available", "in_use", "depleted"]).optional(),
        notes: z.string().optional(),
      })
    )
    .mutation(async ({ input }) => {
      const { id, ...data } = input;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await updateIngredientPack(id, data as any);
      return { success: true };
    }),

  deletePack: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role === "staff") throw new TRPCError({ code: "FORBIDDEN" });
      await deleteIngredientPack(input.id);
      return { success: true };
    }),

  getAllocations: protectedProcedure
    .input(z.object({ packId: z.number() }))
    .query(({ input }) => getPackAllocations(input.packId)),

  listAllocations: protectedProcedure.query(() => getAllPackAllocations()),

  listWasteLogs: protectedProcedure.query(() => getAllPortioningWasteLogs()),

  dailySummary: protectedProcedure
    .input(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }))
    .query(({ input }) => getDailyPortioningSummary(input.date)),

  recordWaste: protectedProcedure
    .input(z.object({ packId: z.number(), quantity: z.string(), unit: z.string().min(1), reason: z.string().optional(), recordedFor: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }))
    .mutation(async ({ input, ctx }) => {
      const pack = await getIngredientPackById(input.packId);
      if (!pack) throw new TRPCError({ code: "NOT_FOUND", message: "Ingredient pack not found" });
      if (!areCompatibleUnits(pack.unit, input.unit)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Waste must use a unit compatible with the ingredient pack." });
      }
      if (Number(input.quantity) <= 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Waste quantity must be greater than zero." });
      const wasteBaseAmount = toBaseAmount(input.quantity, input.unit);
      const remainingBaseAmount = toBaseAmount(pack.totalWeight, pack.unit);
      if (wasteBaseAmount > remainingBaseAmount + 0.000001) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `Waste exceeds the remaining ${pack.totalWeight} ${pack.unit} in this ingredient pack.` });
      }
      const remainingWeight = fromBaseAmount(Math.max(0, remainingBaseAmount - wasteBaseAmount), pack.unit);
      await recordPortioningWasteAndDeduct({
        packId: input.packId,
        quantity: input.quantity,
        unit: input.unit,
        normalizedAmount: wasteBaseAmount.toFixed(3),
        reason: input.reason,
        recordedFor: new Date(`${input.recordedFor}T00:00:00.000Z`),
        loggedById: ctx.user.id,
      } as any, pack.id, remainingWeight.toFixed(3), remainingWeight <= 0.000001 ? "depleted" : "in_use");
      return { success: true, remainingWeight: remainingWeight.toFixed(3), unit: pack.unit };
    }),

  createAllocation: protectedProcedure
    .input(
      z.object({
        packId: z.number(),
        menuItem: z.string().min(1),
        weightAllocated: z.string(),
        allocationUnit: z.string().min(1),
        servingCount: z.number().int().min(0),
        notes: z.string().optional(),
      })
    )
    .mutation(async ({ input }) => {
      const pack = await getIngredientPackById(input.packId);
      if (!pack) throw new TRPCError({ code: "NOT_FOUND", message: "Ingredient pack not found" });
      if (!areCompatibleUnits(pack.unit, input.allocationUnit)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `A ${pack.unit} pack can only be allocated in compatible ${pack.unit === "kg" || pack.unit === "g" ? "weight" : "volume"} units.` });
      }
      await createPackAllocation({
        ...input,
        normalizedAmount: toBaseAmount(input.weightAllocated, input.allocationUnit).toFixed(3),
      } as any);
      return { success: true };
    }),

  updateAllocation: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        menuItem: z.string().optional(),
        weightAllocated: z.string().optional(),
        allocationUnit: z.string().optional(),
        servingCount: z.number().int().optional(),
        notes: z.string().optional(),
      })
    )
    .mutation(async ({ input }) => {
      const { id, ...data } = input;
      const allocation = await getPackAllocationById(id);
      if (!allocation) throw new TRPCError({ code: "NOT_FOUND", message: "Allocation not found" });
      const pack = await getIngredientPackById(allocation.packId);
      if (!pack) throw new TRPCError({ code: "NOT_FOUND", message: "Ingredient pack not found" });
      const allocationUnit = input.allocationUnit ?? allocation.allocationUnit ?? pack.unit;
      if (!areCompatibleUnits(pack.unit, allocationUnit)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Allocation unit is not compatible with this pack" });
      }
      const amount = input.weightAllocated ?? allocation.weightAllocated;
      await updatePackAllocation(id, { ...data, allocationUnit, normalizedAmount: toBaseAmount(amount, allocationUnit).toFixed(3) } as any);
      return { success: true };
    }),

  deleteAllocation: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      await deletePackAllocation(input.id);
      return { success: true };
    }),
});
