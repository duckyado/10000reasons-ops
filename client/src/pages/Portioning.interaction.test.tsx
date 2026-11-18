// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React, { type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invalidatePacks = vi.fn();
const invalidateAllocations = vi.fn();
const invalidateWaste = vi.fn();
const invalidateDaily = vi.fn();

const mockPack = {
  id: 7,
  ingredientName: "Ground Beef",
  totalWeight: "2.000",
  unit: "kg",
  purchaseCost: "400.00",
  purchaseDate: null,
  status: "in_use" as const,
  notes: null,
  loggedById: 1,
  createdAt: new Date("2026-08-22T00:00:00.000Z"),
};

vi.mock("@/components/AppLayout", () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      portioning: {
        listPacks: { invalidate: invalidatePacks },
        listAllocations: { invalidate: invalidateAllocations },
        listWasteLogs: { invalidate: invalidateWaste },
        dailySummary: { invalidate: invalidateDaily },
      },
    }),
    portioning: {
      listPacks: { useQuery: () => ({ data: [mockPack], isLoading: false }) },
      listAllocations: { useQuery: () => ({ data: [] }) },
      listWasteLogs: { useQuery: () => ({ data: [] }) },
      dailySummary: { useQuery: () => ({ data: { allocations: [], wasteLogs: [] } }) },
      createPack: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      updatePack: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      deletePack: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      createAllocation: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      updateAllocation: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      deleteAllocation: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      recordWaste: { useMutation: (options: { onSuccess?: () => void }) => ({ mutate: () => options.onSuccess?.(), isPending: false }) },
    },
  },
}));

import Portioning from "./Portioning";

describe("Portioning workflow interactions", () => {
  afterEach(() => cleanup());

  beforeEach(() => {
    invalidatePacks.mockClear();
    invalidateAllocations.mockClear();
    invalidateWaste.mockClear();
    invalidateDaily.mockClear();
  });

  it("switches between Daily Work, Insights, and History without mixing their primary content", () => {
    render(<Portioning />);
    expect(screen.getByText("Active packs")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Insights/ }));
    expect(screen.getByText("Daily snapshot")).toBeTruthy();
    expect(screen.getByText("Wastage by Ingredient")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /History/ }));
    expect(screen.getByText("Portioning Activity Log")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Daily Work/ }));
    expect(screen.getByText("Active packs")).toBeTruthy();
  });

  it("refreshes the active pack list after waste is successfully recorded", () => {
    render(<Portioning />);
    fireEvent.click(screen.getByText("Ground Beef"));
    fireEvent.click(screen.getByRole("button", { name: "Record Waste" }));

    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "0.2" } });
    const recordButtons = screen.getAllByRole("button", { name: "Record Waste" });
    fireEvent.click(recordButtons[recordButtons.length - 1]);

    expect(invalidateWaste).toHaveBeenCalledTimes(1);
    expect(invalidateDaily).toHaveBeenCalledTimes(1);
    expect(invalidatePacks).toHaveBeenCalledTimes(1);
  });
});
