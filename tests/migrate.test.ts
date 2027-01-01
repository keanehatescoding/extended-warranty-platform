import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

const { connect, release, end, PoolMock, drizzleMock, migrateMock } = vi.hoisted(() => {
  const connect = vi.fn();
  const release = vi.fn();
  const end = vi.fn();
  const PoolMock = vi.fn(function PoolMock() {
    return { connect, end };
  });
  const drizzleMock = vi.fn(() => ({ tag: "db" }));
  const migrateMock = vi.fn(async () => undefined);
  return { connect, release, end, PoolMock, drizzleMock, migrateMock };
});

vi.mock("pg", () => ({ Pool: PoolMock }));
vi.mock("drizzle-orm/node-postgres", () => ({ drizzle: drizzleMock }));
vi.mock("drizzle-orm/node-postgres/migrator", () => ({ migrate: migrateMock }));

import { isCliEntry, runMigrations } from "../scripts/migrate";

afterEach(() => {
  vi.clearAllMocks();
});

describe("runMigrations", () => {
  it("throws a clear error when DATABASE_URL is missing", async () => {
    const originalDatabaseUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      await expect(runMigrations(undefined)).rejects.toThrow(
        "DATABASE_URL is required to run migrations",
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

  it("connects, applies migrations, and always closes the pool", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    connect.mockResolvedValueOnce({ query, release });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});

    await runMigrations("postgres://app:app@localhost:5432/app");

    expect(PoolMock).toHaveBeenCalledWith({
      connectionTimeoutMillis: 5_000,
      connectionString: "postgres://app:app@localhost:5432/app",
      max: 1,
    });
    expect(connect).toHaveBeenCalledTimes(1);
    expect(drizzleMock).toHaveBeenCalledWith({ client: { query, release } });
    expect(migrateMock).toHaveBeenCalledWith({ tag: "db" }, { migrationsFolder: "./drizzle" });
    expect(release).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith("Migrations applied successfully");
    log.mockRestore();
  });

  it("validates each unvalidated constraint after migrating, and fails on a bad row", async () => {
    const statement = "ALTER TABLE payouts VALIDATE CONSTRAINT payouts_amount_check";
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ statement }] })
      .mockRejectedValueOnce(new Error("violated by some row"));
    connect.mockResolvedValueOnce({ query, release });

    await expect(runMigrations("postgres://app:app@localhost:5432/app")).rejects.toThrow(
      "violated by some row",
    );

    expect(query).toHaveBeenLastCalledWith(statement);
    expect(migrateMock.mock.invocationCallOrder[0]).toBeLessThan(query.mock.invocationCallOrder[0]);
    expect(release).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledTimes(1);
  });

  it("releases the client and ends the pool when migration fails", async () => {
    connect.mockResolvedValueOnce({ release });
    migrateMock.mockRejectedValueOnce(new Error("boom"));

    await expect(runMigrations("postgres://app:app@localhost:5432/app")).rejects.toThrow("boom");

    expect(release).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledTimes(1);
  });
});

describe("isCliEntry", () => {
  it("matches only the actual script entry path", () => {
    const entry = fileURLToPath(new URL("../scripts/migrate.ts", import.meta.url));
    expect(isCliEntry(entry)).toBe(true);
    expect(isCliEntry("/tmp/other.ts")).toBe(false);
    expect(isCliEntry(undefined)).toBe(false);
  });
});
