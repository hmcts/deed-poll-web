import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { HealthCheck } from "./healthcheck.js";

export interface HealthCheckConfig {
  checks?: Record<string, HealthCheck>;
  readinessChecks?: Record<string, HealthCheck>;
  buildInfo?: Record<string, any>;
}

export function configure(config: HealthCheckConfig = {}): RequestHandler {
  const { checks = {}, readinessChecks = checks } = config;

  return async (req: Request, res: Response, next: NextFunction) => {
    // The status is set before the body: `res.json()` flushes the response, so a `.status()` chained
    // after it is a no-op and a DOWN check answered 200 — which makes a Kubernetes probe decorative.
    // See docs/upstream-fixes.md.
    if (req.path === "/health/liveness" || req.path === "/liveness") {
      const result = await runChecks(checks);
      return res.status(result.status === "UP" ? 200 : 503).json(result);
    }

    if (req.path === "/health" || req.path === "/health/readiness" || req.path === "/readiness") {
      const result = await runChecks(readinessChecks);
      return res.status(result.status === "UP" ? 200 : 503).json(result);
    }

    next();
  };
}

const runChecks = async (checks: Record<string, HealthCheck>) => {
  const results: Record<string, string> = {};
  let allUp = true;

  await Promise.all(
    Object.entries(checks).map(async ([name, check]) => {
      try {
        results[name] = await check();
        if (results[name] === "DOWN") allUp = false;
      } catch {
        results[name] = "DOWN";
        allUp = false;
      }
    })
  );

  return { status: allUp ? "UP" : "DOWN", services: results };
};
