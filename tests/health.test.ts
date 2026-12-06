import { afterEach, describe, expect, it, vi } from "vitest";

const { query, release, connect } = vi.hoisted(() => ({
  query: vi.fn(),
  release: vi.fn(),
  connect: vi.fn(),
}));

vi.mock("@/db", () => ({
  pool: { connect },
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/health", () => {
  it("returns ok and releases the pooled client on success", async () => {
    connect.mockResolvedValueOnce({ query, release });
    query.mockResolvedValue({ rows: [{ "?column?": 1 }] });

    const { GET } = await import("../src/app/api/health/route");
    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
    expect(query).toHaveBeenNthCalledWith(1, "SET statement_timeout = 5000");
    expect(query).toHaveBeenNthCalledWith(2, "select 1");
    expect(query).toHaveBeenNthCalledWith(3, "RESET statement_timeout");
    expect(release).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledWith();
  });

  it("returns 503 and discards the client when the probe fails", async () => {
    connect.mockResolvedValueOnce({ query, release });
    query.mockRejectedValueOnce(new Error("db down"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    const { GET } = await import("../src/app/api/health/route");
    const response = await GET();

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ ok: false });
    expect(release).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledWith(true);
    consoleError.mockRestore();
  });

  it("returns 503 without a client when the pool cannot hand one out", async () => {
    connect.mockRejectedValueOnce(new Error("pool exhausted"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    const { GET } = await import("../src/app/api/health/route");
    const response = await GET();

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ ok: false });
    expect(release).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("returns 503 and discards the client when the probe times out", async () => {
    vi.useFakeTimers();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      connect.mockResolvedValueOnce({ query, release });
      // The server answers SET but then stalls on the real probe forever.
      query.mockImplementation((sql: string) =>
        sql === "select 1" ? new Promise(() => {}) : Promise.resolve({ rows: [] }),
      );

      const { GET } = await import("../src/app/api/health/route");
      const responsePromise = GET();
      await vi.advanceTimersByTimeAsync(5_000);
      const response = await responsePromise;

      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toEqual({ ok: false });
      expect(release).toHaveBeenCalledTimes(1);
      expect(release).toHaveBeenCalledWith(true);
    } finally {
      consoleError.mockRestore();
      vi.useRealTimers();
    }
  });

  it("still returns ok but discards the client when resetting the session fails", async () => {
    connect.mockResolvedValueOnce({ query, release });
    query.mockImplementation((sql: string) =>
      sql === "RESET statement_timeout"
        ? Promise.reject(new Error("reset failed"))
        : Promise.resolve({ rows: [{ "?column?": 1 }] }),
    );

    const { GET } = await import("../src/app/api/health/route");
    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
    expect(release).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledWith(true);
  });
});
