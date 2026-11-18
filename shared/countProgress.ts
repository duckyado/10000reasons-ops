export type CountProgressStatus = "not_started" | "in_progress" | "completed";

export type CountSessionInventoryItem = {
  id: number;
  name: string;
  category: string | null;
  unit: string;
};

export type CountSessionProgressEntry = {
  inventoryItemId: number;
  status: CountProgressStatus;
  startedAt: Date | null;
  startedById: number | null;
  startedByName: string | null;
  completedAt: Date | null;
  completedById: number | null;
  completedByName: string | null;
  updatedAt: Date | null;
  contributors?: Array<{
    userId: number;
    name: string | null;
    contributedAt: Date | null;
  }>;
};

export function summarizeCountSessionProgress(items: CountSessionInventoryItem[], entries: CountSessionProgressEntry[]) {
  const progressMap = new Map(entries.map((entry) => [entry.inventoryItemId, entry]));
  const progressItems = items.map((item) => {
    const entry = progressMap.get(item.id);
    return {
      ...item,
      progressStatus: entry?.status ?? "not_started" as CountProgressStatus,
      startedAt: entry?.startedAt ?? null,
      startedById: entry?.startedById ?? null,
      startedByName: entry?.startedByName ?? null,
      completedAt: entry?.completedAt ?? null,
      completedById: entry?.completedById ?? null,
      completedByName: entry?.completedByName ?? null,
      updatedAt: entry?.updatedAt ?? null,
      contributors: entry?.contributors ?? [],
    };
  });
  const completedCount = progressItems.filter((item) => item.progressStatus === "completed").length;
  const inProgressCount = progressItems.filter((item) => item.progressStatus === "in_progress").length;
  const notStartedCount = progressItems.filter((item) => item.progressStatus === "not_started").length;
  return {
    items: progressItems,
    completedCount,
    inProgressCount,
    notStartedCount,
    outstandingCount: notStartedCount + inProgressCount,
  };
}
