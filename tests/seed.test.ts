import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

const { connect, release, end, PoolMock, drizzleMock, selectLimit, transaction, insert, returning } =
  vi.hoisted(() => {
    const connect = vi.fn();
    const release = vi.fn();
    const end = vi.fn();
    const PoolMock = vi.fn(function PoolMock() {
      return { connect, end };
    });

    const selectLimit = vi.fn();
    const selectFrom = vi.fn(() => ({ limit: selectLimit }));
    const select = vi.fn(() => ({ from: selectFrom }));

    const returning = vi.fn();
    const values = vi.fn(() => ({ returning }));
    const insert = vi.fn(() => ({ values }));
    const transaction = vi.fn();
    const fakeDb = { select, transaction };

    const drizzleMock = vi.fn(() => fakeDb);
    return { connect, release, end, PoolMock, drizzleMock, selectLimit, transaction, insert, returning };
  });

vi.mock("pg", () => ({ Pool: PoolMock }));
vi.mock("drizzle-orm/node-postgres", () => ({ drizzle: drizzleMock }));

import { isCliEntry, runSeed } from "../scripts/seed";

afterEach(() => {
  vi.clearAllMocks();
});

describe("runSeed", () => {
  it("throws a clear error when DATABASE_URL is missing", async () => {
    const originalDatabaseUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      await expect(runSeed(undefined)).rejects.toThrow(
        "DATABASE_URL is required to seed the database",
      );
      expect(PoolMock).not.toHaveBeenCalled();
    } finally {
      if (originalDatabaseUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = originalDatabaseUrl;
      }
    }
  });

  it("skips when seed data is already present and still closes the pool", async () => {
    connect.mockResolvedValueOnce({ release });
    selectLimit
      .mockResolvedValueOnce([{ id: "u1" }])
      .mockResolvedValueOnce([{ id: "r1" }])
      .mockResolvedValueOnce([{ id: "p1" }]);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});

    await runSeed("postgres://app:app@localhost:5432/app");

    expect(PoolMock).toHaveBeenCalledWith({
      connectionString: "postgres://app:app@localhost:5432/app",
      max: 1,
      connectionTimeoutMillis: 5_000,
    });
    expect(connect).toHaveBeenCalledTimes(1);
    expect(drizzleMock).toHaveBeenCalledWith({ client: { release } });
    expect(transaction).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith("Seed data already present; skipping.");
    expect(release).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });

  it("seeds in a transaction when tables are empty and still closes the pool", async () => {
    connect.mockResolvedValueOnce({ release });
    selectLimit
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const insertedUnderwriters = [{ id: "u1" }, { id: "u2" }];
    const insertedRetailers = [{ id: "r1" }, { id: "r2" }];
    returning
      .mockResolvedValueOnce(insertedUnderwriters)
      .mockResolvedValueOnce(insertedRetailers);
    // Third insert (plans) is awaited directly (no returning()); the default
    // values() mock returns { returning } which is awaitable as a plain object.

    const tx = { insert };
    transaction.mockImplementationOnce(async (cb: (txArg: typeof tx) => unknown) => cb(tx));

    const log = vi.spyOn(console, "log").mockImplementation(() => {});

    await runSeed("postgres://app:app@localhost:5432/app");

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledTimes(3);
    expect(log).toHaveBeenCalledWith(
      "Seeded 2 underwriters, 2 retailers and 5 plans.",
    );
    expect(release).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });

  it("releases the client and ends the pool when the seed fails", async () => {
    connect.mockResolvedValueOnce({ release });
    selectLimit.mockRejectedValueOnce(new Error("db down"));

    await expect(runSeed("postgres://app:app@localhost:5432/app")).rejects.toThrow("db down");

    expect(release).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledTimes(1);
  });

  it("ends the pool when connection acquisition fails", async () => {
    connect.mockRejectedValueOnce(new Error("connect failed"));

    await expect(runSeed("postgres://app:app@localhost:5432/app")).rejects.toThrow(
      "connect failed",
    );

    expect(connect).toHaveBeenCalledTimes(1);
    expect(release).not.toHaveBeenCalled();
    expect(end).toHaveBeenCalledTimes(1);
  });
});

describe("isCliEntry", () => {
  it("matches only the actual script entry path", () => {
    const entry = fileURLToPath(new URL("../scripts/seed.ts", import.meta.url));
    expect(isCliEntry(entry)).toBe(true);
    expect(isCliEntry("/tmp/other.ts")).toBe(false);
    expect(isCliEntry(undefined)).toBe(false);
  });

  it("matches when invoked through a symlink to the entry path", () => {
    const entry = fileURLToPath(new URL("../scripts/seed.ts", import.meta.url));
    const dir = mkdtempSync(join(tmpdir(), "seed-entry-"));
    const link = join(dir, "seed-link.ts");
    try {
      symlinkSync(entry, link);
      expect(isCliEntry(link)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
