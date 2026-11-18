import { Column, getTableName, Param, SQL, StringChunk, type Table } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  auditLog,
  inventoryCountHistory,
  inventoryCountSessionContributors,
  inventoryCountSessionItems,
  inventoryCountSessions,
  inventoryItems,
  inventoryReconciliationLocks,
  inventoryResetSnapshots,
  reconcileDiscrepancyEvents,
  reconcileRows,
  reconcileSessions,
} from "../drizzle/schema";
import { runInventoryReset } from "./inventoryReset";

// The implementation's database import is type-only. Fail closed if a future
// change tries to load the real database module while running these unit tests.
vi.mock("./db", () => {
  throw new Error("Inventory reset unit tests must not load the real database module");
});

type Row = { id: number; [key: string]: unknown };
type State = Record<string, Row[]>;
type Predicate = (row: Row) => boolean;
type Event = {
  transactionId: number;
  kind: "select" | "insert" | "update";
  table: string;
  ids: number[];
  values?: Record<string, unknown>;
  lockMode?: string;
};
type Failure = {
  snapshotInsertError?: Error;
  snapshotMissingId?: boolean;
  auditInsertError?: Error;
};

const names = {
  items: getTableName(inventoryItems),
  sessions: getTableName(inventoryCountSessions),
  locks: getTableName(inventoryReconciliationLocks),
  snapshots: getTableName(inventoryResetSnapshots),
  audit: getTableName(auditLog),
};
const MANAGER_ID = 91;
const REQUEST_ID = "reset-request-2026-11-03";
const RESET_AT = new Date("2026-11-03T02:45:00.000Z");
const ORIGINAL_AT = new Date("2026-11-02T09:15:30.000Z");

// Drizzle builders are lazy thenables, not just promises returned from .for().
// Cache execution so awaiting a builder cannot accidentally repeat its writes.
function deferred<T>(execute: () => T): PromiseLike<T> {
  let promise: Promise<T> | undefined;
  return {
    then(onfulfilled, onrejected) {
      promise ??= Promise.resolve().then(execute);
      return promise.then(onfulfilled, onrejected);
    },
  };
}

// Interpret only the eq/inArray expression shapes used by this operation.
// Unsupported expressions throw rather than silently matching every row. This
// inspects Drizzle metadata only: it never compiles or sends SQL to a driver.
function predicateFor(condition: SQL | undefined): Predicate {
  if (!condition) return () => true;
  const chunks = condition.queryChunks;
  const columnIndex = chunks.findIndex((chunk) => chunk instanceof Column);
  const column = chunks[columnIndex];
  const operator = chunks
    .filter((chunk): chunk is StringChunk => chunk instanceof StringChunk)
    .flatMap((chunk) => chunk.value)
    .join("")
    .trim();
  const operand = chunks[columnIndex + 2];
  if (!(column instanceof Column)) throw new Error("Unsupported fake predicate column");
  if (operator === "=" && operand instanceof Param) {
    return (row) => row[column.name] === operand.value;
  }
  if (operator === "in" && Array.isArray(operand) && operand.every((entry) => entry instanceof Param)) {
    const values = operand.map((entry) => (entry as Param).value);
    return (row) => values.includes(row[column.name]);
  }
  throw new Error(`Unsupported fake predicate: ${operator}`);
}

interface SelectQuery extends PromiseLike<Row[]> {
  from(table: Table): SelectQuery;
  orderBy(...columns: Array<Column | SQL>): SelectQuery;
  limit(count: number): SelectQuery;
  where(condition: SQL | undefined): SelectQuery;
  for(mode: string): SelectQuery;
}

