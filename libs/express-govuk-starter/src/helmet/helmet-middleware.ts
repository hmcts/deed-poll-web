import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import helmet from "helmet";

export interface SecurityOptions {
  enableGoogleTagManager?: boolean;
  isDevelopment?: boolean;
  /**
   * Extra origins a form on one of this app's pages may end up navigating to, beyond `'self'`.
   *
   * Needed by any service that hands the browser to a third party from a POST — a payment provider, an
   * identity provider. Chrome enforces `form-action` against every hop of a form navigation's redirect
   * chain, including a `303` the server chose, so `form-action 'self'` blocks the hand-over outright and
   * without a server-side trace: the user presses the button and stays on the page.
   */
  formActionSources?: string[];
}

export function configureNonce() {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.locals.cspNonce = crypto.randomBytes(16).toString("base64");
    next();
  };
}

export function configureHelmet(options: SecurityOptions = {}) {
  const { enableGoogleTagManager = true, isDevelopment = process.env.NODE_ENV !== "production", formActionSources = [] } = options;

  const scriptSources = [
    "'self'",
    (_req: any, res: any) => `'nonce-${res.locals.cspNonce}'`,
    ...(enableGoogleTagManager ? ["https://*.googletagmanager.com"] : []),
    ...(isDevelopment ? ["ws://localhost:5173"] : [])
  ];

  const connectSources = [
    "'self'",
    ...(enableGoogleTagManager ? ["https://*.google-analytics.com", "https://*.googletagmanager.com"] : []),
    ...(isDevelopment ? ["ws://localhost:5173", "ws://localhost:24678"] : [])
  ];

  const imageSources = ["'self'", "data:", ...(enableGoogleTagManager ? ["https://*.google-analytics.com", "https://*.googletagmanager.com"] : [])];

  /**
   * No `'unsafe-inline'` in a built service: it is what makes an injected `style` attribute or
   * `<style>` block render, and inline styles are how an injected element hides itself, covers the
   * page, or moves a real button under a fake one. A service whose CSS is all served from `'self'`
   * has no reason to allow it.
   *
   * Development is the exception, and only because of tooling: the Vite dev client injects
   * hot-reloaded CSS as `<style>` elements it creates at runtime, which cannot carry a per-request
   * nonce. `isDevelopment` should therefore be passed as "is the Vite middleware serving assets",
   * not "is this my laptop", so a built app is measured under the same policy it ships with.
   */
  const styleSources = ["'self'", ...(isDevelopment ? ["'unsafe-inline'"] : [])];

  const frameSources = [...(enableGoogleTagManager ? ["https://*.googletagmanager.com"] : [])];

  return helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: styleSources,
        scriptSrc: scriptSources,
        imgSrc: imageSources,
        fontSrc: ["'self'", "data:"],
        connectSrc: connectSources,
        // Named explicitly rather than left to helmet's default, which is `'self'` alone: the default is
        // right for a service that never posts off-site, and silently wrong for one that does.
        formAction: ["'self'", ...formActionSources],
        ...(frameSources.length > 0 && { frameSrc: frameSources })
      }
    }
  });
}
