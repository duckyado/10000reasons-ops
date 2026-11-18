// @vitest-environment jsdom
import { Blob as NodeBlob } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadCsv } from "./downloadCsv";

const createObjectURL = vi.fn<(blob: Blob) => string>();
const revokeObjectURL = vi.fn<(url: string) => void>();
let originalCreate: PropertyDescriptor | undefined;
let originalRevoke: PropertyDescriptor | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  // jsdom's Blob has no arrayBuffer()/text(); use a real standards-compatible
  // Blob so assertions inspect the actual UTF-8 bytes handed to the browser.
  vi.stubGlobal("Blob", NodeBlob);
  originalCreate = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
  originalRevoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
  createObjectURL.mockReset().mockReturnValue("blob:inventory-backup");
  revokeObjectURL.mockReset();
  Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: createObjectURL });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: revokeObjectURL });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (originalCreate) Object.defineProperty(URL, "createObjectURL", originalCreate);
  else Reflect.deleteProperty(URL, "createObjectURL");
  if (originalRevoke) Object.defineProperty(URL, "revokeObjectURL", originalRevoke);
  else Reflect.deleteProperty(URL, "revokeObjectURL");
  document.body.replaceChildren();
});

describe("downloadCsv", () => {
  it("clicks a connected anchor, removes it afterwards, and keeps the object URL alive for 60 seconds", () => {
    let clickedAnchor: HTMLAnchorElement | undefined;
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clickedAnchor = this;
      expect(this.isConnected).toBe(true);
      expect(document.body.contains(this)).toBe(true);
      expect(this.href).toBe("blob:inventory-backup");
      expect(this.download).toBe("inventory_before_reset_42.csv");
      expect(revokeObjectURL).not.toHaveBeenCalled();
    });

    downloadCsv([["Name", "Total"], ["Milk", "5.000"]], "inventory_before_reset_42.csv");

    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(createObjectURL.mock.calls[0][0].type).toBe("text/csv;charset=utf-8");
    expect(click).toHaveBeenCalledOnce();
    expect(clickedAnchor?.isConnected).toBe(false);
    expect(document.querySelector("a[download]")).toBeNull();
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(59_999);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(revokeObjectURL).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:inventory-backup");
  });

  it("preserves quotes, commas, embedded newlines, Unicode, zero, and empty cells with a UTF-8 BOM", async () => {
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    downloadCsv([
      ["Name", "Notes", "Count", "Optional", "Missing"],
      ['Milk "Premium", 1L', 'Keep "cold"\nand fresh', 0, null, undefined],
      ["Café", '"already quoted"', 2.5, "", false],
    ], "escaped.csv");

    const blob = createObjectURL.mock.calls[0][0];
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(Buffer.from(bytes).toString("utf8")).toBe(
      '\uFEFF"Name","Notes","Count","Optional","Missing"\r\n' +
      '"Milk ""Premium"", 1L","Keep ""cold""\nand fresh","0","",""\r\n' +
      '"Café","""already quoted""","2.5","","false"',
    );
    expect(revokeObjectURL).not.toHaveBeenCalled();
  });

  it("still removes the anchor and schedules eventual URL cleanup if the browser click throws", () => {
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.isConnected).toBe(true);
      throw new Error("Download blocked");
    });
    expect(() => downloadCsv([["Milk"]], "blocked.csv")).toThrow("Download blocked");
    expect(document.querySelector("a[download]")).toBeNull();
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(revokeObjectURL).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:inventory-backup");
  });
});
