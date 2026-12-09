import { describe, expect, it } from "vitest";
import { hashPassword, isValidUsername, normalizeUsername, verifyPassword, isLoginLocked, recordLoginFailure, clearLoginFailures } from "./_core/passwords";
import { buildStockDeclineMessages } from "./staffNotifications";

describe("staff login passwords", () => {
  it("hashes and verifies passwords without storing them in plain text", async () => {
    const stored = await hashPassword("kape2026");
    expect(stored).not.toContain("kape2026");
    expect(await verifyPassword("kape2026", stored)).toBe(true);
    expect(await verifyPassword("Kape2026", stored)).toBe(false);
    expect(await verifyPassword("kape2026", null)).toBe(false);
  });

  it("gives each hash its own salt", async () => {
    expect(await hashPassword("same")).not.toBe(await hashPassword("same"));
  });

  it("normalizes and validates usernames", () => {
    expect(normalizeUsername("  Juan.DC ")).toBe("juan.dc");
    expect(isValidUsername("juan.dc")).toBe(true);
    expect(isValidUsername("ju")).toBe(false);
    expect(isValidUsername("juan dc")).toBe(false);
  });

  it("locks a username after repeated wrong passwords", () => {
    const keys = ["u:locktest"];
    for (let i = 0; i < 8; i++) recordLoginFailure(keys);
    expect(isLoginLocked(keys)).toBe(true);
    clearLoginFailures(keys);
    expect(isLoginLocked(keys)).toBe(false);
  });
});

describe("stock decline notifications", () => {
  const base = { quantityNeeded: "4.000", unit: "L" };

  it("sends one message per staff member, naming each item and the reason", () => {
    const messages = buildStockDeclineMessages(
      [
        { id: 1, itemName: "Fresh Milk", submittedById: 7, ...base },
        { id: 2, itemName: "Cream", submittedById: 7, quantityNeeded: "2", unit: "L" },
        { id: 3, itemName: "Sugar", submittedById: 9, quantityNeeded: "1", unit: "kg" },
      ],
      "Still have stock in the chiller",
      "Venus"
    );
    expect(messages).toHaveLength(2);
    const forSeven = messages.find(m => m.userId === 7)!;
    expect(forSeven.notification.title).toBe("2 stock requests declined");
    expect(forSeven.notification.content).toContain("Fresh Milk (4 L), Cream (2 L)");
    expect(forSeven.notification.content).toContain("Reason: Still have stock in the chiller.");
    expect(forSeven.notification.link).toBe("/stock-requests");
    const forNine = messages.find(m => m.userId === 9)!;
    expect(forNine.notification.title).toBe("Stock request declined: Sugar");
    expect(forNine.notification.content).toMatch(/^Venus declined your request for Sugar \(1 kg\)/);
  });

  it("handles a missing reason", () => {
    const [message] = buildStockDeclineMessages([{ id: 1, itemName: "Ice", submittedById: 3, ...base }], "  ", "The Manager");
    expect(message!.notification.content).toContain("No reason was given.");
  });
});

describe("team decline notice", () => {
  it("names each item, the requester and the reason in one bell message", async () => {
    const { buildTeamDeclineMessage } = await import("./staffNotifications");
    const one = buildTeamDeclineMessage([{ itemName: "Fresh Milk", quantityNeeded: "4.000", unit: "L", requesterName: "Rachel Capangpangan" }], "Still 2 boxes.", "Jus")!;
    expect(one.title).toBe("Declined: Fresh Milk");
    expect(one.content).toBe("Jus declined Fresh Milk (4 L, Rachel). Reason: Still 2 boxes.");
    const many = buildTeamDeclineMessage(
      [
        { itemName: "Cream", quantityNeeded: "2", unit: "L", requesterName: "Venus Fernandez" },
        { itemName: "Ice", quantityNeeded: "1", unit: "bag", requesterName: null },
      ],
      undefined,
      "Jus"
    )!;
    expect(many.title).toBe("2 stock requests declined");
    expect(many.content).toBe("Jus declined Cream (2 L, Venus), Ice (1 bag, staff).");
    expect(buildTeamDeclineMessage([], "x", "Jus")).toBeNull();
  });
});
