// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import React, { type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Item = {
  id: number; name: string; count3f: string; count5f: string; quantity: string;
  unit: string; category: string | null; expiryDate: string | null;
  lowStockThreshold: string | null; notes: string | null; createdAt: Date;
};
type Snapshot = { id: number; items: Item[] };
type MutationOptions<T> = {
  onSuccess: (result: T) => void;
  onError: (error: { message: string; data?: { code: string } }) => void;
  retry?: boolean;
};

const mocks = vi.hoisted(() => ({
  resetMutate: vi.fn(),
  backupMutate: vi.fn(),
  randomUUID: vi.fn(),
  downloadCsv: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  invalidate: { list: vi.fn(), audit: vi.fn(), session: vi.fn(), snapshot: vi.fn() },
  resetOptions: undefined as MutationOptions<{ count: number; snapshotId: number; alreadyCompleted?: boolean }> | undefined,
  backupOptions: undefined as MutationOptions<Snapshot> | undefined,
  state: {
    role: "manager",
    items: [] as Item[],
    isLoading: false,
    error: null as Error | null,
    locked: false,
    resetPending: false,
    backupPending: false,
    latestSnapshot: null as { id: number; itemCount: number } | null,
  },
  snapshotQuery: vi.fn(),
}));

vi.mock("@/components/AppLayout", () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: 1, name: "Test user", role: mocks.state.role } }),
}));
vi.mock("sonner", () => ({ toast: mocks.toast }));
vi.mock("@/lib/downloadCsv", () => ({ downloadCsv: mocks.downloadCsv }));
vi.mock("@/lib/trpc", () => {
  const idleMutation = () => ({ mutate: vi.fn(), isPending: false });
  return {
    trpc: {
      useUtils: () => ({
        inventory: {
          list: { invalidate: mocks.invalidate.list },
          getCountHistory: { invalidate: vi.fn() },
          getCurrentCountSession: { invalidate: mocks.invalidate.session },
          getReconciliationLock: { invalidate: vi.fn() },
          getLatestResetSnapshot: { invalidate: mocks.invalidate.snapshot },
        },
        audit: { list: { invalidate: mocks.invalidate.audit } },
      }),
      inventory: {
        list: { useQuery: () => ({ data: mocks.state.items, isLoading: mocks.state.isLoading, error: mocks.state.error, refetch: vi.fn() }) },
        getCountHistory: { useQuery: () => ({ data: [] }) },
        getCurrentCountSession: { useQuery: () => ({ data: undefined, isLoading: false }) },
        getReconciliationLock: { useQuery: () => ({ data: { isLocked: mocks.state.locked, canUnlock: false } }) },
        getLatestResetSnapshot: { useQuery: mocks.snapshotQuery },
        resetAllCounts: {
          useMutation: (options: MutationOptions<{ count: number; snapshotId: number; alreadyCompleted?: boolean }>) => {
            mocks.resetOptions = options;
            return { mutate: mocks.resetMutate, isPending: mocks.state.resetPending };
          },
        },
        downloadResetSnapshot: {
          useMutation: (options: MutationOptions<Snapshot>) => {
            mocks.backupOptions = options;
            return { mutate: mocks.backupMutate, isPending: mocks.state.backupPending };
          },
        },
        deleteWithAudit: { useMutation: idleMutation },
        setReconciliationLock: { useMutation: idleMutation },
        quickCountSave: { useMutation: idleMutation },
        startCountSession: { useMutation: idleMutation },
        completeCountSession: { useMutation: idleMutation },
        completeCountItem: { useMutation: idleMutation },
        bulkImport: { useMutation: idleMutation },
      },
      reconcile: { saveSession: { useMutation: idleMutation } },
    },
  };
});

import { InventoryWorkspace } from "./Inventory";