function makeDatabase(seed: State, failure: Failure = {}) {
  let committed = structuredClone(seed);
  const events: Event[] = [];
  const transactions: Array<{
    id: number;
    outcome: "committed" | "rolled_back";
    staged: State;
    visibleBeforeFinish: State;
  }> = [];
  let nextTransactionId = 1;

  // Deliberately expose no outer select/insert/update API: every operation must
  // go through the transaction object and touch only its private cloned state.
  const db = {
    async transaction<T>(callback: (tx: ReturnType<typeof makeTransaction>) => Promise<T>) {
      const id = nextTransactionId++;
      const staged = structuredClone(committed);
      const tx = makeTransaction(staged, id);
      try {
        const result = await callback(tx);
        transactions.push({ id, outcome: "committed", staged: structuredClone(staged), visibleBeforeFinish: structuredClone(committed) });
        committed = staged;
        return result;
      } catch (error) {
        transactions.push({ id, outcome: "rolled_back", staged: structuredClone(staged), visibleBeforeFinish: structuredClone(committed) });
        throw error;
      }
    },
  };

  function makeTransaction(state: State, transactionId: number) {
    function rowsFor(table: Table): Row[] {
      const name = getTableName(table);
      if (!Object.hasOwn(state, name)) throw new Error(`Unexpected table in fake: ${name}`);
      return state[name]!;
    }

    return {
      select(projection?: Record<string, Column>): SelectQuery {
        let table: Table | undefined;
        let predicate: Predicate = () => true;
        let ordering: Array<Column | SQL> = [];
        let maximum: number | undefined;
        let lockMode: string | undefined;
        const query: SelectQuery = {
          ...deferred(() => {
            if (!table) throw new Error("Fake select requires .from()");
            let rows = rowsFor(table).filter(predicate);
            for (const order of [...ordering].reverse()) {
              const column = order instanceof Column ? order : order.queryChunks.find((chunk) => chunk instanceof Column);
              if (!(column instanceof Column)) throw new Error("Unsupported fake orderBy");
              const descending = order instanceof SQL && order.queryChunks.some((chunk) =>
                chunk instanceof StringChunk && chunk.value.join("").trim().toLowerCase() === "desc",
              );
              rows = [...rows].sort((a, b) => {
                const left = a[column.name] as number;
                const right = b[column.name] as number;
                return (left < right ? -1 : left > right ? 1 : 0) * (descending ? -1 : 1);
              });
            }
            if (maximum !== undefined) rows = rows.slice(0, maximum);
            events.push({ transactionId, kind: "select", table: getTableName(table), ids: rows.map((row) => row.id), lockMode });
            return structuredClone(projection
              ? rows.map((row) => Object.fromEntries(Object.entries(projection).map(([key, column]) => [key, row[column.name]])) as Row)
              : rows);
          }),
          from(value) { table = value; return query; },
          orderBy(...value) { ordering = value; return query; },
          limit(value) { maximum = value; return query; },
          where(value) { predicate = predicateFor(value); return query; },
          for(value) { lockMode = value; return query; },
        };
        return query;
      },
      insert(table: Table) {
        return {
          values(values: Record<string, unknown>) {
            const result = deferred(() => {
              const rows = rowsFor(table);
              const name = getTableName(table);
              const id = Math.max(0, ...rows.map((row) => row.id)) + 1;
              events.push({ transactionId, kind: "insert", table: name, ids: [id], values: structuredClone(values) });
              if (name === names.snapshots && failure.snapshotInsertError) throw failure.snapshotInsertError;
              if (name === names.audit && failure.auditInsertError) throw failure.auditInsertError;
              if (name === names.snapshots && rows.some((row) => row.requestId === values.requestId)) {
                throw new Error("Duplicate snapshot requestId");
              }
              rows.push({ ...structuredClone(values), id, createdAt: new Date() });
              return { id };
            });
            return {
              ...result,
              async $returningId() {
                const inserted = await result;
                return failure.snapshotMissingId && getTableName(table) === names.snapshots ? [] : [inserted];
              },
            };
          },
        };
      },
      update(table: Table) {
        return {
          set(values: Record<string, unknown>) {
            let predicate: Predicate = () => true;
            const query = {
              ...deferred(() => {
                const rows = rowsFor(table).filter(predicate);
                for (const row of rows) Object.assign(row, structuredClone(values));
                events.push({ transactionId, kind: "update", table: getTableName(table), ids: rows.map((row) => row.id), values: structuredClone(values) });
                return { affectedRows: rows.length };
              }),
              where(condition: SQL | undefined) { predicate = predicateFor(condition); return query; },
            };
            return query;
          },
        };
      },
    };
  }

  return { db, events, transactions, get state() { return committed; } };
}

