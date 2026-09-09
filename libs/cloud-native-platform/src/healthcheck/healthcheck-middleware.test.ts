import type { NextFunction, Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { configure } from "./healthcheck-middleware.js";

describe("healthcheck middleware", () => {
  let req: Partial<Request>;
  let res: Partial<Response>;
  let next: NextFunction;

  beforeEach(() => {
    vi.clearAllMocks();

    req = {
      path: "/health"
    };

    res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis()
    };

    next = vi.fn();
  });

  describe("configure", () => {
    it("should create middleware function", () => {
      const middleware = configure({});
      expect(middleware).toBeInstanceOf(Function);
    });
  });

  describe("/health/liveness endpoint", () => {
    it("should return UP when all checks pass", async () => {
      Object.assign(req, { path: "/health/liveness" });

      const middleware = configure({
        checks: {
          database: async () => "UP",
          api: async () => "UP"
        }
      });

      await middleware(req as Request, res as Response, next);

      expect(res.json).toHaveBeenCalledWith({
        status: "UP",
        services: {
          database: "UP",
          api: "UP"
        }
      });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return DOWN when any check fails", async () => {
      Object.assign(req, { path: "/health/liveness" });

      const middleware = configure({
        checks: {
          database: async () => "UP",
          api: async () => "DOWN"
        }
      });

      await middleware(req as Request, res as Response, next);

      expect(res.json).toHaveBeenCalledWith({
        status: "DOWN",
        services: {
          database: "UP",
          api: "DOWN"
        }
      });
      expect(res.status).toHaveBeenCalledWith(503);
    });

    it("should handle check errors", async () => {
      Object.assign(req, { path: "/liveness" });

      const middleware = configure({
        checks: {
          database: async () => {
            throw new Error("Connection failed");
          }
        }
      });

      await middleware(req as Request, res as Response, next);

      expect(res.json).toHaveBeenCalledWith({
        status: "DOWN",
        services: {
          database: "DOWN"
        }
      });
      expect(res.status).toHaveBeenCalledWith(503);
    });

    it("should return UP with empty checks", async () => {
      Object.assign(req, { path: "/liveness" });

      const middleware = configure({});
      await middleware(req as Request, res as Response, next);

      expect(res.json).toHaveBeenCalledWith({
        status: "UP",
        services: {}
      });
      expect(res.status).toHaveBeenCalledWith(200);
    });
  });

  describe("/health and /health/readiness endpoints", () => {
    it("should use readinessChecks when provided", async () => {
      Object.assign(req, { path: "/health/readiness" });

      const middleware = configure({
        checks: {
          database: async () => "UP",
          api: async () => "UP"
        },
        readinessChecks: {
          database: async () => "DOWN"
        }
      });

      await middleware(req as Request, res as Response, next);

      expect(res.json).toHaveBeenCalledWith({
        status: "DOWN",
        services: {
          database: "DOWN"
        }
      });
      expect(res.status).toHaveBeenCalledWith(503);
    });

    it("should use checks when readinessChecks not provided", async () => {
      Object.assign(req, { path: "/health" });

      const middleware = configure({
        checks: {
          database: async () => "UP"
        }
      });

      await middleware(req as Request, res as Response, next);

      expect(res.json).toHaveBeenCalledWith({
        status: "UP",
        services: {
          database: "UP"
        }
      });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should set the status code before sending the body, so a DOWN check cannot answer 200", async () => {
      // `res.json()` flushes the response, so a `.status()` chained after it is a no-op. Order is the
      // whole assertion here: both mocks return `this`, so a chained call passes the tests above either
      // way, while a real Express response answers 200 for a DOWN check. See docs/upstream-fixes.md.
      Object.assign(req, { path: "/health/readiness" });
      const calls: string[] = [];
      const recorder: Partial<Response> = {};
      recorder.status = vi.fn((code: number) => {
        calls.push(`status:${code}`);
        return recorder as Response;
      });
      recorder.json = vi.fn(() => {
        calls.push("json");
        return recorder as Response;
      });

      const middleware = configure({ checks: { redis: async () => "DOWN" } });
      await middleware(req as Request, recorder as Response, next);

      expect(calls).toEqual(["status:503", "json"]);
    });

    it("should handle /readiness path", async () => {
      Object.assign(req, { path: "/readiness" });

      const middleware = configure({
        checks: {
          test: async () => "UP"
        }
      });

      await middleware(req as Request, res as Response, next);

      expect(res.json).toHaveBeenCalledWith({
        status: "UP",
        services: {
          test: "UP"
        }
      });
      expect(res.status).toHaveBeenCalledWith(200);
    });
  });

  describe("non-health endpoints", () => {
    it("should call next for other paths", async () => {
      Object.assign(req, { path: "/api/users" });

      const middleware = configure({});
      await middleware(req as Request, res as Response, next);

      expect(next).toHaveBeenCalled();
      expect(res.status).not.toHaveBeenCalled();
      expect(res.json).not.toHaveBeenCalled();
    });
  });
});
