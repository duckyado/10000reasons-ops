// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React, { type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { saveSessionMutate, jsonToSheet, bookNew, bookAppendSheet, writeFile, inventoryItems } = vi.hoisted(() => ({
  saveSessionMutate: vi.fn(),
  jsonToSheet: vi.fn((rows: unknown[]) => rows),
  bookNew: vi.fn(() => ({})),
  bookAppendSheet: vi.fn(),
  writeFile: vi.fn(),
  inventoryItems: [
    { id: 1, name: "Milk", quantity: "4.000", unit: "kg", category: "Barista", expiryDate: null, lowStockThreshold: "0", notes: null, count3f: "0", count5f: "0", createdAt: new Date() },
    { id: 2, name: "Coffee", quantity: "5.000", unit: "kg", category: "Barista", expiryDate: null, lowStockThreshold: "0", notes: null, count3f: "0", count5f: "0", createdAt: new Date() },
    { id: 3, name: "Cream", quantity: "2.000", unit: "kg", category: "Kitchen", expiryDate: null, lowStockThreshold: "0", notes: null, count3f: "0", count5f: "0", createdAt: new Date() },
    { id: 4, name: "Cream", quantity: "1.000", unit: "kg", category: "Barista", expiryDate: null, lowStockThreshold: "0", notes: null, count3f: "0", count5f: "0", createdAt: new Date() },
    { id: 5, name: "Sugar", quantity: "3.000", unit: "kg", category: "Kitchen", expiryDate: null, lowStockThreshold: "0", notes: null, count3f: "0", count5f: "0", createdAt: new Date() },
  ],
}));

const reconcileRows = [
  { itemName: "Milk", utakQty: "4.000", utakUnit: "kg", siteQty: "4.000", siteUnit: "kg", qtyDiff: "0.000", pctDiff: "0.0%", status: "match", matchNote: "Matched" },
  { itemName: "Coffee", utakQty: "4.000", utakUnit: "kg", siteQty: "5.000", siteUnit: "kg", qtyDiff: "1.000", pctDiff: "25.0%", status: "discrepancy", matchNote: "Difference found" },
  { itemName: "Cream", utakQty: "3.000", utakUnit: "kg", siteQty: null, siteUnit: null, qtyDiff: null, pctDiff: null, status: "needs_review", matchNote: "Duplicate item names" },
  { itemName: "Vanilla", utakQty: "2.000", utakUnit: "kg", siteQty: null, siteUnit: null, qtyDiff: null, pctDiff: null, status: "missing_site", matchNote: "Not in site" },
  { itemName: "Sugar", utakQty: null, utakUnit: null, siteQty: "3.000", siteUnit: "kg", qtyDiff: null, pctDiff: null, status: "missing_utak", matchNote: "Not in Utak" },
] as const;

vi.mock("@/components/AppLayout", () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: 1, role: "manager", name: "Manager" } }),
}));

vi.mock("xlsx", () => ({
  utils: { json_to_sheet: jsonToSheet, book_new: bookNew, book_append_sheet: bookAppendSheet },
  writeFile,
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      inventory: {
        list: { invalidate: vi.fn() }, getCountHistory: { invalidate: vi.fn() }, getCurrentCountSession: { invalidate: vi.fn() }, getReconciliationLock: { invalidate: vi.fn() },
        getLatestResetSnapshot: { invalidate: vi.fn() },
      },
      audit: { list: { invalidate: vi.fn() }, },
    }),
    inventory: {
      list: { useQuery: () => ({ data: inventoryItems, isLoading: false }) },
      getCountHistory: { useQuery: () => ({ data: [] }) },
      getCurrentCountSession: { useQuery: () => ({ data: undefined, isLoading: false }) },
      getReconciliationLock: { useQuery: () => ({ data: { isLocked: false, canUnlock: false } }) },
      getLatestResetSnapshot: { useQuery: () => ({ data: null }) },
      downloadResetSnapshot: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      deleteWithAudit: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      setReconciliationLock: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      quickCountSave: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      startCountSession: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      completeCountSession: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      completeCountItem: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      resetAllCounts: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      bulkImport: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
    },
    reconcile: { saveSession: { useMutation: () => ({ mutate: saveSessionMutate, isPending: false }) } },
  },
}));

import { InventoryWorkspace } from "./Inventory";

describe("Utak reconciliation filter interactions", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    saveSessionMutate.mockClear();
    jsonToSheet.mockClear();
    bookNew.mockClear();
    bookAppendSheet.mockClear();
    writeFile.mockClear();
  });

  it("filters displayed reconciliation rows while preserving all rows for save and Excel export", async () => {
    render(<InventoryWorkspace initialReconcileRows={[...reconcileRows]} initialActiveTab="reconcile" />);
    await waitFor(() => expect(screen.getByText(/Showing 5 of 5 rows\./)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Discrepancy/ }));

    await waitFor(() => expect(screen.getByText(/Showing 1 of 5 rows\./)).toBeTruthy());
    expect(screen.getByText("Coffee")).toBeTruthy();
    expect(screen.queryByText("Vanilla")).toBeNull();
    expect(screen.queryByText("Sugar")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Save Session" }));
    expect(saveSessionMutate).toHaveBeenCalledWith(expect.objectContaining({ rows: expect.arrayContaining([
      expect.objectContaining({ itemName: "Milk" }),
      expect.objectContaining({ itemName: "Coffee" }),
      expect.objectContaining({ itemName: "Vanilla" }),
      expect.objectContaining({ itemName: "Sugar" }),
    ]) }));
    expect(saveSessionMutate.mock.calls[0][0].rows).toHaveLength(5);

    fireEvent.click(screen.getByRole("button", { name: "Download Excel" }));
    const exportedRowCount = jsonToSheet.mock.calls.reduce((total, [rows]) => total + (rows as unknown[]).length, 0);
    expect(exportedRowCount).toBe(5);
    expect(writeFile).toHaveBeenCalledTimes(1);
  });
});
