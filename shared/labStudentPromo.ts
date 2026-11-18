export type LabPromoSettingsInput = {
  promoStartDate: string | Date;
  promoEndDate: string | Date;
  discountAmount: string | number;
  minimumSlipAmount: string | number;
  validityDays: number;
};

export type LabPromoClaimInput = {
  slipNumber: string;
  studentInitials: string;
  slipDate: string;
  slipAmount: string | number;
  school: string;
  cafeReceiptNumber: string;
};

export const LAB_PROMO_DEFAULTS = {
  promoStartDate: "2026-09-26",
  promoEndDate: "2026-12-01",
  discountAmount: 25,
  minimumSlipAmount: 900,
  validityDays: 7,
} as const;

export function manilaDateKey(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(now);
}

export function dateKey(value: string | Date) {
  return typeof value === "string" ? value.slice(0, 10) : value.toISOString().slice(0, 10);
}

export function addDaysISO(value: string, days: number) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function normalizeSlipNumber(value: string) {
  return value.trim().toUpperCase().replace(/[\s-]+/g, "");
}

export function normalizeStudentInitials(value: string) {
  return value.trim().toUpperCase().replace(/\s+/g, "");
}

export function normalizeSchool(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

export function isValidIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function validatePromoSettings(input: LabPromoSettingsInput) {
  const promoStartDate = dateKey(input.promoStartDate);
  const promoEndDate = dateKey(input.promoEndDate);
  const discountAmount = Number(input.discountAmount);
  const minimumSlipAmount = Number(input.minimumSlipAmount);
  const validityDays = Number(input.validityDays);

  if (!isValidIsoDate(promoStartDate) || !isValidIsoDate(promoEndDate)) throw new Error("Enter valid promo start and end dates.");
  if (promoEndDate < promoStartDate) throw new Error("Promo end date must be on or after the promo start date.");
  if (!Number.isFinite(discountAmount) || discountAmount <= 0) throw new Error("Discount amount must be greater than ₱0.");
  if (!Number.isFinite(minimumSlipAmount) || minimumSlipAmount <= 0) throw new Error("Minimum slip amount must be greater than ₱0.");
  if (!Number.isInteger(validityDays) || validityDays < 1 || validityDays > 60) throw new Error("Slip validity must be a whole number from 1 to 60 days.");

  return { promoStartDate, promoEndDate, discountAmount, minimumSlipAmount, validityDays };
}

export function validatePromoClaim(
  input: LabPromoClaimInput,
  settings: LabPromoSettingsInput,
  options: { today?: string; enforcePromoWindow?: boolean; ignoreSlipAge?: boolean } = {}
) {
  const normalizedSettings = validatePromoSettings(settings);
  const today = options.today ?? manilaDateKey();
  const slipNumber = input.slipNumber.trim();
  const normalizedSlipNumber = normalizeSlipNumber(slipNumber);
  const studentInitials = normalizeStudentInitials(input.studentInitials);
  const school = normalizeSchool(input.school);
  const cafeReceiptNumber = input.cafeReceiptNumber.trim();
  const slipDate = input.slipDate;
  const slipAmount = Number(input.slipAmount);

  if (!normalizedSlipNumber) throw new Error("Enter a transaction slip #.");
  if (normalizedSlipNumber.length > 128) throw new Error("Transaction slip # is too long.");
  if (!studentInitials || studentInitials.length > 32) throw new Error("Enter the student's initials only.");
  if (!isValidIsoDate(slipDate)) throw new Error("Enter a valid slip date.");
  if (!Number.isFinite(slipAmount) || slipAmount < normalizedSettings.minimumSlipAmount) {
    throw new Error(`Slip amount must be at least ₱${normalizedSettings.minimumSlipAmount.toLocaleString("en-PH", { minimumFractionDigits: 2 })}.`);
  }
  if (!school || school.length > 255) throw new Error("Enter the student's school.");
  if (!cafeReceiptNumber || cafeReceiptNumber.length > 128) throw new Error("Enter the cafe order/receipt #.");
  if (slipDate > today) throw new Error("Slip date cannot be in the future.");

  if (!options.ignoreSlipAge) {
    const oldestEligibleDate = addDaysISO(today, -(normalizedSettings.validityDays - 1));
    if (slipDate < oldestEligibleDate) throw new Error(`Slip is older than ${normalizedSettings.validityDays} days. Not eligible.`);
  }

  if (options.enforcePromoWindow !== false) {
    if (today < normalizedSettings.promoStartDate) throw new Error(`Promo starts on ${normalizedSettings.promoStartDate}.`);
    if (today > normalizedSettings.promoEndDate) throw new Error(`Promo ended on ${normalizedSettings.promoEndDate}.`);
  }

  return {
    slipNumber,
    normalizedSlipNumber,
    studentInitials,
    slipDate,
    slipAmount: Number(slipAmount.toFixed(2)),
    school,
    cafeReceiptNumber,
  };
}

export function formatPeso(value: string | number) {
  return new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", minimumFractionDigits: 2 }).format(Number(value));
}

export function rangeStartOfWeek(today = manilaDateKey()) {
  const value = new Date(`${today}T12:00:00Z`);
  const daysSinceMonday = (value.getUTCDay() + 6) % 7;
  return addDaysISO(today, -daysSinceMonday);
}

export function rangeStartOfMonth(today = manilaDateKey()) {
  return `${today.slice(0, 7)}-01`;
}

export function promoIsActive(settings: LabPromoSettingsInput, today = manilaDateKey()) {
  const normalized = validatePromoSettings(settings);
  return today >= normalized.promoStartDate && today <= normalized.promoEndDate;
}

export function daysRemainingInPromo(settings: LabPromoSettingsInput, today = manilaDateKey()) {
  const normalized = validatePromoSettings(settings);
  if (today > normalized.promoEndDate) return -1;
  const target = today < normalized.promoStartDate ? normalized.promoStartDate : normalized.promoEndDate;
  return Math.ceil((new Date(`${target}T12:00:00Z`).getTime() - new Date(`${today}T12:00:00Z`).getTime()) / 86400000);
}

export function managerPromoAccess(role: string) {
  return role === "manager";
}

export function staffPromoAccess(role: string) {
  return role === "staff" || role === "head_chef" || role === "manager";
}

export function claimStatusLabel(status: string) {
  return status === "voided" ? "Voided" : "Active";
}

export function displayClaimTime(value: Date | string) {
  return new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export function promoClaimFilename(date = manilaDateKey()) {
  return `lab-student-promo-claims-${date}.xlsx`;
}

export function promoPolicySummary(settings: LabPromoSettingsInput) {
  const normalized = validatePromoSettings(settings);
  return `₱${normalized.discountAmount.toFixed(2)} off any food item with a Vitalab Davao transaction slip of at least ₱${normalized.minimumSlipAmount.toFixed(2)} issued within ${normalized.validityDays} days.`;
}

export function promoClaimFields() {
  return ["Transaction slip #", "Student initials", "Slip date", "Slip amount", "School", "Cafe order/receipt #"] as const;
}

export function promoPrivacyExclusions() {
  return ["full name", "age", "birthday", "laboratory tests"] as const;
}

export function promoInitialSettings() {
  return { ...LAB_PROMO_DEFAULTS };
}

export function promoSettingsSeed() {
  return {
    id: 1,
    promoStartDate: LAB_PROMO_DEFAULTS.promoStartDate,
    promoEndDate: LAB_PROMO_DEFAULTS.promoEndDate,
    discountAmount: String(LAB_PROMO_DEFAULTS.discountAmount),
    minimumSlipAmount: String(LAB_PROMO_DEFAULTS.minimumSlipAmount),
    validityDays: LAB_PROMO_DEFAULTS.validityDays,
  };
}