type FakeDatabase = ReturnType<typeof makeDatabase>;
// The cast is confined to this adapter; the fake cannot open a DB connection.
function reset(fake: FakeDatabase, requestId = REQUEST_ID, managerId = MANAGER_ID) {
  return runInventoryReset(fake.db as unknown as Parameters<typeof runInventoryReset>[0], managerId, requestId);
}

function item(id: number, overrides: Partial<typeof inventoryItems.$inferSelect> = {}): typeof inventoryItems.$inferSelect {
  return {
    id, name: "Arabica beans", quantity: "12.750", count3f: "9.500", count5f: "3.250",
    unit: "kg", category: "both", expiryDate: null, lowStockThreshold: "2.000",
    notes: "Keep sealed", createdById: 5, lastEncodedById: 17, lastCountedAt: ORIGINAL_AT,
    isEditLocked: 0, editLockedAt: null, editLockedById: null,
    createdAt: new Date("2026-10-01T00:00:00.000Z"), updatedAt: ORIGINAL_AT,
    ...overrides,
  };
}

function session(id: number, status: typeof inventoryCountSessions.$inferSelect.status): typeof inventoryCountSessions.$inferSelect {
  return {
    id, status, label: `Shift ${id}`, handoffNote: "Retain this handoff note", createdById: 5,
    handedOffById: status === "handoff_pending" ? 17 : null,
    handedOffAt: status === "handoff_pending" ? ORIGINAL_AT : null,
    verifiedById: null, verifiedAt: null,
    completedAt: status === "completed" ? ORIGINAL_AT : null,
    createdAt: ORIGINAL_AT, updatedAt: ORIGINAL_AT,
  };
}

function seedState(): State {
  return {
    // Deliberately unsorted: backup ordering and the latest-lock lookup matter.
    [names.items]: [item(8), item(3, { name: "Fresh milk", quantity: "4.125", count3f: "0.125", count5f: "4.000", unit: "L", category: "barista", lastEncodedById: null, lastCountedAt: null })],
    [names.sessions]: [session(18, "active"), session(12, "handoff_pending"), session(29, "completed"), session(33, "cancelled")],
    [names.locks]: [{ id: 1, isLocked: 1, note: "Old lock" }, { id: 2, isLocked: 0, note: "Current unlocked state" }],
    [names.snapshots]: [{ id: 40, requestId: "an-unrelated-previous-reset", performedById: 5, itemCount: 1, closedSharedSessions: 1, snapshotData: "[]", createdAt: ORIGINAL_AT }],
    [names.audit]: [{ id: 50, action: "create", entityType: "inventory_item", entityId: 8, performedById: 5, details: "Original historical audit", createdAt: ORIGINAL_AT }],
    [getTableName(inventoryCountHistory)]: [{ id: 61, inventoryItemId: 8, count3f: "9.500", count5f: "3.250", totalCount: "12.750", encodedById: 17, createdAt: ORIGINAL_AT }],
    [getTableName(inventoryCountSessionItems)]: [{ id: 62, sessionId: 18, inventoryItemId: 8, status: "completed", completedById: 17, completedAt: ORIGINAL_AT }],
    [getTableName(inventoryCountSessionContributors)]: [{ id: 63, sessionId: 18, inventoryItemId: 8, userId: 17, contributedAt: ORIGINAL_AT }],
    [getTableName(reconcileSessions)]: [{ id: 64, uploadedById: 5, totalItems: 2, createdAt: ORIGINAL_AT }],
    [getTableName(reconcileRows)]: [{ id: 65, sessionId: 64, itemName: "Arabica beans", siteQty: "12.750", utakQty: "13.000", status: "discrepancy" }],
    [getTableName(reconcileDiscrepancyEvents)]: [{ id: 66, reconcileRowId: 65, itemName: "Arabica beans", action: "dismissed", resolvedById: 5, resolvedAt: ORIGINAL_AT }],
  };
}

