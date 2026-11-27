import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PostgresStore } from "./postgres-store.js";

const mockPool = {
  connect: vi.fn()
};

const mockClient = {
  query: vi.fn(),
  release: vi.fn()
};

describe("PostgresStore", () => {
  let store: PostgresStore;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockPool.connect.mockResolvedValue(mockClient);
    mockClient.query.mockResolvedValue({ rows: [] });

    store = new PostgresStore({
      pool: mockPool as any,
      tableName: "test_session",
      schemaName: "public",
      ttl: 3600,
      cleanupInterval: 0 // Disable auto cleanup for tests
    });

    await store.initialize();
  });

  afterEach(() => {
    store.stopCleanup();
  });

  describe("callback contract", () => {
    const operations = [
      ["get", (callback: (error?: unknown) => void) => store.get("id", callback)],
      ["set", (callback: (error?: unknown) => void) => store.set("id", {}, callback)],
      ["destroy", (callback: (error?: unknown) => void) => store.destroy("id", callback)],
      ["touch", (callback: (error?: unknown) => void) => store.touch("id", {}, callback)],
      ["clear", (callback: (error?: unknown) => void) => store.clear(callback)],
      ["length", (callback: (error?: unknown) => void) => store.length(callback)],
      ["all", (callback: (error?: unknown) => void) => store.all(callback)]
    ] as const;

    it.each(operations)("should return void and report connection failure through %s's callback", async (_name, invoke) => {
      const error = new Error("Pool unavailable");
      mockPool.connect.mockRejectedValueOnce(error);
      mockClient.release.mockClear();
      const completed = Promise.withResolvers<unknown>();
      const callback = vi.fn(completed.resolve);

      const returned = invoke(callback);
      const reported = await completed.promise;

      expect(returned).toBeUndefined();
      expect(reported).toBe(error);
      expect(callback).toHaveBeenCalledExactlyOnceWith(error);
      expect(mockClient.release).not.toHaveBeenCalled();
    });

    it.each(operations)("should release its connection and report query failure through %s's callback", async (_name, invoke) => {
      const error = new Error("Query failed");
      mockClient.query.mockRejectedValueOnce(error);
      mockClient.release.mockClear();
      const completed = Promise.withResolvers<unknown>();
      const callback = vi.fn(completed.resolve);

      invoke(callback);
      const reported = await completed.promise;

      expect(reported).toBe(error);
      expect(callback).toHaveBeenCalledExactlyOnceWith(error);
      expect(mockClient.release).toHaveBeenCalledOnce();
    });
  });

  describe("constructor", () => {
    it("should throw error if pool is not provided", () => {
      expect(() => new PostgresStore({} as any)).toThrow("PostgreSQL connection pool is required");
    });

    it("should not connect to the database during construction", () => {
      mockPool.connect.mockClear();

      const uninitializedStore = new PostgresStore({ pool: mockPool as unknown as Pool });

      expect(mockPool.connect).not.toHaveBeenCalled();
      uninitializedStore.stopCleanup();
    });

    it("should propagate initialization failures to the caller", async () => {
      const error = new Error("Database unavailable");
      mockPool.connect.mockRejectedValueOnce(error);

      await expect(store.initialize()).rejects.toThrow(error);
    });

    it("should not schedule cleanup when the interval is zero", async () => {
      const timer = vi.spyOn(globalThis, "setInterval");
      const noCleanupStore = new PostgresStore({ pool: mockPool as unknown as Pool, cleanupInterval: 0 });
      try {
        await noCleanupStore.initialize();
        expect(timer).not.toHaveBeenCalled();
      } finally {
        timer.mockRestore();
        noCleanupStore.stopCleanup();
      }
    });

    it("should set default values", () => {
      const defaultStore = new PostgresStore({
        pool: mockPool as any,
        cleanupInterval: 0
      });
      expect(defaultStore).toBeDefined();
    });

    it("should initialize the table explicitly", async () => {
      expect(mockClient.query).toHaveBeenCalledWith(expect.stringContaining("CREATE TABLE IF NOT EXISTS"));
      expect(mockClient.query).toHaveBeenCalledWith(expect.stringContaining("CREATE INDEX IF NOT EXISTS"));
    });
  });

  describe("get", () => {
    it("should retrieve session from database", async () => {
      const sessionData = { cookie: { maxAge: 3600000 }, userId: "123" };

      mockClient.query.mockResolvedValueOnce({
        rows: [{ sess: sessionData }]
      });

      await new Promise<void>((resolve) => {
        store.get("session123", (err, session) => {
          expect(err).toBeNull();
          expect(session).toEqual(sessionData);
          expect(mockClient.query).toHaveBeenCalledWith(expect.stringContaining("SELECT sess FROM"), ["session123"]);
          resolve();
        });
      });
    });

    it("should return null for non-existent session", async () => {
      mockClient.query.mockResolvedValueOnce({ rows: [] });

      await new Promise<void>((resolve) => {
        store.get("nonexistent", (err, session) => {
          expect(err).toBeNull();
          expect(session).toBeNull();
          resolve();
        });
      });
    });

    it("should handle errors", async () => {
      const error = new Error("Database error");
      mockClient.query.mockRejectedValueOnce(error);

      await new Promise<void>((resolve) => {
        store.get("session123", (err) => {
          expect(err).toBe(error);
          resolve();
        });
      });
    });
  });

  describe("set", () => {
    it("should upsert session with TTL from cookie maxAge", async () => {
      const sessionData = { cookie: { maxAge: 7200000 }, userId: "123" };
      mockClient.query.mockResolvedValue({ rows: [] });

      await new Promise<void>((resolve) => {
        store.set("session123", sessionData, (err) => {
          expect(err).toBeNull();
          expect(mockClient.query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO"), ["session123", JSON.stringify(sessionData), expect.any(Date)]);
          resolve();
        });
      });
    });

    it("should handle errors", async () => {
      const error = new Error("Database error");
      mockClient.query.mockRejectedValueOnce(error);

      await new Promise<void>((resolve) => {
        store.set("session123", {}, (err) => {
          expect(err).toBe(error);
          resolve();
        });
      });
    });
  });

  describe("destroy", () => {
    it("should delete session from database", async () => {
      mockClient.query.mockResolvedValue({ rows: [] });

      await new Promise<void>((resolve) => {
        store.destroy("session123", (err) => {
          expect(err).toBeNull();
          expect(mockClient.query).toHaveBeenCalledWith(expect.stringContaining("DELETE FROM"), ["session123"]);
          resolve();
        });
      });
    });
  });

  describe("touch", () => {
    it("should update session expiration", async () => {
      const sessionData = { cookie: { maxAge: 3600000 } };
      mockClient.query.mockResolvedValue({ rows: [] });

      await new Promise<void>((resolve) => {
        store.touch("session123", sessionData, (err) => {
          expect(err).toBeNull();
          expect(mockClient.query).toHaveBeenCalledWith(expect.stringContaining("UPDATE"), ["session123", expect.any(Date)]);
          resolve();
        });
      });
    });

    it("should skip if disableTouch is true", async () => {
      const touchStore = new PostgresStore({
        pool: mockPool as any,
        disableTouch: true,
        cleanupInterval: 0
      });

      vi.clearAllMocks();

      await new Promise<void>((resolve) => {
        touchStore.touch("session123", {}, (err) => {
          expect(err).toBeNull();
          expect(mockClient.query).not.toHaveBeenCalled();
          resolve();
        });
      });

      touchStore.stopCleanup();
    });
  });

  describe("clear", () => {
    it("should delete all sessions", async () => {
      mockClient.query.mockResolvedValue({ rows: [] });

      await new Promise<void>((resolve) => {
        store.clear((err) => {
          expect(err).toBeNull();
          expect(mockClient.query).toHaveBeenCalledWith(expect.stringContaining("DELETE FROM public.test_session"));
          resolve();
        });
      });
    });
  });

  describe("length", () => {
    it("should return number of sessions", async () => {
      mockClient.query.mockResolvedValueOnce({ rows: [{ count: "10" }] });

      await new Promise<void>((resolve) => {
        store.length((err, length) => {
          expect(err).toBeNull();
          expect(length).toBe(10);
          resolve();
        });
      });
    });
  });

  describe("all", () => {
    it("should return all non-expired sessions", async () => {
      mockClient.query.mockResolvedValueOnce({
        rows: [
          { sid: "sess1", sess: { userId: "1" } },
          { sid: "sess2", sess: { userId: "2" } }
        ]
      });

      await new Promise<void>((resolve) => {
        store.all((err, sessions) => {
          expect(err).toBeNull();
          expect(sessions).toEqual({
            sess1: { userId: "1" },
            sess2: { userId: "2" }
          });
          resolve();
        });
      });
    });

    it("should return empty object when no sessions", async () => {
      mockClient.query.mockResolvedValueOnce({ rows: [] });

      await new Promise<void>((resolve) => {
        store.all((err, sessions) => {
          expect(err).toBeNull();
          expect(sessions).toEqual({});
          resolve();
        });
      });
    });
  });

  describe("clearExpiredSessions", () => {
    it("should create store with cleanup interval", () => {
      const storeWithCleanup = new PostgresStore({
        pool: mockPool as any,
        cleanupInterval: 1000
      });

      expect(storeWithCleanup).toBeDefined();
      storeWithCleanup.stopCleanup();
    });
  });
});
