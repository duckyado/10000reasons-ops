export function isVisibleInCountCategory(category: string | null, filter: string) {
  if (filter === "all") return true;
  if (category === filter) return true;
  return category === "Both" && (filter === "Kitchen" || filter === "Barista");
}