const makeItem = (overrides: Partial<Item> = {}): Item => ({
  id: 1, name: "Current inventory milk", count3f: "2.000", count5f: "3.000", quantity: "5.000",
  unit: "kg", category: "Barista", expiryDate: null, lowStockThreshold: "0", notes: null,
  createdAt: new Date("2026-01-01T00:00:00Z"), ...overrides,
});
const requestId = "70ed68fe-a716-45f1-b92b-40f723be95e6";

function openReset() {
  fireEvent.click(screen.getByRole("button", { name: "Reset to 0" }));
  return screen.getByRole("dialog", { name: "Reset all inventory counts to 0?" });
}
function confirmReset() {
  fireEvent.click(within(openReset()).getByRole("button", { name: "Save backup & reset" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  Object.assign(mocks.state, {
    role: "manager", items: [makeItem()], isLoading: false, error: null, locked: false,
    resetPending: false, backupPending: false, latestSnapshot: null,
  });
  mocks.resetOptions = undefined;
  mocks.backupOptions = undefined;
  mocks.snapshotQuery.mockImplementation(() => ({ data: mocks.state.latestSnapshot }));
  mocks.randomUUID.mockReturnValue(requestId);
  vi.stubGlobal("crypto", { randomUUID: mocks.randomUUID });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("inventory reset confirmation and safety", () => {
  it("opens an explicit confirmation without mutating or downloading, and Cancel leaves counts alone", () => {
    render(<InventoryWorkspace />);
    const dialog = openReset();
    expect(within(dialog).getByText(/save a backup of all 1 items before clearing 3F, 5F, and Total counts/)).toBeTruthy();
    expect(within(dialog).getByText(/previous count history, staff attribution, and reconciliation records will remain/)).toBeTruthy();
    expect(mocks.resetMutate).not.toHaveBeenCalled();
    expect(crypto.randomUUID).not.toHaveBeenCalled();
    expect(mocks.downloadCsv).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocks.resetMutate).not.toHaveBeenCalled();
    expect(mocks.backupMutate).not.toHaveBeenCalled();
  });

  it("resets only after confirmation and does not download a CSV before or after success", () => {
    render(<InventoryWorkspace />);
    confirmReset();
    expect(mocks.resetMutate).toHaveBeenCalledOnce();
    expect(mocks.resetMutate).toHaveBeenCalledWith({ requestId });
    expect(mocks.resetOptions?.retry).toBe(false);
    expect(mocks.downloadCsv).not.toHaveBeenCalled();
    expect(mocks.backupMutate).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("inventory-reset-pending-1")).toBe(requestId);

    act(() => mocks.resetOptions!.onSuccess({ count: 1, snapshotId: 42 }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sessionStorage.getItem("inventory-reset-pending-1")).toBeNull();
    expect(mocks.downloadCsv).not.toHaveBeenCalled();
    expect(mocks.backupMutate).not.toHaveBeenCalled();
    expect(mocks.invalidate.list).toHaveBeenCalledOnce();
    expect(mocks.invalidate.audit).toHaveBeenCalledOnce();
    expect(mocks.invalidate.session).toHaveBeenCalledOnce();
    expect(mocks.invalidate.snapshot).toHaveBeenCalledOnce();
    expect(mocks.toast.success).toHaveBeenCalledWith(expect.stringContaining("pre-reset backup and count history are saved"));
  });

  it("shows an interrupted-connection warning in the dialog and retries with exactly the same request ID", () => {
    render(<InventoryWorkspace />);
    confirmReset();
    act(() => mocks.resetOptions!.onError({ message: "Failed to fetch" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("alert").textContent).toContain("The reset may have completed");
    expect(within(dialog).getByRole("alert").textContent).toContain("Retry safely with the same request");
    fireEvent.click(within(dialog).getByRole("button", { name: "Retry reset safely" }));
    expect(mocks.resetMutate.mock.calls).toEqual([[{ requestId }], [{ requestId }]]);
    expect(crypto.randomUUID).toHaveBeenCalledOnce();
    expect(mocks.downloadCsv).not.toHaveBeenCalled();
    expect(mocks.invalidate.snapshot).toHaveBeenCalledOnce();
  });

  it("retains the uncertain reset's request ID even if its dialog is dismissed and reopened", () => {
    render(<InventoryWorkspace />);
    confirmReset();
    act(() => mocks.resetOptions!.onError({ message: "Connection lost" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    fireEvent.click(within(openReset()).getByRole("button", { name: "Retry reset safely" }));
    expect(mocks.resetMutate.mock.calls).toEqual([[{ requestId }], [{ requestId }]]);
    expect(crypto.randomUUID).toHaveBeenCalledOnce();
  });

  it("reuses the persisted request after an interrupted reset is unmounted and remounted", () => {
    const first = render(<InventoryWorkspace />);
    confirmReset();
    act(() => mocks.resetOptions!.onError({ message: "Connection lost before response" }));
    expect(sessionStorage.getItem("inventory-reset-pending-1")).toBe(requestId);
    first.unmount();

    render(<InventoryWorkspace />);
    confirmReset();
    expect(mocks.resetMutate.mock.calls).toEqual([[{ requestId }], [{ requestId }]]);
    expect(mocks.randomUUID).toHaveBeenCalledOnce();
    act(() => mocks.resetOptions!.onSuccess({ count: 1, snapshotId: 42, alreadyCompleted: true }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sessionStorage.getItem("inventory-reset-pending-1")).toBeNull();
    expect(mocks.toast.success).toHaveBeenCalledWith(expect.stringContaining("It was not repeated; newer counts were left unchanged"));
    expect(mocks.downloadCsv).not.toHaveBeenCalled();
  });

  it("shows a server rejection in the dialog instead of closing it or claiming success", () => {
    render(<InventoryWorkspace />);
    confirmReset();
    act(() => mocks.resetOptions!.onError({ message: "Inventory is locked; unlock before resetting.", data: { code: "FORBIDDEN" } }));
    expect(within(screen.getByRole("dialog")).getByRole("alert").textContent).toBe("Inventory is locked; unlock before resetting.");
    expect(mocks.toast.success).not.toHaveBeenCalled();
    expect(mocks.downloadCsv).not.toHaveBeenCalled();
  });

  it("blocks duplicate confirmation, cancellation, and backup download while reset is pending", () => {
    mocks.state.latestSnapshot = { id: 42, itemCount: 1 };
    const { rerender } = render(<InventoryWorkspace />);
    confirmReset();
    mocks.state.resetPending = true;
    rerender(<InventoryWorkspace />);
    const dialog = screen.getByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: "Saving backup and resetting..." }) as HTMLButtonElement;
    const cancel = within(dialog).getByRole("button", { name: "Cancel" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    expect(cancel.disabled).toBe(true);
    const backup = screen.getByRole("button", { name: "Download reset backup", hidden: true }) as HTMLButtonElement;
    expect(backup.disabled).toBe(true);
    fireEvent.click(confirm);
    fireEvent.click(cancel);
    expect(mocks.resetMutate).toHaveBeenCalledOnce();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it.each(["staff", "admin"])("does not expose reset or reset-backup controls to a %s user", (role) => {
    mocks.state.role = role;
    mocks.state.latestSnapshot = { id: 42, itemCount: 1 };
    render(<InventoryWorkspace />);
    expect(screen.queryByRole("button", { name: "Reset to 0" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Download reset backup" })).toBeNull();
    expect(mocks.snapshotQuery).toHaveBeenCalledWith(undefined, { enabled: false });
    expect(mocks.resetMutate).not.toHaveBeenCalled();
  });

  it.each(["locked", "loading", "load error"])("disables reset when inventory is %s", (condition) => {
    mocks.state.locked = condition === "locked";
    mocks.state.isLoading = condition === "loading";
    mocks.state.error = condition === "load error" ? new Error("Inventory service unavailable") : null;
    render(<InventoryWorkspace />);
    const reset = screen.getByRole("button", { name: "Reset to 0" }) as HTMLButtonElement;
    expect(reset.disabled).toBe(true);
    fireEvent.click(reset);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mocks.resetMutate).not.toHaveBeenCalled();
    if (condition === "load error") {
      expect(screen.getByRole("alert").textContent).toContain("Reset is paused until the list is available");
      expect(screen.getByRole("alert").textContent).toContain("Inventory service unavailable");
    }
  });

  it.each(["locked", "load error"])("blocks confirmation if inventory becomes %s after opening the dialog", (condition) => {
    const { rerender } = render(<InventoryWorkspace />);
    openReset();
    mocks.state.locked = condition === "locked";
    mocks.state.error = condition === "load error" ? new Error("List refresh failed") : null;
    rerender(<InventoryWorkspace />);
    const confirm = within(screen.getByRole("dialog")).getByRole("button", { name: "Save backup & reset" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.click(confirm);
    expect(mocks.resetMutate).not.toHaveBeenCalled();
  });
});

describe("optional saved reset backup download", () => {
  it("is absent without a saved snapshot and queries metadata only for a manager", () => {
    render(<InventoryWorkspace />);
    expect(screen.queryByRole("button", { name: "Download reset backup" })).toBeNull();
    expect(mocks.snapshotQuery).toHaveBeenCalledWith(undefined, { enabled: true });
  });

  it("requires a separate tap and exports the original snapshot rows, not current filtered or zeroed inventory", () => {
    mocks.state.latestSnapshot = { id: 42, itemCount: 2 };
    mocks.state.items = [makeItem({ count3f: "0", count5f: "0", quantity: "0" })];
    const savedItems = [
      makeItem({ name: 'Original "Milk", saved', count3f: "7.250", count5f: "2.750", quantity: "10.000", notes: 'Keep "cold"' }),
      makeItem({ id: 2, name: "Saved deleted item", count3f: "4.000", count5f: "6.000", quantity: "10.000", unit: "pcs", category: null, lowStockThreshold: null }),
    ];
    render(<InventoryWorkspace />);
    fireEvent.change(screen.getByPlaceholderText("Search items..."), { target: { value: "Nothing matches" } });
    expect(screen.getByText("No items found.")).toBeTruthy();
    expect(mocks.downloadCsv).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Download reset backup" }));
    expect(mocks.backupMutate).toHaveBeenCalledOnce();
    expect(mocks.backupMutate).toHaveBeenCalledWith({ id: 42 });
    expect(mocks.resetMutate).not.toHaveBeenCalled();
    expect(mocks.downloadCsv).not.toHaveBeenCalled();
    act(() => mocks.backupOptions!.onSuccess({ id: 42, items: savedItems }));
    expect(mocks.downloadCsv).toHaveBeenCalledOnce();
    expect(mocks.downloadCsv).toHaveBeenCalledWith([
      ["Name", "3F Count", "5F Count", "Total", "Unit", "Category", "Expiry Date", "Low Stock Threshold", "Notes"],
      ['Original "Milk", saved', "7.250", "2.750", "10.000", "kg", "Barista", "", "0", 'Keep "cold"'],
      ["Saved deleted item", "4.000", "6.000", "10.000", "pcs", "", "", "", ""],
    ], "inventory_before_reset_42.csv");
  });

  it("reports a download failure without retrying the reset or losing the backup control", () => {
    mocks.state.latestSnapshot = { id: 42, itemCount: 1 };
    render(<InventoryWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Download reset backup" }));
    act(() => mocks.backupOptions!.onError({ message: "Network unavailable" }));
    expect(mocks.toast.error).toHaveBeenCalledWith("Backup download failed: Network unavailable. Your saved backup is still available.");
    expect(screen.getByRole("button", { name: "Download reset backup" })).toBeTruthy();
    expect(mocks.resetMutate).not.toHaveBeenCalled();
    expect(mocks.downloadCsv).not.toHaveBeenCalled();
  });
});
