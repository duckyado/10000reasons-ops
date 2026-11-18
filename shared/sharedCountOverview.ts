export type SharedCountFilter = "all" | "not_started" | "completed";

export type CountableInventoryItem = {
  id: number;
  name: string;
  category: string | null;
};

export type CountProgressEntry = {
  id: number;
  progressStatus?: "not_started" | "in_progress" | "completed" | string | null;
  startedByName?: string | null;
  completedByName?: string | null;
  updatedAt?: string | Date | null;
  contributors?: Array<{ name: string | null }>;
};

export type SharedCountOverviewEntry = CountableInventoryItem & {
  status: Exclude<SharedCountFilter, "all">;
  staffName: string | null;
  contributorNames: string[];
  updatedAt: string | Date | null;
};

export const SHARED_COUNT_FILTER_LABELS: Record<SharedCountFilter, string> = {
  all: "All items",
  not_started: "Not yet started",
  completed: "Done",
};

export function buildSharedCountOverview(
  items: CountableInventoryItem[],
  progressEntries: CountProgressEntry[],
  filter: SharedCountFilter,
): SharedCountOverviewEntry[] {
  const progressByItemId = new Map(progressEntries.map((entry) => [entry.id, entry]));

  return items
    .map((item) => {
      const progress = progressByItemId.get(item.id);
      const status: SharedCountOverviewEntry["status"] = progress?.progressStatus === "completed" ? "completed" : "not_started";
      return {
        ...item,
        status,
        staffName: status === "completed" ? progress?.completedByName ?? null : null,
        contributorNames: (progress?.contributors ?? []).map((contributor) => contributor.name).filter((name): name is string => Boolean(name)),
        updatedAt: status === "completed" ? progress?.updatedAt ?? null : null,
      };
    })
    .filter((entry) => filter === "all" || entry.status === filter);
}
