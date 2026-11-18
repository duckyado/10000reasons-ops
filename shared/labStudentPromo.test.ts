import { describe, expect, it } from "vitest";
import { normalizeSlipNumber, validatePromoClaim, validatePromoSettings } from "./labStudentPromo";

const settings = {
  promoStartDate: "2026-09-26",
  promoEndDate: "2026-12-01",
  discountAmount: 25,
  minimumSlipAmount: 900,
  validityDays: 7,
};

const eligibleClaim = {
  slipNumber: " VA - 123 45 ",
  studentInitials: " j. m. d. c. ",
  slipDate: "2026-10-10",
  slipAmount: 900,
  school: "  Ateneo   de Davao  ",
  cafeReceiptNumber: "OR-100",
};

describe("Lab Student Promo rules", () => {
  it("normalizes slip numbers by case, spaces, and hyphens", () => {
    expect(normalizeSlipNumber(" va - 123 45 ")).toBe("VA12345");
    expect(normalizeSlipNumber("VA12345")).toBe("VA12345");
  });

  it("accepts an eligible slip and normalizes non-sensitive display fields", () => {
    expect(validatePromoClaim(eligibleClaim, settings, { today: "2026-10-10" })).toMatchObject({
      normalizedSlipNumber: "VA12345",
      studentInitials: "J.M.D.C.",
      school: "Ateneo de Davao",
      slipAmount: 900,
    });
  });

  it("blocks old, future, and below-minimum slips with clear validation", () => {
    expect(() => validatePromoClaim({ ...eligibleClaim, slipDate: "2026-10-03" }, settings, { today: "2026-10-10" })).toThrow("older than 7 days");
    expect(() => validatePromoClaim({ ...eligibleClaim, slipDate: "2026-10-11" }, settings, { today: "2026-10-10" })).toThrow("future");
    expect(() => validatePromoClaim({ ...eligibleClaim, slipAmount: 899.99 }, settings, { today: "2026-10-10" })).toThrow("at least");
    expect(() => validatePromoClaim({ ...eligibleClaim, studentInitials: "   " }, settings, { today: "2026-10-10" })).toThrow("student's initials");
  });

  it("blocks claims outside the editable promo period and invalid settings", () => {
    expect(() => validatePromoClaim({ ...eligibleClaim, slipDate: "2026-12-02" }, settings, { today: "2026-12-02" })).toThrow("Promo ended");
    expect(() => validatePromoSettings({ ...settings, promoEndDate: "2026-09-25" })).toThrow("end date");
  });
});
