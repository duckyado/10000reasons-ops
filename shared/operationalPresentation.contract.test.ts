import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("operational presentation contracts", () => {
  it("removes the Shared Count Overview panel while preserving Quick Count, Encoded By, and count-session controls", () => {
    const inventory = source("client/src/pages/Inventory.tsx");
    expect(inventory).not.toContain("Shared Count Overview");
    expect(inventory).not.toContain("Open Shared Count");
    expect(inventory).toContain('<TabsTrigger value="quickcount"');
    expect(inventory).toContain("Quick Count");
    expect(inventory).toContain('<TabsContent value="quickcount"');
    expect(inventory).toContain('<TabsTrigger value="encodedby"');
    expect(inventory).toContain("Encoded By");
    expect(inventory).toContain('<TabsContent value="encodedby"');
    expect(inventory).toContain("getCurrentCountSession.useQuery");
    expect(inventory).toContain("startCountSession.useMutation");
    expect(inventory).toContain("completeCountSession.useMutation");
    expect(inventory).toContain("completeCountItem.useMutation");
    expect(inventory).toContain("onClick={handleStartSession}");
    expect(inventory).toContain("Start Count");
    expect(inventory).toContain("Complete Count");
    expect(inventory).toContain("onClick={handleQuickSave}");
    expect(inventory).toContain("Save draft");
    expect(inventory).toContain("onClick={() => handleMarkDone(item)}");
    expect(inventory).toContain("Not yet started");
    expect(inventory).toContain("Done");
    expect(inventory).toContain("Mark Done");
  });

  it("keeps Portioning organized into task-focused Daily Work, Insights, and History sections", () => {
    const portioning = source("client/src/pages/Portioning.tsx");
    expect(portioning).toContain('useState<"work" | "insights" | "history">("work")');
    expect(portioning).toContain("Daily Work");
    expect(portioning).toContain("Insights");
    expect(portioning).toContain("History");
    expect(portioning).toContain('activeSection === "work"');
    expect(portioning).toContain('activeSection === "insights"');
    expect(portioning).toContain('activeSection === "history"');
  });

  it("renders a dedicated Portioning Activity Log and item-level waste breakdown", () => {
    const portioning = source("client/src/pages/Portioning.tsx");
    expect(portioning).toContain("Portioning Activity Log");
    expect(portioning).toContain("Wastage by Ingredient");
    expect(portioning).toContain("summarizeWasteByItem");
    expect(portioning).toContain("buildPortioningActivityLog");
    expect(portioning).toContain("filterPortioningWaste");
    expect(portioning).toContain("listAllocations.useQuery");
    expect(portioning).toContain("listWasteLogs.useQuery");
    expect(portioning).toContain("Waste recorded and pack balance updated");
    expect(portioning).toContain("utils.portioning.listPacks.invalidate()");
  });

  it("uses a scroll-safe, fixed-width Activity Log layout for long history content", () => {
    const activityLog = source("client/src/pages/ActivityLog.tsx");
    expect(activityLog).toContain("overflow-x-auto");
    expect(activityLog).toContain("min-w-[1040px] table-fixed");
    expect(activityLog).toContain("whitespace-normal break-words");
    expect(activityLog).toContain("w-[390px]");
  });
});
