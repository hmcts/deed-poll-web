import type { ErrorRequestHandler, NextFunction, Request, Response } from "express";

/**
 * 404 Not Found handler
 * Must be added after all other routes
 */
export function notFoundHandler() {
  return (req: Request, res: Response, next: NextFunction) => {
    // In development, don't catch potential asset paths that Vite might handle
    const looksLikeVite = req.path.startsWith("/@vite") || req.path.startsWith("/@fs") || req.path.endsWith(".ts") || req.path.endsWith(".scss");
    if (process.env.NODE_ENV !== "production" && looksLikeVite) {
      return next();
    }

    // Only handle GET/HEAD requests as 404, let others pass through
    if (req.method === "GET" || req.method === "HEAD") {
      res.status(404).render("errors/404");
    } else {
      next();
    }
  };
}

/**
 * General error handler
 * Must be added as the last middleware
 *
 * A client error keeps its own status (a body-parser 400 or 413, for example) rather than being reported as a fault of
 * ours. Once headers have gone, nothing can be rendered, so Express's default handler is left to end the response.
 */
export function errorHandler(logger: Logger = console): ErrorRequestHandler {
  return (err: Error, _req: Request, res: Response, next: NextFunction) => {
    logger.error("Error:", err.stack || err);

    if (res.headersSent) {
      return next(err);
    }

    const status = clientErrorStatus(err) ?? 500;

    // Don't leak error details in production
    if (process.env.NODE_ENV === "production") {
      res.status(status).render("errors/500");
    } else {
      res.status(status).render("errors/500", {
        error: err.message,
        stack: err.stack
      });
    }
  };
}

function clientErrorStatus(err: unknown): number | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const { status, statusCode } = err as { status?: unknown; statusCode?: unknown };
  const candidate = typeof status === "number" ? status : statusCode;
  return typeof candidate === "number" && Number.isInteger(candidate) && candidate >= 400 && candidate <= 499 ? candidate : undefined;
}

type Logger = Pick<Console, "error" | "log" | "warn">;
