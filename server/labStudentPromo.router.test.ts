import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
import type { User } from "../drizzle/schema";
import { manilaDateKey } from "../shared/labStudentPromo";

const fixtures = vi.hoisted(() => ({
  settings: {
    id: 1,
    promoStartDate: new Date("2020-01-01T00:00:00.000Z"),
    promoEndDate: new Date("2030-12-31T00:00:00.000Z"),
    discountAmount: "25.00",
    minimumSlipAmount: "900.00",
    validityDays: 7,
    updatedById: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
}));

vi.mock("./db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./db")>();
  return {
    ...actual,
    getLabStudentPromoSettings: vi.fn().mockResolvedValue(fixtures.settings),
    getLabStudentPromoClaimByNormalizedSlip: vi.fn().mockResolvedValue(undefined),
    createLabStudentPromoClaim: vi.fn().mockResolvedValue(7),
    getLabStudentPromoSchoolSuggestions: vi.fn().mockResolvedValue(["Ateneo de Davao"]),
    getLabStudentPromoClaims: vi.fn().mockResolvedValue([]),
    getLabStudentPromoDashboard: vi.fn().mockResolvedValue({ summary: {}, bySchool: [], byStaff: [] }),
    getLabStudentPromoClaimAuditEvents: vi.fn().mockResolvedValue([]),
    updateLabStudentPromoClaim: vi.fn().mockResolvedValue(undefined),
    voidLabStudentPromoClaim: vi.fn().mockResolvedValue(undefined),
    updateLabStudentPromoSettings: vi.fn().mockResolvedValue(fixtures.settings),
    writeAuditLog: vi.fn().mockResolvedValue(undefined),
  };
});

import { appRouter } from "./routers";
import {
  createLabStudentPromoClaim,
  getLabStudentPromoClaimByNormalizedSlip,
  getLabStudentPromoClaims,
  updateLabStudentPromoSettings,
} from "./db";

function makeCtx(role: "staff" | "head_chef" | "manager"): TrpcContext {
  const user: User = {
    id: 1,
    openId: "promo-test-user",
    name: "Promo Test User",
    email: "promo@example.com",
    loginMethod: "manus",
    role,
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  };
  return { user, req: { protocol: "https", headers: {} } as TrpcContext["req"], res: { clearCookie: vi.fn() } as unknown as TrpcContext["res"] };
}

const claim = {
  slipNumber: "VA-123 45",
  studentInitials: "J.M.D.C.",
  slipDate: manilaDateKey(),
  slipAmount: 900,
  school: "Ateneo de Davao",
  cafeReceiptNumber: "OR-100",
};

describe("Lab Student Promo router", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getLabStudentPromoClaimByNormalizedSlip).mockResolvedValue(undefined);
    vi.mocked(getLabStudentPromoClaims).mockResolvedValue([]);
  });

  it("allows counter staff to check and save an eligible claim tied to their account", async () => {
    const staff = appRouter.createCaller(makeCtx("staff"));
    await expect(staff.labStudentPromo.checkSlip({ slipNumber: "VA 123-45" })).resolves.toEqual({ claimed: false, claim: null });
    await expect(staff.labStudentPromo.createClaim(claim)).resolves.toMatchObject({ success: true, id: 7 });
    expect(createLabStudentPromoClaim).toHaveBeenCalledWith(expect.objectContaining({ normalizedSlipNumber: "VA12345", claimedById: 1, discountAmount: 25 }));
  });

  it("rejects an already-claimed slip before creating a duplicate record", async () => {
    vi.mocked(getLabStudentPromoClaimByNormalizedSlip).mockResolvedValueOnce({ id: 9, status: "active" } as any);
    const staff = appRouter.createCaller(makeCtx("staff"));
    await expect(staff.labStudentPromo.createClaim(claim)).rejects.toThrow("already been claimed");
    expect(createLabStudentPromoClaim).not.toHaveBeenCalled();
  });

  it("returns a counter-friendly required-field message instead of a generic schema error", async () => {
    const staff = appRouter.createCaller(makeCtx("staff"));
    await expect(staff.labStudentPromo.createClaim({ ...claim, studentInitials: "" })).rejects.toThrow("student's initials");
    expect(createLabStudentPromoClaim).not.toHaveBeenCalled();
  });

  it("keeps reporting and settings Manager-only", async () => {
    const staff = appRouter.createCaller(makeCtx("staff"));
    await expect(staff.labStudentPromo.listClaims({})).rejects.toThrow("Only Manager");
    await expect(staff.labStudentPromo.updateSettings({ promoStartDate: "2026-09-26", promoEndDate: "2026-12-01", discountAmount: 25, minimumSlipAmount: 900, validityDays: 7 })).rejects.toThrow("Only Manager");

    const manager = appRouter.createCaller(makeCtx("manager"));
    await expect(manager.labStudentPromo.listClaims({})).resolves.toEqual([]);
    await expect(manager.labStudentPromo.updateSettings({ promoStartDate: "2026-09-26", promoEndDate: "2026-12-01", discountAmount: 30, minimumSlipAmount: 1200, validityDays: 5 })).resolves.toMatchObject({ id: 1 });
    expect(updateLabStudentPromoSettings).toHaveBeenCalledWith(expect.objectContaining({ updatedById: 1, discountAmount: 30, minimumSlipAmount: 1200, validityDays: 5 }));
  });
});