function writes(fake: FakeDatabase, transactionId?: number) {
  return fake.events.filter((event) => event.kind !== "select" && (transactionId === undefined || event.transactionId === transactionId));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(RESET_AT);
});
afterEach(() => vi.useRealTimers());

describe("runInventoryReset (in-memory transaction only)", () => {
  it("backs up all original fields, zeros both floors and total, closes only open sessions, and audits atomically", async () => {
    const seed = seedState();
    const originalSeed = structuredClone(seed);
    const fake = makeDatabase(seed);

    const result = await reset(fake);

    expect(result).toEqual({ count: 2, closedSharedSessions: 2, snapshotId: 41, alreadyCompleted: false });
    const snapshot = fake.state[names.snapshots]!.find((row) => row.id === result.snapshotId)!;
    expect(snapshot).toMatchObject({ requestId: REQUEST_ID, performedById: MANAGER_ID, itemCount: 2, closedSharedSessions: 2, createdAt: RESET_AT });
    const expectedBackup = [...seed[names.items]!].sort((a, b) => a.id - b.id);
    // Full equality includes original name/unit/category, fractional quantities,
    // both floor counts, encoder IDs, timestamps, nulls, and all other metadata.
    expect(JSON.parse(snapshot.snapshotData as string)).toEqual(JSON.parse(JSON.stringify(expectedBackup)));
    expect(JSON.parse(snapshot.snapshotData as string)[1]).toMatchObject({ name: "Arabica beans", unit: "kg", category: "both", quantity: "12.750", count3f: "9.500", count5f: "3.250", lastEncodedById: 17, lastCountedAt: ORIGINAL_AT.toISOString() });
    expect(fake.state[names.items]).toEqual(seed[names.items]!.map((row) => ({ ...row, quantity: "0", count3f: "0", count5f: "0", lastEncodedById: MANAGER_ID, lastCountedAt: RESET_AT })));
    expect(fake.state[names.sessions]).toEqual(seed[names.sessions]!.map((row) => ["active", "handoff_pending"].includes(row.status as string) ? { ...row, status: "cancelled", updatedAt: RESET_AT } : row));

    expect(fake.state[names.snapshots]![0]).toEqual(seed[names.snapshots]![0]);
    expect(fake.state[names.audit]).toHaveLength(2);
    expect(fake.state[names.audit]![0]).toEqual(seed[names.audit]![0]);
    const audit = fake.state[names.audit]![1]!;
    expect(audit).toMatchObject({ action: "update", entityType: "inventory_reset", entityName: "ALL ITEMS", entityId: 41, performedById: MANAGER_ID, createdAt: RESET_AT });
    expect(audit.details).toBe("Manager reset 2 inventory items to 0. Pre-reset backup #41 saved. 2 active count session(s) closed; all previous count, contributor, and reconciliation records retained.");
    expect(JSON.parse(audit.beforeValue as string)).toEqual({ snapshotId: 41, itemCount: 2 });
    expect(JSON.parse(audit.afterValue as string)).toEqual({ quantity: "0", count3f: "0", count5f: "0" });

    for (const table of Object.keys(seed).filter((table) => ![names.items, names.sessions, names.snapshots, names.audit].includes(table))) {
      expect(fake.state[table], `Historical table ${table} must remain unchanged`).toEqual(seed[table]);
    }
    expect(seed).toEqual(originalSeed);
    expect(writes(fake).map(({ kind, table }) => [kind, table])).toEqual([
      ["insert", names.snapshots], ["update", names.items], ["update", names.sessions], ["insert", names.audit],
    ]);
    expect(writes(fake).find((event) => event.table === names.sessions)?.ids).toEqual([18, 12]);
    expect(new Set(fake.events.map((event) => event.transactionId))).toEqual(new Set([1]));
    expect(fake.events.filter((event) => event.kind === "select").every((event) => event.lockMode === "update")).toBe(true);
    expect(fake.events[0]).toMatchObject({ table: names.locks, ids: [2] });
    expect(fake.transactions).toHaveLength(1);
    expect(fake.transactions[0]).toMatchObject({ outcome: "committed", visibleBeforeFinish: seed });
  });

  it("rolls back without touching inventory or sessions when saving the backup throws", async () => {
    const seed = seedState();
    const error = new Error("Snapshot storage unavailable");
    const fake = makeDatabase(seed, { snapshotInsertError: error });

    await expect(reset(fake)).rejects.toBe(error);

    expect(fake.state).toEqual(seed);
    expect(writes(fake).map((event) => [event.kind, event.table])).toEqual([["insert", names.snapshots]]);
    expect(fake.transactions).toHaveLength(1);
    expect(fake.transactions[0]).toMatchObject({ outcome: "rolled_back", staged: seed, visibleBeforeFinish: seed });
  });

  it("discards a staged backup and does not reset anything if $returningId yields no ID", async () => {
    const seed = seedState();
    const fake = makeDatabase(seed, { snapshotMissingId: true });

    await expect(reset(fake)).rejects.toThrow("Inventory backup could not be saved. No counts were reset.");

    expect(fake.state).toEqual(seed);
    expect(fake.transactions[0]?.outcome).toBe("rolled_back");
    expect(fake.transactions[0]?.staged[names.snapshots]).toHaveLength(2);
    expect(fake.transactions[0]?.staged[names.items]).toEqual(seed[names.items]);
    expect(fake.transactions[0]?.staged[names.sessions]).toEqual(seed[names.sessions]);
    expect(writes(fake).map((event) => event.table)).toEqual([names.snapshots]);
  });

  it("rolls back the saved backup, zeroed counts, and cancelled sessions when the audit fails", async () => {
    const seed = seedState();
    const error = new Error("Audit insert rejected");
    const fake = makeDatabase(seed, { auditInsertError: error });

    await expect(reset(fake)).rejects.toBe(error);

    expect(fake.state).toEqual(seed);
    expect(fake.transactions).toHaveLength(1);
    const transaction = fake.transactions[0]!;
    expect(transaction.outcome).toBe("rolled_back");
    expect(transaction.visibleBeforeFinish).toEqual(seed);
    // Prove rollback, rather than merely failing before the mutations ran.
    expect(transaction.staged[names.snapshots]).toHaveLength(2);
    expect(transaction.staged[names.items]!.every((row) => row.quantity === "0" && row.count3f === "0" && row.count5f === "0")).toBe(true);
    expect(transaction.staged[names.sessions]!.filter((row) => row.id === 18 || row.id === 12).every((row) => row.status === "cancelled")).toBe(true);
    expect(writes(fake).map((event) => event.table)).toEqual([names.snapshots, names.items, names.sessions, names.audit]);
    expect(new Set(writes(fake).map((event) => event.transactionId))).toEqual(new Set([1]));
  });

  it.each([false, true])("returns the original snapshot on retry without touching new counts, sessions, or audits (subsequently locked: %s)", async (locked) => {
    const fake = makeDatabase(seedState());
    const first = await reset(fake);
    const originalSnapshot = structuredClone(fake.state[names.snapshots]!.find((row) => row.id === first.snapshotId)!);
    // Simulate staff entering real new counts after the first committed reset.
    Object.assign(fake.state[names.items]![0]!, { quantity: "7.875", count3f: "2.125", count5f: "5.750", lastEncodedById: 23, lastCountedAt: new Date("2026-11-03T03:00:00.000Z") });
    fake.state[names.sessions]!.push(session(101, "active"));
    fake.state[names.locks]!.find((row) => row.id === 2)!.isLocked = locked ? 1 : 0;
    const beforeRetry = structuredClone(fake.state);

    const retry = await reset(fake, REQUEST_ID, 92);

    expect(retry).toEqual({ ...first, alreadyCompleted: true });
    expect(fake.state).toEqual(beforeRetry);
    expect(fake.state[names.snapshots]!.find((row) => row.id === first.snapshotId)).toEqual(originalSnapshot);
    expect(fake.state[names.snapshots]).toHaveLength(2);
    expect(fake.state[names.audit]).toHaveLength(2);
    expect(writes(fake, 2)).toEqual([]);
    expect(fake.events.filter((event) => event.transactionId === 2).map((event) => event.table)).toEqual([names.locks, names.snapshots]);
    expect(fake.transactions.map((transaction) => transaction.outcome)).toEqual(["committed", "committed"]);
  });

  it("allows a distinct request to back up and reset newly encoded counts rather than reusing an unrelated snapshot", async () => {
    const fake = makeDatabase(seedState());
    await reset(fake);
    Object.assign(fake.state[names.items]![0]!, { quantity: "6.500", count3f: "1.500", count5f: "5.000" });

    const result = await reset(fake, "a-different-reset-request");

    expect(result).toEqual({ count: 2, closedSharedSessions: 0, snapshotId: 42, alreadyCompleted: false });
    expect(fake.state[names.snapshots]).toHaveLength(3);
    expect(JSON.parse(fake.state[names.snapshots]![2]!.snapshotData as string)).toContainEqual(expect.objectContaining({ id: 8, quantity: "6.500", count3f: "1.500", count5f: "5.000" }));
    expect(fake.state[names.audit]).toHaveLength(3);
    expect(fake.state[names.items]![0]).toMatchObject({ quantity: "0", count3f: "0", count5f: "0" });
    expect(writes(fake, 2).some((event) => event.table === names.sessions)).toBe(false);
  });

  it("rejects a new reset while the latest reconciliation lock is set, with no changes anywhere", async () => {
    const seed = seedState();
    seed[names.locks] = [{ id: 1, isLocked: 0 }, { id: 2, isLocked: 1 }];
    const fake = makeDatabase(seed);

    await expect(reset(fake)).rejects.toMatchObject({ code: "FORBIDDEN", message: expect.stringContaining("Unlock inventory before resetting counts") });

    expect(fake.state).toEqual(seed);
    expect(writes(fake)).toEqual([]);
    expect(fake.events.map((event) => event.table)).toEqual([names.locks, names.snapshots]);
    expect(fake.transactions).toHaveLength(1);
    expect(fake.transactions[0]).toMatchObject({ outcome: "rolled_back", staged: seed, visibleBeforeFinish: seed });
  });

  it.each([false, true])("handles empty inventory with a saved empty backup and audit (open sessions: %s)", async (openSessions) => {
    const seed = seedState();
    seed[names.items] = [];
    seed[names.locks] = []; // Initial installations may not have a lock row yet.
    if (!openSessions) seed[names.sessions] = [];
    const fake = makeDatabase(seed);

    const result = await reset(fake);

    expect(result).toEqual({ count: 0, closedSharedSessions: openSessions ? 2 : 0, snapshotId: 41, alreadyCompleted: false });
    expect(fake.state[names.items]).toEqual([]);
    expect(fake.state[names.snapshots]![1]).toMatchObject({ snapshotData: "[]", itemCount: 0, closedSharedSessions: openSessions ? 2 : 0 });
    expect(fake.state[names.audit]).toHaveLength(2);
    expect(fake.state[names.audit]![1]).toMatchObject({ entityType: "inventory_reset", entityId: 41 });
    expect(writes(fake).some((event) => event.table === names.items)).toBe(false);
    expect(writes(fake).map((event) => event.table)).toEqual(openSessions ? [names.snapshots, names.sessions, names.audit] : [names.snapshots, names.audit]);
    expect(fake.state[names.sessions]).toEqual(seed[names.sessions]!.map((row) => ["active", "handoff_pending"].includes(row.status as string) ? { ...row, status: "cancelled", updatedAt: RESET_AT } : row));
    expect(fake.state[getTableName(inventoryCountHistory)]).toEqual(seed[getTableName(inventoryCountHistory)]);
    expect(fake.transactions[0]).toMatchObject({ outcome: "committed", visibleBeforeFinish: seed });
  });
});
